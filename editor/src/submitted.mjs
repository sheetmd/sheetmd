/* What was handed in for review, before anything was decided. It's what "Submitted" shows part way through or afterwards.
   Kept inside the workbook. Only looking at a workbook never changes it, so this goes in when the workbook is next saved,
   or when the review is finished. A new batch starts once the last is all decided. */

const key = s => s.k === 'new' ? `new\n${s.id}` : `${s.id}\n${s.col}`;

/* host: path() or null, read() -> text or null, write(text) */
export function submitted(host) {
  let now = { path: null, sheets: {}, finished: null };
  const load = () => {
    const path = host.path(); if (path === now.path) return now.sheets;
    let d = null; try { d = JSON.parse((path && host.read()) || 'null'); } catch { /* a damaged record is started again */ }
    now = { path, sheets: d?.sheets || {}, finished: d?.finished || null }; return now.sheets;
  };
  const text = () => `${JSON.stringify({ sheets: now.sheets, ...now.finished ? { finished: now.finished } : {} }, null, 2)}\n`;
  return {
    /* waiting: [{ sheet, s }] as the review bar has them. */
    note(waiting) {
      if (!host.path()) return; let sheets = load(); const known = new Set(Object.entries(sheets).flatMap(([n, l]) => l.map(e => `${n}\n${key(e)}`)));
      const add = waiting.filter(({ sheet, s }) => !known.has(`${sheet}\n${key(s)}`)); if (!add.length) return;
      if (known.size && add.length === waiting.length) sheets = now.sheets = {};
      for (const { sheet, s } of add) (sheets[sheet] ||= []).push({ key: key(s), k: s.k, id: s.id, col: s.col || '', was: s.k === 'new' ? '' : String(s.was ?? ''), to: s.k === 'new' ? '' : String(s.to ?? ''), row: s.row && s.k === 'new' ? s.row : undefined, by: s.by, at: s.at });
    },
    entries: sheet => load()[sheet] || [],
    sheets: () => Object.keys(load()),
    /* As it would be written, or null if nothing was ever handed in. */
    get text() { load(); return Object.keys(now.sheets).length || now.finished ? text() : null; },
    /* What the person decided, kept where whoever suggested the changes can read it. */
    async finish(result) { load(); now.finished = result; if (now.path) await host.write(text()); },
    get count() { return Object.values(load()).reduce((n, l) => n + l.length, 0); }
  };
}
