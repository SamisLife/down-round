// Two riders who share the road with you: full bicycles with the same physics as yours. They hold a place near you, faster or slower
// as needed, keep to their side when you are close, and never aim for you. Everything that touches takes the knock on both sides.
import { Sim } from './physics.ts';
import { drive, type BotSkill } from './bot.ts';
import type { Track } from './track.ts';

export const YOU_ID = 9;
const SKILL: BotSkill = { grip: 7.8, look: 0.46, slide: false, tuck: true };
interface Place {
  lane: number;
  ahead: number;
  swing: number;
  beat: number;
  phase: number;
}

export class Pack {
  readonly riders: Sim[];
  /** Pass straight through each other: for the autopilot. */ quiet = false;
  private places: Place[];
  private track: Track;
  constructor(track: Track, rnd: () => number = Math.random) {
    const side = rnd() < 0.5 ? 1 : -1;
    this.track = track;
    this.places = [
      { lane: 1.25 * side, ahead: 5, swing: 9, beat: 17 + rnd() * 5, phase: rnd() * 0.12 },
      { lane: -1.25 * side, ahead: 15, swing: 9, beat: 21 + rnd() * 6, phase: rnd() * 0.15 },
    ];
    this.riders = this.places.map((p, i) => {
      const s = new Sim(track, p.lane * 1.4, 3.5 + i * 4);
      s.steady = true;
      return s;
    });
  }
  /**
   * The interview: they lead you down to the bridge, drop back to ride either side of you while they ask, outside the doors, and follow you after that.
   * They never lead you to a door, so watching them gives nothing away. The batch goes the same way, only they drop back sooner:
   * nobody wants to be in front of you among the container whales.
   */
  private ask(i: number, r: Sim, lead: number, until: number): { to: number; want: number } {
    const [b0, b1] = this.track.hill.meta.bridge!,
      s = r.loc.s,
      side = Math.sign(this.places[i].lane),
      out = Math.abs(r.loc.d) > 4.1;
    if (s < b0 + 2) return { to: side * 0.9, want: 9 + i * 5 };
    if (s < until) return { to: side * 5.25, want: out ? 1.6 - i * 1.8 : 9 + i * 5 };
    return { to: lead < -5 || s > b1 ? side * 0.9 : side * 5.25, want: -8 - i * 5 };
  }
  /** One tick, after yours: they ride, then anything that touches is resolved. */
  step(you: Sim) {
    const all = [you, ...this.riders],
      tr = this.track,
      S = tr.course.startups;
    this.riders.forEach((r, i) => {
      const p = this.places[i],
        s = r.loc.s,
        near = all
          .filter((o) => o !== r && !o.crash && Math.abs(o.loc.s - s) < 30 && Math.abs(o.y - r.y) < 6)
          .map((o) => ({ s: o.loc.s, d: o.loc.d, v: o.v }));
      const tight =
          S && (s > S.hall[0] - 12 || (s > tr.ramps[0].s - 24 && s < tr.ramps[0].s + 8))
            ? 0.35
            : S?.coins.length && s > S.coins[0].s - 34 && s < S.coins[2].s + 4
              ? 0.15
              : S && s > 470 && s < 690
                ? 0.6
                : 1,
        lead = s - you.loc.s,
        jump = S?.bell,
        yieldBell = jump && s > jump.s - 180 && s < jump.s + 30,
        outside = yieldBell && lead > -6 && s < jump.s - 31,
        quiz =
          s > tr.finish - 4
            ? null
            : S?.gates.length
              ? this.ask(i, r, lead, tr.hill.meta.bridge![1] - 66)
              : tr.draw.level === 3
                ? this.ask(i, r, lead, tr.hill.meta.bridge![0] + 145)
                : null,
        k = drive(r, SKILL, {
          lane: p.lane * tight,
          near,
          to: outside ? Math.sign(r.loc.d - you.loc.d || p.lane) * 3.1 : quiz?.to,
        });
      if (r.finished) {
        k.tuck = false;
        k.brake = s > tr.finish + 10 + i * 5;
        r.step(k);
        return;
      }
      // Leave the last run-up to the founder. Start yielding while there is still
      // room to pass, and stay in trail until everyone has cleared the landing.
      const narrow = !!S?.coins.length && s > S.coins[0].s - 50 && s < S.coins[2].s + 6,
        swing = p.ahead + p.swing * Math.sin((r.t / p.beat + p.phase) * 6.2832),
        want = yieldBell
          ? -26 - i * 6
          : quiz
            ? quiz.want
            : !narrow
              ? swing
              : lead > -1
                ? Math.max(swing, 10 + i * 5)
                : -9 - i * 4 /* one gap for everyone at the coins: ahead of you or behind, never beside */,
        gone = lead > 28,
        to = Math.max(gone ? 3.5 : 6, you.v + (want - lead) * 0.4),
        run = S?.box && s > S.box.s - 45 && s < S.box.s + 8;
      if (r.v > to + 0.5 && !run && (!outside || lead < -1 || Math.abs(r.loc.d - you.loc.d) > 1.5)) {
        k.tuck = false;
        if (r.v > to + (gone ? 0.4 : 2.5) && !(lead > -1 && lead < 9))
          k.brake = true; /* no braking in front of your wheel */
      } else if (r.v < to - 0.8 && !r.crash && !r.air) r.boost = Math.max(r.boost, 0.1);
      if (yieldBell && you.loc.s < jump.s) {
        // Even if the player stops, keep a braking distance in reserve before
        // the lip. Only release the final stretch once the player has crossed.
        const gap = Math.max(jump.s - 44, you.loc.s - 24) - i * 5 - s;
        const limit = Math.sqrt(10 * Math.max(0, gap));
        if (r.v >= limit) {
          k.tuck = false;
          k.brake = true;
          r.v = Math.min(r.v, limit);
        }
      }
      if (you.air && Math.abs(lead) < 5 && Math.abs(you.loc.d - r.loc.d) < 1.3 && you.y > r.y + 0.4) k.tuck = true; // heads down, someone is coming over
      r.step(k);
    });
    if (this.quiet) return;
    this.riders.forEach((r, i) => you.meet(r, YOU_ID, i));
    this.riders[0].meet(this.riders[1], 0, 1, true);
  }
}
