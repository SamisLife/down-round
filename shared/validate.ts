// Server-side sanity check: does this ghost describe a possible run of the course?
import { F_CRASH, type Ghost } from './ghost.ts';
import type { Loc, Track } from './track.ts';

// The limits in course.ts are beyond what the bike's grip and gravity allow.
export function checkRun(track: Track, g: Ghost): string | null {
  const F = g.frames;
  if (g.time < track.course.fastest || g.time > 390) return 'time out of range';
  if (Math.abs(F.length - g.time * 15) > 6) return 'length does not match time';
  const l: Loc = { s: track.start, d: 0, tx: 1, tz: 0, hw: 0 };
  let ps = track.start,
    crossed = 0,
    block = 0;
  for (let i = 0; i < F.length; i++) {
    const f = F[i];
    if (f.flags & F_CRASH) return 'fell on the way down';
    if (i && Math.hypot(f.x - F[i - 1].x, f.z - F[i - 1].z) > 45 / 15) return 'moved too fast';
    track.locate(f.x, f.z, l.s, l);
    const c = track.at(l.s);
    if (Math.hypot(f.x - c.x, f.z - c.z) > l.hw + track.hill.meta.walk + 1) return 'left the street';
    if (!i && Math.abs(l.s - track.start) > 3) return 'did not start at the line';
    if (!block && track.course.block && l.s >= track.hill.meta.crooked[1]) {
      block = (i + 1) / 15;
      if (block < track.course.block) return 'crooked block ridden too fast';
    }
    if (l.s - ps > 4) return 'skipped part of the course';
    if (!crossed && l.s >= track.finish) crossed = (i + 1) / 15 - (l.s - track.finish) / Math.max(0.01, l.s - ps) / 15;
    ps = l.s;
  }
  if (!crossed) {
    const a = F[F.length - 1],
      b = F[F.length - 2],
      v = Math.hypot(a.x - b.x, a.z - b.z) * 15;
    crossed = F.length / 15 + (track.finish - ps) / Math.max(1, v);
    if (track.finish - ps > v / 15 + 0.6) return 'did not finish';
  }
  return Math.abs(crossed - g.time) > 0.12 ? 'time does not match the ride' : null;
}
export const cleanName = (s: unknown) =>
  (typeof s === 'string' ? s : '')
    .normalize('NFKC')
    .replace(/[\p{C}<>]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18) || 'Rider';
