---
title: Use it in your own app
nav: JavaScript
description: Read, check and edit linked files from JavaScript. The engine is free and has no dependencies.
---

```bash
npm install sheetmd
```

The engine is plain JavaScript with no dependencies. It works in Node.js 20 or newer, and in a browser.

## Read the text in a workbook

```js
import { readFile } from 'node:fs/promises';
import { extractWorkbook } from 'sheetmd';

const book = await extractWorkbook(await readFile('Budget.md.xlsx'));

console.log(book.links[0].markdown);   // the text
console.log(book.links[0].rows);       // the rows, as objects
console.log(book.history);             // what changed, and who changed it
console.log(book.integrity.ok);        // false if the history was altered
```

## Read a text file

```js
import { parse } from 'sheetmd';

const { model } = parse(text);

console.log(model.columns);
console.log(model.rows[1]);   // { ID: 'B-02', Item: 'Cool room', Status: 'Late', … }
```

## Check an edit

`check` compares the text before and after, and lists each broken rule:

```js
import { check } from 'sheetmd';

const result = check(before, after);

if (!result.ok) console.log(result.problems[0]);
// { code: 'not-in-list', line: 21, id: 'B-02', col: 'Status',
//   message: '“Nope” isn't allowed in “Status”. Use one of: On track, Late, Done.' }
```

## How much to support

| Level | Your app can |
| --- | --- |
| **1: read** | Get the text and its history out of a workbook |
| **2: suggest** | Check an edit against the rules, and queue it for a person |
| **3: keep both matched** | Compare the files, and update the workbook without harming it |

Support as much as suits your app. You can also build it in another language from [the spec](../spec/SPEC.md).

> [!NOTE]
> The function names can still change before version 1. Pin the version you build with.
