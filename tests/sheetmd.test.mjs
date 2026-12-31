import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  Zip, Book, NS, LEGACY_NS, readKept, writeKept, newWorkbook,
  parse, check, reconcile, extractWorkbook, stampOf, dress, undress, emptyLook
} from '../core/index.mjs';
import { show, set, add, restore, checkAll, extract, guard } from '../cli/sheetmd.mjs';
import { handleMessage } from '../mcp/server.mjs';
import { Store, newSession, record, load, sha, verify } from '../core/history.mjs';

const SAMPLE_DIR = new URL('../examples/project/', import.meta.url);
const SAMPLE_BOOK = new URL('../examples/project/Plan.md.xlsx', import.meta.url);

test('sample Plan.md.xlsx embeds readable CDATA Markdown and README for manual unzip & Copilot', async () => {
  const bytes = new Uint8Array(readFileSync(SAMPLE_BOOK));
  const z = Zip.read(bytes);
  const customParts = z.names().filter(n => /^customXml\/item\d+\.xml$/.test(n));
  assert.ok(customParts.length >= 3, 'expected multiple customXml parts');

  const texts = await Promise.all(customParts.map(p => z.text(p)));
  assert.ok(texts.some(t => t.includes(NS)), 'uses canonical https://sheetmd.org/ns/1 namespace');
  assert.ok(texts.some(t => t.includes('path="sheetmd-readme.txt"') && t.includes('FOR AI AGENTS')), 'contains self-describing README');
  assert.ok(texts.some(t => t.includes('path="markdown/risks.md"') && t.includes('encoding="plain"') && t.includes('# Project Risks')), 'contains unescaped readable CDATA Markdown');
});

test('readKept maintains backwards compatibility with legacy ergoswift.tools/req/1 parts', async () => {
  const raw = await newWorkbook('Items', { key: 'ID', columns: ['ID', 'Name'], rows: [{ ID: 'I-1', Name: 'Alpha' }], merges: [], look: emptyLook() });
  const z = Zip.read(raw);
  const xml = `<req xmlns="${LEGACY_NS}" path="project.json" encoding="plain"><![CDATA[\n{"v":1,"links":[]}\n]]></req>`;
  z.set('customXml/item1.xml', xml);
  const kept = await readKept(z);
  assert.equal(kept['project.json'], '{"v":1,"links":[]}');
});

test('extractWorkbook extracts linked Markdown and verifies hash-chained history', async () => {
  const bytes = new Uint8Array(readFileSync(SAMPLE_BOOK));
  const info = await extractWorkbook(bytes, 'Plan.md.xlsx');
  assert.equal(info.isSheetMD, true);
  assert.equal(info.integrity.ok, true);
  assert.ok(info.history.length >= 2);
  assert.equal(info.links.length, 1);
  assert.equal(info.links[0].sheet, 'Risks');
  assert.ok(info.links[0].markdown.includes('R-01'));
  assert.equal(await stampOf(info.links[0].stampedMarkdown), 'good');
});

test('history never names the computer, and older entries that do still verify', async () => {
  const store = new Store(), s = newSession({ author: { id: '', name: 'Ana' }, machine: { id: 'local', name: 'This_PC' } }), change = to => [{ row: 'R-01', col: 'Status', from: 'Open', to }];
  const old = { id: 'T-OLD', at: '2026-12-01T00:00:00.000Z', session: s.id, author: s.author, machine: { id: 'local', name: 'Old_PC' }, from: 'file', link: 'risks', changes: change('Late'), prev: '' };
  old.hash = await sha(JSON.stringify(old)); store.append(`history/${s.id}.jsonl`, JSON.stringify(old) + '\n'); s.last = old.hash;
  await record(store, s, { from: 'file', link: 'risks', changes: change('Done') });
  const [, added] = load(store), text = JSON.stringify(added);
  assert.equal(added.author.name, 'Ana'); assert.ok(!('machine' in added)); assert.ok(!text.includes('This_PC'));
  assert.deepEqual(await verify(store), []);
  store.write(`history/${s.id}.jsonl`, store.read(`history/${s.id}.jsonl`).replace('Old_PC', 'New_PC')); assert.ok((await verify(store)).length);
});

test('extractWorkbook provides a clean Markdown preview fallback for plain .xlsx files', async () => {
  const raw = await newWorkbook('Tasks', { key: 'ID', columns: ['ID', 'Task'], rows: [{ ID: 'T-1', Task: 'Ship SheetMD' }], merges: [], look: emptyLook() });
  const info = await extractWorkbook(raw, 'Tasks.xlsx');
  assert.equal(info.isSheetMD, false);
  assert.equal(info.links.length, 1);
  assert.ok(info.links[0].markdown.includes('Ship SheetMD'));
});

test('Atomic Gate holds invalid dropdowns and deleted rows whole', () => {
  const agreed = readFileSync(new URL('Risks.md', SAMPLE_DIR), 'utf8');
  const bare = undress(agreed);
  const broken = bare.replace('- **Status:** Late', '- **Status:** PANIC');
  const res = check(bare, broken);
  assert.equal(res.ok, false);
  assert.ok(res.problems.some(p => p.code === 'not-in-list'));

  const deleted = bare.replace(/## R-03[\s\S]*?<!-- end R-03 -->\n?/, '');
  const resDel = check(bare, deleted);
  assert.equal(resDel.ok, false);
  assert.ok(resDel.problems.some(p => p.code === 'row-missing'));
});

test('CLI show, set, check, restore, extract and guard work end-to-end on a copy', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sheetmd-test-'));
  try {
    cpSync(SAMPLE_DIR, dir, { recursive: true });
    const risks = join(dir, 'Risks.md');
    const book = join(dir, 'Plan.md.xlsx');

    const shown = await show(risks);
    assert.ok(shown.includes('R-01') && shown.includes('one of: On track, Late, Done'));

    const msg = await set(risks, 'R-01', 'Status', 'Done', 'test-agent');
    assert.ok(msg.includes('waiting for a person'));
    assert.equal(await stampOf(readFileSync(risks, 'utf8')), 'good');

    // Invalid value rejected by Atomic Gate
    await assert.rejects(() => set(risks, 'R-01', 'Status', 'INVALID', 'test-agent'), /Not changed/);

    // Direct lone edit breaks stamp and fails checkAll
    writeFileSync(risks, readFileSync(risks, 'utf8') + '\nRogue line\n');
    assert.equal(await stampOf(readFileSync(risks, 'utf8')), 'edited');
    const bad = await checkAll(dir, () => {});
    assert.ok(bad > 0);

    // Restore brings back valid stamp
    await restore(risks);
    assert.equal(await stampOf(readFileSync(risks, 'utf8')), 'good');

    // Extract to folder
    const out = join(dir, 'out');
    const ex = await extract(book, { outDir: out });
    assert.equal(ex.links.length, 1);
    assert.ok(readFileSync(join(out, 'Risks.md'), 'utf8').includes('# Project Risks'));

    // Guard writes AGENTS.md, SKILL.md, Cursor rule, hooks
    const written = guard(dir);
    assert.ok(written.includes('AGENTS.md'));
    assert.ok(written.includes('.claude/skills/sheetmd/SKILL.md'));
    assert.ok(written.includes('.cursor/rules/sheetmd.mdc'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('MCP server handles initialize, tools/list, sheetmd_extract, and sheetmd_set validation', async () => {
  const init = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(init.result.serverInfo.name, 'sheetmd');

  const list = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  assert.ok(list.result.tools.some(t => t.name === 'sheetmd_set'));
  assert.ok(list.result.tools.some(t => t.name === 'sheetmd_extract'));

  const ext = await handleMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'sheetmd_extract', arguments: { workbook: SAMPLE_BOOK.pathname.replace(/^\/([A-Za-z]:)/, '$1'), sheet: 'Risks' } }
  });
  assert.ok(!ext.result.isError);
  assert.ok(ext.result.content[0].text.includes('# Project Risks'));

  const dir = mkdtempSync(join(tmpdir(), 'sheetmd-mcp-'));
  try {
    cpSync(SAMPLE_DIR, dir, { recursive: true });
    const badCall = await handleMessage({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'sheetmd_set', arguments: { file: join(dir, 'Risks.md'), id: 'R-01', column: 'Status', value: 'BOGUS', by: 'claude' } }
    });
    assert.equal(badCall.result.isError, true);
    assert.ok(badCall.result.content[0].text.includes('On track, Late, Done'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
