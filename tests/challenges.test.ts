/// <reference types="node" />
import { readFileSync } from "node:fs";
import { CHALLENGES, medal, RIVER, today, type Challenge } from "../src/game/challenges.ts";
import { slope, want } from "../src/game/cue.ts";
import { Flight, riverX } from "../src/game/flight.ts";
import { grade, nearLine } from "../src/game/score.ts";
import { clamp, DEG, FT, KT, wrapPi } from "../src/sim/math.ts";
import { aoaFor } from "../src/story/pilot.ts";
import { GWB } from "../src/world/bridge.ts";
import { unfold, type World } from "../src/world/unfold.ts";
import { ok, test } from "./kit.ts";

const b = readFileSync(new URL("../public/world/world.bin", import.meta.url));
const world: World = unfold(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
const by = (id: string) => CHALLENGES.find((c) => c.id === id)!;

/** Follows the marks down the middle of the river, with steady hands and quick eyes. */
function robot(c: Challenge | null, to: (f: Flight) => number = (f) => want(f.a.ra / FT, f.a.cas / KT), flaps = 3, aim = (f: Flight) => riverX(f.a.y - 1300)) {
  const f = new Flight("river", world, { call() {}, cut() {}, word() {}, happen() {} }, "classic", 3, c);
  const { a } = f;
  let i = 0;
  let wide = 0;
  while (!f.ending && !f.over && f.t < 130) {
    if (f.t > 2) f.c.flaps = Math.max(f.c.flaps, c?.counts === "bridge" ? 0 : flaps);
    const err = (-to(f) * FT) / 60 - a.vs;
    i = clamp(i + (err / 60) * 0.007, -0.1, 0.1);
    f.c.pitch = clamp(9 * (clamp(aoaFor(a) + i + err * 0.026, -0.25, 0.28) - a.theta) - 5 * a.q, -1, 1);
    const turn = wrapPi(Math.atan2(aim(f) - a.x, -1300) - a.track);
    const bank = clamp(turn * 1.2, -0.35, 0.35) * clamp(a.ra / 40, 0.1, 1);
    f.c.roll = clamp(2.4 * (bank - a.phi) - 2 * a.p, -1, 1);
    f.update(1 / 60);
    wide = Math.max(wide, Math.abs(a.x - riverX(a.y)));
  }
  const d = a.touchdown;
  return { f, points: f.ending === "water" && d ? grade(d).points : 0, wide };
}

test("the marks bring her down from any sensible speed, and no lower than the river", () => {
  for (const kt of [150, 160, 170])
    for (const flaps of [2, 3, 4]) {
      const r = robot({ ...by("gusts"), gust: 0.35, start: { ...RIVER, kt } }, undefined, flaps);
      ok(r.points >= 70, `${kt} knots, flaps ${flaps}: ${r.points}, ${r.f.a.touchdown?.kt.toFixed(0)} kt ${r.f.a.touchdown?.fpm.toFixed(0)} ft/min`);
    }
  // No jump anywhere the eye would see: a foot or a knot is never more than a few pixels.
  for (let kt = 105; kt < 175; kt++) for (let ft = 0; ft < 150; ft++) ok(Math.abs(want(ft + 1, kt) - want(ft, kt)) < 80 && Math.abs(want(ft, kt + 1) - want(ft, kt)) < 280, `a jump at ${ft} feet, ${kt} knots`);
  ok(Math.abs(slope(250, 116) - 1.22) < 0.02, `${slope(250, 116)} degrees for 250 feet a minute`);
});

test("left alone from the river start she stays over the river to the water", () => {
  const f = new Flight("river", world, { call() {}, cut() {}, word() {}, happen() {} });
  while (!f.ending && f.t < 90) {
    f.c.pitch = clamp(((-want(f.a.ra / FT, f.a.cas / KT) * FT) / 60 - f.a.vs) * 0.08 - 2 * f.a.q, -1, 1);
    f.update(1 / 60);
  }
  ok(f.ending === "water" && f.t > 30 && f.t < 60, `${f.ending} after ${f.t.toFixed(0)} s`);
  ok(Math.abs(f.a.x - riverX(f.a.y)) < 260, `${(f.a.x - riverX(f.a.y)).toFixed(0)} m from the middle`);
});

test("every challenge starts in the air over water, says its rule in a line, and can be won", () => {
  ok(new Set(CHALLENGES.map((c) => c.id)).size === CHALLENGES.length, "two with one name");
  for (const c of CHALLENGES) {
    ok(c.rule.replaceAll("|", "").length <= 60, `${c.id}: the rule is too long`);
    const [bronze, silver, gold] = c.medals;
    ok(c.more ? bronze < silver && silver < gold : bronze > silver && silver > gold, `${c.id}: medals out of order`);
    ok(medal(c, gold) === "gold" && medal(c, silver) === "silver" && medal(c, bronze) === "bronze" && medal(c, null) === null, `${c.id}: wrong medal`);
    const f = new Flight("river", world, { call() {}, cut() {}, word() {}, happen() {} }, "classic", 1, c);
    ok(f.c.law === (c.lock?.law ?? "classic") && f.value === null && f.over === "", `${c.id}: wrong start`);
    f.c.flaps = 4;
    for (let i = 0; i < 60; i++) f.update(1 / 60);
    ok(!f.ending && f.a.airborne && Math.abs(f.a.cas / KT - c.start.kt) < 9, `${c.id}: ${(f.a.cas / KT).toFixed(0)} knots after a second`);
    if (c.lock?.flaps) ok(f.c.flaps === c.start.flaps, "the flaps weren't locked");
  }
  const points = (id: string, flaps = 3) => robot(by(id), undefined, flaps).points;
  ok(points("asitwas", 2) >= 43 && points("gusts") >= 40 && points("bare") >= 70, "a steady robot gets no medal");
});

test("Skim counts seconds between 5 and 15 feet, and stops at the water or above 20", () => {
  const c = by("skim");
  const low = robot(c, (f) => clamp(12 * (f.a.ra / FT - 10), -300, 700));
  ok(low.f.over !== "" && medal(c, low.f.value) !== null, `${low.f.value} seconds, "${low.f.over}"`);
  const up = robot(c, (f) => ((f.value ?? 0) < 1 ? clamp(12 * (f.a.ra / FT - 13), -300, 500) : -900));
  ok(/climbed/.test(up.f.over), `"${up.f.over}"`);
});

test("The Bridge counts the feet to it, and going around it wins nothing", () => {
  const c = by("bridge");
  // Down to a height over the cables, in the middle of the river.
  const at = (ft: number, x: number, side = c.start.side!) => robot({ ...c, start: { ...c.start, side } }, (f) => clamp(((f.a.z / FT - ft) / Math.max(4, (f.a.y - GWB.y) / Math.max(20, -f.a.vn))) * 60, -900, 4500), 0, () => x);
  const over = at(400, GWB.x);
  ok(over.f.bridgeFt !== null && over.f.value !== null && medal(c, over.f.value) !== null, `${over.f.bridgeFt} feet, "${over.f.over}", ${over.f.ending}`);
  ok(over.f.near.some((n) => n.what === "bridge") && /Over the bridge by/.test(nearLine(over.f.near[0])), "nobody noticed");
  const round = at(500, GWB.x + 3000, 3600);
  ok(round.f.value === null, "going around it won something");
});

test("Today is the same for everybody, another one tomorrow, and can be landed every day of two years", () => {
  const a = today(new Date(2026, 11, 27, 1));
  ok(JSON.stringify(a) === JSON.stringify(today(new Date(2026, 11, 27, 23))), "it changes during the day");
  ok(JSON.stringify(a.start) !== JSON.stringify(today(new Date(2026, 11, 28)).start), "tomorrow is today");
  // One day in eleven here. tools/people.ts today flies them all.
  for (let d = 0; d < 730; d += 11) {
    const c = today(new Date(2026, 11, 27 + d));
    let best = 0;
    for (const flaps of [3, 4]) if (best < 40) best = Math.max(best, robot(c, undefined, flaps).points);
    ok(best >= 40, `day ${d}: ${best} points, ${JSON.stringify(c.start)}, wind ${c.wind}`);
  }
});

test("a ferry's name for near is honest", () => {
  ok(nearLine({ what: "ferry", ft: 94, t: 0 }) === "A ferry, 90 feet away" && nearLine({ what: "roof", ft: 7, t: 0 }) === "A roof, less than 10 feet below" && nearLine({ what: "bridge", ft: 60, t: 0, under: true }) === "Under the bridge", "wrong words");
  void DEG;
});
