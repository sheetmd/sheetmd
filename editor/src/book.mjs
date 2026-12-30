/* A new workbook with a sheet for each text file. The engine makes a workbook with one sheet, so each is made that way and they're put together. */
import { newWorkbook } from '../../core/xlsx.mjs';
import { Zip } from '../../core/zip.mjs';
import { emptyLook } from '../../core/table.mjs';

/* Excel allows 31 characters in a sheet name, leaves some out, and doesn't allow the same name twice. */
export function tabNames(names) { const had = new Set(); return names.map(n => { const b = n.replace(/[\\/?*:[\]]/g, ' ').replace(/^'+|'+$/g, '').trim() || 'Sheet'; let x = b.slice(0, 31).trim(); for (let i = 2; had.has(x.toLowerCase()); i++) x = `${b.slice(0, 30 - String(i).length).trim()} ${i}`; had.add(x.toLowerCase()); return x; }); }

/* IDs for rows that have none: B-01, B-02 and so on. */
export const idsFor = (n, prefix) => { const pad = Math.max(2, String(n).length); return Array.from({ length: n }, (_, i) => `${prefix}${String(i + 1).padStart(pad, '0')}`); };

/* tabs: [{ name, key, columns, rows }] */
export async function newBook(tabs) {
  const one = t => newWorkbook(t.name, { key: t.key, columns: t.columns, rows: t.rows, merges: [], look: emptyLook() }), z = await Zip.read(await one(tabs[0])); if (tabs.length === 1) return z.write();
  const add = async (part, tag, xml) => { const t = await z.text(part), i = t.lastIndexOf(tag); z.set(part, t.slice(0, i) + xml + t.slice(i)); };
  for (let i = 1; i < tabs.length; i++) {
    const n = i + 1, q = await Zip.read(await one(tabs[i])), sheet = /<sheet [^>]*\/>/.exec(await q.text('xl/workbook.xml'))[0]; z.set(`xl/worksheets/sheet${n}.xml`, await q.text('xl/worksheets/sheet1.xml'));
    z.set(`xl/worksheets/_rels/sheet${n}.xml.rels`, (await q.text('xl/worksheets/_rels/sheet1.xml.rels')).replace('table1.xml', `table${n}.xml`)); z.set(`xl/tables/table${n}.xml`, (await q.text('xl/tables/table1.xml')).replace(' id="1" name="Table1" displayName="Table1"', ` id="${n}" name="Table${n}" displayName="Table${n}"`));
    await add('xl/workbook.xml', '</sheets>', sheet.replace('sheetId="1"', `sheetId="${n}"`).replace('r:id="rId1"', `r:id="rIdS${n}"`)); await add('xl/_rels/workbook.xml.rels', '</Relationships>', `<Relationship Id="rIdS${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/>`);
    await add('[Content_Types].xml', '</Types>', `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/tables/table${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>`);
  } return z.write();
}
