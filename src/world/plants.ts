// Trees, hedges and flower beds, built from cards of scanned leaves with normals bent outward so whole crowns catch the light.
import * as THREE from 'three';
import type { Hill } from '../../shared/hill.ts';
import type { Track } from '../../shared/track.ts';
import { L, Mesher, full, rng } from './geo.ts';
import { cast } from './light.ts';
import { leafMat, mat } from './material.ts';

type V3 = readonly [number, number, number];
const X = new THREE.Vector3(),
  Y = new THREE.Vector3(),
  Z = new THREE.Vector3(),
  M4 = new THREE.Matrix4(),
  Q = new THREE.Quaternion(),
  P = new THREE.Vector3(),
  S = new THREE.Vector3(),
  UP = new THREE.Vector3(0, 1, 0),
  C = new THREE.Color();
/** A leaf card from the atlas: centre, size, the way it faces, a roll, and which normal its light should use. */
function card(
  m: Mesher,
  cell: number,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  face: THREE.Vector3,
  roll: number,
  n: (px: number, py: number, pz: number) => V3,
  col: V3,
  ao: (px: number, py: number, pz: number) => number,
  bend = 0,
) {
  Z.copy(face).normalize();
  X.crossVectors(Math.abs(Z.y) > 0.95 ? P.set(1, 0, 0) : UP, Z).normalize();
  Y.crossVectors(Z, X);
  if (roll) {
    Q.setFromAxisAngle(Z, roll);
    X.applyQuaternion(Q);
    Y.applyQuaternion(Q);
  }
  const u0 = (cell % 4) / 4 + 0.002,
    v0 = Math.floor(cell / 4) / 2 + 0.002,
    du = 0.246,
    dv = 0.496,
    i0 = m.verts,
    k = bend ? 3 : 2;
  for (let j = 0; j < k; j++)
    for (const s of [-1, 1]) {
      const t = (j / (k - 1)) * 2 - 1,
        b = bend * (1 - t * t),
        px = x + (X.x * s * w) / 2 + (Y.x * t * h) / 2 + Z.x * b,
        py = y + (X.y * s * w) / 2 + (Y.y * t * h) / 2 + Z.y * b,
        pz = z + (X.z * s * w) / 2 + (Y.z * t * h) / 2 + Z.z * b;
      m.v([px, py, pz], n(px, py, pz), col, u0 + ((s + 1) / 2) * du, v0 + ((1 - t) / 2) * dv, 1, ao(px, py, pz));
    }
  for (let j = 0; j < k - 1; j++)
    m.idx.push(i0 + j * 2, i0 + j * 2 + 1, i0 + j * 2 + 3, i0 + j * 2, i0 + j * 2 + 3, i0 + j * 2 + 2);
}
const dir = (r: () => number) => {
  const z = r() * 2 - 1,
    a = r() * 6.283,
    k = Math.sqrt(1 - z * z);
  return new THREE.Vector3(Math.cos(a) * k, z, Math.sin(a) * k);
};
const unit = (x: number, y: number, z: number): V3 => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};

/** One tree about 5.4 m tall: forked limbs, then sprays of leaves around every twig end. */
function tree(seed: number, cells: number[], cards: number) {
  const r = rng(seed),
    w = new Mesher().use(L.bark),
    l = new Mesher(),
    tips: THREE.Vector3[] = [];
  const grow = (a: THREE.Vector3, d: THREE.Vector3, len: number, rad: number, depth: number) => {
    const b = a.clone().addScaledVector(d, len);
    w.aoNow = depth > 1 ? 0.6 : 0.9;
    w.tube([a.x, a.y, a.z], [b.x, b.y, b.z], rad, rad * 0.72, '#ffffff', depth === 0 ? 9 : depth === 1 ? 6 : 4, false);
    if (depth >= 3) {
      tips.push(b);
      return;
    }
    if (depth === 2) tips.push(b);
    const n = depth === 0 ? 4 : 3,
      o = r() * 6.28;
    for (let i = 0; i < n; i++) {
      const t = o + (i / n) * 6.283 + r() * 0.5,
        sp = depth === 0 ? 0.62 : 0.78;
      grow(
        b,
        new THREE.Vector3(d.x + Math.cos(t) * sp, d.y * 0.75 + 0.22 + r() * 0.22, d.z + Math.sin(t) * sp).normalize(),
        len * (0.52 + r() * 0.18),
        rad * 0.6,
        depth + 1,
      );
    }
  };
  grow(new THREE.Vector3(0, -0.4, 0), new THREE.Vector3(0.03, 1, 0.02), 2.35, 0.125, 0);
  const c = new THREE.Vector3();
  for (const t of tips) c.addScaledVector(t, 1 / tips.length);
  let R = 0;
  for (const t of tips) R = Math.max(R, t.distanceTo(c));
  for (let i = 0; i < cards; i++) {
    const t = tips[i % tips.length],
      e = dir(r).multiplyScalar(0.45 + r() * 0.35),
      x = t.x + e.x,
      y = t.y + e.y * 0.8,
      z = t.z + e.z,
      out = new THREE.Vector3(x - c.x, y - c.y, z - c.z),
      s = 0.95 + r() * 0.65,
      k = 0.72 + r() * 0.4;
    card(
      l,
      cells[i % cells.length],
      x,
      y,
      z,
      s,
      s,
      out.clone().normalize().addScaledVector(dir(r), 0.85),
      r() * 6.28,
      (a, b, q) => unit(a - c.x, (b - c.y) * 1.1 + 0.25, q - c.z),
      [k * (0.95 + r() * 0.12), k, k * 0.92],
      (a, b, q) =>
        Math.min(1, 0.22 + 0.78 * Math.pow(Math.hypot(a - c.x, (b - c.y) * 1.15, q - c.z) / (R + 0.55), 1.7)) *
        (b < c.y ? 0.82 : 1),
    );
  }
  return { wood: w.build(), leaves: l.build() };
}
const set = (
  o: THREE.InstancedMesh,
  i: number,
  x: number,
  y: number,
  z: number,
  ry: number,
  sx: number,
  sy: number,
  sz: number,
  col?: string,
) => {
  o.setMatrixAt(i, M4.compose(P.set(x, y, z), Q.setFromAxisAngle(UP, ry), S.set(sx, sy, sz)));
  if (col) o.setColorAt(i, C.set(col));
};
export interface Thin {
  mesh: THREE.InstancedMesh;
  full: number;
}
let leaf: THREE.ShaderMaterial, fixed: THREE.ShaderMaterial, still: THREE.ShaderMaterial, wood: THREE.ShaderMaterial;
const mats = () => {
  leaf ??= leafMat(0.007);
  still ??= leafMat(0.02);
  fixed ??= leafMat(0);
  wood ??= mat();
};

export function* trees(hill: Hill, root: THREE.Object3D, near: boolean): Generator {
  mats();
  const t = hill.i16('trees'),
    n = t.length / 4,
    tilt = hill.meta.tilt ?? -0.17,
    far = hill.meta.id ? 925 : 620,
    isNear = (i: number) =>
      Math.abs(t[i * 4 + 2] / 20 - (t[i * 4] / 20) * tilt) < 34 && t[i * 4] / 20 > -40 && t[i * 4] / 20 < far,
    tone = ['#c9c4ae', '#b6b993', '#d2c293', '#a9b293', '#cbc8ae'];
  if (near) {
    const kinds = [tree(3, [0, 1], 230)];
    yield;
    kinds.push(tree(11, [1, 0], 210));
    yield;
    kinds.push(tree(23, [6, 0], 200));
    yield;
    const groups = new Map<string, number[]>();
    for (let i = 0; i < n; i++)
      if (isNear(i)) {
        const k = `${Math.floor(t[i * 4] / 20 / 110)},${(i * 7) % 3}`;
        (groups.get(k) ?? groups.set(k, []).get(k)!).push(i);
      }
    for (const [k, l] of groups) {
      if (full()) yield;
      const g = kinds[Number(k.split(',')[1])],
        a = new THREE.InstancedMesh(g.wood, wood, l.length),
        b = new THREE.InstancedMesh(g.leaves, leaf, l.length);
      l.forEach((i, j) => {
        const s = t[i * 4 + 3] / 20;
        for (const o of [a, b])
          set(
            o,
            j,
            t[i * 4] / 20,
            t[i * 4 + 1] / 20,
            t[i * 4 + 2] / 20,
            i * 2.1,
            s * (0.92 + ((i * 5) % 7) * 0.06),
            s * (0.94 + ((i * 3) % 5) * 0.07),
            s * (0.95 + ((i * 11) % 6) * 0.06),
            o === b ? tone[i % 5] : '#ffffff',
          );
      });
      a.computeBoundingSphere();
      b.computeBoundingSphere();
      a.name = `wood-${k}`;
      b.name = `trees-${k}`;
      root.add(cast(a), cast(b, 'leaf'));
    }
    return;
  }
  const l: number[] = [];
  for (let i = 0; i < n; i++) if (!isNear(i)) l.push(i);
  const m = new Mesher(),
    r = rng(5);
  for (let i = 0; i < 15; i++) {
    const d = dir(r),
      x = d.x * 1.25,
      y = 3.5 + d.y * 1.1,
      z = d.z * 1.25,
      k = 0.8 + r() * 0.25;
    card(
      m,
      i % 2,
      x,
      y,
      z,
      2.5,
      2.3,
      d.clone().addScaledVector(dir(r), 0.4),
      r() * 6,
      (a, b, c) => unit(a, b - 3.2, c),
      [k, k, k * 0.92],
      (_a, b) => 0.45 + 0.13 * (b - 1.6),
    );
  }
  m.use(L.bark);
  const o = new THREE.InstancedMesh(m.build(), leaf, l.length);
  l.forEach((i, j) => {
    const s = (t[i * 4 + 3] / 20) * 1.35;
    set(o, j, t[i * 4] / 20, t[i * 4 + 1] / 20, t[i * 4 + 2] / 20, i, s, s, s, tone[i % 5]);
  });
  o.computeBoundingSphere();
  o.name = 'trees-far';
  root.add(o);
}

export function* beds(hill: Hill, track: Track, root: THREE.Object3D, out: Thin[]): Generator {
  mats();
  const [c0, c1] = hill.meta.crooked;
  // Clipped box hedges: a dark solid core, hidden under a skin of leaves.
  for (let part = 0; part < 12; part++) {
    const s0 = c0 + 1 + ((c1 - 4 - c0) * part) / 12,
      s1 = c0 + 1 + ((c1 - 4 - c0) * (part + 1)) / 12,
      core = new Mesher().use(L.grass, 0.95),
      skin = new Mesher(),
      r = rng(40 + part);
    for (const sd of [-1, 1]) {
      const at = (s: number, d: number, y: number): V3 => {
        const a = track.at(s),
          q = sd * (a.hw + d);
        return [a.x - a.tz * q, a.y + y, a.z + a.tx * q];
      };
      let p: V3[] | null = null;
      for (let s = s0; s <= s1 + 0.01; s += 1) {
        const h = 0.52 + 0.07 * Math.sin(s * 0.7 + sd) + 0.05 * Math.sin(s * 2.3),
          q = [at(s, 0.46, -0.1), at(s, 0.5, h), at(s, 0.98, h), at(s, 1.05, -0.2)];
        if (p)
          for (let k = 0; k < 3; k++) {
            const c = '#46502f',
              o = [0.3, 0.5, 0.5, 0.3];
            if (sd > 0) core.quad(p[k], p[k + 1], q[k + 1], q[k], c, null, null, null, o);
            else core.quad(q[k], q[k + 1], p[k + 1], p[k], c, null, null, null, o);
          }
        p = q;
        if (full()) yield;
        for (let i = 0; i < 60; i++) {
          const e = r(),
            ss = s + r(),
            a = track.at(ss),
            nx = -a.tz * sd,
            nz = a.tx * sd;
          let d: number, y: number, f: THREE.Vector3;
          if (e < 0.44) {
            d = 0.42 + r() * 0.05;
            y = r() * h;
            f = new THREE.Vector3(-nx, 0.25, -nz);
          } else if (e < 0.86) {
            d = 0.45 + r() * 0.6;
            y = h + 0.01 + r() * 0.05;
            f = new THREE.Vector3(-nx * 0.3, 1, -nz * 0.3);
          } else {
            d = 1.06;
            y = r() * h;
            f = new THREE.Vector3(nx, 0.3, nz);
          }
          const c = at(ss, d, y),
            z = 0.19 + r() * 0.11,
            k = 0.62 + r() * 0.55,
            fn = f.clone().normalize();
          card(
            skin,
            2,
            c[0],
            c[1],
            c[2],
            z,
            z,
            f.addScaledVector(dir(r), 0.42),
            r() * 6.28,
            () => [fn.x, fn.y, fn.z],
            [k * 0.86, k * 0.86, k * 0.74],
            (_x, py) => 0.35 + 0.65 * Math.min(1, Math.max(0, (py - track.at(ss).y) / h)),
          );
        }
      }
    }
    yield;
    const a = new THREE.Mesh(core.build(), wood);
    yield;
    const b = new THREE.Mesh(skin.build(), fixed);
    a.name = b.name = `hedge-${part}`;
    root.add(cast(a), b);
    yield;
  }
  // Hydrangeas: a mound of leaves carrying domed flower heads. Heads take the flower colour, leaves do not.
  const r = rng(8),
    green = new Mesher(),
    head = new Mesher(),
    cover = new Mesher();
  for (let i = 0; i < 15; i++) {
    const d = dir(r);
    d.y = Math.abs(d.y) * 0.9 + 0.05;
    const k = 0.75 + r() * 0.35;
    card(
      green,
      4,
      d.x * 0.62,
      d.y * 0.62,
      d.z * 0.62,
      0.92,
      0.92,
      d.clone().addScaledVector(dir(r), 0.5),
      r() * 6.28,
      (x, y, z) => unit(x, y + 0.35, z),
      [k, k, k],
      (_x, y) => 0.32 + 0.68 * Math.min(1, Math.max(0, y / 0.75)),
    );
  }
  for (let i = 0; i < 22; i++) {
    const a = i * 2.39996,
      t = Math.sqrt((i + 0.5) / 22) * 0.98,
      d = new THREE.Vector3(Math.cos(a) * t, Math.sqrt(1.05 - t * t), Math.sin(a) * t),
      s = 0.205 + r() * 0.075,
      k = 0.86 + r() * 0.2;
    card(
      head,
      3,
      d.x * 0.8,
      d.y * 0.78 + 0.02,
      d.z * 0.8,
      s,
      s,
      d,
      r() * 6.28,
      (x, y, z) => unit(x * 1.2 + d.x * 0.4, y + 0.2, z * 1.2 + d.z * 0.4),
      [k, k, k],
      (_x, y) => 0.5 + 0.5 * Math.min(1, y / 0.7),
      0.06,
    );
  }
  for (let i = 0; i < 5; i++) {
    const d = dir(r);
    d.y = 0.8 + Math.abs(d.y);
    const k = 0.7 + r() * 0.3;
    card(
      cover,
      7,
      (r() - 0.5) * 0.9,
      0.1 + r() * 0.12,
      (r() - 0.5) * 0.9,
      0.85,
      0.85,
      d,
      r() * 6.28,
      (x, _y, z) => unit(x * 0.4, 1, z * 0.4),
      [k, k, k * 0.9],
      () => 0.7,
    );
  }
  for (let i = 0; i < 3; i++) {
    const a = r() * 3;
    card(
      cover,
      5,
      0.3 * (r() - 0.5),
      0.2,
      0.3 * (r() - 0.5),
      0.6,
      0.55,
      new THREE.Vector3(Math.cos(a), 0, Math.sin(a)),
      0,
      () => [0, 1, 0],
      [0.8, 0.85, 0.7],
      (_x, y) => 0.4 + y,
    );
  }
  const f = hill.i16('flowers'),
    n = f.length / 5,
    order = [...Array(n).keys()].sort((a, b) => ((a * 7919) % n) - ((b * 7919) % n)),
    G = green.build(),
    H = head.build(),
    K = cover.build(),
    pal = [
      ['#d98aa6', '#e3a9bb', '#c9698c'],
      ['#e9e6dc', '#dcdccf', '#f1ede2'],
      ['#8f9fd0', '#a79ccf', '#7b8cc4'],
      ['#c65f86', '#b45a9a', '#d6829f'],
    ];
  for (let b = 0; b < 5; b++) {
    yield;
    const list = order.filter((i) => Math.min(4, Math.floor(f[i * 5] / 100 / 28)) === b),
      fl = list.filter((i) => Math.round(f[i * 5 + 4] / 100) < 4);
    const add = (
      g: THREE.BufferGeometry,
      l: number[],
      name: string,
      fn: (o: THREE.InstancedMesh, j: number, i: number, x: number, y: number, z: number, s: number) => void,
      shadow = false,
    ) => {
      const o = new THREE.InstancedMesh(g, still, l.length);
      l.forEach((i, j) => fn(o, j, i, f[i * 5] / 100, f[i * 5 + 1] / 100, f[i * 5 + 2] / 100, f[i * 5 + 3] / 100));
      o.computeBoundingSphere();
      o.name = `${name}-${b}`;
      root.add(shadow ? cast(o, 'leaf') : o);
      out.push({ mesh: o, full: l.length });
    };
    add(
      G,
      list,
      'shrubs',
      (o, j, i, x, y, z, s) =>
        set(
          o,
          j,
          x,
          y - 0.06,
          z,
          i * 1.7,
          s * 1.05,
          s * (0.85 + (i % 5) * 0.06),
          s * 1.05,
          i % 3 ? '#c6c2ab' : '#b1b594',
        ),
      true,
    );
    add(H, fl, 'blooms', (o, j, i, x, y, z, s) =>
      set(
        o,
        j,
        x,
        y - 0.06,
        z,
        i * 1.7,
        s * 1.05,
        s * (0.85 + (i % 5) * 0.06),
        s * 1.05,
        pal[Math.round(f[i * 5 + 4] / 100)][i % 3],
      ),
    );
    add(K, list, 'cover', (o, j, i, x, y, z) =>
      set(o, j, x + Math.sin(i * 3.1) * 0.7, y - 0.03, z + Math.cos(i * 5.3) * 0.7, i, 1.15, 1, 1.15, '#c0bb9c'),
    );
  }
}

/** Long grass on every open bank along the ride: real blades, dry gold over green, so low sun shines through them. */
export function* grass(
  hill: Hill,
  track: Track,
  low: boolean,
  add: (g: { s0: number; s1: number; o: THREE.InstancedMesh; full: number }) => void,
): Generator {
  const r = rng(91),
    blades = new Mesher(),
    N = 11;
  for (let i = 0; i < N; i++) {
    const a = r() * 6.28,
      d = Math.sqrt(r()) * 0.33,
      x = Math.cos(a) * d,
      z = Math.sin(a) * d,
      h = 0.26 + r() * 0.34,
      w = 0.007 + r() * 0.006,
      q = r() * 6.28,
      lx = Math.cos(q),
      lz = Math.sin(q),
      bend = 0.05 + r() * 0.17,
      n: V3 = unit(lx * 0.5, 1, lz * 0.5),
      g = r();
    const at = (t: number, s: number): V3 => [
        x + lx * bend * t * t - lz * w * s * (1 - t * 0.55),
        h * t * (1 - 0.18 * t),
        z + lz * bend * t * t + lx * w * s * (1 - t * 0.55),
      ],
      col = (t: number): V3 => [
        0.1 + (0.33 + 0.14 * g) * t,
        0.1 + (0.27 + 0.07 * g) * t,
        0.045 + (0.13 + 0.05 * g) * t,
      ],
      i0 = blades.verts;
    for (const t of [0, 0.5]) for (const s of [-1, 1]) blades.v(at(t, s), n, col(t), 0, 0, 1, 0.3 + 0.7 * t);
    blades.v(at(1, 0), n, col(1), 0, 0, 1, 1);
    blades.idx.push(i0, i0 + 1, i0 + 3, i0, i0 + 3, i0 + 2, i0 + 2, i0 + 3, i0 + 4);
  }
  const geo = blades.build(),
    m = leafMat(0.09, true);
  // Where nothing else stands: draw houses and streets into a small map and keep off them.
  const K = 2,
    other = !!hill.meta.id,
    tilt = hill.meta.tilt ?? -0.17,
    X0 = -40,
    Z0 = other ? -110 : -170,
    W = (other ? 960 : 680) * K,
    H = (other ? 170 : 240) * K,
    c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = g.strokeStyle = '#fff';
  g.setTransform(K, 0, 0, K, -X0 * K, -Z0 * K);
  const head = hill.i16('bld_head'),
    bx = hill.i16('bld_xz'),
    k0 = hill.meta.bldK ?? 50;
  for (let b = 0, o = 0; b < head.length / 4; b++) {
    const n = head[b * 4];
    g.beginPath();
    for (let i = 0; i < n; i++) g.lineTo(bx[(o + i) * 2] / k0, bx[(o + i) * 2 + 1] / k0);
    g.closePath();
    g.lineWidth = 0.5;
    g.fill();
    g.stroke();
    o += n;
  }
  const rh = hill.i16('road_h'),
    rp = hill.i16('road_p');
  for (let i = 0, o = 0; i < rh.length; i += 3) {
    if (rh[i + 1] !== 1 && rh[i] >= 60) {
      g.beginPath();
      for (let j = 0; j < rh[i + 2]; j++) g.lineTo(rp[o + j * 2] / 10, rp[o + j * 2 + 1] / 10);
      g.lineWidth = rh[i] / 10 + 7.6;
      g.stroke();
    }
    o += rh[i + 2] * 2;
  }
  if (hill.meta.hall) {
    const [a, b] = hill.meta.hall,
      A = track.at(a - 1),
      B = track.at(b + 1);
    g.beginPath();
    g.moveTo(A.x, A.z);
    g.lineTo(B.x, B.z);
    g.lineWidth = 26;
    g.stroke();
  }
  const taken = g.getImageData(0, 0, W, H).data,
    free = (x: number, z: number) => {
      const i = Math.floor((x - X0) * K),
        j = Math.floor((z - Z0) * K);
      return i >= 0 && j >= 0 && i < W && j < H && !taken[(j * W + i) * 4 + 3];
    };
  yield;
  const xz = hill.i16('ter_xz'),
    y = hill.i16('ter_y'),
    idx = hill.u16('ter_i'),
    cells = new Map<number, number[]>(),
    loc = { s: 0, d: 0, tx: 1, tz: 0, hw: 0 },
    [c0, c1] = hill.meta.crooked,
    walk = hill.meta.walk;
  for (const [key, a, len] of hill.meta.chunks) {
    if (key[0] !== 'n') continue;
    for (let i = a; i < a + len; i += 3) {
      if (full()) yield;
      const p = [0, 1, 2].map((k) => {
          const v = idx[i + k];
          return [xz[v * 2] / 12, y[v] / 100, xz[v * 2 + 1] / 12];
        }),
        [A, B, C0] = p,
        mx = (A[0] + B[0] + C0[0]) / 3,
        mz = (A[2] + B[2] + C0[2]) / 3;
      if (mx < -30 || mx > (other ? 900 : 610) || Math.abs(mz - mx * tilt) > (other ? 32 : 46)) continue;
      const area = Math.abs((B[0] - A[0]) * (C0[2] - A[2]) - (C0[0] - A[0]) * (B[2] - A[2])) / 2,
        want = area * (low ? 1.8 : 6.2),
        k = Math.floor(want + r()),
        hint = k ? track.locateGlobal(mx, mz).s : 0;
      for (let j = 0; j < k; j++) {
        let u = r(),
          v = r();
        if (u + v > 1) {
          u = 1 - u;
          v = 1 - v;
        }
        const x = A[0] + (B[0] - A[0]) * u + (C0[0] - A[0]) * v,
          z = A[2] + (B[2] - A[2]) * u + (C0[2] - A[2]) * v;
        if (!free(x, z)) continue;
        if (!other && x > 6 && x < 138 && Math.abs(z + x * 0.1737) < 12.2) continue;
        track.locate(x, z, hint, loc);
        const off = Math.abs(loc.d);
        if (!(loc.s > c0 && loc.s < c1) && off < loc.hw + walk + 0.35) continue;
        if (off > 16 && r() < 0.55) continue;
        const s = Math.floor(loc.s / 24);
        (cells.get(s) ?? cells.set(s, []).get(s)!).push(x, A[1] + (B[1] - A[1]) * u + (C0[1] - A[1]) * v, z);
      }
    }
  }
  const tone = ['#e6dcc4', '#d9c79f', '#cdd3ac', '#a9b98a', '#d6c096', '#8fa275'];
  let total = 0;
  for (const [s, l] of cells) {
    if (full()) yield;
    const n = l.length / 3,
      o = new THREE.InstancedMesh(geo, m, n);
    for (let i = 0; i < n; i++) {
      const j = (i * 7919) % n,
        x = l[i * 3],
        z = l[i * 3 + 2],
        patch = Math.sin(x * 0.31) + Math.sin(z * 0.47 + x * 0.13),
        k = 0.75 + r() * 0.7 + patch * 0.12;
      set(
        o,
        n % 7919 ? j : i,
        x,
        l[i * 3 + 1] - 0.03,
        z,
        r() * 6.28,
        k,
        k,
        k,
        tone[Math.floor(Math.max(0, Math.min(5.99, 2.6 + patch * 1.3 + r() * 1.6)))],
      );
    }
    o.computeBoundingSphere();
    o.name = `grass-${s}`;
    add({ s0: s * 24, s1: s * 24 + 24, o, full: n });
    total += n;
  }
  if (location.search.includes('debug')) console.log('grass clumps', total);
}
