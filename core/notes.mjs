/* What people say about a workbook, and how they like to look at it. Kept inside it, beside the agreed text. Pure functions.

   comments.json   comments on a cell, a row, a line or a suggested change
   views.json      saved views and layouts
   review.json     what was handed in for review, and how the last review ended

   They never change what the workbook or its text says, so they aren't history, and nobody has to accept them. */
import { Zip } from './zip.mjs';
import { readKept, writeKept, isOwnPart } from './xlsx.mjs';

export const NOTES = ['comments.json', 'views.json', 'review.json'];
const only = kept => Object.fromEntries(NOTES.filter(n => kept[n] != null).map(n => [n, kept[n]]));
export const notesIn = async bytes => only(await readKept(Zip.read(bytes)));
/* The same workbook with these notes in it, and no others. The very same bytes come back if nothing is different. */
export async function withNotes(bytes, notes) {
  const z = Zip.read(bytes), kept = await readKept(z); if (NOTES.every(n => (kept[n] ?? null) === (notes[n] ?? null))) return bytes;
  for (const n of NOTES) if (notes[n] == null) delete kept[n]; else kept[n] = notes[n]; await writeKept(z, kept); return z.write();
}
/* Are the notes the only thing that differs between two copies of a workbook? */
export async function onlyNotes(a, b) {
  const look = async bytes => {
    const z = Zip.read(bytes), kept = await readKept(z), parts = []; for (const n of NOTES) delete kept[n];
    /* These list every part by name, so they change whenever a note is added. */
    for (const [n, f] of z.files) if (!/^(\[Content_Types\]\.xml|[^/]+\/_rels\/workbook\.xml\.rels|customXml\/(_rels\/|itemProps).*)$/.test(n) && !await isOwnPart(z, n)) parts.push([n, f.crc, f.size]);
    return JSON.stringify([parts.sort((x, y) => x[0] < y[0] ? -1 : 1), Object.entries(kept).sort((x, y) => x[0] < y[0] ? -1 : 1)]);
  }; try { return await look(a) === await look(b); } catch { return false; }
}

const read = t => { try { return JSON.parse(t) || {}; } catch { return {}; } };
/* Two lists that started as one. What either side added or changed is kept, and what either side took out stays out. Where both changed one, it's ours. */
function list(was = [], ours = [], theirs = [], id) {
  const map = l => new Map(l.map(x => [id(x), x])), O = map(was), A = map(ours), B = map(theirs), eq = (x, y) => JSON.stringify(x) === JSON.stringify(y), out = [];
  for (const k of new Set([...A.keys(), ...B.keys()])) { const o = O.get(k), a = A.get(k), b = B.get(k); if (!a || !b) { const x = a || b; if (!o || !eq(x, o)) out.push(x); } else out.push(eq(a, o) ? b : a); } return out;
}
/* For two branches of one workbook. Each is a store, or anything else that can read(name). */
export function joinNotes(was, ours, theirs) {
  const out = {}; for (const n of NOTES) {
    const [o, a, b] = [was, ours, theirs].map(s => s.read(n)); if (a === b || b == null || b === o) { if (a != null) out[n] = a; continue; } if (a == null || a === o) { out[n] = b; continue; } const [O, A, B] = [o, a, b].map(read);
    const x = n === 'comments.json' ? { comments: list(O.comments, A.comments, B.comments, c => c.id) } : n === 'views.json' ? { ...B, ...A, views: list(O.views, A.views, B.views, v => v.name), layouts: list(O.layouts, A.layouts, B.layouts, l => `${l.sheet}\n${l.name}`) } : (B.finished?.at || '') > (A.finished?.at || '') ? B : A;
    out[n] = `${JSON.stringify(x, null, 2)}\n`;
  } return out;
}
