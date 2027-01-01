---
title: Fix a problem
description: What SheetMD's messages mean, and what to do about each one.
---

Run `npx sheetmd status` first. It shows each linked pair, with a mark at the start of the line.

## What the marks mean

| Mark | Message | What to do |
| --- | --- | --- |
| ✓ | Matched | Nothing |
| ← | Excel changed | `npx sheetmd sync` |
| → | A change in the Markdown is waiting for a person | [Accept it or turn it down](making-changes.md#accept-or-turn-down-a-change) |
| ↔ | Both changed | `npx sheetmd accept` keeps both, because they're in different cells |
| ! | Both changed the same thing | [Pick one](making-changes.md#when-both-changed-the-same-cell) |
| ! | Edited on its own | Someone changed the text in another program. Accept it or turn it down |
| ! | Markdown change on hold | The text breaks a rule. See below |
| ? | Markdown file not found | [Get the text file back](#the-text-file-is-missing) |

## “Held back”

The edit breaks one of the sheet's rules, so none of it is used. The message gives the line and the reason. Fix that line and hand it in again with `submit`, or go back with `restore`.

| Message | What it means |
| --- | --- |
| “Finished” isn't allowed in “Status” | The cell has a dropdown. Use one of its choices |
| B-03 was removed | Rows are only deleted in Excel. Put it back, or use `restore` |
| “Total” is worked out by a formula | Change the cells the formula uses instead |
| This row has 6 cells and the table has 5 columns | A `\|` inside a cell has to be written `\\|` |
| The “excel” line at the top changed | The first lines link the file to its workbook. Use `restore` |
| This file still has unfinished merge marks from Git | [Join the branches](git.md#join-two-branches) |

## “Budget.md.xlsx is open in Excel”

SheetMD can't save a workbook that Excel has open. Close it there and try again.

If it isn't open, look for a file starting with `~$` in the same folder. Excel leaves one behind if it crashes, and you can delete it once Excel is closed.

## “This sheet needs a column of unique IDs”

Each row needs a value that no other row has. Add a column called ID, fill it in, save the workbook, then link the sheet.

## “This workbook can’t be found”, when linking

Check the workbook's name and the folder you're in. If you've already linked it, its name now ends in `.md.xlsx`.

## The text file is missing

The workbook has a copy. This puts it back:

```bash
npx sheetmd extract Budget.md.xlsx --out .
```

## “…is linked to Budget.md.xlsx, which can’t be found”

The workbook was renamed or moved. Give it back its old name, and keep it in the same folder as the text.

## Messages about a password

| Message | What to do |
| --- | --- |
| … should be locked, but its password has been removed | Put the password back in Excel, or run `npx sheetmd lock Budget.md.xlsx` |
| … and … weren't saved together | Someone saved the workbook in Excel. Run `npx sheetmd sync` and type the workbook password |
| … holds readable contents of … | Take that file out of Git, then move or delete it |
| The suggestion was made on a different version of the agreed text | Take it back with `restore`, then make it again |
| The agreed text isn't what the workbook holds | Someone who has the reading password may have changed it. `npx sheetmd lock Budget.md.xlsx` writes it again from the workbook |
| A person has to do it | Run the command yourself, in a terminal. An agent can't type a password |

[Lock files with a password](passwords.md) explains the rest.

## Git stopped my commit

That message lists its own fixes. [Use it with Git](git.md#when-it-stops-you) explains each one.

If it says SheetMD *couldn't check*, the check itself failed. Add `--no-verify` to go ahead without it, and [tell us what it said](https://github.com/sheetmd/sheetmd/issues/new).

## Git isn't checking my commits

Run `npx sheetmd git` to see whether it's on. Some Git apps bring their own older Git, which ignores the setting for the whole computer. In that case, run this inside the repository:

```bash
npx sheetmd git on --here
```

## Something else

[Ask on GitHub](https://github.com/sheetmd/sheetmd/issues/new). Tell us the command you ran and what it printed.
