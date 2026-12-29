// Reads the baked hill file. Pure data: used by the game, the tests, the bot and the server.
export interface HillMeta {
  /** Missing on Lombard, the first hill. */
  id?: string;
  step: number;
  /** Where each cross street meets the ride. */
  s: Record<string, number>;
  bridge?: [number, number];
  hall?: [number, number]; // stretches on a bridge, or indoors
  tilt?: number;
  bayK?: number;
  bldK?: number; // how far the street drifts in z per metre of x; storage scales of the far shore and of house corners
  crooked: [number, number];
  walk: number;
  sun: [number, number, number];
  region: [number, number, number, number];
  chunks: [string, number, number][];
  secs: Record<string, [string, number, number]>;
}
export interface Hill {
  meta: HillMeta;
  f32(n: string): Float32Array;
  i16(n: string): Int16Array;
  u16(n: string): Uint16Array;
  u8(n: string): Uint8Array;
}

export function parseHill(buf: ArrayBuffer): Hill {
  const len = new DataView(buf).getUint32(0, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))) as HillMeta;
  const base = 4 + len;
  const sec = (n: string) => {
    const s = meta.secs[n];
    if (!s) throw new Error(`hill data has no section "${n}"`);
    return s;
  };
  return {
    meta,
    f32: (n) => new Float32Array(buf, base + sec(n)[1], sec(n)[2]),
    i16: (n) => new Int16Array(buf, base + sec(n)[1], sec(n)[2]),
    u16: (n) => new Uint16Array(buf, base + sec(n)[1], sec(n)[2]),
    u8: (n) => new Uint8Array(buf, base + sec(n)[1], sec(n)[2]),
  };
}
