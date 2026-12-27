import { milePaths } from "./line.ts";

/** What stands on the picture people send. */
export interface Card {
  /** GOOD, or the challenge's name. */
  head: string;
  /** 75, or "12 seconds". */
  value: string;
  color: string;
  lines: string[];
  small: string;
  tail: readonly (readonly number[])[] | null;
}
export const W = 1200;
export const H = 630;
const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** Drawn on the device from the game's own picture. `sky` has to hold a frame drawn in this same moment. */
export function makePicture(sky: HTMLCanvasElement, card: Card): Promise<Blob | null> {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const k = Math.max(W / sky.width, H / sky.height);
  g.drawImage(sky, (W - sky.width * k) / 2, (H - sky.height * k) / 2, sky.width * k, sky.height * k);
  const shade = (x0: number, y0: number, x1: number, y1: number, stops: [number, number][]) => {
    const q = g.createLinearGradient(x0, y0, x1, y1);
    for (const [at, a] of stops) q.addColorStop(at, `rgba(8,13,18,${a})`);
    g.fillStyle = q;
    g.fillRect(0, 0, W, H);
  };
  shade(0, 0, 760, 0, [[0, 0.82], [0.5, 0.55], [1, 0]]);
  shade(0, H, 0, 330, [[0, 0.86], [0.45, 0.5], [1, 0]]);
  const text = (s: string, x: number, y: number, size: number, weight: number, color: string) => {
    g.font = `${weight} ${size}px ${FONT}`;
    g.fillStyle = color;
    g.fillText(s, x, y);
    return g.measureText(s).width;
  };
  const wide = text(card.head, 60, 132, 92, 700, card.color);
  // A long name leaves no room beside it.
  if (wide < 520) text(card.value, 60 + wide + 26, 132, 92, 300, "#F4F7F9");
  else text(card.value, 60, 214, 64, 300, "#F4F7F9");
  let y = wide < 520 ? 196 : 270;
  for (const l of card.lines) {
    text(l, 62, y, 32, 550, "#F4F7F9");
    y += 45;
  }
  if (card.tail?.length) {
    const m = milePaths(card.tail, W - 124, 130);
    g.save();
    g.translate(62, 398);
    g.lineJoin = "round";
    const line = (d: string, color: string, width: number, dash: number[] = []) => {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.setLineDash(dash);
      g.stroke(new Path2D(d));
    };
    line(`M0 132H${W - 124}`, "#6F93B8", 3);
    line(m.real, "#BAC6CF", 3, [6, 8]);
    line(m.mine, "#F4F7F9", 5);
    g.restore();
    const tag = (t: string, y: number, up: boolean, weight: number, color: string) => {
      g.textAlign = up ? "left" : "right";
      text(t, 62 + m.x + (up ? 12 : -12), 398 + (up || !m.under(y, 26) ? y - 12 : y + 32), 24, weight, color);
      g.textAlign = "left";
    };
    tag("you", m.you, m.up, 600, "#F4F7F9");
    tag("the real one", m.them, !m.up, 500, "#BAC6CF");
  }
  text(card.small, 62, 588, 24, 500, "#D6DFE6");
  g.textAlign = "right";
  text("au12.github.io/Unable", W - 62, 588, 24, 500, "#D6DFE6");
  return new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
}
