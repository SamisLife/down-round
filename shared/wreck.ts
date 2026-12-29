// What a fall looks like: a loose body thrown off by its own momentum, a bike that comes apart, a front wheel that keeps going.
// Only for show: the run itself (time, place, getting up again) is decided in physics.ts. Every wreck is taped, so a replay shows the same one.
import type { Loc, Track } from './track.ts';

const G = 9.81,
  SUB = 4,
  H = 1 / 240,
  TICK = 1 / 60;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// ---------- the ground, the walls and the cars ----------
interface Box {
  s: number;
  d: number;
  hs: number;
  hd: number;
  h: number;
  vs: number;
}
/** The street around one point: a tilted plane, how far across it is, and where the wall stands. */
interface Spot {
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
const spot = (): Spot => ({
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
  /** Everything solid within reach of `s` at time `t`. */
  boxes(s: number, t: number): Box[] {
    const T = this.track,
      out: Box[] = [],
      near = (q: number) => Math.abs(q - s) < 24;
    for (const c of T.parked) if (near(c.s)) out.push({ s: c.s, d: c.d, hs: 2.2, hd: 0.9, h: 1.4, vs: 0 });
    for (const c of T.moving) {
      const q = T.carAt(c, t);
      if (near(q))
        out.push({
          s: q,
          d: T.carD(c, t),
          hs: c.scooter ? 0.95 : c.cart ? 0.5 : 2.2,
          hd: c.scooter ? 0.4 : c.cart ? 0.35 : 0.9,
          h: c.cart ? 1.0 : 1.4,
          vs: T.carV(c, t),
        });
    }
    for (const c of T.course.startups?.desks ?? [])
      if (near(c.s)) out.push({ s: c.s, d: c.d, hs: c.hs, hd: c.hd, h: c.h * 0.65, vs: 0 });
    return out;
  }
}
/** Is this ball inside a car, a desk or a wall? Leaves the way out in `hit`. */
const hit = { nx: 0, ny: 0, nz: 0, deep: 0, vx: 0, vz: 0 };
function inside(g: Spot, B: Box[], x: number, y: number, z: number, r: number, over = false) {
  const l = g.l,
    dx = x - g.x,
    dz = z - g.z,
    s = l.s + dx * l.tx + dz * l.tz,
    d = l.d - dx * l.tz + dz * l.tx,
    high = y - (g.y + g.gx * dx + g.gz * dz);
  hit.vx = hit.vz = 0;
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
      top = b.h + r - high;
    if (a <= 0 || c <= 0 || top <= 0) continue;
    if (over && top > 1.15) continue;
    hit.vx = l.tx * b.vs;
    hit.vz = l.tz * b.vs;
    if (over || (top < a && top < c)) {
      hit.nx = g.nx;
      hit.ny = g.ny;
      hit.nz = g.nz;
      hit.deep = top;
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

// ---------- a hard piece: the frame, a wheel, a helmet, the handlebars ----------
export type Xf = [x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number];
type P3 = [number, number, number];
/** Spin is kept as angular momentum, so a rolling wheel stays up, leans, steers into its lean and ends like a dropped coin, with nothing scripted. */
class Hard {
  x: P3 = [0, 0, 0];
  v: P3 = [0, 0, 0];
  q: [number, number, number, number] = [0, 0, 0, 1];
  L: P3 = [0, 0, 0];
  w: P3 = [0, 0, 0];
  R = new Float64Array(9);
  g = spot();
  hint = 0;
  heard = 0;
  readonly m: number;
  readonly I: P3;
  readonly c: P3;
  readonly pts: P3[];
  readonly r: number;
  readonly mu: number;
  readonly e: number;
  readonly name: Bit;
  constructor(name: Bit, m: number, I: P3, c: P3, pts: P3[], r: number, mu: number, e: number) {
    this.name = name;
    this.m = m;
    this.I = I;
    this.c = c;
    this.pts = pts;
    this.r = r;
    this.mu = mu;
    this.e = e;
  }
  put(t: Xf, v: P3, w: P3, hint: number) {
    this.q = [t[3], t[4], t[5], t[6]];
    this.turn();
    const c = this.world(this.c);
    this.x = [t[0] + c[0], t[1] + c[1], t[2] + c[2]];
    this.v = [...v];
    this.hint = hint;
    const R = this.R,
      I = this.I,
      a = [0, 1, 2].map((k) => (R[k] * w[0] + R[3 + k] * w[1] + R[6 + k] * w[2]) * I[k]);
    this.L = [0, 1, 2].map((k) => R[k * 3] * a[0] + R[k * 3 + 1] * a[1] + R[k * 3 + 2] * a[2]) as P3;
    this.spin();
  }
  private turn() {
    const [x, y, z, w] = this.q,
      R = this.R;
    R[0] = 1 - 2 * (y * y + z * z);
    R[1] = 2 * (x * y - z * w);
    R[2] = 2 * (x * z + y * w);
    R[3] = 2 * (x * y + z * w);
    R[4] = 1 - 2 * (x * x + z * z);
    R[5] = 2 * (y * z - x * w);
    R[6] = 2 * (x * z - y * w);
    R[7] = 2 * (y * z + x * w);
    R[8] = 1 - 2 * (x * x + y * y);
  }
  world(p: P3): P3 {
    const R = this.R;
    return [
      R[0] * p[0] + R[1] * p[1] + R[2] * p[2],
      R[3] * p[0] + R[4] * p[1] + R[5] * p[2],
      R[6] * p[0] + R[7] * p[1] + R[8] * p[2],
    ];
  }
  /** Angular momentum to the turning it causes. */
  private ease(x: number, y: number, z: number): P3 {
    const R = this.R,
      I = this.I,
      a = (R[0] * x + R[3] * y + R[6] * z) / I[0],
      b = (R[1] * x + R[4] * y + R[7] * z) / I[1],
      c = (R[2] * x + R[5] * y + R[8] * z) / I[2];
    return [R[0] * a + R[1] * b + R[2] * c, R[3] * a + R[4] * b + R[5] * c, R[6] * a + R[7] * b + R[8] * c];
  }
  private spin() {
    this.w = this.ease(...this.L);
  }
  private push(r: P3, jx: number, jy: number, jz: number) {
    const v = this.v,
      L = this.L,
      m = this.m;
    v[0] += jx / m;
    v[1] += jy / m;
    v[2] += jz / m;
    L[0] += r[1] * jz - r[2] * jy;
    L[1] += r[2] * jx - r[0] * jz;
    L[2] += r[0] * jy - r[1] * jx;
    this.spin();
  }
  private give(r: P3, x: number, y: number, z: number) {
    const c = this.ease(r[1] * z - r[2] * y, r[2] * x - r[0] * z, r[0] * y - r[1] * x);
    return (
      1 / this.m + x * (c[1] * r[2] - c[2] * r[1]) + y * (c[2] * r[0] - c[0] * r[2]) + z * (c[0] * r[1] - c[1] * r[0])
    );
  }
  /** One point of the piece presses on something: bounce, then grip or skid. */
  private touch(r: P3, nx: number, ny: number, nz: number, deep: number, bx: number, bz: number, mu: number) {
    const v = this.v,
      w = this.w,
      ux = () => v[0] + this.w[1] * r[2] - this.w[2] * r[1] - bx,
      uy = () => v[1] + this.w[2] * r[0] - this.w[0] * r[2],
      uz = () => v[2] + this.w[0] * r[1] - this.w[1] * r[0] - bz;
    void w;
    const k = Math.min(deep * 0.35, 0.02);
    this.x[0] += nx * k;
    this.x[1] += ny * k;
    this.x[2] += nz * k;
    const vn = ux() * nx + uy() * ny + uz() * nz;
    if (vn >= 0) return 0;
    const j = (-(1 + (vn < -0.7 ? this.e : 0)) * vn) / this.give(r, nx, ny, nz);
    this.push(r, nx * j, ny * j, nz * j);
    let tx = ux(),
      ty = uy(),
      tz = uz();
    const n = tx * nx + ty * ny + tz * nz;
    tx -= nx * n;
    ty -= ny * n;
    tz -= nz * n;
    const t = Math.hypot(tx, ty, tz);
    if (t > 1e-4) {
      tx /= t;
      ty /= t;
      tz /= t;
      const f = Math.min(mu * j, t / this.give(r, tx, ty, tz));
      this.push(r, -tx * f, -ty * f, -tz * f);
    }
    return -vn;
  }
  look(land: Land) {
    land.look(this.x[0], this.x[2], this.hint, this.g);
    this.hint = this.g.l.s;
  }
  step(B: Box[], W: Wreck) {
    const x = this.x,
      v = this.v,
      L = this.L,
      g = this.g,
      h = H;
    v[1] -= G * h;
    const drag = 1 - 0.05 * h;
    v[0] *= drag;
    v[2] *= drag;
    for (let i = 0; i < 3; i++) {
      x[i] += v[i] * h;
      L[i] *= 1 - 0.12 * h;
    }
    {
      const [wx, wy, wz] = this.w,
        q = this.q,
        [a, b, c, d] = q,
        k = h / 2;
      q[0] += k * (wx * d + wy * c - wz * b);
      q[1] += k * (wy * d + wz * a - wx * c);
      q[2] += k * (wz * d + wx * b - wy * a);
      q[3] -= k * (wx * a + wy * b + wz * c);
      const n = Math.hypot(...q);
      for (let i = 0; i < 4; i++) q[i] /= n;
      this.turn();
      this.spin();
    }
    let hard = 0;
    const down = (r: P3) => {
      const high = (x[1] + r[1] - g.y - g.gx * (x[0] + r[0] - g.x) - g.gz * (x[2] + r[2] - g.z)) * g.ny;
      if (high < 0) hard = Math.max(hard, this.touch(r, g.nx, g.ny, g.nz, -high, 0, 0, this.mu));
    };
    if (this.r) {
      // a wheel meets the ground at the lowest point of its rim, wherever that is right now
      const R = this.R,
        ax = R[2],
        ay = R[5],
        az = R[8],
        an = ax * g.nx + ay * g.ny + az * g.nz,
        px = g.nx - ax * an,
        py = g.ny - ay * an,
        pz = g.nz - az * an,
        p = Math.hypot(px, py, pz),
        k = this.r,
        half = 0.024 * Math.sign(an);
      if (p > 0.02) down([(-px / p) * k - ax * half, (-py / p) * k - ay * half, (-pz / p) * k - az * half]);
      if (p < 0.5)
        for (const a of [0, 2.09, 4.19]) {
          const q = this.world([Math.cos(a) * k, Math.sin(a) * k, -half]);
          down(q);
        }
    } else for (const p of this.pts) down(this.world(p));
    const R = this.r || (this.name === 'frame' ? 0.32 : 0.12);
    if (inside(g, B, x[0], x[1], x[2], R * 0.9))
      hard = Math.max(
        hard,
        this.touch(
          [-hit.nx * R * 0.6, 0.05 - hit.ny * R, -hit.nz * R * 0.6],
          hit.nx,
          hit.ny,
          hit.nz,
          hit.deep,
          hit.vx,
          hit.vz,
          0.25,
        ),
      );
    if (hard) v[1] = Math.min(v[1], this.r ? 2.7 : 3.2); // no more than a good bounce, whatever the spin was
    if (hard > 1.3) W.hear(this.name, hard, x[0], x[1], x[2], this);
  }
  out(o: Float32Array, at: number) {
    const c = this.world(this.c),
      x = this.x,
      q = this.q;
    o[at] = x[0] - c[0];
    o[at + 1] = x[1] - c[1];
    o[at + 2] = x[2] - c[2];
    o[at + 3] = q[0];
    o[at + 4] = q[1];
    o[at + 5] = q[2];
    o[at + 6] = q[3];
  }
}

// ---------- the rider ----------
/** Joints of the loose body, left before right. */
export const HIP = 0,
  SHO = 2,
  NECK = 4,
  HEAD = 5,
  ELB = 6,
  HAND = 8,
  KNEE = 10,
  FOOT = 12,
  N = 14;
const WEIGHT = [0.09, 0.09, 0.09, 0.09, 0.16, 0.2, 0.45, 0.45, 0.8, 0.8, 0.22, 0.22, 0.5, 0.5],
  SIZE = [0.14, 0.14, 0.12, 0.12, 0.11, 0.14, 0.05, 0.05, 0.045, 0.045, 0.075, 0.075, 0.075, 0.075];
export type Bit = 'frame' | 'front' | 'rear' | 'bars' | 'lid' | 'body';
export const BITS = ['frame', 'front', 'rear', 'bars', 'lid'] as const,
  SIZE_OUT = N * 3 + BITS.length * 7;
export interface Hit {
  t: number;
  what: Bit;
  k: number;
  x: number;
  y: number;
  z: number;
}
export interface Start {
  t: number;
  s: number;
  pts: Float32Array;
  rest: Float32Array;
  vel: P3;
  /** Which way the bike points. */ yaw: number;
  lean: number;
  sliding: boolean;
  air: boolean;
  bits: Record<(typeof BITS)[number], Xf | null>;
  /** Middle of the grips, seen from the front axle. */ grip: P3;
  /** Middle of the helmet in its own space. */ crown: P3;
  seed: number;
}
const R0 = 0.345,
  ring = (cx: number): P3[] =>
    Array.from({ length: 8 }, (_, i) => [
      cx - 0.03 + Math.cos(i * 0.7854) * R0,
      R0 - 0.5 + Math.sin(i * 0.7854) * R0,
      0,
    ]);
export class Wreck {
  static readonly LIFE = 9;
  readonly t0: number;
  end: number | null = null;
  readonly kind: 'over' | 'slide' | 'topple';
  /** Which pieces come off. */ readonly off: Record<(typeof BITS)[number], boolean>;
  readonly hits: Hit[] = [];
  readonly now = new Float32Array(SIZE_OUT);
  /** Seconds the rider keeps hold of the handlebars after they come away. */ readonly hold: number;
  private p: Float64Array;
  private v = new Float64Array(N * 3);
  private was = new Float64Array(N * 3);
  private con: [a: number, b: number, lo: number, hi: number][] = [];
  private g = Array.from({ length: N }, spot);
  private hint: number;
  private land: Land;
  private tape: Float32Array[] = [];
  private hard: Hard[] = [];
  private grip: P3;
  private free = 0;
  private beat: number;
  private vault = false;
  private n = 0;
  constructor(land: Land, a: Start) {
    this.land = land;
    this.t0 = a.t;
    this.p = Float64Array.from(a.pts);
    this.hint = a.s;
    this.grip = a.grip;
    let seed = (Math.floor(a.seed) % 2147483646) + 1;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    rnd();
    rnd();
    this.beat = 13 + rnd() * 5;
    const speed = Math.hypot(a.vel[0], a.vel[2]),
      k = Math.min(1, 17 / Math.max(1, speed)),
      V: P3 = [a.vel[0] * k, clamp(a.vel[1], -5, 3), a.vel[2] * k],
      v = speed * k,
      T = land.track,
      l = T.locate(a.pts[0], a.pts[2], a.s);
    const fx = Math.cos(a.yaw),
      fz = Math.sin(a.yaw),
      rx = -fz,
      rz = fx,
      blocked = land.boxes(l.s, a.t).some((b) => {
        const s = l.s + (l.tx * V[0] + l.tz * V[2] > 0 ? 1.1 : -1.1);
        return Math.abs(s - b.s) < b.hs + 0.5 && Math.abs(l.d - b.d) < b.hd + 0.5;
      });
    this.vault = blocked && v > 5;
    this.kind = v < 4 ? 'topple' : a.sliding && !blocked ? 'slide' : 'over';
    const over = this.kind === 'over',
      q = rnd(),
      big = v > 7;
    this.off = {
      frame: true,
      front: true,
      rear: big && q > 0.72,
      bars: over && q < 0.36,
      lid: !!a.bits.lid && (q > 0.3 || v > 11),
    };
    this.hold = this.off.bars ? 0.9 + rnd() * 0.35 : 0;
    // The body: distances between joints, some fixed (bones), some with room (a spine that folds, arms and legs that bend but never invert).
    const q0 = a.rest,
      dist = (i: number, j: number) =>
        Math.hypot(q0[i * 3] - q0[j * 3], q0[i * 3 + 1] - q0[j * 3 + 1], q0[i * 3 + 2] - q0[j * 3 + 2]),
      tie = (i: number, j: number, lo = 1, hi = 1) => {
        const d = dist(i, j);
        this.con.push([i, j, d * lo, d * hi]);
      },
      apart = (i: number, j: number, lo: number) => this.con.push([i, j, lo, 9]);
    tie(0, 1);
    tie(2, 3);
    tie(NECK, 2);
    tie(NECK, 3);
    tie(NECK, HEAD);
    for (const s of [0, 1]) {
      for (const o of [0, 1]) tie(HIP + s, SHO + o, 0.8, 1.01);
      tie(NECK, HIP + s, 0.82, 1.01);
      tie(HEAD, SHO + s, 0.82, 1.12);
      tie(HEAD, HIP + s, 0.8, 1.03);
      tie(SHO + s, ELB + s);
      tie(ELB + s, HAND + s);
      tie(HIP + s, KNEE + s);
      tie(KNEE + s, FOOT + s);
      const arm = dist(SHO + s, ELB + s) + dist(ELB + s, HAND + s),
        leg = dist(HIP + s, KNEE + s) + dist(KNEE + s, FOOT + s);
      this.con.push([SHO + s, HAND + s, arm * 0.36, arm * 0.99], [HIP + s, FOOT + s, leg * 0.38, leg * 0.99]);
      apart(HAND + s, HIP + s, 0.2);
      apart(HAND + s, HIP + 1 - s, 0.24);
      apart(KNEE + s, SHO + s, 0.3);
      apart(KNEE + s, SHO + 1 - s, 0.36);
      apart(HAND + s, HEAD, 0.2);
      apart(ELB + s, NECK, 0.2);
    }
    apart(KNEE, KNEE + 1, 0.17);
    apart(FOOT, FOOT + 1, 0.17);
    // Thrown: most of the speed goes with the rider, some of it turns into height, and the bars trip the hips so the body goes round.
    const up = over ? clamp(2.3 + v * 0.13 + (blocked ? 0.8 : 0), 2, 4.4) : this.kind === 'slide' ? 0.7 : 1.3,
      keep = this.vault ? 0.8 : over ? 0.74 : this.kind === 'slide' ? 0.72 : 0.9,
      round = over ? (rnd() < 0.35 ? 1.4 : 4 + rnd() * 3.4) : 0.8,
      side = Math.sign(a.lean || rnd() - 0.5),
      roll = over ? (rnd() - 0.5) * 3 : side * 3.2,
      twist = (rnd() - 0.5) * (over ? 3 : 5);
    const p = this.p,
      cx = (p[0] + p[3] + p[6] + p[9]) / 4,
      cy = (p[1] + p[4] + p[7] + p[10]) / 4,
      cz = (p[2] + p[5] + p[8] + p[11]) / 4,
      wx = -rx * round + fx * roll,
      wy = twist,
      wz = -rz * round + fz * roll;
    for (let i = 0; i < N; i++) {
      const x = p[i * 3] - cx,
        y = p[i * 3 + 1] - cy,
        z = p[i * 3 + 2] - cz;
      this.v[i * 3] = V[0] * keep + wy * z - wz * y + (rnd() - 0.5) * 0.6;
      this.v[i * 3 + 1] = Math.max(V[1], -1) * 0.5 + up + wz * x - wx * z;
      this.v[i * 3 + 2] = V[2] * keep + wx * y - wy * x + (rnd() - 0.5) * 0.6;
    }
    // The bike. Without its front wheel the fork digs in, so it cartwheels by itself.
    const B = a.bits,
      flat = this.kind === 'slide',
      tip: P3 = [-rx, 0, -rz],
      bikeW: P3 = flat
        ? [fx * side * 5, (rnd() - 0.5) * 7, fz * side * 5]
        : [
            tip[0] * (over ? 5 + rnd() * 3 : 1.5) + fx * side * 1.6,
            (rnd() - 0.5) * 4,
            tip[2] * (over ? 5 + rnd() * 3 : 1.5) + fz * side * 1.6,
          ],
      bikeV: P3 = [V[0] * (flat ? 0.8 : 0.52), over ? 1.6 + rnd() * 1.4 : 0.4, V[2] * (flat ? 0.8 : 0.52)];
    const frame = new Hard(
      'frame',
      12,
      [0.9, 1.7, 2],
      [0.03, 0.5, 0],
      [
        [0.63, -0.17, 0.06],
        [0.63, -0.17, -0.06],
        ...(this.off.bars ? [[0.4, 0.24, 0] as P3] : [[0.36, 0.5, 0.4] as P3, [0.36, 0.5, -0.4] as P3]),
        [-0.4, 0.4, 0],
        [-0.13, 0.4, 0],
        [-0.05, -0.17, 0.16],
        [-0.05, -0.17, -0.16],
        ...(this.off.rear ? [[-0.53, -0.16, 0.07] as P3, [-0.53, -0.16, -0.07] as P3] : ring(REAR)),
      ],
      0,
      0.55,
      0.32,
    );
    frame.put(B.frame!, bikeV, bikeW, a.s);
    this.hard.push(frame);
    const wheel = (n: 'front' | 'rear', f: number, up: number, lean: number) => {
      const w = new Hard(n, 1.9, [0.085, 0.085, 0.165], [0, 0, 0], [], R0, 0.75, 0.52),
        t = B[n]!,
        turn = -(v * f) / R0;
      w.put(
        t,
        [V[0] * f + rx * lean, up, V[2] * f + rz * lean],
        [rx * turn + fx * lean * 0.5, 0, rz * turn + fz * lean * 0.5],
        a.s,
      );
      this.hard.push(w);
    };
    wheel('front', over ? 0.95 : 1, blocked ? 3.6 : 1.2 + rnd() * 1.5, (rnd() - 0.5) * 0.9);
    if (this.off.rear) wheel('rear', 0.7, 2.6 + rnd() * 1.5, (rnd() - 0.5) * 2.4);
    if (this.off.bars) {
      const b = new Hard(
        'bars',
        2.4,
        [0.12, 0.13, 0.05],
        [-0.2, 0.42, 0],
        [
          [-0.06, 0.13, 0.4],
          [-0.06, 0.13, -0.4],
          [0.2, -0.42, 0.06],
          [0.2, -0.42, -0.06],
          [-0.04, 0.12, 0],
        ],
        0,
        0.5,
        0.35,
      );
      b.put(B.bars!, V, [0, 0, 0], a.s);
      this.hard.push(b);
    }
    if (this.off.lid) {
      const c = 0.115,
        h = new Hard(
          'lid',
          0.4,
          [0.003, 0.003, 0.003],
          a.crown,
          [
            [c, 0, 0],
            [-c, 0, 0],
            [0, 0.1, 0],
            [0, 0, c * 0.85],
            [0, 0, -c * 0.85],
            [c * 0.7, 0.07, 0],
            [-c * 0.7, 0.07, 0],
            [0, 0.07, c * 0.6],
            [0, 0.07, -c * 0.6],
          ],
          0,
          0.35,
          0.62,
        );
      h.put(
        B.lid!,
        [V[0] * 0.9 + (rnd() - 0.5), up + 1.8 + rnd() * 1.4, V[2] * 0.9 + (rnd() - 0.5)],
        [(rnd() - 0.5) * 22, (rnd() - 0.5) * 12, (rnd() - 0.5) * 22],
        a.s,
      );
      this.hard.push(h);
    }
    this.write();
    this.now.set(this.tape[0]);
  }
  has(b: (typeof BITS)[number]) {
    return this.off[b];
  }
  hear(what: Bit, k: number, x: number, y: number, z: number, by: { heard: number }) {
    const t = this.t0 + this.n * TICK;
    if (t - by.heard < 0.09) return;
    by.heard = t;
    this.hits.push({ t, what, k, x, y, z });
  }
  private grab() {
    const b = this.hard.find((h) => h.name === 'bars')!,
      p = this.p,
      L = HAND * 3,
      R = L + 3;
    let zx = p[R] - p[L],
      zy = p[R + 1] - p[L + 1],
      zz = p[R + 2] - p[L + 2],
      n = Math.hypot(zx, zy, zz) || 1;
    zx /= n;
    zy /= n;
    zz /= n;
    // Held out in front: the fork points away from the chest.
    let yx = (p[6] + p[9] - p[L] - p[R]) / 2,
      yy = (p[7] + p[10] - p[L + 1] - p[R + 1]) / 2,
      yz = (p[8] + p[11] - p[L + 2] - p[R + 2]) / 2;
    const d = yx * zx + yy * zy + yz * zz;
    yx -= d * zx;
    yy -= d * zy;
    yz -= d * zz;
    n = Math.hypot(yx, yy, yz) || 1;
    yx /= n;
    yy /= n;
    yz /= n;
    const xx = yy * zz - yz * zy,
      xy = yz * zx - yx * zz,
      xz = yx * zy - yy * zx;
    const tr = xx + yy + zz;
    let q: [number, number, number, number];
    if (tr > 0) {
      const s = Math.sqrt(tr + 1) * 2;
      q = [(yz - zy) / s, (zx - xz) / s, (xy - yx) / s, s / 4];
    } else if (xx > yy && xx > zz) {
      const s = Math.sqrt(1 + xx - yy - zz) * 2;
      q = [s / 4, (yx + xy) / s, (zx + xz) / s, (yz - zy) / s];
    } else if (yy > zz) {
      const s = Math.sqrt(1 + yy - xx - zz) * 2;
      q = [(yx + xy) / s, s / 4, (zy + yz) / s, (zx - xz) / s];
    } else {
      const s = Math.sqrt(1 + zz - xx - yy) * 2;
      q = [(zx + xz) / s, (zy + yz) / s, s / 4, (xy - yx) / s];
    }
    const g = this.grip,
      V = this.v,
      v: P3 = [(V[L] + V[R]) / 2, (V[L + 1] + V[R + 1]) / 2, (V[L + 2] + V[R + 2]) / 2];
    b.put(
      [
        (p[L] + p[R]) / 2 - xx * g[0] - yx * g[1],
        (p[L + 1] + p[R + 1]) / 2 - xy * g[0] - yy * g[1],
        (p[L + 2] + p[R + 2]) / 2 - xz * g[0] - yz * g[1],
        ...q,
      ],
      v,
      [0, 0, 0],
      this.hint,
    );
  }
  private write() {
    const o = new Float32Array(SIZE_OUT);
    o.set(this.p);
    for (const h of this.hard) h.out(o, N * 3 + BITS.indexOf(h.name as (typeof BITS)[number]) * 7);
    this.tape.push(o);
  }
  private step() {
    const p = this.p,
      v = this.v,
      was = this.was,
      t = this.n * TICK,
      holding = t < this.hold,
      limp = this.end !== null && this.t0 + t > this.end + 0.6,
      cx = (p[0] + p[3]) / 2;
    void cx;
    const B = this.land.boxes(this.hint, this.t0 + t);
    if (!limp) {
      for (let i = 0; i < N; i++) this.land.look(p[i * 3], p[i * 3 + 2], this.hint, this.g[i]);
      this.hint = this.g[0].l.s;
    }
    for (const h of this.hard) h.look(this.land);
    for (let sub = 0; sub < SUB; sub++) {
      for (const h of this.hard) if (!(holding && h.name === 'bars')) h.step(B, this);
      if (limp) continue;
      this.free += H;
      if (holding) this.grab();
      // In the air the legs keep pedalling and the arms go round; on the ground everything goes loose.
      const flap = clamp(this.free * 5, 0, 1) * clamp(1.6 - t * 0.5, 0, 1) * 34,
        ux = (p[6] + p[9] - p[0] - p[3]) / 2,
        uy = (p[7] + p[10] - p[1] - p[4]) / 2,
        uz = (p[8] + p[11] - p[2] - p[5]) / 2,
        un = Math.hypot(ux, uy, uz) || 1,
        sx = p[9] - p[6],
        sy = p[10] - p[7],
        sz = p[11] - p[8],
        sn = Math.hypot(sx, sy, sz) || 1,
        Fx = (uy * sz - uz * sy) / un / sn,
        Fy = (uz * sx - ux * sz) / un / sn,
        Fz = (ux * sy - uy * sx) / un / sn;
      for (let i = 0; i < N; i++) {
        const o = i * 3;
        v[o + 1] -= G * H;
        if (flap > 0.1 && (i >= FOOT || (i >= HAND && i < KNEE && !holding))) {
          const s = i & 1,
            a = t * this.beat * (i >= FOOT ? 1.15 : 1) + (s ? Math.PI : 0),
            f = flap * (i >= FOOT ? 0.8 : 1),
            c = Math.cos(a) * f * H,
            u = Math.sin(a) * f * H;
          v[o] += Fx * c + (ux / un) * u;
          v[o + 1] += Fy * c + (uy / un) * u;
          v[o + 2] += Fz * c + (uz / un) * u;
        }
        was[o] = p[o];
        was[o + 1] = p[o + 1];
        was[o + 2] = p[o + 2];
        p[o] += v[o] * H;
        p[o + 1] += v[o + 1] * H;
        p[o + 2] += v[o + 2] * H;
      }
      for (let it = 0; it < 4; it++) {
        for (const [a, b, lo, hi] of this.con) {
          const i = a * 3,
            j = b * 3,
            x = p[j] - p[i],
            y = p[j + 1] - p[i + 1],
            z = p[j + 2] - p[i + 2],
            d = Math.hypot(x, y, z) || 1e-6;
          const to = d < lo ? lo : d > hi ? hi : d;
          if (to === d) continue;
          const wa = WEIGHT[a],
            wb = WEIGHT[b],
            k = (d - to) / d / (wa + wb);
          p[i] += x * k * wa;
          p[i + 1] += y * k * wa;
          p[i + 2] += z * k * wa;
          p[j] -= x * k * wb;
          p[j + 1] -= y * k * wb;
          p[j + 2] -= z * k * wb;
        }
        if (holding) {
          const i = HAND * 3,
            x = p[i + 3] - p[i],
            y = p[i + 4] - p[i + 1],
            z = p[i + 5] - p[i + 2],
            d = Math.hypot(x, y, z) || 1,
            k = (d - 0.69) / d / 2;
          p[i] += x * k;
          p[i + 1] += y * k;
          p[i + 2] += z * k;
          p[i + 3] -= x * k;
          p[i + 4] -= y * k;
          p[i + 5] -= z * k;
        }
        // Knees fold forwards and elbows backwards, never the other way.
        for (const [top, mid, low, way] of [
          [HIP, KNEE, FOOT, 1],
          [SHO, ELB, HAND, -1],
        ] as const)
          for (let s = 0; s < 2; s++) {
            const a = (top + s) * 3,
              m = (mid + s) * 3,
              c = (low + s) * 3,
              bend =
                ((p[m] - (p[a] + p[c]) / 2) * Fx +
                  (p[m + 1] - (p[a + 1] + p[c + 1]) / 2) * Fy +
                  (p[m + 2] - (p[a + 2] + p[c + 2]) / 2) * Fz) *
                way,
              k = bend < 0 ? -bend * 0.4 * way : 0;
            if (k) {
              p[m] += Fx * k;
              p[m + 1] += Fy * k;
              p[m + 2] += Fz * k;
              for (const o of [a, c]) {
                p[o] -= Fx * k * 0.35;
                p[o + 1] -= Fy * k * 0.35;
                p[o + 2] -= Fz * k * 0.35;
              }
            }
          }
        for (let i = 0; i < N; i++) {
          const o = i * 3,
            g = this.g[i],
            high = (p[o + 1] - g.y - g.gx * (p[o] - g.x) - g.gz * (p[o + 2] - g.z)) * g.ny - SIZE[i];
          if (high < 0) {
            p[o] -= g.nx * high;
            p[o + 1] -= g.ny * high;
            p[o + 2] -= g.nz * high;
          }
        }
      }
      let mx = 0,
        my = 0,
        mz = 0,
        M = 0;
      for (let i = 0; i < N; i++) {
        const o = i * 3,
          m = 1 / WEIGHT[i];
        M += m;
        mx += (p[o] - was[o]) * m;
        my += (p[o + 1] - was[o + 1]) * m;
        mz += (p[o + 2] - was[o + 2]) * m;
      }
      mx /= M * H;
      my /= M * H;
      mz /= M * H;
      for (let i = 0; i < N; i++) {
        const o = i * 3,
          g = this.g[i],
          pvn = v[o] * g.nx + v[o + 1] * g.ny + v[o + 2] * g.nz,
          calm = 1 - 1.4 * H,
          air = 1 - 0.1 * H;
        let x = (mx + ((p[o] - was[o]) / H - mx) * calm) * air,
          y = my + ((p[o + 1] - was[o + 1]) / H - my) * calm,
          z = (mz + ((p[o + 2] - was[o + 2]) / H - mz) * calm) * air;
        const rub = (
          nx: number,
          ny: number,
          nz: number,
          before: number,
          bounce: number,
          mu: number,
          bx: number,
          bz: number,
        ) => {
          const n = (x - bx) * nx + y * ny + (z - bz) * nz,
            out = before < -1.2 ? -before * bounce : 0,
            dn = Math.max(0, Math.max(out, n) - before);
          let tx = x - bx - nx * n,
            ty = y - ny * n,
            tz = z - bz - nz * n;
          const t = Math.hypot(tx, ty, tz),
            k = t > 1e-5 ? Math.max(0, 1 - (mu * dn) / t) : 0;
          tx *= k;
          ty *= k;
          tz *= k;
          const w = Math.max(out, n);
          x = tx + nx * w + bx;
          y = ty + ny * w;
          z = tz + nz * w + bz;
          if (-before > 2 && i < ELB) {
            this.hear('body', -before, p[o], p[o + 1], p[o + 2], this);
          }
        };
        const high = (p[o + 1] - g.y - g.gx * (p[o] - g.x) - g.gz * (p[o + 2] - g.z)) * g.ny - SIZE[i];
        if (high < 0.004) {
          rub(g.nx, g.ny, g.nz, pvn, i < ELB ? 0.36 : 0.15, i < ELB ? 0.62 : 0.4, 0, 0);
          if (i < ELB) this.free = 0;
        }
        if (
          inside(
            g,
            B,
            p[o],
            p[o + 1],
            p[o + 2],
            SIZE[i],
            this.vault && t < 0.6 /* over the bonnet, not into the bumper */,
          )
        ) {
          const k = Math.min(hit.deep, 0.05);
          p[o] += hit.nx * k;
          p[o + 1] += hit.ny * k;
          p[o + 2] += hit.nz * k;
          const before = (v[o] - hit.vx) * hit.nx + v[o + 1] * hit.ny + (v[o + 2] - hit.vz) * hit.nz;
          if (before < 0) rub(hit.nx, hit.ny, hit.nz, before, 0.34, 0.3, hit.vx, hit.vz);
        }
        const s = Math.hypot(x, y, z),
          cap = s > 24 ? 24 / s : 1;
        v[o] = x * cap;
        v[o + 1] = Math.min(y * cap, this.vault ? 3.9 : 6);
        v[o + 2] = z * cap;
      }
    }
    this.n++;
    this.write();
  }
  heard = 0;
  /** Where everything is at time `t`: plays the tape, and rides on past its end. */
  seek(t: number) {
    const f = clamp((t - this.t0) / TICK, 0, Wreck.LIFE / TICK),
      i = Math.floor(f),
      u = f - i;
    while (this.tape.length < Math.min(i + 2, Wreck.LIFE / TICK + 1)) this.step();
    const a = this.tape[Math.min(i, this.tape.length - 1)],
      b = this.tape[Math.min(i + 1, this.tape.length - 1)],
      o = this.now;
    for (let k = 0; k < SIZE_OUT; k++) o[k] = a[k] + (b[k] - a[k]) * u;
    for (let q = N * 3; q < SIZE_OUT; q += 7)
      if (a[q + 3] * b[q + 3] + a[q + 4] * b[q + 4] + a[q + 5] * b[q + 5] + a[q + 6] * b[q + 6] < 0)
        for (let k = q + 3; k < q + 7; k++) o[k] = a[k] - (b[k] + a[k]) * u;
    return o;
  }
}
const REAR = -0.5;
