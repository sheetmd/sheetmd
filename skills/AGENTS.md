# Notes for AI Agents

<!-- sheetmd:start -->
## Markdown Linked to Excel (SheetMD)

A Markdown file whose YAML front matter includes `excel:` and `sheet:` is linked to a `.md.xlsx` Excel workbook using the open [SheetMD](https://sheetmd.org) protocol.

- **Do not edit, move, rename, or delete linked `.md` files directly.** Direct edits break the tamper-evident `# stamp` on the `id:` line and are held back from the workbook.
- **Do not rewrite `.md.xlsx` files directly** with `openpyxl`, `pandas`, or scripts. Sync state and hash-chained history live inside Excel Custom XML Parts.
- **To read or propose changes**, use the `sheetmd` MCP tools (`sheetmd_show`, `sheetmd_set`, `sheetmd_add`) or the CLI/Skill in `.claude/skills/sheetmd/SKILL.md`:
  - `npx sheetmd show Risks.md`
  - `npx sheetmd set Risks.md R-03 Status "Late" --by "your-name"`
- Proposed changes wait until a person accepts them, in Excel or in the SheetMD editor. That is normal — do not attempt to bypass review.
- **To show a person the workbook or let them edit it**, run `npx sheetmd open Plan.md.xlsx` and give them the private link. Accept, Reject and Save on that page are theirs to press, never yours.
- If Git says SheetMD stopped a commit, show the person the message. Run `npx sheetmd accept` or `npx sheetmd allow` only when they tell you to, and never use `--no-verify`.
- **Locked files:** if a linked file says `locked: 1`, never open, edit or decrypt it yourself. `show`, `set` and `add` work as usual once a person has unlocked it on this computer. If they say a person is needed, ask the person to run `npx sheetmd unlock` themselves. Never ask for a password, and never repeat one.
- Never alter the `excel:`, `sheet:`, or `id:` front-matter lines or the `# stamp` comment.
<!-- sheetmd:end -->
