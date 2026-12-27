/// <reference types="node" />
import { readFileSync } from "node:fs";
import { atTime, REAL } from "../src/story/track.ts";
import { SIZES, solidAt, unfold, type World } from "../src/world/unfold.ts";
import { near, ok, test } from "./kit.ts";

let world: World;
const load = () => {
  if (!world) {
    const b = readFileSync(new URL("../public/world/world.bin", import.meta.url));
    const at = performance.now();
    world = unfold(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
    console.log(`        unfolded in ${Math.round(performance.now() - at)} ms`);
  }
  return world;
};

test("the world unfolds whole", () => {
  const w = load();
  ok(w.tiles.length === 196, "tiles");
  const nv = w.terrain.vertices.byteLength / 20;
  let top = 0;
  for (const i of w.terrain.indices) top = Math.max(top, i);
  ok(top === nv - 1, `terrain uses ${top + 1} of ${nv} corners`);
  let tri = 0;
  let mem = w.terrain.vertices.byteLength + w.terrain.indices.byteLength;
  for (const c of w.chunks) {
    const n = c.vertices.byteLength / 16;
    let m = 0;
    for (const i of c.indices) if (i > m) m = i;
    ok(m === n - 1, `a chunk uses ${m + 1} of ${n} corners`);
    ok(c.upTo[SIZES.length - 1] === c.indices.length, "the smallest size must include everything");
    ok(c.r < 3400, `chunk reaches ${c.r}`);
    tri += c.indices.length / 3;
    mem += c.vertices.byteLength + c.indices.byteLength;
  }
  console.log(`        ${w.chunks.length} chunks, ${Math.round(tri / 1000)}k building triangles, ${Math.round(w.terrain.indices.length / 3000)}k terrain triangles, ${(mem / 1e6).toFixed(1)} MB`);
  ok(tri < 2.1e6 && mem < 48e6, "the world is over budget");
});

test("walls face out and roofs face up", () => {
  const w = load();
  let bad = 0;
  let all = 0;
  for (const c of w.chunks.filter((_, i) => i % 7 === 0)) {
    const xy = new Int16Array(c.vertices);
    const u = new Uint16Array(c.vertices);
    for (let i = 0; i < c.indices.length; i += 3) {
      const [a, b, d] = [c.indices[i], c.indices[i + 1], c.indices[i + 2]];
      if (u[a * 8 + 2] !== u[b * 8 + 2] || u[a * 8 + 2] !== u[d * 8 + 2]) continue;
      const cr = (xy[b * 8] - xy[a * 8]) * (xy[d * 8 + 1] - xy[a * 8 + 1]) - (xy[b * 8 + 1] - xy[a * 8 + 1]) * (xy[d * 8] - xy[a * 8]);
      all++;
      if (cr <= 0) bad++;
    }
  }
  ok(bad < all * 0.001, `${bad} of ${all} roof triangles face down`);
});

test("solid heights: water is low, the city is tall, the runway is flat", () => {
  const w = load();
  const at = (x: number, y: number) => solidAt(w, x, y);
  ok(at(-4593, -5614) < 0.5, `the river is ${at(-4593, -5614).toFixed(1)} m high where they landed`);
  // The Empire State Building, 381 m to the roof.
  let esb = 0;
  for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) esb = Math.max(esb, at((-73.98566 + 73.95) * 84363.7 + i * 12, (40.74844 - 40.82) * 111050.4 + j * 12));
  near(esb, 420, 45, "Empire State Building");
  // Nothing real was in the way of the real flight.
  for (let t = REAL.rotate + 8; t < REAL.splash - 1; t += 0.5) {
    const f = atTime(t);
    ok(at(f.x, f.y) < f.z + 1, `something ${at(f.x, f.y).toFixed(0)} m high stands in the real path at ${t} s, where they were at ${f.z.toFixed(0)}`);
  }
});

test("towers that were not there yet are not there", () => {
  const w = load();
  // Latitude and longitude of the site, and the most that may stand on it, meters.
  for (const [name, lat, lon, most] of [
    ["MiMA, topped out in 2010", 40.759, -73.99504, 60],
    ["250 West 55th Street, a hole until 2011", 40.76483, -73.9834, 90],
    ["8 Spruce Street, half way up", 40.71091, -74.0056, 135],
    ["One World Trade Center", 40.71301, -74.01317, 90],
    ["432 Park Avenue", 40.7616, -73.9719, 120],
  ] as const) {
    const h = solidAt(w, (lon + 73.95) * 84363.73, (lat - 40.82) * 111050.4);
    ok(h < most, `${name}: ${h.toFixed(0)} m stand there`);
  }
});
