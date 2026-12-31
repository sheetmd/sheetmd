/* Working with locked files in Git: locking, accepting, allowing, comparing and joining branches. See spec/LOCKING.md */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readdirSync } from 'node:fs';
import { isLockedBook, isLockedText } from '../core/lock.mjs';
import { set, restore } from '../cli/sheetmd.mjs';
import { lock, off } from '../cli/locking.mjs';
import { accept, GitFs } from '../cli/git.mjs';
import { LockFs, Ring } from '../cli/locks.mjs';
import { WB, BOOK, ITEMS, SUPP, items, bk, raw, bytes, leaks, as, vault, lines } from './locking-kit.mjs';
import { ROOT, sm, git, good, bad, copy, commit, quiet } from './locking-repo.mjs';

describe('working with locked files in Git', { concurrency: 3 }, () => {
  test('locking files that were ordinary, and changes a person accepted, go through', async () => {
    const d = copy('open'); await as([WB], async () => { const say = lines(); await lock(bk(d), {}, say); assert.match(say.text(), /already in Git aren’t locked/); }); await good(commit(d, 'Lock the budget')); await set(items(d), 'B-02', 'Status', 'Late', 'Claude'); await as([WB], () => accept(items(d), { by: 'Sam' }, quiet)); await good(git(d, 'add', ITEMS, SUPP, BOOK)); await good(commit(d, 'Accept')); assert.match(await good(sm(d, 'git', 'check', 'HEAD')), /Linked files match/); assert.match(await good(sm(d, 'status', '.')), /Locked, and saved together/);
  });
  test('both files deleted together, and a sent copy, are fine', async () => { const d = copy(); await good(git(d, 'rm', '-q', BOOK, ITEMS, SUPP)); await good(commit(d)); const e = copy(); writeFileSync(`${e}/For Lee.md`, raw(items(e)).replace(/^excel:.*\n/m, '')); await good(git(e, 'add', '-A')); await good(commit(e)); });
  test('allowing a waiting suggestion lets that version through, and the next one is stopped again', async () => { const d = copy(); await set(items(d), 'B-02', 'Status', 'Late', 'Claude'); await bad(commit(d)); await good(sm(d, 'allow', ITEMS, 'on a branch for Sam', '--by', 'Ana')); await good(commit(d)); await set(items(d), 'B-04', 'Cost', '310', 'Claude'); await bad(commit(d), /suggestion waiting/); });
  test('turning locking off is stopped once, until a person allows it', async () => { const d = copy(); await as([WB], () => off(bk(d), quiet)); assert.match((await commit(d)).out, /was locked before/); await good(sm(d, 'allow', BOOK, 'It’s public now', '--by', 'Ana')); await good(commit(d)); await good(sm(d, 'git', 'check')); });
  test('Git changing line endings does no harm', async () => { const d = copy(), c = `${ROOT}/crlf`; await good(git(ROOT, 'clone', '-q', '-c', 'core.autocrlf=true', d, c)); assert.ok(raw(items(c)).includes('\r\n')); await good(sm(c, 'status', '.')); await good(sm(c, 'git', 'check', 'HEAD')); });
  test('two versions can be compared row by row, with the reading password', async () => {
    const d = copy(); await set(items(d), 'B-02', 'Status', 'Late', 'Claude'); await as([WB], () => accept(items(d), { by: 'Sam' }, quiet)); await good(commit(d)); const ring = new Ring({ text: ({ kid }) => vault.get(kid) }), at = async rev => (await new LockFs(new GitFs(d, rev), ring).text(ITEMS)).agreed; assert.match(await at('HEAD~1'), /On time[\s\S]*On time/); assert.notEqual(await at('HEAD~1'), await at('HEAD')); await bad(sm(d, 'git', 'diff', ITEMS, 'HEAD~1'), /locked/);
    const o = copy('open'); writeFileSync(items(o), raw(items(o))); await good(sm(o, 'set', ITEMS, 'B-04', 'Cost', '310')); assert.match(await good(sm(o, 'git', 'diff', ITEMS)), /B-04 {2}Cost: 300 → 310/);
  });
  test('two branches that both changed a locked workbook: one is kept, and nothing is joined by guessing', async () => {
    const d = copy(); await good(git(d, 'checkout', '-qb', 'other')); for (const [b, id] of [['other', 'B-01'], ['main', 'B-04']]) { await good(git(d, 'checkout', '-q', b)); await set(items(d), id, 'Cost', '777', 'Claude'); await as([WB], () => accept(items(d), { by: 'Sam' }, quiet)); await good(commit(d)); }
    assert.notEqual((await git(d, 'merge', 'other')).code, 0); assert.match(await bad(sm(d, 'merge')), /can’t be joined row by row/); await good(git(d, 'checkout', '--ours', '--', BOOK, ITEMS, SUPP)); await good(git(d, 'add', '--', BOOK, ITEMS, SUPP)); await good(git(d, 'commit', '-qm', 'merged')); await good(sm(d, 'git', 'check', 'HEAD'));
  });
  test('a suggestion on one branch and an accepted change on another never pass as one agreed file', async () => {
    const d = copy(); await good(git(d, 'checkout', '-qb', 'other')); await set(items(d), 'B-01', 'Cost', '777', 'Claude'); await good(git(d, 'commit', '-qam', 'suggest', '--no-verify')); await good(git(d, 'checkout', '-q', 'main')); await set(items(d), 'B-04', 'Cost', '888', 'Ana'); await as([WB], () => accept(items(d), { by: 'Sam' }, quiet)); await good(commit(d));
    const m = await git(d, 'merge', '--no-verify', '--no-edit', 'other'); const r = m.code ? await sm(d, 'status', '.') : await sm(d, 'git', 'check', 'HEAD'); assert.notEqual(r.code, 0, r.out); assert.match(r.out, /merge marks|different version|weren’t saved together/); if (!m.code) { await restore(items(d)); await good(sm(d, 'status', '.')); }
  });
  test('nothing readable, and no password, is in any Git object', async () => {
    const d = copy(); await set(items(d), 'B-02', 'Status', 'Late', 'Claude'); await good(git(d, 'commit', '-qam', 'waiting', '--no-verify')); await as([WB], () => accept(items(d), { by: 'Sam' }, quiet)); await good(git(d, 'add', '-Af')); await good(git(d, 'commit', '-qm', 'accepted', '--no-verify')); const all = (await git(d, 'cat-file', '--batch-all-objects', '--batch')).bytes; assert.ok(all.length > 5000); assert.deepEqual(leaks(all), []); for (const p of [WB, ...vault.values()]) assert.ok(!all.includes(p));
    assert.ok(isLockedBook(bytes(bk(d))) && isLockedText(raw(items(d)))); assert.ok(readdirSync(d).every(f => !/history|recovered/.test(f)));
  });
});
