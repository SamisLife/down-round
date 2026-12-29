// A tiny mesh builder: push coloured quads, boxes and tubes, get one merged BufferGeometry.
import * as THREE from 'three';

type V3 = readonly [number, number, number];
const cache = new Map<string, V3>();
export function rgb(c: string | V3): V3 {
  if (typeof c !== 'string') return c;
  let v = cache.get(c);
  if (!v) {
    const k = new THREE.Color(c);
    v = [k.r, k.g, k.b];
    cache.set(c, v);
  }
  return v;
}
export const scaleC = (c: string | V3, k: number): V3 => {
  const [r, g, b] = rgb(c);
  return [r * k, g * k, b * k];
};
export const mixC = (a: string | V3, b: string | V3, t: number): V3 => {
  const x = rgb(a),
    y = rgb(b);
  return [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t];
};

/** Surface layers, in the order tools/bake-art.mjs writes them. NONE = plain colour, no scan. */
export const L = {
  plaster: 0,
  siding: 1,
  brick: 2,
  concrete: 3,
  asphalt: 4,
  walk: 5,
  grass: 6,
  bark: 7,
  smooth: 8,
  denim: 9,
  jersey: 10,
  NONE: 255,
} as const;
/** How many metres one tile of each scan covers. */
export const TILE = [2.6, 2.5, 2.4, 3.4, 4.5, 3.6, 3.2, 1.1, 2.2, 0.5, 0.35];
export class Mesher {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  aM: number[] = [];
  aL: number[] = [];
  idx: number[] = [];
  private m = new THREE.Matrix4();
  private hasM = false;
  private nm = new THREE.Matrix3();
  private t = new THREE.Vector3();
  tintNow = 0;
  litNow = 1;
  aoNow = 1;
  layer: number = L.NONE;
  rough = 0.7;
  metal = 0;
  /** Choose the surface for what follows. Roughness 0 means "take it from the scan". */
  use(layer: number, rough = 0, metal = 0) {
    this.layer = layer;
    this.rough = layer === L.NONE && !rough ? 0.7 : rough;
    this.metal = metal;
    return this;
  }
  get verts() {
    return this.pos.length / 3;
  }
  at(m: THREE.Matrix4 | null) {
    this.hasM = !!m;
    if (m) {
      this.m.copy(m);
      this.nm.getNormalMatrix(m);
    }
    return this;
  }
  v(p: V3, n: V3, c: V3, u = 0, v = 0, lit = this.litNow, ao = this.aoNow): number {
    const t = this.t;
    if (this.hasM) {
      t.set(...p).applyMatrix4(this.m);
      this.pos.push(t.x, t.y, t.z);
      t.set(...n)
        .applyMatrix3(this.nm)
        .normalize();
      this.nor.push(t.x, t.y, t.z);
    } else {
      this.pos.push(...p);
      this.nor.push(...n);
    }
    this.col.push(...c);
    this.uv.push(u, v);
    this.aM.push(this.layer, this.rough * 255, this.metal * 255, this.tintNow * 255);
    this.aL.push(Math.max(0, Math.min(255, lit * 255)), Math.max(0, Math.min(255, ao * 255)));
    return this.verts - 1;
  }
  /** Corners counter-clockwise seen from the front. */
  quad(
    a: V3,
    b: V3,
    c: V3,
    d: V3,
    col: string | V3,
    uv?: readonly number[] | null,
    lit?: readonly number[] | null,
    n?: V3 | null,
    ao?: readonly number[],
  ) {
    const k = rgb(col);
    if (!uv) {
      if (this.layer === L.NONE) uv = [0, 0, 1, 0, 1, 1, 0, 1];
      else {
        const q = 1 / TILE[this.layer],
          w = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * q,
          h = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]) * q,
          o = ((a[0] + a[2]) * q) % 1,
          v = (a[1] * q) % 1;
        uv = [o, v, o + w, v, o + w, v + h, o, v + h];
      }
    }
    if (!n) {
      const ux = b[0] - a[0],
        uy = b[1] - a[1],
        uz = b[2] - a[2],
        wx = d[0] - a[0],
        wy = d[1] - a[1],
        wz = d[2] - a[2];
      const nx = uy * wz - uz * wy,
        ny = uz * wx - ux * wz,
        nz = ux * wy - uy * wx,
        L = Math.hypot(nx, ny, nz) || 1;
      n = [nx / L, ny / L, nz / L];
    }
    const i = this.v(a, n, k, uv[0], uv[1], lit?.[0], ao?.[0]);
    this.v(b, n, k, uv[2], uv[3], lit?.[1], ao?.[1]);
    this.v(c, n, k, uv[4], uv[5], lit?.[2], ao?.[2]);
    this.v(d, n, k, uv[6], uv[7], lit?.[3], ao?.[3]);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  tri(a: V3, b: V3, c: V3, col: string | V3) {
    const n = new THREE.Vector3()
      .subVectors(new THREE.Vector3(...b), new THREE.Vector3(...a))
      .cross(new THREE.Vector3().subVectors(new THREE.Vector3(...c), new THREE.Vector3(...a)))
      .normalize();
    const k = rgb(col),
      N: V3 = [n.x, n.y, n.z];
    const i = this.v(a, N, k);
    this.v(b, N, k);
    this.v(c, N, k);
    this.idx.push(i, i + 1, i + 2);
  }
  /** Box from centre and size. `top` narrows the upper face: [x scale, z scale]. */
  box(
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    col: string | V3,
    top: [number, number] = [1, 1],
    shift: [number, number] = [0, 0],
  ) {
    const x = w / 2,
      z = d / 2,
      y0 = cy - h / 2,
      y1 = cy + h / 2,
      X = x * top[0],
      Z = z * top[1],
      sx = cx + shift[0],
      sz = cz + shift[1];
    const b: V3[] = [
        [cx - x, y0, cz + z],
        [cx + x, y0, cz + z],
        [cx + x, y0, cz - z],
        [cx - x, y0, cz - z],
      ],
      t: V3[] = [
        [sx - X, y1, sz + Z],
        [sx + X, y1, sz + Z],
        [sx + X, y1, sz - Z],
        [sx - X, y1, sz - Z],
      ];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quad(b[i], b[j], t[j], t[i], col);
    }
    this.quad(t[0], t[1], t[2], t[3], col);
    this.quad(b[3], b[2], b[1], b[0], col);
  }
  /** Round tube from a to b. */
  tube(a: V3, b: V3, r0: number, r1: number, col: string | V3, sides = 6, caps = true) {
    const A = new THREE.Vector3(...a),
      B = new THREE.Vector3(...b),
      d = B.clone().sub(A).normalize(),
      u = new THREE.Vector3(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize(),
      w = d.clone().cross(u),
      k = rgb(col),
      tq = this.layer === L.NONE ? 0 : 1 / TILE[this.layer],
      ur = tq ? Math.max(1, Math.round(r0 * 6.28 * tq)) : 1,
      vr = tq ? A.distanceTo(B) * tq : 1;
    const s = this.verts;
    for (let i = 0; i <= sides; i++) {
      const q = (i / sides) * Math.PI * 2,
        n = u.clone().multiplyScalar(Math.cos(q)).addScaledVector(w, Math.sin(q));
      const N: V3 = [n.x, n.y, n.z];
      this.v([A.x + n.x * r0, A.y + n.y * r0, A.z + n.z * r0], N, k, (i / sides) * ur, 0);
      this.v([B.x + n.x * r1, B.y + n.y * r1, B.z + n.z * r1], N, k, (i / sides) * ur, vr);
    }
    for (let i = 0; i < sides; i++) {
      const j = s + i * 2;
      this.idx.push(j, j + 2, j + 1, j + 1, j + 2, j + 3);
    }
    if (caps)
      for (const [p, r, sg] of [
        [A, r0, -1],
        [B, r1, 1],
      ] as const) {
        if (r < 1e-3) continue;
        const N: V3 = [d.x * sg, d.y * sg, d.z * sg],
          c = this.v([p.x, p.y, p.z], N, k);
        for (let i = 0; i <= sides; i++) {
          const q = (i / sides) * Math.PI * 2 * sg,
            n = u.clone().multiplyScalar(Math.cos(q)).addScaledVector(w, Math.sin(q));
          this.v([p.x + n.x * r, p.y + n.y * r, p.z + n.z * r], N, k);
          if (i) this.idx.push(c, c + i, c + i + 1);
        }
      }
  }
  geometry(g: THREE.BufferGeometry, colorAt: (x: number, y: number, z: number) => V3) {
    const p = g.getAttribute('position'),
      n = g.getAttribute('normal'),
      u = g.getAttribute('uv'),
      s = this.verts;
    for (let i = 0; i < p.count; i++)
      this.v(
        [p.getX(i), p.getY(i), p.getZ(i)],
        [n.getX(i), n.getY(i), n.getZ(i)],
        colorAt(p.getX(i), p.getY(i), p.getZ(i)),
        u?.getX(i) ?? 0,
        u?.getY(i) ?? 0,
      );
    if (g.index) for (let i = 0; i < g.index.count; i++) this.idx.push(s + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) this.idx.push(s + i);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(),
      n8 = Int8Array.from(this.nor, (v) => Math.round(v * 127));
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(n8, 3, true));
    g.setAttribute(
      'color',
      new THREE.BufferAttribute(
        Uint16Array.from(this.col, (v) => Math.min(65535, Math.round(v * 65535))),
        3,
        true,
      ),
    );
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aM', new THREE.BufferAttribute(Uint8Array.from(this.aM), 4, true));
    g.setAttribute('aL', new THREE.BufferAttribute(Uint8Array.from(this.aL), 2, true));
    g.setIndex(
      this.verts > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1),
    );
    g.computeBoundingSphere();
    return g;
  }
}
/** Seeded random numbers, so everyone sees the same street. */
export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Plain three.js geometries need our extra attributes: white, one roughness, fully lit. */
export function plain(g: THREE.BufferGeometry, rough = 0.7, metal = 0, layer: number = L.NONE, tint = 1) {
  const n = g.getAttribute('position').count,
    a = new Uint8Array(n * 4),
    l = new Uint8Array(n * 2).fill(255);
  for (let i = 0; i < n; i++) a.set([layer, rough * 255, metal * 255, tint * 255], i * 4);
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(n * 3).fill(255), 3, true));
  g.setAttribute('aM', new THREE.BufferAttribute(a, 4, true));
  g.setAttribute('aL', new THREE.BufferAttribute(l, 2, true));
  return g;
}

/** Work spread over many frames: a job asks `full()` now and then and hands control back when its share of the frame is used up. */
export const share = { ms: 4 };
let since = 0;
export const full = () => performance.now() - since > share.ms;
export const slice = (g: Generator) => () => {
  since = performance.now();
  return !g.next().done;
};
