import type { WebGLRenderer } from 'three';
import type { Sim } from '../shared/physics.ts';
import type { Pack } from '../shared/pack.ts';
import { Chasers } from '../shared/investors.ts';
import { QUESTIONS, STRIKES } from '../shared/questions.ts';
import { first, pictured, portrait, type Partner } from './partners.ts';
import type { Tally } from './goals.ts';
import { ui, type State } from './ui.ts';

export class Guidance {
  gradedUntil = 0;
  quiz(sim: Sim, state: State, seed: number, renderer: WebGLRenderer, mates: readonly { who: Partner }[]) {
    const gates = sim.track.course.startups?.gates;
    if (!gates?.length) return;
    const count = sim.answers.length,
      graded = sim.t < this.gradedUntil && count > 0,
      index = graded ? count - 1 : count,
      gate = gates[index];
    if (state !== 'race' || sim.crash > 0 || !gate || (!graded && gate.s - sim.loc.s > 74)) {
      ui.quiz(null);
      return;
    }
    const question = QUESTIONS[gate.q],
      who = mates[index % 2]?.who ?? null,
      answer = graded ? sim.answers[index] : null,
      mood = answer && !answer.ok ? 'angry' : 'happy',
      face = who && pictured(who, mood) ? portrait(renderer, who, mood) : null;
    let lane = 0;
    gate.doors.forEach((d, k) => {
      if (Math.abs(d - sim.loc.d) < Math.abs(gate.doors[lane] - sim.loc.d)) lane = k;
    });
    ui.quiz({
      key: `${index}${seed}${mood}${!!face}`,
      name: who ? first(who) : 'Question',
      face,
      ask: question.ask,
      say: gate.order.map((k) => question.say[k]),
      lane: answer ? answer.door : lane,
      right: answer ? gate.right : -1,
      left: STRIKES - sim.wrong,
    });
  }
  hint(sim: Sim, touch: boolean, tally: Tally, pack: Pack | Chasers | null) {
    const track = sim.track,
      startups = track.course.startups,
      known = this.known,
      got = tally.got,
      distance = sim.loc.s;
    if (!known.trick && [...got.keys()].some((q) => /flip|360|Whip|Super/.test(q))) this.learn('trick');
    if (startups?.bell && !sim.crash && distance > startups.bell.s - 95 && distance < startups.bell.s - 8) {
      ui.hint('Go fast, straight up the middle, and through the bell');
      return;
    }
    const ramp =
        !known.trick && !sim.crash && track.ramps.some((r) => sim.loc.s > r.s - 26 && sim.loc.s < r.s + r.len + 9),
      obstacle =
        !known.jump && !sim.crash
          ? track.moving.find((c) => {
              if (!c.scooter && !c.cart && (!c.beast || c.pen)) return false;
              const q = track.carAt(c, sim.t) - distance;
              return q > 0 && q < 48;
            })
          : undefined,
      gate = startups?.gates[sim.answers.length];
    if (!known.answer && gate && !sim.crash && gate.s - distance < 74 && sim.answers.length < 2) {
      ui.hint('Steer into the lane with the right answer');
      return;
    }
    if (!known.mute && startups?.chat && distance > startups.chat[0] + 10 && distance < startups.chat[1] - 20) {
      ui.hint('Ride over MUTE CHAT to clear the chat');
      return;
    }
    if (!known.terms && startups?.sheets && !sim.crash && sim.t > 1 && distance < 420) {
      const investor = pack instanceof Chasers ? pack.suits.find((q) => q.phase === 'pitch') : undefined;
      ui.hint(
        !investor?.p
          ? 'Ride into green term sheets. Stay away from red ones'
          : investor.p.good
            ? 'Ride over and take the green one'
            : 'They want your signature. Steer away, or brake and let them pass',
      );
      return;
    }
    if (startups && sim.t < 60) {
      const soon = (z: { s: number }) => distance > z.s - 34 && distance < z.s;
      if (!known.trick && startups.down && soon(startups.down)) {
        ui.hint('Your startup is on Reddit. Orange arrow for upvotes, purple slows you down');
        return;
      }
    }
    ui.hint(
      ramp
        ? touch
          ? 'In the air: hold a side to spin, both to backflip'
          : 'In the air: left or right spins, down backflips, up stretches out'
        : obstacle
          ? `${touch ? 'Swipe up' : 'Space'} to jump over the ${obstacle.beast ? obstacle.beast + 's' : obstacle.cart ? 'carts' : 'Dashers'}`
          : '',
    );
  }
  private known = {
    trick: this.knows('trick'),
    jump: this.knows('jump'),
    answer: this.knows('answer'),
    mute: this.knows('mute'),
    terms: this.knows('terms'),
  };
  private knows(k: string) {
    try {
      return !!localStorage.getItem('hb-known-' + k);
    } catch {
      return false;
    }
  }
  learn(k: 'trick' | 'jump' | 'answer' | 'mute' | 'terms') {
    if (this.known[k]) return;
    this.known[k] = true;
    try {
      localStorage.setItem('hb-known-' + k, '1');
    } catch {
      /* private mode */
    }
  }
}
