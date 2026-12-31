/* The real files, when the editor is opened from this computer with "sheetmd open" (see cli/open.mjs).

   They're held in memory while the page is open and saved straight back to their folder. Nothing is kept in the
   browser. When another program changes one, such as an AI tool or Excel, the page is told and reads it again. */
import { Files } from './vfs.mjs';

export const LOCAL = !!document.querySelector('meta[name="sheetmd-local"]');
/* What may be remembered between visits. It's about the editor, never about a workbook. The server checks this too. */
const PREFS = /^(theme|view|raw|auto|tuck|notips|people|me|--side|--part|hid:(tip:\w+|note))$/;

export class LocalFiles extends Files {
  static async open() { const v = new LocalFiles(); v.local = true; v.v = new Map(); v.chain = Promise.resolve(); v.excel = false; v.cut = false; v.prefs = {}; const s = await v.#get('state').then(r => r.json()); v.book = s.book; v.show = s.show; v.excel = s.excel;
    await Promise.all(s.files.map(f => v.#pull(f.path))); for (const [k, x] of Object.entries(s.prefs)) v.meta.set(k, x);
    if (s.named || !v.meta.has('people')) { v.meta.set('people', [{ id: 'local', name: s.me, role: '', colour: '#0F766E' }]); v.meta.set('me', 'local'); } v.meta.set('machine', { id: 'local', name: s.machine }); return v; }
  async #get(what) { const r = await fetch(what, { cache: 'no-store' }); if (!r.ok) throw Error((await r.json().catch(() => ({}))).error || 'The file couldn’t be read.'); return r; }
  async #pull(p) { const r = await this.#get(`file?p=${encodeURIComponent(p)}`), b = new Uint8Array(await r.arrayBuffer()); this.f.set(p, b); this.t.set(p, ++this.n); this.v.set(p, r.headers.get('X-Version')); for (let d = p; (d = d.replace(/[^/]+\/?$/, ''));) this.dirs.add(d); }
  /* One thing at a time, so an update can't cross with a save. */
  #next(job) { const p = this.chain.then(job); this.chain = p.catch(() => {}); return p; }

  /* ---------- Saving ---------- */
  /* Everything at once: all of it is saved, or none of it. list: [[path, bytes or null]] */
  batch(list) {
    list = list.filter(([p, b]) => b || this.f.has(p)); if (!list.length) return Promise.resolve();
    return this.#next(async () => {
      this.busy++; this.failed = null; this.onstate?.(); try {
        const top = new TextEncoder().encode(JSON.stringify(list.map(([path, b]) => ({ path, was: this.v.get(path) ?? null, ...(b ? { size: b.length } : { gone: true }) }))) + '\n'); let r; try { r = await fetch('save', { method: 'POST', body: new Blob([top, ...list.filter(x => x[1]).map(x => x[1])]) }); } catch { this.#lost(true); throw Error('Not saved. The link has closed. Your changes are still on this page.'); }
        const j = await r.json(); if (!r.ok) { if (j.changed) setTimeout(() => this.#next(() => this.#take(j.changed))); throw Error(j.error || 'Not saved.'); }
        for (const [p, b] of list) if (b) { this.f.set(p, b); this.t.set(p, ++this.n); this.v.set(p, j.versions[p]); } else { this.f.delete(p); this.t.delete(p); this.v.delete(p); }
      } finally { this.busy--; this.onstate?.(); }
    });
  }
  async write(p, b) { await this.batch([[p, b]]); }
  async remove(p) { await this.batch([[p, null]]); }
  async mkdir(d) { this.dirs.add(d); }
  async rmdir(d) { this.dirs.delete(d); }
  set(k, v) { this.meta.set(k, v); return this.#pref(k, v); }
  drop(k) { this.meta.delete(k); return this.#pref(k, null); }
  #pref(k, v) { if (PREFS.test(k)) { this.prefs[k] = v; clearTimeout(this.later); this.later = setTimeout(() => { const p = this.prefs; this.prefs = {}; fetch('prefs', { method: 'POST', body: JSON.stringify(p) }).catch(() => {}); }, 400); } return Promise.resolve(); }

  /* ---------- Changes made by other programs ---------- */
  /* onmoved(paths): these are different now. onlink(): Excel has it open or not, or the link has closed or come back. */
  watch({ onmoved, onlink }) {
    this.onmoved = onmoved; this.onlink = onlink; const s = new EventSource('events');
    s.onopen = () => this.#lost(false); /* The browser tries again every second. Only the first failure starts the clock, or it would never run out. */
    s.onerror = () => { this.quiet ||= setTimeout(() => this.#lost(true), 2500); };
    s.onmessage = e => { const m = JSON.parse(e.data); if (m.excel !== this.excel) { this.excel = m.excel; onlink(); } this.#next(() => { const now = new Map(m.files.map(f => [f.path, f.v])), diff = [...now].filter(([p, v]) => v && this.v.get(p) !== v).map(([p]) => p), gone = [...this.v.keys()].filter(p => !now.has(p)); this.book = m.book; return this.#take([...diff, ...gone]); }); };
  }
  #lost(on) { clearTimeout(this.quiet); this.quiet = null; if (this.cut === on) return; this.cut = on; this.onlink?.(); }
  async #take(paths) { const out = []; for (const p of paths) { const had = this.v.get(p); try { await this.#pull(p); } catch { this.f.delete(p); this.t.delete(p); this.v.delete(p); } if (this.v.get(p) !== had) out.push(p); } if (out.length) this.onmoved?.(out); }
}
