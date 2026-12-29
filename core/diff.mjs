/* Comparing two versions: word by word, line by line, and as doubled rows for a sheet. Pure functions. */
import { plain } from './rich.mjs';
const lcs = (A, B, eq = (x, y) => x === y) => {
  let a = 0, z = 0; while (a < A.length && a < B.length && eq(A[a], B[a])) a++; while (z < A.length - a && z < B.length - a && eq(A[A.length - 1 - z], B[B.length - 1 - z])) z++;
  const X = A.slice(a, A.length - z), Y = B.slice(a, B.length - z), n = X.length, m = Y.length, out = []; for (let i = 0; i < a; i++) out.push(['same', A[i], B[i]]);
  if (n * m > 4e6) { X.forEach(x => out.push(['del', x])); Y.forEach(y => out.push(['ins', undefined, y])); }
  else { const d = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1)); for (let i = n; i--;) for (let j = m; j--;) d[i][j] = eq(X[i], Y[j]) ? d[i + 1][j + 1] + 1 : Math.max(d[i + 1][j], d[i][j + 1]);
    for (let i = 0, j = 0; i < n || j < m;) if (i < n && j < m && eq(X[i], Y[j])) out.push(['same', X[i++], Y[j++]]); else if (j >= m || (i < n && d[i + 1][j] >= d[i][j + 1])) out.push(['del', X[i++]]); else out.push(['ins', undefined, Y[j++]]); }
  for (let i = 0; i < z; i++) out.push(['same', A[A.length - z + i], B[B.length - z + i]]); return out;
};
/* [['same','a '],['del','old'],['ins','new']] */
export function words(a, b) { const o = []; for (const [k, x, y] of lcs(String(a ?? '').split(/(\s+|[.,;:()])/).filter(Boolean), String(b ?? '').split(/(\s+|[.,;:()])/).filter(Boolean))) { const v = k === 'ins' ? y : x; if (o.at(-1)?.[0] === k) o.at(-1)[1] += v; else o.push([k, v]); } return o; }
/* Lines side by side. A changed line sits opposite the line it replaced when they're alike enough. */
export function sideBySide(a, b) {
  const out = []; let del = [], ins = [];
  const alike = (x, y) => { const w = words(x, y), s = w.filter(p => p[0] === 'same').reduce((n, p) => n + p[1].trim().length, 0); return s * 2 / Math.max(1, x.length + y.length); };
  const flush = () => { let j = 0; for (const x of del) { let k = -1; for (let q = j; q < Math.min(ins.length, j + 8); q++) if (alike(x.v, ins[q].v) > .35) { k = q; break; } if (k < 0) { out.push({ k: 'del', a: x }); continue; } while (j < k) out.push({ k: 'ins', b: ins[j++] }); out.push({ k: 'chg', a: x, b: ins[j++] }); } while (j < ins.length) out.push({ k: 'ins', b: ins[j++] }); del = []; ins = []; };
  let i = 0, j = 0; for (const [k, x, y] of lcs(a.split('\n'), b.split('\n'))) { if (k === 'del') del.push({ n: ++i, v: x }); else if (k === 'ins') ins.push({ n: ++j, v: y }); else { flush(); out.push({ k: 'same', a: { n: ++i, v: x }, b: { n: ++j, v: y } }); } } flush(); return out;
}
/* The sheet's own rows, with each changed row shown twice: A as it was, B as it is now. */
export function doubled(before, after, key, cols, who = () => null) {
  const A = new Map(before.map(r => [r[key], r])), B = new Map(after.map(r => [r[key], r])), out = [], gone = before.filter(r => !B.has(r[key]));
  const put = r => out.push({ kind: 'gone', id: r[key], a: r, cols, who: who(r[key]) });
  const lead = new Map(); for (const g of gone) { let p = null; for (let i = before.indexOf(g) - 1; i >= 0; i--) if (B.has(before[i][key])) { p = before[i][key]; break; } lead.set(p, [...(lead.get(p) || []), g]); }
  (lead.get(null) || []).forEach(put);
  for (const r of after) { const a = A.get(r[key]), ch = a ? cols.filter(c => (a[c] ?? '') !== (r[c] ?? '')) : cols; out.push(!a ? { kind: 'new', id: r[key], b: r, cols: ch, who: who(r[key]) } : ch.length ? { kind: 'changed', id: r[key], a, b: r, cols: ch, who: who(r[key]) } : { kind: 'same', id: r[key], b: r, cols: [] }); (lead.get(r[key]) || []).forEach(put); }
  return out;
}
export const cellWords = (a, b) => plain(a ?? '') === plain(b ?? '') ? [['same', plain(b ?? '')]] : words(plain(a ?? ''), plain(b ?? ''));
