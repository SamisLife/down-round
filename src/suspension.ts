import { F_AIR, F_BRAKE } from '../shared/ghost.ts';
import type { Pose } from './rider.ts';

// Spring response and damping, travel limits in metres.
const VERTICAL = { spring: 150, damping: 15, min: -0.17, max: 0.11 };
const FORWARD = { spring: 95, damping: 13, min: -0.1, max: 0.12 };
const LATERAL = { spring: 110, damping: 13, travel: 0.09 };
const FORK = { spring: 420, damping: 26, travel: 0.095, sag: 0.022, brakeDive: 0.034 };
const MAX_STEP = 0.008;

/** Rider displacement relative to the bike and front fork compression. */
export class Suspension {
  private time = -1;
  private height = 0;
  private velocity = 0;
  private speed = 0;
  private lean = 0;
  private upVelocity = 0;
  private forwardVelocity = 0;
  private lateralVelocity = 0;
  private forkVelocity = 0;
  up = 0;
  forward = 0;
  across = 0;
  fork = 0;

  update(pose: Pose, time: number, animationTime: number) {
    const elapsed = time - this.time;
    // A replay cut or a respawn has no continuous velocity.
    if (this.time < 0 || elapsed > 0.2 || elapsed < 0 || Math.abs(pose.y - this.height) > 2.5) {
      this.time = time;
      this.height = pose.y;
      this.speed = pose.speed;
      this.lean = pose.lean;
      this.up = this.forward = this.across = 0;
      this.velocity = this.upVelocity = this.forwardVelocity = this.lateralVelocity = this.forkVelocity = 0;
      this.fork = 0.02;
      return this;
    }
    if (elapsed < 1e-4) return this;
    const velocity = (pose.y - this.height) / elapsed,
      verticalDelta = Math.max(-7, Math.min(7, velocity - this.velocity)),
      speedDelta = Math.max(-1.2, Math.min(1.2, pose.speed - this.speed)),
      leanDelta = Math.max(-0.12, Math.min(0.12, pose.lean - this.lean)),
      airborne = !!(pose.flags & F_AIR),
      steps = Math.max(1, Math.ceil(elapsed / MAX_STEP)),
      dt = elapsed / steps;
    this.upVelocity -= verticalDelta * 0.62;
    this.forwardVelocity -= speedDelta * 0.55;
    this.lateralVelocity -= leanDelta * 0.75;
    if (!airborne) this.forkVelocity += Math.max(-1.5, verticalDelta * 0.3);
    const vibration = airborne ? 0 : Math.min(1, pose.speed / 16);
    const rest = airborne ? 0 : FORK.sag + (pose.flags & F_BRAKE ? FORK.brakeDive : 0) + 0.012 * Math.abs(pose.lean);
    for (let i = 0; i < steps; i++) {
      const phase = animationTime + i * dt;
      this.upVelocity += (-VERTICAL.spring * this.up - VERTICAL.damping * this.upVelocity) * dt;
      this.up = Math.max(VERTICAL.min, Math.min(VERTICAL.max, this.up + this.upVelocity * dt));
      this.forwardVelocity += (-FORWARD.spring * this.forward - FORWARD.damping * this.forwardVelocity) * dt;
      this.forward = Math.max(FORWARD.min, Math.min(FORWARD.max, this.forward + this.forwardVelocity * dt));
      this.lateralVelocity += (-LATERAL.spring * this.across - LATERAL.damping * this.lateralVelocity) * dt;
      this.across = Math.max(-LATERAL.travel, Math.min(LATERAL.travel, this.across + this.lateralVelocity * dt));
      this.forkVelocity +=
        (-FORK.spring * (this.fork - rest) -
          FORK.damping * this.forkVelocity +
          vibration * 3.6 * (Math.sin(phase * 83) + Math.sin(phase * 131 + 1.3))) *
        dt;
      this.fork = Math.max(0, Math.min(FORK.travel, this.fork + this.forkVelocity * dt));
    }
    this.time = time;
    this.height = pose.y;
    this.velocity = velocity;
    this.speed = pose.speed;
    this.lean = pose.lean;
    return this;
  }
}
