import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { ok, test } from "./kit.ts";

const root = join(import.meta.dirname, "..");
const skip = /node_modules|\/dist\/|\/build\/|\.gradle|\/shots\/|server\/web|package-lock|__pycache__|apps\/ios\/web|\.xcodeproj/;
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (f === ".git" || skip.test(p + "/")) return [];
    return statSync(p).isDirectory() ? files(p) : [p];
  });
const text = files(root).filter((f) => /\.(ts|mjs|md|css|html|kt|kts|swift|go|py|sh|xml|yml|webmanifest|json)$/.test(f) && !/calls-data|track-data|voice-data|docs\.test/.test(f));

test("American spelling, everywhere", () => {
  const british = /\b(colou?r(?<=colour)\w*|grey\w*|centre\w*|metres?|kilometres?|litres?|tyres?|aeroplanes?|favourites?|behaviou?r(?<=behaviour)\w*|neighbou?r(?<=neighbour)\w*|licence|analys(?:e|ed|ing)|catalogue|programme|travell(?:ed|ing|er)|modell(?:ed|ing)|labell(?:ed|ing)|cancell(?:ed|ing)|artefacts?|aluminium|manoeuv\w+|organis\w+|recognis\w+|realis\w+|optimis\w+|initialis\w+|normalis\w+|synchronis\w+|minimis\w+|maximis\w+|visualis\w+|smoulder\w*|plough\w*|whilst|learnt|spelt|defence|offence|storeys?|kerbs?|moulds?|sceptic\w*)\b/i;
  const bad: string[] = [];
  for (const f of text)
    readFileSync(f, "utf8")
      .split("\n")
      .forEach((l, i) => {
        const m = british.exec(l.replaceAll("cancelled()", "")); // (GitHub spells its function so)
        if (m) bad.push(`${relative(root, f)}:${i + 1} ${m[0]}`);
      });
  ok(!bad.length, bad.slice(0, 20).join("\n        "));
});

test("every link in the docs leads somewhere", () => {
  const bad: string[] = [];
  const slug = (h: string) => h.toLowerCase().replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-");
  const heads = (f: string) => [...readFileSync(f, "utf8").matchAll(/^#+ (.+)$/gm)].map((m) => slug(m[1]));
  for (const f of text.filter((x) => x.endsWith(".md")))
    for (const m of readFileSync(f, "utf8").matchAll(/(?:\]\(|src="|href=")([^)"\s]+)/g)) {
      const to = m[1];
      if (/^(https?|mailto):/.test(to)) continue;
      const [path, hash] = to.split("#");
      const p = path ? join(dirname(f), path) : f;
      if (!existsSync(p)) bad.push(`${relative(root, f)} -> ${to}`);
      else if (hash && p.endsWith(".md") && !heads(p).includes(hash)) bad.push(`${relative(root, f)} -> ${to} (no such heading)`);
    }
  ok(!bad.length, bad.join("\n        "));
});

test("links the app hands out are pages that exist", () => {
  for (const f of text.filter((x) => /src\//.test(x)))
    for (const m of readFileSync(f, "utf8").matchAll(/blob\/main\/([\w./-]+)/g)) ok(existsSync(join(root, m[1])), `${relative(root, f)} -> ${m[1]}`);
});

test("the version has its entry in the changelog", () => {
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  ok(new RegExp(`^## v${version.replaceAll(".", "\\.")} — \\d{4}-\\d\\d-\\d\\d$`, "m").test(readFileSync(join(root, "CHANGELOG.md"), "utf8")), `no "## v${version} — date"`);
});
