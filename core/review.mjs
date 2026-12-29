/* Changes saved by another program wait for a person. This works out what there is to decide, and applies one decision at a time.
   wrote: the text as we last saved it. now: the text agreed at this moment. text: what the other program saved. */
import { parse, update, around } from './table.mjs';
import { check } from './gate.mjs';
import { same } from './merge.mjs';

const row = (m, id) => m.rows.find(r => r[m.key] === id);
const LOOK = ['styles', 'paint', 'rules', 'widths', 'numbers', 'formulas', 'lists', 'charts', 'keep', 'freeze'];
const notesOf = t => { const n = around(t); return [n.intro, n.outro].filter(Boolean).join('\n\n'); };
/* Can the file itself still be read, row by row? */
const readable = c => c.problems.every(p => p.col || p.code === 'row-missing');

export function suggestions(wrote, now, text) {
  const c = check(wrote, text), N = parse(text).model, C = parse(now).model, out = [];
  const fault = (id, col) => c.problems.find(p => p.id === id && (col ? p.col === col : true));
  for (const x of c.changes) {
    if (x.kind === 'cell') {
      const cur = row(C, x.id);
      if (!cur) { out.push({ k: 'broken', id: x.id, message: `${x.id} was edited in the file, but it’s no longer in the sheet.` }); continue; }
      const is = cur[x.col] ?? ''; if (same(is, x.to) || same(x.from, x.to)) continue;
      out.push({ k: 'cell', id: x.id, col: x.col, was: x.from ?? '', now: is, to: x.to, clash: !same(is, x.from ?? ''), fault: fault(x.id, x.col)?.message, code: fault(x.id, x.col)?.code });
    } else if (x.kind === 'new') {
      if (row(C, x.id)) { if (C.columns.some(k => !C.look.formulas[k] && !same(row(C, x.id)[k] ?? '', row(N, x.id)[k] ?? ''))) out.push({ k: 'broken', id: x.id, message: `The file adds ${x.id}, but the sheet already has a different row with that ID.` }); continue; }
      out.push({ k: 'new', id: x.id, row: row(N, x.id), fault: fault(x.id)?.message });
    } else if (x.kind === 'merges') out.push({ k: 'merges' });
    else if (x.kind === 'look' && !c.problems.some(p => p.file)) { const w = parse(wrote).model.look, what = LOOK.filter(g => JSON.stringify(w[g]) !== JSON.stringify(N.look[g]) && JSON.stringify(C.look[g]) !== JSON.stringify(N.look[g])); if (what.length) out.push({ k: 'look', what }); }
  }
  const gone = c.problems.filter(p => p.code === 'row-missing' && row(C, p.id)).map(p => p.id); if (gone.length) out.push({ k: 'gone', ids: gone });
  const news = new Set(out.filter(s => s.k === 'new').map(s => s.id));
  for (const p of c.problems) if (!p.col && p.code !== 'row-missing' && !news.has(p.id)) out.push({ k: 'broken', id: p.id || '', line: p.line, message: p.message });
  if (readable(c)) { const a = notesOf(wrote), b = notesOf(text), d = notesOf(now); if (a !== b && b !== d && d !== a) out.push({ k: 'notes', was: a, now: d, to: b, clash: true }); }
  return out;
}
export const keyOf = s => JSON.stringify([s.k, s.id ?? s.ids ?? '', s.col ?? '', s.to ?? s.message ?? s.row ?? s.what ?? '']);

/* The agreed text with one suggestion taken. */
export function take(now, s, text) {
  const m = parse(now).model;
  if (s.k === 'cell') { const r = row(m, s.id); if (!r) return now; r[s.col] = s.to; return update(now, m); }
  if (s.k === 'new') { if (row(m, s.id)) return now; m.rows.push(Object.fromEntries(m.columns.map(c => [c, s.row[c] ?? '']))); return update(now, m); }
  if (s.k === 'look') { const n = parse(text).model.look; for (const g of s.what) m.look[g] = n[g]; return update(now, m); }
  if (s.k === 'merges') { m.merges = parse(text).model.merges; return update(now, m); }
  return now;
}
/* Everything is decided. Notes around the rows were never ours to judge, so the other program's stay in. */
export function finish(wrote, now, text, theirNotes) {
  if (!readable(check(wrote, text))) return now;
  const a = notesOf(wrote), b = notesOf(text), d = notesOf(now);
  if (a === b || a !== d && !theirNotes) return now;
  const t = update(text, parse(now).model); return check(now, t).problems.length ? now : t;
}
