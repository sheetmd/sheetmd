# SheetMD Templates: Document / Item Layout & Validation Rules

Draft v0.2 · Reference code: `core/items.mjs` and `core/gate.mjs`.

When a sheet contains long prose, multi-paragraph descriptions, or nested notes, a single-line Markdown table becomes hard to read. SheetMD supports a declarative bidirectional **Item Layout** stored inside the `<!-- excel -->` block.

## Example Template

```text
layout: items, heading 2
show heading: ID, Title
show list: Owner
show indented: Status, Due
show text: Description
show table: Chance, Impact, Score
show collapsed: Notes
show hidden: Cost
check: Owner = required
check: Chance = whole, from 1, to 5
check: Due = date
```

## Display Kinds

| Kind | Rendered Markdown |
| --- | --- |
| `heading` | `## R-01 — Slow filters` |
| `list`, `indented`, `bullets` | Key-value list item, nested list item, or one bullet per line |
| `text` / `above` | Plain paragraphs (optional heading above) |
| `section` | Sub-heading with body paragraphs underneath |
| `table` | Selected columns side by side in a compact Markdown table |
| `collapsed` | Collapsible `<details>` section |
| `hidden` | Kept in the spreadsheet only; omitted from the Markdown |

## End Markers & Validation

- Each item ends with a hidden HTML comment `<!-- end R-01 -->`, allowing long descriptions to safely contain their own headings, tables, and fenced code blocks without breaking parsing.
- `check:` rules (`required`, `number`, `whole`, `date`, `from`, `to`, `max`) and `list:` dropdown rules are enforced uniformly by the Atomic Gate across CLI, MCP, Git CI, and live editors.
- External programs cannot alter template directives inside the Markdown file; template changes are held back by the Gate.
