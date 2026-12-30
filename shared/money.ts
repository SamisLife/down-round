// How times and money are written, in the game and on the picture of a challenge link.
export const clock = (s: number, cents = true) => {
  const c = Math.floor(s * 100 + 1e-6),
    m = Math.floor(c / 6000),
    r = c % 6000;
  return `${m}:${String(Math.floor(r / 100)).padStart(2, '0')}${cents ? '.' + String(r % 100).padStart(2, '0') : ''}`;
};
export const money = (v: number) => {
  const [d, u] = v >= 1e12 ? [1e12, 'T'] : v >= 1e9 ? [1e9, 'B'] : v >= 1e6 ? [1e6, 'M'] : [1e3, 'K'],
    n = v / d;
  return `$${n >= 100 ? Math.round(n) : n >= 10 ? n.toFixed(1).replace('.0', '') : n.toFixed(u === 'K' ? 0 : 1)}${u}`;
};
/** Dollars for every doubling past $10 billion. A great ride ends in the hundreds of billions, a wild one at a trillion or two. */
export const beyond = (doublings: number) => 1e10 * (1 + doublings / 9) ** 2.5;
/** The same ride in today's money, from when a wild run went into the thousands of trillions. */
export const revalued = (v: number) => (v <= 1e10 ? v : beyond(2.5 * Math.log2(v / 1e10)));
