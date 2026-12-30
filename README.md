<p align="center">
  <img src="assets/sheetmd-logo.jpg" alt="SheetMD logo" width="160" />
</p>

<h1 align="center">SheetMD</h1>

<p align="center">
  <strong>Keep any Excel sheet and a plain Markdown file safely in sync — for humans, Git, and AI agents.</strong><br/>
  <em>An initiative of <a href="https://ergoswift.tools">Ergoswift</a> · Apache-2.0 Licence · Zero dependencies · Local-first</em>
</p>

<p align="center">
  <a href="https://sheetmd.org"><strong>Website &amp; Walkthrough (sheetmd.org)</strong></a> ·
  <a href="https://sheetmd.org/docs/"><strong>Docs</strong></a> ·
  <a href="https://sheetmd.org/editor/"><strong>Browser Editor</strong></a> ·
  <a href="spec/SPEC.md"><strong>Open Spec v0.2</strong></a> ·
  <a href="spec/MANIFESTO.md"><strong>7-Rule Manifesto</strong></a> ·
  <a href="examples/project/"><strong>Sample Files</strong></a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-Apache--2.0-0f766e?style=flat-square" alt="Apache-2.0 Licence" /></a>
  <a href="spec/SPEC.md"><img src="https://img.shields.io/badge/spec-v0.2%20draft-107c41?style=flat-square" alt="Spec v0.2 Draft" /></a>
  <img src="https://img.shields.io/badge/dependencies-0-0f766e?style=flat-square" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/node-%3E%3D20-107c41?style=flat-square" alt="Node 20+" />
</p>

---

## What SheetMD Does (In 10 Seconds)

You already have an Excel workbook (say, `Budget.xlsx`, with a sheet called `Risks`).
SheetMD lets you link **any sheet you choose** to a plain Markdown file so **Excel users**, **Git**, and **AI agents** can work on the same data without breaking colours, formulas, charts, or overwriting each other.

**No mandatory folder templates. No extra config files required. Just your file:**

```text
FROM THIS (what you already have):
  Budget.xlsx                         (any ordinary Excel workbook)

TO THIS — Option A (paired in a folder, for Git & AI agents):
  Budget.md.xlsx  ⇄  Risks.md         (1 linked .md per sheet you choose)

OR THIS — Option B (single portable file, e.g. to email or share):
  Budget.md.xlsx                      (sync state & readable Markdown travel inside Excel)
```

- **`Budget.md.xlsx`** is still a 100% standard Excel workbook — anyone can open it in plain Excel with nothing installed.
- **`Risks.md`** is plain GitHub-Flavored Markdown for one sheet you chose to link. Want to link a second sheet later? Add a second `.md`. Don't need one? Don't link it.
- Everything else (`AGENTS.md`, hooks, `.req/` Git unpack mode) is **100% optional**.

---

## Why Use SheetMD Instead of Converters or Scripts?

| Problem Today | How SheetMD Solves It |
| --- | --- |
| **One-way converters drift** (`Excel → .md`) | True **two-way, field-level 3-way sync** (Sheet vs. Markdown vs. Last Agreed Copy). Disagreements show both values — never "newest wins." |
| **Scripts wreck real workbooks** (`openpyxl`, `pandas`) | Patches cells in place without rebuilding the workbook. Colours, rules, formulas, merges (`↑`, `←`), and charts live in a hidden `<!-- excel -->` block; pivots & macros stay untouched. |
| **AI agents hallucinate or break tables** | **Atomic validation gate** checks every external/AI edit as one transaction. Any broken dropdown, edited formula, missing row, or lone edit holds the whole change back with exact line numbers. |
| **Formula injection & silent deletions** | Text from Markdown starting with `=` stays literal text; text edits can never delete an agreed row; AI proposals wait for human approval. |

---

## Create Your First Linked `.md.xlsx` in 60 Seconds

Requires **Node 20+** (zero npm dependencies to install).

### 1. Link any sheet in your own Excel workbook

```bash
# Links the "Risks" sheet in Budget.xlsx → creates Budget.md.xlsx + Risks.md
node cli/sheetmd.mjs link Budget.xlsx Risks
```

*(Rather not install anything? Do the same in the **[browser editor](https://sheetmd.org/editor/)**. Your files stay in your browser. Don't have a workbook handy? Its [guide](https://sheetmd.org/editor/#guide) walks you through a pretend project, or try [`examples/project/`](examples/project/).)*

### 2. Inspect rules & propose a validated edit (as a human, script, or AI agent)

```bash
# See columns, dropdown lists, formulas, and rows
node cli/sheetmd.mjs show examples/project/Risks.md

# Propose a cell change (validated by the Atomic Gate, stamped, and queued for review)
node cli/sheetmd.mjs set examples/project/Risks.md R-02 Status "Done" --by "claude-code"

# Check a folder for rule violations or direct lone edits (exits 1 on error)
node cli/sheetmd.mjs check examples/project
```

### 3. Connect an AI Assistant via MCP (Claude Desktop, Grok Build (formerly Cursor), Copilot Studio)

```json
{
  "mcpServers": {
    "sheetmd": {
      "command": "node",
      "args": ["/path/to/sheetmd/mcp/server.mjs"]
    }
  }
}
```

Tools exposed: `sheetmd_show`, `sheetmd_set`, `sheetmd_add`, `sheetmd_extract`, `sheetmd_status`, `sheetmd_check`, `sheetmd_restore`.

### 4. Optional: Add Agent Skills & Hooks to a Repo

```bash
# Drops optional AGENTS.md, SKILL.md, Grok Build (formerly Cursor) rule & Claude Code hooks into your folder
node cli/sheetmd.mjs guard ./my-project
```

### 5. Embed SheetMD Into Your Own App (Obsidian, VS Code, Web, Tools)

```js
import { parse, check, reconcile, extractWorkbook } from './core/index.mjs';
```

Pure zero-dependency ESM JavaScript. *(Using the npm package? Replace `node cli/sheetmd.mjs` with `npx sheetmd`, and import from `'sheetmd'`.)*

---

## Use It With Git

```bash
# Stops a commit or push when a workbook and its linked text don't match, in every repository on this computer
npx sheetmd git on

# Adds the same check to every pull request on GitHub, for the whole team
npx sheetmd git protect
```

When it stops you, it shows what differs and the commands that fix it. `npx sheetmd allow Risks.sheet.md "reason"` lets two versions differ, and saves who allowed it and why.

If Git stops on a workbook because two branches changed it, `npx sheetmd merge` joins them row by row. See [Git](spec/GIT.md).

---

## Repository Map

| Path | Description |
| --- | --- |
| [`spec/`](spec/SPEC.md) | SheetMD v0.2 Open Specification: [SPEC](spec/SPEC.md), [MANIFESTO](spec/MANIFESTO.md), [FORMAT](spec/FORMAT.md), [PROTOCOL](spec/PROTOCOL.md), [TEMPLATE](spec/TEMPLATE.md), [STORAGE](spec/STORAGE.md), [GIT](spec/GIT.md) |
| [`core/`](core/index.mjs) | Pure zero-dependency JS reference engine (parser, 3-way merge, Atomic Gate, OOXML patcher, hash-chained history, extractor) |
| [`cli/`](cli/sheetmd.mjs) | Command-line runner (`link`, `show`, `set`, `add`, `check`, `status`, `sync`, `extract`, `guard`, `pack`, `unpack`, `git`, `accept`, `allow`, `merge`, `mcp`) |
| [`mcp/`](mcp/server.mjs) | Zero-dependency JSON-RPC 2.0 stdio MCP server |
| [`skills/`](skills/sheetmd/SKILL.md) | Optional multi-agent Skill (`SKILL.md`), `AGENTS.md`, Grok Build (formerly Cursor) rule, and Claude Code hooks |
| [`examples/project/`](examples/project/) | Real linked `Plan.md.xlsx` + `Risks.md` sample pair |
| [`editor/`](editor/README.md) | Source of the browser editor: a spreadsheet and text editor side by side, running the engine in the page |
| [`site/`](site/index.html) | Public website & illustrated walkthrough for [sheetmd.org](https://sheetmd.org) |
| [`tests/`](tests/sheetmd.test.mjs) | Conformance test suite (`npm test`) |

---

## Ecosystem & Commercial Excel Studio

SheetMD's specification, reference engine, CLI, Skills, and MCP server are **Apache-2.0 open source forever**.

- **Website & Walkthrough:** [sheetmd.org](https://sheetmd.org)
- **Browser Editor:** [sheetmd.org/editor](https://sheetmd.org/editor/)
- **Live Excel Authoring Studio:** Excel doesn't render Markdown natively. For live split-screen editing inside Excel — with visual template design, in-sheet change radar, one-click Review queues, Word/PDF publishing, and 30-day backups — see **[Ergoswift](https://ergoswift.tools)**.

<details>
<summary><strong>Recipient utilities:</strong> Need to inspect or extract Markdown from a standalone <code>.md.xlsx</code> without SheetMD installed?</summary>

- **Plain Excel:** Double-click `Plan.md.xlsx` — it opens as a normal workbook immediately.
- **CLI extract:** `node cli/sheetmd.mjs extract Plan.md.xlsx`
- **Local browser utility:** Open [sheetmd.org/view](https://sheetmd.org/view/) *(zero uploads, CSP `connect-src 'none'`)* or save [SheetMD-Viewer.html](site/dist/SheetMD-Viewer.html) for offline use.
- **Zero-tool unzip / AI assistant:** Rename a copy to `.zip` and read `customXml/item*.xml` (`path="markdown/<sheet>.md"`), or drop it into Microsoft Copilot / Claude / ChatGPT and ask it to extract the embedded SheetMD Markdown.

</details>

---

## Local Development & Contributing

```bash
npm run build    # Rebuild examples/project/Plan.md.xlsx & viewer bundle
npm test         # Run conformance tests
npm run preview  # Preview site locally at http://localhost:4322/ (or double-click preview.cmd)
```

Contributions, spec feedback, and third-party connectors are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).
Licensed under the [Apache License, Version 2.0](LICENSE). Copyright 2026 Ergoswift.

## Support Daniel’s work

[![Buy me a coffee](https://img.shields.io/badge/Buy_me_a_coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/danielmoriarty)
