#!/usr/bin/env node
/* SheetMD CLI — Works on linked .md.xlsx workbooks and .md files without Excel open (Apache-2.0). */
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync, readdirSync, watch as fsWatch, statSync, rmSync, realpathSync } from 'node:fs';
import { join, dirname, basename, resolve, relative } from 'node:path';
import { hostname, userInfo } from 'node:os';
import { fileURLToPath } from 'node:url';
import { FileHost } from '../core/files.mjs';
import { newSession } from '../core/history.mjs';
import { check, report } from '../core/gate.mjs';
import { parse, update, setValue } from '../core/table.mjs';
import { hiddenCols } from '../core/items.mjs';
import { stampOf, undress, mdName } from '../core/vault.mjs';
import { plain } from '../core/rich.mjs';
import { extractWorkbook } from '../core/extract.mjs';
import { guardFiles, PATHS } from '../skills/guard.mjs';
import * as P from '../core/project.mjs';

const HELP = `SheetMD CLI v0.4 (https://sheetmd.org) — An initiative of Ergoswift

Proposing changes (validated by the Atomic Gate, stamped, and queued for review):
  show     Risks.md [R-03]                       rows, columns, and validation rules
  set      Risks.md R-03 Status "Late"           propose a cell edit (use - to read from stdin)
  add      Risks.md Title="Slow start" Owner=Ana propose a new row
  submit   Risks.md                              validate & stamp an edit made directly
  restore  Risks.md                              restore agreed Markdown (keeps edited copy beside it)
    --by "name"                                  author/agent attribution on the stamp

Inspecting & extracting .md.xlsx workbooks:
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

Using Git (stops a commit or push when linked files don’t match):
  git on [--here]                                check every repository on this computer, or only this one
  git off                                        stop checking
  git protect                                    check every pull request on GitHub, for the whole team
  git check [commit] [--since <commit>]          check a commit by hand or on a build server (exits 1 if files differ)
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
  async write(p, b) { save(p, b); }
  async stamp(p) { try { const s = statSync(p); return `${s.mtimeMs}/${s.size}`; } catch { return null; } }
  async remove(p) { rmSync(p); }
  async names(d) { try { return readdirSync(d, { withFileTypes: true }).filter(e => e.isFile()).map(e => d + e.name); } catch { return []; } }
}

const me = by => newSession({ author: { id: by ? '' : 'local', name: by || process.env.SHEETMD_AUTHOR || userInfo().username }, machine: { id: 'local', name: hostname() } });
export const at = dir => new FileHost(new DiskFs(dir), { real: true });
const locked = p => existsSync(join(dirname(p), '~$' + basename(p)));

export async function linked(file) {
  const f = full(file); if (!existsSync(f)) throw Error(`${basename(file)} can’t be found.`);
  const raw = readFileSync(f, 'utf8'), x = P.head(raw).excel;
  if (!x) throw Error(`${basename(f)} isn’t linked to a workbook, so it can be edited in the usual way.`);
  const book = full(resolve(dirname(f), x));
  if (!existsSync(book)) throw Error(`${basename(f)} is linked to ${x}, which can’t be found.`);
  const h = at(dirname(book)); h.all = await h.fs.list(); const e = await h.open(book);
  const l = e.links.find(k => full(h.mdPath(e, k)).toLowerCase() === f.toLowerCase());
  if (!l) throw Error(`${basename(book)} doesn’t list ${basename(f)} as linked.`);
  return { h, e, l, f, raw, text: undress(raw), agreed: P.accepted(e.store, l).text, stamp: await stampOf(raw), book };
}

async function suggest(w, next, by) {
  const c = check(w.agreed, next);
  if (!c.ok) throw Error(`Not changed.\n${report(basename(w.f), c)}`);
  if (next === w.text && w.stamp === 'good') return 'That’s what it says already.';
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

export async function submit(file, by) { const w = await linked(file); return suggest(w, w.text, by); }

export async function restore(file) {
  const w = await linked(file); if (w.text === w.agreed && w.stamp === 'good') return 'It’s the agreed text already.';
  let kept = ''; if (w.text !== w.agreed) { kept = w.f.replace(/\.md$/i, `.edited ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.txt`); save(kept, w.raw); }
  await w.h.saveText(w.e, w.l, w.agreed); return `${basename(w.f)} has the agreed text again.${kept ? ` The edited text is in ${basename(kept)}.` : ''}`;
}

export async function show(file, id) {
  const w = await linked(file), m = parse(w.text).model, k = m.look, one = (r, c) => `  ${c}: ${(r[c] || '').replace(/\n/g, '\n    ')}`;
  if (id) { const r = m.rows.find(x => x[m.key] === id); if (!r) throw Error(`There’s no row called “${id}”.`); return `${id}\n${m.columns.filter(c => c !== m.key && c in r).map(c => one(r, c)).join('\n')}`; }
  const t = m.columns.find(c => c !== m.key && /title|name|summary/i.test(c)) || m.columns.find(c => c !== m.key);
  const rule = c => { const x = k.checks[c] || {}; return [k.formulas[c] && 'worked out by a formula, so it can’t be set', k.lists[c] && `one of: ${k.lists[c].join(', ')}`, x.required && 'can’t be blank', x.whole && 'a whole number', x.number && 'a number', x.date && 'a date like 2026-12-31', x.from != null && `from ${x.from}`, x.to != null && `to ${x.to}`, x.max && `up to ${x.max} characters`].filter(Boolean).join(', '); };
  return `${basename(w.f)} is linked to “${w.l.sheet}” in ${basename(w.book)}. Rows are found by ${m.key}.${w.stamp === 'edited' ? '\nIt was edited on its own, so it no longer matches the workbook.' : w.text !== w.agreed ? '\nA change is waiting for a person to accept it.' : ''}\n\nColumns\n${m.columns.map(c => `  ${c}${rule(c) ? `: ${rule(c)}` : ''}`).join('\n')}${hiddenCols(k).length ? `\n  Only in Excel: ${hiddenCols(k).join(', ')}` : ''}\n\nRows\n${m.rows.map(r => `  ${r[m.key]}  ${plain(r[t] || '').split('\n')[0].slice(0, 70)}`).join('\n')}`;
}

export async function extract(file, { outDir = null } = {}) {
  const f = full(file); if (!existsSync(f)) throw Error(`${basename(file)} can’t be found.`);
  const info = await extractWorkbook(new Uint8Array(readFileSync(f)), basename(f));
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
  await h.commit(e); if (r.text !== await h.readText(e, l, true) || await stampOf(dec.decode(await h.fs.read(h.mdPath(e, l)))) !== 'good') await h.saveText(e, l, r.text); return !r.conflicts.length;
}

const WAITS = { text: 'A change in the Markdown is waiting for a person', both: 'Both changed. The Markdown’s change is waiting for a person' };
async function each(dir, fn, say) { const h = at(dir); for (const e of await h.scan()) { if (e.error) { say(`${slash(relative(dir, e.path))}: ${e.error}`); continue; } for (const l of [...e.links]) { l.stamp = l.text == null ? 'none' : await stampOf(dec.decode(await h.fs.read(l.path))); await fn(h, e, l); } } }
const MARK = { match: '✓', text: '→', sheet: '←', both: '↔', held: '✋', conflict: '!', missing: '?', check: '!', new: '+' };

export async function status(dir, say = console.log) { let need = 0; await each(dir, (h, e, l) => { const s = l.state, lone = l.stamp === 'edited'; if (s.state !== 'match' || lone) need++; say(`${lone ? '!' : MARK[s.state]} ${slash(relative(dir, e.path))} [${l.sheet}]  ${slash(relative(dir, l.path))}  ${lone ? 'Edited on its own. ' : ''}${WAITS[s.state] || s.label}${s.problems?.length ? `: ${s.problems.map(p => `line ${p.line}, ${p.message}`).join(' ')}` : ''}`); }, say); return need; }
export async function checkAll(dir, say = console.log) { let bad = 0; await each(dir, (h, e, l) => { if (l.stamp === 'edited') { bad++; say(`${slash(relative(dir, l.path))} was edited on its own. ${basename(e.path)} hasn’t changed.`); } if (l.state.state === 'held' || l.state.state === 'missing') { bad++; say(`${slash(relative(dir, l.path))}: ${l.state.label}`); } }, say); return bad; }
export async function sync(dir, say = console.log) {
  let n = 0; await each(dir, async (h, e, l) => { const s = l.state.state, direct = P.project(e.store).direct && l.stamp !== 'edited'; if (!(s === 'sheet' || direct && (s === 'text' || s === 'both'))) return; if (locked(e.path)) return say(`${basename(e.path)} is open in Excel, so it wasn’t touched.`); try { if (await matchOne(h, e, l, me(), say)) n++; } catch (x) { say(`${basename(e.path)}: ${x.message}`); } }, say); return n;
}
export async function linkSheet(file, name) {
  const p = full(file), h = at(dirname(p)); h.all = await h.fs.list(); if (locked(p)) throw Error(`${basename(p)} is open in Excel. Close it first.`); let e = await h.open(p); const s = await e.book.sheet(name); if (!s.key) throw Error('This sheet needs a column of unique IDs. Add one, then link it.'); const md = `${name.replace(/[\\/:*?"<>|]/g, '-')}.md`; if (h.all.includes(slash(join(dirname(p), md)))) throw Error(`${md} already exists.`);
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
  const by = takeFlag('--by') || process.env.SHEETMD_AUTHOR || 'An agent', outDir = takeFlag('--out'), asJson = hasFlag('--json'), live = hasFlag('--sync');
  const [cmd, a, b, c, d] = args, dir = resolve(a || '.');
  const stdin = async () => { let s = ''; process.stdin.setEncoding('utf8'); for await (const x of process.stdin) s += x; return s.replace(/\r\n/g, '\n').replace(/\n$/, ''); };
  const need = (...x) => { if (x.some(v => v === undefined)) throw Error(`Missing arguments.\n\n${HELP}`); };

  if (cmd === 'mcp') { const { startServer } = await import('../mcp/server.mjs'); return startServer(); }
  if (cmd === 'show') { need(a); console.log(await show(a, b)); }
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
  else if (cmd === 'sync') { const n = await sync(dir); console.log(n ? `${s_(n, 'file')} matched.` : 'Nothing to match from Excel.'); process.exitCode = await status(dir) ? 1 : 0; }
  else if (cmd === 'link') { need(a, b); console.log(await linkSheet(a, b)); }
  else if (cmd === 'backup' || cmd === 'pack' || cmd === 'unpack') { need(a); const p = full(a), h = at(dirname(p)); h.all = await h.fs.list(); const e = await h.open(p); if (cmd === 'backup') console.log(await h.backup(e) ? 'Backed up.' : 'The newest backup already matches this workbook.'); else { if (!P.project(e.store).links.length) throw Error('This workbook has no linked sheets.'); await h.keepIn(e, cmd === 'unpack' ? 'folder' : 'workbook'); console.log(cmd === 'unpack' ? 'Project metadata unpacked to .req/ beside the workbook.' : 'Project metadata packed back inside the workbook.'); } }
  else if (cmd === 'guard') console.log(`Added or updated:\n${guard(dir).map(p => `  ${p}`).join('\n')}`);
  else if (cmd === 'watch') { let t, busy = false, again = false; const run = async () => { if (busy) { again = true; return; } busy = true; console.log(`\n${new Date().toLocaleTimeString()}`); try { if (live) await sync(dir); await status(dir); } catch (e) { console.log(e.message); } busy = false; if (again) { again = false; run(); } }; await run(); fsWatch(dir, { recursive: true }, (_, f) => { if (!f || /(^|[\\/])(\.git|\.req|\.claude|Backups|node_modules)([\\/]|$)|~\$|\.tmp$/.test(f) || !/\.(md|xls[xm])$/i.test(f)) return; clearTimeout(t); t = setTimeout(run, 400); }); }
  else { console.log(HELP); if (cmd && !/^(-h|--help|help)$/.test(cmd)) process.exitCode = 1; }
}

const isMain = () => { try { return process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (isMain()) {
  main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
}
