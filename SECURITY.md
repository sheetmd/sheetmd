# Security

## Report a problem

There's no private way to report a security problem here yet. [Open an issue](https://github.com/sheetmd/sheetmd/issues/new) that says you've found one and which part it's in, such as "password-protected files". Leave out how it works until a maintainer has replied and agreed on a private way to talk.

Never put a real workbook, a password or a private link in an issue.

## Experimental parts

Locking files with a password is experimental. Nobody independent has reviewed it. [spec/LOCKING.md](spec/LOCKING.md) says what it does and what it doesn't.

## What the other safeguards are for

- The **stamp** on a text file shows that it was edited without SheetMD. It isn't a signature. Anyone can make a new one.
- The **history** shows when an entry was removed or changed by accident. It doesn't prove who made a change.
- A **private link** works on one computer and is hard to guess. Other programs you run on that computer can still reach it.
