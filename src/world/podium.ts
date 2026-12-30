// The end of a match: a studio on the street, a wall of screens, and the winner ringing the opening bell while the others clap.
import * as THREE from 'three';
import type { Track } from '../../shared/track.ts';
import { course } from '../../shared/course.ts';
import { Rider } from '../rider.ts';
import { money } from '../place.ts';
import { L, Mesher, plain } from './geo.ts';
import { flatMat, mat, shared } from './material.ts';
import { cast } from './light.ts';
import { OpeningBell } from './opening-bell.ts';
import { RING, bellAngle } from './bell-motion.ts';
import { FONT, art, say, type G } from './signs.ts';

export interface Guest {
  id: number;
  name: string;
  color: string;
  worth: number;
  won: boolean;
}
export const BEEPS = [0.8, 1.5, 2.2];
const UP = '#55ebae',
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
  rings: boolean;
}

export class Podium {
  readonly root = new THREE.Group();
  /** Where along the street it stands. */
  readonly s: number;
  private seats: Seat[] = [];
  private screen: THREE.Mesh;
  private wall: { c: HTMLCanvasElement; g: G; t: THREE.CanvasTexture };
  private tape: { m: THREE.ShaderMaterial; go: { value: number }; o: THREE.Mesh };
  private bell: OpeningBell;
  private hand = V();
  private left = V();
  private right = V();
  private flakes: THREE.ShaderMaterial;
  private paper: THREE.Mesh;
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
    m.use(L.smooth, 0.52, 0.22);
    m.box(0, -1.2, 0, HALF * 2, 2.4, 5, '#141a26');
    // Expansion joints between stage panels and a low brushed metal apron.
    m.use(L.NONE, 0.49, 0.35);
    for (let i = -4; i <= 4; i++) m.box(i, 0.001, 0, 0.005, 0.002, 4.96, '#080e16');
    m.use(L.NONE, 0.6, 0);
    m.box(0, RISER / 2, -0.45, 3.1, RISER, 1.7, '#222b3d');
    m.use(L.NONE, 0.5, 0.4);
    const { w, h, y, z } = WALL;
    m.box(0, y + h / 2, z - 0.12, w + 0.3, h + 0.3, 0.2, '#0b0e14');
    for (const x of [-w / 2 + 0.5, w / 2 - 0.5]) m.box(x, y / 2, z - 0.14, 0.22, y, 0.2, '#1a1f29');
    for (const side of [-1, 1]) {
      m.box(side * (w / 2 + 0.044), y + h / 2, z - 0.015, 0.055, h + 0.14, 0.05, '#516173');
      for (const level of [0.05, h - 0.05])
        m.box(side * (w / 2 + 0.04), y + level, z + 0.015, 0.06, 0.075, 0.035, '#b99960');
    }
    m.box(0, y - 0.07, z + 0.01, w + 0.2, 0.08, 0.095, '#394760');
    const N = 32,
      arc = (i: number, r: number): [number, number] => {
        const q = (i / N - 0.5) * 1.5;
        return [Math.sin(q) * r, Math.cos(q) * r - 1.05];
      },
      glow = new Mesher(),
      face = new Mesher();
    m.use(L.smooth, 0.29, 0.38);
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
      m.quad([n0, 1.17, q0], [X0, 1.17, Z0], [X1, 1.17, Z1], [n1, 1.17, q1], '#343e52'); // the top
      m.quad([X0, 1.09, Z0], [X1, 1.09, Z1], [X1, 1.17, Z1], [X0, 1.17, Z0], '#343e52');
      m.quad([n1, 0, q1], [n0, 0, q0], [n0, 1.17, q0], [n1, 1.17, q1], '#2a3346'); // the side you stand at
      for (const [lo, hi] of [
        [0.015, 0.055],
        [0.1, 0.125],
        [1.032, 1.065],
        [1.11, 1.137],
      ])
        m.quad([X0, lo, Z0 + 0.003], [X1, lo, Z1 + 0.003], [X1, hi, Z1 + 0.003], [X0, hi, Z0 + 0.003], '#bd9863');
      for (const [lo, hi] of [
        [1.065, 1.09],
        [0.055, 0.085],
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
    blue.uniforms.uC.value.setRGB(0.48, 0.83, 1.17);
    root.add(new THREE.Mesh(glow.build(), blue));
    root.add(
      new THREE.Mesh(
        face.build(),
        flatMat({
          brand: true,
          map: art(1536, 512, (g, W, H) => {
            const b = g.createLinearGradient(0, 0, W, 0);
            b.addColorStop(0, '#061320');
            b.addColorStop(0.15, '#18354d');
            b.addColorStop(0.32, '#0a223b');
            b.addColorStop(0.6, '#0c2945');
            b.addColorStop(0.91, '#1a3a52');
            b.addColorStop(1, '#051020');
            g.fillStyle = b;
            g.fillRect(0, 0, W, H);
            for (let i = 0; i < 120; i++) {
              g.fillStyle = 'rgba(180,210,240,.04)';
              g.fillRect(0, i * 4.5, W, 1);
            }
            g.fillStyle = '#d2b074';
            for (const s of [-1, 1]) g.fillRect(W / 2 + s * 408 - 65, 364, 130, 4);
            for (let i = -1; i <= 1; i++) {
              const x = W / 2 + 50 * i;
              g.fillRect(x - 17, 68 - i * 15, 34, 60 + i * 15);
            }
            say(g, 'NASDOWN', W / 2, 244, 178, '#eef5ff', W * 0.7);
            say(g, 'O P E N I N G   B E L L', W / 2, 365, 47, '#f5d699', W * 0.42, 700);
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

    root.add(cast(new THREE.Mesh(m.build(), mat()), 'solid', true));
    this.bell = new OpeningBell(root);

    // ---------- confetti ----------
    const quad = new THREE.InstancedBufferGeometry(),
      base = new THREE.PlaneGeometry(0.034, 0.067),
      R = Math.random,
      seed: number[] = [],
      from: number[] = [],
      col: number[] = [],
      pal = ['#daa353', '#ffe298', '#42d6b2', '#8bc4de', '#eeb260', '#f4efe4'].map((k) => new THREE.Color(k));
    quad.index = base.index;
    quad.setAttribute('position', base.getAttribute('position'));
    for (let i = 0; i < BITS; i++) {
      const gun = i < BITS * 0.68,
        side = i % 2 ? 1 : -1;
      from.push(gun ? side * 3.85 : (R() - 0.5) * 8, gun ? 0.13 : 5.3 + R(), (R() - 0.42) * 3.4);
      seed.push(
        gun ? -side * (1.9 + R() * 10.1) : R() - 0.5,
        gun ? 6.2 + R() * 6.9 : 0,
        R() * 6.28,
        gun ? R() * 0.19 : 0.2 + R() * 2.6,
      );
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
      // Gravity, linear drag and flutter. Freeze the rotation as the paper lands.
      vertexShader: `attribute vec3 aFrom, aCol; attribute vec4 aSeed; uniform float uT; varying vec3 vC;
      void main(){
        float phase=aSeed.z, terminal=1.42+.36*sin(phase*3.);
        float age=uT-aSeed.w, t=clamp(age,0.,(aFrom.y+(aSeed.y+terminal)/2.35)/terminal);
        float k=(1.-exp(-2.35*t))/2.35;
        vec3 p=aFrom+vec3(aSeed.x*k,(aSeed.y+terminal)*k-terminal*t,0.);
        float air=smoothstep(.013,.16,p.y);
        p.x+=.22*sin(t*3.2+phase)+.12*t;
        p.z+=.17*cos(t*2.6+phase*2.);
        p.y=max(.008+.004*sin(phase),p.y+.065*air*sin(phase+6.*t));
        float a=mix(1.5708,t*(5.7+2.*sin(phase*7.))+phase,air);
        float b=t*2.2+phase*4.;
        vec3 q=position;
        q.yz=mat2(cos(a),sin(a),-sin(a),cos(a))*q.yz;
        q.xz=mat2(cos(b),sin(b),-sin(b),cos(b))*q.xz;
        float glint=pow(abs(sin(a+.55)*cos(b)),16.);
        vC=aCol*(.32+.57*abs(cos(a))+2.7*glint);
        gl_Position=age<0.?vec4(2.,2.,2.,1.):projectionMatrix*modelViewMatrix*vec4(p+q,1.);
      }`,
      fragmentShader: `varying vec3 vC; uniform float uFilm; void main(){ vec3 k = vC; if (uFilm > 0.5) k = sqrt(k / (1.0 + k)); gl_FragColor = vec4(k, 1.0); }`,
    });
    const o = new THREE.Mesh(quad, this.flakes);
    this.paper = o;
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
    b.addColorStop(0, '#030b19');
    b.addColorStop(0.48, done ? '#073234' : '#0a223e');
    b.addColorStop(1, '#061423');
    g.fillStyle = b;
    g.fillRect(0, 0, W, H);
    const halo = g.createRadialGradient(W * 0.52, H * 0.36, 0, W * 0.52, H * 0.36, W * 0.47);
    halo.addColorStop(0, done ? 'rgba(9,106,87,.52)' : 'rgba(23,94,162,.54)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(174,224,247,.055)';
    g.lineWidth = 2;
    for (let x = 0; x <= W; x += 84) g.strokeRect(x, -4, 84, H + 8);
    for (let y = 0; y <= H; y += 84) g.strokeRect(-4, y, W + 8, 84);
    // Stock volume and bezel lights are baked into the screen only on cue changes.
    for (let i = 0; i < 112; i++) {
      const v = H * (0.03 + 0.07 * Math.sin(i * 0.8) ** 2 + 0.16 * Math.sin(i * 7.33) ** 12);
      g.fillStyle = done ? 'rgba(64,221,178,.14)' : 'rgba(130,190,255,.15)';
      g.fillRect(i * 15, H - v, 10, v);
    }
    g.fillStyle = done ? UP : '#6eade4';
    for (const x of [0, W - 136]) for (const y of [0, H - 5]) g.fillRect(x, y, 136, 5);
    if (!done) {
      if (step) {
        for (const side of [-1, 1]) {
          g.fillStyle = '#e6c181';
          g.fillRect(W / 2 + side * 325 - 106, H * 0.3, 212, 5);
        }
        say(g, 'O P E N I N G    B E L L', W / 2, H * 0.57, 40, '#d5e6f9', W * 0.5, 700);
      }
      line(
        g,
        step ? String(BEEPS.length + 1 - step) : 'OPENING BELL',
        W / 2,
        H * 0.3,
        step ? 320 : 190,
        '#fff',
        W * (tall ? 0.5 : 0.9),
      );
    } else {
      // Up and to the right.
      const pts = Array.from({ length: 83 }, (_, i) => {
        const u = i / 82;
        return [u * W, H * (0.96 - 0.46 * u ** 2.15 - 0.018 * Math.sin(i * 2.1) - 0.036 * Math.sin(i * 0.59))];
      });
      g.beginPath();
      g.moveTo(0, H);
      for (const [x, y] of pts) g.lineTo(x, y);
      g.lineTo(W, H);
      g.closePath();
      const fill = g.createLinearGradient(0, H * 0.52, 0, H);
      fill.addColorStop(0, 'rgba(36,229,159,.31)');
      fill.addColorStop(1, 'rgba(21,154,132,.04)');
      g.fillStyle = fill;
      g.fill();
      g.beginPath();
      for (const [x, y] of pts) g.lineTo(x, y);
      g.strokeStyle = UP;
      g.lineWidth = 5;
      g.shadowColor = UP;
      g.shadowBlur = 12;
      g.lineJoin = 'round';
      g.stroke();
      g.shadowBlur = 0;
      const won = this.guests.filter((q) => q.won),
        names = won.map((q) => q.name).join(' & ');
      const is = `${won.length > 1 ? 'ARE' : 'IS'} NOW PUBLIC`,
        up = `▲ ${money(won[0]?.worth ?? 0)}`;
      if (tall) {
        line(g, names, W / 2, H * 0.15, 170, '#fff', W * 0.5);
        line(g, is, W / 2, H * 0.31, 70, UP, W * 0.5);
        line(g, up, W / 2, H * 0.45, 120, UP, W * 0.5);
      } else {
        line(g, names, W / 2, H * 0.215, 200, '#fff', W * 0.92);
        line(g, `${is}  ${up}`, W / 2, H * 0.442, 87, UP, W * 0.86);
      }
    }
    g.fillStyle = 'rgba(0,0,0,.10)';
    for (let y = 0; y < H; y += 5) g.fillRect(0, y, W, 1);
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
  /** Two riders fit at the desk. Extra winners in a tie can celebrate from the sides. */
  show(guests: Guest[]) {
    this.close();
    this.guests = guests;
    this.shown = -1;
    this.strip();
    const won = guests.filter((q) => q.won);
    const others = guests.length - Math.min(2, won.length);
    const step = others > 4 ? 0.74 : 0.95;
    let side = 0;
    guests.forEach((q) => {
      const i = won.indexOf(q),
        atDesk = q.won && i >= won.length - 2,
        n = atDesk ? 0 : side++,
        rider = new Rider(q.color, { friend: true, fine: true, name: q.won ? '' : q.name }).addTo(this.root);
      if (others > 2) rider.podiumLabel(Math.floor(n / 2) % 2 === 1);
      this.seats.push({
        rider,
        won: q.won,
        rings: i === won.length - 1 && q.won,
        x: atDesk ? (i - won.length + 1) * 0.72 : (n % 2 ? 1 : -1) * (1.81 + Math.floor(n / 2) * step),
        y: atDesk ? RISER : 0,
        z: atDesk ? -0.17 : 0.15 + Math.floor(n / 2) * 0.12,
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
    this.root.updateWorldMatrix(true, false);
    return this.at.set(0, 0.6, 0).applyMatrix4(this.root.matrixWorld);
  }
  private light() {
    this.root.updateWorldMatrix(true, false);
    return {
      from: V(-1.2, 4.6, 6.4).applyMatrix4(this.root.matrixWorld),
      to: V(0, 1.2, -0.2).applyMatrix4(this.root.matrixWorld),
    };
  }
  private lit?: { from: THREE.Vector3; to: THREE.Vector3 };
  /** One big lamp on the winner. It takes the place of the one on your handlebars. */
  lamp(t: number) {
    const l = (this.lit ??= this.light()),
      on = 0.5 + 0.5 * smooth(t, RING - 0.16, RING + 0.28);
    shared.uHead.value.set(l.from.x, l.from.y, l.from.z, 98 * on);
    shared.uHeadDir.value.subVectors(l.to, l.from).normalize();
  }
  /** `t`: seconds since it began. */
  update(t: number, calm: boolean, tall: boolean) {
    const rung = t - RING;
    this.paint(rung >= 0 ? BEEPS.length + 1 : BEEPS.filter((b) => t >= b).length, tall);
    this.tape.go.value = (t * 0.03) % 1;
    this.paper.visible = rung >= 0 && !calm;
    this.flakes.uniforms.uT.value = rung;
    this.bell.update(t);
    const grasp = smooth(t, 0.38, 1.23) * (1 - smooth(rung, 2.68, 3.32));
    const pull = Math.max(0, bellAngle(t)) * 1.95;
    for (const q of this.seats) {
      const phase = q.beat;
      const joy = smooth(rung, 0.09 + phase * 0.018, 0.65 + phase * 0.018);
      const applause = joy * (1 - smooth(rung, 4.15 + phase * 0.06, 5.5 + phase * 0.06));
      const cheer = joy * (1 - smooth(rung, 3.1, 4.28));
      const breath = Math.sin(2.25 * t + phase);
      const sway = 0.014 * Math.sin(1.48 * t + phase) - (q.rings ? 0.029 * grasp : 0);
      const bend = calm
        ? 0
        : q.won
          ? 0.036 * pull + 0.033 * smooth(rung, 0.0, 0.15) * (1 - smooth(rung, 0.15, 0.46))
          : 0.01 * applause * (1 + breath);
      const L = this.left.set(0.12, 0.955 + 0.011 * breath, -0.295);
      const R = this.right.set(0.14, 0.946 - 0.013 * breath, 0.29);
      let upL = 0,
        upR = 0;
      if (q.rings) {
        const p = this.bell.grip;
        // Wrist sits behind and below the centre of the fist.
        L.lerp(this.to.set(p.z - q.z - 0.035, p.y - q.y - 0.08, q.x - p.x), grasp);
        upL = grasp * 0.92;
      }
      if (q.won) {
        const lift = cheer * (1 - smooth(rung, 1.6, 3.35) * 0.24);
        if (!q.rings) {
          L.lerp(this.to.set(0.21, 1.91, -0.43), lift);
          upL = lift;
        }
        const punch = calm ? 0 : Math.sin(7.8 * rung) * Math.exp(-Math.max(0, rung - 0.5) * 1.4);
        R.lerp(this.to.set(0.18 + 0.08 * punch, 1.92 + 0.069 * punch, 0.375 + 0.06 * breath), lift);
        R.x += 0.22 * lift * (1 - lift) * 4;
        upR = lift;
      } else {
        // Brief palm contact, followed by a slower opening. Guests clap at different rates.
        const beat = Math.sin(rung * (8.9 + 0.7 * Math.cos(phase)) + phase + 0.19 * breath);
        const gap = 0.028 + 0.152 * smooth(Math.abs(beat), 0.16, 1);
        const height = 1.275 + 0.026 * breath + 0.019 * beat;
        L.lerp(this.to.set(0.375, height, -gap), applause);
        R.lerp(this.to.set(0.375, height + 0.01, gap), applause);
        upL = upR = 0.88 * applause;
      }
      q.rider.upright({
        x: q.x,
        y: q.y,
        z: q.z,
        yaw: -Math.PI / 2 + (q.won ? 0 : -Math.sign(q.x) * 0.46),
        hands: [L, R],
        up: [upL, upR],
        palms: q.won ? 0 : applause,
        sway,
        bend,
        lean: 0.013 * breath + (q.rings ? grasp * (0.05 + 0.12 * pull) : 0.027 * applause),
        look: q.won
          ? q.rings
            ? -0.57 * grasp * (1 - smooth(rung, 0.05, 0.86))
            : -0.19 * cheer
          : Math.sign(q.x) * (0.47 + 0.1 * breath),
        nod: 0.025 * breath + (q.won ? 0.14 * grasp - 0.17 * joy : -0.08 + 0.06 * applause * breath),
      });
      if (q.rings) this.bell.hold(q.rider.grip(this.hand), smooth(grasp, 0.92, 1));
    }
  }
  /** Close enough to see faces, wide enough for everybody. `side`: how much of the picture the results take once they are in. */
  shoot(cam: THREE.PerspectiveCamera, t: number, calm: boolean, side: number) {
    let extent = 0;
    for (const seat of this.seats) extent = Math.max(extent, Math.abs(seat.x));
    const wide = extent + 0.81,
      tall = cam.aspect < 1,
      // Push towards the hand on the last count and pull out as the results arrive.
      approach = calm ? 0 : smooth(t, 0, RING - 0.12),
      reveal = calm ? 1 : smooth(t, RING + 0.13, RING + 1.94),
      aside = calm ? (t < RING + 1 ? 0 : 1) : smooth(t, RING + 0.49, RING + 1.86),
      fov = tall ? 59 : 40,
      half = tall ? Math.min(3.25, Math.max(2.86, wide)) : Math.max(3.16, wide),
      distance = half / (Math.tan((fov * Math.PI) / 360) * cam.aspect),
      final = Math.max(6.36, distance / (tall ? 1 : 1 - side)),
      start = Math.max(6.57, distance),
      close = tall ? start * 0.9 : Math.max(5.36, Math.min(6.9, distance * 0.86)),
      d = THREE.MathUtils.lerp(THREE.MathUtils.lerp(start, close, approach), final, reveal),
      turn = calm ? 0 : -0.155 + 0.09 * approach + 0.138 * smooth(t, RING - 0.4, RING + 4.4),
      high = 100 / cam.aspect;
    this.root.updateWorldMatrix(true, false);
    cam.position
      .set(Math.sin(turn) * d, 1.53 + 0.39 * (1 - approach) + 0.24 * reveal, Math.cos(turn) * d)
      .applyMatrix4(this.root.matrixWorld);
    cam.up.set(0, 1, 0);
    cam.lookAt(
      this.to
        .set(0.22 * approach * (1 - reveal), 2.04 + 0.17 * approach * (1 - reveal), -0.33)
        .applyMatrix4(this.root.matrixWorld),
    );
    cam.fov = fov;
    // Make room for the results: to the left of them, or above them.
    if (tall) cam.setViewOffset(100, high, 0, 0.23 * high * aside, 100, high);
    else cam.setViewOffset(100, high, side * 50 * aside, 0, 100, high);
  }
}
