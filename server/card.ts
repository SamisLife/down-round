// The picture that chat apps show for a challenge link: a backflip, and over it the time and the valuation to beat. Backgrounds and letters come from tools/bake-cards.mjs.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import type { Sharp, SharpOptions } from 'sharp';
import { clock, money } from '../shared/money.ts';

const DIR = fileURLToPath(new URL('./card', import.meta.url)),
  LEFT = 62;
export interface Dare {
  name: string;
  /** Seconds. */
  time: number;
  /** Null for rides from before this was kept. */
  worth: number | null;
  level: number;
  mode?: string;
}
/** Letters of one size in one picture: where each is [x, y, width, how far to the next]. */
interface Type {
  size: number;
  pad: number;
  high: number;
  space: number;
  map: Record<string, [number, number, number, number]>;
  pic: Buffer;
  wide: number;
}
type Draw = (input?: Buffer | string, o?: SharpOptions) => Sharp;
let tools: Promise<{ sharp: Draw; big: Type; small: Type }> | null = null;
const load = () =>
  (tools ??= (async () => {
    const { default: sharp } = await import('sharp');
    // One picture at a time, and nothing kept: the server is small.
    sharp.cache(false);
    sharp.concurrency(1);
    const type = async (n: string): Promise<Type> => {
      const { data, info } = await sharp(join(DIR, `${n}.png`))
        .toColourspace('b-w')
        .raw()
        .toBuffer({ resolveWithObject: true });
      return { ...JSON.parse(await readFile(join(DIR, `${n}.json`), 'utf8')), pic: data, wide: info.width };
    };
    return { sharp, big: await type('big'), small: await type('small') };
  })());

/** One line of white letters, as wide as it needs to be. */
function set(t: Type, text: string, tight: number) {
  const at: [string, number][] = [];
  let x = 0;
  for (const c of text) {
    if (c !== ' ') at.push([c, Math.round(x)]);
    x += (c === ' ' ? t.space : t.map[c][3]) + tight * t.size;
  }
  const w = Math.ceil(x) + t.pad * 2,
    out = Buffer.alloc(w * t.high);
  for (const [c, left] of at) {
    const [sx, sy, sw] = t.map[c];
    for (let j = 0; j < t.high; j++)
      for (let i = 0; i < sw && left + i < w; i++) {
        const k = j * w + left + i;
        out[k] = Math.max(out[k], t.pic[(sy + j) * t.wide + sx + i]);
      }
  }
  return { out, w };
}
async function draw(d: Dare) {
  const { sharp, big, small } = await load(),
    layers: { input: Buffer; left: number; top: number }[] = [],
    /** `base`: where the letters stand. Never wider than `max`. */
    write = async (t: Type, text: string, size: number, base: number, max: number, rgb: number[], tight = 0) => {
      const { out, w } = set(t, text, tight),
        k = Math.min(size / t.size, max / w),
        [ww, hh] = [Math.round(w * k), Math.round(t.high * k)],
        a = await sharp(out, { raw: { width: w, height: t.high, channels: 1 } })
          .resize(ww, hh, { fit: 'fill' })
          .toColourspace('b-w')
          .raw()
          .toBuffer(),
        px = Buffer.alloc(ww * hh * 4);
      for (let i = 0; i < ww * hh; i++) {
        px[i * 4] = rgb[0];
        px[i * 4 + 1] = rgb[1];
        px[i * 4 + 2] = rgb[2];
        px[i * 4 + 3] = a[i];
      }
      layers.push({
        input: await sharp(px, { raw: { width: ww, height: hh, channels: 4 } })
          .png({ compressionLevel: 1 })
          .toBuffer(),
        left: LEFT - Math.round((t.pad + (t === big ? 9 : 0)) * k),
        top: base - Math.round(t.size * 0.98 * k),
      });
    },
    known = [...d.name].every((c) => c === ' ' || small.map[c]),
    white = [255, 255, 255];
  await write(small, known ? `Can you beat ${d.name}?` : 'Can you beat this?', 54, 112, 660, white);
  await write(big, clock(d.time), 184, d.worth ? 300 : 350, 580, white, -0.035);
  if (d.worth) await write(big, money(d.worth), 184, 480, 580, [255, 150, 82], -0.035);
  await write(
    small,
    d.mode === 'hard' ? 'Down Round, on Hard' : d.mode === 'easy' ? 'Down Round, on Easy' : 'Down Round',
    38,
    570,
    400,
    white,
  );
  return sharp(join(DIR, `${d.level}.jpg`))
    .composite(layers)
    .jpeg({ quality: 84, mozjpeg: true })
    .toBuffer();
}

/** One at a time, and the last few are kept: a link in a group chat is asked for by many at once. */
export class Cards {
  private kept = new Map<string, Promise<Buffer>>();
  private last: Promise<unknown> = Promise.resolve();
  get(d: Dare) {
    const k = JSON.stringify([d.name, d.time, d.worth, d.level, d.mode]);
    let p = this.kept.get(k);
    if (!p) {
      p = this.last.then(() => draw(d));
      this.last = p.catch(() => this.kept.delete(k));
      this.kept.set(k, p);
      if (this.kept.size > 40) this.kept.delete(this.kept.keys().next().value!);
    }
    return p;
  }
}
