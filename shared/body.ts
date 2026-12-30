// A falling rider: thirteen solid parts with the weight and shape of a person's, joined where people bend and only as far as people bend.
// Muscles pull toward a pose (hold on, reach for the ground, cover up) and let go once it is all over. The solver is position-based
// (Müller et al. 2020, "Detailed Rigid Body Simulation with Extended Position Based Dynamics"): small steps, each part's velocity is
// whatever it actually did. Rest space is the standing figure: x forward, y up, z to the right.
import { hit, inside, spot, type Box, type Land } from './land.ts';

export type P3 = [number, number, number];
export type Quat = [number, number, number, number];
/** Where something is: position, then rotation as a quaternion. */
export type Xf = [x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number];

const G = 9.81,
  SUB = 10,
  H = 1 / 60 / SUB;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};

// ---------- small vector and quaternion sums ----------
const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: P3): P3 => {
  const n = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};
export const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qinv = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
export const qrot = (q: Quat, v: P3): P3 => {
  const [x, y, z, w] = q,
    tx = 2 * (y * v[2] - z * v[1]),
    ty = 2 * (z * v[0] - x * v[2]),
    tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
};
/** A turn as axis times angle, the short way round. */
const vecOf = (q: Quat): P3 => {
  const s = q[3] < 0 ? -1 : 1,
    n = Math.hypot(q[0], q[1], q[2]);
  if (n < 1e-9) return [0, 0, 0];
  const k = (s * 2 * Math.atan2(n, s * q[3])) / n;
  return [q[0] * k, q[1] * k, q[2] * k];
};
const quatOf = (x: number, y: number, z: number): Quat => {
  const a = Math.hypot(x, y, z);
  if (a < 1e-9) return [0, 0, 0, 1];
  const s = Math.sin(a / 2) / a;
  return [x * s, y * s, z * s, Math.cos(a / 2)];
};
/** The frame of a limb: x along it, y toward the side its joint points to. */
const frame = (along: P3, side: P3): Quat => {
  const x = unit(along),
    d = dot(side, x),
    y = unit([side[0] - x[0] * d, side[1] - x[1] * d, side[2] - x[2] * d]),
    z = cross(x, y),
    t = x[0] + y[1] + z[2];
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2;
    return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4];
  }
  if (x[0] > y[1] && x[0] > z[2]) {
    const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2;
    return [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s];
  }
  if (y[1] > z[2]) {
    const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2;
    return [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s];
  }
  const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2;
  return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s];
};

// ---------- the parts ----------
export const PARTS = [
  'hips',
  'chest',
  'head',
  'armL',
  'armR',
  'foreL',
  'foreR',
  'thighL',
  'thighR',
  'shinL',
  'shinR',
  'footL',
  'footR',
] as const;
export type Part = (typeof PARTS)[number];
export type Joints = Record<string, P3>;

/** Something round on a part that can touch the world: where (rest space, then the part's own) and how big. */
interface Pad {
  at: P3;
  r: number;
  /** The push it got this step, for friction. */
  n: number;
  nx: number;
  ny: number;
  nz: number;
  vn: number;
  bx: number;
  by: number;
  bz: number;
  mu: number;
  depth: number;
  soft: boolean;
  /** What it is touching, if that can be pushed. */
  on: Slab | null;
}
class Solid {
  readonly name: Part;
  /** Middle of the part and its axes, in rest space. */
  readonly c: P3;
  readonly f: Quat;
  readonly w: number;
  /** One over the inertia, about the part's own axes. */
  readonly i: P3;
  readonly pads: Pad[];
  /** The same pads against the slab: a leg can be between it and the road. */
  readonly twins: Pad[];
  x: P3 = [0, 0, 0];
  q: Quat = [0, 0, 0, 1];
  v: P3 = [0, 0, 0];
  o: P3 = [0, 0, 0];
  px: P3 = [0, 0, 0];
  pq: Quat = [0, 0, 0, 1];
  g = spot();
  constructor(name: Part, m: number, c: P3, f: Quat, inertia: P3, pads: [P3, number][]) {
    this.name = name;
    this.c = c;
    this.f = f;
    this.w = 1 / m;
    this.i = [1 / inertia[0], 1 / inertia[1], 1 / inertia[2]];
    this.pads = pads.map(([p, r]) => ({
      at: this.own(p),
      r,
      n: 0,
      nx: 0,
      ny: 1,
      nz: 0,
      vn: 0,
      bx: 0,
      by: 0,
      bz: 0,
      mu: 0,
      depth: 0,
      soft: false,
      on: null,
    }));
    this.twins = this.pads.map((p) => ({ ...p }));
  }
  /** A rest-space point in the part's own axes. */
  own(p: P3): P3 {
    return qrot(qinv(this.f), sub(p, this.c));
  }
  /** Inverse inertia times a world vector. */
  ease(x: number, y: number, z: number): P3 {
    const a = qrot(qinv(this.q), [x, y, z]);
    return qrot(this.q, [a[0] * this.i[0], a[1] * this.i[1], a[2] * this.i[2]]);
  }
  turn(x: number, y: number, z: number) {
    const [a, b, c, d] = this.q,
      q = this.q;
    q[0] += 0.5 * (x * d + y * c - z * b);
    q[1] += 0.5 * (y * d + z * a - x * c);
    q[2] += 0.5 * (z * d + x * b - y * a);
    q[3] += 0.5 * (-x * a - y * b - z * c);
    const n = Math.hypot(q[0], q[1], q[2], q[3]);
    q[0] /= n;
    q[1] /= n;
    q[2] /= n;
    q[3] /= n;
  }
  /** How easily the point at `r` gives way along `n`. */
  give(r: P3, n: P3) {
    const a = cross(r, n);
    return this.w + dot(a, this.ease(a[0], a[1], a[2]));
  }
  /** Move the part by a push `p` at `r`. */
  shove(r: P3, p: P3, s: number) {
    const k = s * this.w,
      t = this.ease(...cross(r, p));
    this.x[0] += p[0] * k;
    this.x[1] += p[1] * k;
    this.x[2] += p[2] * k;
    this.turn(t[0] * s, t[1] * s, t[2] * s);
  }
  /** The same, on its velocity. */
  kick(r: P3, p: P3, s = 1) {
    const k = s * this.w,
      t = this.ease(...cross(r, p));
    this.v[0] += p[0] * k;
    this.v[1] += p[1] * k;
    this.v[2] += p[2] * k;
    this.o[0] += t[0] * s;
    this.o[1] += t[1] * s;
    this.o[2] += t[2] * s;
  }
  speed(r: P3): P3 {
    const a = cross(this.o, r);
    return [this.v[0] + a[0], this.v[1] + a[1], this.v[2] + a[2]];
  }
}

/** `bend`: [least, most] about the joint's own y and z, then twist along the limb, in radians, all measured from `mid`. */
interface Joint {
  a: Solid;
  b: Solid;
  ra: P3;
  rb: P3;
  /** The middle of what the joint can do: the limb's axes seen from its parent. */
  mid: Quat;
  y: [number, number];
  z: [number, number];
  twist: [number, number];
  /** A cone (shoulder, hip, neck) rather than separate stops. */
  round: boolean;
  /** Muscle: newton metres per radian, and how much the joint resists being moved at all. */
  k: number;
  damp: number;
  /** Where the muscle wants it, and where it was when the fall began. */
  want: Quat;
  from: Quat;
  /** The skeleton and the figure do not agree to the centimetre when it starts; the difference is let out slowly. */
  slack: P3;
}
/** Something big and loose that a body can hit and be hit by: the giant coin. */
export interface Slab {
  x: P3;
  /** Is a ball at `at` of radius `r` inside it? Fills in which way is out and how far. */
  inside(at: P3, r: number, out: { n: P3; deep: number }): boolean;
  speed(r: P3): P3;
  give(r: P3, n: P3): number;
  push(r: P3, p: P3, s: number): void;
  tick(h: number, boxes: Box[]): void;
  /** It has come to rest. */
  done: boolean;
}
export interface Fallen {
  t: number;
  s: number;
  /** Rest space to world, for each part. */
  bones: Record<Part, Xf>;
  joints: Joints;
  vel: P3;
  /** Turning of the whole body, radians a second about the world axes. */
  spin: P3;
  rnd: () => number;
}

export class Body {
  readonly parts: Solid[] = [];
  private by = {} as Record<Part, Solid>;
  private joints: Joint[] = [];
  private pairs: [Solid, Solid, number, P3, P3, P3, P3][] = [];
  private t = 0;
  hint: number;
  private land: Land;
  /** When the trunk first met something, and how still it has been since. */
  private down = -1;
  private quiet = 0;
  private odd: number[];
  asleep = false;
  slab: Slab | null = null;
  private sprung = -9;
  /** How fast the trunk is scraping along something, this tick. */
  rubbing = 0;
  /** Hardest knock to the head this tick. */
  bonk = 0;
  /** Set by the owner: told of every blow. */
  heard: (part: Part, speed: number, x: number, y: number, z: number) => void = () => {};
  /** For the first moments a rider thrown at a car goes over it, not into it. */
  vault = 0;

  constructor(land: Land, a: Fallen) {
    this.land = land;
    this.hint = a.s;
    this.odd = Array.from({ length: 6 }, () => a.rnd() - 0.5);
    const J = a.joints,
      mid = (p: P3, q: P3): P3 => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2],
      at = (p: P3, x: number, y: number, z = 0): P3 => [p[0] + x, p[1] + y, p[2] + z],
      flat: Quat = [0, 0, 0, 1];
    const box = (m: number, x: number, y: number, z: number): P3 => [
      (m * (y * y + z * z)) / 12,
      (m * (x * x + z * z)) / 12,
      (m * (x * x + y * y)) / 12,
    ];
    const add = (name: Part, m: number, c: P3, f: Quat, I: P3, pads: [P3, number][]) => {
      const s = new Solid(name, m, c, f, I, pads);
      this.parts.push(s);
      this.by[name] = s;
    };
    add('hips', 13, [-0.02, 0.98, 0], flat, box(13, 0.24, 0.26, 0.36), [
      [[-0.03, 0.96, -0.09], 0.115],
      [[-0.03, 0.96, 0.09], 0.115],
    ]);
    add('chest', 27, [-0.005, 1.31, 0], flat, box(27, 0.25, 0.46, 0.36), [
      [[0, 1.42, -0.14], 0.085],
      [[0, 1.42, 0.14], 0.085],
      [[0.035, 1.28, -0.07], 0.095],
      [[0.035, 1.28, 0.07], 0.095],
      [[-0.045, 1.28, -0.07], 0.095],
      [[-0.045, 1.28, 0.07], 0.095],
    ]);
    add('head', 6, [0.045, 1.68, 0], flat, box(6, 0.24, 0.3, 0.2), [
      [[0.035, 1.715, 0], 0.122],
      [[0.085, 1.63, 0], 0.062],
    ]);
    for (const n of ['L', 'R'] as const) {
      const limb = (name: Part, m: number, p: P3, q: P3, side: P3, r: number, pads: [P3, number][]) => {
        const L = Math.hypot(...sub(q, p)),
          across = m * ((L * L) / 12 + (r * r) / 4);
        add(
          name,
          m,
          mid(p, q),
          frame(sub(q, p), side),
          [Math.max(m * r * r * 0.8, across * 0.3), across, across],
          pads,
        );
      };
      const back: P3 = [-1, 0, 0],
        fore: P3 = [1, 0, 0];
      limb(`arm${n}`, 2.3, J['arm' + n], J['fore' + n], back, 0.05, [[J['fore' + n], 0.043]]);
      limb(`fore${n}`, 1.8, J['fore' + n], J['knuckle' + n], back, 0.04, [
        [J['hand' + n], 0.032],
        [at(J['knuckle' + n], 0.03, -0.02), 0.026],
      ]);
      limb(`thigh${n}`, 9.2, J['thigh' + n], J['shin' + n], fore, 0.08, [
        [mid(J['thigh' + n], J['shin' + n]), 0.078],
        [J['shin' + n], 0.058],
      ]);
      limb(`shin${n}`, 3.9, J['shin' + n], J['foot' + n], fore, 0.055, [
        [mid(J['shin' + n], J['foot' + n]), 0.05],
        [J['foot' + n], 0.042],
      ]);
      add(
        `foot${n}`,
        1.2,
        mid(J['foot' + n], J['toe' + n]),
        frame(sub(J['toe' + n], J['foot' + n]), [0, 1, 0]),
        [0.004, 0.007, 0.007],
        [
          [at(J['foot' + n], -0.045, -0.028), 0.042],
          [at(J['toe' + n], -0.02, 0.012, 0), 0.036],
        ],
      );
    }
    // Put every part where the riding pose had it.
    for (const p of this.parts) {
      const b = a.bones[p.name],
        R: Quat = [b[3], b[4], b[5], b[6]],
        c = qrot(R, p.c);
      p.x = [b[0] + c[0], b[1] + c[1], b[2] + c[2]];
      p.q = qmul(R, p.f);
      p.px = [...p.x];
      p.pq = [...p.q];
    }
    const M = this.parts.reduce((m, p) => m + 1 / p.w, 0),
      com: P3 = [0, 1, 2].map((k) => this.parts.reduce((m, p) => m + p.x[k] / p.w, 0) / M) as P3;
    for (const p of this.parts) {
      const r = cross(a.spin, sub(p.x, com));
      p.v = [a.vel[0] + r[0], a.vel[1] + r[1], a.vel[2] + r[2]];
      p.o = [...a.spin];
    }
    const D = Math.PI / 180,
      deg = (p: number, q: number): [number, number] => [p * D, q * D];
    const join = (
      pa: Part,
      pb: Part,
      where: P3,
      mid: Quat,
      y: [number, number],
      z: [number, number],
      twist: [number, number],
      round: boolean,
      k: number,
      damp: number,
    ) => {
      const A = this.by[pa],
        B = this.by[pb],
        ra = A.own(where),
        rb = B.own(where),
        wa = qrot(A.q, ra),
        wb = qrot(B.q, rb),
        slack = qrot(qinv(A.q), [
          B.x[0] + wb[0] - A.x[0] - wa[0],
          B.x[1] + wb[1] - A.x[1] - wa[1],
          B.x[2] + wb[2] - A.x[2] - wa[2],
        ]),
        from = qmul(qinv(A.q), B.q);
      this.joints.push({ a: A, b: B, ra, rb, mid, y, z, twist, round, k, damp, want: [...from], from, slack });
    };
    // Trunk: z bends it forward (negative) and back, y is the twist of the spine, x leans it sideways.
    join('hips', 'chest', [-0.01, 1.11, 0], quatOf(0, 0, -0.3), deg(-28, 28), deg(-42, 38), deg(-24, 24), true, 190, 9);
    join(
      'chest',
      'head',
      [0.02, 1.55, 0],
      quatOf(0, 0, -0.05),
      deg(-55, 55),
      deg(-42, 45),
      deg(-32, 32),
      true,
      34,
      1.6,
    );
    for (const [n, s] of [
      ['L', -1],
      ['R', 1],
    ] as const) {
      const none: [number, number] = [-0.03, 0.03];
      join(
        'chest',
        `arm${n}`,
        J['arm' + n],
        frame([0.66, -0.4, s * 0.62], [-0.5, -0.8, s * 0.1]),
        deg(-88, 88),
        deg(-88, 88),
        deg(-75, 75),
        true,
        60,
        1.5,
      );
      join(`arm${n}`, `fore${n}`, J['fore' + n], flat, none, deg(-142, -3), deg(-18, 18), false, 36, 0.9);
      join(
        'hips',
        `thigh${n}`,
        J['thigh' + n],
        frame([0.72, -0.66, s * 0.2], [0.68, 0.72, 0]),
        deg(-34, 34),
        deg(-72, 68),
        deg(-32, 32),
        true,
        150,
        4,
      );
      join(`thigh${n}`, `shin${n}`, J['shin' + n], flat, none, deg(-138, -2), none, false, 80, 2.2);
      const A = this.by[`shin${n}`],
        B = this.by[`foot${n}`];
      join(
        `shin${n}`,
        `foot${n}`,
        J['foot' + n],
        qmul(qinv(A.f), B.f),
        deg(-14, 14),
        deg(-38, 22),
        deg(-12, 12),
        false,
        22,
        0.5,
      );
    }
    // Parts that would otherwise pass through each other, as round bars.
    const bar = (p: Part): [P3, P3] => {
      const n = p.slice(-1);
      if (p === 'hips')
        return [
          [-0.03, 0.96, -0.08],
          [-0.03, 0.96, 0.08],
        ];
      if (p === 'chest')
        return [
          [0, 1.16, 0],
          [0, 1.4, 0],
        ];
      if (p === 'head')
        return [
          [0.03, 1.66, 0],
          [0.03, 1.73, 0],
        ];
      if (p.startsWith('fore')) return [J['fore' + n], J['knuckle' + n]];
      if (p.startsWith('thigh')) return [mid(J['thigh' + n], J['shin' + n]), J['shin' + n]];
      if (p.startsWith('shin')) return [J['shin' + n], J['foot' + n]];
      return [J['arm' + n], J['fore' + n]];
    };
    const keep = (p: Part, q: Part, gap: number) => {
      const A = this.by[p],
        B = this.by[q],
        [a0, a1] = bar(p),
        [b0, b1] = bar(q);
      this.pairs.push([A, B, gap, A.own(a0), A.own(a1), B.own(b0), B.own(b1)]);
    };
    for (const n of ['L', 'R']) {
      keep(`fore${n}` as Part, 'chest', 0.17);
      keep(`fore${n}` as Part, 'hips', 0.155);
      keep(`fore${n}` as Part, 'head', 0.155);
      keep(`shin${n}` as Part, 'hips', 0.17);
      for (const o of ['L', 'R']) keep(`fore${n}` as Part, `thigh${o}` as Part, 0.115);
    }
    for (const n of ['L', 'R']) keep(`thigh${n}` as Part, 'chest', 0.2);
    keep('foreL', 'foreR', 0.08);
    keep('thighL', 'thighR', 0.145);
    keep('shinL', 'shinR', 0.105);
    keep('thighL', 'shinR', 0.125);
    keep('thighR', 'shinL', 0.125);
  }

  /** What the rider is trying to do right now: hang on, then reach for the ground, then cover up, then nothing. */
  private act() {
    const t = this.t,
      { chest, hips } = this.by,
      seen = smooth(0.1, 0.3, t) /* it takes a moment to understand that you are falling */,
      hurt = this.down < 0 ? 0 : smooth(0, 0.22, this.down < 0 ? 0 : t - this.down),
      slow = Math.hypot(...chest.v),
      over = this.down < 0 ? 0 : smooth(2.6, 0.7, slow) * smooth(0.25, 1, t - this.down),
      v = Math.hypot(slow, 1),
      // Toward where you are about to land, as the chest sees it.
      ahead = qrot(qinv(chest.q), unit([(chest.v[0] / v) * 0.75, -0.9, (chest.v[2] / v) * 0.75])),
      up = qrot(chest.q, [0, 1, 0])[1],
      o = this.odd;
    for (const j of this.joints) {
      const n = j.b.name,
        s = n.endsWith('L') ? -1 : 1,
        e = o[(n.length + (s > 0 ? 1 : 0)) % 6];
      let to: Quat = j.from,
        k = 1;
      if (n === 'chest') to = quatOf(0, 0, -0.32 - 0.1 * hurt);
      else if (n === 'head')
        to = quatOf(0, 0, up < 0.2 || hurt > 0 ? -0.55 : 0.4); // chin in when going over, eyes up when not
      else if (n.startsWith('arm')) {
        const reach: P3 = [Math.max(0.12, ahead[0]) + 0.15, ahead[1], ahead[2] * 0.6 + s * 0.42],
          guard: P3 = [0.8, 0.05 + 0.3 * e, s * 0.3];
        to = frame(unit([0, 1, 2].map((i) => reach[i] + (guard[i] - reach[i]) * hurt) as P3), [-0.45, -0.7, s * 0.55]);
      } else if (n.startsWith('fore')) to = quatOf(0, 0, -0.42 - 0.3 * e - (1.15 + e * 0.6) * hurt);
      else if (n.startsWith('thigh')) {
        const a = 0.55 + 0.7 * e - 0.15 * hurt;
        to = frame([Math.sin(a), -Math.cos(a), s * (0.16 + 0.1 * e)], [Math.cos(a), Math.sin(a), 0]);
      } else if (n.startsWith('shin')) to = quatOf(0, 0, -0.75 - 0.9 * e + 0.15 * hurt);
      else to = qmul(j.mid, quatOf(0, 0, -0.25)); // feet
      const legs = n.startsWith('thigh') || n.startsWith('shin');
      k = (0.55 + 0.45 * seen) * (1 - (legs ? 0.8 : n === 'chest' ? 0.75 : 0.55) * hurt) * (1 - over);
      j.want = seen < 1 ? blend(j.from, to, seen) : to;
      this.pull.set(j, j.k * k);
    }
    void hips;
  }
  private pull = new Map<Joint, number>();

  /** One tick of the game: a sixtieth of a second. */
  step(boxes: Box[]) {
    this.rubbing = this.bonk = 0;
    if (this.asleep) return;
    for (const p of this.parts) this.land.look(p.x[0], p.x[2], this.hint, p.g);
    this.hint = this.by.hips.g.l.s;
    this.act();
    for (let i = 0; i < SUB; i++) this.sub(boxes);
    let e = 0;
    for (const p of this.parts) e = Math.max(e, Math.hypot(...p.v), Math.hypot(...p.o) * 0.25);
    this.quiet = e < 0.16 ? this.quiet + 1 : 0;
    if (this.quiet > 24 && (!this.slab || this.slab.done)) this.asleep = true;
  }

  private sub(boxes: Box[]) {
    this.t += H;
    for (const p of this.parts) {
      p.px[0] = p.x[0];
      p.px[1] = p.x[1];
      p.px[2] = p.x[2];
      p.pq[0] = p.q[0];
      p.pq[1] = p.q[1];
      p.pq[2] = p.q[2];
      p.pq[3] = p.q[3];
      p.v[1] -= G * H;
      p.x[0] += p.v[0] * H;
      p.x[1] += p.v[1] * H;
      p.x[2] += p.v[2] * H;
      p.turn(p.o[0] * H, p.o[1] * H, p.o[2] * H);
    }
    const settle = Math.min(1, this.t / 0.25);
    for (const j of this.joints) this.muscle(j);
    for (const j of this.joints) this.stop(j, settle);
    for (const j of this.joints) this.hold(j, 1 - settle);
    this.apart();
    for (const p of this.parts) for (const c of p.pads) this.meet(p, c, boxes);
    if (this.slab) {
      this.slab.tick(H, boxes);
      for (const p of this.parts) for (const c of p.twins) this.clash(p, c, this.slab);
    }
    for (const j of this.joints) this.hold(j, 1 - settle);
    // What each part actually did is its speed.
    for (const p of this.parts) {
      const d = vecOf(qmul(p.q, qinv(p.pq)));
      for (let k = 0; k < 3; k++) {
        p.v[k] = (p.x[k] - p.px[k]) / H;
        p.o[k] = d[k] / H;
      }
    }
    for (const p of this.parts) for (const c of p.pads) if (c.n > 0) this.rub(p, c);
    if (this.slab) for (const p of this.parts) for (const c of p.twins) if (c.n > 0) this.rub(p, c);
    // Springs give back to the whole body what its heaviest part brought.
    let up = 0;
    for (const p of [this.by.hips, this.by.chest])
      for (const c of p.pads) if (c.n > 0 && c.soft && c.ny > 0.7) up = Math.max(up, -c.vn);
    if (up > 1.4 && this.t > this.sprung + 0.3) {
      this.sprung = this.t;
      for (const p of this.parts) p.v[1] = Math.max(p.v[1], 0) + up * 0.78;
    }
    for (const j of this.joints) this.calm(j);
    for (const p of this.parts) {
      const v = Math.hypot(...p.v),
        o = Math.hypot(...p.o),
        top = p.w < 0.2 ? 14 : 24;
      if (p.v[1] > 4.6) p.v[1] = 4.6;
      if (v > 24) for (let k = 0; k < 3; k++) p.v[k] *= 24 / v;
      if (o > top) for (let k = 0; k < 3; k++) p.o[k] *= top / o;
    }
  }

  /** Turn two parts toward each other by `d` (axis times angle, world). `soft` is 0 for bone and more for muscle. */
  private bring(a: Solid, b: Solid, d: P3, soft: number, share = 1) {
    const th = Math.hypot(d[0], d[1], d[2]);
    if (th < 1e-6) return;
    const x = d[0] / th,
      y = d[1] / th,
      z = d[2] / th,
      ia = a.ease(x, y, z),
      ib = b.ease(x, y, z),
      w = ia[0] * x + ia[1] * y + ia[2] * z + ib[0] * x + ib[1] * y + ib[2] * z,
      l = (th * share) / (w + soft);
    a.turn(-ia[0] * l, -ia[1] * l, -ia[2] * l);
    b.turn(ib[0] * l, ib[1] * l, ib[2] * l);
  }
  private muscle(j: Joint) {
    const k = this.pull.get(j)!;
    if (k < 0.5) return;
    this.bring(j.a, j.b, vecOf(qmul(qmul(j.a.q, j.want), qinv(j.b.q))), 1 / (k * H * H));
  }
  /** Bones only go so far. */
  private stop(j: Joint, share: number) {
    const rel = qmul(qinv(j.mid), qmul(qinv(j.a.q), j.b.q));
    if (rel[3] < 0) for (let i = 0; i < 4; i++) rel[i] = -rel[i];
    // Split into a twist along the limb (x) and a swing across it.
    const n = Math.hypot(rel[0], rel[3]) || 1,
      twist: Quat = n < 1e-6 ? [0, 0, 0, 1] : [rel[0] / n, 0, 0, rel[3] / n],
      swing = vecOf(qmul(rel, qinv(twist))),
      tw = 2 * Math.atan2(twist[0], twist[3]);
    let y = swing[1],
      z = swing[2];
    const t = clamp(tw, j.twist[0], j.twist[1]);
    if (j.round) {
      const a = y / (y < 0 ? -j.y[0] : j.y[1]),
        b = z / (z < 0 ? -j.z[0] : j.z[1]),
        r = Math.hypot(a, b);
      if (r > 1) {
        y /= r;
        z /= r;
      }
    } else {
      y = clamp(y, j.y[0], j.y[1]);
      z = clamp(z, j.z[0], j.z[1]);
    }
    if (y === swing[1] && z === swing[2] && t === tw) return;
    const to = qmul(j.a.q, qmul(j.mid, qmul(quatOf(0, y, z), quatOf(t, 0, 0))));
    this.bring(j.a, j.b, vecOf(qmul(to, qinv(j.b.q))), 0, share);
  }
  private hold(j: Joint, slack: number) {
    const { a, b } = j,
      ra = qrot(
        a.q,
        slack > 0 ? [j.ra[0] + j.slack[0] * slack, j.ra[1] + j.slack[1] * slack, j.ra[2] + j.slack[2] * slack] : j.ra,
      ),
      rb = qrot(b.q, j.rb),
      d: P3 = [b.x[0] + rb[0] - a.x[0] - ra[0], b.x[1] + rb[1] - a.x[1] - ra[1], b.x[2] + rb[2] - a.x[2] - ra[2]],
      c = Math.hypot(d[0], d[1], d[2]);
    if (c < 1e-7) return;
    const n: P3 = [d[0] / c, d[1] / c, d[2] / c],
      l = c / (a.give(ra, n) + b.give(rb, n)),
      p: P3 = [n[0] * l, n[1] * l, n[2] * l];
    a.shove(ra, p, 1);
    b.shove(rb, p, -1);
  }
  private apart() {
    for (const [a, b, gap, a0, a1, b0, b1] of this.pairs) {
      const dx = a.x[0] - b.x[0],
        dy = a.x[1] - b.x[1],
        dz = a.x[2] - b.x[2];
      if (dx * dx + dy * dy + dz * dz > 0.4) continue;
      const p0 = qrot(a.q, a0),
        p1 = qrot(a.q, a1),
        q0 = qrot(b.q, b0),
        q1 = qrot(b.q, b1),
        u = sub(p1, p0),
        v = sub(q1, q0),
        w: P3 = [p0[0] - q0[0] + dx, p0[1] - q0[1] + dy, p0[2] - q0[2] + dz],
        A = dot(u, u),
        B = dot(u, v),
        C = dot(v, v),
        D = dot(u, w),
        E = dot(v, w),
        N = A * C - B * B;
      let s = N > 1e-8 ? clamp((B * E - C * D) / N, 0, 1) : 0.5;
      const f = clamp((B * s + E) / C, 0, 1);
      s = clamp((B * f - D) / A, 0, 1);
      const d: P3 = [w[0] + u[0] * s - v[0] * f, w[1] + u[1] * s - v[1] * f, w[2] + u[2] * s - v[2] * f],
        l = Math.hypot(d[0], d[1], d[2]);
      if (l >= gap || l < 1e-5) continue;
      const n: P3 = [d[0] / l, d[1] / l, d[2] / l],
        ra: P3 = [p0[0] + u[0] * s, p0[1] + u[1] * s, p0[2] + u[2] * s],
        rb: P3 = [q0[0] + v[0] * f, q0[1] + v[1] * f, q0[2] + v[2] * f],
        k = Math.min((gap - l) * 0.3, 0.004) / (a.give(ra, n) + b.give(rb, n)),
        p: P3 = [n[0] * k, n[1] * k, n[2] * k];
      a.shove(ra, p, 1);
      b.shove(rb, p, -1);
    }
  }
  /** A pad against the road, a wall or a car. */
  private meet(p: Solid, c: Pad, boxes: Box[]) {
    c.n = 0;
    c.soft = false;
    const g = p.g,
      r = qrot(p.q, c.at),
      x = p.x[0] + r[0],
      y = p.x[1] + r[1],
      z = p.x[2] + r[2],
      high = (y - g.y - g.gx * (x - g.x) - g.gz * (z - g.z)) * g.ny - c.r;
    if (high < 0) this.press(p, c, r, g.nx, g.ny, g.nz, -high, 0, 0, p.w < 0.2 ? 0.8 : 0.55);
    if (inside(g, boxes, x, y, z, c.r, this.vault > this.t)) {
      if (hit.deep > 0.002 || c.n === 0)
        this.press(p, c, r, hit.nx, hit.ny, hit.nz, hit.deep, hit.vx, hit.vz, this.vault > this.t ? 0.1 : 0.35);
      c.soft = hit.soft;
    }
  }
  private way = { n: [0, 1, 0] as P3, deep: 0 };
  private clash(p: Solid, c: Pad, slab: Slab) {
    c.n = 0;
    const r = qrot(p.q, c.at),
      at: P3 = [p.x[0] + r[0], p.x[1] + r[1], p.x[2] + r[2]],
      w = this.way;
    if (!slab.inside(at, c.r, w)) return;
    const arm: P3 = [0, 1, 2].map((k) => at[k] - w.n[k] * c.r - slab.x[k]) as P3,
      v = slab.speed(arm);
    c.on = slab;
    c.by = v[1];
    this.press(p, c, r, w.n[0], w.n[1], w.n[2], w.deep, v[0], v[2], 0.4, slab.give(arm, w.n));
    // It gets as good as it gives.
    slab.push(arm, w.n, -c.n / H);
  }
  private press(
    p: Solid,
    c: Pad,
    r0: P3,
    nx: number,
    ny: number,
    nz: number,
    deep: number,
    bx: number,
    bz: number,
    mu: number,
    more = 0,
  ) {
    const n: P3 = [nx, ny, nz],
      r: P3 = [r0[0] - nx * c.r, r0[1] - ny * c.r, r0[2] - nz * c.r],
      before = p.speed(r),
      into = (before[0] - bx) * nx + (before[1] - c.by) * ny + (before[2] - bz) * nz,
      // A roof may overlap several pads at contact. Resolving the entire
      // overlap in one substep would act like a second launch impulse.
      limit = this.vault > this.t ? Math.max(0, -into) * H + 0.0006 : 0.02,
      l = Math.min(deep, limit) / (p.give(r, n) + more);
    c.vn = into;
    // Only what stopped it falling counts for friction, not being lifted out of something it started in.
    c.n = Math.min(l, (Math.max(0, -c.vn) * H + (deep > 0.01 ? 0 : 0.0015)) / (p.give(r, n) + more));
    c.nx = nx;
    c.ny = ny;
    c.nz = nz;
    c.bx = bx;
    c.bz = bz;
    c.mu = mu;
    c.depth = deep;
    p.shove(r, [nx * l, ny * l, nz * l], 1);
    if (this.down < 0 && (p.name === 'hips' || p.name === 'chest' || p.name === 'head')) this.down = this.t;
    if (p.name === 'head') this.bonk = Math.max(this.bonk, -c.vn);
    if (c.vn < -1.6) this.heard(p.name, -c.vn, p.x[0], p.x[1], p.x[2]);
  }
  /** Flesh hardly bounces, and cloth and skin grip the road. */
  private rub(p: Solid, c: Pad) {
    const at = qrot(p.q, c.at),
      n: P3 = [c.nx, c.ny, c.nz],
      r: P3 = [at[0] - n[0] * c.r, at[1] - n[1] * c.r, at[2] - n[2] * c.r];
    let u = p.speed(r);
    u = [u[0] - c.bx, u[1] - c.by, u[2] - c.bz];
    const vn = dot(u, n),
      back = c.vn < -1.5 ? -c.vn * (c.soft ? 0.3 : 0.1) : 0,
      jn = (back - vn) / p.give(r, n);
    // Anything faster than that is the solver pushing it out of the ground, not a bounce.
    p.kick(r, [n[0] * jn, n[1] * jn, n[2] * jn]);
    u = p.speed(r);
    const w = dot([u[0] - c.bx, u[1] - c.by, u[2] - c.bz], n),
      t: P3 = [u[0] - c.bx - n[0] * w, u[1] - c.by - n[1] * w, u[2] - c.bz - n[2] * w],
      s = Math.hypot(...t);
    if (p.w < 0.2 && s > this.rubbing) this.rubbing = s;
    if (s < 1e-5) return;
    const d: P3 = [t[0] / s, t[1] / s, t[2] / s],
      f = Math.min((c.mu * c.n) / H, s / p.give(r, d));
    p.kick(r, [-d[0] * f, -d[1] * f, -d[2] * f]);
    if (c.on) c.on.push(sub([p.x[0] + r[0], p.x[1] + r[1], p.x[2] + r[2]], c.on.x), d, f);
  }
  /** Living joints are stiff to move: without this everything flaps. */
  private calm(j: Joint) {
    const { a, b } = j,
      d: P3 = [b.o[0] - a.o[0], b.o[1] - a.o[1], b.o[2] - a.o[2]],
      s = Math.hypot(...d);
    if (s < 1e-6) return;
    const x = d[0] / s,
      y = d[1] / s,
      z = d[2] / s,
      ia = a.ease(x, y, z),
      ib = b.ease(x, y, z),
      w = ia[0] * x + ia[1] * y + ia[2] * z + ib[0] * x + ib[1] * y + ib[2] * z,
      l = (s * (1 - Math.exp(-j.damp * w * H))) / w;
    for (let k = 0; k < 3; k++) {
      a.o[k] += ia[k] * l;
      b.o[k] -= ib[k] * l;
    }
  }

  /** The heavy parts, for the bike to bump into. */
  trunk() {
    return [this.by.hips, this.by.chest];
  }
  get head() {
    return this.by.head;
  }
  /** Rest space to world, for each part, as seven numbers. */
  out(o: Float32Array, at: number) {
    for (const n of PARTS) {
      const p = this.by[n];
      const R = qmul(p.q, qinv(p.f)),
        c = qrot(R, p.c);
      o[at++] = p.x[0] - c[0];
      o[at++] = p.x[1] - c[1];
      o[at++] = p.x[2] - c[2];
      o[at++] = R[0];
      o[at++] = R[1];
      o[at++] = R[2];
      o[at++] = R[3];
    }
  }
}
/** Part of the way from one turn to another. */
export function blend(a: Quat, b: Quat, u: number): Quat {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1,
    q: Quat = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) q[i] = a[i] + (b[i] * s - a[i]) * u;
  const n = Math.hypot(...q);
  return q.map((v) => v / n) as Quat;
}
