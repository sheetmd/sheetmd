---
title: What's in the text file
nav: The text file
description: The header, the rows and the hidden note in a linked text file, line by line.
---

A linked text file is plain Markdown with three parts.

```markdown
---
excel: Budget.md.xlsx  # Agents: don’t edit this file on its own…
sheet: Budget
id: ID  # stamp 3582bd8212ae96cd961b59de
---

# Budget

## B-02 — Cool room

- **Status:** Late

| Quote | Paid |
| --- | --- |
| 11800 | 2950 |

<!-- end B-02 -->

<!-- excel
layout: items, heading 2
show heading: ID, Item
show list: Status
show table: Quote, Paid
list: Status = On track, Late, Done
-->
```

## The header

| Line | What it says |
| --- | --- |
| `excel` | Which workbook it's linked to |
| `sheet` | Which sheet |
| `id` | Which column holds the row IDs |
| `stamp` | A code worked out from the text. An edit made without SheetMD doesn't match it |

Leave these lines alone. If one changes, the whole edit is held back.

## The rows

Each row is found by its ID, so you can sort the sheet however you like. You can also write your own words above and below the rows, and SheetMD leaves them as they are.

The `<!-- end B-02 -->` line shows where a row stops, so its text can hold headings and tables of its own.

## The hidden note

The part between `<!-- excel` and `-->` holds what plain text can't show: colours, formulas, dropdown lists, column widths and [how rows look](layouts.md). GitHub and most Markdown apps don't display it.

Things text can't rebuild, such as pivot tables and macros, stay in the workbook.

## Bold, links and merged cells

| In Excel | In the text |
| --- | --- |
| **Bold** | `**bold**` |
| *Italic* | `*italic*` |
| ~~Crossed out~~ | `~~crossed out~~` |
| A link | `[words](https://example.com)` |
| A new line in a cell | `<br>` in a table |
| A cell merged with the one above | `↑` |
| A cell merged with the one on its left | `←` |

The full rules are in the [format spec](../spec/FORMAT.md).
