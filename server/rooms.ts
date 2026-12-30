// Rooms: up to 8 friends play a match, all five levels in a row, with one valuation that carries over.
// Positions are relayed 15 times a second. Rooms live in memory.
import type { WebSocket } from 'ws';
import { cleanName } from '../shared/validate.ts';
import { LEVELS, modeFrom, type Level, type Mode } from '../shared/course.ts';
import { BREAK, COUNTDOWN, LIMIT, MAX_PLAYERS, MIN_PLAYERS, SEAT, nextLevel, points } from '../shared/match.ts';

export const COLORS = ['#e2523c', '#3c78b4', '#f0b23a', '#4a9a78', '#b65a94', '#6a62bd', '#e8864a', '#2f8f9d'];
/** lobby: waiting for friends. race: riding. break: between two levels. final: after the IPO. */
export type Phase = 'lobby' | 'race' | 'break' | 'final';
interface Player {
  id: number;
  /** Only this rider's browser knows it: it gets them their seat back. */
  key: string;
  name: string;
  color: string;
  ws: WebSocket;
  /** When the connection dropped, or 0. */
  away: number;
  pos: number[] | null;
  /** The investors after them, for whoever looks on. */
  suits: number[] | null;
  /** When they last pushed somebody. */
  push: number;
  /** This level: on the road, over the line at, points, falls. */
  racing: boolean;
  fin: number;
  score: number;
  falls: number;
  /** Did not make it down in time. */
  out: boolean;
  /** Points from the levels before this one, and with this one. */
  base: number;
  total: number;
  ready: boolean;
  wins: number;
  /** Levels of this match finished on hard, and whether they ride the gold bike for having done all five once. */
  hard: number;
  gold: boolean;
  msgs: number;
}
const count = (v: unknown, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.max(0, Math.min(max, v))) : 0;
/** A list of plain numbers, this many of them. */
const numbers = (a: unknown, least: number, most: number, max = 1e6): a is number[] =>
  Array.isArray(a) &&
  a.length >= least &&
  a.length <= most &&
  a.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < max);
/** Two riders further apart than this, in metres, cannot be touching, however late the news is. */
const REACH = 16;

class Room {
  players = new Map<number, Player>();
  phase: Phase = 'lobby';
  level: Level = 1;
  /** How hard this match is, and what the host has picked for the next one. */
  mode: Mode = 'medium';
  want: Mode = 'medium';
  /** Settles everything random in this level. */
  seed = 1;
  startAt = 0;
  firstFin = 0;
  /** When the next level starts by itself, or 0. */
  next = 0;
  timer: NodeJS.Timeout | null = null;
  dirty = false;
  private n = 0;
  readonly code: string;
  readonly gone: () => void;
  /** Tests skip ahead on the road: believe their clock. */
  private readonly hurry: boolean;
  constructor(code: string, gone: () => void, hurry: boolean) {
    this.code = code;
    this.hurry = hurry;
    this.gone = gone;
  }
  send(p: Player, m: unknown) {
    if (p.ws.readyState === 1 && p.ws.bufferedAmount < 65536) p.ws.send(JSON.stringify(m));
  }
  all(m: unknown) {
    const s = JSON.stringify(m);
    for (const p of this.players.values()) if (p.ws.readyState === 1 && p.ws.bufferedAmount < 65536) p.ws.send(s);
  }
  get here() {
    return [...this.players.values()].filter((p) => !p.away);
  }
  /** Whoever has been in the room longest starts the match. */
  get host() {
    return this.here[0] ?? null;
  }
  /** Riders over the line, in order. */
  private get down() {
    return [...this.players.values()].filter((p) => p.racing && p.fin).sort((a, b) => a.fin - b.fin);
  }
  roster() {
    const now = Date.now(),
      down = this.down,
      players = [...this.players.values()].map((q) => ({
        id: q.id,
        name: q.name,
        color: q.color,
        fin: q.fin,
        place: down.indexOf(q),
        racing: q.racing,
        out: q.out,
        falls: q.falls,
        base: q.base,
        total: q.total,
        ready: q.ready,
        wins: q.wins,
        gold: q.gold,
        away: !!q.away,
      }));
    for (const p of this.here)
      this.send(p, {
        k: 'room',
        code: this.code,
        level: this.level,
        mode: this.mode,
        want: this.want,
        seed: this.seed,
        phase: this.phase,
        you: p.id,
        host: this.host?.id ?? 0,
        next: this.next ? Math.max(0, this.next - now) : null,
        left: this.phase === 'race' && this.firstFin ? Math.max(0, this.firstFin + LIMIT - now) : null,
        players,
      });
  }
  join(ws: WebSocket, name: string, key: string, gold: boolean) {
    const back = key ? [...this.players.values()].find((p) => p.key === key) : undefined;
    if (!back && this.players.size >= MAX_PLAYERS) {
      ws.send(JSON.stringify({ k: 'full' }));
      ws.close(4001, 'full');
      return;
    }
    let p: Player;
    if (back) {
      // The same rider again, after a lost connection or a reload: the old line goes, the seat and the money stay.
      const old = back.ws;
      p = back;
      p.ws = ws;
      p.away = 0;
      p.name = cleanName(name);
      old.close(4003, 'replaced');
    } else {
      const used = new Set([...this.players.values()].map((q) => q.color)),
        rest = [...this.players.values()].map((q) => q.base),
        id = ++this.n,
        // Coming in half-way, you start level with whoever is last.
        base = this.phase === 'lobby' || this.phase === 'final' || !rest.length ? 0 : Math.min(...rest);
      p = {
        id,
        key,
        name: cleanName(name),
        color: COLORS.find((c) => !used.has(c)) ?? COLORS[0],
        ws,
        away: 0,
        pos: null,
        suits: null,
        push: 0,
        racing: false,
        fin: 0,
        score: 0,
        falls: 0,
        out: false,
        base,
        total: base,
        ready: false,
        wins: 0,
        hard: 0,
        gold,
        msgs: 0,
      };
      this.players.set(id, p);
    }
    ws.on('message', (d, bin) => {
      if (p.ws !== ws || bin || (d as Buffer).length > 600 || ++p.msgs > 60) return;
      let m: unknown;
      try {
        m = JSON.parse(String(d));
      } catch {
        return;
      }
      if (m && typeof m === 'object') this.on(p, m as Record<string, unknown>);
    });
    ws.on('close', (code) => {
      if (p.ws !== ws || !this.players.has(p.id)) return;
      p.away = Date.now();
      // 4000: left with the button. Before a match there is no seat worth keeping for long either.
      if (code === 4000) this.drop(p);
      else {
        this.settle();
        this.roster();
      }
    });
    ws.on('error', () => ws.close());
    if (!this.timer) this.timer = setInterval(() => this.tick(), 66);
    this.roster();
  }
  private drop(p: Player) {
    this.players.delete(p.id);
    if (!this.players.size) {
      this.stop();
      this.gone();
      return;
    }
    // Nobody left to play against: back to waiting for friends. The podium stays up.
    if (this.phase === 'break' && this.players.size < MIN_PLAYERS) this.lobby();
    this.settle();
    this.roster();
  }
  private lobby() {
    this.phase = 'lobby';
    this.level = 1;
    this.next = 0;
    for (const p of this.players.values()) {
      p.base = p.total = p.fin = p.score = p.falls = 0;
      p.racing = p.out = p.ready = false;
    }
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
  private secs = 0;
  tick() {
    const now = Date.now();
    if (now - this.secs > 1000) {
      this.secs = now;
      for (const p of [...this.players.values()]) {
        p.msgs = 0;
        if (p.away && now - p.away > (this.phase === 'lobby' ? SEAT / 4 : SEAT)) this.drop(p);
      }
      if (!this.players.size) return;
      if (this.phase === 'race' && this.firstFin && now - this.firstFin > LIMIT) {
        for (const p of this.players.values()) if (p.racing && !p.fin) p.out = true;
        this.settle();
        this.roster();
      }
    }
    if (this.next && now >= this.next) this.go();
    if (!this.dirty) return;
    this.dirty = false;
    const o: Record<string, number[]> = {};
    for (const p of this.players.values()) if (p.pos && !p.away) o[p.id] = p.pos;
    const b: Record<string, number[]> = {};
    for (const p of this.players.values()) if (p.suits && o[p.id]) b[p.id] = p.suits;
    this.all(Object.keys(b).length ? { k: 'p', p: o, b } : { k: 'p', p: o });
  }
  /** Add up what this level is worth so far. */
  private tally() {
    const first = this.down[0]?.fin ?? 0;
    for (const p of this.players.values())
      p.total = p.base + (p.racing ? points(p.score, p.fin ? p.fin - first : null, this.level) : 0);
  }
  /** Over once nobody is still riding. Somebody who dropped off the line has a moment to come back. */
  private settle() {
    if (this.phase !== 'race') return;
    this.tally();
    const all = [...this.players.values()];
    if (all.some((p) => p.racing && !p.fin && !p.out)) return;
    const last = !nextLevel(this.level);
    if (this.mode === 'hard') for (const p of all) if (p.racing && p.fin && ++p.hard === LEVELS.length) p.gold = true;
    this.phase = last ? 'final' : 'break';
    this.next = last ? 0 : Date.now() + BREAK;
    if (last && all.length >= MIN_PLAYERS) {
      const top = Math.max(...all.map((p) => p.total));
      for (const p of all) if (p.total === top) p.wins++;
    }
    if (!last && all.length < MIN_PLAYERS) return this.lobby();
    this.keen();
  }
  /** Everybody has pressed ready. After the last level, one of them sets the clock going. */
  private keen() {
    if (this.phase !== 'break' && this.phase !== 'final') return;
    const here = this.here,
      yes = here.filter((p) => p.ready).length;
    if (this.phase === 'final') {
      if (here.length < MIN_PLAYERS || !yes) this.next = 0;
      else this.next ||= Date.now() + BREAK;
    }
    if (here.length && yes === here.length && (this.phase === 'break' || yes >= MIN_PLAYERS)) this.go();
  }
  private go() {
    const here = this.here;
    this.next = 0;
    if (here.length < MIN_PLAYERS && this.phase !== 'break') return;
    if (this.phase === 'break') this.level = nextLevel(this.level) ?? 1;
    else {
      this.level = 1;
      this.mode = this.want;
      for (const p of this.players.values()) p.total = p.hard = 0;
    }
    this.phase = 'race';
    this.startAt = Date.now() + COUNTDOWN;
    this.firstFin = 0;
    // The same questions and the same headline for everyone.
    const seed = (this.seed = Math.floor(Math.random() * 1e9));
    for (const p of this.players.values()) {
      p.base = p.total;
      p.fin = p.score = p.falls = 0;
      p.pos = p.suits = null;
      p.out = p.ready = false;
      p.racing = !p.away;
    }
    here.forEach((p, lane) =>
      this.send(p, {
        k: 'count',
        in: COUNTDOWN,
        lane,
        of: here.length,
        level: this.level,
        mode: this.mode,
        seed,
        base: p.base,
      }),
    );
    this.roster();
  }
  on(p: Player, m: Record<string, unknown>) {
    if (m.k === 'go') {
      if (this.phase === 'lobby' && p === this.host && this.here.length >= MIN_PLAYERS) this.go();
    } else if (m.k === 'mode') {
      // Between matches only: the one that is over keeps what it was played on.
      if (p !== this.host || (this.phase !== 'lobby' && this.phase !== 'final')) return;
      this.want = modeFrom(m.mode);
      if (this.phase === 'lobby') this.mode = this.want;
      this.roster();
    } else if (m.k === 'push') {
      // One rider bumps into another. Their own page works out what comes of it; this only makes sure that it can be true.
      const o = this.players.get(Number(m.to)),
        now = Date.now();
      if (!o || o === p || o.away || o.fin || p.fin || !o.pos || !p.pos || this.phase !== 'race') return;
      if (!o.racing || !p.racing || o.out || p.out || now - p.push < 250 || !numbers(m.a, 4, 4, 30)) return;
      if (Math.hypot(o.pos[1] - p.pos[1], o.pos[2] - p.pos[2]) > REACH) return;
      p.push = now;
      this.send(o, { k: 'push', from: p.id, a: m.a });
    } else if (m.k === 's' && numbers(m.a, 8, 11)) {
      p.pos = m.a;
      p.suits = numbers(m.b, 8, 16) ? m.b : null;
      this.dirty = true;
      if (this.phase === 'race' && p.racing && !p.fin && !p.out) {
        p.score = count(m.a[9], 1e5);
        p.falls = count(m.a[10], 99);
      }
    } else if (m.k === 'fin' && this.phase === 'race' && p.racing && !p.fin && !p.out && typeof m.t === 'number') {
      // `w`: how long ago that was, for a rider who was off the line when it happened.
      const real = (Date.now() - this.startAt) / 1000 - count(m.w, 60);
      if (!(m.t > 15) || (m.t > real + 2.5 && !this.hurry)) return;
      // A page in the background stands still while the others ride on: then the server's clock counts.
      p.fin = Math.round((real - m.t > 1.5 ? real : m.t) * 1000) / 1000;
      p.score = count(m.p, 1e5);
      p.falls = count(m.f, 99);
      this.firstFin ||= Date.now();
      this.settle();
      this.roster();
    } else if (m.k === 'quit' && this.phase === 'race' && p.racing && !p.fin) {
      p.out = true;
      this.settle();
      this.roster();
    } else if (m.k === 'ready') {
      const over = this.phase === 'break' || this.phase === 'final',
        done = this.phase === 'race' && !!nextLevel(this.level) && (!p.racing || !!p.fin || p.out);
      if (p.ready || (!over && !done)) return;
      p.ready = true;
      this.keen();
      this.roster();
    } else if (m.k === 'name') {
      p.name = cleanName(m.name);
      this.roster();
    } else if (m.k === 't') this.send(p, { k: 't', c: m.c });
  }
}
export class Rooms {
  private rooms = new Map<string, Room>();
  private readonly hurry: boolean;
  constructor(hurry = false) {
    this.hurry = hurry;
  }
  join(code: string, ws: WebSocket, name: string, key = '', gold = false) {
    let r = this.rooms.get(code);
    if (!r) {
      if (this.rooms.size >= 2000) {
        ws.close(4002, 'busy');
        return;
      }
      this.rooms.set(code, (r = new Room(code, () => this.rooms.delete(code), this.hurry)));
    }
    r.join(ws, name, /^[\w-]{12,40}$/.test(key) ? key : '', gold);
  }
  /** Whose invite this is, for the preview of the link. */
  host(code: string) {
    return this.rooms.get(code)?.host?.name ?? null;
  }
  get size() {
    return this.rooms.size;
  }
  close() {
    for (const r of this.rooms.values()) {
      r.stop();
      for (const p of r.players.values()) p.ws.terminate();
    }
    this.rooms.clear();
  }
}
