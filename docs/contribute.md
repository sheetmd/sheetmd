---
title: Help build SheetMD
nav: Help build it
description: Report a problem, suggest a change to the rules or these docs, or build a missing piece.
---

SheetMD is free, open source, and started by [Ergoswift](https://ergoswift.tools). It's a draft, so now is the time to change it.

## Report a problem

[Tell us on GitHub](https://github.com/sheetmd/sheetmd/issues/new) what you did, what you expected and what happened. Leave out anything private. A small made-up workbook that shows the problem helps most.

For a security problem, [report it privately](https://github.com/sheetmd/sheetmd/security/advisories/new) instead, so it can be fixed before everyone knows.

## Fix these docs

Every page has an **Edit this page** link at the bottom. It opens the page's file on GitHub, where you can suggest a change.

If you're working on your own computer, the pages are in `docs/`. After changing one, run:

```bash
npm run docs
```

## Build a missing piece

These need someone: VS Code, Obsidian, Google Sheets, LibreOffice and Python. Start with [Use it in your own app](javascript.md) and [the spec](../spec/SPEC.md), then open an issue so two people don't build the same thing.

## Work on the engine

```bash
git clone https://github.com/sheetmd/sheetmd
cd sheetmd
npm test
npm run preview
```

`npm run preview` opens the website on your computer. There's nothing to install first, because the engine has no dependencies. Please keep it that way in `core/`, `cli/` and `mcp/`.
