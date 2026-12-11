
import { directoryFromBytes } from '../folio/directory.mjs';
import { MAX_FILE_BYTES } from '../folio/format.mjs';
import { DeliveryError } from './http-reader.mjs';

export async function openFile(file, trace) {
  const row = trace.begin({ owner: '打开本地卷', item: file.name, source: '本地文件' });
  try {
    if (file.size > MAX_FILE_BYTES) {
      throw new DeliveryError('本地卷超过支持大小');
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    trace.headers(row, '文件');
    trace.chunk(row, bytes.length);
    const directory = directoryFromBytes(bytes);
    trace.complete(row, bytes.length);
    return new FileVolume(file.name, directory, trace, bytes);
  } catch (error) {
    trace.fail(row, error);
    throw error;
  }
}

export class FileVolume {
  constructor(name, directory, trace, fileBytes) {
    this.kind = 'file';
    this.name = name;
    this.directory = directory;
    this.trace = trace;
    this.fileBytes = fileBytes;
  }

  async read(entry, owner, { signal } = {}) {
    const trace = this.trace;
    const row = trace.begin({ owner, item: entry.id, source: '卷内存', range: entry.range });
    try {
      signal?.throwIfAborted();
      const bytes = this.fileBytes.subarray(entry.start, entry.end + 1);
      trace.headers(row, '内存');
      trace.chunk(row, bytes.length);
      this.directory.verify(entry, bytes);
      trace.complete(row, bytes.length);
      return bytes;
    } catch (error) {
      trace.fail(row, error);
      throw error;
    }
  }
}
