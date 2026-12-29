import { test } from 'node:test';
import assert from 'node:assert/strict';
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
