/* "sheetmd open": what the private link reaches, what it refuses, and that saving is all or nothing. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { brotliCompressSync } from 'node:zlib';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const TMP = mkdtempSync(join(tmpdir(), 'sheetmd-open-')), CLI = fileURLToPath(new URL('../cli/sheetmd.mjs', import.meta.url)), sleep = ms => new Promise(r => setTimeout(r, ms)); process.env.SHEETMD_HOME = join(TMP, 'home');
const { serve, already, stopAll, bookFor, unpack, Desk } = await import('../cli/open.mjs'), { handleMessage } = await import('../mcp/server.mjs'), run = (...a) => promisify(execFile)(process.execPath, [CLI, ...a], { env: process.env });
const { Zip } = await import('../core/zip.mjs'), { readKept, writeKept } = await import('../core/xlsx.mjs'), { notesIn, withNotes } = await import('../core/notes.mjs'), note = async (f, name, text) => { const b = new Uint8Array(readFileSync(f)); writeFileSync(f, await withNotes(b, { ...await notesIn(b), [name]: text })); };
let n = 0; const folder = () => { const d = join(TMP, `p${++n}`); cpSync(new URL('../examples/project/', import.meta.url), d, { recursive: true }); return d; }, open = [], start = async (f, o) => { const s = await serve(f, o); open.push(s); return s; };
after(async () => { for (const s of open) s.close(); await stopAll(); await sleep(200); rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const state = s => fetch(`${s.url}state`).then(r => r.json()), pack = list => Buffer.concat([Buffer.from(JSON.stringify(list.map(({ path, was = null, bytes }) => bytes ? { path, was, size: bytes.length } : { path, was, gone: true })) + '\n'), ...list.filter(x => x.bytes).map(x => x.bytes)]);
const save = async (s, list, headers = { 'X-SheetMD': '1' }) => { const r = await fetch(`${s.url}save`, { method: 'POST', headers, body: pack(list) }); return { status: r.status, ...await r.json() }; }, was = async (s, p) => (await state(s)).files.find(f => f.path === p)?.v ?? null;
/* fetch won't send some of these headers, so this asks directly. */
const ask = (url, headers = {}, method = 'GET') => new Promise((ok, no) => { const q = request(url, { headers, method }, r => { r.resume(); ok(r.statusCode); }); q.on('error', no); q.end(); });

test('the link needs its secret, and only this computer’s own page can use it', async () => {
  const s = await start(join(folder(), 'Plan.md.xlsx')), at = new URL(s.url), port = at.port; assert.equal(s.server.address().address, '127.0.0.1'); assert.match(at.pathname, /^\/[\w-]{32}\/$/);
  assert.equal(await ask(s.url), 200); for (const p of ['/', '/state', '/editor/', `/${'x'.repeat(32)}/`, `/${'x'.repeat(32)}/state`]) assert.equal(await ask(`http://localhost:${port}${p}`), 404, p);
  assert.equal(await ask(s.url, { Host: 'evil.example' }), 403); assert.equal(await ask(`${s.url}state`, { Origin: 'https://evil.example' }), 403); assert.equal(await ask(`${s.url}state`, { 'Sec-Fetch-Site': 'cross-site' }), 403); assert.equal(await ask(`${s.url}stop`, {}, 'POST'), 403); assert.equal(await ask(`${s.url}save`, { Origin: 'https://evil.example', 'X-SheetMD': '1' }, 'POST'), 403);
  const r = await fetch(s.url), html = await r.text(); assert.match(html, /name="sheetmd-local"/); assert.match(r.headers.get('content-security-policy'), /default-src 'none'.*connect-src 'self'.*frame-ancestors 'none'/); assert.equal(r.headers.get('referrer-policy'), 'no-referrer'); assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('it reaches the workbook and its text, and nothing else', async () => {
  const d = folder(); writeFileSync(join(d, 'private.txt'), 'secret'); writeFileSync(join(d, 'Diary.md'), '# Mine'); writeFileSync(join(TMP, 'outside.md'), 'outside'); const s = await start(join(d, 'Plan.md.xlsx')), files = (await state(s)).files.map(f => f.path); assert.ok(files.includes('Plan.md.xlsx') && files.includes('Risks.md')); assert.ok(!files.some(f => /private|Diary|AGENTS/.test(f))); assert.ok(!('machine' in await state(s)));
  for (const p of ['private.txt', 'Diary.md', '../outside.md', '..\\outside.md', 'C:/Windows/win.ini', '/etc/passwd', './private.txt', '']) assert.equal((await fetch(`${s.url}file?p=${encodeURIComponent(p)}`)).status, 404, p);
  const b = Buffer.from('changed'); for (const p of ['private.txt', '../outside.md', '.git/config', '.claude/settings.json', 'sub/New.md', 'run.cmd']) assert.ok([400, 403].includes((await save(s, [{ path: p, bytes: b }])).status), p); assert.equal((await save(s, [{ path: 'Diary.md', bytes: b }])).status, 409); assert.equal((await save(s, [{ path: 'Diary.md' }])).status, 403); assert.equal((await save(s, [{ path: 'Plan.md.xlsx', was: await was(s, 'Plan.md.xlsx') }])).status, 403);
  assert.equal(readFileSync(join(d, 'private.txt'), 'utf8'), 'secret'); assert.equal(readFileSync(join(d, 'Diary.md'), 'utf8'), '# Mine'); assert.equal(readFileSync(join(TMP, 'outside.md'), 'utf8'), 'outside'); assert.ok(!existsSync(join(d, 'run.cmd')));
});

test('everything is saved together, or nothing is', async () => {
  const d = folder(), s = await start(join(d, 'Plan.md.xlsx')), book = readFileSync(join(d, 'Plan.md.xlsx')), text = readFileSync(join(d, 'Risks.md')), more = Buffer.concat([text, Buffer.from('\nMore.\n')]), same = () => { assert.ok(readFileSync(join(d, 'Plan.md.xlsx')).equals(book)); assert.ok(readFileSync(join(d, 'Risks.md')).equals(text)); assert.ok(!readdirSync(d).some(f => f.endsWith('.tmp'))); }, both = async (o = {}) => [{ path: 'Risks.md', was: await was(s, 'Risks.md'), bytes: more, ...o }, { path: 'Plan.md.xlsx', was: await was(s, 'Plan.md.xlsx'), bytes: book }];
  const old = await save(s, await both({ was: 'older' })); assert.equal(old.status, 409); assert.deepEqual(old.changed, ['Risks.md']); same();
  assert.equal((await save(s, [...await both(), { path: 'private.txt', bytes: more }])).status, 403); same();
  writeFileSync(join(d, '~$Plan.md.xlsx'), 'x'); assert.equal((await state(s)).excel, true); const held = await save(s, await both()); assert.equal(held.status, 423); assert.match(held.error, /open in Excel/); same(); rmSync(join(d, '~$Plan.md.xlsx'));
  mkdirSync(join(d, 'Blocked.md')); const failed = await save(s, [...await both(), { path: 'Blocked.md', bytes: more }]); assert.ok(failed.status >= 400); same();
  const ok = await save(s, await both()); assert.equal(ok.status, 200); assert.ok(readFileSync(join(d, 'Risks.md')).equals(more)); assert.equal(ok.versions['Risks.md'], await was(s, 'Risks.md'));
});

test('a half-sent save is refused', () => { const b = Buffer.from('12345'), whole = pack([{ path: 'A.md', bytes: b }]); assert.equal(unpack(whole)[0].bytes.toString(), '12345'); assert.throws(() => unpack(whole.subarray(0, whole.length - 1)), /complete/); assert.throws(() => unpack(Buffer.concat([whole, b])), /complete/); assert.throws(() => unpack(Buffer.from('nonsense')), /read/); });

test('linking a plain workbook renames it to .md.xlsx, and the link follows', async () => {
  const d = folder(); cpSync(join(d, 'Plan.md.xlsx'), join(d, 'Costs.xlsx')); const s = await start(join(d, 'Costs.xlsx')), bytes = readFileSync(join(d, 'Costs.xlsx')), r = await save(s, [{ path: 'Costs.md.xlsx', bytes }, { path: 'Costs.xlsx', was: await was(s, 'Costs.xlsx') }, { path: 'New costs.md', bytes: Buffer.from('# Costs') }]);
  assert.equal(r.status, 200, r.error); assert.ok(existsSync(join(d, 'Costs.md.xlsx')) && !existsSync(join(d, 'Costs.xlsx')) && existsSync(join(d, 'New costs.md'))); assert.equal((await state(s)).book, 'Costs.md.xlsx'); assert.equal((await already(join(d, 'Costs.md.xlsx'))).url, s.url);
});

test('the page is told when another program changes a file', { timeout: 20000 }, async () => {
  const d = folder(), s = await start(join(d, 'Plan.md.xlsx'), { every: 40 }), stop = new AbortController(), r = await fetch(`${s.url}events`, { signal: stop.signal }), rd = r.body.getReader(); let got = ''; const until = async t => { while (!t()) { const { value, done } = await rd.read(); if (done) throw Error('closed'); got += Buffer.from(value).toString(); } }; await until(() => got.includes('data:')); const first = await was(s, 'Risks.md'); got = '';
  await run('set', join(d, 'Risks.md'), 'R-01', 'Status', 'Done', '--by', 'Claude'); await until(() => /data: .*\n/.test(got)); const m = JSON.parse(/data: (.*)/.exec(got)[1]); assert.notEqual(m.files.find(f => f.path === 'Risks.md').v, first); stop.abort();
});

test('work that isn’t saved waits in one hidden file, and goes when it’s done with', async () => {
  const d = folder(), before = readdirSync(d).sort(), s = await start(join(d, 'Plan.md.xlsx')), at = join(d, '.~Plan.md.xlsx.tmp'), put = (body, headers = { 'X-SheetMD': '1' }) => fetch(`${s.url}unsaved`, { method: 'POST', headers, body }); assert.equal((await fetch(`${s.url}unsaved`)).status, 204); assert.equal((await put('x', {})).status, 403);
  for (const words of ['first', 'second']) { assert.equal((await put(words)).status, 200); assert.deepEqual(readdirSync(d).sort(), [...before, '.~Plan.md.xlsx.tmp'].sort()); assert.equal(readFileSync(at, 'utf8'), words); assert.equal(await (await fetch(`${s.url}unsaved`)).text(), words); }
  if (process.platform === 'win32') assert.match((await promisify(execFile)('attrib', [at])).stdout, /^.{0,8}H/); assert.ok(!(await state(s)).files.some(f => /tmp/.test(f.path))); await run('check', d);
  assert.equal((await put('')).status, 200); assert.deepEqual(readdirSync(d).sort(), before);
});

test('a text file leads to its workbook, and anything else is refused', () => { const d = folder(); assert.equal(bookFor(join(d, 'Risks.md')).book, bookFor(join(d, 'Plan.md.xlsx')).book); assert.throws(() => bookFor(join(d, 'AGENTS.md')), /linked to a workbook/); assert.throws(() => bookFor(join(d, 'none.xlsx')), /can’t be found/); });

test('a workbook can’t name files outside its folder, or hidden ones, as its text', async () => { const d = folder(), k = new Desk(join(d, 'Plan.md.xlsx')); const f = join(d, 'Plan.md.xlsx'), z = Zip.read(new Uint8Array(readFileSync(f))), kept = await readKept(z); kept['project.json'] = JSON.stringify({ links: ['../../outside.md', '.claude/skills/x.md', 'private.txt', 'Risks.md'].map((md, i) => ({ sheet: `S${i}`, md, key: 'ID', columns: ['ID'] })) }); await writeKept(z, kept); writeFileSync(f, await z.write()); mkdirSync(join(d, '.claude', 'skills'), { recursive: true }); writeFileSync(join(d, '.claude', 'skills', 'x.md'), 'x'); writeFileSync(join(d, 'private.txt'), 'secret'); const own = await k.own(); assert.ok(!own.some(p => /outside|claude|private/.test(p)), own.join()); });

test('from the command line: one link for each workbook, and --stop closes it', async () => {
  const f = join(folder(), 'Plan.md.xlsx'), url = o => /http:\/\/localhost\S+/.exec(o)[0], a = await run('open', f, '--for', 'Ana'), one = url(a.stdout); assert.match(a.stdout, /only works on this computer/); assert.equal((await fetch(`${one}state`).then(r => r.json())).me, 'Ana'); assert.equal(url((await run('open', f)).stdout), one);
  const m = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'sheetmd_open', arguments: { file: f } } }); assert.ok(!m.result.isError, m.result.content[0].text); assert.equal(url(m.result.content[0].text), one); assert.match(m.result.content[0].text, /theirs to press, not yours/);
  await assert.rejects(run('open', f, '--by', 'Claude'), /--for/); await run('open', '--stop'); await assert.rejects(fetch(one)); assert.equal(await already(f), null);
});

test('it closes by itself once the page has been shut for a while', async () => { let closed = false; const s = await start(join(folder(), 'Plan.md.xlsx'), { every: 20, idle: 120, unopened: 60000, onclose: () => { closed = true; } }), stop = new AbortController(); await fetch(`${s.url}events`, { signal: stop.signal }); await sleep(300); assert.equal(closed, false); stop.abort(); for (let i = 0; i < 60 && !closed; i++) await sleep(50); assert.equal(closed, true); });

test('an installed copy carries its own editor', async () => {
  const d = join(TMP, 'installed'); for (const p of ['core', 'cli', 'skills']) cpSync(new URL(`../${p}/`, import.meta.url), join(d, p), { recursive: true, filter: f => !/[\\/]cli[\\/]editor/.test(f) }); cpSync(new URL('../package.json', import.meta.url), join(d, 'package.json')); mkdirSync(join(d, 'cli', 'editor')); const br = (n, t) => writeFileSync(join(d, 'cli', 'editor', `${n}.br`), brotliCompressSync(Buffer.from(t))); br('index.html', '<!doctype html><head><title>Packed</title></head>'); br('app.js', 'let packed;');
  const go = f => promisify(execFile)(process.execPath, [join(d, 'cli', 'sheetmd.mjs'), 'open', f], { env: process.env }), url = /http:\/\/localhost\S+/.exec((await go(join(folder(), 'Plan.md.xlsx'))).stdout)[0]; assert.match(await fetch(url).then(r => r.text()), /sheetmd-local.*Packed/s); assert.equal(await fetch(`${url}app.js`).then(r => r.text()), 'let packed;'); assert.equal((await fetch(`${url}nothing.js`)).status, 404);
  const { files, scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')); assert.ok(files.includes('cli/')); assert.match(scripts.prepack, /pack-editor/);
});

test('comments are kept beside the workbook, read by the command line, and posted only by the page', async () => {
  const d = folder(), posted = [];
  const gh = async (dir, args, input) => { if (args[0] === 'repo') return '{"nameWithOwner":"someone/thing","visibility":"PUBLIC"}'; if (args[1] === 'view') return '{"number":7,"url":"https://github.com/someone/thing/pull/7","state":"OPEN"}'; posted.push([args, input]); return 'https://github.com/someone/thing/pull/7#issuecomment-1\n'; };
  const s = await start(join(d, 'Plan.md.xlsx'), { run: gh });
  assert.deepEqual(await fetch(`${s.url}pr`).then(r => r.json()), { number: 7, url: 'https://github.com/someone/thing/pull/7', repo: 'someone/thing', visibility: 'public' });
  const post = headers => fetch(`${s.url}pr`, { method: 'POST', headers, body: JSON.stringify({ body: 'Why not this one?' }) });
  assert.equal((await post({})).status, 403); assert.equal(posted.length, 0);
  assert.equal((await post({ 'X-SheetMD': '1' })).status, 200); assert.deepEqual(posted, [[['pr', 'comment', '7', '--body-file', '-'], 'Why not this one?']]);
  await note(join(d, 'Plan.md.xlsx'), 'comments.json', JSON.stringify({ comments: [{ id: 'a', sheet: 'Tasks', row: 'T-01', col: 'Status', text: 'Why?', by: 'Sam' }, { id: 'b', sheet: 'Tasks', cell: 'B2', text: 'Old', by: 'Sam', done: true }] }));
  const out = (await run('comments', join(d, 'Plan.md.xlsx'))).stdout; assert.match(out, /Plan · Tasks · T-01 · Status\n  Sam: Why\?/); assert.doesNotMatch(out, /Old/);
  assert.match((await run('comments', d, '--all')).stdout, /Old/);
});

test('a finished review is handed back on the command line', async () => {
  const d = folder(), f = join(d, 'Plan.md.xlsx'), write = at => note(f, 'review.json', JSON.stringify({ sheets: {}, finished: { at, by: 'Sam', message: 'Budget can wait.', decisions: [{ sheet: 'Tasks', id: 'T-01', col: 'Due', k: 'cell', was: '1', to: '2', by: 'Claude', outcome: 'rejected' }], comments: [{ sheet: 'Tasks', row: 'T-02', col: '', text: 'Why not this one?' }] } }));
  assert.match((await run('review', f)).stdout, /No review/);
  await write('2000-01-01T00:00:00.000Z'); const out = (await run('review', f)).stdout; assert.match(out, /1 rejected/); assert.match(out, /Budget can wait/); assert.match(out, /T-01 · Due: rejected \("1" → "2"\), suggested by Claude/); assert.match(out, /Tasks · T-02: Why not this one\?/);
  const waiting = run('review', f, '--wait'); await sleep(1500); await write(new Date().toISOString()); assert.match((await waiting).stdout, /finished by Sam/);
});
