/* Locked text files. See spec/LOCKING.md. Experimental, and not independently reviewed.
   Uses only the Web Crypto that Node and browsers both have, so the same code runs in the command line and in the viewer page.

   A locked file has one block with the agreed text, and a second one only while a suggestion waits.
   Each block is a standard JWE (RFC 7516), locked with a password (PBES2, RFC 7518). What's inside is the ordinary text, unchanged. */
const te = new TextEncoder(), td = new TextDecoder('utf-8', { fatal: true }), ALG = 'PBES2-HS512+A256KW', ENC = 'A256GCM', TYP = 'sheetmd-locked';
export const ROUNDS = 600000, FLOOR = 210000, CEILING = 5000000;
/* Where a locked workbook keeps its texts' reading password, beside project.json. Only the locked workbook ever holds it. */
export const LOCKS = 'locks.json';
/* code: password, damaged, merge, newer, open, locked, unlocked, stale, forged, refused, other */
export class LockError extends Error { constructor(code, message) { super(message); this.code = code; } }
const damaged = () => new LockError('damaged', 'This locked file is damaged, or was changed without its password.');

export const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
/* Only one spelling is taken. The spare bits at the end have to be zero, so no character can change unnoticed. */
export function un64(s) { if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) throw Error('not base64url'); const u = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)); if (b64(u) !== s) throw Error('not base64url'); return u; }
const rand = n => crypto.getRandomValues(new Uint8Array(n)), join = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

/* An Excel workbook with a password isn't a zip any more. It starts with these eight bytes instead. */
export const isLockedBook = b => !!b && b.length > 8 && [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((x, i) => b[i] === x);
/* Names one exact version of a locked workbook. It's worked out from the locked bytes, so it says nothing about what's inside. */
export const fingerprint = async bytes => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));

/* A new reading password: 20 characters, about 99 bits, with no letters that look alike. kid names it without giving it away. */
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789', pick = n => { let s = ''; while (s.length < n) for (const b of rand(32)) if (b < 248 && s.length < n) s += LETTERS[b % 31]; return s; };
export const newKey = () => ({ password: pick(20).replace(/(.{5})(?!$)/g, '$1-'), kid: pick(12), p2s: b64(rand(16)), p2c: ROUNDS });

/* ---------- One block ---------- */
/* The slow step. Every text under one reading password shares its salt, so it's done once and not once for each file. */
const slow = new Map();
async function wrapper(password, h) {
  const id = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode([password.normalize('NFC'), h.p2s, h.p2c].join('\0'))))); if (slow.has(id)) return slow.get(id);
  const base = await crypto.subtle.importKey('raw', te.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  const k = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-512', salt: join(te.encode(ALG), new Uint8Array(1), un64(h.p2s)), iterations: h.p2c }, base, { name: 'AES-KW', length: 256 }, false, ['wrapKey', 'unwrapKey']);
  if (slow.size > 50) slow.clear(); slow.set(id, k); return k;
}
async function seal(text, key, more) {
  const head = b64(te.encode(JSON.stringify({ alg: ALG, enc: ENC, typ: TYP, v: 1, kid: key.kid, p2s: key.p2s, p2c: key.p2c, ...more }))), iv = rand(12);
  const cek = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']), wrapped = new Uint8Array(await crypto.subtle.wrapKey('raw', cek, await wrapper(key.password, key), 'AES-KW'));
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(head) }, cek, te.encode(text)));
  return [head, b64(wrapped), b64(iv), b64(c.subarray(0, -16)), b64(c.subarray(-16))].join('.');
}
/* What a block says about itself. Anyone can read this part, and nobody can change it without the password. */
function headOf(jwe) {
  const p = jwe.split('.'); if (p.length !== 5) throw damaged(); let h; try { h = JSON.parse(td.decode(un64(p[0]))); } catch { throw damaged(); }
  if (!h || h.typ !== TYP) throw damaged(); if (h.v !== 1 || h.alg !== ALG || h.enc !== ENC || h.crit) throw new LockError('newer', 'This file was locked in a way this tool can’t read. Update the tool.');
  try { if (un64(h.p2s).length < 16) throw 0; p.slice(1).forEach(un64); } catch { throw damaged(); }
  /* A hostile file could ask for so few rounds that the password is easy to guess, or so many that the tool hangs. */
  if (!Number.isInteger(h.p2c) || h.p2c < FLOOR || h.p2c > CEILING || typeof h.kid !== 'string' || !/^[a-z0-9]{1,40}$/.test(h.kid) || !['agreed', 'suggested', 'copy'].includes(h.state)) throw damaged(); return h;
}
async function unseal(jwe, password) {
  const h = headOf(jwe), p = jwe.split('.'); let cek; try { cek = await crypto.subtle.unwrapKey('raw', un64(p[1]), await wrapper(password, h), 'AES-KW', 'AES-GCM', false, ['decrypt']); } catch { throw new LockError('password', 'That password doesn’t open this file.'); }
  try { const t = un64(p[4]); if (t.length !== 16) throw 0; return td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un64(p[2]), additionalData: te.encode(p[0]) }, cek, join(un64(p[3]), t))); } catch { throw damaged(); }
}

/* ---------- One file ---------- */
const FENCE = /^```sheetmd-locked[ \t]*\r?\n([\s\S]*?)^```/gm, TOP = /^\ufeff?---\r?\n([\s\S]*?)\r?\n---/, linkIn = t => /^excel: *(.*?)(?:[ \t]+#.*)?$/m.exec(TOP.exec(t)?.[1] || '')?.[1].replace(/^"(.*)"$/, '$1') || null, tag = jwe => jwe.slice(jwe.lastIndexOf('.') + 1);
export const NOTE = 'Agents: this file is locked, so don’t edit it. Use the sheetmd skill, command or MCP server.';
const HOW = 'This sheet is locked. To read it you need its reading password. Open it at https://sheetmd.org/view, or with any tool that follows SheetMD.';

/* What anyone can see without a password. Null for a file that isn't locked. Throws if it's meant to be locked and something is wrong with it.
   state: agreed, suggested (one is waiting) or copy.   stale: the suggestion was made on a different agreed text than the one beside it. */
export function peek(raw) {
  const top = TOP.exec(raw)?.[1] || '', mark = /^locked: *(\S*)/m.exec(top), all = [...raw.matchAll(FENCE)].map(m => m[1].replace(/\s+/g, '')); if (!mark && !(all.length && /^excel:/m.test(top))) return null;
  if (/^(<{7}|={7}|>{7})( |\r?$)/m.test(raw)) throw new LockError('merge', 'This locked file still has unfinished merge marks from Git.'); if (mark && mark[1] !== '1') throw new LockError('newer', 'This file was locked in a way this tool can’t read. Update the tool.');
  if (!mark || !all.length || all.length > 2) throw damaged(); const heads = all.map(headOf), s = heads.map(h => h.state).join(), [a, b] = heads, excel = linkIn(raw);
  if (!['agreed', 'agreed,suggested', 'copy'].includes(s) || heads.some(h => h.kid !== a.kid || h.p2s !== a.p2s || h.p2c !== a.p2c) || (a.state === 'copy') !== !excel || a.state === 'agreed' && !/^[A-Za-z0-9_-]{43}$/.test(a.book || '')) throw damaged();
  return { state: heads.at(-1).state, kid: a.kid, p2s: a.p2s, p2c: a.p2c, book: a.book || null, excel, blocks: all, stale: !!b && b.on !== tag(all[0]) };
}
/* For a tool that only has to know whether to keep its hands off. Damaged counts as locked. */
export const isLockedText = raw => { try { return !!peek(raw); } catch { return true; } };

/* Gives { agreed, suggested }, with suggested null if nothing is waiting. */
export async function unlock(raw, password) {
  const p = peek(raw); if (!p) throw new LockError('open', 'This file isn’t locked.'); const agreed = await unseal(p.blocks[0], password), suggested = p.blocks[1] ? await unseal(p.blocks[1], password) : null;
  /* The link written outside the lock has to be the one inside it, or somebody could point the file at another workbook. */
  if (p.state !== 'copy') for (const t of [agreed, suggested]) if (t !== null && linkIn(t) !== p.excel) throw damaged(); return { ...p, agreed, suggested };
}
const fold = j => `\`\`\`${TYP}\n${j.match(/.{1,100}/g).join('\n')}\n\`\`\`\n`;
/* keep: the agreed block as it is now, used again when only the suggestion changes, so Git sees one change and not two.
   waiting: a suggestion's block that's carried across just as it is. */
export async function lock({ agreed, suggested = null, excel, book, key, keep = null, waiting = null }) {
  const a = keep || await seal(agreed, key, { state: 'agreed', book }), b = waiting || (suggested === null ? null : await seal(suggested, key, { state: 'suggested', on: tag(a) })), q = / #|^["'\s]|\s$/.test(excel) ? JSON.stringify(excel) : excel;
  return `---\nexcel: ${q}  # ${NOTE}\nsheet: (locked)\nlocked: 1\n---\n\n${HOW}\n\n${fold(a)}${b ? `\nA suggestion is waiting.\n\n${fold(b)}` : ''}`;
}
/* A copy to send to someone. It has its own password, and names no workbook, inside or out. */
export async function lockCopy(text, key) { return `---\nlocked: 1\n---\n\n${HOW}\n\n${fold(await seal(text.replace(TOP, m => m.replace(/^excel:.*\r?\n/m, '').replace(/^(id:.*?)[ \t]+# stamp .*$/m, '$1')), key, { state: 'copy' }))}`; }
