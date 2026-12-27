/** Heavy lifting off the main thread: opening the world and recompressing its pictures for the graphics chip. */
import { makeWaves } from "../render/waves.ts";
import { unfold } from "./unfold.ts";

interface Codec {
  memory: WebAssembly.Memory;
  pixels(): number;
  result(): number;
  encode(size: number, etc: number): number;
}
let codec: Promise<Codec> | null = null;
let canvas: OffscreenCanvas | null = null;
let ctx: OffscreenCanvasRenderingContext2D | null = null;

async function decode(data: ArrayBuffer, w: number, h: number): Promise<Uint8ClampedArray> {
  const bmp = await createImageBitmap(new Blob([data], { type: "image/webp" }), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  if (!canvas || canvas.width !== w || canvas.height !== h) {
    canvas = new OffscreenCanvas(w, h);
    ctx = canvas.getContext("2d", { willReadFrequently: true, alpha: false }) as OffscreenCanvasRenderingContext2D;
  }
  ctx!.drawImage(bmp, 0, 0);
  bmp.close();
  return ctx!.getImageData(0, 0, w, h).data;
}

export type Job =
  | { kind: "world"; data: ArrayBuffer }
  | { kind: "waves" }
  | { kind: "shore"; data: ArrayBuffer; cols: number; size: number; count: number }
  | { kind: "tile"; layer: number; data: ArrayBuffer; format: "bc1" | "etc2" | "rgba"; codec: string };

const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);

self.onmessage = async (e: MessageEvent<Job>) => {
  const j = e.data;
  try {
    if (j.kind === "world") {
      const w = unfold(j.data);
      const t: Transferable[] = [w.terrain.vertices, w.terrain.indices.buffer as ArrayBuffer];
      for (const c of w.chunks) t.push(c.vertices, c.indices.buffer as ArrayBuffer);
      post({ kind: "world", world: w }, t);
    } else if (j.kind === "waves") {
      post({ kind: "waves", waves: makeWaves() });
    } else if (j.kind === "shore") {
      const n = j.size;
      const all = await decode(j.data, j.cols * n, j.cols * n);
      const out = new Uint8Array(n * n * j.count);
      for (let k = 0; k < j.count; k++)
        for (let y = 0; y < n; y++) {
          let at = ((Math.floor(k / j.cols) * n + y) * j.cols * n + (k % j.cols) * n) * 4;
          for (let x = 0; x < n; x++, at += 4) out[k * n * n + y * n + x] = all[at];
        }
      post({ kind: "shore", data: out }, [out.buffer as ArrayBuffer]);
    } else {
      const px = await decode(j.data, 512, 512);
      if (j.format === "rgba") {
        // No compressed format here: half size, plain.
        const o = new Uint8Array(256 * 256 * 4);
        for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) for (let c = 0; c < 4; c++) o[(y * 256 + x) * 4 + c] = (px[(y * 1024 + x * 2) * 4 + c] + px[(y * 1024 + x * 2 + 1) * 4 + c] + px[(y * 1024 + x * 2 + 512) * 4 + c] + px[(y * 1024 + x * 2 + 513) * 4 + c]) >> 2;
        post({ kind: "tile", layer: j.layer, data: o }, [o.buffer as ArrayBuffer]);
        return;
      }
      codec ??= fetch(j.codec)
        .then((r) => r.arrayBuffer())
        .then((b) => WebAssembly.instantiate(b))
        .then((r) => r.instance.exports as unknown as Codec);
      const c = await codec;
      new Uint8Array(c.memory.buffer, c.pixels(), px.length).set(px);
      const len = c.encode(512, j.format === "etc2" ? 1 : 0);
      const out = new Uint8Array(c.memory.buffer, c.result(), len).slice();
      post({ kind: "tile", layer: j.layer, data: out }, [out.buffer as ArrayBuffer]);
    }
  } catch (err) {
    post({ kind: "error", job: j.kind, message: String((err as Error)?.message ?? err) });
  }
};
