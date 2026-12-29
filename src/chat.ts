// The Twitch stretch of level 3: a chat that fills your screen until you ride over MUTE.
const WHO = [
    'pixel_dan',
    'ramenlord',
    'xX_seed_Xx',
    'mildsalsa',
    'burnrate42',
    'nana_plays',
    'cofounderless',
    'gg_wp_ipo',
    'bikeshed',
    'tabs_not_spaces',
    'potrero_pete',
    'mod_karen',
  ],
  INK = ['#ff7f50', '#1eff8e', '#5cb3ff', '#ff69b4', '#ffd24a', '#bf94ff', '#59e0d0', '#ff6b6b'];
const SAY = [
  'first',
  'LEFT LEFT LEFT',
  'no the OTHER left',
  'is this the YC thing',
  'does this bike have brakes',
  'clip it',
  'CLIP IT',
  'who gave him $500K',
  'my cart goes faster',
  'go around',
  'jump',
  'JUMP',
  'why is there a cart',
  'can you see the road?',
  'we can’t either',
  'say hi to my startup',
  'pivot',
  'PIVOT',
  'what does it even do',
  'it’s Uber for hills',
  'hi from Ohio',
  'W helmet',
  'F',
  'F in the chat',
  'mods asleep, post carts',
  'he’s cooked',
  'nah he’s got this',
  'told you he’s cooked',
  'buying the stock',
  'there is no stock',
  'press the purple thing',
  'don’t mute us',
  'pls don’t mute us',
  'wait there’s more hill?',
  'chat are we the obstacle',
  'yes',
];
export class Chat {
  private box: HTMLElement;
  private next = 0;
  private since = 0;
  private i = 0;
  private lines: HTMLElement[] = [];
  constructor(box: HTMLElement) {
    this.box = box;
  }
  /** `on`: between the two ends of the stretch. The longer you leave it, the more there is. */
  update(t: number, on: boolean) {
    if (!on) {
      if (this.lines.length) this.clear(t);
      this.since = t;
      return;
    }
    if (t < this.next) return;
    const n = Math.min(innerHeight < 480 ? 7 : 13, 2 + Math.floor((t - this.since) * 1.9));
    this.next = t + Math.max(0.16, 0.5 - (t - this.since) * 0.05);
    const p = document.createElement('p'),
      b = document.createElement('b'),
      k = this.i++;
    b.textContent = WHO[(k * 7 + 3) % WHO.length];
    b.style.color = INK[(k * 5) % INK.length];
    p.append(b, SAY[k % SAY.length]);
    p.style.marginLeft = `${(k * 37 + 11) % (innerWidth < 640 ? 24 : 58)}%`;
    this.box.append(p);
    this.lines.push(p);
    while (this.lines.length > n) this.lines.shift()!.remove();
  }
  /** Silence, for a couple of seconds. */
  clear(t: number, quiet = 0) {
    for (const p of this.lines) {
      p.className = 'gone';
      setTimeout(() => p.remove(), 260);
    }
    this.lines = [];
    this.since = t + quiet;
    this.next = t + quiet;
  }
  reset() {
    for (const p of this.lines) p.remove();
    this.box.replaceChildren();
    this.lines = [];
    this.next = this.since = 0;
    this.i = Math.floor(Math.random() * SAY.length);
  }
}
