// Tyre tracks in the snow. Every bike presses one unbroken line from the start to wherever it is now, and it stays for the whole run: snow does not close up again.
import * as THREE from 'three';
import { flatMat } from './world/material.ts';

/** A new piece of line every so many metres. */
const STEP = 0.42,
  ROOM = 6000; // three riders, all the way down
export class Tracks {
  readonly o: THREE.Mesh;
  private g = new THREE.InstancedBufferGeometry();
  private from = new THREE.InstancedBufferAttribute(new Float32Array(ROOM * 4), 4); // where a piece starts, and when it was pressed
  private to = new THREE.InstancedBufferAttribute(new Float32Array(ROOM * 3), 3);
  private n = 0;
  /** The piece each bike is drawing at the moment, or -1 while its wheels are off the snow. */
  private live: number[] = [];
  private m: THREE.ShaderMaterial;
  constructor() {
    this.g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    this.g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    this.g.setIndex([0, 1, 2, 0, 2, 3]);
    this.from.setUsage(THREE.DynamicDrawUsage);
    this.to.setUsage(THREE.DynamicDrawUsage);
    this.g.setAttribute('aA', this.from);
    this.g.setAttribute('aB', this.to);
    this.g.instanceCount = 0;
    const m = (this.m = flatMat({ offset: -5, double: true }));
    Object.assign(m.uniforms, { uNow: { value: 0 }, uTall: { value: 1 } });
    // Far away a tyre's width is less than a dot on the screen and would blink on and off, so there it is drawn a dot wide and that much fainter.
    m.vertexShader = `varying vec2 vUv; varying vec3 vP; varying float vK; varying vec2 vL; attribute vec4 aA; attribute vec3 aB; uniform float uNow, uTall; uniform vec3 uSun;
void main() { vUv = uv; vec3 a = aA.xyz, d = aB - a; float l = length(d.xz); vec3 p = mix(a, aB, position.x), n = l > 1e-4 ? vec3(-d.z, 0.0, d.x) / l : vec3(0.0);
  float z = (projectionMatrix * viewMatrix * vec4(p, 1.0)).w, w = 0.042, dot_ = 1.5 * z / (projectionMatrix[1][1] * uTall), r = max(w, dot_); vK = w / r; if (aA.w > uNow || l < 1e-4) r = 0.0;
  vL = vec2(dot(p.xz, l > 1e-4 ? d.xz / l : vec2(1.0, 0.0)), sign(dot(n, uSun)));
  vP = p + n * position.y * r; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`;
    // A groove in the snow: it only takes light away, most along the wall nearest the sun, with the knobs of the tyre across the bottom. On bare wet road that leaves next to nothing, as it should.
    m.fragmentShader = m.fragmentShader
      .replace('varying vec2 vUv;', 'varying vec2 vUv; varying float vK; varying vec2 vL;')
      .replace(
        /\}\s*$/,
        `float y = vUv.y * 2.0 - 1.0, near = smoothstep(0.35, 0.9, vK), knob = smoothstep(-0.2, 0.5, sin(vL.x * 105.0 + abs(y) * 2.6)) * (1.0 - smoothstep(0.45, 0.7, abs(y))),
  wall = smoothstep(0.25, 0.75, y * vL.y) * (1.0 - smoothstep(0.8, 1.0, abs(y))), deep = mix(0.62, (1.0 - smoothstep(0.62, 1.0, abs(y))) * (0.62 + 0.3 * knob) + 0.45 * wall, near);
  deep *= vK * (1.0 - fogAt(distance(vP, cameraPosition))); gl_FragColor = vec4(1.0 - deep * vec3(0.31, 0.27, 0.21), 1.0); }`,
      );
    m.blending = THREE.CustomBlending;
    m.blendSrc = THREE.DstColorFactor;
    m.blendDst = THREE.ZeroFactor;
    m.blendSrcAlpha = THREE.ZeroFactor; // the picture's spare channel says what moves: hands off
    m.blendDstAlpha = THREE.OneFactor;
    this.o = new THREE.Mesh(this.g, m);
    this.o.frustumCulled = false;
    this.o.renderOrder = 1;
    this.o.visible = false;
  }
  /** Bike `i` has its back wheel here. */
  press(i: number, x: number, y: number, z: number, t: number) {
    let k = this.live[i] ?? -1;
    if (k < 0) k = this.next(i, x, y, z, t);
    this.to.setXYZ(k, x, y, z);
    this.to.addUpdateRange(k * 3, 3);
    this.to.needsUpdate = true;
    if (Math.hypot(x - this.from.getX(k), z - this.from.getZ(k)) > STEP) this.next(i, x, y, z, t);
  }
  /** Bike `i` is in the air, or lies down. */
  lift(i: number) {
    this.live[i] = -1;
  }
  private next(i: number, x: number, y: number, z: number, t: number) {
    const k = this.n++ % ROOM;
    this.live[i] = k;
    this.from.setXYZW(k, x, y, z, t);
    this.to.setXYZ(k, x, y, z);
    for (const a of [this.from, this.to]) {
      a.addUpdateRange(k * a.itemSize, a.itemSize);
      a.needsUpdate = true;
    }
    this.g.instanceCount = Math.min(this.n, ROOM);
    return k;
  }
  /** Shows what had been pressed by `t` seconds into the run, so the film of it lays the same lines again. */
  show(t: number, height: number) {
    this.m.uniforms.uNow.value = t;
    this.m.uniforms.uTall.value = height;
  }
  clear() {
    this.n = this.g.instanceCount = 0;
    this.live = [];
  }
}
