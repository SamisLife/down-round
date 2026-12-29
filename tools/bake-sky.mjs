// Computes the sky once, slowly, on the graphics chip: sunlight scattering through real air, and light marched through a deck of broken cloud.
// The game only ever sees the finished picture. Writes data/art/sky/dawn.f32 (linear light, 3072 x 768, horizon to zenith).
import { writeFile, mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';
import { SUN_AZ, SUN_EL } from './sun.mjs';
const folder = new URL('../data/art/sky/', import.meta.url);
await mkdir(folder, { recursive: true });
const SMALL = !!process.env.SMALL,
  W = SMALL ? 1024 : 3072,
  H = W / 4,
  TILE = 128,
  sun = [Math.sin(SUN_AZ) * Math.cos(SUN_EL), Math.sin(SUN_EL), -Math.cos(SUN_AZ) * Math.cos(SUN_EL)];
const FRAG = `#version 300 es
precision highp float; uniform vec2 size; uniform vec3 sun; uniform float seed; out vec4 o;
const float RE = 6360e3, RA = 6420e3; const vec3 bR = vec3(5.8e-6, 13.5e-6, 33.1e-6); const float bM = 9e-6;
float h3(vec3 p) { p = fract(p * 0.1031 + seed); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y), mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
float w3(vec3 p) { vec3 i = floor(p), f = fract(p); float d = 1.0; for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) { vec3 g = vec3(x, y, z), q = g + vec3(h3(i + g), h3(i + g + 17.3), h3(i + g + 41.7)) - f; d = min(d, dot(q, q)); } return 1.0 - sqrt(d); }
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 6; i++) { s += a * n3(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
vec2 sph(vec3 p, vec3 d, float r) { float b = dot(p, d), c = dot(p, p) - r * r, k = b * b - c; if (k < 0.0) return vec2(1e9, -1e9); k = sqrt(k); return vec2(-b - k, -b + k); }
vec3 trans(vec3 p) { float L = sph(p, sun, RA).y, st = L / 24.0, r = 0.0, m = 0.0; for (int i = 0; i < 24; i++) { vec3 q = p + sun * (float(i) + 0.5) * st; float h = max(0.0, length(q) - RE); r += exp(-h / 8000.0) * st; m += exp(-h / 1200.0) * st; } return exp(-(bR * r + bM * 1.1 * m + vec3(0.65e-6, 1.88e-6, 0.085e-6) * r * 1.9)); }
vec3 air(vec3 p, vec3 d, float far, out vec3 T) { float mu = dot(d, sun), pR = 0.0597 * (1.0 + mu * mu), g = 0.78, pM = 0.1194 * (1.0 - g * g) * (1.0 + mu * mu) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5)); float L = min(far, sph(p, d, RA).y), st = L / 48.0, r = 0.0, m = 0.0; vec3 R = vec3(0.0), M = R; for (int i = 0; i < 48; i++) { vec3 q = p + d * (float(i) + 0.5) * st; float h = max(0.0, length(q) - RE), a = exp(-h / 8000.0) * st, b = exp(-h / 1200.0) * st; r += a * 0.5; m += b * 0.5; vec3 t = trans(q) * exp(-(bR * r + bM * 1.1 * m)); R += a * t; M += b * t; r += a * 0.5; m += b * 0.5; } T = exp(-(bR * r + bM * 1.1 * m + vec3(0.65e-6, 1.88e-6, 0.085e-6) * r * 1.6)); return 22.0 * (R * bR * pR + M * bM * pM); }
const float C0 = 1500.0, C1 = 2500.0, COV0 = ${process.argv[3] ?? 0.45}, COV1 = ${process.argv[4] ?? 0.66}, TURN = ${(((process.argv[5] ?? -16) * Math.PI) / 180).toFixed(4)};
/** Stratocumulus: rolls lined up across the wind, broken by wide gaps, eaten away at the edges. */
float cloud(vec3 p, float detail) { float y = p.y - RE, h = (y - C0) / (C1 - C0); if (h < 0.0 || h > 1.0) return 0.0; vec3 q = vec3(p.x * cos(TURN) - p.z * sin(TURN), y, p.x * sin(TURN) + p.z * cos(TURN)); // Wind shear pulls the cloud tops into thinner, ragged filaments.
  q.xz += vec2(420.0, -210.0) * h + (fbm(q * 0.0018) - 0.5) * vec2(470.0, 330.0);
  float big = fbm(vec3(q.x * 0.00029, 3.0, q.z * 0.00036)), roll = fbm(vec3(q.x * 0.00088 + big * 1.8, y * 0.0007, q.z * 0.0014)), cov = smoothstep(COV0, COV1, big * 0.58 + roll * 0.50); float base = smoothstep(0.0, 0.10, h), top = 1.0 - smoothstep(0.20 + 0.44 * cov, 0.40 + 0.60 * cov, h);
  float d = cov * base * top; if (d < 0.02) return 0.0; float bill = w3(q * 0.0021 + 5.0) * 0.6 + w3(q * 0.0047) * 0.3; d = d - (1.0 - bill) * 0.32; if (detail > 0.5) d -= (1.0 - (w3(q * 0.011) * 0.5 + w3(q * 0.026) * 0.3 + fbm(q * 0.035) * 0.5)) * 0.44; return max(0.0, d) * 0.020; }
float hg(float mu, float g) { return 0.0796 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5); }
void main() { vec2 uv = gl_FragCoord.xy / size; float az = uv.x * 6.2831853, el = uv.y * 1.5707963; vec3 d = vec3(cos(az) * cos(el), sin(el), sin(az) * cos(el)), p = vec3(0.0, RE + 60.0, 0.0), T; vec3 col = air(p, d, 1e9, T); float mu = dot(d, sun);
  // Thin high cirrus.
  { float t = sph(p, d, RE + 9000.0).y; vec3 q = p + d * t; vec2 s = q.xz * 0.00006; float w = fbm(vec3(s * vec2(1.0, 3.2) + fbm(vec3(s * 2.0, 1.0)) * 0.9, 7.0)), c = smoothstep(0.50, 0.86, w) * 0.40 * smoothstep(0.02, 0.2, d.y); vec3 L = trans(q) * 22.0 * (hg(mu, 0.75) * 0.32 + 0.022) + col * 0.6; vec3 a; vec3 near = air(p, d, t, a); col = mix(col, near + a * L * 1.2, c); }
  float t0 = sph(p, d, RE + C0).y, t1 = sph(p, d, RE + C1).y; if (t0 < 90000.0) { float n = 176.0, st = min(t1 - t0, 9000.0) / n, tr = 1.0, dist = 0.0, wt = 0.0; vec3 S = vec3(0.0), up = vec3(0.16, 0.22, 0.34) * 0.55, dn = vec3(0.34, 0.24, 0.16) * 0.30; vec3 ls = trans(p + d * t0) * 22.0;
    for (float i = 0.0; i < n; i++) { float t = t0 + (i + h3(vec3(gl_FragCoord.xy, 3.0))) * st; vec3 q = p + d * t; float k = cloud(q, 1.0); if (k <= 0.0) continue; float od = 0.0, ss = 28.0, u = 0.0; for (int j = 0; j < 9; j++) { u += ss; od += cloud(q + sun * (u - ss * 0.5), j < 4 ? 1.0 : 0.0) * ss; ss *= 1.65; }
      // Several bounces, each softer and less directional than the last.
      float light = 0.0, a = 1.0, b = 1.0, g = 0.80; for (int j = 0; j < 4; j++) { light += a * mix(hg(mu, g), hg(mu, -0.25), 0.22) * exp(-od * b); a *= 0.56; b *= 0.36; g *= 0.55; } float hh = clamp((q.y - RE - C0) / (C1 - C0), 0.0, 1.0); vec3 E = ls * light * 1.5 * (1.0 - 0.5 * exp(-k * 160.0)) + mix(dn, up, hh * 0.8 + 0.2) * (0.35 + 0.65 * hh); float tt = exp(-k * st); S += E * tr * (1.0 - tt); wt += tr * (1.0 - tt); dist += t * tr * (1.0 - tt); tr *= tt; if (tr < 0.004) break; }
    if (wt > 0.001) { vec3 a, near = air(p, d, dist / wt, a); vec3 c = near * wt + a * S; float fade = 1.0 - smoothstep(26000.0, 80000.0, t0); col = mix(col, col * tr + c, fade); } }
  o = vec4(col, 1.0); }`;
const b = await puppeteer.launch({
    executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    protocolTimeout: 300000,
  }),
  page = await b.newPage();
page.on('console', (m) => console.log(m.text()));
const seed = Number(process.argv[2] ?? 0.23);
await page.evaluate(
  ({ W, H, FRAG, sun, seed }) => {
    const c = document.createElement('canvas');
    c.width = c.height = 4;
    const g = c.getContext('webgl2');
    g.getExtension('EXT_color_buffer_float');
    const sh = (t, s) => {
        const x = g.createShader(t);
        g.shaderSource(x, s);
        g.compileShader(x);
        if (!g.getShaderParameter(x, g.COMPILE_STATUS)) console.log(g.getShaderInfoLog(x));
        return x;
      },
      p = g.createProgram();
    g.attachShader(
      p,
      sh(
        g.VERTEX_SHADER,
        '#version 300 es\nvoid main(){ gl_Position = vec4(vec2(gl_VertexID % 2, gl_VertexID / 2) * 4.0 - 1.0, 0.0, 1.0); }',
      ),
    );
    g.attachShader(p, sh(g.FRAGMENT_SHADER, FRAG));
    g.linkProgram(p);
    g.useProgram(p);
    const t = g.createTexture();
    g.bindTexture(g.TEXTURE_2D, t);
    g.texStorage2D(g.TEXTURE_2D, 1, g.RGBA32F, W, H);
    const f = g.createFramebuffer();
    g.bindFramebuffer(g.FRAMEBUFFER, f);
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0);
    g.viewport(0, 0, W, H);
    g.uniform2f(g.getUniformLocation(p, 'size'), W, H);
    g.uniform3f(g.getUniformLocation(p, 'sun'), ...sun);
    g.uniform1f(g.getUniformLocation(p, 'seed'), seed);
    g.enable(g.SCISSOR_TEST);
    window.G = g;
  },
  { W, H, FRAG, sun, seed },
);
const out = new Float32Array(W * H * 3),
  t0 = Date.now();
for (let y = 0; y < H; y += TILE)
  for (let x = 0; x < W; x += TILE) {
    const s = await page.evaluate(
        ({ x, y, T }) => {
          const g = window.G;
          g.scissor(x, y, T, T);
          g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
          const a = new Float32Array(T * T * 4);
          g.readPixels(x, y, T, T, g.RGBA, g.FLOAT, a);
          const u = new Uint8Array(a.buffer);
          let s = '';
          for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
          return btoa(s);
        },
        { x, y, T: TILE },
      ),
      q = Buffer.from(s, 'base64'),
      a = new Float32Array(q.buffer, q.byteOffset, q.length / 4);
    for (let j = 0; j < TILE; j++)
      for (let i = 0; i < TILE; i++)
        for (let k = 0; k < 3; k++) out[((H - 1 - y - j) * W + x + i) * 3 + k] = a[(j * TILE + i) * 4 + k];
  }
await b.close();
await writeFile(new URL(`${process.env.OUT ?? 'dawn'}.f32`, folder), Buffer.from(out.buffer));
let m = 0;
for (const v of out) m = Math.max(m, v);
console.log('sky', W, H, 'peak', m.toFixed(1), ((Date.now() - t0) / 1000).toFixed(1), 's');
