/* Puts the browser editor inside the npm package, compressed, so that "sheetmd open" works with no website.
   npm runs this by itself before it packs or publishes. The result isn't kept in Git: it's made from site/editor. */
import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync } from 'node:fs';
import { brotliCompress, constants as Z } from 'node:zlib';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const at = p => fileURLToPath(new URL(p, import.meta.url)), from = at('../site/editor/'), to = at('../cli/editor/');
rmSync(to, { recursive: true, force: true }); mkdirSync(to, { recursive: true }); let size = 0;
const put = async (name, bytes) => { const b = await promisify(brotliCompress)(bytes, { params: { [Z.BROTLI_PARAM_QUALITY]: 11, [Z.BROTLI_PARAM_LGWIN]: 22, [Z.BROTLI_PARAM_SIZE_HINT]: bytes.length } }); writeFileSync(`${to}${name}.br`, b); size += b.length; };
await Promise.all([...readdirSync(from).filter(f => /^[\w-]+\.(html|js|css|txt)$/.test(f)).map(f => put(f, readFileSync(from + f))), put('icon.svg', readFileSync(at('../site/icon.svg')))]);
/* On stderr, so that "npm pack --json" stays readable. */
console.error(`The editor is in cli/editor, ${(size / 1e6).toFixed(1)} MB.`);
