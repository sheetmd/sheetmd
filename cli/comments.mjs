/* What a person said about a workbook, from the private link: "why wasn't this changed?"
   Their comments are inside the workbook (see core/notes.mjs). A comment decides nothing; it's there to be read and acted on. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, basename, join } from 'node:path';
import { said } from '../core/handback.mjs';
import { notesIn } from '../core/notes.mjs';
import { stem } from '../core/vault.mjs';
import { isLockedBook } from '../core/lock.mjs';

const isBook = n => /\.xls[xm]$/i.test(n) && !/^(~\$|\.)/.test(n), seen = new Map();
/* The notes in each workbook. target: a folder, a workbook or a linked text file. One that hasn't changed isn't opened again. */
async function notes(target) {
  const p = resolve(target); let folder = false; try { folder = statSync(p).isDirectory(); } catch { /* named by a file that has gone */ }
  const dir = folder ? p : dirname(p), want = !folder && isBook(basename(p)) ? basename(p) : null, out = []; let names = []; try { names = readdirSync(dir).filter(n => isBook(n) && (!want || n === want)); } catch { /* no such folder */ }
  for (const n of names) try {
    const f = join(dir, n), s = statSync(f), at = `${s.mtimeMs}/${s.size}`; let x = seen.get(f); if (x?.at !== at) { const b = new Uint8Array(readFileSync(f)); x = { at, notes: isLockedBook(b) ? {} : await notesIn(b) }; seen.set(f, x); } out.push([stem(n), x.notes]);
  } catch { /* not readable just now: one workbook doesn't spoil the rest */ } return out;
}
export async function read(target = '.', { all = false } = {}) {
  const out = []; for (const [workbook, n] of await notes(target)) try { for (const c of JSON.parse(n['comments.json'] || '{}').comments || []) if (all || !c.done) out.push({ workbook, ...c }); } catch { /* damaged */ } return out;
}
/* The last review finished at the private link, for whoever suggested the changes. since: only one finished after this. */
export async function review(target = '.', since = '') {
  let best = null; for (const [book, n] of await notes(target)) try { const f = JSON.parse(n['review.json'] || '{}').finished; if (f && f.at > since && (!best || f.at > best.f.at)) best = { f, book }; } catch { /* a damaged record is no review */ } return best && said(best.book, best.f);
}
/* Waits for the person to press Finish review. */
export async function finished(target) { const since = new Date().toISOString(); for (;;) { const out = await review(target, since); if (out) return out; await new Promise(r => setTimeout(r, 1000)); } }
export async function list(target, opts) {
  const found = await read(target, opts); if (!found.length) return 'No comments.';
  return found.map(c => `${[c.workbook, c.sheet, c.row, c.col, !c.row && c.cell, !c.row && !c.cell && c.line && `“${c.line}”`].filter(Boolean).join(' · ')}${c.done ? ' (resolved)' : ''}\n  ${c.by}: ${c.text.replace(/\n/g, '\n  ')}${c.about ? `\n  About the change ${JSON.stringify(c.about.from)} → ${JSON.stringify(c.about.to)}` : ''}`).join('\n\n');
}
