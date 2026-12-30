// The end of a match: a studio on the street, a wall of screens, and the winner ringing the opening bell while the others clap.
import * as THREE from 'three';
import type { Track } from '../../shared/track.ts';
import { course } from '../../shared/course.ts';
import { Rider } from '../rider.ts';
import { money } from '../place.ts';
import { L, Mesher, plain } from './geo.ts';
import { UNFILM, flatMat, mat, shared } from './material.ts';
import { cast } from './light.ts';
import { FONT, art, say, type G } from './signs.ts';

export interface Guest {
  id: number;
  name: string;
  color: string;
  worth: number;
  won: boolean;
}
/** When the bell rings, in seconds from the start, and the three beeps before it. */
export const RING = 2.9,
  BEEPS = [0.8, 1.5, 2.2];
const GOLD = '#c98d2b',
  UP = '#2ee58a',
  /** How far the floor is over the desk's end of the road, half as wide as it is, and how high the winner stands. */ HALF = 4.7,
  RISER = 0.24,
  WALL = { w: 8.4, h: 3.5, y: 1.25, z: -1.9 },
  BITS = 300,
  V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  smooth = THREE.MathUtils.smoothstep;

/** Names of any length on one line. */
function line(g: G, s: string, x: number, y: number, px: number, col: string, max: number) {
  g.font = `900 ${px}px ${FONT}`;
  const w = g.measureText(s).width;
  say(g, s, x, y, w > max ? (px * max) / w : px, col);
}

interface Seat {
  rider: Rider;
  won: boolean;
  x: number;
  y: number;
  z: number;
  beat: number;
}

export class Podium {
  readonly root = new THREE.Group();
  /** Where along the street it stands. */
  readonly s: number;
  private seats: Seat[] = [];
  private screen: THREE.Mesh;
  private wall: { c: HTMLCanvasElement; g: G; t: THREE.CanvasTexture };
  private tape: { m: THREE.ShaderMaterial; go: { value: number }; o: THREE.Mesh };
  private bell = new THREE.Group();
  private cord: THREE.Mesh;
  private flakes: THREE.ShaderMaterial;
  private guests: Guest[] = [];
  private shown = -1;
  /** An upright phone sees only the middle of the screens. */
  private narrow = false;
  private at = V();
  private to = V();

  constructor(track: Track) {
    // On the soft landing behind the big bell, so that the fireworks go up right behind the screens.
    const bell = course(track.hill.meta, { level: 5, news: '', seed: 1 }).startups!.bell!.s,
      s = (this.s = bell + 21),
      a = track.at(s),
      root = this.root,
      m = new Mesher();
    root.matrix
      .makeBasis(V(-a.tz, 0, a.tx), V(0, 1, 0), V(-a.tx, 0, -a.tz))
      .setPosition(a.x, track.at(s - 2.6).y + 0.32, a.z); // level, a step above the road on its uphill side
    root.matrix.decompose(root.position, root.quaternion, root.scale);
    root.name = 'podium';
    root.userData.moving = true; // for the shadows
    root.visible = false;

    // ---------- the floor, the frame round the screens, and the desk ----------
    m.use(L.NONE, 0.62, 0);
    m.box(0, -1.2, 0, HALF * 2, 2.4, 5, '#141a26');
    m.use(L.NONE, 0.6, 0);
    m.box(0, RISER / 2, -0.45, 3.1, RISER, 1.7, '#222b3d');
    m.use(L.NONE, 0.5, 0.4);
    const { w, h, y, z } = WALL;
    m.box(0, y + h / 2, z - 0.12, w + 0.3, h + 0.3, 0.2, '#0b0e14');
    for (const x of [-w / 2 + 0.5, w / 2 - 0.5]) m.box(x, y / 2, z - 0.14, 0.22, y, 0.2, '#1a1f29');
    const N = 14,
      arc = (i: number, r: number): [number, number] => {
        const q = (i / N - 0.5) * 1.5;
        return [Math.sin(q) * r, Math.cos(q) * r - 1.05];
      },
      glow = new Mesher(),
      face = new Mesher();
    m.use(L.NONE, 0.3, 0.05);
    for (let i = 0; i < N; i++) {
      const [x0, z0] = arc(i, 1.75),
        [x1, z1] = arc(i + 1, 1.75),
        [X0, Z0] = arc(i, 1.93),
        [X1, Z1] = arc(i + 1, 1.93),
        [n0, q0] = arc(i, 1.28),
        [n1, q1] = arc(i + 1, 1.28);
      face.quad([x0, 0.12, z0], [x1, 0.12, z1], [x1, 1.06, z1], [x0, 1.06, z0], '#fff', [
        i / N,
        0,
        (i + 1) / N,
        0,
        (i + 1) / N,
        1,
        i / N,
        1,
      ]);
      m.quad([n0, 1.17, q0], [X0, 1.17, Z0], [X1, 1.17, Z1], [n1, 1.17, q1], '#dfe5ee'); // the top
      m.quad([X0, 1.09, Z0], [X1, 1.09, Z1], [X1, 1.17, Z1], [X0, 1.17, Z0], '#dfe5ee');
      m.quad([n1, 0, q1], [n0, 0, q0], [n0, 1.17, q0], [n1, 1.17, q1], '#2a3346'); // the side you stand at
      for (const [lo, hi] of [
        [1.065, 1.09],
        [0.05, 0.11],
      ])
        glow.quad([X0, lo, Z0], [X1, lo, Z1], [X1, hi, Z1], [X0, hi, Z0], '#ffffff');
    }
    for (const i of [0, N]) {
      const [x0, z0] = arc(i, 1.28),
        [x1, z1] = arc(i, 1.9);
      m.box((x0 + x1) / 2, 0.58, (z0 + z1) / 2, 0.12, 1.16, Math.hypot(x1 - x0, z1 - z0), '#2a3346');
    }
    glow.quad([-HALF, -0.05, 2.51], [HALF, -0.05, 2.51], [HALF, 0, 2.51], [-HALF, 0, 2.51], '#ffffff');
    const blue = flatMat({});
    blue.uniforms.uC.value.setRGB(0.35, 1.25, 2.6);
    root.add(new THREE.Mesh(glow.build(), blue));
    root.add(
      new THREE.Mesh(
        face.build(),
        flatMat({
          brand: true,
          map: art(1536, 512, (g, W, H) => {
            const b = g.createLinearGradient(0, 0, W, 0);
            b.addColorStop(0, '#0a2c63');
            b.addColorStop(0.5, '#1470c8');
            b.addColorStop(1, '#0a2c63');
            g.fillStyle = b;
            g.fillRect(0, 0, W, H);
            say(g, 'NASDOWN', W / 2, H * 0.44, 190, '#fff', W * 0.62);
            say(g, 'OPENING BELL', W / 2, H * 0.74, 66, '#9fd6ff', W * 0.5, 700);
          }),
        }),
      ),
    );

    // ---------- the screens ----------
    const c = document.createElement('canvas');
    c.width = 1680;
    c.height = 700;
    const g = c.getContext('2d')!;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.NoColorSpace;
    t.minFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    this.wall = { c, g, t };
    this.screen = new THREE.Mesh(plain(new THREE.PlaneGeometry(w, h), 0.4), flatMat({ map: t, brand: true }));
    this.screen.position.set(0, y + h / 2, z);
    root.add(this.screen);
    {
      // Everybody's price, running along the edge of the floor.
      const go = { value: 0 },
        k = flatMat(
          { map: t, brand: true },
          { vertexInputs: ' uniform float uGo;', assignUV: 'vUv = uv + vec2(uGo, 0.0);' },
        );
      k.uniforms.uGo = go;
      const o = new THREE.Mesh(plain(new THREE.PlaneGeometry(HALF * 2, 0.34), 0.4), k);
      o.position.set(0, -0.24, 2.512);
      root.add(o);
      this.tape = { m: k, go, o };
    }

    // ---------- the bell ----------
    const B = this.bell,
      q = new Mesher().use(L.NONE, 0.3, 0.95),
      gold = new THREE.Color(GOLD),
      shape = [
        [0.005, 0],
        [0.09, -0.01],
        [0.135, -0.06],
        [0.155, -0.16],
        [0.17, -0.28],
        [0.21, -0.38],
        [0.27, -0.45],
        [0.25, -0.45],
        [0.185, -0.37],
        [0.145, -0.27],
        [0.125, -0.15],
        [0.005, -0.04],
      ].map(([x, y]) => new THREE.Vector2(x, y));
    q.geometry(new THREE.LatheGeometry(shape, 36), () => [gold.r, gold.g, gold.b]);
    q.tube([0, 0.08, 0], [0, -0.02, 0], 0.035, 0.035, GOLD, 10);
    q.use(L.NONE, 0.5, 0.5);
    q.tube([0, -0.05, 0], [0, -0.42, 0], 0.012, 0.016, '#5b4a35', 6);
    q.geometry(new THREE.SphereGeometry(0.05, 12, 10).translate(0, -0.44, 0), () => [0.12, 0.08, 0.05]);
    B.add(cast(new THREE.Mesh(q.build(), mat({ double: true })), 'solid', true));
    B.position.set(0.86, 1.86, 0.52);
    root.add(B);
    // Its bracket: a post on the desk and an arm over the bell.
    m.use(L.NONE, 0.3, 0.7);
    m.tube([1.24, 1.15, 0.36], [1.24, 2.0, 0.36], 0.03, 0.026, '#a8761f', 10);
    m.tube([1.24, 2.0, 0.36], [0.86, 1.95, 0.52], 0.026, 0.024, '#a8761f', 10);
    m.tube([1.24, 1.16, 0.36], [1.24, 1.2, 0.36], 0.1, 0.07, '#a8761f', 14);
    root.add(cast(new THREE.Mesh(m.build(), mat()), 'solid', true));
    const cord = new Mesher().use(L.NONE, 0.8);
    cord.tube([0, 0, 0], [0, 1, 0], 0.011, 0.011, '#c8281e', 6);
    root.add((this.cord = new THREE.Mesh(cord.build(), mat())));

    // ---------- confetti ----------
    const quad = new THREE.InstancedBufferGeometry(),
      base = new THREE.PlaneGeometry(0.05, 0.075),
      R = Math.random,
      seed: number[] = [],
      from: number[] = [],
      col: number[] = [],
      pal = ['#ff6600', '#ffd23b', '#2ee58a', '#4aa8ff', '#ff5a5f', '#f4efe4'].map((k) => new THREE.Color(k));
    quad.index = base.index;
    quad.setAttribute('position', base.getAttribute('position'));
    for (let i = 0; i < BITS; i++) {
      const gun = i < BITS * 0.55, // shot from both ends of the floor; the rest keeps coming down
        side = i % 2 ? 1 : -1;
      from.push(gun ? side * (HALF - 0.3) : (R() - 0.5) * 10, gun ? 0 : 5.6 + R() * 1.5, (R() - 0.35) * 3.6);
      seed.push(gun ? -side * (1.5 + R() * 6.5) : 0, gun ? 7 + R() * 7 : 0, R() * 6.28, gun ? R() * 0.2 : 1 + R() * 7);
      const k = pal[i % pal.length];
      col.push(k.r, k.g, k.b);
    }
    quad.setAttribute('aFrom', new THREE.InstancedBufferAttribute(new Float32Array(from), 3));
    quad.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(seed), 4));
    quad.setAttribute('aCol', new THREE.InstancedBufferAttribute(new Float32Array(col), 3));
    quad.instanceCount = BITS;
    this.flakes = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uFilm: shared.uFilm, uT: { value: -1 } },
      // Thrown up, slowed by the air, then fluttering down; every piece starts again from the top once it has landed.
      vertexShader: `attribute vec3 aFrom, aCol; attribute vec4 aSeed; uniform float uT; varying vec3 vC;
void main(){ float t = uT - aSeed.w, g = step(0.001, aSeed.y), fall = 0.95 + 0.35 * sin(aSeed.z * 3.0);
  float k = (1.0 - exp(-2.1 * max(t, 0.0))) / 2.1; vec3 p = aFrom + vec3(aSeed.x * k, aSeed.y * k - fall * max(t, 0.0) * (g > 0.5 ? 1.0 - exp(-t) : 1.0), 0.0);
  if (p.y < 0.0) { p.y = mod(p.y, 6.4); p.x = mod(p.x * 1.7 + aSeed.z * 5.0 + 5.0, 10.0) - 5.0; }
  p.x += 0.16 * sin(t * 2.3 + aSeed.z); p.z += 0.12 * cos(t * 1.9 + aSeed.z * 2.0);
  float a = t * (3.0 + 2.0 * sin(aSeed.z * 7.0)) + aSeed.z, b = t * 2.2 + aSeed.z * 4.0; vec3 q = position;
  q.yz = mat2(cos(a), sin(a), -sin(a), cos(a)) * q.yz; q.xz = mat2(cos(b), sin(b), -sin(b), cos(b)) * q.xz;
  vC = aCol * (0.35 + 0.65 * abs(cos(a)));
  gl_Position = t < 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * modelViewMatrix * vec4(p + q, 1.0); }`,
      fragmentShader: `${UNFILM}varying vec3 vC; uniform float uFilm; void main(){ vec3 k = vC; if (uFilm > 0.5) { k *= 0.9; k = sqrt(k / (1.0 + k)); } gl_FragColor = vec4(k, 1.0); }`,
    });
    const o = new THREE.Mesh(quad, this.flakes);
    o.frustumCulled = false;
    root.add(o);
    // Solid, all of it: what is painted on the road behind must not shine through.
    root.traverse((q) => {
      const k = (q as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (!k) return;
      k.transparent = false;
      k.depthWrite = true;
    });
  }

  /** What stands on the big screens: the count, then the name. */
  private paint(step: number, tall: boolean) {
    if (step === this.shown && tall === this.narrow) return;
    this.shown = step;
    this.narrow = tall;
    const { c, g, t } = this.wall,
      W = c.width,
      H = c.height,
      done = step === BEEPS.length + 1,
      b = g.createLinearGradient(0, 0, 0, H);
    b.addColorStop(0, done ? '#04231a' : '#061226');
    b.addColorStop(1, done ? '#0a5a3c' : '#0d356e');
    g.fillStyle = b;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,.07)';
    g.lineWidth = 2;
    for (let x = 0; x <= W; x += 84) g.strokeRect(x, -4, 84, H + 8);
    for (let y = 0; y <= H; y += 84) g.strokeRect(-4, y, W + 8, 84);
    if (!done) {
      line(
        g,
        step ? String(BEEPS.length + 1 - step) : 'OPENING BELL',
        W / 2,
        H * 0.3,
        step ? 380 : 190,
        '#fff',
        W * (tall ? 0.5 : 0.9),
      );
    } else {
      // Up and to the right.
      const pts = Array.from({ length: 33 }, (_, i) => {
        const u = i / 32;
        return [u * W, H * (0.95 - 0.5 * u ** 1.8 - 0.035 * Math.sin(i * 2.1) - 0.03 * Math.sin(i * 0.9))];
      });
      g.beginPath();
      g.moveTo(0, H);
      for (const [x, y] of pts) g.lineTo(x, y);
      g.lineTo(W, H);
      g.closePath();
      g.fillStyle = 'rgba(46,229,138,.22)';
      g.fill();
      g.beginPath();
      for (const [x, y] of pts) g.lineTo(x, y);
      g.strokeStyle = UP;
      g.lineWidth = 10;
      g.lineJoin = 'round';
      g.stroke();
      const won = this.guests.filter((q) => q.won),
        names = won.map((q) => q.name).join(' & ');
      const is = `${won.length > 1 ? 'ARE' : 'IS'} NOW PUBLIC`,
        up = `▲ ${money(won[0]?.worth ?? 0)}`;
      if (tall) {
        line(g, names, W / 2, H * 0.15, 170, '#fff', W * 0.5);
        line(g, is, W / 2, H * 0.31, 70, UP, W * 0.5);
        line(g, up, W / 2, H * 0.45, 120, UP, W * 0.5);
      } else {
        line(g, names, W / 2, H * 0.19, 210, '#fff', W * 0.92);
        line(g, `${is}  ${up}`, W / 2, H * 0.415, 104, UP, W * 0.86);
      }
    }
    t.needsUpdate = true;
  }
  private strip() {
    const old = this.tape.m.uniforms.uMap.value as THREE.Texture;
    if (old !== this.wall.t) old.dispose();
    const W = 2048,
      t = art(W, 64, (g, w, h) => {
        g.fillStyle = '#080a0d';
        g.fillRect(0, 0, w, h);
        const n = Math.max(1, Math.floor(4 / this.guests.length)) * this.guests.length;
        for (let i = 0; i < n; i++) {
          const q = this.guests[i % this.guests.length],
            x = ((i + 0.5) * w) / n;
          line(
            g,
            `${q.name.toUpperCase()} ${q.won ? '▲' : '▼'} ${money(q.worth)}`,
            x,
            h / 2,
            46,
            q.won ? UP : '#ff6a58',
            (w / n) * 0.9,
          );
        }
      });
    t.wrapS = THREE.RepeatWrapping;
    t.needsUpdate = true;
    this.tape.m.uniforms.uMap.value = t;
    const uv = this.tape.o.geometry.getAttribute('uv'),
      wide = (HALF * 2) / ((0.34 * W) / 64);
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) > 0 ? wide : 0);
    uv.needsUpdate = true;
  }

  get open() {
    return this.root.visible;
  }
  /** Everybody in their place: whoever won behind the desk, the others beside it in the order they came. */
  show(guests: Guest[]) {
    this.close();
    this.guests = guests;
    this.shown = -1;
    this.strip();
    const won = guests.filter((q) => q.won);
    let side = 0;
    guests.forEach((q) => {
      const i = won.indexOf(q),
        n = side,
        rider = new Rider(q.color, { friend: true, fine: true, name: q.won ? '' : q.name }).addTo(this.root);
      if (!q.won) side++;
      const step = guests.length - won.length > 4 ? 0.74 : 0.95;
      this.seats.push({
        rider,
        won: q.won,
        x: q.won ? (i - won.length + 1) * 0.72 : (n % 2 ? 1 : -1) * (2.05 + Math.floor(n / 2) * step),
        y: q.won ? RISER : 0,
        z: q.won ? -0.28 : 0.35 + Math.floor(n / 2) * 0.22,
        beat: n * 1.7,
      });
    });
    this.root.visible = true;
  }
  close() {
    for (const q of this.seats) q.rider.remove();
    this.seats = [];
    this.root.visible = false;
  }
  /** The middle of it all, for shadows and light. */
  get spot() {
    this.root.updateMatrixWorld();
    return this.at.set(0, 0.6, 0).applyMatrix4(this.root.matrixWorld);
  }
  private light() {
    this.root.updateMatrixWorld();
    return {
      from: V(-1.2, 4.6, 6.4).applyMatrix4(this.root.matrixWorld),
      to: V(0, 1.2, -0.2).applyMatrix4(this.root.matrixWorld),
    };
  }
  private lit?: { from: THREE.Vector3; to: THREE.Vector3 };
  /** One big lamp on the winner. It takes the place of the one on your handlebars. */
  lamp(t: number) {
    const l = (this.lit ??= this.light()),
      on = t < RING ? 0.12 + 0.05 * Math.sin(t * 9) : 1;
    shared.uHead.value.set(l.from.x, l.from.y, l.from.z, 150 * on);
    shared.uHeadDir.value.subVectors(l.to, l.from).normalize();
  }
  /** `t`: seconds since it began. */
  update(t: number, calm: boolean, tall: boolean) {
    const rung = t - RING;
    this.paint(rung >= 0 ? BEEPS.length + 1 : BEEPS.filter((b) => t >= b).length, tall);
    this.tape.go.value = (t * 0.03) % 1;
    this.flakes.uniforms.uT.value = rung;
    // Four pulls on the cord, a rest, and again: nobody rings a bell only once.
    const loop = rung < 0 ? 0 : rung % 7,
      on = rung < 0 ? 0 : smooth(loop, 0, 0.05) * (1 - smooth(loop, 2.7, 3.3)),
      pull = rung < 0 ? 0 : on * (0.5 + 0.5 * Math.cos(loop * 9)),
      swing =
        rung < 0 ? 0 : 0.62 * Math.sin(loop * 9) * Math.exp(-Math.max(0, loop - 2.6) * 1.4) * smooth(loop, 0, 0.1);
    this.bell.rotation.set(0, 0, swing * (loop > 6.4 ? 1 - smooth(loop, 6.4, 7) : 1));
    const held = V(0.6, 1.62 - 0.24 * pull, 0.32),
      top = this.to.set(0.86, 1.88, 0.52);
    // The cord goes from the crown of the bell to the winner's hand.
    this.cord.position.copy(held);
    this.cord.scale.set(1, held.distanceTo(top), 1);
    this.cord.quaternion.setFromUnitVectors(V(0, 1, 0), top.sub(held).normalize());
    this.seats.forEach((q, i) => {
      const joy = rung < 0 ? 0 : smooth(rung, 0.05, 0.4),
        rings = q.won && !this.seats.slice(i + 1).some((x) => x.won),
        hop = q.won && !calm && joy ? 0.05 * Math.abs(Math.sin(rung * 5.2)) * (rung < 6 ? 1 : 0.35) : 0,
        sway = Math.sin(t * 1.3 + q.beat) * 0.015,
        // From the floor's frame to the body's own: it faces the camera, so its right is the picture's left.
        near = (v: THREE.Vector3) => V(v.z - q.z, v.y - q.y - hop, q.x - v.x),
        rest = (z: number) => V(0.13, 0.92, z * 0.27),
        clap = 0.5 + 0.5 * Math.cos((t + q.beat) * 13),
        L0 = rest(-1),
        R0 = rest(1);
      if (q.won) {
        L0.lerp(rings ? near(held) : V(0.12, 2.02 + hop, -0.34), rings ? smooth(t, 0.2, 0.9) : joy);
        R0.lerp(V(0.16, 1.98 + 0.05 * Math.sin(rung * 10.4), 0.36), joy);
      } else {
        L0.lerp(V(0.36, 1.24, -0.045 - 0.13 * clap), joy);
        R0.lerp(V(0.36, 1.26, 0.045 + 0.13 * clap), joy);
      }
      q.rider.upright({
        x: q.x,
        y: q.y + hop,
        z: q.z,
        yaw: -Math.PI / 2 + (q.won ? 0 : Math.sign(q.x) * -0.32),
        hands: [L0, R0],
        up: q.won ? [rings ? 0.6 : 1, joy] : [0.75 * joy, 0.75 * joy],
        palms: q.won ? 0 : joy,
        sway,
        // The others look across at whoever won; the winner looks at the bell, then at you.
        look: q.won ? (rings && rung < 0 ? -0.55 : 0) : Math.sign(q.x) * 0.5 * joy,
        nod: rung < 0 ? 0.06 : q.won ? -0.1 : 0,
      });
    });
  }
  /** Close enough to see faces, wide enough for everybody. `side`: how much of the picture the results take once they are in. */
  shoot(cam: THREE.PerspectiveCamera, t: number, calm: boolean, side: number) {
    const wide = Math.max(0, ...this.seats.map((q) => Math.abs(q.x))) + 0.75,
      tall = cam.aspect < 1,
      k = calm ? (t < RING ? 0 : 1) : smooth(t, RING - 0.1, RING + 1.6),
      aside = calm ? (t < RING + 1 ? 0 : 1) : smooth(t, RING + 0.6, RING + 2),
      // What has to fit across: the desk at least, and on wide screens everybody.
      half = tall ? Math.min(2.8, Math.max(2.3, wide)) : Math.max(3.3, wide),
      fov = tall ? 62 : 40,
      far = half / (Math.tan((fov * Math.PI) / 360) * cam.aspect * (tall ? 1 : 1 - side)),
      turn = calm ? 0 : Math.sin(Math.max(0, t - RING) * 0.22) * 0.17 * k - 0.16 * (1 - k),
      d = Math.max(5.6, far) * (1.16 - 0.16 * k),
      high = 100 / cam.aspect;
    this.root.updateMatrixWorld();
    cam.position.set(Math.sin(turn) * d, 1.55 + 0.35 * (1 - k), Math.cos(turn) * d).applyMatrix4(this.root.matrixWorld);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.to.set(0, 1.95, -0.4).applyMatrix4(this.root.matrixWorld));
    cam.fov = fov;
    // Make room for the results: to the left of them, or above them.
    if (tall) cam.setViewOffset(100, high, 0, 0.27 * high * aside, 100, high);
    else cam.setViewOffset(100, high, side * 50 * aside, 0, 100, high);
  }
}
