import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { InstancedBufferGeometry } from 'three';
import { PerspectiveCamera, Vector3 } from 'three';
import { Chase } from '../src/camera.ts';
import { bear, bull } from '../src/world/animals.ts';
import { helmet } from '../src/helmet.ts';
import { Reddit } from '../src/world/reddit.ts';
import type { Startup } from '../src/world/startups.ts';
import { track } from './helpers.ts';

test('the chase shot keeps the rider and the road ahead visible on wide and tall screens', () => {
  const road = track();
  for (const aspect of [16 / 9, 390 / 844])
    for (const calm of [false, true]) {
      const cam = new PerspectiveCamera(52, aspect, 0.05, 2000);
      const chase = new Chase(cam, road);
      chase.calm = calm;
      const s = road.start;
      const at = road.at(s);
      const p = {
        ...at,
        s,
        travel: Math.atan2(at.tz, at.tx),
        speed: 0,
        lean: 0,
        boost: 0,
        rough: 0,
        crash: false,
        steer: 0,
        air: false,
      };
      chase.snap(p);
      for (const speed of [3, 20, 30]) {
        p.speed = speed;
        for (let i = 0; i < 90; i++) chase.update(p, 1 / 60);
        cam.updateMatrixWorld();
        const rider = new Vector3(at.x, at.y + 1, at.z).project(cam);
        const roadPoint = road.at(s + 15);
        const ahead = new Vector3(roadPoint.x, roadPoint.y, roadPoint.z).project(cam);
        assert.ok(Math.abs(rider.x) < (aspect < 1 ? 0.05 : 0.28));
        assert.ok(ahead.y > rider.y && ahead.y < 1 && Math.abs(ahead.x) < 1);
        assert.ok(new Vector3(at.x, at.y + 1.77, at.z).project(cam).y < 1);
      }
    }
});

test('helmet panels, straps and lens form one valid indexed draw with separate paint and trim', () => {
  const g = helmet(new Vector3(0.048, 1.63, 0)),
    p = g.getAttribute('position'),
    material = g.getAttribute('aM');
  assert.ok(g.index && g.index.count % 3 === 0);
  assert.ok(g.index.array.every((i) => i < p.count));
  assert.equal(g.groups.length, 0);
  for (const a of Object.values(g.attributes)) {
    assert.equal(a.count, p.count);
    assert.ok(a.array.every(Number.isFinite));
  }
  assert.deepEqual(new Set(Array.from({ length: p.count }, (_, i) => material.getW(i))), new Set([0, 1]));
  g.dispose();
});

test('IPO animals have valid meshes and limbs long enough to reach the road', () => {
  for (const animal of [bear(), bull()]) {
    for (const [, height] of animal.hips) assert.ok(height < animal.thigh + animal.shin);
    for (const g of [animal.body, animal.upper, animal.lower]) {
      const p = g.getAttribute('position');
      assert.ok(g.index && g.index.count % 3 === 0);
      assert.ok(g.index.array.every((i) => i < p.count));
      for (const a of Object.values(g.attributes)) {
        assert.equal(a.count, p.count);
        assert.ok(a.array.every(Number.isFinite));
      }
      g.dispose();
    }
  }
});

test('a Reddit post gets one vote, from the lane you took, and starts again next run', () => {
  const road = track(),
    up = road.ramps.find((r) => r.look === 'up')!,
    post = new Reddit({ course: road.course, t: road } as unknown as Startup);
  assert.ok(!post.past(up.s + 1) && post.past(up.s + up.len + 0.1));
  assert.ok(post.under(up.d) && !post.under(road.course.startups!.down!.d));
  post.cast(-1, 3);
  post.cast(1, 4);
  assert.equal(post.way, -1, 'the first vote stands');
  assert.ok(!post.past(up.s + 20), 'nothing left to settle');
  post.reset('Sami');
  assert.equal(post.way, 0);
});
test('a tyre track in the snow is one line without gaps, and all of it stays until the next run', async () => {
  const { Tracks } = await import('../src/tracks.ts'),
    k = new Tracks(),
    g = k.o.geometry as InstancedBufferGeometry,
    a = g.getAttribute('aA'),
    b = g.getAttribute('aB');
  // Three riders, 780 m each at 15 m/s; the second one leaves the ground for a second.
  for (let i = 0; i < 780 * 4; i++)
    for (let r = 0; r < 3; r++) {
      const t = i / 60;
      if (r === 1 && t > 10 && t < 11) k.lift(r);
      else k.press(r, i / 4, 0, r * 2 + Math.sin(i / 90), t);
    }
  const lines = new Map<number, number[]>();
  for (let i = 0; i < g.instanceCount; i++) {
    const r = Math.round(a.getZ(i) / 2 - Math.sin((a.getX(i) * 4) / 90) / 2);
    lines.set(r, [...(lines.get(r) ?? []), i]);
  }
  assert.equal(lines.size, 3);
  for (const [r, l] of lines) {
    let gaps = 0;
    assert.equal(a.getX(l[0]), 0, 'the start is still there');
    for (let i = 1; i < l.length; i++) if (Math.abs(a.getX(l[i]) - b.getX(l[i - 1])) > 0.01) gaps++;
    assert.equal(gaps, r === 1 ? 1 : 0);
    assert.ok(b.getX(l.at(-1)!) > 779, 'and it reaches the wheel');
  }
  k.clear();
  assert.equal(g.instanceCount, 0);
});
