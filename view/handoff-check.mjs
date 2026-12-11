
import { checkHandoff, openHandoff } from '../handoff/check.mjs';
import { element, setText } from './dom.mjs';

const statuses = new Map([
  ['checked', '相符'],
  ['address', '地址有差异'],
  ['fingerprint', '指纹有差异'],
  ['unmapped', '无法匹配'],
  ['missing', '缺页'],
  ['unverified', '待同版'],
  ['record', '记录不完整'],
  ['duplicate', '重复'],
]);

export class HandoffCheckPane {
  constructor(root, currentDirectory) {
    this.directory = currentDirectory;
    this.packet = null;
    this.lastDirectory = undefined;
    this.generation = 0;
    this.summary = element('p', { className: 'small', role: 'status', text: '打开交接单可核对图号、页地址和缺页。' });
    this.output = element('ul', { className: 'check-results' });
    const input = element('input', { type: 'file', id: 'check-file', accept: '.json,application/json' });
    const label = element('label', { className: 'file-label', text: '打开交接单' }, [input]);
    root.append(label, this.summary, this.output);
    input.addEventListener('change', () => {
      const file = input.files[0];
      if (file) void this.open(file);
      input.value = '';
    });
  }

  async open(file) {
    const request = ++this.generation;
    this.packet = null;
    this.output.replaceChildren();
    setText(this.summary, '读取交接单…');
    try {
      const packet = await openHandoff(file);
      if (request !== this.generation) return;
      this.packet = packet;
      this.display();
    } catch (error) {
      if (request === this.generation) setText(this.summary, error.message);
    }
  }

  sync() {
    if (this.packet && this.directory() !== this.lastDirectory) this.display();
  }

  display() {
    this.lastDirectory = this.directory();
    try {
      const result = checkHandoff(this.packet, this.lastDirectory);
      const counts = '核对相符 ' + result.accepted + '／随件 ' + result.included + '／列缺 ' + result.missing;
      setText(this.summary, result.heading + ' · ' + counts);
      this.output.replaceChildren(
        ...result.overview.map((text) => element('li', { text, className: 'small' })),
        ...result.rows.map((row) => element('li', {
          dataset: { check: row.code },
        }, [
          element('strong', { text: row.label + ' · ' + statuses.get(row.code) }),
          element('p', { className: 'small', text: row.detail }),
        ])),
      );
    } catch (error) {
      setText(this.summary, error.message);
      this.output.replaceChildren();
    }
  }
}
