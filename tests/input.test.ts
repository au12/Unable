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
  for (let k = 0; k < 30; k++) i.sample(c, 1 / 60);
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

test("a game controller announces itself, gives orders, and lets go of the stick when it is gone", () => {
  const pad = { connected: true, mapping: "standard", axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
  const nav = navigator as unknown as { getGamepads?: () => unknown[] };
  nav.getGamepads = () => [null, pad];
  const i = new Input();
  const heard: string[] = [];
  i.onAction = (a) => heard.push(a);
  i.onPad = (there) => heard.push(there ? "came" : "went");
  // A browser shows it only once a button is down. That press is no order.
  pad.buttons[0].pressed = true;
  i.pad();
  i.pad();
  pad.buttons[0].pressed = false;
  i.pad();
  pad.buttons[0].pressed = true;
  i.pad();
  ok(heard.join() === "came,go", heard.join());
  i.way = "pad";
  pad.axes = [0.6, -0.4];
  const c = newControls();
  i.sample(c, 1 / 60);
  ok(c.roll > 0.4 && c.pitch < -0.2, `stick at ${c.roll.toFixed(2)}, ${c.pitch.toFixed(2)}`);
  // Out of reach in a turn: the stick must not stay where it was.
  pad.connected = false;
  i.sample(c, 1 / 60);
  ok(heard[2] === "went" && c.roll === 0 && c.pitch === 0, `${heard.join()}, stick at ${c.roll}, ${c.pitch}`);
  delete nav.getGamepads;
});

test("a trembling hand does not shake the airplane, and a quick one is not held back", () => {
  const i = new Input();
  i.way = "tilt";
  stick(i, 40, 0);
  const c = newControls();
  let most = 0;
  for (let k = 0; k < 240; k++) {
    const p = phone(40 + 0.5 * Math.sin((k / 60) * 2 * Math.PI * 9), 0);
    i.gravity(p.beta, p.gamma, p.angle);
    i.sample(c, 1 / 60);
    most = Math.max(most, Math.abs(c.pitch));
  }
  ok(most < 0.006, `half a degree of tremor moves the stick ${most.toFixed(4)}`);
  // Ten degrees in a tenth of a second.
  let late = 0;
  for (let k = 1; k <= 30; k++) {
    const p = phone(40 - Math.min(10, k * 1.667), 0);
    i.gravity(p.beta, p.gamma, p.angle);
    i.sample(c, 1 / 60);
    if (!late && c.pitch > 0.18) late = k / 60;
  }
  // Without a filter it is there after 0.052 seconds.
  ok(late > 0 && late < 0.09, `half of a quick pull arrives after ${late.toFixed(3)} s`);
});
