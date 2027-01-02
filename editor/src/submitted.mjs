/* What was handed in for review, before anything was decided. It's what "Submitted" shows part way through or
   afterwards. Kept beside the workbook, such as Budget.review.json. A new batch starts once the last is all decided. */

const key = s => s.k === 'new' ? `new\n${s.id}` : `${s.id}\n${s.col}`;

/* host: path() or null, read(path), write(path, bytes) */
export function submitted(host) {
  let now = { path: null, sheets: {}, finished: null }, timer = 0;
  const bytes = () => new TextEncoder().encode(`${JSON.stringify({ sheets: now.sheets, ...now.finished ? { finished: now.finished } : {} }, null, 2)}\n`);
  const load = () => {
    const path = host.path(); if (path === now.path) return now.sheets;
    let sheets = {}, finished = null; try { const b = path && host.read(path), d = b && JSON.parse(new TextDecoder().decode(b)); sheets = d?.sheets || {}; finished = d?.finished || null; } catch { /* a damaged record is started again */ }
    now = { path, sheets, finished }; return sheets;
  };
  const save = () => { clearTimeout(timer); timer = setTimeout(() => { if (now.path) Promise.resolve(host.write(now.path, bytes())).catch(() => { /* a locked workbook keeps none, so it lasts while the page is open */ }); }, 400); };
  return {
    /* waiting: [{ sheet, s }] as the review bar has them. */
    note(waiting) {
      if (!host.path()) return; let sheets = load(); const known = new Set(Object.entries(sheets).flatMap(([n, l]) => l.map(e => `${n}\n${key(e)}`)));
      const add = waiting.filter(({ sheet, s }) => !known.has(`${sheet}\n${key(s)}`)); if (!add.length) return;
      if (known.size && add.length === waiting.length) sheets = now.sheets = {};
      for (const { sheet, s } of add) (sheets[sheet] ||= []).push({ key: key(s), k: s.k, id: s.id, col: s.col || '', was: s.k === 'new' ? '' : String(s.was ?? ''), to: s.k === 'new' ? '' : String(s.to ?? ''), row: s.row && s.k === 'new' ? s.row : undefined, by: s.by, at: s.at });
      save();
    },
    entries: sheet => load()[sheet] || [],
    sheets: () => Object.keys(load()),
    /* What the person decided, kept where whoever suggested the changes can read it. */
    async finish(result) { load(); now.finished = result; clearTimeout(timer); if (now.path) await host.write(now.path, bytes()); },
    get count() { return Object.values(load()).reduce((n, l) => n + l.length, 0); }
  };
}
