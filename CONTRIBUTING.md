# Contributing to SheetMD

Thank you for your interest in **SheetMD** — an open protocol bridging Markdown, Git, AI agents, and Excel workbooks (`.md.xlsx`). *An initiative of [Ergoswift](https://ergoswift.tools).*

## Ways to Contribute

- **Protocol & Spec Feedback:** Open an issue with edge cases in [`spec/`](spec/SPEC.md) (e.g. Excel formatting quirks, merged cells, formula safety, template ergonomics, or AI agent workflows).
- **Connectors & Integrations:** Build a connector for Obsidian, VS Code (e.g. Sheetmark), Google Sheets, LibreOffice, Python, or Rust against the conformance spec and [`core/`](core/index.mjs).
- **Core Engine, CLI, Skills & MCP:** Keep `core/`, `cli/`, and `mcp/` **zero-dependency** pure Node 20+ JavaScript.
- **Website & Viewer:** Edit [`site/index.html`](site/index.html) or [`scripts/viewer-template.html`](scripts/viewer-template.html) (never edit generated files in `site/view/` directly — run `npm run build` to regenerate them).

## Local Checks Before Opening a Pull Request

```bash
npm run build
npm test
```

## Licence

All contributions are licensed under the [Apache License, Version 2.0](LICENSE).
