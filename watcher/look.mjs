/* Works out which linked files need a look, and says why in plain words (Apache-2.0).
   It only reads, unless syncing is on or a person asks for an edit to be put back. Both of those use the command line's own code. */
import { existsSync, readdirSync, statSync, watch as fsWatch } from 'node:fs';
import { basename, isAbsolute, relative, resolve } from 'node:path';
import { DiskFs, restore, sync } from '../cli/sheetmd.mjs';
import { FileHost } from '../core/files.mjs';
import { stampBy, stampOf } from '../core/vault.mjs';
import { plain } from '../core/rich.mjs';
import * as P from '../core/project.mjs';

const SKIP = /^(node_modules|\.git|\.claude|Backups)$/i, SKIPPED = /(^|[\\/])(node_modules|\.git|\.claude|Backups)([\\/]|$)/i;
const slash = p => p.replace(/\\/g, '/'), key = p => slash(resolve(p)).toLowerCase(), utf = new TextDecoder();
const clip = (s, n) => s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
const value = v => { const s = plain(String(v ?? '')).replace(/\s+/g, ' ').trim(); return s ? `says “${clip(s, 40)}”` : 'is blank'; };

/* The command line's file list stops at the first folder it isn't allowed to open. This one skips it and carries on. */
class Disk extends DiskFs {
  async list() {
    const out = [], go = (dir, depth) => {
      let all; try { all = readdirSync(dir, { withFileTypes: true }); } catch (e) { if (depth) return; throw e; }
      for (const e of all) { const p = `${dir.replace(/\/$/, '')}/${e.name}`; if (!e.isDirectory()) out.push(p); else if (depth < 6 && !SKIP.test(e.name)) go(p, depth + 1); }
    };
    go(this.root, 0); return out;
  }
}

/* ---------- What to say ---------- */
function clash(c) {
  if (c.kind === 'both-new') return `Both this file and the workbook have a new row called ${c.id}, and the two are different.`;
  if (c.kind === 'deleted-in-sheet') return `${c.id} was deleted in the workbook, but edited in this file.`;
  if (c.kind) return `Both this file and the workbook changed the formatting (${c.col}).`;
  return `Both this file and the workbook changed “${c.col}” in ${c.id}. This file ${value(c.text)} and the workbook ${value(c.sheet)}.`;
}

/* One linked pair in plain words, or null if there's nothing to say.
   red: something was stopped, or a person has to choose. yellow: the two are out of step.
   what is the reason. tail is what it means for the files. */
export function explain({ state, stamp, by, book }) {
  const alone = stamp === 'edited', one = (level, what, tail = '', more = {}) => ({ level, what, tail, canRestore: false, ...more }), extra = (n, word) => n > 1 ? ` There ${n === 2 ? `is 1 more ${word}` : `are ${n - 1} more ${word}${word.endsWith('sh') ? 'es' : 's'}`}.` : '';
  const problem = (state.problems || [])[0];
  switch (state.state) {
    case 'held': return one('red', problem.message + extra(state.problems.length, 'problem'), 'It hasn’t gone into the workbook.', { line: problem.line, canRestore: true });
    case 'conflict': return one('red', clash(state.conflicts[0]) + extra(state.conflicts.length, 'clash'), 'Neither has been used.');
    case 'missing': return one('red', state.label === 'Markdown file not found' ? `This file can’t be found. It’s linked to ${book}.` : `${book} has a problem: ${state.label}`);
    case 'sheet': return one('yellow', `${book} has changed, so this file is out of date.`);
    case 'both': return one('yellow', `This file and ${book} have both changed, in different places.`, 'Neither has the other’s change yet.', { canRestore: alone });
    case 'text': return alone ? one('yellow', 'This file was edited on its own.', 'The change hasn’t gone into the workbook.', { canRestore: true }) : one('yellow', `A change${by ? ` from ${clip(by, 40)}` : ''} is waiting for a person to accept it.`, 'It hasn’t gone into the workbook.');
    case 'check': return one('yellow', `${book} needs a look. ${problem.message}`);
    case 'new': return one('yellow', `${book} lists this file as linked, but has no agreed copy of it. Link it again.`);
    default: return alone ? one('yellow', 'This file was edited on its own.', 'Its values still match the workbook.', { canRestore: true }) : null;
  }
}

/* Every pair in one folder that needs a look, and how many linked files there are. */
async function find(f) {
  const h = f.host, found = []; let count = 0;
  const say = (path, book, it, more) => found.push({ key: `${key(book)}|${key(path)}`, label: relative(f.root, path), md: resolve(path), book: resolve(book), ...it, ...more });
  /* Unpacked project files can change while the workbook doesn't, so those are always read again. */
  for (const [p, e] of h.books) if (e.out || existsSync(`${e.req}project.json`)) h.books.delete(p);
  h.all = await h.fs.list();
  const books = h.all.filter(p => /\.xls[xm]$/i.test(p) && !basename(p).startsWith('~$')), names = new Set(books.map(key));
  for (const p of books) {
    const at = await h.fs.stamp(p); if (at && f.ordinary.get(p) === at) continue;          // an ordinary workbook that hasn't changed since it was last opened
    let e; try { e = await h.open(p); } catch (x) { if (/\.md\.xls[xm]$/i.test(p)) say(p, p, { level: 'yellow', what: `This workbook can’t be read, so it can’t be checked. ${x.message}`, tail: '', canRestore: false, unreadable: true }); continue; }
    if (!e.links.length) { f.ordinary.set(p, at); h.books.delete(p); continue; }
    for (const l of e.links) {
      /* A copy of a workbook still names the original. Only the original is linked. */
      const named = P.head(P.accepted(e.store, l)?.text).excel, home = named && key(P.joinPath(l.path, named)); if (home && home !== key(p) && names.has(home)) continue;
      count++; const raw = l.text == null ? null : await h.fs.read(l.path), text = raw && utf.decode(raw);
      const it = explain({ state: l.state, stamp: text ? await stampOf(text) : 'none', by: text ? stampBy(text) : '', book: basename(p) });
      if (it) say(l.path, p, it, { state: l.state.state });
    }
  }
  return { found, count };
}

/* ---------- Watching ---------- */
/* Does this change matter? "~$" files count, because one disappears when Excel closes a workbook. */
const matters = (kind, name) => !name || !SKIPPED.test(name) && (/\.(md|xls[xm])$/i.test(name) || /(^|[\\/])\.req[\\/].*\.json$/i.test(name) || kind === 'rename' && !/\.[^\\/]*$/.test(name));

/* quiet: how long a folder must be still before it's read, so a save that's half done isn't reported.
   every: it also looks this often, in case Windows missed a change (some network drives do). */
export class Watcher {
  constructor({ onChange = () => {}, onSaid = () => {}, syncing = false, quiet = 1500, every = 300000 } = {}) {
    Object.assign(this, { onChange, onSaid, syncing, quiet }); this.folders = new Map(); this.told = new Map(); this.last = Promise.resolve();
    this.clock = setInterval(() => this.lookAll(), every);
  }
  get roots() { return [...this.folders.values()].map(f => f.root); }
  get count() { return [...this.folders.values()].reduce((n, f) => n + f.count, 0); }
  get issues() { const all = new Map([...this.folders.values()].flatMap(f => f.issues).map(i => [i.key, i])); return [...all.values()].sort((a, b) => a.level === b.level ? a.label.localeCompare(b.label) : a.level === 'red' ? -1 : 1); }

  /* One thing at a time, so a look never overlaps a sync or an edit being put back. */
  turn(fn) { const t = this.last.then(() => this.closed ? undefined : fn()); this.last = t.catch(() => {}); return t; }
  async add(...dirs) {
    const fresh = [];
    for (const d of dirs) {
      const root = resolve(d); if (!existsSync(root) || !statSync(root).isDirectory()) throw Error(`${d} isn’t a folder.`);
      if (this.folders.has(key(root))) continue;
      const f = { root, host: new FileHost(new Disk(root), { real: true }), ordinary: new Map(), issues: [], count: 0, tries: 0 }; this.folders.set(key(root), f); fresh.push(f);
    }
    await this.turn(async () => { for (const f of fresh) await this.look(f); this.tell(); });
  }
  lookAll() { return this.turn(async () => { for (const f of this.folders.values()) await this.look(f); this.tell(); }); }
  setSyncing(on) { this.syncing = on; return this.lookAll(); }
  close() { this.closed = true; clearInterval(this.clock); for (const f of this.folders.values()) { clearTimeout(f.timer); this.deaf(f); } }

  listen(f) {
    const lost = () => { this.deaf(f); this.soon(f, 0); };
    /* When the folder itself is deleted, Windows sends its full path over and over, so stop listening at the first one. */
    try { f.watch = fsWatch(f.root, { recursive: true }, (kind, name) => { if (name && isAbsolute(name)) lost(); else if (matters(kind, name)) this.soon(f); }); f.watch.on('error', lost); }
    catch { f.watch = null; }                                                              // the regular look still covers it
  }
  deaf(f) { f.watch?.close(); f.watch = null; }
  /* Waits for a pause, but never more than ten seconds in a folder that's always busy. */
  soon(f, wait = this.quiet) {
    if (this.closed) return; const now = Date.now(); f.since ??= now; clearTimeout(f.timer);
    f.timer = setTimeout(() => this.turn(async () => { await this.look(f); this.tell(); }), Math.max(0, Math.min(wait, f.since + 10000 - now)));
  }
  async look(f) {
    clearTimeout(f.timer); f.since = null;
    try {
      if (!existsSync(f.root)) { this.deaf(f); f.count = 0; throw Error('This folder can’t be found, so it isn’t being watched.'); }
      if (!f.watch) this.listen(f);
      let now = await find(f); if (this.syncing) now = await this.match(f, now);
      /* A workbook that's still being saved can't be read for a moment. Try again before saying so. */
      if (now.found.some(i => i.unreadable)) { if (f.tries++ < 3) { const bad = new Set(now.found.filter(i => i.unreadable).map(i => i.book)); now.found = [...now.found.filter(i => !i.unreadable), ...f.issues.filter(i => bad.has(i.book))]; this.soon(f, 2000); } } else f.tries = 0;
      f.issues = now.found; f.count = now.count;
    } catch (e) { f.issues = [{ key: key(f.root), label: basename(f.root) || f.root, md: f.root, book: f.root, level: 'red', what: e.message, tail: '', canRestore: false, folder: true }]; }
  }
  /* Only when syncing is on. The command line's sync does the work: it leaves waiting changes and open workbooks alone. */
  async match(f, before) {
    if (!before.found.some(i => ['sheet', 'text', 'both'].includes(i.state))) return before;
    const said = []; await sync(f.root, m => said.push(m)); const after = await find(f), left = new Map(after.found.map(i => [i.key, i]));
    for (const i of before.found) { const now = left.get(i.key), book = basename(i.book); if (!now) this.onSaid(i.state === 'text' ? `${book} was updated from ${i.label}.` : i.state === 'sheet' ? `${i.label} was updated from ${book}.` : `${i.label} and ${book} were matched.`); else if (now.state === i.state) now.tail = said.find(m => m.startsWith(book)) || now.tail; }
    return after;
  }
  /* Tells the caller how things stand, and which of it is news. */
  tell() { if (this.closed) return; const all = this.issues, news = all.filter(i => this.told.get(i.key) !== i.what); this.told = new Map(all.map(i => [i.key, i.what])); this.onChange(all, news); }

  /* Puts the agreed text back. Only when a person asks, and only if the file still says what they were shown. The edited text is kept beside it. */
  putBack(id) {
    return this.turn(async () => {
      const f = [...this.folders.values()].find(x => x.issues.some(i => i.key === id)), was = f?.issues.find(i => i.key === id); if (!was?.canRestore) throw Error('There’s nothing to put back any more.');
      await this.look(f); const now = f.issues.find(i => i.key === id);
      if (now?.what !== was.what || !now.canRestore) { this.tell(); return `${was.label} has changed since then, so nothing was put back.`; }
      const said = await restore(now.md); await this.look(f); this.tell(); return said;
    });
  }
}

/* One line for a notification. Windows cuts long ones off, so the reason is shortened and what it means is kept. */
export const brief = (i, most = 200) => [clip(i.what, most - i.tail.length - 1), i.tail].filter(Boolean).join(' ');
