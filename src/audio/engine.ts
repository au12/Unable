import { clamp, KT } from "../sim/math.ts";
import type { Call } from "../story/calls.ts";
import { VOICE } from "./voice-data.ts";

export interface AirSound {
  n1: readonly number[];
  /** True airspeed and ground speed, m/s. */
  tas: number;
  gs: number;
  gear: number;
  flap: number;
  sbrk: number;
  onGround: boolean;
  inWater: boolean;
  /** Degrees left before the stall. */
  margin: number;
  /** Indicated knots, and feet above whatever is below. */
  kt: number;
  ft: number;
  overWater: boolean;
  /** Seen from outside. */
  outside: boolean;
  struck: number;
  /** Everything has stopped; only the river is left. */
  still: boolean;
}

export type Callout = keyof typeof VOICE;

/**
 * All sound. The radio is the real tape and is never slowed down or speeded up. Everything else
 * (air, engines, birds, water) is made here from noise and a few oscillators.
 */
export class Sound {
  ctx: AudioContext | null = null;
  readonly volume = { radio: 1, voice: 0.8, world: 0.8 };
  private tape: AudioBuffer | null = null;
  private words: AudioBuffer | null = null;
  private master!: GainNode;
  private world!: GainNode;
  private onAir: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private g: Record<string, GainNode> = {};
  private f: Record<string, BiquadFilterNode> = {};
  private osc: OscillatorNode[] = [];
  private noise!: AudioBuffer;
  private raw: Record<string, ArrayBuffer> = {};
  private saying = 0;
  onError: (what: string) => void = () => {};
  /** Something else took the sound away: a phone call, an alarm, a voice assistant. */
  onSilenced: () => void = () => {};
  private resting = false;

  /**
   * Fetch the recordings and unpack them, both while the city is still loading, so the first tap has
   * nothing to wait for. They are 24 kHz, and unpacked at that rate they take half the memory.
   */
  async fetch(base: string) {
    const open = async (n: string) => {
      const r = await fetch(`${base}audio/${n}.mp3`);
      if (!r.ok) throw new Error(`${n}.mp3: ${r.status}`);
      const raw = await r.arrayBuffer();
      try {
        return await new OfflineAudioContext(1, 1, 24000).decodeAudioData(raw.slice(0));
      } catch {
        // Then with the real thing, once there is one.
        this.raw[n] = raw;
        return null;
      }
    };
    [this.tape, this.words] = await Promise.all([open("radio"), open("voice")]);
  }

  /** Must be called from a tap or a key, or the browser keeps us silent. */
  async unlock() {
    if (!this.ctx) {
      // Keep playing with the ring switch off: the radio is half the game.
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) nav.audioSession.type = "playback";
      let c: AudioContext | null = null;
      try {
        c = new AudioContext({ latencyHint: "interactive" });
        this.osc = [];
        this.build(c);
        // Only now. A phone without a working speaker gives out half a sound system, and the game flies silent.
        this.ctx = c;
      } catch (e) {
        // Browsers count them, and give out only a few.
        void c?.close().catch(() => {});
        return this.onError(`no sound: ${e}`);
      }
    }
    if (this.ctx.state !== "running") await this.ctx.resume().catch((e) => this.onError(`resume: ${e}`));
    await this.decode();
  }

  private async decode() {
    const open = async (n: string) => {
      const b = this.raw[n];
      if (!b) return null;
      delete this.raw[n];
      return this.ctx!.decodeAudioData(b);
    };
    try {
      this.tape ??= await open("radio");
      this.words ??= await open("voice");
    } catch (e) {
      this.onError(`decode: ${e}`);
    }
  }

  /** Somebody is on the radio. */
  get talking() {
    return !!this.onAir;
  }

  get ready() {
    return !!this.tape;
  }

  private build(c: AudioContext) {
    if (!(c.sampleRate > 0)) throw new Error(`a sample rate of ${c.sampleRate}`);
    // Our own falling asleep and waking comes by here too, and late. Only a silence that lasts is somebody else's doing.
    c.onstatechange = () => setTimeout(() => c.state !== "running" && !this.resting && this.onSilenced(), 300);
    this.master = c.createGain();
    const lim = c.createDynamicsCompressor();
    lim.threshold.value = -10;
    lim.ratio.value = 8;
    lim.attack.value = 0.003;
    lim.release.value = 0.2;
    this.master.connect(lim).connect(c.destination);
    this.world = c.createGain();
    this.world.connect(this.master);
    // Four seconds of pink-ish noise, looped at different places for each layer.
    const n = c.sampleRate * 4;
    this.noise = c.createBuffer(1, n, c.sampleRate);
    const d = this.noise.getChannelData(0);
    let a = 0;
    let b = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      a = 0.985 * a + 0.09 * w;
      b = 0.75 * b + 0.25 * w;
      d[i] = a * 1.6 + b * 0.5 + w * 0.05;
    }
    // Close the loop without a click.
    for (let i = 0; i < 2000; i++) d[n - 2000 + i] = d[n - 2000 + i] * (1 - i / 2000) + d[i] * (i / 2000);
    const layer = (name: string, type: BiquadFilterType, hz: number, q: number, pan = 0) => {
      const s = c.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.value = hz;
      f.Q.value = q;
      const g = c.createGain();
      g.gain.value = 0;
      s.connect(f).connect(g);
      if (pan && c.createStereoPanner) {
        const p = c.createStereoPanner();
        p.pan.value = pan;
        g.connect(p).connect(this.world);
      } else g.connect(this.world);
      s.start(0, Math.random() * 3);
      this.g[name] = g;
      this.f[name] = f;
    };
    layer("air", "bandpass", 420, 0.35);
    layer("hiss", "highpass", 2600, 0.3);
    // Air through a gap by the window: its note is the speed, and after the birds it is the clearest thing to fly by.
    layer("wind", "bandpass", 500, 9);
    // The river going by underneath.
    layer("rush", "bandpass", 1500, 0.5);
    layer("rumble", "lowpass", 95, 0.7);
    layer("buffet", "bandpass", 46, 1.6);
    layer("roarL", "lowpass", 380, 0.4, -0.35);
    layer("roarR", "lowpass", 380, 0.4, 0.35);
    layer("water", "bandpass", 850, 0.25);
    layer("lap", "bandpass", 480, 0.5);
    for (const [i, pan] of [-0.4, 0.4].entries()) {
      const o = c.createOscillator();
      o.type = "sawtooth";
      const f = c.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 900;
      const g = c.createGain();
      g.gain.value = 0;
      o.connect(f).connect(g);
      const p = c.createStereoPanner?.();
      if (p) {
        p.pan.value = pan;
        g.connect(p).connect(this.world);
      } else g.connect(this.world);
      o.start();
      this.osc.push(o);
      this.g[`fan${i}`] = g;
    }
  }

  private set(name: string, v: number, tau = 0.08) {
    this.g[name].gain.setTargetAtTime(v, this.ctx!.currentTime, tau);
  }

  /** Follow the airplane. Call once a frame. */
  update(s: AirSound) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const v = clamp(s.tas / 110, 0, 1.4);
    const v2 = v * v;
    const out = s.outside ? 0.55 : 1;
    const still = s.still ? 0 : 1;
    this.set("air", 0.20 * v2 * out * still);
    this.f.air.frequency.setTargetAtTime(260 + 420 * v, t, 0.1);
    this.set("hiss", 0.030 * v2 * v * out * still);
    this.set("rumble", (0.10 * v2 * (0.4 * s.gear + 0.10 * s.flap + 0.6 * s.sbrk) + (s.onGround ? 0.38 * clamp(s.gs / 60, 0, 1) : 0)) * still);
    // From 110 to 250 knots about an octave and a half. Loud enough only once the engines are not.
    const whine = clamp((s.kt - 70) / 70, 0, 1) * (1 - 0.75 * clamp((Math.max(s.n1[0], s.n1[1]) - 35) / 40, 0, 1));
    this.set("wind", s.inWater || s.onGround ? 0 : 0.34 * whine * (0.6 + 0.4 * v) * out * still, 0.12);
    this.f.wind.frequency.setTargetAtTime(250 * Math.pow(2, clamp(s.kt - 100, 0, 170) / 95), t, 0.06);
    const low = s.overWater && !s.onGround && !s.inWater ? clamp(1 - s.ft / 60, 0, 1) : 0;
    this.set("rush", 0.42 * low * low * clamp(s.gs / 65, 0, 1.2) * still, 0.07);
    this.f.rush.frequency.setTargetAtTime(900 + 1300 * low, t, 0.1);
    // First a murmur in the seat, three and a half degrees before the wing lets go, and then no mistaking it.
    const near = clamp((3.6 - s.margin) / 3.6, 0, 1);
    this.set("buffet", (s.tas > 25 && !s.inWater ? near * (0.55 + 1.15 * near) : 0) * still, 0.05);
    for (let i = 0; i < 2; i++) {
      const n = clamp((s.n1[i] - 12) / 80, 0, 1.1);
      // After the birds the left engine still grinds along, out of balance.
      const hurt = s.struck > 0 && i === 0 && s.n1[0] > 20 ? 0.05 * (0.6 + 0.4 * Math.sin(t * 41) * Math.sin(t * 7)) : 0;
      this.set(i ? "roarR" : "roarL", (0.45 * n * n + hurt) * (s.outside ? 1.3 : 1) * still, 0.1);
      this.osc[i].frequency.setTargetAtTime(58 + 122 * n, t, 0.12);
      this.set(`fan${i}`, 0.030 * n * n * still, 0.12);
    }
    const wet = s.inWater ? clamp(s.gs / (110 * KT), 0, 1) : 0;
    this.set("water", 0.95 * Math.sqrt(wet) * (wet > 0.01 ? 1 : 0), 0.06);
    this.f.water.frequency.setTargetAtTime(420 + 900 * wet, t, 0.1);
    this.set("lap", s.inWater && s.gs < 6 ? 0.10 * (0.55 + 0.45 * Math.sin(t * 1.9) * Math.sin(t * 0.83 + 1)) : 0, 0.3);
    // The tape comes first: everything else steps back while somebody is talking.
    // The river is loud, and what it would drown is somebody asking where the airplane went.
    this.world.gain.setTargetAtTime(this.volume.world * (this.onAir ? (s.inWater ? 0.2 : 0.58) : t < this.saying ? 0.62 : 1), t, 0.12);
  }

  /** Put a real transmission on the air. */
  play(c: Call, from = 0) {
    this.cut();
    if (!this.ctx || !this.tape) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.tape;
    const gain = this.ctx.createGain();
    const t = this.ctx.currentTime;
    const len = c.dur - from;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(1.15 * this.volume.radio, t + 0.012);
    gain.gain.setValueAtTime(1.15 * this.volume.radio, t + Math.max(0.02, len - 0.02));
    gain.gain.linearRampToValueAtTime(0, t + len);
    src.connect(gain).connect(this.master);
    src.start(t, c.at + from, len);
    const me = { src, gain };
    this.onAir = me;
    src.onended = () => {
      if (this.onAir === me) this.onAir = null;
    };
  }

  /** The transmission breaks off. */
  cut() {
    if (!this.onAir || !this.ctx) return;
    const { src, gain } = this.onAir;
    const t = this.ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setTargetAtTime(0, t, 0.008);
    src.stop(t + 0.06);
    this.onAir = null;
  }

  say(w: Callout, level = 1) {
    if (!this.ctx || !this.words || !this.volume.voice) return;
    const t = this.ctx.currentTime;
    if (t < this.saying) return;
    const [at, len] = VOICE[w];
    const src = this.ctx.createBufferSource();
    src.buffer = this.words;
    const g = this.ctx.createGain();
    g.gain.value = 0.75 * this.volume.voice * level;
    src.connect(g).connect(this.master);
    src.start(t, at, len);
    this.saying = t + len;
  }

  /** The flight deck's single chime. */
  chime() {
    if (!this.ctx || !this.volume.voice) return;
    const c = this.ctx;
    const t = c.currentTime;
    for (const [hz, v] of [[784, 0.10], [1568, 0.035], [2352, 0.012]]) {
      const o = c.createOscillator();
      o.frequency.value = hz;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(v * this.volume.voice, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + 0.8);
    }
  }

  /** Under 120 and under 250. One low note, and an octave over it, and nothing more. */
  good() {
    if (!this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime;
    for (const [hz, v, len] of [[196, 0.2, 2.6], [392, 0.075, 1.9], [588, 0.022, 1.2]]) {
      const o = c.createOscillator();
      o.frequency.value = hz;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(v, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + len + 0.05);
    }
  }

  /** Something went by, close. Weight 0 to 1. */
  whoosh(weight: number) {
    if (!this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = 0.8;
    f.frequency.setValueAtTime(320, t);
    f.frequency.exponentialRampToValueAtTime(1500, t + 0.35);
    f.frequency.exponentialRampToValueAtTime(240, t + 1.1);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35 + 0.75 * weight, t + 0.38);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    s.connect(f).connect(g).connect(this.world);
    s.start(t, Math.random() * 2, 1.3);
  }

  /** A dull blow: birds, wheels, the river. Weight 0 to 1. */
  thump(weight: number, hz = 70, bright = 0.3) {
    if (!this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(hz * 1.7, t);
    o.frequency.exponentialRampToValueAtTime(hz * 0.5, t + 0.22);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.95 * weight, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22 + weight * 0.25);
    o.connect(g).connect(this.world);
    o.start(t);
    o.stop(t + 0.7);
    this.burst(weight * bright, 260 + 900 * bright, 0.05 + 0.12 * weight);
  }

  /** A burst of noise. */
  burst(level: number, hz: number, seconds: number, q = 0.4) {
    if (!this.ctx || level <= 0) return;
    const c = this.ctx;
    const t = c.currentTime;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = hz;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(level * 1.6, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    s.connect(f).connect(g).connect(this.world);
    s.start(t, Math.random() * 3, seconds + 0.05);
  }

  /** Hull on water. */
  splash(weight: number) {
    this.thump(clamp(0.45 + weight * 0.55, 0, 1), 48, 0.5);
    this.burst(0.5 + 0.7 * weight, 700, 0.9 + weight * 1.3, 0.2);
    this.burst(0.25 + 0.35 * weight, 2400, 1.4 + weight, 0.2);
  }

  /** Quiet and out of the way: a phone call, another app, the pause screen. */
  async pause(on: boolean) {
    // It could not start before: during a call, or while the headphones were connecting. Every flight asks again.
    if (!this.ctx) return on ? undefined : this.unlock();
    this.resting = on;
    try {
      // Asked for whatever it says it is: one that is still falling asleep calls itself running.
      await (on ? this.ctx.suspend() : this.ctx.resume());
      // Changed again while that was going on: the last word counts.
      if (this.resting !== on) await (this.resting ? this.ctx.suspend() : this.ctx.resume());
    } catch (e) {
      this.onError(`pause: ${e}`);
    }
  }
}
