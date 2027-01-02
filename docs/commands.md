---
title: Every command
nav: Commands
description: Each SheetMD command, what it does, and its options.
---

Put `npx` in front, such as `npx sheetmd status`. Commands that take a folder use the current one if you leave it out.

> [!NOTE]
> If you linked the sheet from the command line, your text file is called `Budget.md`. Use that name in place of `Budget.sheet.md`.

## Link and match

| Command | What it does |
| --- | --- |
| `sheetmd link Budget.xlsx Budget` | Links a sheet, and renames the workbook to `Budget.md.xlsx` |
| `sheetmd status [folder]` | Shows whether each pair matches |
| `sheetmd sync [folder]` | Updates the text from the workbook. Changes in the text keep waiting |
| `sheetmd watch [folder]` | Shows the status each time a file changes. Add `--sync` to update the text as well |
| `sheetmd check [folder]` | Looks for text edited outside SheetMD, and broken rules |

## Read and suggest

| Command | What it does |
| --- | --- |
| `sheetmd show Budget.sheet.md` | Lists the columns, their rules and the rows |
| `sheetmd show Budget.sheet.md B-02` | Shows one row |
| `sheetmd set Budget.sheet.md B-02 Status "Done"` | Suggests a new value. Use `-` as the value to read it from another command |
| `sheetmd add Budget.sheet.md Item="Lights" Quote=900` | Suggests a new row, with the next free ID |
| `sheetmd open Budget.md.xlsx` | Opens the workbook in the editor, at a [private link](private-link.md) on this computer. Add `--for "Ana"` for the name on your changes, or `--stop` to close every link |
| `sheetmd review Budget.md.xlsx` | What was accepted, rejected and asked in the last finished review. Add `--wait` to wait for the next one |
| `sheetmd comments Budget.md.xlsx` | Lists what people commented at the private link. Add `--all` for resolved ones |
| `sheetmd submit Budget.sheet.md` | Hands in an edit you made in another program |

Add `--by "name"` to say whose suggestion it is. Otherwise it's signed “An agent”.

## Decide

| Command | What it does |
| --- | --- |
| `sheetmd accept Budget.sheet.md` | Puts the text's change in the workbook |
| `sheetmd accept Budget.sheet.md --take workbook` | For a clash, keeps the workbook's value. Use `--take text` for the text's |
| `sheetmd restore Budget.sheet.md` | Goes back to the agreed text, and keeps the edited copy beside it |

`accept` uses your name from Git or your computer. A script has to add `--by "name"`.

## Git

| Command | What it does |
| --- | --- |
| `sheetmd git` | Says whether the checks are on |
| `sheetmd git on` | Checks each commit and push, in every repository. Add `--here` for this repository only |
| `sheetmd git off` | Stops checking |
| `sheetmd git protect` | Adds a check to every pull request on GitHub |
| `sheetmd git check [commit]` | Checks a commit now. Add `--since <commit>` to check only what changed after it |
| `sheetmd allow Budget.sheet.md "reason"` | Lets these two versions differ |
| `sheetmd git diff Budget.sheet.md [from] [to]` | Shows which rows changed between two commits. It works on locked files too |
| `sheetmd merge` | Joins two branches after Git stops on a workbook |

[Use it with Git](git.md) explains `merge` and its choices.

## Lock with a password (experimental)

| Command | What it does |
| --- | --- |
| `sheetmd lock Budget.md.xlsx` | Puts a password on a workbook and its text files |
| `sheetmd lock Budget.md.xlsx --new-key` | Changes the reading password |
| `sheetmd lock Budget.md.xlsx --off` | Goes back to ordinary files |
| `sheetmd unlock Budget.md.xlsx` | Lets programs on this computer read the text. Add `--forget` to undo it, or `--show` to see the reading password |
| `sheetmd send Budget.sheet.md "Budget for Lee.md"` | Makes a locked copy of the text, with a password of its own |

You need version 0.5 or newer. A password can't go in a command. It's always asked for. [Lock files with a password](passwords.md) explains each one.

## Get the text out, and back up

| Command | What it does |
| --- | --- |
| `sheetmd extract Budget.md.xlsx` | Prints the text inside a workbook, and checks its history |
| `sheetmd extract Budget.md.xlsx --out folder` | Saves the text in a folder |
| `sheetmd extract Budget.md.xlsx --json` | Prints everything, for a script to read |
| `sheetmd backup Budget.md.xlsx` | Adds a copy to `Budget.backups.zip` |
| `sheetmd unpack Budget.md.xlsx` | Moves SheetMD's data out of the workbook, into a `.req` folder |
| `sheetmd pack Budget.md.xlsx` | Puts it back in the workbook |

## AI tools

| Command | What it does |
| --- | --- |
| `sheetmd mcp [folder]` | Starts the server an AI app connects to. Name one or more folders to keep it inside them |
| `sheetmd guard [folder]` | Adds instructions for coding agents |

## In a script

`status`, `sync`, `check`, `git check`, `accept` and `merge` finish with exit code 1 if something still needs a person, and 0 if all is well.
