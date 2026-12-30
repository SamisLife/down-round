// A parked car with its alarm going: every lamp on it flashes with the horn. The lit glass is the car's own lamps, cut from the
// same skin, with a glow round each corner and a pool of light on the road. One draw call.
import * as THREE from 'three';
import { carGeometry } from './cars.ts';
import { shared } from './material.ts';

const AMBER = [1, 0.4, 0.03],
  WHITE = [1, 0.86, 0.62],
  RED = [0.42, 0.016, 0.007];
/** One honk and one gap, seconds, how long the car takes to notice, and how long it goes on. */
const BEAT = 0.82,
  ON = 0.44,
  WAKE = 0.3,
  LAST = BEAT * 13;
/** `t` seconds after the knock: is the relay closed, and how bright are the bulbs? A filament takes a moment to heat, and longer to cool. */
export function flasher(t: number): { on: boolean; lit: number } {
  const u = t - WAKE;
  if (u < 0 || u >= LAST) return { on: false, lit: 0 };
  const k = u % BEAT,
    on = k < ON;
  return { on, lit: on ? 1 - Math.exp(-k / 0.035) : Math.exp(-(k - ON) / 0.06) };
}

/** Corner glows and road pools, shared by every kind of car: where, which way it faces, colour, size. */
const GLOWS: [at: number[], out: number[], color: number[], size: number][] = [
    [[0.62, 0.68, -2.2], [0.25, 0, -1], WHITE, 0.62],
    [[-0.62, 0.68, -2.2], [-0.25, 0, -1], WHITE, 0.62],
    [[0.8, 0.68, -2.02], [0.9, 0, -0.45], AMBER, 0.5],
    [[-0.8, 0.68, -2.02], [-0.9, 0, -0.45], AMBER, 0.5],
    [[0.7, 0.78, 2.2], [0.5, 0, 0.9], RED, 0.55],
    [[-0.7, 0.78, 2.2], [-0.5, 0, 0.9], RED, 0.55],
  ],
  POOLS: [x: number, z: number, w: number, l: number, color: number[], k: number][] = [
    [0, -3.5, 1.7, 1.9, WHITE, 0.3],
    [1.25, -2.2, 1.1, 1.1, AMBER, 0.34],
    [-1.25, -2.2, 1.1, 1.1, AMBER, 0.34],
    [0, 3.1, 1.5, 1.2, RED, 0.3],
  ];
function build(kind: number) {
  const g = carGeometry(kind, false, true),
    p = g.getAttribute('position').array,
    c = g.getAttribute('color').array,
    P = [...p],
    I = [...g.index!.array],
    C: number[] = [],
    K: number[] = [], // corner across, corner up, and what it is: 0 glass, 1 glow, 2 light on the road
    N: number[] = [];
  for (let i = 0; i < p.length; i += 3) {
    const back = p[i + 2] > 0,
      pale = back && c[i] > 20000 && c[i + 1] > 20000; // the clear window in the middle of a tail lamp
    C.push(...(back ? (pale ? AMBER : RED) : Math.abs(p[i]) > 0.66 || p[i + 2] > -2.12 ? AMBER : WHITE));
    K.push(0, 0, 0);
    N.push(0, 0, 0);
  }
  const quad = (v: number[][], col: number[], n: number[], what: number, size: number) => {
    const s = P.length / 3;
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].forEach(([a, b], i) => {
      P.push(...v[i]);
      C.push(...col.map((q) => q * size));
      K.push(a, b, what);
      N.push(...n);
    });
    I.push(s, s + 1, s + 2, s, s + 2, s + 3);
  };
  for (const [at, out, col, r] of GLOWS) quad([at, at, at, at], col, out, 1, r);
  for (const [x, z, w, l, col, k] of POOLS)
    quad(
      [
        [x - w, 0.03, z + l],
        [x + w, 0.03, z + l],
        [x + w, 0.03, z - l],
        [x - w, 0.03, z - l],
      ],
      col,
      [0, 1, 0],
      2,
      k,
    );
  const o = new THREE.BufferGeometry(),
    set = (n: string, a: number[]) => o.setAttribute(n, new THREE.Float32BufferAttribute(a, 3));
  set('position', P);
  set('aC', C);
  set('aK', K);
  set('aN', N);
  o.setIndex(I);
  g.dispose();
  return o;
}

export class Hazards {
  readonly o: THREE.Mesh;
  /** Whether the horn is sounding, and where the car stands. */
  on = false;
  readonly at = new THREE.Vector3();
  private kinds: THREE.BufferGeometry[] = [];
  private m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -6,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    uniforms: { uFilm: shared.uFilm, uNight: shared.uNight, uLit: { value: 0 } },
    vertexShader: `attribute vec3 aC, aK, aN; varying vec3 vC, vK; varying float vA;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vC = aC; vK = aK; vA = 1.0;
  if (aK.z == 1.0) { vec3 v = normalize(cameraPosition - w.xyz), n = normalize(mat3(modelMatrix) * aN); vA = smoothstep(-0.15, 0.6, dot(n, v)); w.xyz += v * 0.12;
    vec4 e = viewMatrix * w; e.xy += aK.xy * (0.34 + 0.012 * length(cameraPosition - w.xyz)); gl_Position = projectionMatrix * e; }
  else gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying vec3 vC, vK; varying float vA; uniform float uLit, uFilm, uNight;
void main() { vec3 k; float a = 0.0, r = length(vK.xy);
  if (vK.z < 0.5) { k = vC * 2.6 + 0.02; a = uLit; }
  else { float f = max(0.0, 1.0 - r); k = vC * uLit * vA * (vK.z < 1.5 ? 0.30 * f * f + 0.9 * pow(f, 6.0) : f * f) * mix(0.32, 1.0, uNight); }
  if (uFilm > 0.5) k = sqrt(k / (1.0 + k)); else k = min(k, vec3(1.0)); if (vK.z < 0.5) k *= a;
  gl_FragColor = vec4(k, a); }`,
  });
  constructor() {
    this.o = new THREE.Mesh(new THREE.BufferGeometry(), this.m);
    this.o.name = 'alarm';
    this.o.matrixAutoUpdate = this.o.matrixWorldAutoUpdate = false;
    this.o.frustumCulled = false;
    this.o.renderOrder = 4;
    this.o.visible = false;
  }
  off() {
    this.on = this.o.visible = false;
  }
  /** The lamps of this car, `t` seconds after it was hit. */
  show(kind: number, m: THREE.Matrix4, t: number) {
    const f = flasher(t);
    this.on = f.on;
    this.at.setFromMatrixPosition(m);
    this.m.uniforms.uLit.value = f.lit;
    this.o.visible = f.lit > 0.01;
    if (!this.o.visible) return;
    this.o.geometry = this.kinds[kind] ??= build(kind);
    this.o.matrix.copy(m);
    this.o.matrixWorld.copy(m);
  }
}
