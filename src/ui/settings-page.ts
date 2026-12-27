import { checkAll, makeReport, type Check, type Subject } from "../debug/check.ts";
import { record, stamp } from "../debug/record.ts";
import { RANK_NAME, type Rank } from "../game/score.ts";
import { DEFAULTS, eraseBook, page, type Book, type Settings } from "../game/settings.ts";
import { host } from "../native/host.ts";
import { button, el, put } from "./dom.ts";

const REPO = "https://github.com/au12/Unable";
type Dot = "good" | "warn" | "bad" | "off" | "";

const ICON: Record<string, string> = {
  steer: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 6.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM3.4 10.5l6.2.8M20.6 10.5l-6.2.8M12 14.5V21",
  law: "M3 15c4 0 5-7 9-7s5 5 9 5M3 20h18",
  hoops: "M4 6h16v12H4zM8 9h8v6H8z",
  radio: "M8 20h8a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2ZM9 7V3M9 11h6M9 14h6",
  world: "M4 10v4h4l5 4V6L8 10H4ZM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11",
  voice: "M5 6h14v9H11l-4 4v-4H5z",
  words: "M4 6h16v12H4zM7 10h6M7 14h10M15.5 10h1.5",
  picture: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4",
  haptic: "M9 4h6v16H9zM5 8v8M19 8v8M2.5 10v4M21.5 10v4",
  scores: "M8 4h8v5a4 4 0 0 1-8 0zM12 13v4M8 20h8M8 5H4v2a4 4 0 0 0 4 4M16 5h4v2a4 4 0 0 1-4 4",
  how: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM9.6 9.4a2.5 2.5 0 1 1 3.4 2.4c-.7.3-1 .8-1 1.7M12 16.6v.1",
  help: "M4 12a8 8 0 0 1 16 0v4a2 2 0 0 1-2 2h-1v-6h3M4 12v4a2 2 0 0 0 2 2h1v-6H4",
  story: "M5 4h10l4 4v12H5zM9 11h6M9 15h6",
  about: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 11v5.5M12 7.6v.1",
};
const icon = (name: string) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", ICON[name] ?? ICON.about);
  s.append(p);
  return el("span", "ico", s);
};

export interface SettingsContext {
  s: Settings;
  book: Book;
  subject: Subject;
  changed(): void;
  closed(): void;
  /** Live stick, for the steering page. */
  stick(): { x: number; y: number; way: string };
  center(): void;
}

let root: HTMLElement | null = null;
let timer = 0;

export function openSettings(cx: SettingsContext) {
  if (root) return;
  root = el("div", "settings");
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "Settings and help");
  document.getElementById("ui")!.append(root);
  main(cx);
}
export function closeSettings(cx: SettingsContext) {
  clearInterval(timer);
  root?.remove();
  root = null;
  cx.closed();
}
export const settingsOpen = () => !!root;
/** One step back: from a page to the list, from the list out. */
let goBack: (() => void) | null = null;
export function backInSettings(cx: SettingsContext) {
  if (goBack) goBack();
  else closeSettings(cx);
}

function toast(s: string) {
  const t = el("div", "toast", s);
  root?.append(t);
  setTimeout(() => t.remove(), 1500);
}

function frame(cx: SettingsContext, title: string, back: (() => void) | null, ...body: (Node | null)[]) {
  clearInterval(timer);
  const r = root!;
  goBack = back;
  const top = r.scrollTop;
  r.innerHTML = "";
  r.append(
    el("header", "", back ? button("back", "Back to settings", back, chevron("left"), el("span", "", "Settings")) : el("span"), el("h2", "", title), button("done", "Done", () => closeSettings(cx))),
    el("div", "body", ...body),
  );
  r.scrollTop = back ? 0 : top;
}
const chevron = (way: "left" | "right" | "updown") => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 12 20");
  s.setAttribute("class", "chev");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", way === "left" ? "M9 3 3 10l6 7" : way === "right" ? "M3 3l6 7-6 7" : "M2 8l4-4 4 4M2 12l4 4 4-4");
  s.append(p);
  return s;
};

const group = (name: string, ...rows: (Node | null)[]) => el("section", "", el("h3", "", name), el("div", "card", ...rows));
const words = (name: string, status: string, dot: Dot) => el("span", "words", el("b", "", name), el("small", "", dot ? el("i", `dot ${dot}`) : null, status));
const row = (ico: string, name: string, status: string, open: () => void, dot: Dot = "") => button("row", name, open, icon(ico), words(name, status, dot), chevron("right"));

function toggle(cx: SettingsContext, ico: string, name: string, status: string, key: "hoops" | "captions" | "callouts" | "warnings" | "haptics") {
  const b = button("row", name, () => {
    cx.s[key] = !cx.s[key];
    b.setAttribute("aria-checked", String(cx.s[key]));
    cx.changed();
  }, icon(ico), words(name, status, ""), el("span", "switch"));
  b.setAttribute("role", "switch");
  b.setAttribute("aria-checked", String(cx.s[key]));
  return b;
}

/** A choice made in place. */
function picker<T extends string | number>(ico: string, name: string, now: T, options: [T, string][], set: (v: T) => void) {
  const status = el("small", "", options.find((o) => o[0] === now)?.[1] ?? "");
  const sel = el("select");
  sel.setAttribute("aria-label", name);
  for (const [v, label] of options) sel.append(Object.assign(el("option", "", label), { value: String(v), selected: v === now }));
  sel.addEventListener("change", () => {
    const o = options.find((x) => String(x[0]) === sel.value)!;
    put(status, o[1]);
    set(o[0]);
    toast("Saved");
  });
  return el("label", "row", icon(ico), el("span", "words", el("b", "", name), status), chevron("updown"), sel);
}

function level(ico: string, name: string, v: number, set: (v: number) => void) {
  const say = (x: number) => (x === 0 ? "Off" : `${Math.round(x * 100)}%`);
  const status = el("small", "", say(v));
  const r = Object.assign(el("input"), { type: "range", min: "0", max: "1", step: "0.05", value: String(v) });
  r.setAttribute("aria-label", name);
  r.addEventListener("input", () => {
    put(status, say(Number(r.value)));
    set(Number(r.value));
  });
  return el("label", "row", icon(ico), el("span", "words", el("b", "", name), status), r);
}

const STEER: Record<Settings["steer"], string> = { auto: "Decides by the device", tilt: "Tilt the phone", touch: "Drag a thumb", mouse: "The mouse is the stick", keys: "Arrow keys" };

function main(cx: SettingsContext) {
  const { s, subject } = cx;
  const again = () => main(cx);
  const cs = checkAll(subject);
  const bad = cs.filter((c) => c.state === "bad" || c.state === "warn");
  const tries = Object.values(cx.book).reduce((a, r) => a + r.tries, 0);
  const g = subject.graphics();
  frame(
    cx,
    "Settings and help",
    null,
    bad.length ? button("notice", "See what needs attention", () => support(cx), el("b", "", bad[0].name), el("span", "", bad[0].says), chevron("right")) : null,
    group(
      "Flying",
      row("steer", "Steering", STEER[s.steer], () => steering(cx)),
      row("law", "Flight controls", s.law === "classic" ? "Classic, as in 2009" : "The real airplane's computers", () => law(cx)),
      toggle(cx, "hoops", "Hoops", "The real flight path, to follow", "hoops"),
    ),
    group(
      "Sound and words",
      level("radio", "Radio", s.radio, (v) => ((s.radio = v), cx.changed())),
      level("world", "Air, engines and water", s.world, (v) => ((s.world = v), cx.changed())),
      toggle(cx, "voice", "Heights read aloud", "One hundred, fifty, forty, thirty, twenty, ten", "callouts"),
      toggle(cx, "voice", "Chimes and warnings", "The stall, the ground, and the chimes on the recorder", "warnings"),
      toggle(cx, "words", "Words on the screen", "The radio as it is spoken, and what the crew said to each other", "captions"),
      toggle(cx, "haptic", "Vibration", host.native || "vibrate" in navigator ? "Birds, wheels, water and the flap lever" : "This device has none to give a web page", "haptics"),
    ),
    group(
      "Picture",
      picker("picture", "Sharpness", s.sharp, [
        [0, `As sharp as stays smooth (now ${Math.round((g.scale / Math.min(devicePixelRatio, 3)) * 100)}%)`],
        [1, "Full"],
        [0.7, "Good"],
        [0.45, "Light, for older phones"],
      ], (v) => ((s.sharp = v), cx.changed())),
    ),
    group("This device", row("scores", "Scores", tries ? `${tries} ${tries === 1 ? "landing" : "landings"} so far` : "No landings yet", () => scores(cx))),
    group(
      "Help",
      row("how", "How to fly it", "The takeoff, the glide and the last hundred feet", () => how(cx)),
      row("story", "The flight, and the app from 2009", "What is real here, and where it comes from", () => story(cx)),
      row("help", "Help and support", bad.length ? `${bad.length} ${bad.length === 1 ? "thing needs" : "things need"} a look` : "Everything is in order", () => support(cx), bad.length ? "warn" : "good"),
      row("about", "About", `Version ${host.version}`, () => about(cx)),
    ),
    el("p", "foot", `Unable ${host.version}  \u00b7  `, link(REPO, "github.com/au12/Unable")),
  );
  void again;
}
const link = (href: string, text: string) => Object.assign(el("a", "", text), { href, target: "_blank", rel: "noopener" });
const lead = (...t: string[]) => el("div", "lead", ...t.map((x) => el("p", "", x)));
const state = (dot: Dot, bold: string, plain: string) => el("div", "state", el("i", `dot ${dot}`), el("div", "", el("b", "", bold), el("p", "", plain)));

function steering(cx: SettingsContext) {
  const { s } = cx;
  const dot = el("i", "at");
  const box = el("div", "stickbox", dot);
  const st = state("good", "", "");
  const [b, p] = [st.querySelector("b")!, st.querySelector("p")!];
  frame(
    cx,
    "Steering",
    () => main(cx),
    lead("The stick asks the airplane to pitch and bank. Pull to raise the nose, whichever way you hold it."),
    st,
    group(
      "How",
      picker("steer", "Steer with", s.steer, Object.entries(STEER) as [Settings["steer"], string][], (v) => ((s.steer = v), cx.changed())),
      picker("steer", "Tilt for full stick", s.tilt, [
        [18, "18 degrees, quick"],
        [26, "26 degrees"],
        [36, "36 degrees, calm"],
      ], (v) => ((s.tilt = v), cx.changed())),
    ),
    group("Try it", el("div", "try", box, el("div", "", el("p", "", "This is your stick right now."), button("mid", "Make this the middle", () => (cx.center(), toast("Centered")))))),
    el("p", "hint", "Every flight starts from however you hold the phone at that moment, so there is nothing to set up."),
  );
  const live = () => {
    const q = cx.stick();
    dot.style.transform = `translate(${q.x * 44}px, ${q.y * 44}px)`;
    const m = cx.subject.motion();
    put(b, q.way === "tilt" ? (m.heard ? "Tilting" : "Waiting for the motion sensor") : q.way === "touch" ? "Dragging" : q.way === "mouse" ? "Mouse" : q.way === "pad" ? "Game controller" : "Keys");
    put(p, q.way === "tilt" && !m.heard ? "It speaks after the first tap in the game, or once you allow it." : "Game controllers work too: push the stick and it takes over.");
    st.querySelector("i")!.className = `dot ${q.way === "tilt" && !m.heard ? "warn" : "good"}`;
  };
  live();
  timer = window.setInterval(live, 50);
}

function law(cx: SettingsContext) {
  const { s } = cx;
  const card = (id: Settings["law"], name: string, text: string, note: string) => {
    const b = button(`choice ${s.law === id ? "on" : ""}`, name, () => {
      s.law = id;
      cx.changed();
      law(cx);
    }, el("b", "", name), el("p", "", text), el("small", "", note));
    b.setAttribute("aria-pressed", String(s.law === id));
    return b;
  };
  frame(
    cx,
    "Flight controls",
    () => main(cx),
    lead("Two airplanes in one. Scores are kept apart."),
    card("classic", "Classic", "Your stick moves the elevator and ailerons, like the app from 2009. The airplane trims itself for the speed it is at, TRIM moves that, and you can stall it.", "The one to learn on. The 120-knot, 250-foot landing is hard, and possible."),
    card("airbus", "The real airplane's computers", "The A320's normal law, which was still running because the captain started the auxiliary power unit. It will not let you stall. Slow and near the water it also will not let you flare as much as you ask, which the NTSB found it did to the real crew.", "The hard one. In the NTSB's simulator one ditching in twelve met the target. Expect SAFE, not GOOD."),
  );
}

function scores(cx: SettingsContext) {
  const rows: Node[] = [];
  for (const [start, name] of [["runway", "Runway"], ["birds", "Birds"], ["river", "River"]] as const)
    for (const l of ["classic", "airbus"] as const) {
      const r = cx.book[page(start, l)];
      if (!r) continue;
      const order: Rank[] = ["perfect", "good", "safe", "hard", "crash"];
      rows.push(
        el(
          "div",
          "row flat",
          el("span", "words", el("b", "", `${name}${l === "airbus" ? ", real computers" : ""}`), el("small", "", order.filter((k) => r.counts[k]).map((k) => `${RANK_NAME[k]} ${r.counts[k]}`).join("   "))),
          el("span", "num", r.best ? el("b", "", String(r.best.points)) : null, el("small", "", r.best ? `${r.best.kt.toFixed(0)} kt, ${r.best.fpm.toFixed(0)} ft/min` : `${r.tries} tries`)),
        ),
      );
    }
  const danger = el("div", "danger");
  const ask = () => {
    danger.innerHTML = "";
    danger.append(el("p", "", "This erases every score on this device. It cannot be undone."), button("red", "Erase scores", () => {
      eraseBook();
      for (const k of Object.keys(cx.book)) delete cx.book[k];
      scores(cx);
      toast("Erased");
    }), button("mid", "Keep", idle));
  };
  const idle = () => {
    danger.innerHTML = "";
    if (rows.length) danger.append(button("mid", "Erase all scores", ask));
  };
  idle();
  frame(cx, "Scores", () => main(cx), lead("Your worst number at touchdown is your score. 70 is the 2009 app's pass mark: under 120 knots and under 250 feet a minute. The real landing scores 42."), rows.length ? group("Best and all", ...rows) : el("p", "hint", "Land once and it shows here."), danger);
}

function how(cx: SettingsContext) {
  const touch = matchMedia("(pointer: coarse)").matches;
  const step = (n: string, ...t: string[]) => el("div", "step", el("b", "", n), ...t.map((x) => el("p", "", x)));
  frame(
    cx,
    "How to fly it",
    () => main(cx),
    step("Takeoff", `Flaps down one or two notches, throttle all the way up, brakes off. At 140 knots ${touch ? "pull the top of the phone toward you" : "pull back"} until the nose is 10 to 12 degrees up. Gear up. Follow the hoops. Flaps to 1 at 165 knots, and up past 200.`),
    step("The birds", "They come after about six miles, wherever you are. Both engines quit. Lower the nose at once: speed is the only thing you have now. About 200 knots is right with no flaps."),
    step("The glide", "Turn left with the hoops, over the George Washington Bridge and down the river. Trade height for distance, never speed for height."),
    step("The last hundred feet", "The hoops end here, because the real one hit hard. Flaps 3 at about 300 feet. Stay up there until 150 knots, and then go down at once: most first tries end because they are too fast. Start to level off at 100 feet and be level by 15. Then hold it there: keep easing back while the speed runs down, and let it touch when it can no longer fly, nose about 13 degrees up. Wheels up."),
    step("Reading the numbers", "Close to the water three numbers appear under the round path marker: knots, feet a minute down, and feet to go. Knots and feet a minute turn green when they would pass."),
    touch ? null : step("Keys", "Arrows or WASD steer, down is pull. F and V move the flaps, plus and minus the throttle, G the gear, B the brakes, slash the speedbrake, brackets the trim, C the view from outside. Q and E are the rudder. R flies again, P pauses."),
  );
}

function story(cx: SettingsContext) {
  const step = (n: string, ...t: string[]) => el("div", "step", el("b", "", n), ...t.map((x) => el("p", "", x)));
  frame(
    cx,
    "The flight, and the app from 2009",
    () => main(cx),
    step("January 15, 2009", "US Airways 1549 left LaGuardia at 3:25 in the afternoon with 155 people aboard. A flock of geese stopped both engines at 2,818 feet. Three and a half minutes later Captain Chesley Sullenberger and First Officer Jeffrey Skiles put it down in the Hudson beside midtown. Ferries were alongside in minutes. Everyone lived."),
    step("The radio", "Every word is the FAA's own recording of the tower and New York Departure that afternoon. It is cut into transmissions and each one waits for its moment in your flight. Only the silences between them are longer or shorter than they were, and what would not be true of your flight is left out."),
    step("The words in the cockpit", "What the crew says to each other comes from the NTSB's transcript of the cockpit recorder. That recording was never released, so these are words on the screen and never a voice."),
    step("The airplane", "Speeds, angles, glide and sink are set to the NTSB's report on the accident, and checked against its recorder."),
    step("New York", "Built from New York State's and New Jersey's aerial photographs of 2008 and 2007, the city's own 3D model and OpenStreetMap, less what was finished after that winter. There was an inch of snow that day and the sun stood twelve degrees up in the southwest. Both are here."),
    step("The app from 2009", "In March 2009 Laminar Research, who make X-Plane, sold a small app of this flight. It asked for a landing softer and slower than the real one, and it was brutal. By one of its developers' account it was withdrawn after complaints about the airline's logo and the captain's name. It never came back. Unable is a new game built from scratch in its memory. It uses none of its code, pictures or sound, and nobody named here is involved with it.", "One thing here comes from that app and not from the day: the cracks in the glass. The real windshield held."),
    el("p", "hint", link(`${REPO}/blob/main/docs/sources.md`, "Sources and credits")),
  );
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
  }, icon("about"), words("Debug mode", dbgSays(), ""), el("span", "switch"));
  dbg.setAttribute("role", "switch");
  dbg.setAttribute("aria-checked", String(record.on));
  const send = async (how: "share" | "copy") => {
    const r = makeReport(subject);
    if (how === "copy") {
      const sum = r.text.slice(0, r.text.indexOf("## Warnings"));
      await navigator.clipboard?.writeText(sum).then(() => toast("Copied"), () => toast("Could not copy"));
    } else await host.share(r.name, r.text);
  };
  frame(
    cx,
    "Help and support",
    () => main(cx),
    lead("These are looked at live. If something is wrong and there is a button, it probably fixes it."),
    el("section", "", el("h3", "", "Check everything"), list, button("mid wide", "Check again", paint)),
    el(
      "section",
      "",
      el("h3", "", "If it still misbehaves"),
      el("div", "card", dbg, button("row", "Mark this moment", () => (record.warn("mark", "marked by hand"), toast("Marked")), icon("story"), words("Mark this moment", "Puts a line in the record", ""), el("span"))),
      el("div", "pair", button("big", "Make a report", () => void send("share")), button("mid", "Copy the summary", () => void send("copy"))),
      el("p", "hint", "One file with what was checked, what went wrong and what the game did. It has no names, addresses or places in it, because the game never learns any."),
    ),
    group("Kept so far", el("div", "row flat", words("Record", `${record.warnings.length} warnings, ${record.timeline.length} lines`, ""), button("mid", "Delete", () => (record.erase(), support(cx))))),
  );
}
const dbgSays = () => (record.on ? `On since ${stamp(record.since).slice(0, 16)}. Turns itself off after a week.` : "Off. Turn it on, then do what went wrong again.");
function checkRow(c: Check, after: () => void) {
  return el("div", "row flat", el("i", `dot ${c.state}`), el("span", "words", el("b", "", c.name), el("small", "", c.says)), c.fix ? button("mid", c.fix.label, () => void Promise.resolve(c.fix!.act()).then(() => setTimeout(after, 250))) : null);
}

function about(cx: SettingsContext) {
  const g = cx.subject.graphics();
  const fact = (k: string, v: string) => el("div", "row flat", el("span", "words", el("b", "", k)), el("span", "val", v));
  frame(
    cx,
    "About",
    () => main(cx),
    lead("One flight, five minutes, as true as it could be made. Free and open source."),
    group("Facts", fact("Version", host.version), fact("Runs as", host.info ? `${host.info.platform === "ios" ? "iPhone" : "Android"} app` : "web page"), fact("Graphics", g.renderer), fact("Drawing at", g.size)),
    el("div", "pair", button("mid", "Start the game again", () => location.reload()), button("mid", "All settings as new", () => {
      Object.assign(cx.s, DEFAULTS, { start: cx.s.start });
      cx.changed();
      toast("As new");
    })),
    el("p", "foot", link(REPO, "github.com/au12/Unable"), "  \u00b7  MIT license  \u00b7  ", link(`${REPO}/blob/main/docs/sources.md`, "Sources and credits")),
    el("p", "foot", "City shapes \u00a9 ", link("https://www.openstreetmap.org/copyright", "OpenStreetMap contributors"), " and Overture Maps Foundation, ODbL 1.0"),
  );
}
