/* Real Git repositories for the locking tests. Every command gets its own home folder and Git settings, and nobody is there to type a password, as on a build server. */
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, cpSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WB, MARKS, bk, pair, as } from './locking-kit.mjs';
import { lock } from '../cli/locking.mjs';

export const CLI = fileURLToPath(new URL('../cli/sheetmd.mjs', import.meta.url)), quiet = () => {}; 
export let ROOT; let ENV, n = 0;
export const run = (cmd, args, cwd) => new Promise(done => { const p = execFile(cmd, args, { cwd, env: ENV, windowsHide: true, maxBuffer: 2e8, encoding: 'buffer' }, (e, out, err) => done({ code: e ? e.code ?? 1 : 0, bytes: out, out: Buffer.concat([out, err]).toString() })); p.stdin.end(); });
export const sm = (cwd, ...a) => run(process.execPath, [CLI, ...a], cwd), git = (cwd, ...a) => run('git', a, cwd), good = async p => { const r = await p; assert.equal(r.code, 0, r.out); return r.out; };
export const bad = async (p, ...say) => { const r = await p; assert.notEqual(r.code, 0, `should have been stopped:\n${r.out}`); for (const s of say) assert.match(r.out, s); for (const m of MARKS) assert.ok(!r.out.includes(m), `it printed what’s in the sheet: ${m}`); return r.out; };
export const copy = (from = 'locked') => { const d = `${ROOT}/r${++n}`; cpSync(`${ROOT}/${from}`, d, { recursive: true }); return d; }, commit = (d, msg = 'change') => git(d, 'commit', '-qam', msg);

before(async () => {
  ROOT = mkdtempSync(join(tmpdir(), 'sheetmd-lockgit-')).replace(/\\/g, '/'); const HOME = `${ROOT}/home`; mkdirSync(HOME); ENV = { ...process.env, HOME, USERPROFILE: HOME, XDG_CONFIG_HOME: `${HOME}/xdg`, GIT_CONFIG_GLOBAL: `${HOME}/.gitconfig`, GIT_CONFIG_NOSYSTEM: '1', GIT_EDITOR: 'true', GIT_TERMINAL_PROMPT: '0', GITHUB_ACTIONS: '', GITHUB_STEP_SUMMARY: '', SHEETMD_NO_PROMPT: '1' };
  for (const k of Object.keys(ENV)) if (/^(GIT_(DIR|INDEX_FILE|WORK_TREE|PREFIX)|SHEETMD_AUTHOR)$/.test(k)) delete ENV[k]; writeFileSync(`${HOME}/.gitconfig`, '[user]\n\tname = Tess\n\temail = tess@example.com\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n');
  const o = `${ROOT}/open`; await pair(o); await good(git(o, 'init', '-q')); await good(git(o, 'add', '-A')); await good(git(o, 'commit', '-qm', 'Add budget')); const d = `${ROOT}/locked`; await pair(d); await as([WB], () => lock(bk(d), {}, quiet)); await good(git(d, 'init', '-q')); await good(git(d, 'add', '-A')); await good(git(d, 'commit', '-qm', 'Add budget')); await good(sm(d, 'git', 'on')); await good(git(d, 'init', '-q', '--bare', `${ROOT}/hub.git`)); await good(git(d, 'remote', 'add', 'origin', `${ROOT}/hub.git`));
});
after(() => rmSync(ROOT, { recursive: true, force: true, maxRetries: 5 }));
