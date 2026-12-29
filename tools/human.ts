// Balance check: a keyboard player with slow reactions and on/off keys. Usage: node tools/human.ts [level] [headline]
import { readFileSync } from 'node:fs';
import { parseHill } from '../shared/hill.ts';
import { Track } from '../shared/track.ts';
import { NEWS, type Level, type News } from '../shared/course.ts';
import { Sim, type Input } from '../shared/physics.ts';
import { drive, type BotSkill } from '../shared/bot.ts';
const b = readFileSync(new URL(`../public/data/20th.bin`, import.meta.url)),
  track = new Track(parseHill(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer));
const level = Number(process.argv.find((a) => /^[12345]$/.test(a)) ?? 1) as Level,
  news = (NEWS.find((n) => n && process.argv.includes(n)) ?? '') as News;
console.log(`level ${level} ${news}`);
interface P {
  name: string;
  delay: number;
  dead: number;
  miss: number;
  skill: BotSkill;
}
const players: P[] = [
  { name: 'no input at all ', delay: 0, dead: 9, miss: 0, skill: { grip: 99, look: 0.5, slide: false, tuck: false } },
  {
    name: 'steers, no brake',
    delay: 13,
    dead: 0.3,
    miss: 0.1,
    skill: { grip: 99, look: 0.55, slide: false, tuck: false },
  },
  {
    name: 'beginner        ',
    delay: 15,
    dead: 0.35,
    miss: 0.12,
    skill: { grip: 6, look: 0.55, slide: false, tuck: false },
  },
  {
    name: 'regular         ',
    delay: 11,
    dead: 0.28,
    miss: 0.05,
    skill: { grip: 8, look: 0.5, slide: false, tuck: true },
  },
  {
    name: 'regular + slides',
    delay: 11,
    dead: 0.28,
    miss: 0.05,
    skill: { grip: 9, look: 0.5, slide: true, tuck: true },
  },
  {
    name: 'expert + slides ',
    delay: 7,
    dead: 0.22,
    miss: 0.01,
    skill: { grip: 9.9, look: 0.44, slide: true, tuck: true },
  },
];
for (const p of players) {
  const times: number[] = [],
    crashes: number[] = [],
    scr: number[] = [],
    pts: number[] = [],
    where = new Map<number, number>(),
    why = new Map<string, number>();
  let wrong = 0,
    home = 0;
  let boosts = 0;
  for (let run = 0; run < 40; run++) {
    track.set({ level, news, seed: run + 1 });
    let seed = run * 7919 + 1;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647,
      sim = new Sim(track),
      q: Input[] = [];
    let skip = 0,
      sc = 0;
    while (!sim.finished && sim.t < 150) {
      const d = drive(sim, p.skill),
        k: Input = {
          steer: Math.abs(d.steer) > p.dead ? Math.sign(d.steer) : 0,
          tuck: d.tuck,
          brake: d.brake,
          slide: d.slide,
        };
      q.push(k);
      if (skip > 0) skip--;
      else if (rnd() < p.miss / 10) skip = 15;
      const i = q[Math.max(0, q.length - 1 - p.delay)];
      sim.step(skip > 0 ? { steer: 0, tuck: false, brake: false, slide: false } : i);
      if (sim.events.includes('scrape')) sc++;
      if (sim.events.includes('boost')) boosts++;
      if (sim.events.includes('crash')) {
        const w = Math.round(sim.loc.s / 10) * 10;
        where.set(w, (where.get(w) ?? 0) + 1);
        why.set(sim.why, (why.get(sim.why) ?? 0) + 1);
      }
    }
    if (!sim.crashes && sim.wrong < 3) home++;
    wrong += sim.wrong;
    times.push(sim.finished || 150);
    crashes.push(sim.crashes);
    scr.push(sc);
    pts.push(sim.score);
  }
  times.sort((a, b) => a - b);
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  console.log(
    p.name,
    `home ${home}/40`,
    'best',
    times[0].toFixed(1),
    'median',
    times[20].toFixed(1),
    'worst',
    times[39].toFixed(1),
    '| wipeouts',
    avg(crashes).toFixed(1),
    '| scrape ticks',
    avg(scr).toFixed(0),
    '| boosts',
    (boosts / 40).toFixed(1),
    '| score',
    pts.sort((a, b) => a - b)[20],
    pts[39],
    level === 2 ? `| wrong ${(wrong / 40).toFixed(1)}` : '',
    '|',
    [...why].map(([k, n]) => `${k}:${n}`).join(' '),
    '| at',
    [...where]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 7)
      .map(([s, n]) => `${s}:${n}`)
      .join(' '),
  );
}
