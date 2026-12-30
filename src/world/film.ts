// The camera. The street is drawn with its full range of brightness, then photographed: shutter blur, contact shadows, sunbeams, glare, exposure that adapts, film.
import * as THREE from 'three';
import type { Visibility } from './visibility.ts';
import { COMMON, DECODE, GRADE, defs, shared } from './material.ts';

const QUAD = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const SCREEN = `varying vec2 u; float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }\n`;
const HEAD = SCREEN + DECODE + '\n';
const tex = () => ({ value: null as THREE.Texture | null }),
  v2 = () => ({ value: new THREE.Vector2() }),
  num = (value = 0) => ({ value });
const LEVELS = 5;

export class Film {
  visibility?: Visibility;
  on = true;
  /** On a phone the frames laid over one another are smoothing enough, and extra samples cost what sharpness could have had. */
  phone = false;
  /** Contact shadows and sunbeams: the costly half, only at top quality and once their shaders are ready. */
  rich = false;
  /** How much of the picture is really drawn, each way. The rest is filled in from the frames before: every frame looks through a slightly different spot in each pixel, and the pictures are laid over one another. */
  res = 0.8;
  /** Everyone on a bike: each moves in their own way, so each is looked up in the last picture where they were. */
  riders = new Set<THREE.Object3D>();
  /** The same for traffic: stand-ins with nothing but a place and a pose. */
  carts: readonly THREE.Object3D[] = [];
  private nearest: THREE.Object3D[] = [];
  private past = new WeakMap<THREE.Object3D, THREE.Matrix4>();
  private hist: THREE.WebGLRenderTarget[] = [];
  private blur: THREE.WebGLRenderTarget[] = [];
  private mTaa;
  private mBlur;
  private n = 0;
  private jit = new THREE.Vector2();
  private hf = 0;
  private proj = new THREE.Matrix4();
  private r: THREE.WebGLRenderer;
  private main: THREE.WebGLRenderTarget;
  private ao: THREE.WebGLRenderTarget;
  private air: THREE.WebGLRenderTarget;
  private down: THREE.WebGLRenderTarget[] = [];
  private up: THREE.WebGLRenderTarget[] = [];
  private eye: THREE.WebGLRenderTarget[] = [];
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh;
  private sc = new THREE.Scene();
  private v = new THREE.Vector3();
  private s = new THREE.Vector2();
  private mDown;
  private mUp;
  private mAO;
  private mAir;
  private mEye;
  private mOut;
  private vp = new THREE.Matrix4();
  private was = new THREE.Matrix4();
  private inv = new THREE.Matrix4();
  private at = new THREE.Vector3();
  private turn = new THREE.Quaternion();
  private mI = new THREE.Matrix4();
  private t = 0;
  private cold = true;
  private flip = 0;

  constructor(r: THREE.WebGLRenderer) {
    this.r = r;
    r.getContext().getExtension('EXT_color_buffer_float');
    r.getContext().getExtension('EXT_color_buffer_half_float');
    // Ten bits a channel with a square-root curve holds the sun and the shadows at half the memory of floating point; the two spare bits mark the rider.
    const depth = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    depth.minFilter = depth.magFilter = THREE.NearestFilter;
    this.main = new THREE.WebGLRenderTarget(4, 4, {
      samples: 4,
      generateMipmaps: false,
      type: 'UNSIGNED_INT_2_10_10_10_REV' as unknown as THREE.TextureDataType,
      internalFormat: 'RGB10_A2' as THREE.PixelFormatGPU,
      depthTexture: depth,
    });
    const rt = (type: THREE.TextureDataType = THREE.HalfFloatType) =>
      new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, generateMipmaps: false, type });
    this.ao = rt(THREE.UnsignedByteType);
    this.air = rt();
    for (let i = 0; i < LEVELS; i++) this.down.push(rt());
    for (let i = 0; i < LEVELS - 1; i++) this.up.push(rt());
    this.eye = [rt(), rt()];
    for (const e of this.eye) e.setSize(1, 1);
    this.hist = [rt(), rt()];
    this.blur = [rt(), rt()];
    const mk = (
      f: string,
      uniforms: Record<string, THREE.IUniform>,
      head = HEAD,
      defines: Record<string, string> = {},
    ) =>
      new THREE.ShaderMaterial({
        vertexShader: QUAD,
        fragmentShader: head + f,
        uniforms,
        defines,
        depthTest: false,
        depthWrite: false,
      });
    // Shrink with a wide tent so single bright pixels do not flicker.
    this.mDown = mk(
      'uniform sampler2D t; uniform vec2 px; uniform float first; vec3 g(vec2 o) { vec3 c = texture2D(t, u + o * px).rgb; if (first > 0.5) { c = lin(c); c /= 1.0 + max(c.r, max(c.g, c.b)) * 0.06; } return c; } void main(){ vec3 c = g(vec2(0.0)) * 0.25 + (g(vec2(-1, -1)) + g(vec2(1, -1)) + g(vec2(-1, 1)) + g(vec2(1, 1))) * 0.125 + (g(vec2(-2, 0)) + g(vec2(2, 0)) + g(vec2(0, -2)) + g(vec2(0, 2))) * 0.0625; gl_FragColor = vec4(c, 1.0); }',
      { t: tex(), px: v2(), first: num() },
    );
    this.mUp = mk(
      'uniform sampler2D t, b; uniform vec2 px; uniform float k; void main(){ vec3 c = texture2D(t, u).rgb * 0.25 + (texture2D(t, u + vec2(px.x, 0.0)).rgb + texture2D(t, u - vec2(px.x, 0.0)).rgb + texture2D(t, u + vec2(0.0, px.y)).rgb + texture2D(t, u - vec2(0.0, px.y)).rgb) * 0.125 + (texture2D(t, u + px).rgb + texture2D(t, u - px).rgb + texture2D(t, u + vec2(px.x, -px.y)).rgb + texture2D(t, u - vec2(px.x, -px.y)).rgb) * 0.0625; gl_FragColor = vec4(mix(texture2D(b, u).rgb, c, k), 1.0); }',
      { t: tex(), b: tex(), px: v2(), k: num() },
    );
    // Lay this frame over the last ones. A point that moved is looked up where it was; anything that no longer fits its surroundings is pulled back to them.
    this.mTaa = mk(
      `uniform sampler2D t, d, h, ao, air; uniform mat4 M, iv, RM[8]; uniform vec4 RC[8]; uniform vec2 px, jit, hpx, apx, bpx; uniform float cold, rich;
      vec4 past(vec2 q) { vec2 p = q / hpx - 0.5, i = floor(p), f = p - i, w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w12 = w1 + w2; i += 0.5; vec2 a = (i - 1.0) * hpx, b = (i + w2 / w12) * hpx, c = (i + 2.0) * hpx;
        vec4 s = texture2D(h, vec2(b.x, a.y)) * (w12.x * w0.y) + texture2D(h, vec2(a.x, b.y)) * (w0.x * w12.y) + texture2D(h, b) * (w12.x * w12.y) + texture2D(h, vec2(c.x, b.y)) * (w3.x * w12.y) + texture2D(h, vec2(b.x, c.y)) * (w12.x * w3.y); return s / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y); }
      vec3 enc(vec3 c) { return sqrt(c / (1.0 + c)); }
      void main(){ vec2 p = (u + jit) / px - 0.5; ivec2 c = ivec2(floor(p + 0.5)), hi = textureSize(t, 0) - 1; vec4 sum = vec4(0.0); vec3 m1 = vec3(0.0), m2 = vec3(0.0); float ws = 0.0, near = 1.0, best = 0.0, still = 1.0, most = 0.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 k = clamp(c + ivec2(x, y), ivec2(0), hi); vec4 s = texelFetch(t, k, 0); vec2 o = vec2(k) - p; float w = exp(-2.65 * dot(o, o)); sum += s * w; ws += w; best = max(best, w); m1 += s.rgb; m2 += s.rgb * s.rgb; near = min(near, texelFetch(d, k, 0).r); still = min(still, s.a); most = max(most, s.a); }
        sum /= ws; m1 /= 9.0; vec3 sd = sqrt(max(vec3(0.0), m2 / 9.0 - m1 * m1)); vec3 cur = sum.rgb;
        if (rich > 0.5) { float o = 0.25 * (texture2D(ao, u + apx * vec2(0.5, 1.5)).r + texture2D(ao, u + apx * vec2(1.5, -0.5)).r + texture2D(ao, u - apx * vec2(0.5, 1.5)).r + texture2D(ao, u - apx * vec2(1.5, -0.5)).r); vec3 l = lin(cur), g = 0.25 * (texture2D(air, u + bpx).rgb + texture2D(air, u - bpx).rgb + texture2D(air, u + vec2(bpx.x, -bpx.y)).rgb + texture2D(air, u - vec2(bpx.x, -bpx.y)).rgb), was = cur; cur = enc(l * mix(vec3(o), vec3(1.0), clamp(l * 0.16, 0.0, 0.65)) + g); m1 += cur - was; }
        vec4 w0 = vec4(vec3(u, near) * 2.0 - 1.0, 1.0), q = M * w0; bool known = false; if (still < 0.8) { vec4 a = iv * w0; a.xyz /= a.w; float far = 2.4; for (int i = 0; i < 8; i++) { float D = distance(a.xyz, RC[i].xyz); if (RC[i].w > 0.0 && D < far) { far = D; q = RM[i] * w0; known = true; } } } vec2 from = still < 0.8 && !known ? u : q.xy / q.w * 0.5 + 0.5; float move = length((u - from) / hpx), out_ = step(1.0, max(abs(from.x * 2.0 - 1.0), abs(from.y * 2.0 - 1.0)));
        vec4 old = past(from); float quick = clamp(move * 0.08, 0.0, 1.0), slack = mix(1.35, 0.62, quick) + (rich > 0.5 ? 0.12 : 0.0); vec3 e = sd * slack + mix(0.004, 0.001, quick), v = old.rgb - m1, a = abs(v / e); float k = max(a.r, max(a.g, a.b)); if (k > 1.0) old.rgb = m1 + v / k;
        float w = mix(0.05, 0.14, best) * mix(1.0, 1.6, clamp(move * 0.03, 0.0, 1.0)); if (still < 0.8) w = max(w, known ? 0.24 : 0.49); w = max(w, max(cold, out_)); gl_FragColor = vec4(max(vec3(0.0), mix(old.rgb, cur, w)), mix(clamp(old.a, still, most), sum.a, max(w, 0.22))); }`,
      {
        t: tex(),
        d: tex(),
        h: tex(),
        ao: tex(),
        air: tex(),
        M: { value: new THREE.Matrix4() },
        iv: { value: this.inv },
        RM: { value: Array.from({ length: 8 }, () => new THREE.Matrix4()) },
        RC: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
        px: v2(),
        jit: v2(),
        hpx: v2(),
        apx: v2(),
        bpx: v2(),
        cold: num(1),
        rich: num(),
      },
    );
    // Shutter blur in two rounds: the second fills the gaps the first one left, so there is no pattern to see. The rider, whom the camera follows, stays sharp.
    this.mBlur = mk(
      `uniform sampler2D t, d; uniform mat4 M; uniform float shut, asp, step_; uniform int taps;
      void main(){ float z = texture2D(d, u).r; vec4 q = M * vec4(vec3(u, z) * 2.0 - 1.0, 1.0); vec2 v = (u - (q.xy / q.w * 0.5 + 0.5)) * shut; float L = length(v * vec2(asp, 1.0)), cap = 0.085; if (L > cap) v *= cap / L; if (step_ > 0.5 && L < 0.0015) { gl_FragColor = texture2D(t, u); return; } /* hardly moving: the final picture does not use this */ float N = float(taps), st = step_ > 0.5 ? 1.0 / (N * N) : 1.0 / N, at = step_ > 0.5 ? -0.5 * (N - 1.0) * st : -0.35 + 0.5 * st;
        vec3 a = vec3(0.0); float s = 0.0; for (int i = 0; i < taps; i++) { vec4 k = texture2D(t, u - v * (at + float(i) * st)); float o = smoothstep(0.72, 0.97, k.a) + 0.0001; a += (step_ > 0.5 ? k.rgb : min(lin(k.rgb), vec3(14.0))) * o; s += o; } gl_FragColor = vec4(a / s, min(1.0, s * 2.0 / N)); }`,
      { t: tex(), d: tex(), M: { value: new THREE.Matrix4() }, shut: num(), asp: num(1), step_: num(), taps: num(6) },
    );
    // Contact shadows from the depth of the finished picture: how much of the space in front of each point is filled.
    this.mAO = mk(
      `uniform float uFrame; uniform sampler2D d; uniform vec2 px; uniform vec4 P; uniform vec2 Z; float vz(float q) { return Z.y / (q * 2.0 - 1.0 + Z.x); } vec3 at(vec2 q) { float z = vz(texture2D(d, q).r); return vec3((q * 2.0 - 1.0 + P.zw) * P.xy * z, -z); }
      void main(){ vec2 u0 = (floor(u / px) + 0.5) * px; vec3 p = at(u0); float z = -p.z; if (z > 90.0) { gl_FragColor = vec4(1.0); return; } vec3 r = at(u0 + vec2(px.x, 0.0)) - p, l = p - at(u0 - vec2(px.x, 0.0)), t = at(u0 + vec2(0.0, px.y)) - p, b = p - at(u0 - vec2(0.0, px.y)); vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
      float R = 0.38 + z * 0.018, a = ign(gl_FragCoord.xy + uFrame * 5.588) * 6.2831853, o = 0.0; vec2 k = R / (z * P.xy) * 0.5; for (int i = 0; i < 10; i++) { float f = (float(i) + 0.5) / 10.0; a += 2.39996; vec3 v = at((floor((u0 + vec2(cos(a), sin(a)) * k * f) / px) + 0.5) * px) - p; float q = dot(v, v); o += max(0.0, dot(v, n) - 0.012 * z * 0.35 - 0.015) / (q + 0.02 * R) * (1.0 - smoothstep(0.0, R * R, q)); }
      gl_FragColor = vec4(clamp(1.0 - o * R * 0.36 * (1.0 - smoothstep(50.0, 90.0, z)), 0.0, 1.0)); }`,
      { uFrame: shared.uFrame, d: tex(), px: v2(), P: { value: new THREE.Vector4() }, Z: v2() },
    );
    // Sunbeams: walk from the eye into the picture and ask the street's own shadow map, at every step, whether the sun reaches that bit of air.
    this.mAir = mk(
      `uniform sampler2D d; uniform mat4 iv; uniform vec3 eye; float beam(vec3 q) { float f = dot(q, uSegA) * uSeg.x + uSeg.y; int i = int(floor(f)); if (f < 0.0 || i >= 6) return 1.0; vec3 p = (uSM[i] * vec4(q, 1.0)).xyz; vec2 e = min(p.xy, 1.0 - p.xy); if (min(e.x, e.y) < 0.004 || p.z >= 1.0) return 1.0; return quick(uShadow, vec3((vec2(float(i % 3), float(i / 3)) + p.xy) / vec2(3.0, 2.0), p.z)); }
      void main(){ vec4 w = iv * vec4(vec3(u, texture2D(d, u).r) * 2.0 - 1.0, 1.0); vec3 v = w.xyz / w.w - eye; float L = length(v); v /= L; float far = min(L, 110.0), j = ign(gl_FragCoord.xy + uFrame * 5.588), s = 0.0, q = 0.0; for (int i = 0; i < 16; i++) { float t = (float(i) + j) / 16.0; t = t * t * far; float st = t - q; q = t; s += beam(eye + v * t) * st * exp(-t * uFog * 1.3); }
      float mu = max(0.0, dot(v, uSun)), ph = 0.05 + 0.30 * pow(mu, 8.0) + 0.85 * pow(mu, 48.0); gl_FragColor = vec4(uSunCol * vec3(1.0, 0.86, 0.62) * (1.0 - 0.8 * uSnow) * (1.0 - 0.9 * uWet) * s * (0.00125 + min(0.0035, uFog * 0.14)) * ph * uExposure, 1.0); }`,
      { ...shared, d: tex(), iv: { value: this.inv }, eye: { value: new THREE.Vector3() } },
      SCREEN + '\n' + COMMON,
      defs(),
    );
    // One pixel that remembers how bright the picture is, and whether the sun is showing.
    this.mEye = mk(
      'uniform sampler2D t, d, p; uniform vec3 s; uniform float k; void main(){ float l = 0.0, w = 0.0; for (int y = 0; y < 5; y++) for (int x = 0; x < 7; x++) { vec2 q = (vec2(float(x), float(y)) + 0.5) / vec2(7.0, 5.0); float m = 1.0 - 0.6 * length(q - vec2(0.5, 0.45)); l += log(dot(texture2D(t, q).rgb, vec3(0.3, 0.59, 0.11)) + 0.004) * m; w += m; } l = exp(l / w); float v = 0.0; if (s.z > 0.5) for (int i = 0; i < 9; i++) { vec2 q = s.xy + vec2(float(i % 3) - 1.0, float(i / 3) - 1.0) * 0.006; if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) v += step(1.0, texture2D(d, q).r) / 9.0; } vec4 o = texture2D(p, vec2(0.5)); gl_FragColor = vec4(mix(o.r, l, k), mix(o.g, v, min(1.0, k * 6.0)), 0.0, 1.0); }',
      { t: tex(), d: tex(), p: tex(), s: { value: new THREE.Vector3() }, k: num(1) },
    );
    this.mOut = mk(
      `${GRADE}
      uniform sampler2D t, d, b, w, e, mb; uniform mat4 M; uniform vec2 px, sun; uniform float shut, asp, time, uNight;
      void main(){ vec4 m = texture2D(t, u); vec3 c = lin(m.rgb); float z = texture2D(d, u).r; float n = ign(gl_FragCoord.xy + fract(time) * 97.0);
        // Where was this point when the shutter opened?
        vec4 q = M * vec4(vec3(u, z) * 2.0 - 1.0, 1.0); vec2 v = (u - (q.xy / q.w * 0.5 + 0.5)) * shut; float L = length(v * vec2(asp, 1.0)), cap = 0.085; if (L > cap) v *= cap / L;
        float bl = smoothstep(0.72, 0.97, m.a) * smoothstep(0.0025, 0.012, L) * (0.42 + 0.58 * smoothstep(0.16,0.5,length(u-vec2(0.5,0.54)))), sharp = 1.0 - bl; if (sharp > 0.0) { vec3 a = texture2D(t, u + vec2(px.x, 0.0)).rgb, f = texture2D(t, u - vec2(px.x, 0.0)).rgb, g = texture2D(t, u + vec2(0.0, px.y)).rgb, h = texture2D(t, u - vec2(0.0, px.y)).rgb; vec3 lo = min(m.rgb, min(min(a, f), min(g, h))), hi = max(m.rgb, max(max(a, f), max(g, h))); vec3 k = clamp(m.rgb + (m.rgb - (a + f + g + h) * 0.25) * 0.85, lo, hi); c = lin(k); } if (bl > 0.0) c = mix(c, texture2D(mb, u).rgb, bl);
        vec2 E = texture2D(e, vec2(0.5)).rg; c = mix(c, texture2D(b, u).rgb * vec3(1.02, 0.99, 0.95), 0.036 + 0.10 * uNight) + texture2D(w, u).rgb * vec3(1.06, 0.95, 0.80) * (0.009 + 0.057 * uNight);
        // Glare on the lens: a soft star around the sun, and a faint ghost of it across the frame.
        if (E.g > 0.01) { vec2 s = (u - sun) * vec2(asp, 1.0); float r = length(s), a = atan(s.y, s.x), ray = pow(abs(cos(a * 3.0 + 0.45)), 90.0) + 0.55 * pow(abs(cos(a * 4.0 + 1.3)), 160.0); c += vec3(1.0, 0.82, 0.55) * E.g * (ray * 0.44 * exp(-r * 10.0) + 0.43 * exp(-r * 10.0) + 0.018 * exp(-r * 2.4)); vec2 g = (u - (vec2(1.0) - sun)) * vec2(asp, 1.0); c += vec3(0.30, 0.55, 0.50) * E.g * 0.012 * (1.0 - smoothstep(0.07, 0.085, length(g))); g = (u - mix(sun, vec2(0.5), 1.45)) * vec2(asp, 1.0); c += vec3(0.8, 0.4, 0.2) * E.g * 0.014 * (1.0 - smoothstep(0.035, 0.045, length(g))); }
        c *= clamp(pow(0.36 / max(E.r, 0.01), 0.62), 0.50, 1.75); vec2 f = (u - 0.5) * vec2(1.0, 0.92); c *= 1.0 - 0.62 * pow(dot(f, f), 1.15);
        c = film(c); float l = dot(c, vec3(0.3, 0.59, 0.11)); c += (n - 0.5) * (0.020 - 0.012 * l); gl_FragColor = vec4(c, 1.0); }`,
      {
        t: tex(),
        d: tex(),
        b: tex(),
        w: tex(),
        e: tex(),
        mb: tex(),
        uWB: shared.uWB,
        uNight: shared.uNight,
        M: { value: new THREE.Matrix4() },
        px: v2(),
        sun: v2(),
        shut: num(),
        asp: num(1),
        time: num(),
      },
    );
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mOut);
    this.quad.frustumCulled = false;
    this.sc.add(this.quad);
  }
  /** For warming up the shaders: what the first picture needs, and what can follow it. */
  get materials() {
    return [this.mTaa, this.mBlur, this.mDown, this.mUp, this.mEye, this.mOut];
  }
  get later() {
    return [this.mAO, this.mAir];
  }
  /** 2 = everything, 1 = blur and glare with lighter edges smoothing, 0 = straight to the screen. */
  tier(t: 0 | 1 | 2, ready: boolean) {
    this.on = t > 0 && ready;
    this.rich = this.on && t === 2;
    this.mBlur.uniforms.taps.value = t === 2 ? 6 : 4;
    const s = t === 2 && !this.phone ? 2 : 0;
    if (this.main.samples !== s) {
      this.main.dispose();
      this.main.samples = s;
    }
  }
  /** Draw something once into the camera's own buffer, so the graphics driver has every combination ready before it is needed. */
  prime(scene: THREE.Scene, cam: THREE.Camera) {
    this.size();
    shared.uFilm.value = 1;
    this.r.setRenderTarget(this.main);
    this.r.render(scene, cam);
    this.r.setRenderTarget(null);
    shared.uFilm.value = this.on ? 1 : 0;
  }
  /** Forget the last frame, so a cut does not smear. */
  cut() {
    this.cold = true;
  }
  private size() {
    const { x: w, y: h } = this.r.getDrawingBufferSize(this.s);
    const mw = Math.max(4, Math.round(w * this.res)),
      mh = Math.max(4, Math.round(h * this.res));
    if (this.main.width === mw && this.main.height === mh && this.hist[0].width === w && this.hist[0].height === h)
      return;
    this.cold = true;
    this.main.setSize(mw, mh);
    for (const q of this.hist) q.setSize(w, h);
    for (const q of this.blur) q.setSize(w >> 1, h >> 1);
    this.ao.setSize(mw >> 1, mh >> 1);
    this.air.setSize(mw >> 2, mh >> 2);
    this.down.forEach((d, i) => d.setSize(Math.max(2, w >> (i + 2)), Math.max(2, h >> (i + 2))));
    this.up.forEach((d, i) => d.setSize(Math.max(2, w >> (i + 2)), Math.max(2, h >> (i + 2))));
  }
  private pass(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.r.setRenderTarget(to);
    this.r.render(this.sc, this.cam);
  }
  private street(scene: THREE.Scene, cam: THREE.PerspectiveCamera) {
    try {
      this.visibility?.clip(cam);
      this.r.render(scene, cam);
    } finally {
      this.visibility?.restore();
    }
  }
  /** `shutter` is how long the shutter stays open, in seconds; 0 = no blur. */
  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera, dt: number, shutter: number) {
    // Like a real camera, the white balance follows the light: warm into the sun, neutral with the sun behind it.
    {
      const e = cam.matrixWorld.elements,
        away = Math.min(
          1,
          Math.max(
            0,
            0.15 + (e[8] * shared.uSun.value.x + e[9] * shared.uSun.value.y + e[10] * shared.uSun.value.z) * 1.1,
          ),
        ),
        k = this.cold ? 1 : 1 - Math.exp(-dt * 3),
        w = shared.uWB.value,
        n = shared.uNight.value;
      w.x += ((n ? 0.99 : 0.875 - 0.075 * away) - w.x) * k;
      w.z += ((n ? 1.05 : 1.28 + 0.16 * away) - w.z) * k;
    }
    const r = this.r;
    shared.uFilm.value = this.on ? 1 : 0;
    if (!this.on) {
      shared.uBias.value = 0;
      r.getDrawingBufferSize(this.s);
      shared.uPx.value = 2 / cam.projectionMatrix.elements[5] / this.s.y;
      shared.uSeen.value = null;
      shared.uTagZ.value.set(0, 0);
      r.setRenderTarget(null);
      cam.layers.enable(3);
      this.street(scene, cam);
      cam.layers.disable(3);
      this.cold = true;
      return;
    }
    this.size();
    shared.uBias.value = this.phone ? Math.max(-1, Math.log2(this.res)) : 0;
    this.t += dt;
    shared.uPx.value = 2 / cam.projectionMatrix.elements[5] / this.main.height;
    // Look through a slightly different spot in each pixel every frame.
    const halton = (i: number, b: number) => {
      let f = 1,
        q = 0;
      while (i > 0) {
        f /= b;
        q += f * (i % b);
        i = Math.floor(i / b);
      }
      return q;
    };
    this.n = (this.n + 1) % 16;
    shared.uFrame.value = this.n;
    this.jit.set(halton(this.n + 1, 2) - 0.5, halton(this.n + 1, 3) - 0.5);
    this.proj.copy(cam.projectionMatrix);
    cam.projectionMatrix.elements[8] -= (this.jit.x * 2) / this.main.width;
    cam.projectionMatrix.elements[9] -= (this.jit.y * 2) / this.main.height;
    r.setRenderTarget(this.main);
    this.street(scene, cam);
    cam.projectionMatrix.copy(this.proj);
    const calls = r.info.render.calls,
      tris = r.info.render.triangles,
      t0 = this.main.texture,
      d = this.main.depthTexture;
    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.inv.copy(this.vp).invert();
    if (this.at.distanceTo(cam.position) > 3 + dt * 60 || this.turn.angleTo(cam.quaternion) > 0.5) this.cold = true;
    const cut = this.cold;
    if (cut) this.was.copy(this.vp);
    this.cold = false;
    const e = cam.projectionMatrix.elements,
      W = this.hist[0].width,
      H = this.hist[0].height;
    if (this.rich) {
      const A = this.mAO.uniforms;
      A.d.value = d;
      A.px.value.set(1 / this.main.width, 1 / this.main.height);
      A.P.value.set(1 / e[0], 1 / e[5], e[8], e[9]);
      A.Z.value.set(e[10], e[14]);
      this.pass(this.mAO, this.ao);
      this.mAir.uniforms.d.value = d;
      this.mAir.uniforms.eye.value.copy(cam.position);
      this.pass(this.mAir, this.air);
    }
    const T = this.mTaa.uniforms,
      old = this.hist[this.hf],
      now = this.hist[(this.hf ^= 1)];
    T.t.value = t0;
    T.d.value = d;
    T.h.value = old.texture;
    T.ao.value = this.ao.texture;
    T.air.value = this.air.texture;
    T.M.value.multiplyMatrices(this.was, this.inv);
    T.px.value.set(1 / this.main.width, 1 / this.main.height);
    T.hpx.value.set(1 / W, 1 / H);
    T.jit.value.set(this.jit.x / this.main.width, this.jit.y / this.main.height);
    T.apx.value.set(1 / this.ao.width, 1 / this.ao.height);
    T.bpx.value.set(1 / this.air.width, 1 / this.air.height);
    T.cold.value = cut ? 1 : 0;
    {
      const near = this.nearest;
      near.length = 0;
      for (const o of this.riders)
        if (o.visible && o.parent && o.position.distanceToSquared(cam.position) < 3600) near.push(o);
      for (const o of this.carts) if (o.position.distanceToSquared(cam.position) < 3600) near.push(o);
      near.sort((a, b) => a.position.distanceToSquared(cam.position) - b.position.distanceToSquared(cam.position));
      for (let i = 0; i < 8; i++) {
        const o = near[i],
          c = T.RC.value[i] as THREE.Vector4;
        if (!o) {
          c.w = 0;
          continue;
        }
        const m = o.matrixWorld,
          was = this.past.get(o) ?? m,
          e = m.elements;
        c.set(e[12] + e[4] * 0.9, e[13] + e[5] * 0.9, e[14] + e[6] * 0.9, 1);
        (T.RM.value[i] as THREE.Matrix4)
          .multiplyMatrices(this.was, was)
          .multiply(this.mI.copy(m).invert())
          .multiply(this.inv);
      }
      for (const l of [this.riders, this.carts])
        for (const o of l) {
          const p = this.past.get(o);
          if (p) p.copy(o.matrixWorld);
          else this.past.set(o, o.matrixWorld.clone());
        }
    }
    T.rich.value = this.rich ? 1 : 0;
    this.pass(this.mTaa, now);
    const t = now.texture;
    const shut = cut ? 0 : Math.min(1.6, shutter / Math.max(dt, 0.004)),
      B = this.mBlur.uniforms;
    if (shut > 0) {
      B.d.value = d;
      B.M.value.copy(T.M.value);
      B.shut.value = shut;
      B.asp.value = cam.aspect;
      B.t.value = t;
      B.step_.value = 0;
      this.pass(this.mBlur, this.blur[0]);
      B.t.value = this.blur[0].texture;
      B.step_.value = 1;
      this.pass(this.mBlur, this.blur[1]);
    }
    const D = this.mDown.uniforms;
    let src: THREE.Texture = t,
      sw = W,
      sh = H;
    this.down.forEach((o, i) => {
      D.t.value = src;
      D.px.value.set((i ? 1 : 1.5) / sw, (i ? 1 : 1.5) / sh);
      D.first.value = i ? 0 : 1;
      this.pass(this.mDown, o);
      src = o.texture;
      sw = o.width;
      sh = o.height;
    });
    const U = this.mUp.uniforms;
    for (let i = LEVELS - 2; i >= 0; i--) {
      U.t.value = src;
      U.b.value = this.down[i].texture;
      U.px.value.set(1 / sw, 1 / sh);
      U.k.value = 0.62;
      this.pass(this.mUp, this.up[i]);
      src = this.up[i].texture;
      sw = this.up[i].width;
      sh = this.up[i].height;
    }
    const p = this.v.copy(shared.uSun.value).multiplyScalar(1000).add(cam.position).project(cam),
      front = this.v.z < 1 && Math.abs(p.x) < 1.2 && Math.abs(p.y) < 1.2,
      sx = p.x * 0.5 + 0.5,
      sy = p.y * 0.5 + 0.5;
    const E = this.mEye.uniforms,
      a = this.eye[this.flip],
      b = this.eye[(this.flip ^= 1)];
    shared.uEye.value = b.texture;
    E.t.value = this.down[LEVELS - 1].texture;
    E.d.value = d;
    E.p.value = a.texture;
    E.s.value.set(sx, sy, front && !shared.uFog.value && !shared.uNight.value ? 1 : 0);
    E.k.value = cut ? 1 : 1 - Math.exp(-dt * 1.8);
    this.pass(this.mEye, b);
    const O = this.mOut.uniforms;
    O.M.value.copy(T.M.value);
    O.shut.value = shut;
    O.t.value = t;
    O.d.value = d;
    O.b.value = this.up[0].texture;
    O.w.value = this.up[LEVELS - 2].texture;
    O.e.value = b.texture;
    O.mb.value = this.blur[1].texture;
    O.px.value.set(1 / W, 1 / H);
    O.sun.value.set(sx, sy);
    O.asp.value = cam.aspect;
    O.time.value = this.t % 10;
    this.pass(this.mOut, null);
    // Names are written on the finished picture, so they stay crisp; the depth of the street still hides them.
    shared.uSeen.value = d;
    shared.uTagZ.value.set(1 / W, 1 / H);
    shared.uFilm.value = 0;
    const ac = r.autoClear;
    r.autoClear = false;
    cam.layers.set(3);
    r.render(scene, cam);
    cam.layers.set(0);
    r.autoClear = ac;
    shared.uFilm.value = 1;
    this.was.copy(this.vp);
    this.at.copy(cam.position);
    this.turn.copy(cam.quaternion);
    r.info.render.calls = calls;
    r.info.render.triangles = tris;
  }
}
