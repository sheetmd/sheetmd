/* One project: which sheets are linked, and what happens when either side moves.
   Its files are the same whether they're kept inside the workbook (the default) or unpacked in a .req folder. See docs/STORAGE.md.

   project.json            name, and the linked sheets
   accepted/<link>.json    the last agreed copy of each linked sheet
   styles.json             fonts and colours for the formatted view, Word and PDF
   history/<session>.jsonl every accepted change. One file for each working session */
import { create, relayout, parse, emptyLook } from './table.mjs';
import { reconcile, status } from './merge.mjs';
import { record, newId } from './history.mjs';
import { report } from './gate.mjs';

export const STYLES = { font: 'Segoe UI', size: 11, heading: '#17191D', accent: '#107C41', table: '#F1F2F3' };
export const project = store => store.json('project.json') || { v: 1, id: newId('P'), name: '', keep: 'workbook', links: [] };
export const styles = store => ({ ...STYLES, ...store.json('styles.json', {}) });
const put = (store, p, v) => store.write(p, JSON.stringify(v, null, 1));
export const saveStyles = (store, s) => put(store, 'styles.json', s);
export const accepted = (store, link) => store.json(`accepted/${link.id}.json`);
const slug = (s, taken) => { const b = s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'sheet'; let x = b, i = 2; while (taken.includes(x)) x = `${b}-${i++}`; return x; };

/* A gentle first template: short columns as dot points, long ones as text, numbers in a small table. */
export function suggest(sheet) {
  const { columns, rows, key, look } = sheet, len = c => rows.length ? rows.reduce((n, r) => n + (r[c] || '').length, 0) / Math.max(1, rows.filter(r => r[c]).length) : 0, isNum = c => rows.some(r => r[c]) && rows.every(r => !r[c] || /^-?[\d.,]+$/.test(r[c]));
  const rest = columns.filter(c => c !== key), title = rest.find(c => /^(title|name|summary|item|action|task|risk|subject)$/i.test(c)) || rest.find(c => !isNum(c) && !look.lists[c] && len(c) >= 4 && len(c) < 60), body = rest.filter(c => c !== title), long = body.filter(c => len(c) >= 40 || /^(notes?|comments?|details?)$/i.test(c) || rows.some(r => (r[c] || '').includes('\n'))), text = long.find(c => !/note|comment/i.test(c)) || long[0], nums = body.filter(c => isNum(c) && !long.includes(c)), show = [{ as: 'heading', cols: [key, ...(title ? [title] : [])] }];
  const list = body.filter(c => !long.includes(c) && !nums.includes(c)); if (list.length) show.push({ as: 'list', cols: list }); if (text) show.push({ as: 'text', cols: [text] }); if (nums.length > 1) show.push({ as: 'table', cols: nums }); else if (nums.length) show[list.length ? 1 : 0].as === 'list' ? show[1].cols.push(...nums) : show.push({ as: 'list', cols: nums });
  for (const c of long.filter(c => c !== text)) show.push({ as: /note|comment/i.test(c) ? 'collapsed' : 'section', cols: [c] }); return { layout: 'items', level: 2, show };
}
export function link(store, sheet, { excel, md, look = suggest(sheet), intro }) {
  const p = project(store), id = slug(sheet.name, p.links.map(l => l.id)), l = { id, sheet: sheet.name, md }, text = create({ settings: { excel, sheet: sheet.name, id: sheet.key }, intro: intro ?? `# ${sheet.name}`, model: { ...sheet, look: { ...sheet.look, ...look } } });
  p.name ||= excel.replace(/^.*[/\\]|\.\w+$/g, ''); p.links.push(l); put(store, 'project.json', p); put(store, `accepted/${id}.json`, { text, rows: sheet.rows }); return { link: l, text };
}
export function unlink(store, id) { const p = project(store); p.links = p.links.filter(l => l.id !== id); put(store, 'project.json', p); }
export const change = (store, fn) => { const p = project(store); fn(p); put(store, 'project.json', p); return p; };

/* A hidden column has no width to read, so it keeps the one it had. */
export function keepWidths(base, sheet) { if (!base || !sheet.look || !sheet.hid?.length) return; const w = parse(base.text).model.look.widths; for (const c of sheet.hid) if (w[c]) sheet.look.widths[c] = w[c]; sheet.look.widths = Object.fromEntries(sheet.columns.filter(c => sheet.look.widths[c]).map(c => [c, sheet.look.widths[c]])); }

/* One pass. Returns what to write to the sheet and to the file, and saves the agreed copy and the history.
   who.sheet and who.text say who made each side's edits, if it wasn't this person. */
export async function sync(store, l, sheet, text, { session, strict = false, from = 'markdown', who = {}, note, at, draws, sheetAs = 'sheet' } = {}) {
  const base = accepted(store, l); if (!base) throw Error(`“${l.sheet}” has no last agreed copy, so nothing was changed. Link it again.`);
  keepWidths(base, sheet);
  const r = reconcile({ base, sheet, text, strict, draws }), as = w => w ? Object.assign(Object.create(session), { author: w }) : session, saved = [];
  if (r.fromSheet.length) saved.push(await log(store, session, as(who.sheet), { from: sheetAs, link: l.id, changes: r.fromSheet, at })); if (r.fromText.length) saved.push(await log(store, session, as(who.text), { from, link: l.id, changes: r.fromText, note, at }));
  if (r.fromSheet.length || r.fromText.length || r.base.text !== base.text) put(store, `accepted/${l.id}.json`, r.base); return { ...r, saved };
}
async function log(store, session, as, t) { const x = await record(store, { id: session.id, author: as.author, machine: session.machine, get last() { return session.last; }, set last(v) { session.last = v; } }, t); return x; }
/* A new template for one sheet. Both sides must match first, so nothing half-finished gets rearranged. */
export async function setTemplate(store, l, look, { session }) {
  const base = accepted(store, l), was = parse(base.text).model.look, next = { ...was, ...look }, text = relayout(base.text, next, base.rows); if (text === base.text) return text;
  put(store, `accepted/${l.id}.json`, { text, rows: base.rows }); await record(store, session, { from: 'markdown', link: l.id, changes: [{ kind: 'look', col: 'template', from: JSON.stringify(pickT(was)), to: JSON.stringify(pickT(next)) }] }); return text;
}
const pickT = k => ({ layout: k.layout, level: k.level, show: k.show, types: k.types, checks: k.checks, lists: k.lists });
/* The workbook has a new name, so the first line of each linked file has to say so. */
export const pointTo = (text, l, bookPath) => { const x = relPath(joinPath(bookPath, l.md), bookPath); return text.replace(/^(---\n(?:(?!---)[^\n]*\n)*?excel: )[^\n]*/, (m, a) => a + (/ #|^["'\s]|\s$/.test(x) ? JSON.stringify(x) : x)); };
export function renamed(store, bookPath) { for (const l of project(store).links) { const a = accepted(store, l), d = store.read(`draft/${l.id}.md`); if (a) { const t = pointTo(a.text, l, bookPath); if (t !== a.text) put(store, `accepted/${l.id}.json`, { ...a, text: t }); } if (d) store.write(`draft/${l.id}.md`, pointTo(d, l, bookPath)); } }
export const state = (store, l, sheet, text) => { if (text == null) return { state: 'missing', label: 'Markdown file not found' }; const base = accepted(store, l); keepWidths(base, sheet); return status({ base, sheet, text }); };
export { report, emptyLook };

/* Paths: a Markdown file names its workbook relative to itself, so the two can sit in different folders. */
export const joinPath = (from, to) => { const o = from.split('/').slice(0, -1); for (const s of to.replace(/\\/g, '/').split('/')) s === '..' ? o.length && o.at(-1) !== '..' ? o.pop() : o.push('..') : s && s !== '.' && o.push(s); return o.join('/'); };
export const relPath = (from, to) => { const a = from.split('/').slice(0, -1), b = to.split('/'); let i = 0; while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++; return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/'); };
export const head = text => { const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text || ''), o = {}; if (m) for (const l of m[1].split(/\r?\n/)) { const x = /^([a-z]+):\s*(.*)$/.exec(l); if (x) o[x[1]] = x[2].replace(/[ \t]+# .*$/, '').trim().replace(/^"(.*)"$/, '$1'); } return o; };
