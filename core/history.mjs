/* Every accepted change, kept as a transaction. No Git needed.
   Each working session writes only to its own file, so two people's sessions never edit the same one.
   Each transaction carries a fingerprint of the one before it, so a missing or altered one shows up. See docs/STORAGE.md.

   transaction = { id, at, session, author: { id, name }, from, link, changes, note, prev, hash }
                 Entries from before 0.4 also name the computer. They still verify, and nothing reads it.
   from        = 'sheet' | 'markdown' | 'file' | 'undo'
   change      = { row, col, from, to } | { row, kind: 'new'|'gone', values } | { kind: 'look'|'notes', from, to } */

const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const rnd = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => B32[b & 31]).join('');
const time = (ms, n = 9) => { let s = ''; for (; n--; ms = Math.floor(ms / 32)) s = B32[ms % 32] + s; return s; };
export const newId = (kind, ms = Date.now()) => `${kind}-${time(ms)}${rnd(5)}`;              // sorts by time
export const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
const body = ({ hash, ...t }) => JSON.stringify(t);
const file = s => `history/${s}.jsonl`;

/* Files by path. The same shape whether they live in memory, inside a workbook or in a .req folder. */
export class Store {
  constructor(files = {}) { this.files = new Map(Object.entries(files)); this.dirty = new Set(); }
  read(p) { return this.files.get(p) ?? null; }
  write(p, t) { if (this.files.get(p) !== t) { this.files.set(p, t); this.dirty.add(p); } }
  append(p, t) { this.write(p, (this.files.get(p) || '') + t); }
  list(start = '') { return [...this.files.keys()].filter(p => p.startsWith(start)).sort(); }
  json(p, other = null) { try { return JSON.parse(this.files.get(p)); } catch { return other; } }
}

export const newSession = ({ author }) => ({ id: newId('S'), author, last: '' });
export async function record(store, session, { from, link, changes, note, at = Date.now() }) {
  if (!changes.length) return null;
  const t = { id: newId('T', at), at: new Date(at).toISOString(), session: session.id, author: session.author, from, link, changes, ...(note ? { note } : {}), prev: session.last };
  t.hash = await sha(body(t)); session.last = t.hash; store.append(file(session.id), JSON.stringify(t) + '\n'); return t;
}
export function load(store, link) {
  const out = [];
  for (const p of store.list('history/')) for (const l of store.read(p).split('\n')) if (l.trim()) try { const t = JSON.parse(l); if (!link || t.link === link) out.push(t); } catch { out.push({ id: `unreadable in ${p}`, at: '', broken: true, changes: [], link }); }
  return out.sort((a, b) => (a.at + a.id < b.at + b.id ? -1 : 1));
}
/* Says which transactions were altered, and where some are missing. */
export async function verify(store) {
  const bad = [];
  for (const p of store.list('history/')) { let prev = ''; for (const l of store.read(p).split('\n').filter(Boolean)) { let t; try { t = JSON.parse(l); } catch { bad.push({ file: p, why: 'can’t be read' }); continue; } if (t.hash !== await sha(body(t))) bad.push({ id: t.id, why: 'was changed after it was saved' }); else if (t.prev !== prev) bad.push({ id: t.id, why: 'follows one that is missing' }); prev = t.hash; } }
  return bad;
}

/* ---------- Going back ---------- */
const flip = c => c.kind === 'new' ? { ...c, kind: 'gone' } : c.kind === 'gone' ? { ...c, kind: 'new' } : { ...c, from: c.to, to: c.from };
function put(rows, key, c) {
  const i = rows.findIndex(r => r[key] === c.row);
  if (c.kind === 'gone') { if (i >= 0) rows.splice(i, 1); } else if (c.kind === 'new') { if (i < 0) rows.splice(Math.min(c.at ?? rows.length, rows.length), 0, { ...c.values }); } else if (c.col && i >= 0) rows[i][c.col] = c.to;
}
/* The rows as they were just after a transaction. Starts from now and works backwards, so no full copies are needed. id null means before the first one. */
export function rowsAt(rows, key, txns, id) {
  const out = rows.map(r => ({ ...r })), stop = id == null ? -1 : txns.findIndex(t => t.id === id);
  for (let i = txns.length - 1; i > stop; i--) for (const c of [...txns[i].changes].reverse()) put(out, key, flip(c));
  return out;
}
/* Undo one transaction, but only where nobody has changed the same thing since. The rest is reported, not forced. */
export function undo(rows, key, t) {
  const out = rows.map(r => ({ ...r })), blocked = [], changes = [];
  for (const c of [...t.changes].reverse()) {
    if (!c.row) continue; const r = out.find(x => x[key] === c.row), f = flip(c);
    const clear = c.kind === 'new' ? r && Object.keys(c.values).every(k => (r[k] ?? '') === (c.values[k] ?? '')) : c.kind === 'gone' ? !r : r && (r[c.col] ?? '') === (c.to ?? '');
    if (clear) { put(out, key, f); changes.push(f); } else blocked.push(c);
  }
  return { rows: out, changes, blocked };
}
export const lastChange = (txns, row, col) => txns.findLast(t => t.changes.some(c => c.row === row && (c.col === col || c.kind === 'new')));
