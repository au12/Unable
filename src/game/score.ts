import type { Touchdown } from "../sim/airplane.ts";
import { clamp, lerp } from "../sim/math.ts";
import type { Ending } from "./flight.ts";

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
  return { grades, worst, points, rank: rankOf(points), passed: d.kt < 120 && d.fpm < 250 && !d.gearDown };
}

export const rankOf = (p: number): Rank => (p >= 95 ? "perfect" : p >= 70 ? "good" : p >= 40 ? "safe" : p >= 10 ? "hard" : "crash");

export const RANK_NAME: Record<Rank, string> = { perfect: "PERFECT", good: "GOOD", safe: "SAFE", hard: "HARD", crash: "CRASH" };

/** One line for how it ended. Nobody is counted, ever. */
export function verdict(ending: Ending, s: Score | null, struck = true): string {
  if (!struck && (ending === "water" || ending === "runway")) return "There was nothing wrong with the airplane.";
  if (ending === "water" && s)
    return {
      perfect: "She sits on the river as if she had been moored there. Everyone walks out onto the wings.",
      good: "The hull holds. Everyone walks out onto the wings.",
      safe: {
        sink: "The tail is torn and the water comes in, but everyone gets out. That is how it went.",
        speed: "Fast, and the hull takes a beating. It holds, and everyone gets out.",
        nose: "The river grabs her and lets go again. The hull holds, and everyone gets out.",
        wings: "One wing catches and she swings around. The hull holds, and everyone gets out.",
      }[s.worst],
      hard: {
        sink: "Too hard. The hull would not have held.",
        speed: "Too fast. The hull would not have held.",
        nose: "She digs in. The hull would not have held.",
        wings: "A wing digs in and spins her around. The hull would not have held.",
      }[s.worst],
      crash: "The airplane would not have survived this.",
    }[s.rank];
  if (ending === "runway") return "You made it back. In the NTSB's simulator, so did about half of the pilots who turned the moment the birds hit. The one who took 35 seconds to understand it did not.";
  if (ending === "bridge") return "The George Washington Bridge. The real flight crossed about 650 feet above its towers.";
  if (ending === "building") return "The city was everywhere except the river.";
  return "There was nowhere to land but the water.";
}

/** What the last forty seconds looked like: distance, height, knots, sink, time. */
export type Tail = readonly (readonly number[])[];

/** The one thing to do differently next time. */
export function coach(s: Score, d: Touchdown, tail: Tail): string {
  const k = d.kt;
  const f = d.fpm;
  const at = (ft: number) => {
    for (let i = tail.length - 1; i > 0; i--) if (tail[i - 1][1] >= ft && tail[i][1] < ft) return tail[i];
    return null;
  };
  // Where the speed that still holds the airplane up ran out.
  let ran = 0;
  for (const p of tail) if (p[2] < 124) {
    ran = p[1];
    break;
  }
  // How far it climbed again after coming down low. The flaps' own balloon, higher up, is no mistake.
  let rose = 0;
  let low = 1e9;
  for (const p of tail) {
    if (p[1] < 90) low = Math.min(low, p[1]);
    if (low < 90) rose = Math.max(rose, p[1] - low);
  }
  const p50 = at(50);
  const r5 = (v: number) => Math.max(5, Math.round(v / 5) * 5);
  if (s.points >= 95) return "Nothing. That was it.";
  if (s.worst === "wings") return `Wings level first. You touched ${Math.abs(d.roll).toFixed(0)} degrees ${d.roll > 0 ? "right" : "left"} wing low.`;
  // Forty knots too many at the bottom is where most first tries go wrong, and nothing done down there mends it.
  if (d.gearDown) return "Wheels up for a river. They dig in and throw her on her nose.";
  if (p50 && p50[2] > 160 && k >= 120) return `You came down at ${Math.round(p50[2])} knots. Stay at 200 feet until it is 150, then go down.`;
  if (k >= 140 && f > 400) return "You flew into it. Start to level off at 100 feet, and be level by 15.";
  if (k >= 140) return `Too fast to stop flying. Hold it just off the water until the speed is gone: ${Math.round(k - 118)} knots to lose.`;
  if (rose > 40) return `You pulled too hard and climbed ${r5(rose)} feet. Pull less, and later.`;
  if (f > 250 && p50 && p50[2] < 136) return `You came through 50 feet with only ${Math.round(p50[2])} knots left. Keep the nose down longer and bring more speed.`;
  if (f > 250 && ran > 13) return `The speed ran out at ${r5(ran)} feet. Same thing, ${r5(ran - 8)} feet lower.`;
  if (k >= 120 && f <= 400) return `Soft, but ${Math.ceil(k - 120 + 0.01)} knots fast. Hold it off a little longer.`;
  if (f > 250) return "You let it drop the last few feet. Keep pulling, slowly, until it touches.";
  if (s.worst === "nose") return d.pitch > 14.5 ? `Good landing, nose ${d.pitch.toFixed(0)} up. More flap would bring it down.` : `Good landing, nose only ${d.pitch.toFixed(0)} up. Hold it off longer and it will rise.`;
  return s.worst === "speed" ? "Good. A knot or two slower is better still." : "Good. A touch softer is better still.";
}

export const stars = (p: number) => clamp(p / 100, 0, 1);
