import { clamp } from "../sim/math.ts";

// STUB:want Iris writes the real one.
/** How fast she may sink here, feet a minute, for a landing. */
export function want(ft: number, _kt: number): number {
  return clamp(8 * ft, 120, 900);
}
