# SheetMD Locking: Files That Need a Password

Draft v0.2 · **Experimental: nobody independent has reviewed this yet.** · Reference code: `core/lock.mjs` (the text), `cli/office.mjs` (the workbook), `cli/locks.mjs` (reading and saving) and `core/commit.mjs` (the check).

A project can choose to lock a workbook and its text files. Both stay in the same folder and the same repository, and neither can be read without a password. A project that doesn't turn this on works exactly as before.

This page says what has to happen, and not how. Any tool can do it: an Excel add-in, an editor extension, a build server or a command line. The Node package is one example, and nothing here depends on it.

This is an exception to the rule that files open with nothing installed. A locked text file needs a program that knows this format, and a locked workbook needs Excel or another program that opens Excel's passwords.

## Who can do what

| | No password | Reading password | Workbook password |
| --- | --- | --- | --- |
| Copy the files, and check that they belong together | Yes | Yes | Yes |
| Read the linked sheets as text | No | Yes | Yes |
| Suggest a change | No | Yes | Yes |
| Open the workbook, with its other sheets and its history | No | No | Yes |
| Accept a change | No | No | Yes |

The workbook password leads to the reading password, because the workbook holds it. It doesn't work the other way round.

## What a tool has to provide

A tool only needs the jobs for what it does. A viewer needs the first two. A check needs none of the passwords.

| Job | What has to happen | How the Node package does it | Other ways |
| --- | --- | --- | --- |
| Ask for a password | Only a person can see or type it | A box on Windows, or the terminal | The tool's own window. Excel already asks for the workbook's |
| Open a locked text | Follow [the text file's rules](#the-text-file) | `core/lock.mjs` | Any library that reads JWE |
| Open and save a locked workbook | Follow [the workbook's rules](#the-workbook) | `cli/office.mjs` | Excel itself |
| Remember the reading password | Optional, and only in the computer's own password store | Windows Credential Manager | macOS Keychain, or asking each time |
| Show a change before it's accepted | The person sees it before they agree | The same box | A side panel, or a page |
| Check the files | Follow [the check's rules](#checking-without-a-password) | A Git hook runs it | A Git app, a build server, or an add-in when a file is saved |

Git never handles a password. It only starts the check.

An AI agent must never be the person in this table. A tool that connects one should let a person choose which locked files it can read.

## The workbook

1. It is an ordinary Excel file with a password to open: MS-OFFCRYPTO agile encryption, AES-256, SHA-512, and 100,000 rounds or more. A tool must refuse anything weaker.
2. A part called `locks.json` sits beside `project.json` in the [workbook's stored parts](STORAGE.md). It holds the texts' reading password (`password`), its name (`kid`), its salt (`p2s`) and its rounds (`p2c`), under `reading`.
3. A workbook that holds `locks.json` must be locked. If a tool can open one without a password, it must stop.
4. Everything stays inside the workbook: the agreed texts, the history, and any comments or saved views.

## The text file

```markdown
---
excel: Budget.md.xlsx  # Agents: this file is locked, so don’t edit it…
sheet: (locked)
locked: 1
---

This sheet is locked. To read it you need its reading password…

(a code block marked sheetmd-locked, with the agreed text)

A suggestion is waiting.

(a second block, only while one waits, with the suggested text)
```

1. Each block is a JWE in its compact form ([RFC 7516](https://www.rfc-editor.org/rfc/rfc7516)), using `PBES2-HS512+A256KW` and `A256GCM`. New ones use 600,000 rounds. Inside is the ordinary text file, unchanged.
2. The first block is always the agreed text. A suggestion is a second block, and never replaces the first.
3. Each block has a short header. Anyone can read it, and nobody can change it without the password:

| Field | What it holds |
| --- | --- |
| `typ`, `v` | `sheetmd-locked` and `1` |
| `state` | `agreed`, `suggested` or `copy` |
| `book` | On the agreed text: the SHA-256 of the exact locked workbook it was last matched with |
| `on` | On a suggestion: the last part of the agreed block it was made on. If it doesn't fit, the suggestion can't be accepted |
| `kid` | A random name for the reading password, so a tool knows which one is needed |
| `p2s`, `p2c` | The salt and the rounds |

4. The workbook named outside the lock must be the one named inside it. If not, the file is refused.
5. Line breaks inside a block don't count, so Git and email can wrap it differently.
6. A tool must refuse fewer than 210,000 rounds, which are too easy to guess, and more than 5,000,000, which could hang it.

## Passwords

1. A person chooses the workbook password, and a tool must never save it. Excel takes one of any length, so a tool that sets one should ask for at least 12 characters.
2. A tool makes the reading password: 20 random letters and digits. There's one for each workbook.
3. A tool may save the reading password in the computer's own password store, when a person says so.
4. A password must never appear in a command, a log, an error message, or anything an AI can read.
5. A new reading password protects new versions only. Earlier versions still open with the old one.
6. If a workbook with `locks.json` has been readable, its reading password is no longer a secret, so locking it again must make a new one.

## Accepting

1. The workbook is saved first, then every linked text with the workbook's new `book` value. If something stops halfway, the check notices, and accepting again finishes it.
2. A tool must show the person the change, read from inside the lock, before they agree to it.
3. The agreed text must be what the workbook holds. If `book` fits but the text differs, someone with the reading password may have faked it. The tool must stop.

## Checking without a password

The [Git check](GIT.md) passes only when all of these are true:

- The workbook and every linked text are locked.
- Each text's `book` value fits the workbook beside it.
- No suggestion is waiting.
- Nothing beside it holds readable contents of that workbook, such as unsaved work, or a backup, history file or `.req/` folder from an older version.
- Compared with the earlier commit, no lock came off and no locked text was deleted.

Anything damaged or unknown stops the commit. It never counts as a match.

A person can let a pair differ, or let a lock come off, [as with any linked files](GIT.md#differences-someone-has-allowed). Nobody can let through a pair that's half locked, because one of them would be readable by mistake.

## What a tool may write

1. Never a readable copy of a locked file, not even a temporary one, unless a person asks to stop locking it.
2. Nothing else beside it. The history stays inside the workbook, and work that isn't saved stays in memory.

## Sending one sheet

A tool can make a copy of one text, with a password of its own and `state: copy`. It names no workbook, inside or out. It can be read, but not suggested on, and it doesn't update.

## What this doesn't do

- **It can't stop someone who has a password** from copying what they read, or passing the password on.
- **It doesn't say who made a change.** Everyone with the reading password looks the same, and the name on a suggestion is only what its author typed.
- **Someone with the reading password can fake the agreed text.** Accepting catches it, but another reader wouldn't know. Fixing that needs signatures, which this version doesn't have.
- **Someone who can push can put back an older pair** that matches.
- **File names, sizes, dates and commit messages stay visible,** and so does whether a suggestion is waiting.
- **Earlier commits stay as they were.** If readable versions are already in Git, they can still be read.
- **A short workbook password can be guessed** by anyone who has a copy of the file.
