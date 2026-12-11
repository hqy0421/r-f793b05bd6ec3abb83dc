
import { performance } from 'node:perf_hooks';

function observedTiming(row) {
  const now = performance.now();
  return {
    ...row,
    durationMs: Number(((row.finishedAt ?? now) - row.startedAt).toFixed(1)),
  };
}

export class WireLog {
  constructor(maximum = 600) {
    this.maximum = maximum;
    this.events = new Map();
    this.sequence = 0;
  }

  begin({ run, edition, preset, rangeHeader, method, path, plan }) {
    const row = {
      id: ++this.sequence,
      method,
      run,
      edition,
      preset,
      path,
      requested: rangeHeader ?? '',
      sent: 0,
      advertised: Number(plan.headers['Content-Length']),
      contentRange: plan.headers['Content-Range'] ?? null,
      status: plan.status,
      state: 'sending',
      startedAt: performance.now(),
      finishedAt: null,
    };
    this.events.set(row.id, row);
    while (this.events.size > this.maximum) {
      const [oldest] = this.events.keys();
      this.events.delete(oldest);
    }
    return row;
  }

  add(row, amount) {
    row.sent += amount;
  }

  close(row, state) {
    if (row.finishedAt === null) {
      row.state = state;
      row.finishedAt = performance.now();
    }
  }

  list(run) {
    return [...this.events.values()]
      .filter((row) => row.run === run)
      .map(observedTiming);
  }
}

export function sendByteDelivery(req, res, plan, pace, log, row) {
  let position = 0;
  let timer;
  res.once('finish', () => log.close(row, 'finished'));
  res.once('close', () => {
    clearTimeout(timer);
    log.close(row, res.writableFinished ? 'finished' : 'peer-closed');
  });
  res.writeHead(plan.status, plan.headers);

  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  if (!pace || plan.bytes.length === 0) {
    log.add(row, plan.bytes.length);
    res.end(plan.bytes);
    return;
  }

  const cap = pace.limit ?? plan.bytes.length;
  const schedule = () => {
    if (!res.destroyed) {
      timer = setTimeout(writeNext, pace.interval);
    }
  };
  function writeNext() {
    if (res.destroyed) {
      return;
    }
    if (position === cap) {
      if (cap < plan.bytes.length) {
        log.close(row, 'shortened');
        res.destroy();
      } else {
        res.end();
      }
      return;
    }

    const next = Math.min(cap, position + pace.chunkSize);
    const chunk = plan.bytes.subarray(position, next);
    position = next;
    log.add(row, chunk.length);
    if (res.write(chunk)) {
      schedule();
    } else {
      res.once('drain', schedule);
    }
  }
  res.flushHeaders();
  schedule();
}

export function sendJson(req, res, body, status = 200) {
  const bytes = body instanceof Uint8Array ? body : Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(bytes.length),
    'Cache-Control': 'no-store',
  });
  res.end(req.method === 'HEAD' ? undefined : bytes);
}
