/* A locked workbook at a private link, and through an AI app's MCP server. See spec/LOCKING.md */
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, cpSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WB, BOOK, ITEMS, SUPP, items, supp, bk, raw, bytes, pair, leaks, spill, as, vault, lines } from './locking-kit.mjs';
import { FileHost, MemFs } from '../core/files.mjs';
import { peek, LOCKS, isLockedBook, isLockedText } from '../core/lock.mjs';
import { readKept } from '../core/xlsx.mjs';
import { dress, undress } from '../core/vault.mjs';
import { setValue } from '../core/table.mjs';
import { Zip, project as P } from '../core/index.mjs';
import { newSession } from '../core/history.mjs';
import { openBook, sealBook } from '../cli/office.mjs';
import { matchOne, set, show, checkAll } from '../cli/sheetmd.mjs';
import { lock } from '../cli/locking.mjs';

const T = mkdtempSync(join(tmpdir(), 'sheetmd-lockopen-')).replace(/\\/g, '/'); process.env.SHEETMD_HOME = `${T}/home`; const { serve, already, stopAll, say } = await import('../cli/open.mjs'), { handleMessage, setFolders } = await import('../mcp/server.mjs');
let n = 0; const open = [], copy = () => { const d = `${T}/c${++n}`; cpSync(`${T}/first`, d, { recursive: true }); return d; }, start = async d => { const s = await serve(bk(d), { every: 50 }); open.push(s); return s; }, quiet = () => {};
/* A browser: it keeps the cookie it's given, and says where it's posting from. */
const visitor = s => { let cookie = ''; const at = new URL(s.url).origin; return async (what, { method = 'GET', body, origin = at } = {}) => { const r = await fetch(s.url + what, { method, body, redirect: 'manual', headers: { ...(cookie ? { Cookie: cookie } : {}), ...(method === 'POST' && origin ? { Origin: origin } : {}) } }); const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0]; return r; }; }, form = pw => ({ method: 'POST', body: new URLSearchParams({ password: pw }) });
const pack = list => Buffer.concat([Buffer.from(`${JSON.stringify(list.map(x => x.bytes ? { path: x.path, was: x.was, size: x.bytes.length } : { path: x.path, was: x.was, gone: true }))}\n`), ...list.filter(x => x.bytes).map(x => Buffer.from(x.bytes))]);
before(async () => { await pair(`${T}/first`); await as([WB], () => lock(bk(`${T}/first`), {}, quiet)); }); after(async () => { for (const s of open) s.close(); rmSync(T, { recursive: true, force: true, maxRetries: 5 }); });

describe('a private link to a locked workbook', () => {
  test('without the password, the link gives the file’s name and nothing else', async () => {
    const d = copy(), s = await start(d), go = visitor(s); assert.match(say(s), /for a person to type/); const page = await (await go('')).text(); assert.match(page, /Budget\.md\.xlsx is locked/); assert.doesNotMatch(page, /<script/); assert.deepEqual(await (await go('state')).json(), { book: BOOK, locked: true }); assert.equal((await already(bk(d))).url, s.url);
    for (const w of [`file?p=${BOOK}`, `file?p=${ITEMS}`, 'events', 'app.js', 'index.html']) assert.equal((await go(w)).status, 401, w); for (const w of ['save', 'prefs']) assert.equal((await go(w, { method: 'POST', body: '{}' })).status, 401, w); assert.equal((await go('enter', { ...form(WB), origin: 'https://evil.example' })).status, 403); assert.equal((await go('enter', { ...form(WB), origin: '' })).status, 401);
    const no = await go('enter', form('wrong')); assert.equal(no.status, 403); assert.match(await no.text(), /doesn’t open this workbook/); const reading = [...vault.values()][0]; assert.equal((await go('enter', form(reading))).status, 403, 'the reading password isn’t enough'); assert.equal(no.headers.get('set-cookie'), null);
    const yes = await go('enter', form(WB)); assert.equal(yes.status, 303); assert.match(yes.headers.get('set-cookie'), /HttpOnly; SameSite=Strict; Path=\//); assert.match(await (await go('')).text(), /sheetmd-local/); assert.equal((await visitor(s)(`file?p=${BOOK}`)).status, 401, 'another browser with the same link still can’t read it');
  });
  test('ten wrong passwords close the link', async () => { const s = await start(copy()), go = visitor(s); let r; for (let i = 0; i < 10; i++) r = await go('enter', form(`wrong ${i}`)); assert.match(await r.text(), /link has closed/); await assert.rejects(fetch(s.url)); });
  test('an edit there is locked before it’s saved, and the page never gets the reading password', async () => {
    const d = copy(), s = await start(d), go = visitor(s); await set(items(d), 'B-02', 'Status', 'Late', 'Claude'); await go('enter', form(WB)); const st = await (await go('state')).json(); assert.deepEqual(st.files.map(f => f.path).sort(), [BOOK, ITEMS, SUPP].sort()); const fs = new MemFs({}), was = {}; for (const f of st.files) { const r = await go(`file?p=${encodeURIComponent(f.path)}`); was[f.path] = r.headers.get('x-version'); assert.equal(was[f.path], f.v); fs.f.set(f.path, new Uint8Array(await r.arrayBuffer())); }
    assert.equal((await readKept(Zip.read(fs.f.get(BOOK))))[LOCKS], undefined); assert.match(new TextDecoder().decode(fs.f.get(ITEMS)), /Late/, 'the waiting suggestion is there to review');
    /* What the editor does: the ordinary engine, on ordinary files, which then go back in one save. */
    const h = new FileHost(fs, { real: true }), [e] = await h.scan(), l = e.links.find(x => x.sheet === 'Items'); assert.equal(await matchOne(h, e, l, newSession({ author: { id: '', name: 'Sam' } }), quiet), true); const list = [...fs.f].filter(([p, b]) => !was[p] || h.fs.times.has(p)).map(([path, b]) => ({ path, was: was[path] ?? null, bytes: b })); assert.deepEqual(list.map(x => x.path), [BOOK]);
    assert.equal((await go('unsaved', { method: 'POST', body: 'readable words' })).status, 200); assert.equal((await go('unsaved')).status, 204); assert.ok(!readdirSync(d).some(f => /tmp/.test(f)), 'unsaved work is never written down');
    spill.length = 0; const r = await go('save', { method: 'POST', body: pack(list) }), j = await r.json(); assert.equal(r.status, 200, j.error); assert.deepEqual(spill, []); assert.ok(isLockedBook(bytes(bk(d))) && isLockedText(raw(items(d)))); const now = lines(); assert.equal(await checkAll(d, now), 0, now.text()); assert.match(await show(items(d), 'B-02'), /Status: Late/); assert.deepEqual(readdirSync(d).sort(), [BOOK, ITEMS, SUPP].sort()); for (const f of readdirSync(d)) assert.deepEqual(leaks(bytes(`${d}/${f}`)), [], f); assert.ok(JSON.parse((await readKept(Zip.read(openBook(bytes(bk(d)), WB))))[LOCKS]).reading.password);
    const next = await (await go('state')).json(); for (const f of next.files) assert.equal(f.v, j.versions[f.path] ?? f.v); assert.equal((await go('save', { method: 'POST', body: pack([{ path: ITEMS, was: was[ITEMS], bytes: fs.f.get(ITEMS) }]) })).status, 409, 'an old version never replaces a newer one');
    /* A suggestion typed in the text. */
    const text = undress(new TextDecoder().decode(fs.f.get(ITEMS))), v = next.files.find(f => f.path === ITEMS).v, t = await go('save', { method: 'POST', body: pack([{ path: ITEMS, was: v, bytes: Buffer.from(await dress(setValue(text, 'B-04', 'Cost', '333'))) }]) }); assert.equal(t.status, 200); assert.equal(peek(raw(items(d))).state, 'suggested'); assert.deepEqual(spill, []);
    for (const bad of [[{ path: 'New.md', bytes: Buffer.from('# Hello') }], [{ path: BOOK, was: next.files.find(f => f.path === BOOK).v, bytes: Buffer.from('not a workbook') }]]) { const before = [bk(d), items(d), supp(d)].map(f => raw(f)); assert.notEqual((await go('save', { method: 'POST', body: pack(bad) })).status, 200); assert.deepEqual([bk(d), items(d), supp(d)].map(f => raw(f)), before, 'nothing was saved'); }
  });
  test('if the password is changed in Excel, the page has to ask again', async () => { const d = copy(), s = await start(d), go = visitor(s); await go('enter', form(WB)); assert.equal((await go('state')).status, 200); writeFileSync(bk(d), sealBook(openBook(bytes(bk(d)), WB), 'another-made-up-password')); assert.equal((await go('state')).status, 401); assert.match(await (await go('')).text(), /is locked/); assert.equal((await go('enter', form('another-made-up-password'))).status, 303); });
});

describe('an AI app’s MCP server', () => {
  const call = async (name, args) => { const r = (await handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).result; return [!r.isError, r.content[0].text]; };
  test('locked files are only read in a folder a person has chosen', async () => {
    const d = copy(), other = copy(); setFolders([]); for (const [t, a] of [['sheetmd_show', { file: items(d) }], ['sheetmd_set', { file: items(d), id: 'B-01', column: 'Status', value: 'Done' }], ['sheetmd_restore', { file: items(d) }], ['sheetmd_extract', { workbook: bk(d) }], ['sheetmd_open', { file: bk(d) }]]) { const [ok, text] = await call(t, a); assert.equal(ok, false, t); assert.match(text, /sheetmd mcp/); assert.deepEqual(leaks(Buffer.from(text)), []); }
    setFolders([d]); try {
      assert.match((await call('sheetmd_show', { file: items(d) }))[1], /Desk lamps/); assert.match((await call('sheetmd_set', { file: items(d), id: 'B-01', column: 'Status', value: 'Done' }))[1], /still locked/); assert.match((await call('sheetmd_status', { folder: d }))[1], /suggestion waiting/); for (const [t, a] of [['sheetmd_extract', { workbook: bk(d) }], ['sheetmd_open', { file: bk(d) }], ['sheetmd_show', { file: items(other) }], ['sheetmd_show', { file: `${d}/../${other.split('/').pop()}/${ITEMS}` }], ['sheetmd_status', { folder: other }], ['sheetmd_status', {}]]) assert.equal((await call(t, a))[0], false, `${t} ${JSON.stringify(a)}`);
      const kept = [...vault]; vault.clear(); const [ok, text] = await call('sheetmd_show', { file: items(d) }); assert.equal(ok, false); assert.match(text, /A person can unlock it once/); for (const [k, v] of kept) vault.set(k, v);
    } finally { setFolders([]); } assert.throws(() => setFolders([`${T}/nowhere`]), /no folder/);
  });
});
