/* The docs on the site come from docs/ and spec/. These stop them going stale. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { build, stale, render } from '../scripts/docs.mjs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('every link, heading link and picture in the docs leads somewhere', () => assert.deepEqual(build().faults, []));

test('site/docs/ is up to date (if not, run: npm run docs)', () => assert.deepEqual(stale(), []));

test('every page in docs/ is in the menu', () => {
  const listed = JSON.parse(read('docs/nav.json')).flatMap(g => g.pages), here = readdirSync(new URL('../docs/', import.meta.url)).filter(f => f.endsWith('.md'));
  assert.deepEqual(here.filter(f => !listed.includes(f)), []);
});

test('every command is in the docs, and the docs name no command that isn’t there', () => {
  const page = read('docs/commands.md'), known = new Set(), help = /const HELP = `([\s\S]*?)`;/.exec(read('cli/sheetmd.mjs'))[1];
  for (const l of help.split('\n')) { const m = /^ {2}((?:git )?[a-z]+)(?: \| ([a-z]+))?/.exec(l); if (m) { known.add(m[1]); if (m[2]) known.add(m[2]); } }
  assert.ok(known.size > 20, 'the help text could be read');
  for (const c of known) assert.ok(page.includes(`\`sheetmd ${c}`), `“sheetmd ${c}” isn’t in docs/commands.md`);
  for (const f of readdirSync(new URL('../docs/', import.meta.url)).filter(f => f.endsWith('.md'))) for (const [, c] of read(`docs/${f}`).matchAll(/(?:npx |`)sheetmd ((?:git )?[a-z]+)/g)) assert.ok(known.has(c) || c === 'git', `${f} mentions “sheetmd ${c}”`);
});

test('text from a page can’t become markup', () => {
  const { html } = render('Hello <script>alert(1)</script> `<b>` [x](https://example.com/"onclick="y)\n\n| a |\n| --- |\n| <img src=x> |');
  assert.ok(!/<script|<img|<b>|"onclick/.test(html), html);
});
