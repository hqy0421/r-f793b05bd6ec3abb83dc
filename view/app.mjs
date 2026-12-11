
import { Desk } from '../bench/desk.mjs';
import { hrefFor } from '../bench/navigation.mjs';
import { reportRows } from '../bench/measure.mjs';
import { downloadHandoff, downloadSheetNotes, makeHandoff } from '../handoff/documents.mjs';
import { downloadDrawnSheet } from '../handoff/image.mjs';
import { downloadTrace } from '../handoff/report.mjs';
import { uiBindings } from './dom.mjs';
import { CatalogPane, ComparisonPane, SearchPane, syncLedger, syncLibrary, syncReadControls } from './panels.mjs';
import { SheetsPane } from './sheets.mjs';
import { CoveragePane } from './coverage.mjs';
import { HandoffCheckPane } from './handoff-check.mjs';
import { ProfilePane } from './profile.mjs';
import { WaterfallPane } from './waterfall.mjs';
import { BudgetPane } from './budget.mjs';

const bind = uiBindings();
const catalog = new CatalogPane(bind.catalog, bind['label-matches']);
const sheets = new SheetsPane(bind.viewport);
const comparison = new ComparisonPane(bind);
const search = new SearchPane(bind);
let frame = null;
const desk = new Desk(requestPaint);
const coverage = new CoveragePane(document.getElementById('coverage-detail'));
const review = new HandoffCheckPane(document.getElementById('handoff-check'), () => desk.volume?.directory);
const profile = new ProfilePane(document.getElementById('station-profile'), desk);
const waterfall = new WaterfallPane(document.getElementById('trace-waterfall'));
const budget = new BudgetPane(document.getElementById('byte-budget'), desk);

function paint() {
  frame = null;
  syncLibrary(bind, desk);
  syncReadControls(bind, desk, desk.window?.describe());
  catalog.sync(desk);
  sheets.sync(desk);
  comparison.sync(desk);
  search.sync(desk);
  syncLedger(bind, desk);
  coverage.sync(desk);
  review.sync();
  profile.sync();
  budget.sync();
  if (desk.trace) {
    bind.viewport.dataset.run = desk.trace.key;
    waterfall.update(reportRows(desk.trace, desk.filter), desk.volume?.directory, desk.trace);
  }
}

function requestPaint() {
  frame ??= requestAnimationFrame(paint);
}

function handlePacket(which) {
  if (!desk.volume) return;
  const { directory } = desk.volume;
  const isWindow = which === 'window';
  const requested = isWindow ? desk.window.entries() : desk.inspection.entries(directory);
  const ready = isWindow ? desk.windowReady() : desk.inspection.ready(directory, desk.store);
  const packet = makeHandoff(directory, requested, ready, which);
  if (!packet.count.included) {
    desk.show('当前还没有可交接的页');
    return;
  }
  downloadHandoff(packet, directory);
  desk.show('交接件含 ' + packet.count.included + ' 页，缺 ' + packet.count.missing + ' 页');
}

async function runSheetAction(action, value) {
  if (!desk.volume) return;
  const { directory } = desk.volume;
  const entry = directory.get(value);
  if (!entry) return;
  if (action === 'retry') {
    await desk.retry(value);
  } else if (action === 'link') {
    try {
      await navigator.clipboard.writeText(hrefFor(entry, desk.edition));
      desk.show('已复制 ' + entry.label + ' 的定位');
    } catch {
      desk.show('定位地址 ' + hrefFor(entry, desk.edition));
    }
  } else if (action === 'notes') {
    const page = desk.store.ready(value);
    if (page) downloadSheetNotes(directory, page);
  } else if (action === 'image') {
    const canvas = sheets.canvas(value);
    if (canvas) {
      try {
        await downloadDrawnSheet(canvas, directory, entry);
      } catch (error) {
        desk.show(error.message);
      }
    }
  }
}

function actionFrom(event) {
  return event.target.closest('[data-action]');
}

document.addEventListener('click', (event) => {
  const target = actionFrom(event);
  if (!target || target.tagName === 'INPUT') return;
  const { action, value } = target.dataset;
  if (action === 'jump') {
    desk.navigate(Number(value));
  } else {
    void runSheetAction(action, value);
  }
});

bind.catalog.addEventListener('change', (event) => {
  const target = actionFrom(event);
  if (target?.dataset.action === 'select') {
    desk.toggleInspection(target.dataset.value);
  }
});

function onSubmit(form, operation) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    operation();
  });
}

onSubmit(bind['jump-form'], () => desk.navigate(Number(bind.ordinal.value)));
onSubmit(bind['label-form'], () => desk.findLabel(bind['label-input'].value));
onSubmit(bind['search-form'], () => desk.search(bind['search-input'].value));
bind.edition.addEventListener('change', () => desk.openServer(bind.edition.value, bind.line.value));
bind.line.addEventListener('change', () => desk.openServer(bind.edition.value, bind.line.value));
bind['volume-file'].addEventListener('change', () => {
  const file = bind['volume-file'].files[0];
  if (file) {
    void desk.openLocal(file);
    bind['volume-file'].value = '';
  }
});
bind['window-length'].addEventListener('change', () => desk.setLength(Number(bind['window-length'].value)));
bind.mode.addEventListener('change', () => desk.setMode(bind.mode.value));
bind.back.addEventListener('click', () => desk.step(-1));
bind.forward.addEventListener('click', () => desk.step(1));
bind.resume.addEventListener('click', () => desk.resume());
bind['read-selection'].addEventListener('click', () => desk.fetchInspection());
bind['handoff-window'].addEventListener('click', () => handlePacket('window'));
bind['handoff-selection'].addEventListener('click', () => handlePacket('inspection'));
bind['trace-filter'].addEventListener('change', () => {
  desk.filter = bind['trace-filter'].value;
  requestPaint();
});
bind['trace-download'].addEventListener('click', () => {
  if (desk.trace && desk.volume) {
    downloadTrace(reportRows(desk.trace, desk.filter), desk.volume.directory);
  }
});

requestPaint();
void desk.boot();
