import type { Airplane } from "../sim/airplane.ts";
import { G, KT, lerp } from "../sim/math.ts";

/** Speeds a pilot would hold with each flap setting, knots: a little over the one that glides farthest. */
const GLIDE = [200, 185, 158, 148, 142];
/** Where the last of it is spent: a few meters over the river, down to a landing speed. */
const FLARE = 12;
const TOUCH = 121 * KT;

/**
 * Seconds until this airplane is in the river, if it is flown sensibly from here: the speed brought back, a glide,
 * and held off at the end until it is slow. It looks at energy and drag, not at how fast the ground is coming up:
 * high up, a dive is only height turned into speed, and it comes back.
 *
 * The radio stands on this number. Tried on flights of every style, it is off by 9 seconds on average, and by 2 or 3
 * in the last half minute. The first guess, from the rate of descent, was off by 24 and once believed 67 seconds
 * were left when there were 180.
 */
export function timeLeft(a: Airplane): number {
  const i = Math.min(3, Math.floor(a.flap));
  const best = lerp(GLIDE[i], GLIDE[i + 1], a.flap - i) * KT;
  const v = a.cas;
  /** Seconds to slow from one speed to another without giving up height. */
  const slow = (from: number, to: number, flap: number) => {
    let t = 0;
    const step = (from - to) / 5;
    if (step > 0) for (let k = 0; k < 5; k++) t += step / (G * a.dragAt(to + step * (k + 0.5), flap));
    return t;
  };
  const landing = Math.max(a.flap, 2);
  const h = a.z - FLARE;
  let T: number;
  // Below the best speed some of the height has to buy it first.
  const spare = h - Math.max(0, best * best - v * v) / (2 * G);
  if (spare > 0) T = slow(v, best, a.flap) + spare / (best * a.dragAt(best, a.flap)) + slow(best, TOUCH, landing);
  else T = slow(Math.min(best, Math.sqrt(v * v + 2 * G * Math.max(0, h))), TOUCH, landing) + (v > best ? slow(v, best, a.flap) : 0);
  // Close, and still coming down hard: nobody is going to hold this off.
  if (a.ra < 8 && a.vs < -2) T = Math.min(T, a.ra / -a.vs + 0.4);
  return Math.max(0.2, T);
}
