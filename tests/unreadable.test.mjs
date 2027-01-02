/* A file nobody can read is never reported as matching, and never treated as an ordinary one. */
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, cpSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newWorkbook, emptyLook, readKept, Zip } from '../core/index.mjs';

const CLI = fileURLToPath(new URL('../cli/sheetmd.mjs', import.meta.url)), sm = (cwd, ...a) => new Promise(done => { execFile(process.execPath, [CLI, ...a], { cwd, env: { ...process.env, SHEETMD_NO_PROMPT: '1' }, windowsHide: true }, (e, out, err) => done({ code: e ? e.code ?? 1 : 0, out: out + err })).stdin.end(); });
let ROOT, n = 0; const copy = () => { const d = join(ROOT, `c${++n}`); cpSync(join(ROOT, 'first'), d, { recursive: true }); return d; };
/* How a file with an Excel password starts. The rest can't be read without it. */
const LOCKED = Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(3000, 7)]);
before(async () => { ROOT = mkdtempSync(join(tmpdir(), 'sheetmd-unread-')); const d = join(ROOT, 'first'); mkdirSync(d); writeFileSync(join(d, 'Budget.xlsx'), await newWorkbook('Budget', { key: 'ID', columns: ['ID', 'Item', 'Cost'], rows: [{ ID: 'B-01', Item: 'Desks', Cost: '250' }, { ID: 'B-02', Item: 'Rug', Cost: '400' }], merges: [], look: emptyLook() })); const r = await sm(d, 'link', 'Budget.xlsx', 'Budget'); assert.equal(r.code, 0, r.out); });
after(() => rmSync(ROOT, { recursive: true, force: true, maxRetries: 5 }));

describe('files that can’t be read', { concurrency: 3 }, () => {
  test('check and status fail when a linked workbook can’t be opened, and pass over one that isn’t linked', async () => {
    for (const bytes of [LOCKED, Buffer.from('not a workbook')]) { const d = copy(); writeFileSync(join(d, 'Budget.md.xlsx'), bytes); const [a, b] = await Promise.all([sm(d, 'check', '.'), sm(d, 'status', '.')]); assert.equal(a.code, 1, a.out); assert.equal(b.code, 1, b.out); assert.match(a.out, /Budget\.md\.xlsx/); }
    const d = copy(); writeFileSync(join(d, 'Payroll.xlsx'), LOCKED); const [a, b] = await Promise.all([sm(d, 'check', '.'), sm(d, 'status', '.')]); assert.equal(a.code, 0, a.out); assert.equal(b.code, 0, b.out);
  });
  test('encrypted text is never called an ordinary file that can be edited', async () => {
    for (const bytes of [Buffer.from('\0GITCRYPT\0\x01\x02\x03 9f8a7', 'latin1'), Buffer.from('-----BEGIN AGE ENCRYPTED FILE-----\nYWdl\n-----END AGE ENCRYPTED FILE-----\n')]) { const d = copy(); writeFileSync(join(d, 'Budget.md'), bytes); for (const a of [['show', 'Budget.md'], ['set', 'Budget.md', 'B-01', 'Cost', '1'], ['restore', 'Budget.md']]) { const r = await sm(d, ...a); assert.equal(r.code, 1); assert.doesNotMatch(r.out, /usual way/); assert.match(r.out, /encrypted/); } assert.ok(readFileSync(join(d, 'Budget.md')).equals(bytes)); }
  });
  test('a workbook with a .req folder from an older version is never used without it', async () => {
    const d = copy(); mkdirSync(join(d, '.req/Budget'), { recursive: true }); writeFileSync(join(d, '.req/Budget/project.json'), '{}'); const was = readFileSync(join(d, 'Budget.md.xlsx')); await sm(d, 'set', 'Budget.md', 'B-01', 'Cost', '260');
    for (const a of [['accept', 'Budget.md', '--by', 'Ana'], ['sync', '.'], ['check', '.'], ['open', 'Budget.md.xlsx', '--no-browser']]) { const r = await sm(d, ...a); assert.equal(r.code, 1, r.out); assert.match(r.out, /npx sheetmd@0\.5\.0 pack "Budget\.md\.xlsx"/, a[0]); } assert.ok(readFileSync(join(d, 'Budget.md.xlsx')).equals(was));
  });
  test('changing a linked pair leaves only the pair', async () => {
    const d = copy(), before = readdirSync(d).sort(); for (const a of [['set', 'Budget.md', 'B-01', 'Cost', '260'], ['accept', 'Budget.md', '--by', 'Ana']]) { const r = await sm(d, ...a); assert.equal(r.code, 0, r.out); } assert.deepEqual(readdirSync(d).sort(), before); assert.ok(!before.some(f => /backups|history|recovered/.test(f)));
    for (const c of ['backup', 'pack', 'unpack']) { const r = await sm(d, c, 'Budget.md.xlsx'); assert.equal(r.code, 1, c); } assert.deepEqual(readdirSync(d).sort(), before);
  });
});
