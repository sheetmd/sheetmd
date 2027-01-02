/* Folder-backed project host for SheetMD. Reads and updates real .md.xlsx workbooks and linked .md files. */
import { Book, readKept, writeKept, patch, arrange, addColumn, recalc } from './xlsx.mjs';
import { Zip } from './zip.mjs';
import { Store } from './history.mjs';
import { stem, folder, OURS, dress, undress, stampOf, stampBy } from './vault.mjs';
import { LOCKS, LockError, isLockedBook, isLockedText } from './lock.mjs';
import * as P from './project.mjs';

const dec = new TextDecoder(), utf = s => new TextEncoder().encode(s), dir = folder, SKIP = /^(node_modules|\.git|Backups)$/i;
/* A .req folder was an option before 0.6. The workbook's own copy is older than the folder's, so going on without it would lose history. */
export const oldFolder = p => `${p.replace(/^.*\//, '')} keeps its SheetMD data in a .req folder, which isn’t used any more. Put it back in the workbook once, with the last version that can: npx sheetmd@0.5.0 pack "${p.replace(/^.*\//, '')}"`;
export class MemFs {
  constructor(files) { this.f = new Map(Object.entries(files)); this.t = 1; this.times = new Map(); }
  async list() { return [...this.f.keys()]; }
  async read(p) { return this.f.get(p) ?? null; }
  async write(p, b) { this.f.set(p, b); this.times.set(p, ++this.t); }
  async stamp(p) { return this.f.has(p) ? `${this.times.get(p) || 0}` : null; }
  async remove(p) { this.f.delete(p); }
}
/* Locked files are only opened by a host that can lock them again (see cli/locks.mjs, which sets "locks"). Any other one stops, so it can't save a readable copy over them. */
export class FileHost {
  locks = false;
  constructor(fs, { real = false, auto = true } = {}) { this.fs = fs; this.real = real; this.auto = auto; this.books = new Map(); this.stamps = new Map(); }
  draws = [];
  async scan() {
    this.all = await this.fs.list(); const out = [];
    for (const p of this.all.filter(p => /\.xls[xm]$/i.test(p) && !/(^|\/)Backups\//i.test(p) && !stem(p).startsWith('~$'))) { try { const e = await this.open(p); out.push(e); } catch (x) { out.push({ path: p, name: stem(p), error: x.message, code: x.code, links: [], sheets: [] }); } }
    return out;
  }
  async open(p, again) {
    if (this.books.has(p) && !again && (this.unsaved(this.books.get(p)) || this.stamps.get(p) === await this.fs.stamp(p))) { const e = this.books.get(p); await this.look(e); return e; }
    const bytes = await this.fs.read(p); if (!bytes) throw Error('This workbook can’t be found.'); if (isLockedBook(bytes)) throw new LockError('locked', `${p.replace(/^.*\//, '')} has a password, so it can’t be opened here.`); if ((this.all || await this.fs.list()).includes(`${dir(p)}.req/${stem(p)}/project.json`)) throw Object.assign(Error(oldFolder(p)), { code: 'old-folder' });
    const book = await Book.open(bytes), kept = await readKept(book.zip); if (kept[LOCKS] && !this.locks) throw new LockError('unlocked', `${p.replace(/^.*\//, '')} should be locked, but its password has been removed.`);
    const e = { path: p, name: stem(p), bytes, book, store: new Store(kept), file: {}, held: {}, stamped: {}, by: {} }; this.books.set(p, e); this.stamps.set(p, await this.fs.stamp(p)); await this.look(e); return e;
  }
  async look(e) { const pr = P.project(e.store); e.sheets = e.book.sheets.filter(s => !s.hidden && !pr.links.some(l => l.sheet === s.name)).map(s => s.name); e.links = []; for (const l of pr.links) { const text = e.held[l.id] ?? await this.readText(e, l, true), sheet = await this.readSheet(e, l).catch(x => ({ error: x.message })); e.links.push({ ...l, path: this.mdPath(e, l), text, state: sheet.error ? { state: 'missing', label: sheet.error } : P.state(e.store, l, sheet, text) }); } }
  mdPath(e, l) { return P.joinPath(e.path, l.md); }
  async readText(e, l, peek) { const p = this.mdPath(e, l), at = await this.fs.stamp(p), b = await this.fs.read(p); if (!peek) this.stamps.set(p, at); if (!b) return null; const t = dec.decode(b); if (isLockedText(t)) throw new LockError('locked', `${p.replace(/^.*\//, '')} is locked, but its workbook isn’t.`); if (!peek) { e.stamped[l.id] = await stampOf(t); e.by[l.id] = stampBy(t); } return undress(t); }
  async readSheet(e, l) { const s = await e.book.sheet(l.sheet), a = P.accepted(e.store, l); s.key = P.head(a?.text || '').id || s.key; return s; }
  async saveText(e, l, t, by) { const p = this.mdPath(e, l); await this.fs.write(p, utf(await dress(t, by))); this.stamps.set(p, await this.fs.stamp(p)); }
  locked(e) { return this.real && this.all?.includes(`${dir(e.path)}~$${e.path.slice(dir(e.path).length)}`); }
  async took(e, bytes) { e.bytes = bytes; e.book = await Book.open(bytes); e.moved = true; }
  async apply(e, l, sheet, r) {
    const last = sheet.rows.at(-1)?.[sheet.key], mid = r.put || (r.add || []).filter(a => { const x = r.after?.[a[sheet.key]]; return x != null && x !== last && (x === '' || sheet.rows.some(q => q[sheet.key] === x)); }).map(row => ({ row, after: r.after[row[sheet.key]] })); let add = (r.add || []).filter(a => !mid.some(m => m.row === a));
    if (r.writes?.length) { await this.took(e, await patch(e.book, sheet, { writes: r.writes })); sheet = await this.readSheet(e, l); }
    if (mid.length || r.del?.length) { try { await this.took(e, await arrange(e.book, sheet, { add: mid, del: r.del || [] })); } catch (x) { if (r.put || r.del?.length) throw x; add = r.add; } sheet = await this.readSheet(e, l); }
    if (add.length) await this.took(e, await patch(e.book, sheet, { add }));
  }
  async addColumn(e, sheet, c) { await this.took(e, await addColumn(e.book, sheet, c)); }
  unsaved(e) { return !!e && !!(e.moved || e.store.dirty.size || Object.keys(e.held).length); }
  async commit(e) {
    if (!e.moved && !e.store.dirty.size) return;
    this.all = await this.fs.list(); if (this.locked(e)) throw Error(`${e.name} is open in Excel, so it can’t be saved from here. Close it there, or use an Excel add-in.`); if (this.real && this.stamps.get(e.path) !== await this.fs.stamp(e.path)) throw Object.assign(Error(`${e.name} was just saved by something else. It’s been read again. Your text is safe.`), { again: true });
      const z = Zip.read(e.bytes); await writeKept(z, Object.fromEntries(e.store.files)); e.bytes = await z.write(); e.book = await Book.open(e.bytes); await this.fs.write(e.path, e.bytes); this.stamps.set(e.path, await this.fs.stamp(e.path));
    e.moved = false; e.store.dirty.clear();
  }
  async rename(e, to) {
    if (to === e.path) return e; this.all = await this.fs.list(); if (this.all.includes(to)) throw Error(`${to.replace(/^.*\//, '')} already exists.`); if (this.locked(e)) throw Error(`${e.name} is open in Excel. Close it first, then rename it.`); if (!this.auto && this.unsaved(e)) throw Error('Save your changes first, then rename it.');
    const from = e.path; P.renamed(e.store, to); const z = Zip.read(e.bytes); await writeKept(z, Object.fromEntries(e.store.files)); const bytes = await z.write(); await this.fs.write(to, bytes); const back = await this.fs.read(to); if (!back || back.length !== bytes.length || back.some((x, i) => x !== bytes[i])) throw Error('The new file didn’t save properly, so the old one was left as it is.');
    for (const l of P.project(e.store).links) { const t = await this.readText(e, l, true); if (t != null) await this.fs.write(P.joinPath(to, l.md), utf(await dress(P.pointTo(t, l, to)))); } await this.fs.remove(from); this.books.delete(from); this.stamps.delete(from); this.all = await this.fs.list(); return this.open(to);
  }
  async moved(e, l) { const m = this.mdPath(e, l), a = await this.fs.stamp(m), b = await this.fs.stamp(e.path); return { text: a !== null && a !== this.stamps.get(m), book: b !== null && b !== this.stamps.get(e.path) }; }
  async file(p) { const b = await this.fs.read(p); return b && undress(dec.decode(b)); }
}
export { OURS, recalc };
