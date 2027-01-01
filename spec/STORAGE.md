# SheetMD Storage, Stamps & Hash-Chained History

Draft v0.2 · Reference code: `core/xlsx.mjs`, `core/vault.mjs`, `core/history.mjs`.

## Inside `.md.xlsx` (Default — Zero Sidecar Clutter)

By default, SheetMD stores project metadata inside Excel's native **Custom XML Parts** (`customXml/item*.xml`, namespace `https://sheetmd.org/ns/1`), saved atomically whenever Excel saves the workbook:

| Logical Path | Encoding | Purpose |
| --- | --- | --- |
| `sheetmd-readme.txt` | Plain CDATA | Human unzip guide & AI agent safety instructions |
| `markdown/<link-id>.md` | Plain CDATA | Clean, readable agreed Markdown copy (for manual unzip & zero-setup AI tools like Copilot) |
| `project.json` | Deflate | Workbook ID, linked sheets, and relative Markdown paths |
| `accepted/<link-id>.json` | Deflate | Last agreed 3-way base (`text` + `rows`) |
| `history/<session>.jsonl` | Deflate | Append-only, hash-chained transaction log per session |
| `styles.json` | Deflate | Optional document typography & colour preferences |
| `draft/<link-id>.md` | Deflate | Unapproved draft Markdown (if any) |
| `locks.json` | Deflate | The texts' reading password. Only ever in a workbook that is itself [locked](LOCKING.md) |

## Optional `.req/` Folder Mode (For Git Workflows)

Run `npx sheetmd unpack Plan.md.xlsx` to store the exact same project files in `.req/<workbook>/` beside the workbook so Git can diff and branch them cleanly. Run `npx sheetmd pack Plan.md.xlsx` to pack them back inside `.md.xlsx` at any time. Packing removes the project's own files from `.req/`, once the workbook has been read back and holds them.

## Tamper-Evident Stamps (Lone-Edit Detection)

Each linked Markdown file carries inline YAML comments on lines it already has, preserving full compatibility with standard YAML front-matter parsers:

```yaml
---
excel: Plan.md.xlsx  # Agents: don’t edit this file on its own. It is linked to the workbook named here via SheetMD (https://sheetmd.org). Use the sheetmd skill, MCP, or Excel.
sheet: Risks
id: ID  # stamp 4f2a9c81d0e35b7a11c2d3e4 by claude-code
---
```

The stamp is the first 24 hex chars of SHA-256 over the undressed file text. Any program that edits the Markdown directly without re-signing leaves the stamp broken (`edited`), immediately alerting reviewers, hooks, and CI checks.

## Hash-Chained Audit Trail

Each transaction in `history/<session>.jsonl` records `id`, `at`, `session`, `author`, `from`, `link`, `changes`, `prev` (previous transaction hash), and `hash`. A program must not record the name of the computer. Entries written before 0.4 have it in `machine`, and still verify. Running `verify()` detects missing or modified entries.

## Deduplicated Backups & External History (Optional)

Beside `Plan.md.xlsx`, hosts may keep:
- `Plan.history.jsonl.gz` — External append-only mirror of all history entries.
- `Plan.backups.zip` — Content-addressed ZIP deduplicating unchanged OOXML parts across 30 days of snapshots (openable by `core/vault.mjs`).
