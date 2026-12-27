import { host } from "../native/host.ts";
import { lost } from "../render/lost.ts";
import { record, stamp } from "./record.ts";

/** One thing looked at, with a verdict in plain words. */
export interface Check {
  name: string;
  state: "good" | "warn" | "bad" | "off";
  says: string;
  /** What the person can do about it, right here. */
  fix?: { label: string; act: () => void | Promise<unknown> };
}

/** What the checks need to see of the game. */
export interface Subject {
  graphics(): { renderer: string; format: string; size: string; scale: number; fps: number; drops: number; lost: boolean; simpler: boolean; history: readonly { fps: number; late: number; scale: number }[] };
  /** `state` is "waiting" until somebody has tapped, which is how it should be. `delay` in milliseconds. */
  sound(): { state: string; tape: boolean; volume: number; delay: number };
  motion(): { heard: boolean; asked: boolean; rate: number; way: string; up: string };
  world(): { tiles: number; black: number; ok: boolean };
  flights(): { tries: number; last: string };
  wakeSound(): Promise<unknown>;
  askMotion(): Promise<unknown>;
}

/** The frames of every flight since the start, in a few words: how even they were, and the worst ten seconds. */
export function smoothness(h: readonly { fps: number; late: number; scale: number }[]): string {
  if (h.length < 2) return "Nothing flown yet.";
  let worst = 0;
  for (let i = 1; i < h.length; i++) worst = Math.max(worst, (h[i].late + h[i - 1].late) / 2);
  const mean = (k: "fps" | "late") => h.reduce((a, x) => a + x[k], 0) / h.length;
  const s = h.map((x) => x.scale);
  return `${Math.round(mean("fps"))} frames a second over ${h.length * 5} seconds of flying, ${(mean("late") * 100).toFixed(1)}% late, ${(worst * 100).toFixed(0)}% in the worst ten seconds, sharpness ${Math.min(...s).toFixed(2)} to ${Math.max(...s).toFixed(2)}`;
}

export function checkAll(g: Subject): Check[] {
  const out: Check[] = [];
  const gr = g.graphics();
  const soft = /swiftshader|llvmpipe|software|basic render/i.test(gr.renderer);
  out.push({
    name: "Picture",
    state: gr.lost ? "bad" : soft || gr.simpler ? "warn" : gr.fps < 40 ? "warn" : "good",
    says: gr.lost ? "The graphics chip dropped the picture." : gr.simpler ? "The graphics chip dropped the picture several times, so it is drawn simpler for a while." : soft ? "This device draws without its graphics chip, so it will be slow." : `${Math.round(gr.fps)} frames a second at ${gr.size}.${gr.drops ? ` Sharpness gave way ${gr.drops} times to stay smooth.` : ""}`,
    fix: gr.lost ? { label: "Start again", act: () => location.reload() } : gr.simpler ? { label: "Draw it all again", act: () => (lost.forget(), location.reload()) } : undefined,
  });
  const w = g.world();
  const whole = w.ok && !w.black;
  out.push({ name: "New York", state: whole ? "good" : "bad", says: whole ? `All ${w.tiles} pieces are here.` : w.black ? `${w.black} of ${w.tiles} pieces of the ground are black.` : "Some of the world did not load.", fix: whole ? undefined : { label: "Load again", act: () => location.reload() } });
  const s = g.sound();
  out.push({
    name: "Radio",
    state: !s.tape ? "bad" : s.state === "waiting" ? "off" : s.state !== "running" && s.state !== "suspended" ? "warn" : s.volume === 0 ? "off" : "good",
    says: !s.tape ? "The recording did not load." : s.state === "waiting" ? "The recording is here. Sound starts with the first tap in the game." : s.state !== "running" && s.state !== "suspended" ? "Something else has the sound: a call, or another app." : s.volume === 0 ? "The radio is turned down to nothing." : "The recording is ready to play.",
    fix: !s.tape ? { label: "Load again", act: () => location.reload() } : s.state !== "running" ? { label: "Wake the sound", act: () => g.wakeSound() } : undefined,
  });
  const m = g.motion();
  const phone = matchMedia("(pointer: coarse)").matches;
  if (phone || m.heard)
    out.push({
      name: "Tilt",
      state: m.heard ? "good" : m.asked ? "warn" : "off",
      says: m.heard ? `The motion sensor speaks ${m.rate ? `${m.rate} times a second` : "up"}.` : !m.asked ? "The motion sensor starts with the first tap in the game." : "Nothing from the motion sensor. It needs permission, or this browser has none. Dragging works without it.",
      fix: m.heard ? undefined : { label: "Ask for it", act: () => g.askMotion() },
    });
  let store = true;
  try {
    localStorage.setItem("unable.probe", "1");
    localStorage.removeItem("unable.probe");
  } catch {
    store = false;
  }
  out.push({ name: "Scores", state: store ? "good" : "warn", says: store ? "Kept on this device." : "This window forgets everything when it closes." });
  if (record.lastEnd) out.push({ name: "Last time", state: "warn", says: record.lastEnd });
  return out;
}

/** The whole story in one file: verdicts first, then the timeline, then the state. */
export function makeReport(g: Subject): { name: string; text: string } {
  const now = Date.now();
  const cs = checkAll(g);
  const bad = cs.filter((c) => c.state === "bad" || c.state === "warn");
  const mark = { good: "ok  ", warn: "LOOK", bad: "BAD ", off: "off " };
  const lines = (ls: readonly { t: number; k: string; s: string }[]) => (ls.length ? ls.map((l) => `${stamp(l.t)}  ${l.k.padEnd(8)} ${l.s}`).join("\n") : "(nothing)");
  const text = `# Unable report

Made ${stamp(now)} by version ${host.version}${host.info ? `, ${host.info.platform} app ${host.info.version} on ${host.info.device}, ${host.info.system}` : ", in a browser"}.

## Summary

${bad.length ? bad.map((c) => `- ${c.name}: ${c.says}`).join("\n") : "- Everything that could be checked is in order."}
${record.warnings.length ? `- Newest trouble: ${stamp(record.warnings[record.warnings.length - 1].t)} ${record.warnings[record.warnings.length - 1].s}` : "- No errors have been recorded."}
- Smoothness: ${smoothness(g.graphics().history)}.
- Sound reaches the ear ${g.sound().delay || "?"} ms late; tilt is read ${g.motion().rate || 0} times a second.
- Debug mode is ${record.on ? `on since ${stamp(record.since)}` : "off, so the timeline below holds only warnings"}.

## Checks

${cs.map((c) => `${mark[c.state]} ${c.name}: ${c.says}`).join("\n")}

## Warnings

${lines(record.warnings)}

## Timeline

${lines(record.timeline)}

## State

${JSON.stringify({ graphics: g.graphics(), sound: g.sound(), motion: g.motion(), world: g.world(), flights: g.flights(), screen: `${innerWidth}x${innerHeight} at ${devicePixelRatio}`, browser: navigator.userAgent, language: navigator.language }, null, 2)}

This file holds what the game did and what it runs on. It has no names, addresses or places in it, because the game never learns any.
`;
  return { name: `unable-report-${new Date(now).toISOString().slice(0, 16).replace(/[:T]/g, "-")}.md`, text };
}
