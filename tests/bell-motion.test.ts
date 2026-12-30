import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bellAngle, RING, strikes } from '../src/world/bell-motion.ts';

const gap = (t: number) => Math.abs(bellAngle(t, true) - bellAngle(t));

test('the opening strike and softer rebounds land when the clapper meets the shell', () => {
  assert.equal(strikes[0].at, RING);
  assert.ok(strikes.length > 1);
  for (const { at, speed } of strikes) {
    assert.ok(speed > 0 && speed <= strikes[0].speed);
    assert.ok(Math.abs(gap(at) - 0.375) < 1e-6);
    assert.ok(gap(at - 0.004) < gap(at));
    assert.ok(gap(at + 0.004) < gap(at));
  }
});

test('the clapper stays inside the bell between frames and both come to rest', () => {
  for (let frame = 0; frame < 13 * 300; frame++) {
    assert.ok(gap(frame / 300) <= 0.375001);
  }
  for (const t of [0, 12, 60]) {
    assert.equal(bellAngle(t), 0);
    assert.equal(bellAngle(t, true), 0);
  }
});
