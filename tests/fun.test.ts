import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JUMP_REST, Sim, type Input } from '../shared/physics.ts';
import { drive } from '../shared/bot.ts';
import { decodeGhost, encodeGhost, F_STRETCH, Recorder, type Ghost } from '../shared/ghost.ts';
import { checkRun } from '../shared/validate.ts';
import { track } from './helpers.ts';
const t = track();
/** Ride with the bot, holding these keys once well clear of each ramp. */
function tricks(keys: Partial<Input>, late = 0.12) {
  const s = new Sim(t),
    rec = new Recorder(),
    names: string[] = [];
  while (!s.finished && s.t < 200) {
    const i = drive(s);
    s.step(s.air && s.airTime > late ? { ...i, ...keys } : i);
    rec.capture(s);
    names.push(...s.styles.map((q) => q.name));
  }
  return { s, names: names.join(', '), ghost: { time: s.finished, frames: rec.frames } as Ghost };
}

test('every trick can be landed, scores, and holding a key too long is forgiven', () => {
  for (const [keys, name] of [
    [{ brake: true }, /Backflip/],
    [{ steer: 1 }, /360/],
    [{ steer: -1 }, /360/],
    [{ tuck: true }, /Superman/],
    [{ brake: true, steer: 1 }, /Backflip \+ 360/],
  ] as const) {
    const r = tricks(keys);
    assert.match(r.names, name);
    assert.notEqual(r.s.why, 'landing', r.names);
    assert.ok(r.s.score > 300);
  }
});
test('a run full of tricks is accepted and its flips survive in the ghost', () => {
  const { ghost } = tricks({ brake: true, steer: 1 }),
    bytes = encodeGhost(ghost),
    back = decodeGhost(bytes);
  assert.equal(checkRun(t, back), null);
  assert.ok(bytes.length < 6000);
  assert.ok(Math.max(...back.frames.map((f) => f.flip ?? 0)) > 5);
  back.frames.forEach((f, i) => assert.ok(Math.abs((f.flip ?? 0) - (ghost.frames[i].flip ?? 0)) < 0.02));
  assert.ok(tricks({ tuck: true }).ghost.frames.some((f) => f.flags & F_STRETCH));
});
test('ghosts from before tricks still play', () => {
  const { ghost } = tricks({}),
    old = encodeGhost(ghost);
  old[0] = 1;
  const back = decodeGhost(old);
  assert.equal(back.frames.length, ghost.frames.length);
  assert.ok(back.frames.every((f) => !f.flip));
});
test('a hop leaves the ground and comes straight back', () => {
  const s = new Sim(t);
  while (s.loc.s < 395) s.step(drive(s));
  s.step({ ...drive(s), hop: true });
  assert.ok(s.events.includes('hop') && s.air);
  let top = 0,
    n = 0;
  while (s.air && n++ < 120) {
    s.step(drive(s));
    top = Math.max(top, s.y - t.height(s.loc.s, s.loc.d));
  }
  assert.ok(top > 1.2 && top < 1.5, String(top));
  assert.ok(n < 75);
  assert.equal(s.crashes, 0);
});
test('nowhere on the street can trap a rider, moving traffic or parked', () => {
  for (const at of [0, 120])
    for (let s0 = Math.ceil(t.start) + 4; s0 < t.finish - 12; s0 += 5)
      for (let d = -8; d <= 8; d += 2) {
        if (Math.abs(d) > t.edge(s0) - 0.4) continue;
        const s = new Sim(t),
          p = t.point(s0, d),
          a = t.at(s0);
        s.x = p.x;
        s.y = p.y;
        s.z = p.z;
        s.travel = Math.atan2(a.tz, a.tx);
        t.locate(s.x, s.z, s0, s.loc);
        s.v = 3;
        s.tick = at * 60;
        for (let i = 0; i < 540 && !s.finished && s.loc.s < s0 + 8; i++) s.step(drive(s));
        assert.ok(
          s.finished || s.loc.s >= s0 + 8,
          `stuck from ${s0}, ${d} at ${s.loc.s.toFixed(1)}, ${s.loc.d.toFixed(1)}`,
        );
      }
});
test('the bike never jumps: no teleports, whatever you do', () => {
  let seed = 11;
  const r = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let run = 0; run < 10; run++) {
    const s = new Sim(t);
    let k: Input = { steer: 0, tuck: false, brake: false };
    for (let n = 0; n < 60 * 60 && !s.finished; n++) {
      if (n % 18 === 0) k = { steer: Math.round(r() * 2 - 1), tuck: r() < 0.5, brake: r() < 0.12, hop: r() < 0.2 };
      const x = s.x,
        z = s.z,
        v = s.v;
      s.step(n % 90 < 45 ? k : drive(s));
      assert.ok(Math.hypot(s.x - x, s.z - z) < Math.max(v, s.v) / 60 + 0.45);
    }
  }
});
test('traffic cannot knock a slow rider down again and again', () => {
  for (let s0 = 245; s0 < 560; s0 += 21)
    for (const at of [5, 35, 65])
      for (const d of [-2.5, 2.5]) {
        const s = new Sim(t),
          p = t.point(s0, d),
          a = t.at(s0);
        s.x = p.x;
        s.y = p.y;
        s.z = p.z;
        s.travel = Math.atan2(a.tz, a.tx);
        t.locate(s.x, s.z, s0, s.loc);
        s.tick = at * 60;
        for (let i = 0; i < 1500 && !s.finished; i++) s.step({ steer: 0, brake: s.v > 3, tuck: false });
        assert.ok(s.crashes <= 1, `${s.crashes} falls from ${s0}, ${d}`);
      }
});

/** Put a rider here, at this speed, pointing down the street. */
function at(s0: number, d: number, v: number, time = 0) {
  const s = new Sim(t),
    p = t.point(s0, d),
    a = t.at(s0);
  s.x = p.x;
  s.y = p.y;
  s.z = p.z;
  s.travel = s.yaw = Math.atan2(a.tz, a.tx);
  s.loc = t.locateGlobal(p.x, p.z);
  s.v = v;
  s.tick = time * 60;
  s.t = time;
  s.final = true;
  return s;
}
const idle: Input = { steer: 0, tuck: false, brake: false };
/** Ride at a Dasher and jump this many metres before it. */
function dash(i: number, early: number, v = 13, flip = false) {
  const c = t.moving[i],
    time = 4,
    cs = t.carAt(c, time);
  let s = at(cs - 24, 0, v, time);
  const names: string[] = [];
  for (let n = 0; n < 60 * 5 && s.loc.s < t.carAt(c, s.t) + 14; n++) {
    const gap = t.carAt(c, s.t) - s.loc.s,
      d = t.carD(c, s.t);
    if (!s.air && !s.crash && gap > 0) {
      const p = t.point(s.loc.s, d);
      s.x = p.x;
      s.z = p.z;
      s.loc.d = d;
    }
    s.step({
      ...idle,
      hop: early > 0 && gap < early && gap > early - 1,
      brake: flip && s.air && s.airTime > 0.05 && s.airTime < 0.6,
    });
    names.push(...s.styles.map((q) => q.name));
    if (s.crash) break;
  }
  return { s, names: names.join(', ') };
}
test('a Dasher can be jumped, with room for bad timing; riding into one ends the run', () => {
  const into = dash(1, 0);
  assert.equal(into.s.why, 'dasher');
  assert.equal(into.s.hitId, 1001);
  const good = [4, 5, 6, 7, 8, 9, 10].filter((e) => {
    const r = dash(1, e);
    return !r.s.crash && /Over a Dasher/.test(r.names);
  });
  assert.ok(good.length >= 3, `works from ${good}`);
  assert.match(dash(1, good[1], 13, true).names, /Backflip.*Over a Dasher|Over a Dasher.*Backflip/);
});
test('one fall and you stay down', () => {
  const s = dash(1, 0).s;
  const x = s.loc.s;
  for (let i = 0; i < 600; i++) s.step(idle);
  assert.ok(s.crash > 0 && s.crashes === 1 && !s.finished && s.loc.s < x + 12);
});
test('after a jump your legs need three seconds, and asking sooner does nothing', () => {
  const s = at(395, 0, 14),
    seen: [string, number][] = [];
  for (let i = 0; i < 60 * 8; i++) {
    s.step({ ...drive(s), hop: true });
    for (const e of s.events) if (e === 'hop' || e === 'rested') seen.push([e, s.t]);
    if (i === 60) assert.ok(s.events.includes('tired'));
  }
  assert.deepEqual(
    seen.slice(0, 4).map((q) => q[0]),
    ['hop', 'rested', 'hop', 'rested'],
  );
  assert.ok(Math.abs(seen[1][1] - seen[0][1] - JUMP_REST) < 0.02);
  assert.ok(seen[2][1] - seen[0][1] >= JUMP_REST - 0.02);
});
test('jumping over nothing earns next to nothing', () => {
  const s = at(395, 0, 14);
  let n = 0;
  for (let i = 0; i < 60 * 6; i++)
    (s.step({
      ...idle,
      steer: s.air ? 0 : drive(s).steer,
      hop: !s.air,
      brake: s.air && s.airTime > 0.05 && s.airTime < 0.6,
    }),
      (n += s.events.includes('hop') ? 1 : 0));
  assert.equal(n, 2);
  assert.ok(s.score < 500, String(s.score));
});
test('parked cars can be jumped or bounced off, and ridden into only once', () => {
  const c = t.parked.find((q) => Math.round(q.s) === 158)!,
    go = (early: number) => {
      const s = at(c.s - 22, c.d, 14),
        n: string[] = [];
      for (let k = 0; k < 200 && s.loc.s < c.s + 20 && !s.crash; k++) {
        const g = c.s - s.loc.s;
        s.step({ ...idle, hop: g < early && g > early - 1 });
        n.push(...s.styles.map((q) => q.name));
      }
      return { s, n: n.join() };
    };
  assert.equal(go(0).s.why, 'car');
  for (const e of [6, 8, 10]) {
    const r = go(e);
    assert.match(r.n, /Car hop|Over a car/);
    assert.equal(r.s.crashes, 0);
  }
});
test('held on the way up a ramp, the brake key is a backflip: it does not slow you, and it always lands', () => {
  for (const level of [1, 2, 3, 4, 5] as const) {
    const tr = track(undefined, { level, news: '', seed: 1 });
    for (const r of tr.ramps.filter((q) => q.s < tr.finish))
      for (const early of [0.9, 0.3]) {
        const s = new Sim(tr);
        let into = 0,
          best = 0;
        while (s.t < 100 && !s.crash && !s.finished) {
          const go = r.s - s.loc.s < early * s.v,
            d = drive(s);
          if (go && !into) into = s.v;
          s.step(go ? { steer: s.air ? 0 : d.steer, tuck: false, brake: true } : d);
          if (into && s.loc.s < r.s) assert.ok(s.v > into - 1, `${r.name}: slowed to ${s.v} from ${into}`);
          if (into) best = Math.max(best, s.flip);
          if (into && s.loc.s > r.s + r.len + 2 && !s.air) break;
        }
        assert.equal(s.crash, 0, `${level} ${r.name} ${early}: ${s.why}`);
        assert.ok(best > 5, `${level} ${r.name} ${early}: no flip`);
      }
  }
});
test('held on the way up a ramp, W is a superman, and gives way to the backflip', () => {
  for (const level of [1, 2, 3, 4, 5] as const) {
    const tr = track(undefined, { level, news: '', seed: 1 });
    for (const r of tr.ramps.filter((q) => q.name && q.s < tr.finish))
      for (const early of [1, 0.2, 0])
        for (const brake of [false, true]) {
          const s = new Sim(tr),
            tricks: string[] = [];
          let flew = false;
          while (s.t < 100 && !s.crash && !s.finished && !(flew && !s.air)) {
            const go = s.loc.s > r.s - early * s.v,
              d = drive(s);
            s.step(go ? { steer: d.steer, tuck: true, brake } : d);
            if (go && s.air) flew = true;
            if (go) tricks.push(...s.styles.map((q) => q.name));
          }
          const what = `${level} ${r.name} ${early} ${brake}: ${tricks}`;
          assert.equal(s.crash, 0, what);
          assert.match(tricks.join(), brake ? /[Bb]ackflip/ : /Superman/, what);
          if (brake) assert.doesNotMatch(tricks.join(), /Superman/, what);
        }
  }
});
test('on a ramp A and D steer, and only a new press in the air is a spin', () => {
  const r = t.ramps.find((q) => q.look === 'stage')!;
  for (const steer of [-1, 1]) {
    const go = (again: boolean) => {
      const s = at(r.s + 1, 0, 14);
      let spin = 0,
        lip = 0;
      for (let k = 0; k < 200 && !(s.airTime > 0.6); k++) {
        s.step({ ...idle, steer: again && s.air && s.airTime < 0.08 ? 0 : steer });
        if (!s.air) lip = s.loc.d;
        spin = Math.max(spin, Math.abs(s.spin));
      }
      return { spin, lip };
    };
    assert.ok(go(false).lip * steer > 0.3, `turned ${go(false).lip} m`);
    assert.equal(go(false).spin, 0);
    assert.ok(go(true).spin > 1);
  }
});
test('away from ramps a held key still has to be pressed again in the air', () => {
  for (const key of [{ steer: 1 }, { tuck: true }]) {
    const s = at(395, 0, 14);
    let trick = 0;
    for (let k = 0; k < 40; k++) {
      s.step({ ...idle, ...key, hop: k === 4 });
      if (s.air) trick = Math.max(trick, Math.abs(s.spin), s.stretch);
    }
    assert.equal(trick, 0);
  }
});
test('away from ramps the brake still brakes, and a hop with the brake held is only a hop', () => {
  const s = at(140, 0, 12);
  for (let k = 0; k < 30; k++) s.step({ ...idle, brake: true });
  assert.ok(s.v < 10, String(s.v));
  let flip = 0;
  for (let k = 0; k < 60; k++) (s.step({ ...idle, brake: true, hop: !k }), (flip = Math.max(flip, s.flip)));
  assert.equal(flip, 0);
});
