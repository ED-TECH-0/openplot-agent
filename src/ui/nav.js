import { state, ui } from '../core/state.js';
import { $, $$ } from '../core/utils.js';
import { closeMenu } from './menu.js';

export const TABS_L = ['chats', 'providers'];
export const TABS_R = ['tools', 'vm', 'skills', 'files', 'settings'];

export function view(v) {
  document.body.dataset.view = v;
}

export function syncNav() {
  TABS_L.forEach((t) => { $(`#pane-${t}`).hidden = t !== ui.left; });
  TABS_R.forEach((t) => { $(`#pane-${t}`).hidden = t !== ui.right; });
  $$('#segL button').forEach((b) => b.classList.toggle('on', b.dataset.go === ui.left));
  $$('#segR button').forEach((b) => b.classList.toggle('on', b.dataset.go === ui.right));
  $$('#orn button').forEach((b) => b.classList.toggle('on', b.dataset.go === ui.last));
}

export function go(name) {
  closeMenu();
  ui.last = name;
  if (name === 'chat') {
    view('chat');
    $('#input').focus();
    syncNav();
    return;
  }
  if (TABS_L.includes(name)) {
    ui.left = name;
    view('library');
  } else {
    ui.right = name;
    view('studio');
  }
  syncNav();
}

export function applyScene() {
  document.body.dataset.scene = state.settings.scene;
  const m = $('meta[name=theme-color]');
  if (m) m.content = state.settings.scene === 'daylight' ? '#dbe3ee' : '#0b1020';
}
