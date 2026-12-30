// Riding sounds are synthesised live. The podium uses two pre-rendered effects.
import type { Why } from '../shared/physics.ts';

// Contact duration, decay time and resonances of the object struck. Short,
// irregular noise bursts excite the modes together, like a tap on the real part.
const surfaces = {
  tyre: [0.009, 0.12, 103, 164, 287, 491],
  frame: [0.002, 0.26, 563, 824, 1187, 1930, 2673, 3472, 4613],
  chain: [0.001, 0.065, 1294, 1961, 2883, 4141],
  shell: [0.004, 0.097, 321, 518, 873, 1670],
  body: [0.017, 0.105, 61, 119, 217, 350],
  panel: [0.005, 0.27, 86, 135, 218, 375, 618, 1247],
  plastic: [0.005, 0.145, 186, 304, 472, 845],
  wood: [0.003, 0.105, 208, 462, 861, 1322],
} as const;
type Surface = keyof typeof surfaces;
function strike(c: BaseAudioContext, material: Surface) {
  const [contact, tail, ...modes] = surfaces[material],
    rate = c.sampleRate,
    buffer = c.createBuffer(1, Math.ceil(tail * rate), rate),
    samples = buffer.getChannelData(0),
    n = Math.ceil(contact * rate),
    impulse = new Float32Array(n);
  for (let i = 0; i < n; i++) impulse[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  for (const [j, hz] of modes.entries()) {
    const damping = Math.exp(-(6 + j) / (tail * rate)),
      a = 2 * damping * Math.cos((2 * Math.PI * hz) / rate),
      b = damping * damping;
    let prev = 0,
      older = 0,
      peak = 0;
    const mode = new Float32Array(samples.length);
    for (let i = 0; i < mode.length; i++) {
      const y = (impulse[i] ?? 0) + a * prev - b * older;
      peak = Math.max(peak, Math.abs(y));
      mode[i] = y;
      older = prev;
      prev = y;
    }
    const scale = 1 / (Math.max(0.001, peak) * (1 + 0.28 * j));
    for (let i = 0; i < mode.length; i++) samples[i] += mode[i] * scale;
  }
  // Contact also scrapes across a rough surface. Vary the pressure in short
  // patches so the ear hears a scuff or clank instead of a clean musical pitch.
  const metal = material === 'frame' || material === 'chain',
    cutoff = metal ? 4300 : material === 'body' ? 720 : 1900,
    blend = 1 - Math.exp((-Math.PI * 2 * cutoff) / rate);
  let grit = 0,
    pressure = 1,
    target = 1;
  for (let i = 0; i < samples.length; i++) {
    if (i % Math.round(0.005 * rate) === 0) target = 0.25 + Math.random();
    pressure += (target - pressure) * Math.min(1, 900 / rate);
    grit += blend * (Math.random() * 2 - 1 - grit);
    const decay = Math.exp((-5.7 * i) / samples.length);
    samples[i] =
      samples[i] * (metal ? 0.52 : material === 'plastic' ? 0.62 : 0.82) +
      grit * pressure * decay * (metal ? 1.55 : 2.3);
  }
  let peak = 0.01;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < samples.length; i++) samples[i] /= peak;
  return buffer;
}

export class Sound {
  private master?: DynamicsCompressorNode;
  private recording?: MediaStreamAudioDestinationNode;
  private taps = new Map<Surface, AudioBuffer>();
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
  private scrub!: GainNode;
  private scrubF!: BiquadFilterNode;
  private hum!: GainNode;
  private humF!: BiquadFilterNode;
  private pass!: GainNode;
  private passF!: BiquadFilterNode;
  private squeal!: GainNode;
  private squealF!: BiquadFilterNode;
  private gust = 0;
  private hub!: GainNode;
  private hubO!: AudioBufferSourceNode;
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
      comp = (this.master = c.createDynamicsCompressor());
    this.out = c.createGain();
    this.out.gain.value = this.muted ? 0 : 0.85;
    comp.threshold.value = -12;
    comp.knee.value = 12;
    comp.ratio.value = 5;
    comp.release.value = 0.14;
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
    [this.whistle] = loop('bandpass', 1350, 0.74);
    [this.roll, this.rollF] = loop('bandpass', 140, 0.8);
    [this.scrub, this.scrubF] = loop('bandpass', 1100, 1.25);
    [this.pass, this.passF] = loop('bandpass', 520, 0.7);
    [this.squeal, this.squealF] = loop('bandpass', 1750, 4);
    // Tread is broadband. A narrow oscillator here sounds like a motor.
    [this.hum, this.humF] = loop('bandpass', 360, 1.65);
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
    am.gain.value = 0.9;
    this.rattleO = c.createOscillator();
    this.rattleO.type = 'sine';
    this.rattleO.frequency.value = 20;
    this.rattleO.connect(am.gain);
    s.connect(lp).connect(am).connect(this.rattle).connect(this.out);
    this.rattleO.start();
    s.start();
    // One revolution of a coasting hub, with slight differences between pawls.
    const ratchet = c.createBuffer(1, Math.round(c.sampleRate * 0.2), c.sampleRate);
    const ticks = ratchet.getChannelData(0);
    for (let tooth = 0; tooth < 18; tooth++) {
      const start = Math.floor(((tooth + Math.random() * 0.06) * ticks.length) / 18),
        level = 0.42 + Math.random() * 0.58;
      for (let j = 0; j < c.sampleRate * 0.005; j++) {
        const t = j / c.sampleRate;
        ticks[start + j] = level * Math.exp(-t * 970) * (0.65 * Math.sin(t * 15200) + 0.35 * (Math.random() * 2 - 1));
      }
    }
    this.hubO = c.createBufferSource();
    this.hubO.buffer = ratchet;
    this.hubO.loop = true;
    this.hub = c.createGain();
    this.hub.gain.value = 0;
    this.hubO.connect(this.hub).connect(this.out);
    this.hubO.start();
  }
  /** Do something without a sound: what happened in a hidden tab must not all be heard at once later. */
  unheard(f: () => void) {
    const c = this.ctx;
    this.ctx = null;
    try {
      f();
    } finally {
      this.ctx = c;
    }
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
      scrub: number;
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
    set(this.hum.gain, o.air ? 0 : Math.min(0.096, v * 0.006) * (1 + 0.25 * edge));
    set(this.humF.frequency, (220 + v * 18) * r);
    this.pass.gain.setTargetAtTime(near * Math.min(0.26, v * v * 0.0007), t, 0.032);
    set(this.passF.frequency, (310 + v * 17) * r);
    set(this.squeal.gain, edge * edge * Math.min(0.14, v * 0.01));
    set(this.squealF.frequency, (1140 + v * 19 + this.gust * 75) * r);
    set(this.wind.gain, k * k * 0.54 * gust * (o.tuck ? 0.82 : 1));
    set(this.windF.frequency, (160 + 1030 * k * k) * r);
    set(this.whistle.gain, Math.max(0, k - 0.36) * 0.085);
    set(this.roll.gain, o.air ? 0 : Math.min(0.28, v * 0.018) * (o.brick ? 1.18 : 0.86));
    set(this.rollF.frequency, (85 + v * 8) * r);
    set(this.rattle.gain, o.air || !o.brick ? 0 : Math.min(0.32, v * 0.032));
    set(this.rattleO.frequency, Math.max(4, v * 4.2 * r));
    set(this.scrub.gain, o.air ? 0 : o.scrub * 0.36);
    set(this.scrubF.frequency, (520 + v * 32) * r);
    set(this.hub.gain, v > 8.5 || o.air ? 0.032 : 0);
    set(this.hubO.playbackRate, Math.max(0.32, (v * r) / 10));
  }
  private contact(material: Surface, gain: number, at = 0, pitch = 1) {
    const c = this.ctx;
    if (!c || !this.out || gain < 0.003) return;
    let sample = this.taps.get(material);
    if (!sample) {
      sample = strike(c, material);
      this.taps.set(material, sample);
    }
    const s = c.createBufferSource(),
      level = c.createGain();
    s.buffer = sample;
    s.playbackRate.value = pitch * (0.93 + 0.14 * Math.random());
    level.gain.value = gain;
    s.connect(level).connect(this.out);
    s.start(c.currentTime + at);
  }
  private hit(f: number, dur: number, g: number, type: BiquadFilterType = 'lowpass', at = 0, rise = 0.002) {
    const c = this.ctx;
    if (!c || !this.out || g <= 0.001) return;
    const t = c.currentTime + at,
      s = c.createBufferSource();
    s.buffer = this.noise;
    const b = c.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    const a = c.createGain();
    a.gain.setValueAtTime(0, t);
    a.gain.linearRampToValueAtTime(g, t + rise);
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
        this.tone(f, 0.44, g * 0.59, t);
  }
  beep(go = false) {
    this.tone(go ? 990 : 495, go ? 0.5 : 0.18, 0.25, 0, 'triangle');
  }
  crash(speed: number, why: Why | '') {
    const k = 0.5 + 0.5 * Math.min(1, speed / 20),
      soft = why === 'bear' || why === 'bull' || why === 'partner' || why === 'dasher';
    this.contact(soft ? 'body' : why === 'car' ? 'panel' : why === 'tree' ? 'wood' : 'tyre', 0.74 * k);
    this.hit(soft ? 430 : 920, 0.19, 0.94 * k);
    this.contact('frame', (soft ? 0.14 : 0.29) * k, 0.015);
    this.contact('body', 0.55 * k, 0.042);
    // The following impacts come from the actual tumbling bike and rider.
    this.hit(1340, 0.45, 0.32 * k, 'bandpass', 0.048, 0.026);
    this.hit(550, 0.68, 0.32 * k, 'lowpass', 0.12, 0.065);
    this.slap(0.82 * k, 0.066);
  }
  /** Cloth dragged over asphalt; a new grain every few hundredths of a second. */
  rasp(k: number) {
    if (k < 0.05) return;
    this.hit(1500 + Math.random() * 500, 0.11, 0.1 * k, 'bandpass');
    this.hit(420, 0.12, 0.13 * k);
  }
  clatter(what: 'frame' | 'front' | 'rear' | 'bars' | 'lid' | 'body' | 'coin', k: number) {
    if (what === 'coin') {
      // A hundred and fifty kilos of petty cash settling on the road: every touch rings, and they come faster and faster.
      const f = 1 + (Math.random() - 0.5) * 0.05,
        g = Math.min(1, 0.25 + k * 1.6);
      this.tone(415 * f, 0.5, 0.15 * g);
      this.tone(1130 * f, 0.34, 0.09 * g);
      this.tone(2360 * f, 0.16, 0.05 * g);
      this.hit(240, 0.12, 0.5 * k);
      return;
    }
    if (k < 0.035) return;
    if (what === 'body') {
      this.contact('body', 0.67 * k);
      this.hit(680, 0.32, 0.55 * k);
    } else if (what === 'lid') {
      this.contact('shell', 0.23 * k);
      this.hit(1240, 0.084, 0.14 * k, 'bandpass');
    } else if (what === 'front' || what === 'rear') {
      this.contact('tyre', 0.37 * k);
      this.contact('chain', 0.083 * k, 0.008);
    } else {
      this.contact('frame', 0.25 * k, 0, what === 'bars' ? 1.21 : 1);
      this.contact('frame', 0.128 * k, 0.019 + Math.random() * 0.03, 0.76);
      this.contact('chain', 0.09 * k, 0.064);
      this.hit(1920, 0.118, 0.28 * k, 'bandpass');
      if (what === 'frame') this.slap(0.64 * k, 0.017);
    }
  }
  knock(what: 'cone' | 'bin' | 'box' | 'crate' | 'barrier', k: number) {
    const level = Math.min(1, k) ** 0.7;
    if (what === 'box') {
      this.hit(550, 0.22, 0.85 * level);
      this.hit(1800, 0.18, 0.23 * level, 'bandpass', 0.012);
      this.hit(720, 0.15, 0.39 * level, 'lowpass', 0.29);
      return;
    }
    const material = what === 'crate' ? 'wood' : what === 'barrier' ? 'panel' : 'plastic',
      pitch = what === 'bin' ? 0.69 : what === 'cone' ? 1.22 : 1;
    this.contact(material, 0.46 * level, 0, pitch);
    this.hit(780, 0.16, 0.54 * level);
    let t = 0.21 + Math.random() * 0.13;
    for (const bounce of [0.26, 0.13, 0.06]) {
      this.contact(material, bounce * level, t, pitch);
      t += bounce * 0.84 + Math.random() * 0.04;
    }
  }
  scrape() {
    this.hit(730, 0.28, 0.32, 'bandpass');
    this.hit(2660, 0.22, 0.14, 'bandpass', 0.028);
    this.contact('chain', 0.056, 0.048);
  }
  slap(k: number, at = 0) {
    this.contact('chain', 0.17 * k, at);
    this.contact('chain', 0.09 * k, at + 0.012 + Math.random() * 0.015, 0.81);
    this.contact('chain', 0.05 * k, at + 0.044 + Math.random() * 0.02, 1.15);
  }
  land(k = 1) {
    this.contact('tyre', 0.54 * k);
    this.contact('tyre', 0.31 * k, 0.035, 0.82);
    this.hit(490, 0.18, 0.72 * k);
    this.slap(0.69 * k, 0.024);
  }
  /** A whale, answering back. */
  whale() {
    const f = 150 + Math.random() * 40;
    this.tone(f, 0.75, 0.2, 0, 'sine', f * 2.1);
    this.tone(f * 2.02, 0.7, 0.06, 0.02, 'triangle', f * 4.1);
    this.tone(f * 2.1, 0.8, 0.17, 0.62, 'sine', f * 0.9);
  }
  /** The jump is back: a small bright tick. */
  rested() {
    this.tone(990, 0.1, 0.06, 0, 'triangle', 1320);
  }
  /** Asked to jump too soon. */
  tired() {
    this.hit(210, 0.08, 0.3);
  }
  hop() {
    this.contact('tyre', 0.16);
    this.slap(0.52, 0.014);
  }
  bump(k = 1) {
    this.contact('tyre', 0.39 * k);
    this.contact('frame', 0.12 * k, 0.011);
    this.hit(820, 0.12, 0.32 * k);
  }
  roof() {
    this.contact('panel', 0.59);
    this.contact('tyre', 0.4, 0.018);
    this.slap(0.62, 0.046);
  }
  whoosh() {
    this.hit(600, 0.44, 0.22, 'bandpass', 0, 0.11);
  }
  /** A small rising figure; each link in the chain starts a step higher. */
  style(chain: number, big: boolean) {
    const up = [0, 2, 4, 7, 9, 12, 14, 16, 19][Math.max(0, Math.min(8, chain - 1))],
      f = 523 * 2 ** (up / 12);
    this.tone(f, 0.19, 0.082);
    this.tone(f * 1.5, 0.27, 0.059, 0.068);
    if (big) this.tone(f * 2, 0.42, 0.063, 0.134);
  }
  /** Upvotes coming in, faster and higher. */
  votes() {
    for (let i = 0; i < 14; i++) this.tone(620 * 2 ** (i / 9), 0.07, 0.035, 0.09 * i ** 0.86 + 0.1, 'triangle');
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
    this.contact('chain', 0.105);
    this.tone(1975, 0.16, 0.058);
    this.tone(2637, 0.38, 0.053, 0.06);
    this.hit(3100, 0.09, 0.088, 'bandpass');
  }
  sad() {
    this.tone(330, 0.2, 0.18, 0, 'triangle', 300);
    this.tone(247, 0.45, 0.18, 0.18, 'triangle', 185);
  }
  mail() {
    this.tone(880, 0.16, 0.16, 0, 'sine');
    this.tone(1318, 0.5, 0.16, 0.11, 'sine');
  }
  /** Head first into a coin the size of a garage door. */
  gong() {
    for (const [f, d, g] of [
      [147, 2.6, 0.3],
      [233, 2.2, 0.17],
      [391, 1.7, 0.12],
      [902, 0.8, 0.06],
    ])
      this.tone(f, d, g, 0, 'sine', f * 0.985);
    this.hit(300, 0.25, 0.9);
    this.clang();
  }
  private drops: GainNode | null = null;
  /** Rain on a street and on a helmet, for as long as it is asked for. */
  rain(k: number) {
    const c = this.ctx;
    if (!c || !this.out || (!k && !this.drops)) return;
    if (!this.drops) {
      this.drops = c.createGain();
      this.drops.gain.value = 0;
      for (const [f, q, g] of [
        [5200, 0.5, 0.5],
        [1300, 0.4, 0.32],
      ]) {
        const s = c.createBufferSource(),
          b = c.createBiquadFilter(),
          a = c.createGain();
        s.buffer = this.noise;
        s.loop = true;
        s.playbackRate.value = f > 3000 ? 1 : 0.83;
        b.type = 'bandpass';
        b.frequency.value = f;
        b.Q.value = q;
        a.gain.value = g;
        s.connect(b).connect(a).connect(this.drops);
        s.start();
      }
      this.drops.connect(this.out);
    }
    const t = c.currentTime;
    this.drops.gain.cancelScheduledValues(t);
    this.drops.gain.setTargetAtTime(0.16 * k, t, 0.2);
    this.drops.gain.setTargetAtTime(0, t + 0.8, 0.2); // never left sounding if the game stops drawing
  }
  /** Something very large on its way down, then arriving. */
  falling(dur: number) {
    this.tone(1500, dur, 0.1, 0, 'sawtooth', 190);
    this.hit(900, dur, 0.5, 'bandpass', 0, dur * 0.85);
  }
  boom() {
    this.tone(74, 1.5, 0.6, 0, 'sine', 24);
    this.hit(210, 1.3, 1.1);
    this.hit(1500, 0.35, 0.6, 'bandpass');
    this.hit(620, 0.9, 0.3, 'bandpass', 0.12);
  }
  thunder(k = 1) {
    this.hit(140, 2.6, 0.75 * k, 'lowpass', 0, 0.12);
    this.hit(330, 0.9, 0.3 * k, 'lowpass', 0.25, 0.05);
    this.hit(95, 2.2, 0.6 * k, 'lowpass', 0.7, 0.3);
  }
  /** The ground giving way. */
  rumble() {
    this.tone(41, 1.6, 0.5, 0, 'sine', 29);
    this.hit(120, 1.7, 0.9, 'lowpass', 0, 0.08);
    for (let i = 0; i < 6; i++) this.hit(700 + 500 * Math.random(), 0.12, 0.35, 'bandpass', 0.05 + i * 0.07);
  }
  splash() {
    this.hit(900, 0.7, 0.8, 'bandpass', 0, 0.03);
    this.hit(3600, 0.45, 0.35, 'highpass', 0.02, 0.05);
  }
  private horn: { level: GainNode; bend: ConstantSourceNode } | null = null;
  /** The horn of a car whose alarm is going, held for as long as its lamps are lit. `k`: how loud it is from here. */
  honk(on: boolean, k: number) {
    const c = this.ctx;
    if (!c || !this.out || (!on && !this.horn)) return;
    if (!this.horn) {
      // Two steel diaphragms a rough third apart. Each hammers against its stop, so most of the sound is overtones around two kilohertz.
      const level = c.createGain(),
        bend = c.createConstantSource(),
        body = c.createBiquadFilter(),
        air = c.createBiquadFilter();
      level.gain.value = 0;
      bend.offset.value = -70;
      bend.start();
      body.type = 'highpass';
      body.frequency.value = 330;
      air.type = 'lowpass';
      air.frequency.value = 4600;
      for (const [f, g, peak] of [
        [415, 0.5, 2050],
        [498, 0.42, 2650],
      ]) {
        const n = 24,
          re = new Float32Array(n),
          im = new Float32Array(n);
        for (let i = 1; i < n; i++) {
          const a = (1 / i ** 1.15 + 0.36 * Math.exp(-(((i * f - peak) / 780) ** 2))) * (i % 2 ? 1 : 0.8);
          re[i] = a * Math.cos(i * i * 1.7);
          im[i] = a * Math.sin(i * i * 1.7);
        }
        const o = c.createOscillator(),
          a = c.createGain();
        o.setPeriodicWave(c.createPeriodicWave(re, im));
        o.frequency.value = f;
        bend.connect(o.detune);
        a.gain.value = g;
        o.connect(a).connect(body);
        o.start();
      }
      // The buzz of the contacts, and the houses across the street answering twice.
      const buzz = c.createBufferSource(),
        rasp = c.createBiquadFilter(),
        some = c.createGain();
      buzz.buffer = this.noise;
      buzz.loop = true;
      rasp.type = 'bandpass';
      rasp.frequency.value = 2300;
      rasp.Q.value = 0.9;
      some.gain.value = 0.09;
      buzz.connect(rasp).connect(some).connect(body);
      buzz.start();
      body.connect(level).connect(air).connect(this.out);
      for (const [time, gain, dark] of [
        [0.061, 0.26, 2200],
        [0.137, 0.15, 1300],
      ]) {
        const d = c.createDelay(0.3),
          q = c.createGain(),
          l = c.createBiquadFilter();
        d.delayTime.value = time;
        q.gain.value = gain;
        l.type = 'lowpass';
        l.frequency.value = dark;
        level.connect(d).connect(l).connect(q).connect(this.out);
      }
      this.horn = { level, bend };
    }
    const { level, bend } = this.horn,
      t = c.currentTime;
    level.gain.cancelScheduledValues(t);
    level.gain.setTargetAtTime(on ? 0.21 * k : 0, t, on ? 0.011 : 0.018);
    bend.offset.cancelScheduledValues(t);
    bend.offset.setTargetAtTime(on ? 0 : -70, t, on ? 0.022 : 0.05); // the note climbs as it gets going and sags as it lets go
    if (on) level.gain.setTargetAtTime(0, t + 0.6, 0.03); // never left sounding if the game stops drawing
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
  private podiumSounds = new Map<string, AudioBuffer>();
  private podiumMix?: GainNode;
  private loadingPodium = false;

  async preparePodium() {
    const ctx = this.ctx;
    if (!ctx || this.loadingPodium) return;
    this.loadingPodium = true;
    try {
      await Promise.all(
        ['strike', 'hands'].map(async (name) => {
          if (this.podiumSounds.has(name)) return;
          const response = await fetch('/sfx/' + name + '.mp3');
          if (response.ok) this.podiumSounds.set(name, await ctx.decodeAudioData(await response.arrayBuffer()));
        }),
      );
    } catch {
      // The bell can still ring offline.
    } finally {
      this.loadingPodium = false;
    }
  }

  podiumTick() {
    this.contact('wood', 0.085, 0, 1.55);
  }

  podiumStrike(speed: number, first: boolean) {
    const c = this.ctx;
    if (!c || !this.out) return;
    const bus = (this.podiumMix ??= c.createGain());
    if (first) bus.connect(this.out);
    const play = (key: string, gain: number) => {
      const buffer = this.podiumSounds.get(key);
      if (!buffer) return false;
      const source = c.createBufferSource(),
        level = c.createGain();
      source.buffer = buffer;
      level.gain.value = gain;
      source.connect(level).connect(bus);
      source.start();
      return true;
    };
    const strength = Math.min(1, speed / 2.48);
    if (!play('strike', strength * 0.53)) {
      this.contact('frame', strength * 0.35);
      this.tone(396, 2.6, 0.09 * strength);
      this.tone(835, 1.9, 0.07 * strength);
      this.tone(1328, 1.3, 0.04 * strength);
    }
    if (first) play('hands', 0.135);
  }

  endPodium() {
    const bus = this.podiumMix;
    if (!bus || !this.ctx) return;
    this.podiumMix = undefined;
    bus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.025);
    setTimeout(() => bus.disconnect(), 180);
  }

  /** The big street bell. Close pairs of resonances beat as the bronze rings out. */
  jumpBell(speed: number) {
    const c = this.ctx;
    if (!c || !this.out) return;
    const t = c.currentTime,
      receding = 1 - Math.min(speed, 36) / 1400;
    this.hit(3600, 0.034, 0.71, 'bandpass');
    this.hit(295, 0.26, 0.54);
    const bell = c.createGain();
    bell.connect(this.out);
    // A short reflection from each side of the street.
    for (const [lag, gain] of [
      [0.039, 0.26],
      [0.087, 0.15],
    ]) {
      const echo = c.createDelay(0.1),
        level = c.createGain();
      echo.delayTime.value = lag;
      level.gain.value = gain;
      bell.connect(echo).connect(level).connect(this.out);
    }
    for (const [hz, gain, tail] of [
      [130, 0.075, 3.6],
      [264, 0.101, 4.1],
      [265.7, 0.059, 3.65],
      [319, 0.066, 2.85],
      [406, 0.042, 2.5],
      [528, 0.121, 3.6],
      [531.3, 0.051, 3.2],
      [785, 0.057, 2.2],
      [888, 0.072, 2.5],
      [1167, 0.048, 1.7],
      [1419, 0.122, 2.13],
      [1424.1, 0.066, 1.36],
      [1881, 0.092, 1.42],
      [2359, 0.06, 0.91],
      [2953, 0.044, 0.53],
      [3642, 0.052, 0.43],
      [4613, 0.039, 0.29],
      [5630, 0.047, 0.18],
      [7010, 0.033, 0.11],
    ]) {
      const partial = c.createOscillator(),
        level = c.createGain();
      partial.frequency.setValueAtTime(hz, t);
      partial.frequency.setTargetAtTime(hz * receding, t, 0.115);
      level.gain.setValueAtTime(0, t);
      level.gain.linearRampToValueAtTime(gain, t + 0.001);
      level.gain.exponentialRampToValueAtTime(0.0001, t + tail);
      partial.connect(level).connect(bell);
      partial.start(t);
      partial.stop(t + tail);
    }
  }
  /** Air going out of something large. */
  puff() {
    this.hit(420, 0.7, 0.8);
    this.hit(1500, 0.9, 0.3, 'bandpass', 0.05);
  }
  near() {
    this.hit(630, 0.36, 0.31, 'bandpass', 0, 0.07);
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
    if (!this.ctx || !this.master) return null;
    if (!this.recording) {
      this.recording = this.ctx.createMediaStreamDestination();
      this.master.connect(this.recording);
    }
    return this.recording;
  }
}
