import { Quality } from "../src/render/quality.ts";
import { ok, test } from "./kit.ts";

/** A phone on paper: a screen that shows pictures on its own beat, and a chip that needs `shapes` plus `pixels` seconds for one at full sharpness. */
function phone(hz: number, shapes: number, pixels: number, thinner = 0) {
  (globalThis as { devicePixelRatio?: number }).devicePixelRatio = 3;
  const canvas = { clientWidth: 844, clientHeight: 390, width: 0, height: 0 } as HTMLCanvasElement;
  const q = new Quality(canvas, 0);
  q.screen(1000 / hz);
  let left = 0;
  q.thinner = (out) => (out ? thinner > 0 && (thinner--, left++, (shapes *= 0.55), true) : left > 0 && (thinner++, left--, (shapes /= 0.55), true));
  let seed = 1;
  let drawn = 0;
  let late = 0;
  // Two minutes; the last one counts.
  for (let t = 0; t < 120; ) {
    const { width, height } = q.fit();
    seed = (seed * 16807) % 2147483647;
    const cost = (shapes + (pixels * width * height) / (844 * 390 * 4)) * (0.92 + (0.16 * seed) / 2147483647);
    // From 105 Hz up the game draws every other beat.
    const least = hz >= 105 ? 2 : 1;
    const beats = Math.max(least, Math.ceil(cost * hz - 1e-9));
    t += beats / hz;
    if (t > 60) {
      drawn++;
      if (beats > least) late++;
    }
    q.tick(beats / hz, true, 500);
  }
  return { fps: drawn / 60, late: late / drawn, scale: q.scale, left };
}

test("a phone that is too slow for full sharpness gets less of it, and every picture in time", () => {
  for (const [hz, ms, fps] of [[60, 22, 60], [90, 14, 90], [90, 18, 90], [120, 22, 60]] as const) {
    const r = phone(hz, 0.004, ms / 1000 - 0.004);
    ok(r.fps > fps * 0.96 && r.late < 0.03, `${hz} Hz, ${ms} ms a picture: ${r.fps.toFixed(0)} a second, ${(r.late * 100).toFixed(1)}% late`);
    ok(r.scale > 0.9, `${hz} Hz, ${ms} ms a picture: sharpness ${r.scale.toFixed(2)}`);
  }
});

test("a phone that is fast enough keeps full sharpness", () => {
  const r = phone(60, 0.004, 0.008);
  ok(r.scale === 2 && r.fps > 59.5, `sharpness ${r.scale}, ${r.fps.toFixed(0)} a second`);
});

test("a battery saver at 30 pictures a second is not mistaken for a slow phone", () => {
  const r = phone(30, 0.004, 0.008, 2);
  ok(r.scale > 1.95 && r.fps > 29.5, `sharpness ${r.scale.toFixed(2)}, ${r.fps.toFixed(0)} a second`);
  ok(r.left === 0, `the city is ${r.left} steps thinner, and it did not help`);
});

test("a phone that chokes on shapes gets fewer of them, not a blur", () => {
  const r = phone(60, 0.024, 0.004, 2);
  ok(r.fps > 57 && r.scale > 1.2, `${r.fps.toFixed(0)} a second at sharpness ${r.scale.toFixed(2)}`);
});
