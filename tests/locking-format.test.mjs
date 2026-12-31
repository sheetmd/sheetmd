/* The two locked formats: the text and the workbook. All values and passwords are made up. See spec/LOCKING.md */
import { describe, test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, pbkdf2Sync, randomBytes } from 'node:crypto';
import { lock, unlock, lockCopy, peek, newKey, b64, isLockedBook } from '../core/lock.mjs';
import { openBook, sealBook } from '../cli/office.mjs';

const BOOK = 'Budget.md.xlsx', no = async (code, fn) => { try { await fn(); } catch (e) { assert.equal(e.code, code, `${e.code}: ${e.message}`); return e.message; } assert.fail(`should have been refused (${code})`); };

describe('the locked text', () => {
  const text = '---\nexcel: Budget.md.xlsx  # note\nsheet: Items\nid: ID  # stamp 0011\n---\n\n# Items\n“quotes” é 日本 🙂\r\nend', key = newKey(), book = b64(randomBytes(32)), O = { agreed: text, excel: BOOK, book, key }; let one, two, parts, put, head;
  before(async () => { one = await lock(O); two = await lock({ ...O, suggested: `${text}!` }); parts = peek(one).blocks[0].split('.'); put = p => one.replace(/```sheetmd-locked\n[\s\S]*?\n```/, `\`\`\`sheetmd-locked\n${p.join('.')}\n\`\`\``); head = o => { const q = [...parts]; q[0] = b64(new TextEncoder().encode(JSON.stringify({ ...JSON.parse(Buffer.from(parts[0], 'base64url')), ...o }))); return put(q); }; });
  test('the agreed text and the suggestion come back exactly, and nothing about them shows', async () => {
    const u = await unlock(two, key.password); assert.equal(u.agreed, text); assert.equal(u.suggested, `${text}!`); assert.equal(u.state, 'suggested'); assert.doesNotMatch(one, /Items|stamp|quotes|日本|\bID\b/); assert.ok(!one.includes(key.password)); assert.equal(peek('# Not locked\n'), null);
    assert.equal((await unlock(one.replace(/\n/g, '\r\n'), key.password)).agreed, text, 'Windows line endings'); assert.equal((await unlock(one.replace(/(.{40})\n/g, '$1\n\n'), key.password)).agreed, text, 'rewrapped');
  });
  test('passwords are 20 letters and digits, never the same, and accents can be typed either way', async () => {
    const l = Array.from({ length: 2000 }, () => newKey().password); assert.equal(new Set(l).size, 2000); for (const p of l) assert.match(p, /^([a-z2-9]{5}-){3}[a-z2-9]{5}$/);
    const k = { ...newKey(), password: 'caf\u00e9-long-password' }; assert.equal((await unlock(await lock({ ...O, key: k }), 'cafe\u0301-long-password')).agreed, text); await no('password', () => unlock(one, `${key.password}x`));
  });
  test('any change to a block is noticed', async () => {
    for (let part = 0; part < 5; part++) for (let k = 0; k < 16; k++) { const q = [...parts], s = q[part], i = k < 2 ? s.length - 1 - k : Math.floor(Math.random() * s.length); q[part] = s.slice(0, i) + (s[i] === 'A' ? 'B' : 'A') + s.slice(i + 1); await assert.rejects(unlock(put(q), key.password), e => !!e.code, `part ${part}, character ${i}`); }
    await assert.rejects(unlock(head({ book: b64(randomBytes(32)) }), key.password), e => /damaged|password/.test(e.code)); await no('damaged', () => unlock(one.replace('excel: Budget', 'excel: Other'), key.password)); await no('damaged', () => unlock(one.replace('locked: 1\n', ''), key.password));
    await no('damaged', () => unlock(`${two}\n\`\`\`sheetmd-locked\n${parts.join('.')}\n\`\`\`\n`, key.password)); await no('damaged', () => unlock(two.replace(/```sheetmd-locked\n[\s\S]*?\n```\n/, ''), key.password)); await no('merge', () => unlock(one.replace('locked: 1', '<<<<<<< ours\nlocked: 1'), key.password));
  });
  test('a hostile file can’t weaken the lock or hang the tool', async () => {
    const t = performance.now(); await no('damaged', () => unlock(head({ p2c: 2e9 }), key.password)); await no('damaged', () => unlock(head({ p2c: 1000 }), key.password)); assert.ok(performance.now() - t < 200, 'refused before the slow part'); await no('newer', () => unlock(head({ alg: 'dir' }), key.password)); await no('newer', () => unlock(head({ v: 2 }), key.password)); await no('newer', () => unlock(one.replace('locked: 1', 'locked: 2'), key.password));
  });
  test('a suggestion belongs to the agreed text it was made on', async () => { const other = await lock({ ...O, agreed: `${text} more` }), mixed = two.replace(peek(two).blocks[0].match(/.{1,100}/g).join('\n'), peek(other).blocks[0].match(/.{1,100}/g).join('\n')); assert.equal(peek(two).stale, false); assert.equal(peek(mixed).stale, true); });
  test('a second reader, written from the standards alone, agrees', () => {
    const h = JSON.parse(Buffer.from(parts[0], 'base64url')), q = parts.map(x => Buffer.from(x, 'base64url')), k = pbkdf2Sync(key.password, Buffer.concat([Buffer.from(`${h.alg}\0`), Buffer.from(h.p2s, 'base64url')]), h.p2c, 32, 'sha512'), w = createDecipheriv('id-aes256-wrap', k, Buffer.from('A6A6A6A6A6A6A6A6', 'hex')), d = createDecipheriv('aes-256-gcm', Buffer.concat([w.update(q[1]), w.final()]), q[2]);
    d.setAAD(Buffer.from(parts[0])); d.setAuthTag(q[4]); assert.equal(Buffer.concat([d.update(q[3]), d.final()]).toString(), text);
  });
  test('a sent copy names no workbook, inside or out', async () => { const k = newKey(), c = await lockCopy(text, k); assert.ok(!c.includes('Budget')); assert.ok(!(await unlock(c, k.password)).agreed.includes('Budget')); assert.ok(!(await unlock(c, k.password)).agreed.includes('stamp')); assert.equal(peek(c).state, 'copy'); });
});

describe('the locked workbook', () => {
  const data = new Uint8Array(randomBytes(60000)), pw = 'long enough pw'; let s; before(() => { s = sealBook(data, pw); });
  test('it comes back exactly, at any size, and never looks the same twice', () => { for (const n of [900, 4096, 5000, 60000, 7200000]) { const d = randomBytes(n); assert.equal(Buffer.compare(Buffer.from(openBook(sealBook(d, pw), pw)), d), 0, `${n} bytes`); } assert.notEqual(Buffer.compare(sealBook(data, pw), s), 0); assert.ok(isLockedBook(s)); });
  test('a wrong password, a changed byte or a cut-off file is refused', async () => {
    await no('password', async () => openBook(s, 'long enough pW')); for (let k = 0; k < 40; k++) { const c = new Uint8Array(s), i = Math.floor(Math.random() * c.length); c[i] ^= 1 << k % 8; let got; try { got = openBook(c, pw); } catch (e) { assert.ok(e.code, `byte ${i}: ${e.message}`); continue; } assert.equal(Buffer.compare(Buffer.from(got), Buffer.from(data)), 0, `byte ${i} gave wrong data`); }
    for (const n of [0, 7, 511, 1024, 5000, 30000]) await assert.rejects(async () => openBook(s.slice(0, n), pw), e => !!e.code, `${n} bytes`); const c = Buffer.from(s), d = c.readUInt32LE(48); c.writeUInt32LE(d, 512 + d * 4); await no('damaged', async () => openBook(new Uint8Array(c), pw)); await no('other', async () => openBook(sealBook(data, 'x', 1000), 'x'));
  });
});
