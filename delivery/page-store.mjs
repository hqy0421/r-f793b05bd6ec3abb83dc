
import { decodeSheet } from '../folio/sheet.mjs';
import { consecutiveRuns } from './coalesce.mjs';
import { DeliveryError } from './http-reader.mjs';

const missing = Object.freeze({ state: 'cold', page: null, error: '' });

export class PageStore {
  constructor(volume, notify) {
    this.volume = volume;
    this.notify = notify;
    this.states = new Map();
    this.pending = new Map();
    this.resolvers = new Map();
    this.scope = new AbortController();
  }

  state(id) {
    return this.states.get(id) ?? missing;
  }

  ready(id) {
    return this.state(id).page;
  }

  loaded() {
    return [...this.states.values()]
      .filter((record) => record.state === 'ready')
      .map((record) => record.page)
      .sort((first, second) => first.entry.ordinal - second.entry.ordinal);
  }

  set(id, state, page = null, error = '') {
    this.states.set(id, { state, page, error });
    this.notify();
  }

  clear() {
    this.scope.abort();
  }

  open(entry, owner, { retry = false } = {}) {
    const existing = this.state(entry.id);
    if (existing.state === 'ready') {
      return Promise.resolve(existing.page);
    }
    if (this.pending.has(entry.id)) {
      return this.pending.get(entry.id);
    }
    if (existing.state === 'error' && !retry) {
      return Promise.resolve(null);
    }
    const read = this.read(entry, owner);
    this.pending.set(entry.id, read);
    return read;
  }

  /**
   * Open one reading-window slice. Maximal runs of consecutive pages that are
   * still unread are handed to the volume as a single coalesced range
   * delivery; every page keeps its own state and becomes ready the moment its
   * own bytes are verified inside the streaming response.
   */
  openGroup(entries, owner = '阅读窗') {
    if (typeof this.volume.readGroup !== 'function') {
      for (const entry of entries) {
        this.open(entry, owner);
      }
      return;
    }

    const started = [];
    for (const entry of entries) {
      const record = this.state(entry.id);
      if (record.state === 'ready' || this.pending.has(entry.id)) {
        continue;
      }
      if (record.state === 'error') {
        // A failed page only reloads through its explicit 重读该页 action.
        continue;
      }
      let resolvePending;
      const promise = new Promise((resolve) => {
        resolvePending = resolve;
      });
      this.resolvers.set(entry.id, resolvePending);
      this.pending.set(entry.id, promise);
      this.set(entry.id, 'reading');
      started.push(entry);
    }

    for (const run of consecutiveRuns(started)) {
      void this.deliverRun(run, owner);
    }
  }

  async read(entry, owner) {
    this.set(entry.id, 'reading');
    try {
      const raw = await this.volume.read(entry, owner, { signal: this.scope.signal });
      const page = decodeSheet(raw, entry);
      this.set(entry.id, 'ready', page);
      return page;
    } catch (error) {
      this.set(entry.id, 'error', null, error.message);
      return null;
    } finally {
      this.pending.delete(entry.id);
    }
  }

  settleReady(entry, page) {
    if (!this.pending.has(entry.id)) {
      return;
    }
    this.set(entry.id, 'ready', page);
    const resolve = this.resolvers.get(entry.id);
    this.resolvers.delete(entry.id);
    this.pending.delete(entry.id);
    resolve?.(page);
  }

  settleError(entry, error) {
    if (!this.pending.has(entry.id)) {
      return;
    }
    this.set(entry.id, 'error', null, error?.message || '读取失败');
    const resolve = this.resolvers.get(entry.id);
    this.resolvers.delete(entry.id);
    this.pending.delete(entry.id);
    resolve?.(null);
  }

  async deliverRun(run, owner) {
    try {
      await this.volume.readGroup(run, owner, {
        signal: this.scope.signal,
        onPage: (entry, bytes) => {
          const page = decodeSheet(bytes, entry);
          this.settleReady(entry, page);
        },
      });
    } catch (error) {
      for (const entry of run.entries) {
        if (this.pending.has(entry.id)) {
          this.settleError(entry, error);
        }
      }
      return;
    }
    // Defensive: a successful stream should have settled every member via
    // onPage; anything still pending is reported as an undelivered page.
    for (const entry of run.entries) {
      if (this.pending.has(entry.id)) {
        this.settleError(entry, new DeliveryError('图页未随合并范围完整交付'));
      }
    }
  }
}
