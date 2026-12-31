---
title: Lock files with a password
nav: Passwords
description: Keep a workbook and its text private, even in Git, and choose who can read, suggest and accept.
---

You can put a password on a workbook and its text files. They stay in the same folder and the same repository, but nobody can read them without a password.

SheetMD's [locking rules](../spec/LOCKING.md) work with any tool. This page is about one of them, the Node package, which you run with `npx sheetmd`.

> [!NOTE]
> It isn't released yet. It's coming in version 0.5 of the Node package, and 0.4 doesn't have these commands.

> [!WARNING]
> This is experimental. It uses well-known encryption, but nobody independent has checked how it's used here. Don't rely on it yet for anything that would do real harm if it got out.

## The two passwords

| | Workbook password | Reading password |
| --- | --- | --- |
| Who makes it | You | The Node package, at random |
| Opens the workbook in Excel | Yes | No |
| Reads the text | Yes | Yes |
| Suggests a change | Yes | Yes |
| Accepts a change | Yes | No |

You can share the reading password with people who should read the text, but not open the workbook.

## Turn it on

```bash
npx sheetmd lock Budget.md.xlsx
```

On Windows a box asks you to choose the workbook password. Elsewhere it's asked for in the terminal. It needs at least 12 characters. Keep it somewhere safe.

The reading password is then saved on this computer, on Windows only. Programs here can still read the text, including AI agents. To stop that, run `npx sheetmd unlock Budget.md.xlsx --forget`.

> [!WARNING]
> If you lose the workbook password, nobody can get the workbook back.

If older readable copies are beside the workbook, such as a backup or a history file, `lock` stops and lists them. Move or delete them, then run it again.

**Anything already in Git stays readable.** Locking only covers new versions, and pushing sends the earlier ones too. To keep earlier contents private, start a new repository from the locked files.

## Every day

- **In Excel:** open the workbook and type its password. It then works as usual. When you've saved, run `npx sheetmd sync` and type the password once more, so the text matches.
- **To accept a change:** run `npx sheetmd accept Budget.sheet.md`. It shows you the change, then asks for the workbook password.
- **In the editor:** run `npx sheetmd open Budget.md.xlsx`. The page asks for the workbook password first.

## On a new computer

Get the files from Git, then unlock them once:

```bash
npx sheetmd unlock Budget.md.xlsx
```

Type the workbook password. If you only have the reading password, unlock the text file instead: `npx sheetmd unlock Budget.sheet.md`.

On Windows, the reading password is then saved in Credential Manager, so you aren't asked again. The workbook password is never saved. On Mac and Linux nothing is saved yet, so it's asked for each time.

To undo it, add `--forget`.

## With an AI agent

Once a computer is unlocked, an agent there can read the text and suggest changes. It can't accept them, because that needs the workbook password.

> [!WARNING]
> Whatever an agent reads goes to the company that runs it. Any program you run can also read a saved password. If an agent mustn't read these files, don't unlock them on that computer.

Never type a password into a chat, or into a browser that an agent is using.

An AI app such as Claude Desktop starts the Node package's [MCP server](ai.md) from its settings file. That server refuses locked files until you add a folder to the end of the command. It then works in that folder and nowhere else:

```json
"args": ["-y", "sheetmd", "mcp", "C:/work/budget"]
```

This doesn't limit an agent that can run commands itself, such as Claude Code. Once the computer is unlocked, that agent can read any locked text you've unlocked there.

## Send the text to someone

```bash
npx sheetmd send Budget.sheet.md "Budget for Lee.md"
```

This makes a locked copy with a password of its own, and shows you the password. Send it separately from the file. Lee opens the copy in the [file viewer](https://sheetmd.org/view/), with nothing to install. The viewer works offline too.

The copy doesn't update, and doesn't say which workbook it came from.

To give someone lasting access instead, share the text file and its reading password. This shows you the password:

```bash
npx sheetmd unlock Budget.md.xlsx --show
```

## If someone should no longer read it

```bash
npx sheetmd lock Budget.md.xlsx --new-key
```

New versions get a new reading password. Anything they already have still opens with the old one.

## Turn it off

```bash
npx sheetmd lock Budget.md.xlsx --off
```

Both become ordinary files again. The Git check stops the next commit, in case that was a mistake, and tells you how to let it through.

## What it can't do

- Stop someone who has a password from copying what they read.
- Prove who made a change. Anyone with the reading password can suggest under any name.
- Hide file names, sizes, dates or commit messages.
- Join two branches row by row. Keep one version, then make the other's changes again.
- Keep a weak password safe. Anyone who has a copy of the file can keep guessing.

We also don't know yet whether the recovery copies Excel makes for itself are locked. It made none when we tested it.

It was tested on Windows, with Excel, Edge and Chrome. Mac, Linux, Safari, Firefox and LibreOffice haven't been tested.

The exact rules are in the [locking spec](../spec/LOCKING.md).
