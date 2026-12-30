/* Zero-dependency local preview server for sheetmd.org (serves site/ with CSP headers and auto-rebuilds viewer). */
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, watch } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SITE = join(ROOT, 'site');
const PORT = Number(process.env.PORT || 4322);
const OPEN = process.argv.includes('--open');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};

/* The same headers as the live site, read from site/_headers. */
function headersFor(urlPath) {
  const out = {}; let on = false;
  for (const line of readFileSync(join(SITE, '_headers'), 'utf8').split(/\r?\n/)) {
    if (/^\//.test(line)) { const p = line.trim(); on = p.endsWith('*') ? urlPath.startsWith(p.slice(0, -1)) : urlPath === p; continue; }
    const m = on && /^\s+([\w-]+):\s*(.*)$/.exec(line); if (m) out[m[1]] = m[2];
  }
  return out;
}

function rebuild() {
  try {
    execFileSync(process.execPath, [join(ROOT, 'scripts', 'build.mjs')], { stdio: 'inherit', cwd: ROOT });
  } catch (e) {
    console.error('Rebuild failed:', e.message);
  }
}

rebuild();

let timer;
const watchRebuild = () => { clearTimeout(timer); timer = setTimeout(() => { console.log('\nRebuilding viewer...'); rebuild(); }, 250); };
for (const p of [join(ROOT, 'core'), join(ROOT, 'scripts', 'viewer-template.html'), join(ROOT, 'scripts', 'demo-template.html')]) {
  try { watch(p, { recursive: false }, watchRebuild); } catch {}
}

const server = createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  let rel = urlPath.replace(/^\/+/, '');
  let target = resolve(SITE, rel);
  if (!target.startsWith(SITE)) { res.writeHead(403); return res.end('Forbidden'); }
  if (existsSync(target) && statSync(target).isDirectory()) target = join(target, 'index.html');
  if (!existsSync(target) || statSync(target).isDirectory()) { res.writeHead(404); return res.end('Not found'); }

  const headers = { 'Content-Type': MIME[extname(target).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', ...headersFor(urlPath) };
  res.writeHead(200, headers);
  res.end(readFileSync(target));
});

server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    server.listen(0, '127.0.0.1');
  } else {
    throw err;
  }
});

server.listen(PORT, '127.0.0.1', () => {
  const addr = server.address();
  const url = `http://localhost:${addr.port}/`;
  console.log(`\nSheetMD site running at:`);
  console.log(`  Homepage: ${url}`);
  console.log(`  Viewer:   ${url}view/`);
  console.log(`  Editor:   ${url}editor/`);
  console.log(`  Press Ctrl+C to stop.\n`);
  if (OPEN) {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
});
