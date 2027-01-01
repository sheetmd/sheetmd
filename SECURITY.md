# Security

## Report a problem

[Report it privately on GitHub](https://github.com/sheetmd/sheetmd/security/advisories/new). Only the maintainers can see it. Please don't open a public issue for a security problem.

Say what you did, what happened, and which version you used. A small made-up workbook helps. Never send a real workbook, a password or a private link.

## Experimental parts

Locking files with a password is experimental. Nobody independent has reviewed it. [spec/LOCKING.md](spec/LOCKING.md) says what it does and what it doesn't.

## What the other safeguards are for

- The **stamp** on a text file shows that it was edited without SheetMD. It isn't a signature. Anyone can make a new one.
- The **history** shows when an entry was removed or changed by accident. It doesn't prove who made a change.
- A **private link** works on one computer and is hard to guess. Other programs you run on that computer can still reach it.
