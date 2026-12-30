#!/usr/bin/env node
/* SheetMD watcher (prototype, Windows only). Tells you when linked files are out of step, in conflict, or hold an edit that breaks a rule (Apache-2.0).
   This file starts and stops things. look.mjs does the checking and tray.ps1 draws the icon, menu and notifications. */
import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
import { userInfo } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Watcher, brief } from './look.mjs';

const HELP = `Watches folders for linked SheetMD files that need a look, and shows a Windows notification.

  node watcher/watcher.mjs "C:\\My project"    start, or add a folder if it's already running
  node watcher/watcher.mjs --stop             stop
    --here                                    stay in this window and print what it finds (Ctrl+C stops it)
    --sync                                    also update Markdown from Excel. Without this, no files are changed`;

const ME = fileURLToPath(import.meta.url), PIPE = process.env.SHEETMD_WATCHER_PIPE || `\\\\.\\pipe\\sheetmd-watcher-${userInfo().username.replace(/[^\w.-]/g, '_')}`;
const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/* Talks to a watcher that's already running. Gives null if there isn't one. */
const ask = msg => new Promise((done, fail) => {
  let got = ''; const c = createConnection(PIPE, () => c.write(JSON.stringify(msg) + '\n')); c.setEncoding('utf8');
  c.on('data', d => { got += d; }).on('end', () => done(got || 'Done.')).on('error', e => e.code === 'ENOENT' ? done(null) : fail(e));
});

/* Starts the same program again with no window, and waits until its icon is showing. */
const inBackground = args => new Promise((done, fail) => {
  const kid = spawn(process.execPath, [ME, '--here', ...args], { cwd: dirname(ME), detached: true, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  kid.once('message', m => { kid.disconnect(); kid.unref(); m.error ? fail(Error(m.error)) : done(); }).once('exit', () => fail(Error('The watcher closed before it could start. Run it again with --here to see why.'))).once('error', fail);
});

async function run(folders, syncing) {
  const log = s => console.log(`${new Date().toLocaleTimeString()}  ${s}`);
  /* Started through cmd because Windows closes a program that Node starts directly the moment Node goes, and the icon has to stay long enough to say that watching has stopped. */
  const system = join(process.env.SystemRoot || 'C:\\Windows', 'System32'), tray = spawn(join(system, 'cmd.exe'), ['/d', '/c', join(system, 'WindowsPowerShell\\v1.0\\powershell.exe'), ...'-NoProfile -STA -ExecutionPolicy Bypass -File tray.ps1'.split(' ')], { cwd: dirname(ME), windowsHide: true });
  const show = m => tray.stdin.write(JSON.stringify(m) + '\n'), note = (level, title, text) => show({ type: 'note', level, title: title.slice(0, 60), text });
  tray.stdin.on('error', () => {}); let faults = ''; tray.stderr.setEncoding('utf8').on('data', d => { faults += d; console.error(d.trimEnd()); });

  let stopping = false;
  const stop = () => { if (stopping) return; stopping = true; watcher.close(); server.close(); show({ type: 'bye' }); tray.stdin.end(); setTimeout(() => tray.kill(), 3000).unref(); };
  const state = () => { const all = watcher.issues, level = all[0]?.level || 'ok', n = watcher.count; show({ type: 'state', level, syncing: watcher.syncing, folders: watcher.roots, issues: all.map(i => ({ ...i, text: [i.what, i.tail].filter(Boolean).join(' ') })), summary: all.length ? `${many(all.length, 'file')} need${all.length === 1 ? 's' : ''} a look` : !watcher.roots.length ? 'No folder is being watched' : n ? `${many(n, 'linked file')}, all matched` : 'No linked files found' }); };
  const watcher = new Watcher({
    syncing,
    onSaid: text => { log(text); note('ok', 'SheetMD', text); },
    onChange: (all, news) => {
      state(); if (!all.length) log(watcher.count ? 'All matched.' : 'No linked files found.');
      for (const i of news) log(`${i.level === 'red' ? 'Red   ' : 'Yellow'}  ${i.label}: ${[i.what, i.tail].filter(Boolean).join(' ')}`);
      if (news.length === 1) note(news[0].level, news[0].label, brief(news[0])); else if (news.length) note(news[0].level, `${news.length} files need a look`, `${news.map(i => i.label).join(', ').slice(0, 170)}. Click the SheetMD icon to see why.`);
    }
  });
  const add = async dirs => { await watcher.add(...dirs); log(`Watching ${watcher.roots.join(', ')}`); };

  /* What the person chose in the menu. */
  const chose = {
    ready: async () => { if (folders.length) await add(folders); else { state(); show({ type: 'ask' }); } if (process.connected) process.send({ ok: true }); },
    shown: m => log(`Shown by Windows: ${m.title}`),
    add: m => add([m.folder]),
    sync: m => { log(m.on ? 'Syncing is on.' : 'Syncing is off.'); return watcher.setSyncing(m.on); },
    restore: async m => { const said = await watcher.putBack(m.key); log(said); note('ok', 'SheetMD', said); },
    stop
  };
  createInterface({ input: tray.stdout }).on('line', async l => { let m; try { m = JSON.parse(l); } catch { return; } try { await chose[m.do]?.(m); } catch (e) { log(e.message); note('red', 'SheetMD', e.message.slice(0, 200)); } });

  /* Lets a second start add a folder here, and lets --stop work even if the icon is hidden. */
  const server = createServer(c => { c.on('error', () => {}); createInterface({ input: c }).once('line', async l => { let said; try { const m = JSON.parse(l); if (m.do === 'stop') { said = 'Stopped.'; setTimeout(stop, 50); } else if (m.folders?.length) { await add(m.folders); said = `Already running. It’s now watching:\n${watcher.roots.map(r => `  ${r}`).join('\n')}`; } else { show({ type: 'ask' }); said = 'Already running. Choose a folder in the window that opened.'; } } catch (e) { said = e.message; } c.end(said); }); });
  server.on('error', e => { log(`--stop won’t work this time: ${e.message}`); }).listen(PIPE);

  process.on('SIGINT', stop).on('SIGTERM', stop);
  process.exitCode = await new Promise(done => tray.once('error', e => { faults ||= e.message; done(1); }).once('exit', code => done(stopping ? 0 : code || 1)));
  if (!stopping && process.connected) process.send({ error: `The icon couldn’t be shown. ${faults.trim().split('\n')[0]}` });
  watcher.close(); server.close(); log(process.exitCode ? 'The icon closed, so watching has stopped.' : 'Stopped.');
}

async function main(args) {
  const has = f => { const i = args.indexOf(f); if (i >= 0) args.splice(i, 1); return i >= 0; };
  if (has('--help') || has('-h')) return console.log(HELP);
  if (process.platform !== 'win32') throw Error('This only runs on Windows. On other systems use: node cli/sheetmd.mjs watch <folder>');
  if (has('--stop')) return console.log(await ask({ do: 'stop' }) || 'It isn’t running.');
  const here = has('--here'), syncing = has('--sync'), odd = args.find(a => a.startsWith('--')); if (odd) throw Error(`${odd} isn’t an option.\n\n${HELP}`);
  const folders = args.map(a => resolve(a.replace(/"$/, ''))); for (const f of folders) if (!existsSync(f) || !statSync(f).isDirectory()) throw Error(`${f} isn’t a folder.`);
  const said = await ask({ do: 'add', folders }); if (said) return console.log(syncing ? `${said}\nTo turn syncing on, use the icon’s menu.` : said);
  if (here) return run(folders, syncing);
  await inBackground([...(syncing ? ['--sync'] : []), ...folders]);
  console.log(`${folders.length ? `Watching ${folders.join(', ')}` : 'Started. Choose a folder in the window that opened.'}\nLook for the SheetMD icon near the clock. It may be behind the ^ arrow.\nTo stop, right-click the icon and choose Stop watching, or run this again with --stop.`);
}
main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
