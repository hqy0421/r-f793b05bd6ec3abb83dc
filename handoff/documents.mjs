
function safeFilename(value) {
  return value.trim().replace(/[^a-zA-Z0-9_-]+/gu, '-').replace(/^-+|-+$/gu, '') || 'folio';
}

export function fileName(directory, context, extension) {
  const prefix = safeFilename(directory.id);
  return [prefix, safeFilename(context)].join('-') + '.' + extension;
}

function sheetRecord(page) {
  const { entry, notes, width, height } = page;
  return {
    id: entry.id,
    label: entry.label,
    title: entry.title,
    position: entry.ordinal,
    sector: entry.sector,
    sheetAddress: { start: entry.start, end: entry.end, checksum: entry.checksum },
    raster: { width, height },
    text: {
      summary: notes.summary,
      scale: notes.scale,
      waterLevel: notes.waterLevel,
      paragraphs: notes.paragraphs,
      stations: notes.stations,
    },
  };
}

export function makeHandoff(directory, requested, ready, context) {
  const byId = new Map(ready.map((page) => [page.entry.id, page]));
  const included = [];
  const missing = [];
  for (const entry of requested) {
    const page = byId.get(entry.id);
    if (page) {
      included.push(sheetRecord(page));
    } else {
      missing.push({ id: entry.id, label: entry.label, title: entry.title, position: entry.ordinal });
    }
  }
  return {
    format: 'range-folio-handoff-1',
    context,
    created: new Date().toISOString(),
    volume: directory.brief(),
    count: { requested: requested.length, included: included.length, missing: missing.length },
    sheets: included,
    missing,
  };
}

function escapeMd(text) {
  return String(text).replace(/[\\|*_`]/gu, '\\$&').replace(/\r?\n/gu, ' ');
}

function stationLine(station) {
  return '| ' + escapeMd(station.name) + ' | '
    + station.x + ', ' + station.y + ' | '
    + station.depth.toFixed(2) + ' | '
    + escapeMd(station.note) + ' |';
}

export function sheetMarkdown(directory, page) {
  const { notes, entry } = page;
  return [
    '# ' + escapeMd(entry.label + ' ' + entry.title),
    '',
    '- ' + escapeMd(directory.title + ' ' + directory.edition + ' · ' + directory.surveyDate),
    '- 卷内位置 ' + entry.ordinal + ' · ' + escapeMd(entry.sector),
    '- 比例 ' + escapeMd(notes.scale) + ' · ' + escapeMd(notes.waterLevel),
    '',
    escapeMd(notes.summary),
    '',
    ...notes.paragraphs.flatMap((paragraph) => [escapeMd(paragraph), '']),
    '## 测点登记',
    '',
    '| 测点 | 图内坐标（像素） | 水深 m | 备注 |',
    '| --- | --- | ---: | --- |',
    ...notes.stations.map(stationLine),
    '',
    '页体指纹 ' + entry.checksum,
    '',
  ].join('\n');
}

export function sendDownload(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15_000);
}

export function downloadHandoff(packet, directory) {
  const content = JSON.stringify(packet, null, 2) + '\n';
  sendDownload(new Blob([content], { type: 'application/json' }), fileName(directory, packet.context, 'json'));
}

export function downloadSheetNotes(directory, page) {
  const blob = new Blob([sheetMarkdown(directory, page)], { type: 'text/markdown;charset=utf-8' });
  sendDownload(blob, fileName(directory, page.entry.id, 'md'));
}
