
import { availableSpans, progressFor, readableBytes, reportRows, spanText, stateLabels, totalsFor } from '../bench/measure.mjs';
import { button, element, setText, syncSelect } from './dom.mjs';

function listOption(volume) {
  return { value: volume.id, text: volume.edition };
}

function rowState(state) {
  return stateLabels[state] ?? state;
}

export function syncLibrary(bind, desk) {
  syncSelect(bind.edition, desk.options.volumes.map(listOption), desk.edition);
  syncSelect(bind.line, desk.options.presets.map((preset) => ({ value: preset.id, text: preset.label })), desk.line);
  bind.edition.disabled = desk.opening;
  bind.line.disabled = desk.opening;
  const lineInfo = desk.options.presets.find((preset) => preset.id === desk.line);
  setText(bind['line-detail'], lineInfo?.description ?? '');
  if (!desk.volume) return;

  const { directory, kind } = desk.volume;
  const first = directory.title + ' · ' + directory.edition;
  const counts = directory.pages.length + ' 页 · ' + readableBytes(directory.size);
  const source = kind === 'file' ? ' · ' + desk.volume.name : '';
  setText(bind['edition-summary'], first + ' · ' + counts + source);
  bind['download-volume'].href = '/download/' + desk.edition + '.rfv';
}

export function syncReadControls(bind, desk, position) {
  bind.back.disabled = !position?.canBack;
  bind.forward.disabled = !position?.canForward;
  bind.resume.disabled = !position;
  bind['handoff-window'].disabled = !desk.windowReady().length;
  bind['window-length'].value = String(desk.length);
  bind.mode.value = desk.mode;
  setText(bind.notice, desk.notice);
  if (!position) return;

  setText(bind['window-title'], position.title + ' · 卷内第 ' + position.first.ordinal + '–' + position.last.ordinal + ' 张');
  if (document.activeElement !== bind.ordinal) bind.ordinal.value = String(position.first.ordinal);
  bind.ordinal.max = desk.volume.directory.pages.length;
  const totals = progressFor(desk.window.entries(), desk.store);
  const summary = totals.ready + ' 可读 · ' + totals.reading + ' 读取中 · ' + totals.error + ' 未交付';
  setText(bind.progress, summary);
  setText(bind.available, spanText(availableSpans(desk.volume.directory, desk.store)));
}

function catalogRow(entry) {
  const checkbox = element('input', {
    type: 'checkbox',
    dataset: { action: 'select', value: entry.id },
    'aria-label': '选 ' + entry.label + ' ' + entry.title + ' 作对照',
  });
  const text = entry.ordinal + ' · ' + entry.label + ' ' + entry.title;
  const jump = button(text, 'jump', String(entry.ordinal));
  const state = element('span', { className: 'state' });
  const root = element('div', { className: 'catalog-row', dataset: { entry: entry.id } }, [checkbox, jump, state]);
  return { checkbox, jump, state, root };
}

export class CatalogPane {
  constructor(root, matchesRoot) {
    this.root = root;
    this.matchesRoot = matchesRoot;
    this.current = null;
    this.matches = null;
    this.rows = new Map();
  }

  rebuild(directory) {
    this.rows = new Map(directory.pages.map((entry) => [entry.id, catalogRow(entry)]));
    this.root.replaceChildren(...[...this.rows.values()].map((item) => item.root));
    this.root.scrollTop = 0;
  }

  sync(desk) {
    if (!desk.volume) return;
    if (this.current !== desk.volume.directory) {
      this.current = desk.volume.directory;
      this.rebuild(this.current);
    }

    const visible = new Set(desk.window.entries().map((entry) => entry.id));
    for (const [id, row] of this.rows) {
      const state = desk.store.state(id).state;
      row.root.dataset.state = state;
      row.root.dataset.window = visible.has(id) ? 'yes' : 'no';
      row.checkbox.checked = desk.inspection.members.has(id);
      setText(row.state, rowState(state));
    }

    if (desk.labelMatches !== this.matches) {
      this.matches = desk.labelMatches;
      const alternatives = desk.labelMatches.length > 1 ? desk.labelMatches : [];
      const actions = alternatives.map((entry) => button(entry.label + ' ' + entry.title, 'jump', String(entry.ordinal)));
      this.matchesRoot.replaceChildren(...actions);
    }
  }
}

export class SearchPane {
  constructor(bind) {
    this.summary = bind['search-summary'];
    this.root = bind['search-results'];
    this.before = null;
  }

  sync(desk) {
    if (this.before === desk.queryHits) return;
    this.before = desk.queryHits;
    const feedback = desk.searchTerm
      ? '“' + desk.searchTerm + '”在已读页命中 ' + desk.queryHits.length + ' 处'
      : '';
    setText(this.summary, feedback);
    const nodes = desk.queryHits.map((hit) => {
      const jump = button(undefined, 'jump', String(hit.ordinal));
      jump.append(
        hit.label + ' · ' + hit.before,
        element('mark', { text: hit.match }),
        hit.after,
      );
      return element('li', {}, [jump]);
    });
    this.root.replaceChildren(...nodes);
  }
}

function comparisonCard(reading) {
  const { entry, state, stationCount, waterLevel, depthAverage, error } = reading;
  const status = element('p', { className: 'state', text: rowState(state) });
  const root = element('div', {
    className: 'comparison-card',
    dataset: { comparison: entry.id, state },
  }, [element('strong', { text: entry.label + ' · ' + entry.title }), status]);
  if (state === 'ready') {
    root.append(
      element('p', { text: waterLevel }),
      element('p', { text: stationCount + ' 记录 · 平均水深 ' + depthAverage.toFixed(2) + ' m' }),
    );
  } else if (error) {
    root.append(element('p', { text: error }), button('重读该页', 'retry', entry.id));
  }
  return root;
}

export class ComparisonPane {
  constructor(bind) {
    this.root = bind.inspection;
    this.read = bind['read-selection'];
    this.send = bind['handoff-selection'];
    this.cacheKey = null;
  }

  sync(desk) {
    if (!desk.volume) {
      this.read.disabled = true;
      this.send.disabled = true;
      return;
    }
    const readings = desk.inspection.readings(desk.volume.directory, desk.store);
    const current = JSON.stringify(readings);
    this.read.disabled = !readings.length;
    this.send.disabled = !readings.some((reading) => reading.state === 'ready');
    if (current === this.cacheKey) return;
    this.cacheKey = current;
    this.root.replaceChildren(...readings.map(comparisonCard));
  }
}

function metric(label, value) {
  return element('div', {}, [element('dt', { text: label }), element('dd', { text: String(value) })]);
}

function millis(time) {
  return time === null ? '—' : time.toFixed(1) + ' ms';
}

function traceLine(row) {
  const status = row.status === null ? rowState(row.state) : row.status + ' · ' + rowState(row.state);
  const cells = [
    row.item,
    row.owner + '／' + row.source,
    row.range || '—',
    status,
    readableBytes(row.bytes),
    millis(row.firstByteMs),
    millis(row.elapsedMs),
  ].map((text) => element('td', { text }));
  return element('tr', {
    title: row.error || row.responseRange,
    dataset: { source: row.source, owner: row.owner, state: row.state, request: row.id },
  }, cells);
}

export function syncLedger(bind, desk) {
  bind['trace-download'].disabled = !desk.trace;
  if (!desk.trace) return;
  const rows = reportRows(desk.trace, desk.filter);
  const summary = totalsFor(rows);
  bind['trace-totals'].replaceChildren(
    metric('HTTP 笔数', summary.requests),
    metric('本地记录', summary.copies),
    metric('到脚本字节', readableBytes(summary.scriptBytes)),
    metric('在途／失败／取消', [summary.active, summary.failed, summary.aborted].join(' / ')),
    metric('明细覆盖时长', millis(summary.elapsed)),
  );
  bind['trace-rows'].replaceChildren(...rows.map(traceLine));
}
