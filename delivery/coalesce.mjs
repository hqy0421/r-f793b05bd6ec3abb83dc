
import { formatRange } from '../folio/format.mjs';

/**
 * Merge an ordered slice of directory entries into maximal runs of
 * consecutive volume ordinals.
 *
 * A reading window is itself a consecutive ordinal slice, but some of its
 * pages may already be resident or in flight. Only the entries handed in are
 * grouped, so ready pages are reused instead of re-requested and an already
 * pending page never joins a second request.
 *
 * Each run is delivered by exactly one byte Range whose coordinates run from
 * the first page's start to the last page's end. Because sheet addresses are
 * 256-byte aligned and strictly ordered, that span also covers the small
 * alignment gaps between the requested pages — nothing before the first
 * needed page or after the last one is included.
 */
export function consecutiveRuns(entries) {
  const groups = [];
  for (const entry of entries) {
    const current = groups[groups.length - 1];
    if (current && entry.ordinal === current.last.ordinal + 1) {
      current.entries.push(entry);
      current.last = entry;
    } else {
      groups.push({ entries: [entry], first: entry, last: entry });
    }
  }

  return groups.map((group, index) => {
    const start = group.first.start;
    const end = group.last.end;
    const pageBytes = group.entries.reduce((sum, entry) => sum + entry.bytes, 0);
    const spanBytes = end - start + 1;
    return Object.freeze({
      id: 'range-run-' + (index + 1),
      entries: Object.freeze([...group.entries]),
      start,
      end,
      range: formatRange(start, end),
      spanBytes,
      pageBytes,
      gapBytes: spanBytes - pageBytes,
      title: group.entries.map((entry) => entry.label).join('–'),
    });
  });
}
