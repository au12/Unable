// Takes the pictures in the README and the docs from the built game, flown by the autopilot.
//   npm run build && node tools/screenshots.mjs            all of them, about two minutes
//   node tools/screenshots.mjs mobile-birds                 only some
import { mkdirSync } from "node:fs";
import { shot, until, withGame } from "./page.mjs";

const only = process.argv.slice(2);
const out = "docs/screenshots";
mkdirSync(out, { recursive: true });

const SIZES = {
  mobile: [844, 390, true, 2],
  desktop: [1440, 810, false, 1.25],
};
const fly = (start, how = "") => async (p) => {
  await p.evaluate(`unable.toReady('${start}'); unable.woken = true; unable.settings.tookOff = true; unable.fly(); auto(true, (q) => { ${how} })`);
};
const softly = "q.hold = true; q.landFlaps = 4; q.level = 10;";
const orbit = (a, e, d) => (p) => p.evaluate(`Object.assign(unable.view.orbit, { a: ${a}, e: ${e}, d: ${d} })`);
/** Down, stopped, and everybody out, with the ferries alongside. */
const afloat = [fly("river", softly), (p) => until(p, "unable.flight.a.touchdown"), (p) => until(p, "unable.state === 'results'", 0.05), (p) => p.evaluate("unable.toggleLook()"), (p) => until(p, "unable.flight.after > 100", 0.1)];

const PICTURES = {
  ready: [(p) => p.evaluate("unable.toReady('runway')")],
  takeoff: [fly("runway"), (p) => until(p, "unable.flight.a.cas > 62"), (p) => until(p, "unable.flight.a.z > 24")],
  birds: [fly("birds"), (p) => until(p, "unable.flight.radio.strikeIn !== null && unable.flight.radio.strikeIn < 0.12"), (p) => p.evaluate("auto(false); unable.flight.c.throttle = 0.95; unable.ui.sync(unable.flight)")],
  glass: [fly("birds"), (p) => until(p, "unable.flight.since > 14 && unable.flight.radio.now")],
  bridge: [fly("birds"), (p) => until(p, "unable.flight.radio.clock > 222")],
  river: [fly("river", softly), (p) => until(p, "unable.flight.radio.clock > 277")],
  flare: [fly("river", softly), (p) => until(p, "unable.flight.t > 5 && unable.flight.a.ra < 5 && unable.flight.a.cas < 67.5")],
  splash: [fly("river", softly), (p) => until(p, "unable.flight.a.touchdown"), (p) => p.evaluate("unable.view.chase(true)"), orbit(2.35, 0.12, 66), (p) => until(p, "unable.view.washed > 0.5", 1 / 40)],
  results: [fly("river", softly), (p) => until(p, "unable.flight.a.touchdown"), (p) => until(p, "unable.state === 'results'", 0.05)],
  afloat: [...afloat, orbit(0.95, 0.13, 46)],
  // The first second after both have touched: the real one's wall of water, and hardly any from this one.
  replay: [fly("river", softly), (p) => until(p, "unable.state === 'results'"), (p) => p.evaluate("unable.watch(); unable.replayT = unable.flight.a.touchdown.t - 0.6"), (p) => until(p, "unable.replayT > unable.flight.a.touchdown.t + 0.45", 1 / 40)],
  // Without the notice that this machine draws without a graphics chip, which nobody else sees.
  settings: [(p) => p.evaluate("(() => { const s = unable.settingsContext.subject, g = s.graphics; s.graphics = () => ({ ...g(), renderer: 'graphics chip', fps: 60 }); unable.openSettings(); })()")],
};
const WANTED = [
  ...["ready", "birds", "glass", "river", "flare", "splash", "results", "replay", "afloat", "settings"].map((n) => ["mobile", n]),
  ...["takeoff", "bridge", "river", "flare", "afloat"].map((n) => ["desktop", n]),
];

await withGame(async (open) => {
  for (const [size, name] of WANTED) {
    if (only.length && !only.includes(`${size}-${name}`)) continue;
    const p = await open(...SIZES[size]);
    for (const step of PICTURES[name]) await step(p);
    // Buttons fade in and out on the clock on the wall.
    await new Promise((r) => setTimeout(r, 500));
    await shot(p, `${out}/${size}-${name}.jpg`, size === "mobile" ? 84 : 82);
    await p.context().close();
    console.log(`${size}-${name}`);
  }
});
