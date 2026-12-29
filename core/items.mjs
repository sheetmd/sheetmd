/* The item layout: each row of the sheet becomes a small section, arranged by the sheet's template.
   The template lives in the hidden block of the same file, so the file explains itself. See docs/TEMPLATE.md.

   layout: items, heading 2
   show heading: ID, Title
   show list: Owner, Status
   show above: Description
   types: Type = Heading as heading, Note as text

   A row whose type is "heading" or "text" is written on its own, between two hidden lines that hold its ID and type. */
import { parseLook, renderLook, stripCharts, q, cut, unq } from './table.mjs';
const lf = s => String(s ?? '').replace(/\r\n?/g, '\n'), reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const KINDS = [
  ['heading', 'Heading', 'Joined into the heading, after the ID'],
  ['list', 'List item', 'A dot point: Owner: Ana'],
  ['indented', 'Indented list item', 'A dot point tucked under the one above'],
  ['bullets', 'Dot point for each line', 'Each line in the cell becomes its own dot point'],
  ['text', 'Plain text', 'Paragraphs with no label. One column only'],
  ['inline', 'Text after its name', 'The name in bold, then the text on the same line'],
  ['above', 'Text below its name', 'The name in bold on its own line, then paragraphs'],
  ['section', 'Text under its own heading', 'A small heading, then paragraphs'],
  ['table', 'Small table', 'Side by side with the columns next to it. Names above the values, or beside them'],
  ['collapsed', 'Collapsible section', 'Hidden until someone opens it'],
  ['hidden', 'Not shown', 'Stays in the sheet only, and is named in the file'],
];
const LISTY = ['list', 'indented', 'bullets'], NAMED = ['inline', 'above'], FREE = ['text', ...NAMED, 'section', 'collapsed'];
export const kindOf = (look, col) => look.show.find(s => s.cols.includes(col))?.as;
/* Rows that aren't full records: a heading, or a paragraph. Returns 'heading', 'text' or null. */
export const lightOf = (look, r) => (look.types && look.layout && r && look.types.as[String(r[look.types.col] ?? '').trim()]) || null;
/* The one column such a row shows. */
export const lightCol = (look, key, as) => { const head = look.show.filter(s => s.as === 'heading').flatMap(s => s.cols).find(c => c !== key), free = look.show.filter(s => FREE.includes(s.as)).flatMap(s => s.cols), text = free.find(c => /desc|text|wording|detail/i.test(c)) || free[0]; return as === 'heading' ? head || text : text || head; };
export const hiddenCols = look => look.show.filter(s => s.as === 'hidden').flatMap(s => s.cols);
/* Puts a template in an order that can always be read back: the ID first in the heading, and unlabelled text before labelled text. */
export function tidyShow(show, key) {
  const flat = show.flatMap((s, g) => s.cols.map(col => ({ as: col === key ? 'heading' : s.as, col, g: s.as === 'table' && col !== key ? g : -1, down: s.down }))), seen = new Set(); let text = false;
  const list = flat.filter(x => !seen.has(x.col) && seen.add(x.col)).map(x => x.as === 'text' ? text ? { ...x, as: 'section' } : (text = true, x) : x);
  if (!seen.has(key)) list.unshift({ as: 'heading', col: key });
  const rank = x => x.as === 'heading' ? x.col === key ? 0 : 1 : x.as === 'hidden' ? 9 : 5, body = list.filter(x => rank(x) === 5), at = body.findIndex(x => x.as === 'text'), sec = body.findIndex(x => x.as === 'section' || NAMED.includes(x.as));
  if (at >= 0 && sec >= 0 && sec < at) body.splice(sec, 0, body.splice(at, 1)[0]);
  /* Columns share a small table when they were put in the same one. Another table straight after it is the next row. */
  const out = []; let g = null; for (const x of [...list.filter(x => rank(x) === 0), ...list.filter(x => rank(x) === 1), ...body, ...list.filter(x => rank(x) === 9)]) { if (out.at(-1)?.as === x.as && g === x.g) out.at(-1).cols.push(x.col); else out.push({ as: x.as, cols: [x.col], ...(x.as === 'table' && x.down ? { down: true } : {}) }); g = x.g; }
  return out;
}

/* ---------- Writing ---------- */
const one = v => lf(v).trim().replace(/\n/g, '<br>');
const headVal = (v, last) => { v = one(v); return last ? v : v.replace(/—/g, '&mdash;'); };
const barCell = v => one(v).replace(/\|/g, '\\|');
const bars = l => { let s = l.trim(); if (s[0] === '|') s = s.slice(1); const o = []; let at = 0; for (let i = 0; i < s.length; i++) { if (s[i] === '\\') i++; else if (s[i] === '|') { o.push(s.slice(at, i)); at = i + 1; } } if (s.slice(at).trim()) o.push(s.slice(at)); return o.map(x => x.trim()); };
const unBr = s => s.replace(/(^|[^\\])((?:\\\\)*)<br ?\/?>/gi, '$1$2\n').replace(/<br ?\/?>/gi, (m, at, all) => all[at - 1] === '\\' ? m : '\n');
const names = l => l.map(reEsc).sort((a, b) => b.length - a.length).join('|') || '(?!)';

/* The lines that mean something to us. The same line inside someone's wording gets a backslash, so it can't be mistaken. */
function marks(look) {
  const n = look.level, by = k => look.show.filter(s => k.includes(s.as)).flatMap(s => s.cols), T = look.show.filter(s => s.as === 'table'), tbl = T.filter(s => !s.down).flatMap(s => s.cols), downs = T.filter(s => s.down).flatMap(s => s.cols), lone = T.filter(s => !s.down && s.cols.length === 1).map(s => s.cols[0]), dh = tbl.includes('Field') && tbl.includes('Value') ? ['Field name', 'Its value'] : ['Field', 'Value'];
  const list = RegExp(`^(\\s*)[-*+][ \\t]+(?:\\*\\*|__)?(${names(by(LISTY))})(?:[ \\t]*:(?:\\*\\*|__)|(?:\\*\\*|__)?[ \\t]*:)[ \\t]?(.*)$`, 'i'), sec = RegExp(`^#{${n + 1},6}[ \\t]+(${names(by(['section']))})[ \\t]*$`, 'i'), named = RegExp(`^(?:\\*\\*|__)(${names(by(NAMED))})(?::(?:\\*\\*|__)|(?:\\*\\*|__)[ \\t]*:)[ \\t]*(.*)$`, 'i');
  const unbar = c => unBr(c.replace(/\\\|/g, '|')), isTbl = l => { if (!tbl.length || !l.includes('|')) return false; const b = bars(l).map(unbar); return (b.length > 1 || b.length === 1 && lone.includes(b[0])) && b.every(c => tbl.includes(c)); }, isDown = l => downs.length > 0 && l.includes('|') && bars(l).join('|').toLowerCase() === dh.join('|').toLowerCase();
  const mine = l => RegExp(`^#{1,${n}}(?:[ \\t]|$)`).test(l) || list.test(l) || sec.test(l) || named.test(l) || isTbl(l) || isDown(l) || /^<\/?details>\s*$/i.test(l) || /^<!-- (end|excel|chart|row)\b/.test(l);
  return { n, by, tbl, downs, dh, list, sec, named, isTbl, isDown, unbar, mine };
}
const fences = lines => { let f = null; const inside = lines.map(l => { const m = /^ {0,3}(`{3,}|~{3,})/.exec(l); if (m) { if (!f) { f = m[1]; return true; } if (m[1][0] === f[0] && m[1].length >= f.length) f = null; return true; } return !!f; }); return { inside, open: !!f }; };
const guard = (M, v) => { let L = lf(v).replace(/^(?:[ \t]*\n)+/, '').trimEnd().split('\n'), f = fences(L); if (f.open) { L = L.map(l => l.replace(/^( {0,3})(\\*)(?=`{3}|~{3})/, '$1$2\\')); f = fences(L); } return L.map((l, i) => !f.inside[i] && M.mine(l.replace(/^\\+/, '')) ? '\\' + l : l); };
const unguard = (M, L) => { while (L.length && !L[0].trim()) L.shift(); while (L.length && !L.at(-1).trim()) L.pop(); const f = fences(L); L = L.map((l, i) => !f.inside[i] && l[0] === '\\' && M.mine(l.replace(/^\\+/, '')) ? l.slice(1) : l); return L.map(l => l.replace(/^( {0,3})\\(?=\\*(?:`{3}|~{3}))/, '$1')).join('\n'); };

/* Can this line follow a name on the same line, and still mean the same? */
const sits = l => !!l && !/^\s*([-*+](\s|$)|\d+[.)](\s|$)|#{1,6}(\s|$)|`{3}|~{3}|>|\||<|[-*_=]{3,}\s*$)|^ {4}/.test(l);
const ROW = /^<!-- row (.+) -->\s*$/;
export function renderItem(look, key, r, M = marks(look)) {
  const as = lightOf(look, r), one1 = as && lightCol(look, key, as); if (one1) return [`<!-- row ${q(r[key])}: ${q(String(r[look.types.col]).trim())} -->`, ...(as === 'heading' ? [`${'#'.repeat(Math.max(1, M.n - 1))} ${one(r[one1])}`.trimEnd()] : guard(M, r[one1])), `<!-- end ${one(r[key]).replace(/-->/g, '')} -->`];
  const head = look.show.filter(s => s.as === 'heading').flatMap(s => s.cols), out = [], gap = () => { if (out.length && out.at(-1) !== '') out.push(''); };
  let h = head.map((c, i) => headVal(r[c], i === head.length - 1)); while (h.length > 1 && !h.at(-1)) h.pop(); out.push(`${'#'.repeat(M.n)} ${h.join(' — ')}`.trimEnd()); let was = '';
  for (const s of look.show) {
    if (s.as === 'heading' || s.as === 'hidden') continue;
    if (!(LISTY.includes(s.as) && LISTY.includes(was))) gap();
    if (s.as === 'table' && s.down) out.push(`| ${M.dh.join(' | ')} |`, '| --- | --- |', ...s.cols.map(c => `| ${barCell(c)} | ${barCell(r[c])} |`));
    else if (s.as === 'table') out.push(`| ${s.cols.map(barCell).join(' | ')} |`, `| ${s.cols.map(() => '---').join(' | ')} |`, `| ${s.cols.map(c => barCell(r[c])).join(' | ')} |`);
    else for (const c of s.cols) {
      if (s.as === 'list') out.push(`- **${c}:** ${one(r[c])}`.trimEnd()); else if (s.as === 'indented') out.push(`${LISTY.includes(was) ? '  ' : ''}- **${c}:** ${one(r[c])}`.trimEnd());
      else if (s.as === 'bullets') out.push(`- **${c}:**`, ...(lf(r[c]).trim() ? lf(r[c]).trim().split('\n').map(l => `  - ${l}`.trimEnd()) : []));
      else if (lf(r[c]).trim() && NAMED.includes(s.as)) { gap(); const g = guard(M, r[c]); if (s.as === 'inline' && sits(g[0])) out.push(`**${c}:** ${g[0].trim()}`, ...g.slice(1)); else out.push(`**${c}:**`, '', ...g); }
      else if (lf(r[c]).trim()) { gap(); if (s.as === 'section') out.push(`${'#'.repeat(M.n + 1)} ${c}`, ''); if (s.as === 'collapsed') out.push('<details>', `<summary>${c}</summary>`, ''); out.push(...guard(M, r[c])); if (s.as === 'collapsed') out.push('', '</details>'); }
    }
    was = s.as;
  }
  gap(); out.push(`<!-- end ${one(r[key]).replace(/-->/g, '')} -->`); return out;
}

/* ---------- Reading ---------- */
/* A heading or a paragraph that is a row of its own. Columns it doesn't show are left out, never treated as blank. */
function readLight(look, M, key, lines, first) {
  const v = {}, faults = [], where = {}, bad = (code, i, message) => faults.push({ code, line: first + i, message }); let id = '', type = '';
  try { const [a, b] = cut(ROW.exec(lines[0])[1], ':'); id = unq(a); type = unq(b); } catch { bad('row-line', 0, 'This hidden row line can’t be read. It should say the row’s ID, then its type.'); return { v: { [key]: '' }, faults, where }; }
  const as = look.types?.as[type], c = as && lightCol(look, key, as); v[key] = id; if (!c) { bad('type-unknown', 0, `“${type}” isn’t one of this sheet’s types for headings and text.`); return { v, faults, where }; } v[look.types.col] = type; where[c] = first + 1;
  if (as === 'text') { v[c] = unguard(M, lines.slice(1)); return { v, faults, where }; }
  const L = lines.slice(1).filter(l => l.trim()), m = /^#{1,6}(?:[ \t]+(.*))?$/.exec(L[0] || ''); if (!m || L.length > 1) bad('row-line', 1, `${id} is a heading, so it needs exactly one heading line.`); v[c] = unBr(m?.[1] || '').trim(); return { v, faults, where };
}
/* Reads one item. lines[0] is its heading. A line that fits nowhere becomes a fault, never a guess. */
function readItem(look, M, lines, first) {
  const v = {}, faults = [], where = {}, head = look.show.filter(s => s.as === 'heading').flatMap(s => s.cols), all = look.show.filter(s => s.as !== 'hidden').flatMap(s => s.cols), canon = new Map(all.map(c => [c.toLowerCase(), c]));
  const parts = lines[0].replace(/^#+[ \t]*/, '').split(/ [—–] /); head.forEach((c, i) => { v[c] = unBr((i === head.length - 1 ? parts.slice(i).join(' — ') : parts[i]) ?? '').replace(/&mdash;/g, '—').trim(); where[c] = first; });
  const text = M.by(['text'])[0], got = {}, bad = (code, i, message, col) => faults.push({ code, line: first + i, message, ...(col ? { col } : {}) }), id = parts[0].trim();
  let cur = text, bullets = null, f = null;
  const take = (c, i) => { if (c in got || c in v) { bad('field-twice', i, `${id} has “${c}” twice, so it isn't clear which one is meant.`, c); return false; } where[c] = first + i; return true; };
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i]; let m; const fm = /^ {0,3}(`{3,}|~{3,})/.exec(l);
    if (f || fm) { if (cur) (got[cur] ||= []).push(l); else bad('stray', i, `This line doesn't belong to any column of ${id}.`); if (!f) f = fm[1]; else if (fm && fm[1][0] === f[0] && fm[1].length >= f.length) f = null; bullets = null; continue; }
    if ((m = M.list.exec(l)) && canon.has(m[2].toLowerCase())) { const c = canon.get(m[2].toLowerCase()), b = look.show.find(s => s.as === 'bullets' && s.cols.includes(c)); if (take(c, i)) v[c] = unBr(m[3]).trim(); bullets = b ? c : null; cur = text; continue; }
    if (bullets && (m = /^\s+[-*+](?:[ \t](.*))?$/.exec(l))) { v[bullets] += (v[bullets] || where['+' + bullets] ? '\n' : '') + (m[1] || '').trimEnd(); where['+' + bullets] = 1; continue; }
    if (l.trim()) bullets = null;
    if ((m = M.sec.exec(l))) { const c = canon.get(m[1].toLowerCase()); cur = take(c, i) ? c : '\0'; got[cur] ||= []; continue; }
    if ((m = M.named.exec(l))) { const c = canon.get(m[1].toLowerCase()); cur = take(c, i) ? c : '\0'; got[cur] ||= []; if (m[2].trim()) got[cur].push(m[2]); continue; }
    if (M.isDown(l) && /^\s*\|?\s*:?-+/.test(lines[i + 1] || '')) { let k = i + 2; for (; k < lines.length && lines[k].trim().startsWith('|'); k++) { const [n, x = ''] = bars(lines[k]).map(M.unbar), c = canon.get((n || '').toLowerCase()); if (!c || !M.downs.includes(c)) bad('stray', k, `“${n}” isn't a column in this table.`); else if (take(c, k)) v[c] = x.trim(); } i = k - 1; cur = text; continue; }
    if (/^<details>\s*$/i.test(l) && (m = /^<summary>(.*)<\/summary>\s*$/i.exec(lines[i + 1] || '')) && M.by(['collapsed']).includes(canon.get(m[1].trim().toLowerCase()))) { const c = canon.get(m[1].trim().toLowerCase()), end = (() => { let ff = null; for (let k = i + 2; k < lines.length; k++) { const x = /^ {0,3}(`{3,}|~{3,})/.exec(lines[k]); if (x) { if (!ff) ff = x[1]; else if (x[1][0] === ff[0] && x[1].length >= ff.length) ff = null; } else if (!ff && /^<\/details>\s*$/i.test(lines[k])) return k; } return -1; })(); if (end < 0) { bad('details-open', i, `The collapsible section “${c}” has no closing “</details>” line.`, c); break; } if (take(c, i)) got[c] = lines.slice(i + 2, end); i = end; cur = text; continue; }
    if (M.isTbl(l) && /^\s*\|?\s*:?-+/.test(lines[i + 1] || '')) { const h = bars(l).map(c => unBr(c.replace(/\\\|/g, '|'))); let k = i + 2; const rows = []; while (k < lines.length && lines[k].trim().startsWith('|')) rows.push(lines[k++]);
      if (rows.length !== 1) bad('item-table', i, `The table in ${id} needs exactly one row of values. It has ${rows.length}.`); const c = bars(rows[0] || ''); if (rows.length && c.length !== h.length) bad('cell-count', i + 2, `This row has ${c.length} cells and the table has ${h.length} columns. A “|” inside a cell must be written “\\|”.`);
      h.forEach((n, j) => { if (take(n, i + 2)) v[n] = unBr((c[j] ?? '').replace(/\\\|/g, '|')).trim(); }); i = k - 1; cur = text; continue; }
    if (cur && cur !== '\0') { if (cur === text && l.trim() && !(cur in where)) where[cur] = first + i; (got[cur] ||= []).push(l); } else if (l.trim() && cur !== '\0') bad('stray', i, `This line doesn't belong to any column of ${id}. The template has no plain text column.`);
  }
  for (const [c, L] of Object.entries(got)) if (c !== '\0') v[c] = unguard(M, L);
  for (const c of all) if (!(c in v)) { v[c] = ''; if (!FREE.includes(kindOf(look, c))) bad('field-missing', 0, `The “${c}” line is missing from ${id}.`, c); }
  return { v, faults, where };
}
const isField = M => l => M.list.test(l) || M.sec.test(l) || M.named.test(l) || M.isTbl(l) || M.isDown(l) || /^<details>\s*$/i.test(l);

/* Splits a file into items and the notes around them. */
function pieces(look, M, lines, from, to, loose) {
  const out = [], headAt = RegExp(`^#{1,${M.n}}(?:[ \\t]|$)`), exact = RegExp(`^#{${M.n}}[ \\t]+\\S`), field = isField(M); const inside = fences(lines).inside; let note = null;
  const addNote = i => { if (!note) out.push(note = { from: i }); note.to = i + 1; };
  for (let i = from; i < to;) {
    if (!inside[i] && ROW.test(lines[i])) { let j = i + 1; while (j < to && (inside[j] || !/^<!-- (end|row)\b.*-->\s*$/.test(lines[j]))) j++; const shut = j < to && /^<!-- end/.test(lines[j]); note = null; out.push({ from: i, to: shut ? j + 1 : j, stop: j, closed: shut, light: true }); i = out.at(-1).to; continue; }
    if (inside[i] || !exact.test(lines[i])) { addNote(i++); continue; }
    let j = i + 1, end = -1, any = loose; while (j < to && (inside[j] || !headAt.test(lines[j]) && !ROW.test(lines[j]))) { if (!inside[j]) { if (/^<!-- end\b.*-->\s*$/.test(lines[j])) { end = j; break; } if (field(lines[j])) any = true; } j++; }
    if (end < 0 && !any) { while (i < j) addNote(i++); continue; }
    note = null; out.push({ from: i, to: end < 0 ? j : end + 1, stop: end < 0 ? j : end, closed: end >= 0 }); i = out.at(-1).to;
  }
  return out;
}
export function parseItems(text, ctx) {
  const { settings, lines, start, lookAt, lookEnd, key, faults } = ctx, bad = (code, line, message, more) => faults.push({ code, line, message, ...more });
  const L = parseLook(lines.slice(lookAt + 1, lookEnd), lookAt + 2), look = L.look; faults.push(...L.faults); look.show = tidyShow(look.show, key);
  const M = marks(look), cols = look.show.filter(s => s.as !== 'hidden').flatMap(s => s.cols), model = { key, columns: cols, rows: [], merges: [], look }, clean = stripCharts(lines), at = { top: -1, end: start, look: lookAt, lookEnd, rows: [], cols: [], pieces: [] };
  const segs = lookAt >= 0 ? [[start, lookAt], [lookEnd + 1, lines.length]] : [[start, lines.length]];
  for (const [a, b] of segs) for (const p of pieces(look, M, clean, a, b)) { at.pieces.push(p); if (p.stop == null) continue;
    const r = p.light ? readLight(look, M, key, lines.slice(p.from, p.stop), p.from + 1) : readItem(look, M, lines.slice(p.from, p.stop), p.from + 1), id = r.v[key]; p.row = model.rows.length; if (at.top < 0) at.top = p.from; at.end = p.to;
    if (!p.closed) bad('end-missing', p.from + 1, `${id} has no closing line. Add “<!-- end ${id} -->” after it, so notes below it aren't mistaken for its wording.`, { id });
    for (const f of r.faults) bad(f.code, f.line, f.message, { id, ...(f.col ? { col: f.col } : {}) }); model.rows.push(r.v); at.rows.push(p.from); at.cols.push(r.where); }
  const idx = new Map(model.rows.map((r, i) => [r[key], i]));
  for (const g of look.merged) { const r = idx.get(g.id), c = cols.indexOf(g.col); if (r != null && c >= 0) model.merges.push({ r, c, h: g.h, w: g.w }); }
  return { settings, model, faults, lines, at };
}
const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/* Puts a changed model back. Items that mean the same keep their exact characters. Notes stay where they are. */
export function updateItems(p, m) {
  const L = p.lines, old = p.model, look = { ...m.look, show: tidyShow(m.look.show, m.key) }, M = marks(look), M0 = marks(old.look), was = new Map(old.rows.map((r, i) => [r[old.key], i])), byId = new Map(m.rows.map(r => [r[m.key], r]));
  look.merged = (m.merges || []).filter(g => m.rows[g.r]).map(g => ({ id: m.rows[g.r][m.key], col: m.columns[g.c], h: g.h, w: g.w }));
  const item = id => { const o = was.get(id), n = renderItem(look, m.key, byId.get(id), M); if (o != null && eq(renderItem(old.look, old.key, old.rows[o], M0), n)) { const q = p.at.pieces.find(q => q.row === o); return L.slice(q.from, q.to); } return n; };
  const segs = p.at.pieces.map(q => ({ ...q, raw: L.slice(q.from, q.to) })); if (p.at.look >= 0) segs.push({ from: p.at.look, look: true, raw: renderLook(old.look).join('\n') === renderLook(look).join('\n') ? L.slice(p.at.look, p.at.lookEnd + 1) : renderLook(look) }); segs.sort((x, y) => x.from - y.from);
  const ids = m.rows.map(r => r[m.key]), kept = ids.filter(id => was.has(id)), fresh = new Map(); let prev = null, k = 0;
  for (const id of ids) { if (was.has(id)) prev = id; else fresh.set(prev, [...(fresh.get(prev) || []), id]); }
  const out = L.slice(0, segs[0]?.from ?? L.length); let gone = false, first = true;
  const trim = () => { while (out.length && !out.at(-1).trim()) out.pop(); }, add = ls => { trim(); if (out.length) out.push(''); out.push(...ls); gone = true; }, news = at => (fresh.get(at) || []).forEach(id => add(item(id)));
  for (const s of segs) {
    if (s.row == null) { if (gone && !s.look) { trim(); if (s.raw[0]?.trim()) out.push(''); } if (s.look) { if (first && !kept.length) { news(null); first = false; } if (gone && out.at(-1)?.trim()) out.push(''); } out.push(...s.raw); gone = !!s.look; continue; }
    if (first) { news(null); first = false; }
    if (!byId.has(old.rows[s.row][old.key]) || k >= kept.length) { gone = true; continue; }
    if (gone) { trim(); if (out.length) out.push(''); } const id = kept[k++]; out.push(...item(id)); gone = false; news(id);
  }
  if (first) news(null);
  if (gone && out.at(-1)?.trim()) out.push(''); return out;
}

/* ---------- From any Markdown to a sheet ("vice versa") ---------- */
/* Works out a template from a file nobody prepared: the heading that repeats, the labelled dot points, the small tables. */
export function infer(text) {
  let L = lf(text).split('\n'), start = 0; if (L[0] === '---') { const e = L.indexOf('---', 1); if (e > 0) start = e + 1; }
  const inside = fences(L).inside, heads = L.map((l, i) => !inside[i] && i >= start && /^(#{1,6})[ \t]+\S/.exec(l)?.[1].length || 0), lab = /^(\s*)[-*+][ \t]+(?:\*\*|__)?([^:*_`\n]{1,40}?)(?:[ \t]*:(?:\*\*|__)|(?:\*\*|__)?[ \t]*:)(?:[ \t]+(.*))?$/;
  let level = 0, best = 1; for (let n = 1; n < 6; n++) { const k = heads.filter(h => h === n).length; if (k > best) { best = k; level = n; } } if (!level) return null;
  const show = [], count = new Map(), bold = /^(?:\*\*|__)([^*_:`\n]{1,40})(?::(?:\*\*|__)|(?:\*\*|__)[ \t]*:)[ \t]*(.*)$/, tally = (c, as) => { const k = c.toLowerCase(), x = count.get(k) || { col: c, as, n: 0 }; x.n++; count.set(k, x); };
  let items = 0, idLike = 0; for (let i = start; i < L.length; i++) { if (inside[i]) continue; const l = L[i]; let m;
    if (heads[i] === level) { items++; if (/^#+[ \t]+(?:[A-Za-z][\w]*[-.]?\d+|\d+(?:\.\d+)*)(?:\s*[—–:-]\s+|\s+|$)/.test(l)) idLike++; } else if (!items) continue; else if (heads[i] === level + 1) tally(l.replace(/^#+[ \t]+/, '').trim(), 'section');
    else if ((m = bold.exec(l))) tally(m[1].trim(), m[2].trim() ? 'inline' : 'above');
    else if ((m = lab.exec(l))) tally(m[2].trim(), !m[3] && /^\s+[-*+]\s/.test(L[i + 1] || '') ? 'bullets' : m[1].length ? 'indented' : 'list');
    else if ((m = /^<summary>(.*)<\/summary>/i.exec(l))) tally(m[1].trim(), 'collapsed');
    else if (l.includes('|') && /^\s*\|?\s*:?-+/.test(L[i + 1] || '') && !/^\s*\|/.test(L[i + 3] || '')) { bars(l).forEach(c => tally(c, 'table')); i += 2; } }
  const often = [...count.values()].filter(x => x.n >= Math.max(1, items / 3)), key = 'ID', hasId = idLike > items / 2; show.push({ as: 'heading', cols: [key, 'Title'] });
  const order = k => often.filter(x => k.includes(x.as)), push = x => show.push({ as: x.as, cols: [x.col] }); order(LISTY).forEach(push); show.push({ as: 'text', cols: ['Text'] }); const tables = order(['table']).map(x => x.col); if (tables.length) show.push({ as: 'table', cols: tables }); order(['inline', 'above', 'section', 'collapsed']).forEach(push);
  const look = { level, show: tidyShow(show, key) }, M = marks(look), rows = []; let auto = 0; const pcs = pieces(look, M, L, start, L.length, true), intro = pcs[0]?.stop == null && pcs[0] ? L.slice(pcs[0].from, pcs[0].to) : [];
  for (const p of pcs) { if (p.stop == null) continue; const x = L.slice(p.from, p.stop); let h = x[0].replace(/^#+[ \t]+/, ''); const m = hasId && /^((?:[A-Za-z]\w*[-.]?)?\d[\w.]*)(?:\s*[—–:-]\s+|\s+|$)(.*)$/.exec(h); x[0] = `${'#'.repeat(level)} ${m ? m[1] : `N-${String(++auto).padStart(2, '0')}`} — ${m ? m[2] : h}`; const r = readItem(look, M, x, 1); rows.push(r.v); }
  return { key, columns: look.show.flatMap(s => s.cols), rows, level, show: look.show, intro: intro.join('\n').trim() };
}
