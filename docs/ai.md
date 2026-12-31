---
title: Connect an AI
nav: AI tools
description: Let an AI app or a coding agent read a linked sheet and suggest edits, with a person deciding.
---

An AI can read a linked sheet, suggest an edit and add a row. Each suggestion is checked against the sheet's rules, signed with the AI's name, and waits for a person.

## An AI app

Add this to the MCP settings of an app that supports it, such as Claude Desktop:

```json
{
  "mcpServers": {
    "sheetmd": {
      "command": "npx",
      "args": ["-y", "sheetmd", "mcp"]
    }
  }
}
```

Restart the app, then ask it something like “Mark the cool room as done in Budget.sheet.md”.

| Tool | What the AI can do with it |
| --- | --- |
| `sheetmd_show` | See the columns, rules and rows |
| `sheetmd_set` | Suggest a new value for a cell |
| `sheetmd_add` | Suggest a new row |
| `sheetmd_open` | Give you a [private link](private-link.md) to the workbook |
| `sheetmd_status` | See which files are out of step |
| `sheetmd_check` | Look for edits made outside SheetMD |
| `sheetmd_restore` | Put the agreed text back |
| `sheetmd_extract` | Read the text inside a workbook |

> [!WARNING]
> Whatever an AI reads goes to that AI's service. Don't connect one to a sheet that has to stay private.

To keep the app inside one folder, add the folder to the end of `args`, after `"mcp"`. It can only read [locked files](passwords.md) if you do this. Both need version 0.5 or newer.

## A coding agent

This adds instructions to a folder, so an agent knows how to handle linked files before it touches one:

```bash
npx sheetmd guard .
```

It adds `AGENTS.md`, a skill and safety checks for Claude Code, and a rule for Grok Build (formerly Cursor). If you already have those files, SheetMD adds its own part and leaves the rest alone. The safety checks only run on Windows for now.

## Review what it suggested

Ask the AI to open the workbook, and accept or reject each change [beside your chat](private-link.md). You can also do it [from the command line](making-changes.md#accept-or-turn-down-a-change), or in the [browser editor](browser-editor.md#review-a-change).

## With nothing connected

A linked workbook has its text inside, with instructions for an AI that opens it. So you can give `Budget.md.xlsx` to an AI that reads files and ask for the SheetMD text.
