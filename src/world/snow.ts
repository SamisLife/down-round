// Crypto winter: flakes in a box that travels with the camera. One draw call, all of the falling done by the graphics chip.
import * as THREE from 'three';
import { UNFILM, shared } from './material.ts';

export class Snow {
  readonly o: THREE.Points;
  private m: THREE.ShaderMaterial;
  constructor() {
    const N = 2600,
      p = new Float32Array(N * 3),
      g = new THREE.BufferGeometry();
    for (let i = 0; i < p.length; i++) p[i] = Math.random();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uFilm: shared.uFilm,
        uWB: shared.uWB,
        uEye: shared.uEye,
        uRoom: shared.uRoom,
        uT: { value: 0 },
        uPx: { value: 1 },
      },
      vertexShader:
        'uniform mat4 uRoom; uniform float uT, uPx; varying float vA; void main(){ vec3 B = vec3(34.0, 16.0, 34.0), q = position * B; float k = fract(position.x * 91.7 + position.y * 37.3); q += vec3(0.9 * uT + 0.5 * sin(uT * 1.3 + k * 40.0), -(1.5 + k) * uT, 0.5 * uT + 0.5 * cos(uT * 1.1 + k * 31.0)); vec3 w = cameraPosition + mod(q - cameraPosition, B) - B * 0.5, h = abs((uRoom * vec4(w, 1.0)).xyz); vec4 v = viewMatrix * vec4(w, 1.0); gl_Position = projectionMatrix * v; float z = max(0.6, -v.z); gl_PointSize = clamp(uPx * (0.030 + 0.030 * k) / z, 1.5, 26.0); vA = max(h.x, max(h.y, h.z)) < 1.0 ? 0.0 : smoothstep(0.7, 1.8, z) * (1.0 - smoothstep(12.0, 17.0, z)); if (vA <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }',
      fragmentShader: `${UNFILM}varying float vA; uniform float uFilm; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0, a = vA * (1.0 - smoothstep(0.35, 1.0, d)); vec3 k = vec3(0.97, 0.98, 1.0); if (uFilm > 0.5) { k = pow(k, vec3(2.2)) * 1.6; k = sqrt(k / (1.0 + k)); } gl_FragColor = vec4(k, a * 0.92); }`,
    });
    this.o = new THREE.Points(g, this.m);
    this.o.frustumCulled = false;
    this.o.renderOrder = 5;
    this.o.visible = false;
  }
  quality(t: 0 | 1 | 2) {
    this.o.geometry.setDrawRange(0, [900, 1700, 2600][t]);
  }
  update(time: number, cam: THREE.PerspectiveCamera, height: number) {
    if (!this.o.visible) return;
    this.m.uniforms.uT.value = time;
    this.m.uniforms.uPx.value = height / Math.tan((cam.fov * Math.PI) / 360);
  }
}
