/* Runs real Git in throwaway folders. Every command gets its own home folder and Git settings, so nothing on this computer is changed. */
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, cpSync, existsSync, readFileSync, writeFileSync, appendFileSync, unlinkSync } from 'node:fs';
import { tmpdir, availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Zip, Book, newWorkbook, emptyLook, readKept } from '../core/index.mjs';
import { patch, arrange } from '../core/xlsx.mjs';
import { FileHost, MemFs } from '../core/files.mjs';
import { DiskFs, linkSheet, status, sync } from '../cli/sheetmd.mjs';

const CLI = fileURLToPath(new URL('../cli/sheetmd.mjs', import.meta.url)), BOOK = 'Budget.md.xlsx', TEXT = 'Budget.md';
let ROOT, HOME, ENV, count = 0;
const run = (cmd, args, cwd, { env = {}, input } = {}) => new Promise(done => { const p = execFile(cmd, args, { cwd, env: { ...ENV, ...env }, windowsHide: true, maxBuffer: 1e8 }, (e, out, err) => done({ code: e ? e.code ?? 1 : 0, out: out + err })); p.stdin.end(input || ''); });
const sm = (cwd, ...a) => run(process.execPath, [CLI, ...a], cwd), git = (cwd, ...a) => run('git', a, cwd);
const good = async p => { const r = await p; assert.equal(r.code, 0, r.out); return r.out; }, bad = async (p, ...say) => { const r = await p; assert.notEqual(r.code, 0, `should have been stopped:\n${r.out}`); for (const s of say) assert.match(r.out, s); return r.out; };
const read = (d, f = TEXT) => readFileSync(join(d, f), 'utf8'), swap = (d, a, b, f = TEXT) => { const s = read(d, f); assert.ok(s.includes(a), `${a} isn't in ${f}`); writeFileSync(join(d, f), s.replace(a, b)); };
const copy = (from = 'template') => { const d = join(ROOT, `r${++count}`); cpSync(join(ROOT, from), d, { recursive: true }); return d; };
/* What Excel does: changes the workbook and nothing else. */
async function excel(d, change) { const h = new FileHost(new DiskFs(d)), [e] = await h.scan(), s = await h.readSheet(e, e.links[0]); writeFileSync(join(d, BOOK), change.del || change.after ? await arrange(e.book, s, { del: change.del, add: change.after }) : await patch(e.book, s, { writes: (change.set || []).map(([id, col, to]) => ({ id, col, to, from: s.rows.find(r => r[s.key] === id)[col] })), add: change.add || [] })); }
/* Setting up: synced here and committed without the check, which has tests of its own. */
const synced = async (d, change, msg = 'change') => { await excel(d, change); await sync(d, () => {}); await good(git(d, 'commit', '-qam', msg, '--no-verify')); };
/* Two branches from the same start: one change on main, another on "other". */
const branches = async (ours, theirs) => { const d = copy(); await good(git(d, 'checkout', '-qb', 'other')); await theirs(d); await good(git(d, 'checkout', '-q', 'main')); await ours(d); return d; };
/* The history inside the workbook. It names people, never their computers. */
const past = async d => Object.entries(await readKept(Zip.read(new Uint8Array(readFileSync(join(d, BOOK)))))).filter(([p]) => p.startsWith('history/')).flatMap(([, t]) => t.split('\n').filter(Boolean).map(l => JSON.parse(l)));
const row = (ID, Item, Cost) => ({ ID, Item, Cost, Owner: '' });

before(async () => {
  ROOT = mkdtempSync(join(tmpdir(), 'sheetmd-git-')); HOME = join(ROOT, 'home'); mkdirSync(HOME);
  ENV = { ...process.env, HOME, USERPROFILE: HOME, XDG_CONFIG_HOME: join(HOME, 'xdg'), GIT_CONFIG_GLOBAL: join(HOME, '.gitconfig'), GIT_CONFIG_NOSYSTEM: '1', GIT_EDITOR: 'true', GIT_TERMINAL_PROMPT: '0', GITHUB_ACTIONS: '', GITHUB_STEP_SUMMARY: '' }; delete ENV.SHEETMD_AUTHOR; for (const k of Object.keys(ENV)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|PREFIX)$/.test(k)) delete ENV[k];
  writeFileSync(join(HOME, '.gitconfig'), '[user]\n\tname = Tess\n\temail = tess@example.com\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n');
  const d = join(ROOT, 'template'); mkdirSync(d); await good(git(d, 'init', '-q'));
  writeFileSync(join(d, 'Budget.xlsx'), await newWorkbook('Budget', { key: 'ID', columns: ['ID', 'Item', 'Cost', 'Owner'], rows: [['B-01', 'Desks', '250', 'Ana'], ['B-02', 'Chairs', '90', 'Raj'], ['B-03', 'Lamps', '35', ''], ['B-04', 'Rug', '400', 'Ana']].map(([ID, Item, Cost, Owner]) => ({ ID, Item, Cost, Owner })), merges: [], look: emptyLook() }));
  await good(sm(d, 'link', 'Budget.xlsx', 'Budget')); writeFileSync(join(d, '.gitignore'), '*.zip\n*.history.jsonl.gz\n'); writeFileSync(join(d, 'notes.txt'), 'hello\n'); await good(git(d, 'add', '-A')); await good(git(d, 'commit', '-qm', 'start')); await good(sm(d, 'git', 'on'));
});
after(() => rmSync(ROOT, { recursive: true, force: true, maxRetries: 5 }));

describe('SheetMD and Git', { concurrency: Math.max(4, availableParallelism() * 2) }, () => {
  test('the tests use their own home folder and Git settings', async () => {
    const d = copy(), out = await good(git(d, 'config', '--global', '--list', '--show-origin')); assert.match(out, /sheetmd-git-/); assert.ok(existsSync(join(HOME, '.sheetmd', 'hook.sh')));
  });

  test('a workbook change can’t be committed until its text has it', async () => {
    const d = copy(); await excel(d, { set: [['B-02', 'Cost', '95']] });
    await bad(git(d, 'commit', '-qam', 'x'), /stopped this commit/, /B-02 {2}Cost: 90 → 95/, /npx sheetmd sync/); assert.match(read(d), /90/, 'the check changes nothing itself');
    await good(sm(d, 'sync')); await good(git(d, 'commit', '-qam', 'x')); assert.match(await good(sm(d, 'git', 'check')), /match/);
  });

  test('committing one file of a matched pair is stopped, and the advice works', async () => {
    const d = copy(); await excel(d, { set: [['B-02', 'Cost', '95']] }); await good(sm(d, 'sync')); await good(git(d, 'add', BOOK));
    const out = await bad(git(d, 'commit', '-qm', 'x'), /match in your folder/, /git add Budget\.md\.xlsx Budget\.md/); assert.doesNotMatch(out, /npx sheetmd sync/);
    await good(git(d, 'add', BOOK, TEXT)); await good(git(d, 'commit', '-qm', 'x'));
  });

  test('text edited by hand is stopped even when it is the only file committed, then accepted', async () => {
    const d = copy(); swap(d, 'Raj', 'Mia'); await bad(git(d, 'commit', '-qm', 'x', TEXT), /edited without SheetMD/, /Owner: Raj → Mia/);
    await bad(sm(d, 'accept', TEXT), /--by "name"/); await good(sm(d, 'accept', TEXT, '--by', 'Dana')); await good(git(d, 'commit', '-qam', 'x'));
    const h = new FileHost(new DiskFs(d)), [e] = await h.scan(); assert.equal((await h.readSheet(e, e.links[0])).rows[1].Owner, 'Mia', 'the workbook has the change'); assert.match(await good(sm(d, 'extract', BOOK)), /Integrity: ✓/);
    const all = await past(d); assert.ok(all.some(t => t.note === 'Accepted by Dana')); assert.ok(!all.some(t => 'machine' in t));
  });

  test('allow needs a reason and a name, is written down, and ends when a file changes', async () => {
    const d = copy(); await excel(d, { set: [['B-02', 'Cost', '95']] }); await bad(git(d, 'commit', '-qam', 'x'));
    await bad(sm(d, 'allow', TEXT, '--by', 'Dana'), /Say why/); await bad(sm(d, 'allow', TEXT, 'waiting'), /--by "name"/); await good(sm(d, 'allow', TEXT, 'waiting on finance', '--by', 'Dana'));
    assert.match(read(d, '.sheetmd'), /Budget\.md and Budget\.md\.xlsx: "waiting on finance" \(Dana, \d{4}-\d\d-\d\d\)/); await good(git(d, 'commit', '-qam', 'x')); assert.match(await good(sm(d, 'git', 'check', 'HEAD')), /Allowed to differ/);
    await excel(d, { set: [['B-03', 'Cost', '36']] }); await bad(git(d, 'commit', '-qam', 'y'), /B-03 {2}Cost: 35 → 36/);
  });

  test('a clash needs a choice, and either choice works', async () => {
    for (const [take, want] of [['workbook', '95'], ['text', '99']]) {
      const d = copy(); await excel(d, { set: [['B-02', 'Cost', '95']] }); swap(d, '90', '99'); await bad(git(d, 'commit', '-qam', 'x'), /both changed the same thing/, /95 in the workbook, 99 in the text/);
      await bad(sm(d, 'accept', TEXT, '--by', 'Dana'), /--take/); await good(sm(d, 'accept', TEXT, '--by', 'Dana', '--take', take)); await good(git(d, 'commit', '-qam', 'x')); assert.ok(read(d).includes(want));
    }
  });

  test('a workbook on its own is fine, but a removed file is stopped with a way back', async () => {
    const d = copy(); await good(git(d, 'rm', '-q', TEXT)); await bad(git(d, 'commit', '-qm', 'x'), /was removed/, /git checkout HEAD -- Budget\.md/); await good(git(d, 'checkout', 'HEAD', '--', TEXT));
    await good(git(d, 'rm', '-q', BOOK)); await bad(git(d, 'commit', '-qm', 'x'), /git checkout HEAD -- Budget\.md\.xlsx/); await good(git(d, 'checkout', 'HEAD', '--', BOOK)); assert.equal(await good(git(d, 'status', '--short')), '');
    const alone = join(ROOT, `r${++count}`); mkdirSync(alone); cpSync(join(d, BOOK), join(alone, BOOK)); await good(git(alone, 'init', '-q')); await good(git(alone, 'add', '-A')); await good(git(alone, 'commit', '-qm', 'only the workbook'));
  });

  test('commits without linked files go through, even while linked files differ', async () => {
    const d = copy(); await excel(d, { set: [['B-02', 'Cost', '95']] }); appendFileSync(join(d, 'notes.txt'), 'more\n'); assert.equal(await good(git(d, 'commit', '-qm', 'x', 'notes.txt')), '');
  });

  test('a push is stopped for commits that skipped the check, on branches and tags', async () => {
    const d = copy(), far = join(ROOT, `far${count}.git`); await good(git(ROOT, 'init', '-q', '--bare', far)); await good(git(d, 'remote', 'add', 'origin', far)); await good(git(d, 'push', '-q', 'origin', 'main'));
    await excel(d, { set: [['B-02', 'Cost', '95']] }); await good(git(d, 'commit', '-qam', 'x', '--no-verify')); await good(git(d, 'tag', 'v1')); await good(git(d, 'branch', 'side'));
    await bad(git(d, 'push', '-q', 'origin', 'main'), /stopped this push/, /B-02/); await bad(git(d, 'push', '-q', 'origin', 'side'), /stopped this push/); await bad(git(d, 'push', '-q', 'origin', 'v1'), /stopped this push/);
    await good(sm(d, 'sync')); await good(git(d, 'commit', '-qam', 'fix')); await good(git(d, 'push', '-q', 'origin', 'main')); await good(git(d, 'push', '-q', 'origin', '--delete', 'main').then(r => r.code && /refusing|denied/.test(r.out) ? { ...r, code: 0 } : r));
  });

  test('a pull request is checked against its own changes, as it would be once merged', async () => {
    const d = copy(); await good(git(d, 'checkout', '-qb', 'pr')); await excel(d, { set: [['B-02', 'Cost', '::error::95']] }); await good(git(d, 'commit', '-qam', 'x', '--no-verify')); await good(git(d, 'checkout', '-q', 'main')); appendFileSync(join(d, 'notes.txt'), 'more\n'); await good(git(d, 'commit', '-qam', 'other work'));
    await good(git(d, 'merge', '-q', '--no-ff', '--no-verify', '-m', 'merge', 'pr')); await bad(sm(d, 'git', 'check', 'HEAD', '--since', 'HEAD^1'), /B-02/); const sum = join(d, 'summary.txt');
    const r = await run(process.execPath, [CLI, 'git', 'check', 'HEAD', '--since', 'HEAD^1'], d, { env: { GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: sum } }); assert.equal(r.code, 1); const mark = /::stop-commands::(\S+)/.exec(r.out)[1], said = r.out.slice(r.out.indexOf(mark) + mark.length, r.out.lastIndexOf(`::${mark}::`)); assert.match(said, /::error::95/, 'cell values stay between the marks'); assert.match(r.out.slice(r.out.lastIndexOf(mark)), /::error file=Budget\.md,title=/); assert.match(readFileSync(sum, 'utf8'), /don’t match/);
    await good(sm(d, 'sync')); await good(git(d, 'commit', '-qam', 'fix')); await good(sm(d, 'git', 'check', 'HEAD', '--since', 'HEAD~2')); await bad(sm(d, 'git', 'check', 'HEAD', '--since', 'nowhere'), /full history/);
  });

  test('git on --here, git off and git protect', async () => {
    const home = join(ROOT, 'home2'); mkdirSync(home); cpSync(join(HOME, '.gitconfig'), join(home, '.gitconfig')); const own = { env: { HOME: home, USERPROFILE: home, GIT_CONFIG_GLOBAL: join(home, '.gitconfig') } }, s = (...a) => run(process.execPath, [CLI, ...a], d, own), g = (...a) => run('git', a, d, own), d = copy();
    await good(s('git', 'off')); assert.ok(!existsSync(join(home, '.sheetmd'))); for (const e of ['pre-commit', 'pre-push', 'pre-merge-commit']) rmSync(join(d, '.git', 'hooks', e), { force: true });
    await excel(d, { set: [['B-02', 'Cost', '95']] }); await good(g('commit', '-qam', 'unchecked')); assert.match(await good(s('git')), /not checked/);
    writeFileSync(join(d, '.git', 'hooks', 'pre-push'), '#!/bin/sh\nexit 0\n'); assert.match(await good(s('git', 'on', '--here')), /left alone/); assert.equal(read(d, '.git/hooks/pre-push'), '#!/bin/sh\nexit 0\n'); assert.match(await good(s('git')), /checked in this repository/);
    await excel(d, { set: [['B-03', 'Cost', '36']] }); await bad(g('commit', '-qam', 'x'), /stopped this commit/); await good(s('git', 'off')); await good(g('commit', '-qam', 'x')); assert.ok(existsSync(join(d, '.git', 'hooks', 'pre-push')) && !existsSync(join(d, '.git', 'hooks', 'pre-commit')));
    writeFileSync(join(d, '.gitignore'), 'mine\n'); await good(s('git', 'protect')); const once = ['.gitignore', '.gitattributes', '.github/workflows/sheetmd.yml'].map(f => read(d, f)); await good(s('git', 'protect')); assert.deepEqual(['.gitignore', '.gitattributes', '.github/workflows/sheetmd.yml'].map(f => read(d, f)), once, 'running it twice changes nothing');
    assert.match(once[0], /^mine\n/); assert.match(once[2], new RegExp(`sheetmd@${JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version.replace(/\./g, '\\.')} git check`));
  });

  test('two branches that changed different rows are joined, by merge and by rebase', async () => {
    const make = () => branches(d => synced(d, { set: [['B-01', 'Cost', '260']] }), d => synced(d, { after: [{ row: row('B-05', 'Shelves', '120'), after: 'B-02' }], del: ['B-04'] }));
    const a = await make(); await bad(git(a, 'merge', 'other')); await bad(git(a, 'commit', '-qam', 'x'), /unfinished merge marks/, /git checkout --merge/, /npx sheetmd merge/); await good(git(a, 'checkout', '--merge', '--', BOOK, TEXT)); await good(sm(a, 'merge')); await good(git(a, 'commit', '-qm', 'merged'));
    const b = await make(); await bad(git(b, 'rebase', 'other')); await good(sm(b, 'merge')); await good(git(b, 'rebase', '--continue'));
    for (const d of [a, b]) { await good(sm(d, 'git', 'check', 'HEAD')); const t = read(d); assert.match(t, /260/); assert.match(t, /Shelves/); assert.doesNotMatch(t, /Rug/); assert.match(await good(sm(d, 'extract', BOOK)), /Integrity: ✓/); assert.equal(await good(git(d, 'status', '--short')), ''); const all = await past(d); assert.ok(all.length > 1); assert.ok(!all.some(t => 'machine' in t)); }
  });

  test('a merge that clashes changes nothing until someone chooses', async () => {
    const d = await branches(x => synced(x, { set: [['B-01', 'Cost', '260'], ['B-03', 'Cost', '36']] }), x => synced(x, { set: [['B-01', 'Cost', '270'], ['B-03', 'Cost', '37']] })); await bad(git(d, 'merge', 'other')); const was = readFileSync(join(d, BOOK));
    await bad(sm(d, 'merge'), /B-01 {2}Cost: 260 on ours, 270 on theirs/, /B-03/); await bad(sm(d, 'merge', '--take', 'B-01/Cost=theirs'), /B-03/); await bad(sm(d, 'merge', '--take', 'mine'), /isn’t a choice/); assert.ok(was.equals(readFileSync(join(d, BOOK))));
    await good(sm(d, 'merge', '--take', 'B-01/Cost=theirs', '--take', 'B-03=ours')); await good(git(d, 'commit', '-qm', 'merged')); assert.match(read(d), /270/); assert.match(read(d), /36/); assert.doesNotMatch(read(d), /260|37\b/);
  });

  test('new rows with the same ID on both branches can both be kept', async () => {
    const d = await branches(x => synced(x, { add: [row('B-05', 'Plants', '15')] }), x => synced(x, { add: [row('B-05', 'Mirrors', '80')] })); await bad(git(d, 'merge', 'other')); await bad(sm(d, 'merge'), /B-05 {2}added on both/, /"B-05=both"/); assert.match(await good(sm(d, 'merge', '--take', 'B-05=both')), /Theirs is now B-06/); await good(git(d, 'commit', '-qm', 'merged')); assert.match(read(d), /B-05 — Plants/); assert.match(read(d), /B-06 — Mirrors/);
  });

  test('a merge never writes over a file someone fixed by hand', async () => {
    const d = await branches(x => synced(x, { set: [['B-01', 'Cost', '260']] }), x => synced(x, { set: [['B-02', 'Cost', '95']] })); await bad(git(d, 'merge', 'other')); await excel(d, { set: [['B-04', 'Cost', '444']] }); const mine = readFileSync(join(d, BOOK));
    await bad(sm(d, 'merge'), /changed since Git stopped/); assert.ok(mine.equals(readFileSync(join(d, BOOK)))); await good(git(d, 'checkout', '--merge', '--', BOOK, TEXT)); await good(sm(d, 'merge'));
  });

  test('a merge won’t drop a text change that isn’t in either workbook', async () => {
    const d = await branches(async x => { swap(x, 'Raj', 'Mia'); await good(sm(x, 'allow', TEXT, 'later', '--by', 'Dana')); await good(git(x, 'commit', '-qam', 'text only')); const z = Zip.read(new Uint8Array(readFileSync(join(x, BOOK)))); z.set('docProps/app.xml', (z.has('docProps/app.xml') ? await z.text('docProps/app.xml') : '<Properties/>')); z.set('xl/extra.xml', '<a/>'); writeFileSync(join(x, BOOK), await z.write()); await good(git(x, 'commit', '-qam', 'workbook', '--no-verify')); }, async x => { const z = Zip.read(new Uint8Array(readFileSync(join(x, BOOK)))); z.set('xl/other.xml', '<b/>'); writeFileSync(join(x, BOOK), await z.write()); await good(git(x, 'commit', '-qam', 'workbook')); });
    await bad(git(d, 'merge', 'other')); assert.doesNotMatch(await good(git(d, 'ls-files', '-u')), /Budget\.md$/m); await bad(sm(d, 'merge', '--workbook', 'ours'), /merging would lose it/); assert.match(read(d), /Mia/);
  });

  test('merge has nothing to do outside a merge, and an unknown command fails', async () => {
    const d = copy(); assert.match(await good(sm(d, 'merge')), /nothing to do/); await bad(sm(d, 'gti', 'check')); await bad(sm(d, 'git', 'chekc'), /There’s no/);
  });

  test('a repository that keeps SheetMD data in a .req folder is checked too', async () => {
    const d = copy(); await good(sm(d, 'unpack', BOOK)); await good(git(d, 'add', '-A')); await good(git(d, 'commit', '-qm', 'unpacked')); await excel(d, { set: [['B-02', 'Cost', '95']] }); await bad(git(d, 'commit', '-qam', 'x'), /B-02/); await good(sm(d, 'sync')); await good(git(d, 'add', '-A')); await good(git(d, 'commit', '-qm', 'x'));
  });

  test('a workbook that Git LFS hasn’t downloaded is never passed as matching', async () => {
    const d = copy(); writeFileSync(join(d, BOOK), 'version https://git-lfs.github.com/spec/v1\noid sha256:00\nsize 1\n'); await bad(git(d, 'commit', '-qam', 'x'), /Git LFS/);
  });
});

test('a hidden column doesn’t leave a synced workbook looking changed', async () => {
  const cols = ['ID', 'Name', 'Cost'], raw = await newWorkbook('Items', { key: 'ID', columns: cols, rows: [{ ID: 'I-1', Name: 'Alpha', Cost: '5' }], merges: [], look: emptyLook() }), z = Zip.read(raw), book = await Book.open(raw), p = book.sheets[0].path, x = await z.text(p);
  z.set(p, x.includes('<cols>') ? x.replace(/<cols>[\s\S]*?<\/cols>/, '<cols><col min="3" max="3" width="0" hidden="1" customWidth="1"/></cols>') : x.replace('<sheetData', '<cols><col min="3" max="3" width="0" hidden="1" customWidth="1"/></cols><sheetData'));
  const d = mkdtempSync(join(tmpdir(), 'sheetmd-hidden-')); try { writeFileSync(join(d, 'Items.xlsx'), await z.write()); await linkSheet(join(d, 'Items.xlsx'), 'Items', () => {}); await sync(d, () => {}); assert.equal(await status(d, () => {}), 0); } finally { rmSync(d, { recursive: true, force: true }); }
});

test('deleting a row drops Excel’s list of formula cells, which would stop the file opening', async () => {
  const raw = await newWorkbook('Items', { key: 'ID', columns: ['ID', 'Name'], rows: ['1', '2', '3'].map(n => ({ ID: `I-${n}`, Name: n })), merges: [], look: emptyLook() }), z = Zip.read(raw), rels = 'xl/_rels/workbook.xml.rels', types = '[Content_Types].xml';
  z.set('xl/calcChain.xml', '<calcChain xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><c r="B4" i="1"/></calcChain>'); z.set(rels, (await z.text(rels)).replace('</Relationships>', '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/calcChain" Target="calcChain.xml"/></Relationships>')); z.set(types, (await z.text(types)).replace('</Types>', '<Override PartName="/xl/calcChain.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.calcChain+xml"/></Types>'));
  const h = new FileHost(new MemFs({ 'Items.xlsx': await z.write() })), e = await h.open('Items.xlsx'), sheet = await e.book.sheet('Items'), out = Zip.read(await arrange(e.book, sheet, { del: ['I-2'] }));
  assert.ok(!out.has('xl/calcChain.xml')); assert.doesNotMatch(await out.text(rels), /calcChain/); assert.doesNotMatch(await out.text(types), /calcChain/);
});
