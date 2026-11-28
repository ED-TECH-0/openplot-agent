import { state } from '../core/state.js';
import { $ } from '../core/utils.js';
import { toast } from '../ui/toast.js';

let rec = null;

export function autosize() {
  const t = $('#input');
  t.style.height = 'auto';
  t.style.height = `${Math.min(200, t.scrollHeight)}px`;
}

export function toggleMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    toast('Voice input is not supported in this browser');
    return;
  }
  if (rec) {
    rec.stop();
    return;
  }
  const input = $('#input');
  const btn = $('#btnMic');
  const base = input.value;
  let fin = '';
  rec = new SR();
  rec.lang = state.settings.lang;
  rec.interimResults = true;
  rec.continuous = true;
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) fin += r[0].transcript;
      else interim += r[0].transcript;
    }
    input.value = (base ? `${base} ` : '') + fin + interim;
    autosize();
  };
  rec.onerror = (e) => toast(`Microphone: ${e.error}`);
  rec.onend = () => {
    rec = null;
    btn.classList.remove('rec');
  };
  try {
    rec.start();
    btn.classList.add('rec');
  } catch {
    rec = null;
  }
}

export function speak(text) {
  if (!('speechSynthesis' in window)) {
    toast('Read aloud is not supported here');
    return;
  }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/```[\s\S]*?```/g, ' code block ').replace(/[*#`>_]/g, ''));
  u.lang = state.settings.lang;
  speechSynthesis.speak(u);
}
