import { checkAll, makeReport, type Check, type Subject } from "../debug/check.ts";
import { record, stamp } from "../debug/record.ts";
import { RANK_NAME, type Rank } from "../game/score.ts";
import { DEFAULTS, eraseBook, page, type Book, type Medals, type Settings } from "../game/settings.ts";
import { host } from "../native/host.ts";
import { button, el, put } from "./dom.ts";
import { CHALLENGES, medal } from "../game/challenges.ts";
import { disc, medalOf, svg } from "./line.ts";
import { amount } from "./results.ts";
import { choice, TILTS } from "./ui.ts";

const REPO = "https://github.com/au12/Unable";
type Dot = "good" | "warn" | "bad" | "off" | "";

export interface SettingsContext {
  s: Settings;
  book: Book;
  medals: Medals;
  subject: Subject;
  changed(): void;
  closed(): void;
  /** Live stick, for the steering page. */
  stick(): { x: number; y: number; way: string };
  center(): void;
}

let root: HTMLElement | null = null;
let timer = 0;

/** Two columns: what there is on the left, always there, and the page on the right. */
const PAGES: [string, (cx: SettingsContext) => (Node | null)[]][] = [
  ["Flying", flying],
  ["Sound", sound],
  ["Picture", picture],
  ["Scores", scores],
  ["How to fly", how],
  ["The flight", story],
  ["Help", support],
  ["About", about],
];
let at = "Flying";

export function openSettings(cx: SettingsContext, first?: string) {
  if (root) return;
  if (first) at = first;
  const tabs = el("nav", "tabs");
  tabs.setAttribute("aria-label", "Settings");
  for (const [name] of PAGES) tabs.append(button("tab", name, () => open(cx, name)));
  root = el("div", "settings", el("aside", "", el("h2", "", "Settings"), tabs), el("div", "body"), button("go done", "Done", () => closeSettings(cx), el("b", "", "Done")));
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "Settings and help");
  document.getElementById("ui")!.append(root);
  open(cx, at);
}
function open(cx: SettingsContext, name: string) {
  const fresh = name !== at || !root!.querySelector(".body")!.firstChild;
  at = name;
  clearInterval(timer);
  const body = root!.querySelector<HTMLElement>(".body")!;
  const was = body.scrollTop;
  body.innerHTML = "";
  body.append(...PAGES.find((p) => p[0] === name)![1](cx).filter((x): x is Node => !!x));
  body.scrollTop = fresh ? 0 : was;
  for (const b of root!.querySelectorAll(".tab")) {
    const on = b.getAttribute("aria-label") === name;
    b.classList.toggle("on", on);
    b.setAttribute("aria-current", String(on));
    b.classList.toggle("look", b.getAttribute("aria-label") === "Help" && checkAll(cx.subject).some((c) => c.state === "bad" || c.state === "warn"));
  }
}
export function closeSettings(cx: SettingsContext) {
  clearInterval(timer);
  root?.remove();
  root = null;
  cx.closed();
}
export const settingsOpen = () => !!root;

function toast(s: string) {
  const t = el("div", "toast", s);
  root?.append(t);
  setTimeout(() => t.remove(), 1500);
}

const group = (name: string, ...rows: (Node | null)[]) => el("section", "", el("h3", "", name), el("div", "card", ...rows));
const words = (name: string, status: string, dot: Dot) => el("span", "words", el("b", "", name), el("small", "", dot ? el("i", `dot ${dot}`) : null, status));
function toggle(cx: SettingsContext, name: string, status: string, key: "hoops" | "captions" | "callouts" | "warnings" | "haptics" | "allLevers") {
  const b = button("row", name, () => {
    cx.s[key] = !cx.s[key];
    b.setAttribute("aria-checked", String(cx.s[key]));
    cx.changed();
  }, words(name, status, ""), el("span", "switch"));
  b.setAttribute("role", "switch");
  b.setAttribute("aria-checked", String(cx.s[key]));
  return b;
}

/** A choice made in place, all of it in sight. */
const pick = <T extends string | number>(name: string, status: string, now: T, options: [T, string][], set: (v: T) => void) => el("div", "row flat", words(name, status, ""), choice(name, options, now, set));

function level(name: string, v: number, set: (v: number) => void) {
  const say = (x: number) => (x === 0 ? "Off" : `${Math.round(x * 100)}%`);
  const status = el("small", "", say(v));
  const r = Object.assign(el("input"), { type: "range", min: "0", max: "1", step: "0.05", value: String(v) });
  r.setAttribute("aria-label", name);
  r.addEventListener("input", () => {
    put(status, say(Number(r.value)));
    set(Number(r.value));
  });
  return el("label", "row", el("span", "words", el("b", "", name), status), r);
}

/** Two airplanes in one. */
function law(cx: SettingsContext) {
  const { s } = cx;
  const card = (id: Settings["law"], name: string, text: string, note: string) => {
    const b = button(`choice ${s.law === id ? "on" : ""}`, name, () => {
      s.law = id;
      cx.changed();
      open(cx, "Flying");
    }, el("b", "", name), el("p", "", text), el("small", "", note));
    b.setAttribute("aria-pressed", String(s.law === id));
    return b;
  };
  return el(
    "section",
    "",
    el("h3", "", "The airplane"),
    el(
      "div",
      "two",
      card("classic", "Classic", "Your stick moves the elevator and ailerons. The airplane trims itself for the speed it is at, and you can stall it.", "The one to learn on. The 120-knot, 250-foot landing is hard, and possible."),
      card("airbus", "The real airplane's computers", "The A320's normal law, still running because the captain started the auxiliary power unit. It will not let you stall. Slow and near the water it also will not let you flare as much as you ask, which the NTSB found it did to the real crew.", "The hard one. In the NTSB's simulator one ditching in twelve met the target. Expect SAFE, not GOOD."),
    ),
    el("p", "hint", "Scores are kept apart. Challenges bring their own."),
  );
}

function flying(cx: SettingsContext) {
  const { s } = cx;
  const dot = el("i", "at");
  const says = el("b");
  const more = el("small");
  const middle = button("mid", "Make this the middle", () => (cx.center(), toast("Centered")));
  const live = () => {
    const q = cx.stick();
    middle.classList.toggle("off", q.way !== "tilt");
    dot.style.transform = `translate(${q.x * 100}%, ${q.y * 100}%)`;
    const m = cx.subject.motion();
    const deaf = q.way === "tilt" && !m.heard;
    put(says, q.way === "tilt" ? (m.heard ? "Tilting" : "Waiting for the motion sensor") : { touch: "Dragging", mouse: "The mouse", pad: "A game controller", keys: "Keys" }[q.way] ?? "Keys");
    put(more, deaf ? "It speaks after the first tap in the game, or once you allow it." : "This is your stick right now. A game controller takes over when you push its stick.");
  };
  live();
  timer = window.setInterval(live, 50);
  const again = () => open(cx, "Flying");
  return [
    group(
      "Steering",
      el("div", "row flat try", el("div", "stickbox", dot), el("span", "words", says, more), middle),
      pick("Steer with", "", s.steer, [["auto", "Auto"], ["tilt", "Tilt"], ["touch", "Thumb"], ["mouse", "Mouse"], ["keys", "Keys"]], (v) => ((s.steer = v), cx.changed(), again())),
      pick("Tilt", "How far for full stick: 36, 26 or 18 degrees", s.tilt, TILTS, (v) => ((s.tilt = v), cx.changed())),
      el("p", "hint", "Every flight starts from however you hold the phone at that moment. There is nothing to set up."),
    ),
    group(
      "On the glass",
      toggle(cx, "Hoops", "The real flight path, to follow", "hoops"),
      toggle(cx, "All levers", "Trim, speed brake and wheel brakes as well", "allLevers"),
      toggle(cx, "Words", "The radio as it is spoken, and what the crew said to each other", "captions"),
      toggle(cx, "Vibration", host.native || "vibrate" in navigator ? "Birds, wheels, water and the flap lever" : "This device has none to give a web page", "haptics"),
    ),
    law(cx),
  ];
}

function sound(cx: SettingsContext) {
  const { s } = cx;
  return [
    group(
      "How loud",
      level("Radio", s.radio, (v) => ((s.radio = v), cx.changed())),
      level("Air, engines and water", s.world, (v) => ((s.world = v), cx.changed())),
    ),
    group(
      "What the airplane says",
      toggle(cx, "Heights read aloud", "One hundred, fifty, forty, thirty, twenty, ten", "callouts"),
      toggle(cx, "Chimes and warnings", "The stall, the sink rate, and the chimes on the recorder", "warnings"),
    ),
  ];
}

function picture(cx: SettingsContext) {
  const { s, subject } = cx;
  const g = subject.graphics();
  return [
    group(
      "Sharpness",
      pick("Sharpness", `Auto is as sharp as stays smooth, now ${Math.round((g.scale / Math.min(devicePixelRatio, 3)) * 100)}%`, s.sharp, [[0, "Auto"], [1, "Full"], [0.7, "Good"], [0.45, "Light"]], (v) => ((s.sharp = v), cx.changed())),
    ),
    group("Now", el("div", "row flat", words("Drawn by", g.renderer, "")), el("div", "row flat", words("Drawn at", g.size, ""))),
  ];
}

const link = (href: string, text: string) => Object.assign(el("a", "", text), { href, target: "_blank", rel: "noopener" });
const lead = (...t: string[]) => el("div", "lead", ...t.map((x) => el("p", "", x)));
const step = (n: string, ...t: string[]) => el("div", "step", el("b", "", n), ...t.map((x) => el("p", "", x)));
function scores(cx: SettingsContext) {
  const rows: Node[] = [];
  for (const [start, name] of [["runway", "Takeoff"], ["birds", "Bird strike"], ["river", "Landing"]] as const)
    for (const l of ["classic", "airbus"] as const) {
      const r = cx.book[page(start, l)];
      if (!r) continue;
      const order: Rank[] = ["perfect", "good", "safe", "hard", "crash"];
      rows.push(
        el(
          "div",
          "row flat",
          disc(medalOf(r.best?.points ?? 0)),
          el("span", "words", el("b", "", `${name}${l === "airbus" ? ", real computers" : ""}`), el("small", "", [...order.filter((k) => r.counts[k]).map((k) => `${RANK_NAME[k]} ${r.counts[k]}`), r.longest > 1 ? `longest run ${r.longest}` : ""].filter(Boolean).join("   "))),
          el("span", "num", r.best ? el("b", "", String(r.best.points)) : null, el("small", "", r.best ? `${r.best.kt.toFixed(0)} kt, ${r.best.fpm.toFixed(0)} ft/min` : `${r.tries} tries`)),
        ),
      );
    }
  const wins = CHALLENGES.filter((c) => cx.medals[c.id]).map((c) => {
    const { value, tries } = cx.medals[c.id];
    const v = value < 0 || value >= 1e9 ? null : value;
    return el("div", "row flat", disc(medal(c, v)), words(c.name, `${tries} ${tries === 1 ? "try" : "tries"}`, ""), el("span", "num", el("b", "", v === null ? "" : amount(v)), el("small", "", v === null ? "" : c.unit)));
  });
  const danger = el("div", "danger");
  const ask = () => {
    danger.innerHTML = "";
    danger.append(el("p", "", "This erases every score and medal on this device. It cannot be undone."), el("div", "pair", button("red", "Erase scores", () => {
      eraseBook();
      for (const k of Object.keys(cx.book)) delete cx.book[k];
      for (const k of Object.keys(cx.medals)) delete cx.medals[k];
      open(cx, "Scores");
      toast("Erased");
    }), button("mid", "Keep", idle)));
  };
  const idle = () => {
    danger.innerHTML = "";
    if (rows.length || wins.length) danger.append(button("mid", "Erase all scores", ask));
  };
  idle();
  return [
    lead("Your worst number at touchdown is your score. 70 is GOOD: under 120 knots and under 250 feet a minute. The real landing scores 42."),
    rows.length ? group("Landings", ...rows) : el("p", "hint", "Land once and it shows here."),
    wins.length ? group("Challenges", ...wins) : null,
    danger,
  ];
}

/** One thing to know, with a picture of it as it looks on the glass. */
const lesson = (name: string, says: string, inner: string, plain = false) => el("div", "lesson", svg(170, 92, plain ? "plain" : "", inner), el("b", "", name), el("p", "", says));
const ring = (x: number, y: number, cls = "g") => `<path class="${cls}" d="M${x - 8} ${y}a8 8 0 1 0 16 0a8 8 0 1 0 -16 0M${x - 8} ${y}h-11M${x + 8} ${y}h11M${x} ${y - 8}v-7"/>`;
const LEVEL = '<path class="g thin" d="M8 40H62M108 40H162"/>';

function how() {
  const touch = matchMedia("(pointer: coarse)").matches;
  const pull = touch ? "Tilt the top of the phone toward you" : "Pull back";
  return [
    lesson("The circle is where you are going", "Not where the nose points. Put it where you want to be, and wait for the airplane to follow.", `${LEVEL}<path class="g thin" d="M66 22h12l7 6 7-6h12"/>${ring(85, 60)}`),
    lesson("Keep it in the next hoop", `Thrust up, ${touch ? "tilt back" : "pull back"} at 140 knots, gear up. After the birds hold 200 knots: that goes the farthest.`, `<rect class="g" x="48" y="18" width="74" height="48"/><rect class="g thin" x="66" y="28" width="38" height="25" opacity=".7"/><rect class="g thin" x="76" y="33" width="20" height="13" opacity=".45"/>${ring(85, 41)}`),
    lesson("The last 150 feet: circle between the marks", "Two white marks show how fast to come down. They climb to the horizon and level you off at ten feet. The hoops end before this, because the real one hit hard.", `${LEVEL}<path class="w" d="M38 56h18M114 56h18" stroke-width="3"/>${ring(85, 56)}`),
    lesson("Three numbers decide it", `At ten feet hold it off. ${pull}, slowly, while the speed runs out, and touch with the nose about 12 degrees up. Your worst number is your score.`, '<rect class="plate" x="5" y="20" width="160" height="54" rx="5"/><text class="n gt" x="32" y="51">118</text><text class="n big" x="85" y="54">2</text><text class="n gt" x="138" y="51">190</text><text x="32" y="32">KNOTS</text><text x="138" y="32">DOWN</text><text x="32" y="66">under 120</text><text x="85" y="66">FEET</text><text x="138" y="66">under 250</text>'),
    lesson("What the colors mean", "Green passes. White is what to aim for. Amber does not pass, or wants something from you now. Red is lost.", '<text class="n gt" x="46" y="38">118</text><text class="n" x="124" y="38">120</text><text class="n at" x="46" y="70">131</text><text class="n rt" x="124" y="70">96</text>', true),
    step("Medals", "Bronze is SAFE, 40 points. Silver is GOOD, 70. Gold is PERFECT, 95. Challenges have their own."),
    touch ? null : step("Keys", "Arrows or WASD steer, down is pull. F and V move the flaps, plus and minus the thrust, G the gear, B the brakes, slash the speed brake, brackets the trim, C the view from outside. Q and E are the rudder. R flies again, P pauses. Off the glass the arrows move about, and Enter presses."),
    step("A game controller", "The left stick steers. LB and RB move the flaps, the cross left and right the thrust, X the gear, Y the view from outside. View flies again, Menu pauses. Off the glass the cross moves about, A presses and B goes back."),
  ];
}

function story() {
  return [
    step("January 15, 2009", "US Airways 1549 left LaGuardia at 3:25 in the afternoon with 155 people aboard. A flock of geese stopped both engines at 2,818 feet. Three and a half minutes later Captain Chesley Sullenberger and First Officer Jeffrey Skiles put it down in the Hudson beside midtown. Ferries were alongside in minutes. Everyone lived."),
    step("The radio", "Every word is the FAA's own recording of the tower and New York Departure that afternoon. It is cut into transmissions and each one waits for its moment in your flight. Only the silences between them are longer or shorter than they were, and what would not be true of your flight is left out."),
    step("The words in the cockpit", "What the crew says to each other comes from the NTSB's transcript of the cockpit recorder. That recording was never released, so these are words on the screen and never a voice."),
    step("The airplane", "Speeds, angles, glide and sink are set to the NTSB's report on the accident, and checked against its recorder."),
    step("New York", "Built from New York State's and New Jersey's aerial photographs of 2008 and 2007, the city's own 3D model and OpenStreetMap, less what was finished after that winter. There was an inch of snow that day and the sun stood twelve degrees up in the southwest. Both are here."),
    step("The app from 2009", "In March 2009 Laminar Research, who make X-Plane, sold a small app of this flight. It asked for a landing softer and slower than the real one, and it was brutal. By one of its developers' account it was withdrawn after complaints about the airline's logo and the captain's name. It never came back. Unable is a new game built from scratch in its memory. It uses none of its code, pictures or sound, and nobody named here is involved with it.", "One thing here comes from that app and not from the day: the cracks in the glass. The real windshield held."),
    el("p", "hint", link(`${REPO}/blob/main/docs/sources.md`, "Sources and credits")),
  ];
}

function support(cx: SettingsContext) {
  const { subject } = cx;
  const list = el("div", "card");
  const paint = () => {
    list.innerHTML = "";
    for (const c of checkAll(subject)) list.append(checkRow(c, paint));
  };
  paint();
  const dbg = button("row", "Debug mode", () => {
    record.debug(!record.on);
    dbg.setAttribute("aria-checked", String(record.on));
    put(dbg.querySelector("small")!, dbgSays());
  }, words("Debug mode", dbgSays(), ""), el("span", "switch"));
  dbg.setAttribute("role", "switch");
  dbg.setAttribute("aria-checked", String(record.on));
  const send = async (how: "share" | "copy") => {
    const r = makeReport(subject);
    if (how === "copy") {
      const sum = r.text.slice(0, r.text.indexOf("## Warnings"));
      await navigator.clipboard?.writeText(sum).then(() => toast("Copied"), () => toast("Could not copy"));
    } else await host.share(r.name, r.text);
  };
  return [
    lead("These are looked at live. If something is wrong and there is a button, it probably fixes it."),
    el("section", "", el("h3", "", "Check everything"), list, button("mid wide", "Check again", paint)),
    el(
      "section",
      "",
      el("h3", "", "If it still misbehaves"),
      el("div", "card", dbg, button("row", "Mark this moment", () => (record.warn("mark", "marked by hand"), toast("Marked")), words("Mark this moment", "Puts a line in the record", ""), el("span"))),
      el("div", "pair", button("big", "Make a report", () => void send("share")), button("mid", "Copy the summary", () => void send("copy"))),
      el("p", "hint", "One file with what was checked, what went wrong and what the game did. It has no names, addresses or places in it, because the game never learns any."),
    ),
    group("Kept so far", el("div", "row flat", words("Record", `${record.warnings.length} warnings, ${record.timeline.length} lines`, ""), button("mid", "Delete", () => (record.erase(), support(cx))))),
  ];
}
const dbgSays = () => (record.on ? `On since ${stamp(record.since).slice(0, 16)}. Turns itself off after a week.` : "Off. Turn it on, then do what went wrong again.");
function checkRow(c: Check, after: () => void) {
  return el("div", "row flat", el("i", `dot ${c.state}`), el("span", "words", el("b", "", c.name), el("small", "", c.says)), c.fix ? button("mid", c.fix.label, () => void Promise.resolve(c.fix!.act()).then(() => setTimeout(after, 250))) : null);
}

function about(cx: SettingsContext) {
  const g = cx.subject.graphics();
  const fact = (k: string, v: string) => el("div", "row flat", el("span", "words", el("b", "", k)), el("span", "val", v));
  return [
    lead("One flight, five minutes, as true as it could be made. Free and open source."),
    group("Facts", fact("Version", host.version), fact("Runs as", host.info ? `${host.info.platform === "ios" ? "iPhone" : "Android"} app` : "web page"), fact("Graphics", g.renderer), fact("Drawing at", g.size)),
    el("div", "pair", button("mid", "Start the game again", () => location.reload()), button("mid", "All settings as new", () => {
      Object.assign(cx.s, DEFAULTS, { start: cx.s.start });
      cx.changed();
      toast("As new");
    })),
    el("p", "foot", link(REPO, "github.com/au12/Unable"), "  \u00b7  MIT license  \u00b7  ", link(`${REPO}/blob/main/docs/sources.md`, "Sources and credits")),
    el("p", "foot", "City shapes \u00a9 ", link("https://www.openstreetmap.org/copyright", "OpenStreetMap contributors"), " and Overture Maps Foundation, ODbL 1.0"),
  ];
}
