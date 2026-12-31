import { HOOPS } from "../src/game/view.ts";
import type { Camera } from "../src/render/camera.ts";
import { drawHoops, HOOP_H, HOOP_W } from "../src/render/hud.ts";
import type { Lines } from "../src/render/lines.ts";
import { atDistance, TOTAL_S } from "../src/story/track.ts";
import { near, ok, test } from "./kit.ts";

test("the real flight goes through the exact middle of every box", () => {
  ok(HOOPS.length > 80, `only ${HOOPS.length} boxes`);
  for (const h of HOOPS) {
    const f = atDistance(h.s);
    near(h.x, f.x, 0.01, `east at ${h.s} m`);
    near(h.y, f.y, 0.01, `north at ${h.s} m`);
    // The last ones would stand in the river otherwise. They are not shown that low.
    if (f.z > HOOP_H * 0.55) near(h.z, f.z, 0.01, `height at ${h.s} m`);
    // Square to the way flown, so that it doesn't pass at a slant.
    if (h.s > TOTAL_S - 400) continue;
    const [a, b] = [atDistance(h.s - 60), atDistance(h.s + 60)];
    const off = Math.atan2(b.x - a.x, b.y - a.y) - h.heading;
    ok(Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.12, `the box at ${h.s} m stands at a slant`);
  }
});

test("on the glass a box stands around the point the real flight went through", () => {
  // An eye 250 m before a box, looking level along the way.
  for (const i of [5, 25, 45, 65]) {
    const o = HOOPS[i];
    const [sn, cs] = [Math.sin(o.heading), Math.cos(o.heading)];
    const cam = { x: o.x - sn * 250, y: o.y - cs * 250, z: o.z, r: [cs, -sn, 0], u: [0, 0, 1], f: [sn, cs, 0], fov: 0.7, aspect: 844 / 390 } as unknown as Camera;
    const box = [1e9, 1e9, -1e9, -1e9];
    let most = 0;
    // Strokes come with their strength; the next box is the only one at full strength.
    const pen = { c: 0, w: 1, edge: 0.6, reach: 2, ink: (_r: number, _g: number, _b: number, a: number) => (pen.c = a), line: (x0: number, y0: number, x1: number, y1: number) => {
      most = Math.max(most, pen.c);
      if (pen.c < 0.99) return;
      box[0] = Math.min(box[0], x0, x1);
      box[1] = Math.min(box[1], y0, y1);
      box[2] = Math.max(box[2], x0, x1);
      box[3] = Math.max(box[3], y0, y1);
    } };
    drawHoops(pen as unknown as Lines, cam, HOOPS, i, 844, 390, 1);
    ok(most > 0.99, "the next box isn't at full strength");
    near((box[0] + box[2]) / 2, 422, 0.6, "middle, across");
    near((box[1] + box[3]) / 2, 195, 0.6, "middle, up and down");
    near((box[2] - box[0]) / (box[3] - box[1]), HOOP_W / HOOP_H, 0.05, "its shape");
  }
});
