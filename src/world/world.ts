// Builds the street from the baked data. Near things are built first so the first frame comes quickly;
// the rest is added in slices between frames.
import * as THREE from 'three';
import type { Hill } from '../../shared/hill.ts';
import type { Track } from '../../shared/track.ts';
import { L, Mesher, TILE, full, mixC, plain, rng, slice } from './geo.ts';
import { farWindows, groundMap, label } from './textures.ts';
import { mat, shared, skyMat, waterMat, wireMat } from './material.ts';
import { cableCar, landmarks, landmarks20 } from './landmarks.ts';
import { Startup } from './startups.ts';
import { cast } from './light.ts';
import { lampLights } from './night.ts';
import { crowd } from '../rider.ts';
import { Block } from './houses.ts';
import { beds, grass, trees, type Thin } from './plants.ts';
import { carGeometry } from './cars.ts';
import { Hazards } from './hazards.ts';
import { Visibility } from './visibility.ts';
import { fixtures } from './props.ts';

type V3 = readonly [number, number, number];
const HOUSES = [
  '#d9cbb2',
  '#cdb6a6',
  '#b2bec2',
  '#e2dccf',
  '#c3bac4',
  '#d6c08c',
  '#b4bfa9',
  '#c99a84',
  '#a2b1bb',
  '#e6e1d6',
  '#c4aa9c',
  '#d9ccb4',
  '#b9bec2',
  '#d9bda5',
];
const CARS = [
  '#a9adb0',
  '#121417',
  '#5e1214',
  '#1a2c44',
  '#54595d',
  '#d4d4cf',
  '#24302a',
  '#2c2f33',
  '#7b7e7e',
  '#0f1722',
  '#c9c6bb',
];

const area = (p: [number, number][]) => {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  return Math.abs(a / 2);
};
export class World {
  readonly visibility = new Visibility();
  readonly root = new THREE.Group();
  readonly hill: Hill;
  readonly track: Track;
  private chunks: {
    s0: number;
    s1: number;
    o: THREE.Object3D;
    full?: number;
    near?: THREE.BufferGeometry;
    far?: THREE.BufferGeometry;
  }[] = [];
  private moving!: THREE.InstancedMesh;
  private movingHi!: THREE.InstancedMesh;
  /** The set pieces of the startup hill. */
  readonly yc: Startup | null = null;
  private cable?: THREE.Group;
  private lush = 1;
  private slopes?: Float32Array;
  private where: number[] = []; // which stretch of the ride each house stands on
  private reach = 220; // how far fine detail is drawn, metres
  private extras: Thin[] = []; // thinned out on low quality
  private M = new THREE.Matrix4();
  private Q = new THREE.Quaternion();
  private P = new THREE.Vector3();
  private S = new THREE.Vector3(1, 1, 1);
  private C = new THREE.Color();
  private Y = new THREE.Vector3(0, 1, 0);

  constructor(hill: Hill, track: Track, light: ImageBitmap | HTMLImageElement) {
    this.hill = hill;
    this.track = track;
    if (track.course.startups) this.yc = new Startup(this, track);
    shared.uSun.value.fromArray(hill.meta.sun);
    lampLights(hill, track);
    const [x0, z0, x1, z1] = hill.meta.region;
    shared.uRegion.value.set(x0, z0, 1 / (x1 - x0), 1 / (z1 - z0));
    const lt = new THREE.Texture(light);
    lt.flipY = false;
    lt.colorSpace = THREE.NoColorSpace;
    lt.generateMipmaps = false;
    lt.premultiplyAlpha = false;
    lt.minFilter = THREE.LinearFilter;
    lt.needsUpdate = true;
    shared.uLightMap.value = lt;
  }

  /** Build steps, most important first. The caller renders after the first few and runs the rest between frames. */
  steps(low: boolean): { first: (() => void)[]; near: (() => unknown)[]; rest: (() => unknown)[] } {
    const yc = this.yc;
    if (yc)
      return {
        first: [
          () => this.sky(),
          () => {
            for (const _ of this.terrain(true, low)) void _;
          },
          () => this.road(),
          () => {
            for (const _ of this.houses(-99, 105)) void _;
          },
          () => this.root.add(landmarks20()),
          () => this.farHouses(),
        ],
        near: [
          () => yc.bridge(),
          () => yc.front(),
          () => yc.raise(this.track.draw.level),
          slice(trees(this.hill, this.root, true)),
          () => this.trunks(),
          slice(this.houses(105, 200)),
          slice(this.cars()),
          slice(this.street()),
          slice(this.houses(200, 420)),
        ],
        rest: [
          slice(yc.inside()),
          slice(
            grass(this.hill, this.track, low, (g) => {
              this.visibility.add(g.o, false, 0.1); // include wind displacement
              this.root.add(g.o);
              this.chunks.push(g);
            }),
          ),
          slice(this.terrain(false, low)),
          slice(fixtures(this.track, this.root)),
          slice(this.houses(420, 540)),
          slice(this.houses(540, 680)),
          slice(this.houses(680, 9999)),
          slice(trees(this.hill, this.root, false)),
          () => this.people(),
          () => yc.freeway(),
          () => this.bay(),
        ],
      };
    return {
      first: [
        () => this.sky(),
        () => {
          for (const _ of this.terrain(true, low)) void _;
        },
        () => this.road(),
        () => {
          for (const _ of this.houses(-99, 90)) void _;
        },
        () => this.root.add(landmarks()),
        () => this.farHouses(),
      ],
      // Filled in over the next few frames, nearest first.
      near: [
        slice(trees(this.hill, this.root, true)),
        slice(beds(this.hill, this.track, this.root, this.extras)),
        slice(this.houses(90, 180)),
        slice(this.cars()),
        slice(this.street()),
        slice(this.houses(180, 270)),
      ],
      rest: [
        slice(
          grass(this.hill, this.track, low, (g) => {
            this.root.add(g.o);
            this.chunks.push(g);
          }),
        ),
        slice(this.terrain(false, low)),
        slice(this.houses(270, 350)),
        slice(this.houses(350, 430)),
        slice(this.houses(430, 510)),
        slice(this.houses(510, 9999)),
        slice(trees(this.hill, this.root, false)),
        () => this.people(),
        () => this.bay(),
      ],
    };
  }

  private sky() {
    const o = new THREE.Mesh(new THREE.IcosahedronGeometry(10, 3), skyMat());
    o.frustumCulled = false;
    // The sky sits at the far plane. Shade only the pixels left by opaque surfaces.
    o.renderOrder = 100;
    this.root.add(o);
    const w = new THREE.PlaneGeometry(30000, 30000);
    w.rotateX(-Math.PI / 2);
    const water = new THREE.Mesh(w, waterMat());
    water.position.y = 0.2;
    water.renderOrder = 90; // nearly all of the bay is behind the street: drawn after it, the hidden part costs nothing
    this.root.add(water);
  }

  private *terrain(near: boolean, low: boolean): Generator {
    const h = this.hill,
      xz = h.i16('ter_xz'),
      y = h.i16('ter_y'),
      idx = h.u16('ter_i'),
      n = y.length;
    const reg = near
        ? h.meta.region
        : this.yc
          ? ([-1750, -1650, 1650, 1400] as const)
          : ([-900, -900, 2500, 1900] as const),
      pos = new Float32Array(n * 3),
      uv = new Float32Array(n * 2),
      nor = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const x = xz[i * 2] / 12,
        z = xz[i * 2 + 1] / 12;
      pos[i * 3] = x;
      pos[i * 3 + 1] = y[i] / 100;
      pos[i * 3 + 2] = z;
      uv[i * 2] = (x - reg[0]) / (reg[2] - reg[0]);
      uv[i * 2 + 1] = 1 - (z - reg[1]) / (reg[3] - reg[1]);
    }
    yield;
    const g0 = new THREE.BufferGeometry();
    g0.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    if (this.slopes) nor.set(this.slopes);
    else {
      g0.setIndex(new THREE.BufferAttribute(idx, 1));
      g0.computeVertexNormals();
      nor.set(g0.getAttribute('normal').array);
      this.slopes = nor;
    }
    yield;
    const AM = new Uint8Array(n * 4),
      AL = new Uint8Array(n * 2).fill(255);
    for (let i = 0; i < n; i++) AM.set([255, 230, 0, 0], i * 4);
    const am = new THREE.BufferAttribute(AM, 4, true),
      al = new THREE.BufferAttribute(AL, 2, true);
    const P = g0.getAttribute('position'),
      N = new THREE.BufferAttribute(nor, 3),
      U = new THREE.BufferAttribute(uv, 2),
      C = new THREE.BufferAttribute(new Uint8Array(n * 3).fill(255), 3, true);
    yield;
    const m = mat({ splat: groundMap(h, reg, low ? 1024 : near ? 2560 : 2048, near), lightmap: near });
    for (const [key, a, len] of h.meta.chunks) {
      if ((key[0] === 'n') !== near) continue;
      if (full()) yield;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', P);
      g.setAttribute('normal', N);
      g.setAttribute('uv', U);
      g.setAttribute('color', C);
      g.setAttribute('aM', am);
      g.setAttribute('aL', al);
      g.setIndex(new THREE.BufferAttribute(idx.subarray(a, a + len), 1));
      // Shared vertex buffers: bounds must come from this chunk's own triangles.
      const b = new THREE.Box3(),
        v = new THREE.Vector3();
      for (let i = a; i < a + len; i++) b.expandByPoint(v.fromBufferAttribute(P, idx[i]));
      g.boundingBox = b;
      g.boundingSphere = b.getBoundingSphere(new THREE.Sphere());
      const o = new THREE.Mesh(g, m);
      o.name = `ground-${key}`;
      o.renderOrder = 80; // it runs on under the road and the houses
      this.root.add(o);
    }
  }

  strip(
    m: Mesher,
    s0: number,
    s1: number,
    step: number,
    d0: (s: number) => number,
    d1: (s: number) => number,
    y0: (s: number) => number,
    y1: (s: number) => number,
    col: (s: number) => string | V3,
    scale: number,
    uSpan = false,
  ) {
    const t = this.track;
    let pa: V3 | null = null,
      pb: V3 | null = null,
      ps = 0;
    for (let s = s0; ; s = Math.min(s1, s + step)) {
      const a = t.at(s),
        l = d0(s),
        r = d1(s),
        A: V3 = [a.x - a.tz * l, a.y + y0(s), a.z + a.tx * l],
        B: V3 = [a.x - a.tz * r, a.y + y1(s), a.z + a.tx * r];
      if (pa && pb) {
        const u0 = uSpan ? 0 : l / scale,
          u1 = uSpan ? 1 : (r + Math.abs(y1(s) - y0(s))) / scale;
        m.quad(pa, pb, B, A, col(s), [u0, ps / scale, u1, ps / scale, u1, s / scale, u0, s / scale]);
      }
      pa = A;
      pb = B;
      ps = s;
      if (s >= s1) break;
    }
  }

  private road() {
    const t = this.track,
      S = this.hill.meta.s,
      [c0, c1] = this.hill.meta.crooked,
      W = this.hill.meta.walk,
      hw = (s: number) => t.at(s).hw,
      zero = () => 0.02,
      end = t.length - 2;
    const br = new Mesher().use(L.brick),
      co = new Mesher().use(L.concrete),
      as = new Mesher().use(L.asphalt),
      kb = new Mesher(),
      T = TILE;
    const v = rng(21),
      tone = Array.from({ length: 800 }, () => 0.95 + v() * 0.08),
      shade = (s: number): V3 => {
        const k = tone[Math.floor(s)] ?? 1;
        return [k, k, k];
      };
    const yc = this.yc,
      hall = this.hill.meta.hall,
      bridge = this.hill.meta.bridge;
    if (!yc)
      this.strip(
        br,
        c0 - 2,
        c1 + 1,
        0.5,
        (s) => -hw(s),
        hw,
        zero,
        zero,
        (q) => {
          const k = shade(q)[0];
          return [k * 0.66, k * 0.585, k * 0.6];
        },
        T[L.brick],
      );
    const X = yc ? Object.values(S) : [S.hyde, S.leav, S.jones, S.taylor, S.columbus, S.mason];
    let s = 1;
    const block = (a: number, b: number) => {
      if (yc)
        this.strip(
          as,
          a,
          b,
          1,
          (q) => -hw(q),
          hw,
          zero,
          zero,
          (q) => {
            const k = shade(q)[0];
            return [k * 0.86, k * 0.86, k * 0.88];
          },
          T[L.asphalt],
        );
      else
        this.strip(
          co,
          a,
          b,
          1,
          (q) => -hw(q),
          hw,
          zero,
          zero,
          (q) => {
            const k = shade(q)[0];
            return [k * 0.5, k * 0.485, k * 0.46];
          },
          T[L.concrete],
        );
    };
    for (const x of X) {
      const a = Math.max(1, x - 9),
        b = Math.min(end, x + 9);
      if (a > s && !(s > c0 - 4 && a < c1 + 12)) block(s, a);
      const wide = (q: number) => (q > c0 && q < c1 ? hw(q) : hw(q) + W);
      this.strip(
        as,
        x === S.leav ? Math.max(a, c1 + 1) : a,
        x === S.hyde ? c0 - 2 : b,
        1,
        (q) => -wide(q),
        wide,
        zero,
        zero,
        shade,
        T[L.asphalt],
      );
      s = b;
    }
    if (yc) {
      block(s, hall![0]);
      block(hall![1], end);
    } else if (S.leav - 9 > c1 + 1)
      this.strip(as, c1 + 1, S.leav - 9, 1, (q) => -hw(q), hw, zero, zero, shade, T[L.asphalt]);
    // Kerbs and pavements on the straight blocks.
    const runs: [number, number][] = yc
        ? [
            [1, X[0] - 9],
            ...X.slice(1).map((x, i): [number, number] => [X[i] + 9, x - 9]),
            [X.at(-1)! + 9, hall![0]],
            [hall![1] + 3, end],
          ]
        : [
            [1, S.hyde - 9],
            [S.leav + 9, S.jones - 9],
            [S.jones + 9, S.taylor - 9],
            [S.taylor + 9, S.columbus - 9],
            [S.columbus + 9, end],
          ],
      onBridge = (q: number) => !!bridge && q > bridge[0] && q < bridge[1],
      W2 = (q: number) => (onBridge(q) ? 1.75 : W);
    for (const [a, b] of runs)
      for (const sd of [-1, 1]) {
        const k0 = (q: number) => sd * hw(q),
          k1 = (q: number) => sd * (hw(q) + 0.18),
          k2 = (q: number) => sd * (hw(q) + W2(q) + 0.1),
          up = () => 0.15,
          lo = () => 0;
        const f = (
          p: (q: number) => number,
          r: (q: number) => number,
          y0: () => number,
          y1: () => number,
          c: string,
        ) =>
          sd > 0
            ? this.strip(kb, a, b, 2, p, r, y0, y1, () => c, 2)
            : this.strip(kb, a, b, 2, r, p, y1, y0, () => c, 2);
        kb.use(L.concrete);
        kb.aoNow = 0.75;
        f(k0, k0, lo, up, '#d8d2c6');
        kb.aoNow = 1;
        f(k0, k1, up, up, '#efe9dd');
        kb.use(L.walk);
        f(k1, k2, up, up, '#f6f0e4');
      }
    // Granite kerbs hold the beds back on the crooked block.
    if (!yc)
      for (const sd of [-1, 1]) {
        const at = (o: number) => (q: number) => sd * (hw(q) + o),
          f = (a: (q: number) => number, b: (q: number) => number, y0: number, y1: number, c: string) =>
            sd > 0
              ? this.strip(
                  kb,
                  c0 + 1,
                  c1 - 3,
                  1,
                  a,
                  b,
                  () => y0,
                  () => y1,
                  () => c,
                  T[L.concrete],
                )
              : this.strip(
                  kb,
                  c0 + 1,
                  c1 - 3,
                  1,
                  b,
                  a,
                  () => y1,
                  () => y0,
                  () => c,
                  T[L.concrete],
                );
        kb.use(L.concrete);
        kb.aoNow = 0.72;
        f(at(0), at(0.02), 0, 0.16, '#d2cabc');
        kb.aoNow = 1;
        f(at(0.02), at(0.34), 0.16, 0.17, '#e6dfd2');
        kb.aoNow = 0.5;
        f(at(0.34), at(0.36), 0.17, -0.05, '#a89f90');
        kb.aoNow = 1;
      }
    // Paint: start line, finish chequers, centre dashes, crosswalks.
    const paint = new Mesher(),
      sq = (sa: number, sb: number, da: number, db: number, c: string) =>
        this.strip(
          paint,
          sa,
          sb,
          Math.min(2, sb - sa),
          () => da,
          () => db,
          () => 0.035,
          () => 0.035,
          () => c,
          1,
        );
    paint.use(L.NONE, 0.62);
    sq(t.start + 1.6, t.start + 1.95, -5.2, 5.2, '#d9d5c8');
    for (let i = 0; i < 14; i++)
      for (let j = 0; j < 3; j++)
        sq(
          t.finish + j * 0.8,
          t.finish + j * 0.8 + 0.8,
          -5.6 + i * 0.8,
          -4.8 + i * 0.8,
          (i + j) % 2 ? '#dedacf' : '#1c1d1f',
        );
    // The double yellow breaks at intersections. Keep the paint in the existing road batch.
    for (const [a, b] of runs) {
      if (yc) {
        if (b <= t.start + 2 || a >= hall![0]) continue;
        for (const side of [-1, 1]) {
          const d = side * 0.115;
          sq(Math.max(a, t.start + 2), b, d - 0.055, d + 0.055, '#dea537');
        }
      } else if (a !== runs[0][0]) {
        for (let q = a + 6; q < b - 6; q += 7) sq(q, q + 2.6, -0.07, 0.07, '#c89a32');
      }
    }
    for (const x of yc ? X : X.slice(1, 5))
      for (const e of [-7.6, 5.2])
        if (Math.abs(x + e - t.finish) > 4)
          for (let i = 0; i < 9; i++) sq(x + e, x + e + 2.4, -5.2 + i * 1.2, -4.6 + i * 1.2, '#d2cec2');
    // Poured slabs: tarred joints every few metres and down the middle, with an oil-dark line where cars drip.
    if (!yc)
      for (const [a, b] of runs) {
        for (let q = a + 2.5; q < b - 1; q += 4.6) sq(q, q + 0.035, -hw(q) + 0.02, hw(q) - 0.02, '#4a4844');
        for (const d of [-3.1, 3.1]) sq(a, b, d - 0.018, d + 0.018, '#55524d');
      }
    const add = (m: Mesher, mt: THREE.Material, name: string) => {
      const o = new THREE.Mesh(m.build(), mt);
      o.name = name;
      this.root.add(o);
    };
    const ground = mat({ lightmap: true, offset: -1 });
    add(br, ground, 'brick');
    add(co, ground, 'concrete');
    add(as, ground, 'asphalt');
    add(kb, mat({ lightmap: true, offset: -1 }), 'kerbs');
    add(paint, mat({ lightmap: true, offset: -3, worn: true }), 'paint');
  }

  private *houses(from: number, to: number): Generator {
    const h = this.hill,
      head = h.i16('bld_head'),
      xz = h.i16('bld_xz'),
      wall = h.u8('bld_wall'),
      groups = new Map<number, Block>(),
      k0 = h.meta.bldK ?? 50;
    for (let b = 0, o = 0; b < head.length / 4; b++) {
      const n = head[b * 4],
        y0 = head[b * 4 + 1] / 100,
        top = head[b * 4 + 2] / 100,
        dm = head[b * 4 + 3] / 100,
        start = o;
      o += n;
      const pts: [number, number][] = [];
      let cx = 0,
        cz = 0;
      for (let i = 0; i < n; i++) {
        const p: [number, number] = [xz[(start + i) * 2] / k0, xz[(start + i) * 2 + 1] / k0];
        pts.push(p);
        cx += p[0] / n;
        cz += p[1] / n;
      }
      const s = (this.where[b] ??= this.track.locateGlobal(cx, cz).s);
      if (s < from || s >= to) continue;
      if (full()) yield;
      const key = Math.floor(s / 40);
      let m = groups.get(key);
      if (!m) groups.set(key, (m = new Block()));
      m.house(pts, y0, top, dm, wall, start, b, !!this.yc && (s > this.hill.meta.bridge![1] || area(pts) > 420));
    }
    for (const [key, m] of groups) {
      yield;
      const o = m.finish(`houses-${key}`);
      for (const part of o.children) if (part.userData.trim) this.visibility.add(part as THREE.InstancedMesh);
      this.root.add(o);
      this.chunks.push({ s0: key * 40, s1: key * 40 + 40, o });
    }
  }

  private inst(g: THREE.BufferGeometry, mt: THREE.Material, n: number, name: string) {
    const o = new THREE.InstancedMesh(g, mt, n);
    o.name = name;
    this.root.add(o);
    return o;
  }
  private set(
    o: THREE.InstancedMesh,
    i: number,
    x: number,
    y: number,
    z: number,
    ry: number,
    sx: number,
    sy: number,
    sz: number,
    col?: THREE.ColorRepresentation,
  ) {
    this.Q.setFromAxisAngle(this.Y, ry);
    o.setMatrixAt(i, this.M.compose(this.P.set(x, y, z), this.Q, this.S.set(sx, sy, sz)));
    if (col !== undefined) o.setColorAt(i, this.C.set(col));
  }

  private farHouses() {
    const f = this.hill.i16('far'),
      n = f.length / 7,
      m = mat({ map: farWindows(), boxUv: true }),
      cells = new Map<string, number[]>();
    for (let i = 0; i < n; i++) {
      const k = `${Math.floor(f[i * 7] / 4500)},${Math.floor(f[i * 7 + 1] / 4500)}`;
      (cells.get(k) ?? cells.set(k, []).get(k)!).push(i);
    }
    const box = plain(new THREE.BoxGeometry(1, 1, 1), 0.85);
    {
      const ix = [...box.index!.array];
      ix.splice(18, 6);
      box.setIndex(ix);
    } // no undersides
    const r = rng(77);
    for (const [k, ids] of cells) {
      const o = this.inst(box, m, ids.length, `far-${k}`);
      ids.forEach((i, j) => {
        const a = i * 7,
          y0 = f[a + 5] / 50,
          y1 = f[a + 6] / 50;
        this.set(
          o,
          j,
          f[a] / 10,
          (y0 + y1) / 2,
          f[a + 1] / 10,
          -f[a + 4] / 5000,
          f[a + 2] / 10,
          y1 - y0,
          f[a + 3] / 10,
          HOUSES[Math.floor(r() * HOUSES.length)],
        );
      });
      o.computeBoundingSphere();
    }
    const s = this.hill.i16('skyline'),
      sk = this.inst(box, m, s.length / 6, 'skyline'),
      cols = ['#b9c4cc', '#d8d2c6', '#9fb1bd', '#c7bcae', '#8ea2b0', '#e2ddd2'];
    for (let i = 0; i < s.length / 6; i++)
      this.set(
        sk,
        i,
        s[i * 6],
        s[i * 6 + 5] / 2,
        s[i * 6 + 1],
        -s[i * 6 + 4] / 500,
        s[i * 6 + 2],
        s[i * 6 + 5],
        s[i * 6 + 3],
        cols[i % 6],
      );
    sk.computeBoundingSphere();
  }

  private pitch(s: number, d: number, ry: number, o: THREE.InstancedMesh, i: number, flip = 1) {
    const a = this.track.at(s),
      g = Math.atan(this.track.grade(s)) * flip,
      e = new THREE.Euler(g, ry, 0, 'YXZ');
    this.Q.setFromEuler(e);
    o.setMatrixAt(
      i,
      this.M.compose(
        this.P.set(a.x - a.tz * d, a.y + 0.02, a.z + a.tx * d),
        this.Q,
        this.S.set(0.95 + ((i * 5) % 7) * 0.012, 0.93 + ((i * 3) % 5) * 0.028, 0.92 + ((i * 4) % 9) * 0.017),
      ),
    );
  }
  private heading(s: number) {
    const a = this.track.at(s);
    return Math.atan2(-a.tx, -a.tz);
  }
  private *cars(): Generator {
    const m = mat(),
      t = this.track,
      kinds = [carGeometry(0)],
      lite: THREE.BufferGeometry[] = [];
    yield;
    kinds.push(carGeometry(1));
    yield;
    kinds.push(carGeometry(2));
    yield;
    lite.push(carGeometry(0, true), carGeometry(1, true), carGeometry(2, true));
    yield; // Parked cars are grouped by shape and by block so hidden ones cost nothing.
    const groups = new Map<string, typeof t.parked>();
    for (const c of t.parked) {
      const k = `${[0, 2, 1, 0, 2][c.look % 5]},${Math.floor(c.s / 45)}`;
      (groups.get(k) ?? groups.set(k, []).get(k)!).push(c);
    }
    for (const [k, l] of groups) {
      if (full()) yield;
      const o = this.inst(kinds[Number(k[0])], m, l.length, `parked-${k}`);
      l.forEach((c, i) => {
        this.pitch(c.s, c.d, this.heading(c.s) + (c.d < 0 ? Math.PI : 0), o, i, c.d < 0 ? -1 : 1);
        o.setColorAt(i, this.C.set(CARS[c.look % CARS.length]));
        const m = new THREE.Matrix4();
        o.getMatrixAt(i, m);
        this.kerb[t.parked.indexOf(c)] = { o, i, m, kind: Number(k[0]) };
      });
      o.computeBoundingSphere();
      cast(o);
      const s = Number(k.split(',')[1]) * 45;
      this.chunks.push({ s0: s, s1: s + 45, o, near: o.geometry, far: lite[Number(k[0])] });
    }
    this.root.add(this.hazards.o);
    if (this.yc) return;
    this.moving = this.inst(kinds[0], m, t.moving.length, 'traffic');
    this.movingHi = this.inst(kinds[1], m, t.moving.length, 'traffic-tall');
    for (const o of [this.moving, this.movingHi]) {
      t.moving.forEach((c, i) => o.setColorAt(i, this.C.set(CARS[(c.look * 3 + 2) % CARS.length])));
      o.frustumCulled = false;
    }
    this.traffic(0);
  }
  /** Traffic is a pure function of time since the drop-in. */
  traffic(time: number) {
    const t = this.track;
    t.moving.forEach((c, i) => {
      const s = t.carAt(c, time),
        a = i % 2 ? this.movingHi : this.moving,
        b = i % 2 ? this.moving : this.movingHi;
      this.pitch(s, c.d, this.heading(s) + (c.v < 0 ? Math.PI : 0), a, i, c.v < 0 ? -1 : 1);
      b.setMatrixAt(i, this.M.makeScale(0, 0, 0));
    });
    this.moving.instanceMatrix.needsUpdate = this.movingHi.instanceMatrix.needsUpdate = true;
  }

  private *street(): Generator {
    const t = this.track,
      m = new Mesher(),
      M = new THREE.Matrix4(),
      E = new THREE.Euler();
    m.use(L.smooth, 0.75);
    // Plywood kickers.
    for (const r of t.ramps) {
      if (r.look) continue;
      const N = 5;
      for (let i = 0; i < N; i++) {
        const a = (r.len * i) / N,
          b = (r.len * (i + 1)) / N,
          p = (s: number, d: number, y: number): V3 => {
            const c = t.at(r.s + s);
            return [c.x - c.tz * d, c.y + y, c.z + c.tx * d];
          },
          l = r.d - r.w / 2,
          q = r.d + r.w / 2,
          h = (s: number) => t.ramp(r.s + s - 1e-4, r.d) + 0.03,
          c = i % 2 ? '#b58a55' : '#a97d49';
        m.quad(p(a, l, h(a)), p(a, q, h(a)), p(b, q, h(b)), p(b, l, h(b)), i === N - 1 ? '#a33a2a' : c);
        m.quad(p(b, l, 0), p(a, l, 0), p(a, l, h(a)), p(b, l, h(b)), '#8a6337');
        m.quad(p(a, q, 0), p(b, q, 0), p(b, q, h(b)), p(a, q, h(a)), '#8a6337');
        if (i === N - 1) m.quad(p(b, q, 0), p(b, l, 0), p(b, l, h(b)), p(b, q, h(b)), '#8a6132');
      }
    }
    yield;
    // Finish gantry.
    const f = t.at(t.finish),
      ry = Math.atan2(-f.tx, -f.tz);
    if (!this.yc) {
      m.at(M.makeRotationFromEuler(E.set(0, ry, 0)).setPosition(f.x, f.y, f.z));
      for (const x of [-6.6, 6.6]) {
        m.box(x, 2.9, 0, 0.32, 5.8, 0.32, '#c9ccce');
        m.box(x, 0.2, 0, 1, 0.4, 1, '#3a3c40');
      }
      m.box(0, 5.2, 0, 13.4, 0.14, 0.24, '#c9ccce');
      m.box(0, 3.9, 0, 13.4, 0.12, 0.2, '#c9ccce');
      m.at(null);
    }
    // Street-name signs on the corners, and the stop sign at the foot of the crooked block.
    const S = this.hill.meta.s,
      sign = (s: number, d: number, texts: string[]) => {
        const p = t.point(s, d),
          a = t.at(s),
          r = Math.atan2(-a.tx, -a.tz);
        m.tube([p.x, p.y - 0.5, p.z], [p.x, p.y + 3.3, p.z], 0.05, 0.05, '#7d8388', 6);
        texts.forEach((x, i) => {
          const o = new THREE.Mesh(
            plain(new THREE.PlaneGeometry(1.5, 0.36), 0.35),
            mat({ map: label(x, { bg: '#f8f8f4', fg: '#16181a', border: '#16181a', w: 512, h: 122 }), double: true }),
          );
          o.position.set(p.x, p.y + 3.1 - i * 0.42, p.z);
          o.rotation.y = r + (i ? Math.PI / 2 : 0);
          this.root.add(o);
        });
      };
    {
      sign(S.mississippi + 10.5, 7.4, ['20th St', 'Mississippi']);
      sign(S.pennsylvania + 10.5, -7.2, ['20th St', 'Pennsylvania']);
      sign(S.tennessee + 10.5, 7.2, ['20th St', 'Tennessee']);
      sign(S.third + 10.5, -7.2, ['20th St', '3rd St']);
      sign(S.illinois + 10.5, 7.2, ['20th St', 'Illinois']);
    }
    yield;
    // Cable car rails and the slot between them, laid over Hyde.
    const th = this.hill.i16('tram_h'),
      tp = this.hill.f32('tram_p'),
      rail = new Mesher().use(L.NONE, 0.24, 1);
    let o0 = 0;
    for (const n of th) {
      for (let i = 0; i < n - 1; i++) {
        const a = o0 + i * 3,
          b = a + 3;
        if (Math.abs(tp[a + 2]) > 150) continue;
        const dx = tp[b] - tp[a],
          dz = tp[b + 2] - tp[a + 2],
          L = Math.hypot(dx, dz) || 1,
          rx = -dz / L,
          rz = dx / L;
        for (const [off, w, c] of [
          [-0.55, 0.045, '#e3e5e6'],
          [0.55, 0.045, '#e3e5e6'],
          [0, 0.03, '#1d1f22'],
        ] as const) {
          const q = (k: number, d: number): V3 => [
            tp[k] + rx * (off + d),
            tp[k + 1] + 0.07,
            tp[k + 2] + rz * (off + d),
          ];
          rail.quad(q(a, -w), q(a, w), q(b, w), q(b, -w), c);
        }
      }
      o0 += n * 3;
    }
    if (th.length) this.root.add(new THREE.Mesh(rail.build(), mat({ offset: -4, lightmap: true })));
    yield;
    const lamps = this.hill.f32('lamps'),
      lm = new Mesher().use(L.NONE, 0.45, 0.2);
    lm.tube([0, -0.3, 0], [0, 5.6, 0], 0.09, 0.055, '#2c3833', 6, false);
    lm.tube([0, 5.5, 0], [0, 5.75, 1.3], 0.045, 0.04, '#2c3833', 5, false);
    lm.box(0, 5.72, 1.5, 0.26, 0.14, 0.6, '#e9e4d2');
    const lo = this.inst(lm.build(), mat(), lamps.length / 4, 'lamps');
    for (let i = 0; i < lamps.length / 4; i++)
      this.set(lo, i, lamps[i * 4], lamps[i * 4 + 1], lamps[i * 4 + 2], lamps[i * 4 + 3], 1, 1, 1);
    lo.computeBoundingSphere();
    cast(lo);
    yield;
    for (const _ of this.wires()) yield _;
    this.root.add(cast(new THREE.Mesh(m.build(), mat())));
    if (this.yc) return;
    const ban = new THREE.Mesh(
      plain(new THREE.PlaneGeometry(13, 1.2), 0.8),
      mat({ map: label('FINISH', { bg: '#a8321f', fg: '#f4ead8', w: 1024, h: 96, size: 84 }) }),
    );
    ban.position.set(f.x, f.y + 4.55, f.z);
    ban.rotation.y = ry;
    const back = ban.clone();
    back.rotation.y = ry + Math.PI;
    ban.translateZ(0.12);
    back.translateZ(0.12);
    this.root.add(ban, back);
    yield;
    this.cable = cableCar();
    this.root.add(this.cable);
    this.cableAt(0);
  }
  /** Timber poles with crossarms, and the web of wires every San Francisco street lives under. */
  private *wires(): Generator {
    const t = this.track,
      S = this.hill.meta.s,
      m = new Mesher(),
      w = new Mesher().use(L.NONE, 0.8),
      ends: THREE.Vector3[][] = [],
      spots: [number, number][] = [];
    w.aoNow = 0.6;
    const B = this.hill.meta.bridge,
      H = this.hill.meta.hall,
      from = this.yc ? S.mississippi + 13 : S.leav + 13,
      to = this.yc ? H![0] - 14 : S.mason - 8;
    for (let s = from; s < to; s += 37)
      if (!B || s < B[0] - 8 || s > B[1] + 2) spots.push([t.crossing(s) < 11 ? s + 14 : s, 1]);
    const put = (s: number, side: number) => {
      const a = t.at(s),
        d = side * (a.hw + this.hill.meta.walk - 0.02),
        x = a.x - a.tz * d,
        z = a.z + a.tx * d,
        y = a.y;
      m.use(L.bark);
      m.tube([x, y - 0.6, z], [x + 0.05, y + 9.4, z], 0.16, 0.11, '#a08c78', 8);
      m.use(L.smooth, 0.8);
      const e: THREE.Vector3[] = [];
      for (const [h, l] of [
        [8.9, 1.15],
        [8.2, 0.95],
      ] as const) {
        m.tube([x + a.tz * l, y + h, z - a.tx * l], [x - a.tz * l, y + h, z + a.tx * l], 0.055, 0.055, '#6b5a49', 5);
        for (const k of [-0.9, -0.35, 0.35, 0.9]) {
          const q = k * l;
          m.tube(
            [x + a.tz * q, y + h, z - a.tx * q],
            [x + a.tz * q, y + h + 0.17, z - a.tx * q],
            0.035,
            0.03,
            '#4f6a62',
            5,
          );
          e.push(new THREE.Vector3(x + a.tz * q, y + h + 0.17, z - a.tx * q));
        }
      }
      m.use(L.NONE, 0.5, 0.4);
      m.tube([x + 0.25, y + 6.5, z], [x + 0.25, y + 7.3, z], 0.2, 0.2, '#7f8583', 10);
      e.push(new THREE.Vector3(x, y + 6.3, z), new THREE.Vector3(x, y + 5.9, z));
      return e;
    };
    const P: number[] = [],
      T: number[] = [],
      K: number[] = [],
      R: number[] = [],
      I: number[] = [];
    const span = (a: THREE.Vector3, b: THREE.Vector3, sag: number, r: number) => {
      const M = 14,
        n0 = R.length;
      for (let i = 0; i <= M; i++) {
        const u = i / M;
        for (const k of [-1, 1]) {
          P.push(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u - sag * 4 * u * (1 - u), a.z + (b.z - a.z) * u);
          T.push(b.x - a.x, b.y - a.y - sag * 4 * (1 - 2 * u), b.z - a.z);
          K.push(k);
          R.push(r);
        }
        if (i) {
          const j = n0 + i * 2;
          I.push(j - 2, j - 1, j, j, j - 1, j + 1);
        }
      }
      const N = 9;
      let p: V3 = [a.x, a.y, a.z];
      for (let i = 1; i <= N; i++) {
        const u = i / N,
          q: V3 = [a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u - sag * 4 * u * (1 - u), a.z + (b.z - a.z) * u];
        w.tube(p, q, r, r, '#0d0e10', 3, false);
        p = q;
      }
    };
    for (const [s, side] of spots) {
      ends.push(put(s, side));
      if (full()) yield;
    }
    for (let i = 1; i < ends.length; i++)
      if (spots[i][0] - spots[i - 1][0] < 60)
        ends[i].forEach((e, k) => span(ends[i - 1][k], e, k < 8 ? 0.55 : 0.8, k < 8 ? 0.011 : 0.022));
    // Service drops fan out to the houses across the street.
    yield;
    spots.forEach(([s, side], i) => {
      for (let k = 0; k < 4; k++) {
        const q = s - 12 + k * 8,
          a = t.at(q),
          d = -side * (a.hw + this.hill.meta.walk + 0.3);
        span(
          ends[i][8 + (k % 2)],
          new THREE.Vector3(a.x - a.tz * d, a.y + 6.6 + ((k * 7) % 3) * 0.7, a.z + a.tx * d),
          0.5,
          0.012,
        );
      }
    });
    const o = new THREE.Mesh(m.build(), mat());
    o.name = 'poles';
    const l = new THREE.Mesh(w.build(), mat());
    l.name = 'wire-shadows';
    this.root.add(cast(o), cast(l));
    l.layers.disable(0);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(T, 3));
    g.setAttribute('side', new THREE.Float32BufferAttribute(K, 1));
    g.setAttribute('thick', new THREE.Float32BufferAttribute(R, 1));
    g.setIndex(I);
    const q = new THREE.Mesh(g, wireMat());
    q.name = 'wires';
    q.renderOrder = 1;
    this.root.add(q);
  }
  /** The cable car trundles off up Hyde just as you drop in. */
  cableAt(time: number) {
    if (!this.cable) return;
    const p = this.hill.f32('tram_p'),
      n = this.hill.i16('tram_h')[0],
      want = 13.5 + time * 4.2; // z along Hyde, climbing south, away from the crossing
    this.cable.visible = Math.abs(want) < 230;
    if (!this.cable.visible) return;
    const on = (z: number, out: THREE.Vector3) => {
      for (let i = 0; i < n - 1; i++) {
        const a = i * 3,
          z0 = p[a + 2],
          z1 = p[a + 5];
        if ((z - z0) * (z - z1) <= 0 && z0 !== z1) {
          const t = (z - z0) / (z1 - z0);
          return out.set(p[a] + (p[a + 3] - p[a]) * t, p[a + 1] + (p[a + 4] - p[a + 1]) * t + 0.02, z);
        }
      }
      return out.set(0, 86, z);
    };
    const front = on(want - 3, this.P),
      back = on(want + 3, this.S);
    this.cable.position.addVectors(front, back).multiplyScalar(0.5);
    this.cable.lookAt(front.x, front.y, front.z);
    this.S.set(1, 1, 1);
  }

  private bay() {
    const v = this.hill.i16('bay_v'),
      pos = Float32Array.from(v, (a) => a / (this.hill.meta.bayK ?? 3)),
      g = new THREE.BufferGeometry(),
      n = pos.length / 3;
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(this.hill.u16('bay_i'), 1));
    g.computeVertexNormals();
    plain(g, 0.95);
    const col = new Uint8Array(n * 3);
    for (let i = 0; i < n; i++) {
      const c = mixC('#7a7446', '#3f5236', Math.min(1, Math.abs(Math.sin(pos[i * 3] * 0.004) + pos[i * 3 + 1] / 260)));
      for (let k = 0; k < 3; k++) col[i * 3 + k] = c[k] * 255;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    const o = new THREE.Mesh(g, mat({ haze: 0.8 }));
    o.name = 'bay';
    this.root.add(o);
  }
  /** Street trees are solid to whoever comes flying at them. */
  private trunks() {
    const t = this.hill.i16('trees'),
      T = this.track,
      tilt = this.hill.meta.tilt ?? -0.17;
    for (let i = 0; i < t.length; i += 4) {
      const x = t[i] / 20,
        z = t[i + 2] / 20;
      if (Math.abs(z - x * tilt) > 16) continue;
      const l = T.locateGlobal(x, z);
      if (Math.abs(l.d) < l.hw + this.hill.meta.walk + 0.3 && l.s > T.start - 5 && l.s < T.finish + 30)
        T.fixed.push({ s: l.s, d: l.d, hs: 0.14, hd: 0.14, h: 2.4 });
    }
  }
  /** Someone has hit this parked car: it rocks on its springs, and if you hit it hard enough the alarm goes off. */
  rock(id: number, k: number, time: number, side = 1, alarm = false) {
    if (this.rocked.length < 12 && this.kerb[id]) this.rocked.push({ id, k, t: time, side, alarm });
  }
  settle() {
    for (const r of this.rocked) r.k = 0;
    this.sway(0);
    this.rocked = [];
  }
  private rocked: { id: number; k: number; t: number; side: number; alarm: boolean }[] = [];
  private kerb: { o: THREE.InstancedMesh; i: number; m: THREE.Matrix4; kind: number }[] = [];
  /** The one car whose alarm is going. */
  readonly hazards = new Hazards();
  private sway(time: number) {
    if (!this.rocked.length) return;
    this.hazards.off();
    for (const r of this.rocked) {
      const c = this.kerb[r.id],
        u = time - r.t,
        on = u > 0 && u < 4,
        e = on ? r.k * Math.exp(-1.9 * u) : 0;
      this.Q.setFromEuler(new THREE.Euler(0.018 * e * Math.sin(u * 14), 0, r.side * 0.075 * e * Math.sin(u * 10.5)));
      this.M.compose(this.P.set(0, -0.045 * e * Math.sin(u * 13), 0), this.Q, this.S.set(1, 1, 1)).premultiply(c.m);
      c.o.setMatrixAt(c.i, this.M);
      c.o.instanceMatrix.needsUpdate = true;
      if (r.alarm && r.k > 0) this.hazards.show(c.kind, this.M, u);
    }
  }
  /** Tourists by the flower beds, neighbours on the pavement, a small crowd at the finish. */
  private people() {
    const t = this.track,
      W = this.hill.meta.walk,
      [c0, c1] = this.hill.meta.crooked,
      r = rng(77),
      at: [number, number, number][] = [],
      shirts = ['#5b6b7a', '#8a3b32', '#d8d2c4', '#2f3d4a', '#6f7d5c', '#b08a4a', '#3a3a3d', '#93a4ad'];
    const H = this.hill.meta.hall;
    for (let s = t.start - 9; s < t.finish + 34; s += 5 + r() * 13) {
      if (s > c0 - 1 && s < c1 + 2) continue;
      if (t.crossing(s) < 11 || (H && s > H[0] - 3 && s < H[1] + 3) || t.edge(s) < t.at(s).hw + W - 0.4) continue;
      const sd = r() < 0.5 ? -1 : 1,
        d = sd * (t.at(s).hw + 0.7 + r() * (W - 1.3));
      at.push([s, d, r() * 6.28]);
      if (r() < 0.35) at.push([s + 0.8, d + 0.15, r() * 6.28]);
    }
    if (!this.yc)
      for (const e of [c0 - 4.5, c1 + 4])
        for (let i = 0; i < 6; i++) {
          const sd = i % 2 ? 1 : -1;
          at.push([e + r() * 2, sd * (t.at(e).hw + 1.1 + r() * 1.6), Math.atan2(-sd, e < c1 ? 1 : -1) + r() * 0.8]);
        }
    if (!this.yc)
      for (let i = 0; i < 22; i++) {
        const sd = i % 2 ? 1 : -1;
        at.push([
          t.finish - 7 + i * 0.75 + r() * 0.4,
          sd * (t.at(t.finish).hw + 0.5 + r() * 0.9),
          Math.atan2(-sd, -0.7) + (r() - 0.5) * 0.5,
        ]);
      }
    const m = mat(),
      kinds = crowd(),
      lists: (typeof at)[] = kinds.map(() => []);
    at.forEach((p) => {
      const cheer = Math.abs(p[0] - t.finish) < 12,
        k = cheer ? (r() < 0.6 ? 2 : 3) : r() < 0.5 ? 0 : 1;
      lists[k].push(p);
    });
    lists.forEach((l, k) => {
      const o = this.inst(kinds[k], m, l.length, `people-${k}`);
      l.forEach(([s, d, a], i) => {
        const p = t.point(s, d),
          b = t.at(s),
          h = 0.94 + r() * 0.1;
        t.fixed.push({ s, d, hs: 0.17, hd: 0.17, h: 1.6 });
        o.setMatrixAt(
          i,
          this.M.compose(
            this.P.set(p.x, t.height(s, d), p.z),
            this.Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -(Math.atan2(b.tz, b.tx) + a)),
            this.S.set(h, h, h),
          ),
        );
        o.setColorAt(i, this.C.set(shirts[Math.floor(r() * shirts.length)]));
      });
      this.S.set(1, 1, 1);
      o.computeBoundingSphere();
      this.visibility.add(o);
      this.root.add(cast(o));
    });
  }
  /** Per-frame upkeep. Only chunks along the path near the camera stay on. */
  update(s: number, time: number) {
    for (const c of this.chunks) {
      c.o.visible = c.s1 > s - 70 && c.s0 < s + (shared.uFog.value > 0.02 ? 190 : 330);
      if (!c.o.visible) continue;
      const gap = c.s0 - s;
      if (c.full) {
        const k = Math.max(0, 1 - Math.max(0, gap) / (this.reach * 0.62));
        (c.o as THREE.InstancedMesh).count = Math.round(c.full * k * this.lush);
        c.o.visible = k > 0;
      } else if (c.far) (c.o as THREE.Mesh).geometry = gap > this.reach * 0.28 ? c.far : c.near!;
      else for (const k of c.o.children) if (k.userData.trim) k.visible = gap < this.reach;
    }
    shared.uTime.value = time;
    this.sway(time);
    this.yc?.update(s, time);
    if (this.movingHi) this.traffic(time);
    if (this.cable) this.cableAt(time);
  }
  /** Everything but the cable car stays put, so three.js need not work out its place every frame. */
  freeze() {
    this.root.updateMatrixWorld(true);
    for (const o of this.root.children.flatMap((q) => (q.userData.stage ? q.children : [q])))
      if (o !== this.cable && !o.userData.lively)
        o.traverse((k) => {
          k.matrixAutoUpdate = k.matrixWorldAutoUpdate = false;
        });
  }
  quality(tier: 0 | 1 | 2) {
    this.reach = [90, 150, 220][tier];
    this.lush = [0.3, 0.6, 1][tier];
    for (const e of this.extras) e.mesh.count = Math.round(e.full * [0.45, 0.75, 1][tier]);
    shared.uHi.value = tier ? 1 : 0;
  }
}
