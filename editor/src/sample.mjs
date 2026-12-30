/* The sample project. It starts from a real linked workbook made in Excel, and the changes below are put through the engine,
   so its history and its waiting suggestions are the real thing. Only the names and dates are made up. */
import { FileHost } from '../../core/files.mjs';
import { newWorkbook } from '../../core/xlsx.mjs';
import { emptyLook, setValue } from '../../core/table.mjs';
import * as P from '../../core/project.mjs';
import { newSession, newId } from '../../core/history.mjs';
import book from '../../site/sample/Budget.md.xlsx';
import budget from '../../site/sample/Budget.md';
import snags from './sample-snags.md';

/* The guide has a folder for each way in: 1 starts from a spreadsheet, 2 starts from text files. */
export const SAMPLE = 'Cafe fit-out sample/', SCENARIOS = ['Cafe fit-out scenario 1/', 'Cafe fit-out scenario 2/'], pretend = p => p.startsWith('Cafe fit-out');
export async function addSample(files, people, dir) {
  const enc = s => new TextEncoder().encode(s), who = id => { const p = people.find(x => x.id === id) || people[0]; return { id: p.id, name: p.name }; }, at = h => Date.now() - h * 36e5, ses = id => newSession({ author: who(id), machine: { id: newId('M'), name: 'Sample' } });
  await files.write(`${dir}Budget.sheet.md`, enc(budget)); await files.write(`${dir}Budget.md.xlsx`, new Uint8Array(book)); await files.write(`${dir}Snag list.md`, enc(snags));
  const rows = [['S-01', 'Hartley Joinery', 'Counter, shelving', 'Ruth Hartley', '2027-01-15', 'Confirmed'], ['S-02', 'Coldline', 'Cool room', 'Dev Patel', '2027-01-22', 'Waiting'], ['S-03', 'Brightside Electrical', 'Lights, power', 'Mia Chen', '2027-02-05', 'Confirmed'], ['S-04', 'Northside Signs', 'Shop sign', 'Al Romano', '2026-12-18', 'Done']], columns = ['ID', 'Supplier', 'Work', 'Contact', 'On site', 'Status'];
  await files.write(`${dir}Suppliers.xlsx`, await newWorkbook('Suppliers', { key: 'ID', columns, rows: rows.map(r => Object.fromEntries(columns.map((c, i) => [c, r[i]]))), merges: [], look: { ...emptyLook(), lists: { Status: ['Confirmed', 'Waiting', 'Done'] } } }));
  const h = new FileHost(files), e = await h.open(`${dir}Budget.md.xlsx`), l = P.change(e.store, p => { p.links[0].md = 'Budget.sheet.md'; }).links[0]; let text = await h.readText(e, l);
  for (const [id, hours, row, col, to, side] of [['priya', 51, 'B-03', 'Quote', '19200', 'text'], ['tom', 27, 'B-03', 'Paid', '12000', 'sheet'], ['you', 5, 'B-01', 'Paid', '9000', 'text']]) {
    const sheet = await h.readSheet(e, l), r = await P.sync(e.store, l, sheet, setValue(text, row, col, to), { session: ses(id), from: side === 'sheet' ? 'sheet' : 'markdown', at: at(hours) }); await h.apply(e, l, sheet, r); text = r.text;
    const again = await P.sync(e.store, l, await h.readSheet(e, l), text, { session: ses(id), at: at(hours) + 900 }); text = again.text;
  }
  const waiting = {}; for (const [id, row, col, to, hours, was] of [['ai', 'B-02', 'Quote', '12400', 1.2, '11800'], ['priya', 'B-04', 'Item', 'Signage and window lettering', .6, 'Signage']]) { text = setValue(text, row, col, to); waiting[`${row}\n${col}`] = { by: who(id), at: at(hours), was, to }; }
  await h.saveText(e, l, text, who('ai').name); await h.commit(e); await files.set(`waiting:${dir}Budget.sheet.md`, waiting); return { book: `${dir}Budget.md.xlsx`, md: `${dir}Budget.sheet.md` };
}
