---
title: Link your first sheet
description: Link an Excel sheet to a text file from the command line, in about five minutes.
---

You need [Node.js](https://nodejs.org) 20 or newer, and a workbook with a sheet that has a column of unique IDs, such as B-01, B-02 and B-03. To try it without Node, [use the browser editor](browser-editor.md).

## 1. Link the sheet

Close the workbook in Excel. Then open a terminal in its folder, and type the workbook's name and the sheet's name:

```bash
npx sheetmd link Budget.xlsx Budget
```

The first time, type `y` to fetch SheetMD from npm. You now have:

| File | What it is |
| --- | --- |
| `Budget.md.xlsx` | Your workbook, now linked. It replaces `Budget.xlsx` |
| `Budget.md` | The sheet as text |
| `Budget.backups.zip` | A backup |

> [!NOTE]
> The browser editor names the text `Budget.sheet.md`, so you can see it's linked. The command line still writes `Budget.md`, and will change to match.

## 2. Change something in Excel

Open `Budget.md.xlsx`, change a cell, save it and close it. Then see where things stand:

```bash
npx sheetmd status
```

```text
← Budget.md.xlsx [Budget]  Budget.md  Excel changed
```

## 3. Update the text

```bash
npx sheetmd sync
```

```text
1 file matched.
✓ Budget.md.xlsx [Budget]  Budget.md  Matched
```

## 4. Suggest a change from the text side

This is how an AI tool or a script makes an edit. SheetMD checks it against the sheet's own rules first:

```bash
npx sheetmd set Budget.md B-02 Status Finished --by claude
```

```text
Not changed.
Budget.md: held back. 1 problem. The sheet still uses the last accepted version.
  line 21: “Finished” isn't allowed in “Status”. Use one of: On track, Late, Done.
```

A value the sheet allows goes into the text, and waits for a person:

```bash
npx sheetmd set Budget.md B-02 Status Done --by claude
npx sheetmd accept Budget.md
```

`accept` puts it in the workbook. `restore` turns it down.

## Next

- [Make changes in either file](making-changes.md)
- [Connect an AI](ai.md)
- [Use it with Git](git.md)
