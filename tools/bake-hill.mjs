// Turns raw OSM + USGS data into one small binary the game loads, public/data/<hill>.bin, plus a baked sun/sky lightmap,
// public/data/<hill>-light.webp. `node tools/bake-hill.mjs [20th] [output folder]`; per-hill settings are in hills.mjs.
import { mkdir, writeFile } from 'node:fs/promises';
import { brotliCompressSync } from 'node:zlib';
import Delaunator from 'delaunator';
import sharp from 'sharp';
import { SUN_AZ, SUN_EL, json, loadDem, toXZ } from './geo.mjs';

import { pathToFileURL } from 'node:url';
import { CFG, HILL } from './hills.mjs';

const OUT = process.argv[3] ? pathToFileURL(process.argv[3] + '/') : new URL('../public/data/', import.meta.url);
await mkdir(OUT, { recursive: true });
let seed = 415; // deterministic, so re-baking gives the same street
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const [streetDem, cityDem, bayDem, streetsRaw, buildingsRaw, skylineRaw] = await Promise.all([
  loadDem('dem_street'),
  loadDem('dem_city'),
  loadDem('dem_bay'),
  json('streets.json'),
  json('buildings.json'),
  json('skyline.json'),
]);
const dem = (x, z) => (streetDem.inside(x, z, 3) ? streetDem.sample(x, z) : cityDem.sample(x, z));
const geom = (w) => (w.geometry ?? w.members.find((m) => m.role === 'outer').geometry).map((p) => toXZ(p.lat, p.lon));
const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : undefined;
};

// ---------- route: the real street centreline ----------
const ROUTE = CFG.route;
let line = CFG.rollIn;
for (const id of ROUTE) {
  const g = geom(streetsRaw.elements.find((e) => e.id === id));
  if (g[0][0] > g.at(-1)[0]) g.reverse();
  for (const p of g) if (!line.length || Math.hypot(p[0] - line.at(-1)[0], p[1] - line.at(-1)[1]) > 0.4) line.push(p);
}
if (CFG.from !== undefined) {
  // cut to length
  const cutAt = (x) => {
      const i = line.findIndex((p) => p[0] > x),
        [a, b] = [line[i - 1], line[i]],
        t = (x - a[0]) / (b[0] - a[0]);
      return [x, a[1] + (b[1] - a[1]) * t];
    },
    a = cutAt(CFG.from),
    b = cutAt(CFG.to);
  line = [a, ...line.filter((p) => p[0] > a[0] && p[0] < b[0]), b];
}
const STEP = 0.5;
function resample(pts, step) {
  const out = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1],
      [bx, bz] = pts[i],
      L = Math.hypot(bx - ax, bz - az);
    let t = step - carry;
    while (t <= L) {
      out.push([ax + ((bx - ax) * t) / L, az + ((bz - az) * t) / L]);
      t += step;
    }
    carry = L - (t - step);
  }
  return out;
}
const gauss = (arr, sigma) =>
  arr.map((_, i) => {
    let s = 0,
      w = 0;
    const r = Math.ceil(sigma * 3);
    for (let k = -r; k <= r; k++) {
      const j = clamp(i + k, 0, arr.length - 1),
        g = Math.exp((-k * k) / (2 * sigma * sigma));
      s += arr[j] * g;
      w += g;
    }
    return s / w;
  });
let path = resample(line, STEP);
{
  const w = CFG.smoothing ?? 1.6,
    xs = gauss(
      path.map((p) => p[0]),
      w,
    ),
    zs = gauss(
      path.map((p) => p[1]),
      w,
    );
  path = resample(
    xs.map((x, i) => [x, zs[i]]),
    STEP,
  );
}
const N = path.length;
const px = path.map((p) => p[0]),
  pz = path.map((p) => p[1]);
const sAt = (x) => {
  let b = 0;
  for (let i = 0; i < N; i++) if (Math.abs(px[i] - x) < Math.abs(px[b] - x)) b = i;
  return b * STEP;
};
const crossX = { ...CFG.cross };
for (const [k, name] of Object.entries(CFG.crossNames ?? {})) {
  // measure where each named street really meets the route
  let best = null;
  for (const e of streetsRaw.elements)
    if (e.tags?.name === name && e.geometry) {
      const g = geom(e);
      for (let i = 1; i < g.length; i++)
        for (let t = 0; t <= 1; t += 0.05) {
          const x = g[i - 1][0] + (g[i][0] - g[i - 1][0]) * t,
            z = g[i - 1][1] + (g[i][1] - g[i - 1][1]) * t;
          if (Math.abs(x - CFG.cross[k]) > 30) continue;
          const d = Math.abs(z - pz[Math.round(sAt(x) / STEP)]);
          if (!best || d < best.d) best = { d, x };
        }
    }
  if (best && best.d < 6) crossX[k] = best.x;
  else console.warn('no crossing found for', name, best);
}
const S = Object.fromEntries(Object.entries(crossX).map(([k, x]) => [k, sAt(x)]));
const [crookedStart, crookedEnd] = CFG.crooked(S),
  [propsA, propsB] = CFG.props(S, sAt);
const inCrooked = (s) => s > crookedStart && s < crookedEnd;
const bridge = CFG.bridge?.map(sAt),
  onBridge = (s) => !!bridge && s > bridge[0] && s < bridge[1],
  hall = CFG.hall?.map(sAt),
  inHall = (s, m = 0) => !!hall && s > hall[0] - m && s < hall[1] + m;
// Median across the road first, so parked cars or walls in the DEM cannot make bumps.
const yRaw = path.map((p, i) => dem(p[0], p[1]));
if (bridge) {
  const [a, b] = bridge.map((s) => Math.round(s / STEP)),
    ya = yRaw[a],
    yb = yRaw[b];
  for (let i = a; i <= b; i++) yRaw[i] = ya + ((yb - ya) * (i - a)) / (b - a);
}
const y4 = gauss(yRaw, 4),
  y8 = gauss(yRaw, 7);
const py = y4.map((v, i) => {
  const k = smooth(crookedEnd - 4, crookedEnd + 14, i * STEP);
  return v * (1 - k) + y8[i] * k;
});
const HALF_CROOKED = 5.75 / 2,
  HALF_STREET = 5.6,
  WALK = 4.4;
const crossings = Object.values(S);
const half = path.map((_, i) => {
  const s = i * STEP;
  const inn = smooth(crookedStart - 5, crookedStart + 3, s) * (1 - smooth(crookedEnd - 5, crookedEnd + 4, s));
  return HALF_STREET + (HALF_CROOKED - HALF_STREET) * inn;
});
const tang = path.map((_, i) => {
  const a = path[Math.max(0, i - 1)],
    b = path[Math.min(N - 1, i + 1)],
    L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
});
const at = (i, d) => [px[i] - tang[i][1] * d, pz[i] + tang[i][0] * d]; // +d is to the rider's right
let minR = 1e9;
for (let i = 4; i < N - 4; i++) {
  const a = tang[i - 2],
    b = tang[i + 2];
  const w = Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1])) / (4 * STEP);
  minR = Math.min(minR, 1 / w);
}
console.log(
  'route',
  (N * STEP).toFixed(0) + ' m, min radius',
  minR.toFixed(1),
  S,
  'drop',
  (Math.max(...py) - Math.min(...py)).toFixed(1),
);

// nearest route sample (grid-accelerated)
const cell = new Map();
const CK = 12;
path.forEach((p, i) => {
  const k = `${Math.floor(p[0] / CK)},${Math.floor(p[1] / CK)}`;
  (cell.get(k) ?? cell.set(k, []).get(k)).push(i);
});
function nearest(x, z, maxR = 72) {
  const cx = Math.floor(x / CK),
    cz = Math.floor(z / CK);
  let best = -1,
    bd = maxR * maxR;
  const R = Math.ceil(maxR / CK);
  for (let r = 0; r <= R; r++) {
    if (best >= 0 && (r - 1) * CK > Math.sqrt(bd)) break;
    for (let a = -r; a <= r; a++)
      for (let b = -r; b <= r; b++) {
        if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue;
        for (const i of cell.get(`${cx + a},${cz + b}`) ?? []) {
          const d = (px[i] - x) ** 2 + (pz[i] - z) ** 2;
          if (d < bd) {
            bd = d;
            best = i;
          }
        }
      }
  }
  return best < 0 ? null : { i: best, dist: Math.sqrt(bd) };
}
const nearCrossing = (s, m) => crossings.some((c) => Math.abs(s - c) < m);
// Ground height that agrees with the road wherever the two meet.
function ground(x, z) {
  const g = dem(x, z),
    n = nearest(x, z, 14);
  if (!n) return g;
  const s = n.i * STEP;
  if (onBridge(s)) return g;
  const hw = half[n.i],
    flat = inCrooked(s) ? hw + 0.5 : hw + WALK;
  return py[n.i] + (g - py[n.i]) * smooth(flat, flat + (inCrooked(s) ? 2.2 : 3.5), n.dist);
}

// ---------- buildings ----------
const inPoly = (x, z, p) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0])
      c = !c;
  return c;
};
const area = (p) => {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  return a / 2;
};
function simplify(p) {
  // drop points closer than 0.4 m to the line through their neighbours
  let out = p.slice(),
    changed = true;
  while (changed && out.length > 4) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i + out.length - 1) % out.length],
        b = out[i],
        c = out[(i + 1) % out.length];
      const L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1,
        d = Math.abs((c[0] - a[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (c[1] - a[1])) / L;
      if (d < 0.4) {
        out.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return out;
}
function obb(p) {
  // minimum-area rectangle over edge directions
  let best = null;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length],
      a = Math.atan2(q[1] - p[i][1], q[0] - p[i][0]),
      c = Math.cos(a),
      s = Math.sin(a);
    let u0 = 1e9,
      u1 = -1e9,
      v0 = 1e9,
      v1 = -1e9;
    for (const [x, z] of p) {
      const u = x * c + z * s,
        v = -x * s + z * c;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const A = (u1 - u0) * (v1 - v0);
    if (!best || A < best.A) {
      const u = (u0 + u1) / 2,
        v = (v0 + v1) / 2;
      best = { A, x: u * c - v * s, z: u * s + v * c, w: u1 - u0, d: v1 - v0, a };
    }
  }
  return best;
}
const near = [],
  far = [];
let cut = 0;
for (const b of buildingsRaw.elements) {
  if (
    CFG.skipIds.includes(b.id) ||
    (b.type === 'relation' && !b.members?.some((m) => m.role === 'outer' && m.geometry))
  )
    continue;
  let p = geom(b);
  if (p.length < 4) continue;
  p.pop();
  p = simplify(p);
  if (area(p) < 0) p.reverse();
  // Mapped a little into the street? Move those corners back to the building line.
  if (CFG.push)
    p = p.map((q) => {
      const n = nearest(q[0], q[1], 20),
        m = n && inHall(n.i * STEP, 8) ? 13 : 10.4;
      if (!n || n.dist >= m) return q;
      const dx = q[0] - px[n.i],
        dz = q[1] - pz[n.i],
        L = Math.hypot(dx, dz);
      return L < 3 ? q : [px[n.i] + (dx / L) * m, pz[n.i] + (dz / L) * m];
    });
  const A = Math.abs(area(p));
  if (A < 18) continue;
  const c = [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
  if (c[0] < CFG.build.x0 || c[0] > CFG.build.x1 || c[1] < CFG.build.z0 || c[1] > CFG.build.z1) continue;
  if (CFG.skipName.test(b.tags.name ?? '')) {
    console.log('landmark skipped:', b.tags.name, c.map(Math.round));
    continue;
  }
  const h = clamp(num(b.tags.height) ?? (num(b.tags['building:levels']) ?? 3) * 3.2, 3, 120);
  const ys = p.map((q) => ground(q[0], q[1])),
    y0 = Math.min(...ys),
    top = ys.reduce((a, v) => a + v, 0) / ys.length + h;
  let dm = 1e9,
    overlap = false;
  for (const q of [...p, c]) {
    const n = nearest(q[0], q[1], 72);
    if (n) {
      dm = Math.min(dm, n.dist);
      if (n.dist < half[n.i] + 0.6) overlap = true;
    }
  }
  if (overlap) {
    cut++;
    continue;
  }
  if (dm < 48) near.push({ p, y0, top, h, c, dm, A });
  else {
    const o = obb(p);
    far.push({ x: o.x, z: o.z, w: o.w, d: o.d, a: o.a, y0: y0 - 1, top });
  }
}
console.log('buildings near', near.length, 'far', far.length, 'dropped on road', cut);

// ---------- baked light: sun shadows + sky occlusion over the street corridor ----------
const sun = [Math.sin(SUN_AZ) * Math.cos(SUN_EL), Math.sin(SUN_EL), -Math.cos(SUN_AZ) * Math.cos(SUN_EL)];
const R = CFG.R;
const RW = (R.x1 - R.x0) / R.res,
  RH = (R.z1 - R.z0) / R.res;
const base = new Float32Array(RW * RH),
  surf = new Float32Array(RW * RH);
for (let r = 0; r < RH; r++)
  for (let c = 0; c < RW; c++)
    base[r * RW + c] = surf[r * RW + c] = ground(R.x0 + (c + 0.5) * R.res, R.z0 + (r + 0.5) * R.res);
const raster = (p, fn) => {
  const xs = p.map((q) => q[0]),
    zs = p.map((q) => q[1]);
  for (
    let r = Math.max(0, Math.floor((Math.min(...zs) - R.z0) / R.res));
    r <= Math.min(RH - 1, (Math.max(...zs) - R.z0) / R.res);
    r++
  )
    for (
      let c = Math.max(0, Math.floor((Math.min(...xs) - R.x0) / R.res));
      c <= Math.min(RW - 1, (Math.max(...xs) - R.x0) / R.res);
      c++
    )
      if (inPoly(R.x0 + (c + 0.5) * R.res, R.z0 + (r + 0.5) * R.res, p)) fn(r * RW + c);
};
for (const b of near)
  raster(b.p, (k) => {
    surf[k] = Math.max(surf[k], b.top);
  });
for (const b of far) {
  const c = Math.cos(b.a),
    s = Math.sin(b.a);
  raster(
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([u, v]) => [
      b.x + ((u * b.w) / 2) * c - ((v * b.d) / 2) * s,
      b.z + ((u * b.w) / 2) * s + ((v * b.d) / 2) * c,
    ]),
    (k) => {
      surf[k] = Math.max(surf[k], b.top);
    },
  );
}

// ---------- props: trees, flowers, lamps, parked cars ----------
const trees = [],
  flowers = [],
  lamps = [],
  cars = [];
const clearOf = (x, z, m) => {
  const n = nearest(x, z, 20);
  return !n || n.dist > half[n.i] + m;
};
const inBuilding = (x, z) => {
  const c = Math.floor((x - R.x0) / R.res),
    r = Math.floor((z - R.z0) / R.res);
  return c >= 0 && r >= 0 && c < RW && r < RH && surf[r * RW + c] - base[r * RW + c] > 1;
};
for (const e of streetsRaw.elements)
  if (e.type === 'node' && e.tags?.natural === 'tree') {
    const [x, z] = toXZ(e.lat, e.lon);
    if (clearOf(x, z, 0.7) && !inBuilding(x, z) && x > CFG.treeX[0] && x < CFG.treeX[1])
      trees.push([x, ground(x, z), z, 0.8 + rnd() * 0.5]);
  }
for (let s = propsA + 24; s < propsB - 10; s += 13 + rnd() * 7)
  for (const side of [-1, 1]) {
    if (nearCrossing(s, 15) || rnd() < 0.25 || onBridge(s)) continue;
    const i = Math.round(s / STEP),
      [x, z] = at(i, side * (half[i] + 1));
    if (!inBuilding(x, z)) trees.push([x, py[i], z, 0.7 + rnd() * 0.4]);
  }
for (const e of streetsRaw.elements)
  if (/park|garden/.test(e.tags?.leisure ?? '') && e.geometry) {
    const p = geom(e),
      A = Math.abs(area(p));
    const xs = p.map((q) => q[0]),
      zs = p.map((q) => q[1]);
    for (let k = 0; k < Math.min(140, A / 130); k++) {
      const x = Math.min(...xs) + rnd() * (Math.max(...xs) - Math.min(...xs)),
        z = Math.min(...zs) + rnd() * (Math.max(...zs) - Math.min(...zs));
      if (inPoly(x, z, p) && clearOf(x, z, 3) && !inBuilding(x, z) && x > CFG.treeX[0] && x < CFG.treeX[1])
        trees.push([x, ground(x, z), z, 1 + rnd() * 0.9]);
    }
  }
// The crooked block's flower beds fill the space between the switchbacks.
const axis = (x) => (-24.8 * x) / 142.8;
if (CFG.flowers)
  for (let k = 0; k < 9000 && flowers.length < 1900; k++) {
    const x = 9 + rnd() * 126,
      z = axis(x) + (rnd() * 2 - 1) * 9.6,
      n = nearest(x, z, 20);
    if (n.dist < half[n.i] + 1.25 || inBuilding(x, z)) continue;
    const bed = Math.sin(x * 0.35) + Math.cos(z * 0.6 + x * 0.12);
    flowers.push([
      x,
      ground(x, z),
      z,
      0.32 + rnd() * 0.42,
      (bed > 0.7 ? 0 : bed > 0 ? 1 : bed > -0.8 ? 2 : 3) + (rnd() < 0.3 ? 4 : 0),
    ]);
  }
for (let s = CFG.lampsFrom(S, sAt); s < propsB; s += inCrooked(s) ? 26 : 30) {
  if (nearCrossing(s, 9)) continue;
  const side = Math.round(s / 30) % 2 ? 1 : -1,
    i = Math.round(s / STEP),
    d = side * (half[i] + (inCrooked(s) ? 1.5 : 0.7));
  const [x, z] = at(i, d);
  lamps.push([
    x,
    onBridge(s) ? py[i] : ground(x, z),
    z,
    Math.atan2(tang[i][0], tang[i][1]) + (side > 0 ? Math.PI / 2 : -Math.PI / 2),
  ]);
}
for (const side of [-1, 1])
  for (let s = propsA + 26; s < propsB - 14; s += 5.6 + rnd() * 1.4) {
    if (
      nearCrossing(s, 14) ||
      rnd() < (CFG.sparse ?? 0.3) ||
      onBridge(s) ||
      (bridge && s > bridge[0] - 22 && s < bridge[1] + 8)
    )
      continue;
    const i = Math.round(s / STEP);
    cars.push([s, side * (half[i] - 1.15), Math.floor(rnd() * 4096)]);
  }
for (const t of trees) {
  const c = Math.round((t[0] - R.x0) / R.res),
    r = Math.round((t[2] - R.z0) / R.res),
    rad = Math.round((2 * t[3]) / R.res);
  for (let a = -rad; a <= rad; a++)
    for (let b = -rad; b <= rad; b++) {
      const k = (r + a) * RW + c + b;
      if (a * a + b * b <= rad * rad && r + a >= 0 && r + a < RH && c + b >= 0 && c + b < RW) t.push(k);
    }
}
const treeTop = new Float32Array(RW * RH);
for (const t of trees) for (const k of t.splice(4)) treeTop[k] = Math.max(treeTop[k], t[1] + 5.2 * t[3]);
const occl = surf.map((v, k) => Math.max(v, treeTop[k]));

function sunLit(x, y, z, m = occl) {
  const tl = Math.tan(SUN_EL),
    hx = Math.sin(SUN_AZ),
    hz = -Math.cos(SUN_AZ);
  for (let t = 0.8; t < 110; t += t < 12 ? 0.6 : 1.5) {
    const c = Math.floor((x + hx * t - R.x0) / R.res),
      r = Math.floor((z + hz * t - R.z0) / R.res);
    if (c < 0 || r < 0 || c >= RW || r >= RH) return 1;
    if (m[r * RW + c] > y + 0.15 + t * tl) return 0;
  }
  return 1;
}
const light = Buffer.alloc(RW * RH * 3);
const DIRS = Array.from({ length: 10 }, (_, k) => [Math.cos((k * Math.PI) / 5), Math.sin((k * Math.PI) / 5)]);
const bAt = (c, r) => base[clamp(r, 0, RH - 1) * RW + clamp(c, 0, RW - 1)];
const lit = new Float32Array(RW * RH),
  sky = new Float32Array(RW * RH);
for (let r = 0; r < RH; r++)
  for (let c = 0; c < RW; c++) {
    const k = r * RW + c,
      x = R.x0 + (c + 0.5) * R.res,
      z = R.z0 + (r + 0.5) * R.res,
      y = base[k];
    const nx = -(bAt(c + 2, r) - bAt(c - 2, r)) / (4 * R.res),
      nz = -(bAt(c, r + 2) - bAt(c, r - 2)) / (4 * R.res),
      L = Math.hypot(nx, 1, nz);
    lit[k] = sunLit(x, y, z);
    if (!(r & 1) && !(c & 1)) {
      let o = 0;
      for (const [a, b] of DIRS) {
        let m = 0;
        for (const t of [1, 2.5, 5, 9, 15]) {
          const cc = Math.round(c + (a * t) / R.res),
            rr = Math.round(r + (b * t) / R.res);
          if (cc >= 0 && rr >= 0 && cc < RW && rr < RH) m = Math.max(m, (surf[rr * RW + cc] - y) / t);
        }
        o += 1 / Math.sqrt(1 + m * m);
      }
      o /= DIRS.length;
      sky[k] = o;
    }
  }
for (let r = 0; r < RH; r++)
  for (let c = 0; c < RW; c++) if (r & 1 || c & 1) sky[r * RW + c] = sky[(r & ~1) * RW + (c & ~1)];
const blur = (src, rad) => {
  let a = src;
  for (const [dx, dz] of [
    [1, 0],
    [0, 1],
  ]) {
    const o = new Float32Array(a.length);
    for (let r = 0; r < RH; r++)
      for (let c = 0; c < RW; c++) {
        let s = 0;
        for (let k = -rad; k <= rad; k++) s += a[clamp(r + dz * k, 0, RH - 1) * RW + clamp(c + dx * k, 0, RW - 1)];
        o[r * RW + c] = s / (2 * rad + 1);
      }
    a = o;
  }
  return a;
};
const litB = blur(lit, 1),
  skyB = blur(sky, 2);
for (let k = 0; k < RW * RH; k++) {
  light[k * 3] = clamp(Math.round(255 * litB[k]), 0, 255);
  light[k * 3 + 1] = light[k * 3 + 2] = clamp(Math.round(255 * skyB[k]), 0, 255);
}
const webp = await sharp(light, { raw: { width: RW, height: RH, channels: 3 } })
  .webp({ quality: 66, effort: 6 })
  .toBuffer();
await writeFile(new URL(`${HILL}-light.webp`, OUT), webp);

// ---------- terrain: one triangle mesh, dense at the kerb, sparse at the horizon ----------
const pts = [],
  ptKey = new Set();
const add = (x, z, y) => {
  const k = `${Math.round(x * 5)},${Math.round(z * 5)}`;
  if (ptKey.has(k)) return;
  ptKey.add(k);
  pts.push([x, y ?? ground(x, z), z]);
};
for (let i = 0; i < N; i += inCrooked(i * STEP) ? 2 : 4) {
  const s = i * STEP;
  if (onBridge(s)) continue;
  const e = inCrooked(s) ? half[i] + 0.35 : half[i] + WALK;
  for (const d of [-e, e]) {
    const [x, z] = at(i, d),
      n = nearest(x, z, 20);
    if (n.dist > half[n.i] + 0.2) add(x, z, py[i]);
  }
}
const grid = (x0, z0, x1, z1, g, ok) => {
  for (let x = x0; x <= x1 + 1e-6; x += g)
    for (let z = z0; z <= z1 + 1e-6; z += g) {
      const jx = x + (rnd() - 0.5) * g * 0.35,
        jz = z + (rnd() - 0.5) * g * 0.35;
      if (ok(jx, jz)) add(jx, jz);
    }
};
const rd = (x, z) => {
  const n = nearest(x, z, 72);
  return n && onBridge(n.i * STEP)
    ? { d: n.dist, e: 99 }
    : n
      ? { d: n.dist, e: n.dist - half[n.i] - (inCrooked(n.i * STEP) ? 0.35 : WALK) }
      : { d: 99, e: 99 };
};
grid(R.x0, R.z0, R.x1, R.z1, 2, (x, z) => {
  const r = rd(x, z);
  return r.e > 0.9 && r.d < 15 && CFG.fine(x);
});
grid(R.x0, R.z0, R.x1, R.z1, 5, (x, z) => {
  const r = rd(x, z);
  return r.e > 2 && r.d < 40 && (r.d >= 15 || !CFG.fine(x));
});
grid(R.x0 + 5, R.z0 + 5, R.x1 - 5, R.z1 - 5, 10, (x, z) => rd(x, z).d >= 40);
for (let x = R.x0; x <= R.x1; x += 10) {
  add(x, R.z0);
  add(x, R.z1);
}
for (let z = R.z0; z <= R.z1; z += 10) {
  add(R.x0, z);
  add(R.x1, z);
}
const W = CFG.W,
  MID = CFG.mid;
const outside = (x, z) => x < R.x0 - 5 || x > R.x1 + 5 || z < R.z0 - 5 || z > R.z1 + 5;
grid(MID.x0, MID.z0, MID.x1, MID.z1, 28, outside);
grid(W.x0, W.z0, W.x1, W.z1, 100, (x, z) => x < MID.x0 - 15 || x > MID.x1 + 15 || z < MID.z0 - 15 || z > MID.z1 + 15);
const tri = new Delaunator(Float64Array.from(pts.flatMap((p) => [p[0], p[2]]))).triangles;
const chunkOf = new Map();
const CH = 75;
let dropped = 0;
for (let t = 0; t < tri.length; t += 3) {
  const [a, b, c] = [tri[t], tri[t + 1], tri[t + 2]],
    x = (pts[a][0] + pts[b][0] + pts[c][0]) / 3,
    z = (pts[a][2] + pts[b][2] + pts[c][2]) / 3;
  const n = nearest(x, z, 20);
  if (n && n.dist < half[n.i] - 0.1 && n.i > 2 && n.i < N - 3 && !onBridge(n.i * STEP)) {
    dropped++;
    continue;
  }
  const y = Math.max(pts[a][1], pts[b][1], pts[c][1]);
  if (outside(x, z) && y < 0.6) continue; // open water
  const key = outside(x, z) ? `f${Math.floor(x / 600)},${Math.floor(z / 600)}` : `n${Math.floor((x - R.x0) / CH)}`;
  (chunkOf.get(key) ?? chunkOf.set(key, []).get(key)).push(a, b, c);
}
console.log('terrain', pts.length, 'verts', tri.length / 3, 'tris, chunks', chunkOf.size, 'under road', dropped);

// ---------- across the water, from the coarse DEM ----------
const bayV = [],
  bayI = [];
{
  const { g, x0, x1, z0, z1 } = CFG.bay,
    nx = Math.floor((x1 - x0) / g),
    nz = Math.floor((z1 - z0) / g),
    id = new Map();
  const vy = (i, j) => {
    const x = x0 + i * g,
      z = z0 + j * g;
    return bayDem.inside(x, z, 60) ? bayDem.sample(x, z) : 0;
  };
  const v = (i, j) => {
    const k = j * 1000 + i;
    if (!id.has(k)) {
      id.set(k, bayV.length / 3);
      bayV.push(x0 + i * g, vy(i, j), z0 + j * g);
    }
    return id.get(k);
  };
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = x0 + i * g,
        z = z0 + j * g;
      if (CFG.bay.skip(x, z)) continue;
      if (Math.max(vy(i, j), vy(i + 1, j), vy(i, j + 1), vy(i + 1, j + 1)) < 2) continue;
      const a = v(i, j),
        b = v(i + 1, j),
        c = v(i, j + 1),
        d = v(i + 1, j + 1);
      bayI.push(a, c, b, b, c, d);
    }
}
console.log('bay', bayV.length / 3, 'verts');

// ---------- streets + greens to paint on the ground, cable car tracks ----------
const WIDTH = {
  motorway: 16,
  motorway_link: 6.5,
  trunk: 17,
  primary: 15,
  secondary: 15,
  tertiary: 12,
  residential: 10.5,
  unclassified: 9,
  service: 4.5,
  living_street: 7,
  steps: 2.4,
};
const roads = [],
  greens = [],
  tram = [];
for (const e of streetsRaw.elements) {
  if (!e.geometry) continue;
  const g = geom(e);
  if (!g.some(([x, z]) => x > CFG.roads.x0 && x < CFG.roads.x1 && z > CFG.roads.z0 && z < CFG.roads.z1)) continue;
  if (e.tags.highway) {
    if (e.tags.bridge && /20th/.test(e.tags.name ?? '')) continue;
    roads.push({ w: num(e.tags.width) ?? WIDTH[e.tags.highway], steps: e.tags.highway === 'steps', p: g });
  } else if (e.tags.leisure) greens.push(g);
  else if (e.tags.railway === 'tram' && CFG.trams.includes(e.id)) tram.push(g);
}
const tramOut = tram.map((g) =>
  resample(
    g.filter((p) => p[1] > -330 && p[1] < 240),
    4,
  ).map(([x, z]) => [x, ground(x, z), z]),
);

// ---------- pack ----------
const secs = {},
  bufs = [];
let off = 0;
const put = (name, arr) => {
  const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength),
    pad = (4 - (off % 4)) % 4;
  if (pad) {
    bufs.push(Buffer.alloc(pad));
    off += pad;
  }
  secs[name] = [arr.constructor.name, off, arr.length];
  bufs.push(b);
  off += b.length;
};
const f32 = (a) => Float32Array.from(a),
  i16 = (a, k) => Int16Array.from(a, (v) => clamp(Math.round(v * k), -32767, 32767));
put('path', f32(path.flatMap((_, i) => [px[i], py[i], pz[i], half[i]])));
put(
  'ter_xz',
  i16(
    pts.flatMap((p) => [p[0], p[2]]),
    12,
  ),
);
put(
  'ter_y',
  i16(
    pts.map((p) => p[1]),
    100,
  ),
);
const chunks = [];
{
  const all = [];
  for (const [key, idx] of [...chunkOf].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    chunks.push([key, all.length, idx.length]);
    for (const i of idx) all.push(i);
  }
  put('ter_i', pts.length < 65536 ? Uint16Array.from(all) : Uint32Array.from(all));
}
put('bay_v', i16(bayV, CFG.bay.k));
put('bay_i', Uint16Array.from(bayI));
near.sort((a, b) => a.c[0] - b.c[0]);
{
  const head = [],
    poly = [],
    wall = [];
  for (const b of near) {
    head.push(b.p.length, Math.round(b.y0 * 100), Math.round(b.top * 100), Math.round(b.dm * 100));
    b.p.forEach((q, i) => {
      const r = b.p[(i + 1) % b.p.length],
        mx = (q[0] + r[0]) / 2,
        mz = (q[1] + r[1]) / 2,
        L = Math.hypot(r[0] - q[0], r[1] - q[1]),
        nx = (r[1] - q[1]) / L,
        nz = -(r[0] - q[0]) / L;
      poly.push(q[0], q[1]);
      const gx = mx + nx * 0.9,
        gz = mz + nz * 0.9,
        gy = ground(gx, gz);
      const n = nearest(gx, gz, 30),
        facing = n && ((px[n.i] - mx) * nx + (pz[n.i] - mz) * nz) / Math.hypot(px[n.i] - mx, pz[n.i] - mz);
      const front = n && facing > 0.75 && n.dist < 17 && L > 4.2 && !inBuilding(gx + nx, gz + nz) ? 1 : 0;
      wall.push(
        Math.round(255 * sunLit(gx, gy + 1.5, gz)),
        Math.round(255 * sunLit(gx, b.top - 1, gz)),
        front,
        clamp(Math.round((gy - b.y0) * 10), 0, 255),
      );
    });
  }
  put('bld_head', Int16Array.from(head));
  put('bld_xz', i16(poly, CFG.bldK ?? 50));
  put('bld_wall', Uint8Array.from(wall));
}
put(
  'far',
  Int16Array.from(
    far.flatMap((b) => [b.x * 10, b.z * 10, b.w * 10, b.d * 10, b.a * 5000, b.y0 * 50, b.top * 50].map(Math.round)),
  ),
);
const sky2 = [];
for (const e of skylineRaw.elements) {
  const p = geom(e);
  p.pop();
  if (p.length < 3 || /transamerica pyramid|salesforce tower/i.test(e.tags.name ?? '')) continue;
  const o = obb(p);
  sky2.push(o.x, o.z, o.w, o.d, o.a * 500, num(e.tags.height));
}
put('skyline', Int16Array.from(sky2.map(Math.round)));
put(
  'trees',
  i16(
    trees.flatMap((t) => t),
    20,
  ),
);
put('flowers', i16(flowers.flat(), 100));
put('lamps', f32(lamps.flat()));
put('cars', f32(cars.flat()));
{
  const h = [],
    p = [];
  for (const r of roads) {
    h.push(Math.round(r.w * 10), r.steps ? 1 : 0, r.p.length);
    for (const q of r.p) p.push(...q);
  }
  put('road_h', Int16Array.from(h));
  put('road_p', i16(p, 10));
}
{
  const h = [],
    p = [];
  for (const r of greens) {
    h.push(r.length);
    for (const q of r) p.push(...q);
  }
  put('green_h', Int16Array.from(h));
  put('green_p', i16(p, 10));
}
put('tram_h', Int16Array.from(tramOut.map((t) => t.length)));
put('tram_p', f32(tramOut.flat(2)));
const extra = {
  id: HILL,
  bayK: CFG.bay.k,
  bldK: CFG.bldK,
  tilt: (pz.at(-1) - pz[0]) / (px.at(-1) - px[0]),
  bridge,
  hall,
};
const meta = {
  ...extra,
  step: STEP,
  s: S,
  crooked: [crookedStart, crookedEnd],
  walk: WALK,
  sun,
  region: [R.x0, R.z0, R.x1, R.z1],
  chunks,
  secs,
};
let head = Buffer.from(JSON.stringify(meta));
head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 32)]);
const len = Buffer.alloc(4);
len.writeUInt32LE(head.length);
const bin = Buffer.concat([len, head, ...bufs]);
await writeFile(new URL(`${HILL}.bin`, OUT), bin);
console.log(
  'trees',
  trees.length,
  'flowers',
  flowers.length,
  'cars',
  cars.length,
  'lamps',
  lamps.length,
  'roads',
  roads.length,
  'skyline',
  sky2.length / 6,
);
console.log(
  `${HILL}.bin`,
  (bin.length / 1024).toFixed(0) + ' KB,',
  (brotliCompressSync(bin).length / 1024).toFixed(0) + ' KB brotli; lightmap',
  (webp.length / 1024).toFixed(0) + ' KB',
);
for (const [k, [, , n]] of Object.entries(secs)) if (!Number.isFinite(n)) throw new Error(k);
// road grade report
for (let s = 20; s < N * STEP - 10; s += 40) {
  const i = s / STEP;
  process.stdout.write(`${s}m:${py[i].toFixed(0)}(${((100 * (py[i + 10] - py[i - 10])) / 10).toFixed(0)}%) `);
}
console.log();
