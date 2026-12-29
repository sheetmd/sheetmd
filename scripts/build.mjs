/* Builds SheetMD release artifacts (zero external dependencies):
   1. examples/project/   — Real self-contained SheetMD v0.2 sample workbook (Plan.md.xlsx + Risks.md + Actions.md + AGENTS.md)
   2. site/view/index.html & site/dist/SheetMD-Viewer.html — Self-contained zero-upload browser & offline HTML viewer
   3. site/demo/index.html — Step-by-step demo, running the engine on the files in examples/demo/ */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { Book, newWorkbook, writeKept, patch } from '../core/xlsx.mjs';
import { Zip } from '../core/zip.mjs';
import { Store, newSession } from '../core/history.mjs';
import { dress } from '../core/vault.mjs';
import { emptyLook, setValue } from '../core/table.mjs';
import { guardFiles } from '../skills/guard.mjs';
import * as P from '../core/project.mjs';

const at = p => new URL(p, import.meta.url);
const read = p => readFileSync(at(p), 'utf8');

async function bundle(list) {
  const done = new Set(); let out = 'const M = {};\n';
  for (const f of list) {
    const id = f.replace(/^.*\//, '').replace(/\.\w+$/, '');
    let s = read(f), head = '';
    s = s.replace(/^import\s+([\s\S]*?)\s+from\s+'([^']+)';[ \t]*/gm, (m, what, from) => {
      const src = from.replace(/^.*\//, '').replace(/\.\w+$/, '');
      const star = /^\*\s+as\s+(\w+)$/.exec(what);
      if (star) head += `const ${star[1]} = M.${src};\n`;
      else {
        const names = what.replace(/[{}\n]/g, ' ').split(',').map(x => x.trim()).filter(Boolean).map(x => x.split(/\s+as\s+/));
        head += done.has(src)
          ? `const { ${names.map(([a, b]) => b ? `${a}: ${b}` : a).join(', ')} } = M.${src};\n`
          : names.map(([a, b]) => `const ${b || a} = (...x) => M.${src}.${a}(...x);\n`).join('');
      }
      return '';
    });
    const names = Object.keys(await import(at(f)));
    s = s.replace(/^export \{[^}]*\};?[ \t]*$/gm, '').replace(/^export (?=const|let|function|class|async)/gm, '');
    out += `M.${id} = (() => {\n${head}${s}\nreturn { ${names.join(', ')} };\n})();\n`;
    done.add(id);
  }
  return out.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
}

async function buildSampleProject() {
  const look = {
    ...emptyLook(),
    lists: { Status: ['On track', 'Late', 'Done'] },
    widths: { ID: 8, Title: 32, Owner: 14, Status: 12, Due: 14, Description: 48 }
  };
  const initialRows = [
    { ID: 'R-01', Title: 'Slow filters on large sheets', Owner: 'Daniel', Status: 'On track', Due: '2027-01-15', Description: 'Show filtered results within **200 ms** even when merged cells and rules are active.' },
    { ID: 'R-02', Title: 'Atomic validation gate', Owner: 'Ana', Status: 'On track', Due: '2027-01-22', Description: 'Hold broken external edits whole and report exact line numbers so workbooks never corrupt.' },
    { ID: 'R-03', Title: 'Offline recipient viewer', Owner: 'Priya', Status: 'Done', Due: '2027-01-10', Description: 'Allow any layperson to inspect `.md.xlsx` locally in a browser with **zero uploads**.' }
  ];
  let bytes = await newWorkbook('Risks', { key: 'ID', columns: ['ID', 'Title', 'Owner', 'Status', 'Due', 'Description'], rows: initialRows, merges: [], look });
  let book = await Book.open(bytes);
  const store = new Store({});
  const sheet = await book.sheet('Risks');
  const linked = P.link(store, sheet, {
    excel: 'Plan.md.xlsx',
    md: 'Risks.md',
    intro: '# Project Risks\n\nReviewed **each Monday**. Linked to `Plan.md.xlsx` via the open [SheetMD](https://sheetmd.org) protocol.',
    look: {
      layout: 'items',
      level: 2,
      show: [
        { as: 'heading', cols: ['ID', 'Title'] },
        { as: 'list', cols: ['Owner', 'Status', 'Due'] },
        { as: 'text', cols: ['Description'] }
      ],
      checks: { Owner: { required: true }, Due: { date: true } }
    }
  });

  let mdText = linked.text;
  const dan = newSession({ author: { id: 'A-DAN0001', name: 'Daniel' }, machine: { id: 'M-DAN01', name: 'Workstation' } });
  const agent = newSession({ author: { id: 'A-CLAUDE1', name: 'claude-code' }, machine: { id: 'M-DAN01', name: 'Workstation' } });

  // Step 1: Human marks R-01 Late in Excel
  bytes = await patch(book, await book.sheet('Risks'), { writes: [{ id: 'R-01', col: 'Status', to: 'Late' }] });
  book = await Book.open(bytes);
  let r = await P.sync(store, linked.link, await book.sheet('Risks'), mdText, { session: dan, from: 'sheet', at: Date.UTC(2026, 11, 28, 9, 15) });
  mdText = r.text;

  // Step 2: Agent proposes an improved description on R-02 (accepted)
  mdText = setValue(mdText, 'R-02', 'Description', 'Hold broken external edits atomically and return exact **line-numbered fixes** so AI agents self-correct safely.');
  r = await P.sync(store, linked.link, await book.sheet('Risks'), mdText, { session: agent, from: 'file', at: Date.UTC(2026, 11, 29, 2, 30), note: 'Proposed via SheetMD MCP, accepted by Daniel' });
  if (r.writes.length) {
    bytes = await patch(book, await book.sheet('Risks'), r);
    book = await Book.open(bytes);
    r = await P.sync(store, linked.link, await book.sheet('Risks'), r.text, { session: agent, at: Date.UTC(2026, 11, 29, 2, 31) });
    mdText = r.text;
  }

  const z = Zip.read(bytes);
  await writeKept(z, Object.fromEntries(store.files));
  const finalBytes = await z.write();
  const stampedMd = await dress(mdText);

  const outDir = at('../examples/project/');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(new URL('Plan.md.xlsx', outDir), finalBytes);
  writeFileSync(new URL('Risks.md', outDir), stampedMd);

  const guards = guardFiles({ script: read('../skills/guard.ps1') });
  writeFileSync(new URL('AGENTS.md', outDir), guards['AGENTS.md']);

  return { bytes: finalBytes, md: stampedMd };
}

const sample = await buildSampleProject();
const CORE = ['rich', 'items', 'table', 'gate', 'diff', 'merge', 'review', 'history', 'project', 'zip', 'vault', 'xlsx', 'extract'];
const coreBundle = await bundle(CORE.map(n => `../core/${n}.mjs`));
const sampleB64 = Buffer.from(sample.bytes).toString('base64');
const iconB64 = Buffer.from(read('../site/icon.svg')).toString('base64');
const iconUri = `data:image/svg+xml;base64,${iconB64}`;
const tpl = read('./viewer-template.html')
  .replace('<!--FAVICON-->', () => `<link rel="icon" type="image/svg+xml" href="${iconUri}" />`)
  .replace('<!--BRAND_ICON-->', () => `<img src="${iconUri}" alt="SheetMD" width="26" height="26" style="display:block;" />`);
const builtViewer = tpl.replace('<!--CORE_BUNDLE-->', () => `<script>\n${coreBundle}\nglobalThis.SHEETMD_SAMPLE = "${sampleB64}";\n</script>`);

const demoTpl = read('./demo-template.html')
  .replace('<!--FAVICON-->', () => `<link rel="icon" type="image/svg+xml" href="${iconUri}" />`)
  .replace('<!--BRAND_ICON-->', () => `<img src="${iconUri}" alt="SheetMD" width="28" height="28" style="display:block;" />`);
/* The demo starts from three ordinary files in examples/demo/ that have never been linked. */
const demoBundle = await bundle([...CORE, 'files'].map(n => `../core/${n}.mjs`));
const text = f => read(`../examples/demo/${f}.md`).replace(/\r\n/g, '\n'), demoFiles = { budget: readFileSync(at('../examples/demo/Budget.xlsx')).toString('base64'), requirements: text('Requirements'), features: text('Feature list') };
const builtDemo = demoTpl.replace('<!--CORE_BUNDLE-->', () => `<script>\n${demoBundle}\nconst SAMPLE = ${JSON.stringify(demoFiles).replace(/</g, '\\u003c')};\n</script>`);

mkdirSync(at('../site/view/'), { recursive: true });
mkdirSync(at('../site/demo/'), { recursive: true });
mkdirSync(at('../site/dist/'), { recursive: true });
writeFileSync(at('../site/view/index.html'), builtViewer);
writeFileSync(at('../site/demo/index.html'), builtDemo);
writeFileSync(at('../site/dist/SheetMD-Viewer.html'), builtViewer);
console.log(`Built examples/project/Plan.md.xlsx (${sample.bytes.length} bytes), site/demo/index.html (${builtDemo.length} bytes), and SheetMD-Viewer.html (${builtViewer.length} bytes).`);
