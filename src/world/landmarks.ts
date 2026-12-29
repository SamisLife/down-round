// Landmarks, at their real positions and heights (metres). Origin is Hyde & Lombard; +x east, +z south.
import * as THREE from 'three';
import { L, Mesher, plain, scaleC } from './geo.ts';
import { label } from './textures.ts';
import { mat } from './material.ts';

type P = [number, number, number];

function coit(m: Mesher, x: number, y: number, z: number) {
  const c = '#f3ead8';
  m.box(x, y + 3, z, 22, 12, 22, scaleC(c, 0.92));
  m.box(x, y + 9.6, z, 17, 3, 17, c);
  // Fluted shaft: alternate light and dark ribs read as fluting from a kilometre away.
  const n = 20;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2,
      b = ((i + 1) / n) * Math.PI * 2,
      r0 = 6.1,
      r1 = 5.3;
    const q = (t: number, r: number, h: number): P => [x + Math.cos(t) * r, y + h, z - Math.sin(t) * r];
    m.quad(q(a, r0, 9), q(b, r0, 9), q(b, r1, 53), q(a, r1, 53), scaleC(c, i % 2 ? 1 : 0.8));
  }
  m.tube([x, y + 53, z], [x, y + 54.5, z], 6.4, 6.4, c, 20);
  m.tube([x, y + 54.5, z], [x, y + 61, z], 4.6, 4.6, scaleC('#8d8778', 0.8), 16);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    m.tube(
      [x + Math.cos(a) * 5.8, y + 54.5, z + Math.sin(a) * 5.8],
      [x + Math.cos(a) * 5.8, y + 61, z + Math.sin(a) * 5.8],
      0.75,
      0.75,
      c,
      5,
      false,
    );
  }
  m.tube([x, y + 61, z], [x, y + 64, z], 6.3, 5.9, c, 20);
}
function pyramid(m: Mesher, x: number, y: number, z: number) {
  const a = 0.165,
    H = 212,
    W = 26,
    c = '#efeae0';
  const R = (u: number, v: number, h: number): P => [
    x + u * Math.cos(a) - v * Math.sin(a),
    y + h,
    z + u * Math.sin(a) + v * Math.cos(a),
  ];
  const w = (h: number) => W * (1 - h / 262);
  // Rows of windows as thin bands, then the louvred spire.
  for (let h = 6; h < H; h += 8.6) {
    const t = Math.min(h + 8.6, H);
    for (const [lo, hi, col] of [
      [h, h + 4.4, '#66788a'],
      [h + 4.4, t, c],
    ] as const) {
      const p = w(lo),
        q = w(hi);
      const b = [
        [-1, 1],
        [1, 1],
        [1, -1],
        [-1, -1],
      ];
      for (let i = 0; i < 4; i++) {
        const [u0, v0] = b[i],
          [u1, v1] = b[(i + 1) % 4];
        m.quad(R(u0 * p, v0 * p, lo), R(u1 * p, v1 * p, lo), R(u1 * q, v1 * q, hi), R(u0 * q, v0 * q, hi), col);
      }
    }
  }
  {
    const p = w(H);
    const b = [
      [-1, 1],
      [1, 1],
      [1, -1],
      [-1, -1],
    ];
    for (let i = 0; i < 4; i++) {
      const [u0, v0] = b[i],
        [u1, v1] = b[(i + 1) % 4];
      m.tri(R(u0 * p, v0 * p, H), R(u1 * p, v1 * p, H), R(0, 0, 262), '#d9d6d0');
    }
  }
  // The two "wings" that hold the lifts and stairs.
  for (const s of [-1, 1]) {
    const x0 = s * (w(118) - 1),
      t = 3.4;
    const f = (v: number): [P, P, P] => [R(x0, v, 112), R(s * (w(112) + 6.5), v, 150), R(s * w(208), v, 210)];
    const [A, B, C] = f(t),
      [D, E, F] = f(-t);
    if (s > 0) {
      m.tri(A, B, C, c);
      m.tri(D, F, E, c);
      m.quad(B, E, F, C, c);
      m.quad(A, D, E, B, c);
    } else {
      m.tri(A, C, B, c);
      m.tri(D, E, F, c);
      m.quad(B, C, F, E, c);
      m.quad(A, B, E, D, c);
    }
  }
}
function suspension(
  m: Mesher,
  a: P,
  b: P,
  o: { col: string; top: number; deck: number; back: number; wide: number; leg: number; deco: boolean },
) {
  const d = new THREE.Vector3(b[0] - a[0], 0, b[2] - a[2]),
    L = d.length();
  d.normalize();
  const s = new THREE.Vector3(-d.z, 0, d.x),
    dark = scaleC(o.col, 0.8);
  const at = (t: number, side: number, h: number): P => [a[0] + d.x * t + s.x * side, h, a[2] + d.z * t + s.z * side];
  const rot = Math.atan2(-d.z, d.x),
    M = new THREE.Matrix4();
  for (const t of [0, L]) {
    for (const side of [-1, 1])
      for (let k = 0; k < 4; k++) {
        const h0 = -4 + ((o.top + 4) * k) / 4,
          h1 = -4 + ((o.top + 4) * (k + 1)) / 4,
          w = o.leg * (1 - k * 0.15);
        const c = at(t, side * o.wide, (h0 + h1) / 2);
        m.at(M.makeRotationY(rot).setPosition(...c));
        m.box(0, 0, 0, w, h1 - h0, w * 0.75, k % 2 ? o.col : dark);
      }
    for (const h of o.deco ? [0.44, 0.62, 0.8, 0.97] : [0.5, 0.75, 0.97]) {
      m.at(M.makeRotationY(rot).setPosition(...at(t, 0, o.top * h)));
      m.box(0, 0, 0, o.leg * 0.7, o.top * 0.045, o.wide * 2, o.col);
    }
  }
  m.at(null);
  const beam = (
    t0: number,
    t1: number,
    side: number,
    h0: number,
    h1: number,
    th: number,
    w: number,
    col: string | [number, number, number],
  ) => {
    const A = at(t0, side - w, h0),
      B = at(t1, side - w, h1),
      C = at(t1, side + w, h1),
      D = at(t0, side + w, h0);
    const up = (p: P): P => [p[0], p[1] + th, p[2]];
    m.quad(D, C, up(C), up(D), col as string);
    m.quad(B, A, up(A), up(B), col as string);
    m.quad(up(D), up(C), up(B), up(A), col as string);
    m.quad(A, B, C, D, col as string);
  };
  beam(-o.back, L + o.back, 0, o.deck, o.deck, 8, o.wide, dark as [number, number, number]);
  const N = 30,
    sag = (t: number) => {
      if (t < 0) return o.deck + (o.top - o.deck) * (1 + t / o.back) ** 1.25;
      if (t > L) return o.deck + (o.top - o.deck) * (1 - (t - L) / o.back) ** 1.25;
      const u = (t / L) * 2 - 1;
      return o.deck + 12 + (o.top - o.deck - 12) * u * u;
    };
  for (const side of [-1, 1])
    for (let i = 0; i < N; i++) {
      const T = L + 2 * o.back,
        t0 = -o.back + (T * i) / N,
        t1 = -o.back + (T * (i + 1)) / N;
      beam(t0, t1, side * o.wide, sag(t0), sag(t1), 3.4, 1.3, o.col);
      if (i) beam(t0 - 0.8, t0 + 0.8, side * o.wide, o.deck, o.deck, Math.max(1, sag(t0) - o.deck), 0.5, o.col);
    }
}

export function landmarks(): THREE.Object3D {
  const m = new Mesher();
  coit(m, 1213, 83, -41);
  pyramid(m, 1478, 5, 748);
  // Salesforce Tower: tapered, rounded crown.
  for (const [h0, h1, r0, r1] of [
    [0, 190, 27, 26],
    [190, 260, 26, 23],
    [260, 300, 23, 18],
    [300, 326, 18, 11],
  ] as const)
    m.tube([1990, h0, 1346], [1990, h1, 1346], r0, r1, h0 > 250 ? '#cfd8dc' : '#a9bcc6', 14);
  // Saints Peter and Paul, the white church on Washington Square, straight down the street to the right.
  {
    const x = 818,
      z = 41,
      y = 22,
      c = '#f4efe4';
    m.box(x, y + 11, z, 46, 24, 22, c);
    for (const s of [-1, 1]) {
      m.box(x + 21, y + 17, z + s * 9, 9, 36, 8.5, c);
      m.box(x + 21, y + 36.5, z + s * 9, 7, 5, 6.5, scaleC(c, 0.8));
      m.tube([x + 21, y + 39, z + s * 9], [x + 21, y + 58, z + s * 9], 4.2, 0.2, '#d8d2c6', 8);
    }
  }
  suspension(m, [-5122, 0, -1350], [-5249, 0, -2624], {
    col: '#a8391f',
    top: 227,
    deck: 67,
    back: 343,
    wide: 14,
    leg: 14,
    deco: true,
  });
  suspension(m, [2830, 0, 650], [3390, 0, 170], {
    col: '#9aa6ac',
    top: 158,
    deck: 58,
    back: 350,
    wide: 11,
    leg: 9,
    deco: false,
  });
  {
    // Alcatraz: smaller than the elevation grid, so it is modelled by hand.
    const x = -296,
      z = -2742;
    m.at(new THREE.Matrix4().makeRotationY(0.75).setPosition(x, 0, z));
    m.box(0, 8, 0, 480, 20, 170, '#8c8a72', [0.8, 0.72]);
    m.box(10, 23, 0, 330, 14, 100, '#7f8a62', [0.8, 0.7]);
    m.box(10, 38, 0, 150, 17, 38, '#e4dcc8');
    m.box(-130, 26, 10, 60, 14, 26, '#d9cfb8');
    m.tube([105, 30, 0], [105, 64, 0], 4, 3, '#f0ebdf', 8);
    m.tube([-150, 26, -20], [-150, 52, -20], 6, 6, '#b9b4a6', 8);
    m.at(null);
  }
  const mesh = new THREE.Mesh(m.build(), mat({ haze: 0.5 }));
  mesh.name = 'landmarks';
  mesh.frustumCulled = false;
  return mesh;
}

/** Powell-Hyde cable car. */
export function cableCar(): THREE.Group {
  const g = new THREE.Group(),
    m = new Mesher().use(L.NONE, 0.28),
    red = '#5e1019',
    cream = '#d9c9a2',
    blue = '#142a44',
    gold = '#b98a35',
    wood = '#7a4a28';
  m.box(0, 0.72, 0, 2.3, 0.42, 8.3, red);
  m.box(0, 0.48, 0, 1.9, 0.2, 7.4, '#2a2624');
  m.box(0, 1.35, 1.75, 2.25, 0.85, 4.4, red);
  m.box(0, 1.78, 1.75, 2.3, 0.09, 4.45, gold);
  m.box(0, 2.2, 1.75, 2.1, 0.8, 4.3, '#10181d');
  for (let i = 0; i <= 6; i++) for (const s of [-1, 1]) m.box(s * 1.08, 2.2, -0.42 + i * 0.72, 0.1, 0.85, 0.12, cream);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++)
      m.tube([s * 1.08, 0.9, -0.75 - i * 1.05], [s * 1.08, 2.7, -0.75 - i * 1.05], 0.045, 0.045, gold, 5, false);
    m.box(s * 0.62, 1.15, -2.2, 0.5, 0.12, 3.2, wood);
    m.box(s * 0.36, 1.45, -2.2, 0.08, 0.6, 3.2, wood);
    m.box(s * 1.25, 0.45, 0, 0.35, 0.08, 7.6, wood);
  }
  m.box(0, 2.78, 0, 2.5, 0.2, 8.5, cream);
  m.box(0, 3.02, 0, 1.5, 0.32, 7.2, blue, [0.9, 0.97]);
  m.box(0, 3.22, 0, 1.7, 0.08, 7.5, cream);
  m.box(0, 1.35, -4.05, 2.2, 0.9, 0.12, red);
  m.tube([0, 1.4, -4.12], [0, 1.4, -4.22], 0.19, 0.17, '#fff6d8', 10);
  g.add(new THREE.Mesh(m.build(), mat()));
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(3.6, 0.36),
    mat({
      map: label('POWELL & HYDE STS.', { bg: '#5e1019', fg: '#e3c06f', w: 1024, h: 102, size: 80 }),
      double: true,
    }),
  );
  for (const s of [-1, 1]) {
    const c = sign.clone();
    c.position.set(s * 1.145, 1.38, 1.75);
    c.rotation.y = (s * Math.PI) / 2;
    g.add(c);
  }
  plain(sign.geometry, 0.35);
  return g;
}

/** What you see from Potrero Hill: downtown to the left, the shipyard and the bay ahead, the power station stack to the right. */
export function landmarks20(): THREE.Object3D {
  const m = new Mesher(),
    white = '#d8dcdc',
    at = (x: number, y: number, z: number, a = 0) => m.at(new THREE.Matrix4().makeRotationY(a).setPosition(x, y, z));
  for (const [h0, h1, r0, r1] of [
    [0, 190, 27, 26],
    [190, 260, 26, 23],
    [260, 300, 23, 18],
    [300, 326, 18, 11],
  ] as const)
    m.tube([-222, h0, -3291], [-222, h1, -3291], r0, r1, h0 > 250 ? '#cfd8dc' : '#a9bcc6', 14);
  pyramid(m, -741, 5, -3890);
  suspension(m, [608, 0, -3995], [1169, 0, -4474], {
    col: '#9aa6ac',
    top: 158,
    deck: 58,
    back: 350,
    wide: 11,
    leg: 9,
    deco: false,
  });
  {
    const x = 588,
      z = -871;
    m.tube([x, 2, z], [x, 26, z], 74, 82, '#e6e8e8', 28);
    m.tube([x, 26, z], [x, 40, z], 82, 40, '#cfd4d6', 28);
  } // the arena
  {
    const x = 1062,
      z = 372;
    m.tube([x, 0, z], [x, 91, z], 5.4, 3.6, '#b8a999', 16);
    for (const h of [72, 78, 84]) m.tube([x, h, z], [x, h + 2.4, z], 4.3, 4.2, '#8f4a3c', 16);
  } // the stack of the old Potrero power station
  // Shipyard cranes at Pier 70.
  for (const [x, z, a, h] of [
    [905, -372, 0.4, 40],
    [985, -330, 2.2, 46],
    [940, -446, 1.1, 36],
  ] as const) {
    at(x, 2, z, a);
    const c = '#b9b08d';
    for (const sx of [-5, 5])
      for (const sz of [-5, 5]) m.tube([sx, 0, sz], [sx * 0.45, h * 0.62, sz * 0.45], 0.55, 0.45, c, 5, false);
    m.box(0, h * 0.64, 0, 7, 4.5, 8, '#7d8a8e');
    m.tube([0, h * 0.7, 2], [0, h * 1.25, -26], 0.8, 0.4, c, 5, false);
    m.tube([0, h * 0.66, 0], [0, h * 0.98, 3], 0.5, 0.4, c, 5, false);
    m.tube([0, h * 0.98, 3], [0, h * 1.25, -26], 0.12, 0.12, '#5b5f60', 3, false);
    m.at(null);
  }
  // The white cranes of the Port of Oakland, across the water.
  for (let i = 0; i < 9; i++) {
    at(6200 + (i % 3) * 210, 0, -3300 - i * 260, 0.3);
    for (const s of [-18, 18]) for (const q of [-14, 14]) m.box(q, 34, s, 5, 68, 5, white);
    m.box(0, 66, -20, 8, 6, 120, white);
    m.box(0, 88, 12, 6, 44, 6, white);
    m.at(null);
  }
  const mesh = new THREE.Mesh(m.build(), mat({ haze: 0.6 }));
  mesh.name = 'landmarks';
  mesh.frustumCulled = false;
  return mesh;
}
