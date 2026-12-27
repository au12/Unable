/**
 * People who hold the phone, a few hundred at a time: how often do they land it?
 *
 *   node tools/people.ts            beginners, some practice, practiced, 200 of each, about a minute
 *   node tools/people.ts 50         fewer
 *
 * Each one sees what is on the glass, a third of a second late and roughly, reads one number at a time, knows
 * nothing but the hints, and moves the phone late and roughly. Written by a reviewer of 0.1.0, who found with it that
 * the hints sent beginners into the river forty knots too fast. Trust the comparisons, not the percentages. If real
 * flights disagree with it, believe the flights.
 */
import { Flight, riverX } from "../src/game/flight.ts";
import { grade, type Rank } from "../src/game/score.ts";
import type { Airplane, Touchdown } from "../src/sim/airplane.ts";
import { clamp, DEG, FT, KT, lerp, rng, wrapPi } from "../src/sim/math.ts";

/** Eyes and hands. Practice does not change them much. Degrees are degrees of tilt. */
interface Hands {
  /** Eye to hand, and sensor to screen, seconds. */
  delay: number;
  lag: number;
  /** How quickly the wrist follows, radians a second. */
  wrist: number;
  tremor: number;
  /** Share of a movement that goes wrong. */
  sloppy: number;
  /** Doesn't bother to correct less than this. */
  dead: number;
  /** How roughly the marker is read against the horizon, degrees. */
  eye: number;
  /** Seconds between looks at one of the numbers. */
  read: number;
}
/** Habits, which practice does change. Tilt per degree. */
interface Habits {
  nose: number;
  swing: number;
  hold: number;
  marker: number;
  /** Seconds to learn how far the nose stands above the marker. */
  gap: number;
  /** Knows that the nose has to keep coming up as the speed goes, 0 to 1. */
  lead: number;
}
interface Plan {
  flaps: number;
  /** Path marker against the horizon on the way down, degrees. */
  glide: number;
  /** The height to hold at the end, feet, and how hurriedly to get there, seconds. */
  level: number;
  hurry: number;
}

const CLUMSY: Hands = { delay: 0.33, lag: 0.07, wrist: 6.5, tremor: 0.7, sloppy: 0.16, dead: 0.7, eye: 0.55, read: 0.5 };
const NORMAL: Hands = { delay: 0.25, lag: 0.07, wrist: 8, tremor: 0.45, sloppy: 0.1, dead: 0.45, eye: 0.4, read: 0.4 };
/** Found by trying: what somebody settles on after some hundred landings. */
const PRACTICED: Habits = { nose: 5.14, swing: 1.28, hold: 0.373, marker: 1.01, gap: 2.74, lead: 0.5 };
const STICK = 26;
const STICK_ROLL = STICK * 1.25;

/** One of many: a body and habits of their own, within a factor of two or so of what works. */
function somebody(i: number, clumsy: number, spread: number): [Hands, Habits, Plan] {
  const r = rng(i * 101 + 5);
  const z = () => (r() + r() + r() + r() - 2) * Math.sqrt(3);
  const h = { ...NORMAL };
  for (const k of Object.keys(h) as (keyof Hands)[]) h[k] = NORMAL[k] + (CLUMSY[k] - NORMAL[k]) * clumsy * (0.7 + 0.6 * r());
  const near = (x: number) => x * Math.exp(spread * z());
  const k: Habits = { nose: near(2.6), swing: near(0.8), hold: near(0.3), marker: near(1.1), gap: near(2), lead: clamp(0.25 + 0.25 * z() * spread, 0, 1) };
  const wide = 0.35 * spread * 1.5;
  return [h, k, { flaps: 3, glide: clamp(-3.6 + z() * spread * 1.5, -7, -1.5), level: 15 * Math.exp(wide * z()), hurry: 4 * Math.exp(wide * z()) }];
}

/** Angle of attack that carries the airplane at this speed, degrees. */
function carries(a: Airplane, kt: number): number {
  const cl = a.weight / (0.5 * 1.225 * (kt * KT) ** 2 * 122.6);
  let lo = -4;
  let hi = 17.5;
  for (let i = 0; i < 10; i++) {
    const m = (lo + hi) / 2;
    if (a.cl(m) < cl) lo = m;
    else hi = m;
  }
  return lo;
}

/** One landing from the second-try start over the river. Null: never reached the water. */
function land(h: Hands, k: Habits, p: Plan, seed: number): Touchdown | null {
  const r = rng(seed * 7919 + 13);
  const noise = () => (r() + r() + r() + r() - 2) * Math.sqrt(3);
  const f = new Flight("river", null, { call() {}, cut() {}, word() {}, happen() {} }, "classic", seed * 31 + 7, true);
  const { a, c } = f;
  const dt = 1 / 60;
  /** Noise that wanders instead of flickering. */
  const wander = (x: number, size: number, tau: number) => {
    const q = Math.exp(-dt / tau);
    return x * q + size * Math.sqrt(1 - q * q) * noise();
  };
  const look = () => ({ theta: a.theta, q: a.q, phi: a.phi, p: a.p, gamma: a.gamma, ft: a.ra / FT, kt: a.cas / KT, track: a.track, x: a.x, y: a.y });
  const late = Array.from({ length: Math.max(1, Math.round((h.delay + h.lag) / dt)) + 1 }, look);
  let [errNose, errMark, errBank] = [0, 0, 0];
  let [kt, ft, ftAt, nextLook, turn] = [a.cas / KT, a.ra / FT, 0, 0, 0];
  let gap = (a.theta - a.gamma) / DEG;
  let [tilt, vTilt, want, sum, shake] = [0, 0, 0, 0, 0];
  let [roll, vRoll, wantRoll, shakeRoll] = [0, 0, 0, 0];
  let [hint, hintAt, read, flapsDue, flapsOut, leveling] = ["", -9, "", -1, false, false];
  const readsIn = 0.8 + 0.6 * r();
  const bias = noise() * h.eye * 0.6;
  for (let t = 0; !f.ending && t < 170; t += dt) {
    late.push(look());
    const s = late.shift()!;
    errNose = wander(errNose, h.eye * 0.7, 0.5);
    errMark = wander(errMark, h.eye, 0.5);
    errBank = wander(errBank, h.eye, 0.6);
    const nose = s.theta / DEG + errNose;
    const mark = s.gamma / DEG + errMark;
    const bank = s.phi / DEG + errBank;
    if (t >= nextLook) {
      nextLook = t + h.read * (0.6 + 0.8 * r());
      const at = s.ft < 220 ? [1, 2, 1, 0][turn++ % 4] : [0, 1][turn++ % 2];
      if (at === 0) kt = Math.round(s.kt);
      else if (at === 1) [ft, ftAt] = [Math.round(s.ft), t];
    }
    const height = Math.max(0, ft + Math.tan(mark * DEG) * ((s.kt * KT) / FT) * Math.min(1, t - ftAt));
    // The hints, as main.ts gives them.
    const ra = a.ra / FT;
    const now = !f.committed ? "" : ra < 25 ? "hold" : ra < 130 ? "level" : ra < 340 && c.flaps < 2 ? "flaps" : "";
    if (now !== hint) [hint, hintAt] = [now, t];
    if (now && t - hintAt > readsIn) read = now;
    if (!flapsOut && read === "flaps" && flapsDue < 0) flapsDue = t + 0.4 + 0.5 * r();
    if (!flapsOut && flapsDue > 0 && t > flapsDue) {
      c.flaps = p.flaps;
      flapsOut = true;
    }
    leveling ||= read === "level" || read === "hold";
    // Where the marker ought to be.
    let go = p.glide + bias;
    if (flapsOut && !leveling) go = kt > 150 && height > 60 ? bias - 0.2 : Math.min(go, -3 + bias);
    if (flapsOut && kt > 150 && height > 60) leveling = false;
    if (leveling) go = Math.max(go, Math.atan((clamp(-((height - p.level) / p.hurry) * 60, -1300, 200) * FT) / 60 / (s.kt * KT)) / DEG);
    // To put the marker somewhere, put the nose that much above it.
    gap += (nose - mark - gap) * Math.min(1, dt / k.gap);
    const off = clamp(go + lerp(gap, carries(a, s.kt), k.lead) + k.marker * (go - mark), -10, 20) - nose;
    sum = clamp(sum + k.hold * off * dt, -20, STICK);
    const pull = k.nose * off - k.swing * (s.q / DEG) + sum;
    if (Math.abs(pull - want) > h.dead) want = clamp(pull, -STICK * 1.1, STICK * 1.1);
    const aim = Math.atan2(riverX(s.y - 1400) - s.x, -1400);
    const steep = height < 60 ? 2 : 14;
    const lean = 1.5 * (clamp((wrapPi(aim - s.track) / DEG) * 0.9, -steep, steep) - bank) - 0.75 * (s.p / DEG);
    if (Math.abs(lean - wantRoll) > h.dead) wantRoll = clamp(lean, -STICK_ROLL, STICK_ROLL);
    vTilt += (h.wrist * h.wrist * (want - tilt) - 1.6 * h.wrist * vTilt) * dt;
    tilt += vTilt * dt;
    vRoll += (h.wrist * h.wrist * (wantRoll - roll) - 1.6 * h.wrist * vRoll) * dt;
    roll += vRoll * dt;
    shake = wander(shake, h.tremor + h.sloppy * Math.min(12, Math.abs(vTilt) * 0.25 + Math.abs(tilt) * 0.2), 0.2);
    shakeRoll = wander(shakeRoll, h.tremor + h.sloppy * Math.min(12, Math.abs(vRoll) * 0.25 + Math.abs(roll) * 0.2), 0.2);
    c.pitch = clamp((tilt + shake) / STICK, -1, 1);
    c.roll = clamp((roll + shakeRoll) / STICK_ROLL, -1, 1);
    f.update(dt);
    if (a.touchdown) return a.touchdown.water ? a.touchdown : null;
  }
  return null;
}

const middle = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];
function group(name: string, n: number, one: (i: number) => Touchdown | null) {
  const count: Record<Rank, number> = { perfect: 0, good: 0, safe: 0, hard: 0, crash: 0 };
  const down: Touchdown[] = [];
  for (let i = 0; i < n; i++) {
    const d = one(i);
    if (d) down.push(d);
    count[d ? grade(d).rank : "crash"]++;
  }
  const share = (x: number) => `${Math.round((100 * x) / n)}%`.padStart(5);
  console.log(`${name.padEnd(22)}${share(count.crash)}${share(count.hard)}${share(count.safe)}${share(count.good + count.perfect)}   ${middle(down.map((d) => d.kt)).toFixed(0)} kt, ${middle(down.map((d) => d.fpm)).toFixed(0)} ft/min`);
}

const n = Number(process.argv[2] ?? 200);
console.log(`${"".padEnd(22)}CRASH HARD SAFE GOOD+  middle landing`);
group("first tries", n, (i) => land(...somebody(i, 1, 0.55), i + 1));
group("some practice", n, (i) => land(...somebody(i, 0.6, 0.35), i + 1));
for (const [flaps, name] of [[2, "practiced, flaps 2"], [3, "practiced, flaps 3"], [4, "practiced, flaps FULL"]] as const) group(name, n, (i) => land(NORMAL, PRACTICED, { flaps, glide: -3.6, level: 15, hurry: 4 }, 2000 + i));
