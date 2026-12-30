// Shoots what stands behind the numbers when somebody shares a challenge: a backflip on each level. And draws the letters, so that the server needs no fonts.
// Usage: npm run build && node tools/bake-cards.mjs. Writes server/card/*
import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { open } from './chrome.mjs';
import { start } from '../server/index.ts';

const W = 1200,
  H = 630,
  OUT = 'server/card',
  server = await start({ port: 0, data: null }),
  at = `http://localhost:${server.port}`,
  /** The first jump after this many metres, and where the camera stands from the rider: ahead, to the left, up. */
  SHOTS = {
    1: { from: 250, eye: [-0.7, -3.8, -0.75] },
    2: { from: 170, eye: [0.7, -3.7, -0.75] },
    3: { from: 300, eye: [1.5, -3.6, -0.75] },
    4: { from: 300, eye: [1.5, -3.6, -0.75] },
    5: { from: 245, eye: [2.4, -3.1, -0.6] },
  };
await mkdir(OUT, { recursive: true });

/** In the page: ride until the rider hangs upside down, and take one picture. */
function shoot({ from, eye }) {
  const G = window.game,
    T = G.track,
    drive = G.pilot;
  G.renderer.setAnimationLoop(null);
  G.quality.frame = () => {};
  G.quality.curious = false;
  G.applyTier(2);
  G.resize = () => {};
  G.lens.res = 1;
  G.renderer.setPixelRatio(1);
  G.renderer.setSize(innerWidth, innerHeight, false);
  G.start();
  // Only the rider: no named partners in the preview.
  for (const m of G.mates) m.rider.remove();
  G.mates = [];
  G.pack = null;
  const S = G.sim;
  S.wipeout = () => {};
  while (!(S.air && S.flip > 2.5 && S.loc.s > from)) {
    if (S.finished) throw new Error('no jump');
    G.keep();
    G.tick(S.launching || (S.air && S.flip < 5) ? { steer: 0, tuck: false, brake: true } : drive(S));
  }
  const [ahead, side, up] = eye,
    s = S.loc.s + ahead,
    x = S.loc.d + side,
    p = T.at(s),
    e = [p.x - p.tz * x, Math.max(S.y + up, T.height(s, x) + 0.35), p.z + p.tx * x],
    dx = S.x - e[0],
    dz = S.z - e[2],
    far = Math.hypot(dx, dz),
    fov = 44,
    // Aim past the rider, who then hangs on the right, with the sky on the left for the numbers.
    past = 0.46 * far * Math.tan((fov * Math.PI) / 360) * (innerWidth / innerHeight);
  G.free = [...e, S.x + (dz / far) * past, S.y + 0.78, S.z - (dx / far) * past, fov];
  let now = (G.last = performance.now());
  for (let i = 0; i < 10; i++) G.frame((now += 0.4));
  return G.renderer.domElement.toDataURL('image/png');
}
const jobs = Object.entries(process.env.TRY ? JSON.parse(process.env.TRY) : SHOTS);
async function work() {
  for (let j; (j = jobs.shift());) {
    const [level, shot] = j,
      g = await open({ url: `${at}/?debug&autopilot&news=&level=${level[0]}`, width: W, height: H });
    await g.until(() => window.game.warm && !window.game.todo.length && !window.game.later.length, 40000);
    const pic = Buffer.from((await g.page.evaluate(shoot, shot)).split(',')[1], 'base64');
    // Evening comes in from the left and from below, under the numbers.
    const shade = `<svg width="${W}" height="${H}"><defs><linearGradient id="a"><stop offset="0" stop-color="#160e09" stop-opacity=".62"/><stop offset=".42" stop-color="#160e09" stop-opacity=".36"/><stop offset=".72" stop-color="#160e09" stop-opacity="0"/></linearGradient><linearGradient id="b" x2="0" y1="1" y2="0"><stop offset="0" stop-color="#160e09" stop-opacity=".45"/><stop offset=".4" stop-color="#160e09" stop-opacity="0"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#a)"/><rect width="${W}" height="${H}" fill="url(#b)"/></svg>`;
    await sharp(pic)
      .composite([{ input: Buffer.from(shade) }])
      .jpeg({ quality: 88, mozjpeg: true })
      .toFile(`${OUT}/${level}.jpg`);
    await g.browser.close();
  }
}

/** Every letter in one picture per size: white on black, on one baseline. */
async function letters() {
  const g = await open({ url: at, width: 400, height: 300 }),
    latin = [];
  for (let c = 0x21; c < 0x100; c++) if (c < 0x7f || c > 0xa0) latin.push(String.fromCharCode(c));
  latin.push('’');
  for (const [name, size, chars] of [
    ['big', 210, [...'0123456789:.$KMBT']],
    ['small', 64, latin.filter((c) => c !== '\u00ad')],
  ]) {
    const r = await g.page.evaluate(
      async (size, chars) => {
        const font = `900 ${size}px Overpass`,
          pad = Math.ceil(size * 0.06);
        await document.fonts.load(font, chars.join(''));
        const c = document.createElement('canvas'),
          x = c.getContext('2d'),
          high = Math.ceil(size * 1.32),
          map = {};
        x.font = font;
        let left = 0,
          row = 0;
        for (const q of chars) {
          const adv = x.measureText(q).width,
            w = Math.ceil(adv) + pad * 2;
          if (left + w > 2000) {
            left = 0;
            row++;
          }
          map[q] = [left, row * high, w, +adv.toFixed(2)];
          left += w;
        }
        c.width = 2000;
        c.height = (row + 1) * high;
        x.fillRect(0, 0, c.width, c.height);
        x.font = font;
        x.fillStyle = '#fff';
        for (const q of chars) {
          // Some reach beyond their own width: each stays in its box.
          const [l, t, w] = map[q];
          x.save();
          x.beginPath();
          x.rect(l, t, w, high);
          x.clip();
          x.fillText(q, l + pad, t + Math.round(size * 0.98));
          x.restore();
        }
        return {
          pic: c.toDataURL('image/png'),
          size,
          pad,
          high,
          space: +x.measureText(' ').width.toFixed(2),
          map,
        };
      },
      size,
      chars,
    );
    const { pic, ...type } = r;
    await sharp(Buffer.from(pic.split(',')[1], 'base64'))
      .toColourspace('b-w')
      .png({ compressionLevel: 9 })
      .toFile(`${OUT}/${name}.png`);
    await writeFile(`${OUT}/${name}.json`, JSON.stringify(type));
  }
  await g.browser.close();
}
await Promise.all([work(), work(), letters()]);
process.exit(0);
