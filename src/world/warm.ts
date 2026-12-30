// Compiles every shader the game uses while the map is still downloading. Left to first use, they would compile one after another and freeze the first seconds.
import * as THREE from 'three';
import { puffMat } from '../fx.ts';
import { shadeMat } from './dasher.ts';
import { depthLeaf, depthSkin, depthSolid, flatMat, glassMat, leafMat, mat, skyMat, waterMat } from './material.ts';

type Kind = 'one' | 'many' | 'tinted' | 'skinned' | 'bare';
/** One triangle laid out in memory exactly like the real meshes, since drivers build a pipeline per layout. */
function geometry(k: Kind) {
  const g = new THREE.BufferGeometry(),
    skin = k === 'skinned',
    f = (n: string, c: number) => g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(3 * c), c)),
    b = (n: string, c: number, norm = true) =>
      g.setAttribute(n, new THREE.BufferAttribute(new Uint8Array(3 * c), c, norm));
  f('position', 3);
  if (k !== 'bare') g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(9), 3, true));
  f('uv', 2);
  if (skin) b('color', 3);
  else g.setAttribute('color', new THREE.BufferAttribute(new Uint16Array(9), 3, true));
  b('aM', 4);
  b('aL', 2);
  if (skin) {
    b('skinIndex', 4, false);
    b('skinWeight', 4);
  }
  g.setIndex([0, 1, 2]);
  return g;
}
/** `first` resolves when the opening picture can be drawn without a stall. Call `rest` once it is on screen; started sooner, it would hold that picture up. */
export function warm(
  r: THREE.WebGLRenderer,
  film: THREE.Material[],
  draw: (s: THREE.Scene, c: THREE.PerspectiveCamera) => void,
  prime: (s: THREE.Scene, c: THREE.PerspectiveCamera) => void,
  /** Things that are ready made, such as the snow: copies of them are compiled as they are. */
  more: THREE.Mesh[] = [],
) {
  const cam = new THREE.PerspectiveCamera(),
    tex = new THREE.Texture(),
    bone = new THREE.Bone(),
    keep: THREE.Scene[] = [];
  const mesh = (m: THREE.Material, k: Kind = 'one') => {
    let o: THREE.Mesh;
    const g =
      m instanceof THREE.ShaderMaterial && m.vertexShader.includes('aW')
        ? new THREE.PlaneGeometry(1, 1).setAttribute('aW', new THREE.InstancedBufferAttribute(new Float32Array(4), 4))
        : geometry(k);
    if (k === 'skinned') {
      const s = new THREE.SkinnedMesh(g, m);
      s.add(bone.clone());
      s.bind(new THREE.Skeleton([bone]));
      o = s;
    } else if (k === 'one') o = new THREE.Mesh(g, m);
    else {
      const i = new THREE.InstancedMesh(g, m, 1);
      if (k === 'tinted') i.setColorAt(0, new THREE.Color(1, 1, 1));
      o = i;
    }
    o.frustumCulled = false;
    return o;
  };
  // Asking a finished program about its inputs still blocks for a moment, so ask now, one at a time, while the network is the bottleneck.
  const asked = new Set<unknown>(),
    go = async (l: THREE.Mesh[]) => {
      const s = new THREE.Scene();
      s.add(...l);
      keep.push(s);
      await r.compileAsync(s, cam);
      for (const p of [...(r.info.programs ?? [])] as { getUniforms(): unknown; getAttributes(): unknown }[]) {
        if (asked.has(p)) continue;
        asked.add(p);
        p.getUniforms();
        p.getAttributes();
        await new Promise((ok) => setTimeout(ok));
      }
      if (!drawn) {
        drawn = true;
        draw(s, cam);
        r.getContext().flush();
      }
    }; // the draw itself makes the driver finish its part
  let drawn = false;
  const first = go([
    mesh(skyMat()),
    mesh(waterMat()),
    mesh(mat({ splat: tex })),
    mesh(mat()),
    mesh(mat(), 'tinted'),
    mesh(mat(), 'skinned'),
    mesh(mat({ map: tex, boxUv: true }), 'tinted'),
    mesh(glassMat(), 'many'),
    mesh(flatMat({ map: tex })),
    mesh(flatMat({})),
    mesh(flatMat({}), 'many'),
  ]);
  const rest = async () => {
    await first;
    const seen = keep[0],
      tick = () => new Promise((ok) => setTimeout(ok, 16));
    // The film camera draws into another kind of buffer, which drivers treat as new work: go through what is already on screen, one thing at a time.
    if (film.length)
      for (const o of [...seen.children]) {
        const s = new THREE.Scene();
        s.add(o);
        prime(s, cam);
        keep.push(s);
        await tick();
      }
    for (const m of [
      mesh(mat({ skin: true }), 'skinned'),
      mesh(mat({ map: tex })),
      mesh(mat({ map: tex, double: true })),
      mesh(mat({ map: tex }), 'many'),
      mesh(mat({ skin: true, poses: true }), 'tinted'),
      mesh(shadeMat(), 'bare'),
      mesh(puffMat(), 'many'),
      mesh(mat(), 'many'),
      mesh(leafMat()),
      mesh(leafMat(), 'many'),
      mesh(leafMat(), 'tinted'),
      mesh(leafMat(0.02, true), 'tinted'),
      mesh(mat({ ghost: true })),
      mesh(mat({ ghost: true, skin: true }), 'skinned'),
      mesh(flatMat({ double: true }), 'many'),
      mesh(flatMat({ map: tex, brand: true })),
      mesh(flatMat({ map: tex, brand: true }), 'many'),
      mesh(flatMat({ map: tex, brand: true, double: true })),
      mesh(depthSolid),
      mesh(depthSolid, 'many'),
      mesh(depthSolid, 'tinted'),
      mesh(depthSkin, 'skinned'),
      mesh(depthLeaf, 'many'),
      mesh(depthLeaf, 'tinted'),
      mesh(flatMat({ map: tex, face: true })),
      ...film.map((m) => mesh(m)),
      ...more.map((o) => Object.assign(o.clone(), { visible: true })),
    ]) {
      await go([m]);
      if (film.length && !film.includes(m.material as THREE.Material)) prime(keep[keep.length - 1], cam);
      await new Promise((ok) => setTimeout(ok, 20));
    }
  }; // one at a time, so no single pause is long
  /** For a machine that started without the film camera and turns out to be fast enough for it. */
  const later = async (l: THREE.Material[]) => {
    for (const m of l) await go([mesh(m)]);
    for (const s of [...keep]) {
      prime(s, cam);
      await new Promise((ok) => setTimeout(ok, 16));
    }
  };
  return { first, rest, later, keep };
}
