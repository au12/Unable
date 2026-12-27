import { sinking } from "../src/game/warnings.ts";
import { ok, test } from "./kit.ts";

test("the airplane warns of its own sink, and says pull up only when it is worse", () => {
  ok(sinking(400, 1300) === null, "a normal glide is not to be warned about");
  ok(sinking(200, 1100) === null, "nor the way down to the flare");
  ok(sinking(200, 1400) === "sinkrate", "1,400 at 200 feet is too much");
  ok(sinking(200, 2000) === "pullup", "2,000 at 200 feet is far too much");
  ok(sinking(12, 3000) === null, "in the last feet it is too late for words");
  for (let ft = 40; ft < 500; ft += 50)
    for (let f = 0; f < 8000; f += 100) if (sinking(ft, f) === "pullup") ok(sinking(ft, f - 100) !== null, `silent just below pull up at ${ft} ft`);
});
