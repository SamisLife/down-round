// The startup hill: every set piece works, nothing traps you.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Sim, type Input, type SimEvent } from '../shared/physics.ts';
import { drive } from '../shared/bot.ts';
import { coinAt } from '../shared/course.ts';
import { decodeGhost, encodeGhost } from '../shared/ghost.ts';
import { checkRun } from '../shared/validate.ts';
import { ride, track } from './helpers.ts';
const t = track('20th'),
  S = t.course.startups!,
  M = t.hill.meta;
const go = (key: (s: Sim, i: Input) => Input) => {
  const s = new Sim(t),
    seen = new Set<SimEvent>(),
    names: string[] = [];
  while (!s.finished && s.t < 200) {
    s.step(key(s, drive(s)));
    s.events.forEach((e) => seen.add(e));
    names.push(...s.styles.map((q) => q.name));
  }
  return { s, seen, names };
};

test('20th Street drops from Potrero Hill to the bay, and every piece is on it in batch order', () => {
  assert.ok(Math.abs(t.at(t.start).y - 54.5) < 2 && t.at(t.finish).y < 6);
  const at = S.signs.map((q) => q.s);
  assert.deepEqual(
    at,
    [...at].sort((a, b) => a - b),
  );
  assert.deepEqual(
    S.signs.map((q) => q.name),
    ['Reddit', 'Dropbox', 'Airbnb', 'Coinbase', 'DoorDash'],
  );
  assert.ok(t.finish > M.hall![0] && t.finish < M.hall![1]);
});
test('the bot rides it cleanly and hits every jump', () => {
  const { s, seen, names } = go((_, i) => i);
  assert.equal(s.crashes, 0);
  assert.ok(s.finished > 40 && s.finished < 55);
  for (const e of ['bounce', 'fund', 'demo', 'finish'] as const) assert.ok(seen.has(e), e);
  for (const n of ['Upvoted', 'Cleared Dropbox', 'Demo Day'])
    assert.ok(
      names.some((q) => q.includes(n)),
      n,
    );
  assert.ok(s.judged >= 3 && s.judged <= 10);
});
test('tricks please the investors more', () => {
  const plain = go((_, i) => i).s,
    flips = go((s, i) => (s.air && s.airTime > 0.05 && s.airTime < 0.6 ? { ...i, brake: true, steer: 1 } : i)).s;
  assert.ok(flips.judged > plain.judged, `${plain.judged} ${flips.judged}`);
  assert.ok(flips.score > plain.score * 1.8);
});
test('too slow for the box means landing in it, and you still get out', () => {
  const { s, seen } = go((s, i) =>
    s.loc.s > S.box!.s - 45 && s.loc.s < S.box!.s ? { ...i, tuck: false, brake: s.v > 4.5 } : i,
  );
  assert.ok(seen.has('boxed') && s.boxed && s.finished > 0);
});
test('the downvote slows you', () => {
  const run = (d: number) => {
      const s = new Sim(t),
        p = t.point(S.down!.s - 12, d),
        a = t.at(S.down!.s);
      s.x = p.x;
      s.y = p.y;
      s.z = p.z;
      s.loc = t.locateGlobal(p.x, p.z);
      s.travel = s.yaw = Math.atan2(a.tz, a.tx);
      s.v = 12;
      while (s.loc.s < S.down!.s + S.down!.len - 0.3) s.step({ steer: 0, tuck: false, brake: false });
      return s.v;
    },
    slow = run(S.down!.d);
  assert.ok(slow < 8, `${slow}`);
});
test('coins always come back down', () => {
  for (const c of S.coins)
    for (let q = 0; q < 12; q += 0.05) {
      const h = coinAt(c, q);
      assert.ok(h >= 0 && h < 4.3);
    }
});
test('random keys: never off the street, never a teleport, always a finish', () => {
  let seed = 23;
  const r = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let run = 0; run < 14; run++) {
    const s = new Sim(t);
    let k: Input = { steer: 0, tuck: false, brake: false };
    let n = 0;
    for (; n < 60 * 380 && !s.finished; n++) {
      if (n % 20 === 0) k = { steer: Math.round(r() * 2 - 1), tuck: r() < 0.4, brake: r() < 0.12, hop: r() < 0.1 };
      const x = s.x,
        y = s.y,
        z = s.z;
      s.step(k);
      assert.ok(Math.hypot(s.x - x, s.z - z) < 0.75, `jumped ${Math.hypot(s.x - x, s.z - z)} at ${s.loc.s}`);
      assert.ok(Math.abs(s.y - y) < 1.3, `up ${s.y - y} at ${s.loc.s}`);
      assert.ok(Math.abs(s.loc.d) < t.edge(s.loc.s) + 0.05, `off at ${s.loc.s}`);
    }
    assert.ok(s.finished, `stuck at ${s.loc.s}`);
  }
});
test('nowhere can trap a rider', () => {
  for (let s0 = 62; s0 < t.finish - 4; s0 += 6)
    for (let d = -8; d <= 8; d += 2) {
      if (Math.abs(d) > t.edge(s0) - 0.4) continue;
      const s = new Sim(t),
        p = t.point(s0, d),
        a = t.at(s0);
      s.x = p.x;
      s.y = p.y;
      s.z = p.z;
      s.travel = s.yaw = Math.atan2(a.tz, a.tx);
      s.loc = t.locateGlobal(p.x, p.z);
      s.v = 3;
      let far = 0;
      for (let n = 0; n < 60 * 16; n++) {
        s.step(drive(s));
        far = Math.max(far, s.loc.s);
        if (far > s0 + 14 || s.finished) break;
      }
      assert.ok(far > s0 + 14 || s.finished, `stuck from s ${s0} d ${d} at ${s.loc.s.toFixed(1)}`);
    }
});
test('its ghosts are checked against this street', () => {
  const g = ride(t).ghost,
    b = decodeGhost(encodeGhost(g));
  assert.equal(checkRun(t, b), null);
  const p = decodeGhost(new Uint8Array(readFileSync(new URL('../public/data/20th.ghost', import.meta.url))));
  assert.equal(checkRun(t, p), null);
});
test('a valuation reads like one', async () => {
  Object.assign(globalThis, { location: { pathname: '/' } });
  const { email, money, stage, worth } = await import('../src/place.ts');
  assert.deepEqual([5e5, 2.34e6, 1e7, 5.72e8, 1e9, 1.25e10, 2e12].map(money), [
    '$500K',
    '$2.3M',
    '$10M',
    '$572M',
    '$1.0B',
    '$12.5B',
    '$2.0T',
  ]);
  assert.equal(worth(-5), 5e5);
  assert.equal(worth(600) / worth(0), 2);
  assert.equal(stage(worth(3160)), 'Ramen Profitable');
  assert.equal(stage(worth(6850)), 'Unicorn');
  assert.equal(stage(worth(10000)), 'Decacorn');
  const y = { time: 50, score: 7000, value: worth(7000), bumps: 0, chain: 3, top: 20, got: new Map() };
  assert.match(
    email(1, 'Sam', y, { judged: 9, boxed: false, knocks: 0, right: 0, asked: 0, peak: 0 }).subject,
    /Congratulations/,
  );
  assert.match(
    email(
      1,
      'Sam',
      { ...y, value: worth(900) },
      { judged: 0, boxed: true, knocks: 0, right: 0, asked: 0, peak: 0 },
    ).body.join(' '),
    /cardboard box/,
  );
});

test('an IPO has a believable share price, however wild the ride', async () => {
  Object.assign(globalThis, { location: { pathname: '/' } });
  const { listing, money, worth } = await import('../src/place.ts');
  let was = 0;
  for (let score = 0; score <= 24000; score += 100) {
    const v = worth(score),
      { price } = listing(v),
      p = Number(price.slice(1));
    assert.ok(v > was, 'more points are always worth more');
    was = v;
    assert.ok(p >= 1 && p < 500, `${price} at ${money(v)}`);
  }
  assert.equal(listing(1e9).price, '$20.00');
  assert.equal(listing(1e9).shares, '50 million');
  assert.ok(worth(17500) < 1e12);
  // Two friends who rode about as well end a match in the same league: this was $14784T against $95.7T.
  assert.ok(worth(118000 / 3) < 2e12 && worth(118000 / 3) / worth(85000 / 3) < 3);
  assert.ok(Math.abs(worth(8600) / worth(8560) - 1) < 0.05, 'no jump where the doubling stops');
  // Old records in new money: the same ride is worth the same as today.
  const { revalued } = await import('../shared/money.ts');
  for (const score of [500, 8000, 12000, 30000]) {
    const v = 5e5 * 2 ** (score / 600),
      then = v <= 1e10 ? v : 1e10 * (v / 1e10) ** 0.4;
    assert.ok(Math.abs(revalued(then) / worth(score) - 1) < 1e-6, String(score));
  }
});
