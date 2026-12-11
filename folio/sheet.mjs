
import {
  MAX_NOTES_BYTES, MAX_SHEET_PIXELS, PAGE_MAGIC, SHEET_HEADER_BYTES, binaryView,
  boundedText, decodeJson, encodeJson, expectMagic, requireFormat, unsigned, writeMagic,
} from './format.mjs';

function validateDimensions(width, height) {
  requireFormat(unsigned(width, 4096) && width > 0, '图幅宽度无效');
  requireFormat(unsigned(height, 4096) && height > 0, '图幅高度无效');
  requireFormat(width * height <= MAX_SHEET_PIXELS, '图幅像素数太大');
}

function validateStation(station, width, height) {
  requireFormat(station && typeof station === 'object', '测点无效');
  const name = boundedText(station.name, 40, '测点名称');
  const note = boundedText(station.note, 200, '测点说明');
  requireFormat(unsigned(station.x, width - 1) && unsigned(station.y, height - 1), '测点超出图幅');
  requireFormat(Number.isFinite(station.depth), '测点读数无效');
  return Object.freeze({ name, note, x: station.x, y: station.y, depth: station.depth });
}

function validateNotes(notes, width, height) {
  requireFormat(notes && typeof notes === 'object', '图页正文无效');
  const summary = boundedText(notes.summary, 800, '概况');
  const waterLevel = boundedText(notes.waterLevel, 100, '水位');
  const scale = boundedText(notes.scale, 40, '标称比例');
  requireFormat(Array.isArray(notes.paragraphs) && notes.paragraphs.length > 0 && notes.paragraphs.length <= 16, '段落数无效');
  requireFormat(Array.isArray(notes.stations) && notes.stations.length > 0 && notes.stations.length <= 48, '测点数无效');
  const paragraphs = notes.paragraphs.map((item) => boundedText(item, 1800, '段落'));
  const stations = notes.stations.map((item) => validateStation(item, width, height));
  return { summary, waterLevel, scale, paragraphs, stations };
}

export function encodeSheet({ width, height, notes, pixels }) {
  validateDimensions(width, height);
  requireFormat(pixels.length === width * height, '坡度栅格与图幅不符');
  const noteBytes = encodeJson(validateNotes(notes, width, height));
  requireFormat(noteBytes.length <= MAX_NOTES_BYTES, '图页正文过长');
  const bytes = new Uint8Array(SHEET_HEADER_BYTES + noteBytes.length + pixels.length);
  writeMagic(bytes, PAGE_MAGIC);
  const header = binaryView(bytes);
  header.setUint32(4, width, true);
  header.setUint32(8, height, true);
  header.setUint32(12, noteBytes.length, true);
  header.setUint32(16, pixels.length, true);
  header.setUint16(20, 1, true);
  bytes.set(noteBytes, SHEET_HEADER_BYTES);
  bytes.set(pixels, SHEET_HEADER_BYTES + noteBytes.length);
  return bytes;
}

export function decodeSheet(bytes, entry) {
  requireFormat(bytes.length >= SHEET_HEADER_BYTES, '页首未读完整');
  expectMagic(bytes, PAGE_MAGIC, '图页');
  const header = binaryView(bytes);
  const width = header.getUint32(4, true);
  const height = header.getUint32(8, true);
  const notesLength = header.getUint32(12, true);
  const pixelLength = header.getUint32(16, true);
  const layout = header.getUint16(20, true);
  validateDimensions(width, height);
  requireFormat(layout === 1, '该页栅格布局不受支持');
  requireFormat(notesLength > 0 && notesLength <= MAX_NOTES_BYTES && pixelLength === width * height, '页体布局无效');
  const pixelsAt = SHEET_HEADER_BYTES + notesLength;
  requireFormat(bytes.length === pixelsAt + pixelLength, '页体没有完整到达');
  const notes = validateNotes(decodeJson(bytes.subarray(SHEET_HEADER_BYTES, pixelsAt), '图页正文'), width, height);
  return {
    entry,
    notes,
    width,
    height,
    pixels: bytes.subarray(pixelsAt),
    bytes: bytes.length,
  };
}
