// What a down market looks like: rain, lightning, water over the road, the ground splitting, and asteroids. The rules are in shared/storm.ts.
// As everywhere else what moves is a function of ride time, so a replay shows what you saw.
import * as THREE from 'three';
import type { Track } from '../../shared/track.ts';
import { DRY, METEOR, QUAKE, SOUND, blow, type Crack, type Flood, type Meteor } from '../../shared/storm.ts';
import { COMMON, defs, mat, shared } from './material.ts';
import { plain } from './geo.ts';

const N = 5200,
  BOX = [22, 12, 22],
  SPARKS = 420,
  HALF = 3.1; // metres from the middle of a landing place to the edge of what is drawn of it
const clamp = THREE.MathUtils.clamp,
  hash = (n: number) => {
    const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
    return x - Math.floor(x);
  };
/** Light laid over what is there already, and the picture's own bookkeeping left alone. */
const LAID = {
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
} as const;
const SEEN = `uniform highp sampler2D uSeen; uniform vec2 uTagZ;
void hidden() { if (uTagZ.x > 0.0 && texture2D(uSeen, gl_FragCoord.xy * uTagZ).r < gl_FragCoord.z) discard; }`;
const ON_ROAD =
  'varying vec3 vW; varying vec2 vUv; void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
const road = (uniforms: Record<string, THREE.IUniform>, frag: string) =>
  new THREE.ShaderMaterial({
    ...LAID,
    defines: defs(),
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -8,
    uniforms: { ...shared, ...uniforms },
    vertexShader: ON_ROAD,
    fragmentShader: `${COMMON}\nvarying vec3 vW; varying vec2 vUv;\n${frag}`,
  });
/** A piece of road surface, `up` metres above it. Its texture runs in metres: along, and across. */
function lay(t: Track, s0: number, s1: number, d0: number, d1: number, up: number, n = 14, m = 10) {
  const p: number[] = [],
    uv: number[] = [],
    ix: number[] = [];
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= m; j++) {
      const s = s0 + ((s1 - s0) * i) / n,
        d = d0 + ((d1 - d0) * j) / m,
        q = t.point(s, d);
      p.push(q.x, q.y + up, q.z);
      uv.push(s, d);
      if (i < n && j < m) {
        const a = i * (m + 1) + j,
          b = a + m + 1;
        ix.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ix);
  return g;
}
const quad = () => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};
export type Bang = 'fall' | 'land' | 'open' | 'bolt' | 'thunder';
interface Hit {
  m: Meteor;
  rock: THREE.Mesh;
  mark: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** Where it comes down, and the way it comes. */ to: THREE.Vector3;
  way: THREE.Vector3;
  fell?: Meteor['fell'];
}
export class Storm {
  readonly o = new THREE.Group();
  /** What the graphics chip should get ready before the first storm. */
  readonly parts: THREE.Mesh[];
  /** Something happened, here. Set by the game. */
  on: (e: Bang, at: THREE.Vector3) => void = () => {};
  /** Reduced motion: no flashes. */
  calm = false;
  private t: Track | null = null;
  private seed = 1;
  private rain: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private fire: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private bolt: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private spark = new Float32Array(SPARKS * 4);
  private tint = new Float32Array(SPARKS * 4);
  private n = 0;
  private hits: Hit[] = [];
  private floods: { f: Flood; o: THREE.Mesh; ducks: THREE.Group[] }[] = [];
  private cracks: { q: Crack; o: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> }[] = [];
  private stone: THREE.BufferGeometry;
  private stoneMat = mat({ color: '#4a3a32', travels: true });
  private markMat: THREE.ShaderMaterial;
  private crackMat: THREE.ShaderMaterial;
  private waterMat: THREE.ShaderMaterial;
  private duck: THREE.Group;
  private was = new THREE.Vector3();
  private last = 0;
  private struck = -1;
  private due = -1;
  private v = new THREE.Vector3();
  constructor() {
    const g = quad(),
      p = new Float32Array(N * 4);
    for (let i = 0; i < p.length; i++) p[i] = Math.random();
    g.setAttribute('aF', new THREE.InstancedBufferAttribute(p, 4));
    g.instanceCount = N;
    // Rain: a drop is a thin bright line as long as it falls while the shutter is open, seen from a moving bicycle.
    this.rain = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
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
          uGo: { value: new THREE.Vector3() },
          uBlow: { value: new THREE.Vector3() },
        },
        vertexShader: `attribute vec4 aF; uniform mat4 uRoom; uniform float uT, uPx; uniform vec3 uV, uGo, uBlow; varying vec2 vQ; varying float vA;
void main() { vec3 B = vec3(${BOX.map((v) => v.toFixed(1)).join()}); float k = aF.w; vec3 fall = vec3(uBlow.x, -(8.0 + 3.0 * k), uBlow.z);
  vec3 q = aF.xyz * B + uGo + vec3(0.0, fall.y * uT, 0.0), w = cameraPosition + mod(q - cameraPosition, B) - B * 0.5, h = abs((uRoom * vec4(w, 1.0)).xyz), v = (fall - uV) * 0.0145;
  vec4 c0 = viewMatrix * vec4(w, 1.0), c1 = viewMatrix * vec4(w + v, 1.0); float z = -c0.z; if (z < 0.5 || -c1.z < 0.35 || max(h.x, max(h.y, h.z)) < 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 s0 = c0.xy / z, s1 = c1.xy / -c1.z, d = s1 - s0; float L = max(length(d), 1e-5), r = 0.0040 / z, R = max(r, 0.62 / uPx); vec2 t = d / L, n = vec2(-t.y, t.x), o = d * 0.5 * (position.x + 1.0) + n * position.y * R;
  vQ = position.xy; vA = min(1.0, r / R * 1.4) * smoothstep(0.5, 1.2, z) * (1.0 - smoothstep(7.5, 10.8, length(c0.xyz))) * (0.45 + 0.55 * fract(k * 37.0));
  gl_Position = projectionMatrix * vec4((s0 + o) * z, -z, 1.0); }`,
        fragmentShader: `${SEEN}\nvarying vec2 vQ; varying float vA; uniform float uNight;
void main() { hidden(); float a = vA * (1.0 - vQ.y * vQ.y) * (1.0 - vQ.x * vQ.x) * (uNight > 0.5 ? 0.55 : 0.80); if (a < 0.004) discard; gl_FragColor = vec4(uNight > 0.5 ? vec3(0.66, 0.70, 0.80) : vec3(0.90, 0.93, 0.97), a); }`,
      }),
    );
    // Fire and smoke: soft balls that face the camera, worked out anew every frame.
    const f = quad();
    f.setAttribute('aP', new THREE.InstancedBufferAttribute(this.spark, 4).setUsage(THREE.DynamicDrawUsage));
    f.setAttribute('aC', new THREE.InstancedBufferAttribute(this.tint, 4).setUsage(THREE.DynamicDrawUsage));
    f.instanceCount = 0;
    this.fire = new THREE.Mesh(
      f,
      new THREE.ShaderMaterial({
        ...LAID,
        uniforms: { uSeen: shared.uSeen, uTagZ: shared.uTagZ, uTime: shared.uTime },
        vertexShader: `attribute vec4 aP, aC; varying vec2 vQ; varying vec4 vC; varying float vK;
void main() { vQ = position.xy; vC = aC; vK = float(gl_InstanceID); vec4 c = viewMatrix * vec4(aP.xyz, 1.0); c.xy += position.xy * aP.w; gl_Position = projectionMatrix * c; }`,
        fragmentShader: `${SEEN}\nvarying vec2 vQ; varying vec4 vC; varying float vK; uniform float uTime;
void main() { hidden(); float an = atan(vQ.y, vQ.x + 1e-5), r = length(vQ) * (1.0 + 0.16 * sin(an * 3.0 + vK * 2.1 + uTime * 9.0) + 0.09 * sin(an * 7.0 - vK + uTime * 13.0)), m = 1.0 - smoothstep(0.12, 1.0, r); m *= m; if (m < 0.004) discard; gl_FragColor = vC * m; }`,
      }),
    );
    this.bolt = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.ShaderMaterial({
        ...LAID,
        uniforms: { uSeen: shared.uSeen, uTagZ: shared.uTagZ, uK: { value: 0 } },
        vertexShader:
          'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
        fragmentShader: `${SEEN}\nvarying vec2 vUv; uniform float uK;
void main() { hidden(); float x = abs(vUv.x), c = 1.0 - smoothstep(0.10, 0.22, x), g = pow(1.0 - x, 3.0) * 0.45; gl_FragColor = vec4(vec3(0.80, 0.88, 1.0) * (c + g) * uK * vUv.y, 0.0); }`,
      }),
    );
    for (const o of [this.rain, this.fire, this.bolt]) {
      o.frustumCulled = false;
      o.renderOrder = 5;
      o.layers.set(3);
      o.visible = false;
    }
    // A ring that closes in on the moment, then a scorched place with embers in it.
    this.markMat = road(
      { uAt: { value: new THREE.Vector2() }, uTo: { value: 1 } },
      `uniform vec2 uAt; uniform float uTo;
void main() { vec2 p = vUv - uAt; float r = length(p), a; vec3 k;
  if (uTo > 0.0) { float B = ${METEOR.blast.toFixed(2)}, w = 0.07 + 0.012 * distance(vW, cameraPosition), edge = 1.0 - smoothstep(w * 0.5, w, abs(r - B)), run = 1.0 - smoothstep(w * 0.4, w * 0.8, abs(r - B * uTo)), in_ = 1.0 - smoothstep(B - 0.1, B, r);
    float beat = 0.5 + 0.5 * sin((1.0 - uTo) * (1.0 - uTo) * 40.0); a = max(max(edge, run), in_ * (0.34 + 0.24 * beat)); k = vec3(3.6, 0.045, 0.05) * (0.7 + 0.5 * beat) * (uNight > 0.5 ? 0.6 : 1.0); }
  else { float n = noise(vUv * 2.3) * 0.6 + noise(vUv * 7.1) * 0.4, q = r + (n - 0.5) * 1.5; a = (1.0 - smoothstep(1.2, ${HALF.toFixed(1)} - 0.5, q)) * 0.90 * (1.0 - smoothstep(${(HALF - 0.4).toFixed(1)}, ${HALF.toFixed(1)}, r)); float line = 1.0 - smoothstep(0.0, 0.09, abs(noise(vUv * 3.1 + 5.0) - 0.5)); k = vec3(0.012, 0.011, 0.010) + vec3(3.6, 0.75, 0.10) * line * exp(uTo * 0.22) * (1.0 - smoothstep(0.7, 1.9, r)); }
  if (a < 0.005) discard; vec4 c = finish(k, vW, 1.0, 0.86); if (uTo > 0.0) { vec3 e = k * uExposure; e = uFilm > 0.5 ? sqrt(e / (1.0 + e)) : film(e); c.rgb = mix(c.rgb, e, 0.65); } // a warning shows through fog
  gl_FragColor = vec4(c.rgb * a, a); }`,
    );
    this.crackMat = road(
      { uAt: { value: new THREE.Vector2() }, uTo: { value: 0 } },
      `uniform vec2 uAt; uniform float uTo;
void main() { float y = vUv.y * uAt.y, x = vUv.x - uAt.x - (noise(vec2(vUv.y * 0.9, uAt.x)) - 0.5) * 1.1 - (noise(vec2(vUv.y * 4.3, uAt.x + 3.0)) - 0.5) * 0.42;
  float w = uTo * (0.80 + 0.55 * noise(vec2(vUv.y * 1.7, uAt.x + 9.0))) * smoothstep(-0.15, 1.5, ${SOUND.toFixed(2)} - y), rim = 0.16 + 0.34 * noise(vUv * 4.0); if (w < 0.01) discard;
  float hole = 1.0 - smoothstep(w - 0.03, w, abs(x)), lip = (1.0 - smoothstep(w, w + rim, abs(x))) * uTo; if (max(hole, lip) < 0.01) discard;
  float deep = clamp((x + w) / (2.0 * w), 0.0, 1.0); vec3 amb = fill(vec3(0.0, 1.0, 0.0)), wall = vec3(0.21, 0.145, 0.095) * (0.6 + 0.8 * noise(vec2(vUv.y * 5.0, deep * 9.0))) * smoothstep(0.62, 1.0, deep) * 0.55 + vec3(2.4, 0.42, 0.05) * pow(max(0.0, 1.0 - abs(x) / w), 3.0) * (0.35 + 0.65 * noise(vUv * 3.0 + uTime)); // the far side of it catches some light
  vec3 k = mix(vec3(0.52, 0.49, 0.45) * (0.55 + 0.8 * noise(vUv * 13.0)), wall, hole) * amb; vec4 c = finish(k, vW, 1.0, 0.86); float a = max(hole, lip * 0.85); gl_FragColor = vec4(c.rgb * a, a); }`,
    );
    // Brown water, running, with the sky and the houses in it.
    this.waterMat = road(
      { uAt: { value: new THREE.Vector3() } },
      `uniform vec3 uAt; float hill(vec2 p) { return noise(p * vec2(1.1, 2.3) - vec2(uTime * 2.4, 0.0)) * 0.6 + noise(p * vec2(3.1, 5.7) - vec2(uTime * 4.3, uTime * 0.6)) * 0.3 + noise(p * 13.0 - vec2(uTime * 6.0, 0.0)) * 0.1; }
void main() { vec2 p = vUv; float u = p.x - uAt.x, edge = min(min(u, uAt.y - u) * 0.8, (${DRY.toFixed(2)} - p.y * uAt.z) * 1.3) + (noise(p * 1.7 + uTime * 0.4) - 0.5) * 0.7, a = smoothstep(0.0, 0.34, edge); if (a < 0.01) discard;
  float h = hill(p), e = 0.06; vec3 N = normalize(vec3(-(hill(p + vec2(e, 0.0)) - h) / e * 0.16, 1.0, -(hill(p + vec2(0.0, e)) - h) / e * 0.16)), V = normalize(cameraPosition - vW), R = reflect(-V, N); R.y = abs(R.y);
  float nv = max(dot(N, V), 0.02), F = 0.04 + 0.96 * pow(1.0 - nv, 5.0), foam = smoothstep(0.60, 0.80, h + 0.45 * (1.0 - smoothstep(0.0, 0.9, edge))); vec3 amb = fill(N), base = mix(vec3(0.155, 0.125, 0.085), vec3(0.70, 0.70, 0.67), foam * 0.8);
  vec3 c = base * amb + mirror(R, 0.10, amb) * F * (1.0 - 0.7 * foam); if (uNight > 0.5) c += lamps(vW, N, V, base, vec3(0.04), 0.16, 0.0); vec4 q = finish(c, vW, 1.0, 0.86); a *= 0.90; gl_FragColor = vec4(q.rgb * a, a); }`,
    );
    const s = new THREE.IcosahedronGeometry(1, 3),
      q = s.getAttribute('position');
    for (let i = 0; i < q.count; i++) {
      this.v.fromBufferAttribute(q, i);
      const k =
        0.92 +
        0.2 * Math.sin(this.v.x * 3.1 + 1) * Math.sin(this.v.y * 2.7 + 2) +
        0.11 * Math.sin(this.v.z * 6.3) * Math.sin(this.v.x * 5.9 + this.v.y * 4);
      q.setXYZ(i, this.v.x * k, this.v.y * k * 0.9, this.v.z * k);
    }
    s.computeVertexNormals();
    this.stone = plain(s, 0.92);
    // What every engineer keeps on the desk to talk to.
    this.duck = new THREE.Group();
    const yellow = mat({ color: '#f5bd12', travels: true }),
      beak = mat({ color: '#e8590c', travels: true }),
      eye = mat({ color: '#111111', travels: true });
    const part = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, k: number[]) => {
      const o = new THREE.Mesh(plain(g, 0.35), m);
      o.position.set(x, y, z);
      o.scale.set(k[0], k[1], k[2]);
      this.duck.add(o);
    };
    part(new THREE.SphereGeometry(0.2, 14, 10), yellow, 0, 0.09, 0, [1.3, 0.85, 1]);
    part(new THREE.SphereGeometry(0.135, 14, 10), yellow, 0.14, 0.31, 0, [1, 1, 1]);
    part(new THREE.ConeGeometry(0.1, 0.2, 8), yellow, -0.27, 0.17, 0, [1, 1, 0.8]);
    part(new THREE.SphereGeometry(0.06, 8, 6), beak, 0.29, 0.29, 0, [1.3, 0.5, 1.2]);
    for (const z of [-0.075, 0.075]) part(new THREE.SphereGeometry(0.022, 6, 5), eye, 0.245, 0.35, z, [1, 1, 1]);
    const bare = (m: THREE.ShaderMaterial) => {
      const g = new THREE.PlaneGeometry(1, 1);
      return new THREE.Mesh(g, m);
    };
    this.parts = [this.rain, this.fire, this.bolt, bare(this.markMat), bare(this.crackMat), bare(this.waterMat)];
    this.o.add(this.rain, this.fire, this.bolt);
  }
  quality(t: 0 | 1 | 2) {
    this.rain.geometry.instanceCount = [1300, 3200, N][t];
  }
  /** The street has been laid out anew: build what this storm needs, or clear up after the last one. */
  set(t: Track) {
    this.t = t;
    this.seed = t.draw.seed;
    for (const o of [...this.hits.map((h) => h.mark), ...this.floods.map((f) => f.o), ...this.cracks.map((c) => c.o)]) {
      o.geometry.dispose();
      this.o.remove(o);
    }
    for (const h of this.hits) this.o.remove(h.rock);
    for (const f of this.floods) this.o.remove(...f.ducks);
    this.hits = [];
    this.floods = [];
    this.cracks = [];
    this.struck = this.due = -1;
    const W = t.course.storm,
      wet = !!W?.rain;
    this.o.visible = !!W;
    this.rain.visible = wet;
    this.fire.visible = !!W;
    this.bolt.visible = false;
    shared.uWet.value = wet ? 1 : 0;
    shared.uExposure.value = 1;
    if (wet) {
      shared.uFogA.value.set(0.34, 0.385, 0.44);
      shared.uFogB.value.set(0.62, 0.45, 0.28);
    }
    if (!W) return;
    const flat = <M extends THREE.ShaderMaterial>(g: THREE.BufferGeometry, m: M) => {
      const o = new THREE.Mesh(g, m.clone() as M);
      // A copy gets its own numbers; the ones the whole street shares have to stay shared.
      for (const k in shared) o.material.uniforms[k] = shared[k as keyof typeof shared];
      o.frustumCulled = false;
      o.renderOrder = 3;
      o.visible = false;
      this.o.add(o);
      return o;
    };
    for (const m of W.meteors) {
      const rock = new THREE.Mesh(this.stone, this.stoneMat);
      rock.visible = rock.frustumCulled = false;
      this.o.add(rock);
      this.hits.push({
        m,
        rock,
        mark: flat(new THREE.BufferGeometry(), this.markMat),
        to: new THREE.Vector3(),
        way: new THREE.Vector3(),
      });
    }
    for (const f of W.floods) {
      const o = flat(
        lay(t, f.s, f.s + f.len, f.side > 0 ? -6.2 : -DRY, f.side > 0 ? DRY : 6.2, 0.06, 24, 12),
        this.waterMat,
      );
      o.material.uniforms.uAt.value = new THREE.Vector3(f.s, f.len, f.side);
      const ducks = [0, 1, 2, 3].map(() => {
        const d = this.duck.clone();
        d.visible = false;
        this.o.add(d);
        return d;
      });
      this.floods.push({ f, o, ducks });
    }
    for (const q of W.cracks) {
      const o = flat(lay(t, q.s - 2, q.s + 2, q.side > 0 ? -6 : -1, q.side > 0 ? 1 : 6, 0.012, 12, 20), this.crackMat);
      o.material.uniforms.uAt.value = new THREE.Vector2(q.s, q.side);
      this.cracks.push({ q, o });
    }
  }
  /** Over, until the street is laid out again. */
  clear() {
    if (!this.o.visible) return;
    this.o.visible = false;
    if (shared.uWet.value) {
      shared.uWet.value = 0;
      shared.uFogA.value.set(0.5, 0.56, 0.63);
      shared.uFogB.value.set(2.6, 1.62, 0.78);
    }
    shared.uExposure.value = 1;
  }
  private puff(x: number, y: number, z: number, size: number, r: number, g: number, b: number, a: number) {
    if (this.n >= SPARKS) return;
    this.spark.set([x, y, z, size], this.n * 4);
    this.tint.set([r, g, b, a], this.n * 4);
    this.n++;
  }
  /** `s`: where on the street the camera is looking. `time`: the clock of the ride. `now`: the one on the wall. */
  update(s: number, time: number, now: number, dt: number, cam: THREE.PerspectiveCamera, height: number) {
    const t = this.t,
      W = t?.course.storm;
    if (!t || !W) return;
    const step = time - this.last,
      live = step > 0 && step < 0.3,
      at = (when: number) => live && this.last < when && time >= when;
    this.n = 0;
    for (const [i, h] of this.hits.entries()) this.drop(h, i, s, time, at);
    for (const { f, o, ducks } of this.floods) {
      o.visible = f.s - s < 130 && f.s + f.len - s > -12;
      ducks.forEach((d, i) => {
        d.visible = o.visible;
        if (!d.visible) return;
        const k = (time * 0.09 + i * 0.27 + hash(this.seed + i)) % 1,
          p = t.point(f.s + 1.2 + (f.len - 2.4) * k, -f.side * (0.2 + i * 0.95 + 0.25 * Math.sin(time * 1.3 + i * 2)));
        d.position.set(p.x, p.y + 0.05 + 0.03 * Math.sin(time * 4 + i * 1.7), p.z);
        d.rotation.set(
          0.12 * Math.sin(time * 3.1 + i),
          time * (i % 2 ? 0.6 : -0.45) + i * 1.9,
          0.1 * Math.sin(time * 3.7 + i * 2),
        );
        d.scale.setScalar(1.15 * Math.min(1, k * 9, (1 - k) * 9));
      });
    }
    for (const { q, o } of this.cracks) {
      const k = q.open === undefined ? 0 : clamp((time - q.open) / QUAKE.takes, 0, 1);
      o.visible = k > 0 && q.s - s > -12;
      o.material.uniforms.uTo.value = 1 - (1 - k) ** 3;
      if (o.visible)
        for (let i = 0; i < 26; i++) {
          // Dust and heat coming up out of it, all along.
          const u = (time * (0.5 + 0.4 * hash(i)) + hash(i * 3)) % 1,
            p = t.point(q.s + (hash(i * 5) - 0.5) * 0.7, q.side * (0.2 - 5.4 * hash(i * 7 + 1))),
            f = Math.sin(u * Math.PI) * k,
            hot = i % 3 === 0;
          this.puff(
            p.x,
            p.y + 0.1 + u * (hot ? 0.8 : 1.7),
            p.z,
            hot ? 0.4 : 0.55 + u * 0.7,
            (hot ? 0.8 : 0.17) * f,
            (hot ? 0.24 : 0.16) * f,
            (hot ? 0.04 : 0.15) * f,
            (hot ? 0.05 : 0.3) * f,
          );
        }
      if (q.open !== undefined && at(q.open + 0.02)) {
        const p = t.point(q.s, 0);
        this.on('open', this.v.set(p.x, p.y, p.z));
      }
    }
    this.fire.geometry.instanceCount = this.n;
    for (const k of ['aP', 'aC']) this.fire.geometry.getAttribute(k).needsUpdate = true;
    if (W.rain) {
      const u = this.rain.material.uniforms,
        v = u.uV.value as THREE.Vector3,
        a = t.at(s),
        w = W.gusts.reduce((n, g) => n + blow(g, s + 5), 0) * 2.6;
      if (dt > 0.001) v.subVectors(cam.position, this.was).multiplyScalar(1 / dt);
      if (v.length() > 45) v.set(0, 0, 0);
      const b = u.uBlow.value as THREE.Vector3;
      b.lerp(this.v.set(-a.tz * w + 0.8, 0, a.tx * w), Math.min(1, dt * 5));
      (u.uGo.value as THREE.Vector3).addScaledVector(b, dt);
      u.uT.value = now;
      u.uPx.value = height / 2 / Math.tan((cam.fov * Math.PI) / 360);
      this.lightning(time, cam, live);
    }
    this.was.copy(cam.position);
    this.last = time;
  }
  private drop(h: Hit, i: number, s: number, time: number, at: (when: number) => boolean) {
    const t = this.t!,
      fell = h.m.fell;
    if (fell !== h.fell) {
      h.fell = fell;
      if (fell) {
        const a = t.at(h.m.s),
          p = t.point(h.m.s, fell.d),
          side = hash(this.seed + i * 3) < 0.5 ? -1 : 1;
        h.to.set(p.x, p.y + 0.35, p.z);
        h.way.set(a.tx * 88 - a.tz * 26 * side, 74, a.tz * 88 + a.tx * 26 * side);
        h.mark.geometry.dispose();
        h.mark.geometry = lay(t, h.m.s - HALF, h.m.s + HALF, fell.d - HALF, fell.d + HALF, 0.02, 12, 12);
        (h.mark.material.uniforms.uAt.value as THREE.Vector2) = new THREE.Vector2(h.m.s, fell.d);
      }
    }
    const to = fell ? fell.t - time : 9,
      seen = !!fell && to < METEOR.fall && h.m.s - s > -14;
    h.rock.visible = h.mark.visible = seen;
    if (!fell) return;
    if (at(fell.t - METEOR.fall + 0.02)) this.on('fall', h.to);
    if (at(fell.t)) this.on('land', h.to);
    if (!seen) return;
    h.mark.material.uniforms.uTo.value = to > 0 ? to / METEOR.fall : to;
    if (to > 0) {
      const k = to / METEOR.fall;
      // A column of red light over the place, tall enough to see past the rider in front of you.
      const lit = Math.min(1, (1 - k) * 7) * (0.75 + 0.25 * Math.sin(time * 26));
      for (let n = 0; n < 16; n++)
        this.puff(h.to.x, h.to.y + n * 0.42, h.to.z, 0.55, 0.62 * lit * (1 - n / 17), 0.03 * lit, 0.03 * lit, 0);
      h.rock.position.copy(h.to).addScaledVector(h.way, k);
      h.rock.rotation.set(time * 7 + i, time * 5, 0);
      h.rock.scale.setScalar(1.15);
      // Smoke first, then the flames, then the white heat at the front.
      for (let n = 44; n >= 0; n--) {
        const q = k + n * 0.0085;
        if (q > 1.25) continue;
        const o = n / 44,
          j = 0.5 + 2.6 * o,
          x = h.to.x + h.way.x * q + (hash(n * 3 + i) - 0.5) * j,
          y = h.to.y + h.way.y * q + (hash(n * 5 + i) - 0.5) * j,
          z = h.to.z + h.way.z * q + (hash(n * 7 + i) - 0.5) * j,
          hot = (1 - o) ** 1.6;
        this.puff(
          x,
          y,
          z,
          1.5 + 2.6 * o,
          0.1 + 1.25 * hot,
          0.09 + 0.62 * hot * hot,
          0.08 + 0.3 * hot ** 4,
          0.55 * o * (1 - o) + 0.1,
        );
      }
      const p = h.rock.position;
      // White hot in front as well, on the side you see.
      const e = this.v.subVectors(this.was, p).normalize();
      this.puff(p.x, p.y, p.z, 2.6, 1.0, 0.62, 0.28, 0.2);
      this.puff(p.x + e.x * 1.5, p.y + e.y * 1.5, p.z + e.z * 1.5, 1.7, 0.95, 0.5, 0.16, 0.12);
      return;
    }
    const age = -to,
      p = h.to;
    h.rock.position.set(p.x, p.y + 0.12, p.z);
    h.rock.rotation.set(i * 2.1, i * 1.3, 0.4);
    h.rock.scale.setScalar(0.92);
    if (age < 1.5)
      for (let n = 0; n < 26; n++) {
        const a = hash(n + i * 9) * 6.283,
          up = hash(n * 2 + 5),
          far = (1 - Math.exp(-age * 5)) * (1.2 + 3.1 * hash(n * 3 + 1)),
          hot = Math.max(0, 1 - age * 2.4),
          thin = 1 - age / 1.5;
        this.puff(
          p.x + Math.cos(a) * far,
          p.y + 0.2 + up * far * 0.95 + age * 0.8,
          p.z + Math.sin(a) * far,
          0.7 + 1.5 * Math.min(1, age * 3),
          (0.15 + 1.15 * hot) * thin,
          (0.14 + 0.52 * hot) * thin,
          (0.13 + 0.12 * hot) * thin,
          0.62 * thin * (1 - hot * 0.7),
        );
      }
    // It goes on burning for as long as you can see it.
    for (let n = 0; n < 7; n++) {
      const u = (time * (0.9 + 0.3 * hash(n)) + hash(n * 4)) % 1,
        k = Math.sin(u * Math.PI);
      this.puff(
        p.x + (hash(n * 6 + 2) - 0.5) * 1.1,
        p.y + 0.35 + u * 1.35,
        p.z + (hash(n * 8 + 3) - 0.5) * 1.1,
        0.42 * (1.2 - u * 0.6),
        1.05 * k,
        (0.55 - 0.35 * u) * k,
        0.12 * k,
        0.1 * k,
      );
    }
  }
  /** Every seven seconds or so, the same for everybody: a flash that flickers twice, a bolt now and then, and later the thunder. */
  private lightning(time: number, cam: THREE.PerspectiveCamera, live: boolean) {
    const n = Math.floor(time / 7),
      from = n * 7 + 1 + 4.5 * hash(this.seed * 3 + n),
      q = time - from,
      on = n >= 0 && hash(this.seed + n * 5) < 0.8;
    const k = !on || q < 0 || q > 0.6 ? 0 : q < 0.07 ? 1 : q < 0.13 ? 0.25 : 0.9 * Math.exp(-(q - 0.13) * 9);
    shared.uExposure.value = this.calm ? 1 : 1 + k * (shared.uNight.value ? 1.5 : 0.7);
    if (on && q >= 0 && this.struck !== n && live) {
      this.struck = n;
      this.due = from + 0.75;
      const f = cam.getWorldDirection(new THREE.Vector3()).setY(0).normalize(),
        r = new THREE.Vector3(-f.z, 0, f.x),
        c = cam.position
          .clone()
          .addScaledVector(f, 330)
          .addScaledVector(r, (hash(n + this.seed) - 0.5) * 230);
      const p: number[] = [],
        uv: number[] = [],
        ix: number[] = [];
      const arm = (x: number, y: number, len: number, w: number, m: number, lean: number) => {
        for (let i = 0; i <= m; i++) {
          const o = p.length / 3,
            e = w * (1 - (0.55 * i) / m);
          for (const sd of [-1, 1]) {
            p.push(c.x + r.x * (x + sd * e), c.y + y, c.z + r.z * (x + sd * e));
            uv.push(sd, 1 - i / m);
          }
          if (i < m) ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
          x += (hash(n * 13 + i * 3 + len) - 0.5) * 17 + lean;
          y -= len / m;
        }
      };
      const trunk = () => {
        const m = 13;
        let x = 0,
          y = 190;
        const spine: [number, number][] = [];
        for (let i = 0; i <= m; i++) {
          spine.push([x, y]);
          x += (hash(n * 13 + i * 3) - 0.5) * 22;
          y -= 230 / m;
        }
        for (const i of [3, 6, 9]) arm(spine[i][0], spine[i][1], 60, 2.4, 6, hash(i + n) < 0.5 ? -7 : 7);
        spine.forEach(([a, b], i) => {
          const o = p.length / 3;
          for (const sd of [-1, 1]) {
            p.push(c.x + r.x * (a + sd * 5), c.y + b, c.z + r.z * (a + sd * 5));
            uv.push(sd, 1);
          }
          if (i < m) ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
        });
      };
      trunk();
      const g = this.bolt.geometry;
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(ix);
      this.on('bolt', c);
    }
    this.bolt.visible = !this.calm && k > 0.02 && this.struck === n;
    this.bolt.material.uniforms.uK.value = k;
    if (this.due > 0 && time >= this.due) {
      if (time - this.due < 0.5) this.on('thunder', cam.position);
      this.due = -1;
    }
  }
}
