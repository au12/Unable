/**
 * People who hold the phone, a crowd at a time: how often do they land it?
 *
 *   node tools/people.ts            beginners, some practice and practiced over the river, and whole first flights
 *   node tools/people.ts 60 medals  who gets which medal in the challenges
 *   node tools/people.ts 50         fewer; 100 of each is a minute and a half
 *
 * Each one sees what is on the glass, a third of a second late and roughly, reads one number at a time, knows
 * nothing but the hints (src/game/hints.ts, the very ones), and moves the phone late and roughly. Written while 0.1.0 was
 * reviewed. It found that the hints sent beginners into the river forty knots too fast, and that a tail which had
 * brushed the runway turned the river into land five minutes later. Trust the comparisons, not the percentages. If
 * real flights disagree with it, believe the flights.
 */
import { readFileSync } from "node:fs";
import { Flight, riverX, type Start } from "../src/game/flight.ts";
import { Hints } from "../src/game/hints.ts";
import { CHALLENGES, medal, today } from "../src/game/challenges.ts";
import { CUE_FROM, want } from "../src/game/cue.ts";
import { grade, type Rank } from "../src/game/score.ts";
import type { Airplane, Controls } from "../src/sim/airplane.ts";
import { clamp, DEG, FT, KT, lerp, rng, wrapPi } from "../src/sim/math.ts";
import { atDistance } from "../src/story/track.ts";
import { GWB } from "../src/world/bridge.ts";
import { unfold, type World } from "../src/world/unfold.ts";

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
  /** Notches for the takeoff. */
  notches: number;
  /** After the birds: 0 follows the hoops up and down, 1 watches the 200 knots. */
  watches: number;
}

const CLUMSY: Hands = { delay: 0.33, lag: 0.09, wrist: 6.5, tremor: 0.7, sloppy: 0.16, dead: 0.7, eye: 0.55, read: 0.5 };
const NORMAL: Hands = { delay: 0.25, lag: 0.09, wrist: 8, tremor: 0.45, sloppy: 0.1, dead: 0.45, eye: 0.4, read: 0.4 };
/** Found by trying: what somebody settles on after some hundred landings. */
const PRACTICED: Habits = { nose: 3.69, swing: 0.8, hold: 0.26, marker: 0.26, gap: 0.85, lead: 0.86 };
const STICK = 26;
/** Tries out marks that go out at some height: MARKS_TO=20 node tools/people.ts */
const MARKS_TO = Number(process.env.MARKS_TO ?? 0);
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
  return [h, k, { flaps: 3, glide: clamp(-3.6 + z() * spread * 1.5, -7, -1.5), level: 15 * Math.exp(wide * z()), hurry: 4 * Math.exp(wide * z()), notches: r() < 0.5 ? 1 : 2, watches: r() }];
}

/** Somebody who has landed it many times, near the habits that work. With the same spread 0.1.0 let 57 percent of them pass. */
function regular(i: number, flaps: number): [Hands, Habits, Plan] {
  const r = rng(i * 77 + 3);
  const near = (x: number) => x * Math.exp(0.3 * (r() + r() + r() + r() - 2) * Math.sqrt(3));
  const k = { ...PRACTICED };
  for (const q of Object.keys(k) as (keyof Habits)[]) k[q] = near(k[q]);
  k.lead = Math.min(1, k.lead);
  return [NORMAL, k, { flaps, glide: -3.6, level: 13, hurry: 4, notches: 2, watches: 1 }];
}

/** Angle of attack that carries the airplane at this speed, degrees. */
function carries(a: Airplane, kt: number): number {
  const cl = a.weight / (0.5 * 1.225 * (Math.max(kt, 60) * KT) ** 2 * 122.6);
  let lo = -4;
  let hi = 17.5;
  for (let i = 0; i < 10; i++) {
    const m = (lo + hi) / 2;
    if (a.cl(m) < cl) lo = m;
    else hi = m;
  }
  return lo;
}

/** Eyes, a head and two hands. */
class Person {
  private readonly h: Hands;
  private readonly k: Habits;
  private readonly p: Plan;
  private readonly r: () => number;
  private t = 0;
  /** What there was to see, oldest first. */
  private readonly late: ReturnType<typeof look>[] = [];
  /** How far each thing is misread now: nose, marker, bank. */
  private wrong = [0, 0, 0];
  private readonly bias: number;
  /** The numbers last read, and when. */
  private kt = 0;
  private ktBefore = 0;
  private ft = 0;
  private ftAt = 0;
  private next = 0;
  private turn = 0;
  /** How far the nose stands above the marker, as learned. */
  private gap = 0;
  private hint = "";
  private hintAt = -9;
  private read = "";
  private readonly readsIn: number;
  private flapsDue = -1;
  private flapsOut = false;
  private leveling = false;
  private seenAt = 0;
  /** Sees the two marks. Without them there is only the water and the numbers. */
  marks = true;
  /** Knows that the flaps are where they stay. */
  fixed = false;
  private hurryUp = 0;
  private sum = 0;
  /** Where the hands are, what they want, and how fast they move. */
  private readonly pull = { at: 0, v: 0, want: 0, shake: 0 };
  private readonly lean = { at: 0, v: 0, want: 0, shake: 0 };

  constructor(h: Hands, k: Habits, p: Plan, seed: number) {
    this.h = h;
    this.k = k;
    this.p = p;
    this.r = rng(seed * 7919 + 13);
    this.readsIn = 0.8 + 0.6 * this.r();
    this.bias = this.noise() * h.eye * 0.6;
  }
  private noise() {
    const { r } = this;
    return (r() + r() + r() + r() - 2) * Math.sqrt(3);
  }
  /** Noise that wanders instead of flickering. */
  private wander(x: number, size: number, tau: number, dt: number) {
    const q = Math.exp(-dt / tau);
    return x * q + size * Math.sqrt(1 - q * q) * this.noise();
  }

  /** `says`: the hint on the glass now. */
  step(f: Flight, dt: number, says: string) {
    const { h, k, p, r, wrong } = this;
    const { a, c } = f;
    const now = look(a);
    if (!this.late.length) {
      for (let i = 0; i <= Math.round((h.delay + h.lag) / dt); i++) this.late.push(now);
      this.gap = (a.theta - a.gamma) / DEG;
      this.kt = now.kt;
      this.ft = now.ft;
    }
    this.late.push(now);
    const s = this.late.shift()!;
    this.t += dt;
    const { t } = this;
    wrong[0] = this.wander(wrong[0], h.eye * 0.7, 0.5, dt);
    wrong[1] = this.wander(wrong[1], h.eye, 0.5, dt);
    wrong[2] = this.wander(wrong[2], h.eye, 0.6, dt);
    const nose = s.theta / DEG + wrong[0];
    // Two marks beside the circle are easier to judge than a horizon some way above it.
    const beside = this.marks && f.struck && s.ft < CUE_FROM && s.ft > MARKS_TO;
    const mark = s.gamma / DEG + wrong[1] * (beside ? 0.4 : 1);
    const bank = s.phi / DEG + wrong[2];
    if (t >= this.next) {
      this.next = t + h.read * (0.6 + 0.8 * r());
      const at = s.ft < 220 ? [1, 2, 1, 0][this.turn++ % 4] : [0, 1][this.turn++ % 2];
      if (at === 0) [this.ktBefore, this.kt] = [this.kt, Math.round(s.kt)];
      else if (at === 1) [this.ft, this.ftAt] = [Math.round(s.ft), t];
    }
    if (says !== this.hint) [this.hint, this.hintAt] = [says, t];
    if (says && t - this.hintAt > this.readsIn) this.read = says;
    const { read, kt } = this;

    if (a.onGround && !a.airborne) {
      if (/THRUST/.test(read)) c.throttle = 1;
      if (/BRAKES/.test(read)) c.brakes = false;
      this.move(c, /back/.test(read) ? clamp((11 - nose) * 1.6 - (s.q / DEG) * 0.8 + 6, 0, STICK) : 0, 0, dt);
      return;
    }
    if (/GEAR/.test(read)) c.gearDown = false;
    if (!f.struck && /FLAPS to 1/.test(read)) c.flaps = Math.min(c.flaps, 1);
    if (!f.struck && /FLAPS to 0/.test(read)) c.flaps = 0;

    const height = Math.max(0, this.ft + Math.tan(mark * DEG) * ((s.kt * KT) / FT) * Math.min(1, t - this.ftAt));
    const low = f.struck && f.committed && (a.ra / FT < 345 || f.start === "river" || this.flapsOut || this.leveling);
    /** Where the marker ought to be, which way to go, and how steep a bank feels right. */
    let go: number;
    let aim = Math.atan2(riverX(s.y - 1400) - s.x, -1400);
    let steep = 32;
    if (low) {
      if (!this.flapsOut && !this.fixed && (f.challenge || /FLAPS to 3/.test(read)) && this.flapsDue < 0) this.flapsDue = t + 0.4 + 0.5 * r();
      if (!this.flapsOut && this.flapsDue > 0 && t > this.flapsDue) {
        c.flaps = Math.max(c.flaps, p.flaps);
        this.flapsOut = true;
      }
      const wait = /Hold this height/.test(read);
      go = wait ? this.bias - 0.2 : /Now down/.test(read) ? Math.min(p.glide, -3) + this.bias : p.glide + this.bias;
      // The marks are where the circle belongs. How well somebody keeps it there is a matter of eye and hand.
      if (beside && t > this.seenAt + this.readsIn) go = s.mark + this.bias * 0.3;
      else if (s.ft <= MARKS_TO) this.leveling = true;
      // Without them it is the heights read aloud: at a hundred feet it is time.
      else if (!this.marks && s.ft < 100) this.leveling = true;
      if (s.ft > CUE_FROM) this.seenAt = t;
      if (this.leveling) go = Math.max(go, Math.atan((clamp(-((height - p.level) / p.hurry) * 60, -1300, 200) * FT) / 60 / (s.kt * KT)) / DEG);
      steep = height < 60 ? 2 : 14;
    } else if (f.start === "river") go = p.glide + this.bias;
    else {
      // A hoop two or three ahead is what the marker is put on.
      const o = atDistance(Math.min(f.route.s + 950, 29_400));
      aim = Math.atan2(o.x - s.x, o.y - s.y);
      go = clamp(Math.atan2(o.z - s.z, 950) / DEG, -9, 12);
      if (!f.struck) {
        if (kt < 165) go = Math.min(go, 4);
      } else {
        // And the speed, by those who watch it: a little lower or higher each time it is read.
        this.hurryUp = clamp(this.hurryUp + ((kt - 200) * 0.05 + (kt - this.ktBefore) * 0.5) * dt, -6, 4);
        go = lerp(go, clamp(-3.4 + this.hurryUp + (kt - 200) * 0.09, -9, 5), p.watches);
      }
    }
    if (/Stalling|Too slow/.test(says) && /Stalling|Too slow/.test(read)) go = Math.min(go, mark - 1.5);
    if (/Pull|Ease back/.test(says) && /Pull|Ease back/.test(read)) go = Math.max(go, mark + 2);

    // To put the marker somewhere, put the nose that much above it.
    this.gap += (nose - mark - this.gap) * Math.min(1, dt / k.gap);
    const off = clamp(go + lerp(this.gap, carries(a, s.kt), low ? k.lead : 0.3) + k.marker * (go - mark), low ? -10 : -12, 20) - nose;
    this.sum = clamp(this.sum + k.hold * off * dt, -20, STICK);
    const pull = k.nose * off - k.swing * (s.q / DEG) + this.sum;
    const lean = 1.5 * (clamp((wrapPi(aim - s.track) / DEG) * 0.9, -steep, steep) - bank) - 0.75 * (s.p / DEG);
    if (Math.abs(pull - this.pull.want) > h.dead) this.pull.want = clamp(pull, -STICK * 1.1, STICK * 1.1);
    if (Math.abs(lean - this.lean.want) > h.dead) this.lean.want = clamp(lean, -STICK_ROLL, STICK_ROLL);
    this.move(c, this.pull.want, this.lean.want, dt);
  }

  private move(c: Controls, pull: number, lean: number, dt: number) {
    const { h } = this;
    const hand = (x: typeof this.pull, want: number) => {
      x.v += (h.wrist * h.wrist * (want - x.at) - 1.6 * h.wrist * x.v) * dt;
      x.at += x.v * dt;
      x.shake = this.wander(x.shake, h.tremor + h.sloppy * Math.min(12, Math.abs(x.v) * 0.25 + Math.abs(x.at) * 0.2), 0.2, dt);
      return x.at + x.shake;
    };
    c.pitch = clamp(hand(this.pull, pull) / STICK, -1, 1);
    c.roll = clamp(hand(this.lean, lean) / STICK_ROLL, -1, 1);
  }
}
const look = (a: Airplane) => ({ mark: -Math.atan(want(a.ra / FT, a.cas / KT) / (101.27 * (a.gs / KT))) / DEG, theta: a.theta, q: a.q, phi: a.phi, p: a.p, gamma: a.gamma, ft: a.ra / FT, kt: a.cas / KT, track: a.track, x: a.x, y: a.y, z: a.z });

const file = readFileSync(new URL("../public/world/world.bin", import.meta.url));
const world: World = unfold(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
const middle = (v: number[], share = 0.5) => v.sort((a, b) => a - b)[Math.floor(v.length * share)] ?? NaN;
const say = (name: string, ...cells: (number | string)[]) => console.log(name.padEnd(28) + cells.map((c) => (typeof c === "number" ? `${Math.round(100 * c)}%` : c).padStart(6)).join(""));

/** A crowd, and what became of it. */
function crowd(name: string, n: number, start: Start, who: (i: number) => [Hands, Habits, Plan], seed = 1) {
  const count: Record<Rank, number> = { perfect: 0, good: 0, safe: 0, hard: 0, crash: 0 };
  const [kt, fpm, bridge]: number[][] = [[], [], []];
  let river = 0;
  for (let i = 0; i < n; i++) {
    const f = new Flight(start, world, { call() {}, cut() {}, word() {}, happen() {} }, "classic", (seed + i) * 31 + 7);
    const me = new Person(...who(i), seed + i);
    const hints = new Hints();
    let over = false;
    while (!f.ending && f.t < 520) {
      me.step(f, 1 / 60, hints.say(f, { touch: true, way: "tilt", tookOff: false, passed: false, hoops: true }).text.replaceAll("|", ""));
      f.update(1 / 60);
      if (!over && f.struck && f.a.y < GWB.y && Math.abs(f.a.x - GWB.x) < 1500) {
        over = true;
        bridge.push(f.a.z / FT);
      }
    }
    const d = f.a.touchdown;
    if (f.ending !== "water" || !d) {
      count.crash++;
      continue;
    }
    river++;
    kt.push(d.kt);
    fpm.push(d.fpm);
    count[grade(d).rank]++;
  }
  say(name, river / n, count.crash / n, count.hard / n, count.safe / n, (count.good + count.perfect) / n, `  ${middle(kt).toFixed(0)} kt, ${middle(fpm).toFixed(0)} ft/min${start === "river" ? "" : `, over the bridge at ${middle(bridge).toFixed(0)} ft, one in ten below ${middle(bridge, 0.1).toFixed(0)}`}`);
}

/** Who gets which medal. The Bridge is left out: this crowd only knows the river. */
function medals(n: number) {
  say("", "NONE", "BRONZE", "SILVER", "GOLD", "  middle, best of ten, best");
  const skills: [string, (i: number) => [Hands, Habits, Plan]][] = [
    ["first tries", (i) => somebody(i, 1, 0.55)],
    ["some practice", (i) => somebody(i, 0.6, 0.35)],
    ["practiced", (i) => regular(i, 3)],
  ];
  for (const c of [...CHALLENGES.filter((c) => c.id !== "bridge"), null].filter((c) => !process.argv[4] || (c?.id ?? "today") === process.argv[4]))
    for (const [name, who] of skills) {
      const got = { none: 0, bronze: 0, silver: 0, gold: 0 };
      const all: number[] = [];
      for (let i = 0; i < n; i++) {
        const is = c ?? today(new Date(2026, 11, 27 + i));
        const f = new Flight("river", world, { call() {}, cut() {}, word() {}, happen() {} }, "classic", i * 31 + 7, is);
        const me = new Person(...who(i), 400 + i);
        me.marks = !is.lock?.bare;
        me.fixed = !!is.lock?.flaps;
        const hints = new Hints();
        while (!f.ending && !f.over && f.t < 130) {
          me.step(f, 1 / 60, hints.say(f, { touch: true, way: "tilt", tookOff: false, passed: false, hoops: true }).text.replaceAll("|", ""));
          f.update(1 / 60);
        }
        got[medal(is, f.value) ?? "none"]++;
        all.push(f.value ?? 0);
      }
      say(`${c?.name ?? "Today"}, ${name}`, got.none / n, got.bronze / n, got.silver / n, got.gold / n, `  ${middle([...all]).toFixed(1)}, ${middle([...all], 0.9).toFixed(1)}, ${Math.max(...all).toFixed(1)}`);
    }
}

const n = Number(process.argv[2] ?? 200);
if (process.argv[3] === "medals") {
  medals(n);
  process.exit();
}
say("", "RIVER", "CRASH", "HARD", "SAFE", "GOOD+", "  middle landing");
crowd("first tries, River", n, "river", (i) => somebody(i, 1, 0.55));
crowd("some practice, River", n, "river", (i) => somebody(i, 0.6, 0.35));
for (const [flaps, name] of [[2, "2"], [3, "3"], [4, "FULL"]] as const) crowd(`practiced, River, flaps ${name}`, n, "river", (i) => regular(i, flaps), 2000);
if (process.argv[3] !== "river") crowd("first flight, from the birds", n, "birds", (i) => somebody(i, 1, 0.55));
if (process.argv[3] !== "river") crowd("first flight, whole", n, "runway", (i) => somebody(i, 1, 0.55));
