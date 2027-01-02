/* Opens a workbook in the editor from this computer, at a private link (Apache-2.0, zero dependencies).

   The editor's files are part of SheetMD, so no website is involved. The link only works on this computer, holds a
   secret, and reaches one workbook and what belongs to it: its text files. Nothing else in the folder can be read
   or changed through it. Work that isn't saved yet waits in one hidden file, and goes once it's saved. It closes by itself once the page has been shut for a while. */
import { createServer } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, realpathSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { homedir, userInfo } from 'node:os';
import { brotliDecompressSync } from 'node:zlib';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Book, readKept } from '../core/xlsx.mjs';
import { Store } from '../core/history.mjs';
import { mdName, stem } from '../core/vault.mjs';
import { unsavedName } from '../core/commit.mjs';
import { oldFolder } from '../core/files.mjs';
import { isLockedBook } from '../core/lock.mjs';
import * as P from '../core/project.mjs';
import { findPr, postPr } from './pr.mjs';

const MIN = 60000, MOST = 2e8, here = p => fileURLToPath(new URL(p, import.meta.url)), slash = p => p.replace(/\\/g, '/'), isBook = p => /\.xls[xm]$/i.test(p), wait = ms => new Promise(r => setTimeout(r, ms));
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', txt: 'text/plain; charset=utf-8' };
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
/* What the editor may remember between visits. Never anything from a workbook. */
const PREFS = /^(theme|view|dock|wrap|flip|diffs|tdiffs|scope|raw|auto|tuck|notips|people|me|--side|--part|hid:(tip:\w+|note))$/;
const sheetmdHome = () => process.env.SHEETMD_HOME || join(homedir(), '.sheetmd');
const readJson = (f, other) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return other; } };
const writeJson = (f, v) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(v), { mode: 0o600 }); };
class Refused extends Error { constructor(status, message, more = {}) { super(message); this.status = status; this.more = more; } }

/* ---------- The editor's own files ---------- */
/* In the repository they're the ones the website uses. An installed copy carries them compressed. */
function editorFile(name) {
  if (!/^[\w-]+\.(html|js|css|svg|txt)$/.test(name)) return null;
  const plain = here(name === 'icon.svg' ? '../site/icon.svg' : `../site/editor/${name}`), packed = here(`./editor/${name}.br`);
  return existsSync(plain) ? { raw: readFileSync(plain) } : existsSync(packed) ? { br: readFileSync(packed) } : null;
}

/* ---------- Which files the link reaches ---------- */
/* The workbook for a file somebody asked to open. A linked text file leads to its workbook. */
export function bookFor(file) {
  let f = resolve(file); if (!existsSync(f) || !statSync(f).isFile()) throw Error(`${basename(file)} can’t be found.`); f = realpathSync(f); if (isBook(f)) { if (basename(f).startsWith('~$')) throw Error('That’s Excel’s own temporary file. Open the workbook instead.'); return { book: f, show: null }; }
  if (!/\.(md|markdown)$/i.test(f)) throw Error('Open a workbook (.xlsx or .xlsm), or a text file that’s linked to one.');
  const x = P.head(readFileSync(f, 'utf8')).excel; if (!x) throw Error(`${basename(f)} isn’t linked to a workbook.`); const b = resolve(dirname(f), x); if (!existsSync(b)) throw Error(`${basename(f)} is linked to ${x}, which can’t be found.`); return { book: realpathSync(b), show: f };
}
/* A path the page may name: inside the folder, with no way out of it. */
const tidy = p => typeof p === 'string' && p.length < 400 && !/^[/\\]|^[a-z]:|\\|[\0-\x1f:*?"<>|]|(^|\/)\.{0,2}(\/|$)/i.test(p) ? p : null;
const newText = p => /^[^/.~][^/]*\.md$/i.test(p);
/* A workbook says which files are its text. One from somebody else could name anything, so only plain text files count, and never one in a hidden folder. */
const textOf = p => tidy(p) && /\.(md|markdown)$/i.test(p) && !/(^|\/)\./.test(p) ? p : null;

export class Desk {
  constructor(book) { this.dir = dirname(book); this.name = basename(book); this.links = null; this.seen = new Map(); }
  at(p) { return join(this.dir, p); }
  stat(p) { try { const s = statSync(this.at(p)); return s.isFile() ? `${s.mtimeMs}/${s.size}` : null; } catch { return null; } }
  /* A fingerprint of what's in the file, worked out again only when the file has been touched. */
  version(p) { const at = this.stat(p); if (!at) return null; const had = this.seen.get(p); if (had?.at === at) return had.v; let b; try { b = readFileSync(this.at(p)); } catch { return had?.v ?? null; } const v = createHash('sha256').update(b).digest('hex').slice(0, 24); this.seen.set(p, { at, v }); return v; }
  async linked() {
    const v = this.version(this.name); if (this.links?.v === v) return this.links.list; let list = this.links?.list || [];
    try { const kept = await readKept((await Book.open(new Uint8Array(readFileSync(this.at(this.name))))).zip); list = P.project(new Store(kept)).links.map(l => textOf(l.md)).filter(Boolean); } catch { /* being written just now, or not readable: keep what was known */ }
    this.links = { v, list }; return list;
  }
  /* Everything the link reaches, as it is now. */
  async own() { return [...new Set([this.name, ...await this.linked()])].filter(p => this.stat(p)); }
  async state() { const files = (await this.own()).map(p => ({ path: p, v: this.version(p) })); return { book: this.name, files, excel: this.excel() }; }
  excel() { return existsSync(this.at(`~$${this.name}`)); }
  async read(p) { if (!tidy(p) || !(await this.own()).includes(p)) throw new Refused(404, 'That file isn’t part of this workbook.'); return this.bytes(p); }
  /* What's in the file, and which version of it that is. */
  async bytes(p) { const b = readFileSync(this.at(p)); return [b, createHash('sha256').update(b).digest('hex').slice(0, 24)]; }

  /* ---------- Work that isn't saved yet ----------
     One hidden file beside the workbook, as Excel has while a workbook is open. The page sends its unsaved changes here as they're made, so they
     aren't lost if it's shut or the computer stops. It goes once they're saved or thrown away. bytes: null takes it away. */
  async unsaved(bytes) {
    const f = join(this.dir, unsavedName(this.name)); if (!bytes) { for (const x of [f, this.hidden]) if (x) rmSync(x, { force: true }); this.hidden = null; return; }
    const t = `${f}.${process.pid}.tmp`; writeFileSync(t, bytes, { mode: 0o600 }); try { await hide(t); await retry(() => renameSync(t, f)); this.hidden = f; } catch (e) { rmSync(t, { force: true }); throw e; }
  }
  left() { try { return readFileSync(join(this.dir, unsavedName(this.name))); } catch { return null; } }

  /* Saves everything together, or nothing. list: [{ path, was, bytes }], with bytes null to take a file away.
     was: the version the page last read, so nobody's newer work is replaced without being asked. */
  async save(list) {
    const own = new Set([this.name, ...await this.linked(), ...await this.own()]), next = mdName(this.name), writes = new Set(list.filter(x => x.bytes).map(x => x.path)), renamed = next !== this.name && writes.has(next);
    if (!list.length) return {}; if (list.length > 400) throw new Refused(400, 'That’s too many files at once.');
    for (const x of list) {
      if (!tidy(x.path)) throw new Refused(400, 'That name can’t be used.'); const mine = own.has(x.path), there = this.stat(x.path);
      if (!x.bytes) { if (!mine || x.path === this.name && !renamed) throw new Refused(403, `${basename(x.path)} can’t be deleted from here.`); continue; }
      if (!mine && !(renamed && x.path === next) && !newText(x.path)) throw new Refused(403, `${basename(x.path)} isn’t part of this workbook, so it can’t be saved from here.`); if (!mine && there) throw new Refused(409, `There’s already a file called ${basename(x.path)} in this folder. Choose another name.`);
    }
    if (this.excel() && list.some(x => isBook(x.path))) throw new Refused(423, `${this.name} is open in Excel, so it can’t be saved from here. Close it there, then save again. Your changes are still here.`);
    const moved = list.filter(x => own.has(x.path) && this.version(x.path) !== (x.was ?? null)).map(x => x.path); if (moved.length) throw new Refused(409, `${moved.map(p => basename(p)).join(' and ')} was changed by another program just now, so nothing was saved.`, { changed: moved });
    await this.put(list, renamed ? next : null); if (renamed) this.name = next; this.links = null; return Object.fromEntries(list.map(x => [x.path, x.bytes ? this.version(x.path) : null]));
  }
  async put(list) {
    /* The workbook goes first. It's the one another program is most likely to be holding. */
    const jobs = [...list].sort((a, b) => isBook(b.path) - isBook(a.path)), tag = `.${process.pid}.${randomBytes(3).toString('hex')}.tmp`, done = [];
    try {
      for (const x of jobs) if (x.bytes) { mkdirSync(dirname(this.at(x.path)), { recursive: true }); writeFileSync(this.at(x.path) + tag, x.bytes); }
      for (const x of jobs) { const f = this.at(x.path), before = existsSync(f) ? readFileSync(f) : null; await retry(() => x.bytes ? renameSync(f + tag, f) : rmSync(f, { force: true })); done.push([f, before]); }
    } catch (e) {
      for (const [f, before] of done.reverse()) try { before ? writeFileSync(f, before) : rmSync(f, { force: true }); } catch { /* the message below says it wasn't saved */ } for (const x of jobs) try { rmSync(this.at(x.path) + tag, { force: true }); } catch { /* left behind */ }
      throw new Refused(423, /^(EPERM|EBUSY|EACCES)$/.test(e.code) ? 'Another program is using the file, so nothing was saved. Close it there, then save again. Your changes are still here.' : `Nothing was saved. ${e.message}`);
    }
  }
}
/* A name that starts with a dot is hidden everywhere but Windows. */
const hide = f => process.platform !== 'win32' ? null : new Promise(ok => execFile('attrib', ['+H', f], { windowsHide: true }, () => ok()));
async function retry(fn) { for (let i = 0; ; i++) try { return fn(); } catch (e) { if (i > 6 || !/^(EPERM|EBUSY|EACCES)$/.test(e.code)) throw e; await wait(60); } }

/* ---------- What the page sends ---------- */
/* One line that lists the files, then their contents end to end. */
export function unpack(buf) {
  const cut = buf.indexOf(10); let list; try { list = JSON.parse(buf.subarray(0, cut).toString('utf8')); } catch { throw new Refused(400, 'That couldn’t be read.'); } if (!Array.isArray(list)) throw new Refused(400, 'That couldn’t be read.'); let at = cut + 1;
  const out = list.map(x => { if (x?.gone) return { path: x.path, was: x.was, bytes: null }; const n = x?.size; if (!Number.isInteger(n) || n < 0 || at + n > buf.length) throw new Refused(400, 'That wasn’t complete.'); const bytes = buf.subarray(at, at + n); at += n; return { path: x.path, was: x.was, bytes }; }); if (at !== buf.length) throw new Refused(400, 'That wasn’t complete.'); return out;
}
async function body(q) { const c = []; let n = 0; for await (const x of q) { n += x.length; if (n > MOST) throw new Refused(413, 'That’s too big to save from here.'); c.push(x); } return Buffer.concat(c); }

/* ---------- The server ---------- */
/* idle: how long it stays once the page is shut. unopened: how long it waits to be opened at all. */
export async function serve(file, { by = '', port = 0, idle = 10 * MIN, unopened = 30 * MIN, every = 400, onclose, run } = {}) {
  const { book, show } = bookFor(file); if (existsSync(join(dirname(book), '.req', stem(book.replace(/\\/g, '/')), 'project.json'))) throw Error(oldFolder(slash(book))); const shut = isLockedBook(readFileSync(book)), gate = shut ? new (await import('./open-locked.mjs')).Gate(book) : null; let desk = new Desk(book); if (!shut) await desk.own(); let known = book; const key = randomBytes(24).toString('base64url'), prefsFile = join(sheetmdHome(), 'editor.json'), pages = new Set(); let last = '', settling = '', opened = false, seen = Date.now(), url = '', closed = false; const name = by || process.env.SHEETMD_AUTHOR || userInfo().username;
  const page = () => { const f = editorFile('index.html'); if (!f) throw new Refused(500, 'This copy of SheetMD doesn’t include the editor. Install it again with npm.'); return (f.raw || brotliDecompressSync(f.br)).toString('utf8').replace(/"\/icon\.svg[^"]*"/g, '"icon.svg"').replace('<head>', '<head>\n<meta name="sheetmd-local" content="1">\n<meta name="robots" content="noindex">').replace(/<link rel="canonical"[^>]*>\n?/, ''); };

  const server = createServer(async (q, r) => {
    const head = (status, type, more = {}) => r.writeHead(status, { 'Content-Type': type, 'Content-Security-Policy': CSP, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin', 'Cross-Origin-Opener-Policy': 'same-origin', ...more }), json = (v, status = 200) => { head(status, 'application/json'); r.end(JSON.stringify(v)); };
    try {
      const own = server.address().port, hosts = [`localhost:${own}`, `127.0.0.1:${own}`], host = q.headers.host || ''; if (!hosts.includes(host)) throw new Refused(403, 'Wrong address.');
      const u = new URL(q.url, `http://${host}`), m = /^\/([\w-]+)\/([\w.-]*)$/.exec(u.pathname), a = Buffer.from(m?.[1] || ''), b = Buffer.from(key); if (!m || a.length !== b.length || !timingSafeEqual(a, b)) throw new Refused(404, 'Not found.'); const what = m[2];
      /* Another website can point at this address, but it can't read from it or write to it. */
      if (q.headers.origin && q.headers.origin !== `http://${host}` || what && /^(cross-site|same-site)$/.test(q.headers['sec-fetch-site'] || '')) throw new Refused(403, 'Wrong address.');
      /* A locked workbook asks for its password first. Until then the page says what the file is called, and nothing else. */
      if (gate && !gate.knows(q.headers.cookie)) {
        if (q.method === 'GET' && what === '') { head(200, TYPES.html, gate.head); return r.end(gate.page()); } if (q.method === 'GET' && what === 'state') return json({ book: desk.name, locked: true });
        if (q.method === 'POST' && what === 'stop' && q.headers['x-sheetmd'] === '1') { json({}); return close(); } if (q.method !== 'POST' || what !== 'enter' || !q.headers.origin) throw new Refused(401, 'This workbook is locked. Reload the page and type its password.');
        const x = await gate.enter(await body(q), `/${key}/`); if (x.done) { head(403, TYPES.html, gate.head); r.end(x.page); return close(); } if (!x.desk) { head(403, TYPES.html, gate.head); return r.end(x.page); } desk = x.desk; r.writeHead(303, { Location: './', 'Set-Cookie': x.cookie, 'Cache-Control': 'no-store' }); return r.end();
      }
      if (q.method === 'POST') {
        if (!q.headers.origin && q.headers['x-sheetmd'] !== '1') throw new Refused(403, 'Wrong address.');
        if (what === 'save') { const v = await desk.save(unpack(await body(q))), now = desk.at(desk.name); if (now !== known) { forget(known, url); remember(known = now, url); } return json({ versions: v }); }
        if (what === 'unsaved') { const b = await body(q); await desk.unsaved(b.length ? b : null); return json({}); }
        if (what === 'prefs') { const p = JSON.parse((await body(q)).subarray(0, 20000).toString('utf8')), old = readJson(prefsFile, {}); for (const [k, v] of Object.entries(p)) if (PREFS.test(k)) { if (v == null) delete old[k]; else old[k] = v; } writeJson(prefsFile, old); return json({}); }
        /* Only the page itself can post, and only what the person has just read and agreed to. */
        if (what === 'pr') { if (q.headers['x-sheetmd'] !== '1') throw new Refused(403, 'Wrong address.'); const text = String(JSON.parse((await body(q)).subarray(0, 60000).toString('utf8')).body || '').trim(); if (!text) throw new Refused(400, 'There’s nothing to post.'); return json(await postPr(desk.dir, text, run)); }
        if (what === 'stop') { json({}); return close(); } throw new Refused(404, 'Not found.');
      }
      if (q.method !== 'GET') throw new Refused(405, 'Not allowed.');
      if (what === '') { head(200, TYPES.html); return r.end(page()); }
      if (what === 'state') return json({ ...await desk.state(), show: show ? slash(show).slice(slash(desk.dir).length + 1) : null, me: name, named: !!by, prefs: Object.fromEntries(Object.entries(readJson(prefsFile, {})).filter(([k]) => PREFS.test(k))) });
      if (what === 'unsaved') { const b = desk.left(); if (!b) { r.writeHead(204, { 'Cache-Control': 'no-store' }); return r.end(); } head(200, 'application/octet-stream', { 'Content-Disposition': 'attachment' }); return r.end(b); }
      if (what === 'pr') return json(await findPr(desk.dir, run) || {});
      if (what === 'file') { const p = u.searchParams.get('p'), [bytes, version] = await desk.read(p); head(200, 'application/octet-stream', { 'X-Version': version, 'Content-Disposition': 'attachment' }); return r.end(bytes); }
      if (what === 'events') { head(200, 'text/event-stream'); r.write('retry: 1000\n\n'); pages.add(r); opened = true; q.on('close', () => { pages.delete(r); seen = Date.now(); }); const now = JSON.stringify(await desk.state()); if (pages.size === 1) last = now; r.write(`data: ${now}\n\n`); return; }
      const f = editorFile(what); if (!f) throw new Refused(404, 'Not found.'); const type = TYPES[what.split('.').pop()]; if (f.raw) { head(200, type); return r.end(f.raw); } if (/\bbr\b/.test(q.headers['accept-encoding'] || '')) { head(200, type, { 'Content-Encoding': 'br' }); return r.end(f.br); } head(200, type); return r.end(brotliDecompressSync(f.br));
    } catch (e) { if (r.headersSent) return r.end(); /* Its password was changed in Excel, so the one typed here is no use any more. */ if (gate && /^(locked|password|unlocked)$/.test(e.code)) { gate.forget(); return json({ error: `${e.message} Reload the page to type the password again.` }, 401); } json({ error: e instanceof Refused ? e.message : `Something went wrong. ${e.message}`, ...e.more }, e.status || 500); }
  });

  /* Watching: the files are looked at a few times a second while a page is open, and it's told once they've settled. */
  const look = async () => { if (closed) return; try { if (pages.size) { const s = JSON.stringify(await desk.state()); if (s !== last && s === settling) { last = s; for (const p of pages) p.write(`data: ${s}\n\n`); } settling = s; } else if (Date.now() - seen > (opened ? idle : unopened)) return close(); } catch { /* looked at in the middle of a change */ } timer = setTimeout(look, every); }; let timer = setTimeout(look, every);
  const beat = setInterval(() => { for (const p of pages) p.write(': still here\n\n'); }, 20000);
  function close() { if (closed) return; closed = true; clearTimeout(timer); clearInterval(beat); for (const p of pages) p.end(); server.close(); server.closeAllConnections?.(); forget(known, url); onclose?.(); }
  await new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok); }); url = `http://localhost:${server.address().port}/${key}/`; remember(book, url); return { url, book: desk.name, locked: shut, close, server };
}

/* ---------- One link for each workbook ---------- */
/* Asking twice gives the same link, whether it was opened from a terminal or by an AI tool. */
const listFile = () => join(sheetmdHome(), 'open.json'), idOf = book => slash(book).toLowerCase();
function remember(book, url) { try { const l = readJson(listFile(), {}); l[idOf(book)] = url; writeJson(listFile(), l); } catch { /* it still works, it just can't be found again */ } }
function forget(book, url) { try { const l = readJson(listFile(), {}); if (l[idOf(book)] === url) { delete l[idOf(book)]; writeJson(listFile(), l); } } catch { /* nothing to tidy */ } }
const alive = async (url, name) => { if (!/^http:\/\/localhost:\d+\/[\w-]+\/$/.test(url || '')) return false; try { const r = await fetch(`${url}state`, { signal: AbortSignal.timeout(1500) }), s = r.ok && await r.json(); return !!s && (!name || s.book === name || s.book === mdName(name)); } catch { return false; } };
export async function already(file) { const { book } = bookFor(file), url = readJson(listFile(), {})[idOf(book)]; if (await alive(url, basename(book))) return { url, book: basename(book), locked: isLockedBook(readFileSync(book)) }; if (url) forget(book, url); return null; }
export async function stopAll() { const l = readJson(listFile(), {}); let n = 0; for (const [book, url] of Object.entries(l)) { if (await alive(url)) { try { await fetch(`${url}stop`, { method: 'POST', headers: { 'X-SheetMD': '1' }, signal: AbortSignal.timeout(2000) }); n++; } catch { /* closed as it was asked */ } } forget(book, url); } return n; }

/* ---------- From a terminal ---------- */
export const say = o => `${o.book} is open at this private link:\n\n  ${o.url}\n\n${o.locked ? 'It’s locked, so the page asks for the workbook password. That’s for a person to type, in their own browser and never in one an AI agent is using.\n' : ''}It only works on this computer. Save there changes the real files.\nIt closes by itself 10 minutes after you shut the page.`;
export async function run(args) {
  const flag = f => { const i = args.indexOf(f); if (i < 0) return false; args.splice(i, 1); return true; }, value = f => { const i = args.indexOf(f); return i < 0 ? '' : args.splice(i, 2)[1] || ''; }; args.shift();
  if (flag('--stop')) { const n = await stopAll(); return console.log(n ? `Closed ${n} link${n === 1 ? '' : 's'}.` : 'Nothing was open.'); } if (args.includes('--by')) throw Error('For open, use --for "Name" with the name of the person who will be editing. An AI tool never puts its own name here, because the person’s changes are saved under it.'); const by = value('--for'), stay = flag('--stay'), quiet = flag('--no-browser'), child = flag('--serve'), file = args[0]; if (!file) throw Error('Say which workbook to open, for example: sheetmd open Budget.md.xlsx');
  if (child) { process.stderr.on('error', () => {}); const o = await serve(file, { by, onclose: () => process.exit(0) }); process.send?.({ url: o.url, book: o.book, locked: o.locked }); process.disconnect?.(); return; }
  const o = stay ? await already(file) || await serve(file, { by, onclose: () => process.exit(0) }) : await open(file, by); console.log(say(o)); if ((process.stdout.isTTY || o.locked && process.env.SHEETMD_NO_PROMPT !== '1') && !quiet) await browse(o.url);
}
/* The link for a workbook: the one that's open already, or a new one. */
export const open = async (file, by = '') => await already(file) || apart(file, by);
/* Runs on its own, so the terminal or the AI tool that asked can carry on. */
async function apart(file, by) {
  const { spawn } = await import('node:child_process'), c = spawn(process.execPath, [here('./sheetmd.mjs'), 'open', resolve(file), '--serve', ...(by ? ['--for', by] : [])], { detached: true, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }); let err = ''; c.stderr.on('data', d => { err += d; });
  const o = await new Promise((ok, no) => { const t = setTimeout(() => { c.kill(); no(Error('The editor didn’t start. Try again with --stay to see why.')); }, 15000); c.once('message', m => { clearTimeout(t); ok(m); }); c.once('error', e => { clearTimeout(t); no(e); }); c.once('exit', () => { clearTimeout(t); no(Error(err.trim() || 'The editor didn’t start.')); }); }); c.removeAllListeners(); c.stderr.destroy(); if (c.connected) c.disconnect(); c.unref(); return o;
}
async function browse(url) { const { spawn } = await import('node:child_process'), [cmd, ...a] = process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler', url] : process.platform === 'darwin' ? ['open', url] : ['xdg-open', url]; try { const c = spawn(cmd, a, { detached: true, stdio: 'ignore' }); c.on('error', () => {}); c.unref(); } catch { /* the link is on screen */ } }
