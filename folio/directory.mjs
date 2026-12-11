
import {
  FILE_HEADER_BYTES, FILE_MAGIC, INDEX_RESERVATION, MAX_FILE_BYTES, MAX_PAGES,
  binaryView, boundedText, decodeJson, expectMagic, fnv32, formatRange, hex32,
  inclusiveLength, requireFormat, unsigned, writeMagic,
} from './format.mjs';

export function writeVolumeHeader({ catalogBytes, fileSize, pageCount }) {
  const bytes = new Uint8Array(FILE_HEADER_BYTES);
  writeMagic(bytes, FILE_MAGIC);
  const view = binaryView(bytes);
  view.setUint32(8, catalogBytes.length, true);
  view.setUint32(12, fileSize, true);
  view.setUint32(16, pageCount, true);
  view.setUint32(20, fnv32(catalogBytes), true);
  view.setUint32(24, INDEX_RESERVATION, true);
  return bytes;
}

export function readVolumeHeader(bytes) {
  requireFormat(bytes.length >= FILE_HEADER_BYTES, '卷首未读完整');
  expectMagic(bytes, FILE_MAGIC, '测绘卷');
  const view = binaryView(bytes);
  const catalogLength = view.getUint32(8, true);
  const size = view.getUint32(12, true);
  const count = view.getUint32(16, true);
  const checksum = view.getUint32(20, true);
  const dataOffset = view.getUint32(24, true);
  const catalogEnd = FILE_HEADER_BYTES + catalogLength;
  requireFormat(catalogLength > 0 && catalogEnd <= dataOffset, '目录长度无效');
  requireFormat(dataOffset < size && size <= MAX_FILE_BYTES, '测绘卷总长无效');
  requireFormat(count > 0 && count <= MAX_PAGES, '卷内图页数无效');
  return { catalogLength, size, count, checksum, dataOffset, catalogEnd };
}

function validateSheet(record, ordinal, previousEnd, size) {
  requireFormat(record && typeof record === 'object', '页记录无效');
  const id = boundedText(record.id, 36, '页标识');
  const label = boundedText(record.label, 32, '印刷图号');
  const title = boundedText(record.title, 100, '图名');
  const sector = boundedText(record.sector, 60, '测区');
  requireFormat(record.ordinal === ordinal, '图页卷内顺序有缺口');
  requireFormat(unsigned(record.start, size - 1) && record.start > previousEnd, '页地址重叠或越界');
  requireFormat(unsigned(record.end, size - 1) && record.end > record.start, '页地址结束位置无效');
  requireFormat(/^[0-9a-f]{8}$/u.test(record.checksum), '图页指纹无效');
  return {
    id,
    label,
    title,
    sector,
    ordinal,
    start: record.start,
    end: record.end,
    checksum: record.checksum,
    bytes: inclusiveLength(record.start, record.end),
    range: formatRange(record.start, record.end),
  };
}

export class Directory {
  constructor(serialized, header = {}) {
    requireFormat(serialized && typeof serialized === 'object', '目录不存在');
    this.id = boundedText(serialized.id, 48, '卷标识');
    this.edition = boundedText(serialized.edition, 70, '版次');
    this.title = boundedText(serialized.title, 100, '卷名');
    this.surveyDate = boundedText(serialized.surveyDate, 28, '测绘日期');
    const size = header.size ?? serialized.size;
    const dataOffset = header.dataOffset ?? serialized.dataOffset;
    const count = header.count ?? serialized.pages?.length;
    requireFormat(unsigned(size, MAX_FILE_BYTES) && unsigned(dataOffset, size - 1), '目录卷长无效');
    requireFormat(count > 0 && count <= MAX_PAGES && serialized.pages?.length === count, '目录页数不符');
    this.size = size;
    this.dataOffset = dataOffset;
    this.pages = [];
    this.byId = new Map();
    this.byLabel = new Map();

    let previousEnd = dataOffset - 1;
    for (const [index, page] of serialized.pages.entries()) {
      const entry = Object.freeze(validateSheet(page, index + 1, previousEnd, size));
      requireFormat(!this.byId.has(entry.id), '卷内页标识重复');
      this.pages.push(entry);
      this.byId.set(entry.id, entry);
      const labelEntries = this.byLabel.get(entry.label) ?? [];
      labelEntries.push(entry);
      this.byLabel.set(entry.label, labelEntries);
      previousEnd = entry.end;
    }
  }

  at(ordinal) {
    return this.pages[ordinal - 1];
  }

  get(id) {
    return this.byId.get(id);
  }

  labels(label) {
    return this.byLabel.get(label) ?? [];
  }

  window(first, length) {
    const start = Math.max(1, Math.min(this.pages.length, first));
    return this.pages.slice(start - 1, start - 1 + length);
  }

  brief() {
    return {
      id: this.id,
      edition: this.edition,
      title: this.title,
      surveyDate: this.surveyDate,
      size: this.size,
      pageCount: this.pages.length,
    };
  }

  serialize() {
    return {
      ...this.brief(),
      dataOffset: this.dataOffset,
      pages: this.pages,
    };
  }

  verify(entry, bytes) {
    requireFormat(bytes.length === entry.bytes, '交到的页字节数不符');
    requireFormat(hex32(fnv32(bytes)) === entry.checksum, '交到的图页指纹不符');
  }
}

export function directoryFromBytes(fileBytes) {
  const header = readVolumeHeader(fileBytes);
  requireFormat(fileBytes.length === header.size, '本地卷长度与卷首不符');
  const catalog = fileBytes.subarray(FILE_HEADER_BYTES, header.catalogEnd);
  requireFormat(fnv32(catalog) === header.checksum, '目录指纹不符');
  return new Directory(decodeJson(catalog, '目录'), header);
}
