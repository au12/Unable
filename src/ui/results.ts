import type { Challenge, Medal } from "../game/challenges.ts";
import type { Ending, Flight, Start } from "../game/flight.ts";
import { advice, coach, nearLine, RANK_NAME, REAL_LANDING, shown, verdict, type Item, type Score } from "../game/score.ts";
import type { Entry } from "../game/settings.ts";
import { button, el } from "./dom.ts";
import { crashLine, disc, mileView, type Track } from "./line.ts";

/** Everything a results page is made of. */
export interface Outcome {
  f: Flight;
  s: Score | null;
  rec: Entry | null;
  wreck: boolean;
  /** This flight's own line, distance and height. */
  track: Track;
  challenge: { c: Challenge; medal: Medal; best: boolean; had: number | null } | null;
  /** They are down on the river and have never flown it from LaGuardia: a button says so. */
  offer: boolean;
  /** The first time it went well, the game asks. */
  ask: boolean;
}
export interface After {
  retry(): void;
  from(s: Start): void;
  home(challenges?: boolean): void;
  watch(): void;
  look(): void;
  share(): void;
}

const NAMES: Record<Item, string> = { speed: "Speed", sink: "Sink", nose: "Nose", wings: "Wings" };
const END: Record<Ending, string> = { water: "the water", runway: "LaGuardia", land: "the shore", building: "the roofs", bridge: "the bridge", ground: "the ground" };
const next = (why: string, what: string) => el("p", "next", el("small", "", why || "Next time"), what);
/** A number as people say it. */
export const amount = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
const tens = (ft: number) => (ft < 10 ? "less than 10 feet" : `${Math.floor(ft / 10) * 10} feet`);
/** The next medal to go for, or "" once there is none. */
/** With its unit, short, where there is no room for the word. */
export const short = (c: Challenge, v: number) => `${amount(v)}${c.unit === "seconds" ? " s" : c.unit === "feet" ? " ft" : ""}`;
export function goal(c: Challenge, m: Medal): string {
  return m === "gold" ? "" : `${m === "silver" ? "Gold" : m === "bronze" ? "Silver" : "Bronze"} at ${short(c, c.medals[m === "silver" ? 2 : m === "bronze" ? 1 : 0])}`;
}
/** The same for a list: "8 s for silver". */
export const aim = (c: Challenge, m: Medal) => (m === "silver" ? `${short(c, c.medals[2])} for gold` : m === "bronze" ? `${short(c, c.medals[1])} for silver` : `${short(c, c.medals[0])} for bronze`);
/** Against the real one, in one line. */
export const against = (kt: number, fpm: number) => (fpm < REAL_LANDING.fpm ? (kt < REAL_LANDING.kt ? "Softer and slower than the real one." : "Softer than the real one.") : kt < REAL_LANDING.kt ? "Slower than the real one." : "");
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const dots = (...s: (string | false | null | undefined)[]) => s.filter(Boolean).join(" \u00b7 ");
const safely = (r: Entry["r"]) => (r.counts.safe ?? 0) + (r.counts.good ?? 0) + (r.counts.perfect ?? 0);

/** Fill the page after a flight. The headline comes first; the style sheet holds the rest back while she still slides. */
export function fillResults(r: HTMLElement, o: Outcome, h: After, note: string) {
  const { f, s, wreck, challenge } = o;
  const d = f.a.touchdown;
  const water = f.ending === "water" && !!s && !!d;
  const soon = !f.struck && (f.ending === "water" || f.ending === "runway");
  const own = !!challenge && (!f.ending || (!!challenge.c.counts && !wreck));
  r.innerHTML = "";
  r.dataset.rank = own ? "safe" : water ? s.rank : soon ? "safe" : f.ending === "runway" ? "good" : "crash";
  if (own) prize(r, challenge, f);
  else if (water) landing(r, o, s, d);
  else {
    r.append(el("h2", "", soon ? "TOO SOON" : f.ending === "runway" ? "BACK" : "CRASH"), el("p", "verdict wide", verdict(f.ending!, s, f.struck)));
    r.append(el("section", "wayline", crashLine(o.track, END[f.ending!])));
    r.append(next("", soon ? "Climb away and follow the hoops. The birds come after about six miles." : f.ending === "runway" ? `You touched down at ${d ? d.kt.toFixed(0) : "?"} knots, ${Math.round(f.since)} seconds after the birds.` : advice(f.ending!, f.challenge)));
  }
  r.classList.toggle("asking", o.ask);
  if (o.ask) r.append(question(r, h));
  r.append(more(o, h), button("go again", `Again, ${note.toLowerCase()}`, () => h.retry(), el("b", "", "Again"), el("small", "", note)));
}

function landing(r: HTMLElement, o: Outcome, s: Score, d: NonNullable<Flight["a"]["touchdown"]>) {
  const { f, rec, challenge } = o;
  r.append(el("h2", "", RANK_NAME[s.rank], el("strong", "", String(s.points))));
  r.append(el("ul", "facts", el("li", "me", standing(o, s)), el("li", "real", "The real landing: 42")), el("p", "verdict", verdict("water", s, true)));

  const decided = s.points < 95 ? s.worst : null;
  /** One number on its own scale: what passes in green, you as a dot, the real one as a ring. */
  const row = (k: Item, mine: string, lo: number, hi: number, from: number, to: number, you: number, real: number, mark: string) => {
    const X = (v: number) => ((Math.min(Math.max(v, lo), hi) - lo) / (hi - lo)) * 100;
    const at = (cls: string, v: number, t = "") => {
      const e = el(t ? "small" : "i", cls, t);
      e.style.left = `${X(v)}%`;
      return e;
    };
    const zone = at("zone", from);
    zone.style.right = `${100 - X(to)}%`;
    const e = el("div", decided === k ? "row worst" : "row", el("span", "", NAMES[k]), el("b", "", mine), el("div", "scale", zone, mark && at("limit", to), at("ring", real), at("you", you), mark && at("", to, mark)));
    e.setAttribute("role", "img");
    e.setAttribute("aria-label", `${NAMES[k]}: ${mine}${mark ? `, passes ${mark}` : ""}, the real one ${real}${decided === k ? ". This decided it" : ""}`);
    return e;
  };
  const roll = Math.abs(d.roll) < 0.95 ? "level" : `${Math.abs(d.roll).toFixed(0)}\u00b0 ${d.roll > 0 ? "right" : "left"}`;
  r.append(
    el(
      "section",
      "rows",
      row("speed", `${shown(d.kt, 120)} kt`, 100, 160, 100, 120, d.kt, REAL_LANDING.kt, "under 120"),
      row("sink", `${shown(Math.max(0, d.fpm), 250)} ft/min`, 0, 1000, 0, 250, d.fpm, REAL_LANDING.fpm, "under 250"),
      row("nose", `${Math.abs(d.pitch).toFixed(0)}\u00b0 ${d.pitch < -0.5 ? "down" : "up"}`, 0, 24, 5, 18.5, d.pitch, REAL_LANDING.pitch, ""),
      row("wings", roll, -14, 14, -4, 4, d.roll, REAL_LANDING.roll, ""),
    ),
    next(decided && s.points < 70 ? `${NAMES[decided]} decided it.` : "", coach(s, d, f.tail, !!challenge?.c.lock?.flaps)),
  );

  // On the right, over the picture: what else there was to it. Four lines at most.
  const notes: string[] = [];
  const beat = s.points >= 40 && against(d.kt, d.fpm);
  if (challenge && goal(challenge.c, challenge.medal)) notes.push(goal(challenge.c, challenge.medal));
  if (beat) notes.push(beat);
  if (rec && s.points >= 40 && safely(rec.r) === 1) notes.push("They had one try, no practice.");
  if (rec && rec.r.row > 1) notes.push(`${rec.r.row} safe in a row`);
  else if (rec && rec.ran > 2 && !rec.r.row) notes.push(`Your longest run: ${rec.r.longest}`);
  if (f.start === "runway") notes.push(dots(f.kept >= 0.25 && `In the hoops ${Math.round(f.kept * 100)}%`, f.bridgeFt !== null && !f.near.some((n) => n.what === "bridge") && `Over the bridge by ${tens(f.bridgeFt)}`));
  for (const n of [...f.near].sort((a, b) => a.ft - b.ft).slice(0, 2)) notes.push(nearLine(n));
  if (notes.some(Boolean)) r.append(el("ul", "notes", ...notes.filter(Boolean).slice(0, 4).map((x) => el("li", "", x))));
  r.append(el("section", "mile", mileView(f.tail)));
}

/** One line about this try among the others. */
function standing(o: Outcome, s: Score): string {
  const { challenge, rec } = o;
  if (challenge) return dots(challenge.c.name, challenge.medal && cap(challenge.medal), challenge.had !== null && (challenge.best ? "Your best yet" : `Best ${amount(challenge.had)}`));
  if (!rec) return "";
  const near = s.points === 39 ? "SAFE" : s.points === 69 ? "GOOD" : s.points === 94 ? "PERFECT" : "";
  if (near) return `One point from ${near}.`;
  if (s.rank === "good" && rec.r.counts.good === 1 && !rec.r.counts.perfect) return "Your first GOOD.";
  if (s.rank === "perfect" && rec.r.counts.perfect === 1) return "Your first PERFECT.";
  return rec.had && rec.best ? `Your best yet \u00b7 Try ${rec.r.tries}` : dots(rec.r.tries > 1 && rec.r.best && `Best ${rec.r.best.points}`, `Try ${rec.r.tries}`);
}

/** A challenge that is not about the landing. */
function prize(r: HTMLElement, x: NonNullable<Outcome["challenge"]>, f: Flight) {
  const { c, medal: m } = x;
  const v = f.value;
  const g = goal(c, m);
  r.append(
    ...[el("h2", "", c.name),
    el("p", "verdict", f.over),
    el("section", "prize", disc(m, true), el("div", "", el("strong", "", v === null ? "\u2013" : amount(v)), el("span", "", dots(v !== null && c.unit, m && cap(m)))), el("p", "", x.had === null ? "" : x.best ? "Your best yet." : `Best ${short(c, x.had)}`)),
    g ? next("", `${g}.${v === null ? "" : ` You: ${short(c, v)}.`}`) : "",
    ].filter((n): n is HTMLElement => !!n),
  );
}

/** Down and everybody out, for the first time. Now all of it? */
function question(r: HTMLElement, h: After) {
  const no = button("word", "Not now", () => r.classList.remove("asking"));
  const q = el("section", "ask", el("h3", "", "You made it. Fly it from takeoff?"), el("p", "", "Leave LaGuardia, meet the birds, and find the river again. Six minutes."), el("nav", "", button("yes", "Fly from takeoff", () => h.from("runway")), no));
  q.setAttribute("role", "group");
  q.setAttribute("aria-label", "Fly it from takeoff?");
  return q;
}

function more(o: Outcome, h: After) {
  const { f, challenge, wreck } = o;
  const n = el("nav", "more");
  const word = (label: string, act: () => void, cls = "") => n.append(button(`word ${cls}`, label, act));
  if (o.offer) word("From takeoff", () => h.from("runway"), "loud");
  else if (wreck && !challenge && f.start !== "river") word("Just the landing", () => h.from("river"), "loud");
  word("Watch it", () => h.watch());
  if (!wreck) {
    word("Look around", () => h.look(), "around");
    word("Share", () => h.share());
  }
  if (challenge) word("Challenges", () => h.home(true));
  else word("Home", () => h.home());
  return n;
}
