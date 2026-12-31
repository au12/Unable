/** Development only: lets the autopilot take the controls in the real page, for pictures and for tests. */
import { Pilot } from "../story/pilot.ts";
import { atDistance } from "../story/track.ts";

interface G {
  flight: import("../game/flight.ts").Flight;
  input: { sample: (c: unknown, dt: number) => void };
}
const g = (window as unknown as { unable: G }).unable;
const own = g.input.sample.bind(g.input);
(window as unknown as Record<string, unknown>).auto = (on: boolean, tweak?: (p: Pilot) => void) => {
  if (!on) {
    g.input.sample = own;
    return;
  }
  const p = new Pilot();
  p.reset(g.flight.route.s);
  tweak?.(p);
  g.input.sample = (_c, dt) => p.fly(g.flight.a, g.flight.c, dt);
};
/**
 * Onto the real path from beside it, for pictures. The autopilot holds the recorded speeds, not the heights, and can be
 * 250 feet off in the turn. Then the hoops look misplaced, and they are not.
 */
(window as unknown as Record<string, unknown>).onPath = () => {
  const { a, route } = g.flight;
  const f = atDistance(route.s);
  const n = atDistance(route.s + 150);
  Object.assign(a, { x: f.x, y: f.y, z: f.z });
  const to = Math.atan2(n.x - f.x, n.y - f.y);
  const v = a.gs;
  a.vn = v * Math.cos(to);
  a.ve = v * Math.sin(to);
  a.vd = (-v * (n.z - f.z)) / 150;
  route.update(a.x, a.y);
};
