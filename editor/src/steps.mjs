/* Numbered steps down one side of a window, one open at a time. A closed step shows what it's set to, so nothing is hidden. */
import { h, icon } from './ui.mjs';

/* list: [{ id, title, why, body, sum, need }]. why, sum: words, or a function that gives them. need(): true while the step is waiting for an answer.
   Returns { el, go, draw, at, last, missing }. */
export function stepper(list, { onstep = () => {} } = {}) {
  let at = 0; const been = new Set(), val = v => typeof v === 'function' ? v() : v, live = h('p', { class: 'vh', role: 'status' }), el = h('div', { class: 'stp' });
  const rows = list.map((s, i) => { const num = h('span', { class: 'stn', 'aria-hidden': 'true' }), sum = h('span', { class: 'sum' }), why = h('div', { class: 'why1' }), btn = h('button', { type: 'button', 'aria-controls': `stp-${s.id}`, onclick: () => go(i) }, num, h('b', {}, s.title), sum, icon('down', 13)), body = h('div', { class: 'bd', id: `stp-${s.id}`, role: 'group', 'aria-label': s.title }, why, s.body); return { s, num, sum, why, btn, body, li: h('li', { 'data-step': s.id }, h('h3', {}, btn), body) }; });
  function draw() {
    for (const [i, r] of rows.entries()) { const on = i === at, need = !!r.s.need?.(), done = !on && !need && been.has(i); r.li.className = `${on ? 'cur' : ''}${need ? ' ask' : ''}${done ? ' did' : ''}`; r.btn.setAttribute('aria-expanded', String(on)); r.body.hidden = !on; r.num.replaceChildren(done ? icon('check', 13) : need && !on ? '!' : String(i + 1)); r.sum.replaceChildren(...[on ? '' : need ? 'Needs an answer' : val(r.s.sum) || ''].flat()); r.why.replaceChildren(...[val(r.s.why) || ''].flat()); }
  }
  function go(i) { been.add(at); at = Math.max(0, Math.min(list.length - 1, i)); draw(); live.textContent = `Step ${at + 1} of ${list.length}: ${list[at].title}`; rows[at].body.scrollTop = 0; onstep(at); const box = el.parentElement; if (box && box.scrollHeight > box.clientHeight) box.scrollTop += rows[at].li.getBoundingClientRect().top - box.getBoundingClientRect().top; }
  el.append(h('ol', {}, rows.map(r => r.li)), live); draw();
  return { el, go, draw, get at() { return at; }, get id() { return list[at].id; }, get steps() { return list.length; }, get last() { return at === list.length - 1; }, get next() { return list[at + 1]; }, get waiting() { return !!list[at].need?.(); }, get missing() { return list.findIndex(s => s.need?.()); } };
}
