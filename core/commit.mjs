/* Do the linked files match, as one commit holds them? See spec/GIT.md.
   It reads through "fs", so it works the same on what's about to be committed, on an old commit, on a folder or in memory.
   Pure: it says which pairs differ and why. Something else does the stopping.

   fs = { list(), read(path), linked?() }     linked() may name the Markdown files that have an "excel:" line, to save reading them all */
import { FileHost } from './files.mjs';
import { stampOf, stampBy, undress, stem, folder } from './vault.mjs';
import { load, lastChange, sha } from './history.mjs';
import { reconcile, same } from './merge.mjs';
import { Zip } from './zip.mjs';
import { peek, isLockedBook, isLockedText, fingerprint } from './lock.mjs';
import * as P from './project.mjs';

export const ALLOWED = '.sheetmd';
export const isBook = p => /\.xls[xm]$/i.test(p) && !stem(p).startsWith('~$') && !/(^|\/)Backups\//i.test(p), isText = p => /\.md$/i.test(p), isKept = p => /(^|\/)\.req\//.test(p);
/* Files that SheetMD 0.5 and earlier left beside a workbook. Nothing makes them now, but any that are left are readable, so they can't sit beside a locked one. */
const COPY = /^((?:.*\/)?)([^/]+)\.(history\.jsonl\.gz|recovered\.zip|backups\.zip)$/i, EDITED = /^(.*)\.edited [^/]*\.txt$/i;
export const concerns = p => isBook(p) || isText(p) || isKept(p) || COPY.test(p) || EDITED.test(p);
const dec = new TextDecoder(), lf = s => s.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n'), name = p => p.replace(/^.*\//, ''), outside = p => p.startsWith('../');
const print = async b => b ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('') : '-';
const textAt = async (fs, p) => { const b = await fs.read(p); return b ? dec.decode(b) : null; };
/* The workbook a Markdown file says it belongs to, or null if it isn't linked. */
export const bookOf = (p, raw) => { const x = P.head(raw); return x.excel && x.sheet ? P.joinPath(p, x.excel) : null; };

/* Encrypted by something else, such as a Git filter that isn't set up on this computer. Nobody can say what's in it, or whether it's linked. */
export const scrambled = raw => { const s = raw.slice(0, 8000); return /^(-----BEGIN [A-Z ]*(AGE|PGP|ENCRYPTED)|age-encryption\.org\/|U2FsdGVkX1)/.test(s) || !/^\ufffd\ufffd(.\0|\0.)/s.test(s) && /\0/.test(s) || (s.match(/[\ufffd\x01-\x08\x0e-\x1f]/g) || []).length > s.length / 10; };

/* ---------- Locked files ---------- See spec/LOCKING.md
   Checked from the outside. No password is needed, and none is asked for. Anything damaged or unknown is a fault, never a match.

   lock-lost     the workbook should be locked and isn't          lock-text      the workbook is locked and the text isn't
   lock-moved    the two weren't saved together                   lock-waiting   a suggestion is waiting for a person
   lock-stale    a suggestion made on another agreed text         lock-damaged   the text can't be read as a locked file
   lock-copies   a file beside them holds readable contents       lock-off       it was locked before, and isn't now */
export const PLAIN = new Set(['lock-lost', 'lock-text', 'lock-copies', 'lock-damaged']);       // nobody can allow these. The way out is to lock the files, or turn the lock off
const lockFault = (raw, mark) => { let h; try { h = peek(raw); } catch (e) { return { why: 'lock-damaged', message: e.message }; } return !h ? { why: 'lock-text' } : h.book !== mark ? { why: 'lock-moved' } : h.stale ? { why: 'lock-stale' } : h.state === 'suggested' ? { why: 'lock-waiting' } : null; };
/* Unsaved work from the private link waits in this hidden file, until it's saved or thrown away (see cli/open.mjs). */
export const unsavedName = book => `${folder(book)}.~${name(book)}.tmp`;
/* Files that would give away what's in a locked workbook. */
export async function copies(fs, book, texts, all) {
  const at = folder(book), out = []; for (const p of all) {
    if (p === unsavedName(book)) { out.push(p); continue; }
    if (p.startsWith(`${at}.req/${stem(book)}/`)) { out.push(p); continue; } if (folder(p) === at && texts.some(t => p.startsWith(t.replace(/\.md$/i, '.edited ')) && /\.txt$/i.test(p))) { out.push(p); continue; }
    const m = COPY.exec(p); if (!m || m[1] !== at || m[2] !== stem(book)) continue; if (!/backups\.zip$/i.test(p)) { out.push(p); continue; }
    /* Backups of a locked workbook are whole locked workbooks. Older ones, from before it was locked, are in readable parts. */
    try { const z = Zip.read(await fs.read(p)); for (const n of z.names()) if (!isLockedBook(await z.bytes(n))) { out.push(p); break; } } catch { out.push(p); }
  } return out;
}
/* Every locked workbook in a folder and its texts, with why as null for the ones that are all right. */
export async function locks(fs) {
  const all = await fs.list(), out = [], books = []; for (const b of all.filter(isBook)) { const bytes = await fs.read(b); if (isLockedBook(bytes)) books.push([b, await fingerprint(bytes)]); } if (!books.length) return out;
  const texts = []; for (const p of all.filter(isText)) { const raw = await textAt(fs, p), b = raw && bookOf(p, raw); if (b) texts.push([p, raw, b]); }
  for (const [b, mark] of books) { const mine = texts.filter(t => t[2] === b); if (!mine.length) out.push({ book: b, text: null, why: /\.md\.xls[xm]$/i.test(b) ? 'unreadable' : null }); for (const [p, raw] of mine) out.push({ book: b, text: p, why: null, ...lockFault(raw, mark) }); if (mine.length) for (const p of await copies(fs, b, mine.map(t => t[0]), all)) out.push({ book: b, text: null, file: p, why: 'lock-copies' }); }
  return out;
}

/* only   = a Set of paths. Pairs with neither file in it are left out. null looks at every pair
   before = the files as they were, so a file that's been removed can still be matched to its partner

   Returns [{ book, text, sheet, why, by, changes, conflicts, problems, message, code, allowed }], one for each pair that differs. why is:
     sheet      the workbook changed and the text hasn't          text       the text has a change the workbook hasn't
     behind     the text is an older agreed copy                  edited     the text was changed without a SheetMD tool
     both       both changed, without a clash                     conflict   both changed the same thing
     held       the text breaks one of the sheet's rules          resaved    another program rewrote the text, but it says the same
     check      the sheet has rows that can't be matched          new        there's no agreed copy yet
     missing    the text isn't here (gone: it used to be)         no-book    the workbook isn't here
     unlisted   the workbook doesn't list this text               no-sheet   the linked sheet isn't in the workbook
     unreadable the workbook can't be opened                      hidden     something other than SheetMD has encrypted the text
   and the ones that start with lock-, above */
export async function judge(fs, { only = null, before = null } = {}) {
  const all = await fs.list(), has = new Set(all), hit = p => !only || only.has(p), out = [], texts = new Map(), open = new Set(), gone = new Map(), hidden = [], h = new FileHost(fs); h.all = all;
  for (const p of fs.linked ? await fs.linked() : all.filter(isText)) { const raw = await textAt(fs, p), b = raw && bookOf(p, raw); if (b && !outside(b)) texts.set(p, { raw, book: b }); else if (raw && !b && scrambled(raw)) { const near = all.find(x => /\.md\.xls[xm]$/i.test(x) && folder(x) === folder(p)); if (near || /\.sheet\.md$/i.test(p)) hidden.push([p, raw, near || null]); } }
  const kept = new Set(only ? [...only].map(p => /^((?:.*\/)?)\.req\/([^/]+)\//.exec(p)).filter(Boolean).map(m => m[1] + m[2]) : []), touched = b => hit(b) || kept.has(folder(b) + stem(b));
  for (const b of all) if (isBook(b) && touched(b)) open.add(b);
  if (only) for (const p of only) { const m = has.has(p) && COPY.exec(p); if (m) for (const b of all) if (isBook(b) && folder(b) === m[1] && stem(b) === m[2] && isLockedBook(await fs.read(b))) open.add(b); const t = has.has(p) && EDITED.exec(p), b = t && texts.get(`${t[1]}.md`)?.book; if (b && has.has(b) && isLockedBook(await fs.read(b))) open.add(b); }
  for (const [p, t] of texts) if (hit(p) && has.has(t.book)) open.add(t.book);
  if (only && before) for (const p of only) if (isText(p) && !has.has(p)) { const raw = await textAt(before, p), b = raw && bookOf(p, raw); if (b && has.has(b)) { open.add(b); gone.set(p, b); } }

  const add = async (x, raw, book, more = '') => { const code = await sha([name(x.text || ''), raw == null ? '-' : lf(raw), await print(book), more].join('\0')), ok = PLAIN.has(x.why) ? new Map() : await allowed(fs, x.text || x.book); out.push({ changes: [], conflicts: [], problems: [], ...x, code, allowed: ok.get(code) || null }); };
  for (const [p, t] of texts) if (!has.has(t.book) && (hit(p) || hit(t.book))) await add({ book: t.book, text: p, sheet: P.head(t.raw).sheet, why: 'no-book' }, t.raw, null);
  for (const [p, raw, b] of hidden) if (hit(p) || b && hit(b)) await add({ book: b, text: p, why: 'hidden' }, raw, b && await fs.read(b));
  /* A text that was locked and has lost its link as well. Nothing else would notice it. */
  if (only && before) for (const p of only) if (isText(p) && has.has(p) && !texts.has(p)) { const old = await textAt(before, p); if (old && isLockedText(old) && !isLockedText(await textAt(fs, p))) await add({ book: bookOf(p, old), text: p, why: 'lock-off' }, await textAt(fs, p), null, 'lock-off'); }
  for (const b of [...open].sort()) {
    const mine = [...texts].filter(([, t]) => t.book === b), bytes = await fs.read(b).catch(() => null); let e;
    if (isLockedBook(bytes)) {
      const mark = await fingerprint(bytes); for (const [p, t] of mine) { const x = lockFault(t.raw, mark); if (x) await add({ book: b, text: p, ...x }, t.raw, bytes); }
      const lost = [...gone].filter(([, x]) => x === b); for (const [p] of lost) await add({ book: b, text: p, why: 'missing', gone: true, shut: true }, null, bytes); if (!mine.length && !lost.length && /\.md\.xls[xm]$/i.test(b)) await add({ book: b, text: null, why: 'unreadable', message: 'It’s locked, and none of its text files are here.' }, null, bytes);
      if (mine.length) for (const p of await copies(fs, b, mine.map(t => t[0]), all)) await add({ book: b, text: null, file: p, why: 'lock-copies' }, null, bytes, p); continue;
    }
    /* Readable now. Was it locked before? */
    if (before) { const was = isLockedBook(await before.read(b)), pairs = mine.length ? mine : [[null, { raw: null }]]; for (const [p, t] of pairs) { const old = p && await textAt(before, p); if ((was || old && isLockedText(old)) && !(p && isLockedText(t.raw))) await add({ book: b, text: p, why: 'lock-off' }, t.raw, bytes, 'lock-off'); } }
    try { e = await h.open(b); } catch (x) { if (x.code === 'unlocked' || x.code === 'locked') { const l = mine.filter(([, t]) => x.code === 'unlocked' || isLockedText(t.raw)); for (const [p, t] of l.length ? l : [[null, { raw: null }]]) { for (let i = out.length; i--;) if (out[i].why === 'lock-off' && out[i].text === p && out[i].book === b) out.splice(i, 1); await add({ book: b, text: p, why: 'lock-lost', half: x.code === 'locked' }, t.raw, bytes); } } else if (mine.length) for (const [p, t] of mine) await add({ book: b, text: p, sheet: P.head(t.raw).sheet, why: 'unreadable', message: x.message }, t.raw, await fs.read(b).catch(() => null)); else if (/\.md\.xls[xm]$/i.test(b)) await add({ book: b, text: null, why: 'unreadable', message: x.message }, null, null); continue; }
    const listed = new Set();
    for (const l of e.links) {
      const p = l.path; listed.add(p); if (outside(p) || !(touched(b) || hit(p))) continue;
      const base = P.accepted(e.store, l), raw = has.has(p) ? texts.get(p)?.raw ?? await textAt(fs, p) : null, x = { book: b, text: p, sheet: l.sheet }, put = y => add({ ...x, ...y }, raw, e.bytes);
      if (raw == null) { await put({ why: 'missing', gone: gone.has(p) || !!before && !!await before.read(p) }); continue; }
      const sheet = await h.readSheet(e, l).catch(q => ({ error: q.message })); if (sheet.error) { await put({ why: 'no-sheet', message: sheet.error }); continue; }
      if (!base) { await put({ why: 'new' }); continue; } P.keepWidths(base, sheet);
      const r = reconcile({ base, sheet, text: undress(raw), strict: true }), edited = await stampOf(raw) === 'edited', s = r.fromSheet.length, t = r.fromText.length;
      /* Git's own marks explain everything else that looks wrong, wherever they are in the file. */
      const torn = r.problems.some(q => q.code === 'merge-marks') || /^(<{7}|={7}|>{7})( |$)/m.test(/^---\n[\s\S]*?\n---$/m.exec(lf(raw))?.[0] || ''), problems = torn ? [{ code: 'merge-marks', message: 'This file still has unfinished merge marks from Git.' }] : r.problems;
      const why = torn || r.hold ? 'held' : r.conflicts.length ? 'conflict' : s && t ? 'both' : s ? 'sheet' : t ? edited ? 'edited' : older(e.store, l, r.fromText) ? 'behind' : 'text' : r.problems.length ? 'check' : edited ? 'resaved' : null;
      if (why) await put({ why, edited, by: stampBy(raw), changes: torn ? [] : why === 'behind' ? r.fromText.map(c => ({ ...c, from: c.to, to: c.from })) : [...r.fromSheet, ...r.fromText], conflicts: torn ? [] : r.conflicts, problems });
    }
    for (const [p, t] of mine) if (!listed.has(p) && hit(p)) await add({ book: b, text: p, sheet: P.head(t.raw).sheet, why: 'unlisted' }, t.raw, e.bytes);
  }
  return out.sort((a, b) => (a.text || a.book) < (b.text || b.book) ? -1 : 1);
}
/* Is every difference something the workbook has already moved on from? Then the text is an old copy, not a new suggestion. */
function older(store, l, changes) { const h = load(store, l.id); return changes.every(c => { if (!c.row || !c.col) return false; const t = lastChange(h, c.row, c.col), was = t?.changes.findLast(x => x.row === c.row && x.col === c.col); return !!was && same(was.from, c.to) && same(was.to, c.from); }); }

/* ---------- Differences someone has allowed ----------
   Kept as lines a person can read, in a file called ".sheetmd" in the text's own folder, so they're reviewed and shared like any other change.
   Each line ends with a fingerprint of the two files. When either file changes again the line no longer fits, and the check is back. */
const LINE = /^- (.*?)\s*\[([0-9a-f]{24})\]\s*$/gm, HEAD = '## Allowed to differ';
export const allowedAt = text => folder(text) + ALLOWED;
export async function allowed(fs, text) { const raw = await fs.read(allowedAt(text)).then(b => b ? lf(dec.decode(b)) : ''); return new Map([...raw.matchAll(LINE)].map(m => [m[2], m[1]])); }
const ABOUT = `# This folder has files linked by SheetMD

A workbook here (.md.xlsx) and its text file hold the same information.
Change either one with a SheetMD tool, so the other keeps up. See https://sheetmd.org
`;
const tidy = (s, n = 200) => String(s).replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ').replace(/"/g, '’').replace(/\[/g, '(').replace(/\]/g, ')').trim().slice(0, n);
/* Adds one line for each fingerprint, in place of any earlier lines about the same two files. */
export function allow(old, { text, book, reason, by, day, codes }) {
  const t = lf(old || ABOUT).trimEnd(), label = `${text ? `${name(text)} and ` : ''}${name(book)}:`;
  const rows = t.split('\n').filter(l => !(l.startsWith(`- ${label}`) && /\[[0-9a-f]{24}\]\s*$/.test(l))), lines = codes.map(c => `- ${label} "${tidy(reason)}" (${tidy(by, 60)}, ${day}) [${c}]`);
  const at = rows.indexOf(HEAD); if (at < 0) return [...rows, '', HEAD, '', 'Each line covers only the exact versions it was written for.', '', ...lines, ''].join('\n');
  return [...rows.join('\n').trimEnd().split('\n'), ...lines, ''].join('\n');
}
