/* Checks the watcher on temporary copies of examples/project (Apache-2.0). Run it with: node watcher/check.mjs
   The first part starts the real program, icon and notifications included, so a few notifications will appear.
   The second part checks the two things that can change files: putting an edit back, and syncing. Both parts run at once. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { at } from '../cli/sheetmd.mjs';
import { patch } from '../core/xlsx.mjs';
import { Watcher, brief } from './look.mjs';

const SAMPLE = fileURLToPath(new URL('../examples/project/', import.meta.url)), PROGRAM = fileURLToPath(new URL('./watcher.mjs', import.meta.url));
const env = { ...process.env, SHEETMD_WATCHER_PIPE: `\\\\.\\pipe\\sheetmd-watcher-check-${process.pid}` };       // so it never talks to a watcher you already have running
const pass = s => console.log(`  ✓ ${s}`), wait = ms => new Promise(r => setTimeout(r, ms));

/* A temporary project, with ways to change it from outside the watcher. */
function project() {
  const dir = mkdtempSync(join(tmpdir(), 'sheetmd-watcher-')), md = join(dir, 'Risks.md'), book = join(dir, 'Plan.md.xlsx');
  cpSync(SAMPLE, dir, { recursive: true }); const first = { md: readFileSync(md), book: readFileSync(book) };
  /* Saves the way Excel does: a new file beside the old one, then swapped in. */
  const swap = bytes => { writeFileSync(join(dir, 'A1B2C300'), bytes); renameSync(join(dir, 'A1B2C300'), book); };
  return {
    dir, md, book, first,
    inExcel: async (id, col, to) => { const h = at(dir); h.all = await h.fs.list(); const e = await h.open(book.replace(/\\/g, '/')), sheet = await h.readSheet(e, e.links[0]); swap(await patch(e.book, sheet, { writes: [{ id, col, to }] })); },
    inText: (from, to) => { const old = readFileSync(md, 'utf8'); assert.ok(old.includes(from)); writeFileSync(md, old.replace(from, to)); },
    putAllBack: () => { writeFileSync(md, first.md); swap(first.book); },
    files: () => Object.fromEntries(readdirSync(dir).sort().map(n => [n, readFileSync(join(dir, n)).toString('base64')])),
    done: () => rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  };
}

async function realProgram() {
  const p = project(), out = [], kid = spawn(process.execPath, [PROGRAM, '--here', p.dir], { env, windowsHide: true }); let text = '';
  const ended = new Promise(r => kid.once('exit', r));
  for (const s of [kid.stdout, kid.stderr]) s.setEncoding('utf8').on('data', d => { text += d; });
  /* Waits for a line that wasn't there before this step. */
  const says = async (what, ms = 20000) => { const from = text.length, end = Date.now() + ms; while (Date.now() < end) { const m = what.exec(text.slice(from)); if (m) return m[0]; await wait(50); } throw Error(`Never said ${what}. It said:\n${text}`); };
  try {
    await says(/All matched[\s\S]*Watching/); pass('starts, shows its icon and finds the sample matched');

    let hears = says(/Yellow +Risks\.md: .*/), before; await p.inExcel('R-01', 'Owner', 'Sam'); before = p.files(); const step = await hears;
    assert.match(step, /Plan\.md\.xlsx has changed, so this file is out of date/); out.push(step); pass('an out-of-step file');
    assert.deepEqual(p.files(), before); hears = says(/All matched/); p.putAllBack(); await hears;

    hears = says(/Red +Risks\.md: .*/); p.inText('**Status:** Late', '**Status:** Finished'); before = p.files(); const rule = await hears;
    assert.match(rule, /“Finished” isn.t allowed in “Status”.*It hasn’t gone into the workbook/); out.push(rule); pass('an edit that breaks a rule');
    assert.deepEqual(p.files(), before); hears = says(/All matched/); p.putAllBack(); await hears;

    hears = says(/Red +Risks\.md: .*/); p.inText('**Status:** Late', '**Status:** Done'); await p.inExcel('R-01', 'Status', 'On track'); before = p.files(); const both = await hears;
    assert.match(both, /changed “Status” in R-01\. This file says “Done” and the workbook says “On track”\. Neither has been used/); out.push(both); pass('a conflict');
    await wait(500); assert.deepEqual(p.files(), before); pass('no file was added, changed or removed by the watcher');

    const shown = (text.match(/Shown by Windows: Risks\.md/g) || []).length;
    if (shown) pass(`Windows reported showing ${shown} of the 3 notifications`); else console.log('  – Windows didn’t report showing the notifications. Do not disturb may be on.');

    const stop = spawn(process.execPath, [PROGRAM, '--stop'], { env, windowsHide: true }); await new Promise(r => stop.once('exit', r));
    assert.equal(await Promise.race([ended, wait(8000).then(() => 'still running')]), 0); pass('--stop closes it and its icon');
  } finally { kid.kill(); await wait(200); p.done(); }
  return out;
}

async function changesOnlyWhenAsked() {
  const p = project(), q = project(); let heard = []; const w = new Watcher({ quiet: 200, onChange: (all, news) => heard.push(...news) }), s = new Watcher({ quiet: 200 });
  try {
    await w.add(p.dir); assert.equal(w.count, 1);
    p.inText('**Status:** Late', '**Status:** Finished'); await w.lookAll(); await w.lookAll();
    assert.equal(heard.length, 1); pass('says the same thing once, not every time it looks');
    assert.ok(brief(heard[0]).length <= 200 && brief(heard[0]).endsWith('It hasn’t gone into the workbook.'));
    const said = await w.putBack(w.issues[0].key), left = readdirSync(p.dir), kept = left.find(n => /^Risks\.edited .*\.txt$/.test(n));
    assert.match(said, /agreed text again/); assert.deepEqual(readFileSync(p.md), p.first.md); assert.ok(readFileSync(join(p.dir, kept), 'utf8').includes('Finished')); assert.deepEqual(readFileSync(p.book), p.first.book); assert.equal(w.issues.length, 0);
    pass('putting an edit back restores the agreed text, keeps the edited text beside it and leaves the workbook alone');

    cpSync(p.book, join(p.dir, 'Plan - Copy.md.xlsx')); writeFileSync(join(p.dir, 'Broken.md.xlsx'), 'not a workbook'); for (let i = 0; i < 4; i++) await w.lookAll();
    assert.deepEqual(w.issues.map(i => i.label), ['Broken.md.xlsx']); assert.equal(w.count, 1); pass('ignores a copy of a workbook, and says when a workbook can’t be read');

    await s.add(q.dir); await q.inExcel('R-01', 'Owner', 'Sam'); await s.lookAll(); assert.equal(s.issues[0].state, 'sheet'); assert.deepEqual(readFileSync(q.md), q.first.md);
    await s.setSyncing(true); assert.equal(s.issues.length, 0); assert.match(readFileSync(q.md, 'utf8'), /\*\*Owner:\*\* Sam/); pass('updates the Markdown from Excel only after syncing is turned on');
  } finally { w.close(); s.close(); p.done(); q.done(); }
}

console.log('Checking the watcher. A few notifications will appear.');
const results = await Promise.allSettled([realProgram(), changesOnlyWhenAsked()]), failed = results.filter(r => r.status === 'rejected');
for (const f of failed) console.error(`\n  ✗ ${f.reason.message}`);
if (results[0].value) console.log(`\nWhat it said:\n${results[0].value.map(l => `  ${l}`).join('\n')}`);
console.log(failed.length ? '\nSomething failed.' : '\nAll good.'); process.exit(failed.length ? 1 : 0);
