// The startup hill's set pieces: the bridge, the signs with each company's mark, five things to jump, and the office at the end.
// Everything that moves is a pure function of ride time or of where you are, so replays and ghosts see the same thing.
import * as THREE from 'three';
import { DESK } from '../../shared/land.ts';
import type { CoinHit } from '../../shared/wreck.ts';
import { coinAt, course, type Course, type Level, type News, type Startups } from '../../shared/course.ts';
import { rampAt, type Track } from '../../shared/track.ts';
import { L, Mesher, TILE, full, plain, rng, scaleC } from './geo.ts';
import { flatMat, mat, shared } from './material.ts';
import { ORANGE, art, coinMark, mark, say, type G } from './signs.ts';
import { Ipo } from './ipo.ts';
import { Reddit } from './reddit.ts';
import { setNight } from './night.ts';
import { Batch, Interview, SeriesA } from './levels.ts';
import { cast } from './light.ts';
import { carGeometry } from './cars.ts';
import { BRAND, type Mark } from './logos.ts';
import { bare, crowd } from '../rider.ts';
import { BAG, courier, moped, shadeMat } from './dasher.ts';
import type { World } from './world.ts';

type V3 = readonly [number, number, number];
const M4 = THREE.Matrix4;
/** Someone sitting down, facing -z. The shirt takes the instance colour. */
function sitter(m: Mesher, seat: number) {
  const skin = '#a5745a',
    jeans = '#2f3a4a';
  m.use(L.NONE, 0.75);
  m.tintNow = 0;
  for (const s of [-1, 1]) {
    m.tube([s * 0.1, seat + 0.06, 0.06], [s * 0.13, seat + 0.05, -0.38], 0.085, 0.066, jeans, 8);
    m.tube([s * 0.13, seat + 0.05, -0.38], [s * 0.13, seat - 0.38, -0.32], 0.062, 0.045, jeans, 8);
    m.box(s * 0.13, seat - 0.42, -0.37, 0.09, 0.08, 0.25, '#e4e1da');
  }
  m.tintNow = 1;
  m.tube([0, seat, 0.06], [0, seat + 0.32, 0.02], 0.165, 0.175, '#ffffff', 10);
  m.tube([0, seat + 0.32, 0.02], [0, seat + 0.52, 0.01], 0.175, 0.085, '#ffffff', 10);
  for (const s of [-1, 1]) {
    m.tube([s * 0.19, seat + 0.45, 0.02], [s * 0.25, seat + 0.2, -0.1], 0.055, 0.045, '#ffffff', 7);
    m.tintNow = 0;
    m.tube([s * 0.25, seat + 0.2, -0.1], [s * 0.22, seat + 0.24, -0.38], 0.042, 0.034, skin, 7);
    m.tintNow = 1;
  }
  m.tintNow = 0;
  m.tube([0, seat + 0.5, 0.01], [0, seat + 0.6, 0], 0.05, 0.05, skin, 8);
  const ball = new THREE.SphereGeometry(1, 14, 10),
    c = new THREE.Color();
  const blob = (x: number, y: number, z: number, a: number, b: number, d: number, col: string) => {
    const g = ball.clone().scale(a, b, d).translate(x, y, z);
    c.set(col);
    const k: V3 = [c.r, c.g, c.b];
    m.geometry(g, () => k);
  };
  blob(0, seat + 0.71, -0.015, 0.088, 0.115, 0.1, skin);
  blob(0, seat + 0.755, 0.022, 0.098, 0.095, 0.108, '#2a1c14');
}

const UP = new THREE.Vector3(0, 1, 0);
/** Something with words on it, which can be repainted when the headline says that everything is AI now. */
interface Plate {
  m: THREE.ShaderMaterial;
  w: number;
  h: number;
  draw: (g: G, w: number, h: number, ai: boolean) => void;
  plain: THREE.Texture;
  ai?: THREE.Texture;
}
/** Everything one level puts on the street. Built once, a slice at a time, then shown or hidden. */
export class Stage {
  readonly root = new THREE.Group();
  readonly course: Course;
  readonly near: { o: THREE.Object3D; s0: number; s1: number }[] = [];
  readonly plates: Plate[] = [];
  build: Generator | null = null;
  /** The Dashers: scooters, riders, what is printed on the bags, shadows. */ readonly fleet: THREE.InstancedMesh[] =
    [];
  /** How far each of them is ducking. */ bent?: THREE.InstancedBufferAttribute;
  rode = 0;
  /** One stand-in per Dasher that is up and riding, in its place and pose. The camera follows each through the picture, or what is printed on the bag would smear. */
  readonly carts: THREE.Object3D[] = [];
  readonly tables: THREE.Group[] = [];
  extra?: Reddit | Interview | Batch | SeriesA | Ipo;
  readonly level: Level;
  constructor(level: Level, c: Course) {
    this.level = level;
    this.course = c;
  }
}

export class Startup {
  readonly t: Track;
  private w: World;
  readonly visibility: World['visibility'];
  private base: Stage;
  private stages = new Map<Level, Stage>();
  /** Where new things go. */
  private into: Stage;
  private on: Stage;
  private ai = false;
  private r = rng(2005);
  private coins: THREE.Group[] = [];
  private discs: THREE.Mesh[] = [];
  private doors: THREE.Group[] = [];
  private bed?: THREE.Mesh;
  private back?: THREE.Group;
  private cars?: THREE.InstancedMesh;
  private paddles: { o: THREE.Group; g: G; t: THREE.Texture }[] = [];
  private hall: THREE.Matrix4;
  private D: number;
  private open = 0;
  private last = 0;
  private m = new M4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private e = new THREE.Euler();
  private one = new THREE.Vector3(1, 1, 1);
  private c = new THREE.Color();
  /** Set by the game: when you hit the bed, whether you went into the box, and the investors' marks. */
  bounced = -9;
  boxed = -1;
  marks = 0;
  private marksAt = -1;
  private shown = 0;

  constructor(w: World, t: Track) {
    this.w = w;
    this.visibility = w.visibility;
    this.t = t;
    this.base = this.into = new Stage(1, t.course);
    this.on = this.stage(t.draw.level);
    this.on.root.visible = true;
    const [a, b] = this.S.hall,
      A = t.at(a),
      B = t.at(b),
      f = new THREE.Vector3(B.x - A.x, 0, B.z - A.z);
    this.D = f.length();
    f.normalize();
    this.hall = new M4()
      .makeBasis(new THREE.Vector3(-f.z, 0, f.x), new THREE.Vector3(0, 1, 0), f.clone().negate())
      .setPosition(A.x, A.y, A.z);
    shared.uRoom.value
      .copy(this.hall)
      .multiply(new M4().makeTranslation(0, 4.5, -this.D / 2))
      .scale(new THREE.Vector3(11.05, 8.6, this.D / 2 - 0.25))
      .invert();
  }
  /** The level being built, or else the one being ridden. */
  get S(): Startups {
    return (this.into === this.base ? this.t.course : this.into.course).startups!;
  }
  get course() {
    return this.into === this.base ? this.t.course : this.into.course;
  }
  ramp(s: number, d: number) {
    return rampAt(this.course.ramps, s, d);
  }

  // ---------- levels ----------
  private stage(l: Level): Stage {
    let st = this.stages.get(l);
    if (st) return st;
    this.stages.set(l, (st = new Stage(l, course(this.w.hill.meta, { level: l, news: '', seed: 1 }))));
    this.w.root.add(st.root);
    st.root.name = `level-${l}`;
    st.root.visible = false;
    st.root.userData.stage = true;
    st.build = this.within(
      st,
      l === 1
        ? this.first()
        : (st.extra =
            l === 2
              ? new Interview(this)
              : l === 3
                ? new Batch(this)
                : l === 4
                  ? new SeriesA(this)
                  : new Ipo(this)).build(),
    );
    return st;
  }
  private *within(st: Stage, g: Generator): Generator {
    for (;;) {
      const was = this.into;
      this.into = st;
      const r = g.next();
      this.into = was;
      if (r.done) return;
      yield;
    }
  }
  /** Build a level a slice at a time: call until it returns false. */
  raise(l: Level) {
    const st = this.stage(l);
    if (st.build?.next().done) {
      st.build = null;
      if (l !== 1) this.w.freeze();
      if (this.ai && st === this.on) this.dress(true);
    }
    return !!st.build;
  }
  /** Show this level and hide the others. Finishes it on the spot if it is not up yet. Returns true if the street now looks different. */
  show(l: Level, news: News) {
    const st = this.stage(l),
      was = this.on;
    if (st !== was) while (st.build) this.raise(l);
    for (const q of this.stages.values()) q.root.visible = q === st;
    this.on = st;
    this.dress(news === 'ai');
    for (const o of st.fleet) o.count = Math.min(o.instanceMatrix.count, this.t.moving.filter((c) => c.scooter).length);
    this.winter(news === 'winter');
    setNight(!!st.course.night);
    return was !== st;
  }
  /** Snow on everything, snow cloud overhead, and the air itself pale with it. */
  private winter(on: boolean) {
    shared.uSnow.value = on ? 1 : 0;
    shared.uFogA.value.set(...((on ? [0.62, 0.665, 0.72] : [0.5, 0.56, 0.63]) as [number, number, number]));
    shared.uFogB.value.set(...((on ? [0.95, 0.62, 0.34] : [2.6, 1.62, 0.78]) as [number, number, number]));
  }
  ready(l: Level) {
    return !this.stage(l).build;
  }
  /** Pictures a level needs on the graphics chip, so they can be sent over ahead of time. */
  pictures(l: Level) {
    const out: THREE.Texture[] = [];
    this.stage(l).root.traverse((o) => {
      const t = ((o as THREE.Mesh).material as THREE.ShaderMaterial | undefined)?.uniforms?.uMap?.value as
        THREE.Texture | undefined;
      if (t && !out.includes(t)) out.push(t);
    });
    const x = this.stage(l).extra;
    if (x instanceof SeriesA) out.push(...x.pictures.filter((t) => !out.includes(t)));
    return out;
  }
  get terms() {
    const q = this.on.extra;
    return q instanceof SeriesA ? q : null;
  }
  /** Seen from high up, on the title, the fog has to let some of the street through. */
  thin = 1;
  get reddit() {
    const q = this.on.extra;
    return q instanceof Reddit ? q : null;
  }
  get ipo() {
    const q = this.on.extra;
    return q instanceof Ipo ? q : null;
  }
  get quiz() {
    const q = this.on.extra;
    return q instanceof Interview ? q : null;
  }
  /** Repaint every sign. The AI set is painted the first time it is needed, or ahead of time by `paint`. */
  private dress(ai: boolean) {
    this.ai = ai;
    for (const q of [...this.base.plates, ...this.on.plates])
      q.m.uniforms.uMap.value = ai ? (q.ai ??= art(q.w, q.h, (g, w, h) => q.draw(g, w, h, true))) : q.plain;
  }
  /** One small job per sign, so that the AI boom does not cost a pause at the start line. */
  paint(l: Level, up: (t: THREE.Texture) => void): (() => void)[] {
    return [...this.base.plates, ...this.stage(l).plates]
      .filter((q) => !q.ai)
      .map((q) => () => {
        if (!q.ai) up((q.ai = art(q.w, q.h, (g, w, h) => q.draw(g, w, h, true))));
      });
  }
  /** A material with writing on it that knows its AI version. */
  words(w: number, h: number, draw: Plate['draw'], brand: boolean | 'vinyl' = true) {
    const plain = art(w, h, (g, a, b) => draw(g, a, b, false)),
      m = brand === 'vinyl' ? mat({ map: plain, vinyl: true }) : flatMat({ map: plain, brand });
    this.into.plates.push({ m, w, h, draw, plain });
    return m;
  }
  private *first(): Generator {
    yield* this.signs();
    yield* this.props();
    yield* this.scooters();
    yield* this.office(
      ['OFFICE HOURS: 10 MINUTES, NO SMALL TALK', 'OFFICE HOURS WITH A CHATBOT'],
      ['DEMO DAY', 'AI DAY'],
    );
  }

  /** A frame on the street: +x to the rider's right, +y up, +z back toward the rider. */
  at(s: number, d = 0, y = 0, steep = false) {
    const a = this.t.at(s),
      f = new THREE.Vector3(a.tx, steep ? this.t.grade(s) : 0, a.tz).normalize(),
      x = new THREE.Vector3(-a.tz, 0, a.tx),
      u = new THREE.Vector3().crossVectors(f.clone().negate(), x);
    return new M4().makeBasis(x, u, f.negate()).setPosition(a.x - a.tz * d, a.y + y, a.z + a.tx * d);
  }
  add<T extends THREE.Object3D>(o: T, name: string, s0: number, s1: number, lively = false) {
    o.name = name;
    if (lively) {
      o.userData.lively = true;
      o.traverse((q) => {
        // snow does not stay on things that move
        const u = ((q as THREE.Mesh).material as THREE.ShaderMaterial | undefined)?.uniforms;
        if (u?.uBare) u.uBare.value = 1;
      });
    }
    (this.into === this.base ? this.w.root : this.into.root).add(o);
    this.into.near.push({ o, s0, s1 });
    return o;
  }
  plate(w: number, h: number, map: THREE.Texture | THREE.ShaderMaterial, lit = true) {
    return new THREE.Mesh(
      plain(new THREE.PlaneGeometry(w, h), 0.4),
      map instanceof THREE.ShaderMaterial ? map : lit ? flatMat({ map, brand: true }) : mat({ map }),
    );
  }
  /** At long range the painted face and its backing can share a depth value.
   * Bias just the paint, by a few depth units independent of the viewing angle. */
  private backedPlate(w: number, h: number, map: THREE.Texture | THREE.ShaderMaterial) {
    const face = this.plate(w, h, map);
    face.material.polygonOffset = true;
    face.material.polygonOffsetUnits = -4;
    return face;
  }
  /** A picture laid on the road, following its shape. `up` is how far it floats. */
  decal(
    s: number,
    len: number,
    d: number,
    w: number,
    map: THREE.Texture | THREE.ShaderMaterial,
    name: string,
    top: (s: number) => number = () => 0.045,
    lit: boolean | 'vinyl' = true,
  ) {
    const m = new Mesher().use(L.NONE, 0.6),
      N = 8;
    for (let i = 0; i < N; i++) {
      const p = (k: number, e: number): V3 => {
          const q = s + (len * k) / N,
            a = this.t.at(q),
            y = a.y + top(q - 1e-3);
          return [a.x - a.tz * e, y, a.z + a.tx * e];
        },
        l = d - w / 2,
        r = d + w / 2;
      m.quad(p(i, l), p(i, r), p(i + 1, r), p(i + 1, l), '#ffffff', [
        0,
        i / N,
        1,
        i / N,
        1,
        (i + 1) / N,
        0,
        (i + 1) / N,
      ]);
    }
    if (map instanceof THREE.ShaderMaterial) {
      map.polygonOffset = true;
      map.polygonOffsetFactor = map.polygonOffsetUnits = -4;
    }
    const o = new THREE.Mesh(
      m.build(),
      map instanceof THREE.ShaderMaterial
        ? map
        : lit === 'vinyl'
          ? mat({ map, vinyl: true, offset: -4 })
          : lit
            ? flatMat({ map, brand: true, offset: -4 })
            : mat({ map, offset: -4 }),
    );
    if (o.material.uniforms.uBare) o.material.uniforms.uBare.value = 1; // kept swept: you have to see it to ride over it
    return this.add(o, name, s, s + len);
  }

  // ---------- the bridge over the freeway ----------
  bridge() {
    const t = this.t,
      [a, b] = this.w.hill.meta.bridge!,
      m = new Mesher().use(L.concrete),
      w = this.w,
      o = 7.55,
      s0 = a - 3,
      s1 = b + 3,
      c = '#b7b2a8';
    for (const sd of [-1, 1]) {
      const f = (d0: number, d1: number, y0: number, y1: number, col: string) =>
        sd > 0
          ? w.strip(
              m,
              s0,
              s1,
              3,
              () => d0,
              () => d1,
              () => y0,
              () => y1,
              () => col,
              TILE[L.concrete],
            )
          : w.strip(
              m,
              s0,
              s1,
              3,
              () => -d1,
              () => -d0,
              () => y1,
              () => y0,
              () => col,
              TILE[L.concrete],
            );
      f(o - 0.12, o - 0.12, 0.12, 0.72, c);
      f(o - 0.12, o + 0.22, 0.72, 0.72, '#c9c4b8');
      f(o + 0.22, o + 0.22, 0.72, -1.5, scaleC(c, 0.92) as unknown as string);
    }
    w.strip(
      m,
      s0,
      s1,
      6,
      () => o,
      () => -o,
      () => -1.5,
      () => -1.5,
      () => scaleC(c, 0.5),
      TILE[L.concrete],
    );
    m.use(L.NONE, 0.5, 0.4);
    const steel = '#4d6157';
    for (const sd of [-1, 1]) {
      const at = (s: number, y: number): V3 => {
        const q = t.at(s),
          d = sd * (o + 0.05);
        return [q.x - q.tz * d, q.y + y, q.z + q.tx * d];
      };
      for (let s = s0; s < s1; s += 3) {
        m.tube(at(s, 0.7), at(s, 1.32), 0.035, 0.035, steel, 5, false);
        for (const y of [0.98, 1.3]) m.tube(at(s, y), at(Math.min(s1, s + 3), y), 0.028, 0.028, steel, 5, false);
      }
    }
    m.use(L.concrete);
    for (let s = a + 26; s < b - 12; s += 34) {
      m.at(this.at(s));
      m.box(0, -2.1, 0, 13.4, 1.3, 1.5, scaleC(c, 0.8));
      for (const x of [-4.4, 4.4]) m.box(x, -9, 0, 1.3, 13, 1.3, scaleC(c, 0.86));
      m.at(null);
    }
    this.add(cast(new THREE.Mesh(m.build(), mat())), 'bridge', a, b);
  }
  /** Interstate 280 runs underneath. */
  freeway() {
    const o = (this.cars = new THREE.InstancedMesh(carGeometry(false, true), mat(), 22));
    o.frustumCulled = false;
    const cols = ['#c9ccce', '#1a1c1f', '#7c1a16', '#28405c', '#8d9092', '#e6e4dc'];
    for (let i = 0; i < 22; i++) o.setColorAt(i, this.c.set(cols[i % 6]));
    this.visibility.add(o, true);
    this.add(o, 'freeway', 175, 260, true);
    this.drive(0);
  }
  private drive(time: number) {
    const o = this.cars;
    if (!o) return;
    for (let i = 0; i < 22; i++) {
      const north = i % 2,
        lane = ((i >> 1) % 3) * 3.6 - 3.6,
        u = (((i * 0.0473 * 1.31 + time * (0.082 + (i % 5) * 0.004)) % 1) + 1) % 1,
        z = north ? 150 - u * 310 : -160 + u * 310,
        k = (z + 80) / 211,
        x = (north ? 178 + 12 * k * k : 137 + 32 * Math.min(1, Math.max(0, (z + 160) / 290))) + lane;
      o.setMatrixAt(
        i,
        this.m.compose(
          this.p.set(x, 25.7, z),
          this.q.setFromEuler(this.e.set(0, north ? -0.05 : Math.PI - 0.1, 0)),
          this.one,
        ),
      );
    }
    o.instanceMatrix.needsUpdate = true;
  }

  // ---------- signs: each company's mark over the road ----------
  *signs(): Generator {
    for (const q of this.S.signs) {
      yield;
      const col = BRAND[q.logo as Mark],
        m = new Mesher().use(L.NONE, 0.45, 0.5),
        W = 8.8,
        H = 2.1,
        y = 5.35,
        f = this.at(q.s);
      m.at(f);
      for (const x of [-6.35, 6.35]) {
        m.tube([x, -0.5, 0], [x, y + H / 2 + 0.2, 0], 0.13, 0.11, '#3c4245', 8);
        m.box(x, 0.2, 0, 0.5, 0.5, 0.5, '#8b887f');
      }
      for (const h of [y - H / 2 + 0.2, y + H / 2 - 0.2])
        m.tube([-6.35, h, 0], [6.35, h, 0], 0.07, 0.07, '#3c4245', 6, false);
      m.box(0, y, 0.06, W + 0.16, H + 0.16, 0.2, '#20242a');
      m.at(null);
      const map = this.words(
        1024,
        244,
        (g, w, h, ai) => {
          g.fillStyle = col;
          g.fillRect(0, 0, w, h);
          if (q.logo === 'coinbase') coinMark(g, 130, h / 2, 78, '#fff');
          else this.logo(g, q.logo as Mark, 130, h / 2, q.logo === 'doordash' ? 170 : 164);
          g.textAlign = 'left';
          say(g, ai ? `${q.name} AI` : q.name, 250, h * 0.42, 130, '#fff', 740);
          say(
            g,
            ai ? 'Same as before, now with AI' : /\d/.test(q.batch) ? `Y Combinator, ${q.batch}` : q.batch,
            254,
            h * 0.83,
            44,
            'rgba(255,255,255,.88)',
            720,
            700,
          );
        },
        'vinyl',
      );
      const o = this.backedPlate(W, H, map);
      o.applyMatrix4(f.clone().multiply(new M4().makeTranslation(0, y, 0.18)));
      this.add(cast(new THREE.Mesh(m.build(), mat())), `sign-${q.logo}`, q.s, q.s);
      this.add(o, `mark-${q.logo}`, q.s, q.s);
      // A pair of boards right beside the thing you are about to jump.
      const b = new Mesher().use(L.NONE, 0.45, 0.4),
        tile = this.words(
          512,
          512,
          (g, w, _h, ai) => {
            g.fillStyle = col;
            g.fillRect(0, 0, w, w);
            if (q.logo === 'coinbase') coinMark(g, w / 2, w * 0.4, 138, '#fff');
            else this.logo(g, q.logo as Mark, w / 2, w * 0.41, 300);
            say(
              g,
              q.logo === 'ycombinator'
                ? '10 minutes'
                : q.logo === 'doordash'
                  ? ai
                    ? 'DOORDASH.AI'
                    : 'DOORDASH'
                  : q.name.toLowerCase() + (ai ? '.ai' : ''),
              w / 2,
              w * 0.83,
              92,
              '#fff',
              w * 0.86,
            );
          },
          'vinyl',
        );
      for (const sd of [-1, 1]) {
        const k = this.at(q.at, sd * 6.9).multiply(new M4().makeRotationY(sd * -0.22));
        b.at(k);
        b.tube([0, -0.4, 0], [0, 1.6, 0], 0.09, 0.09, '#3c4245', 8);
        b.box(0, 2.6, -0.02, 2.34, 2.34, 0.16, '#20242a');
        const p = this.backedPlate(2.2, 2.2, tile);
        p.applyMatrix4(k.multiply(new M4().makeTranslation(0, 2.6, 0.075)));
        this.add(p, `mark-${q.logo}`, q.at, q.at);
      }
      b.at(null);
      this.add(cast(new THREE.Mesh(b.build(), mat())), `sign-${q.logo}-boards`, q.at, q.at);
    }
  }

  /** A company's mark in white, or in its own colours where white would not be recognised. */
  logo(g: G, m: Mark, x: number, y: number, size: number, col = '#fff') {
    if (m === 'gitlab') mark(g, m, x, y, size, col === '#fff' ? '#fc6d26' : col);
    else if (m === 'instacart') {
      mark(g, 'instacart', x, y, size, col === '#fff' ? '#ff7009' : col);
      mark(g, 'leaf', x, y, size, '#0aad0a');
    } else mark(g, m, x, y, size, col);
  }

  // ---------- things in the road ----------
  *props(): Generator {
    const t = this.t,
      S = this.S,
      ramp = (look: string) => this.course.ramps.find((r) => r.look === look)!,
      V = (s: number, d: number, y: number): V3 => {
        const a = t.at(s);
        return [a.x - a.tz * d, a.y + y, a.z + a.tx * d];
      };
    const wedge = (m: Mesher, r: { s: number; d: number; len: number; w: number }, col: string, end = true) => {
      const h = (s: number) => this.ramp(Math.min(r.s + r.len - 1e-3, s), r.d) + 0.02,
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
      if (end) m.quad(V(b, q, -0.05), V(b, l, -0.05), V(b, l, h(b)), V(b, q, h(b)), col);
    };
    // Reddit: ride up the upvote, stay off the downvote.
    const arrow = (g: G, w: number, h: number) => {
      g.beginPath();
      g.moveTo(w / 2, h * 0.05);
      g.lineTo(w * 0.93, h * 0.45);
      g.lineTo(w * 0.68, h * 0.45);
      g.lineTo(w * 0.68, h * 0.72);
      g.lineTo(w * 0.32, h * 0.72);
      g.lineTo(w * 0.32, h * 0.45);
      g.lineTo(w * 0.07, h * 0.45);
      g.closePath();
      g.lineJoin = 'round';
      g.lineWidth = 26;
      g.stroke();
      g.fill();
    };
    const up = ramp('up'),
      m = new Mesher().use(L.NONE, 0.5);
    wedge(m, up, '#d93a00');
    this.decal(
      up.s,
      up.len,
      up.d,
      up.w,
      art(512, 720, (g, w, h) => {
        g.fillStyle = '#ff4500';
        g.fillRect(0, 0, w, h);
        g.fillStyle = g.strokeStyle = '#ffffff';
        arrow(g, w, h);
        mark(g, 'reddit', w * 0.2, h * 0.86, 118, '#fff');
        say(g, 'reddit', w * 0.62, h * 0.86, 112, '#fff');
      }),
      'upvote',
      (s) => this.ramp(Math.max(up.s, s), up.d) + 0.03,
      'vinyl',
    );
    const down = S.down!;
    this.decal(
      down.s,
      down.len,
      down.d,
      down.w,
      art(512, 900, (g, w, h) => {
        g.fillStyle = '#e4e8f6';
        g.fillRect(0, 0, w, h);
        g.save();
        g.translate(0, h * 0.86);
        g.scale(1, -1);
        g.fillStyle = g.strokeStyle = '#6a5cff';
        arrow(g, w, h * 0.92);
        g.restore();
        say(g, 'downvote', w / 2, h * 0.93, 78, '#6a5cff');
      }),
      'downvote',
      undefined,
      'vinyl',
    );
    yield;
    yield* (this.into.extra = new Reddit(this)).build();
    // Dropbox: an open cardboard box as big as a van, with a cardboard flap to launch from.
    const card = '#b58a5a',
      B = S.box!,
      flap = ramp('flap'),
      box = new Mesher().use(L.NONE, 0.92);
    wedge(m, flap, '#8f6a42', false);
    const face = (o: { flap?: boolean; w: number; h: number }) =>
      art(o.w, o.h, (g, w, h) => {
        g.fillStyle = '#c39a68';
        g.fillRect(0, 0, w, h);
        const r = rng(w + h);
        for (let i = 0; i < 260; i++) {
          g.fillStyle = `rgba(90,60,30,${0.03 + r() * 0.05})`;
          g.fillRect(0, r() * h, w, 1 + r() * 2);
        }
        g.fillStyle = 'rgba(235,215,170,.55)';
        g.fillRect(w * 0.47, 0, w * 0.06, h);
        mark(
          g,
          'dropbox',
          w * (o.flap ? 0.5 : 0.24),
          h * (o.flap ? 0.4 : 0.5),
          Math.min(w * 0.42, h * 0.82),
          '#0061ff',
        );
        say(
          g,
          'Dropbox',
          w * (o.flap ? 0.5 : 0.64),
          h * (o.flap ? 0.78 : 0.5),
          o.flap ? h * 0.15 : h * 0.42,
          '#0061ff',
        );
      });
    this.decal(
      flap.s,
      flap.len,
      flap.d,
      flap.w,
      face({ flap: true, w: 640, h: 560 }),
      'flap',
      (s) => this.ramp(Math.max(flap.s, s), 0) + 0.03,
      'vinyl',
    );
    const H2 = 1.9,
      side = mat({ map: face({ w: 1024, h: 304 }), double: true, vinyl: true }),
      wall = (a: V3, b: V3, h: number, name: string) => {
        const q = new Mesher().use(L.NONE, 0.92),
          A: V3 = [a[0], a[1] + h, a[2]],
          C: V3 = [b[0], b[1] + h, b[2]];
        q.quad(a, b, C, A, '#ffffff');
        return this.add(cast(new THREE.Mesh(q.build(), side)), name, B.s, B.s + B.len);
      },
      w2 = B.w / 2,
      e = B.s + B.len;
    wall(V(e, -w2, 0), V(B.s, -w2, 0), H2, 'box-left');
    wall(V(B.s, w2, 0), V(e, w2, 0), H2, 'box-right');
    box.quad(V(B.s, w2, 0), V(B.s, -w2, 0), V(B.s, -w2, B.h), V(B.s, w2, B.h), card);
    box.quad(V(B.s, -w2, 0.03), V(B.s, w2, 0.03), V(e, w2, 0.03), V(e, -w2, 0.03), '#8f6a42');
    for (const sd of [-1, 1]) {
      const x = sd * w2,
        X = sd * (w2 + 1.15),
        a = V(B.s + 0.1, x, H2),
        b = V(e - 0.1, x, H2),
        c = V(e - 0.5, X, H2 + 0.45),
        d = V(B.s + 0.5, X, H2 + 0.45);
      if (sd > 0) {
        box.quad(a, d, c, b, '#c79f6d');
        box.quad(b, c, d, a, card);
      } else {
        box.quad(a, b, c, d, '#c79f6d');
        box.quad(d, c, b, a, card);
      }
    } // side flaps hang open
    {
      const r = this.r,
        pop = ['#f3f1ea', '#e7ecf5', '#ffffff', '#9fc2ff'];
      box.use(L.NONE, 0.8);
      for (let i = 0; i < 420; i++) {
        const s = B.s + 0.3 + r() * (B.len - 0.6),
          d = (r() - 0.5) * (B.w - 0.5),
          k = 0.05 + r() * 0.05,
          p = V(s, d, 0.05 + r() * 0.24);
        box.box(p[0], p[1], p[2], k * 2, k, k, pop[i % 4]);
      }
    } // packing peanuts
    // The far wall is hinged: come out through it and it falls.
    {
      const g = (this.back = new THREE.Group()),
        q = new THREE.Mesh(plain(new THREE.PlaneGeometry(B.w, B.h).translate(0, B.h / 2, 0), 0.92), side);
      g.add(q);
      g.applyMatrix4(this.at(e));
      this.add(g, 'box-back', B.s, e, true);
    }
    yield;
    // Airbnb: the air mattress it all began with.
    {
      const Z = S.bed!,
        W = Z.w,
        D = Z.len,
        g = new THREE.BoxGeometry(W, 1, D, 44, 6, 36),
        P = g.getAttribute('position'),
        U = g.getAttribute('uv');
      for (let i = 0; i < P.count; i++) {
        let x = P.getX(i),
          y = P.getY(i) + 0.5,
          z = P.getZ(i);
        const ex = Math.max(0, Math.abs(x) - (W / 2 - 0.32)) / 0.32,
          ez = Math.max(0, Math.abs(z) - (D / 2 - 0.32)) / 0.32,
          k = Math.min(1, Math.hypot(ex, ez)),
          round = Math.sqrt(Math.max(0, 1 - k * k * 0.92));
        U.setXY(i, x / W + 0.5, 0.5 - z / D);
        const tuft = 0.055 * Math.abs(Math.sin((x * Math.PI) / 0.82) * Math.sin((z * Math.PI) / 0.9)) ** 0.35;
        const mid = (y - 0.5) * 2;
        const grow = 1 + 0.02 * (1 - mid * mid);
        x *= grow;
        z *= grow;
        y = 0.5 + (y - 0.5) * round;
        P.setXYZ(i, x, y * (Z.h - 0.05) + (y > 0.75 ? tuft : 0), z);
      }
      g.computeVertexNormals();
      const map = art(1024, 840, (g2, w, h) => {
        g2.fillStyle = '#ff5a5f';
        g2.fillRect(0, 0, w, h);
        g2.strokeStyle = 'rgba(160,20,30,.28)';
        g2.lineWidth = 3;
        for (let i = 1; i < 8; i++) {
          g2.beginPath();
          g2.moveTo((w * i) / 8, 0);
          g2.lineTo((w * i) / 8, h);
          g2.stroke();
        }
        for (let i = 1; i < 6; i++) {
          g2.beginPath();
          g2.moveTo(0, (h * i) / 6);
          g2.lineTo(w, (h * i) / 6);
          g2.stroke();
        }
        for (let i = 0; i < 8; i++)
          for (let j = 0; j < 6; j++) {
            const x = (w * (i + 0.5)) / 8,
              y = (h * (j + 0.5)) / 6,
              k = g2.createRadialGradient(x, y - 14, 6, x, y, 86);
            k.addColorStop(0, 'rgba(255,255,255,.16)');
            k.addColorStop(0.6, 'rgba(255,255,255,0)');
            k.addColorStop(1, 'rgba(120,10,20,.20)');
            g2.fillStyle = k;
            g2.fillRect((w * i) / 8, (h * j) / 6, w / 8, h / 6);
          }
        g2.strokeStyle = 'rgba(130,14,24,.5)';
        g2.lineWidth = 34;
        g2.strokeRect(0, 0, w, h);
        mark(g2, 'airbnb', w / 2, h * 0.39, 440, '#ffffff');
        say(g2, 'airbnb', w / 2, h * 0.8, 190, '#ffffff');
      });
      const cloth = flatMat({ map, brand: true });
      cloth.transparent = false;
      cloth.depthWrite = true;
      const o = (this.bed = new THREE.Mesh(plain(g, 0.42), cloth));
      cast(o);
      const front = this.plate(
        W * 0.94,
        0.36,
        art(1024, 60, (g2, w, h) => {
          g2.fillStyle = '#e8484e';
          g2.fillRect(0, 0, w, h);
          for (const x of [0.17, 0.5, 0.83]) {
            mark(g2, 'airbnb', w * x - 72, h * 0.5, 48, '#fff');
            say(g2, 'airbnb', w * x + 26, h * 0.5, 46, '#fff');
          }
        }),
      );
      front.position.set(0, 0.25, D / 2 + 0.05);
      o.add(front);
      o.applyMatrix4(this.at(Z.s + D / 2, 0, 0.02, true));
      o.userData.base = o.position.y;
      this.add(o, 'bed', Z.s, Z.s + D, true);
      // Two pillows, a foot pump, and the original ad on a board at the kerb.
      m.use(L.NONE, 0.8);
      for (const x of [-1.6, 1.6]) {
        m.at(this.at(Z.s + D + 1.3, x * 2.7, 0.02));
        m.box(0, 0.14, 0, 1.1, 0.24, 0.7, '#f1eee6', [0.8, 0.75]);
      }
      m.at(this.at(Z.s + 1, -4.4, 0));
      m.tube([0, 0.05, 0], [0, 0.42, 0], 0.16, 0.13, '#2b2e33', 10);
      m.box(0, 0.47, 0, 0.42, 0.05, 0.07, '#d33a40');
      m.tube([0.1, 0.08, 0], [0.95, 0.1, 0], 0.025, 0.025, '#1d1f22', 5, false);
      m.at(null);
      const ad = this.plate(
        1.5,
        1.1,
        art(512, 376, (g3, w, h) => {
          g3.fillStyle = '#fbf7ee';
          g3.fillRect(0, 0, w, h);
          say(g3, 'AIR BED', w / 2, h * 0.2, 92, '#ff5a5f');
          say(g3, '& BREAKFAST', w / 2, h * 0.45, 70, '#ff5a5f', 470);
          say(g3, '$80 a night', w / 2, h * 0.68, 54, '#23262a', 460, 700);
          say(g3, 'pop-tarts included', w / 2, h * 0.87, 36, '#23262a', 460, 700);
        }),
      );
      ad.applyMatrix4(this.at(Z.s - 5, 6.25, 1.35));
      this.add(ad, 'ad', Z.s, Z.s);
      m.at(this.at(Z.s - 5, 6.25, 0));
      m.use(L.NONE, 0.7);
      m.box(0, 1.35, -0.05, 1.58, 1.18, 0.06, '#5d4632');
      for (const x of [-0.6, 0.6]) m.box(x, 0.4, -0.05, 0.07, 0.9, 0.07, '#5d4632');
      m.at(null);
    }
    yield;
    // Coinbase: three coins, always climbing or crashing.
    {
      const map = art(512, 512, (g, w) => {
          g.fillStyle = '#0052ff';
          g.fillRect(0, 0, w, w);
          g.strokeStyle = '#ffffff';
          g.lineWidth = 12;
          g.beginPath();
          g.arc(w / 2, w / 2, w * 0.455, 0, 7);
          g.stroke();
          coinMark(g, w / 2, w / 2, w * 0.3, '#ffffff');
        }),
        edge = mat({}),
        faceM = flatMat({ map, brand: true }),
        shade = flatMat({
          map: art(64, 64, (g) => {
            const k = g.createRadialGradient(32, 32, 4, 32, 32, 31);
            k.addColorStop(0, 'rgba(6,8,14,.75)');
            k.addColorStop(1, 'rgba(6,8,14,0)');
            g.clearRect(0, 0, 64, 64);
            g.fillStyle = k;
            g.fillRect(0, 0, 64, 64);
          }),
          opacity: 0.999,
          offset: -5,
        });
      for (const c of S.coins) {
        const g = new THREE.Group(),
          rim = new Mesher().use(L.NONE, 0.24, 1);
        rim.tube([0, 0, -0.17], [0, 0, 0.17], c.r, c.r, '#d9a441', 48);
        for (let i = 0; i < 60; i++) {
          const a = (i / 60) * 6.2832;
          rim.box(Math.cos(a) * c.r, Math.sin(a) * c.r, 0, 0.06, 0.06, 0.32, '#b07d22');
        }
        g.add(new THREE.Mesh(rim.build(), edge));
        for (const s of [1, -1]) {
          const f = new THREE.Mesh(new THREE.CircleGeometry(c.r * 0.965, 44), faceM);
          f.position.z = s * 0.18;
          if (s < 0) f.rotation.y = Math.PI;
          g.add(f);
        }
        this.coins.push(this.add(g, 'coin', c.s, c.s, true));
        const d = new THREE.Mesh(new THREE.PlaneGeometry(c.r * 2.3, 1.7).rotateX(-Math.PI / 2), shade);
        d.applyMatrix4(this.at(c.s, c.d, 0.05, true));
        this.discs.push(this.add(d, 'coin-shade', c.s, c.s, true));
      }
    }
    yield;
    this.pads();
    this.add(cast(new THREE.Mesh(box.build(), mat())), 'box', B.s, e);
    this.add(cast(new THREE.Mesh(m.build(), mat())), 'props', 0, 400);
  }

  /** The standard deal, painted on the road. Ride over it for a push. */
  pads() {
    const map = this.words(
      256,
      460,
      (g, w, h, ai) => {
        g.fillStyle = ORANGE;
        g.fillRect(0, 0, w, h);
        g.strokeStyle = 'rgba(255,255,255,.95)';
        g.lineWidth = 26;
        g.lineJoin = 'miter';
        for (const y of [0.13, 0.3]) {
          g.beginPath();
          g.moveTo(w * 0.14, h * (y + 0.12));
          g.lineTo(w / 2, h * y);
          g.lineTo(w * 0.86, h * (y + 0.12));
          g.stroke();
        }
        say(g, ai ? '$5M' : '$500K', w / 2, h * 0.64, ai ? 124 : 98, '#fff', w * 0.92);
        mark(g, 'ycombinator', w / 2, h * 0.86, 74, '#fff');
      },
      'vinyl',
    );
    for (const p of this.S.pads) this.decal(p.s, p.len, p.d, p.w, map, 'pad');
  }

  // ---------- DoorDash: a swarm of riders ----------
  *scooters(): Generator {
    const st = this.into,
      n = course(this.w.hill.meta, { level: st.level, news: 'rush', seed: 1, mode: 'hard' }).moving.filter(
        (c) => c.scooter,
      ).length /* room for a lunch rush on hard */,
      put = (g: THREE.BufferGeometry, m: THREE.Material, name: string, tints?: string[]) => {
        const o = new THREE.InstancedMesh(g, m, n);
        o.frustumCulled = false;
        if (tints) for (let i = 0; i < n; i++) o.setColorAt(i, this.c.set(tints[i % tints.length]));
        st.fleet.push(this.add(o, name, 420, 740, true));
        return o;
      };
    const scooters = put(moped(), mat({ travels: true }), 'scooters', [
      '#e6e3da',
      '#1b1d21',
      '#7d9f9a',
      '#e6e3da',
      '#8d1c15',
      '#4c5a66',
      '#cdb98f',
    ]);
    this.visibility.add(scooters, true);
    yield;
    const g = courier(n);
    yield;
    put(g, mat({ skin: true, poses: true, print: bare, travels: true }), 'riders', [
      '#b3261a',
      '#24272c',
      '#a81f12',
      '#c23222',
      '#39424f',
    ]);
    // The mark on the back and both sides of the bag, printed on the cloth so the light falls on it like the rest.
    const q = new Mesher().use(L.NONE, 0.72),
      { y0, y1, z0, z1 } = BAG,
      w = BAG.w,
      x = w + 0.004,
      z = z1 + 0.004,
      uv = [0, 0, 1, 0, 1, 1, 0, 1];
    q.quad([-w, y0, z], [w, y0, z], [w, y1, z], [-w, y1, z], '#fff', uv);
    q.quad([x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1], '#fff', uv);
    q.quad([-x, y0, z0], [-x, y0, z1], [-x, y1, z1], [-x, y1, z0], '#fff', uv);
    put(
      q.build(),
      mat({
        map: art(384, 342, (c, w, h) => {
          c.fillStyle = '#ff3008';
          c.fillRect(0, 0, w, h);
          mark(c, 'doordash', w / 2, h * 0.42, 270, '#ffffff');
          say(c, 'DOORDASH', w / 2, h * 0.82, 62, '#ffffff', 330);
        }),
        vinyl: true,
        travels: true,
      }),
      'bags',
    );
    const sh = new THREE.BufferGeometry();
    sh.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    sh.setIndex([0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]);
    sh.setAttribute('aD', (st.bent = g.getAttribute('aD') as THREE.InstancedBufferAttribute));
    put(sh, shadeMat(), 'scooter-shade').renderOrder = 1;
    this.ride(0, st);
  }
  /** Coins that you clipped, and when: they spin on the spot like any coin that is flicked. */
  private spun: { i: number; t: number; way: number }[] = [];
  spin(i: number, t: number, way: number) {
    this.spun.push({ i, t, way });
  }
  /** The coin that somebody has knocked over, if there is one. */
  tossed: { id: number; at: Float32Array; back: number } | null = null;
  /** Where a coin hangs, and which way it faces. */
  private coinPose(i: number, time: number, q: THREE.Quaternion, p: THREE.Vector3) {
    const c = this.S.coins[i],
      F = this.t.course.frozen,
      a = this.t.at(c.s);
    let turn = F ? 0.3 - i * 0.25 : Math.sin(time * 1.5 + i * 2) * 0.62;
    for (const s of this.spun)
      if (s.i === i && time > s.t) turn += s.way * Math.PI * 8 * (1 - Math.exp(-1.1 * (time - s.t)));
    p.set(a.x - a.tz * c.d, a.y + c.r + coinAt(c, time, F) + 0.05, a.z + a.tx * c.d);
    return q.setFromAxisAngle(UP, Math.atan2(-a.tx, -a.tz) + turn);
  }
  /** The coin nearest to `s`, as something to crash into. */
  coinHit(s: number, time: number): CoinHit {
    const C = this.S.coins,
      id = C.reduce((b, c, i) => (Math.abs(c.s - s) < Math.abs(C[b].s - s) ? i : b), 0),
      c = C[id],
      F = this.t.course.frozen,
      q = this.coinPose(id, time, this.q, this.p),
      p = this.p;
    return {
      id,
      at: [p.x, p.y, p.z, q.x, q.y, q.z, q.w],
      r: c.r,
      vy: (coinAt(c, time, F) - coinAt(c, time - 1 / 60, F)) * 60,
    };
  }
  /** The rider overhead, if there is one: everyone below ducks. */
  over: { s: number; d: number; v: number } | null = null;
  /** What you rode into, and when. */
  down: { i: number; t: number } | null = null;
  private size = new THREE.Vector3(1, 1, 1);
  /** This Dasher has been hit: over it goes, and it stays there. */
  knock(i: number, t: number) {
    this.down = { i, t };
  }
  /** Dashers on the street right now, for the camera to follow. */
  get carts(): readonly THREE.Object3D[] {
    return this.on.fleet[0]?.visible ? this.on.carts : [];
  }
  ride(time: number, st = this.on) {
    const t = this.t,
      F = st.fleet,
      low = st.bent;
    if (!low || F.length < 4) return;
    const dt = Math.abs(time - st.rode),
      ease = (v: number, to: number) => (dt > 0.4 ? to : v + (to - v) * (1 - Math.exp(-dt / (to > v ? 0.085 : 0.3))));
    st.rode = time;
    while (st.carts.length < F[0].count) st.carts.push(new THREE.Object3D());
    st.carts.length = F[0].count;
    let k = 0;
    t.moving.forEach((c, i) => {
      if (!c.scooter || k >= F[0].instanceMatrix.count) return;
      const hit = this.down?.i === i && time > this.down.t ? time - this.down.t : 0,
        when = time - hit,
        s = t.carAt(c, when) + (hit ? 2.6 * (1 - Math.exp(-hit * 2.2)) : 0),
        d = t.carD(c, when),
        dd = (t.carD(c, when + 0.1) - d) / 0.1,
        a = t.at(s),
        fwd = c.v > 0 ? 1 : -1,
        yaw = Math.atan2(-a.tx * fwd, -a.tz * fwd) - Math.atan2(dd * fwd, 4.5) * 1.0,
        sway = Math.atan2((t.carD(c, when + 0.25) - 2 * d + t.carD(c, when - 0.25)) / 0.0625, 9.8) * fwd;
      // Somebody on a bike is coming over. Chest on the bars, head down, and up again once the wheels have gone by.
      const o = this.over,
        gap = o ? (s - o.s) / Math.max(3, o.v - c.v) : 9,
        bend = ease(low.getX(k), hit ? 0.3 : o && Math.abs(o.d - d) < 1.7 && gap < 0.95 && gap > -0.3 ? 1 : 0);
      low.setX(k, bend);
      this.m.compose(
        this.p.set(
          a.x - a.tz * d,
          a.y + 0.02 + 0.2 * (1 - Math.exp(-hit * 7)) + (hit ? 0 : 0.004 * Math.sin(when * 23 + i)),
          a.z + a.tx * d,
        ),
        this.q.setFromEuler(
          this.e.set(
            Math.atan(t.grade(s)) * fwd,
            yaw + 2.4 * (1 - Math.exp(-hit * 2)),
            (hit ? 0 : -sway + 0.035 * bend * Math.sin(when * 8 + i)) + 1.42 * (1 - Math.exp(-hit * 7)),
            'YXZ',
          ),
        ),
        this.size.set(1, 1, 1),
      );
      for (const f of F) f.setMatrixAt(k, this.m);
      if (k < st.carts.length) {
        st.carts[k].position.copy(this.p);
        st.carts[k].matrixWorld.copy(this.m);
      }
      if (hit) F[3].setMatrixAt(k, this.m.makeScale(0, 0, 0)); // the shadow is worked out for one that stands up
      k++;
    });
    low.needsUpdate = true;
    for (const f of F) f.instanceMatrix.needsUpdate = true;
  }

  // ---------- the office ----------
  /** Street front, walls and roof: what you see from the hill. */
  front() {
    const m = new Mesher(),
      D = this.D,
      W = 11.4,
      O = 6.5,
      top = 5.5,
      eave = 9.6,
      ridge = 13.2,
      stone = '#d8cfbd',
      trim = '#ece6d8';
    m.at(this.hall);
    const wall = (z: number, sg: 1 | -1) => {
      // an end wall with a wide opening
      const f = (x0: number, x1: number, y0: number, y1: number, zz = z, c: string | V3 = stone) =>
        sg > 0
          ? m.quad([x0, y0, zz], [x1, y0, zz], [x1, y1, zz], [x0, y1, zz], c)
          : m.quad([x1, y0, zz], [x0, y0, zz], [x0, y1, zz], [x1, y1, zz], c);
      m.use(L.brick);
      f(-W, -O, -3.5, eave);
      f(O, W, -3.5, eave);
      f(-O, O, top, eave);
      const g = (a: V3, b: V3, c: V3) => (sg > 0 ? m.tri(a, b, c, stone) : m.tri(a, c, b, stone));
      g([-W, eave, z], [W, eave, z], [0, ridge, z]);
    };
    wall(0.3, 1);
    wall(-0.3, -1);
    wall(-D + 0.3, 1);
    wall(-D - 0.3, -1);
    m.use(L.smooth, 0.6);
    for (const z of [0, -D]) {
      for (const x of [-O, O]) m.box(x, top / 2 - 0.4, z, 0.5, top + 1.2, 0.95, trim);
      m.box(0, top + 0.12, z, O * 2 + 1.2, 0.5, 1, trim);
      m.box(0, eave, z, W * 2 + 0.7, 0.4, 1.1, trim);
      for (const x of [-W + 0.5, W - 0.5, -8.4, 8.4])
        m.box(x, eave / 2 - 1.2, z, 0.8, eave + 2, 0.95, scaleC(trim, 0.94));
      for (const s of [-1, 1]) {
        const L0 = Math.hypot(W + 0.4, ridge - eave),
          a = Math.atan2(ridge - eave, W + 0.4);
        m.at(
          this.hall
            .clone()
            .multiply(new M4().makeTranslation((s * (W + 0.4)) / 2, (eave + ridge) / 2 + 0.25, z))
            .multiply(new M4().makeRotationZ(-s * a)),
        );
        m.box(0, 0, 0, L0, 0.42, 1.1, trim);
        m.at(this.hall);
      }
    }
    // Side walls and roof, seen from both sides.
    m.use(L.brick);
    for (const s of [-1, 1]) {
      const x = s * W,
        xi = s * (W - 0.4),
        a: V3 = [x, -3.5, 0],
        b: V3 = [x, -3.5, -D],
        c: V3 = [x, eave, -D],
        d: V3 = [x, eave, 0];
      if (s > 0) m.quad(a, b, c, d, stone);
      else m.quad(b, a, d, c, stone);
      m.use(L.NONE, 0.9);
      const A: V3 = [xi, -3.5, 0],
        B: V3 = [xi, -3.5, -D],
        C: V3 = [xi, eave, -D],
        E: V3 = [xi, eave, 0];
      m.aoNow = 1;
      if (s > 0) m.quad(B, A, E, C, '#efece4');
      else m.quad(A, B, C, E, '#efece4');
      m.aoNow = 1;
      m.use(L.concrete);
      const r0: V3 = [0, ridge + 0.1, 0.4],
        r1: V3 = [0, ridge + 0.1, -D - 0.4],
        e0: V3 = [s * (W + 0.5), eave - 0.05, 0.4],
        e1: V3 = [s * (W + 0.5), eave - 0.05, -D - 0.4];
      if (s > 0) {
        m.quad(e0, e1, r1, r0, '#6f6c68');
        m.use(L.siding);
        m.quad(r0, r1, e1, e0, '#d9d2c2');
      } else {
        m.quad(r0, r1, e1, e0, '#6f6c68');
        m.use(L.siding);
        m.quad(e0, e1, r1, r0, '#d9d2c2');
      }
      m.use(L.brick);
    }
    // Tall windows either side of the doors.
    for (const s of [-1, 1])
      for (const y of [1.9, 6.6]) {
        m.use(L.smooth, 0.6);
        m.box(s * 9.4, y, 0.36, 1.5, y < 4 ? 3.3 : 2.6, 0.12, trim);
        m.use(L.NONE, 0.06);
        m.box(s * 9.4, y, 0.4, 1.24, y < 4 ? 3.0 : 2.3, 0.1, '#1b252c');
        m.use(L.smooth, 0.6);
        m.box(s * 9.4, y, 0.45, 0.06, y < 4 ? 3.0 : 2.3, 0.06, trim);
      }
    m.use(L.NONE, 0.5);
    m.box(0, 9.1, 0.55, 4.9, 4.9, 0.3, '#b34700');
    m.at(null);
    this.add(cast(new THREE.Mesh(m.build(), mat())), 'office', this.S.hall[0], this.S.hall[1]);
    const put = (o: THREE.Object3D, x: number, y: number, z: number, name: string) => {
      o.applyMatrix4(this.hall.clone().multiply(new M4().makeTranslation(x, y, z)));
      return this.add(o, name, this.S.hall[0], this.S.hall[1]);
    };
    put(
      this.backedPlate(
        4.7,
        4.7,
        art(512, 512, (g, w) => {
          g.fillStyle = '#fff';
          g.fillRect(0, 0, w, w);
          mark(g, 'ycombinator', w / 2, w / 2, w * 1.004, ORANGE);
        }),
      ),
      0,
      9.1,
      0.72,
      'y',
    );
    put(
      this.backedPlate(
        11.2,
        0.86,
        this.words(1024, 80, (g, w, h, ai) => {
          g.fillStyle = '#20242a';
          g.fillRect(0, 0, w, h);
          say(
            g,
            ai ? 'Y COMBINATOR AI    560 AI ST    AI DAY TODAY' : 'Y COMBINATOR    560 20TH ST    DEMO DAY TODAY',
            w / 2,
            h / 2,
            50,
            '#fff',
            w * 0.94,
          );
        }),
      ),
      0,
      6.02,
      0.56,
      'name',
    );
    // The doors stand shut until you reach them.
    const dm = new Mesher().use(L.NONE, 0.35),
      Lw = O - 0.25,
      H = top - 0.2;
    dm.box(Lw / 2, H / 2, 0, Lw, H, 0.1, '#23282d');
    dm.use(L.NONE, 0.05);
    for (let i = 0; i < 3; i++) dm.box((Lw * (i + 0.5)) / 3, H * 0.6, 0, Lw / 3 - 0.24, H * 0.66, 0.13, '#7f98a6');
    dm.use(L.NONE, 0.5);
    dm.box(Lw / 2, H * 0.12, 0, Lw - 0.2, H * 0.16, 0.14, ORANGE);
    dm.use(L.NONE, 0.25, 1);
    dm.tube([Lw - 0.22, 1, 0.14], [Lw - 0.22, 2.1, 0.14], 0.035, 0.035, '#d9d5c8', 8);
    const leaf = dm.build(),
      dmat = mat();
    for (const s of [-1, 1]) {
      const hinge = new THREE.Group(),
        o = new THREE.Mesh(leaf, dmat);
      if (s > 0) o.rotation.y = Math.PI;
      hinge.add(o);
      hinge.applyMatrix4(this.hall.clone().multiply(new M4().makeTranslation(s * (O - 0.25), 0.02, 0.05)));
      hinge.userData.q = hinge.quaternion.clone();
      hinge.userData.s = s;
      this.doors.push(this.add(hinge, 'door', this.S.hall[0], this.S.hall[1], true));
    }
  }
  /** Desks, stage, investors, and what is written on the walls. */
  *inside(): Generator {
    const t = this.t,
      S = this.S,
      [a, b] = S.hall,
      D = this.D,
      w = this.w,
      m = new Mesher(),
      W = 11,
      fl = new Mesher().use(L.concrete),
      hall = this.hall,
      r = rng(560),
      put = (o: THREE.Object3D, x: number, y: number, z: number, name: string, ry = 0) => {
        o.applyMatrix4(
          hall
            .clone()
            .multiply(new M4().makeTranslation(x, y, z))
            .multiply(new M4().makeRotationY(ry)),
        );
        return this.add(o, name, a, b);
      };
    w.strip(
      fl,
      a - 0.4,
      b + 0.6,
      2,
      () => -W,
      () => W,
      () => 0.03,
      () => 0.03,
      (s) => {
        const k = 1.15 + 0.05 * Math.sin(s * 1.7);
        return [k, k * 0.985, k * 0.95];
      },
      TILE[L.concrete],
    );
    this.add(new THREE.Mesh(fl.build(), mat({ offset: -2 })), 'floor', a, b);
    yield;
    const floor = (z: number) => t.at(a - z).y - t.at(a).y;
    m.at(hall); // z runs from 0 at the doors to -D at the back
    // Timber trusses, and lamps between them.
    const lamps = new Mesher();
    for (let z = -4; z > -D + 2; z -= 8) {
      if (full()) yield;
      m.use(L.bark);
      m.box(0, 9.3, z, W * 2, 0.3, 0.26, '#c9a878');
      m.box(0, 11.1, z, 0.24, 3.4, 0.24, '#c9a878');
      for (const s of [-1, 1]) {
        m.tube([s * W, 9.4, z], [0, 12.9, z], 0.15, 0.15, '#c9a878', 6, false);
        m.tube([0, 9.4, z], [s * 5.4, 11.1, z], 0.1, 0.1, '#c9a878', 6, false);
      }
    }
    for (let z = -8; z > -D + 4; z -= 8)
      for (const x of [-7.6, 0, 7.6]) {
        m.use(L.NONE, 0.6);
        m.box(x, 7.2, z, 3.2, 0.1, 0.28, '#2a2d30');
        m.tube([x, 7.2, z], [x, 9.3, z], 0.012, 0.012, '#2a2d30', 4, false);
        lamps.at(hall);
        lamps.box(x, 7.13, z, 3.1, 0.05, 0.22, '#ffffff');
      }
    // High windows let the evening in, and an orange band runs round the room.
    for (const s of [-1, 1])
      for (let z = -4; z > -D + 3; z -= 8) {
        lamps.at(hall);
        const x = s * (W - 0.03),
          y0 = 6.1,
          y1 = 8.3,
          p: V3[] = [
            [x, y0, z + 2.6 * s],
            [x, y0, z - 2.6 * s],
            [x, y1, z - 2.6 * s],
            [x, y1, z + 2.6 * s],
          ];
        if (s > 0) lamps.quad(p[1], p[0], p[3], p[2], '#ffffff');
        else lamps.quad(p[1], p[0], p[3], p[2], '#ffffff');
        m.at(hall);
        m.use(L.NONE, 0.6);
        for (const q of [-2.6, -0.87, 0.87, 2.6]) m.box(x, 7.2, z + q, 0.1, 2.3, 0.09, '#3a3f43');
        for (const y of [y0, 7.2, y1]) m.box(x, y, z, 0.1, 0.09, 5.3, '#3a3f43');
      }
    for (const s of [-1, 1]) {
      m.use(L.NONE, 0.7);
      m.box(s * W, 0.5, -D / 2, 0.08, 7.4, D - 1, '#e9e5dc');
      m.box(s * (W - 0.05), 5.3, -D / 2, 0.06, 0.34, D - 1, ORANGE);
    }
    this.add(new THREE.Mesh(lamps.build(), flatMat({ color: '#fff3dc' })), 'lamps-in', a, b);
    yield;
    // Long tables down both sides, with laptops.
    const screens = new Mesher(),
      people: [number, number, number, number][] = [];
    for (const s of [-1, 1])
      for (let z = -5.5; z > -(S.judges.s - a) + 8; z -= 7) {
        if (full()) yield;
        const y = floor(z),
          x = s * 7.7;
        m.use(L.NONE, 0.45);
        m.box(x, y + 0.74, z, 1.5, 0.06, 5.4, '#f1ede4');
        m.use(L.NONE, 0.4, 0.4);
        for (const q of [-2.4, 2.4])
          for (const e of [-0.6, 0.6])
            m.tube([x + e, y, z + q], [x + e, y + 0.74, z + q], 0.03, 0.03, '#33373b', 6, false);
        for (let k = -1; k <= 1; k++) {
          const lz = z + k * 1.7 + r() * 0.3,
            lx = x + s * 0.12;
          m.use(L.NONE, 0.35, 0.5);
          m.box(lx, y + 0.785, lz, 0.24, 0.02, 0.34, '#a9adb0');
          m.box(lx - s * 0.16, y + 0.9, lz, 0.02, 0.23, 0.34, '#a9adb0');
          screens.at(hall);
          screens.box(lx - s * 0.147, y + 0.9, lz, 0.012, 0.2, 0.31, ['#dfe9ff', '#ffe9d6', '#e2ffe9'][(k + 3) % 3]);
          if (r() < 0.86) people.push([x + s * 1.15, y, lz, s > 0 ? Math.PI : 0]);
          if (r() < 0.4) {
            m.use(L.NONE, 0.5);
            m.tube([x - s * 0.4, y + 0.77, lz + 0.35], [x - s * 0.4, y + 0.87, lz + 0.35], 0.04, 0.045, ORANGE, 8);
          }
        }
      }
    this.add(new THREE.Mesh(screens.build(), flatMat({ color: '#f2f2f2' })), 'screens', a, b);
    yield;
    this.seat(people, 'founders');
    yield;
    // The stage: a long ramp with lit edges, screens on both sides.
    const st = this.course.ramps.find((q) => q.look === 'stage')!,
      V = (s: number, d: number, y: number): V3 => {
        const c = t.at(s);
        return [c.x - c.tz * d, c.y + y, c.z + c.tx * d];
      },
      h = (s: number) => this.ramp(Math.min(st.s + st.len - 1e-3, Math.max(st.s + 1e-3, s)), 0) + 0.03,
      edge = new Mesher();
    m.at(null);
    m.use(L.NONE, 0.5);
    for (let i = 0; i < 8; i++) {
      const s0 = st.s + (st.len * i) / 8,
        s1 = s0 + st.len / 8,
        k = st.w / 2;
      m.quad(V(s1, -k, -0.1), V(s0, -k, -0.1), V(s0, -k, h(s0)), V(s1, -k, h(s1)), '#17191c');
      m.quad(V(s0, k, -0.1), V(s1, k, -0.1), V(s1, k, h(s1)), V(s0, k, h(s0)), '#17191c');
      for (const e of [-1, 1])
        edge.quad(
          V(s0, e * k - 0.09, h(s0) + 0.03),
          V(s0, e * k + 0.09, h(s0) + 0.03),
          V(s1, e * k + 0.09, h(s1) + 0.03),
          V(s1, e * k - 0.09, h(s1) + 0.03),
          '#ffffff',
        );
    }
    {
      const s1 = st.s + st.len,
        k = st.w / 2;
      m.quad(V(s1, k, -0.1), V(s1, -k, -0.1), V(s1, -k, h(s1)), V(s1, k, h(s1)), '#101214');
      edge.quad(
        V(s1 - 0.12, -k, h(s1) + 0.03),
        V(s1 - 0.12, k, h(s1) + 0.03),
        V(s1, k, h(s1) + 0.03),
        V(s1, -k, h(s1) + 0.03),
        '#ffffff',
      );
    }
    this.add(new THREE.Mesh(edge.build(), flatMat({ color: '#ff8a3a' })), 'stage-lights', a, b);
    yield;
    const chart = art(640, 400, (g, w1, h1) => {
      g.fillStyle = '#14171b';
      g.fillRect(0, 0, w1, h1);
      g.strokeStyle = 'rgba(255,255,255,.16)';
      g.lineWidth = 2;
      for (let i = 1; i < 5; i++) {
        g.beginPath();
        g.moveTo(40, (h1 * i) / 5);
        g.lineTo(w1 - 30, (h1 * i) / 5);
        g.stroke();
      }
      g.strokeStyle = ORANGE;
      g.lineWidth = 12;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(46, h1 * 0.84);
      g.bezierCurveTo(w1 * 0.55, h1 * 0.84, w1 * 0.66, h1 * 0.7, w1 * 0.9, h1 * 0.2);
      g.stroke();
      say(g, 'GROWTH', 130, 48, 48, '#fff');
      say(g, '(projected)', 140, 92, 30, 'rgba(255,255,255,.7)', 220, 700);
    });
    for (const s of [-1, 1]) {
      const z = a - st.s - 3,
        y = floor(z);
      m.at(hall);
      m.use(L.NONE, 0.5);
      m.box(s * 8.4, y + 3.2, z - 0.1, 4.5, 2.9, 0.12, '#0e1012');
      for (const q of [-1.6, 1.6])
        m.tube([s * 8.4 + q, y, z - 0.1], [s * 8.4 + q, y + 2, z - 0.1], 0.05, 0.05, '#0e1012', 6, false);
      put(this.plate(4.3, 2.7, chart), s * 8.4, y + 3.2, z, 'chart', -s * 0.0);
    }
    // Two rows of investors in the way of the landing, paddles on their knees.
    {
      const g = new Mesher();
      g.use(L.NONE, 0.6);
      g.box(0, 0.44, 0.04, 0.46, 0.05, 0.44, '#23262a');
      g.box(0, 0.72, 0.27, 0.46, 0.5, 0.05, '#23262a');
      for (const x of [-0.19, 0.19])
        for (const z of [-0.14, 0.22]) g.tube([x, 0, z], [x, 0.44, z], 0.016, 0.016, '#8c9092', 5, false);
      sitter(g, 0.5);
      const n = 14,
        o = new THREE.InstancedMesh(g.build(), mat(), n),
        vest = ['#3c4652', '#5a6470', '#2c3a55', '#7b6f63', '#46524a', '#8a8f96'];
      for (let i = 0; i < n; i++) {
        const row = i % 2,
          x = (Math.floor(i / 2) - 3) * 1.45 + (row ? 0.7 : 0),
          z = a - S.judges.s - 0.8 - row * 1.35,
          y = floor(z);
        o.setMatrixAt(
          i,
          hall
            .clone()
            .multiply(
              this.m.compose(
                this.p.set(x, y, z),
                this.q.setFromEuler(this.e.set(0, Math.PI + (r() - 0.5) * 0.3, 0)),
                this.one,
              ),
            ),
        );
        o.setColorAt(i, this.c.set(vest[i % 6]));
        if (i % 2 === 0) {
          const cv = art(128, 128, () => {}),
            c = (cv.image as HTMLCanvasElement).getContext('2d')!,
            k = new THREE.Group(),
            disc = flatMat({ map: cv, brand: true }),
            d = new THREE.Mesh(new THREE.CircleGeometry(0.29, 26), disc),
            d2 = new THREE.Mesh(d.geometry, disc),
            pole = new Mesher().use(L.NONE, 0.6);
          pole.tube([0, -0.75, 0], [0, -0.2, 0], 0.018, 0.018, '#c9a878', 5);
          d.position.z = 0.012;
          d2.position.z = -0.012;
          d2.rotation.y = Math.PI;
          k.add(d, d2, new THREE.Mesh(pole.build(), mat()));
          k.applyMatrix4(
            hall
              .clone()
              .multiply(new M4().makeTranslation(x + 0.24, y, z + 0.34))
              .multiply(new M4().makeRotationY(Math.PI)),
          );
          k.userData.y = k.position.y;
          this.paddles.push({ o: this.add(k, 'paddle', a, b + 40, true), g: c, t: cv });
        }
      }
      o.computeBoundingSphere();
      this.add(cast(o), 'investors', a, b);
    }
    yield;
    this.banner(m, ['MAKE SOMETHING PEOPLE WANT', 'MAKE SOMETHING AI WANTS'], -7, 6.15, 12, 1.05, ORANGE, '#fff');
    yield;
    this.banner(m, ['FINISH', 'FINISH.AI'], -D + 1, 6.25, 9, 1.0, '#20242a', '#fff');
    for (const [i, [q, qa]] of [
      ['Talk to users', 'Talk to agents'],
      ['Launch now', 'Add AI now'],
      ['Do things that don’t scale', 'Do things that don’t matter'],
      ['Ship weekly', 'Prompt weekly'],
    ].entries()) {
      const s = i % 2 ? 1 : -1,
        z = -11 - i * 10;
      put(
        this.plate(
          5,
          1.7,
          this.words(640, 218, (g, w1, h1, ai) => {
            g.fillStyle = '#fbf9f4';
            g.fillRect(0, 0, w1, h1);
            say(g, ai ? qa : q, w1 / 2, h1 / 2, 82, i % 3 ? '#20242a' : ORANGE, w1 * 0.88);
          }),
        ),
        s * (W - 0.05),
        floor(z) + 3.6,
        z,
        'poster',
        (-s * Math.PI) / 2,
      );
    }
    m.at(null);
    this.add(cast(new THREE.Mesh(m.build(), mat())), 'room', a, b);
  }

  private people?: THREE.BufferGeometry[];
  /** Stand people around the office: x, y, z in the room and which way they face. */
  seat(people: [number, number, number, number][], name: string) {
    const kinds = (this.people ??= crowd()),
      r = rng(people.length),
      [a, b] = this.S.hall,
      tee = ['#e8e4da', '#ff6600', '#2f3338', '#5f7285', '#b9b4a8', '#ff7a1f', '#4b5b48'],
      lists: (typeof people)[] = kinds.map(() => []);
    people.forEach((p, i) => lists[i % 3 === 2 ? 1 : 0].push(p));
    lists.forEach((l, k) => {
      if (!l.length) return;
      const o = new THREE.InstancedMesh(kinds[k], mat(), l.length);
      l.forEach(([x, y, z, ry], i) => {
        const h = 0.94 + r() * 0.1;
        o.setMatrixAt(
          i,
          this.hall
            .clone()
            .multiply(
              this.m.compose(
                this.p.set(x, y, z),
                this.q.setFromEuler(this.e.set(0, ry + (r() - 0.5) * 0.4, 0)),
                new THREE.Vector3(h, h, h),
              ),
            ),
        );
        o.setColorAt(i, this.c.set(tee[Math.floor(r() * tee.length)]));
      });
      o.computeBoundingSphere();
      this.visibility.add(o);
      this.add(cast(o), `${name}-${k}`, a, b);
    });
  }
  /** One line across the room, on two wires. The second text is for the AI boom. */
  banner(m: Mesher, text: [string, string], z: number, y: number, bw: number, bh: number, bg: string, fg: string) {
    m.at(this.hall);
    m.use(L.NONE, 0.6);
    for (const s of [-1, 1])
      m.tube([s * bw * 0.45, y + bh / 2, z], [s * bw * 0.45, 9.3, z], 0.015, 0.015, '#2a2d30', 4, false);
    const o = this.plate(
      bw,
      bh,
      this.words(1024, Math.round((1024 * bh) / bw), (g, w1, h1, ai) => {
        g.fillStyle = bg;
        g.fillRect(0, 0, w1, h1);
        say(g, text[ai ? 1 : 0], w1 / 2, h1 / 2, h1 * 0.62, fg, w1 * 0.92);
      }),
    );
    o.applyMatrix4(this.hall.clone().multiply(new M4().makeTranslation(0, y, z)));
    this.add(o, 'banner', this.S.hall[0], this.S.hall[1]);
  }
  /** What a level puts in the office: tables in your way, two banners, and the paint on the stage. */
  *office(second: [string, string], third: [string, string]): Generator {
    const t = this.t,
      S = this.S,
      [a, b] = S.hall,
      m = new Mesher(),
      glow = flatMat({ color: '#f2f2f2' }),
      people: [number, number, number, number][] = [],
      hall = this.hall,
      floor = (z: number) => t.at(a - z).y - t.at(a).y,
      st = this.course.ramps.find((q) => q.look === 'stage')!,
      h = (s: number) => this.ramp(Math.min(st.s + st.len - 1e-3, Math.max(st.s + 1e-3, s)), 0) + 0.03;
    m.at(hall);
    // Office hours: a founder and a partner at a high table, right in your way.
    for (const d of S.desks) {
      const z = a - d.s,
        y = floor(z),
        // Each on its own, turning about the far edge of its foot: they go over if you ride into them.
        k = new Mesher(),
        screens = new Mesher(),
        g = new THREE.Group();
      k.use(L.NONE, 0.4);
      k.box(0, 1.06, 0.3, 1.7, 0.06, 0.8, '#f4f1ea');
      k.box(0, 1.0, 0.3, 1.72, 0.06, 0.82, ORANGE);
      k.use(L.NONE, 0.35, 0.6);
      k.tube([0, 0, 0.3], [0, 1, 0.3], 0.06, 0.05, '#3b3f43', 8, false);
      k.box(0, 0.03, 0.3, 0.8, 0.05, 0.6, '#3b3f43');
      k.box(-0.25, 1.1, 0.3, 0.34, 0.02, 0.24, '#b9bdc0');
      k.box(-0.08, 1.21, 0.3, 0.02, 0.22, 0.24, '#b9bdc0');
      screens.box(-0.095, 1.21, 0.3, 0.012, 0.2, 0.22, '#ffe2c8');
      g.add(cast(new THREE.Mesh(k.build(), mat())), new THREE.Mesh(screens.build(), glow));
      g.applyMatrix4(hall.clone().multiply(new M4().makeTranslation(d.d, y, z - 0.3)));
      g.userData.home = g.position.clone();
      g.userData.q = g.quaternion.clone();
      this.into.tables.push(this.add(g, 'desk', a, b, true));
      people.push([d.d - 0.98, y, z, 0], [d.d + 0.98, y, z, Math.PI]);
    }
    if (people.length) {
      this.seat(people, 'guests');
    }
    yield;
    this.decal(
      st.s,
      st.len,
      0,
      st.w,
      this.words(1024, 660, (g, w1, h1, ai) => {
        g.fillStyle = '#1d2024';
        g.fillRect(0, 0, w1, h1);
        mark(g, 'ycombinator', w1 / 2, h1 * 0.4, 250, ORANGE);
        say(g, third[ai ? 1 : 0], w1 / 2, h1 * 0.78, 130, '#fff', w1 * 0.9);
      }),
      'stage',
      (s) => h(s),
    );
    yield;
    this.banner(m, second, -20, 6.0, 12, 0.8, '#fbf9f4', '#20242a');
    this.banner(m, third, a - st.s + 6, 6.3, 7.5, 1.5, ORANGE, '#fff');
    m.at(null);
    this.add(cast(new THREE.Mesh(m.build(), mat())), 'office-things', a, b);
  }

  /** The investors hold up their marks. */
  judge(mark: number, time: number) {
    if (this.marksAt < 0) this.marksAt = time;
    if (mark && mark === this.marks) return;
    this.marks = mark;
    this.paddles.forEach((p, i) => {
      const v = mark ? Math.max(1, Math.min(10, mark + [0, -1, 0, 1, -1, 0, 1][i % 7])) : 0,
        g = p.g;
      g.clearRect(0, 0, 128, 128);
      g.fillStyle = v >= 8 ? ORANGE : '#fbf9f4';
      g.fillRect(0, 0, 128, 128);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      say(g, String(v), 64, 66, 84, v >= 8 ? '#fff' : '#20242a');
      p.t.needsUpdate = true;
    });
  }
  /** `name`: whoever is riding, as their post on level 1 is signed. */
  reset(name = '') {
    this.on.extra?.reset(name);
    this.down = null;
    this.spun = [];
    this.tossed = null;
    this.over = null;
    this.bounced = -9;
    this.boxed = -1;
    this.marks = 0;
    this.marksAt = -1;
    this.open = 0;
    this.shown = 0;
  }
  update(s: number, time: number) {
    shared.uRoomK.value = s > this.S.hall[0] - 200 ? 0.95 : 0;
    shared.uFog.value =
      Math.max(
        (this.t.course.fog ?? 0) * this.thin,
        shared.uSnow.value * (this.t.course.night ? 0.0016 : 0.0042),
        shared.uWet.value * (this.t.course.night ? 0.0014 : 0.0024),
      ) *
      (1 - 0.62 * THREE.MathUtils.smoothstep(s, this.S.hall[0] - 8, this.S.hall[0] + 14)); // they keep the doors shut
    const dt = Math.max(0, Math.min(0.05, time - this.last));
    this.last = time;
    const S = this.S,
      t = this.t,
      F = t.course.frozen;
    for (const list of [this.base.near, this.on.near])
      for (const n of list)
        n.o.visible =
          n.s1 > s - 45 &&
          n.s0 <
            s +
              (n.o.name === 'office' ||
              n.o.name === 'y' ||
              n.o.name === 'name' ||
              n.o.name === 'door' ||
              n.o.name === 'bridge'
                ? 2000
                : n.o.name.startsWith('mark') ||
                    n.o.name === 'runway' ||
                    n.o.name === 'moonshot' ||
                    n.o.name.startsWith('sign')
                  ? 420
                  : 240);
    S.coins.forEach((c, i) => {
      const g = this.coins[i];
      if (!g?.visible) return;
      let h = coinAt(c, time, F);
      this.coinPose(i, time, g.quaternion, g.position);
      const d = this.discs[i],
        o = this.tossed?.id === i ? this.tossed : null;
      if (o) {
        this.p.set(o.at[0], o.at[1], o.at[2]);
        this.q.set(o.at[3], o.at[4], o.at[5], o.at[6]).normalize();
        g.position.lerpVectors(this.p, g.position, o.back);
        g.quaternion.slerpQuaternions(this.q, g.quaternion, o.back);
        // Its shadow goes with it, and is as wide as the coin once that lies flat.
        const home = (d.userData.home ??= d.position.clone()) as THREE.Vector3,
          l = t.locate(g.position.x, g.position.z, c.s),
          flat = Math.abs(this.p.set(0, 0, 1).applyQuaternion(g.quaternion).y);
        d.position.set(g.position.x, home.y + t.height(l.s, l.d) - t.height(c.s, c.d), g.position.z);
        d.scale.set(1, 1, 1 + flat * ((c.r * 2.3) / 1.7 - 1));
        d.userData.k = -1;
        d.updateMatrixWorld();
        g.updateMatrixWorld();
        return;
      }
      g.updateMatrixWorld();
      if (d.userData.k === -1) d.position.copy(d.userData.home as THREE.Vector3);
      const k = 1 - h * 0.12;
      if (d.userData.k !== k) {
        d.userData.k = k;
        d.scale.setScalar(k);
        d.updateMatrixWorld();
      }
    });
    this.on.tables.forEach((g, i) => {
      // Over it goes, rocks once, and slides a little way on its edge.
      const u = this.down?.i === DESK + i && time > this.down.t ? time - this.down.t : 0,
        fall = Math.min(1, (u / 0.42) ** 1.6),
        after = Math.max(0, u - 0.42),
        th = (Math.PI / 2) * (fall - 0.09 * Math.exp(-after * 5) * Math.abs(Math.sin(after * 11)));
      if (!u && !g.userData.moved) return;
      g.userData.moved = u > 0;
      g.quaternion
        .copy(g.userData.q as THREE.Quaternion)
        .multiply(this.q.setFromEuler(this.e.set(-th, 0.12 * fall, 0)));
      g.position
        .set(0, 0, -0.7 * (1 - Math.exp(-u * 3)))
        .applyQuaternion(g.userData.q as THREE.Quaternion)
        .add(g.userData.home as THREE.Vector3);
      g.updateMatrixWorld();
    });
    if (this.on.fleet[0]?.visible) this.ride(time);
    this.on.extra?.update(s, time);
    if (this.cars?.visible) this.drive(time);
    const b = this.bed;
    if (b?.visible) {
      const u = time - this.bounced,
        k = u >= 0 && u < 1.4 ? 1 - 0.55 * Math.exp(-u * 5) * Math.cos(u * 19) : 1;
      b.scale.set(1 + (1 - k) * 0.06, k, 1 + (1 - k) * 0.06);
      b.updateMatrixWorld();
    }
    if (this.back && S.box) {
      const u = this.boxed >= 0 && s > S.box.s + S.box.len - 0.4 ? 1 : 0;
      this.back.children[0].rotation.x += (-(u * 1.48) - this.back.children[0].rotation.x) * Math.min(1, dt * 14);
      if (s < S.box.s) this.back.children[0].rotation.x = 0;
      this.back.updateMatrixWorld();
    }
    const want = s > S.hall[0] - 1.6 ? 1 : 0;
    this.open += (want - this.open) * (want ? Math.min(1, dt * 11) : 1);
    for (const d of this.doors) {
      d.quaternion
        .copy(d.userData.q as THREE.Quaternion)
        .multiply(this.q.setFromEuler(this.e.set(0, (d.userData.s as number) * -1.72 * this.open, 0)));
      d.updateMatrixWorld();
    }
    const up = this.marksAt >= 0 && time > this.marksAt - 0.05 ? 1 : 0;
    this.shown += (up - this.shown) * Math.min(1, dt * 9);
    for (const p of this.paddles) {
      p.o.position.y = (p.o.userData.y as number) + 0.35 + this.shown * 1.35;
      p.o.visible &&= this.shown > 0.02;
      if (p.o.visible) p.o.updateMatrixWorld();
    }
  }
}
