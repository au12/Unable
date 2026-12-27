import { lerp } from "../sim/math.ts";

/** Ferries on their usual crossings: from New Jersey to midtown, more or less where they were that afternoon.
 * They are near one shore or the other whenever somebody is due in the middle of the river. */
export const FERRIES = [
  { ax: -5230, ay: -5010, bx: -3990, by: -5560, t: 460, p: 0.35 },
  { ax: -5230, ay: -5010, bx: -3990, by: -5560, t: 460, p: 0.86 },
  { ax: -5700, ay: -6700, bx: -4040, by: -5700, t: 610, p: 0.42 },
  { ax: -6100, ay: -8200, bx: -4430, by: -7050, t: 640, p: 0.4 },
] as const;

/** Where one is after so many seconds, there and back all afternoon: meters, and which way it points, radians. */
export function ferryAt(i: number, time: number, out: { x: number; y: number; h: number }) {
  const q = FERRIES[i];
  const u = (time / q.t + q.p) % 1;
  const k = u < 0.5 ? u * 2 : 2 - u * 2;
  out.x = lerp(q.ax, q.bx, k);
  out.y = lerp(q.ay, q.by, k);
  out.h = Math.atan2(q.bx - q.ax, q.by - q.ay) + (u < 0.5 ? 0 : Math.PI);
}
