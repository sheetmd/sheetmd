/* Comments, saved views and reviews, kept inside the workbook. */
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { NOTES, notesIn, withNotes, onlyNotes, joinNotes } from '../core/notes.mjs'; import { Book, patch, readKept } from '../core/xlsx.mjs'; import { Zip } from '../core/zip.mjs'; import { Store, newSession } from '../core/history.mjs'; import { FileHost, MemFs } from '../core/files.mjs'; import { mergeBooks } from '../core/branches.mjs'; import { dress } from '../core/vault.mjs'; import * as P from '../core/project.mjs';

const plan = new Uint8Array(readFileSync(new URL('../examples/project/Plan.md.xlsx', import.meta.url))), said = (...c) => JSON.stringify({ comments: c.map(([id, text]) => ({ id, text })) }), words = t => JSON.parse(t).comments.map(c => c.text).sort();

test('a comment goes in and comes out, and the agreed text and history stay as they were', async () => {
  const b = await withNotes(plan, { 'comments.json': said(['a', 'Why?']) }); assert.deepEqual(words((await notesIn(b))['comments.json']), ['Why?']); const was = await readKept(Zip.read(plan)), now = await readKept(Zip.read(b)); delete now['comments.json']; assert.deepEqual(now, was);
  assert.equal(await withNotes(b, await notesIn(b)), b, 'nothing to do gives back the very same bytes'); assert.deepEqual(await notesIn(await withNotes(b, {})), {}); const h = new FileHost(new MemFs({ 'Plan.md.xlsx': b })), e = await h.open('Plan.md.xlsx'); assert.ok(e.links.length);
  e.moved = true; await h.commit(e); assert.deepEqual(words((await notesIn(await h.fs.read('Plan.md.xlsx')))['comments.json']), ['Why?'], 'the engine carries them along');
});
test('a change of notes is told apart from a change of values', async () => {
  const b = await withNotes(plan, { 'comments.json': said(['a', 'Why?']) }), c = await withNotes(b, { 'views.json': '{}' }); assert.equal(await onlyNotes(plan, b), true); assert.equal(await onlyNotes(b, c), true); const book = await Book.open(b), s = await book.sheet('Risks'), d = await patch(book, s, { writes: [{ id: 'R-01', col: 'Owner', to: 'Sam' }] }); assert.equal(await onlyNotes(b, d), false); assert.equal(await onlyNotes(b, new Uint8Array(3)), false);
});
test('two branches keep each other’s comments, and a deleted one stays deleted', () => {
  const s = x => new Store(x), o = s({ 'comments.json': said(['a', 'one'], ['b', 'two']) }), A = s({ 'comments.json': said(['a', 'one'], ['b', 'two'], ['c', 'ours']) }), B = s({ 'comments.json': said(['b', 'two, settled'], ['d', 'theirs']) });
  assert.deepEqual(words(joinNotes(o, A, B)['comments.json']), ['ours', 'theirs', 'two, settled']); assert.deepEqual(joinNotes(s({}), s({}), s({})), {}); assert.deepEqual(Object.keys(joinNotes(s({}), s({}), B)), ['comments.json']); assert.equal(NOTES.length, 3);
});
test('a Git merge of the workbook brings both sides’ comments', async () => {
  const path = 'Plan.md.xlsx', h = new FileHost(new MemFs({ [path]: plan })), e = await h.open(path), texts = {}; for (const l of P.project(e.store).links) texts[l.md] = await dress(P.accepted(e.store, l).text); const side = async c => ({ bytes: await withNotes(plan, { 'comments.json': said(c) }), texts });
  const r = await mergeBooks({ path, base: { bytes: plan, texts }, ours: await side(['a', 'ours']), theirs: await side(['b', 'theirs']), session: newSession({ author: { id: '', name: 'Sam' } }) }); assert.ok(r.ok, r.why); assert.deepEqual(words((await notesIn(r.bytes))['comments.json']), ['ours', 'theirs']);
});
