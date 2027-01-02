---
title: Open a workbook beside your AI
nav: Private link
description: Open the real workbook from your own computer, edit it, and accept or reject what an AI suggests as it arrives.
---

A private link opens your workbook in the SheetMD editor, from your own computer. No website is involved, and nothing is uploaded. You need SheetMD 0.4 or newer.

Ask your AI to “open Budget.md.xlsx”, or run this yourself:

```bash
npx sheetmd open Budget.md.xlsx
```

It gives you a link. Open it in Claude Desktop's side panel, or in any browser on the same computer.

## What you see

The spreadsheet is on top, with its text underneath. Each has a header bar that never goes away. Its arrow folds that editor up, so the other one gets the whole panel.

- **Save** changes the real files, both together or neither.
- **The number on the text's header** is how many suggestions are waiting. Press it to go to the next one, then press ✓ or ✗.
- **The gear** has the toolbar, the history, and your name.

Suggestions appear as your AI makes them. You don't need to open the file again.

## Looking closer

- **Before, After and Both** on each header show either side of the waiting changes, or the two together.
- **A changed cell** has two small buttons beside it when you select it. They show the old and new values for that row or column only.
- **Accept or reject all** decides every change on this sheet, or everything still left.
- **Finish review** saves, then hands your decisions, comments and message back. `sheetmd review Budget.md.xlsx` prints them, and an AI agent can wait for them with `--wait`.
- **Submitted and Final** under the editors compare what you were handed with what you've accepted and rejected.
- **The arrows on the column headings** filter rows. **The bookmark** saves a filter as a view. Once you pick a saved view, each press of the bookmark goes to the next one, then back to all rows.
- **The eye** shows rows as columns, or as stacked records.
- **The lock** makes both editors read only. You can still comment.
- **The speech bubble** comments on a cell, a change, a line of text or words you've highlighted. A comment accepts and rejects nothing.
- **The arrow out of a box** opens one editor in its own window.

In a narrow pane, some of these are under the gear.

## Comments

Comments are saved inside the workbook, and `sheetmd comments Budget.md.xlsx` lists them for you or your AI. Anyone you give the workbook to can read them. Close the workbook in Excel before you comment, because it can't be saved while Excel has it open.

Where the branch has an open pull request and GitHub's `gh` program is signed in, a comment also has a button to post it there. You see the exact words first, and nothing is posted until you press it.

## Who can open it

- The link only works on the computer that made it, and it's hard to guess. Don't share it.
- It reaches that workbook and its text files. Nothing else in the folder.
- Changes you haven't saved wait in one hidden file beside the workbook, so they aren't lost if the page is shut. Next time, it asks if you want them back. A locked workbook has no such file, because it would be readable.
- It closes 10 minutes after you shut the page. To close every link now, run `npx sheetmd open --stop`.

> [!WARNING]
> What your AI reads from the workbook still goes to that AI's service. An AI that can control your browser could also press ✓ itself. SheetMD's instructions tell it not to, but can't stop it.

## If the workbook is locked

The page asks for the workbook password first. Type it in your own browser, never in one an AI is using. This needs version 0.5 or newer. See [Lock files with a password](passwords.md).

## If Excel has it open

You can look and type, but you can't save until the workbook is closed in Excel. Your changes stay on the page until then.
