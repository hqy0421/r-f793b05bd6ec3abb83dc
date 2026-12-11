
import { coverageSummary, coveredBy, sectionHint, sectorCoverage } from '../bench/coverage.mjs';
import { stateLabels } from '../bench/measure.mjs';
import { button, element, setText } from './dom.mjs';

function sectorCount(header, count) {
  return element('h3', { text: header }, [
    element('span', { className: 'small', text: ' · ' + count }),
  ]);
}

function cellButton(cell) {
  const control = button(cell.entry.label, 'jump', cell.target);
  control.title = sectionHint(cell, stateLabels);
  control.dataset.state = cell.state;
  control.className = 'coverage-cell';
  control.setAttribute('aria-label', control.title);
  return control;
}

export class CoveragePane {
  constructor(root) {
    this.source = null;
    this.key = '';
    this.detail = element('details', { className: 'coverage-pane' });
    this.summary = element('summary', { text: '查看分区可用情况' });
    this.note = element('p', { className: 'small', text: '点图号可打开其阅读窗。' });
    this.filter = element('select', { 'aria-label': '可用页筛选' }, [
      element('option', { value: 'all', text: '全部图页' }),
      element('option', { value: 'ready', text: '可读图页' }),
      element('option', { value: 'pending', text: '待交付图页' }),
    ]);
    this.grid = element('div', { className: 'coverage-grid' });
    this.detail.append(this.summary, this.note, this.filter, this.grid);
    root.append(this.detail);
    this.detail.addEventListener('toggle', () => this.refresh());
    this.filter.addEventListener('change', () => this.refresh());
  }

  sync(desk) {
    this.source = desk;
    this.refresh();
  }

  refresh() {
    if (!this.detail.open || !this.source?.volume) return;
    const { volume, store, generation } = this.source;
    const sectors = sectorCoverage(volume.directory, store);
    const states = sectors.flatMap((sector) => sector.cells.map((cell) => cell.state + cell.error));
    const key = JSON.stringify([generation, this.filter.value, states]);
    if (key === this.key) return;
    this.key = key;
    let matched = 0;
    const contents = [];
    for (const sector of sectors) {
      const cells = coveredBy(sector, this.filter.value);
      if (!cells.length) continue;
      matched += cells.length;
      contents.push(element('section', { className: 'coverage-sector' }, [
        sectorCount(sector.label, coverageSummary(sector)),
        element('div', { className: 'coverage-cells' }, cells.map(cellButton)),
      ]));
    }
    const active = document.activeElement?.dataset.value;
    this.grid.replaceChildren(...contents);
    if (active) {
      this.grid.querySelector('[data-value="' + active + '"]')?.focus({ preventScroll: true });
    }
    setText(this.note, matched ? '列出 ' + matched + ' 张图，可点图号打开阅读窗。' : '没有符合当前条件的图页。');
  }
}
