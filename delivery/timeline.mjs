
const retainedEntries = 400;

function elapsed(from, to) {
  return to === null ? null : Number((to - from).toFixed(1));
}

function out(row, now) {
  return {
    id: row.id,
    owner: row.owner,
    item: row.item,
    source: row.source,
    range: row.range,
    responseRange: row.responseRange,
    status: row.status,
    state: row.state,
    bytes: row.bytes,
    useful: row.useful,
    chunks: row.chunks,
    firstByteMs: elapsed(row.start, row.firstByte),
    elapsedMs: elapsed(row.start, row.end ?? now),
    relativeStartMs: row.relativeStartMs,
    error: row.error,
  };
}

export function runId() {
  return globalThis.crypto.randomUUID();
}

export class TraceBook {
  constructor(notify = () => {}) {
    this.key = runId();
    this.start = performance.now();
    this.rows = new Map();
    this.sequence = 0;
    this.notify = notify;
    this.scheduled = false;
  }

  changed() {
    if (!this.scheduled) {
      this.scheduled = true;
      setTimeout(() => {
        this.scheduled = false;
        this.notify();
      }, 75);
    }
  }

  begin({ owner, item, source, range = '' }) {
    const now = performance.now();
    const row = {
      id: ++this.sequence,
      start: now,
      relativeStartMs: elapsed(this.start, now),
      end: null,
      firstByte: null,
      owner,
      item,
      source,
      range,
      responseRange: null,
      status: null,
      state: 'reading',
      bytes: 0,
      useful: 0,
      chunks: 0,
      error: '',
    };
    this.rows.set(row.id, row);
    if (this.rows.size > retainedEntries) {
      for (const old of this.rows.values()) {
        if (old.end !== null) {
          this.rows.delete(old.id);
          break;
        }
      }
    }
    this.changed();
    return row;
  }

  headers(row, status, responseRange = null) {
    row.status = status;
    row.responseRange = responseRange;
    this.changed();
  }

  chunk(row, amount) {
    if (amount > 0) {
      row.bytes += amount;
      row.chunks += 1;
      row.firstByte ??= performance.now();
      this.changed();
    }
  }

  complete(row, useful) {
    row.useful = useful;
    row.state = 'complete';
    row.end = performance.now();
    this.changed();
  }

  fail(row, error) {
    row.state = error.name === 'AbortError' ? 'aborted' : 'error';
    row.error = error.message || '读取失败';
    row.end = performance.now();
    this.changed();
  }

  snapshot() {
    const now = performance.now();
    return [...this.rows.values()].map((row) => out(row, now));
  }
}
