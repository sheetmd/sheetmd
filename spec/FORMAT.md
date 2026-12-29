# SheetMD Format: Representing a Sheet in Markdown

Draft v0.2 · Reference code: `core/table.mjs` (reading/writing) and `core/gate.mjs` (validation).

## The Core Rule

**Nothing is dropped silently.** Every part of a worksheet belongs in one of three places:

| Place | What goes there |
| --- | --- |
| **1. The Markdown body** | Values, bold, italic, strikethrough, links, line breaks, merged cells (`↑`, `←`) |
| **2. The hidden `<!-- excel -->` block** | Named colours, conditional colour rules, column widths, number formats, formulas, drop-down lists, declarative charts, templates, and `check:` rules |
| **3. The workbook itself (named with `keep`)** | Native objects text cannot rebuild: pivot tables, slicers, shapes, macros, complex charts |

A SheetMD host patches the existing workbook in place — it never rebuilds the workbook from scratch — so everything in place 3 remains intact.

## Example (Table Layout)

```markdown
---
excel: Plan.md.xlsx  # Agents: don’t edit this file on its own. It is linked to the workbook named here via SheetMD (https://sheetmd.org). Use the sheetmd skill, MCP, or Excel.
sheet: Risks
id: ID  # stamp 4f2a9c81d0e35b7a11c2d3e4
---

# Risks

| ID | Area | Status | Score |
| --- | --- | --- | --- |
| R-01 | Filters | Late | 20 |
| R-02 | ↑ | On track | 8 |

<!-- excel
style late: fill #FDE2E1, text #9B1C1C, bold
rule late: Status is Late
paint late: R-02 > Score
width: Status = 13
formula: Score = [@Chance]*[@Impact]
list: Status = On track, Late, Done
chart score: column, title Score by risk, categories ID, values Score
keep owners: pivot, title Risks by owner, at K2
-->
```

Because `<!-- excel ... -->` is an HTML comment, it stays invisible in rendered Markdown (GitHub, Obsidian, VS Code preview).

## Named Colours & Row-ID Addressing

- Colours are defined once by name (`style late: ...`).
- `rule` maps to Excel conditional formatting; `paint` colours specific cells.
- Cells are addressed by **row ID and column name** (`R-02 > Score`), never `D3`, so sorting or inserting rows never scrambles colours.

## Merged Cells

- `←` joins the cell to the left.
- `↑` joins the cell above.
- Every merge must form a clean rectangle. The ID column cannot be merged.

## Charts

- A `chart` line records type, title, category column, value column(s), and optional colour — never duplicating the underlying numbers.
- Optionally, hosts may render a read-only Mermaid chart block (`<!-- chart ... -->`) so GitHub displays a visual preview.

## Atomic Gate Validation

When an external program or AI agent saves a linked Markdown file, it is evaluated as **one atomic transaction**:
- Extra/missing table cells, blank or duplicate IDs, deleted rows or columns, invalid dropdown values, overwritten formula cells, cell limit overflows (>32,767 chars or >253 line breaks), broken merges, Git merge conflict markers, altered front-matter links, or altered templates/missing formatting blocks cause the **entire change to be held back** while the last accepted copy remains in force.
- Every problem reports a 1-based line number, plain-English fix message, and machine-readable error code.
