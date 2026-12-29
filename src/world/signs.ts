// Drawing on canvases: signs, boards, doors and screens.
import { canvas, tex } from './textures.ts';
import { MARK, type Mark } from './logos.ts';

export type G = CanvasRenderingContext2D;
export const FONT = 'Overpass, "Arial Narrow", sans-serif',
  ORANGE = '#ff6600';
/** Draw something once on a canvas and use it as a picture. */
export const art = (w: number, h: number, fn: (g: G, w: number, h: number) => void) => {
  const [c, g] = canvas(w, h);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  fn(g, w, h);
  return tex(c, false, true);
};
export const mark = (g: G, m: Mark, x: number, y: number, size: number, col: string) => {
  g.save();
  g.translate(x - size / 2, y - size / 2);
  g.scale(size / 24, size / 24);
  g.fillStyle = col;
  g.fill(new Path2D(MARK[m]));
  g.restore();
};
/** The round Coinbase symbol: a ring, open on the right with a square cut. */
export const coinMark = (g: G, x: number, y: number, r: number, col: string) => {
  g.fillStyle = col;
  g.beginPath();
  g.arc(x, y, r, 0.36, Math.PI * 2 - 0.36);
  g.lineTo(x + r * 0.47, y - r * 0.345);
  g.arc(x, y, r * 0.5, -0.5, 0.5, true);
  g.closePath();
  g.fill();
};
export const say = (g: G, s: string, x: number, y: number, px: number, col: string, max?: number, wt = 900) => {
  g.fillStyle = col;
  g.font = `${wt} ${px}px ${FONT}`;
  g.fillText(s, x, y + px * 0.07, max);
};
