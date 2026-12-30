// Crypto winter: flakes in a box that travels with the camera. One draw call, all of the falling done by the graphics chip.
import * as THREE from 'three';
import { shared } from './material.ts';

const N = 7600,
  BOX = [30, 15, 30];
/** How long the shutter stays open: a flake you ride past at speed is a short streak, not a dot. */
const SHUTTER = 1 / 260;
export class Snow {
  readonly o: THREE.Mesh;
  private g = new THREE.InstancedBufferGeometry();
  private m: THREE.ShaderMaterial;
  private was = new THREE.Vector3();
  constructor() {
    const p = new Float32Array(N * 4);
    for (let i = 0; i < p.length; i++) p[i] = Math.random();
    this.g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.g.setIndex([0, 1, 2, 0, 2, 3]);
    this.g.setAttribute('aF', new THREE.InstancedBufferAttribute(p, 4));
    this.g.instanceCount = N;
    this.m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uSeen: shared.uSeen,
        uTagZ: shared.uTagZ,
        uRoom: shared.uRoom,
        uNight: shared.uNight,
        uT: { value: 0 },
        uPx: { value: 1 },
        uV: { value: new THREE.Vector3() },
      },
      // Most flakes are specks; a few are fat clumps. Each drifts, rocks and tumbles at its own rate, and gusts carry them all together.
      vertexShader: `attribute vec4 aF; uniform mat4 uRoom; uniform float uT, uPx; uniform vec3 uV; varying vec2 vQ; varying float vA, vL, vK;
void main() { vec3 B = vec3(${BOX.map((v) => v.toFixed(1)).join()}); float k = aF.w, big = k * k * k * k, gust = sin(uT * 0.37) + 0.6 * sin(uT * 0.83 + 1.0), a = uT * (1.1 + 1.7 * fract(k * 57.0)) + k * 60.0;
  vec3 fall = vec3(1.1 + 0.45 * gust, -(1.05 + 0.75 * fract(k * 13.0) + 0.5 * big), 0.45 + 0.25 * gust);
  vec3 q = aF.xyz * B + vec3(1.1 * uT - 1.216 * cos(uT * 0.37) - 0.325 * cos(uT * 0.83 + 1.0), fall.y * uT, 0.45 * uT) + vec3(sin(a), 0.25 * sin(a * 2.0), cos(a * 0.9)) * (0.10 + 0.12 * fract(k * 31.0));
  vec3 w = cameraPosition + mod(q - cameraPosition, B) - B * 0.5, h = abs((uRoom * vec4(w, 1.0)).xyz), v = (fall - uV) * ${SHUTTER.toFixed(5)};
  vec4 c0 = viewMatrix * vec4(w, 1.0), c1 = viewMatrix * vec4(w + v, 1.0); float z = -c0.z; if (z < 0.35 || -c1.z < 0.25 || max(h.x, max(h.y, h.z)) < 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // Work in the plane of the flake: across it, and along the way it moves while the shutter is open.
  vec2 s0 = c0.xy / z, s1 = c1.xy / -c1.z, d = s1 - s0; float px = 1.0 / uPx, r = (0.0046 + 0.0050 * fract(k * 7.7) + 0.0100 * big) / z, L = min(length(d), 0.09), R = max(r, px * 0.62) + 0.0045 * (1.0 - smoothstep(0.4, 1.6, z));
  vec2 t = L > 1e-5 ? d / max(length(d), 1e-6) : vec2(1.0, 0.0), n = vec2(-t.y, t.x), o = t * position.x * (R + 0.5 * L) + n * position.y * R;
  vQ = vec2(position.x * (1.0 + 0.5 * L / R), position.y); vL = 0.5 * L / R; vK = k;
  // A flake thinner than a pixel, spread along a streak, or out of focus right in front of the lens is that much fainter.
  vA = min(1.0, (r * r) / (R * R) * 1.5) * (1.0 / (1.0 + 0.30 * L / R)) * 1.4 * smoothstep(0.35, 0.8, z) * (1.0 - smoothstep(10.5, 14.5, length(c0.xyz)));
  gl_Position = projectionMatrix * vec4((s0 + 0.5 * d * min(1.0, L / max(length(d), 1e-6)) + o) * z, -z, 1.0); }`,
      // Drawn on the finished picture: the smoothing between frames would wipe out anything so small and quick.
      fragmentShader: `varying vec2 vQ; varying float vA, vL, vK; uniform float uNight; uniform highp sampler2D uSeen; uniform vec2 uTagZ;
void main() { if (uTagZ.x > 0.0 && texture2D(uSeen, gl_FragCoord.xy * uTagZ).r < gl_FragCoord.z) discard;
  vec2 q = vec2(max(0.0, abs(vQ.x) - vL), vQ.y); float an = atan(q.y, q.x + 1e-5), d = length(q) * (1.0 + 0.10 * sin(an * 3.0 + vK * 40.0)), a = vA * (1.0 - smoothstep(0.30, 1.0, d)); if (a < 0.004) discard;
  gl_FragColor = vec4(uNight > 0.5 ? vec3(0.62, 0.66, 0.74) : vec3(0.95, 0.965, 0.985), min(a, 0.92)); }`,
    });
    this.o = new THREE.Mesh(this.g, this.m);
    this.o.frustumCulled = false;
    this.o.renderOrder = 5;
    this.o.layers.set(3);
    this.o.visible = false;
  }
  quality(t: 0 | 1 | 2) {
    this.g.instanceCount = [1800, 4400, N][t];
  }
  update(time: number, dt: number, cam: THREE.PerspectiveCamera, height: number) {
    if (!this.o.visible) return;
    const v = this.m.uniforms.uV.value as THREE.Vector3;
    if (dt > 0.001) v.subVectors(cam.position, this.was).multiplyScalar(1 / dt);
    if (v.length() > 45) v.set(0, 0, 0); // the camera has jumped, not flown
    this.was.copy(cam.position);
    this.m.uniforms.uT.value = time;
    this.m.uniforms.uPx.value = height / 2 / Math.tan((cam.fov * Math.PI) / 360);
  }
}
