<p align="center">
  <img src="assets/sheetmd-logo.jpg" alt="SheetMD logo" width="160" />
</p>

<h1 align="center">SheetMD</h1>

<p align="center">
  <strong>The open, lossless, human-governed protocol bridging Markdown, Git, AI agents, and Excel workbooks (<code>.md.xlsx</code>).</strong><br/>
  <em>An initiative of <a href="https://ergoswift.tools">Ergoswift</a> · Apache-2.0 Licence · Zero dependencies · Local-first</em>
</p>

<p align="center">
  <a href="https://sheetmd.org"><strong>Website (sheetmd.org)</strong></a> ·
  <a href="https://sheetmd.org/view/"><strong>Zero-Upload Viewer</strong></a> ·
  <a href="spec/SPEC.md"><strong>Open Spec v0.2</strong></a> ·
  <a href="spec/MANIFESTO.md"><strong>7-Rule Manifesto</strong></a> ·
  <a href="examples/project/"><strong>Sample Project</strong></a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-Apache--2.0-0f766e?style=flat-square" alt="Apache-2.0 Licence" /></a>
  <a href="spec/SPEC.md"><img src="https://img.shields.io/badge/spec-v0.2%20draft-107c41?style=flat-square" alt="Spec v0.2 Draft" /></a>
  <img src="https://img.shields.io/badge/dependencies-0-0f766e?style=flat-square" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/node-%3E%3D20-107c41?style=flat-square" alt="Node 20+" />
</p>

---

## Why SheetMD?

AI agents, developers, and Git live in plain-text **Markdown**. Almost every business runs on **Microsoft Excel**.

- **One-way converters** (Excel → Markdown) drift out of sync the moment anyone edits either file.
- **Scripts rewriting `.xlsx` directly** (`openpyxl`, `pandas`, etc.) silently wipe out charts, pivot tables, conditional colours, formulas, and human trust.
- **Copy-pasting Markdown into Excel** dumps raw `**bold**` symbols into cells and destroys structure.

**SheetMD** defines an open, local-first file convention and zero-dependency reference engine so **humans in Excel** and **AI agents / developers in Markdown** work safely on one agreed record:

```text
My Project/
├── Plan.md.xlsx        # Standard Excel workbook — opens in plain Excel with zero plugins
├── Risks.md            # Linked Markdown copy (table or document layout) + tamper-evident stamp
├── Requirements.md     # One linked .md per chosen sheet
└── AGENTS.md           # Optional agent guidance pointing to SheetMD CLI / Skill / MCP
```

| Guarantee | How SheetMD Enforces It |
| --- | --- |
| **Nothing dropped silently** | Values & merges (`↑`, `←`) live in GitHub-Flavored Markdown; colours, rules, widths, formulas, dropdowns, and charts live in a hidden `<!-- excel -->` comment; pivots & macros stay untouched in the workbook. |
| **100% standard files** | `Plan.md.xlsx` opens in plain Excel anywhere. Embedded sync state, hash-chained history, and plain-CDATA Markdown travel inside standard Excel Custom XML Parts (`https://sheetmd.org/ns/1`). |
| **Three-way field sync** | Compares Sheet, Markdown, and Last Agreed Base field by field. Disagreements show **both** values — never "newest wins." |
| **Atomic validation gate** | External or AI edits are checked as one transaction. Any rule violation (deleted row, overwritten formula, invalid dropdown, broken stamp) holds the entire change back with exact line numbers. |
| **Agents propose. Humans dispose.** | AI tools use the SheetMD CLI, Agent Skill, or MCP server, sign their name on the stamp, and wait for human approval. Text starting with `=` stays literal text and can never execute as a formula. |

---

## Try It Right Now

### 1. Zero-Install Browser Viewer (No Server, No Uploads)
- Open **[sheetmd.org/view](https://sheetmd.org/view/)** *(locked with `Content-Security-Policy: connect-src 'none'` — mathematically incapable of uploading your file)*, **or**
- Download **[SheetMD-Viewer.html](site/dist/SheetMD-Viewer.html)**, turn off your Wi-Fi, double-click it, and drop any `.md.xlsx` (or plain `.xlsx`) onto it to read formatted Markdown, inspect hash-chained history, and download `.md` files.

### 2. Zero-Tool Unzip (Or Ask Copilot / ChatGPT / Claude)
Every `.md.xlsx` embeds a plain-text `sheetmd-readme.txt` and unescaped CDATA Markdown inside `customXml/`:
1. Copy `Plan.md.xlsx` and rename it to `Plan.md.zip`.
2. Open `customXml/` and view `item*.xml` in Notepad — look for `path="markdown/<sheet>.md"`.
3. Or drop `Plan.md.xlsx` into **Microsoft Copilot, Claude, or ChatGPT** and ask it to extract the embedded SheetMD Markdown.

### 3. CLI & Agent Workflows (Node 20+, Zero Dependencies)

```bash
# Inspect columns, dropdown rules, and rows of a linked file
node cli/sheetmd.mjs show examples/project/Risks.md

# Propose a validated, stamped cell edit (waits for human review)
node cli/sheetmd.mjs set examples/project/Risks.md R-02 Status "Done" --by "claude-code"

# Extract embedded Markdown & verify hash-chained history from a .md.xlsx
node cli/sheetmd.mjs extract examples/project/Plan.md.xlsx

# Verify stamps & rules across a folder (exits 1 on error — great for Git / CI)
node cli/sheetmd.mjs check examples/project

# Install AGENTS.md, Agent Skill, Cursor rule & Claude Code hooks into a folder
node cli/sheetmd.mjs guard ./my-project
```

*(Once published to npm as `sheetmd`, replace `node cli/sheetmd.mjs` with `npx sheetmd`.)*

### 4. MCP Server (Claude Desktop, Cursor, Copilot Studio)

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

### 5. Build SheetMD Into Your Own App

```js
import { parse, check, reconcile, extractWorkbook } from './core/index.mjs';
```

Pure zero-dependency ESM JavaScript — ready for Obsidian plugins, VS Code extensions (e.g. Sheetmark), Google Sheets / LibreOffice connectors, or web apps.

---

## Repository Map

| Path | Description |
| --- | --- |
| [`spec/`](spec/SPEC.md) | SheetMD v0.2 Open Specification: [SPEC](spec/SPEC.md), [MANIFESTO](spec/MANIFESTO.md), [FORMAT](spec/FORMAT.md), [PROTOCOL](spec/PROTOCOL.md), [TEMPLATE](spec/TEMPLATE.md), [STORAGE](spec/STORAGE.md) |
| [`core/`](core/index.mjs) | Pure zero-dependency JS reference engine (parser, 3-way merge, Atomic Gate, OOXML patcher, hash-chained history, extractor) |
| [`cli/`](cli/sheetmd.mjs) | Command-line runner (`show`, `set`, `add`, `extract`, `submit`, `restore`, `status`, `check`, `sync`, `link`, `backup`, `pack`, `unpack`, `guard`, `mcp`) |
| [`mcp/`](mcp/server.mjs) | Zero-dependency JSON-RPC 2.0 stdio MCP server |
| [`skills/`](skills/sheetmd/SKILL.md) | Multi-agent Skill (`SKILL.md`), `AGENTS.md`, Cursor rule, and Claude Code hooks |
| [`site/`](site/index.html) | Public website for [sheetmd.org](https://sheetmd.org), CSP-locked viewer (`/view/`), and standalone offline `SheetMD-Viewer.html` |
| [`examples/project/`](examples/project/) | Real linked `Plan.md.xlsx` + `Risks.md` + `AGENTS.md` sample |
| [`tests/`](tests/sheetmd.test.mjs) | Conformance test suite (`npm test`) |

---

## Local Development

```bash
npm run build    # Rebuild examples/project/Plan.md.xlsx + offline SheetMD-Viewer.html
npm test         # Run conformance test suite
npm run preview  # Start local website preview at http://localhost:4322/ (or double-click preview.cmd on Windows)
```

---

## Ecosystem & Sustainability

SheetMD's specification, reference engine, CLI, Agent Skills, MCP server, and local browser viewer are **Apache-2.0 open source forever**.

- **Website & Docs:** [sheetmd.org](https://sheetmd.org)
- **Commercial Excel Studio:** For live side-by-side WYSIWYG Markdown editing inside Microsoft Excel — with visual drag-and-drop templates, red/yellow in-sheet change radar, one-click Review queues, Word/PDF publishing, and continuous 30-day backups — see **[Ergoswift](https://ergoswift.tools)**.

---

## Contributing & Licence

Issues, spec feedback, and third-party connectors are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

Licensed under the [Apache License, Version 2.0](LICENSE). Copyright 2026 Ergoswift.
