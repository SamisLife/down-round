// Every texture is drawn on the device at load, so none of them is downloaded.
import * as THREE from 'three';
import type { Hill } from '../../shared/hill.ts';
import { rng } from './geo.ts';

let maxAniso = 4;
export const setAniso = (n: number) => {
  maxAniso = n;
};
export const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: false })!;
  return [c, g] as const;
};
export function tex(c: HTMLCanvasElement, repeat = true, data = false) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = data ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  return t;
}

/** Repeating window for distant houses. */
export function farWindows() {
  // Alpha marks glass, which the shader makes mirror-smooth.
  const w = 64,
    d = new Uint8Array(w * w * 4),
    r = rng(4);
  for (let y = 0; y < w; y++)
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4,
        g = x > 21 && x < 43 && y > 17 && y < 47 && x !== 32 && y !== 32,
        f = x > 17 && x < 47 && y > 13 && y < 51,
        k = g ? 40 : f ? 250 : 226 + r() * 14 - (y < 3 ? 40 : 0);
      d.set([k, g ? 48 : k, g ? 54 : k - 2, g ? 0 : 255], o);
    }
  const t = new THREE.DataTexture(d, w, w, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = maxAniso;
  t.needsUpdate = true;
  return t;
}

type Region = readonly [number, number, number, number];
/** Paints the map data as weights: red = paving, green = planting, blue = asphalt. */
export function groundMap(hill: Hill, reg: Region, w: number, near: boolean) {
  const [x0, z0, x1, z1] = reg,
    k = w / (x1 - x0),
    h = Math.round((z1 - z0) * k),
    [c, g] = canvas(w, h),
    r = rng(9);
  g.fillStyle = near ? '#2e9600' : '#9a6500';
  g.fillRect(0, 0, w, h);
  // Back gardens and roofs seen from above: soft patches rather than flat colour.
  for (let i = 0; i < (near ? 1500 : 5200); i++) {
    g.fillStyle = ['rgba(0,255,0,.5)', 'rgba(60,190,0,.45)', 'rgba(255,0,0,.4)', 'rgba(0,230,0,.4)'][
      Math.floor(r() * 4)
    ];
    const s = (near ? 3 + r() * 9 : 6 + r() * 16) * k;
    g.fillRect(r() * w, r() * h, s, s * (0.5 + r()));
  }
  const path = (p: ArrayLike<number>, o: number, n: number, s: number) => {
    g.beginPath();
    for (let i = 0; i < n; i++) g.lineTo((p[o + i * 2] / s - x0) * k, (p[o + i * 2 + 1] / s - z0) * k);
  };
  const gh = hill.i16('green_h'),
    gp = hill.i16('green_p');
  for (let i = 0, o = 0; i < gh.length; o += gh[i++] * 2) {
    path(gp, o, gh[i], 10);
    g.fillStyle = '#00ff00';
    g.fill();
  }
  g.lineJoin = 'round';
  g.lineCap = 'butt';
  const rh = hill.i16('road_h'),
    rp = hill.i16('road_p');
  const pass = (fn: (wd: number, steps: boolean) => [string, number] | null) => {
    for (let i = 0, o = 0; i < rh.length; i += 3) {
      const st = fn(rh[i] / 10, rh[i + 1] === 1);
      if (st) {
        path(rp, o, rh[i + 2], 10);
        g.strokeStyle = st[0];
        g.lineWidth = st[1] * k;
        g.stroke();
      }
      o += rh[i + 2] * 2;
    }
  };
  pass((wd, st) => (st || wd < 6 ? null : ['#ff0000', wd + 8.5]));
  pass((wd, st) => (st || wd < 6 ? null : ['#b30000', wd + 0.8]));
  pass((wd, st) => (st ? ['#ff0000', wd] : ['#0000ff', wd]));
  if (near && !hill.meta.id) {
    // The crooked block: planted beds, and the straight stairways that run down either side.
    g.save();
    g.translate((0 - x0) * k, (0 - z0) * k);
    g.rotate(Math.atan2(-24.8, 142.8));
    g.fillStyle = '#00a800';
    g.fillRect(9 * k, -9.7 * k, 126 * k, 19.4 * k);
    for (let i = 0; i < 1500; i++) {
      g.fillStyle = ['#00ff00', '#009000', '#305000', '#00c800'][Math.floor(r() * 4)];
      g.globalAlpha = 0.5;
      g.beginPath();
      g.arc((10 + r() * 124) * k, (r() * 19 - 9.5) * k, (0.3 + r() * 0.9) * k, 0, 7);
      g.fill();
    }
    g.globalAlpha = 1;
    for (const s of [-1, 1]) {
      g.fillStyle = '#ff0000';
      g.fillRect(8 * k, (s * 10.7 - 1) * k, 128 * k, 2 * k);
      g.fillStyle = 'rgba(0,0,0,.35)';
      for (let x = 8; x < 136; x += 0.85) g.fillRect(x * k, (s * 10.7 - 1) * k, Math.max(1, 0.16 * k), 2 * k);
    }
    g.restore();
  }
  return tex(c, false, true);
}
export function label(
  text: string,
  o: { bg: string; fg: string; w?: number; h?: number; border?: string; size?: number; font?: string },
) {
  const w = o.w ?? 512,
    h = o.h ?? 128,
    [c, g] = canvas(w, h);
  g.fillStyle = o.bg;
  g.fillRect(0, 0, w, h);
  if (o.border) {
    g.strokeStyle = o.border;
    g.lineWidth = h * 0.06;
    g.strokeRect(h * 0.06, h * 0.06, w - h * 0.12, h - h * 0.12);
  }
  g.fillStyle = o.fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 ${o.size ?? h * 0.62}px ${o.font ?? 'Overpass, "Arial Narrow", sans-serif'}`;
  g.fillText(text, w / 2, h * 0.54, w * 0.88);
  return tex(c, false);
}

/** What is printed on the back of the shirt: the bridge, a sinking sun, and where you are. */
export function shirtPrint(place = '20TH ST') {
  const [c, g] = canvas(512, 512);
  // A screen-printed race number. Leave enough clear space for the shoulder seams.
  g.textAlign = 'center';
  g.fillStyle = '#162334';
  g.font = '900 74px Overpass, system-ui, sans-serif';
  g.fillText('DOWN ROUND', 256, 87, 460);
  g.save();
  g.transform(1, 0, -0.11, 1, 27, 0);
  g.font = 'italic 900 416px Overpass, system-ui, sans-serif';
  g.fillText('20', 256, 399, 435);
  g.restore();
  g.fillStyle = '#bc371f';
  g.fillRect(48, 425, 416, 9);
  g.font = '900 34px Overpass, system-ui, sans-serif';
  g.fillText(`${place}  /  SAN FRANCISCO`, 256, 481, 420);
  // Worn from many washes.
  g.globalCompositeOperation = 'destination-out';
  const r = rng(12);
  for (let i = 0; i < 1500; i++) {
    g.globalAlpha = 0.25 + r() * 0.5;
    g.fillRect(r() * 512, r() * 512, 1 + r() * 2.4, 1 + r() * 2.4);
  }
  const t = tex(c, false);
  t.anisotropy = 8;
  return t;
}
