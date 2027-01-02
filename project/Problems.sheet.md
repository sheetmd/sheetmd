---
excel: Project.md.xlsx  # Agents: don’t edit this file on its own. It is linked to the workbook named here via SheetMD (https://sheetmd.org). Use the sheetmd skill, MCP, or Excel.
sheet: Problems
id: ID  # stamp fa19333b3ebb7d100976a167 by Claude
---

# Problems

## P-01 — If a workbook is renamed outside SheetMD, status still says “Matched”, and check says nothing

- **Area:** Command line
- **Status:** Open
- **Fixed in:**

Give the workbook its old name back

<!-- end P-01 -->

## P-02 — restore can’t bring back a deleted text file

- **Area:** Command line
- **Status:** Open
- **Fixed in:**

Run: sheetmd extract Budget.md.xlsx --out .

<!-- end P-02 -->

## P-03 — Each accepted change records the name of the computer, which anyone with the workbook can read

- **Area:** Engine
- **Status:** Fixed
- **Fixed in:** 0.4.0. History written before that keeps the name

Know this before you share or publish a linked workbook

<!-- end P-03 -->

## P-04 — A hidden column loses its width

- **Area:** Engine
- **Status:** Fixed
- **Fixed in:** 0.3.0. The browser editor and viewer need T-06

<!-- end P-04 -->

## P-05 — Excel won’t open a workbook after a row above a formula is deleted from it

- **Area:** Engine
- **Status:** Fixed
- **Fixed in:** 0.3.0. The browser editor and viewer need T-06

<!-- end P-05 -->

## P-06 — An AI agent’s suggestion can’t be committed until a person accepts it, so an agent working alone gets stuck

- **Area:** Git
- **Status:** Open
- **Fixed in:**

The agent shows you the suggestion, and you say yes or no

<!-- end P-06 -->

## P-07 — Linking from the command line can pick the wrong column for each row’s heading

- **Area:** Command line
- **Status:** Open
- **Fixed in:**

Link the sheet in the browser editor, which lets you choose

<!-- end P-07 -->

## P-08 — If the Git check is on for the computer and for one repository, its message appears twice

- **Area:** Git
- **Status:** Open
- **Fixed in:**

Nothing. The check still works

<!-- end P-08 -->

## P-09 — Two branches that each add a row give it the same ID, so joining them always needs a person

- **Area:** Git
- **Status:** Open
- **Fixed in:**

Run: sheetmd merge --take "T-22=both", with your row’s ID

<!-- end P-09 -->

## P-10 — status and check report success when a linked workbook can’t be opened

- **Area:** Command line
- **Status:** Open
- **Fixed in:**

Read the messages, and don’t rely on the exit code. A fix is waiting to be released

<!-- end P-10 -->

## P-11 — Two versions of a locked file can’t be joined row by row

- **Area:** Git
- **Status:** Open
- **Fixed in:**

Keep one version, then make the other’s changes again

<!-- end P-11 -->

## P-12 — Sync leaves a new Excel column out of the text, then puts the sheet on hold

- **Area:** Engine
- **Status:** Open
- **Fixed in:**

No simple fix yet. In a table, adding the column to the text by hand clears the hold, but the next accept takes it out again. Wanted: ask whether to add a new column to the text. If not, say it was left out and don’t put the sheet on hold.

<!-- end P-12 -->

## P-13 — The card for a suggestion in a long cell cut both versions off before the words that changed

- **Area:** Browser editor
- **Status:** Fixed
- **Fixed in:**

<!-- end P-13 -->

## P-14 — On a private link, a suggested new row isn’t shown in the ordinary grid until it’s accepted

- **Area:** Browser editor
- **Status:** Fixed
- **Fixed in:**

<!-- end P-14 -->

## P-15 — In an AI app's side pane, the private link can't open an editor in a second window: it takes over the pane. Close brings both editors back. Open the link in a normal browser for two windows.

- **Area:** Browser editor
- **Status:** Open
- **Fixed in:**

<!-- end P-15 -->

## P-16 — All tests still pass if core/review.mjs is replaced, so nothing tests deciding on another program's changes

- **Area:** Engine
- **Status:** Open
- **Fixed in:**

<!-- end P-16 -->

<!-- excel
layout: items, heading 2
show heading: ID, Problem
show list: Area, Status, Fixed in
show text: What to do for now
width: ID = 8; Problem = 56; Area = 16; Status = 12; What to do for now = 44; Fixed in = 30
list: Area = Engine, Command line, Git, Browser editor, Excel add-in, Website, Docs, Spec, Connectors
list: Status = Open, Fixed, Won’t fix
freeze: headings
-->
