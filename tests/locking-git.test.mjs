/* Every way a locked file can go wrong stops a commit, a push and a pull request. See spec/LOCKING.md */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, writeFileSync } from 'node:fs';
import { unlock } from '../core/lock.mjs';
import { openBook, sealBook } from '../cli/office.mjs';
import { set } from '../cli/sheetmd.mjs';
import { WB, BOOK, ITEMS, SUPP, items, bk, raw, bytes, vault } from './locking-kit.mjs';
import { ROOT, sm, git, good, bad, copy, commit } from './locking-repo.mjs';

describe('locked files in Git', { concurrency: 3 }, () => {
  /* One change each. Every one has to stop a commit, a push and a pull request, and none may show what's in the sheets. */
  const CASES = {
    'the workbook’s password was taken off': [d => writeFileSync(bk(d), openBook(bytes(bk(d)), WB)), /should be locked, but its password has been removed/, 1],
    'a text was saved readable': [async d => writeFileSync(items(d), (await unlock(raw(items(d)), [...vault.values()][0])).agreed), /Items\.sheet\.md isn’t locked, but Budget\.md\.xlsx is/, 1],
    'the workbook was edited in Excel and the text wasn’t matched': [d => writeFileSync(bk(d), sealBook(openBook(bytes(bk(d)), WB), WB)), /weren’t saved together/],
    'a suggestion is waiting': [d => set(items(d), 'B-02', 'Status', 'Late', 'Claude'), /has a suggestion waiting for a person/],
    'a text is damaged': [d => writeFileSync(items(d), raw(items(d)).replace(/(sheetmd-locked\n.{50})./, '$1!')), /can’t be checked/, 1],
    'a readable history file sits beside them': [async d => { writeFileSync(`${d}/Budget.history.jsonl.gz`, 'x'); await good(git(d, 'add', '-f', 'Budget.history.jsonl.gz')); }, /holds readable contents/],
    'a readable old edit sits beside them': [async d => { writeFileSync(`${d}/Items.sheet.edited 2026-01-02-03-04-05.txt`, 'x'); await good(git(d, 'add', '-A')); }, /holds readable contents/],
    'a locked text was deleted': [async d => good(git(d, 'rm', '-q', SUPP)), /Suppliers\.sheet\.md was removed/],
    'both were swapped for ordinary ones': [async d => { cpSync(`${ROOT}/open/${BOOK}`, bk(d)); for (const f of [ITEMS, SUPP]) cpSync(`${ROOT}/open/${f}`, `${d}/${f}`); }, /was locked before, and isn’t now/],
    'a locked text was replaced by one with no link': [d => { writeFileSync(items(d), '# Items\n\nJust some words.\n'); }, /Items\.sheet\.md was locked before, and isn’t now/],
  };
  for (const [what, [change, say, never]] of Object.entries(CASES)) test(`stopped: ${what}`, async () => {
    const d = copy(); await good(git(d, 'checkout', '-qb', 'work')); await change(d); await bad(commit(d), /SheetMD stopped this commit/, say); if (never) await bad(sm(d, 'allow', ITEMS, 'because', '--by', 'Ana'), /can’t be allowed/);
    await good(git(d, 'commit', '-qam', 'skipped', '--no-verify')); const [pr, push] = await Promise.all([sm(d, 'git', 'check', 'HEAD', '--since', 'main'), git(d, 'push', '-q', 'origin', 'work')]); await bad(pr, say); await bad(push, /SheetMD stopped this push/, say);
  });
});
