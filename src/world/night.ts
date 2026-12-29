// Day and night on the same street. The moon stands exactly where the sun was, so every shadow already worked out still holds.
import * as THREE from 'three';
import type { Hill } from '../../shared/hill.ts';
import type { Track } from '../../shared/track.ts';
import { LAMPS, flatMat, shared } from './material.ts';
import { L, Mesher } from './geo.ts';
import { art } from './signs.ts';

const day = { sun: new THREE.Vector3(), sh: Array.from({ length: 9 }, () => new THREE.Vector3()) };
/** Switch the whole sky over. Cheap enough to flip back and forth inside a frame. */
export function setNight(on: boolean) {
  if (!!shared.uNight.value === on) return;
  const S = shared.uSH.value,
    c = shared.uSunCol.value;
  if (on) {
    day.sun.copy(c);
    S.forEach((v, i) => day.sh[i].copy(v));
    c.set(0.62, 0.78, 1.14);
    for (const v of S) v.set(0, 0, 0);
    S[0].set(0.058, 0.074, 0.122);
    S[1].set(0.022, 0.032, 0.062);
    S[3].set(0.012, 0.015, 0.026);
  } else {
    c.copy(day.sun);
    S.forEach((v, i) => v.copy(day.sh[i]));
  }
  shared.uNight.value = on ? 1 : 0;
}

interface Post {
  x: number;
  y: number;
  z: number;
  ry: number;
}
/** Where each lamp's light hangs: at the end of its arm, over the road. */
const heads = (hill: Hill, track: Track): Post[] => {
  const l = hill.f32('lamps'),
    out: (Post & { s: number })[] = [];
  for (let i = 0; i < l.length; i += 4) {
    const q = track.locateGlobal(l[i], l[i + 2]);
    if (Math.abs(q.d) < 12) out.push({ x: l[i], y: l[i + 1], z: l[i + 2], ry: l[i + 3], s: q.s });
  }
  return out.sort((a, b) => a.s - b.s);
};
/** Tell the shaders where the lamps are. They stand thirty metres apart, so a place on the street knows its two nearest without looking. */
export function lampLights(hill: Hill, track: Track) {
  const P = heads(hill, track);
  if (P.length < 2) return;
  const a = P[0],
    b = P[P.length - 1],
    far = Math.hypot(b.x - a.x, b.z - a.z),
    ux = (b.x - a.x) / far,
    uz = (b.z - a.z) / far,
    gap = far / Math.round(far / 30);
  shared.uLampA.value.set(ux, uz, 1 / gap, 1 - (a.x * ux + a.z * uz) / gap);
  for (const p of P) {
    const i = Math.round(((p.x - a.x) * ux + (p.z - a.z) * uz) / gap) + 1;
    if (i < LAMPS) shared.uLamp.value[i].set(p.x + Math.sin(p.ry) * 1.5, p.y + 5.6, p.z + Math.cos(p.ry) * 1.5, 120);
  }
}
/** Light that only adds: glows, beams and halos. */
export const glowMat = (
  map: THREE.Texture | undefined,
  r: number,
  g: number,
  b: number,
  opacity: number,
  double = false,
) => {
  const m = flatMat({ map, opacity, double, offset: -6 });
  m.uniforms.uC.value.setRGB(r, g, b);
  m.blending = THREE.AdditiveBlending;
  return m;
};
let soft: THREE.Texture | null = null;
/** A round smudge of light. */
export const smudge = () =>
  (soft ??= art(128, 128, (g) => {
    const k = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    k.addColorStop(0, 'rgba(255,255,255,1)');
    k.addColorStop(0.25, 'rgba(255,255,255,.45)');
    k.addColorStop(0.6, 'rgba(255,255,255,.10)');
    k.addColorStop(1, 'rgba(255,255,255,0)');
    g.clearRect(0, 0, 128, 128);
    g.fillStyle = k;
    g.fillRect(0, 0, 128, 128);
  }));

/** What you see of the lamps themselves: a hot lens, and the cone of light under it. */
export function lampGlow(hill: Hill, track: Track): THREE.Object3D[] {
  const P = heads(hill, track),
    m = new Mesher().use(L.NONE, 0.4),
    M = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    Y = new THREE.Vector3(0, 1, 0),
    one = new THREE.Vector3(1, 1, 1),
    lens = flatMat({ color: '#ffffff' });
  lens.uniforms.uC.value.setRGB(3.4, 2.5, 1.55);
  m.box(0, 5.63, 1.5, 0.24, 0.05, 0.56, '#ffffff');
  // Project a soft cross section through the light column. A single camera-facing
  // plane avoids drawing the front and back walls of a translucent cone.
  const beam = new THREE.PlaneGeometry(7.6, 5.65).translate(0, 2.82, 1.5),
    fade = art(128, 192, (g, w, h) => {
      for (let i = 0; i < h; i++) {
        const t = i / h,
          radius = w * (0.065 + 0.43 * t);
        const k = g.createLinearGradient(w / 2 - radius, 0, w / 2 + radius, 0);
        const falloff = (1 - t) ** 1.5 / (1 + 5 * t);
        for (const u of [0, 0.08, 0.24, 0.5, 0.76, 0.92, 1]) {
          k.addColorStop(u, `rgba(255,255,255,${falloff * (4 * u * (1 - u)) ** 2})`);
        }
        g.fillStyle = k;
        g.fillRect(0, i, w, 1);
      }
    });
  const shaft = glowMat(fade, 1.0, 0.77, 0.53, 0.38);
  shaft.vertexShader = `
    varying vec2 vUv;
    varying vec3 vP;
    void main(){
      vUv=uv;
      vec4 centre=modelMatrix*instanceMatrix*vec4(0.0,position.yz,1.0);
      vec3 right=vec3(viewMatrix[0].x,0.0,viewMatrix[2].x);
      vP=centre.xyz+right*position.x;
      gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.0);
    }`;
  const a = new THREE.InstancedMesh(m.build(), lens, P.length),
    b = new THREE.InstancedMesh(beam, shaft, P.length);
  P.forEach((p, i) => {
    M.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(Y, p.ry), one);
    a.setMatrixAt(i, M);
    b.setMatrixAt(i, M);
  });
  a.computeBoundingSphere();
  b.computeBoundingSphere();
  b.renderOrder = 3;
  return [a, b];
}
