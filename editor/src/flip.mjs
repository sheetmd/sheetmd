/* Other ways of laying out the sheet in front, over the top of the grid: on its side, one record under another,
   or with what's suggested put next to what's there. They're for reading and reviewing. Nothing in the workbook is
   moved or added, and editing is done in the ordinary view. */
import { h } from './ui.mjs';
import { diffView } from './review.mjs';

export const SHAPES = [['grid', 'Spreadsheet', 'table'], ['columns', 'Rows as columns', 'transpose'], ['stacked', 'Stacked records', 'stacked']];

/* host: table() -> { name, sheets, top, left, rows: [[words]] } or null, changes() -> Map of "r/c" to { s, colour, fresh },
   shape(), version() -> 'both' | 'before' | 'after', pick(r, c), edit(r, c), show(sheet) */
export function flipper(el, host) {
  let drawn = '', picked = '', last = '';
  const body = h('div', { class: 'fp-body' }), tabs = h('div', { class: 'fp-tabs', role: 'tablist', 'aria-label': 'Sheets' }); el.replaceChildren(body, tabs);
  return {
    draw(at) {
      const t = host.table(); if (!t) return; const marks = host.changes(), shape = host.shape(), version = host.version();
      const sig = JSON.stringify([t, shape, version, [...(t.hide || [])], [...marks].map(([k, m]) => [k, m.s.to, m.colour])]);
      if (sig !== drawn) {
        drawn = sig; const was = `${t.name}/${shape}` === last ? [body.scrollLeft, body.scrollTop] : [0, 0]; last = `${t.name}/${shape}`; picked = '';
        const [head = [], ...every] = t.rows, width = head.length;
        const mark = (i, c) => marks.get(`${t.top + 1 + i}/${t.left + c}`);
        /* A suggested row isn't there yet, so "before" leaves it out. */
        const fresh = i => head.some((_, c) => mark(i, c)?.fresh);
        const rows = every.map((_, i) => i).filter(i => !t.hide?.has(t.top + 1 + i) && !(version === 'before' && fresh(i)) && (every[i].some(Boolean) || fresh(i)));
        /* which: both, before or after. */
        const cell = (tag, i, c, which = version, more = {}) => {
          const r = t.top + 1 + i, col = t.left + c, m = mark(i, c);
          const value = !m ? every[i][c] : which === 'both' ? diffView(m.s.was, m.s.to) : String((which === 'before' ? m.s.was : m.s.to) ?? '');
          return h(tag, { 'data-at': `${r}/${col}`, tabindex: '0', ...more, class: [m ? `sug ${which}` : '', more.class || ''].join(' ').trim(), style: m ? `--who:${m.colour}` : null, onclick: () => host.pick(r, col), ondblclick: () => host.edit(r, col), onkeydown: e => { if (e.key === 'Enter') host.pick(r, col); if (e.key === 'F2') host.edit(r, col); } }, value);
        };
        const changed = c => rows.some(i => mark(i, c));
        let view;
        if (shape === 'columns') view = h('table', {}, h('thead', {}, h('tr', {}, h('th', { scope: 'row' }, head[0] || ''), rows.map(i => cell('th', i, 0, version, { scope: 'col' })))), h('tbody', {}, head.slice(1).map((name, j) => h('tr', {}, h('th', { scope: 'row' }, name), rows.map(i => cell('td', i, j + 1))))));
        else view = h('div', { class: 'stack' }, rows.map(i => h('section', { class: head.some((_, c) => mark(i, c)) ? 'rec hit' : 'rec' }, h('table', {}, h('tbody', {}, head.map((name, c) => h('tr', {}, h('th', { scope: 'row' }, name), cell('td', i, c))))))));
        body.replaceChildren(width ? view : h('p', { class: 'none' }, 'There’s nothing on this sheet.'));
        tabs.replaceChildren(...t.sheets.map(n => h('button', { type: 'button', role: 'tab', 'aria-selected': String(n === t.name), onclick: () => host.show(n) }, n)));
        [body.scrollLeft, body.scrollTop] = was;
      }
      const key = at && at.sheet === t.name ? `${at.r}/${at.c}` : ''; if (key === picked) return; picked = key; for (const x of body.querySelectorAll('.pick')) x.classList.remove('pick');
      const found = key ? [...body.querySelectorAll(`[data-at="${key}"]`)] : [], td = found.at(-1); if (!td) return; for (const x of found) x.classList.add('pick');
      /* Brought into view clear of the field names and the headings, which stay put. */
      const b = body.getBoundingClientRect(), r = td.getBoundingClientRect(), names = body.querySelector('tbody th')?.offsetWidth || 0, top = body.querySelector('thead')?.offsetHeight || 0;
      if (r.left < b.left + names || r.right > b.right) body.scrollLeft += r.left - b.left - names;
      if (r.top < b.top + top || r.bottom > b.bottom) body.scrollTop += r.top - b.top - top - 8;
    }
  };
}
