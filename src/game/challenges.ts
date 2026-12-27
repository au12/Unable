import { rng } from "../sim/math.ts";

/**
 * Twenty to sixty seconds each, with one thing to get right. All of them are open from the start. They are flown with
 * the classic controls, whatever the setting says, or a medal would mean two things.
 */
export type Medal = "gold" | "silver" | "bronze" | null;

export interface Challenge {
  id: string;
  name: string;
  /** One line, at most sixty letters, |amber| between bars. */
  rule: string;
  start: {
    ft: number;
    kt: number;
    flaps: number;
    /** Where the radio is, on the recorder's clock. */
    clock: number;
    /** The place on the real route, on the same clock, when it is not where the radio is. */
    from?: number;
    /** Meters right of the route, and degrees turned away from it. */
    side?: number;
    heading?: number;
    /** Feet a minute down. */
    fpm?: number;
  };
  lock?: { flaps?: boolean; law?: "airbus"; bare?: boolean };
  /** How rough the air is. The real afternoon was 0.35. */
  gust?: number;
  /** Knots at the river, and where from, when it is not 9 from 310. */
  wind?: readonly [kt: number, from: number];
  /** The same air for everybody. */
  seed?: number;
  /** What `Flight.value` counts. A landing, unless it says otherwise, is worth its score. */
  counts?: "skim" | "bridge";
  medals: readonly [bronze: number, silver: number, gold: number];
  /** More is better. */
  more: boolean;
  unit: string;
}

/**
 * Over the river it starts low and slow, with nothing to wait for, on the first try as on the fiftieth. The radio starts
 * where they said it would be the river, and the silences after that are shorter than they were.
 */
export const RIVER: Challenge["start"] = { ft: 400, kt: 165, flaps: 2, clock: 269.8, from: 304 };

const points = { more: true, unit: "points" } as const;

export const CHALLENGES: readonly Challenge[] = [
  { id: "flare", name: "Flare", rule: "From 100 feet. |Land| it", start: { ft: 100, kt: 140, flaps: 3, clock: 330, fpm: 800 }, ...points, medals: [50, 75, 88] },
  { id: "skim", name: "Skim", rule: "Stay between |5| and 15 feet", start: { ft: 40, kt: 150, flaps: 3, clock: 308, from: 325, fpm: 300 }, counts: "skim", more: true, unit: "seconds", medals: [5, 9, 14] },
  { id: "bridge", name: "The Bridge", rule: "Clear the |bridge|, as close as you dare", start: { ft: 1200, kt: 200, flaps: 0, clock: 220, from: 212, side: 1200, heading: -8 }, counts: "bridge", more: false, unit: "feet", medals: [150, 60, 20] },
  { id: "asitwas", name: "As They Had It", rule: "Flaps |stay| at 2", start: { ...RIVER }, lock: { flaps: true }, ...points, medals: [43, 65, 85] },
  { id: "gusts", name: "Gusts", rule: "The wind |shoves|. Land anyway", start: { ...RIVER }, gust: 1.8, ...points, medals: [40, 65, 88] },
  { id: "bare", name: "Bare Glass", rule: "No numbers. No |marks|", start: { ...RIVER }, lock: { bare: true }, ...points, medals: [40, 60, 80] },
  { id: "computers", name: "Their Computers", rule: "The computers |limit| your pull", start: { ...RIVER }, lock: { law: "airbus" }, ...points, medals: [40, 48, 56] },
];

/** One landing a day, the same for everybody. It comes from the date on the phone and from nowhere else. */
export function today(date: Date): Challenge {
  const day = date.getFullYear() * 10_000 + (date.getMonth() + 1) * 100 + date.getDate();
  const r = rng(day * 7 + 1549);
  for (let i = 0; i < 4; i++) r();
  const pick = (a: number, b: number, step: number) => Math.round((a + (b - a) * r()) / step) * step;
  const kt = pick(160, 190, 5);
  const wind = pick(3, 12, 1);
  return {
    id: "today",
    name: "Today",
    rule: "One landing, |new| every day",
    start: { ft: pick(kt < 180 ? 300 : 400, 550, 50), kt, flaps: kt < 180 ? 2 : 0, clock: 295, from: pick(288, 312, 1), side: pick(-150, 150, 10), heading: pick(-8, 8, 1) },
    gust: 0.35 + wind * 0.05,
    wind: [wind, pick(0, 350, 10)],
    seed: day,
    ...points,
    medals: [40, 70, 90],
  };
}

export function medal(c: Challenge, value: number | null): Medal {
  if (value === null) return null;
  const won = (m: number) => (c.more ? value >= m : value <= m);
  return won(c.medals[2]) ? "gold" : won(c.medals[1]) ? "silver" : won(c.medals[0]) ? "bronze" : null;
}
