// A match with friends: all five levels in a row, one valuation that carries over. Shared by the server and the page.
import { LEVELS, type Level } from './course.ts';

export const MAX_PLAYERS = 8,
  /** Fewer than this is not a match. */ MIN_PLAYERS = 2,
  COUNTDOWN = 3600,
  /** The next level starts when everybody is ready, or after this long. */ BREAK = 17_000,
  /** How long the others have once the first one is down. */ LIMIT = 60_000,
  /** How long a seat is kept for somebody whose connection dropped. */ SEAT = 20_000;
/** Points for getting down first. For the others it depends on how many seconds later they are. */
const FIRST = 1500,
  NEXT = 1200,
  PER_SECOND = 40;
const LAST = LEVELS[LEVELS.length - 1];
/** The IPO counts double, so that nobody is out of it before the end. */
export const weight = (l: Level) => (l === LAST ? 2 : 1);
export const nextLevel = (l: Level): Level | null => LEVELS[LEVELS.indexOf(l) + 1] ?? null;
/** What getting down is worth, `gap` seconds after the first one. Null: still riding, or never got there. */
export const arrival = (gap: number | null) =>
  gap === null ? 0 : gap <= 0 ? FIRST : Math.max(0, Math.round(NEXT - gap * PER_SECOND));
/** What one ride adds to the match. */
export const points = (score: number, gap: number | null, l: Level) => (Math.max(0, score) + arrival(gap)) * weight(l);
/**
 * What everything on the road pays, as a share of the plain points: more the faster you go (plain at 15 m/s, about 34 mph),
 * less the longer ago somebody else was at the same spot.
 */
export const pay = (v: number, behind: number) =>
  Math.max(0.6, Math.min(1.3, v / 15)) * Math.max(0.5, 1 - Math.max(0, behind - LEVEL_WITH) * 0.05);
/** This close, in seconds, two riders count as side by side. */
export const LEVEL_WITH = 0.3;
/** Five rides make about three times the points of one good one: divided by this, a match ends in the same billions. */
export const SPREAD = 3;
/** Points a fall costs. */
export const fallCost = (score: number) => Math.min(score, Math.max(400, Math.round(score * 0.2)));
/** Where rider `i` of `n` lines up across the street, in metres from the middle. */
export const slot = (i: number, n: number) => (i - (n - 1) / 2) * Math.min(1.7, 8 / Math.max(1, n - 1));

/** When somebody first got to each metre of the street. */
export class Splits {
  private at: number[] = [];
  private readonly from: number;
  /** The last metre they reached, and when. */
  s: number;
  t = 0;
  constructor(from: number) {
    this.from = this.s = from;
  }
  add(s: number, t: number) {
    if (s <= this.s) return;
    const a = this.s - this.from,
      b = s - this.from;
    // News comes a few times a second: the metres in between are filled in evenly.
    for (let i = this.at.length; i <= b; i++) this.at.push(this.t + (t - this.t) * Math.max(0, (i - a) / (b - a)));
    this.s = s;
    this.t = t;
  }
  /** When they were here, or null: not yet. */
  when(s: number) {
    if (s > this.s) return null;
    return this.at[Math.max(0, Math.floor(s - this.from))] ?? null;
  }
}
