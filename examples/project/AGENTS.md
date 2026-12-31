# Notes for AI Agents

<!-- sheetmd:start -->
## Markdown Linked to Excel (SheetMD)

A Markdown file whose YAML front matter includes `excel:` and `sheet:` is linked to a `.md.xlsx` Excel workbook using the open [SheetMD](https://sheetmd.org) protocol.

- **Do not edit, move, rename, or delete linked `.md` files directly.** Direct edits break the tamper-evident `# stamp` on the `id:` line and are held back from the workbook.
- **Do not rewrite `.md.xlsx` files directly** with `openpyxl`, `pandas`, or scripts. Sync state and hash-chained history live inside Excel Custom XML Parts.
- **To read or propose changes**, use the SheetMD MCP server (`sheetmd-mcp`) or the skill in `.claude/skills/sheetmd/SKILL.md`: `npx sheetmd show Risks.md`, then `npx sheetmd set Risks.md R-03 Status "Late" --by "your-name"`.
- Proposed changes wait until a person accepts them. That is normal — do not attempt to bypass review.
- **To show a person the workbook or let them edit it**, run `npx sheetmd open Plan.md.xlsx` and give them the private link. Accept, Reject and Save on that page are theirs to press, never yours.
- Never alter the `excel:`, `sheet:`, or `id:` front-matter lines or the `# stamp` comment.
<!-- sheetmd:end -->
