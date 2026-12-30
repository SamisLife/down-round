// Series A: two investors who come after you out of the fog, waving term sheets. They are full riders, like the partners they replace.
// The ones with good terms ride past and hold their line: you have to go and get it. The ones with bad terms come to you.
import { Sim } from './physics.ts';
import { drive, type BotSkill } from './bot.ts';
import { YOU_ID } from './pack.ts';
import type { Mode, Pitch } from './course.ts';
import type { Track } from './track.ts';

const SKILL: BotSkill = { grip: 7.8, look: 0.46, tuck: true },
  TICK = 1 / 60;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** One sheet of paper held up: from when to when, in which hand (1: right), and whether it changed hands. */
export interface Offer {
  t0: number;
  t1: number;
  side: number;
  good: boolean;
  terms: number;
  taken: boolean;
}
/** `lurk`: behind you, out of sight. `close`: catching up. `pitch`: beside you, paper out. `leave`: dropping back. */
type Phase = 'lurk' | 'close' | 'pitch' | 'leave';
export interface Suit {
  phase: Phase;
  since: number;
  side: number;
  to: number;
  lead: number;
  p: Pitch | null;
}
/** Seconds beside you before a pushy one swerves, how fast they come across, and how long anyone keeps it up. */
export const PUSH = { wait: 0.9, rate: 1.6, stay: 3.2, reach: 1.05, brakes: 3.5 };
const PUSHY: Record<Mode, typeof PUSH> = {
  easy: { ...PUSH, wait: 1.5, rate: 1.0 },
  medium: PUSH,
  hard: { ...PUSH, wait: 0.7, rate: 2.0 },
};

export class Chasers {
  readonly riders: Sim[];
  quiet = false;
  /** Alone, where one fall is the end of the ride: they keep out of your way while the storm has something for you. */
  shy = false;
  readonly suits: Suit[];
  readonly offers: Offer[][] = [[], []];
  /** What just happened, for the eyes and ears. */ news: { i: number; what: 'come' | 'pitch' | 'gone' }[] = [];
  private track: Track;
  private next = 0;
  constructor(track: Track, rnd: () => number = Math.random) {
    const side = rnd() < 0.5 ? 1 : -1;
    this.track = track;
    this.suits = [side, -side].map((d) => ({ phase: 'lurk', since: 0, side: d, to: d * 1.6, lead: 0, p: null }));
    this.riders = this.suits.map((q, i) => {
      const s = new Sim(track, q.side * 1.9, 3.2 + i * 1.6);
      s.steady = true;
      return s;
    });
  }
  private go(q: Suit, phase: Phase, t: number) {
    q.phase = phase;
    q.since = t;
  }
  /** One tick, after yours. */
  step(you: Sim) {
    const tr = this.track,
      S = tr.course.startups!,
      push = PUSHY[tr.draw.mode ?? 'medium'],
      P = S.pitches ?? [],
      t = you.t,
      y = you.loc,
      end = S.hall[0] - 34;
    this.news.length = 0;
    // Whoever is free takes the next one. If both are busy it can wait a moment, and then it is somebody else's deal.
    const p = P[this.next],
      W = this.shy && tr.course.storm,
      rough = !!W && [...W.meteors, ...W.cracks, ...W.floods].some((h) => h.s > y.s - 5 && h.s < y.s + 38);
    if (rough) {
      if (p && y.s > p.s + 60) this.next++;
    } else if (p && y.s > p.s) {
      const i = this.suits.findIndex((q) => q.phase === 'lurk');
      if (i >= 0 && y.s < end && !you.crash) {
        const q = this.suits[i];
        this.next++;
        q.p = p;
        q.side = p.side;
        this.go(q, 'close', t);
        this.offers[i].push({ t0: t, t1: 1e9, side: -p.side, good: p.good, terms: p.terms, taken: false });
        this.news.push({ i, what: 'come' });
      } else if (y.s > p.s + 34) this.next++;
    }
    this.riders.forEach((r, i) => {
      const q = this.suits[i],
        s = r.loc.s,
        lead = (q.lead = s - y.s),
        off = r.loc.d - y.d,
        hw = tr.at(s).hw,
        tight = tr.parked.some((c) => c.s > s - 5 && c.s < s + 34),
        park = tight ? hw - 2.9 : hw - 0.7,
        u = t - q.since,
        o = this.offers[i].at(-1);
      let want = -11 - i * 3.5,
        to = q.side * 1.7;
      const stop = (taken: boolean) => {
        if (o) {
          o.t1 = t;
          o.taken = taken;
        }
        this.go(q, 'leave', t);
        if (!taken) this.news.push({ i, what: 'gone' });
      };
      if (rough && (q.phase === 'close' || q.phase === 'pitch')) stop(false);
      if (q.phase === 'close') {
        if (Math.abs(y.d + q.side * 2.5) > park && lead < -5) {
          q.side = -q.side;
          if (o) o.side = -q.side;
        }
        /* no room on that side */ want = 1.5;
        to = q.to = clamp(y.d + q.side * 2.7, -park, park);
        if (lead > -0.4) {
          this.go(q, 'pitch', t);
          this.news.push({ i, what: 'pitch' });
        } else if (u > 8 || s > end) stop(false);
      } else if (q.phase === 'pitch') {
        if (Math.abs(off) > 0.6 && Math.sign(off) !== q.side) {
          q.side = Math.sign(off);
          if (o) o.side = -q.side;
        } // you went round the other side
        if (q.p!.good) {
          want = 1.6 + Math.max(0, u - 2.2) * 2;
          to = q.to;
        } else {
          want = 1.1;
          if (u > push.wait && !tight)
            /* nobody pushes you into a parked car */ q.to += clamp(
              clamp(y.d + q.side * (push.reach - 0.2), -park, park) - q.to,
              -push.rate * TICK,
              push.rate * TICK,
            );
          to = q.to;
        }
        const near =
          lead > -1 &&
          lead < 2.7 &&
          Math.abs(off) < (q.p!.good ? 1.95 : push.reach) &&
          you.y - r.y - tr.grade(y.s) * -lead < (q.p!.good ? 1.7 : 0.95);
        if (near && !this.quiet && !you.crash && !you.finished && (q.p!.good || u > push.wait * 0.6)) {
          you.sign(q.p!.good, q.p!.terms);
          stop(true);
        } else if (u > push.stay || s > end + 14 || you.crash > 0) stop(false);
      } else if (q.phase === 'leave') {
        want = -14;
        to = clamp(y.d + (Math.sign(off) || q.side) * 2.6, -park, park);
        if (lead > -3) q.to = to;
        if (lead < -7) this.go(q, 'lurk', t);
      }
      const near = [you, ...this.riders]
          .filter((k) => k !== r && !k.crash && Math.abs(k.loc.s - s) < 30 && Math.abs(k.y - r.y) < 6)
          .map((k) => ({ s: k.loc.s, d: k.loc.d, v: k.v })),
        k = drive(r, SKILL, { lane: 0, near, to: s > S.hall[0] - 12 ? to * 0.35 : to });
      if (r.finished) {
        k.tuck = false;
        k.brake = s > tr.finish + 10 + i * 5;
        r.step(k);
        return;
      }
      // Being an investor means always having a little more in the tank: they make up ground faster than legs could.
      const fast = clamp(you.v + (want - lead) * (q.phase === 'pitch' ? 1.4 : 0.75), 3, 27);
      if (!r.air && !r.crash)
        r.v += clamp(fast - r.v, -(q.phase === 'pitch' && !q.p!.good ? push.brakes : 8) * TICK, 9 * TICK); // brake hard and a pushy one sails past
      k.tuck = r.v > 12;
      k.brake = false;
      r.step(k);
    });
    if (this.quiet) return;
    this.riders.forEach((r, i) => you.meet(r, YOU_ID, i, true));
    this.riders[0].meet(this.riders[1], 0, 1, true);
  }
}
