// Cheap effects: specks of dust in the sun, kicked-up dirt and petals, dust clouds, tyre marks. Four draw calls in all.
import * as THREE from 'three';
import { flatMat, mat } from './world/material.ts';
import { plain } from './world/geo.ts';

const LINES = 70,
  BITS = 90,
  MARKS = 220,
  PUFFS = 48;
/** Dust: soft round clouds that face the camera, grow and thin out. */
export function puffMat() {
  const N = 32,
    px = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    const a = (((i % N) + 0.5) / N) * 2 - 1,
      b = ((Math.floor(i / N) + 0.5) / N) * 2 - 1,
      r = Math.max(0, 1 - Math.hypot(a, b));
    px.set([255, 255, 255, 255 * r * r * (3 - 2 * r)], i * 4);
  }
  const tex = new THREE.DataTexture(px, N, N);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  const pm = flatMat({ map: tex, color: '#d8c4a6', opacity: 0.55, double: true });
  pm.vertexShader = pm.vertexShader
    .replace('varying vec2 vUv;', 'varying vec2 vUv; attribute float aFade; varying float vFade;')
    .replace('vUv = uv;', 'vUv = uv; vFade = aFade;');
  pm.fragmentShader = pm.fragmentShader
    .replace('varying vec2 vUv;', 'varying vec2 vUv; varying float vFade;')
    .replace(/\}\s*$/, 'gl_FragColor.a *= vFade; }');
  pm.depthWrite = false;
  return pm;
}
export class Fx {
  private lines: THREE.InstancedMesh;
  private lineMat: THREE.ShaderMaterial;
  private lineOp = 0;
  private seeds = new Float32Array(LINES * 3);
  private bits: THREE.InstancedMesh;
  private bp = new Float32Array(BITS * 8);
  private bi = 0;
  private marks: THREE.InstancedMesh;
  private mi = 0;
  private puffs: THREE.InstancedMesh;
  private pp = new Float32Array(PUFFS * 8);
  private pi = 0;
  private fade = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS), 1);
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private e = new THREE.Euler();
  private c = new THREE.Color();
  private u = new THREE.Vector3();
  private f = new THREE.Vector3();
  private r = new THREE.Vector3();
  lineShare = 1;
  /** In the snow everything that dust did is powder, and tyres leave a pressed line instead of black rubber. */
  set winter(on: boolean) {
    const c = (o: THREE.InstancedMesh) => (o.material as THREE.ShaderMaterial).uniforms;
    c(this.puffs).uC.value.set(on ? '#eef3fa' : '#d8c4a6');
    c(this.marks).uC.value.set(on ? '#79828f' : '#0d0a08');
    c(this.marks).uOpacity.value = on ? 0.5 : 0.38;
  }
  constructor(scene: THREE.Object3D) {
    this.lineMat = flatMat({ color: '#fff3dc', opacity: 0, double: true });
    this.lines = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), this.lineMat, LINES);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 5;
    this.lines.visible = false;
    for (let i = 0; i < LINES * 3; i++) this.seeds[i] = Math.random();
    const g = plain(new THREE.TetrahedronGeometry(1), 0.9);
    this.bits = new THREE.InstancedMesh(g, mat(), BITS);
    this.bits.frustumCulled = false;
    for (let i = 0; i < BITS; i++) this.bits.setColorAt(i, this.c.set('#fff'));
    const k = new THREE.PlaneGeometry(1, 1);
    k.rotateX(-Math.PI / 2);
    this.marks = new THREE.InstancedMesh(k, flatMat({ color: '#0d0a08', opacity: 0.38, offset: -5 }), MARKS);
    this.marks.count = 0;
    this.marks.frustumCulled = false;
    this.marks.renderOrder = 1;
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < MARKS; i++) this.marks.setMatrixAt(i, this.m);
    for (let i = 0; i < BITS; i++) this.bits.setMatrixAt(i, this.m);
    const pg = new THREE.PlaneGeometry(1, 1);
    pg.setAttribute('aFade', this.fade);
    this.puffs = new THREE.InstancedMesh(pg, puffMat(), PUFFS);
    this.puffs.frustumCulled = false;
    this.puffs.renderOrder = 4;
    this.puffs.visible = false;
    scene.add(this.lines, this.bits, this.marks, this.puffs);
  }
  /** A cloud of dust from a skidding or landing tyre. */
  puff(x: number, y: number, z: number, n: number, vx: number, vz: number, size = 1) {
    const R = Math.random;
    for (let i = 0; i < n; i++)
      this.pp.set(
        [
          x + (R() - 0.5) * 0.25,
          y + 0.1,
          z + (R() - 0.5) * 0.25,
          vx * 0.78 + (R() - 0.5) * 1.3 * size,
          0.25 + R() * 0.5,
          vz * 0.78 + (R() - 0.5) * 1.3 * size,
          1,
          (0.5 + R() * 0.5) * size,
        ],
        (this.pi++ % PUFFS) * 8,
      );
  }
  burst(
    kind: 'dust' | 'leaves' | 'crown' | 'crash' | 'confetti' | 'paper' | 'sparks' | 'lunch' | 'gold',
    x: number,
    y: number,
    z: number,
    n: number,
    vx = 0,
    vz = 0,
  ) {
    const pal = {
        dust: ['#cdbfae', '#b8a896', '#d9cebf'],
        leaves: ['#3f5a2a', '#c9698c', '#57743a', '#d98aa6'],
        crown: ['#3f5a2a', '#57743a', '#6b7f3e', '#4d4a26'],
        crash: ['#c9bdaf', '#b0523f', '#e8d9c4', '#6d6a66'],
        sparks: ['#ffd9a0', '#ffb45a', '#fff0cf'],
        lunch: ['#e8c48e', '#4f8a35', '#c8402b', '#d9dcdf', '#f3ead6', '#b58a5a', '#e0a93a'],
        gold: ['#f2c14e', '#d9a441', '#ffe39a', '#c98f2c'],
        paper: ['#f3f1ea', '#ffffff', '#b58a5a', '#e7ecf5'],
        confetti: ['#e2523c', '#f0b23a', '#3c78b4', '#f4efe4', '#4a9a78'],
      }[kind],
      up =
        kind === 'confetti'
          ? 7
          : kind === 'sparks'
            ? 2.6
            : kind === 'crash' || kind === 'paper'
              ? 3.4
              : kind === 'lunch' || kind === 'gold'
                ? 5
                : 1.7,
      sp = kind === 'confetti' ? 5 : 2.2;
    for (let i = 0; i < n; i++) {
      const k = this.bi++ % BITS,
        o = k * 8,
        R = Math.random;
      this.bp.set(
        [
          x + (R() - 0.5) * 0.4,
          y + 0.12,
          z + (R() - 0.5) * 0.4,
          vx * 0.35 + (R() - 0.5) * sp,
          R() * up + 0.4,
          vz * 0.35 + (R() - 0.5) * sp,
          0.55 + R() * 0.6,
          kind === 'dust' ? 0.075 : kind === 'sparks' ? 0.022 : 0.06,
        ],
        o,
      );
      this.bits.setColorAt(k, this.c.set(pal[i % pal.length]));
    }
    if (this.bits.instanceColor) this.bits.instanceColor.needsUpdate = true;
  }
  private lastMark = new THREE.Vector3();
  private marking = false;
  lift() {
    this.marking = false;
  }
  mark(x: number, y: number, z: number) {
    const p = this.lastMark,
      dx = x - p.x,
      dy = y - p.y,
      dz = z - p.z,
      len = Math.hypot(dx, dy, dz);
    if (!this.marking || len > 2) {
      p.set(x, y, z);
      this.marking = true;
      return;
    }
    if (len < 0.09) return;
    this.q.setFromEuler(this.e.set(0, -Math.atan2(dz, dx), Math.atan2(dy, Math.hypot(dx, dz)), 'YZX'));
    this.marks.setMatrixAt(
      this.mi++ % MARKS,
      this.m.compose(this.p.set(x - dx / 2, y - dy / 2 + 0.023, z - dz / 2), this.q, this.s.set(len + 0.012, 1, 0.064)),
    );
    this.marks.count = Math.min(this.mi, MARKS);
    this.marks.instanceMatrix.needsUpdate = true;
    p.set(x, y, z);
  }
  clear() {
    this.lift();
    this.mi = this.marks.count = 0;
    this.bp.fill(0);
    this.pp.fill(0);
  }

  update(dt: number, cam: THREE.PerspectiveCamera, travel: number, speed: number, boost: number, on: boolean) {
    const op = on ? 0.42 + (boost > 0 ? 0.12 : 0) : 0;
    this.lineOp += (op - this.lineOp) * Math.min(1, dt * 6);
    this.lineMat.uniforms.uOpacity.value = this.lineOp;
    this.lines.visible = this.lineOp > 0.01;
    this.lines.count = Math.round(LINES * this.lineShare);
    if (this.lines.visible) {
      const f = this.f.set(Math.cos(travel), -0.12, Math.sin(travel)).normalize(),
        r = this.r.set(-f.z, 0, f.x).normalize(),
        u = this.u.crossVectors(r, f).normalize();
      if (u.y < 0) u.negate();
      for (let i = 0; i < this.lines.count; i++) {
        const o = i * 3;
        this.seeds[o + 2] -= (dt * (speed + 0.3)) / 16;
        if (this.seeds[o + 2] < 0) {
          this.seeds[o + 2] += 1;
          this.seeds[o] = Math.random();
          this.seeds[o + 1] = Math.random();
        }
        const a = this.seeds[o] * Math.PI * 2,
          rad = 0.55 + this.seeds[o + 1] * 4.2,
          z = this.seeds[o + 2] * 16 + 0.6,
          len = 0.007 + speed * 0.011, // the streak a speck leaves while the shutter is open
          ca = Math.cos(a),
          sa = Math.sin(a) * 0.8;
        // Basis: x along travel, y tangential (thin), so each streak faces the axis you look down.
        const px = cam.position.x + f.x * z + (r.x * ca + u.x * sa) * rad,
          py = cam.position.y + f.y * z + (r.y * ca + u.y * sa) * rad,
          pz = cam.position.z + f.z * z + (r.z * ca + u.z * sa) * rad,
          w = 0.003 + 0.005 * this.seeds[o + 1] * ((i % 7) / 7),
          tx = -r.x * sa + u.x * ca,
          ty = -r.y * sa + u.y * ca,
          tz = -r.z * sa + u.z * ca;
        this.m.set(f.x * len, tx * w, 0, px, f.y * len, ty * w, 0, py, f.z * len, tz * w, 0, pz, 0, 0, 0, 1);
        this.lines.setMatrixAt(i, this.m);
      }
      this.lines.instanceMatrix.needsUpdate = true;
    }
    for (let i = 0; i < BITS; i++) {
      const o = i * 8,
        b = this.bp;
      if (b[o + 6] <= 0) {
        if (b[o + 7]) {
          this.m.makeScale(0, 0, 0);
          this.bits.setMatrixAt(i, this.m);
          b[o + 7] = 0;
        }
        continue;
      }
      b[o + 6] -= dt;
      b[o + 4] -= 7 * dt;
      b[o] += b[o + 3] * dt;
      b[o + 1] += b[o + 4] * dt;
      b[o + 2] += b[o + 5] * dt;
      const s = b[o + 7] * Math.min(1, b[o + 6] * 3);
      this.q.setFromEuler(this.e.set(i + b[o + 6] * 7, i * 2, b[o + 6] * 5));
      this.bits.setMatrixAt(i, this.m.compose(this.p.set(b[o], b[o + 1], b[o + 2]), this.q, this.s.set(s, s, s)));
    }
    this.bits.instanceMatrix.needsUpdate = true;
    let any = false;
    for (let i = 0; i < PUFFS; i++) {
      const o = i * 8,
        b = this.pp;
      if (b[o + 6] <= 0) {
        this.fade.setX(i, 0);
        this.m.makeScale(0, 0, 0);
        this.puffs.setMatrixAt(i, this.m);
        continue;
      }
      any = true;
      b[o + 6] -= dt * 1.25;
      const drag = 1 - Math.min(1, dt * 1.5);
      b[o + 3] *= drag;
      b[o + 5] *= drag;
      b[o] += b[o + 3] * dt;
      b[o + 1] += b[o + 4] * dt;
      b[o + 2] += b[o + 5] * dt;
      const life = Math.max(0, b[o + 6]),
        s = b[o + 7] * (0.6 + 1.5 * (1 - life));
      this.fade.setX(i, life * Math.min(1, (1 - life) * 8));
      this.puffs.setMatrixAt(
        i,
        this.m.compose(this.p.set(b[o], b[o + 1] + s * 0.25, b[o + 2]), cam.quaternion, this.s.set(s, s, s)),
      );
    }
    this.puffs.visible = any;
    this.puffs.instanceMatrix.needsUpdate = this.fade.needsUpdate = true;
  }
}
