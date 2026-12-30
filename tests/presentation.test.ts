import assert from 'node:assert/strict';
import { test } from 'node:test';
import { F_BRAKE, F_CRASH, GHOST_HZ } from '../shared/ghost.ts';
import { planReplay } from '../src/replay.ts';
import { Suspension } from '../src/suspension.ts';
import { track } from './helpers.ts';

const road = track();
const finish = {
  duration: 10,
  lost: false,
  frontWheelLoose: false,
  bell: -1,
  stage: 0,
  best: { pts: 0, t: 0 },
  closeCalls: [1.5],
};

test('crash replays follow the wheel only when it detached', () => {
  for (const frontWheelLoose of [false, true]) {
    const shots = planReplay(road, [], { ...finish, lost: true, frontWheelLoose });
    assert.deepEqual(
      shots.map((shot) => shot.kind),
      frontWheelLoose ? ['pan', 'front', 'wheel'] : ['pan', 'front'],
    );
  }
});

test('the first equally long fall opens the replay and the bell takes priority over tricks', () => {
  const frames = Array.from({ length: 10 * GHOST_HZ }, (_, i) => ({
    x: 0,
    z: 0,
    h: 0,
    yaw: 0,
    lean: 0,
    flags: (i >= 29 && i < 39) || (i >= 60 && i < 70) ? F_CRASH : 0,
  }));
  const shots = planReplay(road, frames, { ...finish, bell: 8, stage: 5, best: { pts: 80, t: 4 } });
  assert.deepEqual(
    shots.map((shot) => shot.kind),
    ['low', 'bell', 'finish'],
  );
  assert.equal(shots[0].from, 1.5);
  assert.equal(shots[1].from, 7.25);
});

test('suspension ignores repeated timestamps and resets after a replay seek', () => {
  const suspension = new Suspension();
  const pose = { x: 0, y: 1, z: 0, ground: 1, yaw: 0, lean: 0, pitch: 0, flags: F_BRAKE, speed: 12, steer: 0 };
  suspension.update(pose, 1, 1);
  const braking = { ...pose, speed: 11, y: 1.04 };
  suspension.update(braking, 1.05, 1.05);
  const { forward, fork } = suspension;
  assert.ok(forward > 0 && fork > 0.02);
  suspension.update(pose, 1.05, 1.15);
  assert.equal(suspension.forward, forward);
  assert.equal(suspension.fork, fork);
  suspension.update(pose, 0.3, 1.2);
  assert.equal(suspension.forward, 0);
  assert.equal(suspension.fork, 0.02);
});
