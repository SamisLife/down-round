// Films the clips that teach the controls while the game loads: public/intro.mp4. Needs ffmpeg.
// Usage: npm run build && node tools/bake-intro.mjs. It also writes into index.html when each key is pressed.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { open } from './chrome.mjs';
import { start } from '../server/index.ts';

const FPS = 30,
  still = { steer: 0, tuck: false, brake: false };
/** Where each clip starts (seconds into a bot ride), how long it runs, and what is pressed when. */
const SCENES = [
  { skill: 'fast', from: 24.4, long: 1.9, keys: (t) => ({ tuck: t > 0.5 }) },
  {
    skill: 'steer',
    from: 26.2,
    long: 2,
    keys: (t) => ({ steer: t < 0.2 ? 0 : t < 0.55 ? 1 : t < 1.2 ? -1 : t < 1.5 ? 1 : 0 }),
  },
  { skill: 'brake', from: 13.4, long: 1.6, keys: (t) => ({ brake: t > 0.4 }) },
  { skill: 'jump', dasher: true, long: 2, keys: () => ({}) },
  { skill: 'flip', from: 9.75, long: 2.1, keys: (t, s) => ({ brake: s.launching || (s.air && s.flip < 5) }) },
  {
    skill: 'spin',
    from: 15.2,
    long: 1.9,
    keys: (t, s) => (s.air && s.airTime > 0.1 && s.spin < 5 ? { steer: 1 } : {}),
  },
];
const server = await start({ port: 0, data: null }),
  dir = await mkdtemp(join(tmpdir(), 'intro-')),
  g = await open({
    url: `http://localhost:${server.port}/?debug&autopilot&news=&level=1&q=2`,
    width: 960,
    height: 540,
  });
await g.page.waitForFunction(() => window.game.warm && !window.game.todo.length, { timeout: 60000 });
await new Promise((r) => setTimeout(r, 1500));
let n = 0,
  at = 0;
const times = {};
for (const scene of SCENES) {
  await g.page.evaluate(
    async (scene, still, FPS) => {
      const G = window.game,
        keys = eval(scene.keys),
        drive = (window.bot ??= G.pilot);
      G.renderer.setAnimationLoop(null);
      window.held = {};
      G.auto = true;
      G.pilot = drive;
      G.toTitle();
      G.start();
      // Nobody else on the road, so that you look at the rider.
      for (const m of G.mates) m.rider.remove();
      G.mates = [];
      G.pack = null;
      const s = G.sim,
        T = G.track;
      if (scene.dasher) {
        const c = T.moving[1];
        while (T.carAt(c, s.t) - s.loc.s > 22) G.warp(s.t + 0.05);
        G.pilot = (s) => {
          const gap = T.carAt(c, s.t) - s.loc.s;
          return {
            ...drive(s),
            steer: s.air ? 0 : Math.max(-1, Math.min(1, (T.carD(c, s.t) - s.loc.d) * 0.7)),
            hop: gap < 7 && gap > 6,
          };
        };
      } else G.warp(scene.from);
      let t0 = Infinity;
      if (!scene.dasher)
        G.pilot = (s) => {
          const k = keys(s.t - t0, s),
            d = drive(s);
          window.held = k;
          return { ...still, steer: s.air ? 0 : d.steer, ...k };
        };
      G.chase.snap(G.target());
      let now = performance.now();
      G.last = now;
      window.shoot = () => {
        now += 1000 / FPS;
        G.frame(now);
        const { why, rest } = G.sim,
          k = window.held ?? {};
        return {
          why,
          pic: G.renderer.domElement.toDataURL('image/jpeg', 0.94),
          down: { W: k.tuck, A: k.steer < 0, D: k.steer > 0, S: k.brake, Space: rest > 2.7 },
        };
      };
      for (let i = 0; i < 12; i++) window.shoot(); // let the camera and the film settle
      t0 = s.t;
    },
    { ...scene, keys: String(scene.keys) },
    still,
    FPS,
  );
  const down = {};
  for (let i = 0; i < scene.long * FPS; i++) {
    const f = await g.page.evaluate(() => window.shoot()),
      now = at + i / FPS;
    if (f.why) throw new Error(`${scene.skill}: fell (${f.why})`);
    for (const [k, on] of Object.entries(f.down)) {
      const spans = (down[k] ??= []);
      if (on && spans.at(-1)?.open) spans.at(-1).to = now + 1 / FPS;
      else if (on) spans.push({ from: now, to: now + 1 / FPS, open: true });
      else if (spans.length) spans.at(-1).open = false;
    }
    await writeFile(join(dir, `${String(n++).padStart(4, '0')}.jpg`), Buffer.from(f.pic.split(',')[1], 'base64'));
  }
  at += scene.long;
  times[scene.skill] = { end: at, down };
}
const two = (v) => String(+v.toFixed(2)),
  html = (await readFile('index.html', 'utf8')).replace(
    /<div class="cap" data-skill="(\w+)"[\s\S]*?<\/div>/g,
    (cap, skill) =>
      cap
        .replace(/data-end="[^"]*"/, `data-end="${two(times[skill].end)}"`)
        .replace(
          /data-key="(\w+)" data-on="[^"]*"/g,
          (_, k) =>
            `data-key="${k}" data-on="${(times[skill].down[k] ?? []).map((s) => `${two(s.from)}-${two(s.to)}`).join(' ')}"`,
        ),
  );
await writeFile('index.html', html);
execFileSync('ffmpeg', [
  ...['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(dir, '%04d.jpg')],
  ...[
    '-vf',
    'crop=768:432:96:76,scale=640:360:flags=lanczos',
    '-c:v',
    'libx264',
    '-preset',
    'veryslow',
    '-crf',
    '35',
    '-pix_fmt',
    'yuv420p',
  ],
  ...['-profile:v', 'main', '-movflags', '+faststart', '-an', 'public/intro.mp4'],
]);
if (process.env.KEEP) console.log(dir);
else await rm(dir, { recursive: true });
await g.browser.close();
await server.close();
process.exit(0);
