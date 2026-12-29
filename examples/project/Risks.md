---
excel: Plan.md.xlsx  # Agents: don’t edit this file on its own. It is linked to the workbook named here via SheetMD (https://sheetmd.org). Use the sheetmd skill, MCP, or Excel.
sheet: Risks
id: ID  # stamp 8d084c7c58a2d915987d6fe0
---

# Project Risks

Reviewed **each Monday**. Linked to `Plan.md.xlsx` via the open [SheetMD](https://sheetmd.org) protocol.

## R-01 — Slow filters on large sheets

- **Owner:** Daniel
- **Status:** Late
- **Due:** 2027-01-15

Show filtered results within **200 ms** even when merged cells and rules are active.

<!-- end R-01 -->

## R-02 — Atomic validation gate

- **Owner:** Ana
- **Status:** On track
- **Due:** 2027-01-22

Hold broken external edits atomically and return exact **line-numbered fixes** so AI agents self-correct safely.

<!-- end R-02 -->

## R-03 — Offline recipient viewer

- **Owner:** Priya
- **Status:** Done
- **Due:** 2027-01-10

Allow any layperson to inspect .md.xlsx locally in a browser with **zero uploads**.

<!-- end R-03 -->

<!-- excel
layout: items, heading 2
show heading: ID, Title
show list: Owner, Status, Due
show text: Description
check: Owner = required
check: Due = date
style head: fill #107C41, text #FFFFFF, bold
paint head: headings > all
width: ID = 7; Title = 31; Owner = 13; Status = 11; Due = 13; Description = 47
number: Due = d/mm/yyyy
list: Status = On track, Late, Done
freeze: headings
-->
