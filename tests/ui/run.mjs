// The built game, served by its own server, used by touch at phone size and by mouse and keys at desktop size.
//   npm run build && npm run server:web && npm run test:ui
// Pictures of every step end up in shots/ui. Needs Go and Chrome (CHROME=/path/to/it if it isn't found).
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import { chromium } from "playwright-core";

// Two of these at once must not talk to each other's game.
const PORT = 8200 + (process.pid % 700);
const out = "shots/ui";
mkdirSync(out, { recursive: true });
execFileSync("go", ["build", "-o", "../unable-server", "."], { cwd: "server", stdio: "inherit", env: { ...process.env, CGO_ENABLED: "0" } });
const server = spawn("./unable-server", { env: { PORT: String(PORT) }, stdio: "ignore" });
const chrome = process.env.CHROME ?? ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(existsSync);
const only = process.argv.slice(2);

// The autopilot isn't in the game people get. For the tests it is handed to the page.
const auto = (await build({ entryPoints: ["src/dev/auto.ts"], bundle: true, write: false, format: "iife" })).outputFiles[0].text;

let failed = 0;
let browser;
const wrong = [];
const ok = (v, what) => {
  if (!v) throw new Error(what);
};
async function until(p, what, code, ms = 30_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    // A page that is starting over has no answer for a moment.
    if (await p.evaluate(code).catch((e) => (/navigation|destroyed/.test(e.message) ? false : Promise.reject(e)))) return;
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error(`waited ${ms / 1000} s: ${what}`);
}

/** A page of its own size, with the game loaded and ready. */
async function open(w, h, touch, { asNew = false, ...extra } = {}, first = null) {
  const cx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1, acceptDownloads: true, serviceWorkers: "block", ...extra });
  const p = await cx.newPage();
  if (first) await p.addInitScript(first);
  p.on("pageerror", (e) => wrong.push(`page error: ${e.message}`));
  p.on("console", (m) => m.type() === "error" && wrong.push(`console: ${m.text()}`));
  await p.goto(`http://localhost:${PORT}/`);
  await until(p, "the game never came up", "window.unable && unable.state === 'ready'", 240_000);
  // Drawn without a graphics chip here: small pictures keep the page quick enough to be used.
  await p.evaluate("unable.quality.fixed = 0; unable.quality.tick = () => {}; unable.quality.scale = 0.5");
  await until(p, "the loading screen stayed", "!document.querySelector('.loading')");
  // Most of these want the shortest flight.
  if (!asNew) await p.evaluate("unable.toReady('river')");
  return p;
}
const shot = async (p, name) => {
  // A canvas is empty again once its frame is over, so it is copied under the page first.
  await p.evaluate(`(() => { const s = unable.quality.scale; unable.quality.scale = 1; unable.step(1e-4); const u = unable.canvas.toDataURL('image/jpeg', 0.9); unable.quality.scale = s; const i = new Image(); i.id = 'shot'; i.style = 'position:fixed;inset:0;width:100%;height:100%'; unable.canvas.after(i); i.src = u; return i.decode(); })()`);
  await p.screenshot({ path: `${out}/${name}.jpg`, type: "jpeg", quality: 88 });
  await p.evaluate("document.getElementById('shot').remove()");
};
/** Let time go by without drawing it, until something is true. */
const skip = (p, code, most = 30_000) =>
  p.evaluate(`(() => { const v = unable.view, a = v.draw, b = v.replay; v.draw = () => {}; v.replay = () => {}; let n = 0; while (!(${code}) && n < ${most}) { unable.step(1 / 60); n++; } v.draw = a; v.replay = b; return n; })()`);
const box = async (p, sel) => {
  const b = await p.locator(sel).first().boundingBox();
  ok(b, `${sel} isn't on the screen`);
  return b;
};
/** Fingers, each along its own path. */
async function fingers(p, paths, steps = 10) {
  const c = await p.context().newCDPSession(p);
  const at = (k) => paths.map(([x0, y0, x1 = x0, y1 = y0], id) => ({ id, x: x0 + ((x1 - x0) * k) / steps, y: y0 + ((y1 - y0) * k) / steps }));
  for (let i = 1; i <= paths.length; i++) await c.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0).slice(0, i) });
  for (let k = 1; k <= steps; k++) await c.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(k) });
  await c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await c.detach();
}
const drag = async (p, sel, from, to) => {
  const b = await box(p, sel);
  await fingers(p, [[b.x + b.width / 2, b.y + b.height * from, b.x + b.width / 2, b.y + b.height * to]]);
};
/** One thumb stays where it is while another finger taps. */
async function tapBeside(p, hold, sel) {
  const a = await box(p, hold);
  const b = await box(p, sel);
  const c = await p.context().newCDPSession(p);
  const one = { id: 0, x: a.x + a.width / 2, y: a.y + a.height * 0.1 };
  const two = { id: 1, x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await c.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [one] });
  await c.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [one, two] });
  await c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [two] });
  await c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await c.detach();
}
const tap = async (p, sel) => {
  const b = await box(p, sel);
  await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
};
/** One tap anywhere wakes the sound and starts. */
async function start(p) {
  const { width, height } = p.viewportSize();
  await p.touchscreen.tap(width * 0.5, height * 0.5);
  await until(p, "one tap didn't start the flight", "unable.state === 'flying'", 20000);
  await until(p, "the tap didn't wake the sound", "unable.sound.ctx && unable.sound.ctx.state === 'running'");
}

/** Everything that can be pressed is on the screen, big enough for a thumb, and clear of the rest. */
async function laidOut(p, what) {
  const bad = await p.evaluate(`(() => {
    const seen = (e) => { const s = getComputedStyle(e); return e.getClientRects().length && s.visibility !== 'hidden' && +s.opacity > 0.05 && s.pointerEvents !== 'none'; };
    const up = (e) => { for (let n = e; n && n !== document.body; n = n.parentElement) if (!seen(n) && getComputedStyle(n).display !== 'contents') return false; return true; };
    // What lies on top is what can be pressed.
    const top = document.querySelector('.settings') ?? document.querySelector('.paused:not(.off)') ?? document.querySelector('.results:not(.off)') ?? document;
    const all = [...top.querySelectorAll('button, .slider, .row')].filter(up);
    const out = [];
    const name = (e) => e.getAttribute('aria-label') || e.textContent.trim().slice(0, 30);
    const scrolls = !!document.querySelector('.settings');
    for (const e of all) {
      const r = e.getBoundingClientRect();
      if (r.left < -1 || r.right > innerWidth + 1 || (!scrolls && (r.top < -1 || r.bottom > innerHeight + 1))) out.push(name(e) + ' is off the screen');
      if (Math.min(r.width, r.height) < 34) out.push(name(e) + ' is only ' + Math.round(r.width) + ' by ' + Math.round(r.height));
    }
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      if (a.contains(b) || b.contains(a)) continue;
      const p = a.getBoundingClientRect(), q = b.getBoundingClientRect();
      const x = Math.min(p.right, q.right) - Math.max(p.left, q.left), y = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
      if (x > 2 && y > 2 && !(scrolls && (a.closest('.done') || b.closest('.done')))) out.push(name(a) + ' lies over ' + name(b));
    }
    if (document.documentElement.scrollWidth > innerWidth) out.push('the page is wider than the screen');
    return out;
  })()`);
  ok(!bad.length, `${what}: ${bad.join("; ")}`);
}

const tests = [];
const test = (name, run) => tests.push([name, run]);

test("a whole flight by thumb", async () => {
  const p = await open(844, 390, true);
  await p.evaluate("unable.toReady('runway')");
  await shot(p, "01-ready");
  await laidOut(p, "ready");
  await start(p);
  await laidOut(p, "flying");
  ok((await p.evaluate("unable.flight.c.flaps")) === 2 && !(await p.evaluate("unable.flight.c.brakes")), "the runway isn't set up for a takeoff");
  await drag(p, "[aria-label=Flaps]", 0.5, 0.75);
  ok((await p.evaluate("unable.flight.c.flaps")) >= 3, "the flap lever didn't move");
  await p.evaluate("unable.flight.c.flaps = 2");
  await drag(p, "[aria-label=Thrust]", 0.88, 0.02);
  ok((await p.evaluate("unable.flight.c.throttle")) > 0.95, "the thrust lever didn't move");
  // One thumb on the thrust, and another finger still works everything else.
  await tapBeside(p, "[aria-label=Thrust]", "[aria-label='Look from outside']");
  await until(p, "a second finger can't press anything", "unable.view.look === 'outside'", 20000);
  await tap(p, "[aria-label='Look from outside']");
  await until(p, "it doesn't come back in", "unable.view.look === 'cockpit'", 20000);
  await skip(p, "unable.flight.a.gs > 8", 1200);
  ok((await p.evaluate("unable.flight.a.gs")) > 8, "it doesn't roll");
  await shot(p, "02-rolling");
  await p.evaluate(auto);
  await p.evaluate("auto(true, (q) => { q.hold = true; q.landFlaps = 4; q.level = 12; })");
  await skip(p, "unable.flight.a.z > 60");
  await shot(p, "03-climbing");
  await skip(p, "unable.flight.struck");
  await skip(p, "unable.flight.since > 1", 200);
  await shot(p, "04-birds");
  await skip(p, "unable.flight.ending");
  ok((await p.evaluate("unable.flight.ending")) === "water", "the autopilot missed the river");
  // What it was worth shows while she still slides. A tap goes to the numbers.
  await skip(p, "document.querySelector('.results.early:not(.off)')", 900);
  await until(p, "the score doesn't show while she slides", "document.querySelector('.results.early:not(.off)')");
  await until(p, "she isn't seen from outside", "unable.view.look === 'outside'", 20000);
  await shot(p, "05-sliding");
  await p.touchscreen.tap(422, 200);
  await until(p, "a tap didn't go to the numbers", "unable.state === 'results'", 20000);
  await shot(p, "06-results");
  await laidOut(p, "results");
  const text = await p.evaluate("document.querySelector('.results').innerText");
  for (const w of [/Speed/i, /Sink/i, /Nose/i, /Wings/i, /The real landing: 42/, /under 120/, /In the hoops/]) ok(w.test(text), `the results don't say ${w}`);
  // The picture to send is made here.
  const [d] = await Promise.all([p.waitForEvent("download"), p.locator(".results button", { hasText: "Share" }).tap()]);
  ok(/^unable-[a-z]+-\d+\.jpg$/.test(d.suggestedFilename()), d.suggestedFilename());
  const jpg = readFileSync(await d.path());
  ok(jpg.length > 40_000 && jpg[0] === 0xff && jpg[1] === 0xd8, `the picture is only ${jpg.length} bytes`);
  writeFileSync(`${out}/06-share.jpg`, jpg);
  await tap(p, ".results .again");
  await until(p, "Again didn't start again", "unable.state === 'flying'", 20000);
  ok((await p.evaluate("unable.flight.t")) < 3, "it didn't start from the beginning");
});

test("somebody new starts at the birds, and is asked about the takeoff once they have made it", async () => {
  const p = await open(844, 390, true, { asNew: true });
  const chosen = () => p.evaluate("document.querySelector('.node[aria-pressed=true]').getAttribute('aria-label')");
  ok((await p.evaluate("unable.flight.start")) === "birds", "somebody new doesn't start at the birds");
  ok(/^Bird strike/.test(await chosen()), "the first screen shows another start");
  ok(/Start here/.test(await p.evaluate("document.querySelector('.node.on').innerText")), "nothing says where to start");
  await laidOut(p, "somebody new");
  await shot(p, "13-new");
  // Just beside a card is not Fly.
  const b = await box(p, ".node.on");
  await p.touchscreen.tap(b.x + b.width + 4, b.y + b.height / 2);
  await new Promise((r) => setTimeout(r, 400));
  ok((await p.evaluate("unable.state")) === "ready", "a tap between two cards began the flight");
  await tap(p, ".node[aria-label^=Landing]");
  await until(p, "a card can't be chosen", "unable.flight.start === 'river'", 20000);
  const down = async () => {
    await start(p);
    await p.evaluate(auto);
    await p.evaluate("auto(true, (q) => { q.hold = true; q.landFlaps = 4; q.level = 12; })");
    await skip(p, "unable.flight.ending");
    await skip(p, "unable.state === 'results'", 3000);
    await until(p, "no results", "document.querySelector('.results:not(.early):not(.off)')", 20000);
  };
  const asked = () => p.evaluate("!!document.querySelector('.results.asking .ask')");
  await down();
  const points = await p.evaluate("unable.score.points");
  ok(points >= 40, `the autopilot only got ${points}`);
  ok(await asked(), "nobody asks about the takeoff");
  await new Promise((r) => setTimeout(r, 600));
  await laidOut(p, "the question");
  await shot(p, "14-asked");
  await tap(p, "[aria-label='Not now']");
  await until(p, "Not now does nothing", "!document.querySelector('.results.asking')", 20000);
  await laidOut(p, "after the question");
  ok(await p.evaluate("!!document.querySelector('.results [aria-label=\"From takeoff\"]').getClientRects().length"), "there is no other way to the takeoff");
  await tap(p, ".results .again");
  await until(p, "Again didn't start again", "unable.state === 'flying'", 20000);
  await skip(p, "unable.flight.ending");
  await skip(p, "unable.state === 'results'", 3000);
  ok(!(await asked()), "it asks a second time");
  // And yes means yes.
  await p.evaluate("localStorage.clear(); for (const k of Object.keys(unable.book)) delete unable.book[k]; unable.toReady('river')");
  await down();
  if ((await p.evaluate("unable.score.points")) >= 40) {
    await tap(p, "[aria-label='Fly from takeoff']");
    await until(p, "yes doesn't lead to LaGuardia", "unable.state === 'flying' && unable.flight.start === 'runway'", 20000);
  }
});

test("a thumb already resting on the glass is in nobody's way", async () => {
  const p = await open(844, 390, true);
  const { width, height } = p.viewportSize();
  /** One finger down and staying, and another that taps. */
  const beside = async (x, y) => {
    const c = await p.context().newCDPSession(p);
    const one = { id: 0, x: width * 0.3, y: height * 0.45 };
    await c.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [one] });
    const two = { id: 1, x, y };
    await c.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [one, two] });
    // The one named here is the one that is lifted.
    await c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [two] });
    return async () => {
      await c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await c.detach();
    };
  };
  const b = await box(p, ".node[aria-label^=Takeoff]");
  await (await beside(b.x + b.width / 2, b.y + b.height / 2))();
  await new Promise((r) => setTimeout(r, 300));
  ok((await p.evaluate("unable.flight.start")) === "runway", "the start wasn't chosen");
  ok((await p.evaluate("unable.state")) === "ready", "choosing a start began the flight");
  const up = await beside(width * 0.6, height * 0.45);
  await until(p, "a second finger can't start the flight", "unable.state === 'flying'", 20000);
  await up();
});

test("outside and back in, and back in by itself for the birds", async () => {
  const p = await open(844, 390, true);
  // Chrome on GitHub's machines loses a tap here now and then, and nowhere else so far. Then it says what it did hear, and taps
  // again, as a person would.
  const looks = async (what, from) => {
    for (let i = 0; i < 3; i++) {
      await p.evaluate("heard.length = 0");
      await tap(p, "[aria-label='Look from outside']");
      for (let k = 0; k < 40; k++) {
        if (await p.evaluate(`unable.view.look === '${from}'`)) return;
        await new Promise((r) => setTimeout(r, 200));
      }
      console.log(`        lost a tap: ${await p.evaluate("JSON.stringify(heard) + ' ' + unable.state + ' ' + unable.quality.fps.toFixed(1)")}`);
    }
    throw new Error(what);
  };
  await p.evaluate(`window.heard = []; for (const n of ["pointerdown", "pointerup", "pointercancel", "click", "contextmenu", "blur"]) addEventListener(n, (e) => heard.push([n, Math.round(e.timeStamp), Math.round(performance.now()), String(e.target.className ?? "window"), unable.view.look]), true)`);
  // On the runway nothing happens by itself, however long a slow machine takes. The birds are twelve seconds away.
  await p.evaluate("unable.toReady('runway')");
  await start(p);
  await looks("it doesn't look from outside", "outside");
  await laidOut(p, "outside");
  await shot(p, "12-outside");
  await looks("it doesn't come back in", "cockpit");
  await p.evaluate("unable.toReady('birds')");
  await start(p);
  await p.evaluate("unable.flight.struck || unable.act('view')");
  ok((await p.evaluate("unable.view.look === 'outside' || unable.flight.struck")), "it doesn't look from outside before the birds");
  await skip(p, "unable.flight.struck", 900);
  ok((await p.evaluate("unable.view.look")) === "cockpit", "the birds came while nobody was in the cockpit");
  await looks("after the birds it can't look from outside", "outside");
});

test("a crash is black, and a tap goes on", async () => {
  const p = await open(844, 390, true);
  await p.evaluate("unable.toReady('river')");
  await start(p);
  await p.evaluate("unable.flight.a.place({ x: -3300, y: -6300, z: 160, heading: 100, pitch: 3, kt: 190, gamma: -4 })");
  await skip(p, "unable.flight.ending", 3000);
  ok(["building", "land"].includes(await p.evaluate("unable.flight.ending")), "it didn't hit anything");
  await until(p, "it isn't black", "!document.querySelector('.night').classList.contains('off')", 20000);
  await until(p, "Again doesn't come", "getComputedStyle(document.querySelector('.night .go')).visibility === 'visible'", 20000);
  await p.touchscreen.tap(422, 200);
  await until(p, "a tap didn't go on", "unable.state === 'results'", 20000);
  ok(await p.evaluate("document.querySelector('.night .go').classList.contains('off')"), "there are two buttons for Again");
  ok((await p.evaluate("document.querySelector('.results .crashline .mine').getAttribute('d').length")) > 10, "the line doesn't say where it ended");
  ok(!/Look around|Share/.test(await p.evaluate("document.querySelector('.results').innerText")), "there is nothing to look at after that");
  await laidOut(p, "crash results");
  await shot(p, "13-crash");
  await tap(p, ".results .again");
  await until(p, "Again didn't start again", "unable.state === 'flying'", 20000);
  ok(await p.evaluate("document.querySelector('.night').classList.contains('off')"), "it stayed black");
});

test("pausing, and going on", async () => {
  const p = await open(844, 390, true);
  await start(p);
  await until(p, "it doesn't fly", "unable.flight.t > 0.2");
  await p.evaluate("unable.input.way = 'tilt'");
  const b = await box(p, "[aria-label=Pause]");
  await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await until(p, "it didn't pause", "unable.state === 'paused'");
  await until(p, "it never sat down", "unable.moving <= 0");
  const t = await p.evaluate("unable.flight.t");
  await new Promise((r) => setTimeout(r, 400));
  ok((await p.evaluate("unable.flight.t")) === t, "time went on while paused");
  ok((await p.evaluate("unable.sound.ctx.state")) === "suspended", "the radio went on while paused");
  await laidOut(p, "paused");
  await shot(p, "07-paused");
  await p.locator("[aria-label='Tilt: Quick']").tap();
  ok((await p.evaluate("unable.input.full")) === 18, "the tilt can't be changed here");
  await p.locator("text=Go on").tap();
  ok((await p.evaluate("unable.state")) === "flying" && (await p.evaluate("unable.flight.t")) === t, "there is no breath before it goes on");
  await until(p, "it didn't go on", `unable.flight.t > ${t}`);
  await until(p, "the radio didn't go on", "unable.sound.ctx.state === 'running'");
  // A phone call, or another app in front.
  await p.evaluate("unablePause()");
  await until(p, "being put away didn't pause it", "unable.state === 'paused'");
});

test("the phone takes the picture away in the middle of a flight and gives it back", async () => {
  const p = await open(844, 390, true);
  await start(p);
  await until(p, "it doesn't fly", "unable.flight.t > 0.3");
  await p.evaluate(() => {
    window.here = true;
    window.taken = window.unable.gl.getExtension("WEBGL_lose_context");
    window.taken.loseContext();
  });
  await until(p, "it flew on with nothing to see", "unable.state === 'paused'");
  const t = await p.evaluate("unable.flight.t");
  await p.keyboard.press("Space");
  ok((await p.evaluate("unable.state")) === "paused", "it went on with nothing to see");
  await laidOut(p, "without a picture");
  await shot(p, "14-dark");
  await p.evaluate("taken.restoreContext()");
  await until(p, "New York was not drawn again", "!unable.blind");
  ok(await p.evaluate("window.here"), "the page started over, and the flight is gone");
  ok((await p.evaluate("unable.flight.t")) === t, "time went on in the dark");
  await p.locator("text=Go on").tap();
  await until(p, "it didn't go on", `unable.flight.t > ${t}`);
  const seen = await p.evaluate(() => {
    const { gl, canvas } = window.unable;
    window.unable.step(1 / 60);
    const d = new Uint8Array(canvas.width * canvas.height * 4);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, d);
    const kinds = new Set();
    for (let i = 0; i < d.length; i += 404) kinds.add((d[i] >> 3) * 1024 + (d[i + 1] >> 3) * 32 + (d[i + 2] >> 3));
    return kinds.size;
  });
  ok(seen > 40, `only ${seen} colors on the screen`);
  // On the first screen there is nothing to lose: the page starts again.
  await p.evaluate("unable.toReady('runway'); taken.loseContext(); taken.restoreContext()");
  await until(p, "the page didn't start again", "!window.here && window.unable && unable.state === 'ready'");
});

test("ground that gets lost on its way to the chip is sent again", async () => {
  // Some of the first pieces, as on a simulated iPhone.
  const p = await open(844, 390, true, {}, () => {
    const real = WebGL2RenderingContext.prototype.compressedTexSubImage3D;
    window.lost = 0;
    WebGL2RenderingContext.prototype.compressedTexSubImage3D = function (...a) {
      if ((a[4] === 130 || a[4] === 135) && window.lost < 20) window.lost++;
      else real.apply(this, a);
    };
  });
  ok((await p.evaluate("lost")) === 20, "nothing was lost, so nothing was tested");
  ok((await p.evaluate("unable.scene.kind")) !== "rgba", "it gave up on the sharp ground");
  ok((await p.evaluate("unable.scene.missing().length")) === 0, "black pieces were left");
  // Somebody looks at another app while it loads, and the phone throws away what it is asked to draw meanwhile.
  const a = await open(844, 390, true, {}, () => {
    const real = WebGL2RenderingContext.prototype.compressedTexSubImage3D;
    let hidden = false;
    window.lost = 0;
    Object.defineProperty(document, "hidden", { get: () => hidden });
    WebGL2RenderingContext.prototype.compressedTexSubImage3D = function (...a) {
      if (a[4] === 60 && !window.lost) {
        hidden = true;
        setTimeout(() => {
          hidden = false;
          document.dispatchEvent(new Event("visibilitychange"));
        }, 6000);
      }
      if (hidden) window.lost++;
      else real.apply(this, a);
    };
  });
  ok((await a.evaluate("unable.scene.kind")) !== "rgba", "it gave up on the sharp ground because somebody looked away");
  ok((await a.evaluate("lost")) > 100, "nothing was thrown away, so nothing was tested");
  ok((await a.evaluate("unable.scene.missing().length")) === 0, "black pieces were left");
  // And a chip that takes them all and shows none, as Android's emulator does: plain ones, for good.
  const q = await open(844, 390, true, {}, () => {
    const real = WebGL2RenderingContext.prototype.compressedTexSubImage3D;
    WebGL2RenderingContext.prototype.compressedTexSubImage3D = function (...a) {
      if (a[5] <= 8 && a[4] === 1) real.apply(this, a);
    };
  });
  ok((await q.evaluate("unable.scene.kind")) === "rgba", "the ground stayed black");
  ok((await q.evaluate("unable.scene.missing().length")) === 0, "the plain ground is black, too");
});

test("every settings page, on a small phone", async () => {
  const p = await open(667, 375, true);
  await p.locator("[aria-label='Settings and help']").first().tap();
  await until(p, "Settings didn't open", "document.querySelector('.settings')");
  await shot(p, "08-settings");
  const names = await p.evaluate("[...document.querySelectorAll('.settings .tab')].map((e) => e.getAttribute('aria-label'))");
  ok(names.length >= 7, `only ${names.length} pages`);
  for (const name of names) {
    await p.locator(`.settings .tab[aria-label="${name}"]`).tap();
    ok(await p.evaluate(`document.querySelector('.settings .tab.on').getAttribute('aria-label') === ${JSON.stringify(name)}`), `${name} didn't open`);
    await laidOut(p, name);
    ok(await p.evaluate("document.querySelector('.settings .body').scrollWidth <= document.querySelector('.settings .body').clientWidth + 1"), `${name} is wider than the screen`);
    ok((await p.evaluate("document.querySelector('.settings .body').innerText.length")) > 40, `${name} is empty`);
  }
  await p.locator(".settings .tab[aria-label=Flying]").tap();
  // A switch stays where it was put.
  const was = await p.evaluate("unable.settings.hoops");
  await p.locator(".settings [role=switch][aria-label=Hoops]").tap();
  ok((await p.evaluate("unable.settings.hoops")) === !was, "the switch did nothing");
  await p.reload();
  await until(p, "the game never came back", "window.unable && unable.state === 'ready'", 240_000);
  ok((await p.evaluate("unable.settings.hoops")) === !was, "the switch was forgotten");
});

test("the report is one file and names no one", async () => {
  const p = await open(844, 390, true);
  await p.locator("[aria-label='Settings and help']").first().tap();
  await p.locator(".settings .tab[aria-label=Help]").tap();
  const [d] = await Promise.all([p.waitForEvent("download"), p.locator(".settings button", { hasText: /report/i }).first().tap()]);
  const text = readFileSync(await d.path(), "utf8");
  ok(/^unable-.*\.md$/.test(d.suggestedFilename()), d.suggestedFilename());
  ok(/^# Unable/.test(text) && /Picture/.test(text) && /196/.test(text), "the report doesn't start with the checks");
  ok(!/localhost|127\.0\.0\.1/.test(text), "the report holds an address");
});

test("held upright it asks to be turned", async () => {
  const p = await open(390, 844, true);
  ok(await p.locator("text=Turn the phone on its side").isVisible(), "it doesn't ask");
  await p.setViewportSize({ width: 844, height: 390 });
  ok(!(await p.locator("text=Turn the phone on its side").isVisible()), "it still asks");
});

test("mouse and keys on a desktop", async () => {
  const p = await open(1440, 900, false);
  await shot(p, "09-desktop");
  await laidOut(p, "ready");
  await p.evaluate("unable.toReady('runway')");
  await p.mouse.click(720, 400);
  await until(p, "a click didn't start the flight", "unable.state === 'flying'");
  await p.keyboard.press("f");
  ok((await p.evaluate("unable.flight.c.flaps")) === 3, "F didn't move the flaps");
  for (let i = 0; i < 5; i++) await p.keyboard.press("+");
  ok((await p.evaluate("unable.flight.c.throttle")) === 1, "+ didn't move the throttle");
  if (await p.evaluate("unable.flight.c.brakes")) await p.keyboard.press("b");
  await skip(p, "unable.flight.a.gs > 4", 1200);
  await p.mouse.move(720, 700);
  await until(p, "the mouse isn't the stick", "unable.input.pitch > 0.2 || unable.flight.c.pitch > 0.2");
  await shot(p, "09-desktop-flying");
  await laidOut(p, "flying");
  await p.keyboard.press("p");
  await until(p, "P didn't pause", "unable.state === 'paused'");
  await p.keyboard.press("r");
  await until(p, "R didn't start over", "unable.state === 'flying' && unable.flight.t < 3");
});

for (const [w, h, name] of [[640, 360, "smallest phone"], [932, 430, "largest phone"], [1180, 820, "tablet"]])
  test(`nothing overlaps on the ${name}`, async () => {
    const p = await open(w, h, true);
    // The widest letters a phone is likely to have, and the same ones on every machine that tests.
    await p.addStyleTag({ content: "body { font-family: 'DejaVu Sans', Verdana, sans-serif !important; }" });
    await laidOut(p, "ready");
    await start(p);
    await laidOut(p, "flying");
    await shot(p, `10-${w}`);
    await p.evaluate(auto);
    await p.evaluate("unable.toReady('river'); unable.begin()");
    await until(p, "the river didn't start", "unable.state === 'flying'");
    await p.evaluate("auto(true, (q) => { q.hold = true; q.landFlaps = 4; q.level = 12; })");
    await skip(p, "unable.flight.ending");
    await skip(p, "document.querySelector('.results.early:not(.off)')", 900);
  await until(p, "the score doesn't show while she slides", "document.querySelector('.results.early:not(.off)')");
    await laidOut(p, "sliding");
    await skip(p, "unable.state === 'results'");
    await laidOut(p, "results");
    await shot(p, `11-${w}-results`);
    // Whatever this landing earned: there has to be room for the longest advice there is.
    await p.evaluate(() => (document.querySelector(".next").lastChild.textContent = "Too fast to stop flying. Hold it just off the water until the speed is gone: 22 knots to lose."));
    const clash = await p.evaluate(() => {
      const box = (q) => document.querySelector(q)?.getBoundingClientRect();
      const over = (a, b) => a && b && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
      const all = [".results h2", ".facts", ".verdict", ".rows", ".next", ".mile", ".results .more", ".results .go", ".notes"];
      const o = [];
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (over(box(all[i]), box(all[j]))) o.push(`${all[i]} over ${all[j]}`);
      return o;
    });
    ok(!clash.length, clash.join("; "));
    await p.evaluate("unable.toReady('river'); unable.ui.showTests(true)");
    await laidOut(p, "challenges");
    await shot(p, `12-${w}-challenges`);
  });

test("a challenge, its medal, and the next", async () => {
  const p = await open(844, 390, true);
  await p.evaluate(auto);
  await p.locator("[aria-label=Challenges]").tap();
  ok((await p.locator(".test").count()) === 8, "there aren't seven challenges and today's");
  await laidOut(p, "challenges");
  await p.locator(".test", { hasText: "Skim" }).tap();
  await until(p, "a tap didn't start it", "unable.state === 'flying'", 20000);
  await p.evaluate("auto(true, (q) => { q.hold = true; q.landFlaps = 3; q.level = 10; })");
  await skip(p, "unable.flight.value > 2 || unable.flight.over", 4000);
  ok(await p.evaluate("!document.querySelector('.count').classList.contains('off')"), "it doesn't count where one can see it");
  await skip(p, "unable.state === 'results'", 9000);
  ok(/seconds/.test(await p.evaluate("document.querySelector('.results').innerText")), "it doesn't say how long");
  await laidOut(p, "a challenge's results");
  await shot(p, "15-skim");
  ok((await p.evaluate("Object.keys(unable.book).length")) === 0, "a challenge went into the landings' book");
  await p.locator(".results button", { hasText: "Challenges" }).tap();
  ok(await p.evaluate("unable.ui.testing"), "it doesn't go back to the challenges");
  await p.locator(".test", { hasText: "As They Had It" }).tap();
  await until(p, "it didn't start", "unable.state === 'flying'", 20000);
  await p.evaluate("unable.act('flaps+')");
  ok((await p.evaluate("unable.flight.c.flaps")) === 2, "the flaps are not locked");
  ok(await p.evaluate("unableBack() && unable.state === 'paused' && unableBack() && unable.state === 'ready' && !unableBack()"), "Back doesn't pause, go home and leave");
});

test("everything without a finger: arrows, Enter, and a controller", async () => {
  const p = await open(1280, 720, false);
  const focus = () => p.evaluate("document.activeElement.getAttribute('aria-label') ?? ''");
  const go = async (name) => {
    for (let i = 0; i < 20 && !(await focus()).startsWith(name); i++) await p.keyboard.press("ArrowRight");
    ok((await focus()).startsWith(name), `the arrows never get to ${name}`);
    await p.keyboard.press("Enter");
  };
  await go("Challenges");
  ok(await p.evaluate("unable.ui.testing"), "Enter didn't open the challenges");
  await p.keyboard.press("Escape");
  ok(!(await p.evaluate("unable.ui.testing")), "Escape didn't close them");
  await go("Takeoff");
  ok((await p.evaluate("unable.flight.start")) === "runway", "a start can't be chosen with keys");
  await p.evaluate("unable.act('trim+'); unable.act('trim+')");
  ok((await focus()) !== "", "a controller's cross marks nothing");
  await p.evaluate("document.activeElement.blur()");
  await p.keyboard.press("Space");
  await until(p, "Space didn't start it", "unable.state === 'flying'");
  await p.keyboard.press("Escape");
  await until(p, "Escape didn't pause", "unable.state === 'paused'");
  await go("Go on");
  await until(p, "Enter didn't go on", "unable.state === 'flying'");
});

test("somebody from before 1.0 is told once what is new", async () => {
  const p = await open(844, 390, true);
  ok(!(await p.locator(".news").isVisible()), "somebody new is told what is new");
  const q = await open(844, 390, true, {}, () => sessionStorage.getItem("been") || (sessionStorage.setItem("been", "1"), localStorage.clear(), localStorage.setItem("unable.book", '{"river.classic":{"tries":3,"best":null,"row":0,"longest":0,"counts":{"crash":3}}}')));
  ok(await q.locator(".news").isVisible(), "it isn't told");
  await laidOut(q, "home with news");
  await shot(q, "16-news");
  await q.evaluate("document.querySelector('.news').removeAttribute('href')");
  await tap(q, ".news");
  await until(q, "it stays after it was read", "document.querySelector('.news').classList.contains('off')", 3000);
  ok((await q.evaluate("unable.state")) === "ready", "reading it began the flight");
  await q.reload();
  await until(q, "the game never came back", "window.unable && unable.state === 'ready'", 240_000);
  ok(!(await q.locator(".news").isVisible()), "it is told twice");
});

test("somebody who asked for less motion gets none", async () => {
  const p = await open(844, 390, true, { reducedMotion: "reduce" });
  await start(p);
  ok(!(await p.evaluate("unable.moving > 0 || unable.view.entering")), "the camera flies about");
});

try {
  browser = await chromium.launch({ executablePath: chrome, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
  for (const [name, run] of tests) {
    if (only.length && !only.some((o) => name.includes(o))) continue;
    const t = Date.now();
    wrong.length = 0;
    try {
      await run();
      ok(!wrong.length, wrong.join("\n"));
      console.log(`  ok    ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
    } catch (e) {
      failed++;
      console.log(`  FAIL  ${name}\n        ${String(e.message ?? e).split("\n").slice(0, 6).join("\n        ")}`);
      for (const cx of browser.contexts()) for (const q of cx.pages()) await q.screenshot({ path: `${out}/wrong-${name.replaceAll(/\W+/g, "-")}.jpg`, type: "jpeg" }).catch(() => {});
    }
    for (const cx of browser.contexts()) await cx.close();
  }
} finally {
  await browser?.close();
  server.kill();
}
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
