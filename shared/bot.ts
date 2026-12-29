// A simple driver that follows the racing line. It sets the pace ghost, rides you out after the finish, and tests the course.
import type { Input, Sim } from './physics.ts';
import { CAR_L } from './track.ts';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export interface BotSkill {
  grip: number;
  look: number;
  slide: boolean;
  tuck: boolean;
}
export const PACE: BotSkill = { grip: 7.6, look: 0.46, slide: false, tuck: true };

/** Riders to share the road with, and how far off the usual line to ride. */
export interface Company {
  lane: number;
  /** Ride here instead, whatever the line says. */ to?: number;
  near: { s: number; d: number; v: number }[];
}

export function drive(sim: Sim, skill: BotSkill = PACE, pack?: Company): Input {
  if (sim.air) return { steer: 0, tuck: false, brake: false, slide: false }; // no tricks: just land it
  const tr = sim.track,
    s = sim.loc.s,
    v = Math.max(sim.v, 2),
    crooked = tr.isCrooked(s + 4);
  const ahead = (crooked ? 2.2 : 4) + v * skill.look;
  // Cut toward the inside of the coming bend.
  let k = 0;
  for (let i = 0; i < 6; i++) k += tr.curvature(s + ahead + i) / 6;
  const a = tr.at(s + ahead);
  let want = Math.max(-1, Math.min(1, k * 9)) * (a.hw - 1.35) * (crooked ? 0.75 : 0.3);
  if (tr.course.line.length) want = pack?.to ?? tr.aim(s + ahead) + (pack?.lane ?? 0);
  const dodge = (cs: number, cd: number, cv: number, side = 2.15) => {
    const gap = cs - s,
      close = v - cv;
    if (gap < -CAR_L * 0.7 || gap > Math.max(9, close * 1.7)) return;
    const free = a.hw - 0.75;
    if (Math.abs(want - cd) < side - 0.05) {
      const l = cd - side,
        r = cd + side;
      want = -l > free ? r : r > free ? l : Math.abs(sim.loc.d - l) < Math.abs(sim.loc.d - r) ? l : r;
    }
  };
  if (pack)
    for (const o of pack.near) {
      const gap = o.s - s,
        mine = sim.loc.d - o.d;
      if (gap > 2.6 && gap < Math.max(6, (v - o.v) * 1.8) && Math.abs(want - o.d) < 1.35)
        want = o.d + (Math.sign(mine) || 1) * 1.35;
      else if (gap > -7 && gap <= 2.6 && Math.abs(mine) > 0.5)
        want = mine > 0 ? Math.max(want, o.d + 1.15) : Math.min(want, o.d - 1.15);
    } // round someone ahead, and never across someone beside or just behind
  for (const c of tr.course.startups?.candles ?? []) dodge(c.s, c.d, 0, 1.6);
  for (const c of tr.moving)
    c.pen
      ? 0
      : c.scooter || c.cart || c.beast
        ? dodge(
            tr.carAt(c, sim.t),
            tr.carD(c, sim.t + Math.max(0, tr.carAt(c, sim.t) - s) / Math.max(4, v - c.v)),
            c.v,
            c.beast ? 1.9 : 1.75,
          )
        : dodge(tr.carAt(c, sim.t), c.d, c.stop ? 0 : c.v);
  if (pack?.to === undefined)
    for (const c of tr.parked)
      if (Math.abs(c.s - s) < 45) {
        const lim = a.hw - 3.2;
        want = Math.max(-lim, Math.min(lim, want));
        break;
      }
  let vcar = 99;
  for (const c of tr.moving) {
    if (c.scooter || c.cart || c.beast) continue;
    const cs = tr.carAt(c, sim.t),
      gap = cs - s - CAR_L / 2;
    if (gap > -1 && gap < 14 && Math.abs(sim.loc.d - c.d) < 1.45) vcar = Math.min(vcar, 3 + Math.max(0, gap - 1) * 1.1);
  }
  if (pack) want = Math.max(0.6 - a.hw, Math.min(a.hw - 0.6, want));
  const x = a.x - a.tz * want,
    z = a.z + a.tx * want;
  const err = wrap(Math.atan2(z - sim.z, x - sim.x) - sim.travel);
  // Slowest corner within braking distance.
  let vmax = 99;
  for (let q = 0; q < 26; q += 1) {
    const c = Math.abs(tr.curvature(s + q));
    if (c > 0.02) vmax = Math.min(vmax, Math.sqrt(skill.grip / c + 2 * 4.2 * Math.max(0, q - 1)));
  }
  vmax = Math.min(vmax, vcar);
  // It takes a moment to lean over, so ease off for the turn already under way.
  const rate = (Math.tan(sim.lean) * 9.81) / v,
    steer = Math.max(-1, Math.min(1, ((err * (crooked ? 5 : 3) - rate * 0.42) * v) / 10));
  const hot = v > vmax * 1.03;
  return {
    steer,
    brake: hot && !(skill.slide && Math.abs(steer) > 0.6),
    slide: skill.slide && hot && Math.abs(steer) > 0.6,
    tuck: skill.tuck && !hot && Math.abs(steer) < 0.35,
  };
}
