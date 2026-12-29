// Talks to the server. Every call fails soft: the game works fully offline, minus the shared leaderboard.
import { decodeGhost, encodeGhost, fromB64, toB64, type Ghost } from '../shared/ghost.ts';
import { COURSE } from '../shared/physics.ts';
import { HILLS, LEVELS, board, type Level, type News } from '../shared/course.ts';

export interface Challenge {
  id: string | null;
  name: string;
  ghost: Ghost;
  level: Level;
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
    if (l <= LEVELS.length && l > (Number(store.get('hb-level')) || 1)) store.set('hb-level', String(l));
    return me.level > was;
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
const unpack = (v: { id: string; name: string; ghost: string; level?: number }): Challenge => ({
  id: v.id,
  name: v.name,
  level: isLevel(v.level),
  ghost: decodeGhost(fromB64(v.ghost)),
});
export const net = {
  board: (hill: string, ms = 0) =>
    call<{ top: BoardRow[]; riders: number; next: BoardRow | null }>(
      `board/${hill}${ms ? `?ms=${Math.round(ms)}` : ''}`,
    ),
  ghost: async (id: string) => unpack(await call(`runs/${encodeURIComponent(id)}`)),
  post: (hill: string, g: Ghost) =>
    call<Posted>('runs', { hill, pid: me.pid, name: me.name, ghost: toB64(encodeGhost(g)) }),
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
export function challengeLink(level: Level, posted: Posted | null, g: Ghost) {
  const at = `${location.origin}/${HILLS[0]}`;
  return posted
    ? `${at}?ghost=${posted.id}${level > 1 ? `&level=${level}` : ''}`
    : `${at}${level > 1 ? `?level=${level}` : ''}#g=${toB64(encodeGhost(g))}~${encodeURIComponent(me.name)}`;
}

export interface Peer {
  id: number;
  name: string;
  color: string;
  fin: number;
  racing: boolean;
  out?: boolean;
}
export interface RoomState {
  code: string;
  level?: Level;
  you: number;
  phase: 'lobby' | 'race';
  racing: boolean;
  players: Peer[];
}
export class Room {
  state: RoomState | null = null;
  onState: (s: RoomState) => void = () => {};
  onCount: (ms: number, lane: number, level: Level, seed: number) => void = () => {};
  onPos: (p: Record<string, number[]>) => void = () => {};
  onGone: (why: string) => void = () => {};
  private ws: WebSocket;
  private rtt = 60;
  private left = false;
  constructor(code: string) {
    this.ws = new WebSocket(
      `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?room=${code}&name=${encodeURIComponent(me.name)}`,
    );
    let full = false;
    this.ws.onopen = () => this.send({ k: 't', c: performance.now() });
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.k === 'room') {
        this.state = m;
        this.onState(m);
      } else if (m.k === 'count') this.onCount(m.in - this.rtt / 2, m.lane, isLevel(m.level), Number(m.seed) || 1);
      else if (m.k === 'p') this.onPos(m.p);
      else if (m.k === 't') this.rtt = performance.now() - m.c;
      else if (m.k === 'full') full = true;
    };
    this.ws.onclose = () => {
      if (!this.left)
        this.onGone(
          full
            ? 'That room already has 8 riders.'
            : this.state
              ? 'Lost the connection to the room.'
              : 'Live rooms are not available right now.',
        );
    };
  }
  send(m: unknown) {
    if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m));
  }
  leave() {
    this.left = true;
    this.ws.close();
  }
  static code() {
    const a = 'BCDFGHJKLMNPQRSTVWXZ';
    return [...crypto.getRandomValues(new Uint8Array(5))].map((v) => a[v % 20]).join('');
  }
}
