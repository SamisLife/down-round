// Docker's whale, life size, or near enough: moulded in fibreglass, on a trolley, with a morning's containers strapped to its back.
// It takes up exactly the room of a car, and the top of the containers is as high as a car's roof, because that is what the physics believes is there.
import * as THREE from 'three';
import { L, Mesher } from './geo.ts';
import { skin, type Egg } from './blob.ts';

type V3 = readonly [number, number, number];
export interface Whale {
  body: THREE.BufferGeometry;
  tail: THREE.BufferGeometry;
  load: THREE.BufferGeometry;
  plates: THREE.BufferGeometry;
  stuck: THREE.BufferGeometry;
  lamps: THREE.BufferGeometry;
}
/** Where the tail is hinged. */
export const HINGE: V3 = [0, 0.8, 1.42];
const BLUE = '#1b7fe0',
  DEEP = '#1462b8',
  WHITE = '#eef3f7';
const egg = (x: number, y: number, z: number, a: number, b: number, c: number, col: string, lean = 0): Egg => ({
    p: [x, y, z],
    r: [a, b, c],
    c: col,
    lean,
  }),
  both = (f: (s: number) => Egg[]) => [...f(-1), ...f(1)];
function ball(m: Mesher, x: number, y: number, z: number, a: number, b: number, c: number, col: string) {
  const k = new THREE.Color(col),
    v: V3 = [k.r, k.g, k.b];
  m.geometry(new THREE.SphereGeometry(1, 16, 12).scale(a, b, c).translate(x, y, z), () => v);
}

/** One steel box: ribbed sides, a frame, and doors on the back. */
function crate(m: Mesher, x: number, y: number, z: number, w: number, h: number, d: number, col: string) {
  const dark = '#' + new THREE.Color(col).multiplyScalar(0.62).getHexString();
  m.use(L.NONE, 0.48, 0.15);
  m.box(x, y + h / 2, z, w - 0.03, h - 0.03, d - 0.03, dark);
  for (const s of [-1, 1]) {
    for (let i = 0, n = Math.round(w / 0.085); i < n; i++)
      m.box(
        x - w / 2 + 0.06 + (i * (w - 0.12)) / (n - 1),
        y + h / 2,
        z + s * (d / 2 - 0.008),
        0.04,
        h - 0.07,
        0.018,
        col,
      );
    for (let i = 0; i < 5; i++)
      m.box(x + s * (w / 2 - 0.008), y + h / 2, z - d / 2 + 0.07 + (i * (d - 0.14)) / 4, 0.018, h - 0.07, 0.05, col);
  }
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      m.box(x + sx * (w / 2 - 0.016), y + h / 2, z + sz * (d / 2 - 0.016), 0.036, h, 0.036, col);
  for (const yy of [y + 0.015, y + h - 0.015]) {
    for (const s of [-1, 1]) {
      m.box(x, yy, z + s * (d / 2 - 0.014), w, 0.03, 0.034, col);
      m.box(x + s * (w / 2 - 0.014), yy, z, 0.034, 0.03, d, col);
    }
  }
}

export function* whale(): Generator<unknown, Whale> {
  const m = new Mesher().use(L.NONE, 0.26); // glossy gelcoat
  yield* skin(
    m,
    [
      egg(0, 0.62, -1.12, 0.84, 0.44, 0.94, BLUE),
      egg(0, 0.6, -0.1, 0.86, 0.4, 1.35, BLUE),
      egg(0, 0.62, 0.95, 0.66, 0.32, 0.86, BLUE),
      egg(0, 0.72, 1.45, 0.36, 0.22, 0.42, BLUE),
      egg(0, 0.4, -0.95, 0.72, 0.24, 0.98, WHITE),
      egg(0, 0.38, 0.2, 0.66, 0.2, 1.2, WHITE),
      ...both((s) => [egg(s * 0.8, 0.42, -0.62, 0.16, 0.09, 0.4, DEEP, -0.35)]),
    ],
    0.075,
    0.16,
  );
  yield;
  // Eyes, a smile and a blowhole.
  for (const s of [-1, 1]) {
    m.use(L.NONE, 0.12);
    ball(m, s * 0.7, 0.76, -1.6, 0.075, 0.085, 0.075, '#ffffff');
    ball(m, s * 0.745, 0.765, -1.645, 0.045, 0.055, 0.045, '#0b0f16');
    ball(m, s * 0.775, 0.79, -1.675, 0.014, 0.016, 0.014, '#ffffff');
  }
  m.use(L.NONE, 0.5);
  {
    const skinned = new THREE.Mesh(m.build(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })),
      ray = new THREE.Raycaster();
    let p: V3 | null = null;
    for (let i = 0; i <= 14; i++) {
      const a = -1.15 + (i / 14) * 2.3,
        y = 0.5 + 0.1 * (Math.abs(a) / 1.15) ** 2,
        dir = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
      ray.set(new THREE.Vector3(0, y, -1.12).addScaledVector(dir, -2), dir);
      const hit = ray.intersectObject(skinned)[0]?.point;
      if (!hit) {
        p = null;
        continue;
      }
      const q: V3 = [hit.x, hit.y, hit.z];
      if (p) m.tube(p, q, 0.022, 0.022, '#0d3c72', 6);
      p = q;
    }
  }
  m.tube([0, 1.0, -1.28], [0, 1.075, -1.28], 0.07, 0.055, DEEP, 12);
  // The trolley.
  m.use(L.NONE, 0.5, 0.5);
  m.box(0, 0.24, 0.05, 1.5, 0.08, 3.7, '#2a2f36');
  for (const z of [-1.35, 1.35]) {
    m.tube([-0.8, 0.19, z], [0.8, 0.19, z], 0.03, 0.03, '#8b9096', 8);
    for (const s of [-1, 1]) {
      m.use(L.NONE, 0.75);
      m.tube([s * 0.7, 0.19, z], [s * 0.84, 0.19, z], 0.19, 0.19, '#17191c', 20);
      m.use(L.NONE, 0.35, 0.8);
      m.tube([s * 0.835, 0.19, z], [s * 0.85, 0.19, z], 0.1, 0.09, '#a9afb5', 14);
    }
  }
  m.use(L.NONE, 0.5, 0.4);
  for (const s of [-1, 1]) m.box(s * 0.875, 0.42, 0.42, 0.02, 0.36, 1.86, '#e6eaee');
  m.box(0, 0.42, 2.1, 1.62, 0.36, 0.03, '#15181d');
  for (const s of [-1, 1]) {
    m.box(s * 0.7, 0.3, 1.98, 0.05, 0.06, 0.26, '#2a2f36');
    m.box(s * 0.8, 0.36, 0.42, 0.14, 0.05, 1.5, '#2a2f36');
  }
  yield;
  const t = new Mesher().use(L.NONE, 0.26);
  yield* skin(
    t,
    [
      egg(0, 0.02, 0.1, 0.26, 0.16, 0.34, BLUE),
      egg(0, 0.17, 0.36, 0.17, 0.13, 0.27, BLUE, -0.6),
      ...both((s) => [
        egg(s * 0.24, 0.36, 0.52, 0.27, 0.055, 0.17, BLUE, -0.35),
        egg(s * 0.5, 0.42, 0.6, 0.22, 0.045, 0.12, DEEP, -0.35),
      ]),
    ],
    0.048,
    0.1,
  );
  // Two tiers of containers, wide side to the road behind, the way the logo stacks them.
  const c = new Mesher(),
    W = 1.24,
    H = 0.27,
    D = 0.52,
    y0 = 0.91;
  c.use(L.NONE, 0.6, 0.3);
  c.box(0, y0 - 0.03, 0.0, 1.3, 0.06, 2.28, '#2a2f36');
  const low = ['#2f95ea', '#e9eef2', '#1d63c9', '#58b4f2'],
    top = ['#58b4f2', '#1d63c9', '#e9eef2'];
  for (let i = 0; i < 4; i++) crate(c, 0, y0, -0.84 + i * 0.56, W, H, D, low[i]);
  for (let i = 0; i < 3; i++) crate(c, 0, y0 + H, -0.28 + i * 0.56, W, H, D, top[i]);
  yield;
  c.use(L.NONE, 0.7);
  for (const z of [-0.1, 0.65]) {
    c.box(0, y0 + 2 * H + 0.004, z, W + 0.03, 0.008, 0.045, '#f2a31b');
    for (const s of [-1, 1]) c.box(s * (W / 2 + 0.012), y0 + H, z, 0.008, 2 * H, 0.045, '#f2a31b');
  } // ratchet straps
  // Painted: the name on both flanks (upper half of the picture), the excuse on the back (lower half).
  const p = new Mesher().use(L.NONE, 0.45),
    hi = [0, 0.5, 1, 0.5, 1, 1, 0, 1],
    lo = [0, 0, 1, 0, 1, 0.5, 0, 0.5];
  for (const s of [-1, 1]) {
    const x = s * 0.888;
    p.quad(
      [x, 0.255, 0.42 + 0.9 * s],
      [x, 0.255, 0.42 - 0.9 * s],
      [x, 0.585, 0.42 - 0.9 * s],
      [x, 0.585, 0.42 + 0.9 * s],
      '#fff',
      hi,
    );
  }
  p.quad([-0.79, 0.26, 2.118], [0.79, 0.26, 2.118], [0.79, 0.58, 2.118], [-0.79, 0.58, 2.118], '#fff', lo);
  {
    const z = 1.112,
      y = y0 + H + 0.03;
    p.quad([-0.52, y, z], [0.52, y, z], [0.52, y + 0.21, z], [-0.52, y + 0.21, z], '#fff', hi);
  }
  // For the pair that cannot move: a sign saying why.
  const q = new Mesher().use(L.NONE, 0.5);
  const Y = y0 + 2 * H;
  for (const s of [-1, 1]) q.tube([s * 0.5, Y, 0.86], [s * 0.5, Y + 0.12, 0.86], 0.02, 0.02, '#fff', 6);
  q.quad(
    [-0.86, Y + 0.1, 0.9],
    [0.86, Y + 0.1, 0.9],
    [0.86, Y + 0.62, 0.9],
    [-0.86, Y + 0.62, 0.9],
    '#fff',
    [0, 0, 1, 0, 1, 1, 0, 1],
  );
  q.quad(
    [0.86, Y + 0.1, 0.88],
    [-0.86, Y + 0.1, 0.88],
    [-0.86, Y + 0.62, 0.88],
    [0.86, Y + 0.62, 0.88],
    '#fff',
    [0, 0, 1, 0, 1, 1, 0, 1],
  );
  const b = new Mesher();
  for (const x of [-0.72, 0.72]) b.box(x, 0.665, 2.1, 0.2, 0.09, 0.05, '#ffffff');
  return { body: m.build(), tail: t.build(), load: c.build(), plates: p.build(), stuck: q.build(), lamps: b.build() };
}
