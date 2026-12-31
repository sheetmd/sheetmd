---
title: Choose how rows look
nav: How rows look
description: Write a sheet as a table, or as a document with a heading for each row.
---

A sheet can be written two ways. Pick one when you link it in the [browser editor](browser-editor.md). Every row keeps its ID in both.

## As a table

Best for short values. It looks like the sheet.

```markdown
| ID   | Item             | Status   |
| ---- | ---------------- | -------- |
| B-01 | Espresso machine | On track |
| B-02 | Cool room        | Late     |
```

## As a document

Best for long notes. Each row gets its own heading, and you choose where each column goes.

```markdown
## B-02 — Cool room

- **Status:** Late

The door seal has to be replaced before the inspection.
```

The command line picks a layout for you, based on what's in the sheet.

## What each column can be

| Kind | How it's written |
| --- | --- |
| `heading` | Part of the row's heading |
| `list` | A line such as `- **Status:** Late` |
| `text` | Ordinary paragraphs |
| `section` | A smaller heading with the text under it |
| `table` | A small table, for numbers that belong together |
| `collapsed` | Hidden until someone opens it |
| `hidden` | Kept in the spreadsheet, and left out of the text |

These choices are saved in the hidden note at the end of the text file. Change them in the editor, not by hand, because a hand edit there is held back. The full list is in the [template spec](../spec/TEMPLATE.md).
