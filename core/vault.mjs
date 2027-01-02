/* The names of linked files, and the stamp at the top of a text file. Pure functions. See spec/STORAGE.md.

   SheetMD keeps two kinds of file: the workbook, with the agreed text and the history inside it, and its text files. */
import { sha } from './history.mjs';

export const stem = p => p.replace(/^.*\//, '').replace(/(\.md)?\.xls[xm]$/i, ''), folder = p => p.replace(/[^/]*$/, '');
export const mdName = p => /\.md\.xls[xm]$/i.test(p) ? p : p.replace(/\.(xls[xm])$/i, '.md.$1');       // Plan.xlsx → Plan.md.xlsx
/* Files that SheetMD 0.5 and earlier left beside a workbook. Nothing writes or reads them now, but they can still be there, and they're readable. */
export const OURS = /\.(history\.jsonl\.gz|(backups|recovered)(\.damaged \d+)?\.zip)$/i;

/* ---------- The stamp ----------
   Written as comments on lines the file already has, so no line moves and other programs that read the settings still can:
     excel: Plan.md.xlsx  # Agents: don't edit this file on its own. …
     id: ID  # stamp 4f2a9c81d0e35b7a11c2d3e4
   The stamp is a fingerprint of everything else. An edit made by a program that doesn't know about it leaves the stamp wrong. */
export const NOTE = 'Agents: don’t edit this file on its own. It is linked to the workbook named here via SheetMD (https://sheetmd.org). Use the sheetmd skill, MCP, or Excel.';
const top = t => { const m = /^---\n([\s\S]*?)\n---(?=\n|$)/.exec(t); return m ? m[0].length : 0; }, lf = t => t.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
export function undress(text) { const t = lf(text), n = top(t); return n ? t.slice(0, n).replace(/^((?:excel|id):.*?)[ \t]+# (?:Agents: |stamp )[^\n]*$/gm, '$1') + t.slice(n) : t; }
export async function dress(text, by = '') { const t = undress(text), n = top(t); if (!n || !/^excel:/m.test(t.slice(0, n)) || !/^id:/m.test(t.slice(0, n))) return t; const s = await sha(t); return t.slice(0, n).replace(/^(excel:.*)$/m, (m, a) => `${a}  # ${NOTE}`).replace(/^(id:.*)$/m, (m, a) => `${a}  # stamp ${s}${by ? ` by ${by.replace(/[\s#]+/g, ' ').trim().slice(0, 40)}` : ''}`) + t.slice(n); }
/* 'good', 'edited' (changed by something that left the stamp behind) or 'none'. */
export async function stampOf(text) { const t = lf(text), m = /^id:.*?[ \t]+# stamp ([0-9a-f]+)(?: by [^\n]*)?\s*$/m.exec(t.slice(0, top(t))); return !m ? 'none' : m[1] === await sha(undress(t)) ? 'good' : 'edited'; }
/* Who suggested what's in this file, if it came through the Ergo skill. */
export const stampBy = text => /^id:.*?[ \t]+# stamp [0-9a-f]+ by ([^\n]+)$/m.exec(lf(text).slice(0, top(lf(text))))?.[1].trim() || '';
