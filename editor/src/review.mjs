/* Going through what's waiting, one change at a time: what it was, what it would be, and a yes or a no.
   It sits under the two editors, and they scroll to whichever change it's showing. */
import { h, icon, avatar, ago, plural, menu } from './ui.mjs';
import { cellWords, words } from '../../core/diff.mjs';

const KEEP = 60;
/* Word by word. A long stretch that hasn't changed is cut to what's beside the change, so the change is never out of sight. */
export function parts(from, to) {
  const a = String(from ?? ''), b = String(to ?? ''); let p = cellWords(a, b); if (a !== b && p.every(x => x[0] === 'same')) p = words(a, b);
  /* A short value is read as one thing, so "To do" to "In progress" isn't interleaved word by word. */
  if (a && b && a !== b && a.length <= 40 && b.length <= 40) return [['del', a], ['ins', b]];
  return p.flatMap(([k, v], i) => { if (k !== 'same' || v.length <= KEEP * 2 + 20) return [[k, v]]; const head = i ? v.slice(0, KEEP).replace(/\S*$/, '') : '', tail = i < p.length - 1 ? v.slice(-KEEP).replace(/^\S*/, '') : ''; return [['same', head], ['cut', ' … '], ['same', tail]]; });
}
export function diffView(from, to) {
  const a = String(from ?? ''), b = String(to ?? ''), out = h('div', { class: 'df' }); if (!a) out.append(h('span', { class: 'was0' }, 'was blank ')); if (!b) out.append(h('span', { class: 'was0' }, 'now blank '));
  for (const [k, v] of parts(a, b)) out.append(k === 'same' ? v : k === 'cut' ? h('span', { class: 'cut' }, v) : h(k, {}, v));
  return out;
}

/* host: items(), show(item), decide(item, what), acceptAll(items), blocked(), look(), unsaved(), save(), undo(), can(), who(by), title(item) */
export function reviewer(el, host) {
  let closed = false, cur = null, at = 0, had = false, drawn = '', shut = false, busy = false, done = { accept: 0, reject: 0 };
  /* What was handed in, whatever has been decided since, or how things stand. */
  const stages = () => host.submitted() ? h('span', { class: 'seg words', role: 'group', 'aria-label': 'Submitted or final' }, [['submitted', 'Submitted', 'As it was handed to you, before anything was decided'], ['final', 'Final', 'With what you’ve accepted and rejected']].map(([k, n, t]) => h('button', { type: 'button', 'aria-pressed': String(host.stage() === k), title: t, onclick: () => host.setStage(k) }, n))) : null;
  const scope = () => host.scope(), one = x => `${x.k.path}\n${x.s.key}`;
  /* What's decided together: a cell, every change in a row, or every change down a column. */
  const groupKey = x => scope() === 'row' ? `${x.k.path}\nrow\n${x.s.id}` : scope() === 'column' && x.s.k !== 'new' ? `${x.k.path}\ncol\n${x.s.col}` : one(x);
  const list = () => { const m = new Map(); for (const x of host.items()) { const k = groupKey(x); if (!m.has(k)) m.set(k, { key: k, all: [] }); m.get(k).all.push(x); } return [...m.values()]; };
  const index = l => l.findIndex(g => g.key === cur), good = g => g.all.filter(x => !x.s.fault && !x.s.clash && !x.s.gone);
  function go(g) { if (!g) return; cur = g.key; shut = false; draw(); host.show(g.all[0]); }
  const step = d => { const l = list(); if (!l.length) return; const i = index(l); go(l[i < 0 ? 0 : (i + d + l.length) % l.length]); };
  /* Decide, then move straight to the next. A clash is always decided by itself. */
  async function decide(what) {
    const l = list(), i = index(l), g = l[i]; if (!g || busy || !host.can()) return; const some = what === 'accept' ? g.all.filter(x => !x.s.fault && !x.s.gone && (g.all.length === 1 || !x.s.clash)) : g.all.filter(x => g.all.length === 1 || !x.s.clash); if (!some.length) return;
    busy = true; drawn = ''; draw(); try { await host.decide(some, what); } finally { busy = false; }
    const left = new Set(host.items().map(one)); done[what] += some.filter(x => !left.has(one(x))).length; drawn = ''; const after = list(); if (after.length) go(after[Math.min(i, after.length - 1)]); else draw();
  }
  /* Many at once: on this sheet or on all of them. A change that's blocked or changed in both files is left for its own decision. */
  async function many_(some, what) {
    if (busy || !some.length) return; busy = true; drawn = ''; draw(); try { await host.decide(some, what); } finally { busy = false; }
    const left = new Set(host.items().map(one)); done[what] += some.filter(x => !left.has(one(x))).length; drawn = ''; const after = list(); if (after.length) go(after[0]); else draw();
  }
  function bulk(where, sheet) {
    const every = list().flatMap(g => g.all), here = every.filter(x => x.k.l.sheet === sheet), can = what => x => !x.s.clash && (what === 'reject' || !x.s.fault && !x.s.gone), n = every.length - every.filter(can('reject')).length;
    const item = (some, what, label) => ({ label: `${label} ${some.filter(can(what)).length}`, icon: what === 'accept' ? 'check' : 'x', off: !some.some(can(what)), run: () => many_(some.filter(can(what)), what) });
    menu(where, [h('p', { class: 'mh' }, `The ${sheet} sheet`), item(here, 'accept', 'Accept'), item(here, 'reject', 'Reject'),
      every.length > here.length ? ['-', h('p', { class: 'mh' }, 'Every sheet'), item(every, 'accept', 'Accept all remaining:'), item(every, 'reject', 'Reject all remaining:')] : null,
      n ? h('p', { class: 'mh' }, `${plural(n, 'change')} made in both files, to decide one at a time`) : null].flat(), { label: 'Accept or reject many', wide: true });
  }
  const finish = cls => host.canFinish() ? btn('Finish review', () => host.finish(), cls, 'Saves, and hands your decisions and comments back') : null;
  const btn = (label, run, cls = '', title, off) => h('button', { type: 'button', class: `btn sm ${cls}`, title, disabled: off || busy, onclick: run }, label);
  const nav = (name, d, title) => h('button', { type: 'button', class: 'ib', title, 'aria-label': title, onclick: () => step(d) }, icon(name, 15));
  /* Before and after, side by side: down a row's fields, or down a column's rows. */
  function table(g) {
    const x = g.all[0], byRow = scope() === 'row', changes = new Map(g.all.map(y => [byRow ? y.s.col : y.s.id, y.s])), lines = byRow ? host.fields(x) : g.all.map(y => [y.s.id, y.s.was]);
    return h('table', { class: 'rv-tab' }, h('tr', {}, h('th', {}, byRow ? 'Field' : host.key(x)), h('th', {}, 'Before'), h('th', {}, 'After')), lines.map(([name, value]) => { const s = changes.get(name); return h('tr', { class: s ? 'hit' : 'same' }, h('th', {}, name), h('td', {}, s ? h('div', { class: 'df' }, parts(s.was, s.to).map(([k, v]) => k === 'ins' ? null : k === 'del' ? h('del', {}, v) : v)) : cut(value)), h('td', {}, s ? h('div', { class: 'df' }, parts(s.was, s.to).map(([k, v]) => k === 'del' ? null : k === 'ins' ? h('ins', {}, v) : v)) : h('span', { class: 'was0' }, 'no change'))); }));
  }
  const cut = v => { v = String(v ?? ''); return v.length > 90 ? `${v.slice(0, 90)}…` : v; };

  function draw() {
    const l = list(), blocked = host.blocked(); if (l.length || blocked || host.submitted()) had = had || !closed;
    if (host.stage() === 'submitted') { const sig = `submitted ${host.submitted()}`; if (sig === drawn) return; drawn = sig; el.hidden = false; return el.replaceChildren(h('div', { class: 'rv-done' }, icon('clock', 16), h('span', {}, h('b', {}, 'As submitted.'), ` ${plural(host.submitted(), 'change')}, before anything was decided. Read only.`), stages())); }
    if (!had) { el.hidden = true; return; }
    let i = index(l); if (i < 0 && l.length) { i = Math.min(at, l.length - 1); cur = l[i].key; } at = Math.max(0, i);
    const g = l[i], x = g?.all[0], s = x?.s, unsaved = host.unsaved(), can = host.can();
    const sig = JSON.stringify([cur, i, l.length, scope(), host.version(), x ? host.said(x).map(c => c.id + c.done) : 0, host.stage(), host.submitted(), blocked, unsaved, can, busy, shut, done, g && g.all.map(y => [y.s.was, y.s.to, y.s.now, y.s.fault, y.s.gone, y.s.clash, y.s.by.name, ago(y.s.at)])]); if (sig === drawn) return; drawn = sig; el.hidden = false;
    if (!g) {
      const n = done.accept + done.reject, said = [done.accept ? `${done.accept} accepted` : '', done.reject ? `${done.reject} rejected` : ''].filter(Boolean).join(', ');
      if (blocked) return el.replaceChildren(h('div', { class: 'rv-done' }, icon('stop', 16), h('span', {}, h('b', {}, `${plural(blocked, 'change')} couldn’t go in.`)), btn('Show why', host.look, 'main')));
      if (!n && !unsaved && (closed || !host.submitted())) { el.hidden = true; had = false; return; }
      return el.replaceChildren(h('div', { class: `rv-done${unsaved ? ' due' : ''}` }, icon(unsaved ? 'clock' : 'check', 16),
        h('span', {}, h('b', {}, unsaved ? 'All reviewed. Not saved yet.' : 'All reviewed and saved.'), said ? ` ${said}.` : ''),
        stages(), unsaved ? btn('Undo', () => { done = { accept: 0, reject: 0 }; host.undo(); }) : null, unsaved ? btn('Save to files', () => host.save(), '', 'Ctrl+S') : null, finish('main'), unsaved ? null : h('button', { type: 'button', class: 'ib', title: 'Close', 'aria-label': 'Close', onclick: () => { closed = true; had = false; done = { accept: 0, reject: 0 }; drawn = ''; draw(); } }, icon('x', 14))));
    }
    const said = host.said(x), by = host.who(s.by), whole = scope() !== 'cell' && !(scope() === 'column' && s.k === 'new'), where = s.k === 'new' ? `New row ${s.id}` : !whole ? `${s.id} · ${s.col}` : scope() === 'row' ? `Row ${s.id}` : `Column ${s.col}`, sheet = x.k.l.sheet, title = whole && scope() === 'column' ? plural(g.all.length, 'row') : host.title(x), why = g.all.map(y => y.s.note).filter(Boolean);
    const version = host.version(), one_ = (from, to) => version === 'both' ? diffView(from, to) : h('div', { class: 'df' }, String((version === 'before' ? from : to) ?? '') || h('span', { class: 'was0' }, 'blank'));
    const body = s.k === 'new' ? h('dl', {}, Object.entries(s.row).filter(([c, v]) => v && c !== x.k.live.model.key).map(([c, v]) => [h('dt', {}, c), h('dd', {}, String(v))]))
      : s.clash && !whole ? h('div', { class: 'rv-clash' }, h('p', {}, 'Changed in both files.'), h('b', {}, 'Sheet now'), diffView(s.was, s.now), h('b', {}, 'Text suggests'), diffView(s.was, s.to)) : whole ? table(g) : one_(s.was, s.to);
    const off = !g.all.some(y => !y.s.fault && !y.s.gone && (g.all.length === 1 || !y.s.clash)), tail = g.all.length > 1 ? ` ${g.all.length}` : '';
    el.replaceChildren(
      h('div', { class: 'rv-top' }, avatar(by, 20),
        h('button', { type: 'button', class: 'rv-where', title: `${by.name}, ${ago(s.at)}. Show it in both editors`, onclick: () => go(g) }, h('b', {}, where), h('span', {}, [sheet, title].filter(Boolean).join(' · '))),
        h('span', { class: 'rv-nav' }, nav('left', -1, 'Previous (Alt+↑)'), h('span', { class: 'rv-n', 'aria-live': 'polite' }, `${i + 1} of ${l.length}`), nav('right', 1, 'Next (Alt+↓)')),
        h('button', { type: 'button', class: 'ib', title: shut ? 'Show the change' : 'Make this smaller', 'aria-label': shut ? 'Show the change' : 'Make this smaller', 'aria-expanded': String(!shut), onclick: () => { shut = !shut; draw(); } }, icon(shut ? 'chev' : 'down', 15))),
      shut ? '' : h('div', { class: 'rv-body' }, body, why.map(w => h('p', { class: 'rv-why' }, w)), said.filter(c => !c.done).map(c => h('p', { class: 'rv-said' }, h('b', {}, `${c.by}: `), c.text)), s.fault ? h('p', { class: 'note' }, icon('warn', 14), s.fault) : null, s.gone ? h('p', { class: 'note' }, icon('warn', 14), 'That row has since been deleted.') : null),
      h('div', { class: 'rv-acts' },
        !can ? h('p', { class: 'hint' }, host.why()) : s.clash && g.all.length === 1 ? [btn('Keep the sheet’s', () => decide('reject'), '', 'Alt+Backspace'), btn('Use the text’s', () => decide('accept'), 'main', 'Alt+Enter', off)]
          : [btn([icon('x', 13), `Reject${tail}`], () => decide('reject'), 'no', 'Reject (Alt+Backspace)'), btn([icon('check', 13), `Accept${tail}`], () => decide('accept'), 'main', s.fault || 'Accept (Alt+Enter)', off)],
        h('button', { type: 'button', class: 'btn sm', title: 'Say something about this change, with or without deciding it (Ctrl+Alt+M)', onclick: e => host.comment(x, e.currentTarget) }, icon('comment', 13), said.length ? `Comment (${said.length})` : 'Comment'),
        stages(),
        h('span', { class: 'seg words', role: 'group', 'aria-label': 'Compare and decide by' }, [['cell', 'Cell'], ['row', 'Row'], ['column', 'Column']].map(([k, n]) => h('button', { type: 'button', 'aria-pressed': String(scope() === k), title: `Compare and decide by ${k}`, onclick: () => { host.setScope(k); cur = groupKey(x); drawn = ''; draw(); } }, n))),
        h('span', { class: 'grow' }), blocked ? h('button', { type: 'button', class: 'lk warnlk', onclick: host.look }, `${blocked} blocked`) : null,
        h('button', { type: 'button', class: 'lk', onclick: host.look, title: `Every change and the history for the ${sheet} sheet` }, 'History'), can && l.reduce((n, y) => n + y.all.length, 0) > g.all.length ? h('button', { type: 'button', class: 'btn sm', disabled: busy, title: 'On this sheet, or everything that’s left', onclick: e => bulk(e.currentTarget, sheet) }, 'Accept or reject all', icon('down', 13)) : null, finish('')));
  }
  addEventListener('keydown', e => {
    if (!e.altKey || e.ctrlKey || e.metaKey || el.hidden || document.querySelector('dialog[open]')) return;
    const run = { ArrowDown: () => step(1), ArrowUp: () => step(-1), Enter: () => decide('accept'), Backspace: () => decide('reject') }[e.key]; if (run) { e.preventDefault(); e.stopPropagation(); run(); }
  }, true);
  return {
    draw, step, get current() { return list().find(g => g.key === cur)?.all[0] || null; },
    first() { const l = list(); if (l.length) go(l[0]); },
    /* The person selected something that has a change waiting, so that's the one to show. */
    pick(path, id, col) { const g = list().find(g => g.all.some(y => y.k.path === path && y.s.id === id && (y.s.k === 'new' || y.s.col === col))); if (g && g.key !== cur) { cur = g.key; draw(); } },
    get waiting() { return list().length; }
  };
}
