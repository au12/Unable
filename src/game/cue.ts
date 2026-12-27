import { clamp } from "../sim/math.ts";

/** Feet to wait at, knots to stop waiting, and feet from which the marks are there. */
export const LEVEL = 12;
export const LET_GO = 122;
export const CUE_FROM = 150;

/**
 * How fast to come down at this height and speed, feet a minute: where the two marks go in the last 150 feet.
 *
 * Down now, level at twelve feet, wait there until the speed is gone, then let go. Height alone doesn't do it: the
 * rule that is right from 135 knots meets the river ten knots too fast from 150. It asks for a little climb from
 * somebody who is that low too early. It shows the way. It doesn't bring lost speed back.
 */
export function want(ft: number, kt: number): number {
  const up = ft - LEVEL;
  const hold = clamp(up < 0 ? 14 * up : 8 * up, -120, 900);
  const land = clamp(10 * ft, 130, 900);
  // The one becomes the other over eight knots, so the marks never jump.
  return land + (hold - land) * clamp((kt - LET_GO + 4) / 8, 0, 1);
}

/** Degrees under the horizon for a sink rate, feet a minute, at a speed over the ground, knots. That is how the circle moves. */
export const slope = (fpm: number, gsKt: number) => (Math.atan(fpm / (101.27 * Math.max(gsKt, 40))) * 180) / Math.PI;

/** Where the circle lies against the marks: 1 below them, sinking too fast; -1 above, too little; 0 between. The color and the coach go by this. */
export function lies(ft: number, kt: number, fpm: number): -1 | 0 | 1 {
  const w = want(ft, kt);
  return fpm > Math.max(250, w * 1.35) ? 1 : fpm < w - Math.max(70, w / 3) ? -1 : 0;
}
