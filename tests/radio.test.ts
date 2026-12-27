import { CALL, CALLS } from "../src/story/calls.ts";
import { lap, Radio, type Moment } from "../src/story/radio.ts";
import { atTime, REAL } from "../src/story/track.ts";
import { FT, rng } from "../src/sim/math.ts";
import { ok, test } from "./kit.ts";

const BRIDGE = { x: -228, y: 3520 };
const base = (): Moment => ({ alt: 0, climb: 0, airborne: false, toStrike: 1e9, toWater: 1e9, bridge: 1e9, overBridge: false, jerseyRight: true, newarkRight: true, committed: false, returning: false, landed: false, struck: false, splashed: false, crashed: false });

/** Fly the recorder itself, optionally with time bent after the strike. */
function fly(bend: (u: number) => number = (u) => u, glideSecs = REAL.splash - REAL.strike, stop?: (t: number) => Partial<Moment> | null) {
  const starts: Record<string, number> = {};
  const cuts: string[] = [];
  let t = -4;
  const r = new Radio({ start: (c) => (starts[c.id] = t), cut: (c) => cuts.push(c.id) });
  r.begin("roll");
  const dt = 1 / 60;
  let strikeAt = REAL.strike;
  let overlap = false;
  let lastEnd = -99;
  const end = () => strikeAt + glideSecs;
  for (; t < end() + 40; t += dt) {
    const m = base();
    // Game time to recorder time.
    const u = t < strikeAt ? t + (REAL.strike - strikeAt) : REAL.strike + bend((t - strikeAt) / glideSecs) * (REAL.splash - REAL.strike);
    const f = atTime(Math.min(Math.max(u, 0), REAL.splash));
    const g = atTime(Math.min(Math.max(u + 1, 0), REAL.splash));
    m.alt = f.z / FT - 18;
    m.climb = (g.z - f.z) / FT;
    m.airborne = u > REAL.rotate + 4;
    m.toStrike = strikeAt - t;
    m.struck = t >= strikeAt;
    m.toWater = Math.max(0, end() - t);
    m.bridge = Math.hypot(f.x - BRIDGE.x, f.y - BRIDGE.y);
    m.overBridge = u > 232 && u < 264;
    m.committed = u > 255;
    m.splashed = t >= end();
    Object.assign(m, stop?.(t) ?? {});
    const before = Object.keys(starts).length;
    r.update(m, dt);
    if (Object.keys(starts).length > before) {
      if (t < lastEnd - 0.02) overlap = true;
      const id = Object.keys(starts).at(-1)!;
      lastEnd = t + CALL[id].dur - lap(id);
    }
    if (r.strikeIn !== null && t < strikeAt && Math.abs(strikeAt - (t + r.strikeIn)) > 0.05) strikeAt = t + r.strikeIn;
  }
  return { starts, cuts, strikeAt, end: end(), overlap, r };
}

test("on the real flight every call lands when it was really made", () => {
  const { starts, overlap } = fly();
  const errs = CALLS.filter((c) => c.t > 100 && c.t < REAL.splash).map((c) => {
    ok(starts[c.id] !== undefined, `${c.id} was never played`);
    return Math.abs(starts[c.id] - c.t);
  });
  const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
  ok(mean < 0.05, `mean error ${mean.toFixed(2)} s`);
  ok(Math.max(...errs) < 0.15, `worst error ${Math.max(...errs).toFixed(2)} s`);
  ok(!overlap, "two calls overlapped");
});

test("the birds hit mid-sentence in the jetlink's readback, as on the tape", () => {
  const { starts, strikeAt } = fly();
  const real = REAL.strike - CALL.jl10krb.t;
  ok(Math.abs(strikeAt - starts.jl10krb - real) < 0.2, `strike ${(strikeAt - starts.jl10krb).toFixed(2)} s into the readback, really ${real.toFixed(2)}`);
});

test("calls wait for the thing they talk about, however long the glide", () => {
  for (const secs of [45, 70, 110, 160, 212, 260, 330, 420]) {
    const { starts, strikeAt, end, overlap } = fly((u) => u, secs);
    const at = (id: string) => starts[id] ?? Infinity;
    ok(at("mayday") > strikeAt || at("mayday") === Infinity, `${secs}: mayday before the strike`);
    for (const id of ["eg280", "eg220", "eg220rb", "tappan", "gwbafter"]) ok(at(id) > end, `${secs}: ${id} before the splash`);
    ok(at("hudson") < end, `${secs}: "we're gonna be in the Hudson" was never said`);
    ok(at("mayday") < at("unable1") && at("unable1") < at("hudson"), `${secs}: out of order`);
    if (starts.radarlost) ok(at("radarlost") > at("hudson"), `${secs}: radar lost too early`);
    if (starts.ithink) ok(at("ithink") > at("hudson"), `${secs}: "I think he said" before he said it`);
    ok(!overlap, `${secs}: two calls overlapped`);
  }
});

test("a glide of any shape keeps every promise", () => {
  const rand = rng(7);
  for (let k = 0; k < 60; k++) {
    const p = 0.45 + rand() * 1.6;
    const secs = 50 + rand() * 330;
    const { starts, strikeAt, end, overlap } = fly((u) => Math.pow(u, p), secs);
    const tag = `run ${k} (${secs.toFixed(0)} s, bend ${p.toFixed(2)})`;
    ok(!(starts.mayday < strikeAt), `${tag}: mayday early`);
    for (const c of CALLS) if (c.t > REAL.splash && starts[c.id] !== undefined) ok(starts[c.id] > end, `${tag}: ${c.id} before the splash`);
    ok(!overlap, `${tag}: overlap`);
  }
});

test("a crash cuts the airplane's own voice, then somebody asks", () => {
  const { starts, cuts, strikeAt } = fly(undefined, undefined, (t) => (t > 159.5 ? { crashed: true } : null));
  ok(cuts.includes("mayday"), "the mayday carried on after the crash");
  ok(starts.stillon > strikeAt + 25, "nobody called");
  ok(starts.hudson === undefined, "a dead airplane talked");
});

test("a shortcut to the river never leaves the frequency dead", () => {
  // Far from the bridge the whole way, as on a turn over the Bronx or toward Teterboro.
  for (const secs of [150, 212, 280]) {
    const { starts, end, strikeAt } = fly(undefined, secs, () => ({ bridge: 9000 }));
    ok(starts.overgwb === undefined, "talked about a bridge that was never near");
    ok(starts.hudson > strikeAt && starts.hudson < end, `${secs}: "in the Hudson" was never said`);
    const at = Object.values(starts)
      .filter((v) => v > strikeAt && v < end)
      .sort((a, b) => a - b);
    const gaps = at.map((v, i) => v - (at[i - 1] ?? v));
    ok(Math.max(...gaps) < (45 * secs) / 212, `${secs}: ${Math.max(...gaps).toFixed(0)} s of silence`);
  }
});

test("never climbing does not cancel the birds, and ditching before them mentions none", () => {
  const { starts, strikeAt } = fly(undefined, undefined, () => ({ alt: Math.min(400, 1e9) }));
  ok(starts.jl5000 !== undefined && starts.jl10krb < strikeAt, "the jetlink never called");
  const early = fly(undefined, undefined, (t) => (t > 100 ? { splashed: true, struck: false, toStrike: 1e9 } : null)).starts;
  for (const id of ["stillon", "tappan", "gwbafter", "mayday"]) ok(early[id] === undefined, `${id} played after a landing before the birds`);
});

test("back at LaGuardia the crew does not refuse the runway it is landing on", () => {
  const { starts } = fly(undefined, 200, (t) => ({ returning: true, committed: false, landed: t > 320 }));
  ok(starts.unable1 === undefined && starts.hudson === undefined, "refused the runway");
  // While it glides back in silence somebody may ask. Once it stands on the runway nobody does.
  ok(starts.stillon === undefined || starts.stillon < 320, "asked a parked airplane if it was still on");
});

test("turning back in the middle of an offer takes the refusal back", () => {
  // The runway was offered to an airplane still flying away. Now it points at LaGuardia, and nobody refuses it, or wants Teterboro.
  for (const [from, silent] of [[CALL.rwy31.t + 1, "unable2"], [CALL.wannatry.t + 0.3, "yes"]] as const) {
    const { starts } = fly(undefined, 212, (t) => (t > from ? { returning: true, committed: false } : null));
    ok(starts[silent] === undefined, `${silent} was said to the runway ahead`);
  }
});

test("nothing is said over the splash that did not belong there", () => {
  for (const secs of [120, 180, 212, 260]) {
    const { starts, end } = fly(undefined, secs);
    for (const id of ["tappan", "gwbafter"]) ok(starts[id] === undefined || starts[id] > end + 10, `${secs}: ${id} came ${(starts[id] - end).toFixed(1)} s after the splash`);
  }
});
