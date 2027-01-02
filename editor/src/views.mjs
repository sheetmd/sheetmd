/* Ways of looking at a linked workbook that are worth keeping: filtered views of a sheet, and layouts of its text.
   They're kept in a small file beside the workbook, such as Budget.views.json, and never inside it.
   A view holds what was typed or ticked to filter by, which can be words from the sheet. A locked workbook keeps none. */
import { h, ask, askName, menu, closeMenu, toast } from './ui.mjs';
import { plain } from '../../core/rich.mjs';

const words = v => plain(String(v ?? '')).replace(/\s+/g, ' ').trim();
/* One rule: { column, has: 'text' } or { column, any: ['a', 'b'] }. A row shows when every rule is met. */
export const meets = (rules, names, row) => rules.every(r => { const i = names.indexOf(r.column); if (i < 0) return true; const v = words(row[i]); return r.any ? r.any.includes(v) : v.toLowerCase().includes(String(r.has || '').toLowerCase()); });
/* A filter in a few words, for a list of them. */
export const say = f => Object.values(f).flat().map(r => `${r.column}: ${r.any ? r.any.map(v => v || 'blank').join(', ') : `“${r.has}”`}`).join(' · ');
const copy = v => structuredClone(v);

export const lookOf = l => JSON.stringify({ layout: l.layout || null, level: l.level || 2, show: l.show || [] });

/* host: path(), read(path), write(path, bytes), changed() */
export function views(host) {
  let now = {}, name = '', asked = false;
  const blank = () => ({ views: [], layouts: [], default: '' });
  const load = () => { try { const b = host.read(host.path()); return b ? { ...blank(), ...JSON.parse(new TextDecoder().decode(b)) } : blank(); } catch { return blank(); } };
  const keep = async (d, quiet) => { try { await host.write(host.path(), new TextEncoder().encode(`${JSON.stringify(d, null, 2)}\n`)); return true; } catch (x) { if (!quiet) toast(`That couldn’t be kept. ${x.message}`, { bad: true }); return false; } };
  const use = v => { name = v?.name || ''; now = copy(v?.filters || {}); host.changed(); };
  const set = (sheet, rules) => { if (rules.length) now[sheet] = rules; else delete now[sheet]; name = ''; cycle = false; host.changed(); };
  async function saveAs(filters = now) {
    const f = copy(filters), n = await askName('Save this view', name || say(f).replace(/:/g, ' -').replace(/[\\/*?"<>|]/g, '').slice(0, 40).trim() || 'My view', 'Save'); if (!n) return;
    const d = load(); d.views = [...d.views.filter(v => v.name !== n), { name: n, filters: f }]; 
    if (await keep(d)) { name = n; now = f; cycle = false; host.changed(); toast(`“${n}” saved.`, { act: 'Open with it', run: () => opening(n) }); }
  }
  const opening = async n => { const x = load(); x.default = x.default === n ? '' : n; if (await keep(x)) toast(x.default ? `This file will open showing “${n}”.` : 'This file will open showing all rows.'); };
  /* The drop-down on a column's name, as in Excel: tick what to show, and it's shown at once. */
  function column(where, sheet, names, rows, i) {
    const col = names[i], all = [...new Set(rows.map(r => words(r[i])))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), rule = () => (now[sheet] || []).find(r => r.column === col);
    const others = () => (now[sheet] || []).filter(r => r.column !== col), find = h('input', { type: 'search', placeholder: 'Search', 'aria-label': `Search ${col}` });
    const apply = () => { const ticked = boxes.filter(b => b.checked).map(b => b.dataset.v); every.checked = ticked.length === all.length; every.indeterminate = !!ticked.length && !every.checked; set(sheet, ticked.length === all.length ? others() : [...others(), { column: col, any: ticked }]); count(); };
    const on = v => { const r = rule(); return !r || (r.any ? r.any.includes(v) : v.toLowerCase().includes(String(r.has || '').toLowerCase())); };
    const boxes = all.map(v => h('input', { type: 'checkbox', checked: on(v), 'data-v': v, onchange: () => apply() })), labels = boxes.map(b => h('label', {}, b, h('span', {}, b.dataset.v || '(blank)')));
    const every = h('input', { type: 'checkbox', checked: boxes.every(b => b.checked), onchange: () => { for (const [n, b] of boxes.entries()) if (!labels[n].hidden) b.checked = every.checked; apply(); } }); every.indeterminate = !every.checked && boxes.some(b => b.checked);
    find.addEventListener('input', () => { const q = find.value.toLowerCase(); for (const [n, l] of labels.entries()) l.hidden = !all[n].toLowerCase().includes(q); });
    /* Enter keeps only what the search found. */
    find.addEventListener('keydown', e => { if (e.key !== 'Enter') return; e.preventDefault(); for (const [n, b] of boxes.entries()) b.checked = !labels[n].hidden; apply(); });
    const total = h('small', {}), count = () => { total.textContent = `${rows.filter(r => meets(now[sheet] || [], names, r)).length} of ${rows.length} rows`; }; count();
    const el = h('div', { class: 'colf' }, h('header', {}, h('b', {}, col), total), find, h('label', { class: 'colf-all' }, every, h('span', {}, 'Select all')), h('div', { class: 'colf-list' }, labels),
      h('footer', {}, h('button', { type: 'button', class: 'lk', onclick: () => { for (const b of boxes) b.checked = true; apply(); } }, 'Clear filter'), h('span', { class: 'grow' }), h('button', { type: 'button', class: 'btn sm', onclick: () => { closeMenu(); if (Object.keys(now).length) saveAs(); else toast('Nothing is filtered yet, so there’s no view to save.'); } }, 'Save view…'), h('button', { type: 'button', class: 'btn sm main', onclick: closeMenu }, 'OK')));
    menu(where, [el], { label: `Filter ${col}`, wide: true, focus: false }); find.focus({ preventScroll: true });
  }
  /* The bookmark. Empty until a saved view is on. Picking one from the list starts going round: each press is the next view, then none. */
  let cycle = false;
  const place = () => load().views.findIndex(v => v.name === name) + 1;
  function list(where) {
    const d = load(), on = place() > 0, filtered = Object.keys(now).length > 0;
    const unsave = async () => { const x = load(), gone = x.views.find(v => v.name === name), was = x.default; x.views = x.views.filter(v => v.name !== name); if (x.default === name) x.default = ''; if (await keep(x)) { cycle = false; use(null); toast(`“${gone.name}” is no longer saved.`, { act: 'Undo', run: async () => { const y = load(); y.views.push(gone); y.default = was; if (await keep(y)) use(gone); } }); } };
    menu(where, [on ? { label: 'Unsave this view', icon: 'bookmarked', note: name, run: unsave } : { label: 'Save this view…', icon: 'bookmark', note: filtered ? say(now) : 'Filter a column first', off: !filtered, run: () => saveAs() },
      on ? { label: 'Open the file with this view', icon: 'pin', on: d.default === name, run: () => opening(name) } : null, '-',
      ...(d.views.length ? d.views.map((v, i) => ({ label: v.name, note: `${i + 1} · ${say(v.filters) || 'all rows'}${v.name === d.default ? ' · opens with the file' : ''}`, icon: 'bookmark', on: v.name === name, run: () => { cycle = true; use(v); } })) : [h('p', { class: 'mh' }, 'No saved views yet')])], { label: 'Saved views', wide: true });
  }
  return {
    rules: sheet => now[sheet] || [], get name() { return name; }, column,
    get mark() { return { n: place(), cycle, count: load().views.length, name }; },
    /* The view that opens by default, applied once. */
    start() { if (asked) return; asked = true; const d = load(), v = d.views.find(x => x.name === d.default); if (v) use(v); },
    press(where) { if (!cycle) return list(where); const d = load(), next = d.views[place()]; if (place() && next) return use(next); cycle = false; use(null); },
    list,
    /* Layouts of the text. current: the one in the file now. choose(look) writes the text that way. */
    layouts(where, sheet, current, built, choose, change) {
      const d = load(), mine = d.layouts.filter(l => l.sheet === sheet), is = lookOf(current), all = [...built.map(b => ({ ...b, mine: false })), ...mine.map(l => ({ label: l.name, look: l.look, mine: true }))];
      menu(where, [...all.map(l => ({ label: l.label, on: lookOf(l.look) === is, run: () => choose(l.look) })), '-', { label: 'Change the layout…', icon: 'rows', run: change },
        { label: 'Save this layout…', icon: 'plus', run: async () => { const n = await askName('Save this layout', 'My layout', 'Save'); if (!n) return; const x = load(); x.layouts = [...x.layouts.filter(l => !(l.sheet === sheet && l.name === n)), { name: n, sheet, look: JSON.parse(is) }]; if (await keep(x)) toast(`“${n}” saved.`); } },
        ...mine.map(l => ({ label: `Forget “${l.name}”`, icon: 'bin', run: async () => { const x = load(); x.layouts = x.layouts.filter(y => !(y.sheet === sheet && y.name === l.name)); await keep(x); } }))], { label: 'Text layout', wide: true });
    }
  };
}
