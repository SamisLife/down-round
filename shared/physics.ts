// A bicycle at a fixed 60 Hz tick. It turns by leaning, its tyres share one budget of grip between turning and braking, the ground
// can only push (never pull), and hitting something changes your velocity the way a bump does. SI units, no rendering, no randomness.
import { CAR, CART, SCOOTER, BULL, BEAR, PEN_BEAR, CANDLE_HALF_WIDTH } from './dimensions.ts';
import type { Loc, Track } from './track.ts';
import type { Gate } from './course.ts';
import { candleAt, coinAt, coinDown, sheetAt } from './course.ts';
import { LEFT, STAKE } from './terms.ts';
import { METEOR, SOUND, blow, under } from './storm.ts';
import { STRIKES } from './questions.ts';
import { fallCost, pay } from './match.ts';

export const TICK = 1 / 60;
/** Bump this when a change makes old times unfair: each course version has its own leaderboard. */
export const COURSE = 2;
/** Seconds before your legs have another jump in them. */
export const JUMP_REST = 3;
/** `hop` is true for the tick in which the rider springs. In the air, steer spins, brake flips and tuck stretches out. */
export interface Input {
  steer: number;
  tuck: boolean;
  brake: boolean;
  hop?: boolean;
}
export type SimEvent =
  | 'crash'
  | 'scrape'
  | 'bump'
  | 'near'
  | 'land'
  | 'hop'
  | 'rested' // ready to jump again
  | 'tired' // asked to jump too soon
  | 'air'
  | 'finish'
  | 'kerb'
  | 'roof'
  | 'style'
  | 'sketchy'
  | 'boxed'
  | 'bounce'
  | 'fund'
  | 'down'
  | 'demo'
  | 'coin'
  | 'judges'
  | 'knock'
  | 'right'
  | 'wrong'
  | 'mute'
  | 'signed'
  | 'diluted'
  | 'ring'
  | 'soft'
  | 'splash';
export interface Style {
  name: string;
  pts: number;
  chain: number;
}

/** Rider and bike: 86 kg. Air drag is 0.5 * rho * CdA / m, upright and tucked; `legs` is a hard 480 W, `sprint` what a rider on a roll finds. */
export const BIKE = {
  mu: 1.08,
  muBrick: 0.98,
  leanRate: 4.6,
  leanSnap: 11,
  turnMax: 2.5,
  roll: 0.07,
  dragUp: 0.004,
  dragTuck: 0.0023,
  legs: 5.6,
  launch: 3.0,
  cadence: 11,
  brake: 7.4,
  sprint: 3.2,
  hop: 5.2,
};
/** Tricks, in radians a second. A full turn takes about 0.85 s. */
/** Seconds before a ramp in which the brake key already means a backflip. */
export const RUNUP = 1;
const SPIN = 8.2,
  FLIP = 8.4,
  /** A second one goes faster: you pull in tight. */ TIGHT = 12.2,
  TAU = Math.PI * 2;
const G = 9.81,
  RIDER_R = 0.36,
  /** Half a bike and a little: how far off to the side still counts as over it. */ LEAP = 0.65,
  CRASH_TIME = 1.25,
  MATCH_CRASH = 2.1, // long enough to see it, and with getting up again about three seconds
  CONTACT = 0.05,
  CAR_H = 1.45,
  CHAIN_TIME = 4.5,
  BIKE_L = 1.05,
  BIKE_R = 0.66; // two bikes side by side touch at BIKE_R, nose to tail at BIKE_L + BIKE_R
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export type Why =
  | 'partner'
  | 'friend'
  | 'dasher'
  | 'car'
  | 'wall'
  | 'pole'
  | 'tree'
  | 'desk'
  | 'coin'
  | 'investors'
  | 'landing'
  | 'cart'
  | 'whale'
  | 'answer'
  | 'terms'
  | 'bear'
  | 'bull'
  | 'candle'
  | 'meteor'
  | 'quake';
// Incoming motion before touch() redirects the bike. The wreck needs the
// approach velocity and outward normal, including motion of the other rider.
export interface Impact {
  vx: number;
  vy: number;
  vz: number;
  nx: number;
  nz: number;
  speed: number;
}
/** A friend on the same street, as this page believes they are right now: they are really being ridden somewhere else. */
export interface Other {
  s: number;
  d: number;
  y: number;
  /** Along and across the street, in m/s. */
  vs: number;
  vd: number;
}
/** What one friend does to another: the change of speed along and across the street, how hard, and whether that puts them on the road. */
export interface Push {
  vs: number;
  vd: number;
  into: number;
  fall: boolean;
}
/** Where two bikes touch, `ds` along and `dd` across from the other one: which way that pushes, and how deep they are in each other. */
function touching(ds: number, dd: number) {
  const q = clamp(ds, -BIKE_L, BIKE_L),
    far = Math.hypot(ds - q, dd);
  return { ns: far > 1e-3 ? (ds - q) / far : 0, nd: far > 1e-3 ? dd / far : 1, deep: BIKE_R - far };
}
/** How much speed changes hands: a little springy, and side by side you put your elbow into it. */
const shove = (into: number, nd: number) => into * 0.68 + (into > 0.4 && Math.abs(nd) > 0.5 ? 0.45 : 0);
/** Harder than this, and it ends on the road: across, and nose to tail. */
const HARD = { side: 2.5, tail: 4.6 },
  /** Nobody is pushed off in the first seconds, when everyone is side by side, nor right after the last time. */
  MERCY = 4;
export class Sim {
  impact: Impact | null = null;
  x = 0;
  y = 0;
  z = 0;
  v = 0; // speed along the direction of travel, m/s
  travel = 0; // direction of travel, radians: 0 = +x (east), positive turns right
  yaw = 0; // where the bike points
  vy = 0;
  lean = 0; // radians from upright, positive to the right
  leanV = 0;
  load = 0; // share of the tyres' grip in use, 0..1
  press = 1; // how hard the road pushes back, in units of weight: light over a crest, heavy in a dip
  bump = 0; // suspension travel, -1 (hanging) .. 1 (bottomed), for the eyes and ears
  private bumpV = 0;
  steer = 0; // smoothed input
  boost = 0; // seconds of sprint left
  crash = 0; // seconds of wipeout left
  crashes = 0;
  crashSpin = 0;
  tucking = false;
  braking = false;
  air = false;
  airTime = 0;
  spin = 0;
  flip = 0;
  stretch = 0; // the trick under way: turn, backflip (radians) and superman (0..1)
  score = 0;
  chain = 0;
  chainT = 0;
  styles: Style[] = []; // what earned points this tick
  t = 0; // seconds since the drop-in
  tick = 0;
  finished = 0; // finish time in seconds, 0 while racing
  topSpeed = 0;
  loc: Loc = { s: 0, d: 0, tx: 1, tz: 0, hw: 0 };
  events: SimEvent[] = [];
  readonly track: Track;
  private passed = new Set<number>();
  private grace = 0;
  private hopWait = 0;
  private hopped = 0;
  rest = 0; // seconds until you can jump again
  private twist = 0; // a knock turns your path at once; the bike and body follow over a few frames
  private spinV = 0;
  private flipV = 0;
  private whip = 0;
  private stretchT = 0;
  private away = { steer: 0, tuck: false, brake: false };
  /** W has been down since before the ramp, perhaps only for speed: any other trick goes first. */ private carried = false;
  private over = -1;
  private onRoof = false;
  private from = '';
  private fromPts = 0;
  private stage = false;
  private big = false;
  /** What this jump has cleared so far, and how many of each. */ private leapt = new Map<string, number>();
  private sprung = false;
  /** Fell into the cardboard box. */ boxed = false;
  private mark = -9;
  private held = 0;
  private dodge = 1;
  private squeeze = 0; // going nowhere? try the other way round
  private lastStyle = '';
  private repeat = 0;
  private bend = 0;
  private bendSlow = 99;
  private bendClean = true;

  /** One fall ends the run: no getting up. */ final = false;
  /** A match with friends: a fall costs time and money, and you ride on. */ match = false;
  /** Points the last fall took. */ lost = 0;
  /** In a match: how many seconds ago the first of the others was at this spot. 0: nobody was yet. */ behind = 0;
  /** What put you on the ground, and which one of them (1000 and up: traffic). */ why: Why | '' = '';
  hitId = -1;
  /** The interview: which door you took at each question (-1: none of them), and how many were wrong. */ answers: {
    gate: number;
    door: number;
    ok: boolean;
  }[] = [];
  wrong = 0;
  /** Series A: how much of the company is still yours, in percent, and what you have put your name to. */ own = 100;
  papers: { good: boolean; terms: number; t: number }[] = [];
  /** The IPO: you went through the bell. */ rang = false;
  /** Only another rider can put this one on the ground. */ steady = false;
  /** The rider who put you on the ground, or -1. */ felledBy = -1;
  private shoved = 0;
  private shover = -1; // still wobbling from a knock: a fall now is that rider's doing

  constructor(track: Track, lane = 0, ahead = 0) {
    this.track = track;
    const p = track.point(track.start + ahead, lane),
      a = track.at(track.start + ahead);
    this.x = p.x;
    this.y = p.y;
    this.z = p.z;
    this.travel = this.yaw = Math.atan2(a.tz, a.tx);
    track.locate(this.x, this.z, track.start + ahead, this.loc);
    this.v = 2.5;
    track.forget();
  }

  /** Seconds until the wheels touch down again, if the slope stays as it is. */
  get airLeft() {
    const g = this.track.height(this.loc.s, this.loc.d),
      rel = this.vy - this.slope() * this.v;
    return (rel + Math.sqrt(Math.max(0, rel * rel + 2 * G * Math.max(0, this.y - g)))) / G;
  }
  /** This flight began on a ramp or the mattress. */
  get ramped() {
    return this.air && !!this.from;
  }
  /** Wheels on the slope of a ramp, or a moment from the mattress. */
  get climbing() {
    const l = this.loc,
      bed = this.track.course.startups?.bed;
    return (
      this.launching &&
      (this.track.ramp(l.s, l.d) > 0.04 ||
        (!!bed && l.s > bed.s - this.v * 0.2 && l.s < bed.s + bed.len && Math.abs(l.d - bed.d) < bed.w / 2))
    );
  }
  /** On a ramp or the mattress, or about to be: it is `RUNUP` seconds away and straight ahead. Holding the brake here means a backflip, not stopping. */
  get launching() {
    const l = this.loc,
      ahead = Math.max(3, this.v * RUNUP),
      on = (z: { s: number; len: number; d: number; w: number }) =>
        l.s > z.s - ahead && l.s < z.s + z.len + 0.3 && Math.abs(l.d - z.d) < z.w / 2;
    if (this.air || this.crash > 0) return false;
    const bed = this.track.course.startups?.bed;
    return (!!bed && on(bed)) || this.track.ramps.some((r) => !!r.name && on(r));
  }
  /** Rise per metre in the direction you are going. The inside of a bend is steeper than the middle of the road. */
  private slope() {
    const l = this.loc,
      off = wrap(Math.atan2(l.tz, l.tx) - this.travel);
    return (this.track.grade(l.s) * Math.cos(off)) / Math.max(0.45, 1 - l.d * this.track.curvature(l.s));
  }

  step(inp: Input) {
    const dt = TICK,
      k = BIKE,
      tr = this.track,
      loc = this.loc;
    this.events.length = 0;
    this.styles.length = 0;
    this.tick++;
    this.t = this.tick * TICK;
    if (this.grace > 0) this.grace -= dt;
    if (this.pushed > 0) this.pushed -= dt;
    if (this.shoved > 0 && !this.crash && (this.shoved -= dt) <= 0) this.style('Networking', 80); // bumped an investor and stayed up
    this.twist -= clamp(this.twist * dt * 8, -dt * 8.5, dt * 8.5);
    if (this.crash > 0) return this.tumble(dt);
    if (!this.steady) tr.notice(loc.s, loc.d, this.t, this.v);
    this.impact = null;
    if (this.chainT > 0 && !this.air && (this.chainT -= dt) <= 0) {
      this.chain = 0;
      this.lastStyle = '';
    }

    this.steer += clamp((this.air ? 0 : inp.steer) - this.steer, -dt * 8, dt * 8);
    const off = wrap(Math.atan2(loc.tz, loc.tx) - this.travel),
      brick = tr.isCrooked(loc.s),
      slope = this.slope();
    if (this.rest > 0 && (this.rest = Math.max(0, this.rest - dt)) === 0) this.events.push('rested');
    this.hopWait = inp.hop ? 0.13 : this.hopWait - dt;
    if (inp.hop && this.rest > 0.13) this.events.push('tired');
    if (this.hopped > 0) this.hopped -= dt;
    const brake = inp.brake && !this.launching;
    this.tucking = inp.tuck && !inp.brake && (!this.air || this.stretch > 0.3);
    this.braking = brake && !this.air;
    if (!this.air) {
      if (this.boost > 0) this.boost -= dt;
      this.flip *= 1 - dt * 9;
      this.stretch *= 1 - dt * 11;
      const v = Math.max(this.v, 1.5),
        grip =
          (brick ? k.muBrick : k.mu) *
          G *
          tr.course.grip *
          (this.afloat ? 0.55 : 1) *
          clamp(0.5 + 0.5 * this.press, 0.5, 1.2);
      // --- steering asks for a sideways pull; the bike has to lean over before it gets it
      const past = clamp((Math.abs(off) - 1.15) / 0.45, 0, 1),
        away = this.steer * off < 0 ? 1 - past : 1; // turned right across the street, the bike will not go on round to face uphill
      const hands = Math.max(past, 1 - Math.min(1, Math.abs(inp.steer))),
        home = clamp(off, -0.6, 0.6) * hands * (brick ? 1.1 : 1.8) * v; // hands off, it drifts back to the line of the street
      const want = clamp(this.steer * away * Math.min(grip * 0.97, v * k.turnMax) + home, -grip, grip);
      const over = clamp(k.leanSnap * (Math.atan(want / G) - this.lean), -k.leanRate, k.leanRate);
      this.leanV += (over - this.leanV) * Math.min(1, dt * 26);
      this.lean += this.leanV * dt;
      let side = Math.tan(this.lean) * G;
      // --- one budget of grip: braking hard in a bend makes the bike run wide
      let stop = brake ? k.brake * Math.min(1, this.press) : 0;
      const use = Math.hypot(side, stop) / grip;
      if (use > 1) {
        side /= use;
        stop = Math.max(stop / use, stop * 0.55);
      }
      this.load = Math.min(1, Math.hypot(side, stop) / grip);
      const turn = Math.min(k.turnMax * 1.15, v / 1.1);
      this.travel += clamp(side / v, -turn, turn) * dt;

      // --- speed
      let a =
        (-G * slope) / Math.sqrt(1 + slope * slope) -
        k.roll * this.press -
        (this.tucking ? k.dragTuck : k.dragUp) * this.v * this.v;
      const ramp = (tr.ramp(loc.s + 0.3, loc.d) - tr.ramp(loc.s - 0.3, loc.d)) / 0.6;
      if (ramp > 0) a -= G * ramp * Math.cos(off);
      if (this.v < k.cadence && !brake)
        a += Math.min(k.launch, k.legs / v) * (this.tucking ? 0.55 : 1) * (1 - Math.max(0, this.v - 8) / 5);
      if (this.boost > 0 && !brake) a += k.sprint * clamp((23 - this.v) / 6, 0, 1);
      a -= stop;
      if (Math.abs(loc.d) > loc.hw && !brick && this.crossingFar(loc.s)) a -= 1.0; // rough pavement
      if (tr.course.startups) a += this.surface();
      if (this.afloat && this.v > 6) a -= 8.5;
      this.v = Math.max(brake ? 0 : 0.6, this.v + a * dt);
    } else this.fly(inp, dt);
    this.yaw = this.travel + this.steer * 0.05 + this.twist + this.spin;
    this.topSpeed = Math.max(this.topSpeed, this.v);

    // --- move
    this.x += Math.cos(this.travel) * this.v * dt;
    this.z += Math.sin(this.travel) * this.v * dt;
    const s0 = loc.s,
      wasOut = Math.abs(loc.d) > loc.hw,
      g0 = tr.height(loc.s, loc.d);
    tr.locate(this.x, this.z, s0, loc);
    if (loc.s > this.mark + 0.8 || loc.s < this.mark - 3 || inp.brake) {
      this.mark = loc.s;
      this.held = 0;
      this.dodge = 1;
    } else if ((this.held += dt) > 1) {
      this.held = -0.8;
      if (this.dodge < 0) this.squeeze = 1.4;
      this.dodge = -this.dodge;
    }
    if (this.squeeze > 0) {
      this.squeeze -= dt;
      const to = (tr.isCrooked(loc.s) ? -1.4 : 0) - loc.d;
      this.shift(0, clamp(to, -dt * 3, dt * 3));
    } // wedged between two cars: walk the bike out
    if (tr.course.storm && !this.steady) this.weather(s0, dt);
    if (this.crash > 0) return;
    this.collide();
    if (this.crash > 0) return;
    if (!wasOut && Math.abs(loc.d) > loc.hw && !tr.isCrooked(loc.s) && this.crossingFar(loc.s) && !this.air)
      this.events.push('kerb');
    this.bends();

    // --- height: gravity always pulls, the road only pushes. Where it drops away faster than you fall, you fly.
    const g = tr.height(loc.s, loc.d),
      rate = clamp((g - g0) / dt, -14, 6.5),
      was = this.vy;
    const skim =
      this.air && !this.sprung && !this.from && this.y - g < 0.22 && Math.abs(this.spin) + Math.abs(this.flip) < 0.2; // a hand's breadth off the road at a crest is still on it, as far as your legs are concerned
    if (this.hopWait > 0 && (!this.air || skim) && this.hopped <= 0 && !this.rest) {
      this.hopWait = 0;
      this.rest = JUMP_REST;
      this.hopped = 0.3;
      this.vy = Math.max(this.vy, rate) + clamp(k.hop - Math.max(0, rate - this.slope() * this.v), 2.2, k.hop);
      /* a ramp already does part of the work */ this.y = Math.max(this.y, g) + CONTACT + 0.01;
      this.takeoff(inp);
      this.sprung = !this.from;
      this.events.push('hop');
    } else this.vy -= G * dt;
    this.y += this.vy * dt;
    if (this.y <= g + (this.air ? 0 : 0.004)) {
      const fall = rate - this.vy;
      this.y = Math.min(g, this.y + 0.11);
      /* over a hard edge the wheel climbs, it does not jump */ this.vy = this.air ? rate : Math.max(rate, this.vy);
      if (this.air) {
        if (!this.land(fall, slope, was - G * dt)) return;
      } else {
        this.press += (clamp((this.vy - was) / dt / G + 1, 0, 2.4) - this.press) * dt * 9;
        this.bumpV += clamp((this.vy - was) * 1.4, -1.6, 1.6);
      }
    } else if (!this.air) {
      this.press += (0 - this.press) * dt * 9;
      if (this.y > g + CONTACT) this.takeoff(inp);
    }
    if (this.air) {
      const T = this.airTime;
      this.airTime += dt;
      if (T < 0.24 && this.airTime >= 0.24) this.events.push('air');
    }
    if (tr.course.startups) this.pieces(inp);
    if (this.crash > 0) return;
    // Suspension: a damped spring fed by the road, brick chatter and hard cornering.
    const chat = this.air
      ? 0
      : (tr.isCrooked(loc.s) ? 0.9 : 0.35) *
        Math.min(1, this.v / 9) *
        Math.sin(loc.s * 9.1) *
        Math.sin(loc.s * 3.7 + loc.d * 5);
    this.bumpV +=
      (-190 * (this.bump - (this.air ? -0.5 : 0.18 * Math.abs(Math.tan(this.lean)) + (this.braking ? 0.3 : 0))) -
        17 * this.bumpV +
        chat * 60) *
      dt;
    this.bump = clamp(this.bump + this.bumpV * dt, -1, 1);
    if (!this.finished && loc.s >= tr.finish) {
      // Interpolate inside the tick so times are honest to the millisecond.
      const f = clamp((tr.finish - s0) / Math.max(1e-6, loc.s - s0), 0, 1);
      this.finished = Math.round((this.t - TICK + f * TICK) * 1000) / 1000;
      this.events.push('finish');
    }
  }

  // ---------- in the air ----------
  private takeoff(inp: Input) {
    this.from = '';
    this.stage = this.big = false;
    this.leapt.clear();
    this.sprung = false;
    for (const r of this.track.ramps)
      if (
        r.name &&
        this.loc.s > r.s + r.len * 0.6 &&
        this.loc.s < r.s + r.len + 1.2 &&
        Math.abs(this.loc.d - r.d) < r.w / 2 + 0.2
      ) {
        this.from = r.name;
        this.fromPts = r.pts!;
        this.stage = r.look === 'stage';
        this.big = r.look === 'bell';
      }
    this.air = true;
    this.airTime = 0;
    this.spinV = this.flipV = this.whip = this.stretchT = 0;
    this.onRoof = false;
    // Held up a ramp, S and W go straight into their trick. After a hop from the flat they have to be pressed again, and A and D always: until then they steer.
    const ramp = !!this.from;
    this.away = { steer: Math.sign(inp.steer), tuck: inp.tuck && !ramp, brake: inp.brake && !ramp };
    this.carried = inp.tuck && ramp;
  }
  /** Nothing to push against: the bike keeps its line. Keys pressed after take-off are tricks, and so are W and S held off a ramp; let go and it squares up to land. */
  private fly(inp: Input, dt: number) {
    const w = this.away,
      left = this.airLeft;
    if (Math.sign(inp.steer) !== w.steer) w.steer = 0;
    if (!inp.tuck) w.tuck = this.carried = false;
    if (!inp.brake) w.brake = false;
    // Close to landing the rider always looks for the ground. A spin that will not come round is brought back in time; a flip is a commitment.
    const turn = (a: number, v: number, dir: number, rate: number, need: number, safe: boolean): [number, number] => {
      const part = ((Math.abs(a) % TAU) + TAU) % TAU,
        makes = !safe || (TAU - part) / rate < left + 0.08 || part / 8.5 < left - 0.24,
        again = safe || Math.abs(a) < 3 || part > 0.6 || left > (TAU - part) / TIGHT + 0.1, // still holding after one flip: go round again if there is time
        go = dir !== 0 && left > 0.24 && makes && again && (left > need || Math.abs(a) > 0.3),
        goal = TAU * Math.round(a / TAU + 0.12 * Math.sign(v)),
        to = go ? dir * rate : clamp((goal - a) * 11, -9.5, 9.5);
      v += (to - v) * Math.min(1, dt * (go ? 10 : 16));
      return [a + v * dt, v];
    };
    [this.spin, this.spinV] = turn(
      this.spin,
      this.spinV,
      !w.steer && Math.abs(inp.steer) > 0.3 ? Math.sign(inp.steer) : 0,
      SPIN,
      0.4,
      true,
    );
    // Once round and still holding: as fast as it takes to come round again before the ground does.
    const more = this.flip > TAU * 0.97 ? TAU - (this.flip % TAU) : 0,
      pull = this.flip > TAU ? clamp(more / Math.max(0.05, left - 0.1), FLIP, TIGHT) : FLIP;
    [this.flip, this.flipV] = turn(this.flip, this.flipV, !w.brake && inp.brake ? 1 : 0, pull, 0.68, false);
    this.whip = Math.max(this.whip, Math.abs(this.spin));
    const other =
        inp.brake || (!w.steer && Math.abs(inp.steer) > 0.3) || Math.abs(this.spin) + Math.abs(this.flip) > 0.2,
      reach = inp.tuck && !w.tuck && !(this.carried && other);
    this.stretch += ((reach && left > 0.2 ? 1 : 0) - this.stretch) * Math.min(1, dt * 11);
    if (this.stretch > 0.6) this.stretchT += dt;
    this.travel += inp.steer * 0.1 * dt;
    this.leanV = 0;
    this.lean *= 1 - dt * 2.5;
    this.load = 0;
    this.press *= 1 - dt * 9;
    this.v = Math.max(1, this.v - BIKE.dragUp * this.v * this.v * dt);
  }
  /** Touchdown. Returns false if it ends on the ground. */
  private land(fall: number, slope: number, down: number) {
    const z = this.track.course.startups?.soft;
    if (z && this.loc.s > z.s && this.loc.s < z.s + z.len && Math.abs(this.loc.d) < z.w / 2 + 0.4) {
      fall = Math.min(fall, 4.5);
      this.events.push('soft');
    }
    const err = Math.max(Math.abs(wrap(this.spin)), Math.abs(wrap(this.flip))),
      T = this.airTime;
    this.air = false;
    this.bumpV += Math.min(16, Math.max(0, fall) * 3.4);
    this.press = 1.6;
    if ((err > 1.3 || fall > 10.5) && this.grace <= 0) {
      this.impact = { ...this.contact(0, 0, Math.max(0, fall)), vy: down };
      this.wipeout('landing');
      return false;
    }
    this.hopped = T > 0.3 ? 0.2 : 0;
    const plain = this.sprung && !this.leapt.size && !this.onRoof && this.over < 0; // a jump over nothing
    const turns = Math.round(Math.abs(this.spin) / TAU),
      flips = Math.round(this.flip / TAU),
      rough = err > 0.65 || this.stretch > 0.55,
      got: [string, number][] = [];
    this.twist += wrap(this.spin);
    this.spin = 0;
    this.flip = wrap(this.flip);
    this.airTime = 0;
    this.stretch = Math.min(this.stretch, 0.5);
    if (flips) got.push([flips > 1 ? 'Double backflip' : 'Backflip', flips > 1 ? 1000 : 400]);
    if (turns) got.push([String(turns * 360), turns > 1 ? 800 : 300]);
    else if (this.whip > 0.85) got.push(['Whip', 70]);
    if (this.stretchT > 0.22) got.push(['Superman', 160]);
    if (this.onRoof) got.push(['Car hop', 250]);
    else if (this.over >= 0) got.push(['Over a car', 180]);
    if (this.from && T > 0.3) got.push([this.from, this.fromPts]);
    const demo = !!this.from && this.stage && T > 0.3;
    this.from = '';
    for (const [what, n] of this.leapt)
      got.push([n > 1 ? `Over ${n} ${what}s` : `Over a${what === 'asteroid' ? 'n' : ''} ${what}`, 220 * n]);
    if (T > 0.72 && !this.sprung) got.push(['Air', Math.round(T * 8) * 10]);
    this.over = -1;
    // The slope catches you: speed along it is kept (falling onto a downhill gives some back), speed into it goes into arms and legs.
    this.v = Math.max(1, this.v + (down * slope - this.v * slope * slope) / (1 + slope * slope));
    if (T > 0.2) {
      this.events.push('land');
      this.v *= 1 - clamp((fall - 5) * 0.012, 0, 0.06);
    }
    if (rough) {
      this.events.push('sketchy');
      this.v *= 0.93;
    }
    const real = got.filter((q) => q[0] !== 'Air'),
      pts =
        got.reduce((a, q) => a + q[1], 0) *
        (real.length > 1 ? 1.25 : 1) *
        (rough ? 0.5 : 1) *
        (demo || this.big ? 2 : 1); // the investors score double
    if (plain && got.length) {
      this.lastStyle = 'plain';
      this.style('plain', 10, 0.05, real.map((q) => q[0]).join(' + '));
    } // tricks pay when there is something under you
    else if (got.length)
      this.style(
        (rough ? 'Sketchy ' : '') + (real.length ? real.map((q) => q[0]).join(' + ') : 'Big air'),
        Math.round(pts / 10) * 10,
      );
    if (demo) {
      this.judged = Math.max(3, Math.min(10, Math.round(3 + pts / 330)));
      this.events.push('demo');
    }
    return true;
  }
  /** Marks out of ten from the investors, once you have landed. */ judged = 0;
  private once(id: number) {
    if (this.passed.has(id)) return false;
    this.passed.add(id);
    return true;
  }
  /** Funding strips push, the downvote drags. */
  private surface() {
    const S = this.track.course.startups!,
      l = this.loc,
      on = (z: { s: number; len: number; d: number; w: number }) =>
        l.s > z.s && l.s < z.s + z.len && Math.abs(l.d - z.d) < z.w / 2;
    S.pads.forEach((p, i) => {
      if (on(p) && this.once(3000 + i)) {
        this.style('Funded', 60, 1.25);
        this.events.push('fund');
      }
    });
    S.mutes.forEach((p, i) => {
      if (on(p) && this.once(3500 + i)) {
        this.style('Muted the chat', 150, 0.6);
        this.events.push('mute');
      }
    });
    if (!S.down || !on(S.down)) return 0;
    if (this.once(3100)) this.events.push('down');
    return this.v > 4 ? -11 : 0;
  }
  /** Up to the hubs in water. */
  private afloat = false;
  /** Hard: what the storm does to you between `s0` and here. */
  private weather(s0: number, dt: number) {
    const W = this.track.course.storm!,
      l = this.loc,
      high = this.y - this.track.height(l.s, l.d),
      safe = this.grace > 0;
    for (const g of W.gusts) {
      const w = blow(g, l.s);
      if (w) this.shift(0, w * dt);
    }
    this.afloat = false;
    W.floods.forEach((f, i) => {
      if (under(f, l.s, l.d) && high < 0.3) {
        this.afloat = true;
        if (this.once(3600 + i)) this.events.push('splash');
      } else if (s0 <= f.s + f.len && l.s > f.s + f.len && this.once(3600 + i)) this.style('Stayed dry', 100, 0.6);
    });
    W.cracks.forEach((q, i) => {
      if (q.open === undefined || s0 > q.s || l.s <= q.s || !this.once(3650 + i)) return;
      if (l.d * q.side > SOUND) return;
      if (this.air && high > 0.12) this.style('Jumped the fault line', 200, 0.8);
      else if (!safe) this.wipeout('quake');
    });
    W.meteors.forEach((m, i) => {
      if (!m.fell || this.crash) return;
      const ds = l.s - m.s,
        dd = l.d - m.fell.d;
      if (this.t >= m.fell.t && this.t - dt < m.fell.t && Math.hypot(ds, dd) < METEOR.blast && high < 2.5 && !safe)
        this.wipeout('meteor');
      else if (s0 <= m.s + 1 && ds > 1 && Math.abs(dd) < 3 && this.once(3700 + i))
        this.style('Dodged an asteroid', 120, 0.6);
    });
  }
  /** The box, the bed, the coins, the desks and the front row. */
  private pieces(inp: Input) {
    const tr = this.track,
      S = tr.course.startups!,
      l = this.loc,
      g = tr.height(l.s, l.d),
      high = this.y - g,
      on = (z: { s: number; len: number; d: number; w: number }) =>
        l.s > z.s && l.s < z.s + z.len && Math.abs(l.d - z.d) < z.w / 2;
    while (this.answers.length < S.gates.length && l.s >= S.gates[this.answers.length].s && !this.steady)
      this.answer(S.gates[this.answers.length]);
    if (this.crash) return;
    if (S.box && on(S.box) && !this.boxed && high < S.box.h - 0.15) {
      this.boxed = true;
      this.from = '';
      this.v *= 0.42;
      this.chain = 0;
      this.chainT = 0;
      this.bumpV -= 4;
      this.events.push('boxed');
    }
    if (S.bed && on(S.bed) && l.s > S.bed.s + 0.7 && high < S.bed.h && this.vy < this.slope() * this.v + 2) {
      // springs give back what you bring; a hop on the way in adds to it
      const fall = Math.max(0, this.slope() * this.v - this.vy),
        spring = this.hopWait > 0 && !this.rest;
      this.air = false;
      this.spin = 0;
      this.flip = wrap(this.flip);
      this.y = g + S.bed.h;
      this.vy = this.slope() * this.v + S.bed.up + Math.min(1.6, fall * 0.35) + (spring ? 1.3 : 0);
      if (spring) this.rest = JUMP_REST;
      this.hopWait = 0;
      this.takeoff(inp);
      this.away.tuck = this.away.brake = false;
      this.carried = inp.tuck;
      this.from = 'Airbnb bounce';
      this.fromPts = 100;
      this.events.push('bounce');
    }
    if (S.sheets && !this.steady)
      for (let i = 0; i < S.sheets.length && !this.crash; i++) {
        const q = S.sheets[i];
        if (
          Math.abs(l.s - q.s) < 0.7 &&
          Math.abs(l.d - sheetAt(q, this.t)) < 0.95 &&
          high < (q.good ? 1.8 : 1.0) &&
          this.once(3600 + i)
        )
          this.sign(q.good, q.terms);
      }
    if (this.crash) return; // the bad ones can be jumped
    const b = S.bell;
    if (
      b &&
      !this.rang &&
      this.air &&
      l.s >= b.s &&
      l.s < b.s + 1.2 &&
      Math.abs(l.d) < b.r &&
      high > b.y0 &&
      high < b.y1 &&
      this.once(3800)
    ) {
      this.rang = true;
      this.style('Rang the bell', 500, 0.5);
      this.events.push('ring');
    }
    S.coins.forEach((c, i) => {
      const F = tr.course.frozen,
        low = coinAt(c, this.t, F),
        dd = l.d - c.d;
      if (Math.abs(l.s - c.s) > 0.75 || Math.abs(dd) > c.r * 0.86 + 0.25) return;
      if (high + 1.65 < low || high > low + c.r * 2) {
        if (this.once(3200 + i)) this.style(coinDown(c, this.t, F) ? 'Bought the dip' : 'To the moon', 140);
        return;
      }
      if (!this.once(3200 + i)) return;
      this.events.push('coin');
      const q = Math.sign(dd) || 1;
      this.shift(0, q * 0.3);
      this.twist = clamp(this.twist + q * 0.3, -1, 1);
      if (this.v > 9 && Math.abs(dd) < c.r * 0.55 && this.grace <= 0) this.wipeout('coin');
      else {
        this.v *= 0.6;
        this.travel += q * 0.25;
        this.events.push('bump');
      }
    });
    if (!this.crash && on(S.judges) && high < S.judges.h && this.once(3300)) {
      this.events.push('judges');
      if (this.grace <= 0) this.wipeout('investors');
      else this.v *= 0.6;
    }
  }
  /** Your name on a term sheet, whoever was holding it. */
  sign(good: boolean, terms: number) {
    if (this.finished || this.crash > 0) return;
    this.papers.push({ good, terms, t: this.t });
    if (good) {
      this.lastStyle = '';
      this.style('Good terms', 130, 0.6);
      this.events.push('signed');
      return;
    }
    this.own -= STAKE;
    this.events.push('diluted');
    this.chain = 0;
    this.chainT = 0;
    this.boost = 0;
    this.score = Math.max(0, this.score - 250);
    if (this.own <= LEFT && this.grace <= 0) return this.wipeout('terms');
    this.v *= 0.72;
    this.bumpV += 3;
  }
  /** Through a door with an answer on it. The right one tears like paper. The others are foam board, and the last one you get is not. */
  private answer(g: Gate) {
    const door = g.doors.findIndex((d) => Math.abs(this.loc.d - d) < g.w / 2 + 0.12),
      ok = door === g.right;
    this.answers.push({ gate: this.answers.length, door, ok });
    if (ok) {
      this.style('Good answer', 200, 0.7);
      this.events.push('right');
      return;
    }
    this.wrong++;
    this.events.push('wrong');
    this.chain = 0;
    this.chainT = 0;
    this.boost = 0;
    if (this.wrong >= STRIKES && this.grace <= 0 && !this.finished) return this.wipeout('answer');
    this.v *= 0.62;
    this.bumpV += 3;
  }
  /** You went past somebody in the match who had been ahead of you. */
  overtook(name: string) {
    if (!this.crash) this.style('Passed', 300, 0.8, `Passed ${name}`);
  }
  /** Anything done with style adds to a chain and buys a moment of extra power. */
  private style(name: string, pts: number, sprint = 0.25 + pts / 520, label = name) {
    if (this.finished) return;
    const again = name === this.lastStyle;
    this.lastStyle = name; // the same move twice running earns less: variety builds the chain
    this.repeat = again ? this.repeat + 1 : 0;
    if (again) {
      pts = Math.max(10, Math.round(pts / (1 + this.repeat) / 10) * 10);
      sprint /= 1 + this.repeat;
    } else this.chain = Math.min(9, this.chain + 1);
    this.chainT = CHAIN_TIME;
    const p = Math.round(pts * Math.max(1, Math.min(5, this.chain)) * (this.match ? pay(this.v, this.behind) : 1));
    this.score += p;
    this.boost = Math.min(1.5, Math.max(0, this.boost) + sprint);
    this.styles.push({ name: label, pts: p, chain: this.chain });
    this.events.push('style');
  }
  /** Carry speed through a hairpin without brushing the hedge and it counts. */
  private bends() {
    const B = this.track.bends,
      b = B[this.bend];
    if (!b) return;
    const s = this.loc.s;
    if (s < b.s - 5) return;
    this.bendSlow = Math.min(this.bendSlow, this.v);
    if (this.events.includes('scrape') || this.events.includes('bump')) this.bendClean = false;
    if (s > b.s + 4) {
      if (this.bendClean && this.bendSlow > 7.4) this.style('Fast bend', 40);
      this.bend++;
      this.bendSlow = 99;
      this.bendClean = true;
    }
  }

  // ---------- things to hit ----------
  private crossingFar(s: number) {
    return this.track.crossing(s) > 9;
  }
  private shift(ds: number, dd: number) {
    const l = this.loc;
    this.x += l.tx * ds - l.tz * dd;
    this.z += l.tz * ds + l.tx * dd;
    l.s += ds;
    l.d += dd;
  }
  /**
   * Touch something whose surface faces (ns, nd) and moves along the street at `cv`. Takes away the speed going into it, gives a little back,
   * and rubs off some of the rest. Returns how fast you went in. `open` is the free side when you hit it square on.
   */
  private touch(ns: number, nd: number, cv: number, bounce: number, rub: number, open: number) {
    const l = this.loc,
      dir = Math.atan2(l.tz, l.tx),
      rel = wrap(this.travel - dir);
    let vs = this.v * Math.cos(rel) - cv,
      vd = this.v * Math.sin(rel);
    const into = -(vs * ns + vd * nd);
    if (into <= 0) return 0;
    this.impact = this.contact(ns, nd, into);
    vs += ns * into * (1 + bounce);
    vd += nd * into * (1 + bounce);
    const ts = -nd,
      td = ns,
      along = vs * ts + vd * td,
      lose = Math.sign(along) * Math.min(Math.abs(along), rub * into);
    vs += cv - ts * lose;
    vd -= td * lose;
    // Never pinned: along a wall you roll on, against a bumper you step round it.
    if (Math.abs(ns) < 0.7) vs = Math.max(vs, 1.5);
    else if (vs < Math.max(cv, 0) + 0.5) {
      vs = Math.max(vs, 0.5);
      /* nor sent back up the hill */ const way = (open || 1) * this.dodge;
      if (Math.abs(vd) < 2 || this.dodge < 0) vd = way * 2;
    }
    const to = dir + Math.atan2(vd, vs),
      turned = wrap(to - this.travel);
    this.travel = to;
    this.twist = wrap(this.twist - turned);
    this.v = Math.hypot(vs, vd);
    this.bumpV += Math.min(4, into);
    return into;
  }
  private collide() {
    const tr = this.track,
      l = this.loc,
      crooked = tr.isCrooked(l.s),
      high = this.y - tr.at(l.s).y;
    const side = Math.sign(l.d) || 1,
      limit = tr.edge(l.s) - RIDER_R;
    if (Math.abs(l.d) > limit) {
      const slant = tr.edge(l.s + 0.5) - tr.edge(l.s - 0.5),
        n = Math.hypot(1, slant);
      this.shift(0, side * limit - l.d);
      const into = this.touch(slant / n, -side / n, 0, crooked ? 0.05 : 0.2, 0.35, -side);
      if (into > (crooked ? 6.6 : 6) && this.grace <= 0) return this.wipeout('wall');
      if (into > 0.9) this.events.push('scrape');
    }
    // The sides of a ramp are plywood walls.
    for (const r of tr.ramps)
      if (l.s > r.s + 0.9 && l.s < r.s + r.len && high < tr.ramp(l.s, r.d) - 0.28) {
        const dd = l.d - r.d,
          gap = r.w / 2 + 0.2 - Math.abs(dd);
        if (gap > 0) {
          const q = Math.sign(dd) || 1;
          this.shift(0, q * Math.min(gap, 0.03 + this.v * 0.012));
          if (this.touch(0, q, 0, 0.1, 0.2, q) > 0.9) this.events.push('bump');
        }
      }
    if (this.squeeze > 0) return;
    const hit = (
      cs: number,
      cd: number,
      cv: number,
      id: number,
      hs: number = CAR.hs,
      hd: number = CAR.hd,
      tall: number = CAR.h,
      name = '',
      what: Why = 'car',
      reach = LEAP,
    ) => {
      const ds = l.s - cs,
        dd = l.d - cd;
      if (Math.abs(ds) > hs + 1.2 || Math.abs(dd) > hd + 1.6) return;
      const inside = Math.abs(ds) < hs && Math.abs(dd) < hd;
      if (tall && high > tall) {
        // Any part of the bike over any part of it is a jump over it. Straight over the middle is rare at an angle.
        const over = inside || (Math.abs(ds) < 0.35 && Math.abs(dd) < hd + reach);
        if (over && this.air && this.once(-id)) /* also if you brushed it on the way up */ {
          const thing =
            what === 'dasher'
              ? 'Dasher'
              : what === 'cart'
                ? 'cart'
                : what === 'candle'
                  ? 'red candle'
                  : what === 'bear' || what === 'bull'
                    ? what
                    : what === 'meteor'
                      ? 'asteroid'
                      : 'desk';
          this.leapt.set(thing, (this.leapt.get(thing) ?? 0) + 1);
        }
        if (over) this.passed.add(id);
        return;
      }
      if (!tall && high > CAR_H - 0.45 && this.air) {
        // over the roof, or onto it and off again
        if (!inside) return;
        if (high > CAR_H) {
          this.over = id;
          this.passed.add(id);
          return;
        }
        if (this.vy < 0) {
          this.y += CAR_H - high;
          this.vy = this.slope() * this.v + 3.4;
          this.onRoof = true;
          this.passed.add(id);
          this.events.push('roof');
        }
        return;
      }
      // Nearest point of a box with rounded corners.
      const round = Math.min(0.35, hd * 0.9, hs * 0.9),
        qs = clamp(ds, -hs + round, hs - round),
        qd = clamp(dd, -hd + round, hd - round);
      let ns = ds - qs,
        nd = dd - qd,
        far = Math.hypot(ns, nd),
        deep: number;
      if (far > 1e-4) {
        ns /= far;
        nd /= far;
        deep = round + RIDER_R - far;
      } else {
        const a = hs - Math.abs(ds),
          b = hd - Math.abs(dd);
        if (b < a) {
          ns = 0;
          nd = Math.sign(dd) || 1;
          deep = b + RIDER_R;
        } else {
          ns = Math.sign(ds) || -1;
          nd = 0;
          deep = a + RIDER_R;
        }
      }
      if (deep > 0) {
        const most = 0.06 + Math.abs(cv) * 0.017 + (this.grace > 0 ? 0 : this.v * 0.02);
        this.shift(ns * Math.min(deep, most), nd * Math.min(deep, most));
        const fast = this.v,
          into = this.touch(ns, nd, cv, 0.22, 0.25, Math.abs(dd) > 0.45 ? Math.sign(dd) : -Math.sign(cd) || 1);
        if (into > 6.2 && fast > 3.5 && this.grace <= 0) /* at walking pace a car only shoves you aside */ {
          this.hitId = id;
          return this.wipeout(what);
        }
        if (into > 0.6) this.events.push(into > 2.5 ? 'bump' : 'scrape');
        this.passed.add(id);
      } else if (
        !this.passed.has(id) &&
        Math.abs(ds) < 0.6 &&
        deep > (cv ? -0.85 : -0.42) &&
        this.v - cv > 7 &&
        !this.finished
      ) {
        this.passed.add(id);
        this.events.push('near');
        what === 'bull'
          ? this.style(name, 120, 0.9)
          : what === 'dasher' && this.track.moving[id - 1000]?.wrong
            ? this.style('Wrong-way Dasher', 200, 0.8)
            : cv < -1
              ? this.style(name || 'Oncoming!', name ? 90 : 120)
              : this.style(name || 'Near miss', cv ? 60 : 40, cv ? 0.35 : 0.2);
      }
    };
    for (let i = 0; i < tr.moving.length && !this.crash; i++) {
      const c = tr.moving[i],
        cs = tr.carAt(c, this.t);
      const cv = tr.carV(c, this.t);
      const id = 1000 + i;
      if (c.beast) {
        const bounds = c.beast === 'bull' ? BULL : c.pen ? PEN_BEAR : BEAR;
        hit(
          cs,
          tr.carD(c, this.t),
          cv,
          id,
          bounds.hs,
          bounds.hd,
          bounds.h,
          c.beast === 'bull' ? 'Bull run' : 'Beat the bear',
          c.beast,
          c.pen ? 0 : LEAP, // the bell throws everybody past the ones in the pen
        );
      } else if (c.cart) hit(cs, tr.carD(c, this.t), cv, id, CART.hs, CART.hd, CART.h, 'Dodged a cart', 'cart');
      else if (c.whale) hit(cs, c.d, cv, id, CAR.hs, CAR.hd, CAR.h, 'Overtook a whale', 'whale');
      else if (c.scooter)
        hit(cs, tr.carD(c, this.t), cv, id, SCOOTER.hs, SCOOTER.hd, SCOOTER.h, 'Dodged a Dasher', 'dasher');
      else hit(cs, c.d, cv, id);
    }
    const S = tr.course.startups;
    if (S)
      for (let i = 0; i < S.desks.length && !this.crash; i++) {
        const c = S.desks[i];
        if (Math.abs(c.s - l.s) < 3) hit(c.s, c.d, 0, 2000 + i, c.hs, c.hd, c.h, 'Office hours', 'desk');
      }
    for (const [i, m] of (tr.course.storm?.meteors ?? []).entries())
      if (!this.crash && !this.steady && m.fell && this.t >= m.fell.t && Math.abs(m.s - l.s) < 3)
        hit(m.s, m.fell.d, 0, 2300 + i, METEOR.rock, METEOR.rock, 1.35, 'Near miss', 'meteor');
    if (S?.candles)
      for (let i = 0; i < S.candles.length && !this.crash; i++) {
        const c = S.candles[i];
        if (Math.abs(c.s - l.s) < 3)
          hit(
            c.s,
            c.d,
            0,
            2100 + i,
            CANDLE_HALF_WIDTH,
            CANDLE_HALF_WIDTH,
            candleAt(c, this.t),
            'Beat the market',
            'candle',
          );
      }
    if (!crooked) {
      for (let i = 0; i < tr.parked.length && !this.crash; i++)
        if (Math.abs(tr.parked[i].s - l.s) < 5) hit(tr.parked[i].s, tr.parked[i].d, 0, i);
      if (Math.abs(l.d) > l.hw - 0.4 && !this.crash)
        for (const p of tr.posts) {
          const a = l.s - p.s,
            b = l.d - p.d,
            far = Math.hypot(a, b) || 1e-3;
          if (far < 0.5) {
            this.shift((a / far) * (0.5 - far), (b / far) * (0.5 - far));
            const into = this.touch(a / far, b / far, 0, 0.2, 0.2, Math.sign(b) || -Math.sign(p.d));
            if (into > 6 && this.grace <= 0) {
              this.wipeout(p.tree ? 'tree' : 'pole');
              break;
            }
            if (into > 0.6) this.events.push('bump');
          }
        }
    }
  }

  /**
   * Two bikes touch. Equal weights, so each takes half the knock: a brush wobbles both, a hard one puts both on the road.
   * `this` is the player: they only go down if they had a part in it.
   * Call once per pair after both have stepped. `gentle` riders never knock each other down.
   */
  meet(o: Sim, me: number, them: number, gentle = false) {
    if (this.crash > 0 || o.crash > 0) return;
    const a = this.loc,
      b = o.loc,
      ds = a.s - b.s,
      dd = a.d - b.d;
    if (Math.abs(ds) > BIKE_L + BIKE_R || Math.abs(dd) > BIKE_R) return;
    const up = this.y - o.y - this.track.grade(a.s) * ds;
    if (Math.abs(up) > 1.05) {
      const top = up > 0 ? this : o;
      if (top.air && Math.abs(ds) < 1 && top.once(3400 + (up > 0 ? them : me))) top.style('Over a partner', 220);
      return;
    }
    const { ns, nd, deep } = touching(ds, dd);
    if (deep <= 0) return;
    const part = Math.min(deep / 2, 0.05);
    this.shift(ns * part, nd * part);
    o.shift(-ns * part, -nd * part);
    const A = this.along(),
      B = o.along(),
      into = -((A[0] - B[0]) * ns + (A[1] - B[1]) * nd);
    if (into <= 0.05) return;
    const j = shove(into, nd);
    this.impact = this.contact(ns, nd, into);
    o.impact = o.contact(-ns, -nd, into);
    this.knock(A[0] + ns * j, A[1] + nd * j, into);
    o.knock(B[0] - ns * j, B[1] - nd * j, into);
    if (into < 0.5) return;
    const hard = !gentle && into > (Math.abs(ns) > 0.7 ? HARD.tail : HARD.side);
    // Whose doing was it? Nose to tail it is the one behind; side by side, whoever moved across. Being ridden into only ever wobbles you.
    const mine = Math.abs(ns) > 0.7 ? (ns < 0 ? 1 : 0) : (-A[1] * nd) / into;
    for (const [s, id, blame] of [
      [this, them, mine],
      [o, me, 1 - mine],
    ] as const) {
      const pays = s.grace <= 0 && !gentle && !s.finished && blame > 0.4;
      if (pays) {
        s.shoved = 1.1;
        s.shover = id;
      }
      if (hard && (pays || (s === o && s.grace <= 0))) s.wipeout('partner');
      else s.events.push('knock');
    }
  }
  /** Nobody can push you off before this time. */
  private mercy = MERCY;
  /** Seconds in which a fall is still the doing of whoever pushed you. */
  private pushed = 0;
  /**
   * You and a friend touch. This side of it happens here; the other side is returned, for them to be told.
   * Whoever pushes across stays up, and the one who gets pushed goes down if it was hard. Nose to tail it is the one behind.
   */
  brush(o: Other, id: number): Push | null {
    if (this.crash > 0 || this.finished) return null;
    const a = this.loc,
      ds = a.s - o.s,
      dd = a.d - o.d;
    if (Math.abs(ds) > BIKE_L + BIKE_R || Math.abs(dd) > BIKE_R) return null;
    const up = this.y - o.y - this.track.grade(a.s) * ds;
    if (Math.abs(up) > 1.05) {
      if (up > 0 && this.air && Math.abs(ds) < 1 && this.once(3500 + (id % 90))) this.style('Over a friend', 220);
      return null;
    }
    const { ns, nd, deep } = touching(ds, dd);
    if (deep <= 0) return null;
    const part = Math.min(deep / 2, 0.05);
    this.shift(ns * part, nd * part);
    const [vs, vd] = this.along(),
      into = -((vs - o.vs) * ns + (vd - o.vd) * nd);
    if (into <= 0.05) return null;
    const j = shove(into, nd);
    this.impact = this.contact(ns, nd, into);
    this.knock(vs + ns * j, vd + nd * j, into);
    if (into < 0.5) return null;
    const tail = Math.abs(ns) > 0.7,
      hard = into > (tail ? HARD.tail : HARD.side),
      mine = tail ? (ns < 0 ? 1 : 0) : (-vd * nd) / into,
      falls = (blame: number) => hard && (tail ? blame > 0.5 : blame < 0.6);
    this.topple(id, falls(mine));
    return { vs: -ns * j, vd: -nd * j, into, fall: falls(1 - mine) };
  }
  /** A friend has pushed you, on their page. */
  push(p: Push, id: number) {
    if (this.crash > 0 || this.finished) return;
    const [vs, vd] = this.along(),
      j = Math.hypot(p.vs, p.vd) || 1;
    this.impact = this.contact(p.vs / j, p.vd / j, p.into);
    this.knock(vs + p.vs, vd + p.vd, p.into);
    this.topple(id, p.fall);
  }
  private topple(id: number, fall: boolean) {
    this.shover = id;
    this.pushed = 1.1;
    if (!fall || this.grace > 0 || this.t < this.mercy) this.events.push('knock');
    else {
      this.mercy = this.t + MATCH_CRASH + MERCY;
      this.wipeout('friend');
    }
  }
  /** Velocity along and across the street. */
  private along(): [number, number] {
    const r = wrap(this.travel - Math.atan2(this.loc.tz, this.loc.tx));
    return [this.v * Math.cos(r), this.v * Math.sin(r)];
  }
  private knock(vs: number, vd: number, into: number) {
    const dir = Math.atan2(this.loc.tz, this.loc.tx),
      to = dir + Math.atan2(vd, Math.max(0.5, vs)),
      turned = wrap(to - this.travel);
    this.travel = to;
    this.twist = wrap(this.twist - turned + Math.sign(turned) * Math.min(0.3, into * 0.09));
    this.v = Math.max(0.5, Math.hypot(Math.max(0.5, vs), vd));
    this.bumpV += Math.min(4, into);
  }

  private contact(ns: number, nd: number, speed: number): Impact {
    const { tx, tz } = this.loc;
    return {
      vx: this.v * Math.cos(this.travel),
      vy: this.vy,
      vz: this.v * Math.sin(this.travel),
      nx: tx * ns - tz * nd,
      nz: tz * ns + tx * nd,
      speed,
    };
  }

  private wipeout(why: Why) {
    if (this.finished) {
      this.v *= 0.5;
      return;
    }
    if (this.steady && why !== 'partner') {
      this.v *= 0.82;
      return;
    }
    this.felledBy = this.shoved > 0 || this.pushed > 0 ? this.shover : -1;
    this.shoved = this.pushed = 0;
    this.impact ??= this.contact(0, 0, 0);
    this.why = why;
    this.twist = wrap(this.twist + this.spin + this.steer * 0.05);
    this.crash = this.match ? MATCH_CRASH : CRASH_TIME;
    if (this.match) {
      this.lost = fallCost(this.score);
      this.score -= this.lost;
    }
    this.leanV = this.bumpV = this.load = 0;
    this.crashes++;
    this.body = null;
    this.crashSpin = 0;
    this.air = false;
    this.airTime = 0;
    this.boost = 0;
    this.from = '';
    this.chain = 0;
    this.chainT = 0;
    this.lastStyle = '';
    this.spin = 0;
    this.flip = wrap(this.flip);
    this.press = 1;
    this.over = -1;
    this.bendClean = false;
    this.events.push('crash');
  }
  /** Where along the street your body lies, while you are down in a match: you ride on from there, not from where the bike lost you. */
  body: number | null = null;
  private tumble(dt: number) {
    const tr = this.track,
      l = this.loc;
    this.crash -= dt;
    this.crashSpin += dt * (1.5 + this.v * 0.4);
    this.v *= 1 - dt * 3.0;
    this.tucking = this.braking = false;
    this.lean *= 1 - dt * 4;
    this.flip *= 1 - dt * 7;
    this.stretch *= 1 - dt * 7;
    const dir = Math.atan2(l.tz, l.tx);
    this.travel += wrap(dir - this.travel) * dt * 5;
    this.x += Math.cos(this.travel) * this.v * dt;
    this.z += Math.sin(this.travel) * this.v * dt;
    tr.locate(this.x, this.z, l.s, l);
    // Roll to the strip between the lanes, clear of parked and moving cars, before getting up.
    const edge = tr.edge(l.s) - RIDER_R;
    if (Math.abs(l.d) > edge) this.shift(0, Math.sign(l.d) * edge - l.d);
    const brick = tr.isCrooked(l.s),
      to = clamp(l.d, brick ? -2.1 : -1, brick ? -0.2 : 1);
    this.shift(0, clamp(to - l.d, -dt * 3.4, dt * 3.4));
    if (this.match && this.body !== null && Math.abs(this.body - l.s) < 40) {
      this.shift(clamp((this.body - l.s) * 0.15, -0.6, 0.6), 0);
      tr.locate(this.x, this.z, l.s, l);
    }
    this.vy -= G * dt;
    this.y += this.vy * dt;
    const g = tr.height(l.s, l.d);
    if (this.y <= g) {
      this.y = g;
      this.vy = this.match ? Math.min(0, this.slope() * this.v) : 0; // down the hill with the road, not off it and back on again
    }
    this.yaw = this.travel + this.twist;
    if (this.crash <= 0 && this.final) this.crash = TICK / 2; // you stay down
    if (this.crash <= 0) {
      this.crash = 0;
      this.grace = 1.3;
      if (this.match) {
        // Three wrong answers or three bad term sheets put you down once, not at every one after that.
        if (this.wrong >= STRIKES) this.wrong = 0;
        if (this.own <= LEFT) this.own = 100;
      }
      this.twist = wrap(this.yaw + this.crashSpin - dir);
      this.travel = dir;
      this.yaw = dir + this.twist;
      this.v = Math.max(2.2, this.v);
      this.boost = 0.8;
      this.steer = this.lean = 0;
      this.vy = this.slope() * this.v;
    } // back on your feet, pointed downhill, with a moment of mercy
  }
}
