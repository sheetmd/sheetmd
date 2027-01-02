/* Small controls drawn over cells and lines: filter arrows on the column names, and marks where there are comments.
   They're placed again on every frame, so they stay with their cell through scrolling and zooming. Nothing is put in the file. */

/* items(): [{ key, sig, at(): rect or null, make(): element, side: 'in' | 'corner' | 'fill' }] */
export function overlay(items) {
  const layer = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'over' })), had = new Map();
  const frame = () => {
    const seen = new Set();
    for (const x of items()) {
      let e = had.get(x.key);
      if (!e || e.sig !== x.sig) { e?.el.remove(); e = { sig: x.sig, el: x.make() }; layer.append(e.el); had.set(x.key, e); }
      seen.add(x.key); const r = x.at(); e.el.hidden = !r; if (!r) continue;
      if (x.side === 'fill') { Object.assign(e.el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.right - r.left}px`, height: `${r.bottom - r.top}px` }); continue; }
      const w = e.el.offsetWidth, h = e.el.offsetHeight;
      e.el.style.left = `${Math.round(r.right - w - (x.side === 'corner' ? 0 : 2))}px`;
      e.el.style.top = `${Math.round(x.side === 'corner' ? r.top : r.top + Math.max(1, ((r.bottom - r.top) - h) / 2))}px`;
    }
    for (const [k, e] of had) if (!seen.has(k)) { e.el.remove(); had.delete(k); }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
