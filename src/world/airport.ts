/** LaGuardia's two runways, about 7,000 feet each, in local meters, measured on the 2008 photograph. tools/world/frame.py levels the ground under them. */
export const RUNWAY_Z = 3.7;
const at = (lat: number, lon: number) => ({ x: (lon + 73.95) * 84363.7345, y: (lat - 40.82) * 111050.4011 });

export interface Runway {
  /** Names at the near and far ends. */
  name: [string, string];
  x: number;
  y: number;
  /** Radians from north, from the near end to the far one. */
  heading: number;
  length: number;
}
const make = (name: [string, string], a: { x: number; y: number }, b: { x: number; y: number }): Runway => ({ name, x: a.x, y: a.y, heading: Math.atan2(b.x - a.x, b.y - a.y), length: Math.hypot(b.x - a.x, b.y - a.y) });

export const RUNWAYS: readonly Runway[] = [make(["4", "22"], { x: 5558.6, y: -5644.3 }, { x: 6690.5, y: -3841 }), make(["13", "31"], { x: 6032.7, y: -4188.7 }, { x: 7835, y: -5320.5 })];
/** Teterboro, too far with what they had left. */
export const TETERBORO: readonly Runway[] = [make(["1", "19"], at(40.8428, -74.0649), at(40.8586, -74.0575)), make(["6", "24"], at(40.8428, -74.0709), at(40.8567, -74.0581))];

/** Is a point on, or just beside, a runway? */
export function onRunway(x: number, y: number, side = 34): Runway | null {
  for (const r of [...RUNWAYS, ...TETERBORO]) {
    const dx = x - r.x;
    const dy = y - r.y;
    const s = dx * Math.sin(r.heading) + dy * Math.cos(r.heading);
    const c = dx * Math.cos(r.heading) - dy * Math.sin(r.heading);
    if (s > -60 && s < r.length + 60 && Math.abs(c) < side) return r;
  }
  return null;
}
