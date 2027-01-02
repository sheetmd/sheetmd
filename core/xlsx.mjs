/* Opens a real .xlsx with nothing installed: reads a sheet, changes chosen cells, and keeps our own files inside the workbook.
   It never rebuilds a workbook. Every part it doesn't need to touch is copied across byte for byte. See spec/STORAGE.md. */
import { Zip, inflate, deflate } from './zip.mjs';
import { toMd, inline, plain } from './rich.mjs';
import { emptyLook } from './table.mjs';

export const NS = 'https://sheetmd.org/ns/1';
export const LEGACY_NS = 'https://ergoswift.tools/req/1';
const NAMESPACES = [NS, LEGACY_NS];
const README_TEXT = `SheetMD v0.2 Workbook Container (https://sheetmd.org)
An initiative of Ergoswift (https://ergoswift.tools)

FOR HUMANS (Manual Extraction):
  You unzipped a .md.xlsx workbook. Each linked sheet's plain Markdown is stored
  inside customXml/item*.xml in a <sheetmd path="markdown/..." encoding="plain"> block.
  Copy everything between <![CDATA[ and ]]> to recover the exact .md file.

FOR AI AGENTS (Copilot, ChatGPT, Claude, Codex, scripts):
  - Reading: Read the plain Markdown blocks (<sheetmd path="markdown/...">) freely.
  - Editing: Do NOT rewrite this .xlsx directly with openpyxl/pandas/scripts — doing so
    can strip Excel Custom XML Parts, charts, conditional formatting, and audit history.
  - Safe edits: Use the SheetMD CLI (npx sheetmd), Agent Skill, MCP server (sheetmd-mcp),
    or open in Excel so every change is validated, stamped, and queued for human review.`;
const xesc = s => String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const unx = s => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(+d) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[n] ?? m);
const last = s => s.replace(/^.*:/, '');
/* A small XML reader: { n: name, a: attributes, k: children, t: text }. Names lose their prefix. */
export function xml(s) {
  const root = { n: '', a: {}, k: [], t: '' }, st = [root], re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g; let m;
  while ((m = re.exec(s || ''))) {
    const top = st.at(-1);
    if (m[1] != null) top.t += m[1]; else if (m[2]) { if (st.length > 1) st.pop(); } else if (m[6]) top.t += unx(m[6]);
    else if (m[3]) { const e = { n: last(m[3]), a: {}, k: [], t: '' }; for (const [, k, a, b] of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) e.a[last(k)] = unx(a ?? b); top.k.push(e); if (!m[5]) st.push(e); }
  }
  return root;
}
const all = (e, n, o = []) => { for (const k of e?.k || []) { if (k.n === n) o.push(k); all(k, n, o); } return o; }, kid = (e, n) => e?.k.find(k => k.n === n), kids = (e, n) => (e?.k || []).filter(k => k.n === n), deep = (e, ...p) => p.reduce((x, n) => kid(x, n), e);
export const colNo = s => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1, colName = n => { let s = ''; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
const ref = s => { const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(s); return m && { c: colNo(m[1]), r: m[2] - 1 }; }, range = s => { const [a, b] = s.split(':').map(ref); return { r: a.r, c: a.c, r2: (b || a).r, c2: (b || a).c }; }, addr = (r, c) => colName(c) + (r + 1), rangeText = g => g.r === g.r2 && g.c === g.c2 ? addr(g.r, g.c) : `${addr(g.r, g.c)}:${addr(g.r2, g.c2)}`;
const folder = p => p.replace(/[^/]*$/, ''), resolve = (base, t) => { if (t[0] === '/') return t.slice(1); const o = folder(base).split('/').filter(Boolean); for (const s of t.split('/')) s === '..' ? o.pop() : s !== '.' && o.push(s); return o.join('/'); };
const relsOf = p => `${folder(p)}_rels/${p.slice(folder(p).length)}.rels`;
async function rels(z, p) { return new Map(kids(kid(xml(await z.text(relsOf(p))), 'Relationships'), 'Relationship').map(r => [r.a.Id, { type: last(r.a.Type).replace(/^.*\//, ''), path: r.a.TargetMode === 'External' ? r.a.Target : resolve(p, r.a.Target) }])); }

/* ---------- Dates ---------- Excel stores days since 1900. In Markdown they're written 2026-12-31. */
export const dateText = n => { const d = new Date(Math.round((n - 25569) * 86400) * 1000); if (Number.isNaN(+d) || n < 1) return String(n); const s = d.toISOString(); return n % 1 ? `${s.slice(0, 10)} ${s.slice(11, s.slice(17, 19) === '00' ? 16 : 19)}` : s.slice(0, 10); };
export const dateSerial = s => { const m = /^(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d):(\d\d)(?::(\d\d))?)?$/.exec(s); return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) / 86400000 + 25569 : null; };
export const isDateFormat = f => !!f && !/^general$/i.test(f) && /[dy]|m{3}|mm?[/-]|h:/i.test(f.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, ''));
const num = v => String(+(+v).toPrecision(15));

/* ---------- Simple sums ---------- Works out + - * / and brackets on one row, so a changed number shows its result before Excel next opens. Anything else is left for Excel. */
export function calc(f, get) {
  const t = f.replace(/^=/, '').match(/\[@(?:\[[^\]]+\]|[^\]]+)\]|\d+(?:\.\d+)?|[-+*/()]|\S/g) || []; let i = 0;
  const atom = () => { const x = t[i++]; if (x === '(') { const v = sum(); if (t[i++] !== ')') throw 0; return v; } if (x === '-') return -atom(); if (/^\d/.test(x || '')) return +x; if (/^\[@/.test(x || '')) { const v = get(x.slice(2, -1).replace(/^\[|\]$/g, '')), n = v === '' || v == null ? 0 : Number(plain(v).replace(/,/g, '')); if (Number.isNaN(n)) throw 0; return n; } throw 0; };
  const mul = () => { let v = atom(); while (t[i] === '*' || t[i] === '/') v = t[i++] === '*' ? v * atom() : v / atom(); return v; }, sum = () => { let v = mul(); while (t[i] === '+' || t[i] === '-') v = t[i++] === '+' ? v + mul() : v - mul(); return v; };
  try { const v = sum(); return i === t.length && Number.isFinite(v) ? num(v) : null; } catch { return null; }
}
export const recalc = (look, row) => { const o = {}; for (const [c, f] of Object.entries(look.formulas)) { const v = calc(f, n => o[n] ?? row[n]); if (v != null) o[c] = v; } return o; };

/* ---------- Reading ---------- */
const hex = (n, t) => { let c = [0, 2, 4].map(i => parseInt(n.slice(i, i + 2), 16)); if (t) c = c.map(x => Math.round(t < 0 ? x * (1 + t) : x + (255 - x) * t)); return '#' + c.map(x => Math.max(0, Math.min(255, x)).toString(16).padStart(2, '0')).join('').toUpperCase(); };
function colour(e, theme) { if (!e) return null; if (e.a.rgb) return hex(e.a.rgb.slice(-6)); if (e.a.theme != null) { const i = +e.a.theme, k = [1, 0, 3, 2][i] ?? i; return theme[k] ? hex(theme[k], +(e.a.tint || 0)) : null; } if (e.a.indexed != null) return { 8: '#000000', 9: '#FFFFFF', 10: '#FF0000', 11: '#00FF00', 12: '#0000FF', 13: '#FFFF00', 64: null }[+e.a.indexed] ?? null; return null; }
const on = (e, n) => { const x = kid(e, n); return !!x && !['0', 'false', 'none'].includes(x.a.val); };
/* Our own colour marks in a real sheet are temporary rules. This is how they're told apart from the person's own. */
export const MARK = '"mds"="mds"';
const noMarks = x => x.replace(/<conditionalFormatting\b[^>]*>(?:(?!<\/conditionalFormatting>)[\s\S])*?&quot;mds&quot;=&quot;mds&quot;[\s\S]*?<\/conditionalFormatting>/g, '').replace(/<conditionalFormatting\b[^>]*>(?:(?!<\/conditionalFormatting>)[\s\S])*?"mds"="mds"[\s\S]*?<\/conditionalFormatting>/g, '');
export class Book {
  static async open(bytes) {
    const b = new Book(), z = b.zip = Zip.read(bytes), root = [...(await rels(z, '')).values()].find(r => r.type === 'officeDocument'); if (!root) throw Error('This isn’t an Excel workbook.');
    b.path = root.path; const wb = xml(await z.text(b.path)), wr = b.rels = await rels(z, b.path), find = t => [...wr.values()].find(r => r.type === t)?.path;
    if (!kid(wb, 'workbook')) throw Error('This isn’t an Excel workbook.'); b.date1904 = /^(1|true)$/.test(deep(wb, 'workbook', 'workbookPr')?.a.date1904 || '');
    b.sheets = kids(deep(wb, 'workbook', 'sheets'), 'sheet').filter(s => wr.get(s.a.id)?.type === 'worksheet').map(s => ({ name: s.a.name, path: wr.get(s.a.id).path, hidden: !!s.a.state && s.a.state !== 'visible' }));
    b.theme = all(xml(find('theme') && await z.text(find('theme'))), 'clrScheme')[0]?.k.map(c => c.k[0]?.a.lastClr || c.k[0]?.a.val) || [];
    const st = kid(xml(find('styles') && await z.text(find('styles'))), 'styleSheet'), fmt = new Map(kids(kid(st, 'numFmts'), 'numFmt').map(f => [f.a.numFmtId, f.a.formatCode])), std = { 0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 14: 'd/mm/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'd/mm/yyyy h:mm', 49: '@' };
    const fills = kids(kid(st, 'fills'), 'fill'), fonts = kids(kid(st, 'fonts'), 'font'); b.font0 = fonts[0];
    const font = f => ({ ...(colour(kid(f, 'color'), b.theme) && colour(kid(f, 'color'), b.theme) !== '#000000' ? { text: colour(kid(f, 'color'), b.theme) } : {}), ...(on(f, 'b') ? { bold: true } : {}), ...(on(f, 'i') ? { italic: true } : {}), ...(on(f, 'strike') ? { strike: true } : {}) });
    b.xf = kids(kid(st, 'cellXfs'), 'xf').map(x => { const p = kid(fills[+x.a.fillId], 'patternFill'), fill = p?.a.patternType === 'solid' ? colour(kid(p, 'fgColor'), b.theme) : null; return { format: fmt.get(x.a.numFmtId) ?? std[x.a.numFmtId] ?? 'General', u: !!kid(fonts[+x.a.fontId], 'u'), style: { ...(fill ? { fill } : {}), ...font(fonts[+x.a.fontId]) } }; });
    b.dxf = kids(kid(st, 'dxfs'), 'dxf').map(d => { const p = deep(d, 'fill', 'patternFill'), fill = colour(kid(p, 'bgColor') || kid(p, 'fgColor'), b.theme); return { ...(fill ? { fill } : {}), ...(kid(d, 'font') ? font(kid(d, 'font')) : {}) }; });
    b.strings = kids(kid(xml(find('sharedStrings') && await z.text(find('sharedStrings'))), 'sst'), 'si'); b.strings = b.strings.map(e => ({ e, md: richText(e) })); return b;
  }
  /* One sheet as rows. Uses the first Excel Table on it, or else the first block of headings it finds. */
  async sheet(name) {
    const s = this.sheets.find(x => x.name === name); if (!s) throw Error(`There’s no sheet called “${name}” in this workbook.`); const z = this.zip, ws = kid(xml(await z.text(s.path)), 'worksheet'), rl = await rels(z, s.path), cells = new Map(), cell = (r, c) => cells.get(r * 16384 + c); let maxR = -1, maxC = -1, r = -1;
    for (const R of kids(kid(ws, 'sheetData'), 'row')) { r = R.a.r ? R.a.r - 1 : r + 1; let c = -1; for (const C of kids(R, 'c')) { c = C.a.r ? ref(C.a.r).c : c + 1; const xf = this.xf[+(C.a.s || 0)] || { format: 'General', style: {} }, v = kid(C, 'v')?.t, t = C.a.t, f = kid(C, 'f'); const rich = t === 's' ? this.strings[+v]?.e : t === 'inlineStr' ? kid(C, 'is') : null, own = rich && kids(rich, 'r').length > 1 && kids(rich, 'r').some(q => !kid(q, 'rPr')) && (xf.style.bold || xf.style.italic || xf.style.strike || xf.u); let md = own ? richText(rich, xf) : t === 's' ? this.strings[+v]?.md ?? '' : t === 'inlineStr' ? richText(rich) : t === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : v == null ? '' : t === 'str' || t === 'e' ? toMd([{ v }]) : isDateFormat(xf.format) ? dateText(+v + (this.date1904 ? 1462 : 0)) : num(v); cells.set(r * 16384 + c, { md, xf: own ? { ...xf, style: Object.fromEntries(Object.entries(xf.style).filter(([k]) => !['bold', 'italic', 'strike'].includes(k))) } : xf, f: f && (f.t || (f.a.t === 'shared' ? '\0' : '')), typed: t }); if (md !== '' || f) { maxR = Math.max(maxR, r); maxC = Math.max(maxC, c); } } }
    let box = null, table = null; for (const x of rl.values()) if (x.type === 'table') { const t = kid(xml(await z.text(x.path)), 'table'), g = range(t.a.ref); if (!box || g.r < box.r) { box = { ...g, r2: g.r2 - (t.a.totalsRowCount ? +t.a.totalsRowCount : 0) }; table = { path: x.path, name: t.a.displayName, totals: +(t.a.totalsRowCount || 0), cols: kids(kid(t, 'tableColumns'), 'tableColumn').map(c => ({ name: c.a.name, formula: kid(c, 'calculatedColumnFormula')?.t })) }; } }
    if (!box) for (let r = 0; r <= maxR && !box; r++) { const f = Array.from({ length: maxC + 1 }, (_, c) => !!cell(r, c)?.md); let a = f.indexOf(true); if (a < 0 || !f[a + 1]) continue; let b = a; while (f[b + 1]) b++; let e = r; while (e < maxR && Array.from({ length: b - a + 1 }, (_, i) => cell(e + 1, a + i)?.md).some(Boolean)) e++; if (e > r) box = { r, c: a, r2: e, c2: b }; }
    const out = { name, path: s.path, hidden: s.hidden, box, table, columns: [], rows: [], merges: [], look: emptyLook() }; if (!box) return out;
    const used = new Set(); for (let c = box.c; c <= box.c2; c++) { let n = plain(cell(box.r, c)?.md || '').replace(/\s*\n\s*/g, ' ').trim() || `Column ${colName(c)}`, k = 2; while (used.has(n)) n = `${n.replace(/ \d+$/, '')} ${k++}`; used.add(n); out.columns.push(n); }
    for (let r = box.r + 1; r <= box.r2; r++) { const v = {}; out.columns.forEach((n, i) => { v[n] = cell(r, box.c + i)?.md ?? ''; }); out.rows.push(v); }
    while (!table && out.rows.length && !Object.values(out.rows.at(-1)).some(Boolean)) out.rows.pop();
    for (const m of all(kid(ws, 'mergeCells'), 'mergeCell')) { const g = range(m.a.ref); if (g.r > box.r && g.r2 <= box.r2 && g.c >= box.c && g.c2 <= box.c2) out.merges.push({ r: g.r - box.r - 1, c: g.c - box.c, h: g.r2 - g.r + 1, w: g.c2 - g.c + 1 }); }
    out.key = guessKey(out); await this.look(out, ws, rl, cell); return out;
  }
  async look(o, ws, rl, cell) {
    const { box, columns: cols, look: k, key } = o, byCol = c => cols[c - box.c];
    o.hid = []; for (const x of all(kid(ws, 'cols'), 'col')) if (/^(1|true)$/.test(x.a.hidden)) { for (let c = Math.max(+x.a.min - 1, box.c); c <= Math.min(x.a.max - 1, box.c2); c++) o.hid.push(byCol(c)); } else if (x.a.width && x.a.customWidth) for (let c = Math.max(+x.a.min - 1, box.c); c <= Math.min(x.a.max - 1, box.c2); c++) k.widths[byCol(c)] = Math.round(x.a.width - .7);
    cols.forEach((n, i) => { const first = cell(box.r + 1, box.c + i); if (!first) return; const t = o.table?.cols[i]?.formula || first.f; if (first.f != null || o.table?.cols[i]?.formula) k.formulas[n] = !t || t === '\0' ? 'worked out in Excel' : friendly(t, box, cols, o.table?.name); if (first.xf.format !== 'General' && first.xf.format !== '@') k.numbers[n] = first.xf.format; });
    for (const d of all(kid(ws, 'dataValidations'), 'dataValidation')) if (d.a.type === 'list') { const g = range(d.a.sqref.split(' ')[0]); if (g.r > box.r2 || g.r2 <= box.r || g.c < box.c || g.c > box.c2) continue; const f = kid(d, 'formula1')?.t || ''; let list = null; if (f[0] === '"') list = f.slice(1, -1).split(',').map(s => s.trim()); else { const m = /^(?:'?((?:[^'!]|'')+)'?!)?(\$?[A-Z]+\$?\d+:\$?[A-Z]+\$?\d+)$/.exec(f); if (m) list = await this.listAt(m[1]?.replace(/''/g, "'") || o.name, range(m[2])); } if (list?.length) k.lists[byCol(g.c)] = list; }
    /* Colours: group cells that look alike into named styles. */
    const name = new Map(), style = s => { const j = JSON.stringify(s); if (!name.has(j)) { const n = s.fill ? near(s.fill) : s.text ? near(s.text) + '-text' : Object.keys(s).join('-'); let x = n, i = 2; while (k.styles[x]) x = `${n}-${i++}`; name.set(j, x); k.styles[x] = s; } return name.get(j); };
    const heads = cols.map((_, i) => cell(box.r, box.c + i)?.xf.style || {}), h0 = JSON.stringify(heads[0]); if (h0 !== '{}' && heads.every(h => JSON.stringify(h) === h0)) { k.styles.head = heads[0]; name.set(h0, 'head'); k.paint.push({ style: 'head', rows: 'headings', cols: 'all' }); }
    const groups = new Map(); if (key) cols.forEach((n, i) => { const by = new Map(); o.rows.forEach((r, j) => { const s = cell(box.r + 1 + j, box.c + i)?.xf.style; if (s && Object.keys(s).length && r[key]) { const w = style(s); by.set(w, [...(by.get(w) || []), r[key]]); } }); for (const [w, ids] of by) { const rows = ids.length === o.rows.length ? 'all' : ids, g = `${w}\n${JSON.stringify(rows)}`; groups.set(g, { style: w, rows, cols: [...(groups.get(g)?.cols || []), n] }); } }); k.paint.push(...groups.values());
    for (const f of kids(ws, 'conditionalFormatting')) { const g = range(f.a.sqref.split(' ')[0]); if (g.c < box.c || g.c > box.c2) continue; for (const x of kids(f, 'cfRule')) { if (kid(x, 'formula')?.t?.includes(MARK)) continue; const s = this.dxf[+x.a.dxfId], v = kid(x, 'formula')?.t || '', op = x.a.type === 'cellIs' ? { equal: 'is', greaterThan: 'over', lessThan: 'under' }[x.a.operator] : x.a.type === 'containsText' ? 'contains' : null; if (s && Object.keys(s).length && op && g.c === g.c2) k.rules.push({ style: style(s), col: byCol(g.c), op, value: op === 'contains' ? x.a.text : v.replace(/^"(.*)"$/, '$1') }); else k.keep[`colour rule ${addr(g.r, g.c)}`] = { rule: true, at: rangeText(g) }; } }
    if (kid(ws, 'sheetViews') && all(ws, 'pane').some(p => p.a.state?.startsWith('frozen'))) k.freeze = 'headings';
    for (const x of rl.values()) { if (x.type === 'pivotTable') { const p = kid(xml(await this.zip.text(x.path)), 'pivotTableDefinition'); k.keep[p.a.name] = { pivot: true, at: kid(p, 'location')?.a.ref.split(':')[0] || '' }; } if (x.type === 'drawing') await this.drawing(o, x.path); }
  }
  async drawing(o, path) {
    const d = xml(await this.zip.text(path)), rl = await rels(this.zip, path); let pics = 0;
    for (const a of d.k[0]?.k || []) { const fr = all(a, 'graphicFrame')[0], c = fr && all(fr, 'chart')[0], from = kid(a, 'from'), at = from ? addr(+kid(from, 'row').t, +kid(from, 'col').t) : '', nm = all(a, 'cNvPr')[0]?.a.name || `picture ${++pics}`; if (!c) { if (a.k.length) o.look.keep[nm] = { [fr ? 'slicer' : 'picture']: true, ...(at ? { at } : {}) }; continue; }
      const p = rl.get(c.a.id)?.path, x = p && deep(xml(await this.zip.text(p)), 'chartSpace', 'chart'), area = kid(x, 'plotArea'), plot = area?.k.filter(e => /Chart$/.test(e.n)) || [], P = plot[0], ser = plot.flatMap(e => kids(e, 'ser')); const colOf = f => { const m = /!\$?([A-Z]+)\$?(\d+)/.exec(f || ''); return m && o.columns[colNo(m[1]) - o.box.c]; }, vals = ser.map(s => colOf(all(kid(s, 'val'), 'f')[0]?.t)).filter(Boolean), cat = colOf(all(kid(ser[0], 'cat'), 'f')[0]?.t);
      const type = { barChart: all(P, 'barDir')[0]?.a.val === 'bar' ? 'bar' : 'column', lineChart: 'line', pieChart: 'pie', bar3DChart: 'column', line3DChart: 'line', pie3DChart: 'pie' }[P?.n]; const title = all(kid(x, 'title'), 't').map(t => t.t).join(''), col = colour0(all(kid(ser[0], 'spPr'), 'solidFill')[0], this.theme);
      if (!type || plot.length > 1 || !vals.length) { o.look.keep[title || nm] = { chart: true, ...(at ? { at } : {}) }; continue; } o.look.charts[nm] = { [type]: true, ...(title ? { title } : {}), categories: cat || o.key || o.columns[0], values: vals.join(' + '), ...(col ? { colour: col } : {}) }; }
  }
  async listAt(name, g) { const s = this.sheets.find(x => x.name === name); if (!s) return null; const out = [], ws = kid(xml(await this.zip.text(s.path)), 'worksheet'); for (const R of kids(kid(ws, 'sheetData'), 'row')) for (const C of kids(R, 'c')) { const p = C.a.r && ref(C.a.r); if (p && p.r >= g.r && p.r <= g.r2 && p.c >= g.c && p.c <= g.c2) { const v = kid(C, 'v')?.t; out.push(C.a.t === 's' ? plain(this.strings[+v]?.md) : v ?? plain(richText(kid(C, 'is')))); } } return out.filter(Boolean); }
}
const colour0 = (f, theme) => { const s = kid(f, 'srgbClr'), t = kid(f, 'schemeClr'); if (s) return '#' + s.a.val.toUpperCase(); const i = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].indexOf(t?.a.val); return i >= 0 && theme[i] ? hex(theme[i]) : null; };
export const near = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (d < 9) return mx > 245 ? 'white' : mx < 60 ? 'black' : 'grey'; const H = (mx === r ? (g - b) / d + 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 % 360; return H < 15 || H >= 340 ? 'red' : H < 40 ? 'orange' : H < 68 ? 'yellow' : H < 170 ? 'green' : H < 200 ? 'teal' : H < 255 ? 'blue' : H < 300 ? 'purple' : 'pink'; };
/* A piece with no formatting of its own takes the cell's. That's how Excel stores a cell whose first word is bold. */
function richText(si, cell) {
  if (!si) return ''; const text = e => (kid(e, 't')?.t || '').replace(/\r\n?/g, '\n'), r = kids(si, 'r'); if (!r.length) return toMd([{ v: text(si) }]);
  return toMd(r.map(x => { const p = kid(x, 'rPr'), c = !p && cell ? cell : null, has = (n, k) => p ? on(p, n) : k === 'u' ? c?.u : c?.style[k]; return { v: text(x), ...(has('b', 'bold') ? { b: true } : {}), ...(has('i', 'italic') ? { i: true } : {}), ...(has('strike', 'strike') ? { s: true } : {}), ...(has('u', 'u') ? { u: true } : {}) }; }));
}
/* E2*F2 on row 2 becomes [@Chance]*[@Impact], which reads the same on every row. */
const friendly = (f, box, cols, table) => { f = f.replace(/^=/, ''); if (table) f = f.replaceAll(`${table}[[#This Row],[`, '[@[').replace(/\[@\[([\w ]+)\]\]/g, (m, n) => / /.test(n) ? m : `[@${n}]`); return f.replace(/(?<![\w!$.:'"(\[])\$?([A-Z]{1,3})(\d+)(?![\w(:])|(?<=\()\$?([A-Z]{1,3})(\d+)(?![\w(:])/g, (m, a, r, b, q) => { const n = cols[colNo(a || b) - box.c]; return +(r || q) === box.r + 2 && n ? / /.test(n) ? `[@[${n}]]` : `[@${n}]` : m; }); };
export function guessKey(s) { const ok = c => s.rows.length && s.rows.every(r => r[c]) && new Set(s.rows.map(r => r[c])).size === s.rows.length && !s.look.formulas[c]; return s.columns.find(c => /^(id|ref|key|no\.?|number|item)$|\bid$/i.test(c) && ok(c)) || (ok(s.columns[0]) && s.rows.every(r => !isNumber(r[s.columns[0]]) && r[s.columns[0]].length <= 24 && !r[s.columns[0]].includes('\n')) ? s.columns[0] : null); }

/* ---------- Changing cells in a closed workbook ---------- */
const runXml = (r, f0) => `<r>${r.b || r.i || r.s || r.u || f0 ? `<rPr>${r.b ? '<b/>' : ''}${r.i ? '<i/>' : ''}${r.s ? '<strike/>' : ''}${r.u ? '<u/>' : ''}${f0}</rPr>` : ''}<t xml:space="preserve">${xesc(r.v)}</t></r>`;
export const isNumber = s => /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(s) && s.replace(/[-.]/g, '').length <= 15;
function cellXml(at, s, md, xf, was, f0) {
  const A = `r="${at}"${s != null ? ` s="${s}"` : ''}`, p = plain(md), runs = inline(md), fancy = runs.some(r => r.b || r.i || r.s || r.u); if (md === '') return `<c ${A}/>`;
  if (!fancy) { if (isDateFormat(xf?.format) && dateSerial(p) != null) return `<c ${A}><v>${dateSerial(p)}</v></c>`; if (/^(TRUE|FALSE)$/.test(p) && (!was || was === 'b')) return `<c ${A} t="b"><v>${p === 'TRUE' ? 1 : 0}</v></c>`; if (isNumber(p) && !['s', 'inlineStr', 'str'].includes(was) && xf?.format !== '@') return `<c ${A}><v>${p}</v></c>`; }
  return `<c ${A} t="inlineStr"><is>${fancy ? runs.map(r => runXml(r, f0)).join('') : `<t xml:space="preserve">${xesc(p)}</t>`}</is></c>`;
}
const fontOf = book => (book.font0?.k || []).filter(e => ['sz', 'color', 'rFont', 'name', 'family'].includes(e.n)).map(e => `<${e.n === 'name' ? 'rFont' : e.n} ${Object.entries(e.a).map(([k, v]) => `${k}="${xesc(v)}"`).join(' ')}/>`).join('');
async function sumOnOpen(book, z) { const w = await z.text(book.path); z.set(book.path, /<calcPr\b/.test(w) ? w.replace(/<calcPr\b([^>]*?)(\/?)>/, (m, a, e) => `<calcPr${a.replace(/\sfullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"${e}>`) : w.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>')); }
/* Excel's own list of which cells hold formulas. If it names a cell that no longer has one, Excel won't open the file. Without the list, Excel makes a new one. */
async function dropChain(book, z) { const f = [...book.rels].find(([, r]) => r.type === 'calcChain'); if (!f || !z.has(f[1].path)) return; const rp = relsOf(book.path), id = f[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); z.delete(f[1].path); z.set(rp, (await z.text(rp)).replace(RegExp(`<Relationship\\b[^>]*\\sId="${id}"[^>]*/>`), '')); z.set('[Content_Types].xml', (await z.text('[Content_Types].xml')).replace(RegExp(`<Override\\b[^>]*PartName="/${f[1].path.replace(/\./g, '\\.')}"[^>]*/>`), '')); }
/* writes = [{ id, col, to }], add = [{ col: value }]. Returns new bytes. Refuses anything it can't do safely, and says why. */
export async function patch(book, sheet, { writes = [], add = [], look }) {
  const z = book.zip, { box, columns, rows, key, table } = sheet; let x = await z.text(sheet.path); if (/<\w+:sheetData/.test(x)) throw Error('This workbook was saved by another program in a way that can’t be changed safely here. Open it in Excel and save it once.');
  const f0 = fontOf(book), rowRe = n => RegExp(`<row(?=[^>]*\\sr="${n}")[^>]*?(?:/>|>[\\s\\S]*?</row>)`);
  const setCell = (r, c, make) => { const at = addr(r, c), m = rowRe(r + 1).exec(x); if (!m) throw Error(`Row ${r + 1} can’t be found in the workbook.`); let R = m[0]; if (R.endsWith('/>') && !R.includes('</row>') && !R.includes('<c')) R = R.slice(0, -2) + '></row>'; const cm = RegExp(`<c(?=[^>]*\\sr="${at}")[^>]*?(?:/>|>[\\s\\S]*?</c>)`).exec(R), attr = n => cm && RegExp(`^<c[^>]*\\s${n}="([^"]*)"`).exec(cm[0])?.[1], put = make({ s: attr('s'), t: attr('t'), old: cm?.[0] || '' });
    if (cm) R = R.slice(0, cm.index) + put + R.slice(cm.index + cm[0].length); else { let i = R.length - 6; for (const q of R.matchAll(/<c\s[^>]*?\br="([A-Z]+)\d+"/g)) if (colNo(q[1]) > c) { i = q.index; break; } R = R.slice(0, i) + put + R.slice(i); } x = x.slice(0, m.index) + R + x.slice(m.index + m[0].length); };
  const k = look || sheet.look, after = rows.map(r => ({ ...r }));
  for (const w of writes) { const i = rows.findIndex(r => r[key] === w.id), c = columns.indexOf(w.col); if (i < 0 || c < 0) throw Error(`${w.id} can’t be found in the workbook.`); setCell(box.r + 1 + i, box.c + c, o => { if (/<f[ >/]/.test(o.old)) throw Error(`“${w.col}” in ${w.id} is a formula, so it wasn’t changed.`); return cellXml(addr(box.r + 1 + i, box.c + c), o.s, w.to, book.xf[+(o.s || 0)], o.t, f0); }); after[i][w.col] = w.to; }
  const sums = new Set(writes.map(w => w.id)); after.forEach((r, i) => { if (!sums.has(r[key])) return; for (const [col, v] of Object.entries(recalc(sheet.look, r))) if (columns.includes(col)) setCell(box.r + 1 + i, box.c + columns.indexOf(col), o => /<v>/.test(o.old) ? o.old.replace(/<v>[^<]*<\/v>/, `<v>${v}</v>`).replace(/ t="str"/, '') : o.old); });
  if (add.length) {
    if (table?.totals) throw Error('This table has a total row, so new rows must be added in Excel.'); if (rowRe(box.r2 + 2).test(x) && /<v>|<is>/.test(rowRe(box.r2 + 2).exec(x)[0])) throw Error('There’s something under the table, so new rows must be added in Excel.');
    const base = box.r2 + 1, tpl = rowRe(base).exec(x), sOf = c => RegExp(`<c(?=[^>]*\\sr="${addr(box.r2, c)}")[^>]*?\\ss="(\\d+)"`).exec(tpl?.[0] || '')?.[1], fOf = c => { const m = RegExp(`<c(?=[^>]*\\sr="${addr(box.r2, c)}")[^>]*?>[\\s\\S]*?</c>`).exec(tpl?.[0] || ''); return /<f>([^<]*)<\/f>/.exec(m?.[0] || '')?.[1]; };
    const made = add.map((r, n) => { const R = base + n; const sumsR = recalc(sheet.look, r); return `<row r="${R + 1}">${columns.map((name, i) => { const c = box.c + i, s = sOf(c); if (sheet.look.formulas[name]) { const f = table?.cols[i]?.formula ? xesc(table.cols[i].formula) : fOf(c)?.replace(/(\$?[A-Z]{1,3})(\d+)(?!\w)/g, (m, a, q) => +q === base ? a + (R + 1) : m); return f ? `<c r="${addr(R, c)}"${s ? ` s="${s}"` : ''}><f>${f}</f>${sumsR[name] != null ? `<v>${sumsR[name]}</v>` : ''}</c>` : ''; } return r[name] ? cellXml(addr(R, c), s, r[name], book.xf[+(s || 0)], null, f0) : s ? `<c r="${addr(R, c)}" s="${s}"/>` : ''; }).join('')}</row>`; }).join('');
    for (let n = 0; n < add.length; n++) x = x.replace(rowRe(base + n + 1), ''); x = tpl ? x.slice(0, tpl.index + tpl[0].length) + made + x.slice(tpl.index + tpl[0].length) : x.replace('</sheetData>', made + '</sheetData>');
    const end = base + add.length, grow = s => s.split(' ').map(q => { const g = range(q); return g.r2 === box.r2 && g.r > box.r - 1 && g.r2 > g.r - 1 && g.c >= box.c && g.c2 <= box.c2 ? rangeText({ ...g, r2: end - 1 }) : q; }).join(' ');
    x = x.replace(/(<(?:conditionalFormatting|dataValidation)\b[^>]*?\ssqref=")([^"]+)"/g, (m, a, s) => `${a}${grow(s)}"`).replace(/(<autoFilter\b[^>]*?\sref=")([^"]+)"/, (m, a, s) => `${a}${grow(s)}"`).replace(/(<dimension ref=")([^"]+)"/, (m, a, s) => { const g = range(s); return `${a}${rangeText({ ...g, r2: Math.max(g.r2, end - 1) })}"`; });
    if (table) z.set(table.path, (await z.text(table.path)).replace(/(\sref=")([^"]+)"/g, (m, a, s) => `${a}${grow(s)}"`));
  }
  z.set(sheet.path, x); await sumOnOpen(book, z);
  return z.write();
}

/* Puts rows in and takes rows out, anywhere in the list. The cells move and everything beside the list stays put.
   add = [{ row, after }] where after is the ID to follow, '' for the top. del = [id]. Refuses anything that would leave a formula or link pointing at the wrong row. */
export async function arrange(book, sheet, { add = [], del = [] }) {
  const z = book.zip, { box, columns, rows, key, table } = sheet, no = why => Error(`${why}, so rows can only be added in the middle or deleted in Excel itself.`); let x = noMarks(await z.text(sheet.path));
  if (/<\w+:sheetData/.test(x)) throw Error('This workbook was saved by another program in a way that can’t be changed safely here. Open it in Excel and save it once.'); if (table?.totals) throw no('This table has a total row'); if (sheet.merges.length) throw no('This sheet has merged cells');
  const plan = []; for (const a of add) if (!a.after) plan.push(a); rows.forEach((r, i) => { if (!del.includes(r[key])) plan.push({ from: i }); for (const a of add) if (a.after && a.after === r[key]) plan.push(a); }); for (const a of add) if (!plan.includes(a)) plan.push(a);
  const top = box.r + 1, was = rows.length, now = plan.length, last = box.r + was, inBox = r => r >= top && r <= last; if (!now) throw Error('A list needs at least one row, so the last one can’t be deleted here.');
  /* One pass over the rows: ours are taken apart, the rest are left alone. */
  const at = x.indexOf('<sheetData'), a0 = x.indexOf('>', at) + 1, a1 = x.indexOf('</sheetData>'); if (at < 0 || a1 < 0) throw no('The rows can’t be read'); const mine = new Map(), beside = new Map(), tags = new Map(), others = [];
  for (const m of x.slice(a0, a1).matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) { const n = +/\sr="(\d+)"/.exec(m[1])?.[1] - 1; if (Number.isNaN(n)) throw no('The rows aren’t numbered'); if (n < top || n > Math.max(last, box.r + now)) { others.push([n, m[0]]); continue; } const own = [], out = []; for (const c of (m[2] || '').matchAll(/<c\b(?:[^>]*?\/>|[^>]*?>[\s\S]*?<\/c>)/g)) { const p = ref(/\sr="([A-Z]+\d+)"/.exec(c[0])[1]); (p.c >= box.c && p.c <= box.c2 ? own : out).push([p.c, c[0]]); } if (n > last && own.some(c => /<v>|<is>|<f/.test(c[1]))) throw no('There’s something under the list'); mine.set(n, own); beside.set(n, out); tags.set(n, m[1]); }
  /* Shared formulas are written out in full first, because the row holding the original might move or go. */
  const step = (f, d) => f.replace(/("[^"]*")|(?<![\w!.:'\]])(\$?[A-Z]{1,3})(\$?)(\d+)(?![\w(!.])/g, (m, s, c, abs, r) => s || (abs ? m : `${c}${+r + d}`)), shared = new Map(), text = c => /<f\b[^>]*>([\s\S]*?)<\/f>/.exec(c)?.[1];
  for (const [n, own] of mine) for (const c of own) { const f = /<f\b([^>]*?)(?:\/>|>)/.exec(c[1]); if (!f) continue; if (/t="(array|dataTable)"/.test(f[1])) throw no('This list has an array formula'); if (/t="shared"/.test(f[1])) { const si = /si="(\d+)"/.exec(f[1])[1], t = text(c[1]); if (t) shared.set(si, { n, col: c[0], t }); const s = shared.get(si); if (!s || s.col !== c[0]) throw no('A formula is shared across columns'); c[1] = c[1].replace(/<f\b[^>]*?(?:\/>|>[\s\S]*?<\/f>)/, `<f>${step(s.t, n - s.n)}</f>`); } }
  /* A formula in our rows may only look along its own row, or at something outside the list. Nothing elsewhere may point at one of our rows by its address. */
  const touches = (f, own) => [...f.replace(/"[^"]*"/g, '').matchAll(/(?<![\w!.'\]])\$?[A-Z]{1,3}\$?(\d+)(?::\$?[A-Z]{1,3}\$?(\d+))?(?![\w(!])/g)].some(m => { const a = +m[1] - 1, b = m[2] ? +m[2] - 1 : a; return (m[2] ? a <= last && b >= top && !(a <= top && b >= last) : inBox(a) && a !== own); });
  for (const [n, own] of mine) for (const c of own) { const t = text(c[1]); if (t && touches(t, n)) throw no('A formula in the list looks at another row'); } for (const [, out] of beside) for (const c of out) { const t = text(c[1]); if (t && touches(t, -1)) throw no('A formula beside the list points at one of its rows'); } for (const [, r] of others) for (const m of r.matchAll(/<f\b[^>]*>([\s\S]*?)<\/f>/g)) if (touches(m[1], -1)) throw no('A formula under the list points at one of its rows');
  const nm = sheet.name.replace(/'/g, "''"), named = RegExp(`(?:'${nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'|(?<![\\w'])${nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})!(\\$?[A-Z]{1,3})(\\$?)(\\d+)(?::(\\$?[A-Z]{1,3})(\\$?)(\\d+))?`, 'g'), spans = m => m[6] && +m[3] - 1 <= top && +m[6] - 1 >= last;
  for (const s of book.sheets) if (s.path !== sheet.path) for (const m of (unx(await z.text(s.path) || '')).matchAll(/<f\b[^>]*>([\s\S]*?)<\/f>/g)) for (const q of m[1].matchAll(named)) { const a = +q[3] - 1, b = q[6] ? +q[6] - 1 : a; if (a <= last && b >= top && !spans(q)) throw no(`A formula on “${s.name}” points at one of these rows`); }
  for (const m of x.matchAll(/<hyperlink\b[^>]*?\sref="([^"]+)"/g)) { const g = range(m[1]); if (g.r <= last && g.r2 >= top) throw no('Some rows have links'); } for (const r of (await rels(z, sheet.path)).values()) if (r.type === 'comments') for (const m of (await z.text(r.path) || '').matchAll(/<comment\b[^>]*?\sref="([^"]+)"/g)) if (inBox(ref(m[1]).r)) throw no('Some rows have comments');
  const newLast = box.r + now, resize = (s, strict) => s.split(' ').map(q => { const g = range(q); if (g.c2 < box.c || g.c > box.c2 || g.r > last || g.r2 < top) return q; if (g.r <= top && g.r2 >= last) return rangeText({ ...g, r2: g.r2 === last ? newLast : g.r2 }); if (strict) throw no('A colour rule or list covers only some of the rows'); return q; }).join(' ');
  x.replace(/<(?:conditionalFormatting|dataValidation)\b[^>]*?\ssqref="([^"]+)"/g, (m, s) => { resize(s, true); return m; });
  /* Build the rows again in their new order. */
  const f0 = fontOf(book), attr = (c, n) => RegExp(`^<c[^>]*\\s${n}="([^"]*)"`).exec(c)?.[1], tpl = mine.get(last) || [], out = [];
  for (let j = 0; j < Math.max(was, now); j++) { const R = top + j, p = plan[j]; let cells = [], tag = (tags.get(R) || ` r="${R + 1}"`).replace(/\s(?:ht|customHeight)="[^"]*"/g, '');
    if (p?.from != null) { const src = top + p.from; cells = (mine.get(src) || []).map(([c, s]) => [c, s.replace(/(\sr=")[A-Z]+\d+"/, `$1${addr(R, c)}"`).replace(/(<f\b[^>]*>)([\s\S]*?)(<\/f>)/, (m, a, f, b) => a + step(f, R - src) + b)]); tag += (/\sht="[^"]*"/.exec(tags.get(src) || '')?.[0] || '') + (/\scustomHeight="[^"]*"/.exec(tags.get(src) || '')?.[0] || ''); }
    else if (p) { const sums = recalc(sheet.look, p.row); cells = columns.map((name, i) => { const c = box.c + i, t = tpl.find(q => q[0] === c)?.[1] || '', s = attr(t, 's'); if (sheet.look.formulas[name]) { const f = text(t); return f ? [c, `<c r="${addr(R, c)}"${s ? ` s="${s}"` : ''}><f>${step(f, R - last)}</f>${sums[name] != null ? `<v>${sums[name]}</v>` : ''}</c>`] : null; } return p.row[name] ? [c, cellXml(addr(R, c), s, p.row[name], book.xf[+(s || 0)], null, f0)] : s ? [c, `<c r="${addr(R, c)}" s="${s}"/>`] : null; }).filter(Boolean); }
    out.push([R, `<row${tag}>${[...cells, ...(beside.get(R) || [])].sort((a, b) => a[0] - b[0]).map(c => c[1]).join('')}</row>`]); }
  x = x.slice(0, a0) + [...others, ...out].sort((a, b) => a[0] - b[0]).map(r => r[1]).join('') + x.slice(a1);
  x = x.replace(/(<(?:conditionalFormatting|dataValidation)\b[^>]*?\ssqref=")([^"]+)"/g, (m, a, s) => `${a}${resize(s)}"`).replace(/(<autoFilter\b[^>]*?\sref=")([^"]+)"/, (m, a, s) => `${a}${resize(s)}"`).replace(/(<dimension ref=")([^"]+)"/, (m, a, s) => { const g = range(s); return `${a}${rangeText({ ...g, r2: Math.max(g.r2, newLast) })}"`; });
  if (table) z.set(table.path, (await z.text(table.path)).replace(/(\sref=")([^"]+)"/g, (m, a, s) => { const g = range(s); return `${a}${rangeText({ ...g, r2: g.r2 === last ? newLast : g.r2 })}"`; }));
  /* Charts and whole-column sums keep covering the whole list. */
  const follow = s => s.replace(named, (...m) => { if (!spans(m) || +m[6] - 1 !== last) return m[0]; return m[0].replace(/\d+$/, String(newLast + 1)); });
  for (const p of z.names()) if (/^xl\/charts\/chart[^/]*\.xml$/.test(p)) z.set(p, (await z.text(p)).replace(/(<c:f>)([^<]*)(<\/c:f>)/g, (m, a, f, b) => a + follow(f) + b)); for (const s of book.sheets) if (s.path !== sheet.path) { const t = await z.text(s.path), n = t.replace(/(<f\b[^>]*>)([^<]*)(<\/f>)/g, (m, a, f, b) => a + xesc(follow(unx(f))) + b); if (named.test(unx(t)) && n !== t) z.set(s.path, n); named.lastIndex = 0; }
  z.set(sheet.path, x); await dropChain(book, z); await sumOnOpen(book, z); return z.write();
}
/* A new column at the right-hand end. */
export async function addColumn(book, sheet, { name, values = {}, list }) {
  const z = book.zip, { box, columns, rows, key, table } = sheet, c = box.c2 + 1, f0 = fontOf(book); let x = await z.text(sheet.path); if (columns.includes(name)) throw Error(`There’s already a column called “${name}”.`); if (sheet.merges.length && sheet.merges.some(g => g.c + g.w > columns.length)) throw Error('Add this column in Excel.');
  for (let r = box.r; r <= box.r2 + (table?.totals || 0); r++) { const m = RegExp(`<c(?=[^>]*\\sr="${addr(r, c)}")[^>]*?(?:/>|>([\\s\\S]*?)</c>)`).exec(x); if (m && /<v>|<is>/.test(m[1] || '')) throw Error('There’s something beside the list, so add this column in Excel.'); }
  const put = (r, md) => { const m = RegExp(`<row(?=[^>]*\\sr="${r + 1}")[^>]*?(?:/>|>[\\s\\S]*?</row>)`).exec(x); if (!m) return; let R = m[0].replace(RegExp(`<c(?=[^>]*\\sr="${addr(r, c)}")[^>]*?(?:/>|>[\\s\\S]*?</c>)`), ''); if (!R.includes('</row>')) R = R.slice(0, -2) + '></row>'; const s = RegExp(`<c(?=[^>]*\\sr="${addr(r, box.c)}")[^>]*?\\ss="(\\d+)"`).exec(R)?.[1]; let i = R.length - 6; for (const q of R.matchAll(/<c\s[^>]*?\br="([A-Z]+)\d+"/g)) if (colNo(q[1]) > c) { i = q.index; break; } x = x.slice(0, m.index) + (R.slice(0, i) + cellXml(addr(r, c), s, md, null, 's', f0) + R.slice(i)).replace(/\sspans="[^"]*"/, '') + x.slice(m.index + m[0].length); };
  put(box.r, name); rows.forEach((r, i) => put(box.r + 1 + i, (Array.isArray(values) ? values[i] : values[r[key]]) || '')); x = x.replace(/(<dimension ref=")([^"]+)"/, (m, a, s) => { const g = range(s); return `${a}${rangeText({ ...g, c2: Math.max(g.c2, c) })}"`; });
  if (list?.length && !list.some(v => v.includes(','))) { const a = colName(c), v = `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${a}${box.r + 2}:${a}${box.r + 1 + rows.length}"><formula1>"${xesc(list.join(','))}"</formula1></dataValidation>`; if (/<dataValidations\b[^>]*>/.test(x)) x = x.replace(/<dataValidations\b[^>]*>/, m => m.replace(/count="(\d+)"/, (q, n) => `count="${+n + 1}"`) + v); else { const i = x.slice(x.indexOf('</sheetData>')).search(/<(?:hyperlinks|printOptions|pageMargins|pageSetup|headerFooter|rowBreaks|colBreaks|customProperties|cellWatches|ignoredErrors|smartTags|drawing|legacyDrawing|legacyDrawingHF|picture|oleObjects|controls|webPublishItems|tableParts|extLst)\b|<\/worksheet>/) + x.indexOf('</sheetData>'); x = `${x.slice(0, i)}<dataValidations count="1">${v}</dataValidations>${x.slice(i)}`; } }
  if (table) { let t = await z.text(table.path); const grow = s => { const g = range(s); return rangeText({ ...g, c2: g.c2 === box.c2 ? c : g.c2 }); }, id = Math.max(0, ...[...t.matchAll(/<tableColumn\b[^>]*?\sid="(\d+)"/g)].map(m => +m[1])) + 1; t = t.replace(/(<table\b[^>]*?\sref=")([^"]+)"/, (m, a, s) => `${a}${grow(s)}"`).replace(/(<autoFilter\b[^>]*?\sref=")([^"]+)"/, (m, a, s) => `${a}${grow(s)}"`).replace(/<tableColumns count="(\d+)"/, (m, n) => `<tableColumns count="${+n + 1}"`).replace('</tableColumns>', `<tableColumn id="${id}" name="${xesc(name)}"/></tableColumns>`); z.set(table.path, t); } else x = x.replace(/(<autoFilter\b[^>]*?\sref=")([^"]+)"/, (m, a, s) => { const g = range(s); return `${a}${rangeText({ ...g, c2: g.c2 === box.c2 ? c : g.c2 })}"`; });
  z.set(sheet.path, x); return z.write();
}

/* ---------- Our files, carried inside the workbook ---------- */
const b64 = b => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); }, unb64 = s => Uint8Array.from(atob(s.trim()), c => c.charCodeAt(0));
/* One part for each file. Excel keeps these ("custom XML parts") when it saves, and an add-in can read them while the workbook is open.
   Markdown convenience copies and the README are stored in plain CDATA so laypeople unzipping .md.xlsx or AI agents (e.g. Copilot) can read them directly. */
const cdataSafe = s => String(s).replace(/]]>/g, ']]]]><![CDATA[>');
export const packPart = async (path, text, { plain = false } = {}) => plain
  ? `<sheetmd xmlns="${NS}" path="${xesc(path)}" encoding="plain"><![CDATA[\n${cdataSafe(text)}\n]]></sheetmd>`
  : `<sheetmd xmlns="${NS}" path="${xesc(path)}" packed="deflate">${b64(await deflate(new TextEncoder().encode(text)))}</sheetmd>`;
export async function unpackPart(s) {
  const root = xml(s), e = kid(root, 'sheetmd') || kid(root, 'req');
  if (!e || !/^[\w][\w ./()-]*$/.test(e.a.path || '') || e.a.path.includes('..')) return null;
  if (e.a.encoding === 'plain') return [e.a.path, e.t.replace(/^\n/, '').replace(/\n$/, '')];
  try { return [e.a.path, new TextDecoder().decode(await inflate(unb64(e.t)))]; } catch { return null; }
}
export const isOwnPart = (z, p) => mine(z, p);
const mine = async (z, p) => { if (!p || !/^customXml\/item\d+\.xml$/.test(p)) return false; const head = (await z.text(p))?.slice(0, 400) || ''; return NAMESPACES.some(ns => head.includes(ns)); };
const DERIVED = /^(sheetmd-readme\.txt|markdown\/.+\.md)$/;
export async function readKept(zip, { includeDerived = false } = {}) {
  const out = {};
  for (const p of zip.names()) if (await mine(zip, p)) {
    const f = await unpackPart(await zip.text(p));
    if (f && (includeDerived || !DERIVED.test(f[0]))) out[f[0]] = f[1];
  }
  return out;
}
export async function writeKept(zip, files) {
  const wb = [...(await rels(zip, '')).values()].find(r => r.type === 'officeDocument').path, rp = relsOf(wb); let rx = await zip.text(rp) || '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>', ct = await zip.text('[Content_Types].xml');
  for (const p of zip.names()) if (await mine(zip, p)) { const n = /\d+/.exec(p)[0]; zip.delete(p); zip.delete(`customXml/_rels/item${n}.xml.rels`); zip.delete(`customXml/itemProps${n}.xml`); rx = rx.replace(RegExp(`<Relationship\\b[^>]*Target="[^"]*customXml/item${n}\\.xml"[^>]*/>`), ''); ct = ct.replace(RegExp(`<Override\\b[^>]*PartName="/customXml/itemProps${n}\\.xml"[^>]*/>`), ''); }
  const entries = [];
  if (Object.keys(files).length) {
    entries.push(['sheetmd-readme.txt', README_TEXT, true]);
    for (const [path, text] of Object.entries(files)) {
      if (DERIVED.test(path)) continue;
      if (/^accepted\/([^/]+)\.json$/.test(path)) {
        try { const parsed = JSON.parse(text); if (typeof parsed?.text === 'string') entries.push([`markdown/${path.slice(9, -5)}.md`, parsed.text, true]); } catch { /* ignore */ }
      }
      entries.push([path, text, false]);
    }
  }
  let n = 1, id = 1; for (const [path, text, plain] of entries) {
    while (zip.has(`customXml/item${n}.xml`)) n++; while (rx.includes(`"rIdReq${id}"`)) id++; const guid = `{${crypto.randomUUID().toUpperCase()}}`;
    zip.set(`customXml/item${n}.xml`, await packPart(path, text, { plain })); zip.set(`customXml/itemProps${n}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<ds:datastoreItem ds:itemID="${guid}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"><ds:schemaRefs><ds:schemaRef ds:uri="${NS}"/></ds:schemaRefs></ds:datastoreItem>`);
    zip.set(`customXml/_rels/item${n}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXmlProps" Target="itemProps${n}.xml"/></Relationships>`);
    const up = '../'.repeat(folder(wb).split('/').filter(Boolean).length); rx = rx.replace('</Relationships>', `<Relationship Id="rIdReq${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml" Target="${up}customXml/item${n}.xml"/></Relationships>`);
    ct = ct.replace('</Types>', `<Override PartName="/customXml/itemProps${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.customXmlProperties+xml"/></Types>`); if (!/Extension="xml"/i.test(ct)) ct = ct.replace(/(<Types[^>]*>)/, '$1<Default Extension="xml" ContentType="application/xml"/>');
  }
  zip.set(rp, rx); zip.set('[Content_Types].xml', ct); return zip;
}

/* ---------- A new workbook ---------- For a Markdown file that has no workbook yet. Values, colours, lists and widths. Charts need Excel, so they're drawn later by the add-in. */
export async function newWorkbook(name, m) {
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', cols = m.columns, xf = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>', '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>', '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>'];
  const n = m.rows.length, end = addr(Math.max(1, n), cols.length - 1), dates = new Set(cols.filter(c => n && m.rows.some(r => r[c]) && m.rows.every(r => !r[c] || dateSerial(r[c]) != null))), wide = c => m.look.widths[c] || Math.min(50, Math.max(9, ...[c, ...m.rows.map(r => plain(r[c] || ''))].map(s => s.length + 2)));
  const rows = [`<row r="1">${cols.map((c, i) => `<c r="${addr(0, i)}" s="1" t="inlineStr"><is><t xml:space="preserve">${xesc(c)}</t></is></c>`).join('')}</row>`, ...m.rows.map((r, j) => `<row r="${j + 2}">${cols.map((c, i) => cellXml(addr(j + 1, i), dates.has(c) ? 2 : 0, r[c] || '', dates.has(c) ? { format: 'd/mm/yyyy' } : null, null, '')).join('')}</row>`)];
  const dv = Object.entries(m.look.lists).filter(([c, v]) => cols.includes(c) && v.join(',').length < 255 && !v.some(x => x.includes(','))).map(([c, v]) => { const a = colName(cols.indexOf(c)); return `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${a}2:${a}${Math.max(2, n + 1)}"><formula1>"${xesc(v.join(','))}"</formula1></dataValidation>`; });
  const z = new Zip(); z.set('[Content_Types].xml', `${H}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/></Types>`);
  z.set('_rels/.rels', `${H}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`).set('xl/workbook.xml', `${H}<workbook xmlns="${M}" xmlns:r="${R}"><sheets><sheet name="${xesc(name.replace(/[\\/?*:[\]]/g, ' ').slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  z.set('xl/_rels/workbook.xml.rels', `${H}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>`).set('xl/worksheets/_rels/sheet1.xml.rels', `${H}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/table" Target="../tables/table1.xml"/></Relationships>`);
  z.set('xl/styles.xml', `${H}<styleSheet xmlns="${M}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF107C41"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3">${xf.join('')}</cellXfs></styleSheet>`);
  z.set('xl/tables/table1.xml', `${H}<table xmlns="${M}" id="1" name="Table1" displayName="Table1" ref="A1:${end}"><autoFilter ref="A1:${end}"/><tableColumns count="${cols.length}">${cols.map((c, i) => `<tableColumn id="${i + 1}" name="${xesc(c)}"/>`).join('')}</tableColumns><tableStyleInfo name="TableStyleLight1" showRowStripes="0"/></table>`);
  z.set('xl/worksheets/sheet1.xml', `${H}<worksheet xmlns="${M}" xmlns:r="${R}"><dimension ref="A1:${end}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${wide(c)}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.join('')}</sheetData>${dv.length ? `<dataValidations count="${dv.length}">${dv.join('')}</dataValidations>` : ''}<tableParts count="1"><tablePart r:id="rId1"/></tableParts></worksheet>`); return z.write();
}
