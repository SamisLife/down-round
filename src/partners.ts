// The two riders on the startup hill: cartoon versions of real YC partners, sculpted from a short description of each one. No photos.
// Names and roles are from ycombinator.com/people. Everything they "say" in the game is a joke of ours.
import * as THREE from 'three';
import { L, Mesher, mixC, rgb } from './world/geo.ts';
import { canvas, tex } from './world/textures.ts';

type C3 = readonly [number, number, number];
type P3 = [number, number, number];
export type Mood = 'happy' | 'meh' | 'angry';
interface Hair {
  color: string;
  line?: number;
  top?: number;
  side?: number;
  quiff?: number;
  sweep?: number;
  wave?: number;
  fringe?: number;
  long?: number;
  bun?: boolean;
}
export interface Partner {
  id: string;
  name: string;
  role: string;
  skin: string;
  hair: Hair | null;
  brow: string;
  browK?: number;
  eyes?: string;
  jaw?: number;
  nose?: number;
  beard?: { kind: 'full' | 'goatee' | 'stubble'; color: string };
  glasses?: { color: string; round?: boolean };
  lips?: string;
  lash?: boolean;
  shirt: string;
  collar?: string;
  check?: string;
  bike: string;
  /** Investors only: what it says on the back. */
  firm?: string;
}
const BLACK = '#15110f';
export const PARTNERS: Partner[] = [
  {
    id: 'garry',
    name: 'Garry Tan',
    role: 'President & CEO',
    skin: '#e3a880',
    hair: { color: BLACK, line: 0.62, top: 0.016, side: 0.006, quiff: 0.034, sweep: 0.4 },
    brow: BLACK,
    browK: 1.15,
    beard: { kind: 'goatee', color: '#231a17' },
    glasses: { color: '#121214', round: true },
    shirt: '#1b1c20',
    bike: '#f2b632',
  },
  {
    id: 'jared',
    name: 'Jared Friedman',
    role: 'Managing Partner',
    skin: '#edb692',
    hair: { color: '#a8764a', line: 0.6, top: 0.024, side: 0.01, quiff: 0.016, wave: 1 },
    brow: '#94683f',
    eyes: '#5f86a3',
    beard: { kind: 'stubble', color: '#a3663a' },
    shirt: '#7d7796',
    collar: '#8d88a8',
    check: '#d9d6e4',
    bike: '#12908a',
  },
  {
    id: 'diana',
    name: 'Diana Hu',
    role: 'Managing Partner',
    skin: '#efbd99',
    hair: { color: '#17100f', line: 0.62, top: 0.018, side: 0.014, sweep: -0.5, long: 0.31 },
    brow: '#221815',
    browK: 0.75,
    jaw: 0.3,
    nose: 0.82,
    glasses: { color: '#3a2d66' },
    lips: '#c2383f',
    lash: true,
    shirt: '#22242b',
    bike: '#7a4fc0',
  },
  {
    id: 'harj',
    name: 'Harj Taggar',
    role: 'Managing Partner',
    skin: '#cf9468',
    hair: { color: '#14100e', line: 0.64, top: 0.024, side: 0.007, quiff: 0.014 },
    brow: '#17110e',
    browK: 1.35,
    jaw: 0.25,
    nose: 1.12,
    beard: { kind: 'stubble', color: '#2b1d15' },
    shirt: '#17181b',
    bike: '#2456c9',
  },
  {
    id: 'tom',
    name: 'Tom Blomfield',
    role: 'General Partner',
    skin: '#f0b493',
    hair: { color: '#b98148', line: 0.66, top: 0.02, side: 0.009, quiff: 0.026, sweep: 0.8 },
    brow: '#a06f3f',
    eyes: '#5d8aa8',
    beard: { kind: 'stubble', color: '#b87440' },
    shirt: '#27324e',
    bike: '#e9e5da',
  },
  {
    id: 'gustaf',
    name: 'Gustaf Alströmer',
    role: 'General Partner',
    skin: '#ecb893',
    hair: { color: '#3b2a20', line: 0.5, top: 0.02, side: 0.012, fringe: 0.02, sweep: -0.5 },
    brow: '#35261d',
    eyes: '#6a7f72',
    jaw: 0.24,
    beard: { kind: 'stubble', color: '#6b4d3a' },
    shirt: '#eceae4',
    bike: '#2f7fd6',
  },
  {
    id: 'pete',
    name: 'Pete Koomen',
    role: 'General Partner',
    skin: '#eab08c',
    hair: null,
    brow: '#4a3628',
    eyes: '#5f7f93',
    beard: { kind: 'full', color: '#3d2c22' },
    shirt: '#6f7480',
    collar: '#a9c0df',
    bike: '#1f7a4d',
  },
  {
    id: 'ankit',
    name: 'Ankit Gupta',
    role: 'General Partner',
    skin: '#9a653f',
    hair: { color: '#110d0c', line: 0.6, top: 0.03, side: 0.012, quiff: 0.012, wave: 0.7 },
    brow: '#120e0c',
    browK: 1.2,
    beard: { kind: 'full', color: '#15100e' },
    shirt: '#8b93a0',
    collar: '#3e4660',
    bike: '#8fc23c',
  },
  {
    id: 'vivian',
    name: 'Vivian Midha Shen',
    role: 'General Partner',
    skin: '#eebb95',
    hair: { color: '#14100f', line: 0.66, top: 0.016, side: 0.013, long: 0.33 },
    brow: '#1d1512',
    browK: 0.75,
    jaw: 0.3,
    nose: 0.82,
    lips: '#c4605c',
    lash: true,
    shirt: '#1d1e24',
    bike: '#35b6e0',
  },
  {
    id: 'david',
    name: 'David Lieb',
    role: 'General Partner',
    skin: '#f0b795',
    hair: { color: '#7c5434', line: 0.52, top: 0.022, side: 0.013, fringe: 0.022, sweep: 0.9 },
    brow: '#6d4a2f',
    eyes: '#56788c',
    beard: { kind: 'full', color: '#7a4f2f' },
    shirt: '#1c1d21',
    bike: '#8a3f8f',
  },
  {
    id: 'harshita',
    name: 'Harshita Arora',
    role: 'General Partner',
    skin: '#b9784d',
    hair: { color: '#120d0c', line: 0.68, top: 0.01, side: 0.008, bun: true },
    brow: '#150f0d',
    browK: 0.95,
    jaw: 0.25,
    nose: 0.88,
    lips: '#a9504a',
    lash: true,
    shirt: '#222846',
    check: '#cf6d64',
    bike: '#e0559a',
  },
  {
    id: 'tyler',
    name: 'Tyler Bosmeny',
    role: 'General Partner',
    skin: '#e9ae88',
    hair: { color: '#2e2019', line: 0.62, top: 0.018, side: 0.007, quiff: 0.016 },
    brow: '#2c1f18',
    eyes: '#5b4433',
    beard: { kind: 'stubble', color: '#3f2c21' },
    shirt: '#5b8fc4',
    collar: '#6a9ccf',
    bike: '#4a9e46',
  },
];
const NAVY = '#27344b',
  SAND = '#b9a688';
/** Level 4. None of these people exist, and neither do their funds. */
export const INVESTORS: Partner[] = [
  {
    id: 'inv-skip',
    name: 'Skip Van Dilute',
    firm: 'SECOND YACHT CAPITAL',
    role: 'Investor',
    skin: '#eeb08a',
    hair: { color: '#c9b9a2', line: 0.6, top: 0.024, side: 0.01, quiff: 0.03, sweep: 0.9 },
    brow: '#a8967c',
    eyes: '#5b86a8',
    shirt: NAVY,
    collar: '#a9c4e6',
    bike: '#d8b04a',
  },
  {
    id: 'inv-prudence',
    name: 'Prudence Clawback',
    firm: 'GOLDEN HANDCUFFS',
    role: 'Investor',
    skin: '#f0bf9c',
    hair: { color: '#8d3f22', line: 0.64, top: 0.018, side: 0.014, sweep: 0.5, long: 0.27 },
    brow: '#7a3a22',
    browK: 0.8,
    eyes: '#5f7f56',
    jaw: 0.3,
    nose: 0.85,
    glasses: { color: '#1b1b1f' },
    lips: '#b8323a',
    lash: true,
    shirt: '#3b2f4d',
    collar: '#eee6da',
    bike: '#c23b57',
  },
  {
    id: 'inv-ratchet',
    name: 'Rex Ratchet',
    firm: 'PIKE & PIKE & PIKE',
    role: 'Investor',
    skin: '#c98a5f',
    hair: null,
    brow: '#2a1d16',
    browK: 1.5,
    nose: 1.15,
    beard: { kind: 'goatee', color: '#3a2a20' },
    glasses: { color: '#6e4a22', round: true },
    shirt: '#2f3338',
    collar: '#d9dee6',
    bike: '#2b2d31',
  },
  {
    id: 'inv-uma',
    name: 'Uma Upround',
    firm: 'FOMO & DAUGHTERS',
    role: 'Investor',
    skin: '#8f5a38',
    hair: { color: '#120d0c', line: 0.66, top: 0.02, side: 0.012, bun: true },
    brow: '#140f0d',
    jaw: 0.27,
    nose: 0.9,
    lips: '#a8413f',
    lash: true,
    shirt: '#1f5a50',
    collar: '#e9e3d6',
    bike: '#2aa58c',
  },
  {
    id: 'inv-chip',
    name: 'Chip Pro-Rata',
    firm: 'FOLLOWING THE OTHERS',
    role: 'Investor',
    skin: '#f2bd9b',
    hair: { color: '#6b4527', line: 0.52, top: 0.026, side: 0.014, fringe: 0.024, sweep: -0.8 },
    brow: '#5d3d24',
    eyes: '#4f7690',
    beard: { kind: 'stubble', color: '#80563a' },
    shirt: SAND,
    collar: '#7fa3d1',
    bike: '#5a7fb8',
  },
  {
    id: 'inv-wei',
    name: 'Wendell Warrant',
    firm: 'QUICK QUESTION PARTNERS',
    role: 'Investor',
    skin: '#e4ad84',
    hair: { color: '#7f8086', line: 0.58, top: 0.018, side: 0.012, quiff: 0.012, sweep: -0.4 },
    brow: '#6a6b70',
    beard: { kind: 'full', color: '#8b8c90' },
    shirt: '#4a2f2c',
    collar: '#e4dccb',
    bike: '#8d4b2a',
  },
];
/** Two different people, drawn at random: partners, or on level 4 investors. */
export function draw(rnd: () => number = Math.random, not: Partner[] = [], from = PARTNERS): [Partner, Partner] {
  const pool = from.filter((p) => !not.includes(p)),
    a = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
  return [a, pool[Math.floor(rnd() * pool.length)]];
}

// ---------- sculpting ----------
const RX = 0.134,
  RY = 0.149,
  RZ = 0.127,
  MOUTH = -0.52,
  clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)),
  mix = (a: number, b: number, t: number) => a + (b - a) * t,
  ss = (a: number, b: number, x: number) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
const along = (pts: [number, number][], x: number) => {
  for (let i = 1; i < pts.length; i++)
    if (x < pts[i][0]) {
      const [a, u] = pts[i - 1],
        [b, v] = pts[i];
      return u + (v - u) * ss(a, b, x);
    }
  return pts.at(-1)![1];
};
/** The skull, `th` metres out from the skin. Angles: `az` 0 is the face, positive to the rider's right; `el` up from the horizontal. */
function skull(az: number, el: number, th: number, jaw: number): P3 {
  const c = Math.cos(el),
    x = c * Math.cos(az),
    y = Math.sin(el),
    z = c * Math.sin(az),
    t = Math.max(0, -y),
    n = 1 - jaw * t ** 1.6;
  return [x * (RX * (1 - 0.1 * t * (x > 0 ? 1 : 2.2)) + th), y * (RY + th), z * (RZ * n + th)];
}

/** A smooth sheet through P(u, v), normals taken from the surface itself so there are no seams. */
function sheet(
  m: Mesher,
  P: (u: number, v: number) => P3,
  u: [number, number, number],
  v: [number, number, number],
  col: (u: number, v: number) => C3,
  o: { flip?: boolean; keep?: (u: number, v: number) => boolean } = {},
) {
  const [u0, u1, nu] = u,
    [v0, v1, nv] = v,
    base = m.verts,
    s = o.flip ? -1 : 1,
    W = nu + 3,
    g = new Float32Array(W * (nv + 1) * 3),
    U = (i: number) => mix(u0, u1, i / nu),
    V = (j: number) => mix(v0, v1, j / nv);
  for (let j = 0; j <= nv; j++) for (let i = -1; i <= nu + 1; i++) g.set(P(U(i), V(j)), (j * W + i + 1) * 3); // one column to spare on either side, so a closed sheet has no seam
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const k = (j * W + i + 1) * 3,
        A = k + 3,
        B = k - 3,
        C = j < nv ? k + W * 3 : k,
        D = j ? k - W * 3 : k,
        ax = g[A] - g[B],
        ay = g[A + 1] - g[B + 1],
        az = g[A + 2] - g[B + 2],
        bx = g[C] - g[D],
        by = g[C + 1] - g[D + 1],
        bz = g[C + 2] - g[D + 2],
        p: P3 = [g[k], g[k + 1], g[k + 2]];
      let x = ay * bz - az * by,
        y = az * bx - ax * bz,
        z = ax * by - ay * bx;
      const l = Math.hypot(x, y, z);
      if (l < 1e-9) {
        const q = Math.hypot(...p) || 1;
        x = (-p[0] / q) * s;
        y = (-p[1] / q) * s;
        z = (-p[2] / q) * s;
      } else {
        x /= l;
        y /= l;
        z /= l;
      }
      m.v(p, [-x * s, -y * s, -z * s], col(U(i), V(j)));
    }
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      if (
        o.keep &&
        ![
          [i, j],
          [i + 1, j],
          [i, j + 1],
          [i + 1, j + 1],
        ].some(([p, q]) => o.keep!(mix(u0, u1, p / nu), mix(v0, v1, q / nv)))
      )
        continue;
      const a = base + j * (nu + 1) + i,
        b = a + 1,
        c = a + nu + 1,
        d = c + 1;
      if (o.flip) m.idx.push(a, b, d, a, d, c);
      else m.idx.push(a, d, b, a, c, d);
    }
}
const ball = (m: Mesher, c: P3, r: P3, col: C3, n = 14) => {
  const g = new THREE.SphereGeometry(1, n, Math.ceil(n * 0.7));
  g.scale(...r);
  g.translate(...c);
  m.geometry(g, () => col as P3);
};

export function sculpt(w: Partner, mood: Mood): THREE.BufferGeometry {
  const m = new Mesher();
  m.tintNow = 1;
  const angry = mood === 'angry',
    meh = mood === 'meh',
    jaw = w.jaw ?? 0.17,
    flush = angry ? 0.13 : 0,
    skin = mixC(w.skin, '#d2452c', flush),
    S = (az: number, el: number, th = 0) => skull(az, el, th, jaw),
    full: [number, number, number] = [-Math.PI, Math.PI, 44];
  // Skin: warmer on the cheeks and nose, as in any good cartoon.
  m.use(L.NONE, 0.52);
  sheet(
    m,
    (a, e) => S(a, e),
    full,
    [-1.57, 1.57, 28],
    (a, e) => mixC(skin, '#cf5a43', 0.24 * Math.exp(-(((Math.abs(a) - 0.62) / 0.26) ** 2) - ((e + 0.24) / 0.2) ** 2)),
  );
  m.tube([-0.014, -0.1, 0], [-0.03, -0.27, 0], 0.05, 0.058, skin, 16, false);
  for (const s of [-1, 1]) {
    ball(m, [-0.004, -0.006, s * (RZ + 0.004)], [0.026, 0.036, 0.015], skin);
    ball(m, [0.002, -0.004, s * (RZ + 0.013)], [0.014, 0.022, 0.008], mixC(skin, '#8a3a28', 0.35), 10);
  }
  {
    const n = w.nose ?? 1,
      c = mixC(skin, '#cf5a43', 0.2);
    ball(m, [RX + 0.007, -0.026, 0], [0.021 * n, 0.018 * n, 0.02 * n], c);
    ball(m, [RX - 0.004, -0.004, 0], [0.012 * n, 0.03, 0.011 * n], mixC(skin, c, 0.4), 12);
  }

  // Eyes, with lids that do most of the acting.
  const iris = rgb(w.eyes ?? '#3d2616');
  for (const s of [-1, 1]) {
    const p = S(s * 0.37, 0.05, -0.01),
      R = 0.0285;
    m.use(L.NONE, 0.12);
    sheet(
      m,
      (a, b) => [
        p[0] + Math.cos(b) * R * 0.92,
        p[1] + Math.sin(b) * Math.sin(a) * R,
        p[2] + Math.sin(b) * Math.cos(a) * R,
      ],
      [0, Math.PI * 2, 22],
      [0, 1.6, 20],
      (_, b) =>
        b < 0.27 ? [0.004, 0.004, 0.005] : b < 0.55 ? mixC(iris, '#000000', b > 0.47 ? 0.45 : 0) : [0.86, 0.85, 0.82],
      { flip: true },
    );
    ball(m, [p[0] + R * 0.9, p[1] + R * 0.24, p[2] + R * 0.16], [0.0024, 0.0042, 0.0042], [1, 1, 1], 8);
    m.use(L.NONE, 0.5);
    const lid = (from: number, to: (u: number) => number, k: number, c: C3) =>
      sheet(
        m,
        (u, v) => {
          const f = mix(from, to(u), v),
            q = R * k;
          return [
            p[0] + Math.cos(u) * Math.cos(f) * q * 0.94,
            p[1] + Math.cos(u) * Math.sin(f) * q,
            p[2] + Math.sin(u) * q,
          ];
        },
        [-1.35, 1.35, 14],
        [0, 1, 6],
        () => c,
        { flip: from > 0 },
      );
    const lidC = mixC(skin, '#7a3524', 0.16),
      top = (u: number) => (angry ? 0.4 + 0.34 * s * u : meh ? 0.3 : 0.72 - 0.05 * u * u),
      low = (u: number) => (angry ? -0.62 : -0.62) - 0.08 * u * u;
    lid(1.8, top, 1.08, lidC);
    lid(-1.8, low, 1.06, lidC);
    sheet(
      m,
      (u, v) => {
        const f = top(u) + 0.015 - v * (w.lash ? 0.17 : 0.09),
          q = R * (1.1 + (w.lash ? 0.05 * v * Math.max(0, s * u) : 0));
        return [
          p[0] + Math.cos(u) * Math.cos(f) * q * 0.94,
          p[1] + Math.cos(u) * Math.sin(f) * q,
          p[2] + Math.sin(u) * q,
        ];
      },
      [-1.2, 1.2, 14],
      [0, 1, 2],
      () => [0.012, 0.009, 0.009],
      { flip: true },
    );
    // Brows.
    const k = (w.browK ?? 1) * 0.052;
    m.use(L.NONE, 0.8);
    sheet(
      m,
      (u, v) => {
        const az = s * mix(0.11, 0.7, u),
          el =
            (angry
              ? 0.3 + 0.2 * u - 0.1 * u * u
              : meh
                ? 0.43 - 0.1 * u
                : 0.42 + 0.11 * Math.sin(0.35 + u * 2.3) - 0.07 * u) +
            v * k * (1 - 0.55 * u);
        return S(az, el, 0.0105 - 0.01 * v * v);
      },
      [0, 1, 12],
      [-1, 1, 6],
      () => rgb(w.brow),
      { flip: s < 0 },
    );
  }
  if (angry)
    for (const s of [-1, 1])
      sheet(
        m,
        (u, v) => S(s * (0.045 + 0.012 * v), 0.26 + 0.14 * u, 0.0022 * (1 - v * v)),
        [0, 1, 4],
        [-1, 1, 4],
        () => mixC(skin, '#6e2415', 0.5),
        { flip: s < 0 },
      );

  // Beard first, so the mouth can sit on top of it.
  const B = w.beard,
    thick = !B ? 0 : B.kind === 'stubble' ? 0.0014 : B.kind === 'goatee' ? 0.0045 : 0.011;
  if (B) {
    const c = B.kind === 'stubble' ? mixC(skin, B.color, 0.42) : rgb(B.color),
      upper: [number, number][] = [
        [0, -0.235],
        [0.3, -0.25],
        [0.55, -0.4],
        [0.85, -0.42],
        [1.15, -0.16],
        [1.35, 0.06],
        [1.6, 0.1],
      ];
    const th = (az: number, el: number) => {
      const a = Math.abs(az),
        top = along(upper, a);
      let k = ss(top + 0.05, top - 0.07, el) * ss(-1.42, -1.15, el) * ss(1.52, 1.4, a);
      if (B.kind === 'goatee') k *= ss(0.5, 0.36, a) * ss(-1.25, -1.02, el);
      const q = Math.hypot(az / 0.335, (el - MOUTH) / 0.125);
      k *= ss(0.75, 1.05, q);
      return mix(
        -0.006,
        thick * (1 + (B.kind === 'full' ? 0.16 : 0) * Math.sin(az * 31 + el * 17) * Math.sin(el * 37)),
        k,
      );
    };
    m.use(L.NONE, 0.9);
    sheet(
      m,
      (a, e) => S(a, e, th(a, e)),
      [-1.6, 1.6, 60],
      [-1.45, 0.16, 34],
      () => c,
      { keep: (a, e) => th(a, e) > -0.003 },
    );
  }
  // Mouth: an open grin, or gritted teeth.
  {
    const W = angry ? 0.38 : meh ? 0.26 : 0.45,
      k = angry ? -0.12 : meh ? -0.07 : 0.17,
      open = angry ? 0.09 : meh ? 0.018 : 0.155,
      c0 = MOUTH - (angry ? 0 : 0.02),
      curve = (u: number) => c0 + k * u * u,
      up = (u: number) => curve(u) + (angry ? open * 0.9 * (1 - u ** 4) : 0.012),
      lo = (u: number) => curve(u) - open * (1 - u * u) ** (angry ? 0.35 : 0.8),
      lift = 0.0028 + (B?.kind === 'stubble' ? 0.001 : 0),
      at = (u: number, v: number, th: number, grow = 0) => S(u * (W + grow), mix(lo(u) - grow, up(u) + grow, v), th);
    const lip = w.lips ? rgb(w.lips) : mixC(skin, '#a03a34', 0.5);
    m.use(L.NONE, 0.38);
    sheet(
      m,
      (u, v) => at(u, v, lift - 0.004 * Math.max(u ** 8, (2 * v - 1) ** 8), w.lips ? 0.034 : 0.02),
      [-1, 1, 24],
      [0, 1, 8],
      () => lip,
    );
    sheet(
      m,
      (u, v) => at(u, v, lift + 0.0012),
      [-1, 1, 24],
      [0, 1, 4],
      () => [0.1, 0.012, 0.014],
    );
    const teeth = (a: number, b: number, w1: number) =>
      sheet(
        m,
        (u, v) => at(u * w1, mix(a, b, v), lift + 0.0022),
        [-1, 1, 24],
        [0, 1, 3],
        () => [0.84, 0.82, 0.77],
      );
    if (angry) {
      teeth(0.54, 0.95, 0.93);
      teeth(0.06, 0.47, 0.93);
      for (let i = -3; i <= 3; i++)
        sheet(
          m,
          (u, v) => at(i * 0.235 + (u - 0.5) * 0.022, mix(0.06, 0.95, v), lift + 0.0028),
          [0, 1, 1],
          [0, 1, 3],
          () => [0.3, 0.22, 0.2],
        );
    } else if (!meh) teeth(0.52, 0.98, 0.9);
  }

  // Hair is one thick shell that dives under the skin at the hairline.
  const H = w.hair;
  if (H) {
    const c = rgb(H.color),
      hi = mixC(c, '#fff0dc', Math.max(c[0], c[1]) < 0.03 ? 0.012 : 0.09),
      lf = H.line ?? 0.6,
      edge: [number, number][] = [
        [0, lf],
        [0.5, lf + 0.06],
        [0.88, lf - 0.1],
        [1.12, 0.22],
        [1.3, -0.06],
        [1.44, -0.04],
        [1.62, 0.26],
        [1.82, -0.05],
        [2.15, -0.55],
        [3.2, -0.72],
      ],
      back = H.long ? 0.35 : 0,
      wave = H.wave ?? 0,
      sweep = H.sweep ?? 0;
    const th = (az: number, el: number) => {
      const a = Math.abs(az),
        part = sweep
          ? Math.exp(-(((az - Math.sign(sweep) * -0.62) / 0.1) ** 2)) * ss(0.45, 0.8, el) * ss(1.5, 1.2, el) * 0.45
          : 0;
      const line = along(edge, a) - back * ss(1.6, 2.2, a),
        k = ss(line - 0.05, line + 0.13, el);
      let t = mix(H.side ?? 0.01, H.top ?? 0.02, ss(0.15, 1.0, el));
      t += (H.quiff ?? 0) * Math.exp(-(((az - sweep * 0.35) / 0.75) ** 2) - ((el - lf - 0.3) / 0.3) ** 2);
      t += (H.fringe ?? 0) * Math.exp(-(((az - sweep * 0.3) / 0.6) ** 2) - ((el - lf - 0.05) / 0.22) ** 2);
      const flow = az * 17 + el * (sweep * 9 + 3) + Math.sin(el * 6 + az * 2) * 0.9;
      t *=
        1 +
        (0.13 + 0.1 * wave) * Math.sin(flow) +
        0.07 * Math.sin(flow * 2.3 + 1) +
        wave * 0.24 * Math.sin(az * 6 + Math.sin(el * 9) * 1.6) * Math.sin(el * 8 + az * 3);
      return mix(-0.012, t * (1 - part) + 0.003, k);
    };
    m.use(L.NONE, 0.62);
    sheet(
      m,
      (a, e) => S(a, e, th(a, e)),
      [-Math.PI, Math.PI, 96],
      [-1.2, 1.57, 48],
      (a, e) => mixC(c, hi, 0.5 + 0.5 * Math.sin(a * 17 + e * (sweep * 9 + 3) + Math.sin(e * 6 + a * 2) * 0.9)),
      { keep: (a, e) => th(a, e) > -0.008 },
    );
    if (H.long) {
      // two layers with closed front edges, falling past the ears onto the shoulders
      const len = H.long,
        a0 = 0.98,
        P =
          (k: number) =>
          (a: number, v: number): P3 => {
            const f = Math.min(a, 2 * Math.PI - a),
              front = ss(1.9, a0, f),
              out = mix(-0.016, 0.004 + 0.024 * k, ss(0, 0.3, v)) + 0.0022 * Math.sin(a * 26) * k * v,
              y = mix(0.105, -len + 0.05 * front + 0.005 * Math.sin(a * 26), v),
              pull = 1 - 0.13 * Math.sin(v * 2.6) * (1 - 0.4 * front),
              az = a + (a < Math.PI ? 1 : -1) * 0.3 * front * ss(0, 0.35, v);
            return [Math.cos(az) * (RX + out) * pull + 0.028 * front * v * v, y, Math.sin(az) * (RZ + out) * pull];
          };
      const col = (a: number, v: number) => mixC(c, hi, (0.5 + 0.5 * Math.sin(a * 26)) * (1 - 0.5 * v)),
        a1 = 2 * Math.PI - a0;
      sheet(m, P(1), [a0, a1, 80], [0, 1, 18], col, { flip: true });
      sheet(m, P(0), [a0, a1, 40], [0, 1, 12], () => mixC(c, '#000000', 0.3));
      for (const e of [a0, a1])
        for (const flip of [false, true])
          sheet(
            m,
            (k, v) => P(k)(e, v),
            [0, 1, 3],
            [0, 1, 18],
            () => c,
            { flip },
          );
    }
    if (H.bun) {
      ball(m, [-RX - 0.02, 0.052, 0], [0.036, 0.04, 0.04], c, 18);
      sheet(
        m,
        (a, v) => {
          const r = 0.024 * (1 - 0.6 * v ** 3) * (1 + 0.08 * Math.sin(a * 7));
          return [-RX - 0.036 - 0.03 * Math.sin(v * 2) + Math.cos(a) * r, 0.045 - v * 0.23, Math.sin(a) * r * 1.2];
        },
        [0, Math.PI * 2, 18],
        [0, 1, 12],
        () => c,
        { flip: true },
      );
    }
  }
  if (w.glasses) {
    const g = w.glasses,
      c = rgb(g.color),
      eye = S(0.37, 0.05, 0),
      cx = eye[0] + 0.028,
      cy = eye[1] - 0.001,
      cz = 0.0465,
      hw = g.round ? 0.0355 : 0.0385,
      hh = g.round ? 0.0335 : 0.0275,
      pw = g.round ? 2.3 : 3.4,
      r = 0.0034;
    m.use(L.NONE, 0.18);
    for (const s of [-1, 1]) {
      const q = (i: number): P3 => {
        const a = (i / 28) * Math.PI * 2,
          x = Math.cos(a),
          y = Math.sin(a),
          n = (Math.abs(x) ** pw + Math.abs(y) ** pw) ** (-1 / pw);
        return [cx - Math.abs(cz + x * n * hw) * 0.12, cy + y * n * hh, s * (cz + x * n * hw)];
      };
      for (let i = 0; i < 28; i++) m.tube(q(i), q(i + 1), r, r, c, 6, false);
      const o = q(1);
      m.tube(o, [0.012, cy + 0.008, s * (RZ + 0.01)], 0.0032, 0.0032, c, 6);
      m.tube([0.012, cy + 0.008, s * (RZ + 0.01)], [-0.022, cy - 0.012, s * (RZ + 0.006)], 0.0032, 0.0028, c, 6);
    }
    m.tube([cx - 0.002, cy + 0.006, -0.0125], [cx + 0.001, cy + 0.009, 0], r, r, c, 6);
    m.tube([cx + 0.001, cy + 0.009, 0], [cx - 0.002, cy + 0.006, 0.0125], r, r, c, 6);
  }
  return m.build();
}

const heads = new Map<string, THREE.BufferGeometry>(),
  prints = new Map<string, THREE.Texture>();
/** Sculpted once, then kept: meeting the same partner again costs nothing. */
export function head(w: Partner, mood: Mood) {
  const k = w.id + mood;
  let g = heads.get(k);
  if (!g) heads.set(k, (g = sculpt(w, mood)));
  return g;
}
export function shirtOf(w: Partner) {
  let t = prints.get(w.id);
  if (!t) prints.set(w.id, (t = backPrint(w)));
  return t;
}
export const first = (w: Partner) => w.name.split(' ')[0];

/** What is written on the back of the shirt, so you know who you are about to run into. */
function backPrint(w: Partner) {
  const [c, g] = canvas(512, 512),
    light = new THREE.Color(w.shirt).getHSL({ h: 0, s: 0, l: 0 }).l > 0.55;
  g.textAlign = 'center';
  g.fillStyle = light ? '#1d2026' : '#f4efe4';
  const n = w.name.split(' ')[0].toUpperCase();
  let px = 190;
  do g.font = `900 ${(px -= 6)}px Overpass, system-ui, sans-serif`;
  while (g.measureText(n).width > 490);
  g.fillText(n, 256, 210);
  g.font = '900 62px Overpass, system-ui, sans-serif';
  g.fillStyle = '#ff6a1a';
  const f = w.firm ?? 'YC PARTNER';
  let q = 62;
  while (g.measureText(f).width > 490) g.font = `900 ${--q}px Overpass, system-ui, sans-serif`;
  g.fillText(f, 256, 292);
  const t = tex(c, false);
  t.anisotropy = 8;
  return t;
}

// ---------- the portrait in the email ----------
let stand: {
  scene: THREE.Scene;
  cam: THREE.PerspectiveCamera;
  mat: THREE.ShaderMaterial;
  rt: THREE.WebGLRenderTarget;
} | null = null;
const shots = new Map<string, HTMLCanvasElement>();
export const pictured = (w: Partner, mood: Mood) => shots.has(w.id + mood);
const SIZE = 320;
/** Head and shoulders against a plain wall, drawn once per partner and mood with the game's own renderer. */
export function portrait(r: THREE.WebGLRenderer, w: Partner, mood: Mood, face = head(w, mood)): HTMLCanvasElement {
  const key = w.id + mood,
    had = shots.get(key);
  if (had) return had;
  if (!stand) {
    const mat = new THREE.ShaderMaterial({
      vertexShader:
        'attribute vec3 color; attribute vec4 aM; varying vec3 c, n, w; varying float g; void main() { c = color; g = aM.y; n = mat3(modelMatrix) * normal; vec4 p = modelMatrix * vec4(position, 1.0); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: `varying vec3 c, n, w; varying float g; void main() { vec3 N = normalize(n), V = normalize(cameraPosition - w), K = normalize(vec3(0.75, 0.75, -0.62)), H = normalize(K + V); float k = max(0.0, dot(N, K) * 0.82 + 0.18), rim = pow(1.0 - max(0.0, dot(N, V)), 3.0);
    vec3 q = c * (vec3(1.42, 1.30, 1.15) * k + mix(vec3(0.30, 0.25, 0.24), vec3(0.42, 0.48, 0.58), N.y * 0.5 + 0.5) + vec3(0.20, 0.24, 0.32) * max(0.0, dot(N, normalize(vec3(0.3, 0.1, 1.0))))) + c * rim * 0.5 + vec3(1.0) * (1.0 - g) * 0.30 * pow(max(0.0, dot(N, H)), mix(90.0, 12.0, g)); q = q / (1.0 + max(0.0, max(q.r, max(q.g, q.b)) - 0.7) * 0.6); gl_FragColor = vec4(mix(q * 12.92, 1.055 * pow(max(q, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, q)), 1.0); }`,
    });
    stand = {
      scene: new THREE.Scene(),
      cam: new THREE.PerspectiveCamera(22.5, 1, 0.1, 5),
      mat,
      rt: new THREE.WebGLRenderTarget(SIZE * 2, SIZE * 2, { samples: 4 }),
    };
  }
  const { scene, cam, mat, rt } = stand,
    b = new Mesher(),
    shirt = (x: number, y: number, z: number): C3 => {
      void x;
      return !w.check
        ? rgb(w.shirt)
        : w.id === 'harshita'
          ? Math.hypot(
              ((((z * 26 + (Math.floor(y * 26) % 2) * 0.5) % 1) + 1) % 1) - 0.5,
              ((((y * 26) % 1) + 1) % 1) - 0.5,
            ) < 0.2
            ? rgb(w.check)
            : rgb(w.shirt)
          : mixC(w.check, w.shirt, 0.5 * (Math.floor(z * 58 + 99) % 2) + 0.5 * (Math.floor(y * 58 + 99) % 2));
    };
  b.use(L.NONE, 0.95);
  {
    const g = new THREE.SphereGeometry(1, 180, 120);
    g.scale(0.115, 0.165, 0.245);
    g.translate(-0.035, -0.345, 0);
    b.geometry(g, shirt);
  }
  if (w.collar)
    for (const s of [-1, 1]) {
      b.tube([0.052, -0.226, s * 0.012], [-0.05, -0.166, s * 0.07], 0.017, 0.019, w.collar, 10);
    }
  else
    b.geometry(
      new THREE.TorusGeometry(0.07, 0.008, 8, 32)
        .rotateX(Math.PI / 2)
        .rotateZ(-0.3)
        .translate(-0.022, -0.202, 0),
      () => mixC(w.shirt, '#ffffff', 0.025) as P3,
    );
  scene.clear();
  for (const g of [face, b.build()]) {
    const q = new THREE.Mesh(g, mat);
    q.frustumCulled = false;
    scene.add(q);
  }
  const turn = mood === 'angry' ? 0.1 : -0.3;
  cam.position.set(Math.cos(turn) * 1.22, 0.0, Math.sin(turn) * 1.22);
  cam.up.set(0, 1, 0);
  cam.lookAt(0, -0.024, 0);
  cam.updateMatrixWorld();
  const old = r.getRenderTarget(),
    clear = r.getClearColor(new THREE.Color()),
    alpha = r.getClearAlpha(),
    auto = r.autoClear,
    bg = new THREE.Color().setStyle(
      mood === 'angry' ? '#e9a08c' : mood === 'meh' ? '#c9c6bd' : '#a9c6d8',
      THREE.LinearSRGBColorSpace,
    );
  r.autoClear = true;
  r.setRenderTarget(rt);
  r.setClearColor(bg, 1);
  r.clear();
  r.render(scene, cam);
  const px = new Uint8Array(SIZE * SIZE * 16);
  r.readRenderTargetPixels(rt, 0, 0, SIZE * 2, SIZE * 2, px);
  r.setRenderTarget(old);
  r.setClearColor(clear, alpha);
  r.autoClear = auto;
  const [big, G] = canvas(SIZE * 2, SIZE * 2),
    im = G.createImageData(SIZE * 2, SIZE * 2),
    row = SIZE * 8;
  for (let y = 0; y < SIZE * 2; y++) im.data.set(px.subarray(y * row, y * row + row), (SIZE * 2 - 1 - y) * row);
  G.putImageData(im, 0, 0);
  const [out, o] = canvas(SIZE, SIZE);
  o.imageSmoothingQuality = 'high';
  o.drawImage(big, 0, 0, SIZE, SIZE);
  shots.set(key, out);
  (scene.children[1] as THREE.Mesh).geometry.dispose();
  return out;
}
