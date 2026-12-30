/* Row and column limits of an .xlsx, and what happens to a block of cells when rows or columns come and go. */
export const MAXR = 1048575, MAXC = 16383;
/* Where a block of cells ends up after rows or columns are added or removed. null means it's gone. */
export function shift(g, moves) {
  let { r, r2, c, c2 } = g;
  for (const m of moves) { const row = m.axis === 'r'; let a = row ? r : c, b = row ? r2 : c2; const max = row ? MAXR : MAXC; if (a === 0 && b === max) continue;
    if (m.kind === 'insert') { if (m.at <= a) { a += m.n; b += m.n; } else if (m.at <= b) b += m.n; } else { const end = m.at + m.n; if (m.at <= a && end > b) return null; a = a < m.at ? a : a >= end ? a - m.n : m.at; b = b < m.at ? b : b >= end ? b - m.n : m.at - 1; }
    if (row) { r = a; r2 = b; } else { c = a; c2 = b; } }
  return { r, r2, c, c2 };
}
/* The choices in a typed dropdown. The grid keeps them as a,b,c or as ["a","b","c"]. */
export function listItems(f) { f = String(f ?? '').trim(); if (f[0] === '[') try { const l = JSON.parse(f); if (Array.isArray(l)) return l.map(x => String(x).trim()).filter(Boolean); } catch { /* an ordinary list that starts with a bracket */ } return f.split(',').map(x => x.trim()).filter(Boolean); }
/* Which way round this person writes a date: 15/03/2027, 3/15/2027 or 2027-03-15. */
export const dateOrder = (() => { try { return new Intl.DateTimeFormat(globalThis.navigator?.language || undefined).formatToParts(new Date(2027, 2, 15)).filter(p => /day|month|year/.test(p.type)).map(p => p.type[0]).join(''); } catch { return 'dmy'; } })();
export const shortDate = { mdy: 'm/d/yyyy', ymd: 'yyyy-mm-dd' }[dateOrder] || 'd/mm/yyyy';
/* 15/03/2027 as 2027-03-15, or null if it isn't a date. */
export function isoDate(s) { const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\s*$/.exec(s); if (!m || dateOrder === 'ymd') return null; const [d, mo] = dateOrder === 'mdy' ? [m[2], m[1]] : [m[1], m[2]], y = m[3].length === 2 ? 2000 + +m[3] : +m[3], x = new Date(Date.UTC(y, mo - 1, d)); return x.getUTCMonth() === mo - 1 && x.getUTCDate() === +d ? x.toISOString().slice(0, 10) : null; }
