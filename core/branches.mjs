/* Brings two branches of one linked workbook together, row by row. See spec/GIT.md.
   Git can't join two .xlsx files. But a workbook holds its linked rows as they were last agreed, so the rows can be compared three ways: before the branches split, ours, and theirs.
   One branch's workbook is kept as it is, and the other's row changes are put into it. So anything else in a workbook (colours, charts, other sheets) may have changed on one branch only.
   If it changed on both, this stops and says what. Pure: it takes and returns bytes. */
import { xml, Book, patch, arrange, NS, LEGACY_NS } from './xlsx.mjs';
import { parse, around, renderLook } from './table.mjs';
import { FileHost, MemFs } from './files.mjs';
import { undress, dress, stampOf } from './vault.mjs';
import { joinNotes } from './notes.mjs';
import { reconcile, same } from './merge.mjs';
import { record, sha, verify } from './history.mjs';
import * as P from './project.mjs';

const kids = (e, n) => (e?.k || []).filter(k => k.n === n), kid = (e, n) => e?.k.find(k => k.n === n), last = s => s.replace(/^.*\//, '');
/* Written differently on every save, or only about where someone was looking. */
const NOISE = new Set(['uid', 'dyDescent', 'spans', 'Ignorable', 'documentId', 'count', 'uniqueCount']);
const flat = (e, fix = () => {}) => { const a = {}; for (const k of Object.keys(e.a).sort()) if (!NOISE.has(k) && !/^http:\/\//.test(e.a[k])) a[k] = e.a[k]; const x = { ...e, a }; fix(x); const t = e.t.trim(); return [x.n, x.a, ...(t ? [t] : []), ...x.k.map(k => flat(k, fix))]; };
const colNo = s => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1, at = s => { const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(s); return { c: colNo(m[1]), r: m[2] - 1 }; };
/* A formula written so it reads the same on whichever row it sits. */
const loose = (f, r, c) => f.replace(/("[^"]*")|(?<![\w.])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\w(])/g, (m, s, ca, a, ra, n) => s || `<${ca ? a : colNo(a) - c},${ra ? n : n - 1 - r}>`);

/* Everything in a workbook except the linked rows' own values, cut into named pieces. Two saves of the same thing give the same pieces. */
async function pieces(book, store, linked) {
  const z = book.zip, out = new Map(), seen = new Set(['[Content_Types].xml', '_rels/.rels', book.path, `${book.path.replace(/[^/]*$/, '')}_rels/${last(book.path)}.rels`]), put = (k, v) => out.set(k, typeof v === 'string' ? v : JSON.stringify(v)), tree = async p => xml(await z.text(p));
  const find = t => [...book.rels.values()].find(r => r.type === t)?.path; for (const t of ['styles', 'sharedStrings', 'calcChain']) if (find(t)) seen.add(find(t));
  const st = kid(find('styles') ? await tree(find('styles')) : null, 'styleSheet'), list = (g, n) => kids(kid(st, g), n), fonts = list('fonts', 'font'), fills = list('fills', 'fill'), borders = list('borders', 'border'), formats = new Map(list('numFmts', 'numFmt').map(f => [f.a.numFmtId, f.a.formatCode])), of = (a, i) => a[i] ? flat(a[i]) : '';
  const xfs = list('cellXfs', 'xf').map(x => JSON.stringify([formats.get(x.a.numFmtId) ?? x.a.numFmtId ?? '0', of(fonts, x.a.fontId), of(fills, x.a.fillId), of(borders, x.a.borderId), ...x.k.map(k => flat(k))])), dxfs = list('dxfs', 'dxf').map(d => JSON.stringify(flat(d))), style = i => +i ? xfs[+i] === xfs[0] ? '' : xfs[+i] ?? '' : '';
  const looks = x => { for (const k of Object.keys(x.a)) if (/dxfId$/i.test(k)) x.a[k] = dxfs[+x.a[k]] ?? ''; };
  /* Words inside a cell with their own colour, size or font. Markdown can't hold those, so they're compared here. */
  const fancy = (si, s) => { const font = fonts[+list('cellXfs', 'xf')[+s || 0]?.a.fontId || 0], key = p => JSON.stringify(['color', 'sz', 'vertAlign'].map(n => kid(p, n)?.a ?? null).concat(kid(p, 'rFont')?.a.val ?? kid(p, 'name')?.a.val ?? null)), own = key(font), runs = kids(si, 'r').map(r => kid(r, 'rPr') ? key(kid(r, 'rPr')) : own); return runs.some(r => r !== own) ? JSON.stringify(runs) : ''; };

  /* A range that reaches the last linked row says so, instead of naming the row. Then it reads the same however many rows there are. */
  const ends = linked.map(l => RegExp(`('?${l.sheet.name.replace(/'/g, "''").replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'?!\\$?[A-Z]+\\$?\\d+:\\$?[A-Z]+\\$?)${l.sheet.box.r + l.sheet.rows.length + 1}(?!\\d)`, 'g')), toEnd = t => ends.reduce((s, re) => s.replace(re, '$1#end'), t);
  const wb = kid(await tree(book.path), 'workbook'); put('workbook', wb.k.filter(e => !['fileVersion', 'AlternateContent', 'revisionPtr', 'bookViews', 'calcPr', 'sheets', 'extLst'].includes(e.n)).map(e => flat(e))); put('workbook/sheets', book.sheets.map(s => [s.name, s.hidden]));
  put('workbook/calc', kids(wb, 'calcPr').map(e => ['calcMode', 'iterate', 'fullPrecision'].map(k => e.a[k] ?? '')));
  for (const s of book.sheets) {
    const N = `sheet/${s.name}`, L = linked.find(l => l.sheet.path === s.path)?.sheet, ws = kid(await tree(s.path), 'worksheet'), rp = `${s.path.replace(/[^/]*$/, '')}_rels/${last(s.path)}.rels`, rels = new Map(z.has(rp) ? kids(kid(await tree(rp), 'Relationships'), 'Relationship').map(r => [r.a.Id, r.a]) : []); seen.add(s.path); seen.add(rp);
    const box = L?.box, end = box ? box.r + L.rows.length : -1, ref = t => t.split(' ').map(g => g.split(':').map((x, i, a) => { const m = /^(\$?[A-Z]+\$?)(\d+)$/.exec(x); return m && box && i === a.length - 1 && +m[2] - 1 === end ? `${m[1]}#end` : x; }).join(':')).join(' ');
    const fix = x => { looks(x); if (x.a.sqref) x.a.sqref = ref(x.a.sqref); if (x.a.id && rels.has(x.a.id)) { const r = rels.get(x.a.id); x.a.id = r.TargetMode === 'External' ? r.Target : last(r.Type); } if (x.n === 'col') { x.a.style = style(x.a.style); } if (x.n === 'pageSetup') delete x.a.id; };
    for (const e of ws.k) { if (['sheetData', 'dimension', 'sheetFormatPr'].includes(e.n) || e.n === 'mergeCells' && L) continue; if (e.n === 'sheetViews') { put(`${N}/freeze`, e.k.flatMap(v => kids(v, 'pane').map(p => [p.a.xSplit, p.a.ySplit, p.a.state]))); continue; } const k = `${N}/${e.n}`; put(k, (out.get(k) || '') + JSON.stringify(flat(e, fix))); }
    const cells = [], rows = new Map(), shared = new Map(); let r = -1;
    for (const R of kids(kid(ws, 'sheetData'), 'row')) {
      r = R.a.r ? R.a.r - 1 : r + 1; const mine = box && r > box.r && r <= end, tall = JSON.stringify([R.a.customHeight ? R.a.ht : '', R.a.hidden || '', R.a.outlineLevel || '', R.a.customFormat ? style(R.a.s) : '']), here = {}; let c = -1; if (tall !== '["","","",""]') { if (mine) here['\0row'] = tall; else cells.push([`row ${r}`, tall]); }
      for (const C of kids(R, 'c')) {
        c = C.a.r ? at(C.a.r).c : c + 1; const f = kid(C, 'f'), v = kid(C, 'v')?.t; let fx = ''; if (f) { const own = !mine && box ? toEnd(f.t).replace(RegExp(`(?<![\\w!.])(\\$?[A-Z]+\\$?\\d+:\\$?[A-Z]+\\$?)${end + 1}(?!\\d)`, 'g'), '$1#end') : toEnd(f.t); fx = own ? loose(own, r, c) : ''; if (f.a.t === 'shared') { if (fx) shared.set(f.a.si, fx); fx = shared.get(f.a.si) ?? fx; } if (f.a.t === 'array') fx = `{${fx}}`; fx ||= '='; }
        const si = C.a.t === 's' ? book.strings[+v]?.e : C.a.t === 'inlineStr' ? kid(C, 'is') : null, odd = si ? fancy(si, C.a.s) : '', inBox = box && c >= box.c && c <= box.c2, val = C.a.t === 's' ? book.strings[+v]?.md : C.a.t === 'inlineStr' ? JSON.stringify(flat(kid(C, 'is'))) : `${C.a.t || ''}${v ?? ''}`, look = [style(C.a.s), fx, odd];
        if (mine && inBox) { if (look.some(Boolean)) here[L.columns[c - box.c]] = look; } else if (look.some(Boolean) || v != null || si) cells.push([r, c, ...look, fx ? '' : C.a.t === 'inlineStr' ? kids(kid(C, 'is'), 'r').length ? val : kid(kid(C, 'is'), 't')?.t : val]);
      }
      if (mine) rows.set(L.rows[r - box.r - 1]?.[L.key] ?? '', JSON.stringify(Object.fromEntries(Object.entries(here).sort())));
    }
    put(`${N}/cells`, cells);
    if (L) { put(`${N}/columns`, L.columns); L.rows.forEach(x => put(`${N}/row/${x[L.key]}`, rows.get(x[L.key]) || '{}')); put(`${N}/merged`, L.merges.map(g => [L.rows[g.r]?.[L.key], L.columns[g.c], g.h, g.w])); }
    for (const [, a] of rels) if (last(a.Type) === 'table') { const p = a.Target.startsWith('/') ? a.Target.slice(1) : `${s.path.replace(/[^/]*$/, '')}${a.Target}`.replace(/[^/]+\/\.\.\//g, ''); if (!z.has(p)) continue; seen.add(p); put(`${N}/table/${last(p)}`, flat(kid(await tree(p), 'table'), x => { looks(x); if (L && x.a.ref) delete x.a.ref; if (L && x.n === 'table') delete x.a.id; })); }
  }
  /* Drawings, charts, comments, pictures, macros and the rest. Charts lose their stored copies of the values. */
  const hush = t => toEnd(t.replace(/<(\w+:)?(num|str)Cache>[\s\S]*?<\/(\w+:)?\2Cache>/g, '').replace(/\s(?:xr\d?:)?uid="[^"]*"/g, ''));
  for (const p of z.names()) { const m = /^customXml\/item(\d+)\.xml$/.exec(p); if (m) { const h = (await z.text(p)).slice(0, 400); if (h.includes(NS) || h.includes(LEGACY_NS)) for (const x of [p, `customXml/itemProps${m[1]}.xml`, `customXml/_rels/item${m[1]}.xml.rels`]) seen.add(x); } }
  for (const p of z.names()) if (!seen.has(p) && !/^docProps\/(core|app)\.xml$|printerSettings|\/$/.test(p)) put(`part/${p}`, /\.(xml|rels|vml)$/i.test(p) ? hush(await z.text(p)) : await sha(String(await z.bytes(p))));
  for (const [k, v] of out) if (/\/cells$|^workbook$/.test(k)) out.set(k, hush(v));
  for (const f of ['project.json', 'styles.json', ...store.list('draft/')]) if (store.read(f)) put(`sheetmd/${f}`, store.read(f)); return out;
}
const NAMED = { cols: 'column widths or hidden columns', conditionalFormatting: 'colour rules', dataValidations: 'drop-down lists', hyperlinks: 'links', freeze: 'frozen headings', cells: 'cells outside the linked rows', columns: 'columns', merged: 'merged cells', mergeCells: 'merged cells', autoFilter: 'filters', table: 'the table’s settings', drawing: 'pictures or charts' };
const label = k => { const [a, b, c, d] = k.split('/'); if (c === 'legacyDrawing') return 'comments'; if (a === 'sheet') return c === 'row' ? `the look of ${d} on “${b}”` : c === 'order' ? `the order of the rows on “${b}”` : `${NAMED[c] || 'sheet settings'} on “${b}”`; if (a === 'sheetmd') return b === 'project.json' ? 'which sheets are linked' : 'SheetMD settings'; if (a === 'workbook') return b === 'sheets' ? 'the list of sheets' : 'workbook settings'; const p = k.slice(5); return /comment|vmlDrawing/i.test(p) ? 'comments' : /chart/i.test(p) ? 'charts' : /drawing|media/i.test(p) ? 'pictures or charts' : /pivot|slicer/i.test(p) ? 'pivot tables' : /vba/i.test(p) ? 'macros' : /theme/.test(p) ? 'the theme' : last(p); };

/* The words and layout around the rows. Only the text has these. */
const frame = text => { const p = parse(text), k = p.model.look; return JSON.stringify([around(text), renderLook({ ...k, merged: [], styles: {}, paint: [], rules: [], widths: {}, numbers: {}, formulas: {}, lists: {}, charts: {}, keep: {}, freeze: null }), Object.entries(k.charts).filter(([, c]) => c.shown).map(([n]) => n), p.settings]); };
const nextId = (id, used) => { const m = /^(.*?)(\d+)$/.exec(id); if (!m) { let n = 2; while (used.has(`${id}-${n}`)) n++; return `${id}-${n}`; } const top = Math.max(...[...used].map(x => /^(.*?)(\d+)$/.exec(x)).filter(x => x && x[1] === m[1]).map(x => +x[2]), +m[2]); return m[1] + String(top + 1).padStart(m[2].length, '0'); };

/* The rows of one sheet, three ways. pick(id, col) says 'ours', 'theirs' or 'both' for a clash, or nothing if nobody has said. */
export function mergeRows({ key, base, ours, theirs, formulas = [], pick = () => null }) {
  const map = rows => new Map(rows.map(r => [r[key], r])), O = map(base), A = map(ours), B = map(theirs), rows = new Map(), clashes = [], picked = [], renamed = [], sums = new Set(formulas), cols = [...new Set([...ours, ...theirs, ...base].flatMap(Object.keys))], diff = (x, y) => cols.some(c => !sums.has(c) && !same(x[c], y[c]));
  for (const id of new Set([...A.keys(), ...B.keys()])) {
    const o = O.get(id), a = A.get(id), b = B.get(id);
    if (!o) {
      if (!a || !b || !diff(a, b)) { rows.set(id, a || b); continue; } const p = pick(id, ''); if (!p) { clashes.push({ id, kind: 'new', ours: a, theirs: b }); continue; }
      rows.set(id, p === 'theirs' ? b : a); if (p === 'both') { const to = nextId(id, new Set([...O.keys(), ...A.keys(), ...B.keys(), ...rows.keys()])); rows.set(to, { ...b, [key]: to }); renamed.push({ from: id, to }); } else picked.push({ row: id, kind: 'new', values: p === 'theirs' ? b : a }); continue;
    }
    if (!a || !b) { const live = a || b; if (!diff(live, o)) continue; const p = pick(id, ''), side = a ? 'ours' : 'theirs'; if (p !== 'ours' && p !== 'theirs') { clashes.push({ id, kind: 'gone', by: a ? 'theirs' : 'ours', cols: cols.filter(c => !sums.has(c) && !same(live[c], o[c])) }); continue; } if (p === side) rows.set(id, live); picked.push(p === side ? { row: id, kind: 'new', values: live } : { row: id, kind: 'gone', values: live }); continue; }
    const now = {}; for (const c of cols) { if (!(c in a) && !(c in b)) continue; const x = a[c] ?? o[c] ?? '', y = b[c] ?? o[c] ?? '', w = o[c] ?? ''; if (same(x, y) || same(y, w) || sums.has(c)) { now[c] = x; continue; } if (same(x, w)) { now[c] = y; continue; } const p = pick(id, c); if (p !== 'ours' && p !== 'theirs') { clashes.push({ id, col: c, base: w, ours: x, theirs: y }); continue; } now[c] = p === 'ours' ? x : y; picked.push({ row: id, col: c, from: p === 'ours' ? y : x, to: now[c] }); }
    rows.set(id, now);
  }
  return { rows, clashes, picked, renamed };
}

const stop = (why, more = {}) => ({ ok: false, why, clashes: [], ...more });
/* base, ours, theirs = { bytes, texts: { path: text or null } }. path is the workbook's own path, so linked paths can be found.
   take      Map of 'ID/Column', 'ID' or '*' to 'ours', 'theirs' or 'both'
   workbook  'ours' or 'theirs', when a person has chosen whose colours, charts and other sheets to keep
   Returns { ok: true, bytes, texts, notes } or { ok: false, why, clashes }. Never a half-finished result. */
export async function mergeBooks({ path, base, ours, theirs, clean = {}, take = new Map(), workbook = null, session }) {
  const side = {}, book = last(path);
  for (const [n, s] of Object.entries({ base, ours, theirs })) {
    const h = new FileHost(new MemFs({ [path]: s.bytes })); let e; try { e = await h.open(path); } catch (x) { return stop(`${book} can’t be opened as it is on ${n === 'base' ? 'the commit before the branches split' : n}: ${x.message}`); } const links = [];
    for (const l of P.project(e.store).links) { const agreed = P.accepted(e.store, l), sheet = await h.readSheet(e, l).catch(() => null); if (!agreed || !sheet?.box) { if (n === 'base') continue; return stop(`“${l.sheet}” can’t be read in ${book} on ${n}.`); } P.keepWidths(agreed, sheet); links.push({ l, agreed, sheet }); }
    if (n !== 'base') for (const { l, agreed, sheet } of links) { const raw = s.texts?.[P.joinPath(path, l.md)], out = P.state(e.store, l, sheet, agreed.text).state !== 'match' || raw != null && (!same(undress(raw), agreed.text) || await stampOf(raw) === 'edited'); if (out) return stop(`${last(l.md)} and ${book} didn’t match on ${n}, so there’s nothing agreed to merge. Sync them on that branch, commit, then merge again.`); }
    side[n] = { h, e, links, map: await pieces(e.book, e.store, links) };
  }
  const { base: O, ours: A, theirs: B } = side, find = (s, id) => s.links.find(x => x.l.id === id);
  /* clean = texts Git joined by itself. Only one branch changed such a text, so it reads as that branch agreed it. If not, it holds an edit that isn't in either workbook. */
  for (const [t, raw] of Object.entries(clean)) { const agreed = [A, B].flatMap(s => s.links.filter(x => P.joinPath(path, x.l.md) === t).map(x => x.agreed.text)); if (agreed.length && (await stampOf(raw) === 'edited' || !agreed.some(a => same(undress(raw), a)))) return stop(`${last(t)} has a change that isn’t in ${book} on either branch, so merging would lose it. Sync it on its own branch, commit, then merge again.`); }
  if (!O.links.length) return stop(`${book} wasn’t linked before the branches split, so there’s nothing to compare with. Keep one branch’s files, then put the other’s changes in again.`);
  /* A new row that looks like the row it will go under needs nothing special. A blank cell may leave its look out, as Excel does. */
  const plainRow = (s, other, name, id, v) => { const L = other.links.find(x => x.sheet.name === name)?.sheet, row = s.links.find(x => x.sheet.name === name)?.sheet.rows.find(r => r[L?.key] === id); if (!L || !row) return false; const like = JSON.parse(other.map.get(`sheet/${name}/row/${L.rows.at(-1)?.[L.key]}`) || '{}'), now = JSON.parse(v); delete like['\0row']; return [...new Set([...Object.keys(like), ...Object.keys(now)])].every(c => JSON.stringify(like[c]) === JSON.stringify(now[c]) || !now[c] && !row[c] && !like[c][1]); };
  /* What each branch changed besides row values. A change both made the same way doesn't count. */
  const order = (s, id, o) => { const x = find(s, id), y = find(o, id); if (!x || !y) return ''; const k = x.sheet.key, both = new Set(y.sheet.rows.map(r => r[k])); return x.sheet.rows.map(r => r[k]).filter(i => both.has(i)).join('\n'); };
  const extra = (s, other) => {
    const out = new Set(); for (const k of new Set([...O.map.keys(), ...s.map.keys()])) {
      const m = /^sheet\/(.*)\/row\/([\s\S]*)$/.exec(k), o = O.map.get(k), v = s.map.get(k); if (v === o || v === other.map.get(k)) continue; if (!m) { out.add(k); continue; } if (v == null) continue;
      if (o == null && plainRow(s, other, m[1], m[2], v)) continue; out.add(k);
    }
    for (const { l, sheet } of s.links) { const a = order(s, l.id, O), b = order(O, l.id, s); if (a !== b && a !== order(other, l.id, s)) out.add(`sheet/${sheet.name}/order`); } return out;
  };
  const mine = extra(A, B), yours = extra(B, A), names = s => { const old = new Set(O.e.book.sheets.map(x => x.name)), fresh = k => { const m = /^sheet\/([^/]*)\//.exec(k); return m && !old.has(m[1]) ? `the new sheet “${m[1]}”` : null; }, L = [...s].map(k => fresh(k) || label(k)); return [...new Set(L.some(x => x.startsWith('the new sheet')) ? L.filter(x => x !== 'the list of sheets') : L)]; };
  if (mine.size && yours.size && !workbook) return stop('Both branches changed more than the linked rows, and only Excel can join those.', { both: { ours: names(mine), theirs: names(yours) } });
  const keepName = workbook || (yours.size ? 'theirs' : 'ours'), C = side[keepName], D = keepName === 'ours' ? B : A, lost = names(keepName === 'ours' ? yours : mine), notes = [], clashes = [], jobs = [];

  for (const c of C.links) {
    const o = find(O, c.l.id), d = find(D, c.l.id); if (!d) continue; if (!o) return stop(`“${c.l.sheet}” was linked separately on both branches.`); if (c.sheet.key !== d.sheet.key) return stop(`“${c.l.sheet}” uses a different ID column on each branch.`);
    const a = keepName === 'ours' ? c : d, b = keepName === 'ours' ? d : c, sums = Object.keys({ ...a.sheet.look.formulas, ...b.sheet.look.formulas }), pick = (id, col) => take.get(`${id}/${col}`) || take.get(id) || take.get('*') || null, m = mergeRows({ key: c.sheet.key, base: o.agreed.rows, ours: a.sheet.rows, theirs: b.sheet.rows, formulas: sums, pick });
    clashes.push(...m.clashes.map(x => ({ ...x, sheet: c.l.sheet }))); const w0 = frame(o.agreed.text), wc = frame(c.agreed.text), wd = frame(d.agreed.text); let from = c;
    if (wd !== w0 && wd !== wc) { if (wc === w0) from = d; else { const p = take.get('words') || take.get('*'); if (p !== 'ours' && p !== 'theirs') clashes.push({ kind: 'words', sheet: c.l.sheet }); else from = p === keepName ? c : d; } } jobs.push({ c, d, m, sums, from });
  }
  if (clashes.length) return stop('The branches clash.', { clashes });

  const e = C.e, { h } = C, broken = (await verify(A.e.store)).length + (await verify(B.e.store)).length, reopen = async bytes => { e.bytes = bytes; e.book = await Book.open(bytes); e.moved = true; };
  try {
    for (const { c, d, m, sums, from } of jobs) {
      const { l } = c, key = c.sheet.key, cols = new Set(c.sheet.columns), had = new Map(c.sheet.rows.map(r => [r[key], r])), writes = [];
      for (const [id, r] of m.rows) if (had.has(id)) for (const [col, v] of Object.entries(r)) if (!sums.includes(col) && !same(v, had.get(id)[col])) { if (!cols.has(col)) { if (workbook) { lost.push(`${id} ${col}, a column the other workbook doesn’t have`); continue; } return stop(`“${col}” was changed on one branch and removed on the other.`); } writes.push({ id, col, from: had.get(id)[col], to: v }); }
      const del = [...had.keys()].filter(id => !m.rows.has(id)), others = d.sheet.rows.map(r => r[key]), add = [...m.rows].filter(([id]) => !had.has(id)).map(([id, row]) => { const was = m.renamed.find(x => x.to === id)?.from ?? id; let i = others.indexOf(was) - 1; while (i >= 0 && !(had.has(others[i]) && m.rows.has(others[i]))) i--; return { row: Object.fromEntries(c.sheet.columns.map(x => [x, row[x] ?? ''])), after: i >= 0 ? others[i] : '' }; });
      if (writes.length) await reopen(await patch(e.book, await h.readSheet(e, l), { writes }));
      if (add.length || del.length) { const before = e.bytes; try { await reopen(await arrange(e.book, await h.readSheet(e, l), { add, del })); } catch (x) { if (del.length) throw x; await reopen(before); await reopen(await patch(e.book, await h.readSheet(e, l), { add: add.map(x => x.row) })); } }
      const sheet = await h.readSheet(e, l); P.keepWidths(from.agreed, sheet);
      for (const r of sheet.rows) { const w = m.rows.get(r[key]); if (!w || sheet.columns.some(x => !sums.includes(x) && x in w && !same(w[x], r[x]))) return stop(`${r[key]} on “${l.sheet}” didn’t come out right, so nothing was changed.`); } if (sheet.rows.length !== m.rows.size) return stop(`Some rows on “${l.sheet}” didn’t come out right, so nothing was changed.`);
      const r = reconcile({ base: from.agreed, sheet, text: from.agreed.text, strict: true }); if (!r.clean) return stop(`“${l.sheet}” can’t be merged here: ${r.problems[0]?.message || 'its rows and text don’t fit together.'}`); e.store.write(`accepted/${l.id}.json`, JSON.stringify(r.base, null, 1));
      const chosen = [...m.picked, ...m.renamed.map(x => ({ row: x.to, kind: 'new', values: m.rows.get(x.to) }))]; await record(e.store, session, { from: 'file', link: l.id, changes: chosen, note: 'Chosen while merging in Git' });
      for (const x of m.renamed) notes.push(`${x.from} was added on both branches. Theirs is now ${x.to}.`); const n = writes.length + add.length + del.length; if (n) notes.push(`${l.sheet}: ${n} change${n === 1 ? '' : 's'} brought in from ${keepName === 'ours' ? 'theirs' : 'ours'}.`);
    }
    /* Both branches' history is kept. Each session has a file of its own, so they sit side by side. */
    for (const f of D.e.store.list('history/')) { const x = e.store.read(f), y = D.e.store.read(f); if (x === y || x?.startsWith(y)) continue; if (x == null || y.startsWith(x)) e.store.write(f, y); else e.store.write(f.replace(/\.jsonl$/, `-${(await sha(y)).slice(0, 6)}.jsonl`), y); }
    for (const [n, t] of Object.entries(joinNotes(O.e.store, e.store, D.e.store))) e.store.write(n, t);
    const after = await pieces(e.book, e.store, await Promise.all(C.links.map(async c => ({ ...c, sheet: await h.readSheet(e, c.l) })))); for (const [k, v] of C.map) if (!/\/row\/|^sheetmd\//.test(k) && after.get(k) !== v) return stop(`Adding the rows would disturb ${label(k)}. Do this one in Excel.`);
  } catch (x) { return stop(x.message); }
  await h.commit(e); const bytes = await h.fs.read(path), texts = {}, done = new FileHost(new MemFs({ [path]: bytes })), z = await done.open(path);
  for (const l of P.project(z.store).links) { const t = P.accepted(z.store, l), sheet = await done.readSheet(z, l); if (P.state(z.store, l, sheet, t.text).state !== 'match') return stop(`“${l.sheet}” didn’t match after merging, so nothing was changed.`); texts[P.joinPath(path, l.md)] = await dress(t.text); }
  if ((await verify(z.store)).length > broken) return stop('The history didn’t come out right, so nothing was changed.');
  return { ok: true, bytes, texts, notes, kept: keepName, lost };
}
