/* Light and dark, copy buttons, the page menu and search. The pages work without it. Copied to site/docs/ by scripts/docs.mjs. */
const ROOT = document.documentElement, UP = document.currentScript.dataset.up;
ROOT.classList.add('js'); { let s = null; try { s = localStorage.getItem('sheetmd.theme'); } catch { /* not allowed here */ } if (s ? s === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches) ROOT.classList.add('dark'); }

document.addEventListener('DOMContentLoaded', () => {
  const $ = i => document.getElementById(i), q = $('q'), hits = $('hits');
  const icons = () => { const d = ROOT.classList.contains('dark'); $('sun').classList.toggle('hidden', !d); $('moon').classList.toggle('hidden', d); }; icons();
  $('theme').onclick = () => { const d = ROOT.classList.toggle('dark'); try { localStorage.setItem('sheetmd.theme', d ? 'dark' : 'light'); } catch { /* not allowed here */ } icons(); };
  $('menu').onclick = () => $('menu').setAttribute('aria-expanded', $('menu').getAttribute('aria-expanded') !== 'true');
  { const side = $('side'), now = side.querySelector('[aria-current]'); if (now && side.scrollHeight > side.clientHeight) side.scrollTop = now.offsetTop - side.clientHeight / 2; }
  document.querySelectorAll('.copy').forEach(b => b.onclick = async () => { const pre = b.previousElementSibling; try { await navigator.clipboard.writeText(pre.textContent); b.textContent = 'Copied'; } catch { getSelection().selectAllChildren(pre); b.textContent = 'Selected'; } setTimeout(() => { b.textContent = 'Copy'; }, 1800); });

  /* Marks where you are in “On this page”. */
  const marks = [...document.querySelectorAll('#toc a')], heads = marks.map(a => $(decodeURIComponent(a.hash.slice(1))));
  if (marks.length) { const see = () => { let n = heads.findLastIndex(h => h.getBoundingClientRect().top < 120); if (innerHeight + scrollY >= ROOT.scrollHeight - 4) n = marks.length - 1; marks.forEach((a, i) => a.classList.toggle('on', i === n)); }; addEventListener('scroll', see, { passive: true }); see(); }

  /* Search. Every word has to be somewhere, and a match in a heading counts for more. The list is fetched the first time it's needed. */
  let list = null, busy = null; const load = () => busy ||= fetch(`${UP}search.json`).then(r => { if (!r.ok) throw Error(r.status); return r.json(); }).then(x => { list = x.map(([url, page, head, words, group]) => ({ url, page, head, words, group, a: page.toLowerCase(), b: head.toLowerCase(), c: words.toLowerCase() })); }).catch(() => { busy = null; });
  const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text }), marked = (node, text, terms) => { const low = text.toLowerCase(); let i = 0; while (i < text.length) { const next = terms.map(t => [low.indexOf(t, i), t.length]).filter(x => x[0] >= 0).sort((a, b) => a[0] - b[0] || b[1] - a[1])[0]; if (!next) break; node.append(text.slice(i, next[0]), el('mark', text.slice(next[0], next[0] + next[1]))); i = next[0] + next[1]; } node.append(text.slice(i)); return node; };
  const shut = () => { hits.hidden = true; };
  async function look() {
    const terms = q.value.toLowerCase().split(/\s+/).filter(Boolean); if (!terms.length) { shut(); $('count').textContent = ''; return; } if (!list) await load(); if (!list) { hits.replaceChildren(el('p', 'Search isn’t available right now.')); hits.hidden = false; return; } if (terms.join() !== q.value.toLowerCase().split(/\s+/).filter(Boolean).join()) return;
    const found = list.map(x => { let n = 0; for (const t of terms) { const s = (x.b === t ? 40 : x.b.startsWith(t) ? 24 : x.b.includes(t) ? 16 : 0) + (x.a.includes(t) ? x.head ? 6 : 20 : 0) + (x.c.includes(t) ? 3 : 0); if (!s) return null; n += s; } return { x, n: x.group === 'The spec' ? n * .6 : n }; }).filter(Boolean).sort((a, b) => b.n - a.n).slice(0, 9);
    hits.replaceChildren(...(found.length ? found.map(({ x }) => { const a = document.createElement('a'), at = Math.max(0, x.c.indexOf(terms.find(t => x.c.includes(t)) || '') - 30), cut = at ? x.words.indexOf(' ', at) + 1 : 0; a.href = (UP === './' ? '' : UP) + x.url || './'; const b = document.createElement('b'); if (x.head) b.append(`${x.page}: `); marked(b, x.head || x.page, terms); a.append(b); if (x.words) a.append(marked(document.createElement('small'), (cut ? '… ' : '') + x.words.slice(cut, cut + 150), terms)); return a; }) : [el('p', 'Nothing found. Try another word.')]));
    hits.hidden = false; hits.scrollTop = 0; $('count').textContent = found.length ? `${found.length} result${found.length === 1 ? '' : 's'}` : 'Nothing found';
  }
  q.onfocus = () => { load(); if (q.value) look(); }; q.oninput = look; hits.onclick = e => { if (e.target.closest('a')) shut(); };
  addEventListener('keydown', e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName); if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); q.focus(); return; }
    const inside = document.activeElement === q || hits.contains(document.activeElement); if (!inside) return; const all = [...hits.querySelectorAll('a')], n = all.indexOf(document.activeElement);
    if (e.key === 'Escape') { if (document.activeElement !== q) q.focus(); shut(); } else if (hits.hidden || !all.length) return; else if (e.key === 'ArrowDown') { e.preventDefault(); (all[n + 1] || all[0]).focus(); } else if (e.key === 'ArrowUp') { e.preventDefault(); (n > 0 ? all[n - 1] : q).focus(); } else if (e.key === 'Enter' && document.activeElement === q) { e.preventDefault(); all[0].click(); }
  });
  addEventListener('click', e => { if (!e.target.closest('.find')) shut(); }); addEventListener('focusin', e => { if (!e.target.closest('.find')) shut(); });
});
