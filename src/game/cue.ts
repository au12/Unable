import { clamp } from "../sim/math.ts";

/** Feet to wait at, knots to stop waiting, and feet from which the marks are there. */
export const LEVEL = 10;
export const LET_GO = 122;
export const CUE_FROM = 150;

/**
 * How fast to come down at this height and speed, feet a minute: where the two marks go in the last 150 feet.
 *
 * Down now, level at ten feet, wait there until the speed is gone, then let go. Height alone doesn't do it: the rule
 * that is right from 135 knots meets the river ten knots too fast from 150. It asks for a little climb from somebody
 * who is under ten feet too early. A robot that obeys it passes from 140 to 170 knots, and never from 135: it shows
 * the way, it doesn't bring the speed back.
 */
export function want(ft: number, kt: number): number {
  const hold = clamp(8 * (ft - LEVEL), -60, 900);
  const land = clamp(8 * ft, 120, 900);
  return land + (hold - land) * clamp((kt - LET_GO + 1) / 2, 0, 1);
}

/** Degrees under the horizon for a sink rate, feet a minute, at a speed over the ground, knots. That is how the circle moves. */
export const slope = (fpm: number, gsKt: number) => (Math.atan(fpm / (101.27 * Math.max(gsKt, 40))) * 180) / Math.PI;
