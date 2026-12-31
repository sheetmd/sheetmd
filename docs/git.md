---
title: Use it with Git
nav: Git
description: Stop a commit, push or pull request when a workbook and its text don't match, and join two branches.
---

Git sees a workbook and its text as two unrelated files, so it's easy to commit one and forget the other. SheetMD stops that. You need SheetMD 0.3 or newer.

## Turn it on

For you, in every repository on this computer:

```bash
npx sheetmd git on
```

For everyone, on every pull request on GitHub:

```bash
npx sheetmd git protect
```

Commit the files that adds. Then make **Linked files match** a required check in the repository's settings on GitHub, so nobody can merge past it.

Use both. The first catches a mistake early. The second covers people who haven't turned the first one on.

## When it stops you

It says what differs, and gives you the commands that fix it:

```text
SheetMD stopped this commit.

Budget.md.xlsx changed, but Budget.sheet.md doesn’t have the change.
  B-02  Quote: 11800 → 12500

  npx sheetmd sync                             update the text from the workbook
  npx sheetmd allow Budget.sheet.md "reason"   let them differ

Add the files that change, then commit again.
```

A commit that doesn't touch a linked file goes straight through.

## Let two files differ

Sometimes the difference is meant to be there. Say why:

```bash
npx sheetmd allow Budget.sheet.md "Waiting on the final quote"
```

Your name and reason go in a file called `.sheetmd`, where reviewers can see them. It covers those exact versions only. When either file changes again, the check is back.

## Join two branches

Git can't combine two versions of a workbook. When a merge, rebase or cherry-pick stops on one, run:

```bash
npx sheetmd merge
```

Changes to different rows, or different columns of a row, are joined. If both branches changed the same cell, you choose:

```text
Budget.md.xlsx: The branches clash.

  B-01  Quote: 14500 on ours, 15000 on theirs

  npx sheetmd merge --take ours                  keep ours wherever they clash
  npx sheetmd merge --take theirs                keep theirs wherever they clash
  npx sheetmd merge --take "B-01/Quote=theirs"   choose one at a time (repeat --take for more)
```

Then finish as usual, with `git commit` or `git rebase --continue`.

> [!NOTE]
> If both branches also changed something else in the workbook, such as colours or a chart, you keep one workbook and redo the other's changes in Excel. Row changes from both are still kept.

## Turn it off

```bash
npx sheetmd git off
```

To skip the check once, use Git's own `--no-verify`. The push and the pull request are still checked.

## Keep the contents private

Anyone who can see the repository can read a linked workbook and its text. To stop that, [lock them with a password](passwords.md). The check still works, and doesn't need the password.

Other ways of encrypting files in Git, such as git-crypt, turn them back into readable files on each computer. The check only works on those where that tool is set up.

The exact rules are in the [Git spec](../spec/GIT.md).
