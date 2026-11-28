import { $, esc, h } from '../core/utils.js';
import { openModal } from './modal.js';

export function askApprovalUI({ tool, args, reason, preview }) {
  return new Promise((resolve) => {
    const argsStr = typeof args === 'string' ? args : JSON.stringify(args, null, 2);
    const previewHtml = preview
      ? `<div class="sec">Preview</div><div class="note">${esc(preview.path)} (${preview.bytes} bytes)${preview.error ? ` — ${esc(preview.error)}` : ''}</div>${preview.head ? `<pre class="tp" style="max-height:120px;background:var(--code);padding:8px;border-radius:10px">${esc(preview.head)}</pre>` : ''}`
      : '';
    const body = h(`<div>
      <div class="card"><div class="t1">${esc(tool)}</div>${reason ? `<div class="t2 wrap" style="margin-top:4px;color:var(--bad)">${esc(reason)}</div>` : ''}</div>
      <label class="lbl">Arguments</label>
      <pre class="tp" style="max-height:180px;overflow:auto;background:var(--code);padding:10px;border-radius:12px;font-size:12px">${esc(argsStr)}</pre>
      ${previewHtml}
      <label class="lbl">Optional message if denying</label>
      <input class="inp" id="denyMsg" placeholder="Explain why or what to do instead">
      <div class="btns">
        <button class="btn pri" id="apOnce">Allow once</button>
        <button class="btn" id="apAlways">Always allow</button>
        <button class="btn bad" id="apDeny">Deny</button>
      </div>
    </div>`);

    let settled = false;
    const done = (res) => {
      if (settled) return;
      settled = true;
      m.close();
      resolve(res);
    };
    const m = openModal(`Approve ${tool}`, body);
    const origClose = m.close;
    m.close = () => {
      origClose();
      if (!settled) {
        settled = true;
        resolve({ allow: false, message: 'Dismissed by user.' });
      }
    };
    $('#apOnce', body).onclick = () => done({ allow: true, always: false });
    $('#apAlways', body).onclick = () => done({ allow: true, always: true });
    $('#apDeny', body).onclick = () => done({ allow: false, message: $('#denyMsg', body).value.trim() });
  });
}

export function askUserUI({ question, options = [] }) {
  return new Promise((resolve) => {
    const optsHtml = options.length
      ? `<div class="btns" style="margin-bottom:10px">${options.map((o, i) => `<button class="btn" data-opt="${i}">${esc(o)}</button>`).join('')}</div>`
      : '';
    const body = h(`<div>
      <div class="t2 wrap" style="font-size:14px;color:var(--text);margin-bottom:10px">${esc(question)}</div>
      ${optsHtml}
      <input class="inp" id="askAns" placeholder="Type your answer...">
      <div class="btns"><button class="btn pri" id="askSend">Send answer</button></div>
    </div>`);
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      m.close();
      resolve(val);
    };
    const m = openModal('Agent question', body);
    const origClose = m.close;
    m.close = () => {
      origClose();
      if (!settled) {
        settled = true;
        resolve('');
      }
    };
    body.querySelectorAll('[data-opt]').forEach((b) => {
      b.onclick = () => done(options[Number(b.dataset.opt)]);
    });
    $('#askSend', body).onclick = () => done($('#askAns', body).value.trim());
  });
}
