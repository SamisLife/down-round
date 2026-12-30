// The bike and the person on it: a skinned human body posed every frame by solving arms to the bars and legs to the pedals.
import * as THREE from 'three';
import { FRONT_AXLE as FRONT, REAR_AXLE as REAR, WHEEL_RADIUS as R } from '../shared/dimensions.ts';
import { F_AIR, F_BRAKE, F_CRASH, F_TUCK, F_STRETCH } from '../shared/ghost.ts';
import { fetchBytes } from './loading.ts';
import { L } from './world/geo.ts';
import { flatMat, mat, shared } from './world/material.ts';
import { paper } from './world/paper.ts';
import { cast } from './world/light.ts';
import { label, shirtPrint } from './world/textures.ts';
import { PLACE } from './place.ts';
import {
  BITS,
  BODY,
  COIN,
  Land,
  N,
  PARTS,
  Wreck,
  type CoinHit,
  type Hit,
  type Joints,
  type Part,
  type Xf,
} from '../shared/wreck.ts';
import type { Impact, Why } from '../shared/physics.ts';
import { buildBike, BB, CRANK, GRIP } from './bike.ts';
import { Suspension } from './suspension.ts';
import { shirtOf, type Mood, type Partner } from './partners.ts';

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
  impact?: Impact | null;
  why?: Why | '';
}
type V = THREE.Vector3;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** The standing figure's joints, as plain numbers. */
const rested = () => Object.fromEntries(Object.entries(people!.joints).map(([n, v]) => [n, v.toArray()])) as Joints;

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
  0: [L.NONE, 0.54, '#bc8264', 0],
  1: [L.jersey, 0, '#ffffff', 1],
  2: [L.denim, 0, '#c8d0dc', 0],
  3: [L.smooth, 0.55, '#30373e', 0],
  4: [L.NONE, 0.7, '#c9c3b4', 0],
  5: [L.NONE, 0.6, '#1a110c', 0],
};
const GLOVE: (typeof LOOK)[0] = [L.smooth, 0.75, '#1d1f22', 0];
export async function loadPeople() {
  const buf = await fetchBytes('/art/people.bin'),
    len = new DataView(buf).getUint32(0, true),
    meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))) as {
      secs: Record<string, [string, number, number]>;
      joints: Record<string, number[]>;
      bones: string[];
    },
    base = 4 + len;
  const at = <T>(C: new (b: ArrayBuffer, o: number, n: number) => T, n: string) =>
    new C(buf, base + meta.secs[n][1], meta.secs[n][2]);
  const geo = (n: string, skin: boolean, jeans = '#ecf0fa') => {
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
/** The body itself, for anyone who needs to sit it on something. */
export const folk = () => people!;
const suits = new Map<string, THREE.BufferGeometry>();
/** Share geometry and weights. Only skin and hair colours differ between riders. */
function suit(w: Partner) {
  let g = suits.get(w.id);
  if (g) return g;
  const o = people!.lite,
    r = o.userData.r as Uint8Array,
    c = o.getAttribute('color').array.slice() as Uint8Array,
    m = o.getAttribute('aM').array,
    skin = new THREE.Color(w.skin),
    hair = w.hair ? new THREE.Color(w.hair.color) : skin;
  for (let i = 0; i < r.length; i++) {
    if ((r[i] === 0 && m[i * 4] === L.NONE) || r[i] === 5) {
      const k = r[i] === 5 ? hair : skin;
      c.set([k.r * 255, k.g * 255, k.b * 255], i * 3);
    }
  }
  g = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(o.attributes)) g.setAttribute(name, attribute);
  g.setIndex(o.index);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3, true));
  suits.set(w.id, g);
  return g;
}
/** Get someone ready ahead of time, a piece per call, so that dropping in never waits for them. */
export const prepare = (w: Partner) => [() => suit(w), () => shirtOf(w)];

let geos: ReturnType<typeof buildBike> | null = null;
let blob: THREE.Texture | null = null,
  print: THREE.Texture | null = null;
export const bare = new THREE.DataTexture(new Uint8Array(4), 1, 1),
  plain: Rider[] = [];
bare.needsUpdate = true;
/** The opening shot shows the rider from far away, so folds in the cloth and the print on the shirt come right after it. */
export function dressRiders() {
  print ??= shirtPrint(PLACE.print);
  for (const r of plain.splice(0)) r.dress(print);
}
const tagGeo = new THREE.PlaneGeometry(1.3, 0.245);
const M = () => new THREE.Matrix4();
const UP = V(0, 1, 0);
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
  private pedal = 0;
  private foot = 0;
  private tuck = 0;
  private brake = 0;
  private air = 0;
  private steer = 0;
  private seat = 1;
  private lean = 0;
  private hop = 0;
  private reach = 0;
  private nose = 0;
  private t = Math.random() * 9;
  private F1 = M();
  private bendEuler = new THREE.Euler();
  private x = V();
  private y = V();
  private z = V();
  private q = V();
  private bind: Record<string, THREE.Matrix4> = {};

  constructor(
    color: string,
    o: {
      ghost?: boolean;
      name?: string;
      hero?: boolean;
      partner?: Partner;
      friend?: boolean;
      fine?: boolean;
      gold?: boolean;
    } = {},
  ) {
    const w = (this.who = o.partner ?? null);
    geos ??= buildBike(people!.joints.head);
    this.ghost = !!o.ghost;
    this.friend = !!o.friend;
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
          raceKit: !w,
          print: c === 'kit' ? (w ? shirtOf(w) : (print ?? bare)) : undefined,
        });
        if (this.ghost) m.depthWrite = true;
        this.mats.push(m);
        return m;
      },
      paint = mk(o.gold ? '#f2a90a' : deep),
      kit = mk('kit'),
      lid = mk(color),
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
    this.skin = new THREE.SkinnedMesh(w ? suit(w) : o.hero || o.fine ? P.hero : P.lite, kit);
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
    this.lid = add(this.body, g.helmet, lid);
    this.lid.matrixAutoUpdate = false;
    this.skin.userData.head = this.lid; // the body is never far from here, however it lies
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
  private readonly friend: boolean;
  private face: Mood = 'happy';
  private gaze = 0;
  set mood(m: Mood) {
    this.face = m;
  }
  private brow = 0;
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
      const m = mat({
        color: old.uniforms.uColor.value,
        still: this.hero,
        travels: !this.hero,
        skin: true,
        print: p,
        raceKit: true,
      });
      m.uniforms.uOpacity.value = old.uniforms.uOpacity.value;
      this.mats[this.mats.indexOf(old)] = m;
      this.skin.material = m;
      old.dispose();
    } else old.uniforms.uMap.value = p;
  }
  setName(name: string, color: string) {
    if (this.tag) {
      const m = this.tag.material as THREE.ShaderMaterial;
      this.group.remove(this.tag);
      m.uniforms.uMap.value.dispose();
      m.dispose();
    }
    // A friend has to be found at a glance: their colour, big letters, and no wider than the name.
    const wide = this.friend ? Math.min(640, 52 + name.length * 32) : 384,
      c = new THREE.Color(color || '#000000'),
      t = this.friend
        ? label(name, {
            bg: color,
            fg: c.r * 0.3 + c.g * 0.59 + c.b * 0.11 > 0.3 ? '#17120d' : '#ffffff',
            w: wide,
            h: 72,
            size: 50,
          })
        : label(name, { bg: 'rgba(12,14,18,.62)', fg: '#fff6e6', w: 384, h: 72, size: 40 });
    t.colorSpace = THREE.NoColorSpace;
    this.tag = new THREE.Mesh(tagGeo, flatMat({ map: t, opacity: 0.92, face: true, see: 0.5 }));
    this.tag.frustumCulled = false;
    this.tag.renderOrder = 6;
    this.tag.position.y = 2.1;
    if (this.friend) this.tag.scale.x = (wide / 384) * 1.05;
    this.tag.layers.set(3);
    this.group.add(this.tag);
  }
  /** Stagger adjacent nameplates when the riders stand shoulder to shoulder. */
  podiumLabel(high: boolean) {
    if (!this.tag) return;
    this.tag.scale.multiplyScalar(0.86);
    this.tag.position.y = high ? 2.34 : 2.06;
  }
  /** Keep a friend's name readable from further away. */
  name(far: number) {
    if (!this.tag || !this.friend) return;
    const k = Math.min(5, Math.max(1.15, far * 0.085)),
      w = (this.tag.userData.w ??= this.tag.scale.x) as number;
    this.tag.scale.set(w * k, k, 1);
    this.tag.position.y = 2 + 0.13 * k;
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
      m = this.bone[n].makeRotationFromEuler(this.bendEuler.set(side, twist, -fwd, 'YZX')),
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

  private suspension = new Suspension();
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
  pose(pose: Pose, dt: number) {
    const ease = (v: number, to: number, k: number) => v + (to - v) * (1 - Math.exp(-dt * k)),
      rideTime = pose.time ?? (this.clock += dt),
      hit = this.fell(pose, rideTime),
      g = this.group,
      rest = people!.joints,
      joints = this.s;
    this.t += dt;
    this.tuck = ease(this.tuck, pose.flags & F_TUCK ? 1 : 0, 5);
    this.brake = ease(this.brake, pose.flags & F_BRAKE ? 1 : 0, 6);
    this.air = ease(this.air, pose.flags & F_AIR ? 1 : 0, 7);
    this.steer = ease(this.steer, pose.steer, 9);
    this.lean = ease(this.lean, pose.lean, 12);
    this.reach = ease(this.reach, pose.flags & F_STRETCH ? 1 : 0, 11);
    this.nose =
      Math.abs(pose.pitch - this.nose) > 1.2 ? pose.pitch : ease(this.nose, pose.pitch, pose.flags & F_AIR ? 6 : 17);
    this.hop = ease(this.hop, pose.bump ?? 0, 28);
    // A knock: the bars slap from side to side and the bike weaves until it settles.
    let shake = 0,
      kick = 0;
    for (const j of this.jolts) {
      const q = rideTime - j.t;
      if (q >= 0 && q < 1.5) {
        const f = j.k * Math.exp(-q * 2.7);
        shake += f * Math.sin(q * 25) * j.side;
        pose.lean += f * Math.sin(q * 10.5) * 0.36 * j.side;
        kick = Math.max(kick, Math.min(1, j.k * 1.2) * Math.sin(Math.min(1, q / 0.75) * Math.PI));
      }
    }
    // Rotate the bike about the rider’s center during a flip.
    const tilt = this.nose + this.air * 0.07,
      flip = pose.flip ?? 0,
      back = 0.95 * (Math.sin(tilt + flip) - Math.sin(tilt));
    g.position.set(
      pose.x + Math.cos(pose.yaw) * back,
      pose.y + 0.95 * (Math.cos(tilt) - Math.cos(tilt + flip)),
      pose.z + Math.sin(pose.yaw) * back,
    );
    g.rotation.set(pose.lean, -pose.yaw, tilt + flip, 'YZX');
    const lift = Math.min(1, (pose.y - pose.ground) / 1.6),
      m = this.shadow.material as THREE.ShaderMaterial;
    this.shadow.position.set(
      pose.x + Math.cos(pose.yaw) * 0.08,
      pose.ground + 0.045,
      pose.z + Math.sin(pose.yaw) * 0.08,
    );
    this.shadow.rotation.set(0, -pose.yaw, pose.pitch, 'YZX');
    m.uniforms.uOpacity.value = (this.ghost ? 0.25 : Rider.contact) * (1 - lift);
    if (this.hero) shared.uWind.value = ease(shared.uWind.value, Math.min(1, pose.speed / 15), 3);
    this.spin -= (pose.speed / R) * dt;
    for (const w of this.wheels) w.rotation.z = this.spin;
    // Bars turn into the lean at walking pace and only a touch at speed.
    const bar = -this.steer * (0.42 / (1 + pose.speed * 0.32)) + shake * 0.62;
    this.front.rotation.y = this.bars.rotation.y = bar;
    const suspension = this.suspension.update(pose, rideTime, this.t),
      nod = suspension.fork / (FRONT - REAR),
      sink = (x: number) => -nod * (x - REAR),
      dive = sink(BB[0]); // a hardtail pitches forward about its back axle as the fork goes in
    this.top.rotation.z = -nod;
    this.top.position.set(
      REAR - REAR * Math.cos(nod) - R * Math.sin(nod),
      R + REAR * Math.sin(nod) - R * Math.cos(nod),
      0,
    );
    const pedalling = pose.speed < 8.6 && pose.speed > 0.3 && this.air < 0.3 && this.tuck < 0.95;
    this.seat = ease(this.seat, pedalling || pose.speed <= 0.3 ? 1 : 0, 4);
    if (pedalling) this.pedal -= dt * (4.5 + pose.speed * 0.75);
    else {
      const n = Math.round((this.pedal - this.foot) / Math.PI),
        to = Math.max(-1, Math.min(1, this.lean / 0.42)) * (Math.PI / 2) * (n % 2 ? -1 : 1);
      this.foot = ease(this.foot, to * (1 - this.air), 6);
      this.pedal = ease(this.pedal, n * Math.PI + this.foot, 8);
    }
    this.crank.rotation.z = this.pedal;
    for (const f of this.feet) f.rotation.z = -this.pedal;
    this.bike.position.set(0, 0, 0);
    this.bike.quaternion.identity();
    this.wheels[0].position.set(REAR, R, 0);
    this.front.position.set(FRONT, R, 0);
    this.bars.position.set(FRONT, R, 0);
    this.lid.matrixAutoUpdate = false;

    const tuck = this.tuck,
      air = this.air,
      seated = this.seat * (1 - tuck),
      bob = pedalling ? Math.sin(this.pedal * 2) * 0.012 : Math.sin(this.t * 1.9) * 0.004,
      soak = this.hop * 0.02 - suspension.up * (1 - 0.75 * seated);
    // Hips: on the saddle when pedalling, hovering behind it on the way down, low and far back in a tuck.
    joints.H.set(
      -0.235 * seated + (1 - seated) * (-0.195 - 0.075 * tuck - 0.05 * air),
      1.0 * seated + (1 - seated) * (1.045 - 0.065 * tuck + 0.03 * air) + bob - soak,
      -this.lean * 0.13 + (pedalling ? 0.015 * Math.cos(this.pedal) : 0) + suspension.across,
    );
    // Brace behind the bars under braking.
    joints.H.x += suspension.forward * (1 - 0.6 * seated) - this.brake * 0.096;
    joints.H.y -= this.brake * 0.046;
    const forwardBend =
      0.6 * seated +
      (1 - seated) * (0.65 + 0.35 * tuck - 0.05 * air + 0.13 * this.brake) +
      soak * 0.85 +
      suspension.forward * 0.8;
    const reachWeight = this.reach;
    joints.H.x -= 0.34 * reachWeight;
    joints.H.y += 0.3 * reachWeight;
    const mid = this.q.copy(rest.thighL).add(rest.thighR).multiplyScalar(0.5),
      f = forwardBend + 0.42 * reachWeight,
      twist = -this.steer * 0.14 - this.lean * 0.14 + (pedalling ? 0.045 * Math.cos(this.pedal) : 0),
      sideBend = -this.lean * 0.28,
      mx = mid.x,
      my = mid.y;
    {
      const b = this.bone.hips.makeRotationFromEuler(this.bendEuler.set(sideBend * 0.3, twist * 0.3, -f * 0.72, 'YZX')),
        q = this.q.set(mx, my, 0).applyMatrix4(b);
      b.setPosition(joints.H.x - q.x, joints.H.y - q.y, joints.H.z - q.z);
    }
    joints.spine.copy(rest.spine).applyMatrix4(this.bone.hips);
    this.turn('spine', joints.spine, f * 0.95, twist * 0.7, sideBend * 0.6);
    joints.chest.copy(rest.chest).applyMatrix4(this.bone.spine);
    this.turn('chest', joints.chest, f * 1.12, twist, sideBend);
    joints.neck.copy(rest.neck).applyMatrix4(this.bone.chest);
    this.turn('neck', joints.neck, f * 0.62, twist - this.steer * 0.12 - this.gaze * 0.4, sideBend * 0.2);
    joints.head.copy(rest.head).applyMatrix4(this.bone.neck);
    // A partner who has just been bumped dips their chin and looks back over the shoulder.
    this.brow = ease(this.brow, this.face === 'angry' ? 0.16 : this.face === 'meh' ? 0.06 : 0, 7);
    const look = -pose.pitch * 0.25 - suspension.up * 0.9 + this.brow;
    this.gaze = ease(this.gaze, pose.look ?? 0, 6);
    this.turn(
      'head',
      joints.head,
      (0.07 + 0.085 * tuck + look) * (1 - Math.min(1, Math.abs(this.gaze) / 2)),
      -this.steer * 0.32 - bar * 0.1 - this.gaze,
      -this.lean * 0.7,
    );
    this.lid.matrix.copy(this.bone.head);

    const cb = Math.cos(bar),
      sb = Math.sin(bar);
    for (const [n, z] of [
      ['L', -1],
      ['R', 1],
    ] as const) {
      const shoulder = joints.a.copy(rest['arm' + n]).applyMatrix4(this.bone.chest),
        upperArm = rest['arm' + n].distanceTo(rest['fore' + n]),
        forearm = rest['fore' + n].distanceTo(rest['hand' + n]);
      const gx = GRIP.x + 0.013,
        gz = z * GRIP.z;
      joints.g.set(
        FRONT + gx * cb + gz * sb + nod * (GRIP.y - 0.088),
        R + GRIP.y - 0.088 + sink(FRONT + gx),
        -gx * sb + gz * cb,
      );
      joints.d.set(0.93 * cb - z * 0.1, -0.42, -0.93 * sb - z * 0.12).normalize();
      const reach = rest['hand' + n].distanceTo(rest['knuckle' + n]);
      joints.h.copy(joints.g).addScaledVector(joints.d, -reach * 0.93);
      joints.h.y += 0.03;
      const H = z === this.hand ? this.held : 0;
      if (H > 0) {
        this.wave += dt;
        const sw = Math.sin(this.wave * 7) * 0.05;
        joints.h.lerp(this.q.set(shoulder.x + 0.2 + sw, shoulder.y + 0.36, shoulder.z + z * 0.26), H);
        joints.d.lerp(this.q.set(0.15, 1, z * 0.12), H).normalize();
        if (this.sheet) {
          this.sheet.position.set(
            joints.h.x + joints.d.x * reach + 0.02,
            joints.h.y + reach + 0.4,
            joints.h.z + z * 0.1,
          );
          this.sheet.rotation.set(0, -Math.PI / 2 + z * 0.16 + sw * 1.5, -z * 0.08 + sw * 1.2, 'YXZ');
          this.sheet.scale.setScalar(0.35 + 0.65 * H);
        }
      }
      this.joint(
        shoulder,
        joints.h,
        upperArm,
        forearm,
        joints.p.set(-0.86, -0.35, z * (0.52 - 0.24 * tuck)),
        joints.e,
        joints.b,
      );
      this.aim('arm' + n, shoulder, joints.p.subVectors(joints.e, shoulder), joints.b);
      this.aim('fore' + n, joints.e, joints.p.subVectors(joints.h, joints.e), joints.b);
      this.aim('hand' + n, joints.h, joints.d, H > 0.5 ? joints.b.set(1, 0.1, 0) : joints.b.set(0.35, 1, 0));
      const hip = joints.a.copy(rest['thigh' + n]).applyMatrix4(this.bone.hips),
        thigh = rest['thigh' + n].distanceTo(rest['shin' + n]),
        shin = rest['shin' + n].distanceTo(rest['foot' + n]),
        pedalAngle = this.pedal + (z > 0 ? 0 : Math.PI);
      joints.k.set(
        BB[0] + Math.cos(pedalAngle) * CRANK - 0.105,
        BB[1] + Math.sin(pedalAngle) * CRANK + 0.087 + dive,
        z * 0.13,
      );
      joints.d.set(1, -0.1 - 0.14 * Math.sin(pedalAngle) * seated, z * 0.1).normalize();
      if (kick > 0.01) {
        joints.k.lerp(this.q.set(0.3 - z * 0.25, 0.42 + z * 0.1, z * 0.66), kick);
        joints.d.lerp(this.q.set(0.8, 0.2, z * 0.6), kick).normalize();
      } // feet fly off the pedals
      if (reachWeight > 0.01) {
        joints.k.lerp(this.q.set(hip.x - 0.86, hip.y + 0.1, z * 0.08), reachWeight);
        joints.d.lerp(this.q.set(-0.55, -0.85, 0), reachWeight).normalize();
      }
      this.joint(
        hip,
        joints.k,
        thigh,
        shin,
        joints.p.set(
          1 - 0.7 * reachWeight,
          0.25 - 1.25 * reachWeight,
          z * (0.105 + 0.045 * (1 - seated)) * (1 - 0.8 * reachWeight),
        ),
        joints.e,
        joints.b,
      );
      this.aim('thigh' + n, hip, joints.p.subVectors(joints.e, hip), joints.b);
      this.aim('shin' + n, joints.e, joints.p.subVectors(joints.k, joints.e), joints.b);
      this.aim('foot' + n, joints.k, joints.d, UP);
    }
    this.bike.visible = true;
    this.tossed = null;
    if (hit) this.fall(hit, pose, rideTime);
    else this.whole();
  }

  /** Off the bike and on both feet. Hands are left and right, in metres from where you stand: x ahead, y up, z to the right. */
  upright(o: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    hands: [V, V];
    /** Fingers: 0 ahead, 1 straight up. */
    up: [number, number];
    /** 1: palms together. */
    palms: number;
    sway: number;
    lean: number;
    bend: number;
    look: number;
    nod: number;
  }) {
    const rest = people!.joints,
      j = this.s;
    this.bike.visible = false;
    this.shadow.visible = true;
    this.shadow.position.set(o.x, o.y + 0.008, o.z);
    this.shadow.scale.set(0.58, 1, 1.18);
    this.shadow.rotation.set(0, 0, 0);
    this.group.position.set(o.x, o.y, o.z);
    this.group.rotation.set(0, o.yaw, 0, 'YZX');
    this.lid.matrixAutoUpdate = false;
    const mid = this.q.copy(rest.thighL).add(rest.thighR).multiplyScalar(0.5);
    j.H.set(mid.x - o.bend * 0.4, mid.y - 0.015 - o.bend, mid.z + o.sway);
    {
      const b = this.bone.hips.makeRotationFromEuler(this.bendEuler.set(o.sway * 0.8, 0, 0, 'YZX')),
        q = this.q.applyMatrix4(b);
      b.setPosition(j.H.x - q.x, j.H.y - q.y, j.H.z - q.z);
    }
    j.spine.copy(rest.spine).applyMatrix4(this.bone.hips);
    this.turn('spine', j.spine, 0.01 + o.lean * 0.55, -o.look * 0.1, o.sway * 0.65);
    j.chest.copy(rest.chest).applyMatrix4(this.bone.spine);
    this.turn('chest', j.chest, 0.03 + o.lean, -o.look * 0.32, o.sway * 1.4);
    j.neck.copy(rest.neck).applyMatrix4(this.bone.chest);
    this.turn('neck', j.neck, 0.05 + o.nod * 0.5, -o.look * 0.6, 0);
    j.head.copy(rest.head).applyMatrix4(this.bone.neck);
    this.turn('head', j.head, o.nod, -o.look, 0);
    this.lid.matrix.copy(this.bone.head);
    for (const [i, n, z] of [
      [0, 'L', -1],
      [1, 'R', 1],
    ] as const) {
      const shoulder = j.a.copy(rest['arm' + n]).applyMatrix4(this.bone.chest),
        up = o.up[i];
      this.joint(
        shoulder,
        o.hands[i],
        rest['arm' + n].distanceTo(rest['fore' + n]),
        rest['fore' + n].distanceTo(rest['hand' + n]),
        j.p.set(-0.5, -0.6, z * 0.75),
        j.e,
        j.b,
      );
      // No arm is longer than it is.
      j.h.subVectors(o.hands[i], shoulder);
      j.h.setLength(
        Math.min(
          j.h.length(),
          0.998 * (rest['arm' + n].distanceTo(rest['fore' + n]) + rest['fore' + n].distanceTo(rest['hand' + n])),
        ),
      );
      j.h.add(shoulder);
      this.aim('arm' + n, shoulder, j.p.subVectors(j.e, shoulder), j.b);
      this.aim('fore' + n, j.e, j.p.subVectors(j.h, j.e), j.b);
      j.d.set(0.75 - 0.45 * up, 1.9 * up - 0.9, 0).normalize();
      this.aim('hand' + n, j.h, j.d, j.b.set(0.4 * (1 - o.palms), 0.05, -z));
      const hip = j.a.copy(rest['thigh' + n]).applyMatrix4(this.bone.hips);
      j.k.copy(rest['foot' + n]);
      j.k.z += z * 0.035;
      this.joint(
        hip,
        j.k,
        rest['thigh' + n].distanceTo(rest['shin' + n]),
        rest['shin' + n].distanceTo(rest['foot' + n]),
        j.p.set(1, 0, z * 0.15),
        j.e,
        j.b,
      );
      this.aim('thigh' + n, hip, j.p.subVectors(j.e, hip), j.b);
      this.aim('shin' + n, j.e, j.p.subVectors(j.k, j.e), j.b);
      this.aim('foot' + n, j.k, j.d.subVectors(rest['toe' + n], rest['foot' + n]).normalize(), UP);
    }
  }

  /** Centre of the left glove in the podium's coordinate system, after reach limits. */
  grip(out: V) {
    const j = people!.joints;
    return out
      .copy(j.handL)
      .lerp(j.knuckleL, 0.78)
      .applyMatrix4(this.bone.handL)
      .applyQuaternion(this.group.quaternion)
      .add(this.group.position);
  }

  // ---------- falling off ----------
  static land: Land | null = null;
  /** The giant coin you have just ridden into, for the fall that is about to start. */
  coin: CoinHit | null = null;
  /** Which of the moving things lies on the road. */
  static felled: { i: number; t: number } | null = null;
  /** Where that coin is now, while the fall goes on; `back` is how far it has got up again. */
  tossed: { id: number; at: Float32Array; back: number } | null = null;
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
    this.coin = this.tossed = null;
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
      this.lag.set(w, Math.abs(b.s - a.s) < 34 ? [b.s - a.s, b.d - a.d] : [0, 0]);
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
      q = Math.min(1, (t - w!.end!) / 0.9),
      to = T.point(a.s + lag[0] * k, a.d + lag[1] * k * (1 - q * q * (3 - 2 * q)));
    /* sideways first: off the pavement, clear of the cars */ p.x = to.x;
    p.z = to.z;
    const c0 = T.at(a.s),
      c1 = T.at(a.s + lag[0] * k),
      up = c1.y - c0.y; // the lie of the street. With the ramps in it, you would be thrown up and down at every one that only you or only the run is on
    p.y += up;
    p.ground += up;
    p.yaw += Math.atan2(c0.tx * c1.tz - c0.tz * c1.tx, c0.tx * c1.tx + c0.tz * c1.tz);
    this.spot.set(p.x, p.y, p.z);
    this.busy = true;
  }
  private near(x: number, z: number) {
    return Rider.land!.track.locateGlobal(x, z).s;
  }
  /** Every part of the pose just drawn, in the world. */
  private stand() {
    this.group.updateMatrix();
    return Object.fromEntries(
      PARTS.map((n) => [n, this.xf(this.body, this.M2.multiplyMatrices(this.group.matrix, this.bone[n]))]),
    ) as Record<Part, Xf>;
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
    const st = this.stand();
    if (w === 'new') {
      const bits = {
        frame: this.xf(this.bike),
        front: this.xf(this.wheels[1]),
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
        bones: st,
        joints: rested(),
        vel: this.vel,
        impact: p.impact,
        why: p.why,
        yaw: p.yaw,
        lean: this.lean,
        air: this.air > 0.4,
        bits,
        grip: [GRIP.x + 0.013, GRIP.y - 0.088, 0],
        crown: [c.x, c.y, c.z],
        seed: Math.round(t * 60),
        coin: this.coin,
        down: Rider.felled,
      });
      this.coin = null;
      this.wrecks.push(w);
      if (this.wrecks.length > 5) this.wrecks.shift();
      this.seen = t;
    }
    const o = w.seek(t),
      k0 = w.end === null ? 0 : Math.min(1, Math.max(0, (t - w.end) / 0.45)),
      k = k0 * k0 * (3 - 2 * k0);
    for (const h of w.hits) if (h.t > this.seen && h.t <= t) Rider.onHit?.(this, h);
    this.seen = t;
    if (w.coin) {
      const u = w.end === null ? 0 : Math.min(1, Math.max(0, (t - w.end) / 0.9));
      this.tossed = u < 1 ? { id: w.coin.id, at: o.subarray(COIN, COIN + 7), back: u * u * (3 - 2 * u) } : null;
    }
    this.pieces(w, o, k0, t);
    if (k >= 1) {
      this.whole(false);
      return;
    }
    this.busy = true;
    this.down = w.end === null;
    // Bring the rider's joints, and then the bike, from where they fell to where they ride on. A hop in between.
    const g = this.group,
      fq = new THREE.Quaternion().copy(g.quaternion),
      fp = g.position.clone(),
      hop = Math.sin(k0 * Math.PI) * 0.11;
    const base = this.flop(o, k);
    base.y += hop;
    const T = Rider.land!.track,
      hx = base.x,
      hy = base.y,
      hz = base.z,
      l = T.locate(hx, hz, p.s !== undefined ? T.locate(p.x, p.z, p.s).s : this.near(hx, hz)),
      gy = T.height(l.s, l.d),
      ax = hx,
      ay = gy,
      az = hz;
    g.position.set(ax, ay, az);
    g.rotation.set(0, 0, 0, 'YZX');
    for (const n in this.bone) {
      const e = this.bone[n].elements;
      e[12] -= ax;
      e[13] -= ay - hop;
      e[14] -= az;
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
    back(this.wheels[1], w.off.front);
    back(this.wheels[0], w.off.rear);
    back(this.bars, w.off.bars);
    back(this.front, w.off.bars);
    this.lid.visible = w.lidAt === null || t < w.lidAt || k0 > 0.7;
    this.lid.matrix.copy(this.bone.head);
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
  private pieces(w: Wreck, o: Float32Array, k: number, t: number) {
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
    this.loose.visible = this.group.visible && (w.off.front || w.off.rear || w.off.bars || w.off.lid);
    for (const n of BITS) {
      const m = this.bits[n];
      if (!m) continue;
      m.visible =
        w.off[n] && (n !== 'lid' || (w.lidAt !== null && t >= w.lidAt)) && (n === 'front' || n === 'rear' || k < 0.7);
      const i = N * 3 + BITS.indexOf(n) * 7;
      m.position.set(o[i], o[i + 1], o[i + 2]);
      m.quaternion.set(o[i + 3], o[i + 4], o[i + 5], o[i + 6]).normalize();
    }
    this.spare!.visible = w.off.front;
    if (!w.off.front) return;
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
    return this.loose?.visible && this.bits.front?.visible ? this.bits.front.position : null;
  }
  /**
   * Put the skeleton where the fallen body is, in world space; `k` of the way back to the riding pose, limb by limb from the hips out
   * so that nothing comes apart on the way. Returns the middle of the hips.
   */
  private flop(o: Float32Array, k: number) {
    const J = people!.joints,
      B = this.bone,
      root = this.group.matrix,
      q = new THREE.Quaternion(),
      one = V(1, 1, 1);
    const part = (n: Part) => {
      const i = BODY + PARTS.indexOf(n) * 7;
      return {
        p: V(o[i], o[i + 1], o[i + 2]),
        q: new THREE.Quaternion(o[i + 3], o[i + 4], o[i + 5], o[i + 6]).normalize(),
      };
    };
    const turned = {} as Record<string, THREE.Quaternion>,
      rode = {} as Record<string, THREE.Matrix4>;
    for (const n in B) {
      rode[n] = M().multiplyMatrices(root, B[n]);
      turned[n] = new THREE.Quaternion().setFromRotationMatrix(rode[n]);
    }
    /** Set bone `n` to turn `w`, with its rest-space point `j` at `to`. */
    const put = (n: string, w: THREE.Quaternion, j: V, to: V) =>
      B[n].compose(to.clone().sub(j.clone().applyQuaternion(w)), w, one);
    const spot = (n: Part, j: V) => {
      const a = part(n);
      return j.clone().applyQuaternion(a.q).add(a.p).lerp(j.clone().applyMatrix4(rode[n]), k);
    };
    const w = {} as Record<Part, THREE.Quaternion>;
    for (const n of PARTS) w[n] = part(n).q.slerp(turned[n], k);
    const half = (a: Part, b: Part, own: string) => q.copy(w[a]).slerp(w[b], 0.5).slerp(turned[own], k).clone(),
      mid = J.thighL.clone().add(J.thighR).multiplyScalar(0.5),
      hips = spot('hips', mid);
    put('hips', w.hips, mid, hips);
    const waist = spot('chest', J.chest);
    put('spine', half('hips', 'chest', 'spine'), J.chest, waist);
    put('chest', w.chest, J.chest, waist);
    put('neck', half('chest', 'head', 'neck'), J.neck, J.neck.clone().applyMatrix4(B.chest));
    put('head', w.head, J.head, spot('head', J.head));
    for (const s of ['L', 'R'] as const) {
      const on = (n: string, from: string, turn: THREE.Quaternion) =>
        put(n + s, turn, J[n + s], J[n + s].clone().applyMatrix4(B[from]));
      on('arm', 'chest', w[`arm${s}`]);
      on('fore', 'arm' + s, w[`fore${s}`]);
      on('hand', 'fore' + s, w[`fore${s}`].clone().slerp(turned['hand' + s], k));
      on('thigh', 'hips', w[`thigh${s}`]);
      on('shin', 'thigh' + s, w[`shin${s}`]);
      on('foot', 'shin' + s, w[`foot${s}`]);
    }
    return hips;
  }
}
