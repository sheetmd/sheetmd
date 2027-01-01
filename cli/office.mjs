/* Excel's own password protection (MS-OFFCRYPTO, agile encryption). See spec/LOCKING.md. Experimental, and not independently reviewed.
   Uses only what Node includes. It reads and writes what Excel writes today: AES-256, SHA-512, and 100,000 rounds or more. Anything weaker or stranger is refused. */
import { createHash, createHmac, createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto';
import { LockError, isLockedBook } from '../core/lock.mjs';

const END = 0xfffffffe, FREE = 0xffffffff, MAX = 512 * 2 ** 20, bad = () => new LockError('damaged', 'This locked workbook is damaged.'), odd = () => new LockError('other', 'This workbook has a kind of password protection that can’t be used here. In Excel, remove the password and set it again.');
const h = (...x) => { const c = createHash('sha512'); for (const y of x) c.update(y); return c.digest(); }, le = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const K = Object.fromEntries(Object.entries({ vi: 'fea7d2763b4b9e79', vh: 'd7aa0f6d3061344e', key: '146e0be7abacd0d6', hk: '5fb2ad010cb9e1f6', hv: 'a0677f02b22c8433' }).map(([k, v]) => [k, Buffer.from(v, 'hex')]));

/* ---------- The outer file ---------- The old Office container (MS-CFB). It holds two streams: how it's locked, and the locked workbook.
   Every number in it could be hostile, so each one is checked before it's followed. */
function cfbRead(u8) {
  const b = Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength); if (!isLockedBook(u8) || b.length < 1024 || b.length > MAX) throw bad(); const pow = b.readUInt16LE(30); if (![9, 12].includes(pow) || b.readUInt16LE(32) !== 6) throw bad();
  const ss = 1 << pow, count = Math.floor(b.length / ss), sec = s => { if (!(s < count) || (s + 1) * ss >= b.length) throw bad(); return b.subarray((s + 1) * ss, (s + 2) * ss); }, nf = b.readUInt32LE(44), list = []; if (nf > count) throw bad();
  for (let i = 0; i < 109 && list.length < nf; i++) list.push(b.readUInt32LE(76 + i * 4)); for (let d = b.readUInt32LE(68), n = 0; list.length < nf; n++) { if (n > count) throw bad(); const s = sec(d); for (let i = 0; i < ss / 4 - 1 && list.length < nf; i++) list.push(s.readUInt32LE(i * 4)); d = s.readUInt32LE(ss - 4); }
  const fat = Buffer.concat(list.map(sec)), next = s => { if (s * 4 + 4 > fat.length) throw bad(); return fat.readUInt32LE(s * 4); }, chain = s => { const o = []; while (s !== END) { if (o.length > count) throw bad(); o.push(sec(s)); s = next(s); } return Buffer.concat(o); };
  const dir = chain(b.readUInt32LE(48)), E = []; for (let i = 0; i + 128 <= dir.length; i += 128) { const e = dir.subarray(i, i + 128); if (e[66]) E.push({ name: e.subarray(0, Math.max(0, Math.min(64, e.readUInt16LE(64)) - 2)).toString('utf16le'), type: e[66], start: e.readUInt32LE(116), size: e.readUInt32LE(120) }); }
  const root = E.find(e => e.type === 5); if (!root) throw bad(); const mini = root.size ? chain(root.start) : Buffer.alloc(0), mf = b.readUInt32LE(64) ? chain(b.readUInt32LE(60)) : Buffer.alloc(0);
  const get = name => { const e = E.find(x => x.type === 2 && x.name === name); if (!e) return null; let d; if (e.size >= 4096) d = chain(e.start); else { const o = []; for (let s = e.start; s !== END;) { if (o.length > 64 || s * 4 + 4 > mf.length || (s + 1) * 64 > mini.length) throw bad(); o.push(mini.subarray(s * 64, s * 64 + 64)); s = mf.readUInt32LE(s * 4); } d = Buffer.concat(o); } if (d.length < e.size) throw bad(); return d.subarray(0, e.size); };
  return { info: get('EncryptionInfo'), pack: get('EncryptedPackage') };
}
function cfbWrite(info, pack) {
  const S = 512, up = (n, m) => Math.ceil(n / m), pad = (b, n) => b.length % n ? Buffer.concat([b, Buffer.alloc(n - b.length % n)]) : b, small = pack.length < 4096, inMini = small ? [info, pack] : [info], mini = pad(Buffer.concat(inMini.map(x => pad(x, 64))), S), big = small ? Buffer.alloc(0) : pad(pack, S);
  const nm = mini.length / S, np = big.length / S, nmf = up(mini.length / 64 * 4, S), rest = 1 + nmf + nm + np; let nf = 1, nd = 0; for (;;) { const f = up(rest + nf + nd, S / 4), d = Math.max(0, up(f - 109, S / 4 - 1)); if (f === nf && d === nd) break; nf = f; nd = d; }
  const D = nf + nd, MF = D + 1, MS = MF + nmf, P = MS + nm, fat = Buffer.alloc(nf * S, 0xff), set = (i, v) => fat.writeUInt32LE(v >>> 0, i * 4), run = (a, n) => { for (let i = 0; i < n; i++) set(a + i, i === n - 1 ? END : a + i + 1); }; for (let i = 0; i < nf; i++) set(i, 0xfffffffd); for (let i = 0; i < nd; i++) set(nf + i, 0xfffffffc); run(D, 1); run(MF, nmf); run(MS, nm); run(P, np);
  const difat = Buffer.alloc(nd * S, 0xff); for (let i = 0; i < nd; i++) { for (let j = 0; j < 127; j++) { const k = 109 + i * 127 + j; if (k < nf) difat.writeUInt32LE(k, i * S + j * 4); } difat.writeUInt32LE((i === nd - 1 ? END : nf + i + 1) >>> 0, i * S + 508); }
  const mf = Buffer.alloc(nmf * S, 0xff), at = []; let m = 0; for (const x of inMini) { const n = up(x.length, 64); at.push(m); for (let i = 0; i < n; i++) mf.writeUInt32LE((i === n - 1 ? END : m + i + 1) >>> 0, (m + i) * 4); m += n; }
  const dir = Buffer.alloc(S), put = (i, name, type, color, right, child, start, size) => { const e = dir.subarray(i * 128, i * 128 + 128), n = Buffer.from(name ? name + '\0' : '', 'utf16le'); n.copy(e); e.writeUInt16LE(n.length, 64); e[66] = type; e[67] = color; [FREE, right, child].forEach((v, k) => e.writeUInt32LE(v >>> 0, 68 + k * 4)); e.writeUInt32LE(start >>> 0, 116); e.writeUInt32LE(size, 120); };
  put(0, 'Root Entry', 5, 1, FREE, 1, MS, mini.length); put(1, 'EncryptionInfo', 2, 1, 2, FREE, at[0], info.length); put(2, 'EncryptedPackage', 2, 0, FREE, FREE, small ? at[1] : P, pack.length); put(3, '', 0, 0, FREE, FREE, 0, 0);
  const H = Buffer.alloc(S); Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(H); [[0x3e, 24], [3, 26], [0xfffe, 28], [9, 30], [6, 32]].forEach(([v, o]) => H.writeUInt16LE(v, o)); [[nf, 44], [D, 48], [4096, 56], [MF, 60], [nmf, 64], [nd ? nf : END, 68], [nd, 72]].forEach(([v, o]) => H.writeUInt32LE(v >>> 0, o)); for (let i = 0; i < 109; i++) H.writeUInt32LE((i < nf ? i : FREE) >>> 0, 76 + i * 4);
  return Buffer.concat([H, fat, difat, dir, mf, mini, big]);
}

/* ---------- The locks ---------- (MS-OFFCRYPTO 2.3.4.10 to 2.3.4.15) */
const attrs = s => Object.fromEntries([...(s || '').matchAll(/([\w:]+)="([^"]*)"/g)].map(m => [m[1], m[2]])), B = (s, n) => { const b = Buffer.from(s || '', 'base64'); if (b.length !== n) throw bad(); return b; };
const spin = (salt, pw, n) => { let x = h(salt, Buffer.from(pw, 'utf16le')); const b = Buffer.alloc(68); for (let i = 0; i < n; i++) { b.writeUInt32LE(i); x.copy(b, 4); x = createHash('sha512').update(b).digest(); } return x; };
const aes = (enc, key, iv, d) => { const c = (enc ? createCipheriv : createDecipheriv)('aes-256-cbc', key, iv); c.setAutoPadding(false); return Buffer.concat([c.update(d), c.final()]); };
/* Checks the password, then that nothing was changed, and only then unlocks it. */
export function openBook(u8, pw) {
  const { info, pack } = cfbRead(u8); if (!info || !pack) throw new LockError('other', 'This is an old .xls workbook, not a locked one. Save it as .xlsx first.'); if (info.length < 8 || info.readUInt16LE(0) !== 4 || info.readUInt16LE(2) !== 4) throw odd();
  const x = info.subarray(8).toString('utf8'), kd = attrs(/<keyData\b[^>]*>/.exec(x)?.[0]), di = attrs(/<dataIntegrity\b[^>]*>/.exec(x)?.[0]), ek = attrs(/<p:encryptedKey\b[^>]*>/.exec(x)?.[0]), n = +ek.spinCount;
  for (const k of [kd, ek]) if (k.cipherAlgorithm !== 'AES' || k.cipherChaining !== 'ChainingModeCBC' || k.hashAlgorithm !== 'SHA512' || +k.keyBits !== 256 || +k.blockSize !== 16 || +k.saltSize !== 16 || +k.hashSize !== 64) throw odd(); if (!(n >= 100000 && n <= 10000000)) throw odd();
  const es = B(ek.saltValue, 16), base = spin(es, pw, n), k = y => h(base, y).subarray(0, 32), vi = aes(0, k(K.vi), es, B(ek.encryptedVerifierHashInput, 16)), vh = aes(0, k(K.vh), es, B(ek.encryptedVerifierHashValue, 64)); if (!timingSafeEqual(h(vi), vh)) throw new LockError('password', 'That password doesn’t open this workbook.');
  const key = aes(0, k(K.key), es, B(ek.encryptedKeyValue, 32)), salt = B(kd.saltValue, 16), iv = y => h(salt, y).subarray(0, 16), hk = aes(0, key, iv(K.hk), B(di.encryptedHmacKey, 64)), hv = aes(0, key, iv(K.hv), B(di.encryptedHmacValue, 64)); if (!timingSafeEqual(createHmac('sha512', hk).update(pack).digest(), hv)) throw new LockError('damaged', 'This locked workbook is damaged, or was changed without its password.');
  const size = Number(pack.readBigUInt64LE(0)), o = []; if (size > pack.length - 8 || (pack.length - 8) % 16) throw bad(); for (let i = 0, p = 8; p < pack.length; p += 4096, i++) o.push(aes(0, key, iv(le(i)), pack.subarray(p, p + 4096))); return new Uint8Array(Buffer.concat(o).subarray(0, size));
}
/* New random keys every time, so two saves of one workbook have nothing in common. */
export function sealBook(u8, pw, rounds = 100000) {
  const plain = Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength), salt = randomBytes(16), es = randomBytes(16), key = randomBytes(32), iv = y => h(salt, y).subarray(0, 16), o = [Buffer.alloc(8)]; o[0].writeBigUInt64LE(BigInt(plain.length));
  for (let i = 0, p = 0; p < plain.length; p += 4096, i++) { const d = plain.subarray(p, p + 4096); o.push(aes(1, key, iv(le(i)), d.length % 16 ? Buffer.concat([d, Buffer.alloc(16 - d.length % 16)]) : d)); }
  const pack = Buffer.concat(o), hk = randomBytes(64), base = spin(es, pw, rounds), k = y => h(base, y).subarray(0, 32), v = randomBytes(16), s = b => b.toString('base64');
  const c = 'saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512"', U = 'http://schemas.microsoft.com/office/2006';
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<encryption xmlns="${U}/encryption" xmlns:p="${U}/keyEncryptor/password"><keyData ${c} saltValue="${s(salt)}"/><dataIntegrity encryptedHmacKey="${s(aes(1, key, iv(K.hk), hk))}" encryptedHmacValue="${s(aes(1, key, iv(K.hv), createHmac('sha512', hk).update(pack).digest()))}"/><keyEncryptors><keyEncryptor uri="${U}/keyEncryptor/password"><p:encryptedKey spinCount="${rounds}" ${c} saltValue="${s(es)}" encryptedVerifierHashInput="${s(aes(1, k(K.vi), es, v))}" encryptedVerifierHashValue="${s(aes(1, k(K.vh), es, h(v)))}" encryptedKeyValue="${s(aes(1, k(K.key), es, key))}"/></keyEncryptor></keyEncryptors></encryption>`;
  return new Uint8Array(cfbWrite(Buffer.concat([Buffer.from([4, 0, 4, 0, 0x40, 0, 0, 0]), Buffer.from(xml)]), pack));
}
