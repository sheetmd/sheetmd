/* One linked sheet as Markdown: a settings block, an ordinary table, and a hidden "excel" block for what tables can't hold.
   A sheet can also be laid out as items, one small section for each row. That part is in items.mjs.
   Pure functions. No Excel, file or screen code. See docs/FORMAT.md and docs/TEMPLATE.md.

   model = { columns: ['ID', 'Status'], key: 'ID', rows: [{ ID: 'R-01', Status: 'Late' }],
             merges: [{ r: 0, c: 1, h: 2, w: 1 }],           counted from the first row under the headings
             look: { styles, paint, rules, widths, numbers, formulas, lists, charts, keep, freeze } } */

import { parseItems, updateItems, renderItem, tidyShow, hiddenCols, lightOf, kindOf } from './items.mjs';

export const emptyLook = () => ({ layout: null, level: 2, show: [], types: null, checks: {}, merged: [], styles: {}, paint: [], rules: [], widths: {}, numbers: {}, formulas: {}, lists: {}, charts: {}, keep: {}, freeze: null });
const lf = s => String(s ?? '').replace(/\r\n?/g, '\n');
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/* ---------- Names and lists inside the hidden block ---------- */
const json = s => JSON.stringify(s).replace(/-->/g, '--\\u003e');
const RESERVED = new Set(['all', 'headings']);
export const q = s => { s = String(s); return s && s === s.trim() && !/[",;>=:\n]|-->/.test(s) && !RESERVED.has(s) ? s : json(s); };
const raw = s => /^"|\n|-->|^\s|\s$/.test(s) || s === '' ? json(s) : s;
export const unq = s => { s = s.trim(); if (s[0] === '"') { const v = JSON.parse(s); if (typeof v === 'string') return v; } return s; };
const unraw = s => { try { return unq(s); } catch { return s.trim(); } };
function split(s, sep) {
  const out = []; let at = 0, inQ = false;
  for (let i = 0; i < s.length; i++) { if (inQ && s[i] === '\\') i++; else if (s[i] === '"') inQ = !inQ; else if (!inQ && s[i] === sep) { out.push(s.slice(at, i)); at = i + 1; } }
  if (inQ) throw Error('a quote mark is missing');
  out.push(s.slice(at)); return out;
}
export function cut(s, sep) {            // the first separator outside quotes; whatever follows is left as it is
  for (let i = 0, inQ = false; i < s.length; i++) { if (inQ && s[i] === '\\') i++; else if (s[i] === '"') inQ = !inQ; else if (!inQ && s[i] === sep) return [s.slice(0, i), s.slice(i + 1)]; }
  throw Error(`“${sep}” is missing`);
}
const names = v => v === 'all' || v === 'headings' ? v : v.map(q).join(', ');
const unnames = s => RESERVED.has(s.trim()) ? s.trim() : split(s, ',').map(unq);
const props = o => Object.entries(o).map(([k, v]) => v === true ? k : `${k} ${q(v)}`).join(', ');
const unprops = s => Object.fromEntries(split(s, ',').map(p => { const m = /^\s*([a-z]+)(?:\s+([\s\S]+?))?\s*$/.exec(p); if (!m) throw Error(`“${p.trim()}” isn't a setting`); return [m[1], m[2] == null ? true : unq(m[2])]; }));

export function renderLook(k) {
  const L = [], each = (o, f) => Object.entries(o).forEach(([n, v]) => L.push(f(n, v)));
  if (k.layout) L.push(`layout: ${k.layout}, heading ${k.level}`);
  for (const s of k.show) if (s.cols.length) L.push(`show ${s.as}${s.down ? ' down' : ''}: ${s.cols.map(q).join(', ')}`);
  if (k.layout && k.types) L.push(`types: ${q(k.types.col)} = ${Object.entries(k.types.as).map(([n, as]) => `${q(n)} as ${as}`).join(', ')}`);
  each(k.checks, (c, v) => `check: ${q(c)} = ${props(v)}`);
  if (k.layout) for (const g of k.merged) L.push(`merge: ${q(g.id)} > ${q(g.col)} = ${g.h} x ${g.w}`);
  each(k.styles, (n, v) => `style ${q(n)}: ${props(v)}`);
  const by = new Map(); for (const p of k.paint) by.set(p.style, [...(by.get(p.style) || []), `${names(p.rows)} > ${names(p.cols)}`]);
  for (const [n, v] of by) L.push(`paint ${q(n)}: ${v.join('; ')}`);
  for (const r of k.rules) L.push(`rule ${q(r.style)}: ${/ (is|over|under|contains) /.test(` ${r.col} `) ? json(r.col) : q(r.col)} ${r.op} ${raw(r.value)}`);
  if (Object.keys(k.widths).length) L.push(`width: ${Object.entries(k.widths).map(([c, n]) => `${q(c)} = ${n}`).join('; ')}`);
  each(k.numbers, (c, v) => `number: ${q(c)} = ${raw(v)}`);
  each(k.formulas, (c, v) => `formula: ${q(c)} = ${raw(v)}`);
  each(k.lists, (c, v) => `list: ${q(c)} = ${v.map(q).join(', ')}`);
  if (k.freeze) L.push(`freeze: ${q(k.freeze).replace(/^"(headings)"$/, '$1')}`);
  each(k.charts, (n, v) => `chart ${q(n)}: ${props(v)}`);
  each(k.keep, (n, v) => `keep ${q(n)}: ${props(v)}`);
  return L.length ? ['<!-- excel', ...L, '-->'] : [];
}

/* Reads the lines between "<!-- excel" and "-->". A line it can't read becomes a fault, never a guess. */
export function parseLook(lines, first = 1) {
  const k = emptyLook(), faults = [];
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    try {
      const [head, rest] = cut(line, ':'), word = /^\s*([a-z]+)\s*/.exec(head)?.[1] || '', name = head.trim().slice(word.length).trim();
      const n = name ? unq(name) : '';
      const pair = () => { const [c, v] = cut(rest, '='); return [unq(c), v.trim()]; };
      if (word === 'layout') { const m = /^\s*items\s*,\s*heading ([1-5])\s*$/.exec(rest); if (!m) throw Error('it should say “items, heading 2”'); k.layout = 'items'; k.level = Number(m[1]); }
      else if (word === 'show' && name) { const m = /^(heading|list|indented|bullets|text|inline|above|section|table|collapsed|hidden)( down)?$/.exec(name); if (!m || m[2] && m[1] !== 'table') throw Error(`“${name}” isn't a way to show a column`); k.show.push({ as: m[1], cols: split(rest, ',').map(unq), ...(m[2] ? { down: true } : {}) }); }
      else if (word === 'types') { const [c, v] = pair(), as = {}; if (v) for (const x of split(v, ',')) { const m = /^([\s\S]+)\s+as\s+(heading|text)\s*$/.exec(x); if (!m) throw Error('each type should end with “as heading” or “as text”'); as[unq(m[1])] = m[2]; } k.types = { col: c, as }; }
      else if (word === 'check') { const [c, v] = pair(); k.checks[c] = unprops(v); }
      else if (word === 'merge') { const [a, v] = cut(rest, '='), [r, c] = cut(a, '>'), m = /^\s*(\d+) x (\d+)\s*$/.exec(v); if (!m) throw Error('it should end like “= 2 x 1”'); k.merged.push({ id: unq(r), col: unq(c), h: +m[1], w: +m[2] }); }
      else if (word === 'style' && n) k.styles[n] = unprops(rest);
      else if (word === 'paint' && n) for (const part of split(rest, ';')) { const [r, c] = cut(part, '>'); k.paint.push({ style: n, rows: unnames(r), cols: unnames(c) }); }
      else if (word === 'rule' && n) { const m = /^\s*("(?:[^"\\]|\\.)*"|[\s\S]+?)\s+(is|over|under|contains)\s+([\s\S]*)$/.exec(rest); if (!m) throw Error('a rule needs a column, then is, over, under or contains, then a value'); k.rules.push({ style: n, col: unq(m[1]), op: m[2], value: unraw(m[3]) }); }
      else if (word === 'width') for (const part of split(rest, ';')) { const [c, v] = cut(part, '='); if (!(Number(v) > 0)) throw Error('a width must be a number'); k.widths[unq(c)] = Number(v); }
      else if (word === 'number') { const [c, v] = pair(); k.numbers[c] = unraw(v); }
      else if (word === 'formula') { const [c, v] = pair(); k.formulas[c] = unraw(v); }
      else if (word === 'list') { const [c, v] = pair(); k.lists[c] = split(v, ',').map(unq); }
      else if (word === 'freeze') k.freeze = unq(rest);
      else if (word === 'chart' && n) k.charts[n] = unprops(rest);
      else if (word === 'keep' && n) k.keep[n] = unprops(rest);
      else throw Error(`“${head.trim()}” isn't something this block can hold`);
    } catch (e) { faults.push({ code: 'look-unreadable', line: first + i, message: `The formatting line “${line.trim().slice(0, 60)}” can't be read: ${e.message}.` }); }
  });
  return { look: k, faults };
}

/* ---------- Table rows ---------- */
export const LEFT = '←', UP = '↑';           // "part of the cell to the left" and "part of the cell above"
const encCell = v => { v = lf(v).trim(); if (v === LEFT) return '&larr;'; if (v === UP) return '&uarr;'; return v.replace(/\|/g, '\\|').replace(/\n/g, '<br>'); };
const decCell = s => { s = s.trim().replace(/\\\|/g, '|').replace(/(^|[^\\])((?:\\\\)*)<br ?\/?>/gi, '$1$2\n').replace(/<br ?\/?>/gi, (m, at, all) => all[at - 1] === '\\' ? m : '\n'); return s === '&larr;' ? LEFT : s === '&uarr;' ? UP : s; };
export function cells(line) {
  let s = line.trim(); if (s[0] === '|') s = s.slice(1);
  const out = []; let at = 0;
  for (let i = 0; i < s.length; i++) { if (s[i] === '\\') i++; else if (s[i] === '|') { out.push(s.slice(at, i)); at = i + 1; } }
  if (s.slice(at).trim()) out.push(s.slice(at)); return out.map(x => x.trim());
}
const row = list => `| ${list.join(' | ')} |`;
const isRule = l => l != null && l.includes('-') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(l);

function rowText(m, r) {
  const over = {}; for (const g of m.merges || []) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.r + y === r && (y || x)) over[g.c + x] = y ? UP : LEFT;
  return row(m.columns.map((c, i) => over[i] || encCell(m.rows[r][c])));
}
export const renderTable = m => [row(m.columns.map(encCell)), row(m.columns.map(() => '---')), ...m.rows.map((_, r) => rowText(m, r))];

/* ---------- Charts drawn from text (optional) ---------- */
/* "shown" on a chart line adds a small Mermaid drawing, which GitHub and many viewers display. We redraw it, so edits inside it are ignored. */
const CHART = /^<!-- chart (.+) -->\s*$/, CHARTEND = /^<!-- \/chart -->\s*$/;
export function stripCharts(lines) { const o = [...lines]; for (let i = 0; i < o.length; i++) if (CHART.test(o[i])) { let j = i; while (j < o.length && !CHARTEND.test(o[j])) j++; if (j < o.length) { for (let k = i; k <= j; k++) o[k] = ''; i = j; } } return o; }
export function chartData(k, m) {
  if (m.look?.types) m = { ...m, rows: m.rows.filter(r => !lightOf(m.look, r)) };
  const pick = c => c && m.columns.includes(c) ? c : null, cat = pick(k.categories) || m.key, vals = (k.values === true || !k.values ? [] : String(k.values).split('+').map(s => s.trim())).filter(pick);
  return { type: /^(bar|line|pie|column)$/.test(k.type) ? k.type : Object.keys(k).find(x => /^(column|bar|line|pie)$/.test(x)) || 'column', title: k.title && k.title !== true ? k.title : '', labels: m.rows.map(r => (r[cat] || '').replace(/[*_~`]/g, '')), series: vals.map(c => ({ name: c, values: m.rows.map(r => parseFloat(String(r[c]).replace(/[,$%]/g, '')) || 0) })), colour: /^#[0-9a-f]{6}$/i.test(k.colour) ? k.colour : '#107C41' };
}
function mermaid(k, m) {
  const d = chartData(k, m), t = s => `"${String(s).replace(/["\n]/g, ' ').replace(/-->/g, '→')}"`; if (!d.series.length) return [];
  if (d.type === 'pie') return ['```mermaid', `pie title ${d.title.replace(/\n/g, ' ')}`, ...d.labels.map((l, i) => `  ${t(l)} : ${Math.max(0, d.series[0].values[i])}`).filter(l => !/ : 0$/.test(l)), '```'];
  return ['```mermaid', `%%{init: {"themeVariables": {"xyChart": {"plotColorPalette": "${d.colour}"}}}}%%`, `xychart-beta${d.type === 'bar' ? ' horizontal' : ''}`, `  title ${t(d.title)}`, `  x-axis [${d.labels.map(t).join(', ')}]`, ...d.series.map(s => `  ${d.type === 'line' ? 'line' : 'bar'} [${s.values.join(', ')}]`), '```'];
}
export function drawCharts(lines, m) {
  const want = new Map(Object.entries(m.look.charts).filter(([, k]) => k.shown).map(([n, k]) => [n.replace(/-->/g, ''), mermaid(k, m)])), out = [];
  for (let i = 0; i < lines.length; i++) { const h = CHART.exec(lines[i]); let j = i; if (h) while (j < lines.length && !CHARTEND.test(lines[j])) j++; if (!h || j >= lines.length) { out.push(lines[i]); continue; } if (want.get(h[1])?.length) { out.push(lines[i], ...want.get(h[1]), '<!-- /chart -->'); want.delete(h[1]); } else while (out.length && !out.at(-1).trim() && !lines[j + 1]?.trim()) out.pop(); i = j; }
  for (const [n, b] of want) if (b.length) { let at = out.findIndex(l => /^<!-- excel\s*$/.test(l)); if (at < 0) at = out.length; out.splice(at, 0, `<!-- chart ${n} -->`, ...b, '<!-- /chart -->', ''); }
  return out;
}

/* ---------- The whole file ---------- */
/* A new file for a sheet. Used by "turn this sheet into Markdown" and when the template changes. */
export function create({ settings, intro = '', outro = '', model: m }) {
  const show = m.look.layout ? tidyShow(m.look.show, m.key) : m.look.show, hide = hiddenCols({ show }), look = { ...m.look, show }, L = ['---', ...Object.entries(settings).map(([k, v]) => `${k}: ${/^["'\s]|\s$| #/.test(v) ? json(v) : v}`), '---', ''];
  const keep = m.columns.filter(c => !hide.includes(c)), at = new Map(m.columns.map((c, i) => [i, keep.indexOf(c)])), merges = (m.merges || []).map(g => ({ ...g, c: at.get(g.c) })).filter(g => g.c >= 0 && (g.w === 1 || keep[g.c + g.w - 1] === m.columns[m.columns.indexOf(keep[g.c]) + g.w - 1])), v = { ...m, columns: keep, merges, look };
  if (intro.trim()) L.push(...lf(intro).trim().split('\n'), '');
  if (look.layout) { look.merged = merges.map(g => ({ id: m.rows[g.r][m.key], col: keep[g.c], h: g.h, w: g.w })); for (const r of m.rows) L.push(...renderItem(look, m.key, r), ''); } else L.push(...renderTable(v), '');
  if (outro.trim()) L.push(...lf(outro).trim().split('\n'), '');
  return drawCharts([...L, ...renderLook(look), ''], v).join('\n');
}
/* The text a person wrote around the rows, kept when a file changes layout. */
export function around(text) { const p = parse(text), s = stripCharts(p.lines); if (p.model.look.layout) { let seen = false, a = [], b = []; for (const q of p.at.pieces) { if (q.stop != null) { seen = true; continue; } (seen ? b : a).push(...s.slice(q.from, q.to)); } return { intro: a.join('\n').trim(), outro: b.join('\n').trim() }; } const st = p.lines[0] === '---' ? p.lines.indexOf('---', 1) + 1 : 0, cutLook = (a, b) => s.slice(a, b).filter((_, i) => p.at.look < 0 || a + i < p.at.look || a + i > p.at.lookEnd).join('\n').trim(); return p.at.top < 0 ? { intro: cutLook(st), outro: '' } : { intro: cutLook(st, p.at.top), outro: cutLook(p.at.end) }; }
/* The same rows and notes, arranged by a different template. */
export function relayout(text, look, rows) { const p = parse(text), n = around(text), cols = look.layout ? tidyShow(look.show, p.model.key).flatMap(s => s.cols) : [...new Set([...p.model.columns, ...hiddenCols(p.model.look)])]; return create({ settings: p.settings, ...n, model: { key: p.model.key, columns: cols, rows: rows || p.model.rows, merges: look.layout || p.model.look.layout ? [] : p.model.merges, look } }); }

export function parse(text) {
  const lines = lf(text).split('\n'), faults = [], settings = {}; let i = 0;
  const bad = (code, line, message, more) => faults.push({ code, line, message, ...more });
  if (lines[0] === '---') { const e = lines.indexOf('---', 1); if (e > 0) { for (const l of lines.slice(1, e)) { const m = /^([a-z]+):\s*(.*)$/.exec(l); if (m) settings[m[1]] = m[2].trim().replace(/^"(.*)"$/, '$1'); } i = e + 1; } }
  const key = settings.id || 'ID'; { const a = lines.findIndex(l => /^<!-- excel\s*$/.test(l)), b = a < 0 ? -1 : lines.findIndex((l, n) => n > a && l.includes('-->')); if (b > 0 && lines.slice(a, b).some(l => /^layout:\s*items/.test(l))) { for (let n = i, f = null; n < lines.length; n++) { const x = /^ {0,3}(`{3,}|~{3,})/.exec(lines[n]); if (x) { if (!f) f = x[1]; else if (x[1][0] === f[0] && x[1].length >= f.length) f = null; } else if (!f && /^(<{7}|={7}|>{7})( |$)/.test(lines[n])) bad('merge-marks', n + 1, 'This file still has unfinished merge marks from Git.'); } return parseItems(text, { settings, lines, start: i, lookAt: a, lookEnd: b, key, faults }); } }
  let fence = null, top = -1, lookAt = -1, lookEnd = -1, inNote = false;
  for (let n = i; n < lines.length; n++) {
    const l = lines[n]; if (/^(<{7}|={7}|>{7})( |$)/.test(l) && !fence) bad('merge-marks', n + 1, 'This file still has unfinished merge marks from Git.');
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(l); if (f && !inNote) { if (!fence) fence = f[1]; else if (f[1][0] === fence[0] && f[1].length >= fence.length) fence = null; continue; }
    if (fence) continue;
    if (inNote) { if (l.includes('-->')) { if (lookAt >= 0 && lookEnd < 0) lookEnd = n; inNote = false; } continue; }
    if (/^<!-- excel\s*$/.test(l)) { if (lookAt >= 0) bad('look-twice', n + 1, 'There are two formatting blocks. Keep one.'); else lookAt = n; inNote = true; continue; }
    if (/^\s*<!--/.test(l) && !l.includes('-->')) { inNote = true; continue; }
    if (top < 0 && isRule(lines[n + 1]) && cells(l).includes(key) && cells(l).length === cells(lines[n + 1]).length) top = n;
  }
  const model = { key, columns: [], rows: [], merges: [], look: emptyLook() }, at = { top, end: top, look: lookAt, lookEnd, rows: [] };
  if (top < 0) bad('no-table', i + 1, `No table with a “${key}” column was found.`);
  else {
    model.columns = cells(lines[top]).map(decCell); let n = top + 2;
    model.columns.forEach((c, j) => { if (model.columns.indexOf(c) !== j) bad('column-twice', top + 1, `Two columns are called “${c}”.`); });
    const marks = [];
    for (; n < lines.length && lines[n].trim() && !/^\s*(<!--|#{1,6} |`{3}|~{3}|>)/.test(lines[n]); n++) {
      const c = cells(lines[n]), id = decCell(c[model.columns.indexOf(key)] || ''), v = {};
      if (c.length !== model.columns.length) bad('cell-count', n + 1, `This row has ${c.length} cells and the table has ${model.columns.length} columns. A “|” inside a cell must be written “\\|”.`, { id });
      model.columns.forEach((name, j) => { v[name] = c[j] === LEFT || c[j] === UP ? '' : decCell(c[j] ?? ''); });
      marks.push(model.columns.map((_, j) => c[j] === LEFT ? LEFT : c[j] === UP ? UP : '')); model.rows.push(v); at.rows.push(n);
    }
    at.end = n;
    const used = marks.map(m => m.map(() => false));
    for (let r = 0; r < marks.length; r++) for (let c = 0; c < model.columns.length; c++) {
      if (marks[r][c]) continue;
      let w = 1, h = 1; while (marks[r][c + w] === LEFT) w++;
      while (marks[r + h] && Array.from({ length: w }, (_, x) => marks[r + h][c + x]).every(x => x === UP)) h++;
      if (w > 1 || h > 1) { model.merges.push({ r, c, h, w }); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) used[r + y][c + x] = true; }
    }
    marks.forEach((m, r) => m.forEach((x, c) => { if (x && !used[r][c]) bad('merge-broken', at.rows[r] + 1, `“${x}” in “${model.columns[c]}” doesn't join onto a cell. Merged cells must make a full rectangle.`, { id: model.rows[r][key], col: model.columns[c] }); }));
  }
  if (lookAt >= 0) { if (lookEnd < 0) bad('look-open', lookAt + 1, 'The formatting block has no closing “-->”, so everything after it is hidden.'); else { const p = parseLook(lines.slice(lookAt + 1, lookEnd), lookAt + 2); model.look = p.look; faults.push(...p.faults); } }
  return { settings, model, faults, lines, at };
}

/* Puts a changed model back into the file. Rows that mean the same keep their exact characters, and so does everything around the table. */
export function update(text, m) {
  const p = parse(text), old = p.model, L = p.lines, nl = /\r\n/.test(text) ? '\r\n' : '\n'; if (old.look.layout) return drawCharts(updateItems(p, m), m).join(nl); if (p.at.top < 0) return text;
  const heads = JSON.stringify(old.columns) === JSON.stringify(m.columns), was = new Map(old.rows.map((r, i) => [r[old.key], i]));
  const table = heads ? L.slice(p.at.top, p.at.top + 2) : renderTable({ ...m, rows: [] });
  m.rows.forEach((r, i) => { const o = was.get(r[m.key]), t = rowText(m, i); table.push(heads && o != null && rowText(old, o) === t ? L[p.at.rows[o]] : t); });
  const had = p.at.look >= 0 && p.at.lookEnd > p.at.look, sameLook = had && renderLook(old.look).join('\n') === renderLook(m.look).join('\n');
  const look = sameLook ? L.slice(p.at.look, p.at.lookEnd + 1) : renderLook(m.look);
  let out;
  if (had && p.at.look > p.at.end) out = [...L.slice(0, p.at.top), ...table, ...L.slice(p.at.end, p.at.look), ...look, ...L.slice(p.at.lookEnd + 1)];
  else if (had) out = [...L.slice(0, p.at.look), ...look, ...L.slice(p.at.lookEnd + 1, p.at.top), ...table, ...L.slice(p.at.end)];
  else out = [...L.slice(0, p.at.top), ...table, ...(look.length ? ['', ...look] : []), ...L.slice(p.at.end)];
  return drawCharts(out, m).join(nl);
}

/* Which style each cell ends up with: rules win over paint, later lines win over earlier ones. */
export function styleOf(m, r, col) {
  const id = r < 0 ? null : m.rows[r][m.key], hit = [], k = m.look;
  for (const p of k.paint) if ((p.cols === 'all' || p.cols.includes(col)) && (r < 0 ? p.rows === 'headings' : p.rows === 'all' || (Array.isArray(p.rows) && p.rows.includes(id)))) hit.push(p.style);
  if (r >= 0) for (const x of k.rules) { const v = (m.rows[r][x.col] ?? '').replace(/[*_~`]/g, '').trim(), n = parseFloat(v), t = parseFloat(x.value); if (x.col === col && (x.op === 'is' ? v === x.value : x.op === 'contains' ? v.includes(x.value) : x.op === 'over' ? n > t : n < t)) hit.push(x.style); }
  return Object.assign({}, ...hit.map(s => has(k.styles, s) ? k.styles[s] : {}));
}
/* One value changed in the text. */
export function setValue(text, id, col, md) { const m = parse(text).model, r = m.rows.find(x => x[m.key] === id); if (!r) return text; const as = kindOf(m.look, col); r[col] = ['text', 'inline', 'above', 'section', 'collapsed', 'bullets'].includes(as) ? md : md.trim(); return update(text, m); }
