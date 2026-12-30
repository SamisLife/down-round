import { readFileSync } from 'node:fs';
import { parseHill } from '../shared/hill.ts';
import { Track } from '../shared/track.ts';
import type { Draw } from '../shared/course.ts';
import { Sim } from '../shared/physics.ts';
import { drive, PACE } from '../shared/bot.ts';
import { Recorder, type Ghost } from '../shared/ghost.ts';
export function track(hill = '20th', draw?: Draw) {
  const b = readFileSync(new URL(`../public/data/${hill}.bin`, import.meta.url));
  return new Track(parseHill(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer), draw);
}
export function ride(t: Track, skill = PACE) {
  const sim = new Sim(t),
    rec = new Recorder();
  while (!sim.finished && sim.t < 200) {
    sim.step(drive(sim, skill));
    rec.capture(sim);
  }
  return { sim, ghost: { time: sim.finished, frames: rec.frames } as Ghost };
}
