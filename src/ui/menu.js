import { esc, h } from '../core/utils.js';
import { icon } from './icons.js';

let curMenu = null;

export function closeMenu() {
  if (curMenu) {
    curMenu.remove();
    curMenu = null;
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => {
    if (curMenu && !curMenu.contains(e.target)) closeMenu();
  }, true);
}

export function menu(anchor, items) {
  closeMenu();
  const m = h('<div class="menu"></div>');
  items.forEach((it) => {
    const b = h(`<button>${it.ic ? icon(it.ic, 16) : ''}<span>${esc(it.label)}</span></button>`);
    b.onclick = () => {
      closeMenu();
      it.fn();
    };
    m.appendChild(b);
  });
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  const mw = m.offsetWidth;
  const mh = m.offsetHeight;
  const x = Math.min(innerWidth - mw - 10, Math.max(10, r.right - mw));
  let y = r.bottom + 8;
  if (y + mh > innerHeight - 10) y = Math.max(10, r.top - mh - 8);
  m.style.left = `${x}px`;
  m.style.top = `${y}px`;
  curMenu = m;
}
