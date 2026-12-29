// Downloads the public-domain (CC0) source art into data/art. Only needed to re-bake; the game ships the baked files.
import { createHash } from 'node:crypto';
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
const OUT = new URL('../data/art/', import.meta.url),
  UA = { 'user-agent': 'asset-fetch/1.0' };
const SURFACES = [
  'red_brick_pavers',
  'red_brick_floor',
  'asphalt_02',
  'asphalt_04',
  'concrete_floor_worn_001',
  'concrete_pavement_02',
  'painted_plaster_wall',
  'weathered_plank_siding',
  'leafy_grass',
  'bark_platanus',
  'denim_fabric',
  'cotton_jersey',
];
const SKIES = ['kloofendal_28d_misty_puresky', 'kloofendal_48d_partly_cloudy_puresky', 'autumn_field_puresky'];
const LEAVES = { tree_small_02: 'leaves_', island_tree_01: 'leaves_', jacaranda_tree: 'leaves_', searsia_lucida: '' };
const MODELS = ['fire_hydrant', 'water_manhole_cover', 'shrub_04', 'periwinkle_plant'];
const MH = 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/';
const BODY = [
  '3dobjs/base.obj',
  'rigs/default_weights.mhw',
  'rigs/default.mhskel',
  ...['male', 'female'].flatMap((g) => [
    `targets/macrodetails/caucasian-${g}-young.target`,
    `targets/macrodetails/universal-${g}-young-averagemuscle-averageweight.target`,
  ]),
];
let bytes = 0;
async function get(url, to, md5, size) {
  const f = new URL(to, OUT);
  if (
    await stat(f).then(
      (s) => !size || s.size === size,
      () => false,
    )
  )
    return;
  for (let k = 0; ; k++)
    try {
      const r = await fetch(url, { headers: UA });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      const b = Buffer.from(await r.arrayBuffer());
      if (size && b.length !== size) throw new Error(`size mismatch ${to}`);
      if (md5 && createHash('md5').update(b).digest('hex') !== md5) throw new Error(`checksum mismatch ${to}`);
      await mkdir(dirname(f.pathname.replaceAll('%20', ' ')), { recursive: true });
      await writeFile(f, b);
      bytes += b.length;
      return;
    } catch (e) {
      if (k > 2) throw e;
      await new Promise((r) => setTimeout(r, 1000 * (k + 1)));
    }
}
const api = async (id) => (await fetch(`https://api.polyhaven.com/files/${id}`, { headers: UA })).json();
const one = (o, to) => get(o.url, to, o.md5, o.size);
const jobs = [];
for (const id of SURFACES)
  jobs.push(async () => {
    const j = await api(id);
    for (const k of ['Diffuse', 'nor_gl', 'arm']) if (j[k]) await one(j[k]['1k'].jpg, `${id}/${k}.jpg`);
  });
for (const id of SKIES)
  jobs.push(async () => {
    const j = await api(id);
    await one(j.hdri['2k'].hdr, `sky/${id}.hdr`);
  });
for (const [id, p] of Object.entries(LEAVES))
  jobs.push(async () => {
    const j = await api(id);
    for (const k of p ? ['diff', 'nor_gl', 'alpha'] : ['Diffuse', 'nor_gl', 'Alpha']) {
      const o = j[p + k]?.['1k'];
      if (!o) {
        console.log('missing', id, p + k);
        continue;
      }
      const e = /alpha/i.test(k) && o.png ? 'png' : o.jpg ? 'jpg' : 'png';
      await one(o[e], `${id}/${k.toLowerCase()}.${e}`);
    }
  });
for (const id of MODELS)
  jobs.push(async () => {
    const j = await api(id),
      g = j.gltf['1k'].gltf;
    await one(g, `${id}/${id}.gltf`);
    for (const [p, o] of Object.entries(g.include)) {
      if (p.includes('..')) throw new Error(p);
      await one(o, `${id}/${p}`);
    }
    for (const k of ['Alpha', 'opacity']) if (j[k]) await one(j[k]['1k'].png ?? j[k]['1k'].jpg, `${id}/alpha.png`);
  });
for (const f of BODY) jobs.push(() => get(MH + f, `body/${f.split('/').at(-1)}`));
await Promise.all(
  Array.from({ length: 8 }, async () => {
    while (jobs.length) await jobs.shift()();
  }),
);
await writeFile(
  new URL('SOURCES.md', OUT),
  `# Source art, all CC0 1.0 (public domain)\n\n- polyhaven.com: ${[...SURFACES, ...SKIES, ...Object.keys(LEAVES), ...MODELS].join(', ')}\n- MakeHuman bundled assets, github.com/makehumancommunity/makehuman: ${BODY.join(', ')}\n`,
);
console.log('downloaded', (bytes / 1e6).toFixed(1), 'MB');
