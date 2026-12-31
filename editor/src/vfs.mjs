/* The files, kept in this browser (IndexedDB). Everything is also held in memory, so reading is instant.
   It has the same calls as the engine's MemFs, plus folders. Nothing here talks to a server. */
const NAME = 'sheetmd-editor', ask = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export class Files {
  constructor() { this.f = new Map(); this.dirs = new Set(); this.t = new Map(); this.n = Date.now(); this.meta = new Map(); this.kept = true; this.busy = 0; this.onstate = null; }
  static async open() {
    const v = new Files(); try {
      const r = indexedDB.open(NAME, 1); r.onupgradeneeded = () => { r.result.createObjectStore('files'); r.result.createObjectStore('meta'); }; v.db = await ask(r);
      const tx = v.db.transaction(['files', 'meta']), [k, b, mk, mv] = await Promise.all([ask(tx.objectStore('files').getAllKeys()), ask(tx.objectStore('files').getAll()), ask(tx.objectStore('meta').getAllKeys()), ask(tx.objectStore('meta').getAll())]);
      k.forEach((p, i) => { if (p.endsWith('/')) v.dirs.add(p); else { v.f.set(p, b[i]); v.t.set(p, ++v.n); } }); mk.forEach((p, i) => v.meta.set(p, mv[i]));
    } catch { v.db = null; v.kept = false; } return v;
  }
  #put(store, key, value) {
    if (!this.db) return Promise.resolve(); this.busy++; this.onstate?.();
    return new Promise(ok => { let tx; const end = bad => { this.busy--; if (bad) this.failed = bad; this.onstate?.(); ok(); }; try { tx = this.db.transaction(store, 'readwrite'); if (value === undefined) tx.objectStore(store).delete(key); else tx.objectStore(store).put(value, key); tx.oncomplete = () => end(); tx.onerror = tx.onabort = () => end(tx.error?.message || 'This browser has no room left.'); } catch (x) { end(x.message); } });
  }
  async list() { return [...this.f.keys()]; }
  has(p) { return this.f.has(p); }
  async read(p) { return this.f.get(p) ?? null; }
  async stamp(p) { return this.f.has(p) ? String(this.t.get(p)) : null; }
  async write(p, b) { this.f.set(p, b); this.t.set(p, ++this.n); this.#put('files', p, b); for (let d = p; (d = d.replace(/[^/]+\/?$/, ''));) if (!this.dirs.has(d)) await this.mkdir(d); }
  async remove(p) { this.f.delete(p); this.t.delete(p); this.#put('files', p); }
  async mkdir(d) { this.dirs.add(d); this.#put('files', d, 1); }
  async rmdir(d) { for (const x of [...this.dirs]) if (x.startsWith(d)) { this.dirs.delete(x); this.#put('files', x); } }
  get(k, other = null) { return this.meta.has(k) ? this.meta.get(k) : other; }
  set(k, v) { this.meta.set(k, v); return this.#put('meta', k, v); }
  drop(k) { this.meta.delete(k); return this.#put('meta', k); }
  /* A name nobody has used yet: "Budget.md.xlsx" becomes "Budget 2.md.xlsx". */
  free(p, taken = x => this.f.has(x)) { if (!taken(p)) return p; const m = /^(.*?)((?:\.md|\.sheet)?\.[^./]+)?$/.exec(p); for (let i = 2; ; i++) { const q = `${m[1].replace(/ \d+$/, '')} ${i}${m[2] || ''}`; if (!taken(q)) return q; } }
}

/* Edits that haven't been saved yet, laid over the files as they are. Reading gives the newest version. Nothing reaches the files until flush(). */
export class Draft {
  constructor(disk) { this.disk = disk; this.f = new Map(); this.m = new Map(); this.t = new Map(); this.n = 0; }
  /* On real files, who suggested what is worked out from the text file itself, so a note about it isn't something to save. */
  get dirty() { return this.f.size > 0 || !this.disk.local && this.m.size > 0; }
  peek(p) { return this.f.has(p) ? this.f.get(p) : this.disk.f.get(p) ?? null; }
  /* Putting back exactly what's saved means there's nothing left to save. */
  put(p, b) { if ((b ?? null) === (this.disk.f.get(p) ?? null)) this.f.delete(p); else this.f.set(p, b ?? null); this.t.set(p, ++this.n); }
  async list() { return [...new Set([...this.disk.f.keys(), ...this.f.keys()])].filter(p => this.peek(p)); }
  has(p) { return !!this.peek(p); }
  async read(p) { return this.peek(p); }
  async stamp(p) { return !this.has(p) ? null : this.f.has(p) ? `d${this.t.get(p)}` : this.disk.stamp(p); }
  async write(p, b) { this.put(p, b); }
  async remove(p) { this.put(p, null); }
  static own = k => /^(waiting|twins):/.test(k);
  get(k, other = null) { return this.m.has(k) ? this.m.get(k) ?? other : this.disk.get(k, other); }
  set(k, v) { if (!Draft.own(k)) return this.disk.set(k, v); if (JSON.stringify(v ?? null) === JSON.stringify(this.disk.get(k))) this.m.delete(k); else this.m.set(k, v ?? null); }
  drop(k) { return this.set(k, null); }
  /* Writes everything, and says which files changed. */
  async flush() { const out = [...this.f.keys()]; if (this.disk.batch) await this.disk.batch([...this.f]); else for (const [p, b] of this.f) if (b) await this.disk.write(p, b); else await this.disk.remove(p); for (const [k, v] of this.m) if (v == null) this.disk.drop(k); else this.disk.set(k, v); this.f.clear(); this.m.clear(); return out; }
  clear() { this.f.clear(); this.m.clear(); }
}
