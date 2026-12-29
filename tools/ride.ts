// Rides a level headless with the bot. Usage: node tools/ride.ts [level] [headline] [--trace] [--save]
import { readFileSync, writeFileSync } from 'node:fs';
import { parseHill } from '../shared/hill.ts';
import { Track } from '../shared/track.ts';
import { NEWS, board, type Level, type News } from '../shared/course.ts';
import { Sim } from '../shared/physics.ts';
import { drive, PACE, type BotSkill } from '../shared/bot.ts';
import { Recorder, encodeGhost } from '../shared/ghost.ts';
const hill = '20th',
  b = readFileSync(new URL(`../public/data/${hill}.bin`, import.meta.url));
const track = new Track(parseHill(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer));
const level = Number(process.argv.find((a) => /^[12345]$/.test(a)) ?? 1) as Level,
  news = (NEWS.find((n) => n && process.argv.includes(n)) ?? '') as News;
track.set({ level, news, seed: 1 });
const trace = process.argv.includes('--trace');
const skills: Record<string, BotSkill> = {
  pace: PACE,
  slow: { grip: 5.5, look: 0.5, slide: false, tuck: false },
  fast: { grip: 9.9, look: 0.42, slide: true, tuck: true },
};
for (const [name, skill] of Object.entries(skills)) {
  const sim = new Sim(track),
    rec = new Recorder(),
    ev: Record<string, number> = {};
  let split = 0;
  while (!sim.finished && sim.t < 200) {
    sim.step(drive(sim, skill));
    rec.capture(sim);
    for (const e of sim.events) {
      ev[e] = (ev[e] ?? 0) + 1;
      if (trace && e !== 'scrape')
        console.log(
          sim.t.toFixed(1),
          e,
          's',
          sim.loc.s.toFixed(0),
          'v',
          sim.v.toFixed(1),
          'd',
          sim.loc.d.toFixed(1),
          sim.styles.map((q) => `${q.name} ${q.pts}`).join(),
        );
    }
    if (!split && sim.loc.s > track.hill.meta.crooked[1]) split = sim.t;
  }
  const bytes = encodeGhost({ time: sim.finished, frames: rec.frames });
  console.log(
    name,
    'time',
    sim.finished,
    'crooked',
    split.toFixed(1),
    'score',
    sim.score,
    'top',
    (sim.topSpeed * 2.237).toFixed(0) + ' mph',
    JSON.stringify(ev),
    bytes.length + ' B',
  );
  if (process.argv.includes('--save') && name === 'pace')
    writeFileSync(new URL(`../public/data/${board(level)}.ghost`, import.meta.url), bytes);
}
