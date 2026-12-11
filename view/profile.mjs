
import { collectStations, parseDepthFilter, plotStation, profileExtent, profiles } from '../bench/profile.mjs';
import { downloadStations } from '../handoff/stations.mjs';
import { button, element, setText } from './dom.mjs';

const depth = (value) => value.toFixed(2) + ' m';

function labeled(label, control) {
  return element('label', {}, [element('span', { text: label }), control]);
}

function rangeControl(placeholder) {
  return element('input', { type: 'number', step: 'any', inputmode: 'decimal', placeholder });
}

function pointBar(station, extent) {
  const region = plotStation(station, extent);
  const bar = element('span', { className: 'depth-bar', 'aria-hidden': 'true' });
  bar.style.left = region.offset + '%';
  bar.style.width = region.width + '%';
  const chart = element('span', { className: 'depth-track', 'aria-hidden': 'true' }, [bar]);
  return element('li', { dataset: { station: station.key } }, [
    button(station.name, 'jump', String(station.page)),
    chart,
    element('span', { text: depth(station.depth), className: 'depth-value' }),
  ]);
}

function metric(label, value) {
  return element('div', {}, [
    element('dt', { text: label }),
    element('dd', { text: value }),
  ]);
}

export class ProfilePane {
  constructor(root, desk) {
    this.desk = desk;
    this.source = element('select', {}, [
      element('option', { value: 'window', text: '当前阅读窗' }),
      element('option', { value: 'selection', text: '所选对照页' }),
    ]);
    this.order = element('select', {}, [...profiles].map(([value, text]) => element('option', { value, text })));
    this.query = element('input', { type: 'search', placeholder: '图号、测点或备注', maxlength: 80 });
    this.start = rangeControl('任意');
    this.end = rangeControl('任意');
    this.save = element('button', { type: 'button', text: '下载测点表' });
    this.heading = element('summary', { text: '查看测点水深' });
    this.overview = element('p', { className: 'small', role: 'status' });
    this.metrics = element('dl', { className: 'metrics' });
    this.bars = element('ol', { className: 'depth-list', 'aria-label': '测点深度' });
    this.pane = element('details', { className: 'profile-pane' }, [
      this.heading,
      element('div', { className: 'profile-controls' }, [
        labeled('测点来源', this.source),
        labeled('排序', this.order),
        labeled('筛选', this.query),
        labeled('最低水深', this.start),
        labeled('最高水深', this.end),
        this.save,
      ]),
      this.overview,
      this.metrics,
      this.bars,
    ]);
    root.append(this.pane);
    this.source.addEventListener('change', () => this.sync());
    this.order.addEventListener('change', () => this.sync());
    for (const input of [this.query, this.start, this.end]) {
      input.addEventListener('input', () => this.sync());
    }
    this.pane.addEventListener('toggle', () => this.sync());
    this.save.addEventListener('click', () => this.download());
    this.previous = '';
    this.points = [];
  }

  download() {
    if (this.points.length && this.desk.volume) {
      downloadStations(this.points, this.desk.volume.directory);
    }
  }

  pages() {
    if (this.source.value === 'window') return this.desk.windowReady();
    if (!this.desk.volume) return [];
    return this.desk.inspection.ready(this.desk.volume.directory, this.desk.store);
  }

  sync() {
    if (!this.pane.open) return;
    const pages = this.pages();
    const key = [
      this.desk.generation, this.source.value, this.order.value, this.query.value,
      this.start.value, this.end.value, ...pages.map((page) => page.entry.checksum),
    ].join('|');
    if (this.previous === key) return;
    this.previous = key;
    let result;
    try {
      const filter = parseDepthFilter(this.start.value, this.end.value);
      result = collectStations(pages, this.order.value, this.query.value, filter.lower, filter.upper);
    } catch (error) {
      this.points = [];
      this.save.disabled = true;
      setText(this.overview, error.message);
      this.metrics.replaceChildren();
      this.bars.replaceChildren();
      return;
    }
    this.points = result.points;
    this.save.disabled = !result.points.length;
    const message = result.total
      ? '有 ' + result.total + ' 个符合条件的测点' + (result.hidden ? '，当前展示前 ' + result.points.length + ' 个' : '')
      : '所选图页中暂无可显示的测点';
    setText(this.overview, message);

    const extent = profileExtent(result.points);
    const stats = extent.stats;
    this.metrics.replaceChildren();
    if (stats) {
      this.metrics.append(
        metric('图页数', String(stats.sheets)),
        metric('最浅', depth(stats.lowest.depth)),
        metric('最深', depth(stats.highest.depth)),
        metric('平均', depth(stats.mean)),
        metric('标准差', depth(stats.deviation)),
      );
    }
    this.bars.replaceChildren(...result.points.map((point) => pointBar(point, extent)));
  }
}
