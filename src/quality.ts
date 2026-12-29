// Watches frame time. Resolution drops first, down to 0.66x (earlier frames fill in what is missing, so it costs little to look at); then the detail tier; then, on ordinary-density screens, resolution again, down to 0.55x.
export type Tier = 0 | 1 | 2;
export class Quality {
  scale: number;
  tier: Tier;
  fps = 60;
  ms = 16.7;
  worst = 0;
  private ema = 16.7;
  private bad = 0;
  private good = 0;
  private hold = 0;
  private ceiling = 9;
  private frames = 0;
  private acc = 0;
  private peak = 0;
  private start: { ms: number; scale: number; tier: Tier } | null = null;
  private capped = 0;
  readonly max: number;
  readonly min = devicePixelRatio >= 2 ? 0.7 : 0.55;
  locked = false;
  onScale: (s: number) => void = () => {};
  onTier: (t: Tier) => void = () => {};
  constructor(gpu: string) {
    const saved = JSON.parse(localStorage.getItem('hb-quality') ?? 'null') as { scale: number; tier: Tier } | null,
      phone = matchMedia('(pointer: coarse)').matches;
    this.max = Math.min(devicePixelRatio || 1, phone ? 2 : 1.75);
    const weak =
      /Intel|HD Graphics|Mali-[4T]|Adreno \(TM\) [345]|SwiftShader|llvmpipe|PowerVR|Radeon\(TM\) (?:RX )?(?:Vega|R\d|Graphics)/i.test(
        gpu,
      );
    this.scale = Math.min(this.max, saved?.scale ?? (weak ? 1 : phone ? 1.5 : this.max));
    this.tier = saved?.tier ?? (weak ? 1 : 2);
    const q = new URLSearchParams(location.search).get('q');
    if (q && /^[012]$/.test(q)) {
      this.tier = Number(q) as Tier;
      this.scale = [Math.min(0.7, this.max), Math.min(1, this.max), this.max][this.tier];
      this.locked = true;
    }
  }
  /** `raw` is the time since the last frame in ms. */
  frame(raw: number) {
    if (raw > 250) return; // tab was hidden
    this.frames++;
    this.acc += raw;
    this.peak = Math.max(this.peak, raw);
    if (this.acc >= 500) {
      this.fps = (this.frames * 1000) / this.acc;
      this.ms = this.acc / this.frames;
      this.worst = this.peak;
      this.frames = this.acc = this.peak = 0;
    }
    if (this.locked) return;
    if (this.capped > 0) {
      this.capped -= raw;
      return;
    }
    this.ema += (Math.min(raw, 60) - this.ema) * 0.06;
    if (this.hold > 0) {
      this.hold -= raw;
      return;
    }
    // A 60 Hz screen never shows frames faster than 16.7 ms, so "too slow" means clearly missing refreshes.
    if (this.ema > 18.4) {
      this.good = 0;
      this.bad += raw;
      if (this.bad > 350) {
        this.ceiling = this.scale - 0.01;
        this.step(-1);
        this.bad = 0;
      }
    } else {
      this.bad = 0;
      this.good += raw;
      if (this.good > 1500) this.start = null;
      if (this.good > 5000) {
        this.good = 0;
        this.step(1);
      }
    }
  }
  private step(dir: 1 | -1) {
    if (dir < 0) {
      this.start ??= { ms: this.ema, scale: this.scale, tier: this.tier };
      const floor = this.tier > 0 ? Math.min(0.66, this.max) : this.min;
      if (this.scale > floor + 0.01) this.setScale(Math.max(floor, this.scale * (this.ema > 26 ? 0.72 : 0.86)));
      else if (this.tier > 0) this.setTier((this.tier - 1) as Tier);
      else if (this.start && this.ema > this.start.ms * 0.88) {
        // nothing helped, so the browser itself is capping us (iOS low-power mode, a background window): give the picture back
        this.capped = 30_000;
        this.setScale(this.start.scale);
        this.setTier(this.start.tier);
        this.start = null;
        return;
      }
      this.hold = 700;
    } else {
      const next = Math.min(this.max, this.scale + 0.1);
      if (next > this.scale + 0.01 && next < this.ceiling) this.setScale(next);
      else this.ceiling += 0.04;
      this.hold = 900;
    } // creep back toward a level that failed before
    localStorage.setItem('hb-quality', JSON.stringify({ scale: this.scale, tier: this.tier }));
  }
  private setScale(s: number) {
    this.scale = Math.round(s * 100) / 100;
    this.onScale(this.scale);
  }
  private setTier(t: Tier) {
    this.tier = t;
    this.onTier(t);
  }
}
