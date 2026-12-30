// The rideable street: a real centreline with width and height, plus everything you can hit.
import type { Hill } from './hill.ts';
import { PLAIN, course, type Course, type Draw, type MovingCar, type Ramp } from './course.ts';
import { METEOR, QUAKE, WET, storm } from './storm.ts';

export interface Loc {
  s: number;
  d: number;
  tx: number;
  tz: number;
  hw: number;
}
export interface ParkedCar {
  s: number;
  d: number;
  look: number;
}

export { CAR_L, CAR_W } from './dimensions.ts';
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Height of whichever ramp is under this spot. */
export function rampAt(ramps: Ramp[], s: number, d: number): number {
  for (const r of ramps)
    if (s >= r.s && s <= r.s + r.len && Math.abs(d - r.d) < r.w / 2) {
      const t = (s - r.s) / r.len;
      return r.h * t * (0.45 + 0.55 * t) * Math.min(1, (r.w / 2 - Math.abs(d - r.d)) / 0.16);
    }
  return 0;
}

/** Metres at which a wary bear sees you, and the seconds it takes to step across. */
const NOTICE = 34,
  STEP = 1.1;
export interface Post {
  s: number;
  d: number;
  tree?: boolean;
}
export class Track {
  readonly n: number;
  readonly step: number;
  readonly length: number;
  start = 0;
  finish = 0;
  ramps: Ramp[] = [];
  readonly parked: ParkedCar[] = [];
  moving: MovingCar[] = [];
  /** Thin things to ride into. A tree is a tree, and the email knows the difference. */
  posts: Post[] = [];
  /** Bolted down beside the road, where only a falling body gets to: trees, hydrants, junction boxes. The street fills this in as it is built. */
  readonly fixed: { s: number; d: number; hs: number; hd: number; h: number }[] = [];
  private rooted: Post[] = []; // the posts that stand there whatever the level
  readonly hill: Hill;
  course!: Course;
  /** Which level this is, and what is in the news. */ draw!: Draw;
  private cross: number[];
  private p: Float32Array;

  constructor(hill: Hill, draw: Draw = PLAIN) {
    this.hill = hill;
    this.p = hill.f32('path');
    this.n = this.p.length / 4;
    this.step = hill.meta.step;
    this.length = (this.n - 1) * this.step;
    this.cross = Object.values(hill.meta.s);
    const cars = hill.f32('cars');
    for (let i = 0; i < cars.length; i += 3) this.parked.push({ s: cars[i], d: cars[i + 1], look: cars[i + 2] });
    const trees = hill.i16('trees'),
      lamps = hill.f32('lamps');
    const post = (x: number, z: number, tree = false) => {
      const l = this.locateGlobal(x, z);
      if (Math.abs(l.d) < l.hw + hill.meta.walk && Math.abs(l.d) > l.hw)
        this.rooted.push(tree ? { s: l.s, d: l.d, tree } : { s: l.s, d: l.d });
    };
    for (let i = 0; i < trees.length; i += 4)
      if (trees[i] > -600 && trees[i] < (hill.meta.id ? 18500 : 12000) && Math.abs(trees[i + 2]) < 3000)
        post(trees[i] / 20, trees[i + 2] / 20, true);
    for (let i = 0; i < lamps.length; i += 4) post(lamps[i], lamps[i + 2]);
    this.set(draw);
    this.findBends();
  }
  /** Put another level, or another headline, on the same street. */
  set(draw: Draw) {
    const c = (this.course = course(this.hill.meta, draw));
    this.draw = draw;
    if (draw.mode === 'hard' && c.startups) {
      c.storm = storm(c, draw);
      if (c.storm.rain) c.grip *= WET;
    }
    this.start = c.start;
    this.finish = c.finish;
    this.ramps = c.ramps;
    this.moving = c.moving;
    this.posts = [...this.rooted];
    for (const q of c.startups?.signs ?? [])
      for (const sd of [-1, 1]) this.posts.push({ s: q.s, d: sd * 6.35 }, { s: q.at, d: sd * 6.9 });
    for (const g of c.startups?.gates ?? [])
      if (g.s < c.startups!.hall[0]) for (const sd of [-1, 1]) this.posts.push({ s: g.s, d: sd * 6.35 });
    this.posts.sort((a, b) => a.s - b.s);
  }

  /** Where the tight bends are at their tightest. */
  readonly bends: { s: number; k: number }[] = [];
  private findBends() {
    const [a, b] = this.hill.meta.crooked;
    let top = 0,
      at = 0;
    for (let s = a; s < b + 3; s += 0.5) {
      const k = this.curvature(s);
      if (Math.sign(k) !== Math.sign(top) || Math.abs(k) < 0.03) {
        if (Math.abs(top) > 0.12) this.bends.push({ s: at, k: top });
        top = 0;
      }
      if (Math.abs(k) > Math.abs(top)) {
        top = k;
        at = s;
      }
    }
  }
  /** How far from the middle you can ride: the hedge on the crooked block, the house fronts elsewhere. The two blend, so there is no invisible step. */
  edge(s: number) {
    const [a, b] = this.hill.meta.crooked,
      open = Math.max(a - s, s - b),
      t = clamp(open / 11, 0, 1);
    let e = this.at(s).hw + 0.1 + (this.hill.meta.walk - 0.1) * t * t * (3 - 2 * t);
    for (const q of this.course.tight) {
      const u = clamp(Math.max(q.a - s, s - q.b) / 5, 0, 1);
      if (u < 1) e = Math.min(e, this.at(s).hw + q.walk + (this.hill.meta.walk - q.walk) * u * u * (3 - 2 * u));
    }
    return e;
  }
  isCrooked(s: number) {
    const c = this.hill.meta.crooked;
    return s > c[0] && s < c[1];
  }

  /** Centreline sample: x, y, z, half width, unit tangent, right vector via (-tz, tx). */
  at(s: number, out = { x: 0, y: 0, z: 0, hw: 0, tx: 0, tz: 0 }) {
    const f = clamp(s / this.step, 0, this.n - 1.001),
      i = Math.floor(f),
      t = f - i,
      a = i * 4,
      b = a + 4,
      p = this.p;
    out.x = p[a] + (p[b] - p[a]) * t;
    out.y = p[a + 1] + (p[b + 1] - p[a + 1]) * t;
    out.z = p[a + 2] + (p[b + 2] - p[a + 2]) * t;
    out.hw = p[a + 3] + (p[b + 3] - p[a + 3]) * t;
    // Blend neighbouring segment directions so the tangent turns smoothly.
    const i0 = Math.max(0, i - 1) * 4,
      i3 = Math.min(this.n - 1, i + 2) * 4;
    const x1 = p[b] - p[i0],
      z1 = p[b + 2] - p[i0 + 2],
      x2 = p[i3] - p[a],
      z2 = p[i3 + 2] - p[a + 2];
    const tx = x1 * (1 - t) + x2 * t,
      tz = z1 * (1 - t) + z2 * t,
      L = Math.hypot(tx, tz) || 1;
    out.tx = tx / L;
    out.tz = tz / L;
    return out;
  }

  point(s: number, d: number) {
    const a = this.at(s);
    return { x: a.x - a.tz * d, z: a.z + a.tx * d, y: this.height(s, d) };
  }

  private search(x: number, z: number, i0: number, i1: number, out: Loc): Loc {
    let best = Infinity,
      bi = i0,
      bt = 0;
    const p = this.p;
    for (let i = i0; i < i1; i++) {
      const a = i * 4,
        ex = p[a + 4] - p[a],
        ez = p[a + 6] - p[a + 2];
      const t = clamp(((x - p[a]) * ex + (z - p[a + 2]) * ez) / (ex * ex + ez * ez), 0, 1);
      const dx = x - p[a] - ex * t,
        dz = z - p[a + 2] - ez * t,
        q = dx * dx + dz * dz;
      if (q < best) {
        best = q;
        bi = i;
        bt = t;
      }
    }
    out.s = (bi + bt) * this.step;
    const c = this.at(out.s);
    out.tx = c.tx;
    out.tz = c.tz;
    out.hw = c.hw;
    out.d = Math.sign((z - c.z) * c.tx - (x - c.x) * c.tz) * Math.sqrt(best);
    return out;
  }
  /** Nearest spot on the street, searching only near a known position (cheap, and never jumps between switchbacks). */
  locate(x: number, z: number, hint: number, out: Loc = { s: 0, d: 0, tx: 1, tz: 0, hw: 0 }): Loc {
    const i = Math.floor(hint / this.step),
      r = 9;
    return this.search(x, z, clamp(i - r, 0, this.n - 2), clamp(i + r, 1, this.n - 1), out);
  }
  locateGlobal(x: number, z: number): Loc {
    return this.search(x, z, 0, this.n - 1, { s: 0, d: 0, tx: 1, tz: 0, hw: 0 });
  }

  ramp(s: number, d: number): number {
    return rampAt(this.ramps, s, d);
  }
  /** Distance to the nearest cross street centre; kerbs stop there. */
  crossing(s: number) {
    let m = 1e9;
    for (const c of this.cross) m = Math.min(m, Math.abs(s - c));
    return m;
  }
  height(s: number, d: number) {
    // A kerb is a short, steep bevel, not a step: a tyre rolls over it.
    const a = this.at(s),
      up = clamp((Math.abs(d) - a.hw) / 0.22 + 0.5, 0, 1),
      c = this.hill.meta.crooked,
      open = this.course.startups?.hall,
      along = Math.min(
        clamp((this.crossing(s) - 8.6) / 0.8, 0, 1),
        clamp(Math.max(c[0] - s, s - c[1]) / 0.8, 0, 1),
        open ? clamp(Math.max(open[0] - 4 - s, s - open[1] - 3) / 0.8, 0, 1) : 1,
      );
    return a.y + this.ramp(s, d) + 0.13 * up * along;
  }
  grade(s: number) {
    return (this.at(s + 1).y - this.at(s - 1).y) / 2;
  }
  /** Signed curvature: positive turns right. */
  curvature(s: number) {
    const a = this.at(s - 1),
      ax = a.tx,
      az = a.tz,
      b = this.at(s + 1);
    return Math.atan2(ax * b.tz - az * b.tx, ax * b.tx + az * b.tz) / 2;
  }
  carAt(c: MovingCar, t: number) {
    if (c.stop) {
      const [go, halt] = c.stop,
        u = t + c.look * 1.7,
        T = go + halt,
        far = (q: number) => {
          const k = Math.min(1, (q % T) / go),
            /* away in a fifth of the time, and from full speed to nothing in a twelfth */ top = 1 / 0.86,
            f = !c.sudden
              ? k * k * (3 - 2 * k)
              : k < 0.2
                ? (top * k * k) / 0.4
                : k < 0.92
                  ? top * (k - 0.1)
                  : 1 - (top * (1 - k) ** 2) / 0.16;
          return c.v * go * (Math.floor(q / T) + f);
        };
      return clamp(c.s0 + far(u) - far(c.look * 1.7), c.min, c.max);
    }
    return clamp(c.s0 + c.v * t, c.min, c.max);
  }
  /** How fast it is going right now. */
  carV(c: MovingCar, t: number) {
    if (c.stop) return (this.carAt(c, t + 0.03) - this.carAt(c, t - 0.03)) / 0.06;
    const s = this.carAt(c, t);
    return s > c.min && s < c.max ? c.v : 0;
  }
  carD(c: MovingCar, t: number) {
    if (c.beast === 'bull') {
      /* they turn off at the next corner */ const s = this.carAt(c, t),
        k = clamp((s - c.max + 18) / 16, 0, 1),
        d = c.d + c.sway! * Math.sin((s / c.wave! + c.look * 0.37) * 6.2832);
      return d + (Math.sign(c.d) * 7.7 - d) * k * k * (3 - 2 * k);
    }
    if (c.wave) return c.d + c.sway! * Math.sin((this.carAt(c, t) / c.wave + c.look * 0.37) * 6.2832);
    const d = c.sway ? c.d + c.sway * Math.sin((t / c.beat! + c.look * 0.37) * 6.2832) : c.d;
    if (!c.seen || t < c.seen.t) return d;
    const k = Math.min(1, (t - c.seen.t) / STEP);
    return d + (c.seen.d - d) * k * k * (3 - 2 * k);
  }
  /** You at this spot: a wary bear ahead makes up its mind, once, and early enough for you to go round the other side. */
  notice(s: number, d: number, t: number, v = 15) {
    const W = this.course.storm;
    if (W) {
      for (const m of W.meteors)
        if (!m.fell && m.s - s > 5 && m.s - s < Math.max(7, v) * METEOR.lead)
          m.fell = { t: t + METEOR.fall, d: clamp(d, -2.3, 2.3) };
      for (const q of W.cracks) if (q.open === undefined && q.s - s > 0 && q.s - s < QUAKE.from) q.open = t;
    }
    for (const c of this.moving) {
      if (!c.wary || c.seen) continue;
      const gap = this.carAt(c, t) - s;
      if (gap < 4 || gap > NOTICE) continue;
      const from = this.carD(c, t);
      c.seen = { t, d: from + clamp(clamp(d, -2.4, 2.4) - from, -2.2, 2.2) };
    }
  }
  /** Nobody has been here yet. */
  forget() {
    for (const c of this.moving) delete c.seen;
    for (const m of this.course.storm?.meteors ?? []) delete m.fell;
    for (const q of this.course.storm?.cracks ?? []) delete q.open;
  }
  /** What the street did on one ride, to put back later: watching a friend, it does something else. */
  memory() {
    const seen = this.moving.map((c) => c.seen),
      W = this.course.storm,
      fell = W?.meteors.map((m) => m.fell),
      open = W?.cracks.map((q) => q.open);
    return () => {
      this.moving.forEach((c, i) => (c.seen = seen[i]));
      W?.meteors.forEach((m, i) => (m.fell = fell![i]));
      W?.cracks.forEach((q, i) => (q.open = open![i]));
    };
  }
  /** The bot's place in the lane, blended between the points in the course. */
  aim(s: number) {
    const L = this.course.line;
    for (let i = 1; i < L.length; i++)
      if (s < L[i][0]) {
        const t = clamp((s - L[i - 1][0]) / (L[i][0] - L[i - 1][0]), 0, 1);
        return L[i - 1][1] + (L[i][1] - L[i - 1][1]) * t * t * (3 - 2 * t);
      }
    return 0;
  }
}
