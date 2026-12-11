
import { budgetFor, interpretBudget } from '../bench/budget.mjs';
import { readableBytes, stateLabels } from '../bench/measure.mjs';
import { element, setText } from './dom.mjs';

function label(text, control) {
  return element('label', {}, [element('span', { text }), control]);
}

function metric(labelText, value) {
  return element('div', {}, [
    element('dt', { text: labelText }),
    element('dd', { text: value }),
  ]);
}

function listRow(item) {
  const title = item.entry.label + ' · ' + item.entry.title;
  return element('li', {}, [
    element('span', { text: title }),
    element('span', { text: readableBytes(item.entry.bytes) }),
    element('span', { text: stateLabels[item.state], className: 'state' }),
  ]);
}

export class BudgetPane {
  constructor(root, desk) {
    this.desk = desk;
    this.cacheKey = '';
    this.scope = element('select', {}, [
      element('option', { value: 'window', text: '当前阅读窗' }),
      element('option', { value: 'following', text: '下一窗' }),
      element('option', { value: 'comparison', text: '图页对照' }),
    ]);
    this.full = element('input', { type: 'checkbox' });
    this.limit = element('input', {
      type: 'number', min: '1', max: '1000000', step: '1', placeholder: '可不填',
    });
    this.result = element('div');
    this.message = element('p', { className: 'small', role: 'status' });
    this.content = element('details', { className: 'budget-pane' }, [
      element('summary', { text: '估算下一笔交付' }),
      element('div', { className: 'profile-controls' }, [
        label('估算范围', this.scope),
        label('假设从空白开始', this.full),
        label('预算（KiB）', this.limit),
      ]),
      this.message,
      this.result,
    ]);
    root.append(this.content);
    this.content.addEventListener('toggle', () => this.sync());
    this.scope.addEventListener('change', () => this.sync());
    this.full.addEventListener('change', () => this.sync());
    this.limit.addEventListener('input', () => this.sync());
  }

  sync() {
    if (!this.content.open) return;
    const budget = budgetFor(this.desk, this.scope.value, this.full.checked);
    const input = this.limit.value;
    const states = budget.entries.map((item) => item.entry.id + ':' + item.state);
    const key = JSON.stringify([
      this.desk.generation, this.scope.value, this.full.checked, input, states,
    ]);
    if (key === this.cacheKey) return;
    this.cacheKey = key;
    if (!budget.entries.length) {
      setText(this.message, '该范围没有图页可估算。');
      this.result.replaceChildren();
      return;
    }

    const deliver = budget.source === '本地'
      ? (this.full.checked ? budget.bytes : budget.extra)
      : budget.rangeBytes;
    let feedback;
    try {
      const threshold = interpretBudget(input);
      feedback = threshold === null
        ? '估算基于当前线路和图页地址。'
        : deliver > threshold
          ? '估算超出 ' + readableBytes(deliver - threshold)
          : '估算余量 ' + readableBytes(threshold - deliver);
    } catch (error) {
      feedback = error.message;
    }
    setText(this.message, feedback);

    const labelText = budget.source === '本地' ? '预计卷内取读' : '预计 HTTP 正文';
    const details = element('dl', { className: 'metrics' }, [
      metric('图页正文', readableBytes(budget.bytes)),
      metric('跨度中的间隙', readableBytes(budget.gaps)),
      metric(labelText, readableBytes(deliver)),
      metric('预计 HTTP 笔数', String(budget.networkRequests)),
    ]);
    const pages = element('ul', { className: 'budget-addresses' }, budget.entries.map(listRow));
    const gaps = budget.comparisons.length
      ? budget.comparisons.map((gap) => gap.from + ' 至 ' + gap.to + ' 间隔 ' + readableBytes(gap.bytes)).join('、')
      : '地址连续';
    this.result.replaceChildren(details, pages, element('p', { className: 'small', text: gaps }));
  }
}
