/// <reference types="node" />
import { readFileSync } from "node:fs";
import { Flight, type Start } from "../src/game/flight.ts";
import { DEG, FT, KT } from "../src/sim/math.ts";
import { CALL, CALLS } from "../src/story/calls.ts";
import { Pilot } from "../src/story/pilot.ts";
import { REAL } from "../src/story/track.ts";
import { unfold, type World } from "../src/world/unfold.ts";
import { near, ok, test } from "./kit.ts";

let world: World;
const load = () => {
  if (!world) {
    const b = readFileSync(new URL("../public/world/world.bin", import.meta.url));
    world = unfold(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  }
  return world;
};

/** Let the autopilot fly a whole attempt and write down what happened when. */
function run(start: Start, tweak: (p: Pilot, f: Flight) => void = () => {}, limit = 460, fly = true) {
  const calls: Record<string, number> = {};
  const events: [string, number][] = [];
  const f: Flight = new Flight(start, load(), {
    call: (c) => (calls[c.id] = f?.t ?? 0),
    cut: () => {},
    happen: (w) => events.push([w, f.t]),
  });
  const p = new Pilot();
  p.reset(f.route.s);
  tweak(p, f);
  const dt = 1 / 60;
  let end = 0;
  for (let t = 0; t < limit; t += dt) {
    if (fly && !f.ending) p.fly(f.a, f.c, dt);
    else if (!f.ending) f.c.pitch = f.c.roll = 0;
    f.update(dt);
    if (f.ending && !end) end = f.t;
    if (end && f.t > end + 45) break;
  }
  const at = (w: string) => events.find((e) => e[0] === w)?.[1] ?? NaN;
  return { f, calls, events, at, end };
}

test("a whole flight from the runway tells the story in the right order at the right time", () => {
  const { f, calls, at, end } = run("runway");
  ok(f.ending === "water", `ended on ${f.ending} at ${f.a.x.toFixed(0)}, ${f.a.y.toFixed(0)}`);
  const strike = at("strike");
  near(strike - calls.jl5000, REAL.strike - CALL.jl5000.t, 0.05, "strike after the jetlink's first word");
  near(end - strike, REAL.splash - REAL.strike, 14, "seconds from birds to river");
  ok(calls.checkin < strike && calls.radar < strike, "the climb was never checked in");
  // The first minute after the birds runs in real time; the rest is spread over whatever glide there was.
  for (const id of ["turn270", "mayday", "return220", "rwy13", "unable1"]) near(calls[id] - strike, CALL[id].t - REAL.strike, 2.5, `${id}, seconds after the birds`);
  const log = Object.fromEntries(f.radio.log.map((l) => [l.id, l.clock]));
  for (const id of ["rwy31", "unable2", "rwy4", "hudson", "radarlost"]) {
    ok(calls[id] !== undefined, `${id} never played`);
    near(log[id], CALL[id].t, 6, `${id} on the recorder's clock`);
  }
  for (const c of CALLS) if (c.t > REAL.splash && calls[c.id] !== undefined) ok(calls[c.id] > end, `${c.id} came before the splash`);
  console.log(`        birds at ${strike.toFixed(1)} s, water at ${end.toFixed(1)} s, ${f.a.touchdown!.kt.toFixed(0)} kt, ${f.a.touchdown!.fpm.toFixed(0)} ft/min, ${((f.inHoops / f.hoopTime) * 100).toFixed(0)}% in the hoops`);
});

test("starting at the birds and starting at the river pick the story up where it is", () => {
  const b = run("birds");
  near(b.at("strike"), 3 + REAL.strike - CALL.jl5000.t, 0.6, "seconds to the birds");
  ok(b.f.ending === "water", `birds start ended on ${b.f.ending}`);
  const r = run("river");
  ok(r.calls.hudson !== undefined && r.calls.hudson < 3, `"in the Hudson" came at ${r.calls.hudson}`);
  ok(r.calls.mayday === undefined, "the mayday played again");
  ok(r.f.ending === "water", `river start ended on ${r.f.ending}`);
  near(r.end, REAL.splash - REAL.hudson + 1.2, 12, "seconds from the river start to the water");
});

test("doing nothing on the runway stays on the runway, in silence but for the clearance", () => {
  const { f, calls } = run("runway", (_, f) => (f.c.throttle = 0), 40, false);
  ok(!f.ending, "something ended");
  ok(calls.clear !== undefined && Object.keys(calls).length === 2, `heard ${Object.keys(calls)}`);
});

test("letting go after the birds ends somewhere, not nowhere", () => {
  const { f } = run("birds", () => {}, 400, false);
  ok(f.ending, "still flying after 400 s");
});

test("flying into Manhattan is not flying into the river", () => {
  const { f } = run("river", (_, f) => {
    f.a.place({ x: -3300, y: -6300, z: 160, heading: 100, pitch: 3, kt: 190, gamma: -4 });
    f.a.killEngines();
  }, 60, false);
  ok(f.ending === "building" || f.ending === "land", `ended on ${f.ending}`);
});

test("the bridge is solid, and there is room under it", () => {
  const through = (z: number, dx = 0) => {
    const f = new Flight("river", load(), { call() {}, cut() {}, happen() {} });
    f.a.place({ x: -228 + 400 * Math.sin(14.5 * DEG) + dx * Math.sin(104.5 * DEG), y: 3520 + 400 * Math.cos(14.5 * DEG) + dx * Math.cos(104.5 * DEG), z, heading: 194.5, pitch: 6, kt: 200, gamma: 0 });
    f.a.killEngines();
    for (let t = 0; t < 7 && !f.ending; t += 1 / 60) {
      f.c.pitch = 0.1;
      f.update(1 / 60);
    }
    return f.ending;
  };
  ok(through(80) === "bridge", "flew through the deck");
  ok(through(240) === null, "hit something above the towers");
  ok(through(34) === null, "no room under the deck");
  ok(through(120, 533) === "bridge", "flew through a tower");
});

test("the real airplane's numbers are in reach of the ghost", () => {
  const f = new Flight("river", load(), { call() {}, cut() {}, happen() {} });
  const g = f.ghost();
  near(g.x, f.a.x, 60, "ghost east");
  near(g.z / FT, f.a.z / FT, 40, "ghost height");
  near(g.kt, f.a.cas / KT, 3, "ghost speed");
});
