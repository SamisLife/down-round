// The IPO animals face -Z. One shared torso and two articulated limb segments per species.
import * as THREE from 'three';
import { L, Mesher, mixC, rgb, scaleC } from './geo.ts';

type V3 = [number, number, number];
type Section = [z: number, top: number, bottom: number, halfWidth: number, coat: string];
export interface Beast {
  body: THREE.BufferGeometry;
  upper: THREE.BufferGeometry;
  lower: THREE.BufferGeometry;
  hips: V3[];
  thigh: number;
  shin: number;
}
function oval(m: Mesher, p: V3, r: V3, col: string, tilt = 0, roll = 0, sides = 10) {
  const g = new THREE.SphereGeometry(1, sides, Math.ceil(sides * 0.6))
    .scale(...r)
    .rotateX(tilt)
    .rotateZ(roll)
    .translate(...p);
  const k = rgb(col);
  m.geometry(g, () => k);
}
// A swept, tapered curve for horns and tail. Shift each ring along its own radial normal.
function sweep(m: Mesher, path: V3[], size: number[], a: string, b: string) {
  const curve = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)));
  const n = 20,
    g = new THREE.TubeGeometry(curve, n, 1, 10, false);
  const { position: p, normal: v } = g.attributes;
  const first = m.verts;
  for (let i = 0; i < p.count; i++) {
    const t = Math.floor(i / 11) / n,
      u = t * (size.length - 1),
      j = Math.min(size.length - 2, Math.floor(u));
    const r = size[j] + (size[j + 1] - size[j]) * (u - j);
    const N: V3 = [v.getX(i), v.getY(i), v.getZ(i)];
    m.v([p.getX(i) + N[0] * (r - 1), p.getY(i) + N[1] * (r - 1), p.getZ(i) + N[2] * (r - 1)], N, mixC(a, b, t ** 3));
  }
  for (const i of g.index!.array) m.idx.push(first + i);
}
// Continuous nose, jaw, neck, shoulder hump, flank and rump. The rings share
// vertices across the spine to avoid a seam in the street lights.
function coat(m: Mesher, sections: Section[]) {
  const vertices: number[] = [],
    indices: number[] = [],
    colors: (readonly [number, number, number])[] = [];
  const sides = 24;
  const rings = (sections.length - 1) * 2;
  for (let row = 0; row <= rings; row++) {
    const j = Math.floor(row / 2),
      t = (row % 2) * 0.5;
    const a = sections[Math.max(0, j - 1)],
      b = sections[j],
      c = sections[Math.min(j + 1, sections.length - 1)],
      d = sections[Math.min(j + 2, sections.length - 1)];
    const mid = (k: 1 | 2 | 3) => (t ? (9 * (b[k] + c[k]) - a[k] - d[k]) / 16 : b[k]);
    const top = mid(1),
      bottom = mid(2),
      width = Math.max(0.001, mid(3)),
      color = mixC(b[4], c[4], t);
    for (let i = 0; i < sides; i++) {
      const angle = (i * Math.PI * 2) / sides,
        y = Math.sin(angle);
      vertices.push(
        Math.cos(angle) * width * (1 + 0.08 * y),
        bottom + (top - bottom) * (0.5 + 0.5 * y),
        b[0] + (c[0] - b[0]) * t,
      );
      colors.push(scaleC(color, 0.8 + 0.2 * y));
      if (row) {
        const q = row * sides + i,
          r = row * sides + ((i + 1) % sides);
        indices.push(q - sides, r - sides, r, q - sides, r, q);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  let i = 0;
  m.geometry(g, () => colors[i++]);
}
const black = '#161312',
  nose = '#282023';
function face(m: Mesher, bull: boolean) {
  const z = bull ? -1.36 : -1.26,
    y = bull ? 0.798 : 1.01;
  m.use(L.NONE, 0.42);
  oval(m, [0, y, z], bull ? [0.139, 0.078, 0.073] : [0.073, 0.045, 0.045], nose);
  for (const s of [-1, 1]) {
    oval(
      m,
      [s * (bull ? 0.081 : 0.037), y + 0.009, z - (bull ? 0.056 : 0.037)],
      bull ? [0.028, 0.021, 0.011] : [0.013, 0.009, 0.006],
      black,
      0,
      s * 0.32,
      8,
    );
    const x = bull ? 0.155 : 0.121,
      h = bull ? 1.016 : 1.099,
      f = bull ? -1.147 : -1.065;
    m.use(L.NONE, 0.84);
    oval(m, [s * x, h + 0.028, f], [0.034, 0.021, 0.055], bull ? '#492d22' : '#553622', -0.25, s * 0.2);
    m.use(L.NONE, 0.14);
    oval(m, [s * x, h, f - 0.014], [0.024, 0.02, 0.025], '#140e0a');
    oval(m, [s * (x + 0.012), h + 0.007, f - 0.033], [0.005, 0.005, 0.005], '#ead2a8', 0, 0, 6);
  }
}
export function bear(): Beast {
  const m = new Mesher().use(L.NONE, 0.93),
    fur = '#745035',
    dark = '#452f23',
    honey = '#946843';
  coat(m, [
    [-1.285, 1.015, 0.995, 0.001, dark],
    [-1.235, 1.045, 0.935, 0.079, '#a37a55'],
    [-1.16, 1.073, 0.905, 0.109, '#c3996a'],
    [-1.09, 1.142, 0.887, 0.14, '#98704c'],
    [-1.025, 1.219, 0.88, 0.164, fur],
    [-0.93, 1.258, 0.855, 0.195, fur],
    [-0.82, 1.246, 0.799, 0.207, dark],
    [-0.68, 1.29, 0.691, 0.242, fur],
    [-0.49, 1.41, 0.591, 0.318, honey],
    [-0.34, 1.432, 0.519, 0.356, honey],
    [-0.14, 1.356, 0.487, 0.355, fur],
    [0.12, 1.31, 0.439, 0.368, fur],
    [0.38, 1.312, 0.474, 0.352, fur],
    [0.594, 1.329, 0.522, 0.356, fur],
    [0.78, 1.258, 0.61, 0.27, dark],
    [0.9, 1.101, 0.765, 0.128, dark],
    [0.936, 0.957, 0.936, 0.001, dark],
  ]);
  for (const s of [-1, 1]) {
    oval(m, [s * 0.148, 1.246, -0.87], [0.073, 0.087, 0.049], fur, 0.12, -s * 0.39);
    oval(m, [s * 0.154, 1.259, -0.901], [0.047, 0.053, 0.027], '#392419', 0.12, -s * 0.39);
    oval(m, [s * 0.214, 0.858, -0.383], [0.173, 0.365, 0.229], fur, -0.16);
    oval(m, [s * 0.206, 0.853, 0.55], [0.171, 0.342, 0.253], fur, 0.16);
  }
  oval(m, [0, 0.981, 0.906], [0.065, 0.087, 0.084], dark);
  face(m, false);
  const thigh = 0.333,
    shin = 0.344,
    upper = new Mesher().use(L.NONE, 0.95),
    lower = new Mesher().use(L.NONE, 0.95);
  oval(upper, [0, -0.096, 0], [0.139, 0.279, 0.157], fur);
  oval(upper, [0, -0.254, 0], [0.117, 0.178, 0.122], '#61402a');
  oval(lower, [0, -0.109, 0], [0.109, 0.205, 0.111], dark);
  oval(lower, [0, -0.273, -0.043], [0.115, 0.08, 0.162], dark);
  for (let i = -2; i <= 2; i++) {
    const z = -0.19 + 0.009 * i * i;
    oval(lower, [i * 0.042, -0.299, z + 0.032], [0.033, 0.044, 0.06], '#35221b', 0, 0, 6);
    lower.tube([i * 0.042, -0.292, z], [i * 0.043, -0.332, z - 0.051], 0.012, 0.001, '#a3937c', 5);
  }
  return {
    body: m.build(),
    upper: upper.build(),
    lower: lower.build(),
    thigh,
    shin,
    hips: [
      [0.217, 0.648, -0.405],
      [-0.217, 0.648, -0.405],
      [0.212, 0.648, 0.572],
      [-0.212, 0.648, 0.572],
    ],
  };
}

export function bull(): Beast {
  const m = new Mesher().use(L.NONE, 0.69),
    chest = '#49281d',
    red = '#82442a',
    dark = '#311f19';
  coat(m, [
    [-1.393, 0.82, 0.79, 0.001, dark],
    [-1.324, 0.88, 0.707, 0.135, '#765547'],
    [-1.24, 0.956, 0.723, 0.144, '#603a2c'],
    [-1.133, 1.135, 0.755, 0.18, chest],
    [-1.014, 1.234, 0.77, 0.218, chest],
    [-0.9, 1.252, 0.753, 0.205, dark],
    [-0.81, 1.296, 0.689, 0.211, dark],
    [-0.71, 1.391, 0.567, 0.248, chest],
    [-0.52, 1.556, 0.543, 0.342, chest],
    [-0.363, 1.589, 0.557, 0.424, '#60301e'],
    [-0.193, 1.506, 0.595, 0.402, red],
    [0.05, 1.435, 0.601, 0.38, red],
    [0.334, 1.406, 0.644, 0.355, red],
    [0.538, 1.41, 0.732, 0.313, '#6c3925'],
    [0.74, 1.435, 0.681, 0.367, red],
    [0.93, 1.406, 0.715, 0.36, red],
    [1.054, 1.29, 0.842, 0.266, chest],
    [1.12, 1.135, 1.02, 0.001, dark],
  ]);
  for (const s of [-1, 1]) {
    oval(m, [s * 0.252, 1.01, -0.402], [0.185, 0.387, 0.224], '#63311f', -0.21);
    oval(m, [s * 0.226, 1.01, 0.782], [0.169, 0.356, 0.244], red, 0.3);
    oval(m, [s * 0.267, 1.097, -0.977], [0.152, 0.063, 0.046], chest, 0, s * 0.31);
    oval(m, [s * 0.288, 1.096, -1.006], [0.108, 0.038, 0.026], '#b57c60', 0, s * 0.31);
    m.use(L.NONE, 0.42);
    sweep(
      m,
      [
        [s * 0.145, 1.163, -1.03],
        [s * 0.32, 1.194, -1.074],
        [s * 0.508, 1.26, -1.16],
        [s * 0.568, 1.37, -1.263],
        [s * 0.55, 1.516, -1.32],
      ],
      [0.071, 0.056, 0.043, 0.024, 0.001],
      '#ecdbaf',
      '#3d3029',
    );
    m.use(L.NONE, 0.69);
  }
  sweep(
    m,
    [
      [0, 1.336, 0.991],
      [0.032, 1.211, 1.126],
      [0.119, 0.949, 1.176],
      [0.242, 0.685, 1.198],
      [0.353, 0.545, 1.162],
    ],
    [0.042, 0.032, 0.021, 0.017, 0.015],
    red,
    dark,
  );
  oval(m, [0.365, 0.505, 1.138], [0.048, 0.138, 0.057], dark, 0.4, 0.38);
  face(m, true);
  m.use(L.NONE, 0.26, 0.85);
  m.geometry(new THREE.TorusGeometry(0.064, 0.01, 6, 20).translate(0, 0.742, -1.423), () => rgb('#dbad51'));
  const thigh = 0.404,
    shin = 0.435,
    upper = new Mesher().use(L.NONE, 0.72),
    lower = new Mesher().use(L.NONE, 0.75);
  oval(upper, [0, -0.071, 0], [0.144, 0.252, 0.168], '#633421');
  upper.tube([0, -0.105, 0], [0, -0.39, 0], 0.129, 0.066, chest, 12);
  oval(upper, [0, -0.383, 0], [0.079, 0.098, 0.081], chest);
  lower.tube([0, 0, 0], [0, -0.316, 0.005], 0.063, 0.045, chest, 10);
  oval(lower, [0, -0.297, 0], [0.057, 0.072, 0.065], dark, 0, 0, 8);
  lower.use(L.NONE, 0.48);
  for (const s of [-1, 1]) lower.tube([s * 0.022, -0.317, 0], [s * 0.041, -0.435, -0.033], 0.042, 0.059, '#241d19', 8);
  return {
    body: m.build(),
    upper: upper.build(),
    lower: lower.build(),
    thigh,
    shin,
    hips: [
      [0.244, 0.797, -0.427],
      [-0.244, 0.797, -0.427],
      [0.224, 0.797, 0.85],
      [-0.224, 0.797, 0.85],
    ],
  };
}
