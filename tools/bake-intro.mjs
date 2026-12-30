// Films the title page: the best tricks in the game, one after another. Needs ffmpeg with libx265 and libx264.
// Usage: npm run build && node tools/bake-intro.mjs [film|encode] [clip ...]. Writes public/reel/*, and into index.html when each clip ends and each key is pressed.
// The pictures stay in the temporary folder, so `film spin` followed by `encode` changes one clip.
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { open } from './chrome.mjs';
import { start } from '../server/index.ts';

const FPS = 60,
  /** Pictures shared by two clips where one melts into the next. */ MELT = 14,
  DIR = join(tmpdir(), 'down-round-reel'),
  run = promisify(execFile),
  [only, ...some] = process.argv.slice(2);
/** Computers get the wide one, phones the tall one: filmed separately, so that the rider is always in view. */
const SHAPES = {
  wide: { size: [1920, 1080], reel: ['fast', 'steer', 'dasher', 'flip', 'spin', 'superman', 'car'] },
  tall: { size: [900, 1600], reel: ['fast', 'steer', 'dasher', 'bell', 'spin', 'car'] },
};
/**
 * `at`: when to start, and who rides until then. `keys`: what is pressed, `t` seconds in.
 * `eye` and `aim`: where the camera is and looks, in metres [ahead of the rider, across the road (right is +), above it].
 */
const SCENES = [
  {
    skill: 'dasher',
    long: 1.9,
    at: (S, T, G, drive) => {
      const c = T.moving[1];
      return {
        go: () => T.carAt(c, S.t) - S.loc.s < 13.6,
        pilot: (s) => {
          const gap = T.carAt(c, s.t) - s.loc.s;
          return {
            ...drive(s),
            steer: s.air ? 0 : Math.max(-1, Math.min(1, (T.carD(c, s.t) - s.loc.d) * 0.7)),
            hop: gap < 7 && gap > 6,
          };
        },
      };
    },
    eye: (q) => (q.wide ? [-0.6, q.d + 4.4, 0.75] : [-1.5, q.d + 4.6, 0.8]),
    aim: (q) => (q.wide ? [-1.1, q.d, 1.6] : [0.4, q.d, 1.0]),
    fov: (q) => (q.wide ? 55 : 74),
  },
  {
    skill: 'flip',
    long: 2.2,
    at: (S) => ({ go: () => S.t > 9.75 }),
    keys: (t, s, still, drive) => ({
      ...still,
      steer: s.air ? 0 : drive(s).steer,
      brake: s.launching || (s.air && s.flip < 5),
    }),
    eye: (q) => (q.wide ? [-5.2, q.d - 2.4, 0.8] : [-6.6, q.d - 1.2, 0.8]),
    aim: (q) => (q.wide ? [3, q.d - 0.9, 1.3 + q.up * 0.55] : [3, q.d, 1 + q.up * 0.5]),
    fov: (q) => (q.wide ? 52 : 64),
  },
  {
    skill: 'spin',
    long: 2,
    at: (S) => ({ go: () => S.t > 15.0 }),
    keys: (t, s, still, drive) =>
      s.air && s.airTime > 0.1 && s.spin < 5 ? { ...still, steer: 1 } : { ...still, steer: s.air ? 0 : drive(s).steer },
    eye: (q) => (q.wide ? [-5.2, q.d - 1.9, 0.9] : [-6.4, q.d - 0.8, 0.9]),
    aim: (q) => (q.wide ? [3, q.d - 1.4, 1.4 + q.up * 0.5] : [3, q.d, 1.1 + q.up * 0.5]),
    fov: (q) => (q.wide ? 50 : 62),
  },
  {
    skill: 'superman',
    level: 5,
    long: 4.4,
    at: (S, T) => {
      const b = T.course.startups.bell;
      return { go: () => S.loc.s > b.s - 27 };
    },
    keys: (t, s, still, drive) =>
      s.air ? { ...still, tuck: !(s.vy < -4 && s.airTime > 1.2) } : { ...drive(s), tuck: s.climbing },
    eye: (q) => (q.wide ? [-4.4, q.d - 3.2, 1 + q.up * 0.62] : [-6.6, q.d - 1.8, 1 + q.up * 0.55]),
    aim: (q) => (q.wide ? [2, q.d - 1.4, 1.35 + q.up * 0.95] : [3, q.d, 1.2 + q.up * 0.9]),
    fov: (q) => (q.wide ? 56 : 66),
  },
  {
    skill: 'bell',
    level: 5,
    long: 4.4,
    at: (S, T) => {
      const b = T.course.startups.bell;
      return { go: () => S.loc.s > b.s - 27 };
    },
    keys: (t, s, still, drive) =>
      s.air ? { ...still, brake: s.flip < 5 && s.airTime > 0.3 } : { ...drive(s), tuck: false },
    eye: (q) => (q.wide ? [-4.4, q.d - 3.2, 1 + q.up * 0.62] : [-6.6, q.d - 1.8, 1 + q.up * 0.55]),
    aim: (q) => (q.wide ? [2, q.d - 1.4, 1.35 + q.up * 0.95] : [3, q.d, 1.2 + q.up * 0.9]),
    fov: (q) => (q.wide ? 56 : 66),
  },
  {
    skill: 'car',
    news: 'winter',
    long: 2,
    at: (S, T, G, drive) => {
      // The first car by itself, with no pole beside it.
      const c = T.parked.find(
        (p) =>
          p.s > 130 &&
          p.d > 0 &&
          !T.parked.some((o) => o !== p && o.d > 0 && o.s > p.s - 9 && o.s < p.s + 22) &&
          !T.posts.some((o) => o.d > 0 && Math.abs(o.d - p.d) < 1.3 && o.s > p.s - 16 && o.s < p.s + 24),
      );
      return {
        go: () => c.s - S.loc.s < 17,
        pilot: (s) => {
          const gap = c.s - s.loc.s;
          return gap < 45 && gap > -3
            ? {
                steer: s.air ? 0 : Math.max(-1, Math.min(1, (c.d - s.loc.d) * 0.4)),
                tuck: true,
                brake: false,
                hop: gap < 9 && gap > 8,
              }
            : drive(s);
        },
      };
    },
    eye: (q) => (q.wide ? [-4.6, q.d - 2.3, 0.75] : [-5.8, q.d - 1.4, 0.8]),
    aim: (q) => (q.wide ? [3, q.d - 1, 1.15 + q.up * 0.2] : [3, q.d, 0.9 + q.up * 0.2]),
    fov: (q) => (q.wide ? 52 : 64),
  },
  {
    skill: 'fast',
    long: 1.9,
    at: (S) => ({ go: () => S.t > 24.4 }),
    keys: (t) => ({ tuck: t > 0.35 }),
    eye: (q) => (q.wide ? [-3.4 + q.t * 0.4, q.d - 1.5, 0.7] : [-4.4 + q.t * 0.4, q.d - 1, 0.8]),
    aim: (q) => (q.wide ? [6, q.d - 0.2, 1.0] : [5, q.d, 0.8]),
    fov: (q) => (q.wide ? 58 : 66),
  },
  {
    skill: 'steer',
    long: 2,
    at: (S) => ({ go: () => S.t > 26.3 }),
    keys: (t, s, still) => ({ ...still, steer: t < 0.2 ? 0 : t < 0.55 ? 1 : t < 1.2 ? -1 : t < 1.5 ? 1 : 0 }),
    eye: (q) => (q.wide ? [-4.2, q.d - 0.9, 0.7] : [-5, q.d - 0.3, 0.8]),
    aim: (q) => (q.wide ? [5, q.d - 1.6, 1.0] : [4, q.d, 0.9]),
    fov: (q) => (q.wide ? 56 : 64),
  },
];

async function film() {
  const server = await start({ port: 0, data: null }),
    jobs = Object.entries(SHAPES)
      .flatMap(([shape, { reel }]) => reel.map((skill) => [shape, skill]))
      .filter(([, k]) => !some.length || some.includes(k)),
    keys = JSON.parse(await readFile(join(DIR, 'keys.json'), 'utf8').catch(() => '{}'));
  const work = async () => {
    for (let job; (job = jobs.shift());) {
      const [shape, skill] = job,
        sc = SCENES.find((q) => q.skill === skill),
        [width, height] = SHAPES[shape].size,
        dir = join(DIR, `${shape}-${skill}`);
      await rm(dir, { recursive: true, force: true });
      await mkdir(dir, { recursive: true });
      const g = await open({
        url: `http://localhost:${server.port}/?debug&autopilot&news=${sc.news ?? ''}&level=${sc.level ?? 1}`,
        width,
        height,
      });
      await g.until(() => window.game.warm && !window.game.todo.length && !window.game.later.length);
      await g.page.evaluate(direct, sc.level ?? 1, written(sc), shape === 'wide', FPS);
      const down = {};
      for (let i = 0; i < sc.long * FPS; i++) {
        const f = await g.page.evaluate(() => window.shoot());
        if (f.why) throw new Error(`${skill}: fell (${f.why})`);
        for (const [k, on] of Object.entries(f.down)) {
          const spans = (down[k] ??= []),
            last = spans.at(-1);
          if (on && last && last[1] === i) last[1] = i + 1;
          else if (on) spans.push([i, i + 1]);
        }
        await writeFile(join(dir, `${String(i).padStart(4, '0')}.jpg`), Buffer.from(f.pic.split(',')[1], 'base64'));
      }
      (keys[shape] ??= {})[skill] = down;
      console.log(shape, skill);
      await g.browser.close();
    }
  };
  await Promise.all([work(), work(), work()]);
  await writeFile(join(DIR, 'keys.json'), JSON.stringify(keys));
  await server.close();
}
const written = (sc) =>
  Object.fromEntries(['at', 'keys', 'eye', 'aim', 'fov'].map((k) => [k, sc[k] ? String(sc[k]) : null]));
/** Runs in the page: takes the game off its clock and puts a camera crew on the road. */
function direct(_, src, wide, FPS) {
  const G = window.game,
    F = Object.fromEntries(Object.entries(src).map(([k, v]) => [k, v && eval(v)])),
    drive = G.pilot,
    T = G.track,
    still = { steer: 0, tuck: false, brake: false };
  G.renderer.setAnimationLoop(null);
  G.quality.frame = () => {};
  G.quality.curious = false;
  G.applyTier(2);
  G.resize = () => {};
  G.lens.res = 1;
  G.renderer.setPixelRatio(1);
  G.renderer.setSize(innerWidth, innerHeight, false);
  G.start();
  // Nobody else on the road, so that you look at the rider.
  for (const m of G.mates) m.rider.remove();
  G.mates = [];
  G.pack = null;
  const S = G.sim,
    plan = F.at(S, T, G, drive),
    ride = plan.pilot ?? drive;
  G.pilot = ride;
  while (!plan.go() && !S.crash) G.warp(S.t + 1 / 60);
  let t0 = Infinity,
    d = S.loc.d,
    up1 = S.y - T.height(S.loc.s, S.loc.d),
    up2 = up1,
    held = still,
    now = (G.last = performance.now());
  G.pilot = (s) => (held = { ...ride(s), ...F.keys?.(s.t - t0, s, still, drive) });
  // Everything below is smooth along the road and in time: a camera that follows the ground up a ramp would drop at its lip.
  const street = (s, x) => T.height(s, x) - T.ramp(s, x),
    /** How far the camera rises to pass over a ramp, or the box behind one, and not through it: in one smooth curve, every 5 cm. */
    rise = (() => {
      const n = Math.ceil(T.finish + 60) * 20,
        top = new Float32Array(n),
        box = T.course.startups?.box,
        over = [
          ...T.course.ramps.map((r) => ({ s: r.s, slope: r.len, end: r.s + r.len, h: r.h })),
          ...(box ? [{ s: box.s, slope: 0.1, end: box.s + box.len, h: 1.9 }] : []),
        ];
      for (const r of over)
        for (let i = Math.max(0, Math.floor((r.s - 3) * 20)); i < Math.min(n, (r.end + 3) * 20); i++)
          top[i] = Math.max(top[i], r.h * Math.min(1, (i / 20 + 3 - r.s) / r.slope));
      return top.map((_, i) => {
        let sum = 0,
          all = 0;
        for (let k = -80; k <= 80; k++) {
          const w = 1 + Math.cos((k / 80) * Math.PI);
          sum += w * (top[i + k] ?? 0);
          all += w;
        }
        return sum / all;
      });
    })(),
    lift = (s) => {
      const i = Math.floor(s * 20),
        k = s * 20 - i;
      return rise[i] * (1 - k) + rise[i + 1] * k;
    },
    /** Where the rider is drawn: between two steps of the clock, which matters in slow motion. */
    drawn = () => {
      const p = G.target(),
        l = T.locate(p.x, p.z, S.loc.s);
      return { s: l.s, d: l.d, y: p.y };
    },
    place = (at, [ds, dd, h], over) => {
      const s = at.s + ds,
        p = T.at(s),
        x = Math.max(0.3 - p.hw, Math.min(p.hw - 0.3, dd)); // not on the kerb
      return [p.x - p.tz * dd, street(s, x) + (over ? lift(s) : 0) + h, p.z + p.tx * dd];
    },
    shoot = () => {
      const at = drawn();
      d += (at.d - d) * 0.12;
      // A camera has weight: it takes a moment to follow a jump.
      const up = at.y - street(at.s, at.d);
      up1 += (up - up1) * 0.3;
      up2 += (up1 - up2) * 0.3;
      const q = { t: Math.max(0, Math.min(9, S.t - t0)), d, up: up2, wide };
      G.free = [...place(at, F.eye(q), true), ...place(at, F.aim(q)), F.fov(q)];
      G.frame((now += 1000 / FPS));
    };
  for (let i = 0; i < 14; i++) shoot(); // let the picture settle
  t0 = S.t;
  window.shoot = () => {
    shoot();
    return {
      why: S.why,
      pic: G.renderer.domElement.toDataURL('image/jpeg', 0.97),
      down: { W: held.tuck, A: held.steer < 0, D: held.steer > 0, S: held.brake, Space: S.rest > 2.7 },
    };
  };
}

/** Computers and phones with a chip for it get HEVC, which is half the size. Everyone else gets H.264. */
async function encode() {
  const keys = JSON.parse(await readFile(join(DIR, 'keys.json'), 'utf8')),
    reel = {},
    jobs = [];
  await mkdir('public/reel', { recursive: true });
  for (const [shape, { reel: list }] of Object.entries(SHAPES)) {
    const two = (n) => +(n / FPS).toFixed(2),
      dir = (skill) => join(DIR, `${shape}-${skill}`),
      long = await Promise.all(list.map(async (skill) => (await readdir(dir(skill))).length)),
      // Each clip melts into the next, and the last one into the first trick, where the film starts over: no seam.
      starts = long.reduce((s, n) => [...s, s.at(-1) + n - MELT], [0]),
      again = list.indexOf('dasher');
    reel[shape] = list.map((skill, i) => {
      const from = i ? starts[i] + MELT / 2 : 0,
        end = starts[i + 1] + MELT / 2;
      return {
        skill: skill === 'bell' ? 'flip' : skill,
        end: two(end),
        keys: Object.fromEntries(
          Object.entries(keys[shape][skill])
            .map(([k, spans]) => [
              k,
              spans
                .map(([p, q]) => [Math.max(from, starts[i] + p), Math.min(end, starts[i] + q)])
                .filter(([p, q]) => q > p)
                .map((s) => s.map(two)),
            ])
            .filter(([, spans]) => spans.length),
        ),
      };
    });
    const wide = shape === 'wide',
      inputs = [...list, list[again]].flatMap((skill, i) => [
        ...['-framerate', String(FPS), ...(i === list.length ? ['-t', String(MELT / FPS)] : [])],
        ...['-i', join(dir(skill), '%04d.jpg')],
      ]),
      film = (size) =>
        [
          ...[...list, ''].map(
            (_, i) => `[${i}]scale=${size}out_color_matrix=bt709:out_range=tv,format=yuv420p,settb=1/${FPS}[c${i}]`,
          ),
          ...list.map(
            (_, i) =>
              `[${i ? `m${i}` : 'c0'}][c${i + 1}]xfade=duration=${MELT / FPS}:offset=${starts[i + 1] / FPS}[m${i + 1}]`,
          ),
        ].join(';'),
      to = [
        ...['-map', `[m${list.length}]`, '-pix_fmt', 'yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709'],
        ...['-colorspace', 'bt709', '-movflags', '+faststart', '-an'],
        ...['-force_key_frames', [0, ...starts.slice(1, -1).map((s) => (s + MELT) / FPS)].join(',')],
      ],
      ff = ['-y', '-loglevel', 'error'];
    jobs.push(
      run('ffmpeg', [
        ...[
          ...ff,
          ...inputs,
          '-filter_complex',
          film(''),
          '-c:v',
          'libx265',
          '-preset',
          'slower',
          '-crf',
          wide ? '34' : '33',
        ],
        ...['-tag:v', 'hvc1', '-x265-params', 'log-level=error', ...to, `public/reel/${shape}.hevc.mp4`],
      ]),
      run('ffmpeg', [
        ...[...ff, ...inputs, '-filter_complex', film(`${wide ? '1600:900' : '720:1280'}:flags=lanczos:`)],
        ...['-c:v', 'libx264', '-preset', 'slower', '-crf', wide ? '34' : '29', '-profile:v', 'high', ...to],
        `public/reel/${shape}.mp4`,
      ]),
      // What is on screen until the film plays: its first picture, for new riders and for those who skip the basics.
      ...[join(dir(list[0]), '0000.jpg'), join(dir(list[again]), `${String(MELT).padStart(4, '0')}.jpg`)].map(
        (pic, k) => run('ffmpeg', [...ff, '-i', pic, '-q:v', '5', `public/reel/${shape}-${k}.jpg`]),
      ),
    );
  }
  await Promise.all(jobs);
  const html = await readFile('index.html', 'utf8'),
    line = /( *var REEL = ).*;/;
  if (!line.test(html)) throw new Error('index.html has no REEL');
  await writeFile(
    'index.html',
    html.replace(line, (_, a) => `${a}${JSON.stringify(reel)};`),
  );
}
if (only !== 'encode') await film();
if (only !== 'film') await encode();
process.exit(0);
