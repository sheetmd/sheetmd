/* The working session. It knows which files are on screen, and whether SheetMD is on in each editor.

   With SheetMD on, edits go through the engine and reach both files. With it off, an editor is just an editor: it saves
   its own file and nothing is compared. Either file can also be changed by something else entirely. All three meet here.

   Edits stay in memory (Draft) until they're saved. Jobs run one at a time, in order, so a sheet edit and a text edit can't cross. */
import { FileHost, OURS } from '../../core/files.mjs';
import { Book, readKept, isNumber, isDateFormat, dateSerial, addColumn, recalc, newWorkbook, guessKey, colName } from '../../core/xlsx.mjs';
import { newBook, tabNames, idsFor } from './book.mjs';
import { inline, plain } from '../../core/rich.mjs';
import { parse, emptyLook } from '../../core/table.mjs';
import { infer, hiddenCols } from '../../core/items.mjs';
import { same } from '../../core/merge.mjs';
import { mdName, stem, folder, stampBy, stampOf, undress } from '../../core/vault.mjs';
import * as P from '../../core/project.mjs';
import { relayout } from '../../core/table.mjs';
import * as H from '../../core/history.mjs';
import { notesIn, withNotes, onlyNotes } from '../../core/notes.mjs';
import { openBook, saveBook, slide, doc as docOf } from './xlsx.mjs';
import { Linked, places, catchUp, editRow, keyOf } from './link.mjs';
import { Draft } from './vfs.mjs';
import { shift } from './shift.mjs';

const dec = new TextDecoder(), enc = s => new TextEncoder().encode(s), base = p => p.replace(/^.*\//, ''), wait = ms => new Promise(r => setTimeout(r, ms));
export const isBook = p => /\.xls[xm]$/i.test(p), isText = p => /\.(md|markdown|txt|csv|json|ya?ml)$/i.test(p), isMd = p => /\.(md|markdown)$/i.test(p), ours = p => OURS.test(p) || /(^|\/)Backups\//i.test(p);
/* A linked text file is called "Budget.sheet.md", so its name says it belongs to a sheet wherever it's seen. */
export const textStem = p => base(p).replace(/(\.sheet)?\.(md|markdown)$/i, ''), sheetMd = p => `${folder(p)}${textStem(p)}.sheet.md`;
export { base, folder, stem, mdName, places };
/* SheetMD wasn't running when these edits were made, so it can't know who made them. */
export const IN_EXCEL = { id: 'outside', name: 'Someone in Excel', colour: '#475569' }, ELSEWHERE = { id: 'outside', name: 'Someone in another editor', colour: '#475569' };

export class Work {
  /* waits: a change found in the text is a suggestion until a person accepts it, whoever wrote it. That's how the command line works too. */
  constructor({ files, me, text, grid, on, sw, waits = false }) { this.waits = waits; this.disk = files; this.files = new Draft(files); this.me = me; this.text = text; this.getGrid = grid; this.on = on; this.sw = sw; this.host = new FileHost(this.files); this.book = null; this.plain = null; this.doc = null; this.chain = Promise.resolve(); this.sessions = new Map(); this.timers = {}; this.steps = []; this.at = -1; this.auto = false; }
  /* ---------- Order ---------- */
  run(job) { const p = this.chain.then(job); this.chain = p.catch(x => { console.error(x); this.on.fail(x); }); return p.catch(() => null); }
  session(who = this.me()) { let s = this.sessions.get(who.id); if (!s) this.sessions.set(who.id, s = H.newSession({ author: { id: who.id, name: who.name } })); s.author.name = who.name; return s; }
  get suggesting() { const p = this.me(); return !!(p.ai || p.suggest); }
  get busy() { return !!(this.timers.sheet || this.timers.text || this.working); }
  #do = { text: () => this.#text(), sheet: () => this.#sheet() };
  async settle() { for (;;) { this.#rest(); const c = this.chain; await c; if (c === this.chain && !this.timers.text && !this.timers.sheet) return; } }
  #rest() { for (const k of ['text', 'sheet']) if (this.timers[k]) { clearTimeout(this.timers[k]); this.timers[k] = 0; this.run(this.#do[k]); } }
  soon(k, ms) { clearTimeout(this.timers[k]); this.timers[k] = setTimeout(() => { this.timers[k] = 0; this.run(this.#do[k]); }, ms); this.#state(); }
  /* With AutoSave on, a pause in the work saves it. */
  #state() { this.on.state(); clearTimeout(this.later); if (this.auto && this.unsaved && !this.book?.stale && !this.plain?.stale && !this.doc?.stale) this.later = setTimeout(() => this.busy ? this.#state() : this.save(), 900); }

  /* ---------- What's open, and what isn't saved ---------- */
  get grid() { return this.getGrid.now?.(); }
  get sheetPath() { return this.book?.shown ? this.book.path : this.plain?.path || null; }
  get textPath() { return this.doc?.path || null; }
  dirty(which) { if (which === 'sheet') return this.plain ? this.plain.dirty : !!this.book?.shown && this.files.dirty; if (which === 'text') return !!this.doc && (this.doc.link ? this.files.dirty || !!this.timers.text : this.text.text !== this.doc.saved); return this.dirty('sheet') || this.dirty('text') || this.files.dirty; }
  get unsaved() { return this.dirty(); }
  unsavedPaths() { const o = new Set([...this.files.f.keys()].filter(p => !ours(p))); if (this.plain?.dirty) o.add(this.plain.path); if (this.doc && !this.doc.link && this.dirty('text')) o.add(this.doc.path); return o; }

  /* ---------- Opening ---------- */
  async openBook(path, sheet) {
    await this.settle(); return this.run(async () => {
      const g = await this.getGrid(); if (!this.sw().sheet) return this.#showPlain(g, path, sheet); if (this.plain) { g.close(); this.plain = null; }
      const old = this.book; if (old?.path !== path) { if (this.files.dirty) throw Error('Save or undo your changes first.'); await this.#start(path); if (this.doc?.link) { this.doc = null; this.text.open(''); } else if (this.doc && this.sw().text) { const k = this.book.links.find(x => x.path === this.doc.path && x.live && !x.missing); if (k && this.text.text === this.doc.saved) { this.doc = { path: k.path, link: k }; this.text.open(k.live.text); } } } else if (old.shown) { if (sheet) g.show(sheet); return old; }
      await this.#showBook(g, sheet); return this.book;
    });
  }
  async #showBook(g, sheet) { const B = this.book, o = B.opened = await openBook(B.e.bytes), names = B.e.book.sheets.filter(s => !s.hidden).map(s => s.name); o.areas = this.#areas(B); this.#since(B, B.path); B.shown = true; B.touched = B.dirty = false; g.load(o.snapshot, o.tables, names.includes(sheet) ? sheet : B.links[0]?.l.sheet || names[0]); for (const k of B.links) this.#seen(k); B.good = structuredClone(o.snapshot); this.#step(); this.#remember(B); this.show(); }
  async #showPlain(g, path, sheet) { const bytes = await this.disk.read(path); if (!bytes) throw Error(`${base(path)} can’t be found.`); await this.#readNotes(path); if (this.book?.shown) { this.book.shown = false; if (!this.doc?.link) this.#end(); } const o = await openBook(bytes); this.plain = { path, opened: o, dirty: false, bytes }; const n = o.sheets.filter(s => !s.hidden).map(s => s.name); g.load(o.snapshot, o.tables, n.includes(sheet) ? sheet : n[0]); this.show(); return this.plain; }
  #areas(B) { return B.links.filter(k => k.sheet?.box && !k.sheet.table).map(k => ({ id: B.opened.sheets.find(s => s.name === k.l.sheet)?.id, g: { ...k.sheet.box, r2: k.sheet.box.r + k.sheet.rows.length } })).filter(a => a.id); }
  /* Starts the engine on one workbook and its text files. The workbook doesn't have to be on screen. texts: what's on screen but not saved. */
  async #start(path, texts = {}) {
    await this.#readNotes(path); this.host.all = await this.files.list(); const e = await this.host.open(path, true), B = { path, e, links: [], shown: false, how: 'sheet', news: [] }; B.saved = this.#lines(e.store); this.book = B; this.sessions.clear();
    for (const l of P.project(e.store).links) B.links.push(await this.#open(B, l, texts)); await this.#keep(); this.steps = []; this.at = -1; this.#step(true); return B;
  }
  #end() { this.book = null; this.steps = []; this.at = -1; }
  async #open(B, l, texts) {
    const e = B.e, path = this.host.mdPath(e, l), raw = await this.files.read(path), t = raw && dec.decode(raw), k = { B, l, path, live: null, sheet: null, missing: !raw, error: null, saved: raw ? undress(t) : null }; if (!e.store.read(`accepted/${l.id}.json`)) return { ...k, error: 'The last agreed copy is missing from the workbook.' };
    k.live = new Linked(e.store, l); const memo = this.files.get(`waiting:${path}`) || {}, now = texts[path] ?? k.saved; try { k.sheet = await this.host.readSheet(e, l); } catch (x) { k.error = x.message; k.live.restore(now, memo); return k; }
    const by = raw && await stampOf(t) === 'good' ? { id: '', name: stampBy(t) || ELSEWHERE.name } : ELSEWHERE; await this.#arrive(B, k, now, texts[path] != null ? this.me() : by, memo, 'closed'); return k;
  }
  /* Takes in whatever changed while SheetMD wasn't looking, on either side. */
  async #arrive(B, k, text, by, who, when) {
    if (this.waits && by.id !== this.me().id && !P.project(B.e.store).direct) who = k.live.claim(text, by, who);
    const kept = new Map(B.e.store.files), go = who => k.live.arrive(text, { who, by: { text: { id: by.id, name: by.name }, sheet: { id: IN_EXCEL.id, name: IN_EXCEL.name } }, session: this.session(), sheet: k.sheet }); let r = await go(who);
    try { await this.#apply(k, r, by); } catch (x) { B.e.store.files = kept; if (!r.add.length) { k.error = x.message; k.live.restore(text, who); return; } r = await go({ ...who, ...Object.fromEntries(r.add.map(a => [`new\n${a[k.sheet.key]}`, { by, at: Date.now(), stuck: `This row can’t be added from here. ${x.message}` }])) }); await this.#apply(k, r, by); }
    k.torn = !!k.live.torn; for (const t of r.saved) if (t) this.#news(B, k, t, when);
  }
  #news(B, k, t, when) { if (B.news.some(n => n.t.id === t.id) || !this.#tell(k, t).length) return; B.news.push({ k, t, when }); }
  #tell(k, t) { const f = k.live.model.look.formulas; return t.changes.filter(c => c.row && !(c.col && f[c.col])); }
  /* Anything recorded since this file was last on screen is news to whoever opens it. */
  #since(B, path) { const seen = this.disk.get(`seen:${path}`); if (seen) for (const k of B.links) if (k.live && (path === B.path || path === k.path)) for (const t of H.load(B.e.store, k.l.id)) if (!t.broken && t.at > seen && (path === B.path ? t.from !== 'sheet' : t.from === 'sheet')) this.#news(B, k, t, 'closed'); }
  #remember(B) { const t = B.e.store.list('history/').length ? H.load(B.e.store).findLast(x => !x.broken)?.at : null; if (!t) return; for (const p of [B.shown && B.path, this.doc?.link && this.doc.path]) if (p && this.disk.get(`seen:${p}`) !== t) this.disk.set(`seen:${p}`, t); }
  seenNews() { if (this.book) this.book.news = []; this.show(); }

  async openText(path) {
    await this.settle(); return this.run(async () => {
      const on = this.sw().text; if (on) { let k = this.book?.links.find(x => x.path === path); if (!k) { const b = (await this.survey()).md.get(path); if (b && this.disk.has(b)) { if (this.book && this.book.path !== b) { if (this.files.dirty) throw Error('Save or undo your changes first.'); if (this.book.shown) (await this.getGrid()).close(); this.#end(); } if (!this.book) await this.#start(b); k = this.book.links.find(x => x.path === path); } }
        if (k?.live && !k.missing) { this.doc = { path, link: k }; this.#since(k.B, path); this.text.open(k.live.text); this.#remember(k.B); this.show(); return this.doc; } }
      const b = await this.disk.read(path); if (!b) throw Error(`${base(path)} can’t be found.`); if (this.doc?.link && !this.book?.shown) this.#end(); const t = dec.decode(b); this.doc = { path, link: null, eol: /\r\n/.test(t) ? '\r\n' : '\n', bom: t.startsWith('\ufeff'), saved: clean(t) }; this.text.open(this.doc.saved); this.show(); return this.doc;
    });
  }
  /* Closing one editor. The other carries on, and so does the engine if that editor has SheetMD on. */
  async closeText() { await this.settle(); return this.run(() => { this.doc = null; this.text.open(''); if (this.book && !this.book.shown) this.#end(); this.show(); }); }
  async closeBook() { await this.settle(); return this.run(async () => { (await this.getGrid()).close(); this.plain = null; if (this.book) { this.book.shown = false; if (!this.doc?.link) this.#end(); } this.show(); }); }
  /* Both editors let go of everything, saved or not. */
  async closeAll() { clearTimeout(this.later); for (const k of ['text', 'sheet']) { clearTimeout(this.timers[k]); this.timers[k] = 0; } await this.chain; return this.run(async () => { this.grid?.close(); this.plain = this.doc = null; this.#end(); this.files.clear(); this.text.open(''); this.show(); }); }
  /* The workbook on screen, when the engine is running on it. */
  get shown() { return this.book?.shown ? this.book : null; }
  link(sheet) { return this.book?.shown ? this.book.links.find(k => k.l.sheet === sheet) || null : null; }

  /* ---------- Where things are ---------- */
  cellOf(k, id, col) { const s = k.sheet, i = s?.rows.findIndex(r => r[s.key] === id), c = s?.columns.indexOf(col ?? s.key); return !s?.box || i < 0 || c < 0 ? null : { sheet: k.l.sheet, r: s.box.r + 1 + i, c: s.box.c + c }; }
  atCell(sheet, r, c) { const k = this.link(sheet), s = k?.sheet; if (!s?.box || r <= s.box.r || r > s.box.r + s.rows.length || c < s.box.c || c > s.box.c2) return null; const id = s.rows[r - s.box.r - 1][s.key]; return id ? { k, id, col: s.columns[c - s.box.c] } : null; }
  places(k) { if (k.torn) return null; if (k.at?.text === k.live.text) return k.at.p; try { k.at = { text: k.live.text, p: places(k.live.text) }; return k.at.p; } catch { return null; } }
  atText(pos) { const k = this.doc?.link, p = k && this.places(k); if (!p) return null; const r = p.rows.find(x => pos >= x.row[0] && pos <= x.row[1]); if (!r) return null; const v = Object.entries(r.values).filter(([, a]) => pos >= a[0] && pos <= a[1]).sort((a, b) => (a[1][1] - a[1][0]) - (b[1][1] - b[1][0]))[0]; return { k, id: r.id, col: v?.[0] || null }; }
  last(k, id, col) { return H.lastChange(H.load(k.B.e.store, k.l.id), id, col); }

  /* Draws whatever is waiting or has just arrived, on both sides. */
  show() {
    const D = this.doc, k = D?.link, g = this.grid, B = this.book; if (B) { const have = new Set(B.links.flatMap(x => x.live ? H.load(B.e.store, x.l.id).map(t => t.id) : [])); B.news = B.news.filter(n => have.has(n.t.id)); }
    if (k) {
      /* The app may show it another way: only before or after, or as it was handed in, in which case it's another text. */
      const view = this.on.view?.(k) || {}; if (view.doc != null) { if (this.text.text !== view.doc) this.text.set(view.doc); this.previewing = true; } else if (this.previewing) { this.previewing = false; this.text.set(k.live.text); }
      const list = view.list || k.live.list(), p = view.doc != null ? places(view.doc) : this.places(k), row = id => p?.rows.find(r => r.id === id), m = k.live.model, fresh = view.doc != null ? [] : this.fresh(k), rowish = m.look.layout;
      this.text.marks({ waiting: list.map(s => { const r = row(s.id); return { ...s, by: this.on.person(s.by), at: r?.values[s.col] || null, row: r?.row || null, all: r?.values }; }), fresh: fresh.map(c => ({ ...c, at: c.col ? row(c.row)?.values[c.col] : null, row: row(c.row)?.row || null, id: c.row, all: c.kind === 'new' ? row(c.row)?.values : null })).filter(c => c.row), canDecide: !this.suggesting && view.doc == null, version: view.version || 'both', preview: view.doc != null, notes: view.notes?.(p, view.doc ?? k.live.text) || [],
        fields: p ? p.rows.flatMap(r => Object.entries(m.look.lists).filter(([c]) => r.values[c]).map(([c, l]) => ({ at: r.values[c], list: l }))) : [], fixed: p && rowish ? p.rows.flatMap(r => [[m.key, 'id'], ...Object.keys(m.look.formulas).map(c => [c, 'formula'])].filter(([c]) => r.values[c]).map(([col, why]) => ({ at: r.values[col], why, col, id: r.id }))) : [], joins: rowish && p ? this.#joins(m, p) : [], blanks: rowish && p ? p.rows.flatMap(r => Object.entries(r.values).filter(([c, a]) => a[0] === a[1] && c !== m.key).map(([c, a]) => ({ at: a[0], id: r.id, col: c }))) : [],
        grid: { linked: true, fixed: c => c === m.key ? 'id' : m.look.formulas[c] ? 'formula' : null, lists: m.look.lists } });
      this.text.problems((view.doc != null ? [] : k.live.problems).map(q => ({ ...q, at: q.id ? row(q.id)?.values[q.col] || (q.code === 'row-missing' ? null : row(q.id)?.row && [row(q.id).row[0], Math.min(row(q.id).row[1], row(q.id).row[0] + 60)]) : null, fix: this.fixes(k, q) })));
    } else { this.text.marks({ grid: { linked: false } }); this.text.problems([]); }
    if (g?.open) g.mark(!B?.shown ? [] : B.links.flatMap(x => { if (!x.live || !x.sheet) return []; const at = (id, col, more) => { const q = this.cellOf(x, id, col); return q ? { ...q, ...more } : null; }, cols = x.sheet.columns;
      return [...this.fresh(x).flatMap(c => c.kind === 'gone' ? [] : (c.kind === 'new' ? cols : [c.col]).map(col => at(c.row, col, { colour: '#107c41' }))), ...this.twins(x).flatMap(t => cols.flatMap(col => [at(t.copy, col, { colour: '#c77700' }), t.cols.includes(col) ? at(t.id, col, { colour: '#c77700' }) : null])), ...x.live.list().filter(s => s.k === 'cell').map(s => at(s.id, s.col, { colour: s.clash ? '#b42318' : this.on.person(s.by).colour }))].filter(Boolean); })); this.on.change();
  }
  /* The latest arrival for each cell or row. */
  fresh(k) { const o = new Map(); for (const n of k.B.news) if (n.k === k) for (const c of this.#tell(k, n.t)) { const key = c.col ? `${c.row}\n${c.col}` : c.row; o.set(key, { ...c, from: o.get(key)?.from ?? c.from, t: n.t }); } return [...o.values()]; }
  /* In the record layout a merged cell shows its value once, in the first row it covers. */
  #joins(m, p) { return m.merges.flatMap(g => { const o = [], top = m.rows[g.r]?.[m.key]; for (let r = g.r; r < g.r + g.h; r++) for (let c = g.c; c < g.c + g.w; c++) { if (r === g.r && c === g.c) continue; const q = p.rows[r], a = q?.values[m.columns[c]]; if (a) o.push({ at: a[1], id: q.id, col: m.columns[c], top, from: m.columns[g.c] }); } return o; }); }
  fixes(k, q) {
    const can = !this.suggesting, back = { name: 'Put it back', run: () => this.putBack(k, q.id, q.code === 'row-missing' ? undefined : q.col) };
    if (q.code === 'row-missing') return [back, ...(can ? [{ name: 'Delete it from the sheet too', run: () => this.deleteRows(k, [q.id]) }] : [])];
    if (q.code === 'deleted-in-sheet') return can ? [{ name: 'Put the row back in the sheet', run: () => this.backInSheet(k, q.id) }, { name: 'Delete it from the text too', run: () => this.putBack(k, q.id, null, true) }] : []; if (q.code === 'both-new') return can ? [{ name: 'Keep both, with a new ID', run: () => this.newIdFor(k, q.id) }, { name: 'Keep the sheet’s', run: () => this.sheetWins(k, q.id) }] : [];
    if (q.id && q.col && q.code !== 'id-twice') return [back]; if (/settings|template|look|column|formula|anchor|style/.test(q.code || '') || q.file) return [{ name: 'Go back to the last agreed text', run: () => this.goBack(k) }]; return [];
  }

  /* ---------- Typing in the text ---------- */
  typed() { if (!this.doc) return; if (this.doc.link) this.soon('text', 550); else { this.on.change(); this.#state(); } }
  async #text() {
    const D = this.doc, k = D?.link; if (!k) return; const t = this.text.text; if (t === k.live.text) return this.show(); this.#mine(); if (!k.sheet) { k.live.text = t; await this.host.saveText(k.B.e, k.l, t, this.me().name); this.#step(); return this.show(); }
    const by = this.me(), kept = new Map(k.B.e.store.files); let r = await k.live.typed(t, { by: { id: by.id, name: by.name }, session: this.session(), sheet: k.sheet, suggest: this.suggesting }); k.torn = !!k.live.torn;
    try { await this.#apply(k, r, by); } catch (x) { k.B.e.store.files = kept; r = await k.live.arrive(t, { who: { ...k.live.memo(), ...Object.fromEntries(r.add.map(a => [`new\n${a[k.sheet.key]}`, { by, at: Date.now(), stuck: `This row can’t be added from here. ${x.message}` }])) }, by: { text: by, sheet: IN_EXCEL }, session: this.session(), sheet: k.sheet }); if (!r.add?.length && !r.writes?.length) this.on.fail(x); }
    if (this.text.text !== t) this.typed(); else if (k.live.text !== t) this.text.set(k.live.text); await this.#keep(k); this.#step(); this.show();
  }

  /* ---------- Typing in the sheet ---------- */
  moved(kind) {
    if (this.plain) { if (kind === 'edit') { this.plain.dirty = true; this.on.change(); this.#state(); } return; }
    const B = this.book; if (!B?.shown) return; if (kind === 'edit') { B.touched = B.dirty = true; this.#mine(); } else if (B.touched && !this.suggesting) B.dirty = true; if (B.dirty) this.soon('sheet', 280);   // formulas can finish after an edit was read, so their results are read too
  }
  async #sheet() {
    const B = this.book, g = this.grid; if (!B?.shown || !B.dirty) return; B.dirty = false; if (this.suggesting) return this.#suggest(B, g);
    this.#fill(B, g); const snap = g.snapshot(), upTo = new Map(B.links.map(k => [k, (g.moves[g.idOf(k.l.sheet)] || []).length])), bytes = await saveBook(B.opened, structuredClone(snap), g.moves, g.ruled), e = B.e, how = B.how, note = B.note; B.how = 'sheet'; B.note = undefined; e.bytes = bytes; e.book = await Book.open(bytes); e.moved = true; B.good = structuredClone(snap); const by = this.me();
    for (const k of B.links) { if (!k.live) continue; try { k.sheet = await this.host.readSheet(e, k.l); k.moves = upTo.get(k); k.error = null; } catch (x) { k.error = x.message; k.sheet = null; continue; } const r = await k.live.moved(k.sheet, { by: { id: by.id, name: by.name }, session: this.session(), how, note }); await this.#toGrid(k, r); if (this.doc?.link === k && !this.timers.text && this.text.text !== k.live.text) this.text.set(k.live.text); }
    await this.#keep(); this.#step(); this.show();
  }
  /* Somebody who may only suggest typed in a cell. The change goes to the list, and the cell goes back. */
  async #suggest(B, g) {
    const snap = g.snapshot(), was = B.good, by = this.me(), bytes = await saveBook(B.opened, structuredClone(snap), g.moves, g.ruled), book = await Book.open(bytes); let n = 0; const no = [];
    for (const k of B.links) { if (!k.live || !k.sheet) continue; const s = await book.sheet(k.l.sheet).catch(() => null); if (!s) continue; s.key = k.sheet.key; const ids = [...s.rows.map(x => x[s.key]).filter(Boolean), ...k.live.waiting.filter(p => p.k === 'new').map(p => p.id)]; for (const x of s.rows) if (!x[s.key] && Object.values(x).some(Boolean)) { x[s.key] = nextId(ids); ids.push(x[s.key]); Object.assign(x, recalc(s.look, x)); } const r = k.live.suggestFrom(s, { by: { id: by.id, name: by.name } }); n += r.added || 0; no.push(...r.refused); }
    if (JSON.stringify(was.sheetOrder) !== JSON.stringify(snap.sheetOrder) || JSON.stringify(g.moves) !== JSON.stringify(B.moves || {})) await this.#reload(B, g); else this.#paste(g, was, snap);
    if (this.doc?.link && this.text.text !== this.doc.link.live.text) this.text.set(this.doc.link.live.text); await this.#keep(); this.#step(); this.show(); this.on.suggested(n, no);
  }
  async #reload(B, g) { const at = g.where(); B.opened = await openBook(B.e.bytes); B.opened.areas = this.#areas(B); g.load(B.opened.snapshot, B.opened.tables, g.active()); if (at) setTimeout(() => { try { g.select(at.sheet, at.r, at.c); } catch { /* that cell has gone */ } }, 80); for (const k of B.links) this.#seen(k); B.good = structuredClone(B.opened.snapshot); }
  /* Makes the cells on screen say what they said in another snapshot. Only the ones that differ are touched. */
  #paste(g, want, have) { for (const id of want.sheetOrder) { const a = want.sheets[id].cellData || {}, b = have.sheets[id].cellData || {}, put = []; for (const r of new Set([...Object.keys(a), ...Object.keys(b)])) for (const c of new Set([...Object.keys(a[r] || {}), ...Object.keys(b[r] || {})])) { const x = a[r]?.[c], y = b[r]?.[c]; if ((x?.v ?? '') !== (y?.v ?? '') || (x?.f ?? '') !== (y?.f ?? '') || !!x?.p !== !!y?.p || x?.p && JSON.stringify(x.p.body) !== JSON.stringify(y.p?.body)) put.push({ r: +r, c: +c, cell: x ? { v: x.v ?? null, f: x.f ?? null, si: null, p: x.p ?? null, t: x.t ?? null } : { v: null, f: null, si: null, p: null } }); } if (put.length) g.put(want.sheets[id].name, put); } }
  /* A new row typed under a linked table gets the next ID, and the formulas from the row above. One put in between other rows gets them straight away: a list that isn't an Excel table ends at the first blank row, so everything under it would drop out. */
  #fill(B, g) {
    for (const k of B.links) { const name = k.l.sheet, mv = this.#moves(k); if (!k.sheet?.box || !k.sheet.rows.length || mv.some(x => x.axis === 'c')) continue; const s = { ...k.sheet, box: shift(k.sheet.box, mv) || k.sheet.box }, m = s.look.formulas, kc = s.box.c + s.columns.indexOf(s.key), has = (r, c) => { const q = g.cell(name, r, c); return !!q && ((q.v ?? '') !== '' || q.p || q.f); }, ids = []; const top = s.box.r + 1, end = s.box.r + s.rows.length + (mv.length ? 60 : 0);
      const put1 = mv.some(x => x.kind === 'insert'), full = r => s.columns.some((_, i) => has(r, s.box.c + i)), between = r => put1 && r <= s.box.r2 && !full(r), last = [...Array(end - top + 40)].map((_, i) => top + i).filter(r => full(r) || between(r)); let run = top; const rows = []; for (const r of last) { if (r > run + 1) break; rows.push(r); run = r; } for (const r of rows) { const q = g.cell(name, r, kc); if (q?.v) ids.push(String(q.v)); }
      let grew = false; for (const r of rows) { if (has(r, kc)) continue; const typed = s.columns.some((c, i) => !m[c] && has(r, s.box.c + i)); if (!typed && !between(r)) continue; const put = [{ r, c: kc, cell: this.#cell(nextId(ids), g.style(name, r, kc), g.cell(name, r - 1, kc)) }]; ids.push(String(put[0].cell.v)); s.columns.forEach((c, i) => { const above = g.cell(name, r - 1, s.box.c + i); if (m[c] && above?.f && !has(r, s.box.c + i)) put.push({ r, c: s.box.c + i, cell: { f: '=' + slide(above.f.replace(/^=/, ''), 1, 0) } }); }); this.#dress(g, name, r, s, put); g.put(name, put); grew = true; }
      const bottom = rows.at(-1); if (grew && bottom > s.box.r + s.rows.length) g.lists(name, s.box.r + s.rows.length, bottom); }
  }
  #moves(k) { return (this.grid?.moves[this.grid.idOf(k.l.sheet)] || []).slice(k.moves || 0); }
  #seen(k) { k.moves = (this.grid?.moves[this.grid.idOf(k.l.sheet)] || []).length; }
  /* A new row looks like the one above it. */
  #dress(g, name, r, s, put) { s.columns.forEach((_, i) => { const c = s.box.c + i, up = g.cell(name, r - 1, c); if (!up?.s || r - 1 <= s.box.r || g.cell(name, r, c)?.s) return; const x = put.find(q => q.c === c); if (x) x.cell.s = up.s; else put.push({ r, c, cell: { s: up.s } }); }); }
  #cell(md, style, was) {
    const p = plain(md), runs = inline(md), clear = { f: null, si: null, p: null }; if (md === '') return { ...clear, v: null, t: null }; const f = style?.n?.pattern;
    if (runs.some(r => r.b || r.i || r.s || r.u)) return { f: null, si: null, v: p, t: 1, p: docOf(runs.map(r => ({ v: r.v, st: { bl: +!!r.b, it: +!!r.i, ...(r.u ? { ul: { s: 1 } } : {}), ...(r.s ? { st: { s: 1 } } : {}) } }))) };
    if (isDateFormat(f) && dateSerial(p) != null) return { ...clear, v: dateSerial(p), t: 2 }; if (/^(TRUE|FALSE)$/.test(p) && (!was || was.t === 3)) return { ...clear, v: p === 'TRUE' ? 1 : 0, t: 3 }; if (isNumber(p) && f !== '@' && !(was?.t === 1 && isNumber(String(was.v ?? '')))) return { ...clear, v: +p, t: 2 }; return { ...clear, v: p, t: 1 };
  }
  /* Values the engine wants in the workbook. On screen they go into the cells. Otherwise they go straight into the file. */
  async #apply(k, r, by) {
    if (!r || !(r.writes?.length || r.add?.length || r.del?.length)) return; const B = k.B; if (B.shown) return this.#toGrid(k, r);
    await this.host.apply(B.e, k.l, k.sheet, r); k.sheet = await this.host.readSheet(B.e, k.l); await k.live.moved(k.sheet, { by: { id: by.id, name: by.name }, session: this.session() });
  }
  async #toGrid(k, r) {
    const g = this.grid; if (!g || !r || !(r.writes?.length || r.add?.length)) return; const s = k.sheet, name = k.l.sheet, put = []; for (const w of r.writes || []) { const at = this.cellOf(k, w.id, w.col); if (at) put.push({ r: at.r, c: at.c, cell: this.#cell(w.to, g.style(name, at.r, at.c), g.cell(name, at.r, at.c)) }); } g.put(name, put);
    for (const a of r.add || []) await this.#addRow(k, a, r.after?.[a[s.key]]); this.book.touched = this.book.dirty = true; this.book.how = 'sheet'; this.soon('sheet', 60);
  }
  async #addRow(k, a, after) {
    const g = this.grid, s = k.sheet, name = k.l.sheet, i = after === '' ? -1 : s.rows.findIndex(x => x[s.key] === after), n = s.rows.length, at = i < 0 && after !== '' ? n - 1 : i, r = s.box.r + 1 + at + 1, busy = at < n - 1 || s.table?.totals || s.columns.some((_, j) => { const q = g.cell(name, r, s.box.c + j); return q && ((q.v ?? '') !== '' || q.f); }); if (busy) await g.insertRow(name, r - 1);
    const put = [], from = at >= 0 ? r - 1 : r + 1; s.columns.forEach((c, j) => { const C = s.box.c + j, up = g.cell(name, from, C), f = s.look.formulas[c] && up?.f; const cell = f ? { f: '=' + slide(up.f.replace(/^=/, ''), r - from, 0) } : this.#cell(a[c] ?? '', g.style(name, from, C), up); if (up?.s) cell.s = up.s; put.push({ r, c: C, cell }); }); g.put(name, put); if (at === n - 1) g.lists(name, s.box.r + n, r);
    s.rows.splice(at + 1, 0, { ...a }); s.box = { ...s.box, r2: s.box.r2 + 1 }; this.#seen(k);
  }
  /* A change to rows made by a button: values, whole new rows, or rows taken out. */
  async #rows(k, { writes = [], add = [], after = {}, del = [] }, how = 'sheet') {
    const B = k.B, by = this.me(); if (!B.shown) { await this.host.apply(B.e, k.l, k.sheet, { writes, add, after, del }); k.sheet = await this.host.readSheet(B.e, k.l); await k.live.moved(k.sheet, { by: { id: by.id, name: by.name }, session: this.session(), how }); this.#fresh(k); await this.#keep(); this.#step(); return this.show(); }
    const g = this.grid, s = k.sheet; if (writes.length) await this.#toGrid(k, { writes }); for (const id of [...del].sort((a, b) => s.rows.findIndex(r => r[s.key] === b) - s.rows.findIndex(r => r[s.key] === a))) { const at = this.cellOf(k, id); if (!at) continue; await g.deleteRow(k.l.sheet, at.r); s.rows = s.rows.filter(r => r[s.key] !== id); s.box = { ...s.box, r2: s.box.r2 - 1 }; this.#seen(k); }
    for (const a of add) await this.#addRow(k, a, after[a[s.key]]); B.touched = B.dirty = true; B.how = how; clearTimeout(this.timers.sheet); this.timers.sheet = 0; await this.#sheet();
  }

  /* ---------- Decisions ---------- */
  #act(k, fn) { return this.run(async () => { if (this.suggesting) return this.on.fail(Error('That needs somebody who can edit. Switch profile first.')); this.#mine(); await fn(); this.#fresh(k); await this.#keep(k); this.#step(); this.show(); }); }
  decide(k, what, keys) { return this.#act(k, async () => { const by = this.me(); if (what === 'reject') k.live.reject(keys); else { const r = await k.live.accept(keys, { by: { id: by.id, name: by.name }, session: this.session(), sheet: k.sheet }); if (r.error) throw Error(r.error); await this.#apply(k, r, by); } }); }
  putBack(k, id, col, sync) { return this.run(async () => { this.#mine(); k.live.putBack(id, col ?? undefined); if (col === null) k.live.text = editRow(k.live.text, id, r => { const a = k.live.model.rows.find(x => x[k.live.model.key] === id); if (a) Object.assign(r, a); }); if (sync && k.sheet) await k.live.moved(k.sheet, { by: this.me(), session: this.session() }); this.#fresh(k); await this.#keep(k); this.#step(); this.show(); }); }
  goBack(k) { return this.run(async () => { this.#mine(); k.live.restore(k.live.agreed, {}); this.#fresh(k); await this.#keep(k); this.#step(); this.show(); }); }
  #fresh(k) { k.torn = !!k.live.torn; if (this.doc?.link === k) this.text.set(k.live.text); }
  deleteRows(k, ids) { return this.#act(k, () => this.#rows(k, { del: ids })); }
  /* The other version of a row goes in underneath the original, as a row of its own, so the two can be compared where they'll be used. */
  split(k, key) {
    return this.#act(k, async () => { const all = k.live.list(), s = all.find(x => x.key === key); if (!s) return; const m = k.live.model, row = k.sheet.rows.find(r => r[k.sheet.key] === s.id); if (!row) throw Error(`${s.id} isn’t in the sheet any more.`); const mine = all.filter(x => x.k === 'cell' && x.id === s.id && x.clash && !x.fault), ids = k.sheet.rows.map(r => r[k.sheet.key]); let n = 0, copy; do copy = `${s.id}${String.fromCharCode(98 + n++)}`; while (ids.includes(copy));
      const i = k.sheet.rows.indexOf(row), full = Object.fromEntries(k.sheet.columns.map(c => { const g = k.sheet.merges.find(g => k.sheet.columns[g.c] === c && i > g.r && i < g.r + g.h); return [c, g ? k.sheet.rows[g.r][c] : row[c] ?? '']; })); for (const x of mine) full[x.col] = x.to; full[k.sheet.key] = copy; Object.assign(full, recalc(k.sheet.look, full)); void m; k.live.reject(mine.map(x => x.key));
      await this.#rows(k, { add: [full], after: { [copy]: s.id } }); this.disk.set(`twins:${k.path}`, [...this.twins(k), { id: s.id, copy, cols: mine.map(x => x.col), by: s.by, at: s.at }]); });
  }
  twins(k) { return (this.disk.get(`twins:${k.path}`) || []).filter(t => k.sheet && [t.id, t.copy].every(id => k.sheet.rows.some(r => r[k.sheet.key] === id))); }
  /* keep: 'first' takes the copy out, 'second' moves its values into the original, 'both' leaves two ordinary rows. */
  join(k, t, keep) { return this.#act(k, async () => { const s = k.sheet, c = s.rows.find(r => r[s.key] === t.copy); if (keep === 'second') await this.#rows(k, { writes: t.cols.map(col => ({ id: t.id, col, to: c[col] ?? '' })), del: [t.copy] }); else if (keep === 'first') await this.#rows(k, { del: [t.copy] }); this.disk.set(`twins:${k.path}`, (this.disk.get(`twins:${k.path}`) || []).filter(x => x.copy !== t.copy)); }); }
  backInSheet(k, id) { return this.#act(k, async () => { const r = parse(k.live.text).model.rows.find(x => x[k.sheet.key] === id), a = P.accepted(k.B.e.store, k.l).rows, i = a.findIndex(x => x[k.sheet.key] === id); await this.#rows(k, { add: [{ ...a[i], ...r }], after: { [id]: a.slice(0, i).reverse().find(x => k.sheet.rows.some(q => q[k.sheet.key] === x[k.sheet.key]))?.[k.sheet.key] ?? '' } }); }); }
  newIdFor(k, id) { return this.#act(k, async () => { const m = parse(k.live.text).model, ids = [...new Set([...k.sheet.rows.map(r => r[k.sheet.key]), ...m.rows.map(r => r[m.key])])], next = nextId(ids), t = editRow(k.live.text, id, r => { r[m.key] = next; }), r = await k.live.typed(t, { by: this.me(), session: this.session(), sheet: k.sheet }); await this.#apply(k, r, this.me()); }); }
  sheetWins(k, id) { return this.#act(k, async () => { const s = k.sheet.rows.find(r => r[k.sheet.key] === id), t = editRow(k.live.text, id, (r, m) => { for (const c of m.columns) r[c] = s[c] ?? ''; }); await this.#apply(k, await k.live.typed(t, { by: this.me(), session: this.session(), sheet: k.sheet }), this.me()); }); }
  /* Takes back one change from the history, or a run of them, where nothing newer has touched the same place. */
  undoChange(k, txns) {
    return this.#act(k, async () => { const s = k.sheet, m = s.look.formulas; let rows = s.rows.map(r => ({ ...r })), stuck = 0, n = 0; for (const t of [...txns].reverse()) { const u = H.undo(rows, s.key, { ...t, changes: t.changes.filter(c => !(c.col && m[c.col])).map(c => c.values ? { ...c, values: Object.fromEntries(Object.entries(c.values).filter(([x]) => !m[x])) } : c) }); rows = u.rows; n += u.changes.length; stuck += u.blocked.length; }
      if (!n) throw Error('Something newer changed the same place, so this can’t be undone on its own. Undo the newer change first.'); const writes = []; for (const r of rows) { const o = s.rows.find(x => x[s.key] === r[s.key]); if (o) for (const c of s.columns) if (!m[c] && !same(o[c] ?? '', r[c] ?? '')) writes.push({ id: r[s.key], col: c, to: r[c] ?? '' }); }
      const del = s.rows.map(o => o[s.key]).filter(id => id && !rows.some(r => r[s.key] === id)), add = rows.filter(r => r[s.key] && !s.rows.some(o => o[s.key] === r[s.key])), after = Object.fromEntries(add.map(r => [r[s.key], rows[rows.indexOf(r) - 1]?.[s.key] ?? ''])); await this.#rows(k, { writes, add, after, del }, 'undo'); if (stuck) this.on.note('Part of it was changed again later, so that part was left as it is.'); });
  }

  /* ---------- Undo and redo, for both files at once ---------- */
  #mine() { this.pushNext = true; }
  #tracks(B) { return [B.path, ...B.links.map(k => k.path)]; }
  /* Remembers how both files stand. A follow-up, such as a formula finishing, belongs to the edit before it. */
  #step(first) { const B = this.book; if (!B) return; const f = {}, m = {}; for (const p of this.#tracks(B)) f[p] = this.files.peek(p); for (const k of B.links) m[`waiting:${k.path}`] = this.files.get(`waiting:${k.path}`); const s = { f, m, moves: JSON.stringify(B.shown ? this.grid?.moves || {} : {}), opened: B.shown ? B.opened : null }, o = this.steps[this.at], eq = o && Object.keys({ ...o.f, ...f }).every(p => (o.f[p] ?? null) === (f[p] ?? null)) && JSON.stringify(o.m) === JSON.stringify(m); if (eq) { o.moves = s.moves; o.opened = s.opened; this.pushNext = false; return; } if (this.pushNext || first) { this.steps.length = this.at + 1; this.steps.push(s); if (this.steps.length > 100) this.steps.shift(); this.at = this.steps.length - 1; } else this.steps[this.at] = s; this.pushNext = false; this.on.state(); }
  can(d) { return !!this.book && !!this.steps[this.at + d]; }
  async step(d) {
    await this.settle(); return this.run(async () => { const S = this.steps[this.at + d], B = this.book; if (!S || !B) return false; const from = this.steps[this.at]; this.at += d; for (const [p, b] of Object.entries(S.f)) this.files.put(p, b); for (const p of Object.keys(from.f)) if (!(p in S.f)) this.files.put(p, this.disk.f.get(p) ?? null); for (const [k, v] of Object.entries(S.m)) this.files.set(k, v);
      const old = B.e.bytes; this.host.all = await this.files.list(); B.e = await this.host.open(B.path, true); this.#rechain(B.e.store); await this.#own(B, S);
      for (const k of B.links) { k.live = new Linked(B.e.store, k.l); const raw = this.files.peek(k.path); k.missing = !raw; k.live.restore(raw ? undress(dec.decode(raw)) : null, this.files.get(`waiting:${k.path}`) || {}); k.torn = !!k.live.torn; k.at = null; try { k.sheet = await this.host.readSheet(B.e, k.l); k.error = null; } catch (x) { k.error = x.message; k.sheet = null; } if (this.doc?.link === k) this.text.set(k.live.text); }
      if (B.shown) { const g = this.grid; B.touched = B.dirty = false; const same1 = S.moves === JSON.stringify(g.moves) && S.opened === B.opened, a = same1 && (await openBook(old)).snapshot, b = same1 && (await openBook(B.e.bytes)).snapshot; if (same1 && shape(a) === shape(b)) { this.#paste(g, b, a); B.good = structuredClone(g.snapshot()); } else { await this.#reload(B, g); S.moves = '{}'; S.opened = B.opened; } }
      this.#remember(B); this.show(); this.#state(); return true; });
  }
  /* Each change carries a fingerprint of the one before it, so after going back the next one has to follow what's really there. */
  #rechain(store) { for (const s of this.sessions.values()) { const l = (store.read(`history/${s.id}.jsonl`) || '').trimEnd().split('\n').at(-1); try { s.last = l ? JSON.parse(l).hash : ''; } catch { s.last = ''; } } }
  #lines(store) { return Object.fromEntries(store.list('history/').map(p => [p, store.read(p)])); }
  /* Undoing something that has already been saved is a change of its own, so the history says so. It never loses a line. */
  async #own(B, S) {
    const s = B.e.store, lost = []; for (const [p, t] of Object.entries(B.saved)) { const have = new Set((s.read(p) || '').split('\n')), miss = t.split('\n').filter(l => l && !have.has(l)); if (miss.length) { lost.push(...miss.map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean)); s.write(p, t); } } if (!lost.length) return;
    const flip = c => c.kind === 'new' ? { ...c, kind: 'gone' } : c.kind === 'gone' ? { ...c, kind: 'new' } : { ...c, from: c.to, to: c.from }, by = this.me(); for (const l of new Set(lost.map(t => t.link))) await H.record(s, this.session(by), { from: 'undo', link: l, changes: lost.filter(t => t.link === l).sort((a, b) => a.at < b.at ? 1 : -1).flatMap(t => [...t.changes].reverse().map(flip)) });
    B.e.moved = true; await this.host.commit(B.e); for (const p of Object.keys(S.f)) S.f[p] = this.files.peek(p);
  }

  /* ---------- Saving ---------- */
  /* Puts the session's work into the drafts of both files. */
  async #keep(only) {
    const B = this.book; if (!B) return; this.working = true; this.on.state(); try {
      for (const k of B.links) { if (!k.live || k.missing || only && k !== only) continue; const was = await this.files.read(k.path); if (!was || undress(dec.decode(was)) !== k.live.text) await this.host.saveText(B.e, k.l, k.live.text, this.#signer(k)); const w = k.live.memo(); if (JSON.stringify(w) !== JSON.stringify(this.files.get(`waiting:${k.path}`) || {})) this.files.set(`waiting:${k.path}`, Object.keys(w).length ? w : null); if (B.shown) this.#seen(k); }
      B.moves = structuredClone(this.grid?.moves || {}); if (B.e.moved || B.e.store.dirty.size) await this.host.commit(B.e); this.#remember(B);
    } finally { this.working = false; this.#state(); }
  }
  /* The name on the text file. While somebody's suggestions are still in it, it's theirs, so they aren't taken for the work of whoever saved last. */
  #signer(k) { const w = this.waits ? [...new Set(k.live.waiting.map(p => p.by.name))] : []; return w.length === 1 ? w[0] : this.me().name; }
  /* Writes the files. which: 'sheet' or 'text' saves what that editor shows. A linked pair is always saved together. */
  async save(which) {
    await this.settle(); clearTimeout(this.later); return this.run(async () => { const D = this.doc, out = []; let from = null; this.working = true; this.on.state(); try {
      if (this.plain?.dirty && which !== 'text') { const p = this.plain, bytes = await this.#plainBytes(); await this.disk.write(p.path, bytes); p.bytes = this.notes.bytes = bytes; p.dirty = p.stale = false; p.alone = true; out.push(p.path); from = 'sheet'; await this.#told([p.path], 'sheet'); }
      if (D && !D.link && this.text.text !== D.saved && which !== 'sheet') { const t = this.text.text; await this.disk.write(D.path, enc((D.bom ? '\ufeff' : '') + (D.eol === '\r\n' ? t.replace(/\n/g, '\r\n') : t))); D.saved = t; D.stale = false; D.alone = true; out.push(D.path); from = 'text'; await this.#told([D.path], 'text'); }
      if (this.files.dirty && !(which === 'sheet' && this.plain) && !(which === 'text' && D && !D.link)) out.push(...await this.#flush());
    } finally { this.working = false; } if (out.length) this.on.saved(out.filter(p => !ours(p)), from); this.show(); this.on.state(); return out; });
  }
  async #plainBytes() { const p = this.plain, g = this.grid; return withNotes(await saveBook(p.opened, structuredClone(g.snapshot()), g.moves, g.ruled), this.notes.files); }
  async #flush() { await this.#addNotes(); const out = await this.files.flush(); if (this.notes) this.notes.bytes = this.disk.f.get(this.notes.path) ?? null; const B = this.book; if (B) { B.saved = this.#lines(B.e.store); B.stale = false; for (const k of B.links) if (k.live && !k.missing) k.saved = k.live.text; } await this.#told(out, 'engine'); return out; }

  /* ---------- Comments, saved views and the review ----------
     They're inside the workbook (see core/notes.mjs), but they aren't edits to it. Each is saved as it's made, and edits that aren't saved stay that way.
     notes.bytes is the saved workbook they were read from. */
  note(name) { return this.notes?.files[name] ?? null; }
  async #readNotes(path) { const bytes = this.disk.f.get(path) ?? null; let files = {}; try { if (bytes) files = await notesIn(bytes); } catch { /* not a workbook that can be read, and opening it says so */ } this.notes = { path, bytes, files }; }
  async setNote(name, text) {
    let bad = null; await this.run(async () => { try {
      const N = this.notes, was = N && this.disk.f.get(N.path); if (!was) throw Error('The workbook isn’t open.'); const files = { ...N.files, [name]: text }, next = await withNotes(was, files); if (next !== was) await this.disk.write(N.path, next); this.#swap(was, next); this.notes = { path: N.path, bytes: next, files }; this.#state();
    } catch (x) { bad = x; } }); if (bad) throw bad;
  }
  /* The same workbook with other notes. Undo mustn't take it for a change, or bring the old notes back. */
  #swap(was, next) { if (was === next) return; for (const s of this.steps) for (const [p, b] of Object.entries(s.f)) if (b === was) s.f[p] = next; if (this.plain?.bytes === was) this.plain.bytes = next; }
  /* Edits were worked out from a workbook whose notes may be older, so the notes of today go in as it's saved. */
  async #addNotes() {
    const N = this.notes; if (!N) return; for (const [p, b] of [...this.files.f]) if (b && (p === N.path || p === mdName(N.path))) { N.files = { ...N.files, ...this.on.notes?.() }; const next = await withNotes(b, N.files); this.files.f.set(p, next); this.#swap(b, next); }
  }
  /* Everything that isn't saved yet, so it can be kept in case the page is shut. Null if there's nothing. */
  unsavedWork() { return this.run(async () => { if (this.plain?.dirty) return { files: [[this.plain.path, await this.#plainBytes()]], waiting: {} }; return this.files.dirty ? { files: [...this.files.f].filter(x => x[1]), waiting: Object.fromEntries(this.files.m) } : null; }); }
  /* Puts it back on screen. It still isn't saved. */
  bringBack({ files, waiting }) {
    return this.run(async () => {
      const p = this.plain, B = this.book; if (p) { const b = files.find(x => x[0] === p.path)?.[1]; if (!b) return; const g = this.grid, o = await openBook(b), n = o.sheets.filter(s => !s.hidden).map(s => s.name); p.opened = o; p.dirty = true; g.load(o.snapshot, o.tables, n.includes(g.active()) ? g.active() : n[0]); }
      else if (B) { for (const [path, b] of files) this.files.put(path, b); for (const [k, v] of Object.entries(waiting)) if (Draft.own(k)) this.files.set(k, v); const saved = B.saved; await this.#again(B); this.book.saved = saved; }
      this.show(); this.#state();
    });
  }

  /* Goes back to the files as they were last saved. */
  get stale() { return [this.book, this.plain, this.doc].find(x => x?.stale)?.path || null; }
  async revert() { await this.settle(); return this.run(async () => { this.files.clear(); const B = this.book, D = this.doc; if (B) await this.#again(B); if (this.plain) await this.#showPlain(this.grid, this.plain.path, this.grid.active()); if (D && !D.link) { this.doc.stale = false; await this.#readDoc(D); } this.show(); this.on.state(); }); }

  /* ---------- When a file changes underneath an editor ---------- */
  /* Something else wrote to a file. from: 'outside', or the editor that did it. */
  changed(paths, from = 'outside') { return this.run(async () => { await this.#told(paths, from); this.show(); }); }
  async #told(paths, from) {
    const at = this.notes?.path; if (from === 'outside' && at && paths.includes(at)) {
      /* Somebody commented in another window, or a saved view changed. Nothing in the sheets did, so nothing is read again and nothing is out of date. */
      const was = this.notes.bytes, now = this.disk.f.get(at), just = was && now && await onlyNotes(was, now); await this.#readNotes(at); if (just) { this.#swap(was, now); paths = paths.filter(x => x !== at); this.on.noted?.(); }
    }
    const p = this.plain, D = this.doc, B = this.book;
    if (p && from !== 'sheet' && paths.includes(p.path)) { if (p.dirty) p.stale = true; else { const at = this.grid.where(); await this.#showPlain(this.grid, p.path, this.grid.active()); if (at) this.grid.select(at.sheet, at.r, at.c); this.plain.reread = true; } }
    if (D && !D.link && from !== 'text' && paths.includes(D.path)) { if (this.text.text !== D.saved) D.stale = true; else { await this.#readDoc(D); D.reread = true; } }
    if (!B || from === 'engine') return; if (paths.includes(B.path)) { if (B.shown && this.files.dirty) B.stale = true; else { const texts = this.files.dirty && this.doc?.link ? { [this.doc.path]: this.doc.link.live.text } : {}; this.files.clear(); await this.#again(B, texts, 'now'); } }
    for (const k of B === this.book ? B.links : []) if (paths.includes(k.path) && k.live && k.sheet) await this.#textIn(B, k);
  }
  async #readDoc(D) { const b = await this.disk.read(D.path); if (!b) return; D.saved = clean(dec.decode(b)); this.text.set(D.saved); }
  async #again(B, texts, when) { const g = this.grid, shown = B.shown, at = shown && g.where(), linked = this.doc?.link?.path; const N = await this.#start(B.path, texts); if (when) for (const n of N.news) n.when = when; if (linked) { const k = N.links.find(x => x.path === linked && x.live && !x.missing); this.doc = k ? { path: linked, link: k } : null; if (k) this.text.set(k.live.text); else this.text.open(''); } if (shown) { await this.#showBook(g, g.active()); if (at) setTimeout(() => { try { g.select(at.sheet, at.r, at.c); } catch { /* that cell has gone */ } }, 80); } }
  /* The text file was rewritten by something else while the engine was running. Edits here that aren't saved yet are kept. */
  async #textIn(B, k) {
    const raw = this.disk.f.get(k.path); if (!raw) { k.missing = true; return; } const t = dec.decode(raw), T = undress(t), memo = k.live.memo(), now = k.live.torn ? T : catchUp(T, k.saved ?? k.live.agreed, k.live.text); this.files.f.delete(k.path); k.saved = T; k.missing = false; this.#mine();
    await this.#arrive(B, k, now, await stampOf(t) === 'good' ? { id: '', name: stampBy(t) || ELSEWHERE.name } : ELSEWHERE, memo, 'now'); this.#fresh(k); await this.#keep(k); this.#step();
  }

  /* ---------- Linking ---------- */
  /* What a sheet would look like as Markdown, before anything is linked. */
  /* look: { layout, level, show, checks }, as the layout editor gives it. */
  preview(s, { look, md, excel }) { return P.link(new H.Store({}), s, { excel, md, look: { ...s.look, ...look } }).text; }
  suggest(s) { return P.suggest(s); }
  async plan(sheet) { await this.settle(); return { s: await this.book.e.book.sheet(sheet) }; }
  async addIds(sheet, { name = 'ID', prefix = 'R-' } = {}) { await this.settle(); return this.run(async () => { const B = this.book, s = await B.e.book.sheet(sheet); if (!s.box) throw Error('This sheet has no table to add an ID to.'); if (s.columns.includes(name)) throw Error(`There’s already a column called “${name}”. Choose another name.`); s.key = s.columns[0]; return this.#ids(B, sheet, s, name, idsFor(s.rows.length, prefix)); }); }
  async #ids(B, sheet, s, name, ids) { const g = this.grid, c = s.box.c; g.show(sheet); await g.insertCol(sheet, c); const up = g.cell(sheet, s.box.r, c + 1); g.put(sheet, [{ r: s.box.r, c, cell: { v: name, t: 1, ...(up?.s ? { s: up.s } : {}) } }, ...ids.map((v, i) => ({ r: s.box.r + 1 + i, c, cell: { v, t: 1 } }))]); this.#mine(); B.touched = B.dirty = true; this.soon('sheet', 40); return true; }
  /* These make or change whole files, so they're saved as they're done. */
  #whole(fn) { return this.run(async () => { const r = await fn(); await this.#flush(); return r; }); }
  /* Files that could be linked: sheets with rows in them, and text that already holds some. */
  async candidates() {
    const sv = await this.survey(), out = []; for (const p of this.disk.f.keys()) { if (ours(p)) continue; if (isBook(p) && !sv.bad.has(p)) { const b = await Book.open(this.disk.f.get(p)); for (const x of b.sheets) { if (x.hidden || sv.book.get(p)?.some(l => l.sheet === x.name)) continue; const s = await b.sheet(x.name).catch(() => null); if (s?.box && s.rows.length) out.push({ kind: 'book', path: p, sheet: x.name, rows: s.rows.length, s }); } } else if (isMd(p) && !sv.md.has(p)) { let f = null; try { f = Work.found(clean(dec.decode(this.disk.f.get(p)))); } catch { /* not rows */ } if (f) out.push({ kind: 'md', path: p, rows: f.rows.length, f }); } } return out;
  }
  async linkSheet(sheet, { look, md, key }) {
    md = sheetMd(md); await this.save(); return this.#whole(async () => { const B = this.book, e = B.e, s = await e.book.sheet(sheet), path = P.joinPath(B.path, md); if (key) s.key = key; if (!s.key) throw Error('Each row needs its own ID first.'); if (this.files.has(path)) throw Error(`There’s already a file called ${base(path)}. Choose another name.`); this.host.all = await this.files.list();
      const r = P.link(e.store, s, { excel: base(e.path), md, look }); await this.host.saveText(e, r.link, r.text, this.me().name); await this.host.commit(e); const to = mdName(e.path), from = e.path; if (to !== from) { await this.host.rename(e, to); await this.#side(from, to); } return { book: to, md: path }; });
  }
  /* A new layout for rows that are already linked. Everything has to match first, so nothing half finished gets rearranged. */
  setLayout(k, look) { return this.run(async () => { if (k.torn || k.live.problems.some(p => !k.live.waiting.some(w => w.id === p.id))) throw Error('Fix what’s blocked first, then change the layout.'); this.#mine(); const held = k.live.text, who = k.live.memo(), waits = k.live.waiting.length; const t = await P.setTemplate(k.B.e.store, k.l, look, { session: this.session() });
      /* What's waiting is written the new way too, and keeps its author. */
      if (waits) k.live.restore(relayout(held, parse(t).model.look, parse(held).model.rows), who); else k.live.restore(t); await k.live.moved(k.sheet, { by: this.me(), session: this.session() }); this.#fresh(k); await this.#keep(k); this.#step(); this.show(); return true; }); }
  async unlink(k) { await this.save(); return this.#whole(async () => { const e = k.B.e; P.unlink(e.store, k.l.id); await this.host.commit(e); const b = await this.files.read(k.path); /* It's an ordinary Markdown file again, so it goes back to an ordinary name. */ const to = /\.sheet\.md$/i.test(k.path) ? this.disk.free(`${folder(k.path)}${textStem(k.path)}.md`, x => this.files.has(x)) : k.path; if (b) { const t = undress(dec.decode(b)); if (to !== k.path) await this.files.remove(k.path); await this.files.write(to, enc(t.replace(/^---\n[\s\S]*?\n---\n+/, '').replace(/\n*^<!-- excel[ \t]*\n[\s\S]*?-->[ \t]*\n?/m, '\n').replace(/^<!-- end [^\n]*-->\n?/gm, ''))); } this.files.drop(`waiting:${k.path}`); return to; }); }
  /* Rows somebody already wrote in Markdown, under repeating headings or in a table. */
  static found(text) {
    if (/^---\n[\s\S]*?^excel:/m.test(text)) return null; const L = text.split('\n'), i = L.findIndex((l, n) => /\|/.test(l) && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(L[n + 1] || '') && /\|/.test(L[n + 2] || '')), head = infer(text);
    if (i >= 0) { let j = i + 2; while (j < L.length && /\|/.test(L[j])) j++; if (!head || head.rows.length < j - i - 2) { const m = parse(['---', 'excel: x.md.xlsx', 'sheet: x', 'id: x', '---', '', ...L.slice(i, j)].join('\n')).model, rows = m.rows, s = { columns: m.columns, rows, look: emptyLook() }; let key = guessKey(s), cols = m.columns; if (!rows.length) return null; if (!key) { key = cols.includes('ID') ? 'Row ID' : 'ID'; const pad = Math.max(2, String(rows.length).length); rows.forEach((r, n) => { r[key] = `R-${String(n + 1).padStart(pad, '0')}`; }); cols = [key, ...cols]; } return { kind: 'table', key, columns: cols, rows, intro: L.slice(0, i).join('\n').trim(), outro: L.slice(j).join('\n').trim(), look: { layout: null, show: [] } }; } }
    return head && head.rows.length > 1 && head.columns.length > 2 ? { kind: 'headings', key: head.key, columns: head.columns, rows: head.rows, intro: head.intro, outro: '', look: { layout: 'items', level: head.level, show: head.show } } : null;
  }
  /* One new workbook from text that already holds rows, with a sheet for each file. list: [{ path, f }], where f is what found() gave. */
  async makeBook(list, name) {
    await this.save(); return this.#whole(async () => { const dir = folder(list[0].path), book = `${dir}${name}.md.xlsx`, md = p => base(sheetMd(p)), tabs = tabNames(list.map(x => textStem(x.path))); if (this.files.has(book)) throw Error(`There’s already a file called ${base(book)}. Choose another name.`); for (const [i, { path }] of list.entries()) if (md(path) !== base(path) && this.files.has(dir + md(path)) || list.findIndex(x => md(x.path) === md(path)) !== i) throw Error(`${base(path)} would be called ${md(path)}, and there’s already a file with that name. Rename one of them first.`);
      try {
        await this.files.write(book, await newBook(list.map(({ f }, i) => ({ name: tabs[i], key: f.key, columns: f.columns, rows: f.rows })))); this.host.all = await this.files.list(); const e = await this.host.open(book, true), out = [];
        for (const [i, { path, f }] of list.entries()) { const s = await e.book.sheet(tabs[i]); s.key = f.key; const r = P.link(e.store, s, { excel: base(book), md: md(path), look: { ...f.look, checks: {} }, intro: f.intro || `# ${tabs[i]}` }); let t = r.text; if (f.outro) { const at = t.search(/^<!-- excel[ \t]*$/m); t = at < 0 ? `${t.trimEnd()}\n\n${f.outro}\n` : `${t.slice(0, at)}${f.outro}\n\n${t.slice(at)}`; e.store.write(`accepted/${r.link.id}.json`, JSON.stringify({ text: t, rows: s.rows }, null, 1)); } out.push([r.link, t]); }
        for (const [l, t] of out) await this.host.saveText(e, l, t, this.me().name); for (const { path } of list) if (dir + md(path) !== path) await this.files.remove(path); await this.host.commit(e); return { book, md: dir + md(list[0].path), all: list.map(x => dir + md(x.path)) };
      } catch (x) { this.files.clear(); throw x; } });
  }
  async restoreText(k) { return this.#whole(async () => { const e = k.B.e; await this.host.saveText(e, k.l, k.live.agreed, this.me().name); k.missing = false; k.live.restore(k.live.agreed, {}); this.show(); }); }

  /* ---------- Files ---------- */
  /* Which files belong together, and which of them are out of step. Reads each file again only when it changes. */
  async survey() {
    const all = await this.files.list(), out = { md: new Map(), book: new Map(), bad: new Map(), flag: new Map() }; this.seen ||= new Map(); this.states ||= new Map(); const B = this.book;
    for (const p of all.filter(p => isBook(p) && !ours(p))) {
      const at = await this.files.stamp(p); let x = p === B?.path ? { at, links: P.project(B.e.store).links.map(l => ({ id: l.id, sheet: l.sheet, md: l.md })) } : this.seen.get(p); if (x?.at !== at) { try { const b = await Book.open(await this.files.read(p)), store = new H.Store(await readKept(b.zip)); x = { at, store, book: b, links: P.project(store).links.map(l => ({ id: l.id, sheet: l.sheet, md: l.md })) }; } catch (z) { x = { at, links: [], bad: z.message }; } this.seen.set(p, x); } if (x.bad) out.bad.set(p, x.bad); out.book.set(p, x.links); for (const l of x.links) out.md.set(P.joinPath(p, l.md), p);
      for (const l of x.links) { const md = P.joinPath(p, l.md), k = B?.path === p ? B.links.find(q => q.l.id === l.id) : null; for (const [q, f] of k ? k.live ? this.#flagsOpen(p, k) : [] : !x.store ? [] : await this.#flagsShut(p, x, l, md)) { const o = out.flag.get(q); if (!o || f.level === 'bad' && o.level !== 'bad') out.flag.set(q, f); } }
    }
    return out;
  }
  #flagsOpen(p, k) {
    const o = [], L = k.live.list(), clash = L.filter(s => s.clash).length + k.live.odd.length + this.twins(k).length, bad = k.live.problems.length - k.live.odd.length, wait = L.length - L.filter(s => s.clash).length, md = base(k.path);
    if (bad) o.push([k.path, { level: 'bad', n: bad, why: `${bad === 1 ? 'A change' : `${bad} changes`} in this file ${bad === 1 ? 'breaks' : 'break'} a rule, so ${bad === 1 ? 'it hasn’t' : 'they haven’t'} reached the workbook` }]); if (clash) for (const q of [p, k.path]) o.push([q, { level: 'bad', n: clash, why: `This file and ${q === p ? md : base(p)} disagree about ${clash === 1 ? 'something' : `${clash} things`}` }]); if (k.live.sheetProblems.length) o.push([p, { level: 'bad', n: k.live.sheetProblems.length, why: k.live.sheetProblems[0].message }]);
    if (wait) o.push([k.path, { level: 'wait', n: wait, why: `${wait === 1 ? '1 suggestion is' : `${wait} suggestions are`} waiting for a decision` }]); return o;
  }
  /* Neither file has to be open for this. It's what a watcher running in the background would work out. */
  async #flagsShut(p, x, l, md) {
    const at = `${x.at} ${await this.files.stamp(md)}`, key = `${p}\n${l.id}`, had = this.states.get(key); if (had?.at === at) return had.o; const o = [], raw = await this.files.read(md), a = P.accepted(x.store, l), name = base(md), book = base(p);
    if (raw && a) try { const s = await x.book.sheet(l.sheet); s.key = P.head(a.text).id || s.key; if (s.look && s.hid?.length) { const w = parse(a.text).model.look.widths; for (const c of s.hid) if (w[c]) s.look.widths[c] = w[c]; s.look.widths = Object.fromEntries(s.columns.filter(c => s.look.widths[c]).map(c => [c, s.look.widths[c]])); } const memo = this.files.get(`waiting:${md}`) || {}, live = new Linked(x.store, l).restore(undress(dec.decode(raw)), memo), wait = live.waiting.length;
      const r = P.state(x.store, l, s, live.torn ? live.text : live.without()), bad = (r.problems || []).filter(q => !/^sheet-|many-rows/.test(q.code)).length, odd = (r.problems || []).filter(q => /^sheet-|many-rows/.test(q.code)), clash = r.conflicts?.length || 0, t = r.state === 'held' ? 0 : r.text || 0;
      if (bad) o.push([md, { level: 'bad', n: bad, why: `${bad === 1 ? 'A change' : `${bad} changes`} in this file ${bad === 1 ? 'breaks' : 'break'} a rule. ${book} doesn’t have ${bad === 1 ? 'it' : 'them'}` }]); if (odd.length) o.push([p, { level: 'bad', n: odd.length, why: odd[0].message }]); if (clash) for (const q of [p, md]) o.push([q, { level: 'bad', n: clash, why: `${name} and ${book} were both changed in the same place` }]);
      if (t && !clash) o.push([md, { level: 'wait', n: t, why: `Changed without SheetMD. ${book} doesn’t have ${t === 1 ? 'this change' : 'these changes'} yet` }]); else if (wait && !bad && !clash) o.push([md, { level: 'wait', n: wait, why: `${wait === 1 ? '1 suggestion is' : `${wait} suggestions are`} waiting for a decision` }]); if (r.sheet && !clash) o.push([p, { level: 'wait', n: r.sheet, why: `Changed without SheetMD. ${name} doesn’t have ${r.sheet === 1 ? 'this change' : 'these changes'} yet` }]);
    } catch (z) { o.push([p, { level: 'bad', n: 1, why: z.message }]); } this.states.set(key, { at, o }); return o;
  }
  async #side(from, to) { for (const p of await this.files.list()) { const m = OURS.exec(p); if (m && folder(p) === folder(from) && p === `${folder(from)}${stem(from)}${m[0]}`) { const q = `${folder(to)}${stem(to)}${m[0]}`; if (q !== p) { await this.files.write(q, await this.files.read(p)); await this.files.remove(p); } } } }
  /* Moves or renames a file, and keeps the link between the pair pointing the right way. */
  async move(from, to) {
    if (from === to) return to; await this.settle(); return this.#whole(async () => { if (this.files.has(to)) throw Error(`There’s already a file called ${base(to)} there.`); const s = await this.survey(); this.host.all = await this.files.list();
      if (s.book.get(from)?.length) { if (!/\.md\.xls[xm]$/i.test(to)) to = mdName(to); if (this.files.has(to)) throw Error(`There’s already a file called ${base(to)} there.`); const e = await this.host.open(from), old = s.book.get(from).map(l => P.joinPath(from, l.md)), next = s.book.get(from).map(l => P.joinPath(to, l.md)); if (folder(from) !== folder(to)) for (const [i, p] of next.entries()) if (p !== old[i] && this.files.has(p)) throw Error(`There’s already a file called ${base(p)} there.`); const w = old.map(p => this.files.get(`waiting:${p}`)); await this.host.rename(e, to); await this.#side(from, to); for (const [i, p] of next.entries()) if (p !== old[i]) { if (this.files.has(p)) await this.files.remove(old[i]); if (w[i]) { this.files.set(`waiting:${p}`, w[i]); this.files.drop(`waiting:${old[i]}`); } } return to; }
      const book = s.md.get(from); if (book) { if (base(to) !== base(from)) to = sheetMd(to); if (to === from) return to; if (this.files.has(to)) throw Error(`There’s already a file called ${base(to)} there.`); const e = await this.host.open(book), l = P.project(e.store).links.find(x => P.joinPath(book, x.md) === from), l2 = { ...l, md: P.relPath(book, to) }, a = P.accepted(e.store, l), t = undress(dec.decode(await this.files.read(from))); P.change(e.store, p => { p.links.find(x => x.id === l.id).md = l2.md; }); e.store.write(`accepted/${l.id}.json`, JSON.stringify({ ...a, text: P.pointTo(a.text, l2, book) }, null, 1)); await this.host.saveText(e, l2, P.pointTo(t, l2, book), this.me().name); await this.host.commit(e); const w = this.files.get(`waiting:${from}`); if (w) { this.files.set(`waiting:${to}`, w); this.files.drop(`waiting:${from}`); } await this.files.remove(from); return to; }
      await this.files.write(to, await this.files.read(from)); await this.files.remove(from); return to; });
  }
}
export function nextId(ids) { const m = /^(.*?)(\d+)(\D*)$/.exec(ids.findLast(x => /\d$/.test(x)) || ids.at(-1) || 'R-00'), all = ids.map(x => /(\d+)\D*$/.exec(x)).filter((x, i) => x && ids[i].startsWith(m?.[1] ?? '')).map(x => +x[1]); return m ? `${m[1]}${String(Math.max(0, ...all) + 1).padStart(m[2].length, '0')}${m[3]}` : `${ids.at(-1)} 2`; }
export { hiddenCols, colName, H, P, wait, addColumn, keyOf, parse };
const clean = t => t.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
/* Everything about a workbook except the values in its cells. If this is the same, only values changed. */
const shape = s => JSON.stringify([s.sheetOrder, s.resources, s.sheetOrder.map(id => { const { cellData, ...x } = s.sheets[id]; return [x, Object.entries(cellData || {}).map(([r, q]) => [r, Object.entries(q).filter(([, v]) => v.s).map(([c, v]) => [c, typeof v.s === 'string' ? s.styles?.[v.s] : v.s])])]; })]);
