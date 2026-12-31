/* Asking a person for a password: in the terminal, and in the box on Windows. The other tests use a pretend person. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { person, windows } from '../cli/password.mjs';

/* A pretend terminal. keys: what's typed, one lot for each question. Gives what's shown on the screen. */
async function terminal(keys, fn) {
  const was = ['stdin', 'stderr'].map(k => [k, Object.getOwnPropertyDescriptor(process, k)]), env = { ...process.env }, seen = [], raw = []; let shown = '';
  const i = Object.assign(new EventEmitter(), { isTTY: true, setRawMode: on => { raw.push(on); if (on) setImmediate(() => { for (const c of keys.shift() ?? ['\u0003']) i.emit('data', c); }); }, resume() {}, pause() {}, setEncoding() {} }), e = { isTTY: true, write: s => { shown += s; return true; } };
  delete process.env.CI; delete process.env.SHEETMD_NO_PROMPT; Object.defineProperty(process, 'stdin', { value: i, configurable: true }); Object.defineProperty(process, 'stderr', { value: e, configurable: true });
  try { seen.push(await fn()); } finally { for (const [k, d] of was) Object.defineProperty(process, k, d); Object.assign(process.env, env); } assert.equal(raw.at(-1), false, 'the terminal is put back as it was'); return [seen[0], shown];
}

describe('asking for a password', () => {
  test('in a terminal, what’s typed is never shown', async () => {
    const [pw, shown] = await terminal([['made', '-up', 'X', '\u007f', ' one\r']], () => person.ask({ title: 'Unlock Budget.md.xlsx?', lines: ['B-02  Status: On time → Late'], label: 'Password for Budget.md.xlsx' })); assert.equal(pw, 'made-up one'); assert.match(shown, /On time → Late/); assert.match(shown, /Password for Budget\.md\.xlsx: /); assert.doesNotMatch(shown, /made|one$/m);
  });
  test('a new one is typed twice, and can’t be short', async () => {
    const [pw, shown] = await terminal([['short\r'], ['long enough one\r'], ['long enough two\r'], ['long enough one\r'], ['long enough one\r']], () => person.ask({ label: 'New password', twice: true, least: 12 })); assert.equal(pw, 'long enough one'); assert.match(shown, /at least 12/); assert.match(shown, /different/); assert.doesNotMatch(shown, /long enough/);
  });
  test('Ctrl+C, Esc or nothing means no', async () => { for (const k of ['\u0003', '\u001b', '\r']) assert.equal((await terminal([[k]], () => person.ask({ label: 'Password' })))[0], null); assert.equal((await terminal([['n']], () => person.confirm({ button: 'Stop locking' })))[0], false); assert.equal((await terminal([['y']], () => person.confirm({ button: 'Stop locking' })))[0], true); });
  test('a password that’s shown is cleared off the screen after', async () => { const [ok, shown] = await terminal([[' ']], () => person.show({ title: 'Reading password', password: 'aaaaa-bbbbb' })); assert.equal(ok, true); assert.ok(shown.indexOf('\u001b[?1049h') < shown.indexOf('aaaaa-bbbbb') && shown.indexOf('aaaaa-bbbbb') < shown.indexOf('\u001b[?1049l')); });
  test('with nobody there, nothing is asked', async () => { process.env.SHEETMD_NO_PROMPT = '1'; try { assert.equal(person.here(), false); assert.equal(await person.ask({ label: 'Password' }), null); assert.equal(await person.confirm({}), false); assert.equal(await person.show({ password: 'x' }), false); } finally { delete process.env.SHEETMD_NO_PROMPT; } });
  /* It once opened hidden, so a command run by an agent waited for ever with nothing on the screen. */
  test('the box on Windows can be seen', { skip: process.platform !== 'win32' || !!process.env.CI }, async () => assert.equal(await windows({ do: 'ask', title: 'Test', label: 'Test', button: 'OK', probe: true }), 'visible'));
});
