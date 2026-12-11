
import { fileName, sendDownload } from './documents.mjs';

function tsvText(value) {
  return String(value).replaceAll('\t', ' ').replaceAll('\r', ' ').replaceAll('\n', ' ');
}

export function stationTable(points, directory) {
  const headings = [
    '版次', '图号', '卷内位置', '测点名称', '原图 X（像素）',
    '原图 Y（像素）', '水深（m）', '备注',
  ];
  const body = points.map((point) => [
    directory.edition, point.label, point.page, point.name,
    point.x, point.y, point.depth.toFixed(2), point.note,
  ]);
  return [headings, ...body].map((row) => row.map(tsvText).join('\t')).join('\r\n') + '\r\n';
}

export function downloadStations(points, directory) {
  const blob = new Blob(['\uFEFF', stationTable(points, directory)], { type: 'text/tab-separated-values;charset=utf-8' });
  sendDownload(blob, fileName(directory, 'stations', 'tsv'));
}
