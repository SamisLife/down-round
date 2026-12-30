// Somebody on a bike, about to fall off it: the riding pose as plain numbers, so falls can be tested without a browser.
import { qmul, qrot, type P3, type Quat } from '../shared/body.ts';
import { Land, PARTS, Wreck, type Joints, type Part, type Xf } from '../shared/wreck.ts';
import type { Impact, Why } from '../shared/physics.ts';
import type { track } from './helpers.ts';

export const JOINTS: Joints = {
  chest: [-0.016, 1.117, 0],
  neck: [0.015, 1.532, 0],
  head: [0.048, 1.63, 0],
};
for (const [n, z] of [
  ['L', -1],
  ['R', 1],
] as const)
  Object.assign(JOINTS, {
    ['arm' + n]: [0.022, 1.425, z * 0.192],
    ['fore' + n]: [0.02, 1.23, z * 0.362],
    ['hand' + n]: [0.211, 1.101, z * 0.497],
    ['knuckle' + n]: [0.299, 1.047, z * 0.547],
    ['thigh' + n]: [-0.004, 0.95, z * 0.112],
    ['shin' + n]: [0.031, 0.516, z * 0.155],
    ['foot' + n]: [0.019, 0.074, z * 0.2],
    ['toe' + n]: [0.191, 0.027, z * 0.197],
  });
/** How far each part leans in the riding pose, in radians, forward positive. */
const LEAN: Record<string, number> = {
  hips: 0.45,
  chest: 0.75,
  head: 0.1,
  arm: -0.35,
  fore: 0.1,
  thigh: -1,
  shin: 0.35,
  foot: 0.1,
};
export function fall(
  t: ReturnType<typeof track>,
  s0: number,
  d: number,
  v: number,
  seed: number,
  glancing = false,
  lean = 0.1,
  coin: { d: number; r: number; low: number; vy: number; turn: number } | null = null,
  contact?: { impact: Impact; why: Why },
) {
  const a = t.at(s0),
    o = t.point(s0, d),
    yaw = Math.atan2(a.tz, a.tx),
    c = Math.cos(yaw),
    s = Math.sin(yaw),
    turn: Quat = [0, Math.sin(-yaw / 2), 0, Math.cos(yaw / 2)],
    at = (p: P3): P3 => [o.x + c * p[0] - s * p[2], o.y + p[1], o.z + s * p[0] + c * p[2]],
    bit = (p: P3): Xf => [...at(p), ...turn],
    bones = {} as Record<Part, Xf>;
  const put = (n: Part, j: P3, to: P3) => {
      const a = -(LEAN[n.replace(/[LR]$/, '')] ?? 0) / 2,
        q = qmul(turn, [0, 0, Math.sin(a), Math.cos(a)]),
        r = qrot(q, j);
      bones[n] = [to[0] - r[0], to[1] - r[1], to[2] - r[2], ...q];
    },
    on = (n: Part, j: P3): P3 => {
      const b = bones[n],
        r = qrot([b[3], b[4], b[5], b[6]], j);
      return [b[0] + r[0], b[1] + r[1], b[2] + r[2]];
    };
  put('hips', [0, 0.95, 0], at([-0.2, 1.03, 0]));
  put('chest', JOINTS.chest, on('hips', JOINTS.chest));
  put('head', JOINTS.neck, on('chest', JOINTS.neck));
  for (const n of ['L', 'R'] as const)
    for (const [limb, from] of [
      ['arm', 'chest'],
      ['fore', 'arm' + n],
      ['thigh', 'hips'],
      ['shin', 'thigh' + n],
      ['foot', 'shin' + n],
    ] as [string, Part][])
      put((limb + n) as Part, JOINTS[limb + n], on(from, JOINTS[limb + n]));
  if (PARTS.some((p) => !bones[p])) throw new Error('a part is missing');
  // The coin stands across the road half a metre on, one face toward you.
  const m = coin && t.point(s0 + 0.5, coin.d),
    face = -yaw - Math.PI / 2 + (coin?.turn ?? 0);
  return new Wreck(new Land(t), {
    ...(glancing
      ? { why: 'wall', impact: { vx: c * v, vy: 0, vz: s * v, nx: -s, nz: c, speed: Math.min(7, v * 0.45) } }
      : contact),
    coin: coin &&
      m && {
        id: 0,
        at: [m.x, m.y + coin.r + coin.low + 0.05, m.z, 0, Math.sin(face / 2), 0, Math.cos(face / 2)],
        r: coin.r,
        vy: coin.vy,
      },
    t: 5,
    s: s0,
    bones,
    joints: JOINTS,
    vel: [c * v, 0, s * v],
    yaw,
    lean,
    air: false,
    bits: {
      frame: bit([0, 0, 0]),
      front: bit([0.66, 0.345, 0]),
      rear: bit([-0.5, 0.345, 0]),
      bars: bit([0.66, 0.345, 0]),
      lid: bit([0.2, 0, 0]),
    },
    grip: [-0.262, 0.577, 0],
    crown: [0.06, 1.72, 0],
    seed,
  });
}
