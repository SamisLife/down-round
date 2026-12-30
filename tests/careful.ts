// A test rider who rides like a person: sees a second and a half ahead, takes a fifth of a second to react, and steers, brakes or jumps to stay up.
import { drive, type BotSkill } from '../shared/bot.ts';
import { Sim, type Input } from '../shared/physics.ts';

const LATE = 12, // ticks between seeing something and doing something about it
  AHEAD = 96;
interface Plan {
  to: number | null;
  brake?: boolean;
  hop?: boolean;
}
const PLANS: Plan[] = [
  { to: null },
  ...[-3, -2, -1, 0, 1, 2, 3].map((to) => ({ to })),
  { to: null, brake: true },
  { to: -2.4, brake: true },
  { to: 2.4, brake: true },
  { to: null, hop: true },
];
/** The same ride, to try something out on. */
function copy(s: Sim): Sim {
  const o = Object.create(Sim.prototype) as Record<string, unknown>;
  for (const [k, v] of Object.entries(s))
    o[k] =
      k === 'track' || v === null || typeof v !== 'object'
        ? v
        : v instanceof Set
          ? new Set(v)
          : v instanceof Map
            ? new Map(v as Map<unknown, unknown>)
            : Array.isArray(v)
              ? [...(v as unknown[])]
              : { ...(v as object) };
  return o as unknown as Sim;
}
const SKILL: BotSkill = { grip: 7.6, look: 0.46, tuck: true };
const act = (s: Sim, p: Plan, first: boolean): Input => {
  const i = drive(s, SKILL, p.to === null ? { lane: 0, near: [] } : { lane: 0, to: p.to, near: [] });
  if (p.brake) {
    i.brake = !s.air && s.v > 5;
    i.tuck = false;
  }
  if (p.hop && first) i.hop = true;
  return i;
};
/** Ride it down. `other` is whoever shares the road, called after every tick. Returns the ride. */
export function careful(s: Sim, other: (s: Sim) => void = () => {}, most = 110) {
  let now: Plan = PLANS[0],
    next: Plan = PLANS[0];
  for (let n = 0; n < most * 60 && !s.finished && !s.crash; n++) {
    const first = n % LATE === 0;
    if (first) {
      now = next;
      const back = s.track.memory();
      let best = -Infinity;
      for (const p of PLANS) {
        const c = copy(s);
        for (let k = 0; k < LATE && !c.crash; k++) c.step(act(c, now, !k));
        for (let k = 0; (k < AHEAD || (c.air && k < 2 * AHEAD)) && !c.crash && !c.finished; k++) c.step(act(c, p, !k));
        // Staying up comes first, then your company and the right answers, then getting on with it.
        const v =
          (c.crash ? -1000 + (c.t - s.t) * 60 : 0) -
          (c.wrong - s.wrong) * 60 -
          (s.own - c.own) * 2 +
          Math.min(40, c.loc.s - s.loc.s) -
          (p.to === null ? 0 : 1.5) -
          (p.hop ? 40 : 0);
        if (v > best) {
          best = v;
          next = p;
        }
        back();
      }
    }
    s.step(act(s, now, first));
    other(s);
  }
  return s;
}
