// The built game in WebKit, the engine of every iPhone: the nearest thing to one that a Linux machine has.
//   npm run build && npm run server:web && npm run test:webkit
// Needs Go, and from Ubuntu's own packages: webkit2gtk-driver xvfb gstreamer1.0-plugins-good gstreamer1.0-libav.
// Pictures end up in shots/webkit.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const driver = "/usr/bin/WebKitWebDriver";
const mini = ["x86_64", "aarch64"].map((a) => `/usr/lib/${a}-linux-gnu/webkit2gtk-4.1/MiniBrowser`).find(existsSync);
if (!existsSync(driver) || !mini) {
  console.log("no WebKit here (webkit2gtk-driver), so it wasn't tried in one");
  process.exit(process.env.CI ? 1 : 0);
}
const [PORT, DRIVER, SCREEN] = [8900 + (process.pid % 90), 4400 + (process.pid % 90), `:${100 + (process.pid % 90)}`];
const out = "shots/webkit";
mkdirSync(out, { recursive: true });
execFileSync("go", ["build", "-o", "../unable-server", "."], { cwd: "server", stdio: "inherit", env: { ...process.env, CGO_ENABLED: "0" } });
// It opens nothing but our own page, and the sandbox needs rights that a build machine doesn't give.
const env = { ...process.env, DISPLAY: SCREEN, GDK_BACKEND: "x11", LIBGL_ALWAYS_SOFTWARE: "1", NO_AT_BRIDGE: "1", XDG_RUNTIME_DIR: mkdtempSync("/tmp/unable-webkit-"), WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS: "1" };
for (const k of Object.keys(env)) if (/^https?_proxy$/i.test(k)) delete env[k];
const running = [
  spawn("./unable-server", { env: { PORT: String(PORT) }, stdio: "ignore" }),
  spawn("Xvfb", [SCREEN, "-screen", "0", "1300x900x24"], { stdio: "ignore" }),
];
const rest = (ms) => new Promise((r) => setTimeout(r, ms));
await rest(1500);
running.push(spawn(driver, [`--port=${DRIVER}`], { env, stdio: "ignore" }));
await rest(1000);

const call = async (method, path, body) => {
  const r = await fetch(`http://127.0.0.1:${DRIVER}${path}`, { method, body: body && JSON.stringify(body), headers: { "content-type": "application/json" } });
  const { value } = await r.json();
  if (value?.error) throw new Error(`${path}: ${value.error} ${value.message}`);
  return value;
};
const ok = (v, what) => {
  if (!v) throw new Error(what);
};
let failed = false;
let s = "";
try {
  const made = await call("POST", "/session", { capabilities: { alwaysMatch: { "webkitgtk:browserOptions": { binary: mini, args: ["--automation", "--autoplay-policy=allow"] } } } });
  s = `/session/${made.sessionId}`;
  await call("POST", `${s}/timeouts`, { script: 120_000, pageLoad: 60_000 });
  await call("POST", `${s}/window/rect`, { x: 0, y: 0, width: 844, height: 440 });
  const js = async (code) => {
    // As a script and not through eval, which the page's own rules forbid.
    const v = await call("POST", `${s}/execute/async`, { script: `const done = arguments[0]; (async () => { ${code} })().then((v) => done({ v }), (e) => done({ e: e + " " + (e?.stack ?? "") }));`, args: [] });
    if (v.e) throw new Error(`${v.e} in ${code.slice(0, 200)}`);
    return v.v;
  };
  const until = async (what, code, ms = 60_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await rest(200)) if (await js(`return !!(${code})`)) return;
    throw new Error(`waited ${ms / 1000} s: ${what}`);
  };
  const shot = async (name) => writeFileSync(`${out}/${name}.png`, Buffer.from(await call("GET", `${s}/screenshot`), "base64"));
  /** Let time go by without drawing it, until something is true. */
  const skip = (code) => js(`const v = unable.view, a = v.draw, b = v.replay; v.draw = v.replay = () => {}; let n = 0; while (!(${code}) && n++ < 30000) unable.step(1 / 60); v.draw = a; v.replay = b; return n;`);
  const step = async (name, run) => {
    const t = Date.now();
    await run();
    console.log(`  ok    ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  };
  console.log(`WebKit ${made.capabilities.browserVersion}`);

  await call("POST", `${s}/url`, { url: `http://localhost:${PORT}/` });
  await step("the game comes up, with the ground and the recordings", async () => {
    await until("the game never came up", "window.unable && unable.state === 'ready'");
    await js("window.wrong = []; addEventListener('error', (e) => wrong.push(e.message)); addEventListener('unhandledrejection', (e) => wrong.push(String(e.reason)))");
    ok((await js("return unable.scene.missing().length")) === 0, "part of the ground is black");
    ok(await js("return unable.sound.ready"), "the tape didn't open");
    await shot("1-ready");
  });
  await step("it flies, and the radio talks", async () => {
    await js("unable.toReady('birds'); unable.begin()");
    await until("it doesn't fly", "unable.state === 'flying' && unable.flight.t > 3.5");
    ok(await js("return unable.sound.ctx.state === 'running' && unable.sound.ctx.currentTime > 1"), "there is no sound");
    ok(await js("return unable.flight.radio.played.has('jl5000')"), "the radio is silent");
    await shot("2-birds");
  });
  await step("the picture is taken away and given back, and the flight goes on", async () => {
    await js("window.here = 1; window.taken = unable.gl.getExtension('WEBGL_lose_context'); taken.loseContext()");
    await until("it flew on with nothing to see", "unable.state === 'paused' && unable.blind");
    await js("taken.restoreContext()");
    await until("New York was not drawn again", "!unable.blind");
    ok(await js("return window.here === 1 && unable.flight.t > 3"), "the flight is gone");
    await js("unable.pause(false)");
    await until("it didn't go on", "unable.state === 'flying'");
  });
  await step("a landing on the river, the results and the replay", async () => {
    await js((await build({ entryPoints: ["src/dev/auto.ts"], bundle: true, write: false, format: "iife" })).outputFiles[0].text);
    await js("unable.toReady('river'); auto(true, (p) => { p.hold = true; p.landFlaps = 4; p.level = 12; }); unable.begin()");
    await until("the river doesn't start", "unable.state === 'flying'");
    await rest(1500);
    await shot("3-river");
    await skip("unable.flight.a.touchdown");
    await rest(1500);
    await shot("4-touch");
    await skip("unable.state === 'results'");
    await rest(700);
    await shot("5-results");
    ok(await js("return ['safe', 'good', 'perfect'].includes(document.querySelector('.results').dataset.rank)"), "the autopilot didn't land it");
    await js("unable.watch()");
    await rest(1500);
    await shot("6-replay");
  });
  await step("the settings, and everything in order", async () => {
    await js("unable.toReady('runway'); document.querySelector('[aria-label=\"Settings and help\"]').click()");
    await rest(400);
    await shot("7-settings");
    await js("document.querySelector('.settings .tab[aria-label=Help]').click()");
    await rest(400);
    await shot("8-check");
    const bad = await js("return [...document.querySelectorAll('.settings .dot.bad')].map((d) => d.parentElement.textContent).join('; ')");
    ok(!bad, bad);
    const wrong = await js("return wrong.join('; ')");
    ok(!wrong, `errors on the page: ${wrong}`);
  });
  await step("the ground looks the same in every format a phone may take", async () => {
    // Phones read ETC2, desktops BC1, and what reads neither gets it plain and half as sharp.
    await js(`
      const real = WebGL2RenderingContext.prototype.getExtension;
      window.hidden = /none/;
      WebGL2RenderingContext.prototype.getExtension = function (n) { return hidden.test(n) ? null : real.call(this, n); };
      unable.toReady("river");
      // It looks for its sharpness on every screen, and pictures of two sizes can't be compared.
      unable.quality.fixed = 0.5;
      window.view = () => {
        unable.step(1e-4);
        const { gl, canvas: { width: w, height: h } } = unable;
        const d = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, d);
        return d;
      };
      window.formats = {};`);
    for (const [kind, hidden] of [
      ["bc1", "none"],
      ["etc2", "s3tc"],
      ["rgba", "s3tc|_etc"],
    ]) {
      await js(`hidden = /${hidden}/; window.built = false; unable.build(() => {}).then(() => (built = true))`);
      await until(`the ground never came as ${kind}`, "built");
      ok((await js("return unable.scene.kind")) === kind, `it isn't ${kind}`);
      ok((await js("return unable.scene.missing().length")) === 0, `part of the ${kind} ground is black`);
      const off = await js(`formats.${kind} = view(); const a = formats.bc1, b = formats.${kind}; let n = 0; for (let i = 0; i < a.length; i++) n += Math.abs(a[i] - b[i]); return n / a.length`);
      ok(off < 2, `${kind} looks ${off.toFixed(1)} of 255 different`);
    }
    await shot("9-plain");
  });
  console.log("\nall passed");
} catch (e) {
  failed = true;
  console.log(`  FAIL  ${e.message ?? e}`);
  if (s) writeFileSync(`${out}/wrong.png`, Buffer.from(await call("GET", `${s}/screenshot`).catch(() => ""), "base64"));
} finally {
  if (s) await call("DELETE", s).catch(() => {});
  for (const p of running.reverse()) p.kill();
}
process.exit(failed ? 1 : 0);
