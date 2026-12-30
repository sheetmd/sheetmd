---
title: Make changes in either file
nav: Make changes
description: What happens when you edit the workbook, the text, or both, and how to sort out a clash.
---

SheetMD compares three copies: the spreadsheet, the text, and the last copy both agreed on. That shows which side changed, so it never has to guess.

![The spreadsheet says Done. The last agreed copy and the text say Late. So only the spreadsheet changed, and the text is updated.](img/compare.svg)

| What changed | What happens |
| --- | --- |
| Only the spreadsheet | `sync` updates the text |
| Only the text | It waits for a person to accept it |
| Both, in different cells | Both changes are kept, once a person accepts the text's |
| Both, in the same cell | You see both values and pick one |

## Edit in Excel

Work as you always do, then save and close the workbook, and run:

```bash
npx sheetmd sync
```

SheetMD can't update a workbook while it's open in Excel yet.

## Edit the text

Use a tool that knows SheetMD, so the change is checked and signed:

```bash
npx sheetmd show Budget.sheet.md B-02
npx sheetmd set Budget.sheet.md B-02 Status "Done" --by Priya
npx sheetmd add Budget.sheet.md Item="Lights" Quote=900 --by Priya
```

Already edited it in a plain text editor? Hand that edit in, and it's checked the same way:

```bash
npx sheetmd submit Budget.sheet.md --by Priya
```

## Accept or turn down a change

```bash
npx sheetmd accept Budget.sheet.md
npx sheetmd restore Budget.sheet.md
```

`accept` puts the text's change in the workbook. `restore` goes back to the agreed text, and keeps the edited copy beside it.

## When both changed the same cell

`status` says **Both changed the same thing**. Say which to keep:

```bash
npx sheetmd accept Budget.sheet.md --take workbook
npx sheetmd accept Budget.sheet.md --take text
```

## What only Excel can do

- **Delete a row.** Text that's missing a row is held back, so a slip can't lose data.
- **Change a formula.** Text that starts with `=` stays as plain text.
- **Add or remove a column.**
