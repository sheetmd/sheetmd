---
title: History and backups
description: See what changed and who changed it, check that nothing was tampered with, and make a backup.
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

## Make a backup

```bash
npx sheetmd backup Budget.md.xlsx
```

This adds a copy to `Budget.backups.zip`. Parts that haven't changed are stored once, so it stays small. SheetMD also makes a backup when you link a sheet.
