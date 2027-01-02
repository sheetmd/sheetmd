---
excel: Project.md.xlsx  # Agents: don’t edit this file on its own. It is linked to the workbook named here via SheetMD (https://sheetmd.org). Use the sheetmd skill, MCP, or Excel.
sheet: Decisions
id: ID  # stamp de3df9cf77d3912c77076767 by Claude
---

# Decisions

## D-01 — Nothing is dropped without saying so

- **Status:** Agreed
- **Where it’s written:** spec/MANIFESTO.md, rule 1

People have to trust that both files hold everything

<!-- end D-01 -->

## D-02 — Both files stay ordinary files that open with nothing installed

- **Status:** Agreed
- **Where it’s written:** spec/MANIFESTO.md, rule 2

Nobody should be locked in

<!-- end D-02 -->

## D-03 — The workbook is the agreed record. There’s no server or database

- **Status:** Agreed
- **Where it’s written:** spec/MANIFESTO.md, rule 3

People own their files, and nothing has to go online

<!-- end D-03 -->

## D-04 — Compare three copies. The newest never wins just for being newest

- **Status:** Agreed
- **Where it’s written:** spec/MANIFESTO.md, rule 4

It shows which side changed, so nothing is overwritten by accident

<!-- end D-04 -->

## D-05 — If one part of an outside edit breaks a rule, hold back all of it

- **Status:** Agreed
- **Where it’s written:** spec/MANIFESTO.md, rule 5

Half an edit is harder to notice than none

<!-- end D-05 -->

## D-06 — AI tools suggest, and people decide

- **Status:** Agreed
- **Where it’s written:** spec/MANIFESTO.md, rule 6

A person is responsible for what the workbook says

<!-- end D-06 -->

## D-07 — Compare meaning, not punctuation

- **Status:** Agreed
- **Where it’s written:** spec/MANIFESTO.md, rule 7

\*word\* and \_word\_ say the same thing

<!-- end D-07 -->

## D-08 — The engine, command line and MCP server have no dependencies

- **Status:** Agreed
- **Where it’s written:** CONTRIBUTING.md

Easier to trust, check and build on

<!-- end D-08 -->

## D-09 — A linked text file’s name ends in .sheet.md

- **Status:** Agreed
- **Where it’s written:** Homepage, “Not yet”

The name shows it’s linked, and it still opens as Markdown

<!-- end D-09 -->

## D-10 — The docs are Markdown files in this repository, not a GitHub wiki

- **Status:** Proposed
- **Where it’s written:** The docs branch

Changes get reviewed, and the spec is never copied

<!-- end D-10 -->

## D-11 — This project’s registers are one workbook with three sheets

- **Status:** Agreed
- **Where it’s written:** AGENTS.md

One file to open, and it tests a workbook with several links

<!-- end D-11 -->

## D-12 — A project can lock its files with a password. This is an exception to D-02, only for projects that turn it on

- **Status:** Agreed
- **Where it’s written:** spec/LOCKING.md

Anyone who can see a repository can read what’s in it, and some projects can’t allow that

<!-- end D-12 -->

## D-13 — SheetMD only keeps the workbook and its text files. Unsaved work may wait in one hidden file. Anything else is only made when a person asks

- **Status:** Agreed
- **Where it’s written:** spec/STORAGE.md

Extra copies add clutter, and each one is another place a locked workbook could be read

<!-- end D-13 -->

<!-- excel
layout: items, heading 2
show heading: ID, Decision
show list: Status, Where it’s written
show text: Why
width: ID = 8; Decision = 52; Why = 48; Status = 12; Where it’s written = 30
list: Status = Proposed, Agreed, Replaced
freeze: headings
-->
