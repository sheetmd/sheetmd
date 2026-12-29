/* Reads and writes zip files. An .xlsx or .docx is a zip, so this is all it takes to open one with nothing installed.
   Entries that aren't touched are copied across byte for byte. */
const enc = new TextEncoder(), dec = new TextDecoder();
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
const pipe = async (b, s) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(s)).arrayBuffer());
export const deflate = b => pipe(b, new CompressionStream('deflate-raw')), inflate = b => pipe(b, new DecompressionStream('deflate-raw'));

export class Zip {
  constructor() { this.files = new Map(); }
  static read(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), v = new DataView(b.buffer, b.byteOffset, b.byteLength), z = new Zip();
    let e = b.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw Error(b[0] === 0xd0 && b[1] === 0xcf ? 'This file has a password or is in the old .xls format. Save it as .xlsx first.' : 'This isn’t an Excel or Word file.');
    let at = v.getUint32(e + 16, true); if (at === 0xffffffff) throw Error('This file is too large to open here.');
    for (let n = v.getUint16(e + 10, true); n--;) {
      if (v.getUint32(at, true) !== 0x02014b50) throw Error('This file is damaged.');
      const method = v.getUint16(at + 10, true), crc = v.getUint32(at + 16, true), csize = v.getUint32(at + 20, true), size = v.getUint32(at + 24, true), nl = v.getUint16(at + 28, true), off = v.getUint32(at + 42, true);
      const name = dec.decode(b.subarray(at + 46, at + 46 + nl)), from = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
      z.files.set(name, { method, crc, size, raw: b.subarray(from, from + csize) }); at += 46 + nl + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    }
    return z;
  }
  has(n) { return this.files.has(n); }
  names() { return [...this.files.keys()]; }
  async bytes(n) { const f = this.files.get(n); if (!f) return null; if (f.data) return f.data; const d = f.method ? await inflate(f.raw) : f.raw; if (crc32(d) !== f.crc) throw Error(`“${n}” inside the file is damaged.`); return d; }
  async text(n) { const d = await this.bytes(n); return d && dec.decode(d).replace(/^\ufeff/, ''); }
  set(n, data) { this.files.set(n, { data: typeof data === 'string' ? enc.encode(data) : data }); return this; }
  delete(n) { this.files.delete(n); }
  async write() {
    const parts = [], dir = []; let at = 0, n = 0;
    for (const [name, f] of this.files) {
      if (f.data) { f.crc = crc32(f.data); f.size = f.data.length; f.raw = await deflate(f.data); f.method = 8; if (f.raw.length >= f.size) { f.raw = f.data; f.method = 0; } }
      const nm = enc.encode(name), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
      h.setUint32(0, 0x04034b50, true); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true);
      for (const [d, o] of [[h, 4], [c, 6]]) { d.setUint16(o, 20, true); d.setUint16(o + 2, 0x800, true); d.setUint16(o + 4, f.method, true); d.setUint16(o + 6, 0, true); d.setUint16(o + 8, 0x21, true); d.setUint32(o + 10, f.crc, true); d.setUint32(o + 14, f.raw.length, true); d.setUint32(o + 18, f.size, true); d.setUint16(o + 22, nm.length, true); }
      c.setUint32(42, at, true); parts.push(new Uint8Array(h.buffer), nm, f.raw); dir.push(new Uint8Array(c.buffer), nm); at += 30 + nm.length + f.raw.length; n++;
    }
    const size = dir.reduce((s, x) => s + x.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, n, true); e.setUint16(10, n, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
    return new Uint8Array(await new Blob([...parts, ...dir, e]).arrayBuffer());
  }
}
