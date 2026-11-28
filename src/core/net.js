import { state, ui } from './state.js';

export function proxyBase() {
  return (state.settings.proxy || '').trim() || (ui.autoProxy ? 'proxy' : '');
}

export function net(url, init = {}, useProxy = false) {
  if (!useProxy) return fetch(url, init);
  const px = proxyBase();
  if (!px) {
    throw new Error('This request needs the proxy because the provider blocks direct browser calls. Add a Proxy URL in Settings, or host OpenPlot with server.js (see README).');
  }
  const headers = { ...(init.headers || {}), 'x-target-url': url };
  if (state.settings.proxyToken) headers['x-openplot-token'] = state.settings.proxyToken;
  return fetch(px, { ...init, headers });
}

export async function errText(r) {
  let t = '';
  try { t = await r.text(); } catch {}
  try {
    let j = JSON.parse(t);
    if (Array.isArray(j)) j = j[0];
    t = (j.error && (j.error.message || (typeof j.error === 'string' ? j.error : ''))) || j.message || j.detail || t;
  } catch {}
  return `${r.status} ${r.statusText || ''} ${String(t).slice(0, 600)}`.trim();
}
