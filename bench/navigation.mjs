
const defaultWindow = 3;

export function clampedOrdinal(input, count) {
  const index = Number(input);
  return Number.isInteger(index) && index >= 1 && index <= count ? index : null;
}

export function ordinalFromHash(hash, count) {
  const value = new URLSearchParams(hash.replace(/^#/u, '')).get('page');
  return clampedOrdinal(value, count);
}

export function hrefFor(entry, edition) {
  const url = new URL(location.href);
  url.hash = new URLSearchParams({ page: String(entry.ordinal), edition });
  return url.href;
}

export class ReadingWindow {
  constructor(directory, length = defaultWindow) {
    this.directory = directory;
    this.first = 1;
    this.length = length;
    this.mode = 'map';
  }

  setLength(length) {
    if (Number.isInteger(length) && length >= 1 && length <= 8) {
      this.length = length;
    }
  }

  setAnchor(ordinal) {
    if (clampedOrdinal(ordinal, this.directory.pages.length) === null) {
      return false;
    }
    this.first = ordinal;
    return true;
  }

  step(direction) {
    const next = this.first + direction * this.length;
    this.first = Math.max(1, Math.min(this.directory.pages.length, next));
    return this.first;
  }

  entries() {
    return this.directory.window(this.first, this.length);
  }

  exact(label) {
    const normalized = label.trim().toUpperCase();
    return this.directory.labels(normalized);
  }

  describe() {
    const entries = this.entries();
    const first = entries[0];
    const last = entries.at(-1);
    return {
      first,
      last,
      title: first.ordinal === last.ordinal ? first.label : first.label + ' 至 ' + last.label,
      canBack: first.ordinal > 1,
      canForward: last.ordinal < this.directory.pages.length,
    };
  }
}

const keyRoot = 'range-folio-position:';

export function saveReadingPosition(directory, ordinal) {
  const key = keyRoot + directory.id;
  try {
    localStorage.setItem(key, String(ordinal));
  } catch {
    // Reading remains available in profiles where storage is disabled.
  }
}

export function readSavedPosition(directory) {
  try {
    const value = localStorage.getItem(keyRoot + directory.id);
    return clampedOrdinal(value, directory.pages.length);
  } catch {
    return null;
  }
}
