import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LEVELS,
  NEWS,
  PLAIN,
  board,
  course,
  dice,
  levelOf,
  modeOf,
  MODES,
  newsOf,
  popAt,
  type Level,
  type Mode,
  type News,
} from '../shared/course.ts';
import { QUESTIONS, STRIKES } from '../shared/questions.ts';
import { careful } from './careful.ts';
import { Sim } from '../shared/physics.ts';
import { drive } from '../shared/bot.ts';
import { Pack } from '../shared/pack.ts';
import { Chasers } from '../shared/investors.ts';
import { BAD, GOOD } from '../shared/terms.ts';
import { Track } from '../shared/track.ts';
import { checkRun } from '../shared/validate.ts';
import { ride, track } from './helpers.ts';

const base = track(),
  at = (level: Level, news: News = '', seed = 1) => {
    const t = new Track(base.hill, { level, news, seed });
    return t;
  };
/** Ride with the bot, aiming for one door at each question: k of the doors, or the right one. */
const interview = (t: Track, choose: (g: { right: number; doors: number[] }, i: number) => number) => {
  const s = new Sim(t);
  s.final = true;
  const G = t.course.startups!.gates;
  t.course.line = t.course.line.map((p) => p);
  for (let n = 0; n < 60 * 120 && !s.finished && !s.crash; n++) {
    const g = G[s.answers.length],
      i = drive(s);
    if (g && g.s - s.loc.s < 60) {
      const to = g.doors[choose(g, s.answers.length)],
        a = Math.atan2(s.loc.tz, s.loc.tx);
      i.steer = Math.max(
        -1,
        Math.min(1, ((to - s.loc.d) / Math.max(5, (g.s - s.loc.s) * 0.45) - Math.sin(s.travel - a)) * 5),
      );
      i.brake = s.v > 13;
      i.tuck = false;
    }
    s.step(i);
  }
  return s;
};

test('level 1 is the street as it was, under the leaderboard name it had', () => {
  assert.deepEqual(course(base.hill.meta), course(base.hill.meta, PLAIN));
  assert.equal(board(1), '20th');
  assert.deepEqual(
    LEVELS.map((l) => levelOf(board(l))),
    LEVELS,
  );
  assert.equal(levelOf('nonsense'), 1);
  for (const m of MODES) for (const l of LEVELS) assert.deepEqual([levelOf(board(l, m)), modeOf(board(l, m))], [l, m]);
  assert.equal(new Set(LEVELS.flatMap((l) => MODES.map((m) => board(l, m)))).size, 15);
  const a = ride(base).ghost,
    t = at(1);
  t.set({ level: 3, news: 'winter', seed: 5 });
  t.set(PLAIN);
  assert.deepEqual(ride(t).ghost.time, a.time, 'going there and back changes nothing');
});
test('every level and headline can be ridden down, and the server accepts the run', () => {
  for (const level of LEVELS)
    for (const news of NEWS) {
      const t = at(level, news, 9);
      let ok = false;
      for (const o of [
        {},
        ...[7, 7.3, 7.6, 7.9].flatMap((grip) =>
          [0.44, 0.48, 0.52].flatMap((look) => [true, false].map((tuck) => ({ grip, look, tuck }))),
        ),
      ]) {
        const s = new Sim(t);
        s.final = true;
        for (let n = 0; n < 60 * 120 && !s.finished && !s.crash; n++)
          s.step(drive(s, Object.keys(o).length ? (o as never) : undefined));
        if (s.finished) {
          ok = true;
          break;
        }
      }
      assert.ok(ok, `level ${level} ${news || 'plain'}`);
    }
  for (const l of [2, 3, 4, 5] as Level[]) {
    const r = ride(at(l));
    assert.equal(checkRun(at(l), r.ghost), null);
    if (l < 5)
      assert.equal(
        checkRun(base, r.ghost),
        null,
        'headlines and levels do not change the road itself',
      ); /* level 5 ends sooner, at the end of the airbag */
    else assert.ok(at(l).finish < base.finish);
  }
});
test('seven questions, one right door each, and never the same interview twice', () => {
  const seen = new Set<string>();
  for (let seed = 0; seed < 60; seed++) {
    const G = course(base.hill.meta, { level: 2, news: '', seed }).startups!.gates;
    assert.equal(G.length, 7);
    assert.equal(new Set(G.map((g) => g.q)).size, 7);
    for (const g of G) {
      assert.equal(g.order.length, g.doors.length);
      assert.equal(g.order[g.right], 0);
      assert.equal(new Set(g.order).size, g.doors.length);
      assert.equal(g.order.filter((q) => q === 0).length, 1);
    }
    seen.add(G.map((g) => `${g.q}.${g.right}`).join());
  }
  assert.ok(seen.size > 58);
  for (const q of QUESTIONS) {
    assert.equal(q.say.length, 3);
    for (const s of [q.ask, ...q.say]) {
      assert.ok(s.length <= 30, s);
      assert.ok(!/—/.test(s));
    }
  }
});
test('right answers pay, wrong ones cost speed, and the third one ends it', () => {
  const good = interview(at(2, '', 1), (g) => g.right);
  assert.ok(good.finished);
  assert.deepEqual(
    good.answers.map((a) => a.ok),
    Array(7).fill(true),
  );
  const bad = interview(at(2, '', 1), (g) => (g.right + 1) % g.doors.length);
  assert.equal(bad.why, 'answer');
  assert.equal(bad.wrong, STRIKES);
  assert.equal(bad.finished, 0);
  assert.equal(bad.answers.length, 3);
  const two = interview(at(2, '', 1), (g, i) => (i < 2 ? (g.right + 1) % g.doors.length : g.right));
  assert.equal(two.wrong, 2);
  assert.ok(two.finished > good.finished + 1, 'two wrong answers cost time');
  assert.ok(two.score < good.score);
});
test('Dashers keep away from the doors at any sensible speed', () => {
  for (const news of ['', 'rush'] as News[]) {
    const t = at(2, news);
    for (const g of t.course.startups!.gates.filter((q) => q.s > 430 && q.s < 730))
      for (let v = 15; v <= 19; v += 0.5) {
        const time = 4 + (g.s - t.start) / v;
        for (const c of t.moving)
          if (c.v > 0)
            assert.ok(
              Math.abs(t.carAt(c, time) - g.s) > 5,
              `${news} gate ${g.s} at ${time.toFixed(0)} s: Dasher ${c.s0} at ${t.carAt(c, time).toFixed(0)}`,
            );
      }
  }
});
test('partners ride along on every level without knocking you off', () => {
  for (const level of LEVELS)
    for (let run = 0; run < 6; run++) {
      const r = dice(run + 40),
        t = at(level, '', run),
        s = new Sim(t),
        p = new Pack(t, r);
      s.final = true;
      for (let n = 0; n < 60 * 80 && !s.finished && !s.crash; n++) {
        s.step(drive(s));
        p.step(s);
      }
      if (level > 1) assert.notEqual(s.why, 'partner', `level ${level} run ${run} at ${s.loc.s.toFixed(0)}`);
    }
});
test('headlines: rush doubles the Dashers, winter is slippery and freezes the coins, the rest leave the road alone', () => {
  const n = (news: News) => at(1, news).moving.filter((c) => c.scooter).length;
  assert.equal(n('rush'), 2 * n(''));
  const w = course(base.hill.meta, { level: 1, news: 'winter', seed: 1 });
  assert.ok(w.grip < 1 && w.frozen);
  for (const q of ['ai', 'down'] as News[])
    assert.deepEqual(course(base.hill.meta, { level: 1, news: q, seed: 1 }), course(base.hill.meta));
  const got = new Map<News, number>();
  for (let i = 0; i < 4000; i++) got.set(newsOf(i), (got.get(newsOf(i)) ?? 0) + 1);
  assert.equal(got.size, NEWS.length);
  for (const k of got.values()) assert.ok(k > 650 && k < 950, `${k}`);
  for (let i = 0; i < 200; i++) assert.ok(popAt(i) >= 430 && popAt(i) <= 700);
});
test('the chat can be muted, and carts can be jumped', () => {
  const t = at(3),
    S = t.course.startups!;
  for (const m of S.mutes) assert.ok(m.s > S.chat![0] && m.s < S.chat![1]);
  const z = S.mutes[0],
    s = new Sim(t),
    a = t.at(z.s - 6),
    p = t.point(z.s - 6, z.d);
  Object.assign(s, { x: p.x, y: p.y, z: p.z, v: 13, travel: Math.atan2(a.tz, a.tx), yaw: Math.atan2(a.tz, a.tx) });
  s.loc = t.locateGlobal(p.x, p.z);
  let muted = 0;
  for (let i = 0; i < 90; i++) {
    s.step({ steer: 0, tuck: false, brake: false });
    if (s.events.includes('mute')) muted++;
  }
  assert.equal(muted, 1);
  const go = (hop: boolean) => {
    const c = t.moving[1],
      s = new Sim(t);
    s.final = true;
    const s1 = t.carAt(c, 0.6) - 12,
      q = t.point(s1, t.carD(c, 1.2)),
      b = t.at(s1);
    Object.assign(s, { x: q.x, y: q.y, z: q.z, v: 14, travel: Math.atan2(b.tz, b.tx), yaw: Math.atan2(b.tz, b.tx) });
    s.loc = t.locateGlobal(q.x, q.z);
    let up = false;
    for (let i = 0; i < 120 && !s.crash; i++) {
      const gap = t.carAt(c, s.t) - s.loc.s,
        k = hop && !up && gap < 6.5;
      if (k) up = true;
      s.step({
        steer: Math.max(
          -1,
          Math.min(1, (t.carD(c, s.t + 0.2) - s.loc.d) * 1.2 - Math.sin(s.travel - Math.atan2(s.loc.tz, s.loc.tx)) * 4),
        ),
        tuck: false,
        brake: false,
        hop: k,
      });
    }
    return s;
  };
  assert.equal(go(false).why, 'cart');
  assert.equal(go(true).crash, 0);
});
test('levels open one at a time, and an old best time on the first one counts', async () => {
  const m = new Map<string, string>();
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) },
  });
  const { me } = await import('../src/net.ts'),
    { goals } = await import('../src/goals.ts');
  assert.equal(me.level, 1);
  assert.equal(me.unlock(2), true);
  assert.equal(me.level, 2);
  assert.equal(me.unlock(2), false);
  me.unlock(3);
  assert.equal(me.level, 3);
  me.unlock(4);
  me.unlock(5);
  assert.equal(me.level, LEVELS.length);
  m.clear();
  m.set('hb-best-20th.2', 'x');
  assert.equal(me.level, 2, 'someone who rode the street before there were levels');
  assert.equal(me.news, null);
  const y = { time: 50, score: 0, value: 2e7, bumps: 0, chain: 0, top: 20, got: new Map([['Good answer', 7]]) };
  assert.deepEqual(goals.check(2, goals.open(2), y), []);
  assert.equal(goals.open(1)[0].text, 'Jump over a Dasher', 'each level has its own list');
  assert.equal(goals.open(3).length, 3);
  assert.equal(goals.open(4)[0].text, 'Backflip off the Stripe ramp');
});
test('three goals on each ride: ticked off as they happen, counted, and never used up', async () => {
  const m = new Map<string, string>();
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) },
  });
  const { goals } = await import('../src/goals.ts'),
    t = { time: 0, score: 0, value: 0, bumps: 0, chain: 0, top: 0, got: new Map<string, number>() },
    ids = (l: { id: string }[]) => l.map((q) => q.id);
  const one = goals.open(1),
    did = (...names: string[]) => names.forEach((q) => t.got.set(q, (t.got.get(q) ?? 0) + 1));
  assert.deepEqual(ids(one), ['leap', 'flip', 'overcar']);
  did('Dodged a Dasher', 'Over a cart', 'Cleared Dropbox');
  assert.deepEqual(goals.check(1, one, t), [], 'a cart is not a car, and dodging is not jumping');
  did('Sketchy Backflip + Over a Dasher');
  assert.deepEqual(ids(goals.check(1, one, t)), ['leap', 'flip']);
  assert.deepEqual(goals.check(1, one, t), [], 'paid once');
  assert.deepEqual(ids(goals.open(1)), ['overcar', 'spin', 'hopcar'], 'kept at once, also if the ride ends in a heap');
  // Two things that have to be in the same jump, and one that takes three.
  m.set(
    'hb-goals-20th',
    JSON.stringify(['demo', 'leap', 'flip', 'overcar', 'spin', 'hopcar', 'super', 'leapflip', 'shove']),
  );
  const next = goals.open(1);
  assert.deepEqual(ids(next), ['flipspin', 'leap3', 'roofspin']);
  did('360', 'Backflip', 'Over 2 Dashers');
  goals.check(1, next, t);
  assert.deepEqual(
    next.map((q) => q.done),
    [false, true, false],
  );
  did('Backflip + 360 + Upvoted');
  assert.deepEqual(ids(goals.check(1, next, t)), ['flipspin']);
  // Whoever has done them all gets them again.
  for (let i = 0; i < 60; i++) {
    const l = goals.open(2);
    assert.equal(l.length, 3);
    assert.equal(new Set(ids(l)).size, 3);
    t.got = new Map([
      ['Good answer', 7],
      ['Double backflip + 360 + Superman + Hockey stick growth', 1],
      ['Backflip + 360 + Live demo', 1],
      ['Backflip + 360 + Car hop + Over a Dasher', 1],
      ['Over a car', 1],
    ]);
    assert.equal(goals.check(2, l, t).length, 3);
  }
});
test('keep holding for a second backflip: always with air enough for it, never without', () => {
  let one = 0,
    two = 0;
  for (const level of LEVELS)
    for (const hop of [false, true]) {
      const s = new Sim(at(level));
      let from = 0,
        flying = false;
      while (!s.finished && s.t < 100) {
        const lip = s.track.course.ramps.some((r) => r.s + r.len > s.loc.s && r.s + r.len - s.loc.s < 1.2);
        if (s.launching || s.air) s.step({ steer: 0, tuck: false, brake: true, hop: hop && lip && !s.air });
        else s.step(drive(s));
        if (s.air && !flying) from = s.t;
        if (!s.air && flying && s.t - from > 0.8 && s.t - from < 1.9) {
          const long = s.t - from,
            got = s.styles.map((q) => q.name).join();
          assert.notEqual(s.why, 'landing', `level ${level}, ${long.toFixed(2)} s`);
          if (long > 1.5) assert.match(got, /Double backflip/, `level ${level}, ${long.toFixed(2)} s: ${got}`);
          if (long < 1.35) assert.doesNotMatch(got, /Double/, `level ${level}, ${long.toFixed(2)} s: ${got}`);
          if (/Double/.test(got)) two++;
          else if (/Backflip/.test(got)) one++;
        }
        flying = s.air;
      }
    }
  assert.ok(one > 8 && two > 8, `${one} single, ${two} double`);
});
test('a jump over a Dasher counts from any angle, and past it does not', () => {
  /** Take the bike through the air past the first Dasher, that far to the side, on a slanting line. */
  const over = (side: number, slant: number) => {
    const s = new Sim(at(1)),
      T = s.track,
      i = T.moving.findIndex((c) => c.scooter),
      c = T.moving[i],
      where = () => ({ s: T.carAt(c, s.t), d: T.carD(c, s.t) });
    while (s.t < 1) s.step({ steer: 0, tuck: false, brake: false });
    s.step({ steer: 0, tuck: false, brake: false, hop: true });
    assert.ok(s.air);
    const inner = s as unknown as { collide: () => void; leapt: Map<string, number> };
    for (let q = -2; q <= 2; q += 0.25) {
      const p = where();
      s.loc.s = p.s + q;
      s.loc.d = p.d + side + q * slant;
      s.y = T.at(s.loc.s).y + 1.6;
      inner.collide();
    }
    return [...inner.leapt].map((q) => q.join(' ')).join();
  };
  for (const side of [-0.9, -0.5, 0, 0.5, 0.9])
    for (const slant of [-0.5, 0, 0.5]) assert.equal(over(side, slant), 'Dasher 1', `${side} aside, slant ${slant}`);
  assert.equal(over(1.6, 0), '', 'past it is not over it');
});
test('no goal is met by just riding down: they are extras', async () => {
  const m = new Map<string, string>();
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) },
  });
  const { goals } = await import('../src/goals.ts');
  for (const level of LEVELS) {
    m.clear();
    const all = new Map<string, ReturnType<typeof goals.open>[number]>();
    for (let i = 0; i < 8; i++) {
      const l = goals.open(level);
      for (const q of l) all.set(q.id, q);
      m.set(
        `hb-goals-${board(level)}`,
        JSON.stringify([...(JSON.parse(m.get(`hb-goals-${board(level)}`) ?? '[]') as string[]), ...l.map((q) => q.id)]),
      );
    }
    assert.ok(all.size >= 11, `level ${level}: ${all.size}`);
    for (const seed of [1, 2, 3, 4]) {
      const sim = new Sim(new Track(base.hill, { level, news: '', seed })),
        got = new Map<string, number>();
      while (!sim.finished && !sim.crash && sim.t < 120) {
        sim.step(drive(sim));
        for (const q of sim.styles) got.set(q.name, (got.get(q.name) ?? 0) + 1);
      }
      const free = goals.check(
        level,
        [...all.values()].map((q) => ({ ...q, have: 0, done: false })),
        {
          time: 0,
          score: 0,
          value: 0,
          bumps: 0,
          chain: 0,
          top: 0,
          got,
        },
      );
      assert.deepEqual(
        free.map((q) => q.text).filter((q) => q !== 'Get all 7 questions right'), // the driver knows the answers
        [],
        `level ${level}, seed ${seed}`,
      );
    }
  }
});
test('a letter for every level, and a way on from it', async () => {
  const { email, PAPER } = await import('../src/place.ts'),
    y = { time: 47.51, score: 7000, value: 1.6e9, bumps: 0, chain: 3, top: 20, got: new Map() },
    r = { judged: 8, boxed: false, knocks: 0, right: 7, asked: 7, peak: 0 };
  const all = [
    email(1, 'Sam', y, { ...r, asked: 0 }),
    email(1, 'Sam', { ...y, value: 9e5 }, { ...r, asked: 0, boxed: true }),
    email(2, 'Sam', y, r),
    email(2, 'Sam', y, { ...r, right: 6 }),
    email(2, 'Sam', y, { ...r, right: 5 }),
    email(3, 'Sam', y, { ...r, asked: 0 }),
    email(1, 'Sam', { ...y, value: 3e7 }, { ...r, asked: 0, peak: 3e8 }),
  ];
  assert.deepEqual(
    all.map((m) => m.next?.level),
    [2, 2, 3, 3, 3, 4, 2],
  );
  assert.equal(all[2].subject, 'Congratulations, you’re in');
  assert.match(all[6].body.join(' '), /bubble popped/);
  assert.match(all[3].body.join(' '), /6 of 7 right/);
  for (const m of all) for (const p of [m.subject, ...m.body]) assert.ok(p && !/—|undefined|NaN/.test(p), p);
  for (const p of Object.values(PAPER)) for (const l of LEVELS) assert.ok(!/—/.test(p.head + p.sub(l)));
});

// ---------- level 4 ----------
test('term sheets: every row leaves a way through, no two hang in the same place twice, and the words fit', () => {
  const seen = new Set<string>();
  for (let seed = 0; seed < 60; seed++) {
    const c = course(base.hill.meta, { level: 4, news: '', seed }),
      S = c.startups!.sheets!,
      bad = S.filter((q) => !q.good);
    assert.ok(S.filter((q) => q.good).length >= 7);
    assert.ok(bad.length >= 7);
    for (const g of S) {
      assert.ok((g.good ? GOOD : BAD)[g.terms]);
      assert.ok(Math.abs(g.d) + g.sway < 5);
    }
    for (const g of S.filter((q) => q.good))
      for (const b of bad)
        if (Math.abs(g.s - b.s) < 6)
          assert.ok(Math.abs(g.d - b.d) - g.sway - b.sway > 1.9, `a red one beside the green one at ${g.s}`);
    for (const b of bad) {
      const near = bad.filter((q) => Math.abs(q.s - b.s) < 6).map((q) => q.d);
      assert.ok(
        Array.from({ length: 81 }, (_, i) => -4 + i / 10).some((d) => near.every((x) => Math.abs(x - d) > 1.4)),
        `no way past ${b.s}`,
      );
    }
    seen.add(S.map((q) => `${q.d}${q.terms}`).join());
  }
  assert.ok(seen.size > 58);
  for (const t of [...GOOD, ...BAD]) {
    assert.ok(t.big.length <= 8 && t.small.length <= 21 && t.pop.length <= 28, t.pop);
    assert.ok(!/—/.test(t.big + t.small + t.pop));
  }
});
test('a good signature pays, a bad one costs a third of the company, and the third bad one costs all of it', () => {
  const t = at(4),
    s = new Sim(t);
  s.final = true;
  for (let i = 0; i < 300; i++) s.step(drive(s));
  const v = s.v,
    pts = s.score;
  s.sign(true, 0);
  assert.ok(s.score > pts);
  assert.equal(s.own, 100);
  s.sign(false, 1);
  assert.equal(s.own, 70);
  assert.ok(s.v < v);
  s.sign(false, 2);
  assert.equal(s.own, 40);
  assert.equal(s.crash, 0);
  s.sign(false, 3);
  assert.equal(s.why, 'terms');
  assert.equal(s.own, 10);
  assert.equal(s.papers.length, 4);
  assert.ok(s.score >= 0);
});
test('a loose red sheet can be jumped, and a green one can be caught in the air', () => {
  const t = at(4),
    go = (good: boolean, hop: boolean) => {
      const q = t.course.startups!.sheets!.find((x) => x.good === good && x.s > 440)!,
        s = new Sim(t),
        a = t.at(q.s - 14),
        p = t.point(q.s - 14, q.d),
        yaw = Math.atan2(a.tz, a.tx);
      Object.assign(s, { x: p.x, y: p.y, z: p.z, v: 14, travel: yaw, yaw });
      s.loc = t.locateGlobal(p.x, p.z);
      let up = false;
      for (let i = 0; i < 90; i++) {
        const k = hop && !up && q.s - s.loc.s < 5;
        if (k) up = true;
        s.step({
          steer: Math.max(
            -1,
            Math.min(1, (q.d - s.loc.d) * 0.8 - Math.sin(s.travel - Math.atan2(s.loc.tz, s.loc.tx)) * 4),
          ),
          tuck: false,
          brake: false,
          hop: k,
        });
      }
      return s.papers.length;
    };
  assert.equal(go(false, false), 1);
  assert.equal(go(false, true), 0);
  assert.equal(go(true, true), 1);
});
/** Ride with two investors about. `dodge`: steer away from red, toward green. */
const chased = (seed: number, dodge: boolean) => {
  const t = at(4, '', seed + 1),
    s = new Sim(t),
    p = new Chasers(t, dice(seed + 7));
  s.final = true;
  let far = 0,
    all = 0;
  for (let n = 0; n < 60 * 90 && !s.finished && !s.crash; n++) {
    let to: number | undefined;
    const y = s.loc,
      tight = t.parked.some((c) => c.s > y.s - 4 && c.s < y.s + 42),
      lim = t.at(y.s).hw - (tight ? 3.1 : 1.1),
      L = (q: number) => Math.max(-lim, Math.min(lim, q));
    if (dodge)
      p.suits.forEach((q, i) => {
        if (q.phase !== 'pitch') return;
        const off = p.riders[i].loc.d - y.d;
        to = q.p!.good ? (to ?? L(p.riders[i].loc.d - Math.sign(off) * 1.5)) : L(y.d - Math.sign(off) * 2.6);
      });
    s.step(drive(s, undefined, to === undefined ? undefined : { lane: 0, to, near: [] }));
    p.step(s);
    for (const r of p.riders) {
      assert.ok(Number.isFinite(r.x + r.z + r.v));
      if (s.loc.s < t.course.startups!.hall[0]) /* the chase ends at the door */ {
        all++;
        if (Math.abs(r.loc.s - s.loc.s) > 32) far++;
      }
    }
  }
  return { s, p, far: far / all };
};
test('investors: they keep up, the pushy ones mostly get you if you do nothing and mostly miss if you steer away', () => {
  const caught = [false, true].map((dodge) => {
    let hit = 0,
      all = 0,
      good = 0,
      home = 0,
      away = 0;
    for (let i = 0; i < 24; i++) {
      const { s, p, far } = chased(i, dodge);
      away += far / 24;
      assert.notEqual(s.why, 'partner');
      if (s.finished) home++;
      for (const o of p.offers.flat())
        if (o.good) good += +o.taken;
        else {
          all++;
          hit += +o.taken;
        }
    }
    assert.ok(away < 0.05, `out of the chase ${(away * 100).toFixed(1)}% of the time`);
    return { rate: hit / all, all, good, home };
  });
  assert.ok(caught[0].rate > 0.35 && caught[0].rate < 0.7, `doing nothing: ${caught[0].rate.toFixed(2)}`);
  assert.ok(caught[1].rate < 0.25, `dodging: ${caught[1].rate.toFixed(2)}`);
  assert.ok(caught[1].good > caught[0].good);
  assert.ok(caught[1].home >= 15, `${caught[1].home} of 24 home`);
  assert.ok(caught[0].all > 60);
});
test('investors keep their pens in their pockets for the autopilot', () => {
  const t = at(4),
    s = new Sim(t),
    p = new Chasers(t, dice(3));
  p.quiet = true;
  for (let n = 0; n < 60 * 70 && !s.finished; n++) {
    s.step(drive(s));
    p.step(s);
  }
  assert.ok(s.finished);
  assert.ok(p.offers.flat().length > 4);
  assert.ok(p.offers.flat().every((o) => !o.taken));
});
test('the Series A letters, and a cast of investors who do not exist', async () => {
  const { email, rejection } = await import('../src/place.ts'),
    { INVESTORS, PARTNERS } = await import('../src/partners.ts'),
    y = { time: 47.51, score: 7000, value: 1.6e8, bumps: 0, chain: 3, top: 20, got: new Map() },
    r = { judged: 8, boxed: false, knocks: 0, right: 0, asked: 0, peak: 0 };
  const all = [
    [100, 8, 0],
    [100, 0, 0],
    [70, 6, 1],
    [40, 3, 2],
  ].map(([own, good, bad]) => email(4, 'Sam', y, { ...r, own, good, bad }));
  assert.equal(new Set(all.map((m) => m.body[1])).size, 4);
  assert.match(all[2].body.join(' '), /You own 70%/);
  assert.ok(all.every((m) => m.next?.level === 5 && !/not built it yet/.test(m.body.join(' '))));
  for (const m of all) for (const p of [m.subject, ...m.body]) assert.ok(p && !/—|undefined|NaN/.test(p), p);
  assert.equal(rejection('Sam', 'terms', { value: 2e6, mph: 30 }, 0).subject, 'The board has met');
  assert.ok(INVESTORS.length >= 4);
  for (const q of INVESTORS) {
    assert.ok(q.firm && !PARTNERS.some((w) => w.name === q.name || w.id === q.id));
    assert.ok(q.name.length <= 18);
  }
});

// ---------- level 5 ----------
const put = (t: Track, at: number, d: number, v: number) => {
  const s = new Sim(t),
    a = t.at(at),
    p = t.point(at, d);
  s.final = true;
  Object.assign(s, { x: p.x, y: p.y, z: p.z, v, travel: Math.atan2(a.tz, a.tx), yaw: Math.atan2(a.tz, a.tx) });
  s.loc = t.locateGlobal(p.x, p.z);
  return s;
};
const still = { steer: 0, tuck: false, brake: false };
test('the stock chart: every row of red candles leaves a way through, and green ones are clear to ride up', () => {
  const seen = new Set<string>();
  for (let seed = 0; seed < 60; seed++) {
    const c = course(base.hill.meta, { level: 5, news: '', seed }),
      S = c.startups!;
    assert.ok(c.night);
    assert.ok(S.candles!.length >= 12);
    assert.equal(c.moving.filter((q) => q.pen).length, 8);
    for (const a of S.candles!) {
      const near = S.candles!.filter((q) => Math.abs(q.s - a.s) < 6).map((q) => q.d);
      assert.ok(
        Array.from({ length: 81 }, (_, i) => -4 + i / 10).some((d) => near.every((x) => Math.abs(x - d) > 1.4)),
        `no way past ${a.s}`,
      );
      for (const r of c.ramps)
        assert.ok(
          a.s < r.s - 5 || a.s > r.s + r.len + 5 || Math.abs(a.d - r.d) > r.w / 2 + 0.9,
          `a red candle on the ramp at ${r.s}`,
        );
    }
    seen.add(S.candles!.map((q) => q.d).join());
  }
  assert.ok(seen.size > 8, `${seen.size} charts`);
});
test('partners leave the IPO ramp clear even when the player stops, then follow through the bell', () => {
  for (const speed of [12, 14, 19]) {
    const t = at(5),
      bell = t.course.startups!.bell!.s,
      pack = new Pack(t, dice(speed));
    // Start both partners ahead with a full sprint. Give them enough time to
    // reach the ramp several times over while the player waits.
    const waiting = put(t, bell - 100, 0, 0);
    pack.riders.forEach((r, i) => {
      const p = put(t, bell - 84 + i * 8, i ? 1.5 : -1.5, 22);
      Object.assign(r, { x: p.x, y: p.y, z: p.z, loc: p.loc, travel: p.travel, yaw: p.yaw, v: p.v });
    });
    for (let i = 0; i < 60 * 12; i++) pack.step(waiting);
    assert.ok(pack.riders.every((r) => r.loc.s < bell - 22 && !r.rang));
    const you = put(t, bell - 38, 0, speed);
    for (let n = 0; n < 60 * 10 && !you.finished && !you.crash; n++) {
      you.step(still);
      pack.step(you);
      if (you.loc.s < bell) assert.ok(pack.riders.every((r) => r.loc.s < bell && !r.rang));
    }
    assert.ok(you.loc.s >= bell);
    assert.equal(you.rang, speed >= 14, 'a slow jump still has to clear the bottom of the bell');
    for (let i = 0; i < 60 * 8 && pack.riders.some((r) => r.loc.s <= bell); i++) pack.step(you);
    assert.ok(pack.riders.every((r) => r.loc.s > bell));
  }
});
test('the opening bell rings once if you fly through it, and not if you go round', () => {
  const t = at(5),
    B = t.course.startups!.bell!,
    r = t.course.ramps.find((q) => q.look === 'bell')!,
    go = (d: number) => {
      const s = put(t, r.s - 12, d, 18);
      let rings = 0,
        soft = 0;
      for (let i = 0; i < 260 && !s.crash; i++) {
        s.step(still);
        rings += s.events.filter((e) => e === 'ring').length;
        soft += s.events.filter((e) => e === 'soft').length;
      }
      return { s, rings, soft };
    };
  const a = go(0);
  assert.equal(a.s.crash, 0, a.s.why);
  assert.equal(a.rings, 1);
  assert.equal(a.soft, 1, 'and it lands on the airbag');
  assert.ok(a.s.rang);
  assert.ok(a.s.loc.s > B.s + 13);
  const b = go(4.6);
  assert.equal(b.rings, 0);
  assert.ok(!b.s.rang);
});
test('a bear can be jumped, bears under the ramp are cleared at speed, and hitting one is fatal', () => {
  const t = at(5),
    c = t.moving.find((q) => q.beast === 'bear' && !q.pen)!,
    go = (hop: boolean) => {
      const s = put(t, t.carAt(c, 0.6) - 12, t.carD(c, 1.2), 15);
      let up = false;
      for (let i = 0; i < 120 && !s.crash; i++) {
        const gap = t.carAt(c, s.t) - s.loc.s,
          k = hop && !up && gap < 6;
        if (k) up = true;
        s.step({
          ...still,
          steer: Math.max(
            -1,
            Math.min(
              1,
              (t.carD(c, s.t + 0.2) - s.loc.d) * 1.2 - Math.sin(s.travel - Math.atan2(s.loc.tz, s.loc.tx)) * 4,
            ),
          ),
          hop: k,
        });
      }
      return s;
    };
  assert.equal(go(false).why, 'bear');
  assert.equal(go(true).crash, 0);
  const pen = t.moving.find((q) => q.pen)!,
    s = put(t, pen.s0 - 3, pen.d, 14);
  for (let i = 0; i < 60 && !s.crash; i++) s.step(still);
  assert.equal(s.why, 'bear');
});
test('bulls leave the road at the corner instead of blocking it', () => {
  for (let seed = 0; seed < 20; seed++) {
    const t = at(5, '', seed);
    for (const c of t.moving.filter((q) => q.beast === 'bull')) assert.ok(Math.abs(t.carD(c, 200)) > 6.5, `${c.s0}`);
  }
});
test('letters for going public, and for the ways of not quite getting there', async () => {
  const { email, rejection, fall } = await import('../src/place.ts'),
    y = { time: 44.1, score: 7000, value: 1.2e10, bumps: 0, chain: 3, top: 20, got: new Map() },
    r = { judged: 8, boxed: false, knocks: 0, right: 0, asked: 0, peak: 0 },
    a = email(5, 'Sam', y, { ...r, rang: true }),
    b = email(5, 'Sam', y, { ...r, rang: false }),
    on = email(4, 'Sam', y, r);
  assert.equal(a.next?.level, 1);
  assert.equal(on.next?.level, 5);
  assert.notEqual(a.subject, b.subject);
  const all = [a, b, on];
  for (const why of ['bear', 'bull', 'candle'] as const) {
    assert.ok(fall(why).pop);
    for (const k of [0, 0.4, 0.9]) all.push(rejection('Sam', why, { value: 9e5, mph: 31 }, k));
  }
  for (const m of all) for (const p of [m.subject, ...m.body]) assert.ok(p && !/—|undefined|NaN/.test(p), p);
});
test('hard is new on every level and can be ridden down; medium is the street as it was', () => {
  for (const level of LEVELS) {
    const of = (mode?: Mode) => course(base.hill.meta, { level, news: '', seed: 3, mode });
    assert.deepEqual(of('medium'), of());
    const n = (c: ReturnType<typeof of>) => c.moving.filter((q) => q.scooter).length;
    assert.ok(n(of('easy')) < n(of()) && n(of()) < n(of('hard')), `level ${level}`);
    // In a match you get up again. Even so, somebody careful gets down without a scratch, storm and all.
    const t = at(level),
      falls: string[] = [];
    let clean = false;
    for (const seed of [1, 2, 3]) {
      t.set({ level, news: '', seed, mode: 'hard' });
      assert.ok(t.course.storm!.meteors.length > 1, `level ${level}, seed ${seed}: asteroids`);
      const s = new Sim(t);
      s.final = true;
      careful(s);
      if ((clean = !!s.finished)) break;
      falls.push(`${s.why} at ${s.loc.s.toFixed(0)}`);
    }
    assert.ok(clean, `level ${level} on hard: ${falls}`);
  }
});
