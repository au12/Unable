import type { Touchdown } from "../sim/airplane.ts";
import { clamp, lerp } from "../sim/math.ts";
import type { Challenge } from "./challenges.ts";
import type { Ending, Near } from "./flight.ts";

/**
 * Four numbers at the first touch, each graded 0 to 100. The worst one is the score, so there is
 * always exactly one thing to fix. 70 on speed and sink is the 2009 app's pass mark (120 knots and
 * 250 feet a minute); 40 is about what the real landing could take with everyone getting out.
 */
export type Item = "speed" | "sink" | "nose" | "wings";
export type Rank = "perfect" | "good" | "safe" | "hard" | "crash";

const line = (t: readonly (readonly [number, number])[], x: number) => {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (x <= t[i][0]) return lerp(t[i - 1][1], t[i][1], (x - t[i - 1][0]) / (t[i][0] - t[i - 1][0]));
  return t[t.length - 1][1];
};

export const GRADES = {
  /** Knots. */
  speed: [
    [114, 100],
    [118, 95],
    [120, 70],
    [130, 40],
    [160, 10],
    [185, 0],
  ],
  /** Feet per minute down. */
  sink: [
    [100, 100],
    [210, 95],
    [250, 70],
    [800, 40],
    [1200, 10],
    [1500, 0],
  ],
  /** Degrees outside 9 to 14.5 nose up. The book says 11; the flaps decide what passing takes. */
  nose: [
    [0, 100],
    [1, 95],
    [4, 70],
    [6, 40],
    [9, 10],
    [12, 0],
  ],
  /** Degrees of bank. */
  wings: [
    [0.3, 100],
    [1, 95],
    [4, 70],
    [6, 40],
    [10, 10],
    [15, 0],
  ],
} as const;

export const REAL_LANDING = { kt: 125, fpm: 750, pitch: 9.5, roll: 0.4 } as const;

export interface Score {
  rank: Rank;
  points: number;
  grades: Record<Item, number>;
  worst: Item;
  /** The nose was higher than it should have been, not lower. */
  high: boolean;
  /** The original's own test: under 120 knots and under 250 feet a minute. */
  passed: boolean;
}

export function grade(d: Pick<Touchdown, "kt" | "fpm" | "pitch" | "roll"> & Partial<Pick<Touchdown, "gearDown">>): Score {
  const grades: Record<Item, number> = {
    speed: line(GRADES.speed, d.kt),
    sink: line(GRADES.sink, Math.max(0, d.fpm)),
    nose: line(GRADES.nose, Math.max(9 - d.pitch, d.pitch - 14.5, 0)),
    wings: line(GRADES.wings, Math.abs(d.roll)),
  };
  const worst = (Object.keys(grades) as Item[]).reduce((a, b) => (grades[b] < grades[a] ? b : a));
  // Rounded down, so nobody reads 70 without having earned it.
  const points = Math.min(Math.floor(grades[worst] + 1e-9), d.gearDown ? 39 : 100);
  return { grades, worst, high: d.pitch > 11.75, points, rank: rankOf(points), passed: d.kt < 120 && d.fpm < 250 && !d.gearDown };
}

export const rankOf = (p: number): Rank => (p >= 95 ? "perfect" : p >= 70 ? "good" : p >= 40 ? "safe" : p >= 10 ? "hard" : "crash");

export const RANK_NAME: Record<Rank, string> = { perfect: "PERFECT", good: "GOOD", safe: "SAFE", hard: "HARD", crash: "CRASH" };

/** One line for how it ended. Nobody is counted, ever. */
export function verdict(ending: Ending, s: Score | null, struck = true): string {
  if (!struck && (ending === "water" || ending === "runway")) return "There was nothing wrong with the airplane.";
  if (ending === "water" && s)
    return {
      perfect: "She sits on the river as if moored there. Everyone walks out onto the wings.",
      good: "The hull holds. Everyone walks out onto the wings.",
      safe: {
        sink: "The tail is torn and the water comes in, but everyone gets out. That is how it went.",
        speed: "Fast, and the hull takes a beating. It holds, and everyone gets out.",
        nose: s.high ? "The tail hits first and drops her flat. The hull holds, and everyone gets out." : "The river grabs her and lets go again. The hull holds, and everyone gets out.",
        wings: "One wing catches and she swings around. The hull holds, and everyone gets out.",
      }[s.worst],
      hard: {
        sink: "Too hard. The hull would not have held.",
        speed: "Too fast. The hull would not have held.",
        nose: s.high ? "The tail strikes and slams her down. The hull would not have held." : "She digs in. The hull would not have held.",
        wings: "A wing digs in and spins her around. The hull would not have held.",
      }[s.worst],
      crash: "The airplane would not have survived this.",
    }[s.rank];
  if (ending === "runway") return "You made it back to LaGuardia. In the simulator, the pilot who waited 35 seconds did not.";
  if (ending === "bridge") return "The George Washington Bridge. The real flight crossed about 650 feet above its towers.";
  if (ending === "building") return "The river was the only open ground.";
  return "There was nowhere to land but the water.";
}

/** What the last forty seconds looked like: distance, height, knots, sink, time. */
export type Tail = readonly (readonly number[])[];

/** What to do about ending somewhere else than on the river. */
export function advice(ending: Ending, challenge: Challenge | null = null): string {
  if (challenge?.counts === "bridge") return "Keep the circle just above the cables, over the middle of the river.";
  if (challenge && ending !== "bridge") return "Stay over the middle of the river. There is nothing else to land on.";
  if (ending === "land") return "Turn down the river early, and stay over it.";
  if (ending === "building") return "Get over the water before 500 feet.";
  if (ending === "bridge") return "Hold 200 knots after the birds. It buys the most distance.";
  return "";
}

/** A number that passes never reads as the limit it stayed under, and one that doesn't never as less. `to`: rounded to this. */
export function shown(v: number, limit: number, to = 1): number {
  const n = Math.round(v / to) * to;
  return v < limit ? Math.min(n, limit - to) : Math.max(n, limit);
}

/** "80 feet", as close as anybody can tell. */
const about = (ft: number) => (ft < 10 ? "less than 10 feet" : `${Math.floor(ft / 10) * 10} feet`);
export function nearLine(n: Near): string {
  if (n.what === "bridge") return n.under ? "Under the bridge" : `Over the bridge by ${about(n.ft)}`;
  return n.what === "ferry" ? `A ferry, ${about(n.ft)} away` : `A roof, ${about(n.ft)} below`;
}

/**
 * The one thing to do differently next time. It is about the number that decided the score, and everything it says
 * about the flight is measured. `locked`: the flaps were not theirs to choose.
 */
export function coach(s: Score, d: Touchdown, tail: Tail, locked = false): string {
  const k = d.kt;
  const f = d.fpm;
  const r5 = (v: number) => Math.max(5, Math.round(v / 5) * 5);
  if (d.gearDown) return "Wheels up for a river. They dig in and throw her on her nose.";
  if (s.points >= 95) return "Nothing. That was it.";
  if (s.worst === "wings") return `Wings level first. You touched ${Math.round(Math.abs(d.roll))} degrees ${d.roll > 0 ? "right" : "left"} wing low.`;
  if (s.worst === "nose") {
    const up = `${s.points >= 70 ? "Good landing, nose" : "Nose"} ${Math.round(d.pitch)} up`;
    if (!s.high) return `${s.points >= 70 ? "Good landing, nose" : "The nose was"} only ${Math.round(d.pitch)} up. Hold it off longer and it will rise.`;
    return d.flaps >= 4 || locked || k < 112 ? `${up}. Bring a few knots more.` : `${up}. More flap would bring it down.`;
  }
  let rose = 0;
  let late = 0;
  let low = 1e9;
  let ran = 0;
  let at50 = 0;
  for (let i = 0; i < tail.length; i++) {
    const [, h, kt] = tail[i];
    // How far it climbed again after coming down low. The flaps' own balloon, higher up, is no mistake.
    if (h < 90) low = Math.min(low, h);
    if (low < 90) rose = Math.max(rose, h - low);
    if (low < 50) late = Math.max(late, h - low);
    // The last time it came down through fifty feet, and the height at which there was no speed left to hold it up.
    if (i && tail[i - 1][1] >= 50 && h < 50) at50 = kt;
    if (kt >= 124) ran = 0;
    else ran ||= h;
  }
  if (s.worst === "speed") {
    if (k < 120) return "Good. A knot or two slower is better still.";
    if (k >= 120 && at50 > 160) return `You came through 50 feet at ${Math.round(at50)} knots. Level off sooner, and wait there until the speed is gone.`;
    if (k >= 140 && f > 400) return "You flew into it. Start to level off at 100 feet, and be level by 10.";
    if (k >= 140) return `Too fast to stop flying. Hold it just off the water until the speed is gone: ${Math.round(k - 118)} knots to lose.`;
    return `${f < 250 ? "Soft, but " : ""}${Math.ceil(k - 120 + 0.01)} knots fast. Hold it off a little longer.`;
  }
  if (f < 250) return "Good. A touch softer is better still.";
  if (rose > 40 || late > 8) return `You pulled too hard and climbed ${r5(Math.max(rose, late))} feet. Pull less, and later.`;
  if (k > 126) return "You never leveled off. Start at 100 feet, and be level by 10.";
  // Out of speed before the river was near is one thing, and holding it off too high another.
  if (at50 && at50 < 128) return `You came through 50 feet with only ${Math.round(at50)} knots left. Keep the nose down longer and bring more speed.`;
  if (ran > 13) return `The speed ran out at ${r5(ran)} feet. Same thing, ${r5(ran - 8)} feet lower.`;
  return "You let it drop the last few feet. Keep pulling, slowly, until it touches.";
}

export const stars = (p: number) => clamp(p / 100, 0, 1);
