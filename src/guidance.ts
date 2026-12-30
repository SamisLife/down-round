import type { WebGLRenderer } from 'three';
import type { Input, Sim } from '../shared/physics.ts';
import type { Pack } from '../shared/pack.ts';
import { Chasers } from '../shared/investors.ts';
import { REVEAL } from '../shared/course.ts';
import { QUESTIONS, STRIKES } from '../shared/questions.ts';
import { first, pictured, portrait, type Partner } from './partners.ts';
import { ui, type Skill, type State } from './ui.ts';

const LOOK = (touch: boolean) => `old ${touch ? 'the eye' : 'Q'} to look behind you`,
  THUMBS = matchMedia('(pointer: coarse)').matches,
  /** Brake and backflip were once done with both thumbs. Whoever learnt that is shown the swipe. */
  own = (k: string) => (THUMBS && (k === 'flip' || k === 'brake') ? `${k}-swipe` : k);

export class Guidance {
  gradedUntil = 0;
  quiz(sim: Sim, state: State, seed: number, renderer: WebGLRenderer, mates: readonly { who: Partner }[]) {
    const gates = sim.track.course.startups?.gates;
    if (!gates?.length) return;
    const count = sim.answers.length,
      graded = sim.t < this.gradedUntil && count > 0,
      index = graded ? count - 1 : count,
      gate = gates[index];
    if (state !== 'race' || sim.crash > 0 || !gate || (!count && gate.s - sim.loc.s > 74)) {
      ui.quiz(null);
      return;
    }
    // After the first one, the next question follows at once, however far its doors are: more time to read it.
    const question = QUESTIONS[gate.q],
      who = mates[index % 2]?.who ?? null,
      answer = graded ? sim.answers[index] : null,
      cross = !!answer && !answer.ok,
      mood = cross && who && pictured(who, 'angry') ? 'angry' : 'happy', // the angry one may still be on its way
      face = who && pictured(who, mood) ? portrait(renderer, who, mood) : null;
    let lane = 0;
    gate.doors.forEach((d, k) => {
      if (Math.abs(d - sim.loc.d) < Math.abs(gate.doors[lane] - sim.loc.d)) lane = k;
    });
    const shut = sim.track.draw.mode === 'hard' && !answer && gate.s - sim.loc.s > REVEAL;
    ui.quiz({
      key: `${index}${seed}${mood}${!!face}${shut}`,
      name: who ? first(who) : 'Question',
      face,
      ask: question.ask,
      say: gate.order.map((k) => (shut ? '?' : question.say[k])),
      lane: answer ? answer.door : lane,
      right: answer ? gate.right : -1,
      left: STRIKES - sim.wrong,
    });
  }
  /** `after`: a friend is behind you, out of sight. */
  hint(sim: Sim, pack: Pack | Chasers | null, after = false, touch = false) {
    const track = sim.track,
      startups = track.course.startups,
      known = this.known,
      distance = sim.loc.s;
    if (startups?.bell && !sim.crash && distance > startups.bell.s - 95 && distance < startups.bell.s - 8) {
      ui.hint('Go fast, straight up the middle, and through the bell');
      return;
    }
    const gate = startups?.gates[sim.answers.length];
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
      if (!(known.flip && known.spin) && startups.down && soon(startups.down)) {
        ui.hint('Your startup is on Reddit. Orange arrow for upvotes, purple slows you down');
        return;
      }
    }
    if (after && !known.back && !sim.air && this.told < 5) {
      this.told += 1 / 60;
      ui.hint(`H${LOOK(touch)}`);
      return;
    }
    ui.hint('');
  }

  /** While a match counts down: something you would not find out by yourself. Before every match, and before every level until you have tried it. */
  tip(level: number, touch: boolean) {
    ui.hint(level === 1 || !this.known.back ? `Tip: h${LOOK(touch)}` : '');
  }

  /** Seconds the hint about looking behind has been up. */
  private told = 0;
  /** The control being asked for, the one just learnt (shown a moment longer), and how long each has been up this ride. */
  private ask: Skill | null = null;
  private praise = 0;
  private shown: Partial<Record<Skill, number>> = {};
  private held: Partial<Record<Skill, number>> = {};
  private flew = false;
  private easing = false;
  private lessons = { flip: 0, spin: 0 };
  /** Until you have heard of the jump, there is no point in showing when it is ready. */
  get jumps() {
    return this.known.jump || this.ask === 'jump';
  }
  fresh() {
    if (this.shown.brake) this.known.brake = true;
    this.ask = null;
    this.praise = 0;
    this.shown = {};
    this.held = {};
    this.flew = false;
    ui.press(null);
  }
  /**
   * Shows the one key that is useful right now, until you have used it. Never shown again after that.
   * Returns how fast time should run: the first ramps give you time to read, when you ride alone.
   */
  coach(sim: Sim, inp: Input, dt: number, alone: boolean): number {
    const known = this.known,
      down = [
        inp.tuck ? 'W' : '',
        inp.brake ? 'S' : '',
        inp.steer < 0 ? 'A' : inp.steer > 0 ? 'D' : '',
        sim.rest > 2.6 ? 'Space' : '',
      ],
      did = (k: Skill, on: boolean, need = 0.15) => {
        if (known[k]) return;
        this.held[k] = on ? (this.held[k] ?? 0) + dt : 0;
        if (this.held[k]! > need) this.master(k);
      };
    if (!sim.crash) {
      did('steer', !sim.air && !!inp.steer);
      // Holding W does not tell you what it does, so it only counts once you have had time to read the hint.
      did('fast', (this.shown.fast ?? 0) > 1.4 && inp.tuck && sim.tucking && sim.v > 8, 0.3);
      did('brake', sim.braking);
      did('flip', sim.flip > 5, 0);
      did('spin', Math.abs(sim.spin) > 5, 0);
    }
    const took = sim.air && !this.flew && sim.ramped;
    this.flew = sim.air;
    if (this.praise > 0 && (this.praise -= dt) > 0 && (known.flip || !sim.launching)) {
      ui.press(this.ask, down, true);
      return 1;
    }
    let ask: Skill | null = null,
      pace = 1;
    if (sim.crash || sim.finished) ask = null;
    else if (!known.flip && sim.launching) {
      ask = 'flip';
      if (sim.climbing) pace = 0.2;
    } else if (!known.flip && sim.air && this.ask === 'flip' && (sim.flip > 0.2 || sim.airLeft > 0.7)) {
      ask = 'flip';
      pace = sim.flip > 0.2 ? 0.55 : 0.2;
    } else if (known.flip && !known.spin && took && sim.airLeft > 0.85) {
      ask = 'spin';
      pace = 0.14;
    } else if (this.ask === 'spin' && sim.air && !known.spin && sim.flip < 0.2) {
      const going = Math.abs(sim.spin) > 0.2;
      if (going || sim.airLeft > 0.72) {
        ask = 'spin';
        pace = going ? 0.55 : 0.14;
      }
    } else if (!sim.air) ask = this.next(sim, dt);
    this.ask = ask;
    ui.press(ask, down);
    if (!alone || pace === 1) {
      this.easing = false;
      return 1;
    }
    // Whoever lets the first few go by is not interested: the key still shows, but time runs on.
    const k = ask as 'flip' | 'spin';
    if (!this.easing) this.lessons[k]++;
    this.easing = true;
    return this.lessons[k] > 3 ? 1 : pace;
  }
  /** On the flat: steering first, then speed, then the jump, then the brake. Each for a few seconds, with the road ahead clear. */
  private next(sim: Sim, dt: number): Skill | null {
    const known = this.known,
      track = sim.track,
      ahead = (s: number, m: number) => s > sim.loc.s - 1 && s < sim.loc.s + m;
    if (!known.steer) return 'steer';
    const inTheWay =
      !known.jump &&
      !sim.rest &&
      track.moving.some((c) => (c.scooter || c.cart || (c.beast && !c.pen)) && ahead(track.carAt(c, sim.t), 40));
    if (inTheWay) return 'jump';
    // Nothing new when a ramp is close: there would be no time to read it.
    const bed = track.course.startups?.bed,
      lips = bed ? [...track.ramps, bed] : track.ramps,
      near = lips.some((r) => ahead(r.s, sim.v * 3.2));
    if (sim.launching || lips.some((r) => ahead(r.s, sim.v * 1.3))) return null;
    const free: [Skill, boolean, number][] = [
      ['fast', sim.v > 6, 2.2], // early, as most have just pressed W to start. Again later if they let it go by
      ['jump', sim.t > 2.5 && !sim.rest, 6],
      ['fast', sim.v > 8.5 && (known.jump || (this.shown.jump ?? 0) > 6), 5],
      ['brake', sim.v > 13 && known.fast, 3], // once, ever: most rides do not need it
    ];
    for (const [k, ok, long] of free) {
      const up = this.shown[k] ?? 0;
      if (known[k] || !ok || up > long || (this.ask !== k && (near || up > long - 1))) continue;
      this.shown[k] = up + dt;
      if (k === 'brake' && !up) this.note(k);
      return k;
    }
    return null;
  }
  jumped() {
    this.master('jump');
  }
  private master(k: Skill) {
    if (this.known[k]) return;
    this.learn(k);
    if (this.ask === k) this.praise = 0.6;
  }
  private known = {
    // The first players had one note for all the tricks. Whoever has jumped or flipped has been steering for a while.
    flip: this.knows(own('flip')) || (!THUMBS && this.knows('trick')),
    spin: this.knows('spin') || this.knows('trick'),
    jump: this.knows('jump'),
    steer: this.knows('steer') || this.knows('trick'),
    fast: this.knows('fast') || this.knows('trick'),
    brake: this.knows(own('brake')) || (!THUMBS && this.knows('trick')),
    answer: this.knows('answer'),
    mute: this.knows('mute'),
    terms: this.knows('terms'),
    back: this.knows('back'),
  };
  private knows(k: string) {
    try {
      return !!localStorage.getItem('hb-known-' + k);
    } catch {
      return false;
    }
  }
  learn(k: Skill | 'answer' | 'mute' | 'terms' | 'back') {
    if (this.known[k]) return;
    this.known[k] = true;
    this.note(k);
  }
  /** For the next visit. */
  private note(k: string) {
    try {
      localStorage.setItem('hb-known-' + k, '1');
      localStorage.setItem('hb-known-' + own(k), '1');
    } catch {
      /* private mode */
    }
  }
}
