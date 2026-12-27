/** Development only: lets the autopilot take the controls in the real page, for pictures and for tests. */
import { Pilot } from "../story/pilot.ts";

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
