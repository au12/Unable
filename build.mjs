// Bundles the game into dist/. `node build.mjs --serve [port]` rebuilds and serves it while you work.
import { createHash } from "node:crypto";
import { cpSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, relative } from "node:path";
import { build, context } from "esbuild";

const serve = process.argv.includes("--serve");
const dev = serve || process.argv.includes("--dev");
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const out = "dist";
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync("public", out, { recursive: true });

const entries = { worker: "src/world/worker.ts" };
entries.app = "src/main.ts";
entries["app-style"] = "src/style.css";
if (dev) Object.assign(entries, { still: "src/dev/still.ts", auto: "src/dev/auto.ts" });
const options = {
  entryPoints: entries,
  outdir: out,
  bundle: true,
  format: "iife",
  target: ["es2022", "safari16.4", "chrome100"],
  minify: !dev,
  sourcemap: dev ? "inline" : false,
  define: { __VERSION__: JSON.stringify(version), __DEV__: String(dev) },
  legalComments: "none",
  logLevel: "warning",
};
if (dev) writeFileSync(join(out, "still.html"), "<!doctype html><style>body{margin:0;background:#111}</style><canvas width=1280 height=590></canvas><script src=still.js></script>");

const css = { ...options, entryPoints: { app: "src/style.css" }, external: ["controls/*"] };
delete entries["app-style"];
if (!serve) {
  await build(options);
  await build(css);
  if (!dev) {
    // The offline worker knows every file by its content, so it is built last.
    const files = readdirSync(out, { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => relative(out, join(d.parentPath, d.name)).replaceAll("\\", "/"))
      .sort()
      .map((f) => [f, createHash("sha256").update(readFileSync(join(out, f))).digest("hex").slice(0, 16)]);
    await build({ ...options, entryPoints: { sw: "src/web/sw.ts" }, define: { __FILES__: JSON.stringify(files) } });
  }
  const size = (f) => (existsSync(join(out, f)) ? Math.round(statSync(join(out, f)).size / 1024) + " KB" : "-");
  console.log(`built ${version}: app ${size("app.js")}, worker ${size("worker.js")}`);
} else {
  for (const o of [options, css]) await (await context(o)).watch();
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".mp3": "audio/mpeg", ".webp": "image/webp" };
  const port = Number(process.argv[process.argv.indexOf("--serve") + 1]) || 5173;
  createServer((q, r) => {
    let p = normalize(decodeURIComponent(new URL(q.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, "");
    if (p.endsWith("/")) p += "index.html";
    const f = join(out, p);
    if (!existsSync(f) || !statSync(f).isFile()) return void r.writeHead(404).end();
    const { size } = statSync(f);
    const range = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? "");
    const head = { "content-type": types[extname(f)] ?? "application/octet-stream", "cache-control": "no-store", "accept-ranges": "bytes" };
    if (range) {
      const a = Number(range[1]);
      const b = range[2] ? Number(range[2]) : size - 1;
      r.writeHead(206, { ...head, "content-range": `bytes ${a}-${b}/${size}`, "content-length": b - a + 1 });
      return void createReadStream(f, { start: a, end: b }).pipe(r);
    }
    r.writeHead(200, { ...head, "content-length": size });
    createReadStream(f).pipe(r);
  }).listen(port, () => console.log(`http://localhost:${port}/`));
}
