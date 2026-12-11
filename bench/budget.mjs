
import { consecutiveRuns } from '../delivery/coalesce.mjs';

const allScopes = new Set(['window', 'following', 'comparison']);

function nextEntries(desk) {
  const first = desk.window.first + desk.window.length;
  return first > desk.volume.directory.pages.length
    ? []
    : desk.volume.directory.window(first, desk.window.length);
}

export function entriesForBudget(desk, scope) {
  if (!desk.window || !desk.volume || !allScopes.has(scope)) return [];
  switch (scope) {
    case 'comparison':
      return desk.inspection.entries(desk.volume.directory);
    case 'following':
      return nextEntries(desk);
    default:
      return desk.window.entries();
  }
}

function coldRecord(entry, store) {
  const state = store.state(entry.id).state;
  const additional = state === 'ready' || state === 'reading' ? 0 : entry.bytes;
  return { entry, state, additional };
}

export function budgetFor(desk, scope, includeResident) {
  const entries = entriesForBudget(desk, scope);
  if (!entries.length) {
    return { entries: [], bytes: 0, gaps: 0, comparisons: [] };
  }

  const items = [];
  const gaps = [];
  let total = 0;
  let extra = 0;
  let previous;
  for (const entry of entries) {
    const item = coldRecord(entry, desk.store);
    items.push(item);
    total += entry.bytes;
    extra += item.additional;
    if (previous && entry.start > previous.end + 1) {
      gaps.push({
        from: previous.label,
        to: entry.label,
        bytes: entry.start - previous.end - 1,
      });
    }
    previous = entry;
  }

  let rangeBytes = 0;
  let networkRequests = 0;
  if (desk.volume.kind === 'http') {
    if (scope === 'comparison') {
      // The comparison action loads each selected page through the ordinary
      // single-page reader, so its estimate stays per page.
      for (const item of items) {
        if (includeResident || item.additional) {
          networkRequests += 1;
          rangeBytes += desk.volume.line === 'whole' ? desk.volume.directory.size : item.entry.bytes;
        }
      }
    } else {
      // Reading windows coalesce every maximal run of consecutive pages that
      // still needs delivery into one Range request spanning the pages and
      // the gaps between them.
      const fetchEntries = items
        .filter((item) => includeResident || item.additional > 0)
        .map((item) => item.entry);
      const runs = consecutiveRuns(fetchEntries);
      for (const run of runs) {
        networkRequests += 1;
        rangeBytes += desk.volume.line === 'whole' ? desk.volume.directory.size : run.spanBytes;
      }
    }
  }
  const gapTotal = gaps.reduce((sum, gap) => sum + gap.bytes, 0);
  return {
    entries: items,
    bytes: total,
    extra,
    gaps: gapTotal,
    comparisons: gaps,
    rangeBytes,
    networkRequests,
    source: desk.volume.kind === 'http' ? 'HTTP' : '本地',
  };
}

export function interpretBudget(text) {
  const value = text.trim();
  if (!value) return null;
  const kilobytes = Number(value);
  if (!Number.isSafeInteger(kilobytes) || kilobytes < 1 || kilobytes > 1_000_000) {
    throw new Error('预算须为 1 至 1,000,000 KiB 的整数');
  }
  return kilobytes * 1024;
}
