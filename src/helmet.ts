// Vented road helmet and wraparound glasses, built in the head's bind pose.
// A single mesh shared by all riders. The centre spine takes team paint.
import * as THREE from 'three';
import { L, Mesher, rgb } from './world/geo.ts';

type Point = [number, number, number];
export function helmet(head: THREE.Vector3) {
  const m = new Mesher(),
    black = '#12151b',
    ivory = '#f6f1e1';
  const x = head.x + 0.003,
    y = head.y + 0.087;
  // Arc starts at the brow and extends down over the occipital bone.
  const shell = (t: number, side: number, h: number): Point => {
    const a = t * 3.56 - 0.035,
      r = Math.cos(side),
      tail = Math.max(0, -Math.cos(a));
    return [
      x + (0.122 + h + tail * 0.018) * r * Math.cos(a),
      y + (0.095 + h) * r * Math.sin(a) - 0.012 * tail,
      (0.101 + h) * Math.sin(side) * (1 - 0.09 * tail),
    ];
  };
  // Recess the EPS liner below the seven rails. Round the shoulders of each vent.
  const panel = (centre: number, half: number, liner = false) => {
    const g = new THREE.PlaneGeometry(1, 1, liner ? 18 : 22, liner ? 20 : 6);
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) + 0.5,
        v = pos.getY(i) * 2;
      const t = liner ? u : 0.018 + u * (0.957 - 0.028 * Math.abs(centre)) + 0.018 * v * v * (1 - 2 * u);
      const slot = Math.sin(Math.PI * u) ** 2;
      const radius = half * (liner ? 1 : 1 - 0.21 * slot);
      const h = liner ? -0.005 : 0.007 + 0.002 * slot - 0.012 * v ** 6 - 0.009 * (2 * u - 1) ** 12;
      pos.setXYZ(i, ...shell(t, centre + radius * v, h));
    }
    g.computeVertexNormals();
    m.use(L.NONE, liner ? 0.75 : 0.24);
    m.tintNow = !liner && centre === 0 ? 1 : 0;
    const c = rgb(liner ? '#090b10' : Math.abs(centre) > 1 ? '#1b2634' : ivory);
    m.geometry(g, () => c);
    g.dispose();
  };
  panel(0, 1.57, true);
  panel(0, 0.155);
  for (const s of [-1, 1]) {
    panel(0.352 * s, 0.177);
    panel(0.745 * s, 0.194);
    panel(1.24 * s, 0.286);
  }
  m.tintNow = 0;
  m.use(L.NONE, 0.62);
  // Y-shaped webbing, slider and chin buckle.
  for (const s of [-1, 1]) {
    const buckle: Point = [x + 0.013, y - 0.106, s * 0.069];
    m.tube([x - 0.075, y - 0.031, s * 0.072], buckle, 0.006, 0.005, black, 5);
    m.tube([x + 0.045, y - 0.01, s * 0.087], buckle, 0.005, 0.005, black, 5);
    m.tube(buckle, [x + 0.05, y - 0.15, 0], 0.006, 0.006, black, 5);
    m.box(...buckle, 0.019, 0.012, 0.008, '#33363a');
  }
  m.box(x - 0.12, y - 0.049, 0, 0.028, 0.016, 0.064, black);
  m.tube([x - 0.127, y - 0.05, 0], [x - 0.141, y - 0.05, 0], 0.014, 0.013, '#414043', 12);
  // Curved metallic lens with a cutout over the bridge of the nose.
  const lens = (i: number, v: number): Point => {
    const a = (i / 24 - 0.5) * 2.96;
    const arch = Math.max(0, 1 - Math.abs(a) * 4.5);
    return [
      x + 0.124 * Math.cos(a) + 0.009 * v,
      y - 0.079 + 0.052 * v + (0.017 * arch + 0.015 * Math.abs(a)) * (1 - v),
      0.093 * Math.sin(a),
    ];
  };
  for (let i = 0; i < 24; i++) {
    m.use(L.NONE, 0.115, 0.72);
    m.quad(lens(i + 1, 0), lens(i, 0), lens(i, 1), lens(i + 1, 1), '#5b747f');
    m.use(L.NONE, 0.29);
    m.tube(lens(i, 1), lens(i + 1, 1), 0.003, 0.003, black, 5, false);
  }
  return m.build();
}
