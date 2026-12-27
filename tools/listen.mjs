// What a flight sounds like, written to a file: the autopilot flies, and the sound is worked out as fast as it goes.
//   npm run build && node tools/listen.mjs flight.wav                    the whole mix, from the runway
//   node tools/listen.mjs radio.wav radio birds                          only the radio, from the birds
//   node tools/listen.mjs rest.wav rest birds                            everything else, stepping back for the radio
// Beside it goes a .json with when each transmission started and what happened. Needs Chrome (CHROME=/path/to/it).
import { writeFileSync } from "node:fs";
import { withGame } from "./page.mjs";

const [file = "flight.wav", part = "mix", start = "runway"] = process.argv.slice(2);
await withGame(async (open) => {
  const p = await open(640, 360);
  const rate = 32000;
  const said = await p.evaluate(
    async ([part, start, rate]) => {
      const g = window.unable;
      g.toReady(start);
      const s = g.sound;
      const log = [];
      const off = new OfflineAudioContext(1, rate * 460, rate);
      s.ctx = off;
      s.resting = true;
      s.pause = async () => {};
      s.build(off);
      off.onstatechange = null;
      g.woken = true;
      g.levels();
      if (part === "radio") s.volume.world = s.volume.voice = 0;
      if (part === "rest") s.volume.radio = 0;
      const play = s.play.bind(s);
      s.play = (c) => (log.push([+off.currentTime.toFixed(3), "radio", c.id, c.cap, c.dur]), play(c));
      for (const k of ["say", "chime", "thump", "splash"]) {
        const f = s[k].bind(s);
        s[k] = (...a) => (log.push([+off.currentTime.toFixed(3), k, String(a[0] ?? "")]), f(...a));
      }
      g.view.draw = g.view.replay = () => {};
      g.fly();
      window.auto(true, (q) => {
        q.hold = true;
        q.landFlaps = 3;
        q.level = 12;
      });
      const dt = 1 / 60;
      let last = 0;
      let end = 1e9;
      let k = 0;
      const next = () => {
        k++;
        if (k * dt >= 459) return;
        void off.suspend(k * dt).then(() => {
          const now = off.currentTime;
          if (g.state !== "results") g.step(now - last);
          else s.update(g.still());
          last = now;
          if (g.flight.ending && end > 1e8) (end = now), log.push([+now.toFixed(3), "end", g.flight.ending]);
          if (now < end + 28) next();
          else window.__stop = now;
          void off.resume();
        });
      };
      next();
      const b = await off.startRendering();
      const n = Math.min(b.length, Math.floor(rate * (window.__stop ?? 459)));
      const d = b.getChannelData(0);
      const o = new Int16Array(n);
      let top = 0;
      for (let i = 0; i < n; i++) {
        top = Math.max(top, Math.abs(d[i]));
        o[i] = Math.max(-1, Math.min(1, d[i])) * 32767;
      }
      window.__pcm = new Uint8Array(o.buffer);
      return { log, bytes: window.__pcm.length, top };
    },
    [part, start, rate],
  );
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + said.bytes, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(said.bytes, 40);
  const parts = [head];
  const step = 3 << 20;
  for (let at = 0; at < said.bytes; at += step)
    parts.push(Buffer.from(await p.evaluate(([a, b]) => { let s = ""; const v = window.__pcm.subarray(a, b); for (let i = 0; i < v.length; i += 32768) s += String.fromCharCode(...v.subarray(i, i + 32768)); return btoa(s); }, [at, Math.min(at + step, said.bytes)]), "base64"));
  writeFileSync(file, Buffer.concat(parts));
  writeFileSync(file.replace(/\.wav$/, "") + ".json", JSON.stringify(said.log));
  console.log(`${file}: ${(said.bytes / 2 / rate).toFixed(1)} s, loudest ${(20 * Math.log10(said.top)).toFixed(1)} dB of full, ${said.log.filter((l) => l[1] === "radio").length} transmissions`);
});
