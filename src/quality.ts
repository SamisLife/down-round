// Watches frame time. Resolution drops first, down to 0.66x, on phones to 1.25x (earlier frames fill in what is missing, so it costs little to look at); then the detail tier; then, on ordinary-density screens, resolution again, down to 0.55x.
// All of it comes back once there is time to spare. Slow frames alone prove nothing: a browser saving battery shows 30 a second however fast the machine is, so `busy` asks how long the work really takes.
export type Tier = 0 | 1 | 2;
export class Quality {
  scale: number;
  tier: Tier;
  fps = 60;
  ms = 16.7;
  worst = 0;
  private ema = 16.7;
  private bad = 0;
  private late = 0;
  private good = 0;
  private hold = 0;
  private ceiling = 9;
  private frames = 0;
  private acc = 0;
  private peak = 0;
  private start: { ms: number; scale: number; tier: Tier } | null = null;
  private capped = 0;
  private held = false;
  private rest = 30_000;
  private wait = 30_000;
  private block = 0;
  private tried: { at: number; scale: number; tier: Tier } | null = null;
  private clock = 0;
  private asked = 0;
  private loads: number[] = [];
  private median: number | null = null;
  private dirty = true;
  /** Set while nobody is riding: the only time the detail tier may rise, because that can cost a frame or two. */ calm = false;
  readonly max: number;
  readonly min: number;
  readonly phone = matchMedia('(pointer: coarse)').matches;
  /** The last cut in resolution: from where, and what a frame took then. */
  private cut: { scale: number; ms: number } | null = null;
  locked = false;
  /** This machine has been here before. */ known = false;
  onScale: (s: number) => void = () => {};
  onTier: (t: Tier) => void = () => {};
  private readonly film: boolean;
  constructor(gpu: string, film = true) {
    this.film = film;
    const saved = JSON.parse(localStorage.getItem('hb-quality') ?? 'null') as {
        v?: number;
        scale: number;
        tier: Tier;
        wait?: number;
      } | null,
      phone = this.phone,
      known = saved?.v === (phone ? 3 : 2) ? saved : null; // older ones could be stuck at the lowest setting
    this.known = !!known;
    this.max = Math.min(devicePixelRatio || 1, phone ? 2.5 : 1.75);
    this.min = phone ? Math.min(1, this.max) : devicePixelRatio >= 2 ? 0.7 : 0.55;
    const weak =
      /Intel|HD Graphics|Mali-[4T]|Adreno \(TM\) [345]|SwiftShader|llvmpipe|PowerVR|Radeon\(TM\) (?:RX )?(?:Vega|R\d|Graphics)/i.test(
        gpu,
      );
    this.scale = Math.min(this.max, known?.scale ?? (weak ? 1 : phone ? 2 : this.max));
    if (known?.wait) this.block = this.wait = known.wait; // more detail was too much last time: do not rush into it again
    this.tier = known?.tier ?? (weak ? 1 : 2);
    const q = new URLSearchParams(location.search).get('q');
    if (!film) this.tier = 0;
    if (q && /^[012]$/.test(q)) {
      this.tier = film ? (Number(q) as Tier) : 0;
      this.scale = [Math.min(0.7, this.max), Math.min(1, this.max), this.max][this.tier];
      this.locked = true;
    }
  }
  /** Whether to time this frame's work, script and graphics chip together, and report it to `load`. */
  get curious() {
    if (this.locked || this.clock < this.asked) return false;
    if (this.ema <= 18.4 && this.scale > this.max - 0.01 && (this.tier === 2 || !this.film)) return false;
    this.asked = this.clock + (this.ema > 18.4 ? 0 : 250);
    return true;
  }
  /** Keep the short title benchmark alive if a saved low setting has room
   * to improve. Otherwise it can go to sleep before the first upgrade. */
  get unsure() {
    if (this.locked || this.clock >= 5000) return false;
    if (this.ema > 18.4 || this.tried) return true;
    const belowMax = this.scale < this.max - 0.01 || (this.film && this.tier < 2 && this.clock >= this.block);
    const busy = this.busy;
    return belowMax && (busy === null ? this.clock < 1100 || this.hold > 0 : busy < 9);
  }
  load(ms: number) {
    this.loads.push(ms);
    if (this.loads.length > 7) this.loads.shift();
    if (this.loads.length >= 4) this.median = [...this.loads].sort((a, b) => a - b)[this.loads.length >> 1];
  }
  /** Milliseconds of work in a typical frame, or null when not known yet. */
  get busy() {
    return this.loads.length < 4 ? null : this.median;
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
    this.clock += raw;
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
    const busy = this.busy,
      easy = busy !== null && busy < 9;
    if (this.ema < 20 || this.ema > 36 || (busy !== null && busy > 17)) this.held = false;
    else if (this.ema > 26 && busy !== null && busy < 16 && !this.held) {
      // The work fits between two refreshes and the frame is late all the same: we are being held back, so nothing given up helps.
      this.held = true;
      this.bad = this.late = 0;
      if (this.start) this.restore(this.start);
      return;
    }
    if (this.ema > 18.4 && !this.held && !(busy !== null && busy < 13)) {
      this.good = 0;
      // A couple of stalls can keep the moving average high long after
      // recovery. Only lower quality on a continuing run of missed frames.
      this.bad += raw;
      if (raw > 18.4) this.late++;
      if (this.late >= 3 && this.bad > 350 && raw > 18.4) {
        this.bad = this.late = 0;
        if (this.tried && this.clock - this.tried.at < 12_000) {
          this.restore(this.tried);
          this.later();
          this.hold = 700;
        } else {
          this.ceiling = this.scale - 0.01;
          this.step(-1);
        }
        this.tried = null;
      }
    } else {
      this.bad = this.late = 0;
      this.good += raw;
      if (this.good > 1500) {
        this.start = this.cut = null;
        this.save();
      }
      if (this.good > (easy ? 1600 : 5000) && this.step(1, easy)) this.good = 0;
    }
  }
  /** False when there was nothing to do yet. */
  private step(dir: 1 | -1, easy = false) {
    const took = this.busy ?? this.ema;
    this.loads.length = dir < 0 || this.scale < this.max - 0.01 ? 0 : this.loads.length;
    if (dir < 0) {
      this.start ??= { ms: this.ema, scale: this.scale, tier: this.tier };
      const floor = this.tier > 0 ? Math.min(this.phone ? 1.25 : 0.66, this.max) : this.min,
        ms = took;
      if (this.phone && this.tier > 0 && this.cut && ms > this.cut.ms * 0.92) {
        // Fewer points did not make it faster: on a phone it is often the number of things that counts. So the sharpness comes back, and detail goes.
        const { scale } = this.cut;
        this.cut = null;
        this.setTier((this.tier - 1) as Tier);
        this.setScale(scale);
        this.later();
        this.hold = 700;
        this.loads.length = 0;
        return true;
      }
      this.cut = this.scale > floor + 0.01 ? { scale: this.scale, ms } : null;
      if (this.scale > floor + 0.01) this.setScale(Math.max(floor, this.scale * (this.ema > 26 ? 0.72 : 0.86)));
      else if (this.tier > 0) {
        this.setTier((this.tier - 1) as Tier);
        this.later();
      } else if (this.start && this.ema > this.start.ms * 0.88) {
        // nothing helped, so the browser itself is capping us (iOS low-power mode, a background window): give the picture back
        this.capped = this.rest;
        this.rest = Math.min(this.rest * 2, 600_000);
        this.restore(this.start);
        return true;
      }
      this.hold = 700;
    } else {
      if (easy) this.ceiling = 9; // plenty of time left: whatever was in the way is gone
      const next = Math.min(this.max, easy ? this.scale * 1.25 : this.scale + 0.1);
      if (this.scale > this.max - 0.01) {
        if (!this.film || this.tier === 2 || !this.calm || this.clock < this.block) return false;
        this.tried = { at: this.clock, scale: this.scale, tier: this.tier };
        this.setTier((this.tier + 1) as Tier);
        this.loads.length = 0;
        this.hold = 1500;
        return true;
      }
      if (next > this.scale + 0.01 && next < this.ceiling) this.setScale(next);
      else this.ceiling += 0.04;
      this.hold = 900;
    } // creep back toward a level that failed before
    return true;
  }
  /** Wait longer after every attempt at more detail that did not work out. */
  private later() {
    this.block = this.clock + this.wait;
    this.wait = Math.min(this.wait * 2, 600_000);
    this.dirty = true;
  }
  private restore(to: { scale: number; tier: Tier }) {
    this.start = null;
    this.block = 0;
    if (to.scale !== this.scale) this.setScale(to.scale);
    if (to.tier !== this.tier) this.setTier(to.tier);
  }
  /** Only what has run well for a while is worth remembering for next time. */
  private save() {
    if (!this.dirty) return;
    const s = JSON.stringify({
      v: this.phone ? 3 : 2,
      scale: this.scale,
      tier: this.tier,
      wait: this.wait > 30_000 ? this.wait : undefined,
    });
    localStorage.setItem('hb-quality', s);
    this.dirty = false;
  }
  private setScale(s: number) {
    this.scale = Math.round(s * 100) / 100;
    this.dirty = true;
    this.onScale(this.scale);
  }
  private setTier(t: Tier) {
    this.tier = t;
    this.dirty = true;
    this.onTier(t);
  }
}
