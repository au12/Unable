import { newControls } from "../src/sim/airplane.ts";
import { DEG } from "../src/sim/math.ts";
import { Input } from "../src/input/input.ts";
import { near, ok, test } from "./kit.ts";

(globalThis as unknown as { navigator: object }).navigator ??= {};

/** What a browser reports for a phone in landscape (top of the phone to the left), leaning back `lean` degrees from upright and banked right by `bank`. */
function phone(lean: number, bank: number) {
  // Screen axes in the world: start upright facing the player, lean, then bank about the line of sight.
  const l = lean * DEG;
  const b = bank * DEG;
  // "Up" on the glass: right, top, out.
  const up = { x: -Math.sin(b) * Math.cos(l), y: Math.cos(b) * Math.cos(l), z: Math.sin(l) };
  // Screen to device axes for a screen turned 90 degrees: the inverse of what Input.gravity does.
  const dev = { x: up.y, y: -up.x, z: up.z };
  const beta = Math.asin(Math.max(-1, Math.min(1, dev.y)));
  const gamma = Math.atan2(-dev.x, dev.z);
  return { beta, gamma, angle: 90 };
}

const stick = (i: Input, lean: number, bank: number) => {
  const p = phone(lean, bank);
  i.gravity(p.beta, p.gamma, p.angle);
  const c = newControls();
  i.sample(c, 1 / 60);
  return c;
};

test("tilt works from any way of holding the phone", () => {
  for (const hold of [10, 35, 60, 80]) {
    const i = new Input();
    i.way = "tilt";
    let c = stick(i, hold, 0);
    near(c.pitch, 0, 0.01, `neutral at ${hold}`);
    c = stick(i, hold - 13, 0);
    near(c.pitch, 0.5, 0.03, `pulling 13 degrees at ${hold}`);
    c = stick(i, hold + 9, 0);
    ok(c.pitch < -0.3, `pushing at ${hold} gives ${c.pitch}`);
    c = stick(i, hold, 12);
    ok(c.roll > 0.05, `right edge down at ${hold} should bank right, got ${c.roll}`);
    c = stick(i, hold, -12);
    ok(c.roll < -0.05, `left edge down at ${hold} should bank left, got ${c.roll}`);
  }
});
