/* Turns the Markdown in docs/ and spec/ into pages in site/docs/ (zero dependencies).
     node scripts/docs.mjs           builds them
     node scripts/docs.mjs --check   says what's out of date or broken, and changes nothing
   The order of the pages is in docs/nav.json. Files in docs/ start with a title and a description. */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), REPO = 'https://github.com/sheetmd/sheetmd', LIVE = 'https://sheetmd.org/', SPEC_NAMES = { SPEC: 'Overview', MANIFESTO: 'Seven rules', FORMAT: 'Format', TEMPLATE: 'Templates', PROTOCOL: 'Comparing changes', STORAGE: 'Storage and history', GIT: 'Git', LOCKING: 'Passwords' };
const text = p => readFileSync(join(ROOT, p), 'utf8').replace(/^\ufeff/, '').replace(/\r\n/g, '\n');
export const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const bare = s => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
/* The same anchors GitHub makes, so links work in both places. */
export const slug = s => s.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');

/* ---------- Markdown ----------
   Only what these pages use: headings, paragraphs, lists, tables, code, quotes, notes and pictures. */
export function render(md, { link = h => ({ href: h }), picture = () => null } = {}) {
  const heads = [], used = new Map(), faults = [];
  const id = t => { const s = slug(t), n = used.get(s) || 0; used.set(s, n + 1); return n ? `${s}-${n}` : s; };
  const inline = s => {
    const keep = [], hold = h => `\u0000${keep.push(h) - 1}\u0000`;
    s = s.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (m, t, c) => hold(`<code>${esc(c.trim())}</code>`)).replace(/\\([\\`*_{}[\]()#+.!|~<>-])/g, (m, c) => hold(esc(c)));
    s = esc(s).replace(/&lt;br ?\/?&gt;/g, '<br>');
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, src) => hold(picture(src, alt) ?? (faults.push(`picture ${src} can’t be found`), '')));
    s = s.replace(/\[((?:[^\[\]]|\[[^\]]*\])+)\]\(([^)\s]+)\)/g, (m, t, h) => { const l = link(h.replace(/&amp;/g, '&')); if (l.fault) faults.push(l.fault); return `${hold(`<a href="${esc(l.href)}"${l.out ? ' target="_blank" rel="noopener"' : ''}>`)}${t}${hold(`${l.out ? '<span class="vh"> (opens in a new tab)</span>' : ''}</a>`)}`; });
    s = s.replace(/\*\*([^\s*](?:[\s\S]*?[^\s*])?)\*\*/g, '<strong>$1</strong>').replace(/(?<![\w*])\*([^\s*](?:[^*]*[^\s*])?)\*(?![\w*])/g, '<em>$1</em>').replace(/~~([^~]+)~~/g, '<s>$1</s>');
    while (/\u0000\d+\u0000/.test(s)) s = s.replace(/\u0000(\d+)\u0000/g, (m, n) => keep[n]); return s;
  };
  const cells = l => { const o = []; let c = ''; for (let i = 0, t = l.trim().replace(/^\|/, '').replace(/\|$/, ''), code = false; i < t.length; i++) { if (t[i] === '`') code = !code; if (t[i] === '\\' && t[i + 1] === '|') { c += code ? '|' : '\\|'; i++; } else if (t[i] === '|') { o.push(c.trim()); c = ''; } else c += t[i]; if (i === t.length - 1) o.push(c.trim()); } return o; };
  const blocks = L => {
    const out = []; let i = 0;
    while (i < L.length) {
      const l = L[i]; let m;
      if (!l.trim()) { i++; continue; }
      if ((m = /^(`{3,}|~{3,})\s*(\S*)/.exec(l))) { const code = []; for (i++; i < L.length && !L[i].startsWith(m[1]); i++) code.push(L[i]); i++; const shell = /^(bash|sh|powershell)$/.test(m[2]); out.push(`<div class="code${m[2] === 'text' ? ' said' : ''}"><pre tabindex="0"><code>${esc(code.join('\n'))}</code></pre>${shell || /^(js|json)$/.test(m[2]) ? '<button type="button" class="copy">Copy</button>' : ''}</div>`); continue; }
      if ((m = /^(#{1,6})\s+(.*?)\s*#*$/.exec(l))) { const h = inline(m[2]), a = id(bare(h)); heads.push({ level: m[1].length, html: h, text: bare(h), id: a, at: out.length }); out.push(`<h${m[1].length} id="${a}">${h}${m[1].length > 1 ? `<a class="here" href="#${a}" aria-label="Link to “${esc(bare(h))}”">#</a>` : ''}</h${m[1].length}>`); i++; continue; }
      if (/^(-{3,}|\*{3,})\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
      if (l.startsWith('<!--')) { while (i < L.length && !L[i].includes('-->')) i++; i++; continue; }
      if (l.startsWith('>')) { const q = []; for (; i < L.length && L[i].startsWith('>'); i++) q.push(L[i].replace(/^> ?/, '')); const k = /^\[!(\w+)\]\s*$/.exec(q[0]); out.push(k ? `<aside class="note ${k[1] === 'WARNING' ? 'warn' : ''}"><b>${k[1] === 'WARNING' ? 'Take care' : 'Note'}</b><div>${blocks(q.slice(1))}</div></aside>` : `<blockquote>${blocks(q)}</blockquote>`); continue; }
      if (l.trim().startsWith('|') && /^\s*\|?\s*:?-+/.test(L[i + 1] || '')) {
        const h = cells(l), rows = []; for (i += 2; i < L.length && L[i].trim().startsWith('|'); i++) { const c = cells(L[i]); if (c.length !== h.length) faults.push(`a table row has ${c.length} cells, not ${h.length}: ${L[i].slice(0, 60)}`); rows.push(c); }
        out.push(`<div class="table"><table><thead><tr>${h.map(c => `<th scope="col">${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`); continue;
      }
      if ((m = /^(\s*)([-*+]|(\d+)[.)])\s+/.exec(l))) {
        const deep = m[1].length, num = !!m[3], items = []; let loose = false;
        for (; i < L.length;) { const x = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(L[i]); if (!x || x[1].length !== deep || /\d/.test(x[2]) !== num) break; const w = x[1].length + x[2].length + 1, b = [x[3]]; for (i++; i < L.length; i++) { if (!L[i].trim()) { const n = L[i + 1] || ''; if (/^\s*/.exec(n)[0].length > deep && n.trim()) { b.push(''); loose = true; continue; } if (/^(\s*)([-*+]|\d+[.)])\s+/.exec(n)?.[1].length === deep) { i++; } break; } if (/^\s*/.exec(L[i])[0].length <= deep && /^\s*([-*+]|\d+[.)])\s+/.test(L[i])) break; if (/^\s*/.exec(L[i])[0].length <= deep && /^(#|```|>|\|)/.test(L[i])) break; b.push(L[i].replace(RegExp(`^\\s{0,${w}}`), '')); } items.push(b); }
        out.push(`<${num ? 'ol' : 'ul'}>${items.map(b => { const h = blocks(b); return `<li>${loose ? h : h.replace(/^<p>([\s\S]*?)<\/p>/, '$1')}</li>`; }).join('')}</${num ? 'ol' : 'ul'}>`); continue;
      }
      const p = []; for (; i < L.length && L[i].trim() && !(p.length && /^(#{1,6}\s|`{3}|>|\s*\||\s*[-*+]\s|\s*\d+[.)]\s)/.test(L[i])); i++) p.push(L[i].replace(/ {2,}$/, '<br>')); const h = inline(p.join('\n')); out.push(/^<(svg|figure)/.test(h) ? h : `<p>${h}</p>`);
    }
    return out.join('\n');
  };
  const html = blocks(md.split('\n')); return { html, heads, faults };
}

/* ---------- The pages ---------- */
function load() {
  const pages = []; for (const g of JSON.parse(text('docs/nav.json'))) for (const f of g.pages) {
    const src = posix.normalize(`docs/${f}`), raw = text(src), m = /^---\n([\s\S]*?)\n---\n/.exec(raw), head = Object.fromEntries((m && src.startsWith('docs/') ? m[1] : '').split('\n').map(l => /^(\w+):\s*(.*)$/.exec(l)).filter(Boolean).map(x => [x[1], x[2]])), spec = src.startsWith('spec/'), name = posix.basename(src, '.md');
    let body = m && !spec ? raw.slice(m[0].length) : raw; const h1 = /^# (.+)\n/m.exec(body); if (spec) body = body.replace(h1[0], '');
    pages.push({ src, group: g.group, spec, body, title: head.title || h1[1], nav: spec ? SPEC_NAMES[name] : head.nav || head.title, about: head.description || `${h1[1]}. Part of the open SheetMD specification.`, url: src === 'docs/index.md' ? '' : spec ? name === 'SPEC' ? 'spec/' : `spec/${name.toLowerCase()}/` : `${name}/` });
  }
  return pages;
}
const mini = s => s.replace(/<style>[\s\S]*?<\/style>/, '').replace(/\n/g, '');

export function build() {
  const pages = load(), bySrc = new Map(pages.map(p => [p.src, p])), files = new Map(), faults = [], index = [], aims = [];
  for (const p of pages) {
    const up = '../'.repeat(p.url.split('/').length - 1), site = `${up}../`;
    const link = h => {
      if (h.startsWith(LIVE)) return { href: site + h.slice(LIVE.length), out: true }; if (/^(https?:|mailto:)/.test(h)) return { href: h, out: true };
      const [path, hash = ''] = h.split('#'), to = path ? posix.normalize(posix.join(posix.dirname(p.src), path)) : p.src, page = bySrc.get(to);
      if (page) { if (hash) aims.push({ from: p.src, page, hash }); return { href: (page === p ? '' : up + page.url || './') + (hash ? `#${hash}` : '') || './' }; }
      return existsSync(join(ROOT, to)) ? { href: `${REPO}/blob/main/${to}`, out: true } : { href: '#', fault: `link to ${h}, which isn’t there` };
    };
    const picture = (src, alt) => { const f = posix.join(posix.dirname(p.src), src); return src.endsWith('.svg') && existsSync(join(ROOT, f)) ? `<figure>${mini(text(f)).replace('role="img"', `role="img" aria-label="${esc(alt.replace(/&amp;/g, '&').replace(/&quot;/g, '"'))}"`)}</figure>` : null; };
    const r = render(p.body, { link, picture }); p.heads = r.heads; faults.push(...r.faults.map(f => `${p.src}: ${f}`)); p.html = r.html; p.up = up; p.site = site;
    /* What search looks through: one entry for each heading, with the words under it. */
    const parts = r.html.split(/(?=<h[23] id=")/); for (const x of parts) { const h = /^<h[23] id="([^"]+)">([\s\S]*?)<\/h[23]>/.exec(x), words = bare(x.replace(/<h[23][\s\S]*?<\/h[23]>/, '').replace(/<svg[\s\S]*?<\/svg>|<button[\s\S]*?<\/button>|<span class="vh">[\s\S]*?<\/span>/g, '').replace(/<\/(p|li|td|th|tr|pre)>/g, ' ')).replace(/\s+/g, ' ').trim(); if (h || words) index.push([p.url + (h ? `#${h[1]}` : ''), p.title, h ? bare(h[2].replace(/<a class="here"[\s\S]*?<\/a>/, '')) : '', words, p.group]); }
  }
  for (const a of aims) if (!a.page.heads.some(h => h.id === a.hash)) faults.push(`${a.from}: link to #${a.hash}, but ${a.page.src} has no such heading`);
  const shell = text('scripts/docs-template.html');
  pages.forEach((p, n) => {
    const at = q => p.up + q.url || './', groups = [...new Set(pages.map(q => q.group))], toc = p.heads.filter(h => h.level === 2), near = (q, w) => q ? `<a class="${w}" href="${at(q)}"><small>${w === 'prev' ? 'Back' : 'Next'}</small>${esc(q.nav)}</a>` : '<span></span>';
    const side = groups.map(g => `<p>${esc(g)}</p><ul>${pages.filter(q => q.group === g).map(q => `<li><a href="${at(q)}"${q === p ? ' aria-current="page"' : ''}>${esc(q.nav)}</a></li>`).join('')}</ul>`).join('');
    const fill = { title: esc(p.url ? `${p.title} · SheetMD docs` : p.title), about: esc(p.about), head: esc(p.title), group: esc(p.group), up: p.up || './', site: p.site, side, lead: p.spec ? '' : `<p class="lead">${esc(p.about)}</p>`, body: p.html, url: `${LIVE}docs/${p.url}`, toc: toc.length > 1 ? `<p>On this page</p><ul>${toc.map(h => `<li><a href="#${h.id}">${h.html.replace(/<\/?a[^>]*>/g, '')}</a></li>`).join('')}</ul>` : '', edit: `${REPO}/edit/main/${p.src}`, near: near(pages[n - 1], 'prev') + near(pages[n + 1], 'next') };
    files.set(`${p.url}index.html`, shell.replace(/\{\{(\w+)\}\}/g, (m, k) => { if (!(k in fill)) throw Error(`The template asks for “${k}”.`); return fill[k]; }));
  });
  /* One entry to a line, so Git can join two people's edits. */
  files.set('search.json', `[\n${index.map(x => JSON.stringify(x)).join(',\n')}\n]\n`); for (const f of ['docs.css', 'docs.js']) files.set(f, text(`scripts/${f}`)); return { files, faults, pages };
}

const OUT = join(ROOT, 'site', 'docs'), have = d => existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? have(join(d, e.name)) : [relative(OUT, join(d, e.name)).replace(/\\/g, '/')]) : [];
export function stale() { const { files } = build(), old = have(OUT); return [...[...files].filter(([f, t]) => !old.includes(f) || text(`site/docs/${f}`) !== t).map(([f]) => f), ...old.filter(f => !files.has(f))]; }

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { files, faults, pages } = build(); for (const f of faults) console.log(`! ${f}`);
  if (process.argv.includes('--check')) { const s = stale(); if (s.length) console.log(`Out of date: ${s.join(', ')}\nRun: npm run docs`); process.exitCode = faults.length || s.length ? 1 : 0; if (!process.exitCode) console.log(`${pages.length} pages are up to date.`); }
  else if (faults.length) process.exitCode = 1;
  else { for (const [f, t] of files) { mkdirSync(dirname(join(OUT, f)), { recursive: true }); writeFileSync(join(OUT, f), t); } for (const f of have(OUT)) if (!files.has(f)) { rmSync(join(OUT, f)); console.log(`Removed ${f}, which has no page any more.`); } console.log(`${pages.length} pages in site/docs/`); }
}
