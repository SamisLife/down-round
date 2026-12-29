// Live rooms: up to 8 riders, one shared countdown, positions relayed 15 times a second. Rooms live in memory.
import type { WebSocket } from 'ws';
import { cleanName } from '../shared/validate.ts';
import { LEVELS, type Level } from '../shared/course.ts';

export const MAX_PLAYERS = 8,
  COUNTDOWN = 3600;
export const COLORS = ['#e2523c', '#3c78b4', '#f0b23a', '#4a9a78', '#b65a94', '#6a62bd', '#e8864a', '#2f8f9d'];
interface Player {
  id: number;
  name: string;
  color: string;
  ws: WebSocket;
  pos: number[] | null;
  fin: number;
  racing: boolean;
  out: boolean;
  msgs: number;
}
class Room {
  players = new Map<number, Player>();
  phase: 'lobby' | 'race' = 'lobby';
  level: Level = 1;
  startAt = 0;
  firstFin = 0;
  timer: NodeJS.Timeout | null = null;
  dirty = false;
  private n = 0;
  readonly code: string;
  readonly gone: () => void;
  constructor(code: string, gone: () => void) {
    this.code = code;
    this.gone = gone;
  }
  send(p: Player, m: unknown) {
    if (p.ws.readyState === 1 && p.ws.bufferedAmount < 65536) p.ws.send(JSON.stringify(m));
  }
  all(m: unknown) {
    const s = JSON.stringify(m);
    for (const p of this.players.values()) if (p.ws.readyState === 1 && p.ws.bufferedAmount < 65536) p.ws.send(s);
  }
  roster() {
    for (const p of this.players.values())
      this.send(p, {
        k: 'room',
        code: this.code,
        level: this.level,
        you: p.id,
        phase: this.phase,
        racing: p.racing,
        players: [...this.players.values()].map((q) => ({
          id: q.id,
          name: q.name,
          color: q.color,
          fin: q.fin,
          racing: q.racing,
          out: q.out,
        })),
      });
  }
  join(ws: WebSocket, name: string) {
    if (this.players.size >= MAX_PLAYERS) {
      ws.send(JSON.stringify({ k: 'full' }));
      ws.close(4001, 'full');
      return;
    }
    const used = new Set([...this.players.values()].map((p) => p.color)),
      id = ++this.n;
    const p: Player = {
      id,
      name: cleanName(name),
      color: COLORS.find((c) => !used.has(c)) ?? COLORS[0],
      ws,
      pos: null,
      fin: 0,
      racing: false,
      out: false,
      msgs: 0,
    };
    this.players.set(id, p);
    ws.on('message', (d, bin) => {
      if (bin || (d as Buffer).length > 400 || ++p.msgs > 60) return;
      let m: unknown;
      try {
        m = JSON.parse(String(d));
      } catch {
        return;
      }
      if (m && typeof m === 'object') this.on(p, m as Record<string, unknown>);
    });
    ws.on('close', () => {
      this.players.delete(id);
      if (!this.players.size) {
        this.stop();
        this.gone();
      } else {
        this.settle();
        this.roster();
      }
    });
    ws.on('error', () => ws.close());
    if (!this.timer) this.timer = setInterval(() => this.tick(), 66);
    this.roster();
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
  private secs = 0;
  tick() {
    if (Date.now() - this.secs > 1000) {
      this.secs = Date.now();
      for (const p of this.players.values()) p.msgs = 0;
      if (this.phase === 'race' && this.firstFin && Date.now() - this.firstFin > 45_000) {
        for (const p of this.players.values()) p.racing = false;
        this.settle();
      }
    }
    if (!this.dirty) return;
    this.dirty = false;
    const o: Record<string, number[]> = {};
    for (const p of this.players.values()) if (p.pos) o[p.id] = p.pos;
    this.all({ k: 'p', p: o });
  }
  /** Back to the lobby once nobody is still riding. */
  settle() {
    if (this.phase === 'race' && ![...this.players.values()].some((p) => p.racing && !p.fin)) {
      this.phase = 'lobby';
      for (const p of this.players.values()) p.racing = false;
    }
  }
  on(p: Player, m: Record<string, unknown>) {
    if (m.k === 'go' && this.phase === 'lobby') {
      this.phase = 'race';
      this.startAt = Date.now() + COUNTDOWN;
      this.firstFin = 0;
      let lane = 0;
      const seed = Math.floor(Math.random() * 1e9);
      /* same questions and headline for everyone */ for (const q of this.players.values()) {
        q.fin = 0;
        q.pos = null;
        q.racing = true;
        q.out = false;
        this.send(q, { k: 'count', in: COUNTDOWN, lane: lane++, level: this.level, seed });
      }
      this.roster();
    } else if (
      m.k === 's' &&
      Array.isArray(m.a) &&
      m.a.length >= 8 &&
      m.a.length <= 9 &&
      m.a.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e5)
    ) {
      p.pos = m.a as number[];
      this.dirty = true;
    } else if (
      m.k === 'fin' &&
      p.racing &&
      !p.fin &&
      typeof m.t === 'number' &&
      m.t > 15 &&
      m.t * 1000 < Date.now() - this.startAt + 2500
    ) {
      p.fin = Math.round(m.t * 1000) / 1000;
      this.firstFin ||= Date.now();
      this.settle();
      this.roster();
    } else if (m.k === 'quit' && p.racing) {
      p.racing = false;
      p.out = true;
      this.settle();
      this.roster();
    } else if (m.k === 'level' && this.phase === 'lobby' && LEVELS.includes(m.level as Level)) {
      this.level = m.level as Level;
      this.roster();
    } else if (m.k === 'name') {
      p.name = cleanName(m.name);
      this.roster();
    } else if (m.k === 't') this.send(p, { k: 't', c: m.c });
  }
}
export class Rooms {
  private rooms = new Map<string, Room>();
  join(code: string, ws: WebSocket, name: string) {
    let r = this.rooms.get(code);
    if (!r) {
      if (this.rooms.size >= 2000) {
        ws.close(4002, 'busy');
        return;
      }
      this.rooms.set(code, (r = new Room(code, () => this.rooms.delete(code))));
    }
    r.join(ws, name);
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
