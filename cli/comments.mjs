/* What a person said about a workbook, from the private link: "why wasn't this changed?"
   They're in Budget.comments.json beside the workbook. A comment decides nothing; it's there to be read and acted on. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, basename, join } from 'node:path';
import { said } from '../core/handback.mjs';

/* target: a folder, a workbook or a linked text file. */
export function read(target = '.', { all = false } = {}) {
  const p = resolve(target); let folder = false; try { folder = statSync(p).isDirectory(); } catch { /* named by a file that has gone */ }
  const dir = folder ? p : dirname(p), want = !folder && /\.xls[xm]$/i.test(p) ? `${basename(p).replace(/(\.md)?\.xls[xm]$/i, '')}.comments.json` : null, out = [];
  let names = []; try { names = readdirSync(dir).filter(n => n.endsWith('.comments.json') && (!want || n === want)); } catch { /* no such folder */ }
  for (const n of names) try { for (const c of JSON.parse(readFileSync(join(dir, n), 'utf8')).comments || []) if (all || !c.done) out.push({ workbook: n.replace(/\.comments\.json$/, ''), ...c }); } catch { /* one damaged file doesn't spoil the rest */ }
  return out;
}
/* The last review finished at the private link, for whoever suggested the changes. since: only one finished after this. */
export function review(target = '.', since = '') {
  const p = resolve(target); let folder = false; try { folder = statSync(p).isDirectory(); } catch { /* named by a file that has gone */ }
  const dir = folder ? p : dirname(p), want = !folder && /\.xls[xm]$/i.test(p) ? `${basename(p).replace(/(\.md)?\.xls[xm]$/i, '')}.review.json` : null; let best = null;
  let names = []; try { names = readdirSync(dir).filter(n => n.endsWith('.review.json') && (!want || n === want)); } catch { /* no such folder */ }
  for (const n of names) try { const f = JSON.parse(readFileSync(join(dir, n), 'utf8')).finished; if (f && f.at > since && (!best || f.at > best.f.at)) best = { f, book: n.replace(/\.review\.json$/, '') }; } catch { /* a damaged record is no review */ }
  return best && said(best.book, best.f);
}
/* Waits for the person to press Finish review. */
export async function finished(target) { const since = new Date().toISOString(); for (;;) { const out = review(target, since); if (out) return out; await new Promise(r => setTimeout(r, 1000)); } }
export function list(target, opts) {
  const found = read(target, opts); if (!found.length) return 'No comments.';
  return found.map(c => `${[c.workbook, c.sheet, c.row, c.col, !c.row && c.cell, !c.row && !c.cell && c.line && `“${c.line}”`].filter(Boolean).join(' · ')}${c.done ? ' (resolved)' : ''}\n  ${c.by}: ${c.text.replace(/\n/g, '\n  ')}${c.about ? `\n  About the change ${JSON.stringify(c.about.from)} → ${JSON.stringify(c.about.to)}` : ''}`).join('\n\n');
}
