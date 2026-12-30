import { F_AIR, F_SLIDE, F_CRASH, GHOST_HZ, type GhostFrame } from '../shared/ghost.ts';
import type { Track } from '../shared/track.ts';

export interface Shot {
  kind: 'low' | 'pan' | 'front' | 'finish' | 'stage' | 'wheel' | 'bell';
  from: number;
  to: number;
  rate: number;
}

interface Highlights {
  duration: number;
  lost: boolean;
  frontWheelLoose: boolean;
  bell: number;
  stage: number;
  best: { pts: number; t: number };
  closeCalls: readonly number[];
}

const frameTime = (index: number) => (index + 1) / GHOST_HZ;

function longest(frames: readonly GhostFrame[], flag: number) {
  let start = 0,
    bestStart = 0,
    length = 0;
  for (let i = 0; i < frames.length; i++) {
    if (!(frames[i].flags & flag)) start = i + 1;
    else if (i - start + 1 > length) {
      length = i - start + 1;
      bestStart = start;
    }
  }
  return length ? { time: frameTime(bestStart), duration: length / GHOST_HZ } : null;
}

function firstRamp(track: Track, frames: readonly GhostFrame[]) {
  const loc = { s: track.start, d: 0, tx: 1, tz: 0, hw: 0 };
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    track.locate(frame.x, frame.z, loc.s, loc);
    if (loc.s > track.ramps[0].s) return frameTime(i);
  }
  return frameTime(frames.length);
}

/** Shot times are in simulation seconds. Rate controls playback speed. */
export function planReplay(track: Track, frames: readonly GhostFrame[], highlights: Highlights): Shot[] {
  const { duration, lost, frontWheelLoose, bell, stage, best, closeCalls } = highlights;
  if (lost) {
    const shots: Shot[] = [
      { kind: 'pan', from: Math.max(0.3, duration - 0.7), to: duration + 1.5, rate: 0.5 },
      { kind: 'front', from: Math.max(0.3, duration - 0.35), to: duration + 1.3, rate: 0.35 },
    ];
    if (frontWheelLoose) shots.push({ kind: 'wheel', from: duration + 0.7, to: duration + 3.6, rate: 0.9 });
    return shots;
  }
  const crash = longest(frames, F_CRASH),
    slide = longest(frames, F_SLIDE),
    air = longest(frames, F_AIR);
  const opening = crash
    ? crash.time - 0.5
    : slide && slide.duration > 0.4
      ? slide.time - 0.3
      : closeCalls[0]
        ? closeCalls[0] - 0.7
        : firstRamp(track, frames);
  const from = Math.max(0.5, opening);
  const shots: Shot[] = [{ kind: 'low', from, to: from + 1.7, rate: 0.55 }];
  if (bell >= 0) shots.push({ kind: 'bell', from: bell - 0.75, to: bell + 0.85, rate: 0.4 });
  else if (stage) shots.push({ kind: 'stage', from: stage - 1.15, to: stage + 0.2, rate: 0.42 });
  else if (best.pts >= 70) shots.push({ kind: 'front', from: best.t - 1.25, to: best.t + 0.25, rate: 0.42 });
  else if (air && air.duration > 0.35)
    shots.push({ kind: 'front', from: air.time - 0.25, to: air.time + air.duration + 0.2, rate: 0.36 });
  else if (closeCalls.length)
    shots.push({ kind: 'pan', from: closeCalls.at(-1)! - 0.8, to: closeCalls.at(-1)! + 0.7, rate: 0.5 });
  shots.push({
    kind: 'finish',
    from: duration - 0.85,
    to: Math.min(duration + 0.28, frameTime(frames.length - 2)),
    rate: 0.33,
  });
  return shots;
}
