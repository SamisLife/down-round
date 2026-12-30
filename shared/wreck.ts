// Replays store the visual simulation separately from ranked ride timing.
import { FRONT_AXLE, REAR_AXLE, WHEEL_RADIUS } from './dimensions.ts';
import type { Impact, Why } from './physics.ts';
import { Body, PARTS, qrot, type Joints, type P3, type Part, type Xf } from './body.ts';
import { hit, inside, spot, type Box, type Land } from './land.ts';
export { Land } from './land.ts';
export { PARTS, type Joints, type Part, type Xf } from './body.ts';

const G = 9.81,
  SUB = 4,
  H = 1 / 240,
  TICK = 1 / 60;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// ---------- a hard piece: the frame, a wheel, a helmet, the handlebars ----------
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
  /** Fastest any point of it has scraped along since last asked. */
  skid = 0;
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
  push(r: P3, p: P3, s: number) {
    this.shove(r, p[0] * s, p[1] * s, p[2] * s);
  }
  private shove(r: P3, jx: number, jy: number, jz: number) {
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
  give(r: P3, n: P3) {
    return this.ease3(r, n[0], n[1], n[2]);
  }
  private ease3(r: P3, x: number, y: number, z: number) {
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
    const j = (-(1 + (vn < -0.7 ? this.e : 0)) * vn) / this.ease3(r, nx, ny, nz);
    this.shove(r, nx * j, ny * j, nz * j);
    let tx = ux(),
      ty = uy(),
      tz = uz();
    const n = tx * nx + ty * ny + tz * nz;
    tx -= nx * n;
    ty -= ny * n;
    tz -= nz * n;
    const t = Math.hypot(tx, ty, tz);
    if (t > this.skid) this.skid = t;
    if (t > 1e-4) {
      tx /= t;
      ty /= t;
      tz /= t;
      const f = Math.min(mu * j, t / this.ease3(r, tx, ty, tz));
      this.shove(r, -tx * f, -ty * f, -tz * f);
    }
    return -vn;
  }
  look(land: Land) {
    land.look(this.x[0], this.x[2], this.hint, this.g);
    this.hint = this.g.l.s;
  }
  step(B: Box[], W: Wreck, h = H) {
    const x = this.x,
      v = this.v,
      L = this.L,
      g = this.g;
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
    if (this.name === 'coin') {
      // Too big to be a ball: its rim finds the parked cars.
      for (const p of this.pts) {
        const r = this.world(p);
        if (inside(g, B, x[0] + r[0], x[1] + r[1], x[2] + r[2], 0.05) && !hit.soft)
          hard = Math.max(hard, this.touch(r, hit.nx, hit.ny, hit.nz, hit.deep, hit.vx, hit.vz, 0.3));
      }
    } else if (inside(g, B, x[0], x[1], x[2], R * 0.9))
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
    if (hard > (this.name === 'coin' ? 0.35 : 1.3)) W.hear(this.name, hard, x[0], x[1], x[2], this);
  }
  /** The bike gives way to the much heavier rider: it does not pass through them. */
  yield(at: P3, v: P3, reach: number) {
    const x = this.x,
      d: P3 = [x[0] - at[0], x[1] - at[1], x[2] - at[2]],
      l = Math.hypot(...d) || 1,
      gap = reach - l;
    if (gap <= 0) return;
    const n = d.map((c) => c / l) as P3,
      into = (this.v[0] - v[0]) * n[0] + (this.v[1] - v[1]) * n[1] + (this.v[2] - v[2]) * n[2],
      k = Math.min(gap * 0.3, 0.03);
    for (let i = 0; i < 3; i++) {
      x[i] += n[i] * k;
      if (into < 0) this.v[i] -= n[i] * into * 0.8;
    }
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

/**
 * The giant coin: hollow, gilded, and heavier than you. It is a disc and nothing else, so everything it does (tip over, land on you, spin
 * down faster and faster like any coin on a table) is what a disc does.
 */
const COIN_M = 150,
  HALF = 0.17;
class Coin extends Hard {
  readonly rad: number;
  constructor(r: number) {
    super(
      'coin',
      COIN_M,
      [(COIN_M * r * r) / 4, (COIN_M * r * r) / 4, (COIN_M * r * r) / 2],
      [0, 0, 0],
      Array.from({ length: 24 }, (_, i) => {
        const a = (i >> 1) * 0.5236;
        return [Math.cos(a) * r, Math.sin(a) * r, i & 1 ? HALF : -HALF] as P3;
      }),
      0,
      0.45,
      0.3,
    );
    this.rad = r;
  }
  get axis(): P3 {
    return [this.R[2], this.R[5], this.R[8]];
  }
  inside(at: P3, r: number, out: { n: P3; deep: number }) {
    const n = this.axis,
      d: P3 = [at[0] - this.x[0], at[1] - this.x[1], at[2] - this.x[2]],
      z = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
    if (Math.abs(z) > HALF + r) return false;
    const e: P3 = [d[0] - n[0] * z, d[1] - n[1] * z, d[2] - n[2] * z],
      far = Math.hypot(...e);
    if (far > this.rad + r) return false;
    const face = HALF + r - Math.abs(z),
      rim = this.rad + r - far,
      s = z < 0 ? -1 : 1;
    if (far < this.rad || face < rim) {
      out.n = [n[0] * s, n[1] * s, n[2] * s];
      out.deep = face;
    } else {
      out.n = [e[0] / far, e[1] / far, e[2] / far];
      out.deep = rim;
    }
    return true;
  }
  speed(r: P3): P3 {
    const v = this.v,
      w = this.w;
    return [v[0] + w[1] * r[2] - w[2] * r[1], v[1] + w[2] * r[0] - w[0] * r[2], v[2] + w[0] * r[1] - w[1] * r[0]];
  }
  boss: Wreck | null = null;
  done = false;
  tick(h: number, B: Box[]) {
    this.step(B, this.boss!, h);
    // Air trapped underneath, and gilding on asphalt: it does not ring for ever.
    const flat = Math.abs(this.R[5] * this.g.ny + this.R[2] * this.g.nx + this.R[8] * this.g.nz),
      k = 1 - h * (flat > 0.9 ? 1.5 : 0.25);
    for (let i = 0; i < 3; i++) this.L[i] *= k;
  }
  /** A piece of the bike runs into it. */
  bump(h: Hard) {
    const o = { n: [0, 0, 0] as P3, deep: 0 };
    if (!this.inside(h.x, h.r ? 0.3 : 0.26, o)) return;
    const r: P3 = [h.x[0] - this.x[0], h.x[1] - this.x[1], h.x[2] - this.x[2]],
      u = this.speed(r),
      into = (h.v[0] - u[0]) * o.n[0] + (h.v[1] - u[1]) * o.n[1] + (h.v[2] - u[2]) * o.n[2],
      k = Math.min(o.deep * 0.6, 0.12);
    for (let i = 0; i < 3; i++) h.x[i] += o.n[i] * k;
    if (into >= 0) return;
    const j = (-into * 1.3) / (1 / h.m + this.give(r, o.n));
    for (let i = 0; i < 3; i++) h.v[i] += (o.n[i] * j) / h.m;
    this.push(r, o.n, -j);
  }
}

// ---------- the rider ----------
/** Where the joints of the body are kept, left before right. The parts themselves (hips, chest, thighs …) come after the bike's. */
export const HIP = 0,
  SHO = 2,
  NECK = 4,
  HEAD = 5,
  ELB = 6,
  HAND = 8,
  KNEE = 10,
  FOOT = 12,
  N = 14;
export type Bit = 'frame' | 'front' | 'rear' | 'bars' | 'lid' | 'body' | 'slide' | 'grind' | 'coin';
export const BITS = ['frame', 'front', 'rear', 'bars', 'lid'] as const,
  BODY = N * 3 + BITS.length * 7,
  /** The giant coin, if that is what you hit. */
  COIN = BODY + PARTS.length * 7,
  SIZE_OUT = COIN + 7;
export interface Hit {
  t: number;
  what: Bit;
  k: number;
  x: number;
  y: number;
  z: number;
}
/** A coin taller than a door, on its way up or down: where it is, which way it faces (local z), how fast it moves up. */
export interface CoinHit {
  id: number;
  at: Xf;
  r: number;
  vy: number;
}
export interface Start {
  impact?: Impact | null;
  why?: Why | '';
  /** What you hit, where that matters. */ coin?: CoinHit | null;
  /** The one of the moving things that you knocked over. */ down?: { i: number; t: number } | null;
  t: number;
  s: number;
  /** Every part of the rider in the pose they fell from. */ bones: Record<Part, Xf>;
  /** The standing figure's joints. */ joints: Joints;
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
const ring = (cx: number): P3[] =>
  Array.from({ length: 8 }, (_, i) => [
    cx - 0.03 + Math.cos(i * 0.7854) * WHEEL_RADIUS,
    WHEEL_RADIUS - 0.5 + Math.sin(i * 0.7854) * WHEEL_RADIUS,
    0,
  ]);
// Closing speeds in m/s. Axial and vertical loads have different thresholds.
const BREAK_SPEED = {
  frontAxle: 10,
  frontLanding: 12,
  rearAxle: 13,
  handlebar: 16,
  helmet: 8,
};
const MAX_LAUNCH_SPEED = 17;
const MAX_IMPULSE_SPEED = 19;
const HELMET_RELEASE_SPEED = 4.8;

export class Wreck {
  static readonly LIFE = 9;
  readonly t0: number;
  end: number | null = null;
  readonly kind: 'over' | 'slide' | 'topple';
  /** Which pieces come off. */ readonly off: Record<(typeof BITS)[number], boolean>;
  readonly hits: Hit[] = [];
  readonly now = new Float32Array(SIZE_OUT);
  /** Seconds the rider keeps hold of the handlebars after they come away. */ readonly hold: number;
  private body: Body;
  private pins: [Part, P3][];
  private p = new Float64Array(N * 3);
  private was = new Float64Array(N * 3);
  private land: Land;
  private disc: Coin | null = null;
  readonly coin: CoinHit | null;
  /** When the coin came to rest, and what it came up: heads, tails, or neither. */
  toss: { t: number; up: 'heads' | 'tails' | 'edge' } | null = null;
  /** Coin face assigned at impact for consistent replay. */
  private call: 'heads' | 'tails' = 'heads';
  private down: { i: number; t: number } | null;
  private tape: Float32Array[] = [];
  private hard: Hard[] = [];
  private grip: P3;
  /** The helmet's strap gives at the first hard knock to the head: until then it is worn. This is the spin it leaves with. */
  private worn: P3 | null = null;
  lidAt: number | null = null;
  private n = 0;
  constructor(land: Land, start: Start) {
    this.land = land;
    this.t0 = start.t;
    this.grip = start.grip;
    this.coin = start.coin ?? null;
    this.down = start.down ?? null;
    const joints = start.joints;
    this.pins = [
      ['hips', joints.thighL],
      ['hips', joints.thighR],
      ['chest', joints.armL],
      ['chest', joints.armR],
      ['chest', joints.neck],
      ['head', [joints.head[0] + 0.02, joints.head[1] + 0.09, 0]],
      ['armL', joints.foreL],
      ['armR', joints.foreR],
      ['foreL', joints.handL],
      ['foreR', joints.handR],
      ['thighL', joints.shinL],
      ['thighR', joints.shinR],
      ['shinL', joints.footL],
      ['shinR', joints.footR],
    ];
    let seed = (Math.floor(start.seed) % 2147483646) + 1;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    rnd();
    rnd();
    const hit = start.impact,
      incoming = hit ? [hit.vx, hit.vy, hit.vz] : start.vel,
      speed = Math.hypot(incoming[0], incoming[2]),
      speedScale = Math.min(1, MAX_LAUNCH_SPEED / Math.max(1, speed)),
      velocity: P3 = [incoming[0] * speedScale, clamp(incoming[1], -8, 3), incoming[2] * speedScale],
      horizontalSpeed = speed * speedScale,
      track = land.track,
      hips = start.bones.hips,
      hipOffset = qrot([hips[3], hips[4], hips[5], hips[6]], [0, 0.98, 0]),
      location = track.locate(hips[0] + hipOffset[0], hips[2] + hipOffset[2], start.s);
    const forwardX = Math.cos(start.yaw),
      forwardZ = Math.sin(start.yaw),
      rightX = -forwardZ,
      rightZ = forwardX,
      blocked =
        !start.coin &&
        land.boxes(location.s, start.t).some((b) => {
          const s = location.s + (location.tx * velocity[0] + location.tz * velocity[2] > 0 ? 1.1 : -1.1);
          return b.car && Math.abs(s - b.s) < b.hs + 0.5 && Math.abs(location.d - b.d) < b.hd + 0.5;
        });
    // Ghosts only have poses. Live riders also know the closing speed and
    // contact normal before the collision response turned the bike away.
    const landing = start.why === 'landing',
      skid = start.why === 'slide' || (!hit && start.sliding && !blocked),
      nx = hit?.nx ?? -forwardX,
      nz = hit?.nz ?? -forwardZ,
      closingSpeed = skid ? 0 : (hit?.speed ?? horizontalSpeed),
      headOn = Math.max(0, -nx * forwardX - nz * forwardZ),
      across = nx * rightX + nz * rightZ,
      frontalSpeed = closingSpeed * headOn,
      vault = blocked && frontalSpeed > 5;
    this.kind =
      horizontalSpeed < 4 && closingSpeed < 5
        ? 'topple'
        : skid || (!landing && !start.coin && headOn < 0.46)
          ? 'slide'
          : 'over';
    const over = this.kind === 'over',
      flat = this.kind === 'slide';
    this.off = {
      frame: true,
      front: frontalSpeed >= BREAK_SPEED.frontAxle || (landing && closingSpeed >= BREAK_SPEED.frontLanding),
      rear: closingSpeed >= BREAK_SPEED.rearAxle && (landing || nx * forwardX + nz * forwardZ > 0.7),
      bars: frontalSpeed >= BREAK_SPEED.handlebar,
      lid: !!start.bits.lid && closingSpeed >= BREAK_SPEED.helmet,
    };
    this.hold = this.off.bars ? 0.22 : 0;
    // The frame takes most of the normal impulse. The rider carries on
    // past the stopped front axle. Preserve speed parallel to the obstacle.
    const impulse = Math.min(closingSpeed, MAX_IMPULSE_SPEED),
      riderImpulse = impulse * (vault ? 0.18 : over ? 0.12 : 0.54),
      up = landing ? 0 : Math.min(vault ? 2.45 : 1.15, frontalSpeed * (vault ? 0.19 : 0.085)),
      pitchRate = start.coin ? 1.4 : landing ? Math.min(4, closingSpeed * 0.32) : Math.min(6.4, frontalSpeed * 0.4),
      side = Math.sign(Math.abs(across) > 0.2 ? across : start.lean || 1),
      roll = side * (flat ? 2.5 : over ? 0.6 : 1.7) + across * Math.min(2, impulse * 0.15),
      twist = -across * Math.min(2, impulse * 0.16);
    this.body = new Body(land, {
      t: start.t,
      s: start.s,
      bones: start.bones,
      joints: joints,
      vel: [velocity[0] * 0.97 + nx * riderImpulse, velocity[1] + up, velocity[2] * 0.97 + nz * riderImpulse],
      spin: [-rightX * pitchRate + forwardX * roll, twist, -rightZ * pitchRate + forwardZ * roll],
      rnd,
    });
    this.body.vault = vault ? Math.min(0.54, 4.8 / Math.max(5, closingSpeed)) : 0;
    this.body.heard = (part, speedScale, x, y, z) => {
      if (part === 'hips' || part === 'chest' || part === 'head') this.hear('body', speedScale, x, y, z, this);
    };
    if (start.coin) {
      const c = (this.disc = new Coin(start.coin.r)),
        at = [...start.coin.at] as Xf,
        f = start.bits.front!;
      c.boss = this;
      c.put(at, [0, clamp(start.coin.vy, -6, 3), 0], [0, 0, 0], start.s);
      // The run only knows that you met: stand the coin right in front of the wheel, not halfway through it.
      const n = c.axis,
        s = n[0] * forwardX + n[2] * forwardZ < 0 ? 1 : -1,
        gap = (f[0] + forwardX * 0.36 - at[0]) * n[0] * s + (f[2] + forwardZ * 0.36 - at[2]) * n[2] * s - HALF;
      if (gap < 0) {
        c.x[0] += n[0] * s * gap;
        c.x[2] += n[2] * s * gap;
      }
      this.body.slab = c;
      this.call = rnd() < 0.5 ? 'heads' : 'tails';
    }
    const parts = start.bits,
      pitch = Math.min(7, frontalSpeed * 0.49),
      bank = side * (flat ? 3.6 : 1.8),
      bikeSpin: P3 = [forwardX * bank - rightX * pitch, twist * 1.5, forwardZ * bank - rightZ * pitch],
      bikeImpulse = impulse * 0.78,
      bikeVelocity: P3 = [
        velocity[0] * 0.9 + nx * bikeImpulse,
        velocity[1] * 0.65 + up * 0.45,
        velocity[2] * 0.9 + nz * bikeImpulse,
      ];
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
        ...(this.off.front ? [] : ring(FRONT_AXLE)),
        ...(this.off.rear ? [[-0.53, -0.16, 0.07] as P3, [-0.53, -0.16, -0.07] as P3] : ring(REAR_AXLE)),
      ],
      0,
      flat ? 0.42 : 0.55,
      0.25,
    );
    frame.put(parts.frame!, bikeVelocity, bikeSpin, start.s);
    this.hard.push(frame);
    const wheel = (n: 'front' | 'rear', f: number, up: number, lean: number) => {
      const w = new Hard(n, 1.9, [0.085, 0.085, 0.165], [0, 0, 0], [], WHEEL_RADIUS, 0.75, 0.52),
        t = parts[n]!,
        turn = -(horizontalSpeed * f) / WHEEL_RADIUS;
      w.put(
        t,
        [velocity[0] * f + rightX * lean, up, velocity[2] * f + rightZ * lean],
        [rightX * turn + forwardX * lean * 0.5, 0, rightZ * turn + forwardZ * lean * 0.5],
        start.s,
      );
      this.hard.push(w);
    };
    if (this.off.front) wheel('front', vault ? 0.46 : 0.86, velocity[1] * 0.5 + up * 0.65, across * 2 + side * 0.35);
    if (this.off.rear) wheel('rear', 0.68, velocity[1] * 0.5, -side * 0.6);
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
      b.put(parts.bars!, velocity, [0, 0, 0], start.s);
      this.hard.push(b);
    }
    if (this.off.lid) {
      const c = 0.115,
        h = new Hard(
          'lid',
          0.4,
          [0.003, 0.003, 0.003],
          start.crown,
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
      h.put(parts.lid!, [0, 0, 0], [0, 0, 0], start.s);
      this.worn = [(rnd() - 0.5) * 14, (rnd() - 0.5) * 8, (rnd() - 0.5) * 14];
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
    if (t - by.heard < (what === 'coin' ? 0.05 : 0.09)) return;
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
      V = this.was,
      go = (i: number) => (p[L + i] + p[R + i] - V[L + i] - V[R + i]) / 2 / TICK,
      v: P3 = this.n ? [go(0), go(1), go(2)] : [0, 0, 0];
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
    const o = new Float32Array(SIZE_OUT),
      p = this.p;
    this.body.out(o, BODY);
    this.was.set(p);
    this.pins.forEach(([part, at], i) => {
      const b = BODY + PARTS.indexOf(part) * 7,
        r = qrot([o[b + 3], o[b + 4], o[b + 5], o[b + 6]], at);
      for (let k = 0; k < 3; k++) p[i * 3 + k] = o[b + k] + r[k];
    });
    o.set(p);
    if (this.n * TICK < this.hold) this.grab();
    if (this.worn) {
      const i = BODY + PARTS.indexOf('head') * 7;
      this.hard
        .find((h) => h.name === 'lid')!
        .put([...o.subarray(i, i + 7)] as unknown as Xf, [0, 0, 0], [0, 0, 0], this.hint);
    }
    for (const h of this.hard) h.out(o, N * 3 + BITS.indexOf(h.name as (typeof BITS)[number]) * 7);
    this.disc?.out(o, COIN);
    this.tape.push(o);
  }
  private step() {
    const t = this.n * TICK,
      holding = t < this.hold,
      limp = this.end !== null && this.t0 + t > this.end + 0.6,
      B = this.land.boxes(this.hint, this.t0 + t, this.down);
    this.disc?.look(this.land);
    if (!limp) this.body.step(B);
    if (this.disc) this.settle(this.disc, t);
    if (this.worn && this.body.bonk > HELMET_RELEASE_SPEED) {
      const { v } = this.body.head,
        lid = this.hard.find((h) => h.name === 'lid')!,
        i = BODY + PARTS.indexOf('head') * 7,
        k = Math.min(2.6, this.body.bonk * 0.4);
      lid.put([...this.tape.at(-1)!.subarray(i, i + 7)] as unknown as Xf, [v[0], k * 0.65, v[2]], this.worn, this.hint);
      this.lidAt = this.t0 + t;
      this.worn = null;
    }
    if (this.n % 4 === 0) this.scrapes(t);
    for (const h of this.hard) {
      h.look(this.land);
      if ((holding && h.name === 'bars') || (this.worn && h.name === 'lid')) continue;
      for (let sub = 0; sub < SUB; sub++) {
        h.step(B, this);
        this.disc?.bump(h);
      }
      if (t > 0.2) for (const c of this.body.trunk()) h.yield(c.x, c.v, h.name === 'frame' ? 0.42 : h.r ? 0.34 : 0.24);
    }
    this.n++;
    this.write();
  }
  /** Heads or tails, once it has stopped. */
  private settle(c: Coin, t: number) {
    if (this.toss) {
      c.done ||= t > this.toss.t - this.t0 + 0.4;
      return;
    }
    const up = c.axis[1],
      still = Math.hypot(...c.v) < 0.25 && Math.hypot(...c.w) < 0.3;
    if ((still && t > 0.6) || t > 4) this.toss = { t: this.t0 + t, up: Math.abs(up) < 0.35 ? 'edge' : this.call };
  }
  /** Cloth on asphalt raises dust, steel on asphalt sparks. */
  private scrapes(t: number) {
    const b = this.body,
      f = this.hard[0],
      at = this.t0 + t;
    if (b.rubbing > 2.5 && !b.asleep) {
      const x = b.trunk()[0].x;
      this.hits.push({ t: at, what: 'slide', k: b.rubbing, x: x[0], y: x[1], z: x[2] });
    }
    if (f.skid > 3) this.hits.push({ t: at, what: 'grind', k: f.skid, x: f.x[0], y: f.x[1], z: f.x[2] });
    f.skid = 0;
  }
  private get hint() {
    return this.body.hint;
  }
  heard = 0;
  /** Where everything is at time `t`: plays the tape, and rides on past its end. */
  /** Work a little of it out ahead of time, so that there is no pause later and the coin's verdict is known early. */
  ahead(n: number) {
    while (n-- > 0 && this.tape.length <= Wreck.LIFE / TICK) this.step();
  }
  /** What is flying about at time `t` that could knock something over: the rider, the bike and the loose front wheel. */
  flying(t: number) {
    const i = Math.floor(clamp((t - this.t0) / TICK, 1, this.tape.length - 1)),
      a = this.tape[i - 1],
      b = this.tape[i];
    if (!a || !b) return [];
    return (
      [
        [BODY + PARTS.indexOf('chest') * 7, 78, 0.32],
        [N * 3, 12, 0.4],
        ...(this.off.front ? [[N * 3 + BITS.indexOf('front') * 7, 2, 0.12] as const] : []),
      ] as const
    ).map(([k, m, r]) => ({
      x: b[k],
      y: b[k + 1],
      z: b[k + 2],
      vx: (b[k] - a[k]) / TICK,
      vz: (b[k + 2] - a[k + 2]) / TICK,
      r,
      m,
    }));
  }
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
