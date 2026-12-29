// Turns the raw CC0 scans in data/art into what the game ships: public/art/*.webp plus sky lighting in public/art/light.json.
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import sharp from 'sharp';
import { SUN_AZ, SUN_EL } from './geo.mjs';
const A = new URL('../data/art/', import.meta.url).pathname.replaceAll('%20', ' '),
  OUT = new URL('../public/art/', import.meta.url).pathname.replaceAll('%20', ' ');
await mkdir(OUT, { recursive: true });
let seed = 77;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  N = 1024;
const rgb = async (f, s = N) =>
  await sharp(A + f)
    .resize(s, s)
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer();
const save = async (buf, w, h, ch, name, q) => {
  for (const [dir, k, qq] of [
    ['hi', 1, q],
    ['lo', 2, q - 6],
  ]) {
    await mkdir(OUT + dir, { recursive: true });
    await sharp(buf, { raw: { width: w, height: h, channels: ch } })
      .resize(w / k, h / k)
      .webp({ quality: qq, effort: 6, smartSubsample: true })
      .toFile(`${OUT}${dir}/${name}.webp`);
  }
};

// ---------- tiling surfaces: colour, and (normal x, normal y, roughness) ----------
// `neutral` surfaces are painted in the game, so their own colour is flattened to a light grey with the scan's wear kept.
const LAYERS = [
  ['plaster', 'painted_plaster_wall', { neutral: 0.55, bump: 0.8 }],
  ['siding', 'weathered_plank_siding', { neutral: 0.32, bump: 1 }],
  ['brick', 'red_brick_floor', { gain: 1.02, warm: 1.02 }],
  ['concrete', 'asphalt_04', { gain: 1.0 }],
  ['asphalt', 'asphalt_02', { gain: 0.8 }],
  ['walk', 'asphalt_04', { gain: 1.16, score: 4 }],
  ['grass', 'leafy_grass', { gain: 0.9, green: 1.08 }],
  ['bark', 'bark_platanus', { gain: 1.15 }],
  ['smooth', 'concrete_floor_worn_001', { neutral: 0.5, bump: 0.5 }],
  ['denim', 'denim_fabric', { gain: 0.8 }],
  ['jersey', 'cotton_jersey', { neutral: 0.6, bump: 1 }],
];
const only = process.argv.slice(2),
  want = (n) => !only.length || only.includes(n);
for (const [name, src, o] of LAYERS) {
  if (!want(name)) continue;
  const c = await rgb(`${src}/Diffuse.jpg`),
    n = await rgb(`${src}/nor_gl.jpg`),
    r = await rgb(`${src}/arm.jpg`),
    px = N * N,
    mean = [0, 0, 0];
  for (let i = 0; i < px * 3; i++) mean[i % 3] += c[i] / px;
  const ml = (mean[0] + mean[1] + mean[2]) / 3;
  const C = Buffer.alloc(px * 3),
    M = Buffer.alloc(px * 3),
    sc = o.score ? N / o.score : 0;
  for (let i = 0; i < px; i++) {
    const x = i % N,
      y = (i / N) | 0,
      ao = r[i * 3] / 255,
      k = i * 3;
    let nx = n[k],
      ny = n[k + 1],
      ro = r[k + 1],
      cut = 1;
    if (sc) {
      const ex = Math.min(x % sc, sc - (x % sc)),
        ey = Math.min(y % sc, sc - (y % sc)),
        e = Math.min(ex, ey);
      if (e < 7) {
        cut = 0.5 + 0.5 * (e / 7);
        if (ex < 7) nx = clamp(nx + (x % sc < sc / 2 ? -46 : 46), 0, 255);
        if (ey < 7) ny = clamp(ny + (y % sc < sc / 2 ? 46 : -46), 0, 255);
      }
      const sq = Math.floor(x / sc) * 7 + Math.floor(y / sc) * 13;
      cut *= 0.94 + ((sq * 37) % 11) / 90;
    }
    for (let q = 0; q < 3; q++) {
      let v = c[k + q];
      if (o.neutral) {
        const l = (c[k] + c[k + 1] + c[k + 2]) / 3;
        v = 214 + (l - ml) * o.neutral * 1.7;
      } else {
        if (o.flat) v = mean[q] + (v - mean[q]) * o.flat;
        v *= (o.gain ?? 1) * (q === 0 ? (o.warm ?? 1) : q === 1 ? (o.green ?? 1) : 1);
      }
      C[k + q] = clamp(v * cut * (0.55 + 0.45 * ao), 0, 255);
    }
    const b = o.bump ?? 1;
    M[k] = clamp(128 + (nx - 128) * b, 0, 255);
    M[k + 1] = clamp(128 + (ny - 128) * b, 0, 255);
    M[k + 2] = ro;
  }
  const q = ['brick', 'concrete', 'walk', 'siding', 'plaster', 'asphalt'].includes(name) ? 82 : 70;
  await save(C, N, N, 3, name, q);
  await save(M, N, N, 3, `${name}-n`, q + 4);
}

// ---------- foliage: leaves cut out of the scans and arranged into sprays ----------
if (want('leaves')) {
  async function sprites(diff, alpha, min = 900) {
    const S = 1024,
      d = await rgb(diff, S),
      a = await sharp(A + alpha)
        .resize(S, S)
        .greyscale()
        .raw()
        .toBuffer(),
      lab = new Int32Array(S * S),
      out = [];
    for (let i = 0, id = 1; i < S * S; i++) {
      if (a[i] < 128 || lab[i]) continue;
      const st = [i];
      lab[i] = id;
      let n = 0,
        x0 = S,
        x1 = 0,
        y0 = S,
        y1 = 0;
      while (st.length) {
        const p = st.pop(),
          x = p % S,
          y = (p / S) | 0;
        n++;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
        for (const [u, v] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const X = x + u,
            Y = y + v;
          if (X < 0 || Y < 0 || X >= S || Y >= S) continue;
          const k = Y * S + X;
          if (a[k] >= 128 && !lab[k]) {
            lab[k] = id;
            st.push(k);
          }
        }
      }
      if (n >= min) {
        const w = x1 - x0 + 1,
          h = y1 - y0 + 1,
          px = new Uint8Array(w * h * 4);
        let r = 0,
          g = 0,
          b = 0;
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const k = (y + y0) * S + x + x0,
              q = (y * w + x) * 4;
            if (lab[k] === id) {
              px[q] = d[k * 3];
              px[q + 1] = d[k * 3 + 1];
              px[q + 2] = d[k * 3 + 2];
              px[q + 3] = 255;
              r += d[k * 3];
              g += d[k * 3 + 1];
              b += d[k * 3 + 2];
            }
          }
        out.push({ w, h, px, n, x0, y0, c: [r / n, g / n, b / n], fill: n / (w * h) });
      }
      id++;
    }
    return out;
  }
  const S = 512,
    atlas = Buffer.alloc(S * 4 * S * 2 * 3),
    cover = Buffer.alloc(S * 4 * S * 2);
  /** Draw a sprite centred at (x, y) with its long side `len`, turned by `a`; shade and tint it. */
  function stamp(cell, s, x, y, len, a, shade = 1, tint = [1, 1, 1], pivot = 0.5, squash = 1) {
    const cx = (cell % 4) * S,
      cy = Math.floor(cell / 4) * S,
      k = len / Math.max(s.w, s.h),
      ca = Math.cos(a),
      sa = Math.sin(a),
      R = Math.ceil(len),
      up = s.h >= s.w;
    for (let j = Math.max(2, Math.floor(y - R)); j < Math.min(S - 2, y + R); j++)
      for (let i = Math.max(2, Math.floor(x - R)); i < Math.min(S - 2, x + R); i++) {
        const dx = (i - x) / k,
          dy = (j - y) / k;
        let u = dx * ca + dy * sa,
          v = -dx * sa + dy * ca;
        if (up) u /= squash;
        else v /= squash;
        const px = Math.round(u + s.w * (up ? 0.5 : pivot)),
          py = Math.round(v + s.h * (up ? pivot : 0.5));
        if (px < 0 || py < 0 || px >= s.w || py >= s.h) continue;
        const q = (py * s.w + px) * 4;
        if (!s.px[q + 3]) continue;
        const o = (cy + j) * S * 4 + cx + i;
        for (let c = 0; c < 3; c++) atlas[o * 3 + c] = clamp(s.px[q + c] * shade * tint[c], 0, 255);
        cover[o] = 255;
      }
  }
  const broad = (await sprites('island_tree_01/diff.jpg', 'island_tree_01/alpha.png', 4000)).filter((s) => s.h > s.w),
    glossy = (await sprites('searsia_lucida/diffuse.jpg', 'searsia_lucida/alpha.png', 3000)).filter(
      (s) => s.fill > 0.35 && s.w < 220 && s.h < 220,
    ),
    fern = await sprites('jacaranda_tree/diff.jpg', 'jacaranda_tree/alpha.png', 9000),
    peri = await sprites('periwinkle_plant/textures/periwinkle_plant_diff_1k.jpg', 'periwinkle_plant/alpha.png', 1500);
  const bloom = peri
      .filter((s) => s.c[0] > s.c[1] * 1.35 && s.c[2] > s.c[1] * 1.1 && s.fill > 0.4)
      .sort((a, b) => b.n - a.n)[0],
    vine = peri.filter((s) => s.c[1] > s.c[0] * 1.08 && s.fill > 0.3 && s.n < 60000);
  console.log('leaves', broad.length, glossy.length, fern.length, vine.length, 'bloom', !!bloom);
  {
    const g = { ...bloom, px: Uint8Array.from(bloom.px) };
    for (let i = 0; i < g.px.length; i += 4) {
      const l = g.px[i] * 0.55 + g.px[i + 1] * 0.45,
        v = clamp(120 + (l - 120) * 1.35 + 40, 0, 255);
      g.px[i] = g.px[i + 1] = g.px[i + 2] = v;
    }
    bloom.grey = g;
  }
  const pick = (l) => l[Math.floor(rnd() * l.length)];
  // A spray: twigs fan out from the middle, leaves alternate along them, back rows darker.
  function spray(
    cell,
    set,
    {
      twigs,
      per,
      len,
      reach,
      spread = Math.PI * 2,
      base = [S / 2, S / 2],
      dir = 0,
      tint = [1, 1, 1],
      squash = 0.8,
      dark = 0.5,
    },
  ) {
    const all = [];
    for (let t = 0; t < twigs; t++) {
      let a = dir + (t / twigs - 0.5) * spread + (rnd() - 0.5) * 0.5,
        x = base[0],
        y = base[1];
      const R = reach * (0.55 + 0.45 * rnd()),
        z = rnd();
      for (let i = 0; i < per; i++) {
        a += (rnd() - 0.5) * 0.35;
        x += (Math.cos(a) * R) / per;
        y += (Math.sin(a) * R) / per;
        const e = Math.hypot(x - S / 2, y - S / 2) / (S / 2);
        if (e > 0.93) break;
        const side = i % 2 ? 1 : -1;
        all.push({
          x,
          y,
          a: a + side * (0.5 + rnd() * 0.7),
          l: len * (0.7 + rnd() * 0.5) * (1 - (0.25 * i) / per),
          z: z * 0.6 + (0.4 * i) / per,
        });
      }
    }
    all
      .sort((p, q) => p.z - q.z)
      .forEach((p) => {
        const k = dark + (1.12 - dark) * p.z + (rnd() - 0.5) * 0.1,
          w = rnd() * 0.14;
        const s = pick(set);
        stamp(
          cell,
          s,
          p.x,
          p.y,
          p.l,
          p.a + (s.h >= s.w ? Math.PI / 2 : 0),
          k,
          [tint[0] * (1 + w), tint[1], tint[2] * (1 - w)],
          0.5,
          squash,
        );
      });
  }
  const GREEN = [0.8, 1.02, 0.72];
  spray(0, broad, { twigs: 30, per: 10, len: 88, reach: 268, tint: GREEN });
  spray(1, broad, { twigs: 26, per: 12, len: 72, reach: 275, tint: [0.9, 1.08, 0.7] });
  spray(2, glossy, { twigs: 52, per: 12, len: 50, reach: 285, tint: [0.72, 0.92, 0.62], dark: 0.42 });
  spray(4, vine, { twigs: 17, per: 8, len: 84, reach: 260, tint: [0.82, 1.0, 0.78], squash: 0.95 });
  {
    const f = bloom.grey,
      n = 150;
    for (let i = 0; i < n; i++) {
      const q = Math.sqrt(1 - i / n) * 0.93,
        a = i * 2.39996,
        r = q * (S / 2 - 34),
        h = Math.sqrt(1 - q * q);
      stamp(
        3,
        f,
        S / 2 + Math.cos(a) * r,
        S / 2 + Math.sin(a) * r,
        62 + 14 * h,
        rnd() * 6.3,
        0.62 + 0.42 * h + (rnd() - 0.5) * 0.12,
      );
    }
  }
  for (let i = 0; i < 230; i++) {
    const x = S / 2 + (rnd() - 0.5) * 400,
      h = 200 + rnd() * 270,
      b = (rnd() - 0.5) * 1.1,
      k = 0.55 + rnd() * 0.55;
    for (let t = 0; t < 1; t += 0.004) {
      const X = x + b * t * t * h * 0.6,
        Y = S - 4 - t * h,
        w = 4.2 * (1 - t) + 0.8;
      for (let u = -w; u <= w; u++) {
        const p = Math.round(X + u);
        if (p < 2 || p > S - 3 || Y < 2) continue;
        const o = (S + Math.round(Y)) * S * 4 + S + p;
        const g = k * (0.55 + 0.55 * t);
        atlas[o * 3] = clamp(118 * g, 0, 255);
        atlas[o * 3 + 1] = clamp(142 * g, 0, 255);
        atlas[o * 3 + 2] = clamp(62 * g, 0, 255);
        cover[o] = 255;
      }
    }
  }
  {
    for (let i = 0; i < 26; i++) {
      const a = i * 2.4 + rnd(),
        r = 60 + rnd() * 120;
      stamp(
        6,
        pick(fern),
        S / 2 + Math.cos(a) * r,
        S / 2 + Math.sin(a) * r,
        235,
        a,
        0.55 + (0.5 * i) / 26,
        [0.8, 1, 0.7],
      );
    }
  }
  spray(7, [...vine, ...glossy], { twigs: 40, per: 10, len: 62, reach: 300, tint: [0.75, 0.95, 0.66], dark: 0.45 });
  // Fill colour behind the cut-outs so mipmaps do not pull in black edges.
  for (let c = 0; c < 8; c++) {
    const cx = (c % 4) * S,
      cy = Math.floor(c / 4) * S,
      m = [0, 0, 0];
    let n = 0;
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const o = (cy + y) * S * 4 + cx + x;
        if (cover[o]) {
          n++;
          for (let k = 0; k < 3; k++) m[k] += atlas[o * 3 + k];
        }
      }
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const o = (cy + y) * S * 4 + cx + x;
        if (!cover[o]) for (let k = 0; k < 3; k++) atlas[o * 3 + k] = m[k] / n;
      }
    console.log('cell', c, 'coverage', (n / S / S).toFixed(2));
  }
  await save(atlas, S * 4, S * 2, 3, 'leaves', 72);
  for (const [d, k] of [
    ['hi', 1],
    ['lo', 2],
  ])
    await sharp(cover, { raw: { width: S * 4, height: S * 2, channels: 1 } })
      .resize((S * 4) / k, (S * 2) / k)
      .webp({ quality: 50, effort: 6 })
      .toFile(`${OUT}${d}/leaves-a.webp`);
}

// ---------- sky ----------
// The picture comes from tools/bake-sky.mjs in linear light. Two sizes: a small one for the first frame, a sharp one a moment later.
const skyRaw = await readFile(A + 'sky/dawn.f32'),
  out = new Float32Array(skyRaw.buffer.slice(skyRaw.byteOffset, skyRaw.byteOffset + skyRaw.length)),
  W = Math.round(Math.sqrt((out.length / 3) * 4)),
  HH = W / 4,
  H = HH * 2,
  SKY = 1.0;
for (let i = 0; i < out.length; i++) out[i] = Math.min(12, out[i] * SKY);
{
  const enc = Buffer.alloc(W * HH * 3);
  let s7 = 5;
  for (let i = 0; i < enc.length; i++) {
    s7 = (s7 * 16807) % 2147483647;
    enc[i] = clamp(Math.floor(255 * Math.pow(out[i] / (1 + out[i]), 1 / 2.2) + s7 / 2147483647), 0, 255);
  }
  for (const [dir, w, q] of [
    ['lo', 1024, 80],
    ['hi', W, 84],
  ]) {
    await mkdir(OUT + dir, { recursive: true });
    await sharp(enc, { raw: { width: W, height: HH, channels: 3 } })
      .resize(w, w / 4, { kernel: 'cubic' })
      .webp({ quality: q, effort: 6, smartSubsample: true })
      .toFile(`${OUT}${dir}/sky.webp`);
  }
}
// Ambient light as 9 spherical-harmonic colours: the sky above, sunlit city bounce below.
const Y = (x, y, z) => [
    0.282095,
    0.488603 * y,
    0.488603 * z,
    0.488603 * x,
    1.092548 * x * y,
    1.092548 * y * z,
    0.315392 * (3 * z * z - 1),
    1.092548 * x * z,
    0.546274 * (x * x - y * y),
  ],
  sh = Array.from({ length: 9 }, () => [0, 0, 0]),
  skyE = [0, 0, 0];
for (let y = 0; y < HH; y += 4)
  for (let x = 0; x < W; x += 4) {
    const el = (0.5 - (y + 2) / H) * Math.PI,
      az = ((x + 2) / W) * 2 * Math.PI,
      d = [Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)],
      dw = 16 * (Math.PI / H) * ((2 * Math.PI) / W) * Math.cos(el),
      b = Y(...d);
    for (let c = 0; c < 3; c++) {
      const L = Math.min(4, out[(y * W + x) * 3 + c]);
      skyE[c] += L * d[1] * dw;
      b.forEach((v, i) => {
        sh[i][c] += v * L * dw;
      });
    }
  }
const sun = [6.0, 4.05, 2.15]; // golden: what is left of sunlight 11 degrees up after a long path through the air
const alb = [0.3, 0.27, 0.23],
  bounce = [0, 1, 2].map((c) => (alb[c] * (skyE[c] * 0.6 + sun[c] * Math.PI * Math.sin(SUN_EL) * 0.33)) / Math.PI);
for (let y = 0; y < 64; y++)
  for (let x = 0; x < 128; x++) {
    const el = ((-(y + 0.5) / 64) * Math.PI) / 2,
      az = ((x + 0.5) / 64) * Math.PI,
      dw = (Math.PI / 128) * (Math.PI / 64) * Math.cos(el),
      b = Y(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    b.forEach((v, i) => {
      for (let c = 0; c < 3; c++) sh[i][c] += v * bounce[c] * dw;
    });
  }
const B = [Math.PI, 2.094395, 2.094395, 2.094395, 0.785398, 0.785398, 0.785398, 0.785398, 0.785398].map(
    (v) => v / Math.PI,
  ),
  K = [0.282095, 0.488603, 0.488603, 0.488603, 1.092548, 1.092548, 0.315392, 1.092548, 0.546274];
// How much each mip level's alpha must be raised so distant leaves keep their cover (used by src/world/art.ts).
const gains = async (dir) => {
  const { data, info } = await sharp(`${OUT}${dir}/leaves-a.webp`)
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let w = info.width,
    h = info.height,
    p = Float32Array.from({ length: w * h }, (_, i) => data[i * info.channels]);
  const cover = (d, k) => {
      let n = 0;
      for (const v of d) if (v * k > 107) n++;
      return n / d.length;
    },
    want = cover(p, 1),
    out = [];
  while (w > 1 || h > 1) {
    const nw = Math.max(1, w >> 1),
      nh = Math.max(1, h >> 1),
      q = new Float32Array(nw * nh),
      sx = w > 1 ? 1 : 0,
      sy = h > 1 ? 1 : 0;
    for (let y = 0; y < nh; y++)
      for (let x = 0; x < nw; x++) {
        const o = (y << sy) * w + (x << sx);
        q[y * nw + x] = (p[o] + p[o + sx] + p[o + w * sy] + p[o + w * sy + sx]) / 4;
      }
    let g = 1;
    if (nw >= 8) {
      let lo = 0.5,
        hi = 4;
      for (let i = 0; i < 9; i++) {
        g = (lo + hi) / 2;
        if (cover(q, g) < want) lo = g;
        else hi = g;
      }
    }
    out.push(+g.toFixed(3));
    p = q;
    w = nw;
    h = nh;
  }
  return out;
};
await writeFile(
  OUT + 'light.json',
  JSON.stringify({
    sun,
    sh: sh.map((v, i) => v.map((q) => +(q * B[i] * K[i]).toFixed(4))),
    layers: LAYERS.map((l) => l[0]),
    leafLo: await gains('lo'),
    leafHi: await gains('hi'),
  }),
);
console.log(
  'sky',
  skyE.map((v) => v.toFixed(2)),
  'bounce',
  bounce.map((v) => v.toFixed(2)),
);
const { readdir } = await import('node:fs/promises');
for (const d of ['', 'lo/', 'hi/']) {
  let t = 0;
  const l = [];
  for (const f of await readdir(OUT + d)) {
    const s = await stat(OUT + d + f);
    if (s.isFile()) {
      t += s.size;
      l.push(`${f} ${(s.size / 1024) | 0}`);
    }
  }
  console.log(d || 'root', (t / 1024) | 0, 'KB:', l.join(', '));
}
