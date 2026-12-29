// Houses along the street: real footprints and heights, with cut window openings, trim, bays, cornices, garages and steps.
import * as THREE from 'three';
import { L, Mesher, mixC, rng, scaleC } from './geo.ts';
import { glassMat, mat } from './material.ts';
import { cast } from './light.ts';

type V3 = readonly [number, number, number];
type P2 = readonly [number, number];
const PAINT = [
  '#d9cdb6',
  '#cfc6b8',
  '#a9b4b6',
  '#e3ddd0',
  '#b9b0a4',
  '#d4b88f',
  '#a7ae98',
  '#c79c82',
  '#8d9ca6',
  '#e6e1d6',
  '#bfa796',
  '#c9b9a0',
  '#9aa2a6',
  '#d8c0a8',
  '#7f8b86',
  '#b2836b',
];
const TRIM = ['#eee9df', '#f2efe8', '#e2dccf', '#d9d6cf', '#3c4144', '#f0ebe0'];
/** What goes with bare brick: painted steel, stone and old bronze. */
const STONE = ['#c9bfac', '#b5aa98', '#d4ccbd', '#a39a8b'],
  STEEL = ['#23282a', '#2c3a38', '#3a3431', '#1d2226', '#4a4f50'],
  AWNING = ['#2f4a3e', '#6b2a24', '#27374a', '#8a7a5c', '#3a3a3c'];
type Kind = 'sash' | 'pair' | 'picture' | 'garage' | 'wood' | 'door' | 'steel' | 'shop' | 'plain';
const GLAZED = new Set<Kind | null>(['sash', 'pair', 'picture', 'steel', 'shop', 'plain']);
/** Size of each opening in metres, and how high its foot sits above the floor. */
const OPEN: Record<Kind, [number, number, number]> = {
  sash: [0.95, 1.62, 0.82],
  pair: [1.75, 1.62, 0.82],
  picture: [2.3, 1.5, 0.88],
  garage: [2.55, 2.2, 0],
  wood: [2.55, 2.2, 0],
  door: [1.08, 2.25, 0.02],
  steel: [2.5, 1.95, 0.92],
  shop: [2.7, 2.35, 0.42],
  plain: [1.05, 1.7, 0.85],
};
let units: Record<Kind, THREE.BufferGeometry> | null = null;
let paneGeo: THREE.BufferGeometry | null = null;
let trimMat: THREE.ShaderMaterial, wallMat: THREE.ShaderMaterial, paneMat: THREE.ShaderMaterial;

function build(): Record<Kind, THREE.BufferGeometry> {
  const w = '#ffffff',
    casing = (m: Mesher, W: number, H: number, sill = true) => {
      const t = 0.115,
        o = 0.045;
      m.use(L.smooth, 0.55);
      m.box(-W / 2 - t / 2, 0, o / 2, t, H + 0.02, o, w);
      m.box(W / 2 + t / 2, 0, o / 2, t, H + 0.02, o, w);
      m.box(0, H / 2 + 0.085, o * 0.7, W + 0.34, 0.17, o * 1.7, w);
      m.box(0, H / 2 + 0.18, 0.06, W + 0.4, 0.035, 0.15, w);
      if (sill) {
        m.box(0, -H / 2 - 0.035, 0.065, W + 0.34, 0.07, 0.17, w);
        m.box(0, -H / 2 - 0.12, 0.025, W + 0.2, 0.1, 0.05, w);
      }
    };
  // Sashes sit back in the opening; the glass plane is behind them.
  const sash = (m: Mesher, x: number, W: number, H: number, rail: boolean) => {
    const b = 0.05,
      z = -0.085;
    m.use(L.NONE, 0.45);
    m.box(x - W / 2 + b / 2, 0, z, b, H, 0.05, w);
    m.box(x + W / 2 - b / 2, 0, z, b, H, 0.05, w);
    m.box(x, H / 2 - b / 2, z, W, b, 0.05, w);
    m.box(x, -H / 2 + 0.04, z, W, 0.08, 0.05, w);
    if (rail) m.box(x, 0, z + 0.015, W, 0.045, 0.06, w);
  };
  const mk = (fn: (m: Mesher) => void) => {
    const m = new Mesher();
    m.tintNow = 1;
    fn(m);
    return m.build();
  };
  const leaf = (m: Mesher, rows: number, cols: number, c: string, tint: number) => {
    const [W, H] = OPEN.garage;
    m.tintNow = tint;
    m.use(L.smooth, 0.6);
    m.box(0, 0, -0.13, W, H, 0.04, c);
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        const pw = W / cols,
          ph = H / rows;
        m.box(
          -W / 2 + (j + 0.5) * pw,
          -H / 2 + (i + 0.5) * ph,
          -0.105,
          pw - 0.13,
          ph - 0.12,
          0.035,
          scaleC(c, 0.96),
          [0.93, 0.9],
        );
      }
    m.tintNow = 1;
  };
  return {
    sash: mk((m) => {
      const [W, H] = OPEN.sash;
      casing(m, W, H);
      sash(m, 0, W, H, true);
    }),
    pair: mk((m) => {
      const [W, H] = OPEN.pair;
      casing(m, W, H);
      for (const s of [-1, 1]) sash(m, (s * W) / 4, W / 2, H, true);
      m.use(L.smooth, 0.55);
      m.box(0, 0, -0.03, 0.11, H, 0.1, w);
    }),
    picture: mk((m) => {
      const [W, H] = OPEN.picture;
      casing(m, W, H);
      sash(m, 0, W * 0.5, H, false);
      for (const s of [-1, 1]) sash(m, s * W * 0.375, W * 0.25, H, true);
    }),
    garage: mk((m) => {
      casing(m, 2.55, 2.2, false);
      leaf(m, 4, 4, '#ffffff', 0.85);
    }),
    wood: mk((m) => {
      casing(m, 2.55, 2.2, false);
      leaf(m, 3, 5, '#6b4229', 0);
    }),
    // Factory glazing: thin steel bars, one vent that tips open, a stone sill. No trim at all.
    steel: mk((m) => {
      const [W, H] = OPEN.steel,
        z = -0.09;
      m.use(L.NONE, 0.5, 0.2);
      for (let i = 0; i <= 4; i++) m.box(-W / 2 + (W * i) / 4, 0, z, i % 4 ? 0.028 : 0.05, H, 0.045, w);
      for (let j = 0; j <= 3; j++) m.box(0, -H / 2 + (H * j) / 3, z, W, j % 3 ? 0.028 : 0.05, 0.045, w);
      for (const s of [-1, 1]) m.box((s * W) / 4, H / 6, z + 0.03, 0.05, H / 3, 0.05, w);
      m.box(0, H / 6 - H / 6, z + 0.03, W / 2, 0.045, 0.05, w);
      m.box(0, H / 2 - H / 6, z + 0.03, W / 2, 0.045, 0.05, w);
      m.tintNow = 0;
      m.use(L.concrete);
      m.box(0, -H / 2 - 0.06, 0.03, W + 0.16, 0.12, 0.18, '#c4bcae');
      m.box(0, H / 2 + 0.12, 0.006, W + 0.3, 0.24, 0.05, '#bdb4a5');
      m.tintNow = 1;
    }),
    plain: mk((m) => {
      const [W, H] = OPEN.plain;
      sash(m, 0, W, H, true);
      m.tintNow = 0;
      m.use(L.concrete);
      m.box(0, -H / 2 - 0.05, 0.03, W + 0.14, 0.1, 0.17, '#c4bcae');
      m.box(0, H / 2 + 0.11, 0.004, W + 0.24, 0.22, 0.04, '#bdb4a5');
      m.tintNow = 1;
    }),
    shop: mk((m) => {
      const [W, H] = OPEN.shop,
        z = -0.08;
      m.use(L.NONE, 0.4, 0.3);
      for (const x of [-W / 2 + 0.03, -W / 6, W / 6, W / 2 - 0.03]) m.box(x, 0, z, 0.055, H, 0.07, w);
      for (const y of [-H / 2 + 0.03, H / 2 - 0.5, H / 2 - 0.03]) m.box(0, y, z, W, 0.055, 0.07, w);
      m.use(L.smooth, 0.6);
      m.box(0, -H / 2 - 0.2, 0.02, W + 0.1, 0.4, 0.06, w);
    }),
    door: mk((m) => {
      const [W, H] = OPEN.door;
      casing(m, W, H, false);
      m.tintNow = 0;
      m.use(L.NONE, 0.35);
      const c = '#3b2119';
      m.box(0, -0.12, -0.16, W, H - 0.24, 0.05, c);
      for (const s of [-1, 1]) {
        m.box(s * 0.24, -0.62, -0.13, 0.34, 0.72, 0.03, scaleC(c, 1.25), [0.86, 0.9]);
        m.box(s * 0.24, 0.28, -0.13, 0.34, 0.86, 0.03, '#1b242a', [0.94, 0.96]);
      }
      m.use(L.NONE, 0.25, 1);
      m.box(0.42, -0.2, -0.11, 0.05, 0.2, 0.05, '#b08d4a');
      m.use(L.NONE, 0.08);
      m.box(0, H / 2 - 0.11, -0.15, W, 0.2, 0.02, '#2a3a42');
    }),
  };
}
interface Unit {
  m: THREE.Matrix4;
  tint: THREE.Color;
  lit: number;
  seed: number;
}

export class Block {
  readonly m = new Mesher();
  private inst = new Map<Kind, Unit[]>();
  private panes: Unit[] = [];
  private window(
    kind: Kind,
    c: V3,
    ux: number,
    uz: number,
    sx: number,
    sy: number,
    tint: string,
    lit: number,
    seed: number,
  ) {
    const mm = new THREE.Matrix4()
        .makeBasis(new THREE.Vector3(ux * sx, 0, uz * sx), new THREE.Vector3(0, sy, 0), new THREE.Vector3(-uz, 0, ux))
        .setPosition(c[0], c[1], c[2]),
      u: Unit = { m: mm, tint: new THREE.Color(tint), lit, seed };
    (this.inst.get(kind) ?? this.inst.set(kind, []).get(kind)!).push(u);
    if (GLAZED.has(kind)) {
      const [W, H] = OPEN[kind];
      this.panes.push({
        ...u,
        m: mm
          .clone()
          .multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.105))
          .scale(new THREE.Vector3(W, H, 1)),
      });
    }
  }

  /** One flat stretch of wall for one storey, with an opening cut in it if asked. A is on the left, seen from outside. */
  private panel(
    A: P2,
    B: P2,
    ya: number,
    yb: number,
    kind: Kind | null,
    o: { tint: string | V3; trim: string; lit: [number, number]; ao: [number, number]; seed: number; layer: number },
  ) {
    const m = this.m,
      W = Math.hypot(B[0] - A[0], B[1] - A[1]),
      ux = (B[0] - A[0]) / W,
      uz = (B[1] - A[1]) / W,
      nx = -uz,
      nz = ux,
      H = yb - ya,
      q = (u: number, y: number, z = 0): V3 => [A[0] + ux * u + nx * z, y, A[1] + uz * u + nz * z],
      f = (y: number, k: 0 | 1) =>
        (k ? o.ao : o.lit)[0] + (((k ? o.ao : o.lit)[1] - (k ? o.ao : o.lit)[0]) * (y - ya)) / H;
    m.use(o.layer);
    const uv0 = ((A[0] * ux + A[1] * uz) / 2.5) % 1,
      ts = 1 / [2.6, 2.5, 2.4][o.layer],
      quad = (u0: number, u1: number, a: number, b: number) => {
        if (u1 - u0 < 0.01 || b - a < 0.01) return;
        m.quad(
          q(u0, a),
          q(u1, a),
          q(u1, b),
          q(u0, b),
          o.tint,
          [uv0 + u0 * ts, a * ts, uv0 + u1 * ts, a * ts, uv0 + u1 * ts, b * ts, uv0 + u0 * ts, b * ts],
          [f(a, 0), f(a, 0), f(b, 0), f(b, 0)],
          null,
          [f(a, 1), f(a, 1), f(b, 1), f(b, 1)],
        );
      };
    if (!kind) {
      quad(0, W, ya, yb);
      return;
    }
    const [ow, oh, foot] = OPEN[kind],
      sx = Math.min(1.25, (W - 0.34) / ow),
      kx = sx < 0.55 ? 0 : Math.min(sx, 1),
      ky = Math.min(1, (H - 0.36) / (oh + foot * 0.6));
    if (!kx || ky < 0.55) {
      quad(0, W, ya, yb);
      return;
    }
    const w = ow * kx,
      h = oh * ky,
      u0 = (W - w) / 2,
      u1 = u0 + w,
      a = ya + Math.min(foot, H - h - 0.32),
      b = a + h;
    quad(0, u0, ya, yb);
    quad(u1, W, ya, yb);
    quad(u0, u1, ya, a);
    quad(u0, u1, b, yb);
    const D = GLAZED.has(kind) ? -0.13 : -0.2,
      l = f((a + b) / 2, 0),
      s4 = [l, l, l, l],
      ao = [0.8, 0.45, 0.45, 0.8],
      c = scaleC(o.tint, 0.95);
    m.use(L.smooth, 0.6);
    m.quad(q(u0, a, 0), q(u0, a, D), q(u0, b, D), q(u0, b, 0), c, null, s4, null, ao);
    m.quad(q(u1, a, D), q(u1, a, 0), q(u1, b, 0), q(u1, b, D), c, null, s4, null, [0.45, 0.8, 0.8, 0.45]);
    m.quad(q(u0, b, 0), q(u0, b, D), q(u1, b, D), q(u1, b, 0), c, null, s4, null, [0.6, 0.3, 0.3, 0.6]);
    m.quad(q(u0, a, D), q(u0, a, 0), q(u1, a, 0), q(u1, a, D), c, null, s4, null, ao);
    this.window(kind, q((u0 + u1) / 2, (a + b) / 2), ux, uz, kx, ky, o.trim, l, o.seed);
  }
  private slab(A: P2, B: P2, y: number, h: number, out: number, col: string | V3, lit: number, end = 0.08) {
    const m = this.m,
      W = Math.hypot(B[0] - A[0], B[1] - A[1]),
      ux = (B[0] - A[0]) / W,
      uz = (B[1] - A[1]) / W,
      mm = new THREE.Matrix4()
        .makeBasis(new THREE.Vector3(ux, 0, uz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-uz, 0, ux))
        .setPosition((A[0] + B[0]) / 2, y, (A[1] + B[1]) / 2);
    m.use(L.smooth, 0.6);
    const was = m.litNow;
    m.litNow = lit;
    m.aoNow = 0.85;
    m.at(mm);
    m.box(0, h / 2, out / 2 - 0.05, W + end * 2, h, out + 0.1, col);
    m.at(null);
    m.litNow = was;
    m.aoNow = 1;
  }

  /** Things people add to a wall later: a cloth awning, or a cooler hung out of a window. */
  private extra(
    what: 'awning' | 'cooler',
    c: P2,
    ux: number,
    uz: number,
    y: number,
    w: number,
    lit: number,
    col: string,
  ) {
    const m = this.m,
      was = m.litNow;
    m.at(
      new THREE.Matrix4()
        .makeBasis(new THREE.Vector3(ux, 0, uz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-uz, 0, ux))
        .setPosition(c[0], y, c[1]),
    );
    m.litNow = lit;
    m.aoNow = 0.9;
    if (what === 'cooler') {
      m.use(L.NONE, 0.5, 0.2);
      m.box(0, 0.2, 0.14, 0.62, 0.4, 0.46, '#c3c1ba');
      m.aoNow = 0.5;
      for (let i = 0; i < 7; i++) m.box(0, 0.06 + i * 0.045, 0.373, 0.52, 0.016, 0.008, '#55585a');
    } else {
      m.use(L.jersey, 0.9);
      const n = 9,
        d = 0.95,
        h = 0.62;
      for (let i = 0; i < n; i++) {
        const a = -w / 2 + (w * i) / n,
          b = a + w / n,
          k = i % 2 ? '#d9d2c2' : col;
        m.quad([a, -0.02, d], [b, -0.02, d], [b, h, 0.02], [a, h, 0.02], k);
        m.quad([a, h - 0.03, 0.02], [b, h - 0.03, 0.02], [b, -0.05, d], [a, -0.05, d], scaleC(k, 0.6));
        m.quad(
          [a, -0.24 + (i % 2) * 0.02, d + 0.004],
          [b, -0.24 + (i % 2) * 0.02, d + 0.004],
          [b, -0.02, d + 0.004],
          [a, -0.02, d + 0.004],
          k,
        );
      }
      for (const s of [-1, 1]) {
        const x = (s * w) / 2;
        m.quad([x, -0.02, d], [x, h, 0.02], [x, -0.02, 0.02], [x, -0.02, 0.5], col);
        m.quad([x, -0.02, 0.5], [x, -0.02, 0.02], [x, h, 0.02], [x, -0.02, d], col);
      }
    }
    m.at(null);
    m.litNow = was;
    m.aoNow = 1;
  }
  house(pts: P2[], y0: number, top: number, dm: number, wall: Uint8Array, start: number, id: number, mill = false) {
    const r = rng(id * 977 + 5),
      m = this.m,
      n = pts.length,
      tint = PAINT[Math.floor(r() * PAINT.length)],
      tall = top - y0 > 13.5,
      style = mill
        ? r() < 0.62
          ? 2
          : r() < 0.5
            ? 1
            : 0
        : tall
          ? r() < 0.45
            ? 2
            : 0
          : r() < 0.42
            ? 1
            : r() < 0.12
              ? 2
              : 0,
      col: string | V3 = style === 2 ? mixC('#ffffff', tint, 0.35) : tint,
      trim = style === 2 ? STONE[Math.floor(r() * STONE.length)] : TRIM[Math.floor(r() * TRIM.length)],
      frame = style === 2 || mill ? STEEL[Math.floor(r() * STEEL.length)] : trim,
      upper: Kind = mill
        ? r() < 0.7
          ? 'steel'
          : 'plain'
        : style === 2
          ? 'plain'
          : (['sash', 'picture', 'pair', 'sash'] as const)[Math.floor(r() * 4)],
      bays = !mill && r() < 0.62,
      escape = tall && r() < 0.5;
    for (let i = 0; i < n; i++) {
      const Q = pts[i],
        P = pts[(i + 1) % n],
        w = (start + i) * 4,
        lb = wall[w] / 255,
        lt = wall[w + 1] / 255,
        front = wall[w + 2] === 1,
        gy = y0 + wall[w + 3] / 10,
        W = Math.hypot(P[0] - Q[0], P[1] - Q[1]);
      if (W < 0.3) continue;
      const A: P2 = P,
        B: P2 = Q,
        ux = (B[0] - A[0]) / W,
        uz = (B[1] - A[1]) / W,
        nx = -uz,
        nz = ux,
        at = (u: number, z = 0): P2 => [A[0] + ux * u + nx * z, A[1] + uz * u + nz * z];
      const floors = Math.max(1, Math.round((top - 0.7 - gy) / (mill ? 4.1 : 3.1))),
        fh = (top - 0.7 - gy) / floors,
        cols = W < 1.7 ? 1 : Math.max(1, Math.round(W / (mill ? 3.7 : front ? 3.1 : dm > 26 ? 5.4 : 4))),
        cw = W / cols,
        lit = (y: number) => lb + (lt - lb) * Math.max(0, Math.min(1, (y - gy) / Math.max(1, top - gy))),
        ao = (y: number) => 0.52 + 0.48 * Math.min(1, Math.max(0, (y - gy) / 2.6));
      const o = (a: number, b: number, k: number) => ({
        tint: col,
        trim: frame,
        lit: [lit(a), lit(b)] as [number, number],
        ao: [ao(a), b > top - 1 ? 0.72 : ao(b)] as [number, number],
        seed: ((id * 31 + i * 7 + k) * 0.61803) % 1,
        layer: style,
      });
      // Foundation, then storeys, then a plain band that carries the cornice.
      m.use(L.concrete);
      m.quad(
        [A[0], y0 - 2.2, A[1]],
        [B[0], y0 - 2.2, B[1]],
        [B[0], gy, B[1]],
        [A[0], gy, A[1]],
        '#b8b2a6',
        null,
        [lb, lb, lb, lb],
        null,
        [0.5, 0.5, 0.55, 0.55],
      );
      const nb = front && bays && floors > 1 && W > 4.4 ? Math.max(1, Math.floor(W / 5.6)) : 0,
        half = nb ? Math.min(1.62, W / nb / 2 - 0.5) : 0;
      for (let f = 0; f < floors; f++) {
        const a = gy + f * fh,
          b = a + fh;
        for (let k = 0; k < cols; k++) {
          let kind: Kind | null = upper;
          const uc = (k + 0.5) * cw,
            inBay = nb && half > 0.9 && f > 0 && (Math.abs((((uc / W) * nb) % 1) - 0.5) * W) / nb < half + 0.55;
          if (W < 1.7) kind = null;
          else if (front && f === 0)
            kind =
              cols === 1
                ? r() < 0.5
                  ? 'garage'
                  : 'wood'
                : k === cols - 1
                  ? 'door'
                  : mill
                    ? (id + k) % 4 === 0
                      ? 'garage'
                      : (id + k) % 4 === 2
                        ? 'shop'
                        : 'steel'
                    : k === 0 && id % 4 === 1
                      ? 'shop'
                      : (id + k) % 3 === 0
                        ? 'wood'
                        : (id + k) % 7 === 5
                          ? 'pair'
                          : 'garage';
          else if (!front) {
            const h = (k * 5 + f * 3 + id) % 7;
            kind = mill
              ? h < 1
                ? null
                : upper
              : f === 0 && dm < 26
                ? null
                : h < 3
                  ? null
                  : style === 2
                    ? 'plain'
                    : h < 6
                      ? 'sash'
                      : 'pair';
          }
          if (inBay) kind = null;
          if (kind === 'shop' || (!front && kind && GLAZED.has(kind) && f > 0 && (id * 7 + k * 3 + f * 5) % 11 === 0))
            this.extra(
              kind === 'shop' ? 'awning' : 'cooler',
              at(uc),
              ux,
              uz,
              kind === 'shop' ? a + OPEN.shop[2] + Math.min(OPEN.shop[1], fh - 0.75) + 0.05 : a + 0.98,
              Math.min(2.9, cw - 0.2),
              lit(a),
              AWNING[(id + k) % AWNING.length],
            );
          this.panel(at(k * cw), at((k + 1) * cw), a, b, kind, o(a, b, f * 13 + k));
        }
      }
      this.panel(A, B, top - 0.7, top + 0.35, null, o(top - 0.7, top + 0.35, 99));
      const lt2 = lit(top);
      this.slab(A, B, top + 0.33, 0.07, 0.12, scaleC(trim, 0.9), lt2, 0.04);
      // Rainwater pipes, a meter with its conduit, and a grille or two: the things nobody designs.
      if (W > 3.2) {
        m.use(L.NONE, 0.55, 0.25);
        m.litNow = (lb + lt) / 2;
        m.aoNow = 0.8;
        const pc = style === 2 ? '#4a4d4c' : scaleC(tint, 0.9),
          pd = at(0.16, 0.075);
        m.tube([pd[0], gy - 0.1, pd[1]], [pd[0], top - 0.62, pd[1]], 0.042, 0.042, pc, 7, false);
        for (let y = gy + 1; y < top - 1; y += 2.2) {
          const q = at(0.16, 0.04);
          m.box(q[0], y, q[1], 0.11, 0.035, 0.11, pc);
        }
        if (front || r() < 0.5) {
          const u = Math.min(W - 0.4, cw * (cols > 1 ? 1 : 0.02) + 0.02),
            q = at(Math.max(0.42, u), 0.07);
          m.litNow = lb;
          m.box(q[0], gy + 1.35, q[1], 0.24, 0.42, 0.24, '#8d9190');
          m.tube(
            [q[0], gy + 1.5, q[1]],
            [q[0], gy + Math.min(3.4, top - gy - 1), q[1]],
            0.019,
            0.019,
            '#8d9190',
            5,
            false,
          );
        }
        m.litNow = m.aoNow = 1;
      }
      if (style === 2 && W > 3) this.slab(A, B, gy + 0.42, 0.12, 0.05, scaleC(trim, 0.86), lb, 0.02);
      if (!front) continue;
      this.slab(A, B, top - 0.02, 0.16, 0.52, trim, lt2);
      this.slab(A, B, top - 0.16, 0.14, 0.36, scaleC(trim, 0.95), lt2);
      this.slab(A, B, top - 0.62, 0.1, 0.14, trim, lt2);
      if (floors > 1) this.slab(A, B, gy + fh - 0.1, 0.16, 0.13, trim, lit(gy + fh));
      {
        const step = 0.62,
          cnt = Math.floor(W / step);
        for (let k = 0; k < cnt; k++) {
          const c = at(((k + 0.5) * W) / cnt, 0.16),
            mm = new THREE.Matrix4()
              .makeBasis(new THREE.Vector3(ux, 0, uz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(nx, 0, nz))
              .setPosition(c[0], top - 0.3, c[1]);
          m.use(L.NONE, 0.6);
          m.litNow = lt2;
          m.aoNow = 0.6;
          m.at(mm);
          m.box(0, 0, 0, 0.11, 0.26, 0.3, trim, [1, 1]);
          m.at(null);
          m.litNow = 1;
          m.aoNow = 1;
        }
      }
      if (nb && half > 0.9)
        for (let k = 0; k < nb; k++) {
          const c = (W * (k + 0.5)) / nb,
            out = 0.82,
            sl = 0.62,
            ya = gy + fh * 0.98,
            yb = top - 0.62,
            nf = floors - 1,
            dh = (yb - ya) / nf,
            C = [at(c - half), at(c - half + sl, out), at(c + half - sl, out), at(c + half)];
          for (let f = 0; f < nf; f++) {
            const a = ya + f * dh,
              b = a + dh,
              q = { ...o(a, b, 40 + f * 5 + k), ao: [0.95, 0.9] as [number, number] };
            this.panel(C[0], C[1], a, b, 'sash', { ...q, seed: (q.seed + 0.3) % 1 });
            this.panel(C[1], C[2], a, b, half > 1.45 ? 'pair' : 'sash', q);
            this.panel(C[2], C[3], a, b, 'sash', { ...q, seed: (q.seed + 0.6) % 1 });
            for (const [p, s] of [
              [C[0], C[1]],
              [C[1], C[2]],
              [C[2], C[3]],
            ] as const) {
              this.slab(p, s, a - 0.08, 0.18, 0.07, trim, lit(a), 0.02);
              if (f === nf - 1) this.slab(p, s, yb - 0.2, 0.22, 0.12, trim, lt2, 0.03);
            }
          }
          const y3 = (p: P2, y: number): V3 => [p[0], y, p[1]];
          m.use(L.smooth, 0.7);
          m.quad(
            y3(C[0], ya - 0.08),
            y3(C[3], ya - 0.08),
            y3(C[2], ya - 0.08),
            y3(C[1], ya - 0.08),
            scaleC(trim, 0.7),
            null,
            [0, 0, 0, 0],
            [0, -1, 0],
            [0.5, 0.5, 0.5, 0.5],
          );
        }
      // Entry steps, a stoop light, and iron fire escapes on the taller blocks.
      if (cols > 1) {
        const c = W - cw / 2,
          mm = (z: number, y: number) => {
            const p = at(c, z);
            return new THREE.Matrix4()
              .makeBasis(new THREE.Vector3(ux, 0, uz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(nx, 0, nz))
              .setPosition(p[0], y, p[1]);
          };
        m.use(L.concrete);
        m.litNow = lb;
        m.at(mm(0.3, gy));
        m.box(0, -0.12, 0, 1.6, 0.36, 0.7, '#c9c1b3');
        m.at(mm(0.75, gy));
        m.box(0, -0.25, 0, 1.6, 0.36, 0.5, '#c2baac');
        m.at(null);
        m.litNow = 1;
      }
      if (escape && floors > 3) {
        const c = W * 0.5,
          mt = new THREE.Matrix4();
        m.use(L.NONE, 0.5, 0.3);
        m.litNow = lb;
        for (let f = 2; f < floors; f++) {
          const y = gy + f * fh + 0.35,
            p = at(c, 0.55);
          mt.makeBasis(
            new THREE.Vector3(ux, 0, uz),
            new THREE.Vector3(0, 1, 0),
            new THREE.Vector3(nx, 0, nz),
          ).setPosition(p[0], y, p[1]);
          m.at(mt);
          const K = '#23282a';
          m.box(0, 0, 0, 3, 0.05, 0.95, K);
          for (const h of [0.5, 0.95]) {
            m.box(0, h, 0.47, 3, 0.035, 0.035, K);
            for (const s of [-1.5, 1.5]) m.box(s, h, 0, 0.035, 0.035, 0.95, K);
          }
          for (let k = 0; k <= 12; k++) m.box(-1.5 + k * 0.25, 0.48, 0.47, 0.018, 0.95, 0.018, K);
          if (f < floors - 1)
            for (const s of [0.55, 1.0]) m.tube([s - 1.2, 0, 0.1], [s + 0.6, fh, 0.1], 0.02, 0.02, K, 4, false);
          m.at(null);
        }
        m.litNow = 1;
      }
    }
    // Roof: parapet inside faces are implied by the raised wall; tar and gravel, with vents, a hatch and sometimes a deck.
    const tris = THREE.ShapeUtils.triangulateShape(
        pts.map((p) => new THREE.Vector2(p[0], p[1])),
        [],
      ),
      rc: V3 = r() < 0.3 ? [0.62, 0.6, 0.57] : r() < 0.6 ? [0.42, 0.4, 0.38] : [0.75, 0.73, 0.7];
    m.use(L.concrete);
    const b0 = m.verts;
    let cx = 0,
      cz = 0;
    for (const p of pts) {
      m.v([p[0], top - 0.02, p[1]], [0, 1, 0], rc, p[0] / 3.4, p[1] / 3.4, 1, 0.85);
      cx += p[0] / n;
      cz += p[1] / n;
    }
    for (const [a, b, c] of tris) {
      const cr = (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]);
      if (cr < 0) m.idx.push(b0 + a, b0 + b, b0 + c);
      else m.idx.push(b0 + a, b0 + c, b0 + b);
    }
    const jx = () => (r() - 0.5) * 3.4;
    m.use(L.smooth, 0.7);
    for (let k = 0; k < 2 + r() * 3; k++) {
      const x = cx + jx(),
        z = cz + jx();
      if (r() < 0.5) m.tube([x, top, z], [x, top + 0.5 + r() * 0.5, z], 0.09, 0.09, '#8f9396', 7);
      else m.box(x, top + 0.35, z, 0.8 + r(), 0.7, 0.8 + r() * 0.8, r() < 0.5 ? '#c9c6bf' : '#8e8a84');
    }
    if (r() < 0.5) {
      m.use(L.brick);
      m.box(cx + jx(), top + 0.7, cz + jx(), 0.75, 1.5, 0.6, '#ffffff');
    }
  }
  finish(name: string): THREE.Group {
    units ??= build();
    paneGeo ??= new THREE.PlaneGeometry(1, 1);
    wallMat ??= mat();
    trimMat ??= mat();
    paneMat ??= glassMat();
    const g = new THREE.Group();
    g.name = name;
    if (this.m.verts) g.add(cast(new THREE.Mesh(this.m.build(), wallMat)));
    const fill = (o: THREE.InstancedMesh, l: Unit[]) => {
      l.forEach((u, i) => {
        o.setMatrixAt(i, u.m);
        o.setColorAt(i, u.tint);
      });
      o.computeBoundingSphere();
      g.add(o);
      return o;
    };
    for (const [k, l] of this.inst) fill(new THREE.InstancedMesh(units[k], trimMat, l.length), l).userData.trim = true;
    if (this.panes.length) {
      const q = paneGeo.clone(),
        a = new Float32Array(this.panes.length * 4);
      this.panes.forEach((u, i) => a.set([u.seed, 0, 0, u.lit], i * 4));
      q.setAttribute('aW', new THREE.InstancedBufferAttribute(a, 4));
      const o = new THREE.InstancedMesh(q, paneMat, this.panes.length);
      this.panes.forEach((u, i) => o.setMatrixAt(i, u.m));
      o.computeBoundingSphere();
      g.add(o);
    }
    return g;
  }
}
