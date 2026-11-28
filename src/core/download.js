export const EXT = {
  javascript: 'js', js: 'js', typescript: 'ts', ts: 'ts', jsx: 'jsx', tsx: 'tsx',
  python: 'py', py: 'py', html: 'html', css: 'css', json: 'json',
  bash: 'sh', sh: 'sh', shell: 'sh', zsh: 'sh', c: 'c', cpp: 'cpp', 'c++': 'cpp',
  csharp: 'cs', cs: 'cs', java: 'java', rust: 'rs', rs: 'rs', go: 'go', sql: 'sql',
  yaml: 'yml', yml: 'yml', md: 'md', markdown: 'md', csv: 'csv', xml: 'xml', svg: 'svg',
  php: 'php', ruby: 'rb', rb: 'rb', swift: 'swift', kotlin: 'kt', toml: 'toml', ini: 'ini',
  dockerfile: 'Dockerfile', text: 'txt', txt: 'txt', latex: 'tex', r: 'r', lua: 'lua', powershell: 'ps1',
};

export const MIME = {
  html: 'text/html', css: 'text/css', js: 'text/javascript', json: 'application/json',
  md: 'text/markdown', csv: 'text/csv', svg: 'image/svg+xml', xml: 'application/xml',
  py: 'text/x-python', txt: 'text/plain',
};

export const mimeFor = (n) => MIME[(n.split('.').pop() || '').toLowerCase()] || 'text/plain';

export function download(name, content, mime) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: `${mime || 'text/plain'};charset=utf-8` });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1500);
}
