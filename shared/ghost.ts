// Ghost recordings: 15 samples a second, second-order deltas, varints. A 50 s run is about 4 KB. Version 2 adds flips; version 1 links still play.
import type { Sim } from './physics.ts';

export const GHOST_HZ = 15,
  GHOST_EVERY = 4,
  VERSION = 2;
export const F_TUCK = 1,
  F_AIR = 4, // 2 was the skid, in runs from before it was taken out
  F_CRASH = 8,
  F_BRAKE = 16,
  F_STRETCH = 32;
export interface GhostFrame {
  x: number;
  z: number;
  h: number;
  yaw: number;
  lean: number;
  flags: number;
  flip?: number;
}
export interface Ghost {
  time: number;
  frames: GhostFrame[];
}

export class Recorder {
  frames: GhostFrame[] = [];
  capture(sim: Sim) {
    if (sim.tick % GHOST_EVERY) return;
    this.frames.push(snapshot(sim));
  }
}
export function snapshot(sim: Sim): GhostFrame {
  return {
    x: sim.x,
    z: sim.z,
    h: Math.max(0, sim.y - sim.track.height(sim.loc.s, sim.loc.d)),
    yaw: sim.crash > 0 ? sim.yaw + sim.crashSpin : sim.yaw,
    lean: sim.lean,
    flip: sim.flip,
    flags:
      (sim.tucking ? F_TUCK : 0) |
      (sim.air ? F_AIR : 0) |
      (sim.crash > 0 ? F_CRASH : 0) |
      (sim.braking ? F_BRAKE : 0) |
      (sim.stretch > 0.4 ? F_STRETCH : 0),
  };
}

export function encodeGhost(g: Ghost): Uint8Array<ArrayBuffer> {
  const out: number[] = [VERSION];
  const u = (v: number) => {
    v = Math.floor(v);
    while (v > 127) {
      out.push((v % 128) | 128);
      v = Math.floor(v / 128);
    }
    out.push(v);
  };
  const i = (v: number) => u(v < 0 ? -v * 2 - 1 : v * 2);
  u(Math.round(g.time * 1000));
  u(g.frames.length);
  // Channels are stored one after another: like values sit together and gzip well.
  const channel = (get: (f: GhostFrame) => number, order: 1 | 2) => {
    let a = 0,
      da = 0;
    for (const f of g.frames) {
      const v = Math.round(get(f)),
        d = v - a;
      i(order === 2 ? d - da : d);
      a = v;
      da = d;
    }
  };
  channel((f) => f.x * 100, 2);
  channel((f) => f.z * 100, 2);
  channel((f) => f.yaw * 200, 2);
  channel((f) => f.h * 50, 1);
  channel((f) => f.lean * 60, 1);
  for (let k = 0; k < g.frames.length;) {
    let n = 1;
    while (k + n < g.frames.length && g.frames[k + n].flags === g.frames[k].flags) n++;
    out.push(g.frames[k].flags);
    u(n);
    k += n;
  }
  // Flips are rare, so only the stretches where the bike is off level are stored: gap, length, then the angles.
  const lit = g.frames.map((f) => Math.round((f.flip ?? 0) * 30));
  for (let k = 0; k < lit.length;) {
    let z = 0;
    while (k + z < lit.length && !lit[k + z]) z++;
    let n = 0;
    while (k + z + n < lit.length && lit[k + z + n]) n++;
    u(z);
    u(n);
    let a = 0;
    for (let j = 0; j < n; j++) {
      i(lit[k + z + j] - a);
      a = lit[k + z + j];
    }
    k += z + n;
  }
  return Uint8Array.from(out);
}

export function decodeGhost(b: Uint8Array): Ghost {
  let p = 1;
  const byte = () => {
    if (p >= b.length) throw new Error('ghost data is cut short');
    return b[p++];
  };
  const u = () => {
    let v = 0,
      m = 1;
    for (;;) {
      const c = byte();
      v += (c & 127) * m;
      if (c < 128) return v;
      m *= 128;
      if (m > 2 ** 42) throw new Error('bad ghost number');
    }
  };
  const i = () => {
    const v = u();
    return v % 2 ? -(v + 1) / 2 : v / 2;
  };
  if (b[0] !== 1 && b[0] !== 2) throw new Error('unknown ghost version');
  const time = u() / 1000,
    n = u();
  if (n < 2 || n > 15 * 400) throw new Error('bad ghost length');
  const channel = (scale: number, order: 1 | 2) => {
    const o = new Array<number>(n);
    let a = 0,
      da = 0;
    for (let k = 0; k < n; k++) {
      const d = i() + (order === 2 ? da : 0);
      a += d;
      da = d;
      o[k] = a / scale;
    }
    return o;
  };
  const x = channel(100, 2),
    z = channel(100, 2),
    yaw = channel(200, 2),
    h = channel(50, 1),
    lean = channel(60, 1);
  const flags: number[] = [];
  while (flags.length < n) {
    const f = byte(),
      c = u();
    if (c < 1 || flags.length + c > n) throw new Error('bad ghost flags');
    for (let k = 0; k < c; k++) flags.push(f);
  }
  const flip = new Array<number>(n).fill(0);
  if (b[0] === 2)
    for (let k = 0; k < n;) {
      const z = u(),
        m = u();
      if (z + m < 1 || k + z + m > n) throw new Error('bad ghost flips');
      let a = 0;
      for (let j = 0; j < m; j++) flip[k + z + j] = (a += i()) / 30;
      k += z + m;
    }
  return {
    time,
    frames: x.map((_, k) => ({
      x: x[k],
      z: z[k],
      h: h[k],
      yaw: yaw[k],
      lean: lean[k],
      flags: flags[k],
      flip: flip[k],
    })),
  };
}

export const toB64 = (b: Uint8Array) => {
  let s = '';
  for (const c of b) s += String.fromCharCode(c);
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
};
export const fromB64 = (s: string) =>
  Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

/** Position at time t (seconds since drop-in), smoothed between samples. Frame k was taken at tick (k+1)*GHOST_EVERY. */
export function sampleGhost(g: Ghost, t: number, out: GhostFrame): GhostFrame {
  const F = g.frames,
    f = Math.max(0, Math.min(F.length - 1.0001, t * GHOST_HZ - 1)),
    k = Math.floor(f),
    u = f - k;
  const a = F[Math.max(0, k - 1)],
    b = F[k],
    c = F[Math.min(F.length - 1, k + 1)],
    d = F[Math.min(F.length - 1, k + 2)];
  const cr = (p: number, q: number, r: number, s: number) =>
    q + 0.5 * u * (r - p + u * (2 * p - 5 * q + 4 * r - s + u * (3 * (q - r) + s - p)));
  out.x = cr(a.x, b.x, c.x, d.x);
  out.z = cr(a.z, b.z, c.z, d.z);
  out.h = b.h + (c.h - b.h) * u;
  out.yaw = b.yaw + (c.yaw - b.yaw) * u;
  out.lean = b.lean + (c.lean - b.lean) * u;
  out.flags = b.flags;
  const f0 = b.flip ?? 0,
    f1 = c.flip ?? 0;
  out.flip = f0 + Math.atan2(Math.sin(f1 - f0), Math.cos(f1 - f0)) * u;
  return out;
}
