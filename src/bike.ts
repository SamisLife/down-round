import * as THREE from 'three';
import { WHEEL_RADIUS as R, REAR_AXLE as REAR } from '../shared/dimensions.ts';
import { Mesher, L } from './world/geo.ts';
import { helmet } from './helmet.ts';

type V = THREE.Vector3;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export const BB: [number, number] = [-0.02, 0.33],
  GRIP = { x: -0.275, y: 0.665, z: 0.345 },
  CRANK = 0.17;

export function buildBike(head: THREE.Vector3) {
  const newPart = () => new Mesher().use(L.NONE, 0.2),
    black = '#0e0f11',
    alloy = '#aeb3b7',
    frame = newPart(),
    white = '#ffffff',
    paint = () => {
      frame.use(L.NONE, 0.17);
      frame.tintNow = 1;
    },
    part = (m: Mesher, r: number, k = 0) => {
      m.use(L.NONE, r, k);
      m.tintNow = 0;
    };
  paint();
  const bottomBracket = V(BB[0], BB[1]),
    headTubeTop = V(0.405, 0.79),
    headTubeBase = V(0.44, 0.665),
    seatTube = V(-0.17, 0.74);
  const tube = (a: V, b: V, r0: number, r1 = r0, n = 14) =>
    frame.tube([a.x, a.y, a.z], [b.x, b.y, b.z], r0, r1, white, n);
  tube(bottomBracket, headTubeBase, 0.03, 0.034, 16);
  tube(seatTube, headTubeTop, 0.023, 0.027);
  tube(bottomBracket, seatTube, 0.021, 0.019);
  tube(headTubeBase, headTubeTop, 0.031, 0.029, 16);
  frame.tube(
    [bottomBracket.x, bottomBracket.y, -0.045],
    [bottomBracket.x, bottomBracket.y, 0.045],
    0.032,
    0.032,
    white,
    14,
  );
  for (const s of [-1, 1]) {
    frame.tube(
      [bottomBracket.x - 0.03, bottomBracket.y, s * 0.04],
      [REAR + 0.12, R + 0.0, s * 0.062],
      0.014,
      0.012,
      white,
      9,
    );
    frame.tube([REAR + 0.12, R, s * 0.062], [REAR, R, s * 0.066], 0.012, 0.012, white, 9);
    frame.tube(
      [seatTube.x + 0.01, seatTube.y - 0.06, s * 0.016],
      [REAR + 0.08, R + 0.12, s * 0.058],
      0.011,
      0.01,
      white,
      9,
    );
    frame.tube([REAR + 0.08, R + 0.12, s * 0.058], [REAR, R, s * 0.066], 0.01, 0.01, white, 9);
  }
  part(frame, 0.25, 0.7);
  frame.tube([seatTube.x, seatTube.y - 0.02, 0], [-0.205, 0.875, 0], 0.0145, 0.0145, '#25272a', 12);
  frame.tube(
    [seatTube.x + 0.004, seatTube.y - 0.012, 0],
    [seatTube.x - 0.004, seatTube.y + 0.014, 0],
    0.025,
    0.025,
    black,
    12,
  );
  part(frame, 0.55);
  {
    const g = new THREE.SphereGeometry(1, 16, 10);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i),
        t = (x + 1) / 2;
      p.setXYZ(
        i,
        -0.235 + x * 0.142,
        0.898 + y * (y > 0 ? 0.022 : 0.03) + 0.012 * x * x,
        z * (0.072 * (1 - t) ** 0.8 + 0.018),
      );
    }
    g.computeVertexNormals();
    frame.geometry(g, () => [0.012, 0.012, 0.013]);
  }
  // Seat clamp, rubber lamp housing, inset lens and reflector strip.
  part(frame, 0.51);
  frame.box(-0.219, 0.817, 0, 0.056, 0.048, 0.068, black);
  part(frame, 0.2);
  frame.box(-0.25, 0.817, 0, 0.014, 0.03, 0.062, '#d21b0d');
  frame.box(-0.258, 0.818, 0, 0.003, 0.009, 0.052, '#ff8770');
  // Drivetrain: chain, cassette, derailleur; bottle cage left off for speed.
  part(frame, 0.35, 0.8);
  for (const [y0, y1] of [
    [BB[1] + 0.078, R + 0.036],
    [BB[1] - 0.078, R - 0.04],
  ])
    frame.box((BB[0] + REAR) / 2, (y0 + y1) / 2, 0.052, 0.48, 0.007, 0.007, '#3a3c3f', [1, 1], [0, 0]);
  for (let i = 0; i < 6; i++)
    frame.tube(
      [REAR, R, 0.034 + i * 0.0035],
      [REAR, R, 0.036 + i * 0.0035],
      0.062 - i * 0.007,
      0.062 - i * 0.007,
      '#6d7073',
      18,
    );
  frame.box(REAR + 0.02, R - 0.09, 0.055, 0.025, 0.11, 0.012, '#17191b');
  const bars = newPart();
  part(bars, 0.12, 0.9);
  for (const s of [-1, 1])
    bars.tube([-0.092, 0.2, s * 0.062], [-0.178, 0.335, s * 0.062], 0.0165, 0.0165, '#8f8a7c', 12);
  part(bars, 0.3);
  bars.box(-0.182, 0.342, 0, 0.05, 0.042, 0.165, black);
  bars.tube([-0.182, 0.34, 0], [-0.262, 0.485, 0], 0.017, 0.017, black, 10);
  bars.tube([-0.255, 0.475, 0], [-0.225, 0.52, 0], 0.024, 0.022, black, 10);
  bars.box(-0.232, 0.525, 0, 0.075, 0.034, 0.045, black);
  {
    const pts = [
      V(-0.215, 0.535, -0.05),
      V(-0.222, 0.555, -0.14),
      V(-0.245, 0.575, -0.24),
      V(-0.262, GRIP.y - 0.05 - 0.035, -0.37),
    ];
    for (const s of [-1, 1]) {
      let p = V(-0.215, 0.532, 0);
      for (const q of pts) {
        bars.tube([p.x, p.y, p.z * s], [q.x, q.y, q.z * s], 0.0135, 0.012, black, 10, false);
        p = q;
      }
      part(bars, 0.8);
      bars.tube(
        [-0.256, GRIP.y - 0.092, s * 0.285],
        [-0.263, GRIP.y - 0.084, s * 0.405],
        0.0165,
        0.0165,
        '#141416',
        12,
      );
      part(bars, 0.3, 0.6);
      bars.tube([-0.245, GRIP.y - 0.095, s * 0.262], [-0.175, GRIP.y - 0.125, s * 0.35], 0.006, 0.005, '#202225', 6);
      bars.box(-0.24, GRIP.y - 0.1, s * 0.245, 0.045, 0.026, 0.03, black);
      part(bars, 0.6);
      let c = V(-0.23, GRIP.y - 0.105, s * 0.24);
      for (const q of [V(-0.16, 0.5, s * 0.17), V(-0.13, 0.4, s * 0.1), V(-0.13, 0.3, s * 0.075)]) {
        bars.tube([c.x, c.y, c.z], [q.x, q.y, q.z], 0.0028, 0.0028, '#0b0b0c', 5, false);
        c = q;
      }
      part(bars, 0.3);
    }
  }
  const fork = newPart();
  part(fork, 0.3);
  for (const s of [-1, 1]) {
    fork.tube([0, 0, s * 0.064], [-0.012, 0.03, s * 0.064], 0.021, 0.022, black, 10);
    fork.tube([-0.012, 0.03, s * 0.064], [-0.128, 0.255, s * 0.062], 0.023, 0.022, black, 12);
  }
  fork.tube([-0.142, 0.21, -0.06], [-0.15, 0.225, 0], 0.016, 0.016, black, 8);
  fork.tube([-0.15, 0.225, 0], [-0.142, 0.21, 0.06], 0.016, 0.016, black, 8);
  part(fork, 0.35, 0.5);
  fork.box(-0.05, 0.045, -0.058, 0.03, 0.06, 0.022, '#2a2c2f');
  // Wheels: knobbly tyre, deep rim, crossed spokes, disc.
  const wheel = newPart();
  part(wheel, 0.92);
  {
    const g = new THREE.TorusGeometry(R - 0.027, 0.028, 12, 56),
      p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i),
        d = Math.hypot(x, y),
        a = Math.atan2(y, x),
        out = (d - (R - 0.027)) / 0.028;
      if (out > 0.2) {
        const k = 1 + ((Math.round((a / 6.2832) * 56) % 2 ? 0.006 : -0.005) * out) / 0.33;
        p.setXYZ(i, x * k, y * k, z);
      }
    }
    g.computeVertexNormals();
    wheel.geometry(g, () => [0.016, 0.016, 0.017]);
  }
  for (let i = 0; i < 44; i++)
    for (const s of [-1, 1]) {
      const a = ((i + (s > 0 ? 0.5 : 0)) / 44) * 6.2832,
        M = new THREE.Matrix4().makeRotationZ(a).multiply(new THREE.Matrix4().makeTranslation(R - 0.001, 0, s * 0.012));
      wheel.at(M);
      wheel.box(0, 0, 0, 0.009, 0.017, 0.012, '#111112', [0.8, 0.8]);
    }
  wheel.at(null);
  part(wheel, 0.28, 0.3);
  wheel.geometry(new THREE.TorusGeometry(R - 0.064, 0.013, 8, 48), () => [0.02, 0.02, 0.022]);
  part(wheel, 0.25, 1);
  wheel.tube([0, 0, -0.05], [0, 0, 0.05], 0.019, 0.019, '#2b2d30', 12);
  for (const s of [-1, 1]) wheel.tube([0, 0, s * 0.026], [0, 0, s * 0.032], 0.032, 0.032, '#2b2d30', 14);
  for (let i = 0; i < 28; i++) {
    const s = i % 2 ? 1 : -1,
      a = (i / 28) * 6.2832,
      h = a + (i % 4 < 2 ? 0.95 : -0.95);
    wheel.tube(
      [Math.cos(h) * 0.03, Math.sin(h) * 0.03, s * 0.029],
      [Math.cos(a) * (R - 0.07), Math.sin(a) * (R - 0.07), 0],
      0.0013,
      0.0013,
      '#c6cacc',
      3,
      false,
    );
  }
  wheel.geometry(new THREE.RingGeometry(0.058, 0.082, 32).translate(0, 0, -0.045), () => [0.5, 0.5, 0.5]);
  wheel.geometry(new THREE.RingGeometry(0.058, 0.082, 32).rotateY(Math.PI).translate(0, 0, -0.045), () => [
    0.5, 0.5, 0.5,
  ]);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 6.28;
    wheel.tube(
      [Math.cos(a) * 0.02, Math.sin(a) * 0.02, -0.045],
      [Math.cos(a + 0.4) * 0.07, Math.sin(a + 0.4) * 0.07, -0.045],
      0.004,
      0.004,
      '#55585b',
      4,
      false,
    );
  }
  const crank = newPart();
  part(crank, 0.3, 0.6);
  for (const s of [1, -1]) crank.tube([0, 0, s * 0.062], [s * CRANK, 0, s * 0.078], 0.0145, 0.0105, '#2a2c2f', 9);
  crank.tube([0, 0, 0.046], [0, 0, 0.051], 0.077, 0.077, '#33363a', 30);
  crank.tube([0, 0, -0.07], [0, 0, 0.07], 0.014, 0.014, alloy, 10);
  const pedal = newPart();
  part(pedal, 0.45, 0.4);
  pedal.box(0, 0, 0, 0.098, 0.016, 0.098, '#1a1b1d');
  pedal.box(0, 0.011, 0, 0.09, 0.006, 0.02, '#3a3c3f');
  return {
    frame: frame.build(),
    upper: bars.build(),
    lower: fork.build(),
    wheel: wheel.build(),
    crank: crank.build(),
    pedal: pedal.build(),
    helmet: helmet(head),
  };
}
