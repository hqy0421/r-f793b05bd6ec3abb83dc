
import { parseContentRange, parseRangeHeader } from '../folio/format.mjs';

const intervals = [25, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];

export function scaleFor(rows) {
  const maxFinish = rows.reduce((max, row) => Math.max(max, row.relativeStartMs + row.elapsedMs), 0);
  const step = intervals.find((interval) => interval * 5 >= maxFinish)
    ?? Math.ceil(maxFinish / 25000) * 5000;
  const width = Math.max(step * 2, Math.ceil(maxFinish / step) * step);
  const ticks = [];
  for (let position = 0; position <= width; position += step) {
    ticks.push(position);
  }
  return { width, ticks };
}

function dimensions(start, end, width) {
  const left = Math.min(width, Math.max(0, start));
  const right = Math.min(width, Math.max(left, end));
  return { left: (left / width) * 100, width: ((right - left) / width) * 100 };
}

export function segments(row, scale) {
  const end = row.relativeStartMs + row.elapsedMs;
  const first = row.firstByteMs === null
    ? end
    : Math.min(end, row.relativeStartMs + row.firstByteMs);
  return {
    wait: dimensions(row.relativeStartMs, first, scale.width),
    body: dimensions(first, end, scale.width),
  };
}

export function describeAddresses(row, directory) {
  if (!directory || row.source !== '卷 HTTP') {
    return { addresses: [], related: [] };
  }
  const request = parseRangeHeader(row.range, directory.size);
  const response = parseContentRange(row.responseRange);
  const addresses = [];
  if (request) {
    addresses.push({
      label: '请求地址',
      value: request.start + '–' + request.end,
    });
  }
  if (response) {
    addresses.push({
      label: '响应声明地址',
      value: response.start + '–' + response.end + '／' + response.size,
    });
  } else if (row.status === 200) {
    addresses.push({
      label: '响应声明地址',
      value: '整卷 ' + directory.size + ' 字节',
    });
  }

  const related = [];
  if (request) {
    for (const entry of directory.pages) {
      if (entry.start <= request.end && entry.end >= request.start) {
        const overlap = Math.min(entry.end, request.end) - Math.max(entry.start, request.start) + 1;
        related.push({ ordinal: entry.ordinal, label: entry.label, title: entry.title, overlap });
      }
    }
  }
  return { addresses, related };
}
