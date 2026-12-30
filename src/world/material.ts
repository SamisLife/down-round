// The look. One physically based surface shader for everything solid, one for leaves, one for window glass, plus sky and water.
// Sun shadows for the whole street are rendered once at load (see light.ts), so a frame costs no shadow passes beyond the rider's own.
import * as THREE from 'three';

export const TILES = 6;
/** Street lamps along the ride, one slot every thirty metres. */
export const LAMPS = 26;
const black = new THREE.DataArrayTexture(new Uint8Array([200, 200, 200, 255]), 1, 1, 1);
black.needsUpdate = true;
const flat = new THREE.DataArrayTexture(new Uint8Array([128, 128, 200, 255]), 1, 1, 1);
flat.needsUpdate = true;
export const shared = {
  uSun: { value: new THREE.Vector3(0, 1, 0) },
  uSunCol: { value: new THREE.Vector3(4, 3, 2) },
  uSH: { value: Array.from({ length: 9 }, () => new THREE.Vector3()) },
  uSky: { value: null as THREE.Texture | null },
  uEnv: { value: null as THREE.Texture | null },
  uEnvK: { value: 0 },
  uOut: { value: 0 },
  uAlb: { value: black as THREE.Texture },
  uNrm: { value: flat as THREE.Texture },
  uLeaf: { value: null as THREE.Texture | null },
  uLightMap: { value: null as THREE.Texture | null },
  uRegion: { value: new THREE.Vector4(0, 0, 1, 1) },
  uShadow: { value: null as THREE.Texture | null },
  uSM: { value: Array.from({ length: TILES }, () => new THREE.Matrix4()) },
  uSeg: { value: new THREE.Vector4(1, -1e9, 0, 1e9) },
  uSegA: { value: new THREE.Vector3(1, 0, 0) },
  uTexel: { value: new THREE.Vector2(1, 1) },
  uDyn: { value: null as THREE.Texture | null },
  uDynM: { value: new THREE.Matrix4() },
  uDynOn: { value: 0 },
  /** A lit room: a box (world to -1..1) and how bright its lamps are. */
  uRoom: { value: new THREE.Matrix4() },
  uRoomK: { value: 0 },
  /** The camera's exposure from the last frame. */
  uEye: { value: null as THREE.Texture | null },
  /** Fog: how thick (one over metres), its colour away from the sun, and what the sun adds when you look into it. */
  uFog: {
    value: 0,
  },
  uFogA: { value: new THREE.Vector3(0.5, 0.56, 0.63) },
  uFogB: { value: new THREE.Vector3(2.62, 1.49, 0.71) },
  /** After dark: the lamps (where, and how bright), how to find the nearest from a place on the street, and the light on your handlebars. */
  uNight: { value: 0 },
  uLamp: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) },
  uLampA: { value: new THREE.Vector4(1, 0, 0, 0) },
  uHead: { value: new THREE.Vector4() },
  uHeadDir: { value: new THREE.Vector3(1, 0, 0) },
  /** Which of sixteen: noise that changes every frame averages out. */
  uFrame: { value: 0 },
  /** How wide a pixel is, a metre away. */
  uPx: { value: 0.001 },
  /** Depth of the finished picture, for what is written over it. */
  uSeen: { value: null as THREE.Texture | null },
  uTagZ: { value: new THREE.Vector2() },
  uSnow: { value: 0 },
  /** Rain: everything shines, and the cloud is dark. */
  uWet: { value: 0 },
  uHi: { value: 1 },
  /** The street may be drawn smaller than it is shown, and earlier frames fill in the rest. Its pictures are then read as sharp as the finished size deserves. */
  uBias: { value: 0 },
  uTime: { value: 0 },
  uHaze: { value: 0.00112 },
  uExposure: { value: 1 },
  uFilm: { value: 0 },
  uWB: { value: new THREE.Vector3(0.875, 0.985, 1.28) },
  uSkyK: { value: 0 },
  uWind: { value: 0 },
  uEnv2: { value: null as THREE.Texture | null },
  uEnvMix: { value: 0 },
};

/** Scene light is stored under a square-root curve: r = c / (1 + c), kept as sqrt(r). */
export const DECODE = 'vec3 lin(vec3 e) { e *= e; return e / max(vec3(0.004), 1.0 - e); }';
/** Light to display colour: a filmic curve with cool shadows and warm highlights. */
export const GRADE = /* glsl */ `
vec3 aces(vec3 c) { c = mat3(0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c; c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081); return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0.0, 1.0); }
uniform vec3 uWB;
vec3 film(vec3 c) { c *= uWB; c = aces(c * 1.10); c = mix(c, c * c * (3.0 - 2.0 * c), 0.24); float l = dot(c, vec3(0.3, 0.59, 0.11)); c = max(vec3(0.0), mix(vec3(l), c, 1.15)); c = mix(c * vec3(0.865, 0.99, 1.18), c * vec3(1.035, 1.0, 0.955), smoothstep(0.0, 0.55, l)); return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0031308)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }`;
/** Clear for the first few metres, then it closes in fast. The low sun lights it up from behind. */
export const FOG = /* glsl */ `
uniform float uFog; uniform vec3 uFogA, uFogB;
float fogAt(float d) { float x = d * uFog; return 1.0 - exp(-x * sqrt(x)); }
vec3 fogCol(vec3 v, vec3 sun) { float m = max(0.0, dot(v, sun)); return uFogA * (0.86 + 0.30 * max(0.0, v.y)) + uFogB * (0.20 * m * m + 0.34 * pow(m, 7.0) + 0.75 * pow(m, 60.0)); }`;
export const COMMON = /* glsl */ `${FOG}
uniform vec3 uSun, uSunCol, uSH[9], uSegA; uniform sampler2D uSky; uniform samplerCube uEnv; uniform samplerCube uEnv2; uniform float uFilm, uEnvMix, uSkyK, uSnow, uWet; uniform float uEnvK, uOut, uHi, uHaze, uExposure, uDynOn, uTime; uniform float uNight, uFrame; uniform vec4 uLamp[${LAMPS}], uLampA, uHead; uniform vec3 uHeadDir;

#ifdef RAW_SHADOW
uniform highp sampler2D uShadow, uDyn; float shade(highp sampler2D t, vec3 p) { vec2 n = vec2(textureSize(t, 0)), q = p.xy * n - 0.5, f = fract(q); ivec2 i = ivec2(floor(q)); vec4 z = step(vec4(p.z), vec4(texelFetch(t, i, 0).r, texelFetch(t, i + ivec2(1, 0), 0).r, texelFetch(t, i + ivec2(0, 1), 0).r, texelFetch(t, i + ivec2(1, 1), 0).r)); return mix(mix(z.x, z.y, f.x), mix(z.z, z.w, f.x), f.y); }
/** A soft edge from nine samples. Four taps in between texels, each compared by hand, would need sixteen. */
float soft(highp sampler2D t, vec3 p) { vec2 q = p.xy * vec2(textureSize(t, 0)), f = fract(q) - 0.5, a = 0.5 * (0.5 - f) * (0.5 - f), b = 0.75 - f * f, c = 0.5 * (0.5 + f) * (0.5 + f); ivec2 i = ivec2(floor(q)); vec3 x = vec3(a.x, b.x, c.x), z = vec3(p.z);
#define ROW(y) dot(x, step(z, vec3(texelFetch(t, i + ivec2(-1, y), 0).r, texelFetch(t, i + ivec2(0, y), 0).r, texelFetch(t, i + ivec2(1, y), 0).r)))
  return a.y * ROW(-1) + b.y * ROW(0) + c.y * ROW(1); }
float quick(highp sampler2D t, vec3 p) { return step(p.z, texelFetch(t, ivec2(p.xy * vec2(textureSize(t, 0))), 0).r); }
#else
#define quick shade
uniform highp sampler2DShadow uShadow; uniform highp sampler2DShadow uDyn; float shade(highp sampler2DShadow t, vec3 p) { return texture(t, p); }
#endif
 uniform mat4 uSM[${TILES}]; uniform mat4 uDynM; uniform vec4 uSeg; uniform vec2 uTexel; uniform float uFar;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
/** Snow cloud: one low grey lid, a little lumpy, with the sun only a warm place in it. */
vec3 snowSky(vec3 d, vec3 t) { float l = dot(t, vec3(0.3, 0.59, 0.11)), cl = smoothstep(0.10, 0.75, l / (1.0 + l)), up = clamp(d.y, 0.0, 1.0), m = max(dot(d, uSun), 0.0); return mix(vec3(0.70, 0.735, 0.785), vec3(0.42, 0.465, 0.53), pow(up, 0.55)) * (0.86 + 0.24 * cl) + vec3(1.0, 0.68, 0.38) * (0.24 * pow(m, 4.0) + 0.55 * pow(m, 22.0) + 0.5 * pow(m, 160.0)); }
/** The same clouds with the sun gone: blue-black overhead, the glow of the city low down, silver round the moon. */
vec3 nightSky(vec3 d, vec3 t) { float l = dot(t, vec3(0.3, 0.59, 0.11)), cl = smoothstep(0.18, 0.75, l / (1.0 + l)), up = clamp(d.y, 0.0, 1.0), m = max(dot(d, uSun), 0.0); vec3 c = mix(vec3(0.052, 0.070, 0.128), vec3(0.010, 0.017, 0.046), pow(up, 0.42)) * (0.75 + 0.55 * cl); return c + vec3(0.115, 0.066, 0.034) * exp(-up * 8.0) + vec3(0.20, 0.25, 0.36) * (0.25 + 0.75 * cl) * (0.55 * pow(m, 40.0) + 0.10 * pow(m, 6.0)); }
vec3 skyAt(vec3 d, float lod) { vec2 uv = vec2(atan(d.z, d.x) * 0.15915494, clamp(asin(clamp(d.y, 0.0, 1.0)) * 0.63661977, 0.004, 0.996)); vec3 t = pow(textureLod(uSky, uv, lod > 0.0 ? lod + uSkyK : 0.0).rgb, vec3(2.2)); t = t / max(vec3(0.06), 1.0 - t); if (uNight > 0.5) return nightSky(d,t);
  if (uSnow > 0.0) return mix(t,snowSky(d,t),uSnow);
  if (uWet > 0.0) { vec3 g = snowSky(d,t); float l_ = dot(t, vec3(0.3,0.59,0.11)), lump = smoothstep(0.15,0.85,l_ / (1.0 + l_)); g = mix(g, vec3(dot(g, vec3(0.3,0.59,0.11))) * vec3(0.96,1.0,1.05), 0.7); return mix(t, g * (0.17 + 0.26 * lump), 0.95 * uWet); }
  // Cool open sky above the warm layer of haze, leaving the sun core white.
  float clearSky = smoothstep(0.04,0.44,d.y) * (1.0 - smoothstep(0.55,0.99,dot(d,uSun)));
  return t * mix(vec3(1.03,0.98,0.96), vec3(0.52,0.82,1.18), clearSky); }
/** 1 = in sun. Uses the crisp street atlas where it covers, the baked value elsewhere. */
float sunlight(vec3 w, vec3 n, float baked) {
  float s = baked; vec3 q = w + n * 0.05 + uSun * 0.04; float f = dot(q, uSegA) * uSeg.x + uSeg.y; int i = int(floor(f));
  if (f >= 0.0 && i < ${TILES}) { vec3 p = (uSM[i] * vec4(q, 1.0)).xyz; vec2 e = min(p.xy, 1.0 - p.xy);
    if (min(e.x, e.y) > 0.004 && p.z < 1.0) { vec2 a = (vec2(float(i % 3), float(i / 3)) + p.xy) / vec2(3.0, 2.0); float z = p.z - 0.00022;
#ifdef RAW_SHADOW
      if (uHi > 0.5) s = soft(uShadow, vec3(a, z));
#else
      if (uHi > 0.5) { float r = hash(gl_FragCoord.xy * 0.731 + uFrame * 3.17) * 6.283; vec2 d = vec2(cos(r), sin(r)) * uTexel * 1.7, k = vec2(-d.y, d.x) * vec2(uTexel.x / uTexel.y, uTexel.y / uTexel.x);
        s = 0.25 * (shade(uShadow, vec3(a + d, z)) + shade(uShadow, vec3(a - d, z)) + shade(uShadow, vec3(a + k * 0.6, z)) + shade(uShadow, vec3(a - k * 0.6, z))); }
#endif
      else s = shade(uShadow, vec3(a, z)); s = mix(baked, s, smoothstep(0.004, 0.05, min(e.y, 1.0))); } }
  if (uDynOn > 0.5) { vec3 p = (uDynM * vec4(w + n * 0.012, 1.0)).xyz; vec2 e = min(p.xy, 1.0 - p.xy); if (min(e.x, e.y) > 0.01 && p.z < 1.0) { 
#ifdef RAW_SHADOW
    s = min(s, soft(uDyn, vec3(p.xy, p.z - 0.0007)));
#else
    vec2 d = vec2(0.0011, 0.0); s = min(s, 0.25 * (shade(uDyn, vec3(p.xy + d.xy, p.z - 0.0007)) + shade(uDyn, vec3(p.xy - d.xy, p.z - 0.0007)) + shade(uDyn, vec3(p.xy + d.yx, p.z - 0.0007)) + shade(uDyn, vec3(p.xy - d.yx, p.z - 0.0007))));
#endif
  } }
  return s * (1.0 - 0.62 * min(1.0, uFog * 40.0)) * (1.0 - (0.66 * uSnow + 0.74 * uWet) * (1.0 - uNight)); // not much of the sun gets through fog, or snow cloud
}
vec3 ambient(vec3 n) { return 1.45 * max(vec3(0.0), uSH[0] + uSH[1] * n.y + uSH[2] * n.z + uSH[3] * n.x + uSH[4] * n.x * n.y + uSH[5] * n.y * n.z + uSH[6] * (3.0 * n.z * n.z - 1.0) + uSH[7] * n.x * n.z + uSH[8] * (n.x * n.x - n.y * n.y)); }
/** The street was photographed on a clear day. Under snow cloud the same light is greyer, and there is more of it from below. */
vec3 overcast(vec3 c) { if (uWet > 0.0 && uNight < 0.5) return mix(c, vec3(dot(c, vec3(0.3, 0.59, 0.11))) * vec3(0.92, 1.0, 1.10), 0.66 * uWet) * (1.0 - 0.12 * uWet); return uSnow > 0.0 && uNight < 0.5 ? mix(c, vec3(dot(c, vec3(0.3, 0.59, 0.11))) * vec3(0.93, 1.0, 1.10), 0.72 * uSnow) * (1.0 + 0.45 * uSnow) : c * (1.0 + 0.5 * uSnow); }
vec3 mirror(vec3 r, float rough, vec3 amb) { if (uEnvK < 0.5) return mix(vec3(dot(amb, vec3(0.33))) * vec3(1.05, 1.0, 0.94), amb, 0.25) * 0.5; // houses hide most of the sky until the street has been photographed
  float l = sqrt(rough) * 5.5; return overcast(mix(textureLod(uEnv, r, l).rgb, textureLod(uEnv2, r, l).rgb, uEnvMix)); }
/** Sky light, plus what the street itself throws back: brick warms whatever stands near it. */
vec3 fill(vec3 n) { vec3 a = ambient(n) * (uNight > 0.5 ? 1.0 : 1.22); if (uEnvK >= 0.5) a = mix(a, mix(textureLod(uEnv, n, 5.2).rgb, textureLod(uEnv2, n, 5.2).rgb, uEnvMix), 0.50); return overcast(a); }
float ggx(float nh, float nv, float nl, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (3.14159 * d * d) * 0.25 / mix(nl * nv, 1.0, a * 0.5 + 0.02); }
vec2 envBrdf(float nv, float r) { vec4 q = r * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04); float a = min(q.x * q.x, exp2(-9.28 * nv)) * q.x + q.y; return vec2(-1.04, 1.04) * a + q.zw; }
/** One lamp: warm light falling from a pole. It has died away before the next slot takes over, so nothing pops. */
vec3 oneLamp(int i, vec3 w, vec3 n, vec3 v, vec3 base, vec3 f0, float rough, float wrap) { if (i < 0 || i >= ${LAMPS}) return vec3(0.0); vec4 L = uLamp[i]; vec3 l = L.xyz - w; float q = dot(l, l), k = 1.0 - q / 784.0; if (L.w <= 0.0 || k <= 0.0) return vec3(0.0); l *= inversesqrt(q);
  float a = dot(n, l), nl = clamp((a + wrap) / (1.0 + wrap), 0.0, 1.0), nv = max(dot(n, v), 0.02); vec3 h = normalize(v + l); return vec3(1.0, 0.60, 0.28) * (L.w * k * k / (q + 2.0) * smoothstep(-0.12, 0.30, l.y) * 1.25 / (0.25 + max(l.y, 0.0))) * nl * (base + (f0 + (1.0 - f0) * pow(1.0 - max(dot(v, h), 0.0), 5.0)) * min(ggx(max(dot(n, h), 0.0), nv, nl, max(0.05, rough * rough)), 24.0) * 1.6); }
vec3 lamps(vec3 w, vec3 n, vec3 v, vec3 base, vec3 f0, float rough, float wrap) { int i = int(floor(dot(w.xz, uLampA.xy) * uLampA.z + uLampA.w)); vec3 c = oneLamp(i, w, n, v, base, f0, rough, wrap) + oneLamp(i + 1, w, n, v, base, f0, rough, wrap);
  if (uHead.w > 0.0) { vec3 l = uHead.xyz - w; float q = dot(l, l); l *= inversesqrt(max(q, 1e-4)); float s = smoothstep(0.90, 0.992, dot(-l, uHeadDir)); if (s > 0.0) c += vec3(0.92, 0.97, 1.0) * uHead.w * s / (q + 6.0) * clamp((dot(n, l) + 0.10 + wrap) / (1.1 + wrap), 0.0, 1.0) * base; } return c; }
${GRADE}
/** Haze thickens low over the city and glows toward the sun, then the film curve. */
vec4 finish(vec3 c, vec3 w, float alpha, float cap) {
  vec3 v = w - cameraPosition; float d = length(v); v /= d; float h = exp(-max(0.0, 0.5 * (w.y + cameraPosition.y) - 20.0) * 0.006), toSun = max(0.0, dot(v, uSun));
  float f = min(cap, 1.0 - exp(-d * uHaze * h * (0.47 + 0.38 * pow(toSun, 6.0)))); if (f > 0.002) c = mix(c, skyAt(vec3(v.x, max(0.06, v.y * 0.6), v.z), 4.5) * (uNight > 0.5 ? vec3(0.95) : mix(vec3(0.60, 0.74, 0.96), vec3(1.0, 0.92, 0.80), smoothstep(0.45, 1.0, toSun))), f);
  if (uFog > 0.0 && uOut < 0.5) { float bank = uHi > 0.5 ? 0.80 + 0.42 * noise(w.xz * 0.055 + vec2(uTime * 0.10, uTime * 0.045)) : 1.0; c = mix(c, fogCol(v, uSun), d < 0.1 ? 1.0 - exp(-uFog * 26.0 / max(0.03, v.y)) : fogAt(d * bank)); }
  if (uOut > 0.5) return vec4(min(c, vec3(24.0)), alpha);
  c *= uExposure; if (uFilm > 0.5) { c = min(c, vec3(180.0)); return vec4(sqrt(c / (1.0 + c)), alpha); }
  return vec4(film(c * 1.12) + (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 160.0, 1.0);
}`;

export interface MatOpts {
  map?: THREE.Texture; // a sign or label instead of a surface layer
  lightmap?: boolean; // ground: baked sun and sky light by world position
  color?: THREE.ColorRepresentation;
  opacity?: number;
  double?: boolean;
  offset?: number;
  haze?: number; // most haze this surface can take; low keeps far landmarks readable
  boxUv?: boolean; // distant houses: windows repeat with the size of the box
  splat?: THREE.Texture; // the ground: a map picture picks between grass, paving and asphalt
  skin?: boolean; // a dressed body: folds in the cloth, a print on the shirt
  print?: THREE.Texture;
  raceKit?: boolean;
  coat?: boolean;
  worn?: boolean;
  buried?: boolean; // completely covered when it snows
  vinyl?: boolean; // printed signs and ramps, with a minimum brightness for legibility
  ghost?: boolean;
  travels?: boolean; // rides along with you: neither smeared nor laid over its own past
  poses?: boolean; // baked in two poses, each instance anywhere between them
  still?: boolean; // moves with the camera, so the shutter does not smear it
}
const VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
attribute vec3 color; attribute vec4 aM; attribute vec2 aL; uniform vec3 uColor;
varying vec3 vCol, vW, vN; varying vec2 vUv, vL; varying vec3 vM;
#ifdef COAT
varying vec3 vCoat;
#endif
#ifdef SKIN
varying vec4 vRef; uniform float uWind, uTime;
#endif
#ifdef POSES
attribute vec3 aP2, aN2, aRef; attribute float aD;
#else
#define aRef position
#endif
void main() {
  vec4 p = vec4(position, 1.0); vec3 n = normal, ic = uColor;
#ifdef POSES
  p.xyz = mix(position, aP2, aD); n = normalize(mix(normal, aN2, aD));
#endif
#ifdef COAT
  vCoat=position;
#endif
  vUv = uv; vM = aM.xyz * vec3(255.0, 1.0, 1.0); vL = aL;
#ifdef SKIN
  vRef = vec4(aRef, aM.w); float loose = (1.0 - smoothstep(1.0, 1.42, aRef.y)) * aM.w; p.xyz += normal * loose * uWind * (0.0035 * sin(position.y * 46.0 + position.z * 19.0 - uTime * 41.0) + 0.003 * sin(position.y * 23.0 - position.z * 37.0 - uTime * 29.0) + 0.006);
#endif
#ifdef USE_SKINNING
  mat4 bx = getBoneMatrix(skinIndex.x), by = getBoneMatrix(skinIndex.y), bz = getBoneMatrix(skinIndex.z), bw = getBoneMatrix(skinIndex.w);
  mat4 sk = bx * skinWeight.x + by * skinWeight.y + bz * skinWeight.z + bw * skinWeight.w; sk = bindMatrixInverse * sk * bindMatrix; p = sk * p; n = mat3(sk) * n;
#endif
#ifdef USE_INSTANCING
  mat3 im = mat3(instanceMatrix); vec3 sc = vec3(dot(im[0], im[0]), dot(im[1], im[1]), dot(im[2], im[2])); p = instanceMatrix * p; n = im * (n / sc);
  #ifdef BOX_UV
    vec3 size = sqrt(sc); float side = abs(normal.x) > 0.5 ? size.z : size.x; vUv = abs(normal.y) > 0.5 ? vec2(0.02) : uv * vec2(max(1.0, floor(side / 3.3 + 0.5)), max(1.0, floor(size.y / 3.2 + 0.5)));
  #endif
#endif
#ifdef USE_INSTANCING_COLOR
  ic *= instanceColor;
#endif
  vec4 w = modelMatrix * p; vW = w.xyz; vN = normalize(mat3(modelMatrix) * n); vCol = color * mix(vec3(1.0), ic, aM.w);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FRAG = /* glsl */ `
${COMMON}
uniform float uBias;
#define crisp(t, p) texture(t, p, uBias)
uniform sampler2DArray uAlb, uNrm; uniform mat4 uRoom; uniform float uRoomK; uniform vec3 uKind; uniform float uBare; uniform float uStill; uniform float uOpacity, uCap; uniform sampler2D uMap, uLightMap, uSplat; uniform vec4 uRegion;
varying vec3 vCol, vW, vN; varying vec2 vUv, vL; varying vec3 vM;
#ifdef COAT
varying vec3 vCoat;
#endif
#ifdef SKIN
varying vec4 vRef; uniform float uWind, uRaceKit; uniform vec3 uColor;
float crease(vec2 p) { float n = 1.0 - abs(noise(p) * 2.0 - 1.0); return n * n; }
/** Height of the folds, in centimetres. Shirts drag diagonally from the armpits to the waist; jeans crumple across hips and knees. */
float folds(vec3 p, float shirt) {
  float side = p.x * 11.0, w = noise(p.zy * vec2(7.0, 5.0) + side);
  float a = crease(vec2(p.z * 7.0 + side, (p.y - abs(p.z) * 0.75) * 15.0) + w * 1.6) * 0.75 + crease(vec2(p.z * 17.0 + w * 2.0 + side, (p.y + abs(p.z) * 0.5) * 21.0 + 5.0)) * 0.34 + uWind * 0.30 * (1.0 - smoothstep(1.05, 1.35, p.y)) * crease(vec2(p.z * 9.0 + w * 3.0, p.y * 24.0 + uTime * 9.0));
  float b = crease(vec2((p.z + p.x) * 9.0, p.y * 27.0 + w * 3.5)) * (0.22 + 0.55 * exp(-49.0 * (p.y - 0.50) * (p.y - 0.50)) + 0.45 * smoothstep(0.76, 0.92, p.y) + 0.55 * (1.0 - smoothstep(0.10, 0.24, p.y))) + 0.14 * crease(p.zy * vec2(26.0, 48.0) + w * 2.0);
  return mix(b, a, shirt);
}
#endif
void main() {
  vec3 N = normalize(vN), V = normalize(cameraPosition - vW), base = vCol, weave = vec3(1.0); if (!gl_FrontFacing) N = -N; float rough = vM.y, metal = vM.z, ao = vL.y, lit = vL.x; vec3 G = N, glow = vec3(0.0); float drift = 0.0;
#ifdef USE_TEX
  vec4 t = crisp(uMap, vUv); base *= t.rgb;
  if (uKind.z > 0.5) {
    // The sign canvases contain display colours. Darken the rolled edge and scuff the laminate.
    vec2 edge = min(vUv,1.0-vUv);
    float seam = smoothstep(0.0,0.015,min(edge.x,edge.y));
    vec2 at = vUv * vec2(4.0,3.25);
    float wear = noise(at * 2.0) * 0.4 + noise(at * 27.0) * 0.6;
    base = base * base * (0.7 + 0.36 * wear) * (0.57 + 0.43 * seam);
    rough = 0.74 + 0.17 * wear;
  }
  #ifdef BOX_UV
  rough = t.a < 0.5 ? 0.12 : 0.85;
  { vec2 id = floor(vUv), f = fract(vUv); float h = hash(id + floor(vW.xz * 0.02)); if (uNight > 0.5 && t.a < 0.5 && h > 0.52) glow = mix(vec3(1.0, 0.62, 0.30), vec3(0.75, 0.88, 1.0), step(0.90, h)) * (0.12 + 0.75 * fract(h * 37.0)); float al = dot(vW.xz, vec2(-G.z, G.x)); // no two windows or walls alike
    if (t.a < 0.5) base = h < 0.35 ? vec3(0.30, 0.28, 0.25) * (0.5 + 0.5 * step(fract(h * 17.0), f.y)) : base * (0.5 + h); else { base = mix(base, vec3(dot(base, vec3(0.333))), 0.35) * 0.72 * (0.74 + 0.34 * noise(vec2(al * 0.21, vW.y * 0.2))) * (0.86 + 0.20 * noise(vec2(al * 1.7, vW.y * 0.33))); base *= 1.0 - 0.35 * step(0.95, f.y); } }
  #endif
#elif defined(SPLAT)
  vec3 k = texture2D(uSplat, vUv).rgb; float m = noise(vW.xz * 0.21) * 0.5 + noise(vW.xz * 1.7) * 0.5; vec2 g = vW.xz; float bank = (1.0 - smoothstep(0.80, 0.93, G.y)); k = mix(k, vec3(0.0, 1.0, 0.0), bank); // steep banks are always planted
  vec3 gr = crisp(uAlb, vec3(g * 0.31, 6.0)).rgb * mix(vec3(0.37, 0.36, 0.26), vec3(0.56, 0.49, 0.36), m), pv = crisp(uAlb, vec3(g * 0.28, 5.0)).rgb * 0.92, rd = crisp(uAlb, vec3(g * 0.2, 4.0)).rgb;
  base = gr * k.g + pv * k.r + rd * k.b; rough = 0.9; if (uHi > 0.5) { vec3 q = crisp(uNrm, vec3(g * 0.31, 6.0)).rgb; N = normalize(N + vec3(q.x - 0.5, 0.0, 0.5 - q.y) * 1.6 * k.g); }
#else
  if (vM.x < 200.0) { vec3 uv = vec3(vUv, vM.x), a = crisp(uAlb, uv).rgb, q = crisp(uNrm, uv).rgb; if (vM.x > 2.5 && vM.x < 5.5) a = mix(a, vec3(dot(a, vec3(0.3, 0.59, 0.11))) * vec3(1.02, 1.0, 0.97), 0.62); /* the scans of paving are redder than city concrete */ if (vM.x == 2.0) a = mix(a, vec3(dot(a, vec3(0.3, 0.59, 0.11))) * vec3(1.12, 1.0, 0.93), 0.34) * 1.12; weave = a; base *= a; rough = rough > 0.0 ? rough * (0.6 + 0.5 * q.z) : q.z;
    if (uHi > 0.5) { vec3 dx = dFdx(vW), dy = dFdy(vW); vec2 ux = dFdx(vUv), uy = dFdy(vUv); vec3 T = cross(dy, N) * ux.x + cross(N, dx) * uy.x, B = cross(dy, N) * ux.y + cross(N, dx) * uy.y; float s = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20)); q = q * 2.0 - 1.0; N = normalize(N * sqrt(max(0.04, 1.0 - dot(q.xy, q.xy))) + (T * q.x + B * q.y) * s); }
  }
#endif
#ifdef SKIN
  // Seam locations live in bind space, so the ink, piping and cloth all bend together.
  if (vM.x > 8.5 && vM.x < 10.5) {
    vec3 p = vRef.xyz;
    float shirt = step(0.5, vRef.w), h = folds(p, shirt);
    vec3 dx = dFdx(vW), dy = dFdy(vW), r1 = cross(dy, N), r2 = cross(N, dx);
    float det = dot(dx, r1);
    vec3 gr = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
    N = normalize(N - 0.006 * gr / max(1e-10, abs(det)));
    ao *= 0.72 + 0.32 * clamp(h, 0.0, 1.0);
    rough = max(rough, 0.66);
    if (shirt > 0.5) {
      float panel = abs(p.z) + 0.31 * (p.y - 1.32);
      float edge = max(fwidth(panel), 0.001);
      if (uRaceKit > 0.5) {
        vec3 navy = vec3(0.018,0.032,0.056);
        vec3 dye = mix(vec3(0.99,0.928,0.79), uColor, smoothstep(0.19-edge,0.19+edge,panel));
        float stripe = abs(panel - 0.266);
        dye = mix(dye, navy, 1.0-smoothstep(0.013-edge,0.013+edge,stripe));
        dye = mix(dye, vec3(0.97,0.87,0.68), 1.0-smoothstep(0.004-edge,0.004+edge,abs(stripe-0.023)));
        float waist = p.y - 0.99 + abs(p.z) * 0.15;
        dye = mix(dye, uColor, 1.0-smoothstep(-0.004,0.004,waist));
        dye = mix(dye, navy, 1.0-smoothstep(0.008,0.014,abs(waist-0.021)));
        base = dye * weave;
      }
      vec2 q = vec2(p.z / 0.33 + 0.5, (p.y - 1.057) / 0.395);
      vec4 pr = crisp(uMap, clamp(q,0.0,1.0));
      if (p.x < 0.015) base = mix(base, pr.rgb, pr.a * 0.97);
    } else {
      // Faded denim at the knees, shadow under the jersey and around each cuff.
      base *= 1.02 + 0.36 * exp(-65.0 * (p.y-0.53)*(p.y-0.53));
      ao *= (1.0 - 0.4 * smoothstep(0.82,0.94,p.y)) * (0.68 + 0.32*smoothstep(0.08,0.16,p.y));
    }
  } else if (vM.x > 7.5 && vM.x < 8.5 && vRef.y < 0.13) {
    // Contrasting heel tabs and a suede panel behind the laces.
    vec3 p = vRef.xyz;
    float heel = 1.0-smoothstep(-0.03,0.002,p.x);
    base = mix(base,vec3(0.40,0.12,0.045),heel*smoothstep(0.045,0.054,p.y));
    base += vec3(0.14,0.125,0.10)*(1.0-smoothstep(0.005,0.009,abs(p.x+0.75*p.y-0.136)));
  } else if (vM.x > 200.0 && vRef.y > 0.9) {
    // Skin picks up warm bounced light along the inside of the arms.
    base *= vec3(1.03,0.97,0.91);
    ao *= 1.0 - 0.36 * smoothstep(1.50,1.65,vRef.y);
  }
#endif
#if defined(GROUND) || defined(SPLAT)
  if (uKind.x > 0.5) { vec4 l = texture2D(uLightMap, (vW.xz - uRegion.xy) * uRegion.zw); lit = l.r; ao *= l.g; float m = noise(vW.xz * 0.45) * 0.6 + noise(vW.xz * 2.3) * 0.4, big = noise(vW.xz * 0.11 + 3.0), grit = noise(vW.xz * 21.0);
#ifndef SPLAT
    // Four lanes of tyre polish, a dark drip line between them, grime against the kerb, and cracks that wander.
    if (vM.x > 2.5 && vM.x < 4.5) { float d = abs(vUv.x * (vM.x < 3.5 ? 3.4 : 4.5)), s = vUv.y * (vM.x < 3.5 ? 3.4 : 4.5), wob = noise(vec2(s * 0.13, d)) * 0.35, l = abs(d - 1.9 + wob * 0.4), tr = exp(-11.56 * (l - 0.78) * (l - 0.78)), oil = exp(-pow(l * 3.6, 2.0)); if (oil > 0.001) oil *= smoothstep(0.25, 0.75, noise(vec2(s * 0.5, 3.0)));
      // Noise is the dear part of the road, so none is worked out where it would come to nothing.
      float cr = smoothstep(0.50, 0.72, noise(vW.xz * 0.31 + 60.0)), gutter = smoothstep(4.1, 5.2, d), patch_ = step(0.80, hash(floor(vec2(s * 0.12, vUv.x * 1.1) + 0.5)));
      if (cr > 0.0) { vec2 q = vW.xz * vec2(0.16, 0.42) + vec2(noise(vW.xz * 1.9), noise(vW.xz * 1.9 + 17.0)) * 0.34 + vec2(noise(vW.xz * 7.7), noise(vW.xz * 7.7 + 9.0)) * 0.13 + vec2(grit, noise(vW.zx * 23.0)) * 0.035; cr *= (1.0 - smoothstep(0.0015, 0.0075, abs(noise(q) - 0.5))) * (0.35 + 0.65 * grit); }
      if (gutter > 0.0) gutter *= 0.4 + noise(vW.xz * 1.3);
      base *= (1.0 - 0.20 * tr) * (1.0 - 0.38 * oil) * (1.0 - 0.62 * cr) * (1.0 - 0.42 * gutter) * (1.0 - 0.16 * patch_); // Coarse aggregate stays visible under grazing sunlight. Fine grit fades before it aliases.
      // Traffic burnishes long strips of binder between the aggregate.
      // Reuse the road coordinates so the polish follows bends and grades.
      float close = 1.0 - smoothstep(5.0, 24.0, distance(vW,cameraPosition));
      float streak = noise(vec2(d*8.0+wob, s*0.37));
      float polish = smoothstep(0.29,0.85,0.54*streak+0.38*tr+0.32*m)*(1.0-0.78*cr);
      base *= mix(vec3(0.91,0.95,1.02),vec3(0.64,0.69,0.76),polish);
      N = normalize(mix(N,G,0.34*polish));
      if (close > 0.0 && uHi > 0.5) {
        vec3 grain = texture(uNrm,vec3(vUv * 3.87, 4.0)).rgb;
        N = normalize(mix(G,N,0.72) + vec3(grain.x - 0.5,0.0,grain.y - 0.5) * close * 0.46);
        base *= 1.0 + close * ((grit-0.5)*0.38 + (grain.z-0.68)*0.38);
      }
      rough = clamp(rough * 1.12 - 0.23 * polish - 0.12 * oil, 0.39, 1.0); }
#endif
    base *= (0.62 + 0.50 * m) * (0.80 + 0.34 * big) * (0.88 + 0.24 * grit); float damp = smoothstep(0.50, 0.80, noise(vW.xz * vec2(0.19, 0.83) + 40.0) * 0.65 + m * 0.35); base *= 1.0 - 0.25 * damp; rough = clamp(rough * (1.05 - 0.22 * m) - 0.085 * damp + 0.12 * (grit - 0.5), 0.425, 1.0);
#ifndef SPLAT
    // Rain: dark, shining, and standing in the hollows with rings running over it.
    if (uWet > 0.0 && G.y > 0.6) { bool dry = false; if (uRoomK > 0.0) { vec3 h = abs((uRoom * vec4(vW, 1.0)).xyz); dry = max(h.x, max(h.y, h.z)) < 1.0; }
      if (!dry) { float pool = smoothstep(0.50, 0.66, noise(vW.xz * 0.42 + 21.0) * 0.55 + m * 0.45 - 0.05 * grit), film_ = 0.62 + 0.38 * pool, close = 1.0 - smoothstep(4.0, 15.0, distance(vW, cameraPosition));
        base *= 1.0 - 0.52 * uWet * film_; rough = mix(rough, mix(0.30 + 0.10 * grit, 0.07, pool), uWet); N = normalize(mix(N, G, uWet * mix(0.45, 0.97, pool)));
        if (close > 0.0 && uHi > 0.5) { vec2 q = vW.xz * 5.5, id = floor(q), f = fract(q) - 0.5; float r = hash(id), u = fract(uTime * 1.7 + r * 7.0), l = length(f - (vec2(r, fract(r * 57.0)) - 0.5) * 0.4), w = sin((l - u * 0.42) * 46.0) * (1.0 - smoothstep(0.0, 0.07, abs(l - u * 0.42))) * (1.0 - u); N = normalize(N + vec3(f.x, 0.0, f.y) * w * 0.9 * close * (0.35 + 0.65 * pool) * uWet); } } }
#endif
  }
#endif
#ifndef SPLAT
  // Years of weather on the walls: rain streaks, sun-bleached and repainted areas, splash dirt along the foot.
  if (vM.x < 2.5 && abs(G.y) < 0.3) { float al = dot(vW.xz, vec2(-G.z, G.x)), st = noise(vec2(al * 2.3 + noise(vec2(al, vW.y) * 0.9), vW.y * 0.42)) * 0.6 + noise(vec2(al * 11.0, vW.y * 0.6 + 7.0)) * 0.4, big = noise(vec2(al * 0.31, vW.y * 0.24) + 11.0), fine_ = noise(vec2(al, vW.y) * 6.3);
    base *= (0.86 + 0.20 * smoothstep(0.20, 0.80, st)) * (0.80 + 0.36 * big) * (0.90 + 0.17 * fine_); base = mix(base, vec3(dot(base, vec3(0.33))) * vec3(0.86, 0.78, 0.66), 0.32 * (1.0 - smoothstep(0.52, 0.80, ao)) + 0.12 * (1.0 - st)); rough = clamp(rough + 0.1, 0.0, 1.0); }
#endif
#if !defined(SKIN) && !defined(GHOST)
  // Snow lies on whatever faces the sky, and drifts against kerbs. On the road the tyres have cut four ruts down to wet asphalt, with grey slush along their edges.
#ifdef ROAD_MARKS
  if (uSnow > 0.0 && uBare > 1.5) discard;
#endif
  if (uSnow > 0.0 && uBare < 0.5 && uStill < 0.1) { bool in_ = false; if (uRoomK > 0.0) { vec3 h = abs((uRoom * vec4(vW, 1.0)).xyz); in_ = max(h.x, max(h.y, h.z)) < 1.0; }
    if (!in_) {
#ifdef ROAD_MARKS
      if (uKind.y > 0.5) discard; // the paint is under it
#endif
      float big = noise(vW.xz * 0.55 + 3.0) - 0.5, mid = noise(vW.xz * 2.7 + 9.0) - 0.5, fine = noise(vW.xz * 11.0) - 0.5, near = 1.0 - smoothstep(6.0, 34.0, distance(vW, cameraPosition));
      float lie = smoothstep(0.50, 0.68, G.y + 0.30 * big + 0.26 * mid + 0.10 * fine), depth = 1.0; // depth: 0 is bare wet road, 1 is untouched
#ifdef GROUND
      if (uKind.x > 0.5) { if (G.y < 0.35) lie = smoothstep(-0.10, 0.14, big * 0.7 + mid * 0.6 + 0.30); // kerb stones, half buried
        else if (vM.x > 2.5 && vM.x < 4.5) { float w = vM.x < 3.5 ? 3.4 : 4.5, d = abs(vUv.x * w), s = vUv.y * w, l = abs(d - 1.9 + (noise(vec2(s * 0.10, d * 0.3 + 5.0)) - 0.5) * 0.42) - 0.78, worn = 0.70 + 0.55 * noise(vec2(s * 0.045, sign(vUv.x) * 7.0));
          depth = 0.80 + 0.55 * big + 0.42 * mid + 0.22 * fine - 1.05 * worn * exp(-l * l * 9.5) - 0.16 * worn * exp(-(d - 1.9) * (d - 1.9) * 3.0) + 0.5 * smoothstep(3.6, 4.7, d); }
        else if (vM.x > 4.5) depth = 0.86 + 0.5 * big + 0.45 * mid + 0.3 * fine; } // trodden pavements
#endif
      float cover = smoothstep(0.30, 0.46, depth) * lie * uSnow, wet = (1.0 - smoothstep(0.02, 0.34, depth)) * lie * uSnow, slush = lie * uSnow * (1.0 - cover);
      vec3 white = mix(vec3(0.56, 0.565, 0.58), vec3(0.87, 0.89, 0.925), smoothstep(0.38, 0.85, depth + 0.25 * fine)) * (0.95 + 0.12 * big);
      base = mix(base, mix(vec3(0.30, 0.31, 0.33) * (0.85 + 0.9 * (fine + 0.5)), base * 0.42, wet), slush); base = mix(base, white, cover);
      rough = mix(mix(rough, mix(0.34, 0.17, wet), slush), 0.88, cover); metal *= 1.0 - cover; ao = mix(ao, min(1.0, ao * 1.15), cover); drift = cover;
      if (near > 0.0 && cover > 0.02) { // soft lumps, grains, and the step down into a rut
        N = normalize(mix(N, G, cover)); if (uHi > 0.5) { vec3 q = crisp(uNrm, vec3(vW.xz * 0.30, 0.0)).rgb + crisp(uNrm, vec3(vW.zx * 1.3, 3.0)).rgb * 0.7; N = normalize(N + vec3(q.x - 0.85, 0.0, q.y - 0.85) * 0.55 * cover * near); }
        float hgt = 0.05 * smoothstep(0.05, 0.75, depth) + 0.03 * big + 0.018 * mid + 0.003 * fine; vec3 dx = dFdx(vW), dy = dFdy(vW), r1 = cross(dy, G), r2 = cross(G, dx); float det = dot(dx, r1); vec3 gr = sign(det) * (dFdx(hgt) * r1 + dFdy(hgt) * r2) / max(1e-7, abs(det)); N = normalize(N - gr * min(1.0, 1.2 / max(0.001, length(gr))) * 0.8 * near * lie);
      } } }
#endif
#ifdef COAT
  // Fur follows the animal in its own space. Fade individual hairs at a distance.
  if (rough > 0.6) {
    vec2 p=vec2(vCoat.x+vCoat.z*.63,vCoat.y+vCoat.z*.26);
    float tufts=noise(p*vec2(34.,13.))-.5;
    float fibre=noise(p*vec2(230.,62.)+tufts*3.)-.5;
    float nearby=1.-smoothstep(3.,12.,distance(vW,cameraPosition));
    base *= 1.+tufts*.34+nearby*fibre*.68;
    N=normalize(N+nearby*vec3(fibre,.4*tufts,-.5*fibre)*.32);
  }
#endif
#ifdef ROAD_MARKS
  if (uKind.y > 0.5) { float m = noise(vW.xz * 9.0) * 0.55 + noise(vW.xz * 31.0) * 0.45; if (m < 0.31) discard; base *= 0.54 + 0.56 * m; rough = 0.68 + 0.25 * m; }
#endif
  rough = clamp(rough, 0.05, 1.0); float nl = max(dot(N, uSun), 0.0) * smoothstep(-0.02, 0.12, dot(G, uSun)), nv = max(dot(N, V), 0.02), sh = nl > 0.0 ? sunlight(vW, G, lit) : 0.0;
  if (drift > 0.0) nl = mix(nl, max(0.0, (dot(N, uSun) + 0.35) / 1.35) * smoothstep(-0.10, 0.12, dot(G, uSun)), drift * 0.7); // light gets into snow and comes out softer
  vec3 H = normalize(V + uSun), f0 = mix(vec3(0.04), base, metal), F = f0 + (1.0 - f0) * pow(1.0 - max(dot(V, H), 0.0), 5.0), amb = fill(N), R = reflect(-V, N); if (uRoomK > 0.0) { vec3 h = abs((uRoom * vec4(vW, 1.0)).xyz); if (max(h.x, max(h.y, h.z)) < 1.0) amb = amb * 0.5 + vec3(1.0, 0.93, 0.82) * uRoomK * (0.62 + 0.38 * N.y); } vec2 eb = envBrdf(nv, rough); R.y = abs(R.y) * 0.7 + R.y * 0.3;
  vec3 c = base * (1.0 - metal) * (amb * ao + uSunCol * nl * sh * 0.95) + F * min(ggx(max(dot(N, H), 0.0), nv, nl, rough * rough), 60.0) * uSunCol * nl * sh * 2.2 + mirror(R, rough, amb) * (f0 * eb.x + eb.y) * mix(1.0, ao, 0.85);
#ifdef USE_TEX
  if (uKind.z > 0.5) c = c * 0.74 + base * 0.46;
#endif
  if (drift > 0.5) { float far = distance(vW, cameraPosition); if (far < 9.0) { vec2 i = floor(vW.xz * 85.0); c += uSunCol * sh * drift * 0.5 * step(0.9965, hash(i)) * step(0.55, hash(i + floor((V.xz + V.y) * 22.0))) * (1.0 - far / 9.0); } } // here and there a crystal catches the sun
  if (uNight > 0.5) c += glow + lamps(vW, N, V, base * (1.0 - 0.6 * metal), f0, rough, 0.0) * mix(1.0, ao, 0.6);
#ifdef SKIN
  c += base * (1.0 - metal) * pow(1.0 - nv, 3.0) * (amb * 0.9 + uSunCol * 0.22 * max(0.0, dot(-V, uSun)) * (nl > 0.0 ? sh : 0.35)); // fuzz on cloth and skin catches light from behind
#endif
#ifdef GHOST
  float rim = pow(1.0 - nv, 1.6); c = c * 0.35 + uColorG * (0.10 + 1.5 * rim); gl_FragColor = finish(c, vW, uOpacity * (0.45 + 0.75 * rim), uCap); return;
#endif
  gl_FragColor = finish(c, vW, uOpacity, uCap); if (uFilm > 0.5) gl_FragColor.a *= 1.0 - uStill;
}`;
/** Set once at start-up by `probeShadows`, before any material exists. */
export const caps = { rawShadow: false };
export const defs = (): Record<string, string> => (caps.rawShadow ? { RAW_SHADOW: '' } : {});
export function mat(o: MatOpts = {}): THREE.ShaderMaterial {
  const d = defs();
  if (o.map) d.USE_TEX = '';
  if (o.boxUv) d.BOX_UV = '';
  // Only road paint and utility covers can discard fragments. Keeping discard
  // out of opaque shaders lets the GPU reject hidden pixels before shading.
  if (o.splat) d.SPLAT = '';
  else if (o.lightmap || o.buried) d.GROUND = '';
  if (o.worn || o.buried) d.ROAD_MARKS = '';
  if (o.ghost) d.GHOST = '';
  if (o.skin) d.SKIN = '';
  if (o.coat) d.COAT = '';
  if (o.poses) d.POSES = '';
  const m = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: o.ghost ? 'uniform vec3 uColorG;\n' + FRAG : FRAG,
    defines: d,
    uniforms: {
      ...shared,
      uMap: { value: o.map ?? o.print ?? null },
      uSplat: { value: o.splat ?? null },
      uColor: { value: new THREE.Color(o.color ?? '#ffffff') },
      uColorG: { value: new THREE.Color(o.color ?? '#ffffff') },
      uOpacity: { value: o.opacity ?? 1 },
      uCap: { value: o.haze ?? 0.86 },
      uStill: { value: o.still ? 1 : o.travels ? 0.34 : 0 },
      uRaceKit: { value: o.raceKit ? 1 : 0 },
      uBare: { value: o.buried ? 2 : 0 }, // in the snow: 1 stays clear of it, 2 is buried
      uKind: { value: new THREE.Vector3(o.lightmap ? 1 : 0, o.worn ? 1 : 0, o.vinyl ? 1 : 0) },
    },
    transparent: !!o.ghost || (o.opacity ?? 1) < 1,
    side: o.double ? THREE.DoubleSide : THREE.FrontSide,
  });
  if (o.offset) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = o.offset;
    m.polygonOffsetUnits = o.offset;
  }
  return m;
}

// ---------- leaves ----------
const LEAF_V = /* glsl */ `
attribute vec3 color; attribute vec2 aL; uniform float uTime, uSway; varying vec3 vCol, vW, vN; varying vec2 vUv, vL;
void main() { vec4 p = vec4(position, 1.0); vec3 n = normal, ic = vec3(1.0); vUv = uv; vL = aL;
#ifdef USE_INSTANCING
  p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
#endif
#ifdef USE_INSTANCING_COLOR
  ic = instanceColor;
#endif
  vec4 w = modelMatrix * p; float k = uSway * position.y; w.x += k * (sin(uTime * 1.3 + w.x * 0.4 + w.z * 0.3) + 0.4 * sin(uTime * 4.1 + w.x * 2.1 + w.y)); w.z += k * 0.7 * sin(uTime * 1.7 + w.z * 0.5 + w.y * 0.8);
  vW = w.xyz; vN = normalize(n); vCol = color * ic; gl_Position = projectionMatrix * viewMatrix * w; }`;
const LEAF_F = /* glsl */ `
${COMMON}
#ifdef BLADE
#define LIT vec3(0.60, 0.53, 0.40)
#else
#define LIT vec3(0.98, 0.90, 0.46)
#endif
uniform sampler2D uLeaf; varying vec3 vCol, vW, vN; varying vec2 vUv, vL;
void main() {
#ifdef BLADE
  vec4 t = vec4(1.0);
#else
  vec4 t = texture2D(uLeaf, vUv); t.rgb = mix(vec3(dot(t.rgb, vec3(0.3, 0.6, 0.1))), t.rgb, 0.62) * vec3(0.62, 0.60, 0.60);
#endif
  float a = t.a; a = clamp((a - 0.42) / max(fwidth(a), 0.08) + 0.5, 0.0, 1.0); if (a < 0.35) discard;
  vec3 base = t.rgb * vCol, N = normalize(vN), V = normalize(cameraPosition - vW); if (uSnow > 0.0) { // it settles in clumps on the top of the crown; the undersides stay green
#ifdef BLADE
    base = mix(base * 0.8, vec3(0.80, 0.83, 0.88), uSnow * smoothstep(0.30, 0.62, noise(vW.xz * 1.9) + 0.25));
#else
    base = mix(base * vec3(0.72, 0.76, 0.80), vec3(0.82, 0.85, 0.90), uSnow * 0.88 * smoothstep(0.46, 0.68, 0.55 * noise(vW.xz * 1.1 + vW.y * 1.4) + 0.35 * noise(vW.xz * 4.7 - vW.y * 5.0) + 0.34 * N.y * sign(N.y) * step(0.0, N.y) + 0.10));
#endif
  } float nl = dot(N, uSun), sh = sunlight(vW, vec3(0.0), vL.x), thru = pow(max(0.0, dot(-V, uSun)), 3.0);
  vec3 c = base * fill(N) * vL.y * 1.26 + base * uSunCol * sh * (max(nl, 0.0) * 0.8 + 0.12) + base * LIT * uSunCol * sh * (0.12 + 1.68 * thru) * vL.y;
  vec3 H = normalize(V + uSun); c += uSunCol * sh * 0.010 * pow(max(dot(N, H), 0.0), 14.0) * vL.y; if (uNight > 0.5) c += lamps(vW, N, V, base * vL.y, vec3(0.0), 1.0, 0.6); gl_FragColor = finish(c, vW, a, 0.86); }`;
export function leafMat(sway = 0.006, blade = false) {
  const m = new THREE.ShaderMaterial({
    defines: { ...defs(), ...(blade ? { BLADE: '' } : {}) },
    vertexShader: LEAF_V,
    fragmentShader: LEAF_F,
    uniforms: { ...shared, uSway: { value: sway } },
    side: THREE.DoubleSide,
  });
  m.alphaToCoverage = !blade;
  return m;
}

// ---------- window glass: a real room behind each pane, and the street reflected in front ----------
const GLASS_V = /* glsl */ `
attribute vec4 aW; varying vec3 vW, vN, vP, vE; varying vec2 vUv; varying vec4 vS; varying float vLit;
void main() { mat3 im = mat3(instanceMatrix); vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(im * normal); vUv = uv; vS = aW; vLit = aW.w;
  vec3 e = cameraPosition - instanceMatrix[3].xyz; vec3 s = vec3(length(im[0]), length(im[1]), length(im[2])); vE = vec3(dot(e, im[0]) / s.x, dot(e, im[1]) / s.y, dot(e, im[2]) / s.z); vP = position * s; gl_Position = projectionMatrix * viewMatrix * w; }`;
const GLASS_F = /* glsl */ `
${COMMON}
varying vec3 vW, vN, vP, vE; varying vec2 vUv; varying vec4 vS; varying float vLit;
void main() { vec3 V = normalize(cameraPosition - vW), N = normalize(vN); float h = vS.x;
  // Old panes are never quite flat or parallel: each one tilts its reflection a little.
  vec2 pane = floor(vUv * vec2(1.0, 2.0)); vec2 tl = (vec2(hash(pane + h * 91.0), hash(pane + h * 37.0 + 5.0)) - 0.5) * 0.05 + (vec2(noise(vUv * 3.0 + h * 40.0), noise(vUv * 3.0 + h * 40.0 + 9.0)) - 0.5) * 0.03; N = normalize(N + vec3(tl.x, tl.y, tl.x));
  vec3 d = normalize(vP - vE), room = vec3(1.9, 1.45, 3.6), t3 = (sign(d) * room - vP) / (d + vec3(1e-5)); if (d.z > 0.0) t3.z = 1e3; else t3.z = (-room.z - vP.z) / d.z; float t = min(t3.x, min(t3.y, t3.z)); vec3 q = vP + d * t;
  vec3 wall = mix(vec3(0.50, 0.44, 0.36), vec3(0.32, 0.36, 0.40), fract(h * 7.3)), c = wall; if (t == t3.y) c = q.y > 0.0 ? vec3(0.62) : vec3(0.20, 0.13, 0.08); else if (t == t3.z) { vec2 k = q.xy; c = wall * (abs(k.x - (h - 0.5) * 2.0) < 0.55 && abs(k.y) < 0.4 ? 0.45 : 1.0); }
  c *= 0.30 * exp(q.z * 0.45) + (h > 0.86 ? 0.35 : 0.0) * vec3(1.0, 0.72, 0.4) * 2.0;
  float home = uNight > 0.5 ? smoothstep(0.40, 0.44, fract(h * 23.3)) : 0.0; vec3 bulb = mix(vec3(1.0, 0.60, 0.28), vec3(1.0, 0.82, 0.58), fract(h * 3.7)); if (uNight > 0.5) c *= home > 0.0 ? bulb * 5.0 : vec3(0.12);
  // Curtains and blinds sit just inside the pane.
  float cu = fract(h * 13.7), sx = abs(vUv.x - 0.5) * 2.0, shd = 0.0; if (cu < 0.45) { float edge = 0.45 + 0.4 * fract(h * 31.0); shd = smoothstep(edge, edge + 0.02, sx) * (0.62 + 0.3 * sin(vUv.x * 95.0 + h * 9.0)); } else if (cu < 0.75) shd = step(1.0 - (0.25 + 0.7 * fract(h * 17.0)), vUv.y) * (0.78 + 0.2 * step(0.3, fract(vUv.y * 34.0)));
  vec3 cloth = mix(vec3(0.80, 0.76, 0.68), vec3(0.66, 0.68, 0.70), fract(h * 5.1)); float nl0 = max(dot(normalize(vN), uSun), 0.0), sh = nl0 > 0.0 ? sunlight(vW, normalize(vN), vLit) : 0.0; c = mix(c, cloth * (ambient(normalize(vN)) * 0.42 + uSunCol * nl0 * sh * 0.5 + bulb * home * 0.55), min(1.0, shd * 1.1));
  float nv = max(dot(N, V), 0.02), F = 0.06 + 0.94 * pow(1.0 - nv, 5.0); vec3 R = reflect(-V, N), H = normalize(V + uSun); R.y = abs(R.y) * 0.8 + R.y * 0.2; c = c * (1.0 - F) * 0.9 + mirror(R, 0.02, ambient(N)) * min(1.0, F * 1.6 + 0.05);
  c += uSunCol * sh * min(ggx(max(dot(N, H), 0.0), nv, max(nl0, 0.05), 0.0016), 900.0) * F * 0.6; gl_FragColor = finish(c, vW, 1.0, 0.86); }`;
export function glassMat() {
  return new THREE.ShaderMaterial({
    defines: defs(),
    vertexShader: GLASS_V,
    fragmentShader: GLASS_F,
    uniforms: { ...shared },
  });
}

// ---------- sky and bay ----------
export function skyMat() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { ...shared },
    vertexShader:
      'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: `${COMMON}\nvarying vec3 d; void main(){ vec3 n = normalize(d), c = skyAt(n, 0.0); float g = max(dot(n, uSun), 0.0); if (uNight > 0.5) { // Stars, and a moon far bigger than it has any right to be.
    vec3 q = n * 190.0, id = floor(q), f = fract(q) - 0.5; float r = hash(id.xy + id.z * 7.13); c += vec3(0.85, 0.92, 1.0) * step(0.985, r) * smoothstep(0.30, 0.0, length(f)) * (0.25 + 1.5 * fract(r * 913.0)) * smoothstep(0.03, 0.35, n.y);
    vec3 e = normalize(cross(uSun, vec3(0.0, 1.0, 0.0))), u = cross(e, uSun); vec2 p = vec2(dot(n, e), dot(n, u)) / 0.052; float d2 = dot(p, p); if (g > 0.9 && d2 < 1.1) { float sea = smoothstep(0.42, 0.62, noise(p * 2.1 + 4.0) * 0.65 + noise(p * 5.3 + 9.0) * 0.35), pit = noise(p * 17.0); float limb = sqrt(max(0.0, 1.0 - d2)); c = mix(c, vec3(1.0, 0.95, 0.84) * (1.45 - 0.62 * sea) * (0.88 + 0.2 * pit) * (0.55 + 0.45 * limb) * 1.5, smoothstep(1.02, 0.97, d2)); }
    c += vec3(0.55, 0.62, 0.78) * (pow(g, 260.0) * 0.16 + pow(g, 40.0) * 0.05); }
  else c += uSunCol * (smoothstep(0.99965, 0.99988, g) * 26.0 * (1.0 - uSnow) + pow(g, 900.0) * 2.6 * (1.0 - uSnow) + pow(g, 60.0) * 0.16 * (1.0 - 0.8 * uSnow)) * (1.0 - 0.93 * uWet); float e = uHaze; gl_FragColor = finish(c, cameraPosition + n * 0.01, 1.0, 0.0); }`,
  });
}
export function waterMat() {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared },
    vertexShader:
      'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `${COMMON}\nvarying vec3 vW; void main(){ vec3 V = cameraPosition - vW; float d = length(V); V /= d; vec2 p = vW.xz * 0.03; float n = noise(p + uTime * 0.12) + 0.5 * noise(p * 2.3 - uTime * 0.17); vec3 N = normalize(vec3((n - 0.75) * 0.10, 1.0, (noise(p * 1.4 + 7.0) - 0.5) * 0.10)); float F = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0); vec3 R = reflect(-V, N); R.y = abs(R.y); vec3 c = mix(vec3(0.012, 0.045, 0.06), skyAt(R, 3.0), F); vec3 h = normalize(V + uSun); float gl = pow(max(0.0, 1.0 - length(h.xz) * 2.6), 5.0), sp = smoothstep(0.55, 1.0, hash(floor(vW.xz * 0.06) + floor(uTime * 5.0))); c += uSunCol * gl * (0.5 + 3.0 * sp); gl_FragColor = finish(c, vW, 1.0, 0.8); }`,
  });
}

// ---------- depth only ----------
const DV = `#include <common>\n#include <skinning_pars_vertex>\nvarying vec2 vUv; void main(){ vUv = uv; vec4 p = vec4(position, 1.0);\n#ifdef USE_SKINNING\nmat4 sk = getBoneMatrix(skinIndex.x) * skinWeight.x + getBoneMatrix(skinIndex.y) * skinWeight.y + getBoneMatrix(skinIndex.z) * skinWeight.z + getBoneMatrix(skinIndex.w) * skinWeight.w; p = bindMatrixInverse * sk * bindMatrix * p;\n#endif\n#ifdef USE_INSTANCING\np = instanceMatrix * p;\n#endif\ngl_Position = projectionMatrix * modelViewMatrix * p; }`;
export const depthSolid = new THREE.ShaderMaterial({
  vertexShader: DV,
  fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }',
  side: THREE.DoubleSide,
  polygonOffset: true,
  polygonOffsetFactor: 1.5,
  polygonOffsetUnits: 2,
});
/** Same shader, own material: one material serving both skinned and plain meshes would be rebuilt every frame. */
export const depthSkin = depthSolid.clone();
export const depthLeaf = new THREE.ShaderMaterial({
  vertexShader: DV,
  fragmentShader:
    'uniform sampler2D uLeaf; varying vec2 vUv; void main(){ if (texture2D(uLeaf, vUv).a < 0.45) discard; gl_FragColor = vec4(1.0); }',
  uniforms: { uLeaf: shared.uLeaf },
  side: THREE.DoubleSide,
});

/** Wires and cords: ribbons that always face you. One thinner than a pixel is drawn a pixel wide and that much fainter, so it neither breaks up nor shimmers. */
export function wireMat() {
  return new THREE.ShaderMaterial({
    defines: defs(),
    vertexShader:
      'attribute float side, thick; uniform float uPx; varying vec3 vW, vN; varying float vA; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vec3 v = cameraPosition - w.xyz; float d = length(v), r = max(thick, d * uPx * 0.85); vec3 t = normalize(mat3(modelMatrix) * normal), n = cross(t, v / d); float l = length(n); n = l > 0.001 ? n / l : vec3(0.0); w.xyz += n * side * r; vA = thick / r; vW = w.xyz; vN = normalize(v / d + n * side * 0.8); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `${COMMON}
varying vec3 vW, vN; varying float vA; void main(){ vec3 n = normalize(vN), V = normalize(cameraPosition - vW); vec3 c = vec3(0.012) * (fill(n) + uSunCol * max(0.0, dot(n, uSun))) + 0.04 * uSunCol * pow(max(0.0, dot(n, normalize(V + uSun))), 24.0) * (uNight > 0.5 ? 0.0 : 1.0); gl_FragColor = finish(c, vW, min(1.0, vA * 1.15), 0.86); }`,
    uniforms: { ...shared },
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
  });
}
/** Unlit screen-space bits (tags, streaks, marks). Colours go out as given, so they match with or without the film pass. */
/** The film curve backwards: what light a sign must give off for its brand colour to come out right in the picture. */
export const UNFILM = (() => {
  const inv = (...m: number[]) =>
    `mat3(${new THREE.Matrix3()
      .fromArray(m)
      .invert()
      .elements.map((v) => v.toFixed(6))
      .join(',')})`;
  return `#ifdef BRAND
uniform vec3 uWB; uniform sampler2D uEye; vec3 unfilm(vec3 e) { vec3 c = pow((e + 0.055) / 1.055, vec3(2.4)), W = vec3(0.3, 0.59, 0.11); float l = dot(c, W); c /= mix(vec3(0.865, 0.99, 1.18), vec3(1.035, 1.0, 0.955), smoothstep(0.0, 0.55, l)); l = dot(c, W); c = clamp(l + (c - l) / 1.15, 0.0, 1.0);
  vec3 y = c; for (int i = 0; i < 4; i++) c = clamp(c - (0.76 * c + 0.24 * c * c * (3.0 - 2.0 * c) - y) / (0.76 + 1.44 * c * (1.0 - c)), 0.0, 1.0);
  c = clamp(${inv(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602)} * c, 0.0, 0.93); vec3 a = 1.0 - 0.983729 * c, b = 0.0245786 - 0.432951 * c, d = -(0.000090537 + 0.238081 * c); c = (-b + sqrt(b * b - 4.0 * a * d)) / (2.0 * a);
  return max(vec3(0.0), ${inv(0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777)} * c) / (1.10 * uWB * clamp(pow(0.36 / max(texture2D(uEye, vec2(0.5)).r, 0.01), 0.62), 0.50, 1.75)); }
#endif
`;
})();
/** Optional GLSL blocks for the unlit material. All variants share the
 * same colour conversion, fog and depth handling. */
interface FlatShader {
  vertex?: string;
  vertexInputs?: string;
  assignUV?: string;
  fragmentInputs?: string;
  fragmentEnd?: string;
}
export function flatMat(
  o: {
    map?: THREE.Texture;
    color?: string;
    opacity?: number;
    double?: boolean;
    offset?: number;
    face?: boolean;
    /** Written on the finished picture (layer 3), so it never smears. */
    over?: boolean;
    brand?: boolean;
    /** How much of the fog it feels: 1 is all of it. */
    see?: number;
  },
  shader: FlatShader = {},
) {
  const m = new THREE.ShaderMaterial({
    defines: {
      ...(o.map ? { USE_TEX: '' } : {}),
      ...(o.face || o.over ? { TAG: '' } : {}),
      ...(o.brand ? { BRAND: '' } : {}),
      ...(o.brand && o.double ? { BOTH: '' } : {}),
    },
    vertexShader:
      shader.vertex ??
      (o.face
        ? `varying vec2 vUv; varying vec3 vP; void main(){ vUv = uv; vP = cameraPosition; vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); c.xy += position.xy * vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz)) * min(1.0, -c.z / 11.0); gl_Position = projectionMatrix * c; }`
        : `varying vec2 vUv;${shader.vertexInputs ?? ''} varying vec3 vP; void main(){ ${shader.assignUV ?? 'vUv = uv;'} vec4 p = vec4(position, 1.0);
#ifdef USE_INSTANCING
p = instanceMatrix * p;
#endif
vP = (modelMatrix * p).xyz; gl_Position = projectionMatrix * modelViewMatrix * p; }`),
    fragmentShader:
      UNFILM +
      FOG +
      `varying vec2 vUv;${shader.fragmentInputs ?? ''} varying vec3 vP; uniform sampler2D uMap; uniform vec3 uC, uSun; uniform float uOpacity, uFilm, uExposure, uSee;
#ifdef TAG
uniform highp sampler2D uSeen; uniform vec2 uTagZ;
#endif
void main(){ vec4 t = vec4(1.0);
#ifdef TAG
if (uTagZ.x > 0.0) { if (texture2D(uSeen, gl_FragCoord.xy * uTagZ).r < gl_FragCoord.z - 0.00002) discard; }
#endif
#ifdef BOTH
t = texture2D(uMap, vec2(gl_FrontFacing ? vUv.x : 1.0 - vUv.x, vUv.y)); /* a sign reads the right way round from behind too */
#elif defined(USE_TEX)
t = texture2D(uMap, vUv);
#endif
vec3 k = t.rgb * uC; if (uFilm > 0.5) { \n#ifdef BRAND
k = unfilm(k * 0.95);
#else
k = pow(k, vec3(2.2)) * 1.4;
#endif
 } if (uFog > 0.0) { vec3 v = vP - cameraPosition; float d = length(v); if (d > 0.1) { vec3 g = fogCol(v / d, uSun) * uExposure; if (uFilm < 0.5) { g *= 1.12; g = pow(clamp(g * (2.51 * g + 0.03) / (g * (2.43 * g + 0.59) + 0.14), 0.0, 1.0), vec3(0.4545)); } k = mix(k, g, fogAt(d * uSee)); } } if (uFilm > 0.5) k = sqrt(k / (1.0 + k)); gl_FragColor = vec4(k, t.a * uOpacity); ${shader.fragmentEnd ?? ''}}`,
    uniforms: {
      ...(o.face || o.over ? { uSeen: shared.uSeen, uTagZ: shared.uTagZ } : {}),
      uSee: { value: o.see ?? 1 },
      uFog: shared.uFog,
      uFogA: shared.uFogA,
      uFogB: shared.uFogB,
      uSun: shared.uSun,
      uExposure: shared.uExposure,
      uFilm: shared.uFilm,
      uWB: shared.uWB,
      uEye: shared.uEye,
      uMap: { value: o.map ?? null },
      uC: { value: new THREE.Color().setStyle(o.color ?? '#ffffff', THREE.LinearSRGBColorSpace) },
      uOpacity: { value: o.opacity ?? 1 },
    },
    transparent: true,
    depthWrite: false,
    side: o.double ? THREE.DoubleSide : THREE.FrontSide,
  });
  if (o.offset) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = m.polygonOffsetUnits = o.offset;
  }
  return m;
}
