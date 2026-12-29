// Falls are only for show, but they must always look like falls: nothing through the road, nothing torn, nothing in orbit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BITS, ELB, FOOT, HAND, HIP, KNEE, Land, N, SHO, Wreck, type Xf } from '../shared/wreck.ts';
import { track } from './helpers.ts';
type P = [number, number, number];
const REST: P[] = [
  [0, 0.95, -0.09],
  [0, 0.95, 0.09],
  [0, 1.42, -0.17],
  [0, 1.42, 0.17],
  [0, 1.5, 0],
  [0.03, 1.68, 0],
  [-0.02, 1.15, -0.24],
  [-0.02, 1.15, 0.24],
  [0, 0.9, -0.26],
  [0, 0.9, 0.26],
  [0.01, 0.52, -0.1],
  [0.01, 0.52, 0.1],
  [-0.02, 0.1, -0.1],
  [-0.02, 0.1, 0.1],
];
const RIDE: P[] = [
  [-0.3, 1.05, -0.09],
  [-0.3, 1.05, 0.09],
  [0.08, 1.32, -0.17],
  [0.08, 1.32, 0.17],
  [0.14, 1.38, 0],
  [0.28, 1.52, 0],
  [0.2, 1.12, -0.35],
  [0.2, 1.12, 0.35],
  [0.38, 0.98, -0.345],
  [0.38, 0.98, 0.345],
  [0.1, 0.85, -0.14],
  [0.1, 0.85, 0.14],
  [0, 0.42, -0.14],
  [0, 0.42, 0.14],
];
const hills = [track()];
function fall(t: (typeof hills)[0], s0: number, d: number, v: number, seed: number, sliding = false) {
  const a = t.at(s0),
    q = t.point(s0, d),
    yaw = Math.atan2(a.tz, a.tx),
    c = Math.cos(yaw),
    s = Math.sin(yaw),
    at = (p: P): P => [q.x + c * p[0] - s * p[2], q.y + p[1], q.z + s * p[0] + c * p[2]],
    bit = (p: P): Xf => [...at(p), 0, Math.sin(-yaw / 2), 0, Math.cos(yaw / 2)];
  return new Wreck(new Land(t), {
    t: 5,
    s: s0,
    pts: Float32Array.from(RIDE.flatMap(at)),
    rest: Float32Array.from(REST.flat()),
    vel: [c * v, 0, s * v],
    yaw,
    lean: 0.1,
    sliding,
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
const each = (f: (w: Wreck, t: (typeof hills)[0], s: number, v: number) => void) => {
  for (const t of hills)
    for (let i = 0; i < 24; i++) {
      const s = t.start + 40 + ((i * 137) % (t.finish - t.start - 80)),
        v = 2 + ((i * 5) % 19);
      f(fall(t, s, (i % 5) - 2, v, i * 7919 + 1, i % 4 === 0), t, s, v);
    }
};
test('nobody sinks into the road or flies off', () =>
  each((w, t, _s, v) => {
    for (let k = 0; k <= 3; k += 0.05) {
      const o = w.seek(5 + k);
      for (let i = 0; i < N; i++) {
        const x = o[i * 3],
          y = o[i * 3 + 1],
          z = o[i * 3 + 2];
        assert.ok(Number.isFinite(x + y + z));
        const l = t.locateGlobal(x, z),
          h = y - t.height(l.s, l.d);
        assert.ok(
          h > -0.25 && h < 4.6,
          `s ${l.s.toFixed(1)} d ${l.d.toFixed(1)} ramp ${t.ramp(l.s, l.d).toFixed(2)} v ${v} joint ${i} is ${h.toFixed(2)} m above the road after ${k.toFixed(2)} s`,
        );
      }
    }
  }));
test('arms and legs keep their length', () =>
  each((w) => {
    const D = (o: ArrayLike<number>, a: number, b: number) =>
        Math.hypot(o[a * 3] - o[b * 3], o[a * 3 + 1] - o[b * 3 + 1], o[a * 3 + 2] - o[b * 3 + 2]),
      flat = REST.flat();
    for (let k = 0; k < 2; k += 0.1) {
      const o = w.seek(5 + k);
      for (const s of [0, 1])
        for (const [a, b] of [
          [SHO, ELB],
          [ELB, HAND],
          [HIP, KNEE],
          [KNEE, FOOT],
        ]) {
          const r = D(o, a + s, b + s) / D(flat, a + s, b + s);
          if (k > 0.15) assert.ok(r > 0.75 && r < 1.3, `stretched to ${r.toFixed(2)} at ${k.toFixed(1)}`);
        }
    }
  }));
test('the front wheel always comes off, and rolls on ahead of the rider', () => {
  let ahead = 0,
    all = 0;
  each((w, t, s, v) => {
    assert.ok(w.has('front'));
    if (v < 6) return;
    const o = w.seek(9),
      at = N * 3 + BITS.indexOf('front') * 7,
      a = t.locateGlobal(o[at], o[at + 2]).s,
      b = t.locateGlobal(o[0], o[2]).s;
    all++;
    if (a > b + 4) ahead++;
  });
  assert.ok(ahead / all > 0.6, `${ahead} of ${all}`);
});
test('everyone comes to rest', () =>
  each((w) => {
    const a = Float32Array.from(w.seek(9)),
      b = w.seek(9.5);
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1.2);
  }));
test('a replay shows the very same fall', () => {
  const w = fall(hills[0], 200, 0, 12, 42),
    a = Float32Array.from(w.seek(5.7));
  w.seek(8);
  w.seek(5.1);
  assert.deepEqual(w.seek(5.7), a);
});
test('hitting a car sends you over it', () => {
  const t = hills[0],
    c = t.parked.find((p) => p.s > 100)!;
  const w = fall(t, c.s - 3.2, c.d, 10, 7),
    o = w.seek(5.9);
  assert.ok(t.locateGlobal(o[0], o[2]).s > c.s, 'still on this side of the car');
});
