
import { stateLabels } from '../bench/measure.mjs';
import { button, element } from './dom.mjs';
import { drawMap } from './draw.mjs';

function stationNode(station) {
  return element('li', {}, [
    element('strong', { text: station.name }),
    element('div', { text: station.depth.toFixed(2) + ' m' }),
    element('div', { text: station.note }),
  ]);
}

function sheetBody(page) {
  const description = [
    element('p', { text: page.notes.summary, dataset: { paragraph: 0 } }),
    ...page.notes.paragraphs.map((text, index) => element('p', {
      text,
      dataset: { paragraph: index + 1 },
    })),
  ];
  const canvas = element('canvas', {
    role: 'img',
    'aria-label': page.entry.title + '测绘栅格',
  });
  drawMap(canvas, page);
  const figure = element('figure', {}, [
    canvas,
    element('figcaption', {
      text: '测绘栅格 ' + page.width + ' × ' + page.height + ' · 标称比例 ' + page.notes.scale,
    }),
  ]);
  const list = element('ul', { className: 'station-list' }, page.notes.stations.map(stationNode));
  return element('div', { className: 'sheet-details' }, [
    ...description,
    figure,
    element('p', { text: page.notes.waterLevel }),
    list,
  ]);
}

function createSheet(entry) {
  const actions = element('div', { className: 'sheet-actions' });
  const heading = element('div', {}, [
    element('h3', { text: entry.label + ' · ' + entry.title }),
    element('p', { text: '卷内第 ' + entry.ordinal + ' 张 · ' + entry.sector, className: 'small' }),
  ]);
  const body = element('div');
  const root = element('article', {
    className: 'sheet',
    dataset: { sheet: entry.id, ordinal: entry.ordinal },
  }, [element('header', {}, [heading, actions]), body]);
  return { root, actions, body, state: undefined, page: null, error: '' };
}

function showSheet(slot, entry, record, mode) {
  slot.root.dataset.mode = mode;
  if (slot.state === record.state && slot.page === record.page && slot.error === record.error) {
    return;
  }
  slot.root.dataset.state = record.state;
  slot.state = record.state;
  slot.page = record.page;
  slot.error = record.error;
  const actions = [button('复制定位', 'link', entry.id)];
  if (record.page) {
    actions.push(button('正文交接', 'notes', entry.id), button('下载图件', 'image', entry.id));
    slot.body.replaceChildren(sheetBody(record.page));
  } else {
    const reason = record.error ? ' · ' + record.error : '';
    slot.body.replaceChildren(element('p', {
      className: 'sheet-status',
      text: stateLabels[record.state] + reason,
    }));
    if (record.state === 'error') actions.push(button('重读该页', 'retry', entry.id));
  }
  slot.actions.replaceChildren(...actions);
}

export class SheetsPane {
  constructor(root) {
    this.root = root;
    this.slots = new Map();
    this.session = null;
    this.windowKey = 0;
  }

  sync(desk) {
    if (!desk.window) return;
    const entries = desk.window.entries();
    if (this.session !== desk.store || this.windowKey !== desk.lifecycle) {
      const prior = this.session === desk.store ? this.slots : new Map();
      this.session = desk.store;
      this.windowKey = desk.lifecycle;
      this.slots = new Map(entries.map((entry) => [entry.id, prior.get(entry.id) ?? createSheet(entry)]));
      this.root.replaceChildren(...[...this.slots.values()].map((slot) => slot.root));
      this.root.scrollTop = 0;
    }
    for (const entry of entries) {
      showSheet(this.slots.get(entry.id), entry, desk.store.state(entry.id), desk.window.mode);
    }
  }

  canvas(id) {
    return this.slots.get(id)?.root.querySelector('canvas');
  }
}
