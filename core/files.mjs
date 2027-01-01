/* Folder-backed project host for SheetMD. Reads and updates real .md.xlsx workbooks and linked .md files. */
import { Book, readKept, writeKept, patch, arrange, addColumn, recalc } from './xlsx.mjs';
import { Zip } from './zip.mjs';
import { Store } from './history.mjs';
import { Vault, stem, folder, beside, OURS, joinHistory, lostFrom, dress, undress, stampOf, stampBy } from './vault.mjs';
import { LOCKS, LockError, isLockedBook, isLockedText } from './lock.mjs';
import * as P from './project.mjs';

const dec = new TextDecoder(), utf = s => new TextEncoder().encode(s), dir = folder, SKIP = /^(node_modules|\.git|Backups)$/i;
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
  constructor(fs, { real = false, auto = true } = {}) { this.fs = fs; this.real = real; this.auto = auto; this.books = new Map(); this.stamps = new Map(); this.saved = new Map(); this.snaps = new Map(); }
  draws = [];
  async scan() {
    this.all = await this.fs.list(); const out = [];
    for (const p of this.all.filter(p => /\.xls[xm]$/i.test(p) && !/(^|\/)Backups\//i.test(p) && !stem(p).startsWith('~$'))) { try { const e = await this.open(p); out.push(e); } catch (x) { out.push({ path: p, name: stem(p), error: x.message, code: x.code, links: [], sheets: [] }); } }
    return out;
  }
  async open(p, again) {
    if (this.books.has(p) && !again && (this.unsaved(this.books.get(p)) || this.stamps.get(p) === await this.fs.stamp(p))) { const e = this.books.get(p); await this.look(e); return e; }
    const bytes = await this.fs.read(p); if (!bytes) throw Error('This workbook can’t be found.'); if (isLockedBook(bytes)) throw new LockError('locked', `${p.replace(/^.*\//, '')} has a password, so it can’t be opened here.`); const book = await Book.open(bytes), req = `${dir(p)}.req/${stem(p)}/`, files = (this.all || await this.fs.list()).filter(x => x.startsWith(req)), out = files.includes(req + 'project.json'); let kept = {};
    if (out) for (const f of files) kept[f.slice(req.length)] = dec.decode(await this.fs.read(f)); else kept = await readKept(book.zip); if (kept[LOCKS] && !this.locks) throw new LockError('unlocked', `${p.replace(/^.*\//, '')} should be locked, but its password has been removed.`);
    const e = { path: p, name: stem(p), bytes, book, req, out, store: new Store(kept), file: {}, held: {}, stamped: {}, by: {} }; this.books.set(p, e); this.stamps.set(p, await this.fs.stamp(p)); await this.look(e); return e;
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
    if (!e.moved && !e.store.dirty.size) return; if (e.out) for (const p of e.store.dirty) await this.fs.write(e.req + p, utf(e.store.read(p)));
    if (e.moved || !e.out) { this.all = await this.fs.list(); if (this.locked(e)) throw Error(`${e.name} is open in Excel, so it can’t be saved from here. Close it there, or use an Excel add-in.`); if (this.real && this.stamps.get(e.path) !== await this.fs.stamp(e.path)) throw Object.assign(Error(`${e.name} was just saved by something else. It’s been read again. Your text is safe.`), { again: true });
      if (Date.now() - (this.saved.get(e.path) || 0) > 9e5) { await this.backup(e, 'Before your changes'); this.saved.set(e.path, Date.now()); } if (!e.out) { const z = Zip.read(e.bytes); await writeKept(z, Object.fromEntries(e.store.files)); e.bytes = await z.write(); e.book = await Book.open(e.bytes); } await this.fs.write(e.path, e.bytes); this.stamps.set(e.path, await this.fs.stamp(e.path)); }
    e.moved = false; e.store.dirty.clear(); await this.history(e); await this.forget(e);
  }
  async history(e) { const p = beside(e.safe || e.path, 'history.jsonl.gz'); try { const b = await joinHistory(await this.fs.read(p), e.store); if (b) await this.fs.write(p, b); } catch (x) { this.warn?.(x.message); } }
  async lost(e) { try { return await lostFrom(await this.fs.read(beside(e.safe || e.path, 'history.jsonl.gz')), e.store); } catch { return []; } }
  async vault(e, what) { const p = beside(e.safe || e.path, `${what}.zip`), b = await this.fs.read(p); try { return [p, await Vault.open(b)]; } catch { await this.fs.write(p.replace(/zip$/, `damaged ${Date.now()}.zip`), b); return [p, await Vault.open(null)]; } }
  async backup(e, why = 'Backed up by hand', bytes) { const [p, v] = await this.vault(e, 'backups'), x = await v.add(bytes || await this.fs.read(e.path), { why }), n = v.clean(); if (x || n) await this.fs.write(p, await v.write()); return x; }
  async backups(e) { const d = `${dir(e.path)}Backups/`, all = this.fs.names ? await this.fs.names(d) : await this.fs.list(), old = all.filter(p => p.startsWith(d) && / /.test(p) && stem(p.slice(d.length).replace(/^\S+ \d{6} /, '')) === stem(e.path)).map(p => { const m = /(\d{4})-(\d\d)-(\d\d) (\d\d)(\d\d)(\d\d) /.exec(p); return m && { path: p, why: 'In the old Backups folder', at: new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).toISOString() }; }).filter(Boolean);
    const get = async what => (await this.vault(e, what))[1].list().map(x => ({ ...x, what })); return { list: [...await get('backups'), ...old].sort((a, b) => a.at < b.at ? 1 : -1), left: await get('recovered') }; }
  async copy(e, x) { return x.path ? this.fs.read(x.path) : (await this.vault(e, x.what))[1].get(x.id); }
  async snapshot(e, texts = {}) { if (!this.unsaved(e)) return; const z = Zip.read(e.bytes), kept = Object.fromEntries(e.store.files); for (const [i, t] of Object.entries(texts)) kept[`draft/${i}.md`] = t; await writeKept(z, kept); const [p, v] = await this.vault(e, 'recovered'), x = await v.add(await z.write(), { why: 'Not saved' }); if (!x) return; v.drop((this.snaps.get(e.path) || []).slice(0, -2)); this.snaps.set(e.path, [...(this.snaps.get(e.path) || []).slice(-2), x.id]); v.clean(); await this.fs.write(p, await v.write()); }
  async forget(e) { const ids = this.snaps.get(e.path); if (!ids?.length) return; this.snaps.delete(e.path); const [p, v] = await this.vault(e, 'recovered'); v.drop(ids); if (v.list().length) await this.fs.write(p, await v.write()); else await this.fs.remove(p).catch(() => {}); }
  async rename(e, to) {
    if (to === e.path) return e; this.all = await this.fs.list(); if (this.all.includes(to)) throw Error(`${to.replace(/^.*\//, '')} already exists.`); if (this.locked(e)) throw Error(`${e.name} is open in Excel. Close it first, then rename it.`); if (!this.auto && this.unsaved(e)) throw Error('Save your changes first, then rename it.');
    const from = e.path; await this.backup(e, 'Before it was renamed'); P.renamed(e.store, to); const z = Zip.read(e.bytes); if (!e.out) await writeKept(z, Object.fromEntries(e.store.files)); const bytes = await z.write(); await this.fs.write(to, bytes); const back = await this.fs.read(to); if (!back || back.length !== bytes.length || back.some((x, i) => x !== bytes[i])) throw Error('The new file didn’t save properly, so the old one was left as it is.');
    for (const l of P.project(e.store).links) { const t = await this.readText(e, l, true); if (t != null) await this.fs.write(P.joinPath(to, l.md), utf(await dress(P.pointTo(t, l, to)))); } await this.fs.remove(from); this.books.delete(from); this.stamps.delete(from); this.all = await this.fs.list(); return this.open(to);
  }
  async keepIn(e, where) { P.change(e.store, p => { p.keep = where; }); if (where === 'folder') { e.out = true; for (const p of e.store.files.keys()) e.store.dirty.add(p); } else { e.out = false; e.moved = true; if (this.fs.f) for (const p of [...this.fs.f.keys()]) if (p.startsWith(e.req)) this.fs.f.delete(p); } await this.commit(e); if (where !== 'folder' && this.real) await this.#packed(e); }
  /* The folder's own files go once the workbook has been read back and holds every one of them. Anything else in the folder is somebody's, and stays. */
  async #packed(e) {
    const kept = await readKept(Zip.read(await this.fs.read(e.path))), ours = (await this.fs.list()).filter(p => p.startsWith(e.req) && /^((project|styles)\.json|(accepted|history|draft)\/.+)$/.test(p.slice(e.req.length)));
    for (const p of ours) { const n = p.slice(e.req.length); if (n !== 'project.json' && kept[n] !== dec.decode(await this.fs.read(p)) || !kept[n]) throw Error(`The workbook doesn’t hold ${n} as it was, so the .req folder was left as it is.`); } for (const p of ours) await this.fs.remove(p);
  }
  async moved(e, l) { const m = this.mdPath(e, l), a = await this.fs.stamp(m), b = await this.fs.stamp(e.path); return { text: a !== null && a !== this.stamps.get(m), book: b !== null && b !== this.stamps.get(e.path) }; }
  async file(p) { const b = await this.fs.read(p); return b && undress(dec.decode(b)); }
}
export { OURS, recalc };
