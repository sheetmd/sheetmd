<h1 align="center">
  <a href="https://sheetmd.org/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/readme/hero-dark.webp">
      <img src="assets/readme/hero-light.webp" width="100%" alt="SheetMD: the open bridge between Markdown and Excel">
    </picture>
  </a>
</h1>

**Business runs on spreadsheets. AI works best in text.** SheetMD is an open set of rules that keeps an Excel sheet and a Markdown file matched, with people in charge of what changes.

**[Website](https://sheetmd.org)** &nbsp;·&nbsp; **[See it step by step](https://sheetmd.org/how-it-works/)** &nbsp;·&nbsp; **[Try it in your browser](https://sheetmd.org/editor/#guide)** &nbsp;·&nbsp; **[Build with it](https://sheetmd.org/build/)** &nbsp;·&nbsp; **[Docs](https://sheetmd.org/docs/)** &nbsp;·&nbsp; **[Read the spec](spec/SPEC.md)**

> [!NOTE]
> **Beta.** SheetMD is still being developed, and things may change. Keep a copy of any file before you link it. [See what works today](#where-its-up-to).

<a href="https://sheetmd.org/how-it-works/">
  <picture>
    <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/readme/story-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/readme/story-still-light.webp">
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/story-dark.png">
    <img src="assets/readme/story-light.png" width="100%" alt="An animated story. AI agents struggle with a spreadsheet. Rick links a text copy, and now every agent, person and script can read it. He changes one file and the other follows. Joe edits the text in Notepad, so his change waits until Rick accepts it, and then both files match again.">
  </picture>
</a>

<sub>Steps marked “Planned” aren’t built yet. The full story takes 49 pictures: <a href="https://sheetmd.org/how-it-works/">see it step by step</a>.</sub>

## One list, kept in two places

<a href="https://sheetmd.org/#why">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/why-dark.webp">
    <img src="assets/readme/why-light.webp" width="100%" alt="People keep the list in Excel. AI tools want it as text, so someone copies the sheet into a text file. Then the two drift apart: one says the cool room is Done and the other says Late, and nobody knows which is right.">
  </picture>
</a>

## SheetMD keeps them matched

It isn’t another app to move to. It’s a protocol: a set of rules that Excel add-ins, editors and AI tools can all follow.

<a href="https://sheetmd.org/#what">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/what-dark.webp">
    <img src="assets/readme/what-light.webp" width="100%" alt="People use the workbook, Budget.md.xlsx. AI agents and scripts use the text file, Budget.sheet.md. SheetMD keeps the two matched, in both directions.">
  </picture>
</a>

- **The spreadsheet stays in charge.** It’s still an ordinary workbook. Anyone can open it in Excel with nothing installed.
- **The text file stays readable.** It’s plain text, so an AI tool, a script or a person can read it as it is.

## What happens when something changes

<a href="https://sheetmd.org/#how">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/changes-dark.webp">
    <img src="assets/readme/changes-light.webp" width="100%" alt="1. Someone edits either file. 2. SheetMD compares three copies: the spreadsheet, the text file, and the last copy both agreed on. 3. If only the spreadsheet changed, the text file is updated. If the text was edited elsewhere, it waits for a person to accept it. If both changed the same cell, a person picks one.">
  </picture>
</a>

## What’s inside the two files

<a href="https://sheetmd.org/#files">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/files-dark.webp">
    <img src="assets/readme/files-light.webp" width="100%" alt="The workbook holds your sheets as you left them, and, hidden inside, the last agreed copy and the history. The text file holds a short header that names its workbook, your rows with their IDs, and a note at the end for what plain text can’t show, such as colours and formulas.">
  </picture>
</a>

[See how a sheet becomes text](https://sheetmd.org/build/#format)

## Try it

### In your browser

Nothing to install, and your files stay in your browser. The guide uses a pretend café budget, so none of your own files are involved.

<a href="https://sheetmd.org/editor/#guide">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/editor-dark.webp">
    <img src="assets/readme/editor-light.webp" width="100%" alt="The browser editor, with the café budget as a spreadsheet on the left and as text on the right. Two suggested changes are waiting to be accepted or rejected.">
  </picture>
</a>

**[Open the guide](https://sheetmd.org/editor/#guide)**

### On your computer

You need [Node.js](https://nodejs.org) 20 or newer. Close the workbook in Excel, then:

```bash
npx sheetmd link Budget.xlsx Budget   # link the sheet called Budget, and keep a backup
npx sheetmd status .                  # do the two files match?
npx sheetmd sync .                    # update the text after an edit in Excel
npx sheetmd check .                   # did an edit skip SheetMD, or break a rule?
```

Your workbook is renamed `Budget.md.xlsx`, and `Budget.md` is the sheet as text.

<details>
<summary><b>Connect an AI app</b></summary>
<br>

Add this to the MCP settings of an app that supports it, such as Claude Desktop or Grok Build (formerly Cursor):

```json
{
  "mcpServers": {
    "sheetmd": { "command": "npx", "args": ["-y", "sheetmd", "mcp"] }
  }
}
```

It can read a linked sheet, suggest an edit and add a row. Its edits wait for a person to accept them. Whatever it reads goes to that AI service.

</details>

<details>
<summary><b>Edit beside your AI</b></summary>
<br>

```bash
npx sheetmd open Budget.md.xlsx
```

This opens the real workbook from your own computer, with its text underneath. Keep it beside your chat, and accept or reject what the AI suggests as it arrives. Nothing is uploaded. [How it works](https://sheetmd.org/docs/private-link/)

</details>

<details>
<summary><b>Teach a coding agent</b></summary>
<br>

```bash
npx sheetmd guard .
```

This adds instructions for Claude Code, Grok Build (formerly Cursor) and other coding agents to a folder, so they know how to edit linked files. The safety checks it adds only run on Windows for now.

</details>

<details>
<summary><b>Check files in Git</b></summary>
<br>

```bash
npx sheetmd git on        # stop a commit or push when the two files don’t match
npx sheetmd git protect   # check every pull request on GitHub
```

When it stops you, it shows what differs and how to fix it. If two branches changed the same workbook, `npx sheetmd merge` joins them row by row. [How it works](spec/GIT.md).

</details>

<details>
<summary><b>Use it in your own app</b></summary>
<br>

The engine is plain JavaScript with no dependencies. This reads the text out of a linked workbook:

```js
import { readFile } from 'node:fs/promises';
import { extractWorkbook } from 'sheetmd';

const book = await extractWorkbook(await readFile('Budget.md.xlsx'));
console.log(book.links[0].markdown);
```

</details>

<details>
<summary><b>Someone sent you a linked workbook?</b></summary>
<br>

Open it in Excel as usual. To get the text out, run `npx sheetmd extract Budget.md.xlsx`, or drop it into the [file viewer](https://sheetmd.org/view/), which doesn’t upload it. You can also [do it with nothing installed](https://sheetmd.org/build/#unzip).

</details>

## Where you can run it

**Ready now**

<table>
  <tr>
    <td align="center" width="210"><img src="assets/readme/icons/web.svg" width="40" alt=""><br><b><a href="https://sheetmd.org/editor/#guide">Web browser</a></b><br><sub>Edit both files side by side</sub></td>
    <td align="center" width="210"><img src="assets/readme/icons/prompt.svg" width="40" alt=""><br><b><a href="https://sheetmd.org/build/#link">npm</a></b><br><sub>Link, sync and check files</sub></td>
    <td align="center" width="210"><img src="assets/readme/icons/chat.svg" width="40" alt=""><br><b><a href="https://sheetmd.org/build/#ai">Claude</a></b><br><sub>Reads a sheet, suggests edits</sub></td>
    <td align="center" width="210"><img src="assets/readme/icons/rules.svg" width="40" alt=""><br><b><a href="https://sheetmd.org/build/#agents">Grok Build</a></b><br><sub>Formerly Cursor. Learns the rules</sub></td>
  </tr>
  <tr>
    <td align="center" width="210"><img src="assets/readme/icons/agent.svg" width="40" alt=""><br><b><a href="https://sheetmd.org/build/#ai">Other AI apps</a></b><br><sub>Any app that can use MCP</sub></td>
    <td align="center" width="210"><img src="assets/readme/icons/git.svg" width="40" alt=""><br><b><a href="https://sheetmd.org/build/#git">Git</a></b><br><sub>Check files before you commit</sub></td>
    <td align="center" width="210"><img src="assets/readme/icons/javascript.svg" width="40" alt=""><br><b><a href="https://sheetmd.org/build/#app">JavaScript</a></b><br><sub>Build it into your own app</sub></td>
    <td align="center" width="210"><img src="assets/readme/icons/pc.svg" width="40" alt=""><br><b>Windows</b><br><sub>Where it’s built and tested</sub></td>
  </tr>
</table>

**Still to come.** Want one sooner? [Help build it](CONTRIBUTING.md).

<table>
  <tr>
    <td align="center" width="210"><img src="assets/readme/icons/sheet.svg" width="40" alt=""><br><b>Excel add-in</b><br><sub>Coming. Basic version free</sub></td>
    <td align="center" width="210"><img src="assets/readme/icons/code.svg" width="40" alt=""><br><b>VS Code</b><br><sub>Help wanted</sub></td>
    <td align="center" width="210"><img src="assets/readme/icons/notes.svg" width="40" alt=""><br><b>Obsidian</b><br><sub>Help wanted</sub></td>
    <td align="center" width="210"><img src="assets/readme/icons/cloud.svg" width="40" alt=""><br><b>Google Sheets</b><br><sub>Help wanted</sub></td>
  </tr>
  <tr>
    <td align="center" width="210"><img src="assets/readme/icons/grid.svg" width="40" alt=""><br><b>LibreOffice</b><br><sub>Help wanted</sub></td>
    <td align="center" width="210"><img src="assets/readme/icons/script.svg" width="40" alt=""><br><b>Python</b><br><sub>Help wanted</sub></td>
    <td align="center" width="210"><img src="assets/readme/icons/laptop.svg" width="40" alt=""><br><b>Mac</b><br><sub>Should work. Not tested</sub></td>
    <td align="center" width="210"><img src="assets/readme/icons/linux.svg" width="40" alt=""><br><b>Linux</b><br><sub>Should work. Not tested</sub></td>
  </tr>
</table>

## Seven rules SheetMD will never break

1. **Nothing is dropped silently.** If text can’t show it, like a colour or a chart, it’s written in a note or kept in the workbook.
2. **Files stay standard.** Both open in the programs you already have, with or without SheetMD.
3. **No server and no second master.** The workbook is the one agreed record. Its history travels inside it.
4. **The newest edit doesn’t automatically win.** If both files changed the same cell, you see both values.
5. **An edit that breaks a rule is held back whole.** You’re told which line to fix.
6. **Agents propose. Humans dispose.** AI tools put their name on each suggestion, and a person decides.
7. **Compare meaning, not punctuation.** Two ways of writing the same thing count as the same.

The full wording is in the [manifesto](spec/MANIFESTO.md).

## Where it’s up to

Version 0.5, a working draft.

| Works today | Not yet |
| --- | --- |
| Linking a sheet and making its text file | Updating a workbook while it’s open in Excel |
| Holding back an edit that breaks a rule | Going back to an old version with one click |
| AI suggestions, with a name on each one | The name `Budget.sheet.md` everywhere. The command line still writes `Budget.md` |
| Accepting or rejecting them in the browser editor | Joining two versions of a locked file |
| Stopping a Git commit when the files don’t match | |
| Experimental: [locking files with a password](docs/passwords.md) | |

## Help build it

- **Try it on a real workbook.** Tell us what broke or confused you: [report a problem](https://github.com/sheetmd/sheetmd/issues/new).
- **Question the rules.** It’s a draft, so now’s the time to change it: [read the spec](spec/SPEC.md).
- **Build a missing piece.** Take on anything marked “Help wanted”: [how to contribute](CONTRIBUTING.md).

<details>
<summary><b>What’s in this repository</b></summary>
<br>

| Folder | What it holds |
| --- | --- |
| [`spec/`](spec/SPEC.md) | The open spec: [rules](spec/SPEC.md), [manifesto](spec/MANIFESTO.md), [file format](spec/FORMAT.md), [how changes are compared](spec/PROTOCOL.md), [templates](spec/TEMPLATE.md), [storage](spec/STORAGE.md), [Git](spec/GIT.md) |
| [`core/`](core/index.mjs) | The engine, in plain JavaScript with no dependencies |
| [`cli/`](cli/sheetmd.mjs) | The command line |
| [`mcp/`](mcp/server.mjs) | The server that AI apps connect to |
| [`skills/`](skills/sheetmd/SKILL.md) | Instructions and safety checks for coding agents |
| [`editor/`](editor/README.md) | The browser editor |
| [`docs/`](docs/index.md) | The docs, which become [sheetmd.org/docs](https://sheetmd.org/docs/) |
| [`site/`](site/index.html) | The website, [sheetmd.org](https://sheetmd.org) |
| [`examples/project/`](examples/project/) | A linked workbook and its text file |
| [`tests/`](tests/sheetmd.test.mjs) | The tests |

```bash
npm test         # run the tests
npm run build    # rebuild the example workbook and the file viewer
npm run docs     # rebuild the docs pages
npm run preview  # open the website at http://localhost:4322
```

</details>

## Who’s behind it

[Ergoswift](https://ergoswift.tools) started SheetMD and is making the Excel add-in. The basic version will be free. A premium version, which also includes an editor, will be paid. You don’t need either one: the spec, engine, command line and editor are free and open source under the [Apache-2.0 licence](LICENSE).

[![Buy me a coffee](https://img.shields.io/badge/Buy_me_a_coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/danielmoriarty)

<sub>Git logo by <a href="https://git-scm.com/community/logos">Jason Long</a>, <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a>. Git and the Git logo are either registered trademarks or trademarks of Software Freedom Conservancy, Inc., corporate home of the Git Project, in the United States and/or other countries. JavaScript logo by Christopher Williams, MIT licence. Tux, the Linux penguin, by Larry Ewing and The GIMP. npm is a registered trademark of npm, Inc. Microsoft, Excel, Windows and Visual Studio Code are trademarks of the Microsoft group of companies. Other names belong to their owners. Naming a product doesn’t mean its maker endorses SheetMD.</sub>
