// Collision surfaces sampled by the body and bike solvers.
import { BEAR, BULL, CAR_BODY, SCOOTER_BODY, CART, CANDLE_HALF_WIDTH } from './dimensions.ts';
import { candleAt, type Zone } from './course.ts';
import type { Loc, Track } from './track.ts';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export interface Box {
  s: number;
  d: number;
  hs: number;
  hd: number;
  h: number;
  vs: number;
  car?: boolean;
  /** A mattress or an airbag: it gives, and throws you back up. */ soft?: boolean;
}
/** The street around one point: a tilted plane, how far across it is, and where the wall stands. */
export interface Spot {
  l: Loc;
  x: number;
  z: number;
  y: number;
  gx: number;
  gz: number;
  nx: number;
  ny: number;
  nz: number;
  wall: number;
}
export const spot = (): Spot => ({
  l: { s: 0, d: 0, tx: 1, tz: 0, hw: 0 },
  x: 0,
  z: 0,
  y: 0,
  gx: 0,
  gz: 0,
  nx: 0,
  ny: 1,
  nz: 0,
  wall: 9,
});
/** Numbers for the things that stand still, after those that move: the desks from here, the red candles from there. */
export const DESK = 1000,
  CANDLE = 1100;
export class Land {
  readonly track: Track;
  constructor(track: Track) {
    this.track = track;
  }
  look(x: number, z: number, hint: number, o: Spot) {
    const t = this.track,
      l = t.locate(x, z, hint, o.l),
      y = t.height(l.s, l.d),
      soft = (a: number, b: number) => clamp(Math.abs(a) < Math.abs(b) ? a : b, -0.8, 0.8); // the far side of a ramp is a drop, not a slope
    const ys = soft((t.height(l.s + 0.2, l.d) - y) / 0.2, (y - t.height(l.s - 0.2, l.d)) / 0.2),
      yd = clamp(soft((t.height(l.s, l.d + 0.1) - y) / 0.1, (y - t.height(l.s, l.d - 0.1)) / 0.1), -0.2, 0.2); // a kerb is too short to be a slope
    o.x = x;
    o.z = z;
    o.y = y;
    o.gx = ys * l.tx - yd * l.tz;
    o.gz = ys * l.tz + yd * l.tx;
    const n = Math.hypot(o.gx, 1, o.gz);
    o.nx = -o.gx / n;
    o.ny = 1 / n;
    o.nz = -o.gz / n;
    o.wall = t.edge(l.s) + (t.isCrooked(l.s) ? 1.3 : 0.25);
    return o;
  }
  /** Everything solid within reach of `s` at time `t`. `down`: the one of the moving things that has been knocked over, and when. */
  boxes(s: number, t: number, down: { i: number; t: number } | null = null): Box[] {
    const T = this.track,
      out: Box[] = [],
      near = (q: number) => Math.abs(q - s) < 24;
    for (const c of T.parked)
      if (near(c.s)) out.push({ s: c.s, d: c.d, hs: CAR_BODY.hs, hd: CAR_BODY.hd, h: CAR_BODY.h, vs: 0, car: true });
    T.moving.forEach((c, i) => {
      // What has been knocked over slides a little way and lies there.
      const hit = down?.i === i && t > down.t ? t - down.t : 0,
        q = T.carAt(c, t - hit) + (hit && !c.beast && !c.whale ? 2.6 * (1 - Math.exp(-hit * 2.2)) : 0);
      if (!near(q)) return;
      const { hs, hd, h } = c.beast
        ? c.beast === 'bull'
          ? BULL
          : BEAR
        : c.scooter
          ? SCOOTER_BODY
          : c.cart
            ? CART
            : CAR_BODY;
      out.push({
        s: q,
        d: T.carD(c, t - hit),
        hs,
        hd,
        h: hit && !c.beast && !c.whale ? 0.5 : h,
        vs: hit ? 0 : T.carV(c, t),
        car: !c.beast && !c.cart && !c.scooter && !c.whale && !hit,
      });
    });
    for (const c of T.fixed) if (near(c.s)) out.push({ ...c, vs: 0 });
    const S = T.course.startups;
    for (const c of S?.candles ?? [])
      if (near(c.s))
        out.push({ s: c.s, d: c.d, hs: CANDLE_HALF_WIDTH, hd: CANDLE_HALF_WIDTH, h: candleAt(c, t), vs: 0 });
    const zone = (z: Zone, h: number, soft: boolean) =>
      Math.abs(z.s + z.len / 2 - s) < 24 + z.len / 2 &&
      out.push({ s: z.s + z.len / 2, d: z.d, hs: z.len / 2, hd: z.w / 2, h, vs: 0, soft });
    if (S) zone(S.judges, S.judges.h * 0.7, false);
    if (S?.box) for (const e of [-1, 1]) zone({ ...S.box, d: S.box.d + (e * S.box.w) / 2, w: 0.12 }, S.box.h, false);
    for (const g of S?.gates ?? [])
      if (near(g.s))
        for (const d of g.doors)
          for (const e of [-1, 1])
            out.push({ s: g.s, d: d + e * (g.w / 2 + 0.06), hs: 0.05, hd: 0.05, h: 2.85, vs: 0 });
    if (S?.bed) zone(S.bed, S.bed.h, true);
    if (S?.soft) zone(S.soft, S.soft.h, true);
    for (const c of T.posts) {
      const r = c.tree ? 0.14 : 0.07;
      if (near(c.s)) out.push({ s: c.s, d: c.d, hs: r, hd: r, h: 4, vs: 0 });
    }
    S?.desks.forEach((c, i) => {
      if (!near(c.s)) return;
      const over = down?.i === DESK + i && t > down.t + 0.2;
      // On its side, the top is a low wall just beyond where it stood.
      out.push(
        over
          ? { s: c.s + 1.2, d: c.d, hs: 0.5, hd: c.hd, h: 0.75, vs: 0 }
          : { s: c.s, d: c.d, hs: c.hs, hd: c.hd, h: c.h * 0.65, vs: 0 },
      );
    });
    return out;
  }
}
/** Is this ball inside a car, a desk or a wall? Leaves the way out in `hit`. */
export const hit = { nx: 0, ny: 0, nz: 0, deep: 0, vx: 0, vz: 0, soft: false };
export function inside(g: Spot, B: Box[], x: number, y: number, z: number, r: number, over = false) {
  const l = g.l,
    dx = x - g.x,
    dz = z - g.z,
    s = l.s + dx * l.tx + dz * l.tz,
    d = l.d - dx * l.tz + dz * l.tx,
    high = y - (g.y + g.gx * dx + g.gz * dz);
  hit.vx = hit.vz = 0;
  hit.soft = false;
  if (Math.abs(d) + r > g.wall) {
    const q = -Math.sign(d);
    hit.nx = -l.tz * q;
    hit.ny = 0;
    hit.nz = l.tx * q;
    hit.deep = Math.abs(d) + r - g.wall;
    return true;
  }
  for (const b of B) {
    const ds = s - b.s,
      dd = d - b.d,
      a = b.hs + r - Math.abs(ds),
      c = b.hd + r - Math.abs(dd),
      // Lower deck at either end of a car with sloping glass up to the roof.
      deck = b.car ? clamp((Math.abs(ds) - CAR_BODY.roofHalfLength) / CAR_BODY.glassLength, 0, 1) : 0,
      top = b.h - deck * CAR_BODY.deckDrop + r - high;
    if (a <= 0 || c <= 0 || top <= 0) continue;
    const crossing = over && b.car;
    if (crossing && top > 0.4) continue; // legs can trail over the bumper
    hit.soft = !!b.soft;
    hit.vx = l.tx * b.vs;
    hit.vz = l.tz * b.vs;
    if (crossing || (top < a && top < c)) {
      const slope = deck > 0 && deck < 1 ? Math.sign(ds) * (CAR_BODY.deckDrop / CAR_BODY.glassLength) : 0,
        nx = slope * l.tx - g.gx,
        nz = slope * l.tz - g.gz,
        ny = slope ? 1 / Math.hypot(nx, 1, nz) : g.ny;
      hit.nx = nx * ny;
      hit.ny = ny;
      hit.nz = nz * ny;
      hit.deep = top * ny;
    } else if (a < c) {
      const q = Math.sign(ds) || -1;
      hit.nx = l.tx * q;
      hit.ny = 0;
      hit.nz = l.tz * q;
      hit.deep = a;
    } else {
      const q = Math.sign(dd) || 1;
      hit.nx = -l.tz * q;
      hit.ny = 0;
      hit.nz = l.tx * q;
      hit.deep = c;
    }
    return true;
  }
  return false;
}
