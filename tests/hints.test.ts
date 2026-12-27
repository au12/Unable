/// <reference types="node" />
import { Flight, type Start } from "../src/game/flight.ts";
import { CUE_FROM, lies, want } from "../src/game/cue.ts";
import { Hints, wayTurn, type Learner } from "../src/game/hints.ts";
import { Pilot } from "../src/story/pilot.ts";
import { DEG, FT, KT, wrapPi } from "../src/sim/math.ts";
import { atDistance } from "../src/story/track.ts";
import { unfold } from "../src/world/unfold.ts";
import { readFileSync } from "node:fs";
import { ok, test } from "./kit.ts";

const somebody = (o: Partial<Learner> = {}): Learner => ({ touch: true, way: "tilt", tookOff: false, passed: false, hoops: true, ...o });

/** The autopilot flies, but the levers move only when a hint asks for it, a second later. */
function lesson(start: Start, who = somebody(), until: (f: Flight) => boolean = () => false) {
  const f = new Flight(start, null, { call() {}, cut() {}, word() {}, happen() {} });
  const p = new Pilot();
  p.reset(f.route.s);
  p.hold = true;
  p.landFlaps = 3;
  const hints = new Hints();
  const lines: { text: string; at: number; kt: number; ft: number }[] = [];
  let last = "";
  let since = 0;
  let [flaps, throttle, brakes, gear] = [f.c.flaps, f.c.throttle, f.c.brakes, f.c.gearDown];
  while (!f.ending && f.t < 460 && !until(f)) {
    p.fly(f.a, f.c, 1 / 60);
    Object.assign(f.c, { flaps, throttle: f.struck ? 0 : throttle, brakes, gearDown: gear });
    const s = hints.say(f, who).text.replaceAll("|", "");
    if (s !== last) {
      [last, since] = [s, f.t];
      if (s) lines.push({ text: s, at: f.t, kt: f.a.cas / KT, ft: f.a.ra / FT });
    }
    if (f.t - since > 1) {
      if (/THRUST/.test(s)) throttle = 1;
      if (/BRAKES/.test(s)) brakes = false;
      if (/GEAR/.test(s)) gear = false;
      const to = /FLAPS to (\d)/.exec(s);
      if (to) flaps = +to[1];
    }
    f.update(1 / 60);
  }
  return { f, hints, lines };
}

test("on the first takeoff every lever gets its line, in order, and only once", () => {
  const { f, hints, lines } = lesson("runway", somebody(), (f) => f.struck);
const want = ["Slide THRUST up", "Wait for 140", "Tilt back", "Tap GEAR", "Keep the circle in the hoop", "Slide FLAPS to 1", "Slide FLAPS to 0"];
  const got = lines.map((l) => l.text);
  ok(got.length === want.length && want.every((w, i) => got[i].startsWith(w)), got.join(" / "));
  ok(f.struck && hints.tookOff && f.a.flap < 0.05, `at the birds with flaps ${f.a.flap.toFixed(1)}`);
  ok(f.a.cas / KT > 200, `${(f.a.cas / KT).toFixed(0)} knots at the birds`);
  // Who has done it once is left alone.
  ok(lesson("runway", somebody({ tookOff: true }), (f) => f.struck).lines.length === 0, "it explains the takeoff again");
});

test("over the river the hints tell one story, and it only goes forward", () => {
  const { f, lines } = lesson("river");
  // The warnings come whenever they are true.
  const got = lines.map((l) => l.text).filter((t) => !/^(Sinking|Climbing|Stalling|Too|Nose|Turn)|wing low/.test(t));
const want = ["Keep the circle", "Slide FLAPS to 3", "Hold this height", "Now down", "Circle between", "Hold it off", "Keep easing"];
  let i = 0;
  for (const g of got) {
    const k = want.findIndex((w) => g.startsWith(w));
    ok(k >= i, `"${g}" came after "${want[i]}": ${got.join(" / ")}`);
    i = k;
  }
  ok(new Set(got).size === got.length && got.length >= 4, got.join(" / "));
  ok(f.ending === "water", `ended on ${f.ending}`);
  ok(lesson("river", somebody({ passed: true })).lines.every((l) => /^(Sinking|Stalling|Too slow|Turn)|wing low/.test(l.text)), "it still explains the landing to somebody who has passed");
});

test("close to the stall it says what to do, and near the water it does not", () => {
  const f = new Flight("birds", null, { call() {}, cut() {}, word() {}, happen() {} });
  const hints = new Hints();
  let said = "";
  while (f.t < 60 && !said) {
    f.c.pitch = f.struck ? 0.9 : 0;
    f.update(1 / 60);
    if (/Stalling/.test(hints.say(f, somebody()).text)) said = `${(f.a.cas / KT).toFixed(0)} kt`;
  }
  ok(said, "she stalled without a word");
  const g = lesson("river");
  ok(!g.lines.some((l) => /Stalling|Too slow/.test(l.text) && l.ft < 28), "it told somebody to push the nose down in the flare");
});

test("on the real route the coach never contradicts the hoops, nor asks for what is being done", () => {
  const b = readFileSync(new URL("../public/world/world.bin", import.meta.url));
  const world = unfold(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  for (const start of ["runway", "birds"] as const) {
    const f = new Flight(start, world, { call() {}, cut() {}, word() {}, happen() {} });
    const { a } = f;
    const p = new Pilot();
    p.reset(f.route.s);
    const hints = new Hints();
    let text = "";
    let since = 0;
    /** Seconds a line has not been true. It may take a moment to go. */
    let wrong = 0;
    let was = 0;
    const gone = new Map<string, number>();
    while (!f.ending && f.t < 460) {
      p.fly(a, f.c, 1 / 60);
      f.update(1 / 60);
      const s = hints.say(f, somebody()).text;
      const at = `"${s}" at ${f.t.toFixed(1)} s from the ${start}, ${(a.ra / FT).toFixed(0)} ft, ${(a.cas / KT).toFixed(0)} kt`;
      if (s !== text) {
        if (text) {
          gone.set(text, f.t);
          ok(f.t - since > 0.6 || a.touchdown, `"${text}" flashed up for ${(f.t - since).toFixed(2)} s`);
        }
        if (s) ok(f.t - (gone.get(s) ?? -99) > 3, `${at} came back after ${(f.t - gone.get(s)!).toFixed(1)} s`);
        [text, since] = [s, f.t];
      }
      const o = atDistance(f.route.s + 600);
      const hoop = wrapPi(Math.atan2(o.x - a.x, o.y - a.y) - a.track) / DEG;
      const fpm = (-a.vs / FT) * 60;
      const kt = a.cas / KT;
      const faster = (kt - was) * 60;
      was = kt;
      const bad =
        (/right/.test(s) && (hoop < 3 || a.phi > 20 * DEG)) ||
        (/left/.test(s) && (hoop > -3 || a.phi < -20 * DEG)) ||
        (/Pull|Ease.*back|Nose .up/.test(s) && (fpm < 0 || a.nz > 1.35)) ||
        (/Nose .down/.test(s) && !/Stall/.test(s) && faster > 1.5) ||
        (/down/i.test(s) && fpm > 1300 && a.ra > 45) ||
        (/Climbing/.test(s) && fpm > 0) ||
        (/GEAR/.test(s) && !f.c.gearDown) ||
        (/Hold.*200/.test(s) && kt < 180);
      wrong = bad ? wrong + 1 / 60 : 0;
      ok(wrong < 0.9, `${at}, bank ${(a.phi / DEG).toFixed(0)}, sinking ${fpm.toFixed(0)}, hoops ${hoop.toFixed(0)} degrees off`);
      // Nor does the arrow lead out of the hoops.
      if (f.struck && a.ra > 520 * FT) ok(Math.abs(wayTurn(f, true) / DEG - hoop) < 1, `the arrow points ${(wayTurn(f, true) / DEG).toFixed(0)} degrees off at ${f.t.toFixed(0)} s, the hoops ${hoop.toFixed(0)}`);
    }
    ok(f.ending === "water", `ended on ${f.ending}`);
  }
});

test("below 150 feet no word ever fights the marks", () => {
  const f = new Flight("river", null, { call() {}, cut() {}, word() {}, happen() {} });
  const { a } = f;
  f.update(1 / 60);
  const heard = new Set<string>();
  for (const flaps of [2, 3])
    for (const bank of [0, 12])
      for (let ft = 3; ft < CUE_FROM; ft += ft < 50 ? 3 : 9)
        for (let kt = 106; kt < 186; kt += 5)
          for (let fpm = -700; fpm < 1900; fpm += 70) {
            const hints = new Hints();
            Object.assign(a, { cas: kt * KT, vs: (-fpm * FT) / 60, margin: 6, phi: bank * DEG, p: 0, nz: 1, theta: 9 * DEG, airborne: true, onGround: false });
            f.c.flaps = a.flap = flaps;
            // It has come down from above, and been like this for three seconds.
            f.t = 10;
            for (const h of [160, 120, 35, ft]) {
              a.ra = (h < ft ? ft : h) * FT;
              for (let i = 0; i < (h === ft ? 180 : 40); i++) {
                f.t += 1 / 60;
                hints.say(f, somebody());
              }
            }
            const s = hints.say(f, somebody()).text;
            heard.add(s);
            ok(!/FLAPS|flaps/.test(s), `${s} at ${ft} ft: too late for that`);
            // Hanging there while the speed runs out is what loses most landings. Never in silence.
            if (!bank && ft < 100 && ft > 8 && kt < 135 && Math.abs(fpm) < 100) ok(s !== "", `nothing said at ${ft} ft, ${kt} kt, sinking ${fpm}`);
            const l = lies(ft, kt, fpm);
            const at = `"${s}" at ${ft} ft, ${kt} kt, sinking ${fpm}, and the marks ask for ${want(ft, kt).toFixed(0)}`;
            if (/Pull|[Bb]ack|Hold it/.test(s)) ok(l >= 0, at);
            if (/down|Ease. off/.test(s)) ok(l <= 0, at);
            if (/wing low/.test(s)) ok(bank > 0, at);
            // Too much sink is said before anything else.
            if (ft > 30 && fpm > 1.6 * want(ft, kt) + 220) ok(/^Sinking/.test(s), at);
          }
  for (const w of ["Sinking too fast", "Too high", "Climbing", "Hold it off", "Keep |easing", "Circle between", "wing low"]) ok([...heard].some((s) => s.includes(w)), `"${w}" was never said`);
});
