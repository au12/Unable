import type { Job } from "./worker.ts";
import type { World } from "./unfold.ts";

export type Format = "bc1" | "etc2" | "rgba";
export interface Loaded {
  world: World;
  waves: { levels: Uint8Array[]; size: number };
  shore: Uint8Array;
}

/** Fetches the world and hands it over in pieces. Terrain pictures arrive nearest the runway first. */
export class WorldLoader {
  onProgress: (share: number) => void = () => {};
  onTile: (layer: number, data: Uint8Array) => void = () => {};
  private workers: Worker[] = [];
  private readonly base: string;
  private readonly make: () => Worker;

  constructor(base: string, make: () => Worker) {
    this.base = base;
    this.make = make;
  }

  private ask<T>(w: Worker, job: Job, transfer: Transferable[] = []): Promise<T> {
    return new Promise((ok, no) => {
      w.onmessage = (e) => (e.data.kind === "error" ? no(new Error(`${e.data.job}: ${e.data.message}`)) : ok(e.data));
      w.onerror = (e) => no(new Error(e.message || "a worker stopped"));
      w.postMessage(job, transfer);
    });
  }

  private async get(name: string, tick: (bytes: number) => void): Promise<ArrayBuffer> {
    const r = await fetch(this.base + name);
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    if (!r.body) return r.arrayBuffer();
    const parts: Uint8Array[] = [];
    let n = 0;
    const read = r.body.getReader();
    for (;;) {
      const { done, value } = await read.read();
      if (done) break;
      parts.push(value);
      n += value.length;
      tick(value.length);
    }
    const o = new Uint8Array(n);
    let at = 0;
    for (const p of parts) {
      o.set(p, at);
      at += p.length;
    }
    return o.buffer;
  }

  /** Resolves when everything but the pictures is ready; `pictures` resolves when they are too. `again` sends some of them once more. */
  async start(format: Format, total = 17.7e6): Promise<Loaded & { pictures: Promise<void>; again: (which: number[]) => Promise<void> }> {
    let got = 0;
    let done = 0;
    const tick = (n: number) => {
      got += n;
      this.onProgress(Math.min(1, (got / total) * 0.6 + (done / 196) * 0.4));
    };
    const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    this.workers = Array.from({ length: n }, this.make);
    const [first] = this.workers;
    const tilesP = this.get("world/tiles.bin", tick);
    const wavesP = this.ask<{ waves: Loaded["waves"] }>(this.workers[n - 1], { kind: "waves" });
    const raw = await this.get("world/world.bin", tick);
    const waves = (await wavesP).waves;
    const { world } = await this.ask<{ world: World }>(first, { kind: "world", data: raw }, [raw]);
    const tiles = await tilesP;
    const s = world.shore;
    const { data: shore } = await this.ask<{ data: Uint8Array }>(first, { kind: "shore", data: tiles.slice(s.at, s.at + s.len), cols: s.cols, size: s.size, count: world.tiles.length });
    const codec = new URL(this.base + "codec.wasm", location.href).href;
    const pieces = world.tiles.map((t, layer) => ({ ...t, layer }));
    const send = (queue: typeof pieces, workers: Worker[]) =>
      Promise.all(
        workers.map(async (w) => {
          for (let t = queue.shift(); t; t = queue.shift()) {
            const data = tiles.slice(t.at, t.at + t.len);
            const r = await this.ask<{ data: Uint8Array }>(w, { kind: "tile", layer: t.layer, data, format, codec }, [data]);
            this.onTile(t.layer, r.data);
            done++;
            tick(0);
          }
          w.terminate();
        }),
      );
    const pictures = send([...pieces].sort((a, b) => a.at - b.at), this.workers).then(() => {
      this.workers = [];
    });
    const again = async (which: number[]) => void (await send(which.map((k) => pieces[k]), [this.make()]));
    return { world, waves, shore, pictures, again };
  }
}
