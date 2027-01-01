/* Puts locking underneath the engine. See spec/LOCKING.md. Experimental, and not independently reviewed.

   LockFs is the one place that reads or writes a locked file. Above it, the engine sees ordinary bytes, held in memory only.
   LockHost adds what the engine has to do differently, such as bringing every text up to date when its workbook gets a new fingerprint.
   A project that isn't locked goes straight through both, and nothing about it changes. */
import { FileHost } from '../core/files.mjs';
import { Zip } from '../core/zip.mjs';
import { readKept, writeKept } from '../core/xlsx.mjs';
import { dress, undress, stampBy, stem, folder, DAYS, DAY } from '../core/vault.mjs';
import { check } from '../core/gate.mjs';
import { around, parse } from '../core/table.mjs';
import { LOCKS, LockError, isLockedBook, fingerprint, newKey, peek, lock, unlock } from '../core/lock.mjs';
import * as P from '../core/project.mjs';
import { openBook, sealBook } from './office.mjs';
import { person, saved } from './password.mjs';

const dec = new TextDecoder(), utf = s => new TextEncoder().encode(s), name = p => p.replace(/^.*[\\/]/, ''), NEVER = 'A'.repeat(43);
const isBook = p => /\.xls[xm]$/i.test(p) && !name(p).startsWith('~$'), isText = p => /\.md$/i.test(p);
export const stop = (code, message) => { throw new LockError(code, message); };
export const RUN = 'npx sheetmd', quote = p => /^[\w./@:+-]+$/.test(p) ? p : `"${p}"`;
export const locksIn = async plain => { const t = (await readKept(Zip.read(plain)))[LOCKS]; return t ? JSON.parse(t) : null; };

/* ---------- The passwords one command has been given ---------- Held in memory until it ends.
   book({ path, again })        asks for a workbook password. Null means nobody is there, or they said no
   text({ path, kid, again })   the same for a reading password */
export class Ring { constructor({ book = null, text = null } = {}) { this.askBook = book; this.askText = text; this.pw = new Map(); this.keys = new Map(); } }
/* What any program on this computer may do once it's been unlocked: read, with the saved reading password. A person at a terminal is asked instead. */
const reading = async ({ path, kid, again }) => (!again && await saved.read(kid)) || (process.stdin.isTTY ? person.ask({ label: `Password for ${name(path)}`, note: again ? 'That password doesn’t open this file.' : '', button: 'Open' }) : null);
export const reader = () => new Ring({ text: reading });
/* why: { title, words, lines, button }, so a person knows what they're saying yes to. It can be filled in just before the question is asked. */
export function asker(why = {}) { const r = new Ring({ text: reading, book: ({ path, again }) => person.ask({ title: why.title || `${name(path)} is locked`, words: why.words, lines: why.lines, note: again ? 'That password doesn’t open this workbook.' : '', label: `Password for ${name(path)}`, button: why.button || 'Open' }) }); r.why = why; return r; }

export class LockFs {
  constructor(base, ring = reader()) { this.base = base; this.ring = ring; this.open = new Map(); this.kept = new Map(); }
  list() { return this.base.list(); }
  stamp(p) { return this.base.stamp(p); }
  names(d) { return this.base.names?.(d) ?? []; }
  async first(p) { return this.base.first ? this.base.first(p) : this.base.read(p); }
  async remove(p) { if (isBook(p) && isLockedBook(await this.first(p)) || isText(p) && peek(dec.decode(await this.base.read(p) || utf('')))) stop('refused', `${name(p)} is locked, so it wasn’t removed.`); return this.base.remove(p); }

  async book(p) {
    const raw = await this.base.read(p); if (!raw) return null; if (!isLockedBook(raw)) { if (this.mend) this.#learn(await locksIn(raw)); return { raw, plain: raw, locks: null }; } const id = await fingerprint(raw), was = this.open.get(p); if (was?.id === id) return was;
    let pw = this.ring.pw.get(p), plain; for (let n = 0; ; n++) {
      if (!pw) pw = await this.ring.askBook?.({ path: p, again: n > 0 }); if (!pw) stop('locked', `${name(p)} is locked. This needs the workbook password, which only a person can give.`);
      try { plain = openBook(raw, pw); break; } catch (e) { if (e.code !== 'password' || n > 1 || !this.ring.askBook) throw e; pw = null; }
    }
    const locks = await locksIn(plain), x = { id, raw, plain, locks }; this.open.set(p, x); this.ring.pw.set(p, pw); this.#learn(locks); return x;
  }
  /* "before" is the reading password before this one, so texts that a change of password didn't reach can still be opened. */
  #learn(locks) { for (const k of [locks?.before, locks?.reading]) if (k) this.ring.keys.set(k.kid, k); }
  async text(p) {
    const b = await this.base.read(p); if (!b) return null; const raw = dec.decode(b), h = peek(raw); if (!h) return { raw, plain: raw, locked: false, bytes: b }; let u, k = this.ring.keys.get(h.kid);
    if (k) u = await unlock(raw, k.password); else for (let n = 0; ; n++) {
      const pw = await this.ring.askText?.({ path: p, kid: h.kid, again: n > 0 }); if (!pw) stop('locked', h.excel ? `${name(p)} is locked, and this computer doesn’t have its reading password. A person can unlock it once, with: ${RUN} unlock ${quote(name(P.joinPath(p, h.excel)))}` : `${name(p)} is locked. Only somebody with its password can open it.`);
      try { u = await unlock(raw, pw); this.ring.keys.set(h.kid, { password: pw, kid: h.kid, p2s: h.p2s, p2c: h.p2c }); break; } catch (e) { if (e.code !== 'password') throw e; k = await this.#fromBook(p, h, pw); if (k) { this.ring.keys.set(k.kid, k); u = await unlock(raw, k.password); break; } if (n > 1) throw e; }
    }
    return { raw, ...u, plain: u.stale ? u.agreed : u.suggested ?? u.agreed, locked: true };
  }
  /* Someone who has the workbook password never needs to know the reading one. It's inside. */
  async #fromBook(p, h, pw) { const b = h.excel && P.joinPath(p, h.excel), raw = b && await this.base.read(b); if (!isLockedBook(raw)) return null; try { const l = await locksIn(openBook(raw, pw)); return [l?.reading, l?.before].find(k => k?.kid === h.kid) || null; } catch { return null; } }

  async read(p) { if (isBook(p)) return (await this.book(p))?.plain ?? null; if (isText(p)) { const t = await this.text(p); return t && (t.bytes || utf(t.plain)); } return this.base.read(p); }
  async write(p, b) {
    if (isBook(p)) {
      const now = isLockedBook(await this.first(p)), locks = this.kept.has(p) ? this.kept.get(p) : now ? await locksIn(b) : null; if (!locks) { if (now) stop('refused', `${name(p)} would lose its lock, so it wasn’t saved.`); return this.base.write(p, b); }
      const pw = this.ring.pw.get(p); if (!pw) stop('locked', `${name(p)} can’t be saved without the workbook password.`); const raw = sealBook(b, pw); if (Buffer.compare(openBook(raw, pw), b)) stop('damaged', 'The locked workbook didn’t read back the same, so nothing was saved.');
      await this.base.write(p, raw); this.open.set(p, { id: await fingerprint(raw), raw, plain: b, locks }); this.#learn(locks); return;
    }
    if (isText(p)) { const was = await this.base.read(p); let h = null; try { h = was && peek(dec.decode(was)); } catch { h = true; } if (h) stop('refused', `${name(p)} is locked, so a readable copy wasn’t written over it.`); }
    /* A readable file is fine unless it would give away what's in a locked workbook. */
    const at = folder(p), kept = /^(.*?)\.(history\.jsonl\.gz|backups\.zip|recovered\.zip|backups\.damaged.*|recovered\.damaged.*)$/i.exec(name(p)), req = /^((?:.*\/)?)\.req\/([^/]+)\//.exec(p), of = isText(p) ? [P.joinPath(p, P.head(dec.decode(b)).excel || '?')] : kept || req ? ['.md.xlsx', '.md.xlsm', '.xlsx', '.xlsm'].map(x => (req ? req[1] + req[2] : at + kept[1]) + x) : [];
    for (const x of of) if (isLockedBook(await this.first(x))) stop('refused', `${name(p)} would hold readable contents of ${name(x)}, which is locked, so it wasn’t written. To lock its text files too, run: ${RUN} lock ${quote(name(x))}`);
    return this.base.write(p, b);
  }
  /* The only way a locked text is written. Leaves the file alone if nothing in it changes. */
  async writeText(p, { agreed, suggested, excel, book, key, waiting = null }) {
    const was = await this.text(p).catch(e => { if (e.code === 'locked' || e.code === 'newer') throw e; return null; }), same = was?.locked && was.kid === key.kid && was.agreed === agreed && was.book === book && was.excel === excel;
    if (same && (waiting ? was.blocks[1] === waiting : !was.stale && was.suggested === suggested)) return false; await this.base.write(p, utf(await lock({ agreed, suggested, excel, book, key, keep: same ? was.blocks[0] : null, waiting }))); return true;
  }
}

/* Does the workbook hold everything this suggestion asked for? */
function taken(agreed, next, base) {
  const c = check(agreed, next), row = (t, id) => { const m = parse(t).model; return m.rows.find(r => r[m.key] === id); }; return !c.problems.length && c.changes.length > 0 && JSON.stringify(around(agreed)) === JSON.stringify(around(next)) && c.changes.every(x => { const r = row(base, x.id); return !!r && (x.kind === 'cell' ? r[x.col] === x.to : x.kind === 'new' && JSON.stringify(r) === JSON.stringify(row(next, x.id))); });
}

export class LockHost extends FileHost {
  locks = true;
  constructor(fs, o) { super(fs, { real: true, ...o }); }
  guarded(e) { return e.store.json(LOCKS); }
  /* fs.mend: for the commands that lock a workbook again, or turn the lock off. Everything else stops at one that has lost its password. */
  async open(p, again) {
    const e = await super.open(p, again), k = this.guarded(e), shut = this.shut(p); if (k && !shut && !this.fs.mend) stop('unlocked', `${name(p)} should be locked, but its password has been removed.`); if (shut && e.out) stop('refused', `The .req folder holds readable contents of ${name(p)}, which is locked.`); this.fs.kept.set(p, k);
    if (e.forged && !this.fs.mend) stop('forged', `The agreed text in ${name(e.forged)} isn’t what ${name(p)} holds, though it says it is. Somebody with the reading password may have changed it, so nothing was done. To write it again from the workbook: ${RUN} lock ${quote(name(p))}`); return e;
  }
  shut(p) { return this.fs.open.has(p); }
  /* What the engine is shown. The agreed text always comes from the workbook, never from the file, and only a suggestion made on that agreed text counts.
     Any other suggestion is remembered in e.off, and stays in the file as it is until a person takes it out. One the workbook has taken already, just before the power went out say, is finished with. */
  async readText(e, l, peeking) {
    const p = this.mdPath(e, l), t = await this.#text(p); if (!t) return null; if (!t.locked) return super.readText(e, l, peeking); if (!this.shut(e.path) && !this.fs.mend && !this.guarded(e)) stop('locked', `${name(p)} is locked, but ${name(e.path)} isn’t.`);
    if (!peeking) this.stamps.set(p, await this.fs.stamp(p)); const base = P.accepted(e.store, l)?.text ?? null, old = undress(t.agreed) !== base, done = t.suggested !== null && base !== null && (undress(t.suggested) === base || old && !t.stale && taken(undress(t.agreed), undress(t.suggested), base)), off = t.suggested !== null && !done && (t.stale || old); e.off = { ...e.off, [l.id]: off ? t.blocks[1] : null };
    if (old && this.shut(e.path) && t.book === this.fs.open.get(e.path).id) e.forged = p; const use = off || done || t.suggested === null ? base : t.suggested; if (!peeking) { e.stamped[l.id] = 'good'; e.by[l.id] = stampBy(t.plain); } return use === null ? null : undress(use);
  }
  /* Null for a text that isn't there, or that's too damaged to say anything. */
  async #text(p) { try { return await this.fs.text(p); } catch (e) { if (e.code === 'damaged' || e.code === 'merge') return null; throw e; } }
  /* Does the sheet still say what was last agreed? If not, its text can't claim to match this version of the workbook. */
  async #settled(e, l) { const base = P.accepted(e.store, l), sheet = await this.readSheet(e, l).catch(() => null); return !!base && !!sheet && P.state(e.store, l, sheet, base.text).state === 'match'; }
  async saveText(e, l, t, by) {
    const k = this.guarded(e); if (!k) return super.saveText(e, l, t, by); const base = P.accepted(e.store, l).text, p = this.mdPath(e, l), was = await this.#text(p), same = undress(t) === base;
    await this.fs.writeText(p, { agreed: await dress(base), suggested: same ? null : await dress(t, by), waiting: e.off?.[l.id] || null, excel: P.head(base).excel, book: await this.#settled(e, l) ? await fingerprint(await this.fs.base.read(e.path)) : was?.book || NEVER, key: k.reading }); this.stamps.set(p, await this.fs.stamp(p));
  }
  async commit(e, texts = {}) { const moved = e.moved || e.store.dirty.size; this.fs.kept.set(e.path, this.guarded(e)); await super.commit(e); if (moved && this.guarded(e)) await this.refresh(e, { texts }); }
  /* Every text names the exact workbook it was last matched with, so all of them are brought up to date after the workbook is saved.
     If something stops halfway, the check notices, and doing it again finishes the job. make: also puts back a text that's missing or damaged. */
  async refresh(e, { texts = {}, make = false } = {}) {
    for (const l of P.project(e.store).links) { const t = await this.#text(this.mdPath(e, l)); if (!t && !make) continue; const base = P.accepted(e.store, l).text, next = texts[l.id] ?? (!t || e.off?.[l.id] || t.locked && (t.suggested === null || t.stale || undress(t.agreed) !== base) ? base : t.plain); await this.saveText(e, l, next, stampBy(t?.plain || '')); }
  }
  /* Whole locked workbooks in an ordinary zip. Excel opens each one with the password it had at the time. */
  async backup(e, why, bytes) { return this.guarded(e) ? backupLocked(this.fs.base, e.path) : super.backup(e, why, bytes); }
  async backups(e) { return this.guarded(e) ? { list: [], left: [] } : super.backups(e); }
  /* The history stays inside the locked workbook. */
  async history(e) { if (!this.guarded(e)) return super.history(e); }
  async lost(e) { return this.guarded(e) ? [] : super.lost(e); }
  async snapshot(e, t) { if (!this.guarded(e)) return super.snapshot(e, t); }
  async keepIn(e, where) { if (this.guarded(e)) stop('refused', 'A locked workbook keeps everything inside it, so this can’t be used.'); return super.keepIn(e, where); }
  async rename(e, to) {
    if (to === e.path || !this.guarded(e)) return super.rename(e, to); this.all = await this.fs.list(); if (this.all.includes(to)) throw Error(`${name(to)} already exists.`); if (this.locked(e)) throw Error(`${e.name} is open in Excel. Close it first, then rename it.`);
    const from = e.path, was = []; for (const l of P.project(e.store).links) { const t = await this.#text(this.mdPath(e, l)); if (e.off?.[l.id]) stop('stale', staleSays(l.md)); was.push([l, t]); }
    P.renamed(e.store, to); const z = Zip.read(e.bytes); await writeKept(z, Object.fromEntries(e.store.files)); this.fs.ring.pw.set(to, this.fs.ring.pw.get(from)); this.fs.kept.set(to, this.guarded(e)); await this.fs.write(to, await z.write()); const x = await this.open(to); x.off = {};
    for (const [l, t] of was) if (t) await this.saveText(x, l, t.locked && t.suggested !== null ? P.pointTo(undress(t.plain), l, to) : P.accepted(x.store, l).text, stampBy(t.plain));
    await this.fs.base.remove(from); this.books.delete(from); this.stamps.delete(from); this.all = await this.fs.list(); return x;
  }
}
/* Needs no password. */
export async function backupLocked(fs, p) {
  const at = `${folder(p)}${stem(p)}.backups.zip`, raw = await fs.read(p), old = await fs.read(at), z = old ? Zip.read(old) : new Zip(), names = z.names().sort(), last = names.at(-1); if (!isLockedBook(raw)) return null;
  for (const n of names) if (!isLockedBook(await z.bytes(n))) stop('refused', `${name(at)} holds readable copies from before the workbook was locked. Move it somewhere safe, or delete it.`); if (last && Buffer.compare(await z.bytes(last), raw) === 0) return null;
  for (const n of names) { const m = /^(\d{4}-\d\d-\d\dT\d\d)-(\d\d)-(\d\d)/.exec(n); if (n !== last && m && Date.now() - Date.parse(`${m[1]}:${m[2]}:${m[3]}Z`) > DAYS * DAY) z.delete(n); }
  z.set(`${new Date().toISOString().replace(/[:.]/g, '-')} ${name(p)}`, raw); await fs.write(at, await z.write()); return true;
}

/* ---------- Words ---------- */
export const staleSays = t => `The suggestion in ${name(t)} was made on a different version of the agreed text, so it can’t be used. Take it back with “restore”, then make it again.`;
/* What's wrong with a locked pair, for the check and for status. x comes from core/commit.mjs. */
export function lockSays(x) {
  const t = x.text && name(x.text), b = x.book && name(x.book); return { 'lock-lost': t && x.half ? `${t} is locked, but ${b} isn’t.` : `${b} should be locked, but its password has been removed.`, 'lock-text': `${t} isn’t locked, but ${b} is.`, 'lock-moved': `${t} and ${b} weren’t saved together. One of them has changed since.`, 'lock-waiting': `${t} has a suggestion waiting for a person.`,
    'lock-stale': `The suggestion in ${t} was made on a different version of the agreed text.`, 'lock-damaged': `${t} can’t be checked. ${x.message || ''}`.trim(), 'lock-copies': `${x.file && name(x.file)} holds readable contents of ${b}, which is locked.`, 'lock-off': `${t || b} was locked before, and isn’t now.`, unreadable: `${b} is locked, and none of its text files are here, so it can’t be checked.` }[x.why];
}
/* One line for each change, for a person to read before they say yes. */
const plain = (v, n = 80) => { const s = String(v ?? '').replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').trim(); return !s ? '(blank)' : s.length > n ? `${s.slice(0, n - 1)}…` : s; };
export function changeLines(agreed, next, rowText = () => '') {
  const c = check(agreed, next), L = c.changes.map(x => x.kind === 'cell' ? `${plain(x.id)}  ${plain(x.col)}: ${plain(x.from)} → ${plain(x.to)}` : x.kind === 'new' ? `${plain(x.id)}  new row${rowText(x.id) ? `: ${plain(rowText(x.id), 160)}` : ''}` : x.kind === 'merges' ? 'joined cells' : 'colours, widths or other formatting');
  for (const p of c.problems) if (p.code === 'row-missing') L.push(`${plain(p.id)}  row deleted`); const [a, b] = [agreed, next].map(t => JSON.stringify(around(t))); if (a !== b) L.push('the words around the rows'); return L;
}
/* What an accept would do, as far as it can be seen without the workbook password. Null for a pair that isn't locked. It never asks for anything. */
export async function preview(base, p) {
  const raw = await base.read(p); let h; try { h = raw && peek(dec.decode(raw)); } catch { return null; } if (!h?.excel) return null; const o = { book: P.joinPath(p, h.excel), waiting: h.state === 'suggested', stale: h.stale, by: '', lines: null };
  try { const t = await new LockFs(base, new Ring({ text: ({ kid, again }) => again ? null : saved.read(kid) })).text(p); if (t.suggested !== null) { o.by = stampBy(t.suggested); o.lines = changeLines(undress(t.agreed), undress(t.suggested)); } } catch { /* it's shown once the workbook is open */ } return o;
}
