---
title: History
description: See what changed and who changed it, check that nothing was tampered with, and keep a spare copy.
---

## See the history

The workbook keeps a record of each change: what it was, what it became, when, and who made it. This prints a summary and checks that the record is complete:

```bash
npx sheetmd extract Budget.md.xlsx
```

```text
Budget.md.xlsx (SheetMD workbook)
History entries: 3 · Integrity: ✓ verified
  - Budget → Budget.sheet.md (4 rows)
```

Each entry is locked to the one before it, so if someone removes or alters one, the check fails. For every detail, add `--json`.

SheetMD can't put an old version back for you yet.

## Keep a spare copy

The history is inside the workbook, so if you lose the workbook, you lose both. SheetMD doesn't make backups. Git keeps every version you commit, and OneDrive and Google Drive keep old versions too. If you use none of them, copy the workbook before a big change.
