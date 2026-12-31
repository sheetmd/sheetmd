---
title: What works today
description: What SheetMD can and can't do in this version, and where it runs.
---

This is SheetMD 0.5, a working draft. Keep a copy of any workbook before you link it.

| Works today | Not yet |
| --- | --- |
| Linking a sheet and making its text file | Updating a workbook while it's open in Excel |
| Holding back an edit that breaks a rule | Going back to an old version with one click |
| AI suggestions, with a name on each one | Sending a clean copy without the history |
| Accepting or turning down a change | Joining two copies of a workbook without Git |
| Stopping a Git commit, push or pull request | The name `Budget.sheet.md` from the command line |
| Joining two Git branches, row by row | Joining two versions of a locked file |
| Editing beside an AI, at a [private link](private-link.md) | Saving a reading password on Mac or Linux |
| Experimental: [locking files with a password](passwords.md) | |

## Where it runs

| Where | State |
| --- | --- |
| Web browser | Ready |
| Command line on Windows | Ready. This is where it's built and tested |
| Command line on Mac and Linux | Should work, but isn't tested |
| Excel add-in | Coming, from Ergoswift. A basic version will be free, and a premium one with an editor will be paid. You don't need either |
| VS Code, Obsidian, Google Sheets, LibreOffice, Python | [Help wanted](contribute.md) |

## Limits

- A sheet needs a column of unique IDs before you can link it.
- Rows are only deleted in Excel, and formulas are only changed in Excel.
- One cell can hold 32,767 characters, which is Excel's own limit.
- A workbook saved by another program sometimes has to be opened and saved in Excel once.
