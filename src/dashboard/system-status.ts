type SumState = 'ok' | 'warn' | 'error' | 'off' | 'info';

export function setSum(id: string, state: SumState, text: string, title = ''): void {
  const el = document.getElementById(id)!;
  el.dataset.state = state;
  if (el.dataset.summary !== text) {
    el.dataset.summary = text;
    const separator = text.indexOf(': ');
    const label = document.createElement('span');
    label.className = 'sum-label';
    label.textContent = text.slice(0, separator);
    const value = document.createElement('strong');
    value.className = 'sum-value';
    value.textContent = text.slice(separator + 2);
    el.replaceChildren(label, value);
  }
  el.title = title;
}
