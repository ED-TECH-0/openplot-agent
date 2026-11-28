import { $, esc, h } from '../core/utils.js';

export function toast(msg, ms = 2600) {
  const t = h(`<div class="toast">${esc(msg)}</div>`);
  $('#toasts').appendChild(t);
  setTimeout(() => {
    t.style.transition = 'opacity .3s';
    t.style.opacity = '0';
    setTimeout(() => t.remove(), 300);
  }, ms);
}
