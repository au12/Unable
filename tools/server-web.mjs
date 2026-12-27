// Puts the build into server/web, where the Go server takes it in. What shrinks is stored as .br and .gz only.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const from = "dist";
const to = "server/web";
const shrinks = new Set([".html", ".js", ".css", ".json", ".webmanifest", ".wasm", ".svg", ".bin"]);
rmSync(to, { recursive: true, force: true });
let before = 0;
let after = 0;
for (const d of readdirSync(from, { recursive: true, withFileTypes: true })) {
  if (!d.isFile()) continue;
  const f = relative(from, join(d.parentPath, d.name));
  const b = readFileSync(join(from, f));
  mkdirSync(dirname(join(to, f)), { recursive: true });
  before += b.length;
  const br = shrinks.has(extname(f)) ? brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: b.length } }) : b;
  // The pictures are packed already: a few percent isn't worth a second copy.
  if (br.length > b.length * 0.95) {
    writeFileSync(join(to, f), b);
    after += b.length;
  } else {
    writeFileSync(join(to, f + ".br"), br);
    writeFileSync(join(to, f + ".gz"), gzipSync(b, { level: 9 }));
    after += br.length;
  }
}
writeFileSync(join(to, ".keep"), "");
console.log(`${(before / 1e6).toFixed(1)} MB, ${(after / 1e6).toFixed(1)} MB to download`);
