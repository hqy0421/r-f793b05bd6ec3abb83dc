
import { Directory } from '../folio/directory.mjs';
import { decodeJson, parseContentRange } from '../folio/format.mjs';

export class DeliveryError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'DeliveryError';
  }
}

async function fetchLocal(path, options) {
  return fetch(path, { cache: 'no-store', ...options });
}

export async function libraryOptions() {
  const response = await fetchLocal('/api/library');
  if (!response.ok) {
    throw new DeliveryError('本地卷库不可用');
  }
  return response.json();
}

async function readResponse(response, note, limit) {
  if (!response.body) {
    throw new DeliveryError('交付正文为空');
  }
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) {
        break;
      }
      const chunk = result.value;
      note(chunk.byteLength);
      length += chunk.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new DeliveryError('收到超出卷长的正文');
      }
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export async function openHttp({ edition, line, trace }) {
  const path = '/api/catalog/' + encodeURIComponent(edition);
  const row = trace.begin({ owner: '目录', item: edition, source: '目录 HTTP' });
  let directory;
  try {
    const response = await fetchLocal(path);
    trace.headers(row, response.status);
    if (!response.ok) {
      throw new DeliveryError('无法打开此版目录');
    }
    const bytes = await readResponse(response, (count) => trace.chunk(row, count), 512 * 1024);
    directory = new Directory(decodeJson(bytes, '目录'));
    trace.complete(row, bytes.length);
  } catch (error) {
    trace.fail(row, error);
    throw error;
  }
  const params = new URLSearchParams({ line, run: trace.key });
  const address = '/binary/' + encodeURIComponent(edition) + '.rfv?' + params;
  return new HttpVolume({ directory, trace, address, line });
}

export class HttpVolume {
  constructor({ directory, trace, address, line }) {
    this.directory = directory;
    this.trace = trace;
    this.address = address;
    this.kind = 'http';
    this.line = line;
  }

  async read(entry, owner, { signal } = {}) {
    const trace = this.trace;
    const row = trace.begin({ owner, item: entry.id, source: '卷 HTTP', range: entry.range });
    try {
      const response = await fetchLocal(this.address, { headers: { Range: entry.range }, signal });
      const responseRange = response.headers.get('Content-Range');
      trace.headers(row, response.status, responseRange);
      if (response.status !== 200 && response.status !== 206) {
        await response.body?.cancel();
        throw new DeliveryError('服务端拒绝该页范围（HTTP ' + response.status + '）');
      }
      let expected = this.directory.size;
      if (response.status === 206) {
        const parsed = parseContentRange(responseRange);
        if (!parsed || parsed.start !== entry.start || parsed.end !== entry.end || parsed.size !== this.directory.size) {
          await response.body?.cancel();
          throw new DeliveryError('来源返回的地址与目录不符');
        }
        expected = entry.bytes;
      }
      const body = await readResponse(response, (count) => trace.chunk(row, count), this.directory.size);
      if (body.length !== expected) {
        throw new DeliveryError('服务端正文提前结束');
      }
      const bytes = response.status === 206 ? body : body.slice(entry.start, entry.end + 1);
      this.directory.verify(entry, bytes);
      trace.complete(row, bytes.length);
      return bytes;
    } catch (error) {
      const wrapped = error instanceof TypeError
        ? new DeliveryError('交付连接提前关闭', { cause: error })
        : error;
      trace.fail(row, wrapped);
      throw wrapped;
    }
  }

  /**
   * Deliver one coalesced run of consecutive pages with a single Range
   * request. The response body is streamed into the run's byte span; whenever
   * a member page's complete, checksum-verified region has arrived the
   * onPage hook fires immediately — the page becomes readable while the
   * merged response is still in flight.
   */
  async readGroup(run, owner, { signal, onPage } = {}) {
    const trace = this.trace;
    const row = trace.begin({ owner, item: run.title, source: '卷 HTTP', range: run.range });
    const settled = new Set();
    let buffer = null;
    let received = 0;
    let base = 0;
    let expected = 0;
    try {
      const response = await fetchLocal(this.address, { headers: { Range: run.range }, signal });
      const responseRange = response.headers.get('Content-Range');
      trace.headers(row, response.status, responseRange);
      if (response.status !== 200 && response.status !== 206) {
        await response.body?.cancel();
        throw new DeliveryError('服务端拒绝该合并范围（HTTP ' + response.status + '）');
      }

      if (response.status === 206) {
        const parsed = parseContentRange(responseRange);
        if (!parsed || parsed.start !== run.start || parsed.end !== run.end || parsed.size !== this.directory.size) {
          await response.body?.cancel();
          throw new DeliveryError('来源返回的合并地址与目录不符');
        }
        base = parsed.start;
        expected = parsed.end - parsed.start + 1;
      } else {
        // A whole-volume-only line ignores the Range header and answers 200
        // with the full file; page coordinates are then absolute.
        base = 0;
        expected = this.directory.size;
      }
      if (!response.body) {
        throw new DeliveryError('交付正文为空');
      }

      buffer = new Uint8Array(expected);
      const reader = response.body.getReader();
      try {
        for (;;) {
          const result = await reader.read();
          if (result.done) {
            break;
          }
          const chunk = result.value;
          trace.chunk(row, chunk.byteLength);
          if (received + chunk.byteLength > buffer.length) {
            await reader.cancel();
            throw new DeliveryError('收到超出合并范围的正文');
          }
          buffer.set(chunk, received);
          received += chunk.byteLength;
          await this.completeRunPages(run, base, buffer, received, settled, onPage);
        }
      } finally {
        reader.releaseLock();
      }

      if (received !== expected) {
        throw new DeliveryError('合并响应正文提前结束');
      }
      await this.completeRunPages(run, base, buffer, received, settled, onPage, true);
      trace.complete(row, run.pageBytes);
      return { row, settled: [...settled] };
    } catch (error) {
      const wrapped = error instanceof TypeError
        ? new DeliveryError('交付连接提前关闭', { cause: error })
        : error;
      trace.fail(row, wrapped);
      throw wrapped;
    }
  }

  async completeRunPages(run, base, buffer, received, settled, onPage, finalPass = false) {
    for (const entry of run.entries) {
      if (settled.has(entry.id)) {
        continue;
      }
      const relativeStart = entry.start - base;
      const relativeEnd = entry.end - base;
      if (relativeStart < 0 || relativeEnd >= buffer.length) {
        continue;
      }
      if (relativeEnd < received) {
        const bytes = buffer.subarray(relativeStart, relativeEnd + 1);
        this.directory.verify(entry, bytes);
        settled.add(entry.id);
        if (onPage) {
          await onPage(entry, bytes);
        }
      } else if (finalPass) {
        throw new DeliveryError('图页地址未随合并响应完整到达');
      }
    }
  }
}
