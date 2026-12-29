/* Extracts embedded Markdown, metadata, and verified change history from any .md.xlsx workbook.
   Works identically in Node.js (CLI / MCP) and in the browser (zero-upload HTML viewer). */
import { Book, readKept } from './xlsx.mjs';
import { Store, load, verify } from './history.mjs';
import { create, parse } from './table.mjs';
import { dress } from './vault.mjs';
import * as P from './project.mjs';

export async function extractWorkbook(bytes, filename = 'Workbook.md.xlsx') {
  const book = await Book.open(bytes);
  const kept = await readKept(book.zip);
  const store = new Store(kept);
  const proj = P.project(store);
  const isSheetMD = proj.links.length > 0;
  const allHistory = load(store);
  const badHistory = isSheetMD ? await verify(store) : [];
  const links = [];

  if (isSheetMD) {
    for (const l of proj.links) {
      const acc = P.accepted(store, l);
      const draft = store.read(`draft/${l.id}.md`);
      const sheet = await book.sheet(l.sheet).catch(() => null);
      const rawMarkdown = acc?.text || '';
      const stampedMarkdown = rawMarkdown ? await dress(rawMarkdown) : '';
      const parsed = rawMarkdown ? parse(rawMarkdown) : null;
      const history = load(store, l.id);
      links.push({
        id: l.id,
        sheet: l.sheet,
        md: l.md,
        linked: true,
        markdown: rawMarkdown,
        stampedMarkdown,
        draft: draft || null,
        columns: parsed?.model.columns || sheet?.columns || [],
        rows: sheet?.rows || acc?.rows || parsed?.model.rows || [],
        look: parsed?.model.look || sheet?.look || null,
        history
      });
    }
  } else {
    /* Plain .xlsx fallback: generate a read-only SheetMD Markdown preview for every visible sheet. */
    for (const s of book.sheets.filter(x => !x.hidden)) {
      const sheet = await book.sheet(s.name).catch(() => null);
      if (!sheet || !sheet.columns.length) continue;
      const md = create({
        settings: { excel: filename, sheet: sheet.name, id: sheet.key || sheet.columns[0] },
        intro: `# ${sheet.name}`,
        model: { ...sheet, key: sheet.key || sheet.columns[0] }
      });
      links.push({
        id: sheet.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        sheet: sheet.name,
        md: `${sheet.name}.md`,
        linked: false,
        markdown: md,
        stampedMarkdown: md,
        draft: null,
        columns: sheet.columns,
        rows: sheet.rows,
        look: sheet.look,
        history: []
      });
    }
  }

  return {
    filename,
    isSheetMD,
    project: proj,
    sheets: book.sheets.map(s => ({ name: s.name, hidden: s.hidden })),
    links,
    history: allHistory,
    integrity: { ok: badHistory.length === 0, problems: badHistory }
  };
}
