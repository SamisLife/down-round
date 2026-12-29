// Level 5, the IPO: 20th Street by night as a stock chart. Red and green candles, bears, bulls, and a bell that opens when you jump through it.
// Everything that moves goes by ride time or by how far along you are, so a replay shows what you saw.
import * as THREE from 'three';
import { candleAt, type MovingCar, type Ramp } from '../../shared/course.ts';
import { rampAt } from '../../shared/track.ts';
import { L, Mesher, scaleC } from './geo.ts';
import { UNFILM, flatMat, mat, shared } from './material.ts';
import { cast } from './light.ts';
import { ORANGE, art, mark, say, type G } from './signs.ts';
import { glowMat, lampGlow, smudge } from './night.ts';
import { skin, type Egg } from './blob.ts';
import type { Startup } from './startups.ts';

type V3 = readonly [number, number, number];
const INK = '#20242a',
  PAPER = '#fbf9f4',
  GOLD = '#f2b23e',
  M4 = THREE.Matrix4;
const ease = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A lump on its own, for eyes and noses. */
function lump(m: Mesher, x: number, y: number, z: number, a: number, b: number, c: number, col: string, tilt = 0) {
  const g = new THREE.SphereGeometry(1, 14, 10).scale(a, b, c);
  if (tilt) g.rotateX(tilt);
  g.translate(x, y, z);
  const k = new THREE.Color(col),
    v: V3 = [k.r, k.g, k.b];
  m.geometry(g, () => v);
}
const egg = (x: number, y: number, z: number, a: number, b: number, c: number, col: string, lean = 0): Egg => ({
    p: [x, y, z],
    r: [a, b, c],
    c: col,
    lean,
  }),
  both = (f: (s: number) => Egg[]) => [...f(-1), ...f(1)];
interface Beast {
  body: THREE.BufferGeometry;
  leg: THREE.BufferGeometry;
  hips: V3[];
}
/** Head end is -z. Legs are separate, so that they can walk. */
function* bear(): Generator<unknown, Beast> {
  const m = new Mesher().use(L.NONE, 0.95),
    fur = '#6a4529',
    dark = '#3f2918',
    tan = '#b48a60',
    warm = '#7d5534';
  yield* skin(
    m,
    [
      egg(0, 0.86, 0.16, 0.37, 0.38, 0.62, fur),
      egg(0, 0.93, 0.55, 0.35, 0.35, 0.36, fur),
      egg(0, 1.05, -0.28, 0.33, 0.36, 0.36, warm),
      egg(0, 0.86, -0.38, 0.3, 0.3, 0.26, fur),
      egg(0, 1.06, -0.62, 0.22, 0.23, 0.26, fur),
      egg(0, 1.12, -0.88, 0.215, 0.205, 0.2, warm),
      egg(0, 1.02, -1.08, 0.105, 0.088, 0.15, tan),
      egg(0, 0.965, -1.03, 0.085, 0.05, 0.11, tan),
      egg(0, 0.98, 0.9, 0.075, 0.075, 0.07, dark),
      ...both((s) => [
        egg(s * 0.155, 1.3, -0.8, 0.075, 0.085, 0.04, fur),
        egg(s * 0.12, 1.02, -0.92, 0.1, 0.09, 0.09, fur),
        egg(s * 0.23, 0.74, -0.34, 0.15, 0.24, 0.17, fur),
        egg(s * 0.22, 0.74, 0.56, 0.17, 0.24, 0.2, fur),
      ]),
    ],
    0.054,
    0.13,
  );
  for (const s of [-1, 1]) lump(m, s * 0.155, 1.3, -0.836, 0.042, 0.05, 0.016, tan);
  m.use(L.NONE, 0.12);
  lump(m, 0, 1.065, -1.222, 0.046, 0.034, 0.03, '#121012');
  for (const s of [-1, 1]) {
    lump(m, s * 0.088, 1.155, -1.066, 0.034, 0.036, 0.024, '#ffffff');
    lump(m, s * 0.083, 1.152, -1.086, 0.019, 0.021, 0.012, '#0b0b0d');
    m.tube([s * 0.035, 1.205, -1.085], [s * 0.145, 1.238, -1.02], 0.016, 0.013, dark, 5);
  } // not impressed
  m.use(L.NONE, 0.6);
  m.box(0, 0.86, -0.915, 0.1, 0.09, 0.07, '#e02b26');
  m.box(0, 0.64, -0.9, 0.16, 0.38, 0.03, '#e02b26', [0.5, 1]);
  const l = new Mesher().use(L.NONE, 0.95);
  yield* skin(
    l,
    [
      egg(0, 0.04, 0, 0.145, 0.24, 0.16, fur),
      egg(0, -0.24, 0.01, 0.115, 0.24, 0.12, fur),
      egg(0, -0.49, -0.05, 0.125, 0.085, 0.18, dark),
    ],
    0.05,
    0.1,
  );
  l.use(L.NONE, 0.3);
  for (const x of [-0.07, -0.024, 0.024, 0.07])
    l.tube([x, -0.49, -0.2], [x, -0.545, -0.27], 0.014, 0.003, '#d8cdb8', 5);
  return {
    body: m.build(),
    leg: l.build(),
    hips: [
      [0.23, 0.58, -0.36],
      [-0.23, 0.58, -0.36],
      [0.23, 0.58, 0.56],
      [-0.23, 0.58, 0.56],
    ],
  };
}
/** Bronze, like the one on Wall Street, only later for something. */
function* bull(): Generator<unknown, Beast> {
  const m = new Mesher().use(L.NONE, 0.34, 0.55),
    c = '#c07f38',
    d = '#8c5826';
  yield* skin(
    m,
    [
      egg(0, 1.0, 0.32, 0.36, 0.38, 0.62, c),
      egg(0, 1.05, 0.78, 0.34, 0.36, 0.32, c),
      egg(0, 1.12, -0.3, 0.42, 0.46, 0.44, c),
      egg(0, 1.42, -0.32, 0.22, 0.2, 0.34, c),
      egg(0, 1.1, -0.74, 0.27, 0.31, 0.28, c),
      egg(0, 0.98, -1.03, 0.19, 0.21, 0.24, c, 0.45),
      egg(0, 0.8, -1.22, 0.125, 0.105, 0.13, d),
      egg(0, 0.72, -0.66, 0.09, 0.22, 0.2, c),
      ...both((s) => [
        egg(s * 0.27, 1.08, -0.94, 0.14, 0.045, 0.06, d),
        egg(s * 0.25, 0.86, -0.4, 0.16, 0.28, 0.2, c),
        egg(s * 0.23, 0.88, 0.76, 0.17, 0.3, 0.23, c),
      ]),
    ],
    0.054,
    0.11,
  );
  for (const s of [-1, 1]) {
    m.use(L.NONE, 0.25);
    let p: V3 = [s * 0.13, 1.17, -1.0],
      r = 0.055;
    for (const q of [
      [s * 0.36, 1.23, -1.05],
      [s * 0.5, 1.36, -1.17],
      [s * 0.52, 1.53, -1.32],
    ] as V3[]) {
      const n = r === 0.055 ? 0.046 : r === 0.046 ? 0.03 : 0.004;
      m.tube(p, q, r, n, '#f1e6cc', 9);
      p = q;
      r = n;
    }
    m.use(L.NONE, 0.1);
    lump(m, s * 0.135, 1.06, -1.18, 0.034, 0.034, 0.03, '#ffffff');
    lump(m, s * 0.138, 1.056, -1.203, 0.018, 0.02, 0.014, '#0b0b0d');
  }
  m.use(L.NONE, 0.2, 1);
  const ring = new THREE.TorusGeometry(0.06, 0.012, 6, 16).translate(0, 0.72, -1.33);
  m.geometry(ring, () => [0.9, 0.7, 0.25]);
  m.use(L.NONE, 0.36, 0.55);
  m.tube([0, 1.24, 1.04], [0.04, 1.42, 1.22], 0.03, 0.024, c, 6);
  m.tube([0.04, 1.42, 1.22], [0.14, 1.36, 1.42], 0.024, 0.018, c, 6);
  lump(m, 0.17, 1.3, 1.47, 0.05, 0.09, 0.05, d);
  m.use(L.NONE, 0.6);
  m.box(0, 0.62, -0.9, 0.15, 0.34, 0.03, '#10a35a', [0.5, 1]);
  const l = new Mesher().use(L.NONE, 0.34, 0.55);
  yield* skin(
    l,
    [
      egg(0, 0.04, 0, 0.135, 0.22, 0.15, c),
      egg(0, -0.22, 0.03, 0.085, 0.22, 0.09, c),
      egg(0, -0.45, 0, 0.072, 0.18, 0.075, c),
    ],
    0.042,
    0.08,
  );
  l.use(L.NONE, 0.5);
  l.tube([0, -0.55, 0], [0, -0.66, -0.02], 0.08, 0.1, '#2b211a', 10);
  return {
    body: m.build(),
    leg: l.build(),
    hips: [
      [0.24, 0.7, -0.42],
      [-0.24, 0.7, -0.42],
      [0.22, 0.7, 0.76],
      [-0.22, 0.7, 0.76],
    ],
  };
}
interface Herd {
  body: THREE.InstancedMesh;
  legs: THREE.InstancedMesh;
  hips: V3[];
}

/** A picture that runs along on a loop. */
function runner(map: THREE.Texture) {
  map.wrapS = THREE.RepeatWrapping;
  map.needsUpdate = true;
  const m = flatMat({ map, brand: true }),
    go = { value: 0 };
  m.uniforms.uGo = go;
  m.vertexShader = m.vertexShader
    .replace('varying vec2 vUv;', 'varying vec2 vUv; uniform float uGo;')
    .replace('vUv = uv;', 'vUv = uv + vec2(uGo, 0.0);');
  return { m, go };
}

export class Ipo {
  private k: Startup;
  private bears?: Herd;
  private bulls?: Herd;
  private sticks?: THREE.InstancedMesh;
  private wicks?: THREE.InstancedMesh;
  private pools?: THREE.InstancedMesh;
  private halves: THREE.Group[] = [];
  private sided: { o: THREE.Object3D; s: number; side: number }[] = [];
  private tape?: { value: number };
  private sky?: THREE.Points;
  private m = new M4();
  private n = new M4();
  private p = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3(1, 1, 1);
  /** When you went through the bell. Set by the game. */
  rang = -1;
  constructor(k: Startup) {
    this.k = k;
  }

  private V(s: number, d: number, y: number): V3 {
    const a = this.k.t.at(s);
    return [a.x - a.tz * d, a.y + y, a.z + a.tx * d];
  }
  private up(r: Ramp) {
    return (s: number) => rampAt([r], Math.max(r.s + 1e-3, Math.min(r.s + r.len - 1e-3, s)), r.d) + 0.03;
  }
  private solid(m: Mesher, r: Ramp, col: string) {
    const h = this.up(r),
      l = r.d - r.w / 2,
      q = r.d + r.w / 2,
      N = 8,
      V = this.V.bind(this);
    for (let i = 0; i < N; i++) {
      const a = r.s + (r.len * i) / N,
        b = r.s + (r.len * (i + 1)) / N;
      m.quad(V(b, l, -0.05), V(a, l, -0.05), V(a, l, h(a) - 0.01), V(b, l, h(b) - 0.01), col);
      m.quad(V(a, q, -0.05), V(b, q, -0.05), V(b, q, h(b) - 0.01), V(a, q, h(a) - 0.01), col);
    }
    const b = r.s + r.len;
    m.quad(V(b, q, -0.05), V(b, l, -0.05), V(b, l, h(b) - 0.01), V(b, q, h(b) - 0.01), scaleC(col, 0.8));
  }
  /** Two lit lines up the edges of a ramp, and one along its lip. */
  private edges(m: Mesher, r: Ramp, w = 0.08) {
    const h = this.up(r),
      N = 8,
      V = this.V.bind(this);
    for (const e of [-1, 1])
      for (let i = 0; i < N; i++) {
        const a = r.s + (r.len * i) / N,
          b = r.s + (r.len * (i + 1)) / N,
          x = r.d + (e * r.w) / 2;
        m.quad(
          V(a, x - w, h(a) + 0.03),
          V(a, x + w, h(a) + 0.03),
          V(b, x + w, h(b) + 0.03),
          V(b, x - w, h(b) + 0.03),
          '#ffffff',
        );
      }
    const b = r.s + r.len;
    m.quad(
      V(b - w * 2, r.d - r.w / 2, h(b) + 0.03),
      V(b - w * 2, r.d + r.w / 2, h(b) + 0.03),
      V(b, r.d + r.w / 2, h(b) + 0.03),
      V(b, r.d - r.w / 2, h(b) + 0.03),
      '#ffffff',
    );
  }

  *build(): Generator {
    const k = this.k,
      S = k.S,
      ramp = (l: string) => k.course.ramps.filter((r) => r.look === l),
      m = new Mesher(),
      hot = (r: number, g: number, b: number) => {
        const q = flatMat({});
        q.uniforms.uC.value.setRGB(r, g, b);
        return q;
      };
    for (const o of lampGlow(k.t.hill, k.t)) k.add(o, 'mark-lamps', -99, 9999);
    yield;
    yield* k.signs();
    yield;
    {
      // The S-1: a stack of paper as thick as a step.
      const r = ramp('filing')[0];
      m.use(L.NONE, 0.8);
      this.solid(m, r, '#d9d4c6');
      m.use(L.NONE, 0.7);
      for (let i = 1; i < 9; i++)
        for (const e of [-1, 1]) {
          const y = (i / 9) * r.h,
            s0 = r.s + r.len * (0.12 + (0.86 * i) / 9),
            x = r.d + e * (r.w / 2 + 0.012),
            a = this.V(s0, x, y),
            b = this.V(r.s + r.len, x, y);
          m.tube(a, b, 0.012, 0.012, '#8f8a7c', 4, false);
        }
      k.decal(
        r.s,
        r.len,
        r.d,
        r.w,
        k.words(680, 960, (g, w, h, ai) => {
          g.fillStyle = PAPER;
          g.fillRect(0, 0, w, h);
          g.strokeStyle = INK;
          g.lineWidth = 6;
          g.strokeRect(26, 26, w - 52, h - 52);
          say(g, ai ? 'FORM S-AI' : 'FORM S-1', w / 2, h * 0.15, 150, INK, w * 0.86);
          say(g, 'REGISTRATION STATEMENT', w / 2, h * 0.27, 48, '#5f6368', w * 0.84);
          g.fillStyle = INK;
          g.fillRect(60, h * 0.325, w - 120, 5);
          say(g, 'RISK FACTORS', w / 2, h * 0.41, 86, '#d0261c', w * 0.84);
          for (const [i, t] of (ai
            ? ['The model', 'The other model', 'Electricity']
            : ['The hill', 'The bears', 'The founder']
          ).entries())
            say(g, `${i + 1}. ${t}`, w / 2, h * (0.54 + i * 0.105), 76, INK, w * 0.82);
          say(g, '312 more pages inside', w / 2, h * 0.9, 42, '#5f6368', w * 0.8, 700);
        }),
        'filing',
        this.up(r),
      );
    }
    yield;
    {
      // Green candles, lying down so that you can ride up them. Each run puts them on one side or the other.
      const face = art(420, 660, (g, w, h) => {
          const b = g.createLinearGradient(0, h, 0, 0);
          b.addColorStop(0, '#067a41');
          b.addColorStop(1, '#19e07e');
          g.fillStyle = b;
          g.fillRect(0, 0, w, h);
          g.fillStyle = '#ffffff';
          g.beginPath();
          g.moveTo(w / 2, h * 0.09);
          g.lineTo(w * 0.88, h * 0.42);
          g.lineTo(w * 0.64, h * 0.42);
          g.lineTo(w * 0.64, h * 0.66);
          g.lineTo(w * 0.36, h * 0.66);
          g.lineTo(w * 0.36, h * 0.42);
          g.lineTo(w * 0.12, h * 0.42);
          g.closePath();
          g.fill();
          say(g, 'UP ONLY', w / 2, h * 0.82, 104, '#fff', w * 0.88);
        }),
        trim = hot(0.5, 2.4, 1.1);
      for (const r0 of ramp('green'))
        for (const side of [-1, 1]) {
          const r = { ...r0, d: side * Math.abs(r0.d) },
            q = new Mesher().use(L.NONE, 0.4),
            e = new Mesher(),
            keep = (o: THREE.Object3D) => {
              this.sided.push({ o, s: r.s, side });
            };
          this.solid(q, r, '#0a8f4e');
          this.edges(e, r);
          keep(k.add(cast(new THREE.Mesh(q.build(), mat()), 'solid', true), 'green', r.s, r.s + r.len, true));
          keep(k.add(new THREE.Mesh(e.build(), trim), 'green', r.s, r.s + r.len, true));
          keep(k.decal(r.s, r.len, r.d, r.w, face, 'green', this.up(r)));
        }
    }
    yield;
    {
      // Red ones stand up. They are LED walls: solid colour, brighter at the rim.
      const n = S.candles!.length,
        face = art(128, 256, (g, w, h) => {
          g.fillStyle = '#d3170f';
          g.fillRect(0, 0, w, h);
          g.strokeStyle = '#ff6a58';
          g.lineWidth = 12;
          g.strokeRect(6, 6, w - 12, h - 12);
          g.fillStyle = 'rgba(0,0,0,.16)';
          for (let y = 0; y < h; y += 8) g.fillRect(0, y, w, 2);
          g.fillStyle = '#ffd9d3';
          g.beginPath();
          g.moveTo(w * 0.28, h * 0.44);
          g.lineTo(w * 0.72, h * 0.44);
          g.lineTo(w / 2, h * 0.6);
          g.closePath();
          g.fill();
        });
      const many = (g: THREE.BufferGeometry, mt: THREE.Material, name: string) => {
        const o = new THREE.InstancedMesh(g, mt, n);
        o.frustumCulled = false;
        return k.add(o, name, 150, 660, true);
      };
      this.sticks = many(
        new THREE.BoxGeometry(0.92, 1, 0.92).translate(0, 0.5, 0),
        flatMat({ map: face, brand: true }),
        'candles',
      );
      this.wicks = many(
        new THREE.CylinderGeometry(0.045, 0.045, 1, 6).translate(0, 0.5, 0),
        hot(1.5, 0.32, 0.24),
        'wicks',
      );
      this.pools = many(
        new THREE.PlaneGeometry(5.4, 5.4).rotateX(-Math.PI / 2),
        glowMat(smudge(), 1.0, 0.16, 0.1, 0.42),
        'pools',
      );
      this.pools.renderOrder = 2;
    }
    yield;
    {
      // The big one: a runway, a ramp, and the moon at the end of it.
      const r = ramp('bell')[0],
        e = new Mesher(),
        lip = r.s + r.len;
      m.use(L.NONE, 0.5, 0.3);
      this.solid(m, r, '#2a3468');
      this.edges(e, r, 0.1);
      for (let s = r.s - 46; s < r.s; s += 4)
        for (const d of [-3.7, 3.7]) {
          const p = this.V(s, d, 0.09);
          e.box(p[0], p[1], p[2], 0.34, 0.09, 0.16, '#ffffff');
        }
      k.add(new THREE.Mesh(e.build(), hot(2.6, 1.9, 1.0)), 'runway', r.s - 46, lip, false);
      k.decal(
        r.s,
        r.len,
        r.d,
        r.w,
        k.words(700, 1200, (g, w, h, ai) => {
          const b = g.createLinearGradient(0, h, 0, 0);
          b.addColorStop(0, '#0b1020');
          b.addColorStop(1, '#27346a');
          g.fillStyle = b;
          g.fillRect(0, 0, w, h);
          g.fillStyle = '#fff';
          for (let i = 0; i < 60; i++) g.fillRect((i * 97) % w, (i * 211) % h, 3, 3);
          g.fillStyle = '#f5ecd2';
          g.beginPath();
          g.arc(w / 2, h * 0.21, 178, 0, 7);
          g.fill();
          g.fillStyle = 'rgba(150,135,105,.38)';
          for (const [x, y, q] of [
            [-60, -40, 44],
            [50, 30, 58],
            [-30, 80, 30],
            [84, -70, 24],
          ]) {
            g.beginPath();
            g.arc(w / 2 + x, h * 0.21 + y, q, 0, 7);
            g.fill();
          }
          say(g, 'TO THE', w / 2, h * 0.45, 170, '#fff', w * 0.84);
          say(g, ai ? 'MOON.AI' : 'MOON', w / 2, h * 0.58, 210, '#ffd66b', w * 0.86);
          g.strokeStyle = '#ffd66b';
          g.lineWidth = 34;
          for (const y of [0.73, 0.82, 0.91]) {
            g.beginPath();
            g.moveTo(w * 0.16, h * (y + 0.05));
            g.lineTo(w / 2, h * y);
            g.lineTo(w * 0.84, h * (y + 0.05));
            g.stroke();
          }
        }),
        'moonshot',
        this.up(r),
      );
      {
        const b = k.plate(
          6.3,
          2.1,
          k.words(960, 320, (g, w, h, ai) => {
            g.fillStyle = '#ffd23b';
            g.fillRect(0, 0, w, h);
            g.strokeStyle = INK;
            g.lineWidth = 14;
            g.strokeRect(18, 18, w - 36, h - 36);
            say(g, ai ? 'DO NOT PROMPT' : 'DO NOT FEED', w / 2, h * 0.33, 118, INK, w * 0.86);
            say(g, 'THE BEARS', w / 2, h * 0.69, 118, INK, w * 0.86);
          }),
        );
        b.applyMatrix4(k.at(lip + 0.03, 0, 1.75).multiply(new M4().makeRotationY(Math.PI)));
        k.add(b, 'mark-feed', lip, lip);
      }
      // Where you come down: an airbag, laid flat, because legal insisted.
      const z = S.soft!;
      k.decal(
        z.s,
        z.len,
        0,
        z.w,
        k.words(512, 2048, (g, w, h) => {
          g.fillStyle = '#1f5fd0';
          g.fillRect(0, 0, w, h);
          g.fillStyle = 'rgba(255,255,255,.10)';
          for (let y = 0; y < h; y += 128) g.fillRect(0, y, w, 64);
          g.strokeStyle = '#ffd23b';
          g.lineWidth = 34;
          g.strokeRect(17, 17, w - 34, h - 34);
          for (const y of [0.2, 0.52, 0.84]) {
            say(g, 'SOFT', w / 2, h * y - 66, 170, '#fff', w * 0.8);
            say(g, 'LANDING', w / 2, h * y + 78, 130, '#fff', w * 0.8);
          }
        }),
        'airbag',
      );
      m.use(L.NONE, 0.5);
      for (const d of [-1, 1])
        for (let s = z.s; s < z.s + z.len - 1; s += 5)
          m.tube(
            this.V(s, d * (z.w / 2 + 0.12), 0.1),
            this.V(s + 5, d * (z.w / 2 + 0.12), 0.1),
            0.17,
            0.17,
            '#ffd23b',
            10,
          );
      k.decal(
        k.course.finish,
        2.6,
        0,
        11.2,
        art(1120, 260, (g, w, h) => {
          for (let i = 0; i < 28; i++)
            for (const y of [0, 1, 5]) {
              g.fillStyle = (i + y) % 2 ? '#111' : '#fff';
              g.fillRect(i * 40, y < 2 ? y * 40 : h - 40, 40, 40);
            }
          g.fillStyle = '#111';
          g.fillRect(0, 80, w, h - 120);
          say(g, 'YOU ARE NOW PUBLIC', w / 2, 150, 118, '#fff', w * 0.94);
        }),
        'line',
      );
    }
    yield;
    yield* this.bell(m);
    yield;
    k.pads();
    k.add(cast(new THREE.Mesh(m.build(), mat())), 'ipo', 60, 780);
    yield;
    this.ticker();
    yield;
    {
      const b = yield* bear();
      yield;
      this.bears = this.herd(b, k.course.moving.filter((c) => c.beast === 'bear').length, 'bears');
      const u = yield* bull();
      yield;
      this.bulls = this.herd(u, k.course.moving.filter((c) => c.beast === 'bull').length, 'bulls');
    }
    yield;
    this.rockets();
    yield;
    yield* k.scooters();
    yield* k.office(['QUIET PERIOD. PLEASE WHISPER', 'QUIET PERIOD, SAYS THE BOT'], ['PUBLIC AT LAST', 'PUBLIC.AI']);
  }
  private herd(a: Beast, n: number, name: string): Herd {
    const body = new THREE.InstancedMesh(a.body, mat(), n),
      legs = new THREE.InstancedMesh(a.leg, mat(), n * 4);
    for (const o of [body, legs]) {
      o.frustumCulled = false;
      this.k.add(o, name, 90, 720, true);
    }
    return { body, legs, hips: a.hips };
  }

  /** Seven metres of gold, hung over the street, and hinged at the top: an opening bell. */
  private *bell(m: Mesher): Generator {
    const k = this.k,
      B = k.S.bell!,
      f = k.at(B.s),
      top = 11.6,
      H = 6.9;
    {
      let j = 0,
        near = 1e9;
      const c = this.V(B.s, 0, 0);
      shared.uLamp.value.forEach((l, i) => {
        const q = Math.hypot(l.x - c[0], l.z - c[2]);
        if (l.w && q < near) {
          near = q;
          j = i;
        }
      });
      const p = this.V(B.s - 7.5, 0, 13);
      shared.uLamp.value[j].set(p[0], p[1], p[2], 320); /* the lamp beside the bell gives way to a floodlight on it */
    }
    m.at(f);
    m.use(L.NONE, 0.5, 0.5);
    for (const x of [-6.5, 6.5]) {
      for (const [a, b] of [
        [-0.35, -0.35],
        [0.35, -0.35],
        [-0.35, 0.35],
        [0.35, 0.35],
      ])
        m.tube([x + a, -0.4, b], [x + a, top + 1.2, b], 0.07, 0.07, '#565c63', 6);
      for (let y = 0; y < top + 0.6; y += 1.2) {
        const s = Math.round(y / 1.2) % 2 ? 1 : -1;
        m.tube([x - 0.35 * s, y, 0.35], [x + 0.35 * s, y + 1.2, 0.35], 0.035, 0.035, '#6b7178', 5, false);
        m.tube([x - 0.35 * s, y, -0.35], [x + 0.35 * s, y + 1.2, -0.35], 0.035, 0.035, '#6b7178', 5, false);
      }
      m.box(x, 0.15, 0, 1.3, 0.5, 1.3, '#3a3e44');
    }
    for (const y of [top + 0.35, top + 1.15])
      for (const z of [-0.35, 0.35]) m.tube([-6.9, y, z], [6.9, y, z], 0.075, 0.075, '#565c63', 6);
    m.use(L.NONE, 0.3, 0.9);
    m.tube([0, top - 0.25, -0.5], [0, top - 0.25, 0.5], 0.32, 0.32, GOLD, 16);
    m.tube([0, top + 0.4, 0], [0, top - 0.3, 0], 0.2, 0.2, GOLD, 12);
    m.at(null);
    yield;
    // The outline of a bell, from the crown down, as distances from the middle.
    const line = [
        [0.02, 0],
        [0.9, -0.04],
        [1.45, -0.22],
        [1.78, -0.62],
        [1.95, -1.3],
        [2.04, -2.3],
        [2.13, -3.4],
        [2.32, -4.5],
        [2.68, -5.5],
        [3.18, -6.35],
        [3.44, -H],
        [3.28, -H],
        [2.95, -6.35],
        [2.5, -5.5],
        [2.14, -4.5],
        [1.96, -3.4],
        [1.86, -2.3],
        [1.77, -1.35],
        [1.6, -0.8],
        [1.3, -0.45],
        [0.02, -0.24],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      gold = mat({ double: true }),
      bulbs = flatMat({});
    bulbs.uniforms.uC.value.setRGB(2.8, 2.2, 1.3);
    for (const side of [-1, 1]) {
      const g = new THREE.Group(),
        q = new Mesher().use(L.NONE, 0.27, 0.62),
        b = new Mesher(),
        c = new THREE.Color(GOLD),
        at = (a: number, r: number, y: number): V3 => [Math.sin(a) * r * side, y, Math.cos(a) * r];
      q.geometry(new THREE.LatheGeometry(line, 30, side > 0 ? 0 : Math.PI, Math.PI), (_x, y) => {
        const s = Math.abs(y + 6.25) < 0.12 || Math.abs(y + 1.2) < 0.12 ? 0.72 : 1;
        return [c.r * s, c.g * s, c.b * s];
      });
      for (const y of [-6.1, -1.45])
        for (let i = 0; i < 12; i++) {
          const r = y < -3 ? 3.06 : 1.98;
          q.tube(at((i / 12) * Math.PI, r, y), at(((i + 1) / 12) * Math.PI, r, y), 0.06, 0.06, '#f0c665', 6, false);
        }
      for (let i = 0; i <= 13; i++) {
        const p = at(((i + 0.02) / 13.04) * Math.PI, 3.45, -H + 0.12);
        b.box(p[0], p[1], p[2], 0.14, 0.14, 0.14, '#ffffff');
      }
      if (side > 0) {
        q.use(L.NONE, 0.5, 0.6);
        q.tube([0.25, -0.4, 0], [0.9, -5.9, 0], 0.08, 0.1, '#5b4a35', 8);
        lump(q, 0.95, -6.2, 0, 0.42, 0.46, 0.42, '#5b4a35');
      }
      g.add(cast(new THREE.Mesh(q.build(), gold), 'solid', true), new THREE.Mesh(b.build(), bulbs));
      g.applyMatrix4(f.clone().multiply(new M4().makeTranslation(0, top - 0.3, 0)));
      g.userData.q = g.quaternion.clone();
      g.userData.side = side;
      this.halves.push(k.add(g, 'mark-bell', B.s, B.s + 200, true));
      yield;
    }
    const s = k.plate(
      10.6,
      1.3,
      k.words(1280, 157, (g, w, h, ai) => {
        g.fillStyle = '#0c0f14';
        g.fillRect(0, 0, w, h);
        say(g, ai ? 'OPENING BELL.AI' : 'OPENING BELL', w / 2, h / 2, 128, '#ffc94d', w * 0.92);
      }),
    );
    s.applyMatrix4(f.clone().multiply(new M4().makeTranslation(0, top + 1.95, 0.4)));
    k.add(s, 'mark-bell-sign', B.s, B.s);
  }
  /** Prices running along both railings of the bridge, and across the front of the office. */
  private ticker() {
    const k = this.k,
      t = k.t,
      [a, b] = t.hill.meta.bridge!,
      W = 2048,
      row = art(W, 64, (g: G, w, h) => {
        g.fillStyle = '#080a0d';
        g.fillRect(0, 0, w, h);
        g.textAlign = 'left';
        const L0 = [
            ['DBX', 1, 'dropbox'],
            ['ABNB', 1, 'airbnb'],
            ['COIN', -1, 'coinbase'],
            ['DASH', 1, 'doordash'],
            ['GTLB', 1, 'gitlab'],
            ['CART', -1, 'instacart'],
            ['RDDT', 1, 'reddit'],
            ['YOU', 1, 'ycombinator'],
          ] as const,
          step = w / L0.length;
        L0.forEach(([n, up, logo], i) => {
          const x = i * step + 14,
            c = up > 0 ? '#2ee58a' : '#ff5146';
          if (logo === 'coinbase') {
            g.fillStyle = '#0052ff';
            g.beginPath();
            g.arc(x + 20, h / 2, 21, 0, 7);
            g.fill();
            say(g, 'C', x + 7, h / 2, 34, '#fff');
          } else if (logo === 'instacart' || logo === 'gitlab') k.logo(g, logo, x + 20, h / 2, 42);
          else
            mark(
              g,
              logo,
              x + 20,
              h / 2,
              40,
              { dropbox: '#3b8bff', airbnb: '#ff5a5f', doordash: '#ff3008', reddit: '#ff4500', ycombinator: ORANGE }[
                logo
              ],
            );
          say(g, n, x + 54, h / 2, 50, c, 120);
          g.fillStyle = c;
          g.beginPath();
          const X = x + 196,
            y = h / 2;
          g.moveTo(X - 17, y + 14 * up);
          g.lineTo(X + 17, y + 14 * up);
          g.lineTo(X, y - 16 * up);
          g.closePath();
          g.fill();
        });
        g.fillStyle = 'rgba(0,0,0,.34)';
        for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1);
      });
    const { m, go } = runner(row);
    this.tape = go;
    const q = new Mesher().use(L.NONE, 0.5),
      H = 0.62,
      per = (H * W) / 64;
    for (const sd of [-1, 1])
      for (let s = a; s < b - 1; s += 6) {
        const e = Math.min(b, s + 6),
          x = sd * 7.36,
          A = this.V(s, x, 0.72),
          B = this.V(e, x, 0.72),
          up = (p: V3): V3 => [p[0], p[1] + H, p[2]],
          u0 = s / per,
          u1 = e / per;
        if (sd > 0) q.quad(B, A, up(A), up(B), '#fff', [-u1, 0, -u0, 0, -u0, 1, -u1, 1]);
        else q.quad(A, B, up(B), up(A), '#fff', [u0, 0, u1, 0, u1, 1, u0, 1]);
      }
    k.add(new THREE.Mesh(q.build(), m), 'mark-tape', a, b);
    const g = new THREE.PlaneGeometry(13.6, 0.9),
      U = g.getAttribute('uv');
    for (let i = 0; i < U.count; i++) U.setX(i, (U.getX(i) * 13.6 * 64) / (0.9 * W));
    const o = k.plate(1, 1, m);
    o.geometry = g;
    o.applyMatrix4(k.at(k.S.hall[0], 0, 6.9).multiply(new M4().makeTranslation(0, 0, 0.75)));
    k.add(o, 'name', k.S.hall[0], k.S.hall[1]);
  }
  /** Fireworks over the finish, set off by the bell. */
  private rockets() {
    const B = this.k.S.bell!,
      shells = [
        [36, -10, 15, 0.1, 0],
        [44, 11, 18, 0.35, 1],
        [52, -6, 21, 0.75, 2],
        [40, 9, 14, 1.15, 3],
        [58, -12, 18, 1.5, 1],
        [50, 5, 22, 1.95, 0],
        [46, -9, 16, 2.4, 2],
        [56, 10, 20, 2.8, 3],
      ],
      N = 90,
      col = [
        [1, 0.45, 0.12],
        [0.25, 1, 0.5],
        [1, 0.8, 0.3],
        [0.45, 0.7, 1],
      ],
      P: number[] = [],
      D: number[] = [],
      C: number[] = [],
      T: number[] = [];
    shells.forEach(([s, d, y, t, c], j) => {
      const p = this.V(B.s + s, d, y);
      for (let i = 0; i < N; i++) {
        const z = 1 - (2 * (i + 0.5)) / N,
          a = i * 2.39996 + j,
          r = Math.sqrt(1 - z * z),
          v = 5.6 + (((i * 7919 + j * 31) % 97) / 97) * 4.4;
        P.push(...p);
        D.push(Math.cos(a) * r * v, z * v + 1.5, Math.sin(a) * r * v);
        C.push(...col[c]);
        T.push(t);
      }
    });
    const g = new THREE.BufferGeometry(),
      at = (n: string, a: number[], k: number) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
    at('position', P, 3);
    at('aV', D, 3);
    at('aC', C, 3);
    at('aT', T, 1);
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uFilm: shared.uFilm, uAge: { value: -1 }, uPx: { value: 1 } },
      vertexShader:
        'attribute vec3 aV, aC; attribute float aT; uniform float uAge, uPx; varying vec3 vC; void main(){ float t = uAge - aT, k = 1.0 - exp(-max(t, 0.0) * 1.9); vec4 v = viewMatrix * vec4(position + aV * k / 1.9 * 1.6 - vec3(0.0, 1.3 * t * t, 0.0), 1.0); gl_Position = projectionMatrix * v; float f = clamp(1.0 - t / 2.2, 0.0, 1.0); vC = aC * f * f + vec3(1.2) * exp(-t * 9.0); gl_PointSize = clamp(uPx * 0.34 * (0.4 + f) / max(1.0, -v.z), 1.5, 26.0); if (t < 0.0 || f <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }',
      fragmentShader: `${UNFILM}varying vec3 vC; uniform float uFilm; void main(){ float d = 1.0 - min(1.0, length(gl_PointCoord - 0.5) * 2.0); vec3 k = vC * d * d; if (uFilm > 0.5) { k *= 3.2; k = sqrt(k / (1.0 + k)); } gl_FragColor = vec4(k, 1.0); }`,
    });
    const o = (this.sky = new THREE.Points(g, m));
    o.frustumCulled = false;
    o.renderOrder = 6;
    this.k.add(o, 'mark-fireworks', B.s, B.s + 400, true);
  }

  reset() {
    this.rang = -1;
  }
  private pose(s: number, d: number, yaw: number, pitch: number, lift: number, out: THREE.Matrix4, size = 1) {
    const t = this.k.t,
      a = t.at(s);
    return out.compose(
      this.p.set(a.x - a.tz * d, a.y + 0.02 + lift, a.z + a.tx * d),
      this.q.setFromEuler(
        this.e.set(Math.atan(t.grade(s)) * Math.cos(yaw) + pitch, Math.atan2(-a.tx, -a.tz) + yaw, 0, 'YXZ'),
      ),
      this.v.set(size, size, size),
    );
  }
  private walk(h: Herd | undefined, i: number, c: MovingCar, id: number, time: number) {
    if (!h) return;
    const t = this.k.t,
      hit = this.k.down?.i === id && time > this.k.down.t ? time - this.k.down.t : 0,
      now = time - hit,
      s = t.carAt(c, now),
      d = t.carD(c, now),
      vd = (t.carD(c, now + 0.05) - t.carD(c, now - 0.05)) / 0.1,
      vs = c.pen ? 0 : t.carV(c, now),
      v = Math.hypot(vs, vd),
      rear = c.pen ? 1 : 1 - Math.exp(-hit * 6),
      bullish = c.beast === 'bull';
    // Under the last jump they stand up to watch, and turn to look at you. The one you hit does the same, only crosser.
    const yaw = c.pen
        ? Math.PI + 0.35 * Math.sin(time * 0.9 + c.look * 1.7)
        : (bullish ? -Math.atan2(vd, Math.max(0.5, vs)) : -Math.atan2(vd, 0.55)) * (1 - 0.0 * hit),
      beat = bullish ? 11 : 6.2,
      ph = now * beat + c.look * 1.3,
      go = Math.min(1, v / (bullish ? 4 : 1)) * (hit ? 0 : 1),
      pitch = rear * (bullish ? 0.55 : 1.02) + (bullish ? 0.1 * go * Math.sin(ph) : 0),
      sit =
        rear * (bullish ? 0.1 : -0.02) + (bullish ? 0.07 * go * Math.abs(Math.cos(ph)) : 0.02 * go * Math.sin(ph * 2));
    const M = this.pose(s, d, yaw, pitch, sit + rear * 0.35, this.m);
    h.body.setMatrixAt(i, M);
    h.hips.forEach((q, j) => {
      const front = j < 2,
        w = bullish ? (front ? 0 : 2.6) + (j % 2) * 0.5 : j === 0 || j === 3 ? 0 : Math.PI,
        a =
          go * (bullish ? 0.75 : 0.42) * Math.sin(ph + w) +
          rear * (front ? 0.9 + 0.35 * Math.sin(time * 5 + j * 2 + c.look) : -pitch);
      this.n.makeRotationX(a).setPosition(q[0], q[1], q[2]);
      h.legs.setMatrixAt(i * 4 + j, this.n.premultiply(M));
    });
  }
  update(s: number, time: number) {
    const t = this.k.t,
      S = t.course.startups!,
      B = S.bell;
    if (!B) return;
    for (const q of this.sided)
      q.o.visible &&= t.ramps.some((r) => r.look === 'green' && Math.abs(r.s - q.s) < 1 && Math.sign(r.d) === q.side);
    if (this.tape) this.tape.value = (time * 0.055) % 1;
    if (this.sticks?.visible && S.candles) {
      S.candles.forEach((c, i) => {
        const h = candleAt(c, time),
          m = this.pose(c.s, c.d, 0, -Math.atan(t.grade(c.s)), -0.05, this.m),
          put = (o: THREE.InstancedMesh, x: number, y: number, up = 0) => {
            this.n
              .copy(m)
              .multiply(new M4().makeTranslation(0, up, 0))
              .scale(this.v.set(x, y, x));
            o.setMatrixAt(i, this.n);
          };
        put(this.sticks!, 1, h + 0.05);
        put(this.wicks!, 1, h + 0.75);
        this.pose(c.s, c.d, 0, 0, 0.05, this.m);
        this.pools!.setMatrixAt(i, this.m);
      });
      for (const o of [this.sticks, this.wicks!, this.pools!]) o.instanceMatrix.needsUpdate = true;
    }
    if (this.bears?.body.visible) {
      let a = 0,
        b = 0;
      t.moving.forEach((c, i) => {
        if (c.beast === 'bear') this.walk(this.bears, a++, c, i, time);
        else if (c.beast === 'bull') this.walk(this.bulls, b++, c, i, time);
      });
      for (const h of [this.bears, this.bulls])
        if (h) h.body.instanceMatrix.needsUpdate = h.legs.instanceMatrix.needsUpdate = true;
    }
    // Shut until you are in the air, then it swings wide; and it goes on swinging after you.
    const u = this.rang >= 0 && time > this.rang ? time - this.rang : 0,
      open = ease(B.s - 17, B.s - 3, s) * (0.92 + (u ? 0.16 * Math.exp(-u * 0.9) * Math.sin(u * 7) : 0));
    for (const h of this.halves) {
      h.quaternion
        .copy(h.userData.q as THREE.Quaternion)
        .multiply(this.q.setFromEuler(this.e.set(0, 0, (h.userData.side as number) * open, 'XYZ')));
      h.updateMatrixWorld();
    }
    if (this.sky) {
      const m = this.sky.material as THREE.ShaderMaterial;
      /* always drawn, mostly off screen, so its shader is ready before the bell rings */ m.uniforms.uAge.value =
        this.rang < 0 ? -1 : time - this.rang;
      m.uniforms.uPx.value = innerHeight * Math.min(2, devicePixelRatio || 1);
    }
  }
}
