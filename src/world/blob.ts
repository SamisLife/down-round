// Bodies: a handful of egg shapes melted into one smooth skin, the way a sculptor adds clay. Used for the bears and the bulls.
import { Mesher, full, rgb } from './geo.ts';

type V3 = readonly [number, number, number];
/** Centre, half sizes, colour, and a lean about the x axis. */
export interface Egg {
  p: V3;
  r: V3;
  c: string;
  lean?: number;
}
interface E {
  x: number;
  y: number;
  z: number;
  a: number;
  b: number;
  c: number;
  k: V3;
  s: number;
  o: number;
}

/** Skin the eggs. `melt` is how far apart they start to run together, `cell` how fine the skin is. `uv` lays a scan over it, that many times a metre. */
export function* skin(m: Mesher, eggs: Egg[], cell: number, melt: number, uv = 0): Generator {
  const e: E[] = eggs.map((q) => ({
    x: q.p[0],
    y: q.p[1],
    z: q.p[2],
    a: q.r[0],
    b: q.r[1],
    c: q.r[2],
    k: rgb(q.c),
    s: Math.sin(q.lean ?? 0),
    o: Math.cos(q.lean ?? 0),
  }));
  const one = (q: E, x: number, y: number, z: number) => {
    x -= q.x;
    y -= q.y;
    z -= q.z;
    const Y = y * q.o + z * q.s,
      Z = z * q.o - y * q.s,
      u = x / q.a,
      v = Y / q.b,
      w = Z / q.c,
      k0 = Math.sqrt(u * u + v * v + w * w);
    if (k0 < 1e-4) return -Math.min(q.a, q.b, q.c);
    const g = u / q.a,
      h = v / q.b,
      i = w / q.c;
    return (k0 * (k0 - 1)) / Math.sqrt(g * g + h * h + i * i);
  };
  const far = (x: number, y: number, z: number) => {
    let d = 9;
    for (const q of e) {
      const f = one(q, x, y, z),
        h = Math.max(melt - Math.abs(d - f), 0) / melt;
      d = Math.min(d, f) - h * h * melt * 0.25;
    }
    return d;
  };
  const lo = [9, 9, 9],
    hi = [-9, -9, -9];
  for (const q of e) {
    const r = [q.a, Math.hypot(q.b * q.o, q.c * q.s), Math.hypot(q.c * q.o, q.b * q.s)],
      p = [q.x, q.y, q.z];
    for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i], p[i] - r[i] - cell * 2 - melt * 0.3);
      hi[i] = Math.max(hi[i], p[i] + r[i] + cell * 2 + melt * 0.3);
    }
  }
  const nx = Math.ceil((hi[0] - lo[0]) / cell) + 1,
    ny = Math.ceil((hi[1] - lo[1]) / cell) + 1,
    nz = Math.ceil((hi[2] - lo[2]) / cell) + 1,
    F = new Float32Array(nx * ny * nz),
    id = (x: number, y: number, z: number) => x + nx * (y + ny * z);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) F[id(x, y, z)] = far(lo[0] + x * cell, lo[1] + y * cell, lo[2] + z * cell);
    if (full()) yield;
  }
  // One corner of skin in every cell the surface passes through, then a patch across every edge it cuts.
  const V = new Int32Array(nx * ny * nz).fill(-1);
  for (let z = 0; z < nz - 1; z++) {
    for (let y = 0; y < ny - 1; y++)
      for (let x = 0; x < nx - 1; x++) {
        let n = 0,
          X = 0,
          Y = 0,
          Z = 0;
        const c = (i: number) => F[id(x + (i & 1), y + ((i >> 1) & 1), z + (i >> 2))];
        for (let i = 0; i < 8; i++)
          for (const b of [1, 2, 4]) {
            if (i & b) continue;
            const p = c(i),
              q = c(i | b);
            if (p < 0 === q < 0) continue;
            const t = p / (p - q);
            n++;
            X += (i & 1) + (b === 1 ? t : 0);
            Y += ((i >> 1) & 1) + (b === 2 ? t : 0);
            Z += (i >> 2) + (b === 4 ? t : 0);
          }
        if (!n) continue;
        const px = lo[0] + (x + X / n) * cell,
          py = lo[1] + (y + Y / n) * cell,
          pz = lo[2] + (z + Z / n) * cell,
          h = 0.012,
          gx = far(px + h, py, pz) - far(px - h, py, pz),
          gy = far(px, py + h, pz) - far(px, py - h, pz),
          gz = far(px, py, pz + h) - far(px, py, pz - h),
          g = Math.hypot(gx, gy, gz) || 1;
        let r = 0,
          G = 0,
          b = 0,
          w = 0;
        for (const q of e) {
          const k = Math.exp(-Math.max(-0.1, one(q, px, py, pz)) * 38);
          r += q.k[0] * k;
          G += q.k[1] * k;
          b += q.k[2] * k;
          w += k;
        }
        const N: V3 = [gx / g, gy / g, gz / g],
          side = Math.abs(N[0]) > 0.6;
        V[id(x, y, z)] = m.v(
          [px, py, pz],
          N,
          [r / w, G / w, b / w],
          (side ? pz : px) * uv,
          (side || Math.abs(N[2]) > 0.7 ? py : pz) * uv,
          1,
          0.72 + 0.28 * Math.max(0, Math.min(1, N[1] + 0.8)),
        );
      }
    if (full()) yield;
  }
  for (let z = 1; z < nz - 1; z++) {
    for (let y = 1; y < ny - 1; y++)
      for (let x = 1; x < nx - 1; x++) {
        const a = F[id(x, y, z)] < 0,
          put = (p: number, q: number, r: number, s: number, flip: boolean) => {
            if (flip) m.idx.push(p, r, q, p, s, r);
            else m.idx.push(p, q, r, p, r, s);
          };
        if (a !== F[id(x + 1, y, z)] < 0)
          put(V[id(x, y - 1, z - 1)], V[id(x, y, z - 1)], V[id(x, y, z)], V[id(x, y - 1, z)], !a);
        if (a !== F[id(x, y + 1, z)] < 0)
          put(V[id(x - 1, y, z - 1)], V[id(x - 1, y, z)], V[id(x, y, z)], V[id(x, y, z - 1)], !a);
        if (a !== F[id(x, y, z + 1)] < 0)
          put(V[id(x - 1, y - 1, z)], V[id(x, y - 1, z)], V[id(x, y, z)], V[id(x - 1, y, z)], !a);
      }
    if (full()) yield;
  }
}
