/* Keeps a sheet and its Markdown matched. Compares three things: the sheet, the text, and the last agreed copy.
   Works for both layouts. Pure functions: it says what to write, and something else does the writing.
   See docs/PROTOCOL.md.

   base  = { text, rows }              the last agreed copy. rows also holds the columns that aren't shown in the text
   sheet = { key, columns, rows, look, merges }   what is in Excel now. look may be null if it wasn't read */
import { parse, update, renderLook, emptyLook } from './table.mjs';
import { check } from './gate.mjs';
import { hiddenCols } from './items.mjs';
import { sameMeaning } from './rich.mjs';

const lf = s => String(s ?? '').replace(/\r\n?/g, '\n').trim();
export const same = (a, b) => lf(a) === lf(b) || sameMeaning(lf(a), lf(b));
export const LOOKS = ['styles', 'paint', 'rules', 'widths', 'numbers', 'formulas', 'lists', 'charts', 'keep', 'freeze'];
const lookText = (k, g) => renderLook({ ...emptyLook(), [g]: k[g] }).join('\n');
const byKey = (rows, key) => new Map(rows.map(r => [r[key], r]));

/* strict: the text was saved by something else, so it goes in whole or not at all.
   Otherwise a person is typing, so good rows go in and a row with a problem waits. */
/* draws: the kinds of look the caller can put into the sheet. Anything else typed in the text waits, and says so. */
export function reconcile({ base, sheet, text, strict = false, draws = LOOKS }) {
  const key = sheet.key, B = parse(base.text).model, c = check(base.text, text), T = parse(text), problems = c.problems, conflicts = [];
  const hold = problems.some(p => p.file) || (strict && problems.length > 0), badRows = new Set(problems.map(p => p.id).filter(x => x != null)), badCells = new Set(problems.filter(p => p.col && !T.faults.some(f => f.id === p.id)).map(p => p.id + '\n' + p.col));
  const tornRows = new Set(problems.filter(p => p.id != null && !badCells.has(p.id + '\n' + p.col)).map(p => p.id));
  const b0 = byKey(base.rows, key), s0 = byKey(sheet.rows, key), t0 = hold ? byKey(B.rows, key) : byKey(T.model.rows, key), shown = new Set(B.columns);
  const dup = sheet.rows.map(r => r[key]).filter((id, i, a) => id && a.indexOf(id) !== i), sheetProblems = dup.map(id => ({ code: 'sheet-id-twice', id, message: `${id} is on more than one row of the sheet. Each row needs its own ID.` }));
  for (const r of sheet.rows) { const id = r[key]; if (!id) sheetProblems.push({ code: 'sheet-id-blank', id: '', message: 'A row in the sheet has no ID, so it isn’t in the Markdown yet.' }); }
  const skip = new Set(dup), writes = [], add = [], after = {}, fromSheet = [], fromText = [], rows = [], draft = [];
  const missing = base.rows.filter(r => !s0.has(r[key])); let vanished = false;
  if (missing.length >= 3 && missing.length * 2 > base.rows.length) { vanished = true; sheetProblems.push({ code: 'many-rows-gone', message: `${missing.length} rows have vanished from the sheet at once. Nothing was removed from the Markdown. Check the sheet, then confirm.` }); }

  const seen = new Set();
  for (const s of vanished ? [...sheet.rows, ...missing] : sheet.rows) {
    const id = s[key]; if (!id || seen.has(id)) continue; seen.add(id);
    const b = b0.get(id), t = t0.get(id), torn = tornRows.has(id) || skip.has(id);
    if (!b) { /* new in the sheet */ if (t && !sheet.columns.every(col => !shown.has(col) || !(col in t) || same(s[col], t[col]))) { conflicts.push({ id, kind: 'both-new', sheet: s, text: t }); continue; } rows.push({ ...s }); draft.push({ ...s }); fromSheet.push({ row: id, kind: 'new', values: { ...s }, at: rows.length - 1 }); continue; }
    const now = { ...b }, d = { ...(t || b) };
    for (const col of sheet.columns) {
      if (t && !(col in t)) d[col] = s[col] ?? '';         // a heading or a paragraph shows one column. The rest is only in the sheet
      const sv = lf(s[col]), bv = lf(b[col]), inText = t && col in t && (shown.has(col) || col === B.look.types?.col), tv = inText && !torn ? lf(t[col]) : bv, moved = !same(sv, bv), typed = inText && !same(tv, bv) && !badCells.has(id + '\n' + col);
      if (torn || (!moved && !typed)) { if (!torn) { now[col] = b[col] ?? ''; } if (torn && moved) sheetProblems.push({ code: 'waiting-on-text', id, col, message: `${id} changed in the sheet, but its text has a problem. Fix the text and both will match.` }); continue; }
      if (B.look.formulas[col] || sheet.look?.formulas?.[col]) { now[col] = sv; d[col] = sv; if (moved) fromSheet.push({ row: id, col, from: bv, to: sv }); continue; }
      if (moved && typed) { if (same(sv, tv)) { now[col] = sv; fromSheet.push({ row: id, col, from: bv, to: sv }); } else conflicts.push({ id, col, base: bv, sheet: sv, text: tv }); continue; }
      if (moved) { now[col] = sv; if (!badCells.has(id + '\n' + col)) d[col] = sv; fromSheet.push({ row: id, col, from: bv, to: sv }); } else { now[col] = tv; writes.push({ id, col, from: sv, to: tv }); fromText.push({ row: id, col, from: bv, to: tv }); }
    }
    rows.push(now); if (t) draft.push(d);          // a row deleted from the text stays out of it until the person puts it back
  }
  if (!vanished) for (const b of missing) {
    const id = b[key], t = t0.get(id), edited = t && B.columns.some(col => col in t && !same(t[col], b[col]));
    if (edited) { conflicts.push({ id, kind: 'deleted-in-sheet', base: b, text: t }); rows.push({ ...b }); draft.push({ ...t }); } else fromSheet.push({ row: id, kind: 'gone', values: { ...b }, at: base.rows.indexOf(b) });
  }
  if (!hold) T.model.rows.forEach((t, i) => { const id = t[key]; if (!id || b0.has(id) || s0.has(id)) return; if (badRows.has(id)) { draft.push(t); return; } const r = Object.fromEntries(sheet.columns.map(col => [col, t[col] ?? ''])); add.push(r); after[id] = T.model.rows[i - 1]?.[key] ?? ''; rows.push({ ...r }); draft.push({ ...r }); fromText.push({ row: id, kind: 'new', values: r, at: i }); });

  /* Colours, charts and the rest: compared group by group. */
  /* Whether a chart is also drawn in the file is the file's business. The sheet never knows, so it can't disagree. */
  const sheetLook = sheet.look && { ...sheet.look, charts: Object.fromEntries(Object.entries(sheet.look.charts || {}).map(([n, k]) => { const { shown, ...rest } = k; void shown; return [n, B.look.charts[n]?.shown ? { ...rest, shown: true } : rest]; })) }, bare = k => ({ ...k, charts: Object.fromEntries(Object.entries(k.charts).map(([n, c]) => { const { shown, ...rest } = c; void shown; return [n, rest]; })) }), waits = [];
  const look = { ...B.look }, draftLook = { ...(hold ? B.look : T.model.look) }, lookWrites = [];
  for (const g of LOOKS) {
    const bt = lookText(B.look, g), tt = hold ? bt : lookText(T.model.look, g), st = sheetLook ? lookText({ ...emptyLook(), ...sheetLook }, g) : bt, moved = st !== bt, typed = tt !== bt;
    if (moved && typed && st !== tt) { conflicts.push({ kind: 'look', col: g, base: bt, sheet: st, text: tt }); continue; }
    if (moved) { look[g] = draftLook[g] = sheetLook[g]; fromSheet.push({ kind: 'look', col: g, from: bt, to: st }); } else if (typed) { const only = g === 'charts' && lookText(bare(T.model.look), g) === lookText(bare(B.look), g); if (!only && !draws.includes(g)) { waits.push(g); continue; } look[g] = T.model.look[g]; if (!only) lookWrites.push(g); fromText.push({ kind: 'look', col: g, from: bt, to: tt }); }
  }
  const bm = JSON.stringify(B.merges), tm = hold ? bm : JSON.stringify(T.model.merges), sm = sheet.merges ? JSON.stringify(shownMerges(sheet, B.columns)) : bm; let merges = B.merges, mergeWrites = false;
  if (sm !== bm && tm !== bm && sm !== tm) conflicts.push({ kind: 'merges', col: 'merged cells', base: bm, sheet: sm, text: tm }); else if (sm !== bm) { merges = JSON.parse(sm); fromSheet.push({ kind: 'look', col: 'merged cells', from: bm, to: sm }); } else if (tm !== bm && !draws.includes('merges')) waits.push('merged cells'); else if (tm !== bm) { merges = T.model.merges; mergeWrites = true; fromText.push({ kind: 'look', col: 'merged cells', from: bm, to: tm }); }

  if (waits.length) problems.push({ code: 'needs-excel', message: `A change to ${waits.join(', ')} is waiting, because only Excel can draw it. Open the workbook with the add-in and it goes in.` });
  const clean = !problems.length && !conflicts.length, model = { key, columns: B.columns, rows, merges, look };
  /* While something waits, the draft keeps what was typed and the agreed copy moves on without it. */
  const agreed = update(clean ? text : base.text, model), out = clean ? agreed : hold ? text : safeUpdate(text, { ...model, rows: draft, look: draftLook, merges: conflicts.some(x => x.kind === 'merges') || problems.length ? T.model.merges : merges }, T);
  if (clean && notesOf(base.text) !== notesOf(text)) fromText.push({ kind: 'notes', from: notesOf(base.text), to: notesOf(text) });
  return { text: out, base: { text: agreed, rows }, writes, add, after, lookWrites, look, mergeWrites, merges, conflicts, problems: [...problems, ...sheetProblems], hold, clean, fromSheet, fromText };
}
/* Text with a torn row can't be rebuilt safely, so it's left exactly as typed until it's fixed. */
const safeUpdate = (text, m, T) => T.faults.length ? text : update(text, m);
const shownMerges = (s, cols) => s.merges.map(g => ({ ...g, c: cols.indexOf(s.columns[g.c]) })).filter(g => g.c >= 0 && (g.w === 1 || s.columns[s.merges.find(x => x.r === g.r && cols.indexOf(s.columns[x.c]) === g.c).c + g.w - 1] === cols[g.c + g.w - 1])).sort((a, b) => a.r - b.r || a.c - b.c);
function notesOf(text) { const p = parse(text), used = new Set(p.at.rows); if (p.model.look.layout) return p.at.pieces.filter(q => q.stop == null).map(q => p.lines.slice(q.from, q.to).join('\n').trim()).filter(Boolean).join('\n\n').replace(/<!-- chart [\s\S]*?<!-- \/chart -->/g, '').trim(); return p.lines.filter((_, i) => !used.has(i) && !(p.at.look >= 0 && i >= p.at.look && i <= p.at.lookEnd) && !(i >= p.at.top && i < p.at.end)).join('\n').replace(/^---\n[\s\S]*?\n---\n/, '').replace(/<!-- chart [\s\S]*?<!-- \/chart -->/g, '').trim(); }

/* What a conflict becomes once a person picks. take = 'sheet' | 'text' */
export function settle(state, conflict, take) {
  const { base, sheet, text } = state, key = sheet.key;
  if (conflict.kind) return state;
  if (take === 'text') return { ...state, sheet: { ...sheet, rows: sheet.rows.map(r => r[key] === conflict.id ? { ...r, [conflict.col]: conflict.text } : r) }, writes: [{ id: conflict.id, col: conflict.col, from: conflict.sheet, to: conflict.text }] };
  const m = parse(text).model; m.rows.find(r => r[key] === conflict.id)[conflict.col] = conflict.sheet; return { ...state, base, text: update(text, m), writes: [] };
}
export { hiddenCols };

/* Which side has moved since they last agreed? For the project list, and for hooks that only need a yes or no. */
export function status({ base, sheet, text }) {
  if (!base) return { state: 'new', label: 'Not linked yet' }; const r = reconcile({ base, sheet, text, strict: true });
  const s = r.fromSheet.length, t = r.fromText.length;
  if (r.hold) return { state: 'held', label: 'Markdown change on hold', sheet: s, text: r.problems.length, problems: r.problems };
  if (r.conflicts.length) return { state: 'conflict', label: 'Both changed the same thing', sheet: s, text: t, conflicts: r.conflicts };
  if (s && t) return { state: 'both', label: 'Both changed, no clash', sheet: s, text: t }; if (s) return { state: 'sheet', label: 'Excel changed', sheet: s, text: 0 }; if (t) return { state: 'text', label: 'Markdown changed', sheet: 0, text: t };
  return r.problems.length ? { state: 'check', label: 'Needs a look', sheet: 0, text: 0, problems: r.problems } : { state: 'match', label: 'Matched', sheet: 0, text: 0 };
}
