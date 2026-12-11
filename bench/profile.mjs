
export const profiles = new Map([
  ['ordinal', '按卷内位置'],
  ['depth', '按水深'],
]);

const pointLimit = 24;

function pointKey(page, index) {
  return page.entry.id + ':' + (index + 1);
}

export function collectStations(pages, order, query, lower, upper) {
  const term = query.trim().toLocaleLowerCase();
  const rows = [];
  for (const page of pages) {
    for (const [index, station] of page.notes.stations.entries()) {
      const stationText = (station.name + ' ' + station.note + ' ' + page.entry.label).toLocaleLowerCase();
      if (term && !stationText.includes(term)) continue;
      if (lower !== null && station.depth < lower) continue;
      if (upper !== null && station.depth > upper) continue;
      rows.push({
        ...station,
        key: pointKey(page, index),
        pageId: page.entry.id,
        label: page.entry.label,
        page: page.entry.ordinal,
      });
    }
  }
  if (order === 'depth') {
    rows.sort((first, second) => first.depth - second.depth || first.page - second.page || first.key.localeCompare(second.key));
  }
  const points = rows.slice(0, pointLimit);
  return { total: rows.length, points, hidden: rows.length - points.length };
}

export function profileStats(points) {
  if (!points.length) {
    return null;
  }
  let lowest = points[0];
  let highest = lowest;
  let depth = 0;
  let squaredDepth = 0;
  const pages = new Set();
  for (const point of points) {
    if (point.depth < lowest.depth) lowest = point;
    if (point.depth > highest.depth) highest = point;
    depth += point.depth;
    squaredDepth += point.depth * point.depth;
    pages.add(point.pageId);
  }
  const mean = depth / points.length;
  const deviation = Math.sqrt(Math.max(0, squaredDepth / points.length - mean * mean));
  return { lowest, highest, mean, deviation, sheets: pages.size };
}

export function parseDepthFilter(lower, upper) {
  function parse(value) {
    if (!value.trim()) return null;
    const result = Number(value);
    if (!Number.isFinite(result)) throw new Error('水深上下限须为数字');
    return result;
  }
  const start = parse(lower);
  const end = parse(upper);
  if (start !== null && end !== null && start > end) {
    throw new Error('最低水深不能高于最高水深');
  }
  return { lower: start, upper: end };
}

export function profileExtent(points) {
  const stats = profileStats(points);
  if (!stats) return { origin: 0, width: 1 };
  const minimum = Math.min(0, stats.lowest.depth);
  const maximum = Math.max(0, stats.highest.depth);
  return { origin: minimum, width: maximum - minimum || 1, stats };
}

export function plotStation(point, extent) {
  const zero = 100 * (-extent.origin / extent.width);
  const value = 100 * ((point.depth - extent.origin) / extent.width);
  return { offset: Math.min(zero, value), width: Math.abs(zero - value) };
}
