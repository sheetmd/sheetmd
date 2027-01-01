# SheetMD Open Specification (Draft v0.2)

*An initiative of [Ergoswift](https://ergoswift.tools) · Apache-2.0*

SheetMD is a local-first, lossless, human-governed protocol for keeping an Excel workbook (`.md.xlsx`) and one or more plain Markdown files (`.md`) matched over time — across human editors, Git branches, and AI agents.

## Specification Documents

| Document | Defines |
| --- | --- |
| [MANIFESTO.md](MANIFESTO.md) | The 7 non-negotiable design principles |
| [FORMAT.md](FORMAT.md) | Markdown table syntax, merge arrows (`↑`, `←`), and the hidden `<!-- excel -->` formatting block |
| [TEMPLATE.md](TEMPLATE.md) | Declarative item/document layout (`heading`, `list`, `text`, `table`, `collapsed`, `hidden`) and `check:` validation rules |
| [PROTOCOL.md](PROTOCOL.md) | Field-level 3-way reconciliation, idempotency, conflict handling, and atomic hold-back rules |
| [STORAGE.md](STORAGE.md) | `.md.xlsx` Custom XML Parts (`https://sheetmd.org/ns/1`), `.req/` Git mode, tamper-evident stamps, and hash-chained history |
| [GIT.md](GIT.md) | What to check before a commit, push or pull request, allowed differences, and joining two branches |
| [LOCKING.md](LOCKING.md) | Experimental: workbooks and text files that need a password, and what can be checked without one |

## How a `.md.xlsx` File Is Structured

A `.md.xlsx` file is a standard OOXML Excel workbook (a ZIP archive) carrying SheetMD metadata inside Excel's native **Custom XML Parts** (`customXml/item*.xml`, namespace `https://sheetmd.org/ns/1`):

- **`sheetmd-readme.txt`** *(plain CDATA)* — Self-describing instructions for humans who unzip the file and for AI agents (e.g. Microsoft Copilot, ChatGPT, Claude) that inspect the workbook directly.
- **`markdown/<link-id>.md`** *(plain CDATA)* — Unescaped, human-readable agreed Markdown copy of each linked sheet.
- **`project.json`**, **`accepted/<link-id>.json`**, **`history/<session>.jsonl`**, **`styles.json`** *(deflate-packed)* — Canonical sync state, 3-way base, and hash-chained audit trail.

Implementations MUST also read legacy `https://ergoswift.tools/req/1` parts seamlessly.

## Extracting Markdown Manually (Zero Software Required)

Because `.md.xlsx` is a standard ZIP archive with plain CDATA Markdown parts, anyone can recover the Markdown on any operating system without installing anything:

1. Make a copy of `Plan.md.xlsx` and rename the extension from `.md.xlsx` to `.zip`.
2. Double-click the `.zip` file and open the `customXml/` folder.
3. Open the `item*.xml` files in Notepad or any text editor:
   - Look for `path="sheetmd-readme.txt"` for the overview.
   - Look for `path="markdown/<sheet>.md"` and copy the plain Markdown between `<![CDATA[` and `]]>`.

Alternatively, open the file locally in the zero-upload viewer at `https://sheetmd.org/view` (or the offline `SheetMD-Viewer.html`), run `npx sheetmd extract Plan.md.xlsx`, or drop the file into any AI assistant with file reading (such as Microsoft Copilot, Claude, or ChatGPT) and ask it to extract the embedded SheetMD Markdown.

## Conformance Levels

- **Level 1 — Reader / Extractor:** Reads `.md.xlsx` Custom XML Parts, extracts Markdown, verifies stamps and hash-chained history.
- **Level 2 — Agent / CLI Tool:** Parses linked `.md` files, validates edits against the Atomic Gate, signs tamper-evident stamps, and queues proposals for review.
- **Level 3 — Full Bidirectional Host:** Performs 3-way field reconciliation, applies accepted changes to the spreadsheet without destroying native workbook objects, and records hash-chained history.
