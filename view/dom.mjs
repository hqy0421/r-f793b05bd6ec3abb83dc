
export function element(tag, { className, text, dataset, ...attrs } = {}, children = []) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  if (dataset) Object.assign(node.dataset, dataset);
  for (const [name, value] of Object.entries(attrs)) {
    if (value !== undefined && value !== null) node.setAttribute(name, value);
  }
  if (children.length) node.append(...children);
  return node;
}

export function button(text, action, value) {
  return element('button', { text, type: 'button', dataset: { action, value } });
}

export function syncSelect(select, options, value) {
  const other = Array.from(select.options);
  if (other.length !== options.length || other.some((option, index) => option.value !== options[index].value)) {
    select.replaceChildren(...options.map((item) => element('option', item)));
  }
  if (value && select.value !== value) select.value = value;
}

export function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

export function uiBindings() {
  const ids = [
    'edition-summary', 'download-volume', 'edition', 'line', 'line-detail', 'volume-file',
    'label-form', 'label-input', 'label-matches', 'catalog', 'search-form', 'search-input',
    'search-summary', 'search-results', 'window-title', 'back', 'forward', 'jump-form',
    'ordinal', 'window-length', 'mode', 'resume', 'progress', 'available', 'handoff-window',
    'notice', 'viewport', 'read-selection', 'handoff-selection', 'inspection', 'trace-filter',
    'trace-download', 'trace-totals', 'trace-rows',
  ];
  return Object.fromEntries(ids.map((id) => [id, document.getElementById(id)]));
}
