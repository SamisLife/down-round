// Falls are only for show, but they must always look like falls: nothing through the road, nothing torn, nothing in orbit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { qinv, qmul, qrot, type Quat } from '../shared/body.ts';
import { BITS, BODY, COIN, ELB, FOOT, HAND, HIP, KNEE, N, PARTS, SHO, Wreck, type Part } from '../shared/wreck.ts';
import { candleAt } from '../shared/course.ts';
import { DESK, Land } from '../shared/land.ts';
import { fall, JOINTS } from './faller.ts';
import { track } from './helpers.ts';
const hills = [track()];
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
      long = (a: string, b: string) => Math.hypot(...JOINTS[a].map((v, k) => v - JOINTS[b][k]));
    for (let k = 0; k < 2; k += 0.1) {
      const o = w.seek(5 + k);
      for (const s of [0, 1])
        for (const [a, b, len] of [
          [SHO, ELB, long('armL', 'foreL')],
          [ELB, HAND, long('foreL', 'handL')],
          [HIP, KNEE, long('thighL', 'shinL')],
          [KNEE, FOOT, long('shinL', 'footL')],
        ]) {
          const r = D(o, a + s, b + s) / len;
          if (k > 0.25) assert.ok(r > 0.93 && r < 1.07, `stretched to ${r.toFixed(2)} at ${k.toFixed(1)}`);
        }
    }
  }));
test('a slow topple and a fast low-side both keep the wheels and bars attached', () => {
  const t = hills[0];
  for (const speed of [2, 16]) {
    const w = fall(t, 200, 0, speed, 42, speed > 4);
    assert.equal(w.kind, speed > 4 ? 'slide' : 'topple');
    assert.ok(!w.has('front') && !w.has('rear') && !w.has('bars'));
    w.seek(5.5);
    assert.equal(w.flying(5.5).length, 2);
  }
});
test('a glancing hit keeps the bike together and carries the rider along the wall', () => {
  const t = hills[0],
    { tx, tz } = t.at(200);
  const w = fall(t, 200, 0, 16, 42, false, 0.1, null, {
    why: 'wall',
    impact: { vx: 16 * tx, vy: 0, vz: 16 * tz, nx: -tz, nz: tx, speed: 7 },
  });
  assert.equal(w.kind, 'slide');
  assert.ok(!w.has('front'));
  const o = w.seek(5.2);
  assert.ok(t.locateGlobal(o[0], o[2]).s > 202);
});
test('a hard frontal hit releases a spinning wheel independently of the frame', () => {
  const t = hills[0];
  for (const seed of [17, 42, 73]) {
    const w = fall(t, 200, 0, 14, seed);
    assert.ok(w.has('front') && !w.has('rear') && !w.has('bars'));
    const i = N * 3 + BITS.indexOf('front') * 7,
      a = Float32Array.from(w.seek(5)),
      b = w.seek(5.08);
    assert.ok(Math.hypot(b[i] - a[i], b[i + 2] - a[i + 2]) > 0.5);
    const dot = a.slice(i + 3, i + 7).reduce((sum, x, k) => sum + x * b[i + 3 + k], 0);
    assert.ok(Math.abs(dot) < 0.95);
    assert.equal(w.flying(5.08).length, 3);
  }
});
test('a hard vertical landing loads both wheels without a forward launch', () => {
  const t = hills[0],
    { tx, tz } = t.at(200);
  const w = fall(t, 200, 0, 8, 42, false, 0.1, null, {
    why: 'landing',
    impact: { vx: 8 * tx, vy: -13, vz: 8 * tz, nx: 0, nz: 0, speed: 13 },
  });
  assert.ok(w.has('front') && w.has('rear') && !w.has('bars'));
  const y = w.seek(5)[1];
  assert.ok(w.seek(5.08)[1] < y);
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
test('the hood and windshield cannot accelerate a falling rider down a steep hill', () => {
  const t = hills[0],
    car = t.parked[2],
    s = car.s - 2.7,
    v = 15.5,
    a = t.at(s);
  const w = fall(t, s, car.d, v, 2, false, 0, null, {
    why: 'car',
    impact: {
      vx: v * a.tx,
      vy: t.grade(s) * v,
      vz: v * a.tz,
      nx: -a.tx,
      nz: -a.tz,
      speed: v,
    },
  });
  const o = w.seek(5.5),
    l = t.locateGlobal(o[0], o[2]);
  assert.ok(l.s > s + 2 && l.s < s + v * 0.5, 'no extra impulse from roof overlap');
  assert.ok(o[1] - t.height(l.s, l.d) < 3.2, 'the rider stays close to the roof');
});
test('hitting a car sends you over it', () => {
  const t = hills[0],
    c = t.parked.find((p) => p.s > 100)!;
  const w = fall(t, c.s - 3.2, c.d, 10, 7),
    o = w.seek(5.9);
  assert.ok(t.locateGlobal(o[0], o[2]).s > c.s, 'still on this side of the car');
});
test('knees and elbows only bend the way they do', () =>
  each((w) => {
    const of = (o: Float32Array, n: Part) => {
      const i = BODY + PARTS.indexOf(n) * 7;
      return [o[i + 3], o[i + 4], o[i + 5], o[i + 6]] as Quat;
    };
    for (let k = 0.3; k < 3; k += 0.1) {
      const o = Float32Array.from(w.seek(5 + k));
      for (const s of ['L', 'R'] as const) {
        const turn = (a: Part, b: Part): Quat => qmul(qinv(of(o, a)), of(o, b)),
          knee = turn(`thigh${s}`, `shin${s}`),
          back = 2 * Math.atan2(knee[2], knee[3]);
        // About the axis through both knees: a shin swings back behind its thigh, hardly ever ahead of it.
        const a = Math.abs(back) > Math.PI ? back - Math.sign(back) * 2 * Math.PI : back;
        assert.ok(a < 0.35 && a > -2.75, `a knee bent ${((-a * 180) / Math.PI).toFixed(0)}° at ${k.toFixed(1)} s`);
      }
    }
  }));
test('nobody ends up folded in half, or still twitching', () =>
  each((w) => {
    const up = (o: Float32Array, n: Part) => {
        const i = BODY + PARTS.indexOf(n) * 7;
        return qrot([o[i + 3], o[i + 4], o[i + 5], o[i + 6]], [0, 1, 0]);
      },
      o = Float32Array.from(w.seek(9.5)),
      later = w.seek(10),
      a = up(o, 'hips'),
      b = up(o, 'chest'),
      h = up(o, 'head');
    assert.ok(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] > 0.3, 'the spine is folded');
    assert.ok(h[0] * b[0] + h[1] * b[1] + h[2] * b[2] > 0.3, 'the neck is folded');
    for (let i = 0; i < N * 3; i++) assert.ok(Math.abs(o[i] - later[i]) < 0.25, `joint ${i / 3} still moves`);
  }));
test('the helmet stays on until the head hits something', () =>
  each((w) => {
    w.seek(9);
    if (w.lidAt !== null) assert.ok(w.has('lid') && w.lidAt > w.t0 + 0.2, `gone after ${w.lidAt - w.t0} s`);
  }));

/** Where the middle of a part is, in metres along the road, across it and above it. */
const middle = (t: (typeof hills)[0], o: ArrayLike<number>, p: Part, at: [number, number, number]) => {
  const i = BODY + PARTS.indexOf(p) * 7,
    r = qrot([o[i + 3], o[i + 4], o[i + 5], o[i + 6]], at),
    x = o[i] + r[0],
    z = o[i + 2] + r[2],
    l = t.locateGlobal(x, z);
  return { x, y: o[i + 1] + r[1], z, s: l.s, d: l.d, h: o[i + 1] + r[1] - t.height(l.s, l.d) };
};
const coins = (f: (w: Wreck, t: (typeof hills)[0], i: number) => void) => {
  const t = hills[0],
    C = t.course.startups!.coins;
  for (let i = 0; i < 18; i++) {
    const c = C[i % 3],
      low = [0, 0.1, 0.5][i % 3];
    f(
      fall(t, c.s - 0.5, c.d + (((i * 7) % 11) - 5) * 0.2, 9.5 + ((i * 3) % 10), i * 40503 + 7, false, 0.05, {
        d: c.d,
        r: c.r,
        low,
        vy: i % 4 ? 0 : -5,
        turn: Math.sin(i) * 0.6,
      }),
      t,
      i,
    );
  }
};
test('the giant coin stops you, falls over and never passes through you', () => {
  const calls = new Set<string>();
  coins((w, t, i) => {
    for (let k = 0.15; k <= 6; k += 0.1) {
      const o = w.seek(5 + k),
        q: Quat = [o[COIN + 3], o[COIN + 4], o[COIN + 5], o[COIN + 6]],
        n = qrot(q, [0, 0, 1]),
        r = w.coin!.r,
        l = t.locateGlobal(o[COIN], o[COIN + 2]),
        h = o[COIN + 1] - t.height(l.s, l.d);
      assert.ok(h > -0.1 && h < 5, `run ${i}: the coin is ${h.toFixed(2)} m up after ${k.toFixed(1)} s`);
      for (const [p, at] of [
        ['hips', [0, 0.98, 0]],
        ['chest', [0, 1.3, 0]],
        ['head', [0.03, 1.68, 0]],
      ] as [Part, [number, number, number]][]) {
        const m = middle(t, o, p, at),
          e = [m.x - o[COIN], m.y - o[COIN + 1], m.z - o[COIN + 2]],
          a = e[0] * n[0] + e[1] * n[1] + e[2] * n[2],
          far = Math.sqrt(Math.max(0, e[0] ** 2 + e[1] ** 2 + e[2] ** 2 - a * a));
        assert.ok(far > r || Math.abs(a) > 0.1, `run ${i}: the ${p} is inside the coin after ${k.toFixed(1)} s`);
        assert.ok(m.h > -0.15, `run ${i}: the ${p} was pushed ${(-m.h).toFixed(2)} m into the road`);
      }
    }
    assert.ok(w.toss && w.toss.t - w.t0 <= 4.1, `run ${i}: nobody called it`);
    calls.add(w.toss.up);
    const o = w.seek(5 + 8.9),
      n = qrot([o[COIN + 3], o[COIN + 4], o[COIN + 5], o[COIN + 6]], [0, 0, 1]);
    assert.ok(Math.abs(n[1]) > 0.8, `run ${i}: it is still standing on its edge`);
  });
  assert.ok(calls.has('heads') && calls.has('tails'), [...calls].join());
});
test('looking ahead does not change the fall', () => {
  const go = (n: number) => {
    let out = '';
    coins((w, _t, i) => {
      if (i > 3) return;
      for (let k = 0; k < 3; k += 0.05) {
        if (n) w.ahead(n);
        out += [...w.seek(5 + k)].map((v) => v.toFixed(4)).join();
      }
    });
    return out;
  };
  assert.equal(go(0), go(3));
});
test('everything on the road is solid to a falling body', () => {
  const seen = new Set<string>();
  for (const level of [1, 2, 3, 4, 5] as const) {
    const t = track();
    t.set({ level, news: '', seed: 3 });
    t.fixed.push({ s: 200, d: 2, hs: 0.14, hd: 0.14, h: 2.4 });
    const S = t.course.startups!,
      L = new Land(t),
      things: [string, number, number][] = [['tree', 200, 2]];
    if (S.desks[0]) things.push(['desk', S.desks[0].s, S.desks[0].d]);
    things.push(['judges', S.judges.s + S.judges.len / 2, 0]);
    if (S.gates[0]) things.push(['door', S.gates[0].s, S.gates[0].doors[0] + S.gates[0].w / 2 + 0.06]);
    if (S.box) things.push(['box', S.box.s + 3, S.box.w / 2]);
    if (S.bed) things.push(['bed', S.bed.s + 1, S.bed.d]);
    if (S.soft) things.push(['airbag', S.soft.s + 5, S.soft.d]);
    for (const c of S.candles?.slice(0, 1) ?? []) things.push(['candle', c.s, c.d]);
    for (const c of t.moving)
      things.push([c.beast ?? (c.whale ? 'whale' : c.cart ? 'cart' : 'dasher'), t.carAt(c, 5), t.carD(c, 5)]);
    for (const [name, s, d] of things) {
      const b = L.boxes(s, 5).find((q) => Math.abs(q.s - s) <= q.hs + 1e-6 && Math.abs(q.d - d) <= q.hd + 1e-6);
      assert.ok(b, `level ${level}: you can fall through the ${name}`);
      assert.equal(!!b.soft, name === 'bed' || name === 'airbag', name);
      seen.add(name);
    }
    const c = S.candles?.[0];
    if (c) assert.equal(L.boxes(c.s, 7).find((q) => q.s === c.s)!.h, candleAt(c, 7));
  }
  for (const n of [
    'desk',
    'judges',
    'door',
    'box',
    'bed',
    'airbag',
    'candle',
    'bear',
    'bull',
    'whale',
    'cart',
    'dasher',
  ])
    assert.ok(seen.has(n), `no ${n} on any level`);
});
test('a table that has been knocked over lies beyond where it stood', () => {
  const t = track(),
    d = t.course.startups!.desks[0],
    L = new Land(t),
    at = (time: number) => L.boxes(d.s, time, { i: DESK, t: 5 }).find((q) => q.d === d.d)!;
  assert.equal(at(4.9).s, d.s);
  assert.ok(at(6).s > d.s + 1 && at(6).h < d.h);
});
test('a mattress throws you back up, the road does not', () => {
  const t = track(),
    b = t.course.startups!.bed!,
    up = (s: number, h: number) => {
      const w = fall(t, s, b.d, 9, 77);
      let low = 9,
        best = 0;
      for (let k = 0; k < 2; k += 1 / 60) {
        const m = middle(t, w.seek(5 + k), 'hips', [0, 0.98, 0]);
        // From the first touch on: how far back up from the lowest point so far.
        if (m.h - h < 0.4 || low < 0.4) {
          low = Math.min(low, m.h - h);
          best = Math.max(best, m.h - h - low);
        }
      }
      return best;
    };
  const bed = up(b.s - 4, b.h),
    road = up(b.s + b.len + 14, 0);
  assert.ok(bed > road + 0.4, `${bed.toFixed(2)} m off the bed, ${road.toFixed(2)} m off the road`);
});
