// Talks to the server. Every call fails soft: the game works fully offline, minus the shared leaderboard.
import { decodeGhost, encodeGhost, fromB64, toB64, type Ghost } from '../shared/ghost.ts';
import { COURSE } from '../shared/physics.ts';
import { LEVELS, board, modeFrom, type Level, type Mode, type News } from '../shared/course.ts';

export interface Challenge {
  id: string | null;
  name: string;
  ghost: Ghost;
  level: Level;
  mode: Mode;
}
export interface BoardRow {
  id: string;
  name: string;
  ms: number;
}
export interface Posted {
  id: string;
  key: string;
  rank: number;
  best: number;
  total: number;
}
const ADJ = ['Foggy', 'Steep', 'Salty', 'Golden', 'Windy', 'Brick', 'Sunny', 'Rusty', 'Mellow', 'Wobbly'],
  NOUN = [
    'Pelican',
    'Parrot',
    'Sea Lion',
    'Trolley',
    'Burrito',
    'Sourdough',
    'Hydrangea',
    'Kingpin',
    'Coyote',
    'Ferry',
  ];
const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* private mode */
    }
  },
};
const seatKey = [...crypto.getRandomValues(new Uint8Array(12))].map((v) => v.toString(16).padStart(2, '0')).join('');
export const me = {
  get name() {
    let n = store.get('hb-name');
    if (!n) {
      const r = (a: string[]) => a[Math.floor(Math.random() * a.length)];
      n = `${r(ADJ)} ${r(NOUN)}`;
      store.set('hb-name', n);
    }
    return n;
  },
  set name(v: string) {
    store.set('hb-name', v.trim().slice(0, 18) || 'Rider');
  },
  /** Still the name the game made up. */
  get nameless() {
    const [a, ...b] = me.name.split(' ');
    return ADJ.includes(a) && NOUN.includes(b.join(' '));
  },
  /** Your place in a match, for this tab only: a dropped line or a reload does not lose it. */
  get seat() {
    let s = seatKey;
    try {
      s = sessionStorage.getItem('hb-seat') ?? '';
      if (!s) sessionStorage.setItem('hb-seat', (s = seatKey));
    } catch {
      /* private mode */
    }
    return s;
  },
  get pid() {
    let p = store.get('hb-pid');
    if (!p) {
      p = toB64(crypto.getRandomValues(new Uint8Array(18)));
      store.set('hb-pid', p);
    }
    return p;
  },
  best(hill: string): Ghost | null {
    const s = store.get(`hb-best-${hill}.${COURSE}`);
    if (!s) return null;
    try {
      return decodeGhost(fromB64(s));
    } catch {
      return null;
    }
  },
  saveBest(hill: string, g: Ghost) {
    store.set(`hb-best-${hill}.${COURSE}`, toB64(encodeGhost(g)));
  },
  /** The highest level you may ride. Anyone who had already finished the street when it was the only level has the second one open. */
  get level(): Level {
    const n = Math.max(
      Number(store.get('hb-level') ?? 1) || 1,
      ...LEVELS.map((l) => (store.get(`hb-best-${board(l)}.${COURSE}`) ? l + 1 : 1)),
    );
    return LEVELS.findLast((l) => l <= n) ?? 1;
  },
  unlock(l: number) {
    const was = me.level;
    if (l > LEVELS.length) store.set('hb-done', '1');
    if (l <= LEVELS.length && l > (Number(store.get('hb-level')) || 1)) store.set('hb-level', String(l));
    return me.level > was;
  },
  /** Down the last level at least once: from then on you may pick how hard it is. */
  get done() {
    return !!store.get('hb-done') || !!store.get(`hb-best-${board(5)}.${COURSE}`);
  },
  /** How hard you like it, riding alone. Medium until you have been all the way. */
  get mode(): Mode {
    return me.done ? modeFrom(store.get('hb-mode')) : 'medium';
  },
  set mode(m: Mode) {
    store.set('hb-mode', m);
  },
  /** The levels you have finished on this difficulty. */
  did(m: Mode): Level[] {
    if (m === 'medium') return LEVELS.filter((l) => l < me.level || me.done);
    const v = (store.get(`hb-did-${m}`) ?? '').split(',').map(Number);
    return LEVELS.filter((l) => v.includes(l));
  },
  finish(l: Level, m: Mode) {
    me.unlock(l + 1);
    if (m !== 'medium') store.set(`hb-did-${m}`, [...new Set([...me.did(m), l])].join(','));
  },
  /** Finished all five levels on hard, in one match or alone: yours to keep. */
  get gold() {
    return !!store.get('hb-gold');
  },
  earn() {
    store.set('hb-gold', '1');
  },
  /** The last headline, so that you never get the same one twice running. Null before your first run. */
  get news() {
    return store.get('hb-news') as News | null;
  },
  set news(v: News | null) {
    store.set('hb-news', v ?? '');
  },
};
async function call<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/${path}`, {
    ...(body ? { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}),
    signal: AbortSignal.timeout(7000),
  });
  if (!(r.headers.get('content-type') ?? '').includes('json')) throw new Error('offline');
  const v = await r.json();
  if (!r.ok) throw new Error(v.error ?? 'failed');
  return v as T;
}
const isLevel = (v: unknown): Level => LEVELS.find((l) => l === Number(v)) ?? 1;
const unpack = (v: { id: string; name: string; ghost: string; level?: number; mode?: string }): Challenge => ({
  id: v.id,
  name: v.name,
  level: isLevel(v.level),
  mode: modeFrom(v.mode),
  ghost: decodeGhost(fromB64(v.ghost)),
});
export const net = {
  board: (hill: string, ms = 0) =>
    call<{ top: BoardRow[]; riders: number; next: BoardRow | null }>(
      `board/${hill}${ms ? `?ms=${Math.round(ms)}` : ''}`,
    ),
  ghost: async (id: string) => unpack(await call(`runs/${encodeURIComponent(id)}`)),
  /** `worth`: the valuation, for the picture of a challenge link. */
  post: (hill: string, g: Ghost, worth?: number) =>
    call<Posted>('runs', { hill, pid: me.pid, name: me.name, ghost: toB64(encodeGhost(g)), worth }),
  rename: (p: Posted, name: string) => call(`runs/${p.id}/name`, { key: p.key, name }),
};
/** The rival named by this page's link: inlined by the server, fetched by id, or carried whole in the #hash. */
export async function challengeFromUrl(): Promise<{ challenge: Challenge | null; missing: boolean }> {
  const el = document.getElementById('challenge'),
    id = new URLSearchParams(location.search).get('ghost'),
    h = /^#g=([\w-]+)~(.*)$/.exec(location.hash);
  try {
    if (el?.textContent) return { challenge: unpack(JSON.parse(el.textContent)), missing: false };
    if (h)
      return {
        challenge: {
          id: null,
          name: decodeURIComponent(h[2]).slice(0, 18) || 'Rider',
          level: isLevel(new URLSearchParams(location.search).get('level')),
          mode: modeFrom(new URLSearchParams(location.search).get('mode')),
          ghost: decodeGhost(fromB64(h[1])),
        },
        missing: false,
      };
    if (id) return { challenge: await net.ghost(id), missing: false };
  } catch {
    return { challenge: null, missing: true };
  }
  return { challenge: null, missing: false };
}
/** The picture of a challenge link, at the very address that the link gives to chat apps. */
export const cardOf = (posted: Posted, name: string) => `/card/${posted.id}.jpg?${new URLSearchParams({ by: name })}`;
export function challengeLink(level: Level, mode: Mode, posted: Posted | null, g: Ghost) {
  const at = `${location.origin}/`,
    q = [level > 1 ? `level=${level}` : '', mode === 'medium' ? '' : `mode=${mode}`].filter(Boolean).join('&');
  return posted
    ? `${at}?ghost=${posted.id}${q && `&${q}`}`
    : `${at}${q && `?${q}`}#g=${toB64(encodeGhost(g))}~${encodeURIComponent(me.name)}`;
}

export interface Peer {
  id: number;
  name: string;
  color: string;
  /** This level: the time at the finish, in which order (-1: not down yet), on the road at all, ran out of time, falls. */
  fin: number;
  place: number;
  racing: boolean;
  out: boolean;
  falls: number;
  /** Points before this level, and with it. */
  base: number;
  total: number;
  ready: boolean;
  wins: number;
  gold: boolean;
  away: boolean;
}
export interface RoomState {
  code: string;
  level: Level;
  /** How hard this match is, and what the host has picked for the next one. */
  mode: Mode;
  want: Mode;
  /** Settles everything random in this level, for somebody who only looks on. */
  seed: number;
  you: number;
  host: number;
  phase: 'lobby' | 'race' | 'break' | 'final';
  /** Milliseconds until the next level starts by itself, and until time is up for those still riding. */
  next: number | null;
  left: number | null;
  players: Peer[];
  /** When this arrived, on this page's clock. */
  at: number;
}
export class Room {
  state: RoomState | null = null;
  onState: (s: RoomState) => void = () => {};
  onCount: (start: {
    ms: number;
    lane: number;
    of: number;
    level: Level;
    mode: Mode;
    seed: number;
    base: number;
  }) => void = () => {};
  /** The line dropped, and is back. */
  onLine: (up: boolean) => void = () => {};
  /** Where everybody is, and the investors after those who have any. */
  onPos: (p: Record<string, number[]>, suits: Record<string, number[]>) => void = () => {};
  /** A friend has ridden into you. */
  onPush: (from: number, a: number[]) => void = () => {};
  onGone: (why: string) => void = () => {};
  private ws!: WebSocket;
  private rtt = 60;
  private left = false;
  private full = false;
  /** When the line dropped, or 0. */
  private down = 0;
  private readonly code: string;
  constructor(code: string) {
    this.code = code;
    this.open();
  }
  private open() {
    const ws = (this.ws = new WebSocket(
      `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?room=${this.code}&name=${encodeURIComponent(me.name)}&seat=${me.seat}${me.gold ? '&gold' : ''}`,
    ));
    ws.onopen = () => {
      if (this.down) this.onLine(true);
      this.down = 0;
      this.send({ k: 't', c: performance.now() });
    };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.k === 'room') {
        m.at = performance.now();
        this.state = m;
        this.onState(m);
      } else if (m.k === 'count')
        this.onCount({
          ms: m.in - this.rtt / 2,
          lane: m.lane,
          of: Number(m.of) || 1,
          level: isLevel(m.level),
          mode: modeFrom(m.mode),
          seed: Number(m.seed) || 1,
          base: Number(m.base) || 0,
        });
      else if (m.k === 'p') this.onPos(m.p, m.b ?? {});
      else if (m.k === 'push') this.onPush(m.from, m.a);
      else if (m.k === 't') this.rtt = performance.now() - m.c;
      else if (m.k === 'full') this.full = true;
    };
    ws.onclose = (e) => {
      if (this.left || ws !== this.ws) return;
      if (this.full) return this.onGone('That match already has 8 riders.');
      if (e.code === 4003) return this.onGone('This match is open in another tab.');
      if (!this.state) return this.onGone('Matches are not available right now.');
      // Your seat is kept for a while: keep knocking.
      if (!this.down) {
        this.down = performance.now();
        this.onLine(false);
      }
      if (performance.now() - this.down > 25_000) return this.onGone('Lost the connection to the match.');
      setTimeout(() => {
        if (!this.left) this.open();
      }, 900);
    };
  }
  send(m: unknown) {
    if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m));
  }
  leave() {
    this.left = true;
    this.ws.close(4000, 'left');
  }
  static code() {
    const a = 'BCDFGHJKLMNPQRSTVWXZ';
    return [...crypto.getRandomValues(new Uint8Array(5))].map((v) => a[v % 20]).join('');
  }
}
