#!/usr/bin/env node
/* SheetMD MCP Server (stdio, JSON-RPC 2.0, zero dependencies, Apache-2.0).
   Exposes validated, stamped SheetMD operations to Claude Desktop, Cursor, Copilot Studio, and other MCP clients. */
import { createInterface } from 'node:readline';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { show, set, add, restore, status, checkAll, extract } from '../cli/sheetmd.mjs';
import { open, say } from '../cli/open.mjs';

const SERVER_INFO = { name: 'sheetmd', version: '0.4.0' };
const PROTOCOL_VERSION = '2024-11-05';

const TOOLS = [
  {
    name: 'sheetmd_open',
    description: 'Open a workbook for a person to see and edit. Returns a private link to the SheetMD editor that only works on this computer. Give the person the link, and open it in your built-in browser or side panel if you have one. What you propose with sheetmd_set and sheetmd_add then shows up there straight away for them to accept or reject. Accept, Reject and Save on that page are the person’s decisions: never press them yourself.',
    inputSchema: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'Path to the workbook (e.g. Plan.md.xlsx) or a Markdown file linked to it' },
        person: { type: 'string', description: 'Optional name of the person who will be editing, if they have told you it. Their changes are saved under it, so never put an agent’s name here.' }
      },
      required: ['file']
    }
  },
  {
    name: 'sheetmd_show',
    description: 'Inspect a SheetMD-linked Markdown file: shows linked workbook, columns, validation/dropdown rules, and rows (or one specific row by ID).',
    inputSchema: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'Path to the linked Markdown file (e.g. Risks.md)' },
        id: { type: 'string', description: 'Optional row ID to inspect in full (e.g. R-02)' }
      },
      required: ['file']
    }
  },
  {
    name: 'sheetmd_set',
    description: 'Propose a validated, stamped cell edit to a SheetMD-linked Markdown file. Checked by the Atomic Gate and queued for human approval.',
    inputSchema: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'Path to the linked Markdown file' },
        id: { type: 'string', description: 'Row ID to update' },
        column: { type: 'string', description: 'Column name to update' },
        value: { type: 'string', description: 'New cell value (formula cells cannot be overwritten)' },
        by: { type: 'string', description: 'Agent or user name stamped on the proposal (default: mcp-agent)' }
      },
      required: ['file', 'id', 'column', 'value']
    }
  },
  {
    name: 'sheetmd_add',
    description: 'Propose adding a new row to a SheetMD-linked Markdown file. Validated against column rules and queued for human approval.',
    inputSchema: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'Path to the linked Markdown file' },
        values: { type: 'object', additionalProperties: { type: 'string' }, description: 'Map of column names to string values' },
        by: { type: 'string', description: 'Agent or user name stamped on the proposal (default: mcp-agent)' }
      },
      required: ['file', 'values']
    }
  },
  {
    name: 'sheetmd_extract',
    description: 'Extract embedded Markdown documents and verified hash-chained history from a .md.xlsx workbook without opening Excel.',
    inputSchema: {
      type: 'object',
      properties: {
        workbook: { type: 'string', description: 'Path to the .md.xlsx (or .xlsx) workbook' },
        sheet: { type: 'string', description: 'Optional sheet name to return its full Markdown text' }
      },
      required: ['workbook']
    }
  },
  {
    name: 'sheetmd_status',
    description: 'Check sync status and lone edits across all SheetMD workbooks in a folder.',
    inputSchema: {
      type: 'object',
      properties: {
        folder: { type: 'string', description: 'Directory to inspect (defaults to current working directory)' }
      }
    }
  },
  {
    name: 'sheetmd_check',
    description: 'Run the SheetMD integrity & rule gate across a folder. Reports broken stamps, held changes, or missing files.',
    inputSchema: {
      type: 'object',
      properties: {
        folder: { type: 'string', description: 'Directory to check (defaults to current working directory)' }
      }
    }
  },
  {
    name: 'sheetmd_restore',
    description: 'Restore a linked Markdown file back to the workbook’s last agreed copy (preserving the edited copy beside it).',
    inputSchema: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'Path to the linked Markdown file' }
      },
      required: ['file']
    }
  }
];

async function runTool(name, args = {}) {
  const capture = async fn => { const lines = []; const n = await fn(l => lines.push(l)); return { n, text: lines.join('\n') || 'All linked files matched.' }; };
  if (name === 'sheetmd_open') return `${say(await open(args.file, args.person || ''))}\n\nShow the person this link, and open it in your built-in browser if you have one. Accept, Reject and Save on that page are theirs to press, not yours.`;
  if (name === 'sheetmd_show') return await show(args.file, args.id);
  if (name === 'sheetmd_set') return await set(args.file, args.id, args.column, String(args.value ?? ''), args.by || 'mcp-agent');
  if (name === 'sheetmd_add') return await add(args.file, args.values || {}, args.by || 'mcp-agent');
  if (name === 'sheetmd_restore') return await restore(args.file);
  if (name === 'sheetmd_status') return (await capture(say => status(resolve(args.folder || '.'), say))).text;
  if (name === 'sheetmd_check') {
    const r = await capture(say => checkAll(resolve(args.folder || '.'), say));
    return r.n ? `Found ${r.n} issue(s):\n${r.text}` : 'OK — all linked files valid and stamped.';
  }
  if (name === 'sheetmd_extract') {
    const info = await extract(args.workbook);
    if (args.sheet) {
      const l = info.links.find(x => x.sheet.toLowerCase() === args.sheet.toLowerCase());
      if (!l) throw Error(`Sheet “${args.sheet}” not found. Available: ${info.links.map(x => x.sheet).join(', ')}`);
      return l.markdown;
    }
    return JSON.stringify({
      filename: info.filename,
      isSheetMD: info.isSheetMD,
      integrity: info.integrity,
      historyCount: info.history.length,
      links: info.links.map(l => ({ sheet: l.sheet, md: l.md, rows: l.rows.length, columns: l.columns, markdown: l.markdown }))
    }, null, 2);
  }
  throw Error(`Unknown tool: ${name}`);
}

export async function handleMessage(msg) {
  const { id, method, params } = msg;
  if (method === 'notifications/initialized') return null;
  if (method === 'initialize') {
    return { jsonrpc: '2.0', id, result: { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: SERVER_INFO } };
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  if (method === 'tools/call') {
    try {
      const text = await runTool(params?.name, params?.arguments || {});
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }] } };
    } catch (e) {
      return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: e.message }] } };
    }
  }
  if (id !== undefined) return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
  return null;
}

export function startServer() {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async line => {
    const s = line.trim();
    if (!s) return;
    try {
      const res = await handleMessage(JSON.parse(s));
      if (res) process.stdout.write(JSON.stringify(res) + '\n');
    } catch (e) {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: e.message } }) + '\n');
    }
  });
}

const isMain = () => { try { return process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (isMain()) startServer();
