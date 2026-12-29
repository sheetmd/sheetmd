/* The gate: decides whether an incoming Markdown file may reach the sheet.
   The last accepted version stays in force until the incoming one passes. Pure functions. See docs/FORMAT.md. */
import { parse, update, renderLook } from './table.mjs';
import { hiddenCols, lightOf } from './items.mjs';
export const LIMIT = { chars: 32767, breaks: 253 };      // Excel's published limits for one cell
/* One set of rules for one value. The Markdown side and the Excel side both use it, so they can't disagree. */
export const isDate = v => { const m = /^(\d{4})-(\d\d)-(\d\d)(?:[ T]([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/.exec(v); if (!m) return false; const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3])); return d.getUTCMonth() === m[2] - 1 && d.getUTCDate() === +m[3]; };
export function cellFault(look, col, value) {
  const v = String(value ?? ''), p = plain(v), k = look.checks[col] || {}, list = look.lists[col], num = Number(p.replace(/(?<=\d),(?=\d{3}(\D|$))/g, '').replace(/^\$/, '').replace(/%$/, ''));
  if (v.length > LIMIT.chars || v.split('\n').length - 1 > LIMIT.breaks) return ['too-long', `“${col}” is too long for one Excel cell.`];
  if (!p) return k.required ? ['required', `“${col}” can't be blank.`] : null;
  if (list && !list.includes(p)) return ['not-in-list', `“${p}” isn't allowed in “${col}”. Use one of: ${list.join(', ')}.`];
  if ((k.number || k.whole || k.from != null || k.to != null) && Number.isNaN(num)) return ['not-number', `“${col}” needs a number, not “${p}”.`];
  if (k.whole && !Number.isInteger(num)) return ['not-number', `“${col}” needs a whole number, not “${p}”.`];
  if (k.from != null && num < Number(k.from) || k.to != null && num > Number(k.to)) return ['out-of-range', `“${col}” must be ${k.from == null ? `${k.to} or less` : k.to == null ? `${k.from} or more` : `from ${k.from} to ${k.to}`}, not ${p}.`];
  if (k.date && !isDate(p)) return ['not-date', `“${col}” needs a date like 2026-12-31, not “${p}”.`];
  if (k.max && p.length > Number(k.max)) return ['too-long', `“${col}” is ${p.length} characters. The limit is ${k.max}.`];
  return null;
}
const templateOf = k => renderLook({ ...k, types: k.types && { ...k.types, as: Object.fromEntries(Object.entries(k.types.as).sort()) }, merged: [], styles: {}, paint: [], rules: [], widths: {}, numbers: {}, formulas: {}, lists: {}, charts: {}, keep: {}, freeze: null }).join('\n');
const plain = s => s.replace(/[*_~`]/g, '').trim();

/* Compares the last accepted text with the incoming text. prev may be null for a new file. */
export function check(prev, next) {
  const P = prev == null ? null : parse(prev), N = parse(next), n = N.model, p = P?.model, problems = [...N.faults], changes = [];
  const torn = new Set(N.faults.filter(f => f.id != null && (f.code === 'cell-count' || n.look.layout)).map(f => f.id));      // their cells have slipped sideways, so don't judge them one by one
  const lineOf = i => N.at.rows[i] + 1, say = (code, line, message, more) => problems.push({ code, line, message, ...more });
  if (P) for (const k of ['excel', 'sheet', 'table', 'id']) if ((P.settings[k] ?? '') !== (N.settings[k] ?? '')) say('settings-changed', 1, `The “${k}” line at the top changed. It links this file to its sheet, so change it in the add-in.`, { file: true });
  for (const f of problems) if (!f.id && f.code !== 'cell-count') f.file = true;
  if (P && N.at.look >= 0 && templateOf(p.look) !== templateOf(n.look)) say('template-changed', N.at.look + 1, 'The template lines changed. They decide how rows are written here, so change them with the Template button.', { file: true });
  if (!n.columns.length) return { ok: false, problems, changes };
  if (p) for (const c of p.columns) if (!n.columns.includes(c)) say('column-missing', N.at.top + 1, `The “${c}” column is gone. Remove columns in Excel, where you can see what depends on them.`, { file: true });
  const seen = new Map(), was = new Map((p?.rows || []).map(r => [r[p.key], r]));
  n.rows.forEach((r, i) => {
    const id = r[n.key]; if (!id) return say('id-blank', lineOf(i), 'This row has no ID.', { id: '' });
    if (seen.has(id)) say('id-twice', lineOf(i), `${id} is already used on line ${seen.get(id)}.`, { id }); else seen.set(id, lineOf(i));
    const o = was.get(id); if (!o) changes.push({ id, kind: 'new' });
    if (torn.has(id)) return;
    /* A heading that turns into a full record would arrive with every other field blank. So that change is made in the sheet, where they're kept. */
    if (o && lightOf(p.look, o) && !lightOf(n.look, r)) return say('type-changed', lineOf(i), `${id} is “${o[p.look.types.col]}”. Change its type in the sheet or in the pane, so its other fields come back.`, { id });
    for (const c of n.columns) {
      if (!(c in r)) continue; const v = r[c], b = o?.[c]; if (o && v === b) continue; if (o && c in o) changes.push({ id, kind: 'cell', col: c, from: b, to: v });
      const f = n.look.formulas[c] ? null : cellFault(n.look, c, v); if (f && !(f[0] === 'required' && lightOf(n.look, r))) say(f[0], N.at.cols?.[i]?.[c] ?? lineOf(i), f[1], { id, col: c });
      if (o && c in o && p.look.formulas[c]) say('formula-cell', N.at.cols?.[i]?.[c] ?? lineOf(i), `“${c}” is worked out by a formula, so its value can't be typed here.`, { id, col: c });
    }
  });
  for (const id of was.keys()) if (!seen.has(id)) say('row-missing', N.at.top + 1, `${id} was removed. Delete rows in Excel, or with the bin in the pane.`, { id });
  const k = n.look, ids = new Set(n.rows.map(r => r[n.key])), cols = new Set([...n.columns, ...hiddenCols(k)]), lookLine = N.at.look + 1;
  if (p && renderLook(p.look).length && N.at.look < 0) say('look-missing', N.at.end + 1, 'The formatting block was removed. Colours, merges and charts are kept there.', { file: true });
  for (const x of [...k.paint, ...k.rules]) if (!Object.hasOwn(k.styles, x.style)) say('style-unknown', lookLine, `No style is called “${x.style}”.`, { file: true });
  for (const x of k.paint) { for (const r of [x.rows].flat()) if (!['all', 'headings'].includes(r) && !ids.has(r)) say('look-target', lookLine, `The formatting block names row “${r}”, which isn't in the table.`, { file: true }); }
  for (const c of [...k.paint.flatMap(x => x.cols === 'all' ? [] : x.cols), ...k.rules.map(x => x.col), ...['widths', 'numbers', 'formulas', 'lists', 'checks'].flatMap(g => Object.keys(k[g]))]) if (!cols.has(c)) say('look-target', lookLine, `The formatting block names a column “${c}”, which isn't in the table.`, { file: true });
  if (p) for (const g of ['formulas', 'keep']) for (const x of Object.keys(p.look[g])) if (N.at.look >= 0 && !Object.hasOwn(k[g], x)) say(g === 'keep' ? 'anchor-missing' : 'formula-missing', lookLine, g === 'keep' ? `“${x}” is still in the workbook but its line was removed.` : `The formula for “${x}” was removed. Change formulas in Excel.`, { file: true });
  if (p && renderLook(p.look).join() !== renderLook(k).join()) changes.push({ kind: 'look' });
  if (p && JSON.stringify(p.merges) !== JSON.stringify(n.merges)) changes.push({ kind: 'merges' });
  problems.sort((a, b) => a.line - b.line); return { ok: !problems.length, problems, changes };
}

/* What happens next. A file saved by something else is one change: all of it goes in, or none of it does.
   Returns the text now in force, and the held text if there is one. */
export function gate(prev, next) { const c = check(prev, next); return c.ok ? { ...c, accepted: next, held: null } : { ...c, accepted: prev, held: next }; }

/* When a person chooses "Apply the good rows". Rows with a problem keep their accepted values and stay held. */
export function applyGood(prev, next) {
  const c = check(prev, next); if (c.problems.some(p => p.file)) return { text: prev, applied: [], left: c.problems };
  const m = parse(prev).model, n = parse(next).model, bad = new Set(c.problems.map(p => p.id)), applied = [];
  for (const r of n.rows) { const id = r[n.key]; if (bad.has(id)) continue; const o = m.rows.find(x => x[m.key] === id); if (!o) { m.rows.push({ ...r }); applied.push(id); } else if (m.columns.some(x => o[x] !== r[x])) { Object.assign(o, r); applied.push(id); } }
  return { text: update(prev, m), applied, left: c.problems };
}

export const report = (name, c) => [`${name}: held back. ${c.problems.length} problem${c.problems.length === 1 ? '' : 's'}. The sheet still uses the last accepted version.`, ...c.problems.map(p => `  line ${p.line}: ${p.message} [${p.code}]`)].join('\n');
