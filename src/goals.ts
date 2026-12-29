// Things to aim for besides the clock. Three are open at a time; finishing one opens the next.
import { board, type Level } from '../shared/course.ts';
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
/** `end`: only counts if you make it to the finish. The rest count even on a run that ends in a heap. */
interface Goal {
  id: string;
  text: string;
  done: (t: Tally) => boolean;
  end?: boolean;
}
const FIRST: Goal[] = [
  { id: 'up', text: 'Take the Reddit upvote ramp', done: (t) => has(t, 'Upvoted') },
  { id: 'leap', text: 'Jump over a Dasher', done: (t) => has(t, 'Over a Dasher', 'Dashers') },
  { id: 'demo', text: 'Make it to Demo Day in one piece', done: () => true, end: true },
  { id: 'box', text: 'Clear the Dropbox box', done: (t) => has(t, 'Cleared Dropbox') },
  { id: 'bed', text: 'Bounce off the Airbnb mattress', done: (t) => has(t, 'Airbnb') },
  { id: 'ramen', text: 'Raise at $10M', done: (t) => t.value >= 1e7, end: true },
  { id: 'dash3', text: 'Dodge 3 Dashers in one run', done: (t) => n(t, 'Dodged a Dasher') >= 3 },
  { id: 'shove', text: 'Bump a partner and stay up', done: (t) => has(t, 'Networking') },
  { id: 'hopcar', text: 'Bounce off the roof of a car', done: (t) => has(t, 'Car hop') },
  { id: 'moon', text: 'Ride under the Coinbase coin', done: (t) => has(t, 'To the moon', 'Bought the dip') },
  { id: 'leap3', text: 'Jump 3 Dashers in one run', done: (t) => n(t, 'Over a Dasher', 'Dashers') >= 3 },
  { id: 'fund4', text: 'Pick up all four $500K checks', done: (t) => n(t, 'Funded') >= 4 },
  { id: 'flip', text: 'Backflip off anything', done: (t) => has(t, 'flip') },
  { id: 'uni', text: 'Become a Unicorn', done: (t) => t.value >= 1e9, end: true },
  {
    id: 'leapflip',
    text: 'Backflip over a Dasher',
    done: (t) => [...t.got.keys()].some((k) => /flip/.test(k) && /Dasher/.test(k)),
  },
  { id: 'untouched', text: 'Finish without touching anything', done: (t) => !t.bumps, end: true },
  { id: 'deca', text: 'Become a Decacorn', done: (t) => t.value >= 1e10, end: true },
];
const RAMEN: Goal = { id: 'ramen', text: 'Raise at $10M', done: (t) => t.value >= 1e7, end: true },
  UNI: Goal = { id: 'uni', text: 'Become a Unicorn', done: (t) => t.value >= 1e9, end: true },
  CLEAN: Goal = { id: 'untouched', text: 'Finish without touching anything', done: (t) => !t.bumps, end: true },
  FLIP: Goal = { id: 'flip', text: 'Backflip off anything', done: (t) => has(t, 'flip') };
const SECOND: Goal[] = [
  { id: 'right', text: 'Get a question right', done: (t) => has(t, 'Good answer') },
  { id: 'stick', text: 'Show some hockey stick growth', done: (t) => has(t, 'Hockey stick') },
  { id: 'in', text: 'Get through the interview', done: () => true, end: true },
  { id: 'demo', text: 'Do the live demo', done: (t) => has(t, 'Live demo') },
  { id: 'five', text: 'Get 5 questions right', done: (t) => n(t, 'Good answer') >= 5 },
  RAMEN,
  FLIP,
  { id: 'all', text: 'Get all 7 questions right', done: (t) => n(t, 'Good answer') >= 7 },
  UNI,
  CLEAN,
];
const THIRD: Goal[] = [
  { id: 'mute', text: 'Mute the chat', done: (t) => has(t, 'Muted the chat') },
  { id: 'cart', text: 'Jump over a runaway cart', done: (t) => has(t, 'Over a cart') },
  { id: 'batch', text: 'Get through the batch', done: () => true, end: true },
  { id: 'carrot', text: 'Take the carrot ramp', done: (t) => has(t, 'Carrot on a stick') },
  { id: 'robot', text: 'Squeeze past a whale', done: (t) => has(t, 'Overtook a whale') },
  RAMEN,
  { id: 'clip', text: 'Get clipped on Twitch', done: (t) => has(t, 'Clip that') },
  FLIP,
  { id: 'carts', text: 'Dodge 5 carts in one run', done: (t) => n(t, 'Dodged a cart', 'Over a cart') >= 5 },
  { id: 'mute3', text: 'Mute the chat 3 times', done: (t) => n(t, 'Muted the chat') >= 3 },
  UNI,
  CLEAN,
];
const FOURTH: Goal[] = [
  { id: 'green', text: 'Sign a green term sheet', done: (t) => has(t, 'Good terms') },
  { id: 'card', text: 'Ride up the giant payment card', done: (t) => has(t, 'Payment went through') },
  { id: 'closed', text: 'Close your Series A', done: () => true, end: true },
  { id: 'five', text: 'Sign 5 green ones in one run', done: (t) => n(t, 'Good terms') >= 5 },
  { id: 'merge', text: 'Merge without review', done: (t) => has(t, 'Merged without review') },
  { id: 'all', text: 'Finish owning 100% of your company', done: (t) => t.own === 100, end: true },
  UNI,
  FLIP,
  { id: 'ten', text: 'Sign 10 green ones in one run', done: (t) => n(t, 'Good terms') >= 10 },
  CLEAN,
];
const FIFTH: Goal[] = [
  { id: 's1', text: 'File the S-1', done: (t) => has(t, 'Filed the S-1') },
  { id: 'rally', text: 'Ride up a green candle', done: (t) => has(t, 'Rode the rally') },
  { id: 'bell', text: 'Fly through the opening bell', done: (t) => has(t, 'Rang the bell') },
  { id: 'public', text: 'Take the company public', done: () => true, end: true },
  { id: 'bull', text: 'Squeeze past a bull', done: (t) => has(t, 'Bull run') },
  { id: 'bear', text: 'Jump over a bear', done: (t) => has(t, 'Over a bear') },
  { id: 'two', text: 'Ride both green candles in one run', done: (t) => n(t, 'Rode the rally') >= 2 },
  {
    id: 'bellflip',
    text: 'Backflip on the last jump and land it',
    done: (t) => [...t.got.keys()].some((k) => /flip/.test(k) && /Went public/.test(k)),
  },
  UNI,
  { id: 'red', text: 'Jump over a red candle', done: (t) => has(t, 'Over a red candle') },
  CLEAN,
  { id: 'deca', text: 'Become a Decacorn', done: (t) => t.value >= 1e10, end: true },
];
const ALL: Record<Level, Goal[]> = { 1: FIRST, 2: SECOND, 3: THIRD, 4: FOURTH, 5: FIFTH },
  KEY = (l: Level) => `hb-goals-${board(l)}`,
  TOP = (l: Level) => `hb-score-${board(l)}`;
const count = (t: Tally, keys: string[]) =>
  [...t.got].reduce((a, [k, v]) => a + (keys.some((q) => k.toLowerCase().includes(q.toLowerCase())) ? v : 0), 0);
const has = (t: Tally, ...k: string[]) => count(t, k) > 0,
  n = (t: Tally, ...k: string[]) => count(t, k);
const read = (l: Level): string[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY(l)) ?? '[]') as string[];
  } catch {
    return [];
  }
};
export const goals = {
  open: (l: Level) => {
    const d = new Set(read(l));
    return ALL[l]
      .filter((g) => !d.has(g.id))
      .slice(0, 3)
      .map((g) => g.text);
  },
  /** Tick off everything this run achieved: the three that were open, plus any later ones done early. */
  finish(l: Level, t: Tally, home = true) {
    const GOALS = ALL[l],
      d = read(l),
      set = new Set(d),
      left = GOALS.filter((g) => !set.has(g.id)).map((g) => ({
        id: g.id,
        text: g.text,
        done: (home || !g.end) && g.done(t),
      }));
    for (const g of left) if (g.done) d.push(g.id);
    const list = left.filter((g, i) => g.done || i < 3).slice(0, 4);
    try {
      localStorage.setItem(KEY(l), JSON.stringify(d));
    } catch {
      /* private mode */
    }
    return { list, total: GOALS.length, done: d.length };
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
};
