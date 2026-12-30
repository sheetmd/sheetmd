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

Run `npm run preview` in the main folder to open the site locally with the same security policy it has online.

## What's in `src/`

| File | What it does |
| --- | --- |
| `app.mjs` | The page: file explorer, changes, history, profiles, dialogs |
| `work.mjs` | Opens, saves, links and matches files, one job at a time |
| `link.mjs` | One linked sheet: what's agreed, what's waiting, what's wrong |
| `setup.mjs` | The step-by-step guide for linking two files the first time |
| `arrange.mjs` | How each row is written in the text, and what each column may hold |
| `outside.mjs` | The “Edit without SheetMD” examples: edits written straight to a file, the way another program would |
| `sheet.mjs` | The spreadsheet, built on Univer |
| `text.mjs` | The text editor, built on CodeMirror |
| `xlsx.mjs`, `shift.mjs` | Opens and saves `.xlsx` without losing what the spreadsheet can't show |
| `vfs.mjs` | The files kept in the browser, and edits that aren't saved yet |
| `ui.mjs` | Menus, dialogs, icons and profile circles |
| `sample.mjs` | The sample project |

The rules for linking and checking live in [`core/`](../core/), which the editor imports and doesn't change.

Each editor has a SheetMD switch. On, it runs the engine. Off, it's an ordinary editor that saves its own file and nothing else, which is how to see what happens when someone edits without SheetMD.

## Made with

[Univer](https://github.com/dream-num/univer) (Apache-2.0) and [CodeMirror](https://codemirror.net) (MIT). The build lists every package and its licence in `site/editor/licences.txt`.
