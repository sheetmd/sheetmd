#!/usr/bin/env node
/* SheetMD CLI — Works on linked .md.xlsx workbooks and .md files without Excel open (Apache-2.0). */
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync, readdirSync, watch as fsWatch, statSync, rmSync, realpathSync, openSync, readSync, closeSync } from 'node:fs';
import { join, dirname, basename, resolve, relative } from 'node:path';
import { userInfo } from 'node:os';
import { fileURLToPath } from 'node:url';
import { newSession } from '../core/history.mjs';
import { check, report } from '../core/gate.mjs';
import { parse, update, setValue } from '../core/table.mjs';
import { hiddenCols } from '../core/items.mjs';
import { stampOf, dress, undress, mdName } from '../core/vault.mjs';
import { plain } from '../core/rich.mjs';
import { extractWorkbook } from '../core/extract.mjs';
import { bookOf, locks, scrambled } from '../core/commit.mjs';
import { peek, isLockedBook } from '../core/lock.mjs';
import { LockFs, LockHost, reader, asker, backupLocked, changeLines, lockSays, staleSays, stop, quote } from './locks.mjs';
import { guardFiles, PATHS } from '../skills/guard.mjs';
import * as P from '../core/project.mjs';
import * as C from './comments.mjs';

const HELP = `SheetMD CLI v0.5 (https://sheetmd.org) — An initiative of Ergoswift

Proposing changes (validated by the Atomic Gate, stamped, and queued for review):
  show     Risks.md [R-03]                       rows, columns, and validation rules
  set      Risks.md R-03 Status "Late"           propose a cell edit (use - to read from stdin)
  add      Risks.md Title="Slow start" Owner=Ana propose a new row
  submit   Risks.md                              validate & stamp an edit made directly
  restore  Risks.md                              restore agreed Markdown (keeps edited copy beside it)
    --by "name"                                  author/agent attribution on the stamp

Inspecting & extracting .md.xlsx workbooks:
  review [Plan.md.xlsx] [--wait]                 what a person decided at the private link
  comments [Plan.md.xlsx] [--all]                read what a person said at the private link
  open     Plan.md.xlsx                          open it in the editor at a private link on this computer
    --for "Your name"                            the name your changes are saved under
    --stop                                       close every open link
  extract  Plan.md.xlsx [--out <dir>] [--json]   extract embedded Markdown & verify history

Keeping folders matched & guarded:
  status   [folder]                              show sync status (exits 1 if out of sync)
  check    [folder]                              verify stamps & rules (exits 1 on error)
  sync     [folder]                              update Markdown from Excel (Markdown edits wait for review)
  watch    [folder] [--sync]                     watch a folder for changes
  link     Plan.xlsx Risks                       link a sheet and rename workbook to Plan.md.xlsx
  backup   Plan.md.xlsx                          add a deduplicated snapshot to Plan.backups.zip
  unpack | pack Plan.md.xlsx                     move metadata to .req/ for Git, or back inside .md.xlsx
  guard    [folder]                              install AGENTS.md, Agent Skill, Cursor rule & Claude hooks
  mcp                                            start the SheetMD stdio MCP server

Locking files with a password (experimental):
  lock     Budget.md.xlsx                        put a password on a workbook and its text files
    --new-key | --off                            change the reading password, or go back to ordinary files
  unlock   Budget.md.xlsx                        let programs on this computer read the text and suggest changes
    --show | --forget                            show the reading password to a person, or take it off this computer
  send     Budget.sheet.md "Budget for Lee.md"   make a locked copy of the text, with its own password

Using Git (stops a commit or push when linked files don’t match):
  git on [--here]                                check every repository on this computer, or only this one
  git off                                        stop checking
  git protect                                    check every pull request on GitHub, for the whole team
  git check [commit] [--since <commit>]          check a commit by hand or on a build server (exits 1 if files differ)
  git diff Budget.sheet.md [from] [to]           compare two versions of a linked text, row by row
  accept   Budget.sheet.md                       a person puts the text’s change in the workbook
    --take workbook|text                         which value to keep when both changed
  allow    Budget.sheet.md "reason"              a person lets these exact versions differ
  merge    [--take ours|theirs]                  join two branches’ rows after Git stops on a workbook`;

const SKIP = /^(node_modules|\.git|\.claude|Backups)$/i, slash = p => p.replace(/\\/g, '/'), full = p => slash(resolve(p)), dec = new TextDecoder(), s_ = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const save = (f, data) => { mkdirSync(dirname(f), { recursive: true }); const t = `${f}.${process.pid}.tmp`; writeFileSync(t, data); try { renameSync(t, f); } catch (e) { rmSync(t, { force: true }); throw e; } };

export class DiskFs {
  constructor(root) { this.root = full(root); }
  async list() { const o = [], go = (d, n) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = `${d.replace(/\/$/, '')}/${e.name}`; if (e.isDirectory()) { if (n < 6 && !SKIP.test(e.name)) go(p, n + 1); } else o.push(p); } }; go(this.root, 0); return o; }
  async read(p) { try { return new Uint8Array(readFileSync(p)); } catch (e) { if (e.code === 'ENOENT' || e.code === 'EISDIR') return null; throw e; } }
  async first(p) { let f; try { f = openSync(p, 'r'); } catch (e) { if (e.code === 'ENOENT' || e.code === 'EISDIR') return null; throw e; } try { const b = new Uint8Array(16); return b.subarray(0, readSync(f, b, 0, 16, 0)); } finally { closeSync(f); } }
  async write(p, b) { save(p, b); }
  async stamp(p) { try { const s = statSync(p); return `${s.mtimeMs}/${s.size}`; } catch { return null; } }
  async remove(p) { rmSync(p); }
  async names(d) { try { return readdirSync(d, { withFileTypes: true }).filter(e => e.isFile()).map(e => d + e.name); } catch { return []; } }
}

const me = by => newSession({ author: { id: by ? '' : 'local', name: by || process.env.SHEETMD_AUTHOR || userInfo().username } });
/* ring: the passwords this command may use or ask for. Without one, it can only read locked texts, with the reading password saved on this computer. */
export const at = (dir, ring = reader()) => new LockHost(new LockFs(new DiskFs(dir), ring));
const locked = p => existsSync(join(dirname(p), '~$' + basename(p)));

/* With a ring, the workbook is opened too. Without one, a locked text is read on its own, which is all that reading and suggesting need. */
export async function linked(file, { ring = null } = {}) {
  const f = full(file); if (!existsSync(f)) throw Error(`${basename(file)} can’t be found.`);
  let raw = readFileSync(f, 'utf8'); if (scrambled(raw)) stop('other', `${basename(f)} is encrypted by something other than SheetMD, and can’t be read here. Leave it as it is.`);
  const lk = peek(raw), x = P.head(raw).excel; if (lk?.state === 'copy') stop('copy', `${basename(f)} is a locked copy that somebody sent. It can be read, and not changed.`);
  if (!x) throw Error(`${basename(f)} isn’t linked to a workbook, so it can be edited in the usual way.`);
  const book = full(resolve(dirname(f), x));
  if (lk && !ring) { const fs = new LockFs(new DiskFs(dirname(f)), reader()), t = await fs.text(f), agreed = undress(t.agreed); return { f, raw: t.plain, text: undress(t.plain), agreed, stamp: await stampOf(t.plain), book, l: { sheet: P.head(agreed).sheet }, lk: t, fs }; }
  if (!existsSync(book)) throw Error(`${basename(f)} is linked to ${x}, which can’t be found.`);
  if (!ring && isLockedBook(await new DiskFs(dirname(book)).first(book))) stop('locked', `${lockSays({ why: 'lock-text', text: f, book })} A person can finish locking them, with: npx sheetmd lock ${quote(basename(book))}`);
  const h = at(dirname(book), ring || undefined); h.all = await h.fs.list(); const e = await h.open(book), t = lk && await h.fs.text(f); if (t) raw = t.plain;
  const l = e.links.find(k => full(h.mdPath(e, k)).toLowerCase() === f.toLowerCase());
  if (!l) throw Error(`${basename(book)} doesn’t list ${basename(f)} as linked.`);
  return { h, e, l, f, raw, text: undress(raw), agreed: P.accepted(e.store, l).text, stamp: await stampOf(raw), book, lk: t, fs: h.fs };
}
/* A suggestion in a locked text goes in a second block, below the agreed one. The agreed text isn't touched, and the workbook isn't needed. */
async function suggestLocked(w, next, by) {
  const { f, lk, fs } = w; if (lk.stale) stop('stale', staleSays(f)); await fs.writeText(f, { agreed: lk.agreed, suggested: next === w.agreed ? null : await dress(next, by), excel: lk.excel, book: lk.book, key: fs.ring.keys.get(lk.kid) });
  return next === w.agreed ? 'That’s what the agreed text says already, so nothing is waiting.' : `Written to ${basename(f)}, which is still locked. It’s waiting for a person to accept it, which needs the workbook password.`;
}

async function suggest(w, next, by) {
  const c = check(w.agreed, next);
  if (!c.ok) throw Error(`Not changed.\n${report(basename(w.f), c)}`);
  if (next === w.text && w.stamp === 'good') return 'That’s what it says already.'; if (w.lk) return suggestLocked(w, next, by);
  const { h, e, l } = w;
  await h.saveText(e, l, next, by);
  if (P.project(e.store).direct && !locked(w.book)) {
    const r = await matchOne(h, e, l, me(by));
    if (r) return `Done. ${basename(w.f)} and ${basename(w.book)} match.`;
  }
  return next === w.agreed ? 'That’s what the workbook says already, so nothing is waiting.' : `Written to ${basename(w.f)}. It’s waiting for a person to accept it, and ${basename(w.book)} changes then.`;
}

const alone = w => { if (w.stamp === 'edited') throw Error(`${basename(w.f)} was edited on its own, so it can’t be changed here yet. Hand that edit in with “submit”, or put the agreed text back with “restore”.`); };

export async function set(file, id, col, value, by) {
  const w = await linked(file); alone(w);
  const m = parse(w.text).model, c = m.columns.find(x => x === col) || m.columns.find(x => x.toLowerCase() === col.toLowerCase());
  if (!c) throw Error(hiddenCols(m.look).includes(col) ? `“${col}” is left out of the Markdown, so change it in Excel.` : `There’s no column called “${col}”. The columns are: ${m.columns.join(', ')}.`);
  if (c === m.key) throw Error('IDs can’t be changed here.');
  if (!m.rows.some(r => r[m.key] === id)) throw Error(`There’s no row called “${id}”.`);
  return suggest(w, setValue(w.text, id, c, value), by);
}

export async function add(file, values, by) {
  const w = await linked(file); alone(w);
  const m = parse(w.text).model, ids = m.rows.map(r => r[m.key]), z = /^(.*?)(\d+)$/.exec(ids.at(-1) || '') || [0, 'N-', '0'], top = Math.max(0, ...ids.map(i => +(/(\d+)$/.exec(i)?.[1] || 0)));
  const id = values[m.key] || z[1] + String(top + 1).padStart(z[2].length, '0'), row = Object.fromEntries(m.columns.map(c => [c, '']));
  for (const [k, v] of Object.entries(values)) { const c = m.columns.find(x => x.toLowerCase() === k.toLowerCase()); if (!c) throw Error(`There’s no column called “${k}”. The columns are: ${m.columns.join(', ')}.`); row[c] = v; }
  row[m.key] = id; m.rows.push(row); return `${id}: ${await suggest(w, update(w.text, m), by)}`;
}

export async function submit(file, by) { const w = await linked(file); if (w.lk) stop('refused', `${basename(w.f)} is locked, so it can’t be edited on its own. Use “set” or “add”.`); return suggest(w, w.text, by); }

export async function restore(file) {
  const w = await linked(file); if (w.lk && w.lk.suggested !== null) { await w.fs.writeText(w.f, { agreed: w.lk.agreed, suggested: null, excel: w.lk.excel, book: w.lk.book, key: w.fs.ring.keys.get(w.lk.kid) }); return `${basename(w.f)} has the agreed text again. The suggestion was taken out, and no copy of it was kept.`; }
  if (w.text === w.agreed && w.stamp === 'good') return 'It’s the agreed text already.';
  let kept = ''; if (w.text !== w.agreed) { kept = w.f.replace(/\.md$/i, `.edited ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.txt`); save(kept, w.raw); }
  await w.h.saveText(w.e, w.l, w.agreed); return `${basename(w.f)} has the agreed text again.${kept ? ` The edited text is in ${basename(kept)}.` : ''}`;
}

/* A copy that somebody sent isn't linked to anything, so all there is to show is its text. */
async function showCopy(f) { const t = await new LockFs(new DiskFs(dirname(f)), reader()).text(f); return `${basename(f)} is a copy that somebody sent. It doesn’t update.\n\n${undress(t.agreed).replace(/^---\n[\s\S]*?\n---\n+/, '').replace(/<!--[\s\S]*?-->\n*/g, '').trim()}`; }
const isCopy = f => { try { return peek(readFileSync(f, 'utf8'))?.state === 'copy'; } catch { return false; } };
export async function show(file, id) {
  if (isCopy(full(file))) return showCopy(full(file));
  const w = await linked(file), m = parse(w.text).model, k = m.look, one = (r, c) => `  ${c}: ${(r[c] || '').replace(/\n/g, '\n    ')}`;
  if (id) { const r = m.rows.find(x => x[m.key] === id); if (!r) throw Error(`There’s no row called “${id}”.`); return `${id}\n${m.columns.filter(c => c !== m.key && c in r).map(c => one(r, c)).join('\n')}`; }
  const t = m.columns.find(c => c !== m.key && /title|name|summary/i.test(c)) || m.columns.find(c => c !== m.key);
  const rule = c => { const x = k.checks[c] || {}; return [k.formulas[c] && 'worked out by a formula, so it can’t be set', k.lists[c] && `one of: ${k.lists[c].join(', ')}`, x.required && 'can’t be blank', x.whole && 'a whole number', x.number && 'a number', x.date && 'a date like 2026-12-31', x.from != null && `from ${x.from}`, x.to != null && `to ${x.to}`, x.max && `up to ${x.max} characters`].filter(Boolean).join(', '); };
  return `${basename(w.f)} is linked to “${w.l.sheet}” in ${basename(w.book)}. Rows are found by ${m.key}.${w.stamp === 'edited' ? '\nIt was edited on its own, so it no longer matches the workbook.' : w.text !== w.agreed ? '\nA change is waiting for a person to accept it.' : ''}${w.lk?.stale ? `\n${staleSays(w.f)} It says:\n${changeLines(w.agreed, undress(w.lk.suggested)).map(s => `  ${s}`).join('\n')}` : ''}${w.lk ? '\nIt’s locked, so keep what’s in it out of other files, commit messages and anything that leaves this computer.' : ''}\n\nColumns\n${m.columns.map(c => `  ${c}${rule(c) ? `: ${rule(c)}` : ''}`).join('\n')}${hiddenCols(k).length ? `\n  Only in Excel: ${hiddenCols(k).join(', ')}` : ''}\n\nRows\n${m.rows.map(r => `  ${r[m.key]}  ${plain(r[t] || '').split('\n')[0].slice(0, 70)}`).join('\n')}`;
}

export async function extract(file, { outDir = null } = {}) {
  const f = full(file); if (!existsSync(f)) throw Error(`${basename(file)} can’t be found.`);
  const bytes = new Uint8Array(readFileSync(f)); if (isLockedBook(bytes)) stop('locked', `${basename(f)} is locked, so nothing can be taken out of it here. Read its linked sheets with “show”, or open it in Excel.`);
  const info = await extractWorkbook(bytes, basename(f));
  if (outDir) {
    mkdirSync(outDir, { recursive: true });
    for (const l of info.links) save(join(outDir, basename(l.md)), l.stampedMarkdown || l.markdown);
  }
  return info;
}

export async function matchOne(h, e, l, session, say = console.log, { who = { sheet: { id: '', name: 'Someone, in Excel' }, text: session.author }, note } = {}) {
  const pass = async (text, opt = {}) => { const sheet = await h.readSheet(e, l), r = await P.sync(e.store, l, sheet, text, { session, strict: true, draws: [], from: 'file', note, ...opt }); return [sheet, r]; };
  let [sheet, r] = await pass(await h.readText(e, l), { who }); if (r.hold) { say(report(l.md, r)); return false; }
  for (const c of r.conflicts) say(`${c.id || c.col}: both sides changed “${c.col || 'this row'}”. Neither was used. Open the workbook to pick one.`);
  if (r.writes.length || r.add.length) { await h.apply(e, l, sheet, r); [, r] = await pass(r.text, { sheetAs: 'file' }); }
  await h.commit(e, { [l.id]: r.text }); if (r.text !== await h.readText(e, l, true) || await stampOf(dec.decode(await h.fs.read(h.mdPath(e, l)))) !== 'good') await h.saveText(e, l, r.text); return !r.conflicts.length;
}

const WAITS = { text: 'A change in the Markdown is waiting for a person', both: 'Both changed. The Markdown’s change is waiting for a person' };
/* Gives how many workbooks couldn't be checked. One that can't be read is never counted as matching. A plain workbook with no linked text is somebody's own business. */
async function each(dir, fn, say) { const h = at(dir); let bad = 0, named = null; const ours = async p => { if (/\.md\.xls[xm]$/i.test(p)) return true; if (!named) { named = new Set(); for (const t of h.all.filter(x => /\.md$/i.test(x))) { const b = await h.fs.base.read(t).then(x => x && bookOf(t, dec.decode(x))); if (b) named.add(b); } } return named.has(p); };
  for (const e of await h.scan()) { if (e.error) { if (isLockedBook(await h.fs.first(e.path))) continue; if (await ours(e.path)) bad++; say(`${slash(relative(dir, e.path))}: ${e.error}`); continue; } for (const l of [...e.links]) { l.stamp = l.text == null ? 'none' : await stampOf(dec.decode(await h.fs.read(l.path))); await fn(h, e, l); } } return bad; }
/* Locked pairs are checked from the outside, so nobody is asked for a password. */
async function eachLocked(dir, say, good) { let bad = 0; for (const x of await locks(new DiskFs(dir))) { const at = p => slash(relative(dir, p)); if (x.why) { bad++; say(`! ${at(x.book)} [locked]  ${x.text ? `${at(x.text)}  ` : ''}${lockSays(x)}`); } else if (x.text && good) say(`✓ ${at(x.book)} [locked]  ${at(x.text)}  Locked, and saved together`); } return bad; }
const MARK = { match: '✓', text: '→', sheet: '←', both: '↔', held: '✋', conflict: '!', missing: '?', check: '!', new: '+' };

export async function status(dir, say = console.log) { let need = 0; const unread = await each(dir, (h, e, l) => { const s = l.state, lone = l.stamp === 'edited'; if (s.state !== 'match' || lone) need++; say(`${lone ? '!' : MARK[s.state]} ${slash(relative(dir, e.path))} [${l.sheet}]  ${slash(relative(dir, l.path))}  ${lone ? 'Edited on its own. ' : ''}${WAITS[s.state] || s.label}${s.problems?.length ? `: ${s.problems.map(p => `line ${p.line}, ${p.message}`).join(' ')}` : ''}`); }, say); return need + unread + await eachLocked(dir, say, true); }
export async function checkAll(dir, say = console.log) { let bad = 0; const unread = await each(dir, (h, e, l) => { if (l.stamp === 'edited') { bad++; say(`${slash(relative(dir, l.path))} was edited on its own. ${basename(e.path)} hasn’t changed.`); } if (l.state.state === 'held' || l.state.state === 'missing') { bad++; say(`${slash(relative(dir, l.path))}: ${l.state.label}`); } }, say); return bad + unread + await eachLocked(dir, say, false); }
/* ask: whether a person may be asked for the password of a locked workbook that has changed */
export async function sync(dir, say = console.log, { ask = false } = {}) {
  let n = 0; await each(dir, async (h, e, l) => { const s = l.state.state, direct = P.project(e.store).direct && l.stamp !== 'edited'; if (!(s === 'sheet' || direct && (s === 'text' || s === 'both'))) return; if (locked(e.path)) return say(`${basename(e.path)} is open in Excel, so it wasn’t touched.`); try { if (await matchOne(h, e, l, me(), say)) n++; } catch (x) { say(`${basename(e.path)}: ${x.message}`); } }, say);
  const moved = [...new Set((await locks(new DiskFs(dir))).filter(x => x.why === 'lock-moved').map(x => x.book))]; if (ask) for (const b of moved) try { n += await syncLocked(b, say); } catch (x) { say(x.message); } return n;
}
/* After an edit in Excel. Its changes go into the texts, and each text is marked as belonging to this version of the workbook. */
export async function syncLocked(book, say = console.log, ring = asker({ title: `Update the text from ${basename(book)}?`, words: 'The workbook has changed since its text files were last matched with it. This puts the workbook’s changes in the text. Suggestions keep waiting.', button: 'Update' })) {
  const h = at(dirname(book), ring); h.all = await h.fs.list(); if (locked(book)) { say(`${basename(book)} is open in Excel, so it wasn’t touched.`); return 0; } const e = await h.open(slash(book)); let n = 0;
  for (const l of [...e.links]) { const s = l.state.state; if (s === 'sheet') { if (await matchOne(h, e, l, me(), say)) n++; } else if (s === 'both' || s === 'conflict') say(`${basename(l.path)} and ${basename(book)} both changed. A person decides, with: npx sheetmd accept ${quote(basename(l.path))}`); else if (s !== 'match' && s !== 'text') say(`${basename(l.path)}: ${l.state.label}`); }
  await h.refresh(e); return n || 1;
}
export async function linkSheet(file, name) {
  const p = full(file), h = at(dirname(p), asker({ title: `Link another sheet of ${basename(p)}?`, words: `“${name}” gets a text file of its own, locked with the same reading password as the others.`, button: 'Link' })); h.all = await h.fs.list(); if (locked(p)) throw Error(`${basename(p)} is open in Excel. Close it first.`); let e = await h.open(p); const s = await e.book.sheet(name); if (!s.key) throw Error('This sheet needs a column of unique IDs. Add one, then link it.'); const md = `${name.replace(/[\\/:*?"<>|]/g, '-')}.md`; if (h.all.includes(slash(join(dirname(p), md)))) throw Error(`${md} already exists.`);
  const r = P.link(e.store, s, { excel: basename(p), md }); await h.saveText(e, r.link, r.text); await h.commit(e); e = await h.rename(e, mdName(p)); return `${name} is linked. The files are ${basename(e.path)} and ${md}, in the same folder.`;
}
export function guard(dir) {
  const scriptPath = new URL('../skills/guard.ps1', import.meta.url);
  const f = p => join(dir, p), old = Object.fromEntries(PATHS.map(p => [p, existsSync(f(p)) ? readFileSync(f(p), 'utf8') : '']));
  const files = guardFiles({ old, script: readFileSync(scriptPath, 'utf8') });
  for (const [p, t] of Object.entries(files)) save(f(p), t);
  return Object.keys(files);
}

async function main(rawArgs) {
  const args = [...rawArgs];
  const takeFlag = flag => { const i = args.indexOf(flag); return i >= 0 ? args.splice(i, 2)[1] : null; };
  const hasFlag = flag => { const i = args.indexOf(flag); if (i >= 0) { args.splice(i, 1); return true; } return false; };
  if (['git', 'accept', 'allow', 'merge'].includes(args[0])) return (await import('./git.mjs')).run(args);
  if (args[0] === 'open') return (await import('./open.mjs')).run(args);
  if (['lock', 'unlock', 'send'].includes(args[0])) return (await import('./locking.mjs')).run(args);
  const by = takeFlag('--by') || process.env.SHEETMD_AUTHOR || 'An agent', outDir = takeFlag('--out'), asJson = hasFlag('--json'), live = hasFlag('--sync');
  const [cmd, a, b, c, d] = args, dir = resolve(a || '.');
  const stdin = async () => { let s = ''; process.stdin.setEncoding('utf8'); for await (const x of process.stdin) s += x; return s.replace(/\r\n/g, '\n').replace(/\n$/, ''); };
  const need = (...x) => { if (x.some(v => v === undefined)) throw Error(`Missing arguments.\n\n${HELP}`); };

  if (cmd === 'mcp') { const { startServer } = await import('../mcp/server.mjs'); return startServer(args.slice(1)); }
  if (cmd === 'show') { need(a); console.log(await show(a, b)); const n = C.read(a).length; if (n) console.log(`\n${n} comment${n > 1 ? 's' : ''} from a person in this folder. Read with: sheetmd comments ${a}`); }
  else if (cmd === 'review') console.log(args.includes('--wait') ? await C.finished(args[1] === '--wait' ? args[2] : a) : C.review(a) || 'No review has been finished yet.');
  else if (cmd === 'comments') console.log(C.list(a, { all: args.includes('--all') }));
  else if (cmd === 'set') { need(a, b, c, d); console.log(await set(a, b, c, d === '-' ? await stdin() : d, by)); }
  else if (cmd === 'add') { need(a, b); console.log(await add(a, Object.fromEntries(args.slice(2).map(x => { const n = x.indexOf('='); if (n < 1) throw Error(`Write each value as Column=value, not “${x}”.`); return [x.slice(0, n), x.slice(n + 1)]; })), by)); }
  else if (cmd === 'submit') { need(a); console.log(await submit(a, by)); }
  else if (cmd === 'restore') { need(a); console.log(await restore(a)); }
  else if (cmd === 'extract') {
    need(a); const info = await extract(a, { outDir });
    if (asJson) console.log(JSON.stringify(info, null, 2));
    else {
      console.log(`${info.filename} (${info.isSheetMD ? 'SheetMD workbook' : 'Plain Excel workbook — generated preview'})`);
      console.log(`History entries: ${info.history.length} · Integrity: ${info.integrity.ok ? '✓ verified' : `! ${info.integrity.problems.length} issue(s)`}`);
      for (const l of info.links) console.log(`  - ${l.sheet} → ${l.md} (${l.rows.length} rows)${outDir ? ` [saved to ${outDir}]` : ''}`);
      if (!outDir && info.links.length === 1) console.log('\n' + info.links[0].markdown);
    }
  }
  else if (cmd === 'status') process.exitCode = await status(dir) ? 1 : 0;
  else if (cmd === 'check') process.exitCode = await checkAll(dir) ? 1 : 0;
  else if (cmd === 'sync') { const n = await sync(dir, console.log, { ask: true }); console.log(n ? `${s_(n, 'file')} matched.` : 'Nothing to match from Excel.'); process.exitCode = await status(dir) ? 1 : 0; }
  else if (cmd === 'link') { need(a, b); console.log(await linkSheet(a, b)); }
  else if (cmd === 'backup' || cmd === 'pack' || cmd === 'unpack') { need(a); const p = full(a), h = at(dirname(p)); if (isLockedBook(await h.fs.first(p))) { if (cmd !== 'backup') stop('refused', 'A locked workbook keeps everything inside it, so this can’t be used.'); return console.log(await backupLocked(h.fs.base, p) ? 'Backed up. The copy is locked too.' : 'The newest backup already matches this workbook.'); } h.all = await h.fs.list(); const e = await h.open(p); if (cmd === 'backup') console.log(await h.backup(e) ? 'Backed up.' : 'The newest backup already matches this workbook.'); else { if (!P.project(e.store).links.length) throw Error('This workbook has no linked sheets.'); await h.keepIn(e, cmd === 'unpack' ? 'folder' : 'workbook'); console.log(cmd === 'unpack' ? 'Project metadata unpacked to .req/ beside the workbook.' : 'Project metadata packed back inside the workbook.'); } }
  else if (cmd === 'guard') console.log(`Added or updated:\n${guard(dir).map(p => `  ${p}`).join('\n')}`);
  else if (cmd === 'watch') { let t, busy = false, again = false; const run = async () => { if (busy) { again = true; return; } busy = true; console.log(`\n${new Date().toLocaleTimeString()}`); try { if (live) await sync(dir); await status(dir); } catch (e) { console.log(e.message); } busy = false; if (again) { again = false; run(); } }; await run(); fsWatch(dir, { recursive: true }, (_, f) => { if (!f || /(^|[\\/])(\.git|\.req|\.claude|Backups|node_modules)([\\/]|$)|~\$|\.tmp$/.test(f) || !/\.(md|xls[xm])$/i.test(f)) return; clearTimeout(t); t = setTimeout(run, 400); }); }
  else { console.log(HELP); if (cmd && !/^(-h|--help|help)$/.test(cmd)) process.exitCode = 1; }
}

const isMain = () => { try { return process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (isMain()) {
  main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
}
