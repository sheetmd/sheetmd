/* "sheetmd lock", "unlock" and "send". See spec/LOCKING.md. Experimental, and not independently reviewed.
   Each one needs a person, because each one needs a password or shows one. An agent can start it, and never sees what's typed. */
import { existsSync } from 'node:fs';
import { dirname, basename, resolve, relative } from 'node:path';
import { linked, DiskFs } from './sheetmd.mjs';
import { git } from './git.mjs';
import { LockFs, LockHost, Ring, asker, stop, RUN, quote, lockSays } from './locks.mjs';
import { person, saved } from './password.mjs';
import { copies, bookOf, isBook, isText } from '../core/commit.mjs';
import { LOCKS, isLockedBook, newKey, peek, lockCopy } from '../core/lock.mjs';
import { dress, undress, stem, folder } from '../core/vault.mjs';
import { Zip } from '../core/zip.mjs';
import { writeKept } from '../core/xlsx.mjs';
import * as P from '../core/project.mjs';

const slash = p => p.replace(/\\/g, '/'), full = p => slash(resolve(p)), name = p => p.replace(/^.*\//, ''), dec = new TextDecoder(), utf = s => new TextEncoder().encode(s), LEAST = 12;
const need = () => { if (!person.here()) stop('person', 'This needs a password, so a person has to do it. Run it in a terminal, where it can ask.'); };
/* A workbook, or a text that leads to one. */
async function bookFor(file) {
  const f = full(file); if (!existsSync(f)) stop('missing', `${basename(file)} can’t be found.`); if (isBook(f)) return f; const raw = isText(f) && dec.decode(await new DiskFs(dirname(f)).read(f)), b = raw && P.head(raw).excel && P.joinPath(f, P.head(raw).excel);
  if (!b) stop('missing', `${basename(f)} isn’t a workbook, or a text file that’s linked to one.`); if (!existsSync(b)) stop('missing', `${basename(f)} is linked to ${name(b)}, which can’t be found.`); return b;
}
async function textsOf(fs, book) { const out = []; for (const p of (await fs.list()).filter(isText)) { const raw = await fs.read(p), t = raw && dec.decode(raw); if (t && bookOf(p, t) === book) out.push([p, t]); } return out; }
const wordsFor = l => l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] || '';
/* Has Git already got readable versions? They stay readable, and only a person can decide what to do about that. */
function inGit(files) { try { const cwd = dirname(files[0]); return !!git(['log', '-1', '--format=%h', '--', ...files.map(f => slash(relative(cwd, f)))], { cwd, ok: true })?.trim(); } catch { return false; } }

async function open(book, why, mend) {
  const h = new LockHost(new LockFs(new DiskFs(dirname(book)), asker(why))); h.fs.mend = mend; h.all = await h.fs.list(); if (h.locked({ path: book })) stop('busy', `${name(book)} is open in Excel. Close it first.`);
  if (h.all.includes(`${folder(book)}.req/${stem(book)}/project.json`)) stop('refused', `${name(book)} keeps its SheetMD data in a .req folder, which anyone can read. Move it back inside first: ${RUN} pack ${quote(name(book))}`); return [h, await h.open(book)];
}

/* ---------- Lock ---------- */
export async function lock(file, { fresh = false } = {}, say = console.log) {
  const book = await bookFor(file), b = name(book), disk = new DiskFs(dirname(book)), was = isLockedBook(await disk.first(book)); need();
  const keeps = saved.works ? ' The reading password is saved on this computer, so programs here, including AI agents, can still read the text.' : '';
  const why = { title: fresh ? `Change the reading password of ${b}?` : `Lock the text files of ${b}?`, words: fresh ? 'New versions of the text files get a new reading password. Copies and earlier versions still open with the old one.' + keeps : 'This makes sure the workbook and all its text files are locked and belong together.' + keeps, button: fresh ? 'Change it' : 'Lock' };
  const [h, e] = await open(book, why, true), links = P.project(e.store).links, set = h.guarded(e); if (!links.length) stop('refused', `${b} has no linked sheets, so there’s nothing for SheetMD to lock. To put a password on the workbook, use Excel.`);
  const paths = links.map(l => h.mdPath(e, l)), left = [...await copies(disk, book, paths, h.all), ...(await disk.names(`${folder(book)}Backups/`)).filter(p => /\.xls[xm]$/i.test(p) && stem(p).endsWith(stem(book)))];
  if (left.length) stop('refused', `Nothing was locked. These hold readable copies of what’s in ${b}. Move them somewhere safe or delete them, then try again:\n${left.map(p => `  ${slash(relative(process.cwd(), p))}`).join('\n')}`);
  if (!set) for (const l of e.links) if (l.state.state !== 'match') stop('refused', `Nothing was locked. ${l.md} and ${b} don’t match yet, so sort that out first: ${l.state.label}`); if (fresh && !set) stop('refused', `${b} isn’t locked yet.`);
  if (!was) {
    const pw = await person.ask({ title: set ? `Put a password back on ${b}` : `Choose a password for ${b}`, words: `It opens the workbook in Excel, and you type it whenever you accept a change. ${wordsFor(links.map(l => l.md))} ${links.length > 1 ? 'are' : 'is'} locked too, with a separate reading password.${keeps}`, note: 'If you lose it, nobody can get the workbook back.', label: 'New password', twice: true, least: LEAST, button: 'Lock' });
    if (!pw) stop('person', 'Nothing was locked.'); if (pw.length < LEAST) stop('refused', `Use at least ${LEAST} characters. Nothing was locked.`); h.fs.ring.pw.set(book, pw);
  } else if (!set && h.fs.ring.pw.get(book).length < LEAST) stop('refused', `The password on ${b} is shorter than ${LEAST} characters, which is easy to guess. Change it in Excel first (File > Info > Protect Workbook). Nothing was locked.`);
  /* A reading password that has sat in a readable workbook isn't a secret any more, so it's replaced. */
  const renew = !set || fresh || !was; if (renew) { e.store.write(LOCKS, JSON.stringify({ v: 1, reading: newKey(), ...(set ? { before: set.reading } : {}) })); e.moved = true; if (!was) h.saved.set(book, Date.now()); await h.commit(e); }
  const forged = e.forged && name(e.forged); await h.refresh(e, { make: true }); const key = h.guarded(e).reading, kept = await saved.write(key.kid, key.password, `Reading password for ${b}`);
  say([set && !renew ? `${b} and its text files are locked, and match.${forged ? ` ${forged} was written again from the workbook.` : ''}` : fresh ? `${b} has a new reading password. Copies and earlier versions still open with the old one.` : `Locked ${wordsFor([b, ...links.map(l => l.md)])}.`,
    ...(renew ? [kept ? 'The reading password is saved on this computer, so programs here, including AI agents, can still read the text. What an agent reads goes to the company that runs it.' : 'This computer can’t remember the reading password yet, so it’s asked for each time.', `To see it, so you can share it: ${RUN} unlock ${quote(b)} --show`] : []),
    ...(!set && inGit([book, ...paths]) ? ['Versions already in Git aren’t locked. Anyone who has them can still read them.'] : [])].join('\n')); return 0;
}

/* Back to ordinary files. The texts go first. If it stops partway, the check says so and doing it again finishes it. */
export async function off(file, say = console.log) {
  const book = await bookFor(file), b = name(book); need(); const [h, e] = await open(book, { title: `Stop locking ${b}?`, words: 'The workbook and its text files become ordinary files. Anyone who has them can read them, including AI agents and anyone who can see the repository.', button: 'Stop locking' }, true), set = h.guarded(e); if (!set) stop('refused', `${b} isn’t locked by SheetMD.`);
  for (const l of e.links) if (l.state.state !== 'match' || e.off?.[l.id]) stop('refused', `Nothing was changed. ${l.md} has something waiting, so accept it or take it back first.`); if (e.forged) stop('forged', `${lockSays({ why: 'lock-text', text: e.forged, book })} Run this first: ${RUN} lock ${quote(b)}`);
  if (!h.shut(book) && !await person.confirm({ title: `Stop locking ${b}?`, words: 'Its password has been removed already. This makes its text files readable too.', button: 'Stop locking' })) stop('person', 'Nothing was changed.');
  for (const l of P.project(e.store).links) await disk(h).write(h.mdPath(e, l), utf(await dress(P.accepted(e.store, l).text))); const z = Zip.read(e.bytes), kept = Object.fromEntries(e.store.files); delete kept[LOCKS]; await writeKept(z, kept); await disk(h).write(book, await z.write());
  say(`${b} and its text files are ordinary files again. Anyone who has them can read them.\nThe Git check stops the next commit, because a lock came off. To let it through: ${RUN} allow ${quote(b)} "reason"`); return 0;
}
const disk = h => h.fs.base;

/* ---------- Unlock ---------- Lets programs on this computer read the text. The workbook password is never kept. */
export async function unlock(file, { show = false, forget = false } = {}, say = console.log) {
  const f = full(file); if (!existsSync(f)) stop('missing', `${basename(file)} can’t be found.`); const d = new DiskFs(dirname(f)), t = isBook(f) ? f : name(f), b = basename(f);
  if (forget) {
    const kids = new Set(); for (const [, raw] of isBook(f) ? await textsOf(d, f) : [[f, dec.decode(await d.read(f))]]) try { const k = peek(raw)?.kid; if (k) kids.add(k); } catch { /* damaged, so it can't say */ } if (!kids.size) stop('refused', `${b} isn’t locked, or none of its text files are here.`);
    let n = 0; for (const k of kids) if (await saved.remove(k)) n++; say(n ? `This computer has forgotten the reading password for ${b}.` : `This computer didn’t have the reading password for ${b}.`); return 0;
  }
  need(); let key, whose = b;
  if (isBook(f)) {
    if (!isLockedBook(await d.first(f))) stop('refused', `${b} isn’t locked.`); const ring = asker(show ? { title: `Show the reading password of ${b}?`, words: 'You can give it to people who may read the text but not open the workbook.', button: 'Show' } : { title: `Unlock ${b} on this computer?`, words: 'Programs here, including AI agents, can then read its text and suggest changes. What an agent reads goes to the company that runs it. They can’t accept changes, or open the workbook. The workbook password isn’t saved.', button: 'Unlock' });
    key = (await new LockFs(d, ring).book(f)).locks?.reading; if (!key) stop('refused', `${b} has a password, but its text files aren’t locked. To lock them: ${RUN} lock ${quote(b)}`);
  } else {
    const h = peek(dec.decode(await d.read(f))); if (!h) stop('refused', `${b} isn’t locked.`); const ring = new Ring({ text: async ({ again }) => (!again && show && await saved.read(h.kid)) || person.ask({ title: show ? `Show the reading password of ${b}?` : `Unlock ${b} on this computer?`, words: show ? '' : 'Programs here, including AI agents, can then read it. What an agent reads goes to the company that runs it.', note: again ? 'That password doesn’t open this file.' : '', label: `Password for ${b}`, button: show ? 'Show' : 'Unlock' }) });
    await new LockFs(d, ring).text(f); key = ring.keys.get(h.kid);
  }
  if (show) { if (!await person.show({ title: `Reading password for ${whose}`, words: 'It reads the text, and suggests changes to it. It doesn’t open the workbook. Send it separately from the files.', label: 'Reading password', password: key.password })) stop('person', 'It wasn’t shown.'); say('Shown to the person at this computer.'); return 0; }
  if (!saved.works) { say(`That password is right, but SheetMD can’t remember it on this computer yet, only on Windows. It’s asked for each time instead, in a terminal.`); return 1; } if (!await saved.write(key.kid, key.password, `Reading password for ${name(t)}`)) stop('other', 'Windows didn’t save the reading password.');
  say(`Unlocked ${b} on this computer. Programs here can read the text and suggest changes.\nTo undo this: ${RUN} unlock ${quote(b)} --forget`); return 0;
}

/* ---------- Send ---------- A copy of the agreed text, with a password of its own. It names no workbook, and doesn't update. */
export async function send(file, to, say = console.log) {
  if (!to) stop('missing', `Say what to call the copy: ${RUN} send ${quote(basename(file))} "Copy for Lee.md"`); const out = full(to); if (!isText(out) || /\.sheet\.md$/i.test(out)) stop('refused', 'Give the copy a name that ends in .md, and not .sheet.md, because it isn’t linked to a workbook.'); if (existsSync(out)) stop('refused', `${basename(out)} already exists.`); need();
  const w = await linked(file), key = newKey(); await new DiskFs(dirname(out)).write(out, utf(await lockCopy(undress(w.agreed), key)));
  const seen = await person.show({ title: `Password for ${basename(out)}`, words: 'Give it to the person who gets the copy, and send it separately. It isn’t kept anywhere, so if it’s lost, make another copy.', label: 'Password for this copy', password: key.password });
  say(`Made ${basename(out)}, a locked copy of the agreed text. ${seen ? 'Its password was shown to the person at this computer.' : 'Its password wasn’t shown, so delete the copy and make another.'}\nIt opens at https://sheetmd.org/view, on any computer. It doesn’t update, and changes can’t be suggested in it.`); return seen ? 0 : 1;
}

export async function run(argv) {
  const [cmd, ...rest] = argv, has = f => { const i = rest.indexOf(f); return i >= 0 && !!rest.splice(i, 1); }, fresh = has('--new-key'), undo = has('--off'), show = has('--show'), forget = has('--forget'), odd = rest.find(x => /^--/.test(x)); if (odd) stop('refused', /pass|pw/i.test(odd) ? 'A password can’t go in a command, because other programs can see it. It’s asked for instead.' : `There’s no ${odd} here.`);
  if (!rest[0]) stop('missing', `Say which file: ${RUN} ${cmd} Budget.md.xlsx`); const n = cmd === 'lock' ? undo ? await off(rest[0]) : await lock(rest[0], { fresh }) : cmd === 'unlock' ? await unlock(rest[0], { show, forget }) : await send(rest[0], rest[1]); if (n) process.exitCode = 1;
}
