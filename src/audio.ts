// All sound is synthesised: wind, tyres on brick, slides, the cable car bell, the crowd.
export class Sound {
  ctx: AudioContext | null = null;
  out: GainNode | null = null;
  muted = localStorage.getItem('hb-mute') === '1';
  private wind!: GainNode;
  private windF!: BiquadFilterNode;
  private whistle!: GainNode;
  private roll!: GainNode;
  private rollF!: BiquadFilterNode;
  private rattle!: GainNode;
  private rattleO!: OscillatorNode;
  private skid!: GainNode;
  private skidF!: BiquadFilterNode;
  private hum!: GainNode;
  private humO!: OscillatorNode;
  private humF!: BiquadFilterNode;
  private pass!: GainNode;
  private passF!: BiquadFilterNode;
  private squeal!: GainNode;
  private squealF!: BiquadFilterNode;
  private gust = 0;
  private hub!: GainNode;
  private hubO!: OscillatorNode;
  private noise!: AudioBuffer;
  /** Browsers only allow sound after a tap or key press. */
  unlock() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
    } catch {
      return;
    }
    const c = this.ctx,
      comp = c.createDynamicsCompressor();
    this.out = c.createGain();
    this.out.gain.value = this.muted ? 0 : 0.85;
    this.out.connect(comp).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type: BiquadFilterType, f: number, q: number) => {
      const s = c.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      const b = c.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      const g = c.createGain();
      g.gain.value = 0;
      s.connect(b).connect(g).connect(this.out!);
      s.start(0, Math.random());
      return [g, b] as const;
    };
    [this.wind, this.windF] = loop('lowpass', 300, 0.6);
    [this.whistle] = loop('bandpass', 1900, 5);
    [this.roll, this.rollF] = loop('bandpass', 140, 0.8);
    [this.skid, this.skidF] = loop('bandpass', 1100, 3.5);
    [this.pass, this.passF] = loop('bandpass', 520, 0.7);
    [this.squeal, this.squealF] = loop('bandpass', 1750, 14);
    // Knobbly tyres sing on tarmac: forty-odd knobs a turn, so the note climbs with your speed.
    this.humO = c.createOscillator();
    this.humO.type = 'sawtooth';
    this.humO.frequency.value = 60;
    this.humF = c.createBiquadFilter();
    this.humF.type = 'bandpass';
    this.humF.frequency.value = 200;
    this.humF.Q.value = 1.1;
    this.hum = c.createGain();
    this.hum.gain.value = 0;
    const flut = c.createBufferSource();
    flut.buffer = this.noise;
    flut.loop = true;
    const ff = c.createBiquadFilter();
    ff.type = 'lowpass';
    ff.frequency.value = 14;
    const fg = c.createGain();
    fg.gain.value = 60;
    flut.connect(ff).connect(fg).connect(this.humO.detune);
    flut.start();
    this.humO.connect(this.humF).connect(this.hum).connect(this.out);
    this.humO.start();
    // Brick rattle: rolling noise chopped at the rate the wheels cross the joints.
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    this.rattle = c.createGain();
    this.rattle.gain.value = 0;
    const am = c.createGain();
    am.gain.value = 0;
    this.rattleO = c.createOscillator();
    this.rattleO.type = 'square';
    this.rattleO.frequency.value = 20;
    this.rattleO.connect(am.gain);
    s.connect(lp).connect(am).connect(this.rattle).connect(this.out);
    this.rattleO.start();
    s.start();
    // Freewheel clicks.
    this.hubO = c.createOscillator();
    this.hubO.type = 'sawtooth';
    this.hubO.frequency.value = 20;
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2600;
    this.hub = c.createGain();
    this.hub.gain.value = 0;
    this.hubO.connect(hp).connect(this.hub).connect(this.out);
    this.hubO.start();
  }
  mute(m = !this.muted) {
    this.muted = m;
    localStorage.setItem('hb-mute', m ? '1' : '0');
    if (this.ctx && this.out) this.out.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.05);
    return m;
  }
  update(
    v: number,
    o: {
      brick: boolean;
      air: boolean;
      slide: number;
      tuck: boolean;
      rate?: number;
      /** Share of grip in use. */
      load?: number;
      /** How close something solid is beside you, 0..1: it throws the sound back. */
      beside?: number;
    },
  ) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime,
      k = Math.min(1.2, v / 25),
      r = o.rate ?? 1,
      set = (p: AudioParam, x: number) => p.setTargetAtTime(x, t, 0.07);
    this.gust += (Math.random() - 0.5 - this.gust * 0.05) * 0.16;
    const gust = 1 + Math.max(-0.22, Math.min(0.3, this.gust * 0.35)),
      near = o.beside ?? 0,
      edge = o.air ? 0 : Math.max(0, (o.load ?? 0) - 0.72) / 0.28;
    set(this.hum.gain, o.air ? 0 : Math.min(0.075, v * v * 0.00026) * (1 + 0.5 * edge));
    set(this.humO.frequency, Math.max(20, v * 20.3 * r));
    set(this.humF.frequency, 120 + v * 26);
    this.pass.gain.setTargetAtTime(near * Math.min(0.5, v * v * 0.0013), t, 0.025);
    set(this.passF.frequency, (380 + v * 22) * r);
    set(this.squeal.gain, edge * edge * Math.min(0.34, v * 0.02));
    set(this.squealF.frequency, (1500 + v * 18 + this.gust * 90) * r);
    set(this.wind.gain, k * k * 0.95 * gust * (o.tuck ? 0.85 : 1));
    set(this.windF.frequency, (220 + 2300 * k * k) * r);
    set(this.whistle.gain, Math.max(0, k - 0.45) * 0.17);
    set(this.roll.gain, o.air ? 0 : Math.min(0.5, v * 0.022) * (o.brick ? 1.1 : 0.7));
    set(this.rollF.frequency, (90 + v * 13) * r);
    set(this.rattle.gain, o.air || !o.brick ? 0 : Math.min(0.75, v * 0.075));
    set(this.rattleO.frequency, Math.max(4, v * 4.2 * r));
    set(this.skid.gain, o.air ? 0 : o.slide * 0.55);
    set(this.skidF.frequency, (850 + v * 45) * r);
    set(this.hub.gain, v > 8.5 || o.air ? 0.028 : 0);
    set(this.hubO.frequency, Math.max(12, v * 6.5 * r));
  }
  private hit(f: number, dur: number, g: number, type: BiquadFilterType = 'lowpass', at = 0) {
    const c = this.ctx;
    if (!c || !this.out) return;
    const t = c.currentTime + at,
      s = c.createBufferSource();
    s.buffer = this.noise;
    const b = c.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    const a = c.createGain();
    a.gain.setValueAtTime(g, t);
    a.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(b).connect(a).connect(this.out);
    s.start(t, Math.random());
    s.stop(t + dur);
  }
  private tone(f: number, dur: number, g: number, at = 0, type: OscillatorType = 'sine', f2 = f) {
    const c = this.ctx;
    if (!c || !this.out) return;
    const t = c.currentTime + at,
      o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const a = c.createGain();
    a.gain.setValueAtTime(0.0001, t);
    a.gain.exponentialRampToValueAtTime(g, t + 0.006);
    a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(a).connect(this.out);
    o.start(t);
    o.stop(t + dur);
  }
  bell() {
    for (const t of [0, 0.17, 0.42, 0.55, 0.68])
      for (const [f, g] of [
        [1480, 0.14],
        [2210, 0.07],
        [3870, 0.03],
      ])
        this.tone(f, 0.5, g, t);
  }
  beep(go = false) {
    this.tone(go ? 990 : 495, go ? 0.5 : 0.18, 0.25, 0, 'triangle');
  }
  crash() {
    this.hit(420, 0.5, 1.1);
    this.hit(2600, 0.25, 0.35, 'highpass', 0.05);
    this.tone(150, 0.3, 0.5, 0, 'triangle', 50);
    for (const t of [0.12, 0.27, 0.4]) this.hit(900, 0.12, 0.35, 'bandpass', t);
  }
  /** Pieces of a fall meeting the road; k is 0..1. */
  clatter(what: 'frame' | 'front' | 'rear' | 'bars' | 'lid' | 'body', k: number) {
    const r = 0.92 + Math.random() * 0.16;
    if (what === 'body') {
      this.hit(210 * r, 0.2, 1.1 * k);
      this.tone(105 * r, 0.13, 0.5 * k, 0, 'sine', 48);
    } else if (what === 'lid') {
      this.tone(640 * r, 0.09, 0.3 * k, 0, 'triangle', 420);
      this.hit(1500, 0.06, 0.4 * k, 'bandpass');
    } else if (what === 'front' || what === 'rear') {
      this.tone(175 * r, 0.22, 0.42 * k, 0, 'sine', 250 * r);
      this.hit(2600, 0.1, 0.22 * k, 'bandpass');
    } else {
      for (const f of [540, 1180, 2230]) this.tone(f * r, 0.28, 0.13 * k, 0, 'triangle');
      this.hit(3200, 0.12, 0.5 * k, 'highpass');
    }
  }
  /** Street things sent flying: hollow plastic, cardboard, sheet and stand. */
  knock(what: 'cone' | 'bin' | 'box' | 'crate' | 'barrier', k: number) {
    const r = 0.9 + Math.random() * 0.2,
      g = 0.35 + 0.65 * k;
    if (what === 'box') {
      this.hit(480 * r, 0.16, 0.9 * g);
      this.hit(1900 * r, 0.1, 0.3 * g, 'bandpass', 0.02);
      this.hit(700 * r, 0.14, 0.4 * g, 'lowpass', 0.42);
      return;
    }
    const f = { cone: 230, bin: 118, crate: 340, barrier: 270 }[what] * r,
      big = what === 'bin';
    this.tone(f, big ? 0.34 : 0.16, 0.5 * g, 0, 'triangle', f * 0.72);
    this.hit(big ? 340 : 900, big ? 0.3 : 0.12, 0.9 * g, big ? 'lowpass' : 'bandpass');
    for (const [t, q] of [
      [0.36, 0.5],
      [0.62, 0.32],
      [0.8, 0.18],
    ]) {
      this.tone(f * (0.96 + Math.random() * 0.1), 0.12, 0.3 * g * q, t, 'triangle', f * 0.8);
      this.hit(big ? 500 : 1300, 0.09, 0.6 * g * q, 'bandpass', t);
    }
  }
  scrape() {
    this.hit(1500, 0.18, 0.3, 'bandpass');
  }
  /** Chain against frame, when the back wheel drops into something. */
  slap(k: number) {
    this.hit(2300, 0.05, 0.28 * k, 'bandpass');
    this.tone(760 + Math.random() * 120, 0.05, 0.09 * k, 0, 'triangle', 520);
    this.hit(190, 0.09, 0.35 * k);
  }
  land() {
    this.hit(180, 0.22, 0.9);
    this.tone(90, 0.16, 0.4, 0, 'sine', 45);
  }
  /** A whale, answering back. */
  whale() {
    const f = 150 + Math.random() * 40;
    this.tone(f, 0.75, 0.2, 0, 'sine', f * 2.1);
    this.tone(f * 2.02, 0.7, 0.06, 0.02, 'triangle', f * 4.1);
    this.tone(f * 2.1, 0.8, 0.17, 0.62, 'sine', f * 0.9);
  }
  boost() {
    this.tone(260, 0.35, 0.16, 0, 'triangle', 780);
    this.hit(1400, 0.35, 0.25, 'bandpass');
  }
  hop() {
    this.hit(950, 0.14, 0.35, 'bandpass');
    this.tone(120, 0.1, 0.3, 0, 'sine', 210);
  }
  bump(k = 1) {
    this.hit(300, 0.2, 0.8 * k);
    this.tone(140, 0.14, 0.35 * k, 0, 'triangle', 70);
  }
  roof() {
    this.hit(520, 0.28, 0.9, 'bandpass');
    this.tone(196, 0.3, 0.4, 0, 'square', 88);
    this.hit(180, 0.2, 0.8);
  }
  whoosh() {
    this.hit(620, 0.42, 0.42, 'bandpass');
  }
  /** A small rising figure; each link in the chain starts a step higher. */
  style(chain: number, big: boolean) {
    const up = [0, 2, 4, 7, 9, 12, 14, 16, 19][Math.max(0, Math.min(8, chain - 1))],
      f = 523 * 2 ** (up / 12);
    this.tone(f, 0.22, 0.13, 0, 'triangle');
    this.tone(f * 1.5, 0.3, 0.1, 0.07, 'triangle');
    if (big) this.tone(f * 2, 0.5, 0.11, 0.14, 'triangle');
  }
  box() {
    this.hit(360, 0.4, 1);
    for (const t of [0.05, 0.13, 0.2, 0.31]) this.hit(2400, 0.12, 0.3, 'bandpass', t);
  }
  boing() {
    this.tone(110, 0.5, 0.5, 0, 'sine', 330);
    this.tone(220, 0.35, 0.12, 0.02, 'triangle', 520);
    this.hit(260, 0.2, 0.5);
  }
  cash() {
    this.tone(1975, 0.12, 0.1, 0, 'square');
    this.tone(2637, 0.5, 0.1, 0.08, 'square');
    this.hit(5200, 0.12, 0.2, 'highpass');
  }
  sad() {
    this.tone(330, 0.2, 0.18, 0, 'triangle', 300);
    this.tone(247, 0.45, 0.18, 0.18, 'triangle', 185);
  }
  mail() {
    this.tone(880, 0.16, 0.16, 0, 'sine');
    this.tone(1318, 0.5, 0.16, 0.11, 'sine');
  }
  clang() {
    for (const [f, g] of [
      [620, 0.3],
      [1370, 0.16],
      [2480, 0.09],
    ])
      this.tone(f, 0.9, g);
    this.hit(3000, 0.1, 0.4, 'highpass');
  }
  right() {
    this.tone(784, 0.16, 0.16, 0, 'triangle');
    this.tone(1175, 0.4, 0.16, 0.09, 'triangle');
    this.hit(900, 0.12, 0.35, 'bandpass');
  }
  wrong() {
    this.tone(196, 0.34, 0.2, 0, 'sawtooth', 165);
    this.tone(185, 0.34, 0.14, 0.02, 'square', 156);
    this.hit(500, 0.2, 0.6);
  }
  hush() {
    this.hit(2600, 0.3, 0.4, 'bandpass');
    this.tone(620, 0.18, 0.14, 0, 'sine', 210);
  }
  burst() {
    this.hit(3200, 0.09, 0.9, 'highpass');
    this.tone(900, 0.5, 0.2, 0.02, 'sine', 90);
    this.hit(700, 0.3, 0.5, 'bandpass', 0.03);
  }
  /** Someone behind you rings, politely. */
  bell2() {
    for (const t of [0, 0.13])
      for (const [f, g] of [
        [2350, 0.055],
        [3520, 0.025],
      ])
        this.tone(f, 0.45, g, t);
  }
  /** Pen on paper, and what it cost you. */
  sign(good: boolean) {
    this.hit(4200, 0.07, 0.35, 'bandpass');
    this.hit(3300, 0.12, 0.4, 'bandpass', 0.07);
    if (good) {
      this.tone(784, 0.14, 0.13, 0.05, 'triangle');
      this.tone(1047, 0.35, 0.13, 0.13, 'triangle');
    } else {
      this.hit(240, 0.3, 0.9, 'lowpass', 0.05);
      this.tone(233, 0.2, 0.2, 0.06, 'sawtooth', 208);
      this.tone(175, 0.5, 0.2, 0.24, 'sawtooth', 139);
    }
  }
  /** Two notes from out on the bay. */
  foghorn() {
    this.tone(110, 1.7, 0.16, 0, 'sawtooth', 107);
    this.tone(55, 1.9, 0.28, 0, 'sine', 54);
    this.tone(87, 2.1, 0.15, 1.95, 'sawtooth', 85);
    this.tone(43.6, 2.2, 0.28, 1.95, 'sine', 43);
  }
  /** Seven metres of bell, from the inside. */
  dong() {
    for (const [f, g, d] of [
      [98, 0.5, 4.2],
      [196, 0.42, 3.6],
      [233, 0.2, 2.8],
      [294, 0.17, 2.4],
      [392, 0.16, 2.0],
      [523, 0.09, 1.5],
      [784, 0.07, 1.0],
      [1175, 0.05, 0.6],
    ])
      this.tone(f, d, g);
    this.hit(1800, 0.08, 0.6, 'bandpass');
    this.hit(220, 0.4, 0.7);
  }
  /** Fireworks, some way off. */
  pops() {
    for (const t of [0.12, 0.38, 0.78, 1.18, 1.52, 1.98, 2.42, 2.82]) {
      this.hit(150, 0.45, 0.75, 'lowpass', t);
      for (let i = 0; i < 5; i++)
        this.hit(3600 + 700 * i, 0.05, 0.1, 'bandpass', t + 0.3 + i * 0.07 + Math.random() * 0.05);
    }
  }
  /** Air going out of something large. */
  puff() {
    this.hit(420, 0.7, 0.8);
    this.hit(1500, 0.9, 0.3, 'bandpass', 0.05);
  }
  near() {
    this.hit(700, 0.32, 0.55, 'bandpass');
  }
  cheer() {
    const c = this.ctx;
    if (!c || !this.out) return;
    const t = c.currentTime;
    for (const f of [700, 1150, 1700]) {
      const s = c.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      const b = c.createBiquadFilter();
      b.type = 'bandpass';
      b.frequency.value = f;
      b.Q.value = 1.4;
      const a = c.createGain();
      a.gain.setValueAtTime(0.001, t);
      a.gain.linearRampToValueAtTime(0.22, t + 0.35);
      a.gain.exponentialRampToValueAtTime(0.001, t + 3);
      s.connect(b).connect(a).connect(this.out);
      s.start(t, Math.random());
      s.stop(t + 3);
    }
    for (let i = 0; i < 7; i++)
      this.tone(
        900 + Math.random() * 900,
        0.35,
        0.05,
        0.1 + Math.random() * 1.3,
        'triangle',
        1500 + Math.random() * 800,
      );
  }
  /** For recording clips with their sound. */
  tap(): MediaStreamAudioDestinationNode | null {
    if (!this.ctx || !this.out) return null;
    const d = this.ctx.createMediaStreamDestination();
    this.out.connect(d);
    return d;
  }
}
