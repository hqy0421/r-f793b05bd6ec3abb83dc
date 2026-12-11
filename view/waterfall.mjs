
import { describeAddresses, scaleFor, segments } from '../bench/waterfall.mjs';
import { readableBytes, stateLabels } from '../bench/measure.mjs';
import { element, setText } from './dom.mjs';

function milliseconds(time) {
  if (time === null) return '—';
  return time < 1000 ? time.toFixed(1) + ' ms' : (time / 1000).toFixed(2) + ' s';
}

function labelValue(label, value) {
  return element('div', {}, [
    element('dt', { text: label }),
    element('dd', { text: value }),
  ]);
}

function axis(scale) {
  const marks = scale.ticks.map((tick) => {
    const label = element('span', { text: milliseconds(tick) });
    label.style.left = String((tick / scale.width) * 100) + '%';
    return label;
  });
  return element('div', { className: 'timing-axis', 'aria-hidden': 'true' }, marks);
}

function band(kind, dimensions) {
  const node = element('span', { className: 'timing-' + kind });
  node.style.left = dimensions.left + '%';
  node.style.width = dimensions.width + '%';
  return node;
}

function lane(row, scale) {
  const { wait, body } = segments(row, scale);
  const title = row.item + ' · ' + row.owner;
  const track = element('span', { className: 'timing-track', 'aria-hidden': 'true' }, [
    band('wait', wait),
    band('body', body),
  ]);
  return element('button', {
    type: 'button',
    className: 'timing-lane',
    title: title + ' · ' + milliseconds(row.elapsedMs),
    dataset: { timing: row.id, status: row.state },
    'aria-pressed': 'false',
  }, [
    element('span', { className: 'timing-title', text: row.item }),
    track,
  ]);
}

function addressList(row, directory) {
  const { addresses, related } = describeAddresses(row, directory);
  const lines = [
    { label: '首字节', value: milliseconds(row.firstByteMs) },
    { label: '总耗时', value: milliseconds(row.elapsedMs) },
    { label: '脚本收到／取用', value: readableBytes(row.bytes) + '／' + readableBytes(row.useful) },
    { label: '读取批次', value: String(row.chunks) },
    ...addresses,
  ];
  if (row.error) lines.push({ label: '交付记录', value: row.error });
  const values = element('dl', { className: 'metrics' }, lines.map(({ label, value }) => labelValue(label, value)));
  const rangeDigest = related.length
    ? related.map((entry) => entry.label + ' ' + entry.title + '（' + readableBytes(entry.overlap) + '）').join('、')
    : '无卷页范围可对照';
  return [
    values,
    element('p', { className: 'small', text: '请求地址对应页 · ' + rangeDigest }),
  ];
}

export class WaterfallPane {
  constructor(root) {
    this.rows = [];
    this.directory = null;
    this.source = null;
    this.selected = null;
    this.key = '';
    this.open = element('details', { className: 'waterfall-pane' });
    this.title = element('summary', { text: '查看交付时序' });
    this.graph = element('div', { className: 'timing-graph' });
    this.output = element('div', { className: 'timing-detail' });
    this.note = element('p', {
      className: 'small',
      text: '灰段为等待首字节，彩色段为脚本收取正文。可点选一行查看请求地址。',
    });
    this.open.append(this.title, this.note, this.graph, this.output);
    root.append(this.open);

    this.open.addEventListener('toggle', () => {
      if (this.open.open) this.syncGraph();
    });
    this.graph.addEventListener('click', (event) => {
      const control = event.target.closest('[data-timing]');
      if (!control) return;
      this.selected = Number(control.dataset.timing);
      this.showDetail();
    });
  }

  update(rows, directory, source) {
    this.rows = rows;
    this.directory = directory;
    if (source !== this.source) {
      this.source = source;
      this.selected = null;
      this.key = '';
    }
    if (this.open.open) this.syncGraph();
  }

  syncGraph() {
    const rows = this.rows;
    setText(this.title, '查看交付时序（' + rows.length + ' 条）');
    const stateKey = rows.map((row) => [row.id, row.state, row.status, row.bytes, Math.floor(row.elapsedMs / 25)].join(':')).join(',');
    if (stateKey !== this.key) {
      this.key = stateKey;
      const scale = scaleFor(rows);
      const previousScroll = this.graph.scrollTop;
      const active = document.activeElement?.dataset.timing;
      this.graph.replaceChildren(axis(scale), ...rows.map((row) => lane(row, scale)));
      if (active) this.graph.querySelector('[data-timing="' + active + '"]')?.focus({ preventScroll: true });
      this.graph.scrollTop = previousScroll;
    }
    this.showDetail();
  }

  showDetail() {
    const row = this.rows.find((item) => item.id === this.selected);
    for (const node of this.graph.querySelectorAll('[data-timing]')) {
      node.setAttribute('aria-pressed', String(Number(node.dataset.timing) === this.selected));
    }
    if (!row) {
      this.output.replaceChildren(element('p', { className: 'small', text: '选择请求查看明细。' }));
      return;
    }
    const state = stateLabels[row.state] ?? row.state;
    const heading = element('h3', { text: row.item + ' · ' + row.owner + ' · ' + state });
    this.output.replaceChildren(heading, ...addressList(row, this.directory));
  }
}
