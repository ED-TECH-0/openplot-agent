const mem = {};

export const store = {
  get(k) {
    try {
      if (typeof localStorage !== 'undefined') return localStorage.getItem(k);
    } catch {}
    return mem[k] ?? null;
  },
  set(k, v) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(k, v);
        return;
      }
    } catch {}
    mem[k] = v;
  },
  del(k) {
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(k);
    } catch {}
    delete mem[k];
  },
};
