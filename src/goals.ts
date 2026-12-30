// Tricks to try on the way, for the fun of it. Three are open on each ride. Each pays a bonus the moment it is done, and makes room for the next one on the ride after.
// Say what a rider can see coming: the sign beside the ramp or what is painted on it. The names of the moves ("Hockey stick growth") only come up after landing.
// Nothing goes in here that happens by itself: the big ramps are all on the natural line, and whoever finishes has been through the bell. tests/levels.test.ts rides every level to make sure.
import { board, type Level, type Mode } from '../shared/course.ts';
import { revalued } from '../shared/money.ts';
/** `value`: what the run is worth in dollars, after the headline has had its way with it. */
export interface Tally {
  time: number;
  score: number;
  value: number;
  bumps: number;
  chain: number;
  top: number;
  got: Map<string, number>;
  /** Percent of the company you still own. */
  own?: number;
}
/** Matches, each difficulty for itself: a dollar is not worth the same on all of them. */
type Match = 'match' | `match-${Mode}`;
/** What a goal adds to the score: a third more valuation. */
export const BONUS = 250;
/** `move`: what has to come together in one jump. `of`: how often in one run. */
interface Goal {
  id: string;
  text: string;
  move: RegExp[];
  of: number;
}
/** One of the three on the list during a ride. */
export interface Task {
  id: string;
  text: string;
  have: number;
  of: number;
  done: boolean;
  /** Dollars it brought in. */
  paid?: number;
}
const goal = (id: string, text: string, move: RegExp | RegExp[], of = 1): Goal => ({
  id,
  text,
  move: Array.isArray(move) ? move : [move],
  of,
});
const FLIP = /backflip/i,
  SPIN = /^(360|720)/,
  SUPER = /Superman/,
  DASHER = /^Over .*Dasher/,
  CAR = /^Over a car$/,
  ROOF = /^Car hop/,
  CART = /^Over .*cart/,
  BEAR = /^Over .*bear/;
const leap = goal('leap', 'Jump over a Dasher', DASHER),
  flip = goal('flip', 'Land a backflip', FLIP),
  spin = goal('spin', 'Land a 360', SPIN),
  over = goal('overcar', 'Jump over a car', CAR),
  roof = goal('hopcar', 'Bounce off the roof of a car', ROOF),
  both = goal('flipspin', 'Backflip and 360 in the same jump', [FLIP, SPIN]),
  leapflip = goal('leapflip', 'Backflip over a Dasher', [FLIP, DASHER]),
  carflip = goal('carflip', 'Backflip over a car', [FLIP, CAR]),
  roofspin = goal('roofspin', '360 off the roof of a car', [SPIN, ROOF]),
  leap3 = goal('leap3', 'Jump 3 Dashers in one run', DASHER, 3),
  double = goal('double', 'Land a double backflip', /Double backflip/);
const ALL: Record<Level, Goal[]> = {
    1: [
      leap,
      flip,
      over,
      spin,
      roof,
      goal('super', 'Superman off a ramp', SUPER),
      leapflip,
      goal('shove', 'Bump a partner and stay up', /^Networking/),
      both,
      leap3,
      roofspin,
      carflip,
      double,
    ],
    2: [
      goal('stickflip', 'Backflip off the chart ramp', [FLIP, /^Hockey stick/]),
      leap,
      roof,
      goal('demospin', '360 off the first ramp', [SPIN, /^Live demo/]),
      over,
      goal('sticksuper', 'Superman off the chart ramp', [SUPER, /^Hockey stick/]),
      leapflip,
      both,
      goal('all', 'Get all 7 questions right', /^Good answer/, 7),
      roofspin,
      double,
    ],
    3: [
      goal('cart', 'Jump over a shopping cart', CART),
      goal('clipflip', 'Backflip off the Twitch ramp', [FLIP, /^Clip that/]),
      goal('mute', 'Ride over MUTE CHAT', /^Muted the chat/),
      roof,
      goal('carrotsuper', 'Superman off the Instacart ramp', [SUPER, /^Carrot/]),
      goal('cartflip', 'Backflip over a cart', [FLIP, CART]),
      leap,
      both,
      goal('cart3', 'Jump 3 carts in one run', CART, 3),
      goal('cartspin', '360 over a cart', [SPIN, CART]),
      double,
    ],
    4: [
      goal('cardflip', 'Backflip off the Stripe ramp', [FLIP, /^Payment/]),
      leap,
      roof,
      goal('mergespin', '360 off the GitLab ramp', [SPIN, /^Merged/]),
      over,
      goal('closesuper', 'Superman off the last ramp', [SUPER, /^The closing/]),
      leapflip,
      both,
      carflip,
      roofspin,
      double,
    ],
    5: [
      goal('bear', 'Jump over a bear', BEAR),
      goal('rallyflip', 'Backflip off a green ramp', [FLIP, /^Rode the rally/]),
      goal('bull', 'Squeeze past a bull', /^Bull run/),
      goal('bellspin', '360 through the big bell', [SPIN, /^Went public/]),
      roof,
      leap,
      goal('bearflip', 'Backflip over a bear', [FLIP, BEAR]),
      goal('s1super', 'Superman off the first ramp', [SUPER, /^Filed/]),
      both,
      goal('bellflip', 'Backflip through the big bell', [FLIP, /^Went public/]),
      goal('bulljump', 'Jump over a bull', /^Over .*bull/),
      double,
    ],
  },
  KEY = (l: Level) => `hb-goals-${board(l)}`,
  TOP = (l: Level) => `hb-score-${board(l)}`,
  RICH = (k: Level | Match) => `hb-worth-${typeof k === 'string' ? k : board(k)}`;
/** How often it was done. "Over 2 Dashers" are two. */
const count = (g: Goal, t: Tally) => {
  let n = 0;
  for (const [name, k] of t.got) {
    const parts = name.replace('Sketchy ', '').split(' + ');
    if (g.move.every((m) => parts.some((p) => m.test(p))))
      n += k * (g.move.length > 1 ? 1 : Number(/^Over (\d+)/.exec(parts.find((p) => g.move[0].test(p))!)?.[1] ?? 1));
  }
  return n;
};
const read = (l: Level): string[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY(l)) ?? '[]') as string[];
  } catch {
    return [];
  }
};
/** Once per device: records from when a wild run went into the thousands of trillions, in today's money, so that they can still be beaten. */
const settle = () => {
  try {
    if (localStorage.getItem('hb-money')) return;
    for (const k of Object.keys(localStorage))
      if (k.startsWith('hb-worth-')) {
        const v = Number(localStorage.getItem(k));
        if (v > 0) localStorage.setItem(k, String(revalued(v)));
      }
    localStorage.setItem('hb-money', '2');
  } catch {
    /* private mode */
  }
};
export const goals = {
  /** The three for this ride: what you have done least often, in order. So there is always something, also after the last one. */
  open(l: Level): Task[] {
    const d = read(l),
      often = (g: Goal) => d.filter((id) => id === g.id).length;
    return [...ALL[l]]
      .sort((a, b) => often(a) - often(b))
      .slice(0, 3)
      .map((g) => ({ id: g.id, text: g.text, have: 0, of: g.of, done: false }));
  },
  /** Bring the list up to date with the ride. Returns those that were done just now; they stay done whatever happens next. */
  check(l: Level, list: Task[], t: Tally) {
    const now: Task[] = [];
    for (const q of list) {
      const g = ALL[l].find((o) => o.id === q.id);
      if (!g || q.done) continue;
      q.have = Math.min(q.of, count(g, t));
      if (q.have >= q.of) {
        q.done = true;
        now.push(q);
      }
    }
    if (now.length)
      try {
        localStorage.setItem(KEY(l), JSON.stringify([...read(l), ...now.map((q) => q.id)]));
      } catch {
        /* private mode */
      }
    return now;
  },
  /** Best style score on this device; returns true if this run set it. */
  score(l: Level, v: number) {
    try {
      const b = Number(localStorage.getItem(TOP(l)) ?? 0);
      if (v > b) {
        localStorage.setItem(TOP(l), String(v));
        return b > 0;
      }
    } catch {
      /* private mode */
    }
    return false;
  },
  /** The highest valuation on this device, for a level or at the end of a match. Returns the one before this, or 0. */
  worth(k: Level | Match, v: number, was = 0) {
    settle();
    try {
      const b = Math.max(was, Number(localStorage.getItem(RICH(k)) ?? 0) || 0);
      if (v > b) localStorage.setItem(RICH(k), String(v));
      return b;
    } catch {
      return was; // private mode
    }
  },
  /** The best style score so far, or 0. */
  top(l: Level) {
    try {
      return Number(localStorage.getItem(TOP(l)) ?? 0) || 0;
    } catch {
      return 0;
    }
  },
};
