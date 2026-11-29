// Tuning panel: one slider per PARAMS entry, live values, reset to defaults. Toggle with T.
import { PARAMS, DEFAULTS } from './config.js';

export function createPanel(root, params) {
  const box = document.createElement('div');
  box.id = 'panel';
  box.hidden = true;
  const head = document.createElement('div');
  head.className = 'ph';
  head.textContent = 'Tuning (T to hide)';
  box.appendChild(head);
  const rows = {};
  const fmt = (p, v) => (p.step < 1 ? v.toFixed(String(p.step).split('.')[1].length) : String(v));
  for (const p of PARAMS) {
    const row = document.createElement('label');
    const name = document.createElement('span');
    name.textContent = p.label;
    const val = document.createElement('output');
    const input = document.createElement('input');
    Object.assign(input, { type: 'range', min: p.min, max: p.max, step: p.step, value: params[p.key] });
    input.dataset.key = p.key;
    input.addEventListener('input', () => { params[p.key] = Number(input.value); val.value = fmt(p, params[p.key]); });
    val.value = fmt(p, params[p.key]);
    row.append(name, val, input);
    box.appendChild(row);
    rows[p.key] = { input, val, p };
  }
  const status = document.createElement('div');
  status.className = 'pq';
  head.after(status);
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.textContent = 'Reset to defaults';
  box.appendChild(reset);
  function sync() { for (const k in rows) { const r = rows[k]; r.input.value = params[k]; r.val.value = fmt(r.p, params[k]); } }
  reset.addEventListener('click', () => { Object.assign(params, DEFAULTS); sync(); });
  // keep clicks on the panel from dashing
  box.addEventListener('pointerdown', (e) => e.stopPropagation());
  root.appendChild(box);
  return { el: box, sync, toggle(on = box.hidden) { box.hidden = !on; }, setStatus(t) { if (status.textContent !== t) status.textContent = t; } };
}
