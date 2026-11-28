import { state, ui, newChatObj, cur, prov } from './core/state.js';
import { $, $$ } from './core/utils.js';
import { icon, LOGO } from './ui/icons.js';
import { toast } from './ui/toast.js';
import { go, syncNav, applyScene } from './ui/nav.js';
import { renderHeader, renderMsgs, bindChatEvents } from './ui/chat.js';
import { renderChats, renderProviders, newChat, setLibraryChatCallbacks, bindLibraryEvents, fetchModels } from './ui/library.js';
import { renderTools, renderSkills, renderFiles, renderSettings, setStudioImportCallback, bindStudioEvents } from './ui/studio.js';
import { renderVmPane, bindVmPaneEvents, ensureVmBooted } from './ui/vm-panel.js';
import { autosize } from './features/voice.js';

function renderAll() {
  applyScene();
  renderHeader();
  renderChats();
  renderProviders();
  renderTools();
  renderVmPane();
  renderSkills();
  renderFiles();
  renderSettings();
  renderMsgs();
  syncNav();
}

function bindGlobalEvents() {
  document.addEventListener('click', (e) => {
    const g = e.target.closest('[data-go]');
    if (g) { go(g.dataset.go); return; }
    const sug = e.target.closest('[data-sug]');
    if (sug) {
      const i = $('#input');
      i.value = sug.dataset.sug;
      autosize();
      i.focus();
    }
  });

  document.addEventListener('pointermove', (e) => {
    const b = e.target.closest && e.target.closest('.btn,.ibtn');
    if (b) {
      const r = b.getBoundingClientRect();
      b.style.setProperty('--px', `${e.clientX - r.left}px`);
      b.style.setProperty('--py', `${e.clientY - r.top}px`);
    }
  });

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      newChat();
    }
  });
}

function initParallax() {
  const winL = $('#winL');
  const winC = $('#winC');
  const winR = $('#winR');
  function tilt(x, y) {
    winL.style.transform = `perspective(2400px) translateX(${-x * 4}px) rotateY(${6 + x * 1.2}deg) rotateX(${-y * 0.8}deg)`;
    winC.style.transform = `perspective(2400px) translateX(${-x * 8}px) rotateY(${x * 1}deg) rotateX(${-y * 0.6}deg)`;
    winR.style.transform = `perspective(2400px) translateX(${-x * 4}px) rotateY(${-6 + x * 1.2}deg) rotateX(${-y * 0.8}deg)`;
  }
  let tr = 0;
  if (matchMedia('(hover:hover)').matches && !matchMedia('(prefers-reduced-motion:reduce)').matches) {
    addEventListener('pointermove', (e) => {
      if (innerWidth <= 900 || tr) return;
      tr = requestAnimationFrame(() => {
        tr = 0;
        tilt((e.clientX / innerWidth - 0.5) * 2, (e.clientY / innerHeight - 0.5) * 2);
      });
    });
  }
  addEventListener('resize', () => {
    if (innerWidth <= 900) winL.style.transform = winC.style.transform = winR.style.transform = '';
  });
  tilt(0, 0);
  if (innerWidth <= 900) winL.style.transform = winC.style.transform = winR.style.transform = '';
}

function boot() {
  $('#brandL').innerHTML = `${LOGO}<span>OpenPlot</span>`;
  $('#brandR').innerHTML = `${LOGO}<span>Studio</span>`;
  const ic = { chat: 'chat', chats: 'history', providers: 'cpu', tools: 'plug', vm: 'code', skills: 'spark', files: 'down', settings: 'sliders' };
  $$('#orn button').forEach((b) => { b.innerHTML = icon(ic[b.dataset.go], 22); });
  $('#btnExport').innerHTML = icon('down', 18);
  $('#btnNew').innerHTML = icon('plus', 18);
  if ($('#btnUndo')) $('#btnUndo').innerHTML = icon('refresh', 18);
  $('#btnAttach').innerHTML = icon('clip', 18);
  $('#btnMic').innerHTML = icon('mic', 18);
  $('#btnSend').innerHTML = icon('arrowup', 20);

  if (!state.chats.length || !state.chats.find((c) => c.id === state.active)) {
    const c = newChatObj();
    state.chats.unshift(c);
    state.active = c.id;
  }

  setLibraryChatCallbacks({ renderHeader, renderMsgs });
  setStudioImportCallback(renderAll);
  bindGlobalEvents();
  bindLibraryEvents();
  bindStudioEvents();
  bindVmPaneEvents();
  bindChatEvents();

  renderAll();
  initParallax();

  const activeProv = prov(cur().provider);
  if (activeProv && !activeProv.models.length && (activeProv.key || activeProv.noKey || activeProv.custom)) {
    fetchModels(activeProv, { silent: true });
  }

  // Auto-boot Alpine Linux VM on startup when image manifest is present
  fetch('vm/alpine-fs.json', { method: 'HEAD' })
    .then((r) => { if (r.ok) return ensureVmBooted(); })
    .catch(() => {});

  fetch('proxy/health')
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      if (j && j.openplot) {
        ui.autoProxy = true;
        renderSettings();
        if (j.token && !state.settings.proxyToken) {
          toast('This host asks for a proxy access token. Add it in Settings.', 4000);
        }
      }
    })
    .catch(() => {});
}

boot();
