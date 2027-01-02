/* Comments: what a person wants to say about a cell, a row, a line of the text, or a change that's waiting.
   "Why wasn't this changed?" They decide nothing and change neither the workbook nor the text. They're kept in a
   small file beside the workbook, such as Budget.comments.json, where an AI agent can read them with
   "sheetmd comments". A locked workbook keeps none, because they can quote it. */
import { h, avatar, ago, ask, menu, toast, colourFor } from './ui.mjs';

/* Where a comment is. Two comments share a place when these all match. */
export const placeKey = t => [t.sheet, t.row || '', t.col || '', t.row ? '' : t.cell || '', t.row || t.cell ? '' : t.line || ''].join('\n');
export const placeName = t => [t.sheet, t.row, t.col, !t.row && t.cell, !t.row && !t.cell && t.line && `“${t.line.slice(0, 40)}”`].filter(Boolean).join(' · ');

/* host: path() or null, read(path), write(path, bytes), me(), changed(), book(), pr() -> Promise of { number, repo, visibility } or null, post(body) -> { url } */
export function notes(host) {
  const drafts = new Map(); let pr = null;
  const load = () => { try { const p = host.path(), b = p && host.read(p); const d = b && JSON.parse(new TextDecoder().decode(b)); return Array.isArray(d?.comments) ? d.comments : []; } catch { return []; } };
  const keep = async list => { try { await host.write(host.path(), new TextEncoder().encode(`${JSON.stringify({ comments: list }, null, 2)}\n`)); host.changed(); return true; } catch (x) { toast(`The comment couldn’t be kept. ${x.message}`, { bad: true }); return false; } };
  const edit = async (id, fn) => keep(load().flatMap(c => c.id !== id ? [c] : fn(c) ? [fn(c)] : []));
  const words = c => `**Comment on ${host.book()} · ${placeName(c)}**${c.about ? `\n\nSuggested change: \`${c.about.from || 'blank'}\` → \`${c.about.to || 'blank'}\`` : ''}\n\n${c.text}`;
  async function post(c) {
    const body = words(c), open = pr.visibility === 'public';
    if (!await ask(`Post to pull request ${pr.number}?`, h('span', {}, h('span', {}, `This goes on ${pr.repo}, which ${open ? 'is public, so anyone can read it' : 'is private, so people with access to it can read it'}. It will say:`), h('pre', { class: 'nt-pre' }, body)), 'Post')) return;
    try { const { url } = await host.post(body); await edit(c.id, x => ({ ...x, posted: url })); toast('Posted to the pull request.'); } catch (x) { toast(x.message, { bad: true }); }
  }
  /* The comments at one place, and a box for another. about: { from, to } when a change is waiting there. */
  async function open(at, target, about, extra) {
    if (!host.path()) return toast('A locked workbook keeps no comments.', { bad: true });
    /* The button that opened this may be redrawn, so the place is remembered and not the button. */
    if (at instanceof Element) { const r = at.getBoundingClientRect(); at = { x: r.left, y: r.top }; }
    if (!pr) pr = await host.pr().catch(() => null);
    const key = placeKey(target), mine = load().filter(c => placeKey(c) === key), box = h('textarea', { rows: 3, placeholder: about ? 'What do you think about this change?' : 'Why wasn’t this changed? What should happen here?', 'aria-label': 'New comment', value: drafts.get(key) || '' });
    box.value = drafts.get(key) || ''; box.addEventListener('input', () => drafts.set(key, box.value));
    const add = async () => { const text = box.value.trim(); if (!text) return box.focus(); const ok = await keep([...load(), { id: `c${Date.now().toString(36)}`, ...target, ...(about ? { about } : {}), ...extra, text, by: host.me().name, at: new Date().toISOString() }]); if (ok) { drafts.delete(key); open(at, target, about, extra); } };
    box.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); add(); } });
    const link = (label, run) => h('button', { type: 'button', class: 'lk', onclick: run }, label);
    const el = h('div', { class: 'nt' }, h('header', {}, h('b', {}, 'Comments'), h('small', {}, placeName(target))),
      mine.map(c => h('article', { class: c.done ? 'done' : '', onmouseenter: () => host.hover?.(c), onmouseleave: () => host.hover?.(null) }, c.anchor?.quote ? h('blockquote', {}, c.anchor.quote) : null, h('header', {}, avatar({ name: c.by, colour: colourFor(c.by) }, 18), h('b', {}, c.by), h('time', {}, ago(c.at))), h('p', {}, c.text),
        h('footer', {}, link(c.done ? 'Reopen' : 'Resolve', async () => { await edit(c.id, x => ({ ...x, done: !x.done })); open(at, target, about); }), link('Delete', async () => { host.hover?.(null); await edit(c.id, () => null); open(at, target, about); }), c.posted ? h('a', { href: c.posted, target: '_blank', rel: 'noopener' }, 'On the pull request ↗') : pr ? link(`Post to pull request ${pr.number}…`, () => post(c)) : null))),
      box, h('footer', { class: 'nt-add' }, h('small', {}, 'Saved beside the workbook. It doesn’t accept or reject anything.'), h('button', { type: 'button', class: 'btn sm main', onclick: add }, 'Comment')));
    menu(at, [el], { label: 'Comments', wide: true, focus: false }); box.focus({ preventScroll: true });
  }
  return { all: load, open, on: t => load().filter(c => placeKey(c) === placeKey(t)), waiting: () => load().filter(c => !c.done) };
}
