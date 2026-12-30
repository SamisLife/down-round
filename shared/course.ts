// What each hill has on the road: start, finish, ramps, traffic, and the set pieces of the startup hill. Pure data, shared by the game, the bot and the server.
import type { HillMeta } from './hill.ts';
import { QUESTIONS } from './questions.ts';
import { BAD, GOOD } from './terms.ts';
import type { Storm } from './storm.ts';

export interface Ramp {
  s: number;
  d: number;
  len: number;
  w: number;
  h: number;
  look?:
    'up' | 'flap' | 'stage' | 'chart' | 'laptop' | 'carrot' | 'clip' | 'card' | 'merge' | 'filing' | 'green' | 'bell';
  name?: string;
  pts?: number;
}
/**
 * Traffic depends only on time since the drop-in, so every run and every ghost meets the same vehicles. `sway` weaves it across the lane, by the
 * clock (`beat`, seconds) or by the metre (`wave`). `stop`: seconds of driving, then seconds of standing still for no reason.
 */
export interface MovingCar {
  s0: number;
  v: number;
  d: number;
  min: number;
  max: number;
  look: number;
  scooter?: boolean;
  cart?: boolean;
  whale?: boolean;
  /** On four legs. */ beast?: 'bear' | 'bull';
  /** Standing under the last jump: not something to steer round. */ pen?: boolean;
  sway?: number;
  beat?: number;
  wave?: number;
  stop?: [number, number];
  /** Hard: pulls away and stops dead, with no warning. */ sudden?: boolean;
  /** Hard: comes up the hill, on your side of the road. */ wrong?: boolean;
  /** Hard: a bear that steps over to your side once it has noticed you. When that was, and where it is going. */ wary?: boolean;
  seen?: { t: number; d: number };
}
export interface Coin {
  s: number;
  d: number;
  r: number;
  phase: number;
}
export interface Desk {
  s: number;
  d: number;
  hs: number;
  hd: number;
  h: number;
  look: number;
}
export interface Zone {
  s: number;
  len: number;
  d: number;
  w: number;
  h: number;
}
/** A question from the partners: doors across the road, one answer on each, one of them right. `q` is its place in the list in questions.ts. */
export interface Gate {
  s: number;
  doors: number[];
  w: number;
  right: number;
  q: number;
  order: number[];
}
/** A term sheet blowing about over the road. `terms` is its place in the list in terms.ts. */
export interface Sheet {
  s: number;
  d: number;
  good: boolean;
  terms: number;
  sway: number;
  phase: number;
  /** Hard: it looks like this good one until you are close. Then you can read the fine print. */ lure?: number;
}
/** Once you are past `s`, an investor comes after you with this. */
export interface Pitch {
  s: number;
  side: number;
  good: boolean;
  terms: number;
}
/** A red candle from the stock chart, standing on the road. It climbs and falls; when it is low you can jump it. */
export interface Candle {
  s: number;
  d: number;
  lo: number;
  hi: number;
  beat: number;
  phase: number;
}
/** The opening bell: how far along, how wide the gap is once it opens, and how high above the road. */
export interface Bell {
  s: number;
  r: number;
  y0: number;
  y1: number;
}
export interface Sign {
  s: number;
  at: number;
  name: string;
  batch: string;
  logo: string;
}
/** The startups, oldest batch first, and the office at the end. */
export interface Startups {
  down?: Zone;
  box?: Zone;
  bed?: Zone & { up: number };
  coins: Coin[];
  pads: Zone[];
  desks: Desk[];
  judges: Zone;
  hall: [number, number];
  /** `s`: the sign over the road. `at`: the pair of boards beside the thing itself. */ signs: Sign[];
  gates: Gate[];
  /** Where the chat floods your screen, and the buttons on the road that shut it up. */ chat?: [number, number];
  mutes: Zone[];
  /** Series A. */ sheets?: Sheet[];
  pitches?: Pitch[];
  /** The IPO: candles, the bell, and the airbag behind it. */ candles?: Candle[];
  bell?: Bell;
  soft?: Zone;
}
export interface Course {
  start: number;
  finish: number;
  ramps: Ramp[];
  moving: MovingCar[];
  /** Stretches where a wall or railing stands closer than the house fronts: from, to, metres beyond the kerb, whether it has a kerb. */
  tight: { a: number; b: number; walk: number; kerb: boolean }[];
  startups: Startups | null;
  /** Nobody can ride it quicker than this, in seconds; `block` is the same for the crooked block. */
  fastest: number;
  block: number;
  /** Where along the lane the bot aims, as [distance, sideways] points. */
  line: [number, number][];
  /** Share of the usual grip: less in the snow. */ grip: number;
  /** The coins never get up again. */ frozen: boolean;
  /** How thick the fog is: one over the metres it takes to swallow two thirds of what you see. */ fog?: number;
  /** After sunset. */ night?: boolean;
  /** Hard: what comes down on you. */ storm?: Storm;
}

export const HILLS = ['20th'] as const;
export type HillId = (typeof HILLS)[number];

/** Raise your way up: each level is the same street with something else going on in it. */
export type Level = 1 | 2 | 3 | 4 | 5;
export const LEVELS: Level[] = [1, 2, 3, 4, 5];
/** How hard the street is on you, in a match: the host picks, for everybody. The bike rides the same on all three, and medium is the street you ride alone. */
export type Mode = 'easy' | 'medium' | 'hard';
export const MODES: Mode[] = ['easy', 'medium', 'hard'];
export const modeFrom = (v: unknown): Mode => MODES.find((m) => m === v) ?? 'medium';
/** What a dollar is worth on each. */
export const PAYS: Record<Mode, number> = { easy: 0.6, medium: 1, hard: 1.5 };
/** Leaderboards, one per level and difficulty: times only compare on the same street. The first keeps the name it had when it was the only one. */
export const board = (l: Level, m: Mode = 'medium') =>
  `${HILLS[0]}${l === 1 ? '' : `-${l}`}${m === 'medium' ? '' : `-${m}`}`;
export const modeOf = (b: string): Mode => MODES.find((m) => b.endsWith(`-${m}`)) ?? 'medium';
export const levelOf = (b: string): Level => LEVELS.find((l) => board(l, modeOf(b)) === b) ?? 1;
/** What is in the paper today. It changes the street for one run. Empty: a slow news day. */
export type News = '' | 'winter' | 'rush' | 'ai' | 'down';
export const NEWS: News[] = ['', 'winter', 'rush', 'ai', 'down'];
/** Seeded random numbers, so that everyone in a room gets the same questions and the same headline. */
export const dice = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** The headline that goes with a seed. */
export const newsOf = (seed: number): News => NEWS[Math.floor(dice(seed)() * NEWS.length)];
/** Where on the road the AI bubble pops. */
export const popAt = (seed: number) => 430 + 270 * dice(seed * 7 + 3)();
/** One run: which level, what the headline is, and the number everything random comes from. */
export interface Draw {
  level: Level;
  news: News;
  seed: number;
  /** Medium if it does not say. */ mode?: Mode;
}
export const PLAIN: Draw = { level: 1, news: '', seed: 1 };

const SNOW = 0.88;
const dasher =
  (bridge: number, hall: number) =>
  (s0: number, v: number, d: number, sway: number, beat: number, look: number): MovingCar => ({
    s0,
    v,
    d,
    sway,
    beat,
    look,
    scooter: true,
    min: bridge + 14 + look * 2.6,
    max: hall - 16 - (look % 11) * 2.6,
  });
/** Level 1. Zero to Demo Day: 20th Street from Potrero Hill to Pier 70. */
function twentieth(meta: HillMeta, news: News): Course {
  const S = meta.s,
    B = meta.bridge!,
    H = meta.hall!,
    up = S.mississippi + 47,
    box = B[0] - 12.5,
    bed = B[0] + 72,
    coin = B[0] + 128,
    hall = H[0],
    stage = hall + 53;
  const dash = dasher(B[1], hall);
  return {
    start: S.mississippi + 12,
    finish: H[1] - 4,
    fastest: 34,
    block: 0,
    grip: news === 'winter' ? SNOW : 1,
    frozen: news === 'winter',
    tight: [
      { a: B[0] + 2, b: B[1] - 2, walk: 1.7, kerb: true },
      { a: hall, b: H[1], walk: 0.5, kerb: false },
    ],
    ramps: [
      { s: up, d: 1.1, len: 4.8, w: 3.4, h: 1.0, look: 'up', name: 'Upvoted', pts: 100 },
      { s: box - 4.6, d: 0, len: 4.4, w: 5.4, h: 1.2, look: 'flap', name: 'Cleared Dropbox', pts: 200 },
      { s: stage, d: 0, len: 7, w: 11, h: 1.75, look: 'stage', name: 'Demo Day', pts: 200 },
    ],
    moving: [
      dash(478, 1.6, 0.8, 1.7, 7.2, 0),
      dash(507, 1.1, -1.4, 1.5, 6.4, 1),
      dash(536, 1.9, 1.6, 1.5, 8.1, 2),
      dash(566, 0.9, -0.6, 1.9, 7.6, 3),
      dash(594, 1.5, 1.3, 1.6, 6.8, 4),
      dash(618, 1.2, -1.7, 1.5, 8.4, 5),
      dash(646, 1.0, 0.4, 1.9, 7.0, 6),
      dash(646, -3.0, -2.9, 0.7, 5.8, 7),
      dash(690, -2.6, -2.6, 0.8, 6.2, 8),
      dash(726, -3.2, -3.1, 0.6, 5.6, 9),
      dash(704, -2.0, 3.0, 0.7, 6.6, 10),
      ...(news === 'rush'
        ? [
            dash(484, 0.8, -2.2, 0.9, 6.9, 11),
            dash(530, 1.4, 1.9, 1.0, 7.7, 12),
            dash(549, 0.8, -2.0, 1.0, 6.1, 13),
            dash(588, 1.0, 1.4, 1.2, 8.3, 14),
            dash(604, 0.6, -2.6, 0.7, 7.3, 15),
            dash(642, 0.9, 1.4, 1.2, 6.6, 16),
            dash(666, 0.8, -1.6, 1.2, 7.9, 17),
            dash(674, -2.4, -2.2, 0.8, 6.0, 18),
            dash(745, -2.8, 2.6, 0.7, 6.4, 19),
            dash(760, -3.0, -2.8, 0.6, 5.9, 20),
            dash(686, 0.6, 2.6, 0.7, 7.1, 21),
          ]
        : []),
    ],
    startups: {
      gates: [],
      mutes: [],
      down: { s: up - 1, len: 6.4, d: -2.5, w: 3.4, h: 0 },
      box: { s: box, len: 6.4, d: 0, w: 5.8, h: 1.2 },
      bed: { s: bed, len: 5.4, d: 0, w: 6.6, h: 0.5, up: 5.7 },
      coins: [
        { s: coin, d: -2.2, r: 2.1, phase: 0 },
        { s: coin + 24, d: 2.1, r: 2.1, phase: 1.9 },
        { s: coin + 48, d: -0.3, r: 2.3, phase: 3.6 },
      ],
      pads: [
        { s: B[1] + 6, len: 5, d: 0, w: 2.8, h: 0 },
        { s: S.tennessee + 14, len: 5, d: -2.2, w: 2.8, h: 0 },
        { s: S.third + 14, len: 5, d: 2.1, w: 2.8, h: 0 },
        { s: S.illinois + 14, len: 5, d: 0, w: 2.8, h: 0 },
      ],
      desks: [
        [12, -3.3],
        [12, 3.2],
        [24, 1.7],
        [24, -4.6],
        [36, -1.9],
        [36, 4.5],
      ].map(([a, d], i) => ({ s: hall + a, d, hs: 0.55, hd: 0.95, h: 1.2, look: i })),
      judges: { s: stage + 8.4, len: 3, d: 0, w: 11, h: 1.15 },
      hall: [hall, H[1]],
      signs: [
        { s: up - 12, at: up + 5.5, name: 'Reddit', batch: 'Summer 2005', logo: 'reddit' },
        { s: box - 18, at: box + 3, name: 'Dropbox', batch: 'Summer 2007', logo: 'dropbox' },
        { s: bed - 16, at: bed + 2.7, name: 'Airbnb', batch: 'Winter 2009', logo: 'airbnb' },
        { s: coin - 14, at: coin + 12, name: 'Coinbase', batch: 'Summer 2012', logo: 'coinbase' },
        { s: B[1] + 20, at: B[1] + 34, name: 'DoorDash', batch: 'Summer 2013', logo: 'doordash' },
      ],
    },
    line: [
      [0, 0],
      [up - 16, 0.8],
      [up + 6, 0.9],
      [box - 14, 0],
      [bed + 4, 0],
      [coin - 14, 1.6],
      [coin, 2.6],
      [coin + 24, -2.8],
      [coin + 48, 3.4],
      [B[1] + 4, 0],
      [S.tennessee + 6, -1.6],
      [S.tennessee + 20, -1.8],
      [S.third + 6, 1.6],
      [S.third + 20, 1.8],
      [S.illinois + 14, 0],
      [hall + 5, 0],
      [hall + 12, -0.2],
      [hall + 23, -1.3],
      [hall + 26, -1.2],
      [hall + 36, 1.1],
      [stage, 0.5],
      [meta.hall![1] + 60, 0],
    ],
  };
}
/** What every level shares: where it starts and ends, the walls, and the stage in the office. */
function street(meta: HillMeta, news: News) {
  const S = meta.s,
    B = meta.bridge!,
    H = meta.hall!,
    hall = H[0],
    stage = hall + 53;
  const base = {
    start: S.mississippi + 12,
    finish: H[1] - 4,
    fastest: 34,
    block: 0,
    grip: news === 'winter' ? SNOW : 1,
    frozen: news === 'winter',
    tight: [
      { a: B[0] + 2, b: B[1] - 2, walk: 1.7, kerb: true },
      { a: hall, b: H[1], walk: 0.5, kerb: false },
    ],
  };
  return {
    S,
    B,
    H,
    hall,
    stage,
    base,
    last: { s: stage, d: 0, len: 7, w: 11, h: 1.75, look: 'stage', name: 'Demo Day', pts: 200 } as Ramp,
    judges: { s: stage + 8.4, len: 3, d: 0, w: 11, h: 1.15 },
    dash: dasher(B[1], hall),
  };
}

/** Level 2. The interview: six questions on the way down and one more in the office. The doors stand where nobody parks. */
function interview(meta: HillMeta, news: News, seed: number): Course {
  const { S, B, H, hall, base, last, judges, dash } = street(meta, news),
    r = dice(seed * 31 + 7),
    up = S.mississippi + 47;
  const at = [B[0] + 40, B[0] + 112, B[0] + 190, 481, 549, 648, hall + 27],
    pick = QUESTIONS.map((_, i) => i);
  for (let i = pick.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [pick[i], pick[j]] = [pick[j], pick[i]];
  }
  const gates: Gate[] = at.map((s, i) => {
    const three = i === 1 || i === 2,
      doors = three ? [-3.2, 0, 3.2] : [-1.9, 1.9],
      right = Math.floor(r() * doors.length),
      wrong = r() < 0.5 ? [1, 2] : [2, 1];
    return {
      s,
      doors,
      w: three ? 3.0 : 3.5,
      right,
      q: pick[i],
      order: doors.map((_, k) => (k === right ? 0 : wrong.pop()!)),
    };
  });
  const line: [number, number][] = [
    [0, 0],
    [up - 16, 0.8],
    [up + 6, 0.9],
    [B[0] - 14, 0],
  ];
  for (const g of gates) line.push([g.s - 14, g.doors[g.right]], [g.s + 5, g.doors[g.right]]);
  line.push([hall + 48, 0], [H[1] + 60, 0]);
  return {
    ...base,
    line,
    ramps: [
      { s: up, d: 1.1, len: 4.8, w: 3.4, h: 1.0, look: 'laptop', name: 'Live demo', pts: 100 },
      { s: B[0] - 17, d: 0, len: 6.4, w: 5.4, h: 1.5, look: 'chart', name: 'Hockey stick growth', pts: 200 },
      { ...last, name: 'The decision' },
    ],
    // Timed to be well clear of the doors when you get there.
    moving: [
      dash(522, 1.3, -0.7, 1.6, 7.8, 8),
      dash(585, 1.2, 0.6, 1.6, 6.2, 9),
      dash(690, 1.0, -0.5, 1.6, 7.1, 3),
      ...(news !== 'rush'
        ? []
        : [
            dash(490, 0.9, -1.4, 1.4, 6.4, 1),
            dash(565, 0.9, 1.5, 1.4, 8.1, 2),
            dash(540, 1.7, -1.0, 1.5, 7.6, 4),
            dash(640, 1.0, 1.0, 1.5, 6.8, 5),
            dash(660, 0.9, -1.4, 1.4, 8.4, 6),
          ]),
    ],
    startups: {
      coins: [],
      mutes: [],
      desks: [],
      gates,
      judges,
      hall: [hall, H[1]],
      pads: [
        { s: B[1] + 6, len: 5, d: 0, w: 2.8, h: 0 },
        { s: 515, len: 5, d: 0, w: 2.8, h: 0 },
        { s: S.illinois + 40, len: 5, d: 0, w: 2.8, h: 0 },
      ],
      signs: [
        { s: up - 12, at: up + 5.5, name: 'The Interview', batch: 'Ten minutes. No small talk', logo: 'ycombinator' },
      ],
    },
  };
}

/** Level 3. The batch: Instacart, Twitch and Docker, all shipping at once. */
function batch(meta: HillMeta, news: News): Course {
  const { S, B, H, hall, stage, base, last, judges, dash } = street(meta, news),
    up = S.mississippi + 47,
    live = B[0] + 116;
  const cart = (
    s0: number,
    v: number,
    d: number,
    sway: number,
    wave: number,
    max: number,
    look: number,
  ): MovingCar => ({ s0, v, d, sway, wave, look, cart: true, min: s0, max });
  const jam = (s0: number, d: number, look: number): MovingCar => ({
    s0,
    v: 0,
    d,
    look,
    whale: true,
    min: s0,
    max: s0,
  });
  const whale = (s0: number, v: number, d: number, go: number, halt: number, look: number): MovingCar => ({
    s0,
    v,
    d,
    look,
    whale: true,
    stop: [go, halt],
    min: s0,
    max: s0 + 95,
  });
  return {
    ...base,
    ramps: [
      { s: up, d: -1.1, len: 4.8, w: 3.4, h: 1.0, look: 'carrot', name: 'Carrot on a stick', pts: 100 },
      { s: live, d: 0, len: 5, w: 4.6, h: 1.25, look: 'clip', name: 'Clip that', pts: 200 },
      last,
    ],
    moving: [
      cart(112, 4.2, 0.6, 2.0, 34, 300, 0),
      cart(126, 5.4, -0.5, 2.1, 41, 300, 1),
      cart(139, 3.8, 0.2, 2.2, 37, 300, 2),
      cart(152, 4.6, 0, 2.3, 46, 300, 9),
      /* these stay clear of the ramp and of where you land */ cart(198, 3.9, 0.4, 3.4, 52, 283, 3),
      cart(212, 3.3, -0.6, 3.3, 45, 272, 4),
      cart(229, 2.4, 0.8, 3.2, 58, 262, 5),
      cart(338, 3.6, -0.4, 3.4, 49, 423, 6),
      cart(350, 3.9, 0.6, 3.1, 55, 415, 7),
      cart(362, 2.6, 0, 3.4, 43, 407, 8),
      whale(446, 3.0, 1.8, 2.4, 3.2, 0),
      whale(474, 2.6, -1.8, 1.8, 3.8, 1),
      whale(508, 2.8, 1.7, 2.8, 2.6, 2),
      whale(541, 2.2, -1.9, 1.6, 4.2, 3),
      whale(580, 2.6, 1.8, 2.2, 3.4, 4),
      whale(613, 2.0, -1.7, 2.0, 3.0, 5),
      whale(640, 1.8, 1.9, 1.5, 4.0, 6),
      whale(662, 1.6, -1.8, 1.8, 3.6, 7),
      jam(704, 2.45, 8),
      jam(704.6, -2.45, 9) /* two of them, side by side, waiting for each other */,
      dash(560, 1.2, 0.3, 1.8, 7.0, 0),
      dash(660, 1.0, -0.6, 1.7, 7.6, 3),
      ...(news === 'rush'
        ? [
            dash(486, 1.3, 0.2, 1.7, 6.7, 1),
            dash(602, 1.1, 0.4, 1.6, 7.9, 2),
            dash(716, 1.2, 0.8, 1.6, 6.9, 4),
            dash(734, -1.6, -2.7, 0.7, 6.1, 5),
            dash(730, -1.4, 2.8, 0.7, 5.8, 6),
          ]
        : []),
    ],
    startups: {
      coins: [],
      gates: [],
      judges,
      hall: [hall, H[1]],
      chat: [B[0] + 34, B[1] - 6],
      mutes: [
        { s: B[0] + 70, len: 5, d: -3.6, w: 2.6, h: 0 },
        { s: B[0] + 142, len: 5, d: 3.6, w: 2.6, h: 0 },
        { s: B[0] + 196, len: 5, d: -3.4, w: 2.6, h: 0 },
      ],
      pads: [
        { s: B[1] + 6, len: 5, d: 0, w: 2.8, h: 0 },
        { s: S.tennessee + 14, len: 5, d: 2.2, w: 2.8, h: 0 },
        { s: S.third + 14, len: 5, d: -2.1, w: 2.8, h: 0 },
        { s: S.illinois + 14, len: 5, d: 0, w: 2.8, h: 0 },
      ],
      desks: [
        [11, 2.4],
        [11, -4.2],
        [23, -2.0],
        [23, 4.6],
        [35, 0.2],
        [35, -5],
      ].map(([a, d], i) => ({ s: hall + a, d, hs: 0.55, hd: 0.95, h: 1.2, look: i })),
      signs: [
        { s: up - 12, at: up + 5.5, name: 'Instacart', batch: 'Summer 2012', logo: 'instacart' },
        { s: B[0] + 16, at: live + 2, name: 'Twitch', batch: 'Winter 2007', logo: 'twitch' },
        { s: B[1] + 20, at: B[1] + 34, name: 'Docker', batch: 'Summer 2010', logo: 'docker' },
      ],
    },
    line: [
      [0, 0],
      [up - 16, -0.8],
      [up + 6, -0.9],
      [B[0] - 10, 0],
      [live - 14, 0],
      [live + 6, 0],
      [B[1] + 4, 0],
      [S.tennessee + 6, 0],
      [hall + 2, 0],
      [hall + 11, -0.8],
      [hall + 21, 1.3],
      [hall + 24, 1.4],
      [hall + 34, 2.6],
      [stage, 1.4],
      [H[1] + 60, 0],
    ],
  };
}

/** Level 4. Series A: you cannot see far, and everyone wants to talk. The loose sheets hang over the road; the rest come with an investor attached. */
function seriesA(meta: HillMeta, news: News, seed: number): Course {
  const { S, B, H, hall, stage, base, last, judges, dash } = street(meta, news),
    r = dice(seed * 17 + 11),
    up = S.mississippi + 47,
    merge = B[0] + 116;
  const deck = (n: number) => {
      let left: number[] = [];
      return () => {
        if (!left.length) {
          left = Array.from({ length: n }, (_, i) => i);
          for (let i = n - 1; i > 0; i--) {
            const j = Math.floor(r() * (i + 1));
            [left[i], left[j]] = [left[j], left[i]];
          }
        }
        return left.pop()!;
      };
    },
    good = deck(GOOD.length),
    bad = deck(BAD.length);
  // Rows across the road: where the good one hangs, where the bad ones do. Mirrored at random.
  const rows: [number, number | null, number[]][] = [
      [134, 0.9, []],
      [170, -1.8, [1.8]],
      [262, 2.6, [-1.0]],
      [404, -3.0, [0.4, 3.6]],
      [447, 1.7, [-1.8]],
      [519, -1.4, [2.1]],
      [590, 2.0, [-1.5]],
      [612, null, [0]],
      [688, -2.0, [1.6]],
      [712, null, [2.4, -2.4]],
    ],
    sheets: Sheet[] = [],
    line: [number, number][] = [
      [0, 0],
      [up - 16, 0.8],
      [up + 6, 0.9],
    ];
  for (const [s, g, b] of rows) {
    const m = r() < 0.5 ? -1 : 1,
      sway = 0.3;
    if (g !== null) {
      sheets.push({ s, d: g * m, good: true, terms: good(), sway, phase: r() * 6.28 });
      line.push([s - 9, g * m], [s + 3, g * m]);
    } else {
      const free = b.length > 1 ? 0 : 2.6 * m;
      line.push([s - 8, free], [s + 3, free]);
    }
    for (const d of b)
      sheets.push({ s: s + (r() - 0.5) * 3, d: d * m, good: false, terms: bad(), sway, phase: r() * 6.28 });
    if (s === 262) line.push([merge - 14, 0], [merge + 8, 0]);
  }
  const side = () => (r() < 0.5 ? -1 : 1),
    both = side(),
    last2 = side(),
    pitches: Pitch[] = (
      [
        [100, side(), true],
        [172, side(), false],
        [240, side(), true],
        [306, both, true],
        [322, -both, false],
        [418, side(), false],
        [496, side(), true],
        [588, last2, false],
        [630, -last2, true],
      ] as [number, number, boolean][]
    ).map(([s, d, g]) => ({ s, side: d, good: g, terms: g ? good() : bad() }));
  line.push(
    [hall + 2, 0],
    [hall + 11, -0.8],
    [hall + 21, 1.3],
    [hall + 24, 1.4],
    [hall + 34, 2.6],
    [stage, 1.4],
    [H[1] + 60, 0],
  );
  return {
    ...base,
    line,
    fog: 1 / 32,
    ramps: [
      { s: up, d: 1.1, len: 4.8, w: 3.4, h: 1.0, look: 'card', name: 'Payment went through', pts: 100 },
      { s: merge, d: 0, len: 5, w: 4.6, h: 1.25, look: 'merge', name: 'Merged without review', pts: 200 },
      { ...last, name: 'The closing' },
    ],
    moving: [
      dash(474, 1.3, 0.8, 1.5, 7.2, 0),
      dash(556, 1.1, -0.9, 1.6, 6.6, 1),
      dash(648, 0.9, 0.5, 1.6, 7.8, 3),
      dash(706, -2.2, 3.1, 0.5, 6.4, 8),
      ...(news !== 'rush'
        ? []
        : [
            dash(500, 1.0, -1.6, 1.2, 6.9, 2),
            dash(592, 1.0, -1.6, 1.2, 7.4, 5),
            dash(676, 0.8, 1.3, 1.3, 6.2, 6),
            dash(730, -2.4, -3.0, 0.5, 6.0, 9),
          ]),
    ],
    startups: {
      coins: [],
      gates: [],
      mutes: [],
      judges,
      hall: [hall, H[1]],
      sheets,
      pitches,
      pads: [
        { s: B[1] + 6, len: 5, d: 0, w: 2.8, h: 0 },
        { s: S.third + 14, len: 5, d: -2.1, w: 2.8, h: 0 },
        { s: S.illinois + 14, len: 5, d: 0, w: 2.8, h: 0 },
      ],
      desks: [
        [11, 2.4],
        [11, -4.2],
        [23, -2.0],
        [23, 4.6],
        [35, 0.2],
        [35, -5],
      ].map(([a, d], i) => ({ s: hall + a, d, hs: 0.55, hd: 0.95, h: 1.2, look: i })),
      signs: [
        { s: up - 12, at: up + 5.5, name: 'Stripe', batch: 'Summer 2009', logo: 'stripe' },
        { s: merge - 14, at: merge + 2, name: 'GitLab', batch: 'Winter 2015', logo: 'gitlab' },
        { s: B[1] + 20, at: B[1] + 34, name: 'Sand Hill Road', batch: 'Everyone here is an investor', logo: 'terms' },
      ],
    },
  };
}

/** Level 5. The IPO: at night, down a stock chart, and out over the bears through the opening bell. It ends at the office door. */
function goingPublic(meta: HillMeta, news: News, seed: number): Course {
  const { S, B, H, hall, base, last, judges, dash } = street(meta, news),
    r = dice(seed * 23 + 5),
    up = S.mississippi + 47,
    lip = hall - 63.5,
    mir = () => (r() < 0.5 ? -1 : 1);
  const bear = (s0: number, d: number, sway: number, beat: number, look: number, v = 0.35): MovingCar => ({
      s0,
      v,
      d,
      sway,
      beat,
      look,
      beast: 'bear',
      min: s0 - 1,
      max: s0 + 22,
    }),
    pen = (s0: number, d: number, look: number): MovingCar => ({
      s0,
      v: 0,
      d,
      look,
      beast: 'bear',
      pen: true,
      min: s0,
      max: s0,
    });
  const bull = (s0: number, v: number, d: number, sway: number, look: number, max: number): MovingCar => ({
    s0,
    v,
    d,
    sway,
    wave: 46,
    look,
    beast: 'bull',
    min: s0,
    max,
  });
  // Rows of red candles, and the lane that stays open. Mirrored at random, like the green ones you can ride up.
  const g1 = mir(),
    g2 = mir(),
    rows: [number, number, number[], number?][] = [
      [198, 0, [-2.9, 2.9]],
      [221, -2.4, [0.6, 3.9], -g1],
      [287, 0, [-3.3, 3.3]],
      [306, 2.6, [-0.7, -4.2], g2],
      [330, -1.9, [1.4], -g2],
      [398, 1.9, [-1.6, -4.9]],
      [500, -1.7, [1.8]],
      [596, 1.6, [-1.9]],
    ];
  const candles: Candle[] = [],
    line: [number, number][] = [
      [0, 0],
      [up - 16, 0.8],
      [up + 6, 0.9],
    ],
    rampLine: [number, number][] = [
      [238, 1.7 * g1],
      [250, 1.7 * g1],
      [346, 1.7 * g2],
      [358, 1.7 * g2],
    ];
  for (const [s, free, reds, side] of rows) {
    const m = side ?? mir();
    for (const d of reds)
      candles.push({
        s: s + (r() - 0.5) * 2,
        d: d * m,
        lo: 0.55,
        hi: 1.9 + r() * 1.3,
        beat: 2.6 + r() * 1.6,
        phase: r(),
      });
    line.push([s - 9, free * m], [s + 3, free * m]);
  }
  line.push(...rampLine, [lip - 26, 0], [H[1] + 60, 0]);
  line.sort((a, b) => a[0] - b[0]);
  return {
    ...base,
    line,
    night: true,
    finish: hall - 7,
    fastest: 28,
    tight: [...base.tight, { a: lip - 14, b: hall - 12, walk: 0.3, kerb: true }],
    ramps: [
      { s: up, d: 1.1, len: 4.8, w: 3.4, h: 1.0, look: 'filing', name: 'Filed the S-1', pts: 100 },
      { s: 246, d: 1.7 * g1, len: 4.6, w: 2.9, h: 1.05, look: 'green', name: 'Rode the rally', pts: 150 },
      { s: 354, d: 1.7 * g2, len: 4.6, w: 2.9, h: 1.05, look: 'green', name: 'Rode the rally', pts: 150 },
      { s: lip - 12, d: 0, len: 12, w: 7, h: 3.2, look: 'bell', name: 'Went public', pts: 400 },
      last,
    ],
    moving: [
      bear(124, -0.6, 2.0, 8.4, 0),
      bear(160, 0.6, 2.2, 9.2, 1),
      bear(446, 0.4, 2.2, 9.6, 2),
      bear(531, -0.5, 1.9, 8.8, 3),
      bear(618, 0.3, 1.9, 9.8, 4),
      bull(180, 8.2, 1.0, 1.5, 0, 474),
      bull(262, 7.4, -1.2, 1.6, 1, 478),
      bull(410, 7.8, 0.6, 1.5, 2, 644),
      bull(470, 6.6, -0.6, 1.5, 3, 648),
      ...[-2.7, -0.9, 0.9, 2.7].flatMap((d, i) => [
        pen(lip + 5, d, 5 + i),
        pen(lip + 8.4, d + (i % 2 ? 0.25 : -0.25), 9 + i),
      ]),
      ...[
        dash(478, 1.4, 1.0, 1.4, 7.0, 0),
        dash(566, 1.2, -0.8, 1.5, 6.6, 3),
        ...(news !== 'rush'
          ? []
          : [
              dash(514, 1.1, -1.4, 1.2, 7.3, 1),
              dash(548, 1.0, 1.3, 1.3, 6.4, 2),
              dash(582, 0.9, 1.2, 1.3, 7.7, 4),
              dash(606, 0.8, -1.2, 1.2, 6.9, 5),
            ]),
      ].map((c) => ({ ...c, max: 648 })),
    ],
    startups: {
      coins: [],
      gates: [],
      mutes: [],
      desks: [],
      judges,
      hall: [hall, H[1]],
      candles,
      bell: { s: lip + 10, r: 2.9, y0: 1.5, y1: 9.4 },
      soft: { s: lip + 13, len: 35, d: 0, w: 6.6, h: 0.3 },
      pads: [
        { s: B[1] + 6, len: 5, d: 0, w: 2.8, h: 0 },
        { s: S.third + 14, len: 5, d: 0, w: 2.8, h: 0 },
        { s: lip - 38, len: 5, d: 0, w: 3.4, h: 0 },
      ],
      signs: [
        { s: up - 12, at: up + 5.5, name: 'Dropbox', batch: 'DBX', logo: 'dropbox' },
        { s: B[0] + 20, at: B[0] + 50, name: 'Airbnb', batch: 'ABNB', logo: 'airbnb' },
        { s: B[0] + 128, at: B[0] + 158, name: 'Coinbase', batch: 'COIN', logo: 'coinbase' },
        { s: B[1] + 20, at: B[1] + 34, name: 'DoorDash', batch: 'DASH', logo: 'doordash' },
        { s: S.third + 30, at: S.third + 40, name: 'Reddit', batch: 'RDDT', logo: 'reddit' },
      ],
    },
  };
}
/** How tall a candle is right now. */
export const candleAt = (c: Candle, t: number) =>
  c.lo + (c.hi - c.lo) * (0.5 - 0.5 * Math.cos((t / c.beat + c.phase) * 6.2832));
export const sheetAt = (q: Sheet, t: number) => q.d + q.sway * Math.sin(t * 1.3 + q.phase);
const plain = (meta: HillMeta, q: Draw): Course =>
  q.level === 5
    ? goingPublic(meta, q.news, q.seed)
    : q.level === 4
      ? seriesA(meta, q.news, q.seed)
      : q.level === 2
        ? interview(meta, q.news, q.seed)
        : q.level === 3
          ? batch(meta, q.news)
          : twentieth(meta, q.news);
/** Fewer in your way, and they take their time. */
function easier(c: Course, level: Level): Course {
  let dashers = 0,
    carts = 0;
  return {
    ...c,
    moving: c.moving
      .filter((q) => (q.scooter ? dashers++ % 2 === 0 : q.cart ? carts++ % 3 !== 2 : true))
      .map((q) =>
        // Those at the interview are timed to be clear of the doors.
        q.scooter && level !== 2
          ? { ...q, v: q.v * 0.7, sway: q.sway! * 0.8, beat: q.beat! * 1.35 }
          : q.cart
            ? { ...q, sway: q.sway! * 0.8 }
            : q.beast === 'bear' && !q.pen
              ? { ...q, sway: q.sway! * 0.8, beat: q.beat! * 1.3 }
              : q,
      ),
  };
}
/** More in your way, swinging wider, and on every level one thing you have not met before. */
function harder(c: Course, meta: HillMeta, q: Draw): Course {
  const r = dice(q.seed * 41 + 3),
    moving = [...c.moving];
  // It is always lunch time.
  if (q.news !== 'rush') {
    const id = (m: MovingCar) => `${m.s0} ${m.look}`,
      here = new Set(c.moving.map(id));
    moving.push(...plain(meta, { ...q, news: 'rush' }).moving.filter((m) => m.scooter && !here.has(id(m))));
  }
  const out: Course = {
    ...c,
    moving: moving.map((m) =>
      m.scooter
        ? { ...m, sway: Math.max(m.sway!, Math.min(m.sway! * 1.35, 3.2 - Math.abs(m.d))) }
        : m.whale && m.stop
          ? { ...m, v: m.v * 1.65, sudden: true }
          : m.beast === 'bear' && !m.pen
            ? { ...m, wary: true }
            : m,
    ),
  };
  if (q.level === 1) {
    const hall = meta.hall![0];
    out.moving.push({
      s0: hall - 14,
      v: -5.5,
      d: 2.7,
      sway: 0.3,
      beat: 5.2,
      look: 22,
      scooter: true,
      wrong: true,
      min: meta.bridge![1] + 14,
      max: hall - 14,
    });
  }
  const S = c.startups!;
  if (q.level === 4 && S.sheets) {
    // Three green ones have fine print. They hang alone, so there is room on either side when you find out.
    const rows = [170, 447, 519, 590, 688],
      line = c.line.map((p) => [...p] as [number, number]);
    let sheets = S.sheets;
    for (let n = 0; n < 3; n++) {
      const s = rows.splice(Math.floor(r() * rows.length), 1)[0];
      sheets = sheets
        .filter((x) => x.good || Math.abs(x.s - s) > 4)
        .map((x) => (x.s === s ? { ...x, good: false, lure: x.terms, terms: Math.floor(r() * BAD.length) } : x));
      const d = sheets.find((x) => x.s === s)!.d;
      for (const p of line) if (p[0] > s - 10 && p[0] < s + 4) p[1] = d - Math.sign(d) * 2.2;
    }
    out.line = line;
    out.startups = { ...S, sheets };
  }
  return out;
}
export const course = (meta: HillMeta, q: Draw = PLAIN): Course => {
  const c = plain(meta, q);
  return q.mode === 'easy' ? easier(c, q.level) : q.mode === 'hard' ? harder(c, meta, q) : c;
};
/** How close you are, in metres, when a green sheet with fine print turns over: from here, and it takes this long. */
export const FINE = { from: 27, over: 6 };
/** How close you are when the answers come up on the doors. */
export const REVEAL = 32;

/** The coin climbs, hangs, then crashes: height of its lower rim above the road. */
export function coinAt(c: Coin, t: number, frozen = false) {
  if (frozen) return 0;
  const u = (t + c.phase) % 5.6;
  if (u < 3.3) {
    const k = u / 3.3;
    return 3.9 * k * k * (3 - 2 * k) + 0.16 * Math.sin(u * 9) * k;
  }
  if (u < 3.9) return 3.9;
  if (u < 4.35) {
    const k = (u - 3.9) / 0.45;
    return 3.9 * (1 - k * k);
  }
  return 0.22 * Math.max(0, Math.sin((u - 4.35) * 9)) * Math.exp(-(u - 4.35) * 4);
}
/** True while it is on its way down or lying there. */
export const coinDown = (c: Coin, t: number, frozen = false) => frozen || (t + c.phase) % 5.6 > 3.9;
