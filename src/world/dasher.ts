// A delivery rider on a scooter: a real body in a jacket and helmet, and a moped with a food bag on its rack.
// The rider is posed twice, upright and flat over the bars, and each one on the street sits anywhere in between.
import * as THREE from 'three';
import { folk } from '../rider.ts';
import { loft } from './cars.ts';
import { L, Mesher, rgb } from './geo.ts';
import { COMMON, defs, shared } from './material.ts';

type V3 = readonly [number, number, number];
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  M = () => new THREE.Matrix4();
/** The bag, shared with the pictures printed on it: half width, bottom, top, front, back. */
export const BAG = { w: 0.275, y0: 0.775, y1: 1.265, z0: 0.47, z1: 0.95 };

// ---------- the scooter: front is -z, wheels stand on y = 0, bodywork takes the instance colour ----------
/** Closed rounded sections skinned along a line. Each: where, half width, half height, how square (2 round, 5 boxy). */
function pod(
  m: Mesher,
  at: [z: number, y: number, w: number, h: number, sq?: number][],
  c: string,
  r: number,
  tint = 0,
  metal = 0,
) {
  const N = 20,
    rows = at.map(([z, y, w, h, sq = 2.6]) =>
      Array.from({ length: N + 1 }, (_, j): V3 => {
        const a = -Math.PI / 2 + (j / N) * Math.PI * 2, // from underneath, up the right side and over
          ca = Math.cos(a),
          sa = Math.sin(a);
        return [w * Math.sign(ca) * Math.abs(ca) ** (2 / sq), y + h * Math.sign(sa) * Math.abs(sa) ** (2 / sq), z];
      }),
    );
  loft(
    m,
    rows,
    () => ({ c, r, t: tint, m: metal }),
    (p) => Math.min(1, 0.45 + p[1] * 0.8),
  );
}
function ball(m: Mesher, x: number, y: number, z: number, a: number, b: number, d: number, c: string, n = 14) {
  const k = rgb(c);
  m.geometry(new THREE.SphereGeometry(1, n, Math.round(n * 0.7)).scale(a, b, d).translate(x, y, z), () => k);
}
function wheel(m: Mesher, z: number) {
  const R = 0.232;
  m.use(L.NONE, 0.9);
  m.geometry(new THREE.TorusGeometry(R - 0.05, 0.05, 9, 26).rotateY(Math.PI / 2).translate(0, R, z), () => [
    0.017, 0.017, 0.018,
  ]);
  m.use(L.NONE, 0.3, 0.85); // pressed steel rims: dished, so it does not show that they are not turning
  for (const s of [-1, 1]) {
    m.tube([s * 0.01, R, z], [s * 0.034, R, z], 0.14, 0.128, '#9da2a6', 22);
    m.tube([s * 0.03, R, z], [s * 0.046, R, z], 0.07, 0.05, '#c3c7ca', 14);
  }
  m.use(L.NONE, 0.4, 0.5);
  m.tube([-0.075, R, z], [0.075, R, z], 0.018, 0.018, '#2b2d30', 8);
}
export function moped() {
  const m = new Mesher(),
    black = '#131416',
    F = -0.66,
    B = 0.6;
  wheel(m, F);
  wheel(m, B);
  // Rear bodywork: narrow at the knees, full over the engine, tucked up at the tail.
  pod(
    m,
    [
      [0.1, 0.5, 0.02, 0.05],
      [0.115, 0.5, 0.1, 0.17],
      [0.17, 0.5, 0.135, 0.2, 3],
      [0.32, 0.52, 0.178, 0.205, 3],
      [0.5, 0.55, 0.19, 0.185, 3],
      [0.66, 0.59, 0.165, 0.145],
      [0.79, 0.625, 0.115, 0.1],
      [0.845, 0.64, 0.02, 0.03],
    ],
    '#ffffff',
    0.2,
    1,
  );
  m.use(L.NONE, 0.6);
  m.tintNow = 0;
  for (const s of [-1, 1]) m.box(s * 0.184, 0.5, 0.42, 0.014, 0.012, 0.42, black);
  // Seat: a long pad with a step in it.
  pod(
    m,
    [
      [-0.03, 0.735, 0.02, 0.015],
      [0.0, 0.738, 0.09, 0.038],
      [0.1, 0.742, 0.13, 0.045, 3],
      [0.3, 0.745, 0.15, 0.05, 3],
      [0.42, 0.756, 0.155, 0.056, 3],
      [0.56, 0.765, 0.13, 0.046, 3],
      [0.6, 0.76, 0.02, 0.02],
    ],
    '#17181a',
    0.62,
  );
  // Floor, with rubber strips, and the tunnel under it.
  m.use(L.NONE, 0.55);
  m.box(0, 0.3, -0.13, 0.36, 0.06, 0.52, '#1d1f22', [0.94, 1]);
  m.use(L.NONE, 0.9);
  for (const x of [-0.13, -0.065, 0.065, 0.13]) m.box(x, 0.334, -0.13, 0.028, 0.01, 0.46, '#0c0c0d');
  // Leg shield: a curved panel, swept back at its edges and leaning with the steering head.
  {
    const rows: V3[][] = [],
      N = 9;
    for (const [y, w, z, k] of [
      [0.27, 0.12, -0.36, 0.02],
      [0.31, 0.175, -0.375, 0.045],
      [0.42, 0.205, -0.41, 0.055],
      [0.6, 0.212, -0.435, 0.06],
      [0.76, 0.2, -0.43, 0.06],
      [0.88, 0.15, -0.415, 0.055],
      [0.94, 0.08, -0.405, 0.04],
      [0.955, 0.02, -0.4, 0.01],
    ]) {
      const ring: V3[] = [];
      for (let j = 0; j <= N; j++) {
        const x = w * Math.cos((j / N) * Math.PI);
        ring.push([x, y, z - k * 0.5 + 1.9 * x * x]);
      }
      for (let j = 0; j <= N; j++) {
        const x = -w * Math.cos((j / N) * Math.PI) * 0.97;
        ring.push([x, y, z + k * 0.5 + 1.75 * x * x]);
      }
      ring.push(ring[0]);
      rows.push(ring);
    }
    loft(
      m,
      rows,
      (_, j) => (j <= N ? { c: '#ffffff', r: 0.2, t: 1 } : { c: '#26282b', r: 0.55 }),
      (p) => Math.min(1, 0.5 + p[1] * 0.6),
    );
  }
  m.tintNow = 0;
  m.use(L.NONE, 0.25, 0.8);
  m.box(0, 0.7, -0.485, 0.05, 0.1, 0.012, '#c9cdd0');
  // Front mudguard, following the wheel.
  {
    const rows: V3[][] = [];
    for (let i = 0; i <= 9; i++) {
      const a = 0.35 + (i / 9) * 2.15, // from behind the wheel, over the top, to the front
        R = 0.262,
        w = 0.062 * Math.sin(0.35 + (i / 9) * 2.4) ** 0.5;
      rows.push(
        Array.from({ length: 9 }, (_, j): V3 => {
          const b = (j / 8) * Math.PI,
            r = R + 0.03 * Math.sin(b);
          return [-w * Math.cos(b), 0.232 + r * Math.sin(a), F + r * Math.cos(a)];
        }),
      );
    }
    loft(
      m,
      rows,
      () => ({ c: '#ffffff', r: 0.2, t: 1 }),
      () => 0.8,
    );
  }
  m.tintNow = 0;
  m.use(L.NONE, 0.3, 0.8);
  for (const s of [-1, 1]) m.tube([s * 0.07, 0.232, F], [s * 0.05, 0.56, -0.5], 0.017, 0.02, '#a4a8ab', 8);
  // Steering head, headlamp, dials, bars, levers and mirrors.
  pod(
    m,
    [
      [-0.53, 0.985, 0.03, 0.03],
      [-0.515, 0.985, 0.075, 0.066],
      [-0.45, 0.995, 0.105, 0.078],
      [-0.36, 1.005, 0.11, 0.062],
      [-0.3, 1.005, 0.07, 0.035],
      [-0.29, 1.005, 0.01, 0.01],
    ],
    '#ffffff',
    0.2,
    1,
  );
  m.tintNow = 0;
  m.use(L.NONE, 0.25, 0.9);
  m.tube([0, 0.985, -0.515], [0, 0.985, -0.54], 0.066, 0.06, '#d0d4d6', 18);
  m.use(L.NONE, 0.05);
  m.tube([0, 0.985, -0.53], [0, 0.985, -0.548], 0.054, 0.046, '#f6f1df', 18);
  m.use(L.NONE, 0.12);
  m.box(0, 1.068, -0.385, 0.1, 0.01, 0.07, '#0a0c0e');
  m.use(L.NONE, 0.4, 0.4);
  for (const s of [-1, 1]) {
    m.tube([s * 0.08, 1.0, -0.4], [s * 0.2, 1.025, -0.41], 0.015, 0.014, black, 8);
    m.tube([s * 0.2, 1.025, -0.41], [s * 0.36, 1.02, -0.375], 0.014, 0.014, black, 8);
    m.use(L.NONE, 0.85);
    m.tube([s * 0.235, 1.024, -0.402], [s * 0.365, 1.02, -0.374], 0.019, 0.019, '#0f0f10', 10);
    m.use(L.NONE, 0.25, 0.9);
    m.tube([s * 0.21, 1.02, -0.43], [s * 0.35, 1.012, -0.435], 0.006, 0.005, '#b9bdc0', 6);
    m.tube([s * 0.17, 1.03, -0.41], [s * 0.255, 1.175, -0.4], 0.006, 0.005, '#1a1b1d', 6);
    m.use(L.NONE, 0.35);
    ball(m, s * 0.275, 1.205, -0.402, 0.056, 0.038, 0.014, black, 12);
    m.use(L.NONE, 0.03, 1);
    m.tube([s * 0.275, 1.205, -0.392], [s * 0.275, 1.205, -0.387], 0.036, 0.036, '#e2e6e8', 14);
    m.use(L.NONE, 0.12); // indicators front and back
    ball(m, s * 0.165, 0.83, -0.435, 0.032, 0.018, 0.016, '#e8820e', 8);
    ball(m, s * 0.125, 0.66, 0.775, 0.018, 0.018, 0.024, '#e8820e', 8);
    m.use(L.NONE, 0.4, 0.4);
  }
  // Engine and gearbox on the left of the wheel, exhaust on the right, stand, and what hangs off the back.
  m.use(L.NONE, 0.5, 0.6);
  m.box(-0.115, 0.27, 0.46, 0.075, 0.15, 0.4, '#6f7478', [0.8, 0.9]);
  m.box(0, 0.33, 0.3, 0.17, 0.16, 0.2, '#3a3d40', [0.8, 0.8]);
  m.tube([-0.155, 0.27, 0.36], [-0.17, 0.27, 0.36], 0.06, 0.052, '#8b9094', 14);
  m.use(L.NONE, 0.35, 0.7);
  m.tube([0.1, 0.23, 0.32], [0.13, 0.24, 0.48], 0.018, 0.024, '#55595c', 8);
  m.tube([0.13, 0.24, 0.46], [0.135, 0.31, 0.83], 0.047, 0.05, '#33363a', 14);
  m.tube([0.135, 0.31, 0.83], [0.136, 0.315, 0.86], 0.026, 0.02, '#8f9396', 10);
  m.use(L.NONE, 0.2, 0.8);
  for (const s of [-1, 1]) m.tube([s * 0.1, 0.27, B], [s * 0.105, 0.52, 0.52], 0.02, 0.02, '#8f9498', 10);
  m.use(L.NONE, 0.08);
  m.box(0, 0.655, 0.835, 0.15, 0.055, 0.035, '#8e0d06', [0.9, 1]);
  m.use(L.NONE, 0.6);
  m.box(0, 0.44, 0.83, 0.15, 0.2, 0.012, '#111214', [0.8, 1], [0, 0.03]);
  m.use(L.NONE, 0.35);
  m.box(0, 0.5, 0.85, 0.17, 0.095, 0.006, '#ece9e0');
  // Rack, and the bag: soft sides that bulge a little, piped edges, a lid with a zip, and two straps.
  m.use(L.NONE, 0.4, 0.5);
  for (const s of [-1, 1]) {
    m.tube([s * 0.1, 0.66, 0.6], [s * 0.15, 0.762, 0.55], 0.01, 0.01, '#1b1c1e', 6);
    m.tube([s * 0.1, 0.64, 0.75], [s * 0.15, 0.762, 0.86], 0.01, 0.01, '#1b1c1e', 6);
    m.tube([s * 0.15, 0.764, 0.5], [s * 0.15, 0.764, 0.92], 0.01, 0.01, '#1b1c1e', 6);
  }
  const { w, y0, y1, z0, z1 } = BAG,
    zc = (z0 + z1) / 2,
    red = '#e02b0c',
    deep = '#8f1a08';
  m.use(L.NONE, 0.78);
  // The printed cloth hangs clear of the box behind it. Any closer and, from far off, the two show through each other.
  const gap = 0.03;
  m.box(0, (y0 + y1) / 2, zc - gap / 2, (w - gap) * 2, y1 - y0, z1 - z0 - gap, red);
  m.box(0, y1 + 0.012, zc, w * 2 + 0.012, 0.045, z1 - z0 + 0.012, red, [0.97, 0.97]);
  m.use(L.NONE, 0.45, 0.3);
  m.box(0, y1 - 0.016, zc, w * 2 + 0.014, 0.008, z1 - z0 + 0.014, '#2a2c2e');
  m.use(L.NONE, 0.7);
  for (const s of [-1, 1]) {
    for (const z of [z0, z1]) m.tube([s * w, y0, z], [s * w, y1, z], 0.009, 0.009, deep, 6, false);
    m.tube([s * w, y0, z0], [s * w, y0, z1], 0.009, 0.009, deep, 6, false);
    m.box(s * 0.17, y1 + 0.036, zc, 0.03, 0.006, z1 - z0 + 0.018, '#1b1c1f');
  }
  for (const z of [z0, z1]) m.tube([-w, y0, z], [w, y0, z], 0.009, 0.009, deep, 6, false);
  return m.build();
}

// ---------- the rider ----------
/** A moped helmet in the head's own standing pose: round shell, open at the face, smoked visor. */
function lid(head: THREE.Vector3) {
  const m = new Mesher(),
    cx = head.x + 0.004,
    cy = head.y + 0.078,
    at = (x: number, y: number, z: number, k: number): V3 => [
      cx + x * 0.135 * k,
      cy + y * 0.133 * k - 0.012 * Math.max(0, -x),
      z * 0.12 * k,
    ],
    part = (
      k: number,
      c: string,
      rough: number,
      keep: (x: number, y: number, z: number) => boolean,
      nu = 30,
      nv = 22,
    ) => {
      m.use(L.NONE, rough);
      const g = new THREE.SphereGeometry(1, nu, nv),
        p = g.getAttribute('position'),
        ix: number[] = [];
      for (let i = 0; i < g.index!.count; i += 3) {
        const t = [0, 1, 2].map((q) => g.index!.getX(i + q)),
          a = [0, 0, 0];
        for (const q of t) {
          a[0] += p.getX(q) / 3;
          a[1] += p.getY(q) / 3;
          a[2] += p.getZ(q) / 3;
        }
        if (keep(a[0], a[1], a[2])) ix.push(...t);
      }
      for (let i = 0; i < p.count; i++) p.setXYZ(i, ...at(p.getX(i), p.getY(i), p.getZ(i), k));
      g.setIndex(ix);
      const col = rgb(c);
      m.geometry(g, () => col);
    },
    open = (x: number, y: number) => x > 0.42 && y < 0.36 && y > -0.95,
    foot = (x: number, y: number) => y > -0.72 - 0.1 * x;
  part(1, '#e9e7e1', 0.16, (x, y) => foot(x, y) && !open(x, y));
  part(0.955, '#0c0d0f', 0.85, (x, y) => foot(x, y) && x > 0.2 && !open(x + 0.08, y)); // padding round the face
  part(1.035, '#0a0d10', 0.045, (x, y) => x > 0.36 && y < 0.42 && y > -0.3); // visor, down
  // A stripe over the crown.
  {
    const g = new THREE.PlaneGeometry(1, 1, 24, 4),
      p = g.getAttribute('position'),
      dark = rgb('#1a1c1f');
    for (let i = 0; i < p.count; i++) {
      const a = 0.42 + (p.getX(i) + 0.5) * 2.75,
        b = p.getY(i) * 0.36;
      p.setXYZ(i, ...at(Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), -Math.sin(b), 1.012));
    }
    g.computeVertexNormals();
    m.use(L.NONE, 0.3);
    m.geometry(g, () => dark);
  }
  m.use(L.NONE, 0.35, 0.5);
  for (const s of [-1, 1])
    m.tube([cx + 0.035, cy + 0.045, s * 0.124], [cx + 0.035, cy + 0.045, s * 0.138], 0.017, 0.015, '#3a3d40', 10);
  return m.build();
}
type Bones = Record<string, THREE.Matrix4>;
/** Every bone for one way of sitting on the scooter. `k`: 0 upright, 1 flat over the bars. Here front is +x, as the body is stored. */
function sit(k: number): Bones {
  const J = folk().joints,
    bone: Bones = {},
    mix = (a: number, b: number) => a + (b - a) * k,
    frame = (d: THREE.Vector3, p: THREE.Vector3) => {
      const x = d.clone().normalize(),
        y = p.clone().addScaledVector(x, -p.dot(x)).normalize();
      return M().makeBasis(x, y, V().crossVectors(x, y));
    },
    pin = (n: string, at: THREE.Vector3) => {
      const q = J[n].clone().applyMatrix4(bone[n]);
      bone[n].setPosition(at.x - q.x, at.y - q.y, at.z - q.z);
    },
    turn = (n: string, on: string, f: number) => {
      const at = J[n].clone().applyMatrix4(bone[on]);
      bone[n] = M().makeRotationZ(-f);
      pin(n, at);
    },
    // Point the limb from joint a to joint b along d, turning its reference side to p.
    aim = (
      n: string,
      a: string,
      b: string,
      side: THREE.Vector3,
      at: THREE.Vector3,
      d: THREE.Vector3,
      p: THREE.Vector3,
    ) => {
      bone[n] = frame(d, p).multiply(frame(V().subVectors(J[b], J[a]), side).transpose());
      pin(n, at);
    },
    knee = (a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3) => {
      const D = Math.min(a.distanceTo(b), (l1 + l2) * 0.995),
        t = (l1 * l1 - l2 * l2 + D * D) / (2 * D),
        u = V().subVectors(b, a).normalize(),
        q = pole.clone().addScaledVector(u, -pole.dot(u)).normalize();
      return a
        .clone()
        .addScaledVector(u, t)
        .addScaledVector(q, Math.sqrt(Math.max(0, l1 * l1 - t * t)));
    };
  // Hips on the seat; they slide back as the chest goes down.
  bone.hips = M().makeRotationZ(-mix(0.02, 0.62));
  {
    const q = J.thighL.clone().add(J.thighR).multiplyScalar(0.5).applyMatrix4(bone.hips);
    bone.hips.setPosition(mix(-0.24, -0.33) - q.x, mix(0.875, 0.865) - q.y, 0);
  }
  turn('spine', 'hips', mix(0.12, 1.02));
  turn('chest', 'spine', mix(0.2, 1.36));
  turn('neck', 'chest', mix(0.22, 1.5));
  turn('head', 'neck', mix(0.04, 1.12));
  for (const [s, z] of [
    ['L', -1],
    ['R', 1],
  ] as const) {
    const sh = J['arm' + s].clone().applyMatrix4(bone.chest),
      d = V(0.9, -0.36, -z * 0.1).normalize(),
      hand = V(0.385, 1.045, z * 0.3).addScaledVector(d, -J['hand' + s].distanceTo(J['knuckle' + s]) * 0.9),
      up = V(0.35, 1, 0),
      elbow = knee(
        sh,
        hand,
        J['arm' + s].distanceTo(J['fore' + s]),
        J['fore' + s].distanceTo(J['hand' + s]),
        V(mix(-0.6, -0.35), mix(-0.75, 0.05), z * mix(0.55, 1.1)),
      ),
      out = V().subVectors(elbow, sh).add(V().subVectors(elbow, hand));
    aim('arm' + s, 'arm' + s, 'fore' + s, V(-1, 0, 0), sh, V().subVectors(elbow, sh), out);
    aim('fore' + s, 'fore' + s, 'hand' + s, V(-1, 0, 0), elbow, V().subVectors(hand, elbow), out);
    aim('hand' + s, 'hand' + s, 'knuckle' + s, J['palm' + s], hand, d, up);
    const hp = J['thigh' + s].clone().applyMatrix4(bone.hips),
      ankle = V(0.13, 0.415, z * 0.115),
      kn = knee(
        hp,
        ankle,
        J['thigh' + s].distanceTo(J['shin' + s]),
        J['shin' + s].distanceTo(J['foot' + s]),
        V(1, 0.5, z * mix(0.16, 0.34)),
      ),
      fwd = V().subVectors(kn, hp).add(V().subVectors(kn, ankle));
    aim('thigh' + s, 'thigh' + s, 'shin' + s, V(1, 0, 0), hp, V().subVectors(kn, hp), fwd);
    aim('shin' + s, 'shin' + s, 'foot' + s, V(1, 0, 0), kn, V().subVectors(ankle, kn), fwd);
    aim('foot' + s, 'foot' + s, 'toe' + s, V(0, 1, 0), ankle, V(1, -0.24, z * 0.12), V(0, 1, 0));
  }
  return bone;
}
/** Body and helmet in both poses: `position` upright, `aP2` ducked, `aRef` where each point is on a standing figure (for seams and folds). */
export function courier(n: number) {
  const { lite, bones, joints } = folk(),
    hat = lid(joints.head),
    A = sit(0),
    B = sit(1),
    p = lite.getAttribute('position'),
    nr = lite.getAttribute('normal'),
    bi = lite.getAttribute('skinIndex'),
    bw = lite.getAttribute('skinWeight'),
    hp = hat.getAttribute('position'),
    hn = hat.getAttribute('normal'),
    N = p.count + hp.count,
    pos = [new Float32Array(N * 3), new Float32Array(N * 3)],
    nor = [new Float32Array(N * 3), new Float32Array(N * 3)],
    ref = new Float32Array(N * 3),
    v = V(),
    q = V(),
    o = V(),
    w = V();
  [A, B].forEach((pose, k) => {
    for (let i = 0; i < N; i++) {
      const head = i >= p.count,
        j = i - p.count;
      if (head) v.fromBufferAttribute(hp, j);
      else v.fromBufferAttribute(p, i);
      v.toArray(ref, i * 3);
      if (head) q.fromBufferAttribute(hn, j);
      else q.fromBufferAttribute(nr, i);
      o.set(0, 0, 0);
      w.set(0, 0, 0);
      for (let c = 0; c < (head ? 1 : 4); c++) {
        const g = head ? 1 : bw.getComponent(i, c);
        if (!g) continue;
        const b = pose[head ? 'head' : bones[bi.getComponent(i, c)]],
          e = b.elements;
        o.addScaledVector(V().copy(v).applyMatrix4(b), g);
        w.x += g * (e[0] * q.x + e[4] * q.y + e[8] * q.z);
        w.y += g * (e[1] * q.x + e[5] * q.y + e[9] * q.z);
        w.z += g * (e[2] * q.x + e[6] * q.y + e[10] * q.z);
      }
      w.normalize();
      // From the body's own axes (front +x) to the scooter's (front -z).
      pos[k].set([o.z, o.y, -o.x], i * 3);
      nor[k].set([w.z, w.y, -w.x], i * 3);
    }
  });
  const g = new THREE.BufferGeometry(),
    f = (name: string, a: Float32Array) => g.setAttribute(name, new THREE.BufferAttribute(a, 3)),
    join = (name: string) => {
      const a = lite.getAttribute(name),
        b = hat.getAttribute(name),
        s = a.itemSize,
        out = new Float32Array(N * s);
      for (let i = 0; i < N; i++)
        for (let c = 0; c < s; c++)
          out[i * s + c] = i < p.count ? a.getComponent(i, c) : b.getComponent(i - p.count, c);
      g.setAttribute(name, new THREE.BufferAttribute(out, s));
    };
  f('position', pos[0]);
  f('normal', nor[0]);
  f('aP2', pos[1]);
  f('aN2', nor[1]);
  f('aRef', ref);
  for (const a of ['uv', 'color', 'aM', 'aL']) join(a);
  g.setAttribute('aD', new THREE.InstancedBufferAttribute(new Float32Array(n), 1));
  const ix = [...lite.index!.array];
  for (const i of hat.index!.array) ix.push(i + p.count);
  g.setIndex(ix);
  hat.dispose();
  g.computeBoundingSphere();
  return g;
}

// ---------- their shadows ----------
/** Worked out, not drawn: each bit of road near a scooter looks back at the sun past a few rounded shapes that stand for it. */
export function shadeMat() {
  return new THREE.ShaderMaterial({
    defines: defs(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -6,
    uniforms: { ...shared },
    vertexShader: `attribute float aD; uniform vec3 uSun; varying vec3 vP, vS, vW; varying float vD;
void main() { mat3 R = mat3(instanceMatrix); vS = normalize(uSun * R); vD = aD; vec2 a = -normalize(vS.xz + vec2(1e-5)), b = vec2(-a.y, a.x); float len = min(9.0, 1.45 * length(vS.xz) / max(0.08, vS.y)) + 1.1;
  vec2 q = a * (position.y * len - 1.15 * (1.0 - position.y)) + b * position.x * 1.25; vP = vec3(q.x, 0.02, q.y); vec4 w = modelMatrix * instanceMatrix * vec4(vP, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `${COMMON}
varying vec3 vP, vS, vW; varying float vD;
float ball(vec3 c, vec3 r) { vec3 o = (vP - c) / r, d = vS / r; float t = max(0.0, -dot(o, d) / dot(d, d)); return 1.0 - smoothstep(0.84, 1.10 + 0.05 * t, length(o + d * t)); }
float crate(vec3 c, vec3 r) { vec3 n = 1.0 / (vS + vec3(1e-5)), k = abs(n) * r, m = n * (vP - c); float a = max(max(-m.x - k.x, -m.y - k.y), -m.z - k.z), b = min(min(-m.x + k.x, -m.y + k.y), -m.z + k.z); return smoothstep(-0.03, 0.05, b - max(a, 0.0)); }
void main() { float up = 1.0 - vD, s = crate(vec3(0.0, 1.03, 0.71), vec3(0.275, 0.25, 0.24));
  s = max(s, ball(vec3(0.0, 0.232, -0.66), vec3(0.05, 0.235, 0.235))); s = max(s, ball(vec3(0.0, 0.232, 0.60), vec3(0.05, 0.235, 0.235)));
  s = max(s, ball(vec3(0.0, 0.52, 0.45), vec3(0.20, 0.30, 0.44))); s = max(s, crate(vec3(0.0, 0.62, -0.43), vec3(0.19, 0.32, 0.03))); s = max(s, crate(vec3(0.0, 0.31, -0.10), vec3(0.17, 0.04, 0.34)));
  s = max(s, ball(mix(vec3(0.0, 1.14, 0.21), vec3(0.0, 0.98, 0.06), vD), mix(vec3(0.23, 0.32, 0.15), vec3(0.24, 0.16, 0.33), vD))); s = max(s, ball(mix(vec3(0.0, 1.62, 0.12), vec3(0.0, 1.06, -0.30), vD), vec3(0.14)));
  s = max(s, ball(vec3(0.0, 0.76, 0.02), vec3(0.22, 0.12, 0.28))); s = max(s, ball(vec3(0.0, 1.03, -0.40), vec3(0.36, 0.05, 0.09)));
  float sun = dot(uSunCol, vec3(0.33)), day = sun / (sun + dot(ambient(vec3(0.0, 1.0, 0.0)), vec3(0.33)) * 1.6); s *= sunlight(vW, vec3(0.0, 1.0, 0.0), 1.0) * day;
  vec2 e = vP.xz / vec2(0.36, 0.98); float touch = 0.62 * exp(-1.8 * dot(e, e)); s = 1.0 - (1.0 - 0.86 * s) * (1.0 - touch);
  s *= 1.0 - fogAt(distance(vW, cameraPosition)); if (uFilm > 0.5) s = 1.0 - sqrt(max(0.0, 1.0 - s)); if (s < 0.004) discard; gl_FragColor = vec4(0.0, 0.0, 0.0, s); }`,
  });
}
