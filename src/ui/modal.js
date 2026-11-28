import { $, esc, h } from '../core/utils.js';
import { icon } from './icons.js';

export function openModal(title, body, opts = {}) {
  const v = h(`<div class="veil"><div class="modal ${opts.wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header><span>${esc(title)}</span><span class="spacer"></span><button class="mini" data-x aria-label="Close">${icon('x', 18)}</button></header><div class="mb"></div></div></div>`);
  const mb = $('.mb', v);
  if (typeof body === 'string') mb.innerHTML = body;
  else mb.appendChild(body);
  const escHandler = (e) => { if (e.key === 'Escape') close(); };
  const close = () => {
    v.remove();
    document.removeEventListener('keydown', escHandler);
  };
  v.addEventListener('pointerdown', (e) => { if (e.target === v) close(); });
  $('[data-x]', v).onclick = close;
  document.addEventListener('keydown', escHandler);
  document.body.appendChild(v);
  v.close = close;
  return v;
}
