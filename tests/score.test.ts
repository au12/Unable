import { coach, grade, REAL_LANDING } from "../src/game/score.ts";
import type { Touchdown } from "../src/sim/airplane.ts";
import { near, ok, test } from "./kit.ts";

const td = (kt: number, fpm: number, pitch = 11, roll = 0): Touchdown => ({ t: 0, water: true, kt, fpm, pitch, roll, aoa: 12, drift: 0, track: 209, flaps: 2, gearDown: false, x: 0, y: 0 });

test("the real landing scores safe, not good, as it would have in 2009", () => {
  const s = grade(REAL_LANDING);
  ok(s.rank === "safe" && !s.passed, `real landing is ${s.rank}, ${s.points}`);
  near(s.points, 42, 2, "points");
  ok(s.worst === "sink", "the sink rate was the hard part");
});

test("the original's pass mark is exactly the line between safe and good", () => {
  ok(grade(td(119.9, 249)).rank === "good", "just inside the mark must be good");
  ok(grade(td(120.2, 200)).rank === "safe", "too fast must not be good");
  ok(grade(td(118, 252)).rank === "safe", "too hard must not be good");
  for (let kt = 112; kt < 135; kt += 0.7)
    for (let f = 40; f < 500; f += 23) {
      const s = grade(td(kt, f));
      ok(s.passed === s.points >= 70, `${kt.toFixed(1)} kt ${f} ft/min: passed ${s.passed}, ${s.points}`);
    }
});

test("the score is the worst number and never jumps", () => {
  const base = grade(td(117, 180));
  ok(base.rank === "perfect" || base.rank === "good", `117/180 is ${base.rank}`);
  ok(grade(td(117, 180, 11, 12)).rank === "crash" || grade(td(117, 180, 11, 12)).worst === "wings", "a wing in the water must show");
  let last = 101;
  for (let f = 50; f < 1600; f += 5) {
    const p = grade(td(116, f)).points;
    ok(p <= last && last - p < 6, `sink ${f}: ${last} to ${p}`);
    last = p;
  }
});

test("advice fits what went wrong", () => {
  const tail = (kts: number[], fts: number[]) => fts.map((h, i) => [i * 60, h, kts[i], 300, i * 0.5]);
  const say = (d: Touchdown, t: number[][]) => coach(grade(d), d, t);
  ok(/ran out at 30 feet/.test(say(td(118, 650), tail([150, 146, 141, 123, 119, 118], [120, 60, 45, 30, 12, 0]))), say(td(118, 650), tail([150, 146, 141, 123, 119, 118], [120, 60, 45, 30, 12, 0])));
  ok(/came down at 166 knots/.test(say(td(165, 900), tail([170, 168, 166], [120, 60, 0]))), "forty knots too many at the bottom");
  ok(/flew into it/.test(say(td(148, 900), tail([152, 150, 148], [120, 60, 0]))), "never leveled off");
  ok(grade({ ...td(116, 180), gearDown: true }).rank === "hard" && /Wheels up/.test(coach(grade({ ...td(116, 180), gearDown: true }), { ...td(116, 180), gearDown: true }, tail([140, 116], [40, 0]))), "wheels down is no good landing");
  ok(/fast\. Hold it off/.test(say(td(126, 150), tail([150, 140, 130, 126], [60, 20, 8, 0]))), say(td(126, 150), tail([150, 140, 130, 126], [60, 20, 8, 0])));
  ok(/Wings level/.test(say(td(117, 180, 11, 9), tail([140, 120], [40, 0]))), "wing low");
  ok(/climbed 60 feet/.test(say(td(110, 900), tail([150, 140, 125, 110], [20, 80, 60, 0]))), say(td(110, 900), tail([150, 140, 125, 110], [20, 80, 60, 0])));
});
