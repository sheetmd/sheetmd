/* A locked workbook at a private link. See spec/LOCKING.md. Experimental, and not independently reviewed.

   The link shows a password page first. The right password unlocks the files in this program's memory, for that one browser. Saving locks them
   again before anything reaches the disk. The page never gets the reading password, and a program that only knows the link gets the workbook's name.

   The editor also keeps backups and a history beside a workbook. For a locked one those would be readable, so they stay in memory here and go when the
   link closes. A locked backup is written instead, and the history is inside the workbook as always. */
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { basename } from 'node:path';
import { Desk } from './open.mjs';
import { DiskFs } from './sheetmd.mjs';
import { LockFs, LockHost, Ring, backupLocked, stop, RUN } from './locks.mjs';
import { LOCKS } from '../core/lock.mjs';
import { undress, stampBy } from '../core/vault.mjs';
import { readKept, writeKept } from '../core/xlsx.mjs';
import { Zip } from '../core/zip.mjs';
import * as P from '../core/project.mjs';

const TRIES = 10, slash = p => p.replace(/\\/g, '/'), isBook = p => /\.xls[xm]$/i.test(p), isText = p => /\.(md|markdown)$/i.test(p), dec = new TextDecoder(), mark = b => createHash('sha256').update(b).digest('hex').slice(0, 24), html = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`), wait = ms => new Promise(r => setTimeout(r, ms));

export class LockedDesk extends Desk {
  constructor(book, ring) { super(book); this.fs = new LockFs(new DiskFs(this.dir), ring); this.memory = new Map(); this.backed = 0; }
  path(p) { return slash(this.at(p)); }
  async linked() { const b = await this.fs.book(this.path(this.name)); if (!b?.locks) stop('unlocked', `${this.name} should be locked, but its password has been removed.`); if (this.links?.id !== b.id) this.links = { id: b.id, list: JSON.parse((await readKept(Zip.read(b.plain)))['project.json']).links.map(l => l.md).filter(p => isText(p) && !/(^|[\\/])\.|^[a-z]:|^\//i.test(p)) }; return this.links.list; }
  version(p) { return this.memory.has(p) ? mark(this.memory.get(p)) : super.version(p); }
  async own() { return [this.name, ...await this.linked()].filter(p => this.stat(p)).concat([...this.memory.keys()]); }
  async bytes(p) {
    if (this.memory.has(p)) return [this.memory.get(p), this.version(p)]; const v = this.version(p); if (isText(p)) return [await this.fs.read(this.path(p)), v];
    const z = Zip.read(await this.fs.read(this.path(p))), kept = await readKept(z); delete kept[LOCKS]; await writeKept(z, kept); return [await z.write(), v];
  }
  /* All of it is locked and saved, or it's all put back as it was. */
  async put(list, next) {
    const keep = list.filter(x => this.beside(x.path) || x.path.startsWith('.req/')), real = list.filter(x => !keep.includes(x)), book = real.find(x => x.bytes && isBook(x.path)), from = this.path(this.name), at = next ? this.path(next) : from, base = this.fs.base, now = await this.fs.book(from), was = [];
    const save = async (p, fn) => { was.push([p, await base.read(p)]); return fn(); };
    try {
      for (const x of real) if (x.bytes && !isBook(x.path) && !isText(x.path)) stop('refused', `${basename(x.path)} can’t be saved beside a locked workbook.`); for (const p of await this.linked()) was.push([this.path(p), await base.read(this.path(p))]);
      if (book) {
        if (Date.now() - this.backed > 9e5) { await backupLocked(base, from); this.backed = Date.now(); } const z = Zip.read(book.bytes), kept = await readKept(z); if (!kept['project.json'] || JSON.parse(kept['project.json']).id !== JSON.parse((await readKept(Zip.read(now.plain)))['project.json']).id) stop('refused', 'That’s a different workbook.');
        kept[LOCKS] = JSON.stringify(now.locks); await writeKept(z, kept); this.fs.ring.pw.set(at, this.fs.ring.pw.get(from)); this.fs.kept.set(at, now.locks); await save(at, async () => this.fs.write(at, await z.write()));
      }
      const h = new LockHost(this.fs); h.all = await this.fs.list(); const e = await h.open(at), texts = Object.fromEntries(real.filter(x => x.bytes && isText(x.path)).map(x => [x.path, dec.decode(x.bytes)]));
      for (const l of P.project(e.store).links) if (texts[l.md] !== undefined) { await save(h.mdPath(e, l), () => h.saveText(e, l, undress(texts[l.md]), stampBy(texts[l.md]))); delete texts[l.md]; } const odd = Object.keys(texts)[0]; if (odd) stop('refused', `${basename(odd)} isn’t linked to this workbook, so it can’t be saved from here.`);
      if (book) await h.refresh(e); for (const x of real) if (!x.bytes) await save(this.path(x.path), () => base.remove(this.path(x.path)));
      for (const x of keep) x.bytes ? this.memory.set(x.path, new Uint8Array(x.bytes)) : this.memory.delete(x.path);
    } catch (e) { for (const [p, b] of was.reverse()) try { b ? await base.write(p, b) : await base.remove(p); } catch { /* the message below says it wasn't saved */ } this.fs.open.clear(); throw Object.assign(Error(`Nothing was saved. ${/^(EPERM|EBUSY|EACCES)$/.test(e.code) ? 'Another program is using the file. Close it there, then save again.' : e.message}`), { code: e.code }); }
  }
}

export class Gate {
  constructor(book) { this.book = book; this.wrong = 0; this.passes = new Set(); this.desk = null; this.busy = Promise.resolve(); }
  /* The only page here with a form, and it may only post back to this link. */
  head = { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'", 'Referrer-Policy': 'same-origin' };
  knows(cookie = '') { const m = /(?:^|;\s*)sheetmd=([\w-]{43})(?:;|$)/.exec(cookie); return !!m && [...this.passes].some(p => timingSafeEqual(Buffer.from(p), Buffer.from(m[1]))); }
  forget() { this.passes.clear(); this.desk = null; }
  page(note = '') {
    const n = html(basename(this.book)); return `<!DOCTYPE html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${n}</title><style>
:root{color-scheme:light dark;--line:#8a94a3;--go:#107c41}body{font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:20px;box-sizing:border-box}main{width:min(100%,380px)}h1{font-size:20px;margin:0 0 6px}p{margin:0 0 16px}label{display:block;font-weight:600}input{font:inherit;width:100%;box-sizing:border-box;padding:9px 11px;margin:4px 0 12px;border:1px solid var(--line);border-radius:7px}button{font:inherit;font-weight:600;padding:9px 20px;border:0;border-radius:7px;background:var(--go);color:#fff;cursor:pointer}[role=alert]{color:#c0262d;font-weight:600}@media(prefers-color-scheme:dark){[role=alert]{color:#ff9d9d}}small{display:block;margin-top:18px;opacity:.8}
</style></head><body><main><h1>${n} is locked</h1>${note ? `<p role="alert">${html(note)}</p>` : ''}${this.wrong < TRIES ? `<form method="post" action="enter"><label for="p">Workbook password</label><input id="p" name="password" type="password" autocomplete="off" autofocus required><button>Open</button></form><small>It’s used on this computer only, and it isn’t saved. Don’t type it into a browser an AI agent is using.</small>` : ''}</main></body></html>`;
  }
  /* One try at a time, so guesses can't be made side by side. */
  enter(body, path) { const job = this.busy.then(() => this.#enter(body, path)); this.busy = job.catch(() => {}); return job; }
  async #enter(body, path) {
    const pw = new URLSearchParams(body.subarray(0, 5000).toString('utf8')).get('password') || '', desk = new LockedDesk(this.book, new Ring({ book: ({ again }) => again ? null : pw || null }));
    try { await desk.linked(); } catch (e) {
      if (e.code !== 'password' && e.code !== 'locked') return { page: this.page(e.message) }; this.wrong++; await wait(300); return this.wrong >= TRIES ? { done: true, page: this.page(`That’s ${TRIES} wrong passwords, so this link has closed. To try again: ${RUN} open`) } : { page: this.page('That password doesn’t open this workbook.') };
    }
    this.wrong = 0; if (this.passes.size > 20) this.passes.clear(); const pass = randomBytes(32).toString('base64url'); this.passes.add(pass); if (!this.desk) this.desk = desk; return { desk: this.desk, cookie: `sheetmd=${pass}; HttpOnly; SameSite=Strict; Path=${path}` };
  }
}
