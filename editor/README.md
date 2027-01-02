# SheetMD browser editor

A spreadsheet and a text editor side by side, with a file explorer, running the SheetMD engine in the page. It's published at [sheetmd.org/editor](https://sheetmd.org/editor/).

Files stay in the visitor's browser (IndexedDB). The page can't connect to anything: its security policy is in [`site/_headers`](../site/_headers).

## Build

```bash
cd editor
npm install
node build.mjs         # everything, into ../site/editor
node build.mjs app     # only the app, which is quicker
node --test tests/*.test.mjs
```

Run `npm run preview` in the main folder to open the site locally with the same security policy it has online. `/editor/#guide` starts the guide, and `/editor/#sample` opens the finished sample.

## What's in `src/`

| File | What it does |
| --- | --- |
| `app.mjs` | The page: file explorer, changes, history, profiles, dialogs |
| `work.mjs` | Opens, saves, links and matches files, one job at a time |
| `link.mjs` | One linked sheet: what's agreed, what's waiting, what's wrong |
| `setup.mjs`, `linking.css` | The window for linking files, in numbered steps: a text file from a sheet, or one workbook from several text files |
| `steps.mjs` | The numbered steps themselves, one open at a time |
| `arrange.mjs` | Which columns go in, how each row is written in the text, and the Output panel |
| `book.mjs` | New workbooks with several sheets, and new IDs for rows that have none |
| `guide.mjs`, `guide.css`, `guide/` | The guide for newcomers, and the files in its pretend project |
| `outside.mjs` | The “Try a scenario” examples: edits written straight to a file, the way another program would |
| `sheet.mjs` | The spreadsheet, built on Univer |
| `review.mjs` | The private link’s review bar: one waiting change at a time, word by word, with Accept and Reject |
| `views.mjs` | The private link’s saved views and saved text layouts, kept in `<name>.views.json` beside the workbook |
| `flip.mjs` | The private link’s other layouts: rows as columns and stacked records |
| `notes.mjs` | The private link’s comments, kept in `<name>.comments.json` beside the workbook |
| `submitted.mjs` | What was handed in for review, kept in `<name>.review.json` beside the workbook |
| `overlay.mjs` | Filter arrows and comment marks drawn over the spreadsheet’s cells |
| `text.mjs` | The text editor, built on CodeMirror |
| `xlsx.mjs`, `shift.mjs` | Opens and saves `.xlsx` without losing what the spreadsheet can't show |
| `vfs.mjs` | The files kept in the browser, and edits that aren't saved yet |
| `ui.mjs` | Menus, dialogs, icons and profile circles |
| `sample.mjs` | The sample project |

The rules for linking and checking live in [`core/`](../core/), which the editor imports and doesn't change.

Rules for what a cell can hold are set in the spreadsheet with its own data validation, and saved in the Excel file. They aren't part of linking. A dropdown also limits what can go in the linked text.

Each editor has a SheetMD switch. On, it runs the engine. Off, it's an ordinary editor that saves its own file and nothing else, which is how to see what happens when someone edits without SheetMD.

## Made with

[Univer](https://github.com/dream-num/univer) (Apache-2.0) and [CodeMirror](https://codemirror.net) (MIT). The build lists every package and its licence in `site/editor/licences.txt`.
