// Cars: smooth lofted bodies with real curvature, so paint and glass pick up the sky and the street.

import { L, Mesher, rgb } from './geo.ts';

type V3 = readonly [number, number, number];
type Surf = { c: string; r: number; m?: number; t?: number };
const lerpT = (k: [number, number][], z: number) => {
  for (let i = 1; i < k.length; i++)
    if (z <= k[i][0]) {
      const t = (z - k[i - 1][0]) / (k[i][0] - k[i - 1][0]),
        s = t * t * (3 - 2 * t);
      return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * (0.5 * t + 0.5 * s);
    }
  return k.at(-1)![1];
};
/** Skin a row of cross-sections with shared smooth normals; the material is chosen cell by cell. */
export function loft(m: Mesher, rows: V3[][], pick: (i: number, j: number) => Surf | null, ao: (p: V3) => number) {
  const R = rows.length,
    N = rows[0].length,
    nor: V3[][] = rows.map((row, i) =>
      row.map((_, j) => {
        const a = rows[Math.min(R - 1, i + 1)][j],
          b = rows[Math.max(0, i - 1)][j],
          c = row[Math.min(N - 1, j + 1)],
          d = row[Math.max(0, j - 1)],
          ux = a[0] - b[0],
          uy = a[1] - b[1],
          uz = a[2] - b[2],
          vx = c[0] - d[0],
          vy = c[1] - d[1],
          vz = c[2] - d[2],
          x = vy * uz - vz * uy,
          y = vz * ux - vx * uz,
          z = vx * uy - vy * ux,
          l = Math.hypot(x, y, z) || 1;
        return [x / l, y / l, z / l];
      }),
    );
  for (let i = 0; i < R - 1; i++)
    for (let j = 0; j < N - 1; j++) {
      const s = pick(i, j);
      if (!s) continue;
      m.use(L.NONE, s.r, s.m ?? 0);
      m.tintNow = s.t ?? 0;
      const k = rgb(s.c),
        q = [
          [i, j],
          [i, j + 1],
          [i + 1, j + 1],
          [i + 1, j],
        ].map(([a, b]) => m.v(rows[a][b], nor[a][b], k, 0, 0, 1, ao(rows[a][b])));
      m.idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
}
const PAINT: Surf = { c: '#ffffff', r: 0.16, t: 1 },
  GLASS: Surf = { c: '#0b0f12', r: 0.05 },
  CHROME: Surf = { c: '#c9ccce', r: 0.22, m: 1 };
/** Front is -z. 0 or false: a saloon. 1 or true: a small SUV. 2: a hatchback. `lamps`: nothing but the glass of its lamps. */
export function carGeometry(kind: boolean | number, lite = false, lamps = false) {
  const tall = kind === true || kind === 1,
    hatch = kind === 2;
  const seg = lite ? 8 : 20,
    rows0 = lite ? 9 : 34,
    cabN = lite ? 9 : 26,
    archN = lite ? 4 : 10;
  const m = new Mesher(),
    LZ = 2.2,
    top = tall ? 1.66 : hatch ? 1.5 : 1.43,
    belt = tall ? 1.04 : hatch ? 0.97 : 0.93,
    hood: [number, number][] = hatch
      ? [
          [-2.2, 0.64],
          [-2.05, 0.8],
          [-1.15, 0.94],
          [-0.85, belt],
          [1.85, belt + 0.04],
          [2.08, 0.94],
          [2.2, 0.78],
        ]
      : tall
        ? [
            [-2.2, 0.72],
            [-2.05, 0.92],
            [-1.1, 1.05],
            [-0.8, belt + 0.02],
            [1.9, belt + 0.02],
            [2.1, 0.98],
            [2.2, 0.8],
          ]
        : [
            [-2.2, 0.62],
            [-2.05, 0.76],
            [-1.0, 0.91],
            [-0.7, belt],
            [1.35, belt + 0.02],
            [2.02, 0.95],
            [2.2, 0.76],
          ],
    wide: [number, number][] = [
      [-2.2, 0.66],
      [-2.08, 0.79],
      [-1.7, 0.88],
      [-0.6, 0.905],
      [0.8, 0.905],
      [1.7, 0.88],
      [2.08, 0.8],
      [2.2, 0.68],
    ],
    sill: [number, number][] = [
      [-2.2, 0.36],
      [-2.0, 0.24],
      [2.0, 0.26],
      [2.2, 0.4],
    ];
  const zs: number[] = [];
  for (let i = 0; i <= rows0; i++) {
    const t = (i / rows0) * 2 - 1;
    zs.push(LZ * Math.sign(t) * (1 - Math.pow(1 - Math.abs(t), 1.25)));
  }
  const ao = (p: V3) => Math.min(1, 0.35 + p[1] * 0.75);
  const wheelZ = [-1.34, 1.36];
  for (const q of wheelZ) for (let i = 0; i <= archN; i++) zs.push(q + 0.396 * Math.sin((i / archN - 0.5) * Math.PI));
  for (const q of wheelZ) zs.push(q - 0.41, q + 0.41);
  zs.sort((a, b) => a - b);
  for (let i = zs.length - 1; i > 0; i--) if (zs[i] - zs[i - 1] < 0.004) zs.splice(i, 1);
  // Body ring runs from the right sill over the bonnet to the left sill.
  const ring = (z: number): V3[] => {
    let y0 = lerpT(sill, z);
    for (const q of wheelZ) {
      const d = Math.abs(z - q);
      if (d < 0.395) y0 = Math.max(y0, 0.33 + Math.sqrt(0.395 * 0.395 - d * d));
    }
    const w = lerpT(wide, z),
      h = lerpT(hood, z),
      H = h - y0,
      half: [number, number][] = [
        [0.9, 0],
        [0.965, 0.1],
        [0.99, 0.3],
        [1, 0.5],
        [0.985, 0.66],
        [0.99, 0.72],
        [0.955, 0.88],
        [0.9, 0.965],
        [0.8, 0.995],
        [0.4, 1.02],
      ];
    let fl = 0;
    for (const q of wheelZ) fl = Math.max(fl, 1 - Math.min(1, Math.abs(z - q) / 0.56));
    fl = 0.034 * Math.sqrt(fl);
    const wx = (a: number, b: number) =>
      w * a + fl * (1 - Math.min(1, Math.abs(b - 0.12) / 0.55)) + (b === 0.72 ? 0.012 : 0); // swollen arches and a shoulder line
    return [
      ...half.map(([a, b]) => [wx(a, b), y0 + H * b, z] as V3),
      [0, y0 + H * 1.03, z] as V3,
      ...half
        .slice()
        .reverse()
        .map(([a, b]) => [-wx(a, b), y0 + H * b, z] as V3),
    ];
  };
  const rows = zs.map(ring),
    N = rows[0].length;
  // Lamps are part of the skin itself, so they wrap round the corners the way moulded glass does. Black plastic runs along the sills.
  const HEAD: Surf = { c: '#6d757a', r: 0.07, m: 0.75 },
    TAIL: Surf = { c: '#6e0906', r: 0.07 },
    PLASTIC: Surf = { c: '#15171a', r: 0.6 },
    REVERSE: Surf = { c: '#b9b4ae', r: 0.1 },
    glass = (s: Surf) => (!lamps || s === HEAD || s === TAIL || s === REVERSE ? s : null);
  loft(
    m,
    rows,
    (i, j) => {
      const z = (zs[i] + zs[i + 1]) / 2,
        e = Math.min(j, N - 2 - j);
      if (e === 0) return glass(PLASTIC);
      if (z < -1.86 && e >= 5 && e <= 6) return HEAD;
      if (z > 1.9 && e >= 4 && e <= 6) return TAIL;
      return glass(PAINT);
    },
    ao,
  );
  // End caps: bumper, plate, lamps.
  for (const e of [0, zs.length - 1]) {
    const r = rows[e],
      z = zs[e],
      s = e ? 1 : -1,
      y0 = r[0][1],
      y1 = r[10][1],
      w = r[3][0];
    const cy = (y0 + y1) / 2,
      caps: V3[][] = [
        r,
        ...(
          [
            [0.99, 0.022],
            [0.955, 0.042],
            [0.86, 0.06],
            [0.62, 0.074],
            [0.3, 0.08],
            [0.001, 0.082],
          ] as const
        )
          .slice(lite ? 4 : 0)
          .map(([k, o]) => r.map((p): V3 => [p[0] * k, cy + (p[1] - cy) * k, z + s * o])),
      ],
      face = s > 0 ? caps : caps.slice().reverse();
    loft(
      m,
      face,
      (i, j) => {
        const q = s > 0 ? i : face.length - 2 - i,
          c = Math.min(j, N - 2 - j);
        if (c === 0) return glass(PLASTIC);
        if (q < (s > 0 ? 3 : 2)) {
          if (s < 0 && c >= 5 && c <= 6) return HEAD;
          if (s > 0 && c >= 4 && c <= 6) return c === 5 && q === 1 ? REVERSE : TAIL;
        }
        return glass(PAINT);
      },
      () => 0.8,
    );
    if (lamps) continue;
    m.tintNow = 0;
    m.aoNow = 0.8;
    const f = z + s * 0.072;
    m.use(L.NONE, 0.55);
    m.box(0, y0 + 0.07, z + s * 0.02, w * 1.62, 0.13, 0.13, '#141618', [1, 0.9]);
    m.use(L.NONE, 0.35);
    m.box(0, y0 + (s > 0 ? 0.4 : 0.2), f + s * 0.012, 0.32, 0.16, 0.014, '#e9e7df');
    m.use(L.NONE, 0.5);
    m.box(0, y0 + (s > 0 ? 0.4 : 0.2), f + s * 0.019, 0.24, 0.06, 0.004, '#26324f');
    if (s < 0) {
      m.use(L.NONE, 0.45);
      m.box(0, cy + 0.075, f - 0.004, 0.86, 0.15, 0.03, '#0a0b0c', [0.94, 1]);
      m.box(0, y0 + 0.13, f + 0.01, 1.05, 0.1, 0.03, '#0a0b0c');
      if (!lite) {
        m.use(L.NONE, 0.25, 0.9);
        for (const y of [0.03, 0.075, 0.12]) m.box(0, cy + y, f - 0.02, 0.82, 0.01, 0.012, '#8d9194');
        m.tube([0, cy + 0.075, f - 0.02], [0, cy + 0.075, f - 0.038], 0.045, 0.045, '#c6cacc', 16);
        m.use(L.NONE, 0.08, 0.2);
        for (const x of [-1, 1])
          m.tube([x * 0.62, y0 + 0.14, f + 0.03], [x * 0.62, y0 + 0.14, f - 0.004], 0.045, 0.05, '#cfd4d6', 12);
      }
    } else if (!lite) {
      m.use(L.NONE, 0.25, 0.9);
      m.box(0, cy + 0.16, f + 0.004, 0.34, 0.018, 0.014, '#b9bdc0');
      m.tube([0, cy + 0.215, f], [0, cy + 0.215, f + 0.012], 0.04, 0.04, '#c6cacc', 14);
      m.tube([-0.5, y0 + 0.02, f - 0.1], [-0.5, y0 + 0.02, f + 0.03], 0.03, 0.03, '#7d8184', 10);
      m.use(L.NONE, 0.7);
      for (const x of [-0.66, 0.66])
        m.tube([x, y0 + 0.32, z + 0.045], [x, y1 - 0.02, z + 0.02], 0.005, 0.005, '#08090a', 4, false);
    }
  }
  if (lamps) return m.build();
  // Cabin: glass all round, painted roof and pillars.
  const zA = tall ? -1.0 : hatch ? -1.06 : -0.92,
    zB = tall ? 2.02 : hatch ? 2.04 : 1.62,
    roof: [number, number][] = hatch
      ? [
          [zA, 0],
          [-0.18, 0.9],
          [0.34, 1],
          [1.15, 0.94],
          [1.72, 0.62],
          [zB, 0],
        ]
      : tall
        ? [
            [zA, 0],
            [-0.28, 0.93],
            [0.3, 1],
            [1.5, 0.97],
            [zB - 0.14, 0.78],
            [zB, 0],
          ]
        : [
            [zA, 0],
            [-0.12, 0.92],
            [0.3, 1],
            [0.72, 0.96],
            [zB, 0],
          ],
    cz: number[] = [];
  for (let i = 0; i <= cabN; i++) cz.push(zA + ((zB - zA) * i) / cabN);
  const cab = cz.map((z): V3[] => {
      const k = lerpT(roof, z),
        h = (top - belt) * k,
        w = Math.min(0.84, lerpT(wide, z) * 0.93),
        tw = w - 0.2 * k,
        half: [number, number][] = [
          [w, -0.03],
          [w - 0.05 * k, h * 0.2],
          [w - 0.11 * k, h * 0.55],
          [tw + 0.045, h * 0.82],
          [tw - 0.02, h * 0.95],
          [tw - 0.14, h * 1.0],
          [tw * 0.45, h * 1.02],
        ];
      return [
        ...half.map(([x, y]) => [x, belt + y, z] as V3),
        [0, belt + h * 1.03, z] as V3,
        ...half
          .slice()
          .reverse()
          .map(([x, y]) => [-x, belt + y, z] as V3),
      ];
    }),
    CN = cab[0].length;
  loft(
    m,
    cab,
    (i, j) => {
      const z = (cz[i] + cz[i + 1]) / 2,
        slope = Math.abs(lerpT(roof, cz[i + 1]) - lerpT(roof, cz[i])) / (cz[1] - cz[0]),
        side = j < 3 || j > CN - 5,
        edge = j === 3 || j === CN - 5;
      if (!side && !edge) return slope > 0.55 ? GLASS : PAINT;
      if (edge) return PAINT;
      const pillar =
        Math.abs(z - (tall ? 0.42 : 0.38)) < 0.07 ||
        ((tall || hatch) && Math.abs(z - 1.32) < 0.07) ||
        (z > zB - 0.42 && !tall) ||
        z < zA + 0.12;
      return pillar ? { ...PAINT } : GLASS;
    },
    () => 0.95,
  );
  m.tintNow = 0;
  m.aoNow = 0.9;
  for (const x of [-1, 1]) {
    m.use(L.NONE, 0.16);
    m.tintNow = 1;
    m.box(x * 0.99, belt + 0.06, -0.66, 0.2, 0.13, 0.11, '#ffffff', [0.9, 0.8]);
    m.tintNow = 0;
    m.use(L.NONE, CHROME.r, 1);
    for (const z of [-0.12, 0.95]) m.box(x * 0.905, belt - 0.13, z, 0.03, 0.025, 0.17, CHROME.c);
    m.use(L.NONE, 0.6);
    for (const z of [-0.72, 0.38, 1.18]) m.box(x * 0.902, 0.62, z, 0.012, 0.52, 0.012, '#0c0d0e');
    m.box(x * 0.905, 0.42, 0, 0.02, 0.05, 1.9, '#17191b');
    m.use(L.NONE, 0.35);
    m.box(x * 0.872, belt + 0.004, (zA + zB) / 2, 0.03, 0.028, zB - zA - 0.3, '#0c0e10');
  }
  // Shut lines round the bonnet and boot, wipers, and an aerial: small dark lines that make it read as a machine.
  if (!lite) {
    m.use(L.NONE, 0.7);
    const y = (z: number) => lerpT(hood, z) + 0.024;
    for (const x of [-0.7, 0.7])
      for (let z = -1.95; z < -1.0; z += 0.19)
        m.tube([x, y(z) - 0.012, z], [x * 1.01, y(z + 0.19) - 0.012, z + 0.19], 0.006, 0.006, '#08090a', 4, false);
    m.tube([-0.7, y(-1.96) - 0.012, -1.96], [0.7, y(-1.96) - 0.012, -1.96], 0.006, 0.006, '#08090a', 4, false);
    for (const x of [-0.28, 0.34])
      m.tube([x, belt + 0.02, zA - 0.02], [x + 0.4, belt + 0.1, zA + 0.1], 0.009, 0.007, '#08090a', 4, false);
    m.tube([0.3, top, zB - 0.7], [0.3, top + 0.16, zB - 0.62], 0.01, 0.006, '#0c0d0e', 5);
  }
  // Wheels: black tyre with a rounded shoulder, alloy face with five spokes, dark behind.
  for (const x of [-1, 1])
    for (const z of wheelZ) {
      const o = x * 0.8,
        y = 0.33;
      m.aoNow = 0.7;
      m.use(L.NONE, 0.85);
      m.tube([o - x * 0.12, y, z], [o + x * 0.085, y, z], 0.33, 0.33, '#17181a', seg);
      m.tube([o + x * 0.085, y, z], [o + x * 0.115, y, z], 0.33, 0.27, '#1b1c1e', seg);
      m.use(L.NONE, 0.5);
      m.tube([o + x * 0.1, y, z], [o + x * 0.117, y, z], 0.225, 0.225, lite ? '#8b8f92' : '#0c0d0e', seg);
      if (lite) continue;
      const sp = hatch ? 7 : tall ? 6 : 5;
      m.use(L.NONE, 0.5, 0.6);
      m.tube([o + x * 0.06, y, z], [o + x * 0.119, y, z], 0.13, 0.13, '#3a3d40', 14);
      m.use(L.NONE, 0.28, 1);
      for (let i = 0; i < sp; i++)
        for (const k of [-1, 1]) {
          const a = (i / sp) * 6.283 + 0.3,
            b = a + k * (hatch ? 0.1 : 0.17);
          m.tube(
            [o + x * 0.128, y + Math.cos(a) * 0.03, z + Math.sin(a) * 0.03],
            [o + x * 0.116, y + Math.cos(b) * 0.215, z + Math.sin(b) * 0.215],
            0.019,
            0.015,
            '#b9bdc0',
            5,
            false,
          );
        }
      m.tube([o + x * 0.118, y, z], [o + x * 0.136, y, z], 0.042, 0.034, '#c6cacc', 12);
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * 6.283,
          b = ((i + 1) / 20) * 6.283;
        m.tube(
          [o + x * 0.115, y + Math.cos(a) * 0.222, z + Math.sin(a) * 0.222],
          [o + x * 0.115, y + Math.cos(b) * 0.222, z + Math.sin(b) * 0.222],
          0.013,
          0.013,
          '#c4c8ca',
          4,
          false,
        );
      }
    }
  // Dark wheel wells and floor, so nothing shows through the arches.
  m.aoNow = 0.25;
  m.use(L.NONE, 0.95);
  m.box(0, 0.52, 0, 1.36, 0.5, 3.9, '#0a0a0b');
  // Contact shadow under the floor.
  m.aoNow = 0.1;
  m.use(L.NONE, 1);
  m.quad([-0.8, 0.22, 2], [0.8, 0.22, 2], [0.8, 0.22, -2], [-0.8, 0.22, -2], '#050506');
  m.quad([-0.8, 0.22, -2], [0.8, 0.22, -2], [0.8, 0.22, 2], [-0.8, 0.22, 2], '#050506');
  m.aoNow = 1;
  m.tintNow = 0;
  return m.build();
}
