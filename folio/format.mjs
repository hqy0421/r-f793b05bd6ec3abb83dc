
export const FILE_MAGIC = 'RFV10000';
export const PAGE_MAGIC = 'SHT1';
export const FILE_HEADER_BYTES = 32;
export const SHEET_HEADER_BYTES = 32;
export const INDEX_RESERVATION = 48 * 1024;
export const SHEET_ALIGNMENT = 256;
export const MAX_FILE_BYTES = 80 * 1024 * 1024;
export const MAX_PAGES = 320;
export const MAX_SHEET_PIXELS = 6_000_000;
export const MAX_NOTES_BYTES = 96 * 1024;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export class FolioFormatError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FolioFormatError';
  }
}

export function requireFormat(condition, message) {
  if (!condition) {
    throw new FolioFormatError(message);
  }
}

export function encodeText(value) {
  return encoder.encode(value);
}

export function decodeText(bytes) {
  try {
    return decoder.decode(bytes);
  } catch {
    throw new FolioFormatError('卷内文字编码无效');
  }
}

export function encodeJson(value) {
  return encodeText(JSON.stringify(value));
}

export function decodeJson(bytes, description) {
  try {
    return JSON.parse(decodeText(bytes));
  } catch {
    throw new FolioFormatError(description + '格式无效');
  }
}

export function binaryView(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

export function writeMagic(bytes, magic) {
  bytes.set(encodeText(magic));
}

export function expectMagic(bytes, magic, description) {
  const signature = bytes.subarray(0, magic.length);
  requireFormat(decodeText(signature) === magic, description + '标识无效');
}

export function alignOffset(value, boundary = SHEET_ALIGNMENT) {
  return Math.ceil(value / boundary) * boundary;
}

export function unsigned(value, maximum) {
  return Number.isSafeInteger(value) && value >= 0 && value <= maximum;
}

export function boundedText(value, limit, label) {
  requireFormat(typeof value === 'string' && value.length > 0 && value.length <= limit, label + '无效');
  return value;
}

export function fnv32(bytes) {
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  return hash >>> 0;
}

export function hex32(value) {
  return (value >>> 0).toString(16).padStart(8, '0');
}

export function inclusiveLength(start, end) {
  return end - start + 1;
}

export function formatRange(start, end) {
  return 'bytes=' + start + '-' + end;
}

export function parseRangeHeader(header, size) {
  if (typeof header !== 'string') {
    return null;
  }
  const match = /^bytes=(\d*)-(\d*)$/u.exec(header.trim());
  if (!match || (!match[1] && !match[2])) {
    return false;
  }
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength < 1) {
      return false;
    }
    return { start: Math.max(0, size - suffixLength), end: size - 1 };
  }
  const start = Number(match[1]);
  const requestedEnd = match[2] ? Number(match[2]) : size - 1;
  if (!unsigned(start, size - 1) || !unsigned(requestedEnd, Number.MAX_SAFE_INTEGER) || requestedEnd < start) {
    return false;
  }
  return { start, end: Math.min(requestedEnd, size - 1) };
}

export function parseContentRange(header) {
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/u.exec(header ?? '');
  if (!match) {
    return null;
  }
  const [, first, last, total] = match;
  const start = Number(first);
  const end = Number(last);
  const size = Number(total);
  if (!unsigned(size, Number.MAX_SAFE_INTEGER) || !unsigned(start, size - 1) || !unsigned(end, size - 1) || end < start) {
    return null;
  }
  return { start, end, size };
}
