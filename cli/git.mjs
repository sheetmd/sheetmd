/* SheetMD and Git: stops a commit or push whose linked files don't match, and takes changes across. See spec/GIT.md.
   Nothing here changes a workbook or its text unless a person runs accept or merge. */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, cpSync, readdirSync, chmodSync, appendFileSync } from 'node:fs';
import { join, dirname, basename, resolve, relative } from 'node:path';
import { homedir, userInfo, hostname } from 'node:os';
import { fileURLToPath } from 'node:url';
import { linked, matchOne, at } from './sheetmd.mjs';
import { judge, concerns, isBook, bookOf, allow, allowedAt, ALLOWED } from '../core/commit.mjs';
import { newSession } from '../core/history.mjs';
import { stampBy } from '../core/vault.mjs';
import { setValue } from '../core/table.mjs';

export const RUN = 'npx sheetmd';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const slash = p => p.replace(/\\/g, '/'), name = p => p.replace(/^.*\//, ''), dec = new TextDecoder();
export const quote = p => /^[\w./@:+-]+$/.test(p) ? p : `"${p}"`;

/* ---------- Talking to Git ---------- */
/* ok: any failure gives null. none: only "nothing found" (exit 1) does, so a real failure is never taken for an empty answer. */
export function git(args, { cwd, input, ok = false, none = false, raw = false } = {}) {
  try { const b = execFileSync('git', args, { cwd, input, maxBuffer: 2 ** 31 - 1, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); return raw ? new Uint8Array(b) : b.toString('utf8'); }
  catch (e) { if (e.code === 'ENOENT') throw Error('Git isn’t installed, or can’t be found.'); if (ok || none && e.status === 1) return null; throw Error(String(e.stderr || e.message).trim()); }
}
const names = s => (s || '').split(/[\0\n]/).filter(Boolean), has = (cwd, rev) => git(['rev-parse', '-q', '--verify', `${rev}^{commit}`], { cwd, ok: true })?.trim() || '';
export function top(cwd = process.cwd()) { const t = git(['rev-parse', '--show-toplevel'], { cwd, ok: true })?.trim(); if (t) return t; if (git(['rev-parse', '--git-dir'], { cwd, ok: true }) == null) throw Error('This folder isn’t in a Git repository.'); return cwd; }

/* The files in one commit, or in the commit being made when rev is ''. Never the files in the folder, which may be different. */
export class GitFs {
  constructor(cwd, rev = '') { this.cwd = cwd; this.rev = rev; this.kept = new Map(); }
  async list() { return this.all ||= [...new Set(names(git(this.rev ? ['ls-tree', '-r', '-z', '--name-only', '--full-tree', this.rev] : ['ls-files', '-z'], { cwd: this.cwd })))]; }
  async linked() { const s = git(['grep', '-l', '-z', '-I', ...(this.rev ? [] : ['--cached']), '-E', '-e', '^excel:', ...(this.rev ? [this.rev] : []), '--', ':(icase,top)*.md'], { cwd: this.cwd, none: true }); return names(s).map(p => this.rev ? p.slice(this.rev.length + 1) : p); }
  async read(p) {
    if (this.kept.has(p)) return this.kept.get(p); let b = null;
    if ((await this.list()).includes(p)) { b = git(['cat-file', '--filters', `${this.rev}:${p}`], { cwd: this.cwd, raw: true }); if (b.length < 1024 && dec.decode(b).startsWith('version https://git-lfs')) throw Error(`${name(p)} is kept in Git LFS and hasn’t been downloaded here.`); }
    this.kept.set(p, b); return b;
  }
  async stamp(p) { return (await this.list()).includes(p) ? '1' : null; }
}
/* Chosen files as they are in the folder now. */
class Folder { constructor(cwd, list) { this.cwd = cwd; this.all = list; } async list() { return this.all; } async read(p) { try { return new Uint8Array(readFileSync(join(this.cwd, p))); } catch { return null; } } async stamp(p) { return existsSync(join(this.cwd, p)) ? '1' : null; } }

/* ---------- The check ---------- */
/* A text that isn't in the commit only matters if it was left out or taken away. A workbook on its own is fine. */
async function find(cwd, fs, only, before, { folder = false } = {}) {
  if (only && ![...only].some(concerns)) return []; const all = await fs.list(), out = [];
  for (const x of await judge(fs, { only, before })) {
    if (folder && x.text) {
      const here = [x.book, x.text].filter(p => existsSync(join(cwd, p))); x.left = here.filter(p => !all.includes(p) && git(['check-ignore', '-q', '--', p], { cwd, ok: true }) == null);
      if (here.length === 2 && !['missing', 'no-book'].includes(x.why)) { const list = [...new Set([...all, ...here])], now = await judge(new Folder(cwd, list), { only: new Set([x.text]) }); x.inFolder = !now.some(y => y.text === x.text); }
    }
    if (x.why === 'missing' && !x.gone && !x.left?.length) continue; out.push(x);
  }
  return out;
}
const staged = async cwd => { const head = has(cwd, 'HEAD'); return find(cwd, new GitFs(cwd), new Set(names(git(['diff', '--cached', '--name-only', '--no-renames', '-z'], { cwd }))), head ? new GitFs(cwd, head) : null, { folder: true }); };
async function since(cwd, rev, from) { const a = has(cwd, from), b = has(cwd, rev); if (!b) throw Error(`There’s no commit called “${rev}” here.`); if (!a) throw Error(`There’s no commit called “${from}” here. If this is a build server, it needs the full history.`); const base = git(['merge-base', a, b], { cwd, ok: true })?.trim() || a; return find(cwd, new GitFs(cwd, b), new Set(names(git(['diff', '--name-only', '--no-renames', '-z', base, b], { cwd }))), new GitFs(cwd, base)); }

/* ---------- Saying what's wrong ---------- */
export const plain = (v, n = 60) => { const s = String(v ?? '').replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ').trim(); return !s ? '(blank)' : s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const LOOK = { styles: 'colours', paint: 'colours', rules: 'colour rules', widths: 'column widths', numbers: 'number formats', formulas: 'formulas', lists: 'drop-down lists', charts: 'charts', keep: 'other items', freeze: 'frozen headings', template: 'template' };
function details(x, most = 5) {
  const L = [...new Set([...x.conflicts.map(c => c.id && c.col ? `${plain(c.id)}  ${plain(c.col)}: ${plain(c.sheet)} in the workbook, ${plain(c.text)} in the text` : c.id ? `${plain(c.id)}  changed in both` : `${LOOK[c.col] || c.col}: changed in both`),
    ...x.problems.map(p => plain(`${p.id && !p.message.includes(p.id) ? `${p.id}: ` : ''}${p.message}`, 200)), ...x.changes.map(c => c.row && c.col ? `${plain(c.row)}  ${plain(c.col)}: ${plain(c.from)} → ${plain(c.to)}` : c.kind === 'new' ? `${plain(c.row)}  new row` : c.kind === 'gone' ? `${plain(c.row)}  row deleted` : c.kind === 'notes' ? 'the words around the rows' : LOOK[c.col] || c.col || 'formatting')])];
  if (x.message) L.unshift(plain(x.message, 200)); return L.length > most + 1 ? [...L.slice(0, most), `and ${L.length - most} more`] : L;
}
const torn = x => (x.problems || []).some(p => p.code === 'merge-marks');
function headline(x) {
  const t = x.text && name(x.text), b = name(x.book), by = x.by ? ` by ${plain(x.by, 40)}` : ''; if (torn(x)) return `${t} is still in the middle of a merge.`;
  if (x.inFolder) return `${t} and ${b} match in your folder, but this commit has only one of them up to date.`;
  return { sheet: `${b} changed, but ${t} doesn’t have the change.`, behind: `${t} is behind. ${b} has moved on.`, text: `${t} has a change${by} that ${b} doesn’t have.`, edited: `${t} was edited without SheetMD, so ${b} doesn’t have the change.`, both: `${t} and ${b} both changed, in different places.`, conflict: `${t} and ${b} both changed the same thing.`,
    held: `${t} breaks a rule of its sheet, so ${b} can’t take the change.`, resaved: `${t} was saved by another program. It still says the same as ${b}, but needs signing again.`, check: `Some of ${b} can’t be matched to ${t}.`, new: `${t} and ${b} have never been matched.`, missing: x.gone ? `${t} was removed, but ${b} still links to it.` : `${b} is linked to ${t}, which isn’t in this commit.`,
    'no-book': `${t} is linked to ${b}, which isn’t in ${x.left ? 'this commit' : 'the repository'}.`, unlisted: `${t} says it’s linked to ${b}, but ${b} doesn’t list it.`, 'no-sheet': `${t} is linked to a sheet that ${b} doesn’t have.`, unreadable: `${b} can’t be opened, so ${t || 'it'} can’t be checked.` }[x.why];
}
function ways(x) {
  const q = quote, both = `git add ${q(x.book)} ${q(x.text || '')}`.trim(), t = q(x.text || ''), undo = p => x.left ? [[`git checkout HEAD -- ${q(p)}`, 'put it back']] : [], take = [`${RUN} accept ${t}`, 'put the text’s change in the workbook'], back = [`${RUN} restore ${t}`, 'go back to the workbook’s text'];
  const W = x.inFolder ? [[both, 'add both files']] : torn(x) ? [[`git checkout --merge -- ${q(x.book)} ${t}`, 'go back to where Git stopped'], [`${RUN} merge`, 'then let SheetMD join them']] : { sheet: [[`${RUN} sync`, 'update the text from the workbook']], behind: [back], text: [take, back], edited: [take, back], both: [[`${RUN} accept ${t}`, 'keep both sets of changes']], conflict: [[`${RUN} accept ${t} --take workbook`, 'keep the workbook’s value'], [`${RUN} accept ${t} --take text`, 'keep the text’s value']], held: [back], resaved: [[`${RUN} accept ${t}`, 'sign it again']], missing: x.left?.length ? [[`git add ${t}`, 'add it']] : undo(x.text), 'no-book': x.left?.length ? [[`git add ${q(x.book)}`, 'add it']] : undo(x.book) }[x.why] || [];
  return x.text ? [...W, [`${RUN} allow ${t} "reason"`, 'let them differ']] : W;
}
export function tell(list) {
  const L = []; for (const x of list) { L.push(headline(x), ...details(x).map(s => `  ${s}`), ''); const w = ways(x), n = Math.max(0, ...w.map(a => a[0].length)); for (const [cmd, what] of w) L.push(`  ${cmd.padEnd(n)}   ${what}`); L.push(''); }
  return `${L.join('\n')}\n`;
}
const stoppedAt = cwd => resolve(cwd, git(['rev-parse', '--git-path', 'sheetmd-stopped.json'], { cwd }).trim());
function remember(cwd, list) { const f = stoppedAt(cwd); if (list.length) writeFileSync(f, JSON.stringify(list.filter(x => x.text).map(x => ({ text: x.text, book: x.book, code: x.code })))); else rmSync(f, { force: true }); }

/* ---------- What Git runs ---------- */
const read0 = () => { try { return readFileSync(0, 'utf8'); } catch { return ''; } };
export async function hook(event, args, say = s => process.stderr.write(`${s}\n`)) {
  const cwd = top(), push = event === 'pre-push', what = push ? 'push' : 'commit'; let bad = [];
  if (!push) bad = (await staged(cwd)).filter(x => !x.allowed);
  else for (const l of read0().split('\n').filter(Boolean)) {
    const [, sha, , old] = l.split(' '); if (!sha || /^0+$/.test(sha)) continue; const known = !/^0+$/.test(old) && has(cwd, old), skip = [...(known ? [`^${old}`] : []), ...(args[0] && !/[:/\\]/.test(args[0]) ? ['--not', `--remotes=${args[0]}`] : [])];
    const sent = names(git(['rev-list', sha, ...skip], { cwd })); if (!sent.length) continue; const files = new Set(names(git(['log', '-m', '--name-only', '--no-renames', '--format=', '-z', sha, ...skip], { cwd }))), base = has(cwd, `${sent.at(-1)}^`) || known;
    for (const x of await find(cwd, new GitFs(cwd, sha), files, base ? new GitFs(cwd, base) : null)) if (!x.allowed && !bad.some(y => y.code === x.code)) bad.push(x);
  }
  remember(cwd, bad); if (!bad.length) return 0;
  say(`\nSheetMD stopped this ${what}.\n\n${tell(bad)}${push ? 'Commit the fix, then push again.' : bad.every(x => x.inFolder) ? 'Then commit again.' : 'Add the files that change, then commit again.'}\n`); return 1;
}

/* ---------- Check a commit by hand, or on a build server ---------- */
async function checkCommit(rev, from, say = console.log) {
  const cwd = top(), list = from ? await since(cwd, rev || 'HEAD', from) : await find(cwd, new GitFs(cwd, rev ? has(cwd, rev) || (() => { throw Error(`There’s no commit called “${rev}” here.`); })() : ''), null, null, { folder: !rev });
  const bad = list.filter(x => !x.allowed), ok = list.filter(x => x.allowed), said = [...(bad.length ? [tell(bad).trimEnd()] : []), ...ok.map(x => `Allowed to differ: ${plain(x.allowed, 300)}`), ...(bad.length ? [] : [ok.length ? 'The rest match.' : 'Linked files match.'])].join('\n');
  /* Cell values are other people's words, so a build server is told not to read them as commands. */
  const ci = process.env.GITHUB_ACTIONS === 'true', mark = crypto.randomUUID(); if (ci) say(`::stop-commands::${mark}`); say(said); if (ci) say(`::${mark}::`);
  if (ci) { for (const x of bad) say(`::error file=${esc(x.text || x.book, true)},title=Linked files don’t match::${esc(headline(x))}`); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${bad.length ? 'Linked files don’t match' : 'Linked files match'}\n\n~~~~~~text\n${said.replace(/~{6,}/g, '~')}\n~~~~~~\n`); }
  return bad.length;
}
const esc = (s, prop) => { s = String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'); return prop ? s.replace(/:/g, '%3A').replace(/,/g, '%2C') : s; };

/* ---------- Accept and allow ---------- A person's decision, so a script has to say whose it is. */
function person(by, what) { if (by) return by; if (!process.stdin.isTTY) throw Error(`A person has to ${what} this. Say who with --by "name".`); return git(['config', 'user.name'], { ok: true })?.trim() || userInfo().username; }
/* A path as typed, or as printed by the check, which starts at the top of the repository. */
function place(file) { const here = resolve(file); if (existsSync(here)) return here; let t; try { t = resolve(top(), file); } catch { t = here; } return existsSync(t) ? t : here; }
async function textsOf(file) { const f = place(file); if (!isBook(slash(f))) return [f]; if (!existsSync(f)) throw Error(`${basename(f)} can’t be found.`); const h = at(dirname(f)); h.all = await h.fs.list(); const e = await h.open(slash(f)); if (!e.links.length) throw Error(`${basename(f)} has no linked sheets.`); return e.links.map(l => l.path); }

export async function accept(file, { by, take } = {}, say = console.log) {
  if (take && !['workbook', 'text'].includes(take)) throw Error('--take needs “workbook” or “text”.'); let left = 0;
  for (const f of await textsOf(file)) {
    const w = await linked(f), who = person(by, 'accept'), t = basename(f), b = basename(w.book), session = newSession({ author: { id: '', name: who }, machine: { id: 'local', name: hostname() } }), extra = { who: { sheet: { id: '', name: 'Someone, in Excel' }, text: { id: '', name: stampBy(w.raw) || 'Someone, in the text file' } }, note: `Accepted by ${who}` };
    if (w.l.state.state === 'match' && w.stamp === 'good') { say(`${t} and ${b} match already.`); continue; }
    /* For a clash the workbook's value goes into the text first. Then, if the text's was wanted, it goes across as a change of its own, so the history shows both. */
    const clash = (w.l.state.conflicts || []).filter(c => !c.kind), odd = (w.l.state.conflicts || []).filter(c => c.kind);
    if (odd.length || clash.length && !take) { say(`${headline({ text: t, book: b, why: 'conflict' })}\n${details({ conflicts: w.l.state.conflicts, problems: [], changes: [] }, 20).map(s => `  ${s}`).join('\n')}\n${odd.length ? 'Settle this in Excel, then try again.' : `Say which to keep, with --take workbook or --take text.`}`); left++; continue; }
    if (clash.length) await w.h.saveText(w.e, w.l, clash.reduce((s, c) => setValue(s, c.id, c.col, c.sheet), w.text), stampBy(w.raw));
    let done = await matchOne(w.h, w.e, w.l, session, say, extra);
    if (done && clash.length && take === 'text') { const x = await linked(f); await x.h.saveText(x.e, x.l, clash.reduce((s, c) => setValue(s, c.id, c.col, c.text), x.text), stampBy(w.raw)); done = await matchOne(x.h, x.e, x.l, session, say, extra); }
    const now = await linked(f); if (done && now.l.state.state === 'match' && now.stamp === 'good') say(`Done. ${t} and ${b} match.`); else { left++; if (done) say(`${t} and ${b} still differ: ${details({ conflicts: [], problems: now.l.state.problems || [], changes: [] }).join(' ') || now.l.state.label}`); }
  }
  return left;
}

export async function allowPair(file, reason, by, say = console.log) {
  if (!reason?.trim()) throw Error(`Say why they can differ: ${RUN} allow ${quote(slash(file))} "reason"`);
  const cwd = top(), who = person(by, 'allow'), rel = p => slash(relative(cwd, resolve(p))), want = isBook(slash(file)) ? { book: rel(place(file)) } : { text: rel(place(file)) }, mine = x => x.text && (want.text ? x.text === want.text : x.book === want.book);
  let stopped = []; try { stopped = JSON.parse(readFileSync(stoppedAt(cwd), 'utf8')); } catch { /* nothing was stopped */ }
  const all = await new GitFs(cwd).list(), near = [...new Set([...all, ...[want.text, want.book].filter(p => p && existsSync(join(cwd, p)))])]; if (want.text) { const t = await new Folder(cwd, near).read(want.text), b = t && bookOf(want.text, dec.decode(t)); if (b && existsSync(join(cwd, b))) near.push(b); }
  const list = [...stopped, ...await find(cwd, new GitFs(cwd), null, null, { folder: true }), ...await judge(new Folder(cwd, [...new Set(near)]), { only: new Set([want.text || want.book]) })].filter(mine);
  if (!list.length) { say('Those files match, so there’s nothing to allow.'); return 0; }
  const saved = new Set(); for (const t of new Set(list.map(x => x.text))) { const f = join(cwd, allowedAt(t)), pairs = list.filter(x => x.text === t); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, allow(existsSync(f) ? readFileSync(f, 'utf8') : '', { text: t, book: pairs[0].book, reason, by: who, day: new Date().toLocaleDateString('sv'), codes: [...new Set(pairs.map(x => x.code))] })); saved.add(allowedAt(t)); }
  git(['add', '-f', '--', ...saved], { cwd }); say(`Allowed, and written down in ${[...saved].join(' and ')}, which is ready to commit.\nIt covers these versions only. If either file changes, the check is back.`); return 0;
}

/* ---------- On and off ----------
   A copy of SheetMD goes in the person's home folder, so the check keeps working when a download is cleared or this folder moves. */
const HOME = () => join(homedir(), '.sheetmd'), MARK = '# Added by SheetMD (npx sheetmd git on)', EVENTS = { 'sheetmd-commit': ['pre-commit', 'pre-merge-commit'], 'sheetmd-push': ['pre-push'] };
const call = event => { const f = slash(join(HOME(), 'hook.sh')); return `[ ! -f "${f}" ] || sh "${f}" ${event}`; };
const modern = () => { const [a, b] = (/(\d+)\.(\d+)/.exec(git(['version'])) || [0, 0, 0]).slice(1).map(Number); return a > 2 || a === 2 && b >= 54; };
function install() {
  const app = join(HOME(), 'app'); mkdirSync(HOME(), { recursive: true });
  if (resolve(app) !== ROOT) { rmSync(app, { recursive: true, force: true }); for (const d of ['core', 'cli', 'mcp', 'skills', 'package.json', 'LICENSE']) if (existsSync(join(ROOT, d))) cpSync(join(ROOT, d), join(app, d), { recursive: true }); }
  /* If Node has gone, say so and let the commit through. A missing program shouldn't stop work in every repository. */
  writeFileSync(join(HOME(), 'hook.sh'), `#!/bin/sh\n${MARK}\n# Git runs this before a commit or push. It checks files linked by SheetMD. Turn it off with: ${RUN} git off\nhere=$(dirname "$0")\nnode="${slash(process.execPath)}"\n[ -x "$node" ] || node=$(command -v node) || { echo "SheetMD: Node can't be found, so linked files weren't checked. To fix it, run: ${RUN} git on" >&2; exit 0; }\nexec "$node" "$here/app/cli/sheetmd.mjs" git hook "$@"\n`);
}
const hooksDir = cwd => resolve(cwd, git(['rev-parse', '--git-path', 'hooks'], { cwd }).trim());
function here(cwd) {
  const d = hooksDir(cwd), busy = []; mkdirSync(d, { recursive: true });
  for (const e of Object.values(EVENTS).flat()) { const f = join(d, e), text = `#!/bin/sh\n${MARK}\n${call(e === 'pre-push' ? e : 'pre-commit')} "$@"\n`; if (existsSync(f) && !readFileSync(f, 'utf8').includes(MARK)) busy.push(`  ${slash(f)}\n    ${call(e === 'pre-push' ? e : 'pre-commit')} "$@" || exit 1`); else { writeFileSync(f, text); chmodSync(f, 0o755); } }
  return busy;
}
export function on({ only = false } = {}, say = console.log) {
  const whole = !only && modern(); if (!whole) { let cwd; try { cwd = top(); } catch { throw Error(only ? 'This folder isn’t in a Git repository.' : 'Your Git is older than 2.54, so this has to be turned on in each repository. Run it again from inside one, or update Git.'); } install(); const busy = here(cwd); say(`SheetMD now checks linked files before each commit and push in this repository.${only ? '' : '\nYour Git is older than 2.54, so do this once in each repository.'}`); if (busy.length) say(`\nThese already have a script of their own, so they were left alone. Add this line near the top of each:\n${busy.join('\n')}`); }
  else { install(); for (const [id, events] of Object.entries(EVENTS)) { git(['config', '--global', '--replace-all', `hook.${id}.command`, call(id === 'sheetmd-push' ? 'pre-push' : 'pre-commit')]); git(['config', '--global', '--unset-all', `hook.${id}.event`], { ok: true }); for (const e of events) git(['config', '--global', '--add', `hook.${id}.event`, e]); } say('SheetMD now checks linked files before each commit and push, in every repository on this computer.'); }
  say(`Turn it off with: ${RUN} git off\nOther people aren’t covered by this. To check every pull request, run: ${RUN} git protect`);
}
export function off(say = console.log) {
  for (const id of Object.keys(EVENTS)) git(['config', '--global', '--remove-section', `hook.${id}`], { ok: true });
  try { const d = hooksDir(top()); for (const e of Object.values(EVENTS).flat()) { const f = join(d, e); if (existsSync(f) && readFileSync(f, 'utf8').includes(MARK)) rmSync(f); } } catch { /* not in a repository */ }
  rmSync(join(HOME(), 'app'), { recursive: true, force: true }); rmSync(join(HOME(), 'hook.sh'), { force: true }); if (existsSync(HOME()) && !readdirSync(HOME()).length) rmSync(HOME(), { recursive: true }); say('SheetMD no longer checks commits or pushes on this computer.');
}
function state(say = console.log) {
  const set = existsSync(join(HOME(), 'hook.sh')), all = set && !!git(['config', '--global', '--get', 'hook.sheetmd-commit.command'], { ok: true }) && modern(); let local = false, flow = null; try { const t = top(); local = set && existsSync(join(hooksDir(t), 'pre-commit')) && readFileSync(join(hooksDir(t), 'pre-commit'), 'utf8').includes(MARK); flow = existsSync(join(t, FLOW)); } catch { /* not in a repository */ }
  say(`Commits and pushes: ${all ? 'checked in every repository on this computer' : local ? 'checked in this repository' : `not checked. Turn it on with: ${RUN} git on`}`); if (flow != null) say(`Pull requests:      ${flow ? 'checked' : `not checked. Turn it on with: ${RUN} git protect`}`);
}

/* ---------- Everyone else ---------- A check on the server covers people who have nothing installed. */
const FLOW = '.github/workflows/sheetmd.yml';
const flow = () => `# Added by "${RUN} git protect". Fails a pull request when a workbook and its linked text file don't match.
name: SheetMD
on:
  pull_request:
  merge_group:
permissions:
  contents: read
jobs:
  match:
    name: Linked files match
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 0
          lfs: true
          persist-credentials: false
      # HEAD is the merged result, and HEAD^1 is the branch it's going into.
      - run: npx --yes sheetmd@${VERSION} git check HEAD --since HEAD^1
`;
const block = (old, lines) => { const A = '# sheetmd:start', B = '# sheetmd:end', t = `${A}\n${lines.join('\n')}\n${B}\n`, s = old.replace(/\r\n/g, '\n'), i = s.indexOf(A), j = s.indexOf(B, i); return i >= 0 && j > i ? s.slice(0, i) + t + s.slice(j + B.length).replace(/^\n/, '') : `${s && !s.endsWith('\n') ? `${s}\n` : s}${s ? '\n' : ''}${t}`; };
export function protect(say = console.log) {
  const cwd = top(), old = f => existsSync(join(cwd, f)) ? readFileSync(join(cwd, f), 'utf8') : '', put = (f, t) => { mkdirSync(dirname(join(cwd, f)), { recursive: true }); writeFileSync(join(cwd, f), t); };
  put(FLOW, flow()); put('.gitattributes', block(old('.gitattributes'), [`${ALLOWED} text merge=union`])); put('.gitignore', block(old('.gitignore'), ['*.backups.zip', '*.recovered.zip', '*.history.jsonl.gz', '~$*.xls*']));
  say(`Added:\n  ${FLOW}   checks every pull request\n  .gitattributes                  lets notes about allowed differences merge\n  .gitignore                      leaves out SheetMD’s local backups\n\nCommit these. Then, so nobody can merge past it, make “Linked files match” a required check in the repository’s settings on GitHub.\nNot on GitHub? Have your build server run: npx --yes sheetmd@${VERSION} git check HEAD --since origin/main`);
}

/* ---------- Commands ---------- */
export async function run(argv) {
  const args = [...argv], flag = f => { const i = args.indexOf(f); if (i < 0) return null; const v = args.splice(i, 2)[1]; if (v == null) throw Error(`${f} needs a value after it.`); return v; }, bare = f => { const i = args.indexOf(f); return i >= 0 && !!args.splice(i, 1); };
  const [cmd, a] = args, set = n => { if (n) process.exitCode = 1; };
  if (cmd === 'git' && a === 'hook') { const [, , event, ...rest] = args; try { set(await hook(event, rest)); } catch (e) { process.stderr.write(`\nSheetMD couldn’t check this: ${e.message}\nTo go ahead without the check, add --no-verify to the Git command.\n\n`); process.exitCode = 1; } return; }
  const by = flag('--by') || process.env.SHEETMD_AUTHOR;
  if (cmd === 'accept') { const take = flag('--take'); if (!args[1]) throw Error(`Say which file: ${RUN} accept Budget.sheet.md`); return set(await accept(args[1], { by, take })); }
  if (cmd === 'allow') { if (!args[1]) throw Error(`Say which file and why: ${RUN} allow Budget.sheet.md "reason"`); return set(await allowPair(args[1], args.slice(2).join(' '), by)); }
  if (cmd === 'merge') { const take = []; for (let t; (t = flag('--take'));) take.push(t); const workbook = flag('--workbook'); return set(await (await import('./merge.mjs')).mergeAll({ take, workbook, by })); }
  if (a === 'on') return on({ only: bare('--here') }); if (a === 'off') return off(); if (a === 'protect') return protect();
  if (a === 'check') { const from = flag('--since'); return set(await checkCommit(args[2], from)); }
  if (a) throw Error(`There’s no “git ${a}”. Use git on, git off, git protect or git check.`); state();
}
