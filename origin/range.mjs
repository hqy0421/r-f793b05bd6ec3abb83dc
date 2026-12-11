
import { inclusiveLength, parseRangeHeader } from '../folio/format.mjs';

function typeHeaders(volume, download) {
  const headers = {
    'Content-Type': 'application/octet-stream',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ETag: volume.etag,
  };
  if (download) {
    headers['Content-Disposition'] = 'attachment; filename="range-folio-' + volume.directory.id + '.rfv"';
  }
  return headers;
}

export function planByteDelivery({ volume, rangeHeader, ifRange, preset, download }) {
  const size = volume.bytes.length;
  const headers = typeHeaders(volume, download);
  const supportsRange = preset.id !== 'whole' && !download;
  headers['Accept-Ranges'] = supportsRange ? 'bytes' : 'none';
  const range = supportsRange && (!ifRange || ifRange === volume.etag)
    ? parseRangeHeader(rangeHeader, size)
    : null;

  if (range === false) {
    return {
      status: 416,
      range,
      headers: { ...headers, 'Content-Range': 'bytes */' + size, 'Content-Length': '0' },
      bytes: volume.bytes.subarray(0, 0),
    };
  }
  if (!range) {
    return {
      status: 200,
      range,
      headers: { ...headers, 'Content-Length': String(size) },
      bytes: volume.bytes,
    };
  }

  const { start, end } = range;
  headers['Content-Length'] = String(inclusiveLength(start, end));
  headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size;
  return {
    status: 206,
    range,
    headers,
    bytes: volume.bytes.subarray(start, end + 1),
  };
}

export function paceFor(preset, cut, range, volume) {
  if (cut) {
    return {
      chunkSize: 4096,
      interval: 65,
      limit: Math.min(range.end - range.start, volume.expectedShortRead.start - range.start + 12_288),
    };
  }
  if (preset.id === 'slow') {
    return { chunkSize: 8192, interval: 45, limit: null };
  }
  return null;
}

export function runFrom(query) {
  const run = query.get('run');
  return /^[a-zA-Z0-9-]{1,78}$/u.test(run ?? '') ? run : 'direct';
}
