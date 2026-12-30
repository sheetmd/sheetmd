---
title: The files you'll see
nav: The files
description: What each SheetMD file is, which ones you can delete, and which to put in Git.
---

| File | What it is | Can I delete it? | Put it in Git? |
| --- | --- | --- | --- |
| `Budget.md.xlsx` | The workbook. An ordinary Excel file, with the agreed text and history hidden inside | No, it's your data | Yes |
| `Budget.sheet.md` | One sheet as text | Yes. [The workbook has a copy](problems.md#the-text-file-is-missing) | Yes |
| `.sheetmd` | Notes about [differences someone has allowed](git.md#let-two-files-differ) | Yes, but Git checks will stop again | Yes |
| `Budget.backups.zip` | Older copies of the workbook | Yes | No |
| `Budget.history.jsonl.gz` | A second copy of the history | Yes | No |
| `Budget.edited 2026-12-31….txt` | Text you replaced with `restore` | Yes, once you've checked it | No |

`npx sheetmd git protect` tells Git to leave out the backups and the second history.

## Why the double ending?

`.md.xlsx` says a workbook has text linked to it, and `.sheet.md` says a text file belongs to a sheet. Both still open as normal, because programs only look at the last part.

> [!NOTE]
> Files linked from the command line are named `Budget.md` for now, not `Budget.sheet.md`. Everything works the same with either name.

## Moving and renaming

Move the two files together. The first lines of the text say which workbook it belongs to, so if you rename one in File Explorer, they lose each other. Give it back its old name to fix that, or do the renaming in the [browser editor](browser-editor.md), which keeps them linked.
