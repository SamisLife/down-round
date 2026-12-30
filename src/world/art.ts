// Loads the scanned surfaces, leaves and sky. Small versions first so you can ride at once; sharp ones swap in quietly.
import * as THREE from 'three';
import { shared } from './material.ts';

let names: string[] = [],
  hiGain: number[] = [],
  loGain: number[] = [];
const bmp = async (u: string) => {
  const r = await fetch(u);
  if (!r.ok) throw new Error(`${u}: ${r.status}`);
  return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
};
let cv: CanvasRenderingContext2D | null = null;
function pixels(b: ImageBitmap) {
  if (!cv || cv.canvas.width < b.width || cv.canvas.height < b.height) {
    const c = document.createElement('canvas');
    c.width = b.width;
    c.height = b.height;
    cv = c.getContext('2d', { willReadFrequently: true })!;
  }
  cv.drawImage(b, 0, 0);
  const d = cv.getImageData(0, 0, b.width, b.height).data;
  b.close();
  return d;
}
function array(size: number, n: number, srgb: boolean, aniso: number) {
  const t = new THREE.DataArrayTexture(new Uint8Array(size * size * 4 * n), size, size, n);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  return t;
}
function leafTexture(
  rgb: Uint8ClampedArray,
  a: Uint8ClampedArray,
  w: number,
  h: number,
  aniso: number,
  keep: number[],
) {
  for (let i = 0; i < rgb.length; i += 4) rgb[i + 3] = a[i];
  const t = new THREE.DataTexture(rgb, w, h, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = aniso;
  t.generateMipmaps = false;
  // Mipmaps by hand: plain averaging thins leaves out with distance, so each level's alpha is raised to keep the same cover. The gains come from the bake.
  const mips: { data: Uint8ClampedArray; width: number; height: number }[] = [{ data: rgb, width: w, height: h }];
  let p: Uint8ClampedArray = rgb,
    W = w,
    H = h;
  while (W > 1 || H > 1) {
    const nw = Math.max(1, W >> 1),
      nh = Math.max(1, H >> 1),
      q = new Uint8ClampedArray(nw * nh * 4),
      sx = W > 1 ? 1 : 0,
      sy = H > 1 ? 1 : 0;
    for (let y = 0; y < nh; y++)
      for (let x = 0; x < nw; x++) {
        const o = (y * nw + x) * 4,
          a0 = ((y << sy) * W + (x << sx)) * 4,
          a1 = a0 + 4 * sx,
          a2 = a0 + W * 4 * sy,
          a3 = a2 + 4 * sx;
        for (let c = 0; c < 4; c++) q[o + c] = (p[a0 + c] + p[a1 + c] + p[a2 + c] + p[a3 + c] + 2) >> 2;
      }
    const out = q.slice(),
      g = keep[mips.length - 1] ?? 1;
    if (g !== 1) for (let i = 3; i < out.length; i += 4) out[i] = q[i] * g;
    mips.push({ data: out, width: nw, height: nh });
    p = q;
    W = nw;
    H = nh;
  }
  t.mipmaps = mips as unknown as typeof t.mipmaps;
  t.needsUpdate = true;
  return t;
}
function skyTexture(b: ImageBitmap) {
  const w = b.width,
    h = b.height,
    d = pixels(b),
    f = new Uint8ClampedArray(d.length);
  for (let y = 0; y < h; y++) f.set(d.subarray(y * w * 4, (y + 1) * w * 4), (h - 1 - y) * w * 4);
  const t = new THREE.DataTexture(f, w, h, THREE.RGBAFormat);
  t.wrapS = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
/** The sharp sky, as soon as the first picture is up. */
export async function loadSky(r: THREE.WebGLRenderer) {
  const t = skyTexture(await bmp('/art/hi/sky.webp'));
  r.initTexture(t);
  const old = shared.uSky.value;
  shared.uSky.value = t;
  shared.uSkyK.value = 1.58;
  old?.dispose();
}

const SUN_GAIN = { r: 1.18, g: 1.06, b: 0.95 };
const AMBIENT_GAIN = { r: 0.82, g: 0.94, b: 1.12 };

/** Everything the first frame needs. */
export async function loadArt(aniso: number) {
  const light = (await (await fetch('/art/light.json')).json()) as {
    sun: number[];
    sh: number[][];
    layers: string[];
    leafLo: number[];
    leafHi: number[];
  };
  names = light.layers;
  hiGain = light.leafHi;
  shared.uSunCol.value.set(light.sun[0] * SUN_GAIN.r, light.sun[1] * SUN_GAIN.g, light.sun[2] * SUN_GAIN.b);
  light.sh.forEach((v, i) =>
    shared.uSH.value[i].set(v[0] * AMBIENT_GAIN.r, v[1] * AMBIENT_GAIN.g, v[2] * AMBIENT_GAIN.b),
  );
  loGain = light.leafLo;
  const [sky, ...img] = await Promise.all([bmp('/art/lo/sky.webp'), ...names.map((n) => bmp(`/art/lo/${n}.webp`))]);
  shared.uSky.value = skyTexture(sky);
  const A = array(512, names.length, true, aniso);
  names.forEach((_, i) => (A.image.data as Uint8Array).set(pixels(img[i]), i * 512 * 512 * 4));
  A.needsUpdate = true;
  shared.uAlb.value = A;
  // Flat stand-ins until the relief arrives a moment later; blue is roughness.
  const B = array(1, names.length, false, 1);
  (B.image.data as Uint8Array).forEach((_, i, d) => {
    d[i] = [128, 128, 215, 255][i % 4];
  });
  B.needsUpdate = true;
  shared.uNrm.value = B;
}
/** Leaves, just after the first picture and before anything grows. */
export async function loadLeaves(aniso: number) {
  const [l, a] = await Promise.all([bmp('/art/lo/leaves.webp'), bmp('/art/lo/leaves-a.webp')]),
    w = l.width,
    h = l.height;
  shared.uLeaf.value = leafTexture(pixels(l), pixels(a), w, h, aniso, loGain);
}
/** Bumps and roughness, once you are already rolling. */
export async function loadDetail(aniso: number) {
  const img = await Promise.all(names.map((n) => bmp(`/art/lo/${n}-n.webp`)));
  if ((shared.uNrm.value.image as { width: number }).width > 1) return;
  const B = array(512, names.length, false, Math.min(4, aniso));
  for (let i = 0; i < names.length; i++) {
    (B.image.data as Uint8Array).set(pixels(img[i]), i * 512 * 512 * 4);
    await new Promise((ok) => setTimeout(ok, 12));
  }
  B.needsUpdate = true;
  const old = shared.uNrm.value;
  shared.uNrm.value = B;
  old?.dispose();
}
/** Sharp versions, decoded in the background and handed over through `when` so uploads wait for a calm moment. */
export async function sharpen(r: THREE.WebGLRenderer, aniso: number, when: () => Promise<void>) {
  const L = names.length,
    A = array(1024, L, true, aniso),
    B = array(1024, L, false, Math.min(4, aniso));
  for (let i = 0; i < L; i++)
    for (const [t, s] of [
      [A, ''],
      [B, '-n'],
    ] as const) {
      const b = await bmp(`/art/hi/${names[i]}${s}.webp`);
      await when();
      (t.image.data as Uint8Array).set(pixels(b), i * 1024 * 1024 * 4);
    }
  const [l, a] = await Promise.all([bmp('/art/hi/leaves.webp'), bmp('/art/hi/leaves-a.webp')]);
  const w = l.width,
    h = l.height;
  await when();
  const leaf = leafTexture(pixels(l), pixels(a), w, h, aniso, hiGain);
  for (const [t, u] of [
    [A, shared.uAlb],
    [B, shared.uNrm],
    [leaf, shared.uLeaf],
  ] as const) {
    await when();
    t.needsUpdate = true;
    r.initTexture(t);
    const old = u.value;
    u.value = t;
    old?.dispose();
  }
}
