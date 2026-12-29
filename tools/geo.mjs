// Shared helpers for the bake: DEM sampling and a local metre grid.
import { readFile } from 'node:fs/promises';
import { fromArrayBuffer } from 'geotiff';
import { CFG } from './hills.mjs';

export const RAW = new URL('../data/raw/' + CFG.raw, import.meta.url);
// Each hill has its own origin. +x east, +z south, +y up (metres above sea level).
export const ORIGIN = CFG.origin;
const MLAT = 110994,
  MLON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
export const toXZ = (lat, lon) => [(lon - ORIGIN.lon) * MLON, -(lat - ORIGIN.lat) * MLAT];
export const toLL = (x, z) => [ORIGIN.lat - z / MLAT, ORIGIN.lon + x / MLON];
export const json = async (f) => JSON.parse(await readFile(new URL(f, RAW), 'utf8'));

export async function loadDem(name) {
  const { cols, rows } = await json(`${name}.meta.json`);
  const b = await readFile(new URL(`${name}.tif`, RAW));
  const img = await (await fromArrayBuffer(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))).getImage();
  // The server grows the requested box to keep pixels square, so trust the file, not the request.
  const [w, s, e, n] = img.getBoundingBox();
  const data = (await img.readRasters())[0];
  const at = (c, r) => {
    const v = data[Math.max(0, Math.min(rows - 1, r)) * cols + Math.max(0, Math.min(cols - 1, c))];
    return v > -50 && v < 2000 ? v : 0;
  };
  const sample = (x, z) => {
    const [lat, lon] = toLL(x, z);
    const c = ((lon - w) / (e - w)) * cols - 0.5,
      r = ((n - lat) / (n - s)) * rows - 0.5;
    const c0 = Math.floor(c),
      r0 = Math.floor(r),
      fc = c - c0,
      fr = r - r0;
    return (
      (at(c0, r0) * (1 - fc) + at(c0 + 1, r0) * fc) * (1 - fr) +
      (at(c0, r0 + 1) * (1 - fc) + at(c0 + 1, r0 + 1) * fc) * fr
    );
  };
  const inside = (x, z, m = 0) => {
    const [x0, z0] = toXZ(n, w),
      [x1, z1] = toXZ(s, e);
    return x > x0 + m && x < x1 - m && z > z0 + m && z < z1 - m;
  };
  return { sample, inside };
}

/** Early morning: a low sun over the bay, almost straight down the street, low enough to sit in the picture as you ride. */
export const SUN_AZ = (90 * Math.PI) / 180,
  SUN_EL = (11.5 * Math.PI) / 180;
