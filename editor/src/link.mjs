/* One linked sheet and its Markdown file, while both are open.

   The engine in ../../core decides what is allowed and what has changed. This file keeps track of the edits that are
   waiting for a person: who made each one, and what the value was when they made it. A person's own edits go straight
   across. Anything suggested stays in the text, marked, until somebody accepts or rejects it. */
import { parse, update, cells } from '../../core/table.mjs';
import { check, cellFault } from '../../core/gate.mjs';
import { same } from '../../core/merge.mjs';
import { kindOf, hiddenCols } from '../../core/items.mjs';
import * as P from '../../core/project.mjs';

export const keyOf = p => p.k === 'new' ? `new\n${p.id}` : `${p.id}\n${p.col}`;
const rowOf = (m, id) => m.rows.find(r => r[m.key] === id);
const sameRow = (a, b, cols) => cols.every(c => same(a?.[c] ?? '', b?.[c] ?? ''));
/* What this editor says instead, where the engine's advice is about the Excel add-in. */
const WORDS = { 'deleted-in-sheet': p => p.message, 'both-new': p => p.message, 'row-missing': p => `${p.id} was taken out of the text. Rows are deleted in the sheet, so it hasn’t been removed.`, 'look-target': p => p.message, 'needs-excel': () => 'A change to the formatting block is waiting. Change colours, widths and charts in the sheet instead.', 'settings-changed': () => 'The lines at the top link this file to its sheet, so they can’t be changed here.', 'template-changed': () => 'The formatting block sets how each row is written. Use Row layout above the text to change that.', 'waiting-on-text': p => p.message, 'type-changed': p => p.message };
const say = p => ({ ...p, message: WORDS[p.code]?.(p) ?? p.message });

/* The text with some waiting edits taken back out. */
function without(text, pend, agreed) {
  if (!pend.length) return text; const m = parse(text).model, A = parse(agreed).model;
  for (const p of pend) if (p.k === 'new') { if (!rowOf(A, p.id)) m.rows = m.rows.filter(r => r[m.key] !== p.id); } else { const r = rowOf(m, p.id), a = rowOf(A, p.id); if (r) r[p.col] = a ? a[p.col] ?? '' : p.was; }
  return update(text, m);
}
/* And with them put back in. */
export function withThem(text, pend) {
  if (!pend.length) return text; const m = parse(text).model;
  for (const p of pend) if (p.k === 'new') { if (!rowOf(m, p.id)) m.rows.push(Object.fromEntries(m.columns.map(c => [c, p.row[c] ?? '']))); } else { const r = rowOf(m, p.id); if (r && p.col in r) r[p.col] = p.to; }
  return update(text, m);
}
/* The sheet moved on while the text couldn't be read. Anything nobody touched in the text catches up. */
export function catchUp(text, from, to) {
  if (from === to) return text; const T = parse(text); if (T.faults.length) return text; const m = T.model, F = parse(from).model, N = parse(to).model;
  for (const r of m.rows) { const f = rowOf(F, r[m.key]), n = rowOf(N, r[m.key]); if (f && n) for (const c of m.columns) if (c in r && same(r[c], f[c]) && !same(f[c], n[c])) r[c] = n[c]; }
  const gone = F.rows.filter(f => !rowOf(N, f[F.key])).map(f => f[F.key]); m.rows = m.rows.filter(r => !gone.includes(r[m.key])); for (const n of N.rows) if (!rowOf(F, n[N.key]) && !rowOf(m, n[N.key])) m.rows.push({ ...n }); return update(text, m);
}

export class Linked {
  constructor(store, l) { this.store = store; this.l = l; this.pending = new Map(); this.text = this.agreed; this.problems = []; this.sheetProblems = []; this.torn = null; this.blame = new Map(); this.odd = []; }
  /* The agreed copy, read again only when it changes. */
  #last() { const raw = this.store.read(`accepted/${this.l.id}.json`); if (!this.kept || this.kept.raw !== raw) { const a = JSON.parse(raw); this.kept = { raw, text: a?.text, rows: a?.rows, model: null }; } return this.kept; }
  get agreed() { return this.#last().text; }
  get model() { const k = this.#last(); return k.model ||= parse(k.text).model; }
  get waiting() { return [...this.pending.values()]; }

  /* The text as it was left. Suggestions that were waiting are marked again. Nothing is passed on.
     who: what was waiting last time, by key. bad: true means it was blocked, so it's remembered but it isn't a suggestion. */
  restore(text, who = {}) {
    this.text = text ?? this.agreed; const c = check(this.agreed, this.text), N = parse(this.text); this.pending.clear(); this.blame.clear(); this.torn = N.faults.length ? this.agreed : null; this.odd = [];
    for (const [k, w] of Object.entries(who)) if (w.bad) this.blame.set(k, { by: w.by, at: w.at });
    if (!this.torn) for (const x of c.changes) { const p = this.#from(x, N.model), w = p && who[keyOf(p)]; if (w && !w.bad && (w.to == null || p.k === 'new' || same(w.to, p.to))) this.pending.set(keyOf(p), { ...p, by: w.by, at: w.at, ...(w.was != null ? { was: w.was } : {}), ...(w.stuck ? { stuck: w.stuck } : {}) }); }
    this.problems = this.#problems(c.problems); return this;
  }
  /* Either file may have been changed by something that wasn't running SheetMD. What's allowed goes across. What breaks a rule stays out.
     Where both files changed the same value, the sheet's stands and the text's waits for a decision. by: { text, sheet } */
  async arrive(text, { who = {}, by, session, sheet }) {
    const was = new Set(this.blame.keys()); this.restore(text, who); const at = Date.now(), known = new Set([...was, ...this.blame.keys()]);
    for (const p of this.problems) { const k = p.code === 'row-missing' ? `gone\n${p.id}` : `${p.id ?? ''}\n${p.col ?? ''}`; if (!known.has(k)) this.blame.set(k, { by: by.text, at }); }
    return this.#sync(sheet, { session, from: 'file', who: { text: by.text, sheet: by.sheet } });
  }
  /* Everything the text changes, put down to one person, so that it waits for a decision instead of going straight in.
     Returns what restore() and arrive() take as who. What was already waiting keeps its own name. */
  claim(text, by, who = {}) { const N = parse(text), o = { ...who }; if (N.faults.length) return o; for (const x of check(this.agreed, text).changes) { const p = this.#from(x, N.model), had = p && o[keyOf(p)]; if (p && (!had || had.bad || p.k === 'cell' && had.to != null && !same(had.to, p.to))) o[keyOf(p)] = { by, at: Date.now() }; } return o; }
  /* The text without anything that's waiting. */
  without() { return this.torn ? this.text : without(this.text, this.waiting.filter(p => !p.gone), this.agreed); }
  /* What to remember about edits that are waiting or blocked. */
  memo() { const o = {}; for (const p of this.waiting) o[keyOf(p)] = p.k === 'new' ? { by: p.by, at: p.at, ...(p.stuck ? { stuck: p.stuck } : {}) } : { by: p.by, at: p.at, was: p.was, to: p.to }; for (const q of this.problems) if (q.by) o[`${q.code === 'row-missing' ? 'gone' : q.id ?? ''}\n${q.code === 'row-missing' ? q.id : q.col ?? ''}`] ||= { by: q.by, at: q.at, bad: true }; return o; }
  #problems(list) { return list.map(p => ({ ...say(p), ...(this.blame.get(p.code === 'row-missing' ? `gone\n${p.id}` : `${p.id ?? ''}\n${p.col ?? ''}`) || {}) })); }
  #from(x, m) { if (x.kind === 'cell') return { k: 'cell', id: x.id, col: x.col, was: x.from ?? '', to: x.to ?? '' }; if (x.kind === 'new' && x.id) return { k: 'new', id: x.id, row: { ...rowOf(m, x.id) } }; return null; }
  #done(r, extra = {}) { this.sheetProblems = (r?.problems || []).filter(p => /^sheet-|many-rows/.test(p.code)); const found = check(this.agreed, this.text).problems;
    /* Taking out a row that starts a merged cell moves the merged cell too. That's the same mistake, so it's only said once. */
    this.problems = this.#problems([...found, ...(found.some(p => p.code === 'row-missing') ? [] : (r?.problems || []).filter(p => p.code === 'needs-excel')), ...this.odd]); return { text: this.text, saved: r?.saved || [], ...extra }; }

  /* Somebody typed in the text. suggest: what they typed waits for a person. */
  async typed(text, { by, session, sheet, suggest = false }) {
    const A = this.agreed; let N = parse(text); this.text = text;
    if (N.faults.length) { this.torn ??= A; return this.#done(null, { held: true }); }
    if (this.torn) { text = this.text = catchUp(text, this.torn, A); this.torn = null; N = parse(text); }
    const now = new Map(); for (const x of check(A, text).changes) { const p = this.#from(x, N.model); if (p) now.set(keyOf(p), p); }
    for (const [k, p] of [...this.pending]) { const n = now.get(k), kept = n && (p.k === 'new' ? sameRow(n.row, p.row, N.model.columns) : same(n.to, p.to)); if (!kept && !p.gone && (n || !suggest || p.k === 'cell' || !rowOf(N.model, p.id))) this.pending.delete(k); }
    if (suggest) for (const [k, p] of now) if (!this.pending.has(k)) this.pending.set(k, { ...p, by, at: Date.now() });
    return this.#sync(sheet, { session, from: 'markdown', who: { text: by, sheet: by } });
  }
  /* Somebody changed the sheet. how: 'sheet', or 'undo' when it puts an earlier value back. */
  async moved(sheet, { by, session, how = 'sheet', note }) { return this.#sync(sheet, { session, who: { sheet: by, text: by }, sheetAs: how, note }); }

  async #sync(sheet, opt) {
    const go = async () => { const A = this.agreed, T = this.torn ? A : without(this.text, this.waiting.filter(p => !p.gone), A), r = await P.sync(this.store, this.l, sheet, T, { draws: [], ...opt }); const N = parse(this.agreed).model; for (const p of this.pending.values()) if (p.k === 'cell') p.gone = !rowOf(N, p.id); if (!this.torn) this.text = withThem(r.text, this.waiting.filter(p => !p.gone)); return r; };
    let r = await go(); const both = r.conflicts.filter(c => c.id && c.col && !c.kind);
    /* Both sides changed the same value. Neither is thrown away: the sheet's goes across, and the text's is marked and waits. */
    if (both.length && !this.torn) { for (const c of both) this.pending.set(`${c.id}\n${c.col}`, { k: 'cell', id: c.id, col: c.col, was: c.base, to: c.text, by: opt.who.text, at: Date.now() }); const s = await go(); r = { ...s, writes: [...r.writes, ...s.writes], add: [...r.add, ...s.add], after: { ...r.after, ...s.after }, saved: [...r.saved, ...s.saved], conflicts: [...both, ...s.conflicts] }; }
    this.odd = r.conflicts.filter(c => /^(deleted-in-sheet|both-new)$/.test(c.kind)).map(c => ({ code: c.kind, id: c.id, message: c.kind === 'both-new' ? `${c.id} was added on both sides, with different values.` : `${c.id} was deleted from the sheet, but it was also changed in the text.` }));
    return this.#done(r, { writes: r.writes, add: r.add, after: r.after, conflicts: r.conflicts });
  }

  /* An edit made in the sheet by somebody who may only suggest. The caller puts the sheet back as it was. */
  suggestFrom(sheet, { by }) {
    const m = this.model, no = [], hid = hiddenCols(m.look); if (this.torn) return { refused: ['The text has a problem that needs fixing first.'] };
    const add = []; for (const s of sheet.rows) { const id = s[sheet.key]; if (!id) continue; const a = rowOf(m, id); if (!a) { add.push({ k: 'new', id, row: Object.fromEntries(m.columns.map(c => [c, s[c] ?? ''])) }); continue; }
      for (const c of sheet.columns) { if (!m.columns.includes(c)) continue; if (m.look.formulas[c] || c === m.key || same(a[c] ?? '', s[c] ?? '')) continue; add.push({ k: 'cell', id, col: c, was: a[c] ?? '', to: s[c] ?? '' }); } }
    const full = this.#last().rows; for (const s of sheet.rows) { const a = full.find(r => r[sheet.key] === s[sheet.key]); if (a && hid.some(c => !same(a[c] ?? '', s[c] ?? ''))) no.push(`${s[sheet.key]} has a change in a column that isn’t shared, so it can’t be suggested.`); } if (m.rows.some(a => !sheet.rows.some(s => s[sheet.key] === a[m.key]))) no.push('Rows can’t be deleted by a suggestion.');
    const before = this.waiting.filter(p => !p.gone); for (const p of add) this.pending.set(keyOf(p), { ...p, by, at: Date.now() });
    if (add.length) this.text = withThem(without(this.text, before, this.agreed), this.waiting.filter(p => !p.gone)); this.#done(null); return { added: add.length, refused: no };
  }

  /* Everything waiting, with what a person needs to decide. */
  list() {
    const m = this.model; return this.waiting.map(p => { const a = rowOf(m, p.id), f = p.k === 'cell' ? this.problems.find(x => x.id === p.id && x.col === p.col) || (a && fault(m, p.col, p.to)) : this.problems.find(x => x.id === p.id); return { ...p, key: keyOf(p), now: p.k === 'cell' ? a?.[p.col] ?? '' : null, clash: p.k === 'cell' && !!a && !same(a[p.col] ?? '', p.was), fault: p.stuck || f?.message || null }; });
  }
  async accept(keys, { by, session, sheet }) {
    const out = { writes: [], add: [], after: {}, saved: [], text: this.text }; if (this.torn) return { ...out, error: 'The text has a problem that needs fixing first.' };
    /* One at a time for each author, so the history says who suggested what. */
    const pick = this.list().filter(p => keys.includes(p.key) && !p.fault && !p.gone), groups = new Map(); for (const p of pick) groups.set(p.by.name, [...(groups.get(p.by.name) || []), p]);
    for (const g of groups.values()) { for (const p of g) this.pending.delete(p.key); const r = await this.#sync(sheet, { session, from: 'file', who: { text: g[0].by, sheet: by }, note: `Accepted by ${by.name}` }); out.writes.push(...r.writes); out.add.push(...r.add); Object.assign(out.after, r.after); out.saved.push(...r.saved); sheet = after(sheet, r); }
    out.text = this.text; return out;
  }
  reject(keys) { const gone = this.waiting.filter(p => keys.includes(keyOf(p))); if (!this.torn) this.text = without(this.text, gone.filter(p => !p.gone), this.agreed); for (const p of gone) this.pending.delete(keyOf(p)); return this.#done(null); }
  /* Puts back a row somebody deleted from the text, or a value that isn't allowed. */
  putBack(id, col) { const m = parse(this.text).model, A = this.model, a = rowOf(A, id); if (!a || this.torn) return this.#done(null); const r = rowOf(m, id); if (!r) { const at = A.rows.indexOf(a), prev = A.rows.slice(0, at).reverse().find(x => rowOf(m, x[A.key])); m.rows.splice(prev ? m.rows.findIndex(x => x[m.key] === prev[A.key]) + 1 : 0, 0, { ...a }); } else if (col) r[col] = a[col] ?? ''; this.text = update(this.text, m); return this.#done(null); }
}
/* The text with one row changed, or given another ID. */
export const editRow = (text, id, fn) => { const m = parse(text).model, r = rowOf(m, id); if (!r) return text; fn(r, m); return update(text, m); };
const fault = (m, col, v) => { const f = m.look.formulas[col] ? ['formula', `“${col}” is worked out by a formula, so its value can’t be typed here.`] : cellFault(m.look, col, v); return f && { message: f[1] }; };
/* What the sheet will hold once these changes are in it. */
function after(sheet, r) { const rows = sheet.rows.map(x => ({ ...x })); for (const w of r.writes || []) { const x = rows.find(q => q[sheet.key] === w.id); if (x) x[w.col] = w.to; } for (const a of r.add || []) { const at = rows.findIndex(q => q[sheet.key] === r.after?.[a[sheet.key]]); rows.splice(at < 0 ? rows.length : at + 1, 0, { ...a }); } return { ...sheet, rows }; }

/* ---------- Where each value sits in the text ---------- */
/* Returns [{ id, row: [from, to], values: { column: [from, to] } }], as positions from the start of the text. */
export function places(text) {
  const p = parse(text), m = p.model, L = p.lines, at = []; let n = 0; for (const l of L) { at.push(n); n += l.length + 1; } const out = [], items = !!m.look.layout;
  m.rows.forEach((r, i) => {
    const values = {}; let from, to;
    if (!items) { const ln = p.at.rows[i], l = L[ln]; from = at[ln]; to = from + l.length; let k = l.indexOf('|') === l.search(/\S/) ? l.indexOf('|') + 1 : 0, s = k, c = 0; for (; k <= l.length && c < m.columns.length; k++) { if (l[k] === '\\') { k++; continue; } if (k === l.length || l[k] === '|') { const raw = l.slice(s, k), a = raw.length - raw.trimStart().length, b = raw.trim().length; values[m.columns[c++]] = [from + s + (b ? a : Math.min(1, raw.length)), from + s + (b ? a + b : Math.min(1, raw.length))]; s = k + 1; } } }
    else {
      const q = p.at.pieces.find(x => x.row === i); if (!q) return; from = at[q.from]; to = at[q.to - 1] + L[q.to - 1].length;
      for (const [c, l1] of Object.entries(p.at.cols[i])) { if (c[0] === '+') continue; let ln = l1 - 1, l = L[ln], as = kindOf(m.look, c); if (l == null) continue; const v = String(r[c] ?? '');
        if (as === 'heading') { const h = /^#+[ \t]*/.exec(l)?.[0].length || 0, heads = m.look.show.filter(s => s.as === 'heading').flatMap(s => s.cols), bits = l.slice(h).split(/ [—–] /); let a = h; const j = heads.indexOf(c); for (let k = 0; k < j; k++) a += (bits[k] ?? '').length + 3; const b = j === heads.length - 1 ? l.length : a + (bits[j] ?? '').length; values[c] = [at[ln] + Math.min(a, l.length), at[ln] + Math.min(b, l.length)]; continue; }
        if (as === 'table') { const s = m.look.show.find(x => x.cols.includes(c)), j = s.down ? 1 : cells(L[ln - 2] || '').findIndex(x => x.toLowerCase() === c.toLowerCase()); let k = l.indexOf('|') + 1, st = k, n1 = 0; for (; k <= l.length; k++) { if (l[k] === '\\') { k++; continue; } if (k === l.length || l[k] === '|') { if (n1++ === j) { const raw = l.slice(st, k), a = raw.length - raw.trimStart().length; values[c] = [at[ln] + st + a, at[ln] + st + a + raw.trim().length]; break; } st = k + 1; } } continue; }
        const lab = /^(\s*[-*+][ \t]+)?(?:\*\*|__)?[^:\n]{1,60}?(?::(?:\*\*|__)|(?:\*\*|__)?[ \t]*:)[ \t]*/.exec(l); if (['list', 'indented'].includes(as)) { const a = lab ? lab[0].length : l.length; values[c] = [at[ln] + a, at[ln] + l.trimEnd().length < at[ln] + a ? at[ln] + a : at[ln] + l.trimEnd().length]; continue; }
        const lines = v ? v.split('\n') : []; let s0 = ln, a0 = 0; if (as === 'inline' && lab && l.slice(lab[0].length).trim()) a0 = lab[0].length; else if (as !== 'text') { s0 = ln + (as === 'collapsed' ? 2 : 1); while (s0 < q.stop && !L[s0].trim()) s0++; } if (!lines.length) { values[c] = [at[ln] + l.length, at[ln] + l.length]; continue; } const e = Math.min(s0 + lines.length - 1, q.stop - 1); values[c] = [at[s0] + a0, at[e] + L[e].length]; }
    }
    out.push({ id: r[m.key], row: [from, to], values });
  });
  return { rows: out, model: m, parsed: p, starts: at };
}
