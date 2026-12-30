import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { Sim } from '../shared/physics.ts';
import { decodeGhost, encodeGhost, F_CRASH, fromB64, sampleGhost, toB64 } from '../shared/ghost.ts';
import { checkRun, cleanName } from '../shared/validate.ts';
import { ride, track } from './helpers.ts';
const t = track();

test('the course can be finished cleanly', () => {
  const { sim } = ride(t);
  assert.equal(sim.crashes, 0);
  assert.ok(sim.finished > 40 && sim.finished < 55, String(sim.finished));
});
test('the same input always gives the same run', () => {
  const a = ride(t),
    b = ride(t);
  assert.equal(a.sim.finished, b.sim.finished);
  assert.equal(a.sim.x, b.sim.x);
});
test('doing nothing still gets you down the hill', () => {
  const s = new Sim(t);
  while (!s.finished && s.t < 200) s.step({ steer: 0, tuck: false, brake: false });
  assert.ok(s.finished > 0 && s.finished < 90, String(s.finished));
});
test('the rider never leaves the street, whatever the keys', () => {
  let seed = 5;
  const r = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let run = 0; run < 12; run++) {
    const s = new Sim(t);
    let i = { steer: 0, tuck: false, brake: false };
    for (let k = 0; k < 60 * 60; k++) {
      if (k % 20 === 0) i = { steer: Math.round(r() * 2 - 1), tuck: r() < 0.5, brake: r() < 0.15 };
      s.step(i);
      assert.ok(Number.isFinite(s.x + s.y + s.z + s.v + s.yaw));
      assert.ok(Math.abs(s.loc.d) <= s.loc.hw + t.hill.meta.walk + 0.6, `d ${s.loc.d} at ${s.loc.s}`);
      assert.ok(s.v < 45);
      if (s.loc.s > t.length - 4) break;
    }
  }
});
test('ghosts survive encoding to within a centimetre, and stay small', () => {
  const { ghost } = ride(t),
    bytes = encodeGhost(ghost),
    back = decodeGhost(fromB64(toB64(bytes)));
  assert.ok(bytes.length < 5000, `${bytes.length} bytes`);
  assert.equal(back.frames.length, ghost.frames.length);
  assert.ok(Math.abs(back.time - ghost.time) < 0.0011);
  back.frames.forEach((f, i) => {
    const g = ghost.frames[i];
    assert.ok(Math.hypot(f.x - g.x, f.z - g.z) < 0.01 && Math.abs(f.yaw - g.yaw) < 0.004 && f.flags === g.flags);
  });
  const o = { x: 0, z: 0, h: 0, yaw: 0, lean: 0, flags: 0 };
  for (const q of [-1, 0, 3.3, 1e4]) assert.ok(Number.isFinite(sampleGhost(back, q, o).x));
});
test('a run with a fall in it is refused', () => {
  const { ghost } = ride(t),
    f = ghost.frames.map((q) => ({ ...q }));
  for (let i = 200; i < 219; i++) f[i].flags |= F_CRASH;
  assert.equal(checkRun(t, { ...ghost, frames: f }), 'fell on the way down');
});
test('broken ghost data is refused, never half-read', () => {
  const b = encodeGhost(ride(t).ghost);
  for (const n of [0, 1, 5, 60, b.length - 1]) assert.throws(() => decodeGhost(b.slice(0, n)));
  assert.throws(() => decodeGhost(Uint8Array.from([1, 0, 255, 255, 255, 255, 255, 255, 255])));
});
test('run checks accept honest rides and refuse edited ones', () => {
  const { ghost } = ride(t);
  assert.equal(checkRun(t, decodeGhost(encodeGhost(ghost))), null);
  assert.ok(checkRun(t, { ...ghost, time: 30 }));
  assert.ok(checkRun(t, { ...ghost, time: ghost.time - 0.3 }));
  assert.ok(checkRun(t, { time: ghost.time / 2, frames: ghost.frames.filter((_, i) => i % 2) }), 'double speed');
  assert.ok(checkRun(t, { time: 20.1, frames: ghost.frames.slice(-301) }), 'late start');
  const cut = ghost.frames.map((f) => ({ ...f }));
  for (let i = 100; i < 160; i++) cut[i].z += 30;
  assert.ok(checkRun(t, { ...ghost, frames: cut }), 'off the street');
});
test('the shipped pace ghost is a valid run of the current course', () => {
  const g = decodeGhost(new Uint8Array(readFileSync(new URL('../public/data/20th.ghost', import.meta.url))));
  assert.equal(checkRun(t, g), null);
});
test('names are cleaned', () => {
  assert.equal(cleanName('  <b>Sam</b>\u0000\u202e  x '), 'bSam/b x');
  assert.equal(cleanName(''), 'Rider');
  assert.equal(cleanName({}), 'Rider');
  assert.equal(cleanName('a'.repeat(99)).length, 18);
});
test('a tree is not a pole: whatever thin thing you ride into, the email is about that', () => {
  const t = track(),
    ride = (tree: boolean) => {
      const p = t.posts.filter((q) => !!q.tree === tree && q.s > t.start + 30 && q.s < t.finish - 30)[0],
        s = new Sim(t),
        a = t.at(p.s - 3),
        side = p.d;
      s.x = a.x - a.tz * side;
      s.z = a.z + a.tx * side;
      s.yaw = s.travel = Math.atan2(a.tz, a.tx);
      s.v = 12;
      s.loc = t.locateGlobal(s.x, s.z);
      s.y = t.height(s.loc.s, s.loc.d);
      (s as unknown as { grace: number }).grace = 0;
      for (let i = 0; i < 60 && !s.crash; i++) s.step({ steer: 0, tuck: false, brake: false });
      return s.why;
    };
  assert.ok(t.posts.some((p) => p.tree) && t.posts.some((p) => !p.tree));
  assert.equal(ride(true), 'tree');
  assert.equal(ride(false), 'pole');
});
test('a parked car records incoming velocity and its outward normal before deflecting the bike', () => {
  const s = new Sim(t),
    car = t.parked[2],
    p = t.point(car.s - 10, car.d),
    a = t.at(car.s - 10);
  s.x = p.x;
  s.y = p.y;
  s.z = p.z;
  s.loc = t.locateGlobal(p.x, p.z);
  s.travel = s.yaw = Math.atan2(a.tz, a.tx);
  s.v = 15;
  for (let i = 0; i < 60 && !s.crash; i++) s.step({ steer: 0, tuck: true, brake: false });
  assert.equal(s.why, 'car');
  const h = s.impact;
  assert.ok(h && h.speed > 12 && Math.abs(h.nx * h.vx + h.nz * h.vz + h.speed) < 0.01);
  assert.ok(s.v < h.speed);
});
test('a car alarm flashes and honks to one beat, and gives up in the end', async () => {
  const { flasher } = await import('../src/world/hazards.ts');
  let flips = 0,
    was = false;
  for (let u = 0; u < 20; u += 1 / 60) {
    const f = flasher(u);
    assert.ok(f.lit >= 0 && f.lit <= 1);
    if (f.on !== was) flips++;
    was = f.on;
    if (u < 0.29 || u > 12) assert.ok(!f.on && f.lit < 0.01, `quiet at ${u.toFixed(2)}`);
  }
  assert.ok(flips >= 20 && flips % 2 === 0, `${flips} switches`);
  assert.ok(flasher(0.5).on && flasher(0.5).lit > 0.95 && !flasher(1).on && flasher(1.05).lit < 0.05);
});
test('the loading bar knows how much there is to load', () => {
  const size = (f: string) => statSync(new URL(`../public/${f}`, import.meta.url)).size,
    layers = JSON.parse(readFileSync(new URL('../public/art/light.json', import.meta.url), 'utf8')).layers as string[],
    all = [
      'data/20th.bin',
      'data/20th-light.webp',
      'art/people.bin',
      ...['sky', 'leaves', 'leaves-a', ...layers].map((n) => `art/lo/${n}.webp`),
    ],
    bytes = Number(
      /BYTES = ([\d_]+)/
        .exec(readFileSync(new URL('../src/loading.ts', import.meta.url), 'utf8'))![1]
        .replaceAll('_', ''),
    );
  assert.ok(Math.abs(bytes / all.reduce((n, f) => n + size(f), 0) - 1) < 0.02);
});
test('the title film: every clip has its keys on the page, and it stays small enough to stream', () => {
  const html = readFileSync('index.html', 'utf8'),
    reel = JSON.parse(/var REEL = (.*);/.exec(html)![1]) as Record<
      string,
      { skill: string; end: number; keys: Record<string, [number, number][]> }[]
    >;
  for (const [shape, clips] of Object.entries(reel)) {
    assert.deepEqual(
      clips.slice(0, 2).map((c) => c.skill),
      ['fast', 'steer'],
    ); // the basics, which those who know them skip
    clips.forEach((c, i) => {
      const cap = new RegExp(`data-skill="${c.skill}"[\\s\\S]*?</div>`).exec(html)![0],
        from = clips[i - 1]?.end ?? 0;
      assert.ok(c.end > from + 1.5, `${shape} ${c.skill}`);
      if (shape === 'tall') assert.match(cap, /class="t"/, `${c.skill} can be done on a phone`);
      const shown = Object.entries(c.keys).filter(([k]) => cap.includes(`data-key="${k}"`));
      assert.ok(shown.length || c.skill === 'fast', `${shape} ${c.skill}: a key goes down`);
      for (const [a, b] of shown.flatMap(([, s]) => s)) assert.ok(a >= from && b <= c.end + 0.01 && b > a);
    });
    assert.ok(statSync(`public/reel/${shape}.hevc.mp4`).size < (shape === 'tall' ? 3e6 : 4.6e6), shape);
    for (const f of ['mp4', '0.jpg', '1.jpg'])
      assert.ok(statSync(`public/reel/${shape}${f === 'mp4' ? '.' : '-'}${f}`).size > 5e4);
  }
});
