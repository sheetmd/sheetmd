/* Formatted text. One reading of Markdown, shared by the friendly editor, Excel cells, Word and PDF.
   inline:  "a **b**"  <->  runs  [{ v: 'a ' }, { v: 'b', b: true }]
   blocks:  paragraphs, lists, headings, tables, collapsible sections
   Pure functions. No screen code. */

const lf = s => String(s ?? '').replace(/\r\n?/g, '\n');
export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const STYLE = ['a', 'b', 'i', 's', 'u', 'c'];                       // link, bold, italic, strike, underline, code
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: '\u00a0', larr: '←', uarr: '↑', mdash: '—' };
const TAG = { strong: 'b', b: 'b', em: 'i', i: 'i', del: 's', s: 's', u: 'u', code: 'c' };
const same = (x, y) => STYLE.every(k => (x[k] || '') === (y[k] || ''));
export function join(runs) { const o = []; for (const r of runs) { const l = o.at(-1); if (!r.img && !r.v) continue; if (l && !r.img && !l.img && same(l, r)) l.v += r.v; else o.push({ ...r }); } return o; }

/* Finds the closing symbol, skipping escapes and code. A run of three stars closes the inner italic first. */
function close(s, at, mark) {
  const ch = mark[0], n = mark.length;
  for (let i = at; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue; }
    if (s[i] === '`') { const m = /^(`+)[^`]([\s\S]*?[^`])?\1(?!`)/.exec(s.slice(i)); if (m) i += m[0].length - 1; continue; }
    if (s[i] !== ch) continue;
    let len = 1; while (s[i + len] === ch) len++;
    const ok = i > at && !/\s/.test(s[i - 1]);
    if (ok && n === 2 && len >= 2) return i + len - 2;
    if (ok && n === 1 && len !== 2 && (ch !== '_' || !/\w/.test(s[i + len] || ''))) return i;
    i += len - 1;
  }
  return -1;
}
export function inline(md, st = {}) {
  const s = lf(md), out = []; let t = '';
  const flush = () => { if (t) out.push({ ...st, v: t }); t = ''; }, inner = (x, k, v = true) => { flush(); out.push(...inline(x, { ...st, [k]: v })); };
  for (let i = 0; i < s.length;) {
    const r = s.slice(i), c = s[i]; let m, e;
    if (c === '\\' && /[!-/:-@[-`{-~]/.test(s[i + 1] || '')) { t += s[i + 1]; i += 2; continue; }
    if (c === '`' && (m = /^(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/.exec(r))) { flush(); out.push({ ...st, c: true, v: /^ .* $/.test(m[2]) && m[2].trim() ? m[2].slice(1, -1) : m[2] }); i += m[0].length; continue; }
    if (c === '*' || c === '_' || c === '~') {
      const two = s[i + 1] === c, free = !/\s/.test(s[i + (two ? 2 : 1)] || ' ') && (c !== '_' || !/\w/.test(s[i - 1] || ''));
      if (free && two && (e = close(s, i + 2, c + c)) > 0) { inner(s.slice(i + 2, e), c === '~' ? 's' : 'b'); i = e + 2; continue; }
      if (free && !two && c !== '~' && (e = close(s, i + 1, c)) > 0) { inner(s.slice(i + 1, e), 'i'); i = e + 1; continue; }
      let n = 1; while (s[i + n] === c) n++; t += s.slice(i, i + n); i += n; continue;
    }
    if (c === '!' && (m = /^!\[([^\]\n]*)\]\(([^)\s]+)\)/.exec(r))) { flush(); out.push({ ...st, img: m[2], v: m[1] }); i += m[0].length; continue; }
    if (c === '[' && !st.a && (m = /^\[((?:\\.|[^\]\\])+)\]\(((?:https?:|mailto:|#|\.{0,2}\/|[\w%.-]+)[^)\s]*)\)/.exec(r))) { inner(m[1], 'a', m[2]); i += m[0].length; continue; }
    if (c === '<') {
      if ((m = /^<br ?\/?>/i.exec(r))) { t += '\n'; i += m[0].length; continue; }
      if ((m = /^<(https?:[^>\s]+)>/.exec(r)) && !st.a) { flush(); out.push({ ...st, a: m[1], v: m[1] }); i += m[0].length; continue; }
      if ((m = /^<(strong|b|em|i|del|s|u|code)>([\s\S]*?)<\/\1>/i.exec(r))) { inner(m[2], TAG[m[1].toLowerCase()]); i += m[0].length; continue; }
    }
    if (c === '&' && (m = /^&(\w+);/.exec(r)) && ENT[m[1]]) { t += ENT[m[1]]; i += m[0].length; continue; }
    t += c; i++;
  }
  flush(); return join(out);
}
export const plain = md => inline(md).map(r => r.v).join('');

/* Runs back to Markdown. Symbols where every Markdown reader agrees on them, tags where they'd be misread. */
const escText = v => v.replace(/[\\*_~`[\]]/g, (c, i, s) => c === '_' && /\w/.test(s[i - 1] || '') && /\w/.test(s[i + 1] || '') ? c : '\\' + c).replace(/<(?=[a-z/!])/gi, '\\<').replace(/&(?=\w+;)/g, '\\&');
const punct = c => !c || /[\s!-/:-@[-`{-~\u00a0-\u00bf\u2010-\u2027]/.test(c);
export function toMd(runs) {
  const list = join(runs);
  const emit = (rs, keys, before, after) => {
    let o = '';
    for (let i = 0; i < rs.length;) {
      const r = rs[i], prev = o.at(-1) ?? before;
      if (r.img) { o += `![${r.v}](${r.img})`; i++; continue; }
      const k = keys.find(k => r[k]); if (!k) { o += escText(r.v); i++; continue; }
      let j = i + 1; while (j < rs.length && !rs[j].img && rs[j][k] === r[k]) j++;
      const grp = rs.slice(i, j).map(x => ({ ...x })), next = rs[j]?.v[0] ?? after; i = j;
      if (k === 'c') { const v = grp.map(x => x.v).join(''); o += /`|\n|^\s|\s$/.test(v) ? `<code>${escText(v)}</code>` : '`' + v + '`'; continue; }
      const rest = keys.filter(x => x !== k), lead = /^\s*/.exec(grp[0].v)[0];
      grp[0].v = grp[0].v.slice(lead.length); const tail = /\s*$/.exec(grp.at(-1).v)[0]; if (tail) grp.at(-1).v = grp.at(-1).v.slice(0, -tail.length);
      const g = grp.filter(x => x.v); if (!g.length) { o += lead + tail; continue; }
      if (k === 'a') { o += `${lead}[${emit(g, rest, '[', ']')}](${r.a})${tail}`; continue; }
      const L = lead ? ' ' : prev, R = tail ? ' ' : next, body = emit(g, rest, '*', '*'), a = body[0], z = body.at(-1);
      const mark = { b: '**', i: '_', s: '~~' }[k], tag = { b: 'strong', i: 'em', s: 'del', u: 'u' }[k];
      const ok = mark && !(body.includes('\n\n')) && (k === 'i' ? !/\w/.test(L || '') && !/\w/.test(R || '') && L !== '_' && R !== '_' : L !== mark[0] && R !== mark[0]) && (!punct(a) || punct(L)) && (!punct(z) || punct(R)) && a !== mark[0] && z !== mark[0];
      o += lead + (ok ? mark + body + mark : `<${tag}>${body}</${tag}>`) + tail;
    }
    return o;
  };
  return emit(list, STYLE, '', '');
}
/* The same meaning, whatever symbols were used. */
export const meaning = md => JSON.stringify(inline(lf(md).trim()).map(r => /^\s+$/.test(r.v) && !r.c ? { v: r.v } : r).reduce((a, r) => join([...a, r]), []));
export const sameMeaning = (a, b) => a === b || meaning(a) === meaning(b);

const safeUrl = u => /^(https?:|mailto:|#)/i.test(u) || /^data:image\/(png|jpeg|gif|svg\+xml);/i.test(u) || !/^[a-z][\w+.-]*:/i.test(u) ? u : '#';
export function inlineHtml(md) {
  return (typeof md === 'string' ? inline(md) : md).map(r => {
    if (r.img) return `<img src="${esc(safeUrl(r.img))}" alt="${esc(r.v)}">`;
    let h = esc(r.v).replace(/\n/g, '<br>');
    for (const [k, t] of [['c', 'code'], ['u', 'u'], ['s', 's'], ['i', 'em'], ['b', 'strong']]) if (r[k]) h = `<${t}>${h}</${t}>`;
    return r.a ? `<a href="${esc(safeUrl(r.a))}">${h}</a>` : h;
  }).join('');
}

/* ---------- Blocks ---------- */
const split = l => { let s = l.trim(); if (s[0] === '|') s = s.slice(1); const o = []; let at = 0; for (let i = 0; i < s.length; i++) { if (s[i] === '\\') i++; else if (s[i] === '|') { o.push(s.slice(at, i)); at = i + 1; } } if (s.slice(at).trim()) o.push(s.slice(at)); return o.map(x => x.trim().replace(/\\\|/g, '|')); };
const RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/, ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(?:\s+(.*)|\s*)$/;
export function blocks(md) {
  const L = Array.isArray(md) ? md : lf(md).split('\n'), out = []; let p = null;
  const para = () => { if (p) out.push({ t: 'p', md: p.join('\n') }); p = null; };
  for (let i = 0; i < L.length;) {
    const l = L[i]; let m;
    if (!l.trim()) { para(); i++; continue; }
    if ((m = /^ {0,3}(`{3,}|~{3,})\s*(\S*)/.exec(l))) { para(); let j = i + 1; const end = RegExp(`^ {0,3}\\${m[1][0]}{${m[1].length},}\\s*$`); while (j < L.length && !end.test(L[j])) j++; out.push({ t: 'code', lang: m[2], v: L.slice(i + 1, j).join('\n') }); i = j + 1; continue; }
    if (/^\s*<!--/.test(l)) { para(); let j = i; while (j < L.length && !L[j].includes('-->')) j++; out.push({ t: 'note', v: L.slice(i, j + 1).join('\n') }); i = j + 1; continue; }
    if (/^\s*<details( open)?>\s*$/i.test(l)) { para(); let j = i + 1, d = 1; while (j < L.length && (d += /^\s*<details( open)?>/i.test(L[j]) - /^\s*<\/details>/i.test(L[j]))) j++; const inner = L.slice(i + 1, j), s = /^\s*<summary>(.*)<\/summary>\s*$/i.exec(inner[0] || ''); out.push({ t: 'details', md: s ? s[1] : 'More', open: /open/i.test(l), blocks: blocks(s ? inner.slice(1) : inner) }); i = j + 1; continue; }
    if ((m = /^(#{1,6})(?:\s+(.*?))?(?:\s+#+)?\s*$/.exec(l))) { para(); out.push({ t: 'h', n: m[1].length, md: m[2] || '' }); i++; continue; }
    if (/^ {0,3}([-*_])(\s*\1){2,}\s*$/.test(l)) { para(); out.push({ t: 'hr' }); i++; continue; }
    if (/^ {0,3}>/.test(l)) { para(); let j = i; const q = []; while (j < L.length && /^ {0,3}>/.test(L[j])) q.push(L[j++].replace(/^ {0,3}> ?/, '')); out.push({ t: 'quote', blocks: blocks(q) }); i = j; continue; }
    if (l.includes('|') && L[i + 1] != null && RULE.test(L[i + 1]) && L[i + 1].includes('-') && split(l).length === split(L[i + 1]).length) { para(); const head = split(l), rows = []; let j = i + 2; while (j < L.length && L[j].trim() && L[j].includes('|')) { const r = split(L[j++]); rows.push(head.map((_, k) => r[k] ?? '')); } out.push({ t: 'table', head, rows }); i = j; continue; }
    if ((m = ITEM.exec(l)) && !(p && (/\d/.test(m[2]) && parseInt(m[2]) !== 1 || !m[3]))) {
      para(); const base = m[1].length, num = /\d/.test(m[2]), list = { t: num ? 'ol' : 'ul', start: num ? parseInt(m[2]) : 1, items: [] }; let j = i;
      while (j < L.length) {
        const x = ITEM.exec(L[j]); if (!x || x[1].length !== base || /\d/.test(x[2]) !== num) break;
        const body = [x[3] || '']; j++; const pad = base + x[2].length + 1;
        while (j < L.length) { if (!L[j].trim()) { if (L[j + 1] != null && /\S/.test(L[j + 1]) && /^\s*/.exec(L[j + 1])[0].length >= Math.min(pad, base + 2)) { body.push(''); j++; continue; } break; } const ind = /^\s*/.exec(L[j])[0].length; if (ind <= base) break; body.push(L[j].slice(Math.min(ind, pad))); j++; }
        const tick = /^\[([ xX])\]\s+/.exec(body[0]); if (tick) body[0] = body[0].slice(tick[0].length);
        list.items.push({ blocks: blocks(body), tick: tick ? tick[1] !== ' ' : undefined });
        let k = j; while (k < L.length && !L[k].trim()) k++; const y = k > j && ITEM.exec(L[k] || ''); if (y && y[1].length === base && /\d/.test(y[2]) === num) j = k;
      }
      out.push(list); i = j; continue;
    }
    (p ||= []).push(l.replace(/^\s+/, '').replace(/\\$/, '')); i++;
  }
  para(); return out;
}
const guard = s => s.split('\n').map(l => l.replace(/^(\s*)([-+>]|#{1,6})(?=\s)/, '$1\\$2').replace(/^(\s*\d+)([.)])(?=\s)/, '$1\\$2').replace(/^(\s*)(-{3,}|\|)/, '$1\\$2')).join('\n');
export function blocksMd(bs) {
  const one = b => { switch (b.t) {
    case 'p': return b.md == null ? guard(toMd(b.runs)) : b.md;
    case 'h': return `${'#'.repeat(b.n)} ${b.md ?? toMd(b.runs).replace(/\n/g, ' ')}`;
    case 'code': return `${'```'}${b.lang || ''}\n${b.v}\n${'```'}`;
    case 'quote': return blocksMd(b.blocks).split('\n').map(l => l ? '> ' + l : '>').join('\n');
    case 'ul': case 'ol': return b.items.map((it, i) => { const m = b.t === 'ol' ? `${(b.start || 1) + i}. ` : '- ', pad = ' '.repeat(m.length); return m + (it.tick === undefined ? '' : it.tick ? '[x] ' : '[ ] ') + (it.blocks.length ? it.blocks.map(one).join('\n') : '').split('\n').map((l, j) => j && l ? pad + l : l).join('\n'); }).join('\n');
    case 'table': { const c = x => (typeof x === 'string' ? x : toMd(x)).replace(/\|/g, '\\|').replace(/\n/g, '<br>'); return [b.head, null, ...b.rows].map(r => `| ${(r ? r.map(c) : b.head.map(() => '---')).join(' | ')} |`).join('\n'); }
    case 'details': return `<details>\n<summary>${b.md}</summary>\n\n${blocksMd(b.blocks)}\n\n</details>`;
    case 'hr': return '---'; default: return b.v; } };
  return bs.map(one).join('\n\n');
}
export function blocksHtml(bs, tight = false) {
  return bs.map(b => { switch (b.t) {
    case 'p': return tight ? inlineHtml(b.md) : `<p>${inlineHtml(b.md)}</p>`;
    case 'h': return `<h${b.n}>${inlineHtml(b.md)}</h${b.n}>`;
    case 'code': return `<pre data-lang="${esc(b.lang)}"><code>${esc(b.v)}</code></pre>`;
    case 'quote': return `<blockquote>${blocksHtml(b.blocks)}</blockquote>`;
    case 'ul': case 'ol': return `<${b.t}${b.start > 1 ? ` start="${b.start}"` : ''}>${b.items.map(i => `<li${i.tick === undefined ? '' : ` data-tick="${i.tick ? 1 : 0}"`}>${i.tick === undefined ? '' : i.tick ? '☑ ' : '☐ '}${blocksHtml(i.blocks, true)}</li>`).join('')}</${b.t}>`;
    case 'table': return `<table><thead><tr>${b.head.map(c => `<th>${inlineHtml(c)}</th>`).join('')}</tr></thead><tbody>${b.rows.map(r => `<tr>${r.map(c => `<td>${inlineHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    case 'details': return `<details${b.open ? ' open' : ''}><summary>${inlineHtml(b.md)}</summary>${blocksHtml(b.blocks)}</details>`;
    case 'hr': return '<hr>'; default: return ''; } }).join('');
}
