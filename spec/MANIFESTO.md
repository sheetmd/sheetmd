# The SheetMD Manifesto

*An initiative of [Ergoswift](https://ergoswift.tools) · Open Standard*

Spreadsheets are trusted because people own their files and can see every cell. Markdown and Git are trusted because text is durable, diffable, and native to AI agents. **SheetMD** bridges both without asking either side to compromise.

## Seven Rules SheetMD Will Never Break

1. **Nothing is dropped silently.**
   Values, rich inline text, and merges live in plain Markdown. Colours, conditional rules, column widths, formulas, lists, and charts live in a hidden `<!-- excel -->` block. Pivots, slicers, shapes, and macros stay anchored in the workbook.

2. **Files stay 100% standard — forever.**
   A linked workbook (`Plan.md.xlsx`) opens in ordinary Excel on any machine with nothing installed. Its Markdown renders cleanly on GitHub, Obsidian, VS Code, and Notepad. Zero vendor lock-in.

3. **No server, no database, no second master.**
   The workbook is the single agreed record. Sync state and hash-chained history travel inside the `.md.xlsx` container (or unpacked in `.req/` for Git). Your data never needs to touch a cloud server.

4. **Three-way truth, never "newest wins."**
   Every sync compares three copies field by field: the sheet, the Markdown, and the last agreed copy. When both sides change the same cell differently, both values are shown and neither is overwritten silently.

5. **Atomic gatekeeping for outside edits.**
   An external or AI-saved change counts as one transaction. If any rule is broken — a deleted row, an edited formula, an invalid dropdown value, a broken merge — the entire change is held back with exact line-numbered repair messages.

6. **Agents propose. Humans dispose.**
   AI tools interact through structured Skills, CLI commands, or MCP tools that validate against the sheet's rules and stamp their name on every proposal. Text edits can never delete an agreed row or execute a formula.

7. **Compare meaning, not punctuation.**
   `*word*` and `_word_` mean the same italic. Text from Markdown starting with `=` stays literal text and can never inject a spreadsheet formula.
