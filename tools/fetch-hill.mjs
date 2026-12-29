// Downloads raw OpenStreetMap + USGS 3DEP data into data/raw: `node tools/fetch-hill.mjs [20th]`.
// Only needed when re-baking: the baked result is committed in public/data.
import { mkdir, writeFile, access } from 'node:fs/promises';

const HILL = process.argv[2] ?? '20th';
const OUT = new URL(`../data/raw/${HILL}/`, import.meta.url);
await mkdir(OUT, { recursive: true });
const UA = { 'User-Agent': 'down-round-build/0.1' };

const have = (f) =>
  access(new URL(f, OUT)).then(
    () => true,
    () => false,
  );
async function retry(label, fn, times = 5) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      console.warn(`${label}: try ${i} failed: ${String(e.message).replace(/\s+/g, ' ').slice(0, 100)}`);
      if (i >= times) throw e;
      await new Promise((r) => setTimeout(r, 1500 * i));
    }
  }
}

async function overpass(name, body) {
  if (await have(`${name}.json`)) return;
  const q = `[out:json][timeout:60];(${body});out body geom;`;
  for (const host of ['https://overpass-api.de', 'https://overpass.private.coffee']) {
    try {
      const r = await fetch(`${host}/api/interpreter`, {
        method: 'POST',
        headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(q),
        signal: AbortSignal.timeout(80_000),
      });
      const text = await r.text();
      if (!r.ok || !text.startsWith('{')) throw new Error(`${r.status} ${text.slice(0, 120)}`);
      await writeFile(new URL(`${name}.json`, OUT), text);
      return console.log(name, ((text.length / 1024) | 0) + ' KB', JSON.parse(text).elements.length, 'elements');
    } catch (e) {
      console.warn(name, host, e.message);
    }
  }
  throw new Error(`overpass failed: ${name}`);
}

const dem = (name, box, cols, rows) => retry(name, () => demOnce(name, box, cols, rows));
async function demOnce(name, [w, s, e, n], cols, rows) {
  if (await have(`${name}.meta.json`)) return;
  const p = new URLSearchParams({
    bbox: [w, s, e, n].join(),
    bboxSR: 4326,
    imageSR: 4326,
    size: `${cols},${rows}`,
    format: 'tiff',
    pixelType: 'F32',
    interpolation: 'RSP_BilinearInterpolation',
    compression: 'None',
    f: 'image',
  });
  const r = await fetch(
    'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?' + p,
    { headers: UA, signal: AbortSignal.timeout(40_000) },
  );
  const buf = Buffer.from(await r.arrayBuffer());
  if (!r.ok || !(r.headers.get('content-type') || '').includes('tif'))
    throw new Error(`${name}: ${buf.toString().slice(0, 200)}`);
  await writeFile(new URL(`${name}.tif`, OUT), buf);
  await writeFile(new URL(`${name}.meta.json`, OUT), JSON.stringify({ bbox: [w, s, e, n], cols, rows }));
  console.log(name, ((buf.length / 1024) | 0) + ' KB');
}

if (HILL === '20th') {
  const near = '37.7535,-122.4060,37.7680,-122.3780';
  await Promise.all([
    (async () => {
      await overpass(
        'streets',
        `way["highway"~"^(motorway|motorway_link|trunk|primary|secondary|tertiary|residential|unclassified|service|steps|living_street)$"](${near});
        way["railway"~"^(tram|light_rail|rail)$"](${near});way["leisure"~"park|garden|playground|pitch"](${near});node["natural"="tree"](${near});`,
      );
      await overpass('buildings', `way["building"](${near});rel["building"](${near});`);
      await overpass(
        'skyline',
        `way["building"]["height"](if:number(t["height"])>=70)(37.7700,-122.4120,37.7990,-122.3850);`,
      );
    })(),
    dem('dem_street', [-122.3956, 37.759, -122.3838, 37.7625], 1300, 490), // ~0.8 m
    dem('dem_city', [-122.415, 37.747, -122.375, 37.776], 880, 806), // ~4 m
    dem('dem_bay', [-122.4, 37.68, -122.13, 37.89], 340, 330), // ~70 m
  ]);
} else throw new Error(`unknown hill ${HILL}`);
