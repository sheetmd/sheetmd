# SheetMD Sync Protocol: Three-Way Field Reconciliation

Draft v0.2 · Reference code: `core/merge.mjs` and `core/project.mjs`.

SheetMD keeps rows in a spreadsheet and records in a Markdown file matched without knowing anything about the domain (risks, requirements, inventories, project plans).

## Three-Way Comparison

Every sync pass compares three copies field by field: the **sheet**, the **Markdown text**, and the **last agreed copy** (`base`):

| Sheet changed | Text changed | Result |
| --- | --- | --- |
| No | No | No-op (idempotent) |
| Yes | No | Text updates to match the sheet |
| No | Yes | Proposal staged for human review (or applied automatically if the project enables direct mode and passes the Atomic Gate) |
| Yes | Yes, same meaning | Agreed |
| Yes | Yes, different | **Field-level conflict.** Both values are shown; neither is applied silently |

## Protocol Rules

1. **Events are only a nudge.** On any file or workbook signal, re-read both sides and compare against `base`. Missed or repeated events cause no harm.
2. **Idempotency.** Running reconciliation twice produces zero further changes and prevents infinite sync loops.
3. **Text cannot silently delete an agreed row.** Missing rows in Markdown are flagged by the Gate; deletions happen deliberately by a person.
4. **Mass deletion circuit-breaker.** If more than half of rows (and at least 3) vanish from a sheet at once, sync pauses and asks for confirmation.
5. **External edits are atomic.** When `strict: true`, any Gate violation holds the entire external change back so the last agreed version stays in force.
6. **Check before writing.** If the workbook or file changed on disk since it was read, re-read and re-run instead of overwriting.
7. **Leave outside prose alone.** Introductions, headings, and commentary outside managed rows/sections are preserved verbatim.
8. **Compare meaning, not punctuation.** `*word*` and `_word_` are equivalent italic and do not trigger spurious edits.
9. **Formula injection protection.** Values coming from Markdown MUST be written as literal text — never evaluated as spreadsheet formulas, even if they start with `=`.

## Spreadsheet Connector Contract

Any spreadsheet host (Excel, Google Sheets, LibreOffice, or a closed-file OOXML patcher) only needs to implement three primitives:
1. Read all rows and columns with their ID column.
2. Write individual cells strictly as text/typed values without executing Markdown text as formulas.
3. Persist the agreed state (`base`) and hash-chained history atomically alongside the workbook (or in `.req/`).
