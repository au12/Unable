import { Airplane, newControls, type Controls } from "../src/sim/airplane.ts";
import { Flight } from "../src/game/flight.ts";
import { clamp, DEG, FT, KT, rng } from "../src/sim/math.ts";
import { aoaFor, Pilot } from "../src/story/pilot.ts";
import { atDistance, atTime, REAL, STRIKE_S } from "../src/story/track.ts";
import { near, ok, test } from "./kit.ts";

const river = () => ({ h: 0, water: true });
const dt = 1 / 240;

/** An airplane with both engines out, trimmed in a glide. */
function glider(kt: number, flaps: number, z = 1200, mass = 68_400): { a: Airplane; c: Controls } {
  const a = new Airplane(river);
  const c = newControls();
  a.wind.gust = 0;
  a.mass = mass;
  a.gear = 0;
  a.flap = flaps;
  a.n1 = [14, 14];
  a.place({ x: 0, y: 0, z, heading: 210, pitch: 3, kt, gamma: -4 });
  a.killEngines();
  Object.assign(c, { flaps, gearDown: false, brakes: false, law: "airbus" });
  return { a, c };
}

/** Hold a speed for a while and report the averages. */
function steady(kt: number, flaps: number) {
  const { a, c } = glider(kt, flaps, 2200);
  let th = a.theta;
  let aoa = 0;
  let n = 0;
  for (let t = 0; t < 80; t += dt) {
    const e = a.cas / KT - kt;
    th = clamp(th + e * dt * 0.0011, -0.25, 0.3);
    c.pitch = clamp(7 * (th + e * 0.012 - a.theta) - 5 * a.q, -1, 1);
    c.roll = clamp(-2 * a.phi - 2 * a.p, -1, 1);
    a.n1[0] = Math.min(a.n1[0], 15);
    a.step(dt, c);
    if (t > 55) {
      aoa += a.alpha / DEG;
      n++;
    }
  }
  return { aoa: aoa / n, kt: a.cas / KT };
}

test("angle of attack matches the recorder", () => {
  // "At these airspeeds [185 to 193 knots], the AOA ranged between 7 and 9 degrees."
  const clean = steady(189, 0);
  near(clean.aoa, 8, 1, "clean at 189 kt");
  // Touchdown at 125 knots, flaps 2: between 13 and 14 degrees.
  const two = steady(125.5, 2);
  near(two.aoa, 13.5, 0.8, "flaps 2 at 125 kt");
});

test("lowest selectable speeds match the report", () => {
  const { a } = glider(190, 0, 900, 68_550);
  near(a.vls, 204, 3, "VLS clean");
  a.flap = 2;
  near(a.vls, 145, 2, "VLS flaps 2");
});

test("gliding the real route at the real speeds reaches the river when the real one did", () => {
  const f = atTime(REAL.strike);
  const g = atDistance(STRIKE_S + 200);
  const a = new Airplane(river);
  const c = newControls();
  const p = new Pilot();
  a.wind.gust = 0.2;
  a.gear = 0;
  a.mass = 68_600;
  a.n1 = [82, 82];
  a.place({ x: f.x, y: f.y, z: f.z, heading: Math.atan2(g.x - f.x, g.y - f.y) / DEG, pitch: 9, kt: 218, gamma: 5 });
  a.killEngines();
  p.reset(STRIKE_S);
  let t = REAL.strike;
  let sum = 0;
  let n = 0;
  while (!a.touchdown && t < 420) {
    p.fly(a, c, dt);
    a.step(dt, c);
    t += dt;
    if (t > REAL.leftOff) a.n1[0] = Math.min(a.n1[0], 15);
    if (t < REAL.flaps) {
      sum += ((a.z - atTime(t).z) / FT) ** 2;
      n++;
    }
  }
  const rms = Math.sqrt(sum / n);
  ok(rms < 180, `altitude is off by ${rms.toFixed(0)} ft RMS`);
  near(t, REAL.splash, 6, "seconds to the river");
  near(a.touchdown!.kt, 125, 9, "touchdown speed");
  ok(Math.hypot(a.x - -4593, a.y - -5614) < 900, "touched down in the wrong part of the river");
});

test("the takeoff matches the original's instructions: rotate at 140, away before the end of runway 4", () => {
  const a = new Airplane(() => ({ h: 0, water: false }));
  const c = newControls();
  a.wind.gust = 0.3;
  a.flap = 2;
  a.place({ x: 0, y: 0, z: 3.5, heading: 31 });
  Object.assign(c, { flaps: 2, brakes: false, throttle: 1 });
  let rot = 0;
  let off = 0;
  for (let t = 0; t < 60 && a.z < 60; t += dt) {
    if (a.cas / KT > 140) {
      rot ||= t;
      c.pitch = clamp((14 * DEG - a.theta) * 3 - a.q * 2, -1, 1);
    }
    a.step(dt, c);
    if (!off && a.airborne) off = Math.hypot(a.x, a.y);
  }
  near(rot, 29, 4, "seconds to 140 kt");
  ok(off > 800 && off < 1750, `lifted off after ${off.toFixed(0)} m of a 2,134 m runway`);
  ok(Math.abs(a.phi / DEG) < 5, "could not keep its wings level");
});

test("the original's pass mark can be earned with classic controls", () => {
  // Level off low, hold it there while the speed goes, then let it settle. Skill is choosing the
  // height and the moment, so the robot gets a few of each, and most must not be good enough.
  let passes = 0;
  let tries = 0;
  for (const flaps of [2, 3, 4]) {
    let best = "";
    let won = false;
    for (const hold of [8, 12, 16])
      for (const let_go of [119.5, 121.5, 123.5]) {
        const { a, c } = glider(172, 2, 75, 68_500);
        Object.assign(c, { flaps, law: "classic" });
        let i = a.theta - aoaFor(a);
        for (let t = 0; t < 120 && !a.touchdown; t += dt) {
          const vs = a.cas / KT < let_go ? -0.6 : -clamp((a.ra - hold * FT) * 0.2, -0.5, 4.5);
          const e = vs - a.vs;
          const need = aoaFor(a);
          i = clamp(i + e * dt * 0.007, -0.1, 0.1);
          c.pitch = clamp(9 * (clamp(need + i + e * 0.026, -0.09, 0.28) - a.theta) - 5 * a.q, -1, 1);
          c.roll = clamp(-2 * a.phi - 2 * a.p, -1, 1);
          c.trim = clamp(c.trim + c.pitch * dt * 0.12, -1, 1);
          a.step(dt, c);
        }
        const d = a.touchdown!;
        tries++;
        if (d.kt < 120 && d.fpm < 250) {
          passes++;
          won = true;
        }
        best += ` ${d.kt.toFixed(0)}/${d.fpm.toFixed(0)}`;
      }
    ok(won, `flaps ${flaps} never passed:${best}`);
  }
  console.log(`        ${passes} of ${tries} robot landings pass`);
});

test("alpha protection holds full back stick short of a stall, and classic does not", () => {
  for (const law of ["airbus", "classic"] as const) {
    const { a, c } = glider(170, 2, 1500);
    c.law = law;
    c.pitch = 1;
    c.trim = law === "classic" ? 1 : 0;
    let worst = 0;
    for (let t = 0; t < 25; t += dt) {
      c.roll = clamp(-2 * a.phi - 2 * a.p, -1, 1);
      a.step(dt, c);
      worst = Math.max(worst, a.alpha / DEG);
    }
    if (law === "airbus") ok(worst < 18.6, `airbus let the angle of attack reach ${worst.toFixed(1)}`);
    else ok(worst > 19, `classic stopped at ${worst.toFixed(1)}`);
  }
});

test("let go of the phone after rotating and the airplane neither loops nor dives", () => {
  const a = new Airplane(() => ({ h: 0, water: false }));
  const c = newControls();
  a.wind.gust = 0;
  a.flap = 2;
  a.place({ x: 0, y: 0, z: 3.5, heading: 31 });
  Object.assign(c, { flaps: 2, brakes: false, throttle: 1, law: "classic" });
  let top = 0;
  let near = 99;
  for (let t = 0; t < 75; t += dt) {
    const up = a.cas / KT > 140 && a.theta < 10 * DEG && t < 36;
    c.pitch = up ? 0.5 : 0;
    c.roll = clamp(-2 * a.phi - 2 * a.p, -1, 1);
    a.step(dt, c);
    top = Math.max(top, a.theta / DEG);
    // The power comes back at 1,000 feet, as it did, and the speed sags a little. The stall must stay far away.
    if (t > 40) near = Math.min(near, a.margin);
  }
  ok(top < 21, `the nose went to ${top.toFixed(0)} degrees`);
  ok(near > 8, `it came within ${near.toFixed(1)} degrees of the stall`);
});

test("skipping off the water is flying again, and staying on it is not", () => {
  const { a, c } = glider(150, 2, 5, 68_400);
  a.place({ x: 0, y: 0, z: 5, heading: 210, pitch: 4, kt: 150 });
  a.vd = 0.5;
  c.law = "classic";
  c.pitch = 0.4;
  let skipped = false;
  let first = 0;
  for (let t = 0; t < 40 && !a.down; t += dt) {
    c.roll = clamp(-2 * a.phi - 2 * a.p, -1, 1);
    a.step(dt, c);
    first ||= a.touchdown?.kt ?? 0;
    if (a.touchdown && !a.inWater) skipped = true;
  }
  ok(first > 0, "never touched");
  ok(skipped, "never skipped");
  ok(a.down, "never settled");
  ok(a.touchdown!.kt === first, "the first touch is the one that counts");
});

test("wheels down is a worse way to meet the river", () => {
  const slide = (gear: number) => {
    const { a, c } = glider(128, 2, gear ? 5.2 : 3.4, 68_400);
    a.gear = gear;
    c.gearDown = gear > 0;
    a.vd = 2.5;
    let far = 0;
    let nose = 99;
    for (let t = 0; t < 30; t += dt) {
      a.step(dt, c);
      far += a.gs * dt;
      nose = Math.min(nose, a.theta / DEG);
    }
    return { far, nose };
  };
  const up = slide(0);
  const down = slide(1);
  ok(down.far < up.far * 0.9 || down.nose < up.nose - 2, `gear up ${up.far.toFixed(0)} m, nose ${up.nose.toFixed(1)}; gear down ${down.far.toFixed(0)} m, nose ${down.nose.toFixed(1)}`);
});

test("no control input can break the simulation", () => {
  const rand = rng(99);
  for (let k = 0; k < 24; k++) {
    const { a, c } = glider(130 + rand() * 120, Math.floor(rand() * 5), 60 + rand() * 900);
    a.wind.gust = 1;
    let next = 0;
    for (let t = 0; t < 60; t += dt) {
      if (t >= next) {
        Object.assign(c, {
          pitch: rand() * 2 - 1,
          roll: rand() * 2 - 1,
          rudder: rand() * 2 - 1,
          throttle: rand(),
          flaps: Math.floor(rand() * 5),
          speedbrake: rand(),
          trim: rand() * 2 - 1,
          gearDown: rand() > 0.5,
          law: rand() > 0.5 ? "airbus" : "classic",
        });
        next = t + rand() * 4;
      }
      a.step(dt, c);
      ok(Number.isFinite(a.x + a.y + a.z + a.q0 + a.p + a.vs), `run ${k} blew up at ${t.toFixed(1)} s`);
      ok(a.gs < 400 && Math.abs(a.z) < 6000, `run ${k} left the envelope at ${t.toFixed(1)} s`);
    }
  }
});

test("on the water it slows, settles and floats", () => {
  const { a, c } = glider(126, 2, 3.4, 68_400);
  a.vd = 2;
  let far = 0;
  for (let t = 0; t < 45; t += dt) {
    a.step(dt, c);
    far += a.gs * dt;
  }
  ok(a.touchdown?.water, "never touched");
  ok(far > 150 && far < 900, `slid ${far.toFixed(0)} m`);
  ok(a.gs < 1.5, `still moving at ${a.gs.toFixed(1)} m/s`);
  ok(Math.abs(a.theta) < 12 * DEG && Math.abs(a.phi) < 12 * DEG, "did not float level");
  ok(a.z > -1 && a.z < 4, `floats ${a.z.toFixed(1)} m high`);
});

const deaf = { call() {}, cut() {}, word() {}, happen() {} };

test("the left engine stays off once its master switch is off", () => {
  const f = new Flight("river", null, deaf);
  for (let t = 0; t < 12; t += 1 / 60) f.update(1 / 60);
  near(f.a.n1[0], 15, 1, "left N1 ten seconds after the switch");
});

test("the height over the river does not jump on the way through 40 meters, in a bank or out of it", () => {
  for (const roll of [0, 30])
    for (const gear of [0, 1]) {
      const { a, c } = glider(150, 2);
      a.gear = gear;
      c.gearDown = gear > 0;
      a.place({ x: 0, y: 0, z: 40.4, heading: 210, pitch: 4, roll, kt: 150, gamma: -4 });
      a.step(dt, c);
      let was = a.ra;
      for (let t = 0; t < 1; t += dt) {
        a.step(dt, c);
        ok(Math.abs(a.ra - was) < 0.15, `jumped ${(a.ra - was).toFixed(1)} m at ${roll} degrees of bank`);
        was = a.ra;
      }
      ok(a.z < 40, "never came through 40 meters");
    }
});

test("one engine still pushing a little does not roll a hands-off airplane out of the river", () => {
  const { a, c } = glider(200, 0, 1200);
  c.law = "classic";
  a.n1 = [34, 14];
  for (let t = 0; t < 40; t += dt) a.step(dt, c);
  ok(a.n1[0] > 30, "the engine was not pushing");
  ok(Math.abs(a.phi / DEG) < 3, `rolled to ${(a.phi / DEG).toFixed(1)} degrees`);
});
