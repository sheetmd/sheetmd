/* "sheetmd merge": when Git stops because two branches changed the same linked workbook, this puts them together row by row. See spec/GIT.md.
   Git keeps all three versions of a stopped file (before the split, ours, theirs), so nothing here depends on how the merge was started. */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { userInfo } from 'node:os';
import { git, top, plain, quote, RUN, GitFs } from './git.mjs';
import { mergeBooks } from '../core/branches.mjs';
import { isBook, isText, isKept, bookOf } from '../core/commit.mjs';
import { newSession } from '../core/history.mjs';
import { isLockedBook, isLockedText } from '../core/lock.mjs';

const dec = new TextDecoder(), name = p => p.replace(/^.*\//, '');
/* --take ours, --take "B-04/Cost=theirs", --take "B-12=both" */
export function choices(list) {
  const m = new Map();
  for (const t of list) { const x = /^(?:([\s\S]+)=)?(ours|theirs|both)$/.exec(t); if (!x || x[2] === 'both' && !x[1]) throw Error(`“${t}” isn’t a choice. Use --take ours, --take theirs, or --take "B-04/Cost=theirs" for one value.`); m.set(x[1] || '*', x[2]); }
  return m;
}
const table = rows => { const n = Math.max(...rows.map(r => r[0].length)); return rows.map(([a, b]) => `  ${a.padEnd(n)}   ${b}`); };
function ask(book, r) {
  const L = [`${name(book)}: ${r.why}`, ''];
  if (r.both) return [...L, ...table([['ours', r.both.ours.join(', ')], ['theirs', r.both.theirs.join(', ')]]), '', ...table([[`${RUN} merge --workbook ours`, 'keep ours, then redo theirs in Excel'], [`${RUN} merge --workbook theirs`, 'keep theirs, then redo ours in Excel']]), '', 'Row changes from both branches are kept either way.'].join('\n');
  if (!r.clashes.length) return L[0];
  const other = s => s === 'ours' ? 'theirs' : 'ours';
  for (const c of r.clashes) L.push(`  ${c.kind === 'words' ? `The words or layout around the rows of “${plain(c.sheet)}” changed on both` : c.kind === 'new' ? `${plain(c.id)}  added on both branches, as different rows` : c.kind === 'gone' ? `${plain(c.id)}  deleted on ${c.by}, but ${c.cols.map(x => plain(x)).join(', ')} changed on ${other(c.by)}` : `${plain(c.id)}  ${plain(c.col)}: ${plain(c.ours)} on ours, ${plain(c.theirs)} on theirs`}`);
  const one = r.clashes.find(c => c.id && c.kind !== 'new'), twin = r.clashes.find(c => c.kind === 'new');
  return [...L, '', ...table([[`${RUN} merge --take ours`, 'keep ours wherever they clash'], [`${RUN} merge --take theirs`, 'keep theirs wherever they clash'],
    ...(one ? [[`${RUN} merge --take "${one.id}${one.col ? `/${one.col}` : ''}=theirs"`, 'choose one at a time (repeat --take for more)']] : []), ...(twin ? [[`${RUN} merge --take "${twin.id}=both"`, 'keep both rows, and give theirs the next free ID']] : [])])].join('\n');
}

export async function mergeAll({ take = [], workbook = null, by } = {}, say = console.log) {
  if (workbook && !['ours', 'theirs'].includes(workbook)) throw Error('--workbook needs “ours” or “theirs”.');
  const picks = choices(take), cwd = top(), stages = new Map(), list = a => git(['ls-files', '-z', ...a], { cwd }).split('\0').filter(Boolean); let left = 0;
  for (const l of list(['-u'])) { const m = /^\d+ [0-9a-f]+ ([123])\t([\s\S]+)$/.exec(l); stages.set(m[2], [...(stages.get(m[2]) || []), +m[1]]); }
  if (!stages.size) { say('Git isn’t waiting on a merge here, so there’s nothing to do.'); return 0; }
  const get = (n, p) => (stages.get(p) || []).includes(n) ? git(['cat-file', '--filters', `:${n}:${p}`], { cwd, raw: true }) : null, textAt = (n, p) => { const b = get(n, p); return b && dec.decode(b); };
  const all = new Set(list([])), settled = new Set(), stuck = new Set(), partner = p => { for (const n of [2, 3, 1]) { const t = isText(p) && textAt(n, p); if (t && bookOf(p, t)) return bookOf(p, t); } return null; };
  const who = by || git(['config', 'user.name'], { cwd, ok: true })?.trim() || userInfo().username;
  const wait = (p, why) => { left++; stuck.add(p); say(why); }, joined = []; const now = new GitFs(cwd); for (const t of await now.linked()) if (!stages.has(t)) { const raw = dec.decode(await now.read(t) || new Uint8Array()), b = bookOf(t, raw); if (b) joined.push({ t, raw, b }); }
  /* Someone may have fixed a file by hand since Git stopped. That is never written over. */
  const touched = p => { let now; try { now = readFileSync(join(cwd, p)); } catch { return false; } const sides = [2, 3].map(n => get(n, p)).filter(Boolean); if (isBook(p)) return !sides.some(b => now.equals(b)); const eol = s => s.replace(/\r\n/g, '\n'), s = eol(now.toString('utf8')); return !/^(<{7}|={7}|>{7})/m.test(s) && !sides.some(b => eol(dec.decode(b)) === s); };
  const rebasing = ['rebase-merge', 'rebase-apply'].some(d => existsSync(resolve(cwd, git(['rev-parse', '--git-path', d], { cwd }).trim())));

  /* Joining two versions means reading them both, and a locked workbook needs a person for that. So one version is kept, and the other's changes are made again. */
  const whole = (p, texts) => { const all = [p, ...texts].map(quote).join(' '); wait(p, [`${name(p)} is locked, so its two versions can’t be joined row by row. Keep one, then make the other’s changes again:`, '', ...table([[`git checkout --ours -- ${all}`, 'keep ours'], [`git checkout --theirs -- ${all}`, 'or keep theirs'], [`git add -- ${all}`, 'then mark it as settled']]), '', `If the two still don’t fit together, run “${RUN} sync”, which needs the workbook password.${rebasing ? ' In a rebase, “ours” is the branch you’re moving onto and “theirs” is your own work.' : ''}`].join('\n')); };
  for (const p of [...stages.keys()].filter(isBook)) {
    const b = name(p), at = stages.get(p), f = quote(p), folder = p.slice(0, -b.length);
    if ([1, 2, 3].some(n => isLockedBook(get(n, p)))) { const mine = [...stages.keys()].filter(t => partner(t) === p); whole(p, mine); mine.forEach(t => stuck.add(t)); continue; }
    if (at.length < 3) { wait(p, at.includes(1) ? `${b} was deleted on one branch and changed on the other. Keep it with “git add ${f}”, or remove it with Git.` : `${b} was added separately on both branches, so there’s nothing to compare with. Keep one with: git checkout --ours ${f}`); continue; }
    if ([...all].some(x => isKept(x) && x.startsWith(`${folder}.req/${b.replace(/(\.md)?\.xls[xm]$/i, '')}/`))) { wait(p, `${b} keeps its SheetMD data in a .req folder, which this can’t merge yet. Run “${RUN} pack ${f}” on both branches, commit, then merge again.`); continue; }
    if (existsSync(join(cwd, `${folder}~$${b}`))) { wait(p, `${b} is open in Excel. Close it, then run this again.`); continue; }
    const texts = [...stages.keys()].filter(t => partner(t) === p), v = n => ({ bytes: get(n, p), texts: Object.fromEntries(texts.map(t => [t, textAt(n, t)])) });
    const hand = [p, ...texts].filter(touched); if (hand.length) { wait(p, `${hand.map(name).join(' and ')} ${hand.length > 1 ? 'have' : 'has'} been changed since Git stopped, so this won’t write over ${hand.length > 1 ? 'them' : 'it'}. To start again from where Git stopped: git checkout --merge -- ${[p, ...texts].map(quote).join(' ')}`); continue; }
    const r = await mergeBooks({ path: p, base: v(1), ours: v(2), theirs: v(3), clean: Object.fromEntries(joined.filter(x => x.b === p).map(x => [x.t, x.raw])), take: picks, workbook, session: newSession({ author: { id: '', name: who } }) });
    if (!r.ok) { wait(p, ask(p, r) + (rebasing && (r.both || r.clashes.length) ? '\n\nIn a rebase, “ours” is the branch you’re moving onto and “theirs” is your own work.' : '')); continue; }
    const put = (x, data) => { mkdirSync(dirname(join(cwd, x)), { recursive: true }); writeFileSync(join(cwd, x), data); git(['add', '--', x], { cwd }); settled.add(x); };
    put(p, r.bytes); for (const [x, t] of Object.entries(r.texts)) if (all.has(x)) put(x, t);
    say([`${b} is merged.`, ...r.notes.map(n => `  ${n}`), ...(workbook && r.lost.length ? [`  Left out, to redo in Excel: ${r.lost.join(', ')}.`] : [])].join('\n'));
  }
  const other = [];
  for (const p of stages.keys()) {
    if (settled.has(p) || stuck.has(p) || stuck.has(partner(p))) continue;
    if (isText(p) && [1, 2, 3].some(n => { const t = textAt(n, p); return t && isLockedText(t); })) { whole(p, []); continue; }
    if (partner(p) && !stages.has(partner(p))) wait(p, `${name(p)} changed on both branches, but its workbook changed on only one. Keep one text with “git checkout --ours ${quote(p)}” or “--theirs”, then run: ${RUN} accept ${quote(p)}`); else other.push(name(p));
  }
  if (other.length) say(`Still for you to settle: ${other.join(', ')}`);
  if (!left && !other.length) say('Finish as usual, with git commit or git rebase --continue.'); return left;
}
