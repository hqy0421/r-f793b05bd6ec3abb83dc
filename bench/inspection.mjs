
const maxSelection = 3;

export class Inspection {
  constructor() {
    this.members = new Set();
  }

  toggle(id) {
    if (this.members.has(id)) {
      this.members.delete(id);
      return true;
    }
    if (this.members.size >= maxSelection) {
      return false;
    }
    this.members.add(id);
    return true;
  }

  entries(directory) {
    return directory.pages.filter((entry) => this.members.has(entry.id));
  }

  ready(directory, store) {
    return this.entries(directory)
      .map((entry) => store.ready(entry.id))
      .filter(Boolean);
  }

  readings(directory, store) {
    return this.entries(directory).map((entry) => {
      const { state, page, error } = store.state(entry.id);
      return {
        entry,
        state,
        error,
        depthAverage: page ? averageDepth(page.notes.stations) : null,
        waterLevel: page?.notes.waterLevel,
        stationCount: page?.notes.stations.length ?? 0,
      };
    });
  }
}

function averageDepth(stations) {
  const sum = stations.reduce((total, station) => total + station.depth, 0);
  return sum / stations.length;
}

function findOccurrences(text, term) {
  const offsets = [];
  const folded = text.toLocaleLowerCase();
  let rest = 0;
  while (rest < text.length) {
    const index = folded.indexOf(term, rest);
    if (index === -1) {
      break;
    }
    offsets.push(index);
    rest = index + term.length;
  }
  return offsets;
}

export function queryReadText(pages, query) {
  const term = query.trim().toLocaleLowerCase();
  if (!term || term.length > 80) {
    return [];
  }
  const results = [];
  for (const page of pages) {
    const fields = [page.notes.summary, ...page.notes.paragraphs];
    for (const [paragraph, field] of fields.entries()) {
      for (const start of findOccurrences(field, term)) {
        const snippetStart = Math.max(0, start - 14);
        const snippetEnd = Math.min(field.length, start + term.length + 18);
        results.push({
          id: page.entry.id,
          label: page.entry.label,
          ordinal: page.entry.ordinal,
          paragraph,
          offset: start,
          before: field.slice(snippetStart, start),
          match: field.slice(start, start + term.length),
          after: field.slice(start + term.length, snippetEnd),
        });
        if (results.length === 120) {
          return results;
        }
      }
    }
  }
  return results;
}
