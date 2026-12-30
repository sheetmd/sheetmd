/* Which columns go in the text, and how each one is written there. Used when a sheet is first linked, and by Row layout afterwards. */
import { h, icon } from './ui.mjs';
import { startText } from './text.mjs';
import { places } from './link.mjs';
import { tidyShow } from '../../core/items.mjs';
import * as P from '../../core/project.mjs';
import { Store } from '../../core/history.mjs';
import { plain } from '../../core/rich.mjs';

const KINDS = [['heading', 'Heading', 'In the heading, after the ID', 'M3 3v10M10 3v10M3 8h7'], ['list', 'List', 'A dot point, such as “Owner: Ana”', 'M3 4.5h.1M6 4.5h7.5M3 8h.1M6 8h7.5M3 11.5h.1M6 11.5h7.5'], ['indented', 'Indented', 'A dot point tucked under the one above', 'M3 4h.1M6 4h7.5M6 8h.1M9 8h4.5M6 12h.1M9 12h4.5'], ['bullets', 'Dot points', 'Each line in the cell becomes its own dot point', 'M2.5 3.5h6M4 7h.1M6.5 7h7M4 10h.1M6.5 10h7M4 13h.1M6.5 13h7'], ['text', 'Text', 'Plain text with no label. One column only', 'M2.5 4h11M2.5 8h11M2.5 12h7'], ['inline', 'After its name', 'The name in bold, then the text beside it', 'M2.5 5h3M8 5h5.5M2.5 9h11M2.5 13h7'], ['above', 'Below its name', 'The name in bold, then the text underneath', 'M2.5 4h4M2.5 8.5h11M2.5 12.5h8'], ['section', 'Own heading', 'A small heading with the text under it', 'M3 2.5v4M7 2.5v4M3 4.5h4M2.5 10h11M2.5 13.5h7'], ['table', 'Small table', 'Side by side with its neighbours in a small table', 'M2.5 3.5h11v9h-11zM2.5 7.5h11M8 3.5v9'], ['collapsed', 'Fold-away', 'Hidden until someone opens it', 'm3 5 3 3-3 3M8.5 8h5']];
const MORE = { key: 'M6 13.2a3.1 3.1 0 1 0 0-6.2 3.1 3.1 0 0 0 0 6.2ZM8.3 7.9 13.6 2.6M11 5.2l2 2', col: 'M2.5 3h11v10h-11zM6.2 3v10M9.8 3v10', row: 'M2.5 3h11v10h-11zM2.5 6.3h11M2.5 9.7h11', table1: 'M2 3h12v10H2zM2 6.3h12M2 9.7h12M6 3v10M10 3v10', items: 'M2.5 3h6M4 5.7h9.5M2.5 10h6M4 12.7h9.5', both: 'M2 6h11M10.5 3.5 13 6M14 10H3M5.5 12.5 3 10', grip: 'M6 4h.1M10 4h.1M6 8h.1M10 8h.1M6 12h.1M10 12h.1' }, SOLID = { col: 'M6.2 3h3.6v10H6.2z', row: 'M2.5 6.3h11v3.4h-11z' };
/* The small pictures that tell a column, a row, a list and so on apart. */
export function sign(k, size = 16) { const s = icon('x', size); s.classList.add('sgn'); s.innerHTML = `${SOLID[k] ? `<path d="${SOLID[k]}" fill="currentColor" stroke="none" opacity=".45"/>` : ''}<path d="${MORE[k] || KINDS.find(x => x[0] === k)?.[3]}"${k === 'grip' ? ' stroke-width="2"' : ''}/>`; return s; }
export const nameOf = k => KINDS.find(x => x[0] === k)?.[1] || k;
export const short = (v, n = 90) => { v = plain(String(v ?? '')).replace(/\s+/g, ' '); return v.length > n ? `${v.slice(0, n)}…` : v; };

/* Small drawings of the two ways the text can look. */
const thumb = k => { const s = icon('x', 16); s.setAttribute('viewBox', '0 0 64 46'); s.setAttribute('width', 64); s.setAttribute('height', 46); s.setAttribute('class', 'thumb'); s.innerHTML = k === 'table' ? '<path class="f" d="M3 5h58v9H3z"/><path d="M3 5h58v36H3zM3 14h58M3 23h58M3 32h58M20 5v36M42 5v36"/>' : '<path class="t" d="M3 6h30M3 28h24"/><path d="M8 13h.1M13 13h34M8 19h.1M13 19h26M8 35h.1M13 35h38M8 41h.1M13 41h22"/>'; return s; };

/* sheet: { key, columns, rows, look, merges }. look: the layout to start from. best: the shape to suggest. noKey: the ID hasn't been chosen yet.
   Returns the two parts, shape and cols, with get() for the layout and said() for what's been chosen, in words. */
export function arranger({ sheet, look, best = '', noKey = false, onchange = () => {}, onpoint = () => {} }) {
  const { key, columns, rows } = sheet, first = rows.find(r => columns.filter(c => r[c]).length > columns.length * .6) || rows[0] || {}, guess = P.suggest(sheet).show, off = new Set((look.show || []).filter(s => s.as === 'hidden').flatMap(s => s.cols)); let mode = look.layout ? 'items' : 'table', drag = null, level = look.level || 2;
  /* parts: every column once, in the order it's written. A column that's left out keeps its place, so ticking it again puts it back where it was. */
  const listOf = show => { let g = 0; return tidyShow(show, key).flatMap(s => { g++; return s.cols.map(c => ({ c, as: s.as, g, down: !!s.down, on: true })); }); };
  let parts = (() => { const G = listOf(guess), L = look.layout ? listOf(look.show.filter(s => s.as !== 'hidden')) : G, had = new Set(L.map(p => p.c)), was = c => G.find(p => p.c === c)?.as; const all = [...L, ...columns.filter(c => !had.has(c)).map(c => ({ c, as: was(c) && was(c) !== 'text' ? was(c) : 'list', g: 0, on: false }))]; for (const p of all) if (off.has(p.c)) p.on = false; return all; })();
  const show = () => { const o = []; for (const p of parts) { if (!p.on) continue; const z = o.at(-1); if (z && z.as === p.as && (p.as !== 'table' || z.g === p.g)) z.cols.push(p.c); else o.push({ as: p.as, cols: [p.c], ...(p.as === 'table' ? { g: p.g, ...(p.down ? { down: true } : {}) } : {}) }); } return o.map(({ g, ...s }) => s); }, left = () => parts.filter(p => !p.on).map(p => p.c);
  const get = () => { const no = left(); if (mode === 'items') return { layout: 'items', level, show: [...tidyShow(show(), key), ...(no.length ? [{ as: 'hidden', cols: no }] : [])] }; return { layout: null, level, show: no.length ? [{ as: 'heading', cols: columns.filter(c => !no.includes(c)) }, { as: 'hidden', cols: no }] : [] }; };
  const tidy = () => { const was = parts, next = listOf(show()); for (const [i, p] of was.entries()) if (!p.on) { const at = i ? next.findIndex(x => x.c === was[i - 1].c) + 1 : 1; next.splice(at, 0, p); } parts = next; };
  const shape = h('div', { class: 'shape', role: 'group', 'aria-label': 'How the text looks' }), cols = h('div', { class: 'arr' }), list = h('ul', { class: 'cs' }), rowOf = c => `li[data-c="${CSS.escape(c)}"]`; const changed = focus => { if (mode === 'items') tidy(); draw(); if (focus) (shape.querySelector(focus) || cols.querySelector(focus))?.focus(); onchange(get()); };
  const setAs = (p, as) => { p.as = as; const i = parts.indexOf(p); if (as === 'table') { const n = [parts[i - 1], parts[i + 1]].find(x => x?.as === 'table' && x.on); p.g = n ? n.g : Math.max(0, ...parts.map(x => x.g)) + 1; p.down = n ? n.down : false; } };
  const moves = p => { const v = parts.filter(x => x.on && x.c !== key), i = v.indexOf(p); return [v[i - 1], v[i + 1]]; }, moveTo = (p, to, after) => { parts.splice(parts.indexOf(p), 1); parts.splice(parts.indexOf(to) + (after ? 1 : 0), 0, p); if (to.as === 'table' && p.as === 'table') p.g = to.g; };
  /* How one column is written, chosen from a list that opens beside it. */
  function choose(btn, p) {
    const [up, dn] = moves(p), m = h('div', { class: 'fmt', popover: 'auto', role: 'menu', 'aria-label': `How ${p.c} is written` }), pick = run => { m.hidePopover(); run(); changed(`${rowOf(p.c)} .as`); };
    m.append(...KINDS.map(([k, n, why]) => h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(p.as === k), onclick: () => pick(() => setAs(p, k)) }, sign(k, 18), h('b', {}, n), h('small', {}, why))), h('div', { class: 'mv' },
      p.as === 'table' ? h('span', { class: 'seg words' }, ...[[false, 'Names above'], [true, 'Names beside']].map(([b, n]) => h('button', { type: 'button', 'aria-pressed': String(!!p.down === b), onclick: () => pick(() => { for (const x of parts) if (x.as === 'table' && x.g === p.g) x.down = b; }) }, n))) : null, h('span', { class: 'grow' }), h('button', { type: 'button', class: 'btn sm', disabled: !up, onclick: () => pick(() => moveTo(p, up, false)) }, 'Move up'), h('button', { type: 'button', class: 'btn sm', disabled: !dn, onclick: () => pick(() => moveTo(p, dn, true)) }, 'Move down')));
    (btn.closest('dialog') || document.body).append(m); btn.setAttribute('aria-expanded', 'true'); m.addEventListener('toggle', e => { if (e.newState === 'closed') { m.remove(); btn.setAttribute('aria-expanded', 'false'); } });
    m.addEventListener('keydown', e => { if (!/^Arrow(Up|Down)$/.test(e.key)) return; e.preventDefault(); const l = [...m.querySelectorAll('button:not(:disabled)')], i = l.indexOf(document.activeElement); l[(i + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length].focus(); });
    m.showPopover(); const r = btn.getBoundingClientRect(), w = m.offsetWidth, k = m.offsetHeight; m.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.right - w))}px`; m.style.top = `${r.bottom + 4 + k <= innerHeight - 8 ? r.bottom + 4 : Math.max(8, r.top - k - 4 >= 8 ? r.top - k - 4 : innerHeight - k - 8)}px`; m.querySelector('[aria-checked=true]')?.focus({ preventScroll: true });
  }
  function one(p) {
    const id = p.c === key, items = mode === 'items', v = short(first[p.c]);
    return h('li', { 'data-c': p.c, class: p.on ? '' : 'off', draggable: items && !id ? 'true' : null }, h('span', { class: 'gr', 'aria-hidden': 'true' }, items && !id ? sign('grip', 14) : null), h('input', { type: 'checkbox', checked: p.on, disabled: id, 'aria-label': `Put ${p.c} in the text`, title: id ? 'The ID always goes in' : null, onchange: e => { p.on = e.target.checked; if (p.on && p.as === 'text' && parts.some(x => x !== p && x.on && x.as === 'text')) p.as = 'section'; changed(`${rowOf(p.c)} input`); } }),
      h('span', { class: 'nm', title: v ? `${p.c}: ${v}` : p.c }, items ? null : sign('col', 15), h('b', {}, p.c), v ? h('small', {}, v) : null),
      id ? h('span', { class: 'tagk' }, sign('key', 13), items ? 'Unique ID, in the heading' : 'Unique ID') : items ? h('button', { type: 'button', class: 'as', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': `${p.c} is written as: ${nameOf(p.as)}. Change`, disabled: !p.on, onclick: e => choose(e.currentTarget, p) }, sign(p.as), nameOf(p.as), icon('down', 11)) : null);
  }
  const count = () => { const seen = noKey ? parts.filter(p => p.c !== key) : parts, n = seen.filter(p => p.on).length; return [n, seen.length]; };
  function draw() {
    const sc = list.scrollTop, all = mode === 'items' ? parts : columns.map(c => parts.find(p => p.c === c)), seen = noKey ? all.filter(p => p.c !== key) : all, [n, of] = count(), whole = n === of;
    const box = h('input', { type: 'checkbox', checked: whole, onchange: () => { for (const p of parts) p.on = !whole || p.c === key; changed('.all input'); } }); box.indeterminate = !whole; list.replaceChildren(...seen.map(one));
    shape.replaceChildren(...[['table', 'One table', 'Every row is one line. Good for short values.'], ['items', 'A section for each row', 'Every row gets a heading. Good for long notes.']].map(([k, t, d]) => h('button', { type: 'button', 'data-v': k, 'aria-pressed': String(mode === k), onclick: () => { mode = k; changed(`[data-v=${k}]`); } }, thumb(k), h('span', {}, h('b', {}, t, best === k ? h('em', {}, 'Suggested') : null), h('small', {}, d)))));
    cols.replaceChildren(h('label', { class: 'all' }, box, h('b', {}, 'All columns'), h('span', {}, `${n} of ${of} go in`)), list); list.scrollTop = sc;
  }
  const at = e => e.target.closest?.('li[data-c]')?.dataset.c || null; list.addEventListener('mouseover', e => onpoint(at(e))); list.addEventListener('mouseleave', () => onpoint(null)); list.addEventListener('focusin', e => onpoint(at(e)));
  const into = x => { list.querySelectorAll('.into').forEach(q => q.classList.remove('into')); x?.classList.add('into'); };
  list.addEventListener('dragstart', e => { drag = parts.find(p => p.c === at(e)); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', drag?.c || ''); e.stopPropagation(); }); list.addEventListener('dragover', e => { const t = e.target.closest('li[draggable]'); if (!drag || !t) return; e.preventDefault(); e.stopPropagation(); into(t); }); list.addEventListener('dragend', () => { drag = null; into(null); });
  list.addEventListener('drop', e => { const to = parts.find(p => p.c === at(e)); e.preventDefault(); e.stopPropagation(); if (drag && to && to !== drag && to.c !== key) moveTo(drag, to, parts.indexOf(drag) < parts.indexOf(to)); drag = null; changed(); });
  draw(); return { shape, cols, get, get items() { return mode === 'items'; }, said: { shape: () => mode === 'items' ? 'A section for each row' : 'One table', cols: () => { const [n, of] = count(); return n === of ? `All ${n} columns` : `${n} of ${of} columns`; } } };
}

/* The text as it will be written, for the first rows. Drawn by the real text editor, so it looks the same as it will later. noKey leaves out IDs that haven't been added yet. */
export function previewer(sheet, { name = '', noKey = false, raw = false } = {}) {
  const at = h('div', { class: 'pv' }), t = startText(at, { inside: true }), title = h('b', {}, name); t.lock(true); t.label('Preview'); if (raw) t.raw(true); let text = '', now = null, spots = [], held = null;
  const btn = (v, l) => h('button', { type: 'button', title: v ? 'The plain text that’s in the file' : 'The tidy view, the way most apps show Markdown', 'aria-pressed': String(v === t.isRaw), onclick: e => { t.raw(v); for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); } }, l), note = h('span', {});
  const el = h('section', { class: 'outp', 'aria-label': 'Output' }, h('div', { class: 'cap2' }, h('h3', {}, 'Output'), h('span', { class: 'fi text', 'aria-hidden': 'true' }, 'M'), title, note, h('span', { class: 'grow' }), h('span', { class: 'seg words' }, btn(false, 'Formatted'), btn(true, 'Raw'))), at);
  return { el, get raw() { return t.isRaw; }, rename(n) { title.textContent = n; }, draw(look) {
    const n = look.layout ? 4 : 40, few = { ...sheet, rows: sheet.rows.slice(0, n), merges: (sheet.merges || []).filter(g => g.r + g.h <= n) }; note.textContent = sheet.rows.length > n ? `the first ${n} rows` : ''; now = look;
    let joins = []; spots = []; try {
      const full = P.link(new Store({}), few, { excel: 'x', md: 'x.md', look: { ...sheet.look, ...look } }).text, top = /^---\n[\s\S]*?\n---\n+/.exec(full)[0].length; text = full.slice(top).replace(/\n*<!-- excel\n[\s\S]*$/, '\n').trimEnd(); if (noKey) text = look.layout ? text.replace(/^(#{1,6} )(\S+)( — )?/gm, (m, a, id, b) => few.rows.some(r => r[sheet.key] === id) ? b ? a : `${a}…` : m).replace(/^<!-- end .*-->\n?/gm, '') : text.replace(/^\|[^|\n]*\|/gm, '|');
      else if (look.layout) { spots = places(full).rows.map(r => Object.fromEntries(Object.entries(r.values).map(([c, [a, b]]) => [c, [a - top, b - top]]))); joins = few.merges.flatMap(g => { const c = few.columns[g.c]; return Array.from({ length: g.h - 1 }, (_, i) => ({ at: spots[g.r + 1 + i]?.[c]?.[1], top: few.rows[g.r][few.key] })); }).filter(j => j.at != null); }
    } catch (x) { text ||= x.message; }
    t.open(text); t.marks({ grid: { locked: true }, joins }); if (held) requestAnimationFrame(() => this.point(null));
  }, hold(col) { held = col; this.point(null); }, point(col) {
    /* Pointing at a column lights it up here. One can be kept lit while its step is open. */
    col ||= held;
    at.querySelectorAll('.hi').forEach(x => x.classList.remove('hi')); for (const g of at.querySelectorAll('.grid table')) { const i = [...g.rows[0].cells].findIndex(c => c.innerText.trim() === col); if (i >= 0) for (const r of g.rows) r.querySelector(`[data-c="${i}"]`)?.parentElement.classList.add('hi'); }
    t.glow(col && now?.layout && spots[0]?.[col] || null);
  } };
}

/* Rules that were written in the text file itself, by an earlier version or by hand. They still work, so they can still be seen and changed. Returns { el, get }. */
export function ruler({ sheet, checks = {} }) {
  const { key, columns, look } = sheet, st = Object.fromEntries(columns.filter(c => c !== key && !look.formulas[c]).map(c => { const k = checks[c]; return [c, { was: k, req: !!k?.required, kind: !k ? '' : k.whole ? 'whole' : k.number || k.from != null || k.to != null ? 'number' : k.date ? 'date' : '' }]; }));
  const row = c => { const s = st[c], list = look.lists[c]; return h('tr', {}, h('th', { scope: 'row' }, c), h('td', {}, c === key ? 'Filled in for every row, and never repeated' : look.formulas[c] ? 'Worked out by a formula, so it can’t be typed over' : list ? [`One of: ${list.join(', ')}`, h('small', {}, 'From the dropdown in the workbook')] : h('select', { 'aria-label': `What ${c} can hold`, onchange: e => { s.kind = e.target.value; } }, [['', 'Anything'], ['number', 'A number'], ['whole', 'A whole number'], ['date', 'A date']].map(([v, l]) => h('option', { value: v, selected: s.kind === v }, l)))), h('td', {}, c === key || look.formulas[c] ? '' : h('label', { class: 'rq' }, h('input', { type: 'checkbox', checked: s.req, onchange: e => { s.req = e.target.checked; } }), h('span', {}, 'Must be filled in')))); };
  return { el: h('div', { class: 'rules' }, h('table', {}, h('tbody', {}, columns.map(row)))), get: () => Object.fromEntries(Object.entries(st).map(([c, s]) => { const keep = s.was || {}, num = /^(number|whole)$/.test(s.kind); return [c, { ...(num && keep.from != null ? { from: keep.from } : {}), ...(num && keep.to != null ? { to: keep.to } : {}), ...(keep.max ? { max: keep.max } : {}), ...(s.req ? { required: true } : {}), ...(s.kind === 'number' ? { number: true } : s.kind === 'whole' ? { whole: true } : s.kind === 'date' ? { date: true } : {}) }]; }).filter(([, k]) => Object.keys(k).length)) };
}
