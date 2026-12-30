// Sun shadows and reflections.
import * as THREE from 'three';
import type { Track } from '../../shared/track.ts';
import { TILES, caps, depthLeaf, depthSkin, depthSolid, shared } from './material.ts';
import { setNight } from './night.ts';
import { Visibility } from './visibility.ts';

export const cast = <T extends THREE.Object3D>(o: T, kind: 'solid' | 'leaf' = 'solid', moving = false): T => {
  o.traverse((m) => {
    m.userData.depth = kind;
    m.layers.enable(moving ? 2 : 1);
  });
  return o;
};
/** No part of anyone is further than this from their head. */
const BODY = 2.4;
const depthTarget = (w: number, h: number) => {
  const d = new THREE.DepthTexture(w, h, THREE.UnsignedShortType);
  if (!caps.rawShadow) d.compareFunction = THREE.LessEqualCompare;
  d.minFilter = d.magFilter = caps.rawShadow ? THREE.NearestFilter : THREE.LinearFilter;
  return new THREE.WebGLRenderTarget(w, h, { depthTexture: d, format: THREE.RedFormat, generateMipmaps: false });
};

/** Some browsers accept hardware shadow comparison but always answer "in shadow". Ask one question with a known answer, and compare in the shader if it is wrong. */
export function probeShadows(r: THREE.WebGLRenderer) {
  ask(r);
  const t = depthTarget(4, 4);
  r.setRenderTarget(t);
  r.clear();
  r.setRenderTarget(null);
  shared.uShadow.value = shared.uDyn.value = t.depthTexture; // a blank stand-in until the street's own shadows exist
}
function ask(r: THREE.WebGLRenderer) {
  if ('userAgentData' in navigator) return; // Chromium passes; the question costs it 0.2 s on a slow phone
  const t = depthTarget(4, 4),
    o = new THREE.WebGLRenderTarget(1, 1),
    m = new THREE.ShaderMaterial({
      uniforms: { t: { value: t.depthTexture } },
      vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader:
        'uniform highp sampler2DShadow t; void main(){ gl_FragColor = vec4(texture(t, vec3(0.5, 0.5, 0.5))); }',
      depthTest: false,
    }),
    q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m),
    px = new Uint8Array(4);
  q.frustumCulled = false;
  r.setRenderTarget(t);
  r.clear();
  r.setRenderTarget(o);
  r.render(q, new THREE.Camera());
  r.readRenderTargetPixels(o, 0, 0, 1, 1, px);
  r.setRenderTarget(null);
  caps.rawShadow = px[0] < 128;
  for (const x of [t, o, m, q.geometry]) x.dispose();
}
export class Light {
  private r: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private atlas: THREE.WebGLRenderTarget;
  private dyn: THREE.WebGLRenderTarget;
  private cams: THREE.OrthographicCamera[] = [];
  private dcam = new THREE.OrthographicCamera(-4, 4, 4, -4, 0.1, 40);
  private sets: { s: number; rt: THREE.WebGLCubeRenderTarget }[][] = [[], []];
  private done = [false, false];
  /** The street has been photographed by day (0) and by night (1), or is about to be. */
  readonly asked = [false, false];
  private half = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

  constructor(r: THREE.WebGLRenderer, scene: THREE.Scene, track: Track, small: boolean) {
    this.r = r;
    this.scene = scene;
    const T = small ? 768 : 1280;
    this.atlas = depthTarget(T * 3, T * 2);
    this.dyn = depthTarget(small ? 512 : 1024, small ? 512 : 1024);
    for (const t of [this.atlas, this.dyn]) {
      r.setRenderTarget(t);
      r.clear();
    }
    r.setRenderTarget(null); // a shadow map the GPU has never seen would stop everything that reads it from drawing
    shared.uShadow.value = this.atlas.depthTexture;
    shared.uDyn.value = this.dyn.depthTexture;
    shared.uTexel.value.set(1 / (T * 3), 1 / (T * 2));
    // Cut the street into six boxes along the light's own sideways axis, each one as tight as the houses allow.
    const L = shared.uSun.value,
      a = track.at(0),
      b = track.at(track.length),
      ax = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z).normalize(),
      U = ax.clone().addScaledVector(L, -ax.dot(L)).normalize(),
      u0 = -14,
      per = (track.length + 24) / TILES;
    // Along the street, not along U: with the sun nearly in line, U alone would squeeze every tile together.
    shared.uSegA.value.copy(ax).divideScalar(per);
    shared.uSeg.value.set(1, -(ax.x * a.x + ax.y * a.y + ax.z * a.z + u0) / per, 0, 0);
    const side = new THREE.Vector3(-ax.z, 0, ax.x).normalize(),
      up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < TILES; i++) {
      const c = new THREE.OrthographicCamera();
      c.up.copy(U);
      const pts: THREE.Vector3[] = [];
      for (const e of [u0 + per * i, u0 + per * (i + 1)])
        for (const d of [-27, 27])
          for (const h of [-2.5, 17]) {
            const q = track.at(THREE.MathUtils.clamp(e, 0, track.length));
            pts.push(
              new THREE.Vector3(a.x, a.y, a.z)
                .addScaledVector(ax, e)
                .setY(q.y + h)
                .addScaledVector(side, d),
            );
          }
      const mid = pts.reduce((m, p) => m.add(p), new THREE.Vector3()).divideScalar(8);
      c.position.copy(mid).addScaledVector(L, 150);
      c.lookAt(mid);
      c.updateMatrixWorld();
      const box = new THREE.Box3();
      for (const p of pts) box.expandByPoint(p.clone().applyMatrix4(c.matrixWorldInverse));
      c.left = box.min.x;
      c.right = box.max.x;
      c.bottom = box.min.y;
      c.top = box.max.y;
      c.near = 1;
      c.far = -box.min.z + 6;
      c.updateProjectionMatrix();
      c.layers.set(1);
      this.cams.push(c);
      shared.uSM.value[i].multiplyMatrices(
        this.half,
        new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse),
      );
      void up;
    }
    this.dcam.layers.set(2);
  }
  private swap(layer: number, fn: () => void) {
    const was: [THREE.Mesh, THREE.Material | THREE.Material[]][] = [],
      hid: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.userData.depth && m.layers.isEnabled(layer)) {
        was.push([m, m.material]);
        m.material = m.userData.depth === 'leaf' ? depthLeaf : depthSolid;
        if (layer === 1 && !m.visible) {
          m.visible = true;
          hid.push(m);
        }
      }
    });
    fn();
    for (const [m, k] of was) m.material = k;
    for (const o of hid) o.visible = false;
  }
  /** Render the whole street's shadows. Called at load and again when the last houses and trees are in. */
  street() {
    const r = this.r,
      rt = this.atlas,
      T = rt.width / 3;
    this.swap(1, () => {
      this.cams.forEach((c, i) => {
        rt.viewport.set((i % 3) * T, Math.floor(i / 3) * T, T, T);
        rt.scissor.copy(rt.viewport);
        rt.scissorTest = true;
        r.setRenderTarget(rt);
        r.clear();
        r.render(this.scene, c);
      });
    });
    r.setRenderTarget(null);
  }
  /** Loose things on the street: only those whose shadow can fall near the rider are drawn. */
  readonly loose = new Visibility();
  private dynHid: THREE.Object3D[] = [];
  private head = new THREE.Vector3();
  private dynList: THREE.Mesh[] = [];
  private dynMaterials: (THREE.Material | THREE.Material[])[] = [];
  private swapMoving = (o: THREE.Object3D) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.userData.depth && m.layers.isEnabled(2)) {
      const head = m.userData.head as THREE.Object3D | undefined;
      if (head) {
        // Somebody whose shadow falls elsewhere. Three.js culls the rest of the bike by itself, but not a body that bends.
        const p = this.head.setFromMatrixPosition(head.matrixWorld).applyMatrix4(this.dcam.matrixWorldInverse);
        if (Math.abs(p.x) > this.dcam.right + BODY || Math.abs(p.y) > this.dcam.top + BODY) {
          m.visible = false;
          this.dynHid.push(m);
          return;
        }
      }
      this.dynList.push(m);
      this.dynMaterials.push(m.material);
      m.material = (m as THREE.SkinnedMesh).isSkinnedMesh ? depthSkin : depthSolid;
    }
  };
  /** The rider's own shadow, every frame, in a small box around them. */
  rider(x: number, y: number, z: number, on: boolean) {
    shared.uDynOn.value = on ? 1 : 0;
    if (!on) return;
    const c = this.dcam,
      L = shared.uSun.value,
      r = this.r;
    c.position.set(x + L.x * 16, y + 0.4 + L.y * 16, z + L.z * 16);
    c.lookAt(x, y + 0.4, z);
    c.left = -3.4;
    c.right = 3.4;
    c.bottom = -2.6;
    c.top = 2.6;
    c.near = 1;
    c.far = 34;
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    shared.uDynM.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).premultiply(this.half);
    for (const k of this.scene.children) if (k.visible && k.userData.moving) k.traverseVisible(this.swapMoving);
    r.setRenderTarget(this.dyn);
    try {
      this.loose.clip(c);
      r.render(this.scene, c);
    } finally {
      this.loose.restore();
    }
    r.setRenderTarget(null);
    for (const o of this.dynHid) o.visible = true;
    this.dynHid.length = 0;
    for (let i = 0; i < this.dynList.length; i++) this.dynList[i].material = this.dynMaterials[i];
    this.dynList.length = this.dynMaterials.length = 0;
  }
  /** Photograph the street from eight spots, one side of the view per call so no frame has to wait. Windows, paint and brick mirror the nearest two, and everything takes its fill light from them. */
  reflect(track: Track, i: number, face: number, hide: THREE.Object3D[], small: boolean, night: boolean) {
    const n = night ? 1 : 0,
      now = !!shared.uNight.value;
    setNight(night);
    if (!i && !face) this.done[n] = false;
    const head = shared.uHead.value.w;
    shared.uHead.value.w = 0;
    const vis = hide.map((o) => o.visible),
      was = shared.uFilm.value;
    hide.forEach((o) => {
      o.visible = false;
    });
    shared.uOut.value = 1;
    shared.uEnvK.value = 0;
    shared.uDynOn.value = 0;
    shared.uFilm.value = 0;
    const s = SPOTS[i];
    const p = (this.sets[n][i] ??= {
        s,
        rt: new THREE.WebGLCubeRenderTarget(small ? 64 : 128, {
          type: THREE.HalfFloatType,
          generateMipmaps: true,
          minFilter: THREE.LinearMipmapLinearFilter,
        }),
      }),
      c = new THREE.CubeCamera(0.3, 9000, p.rt),
      q = track.at(s);
    c.position.set(q.x, q.y + 2.6, q.z);
    c.coordinateSystem = this.r.coordinateSystem;
    c.updateCoordinateSystem();
    c.updateMatrixWorld();
    p.rt.texture.generateMipmaps = face === 5;
    // A picture cannot be read while it is being taken: WebGL throws such draws away, and the spot would stay black.
    const { value: e1 } = shared.uEnv,
      { value: e2 } = shared.uEnv2;
    shared.uEnv.value = shared.uEnv2.value = null;
    this.r.setRenderTarget(p.rt, face);
    this.r.render(this.scene, c.children[face] as THREE.Camera);
    this.r.setRenderTarget(null);
    shared.uEnv.value = e1;
    shared.uEnv2.value = e2;
    shared.uOut.value = 0;
    shared.uFilm.value = was;
    if (i === SPOTS.length - 1 && face === 5) this.done[n] = true;
    hide.forEach((o, k) => {
      o.visible = vis[k];
    });
    shared.uHead.value.w = head;
    setNight(now);
    shared.uEnvK.value = this.done[now ? 1 : 0] ? 1 : 0;
  }
  /** Blend from one spot to the next as you ride, so nothing pops. */
  near(s: number) {
    const n = shared.uNight.value;
    shared.uEnvK.value = this.done[n] ? 1 : 0;
    if (!this.done[n]) return;
    const P = this.sets[n];
    let i = 0;
    while (i < SPOTS.length - 2 && SPOTS[i + 1] < s) i++;
    shared.uEnv.value = P[i].rt.texture;
    shared.uEnv2.value = P[i + 1].rt.texture;
    shared.uEnvMix.value = Math.max(0, Math.min(1, (s - SPOTS[i]) / (SPOTS[i + 1] - SPOTS[i])));
  }
}
export let SPOTS = [22, 75, 135, 200, 285, 375, 470, 565];
export const setSpots = (s: number[]) => {
  SPOTS = s;
};
