// The weather of a down market, on hard only: rain, floods, crosswinds, earthquakes and asteroids.
// Where they are comes from the seed, so a whole match rides through the same storm. When an asteroid falls is up to you: it waits until you are nearly there.
import { dice, type Course, type Draw } from './course.ts';

/** An asteroid. It picks your side of the road as you come up to it, and lies there afterwards. `fell`: when it lands, and where. */
export interface Meteor {
  s: number;
  fell?: { t: number; d: number };
}
/** Water over the road, but for a strip along one side (`side` 1: the right). */
export interface Flood {
  s: number;
  len: number;
  side: number;
}
/** A gust from the side, `dir` 1 pushing you to the right. */
export interface Gust {
  s: number;
  len: number;
  dir: number;
}
/** The road splits as you come up to it, but for the last metres on one side. `open`: when. */
export interface Crack {
  s: number;
  side: number;
  open?: number;
}
export interface Storm {
  rain: boolean;
  meteors: Meteor[];
  floods: Flood[];
  gusts: Gust[];
  cracks: Crack[];
}
/** Seconds: from the ring on the road to the bang, and from the ring to you. Metres: how far the blast reaches, and half the width of the rock. */
export const METEOR = { fall: 1.45, lead: 2.05, blast: 2.3, rock: 0.85 };
/** How far over the dry strip and the sound piece of road start, in metres from the middle. */
export const DRY = 1.0,
  SOUND = 0.7;
export const QUAKE = { from: 44, takes: 0.55 };
/** Metres a second, at its strongest. */
export const GUST = 2.5;
export const WET = 0.86;

/** What there is on this street already, which nothing may fall on: from, to. */
function busy(c: Course): [number, number][] {
  const S = c.startups!,
    out: [number, number][] = [
      [-1e9, c.start + 62],
      [S.hall[0] - 12, 1e9],
    ];
  for (const r of c.ramps) out.push([r.s - 12, r.s + r.len + 17]);
  for (const g of S.gates) out.push([g.s - 28, g.s + 5]);
  for (const z of [S.down, S.box, S.bed, S.soft]) if (z) out.push([z.s - 10, z.s + z.len + 10]);
  if (S.bell) out.push([S.bell.s - 20, S.bell.s + 16]);
  if (S.chat) out.push([S.chat[0], S.chat[1] + 30]); // nothing you could not see coming
  for (const q of S.coins) out.push([q.s - 7, q.s + 4]);
  for (const q of S.sheets ?? []) out.push([q.s - 9, q.s + 2]);
  for (const q of S.candles ?? []) out.push([q.s - 9, q.s + 3]);
  return out;
}
export function storm(c: Course, q: Draw): Storm {
  const r = dice(q.seed * 61 + q.level * 17),
    full = busy(c),
    out: Storm = { rain: !c.frozen, meteors: [], floods: [], gusts: [], cracks: [] };
  /** Somewhere free for something this long, with room to see it coming. */
  const spot = (len: number, apart = 26) => {
    const free: number[] = [];
    for (let s = c.start + 62; s < c.startups!.hall[0] - 12 - len; s += 2)
      if (!full.some(([a, b]) => s < b && s + len > a)) free.push(s);
    if (!free.length) return null;
    const s = free[Math.floor(r() * free.length)];
    full.push([s - apart, s + len + apart]);
    return s;
  };
  const side = () => (r() < 0.5 ? -1 : 1);
  // Water does not lie about in a frost. The first two levels leave one of the three out, so no two matches are alike.
  const kinds = (c.frozen ? ['gust', 'crack'] : ['flood', 'gust', 'crack']).sort(() => r() - 0.5);
  if (q.level < 3 && kinds.length > 2) kinds.pop();
  for (const k of kinds) {
    if (k === 'flood') {
      const s = spot(18) ?? spot(12, 14);
      if (s !== null) out.floods.push({ s, len: 14, side: side() });
    } else if (k === 'gust') {
      const s = spot(34, 8) ?? spot(22, 4);
      if (s !== null) out.gusts.push({ s, len: 34, dir: side() });
    } else {
      const s = spot(5) ?? spot(4, 14);
      if (s !== null) out.cracks.push({ s: s + 2, side: side() });
    }
  }
  // Later on they come in twos and threes: the next one aims at where you went to get out of the way.
  for (const n of [
    [1, 1],
    [1, 1, 1],
    [1, 2],
    [1, 2, 1],
    [1, 3, 1],
  ][q.level - 1]) {
    const s = spot(4 + (n - 1) * 17) ?? spot(4, 16);
    if (s === null) continue;
    for (let i = 0; i < n; i++) {
      const at = s + 2 + i * 17;
      if (i && full.slice(0, -1).some(([a, b]) => at - 6 < b && at + 2 > a)) break;
      out.meteors.push({ s: at });
    }
  }
  out.meteors.sort((a, b) => a.s - b.s);
  return out;
}
/** Under water here? */
export const under = (f: Flood, s: number, d: number) => s > f.s && s < f.s + f.len && d * f.side < DRY;
/** How hard it blows here, metres a second to the right. */
export const blow = (g: Gust, s: number) =>
  s > g.s && s < g.s + g.len ? g.dir * GUST * Math.sin((Math.PI * (s - g.s)) / g.len) : 0;
