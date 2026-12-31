# SheetMD and Git

Draft v0.2 · Reference code: `core/commit.mjs` (the check), `core/branches.mjs` (joining branches) and `cli/git.mjs`.

Git sees a workbook and its text as two unrelated files, so one can be committed without the other. SheetMD stops that commit or push until the two match, or until a person lets them differ.

## Turning it on

| Command | Who it covers |
| --- | --- |
| `npx sheetmd git on` | You, in every repository on this computer. With Git older than 2.54, run it once in each repository |
| `npx sheetmd git protect` | Everyone, on every pull request. It adds a GitHub Actions check for you to commit |

Use both. Git never runs a check that arrives with a clone, and anyone can skip a local one with `--no-verify`. The pull request check covers those cases, once it is made a required check on GitHub.

`npx sheetmd git off` turns the local check off. An app that brings its own older Git (some Git clients do) needs `npx sheetmd git on --here` in each repository.

## What is checked

A tool that checks linked files in Git must:

1. **Check what is being committed**, not the files in the folder. The two are often different.
2. **Look only at linked files the commit or push touches.** Any other commit goes straight through.
3. **Say nothing when they match.** When they don't, say which row and column differ and how to fix it.
4. **Never change a file.** It stops the commit, and a person decides.
5. **Stop when it can't tell**, for example when a workbook is damaged or hasn't been downloaded from Git LFS.

A workbook committed on its own is fine, because the text file is optional. What a workbook's cells hold is never judged.

A file that can't be read as text, such as one that git-crypt has encrypted, is never treated as an ordinary file. The check stops and says it can't tell. For files locked with SheetMD's own password, see [LOCKING.md](LOCKING.md#checking-without-a-password).

## When a commit is stopped

```text
Budget.md.xlsx changed, but Risks.sheet.md doesn’t have the change.
  R-02  Cost: 90 → 95

  npx sheetmd sync                             update the text from the workbook
  npx sheetmd allow Risks.sheet.md "reason"    let them differ
```

| Command | What it does |
| --- | --- |
| `sync` | Updates the text from the workbook |
| `accept <file>` | Puts the text's change in the workbook. If both changed the same cell, add `--take workbook` or `--take text` |
| `restore <file>` | Goes back to the workbook's text, and keeps your edited copy beside it |
| `allow <file> "reason"` | Lets these two versions differ |

`accept` and `allow` are a person's decision. A script has to say whose with `--by "name"`, and an AI agent runs them only when a person has told it to.

## Differences someone has allowed

These are written in a file called `.sheetmd`, in the text's own folder, so reviewers see them:

```markdown
## Allowed to differ

- Risks.sheet.md and Budget.md.xlsx: "Waiting on finance" (Dana, 2026-12-31) [3f9a…]
```

The code at the end is a fingerprint of both files: the first 24 hex digits of a SHA-256 over the text's name, its contents and the workbook's bytes. When either file changes, the code no longer fits and the check is back.

## Joining two branches

Git can't combine two versions of a workbook. When a merge, rebase or cherry-pick stops on one, run `npx sheetmd merge`. It compares the linked rows three ways (before the branches split, ours, theirs) and writes both files.

| If both branches changed | Then |
| --- | --- |
| Different rows, or different columns of a row | Both are kept |
| The same cell | You choose: `--take ours`, `--take theirs`, or one at a time with `--take "R-02/Cost=theirs"` |
| Added different rows with the same ID | You choose, or keep both with `--take "R-05=both"`. Theirs gets the next free ID |
| A row that one deleted | You choose |
| Rows on one, and anything else in the workbook on the other | Both are kept |
| Colours, charts, other sheets or anything else, on both | You choose which workbook to keep with `--workbook ours` or `--workbook theirs`, and redo the other's in Excel. Row changes from both are still kept |

- Nothing is written until every clash is settled.
- A file you've fixed by hand is never written over.
- Both branches' history is kept.
- Each branch has to match before they can be joined.
- [Locked files](LOCKING.md) can't be merged this way yet. Keep one version and make the other's changes again.
- Workbooks in [`.req/` mode](STORAGE.md) are checked, but can't be merged this way yet. Run `npx sheetmd pack` first.

## Other build servers

This fails when linked files changed on a branch don't match. It needs the full Git history.

```bash
npx --yes sheetmd git check HEAD --since origin/main
```
