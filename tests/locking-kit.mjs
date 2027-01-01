/* What the locking tests share: a made-up workbook with two linked sheets, a pretend person, and a look for anything readable. */
import { inflateRawSync } from 'node:zlib';
import { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { FileHost } from '../core/files.mjs';
import { Zip, newWorkbook, emptyLook, project as P } from '../core/index.mjs';
import { DiskFs } from '../cli/sheetmd.mjs';
import { person, saved } from '../cli/password.mjs';

export const WB = 'correct-horse-made-up-1', BOOK = 'Budget.md.xlsx', ITEMS = 'Items.sheet.md', SUPP = 'Suppliers.sheet.md';
/* Words that are in the sheets, and must never be in a file once it's locked. */
export const MARKS = ['ZEBRAFINCH', 'QUOKKASTONE', 'Desk lamps', 'Fern Supplies', 'Waiting for the landlord'];
export const items = d => `${d}/${ITEMS}`, supp = d => `${d}/${SUPP}`, bk = d => `${d}/${BOOK}`, raw = f => readFileSync(f, 'utf8'), bytes = f => new Uint8Array(readFileSync(f));

const sheet = (name, columns, rows, look = {}) => newWorkbook(name, { key: columns[0], columns, rows: rows.map(r => Object.fromEntries(columns.map((c, i) => [c, r[i]]))), merges: [], look: { ...emptyLook(), ...look } });
let made; async function workbook() {
  if (made) return made;
  const a = Zip.read(await sheet('Items', ['ID', 'Item', 'Status', 'Cost', 'Notes'], [['B-01', 'Shelves', 'On time', '1200', 'ZEBRAFINCH'], ['B-02', 'Desk lamps', 'On time', '5400', ''], ['B-03', 'Paint', 'Late', '80', 'Waiting for the landlord'], ['B-04', 'Rug', 'Done', '300', '']], { lists: { Status: ['On time', 'Late', 'Done'] }, checks: { Cost: { number: true, from: 0 } } }));
  const b = Zip.read(await sheet('Suppliers', ['ID', 'Name', 'Phone'], [['S-1', 'Fern Supplies', '555 0101'], ['S-2', 'QUOKKASTONE Ltd', '555 0102']])), put = async (p, f) => a.set(p, f(await a.text(p)));
  a.set('xl/worksheets/sheet2.xml', await b.text('xl/worksheets/sheet1.xml')); a.set('xl/worksheets/_rels/sheet2.xml.rels', (await b.text('xl/worksheets/_rels/sheet1.xml.rels')).replace('table1', 'table2')); a.set('xl/tables/table2.xml', (await b.text('xl/tables/table1.xml')).replace('id="1" name="Table1" displayName="Table1"', 'id="2" name="Table2" displayName="Table2"'));
  await put('xl/workbook.xml', s => s.replace('</sheets>', '<sheet name="Suppliers" sheetId="2" r:id="rId3"/></sheets>')); await put('xl/_rels/workbook.xml.rels', s => s.replace('</Relationships>', '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>'));
  await put('[Content_Types].xml', s => s.replace('</Types>', '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/tables/table2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/></Types>')); return made = await a.write();
}
/* An ordinary, readable, matching pair, as SheetMD leaves it. */
export async function pair(d) {
  mkdirSync(d, { recursive: true }); writeFileSync(bk(d), await workbook()); const h = new FileHost(new DiskFs(d), { real: true }); h.all = await h.fs.list(); const e = await h.open(h.all.find(p => p.endsWith(BOOK))); h.saved.set(e.path, Date.now());
  for (const [n, md] of [['Items', ITEMS], ['Suppliers', SUPP]]) { const r = P.link(e.store, await e.book.sheet(n), { excel: BOOK, md }); await h.saveText(e, r.link, r.text); } await h.commit(e); rmSync(`${d}/Budget.history.jsonl.gz`, { force: true }); return d;
}

/* Marker words in some bytes: as text, as Excel's two-byte text, as base64, or inside a zip. */
export function leaks(u8) {
  const b = Buffer.from(u8), hit = new Set(), look = x => { for (const m of MARKS) { const f = [Buffer.from(m), Buffer.from(m, 'utf16le')]; for (let o = 0; o < 3; o++) f.push(Buffer.from(Buffer.concat([Buffer.alloc(o), Buffer.from(m)]).toString('base64').slice(o ? o + 1 : 0, -4).replace(/=+$/, ''))); if (f.some(y => y.length > 6 && x.includes(y))) hit.add(m); } }; look(b);
  for (let i = 0; (i = b.indexOf('PK\x03\x04', i, 'latin1')) >= 0; i += 4) { const n = i + 30 + b.readUInt16LE(i + 26) + b.readUInt16LE(i + 28), z = b.readUInt32LE(i + 18); if (n + z <= b.length) try { look(b.readUInt16LE(i + 8) ? inflateRawSync(b.subarray(n, n + z)) : b.subarray(n, n + z)); } catch { /* not a real entry */ } } return [...hit];
}
/* Every byte any tool writes is looked at as it goes past, including files that are replaced a moment later. */
export const spill = []; const write = DiskFs.prototype.write; let block = null;
DiskFs.prototype.write = async function (p, b) { if (block?.test(p)) throw Error('power cut'); const l = leaks(typeof b === 'string' ? Buffer.from(b) : b); if (l.length) spill.push(`${p.split('/').pop()}: ${l}`); return write.call(this, p, b); };
/* As if the power went just before a file with this name was written. */
export async function cut(match, fn) { block = match; try { await fn(); } catch (e) { if (e.message !== 'power cut') throw e; } finally { block = null; } }

/* The pretend person. type: what they type, in order. Anything asked beyond that is a no. */
export const me = { type: [], yes: true, asked: [], shown: [], here: true };
person.here = () => me.here; person.ask = async o => { me.asked.push(o); return me.here ? me.type.shift() ?? null : null; }; person.confirm = async o => { me.asked.push({ ...o, confirm: true }); return me.here && me.yes; }; person.show = async o => { me.shown.push(o.password); return me.here; };
/* One at a time, so tests that run side by side don't answer each other's questions. */
let turn = Promise.resolve(); export const as = (type, fn) => { const p = turn.then(() => { me.type = [...type]; me.asked = []; me.shown = []; me.yes = true; return fn(); }); turn = p.catch(() => {}); return p; };
/* What this computer remembers. A Map, and never the real one. */
export const vault = new Map(); saved.works = true; saved.read = async k => vault.get(k) ?? null; saved.write = async (k, p) => { vault.set(k, p); return true; }; saved.remove = async k => vault.delete(k);
export const lines = () => { const l = []; const say = s => l.push(s); say.text = () => l.join('\n'); return say; };
export { existsSync };
