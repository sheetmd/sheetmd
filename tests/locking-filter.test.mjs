/* Files that something other than SheetMD encrypts. The check never calls them a match when it can’t read them. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { ITEMS, MARKS, as } from './locking-kit.mjs';
import { ROOT, sm, git, good, bad, copy, commit } from './locking-repo.mjs';

/* A made-up filter in place of a real one, such as git-crypt. With "key" it can read the files, and without it nobody can. */
describe('files encrypted by a Git filter', { concurrency: 3 }, () => {
  const setup = async (key, required = false) => { const d = copy('open'), f = `${ROOT}/filter${key ? '' : '-none'}.mjs`; writeFileSync(f, key ? "const c=[];for await(const x of process.stdin)c.push(x);const b=Buffer.concat(c),M=Buffer.from('\\0LOCKED\\0');process.stdout.write(process.argv[2]==='clean'?Buffer.concat([M,b.map(x=>x^90)]):b.subarray(0,8).equals(M)?b.subarray(8).map(x=>x^90):b);" : 'process.exit(1)'); const cmd = m => `"${process.execPath.replace(/\\/g, '/')}" "${f}" ${m}`; await good(git(d, 'config', 'filter.x.clean', cmd('clean'))); await good(git(d, 'config', 'filter.x.smudge', cmd('smudge'))); if (required) await good(git(d, 'config', 'filter.x.required', 'true')); writeFileSync(`${d}/.gitattributes`, '*.md filter=x\n'); return d; };
  test('an edit made only in the text is still noticed when this computer has the key', async () => { const d = await setup(true); await good(git(d, 'add', '-A')); await good(git(d, 'commit', '-qm', 'filter', '--no-verify')); await good(sm(d, 'git', 'check', 'HEAD')); await good(sm(d, 'set', ITEMS, 'B-04', 'Cost', '310')); await good(git(d, 'add', '-A')); await bad(commit(d).then(r => ({ ...r, out: r.out.replace(new RegExp(MARKS.join('|'), 'g'), '') })), /Items\.sheet\.md has a change/); });
  test('and never called a match when it hasn’t', async () => { const d = await setup(true); await good(git(d, 'add', '-A')); await good(git(d, 'commit', '-qm', 'filter', '--no-verify')); for (const required of ['false', 'true']) { await good(git(d, 'config', 'filter.x.smudge', 'exit 1')); await good(git(d, 'config', 'filter.x.required', required)); await bad(sm(d, 'git', 'check', 'HEAD'), /encrypted, or isn’t text/); } });
  test('ordinary Markdown that isn’t linked is left alone', async () => { const d = copy('open'); await good(sm(d, 'git', 'on')); mkdirSync(`${d}/notes`); writeFileSync(`${d}/notes/a.md`, Buffer.from([0xff, 0xfe, 0x61, 0, 0x62, 0])); writeFileSync(`${d}/b.md`, Buffer.from('caf\xe9 notes, in an old encoding\n', 'latin1')); writeFileSync(`${d}/c.md`, ''); await good(git(d, 'add', '-A')); await good(commit(d)); });
});
