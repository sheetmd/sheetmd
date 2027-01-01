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

## Who can open it

- The link only works on the computer that made it, and it's hard to guess. Don't share it.
- It reaches that workbook, its text files, its history and its backups. Nothing else in the folder.
- It closes 10 minutes after you shut the page. To close every link now, run `npx sheetmd open --stop`.

> [!WARNING]
> What your AI reads from the workbook still goes to that AI's service. An AI that can control your browser could also press ✓ itself. SheetMD's instructions tell it not to, but can't stop it.

## If the workbook is locked

The page asks for the workbook password first. Type it in your own browser, never in one an AI is using. This needs version 0.5 or newer. See [Lock files with a password](passwords.md).

## If Excel has it open

You can look and type, but you can't save until the workbook is closed in Excel. Your changes stay on the page until then.
