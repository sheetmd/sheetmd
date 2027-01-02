/* A finished review at the private link, as words: what was accepted, what wasn't, and what the person asked.
   The page copies it for a chat, and "sheetmd review" prints it for an AI agent. */
const HOW = { accepted: 'accepted', rejected: 'rejected', waiting: 'not decided yet', changed: 'changed to something else' };
const q = v => JSON.stringify(String(v ?? ''));

export function tally(decisions) { const n = { accepted: 0, rejected: 0, waiting: 0, changed: 0 }; for (const d of decisions) n[d.outcome]++; return n; }
export const counts = decisions => Object.entries(tally(decisions)).filter(([, n]) => n).map(([k, n]) => `${n} ${HOW[k]}`).join(', ') || 'nothing to decide';

/* f: { at, by, message, decisions: [{ sheet, id, col, was, to, k, by, outcome }], comments: [] } */
export function said(book, f) {
  const out = [`Review of ${book} finished by ${f.by}, ${f.at}`, counts(f.decisions)];
  if (f.message) out.push('', `Message: ${f.message}`);
  if (f.decisions.length) out.push('', ...f.decisions.map(d => `- ${d.sheet} · ${d.id} · ${d.k === 'new' ? 'new row' : d.col}: ${HOW[d.outcome]}${d.k === 'new' ? '' : ` (${q(d.was)} → ${q(d.to)})`}${d.by ? `, suggested by ${d.by}` : ''}`));
  if (f.comments.length) out.push('', 'Comments, which decide nothing:', ...f.comments.map(c => `- ${[c.sheet, c.row, c.col, !c.row && c.cell, !c.row && !c.cell && c.line && `“${c.line}”`].filter(Boolean).join(' · ')}${c.anchor?.quote ? ` on “${c.anchor.quote}”` : ''}: ${c.text}`));
  return out.join('\n');
}
