// What the later levels put on the street. Level 2: doors with answers on them. Level 3: runaway carts, container whales and a chat window.
// Level 4: term sheets blowing about in the fog.
// As everywhere else, what moves is a function of ride time, so a replay shows what you saw.
import * as THREE from 'three';
import { FINE, REVEAL, sheetAt, type Gate, type MovingCar, type Ramp, type Sheet } from '../../shared/course.ts';
import { QUESTIONS } from '../../shared/questions.ts';
import { L, Mesher, full, scaleC } from './geo.ts';
import { flatMat, mat } from './material.ts';
import { canvas, tex } from './textures.ts';
import { cast } from './light.ts';
import { HINGE, whale } from './whale.ts';
import { FONT, ORANGE, art, mark, say, type G } from './signs.ts';
import type { Startup } from './startups.ts';
import { paper } from './paper.ts';
import { BAD, GOOD } from '../../shared/terms.ts';

type V3 = readonly [number, number, number];
const TAU = Math.PI * 2,
  INK = '#20242a',
  PAPER = '#fbf9f4';
/** The solid part of a ramp: two sides and a back, under whatever is painted on top. */
function wedge(k: Startup, m: Mesher, r: Ramp, col: string) {
  const V = (s: number, d: number, y: number): V3 => {
      const a = k.t.at(s);
      return [a.x - a.tz * d, a.y + y, a.z + a.tx * d];
    },
    h = (s: number) => k.ramp(Math.min(r.s + r.len - 1e-3, s), r.d) + 0.02,
    l = r.d - r.w / 2,
    q = r.d + r.w / 2,
    N = 6;
  for (let i = 0; i < N; i++) {
    const a = r.s + (r.len * i) / N,
      b = r.s + (r.len * (i + 1)) / N;
    m.quad(V(b, l, -0.05), V(a, l, -0.05), V(a, l, h(a)), V(b, l, h(b)), col);
    m.quad(V(a, q, -0.05), V(b, q, -0.05), V(b, q, h(b)), V(a, q, h(a)), col);
  }
  const b = r.s + r.len;
  m.quad(V(b, q, -0.05), V(b, l, -0.05), V(b, l, h(b)), V(b, q, h(b)), scaleC(col, 0.8));
}
const onRamp = (k: Startup, r: Ramp) => (s: number) =>
  k.ramp(Math.max(r.s, Math.min(r.s + r.len - 1e-3, s)), r.d) + 0.03;
const ramp = (k: Startup, look: string) => k.course.ramps.find((r) => r.look === look)!;

// ---------- level 2: The Interview ----------
interface Door {
  g: number;
  i: number;
  o: THREE.Group;
  halves: [THREE.Object3D, THREE.Object3D];
  c: G;
  t: THREE.Texture;
  m: THREE.ShaderMaterial;
  w: number;
}
export class Interview {
  private k: Startup;
  private doors: Door[] = [];
  private boards: { g: number; c: G; t: THREE.Texture }[] = [];
  private asked: Gate[] = [];
  private shut?: THREE.Texture;
  private todo: (() => void)[] = [];
  /** Which door you took, and when. Set by the game. */
  passed: {
    gate: number;
    door: number;
    ok: boolean;
    t: number;
  }[] = [];
  constructor(k: Startup) {
    this.k = k;
  }
  *build(): Generator {
    const k = this.k,
      m = new Mesher();
    yield* k.signs();
    yield;
    {
      // A laptop, open. The screen is the ramp.
      const r = ramp(k, 'laptop');
      m.use(L.NONE, 0.35, 0.6);
      wedge(k, m, r, '#9a9ea3');
      k.decal(
        r.s,
        r.len,
        r.d,
        r.w,
        k.words(640, 900, (g, w, h, ai) => {
          g.fillStyle = '#15181d';
          g.fillRect(0, 0, w, h);
          g.fillStyle = PAPER;
          g.fillRect(24, 24, w - 48, h - 48);
          g.fillStyle = '#dfe3e8';
          g.fillRect(24, 24, w - 48, 74);
          for (const [i, c] of ['#ff5f57', '#febc2e', '#28c840'].entries()) {
            g.fillStyle = c;
            g.beginPath();
            g.arc(66 + i * 40, 61, 13, 0, TAU);
            g.fill();
          }
          g.fillStyle = '#fff';
          g.fillRect(200, 40, w - 250, 42);
          g.textAlign = 'left';
          say(g, 'localhost:3000', 216, 61, 28, '#5f6368', 330, 700);
          g.textAlign = 'center';
          say(g, ai ? 'AI DEMO' : 'LIVE DEMO', w / 2, h * 0.36, 128, INK, w * 0.84);
          g.fillStyle = ORANGE;
          g.fillRect(w * 0.2, h * 0.52, w * 0.6, 116);
          say(g, 'Sign up', w / 2, h * 0.52 + 58, 66, '#fff');
          say(g, 'It works on my machine', w / 2, h * 0.76, 46, '#5f6368', w * 0.8, 700);
        }),
        'laptop',
        onRamp(k, r),
      );
      const [c, g] = canvas(512, 420);
      g.fillStyle = '#a9adb2';
      g.fillRect(0, 0, 512, 420);
      g.fillStyle = '#22252a';
      for (let y = 0; y < 5; y++)
        for (let x = 0; x < 13; x++) if (y < 4 || x < 3 || x > 8) g.fillRect(24 + x * 36, 22 + y * 38, 30, 31);
      g.fillRect(24 + 3 * 36, 22 + 4 * 38, 6 * 36 - 6, 31);
      g.fillStyle = '#8e9398';
      g.fillRect(166, 236, 180, 150);
      k.decal(r.s - 2.9, 2.86, r.d, r.w, tex(c, false, true), 'keys', () => 0.06, false);
    }
    yield;
    {
      // Hockey stick growth.
      const r = ramp(k, 'chart');
      m.use(L.NONE, 0.6);
      wedge(k, m, r, '#d9d3c6');
      k.decal(
        r.s,
        r.len,
        r.d,
        r.w,
        k.words(840, 996, (g, w, h, ai) => {
          g.fillStyle = PAPER;
          g.fillRect(0, 0, w, h);
          g.strokeStyle = 'rgba(40,70,110,.20)';
          g.lineWidth = 3;
          for (let i = 1; i < 10; i++) {
            g.beginPath();
            g.moveTo((w * i) / 10, 0);
            g.lineTo((w * i) / 10, h);
            g.moveTo(0, (h * i) / 10);
            g.lineTo(w, (h * i) / 10);
            g.stroke();
          }
          g.strokeStyle = INK;
          g.lineWidth = 12;
          g.beginPath();
          g.moveTo(80, 60);
          g.lineTo(80, h - 80);
          g.lineTo(w - 50, h - 80);
          g.stroke();
          g.strokeStyle = ORANGE;
          g.lineWidth = 46;
          g.lineCap = g.lineJoin = 'round';
          g.beginPath();
          g.moveTo(130, h - 150);
          g.lineTo(w * 0.52, h - 190);
          g.quadraticCurveTo(w * 0.7, h - 215, w * 0.8, 150);
          g.stroke();
          g.fillStyle = ORANGE;
          g.beginPath();
          g.moveTo(w * 0.8 + 34, 40);
          g.lineTo(w * 0.8 + 92, 190);
          g.lineTo(w * 0.8 - 74, 166);
          g.closePath();
          g.fill();
          g.textAlign = 'left';
          say(g, ai ? 'MENTIONS OF AI' : 'USERS', 128, h * 0.2, ai ? 74 : 128, INK, 430);
          say(g, '(projected)', 132, h * 0.3, 62, '#5f6368', 380, 700);
          g.textAlign = 'center';
        }),
        'chart',
        onRamp(k, r),
      );
    }
    yield;
    yield* this.gates(m);
    k.pads();
    this.k.add(cast(new THREE.Mesh(m.build(), mat())), 'interview', 60, 800);
    yield;
    yield* k.scooters();
    yield* k.office(['ONE MORE QUESTION', 'ONE MORE PROMPT'], ['THE DECISION', 'THE MODEL DECIDES']);
  }
  /** The frames, and the doors that hang in them. */
  private *gates(m: Mesher): Generator {
    const k = this.k,
      sheet = new THREE.PlaneGeometry(1, 1);
    for (const [gi, g] of k.S.gates.entries()) {
      const f = k.at(g.s),
        top = 2.75,
        indoors = g.s > k.S.hall[0];
      m.at(f);
      m.use(L.NONE, 0.45, 0.5);
      if (!indoors)
        for (const x of [-6.35, 6.35]) {
          m.tube([x, -0.4, 0], [x, 4.7, 0], 0.12, 0.1, '#3c4245', 8);
          m.box(x, 0.2, 0, 0.5, 0.5, 0.5, '#8b887f');
        }
      else for (const x of [-4.7, 4.7]) m.tube([x, 4.5, 0], [x, 9.3, 0], 0.02, 0.02, '#2a2d30', 4, false);
      const wide = indoors ? 4.7 : 6.35;
      m.tube([-wide, top + 0.12, 0], [wide, top + 0.12, 0], 0.07, 0.07, '#3c4245', 6, false);
      m.box(0, 3.95, 0.05, 9.5, 1.42, 0.16, INK);
      for (const d of g.doors)
        for (const e of [-1, 1])
          m.tube(
            [d + e * (g.w / 2 + 0.06), 0, 0],
            [d + e * (g.w / 2 + 0.06), top + 0.1, 0],
            0.045,
            0.045,
            ORANGE,
            6,
            false,
          );
      m.at(null);
      const [bc, bg] = canvas(1024, 148),
        bt = tex(bc, false, true);
      bg.textAlign = 'center';
      bg.textBaseline = 'middle';
      const b = k.plate(9.3, 1.34, bt);
      b.applyMatrix4(f.clone().multiply(new THREE.Matrix4().makeTranslation(0, 3.95, 0.15)));
      k.add(b, 'question', g.s, g.s);
      this.boards.push({ g: gi, c: bg, t: bt });
      for (const [i, d] of g.doors.entries()) {
        if (full()) yield;
        const [c, x] = canvas(448, 384),
          t = tex(c, false, true);
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        const mm = flatMat({ map: t, brand: true, double: true }),
          o = new THREE.Group(),
          H = top - 0.2,
          halves = [-1, 1].map((e) => {
            const p = sheet.clone(),
              u = p.getAttribute('uv') as THREE.BufferAttribute;
            for (let j = 0; j < 4; j++) u.setX(j, u.getX(j) * 0.5 + (e > 0 ? 0.5 : 0));
            p.scale(g.w / 2, H, 1).translate((-e * g.w) / 4, -H / 2, 0);
            const h = new THREE.Mesh(p, mm);
            h.position.set((e * g.w) / 2, 0, 0);
            o.add(h);
            return h;
          }) as unknown as Door['halves'];
        o.applyMatrix4(f.clone().multiply(new THREE.Matrix4().makeTranslation(d, top + 0.05, 0)));
        o.userData.q = o.quaternion.clone();
        k.add(o, 'door-answer', g.s, g.s, true);
        this.doors.push({ g: gi, i, o, halves, c: x, t, m: mm, w: g.w });
      }
      yield;
    }
  }
  /** New questions. The nearest are painted first, one sheet per frame. */
  ask(gates: Gate[]) {
    this.asked = gates;
    this.todo = [];
    for (const [gi, g] of gates.entries()) {
      const Q = QUESTIONS[g.q];
      this.todo.push(() => {
        const b = this.boards[gi];
        if (!b) return;
        b.c.fillStyle = PAPER;
        b.c.fillRect(0, 0, 1024, 148);
        mark(b.c, 'ycombinator', 74, 74, 104, ORANGE);
        say(b.c, Q.ask, 570, 74, 84, INK, 850);
        b.t.needsUpdate = true;
      });
      for (const [i] of g.doors.entries())
        this.todo.push(() => {
          const d = this.doors.find((q) => q.g === gi && q.i === i);
          if (!d) return;
          const x = d.c,
            W = 448,
            H = 384;
          x.fillStyle = PAPER;
          x.fillRect(0, 0, W, H);
          x.strokeStyle = ORANGE;
          x.lineWidth = 14;
          x.strokeRect(12, 12, W - 24, H - 24);
          x.strokeStyle = 'rgba(32,36,42,.18)';
          x.lineWidth = 2;
          x.beginPath();
          x.moveTo(W / 2, 20);
          x.lineTo(W / 2, H - 20);
          x.stroke();
          wrap(x, Q.say[g.order[i]], W / 2, H / 2, W - 62, 88);
          d.t.needsUpdate = true;
        });
    }
  }
  /** Paint everything now: for the moment before the first frame of a level. */
  reset() {
    this.passed = [];
  }
  update(s: number, time: number) {
    if (this.k.t.course.startups!.gates !== this.asked) this.ask(this.k.t.course.startups!.gates);
    this.todo.shift()?.();
    for (const d of this.doors) {
      const g = this.asked[d.g];
      if (!g || !(d.o.visible = d.o.visible && g.s > s - 30 && g.s < s + 170)) continue;
      const p = this.passed.find((q) => q.gate === d.g),
        u = p && time >= p.t ? time - p.t : -1,
        mine = p?.door === d.i;
      // The right door parts in the middle. A wrong one is knocked up on its top edge and swings.
      const part =
          u >= 0 && mine && p!.ok ? 1.9 * (1 - Math.exp(-u * 9)) + 0.25 * Math.sin(u * 9) * Math.exp(-u * 2) : 0,
        swing =
          u >= 0 && mine && !p!.ok
            ? 1.75 * Math.exp(-u * 0.8) * Math.cos(Math.max(0, u - 0.12) * 4.6) * Math.min(1, u * 14)
            : 0.02 * Math.sin(time * 1.7 + d.g + d.i);
      d.halves[0].rotation.y = part;
      d.halves[1].rotation.y = -part;
      d.o.quaternion.copy(d.o.userData.q as THREE.Quaternion).multiply(Q.setFromAxisAngle(X, swing));
      // On hard the answers come up late: until then every door says the same.
      d.m.uniforms.uMap.value = this.k.t.draw.mode === 'hard' && g.s - s > REVEAL ? (this.shut ??= closed()) : d.t;
      const c = d.m.uniforms.uC.value as THREE.Color;
      if (u < 0) c.setRGB(1, 1, 1);
      else if (d.i === g.right) c.setRGB(0.7, 0.95, 0.76);
      else if (mine) c.setRGB(1, 0.72, 0.66);
      else c.setRGB(0.8, 0.8, 0.8);
      d.o.updateMatrixWorld();
    }
  }
}
/** A door that is not saying anything yet. */
const closed = () =>
  art(448, 384, (g, w, h) => {
    g.fillStyle = ORANGE;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = PAPER;
    g.lineWidth = 12;
    g.strokeRect(22, 22, w - 44, h - 44);
    say(g, '?', w / 2, h / 2 + 8, 250, PAPER);
  });
const Q = new THREE.Quaternion(),
  X = new THREE.Vector3(1, 0, 0);
/** As large as it can be on up to three lines. */
function wrap(g: G, text: string, x: number, y: number, max: number, size: number) {
  const words = text.split(' '),
    lay = (px: number) => {
      g.font = `900 ${px}px ${FONT}`;
      const out: string[] = [];
      let l = '';
      for (const w of words) {
        const n = l ? `${l} ${w}` : w;
        if (g.measureText(n).width > max && l) {
          out.push(l);
          l = w;
        } else l = n;
      }
      return [...out, l];
    };
  let px = size,
    lines = lay(px);
  while (px > 40 && (lines.length > 3 || lines.some((l) => g.measureText(l).width > max))) lines = lay((px -= 6));
  lines.forEach((l, i) => say(g, l, x, y + (i - (lines.length - 1) / 2) * px * 1.02, px, INK));
}

// ---------- level 3: The Batch ----------
export class Batch {
  private k: Startup;
  private carts?: THREE.InstancedMesh;
  private bags?: THREE.InstancedMesh;
  private pod?: THREE.InstancedMesh;
  private tails?: THREE.InstancedMesh;
  private loads?: THREE.InstancedMesh;
  private plates?: THREE.InstancedMesh;
  private stuck?: THREE.InstancedMesh;
  private lamps?: THREE.InstancedMesh;
  private wag = new THREE.Matrix4();
  private list: { c: MovingCar; i: number }[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private e = new THREE.Euler();
  private one = new THREE.Vector3(1, 1, 1);
  private off = new THREE.Matrix4().makeScale(0, 0, 0);
  constructor(k: Startup) {
    this.k = k;
  }
  *build(): Generator {
    const k = this.k,
      m = new Mesher();
    yield* k.signs();
    yield;
    {
      const r = ramp(k, 'carrot');
      m.use(L.NONE, 0.8);
      wedge(k, m, r, '#b98a57');
      k.decal(
        r.s,
        r.len,
        r.d,
        r.w,
        k.words(640, 900, (g, w, h, ai) => {
          g.fillStyle = '#faf1e5';
          g.fillRect(0, 0, w, h);
          g.strokeStyle = '#ff7009';
          g.lineWidth = 26;
          g.strokeRect(13, 13, w - 26, h - 26);
          k.logo(g, 'instacart', w / 2, h * 0.36, 460);
          say(g, ai ? 'instacart.ai' : 'instacart', w / 2, h * 0.72, 138, '#003d29', w * 0.84);
          say(g, '30 minutes or a bike', w / 2, h * 0.87, 48, '#003d29', w * 0.8, 700);
        }),
        'carrot',
        onRamp(k, r),
      );
      // Somebody has dropped their vegetables.
      const f = k.at(r.s + 5.5, 0);
      for (const [x, z, a] of [
        [1.9, 2.4, 0.6],
        [2.7, 0.9, 2.2],
        [-3.4, -2.5, 1.2],
        [3.1, -3.0, 0.1],
      ]) {
        const c = Math.cos(a),
          d = Math.sin(a),
          y = 0.1 - z * k.t.grade(r.s + 5.5);
        m.at(f);
        m.use(L.NONE, 0.55);
        m.tube([x, y, z], [x + c * 0.62, y - 0.06, z + d * 0.62], 0.095, 0.012, '#f26a12', 9);
        for (const q of [-0.5, 0, 0.5])
          m.tube(
            [x, y, z],
            [x - Math.cos(a + q) * 0.3, y + 0.05, z - Math.sin(a + q) * 0.3],
            0.022,
            0.008,
            '#3f8a2c',
            5,
          );
      }
      m.at(null);
    }
    yield;
    {
      const r = ramp(k, 'clip');
      m.use(L.NONE, 0.5);
      wedge(k, m, r, '#5b2bb0');
      k.decal(
        r.s,
        r.len,
        r.d,
        r.w,
        k.words(760, 830, (g, w, h, ai) => {
          g.fillStyle = '#9146ff';
          g.fillRect(0, 0, w, h);
          k.logo(g, 'twitch', w / 2, h * 0.38, 370);
          say(g, ai ? 'AI CLIPS THAT' : 'CLIP THAT', w / 2, h * 0.8, 150, '#fff', w * 0.88);
          g.fillStyle = '#eb0400';
          g.beginPath();
          g.roundRect(36, 36, 168, 74, 12);
          g.fill();
          say(g, 'LIVE', 120, 73, 56, '#fff');
        }),
        'clip',
        onRamp(k, r),
      );
    }
    yield;
    {
      const map = k.words(512, 980, (g, w, h) => {
        g.fillStyle = '#18181b';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = '#9146ff';
        g.lineWidth = 26;
        g.strokeRect(13, 13, w - 26, h - 26);
        const x = w * 0.4,
          y = h * 0.34;
        g.fillStyle = '#fff';
        g.beginPath();
        g.moveTo(x - 110, y - 46);
        g.lineTo(x - 46, y - 46);
        g.lineTo(x + 34, y - 122);
        g.lineTo(x + 34, y + 122);
        g.lineTo(x - 46, y + 46);
        g.lineTo(x - 110, y + 46);
        g.closePath();
        g.fill();
        g.strokeStyle = '#ff5a5a';
        g.lineWidth = 30;
        g.lineCap = 'round';
        for (const q of [-1, 1]) {
          g.beginPath();
          g.moveTo(x + 84, y - 52 * q);
          g.lineTo(x + 188, y + 52 * q);
          g.stroke();
        }
        say(g, 'MUTE', w / 2, h * 0.62, 190, '#fff', w * 0.86);
        say(g, 'CHAT', w / 2, h * 0.8, 190, '#bf94ff', w * 0.86);
      });
      for (const p of k.S.mutes) k.decal(p.s, p.len, p.d, p.w, map, 'mute');
    }
    k.pads();
    k.add(cast(new THREE.Mesh(m.build(), mat())), 'batch', 60, 400);
    yield;
    yield* this.trolleys();
    yield* this.whales();
    yield* k.scooters();
    yield* k.office(['STAND-UP: 9 AM. SIT DOWN BY 9:04', 'STAND-UP: THE AGENTS WENT AHEAD'], ['DEMO DAY', 'AI DAY']);
  }
  private many(g: THREE.BufferGeometry, mt: THREE.Material, n: number, name: string, a: number, b: number) {
    const o = new THREE.InstancedMesh(g, mt, n);
    o.frustumCulled = false;
    return this.k.add(o, name, a, b, true);
  }
  /** Shopping carts that got away. */
  private *trolleys(): Generator {
    const m = new Mesher(),
      wire = '#c3c8cc',
      n = this.k.course.moving.filter((c) => c.cart).length;
    m.use(L.NONE, 0.3, 0.8);
    const W = (z: number, y: number) => 0.25 + (0.05 * (z + 0.45)) / 0.9 + (y - 0.4) * 0.07;
    for (const y of [0.42, 0.55, 0.68, 0.81, 0.94]) {
      for (const s of [-1, 1])
        m.tube(
          [s * W(-0.45, y), y, -0.45],
          [s * W(0.45, y), y, 0.45],
          y > 0.9 ? 0.016 : 0.009,
          y > 0.9 ? 0.016 : 0.009,
          wire,
          5,
          false,
        );
      for (const z of [-0.45, 0.45])
        m.tube([-W(z, y), y, z], [W(z, y), y, z], y > 0.9 ? 0.016 : 0.009, y > 0.9 ? 0.016 : 0.009, wire, 5, false);
    }
    for (let i = 0; i <= 6; i++) {
      const z = -0.45 + i * 0.15;
      for (const s of [-1, 1])
        m.tube([s * W(z, 0.42), 0.42, z], [s * W(z, 0.94), 0.94, z], 0.008, 0.008, wire, 4, false);
      m.tube([-W(z, 0.42), 0.42, z], [W(z, 0.42), 0.42, z], 0.008, 0.008, wire, 4, false);
    }
    for (let i = 0; i <= 4; i++)
      for (const z of [-0.45, 0.45]) {
        const u = i / 2 - 1;
        m.tube([u * W(z, 0.42), 0.42, z], [u * W(z, 0.94), 0.94, z], 0.008, 0.008, wire, 4, false);
      }
    yield;
    for (const s of [-1, 1]) {
      m.tube([s * 0.27, 0.42, 0.42], [s * 0.29, 0.15, 0.46], 0.017, 0.017, wire, 6, false);
      m.tube([s * 0.22, 0.42, -0.4], [s * 0.25, 0.15, -0.46], 0.017, 0.017, wire, 6, false);
      m.tube([s * 0.29, 0.15, 0.46], [s * 0.25, 0.15, -0.46], 0.015, 0.015, wire, 6, false);
      m.tube([s * 0.31, 0.94, 0.45], [s * 0.31, 1.03, 0.6], 0.016, 0.016, wire, 6, false);
    }
    m.use(L.NONE, 0.4);
    m.tube([-0.33, 1.03, 0.6], [0.33, 1.03, 0.6], 0.028, 0.028, '#ff7009', 8);
    m.use(L.NONE, 0.7);
    for (const x of [-0.29, 0.29])
      m.tube([x - 0.02, 0.075, 0.46], [x + 0.02, 0.075, 0.46], 0.075, 0.075, '#22252a', 12);
    for (const x of [-0.25, 0.25])
      m.tube([x - 0.02, 0.075, -0.46], [x + 0.02, 0.075, -0.46], 0.075, 0.075, '#22252a', 12);
    // The shopping: two paper bags, bread, leeks, milk, a melon and far too many carrots.
    m.use(L.NONE, 0.9);
    m.box(-0.12, 0.72, 0.2, 0.26, 0.56, 0.34, '#c79c68');
    m.box(0.14, 0.68, -0.18, 0.24, 0.48, 0.32, '#bb8f5b');
    m.use(L.NONE, 0.6);
    m.box(0.17, 0.62, 0.24, 0.13, 0.36, 0.13, '#f2f4f7');
    m.box(0.17, 0.83, 0.24, 0.13, 0.07, 0.13, '#3b7dd8', [0.2, 1]);
    for (const [x, z, a] of [
      [-0.16, 0.14, 0.2],
      [-0.09, 0.24, -0.15],
    ])
      m.tube([x, 0.7, z], [x + a * 0.5, 1.26, z - 0.1], 0.042, 0.03, '#d59a4e', 8);
    for (const x of [-0.04, 0.0]) m.tube([x, 0.7, 0.3], [x + 0.07, 1.2, 0.33], 0.02, 0.035, '#5c9a3a', 6);
    {
      const b = new THREE.SphereGeometry(0.15, 14, 10).translate(-0.13, 0.6, -0.2);
      m.geometry(b, (x, _y, z) =>
        Math.sin(Math.atan2(z + 0.2, x + 0.13) * 9) > 0 ? [0.03, 0.16, 0.04] : [0.1, 0.34, 0.09],
      );
    }
    for (const [x, z] of [
      [0.08, -0.2],
      [0.14, -0.12],
      [0.2, -0.22],
      [0.13, -0.28],
    ]) {
      m.tube([x, 0.84, z], [x + 0.02, 1.06, z - 0.02], 0.012, 0.034, '#f26a12', 7);
      m.tube([x + 0.02, 1.06, z - 0.02], [x + 0.03, 1.2, z], 0.02, 0.006, '#3f8a2c', 5);
    }
    yield;
    const o = (this.carts = this.many(m.build(), mat(), n, 'carts', 60, 430)),
      p = new Mesher().use(L.NONE, 0.6),
      uv = [0, 0, 1, 0, 1, 1, 0, 1],
      z = 0.468;
    void o;
    p.quad([-0.27, 0.46, z], [0.27, 0.46, z], [0.285, 0.9, z], [-0.285, 0.9, z], '#fff', uv);
    for (const s of [-1, 1]) {
      const x = s * 0.31,
        a: V3 = [x, 0.46, 0.38 * s],
        b: V3 = [x, 0.46, -0.38 * s],
        c: V3 = [x + s * 0.02, 0.9, -0.38 * s],
        d: V3 = [x + s * 0.02, 0.9, 0.38 * s];
      p.quad(a, b, c, d, '#fff', uv);
    }
    this.bags = this.many(
      p.build(),
      this.k.words(512, 420, (g, w, h, ai) => {
        g.fillStyle = '#faf1e5';
        g.fillRect(0, 0, w, h);
        this.k.logo(g, 'instacart', w / 2, h * 0.38, 270);
        say(g, ai ? 'instacart.ai' : 'instacart', w / 2, h * 0.84, 100, '#003d29', w * 0.92);
      }),
      n,
      'cart-signs',
      60,
      430,
    );
    yield;
  }
  /** Docker's whales, out on a delivery. They stop when they feel like it. */
  private *whales(): Generator {
    const k = this.k,
      n = k.course.moving.filter((c) => c.whale).length,
      w = yield* whale();
    this.pod = this.many(w.body, mat(), n, 'whales', 420, 740);
    this.tails = this.many(w.tail, mat(), n, 'whale-tails', 420, 740);
    this.loads = this.many(w.load, mat(), n, 'whale-loads', 420, 740);
    yield;
    this.plates = this.many(
      w.plates,
      k.words(1040, 420, (g, W, h, ai) => {
        g.fillStyle = '#f4f7fa';
        g.fillRect(0, 0, W, h / 2);
        k.logo(g, 'docker', W * 0.2, h * 0.25, 190, '#1d63ed');
        say(g, 'docker', W * 0.6, h * 0.235, 176, '#1d63ed');
        g.fillStyle = '#15181d';
        g.fillRect(0, h / 2, W, h / 2);
        say(g, ai ? 'WORKS ON MY GPU' : 'WORKS ON MY MACHINE', W / 2, h * 0.755, 108, '#fff', W * 0.92);
      }),
      n,
      'whale-plates',
      420,
      740,
    );
    this.stuck = this.many(
      w.stuck,
      k.words(860, 260, (g, W, h) => {
        g.fillStyle = '#d0261c';
        g.fillRect(0, 0, W, h);
        g.fillStyle = PAPER;
        g.fillRect(14, 14, W - 28, h - 28);
        say(g, 'PORT 8080', W / 2, h * 0.33, 104, '#d0261c', W * 0.86);
        say(g, 'IS ALREADY IN USE', W / 2, h * 0.7, 80, INK, W * 0.86);
      }),
      n,
      'whale-signs',
      420,
      740,
    );
    this.lamps = this.many(w.lamps, flatMat({ color: '#ffae1a' }), n, 'whale-lamps', 420, 740);
    yield;
  }
  reset() {
    /* everything goes by the clock */
  }
  private place(s: number, d: number, yaw: number, roll: number, lift = 0) {
    const t = this.k.t,
      a = t.at(s);
    return this.m.compose(
      this.p.set(a.x - a.tz * d, a.y + 0.02 + lift, a.z + a.tx * d),
      this.q.setFromEuler(this.e.set(Math.atan(t.grade(s)), Math.atan2(-a.tx, -a.tz) + yaw, roll, 'YXZ')),
      this.one,
    );
  }
  update(s: number, time: number) {
    const t = this.k.t;
    if (this.list.length !== t.moving.length || this.list[0]?.c !== t.moving[0])
      this.list = t.moving.map((c, i) => ({ c, i }));
    void s;
    let a = 0,
      b = 0;
    for (const { c, i } of this.list) {
      const hit = this.k.down?.i === i && time > this.k.down.t ? time - this.k.down.t : 0,
        now = time - hit,
        at = t.carAt(c, now);
      if (c.cart && this.carts?.visible && this.bags) {
        // it swings its tail out as it weaves, and once hit it goes over
        const d = t.carD(c, now),
          dd = (t.carD(c, now + 0.1) - d) / 0.1,
          live = t.carV(c, now) ? 1 : 0,
          fell = 1 - Math.exp(-hit * 7),
          m = this.place(
            at + (hit ? 3 * (1 - Math.exp(-hit * 2)) : 0),
            d,
            -Math.atan2(dd, c.v) * 1.25 * live + 0.07 * Math.sin(now * 13 + i) * live + 2.2 * (1 - Math.exp(-hit * 2)),
            1.5 * fell + 0.02 * Math.sin(now * 17 + i) * live,
            0.27 * fell,
          );
        this.carts.setMatrixAt(a, m);
        this.bags.setMatrixAt(a++, m);
      } else if (c.whale && this.pod?.visible && this.tails && this.loads && this.plates && this.stuck && this.lamps) {
        // it noses up and down as if there were a swell, and the tail keeps time
        const v = t.carV(c, now),
          go = v ? 1 : 0.35,
          ph = now * 2.1 + i * 1.7,
          m = this.place(
            at,
            c.d,
            0.012 * go * Math.sin(ph * 0.5),
            0.01 * go * Math.sin(ph) + 0.11 * Math.exp(-hit * 1.6) * Math.sin(hit * 7),
          ); // and wallows when somebody rides into it
        for (const o of [this.pod, this.loads, this.plates]) o.setMatrixAt(b, m);
        this.lamps.setMatrixAt(b, v < 0.4 && (time * 1.5 + i * 0.13) % 1 < 0.55 ? m : this.off);
        this.stuck.setMatrixAt(b, c.v ? this.off : m);
        this.tails.setMatrixAt(
          b,
          this.wag
            .makeRotationX(-0.1 - 0.16 * go * Math.sin(ph * 1.5))
            .setPosition(HINGE[0], HINGE[1], HINGE[2])
            .premultiply(m),
        );
        b++;
      }
    }
    for (const o of a ? [this.carts, this.bags] : []) {
      o!.count = a; // fewer of them on easy
      o!.instanceMatrix.needsUpdate = true;
    }
    for (const o of b ? [this.pod, this.tails, this.loads, this.plates, this.stuck, this.lamps] : [])
      o!.instanceMatrix.needsUpdate = true;
  }
}

// ---------- level 4: Series A ----------
export class SeriesA {
  private k: Startup;
  private sheets: THREE.Mesh[] = [];
  private hung: Sheet[] = [];
  private e = new THREE.Euler();
  /** Loose sheets you have signed, and when. Set by the game. */
  signed: { i: number; t: number }[] = [];
  constructor(k: Startup) {
    this.k = k;
  }
  *build(): Generator {
    const k = this.k,
      m = new Mesher();
    yield* k.signs();
    yield;
    {
      // The biggest payment card in San Francisco.
      const r = ramp(k, 'card');
      m.use(L.NONE, 0.35);
      wedge(k, m, r, '#3f38c9');
      k.decal(
        r.s,
        r.len,
        r.d,
        r.w,
        k.words(640, 900, (g, w, h, ai) => {
          const b = g.createLinearGradient(0, h, w, 0);
          b.addColorStop(0, '#4b45e6');
          b.addColorStop(0.55, '#635bff');
          b.addColorStop(1, '#00c4f0');
          g.fillStyle = b;
          g.fillRect(0, 0, w, h);
          k.logo(g, 'stripe', w * 0.24, h * 0.12, 150);
          g.fillStyle = '#e9c46a';
          g.beginPath();
          g.roundRect(w * 0.62, h * 0.065, 170, 124, 18);
          g.fill();
          g.strokeStyle = 'rgba(70,50,10,.55)';
          g.lineWidth = 5;
          for (const y of [0.33, 0.66]) {
            g.beginPath();
            g.moveTo(w * 0.62, h * 0.065 + 124 * y);
            g.lineTo(w * 0.62 + 170, h * 0.065 + 124 * y);
            g.stroke();
          }
          say(g, ai ? 'TOKENS' : 'TAP', w / 2, h * 0.4, 250, '#fff', w * 0.86);
          say(g, ai ? 'ACCEPTED' : 'TO PAY', w / 2, h * 0.6, 170, '#fff', w * 0.86);
          say(g, '4242 4242 4242 4242', w / 2, h * 0.8, 60, 'rgba(255,255,255,.92)', w * 0.88);
          say(g, 'YOUR STARTUP, INC.', w / 2, h * 0.9, 44, 'rgba(255,255,255,.85)', w * 0.8, 700);
        }),
        'card',
        onRamp(k, r),
      );
    }
    yield;
    {
      // Nobody has read this pull request.
      const r = ramp(k, 'merge');
      m.use(L.NONE, 0.5);
      wedge(k, m, r, '#2b2438');
      k.decal(
        r.s,
        r.len,
        r.d,
        r.w,
        k.words(860, 930, (g, w, h, ai) => {
          g.fillStyle = '#fbfafd';
          g.fillRect(0, 0, w, h);
          g.fillStyle = '#171321';
          g.fillRect(0, 0, w, 150);
          k.logo(g, 'gitlab', 92, 76, 104);
          g.textAlign = 'left';
          say(g, ai ? 'Merge request by a bot' : 'Merge request, 4:58 pm Friday', 172, 78, 52, '#fff', w - 210);
          say(g, '+12,481', 60, 226, 84, '#108548', 380);
          say(g, '−3', 470, 226, 84, '#dd2b0e', 200);
          for (const [i, l] of [0.86, 0.62, 0.74, 0.5].entries()) {
            g.fillStyle = i === 2 ? '#fcd9d3' : '#d3f0dc';
            g.fillRect(60, 292 + i * 62, (w - 120) * l, 42);
          }
          g.textAlign = 'center';
          say(g, ai ? 'Reviewed by nobody' : 'LGTM', w / 2, h * 0.655, ai ? 84 : 128, '#171321', w * 0.86);
          g.fillStyle = '#108548';
          g.beginPath();
          g.roundRect(60, h * 0.76, w - 120, 172, 22);
          g.fill();
          say(g, 'MERGE', w / 2, h * 0.76 + 88, 150, '#fff');
        }),
        'merge',
        onRamp(k, r),
      );
    }
    yield;
    k.pads();
    k.add(cast(new THREE.Mesh(m.build(), mat())), 'series-a', 60, 420);
    yield;
    for (const good of [true, false])
      for (let i = 0; i < (good ? GOOD : BAD).length; i++) {
        paper(good, i);
        if (i % 2) yield;
      }
    const g = new THREE.PlaneGeometry(1.34, 1.6, 6, 6),
      p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setZ(i, 0.09 * Math.sin(p.getX(i) * 2.3 + p.getY(i) * 1.6)); // paper is never flat
    for (let i = 0; i < k.S.sheets!.length; i++) {
      const o = new THREE.Mesh(g, paper(true, 0));
      o.frustumCulled = false;
      o.layers.set(3);
      /* the paper is drawn on the finished picture: on any other layer it is hidden until you are on top of it */ this.sheets.push(
        k.add(o, 'sheet', 60, 800, true),
      );
    }
    yield;
    yield* k.scooters();
    yield* k.office(['DUE DILIGENCE. PLEASE HOLD', 'DUE DILIGENCE BY CHATBOT'], ['THE CLOSING', 'THE AI CLOSING']);
  }
  /** Every paper it might need, so the pictures can be sent to the graphics chip ahead of time. */
  get pictures() {
    return [...GOOD.map((_, i) => paper(true, i)), ...BAD.map((_, i) => paper(false, i))].map(
      (m) => m.uniforms.uMap.value as THREE.Texture,
    );
  }
  reset() {
    this.signed = [];
  }
  update(s: number, time: number) {
    const t = this.k.t,
      S = t.course.startups!.sheets;
    if (!S) return;
    if (S !== this.hung) {
      this.hung = S;
      S.forEach((q, i) => {
        if (this.sheets[i]) this.sheets[i].material = paper(q.good, q.terms);
      });
      for (const o of this.sheets.slice(S.length)) o.visible = false;
    }
    S.forEach((q, i) => {
      const o = this.sheets[i];
      if (!o) return;
      o.visible = q.s > s - 12 && q.s < s + 130;
      if (!o.visible) return;
      const g = this.signed.find((x) => x.i === i),
        u = g ? Math.max(0, time - g.t) * 1.9 : 0;
      if (u >= 1) {
        o.visible = false;
        return;
      }
      // Fine print: green until you are close, then it turns over once and is red.
      const over = q.lure === undefined ? 1 : THREE.MathUtils.clamp((FINE.from - (q.s - s)) / FINE.over, 0, 1);
      if (q.lure !== undefined) o.material = over < 0.5 ? paper(true, q.lure) : paper(false, q.terms);
      // The bad ones hang low enough to jump. A signed one whirls up and away.
      const a = t.at(q.s + u * 9),
        d = sheetAt(q, time),
        w = time * 1.7 + q.phase,
        big = 1 + 1.1 * THREE.MathUtils.smoothstep(q.s - s, 16, 62);
      /* far ones are drawn larger, so there is time to read them; life size by the time you get there */ o.position.set(
        a.x - a.tz * d,
        t.height(q.s + u * 9, d) +
          (q.good ? 1.24 : 0.9) +
          0.35 * (big - 1) +
          1.15 *
            THREE.MathUtils.smoothstep(
              q.s - s,
              9,
              30,
            ) /* seen over your own shoulders, then down to where it really hangs */ +
          0.07 * Math.sin(w * 1.3) +
          u * 2.6,
        a.z + a.tx * d,
      );
      o.rotation.copy(
        this.e.set(
          0.1 * Math.sin(w) + u * 5,
          Math.atan2(-a.tx, -a.tz) + 0.22 * Math.sin(w * 0.8) + u * 9 + (over % 1) * 6.2832,
          0.09 * Math.sin(w * 1.1 + 1),
          'YXZ',
        ),
      );
      o.scale.setScalar(big * (1 - u * u));
      o.updateMatrixWorld();
    });
  }
}
