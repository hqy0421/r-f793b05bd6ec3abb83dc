
import { fileName, sendDownload } from './documents.mjs';

const columns = [
  ['序号', 'id'],
  ['操作', 'owner'],
  ['对象', 'item'],
  ['来源', 'source'],
  ['请求范围', 'range'],
  ['响应范围', 'responseRange'],
  ['状态码', 'status'],
  ['交付状态', 'state'],
  ['实际到脚本字节', 'bytes'],
  ['取用页字节', 'useful'],
  ['读取批次', 'chunks'],
  ['相对发起毫秒', 'relativeStartMs'],
  ['首字节毫秒', 'firstByteMs'],
  ['耗时毫秒', 'elapsedMs'],
  ['故障记录', 'error'],
];

function csvCell(value) {
  if (value === undefined || value === null) return '';
  const text = String(value);
  return /["\r\n,]/u.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export function readTraceCsv(rows) {
  const lines = [columns.map(([label]) => csvCell(label)).join(',')];
  for (const row of rows) {
    lines.push(columns.map(([, property]) => csvCell(row[property])).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

export function downloadTrace(rows, directory) {
  const blob = new Blob(['\uFEFF', readTraceCsv(rows)], { type: 'text/csv;charset=utf-8' });
  sendDownload(blob, fileName(directory, 'request-ledger', 'csv'));
}
