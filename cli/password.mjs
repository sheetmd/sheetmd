/* Asks a person for a password, and keeps the reading password on this computer. See spec/LOCKING.md

   A password is typed in the terminal, or in a box on the screen when there's no terminal, such as when an AI agent runs the command.
   The box is how a person says yes: the agent sees that the command worked or didn't, and never what was typed.
   Passwords are never taken from a command, a setting or the environment, and never printed, except to a person who asked to see one. */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const WIN = process.platform === 'win32', terminal = () => !!(process.stdin.isTTY && process.stderr.isTTY), script = fileURLToPath(new URL('./password.ps1', import.meta.url));
/* A server or a script can say there's nobody to ask. Then everything that needs a person stops. */
const nobody = () => process.env.SHEETMD_NO_PROMPT === '1' || !!process.env.CI;
export const windows = o => new Promise(done => {
  const c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }); let s = ''; c.stdout.setEncoding('utf8'); c.stdout.on('data', d => { s += d; }); c.stdin.on('error', () => {});
  c.on('error', () => done(null)); c.on('close', () => { try { done(JSON.parse(s).value ?? null); } catch { done(null); } }); c.stdin.end(JSON.stringify({ ...o, from: process.pid }));
});

/* ---------- In a terminal ---------- */
function hidden(label) {
  return new Promise(done => {
    const i = process.stdin, e = process.stderr; let s = ''; e.write(label); i.setRawMode(true); i.resume(); i.setEncoding('utf8');
    const end = v => { i.off('data', on); i.setRawMode(false); i.pause(); e.write('\n'); done(v); }, on = d => { for (const c of d) { if (c === '\r' || c === '\n') return end(s); if (c === '\u0003' || c === '\u0004' || c === '\u001b') return end(null); if (c === '\u007f' || c === '\b') s = [...s].slice(0, -1).join(''); else if (c >= ' ') s += c; } }; i.on('data', on);
  });
}
const key = label => new Promise(done => { const i = process.stdin; process.stderr.write(label); i.setRawMode(true); i.resume(); i.once('data', d => { i.setRawMode(false); i.pause(); process.stderr.write('\n'); done(d.toString()); }); });
const say = o => process.stderr.write(`${[o.note, o.title, o.words, ...(o.lines || []).map(l => `  ${l}`)].filter(Boolean).join('\n')}\n`);

/* ---------- The person ---------- Tests put a pretend one here. */
export const person = {
  here: () => !nobody() && (terminal() || WIN),
  /* { title, words, lines, note, label, button, twice, least }. Gives the password, or null if they said no or there's nobody to ask. */
  async ask(o) {
    if (nobody()) return null; if (!terminal()) return WIN ? windows({ do: 'ask', ...o }) : null; say(o);
    for (;;) { const a = await hidden(`${o.label}: `); if (!a) return null; if (o.least && a.length < o.least) { process.stderr.write(`Use at least ${o.least} characters.\n`); continue; } if (o.twice && await hidden('Type it again: ') !== a) { process.stderr.write('Those two are different.\n'); continue; } return a; }
  },
  async confirm(o) { if (nobody()) return false; if (!terminal()) return WIN ? await windows({ do: 'confirm', ...o }) === true : false; say(o); return /^y/i.test(await key(`${o.button}? Press y for yes, or any other key for no: `)); },
  /* Shows a password to a person. In a terminal it's on a screen of its own that goes away again, so it isn't left in the scrollback. */
  async show(o) { if (nobody()) return false; if (!terminal()) return WIN ? await windows({ do: 'show', button: 'Copy', ...o }) === true : false; process.stderr.write('\u001b[?1049h\u001b[H'); try { say(o); process.stderr.write(`\n  ${o.password}\n`); await key('\nPress any key to clear this.'); } finally { process.stderr.write('\u001b[?1049l'); } return true; },
};
/* Reading passwords this computer remembers, by name. A workbook password is never kept. */
export const saved = {
  works: WIN,
  read: name => WIN ? windows({ do: 'read', name }) : Promise.resolve(null),
  write: async (name, password, about) => WIN ? await windows({ do: 'write', name, password, about }) === true : false,
  remove: async name => WIN ? await windows({ do: 'delete', name }) === true : false,
};
