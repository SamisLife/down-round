// Things left out on the street. Some are bolted down; the rest are light enough to send flying.
// A knocked thing works out its whole tumble at the moment it is hit, so the replay can play it back from any side.
import * as THREE from 'three';
import type { Track } from '../../shared/track.ts';
import { L, Mesher, rng } from './geo.ts';
import { cast } from './light.ts';
import { mat } from './material.ts';

type V3 = readonly [number, number, number];
/** Half sizes in metres (across, up, along), mass in kilos, how springy it is and how much it grips the road. */
const KIND = {
  cone: { h: [0.17, 0.35, 0.17], m: 2.2, bounce: 0.42, grip: 0.75, low: 0.5 },
  bin: { h: [0.29, 0.53, 0.34], m: 13, bounce: 0.22, grip: 0.5, low: 0.25 },
  box: { h: [0.24, 0.18, 0.31], m: 1.3, bounce: 0.18, grip: 0.7, low: 0 },
  crate: { h: [0.21, 0.14, 0.17], m: 1.8, bounce: 0.35, grip: 0.55, low: 0 },
  barrier: { h: [0.62, 0.5, 0.22], m: 9, bounce: 0.25, grip: 0.6, low: 0.3 },
} as const;
export type PropKind = keyof typeof KIND;
const HZ = 60,
  LONG = 5.5;
interface Prop {
  kind: PropKind;
  i: number;
  s: number;
  d: number;
  x: number;
  y: number;
  z: number;
  ry: number;
  tint: string;
  path: Float32Array | null;
  t0: number;
}
/** Whoever might run into something. */
export interface Mover {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  r: number;
  /** Kilos, if it is not someone on a bicycle. */ m?: number;
}

function shapes(): Record<PropKind, THREE.BufferGeometry> {
  const mk = (fn: (m: Mesher) => void) => {
    const m = new Mesher();
    fn(m);
    return m.build();
  };
  return {
    cone: mk((m) => {
      const y0 = -0.35;
      m.use(L.NONE, 0.7);
      m.box(0, y0 + 0.02, 0, 0.36, 0.04, 0.36, '#1b1b1c');
      const O = '#d8430f',
        W = '#d9d9d4';
      let y = y0 + 0.04,
        r = 0.135;
      for (const [h, c] of [
        [0.2, O],
        [0.12, W],
        [0.1, O],
        [0.08, W],
        [0.13, O],
      ] as const) {
        const q = r - h * 0.155;
        m.use(L.NONE, c === W ? 0.35 : 0.5);
        m.tube([0, y, 0], [0, y + h, 0], r, q, c, 18, false);
        y += h;
        r = q;
      }
      m.tube([0, y - 0.002, 0], [0, y, 0], r, r, '#7a2408', 14);
    }),
    bin: mk((m) => {
      const y0 = -0.53,
        hull = (k: string) => {
          m.tintNow = 1;
          m.use(L.NONE, 0.55);
          m.box(0, y0 + 0.5, 0.01, 0.48, 0.86, 0.52, k, [1.18, 1.2]);
        };
      hull('#ffffff');
      m.use(L.NONE, 0.5);
      m.box(0, y0 + 0.95, 0, 0.6, 0.05, 0.68, '#ffffff');
      m.box(0, y0 + 0.995, 0.01, 0.55, 0.05, 0.62, '#ffffff', [0.86, 0.84]);
      m.tintNow = 0;
      m.use(L.NONE, 0.6);
      m.tube([-0.22, y0 + 0.93, 0.36], [0.22, y0 + 0.93, 0.36], 0.018, 0.018, '#16181a', 8);
      for (const s of [-1, 1]) {
        m.tube([s * 0.24, y0 + 0.1, 0.24], [s * 0.29, y0 + 0.1, 0.24], 0.1, 0.1, '#141517', 16);
        m.tube([s * 0.288, y0 + 0.1, 0.24], [s * 0.296, y0 + 0.1, 0.24], 0.05, 0.05, '#8b8e90', 10);
      }
      m.use(L.NONE, 0.5);
      m.box(0, y0 + 0.62, -0.292, 0.22, 0.16, 0.008, '#d8d6cf');
    }),
    box: mk((m) => {
      const K = '#a98359',
        D = '#8e6c47';
      m.use(L.smooth, 0.9);
      m.box(0, 0, 0, 0.48, 0.34, 0.62, K);
      m.use(L.NONE, 0.35);
      m.box(0, 0.172, 0, 0.075, 0.004, 0.622, '#c9b48e');
      m.box(0, 0.1, 0.312, 0.075, 0.14, 0.004, '#c9b48e');
      m.box(0, 0.1, -0.312, 0.075, 0.14, 0.004, '#c9b48e');
      m.use(L.smooth, 0.9);
      m.box(0.243, 0.02, 0.05, 0.004, 0.13, 0.22, D);
      for (const s of [-1, 1]) {
        const x = s * 0.24,
          q = s * 0.34;
        const a: V3 = [x, 0.17, -0.31],
          b: V3 = [x, 0.17, 0.31],
          c: V3 = [q, 0.1, 0.31],
          e: V3 = [q, 0.1, -0.31];
        m.quad(a, b, c, e, D);
        m.quad(e, c, b, a, D);
      }
    }),
    crate: mk((m) => {
      const C = '#ffffff';
      m.tintNow = 1;
      m.use(L.NONE, 0.5);
      for (const y of [-0.12, -0.02, 0.07, 0.13]) {
        for (const s of [-1, 1]) {
          m.box(0, y, s * 0.165, 0.42, 0.035, 0.012, C);
          m.box(s * 0.205, y, 0, 0.012, 0.035, 0.33, C);
        }
      }
      for (const x of [-1, 1]) for (const z of [-1, 1]) m.box(x * 0.2, 0, z * 0.16, 0.022, 0.28, 0.022, C);
      m.box(0, -0.135, 0, 0.41, 0.012, 0.33, C);
      m.tintNow = 0;
    }),
    barrier: mk((m) => {
      const y0 = -0.5;
      for (const s of [-1, 1])
        for (const x of [-0.52, 0.52]) {
          m.use(L.NONE, 0.5, 0.2);
          m.tube([x, y0, s * 0.2], [x, 0.48, s * 0.03], 0.018, 0.018, '#c9c6bd', 6);
        }
      m.use(L.NONE, 0.45);
      for (const [y, h] of [
        [0.36, 0.22],
        [-0.02, 0.2],
      ] as const)
        for (let i = 0; i < 8; i++)
          for (const s of [-1, 1]) {
            const a = -0.6 + i * 0.15,
              b = a + 0.15,
              k = i % 2 ? '#dcd9d0' : '#d24a14',
              z = s * (0.055 + (0.36 - y) * 0.18),
              q = 0.07;
            const A: V3 = [a, y - h / 2, z],
              B: V3 = [b, y - h / 2, z],
              C: V3 = [b + (i < 7 ? q : 0), y + h / 2, z],
              D: V3 = [a + (i ? q : 0), y + h / 2, z];
            m.quad(A, B, C, D, k);
            m.quad(D, C, B, A, k);
          }
    }),
  };
}

let geos: Record<PropKind, THREE.BufferGeometry> | null = null,
  mats: THREE.ShaderMaterial | null = null;
export class Props {
  readonly root = new THREE.Group();
  private list: Prop[] = [];
  private inst: Partial<Record<PropKind, THREE.InstancedMesh>> = {};
  private last = -1;
  private hurt = new Set<Prop>();
  private M = new THREE.Matrix4();
  private P = new THREE.Vector3();
  private Q = new THREE.Quaternion();
  private S = new THREE.Vector3(1, 1, 1);
  /** Someone sent something flying: what, how hard, where. */
  onKnock: (kind: PropKind, k: number, p: { x: number; y: number; z: number }) => void = () => {};
  private t: Track;
  constructor(t: Track) {
    this.t = t;
    // Collection day: carts stand in twos and threes at the kerb. Here and there a hole in the road is coned off, and somebody has just moved in.
    const r = rng(407),
      S = t.course.startups,
      W = t.hill.meta.walk,
      bad = (s: number, d: number, gap: number) =>
        t.crossing(s) < 11.5 ||
        s < t.start + 14 ||
        s > t.finish - 6 ||
        (S && s > S.hall[0] - 12 && s < S.hall[1] + 6) ||
        t.ramps.some((q) => s > q.s - 5 && s < q.s + q.len + 3) ||
        t.parked.some((c) => Math.abs(c.d - d) < 1.9 && Math.abs(c.s - s) < 2.6 + gap),
      B = t.hill.meta.bridge,
      bridge = (s: number) => !!B && s > B[0] - 3 && s < B[1] + 3;
    const put = (kind: PropKind, s: number, d: number, turn: number, tint = '#ffffff') => {
      const p = t.point(s, d),
        a = t.at(s),
        n = this.list.filter((q) => q.kind === kind).length;
      this.list.push({
        kind,
        i: n,
        s,
        d,
        x: p.x,
        y: t.height(s, d) + KIND[kind].h[1],
        z: p.z,
        ry: -Math.atan2(a.tz, a.tx) + turn,
        tint,
        path: null,
        t0: Infinity,
      });
    };
    for (let s = t.start + 18; s < t.finish - 12; s += 5 + r() * 9) {
      const sd = r() < 0.5 ? -1 : 1,
        hw = t.at(s).hw,
        what = r();
      if (bridge(s)) {
        if (what < 0.35 && !bad(s, sd * (hw - 0.6), 0))
          for (let i = 0; i < 3; i++) put('cone', s + i * 1.6, sd * (hw - 0.45), r() * 6);
        continue;
      }
      const kerb = sd * (hw + 0.55);
      if (what < 0.52) {
        if (!bad(s, kerb, -2))
          ['#1c1e20', '#1f4f86', '#2f6b3a']
            .slice(0, 1 + Math.floor(r() * 3))
            .forEach((c, i) =>
              put('bin', s + i * 0.74, kerb + (r() - 0.5) * 0.12, (sd > 0 ? 0 : Math.PI) + (r() - 0.5) * 0.35, c),
            );
      } else if (what < 0.72) {
        const d = sd * (hw - 0.7);
        if (!bad(s, d, 0.2)) {
          put('barrier', s, d, Math.PI / 2 + (r() - 0.5) * 0.3);
          for (let i = 1; i < 4; i++) put('cone', s - i * 1.3, sd * (hw - 0.2 - i * 0.5), r() * 6);
        }
      } else if (what < 0.9) {
        if (!bad(s, kerb, -2)) {
          const n = 1 + Math.floor(r() * 3);
          for (let i = 0; i < n; i++) put('box', s + i * 0.75, sd * (hw + 0.6 + r() * 0.5), r() * 6);
        }
      } else if (!bad(s, kerb, -2))
        for (let i = 0; i < 2; i++)
          put(
            'crate',
            s + i * 0.6,
            sd * (hw + 0.5 + r() * 0.5),
            r() * 6,
            ['#2c5fa8', '#8d2f2a', '#c9c4b6', '#356b4c'][Math.floor(r() * 4)],
          );
      void W;
    }
    // Fallen off somebody's delivery: loose boxes and a stray cone out where people ride.
    const q = rng(911 + t.start);
    for (let s = t.start + 52; s < t.finish - 25; s += 34 + q() * 30) {
      const d = (q() < 0.5 ? -1 : 1) * (0.7 + q() * 2.6);
      if (bad(s, d, 0)) continue;
      if (q() < 0.72)
        for (let i = 0, n = 1 + Math.floor(q() * 3); i < n; i++)
          put('box', s + i * 0.8, d + (q() - 0.5) * 0.9, q() * 6);
      else put('cone', s, d, q() * 6);
    }
    const g = (geos ??= shapes()),
      m = (mats ??= mat());
    for (const k of Object.keys(KIND) as PropKind[]) {
      const l = this.list.filter((q) => q.kind === k);
      if (!l.length) continue;
      const o = new THREE.InstancedMesh(g[k], m, l.length);
      o.name = `loose-${k}`;
      for (const q of l) o.setColorAt(q.i, new THREE.Color(q.tint));
      o.frustumCulled = false;
      this.inst[k] = o;
      this.root.add(cast(o, 'solid', true));
    }
    this.root.userData.moving = true;
    this.clear();
  }
  /** One batch for each kind of thing. */
  get batches() {
    return Object.values(this.inst) as THREE.InstancedMesh[];
  }
  remove() {
    this.root.removeFromParent();
    for (const o of Object.values(this.inst)) o!.dispose();
  }
  /** Put everything back for a new run. */
  clear() {
    for (const p of this.list) {
      p.path = null;
      p.t0 = Infinity;
      this.pose(p, 0);
    }
    this.hurt.clear();
    for (const o of Object.values(this.inst)) o!.instanceMatrix.needsUpdate = true;
    this.last = -1;
  }
  private pose(p: Prop, t: number) {
    if (p.path && t >= p.t0) {
      const n = p.path.length / 7 - 1,
        f = Math.min(n, (t - p.t0) * HZ),
        i = Math.min(n - 1, Math.floor(f)),
        k = f - i,
        a = i * 7,
        b = a + 7,
        o = p.path;
      this.P.set(o[a] + (o[b] - o[a]) * k, o[a + 1] + (o[b + 1] - o[a + 1]) * k, o[a + 2] + (o[b + 2] - o[a + 2]) * k);
      this.Q.set(o[a + 3], o[a + 4], o[a + 5], o[a + 6]);
      q2.set(o[b + 3], o[b + 4], o[b + 5], o[b + 6]);
      this.Q.slerp(q2, k);
    } else {
      this.P.set(p.x, p.y, p.z);
      this.stand(p, this.Q);
    }
    this.inst[p.kind]!.setMatrixAt(p.i, this.M.compose(this.P, this.Q, this.S));
  }
  /** Upright on the slope of the street. */
  private stand(p: Prop, q: THREE.Quaternion) {
    const a = this.t.at(p.s),
      g = this.t.grade(p.s);
    up2.set(-a.tx * g, 1, -a.tz * g).normalize();
    return q.setFromUnitVectors(UP, up2).multiply(q2.setFromAxisAngle(UP, p.ry));
  }
  /** `live`: riders may knock things over. Otherwise only play back what happened. */
  update(t: number, who: readonly Mover[], live: boolean) {
    if (live)
      for (const m of who) {
        const sp = Math.hypot(m.vx, m.vz);
        if (sp < 0.8) continue;
        for (const p of this.list) {
          if (p.path) continue;
          const dx = p.x - m.x,
            dz = p.z - m.z;
          if (Math.abs(dx) > 1.6 || Math.abs(dz) > 1.6) continue;
          const K = KIND[p.kind],
            ux = m.vx / sp,
            uz = m.vz / sp,
            al = dx * ux + dz * uz,
            side = dx * uz - dz * ux,
            wide = Math.max(K.h[0], K.h[2]) * 0.9 + m.r;
          if (al < -0.6 || al > 0.95 || Math.abs(side) > wide || m.y > p.y + K.h[1] - 0.05) continue;
          this.knock(p, t, m, sp, ux, uz, side / wide);
        }
      }
    if (!this.hurt.size && this.last >= 0) return;
    for (const p of this.hurt) {
      this.pose(p, t);
      this.inst[p.kind]!.instanceMatrix.needsUpdate = true;
    }
    this.last = t;
  }
  /** A bicycle with someone on it weighs about forty bins' worth of cones; the thing takes off at nearly your speed, turning about wherever it was struck. */
  private knock(p: Prop, t: number, m: Mover, sp: number, ux: number, uz: number, off: number) {
    const K = KIND[p.kind],
      n = Math.ceil(LONG * HZ) + 1,
      o = new Float32Array(n * 7),
      [hx, hy, hz] = K.h,
      r = rng(Math.floor(p.s * 100) + Math.floor(t * 60)),
      share = (m.m ?? 86) / ((m.m ?? 86) + K.m),
      push = sp * share * (1 + K.bounce) * (0.72 + 0.34 * (1 - Math.abs(off))),
      way = Math.abs(off) > 0.08 ? Math.sign(off) : r() < 0.5 ? -1 : 1,
      aside = way * (1.3 + sp * (0.12 + 0.2 * Math.abs(off))),
      /* glances off to whichever side it was caught on, so it never rides along on the wheel */ a = this.t.at(p.s),
      g = this.t.grade(p.s);
    const x = new THREE.Vector3(p.x, p.y, p.z),
      v = new THREE.Vector3(
        ux * push + uz * aside,
        0.5 + sp * (0.1 + 0.08 * r()) + (ux * a.tx + uz * a.tz) * g * push,
        uz * push - ux * aside,
      ),
      q = this.stand(p, new THREE.Quaternion()),
      w = new THREE.Vector3();
    // The front wheel strikes low: top tips back toward you, and an off-centre hit spins it round.
    const I: V3 = [(K.m / 3) * (hy * hy + hz * hz), (K.m / 3) * (hx * hx + hz * hz), (K.m / 3) * (hx * hx + hy * hy)],
      J = K.m * push,
      arm = hy * (K.low + 0.18);
    w.set(
      ((-uz * J * arm) / I[0]) * 0.55,
      ((off * J * hx) / I[1]) * 0.4 + (r() - 0.5) * 3,
      ((ux * J * arm) / I[2]) * 0.55,
    );
    w.clampLength(0, 17);
    const loc = { s: p.s, d: p.d, tx: 1, tz: 0, hw: 0 },
      c = new THREE.Vector3(),
      rel = new THREE.Vector3(),
      vc = new THREE.Vector3(),
      N = new THREE.Vector3(),
      imp = new THREE.Vector3(),
      tmp = new THREE.Vector3(),
      iq = new THREE.Quaternion(),
      H = 1 / 120;
    let still = 0;
    const turn = (T: THREE.Vector3) => {
      tmp.copy(T).applyQuaternion(iq.copy(q).invert());
      tmp.set(tmp.x / I[0], tmp.y / I[1], tmp.z / I[2]).applyQuaternion(q);
      return tmp;
    };
    for (let f = 0; f < n; f++) {
      o.set([x.x, x.y, x.z, q.x, q.y, q.z, q.w], f * 7);
      if (still > 14) continue;
      for (let k = 0; k < 2; k++) {
        v.y -= 9.81 * H;
        const air = Math.exp(-H * (0.05 + 0.5 / K.m));
        v.multiplyScalar(air);
        x.addScaledVector(v, H);
        const wl = w.length();
        if (wl > 1e-4) q.premultiply(q2.setFromAxisAngle(tmp.copy(w).divideScalar(wl), wl * H)).normalize();
        w.multiplyScalar(1 - H * 0.35);
        this.t.locate(x.x, x.z, loc.s, loc);
        const A = this.t.at(loc.s),
          G = this.t.grade(loc.s),
          gy = this.t.height(loc.s, loc.d);
        N.set(-A.tx * G, 1, -A.tz * G).normalize();
        let touch = 0,
          deep = 0;
        // House fronts stop whatever flies at them.
        const wall = loc.hw + this.t.hill.meta.walk - 0.1;
        if (Math.abs(loc.d) > wall) {
          const sd = Math.sign(loc.d),
            nx = -loc.tz * -sd,
            nz = loc.tx * -sd,
            into = v.x * nx + v.z * nz;
          if (into < 0) {
            v.x -= nx * into * 1.35;
            v.z -= nz * into * 1.35;
            w.multiplyScalar(0.7);
          }
          x.x += nx * (Math.abs(loc.d) - wall);
          x.z += nz * (Math.abs(loc.d) - wall);
        }
        for (let i = 0; i < 8; i++) {
          c.set(i & 1 ? hx : -hx, i & 2 ? hy * (p.kind === 'cone' ? 0.95 : 1) : -hy, i & 4 ? hz : -hz);
          if (p.kind === 'cone' && i & 2) {
            c.x *= 0.35;
            c.z *= 0.35;
          }
          rel.copy(c).applyQuaternion(q);
          const px = rel.x,
            py = rel.y + x.y - gy,
            pz = rel.z,
            h = px * N.x + py * N.y + pz * N.z;
          if (h > 0) continue;
          touch++;
          deep = Math.max(deep, -h);
          vc.copy(w).cross(rel).add(v);
          const vn = vc.dot(N);
          if (vn > 0) continue;
          imp.copy(rel).cross(N);
          const kn = 1 / K.m + turn(imp).clone().cross(rel).dot(N),
            jn = ((-(1 + (vn < -0.8 ? K.bounce : 0)) * vn) / kn) * 0.55;
          vc.addScaledVector(N, -vn);
          const vt = vc.length(),
            jt = vt > 1e-3 ? Math.min(K.grip * jn, vt * K.m * 0.3) : 0;
          imp.copy(N).multiplyScalar(jn);
          if (vt > 1e-3) imp.addScaledVector(vc, -jt / vt);
          v.addScaledVector(imp, 1 / K.m);
          w.add(turn(rel.clone().cross(imp)));
        }
        if (deep > 0) x.addScaledVector(N, deep * 0.6);
        if (touch) w.multiplyScalar(1 - H * 2.2);
        w.clampLength(0, 24);
        if (touch > 2 && v.lengthSq() < 0.02 && w.lengthSq() < 0.05) still++;
        else still = 0;
      }
    }
    p.path = o;
    p.t0 = t;
    this.hurt.add(p);
    this.onKnock(p.kind, Math.min(1, sp / 14), p);
  }
}
const UP = new THREE.Vector3(0, 1, 0),
  up2 = new THREE.Vector3(),
  q2 = new THREE.Quaternion();

/** Bolted down: hydrants, junction boxes and iron lids. Nothing here gets in a rider's way. */
export function* fixtures(t: Track, root: THREE.Object3D): Generator {
  const r = rng(88),
    S = t.course.startups,
    B = t.hill.meta.bridge,
    W = t.hill.meta.walk,
    m = new Mesher(),
    M = new THREE.Matrix4(),
    lids = new Mesher(),
    at = (s: number, d: number, h = 0) => {
      const p = t.point(s, d),
        a = t.at(s),
        g = t.grade(s),
        f = new THREE.Vector3(a.tx, g, a.tz).normalize(),
        n = new THREE.Vector3(-a.tx * g, 1, -a.tz * g).normalize(),
        x = new THREE.Vector3().crossVectors(n, f);
      return M.makeBasis(x, n, f).setPosition(p.x, t.height(s, d) + h, p.z);
    },
    plumb = (s: number, d: number) => {
      const p = t.point(s, d),
        a = t.at(s);
      return M.makeRotationY(-Math.atan2(a.tz, a.tx)).setPosition(p.x, t.height(s, d), p.z);
    };
  const inside = (s: number) => !!S && s > S.hall[0] - 4 && s < S.hall[1] + 6,
    bridge = (s: number) => !!B && s > B[0] - 2 && s < B[1] + 2;
  for (let s = t.start + 11; s < t.finish + 20; s += 17 + r() * 13) {
    if (inside(s)) continue;
    const d = (r() < 0.5 ? -1 : 1) * (0.9 + r() * 1.4),
      k = r();
    if (t.ramps.some((q) => s > q.s - 1 && s < q.s + q.len + 1)) continue;
    lids.at(at(s, d, 0.012));
    lids.use(L.NONE, 0.61, 0.52);
    if (k < 0.62) {
      lids.tube([0, -0.05, 0], [0, 0.004, 0], 0.4, 0.4, '#3f4143', 28);
      lids.tube([0, 0.0, 0], [0, 0.01, 0], 0.335, 0.33, '#55585a', 28);
      lids.use(L.NONE, 0.68, 0.48);
      for (let i = -4; i <= 4; i++)
        for (let j = -4; j <= 4; j++)
          if (i * i + j * j < 17) lids.box(i * 0.068, 0.012, j * 0.068, 0.036, 0.007, 0.036, '#6a6d6f');
    } else {
      lids.box(0, 0.0, 0, 0.62, 0.02, 0.42, '#35373a');
      lids.use(L.NONE, 0.68, 0.48);
      for (let i = 0; i < 8; i++) lids.box(-0.26 + i * 0.074, 0.012, 0, 0.03, 0.01, 0.36, '#6a6d6f');
    }
    // The square of newer tar they cut round it.
    lids.use(L.asphalt, 0.85);
    lids.box(0, -0.028, 0, 1.13 + 0.23 * k, 0.045, 1.21, '#bbb5af');
  }
  yield;
  for (let s = t.start + 24; s < t.finish + 14; s += 31 + r() * 26) {
    if (inside(s) || bridge(s) || t.crossing(s) < 11) continue;
    const sd = r() < 0.5 ? -1 : 1,
      d = sd * (t.at(s).hw + W - 0.28);
    m.at(plumb(s, d));
    const post = r() < 0.5;
    t.fixed.push(post ? { s, d, hs: 0.15, hd: 0.15, h: 0.74 } : { s, d, hs: 0.23, hd: 0.38, h: 1.26 });
    if (post) {
      const c = '#d6d3c8';
      m.use(L.NONE, 0.45);
      m.tube([0, 0, 0], [0, 0.08, 0], 0.15, 0.15, c, 14);
      m.tube([0, 0.08, 0], [0, 0.56, 0], 0.105, 0.1, c, 14);
      m.tube([0, 0.56, 0], [0, 0.6, 0], 0.125, 0.125, c, 14);
      m.tube([0, 0.6, 0], [0, 0.71, 0], 0.105, 0.04, '#2c5a8c', 14);
      m.tube([0, 0.71, 0], [0, 0.75, 0], 0.028, 0.028, c, 6);
      for (const [x, z] of [
        [1, 0],
        [-1, 0],
        [0, 1],
      ])
        m.tube([0, 0.42, 0], [x * 0.17, 0.42, z * 0.17], 0.06, 0.06, c, 10);
    } else {
      m.use(L.NONE, 0.55, 0.1);
      m.box(0, 0.62, 0, 0.72, 1.2, 0.42, '#5d6a5f');
      m.box(0, 1.235, 0, 0.78, 0.04, 0.48, '#6a776c');
      m.use(L.concrete);
      m.box(0, 0.03, 0, 0.84, 0.12, 0.54, '#a9a49a');
      m.use(L.NONE, 0.6);
      m.box(0, 0.62, 0.213, 0.012, 1.1, 0.006, '#2d332e');
      m.box(0, 0.62, -0.213, 0.012, 1.1, 0.006, '#2d332e');
      m.box(0.05, 0.66, 0.222, 0.025, 0.14, 0.02, '#1b1e1c');
      m.box(0.05, 0.66, -0.222, 0.025, 0.14, 0.02, '#1b1e1c');
    }
  }
  m.at(null);
  lids.at(null);
  yield;
  const a = new THREE.Mesh(m.build(), mat()),
    b = new THREE.Mesh(lids.build(), mat({ offset: -3, buried: true }));
  a.name = 'fixtures';
  b.name = 'lids';
  root.add(cast(a), b);
}
