/* What's kept outside the workbook, so losing the workbook doesn't lose its past. Pure functions. See docs/STORAGE.md.

   Plan.md.xlsx            the workbook. Its own agreed copy of the Markdown is inside it
   Risks.md                the Markdown, beside it, stamped so an edit made to it alone shows
   Plan.history.jsonl.gz   every change, one per line. Any gzip program opens it
   Plan.backups.zip        every backup in one file. A part that didn't change is stored once, however many backups hold it
   Plan.recovered.zip      the same, for work that was never saved */
import { Zip } from './zip.mjs';
import { sha } from './history.mjs';

export const DAYS = 30, DAY = 86400000;
export const stem = p => p.replace(/^.*\//, '').replace(/(\.md)?\.xls[xm]$/i, ''), folder = p => p.replace(/[^/]*$/, '');
export const mdName = p => /\.md\.xls[xm]$/i.test(p) ? p : p.replace(/\.(xls[xm])$/i, '.md.$1');       // Plan.xlsx → Plan.md.xlsx
export const beside = (p, what) => `${folder(p)}${stem(p)}.${what}`;
export const OURS = /\.(history\.jsonl\.gz|(backups|recovered)\.zip)$/i;

/* ---------- Backups in one file ---------- */
const hex = b => [...new Uint8Array(b)].slice(0, 16).map(x => x.toString(16).padStart(2, '0')).join('');
const V = /^versions\/(.+)\.json$/;
export class Vault {
  static async open(bytes) { const v = new Vault(); v.zip = bytes?.length ? Zip.read(bytes) : new Zip(); v.items = []; for (const n of v.zip.names()) if (V.test(n)) try { v.items.push({ ...JSON.parse(await v.zip.text(n)), id: V.exec(n)[1] }); } catch { /* one damaged entry doesn't spoil the rest */ } v.items.sort((a, b) => a.at < b.at ? 1 : -1); return v; }
  /* Newest first. */
  list() { return this.items.map(({ parts, ...x }) => x); }
  /* Returns the entry, or null if this is exactly what the newest one already holds. */
  async add(bytes, { at = Date.now(), why = '', by = '' } = {}) {
    const z = Zip.read(bytes), parts = []; for (const [name, f] of z.files) { const k = hex(await crypto.subtle.digest('SHA-256', f.raw)) + (f.method ? 'd' : 's'); parts.push([name, k, f.crc, f.size]); }
    if (JSON.stringify(this.items[0]?.parts) === JSON.stringify(parts)) return null; for (const [name, k] of parts) if (!this.zip.has(`parts/${k}`)) this.zip.files.set(`parts/${k}`, { ...z.files.get(name) });
    let id = new Date(at).toISOString().replace(/[:.]/g, '-'), n = 2; const first = id; while (this.items.some(x => x.id === id)) id = `${first}-${n++}`; const x = { id, at: new Date(at).toISOString(), why, by, size: bytes.length, parts }; this.zip.set(`versions/${id}.json`, JSON.stringify(x)); this.items.unshift(x); return x;
  }
  /* The workbook as it was. Every part is checked as it comes out. */
  async get(id) { const x = this.items.find(i => i.id === id); if (!x) throw Error('That copy isn’t there any more.'); const z = new Zip(); for (const [name, k, crc, size] of x.parts) { const f = this.zip.files.get(`parts/${k}`); if (!f) throw Error('Part of that copy is missing.'); z.files.set(name, { method: k.endsWith('d') ? 8 : 0, crc, size, raw: f.raw }); await z.bytes(name); } return z.write(); }
  /* Lets go of copies past their time. The newest always stays, whatever its age. */
  clean({ now = Date.now(), days = DAYS, most = Infinity } = {}) { const keep = this.items.filter((x, i) => i === 0 || i < most && now - Date.parse(x.at) < days * DAY), gone = this.items.length - keep.length; if (!gone) return 0; this.drop(this.items.filter(x => !keep.includes(x)).map(x => x.id)); return gone; }
  drop(ids) { this.items = this.items.filter(x => !ids.includes(x.id)); for (const i of ids) this.zip.delete(`versions/${i}.json`); const used = new Set(this.items.flatMap(x => x.parts.map(p => `parts/${p[1]}`))); for (const n of this.zip.names()) if (n.startsWith('parts/') && !used.has(n)) this.zip.delete(n); }
  write() { return this.zip.write(); }
}

/* ---------- History outside the workbook ---------- */
const pipe = async (b, s) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(s)).arrayBuffer());
export const gz = t => pipe(new TextEncoder().encode(t), new CompressionStream('gzip')), ungz = async b => b?.length ? new TextDecoder().decode(await pipe(b, new DecompressionStream('gzip'))) : '';
const idOf = l => { try { return JSON.parse(l).id; } catch { return l; } };
/* Joins what's in the workbook to what's already outside. Nothing outside is ever dropped, so a line removed from the workbook is still here. */
export async function joinHistory(bytes, store) {
  let old = []; try { old = (await ungz(bytes)).split('\n').filter(Boolean); } catch { throw Error('The history file beside the workbook can’t be read, so it was left alone.'); }
  const have = new Set(old.map(idOf)), more = store.list('history/').flatMap(p => store.read(p).split('\n').filter(Boolean)).filter(l => !have.has(idOf(l))); if (!more.length) return null; return gz([...old, ...more].sort((a, b) => idOf(a) < idOf(b) ? -1 : 1).join('\n') + '\n');
}
/* Changes the outside file remembers and the workbook doesn't. */
export async function lostFrom(bytes, store) { const have = new Set(store.list('history/').flatMap(p => store.read(p).split('\n').filter(Boolean)).map(idOf)); return (await ungz(bytes)).split('\n').filter(Boolean).filter(l => !have.has(idOf(l))).map(l => { try { return JSON.parse(l); } catch { return { id: 'unreadable' }; } }); }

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
