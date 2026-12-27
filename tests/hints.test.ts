import { Flight, type Start } from "../src/game/flight.ts";
import { Hints, type Learner } from "../src/game/hints.ts";
import { FT, KT } from "../src/sim/math.ts";
import { Pilot } from "../src/story/pilot.ts";
import { ok, test } from "./kit.ts";

const somebody = (o: Partial<Learner> = {}): Learner => ({ touch: true, way: "tilt", tookOff: false, passed: false, ...o });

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
      if (/FLAP down one/.test(s)) flaps = 2;
      if (/THROT/.test(s)) throttle = 1;
      if (/BRAKES/.test(s)) brakes = false;
      if (/GEAR/.test(s)) gear = false;
      if (/FLAP up to 1/.test(s)) flaps = 1;
      if (/all the way up/.test(s) && /FLAP/.test(s)) flaps = 0;
      if (/FLAP down to 3/.test(s)) flaps = 3;
    }
    f.update(1 / 60);
  }
  return { f, hints, lines };
}

test("on the first takeoff every lever gets its line, in order, and only once", () => {
  const { f, hints, lines } = lesson("runway", somebody(), (f) => f.struck);
  const want = ["Slide FLAP down", "Slide THROT", "Tap BRAKES", "Wait for 140", "Pull the top", "Tap GEAR", "Follow the hoops", "Slide FLAP up to 1", "Slide FLAP all the way up"];
  const got = lines.map((l) => l.text);
  ok(got.length === want.length && want.every((w, i) => got[i].startsWith(w)), got.join(" / "));
  ok(f.struck && hints.tookOff && f.a.flap < 0.05, `at the birds with flaps ${f.a.flap.toFixed(1)}`);
  ok(f.a.cas / KT > 200, `${(f.a.cas / KT).toFixed(0)} knots at the birds`);
  // Who has done it once is left alone.
  ok(lesson("runway", somebody({ tookOff: true }), (f) => f.struck).lines.length === 0, "it explains the takeoff again");
});

test("over the river the hints tell one story, and it only goes forward", () => {
  const { f, lines } = lesson("river");
  const got = lines.map((l) => l.text);
  const want = ["Keep the circle", "Slide FLAP down to 3", "Stay up here", "Too fast", "Now down", "Level off", "Hold it here"];
  let i = 0;
  for (const g of got) {
    const k = want.findIndex((w) => g.startsWith(w));
    ok(k >= i, `"${g}" came after "${want[i]}": ${got.join(" / ")}`);
    i = k;
  }
  ok(new Set(got).size === got.length && got.length >= 5, got.join(" / "));
  ok(f.ending === "water", `ended on ${f.ending}`);
  ok(lesson("river", somebody({ passed: true })).lines.length === 0, "it still explains the landing to somebody who has passed");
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
  ok(!g.lines.some((l) => /Stalling/.test(l.text) && l.ft < 100), "it told somebody to push the nose down in the flare");
});
