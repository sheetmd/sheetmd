/* Everything a person or an agent does with locked files. All names, values and passwords are made up. See spec/LOCKING.md */
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, cpSync, writeFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WB, BOOK, ITEMS, SUPP, items, supp, bk, raw, bytes, pair, leaks, spill, cut, me, as, vault, lines, existsSync } from './locking-kit.mjs';
import { lock, unlock, peek, fingerprint, isLockedBook, isLockedText } from '../core/lock.mjs';
import { openBook, sealBook } from '../cli/office.mjs';
import { LockFs, LockHost, Ring } from '../cli/locks.mjs';
import { DiskFs, show, set, add, submit, restore, status, checkAll, sync, linkSheet, extract } from '../cli/sheetmd.mjs';
import * as L from '../cli/locking.mjs';
import { accept } from '../cli/git.mjs';
import { extractWorkbook } from '../core/extract.mjs';
import { FileHost, Zip, Book, project as P } from '../core/index.mjs';
import { patch } from '../core/xlsx.mjs';

const no = async (code, fn) => { try { await fn(); } catch (e) { assert.equal(e.code, code, `${e.code}: ${e.message}`); return e.message; } assert.fail(`should have been refused (${code})`); };
const quiet = () => {};

describe('using locked files', () => {
  let T, A, n = 0; const copy = (from = A) => { const d = `${T}/c${++n}`; cpSync(from, d, { recursive: true }); return d; }, open = async (d, ring = new Ring({ book: () => WB })) => { const h = new LockHost(new LockFs(new DiskFs(d), ring)); h.all = await h.fs.list(); return [h, await h.open(bk(d))]; };
  const why = async d => { const say = lines(), bad = await checkAll(d, say); return bad ? say.text() : ''; }, forget = async fn => { const v = [...vault]; vault.clear(); try { return await fn(); } finally { for (const [k, x] of v) vault.set(k, x); } };
  /* What Excel does: opens the workbook with its password, changes a cell, and saves it locked again. Nothing else changes. */
  const excel = async (d, id, col, value) => { const b = await Book.open(openBook(bytes(bk(d)), WB)), s = await b.sheet('Items'); s.key = 'ID'; writeFileSync(bk(d), sealBook(await patch(b, s, { writes: [{ id, col, to: value, from: s.rows.find(r => r.ID === id)[col] }] }), WB)); };
  before(async () => { T = mkdtempSync(join(tmpdir(), 'sheetmd-lock-')).replace(/\\/g, '/'); A = `${T}/first`; await pair(A); });
  after(() => rmSync(T, { recursive: true, force: true, maxRetries: 5 }));

  test('the look for readable words finds them in an ordinary pair', () => { assert.ok(leaks(bytes(items(A))).length >= 3); assert.ok(leaks(bytes(bk(A))).length >= 4); });
  test('locking stops while readable copies are lying around, and names them', async () => {
    const d = copy(); for (const f of ['Budget.history.jsonl.gz', 'Budget.backups.zip', 'Budget.recovered.zip', 'Items.sheet.edited 2026-01-02-03-04-05.txt']) { writeFileSync(`${d}/${f}`, 'x'); assert.match(await no('refused', () => as([WB], () => L.lock(bk(d), {}, quiet))), new RegExp(f.replace(/[.\s]/g, '.'))); rmSync(`${d}/${f}`); }
    mkdirSync(`${d}/Backups`); cpSync(bk(d), `${d}/Backups/2026-01-02 030405 Budget.md.xlsx`); assert.match(await no('refused', () => as([WB], () => L.lock(bk(d), {}, quiet))), /Backups/); assert.equal(isLockedBook(bytes(bk(d))), false);
  });
  test('locking needs a person, a long enough password and files that match', async () => {
    const d = copy(); me.here = false; try { await no('person', () => L.lock(bk(d), {}, quiet)); } finally { me.here = true; } await no('person', () => as([], () => L.lock(bk(d), {}, quiet))); await no('refused', () => as(['short'], () => L.lock(bk(d), {}, quiet))); await set(items(d), 'B-01', 'Cost', '1300', 'Ana'); await no('refused', () => as([WB], () => L.lock(bk(d), {}, quiet))); assert.equal(isLockedBook(bytes(bk(d))), false);
  });
  test('locking locks every file, and writes nothing readable on the way', async () => {
    spill.length = 0; const say = lines(); await as([WB], () => L.lock(bk(A), {}, say)); assert.match(say.text(), /Locked Budget\.md\.xlsx, Items\.sheet\.md and Suppliers\.sheet\.md/); assert.ok(isLockedBook(bytes(bk(A)))); for (const f of [items(A), supp(A)]) assert.equal(peek(raw(f)).book, await fingerprint(bytes(bk(A)))); assert.deepEqual(spill, []); assert.equal(await why(A), ''); assert.equal(vault.size, 1);
    const pw = [...vault.values()][0]; for (const x of [WB, pw]) assert.ok(!say.text().includes(x), 'a password was printed'); const again = lines(); await as([WB], () => L.lock(bk(A), {}, again)); assert.match(again.text(), /are locked, and match/);
  });
  test('on a new computer it can’t be read, until a person unlocks it once', async () => {
    await forget(async () => {
      assert.match(await no('locked', () => show(items(A))), /unlock Budget\.md\.xlsx/); await no('locked', () => set(items(A), 'B-01', 'Cost', '1', 'Claude')); assert.equal(await why(A), '', 'the check needs no password'); await no('password', () => as(['wrong', 'wrong', 'wrong'], () => L.unlock(bk(A), {}, quiet))); assert.equal(vault.size, 0);
      const say = lines(); await as(['wrong', WB], () => L.unlock(bk(A), {}, say)); assert.match(me.asked[1].note, /doesn’t open/); assert.equal(vault.size, 1); assert.ok(![...vault.values()].includes(WB), 'the workbook password was kept'); assert.match(await show(items(A)), /Desk lamps/); await L.unlock(items(A), { forget: true }, quiet); assert.equal(vault.size, 0);
    });
    const pw = [...vault.values()][0]; await forget(async () => { await as([pw], () => L.unlock(items(A), {}, quiet)); assert.equal([...vault.values()][0], pw); vault.clear(); await as([WB], () => L.unlock(items(A), {}, quiet)); assert.equal([...vault.values()][0], pw, 'the workbook password works for the text too'); });
    await as([WB], () => L.unlock(bk(A), { show: true }, quiet)); assert.deepEqual(me.shown, [pw]); await no('refused', () => L.run(['unlock', bk(A), '--password', 'x']));
  });
  test('an agent reads and suggests, and can’t do more', async () => {
    const d = copy(), book = bytes(bk(d)), was = peek(raw(items(d))).blocks[0]; me.here = false; spill.length = 0; try {
      assert.match(await show(items(d)), /one of: On time, Late, Done/); assert.match(await show(items(d), 'B-01'), /ZEBRAFINCH/); await assert.rejects(set(items(d), 'B-02', 'Status', 'Maybe', 'Claude'), /Not changed/); await set(items(d), 'B-02', 'Status', 'Late', 'Claude'); assert.match(await add(items(d), { Item: 'Clock', Status: 'Done' }, 'Claude'), /^B-05/);
      const p = peek(raw(items(d))); assert.equal(p.state, 'suggested'); assert.equal(p.blocks[0], was, 'the agreed block didn’t change'); assert.equal(Buffer.compare(bytes(bk(d)), book), 0, 'the workbook wasn’t touched'); assert.match(await why(d), /suggestion waiting/); assert.match(await show(items(d)), /waiting for a person/);
      await no('locked', () => accept(items(d), { by: 'Claude' }, quiet)); await no('refused', () => submit(items(d), 'Claude')); await no('locked', () => extract(bk(d))); for (const f of [() => L.lock(bk(d), {}, quiet), () => L.off(bk(d), quiet), () => L.unlock(bk(d), {}, quiet), () => L.send(items(d), `${d}/x.md`, quiet)]) await no('person', f);
      await restore(items(d)); assert.equal(peek(raw(items(d))).state, 'agreed'); assert.equal(await why(d), ''); assert.deepEqual(readdirSync(d).sort(), [BOOK, ITEMS, SUPP].sort(), 'no other file was made'); assert.deepEqual(spill, []);
    } finally { me.here = true; }
  });
  test('a person sees the change, types the workbook password, and both files match', async () => {
    const d = copy(), other = raw(supp(d)); await set(items(d), 'B-02', 'Status', 'Late', 'Claude'); await set(items(d), 'B-04', 'Cost', '350', 'Claude'); spill.length = 0; const say = lines(); assert.equal(await as([WB], () => accept(items(d), { by: 'Sam' }, say)), 0); assert.match(say.text(), /Done/); assert.ok(!say.text().includes(WB));
    assert.deepEqual(me.asked.map(a => a.lines), [['B-02  Status: On time → Late', 'B-04  Cost: 300 → 350']]); assert.match(me.asked[0].words, /Claude/); assert.equal(await why(d), ''); assert.notEqual(raw(supp(d)), other, 'the other text was brought up to date'); assert.match(await show(items(d), 'B-02'), /Status: Late/); assert.deepEqual(spill, []);
    const info = await extractWorkbook(openBook(bytes(bk(d)), WB), BOOK); assert.ok(info.integrity.ok); assert.match(JSON.stringify(info.history), /Claude[\s\S]*Accepted by Sam|Accepted by Sam[\s\S]*Claude/); const z = Zip.read(bytes(`${d}/Budget.backups.zip`)); assert.ok(isLockedBook(await z.bytes(z.names()[0]))); assert.ok(openBook(await z.bytes(z.names()[0]), WB).length); assert.equal(existsSync(`${d}/Budget.history.jsonl.gz`), false);
    await as([WB], () => accept(items(d), { by: 'Sam' }, say)); assert.match(say.text(), /match already/); assert.equal(await as([], () => accept(items(d), { by: 'Sam' }, quiet)).catch(e => e.code), 'locked');
  });
  test('if this computer can’t show the change before the password, it’s shown after, and no means no', async () => {
    const d = copy(); await set(items(d), 'B-02', 'Status', 'Late', 'Claude'); const was = raw(items(d)); await forget(async () => { me.yes = true; await as([WB], async () => { me.yes = false; assert.equal(await accept(items(d), { by: 'Sam' }, quiet), 1); }); assert.equal(me.asked[0].lines, null); assert.deepEqual(me.asked[1].lines, ['B-02  Status: On time → Late']); assert.equal(raw(items(d)), was); await as([WB], () => accept(items(d), { by: 'Sam' }, quiet)); }); assert.equal(await why(d), '');
  });
  test('an edit in Excel is noticed, and matching it needs the workbook password', async () => {
    const d = copy(); await set(items(d), 'B-01', 'Cost', '1250', 'Claude'); await excel(d, 'B-03', 'Cost', '95'); assert.match(await why(d), /weren’t saved together/); await sync(d, quiet); assert.match(await why(d), /weren’t saved together/, 'it never asks when it’s only watching'); await as([WB], () => accept(items(d), { by: 'Sam' }, quiet)); assert.equal(await why(d), ''); assert.match(await show(items(d), 'B-03'), /Cost: 95/); assert.match(await show(items(d), 'B-01'), /Cost: 1250/);
    const e = copy(); await excel(e, 'B-03', 'Cost', '96'); await as([WB], () => sync(e, quiet, { ask: true })); assert.equal(await why(e), ''); assert.match(await show(items(e), 'B-03'), /Cost: 96/);
  });
  test('both sides changed the same cell: a person picks', async () => {
    const d = copy(); await set(items(d), 'B-01', 'Cost', '1250', 'Claude'); await excel(d, 'B-01', 'Cost', '1275'); const say = lines(); assert.equal(await as([WB], () => accept(items(d), { by: 'Sam' }, say)), 1); assert.match(say.text(), /--take/); assert.equal(peek(raw(items(d))).state, 'suggested'); const e = copy(d);
    assert.equal(await as([WB], () => accept(items(d), { by: 'Sam', take: 'text' }, say)), 0, say.text()); assert.match(await show(items(d), 'B-01'), /Cost: 1250/); assert.equal(await why(d), ''); assert.equal(await as([WB], () => accept(items(e), { by: 'Sam', take: 'workbook' }, say)), 0, say.text()); assert.match(await show(items(e), 'B-01'), /Cost: 1275/); assert.equal(await why(e), '');
  });
  test('someone with the reading password forges the agreed text: accepting stops, and locking again puts it right', async () => {
    const d = copy(), pw = [...vault.values()][0], p = peek(raw(items(d))), u = await unlock(raw(items(d)), pw), forged = u.agreed.replace('5400', '9999'); assert.notEqual(forged, u.agreed); writeFileSync(items(d), await lock({ agreed: forged, suggested: forged.replace('ZEBRAFINCH', 'ZEBRAFINCH too'), excel: p.excel, book: p.book, key: { password: pw, ...p } }));
    const was = bytes(bk(d)); await no('forged', () => as([WB, WB], () => accept(items(d), { by: 'Sam' }, quiet))); assert.equal(Buffer.compare(was, bytes(bk(d))), 0); await as([WB], () => L.lock(bk(d), {}, quiet)); assert.match(await show(items(d), 'B-02'), /Cost: 5400/);
  });
  test('a suggestion made on an older agreed text is never used, and never dropped quietly', async () => {
    const d = copy(), e = copy(); await set(items(d), 'B-01', 'Cost', '1250', 'Claude'); await set(items(e), 'B-04', 'Cost', '350', 'Ana'); await as([WB], () => accept(items(e), { by: 'Sam' }, quiet)); const block = s => `\`\`\`sheetmd-locked\n${s.match(/.{1,100}/g).join('\n')}\n\`\`\`\n`, old = peek(raw(items(d))).blocks[1];
    writeFileSync(items(e), `${raw(items(e))}\nA suggestion is waiting.\n\n${block(old)}`); assert.match(await why(e), /different version of the agreed text/); assert.match(await show(items(e)), /B-01 {2}Cost: 1200 → 1250/); await no('stale', () => set(items(e), 'B-01', 'Cost', '1', 'Claude')); await assert.rejects(as([WB], () => accept(items(e), { by: 'Sam' }, quiet)), /made on a different version/);
    await as([WB], () => sync(e, quiet, { ask: true })); await excel(e, 'B-03', 'Cost', '95'); await as([WB], () => sync(e, quiet, { ask: true })); assert.equal(peek(raw(items(e))).blocks[1], old, 'it stays as it was'); assert.match(await show(items(e), 'B-04'), /350/); await restore(items(e)); assert.equal(await why(e), '');
  });
  test('the power going out halfway is noticed, and doing it again finishes', async () => {
    const d = copy(); await set(items(d), 'B-01', 'Status', 'Done', 'Claude'); await cut(/\.md$/, () => as([WB], () => accept(items(d), { by: 'Sam' }, quiet))); assert.match(await why(d), /weren’t saved together/); await as([WB, WB], () => accept(items(d), { by: 'Sam' }, quiet)); await as([WB], () => sync(d, quiet, { ask: true })); assert.equal(await why(d), ''); assert.match(await show(items(d), 'B-01'), /Status: Done/);
    const e = `${T}/cut`; await pair(e); spill.length = 0; await cut(/Supp/, () => as([WB], () => L.lock(bk(e), {}, quiet))); assert.match(await why(e), /Suppliers\.sheet\.md isn’t locked/); await as([WB], () => L.lock(bk(e), {}, quiet)); assert.equal(await why(e), ''); assert.deepEqual(spill, []);
    await cut(/xlsx$/, () => as([WB], () => L.off(bk(e), quiet))); assert.match(await why(e), /isn’t locked/); await as([WB], () => L.off(bk(e), quiet)); assert.equal(await why(e), ''); assert.equal(isLockedBook(bytes(bk(e))), false);
  });
  test('a password taken off in Excel is noticed, and the reading password is replaced', async () => {
    const d = copy(), k = peek(raw(items(d))).kid; writeFileSync(bk(d), openBook(bytes(bk(d)), WB)); assert.match(await why(d), /its password has been removed/); await no('unlocked', () => as([WB], () => accept(items(d), { by: 'Sam' }, quiet))); await no('unlocked', async () => { const h = new FileHost(new DiskFs(d)); h.all = await h.fs.list(); await h.open(bk(d)); }); await as([WB], () => L.lock(bk(d), {}, quiet)); assert.equal(await why(d), ''); assert.notEqual(peek(raw(items(d))).kid, k); assert.match(await show(items(d)), /Desk lamps/);
  });
  test('locked in Excel first: noticed, and locking finishes the job without a new password', async () => { const d = `${T}/excel`; await pair(d); writeFileSync(bk(d), sealBook(bytes(bk(d)), WB)); assert.match(await why(d), /Items\.sheet\.md isn’t locked/); assert.match(await no('locked', () => set(items(d), 'B-01', 'Cost', '1', 'Claude')), /sheetmd lock/); await as([WB], () => L.lock(bk(d), {}, quiet)); assert.equal(me.asked.length, 1); assert.equal(await why(d), ''); });
  test('an older workbook, a readable text, a damaged text or a readable copy beside them never passes', async () => {
    const d = copy(), older = bytes(bk(d)); await set(items(d), 'B-01', 'Status', 'Done', 'Claude'); await as([WB], () => accept(items(d), { by: 'Sam' }, quiet)); writeFileSync(bk(d), older); assert.match(await why(d), /weren’t saved together/);
    const e = copy(), pw = [...vault.values()], plain = (await unlock(raw(items(e)), pw.at(0))).agreed; writeFileSync(items(e), plain); assert.match(await why(e), /isn’t locked/); const f = copy(); writeFileSync(items(f), raw(items(f)).replace(/(sheetmd-locked\n.{50})./, '$1!')); assert.match(await why(f), /can’t be checked/); await as([WB], () => L.lock(bk(f), {}, quiet)); assert.equal(await why(f), '');
    const g = copy(); writeFileSync(`${g}/Budget.history.jsonl.gz`, 'x'); assert.match(await why(g), /holds readable contents/); const h = copy(); rmSync(items(h)); rmSync(supp(h)); assert.match(await why(h), /none of its text files/);
  });
  test('the layer won’t write anything readable, whoever asks', async () => {
    const d = copy(), [h, e] = await open(d), utf = s => new TextEncoder().encode(s); await no('refused', () => h.fs.write(items(d), utf('---\nexcel: Budget.md.xlsx\nsheet: Items\nid: ID\n---\n'))); await no('refused', () => h.fs.write(`${d}/New.md`, utf('---\nexcel: Budget.md.xlsx\nsheet: Items\nid: ID\n---\n'))); await no('refused', async () => h.fs.write(bk(d), await (async () => openBook(bytes(bk(`${T}/excel`)), WB))().then(async b => { const z = Zip.read(b); for (const n of z.names()) if (/customXml/.test(n)) z.delete(n); h.fs.kept.delete(bk(d)); return z.write(); })));
    for (const f of ['Budget.history.jsonl.gz', 'Budget.backups.zip', 'Budget.recovered.zip', '.req/Budget/project.json']) await no('refused', () => h.fs.write(`${d}/${f}`, utf('x'))); await no('refused', () => h.keepIn(e, 'folder')); await no('refused', () => h.fs.remove(items(d))); await no('refused', () => h.fs.remove(bk(d))); assert.ok(isLockedText(raw(items(d)))); assert.ok(isLockedBook(bytes(bk(d))));
    const p = new FileHost(new DiskFs(d)); p.all = await p.fs.list(); await no('locked', () => p.open(bk(d)));
  });
  test('a new reading password works on new versions, and old copies still open with the old one', async () => { const d = copy(), pw = [...vault.values()][0], was = raw(items(d)); await as([WB], () => L.lock(bk(d), { fresh: true }, quiet)); assert.equal(await why(d), ''); await no('password', () => unlock(raw(items(d)), pw)); assert.ok((await unlock(was, pw)).agreed.includes('ZEBRAFINCH')); assert.match(await show(items(d)), /Desk lamps/); });
  test('a copy can be sent, with a password of its own', async () => {
    const d = copy(), out = `${T}/Items for Lee.md`, say = lines(); await as([], () => L.send(items(d), out, say)); const [pw] = me.shown; assert.ok(!say.text().includes(pw)); assert.ok(!raw(out).includes('Budget')); assert.ok((await unlock(raw(out), pw)).agreed.includes('ZEBRAFINCH')); await no('password', () => unlock(raw(out), [...vault.values()][0])); await no('password', () => unlock(raw(items(d)), pw)); await no('copy', () => set(out, 'B-01', 'Status', 'Done', 'Lee')); assert.match(await show(out).catch(e => e.message), /Only somebody with its password/); await no('refused', () => L.send(items(d), out, quiet)); await no('refused', () => L.send(items(d), `${T}/x.sheet.md`, quiet));
  });
  test('renaming, and linking another sheet, keep everything locked', async () => {
    const d = copy(); await set(items(d), 'B-01', 'Status', 'Done', 'Claude'); spill.length = 0; const [h, e] = await open(d); await h.rename(e, `${d}/Fitout.md.xlsx`); assert.equal(existsSync(bk(d)), false); assert.ok(isLockedBook(bytes(`${d}/Fitout.md.xlsx`))); assert.match(await why(d), /suggestion waiting/); await as([WB], () => accept(items(d), { by: 'Sam' }, quiet)); assert.equal(await why(d), ''); assert.match(await show(items(d), 'B-01'), /Status: Done/); assert.deepEqual(spill, []);
    const x = `${T}/link`; await pair(x); { const k = new FileHost(new DiskFs(x), { real: true }); k.all = await k.fs.list(); const b = await k.open(bk(x)); P.change(b.store, p => { p.links = p.links.filter(l => l.sheet === 'Items'); }); await k.commit(b); rmSync(supp(x)); rmSync(`${x}/Budget.history.jsonl.gz`, { force: true }); rmSync(`${x}/Budget.backups.zip`, { force: true }); } await as([WB], () => L.lock(bk(x), {}, quiet)); spill.length = 0; await as([WB], () => linkSheet(bk(x), 'Suppliers')); assert.ok(isLockedText(raw(`${x}/Suppliers.md`))); assert.equal(await why(x), ''); assert.match(await show(`${x}/Suppliers.md`), /QUOKKASTONE/); assert.deepEqual(spill, []);
  });
  test('turning it off gives back two ordinary files, and not while something waits', async () => { const d = copy(); await set(items(d), 'B-01', 'Status', 'Done', 'Claude'); await no('refused', () => as([WB], () => L.off(bk(d), quiet))); await restore(items(d)); await as([WB], () => L.off(bk(d), quiet)); assert.equal(isLockedBook(bytes(bk(d))), false); assert.ok(raw(items(d)).includes('ZEBRAFINCH')); assert.equal(await status(d, quiet), 0); await set(items(d), 'B-01', 'Status', 'Done', 'Ana'); });
  test('nothing readable, and no password, is left in any locked folder', async () => { const walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; }), pws = [WB, ...vault.values()]; for (const f of [A, `${T}/link`].flatMap(walk)) { const b = bytes(f); assert.deepEqual(leaks(b), [], f); for (const p of pws) assert.ok(!Buffer.from(b).includes(p), f); } });
});
