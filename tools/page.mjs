// The built game in a Chrome without a window, with its clock in our hands and the autopilot on board. For the tools here.
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright-core";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".wasm": "application/wasm", ".mp3": "audio/mpeg" };
const chrome = process.env.CHROME ?? ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(existsSync);

/** `use(open)`: `open(width, height, touch, sharp)` gives a page with the game ready and standing still. */
export async function withGame(use) {
  if (!existsSync("dist/index.html")) throw new Error("npm run build first");
  const server = createServer((q, r) => {
    const f = join("dist", normalize(decodeURIComponent(new URL(q.url, "http://x").pathname)).replace(/\/$/, "/index.html"));
    if (!existsSync(f)) return r.writeHead(404).end();
    r.writeHead(200, { "content-type": TYPES[extname(f)] ?? "application/octet-stream" }).end(readFileSync(f));
  }).listen(0);
  const auto = (await build({ entryPoints: ["src/dev/auto.ts"], bundle: true, write: false, format: "iife" })).outputFiles[0].text;
  const browser = await chromium.launch({ executablePath: chrome, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
  try {
    await use(async (width, height, touch = false, sharp = 1) => {
      const cx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: sharp, serviceWorkers: "block" });
      const p = await cx.newPage();
      p.on("pageerror", (e) => console.log("page error:", e.message));
      // Its own frame loop stands still. Time passes when we say so.
      await p.addInitScript("window.requestAnimationFrame = () => 1");
      await p.goto(`http://localhost:${server.address().port}/`);
      await p.waitForFunction("window.unable && unable.state === 'ready'", null, { timeout: 90_000, polling: 200 });
      await p.evaluate(`unable.quality.tick = () => {}; unable.quality.scale = ${sharp}`);
      await p.evaluate(auto);
      return p;
    });
  } finally {
    await browser.close();
    server.close();
  }
}

/** Let time go by until something is true: fast and unseen, or drawn very small in steps of `seen` seconds, so that spray and boats move too. */
export const until = (p, code, seen = 0) =>
  p.evaluate(`(() => {
    const g = unable, v = g.view, a = v.draw, b = v.replay, q = g.quality.scale;
    if (${!!seen}) g.quality.scale = 0.04; else v.draw = v.replay = () => {};
    let n = 0;
    while (!(${code}) && n < 30000) { g.step(${seen || 1 / 60}); n++; }
    g.quality.scale = q; v.draw = a; v.replay = b;
    if (n >= 30000) throw new Error(${JSON.stringify(code)} + " never came");
  })()`);

export async function shot(p, path, quality = 88) {
  // A canvas is empty again once its frame is over, so the picture is copied under the page first.
  await p.evaluate(`(() => { unable.step(1e-4); const i = new Image(); i.id = 'shot'; i.style = 'position:fixed;inset:0;width:100%;height:100%'; i.src = unable.canvas.toDataURL('image/jpeg', 0.95); unable.canvas.after(i); return i.decode(); })()`);
  await p.screenshot({ path, type: "jpeg", quality });
  await p.evaluate("document.getElementById('shot').remove()");
}
