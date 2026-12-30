// The picture may only get worse for a machine that really is too slow, and it must always come back.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
const box = new Map<string, string>();
let touch = false;
Object.assign(globalThis, {
  devicePixelRatio: 2,
  location: { search: '' },
  matchMedia: () => ({ matches: touch }),
  localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v) },
});
const { Quality } = await import('../src/quality.ts');
type Q = InstanceType<typeof Quality>;
beforeEach(() => {
  box.clear();
  touch = false;
  Object.assign(globalThis, { devicePixelRatio: 2 });
});
function phone(gpu = 'Apple GPU') {
  touch = true;
  Object.assign(globalThis, { devicePixelRatio: 3 });
  return new Quality(gpu);
}
/** A screen that shows a frame every `beat` ms at best, and a machine that needs `work(q)` ms for one. */
function play(q: Q, seconds: number, beat: number, work: (q: Q) => number, probe = true) {
  let low = 9;
  for (let t = 0; t < seconds * 1000;) {
    const w = work(q),
      raw = Math.ceil(w / beat - 1e-6) * beat;
    if (probe && q.curious) q.load(w);
    q.frame(raw);
    low = Math.min(low, q.tier + q.scale / 10);
    t += raw;
  }
  return low;
}
const HZ = 1000 / 60,
  cost = (full: number) => (q: Q) => (full * (0.25 + 0.75 * (q.scale / q.max) ** 2) * [0.3, 0.7, 1][q.tier]) as number;
test('a browser that saves battery at 30 frames a second costs no detail', () => {
  const q = new Quality('Apple M2'),
    low = play(q, 60, 2 * HZ, cost(6));
  assert.equal(low, 2 + q.max / 10);
});
test('nor when the chip dawdles because it has so little to do', () => {
  const q = new Quality('Apple M2');
  play(q, 60, 2 * HZ, cost(22));
  assert.equal(q.tier, 2);
  assert.equal(q.scale, q.max);
});
test('without a way to time the work, a capped browser still gets its picture back', () => {
  const q = new Quality('Apple M2');
  play(q, 25, 2 * HZ, cost(6), false);
  assert.equal(q.tier, 2);
  assert.equal(q.scale, q.max);
  assert.ok(!box.has('hb-quality'), 'a setting that never ran well is not remembered');
});
test('after a busy spell everything comes back, detail only while nobody rides', () => {
  const q = new Quality('Apple M2');
  play(q, 15, HZ, (p) => 4 * cost(12)(p));
  assert.ok(q.tier < 2 && q.scale < q.max, `${q.tier} ${q.scale}`);
  play(q, 60, HZ, cost(6));
  assert.equal(q.scale, q.max);
  const tier = q.tier;
  assert.ok(tier < 2, 'not in the middle of a ride');
  q.calm = true;
  play(q, 130, HZ, cost(6));
  assert.equal(q.tier, 2);
  const kept = JSON.parse(box.get('hb-quality')!);
  assert.deepEqual([kept.scale, kept.tier], [q.max, 2]);
});
test('a slow laptop settles on something smooth and stays there', () => {
  const q = new Quality('Intel HD Graphics 6000');
  q.calm = true;
  play(q, 60, HZ, cost(34));
  let late = 0,
    n = 0;
  for (let i = 0; i < 60 * 120; i++) {
    const w = cost(34)(q),
      raw = Math.ceil(w / HZ - 1e-6) * HZ;
    if (q.curious) q.load(w);
    q.frame(raw);
    n++;
    if (raw > 20) late++;
  }
  assert.ok(late / n < 0.05, `${late} of ${n} late at ${q.scale}x, detail ${q.tier}`);
});
test('a low setting saved by an older version is forgotten', () => {
  box.set('hb-quality', JSON.stringify({ scale: 0.7, tier: 0 }));
  assert.equal(new Quality('Apple M2').tier, 2);
});
test('a game stuck on low detail recovers at the title, even on a screen that keeps the chip fairly busy', () => {
  box.set('hb-quality', JSON.stringify({ v: 2, scale: 0.7, tier: 0 }));
  const q = new Quality('Apple M2');
  q.calm = true;
  play(q, 45, HZ, cost(15.5));
  assert.equal(q.tier, 2);
  assert.equal(q.scale, q.max);
});
test('trying more detail on a laptop that cannot take it is undone at once, and rarely repeated', () => {
  const q = new Quality('Intel HD Graphics 6000'),
    tiers: number[] = [];
  q.onTier = (t) => tiers.push(t);
  q.calm = true;
  play(q, 600, HZ, (p) => (p.tier === 2 ? 40 : 11));
  assert.equal(q.tier, 1);
  assert.equal(q.scale, q.max);
  assert.ok(tiers.length <= 12, `${tiers.length} changes in ten minutes`);
});

test('a GPU without floating point render targets stays on direct rendering', () => {
  const q = new Quality('low power', false);
  q.calm = true;
  play(q, 40, HZ, cost(6));
  assert.equal(q.tier, 0);
  assert.equal(q.scale, q.max);
});

test('two isolated stalls followed by smooth frames do not reduce resolution', () => {
  const q = new Quality('Laptop');
  q.frame(190);
  q.frame(190);
  play(q, 1, HZ, cost(9), false);
  assert.equal(q.scale, q.max);
  assert.equal(q.tier, 2);
});

test('the title stays awake long enough to retry a saved tier when the GPU has headroom', () => {
  box.set('hb-quality', JSON.stringify({ v: 2, scale: 1.75, tier: 1 }));
  const q = new Quality('Laptop');
  q.calm = true;
  let t = 0;
  while (t < 700 || q.unsure) {
    assert.ok(t < 5100);
    q.frame(HZ);
    if (q.curious) q.load(6);
    t += HZ;
  }
  assert.equal(q.tier, 2);
  assert.equal(JSON.parse(box.get('hb-quality')!).tier, 2);
});

test('a good phone starts sharp and climbs to its best', () => {
  const q = phone();
  assert.deepEqual([q.scale, q.tier], [2, 2]);
  play(q, 30, HZ, cost(8));
  assert.deepEqual([q.scale, q.tier], [2.5, 2]);
});
test('a phone short of pixels gives up some, never so many that the street turns to mush', () => {
  const q = phone();
  let least = 9;
  q.onScale = (s) => (least = Math.min(least, s));
  play(q, 60, HZ, (p) => 4 + 4.4 * p.scale ** 2);
  assert.equal(q.tier, 2);
  assert.ok(least >= 1.25 && q.scale < 2, `${least} ${q.scale}`);
});
test('when fewer pixels do not help a phone, it gives up detail and stays sharp', () => {
  const q = phone();
  play(q, 60, HZ, (p) => [9, 14, 24][p.tier]);
  assert.equal(q.tier, 1);
  assert.ok(q.scale >= 2, `${q.scale}`);
});
test('a phone saving battery at 30 frames a second keeps its picture', () => {
  const q = phone();
  play(q, 60, 2 * HZ, cost(12));
  assert.equal(q.tier, 2);
  assert.ok(q.scale >= 2, `${q.scale}`);
});
test('a weak phone still settles on something smooth', () => {
  const q = phone('Adreno (TM) 506');
  play(q, 60, HZ, cost(60));
  let late = 0;
  for (let i = 0; i < 3600; i++) {
    const w = cost(60)(q),
      raw = Math.ceil(w / HZ - 1e-6) * HZ;
    if (q.curious) q.load(w);
    q.frame(raw);
    if (raw > 20) late++;
  }
  assert.ok(late / 3600 < 0.05, `${late} late at ${q.scale}x, detail ${q.tier}`);
});
test('a blurry setting an earlier version left on a phone is forgotten, a new one is kept', () => {
  box.set('hb-quality', JSON.stringify({ v: 2, scale: 0.66, tier: 1 }));
  assert.deepEqual([phone().scale, phone().tier], [2, 2]);
  box.set('hb-quality', JSON.stringify({ v: 3, scale: 1.5, tier: 1 }));
  assert.deepEqual([phone().scale, phone().tier], [1.5, 1]);
});
