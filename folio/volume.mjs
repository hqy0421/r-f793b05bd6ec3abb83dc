
import { Directory, writeVolumeHeader } from './directory.mjs';
import { encodeSheet } from './sheet.mjs';
import {
  FILE_HEADER_BYTES, INDEX_RESERVATION, MAX_FILE_BYTES, MAX_PAGES, alignOffset,
  encodeJson, fnv32, hex32, requireFormat,
} from './format.mjs';
import { makeSurveySheet, surveyOrder, volumeInfo } from './survey.mjs';

function describeRecord(descriptor, ordinal, offset, bytes) {
  const { id, label, title, sector } = descriptor;
  return {
    id,
    label,
    title,
    sector,
    ordinal,
    start: offset,
    end: offset + bytes.length - 1,
    checksum: hex32(fnv32(bytes)),
  };
}

export function assembleVolume(info, encodedSheets) {
  requireFormat(encodedSheets.length > 0 && encodedSheets.length <= MAX_PAGES, '构卷页数无效');
  let offset = INDEX_RESERVATION;
  const catalog = [];
  for (const [index, item] of encodedSheets.entries()) {
    offset = alignOffset(offset);
    const entry = describeRecord(item, index + 1, offset, item.bytes);
    catalog.push(entry);
    offset = entry.end + 1;
  }

  requireFormat(offset <= MAX_FILE_BYTES, '构卷文件太大');
  const serialized = {
    ...info,
    size: offset,
    dataOffset: INDEX_RESERVATION,
    pages: catalog,
  };
  const catalogBytes = encodeJson(serialized);
  requireFormat(FILE_HEADER_BYTES + catalogBytes.length <= INDEX_RESERVATION, '目录超出保留空间');
  const bytes = new Uint8Array(offset);
  const header = writeVolumeHeader({
    catalogBytes,
    fileSize: offset,
    pageCount: catalog.length,
  });
  bytes.set(header);
  bytes.set(catalogBytes, FILE_HEADER_BYTES);
  for (const [index, item] of encodedSheets.entries()) {
    bytes.set(item.bytes, catalog[index].start);
  }

  const directory = new Directory(serialized);
  return { bytes, directory, catalogBytes };
}

export function buildSurveyVolume(id) {
  const info = volumeInfo(id);
  const pages = surveyOrder(id).map((record) => ({
    id: record.id,
    label: record.label,
    title: record.title,
    sector: record.sector,
    bytes: encodeSheet(makeSurveySheet(record, id)),
  }));
  return assembleVolume(info, pages);
}
