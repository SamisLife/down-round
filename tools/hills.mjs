// What differs between hills when baking. Everything else in bake-hill.mjs is shared.
export const HILL = process.argv[2] ?? '20th';

/** 20th Street, Potrero Hill to Pier 70. The bridge over I-280 is missing from the bare-earth survey, so the deck is laid between its two ends. */
const twentieth = {
  raw: '20th/',
  origin: { lat: 37.76015, lon: -122.394375 }, // Mississippi St at 20th
  route: [
    110800713, 681660306, 27239369, 148902190, 619535764, 148902189, 255170271, 619568424, 255170272, 220424216,
    133411098,
  ],
  rollIn: [],
  from: -52,
  to: 925,
  smoothing: 24,
  cross: { mississippi: 0, pennsylvania: 87, tennessee: 428, third: 520, illinois: 597 },
  crossNames: {
    mississippi: 'Mississippi Street',
    pennsylvania: 'Pennsylvania Avenue',
    tennessee: 'Tennessee Street',
    third: '3rd Street',
    illinois: 'Illinois Street',
  },
  bridge: [136, 374],
  hall: [690, 780],
  crooked: () => [-99, -98],
  props: (S, sAt) => [sAt(14), sAt(684)],
  lampsFrom: (S, sAt) => sAt(10),
  build: { x0: -900, x1: 1250, z0: -900, z1: 720 },
  treeX: [-900, 1200],
  skipName: /union iron works office/i,
  skipIds: [1594081611],
  skipSkyline: /transamerica pyramid|salesforce tower/i,
  R: { x0: -90, z0: -150, x1: 940, z1: 70, res: 0.5 },
  fine: () => true,
  W: { x0: -1750, z0: -1650, x1: 1650, z1: 1400 },
  mid: { x0: -950, z0: -900, x1: 1350, z1: 800 },
  bay: { g: 230, x0: -450, x1: 22600, z0: -14000, z1: 8700, k: 1.4, skip: (x, z) => x < 1650 && z > -1650 && z < 1400 },
  roads: { x0: -900, x1: 1350, z0: -900, z1: 800 },
  trams: [],
  flowers: false,
  bldK: 30,
  push: true,
};
export const CFG = { '20th': twentieth }[HILL];
if (!CFG) throw new Error(`unknown hill ${HILL}`);
