import { host } from "../native/host.ts";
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
  graphics(): { renderer: string; format: string; size: string; scale: number; fps: number; drops: number; lost: boolean };
  sound(): { state: string; tape: boolean; volume: number };
  motion(): { heard: boolean; way: string; up: string };
  world(): { tiles: number; ok: boolean };
  flights(): { tries: number; last: string };
  wakeSound(): Promise<unknown>;
  askMotion(): Promise<unknown>;
}

export function checkAll(g: Subject): Check[] {
  const out: Check[] = [];
  const gr = g.graphics();
  const soft = /swiftshader|llvmpipe|software|basic render/i.test(gr.renderer);
  out.push({
    name: "Picture",
    state: gr.lost ? "bad" : soft ? "warn" : gr.fps < 40 ? "warn" : "good",
    says: gr.lost ? "The graphics chip dropped the picture." : soft ? "This browser draws without the graphics chip, so it will be slow." : `${Math.round(gr.fps)} frames a second at ${gr.size}.${gr.drops ? ` Sharpness gave way ${gr.drops} times to stay smooth.` : ""}`,
    fix: gr.lost ? { label: "Start again", act: () => location.reload() } : undefined,
  });
  const w = g.world();
  out.push({ name: "New York", state: w.ok ? "good" : "bad", says: w.ok ? `All ${w.tiles} pieces are here.` : "Some of the world did not load.", fix: w.ok ? undefined : { label: "Load again", act: () => location.reload() } });
  const s = g.sound();
  out.push({
    name: "Radio",
    state: !s.tape ? "bad" : s.state !== "running" ? "warn" : s.volume === 0 ? "off" : "good",
    says: !s.tape ? "The recording did not load, or has not been opened yet." : s.state !== "running" ? "The sound is asleep. Phones wake it only after a tap." : s.volume === 0 ? "The radio is turned down to nothing." : "The recording is ready to play.",
    fix: s.state !== "running" || !s.tape ? { label: "Wake the sound", act: () => g.wakeSound() } : undefined,
  });
  const m = g.motion();
  const phone = matchMedia("(pointer: coarse)").matches;
  if (phone || m.heard)
    out.push({
      name: "Tilt",
      state: m.heard ? "good" : "warn",
      says: m.heard ? "The motion sensor is speaking." : "Nothing from the motion sensor. It needs permission, or this browser has none. Dragging works without it.",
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
