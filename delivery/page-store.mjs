
import { decodeSheet } from '../folio/sheet.mjs';

const missing = Object.freeze({ state: 'cold', page: null, error: '' });

export class PageStore {
  constructor(volume, notify) {
    this.volume = volume;
    this.notify = notify;
    this.states = new Map();
    this.pending = new Map();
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
}
