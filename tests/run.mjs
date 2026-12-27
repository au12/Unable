// Runs every tests/*.test.ts with Node's own TypeScript support. Pass a name to run one file.
import { readdirSync } from "node:fs";
import { all } from "./kit.ts";

const only = process.argv[2];
const files = readdirSync(new URL(".", import.meta.url)).filter((f) => f.endsWith(".test.ts") && (!only || f.includes(only)));
let bad = 0;
for (const f of files.sort()) {
  all.length = 0;
  await import(`./${f}`);
  console.log(`\n${f}`);
  for (const t of all) {
    const at = performance.now();
    try {
      await t.fn();
      console.log(`  ok    ${t.name} (${Math.round(performance.now() - at)} ms)`);
    } catch (e) {
      bad++;
      console.log(`  FAIL  ${t.name}\n        ${e.message}`);
    }
  }
}
if (bad) {
  console.error(`\n${bad} failed`);
  process.exit(1);
}
console.log("\nall passed");
