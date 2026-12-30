// Level 5, the IPO: 20th Street by night as a stock chart. Red and green candles, bears, bulls, and a bell that opens when you jump through it.
// Everything that moves goes by ride time or by how far along you are, so a replay shows what you saw.
import { CANDLE } from '../../shared/land.ts';
import * as THREE from 'three';
import { candleAt, type MovingCar, type Ramp } from '../../shared/course.ts';
import { rampAt } from '../../shared/track.ts';
import { L, Mesher, scaleC } from './geo.ts';
import { UNFILM, flatMat, mat, shared } from './material.ts';
import { cast } from './light.ts';
import { ORANGE, art, mark, say, type G } from './signs.ts';
import { glowMat, lampGlow, smudge } from './night.ts';
import { bear, bull, type Beast } from './animals.ts';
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
interface Herd {
  body: THREE.InstancedMesh;
  upper: THREE.InstancedMesh;
  lower: THREE.InstancedMesh;
  shadow: THREE.InstancedMesh;
  model: Beast;
}

/** A picture that runs along on a loop. */
function runner(map: THREE.Texture) {
  map.wrapS = THREE.RepeatWrapping;
  map.needsUpdate = true;
  const m = flatMat(
    { map, brand: true },
    {
      vertexInputs: ' uniform float uGo;',
      assignUV: 'vUv = uv + vec2(uGo, 0.0);',
    },
  );
  const go = { value: 0 };
  m.uniforms.uGo = go;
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
  private airbag?: THREE.Object3D;
  private m = new M4();
  private n = new M4();
  private offset = new M4();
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
          keep(k.add(new THREE.Mesh(q.build(), mat()), 'green', r.s, r.s + r.len, true)); // which side is up to the draw, so not in the street's shadows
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
      this.airbag = k.decal(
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
      const b = bear();
      yield;
      this.bears = this.herd(b, k.course.moving.filter((c) => c.beast === 'bear').length, 'bears');
      const u = bull();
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
    const hide = mat({ coat: true }),
      body = new THREE.InstancedMesh(a.body, hide, n),
      upper = new THREE.InstancedMesh(a.upper, hide, n * 4),
      lower = new THREE.InstancedMesh(a.lower, hide, n * 4),
      shadow = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(2.15, 3.65).rotateX(-Math.PI / 2),
        flatMat({ map: smudge(), color: '#000000', opacity: 0.88 }),
        n,
      );
    for (const o of [body, upper, lower, shadow]) {
      o.frustumCulled = false;
      this.k.add(o, name, 90, 720, true);
      if (o !== shadow) this.k.visibility.add(o, true);
    }
    return { body, upper, lower, shadow, model: a };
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
      g.add(new THREE.Mesh(q.build(), gold), new THREE.Mesh(b.build(), bulbs)); // up in the air at night: no shadow to speak of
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
      uniforms: {
        uFilm: shared.uFilm,
        uAge: { value: -1 },
        uPx: { value: 1 },
        uK: { value: 3.2 },
        uDeep: { value: 1 },
      },
      vertexShader:
        'attribute vec3 aV, aC; attribute float aT; uniform float uAge, uPx; varying vec3 vC; void main(){ float t = uAge - aT, k = 1.0 - exp(-max(t, 0.0) * 1.9); vec4 v = viewMatrix * vec4(position + aV * k / 1.9 * 1.6 - vec3(0.0, 1.3 * t * t, 0.0), 1.0); gl_Position = projectionMatrix * v; float f = clamp(1.0 - t / 2.2, 0.0, 1.0); vC = aC * f * f + vec3(1.2) * exp(-t * 9.0); gl_PointSize = clamp(uPx * 0.34 * (0.4 + f) / max(1.0, -v.z), 1.5, 26.0); if (t < 0.0 || f <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }',
      fragmentShader: `${UNFILM}varying vec3 vC; uniform float uFilm, uK, uDeep; void main(){ float d = 1.0 - min(1.0, length(gl_PointCoord - 0.5) * 2.0); vec3 k = vC * d * d; if (uFilm > 0.5) { k = max(vec3(0.0), mix(vec3(dot(k, vec3(0.333))), k, uDeep)) * uK; k = sqrt(k / (1.0 + k)); } gl_FragColor = vec4(k, 1.0); }`,
    });
    const o = (this.sky = new THREE.Points(g, m));
    o.frustumCulled = false;
    o.renderOrder = 6;
    this.k.add(o, 'mark-fireworks', B.s, B.s + 400, true);
  }

  /** The fireworks once more, for whoever won a match: `age` seconds after the bell, low enough to be seen beside the screens. The stage covers the landing. */
  salute(age: number) {
    if (!this.sky) return;
    this.sky.position.y = -6;
    this.sky.updateMatrixWorld();
    if (this.airbag) this.airbag.visible = false;
    const u = (this.sky.material as THREE.ShaderMaterial).uniforms;
    u.uAge.value = age;
    // The camera is set for a dark stage: as bright as on the road, they would all be white.
    u.uK.value = 0.4;
    u.uDeep.value = 2.4;
  }
  reset() {
    if (this.sky) {
      this.sky.position.y = 0;
      this.sky.updateMatrixWorld();
      const u = (this.sky.material as THREE.ShaderMaterial).uniforms;
      u.uK.value = 3.2;
      u.uDeep.value = 1;
    }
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
      bullish = c.beast === 'bull',
      yaw = c.pen ? Math.PI + 0.17 * Math.sin(c.look * 1.7) : -Math.atan2(vd, Math.max(0.48, vs)),
      phase = now * (bullish ? 11 : 5.6) + c.look * 1.3,
      go = Math.min(1, v / (bullish ? 5 : 1.2)) * (hit ? 0 : 1),
      startle = Math.sin(Math.min(1, hit * 1.6) * Math.PI),
      pitch =
        startle * 0.17 +
        (c.pen ? 0.066 + 0.017 * Math.sin(time * 1.9 + c.look) : go * (bullish ? 0.038 : 0.014) * Math.sin(phase)),
      lift = 0.084 * startle + go * (bullish ? 0.039 : 0.014) * Math.cos(phase * 2);
    const M = this.pose(s, d, yaw, 0, 0, this.m);
    // Align the shadow and feet with the slope even when crossing the street.
    M.multiply(this.n.makeRotationZ(Math.atan(t.grade(s)) * Math.sin(yaw)));
    h.shadow.setMatrixAt(i, M);
    M.multiply(this.n.makeRotationX(pitch).setPosition(0, lift, 0));
    h.body.setMatrixAt(i, M);
    const { hips, thigh, shin } = h.model;
    for (let j = 0; j < 4; j++) {
      const [x, y, z] = hips[j],
        front = j < 2,
        step = phase + (bullish ? (front ? 0 : 2.7) + (j % 2) * 0.68 : j === 0 || j === 3 ? 0 : Math.PI),
        swing = go * Math.sin(step),
        raised = go * Math.max(0, Math.cos(step)),
        reach = swing * (bullish ? 0.34 : 0.196),
        drop = y + lift - z * pitch - raised * (bullish ? 0.205 : 0.115),
        // Two-link inverse kinematics. The hocks and front knees fold opposite ways.
        span = Math.min(thigh + shin, Math.hypot(drop, reach)),
        angle = Math.atan2(reach, drop),
        bend =
          (front ? -1 : 1) * Math.acos(Math.min(1, (span * span + thigh * thigh - shin * shin) / (2 * span * thigh))),
        a = angle + bend - pitch,
        b = angle - Math.asin((thigh * Math.sin(bend)) / shin) - pitch;
      this.n.makeRotationX(a).setPosition(x, y, z);
      h.upper.setMatrixAt(i * 4 + j, this.n.premultiply(M));
      this.n.makeRotationX(b).setPosition(x, y - thigh * Math.cos(a), z - thigh * Math.sin(a));
      h.lower.setMatrixAt(i * 4 + j, this.n.premultiply(M));
    }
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
          hit = this.k.down?.i === CANDLE + i && time > this.k.down.t ? time - this.k.down.t : 0,
          // It is planted in the road: struck, it bends away from you and quivers.
          bend = hit ? 0.2 * Math.exp(-hit * 2) * Math.sin(hit * 13) : 0,
          m = this.pose(c.s, c.d, 0, -Math.atan(t.grade(c.s)) - bend, -0.05, this.m),
          put = (o: THREE.InstancedMesh, x: number, y: number, up = 0) => {
            this.n
              .copy(m)
              .multiply(this.offset.makeTranslation(0, up, 0))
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
        if (h) for (const mesh of [h.body, h.upper, h.lower, h.shadow]) mesh.instanceMatrix.needsUpdate = true;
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
