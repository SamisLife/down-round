// The bike and the person on it: a skinned human body posed every frame by solving arms to the bars and legs to the pedals.
import * as THREE from 'three';
import { F_AIR, F_BRAKE, F_CRASH, F_SLIDE, F_TUCK, F_STRETCH } from '../shared/ghost.ts';
import { L, Mesher } from './world/geo.ts';
import { flatMat, mat, shared } from './world/material.ts';
import { paper } from './world/paper.ts';
import { cast } from './world/light.ts';
import { label, shirtPrint } from './world/textures.ts';
import { PLACE } from './place.ts';
import {
  BITS,
  ELB,
  FOOT,
  HAND,
  HEAD,
  HIP,
  KNEE,
  Land,
  N,
  NECK,
  SHO,
  Wreck,
  type Hit,
  type Xf,
} from '../shared/wreck.ts';
import { head, shirtOf, type Mood, type Partner } from './partners.ts';

export interface Pose {
  x: number;
  y: number;
  z: number;
  ground: number;
  yaw: number;
  lean: number;
  pitch: number;
  flags: number;
  speed: number;
  steer: number;
  bump?: number;
  flip?: number;
  /** Share of the tyres' grip in use, 0..1. */
  load?: number;
  /** Turn the head this way, radians from straight ahead, positive right. */
  look?: number;
  /** Time on the run's own clock: falls are taped against it. */
  time?: number;
  /** Roughly where along the street. */
  s?: number;
}
const R = 0.345,
  REAR = -0.5,
  FRONT = 0.66,
  BB: [number, number] = [-0.02, 0.33],
  GRIP = { x: -0.275, y: 0.665, z: 0.345 },
  CRANK = 0.17;
type V = THREE.Vector3;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---------- people ----------
interface People {
  joints: Record<string, V>;
  bones: string[];
  hero: THREE.BufferGeometry;
  lite: THREE.BufferGeometry;
  crowd: THREE.BufferGeometry[];
}
let people: People | null = null;
const LOOK: Record<number, [layer: number, rough: number, color: string, tint: number]> = {
  0: [L.NONE, 0.48, '#a5745a', 0],
  1: [L.jersey, 0, '#ffffff', 1],
  2: [L.denim, 0, '#c8d0dc', 0],
  3: [L.smooth, 0.6, '#2a2c30', 0],
  4: [L.NONE, 0.7, '#c9c3b4', 0],
  5: [L.NONE, 0.6, '#1a110c', 0],
};
const GLOVE: (typeof LOOK)[0] = [L.smooth, 0.75, '#1d1f22', 0];
export async function loadPeople() {
  const buf = await (await fetch('/art/people.bin')).arrayBuffer(),
    len = new DataView(buf).getUint32(0, true),
    meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))) as {
      secs: Record<string, [string, number, number]>;
      joints: Record<string, number[]>;
      bones: string[];
    },
    base = 4 + len;
  const at = <T>(C: new (b: ArrayBuffer, o: number, n: number) => T, n: string) =>
    new C(buf, base + meta.secs[n][1], meta.secs[n][2]);
  const geo = (n: string, skin: boolean, jeans = '#c8d0dc') => {
    const g = new THREE.BufferGeometry(),
      p = at(Int16Array, n + '_p'),
      u = at(Int16Array, n + '_u'),
      r = at(Uint8Array, n + '_r'),
      c = r.length,
      col = new Uint8Array(c * 3),
      aM = new Uint8Array(c * 4),
      aL = new Uint8Array(c * 2).fill(255),
      k = new THREE.Color(),
      sb = skin ? at(Uint8Array, n + '_b') : null,
      sw = skin ? at(Uint8Array, n + '_w') : null;
    g.setAttribute(
      'position',
      new THREE.BufferAttribute(
        Float32Array.from(p, (v) => v / 12000),
        3,
      ),
    );
    g.setAttribute('normal', new THREE.BufferAttribute(at(Int8Array, n + '_n'), 3, true));
    g.setAttribute(
      'uv',
      new THREE.BufferAttribute(
        Float32Array.from(u, (v) => (v / 16000) * 7),
        2,
      ),
    );
    for (let i = 0; i < c; i++) {
      const glove = sb && r[i] === 0 && (sb[i * 4] === 7 || sb[i * 4] === 13) && sw![i * 4] > 150,
        l = glove ? GLOVE : LOOK[r[i]];
      k.set(r[i] === 2 ? jeans : l[2]);
      col.set([k.r * 255, k.g * 255, k.b * 255], i * 3);
      aM.set([l[0], l[1] * 255, 0, l[3] * 255], i * 4);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
    g.setAttribute('aM', new THREE.BufferAttribute(aM, 4, true));
    g.setAttribute('aL', new THREE.BufferAttribute(aL, 2, true));
    if (skin) {
      g.setAttribute('skinIndex', new THREE.BufferAttribute(at(Uint8Array, n + '_b'), 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(at(Uint8Array, n + '_w'), 4, true));
    }
    g.setIndex(new THREE.BufferAttribute(at(Uint16Array, n + '_i'), 1));
    g.userData.r = r;
    g.computeBoundingSphere();
    return g;
  };
  people = {
    joints: Object.fromEntries(Object.entries(meta.joints).map(([k, v]) => [k, V(...(v as [number, number, number]))])),
    bones: meta.bones,
    hero: geo('hero', true),
    lite: geo('lite', true),
    crowd: [0, 1, 2, 3].map((i) => geo('crowd' + i, false, ['#9aa3b0', '#5b5148', '#c8d0dc', '#3c3f46'][i])),
  };
}
export const crowd = () => people!.crowd;
const suits = new Map<string, THREE.BufferGeometry>();
/** The same body in someone's own skin colour, with its head shrunk away inside the cartoon one. */
function suit(w: Partner) {
  let g = suits.get(w.id);
  if (g) return g;
  const o = people!.lite,
    r = o.userData.r as Uint8Array,
    p = o.getAttribute('position').array.slice() as Float32Array,
    c = o.getAttribute('color').array.slice() as Uint8Array,
    m = o.getAttribute('aM').array,
    k = new THREE.Color(w.skin);
  for (let i = 0; i < r.length; i++) {
    if (r[i] === 0 && m[i * 4] === L.NONE) c.set([k.r * 255, k.g * 255, k.b * 255], i * 3);
    if ((r[i] === 0 || r[i] === 5) && p[i * 3 + 1] > 1.6) {
      p[i * 3] = 0.045 + (p[i * 3] - 0.045) * 0.3;
      p[i * 3 + 1] = 1.6 + (p[i * 3 + 1] - 1.6) * 0.3;
      p[i * 3 + 2] *= 0.3;
    }
  }
  g = o.clone();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('color', new THREE.BufferAttribute(c, 3, true));
  suits.set(w.id, g);
  return g;
}
/** Get someone ready ahead of time, a piece per call, so that dropping in never waits for them. */
export const prepare = (w: Partner) => [
  () => {
    head(w, 'happy');
  },
  () => {
    suit(w);
    shirtOf(w);
  },
];

// ---------- the bike ----------
let geos: {
  frame: THREE.BufferGeometry;
  upper: THREE.BufferGeometry;
  lower: THREE.BufferGeometry;
  wheel: THREE.BufferGeometry;
  crank: THREE.BufferGeometry;
  pedal: THREE.BufferGeometry;
  helmet: THREE.BufferGeometry;
} | null = null;
function build() {
  const P = () => new Mesher().use(L.NONE, 0.2),
    black = '#0e0f11',
    alloy = '#aeb3b7',
    f = P(),
    w = '#ffffff',
    paint = () => {
      f.use(L.NONE, 0.17);
      f.tintNow = 1;
    },
    part = (m: Mesher, r: number, k = 0) => {
      m.use(L.NONE, r, k);
      m.tintNow = 0;
    };
  paint();
  const bb = V(BB[0], BB[1]),
    ht = V(0.405, 0.79),
    hb = V(0.44, 0.665),
    st = V(-0.17, 0.74);
  const tube = (a: V, b: V, r0: number, r1 = r0, n = 14) => f.tube([a.x, a.y, a.z], [b.x, b.y, b.z], r0, r1, w, n);
  tube(bb, hb, 0.03, 0.034, 16);
  tube(st, ht, 0.023, 0.027);
  tube(bb, st, 0.021, 0.019);
  tube(hb, ht, 0.031, 0.029, 16);
  f.tube([bb.x, bb.y, -0.045], [bb.x, bb.y, 0.045], 0.032, 0.032, w, 14);
  for (const s of [-1, 1]) {
    f.tube([bb.x - 0.03, bb.y, s * 0.04], [REAR + 0.12, R + 0.0, s * 0.062], 0.014, 0.012, w, 9);
    f.tube([REAR + 0.12, R, s * 0.062], [REAR, R, s * 0.066], 0.012, 0.012, w, 9);
    f.tube([st.x + 0.01, st.y - 0.06, s * 0.016], [REAR + 0.08, R + 0.12, s * 0.058], 0.011, 0.01, w, 9);
    f.tube([REAR + 0.08, R + 0.12, s * 0.058], [REAR, R, s * 0.066], 0.01, 0.01, w, 9);
  }
  part(f, 0.25, 0.7);
  f.tube([st.x, st.y - 0.02, 0], [-0.205, 0.875, 0], 0.0145, 0.0145, '#25272a', 12);
  f.tube([st.x + 0.004, st.y - 0.012, 0], [st.x - 0.004, st.y + 0.014, 0], 0.025, 0.025, black, 12);
  part(f, 0.55);
  {
    const g = new THREE.SphereGeometry(1, 16, 10);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i),
        t = (x + 1) / 2;
      p.setXYZ(
        i,
        -0.235 + x * 0.142,
        0.898 + y * (y > 0 ? 0.022 : 0.03) + 0.012 * x * x,
        z * (0.072 * (1 - t) ** 0.8 + 0.018),
      );
    }
    g.computeVertexNormals();
    f.geometry(g, () => [0.012, 0.012, 0.013]);
  }
  // Drivetrain: chain, cassette, derailleur; bottle cage left off for speed.
  part(f, 0.35, 0.8);
  for (const [y0, y1] of [
    [BB[1] + 0.078, R + 0.036],
    [BB[1] - 0.078, R - 0.04],
  ])
    f.box((BB[0] + REAR) / 2, (y0 + y1) / 2, 0.052, 0.48, 0.007, 0.007, '#3a3c3f', [1, 1], [0, 0]);
  for (let i = 0; i < 6; i++)
    f.tube(
      [REAR, R, 0.034 + i * 0.0035],
      [REAR, R, 0.036 + i * 0.0035],
      0.062 - i * 0.007,
      0.062 - i * 0.007,
      '#6d7073',
      18,
    );
  f.box(REAR + 0.02, R - 0.09, 0.055, 0.025, 0.11, 0.012, '#17191b');
  const u = P();
  part(u, 0.12, 0.9);
  for (const s of [-1, 1]) u.tube([-0.092, 0.2, s * 0.062], [-0.178, 0.335, s * 0.062], 0.0165, 0.0165, '#8f8a7c', 12);
  part(u, 0.3);
  u.box(-0.182, 0.342, 0, 0.05, 0.042, 0.165, black);
  u.tube([-0.182, 0.34, 0], [-0.262, 0.485, 0], 0.017, 0.017, black, 10);
  u.tube([-0.255, 0.475, 0], [-0.225, 0.52, 0], 0.024, 0.022, black, 10);
  u.box(-0.232, 0.525, 0, 0.075, 0.034, 0.045, black);
  {
    const pts = [
      V(-0.215, 0.535, -0.05),
      V(-0.222, 0.555, -0.14),
      V(-0.245, 0.575, -0.24),
      V(-0.262, GRIP.y - 0.05 - 0.035, -0.37),
    ];
    for (const s of [-1, 1]) {
      let p = V(-0.215, 0.532, 0);
      for (const q of pts) {
        u.tube([p.x, p.y, p.z * s], [q.x, q.y, q.z * s], 0.0135, 0.012, black, 10, false);
        p = q;
      }
      part(u, 0.8);
      u.tube([-0.256, GRIP.y - 0.092, s * 0.285], [-0.263, GRIP.y - 0.084, s * 0.405], 0.0165, 0.0165, '#141416', 12);
      part(u, 0.3, 0.6);
      u.tube([-0.245, GRIP.y - 0.095, s * 0.262], [-0.175, GRIP.y - 0.125, s * 0.35], 0.006, 0.005, '#202225', 6);
      u.box(-0.24, GRIP.y - 0.1, s * 0.245, 0.045, 0.026, 0.03, black);
      part(u, 0.6);
      let c = V(-0.23, GRIP.y - 0.105, s * 0.24);
      for (const q of [V(-0.16, 0.5, s * 0.17), V(-0.13, 0.4, s * 0.1), V(-0.13, 0.3, s * 0.075)]) {
        u.tube([c.x, c.y, c.z], [q.x, q.y, q.z], 0.0028, 0.0028, '#0b0b0c', 5, false);
        c = q;
      }
      part(u, 0.3);
    }
  }
  const lo = P();
  part(lo, 0.3);
  for (const s of [-1, 1]) {
    lo.tube([0, 0, s * 0.064], [-0.012, 0.03, s * 0.064], 0.021, 0.022, black, 10);
    lo.tube([-0.012, 0.03, s * 0.064], [-0.128, 0.255, s * 0.062], 0.023, 0.022, black, 12);
  }
  lo.tube([-0.142, 0.21, -0.06], [-0.15, 0.225, 0], 0.016, 0.016, black, 8);
  lo.tube([-0.15, 0.225, 0], [-0.142, 0.21, 0.06], 0.016, 0.016, black, 8);
  part(lo, 0.35, 0.5);
  lo.box(-0.05, 0.045, -0.058, 0.03, 0.06, 0.022, '#2a2c2f');
  // Wheels: knobbly tyre, deep rim, crossed spokes, disc.
  const wh = P();
  part(wh, 0.92);
  {
    const g = new THREE.TorusGeometry(R - 0.027, 0.028, 12, 56),
      p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i),
        d = Math.hypot(x, y),
        a = Math.atan2(y, x),
        out = (d - (R - 0.027)) / 0.028;
      if (out > 0.2) {
        const k = 1 + ((Math.round((a / 6.2832) * 56) % 2 ? 0.006 : -0.005) * out) / 0.33;
        p.setXYZ(i, x * k, y * k, z);
      }
    }
    g.computeVertexNormals();
    wh.geometry(g, () => [0.016, 0.016, 0.017]);
  }
  for (let i = 0; i < 44; i++)
    for (const s of [-1, 1]) {
      const a = ((i + (s > 0 ? 0.5 : 0)) / 44) * 6.2832,
        M = new THREE.Matrix4().makeRotationZ(a).multiply(new THREE.Matrix4().makeTranslation(R - 0.001, 0, s * 0.012));
      wh.at(M);
      wh.box(0, 0, 0, 0.009, 0.017, 0.012, '#111112', [0.8, 0.8]);
    }
  wh.at(null);
  part(wh, 0.28, 0.3);
  wh.geometry(new THREE.TorusGeometry(R - 0.064, 0.013, 8, 48), () => [0.02, 0.02, 0.022]);
  part(wh, 0.25, 1);
  wh.tube([0, 0, -0.05], [0, 0, 0.05], 0.019, 0.019, '#2b2d30', 12);
  for (const s of [-1, 1]) wh.tube([0, 0, s * 0.026], [0, 0, s * 0.032], 0.032, 0.032, '#2b2d30', 14);
  for (let i = 0; i < 28; i++) {
    const s = i % 2 ? 1 : -1,
      a = (i / 28) * 6.2832,
      h = a + (i % 4 < 2 ? 0.95 : -0.95);
    wh.tube(
      [Math.cos(h) * 0.03, Math.sin(h) * 0.03, s * 0.029],
      [Math.cos(a) * (R - 0.07), Math.sin(a) * (R - 0.07), 0],
      0.0013,
      0.0013,
      '#c6cacc',
      3,
      false,
    );
  }
  wh.geometry(new THREE.RingGeometry(0.058, 0.082, 32).translate(0, 0, -0.045), () => [0.5, 0.5, 0.5]);
  wh.geometry(new THREE.RingGeometry(0.058, 0.082, 32).rotateY(Math.PI).translate(0, 0, -0.045), () => [0.5, 0.5, 0.5]);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 6.28;
    wh.tube(
      [Math.cos(a) * 0.02, Math.sin(a) * 0.02, -0.045],
      [Math.cos(a + 0.4) * 0.07, Math.sin(a + 0.4) * 0.07, -0.045],
      0.004,
      0.004,
      '#55585b',
      4,
      false,
    );
  }
  const c = P();
  part(c, 0.3, 0.6);
  for (const s of [1, -1]) c.tube([0, 0, s * 0.062], [s * CRANK, 0, s * 0.078], 0.0145, 0.0105, '#2a2c2f', 9);
  c.tube([0, 0, 0.046], [0, 0, 0.051], 0.077, 0.077, '#33363a', 30);
  c.tube([0, 0, -0.07], [0, 0, 0.07], 0.014, 0.014, alloy, 10);
  const pd = P();
  part(pd, 0.45, 0.4);
  pd.box(0, 0, 0, 0.098, 0.016, 0.098, '#1a1b1d');
  pd.box(0, 0.011, 0, 0.09, 0.006, 0.02, '#3a3c3f');
  // Skate-style helmet with a stripe, strap and dark glasses, placed on the reference head.
  const h = P(),
    J = people!.joints.head,
    cx = J.x + 0.018,
    cy = J.y + 0.098;
  h.use(L.NONE, 0.22);
  h.tintNow = 1;
  {
    const g = new THREE.SphereGeometry(1, 40, 20, 0, 6.2832, 0, 1.72),
      p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i),
        back = x < 0 ? 1 : 0;
      p.setXYZ(
        i,
        cx + x * (0.126 + 0.004 * back),
        cy + y * 0.106 - (y < 0 ? 0.028 * back * -y * 3 : 0),
        z * (0.099 - 0.004 * Math.max(0, -x)),
      );
    }
    g.computeVertexNormals();
    h.geometry(g, (x, y, z) => {
      void x;
      void y;
      return Math.abs(z) < 0.021 ? [0.035, 0.04, 0.045] : [1, 1, 1];
    });
  }
  part(h, 0.7);
  h.tube([cx, cy - 0.012, -0.0985], [cx + 0.0, cy - 0.012, -0.0985], 0.001, 0.001, black, 3);
  for (const s of [-1, 1]) {
    h.tube([cx - 0.01, cy - 0.01, s * 0.088], [cx + 0.035, cy - 0.155, s * 0.045], 0.0055, 0.0055, black, 5);
    h.tube([cx + 0.035, cy - 0.155, s * 0.045], [cx + 0.045, cy - 0.17, 0], 0.0055, 0.0055, black, 5);
  }
  for (const e of [0.95, 1.35, 1.75, 2.15])
    for (const s of [-1, 1]) {
      const t = 0.62,
        n = V(Math.cos(e) * Math.cos(t), Math.sin(e) * Math.cos(t), Math.sin(t) * s),
        c = V(cx + n.x * 0.1265, cy + n.y * 0.1065, n.z * 0.0995);
      h.tube(
        [c.x - Math.sin(e) * 0.014, c.y + Math.cos(e) * 0.012, c.z],
        [c.x + Math.sin(e) * 0.014, c.y - Math.cos(e) * 0.012, c.z],
        0.0045,
        0.0045,
        '#08090a',
        6,
      );
    }
  part(h, 0.06);
  {
    const n = 12;
    for (let i = 0; i < n; i++) {
      const q = (k: number, y: number): [number, number, number] => {
        const a = (k / n - 0.5) * 2.5;
        return [cx - 0.004 + Math.cos(a) * 0.112, cy - 0.05 + y - 0.006 * Math.abs(a), Math.sin(a) * 0.09];
      };
      h.quad(q(i + 1, -0.017), q(i, -0.017), q(i, 0.021), q(i + 1, 0.021), '#0a0c10');
    }
  }
  return {
    frame: f.build(),
    upper: u.build(),
    lower: lo.build(),
    wheel: wh.build(),
    crank: c.build(),
    pedal: pd.build(),
    helmet: h.build(),
  };
}

let blob: THREE.Texture | null = null,
  print: THREE.Texture | null = null;
const bare = new THREE.DataTexture(new Uint8Array(4), 1, 1),
  plain: Rider[] = [];
bare.needsUpdate = true;
/** The opening shot shows the rider from far away, so folds in the cloth and the print on the shirt come right after it. */
export function dressRiders() {
  print ??= shirtPrint(PLACE.print);
  for (const r of plain.splice(0)) r.dress(print);
}
const tagGeo = new THREE.PlaneGeometry(1.3, 0.245);
const ON_NECK = new THREE.Matrix4().makeTranslation(0.056, 1.72, 0).scale(new THREE.Vector3(1.1, 1.1, 1.1));
const M = () => new THREE.Matrix4();
const up = V(0, 1, 0);
export class Rider {
  static contact = 0.55; // how dark the soft patch under the wheels is; darker where there are no real shadows
  readonly group = new THREE.Group();
  readonly shadow: THREE.Mesh;
  readonly ghost: boolean;
  private hero: boolean;
  private bike = new THREE.Group();
  private top = new THREE.Group();
  private body = new THREE.Group();
  private front = new THREE.Group();
  private bars = new THREE.Group();
  private crank = new THREE.Group();
  private feet: THREE.Object3D[] = [];
  private wheels: THREE.Mesh[] = [];
  private skin: THREE.SkinnedMesh;
  private bones: THREE.Bone[] = [];
  private bone: Record<string, THREE.Matrix4> = {};
  private lid: THREE.Mesh;
  private mats: THREE.ShaderMaterial[] = [];
  private tag: THREE.Mesh | null = null;
  private spin = 0;
  private spin0 = 0;
  private pedal = 0;
  private foot = 0;
  private tuck = 0;
  private slide = 0;
  private air = 0;
  private steer = 0;
  private seat = 1;
  private lean = 0;
  private hop = 0;
  private reach = 0;
  private nose = 0;
  private t = Math.random() * 9;
  private F1 = M();
  private x = V();
  private y = V();
  private z = V();
  private q = V();
  private bind: Record<string, THREE.Matrix4> = {};

  constructor(color: string, o: { ghost?: boolean; name?: string; hero?: boolean; partner?: Partner } = {}) {
    const w = (this.who = o.partner ?? null);
    geos ??= build();
    this.ghost = !!o.ghost;
    this.hero = !!o.hero;
    const deep = '#' + new THREE.Color(color).lerp(new THREE.Color('#4a3f38'), 0.34).getHexString(),
      mk = (c: string) => {
        const m = mat({
          color: c === 'kit' ? (w ? w.shirt : deep) : c,
          opacity: this.ghost ? 0.8 : 1,
          ghost: this.ghost,
          still: o.hero,
          travels: !o.hero,
          skin: c === 'kit' && (this.ghost || !!print || !!w),
          print: c === 'kit' ? (w ? shirtOf(w) : (print ?? bare)) : undefined,
        });
        if (this.ghost) m.depthWrite = true;
        this.mats.push(m);
        return m;
      },
      paint = mk(deep),
      kit = mk('kit'),
      lid = mk(this.ghost ? color : w ? '#d3cbc6' : '#e6e1d6'),
      g = geos,
      add = (p: THREE.Object3D, q: THREE.BufferGeometry, m = paint) => {
        const n = new THREE.Mesh(q, m);
        p.add(n);
        return n;
      };
    add(this.top, g.frame);
    this.bars.position.set(FRONT, R, 0);
    add(this.bars, g.upper);
    this.top.add(this.bars, this.crank);
    this.crank.position.set(BB[0], BB[1], 0);
    add(this.crank, g.crank);
    for (const s of [1, -1]) {
      const f = add(this.crank, g.pedal);
      f.position.set(s * CRANK, 0, s * 0.128);
      this.feet.push(f);
    }
    this.front.position.set(FRONT, R, 0);
    add(this.front, g.lower);
    const w0 = add(this.bike, g.wheel),
      w1 = add(this.front, g.wheel);
    w0.position.set(REAR, R, 0);
    this.wheels.push(w0, w1);
    this.bike.add(this.top, this.front);
    const P = people!;
    for (const n of P.bones) {
      const b = new THREE.Bone();
      b.matrixAutoUpdate = false;
      this.bones.push(b);
      this.bone[n] = b.matrix;
    }
    this.skin = new THREE.SkinnedMesh(w ? suit(w) : o.hero ? P.hero : P.lite, kit);
    this.skin.add(...this.bones);
    this.skin.bind(
      new THREE.Skeleton(
        this.bones,
        this.bones.map(() => M()),
      ),
      M(),
    );
    this.skin.frustumCulled = false;
    this.body.add(this.skin);
    this.lid = add(this.body, w ? head(w, 'happy') : g.helmet, lid);
    this.lid.matrixAutoUpdate = false;
    this.group.add(this.bike, this.body);
    if (!this.ghost) {
      cast(this.group, 'solid', true);
      this.group.userData.moving = true;
    }
    const J = P.joints;
    for (const s of ['L', 'R']) {
      const k = (n: string, a: string, b: string, p: V) => {
        this.bind[n + s] = this.frame(M(), V().subVectors(J[b + s], J[a + s]), p).transpose();
      };
      k('arm', 'arm', 'fore', V(-1, 0, 0));
      k('fore', 'fore', 'hand', V(-1, 0, 0));
      k('hand', 'hand', 'knuckle', J['palm' + s]);
      k('thigh', 'thigh', 'shin', V(1, 0, 0));
      k('shin', 'shin', 'foot', V(1, 0, 0));
      k('foot', 'foot', 'toe', V(0, 1, 0));
    }
    if (!blob) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const x = c.getContext('2d')!,
        k = x.createRadialGradient(32, 32, 2, 32, 32, 31);
      k.addColorStop(0, 'rgba(8,7,10,.8)');
      k.addColorStop(0.5, 'rgba(8,7,10,.34)');
      k.addColorStop(1, 'rgba(8,7,10,0)');
      x.fillStyle = k;
      x.fillRect(0, 0, 64, 64);
      blob = new THREE.CanvasTexture(c);
    }
    const sg = new THREE.PlaneGeometry(1.75, 0.42);
    sg.rotateX(-Math.PI / 2);
    this.shadow = new THREE.Mesh(sg, flatMat({ map: blob, opacity: 1, offset: -6 }));
    this.shadow.renderOrder = 2;
    if (o.name) this.setName(o.name, color);
    if (!print && !w) plain.push(this);
  }
  readonly who: Partner | null;
  private face: Mood = 'happy';
  private gaze = 0;
  set mood(m: Mood) {
    if (this.who && m !== this.face) {
      this.face = m;
      this.lid.geometry = head(this.who, m);
    }
  }
  private sheet: THREE.Mesh | null = null;
  private held = 0;
  private hand = 1;
  private wave = 0;
  /** Wave a term sheet about, in the hand nearer to whoever it is for. `up` runs from 0, both hands on the bars, to 1. */
  offer(o: { good: boolean; terms: number; side: number } | null, up: number) {
    this.held = o ? up : 0;
    if (this.tag) this.tag.position.y = 2.1 + 1.12 * this.held;
    /* above the paper, not over it */ if (!o || up < 0.02) {
      if (this.sheet) this.sheet.visible = false;
      return;
    }
    this.hand = o.side;
    const m = paper(o.good, o.terms);
    if (!this.sheet) {
      this.sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 1.03), m);
      this.sheet.renderOrder = 3;
      this.sheet.layers.set(3);
      this.group.add(this.sheet);
    }
    this.sheet.material = m;
    this.sheet.visible = true;
  }
  dress(p: THREE.Texture) {
    const old = this.skin.material as THREE.ShaderMaterial;
    if (!this.ghost) {
      const m = mat({ color: old.uniforms.uColor.value, still: this.hero, travels: !this.hero, skin: true, print: p });
      m.uniforms.uOpacity.value = old.uniforms.uOpacity.value;
      this.mats[this.mats.indexOf(old)] = m;
      this.skin.material = m;
      old.dispose();
    } else old.uniforms.uMap.value = p;
  }
  setName(name: string, color: string) {
    void color;
    if (this.tag) {
      const m = this.tag.material as THREE.ShaderMaterial;
      this.group.remove(this.tag);
      m.uniforms.uMap.value.dispose();
      m.dispose();
    }
    const t = label(name, { bg: 'rgba(12,14,18,.62)', fg: '#fff6e6', w: 384, h: 72, size: 40 });
    t.colorSpace = THREE.NoColorSpace;
    this.tag = new THREE.Mesh(tagGeo, flatMat({ map: t, opacity: 0.92, face: true, see: 0.5 }));
    this.tag.frustumCulled = false;
    this.tag.renderOrder = 6;
    this.tag.position.y = 2.1;
    this.tag.layers.set(3);
    this.group.add(this.tag);
  }
  /** Everyone on the street, for the camera. */
  static all = new Set<THREE.Object3D>();
  addTo(s: THREE.Object3D) {
    s.add(this.group, this.shadow);
    Rider.all.add(this.group);
    return this;
  }
  remove() {
    Rider.all.delete(this.group);
    this.loose?.removeFromParent();
    this.group.removeFromParent();
    this.shadow.removeFromParent();
    this.skin.skeleton.dispose();
    for (const m of this.mats) m.dispose();
    if (this.tag) {
      const m = this.tag.material as THREE.ShaderMaterial;
      m.uniforms.uMap.value.dispose();
      m.dispose();
    }
  }
  set visible(v: boolean) {
    this.group.visible = this.shadow.visible = v;
    if (this.loose && !v) this.loose.visible = false;
  }
  fade(o: number, tag = 0.92) {
    for (const m of this.mats) {
      m.uniforms.uOpacity.value = Math.min(1, o * 1.9);
      m.depthWrite = o > 0.4;
    }
    if (this.tag) (this.tag.material as THREE.ShaderMaterial).uniforms.uOpacity.value = tag;
  }

  /** Orthonormal frame: x along d, y toward p. */
  private frame(m: THREE.Matrix4, d: V, p: V) {
    const x = this.x.copy(d).normalize(),
      y = this.y.copy(p).addScaledVector(x, -p.dot(x)).normalize(),
      z = this.z.crossVectors(x, y);
    return m.makeBasis(x, y, z);
  }
  /** Move a bone so it starts at `a`, points along `d`, with its reference side toward `p`. */
  private aim(n: string, a: V, d: V, p: V) {
    const j = people!.joints[n];
    this.bone[n].multiplyMatrices(this.frame(this.F1, d, p), this.bind[n]);
    const q = this.q.copy(j).applyMatrix4(this.bone[n]);
    this.bone[n].setPosition(a.x - q.x, a.y - q.y, a.z - q.z);
  }
  /** Turn a spine bone about its own joint, carried by its parent. */
  private turn(n: string, at: V, fwd: number, twist: number, side: number) {
    const j = people!.joints[n],
      m = this.bone[n].makeRotationFromEuler(new THREE.Euler(side, twist, -fwd, 'YZX')),
      q = this.q.copy(j).applyMatrix4(m);
    m.setPosition(at.x - q.x, at.y - q.y, at.z - q.z);
    return m;
  }
  private joint(a: V, b: V, l1: number, l2: number, p: V, out: V, bend: V) {
    const D = Math.min(a.distanceTo(b), (l1 + l2) * 0.998),
      t = (l1 * l1 - l2 * l2 + D * D) / (2 * D),
      h = Math.sqrt(Math.max(0, l1 * l1 - t * t)),
      u = this.x.subVectors(b, a).normalize();
    bend.copy(p).addScaledVector(u, -p.dot(u)).normalize();
    return out.copy(a).addScaledVector(u, t).addScaledVector(bend, h);
  }

  // The rider is a weight carried on two bent arms and two bent legs. The bike moves; the body, being heavy, follows late.
  private carry = {
    t: -1,
    y: 0,
    vy: 0,
    v: 0,
    side: 0,
    up: 0,
    upV: 0,
    on: 0,
    onV: 0,
    across: 0,
    acrossV: 0,
    fork: 0,
    forkV: 0,
  };
  /** What the last frame's movement did to the body (up, forward, across, in metres) and the fork (metres pushed in). */
  private heave(p: Pose, dt: number, t: number) {
    const c = this.carry,
      h = t - c.t;
    if (c.t < 0 || h > 0.2 || h < 0 || Math.abs(p.y - c.y) > 2.5) {
      Object.assign(c, {
        t,
        y: p.y,
        vy: 0,
        v: p.speed,
        side: p.lean,
        up: 0,
        upV: 0,
        on: 0,
        onV: 0,
        across: 0,
        acrossV: 0,
        fork: 0.02,
        forkV: 0,
      });
      return c;
    }
    if (h < 1e-4) return c;
    const vy = (p.y - c.y) / h,
      jerk = Math.max(-7, Math.min(7, vy - c.vy)),
      surge = Math.max(-1.2, Math.min(1.2, p.speed - c.v)),
      roll = Math.max(-0.12, Math.min(0.12, p.lean - c.side)),
      flying = !!(p.flags & F_AIR),
      n = Math.max(1, Math.ceil(h / 0.008)),
      q = h / n;
    c.upV -= jerk * 0.62;
    c.onV -= surge * 0.55;
    c.acrossV -= roll * 0.75;
    if (!flying) c.forkV += Math.max(-1.5, jerk * 0.3);
    const buzz = flying ? 0 : Math.min(1, p.speed / 16);
    for (let i = 0; i < n; i++) {
      const w = this.t * 1.0 + i * q;
      c.upV += (-150 * c.up - 15 * c.upV) * q;
      c.up = Math.max(-0.17, Math.min(0.11, c.up + c.upV * q));
      c.onV += (-95 * c.on - 13 * c.onV) * q;
      c.on = Math.max(-0.1, Math.min(0.12, c.on + c.onV * q));
      c.acrossV += (-110 * c.across - 13 * c.acrossV) * q;
      c.across = Math.max(-0.09, Math.min(0.09, c.across + c.acrossV * q));
      const rest = flying ? 0 : 0.022 + (p.flags & F_BRAKE ? 0.034 : 0) + 0.012 * Math.abs(p.lean);
      c.forkV +=
        (-420 * (c.fork - rest) - 26 * c.forkV + buzz * 3.6 * (Math.sin(w * 83) + Math.sin(w * 131 + 1.3))) * q;
      c.fork = Math.max(0, Math.min(0.095, c.fork + c.forkV * q));
    }
    c.t = t;
    c.y = p.y;
    c.vy = vy;
    c.v = p.speed;
    c.side = p.lean;
    void dt;
    return c;
  }
  private s = {
    H: V(),
    hip: V(),
    spine: V(),
    chest: V(),
    neck: V(),
    head: V(),
    a: V(),
    k: V(),
    e: V(),
    h: V(),
    b: V(),
    p: V(),
    d: V(),
    g: V(),
  };
  pose(p: Pose, dt: number) {
    const ease = (v: number, to: number, k: number) => v + (to - v) * (1 - Math.exp(-dt * k)),
      T0 = p.time ?? (this.clock += dt),
      hit = this.fell(p, T0),
      crash = false,
      g = this.group,
      J = people!.joints,
      S = this.s;
    this.t += dt;
    this.tuck = ease(this.tuck, p.flags & F_TUCK ? 1 : 0, 5);
    this.slide = ease(this.slide, p.flags & F_SLIDE ? 1 : 0, 8);
    this.air = ease(this.air, p.flags & F_AIR ? 1 : 0, 7);
    this.steer = ease(this.steer, p.steer, 9);
    this.lean = ease(this.lean, p.lean, 12);
    this.reach = ease(this.reach, p.flags & F_STRETCH ? 1 : 0, 11);
    this.nose = Math.abs(p.pitch - this.nose) > 1.2 ? p.pitch : ease(this.nose, p.pitch, p.flags & F_AIR ? 6 : 17);
    this.hop = ease(this.hop, p.bump ?? 0, 28);
    // A knock: the bars slap from side to side and the bike weaves until it settles.
    let shake = 0,
      kick = 0;
    for (const j of this.jolts) {
      const q = T0 - j.t;
      if (q >= 0 && q < 1.5) {
        const f = j.k * Math.exp(-q * 2.7);
        shake += f * Math.sin(q * 25) * j.side;
        p.lean += f * Math.sin(q * 10.5) * 0.36 * j.side;
        kick = Math.max(kick, Math.min(1, j.k * 1.2) * Math.sin(Math.min(1, q / 0.75) * Math.PI));
      }
    }
    // A flip turns about the rider's middle, not about the tyres.
    const tilt = this.nose + this.air * 0.07,
      fl = p.flip ?? 0,
      back = 0.95 * (Math.sin(tilt + fl) - Math.sin(tilt));
    g.position.set(
      p.x + Math.cos(p.yaw) * back,
      p.y + 0.95 * (Math.cos(tilt) - Math.cos(tilt + fl)),
      p.z + Math.sin(p.yaw) * back,
    );
    g.rotation.set(p.lean, -p.yaw, tilt + fl, 'YZX');
    const lift = Math.min(1, (p.y - p.ground) / 1.6),
      m = this.shadow.material as THREE.ShaderMaterial;
    this.shadow.position.set(p.x + Math.cos(p.yaw) * 0.08, p.ground + 0.045, p.z + Math.sin(p.yaw) * 0.08);
    this.shadow.rotation.set(0, -p.yaw, p.pitch, 'YZX');
    m.uniforms.uOpacity.value = (this.ghost ? 0.25 : Rider.contact) * (1 - lift);
    if (this.hero) shared.uWind.value = ease(shared.uWind.value, Math.min(1, p.speed / 15), 3);
    this.spin -= (p.speed / R) * dt;
    this.spin0 -= (p.speed / R) * dt * (1 - Math.min(1, this.slide * 1.15));
    this.wheels[0].rotation.z = this.spin0;
    this.wheels[1].rotation.z = this.spin; // a skid is a locked back wheel
    // Bars turn into the lean at walking pace and only a touch at speed; a slide needs opposite lock.
    const bar = -this.steer * (0.42 / (1 + p.speed * 0.32)) + this.slide * this.steer * 0.55 + shake * 0.62;
    this.front.rotation.y = this.bars.rotation.y = bar;
    const C = this.heave(p, dt, T0),
      nod = C.fork / (FRONT - REAR),
      sink = (x: number) => -nod * (x - REAR),
      dive = sink(BB[0]); // a hardtail pitches forward about its back axle as the fork goes in
    this.top.rotation.z = -nod;
    this.top.position.set(
      REAR - REAR * Math.cos(nod) - R * Math.sin(nod),
      R + REAR * Math.sin(nod) - R * Math.cos(nod),
      0,
    );
    const pedalling =
      p.speed < 8.6 && p.speed > 0.3 && !crash && this.slide < 0.4 && this.air < 0.3 && this.tuck < 0.95;
    this.seat = ease(this.seat, pedalling || p.speed <= 0.3 ? 1 : 0, 4);
    if (pedalling) this.pedal -= dt * (4.5 + p.speed * 0.75);
    else {
      const n = Math.round((this.pedal - this.foot) / Math.PI),
        to = Math.max(-1, Math.min(1, this.lean / 0.42)) * (Math.PI / 2) * (n % 2 ? -1 : 1);
      this.foot = ease(this.foot, to * (1 - this.air), 6);
      this.pedal = ease(this.pedal, n * Math.PI + this.foot, 8);
    }
    /* outside foot down in a bend, level otherwise */ this.crank.rotation.z = this.pedal;
    for (const f of this.feet) f.rotation.z = -this.pedal;
    this.bike.position.set(0, 0, 0);
    this.bike.quaternion.identity();
    this.wheels[0].position.set(REAR, R, 0);
    this.front.position.set(FRONT, R, 0);
    this.bars.position.set(FRONT, R, 0);
    this.lid.matrixAutoUpdate = false;

    const T = this.tuck,
      A = this.air,
      W = this.slide,
      st = this.seat * (1 - T),
      side = Math.sign(this.steer) || 1,
      bob = pedalling ? Math.sin(this.pedal * 2) * 0.012 : Math.sin(this.t * 1.9) * 0.004,
      soak = this.hop * 0.02 - C.up * (1 - 0.75 * st);
    // Hips: on the saddle when pedalling, hovering behind it on the way down, low and far back in a tuck.
    S.H.set(
      -0.235 * st + (1 - st) * (-0.245 - 0.1 * T - 0.05 * A),
      1.0 * st + (1 - st) * (1.075 - 0.095 * T + 0.03 * A) + bob - soak,
      -this.lean * 0.13 + side * W * 0.07 + C.across,
    );
    S.H.x += C.on * (1 - 0.6 * st);
    const fwd = 0.8 * st + (1 - st) * (0.9 + 0.42 * T - 0.05 * A) + soak * 1.5 + C.on * 1.6;
    const Q = this.reach * (crash ? 0 : 1);
    S.H.x -= 0.34 * Q;
    S.H.y += 0.3 * Q;
    const mid = this.q.copy(J.thighL).add(J.thighR).multiplyScalar(0.5),
      f = fwd + 0.42 * Q,
      tw = -this.steer * 0.1 - this.lean * 0.12,
      sd = -this.lean * 0.28 + side * W * -0.12,
      mx = mid.x,
      my = mid.y;
    {
      const b = this.bone.hips.makeRotationFromEuler(new THREE.Euler(sd * 0.3, tw * 0.3, -f * 0.72, 'YZX')),
        q = this.q.set(mx, my, 0).applyMatrix4(b);
      b.setPosition(S.H.x - q.x, S.H.y - q.y, S.H.z - q.z);
    }
    S.spine.copy(J.spine).applyMatrix4(this.bone.hips);
    this.turn('spine', S.spine, f * 0.95, tw * 0.7, sd * 0.6);
    S.chest.copy(J.chest).applyMatrix4(this.bone.spine);
    this.turn('chest', S.chest, f * 1.12, tw, sd);
    S.neck.copy(J.neck).applyMatrix4(this.bone.chest);
    this.turn('neck', S.neck, f * 0.62, tw - this.steer * 0.12 - this.gaze * 0.4, sd * 0.2);
    S.head.copy(J.head).applyMatrix4(this.bone.neck);
    const look = -p.pitch * 0.25 - C.up * 0.9;
    /* the head stays level while the body works */ this.gaze = ease(this.gaze, crash ? 0 : (p.look ?? 0), 6);
    this.turn(
      'head',
      S.head,
      (0.1 + 0.16 * T + look) * (1 - Math.min(1, Math.abs(this.gaze) / 2)),
      -this.steer * 0.32 - bar * 0.1 - this.gaze,
      -this.lean * 0.7,
    );
    this.lid.matrix.copy(this.bone.head);
    if (this.who) this.lid.matrix.multiply(ON_NECK);

    const cb = Math.cos(bar),
      sb = Math.sin(bar);
    for (const [n, z] of [
      ['L', -1],
      ['R', 1],
    ] as const) {
      const sh = S.a.copy(J['arm' + n]).applyMatrix4(this.bone.chest),
        lu = J['arm' + n].distanceTo(J['fore' + n]),
        lf = J['fore' + n].distanceTo(J['hand' + n]);
      const gx = GRIP.x + 0.013,
        gz = z * GRIP.z;
      S.g.set(
        FRONT + gx * cb + gz * sb + nod * (GRIP.y - 0.088),
        R + GRIP.y - 0.088 + sink(FRONT + gx),
        -gx * sb + gz * cb,
      );
      S.d.set(0.93 * cb - z * 0.1, -0.42, -0.93 * sb - z * 0.12).normalize();
      const reach = J['hand' + n].distanceTo(J['knuckle' + n]);
      S.h.copy(S.g).addScaledVector(S.d, -reach * 0.93);
      S.h.y += 0.03;
      const H = z === this.hand ? this.held : 0;
      if (H > 0) {
        this.wave += dt;
        const sw = Math.sin(this.wave * 7) * 0.05;
        S.h.lerp(this.q.set(sh.x + 0.2 + sw, sh.y + 0.36, sh.z + z * 0.26), H);
        S.d.lerp(this.q.set(0.15, 1, z * 0.12), H).normalize();
        if (this.sheet) {
          this.sheet.position.set(S.h.x + S.d.x * reach + 0.02, S.h.y + reach + 0.4, S.h.z + z * 0.1);
          this.sheet.rotation.set(0, -Math.PI / 2 + z * 0.16 + sw * 1.5, -z * 0.08 + sw * 1.2, 'YXZ');
          this.sheet.scale.setScalar(0.35 + 0.65 * H);
        }
      }
      this.joint(sh, S.h, lu, lf, S.p.set(-0.5, -0.8 + 0.4 * (1 - T), z * (0.86 - 0.4 * T)), S.e, S.b);
      this.aim('arm' + n, sh, S.p.subVectors(S.e, sh), S.b);
      this.aim('fore' + n, S.e, S.p.subVectors(S.h, S.e), S.b);
      this.aim('hand' + n, S.h, crash ? S.p : S.d, H > 0.5 ? S.b.set(1, 0.1, 0) : S.b.set(0.35, 1, 0));
      const hp = S.a.copy(J['thigh' + n]).applyMatrix4(this.bone.hips),
        lt = J['thigh' + n].distanceTo(J['shin' + n]),
        ls = J['shin' + n].distanceTo(J['foot' + n]),
        an = this.pedal + (z > 0 ? 0 : Math.PI);
      S.k.set(BB[0] + Math.cos(an) * CRANK - 0.105, BB[1] + Math.sin(an) * CRANK + 0.098 + dive, z * 0.15);
      S.d.set(1, -0.1 - 0.14 * Math.sin(an) * st, z * 0.1).normalize();
      if (W > 0.02 && z === side) {
        S.k.lerp(this.q.set(0.36, 0.13, z * 0.5), W);
      }
      if (kick > 0.01) {
        S.k.lerp(this.q.set(0.3 - z * 0.25, 0.42 + z * 0.1, z * 0.66), kick);
        S.d.lerp(this.q.set(0.8, 0.2, z * 0.6), kick).normalize();
      } // feet fly off the pedals
      if (Q > 0.01) {
        S.k.lerp(this.q.set(hp.x - 0.86, hp.y + 0.1, z * 0.08), Q);
        S.d.lerp(this.q.set(-0.55, -0.85, 0), Q).normalize();
      }
      this.joint(
        hp,
        S.k,
        lt,
        ls,
        S.p.set(1 - 0.7 * Q, 0.25 - 1.25 * Q, z * (0.2 + 0.1 * (1 - st)) * (1 - 0.8 * Q)),
        S.e,
        S.b,
      );
      this.aim('thigh' + n, hp, S.p.subVectors(S.e, hp), S.b);
      this.aim('shin' + n, S.e, S.p.subVectors(S.k, S.e), S.b);
      this.aim('foot' + n, S.k, S.d, up);
    }
    this.bike.visible = true;
    if (hit) this.fall(hit, p, T0);
    else this.whole();
  }

  // ---------- falling off ----------
  static land: Land | null = null;
  static onHit: ((r: Rider, h: Hit) => void) | null = null;
  /** Stay on the ground after this fall. */
  stay = false;
  /** Where the rider is in the picture: thrown well ahead of the run's own position after a fall, and catching up with it later. */
  readonly spot = V();
  busy = false;
  /** On the ground, or on the way there. */
  down = false;
  private wrecks: Wreck[] = [];
  private clock = 0;
  private seen = 0;
  private jolts: { t: number; k: number; side: number }[] = [];
  private last = { t: -1, x: 0, y: 0, z: 0 };
  private vel: [number, number, number] = [0, 0, 0];
  private pt = new Float32Array(N * 3);
  private rest: Float32Array | null = null;
  private loose: THREE.Group | null = null;
  private bits: Partial<Record<(typeof BITS)[number], THREE.Object3D>> = {};
  private spare: THREE.Mesh | null = null;
  /** Someone bumped you at time `t`: handlebars slap, feet come off the pedals. */
  jolt(t: number, k: number, side = Math.random() < 0.5 ? -1 : 1) {
    if (this.jolts.length && t - this.jolts.at(-1)!.t < 0.35) return;
    this.jolts.push({ t, k, side });
    if (this.jolts.length > 24) this.jolts.shift();
  }
  clear() {
    this.wrecks = [];
    this.jolts = [];
    this.stay = false;
    this.last.t = -1;
    this.busy = false;
    if (this.loose) this.loose.visible = false;
  }
  get wreck() {
    return this.wrecks.at(-1) ?? null;
  }
  /** The fall going on at time `t`, if any; also slides the rider back to where the run says they are after one. */
  private fell(p: Pose, t: number): Wreck | 'new' | null {
    const L = this.last,
      crash = !!(p.flags & F_CRASH);
    let w: Wreck | null = null;
    for (const q of this.wrecks) if (t >= q.t0 && t < q.t0 + Wreck.LIFE) w = q;
    if (!Rider.land) return null;
    this.busy = this.down = false;
    if (!w || (w.end !== null && t > w.end + 0.45)) {
      if (
        crash &&
        !this.wrecks.some((q) => Math.abs(q.t0 - t) < 0.25 || (t >= q.t0 && q.end !== null && t < q.end + 0.45))
      ) {
        this.follow(w, p, t);
        return 'new';
      }
      if (!crash) {
        const h = t - L.t;
        if (h > 0 && h < 0.3 && Math.hypot(p.x - L.x, p.z - L.z) < 4) {
          const k = Math.min(1, h * 14);
          this.vel[0] += ((p.x - L.x) / h - this.vel[0]) * k;
          this.vel[1] += ((p.y - L.y) / h - this.vel[1]) * k;
          this.vel[2] += ((p.z - L.z) / h - this.vel[2]) * k;
        } else if (h !== 0) this.vel = [Math.cos(p.yaw) * p.speed, 0, Math.sin(p.yaw) * p.speed];
        L.t = t;
        L.x = p.x;
        L.y = p.y;
        L.z = p.z;
      }
    } else if (w.end === null && !crash && !this.stay && t > w.t0 + 0.4) {
      const o = w.seek(t);
      w.end = t;
      const T = Rider.land.track,
        a = T.locate(p.x, p.z, p.s ?? this.near(p.x, p.z)),
        b = T.locateGlobal((o[0] + o[3]) / 2, (o[2] + o[5]) / 2);
      this.lag.set(w, Math.abs(b.s - a.s) < 22 ? [b.s - a.s, b.d - a.d] : [0, 0]);
    }
    this.follow(w, p, t);
    return w;
  }
  private lag = new WeakMap<Wreck, [number, number]>();
  /** You get up where you landed, then drift back onto the run's own line over the next few seconds. */
  private follow(w: Wreck | null, p: Pose, t: number) {
    const lag = w && w.end !== null && t >= w.end ? this.lag.get(w) : null;
    if (!lag) {
      this.spot.set(p.x, p.y, p.z);
      return;
    }
    const far = Math.abs(lag[0]),
      u = Math.min(1, (t - w!.end!) / Math.max(1.2, far / 2.3));
    if (u >= 1) {
      this.spot.set(p.x, p.y, p.z);
      return;
    }
    const k = 1 - u * u * (3 - 2 * u),
      T = Rider.land!.track,
      a = T.locate(p.x, p.z, p.s ?? this.near(p.x, p.z)),
      h0 = T.height(a.s, a.d),
      q = Math.min(1, (t - w!.end!) / 0.9),
      to = T.point(a.s + lag[0] * k, a.d + lag[1] * k * (1 - q * q * (3 - 2 * q)));
    /* sideways first: off the pavement, clear of the cars */ p.x = to.x;
    p.z = to.z;
    p.y += to.y - h0;
    p.ground += to.y - h0;
    const c0 = T.at(a.s),
      c1 = T.at(a.s + lag[0] * k);
    p.yaw += Math.atan2(c0.tx * c1.tz - c0.tz * c1.tx, c0.tx * c1.tx + c0.tz * c1.tz);
    this.spot.set(p.x, p.y, p.z);
    this.busy = true;
  }
  private near(x: number, z: number) {
    return Rider.land!.track.locateGlobal(x, z).s;
  }
  /** The joints of the pose just drawn, in the world. */
  private stand(o: Float32Array) {
    const J = people!.joints,
      g = this.group;
    g.updateMatrix();
    const S: [string, string, number][] = [
      ['hips', 'thighL', HIP],
      ['hips', 'thighR', HIP + 1],
      ['chest', 'armL', SHO],
      ['chest', 'armR', SHO + 1],
      ['chest', 'neck', NECK],
      ['head', 'top', HEAD],
      ['foreL', 'foreL', ELB],
      ['foreR', 'foreR', ELB + 1],
      ['handL', 'handL', HAND],
      ['handR', 'handR', HAND + 1],
      ['shinL', 'shinL', KNEE],
      ['shinR', 'shinR', KNEE + 1],
      ['footL', 'footL', FOOT],
      ['footR', 'footR', FOOT + 1],
    ];
    if (!this.rest) {
      this.rest = new Float32Array(N * 3);
      for (const [, j, i] of S) {
        const q = j === 'top' ? this.q.copy(J.head).add(this.x.set(0.02, 0.09, 0)) : J[j];
        this.rest.set([q.x, q.y, q.z], i * 3);
      }
    }
    for (const [b, , i] of S) {
      const q = this.q
        .fromArray(this.rest, i * 3)
        .applyMatrix4(this.bone[b])
        .applyMatrix4(g.matrix);
      o.set([q.x, q.y, q.z], i * 3);
    }
    return o;
  }
  private xf(o: THREE.Object3D, off?: THREE.Matrix4): Xf {
    o.updateWorldMatrix(true, false);
    const m = off ?? o.matrixWorld,
      a = this.q,
      b = this.Q,
      c = this.x;
    m.decompose(a, b, c);
    return [a.x, a.y, a.z, b.x, b.y, b.z, b.w];
  }
  private Q = new THREE.Quaternion();
  private Q2 = new THREE.Quaternion();
  private M2 = M();
  private crown() {
    const J = people!.joints.head;
    return V(J.x + 0.018, J.y + 0.098, 0);
  }
  private fall(w: Wreck | 'new', p: Pose, t: number) {
    const st = this.stand(this.pt);
    if (w === 'new') {
      const bits = {
        frame: this.xf(this.bike),
        front: this.xf(this.front),
        rear: this.xf(this.wheels[0]),
        bars: this.xf(this.bars),
        lid:
          this.who || this.ghost
            ? null
            : this.xf(this.lid, this.M2.multiplyMatrices(this.group.matrix, this.lid.matrix)),
      };
      const c = this.crown();
      w = new Wreck(Rider.land!, {
        t,
        s: p.s ?? this.near(p.x, p.z),
        pts: st,
        rest: this.rest!,
        vel: this.vel,
        yaw: p.yaw,
        lean: this.lean,
        sliding: this.slide > 0.4 && this.air < 0.4,
        air: this.air > 0.4,
        bits,
        grip: [GRIP.x + 0.013, GRIP.y - 0.088, 0],
        crown: [c.x, c.y, c.z],
        seed: Math.random() * 1e9,
      });
      this.wrecks.push(w);
      if (this.wrecks.length > 5) this.wrecks.shift();
      this.seen = t;
    }
    const o = w.seek(t),
      k0 = w.end === null ? 0 : Math.min(1, Math.max(0, (t - w.end) / 0.45)),
      k = k0 * k0 * (3 - 2 * k0);
    for (const h of w.hits) if (h.t > this.seen && h.t <= t) Rider.onHit?.(this, h);
    this.seen = t;
    this.pieces(w, o, k0);
    if (k >= 1) {
      this.whole(false);
      return;
    }
    this.busy = true;
    this.down = w.end === null;
    // Bring the rider's joints, and then the bike, from where they fell to where they ride on. A hop in between.
    const P = this.pt,
      ride = Float32Array.from(st),
      g = this.group,
      fq = new THREE.Quaternion().copy(g.quaternion),
      fp = g.position.clone();
    for (let i = 0; i < N * 3; i++) P[i] = o[i] + (ride[i] - o[i]) * k;
    const hop = Math.sin(k0 * Math.PI) * 0.45;
    for (let i = 0; i < N; i++) P[i * 3 + 1] += hop;
    const T = Rider.land!.track,
      hx = (P[0] + P[3]) / 2,
      hy = (P[1] + P[4]) / 2,
      hz = (P[2] + P[5]) / 2,
      l = T.locate(hx, hz, p.s !== undefined ? T.locate(p.x, p.z, p.s).s : this.near(hx, hz)),
      gy = T.height(l.s, l.d),
      ax = hx,
      ay = gy,
      az = hz;
    g.position.set(ax, ay, az);
    g.rotation.set(0, 0, 0, 'YZX');
    for (let i = 0; i < N; i++) {
      P[i * 3] -= ax;
      P[i * 3 + 1] -= ay;
      P[i * 3 + 2] -= az;
    }
    const fly = Math.max(0, hy - gy - 1.1) * 0.7,
      e = Math.min(1, (t - w.t0) / 0.3),
      sm = e * e * (3 - 2 * e);
    if (w.end === null) this.spot.set(p.x + (hx - p.x) * sm, p.y + (gy + fly - p.y) * sm, p.z + (hz - p.z) * sm);
    else this.spot.set(p.x + (hx - p.x) * (1 - k), p.y + (gy - p.y) * (1 - k), p.z + (hz - p.z) * (1 - k));
    const m = this.shadow.material as THREE.ShaderMaterial;
    this.shadow.position.set(hx, gy + 0.045, hz);
    m.uniforms.uOpacity.value = Rider.contact * (1 - Math.min(1, (hy - gy) / 2.2)) * (this.ghost ? 0.5 : 1);
    const b = N * 3,
      q = this.Q.set(o[b + 3], o[b + 4], o[b + 5], o[b + 6])
        .normalize()
        .slerp(this.Q2.copy(fq), k);
    this.bike.quaternion.copy(q);
    this.bike.position.set(
      o[b] + (fp.x - o[b]) * k - ax,
      o[b + 1] + (fp.y - o[b + 1]) * k - ay + hop * 0.4,
      o[b + 2] + (fp.z - o[b + 2]) * k - az,
    );
    // Pieces that came off are missing from the bike until you are back on it.
    const back = (o: THREE.Object3D, off: boolean) => {
      const s = off ? Math.max(0, k0 * 1.6 - 0.6) : 1;
      o.visible = s > 0.01;
      o.scale.setScalar(Math.max(0.01, s));
    };
    back(this.wheels[1], true);
    back(this.wheels[0], w.off.rear);
    back(this.bars, w.off.bars);
    back(this.front, w.off.bars);
    this.lid.visible = !w.off.lid || k0 > 0.7;
    this.flop(P);
  }
  private torn = false;
  /** Everything back where it belongs. */
  private whole(all = true) {
    if (this.torn)
      for (const o of [this.wheels[0], this.wheels[1], this.bars, this.front]) {
        o.visible = true;
        o.scale.setScalar(1);
      }
    this.lid.visible = true;
    this.torn = false;
    if (all && this.loose) this.loose.visible = false;
  }
  private pieces(w: Wreck, o: Float32Array, k: number) {
    this.torn = true;
    const G = geos!;
    if (!this.loose) {
      const L = (this.loose = new THREE.Group()),
        mk = (g: THREE.BufferGeometry, m = this.mats[0]) => {
          const q = new THREE.Mesh(g, m);
          L.add(q);
          return q;
        };
      this.bits.front = mk(G.wheel);
      this.bits.rear = mk(G.wheel);
      const b = (this.bits.bars = mk(G.upper));
      b.add(new THREE.Mesh(G.lower, this.mats[0]));
      if (!this.who) this.bits.lid = mk(G.helmet, this.mats[2]);
      if (!this.ghost) {
        cast(L, 'solid', true);
        L.userData.moving = true;
      }
      const sg = new THREE.PlaneGeometry(0.75, 0.3);
      sg.rotateX(-Math.PI / 2);
      this.spare = new THREE.Mesh(sg, flatMat({ map: blob!, opacity: 0.6, offset: -6 }));
      this.spare.renderOrder = 2;
      L.add(this.spare);
      (this.group.parent ?? this.group).add(L);
    }
    this.loose.visible = this.group.visible;
    for (const n of BITS) {
      const m = this.bits[n];
      if (!m) continue;
      m.visible = w.off[n] && (n === 'front' || n === 'rear' || k < 0.7);
      const i = N * 3 + BITS.indexOf(n) * 7;
      m.position.set(o[i], o[i + 1], o[i + 2]);
      m.quaternion.set(o[i + 3], o[i + 4], o[i + 5], o[i + 6]).normalize();
    }
    const f = this.bits.front!,
      T = Rider.land!.track,
      l = T.locateGlobal(f.position.x, f.position.z),
      y = T.height(l.s, l.d),
      z = this.q.set(0, 0, 1).applyQuaternion(f.quaternion);
    this.spare!.position.set(f.position.x, y + 0.045, f.position.z);
    this.spare!.rotation.set(0, Math.atan2(z.x, z.z), Math.atan(T.grade(l.s)) * 0, 'YZX');
    (this.spare!.material as THREE.ShaderMaterial).uniforms.uOpacity.value =
      0.6 * Math.max(0, 1 - (f.position.y - y - R) / 1.6);
  }
  /** Loose pieces right against the lens are not drawn. */
  duck(c: V) {
    this.bike.visible =
      !this.down ||
      this.q
        .copy(this.bike.position)
        .add(this.group.position)
        .setY(this.bike.position.y + this.group.position.y + 0.4)
        .distanceToSquared(c) > 2;
    if (this.loose?.visible)
      for (const n of BITS) {
        const m = this.bits[n];
        if (m?.visible && m.position.distanceToSquared(c) < 1.2) m.visible = false;
      }
  }
  /** Where the loose front wheel is, if there is one. */
  get runaway() {
    return this.loose?.visible ? this.bits.front!.position : null;
  }
  /** Bend the body to a set of joints (relative to the group). */
  private flop(P: Float32Array) {
    const J = people!.joints,
      B = this.bone,
      v = (i: number, o = V()) => o.fromArray(P, i * 3),
      r = this.rest!,
      rv = (i: number) => V().fromArray(r, i * 3),
      mid = (a: V, b: V) => a.clone().add(b).multiplyScalar(0.5);
    const hL = v(HIP),
      hR = v(HIP + 1),
      sL = v(SHO),
      sR = v(SHO + 1),
      nk = v(NECK),
      hd = v(HEAD),
      H = mid(hL, hR),
      S = mid(sL, sR),
      up = S.clone().sub(H),
      RH = mid(rv(HIP), rv(HIP + 1)),
      RS = mid(rv(SHO), rv(SHO + 1)),
      rup = RS.clone().sub(RH);
    const base = (y: V, z: V) => {
        const Y = y.clone().normalize(),
          X = Y.clone().cross(z).normalize();
        return M().makeBasis(X, Y, X.clone().cross(Y));
      },
      Z = V(0, 0, 1);
    const set = (n: string, y: V, z: V, ry: V, from: V, to: V) => {
      const m = B[n].multiplyMatrices(base(y, z), base(ry, Z).transpose()),
        q = this.q.copy(from).applyMatrix4(m);
      m.setPosition(to.x - q.x, to.y - q.y, to.z - q.z);
    };
    const zh = hR.clone().sub(hL),
      zs = sR.clone().sub(sL),
      fw = up.clone().cross(zh.clone().add(zs)).normalize(),
      a = Math.acos(Math.min(1, up.length() / rup.length())) * 0.85,
      u = up.clone().normalize(),
      low = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(fw, -Math.sin(a)),
      high = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(fw, Math.sin(a)); // a folded spine leans back at the hips and forward at the chest
    set('hips', low, zh, rup, RH, H);
    set('spine', u, zh.clone().add(zs), rup, J.spine, J.spine.clone().applyMatrix4(B.hips));
    set('chest', high, zs, rup, RS, S);
    const rn = rv(HEAD).sub(rv(NECK)),
      hn = hd.clone().sub(nk);
    set(
      'neck',
      hn.clone().normalize().add(high).normalize(),
      zs,
      rn.clone().normalize().add(rup.clone().normalize()),
      J.neck,
      J.neck.clone().applyMatrix4(B.chest),
    );
    set('head', hn, zs, rn, J.head, J.head.clone().applyMatrix4(B.neck));
    this.lid.matrix.copy(B.head);
    if (this.who) this.lid.matrix.multiply(ON_NECK);
    for (const [n, s] of [
      ['L', 0],
      ['R', 1],
    ] as const) {
      const sh = J['arm' + n].clone().applyMatrix4(B.chest),
        e = v(ELB + s),
        h = v(HAND + s),
        hp = J['thigh' + n].clone().applyMatrix4(B.hips),
        k = v(KNEE + s),
        f = v(FOOT + s);
      const pole = (p: V, x: V, y: V, way: number) =>
        p
          .clone()
          .sub(mid(x, y))
          .addScaledVector(fw, 0.05 * way);
      const pa = pole(e, sh, h, -1),
        lu = J['arm' + n].distanceTo(J['fore' + n]),
        lt = J['thigh' + n].distanceTo(J['shin' + n]),
        ls = J['shin' + n].distanceTo(J['foot' + n]),
        lf = J['fore' + n].distanceTo(J['hand' + n]);
      const d1 = e.clone().sub(sh).normalize(),
        E = sh.clone().addScaledVector(d1, lu),
        d2 = h.clone().sub(E).normalize();
      this.aim('arm' + n, sh, d1, pa);
      this.aim('fore' + n, E, d2, pa);
      this.aim('hand' + n, E.clone().addScaledVector(d2, lf), d2, V(0.2, 1, 0.1));
      const pk = pole(k, hp, f, 1),
        d3 = k.clone().sub(hp).normalize(),
        K = hp.clone().addScaledVector(d3, lt),
        d4 = f.clone().sub(K).normalize();
      this.aim('thigh' + n, hp, d3, pk);
      this.aim('shin' + n, K, d4, pk);
      this.aim(
        'foot' + n,
        K.clone().addScaledVector(d4, ls),
        fw
          .clone()
          .addScaledVector(d4, 0.45 - fw.dot(d4))
          .normalize(),
        d4.clone().negate(),
      );
    }
  }
}
