// The two partners on 20th Street: solid, fair, always two different people, and never a reason a run cannot be finished.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim, type Input } from '../shared/physics.ts';
import { drive } from '../shared/bot.ts';
import { Pack } from '../shared/pack.ts';
import { track } from './helpers.ts';
const t = track('20th'),
  idle: Input = { steer: 0, tuck: false, brake: false };
const rng = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
/** Two riders on an open stretch, `ds` ahead and `dd` to the right of you, at these speeds and headings. */
function pair(ds: number, dd: number, you: [number, number], them: [number, number]) {
  const put = (s0: number, d: number, [v, turn]: [number, number]) => {
    const s = new Sim(t),
      p = t.point(s0, d),
      a = t.at(s0);
    s.x = p.x;
    s.y = p.y;
    s.z = p.z;
    s.loc = t.locateGlobal(p.x, p.z);
    s.travel = s.yaw = Math.atan2(a.tz, a.tx) + turn;
    s.v = v;
    return s;
  };
  const a = put(395, 0, you),
    b = put(395 + ds, dd, them);
  let knocks = 0;
  for (let i = 0; i < 90 && !a.crash; i++) {
    a.step(idle);
    b.step(idle);
    a.meet(b, 9, 0);
    if (a.events.includes('knock')) knocks++;
  }
  return { a, b, knocks };
}
test('a brush moves both riders, and both stay up', () => {
  const { a, b, knocks } = pair(0, 1.1, [12, 0.13], [12, 0]);
  assert.ok(knocks > 0);
  assert.equal(a.crashes + b.crashes, 0);
  assert.equal(a.felledBy, -1);
  assert.ok(b.loc.d > 1.15, `they were pushed: ${b.loc.d}`);
  assert.ok(a.loc.d < b.loc.d);
});
test('a hard hit puts both on the road, and says whose doing it was', () => {
  const { a, b } = pair(6, 0, [18, 0], [9, 0]);
  assert.equal(a.crashes, 1);
  assert.equal(b.crashes, 1);
  assert.equal(a.felledBy, 0);
});
test('being ridden into never costs you the run', () => {
  const { a, b } = pair(-6, 0, [9, 0], [18, 0]);
  assert.equal(a.crashes, 0);
  assert.equal(a.felledBy, -1);
  assert.equal(b.crashes, 1);
  const side = pair(0, 1.6, [12, 0], [12, -0.5]).a;
  assert.equal(side.crashes, 0);
});
test('they pass through each other only when told to', () => {
  const p = new Pack(t, rng(5)),
    you = new Sim(t);
  p.quiet = true;
  p.riders[0].x = you.x + 0.2;
  p.riders[0].z = you.z;
  p.riders[0].loc = t.locateGlobal(p.riders[0].x, you.z);
  you.step(idle);
  p.step(you);
  assert.ok(!you.events.includes('knock'));
});
test('the pack stays with a slow rider and a fast one, never stuck, off the street or teleporting', () => {
  for (const tuck of [true, false])
    for (let run = 1; run < 7; run++) {
      const you = new Sim(t, 0),
        p = new Pack(t, rng(run * 977));
      p.quiet = true;
      let seen = 0,
        n = 0;
      for (; n < 60 * 120 && !you.finished; n++) {
        const k = drive(you),
          was = p.riders.map((r) => [r.x, r.z]);
        if (!tuck) {
          k.tuck = false;
          k.brake = you.v > 9;
        }
        you.step(k);
        p.step(you);
        p.riders.forEach((r, i) => {
          assert.ok(Math.hypot(r.x - was[i][0], r.z - was[i][1]) < 0.75, 'jumped');
          assert.ok(Math.abs(r.loc.d) < t.edge(r.loc.s) + 0.05, 'off the street');
        });
        if (p.riders.some((r) => Math.abs(r.loc.s - you.loc.s) < 40)) seen++;
      }
      assert.ok(you.finished > 0);
      assert.ok(seen / n > 0.8, `in sight ${seen / n}`);
    }
});
test('someone who looks where they are going gets past them most of the time', () => {
  let lost = 0;
  for (let run = 1; run <= 40; run++) {
    const you = new Sim(t),
      p = new Pack(t, rng(run * 7919));
    while (!you.finished && you.t < 150) {
      you.step(
        drive(you, undefined, {
          lane: 0,
          near: p.riders
            .filter((r) => !r.crash && Math.abs(r.loc.s - you.loc.s) < 30)
            .map((r) => ({ s: r.loc.s, d: r.loc.d, v: r.v })),
        }),
      );
      p.step(you);
      if (you.events.includes('crash') && you.felledBy >= 0) {
        lost++;
        break;
      }
    }
  }
  assert.ok(lost < 14, `lost ${lost} of 40`);
});
test('two different partners each time, and every one of them turns up', async () => {
  Object.assign(globalThis, { location: { pathname: '/' } });
  const { PARTNERS, draw } = await import('../src/partners.ts'),
    seen = new Set<string>(),
    r = rng(3);
  for (let i = 0; i < 400; i++) {
    const [a, b] = draw(r);
    assert.notEqual(a.id, b.id);
    seen.add(a.id).add(b.id);
  }
  assert.equal(seen.size, PARTNERS.length);
  assert.equal(new Set(PARTNERS.map((p) => p.bike)).size, PARTNERS.length);
  const [c, d] = draw(r, [PARTNERS[0], PARTNERS[1]]);
  assert.ok(![c, d].includes(PARTNERS[0]) && ![c, d].includes(PARTNERS[1]));
});
test('the emails: who, why and how much', async () => {
  const { email, rejection } = await import('../src/place.ts'),
    y = { time: 47.51, score: 7000, value: 1.625e9, bumps: 0, chain: 3, top: 20, got: new Map() },
    yes = email(1, 'Sam', y, { judged: 9, boxed: false, knocks: 0, right: 0, asked: 0, peak: 0 });
  assert.equal(yes.mood, 'happy');
  assert.match(yes.body.join(' '), /\$1\.6B/);
  assert.match(
    email(1, 'Sam', y, { judged: 9, boxed: false, knocks: 2, right: 0, asked: 0, peak: 0 }).body.join(' '),
    /networking/,
  );
  for (const pick of [0, 0.5, 0.99, 1]) {
    const no = rejection('Sam', 'partner', { value: 1.6e7, mph: 31 }, pick);
    assert.equal(no.mood, 'angry');
    assert.equal(no.body[0], 'Hi Sam,');
    assert.match(no.body.at(-1)!, /reapply/);
  }
});
test('every way to fall off has its own email, and they all read well', async () => {
  const { rejection, fall } = await import('../src/place.ts'),
    kinds = [
      'partner',
      'dasher',
      'car',
      'wall',
      'railing',
      'office',
      'pole',
      'tree',
      'desk',
      'coin',
      'investors',
      'landing',
      'cart',
      'whale',
      'answer',
    ] as const,
    seen = new Set<string>(),
    subjects = new Set<string>();
  for (const why of kinds) {
    for (let pick = 0; pick < 1; pick += 0.1) {
      const m = rejection('Sam', why, { value: 1.6e7, mph: 31 }, pick);
      subjects.add(m.subject);
      assert.equal(m.body.length, 4);
      for (const p of m.body) assert.ok(!/—|undefined|NaN/.test(p), p);
      seen.add(m.body[1]);
    }
    assert.ok(why === 'partner' || fall(why).pop);
  }
  assert.equal(subjects.size, kinds.length);
  assert.ok(seen.size >= 37, `${seen.size} letters`);
});

/** You at 395 m, a friend beside you who is only news from another page. `vd`: how fast you come across. */
const friends = (vd: number, t = 10) => {
  const s = new Sim(t0()),
    p = s.track.point(395, 0),
    a = s.track.at(395);
  Object.assign(s, { x: p.x, y: p.y, z: p.z, v: 12, t, match: true, score: 5000 });
  s.loc = s.track.locateGlobal(p.x, p.z);
  s.travel = s.yaw = Math.atan2(a.tz, a.tx) + Math.asin(vd / 12);
  return s;
};
const t0 = () => track('20th'),
  beside = (s: Sim, d: number, vd = 0, ds = 0, vs = 12) => ({ s: s.loc.s + ds, d: s.loc.d + d, y: s.y, vs, vd });
test('friends push each other: a brush moves you, a hard one puts whoever is pushed on the road', () => {
  const soft = friends(1.5),
    told = soft.brush(beside(soft, 0.6), 3)!;
  assert.ok(told.vd > 0.5 && !told.fall, 'they go the way they were pushed');
  const them = friends(0);
  them.push(told, 1);
  assert.equal(them.crashes, 0);
  assert.ok(them.events.includes('knock'));

  const hard = friends(3.5),
    word = hard.brush(beside(hard, 0.6), 3)!;
  assert.ok(word.fall);
  assert.equal(hard.crashes, 0, 'whoever pushes stays up');
  const down = friends(0);
  down.push(word, 1);
  assert.deepEqual([down.crashes, down.why, down.felledBy], [1, 'friend', 1]);

  const start = friends(0, 2);
  start.push(word, 1);
  assert.equal(start.crashes, 0, 'nobody goes down while everyone is still side by side');
  const behind = friends(0),
    into = behind.brush(beside(behind, 0, 0, 1.6, 5), 3)!;
  assert.equal(behind.crashes, 1, 'riding into the back of somebody is your own fall');
  assert.ok(!into.fall && into.vs > 0, 'and gives them a shove down the hill');
  assert.equal(friends(3).brush(beside(friends(3), 2), 3), null);
});
test('pushed into a car, it was still their doing, and right after a fall nobody can push you off again', () => {
  const s = friends(0);
  s.push({ vs: 0, vd: 1.2, into: 1, fall: false }, 4);
  (s as unknown as { wipeout: (w: string) => void }).wipeout('car');
  assert.equal(s.felledBy, 4);
  const again = friends(0);
  again.push({ vs: 0, vd: 3, into: 4, fall: true }, 4);
  while (again.crash) again.step(idle);
  for (let i = 0; i < 100; i++) again.step(idle);
  assert.equal(again.crashes, 1);
  again.push({ vs: 0, vd: 2, into: 4, fall: true }, 4);
  assert.equal(again.crashes, 1);
});
test('in a match you ride on from where your body came to rest', () => {
  const s = friends(0);
  (s as unknown as { wipeout: (w: string) => void }).wipeout('car');
  const at = s.loc.s;
  s.body = at + 9;
  let most = 0;
  while (s.crash) {
    const was = [s.x, s.z];
    s.step(idle);
    most = Math.max(most, Math.hypot(s.x - was[0], s.z - was[1]));
  }
  assert.ok(Math.abs(s.loc.s - at - 9) < 1.5, `${s.loc.s - at}`);
  assert.ok(most < 1.1, `never more than a stride at a time: ${most}`);
});
