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
  await p.evaluate(`localStorage.setItem('unable.asked', 'true'); unable.toReady('${start}'); unable.woken = true; unable.settings.tookOff = true; unable.fly(); auto(true, (q) => { ${how} })`);
};
const softly = "q.hold = true; q.landFlaps = 4; q.level = 10;";
const onPath = (p) => p.evaluate("onPath(); unable.step(1 / 60)");
const orbit = (a, e, d) => (p) => p.evaluate(`Object.assign(unable.view.orbit, { a: ${a}, e: ${e}, d: ${d} })`);
/** Down, stopped, and everybody out, with the ferries alongside. */
const afloat = [fly("river", softly), (p) => until(p, "unable.flight.a.touchdown"), (p) => until(p, "unable.state === 'results'", 0.05), (p) => p.evaluate("unable.toggleLook()"), (p) => until(p, "unable.flight.after > 100", 0.1)];

const PICTURES = {
  home: [(p) => p.evaluate("unable.toReady('birds')"), (p) => p.evaluate("unable.step(0.5)")],
  takeoff: [fly("runway"), (p) => until(p, "unable.flight.a.cas > 62"), (p) => until(p, "unable.flight.a.z > 24")],
  birds: [fly("birds"), (p) => until(p, "unable.flight.radio.strikeIn !== null && unable.flight.radio.strikeIn < 0.16"), onPath, (p) => p.evaluate("auto(false); unable.flight.c.throttle = 0.95; unable.ui.sync(unable.flight)")],
  turn: [fly("birds"), (p) => until(p, "unable.flight.since > 44 && unable.flight.radio.now"), onPath],
  bridge: [fly("birds"), (p) => until(p, "unable.flight.radio.clock > 222"), onPath],
  marks: [fly("river", softly), (p) => until(p, "unable.flight.a.ra < 6 && unable.flight.a.cas < 69")],
  flare: [fly("river", softly), (p) => until(p, "unable.flight.t > 5 && unable.flight.a.ra < 5 && unable.flight.a.cas < 65")],
  chase: [fly("birds"), (p) => until(p, "unable.flight.radio.clock > 236"), (p) => p.evaluate("unable.act('view')"), (p) => until(p, "unable.flight.radio.clock > 240", 1 / 30)],
  splash: [fly("river", softly), (p) => until(p, "unable.flight.a.touchdown"), (p) => until(p, "unable.flight.after > 3.4", 1 / 40)],
  results: [fly("river", softly), (p) => until(p, "unable.flight.a.touchdown"), (p) => until(p, "unable.state === 'results'", 0.05)],
  afloat: [...afloat, orbit(0.95, 0.13, 46)],
  challenges: [
    (p) => p.evaluate("unable.toReady('river'); document.querySelector('[aria-label^=Challenges]').click()"),
  ],
  // Without the notice that this machine draws without a graphics chip, which nobody else sees.
  settings: [(p) => p.evaluate("(() => { const s = unable.settingsContext.subject, g = s.graphics; s.graphics = () => ({ ...g(), renderer: 'graphics chip', fps: 60 }); unable.openSettings(); })()")],
};
const WANTED = [
  ...["home", "marks", "birds", "turn", "splash", "results", "challenges", "chase", "afloat", "settings"].map((n) => ["mobile", n]),
  ...["home", "takeoff", "bridge", "flare", "afloat"].map((n) => ["desktop", n]),
];

await withGame(async (open) => {
  for (const [size, name] of WANTED) {
    if (only.length && !only.includes(`${size}-${name}`)) continue;
    const p = await open(...SIZES[size]);
    for (const step of PICTURES[name]) await step(p);
    // The sink is smoothed from one drawn frame to the next, and hardly any were drawn on the way here.
    await p.evaluate("unable.view.fpm = unable.flight.a.vs / 0.3048 * 60");
    // Buttons fade in and out on the clock on the wall.
    await new Promise((r) => setTimeout(r, 500));
    await shot(p, `${out}/${size}-${name}.jpg`, size === "mobile" ? 84 : 82);
    await p.context().close();
    console.log(`${size}-${name}`);
  }
});
