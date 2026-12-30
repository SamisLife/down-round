import * as THREE from 'three';
import { parseHill } from '../shared/hill.ts';
import { Track, type Loc } from '../shared/track.ts';
import { Sim, TICK, type Input } from '../shared/physics.ts';
import { drive } from '../shared/bot.ts';
import { goals, type Tally } from './goals.ts';
import {
  F_CRASH,
  F_SLIDE,
  F_TUCK,
  GHOST_HZ,
  Recorder,
  decodeGhost,
  sampleGhost,
  snapshot,
  type Ghost,
  type GhostFrame,
} from '../shared/ghost.ts';
import { World } from './world/world.ts';
import { Props, type Mover } from './world/props.ts';
import { setAniso } from './world/textures.ts';
import { loadArt, loadDetail, loadLeaves, loadSky, sharpen } from './world/art.ts';
import { warm } from './world/warm.ts';
import { share } from './world/geo.ts';
import { shared } from './world/material.ts';
import { Light, SPOTS, probeShadows, setSpots } from './world/light.ts';
import { Film } from './world/film.ts';
import { Land, type Hit } from '../shared/wreck.ts';
import { Rider, loadPeople, type Pose, dressRiders, prepare } from './rider.ts';
import { Chase, type Target } from './camera.ts';
import { Fx } from './fx.ts';
import { Sound } from './audio.ts';
import { Controls } from './input.ts';
import { Quality } from './quality.ts';
import { Tracks } from './tracks.ts';
import { ClipRecorder } from './clip.ts';
import { Room, challengeFromUrl, challengeLink, me, net, type Challenge, type Posted } from './net.ts';
import { $, clock, ui, type State } from './ui.ts';
import { HILL, LEVEL, PAPER, PLACE, email, fall, rejection, worth, type Crash, type Letter } from './place.ts';
import { LEVELS, board, newsOf, popAt, type Level, type News } from '../shared/course.ts';
import { QUESTIONS, STRIKES } from '../shared/questions.ts';
import { Snow } from './world/snow.ts';
import { Chat } from './chat.ts';
import { Pack } from '../shared/pack.ts';
import { Chasers } from '../shared/investors.ts';
import { BAD, GOOD } from '../shared/terms.ts';
import { INVESTORS, draw, first, pictured, portrait, type Partner } from './partners.ts';

const MPH = 2.23694,
  YOU = '#e2523c';
interface Rival {
  name: string;
  color: string;
  ghost: Ghost;
  rider: Rider;
  prog: Float32Array;
  loc: Loc;
  frame: GhostFrame;
  prevYaw: number;
  main: boolean;
  hidden?: boolean;
}
interface Stance {
  x: number;
  y: number;
  z: number;
  yaw: number;
  lean: number;
  travel: number;
  flip: number;
}
/** A YC partner on the road with you: a full bike of their own, their recording for the replay, and how cross they are. */
interface Mate {
  who: Partner;
  sim: Sim;
  rider: Rider;
  prev: Stance;
  sit: { v: number };
  rec: Recorder;
  prog: number[];
  cross: number;
  knocks: number;
  tape: Rival | null;
}
/** How the run ended early: who writes to you about it, what you hit, and the partner lying next to you if it was one. */
interface Lost {
  who: Partner;
  why: Crash;
  rider: Rider | null;
}
interface Peer {
  rider: Rider;
  name: string;
  color: string;
  buf: number[][];
  loc: Loc;
  s: number;
}
interface Shot {
  kind: 'low' | 'pan' | 'front' | 'finish' | 'stage' | 'wheel' | 'bell';
  from: number;
  to: number;
  rate: number;
}
const loc0 = (s: number): Loc => ({ s, d: 0, tx: 1, tz: 0, hw: 0 });
const blank = (): GhostFrame => ({ x: 0, z: 0, h: 0, yaw: 0, lean: 0, flags: 0 });
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export class Game {
  private renderer!: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(66, 1, 0.15, 14000);
  private track!: Track;
  private world!: World;
  private sim!: Sim;
  private you!: Rider;
  private chase!: Chase;
  private fx!: Fx;
  private sound = new Sound();
  private ctl!: Controls;
  private quality!: Quality;
  private clip = new ClipRecorder();
  private state: State = 'loading';
  private acc = 0;
  private last = 0;
  private t0 = 0;
  private rec = new Recorder();
  private near: number[] = [];
  private prev: Stance = { x: 0, y: 0, z: 0, yaw: 0, lean: 0, travel: 0, flip: 0 };
  private pack: Pack | Chasers | null = null;
  /** Level 4: the next two investors. */
  private suits: [Partner, Partner] | null = null;
  private mates: Mate[] = [];
  private pair: [Partner, Partner] | null = null;
  private later: (() => unknown)[] = [];
  private lost: Lost | null = null;
  private mail: { at: number; letter: Letter; who: Partner } | null = null;
  private rivals: Rival[] = [];
  private challenge: Challenge | null = null;
  private chosen: Challenge | null = null;
  private posted: Posted | null = null;
  private run: Ghost | null = null;
  private coast = 0;
  private shots: Shot[] = [];
  private shot = 0;
  private shotT = 0;
  private loop = 0;
  private replayLoc = loc0(0);
  private room: Room | null = null;
  private peers = new Map<number, Peer>();
  private goAt = 0;
  private lane = 0;
  private lastBeep = 9;
  /** Which level you are on, today's headline, and the number that settles everything random in the run. */
  private level: Level = 1;
  private news: News = '';
  private seed = 1;
  private soon: { news: News; seed: number } | null = null;
  private bubble = Infinity;
  private peak = 0;
  private paces = new Map<Level, Ghost | null>();
  private snow = new Snow();
  private tracks = new Tracks();
  private chat = new Chat($('chat'));
  private graded = 0;
  private lit = true;
  /** Jobs for quiet moments: the next level, and signs for the next headline. */
  private more: (() => unknown)[] = [];
  private todo: (() => unknown)[] = []; // a job that returns true is called again next frame
  private sun!: Light;
  private lens!: Film;
  private fresh = false;
  private warm = false;
  private ease = 0;
  private fpsT = 0;
  private live = 0;

  async boot() {
    const canvas = $<HTMLCanvasElement>('view');
    const file = (u: string) =>
      fetch(u).then((r) => {
        if (!r.ok) throw new Error(`${u}: ${r.status}`);
        return r.arrayBuffer();
      });
    const image = (u: string) =>
      fetch(u)
        .then((r) => r.blob())
        .then((b) => createImageBitmap(b));
    const font = Promise.race([
      Promise.all([document.fonts.load('900 40px Overpass'), document.fonts.load('700 20px Overpass')]),
      new Promise((r) => setTimeout(r, 900)),
    ]);
    const antialias = (devicePixelRatio || 1) < 2.5 && navigator.hardwareConcurrency <= 8, // only the lowest quality draws straight to the screen
      context = canvas.getContext('webgl2', {
        alpha: false,
        antialias,
        depth: true,
        stencil: false,
        powerPreference: 'high-performance',
      }); // no alpha: soft leaf edges must never show the page behind
    if (!context) throw new Error('no WebGL 2');
    this.renderer = new THREE.WebGLRenderer({ canvas, context, antialias, stencil: false });
    probeShadows(this.renderer);
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the shaders write display colours themselves, with or without the film pass
    this.renderer.debug.checkShaderErrors = new URLSearchParams(location.search).has('debug');
    const gl = this.renderer.getContext(),
      info = gl.getExtension('WEBGL_debug_renderer_info');
    const film = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    this.quality = new Quality(info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '', film);
    this.lens = new Film(this.renderer);
    this.lens.riders = Rider.all;
    const shaders = warm(
      this.renderer,
      this.quality.tier ? [...this.lens.materials, ...this.lens.later] : [],
      (s, c) => {
        this.lens.tier(this.quality.tier, false);
        this.lens.render(s, c, 0.016, 0);
      },
      (s, c) => {
        if (film) this.lens.prime(s, c);
      },
      [this.snow.o, this.tracks.o],
    );
    const asked = challengeFromUrl().then((c) => {
        this.level = this.entry(c.challenge);
        return c;
      }),
      phone = matchMedia('(pointer: coarse)').matches,
      [bin, light, , ch] = await Promise.all([
        file(PLACE.bin),
        image(PLACE.light),
        asked.then(() => this.pacer(this.level)),
        asked,
        font,
        loadArt(phone ? 4 : 8),
        loadPeople(),
      ]);
    setAniso(Math.min(this.quality.tier === 0 ? 2 : 8, this.renderer.capabilities.getMaxAnisotropy()));
    const hill = parseHill(bin);
    this.track = new Track(hill, { level: this.level, news: '', seed: 1 });
    Rider.land = new Land(this.track);
    Rider.onHit = (r, h) => this.clatter(r, h);
    this.world = new World(hill, this.track, light);
    this.scene.add(this.world.root);
    this.scene.matrixWorldAutoUpdate = true;
    this.chase = new Chase(this.cam, this.track);
    this.chase.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.fx = new Fx(this.scene);
    this.scene.add(this.snow.o, this.tracks.o);
    this.ctl = new Controls(canvas);
    this.you = new Rider(YOU, { hero: true }).addTo(this.scene);
    this.challenge = ch.challenge;
    this.label();
    if (ch.missing) ui.toast('That ghost could not be loaded. Racing the pace bot instead.', 4500);
    const steps = this.world.steps(this.quality.tier === 0);
    for (const s of steps.first) s();
    setSpots([
      72,
      130,
      200,
      320,
      440,
      590,
      this.track.course.startups!.hall[0] - 14,
      this.track.course.startups!.hall[0] + 34,
    ]);
    this.sun = new Light(this.renderer, this.scene, this.track, phone || this.quality.tier === 0);
    const sharp = async () => {
      if (this.quality.tier > 0 && !(phone && (navigator as { deviceMemory?: number }).deviceMemory! < 4))
        await sharpen(this.renderer, phone ? 4 : 8, () => this.calm());
    };
    this.todo = [
      dressRiders,
      ...steps.near.slice(0, 1),
      () => this.litter(),
      ...this.casting(),
      ...steps.near.slice(1),
      () => void loadSky(this.renderer).catch(() => {}),
      () => void loadDetail(phone ? 4 : 8),
      this.bakeLight()[0],
      ...steps.rest,
      ...this.bakeLight(),
      () =>
        void sharp()
          .then(() => {
            this.fresh = true;
          })
          .catch(() => {}),
    ];
    this.quality.onScale = () => this.resize();
    let filmed = this.quality.tier > 0;
    this.quality.onTier = (t) => {
      if (!t || filmed) return this.applyTier(t);
      filmed = true;
      void shaders
        .later([...this.lens.materials, ...this.lens.later])
        .then(() => this.applyTier(this.quality.tier))
        .then(sharp)
        .catch(() => {});
    };
    this.applyTier(this.quality.tier);
    addEventListener('resize', () => this.resize());
    this.resize();
    this.reset();
    this.nextGoals();
    this.bind();
    this.prepare();
    this.chase.title(this.target(), 0);
    for (const r of this.rivals) r.rider.visible = false;
    await shaders.first;
    this.lens.cut();
    this.lens.render(this.scene, this.cam, 0.016, 0);
    this.set('ready');
    ui.ready(this.ctl.touch);
    this.t0 = this.last = performance.now();
    performance.mark('playable');
    void this.shown(gl as WebGL2RenderingContext)
      .then(() => Promise.all([shaders.rest(), loadLeaves(phone ? 4 : 8)]))
      .then(() => {
        this.warm = true;
        this.applyTier(this.quality.tier);
      });
    const code = new URLSearchParams(location.search).get('room')?.toUpperCase();
    if (code && /^[A-Z]{4,6}$/.test(code)) this.join(code);
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }
  /** Re-render the street's shadows and reflections. Only at load and once the last blocks are built. */
  private bakeLight(night = !!this.track.course.night): (() => void)[] {
    if (this.sun) this.sun.asked[night ? 1 : 0] = true;
    return [
      () => {
        this.world.freeze();
        this.sun.street();
      },
      ...SPOTS.flatMap((_, i) =>
        [0, 1, 2, 3, 4, 5].map(
          (k) => () =>
            this.sun.reflect(
              this.track,
              i,
              k,
              this.scene.children.filter((o) => o !== this.world.root && o !== this.snow.o && o !== this.tracks.o),
              this.quality.tier === 0,
              night,
            ),
        ),
      ),
    ];
  }
  /** Day and night each need their own photographs of the street. Take the missing set, a corner at a time. */
  private expose(night: boolean) {
    if (this.sun && !this.sun.asked[night ? 1 : 0]) this.todo.push(...this.bakeLight(night).slice(1));
  }
  /** Resolves once the graphics chip has finished the frame just drawn. */
  private shown(gl: WebGL2RenderingContext) {
    return new Promise<void>((ok) => {
      const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0),
        t = performance.now();
      gl.flush();
      const look = () => {
        if (!f || gl.clientWaitSync(f, 0, 0) !== gl.TIMEOUT_EXPIRED || performance.now() - t > 1500) {
          if (f) gl.deleteSync(f);
          performance.mark('shown');
          ok();
        } else setTimeout(look, 8);
      };
      setTimeout(look, 8);
    });
  }
  private timing = false;
  /** How long this frame really takes, from the first line of script until the graphics chip is done with it. */
  private time(from: number) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext,
      f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!f) return;
    this.timing = true;
    gl.flush();
    const look = () => {
      const ms = performance.now() - from;
      if (gl.clientWaitSync(f, 0, 0) === gl.TIMEOUT_EXPIRED && ms < 200) return void setTimeout(look, 1);
      gl.deleteSync(f);
      this.timing = false;
      if (!document.hidden) this.quality.load(ms);
    };
    setTimeout(look, 1);
  }
  /** Resolves on a frame where a small hitch would not be felt. */
  private calm() {
    return new Promise<void>((ok) => {
      const go = () => {
        if (this.state !== 'race' && this.state !== 'count' && this.state !== 'coast') ok();
        else setTimeout(go, 400);
      };
      setTimeout(go, 30);
    });
  }
  private tiered = -1;
  private applyTier(t: 0 | 1 | 2) {
    if (t !== this.tiered) {
      this.tiered = t;
      this.resize();
    }
    this.lens.tier(t, this.warm);
    Rider.contact = t ? 0.55 : 1;
    this.world.quality(t);
    this.snow.quality(t);
    this.fx.lineShare = [0.45, 0.75, 1][t];
  }
  private resize() {
    const w = innerWidth,
      h = innerHeight;
    // History, blur and lighting buffers all scale with pixel area. Bound
    // that allocation on large HiDPI displays before the first frame.
    const q = this.quality,
      budget = q.tier === 2 ? 4_200_000 : 2_400_000,
      cap = Math.min(q.max, Math.sqrt(budget / Math.max(1, w * h))),
      P = cap * Math.min(1, (q.scale / q.max) * (q.tier ? 1.25 : 1));
    this.lens.res = Math.min(0.8, (cap * q.scale * 0.8) / (q.max * P));
    /* when time is short, draw fewer points and let the earlier frames fill in the rest */ this.renderer.setPixelRatio(
      P,
    );
    this.renderer.setSize(w, h, false);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    this.chase.lift(this.state !== 'race' && this.state !== 'coast' && this.state !== 'count', this.panel(this.state));
  }
  private set(s: State) {
    this.state = s;
    ui.state(s);
    this.chase?.lift(s === 'ready' || s === 'lobby' || s === 'replay', this.panel(s));
  }
  private panel(s: State) {
    return s === 'replay' ? Math.min(0.62, $('done').offsetWidth / innerWidth) : 0;
  }

  // ---------- levels and headlines ----------
  /** Where a visit starts: a friend's level if they sent you one, else the furthest you have got. */
  private entry(c: Challenge | null): Level {
    const q = new URLSearchParams(location.search),
      n = Number(q.get('level')),
      free = q.has('debug') || this.auto;
    if (c) return c.level;
    return LEVELS.find((l) => l === n && (free || l <= me.level)) ?? (this.auto ? 1 : me.level);
  }
  private async pacer(l: Level) {
    if (this.paces.has(l)) return;
    this.paces.set(l, null);
    try {
      const r = await fetch(PLACE.pace(l));
      if (r.ok) this.paces.set(l, decodeGhost(new Uint8Array(await r.arrayBuffer())));
    } catch {
      /* play without a pace ghost */
    }
  }
  /** The words on the title that depend on the level. */
  private label() {
    const c = this.lead,
      L = LEVEL[this.level];
    ui.levels('levels', this.level, me.level, (l) => this.pick(l));
    if (c) ui.dare(c.name, c.ghost.time);
    else ui.plain(L.dare);
    ui.text('boardTitle', `Level ${this.level}, ${L.name}`);
  }
  /** The friend you are racing, if they rode this level. */
  private get lead() {
    const c = this.chosen ?? this.challenge;
    return c?.level === this.level ? c : null;
  }
  private pick(l: Level) {
    if (l === this.level && this.lit) return;
    this.level = l;
    this.chosen = null;
    this.label();
    this.nextGoals();
    void this.pacer(l);
    if (this.state !== 'ready') return;
    const yc = this.world.yc!;
    this.soon = null;
    if (yc.ready(l)) {
      this.reset();
      this.prepare();
    } else {
      this.lit = false;
      this.todo.unshift(
        () => (this.level === l ? yc.raise(l) : false),
        () => {
          if (this.level === l && this.state === 'ready') {
            this.reset();
            this.prepare();
          }
        },
      );
    }
  }
  /** Decide the next headline now, and use the quiet to paint and build for it. */
  private prepare() {
    this.soon ??= this.roll();
    const yc = this.world.yc;
    if (!yc) return;
    const l = this.level,
      next = Math.min(LEVELS.length, l + 1) as Level,
      up = (t: THREE.Texture) => {
        this.renderer.initTexture(t);
      };
    this.more = [];
    if (this.soon.news === 'ai')
      this.more.push(() => {
        this.more.push(...yc.paint(l, up));
      });
    if (l === 4 || (next === 4 && (next <= me.level || this.state !== 'ready'))) this.more.push(...this.scout());
    if (next !== l && (next <= me.level || this.state !== 'ready'))
      this.more.push(
        () => void this.pacer(next),
        () => yc.raise(next),
        () => {
          if (next === 5) this.expose(true);
        },
        () => {
          this.more.push(...yc.pictures(next).map((t) => () => up(t)));
        },
      );
  }
  /** Two investors, ready before anyone needs them. */
  private scout(): (() => unknown)[] {
    const p = (this.suits ??= draw(
      Math.random,
      this.mates.map((m) => m.who),
      INVESTORS,
    ));
    return [...p.flatMap(prepare), ...p.map((w) => () => void portrait(this.renderer, w, 'happy'))];
  }
  /** Draw a headline: never on your first ride, and never the same one twice running. */
  private roll(): { news: News; seed: number } {
    const q = new URLSearchParams(location.search).get('news'),
      pick = () => Math.floor(Math.random() * 1e9);
    if (q !== null) return { news: q in PAPER ? (q as News) : '', seed: pick() };
    if (this.auto || me.news === null) return { news: '', seed: pick() };
    let seed = pick();
    while (newsOf(seed) === me.news) seed = pick();
    return { news: newsOf(seed), seed };
  }
  /** Bins, cones and boxes for this level. They only move for the eye: a ride goes the same with or without them. */
  private litter() {
    this.props?.remove();
    this.propsFor = this.level;
    const p = (this.props = new Props(this.track));
    this.scene.add(p.root);
    p.onKnock = (kind, k, q) => {
      const at = this.you.down ? this.you.spot : this.sim,
        far = Math.hypot(q.x - at.x, q.z - at.z),
        y = this.track.height(this.track.locateGlobal(q.x, q.z).s, 0);
      if (far > 40) return;
      this.sound.knock(kind, k / (1 + far * 0.12));
      if (far < 2.2 && !this.you.down) {
        const w = kind === 'bin' || kind === 'barrier' ? 1 : 0.45;
        this.you.jolt(this.sim.t, 0.55 * w);
        this.chase.bump(0.45 * w);
        navigator.vibrate?.(Math.round(30 * w));
        this.fx.puff(
          q.x,
          y + 0.2,
          q.z,
          2,
          Math.cos(this.sim.travel) * this.sim.v * 0.5,
          Math.sin(this.sim.travel) * this.sim.v * 0.5,
        );
      }
    };
  }
  private props: Props | null = null;
  private propsFor = 0;
  private movers: Mover[] = [];
  /** Everyone who could knock something over right now. */
  private strike(time: number) {
    if (!this.props) return;
    let n = 0;
    const add = (s: Sim) => {
      if (s.crash > 0 || (s.finished && s !== this.sim)) return;
      const m = (this.movers[n++] ??= { x: 0, y: 0, z: 0, vx: 0, vz: 0, r: 0.24 });
      m.r = 0.24;
      m.m = 86;
      m.x = s.x;
      m.y = s.y;
      m.z = s.z;
      m.vx = Math.cos(s.travel) * s.v;
      m.vz = Math.sin(s.travel) * s.v;
    };
    add(this.sim);
    for (const m of this.mates) add(m.sim);
    // A rider sliding along on their back takes the bins with them, and so do the bike and the loose wheel.
    for (const r of [this.you, ...this.mates.map((m) => m.rider)])
      if (r.down) for (const f of r.wreck?.flying(time) ?? []) this.movers[n++] = f;
    this.movers.length = n;
    this.props.update(time, this.movers, true);
  }
  /** Lay the street out for one run. Only a change of level has to redraw the shadows. */
  private lay(news: News, seed: number) {
    this.news = news;
    this.seed = seed;
    this.track.set({ level: this.level, news, seed });
    if (this.world.yc!.show(this.level, news)) {
      this.world.freeze();
      this.sun.street();
    }
    this.expose(!!this.track.course.night);
    this.lit = true;
    if (this.props && this.propsFor !== this.level) this.litter();
    this.bubble = news === 'ai' ? popAt(seed) : Infinity;
    this.peak = 0;
    ui.rate = news === 'ai' ? 10 : news === 'down' ? 0.5 : 1;
    ui.bubble(news === 'ai');
    this.snow.o.visible = this.tracks.o.visible = this.fx.winter = news === 'winter';
  }
  /** Going on from the email: the next level, straight away. */
  private onward = () => {
    const l = ($('cta').dataset.level ?? '') as string;
    if (this.state !== 'replay' || this.room || !l) return;
    this.level = Number(l) as Level;
    this.chosen = null;
    this.soon = null;
    this.label();
    this.nextGoals();
    this.start();
  };

  // ---------- setting up a run ----------
  private rival(name: string, color: string, ghost: Ghost, main: boolean): Rival {
    const prog = new Float32Array(ghost.frames.length),
      l = loc0(this.track.start);
    let top = 0;
    ghost.frames.forEach((f, i) => {
      this.track.locate(f.x, f.z, l.s, l);
      prog[i] = top = Math.max(top, l.s);
    });
    return {
      name,
      color,
      ghost,
      rider: new Rider(color, { ghost: true, name }).addTo(this.scene),
      prog,
      loc: loc0(this.track.start),
      frame: blank(),
      prevYaw: 0,
      main,
    };
  }
  /** Pick the next two partners and get them ready, a small piece at a time. */
  private casting(): (() => unknown)[] {
    if (this.level === 4) {
      this.suits = null;
      const p = (this.pair ??= draw());
      this.later = (['happy', 'angry', 'meh'] as const).map((m) => () => {
        void portrait(this.renderer, p[0], m);
      });
      return this.scout().slice(0, 4);
    }
    const p = (this.pair = draw(
      Math.random,
      this.mates.map((m) => m.who),
    ));
    this.later = p.flatMap((w) =>
      (['happy', 'angry', 'meh'] as const).map((m) => () => {
        void portrait(this.renderer, w, m);
      }),
    );
    /* reading a picture back stalls the graphics chip, so never while riding */ return p.flatMap(prepare);
  }
  /** Put the two partners on the road. */
  private enlist() {
    for (const m of this.mates) m.rider.remove();
    this.mates = [];
    this.pack = null;
    if (this.room) return;
    const A = this.level === 4,
      pair = (A ? this.suits : this.pair) ?? draw(Math.random, [], A ? INVESTORS : undefined),
      pack = (this.pack = A ? new Chasers(this.track) : new Pack(this.track));
    pack.quiet = this.auto;
    this.mates = pair.map((who, i) => {
      const sim = pack.riders[i],
        m: Mate = {
          who,
          sim,
          rider: new Rider(who.bike, { partner: who, name: who.name }).addTo(this.scene),
          prev: { ...this.prev },
          sit: { v: 0 },
          rec: new Recorder(),
          prog: [],
          cross: 0,
          knocks: 0,
          tape: null,
        };
      this.note(sim, m.prev);
      return m;
    });
    const jobs = this.casting();
    this.later.unshift(...jobs);
  }
  private reset(ride = false) {
    if (!this.room) {
      const n = ride ? (this.soon ?? this.roll()) : { news: '' as News, seed: 1 };
      this.lay(n.news, n.seed);
      if (ride) {
        this.soon = null;
        if (!this.auto) me.news = n.news;
      }
    }
    this.you.clear();
    this.props?.clear();
    this.chat.reset();
    this.graded = 0;
    ui.quiz(null);
    this.slow = 0;
    this.sim = new Sim(this.track, this.room ? (this.lane - 3.5) * 1.15 : 0);
    this.sim.final = true;
    this.rec = new Recorder();
    this.near = [];
    this.best = { t: 0, pts: 0 };
    this.tally = { time: 0, score: 0, value: 0, bumps: 0, chain: 0, top: 0, got: new Map() };
    this.acc = 0;
    this.hop = false;
    ui.chain(0, 0, 0);
    ui.hint('');
    ui.own(null);
    this.posted = null;
    this.run = null;
    this.lost = null;
    this.mail = null;
    ui.crew([]);
    this.world.yc?.reset(me.name);
    this.world.settle();
    this.called = this.wrote = false;
    this.demo = 0;
    if (ride) this.enlist();
    else {
      for (const m of this.mates) m.rider.remove();
      this.mates = [];
      this.pack = null;
    }
    this.fx.clear();
    this.tracks.clear();
    this.clip.cancel();
    this.keep();
    this.ctl.reset();
    for (const r of this.rivals) r.rider.remove();
    this.rivals = [];
    if (this.room) return;
    const lead = this.lead,
      pace = this.paces.get(this.level);
    if (lead) this.rivals.push(this.rival(lead.name, '#2f7fd6', lead.ghost, true));
    else if (pace) this.rivals.push({ ...this.rival(PLACE.bot, '#5b8fb0', pace, true), hidden: true });
  }
  private keep() {
    this.note(this.sim, this.prev);
    for (const m of this.mates) this.note(m.sim, m.prev);
  }
  private note(s: Sim, p: Stance) {
    p.x = s.x;
    p.y = s.y;
    p.z = s.z;
    p.yaw = s.crash > 0 ? s.yaw + s.crashSpin : s.yaw;
    p.lean = s.lean;
    p.travel = s.travel;
    p.flip = s.flip;
  }
  start = () => {
    if (this.state === 'loading' || this.state === 'lobby' || this.state === 'count') return;
    this.sound.unlock();
    if (this.state === 'replay' && this.room) {
      this.lobby();
      return;
    }
    const fromTitle = this.state === 'ready';
    this.reset(true);
    this.chase.snap(this.target());
    if (fromTitle) this.chase.swoop();
    this.sound.bell();
    this.set('race');
    this.more = [];
    this.brief();
    if (this.level === 4) this.sound.foghorn();
  };
  /** The card at the start: which level, who rides with you, and today's paper. */
  private brief() {
    ui.crew(
      this.mates.map((m) => ({
        name: m.who.name,
        face: pictured(m.who, 'happy') ? portrait(this.renderer, m.who, 'happy') : null,
      })),
      `Level ${this.level}, ${LEVEL[this.level].name}`,
      this.level === 4
        ? 'Sign the green paper. Dodge the red'
        : this.level === 5
          ? 'Ride up green, steer round red. Then jump through the bell'
          : undefined,
      this.news ? { head: PAPER[this.news].head, sub: PAPER[this.news].sub(this.level) } : null,
    );
  }
  private nextGoals() {
    const g = goals.open(this.level);
    ui.text('next', g.length ? `Next: ${g.map((q, i) => (i ? q[0].toLowerCase() + q.slice(1) : q)).join(', ')}` : '');
  }
  private toTitle() {
    this.reset();
    this.label();
    this.t0 = performance.now();
    this.set('ready');
    this.prepare();
  }

  private bind() {
    const canvas = $('view');
    canvas.addEventListener('pointerdown', () => {
      if (this.state === 'ready') this.start();
    });
    $('go').addEventListener('click', this.start);
    $('again').addEventListener('click', this.start);
    $('cta').addEventListener('click', this.onward);
    this.ctl.onKey = (k) => {
      if (k === 'KeyF') {
        $('fps').hidden = !$('fps').hidden;
        return;
      }
      if (k === 'KeyM') {
        this.mute();
        return;
      }
      if ($<HTMLDialogElement>('board').open) return;
      if (k === 'Tab' || k === 'Escape' || /^(Shift|Alt|Control|Meta)/.test(k)) {
        if (k === 'Escape' && !this.room && this.state !== 'loading') this.toTitle();
        return;
      }
      if (
        this.state === 'ready' &&
        !(
          (document.activeElement instanceof HTMLButtonElement ||
            document.activeElement instanceof HTMLAnchorElement) &&
          (k === 'Enter' || k === 'Space')
        )
      )
        this.start();
      else if (k === 'KeyR' && !this.room && this.state !== 'loading') this.start();
      else if (k === 'Enter' && this.state === 'replay' && !(document.activeElement instanceof HTMLButtonElement)) {
        if ($('cta').hidden || this.room) this.start();
        else this.onward();
      }
    };
    $('mute').addEventListener('click', () => {
      this.sound.unlock();
      this.mute();
    });
    this.muteLabel();
    $('boardBtn').addEventListener('click', () => void this.board());
    $('live').addEventListener('click', () => {
      this.sound.unlock();
      this.join(Room.code());
    });
    $('roomGo').addEventListener('click', () => {
      this.sound.unlock();
      this.room?.send({ k: 'go' });
    });
    $('roomLeave').addEventListener('click', () => this.leave());
    $('roomCopy').addEventListener(
      'click',
      () =>
        void this.send(
          `${location.origin}/${HILL}?room=${this.room?.state?.code ?? ''}`,
          PLACE.race,
          'Invite link copied',
        ),
    );
    $('share').addEventListener('click', () => void this.shareRun());
    $('clip').addEventListener('click', () => void this.shareClip());
    const n = $<HTMLInputElement>('name');
    n.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') n.blur();
    });
    n.addEventListener('change', () => {
      me.name = n.value;
      n.value = me.name;
      if (this.posted)
        net.rename(this.posted, me.name).catch(() => ui.toast('Could not update the name on the leaderboard.'));
      this.room?.send({ k: 'name', name: me.name });
    });
    document.addEventListener('visibilitychange', () => {
      this.last = performance.now();
      if (this.sound.ctx) void (document.hidden ? this.sound.ctx.suspend() : this.sound.ctx.resume());
    });
    $('view').addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      ui.toast('Graphics were reset. Reloading.');
      setTimeout(() => location.reload(), 900);
    });
  }
  private mute() {
    this.sound.mute();
    this.muteLabel();
  }
  private muteLabel() {
    const m = this.sound.muted;
    $('mute').textContent = m ? 'Sound off' : 'Sound on';
    $('mute').setAttribute('aria-pressed', String(m));
  }
  private async board() {
    const d = $<HTMLDialogElement>('board');
    ui.board([], 0, () => {});
    $('boardNote').textContent = 'Loading';
    d.showModal();
    try {
      const b = await net.board(board(this.level));
      ui.board(b.top, b.riders, (r) => {
        void net.ghost(r.id).then(
          (c) => {
            this.chosen = c;
            d.close();
            this.toTitle();
          },
          () => ui.toast('That ghost could not be loaded.'),
        );
      });
    } catch {
      $('boardNote').textContent = 'The leaderboard is offline. Your best time is still saved on this device.';
    }
  }

  // ---------- frame loop ----------
  private frame(now: number) {
    const began = performance.now();
    const raw = now - this.last;
    this.last = now;
    if (raw <= 0) return;
    const dt = Math.min(raw / 1000, 0.1);
    // Keep building the rest of the city, one slice per frame, before and during the first seconds.
    if (this.todo.length) {
      if (this.state === 'race' && raw > 20) this.ease = 2;
      /* running late: let the ride catch its breath */ if (this.ease > 0) this.ease--;
      else if (this.warm && this.later.length && this.state === 'ready') this.later.shift()!();
      else if (this.warm) {
        share.ms = this.state === 'ready' ? 9 : 2.5;
        if (this.todo[0]() !== true) {
          this.todo.shift();
          this.applyTier(this.quality.tier);
        }
      }
    } else {
      this.quality.calm = this.warm && (this.state === 'ready' || this.state === 'replay' || this.state === 'lobby');
      this.quality.frame(raw);
      if (this.warm && (this.state === 'replay' || this.state === 'ready')) {
        if (this.later.length) this.later.shift()!();
        else if (this.more.length) {
          share.ms = 2.5;
          const j = this.more[0];
          if (j() !== true) this.more.splice(this.more.indexOf(j), 1);
        }
      }
    }
    if (this.state === 'race' || this.state === 'coast') {
      const k = this.slow > 0 ? (this.lost ? 0.3 : 0.38) : 1;
      this.slow = Math.max(0, this.slow - dt);
      this.ride(dt * k);
    } else if (this.state === 'replay') this.replay(dt);
    else if (this.state === 'count') this.counting(dt);
    else this.idle(dt, now);
    if (this.free) {
      this.cam.position.set(...(this.free.slice(0, 3) as [number, number, number]));
      this.cam.up.set(0, 1, 0);
      this.cam.lookAt(this.free[3], this.free[4], this.free[5]);
      this.cam.fov = this.free[6] ?? 60;
      this.cam.updateProjectionMatrix();
      this.world.update(this.track.locateGlobal(this.free[0], this.free[2]).s + 60, this.sim.t);
    }
    this.snow.update(now / 1000, dt, this.cam, this.renderer.domElement.height);
    this.tracks.show(this.state === 'replay' ? this.filmT : Infinity, this.renderer.domElement.height);
    this.lens.carts = this.world.yc?.carts ?? [];
    const near = this.free
        ? this.track.locateGlobal(this.free[0], this.free[2]).s
        : this.state === 'replay'
          ? this.replayLoc.s
          : this.sim.loc.s,
      y = this.you.group.position;
    this.sun.near(near);
    this.sun.rider(y.x, y.y, y.z, this.quality.tier > 0 && this.warm);
    {
      const h = shared.uHead.value,
        a = this.state === 'replay' ? this.filmYaw : this.sim.yaw,
        c = Math.cos(a),
        z = Math.sin(a),
        g = this.track.grade(near);
      h.set(y.x + c * 0.75, y.y + 0.95, y.z + z * 0.75, shared.uNight.value && !this.lost ? 26 : 0);
      shared.uHeadDir.value.set(c, g - 0.11, z).normalize();
    }
    if (this.fresh && this.state === 'ready') {
      this.fresh = false;
      this.todo.push(...this.bakeLight());
    }
    {
      // The horn is wired to the lamps. The film of the crash has it further off, and only the first time round.
      const h = this.world.hazards,
        film = this.state === 'replay';
      this.sound.honk(
        h.on && !(film && this.loop),
        (film ? 0.34 : 1) / (1 + 0.05 * this.cam.position.distanceTo(h.at)),
      );
    }
    const slow = this.state === 'replay' ? this.shots[this.shot].rate : 1;
    this.lens.render(
      this.scene,
      this.cam,
      dt,
      this.chase.calm || this.state === 'ready' || this.state === 'lobby'
        ? 0
        : slow * (0.008 + 0.007 * Math.min(1, this.sim.v / 23)),
    );
    if (!this.timing && !this.todo.length && this.quality.curious) this.time(began);
    if (this.state === 'replay' && this.clip.active && this.run)
      this.clip.frame(this.renderer.domElement, {
        time: clock(this.run.time),
        line: this.lost
          ? `${fall(this.lost.why).reason}. Rejected by a cartoon ${this.lost.who.name}`
          : this.posted
            ? `${me.name} on ${PLACE.street}. Beat it.`
            : `${PLACE.street}, San Francisco`,
        place: location.host.startsWith('localhost') ? 'Down Round' : location.host,
      });
    if (!$('fps').hidden && now - this.fpsT > 250) {
      this.fpsT = now;
      const i = this.renderer.info.render,
        f = $('fps');
      f.innerHTML = `<b>${Math.round(this.quality.fps)}</b> fps\n${this.quality.ms.toFixed(1)} ms, worst ${this.quality.worst.toFixed(0)}\n${this.quality.scale.toFixed(2)}x, detail ${this.quality.tier + 1}/3\n${i.calls} draws, ${(i.triangles / 1000).toFixed(0)}k tris`;
    }
  }
  private target(): Target {
    const s = this.sim,
      p = this.prev,
      a = this.acc / TICK;
    return {
      x: lerp(p.x, s.x, a),
      y: lerp(p.y, s.y, a),
      z: lerp(p.z, s.z, a),
      travel: p.travel + Math.atan2(Math.sin(s.travel - p.travel), Math.cos(s.travel - p.travel)) * a,
      speed: s.v,
      lean: s.lean,
      boost: s.boost,
      rough: this.track.isCrooked(s.loc.s) ? 0.8 : 0,
      crash: s.crash > 0,
      s: s.loc.s,
      steer: s.steer,
      air: s.air && s.airTime > 0.1,
      braking: s.braking,
      sliding: s.sliding,
    };
  }
  private poseYou(dt: number, t: Target) {
    this.poseSim(this.you, this.sim, this.prev, this.sit, dt, t.x, t.y, t.z);
  }
  private poseSim(
    r: Rider,
    s: Sim,
    p: Stance,
    sit: { v: number },
    dt: number,
    x: number,
    y0: number,
    z: number,
    look = 0,
  ) {
    const a = this.acc / TICK,
      g = this.track.height(s.loc.s, s.loc.d);
    const now = s.crash > 0 ? s.yaw + s.crashSpin : s.yaw,
      yaw = p.yaw + Math.atan2(Math.sin(now - p.yaw), Math.cos(now - p.yaw)) * a,
      flip = p.flip + Math.atan2(Math.sin(s.flip - p.flip), Math.cos(s.flip - p.flip)) * a;
    const on = this.seat(x, z, yaw, s.loc),
      flying = s.air || s.crash > 0;
    sit.v += ((flying ? 0.03 : on.up - y0) - sit.v) * (1 - Math.exp(-dt * 22));
    const y = y0 + sit.v;
    r.pose(
      {
        x,
        y,
        z,
        ground: flying ? Math.min(g, y0) : on.up - 0.03,
        yaw,
        lean: lerp(p.lean, s.lean, a),
        pitch: s.air ? Math.max(-0.32, Math.atan2(s.vy, Math.max(4, s.v)) * 0.7) : on.pitch,
        flags: snapshot(s).flags,
        impact: s.impact,
        why: s.why,
        speed: s.v,
        steer: s.steer,
        bump: s.bump,
        flip,
        look,
        time: s.t + this.acc,
        s: s.loc.s,
      },
      dt,
    );
  }
  private jar = 0;
  private slapT = 0;
  /** Parked cars and house fronts close by, for the ears. */
  private beside(s: Sim) {
    let k = 0;
    const l = s.loc;
    for (const c of this.track.parked)
      if (Math.abs(c.s - l.s) < 2.6) k = Math.max(k, 1 - Math.max(0, Math.abs(c.d - l.d) - 1.1) / 1.8);
    const wall = l.hw + this.track.hill.meta.walk - Math.abs(l.d);
    return Math.max(0, Math.min(1, Math.max(k, 0.6 * (1 - wall / 2.5))));
  }
  private sit = { v: 0 };
  private dust = 0;
  /** Rest both wheels on the road: the ground under each axle sets how high and how steep the bike sits. */
  private seat(x: number, z: number, yaw: number, l: Loc) {
    const h = (d: number) => {
        const q = this.track.locate(x + Math.cos(yaw) * d, z + Math.sin(yaw) * d, l.s, this.wheel);
        return this.track.height(q.s, q.d);
      },
      b = h(-0.5),
      c = h(0);
    let f = h(0.66);
    f = Math.max(f, c + (c - b) * 1.32 - 0.1);
    /* a wheel past the end of a ramp hangs, it does not drop */ return {
      up: b + (f - b) * 0.431 + 0.03,
      pitch: Math.atan2(f - b, 1.16),
    };
  }
  private wheel: Loc = { s: 0, d: 0, tx: 1, tz: 0, hw: 0 };
  private poseGhost(r: Rival, t: number, dt: number, clearOf?: { x: number; z: number }) {
    const G = r.ghost,
      end = G.frames.length / GHOST_HZ,
      f = sampleGhost(G, t, r.frame);
    this.track.locate(f.x, f.z, r.loc.s, r.loc);
    if (Math.abs(r.loc.s - this.progAt(r, t)) > 8) this.track.locate(f.x, f.z, this.progAt(r, t), r.loc);
    const k = Math.min(G.frames.length - 2, Math.max(0, Math.floor(t * GHOST_HZ - 1))),
      a = G.frames[k],
      b = G.frames[k + 1],
      sp = t > end ? 0 : Math.hypot(b.x - a.x, b.z - a.z) * GHOST_HZ,
      g = this.track.height(r.loc.s, r.loc.d),
      turn = Math.atan2(Math.sin(f.yaw - r.prevYaw), Math.cos(f.yaw - r.prevYaw));
    r.prevYaw = f.yaw;
    const on = this.seat(f.x, f.z, f.yaw, r.loc);
    r.rider.pose(
      {
        x: f.x,
        y: Math.max(g, on.up) + f.h,
        z: f.z,
        ground: g,
        yaw: f.yaw,
        lean: f.lean,
        pitch: on.pitch,
        flags: f.flags,
        flip: f.flip,
        speed: sp,
        steer: Math.max(-1, Math.min(1, turn / Math.max(dt, 0.008) / 2)),
        time: t,
        s: r.loc.s,
      },
      dt,
    );
    r.rider.visible = t < end + 0.6 && !r.hidden;
    if (clearOf) {
      const d = Math.hypot(f.x - clearOf.x, f.z - clearOf.z);
      if (d < 0.45 || Math.hypot(f.x - this.cam.position.x, f.z - this.cam.position.z) < 1.5) r.rider.visible = false;
      /* riding inside you, or right against the lens: nothing to see */ r.rider.fade(
        Math.min(0.42, 0.04 + d * 0.09),
        Math.max(0, Math.min(0.92, (d - 2.5) * 0.35)),
      );
    }
  }
  private progAt(r: Rival, t: number) {
    return r.prog[Math.max(0, Math.min(r.prog.length - 1, Math.round(t * GHOST_HZ - 1)))];
  }
  /** Seconds behind (+) or ahead (-) of a ghost at the same spot on the street. */
  private gap(r: Rival, s: number, t: number) {
    const P = r.prog;
    let a = 0,
      b = P.length - 1;
    while (a < b) {
      const m = (a + b) >> 1;
      if (P[m] < s) a = m + 1;
      else b = m;
    }
    const p0 = P[Math.max(0, a - 1)],
      p1 = P[a],
      f = p1 > p0 ? (s - p0) / (p1 - p0) : 0;
    return t - (a + Math.min(1, Math.max(0, f))) / GHOST_HZ;
  }

  private idle(dt: number, now: number) {
    const t = this.target();
    Rider.felled = this.world.yc?.down ?? null;
    this.poseYou(dt, t);
    for (const r of this.rivals) r.rider.visible = false;
    for (const p of this.peers.values()) p.rider.visible = false;
    if (this.world.yc) this.world.yc.thin = 0.42;
    this.chase.title(t, (now - this.t0) / 1000);
    this.world.update(t.s, 0);
    this.fx.update(dt, this.cam, t.travel, 0, 0, false);
    this.sound.update(0, { brick: false, air: false, slide: 0, tuck: false });
  }
  /** One step of the world: you, then the two partners, then whatever touched. */
  private tick(i: Input) {
    const s = this.sim;
    this.was = { v: s.v, score: s.score, airTime: s.airTime };
    s.step(i);
    this.pack?.step(s);
    this.rec.capture(s);
    for (const m of this.mates) {
      const n = m.rec.frames.length;
      m.rec.capture(m.sim);
      if (m.sim.events.includes('knock')) m.rider.jolt(m.sim.t, 0.8);
      if (m.rec.frames.length > n) m.prog.push(Math.max(m.prog.at(-1) ?? 0, m.sim.loc.s));
      if (m.sim.events.includes('knock') || m.sim.events.includes('crash')) this.offend(m);
    }
  }
  private offend(m: Mate) {
    if (m.cross <= 0) m.knocks++;
    if (m.cross <= 0)
      m.rider.setName(
        (m.who.firm
          ? ['Love the energy!', 'My vest!', 'Bold move!', 'So scrappy!', 'Is that a no?', 'Noted.']
          : ['Hey!', 'Watch it!', 'My bike!', 'Rude!', 'Noted.', 'That’s a no.'])[Math.floor(Math.random() * 6)],
        '',
      );
    m.cross = 5;
    m.rider.mood = 'angry';
  }
  /** What each investor is holding up at this moment of the ride. */
  private papers(t: number) {
    const p = this.pack;
    if (!(p instanceof Chasers)) return;
    this.mates.forEach((m, i) => {
      const o = p.offers[i].findLast((q) => q.t0 <= t);
      if (!o || (o.taken && t >= o.t1)) {
        m.rider.offer(null, 0);
        return;
      }
      const k = Math.min(1, (t - o.t0) * 2.2) * (1 - Math.max(0, Math.min(1, (t - o.t1) * 2)));
      m.rider.offer(o, k * k * (3 - 2 * k));
    });
  }
  /** An investor has something to say. */
  private chat4(s: Sim) {
    const p = this.pack;
    if (!(p instanceof Chasers) || this.state !== 'race') return;
    for (const n of p.news) {
      const m = this.mates[n.i],
        good = p.suits[n.i].p?.good,
        r = Math.floor(Math.random() * 6);
      if (n.what === 'come') {
        m.cross = 0;
        m.rider.mood = 'happy';
        m.rider.setName(
          good
            ? ['No rush!', 'It’s one page', 'Take a look', 'Clean terms!', 'Read it first', 'Whenever suits'][r]
            : [
                'Quick question!',
                'Got 5 minutes?',
                'Circling back!',
                'Let me add value!',
                'Are you raising?',
                'I love founders!',
              ][r],
          '',
        );
        this.sound.bell2();
      } else if (n.what === 'gone')
        m.rider.setName(
          good
            ? ['Think about it!', 'Another time'][r % 2]
            : ['Let’s sync!', 'I’ll follow up!', 'We’re passing!'][r % 3],
          '',
        );
    }
    if (!s.finished) ui.own(s.own);
  }
  private poseMates(dt: number, t: Target) {
    this.papers(this.sim.t + this.acc);
    const a = this.acc / TICK;
    for (const m of this.mates) {
      const p = m.prev,
        s = m.sim,
        x = lerp(p.x, s.x, a),
        y = lerp(p.y, s.y, a),
        z = lerp(p.z, s.z, a),
        dx = t.x - x,
        dz = t.z - z,
        far = Math.hypot(dx, dz),
        to = Math.atan2(dz, dx) - s.travel,
        side = Math.atan2(Math.sin(to), Math.cos(to));
      if (m.cross > 0 && (m.cross -= dt) <= 0) {
        m.rider.mood = 'happy';
        m.rider.setName(m.who.name, '');
      }
      const glance = far < 16 && !s.air && s.v > 2 && (m.cross > 0 || Math.sin(s.t * 1.15 + m.who.name.length) > 0.35); // over the shoulder, to see who is coming
      this.poseSim(
        m.rider,
        s,
        p,
        m.sit,
        dt,
        x,
        y,
        z,
        glance || (m.who.firm && far < 9) ? Math.max(-2.3, Math.min(2.3, side)) : 0,
      );
      m.rider.visible = Math.hypot(x - this.cam.position.x, z - this.cam.position.z) > 1.15;
    }
  }
  private ride(dt: number) {
    const yc = this.world.yc;
    if (yc && yc.thin < 1) yc.thin = Math.min(1, yc.thin + dt * 0.4); // the fog rolls in as you drop in
    const s = this.sim;
    this.acc += dt;
    const inp = this.state === 'race' ? (this.auto ? this.pilot(s) : this.ctl.read(dt, s.air)) : null;
    if (this.ctl.takeHop()) this.hop = true;
    while (this.acc >= TICK) {
      this.acc -= TICK;
      this.keep();
      if (inp) {
        inp.hop ||= this.hop;
        this.hop = false;
        this.tick(inp);
        inp.hop = false;
        this.chat4(s);
      } else {
        const d = drive(s);
        d.tuck = false;
        d.slide = false;
        d.brake = s.loc.s > this.track.finish + 6;
        this.tick(d);
      }
      if (s.events.length) this.events();
      this.reddit();
      if (this.room && s.tick % 4 === 0 && this.state !== 'replay') {
        const f = snapshot(s);
        this.room.send({
          k: 's',
          a: [s.t, f.x, f.z, f.h, f.yaw, f.lean, f.flags, s.v, f.flip ?? 0].map((v) => Math.round(v * 1000) / 1000),
        });
      }
    }
    if (s.loc.s > this.bubble && this.state === 'race') this.burst();
    this.ask(s);
    const S = this.track.course.startups;
    if (this.state === 'race') this.chat.update(s.t, !!S?.chat && s.loc.s > S.chat[0] && s.loc.s < S.chat[1]);
    if (S && s.air && !s.judged && !s.crash && s.loc.s > S.judges.s - 3 && s.loc.s < S.judges.s + 9)
      this.world.yc?.judge(
        Math.min(10, 4 + Math.round(((Math.abs(s.spin) + Math.abs(s.flip)) / 6.283) * 2.6 + s.stretch)),
        s.t,
      ); // the paddles go up while you are over them
    const t = this.target();
    this.poseYou(dt, t);
    if (this.you.busy) {
      t.crash = this.you.down;
      // Follow the incoming line through impact, before the simulation turns
      // toward the lane it would use to resume the ride.
      if (t.crash && s.impact) t.travel = Math.atan2(s.impact.vz, s.impact.vx);
      const q = this.you.spot,
        l = this.track.locate(q.x, q.z, t.s);
      t.x = q.x;
      t.y = q.y;
      t.z = q.z;
      t.s = l.s;
    }
    this.poseMates(dt, t);
    for (const r of [this.you, ...this.mates.map((m) => m.rider)]) r.duck(this.cam.position);
    const time = s.t + this.acc;
    for (const r of this.rivals) this.poseGhost(r, time, dt, t);
    this.movePeers(time, dt);
    this.strike(time);
    this.verdict();
    this.world.yc!.tossed = this.you.tossed;
    this.chase.update(t, dt);
    this.flyer(s.loc, s.air ? s.y - this.track.height(s.loc.s, s.loc.d) : 0, s.v);
    this.world.update(t.s, time);
    if (this.snow.o.visible) this.powder(dt);
    if (s.sliding && Math.abs(s.steer) > 0.3 && !s.air) {
      // Trace the rear contact patch, including its sideways sweep. A mark
      // based on the centre of the bike floats on steep streets.
      const x = t.x - Math.cos(s.yaw) * 0.5,
        z = t.z - Math.sin(s.yaw) * 0.5;
      this.track.locate(x, z, s.loc.s, this.rear);
      const y = this.track.height(this.rear.s, this.rear.d);
      this.fx.mark(x, y, z);
      if ((this.dust += dt * s.v) > 0.65) {
        this.dust %= 0.65;
        const slip = Math.min(1, Math.abs(s.slip));
        this.fx.puff(x, y, z, 1, Math.cos(t.travel) * s.v * 0.48, Math.sin(t.travel) * s.v * 0.48, 0.55 + slip * 0.8);
      }
    } else this.fx.lift();
    this.fx.update(dt, this.cam, t.travel, s.v, s.boost, true);
    this.sound.update(s.v, {
      brick: this.track.isCrooked(s.loc.s),
      air: s.air,
      slide: s.sliding ? 0.35 + 0.65 * Math.abs(s.steer) : s.braking && s.v > 3 ? 0.25 : 0,
      tuck: s.tucking,
      load: s.load,
      beside: this.beside(s),
    });
    {
      const j = Math.abs(s.bump - this.jar);
      this.jar = s.bump;
      if (!s.air && s.v > 5 && j > 0.12 && s.tick - this.slapT > 14) {
        this.slapT = s.tick;
        this.sound.slap(Math.min(1, j * 2.2));
      }
    }
    const main = this.rivals.find((r) => r.main),
      gap = main && time > 1.5 ? this.gap(main, s.loc.s, time) : null,
      L = this.track.finish - this.track.start,
      at = (x: number) => Math.max(0, (x - this.track.start) / L);
    if (this.state === 'race') {
      ui.hud(time, s.v * MPH, gap, s.charge, s.sliding);
      ui.chain(Math.max(0, s.chainT / 4.5), s.score, s.chain);
      this.teach(s);
    }
    if (s.tick % 6 < 2)
      ui.dots([
        ...this.mates.map((m) => ({ color: m.who.bike, at: at(m.sim.loc.s) })),
        ...this.rivals.filter((r) => !r.hidden).map((r) => ({ color: r.color, at: at(r.loc.s) })),
        ...[...this.peers.values()].map((p) => ({ color: p.color, at: at(p.s) })),
        { color: this.myColor, at: at(s.loc.s) },
      ]);
    if (this.mail && this.state === 'coast' && this.mail.at > 0 && (this.mail.at -= dt) <= 0) {
      this.sound.mail();
      ui.ping(
        this.mail.who.name,
        this.mail.letter.subject,
        portrait(this.renderer, this.mail.who, this.mail.letter.mood),
      );
    }
    if (this.state === 'coast' && (this.coast -= dt) <= 0) this.beginReplay();
  }
  private get myColor() {
    const st = this.room?.state;
    return st?.players.find((p) => p.id === st.you)?.color ?? YOU;
  }
  private trail = [0, 0, 0];
  private rear: Loc = { s: 0, d: 0, tx: 1, tz: 0, hw: 0 };
  /** Everybody's tyres press a line into the snow and throw a little of it up behind. */
  private powder(dt: number) {
    [this.sim, ...this.mates.map((m) => m.sim)].slice(0, 3).forEach((s, i) => {
      const c = Math.cos(s.travel),
        z = Math.sin(s.travel),
        h = this.track.height(s.loc.s, s.loc.d);
      // Nothing to press while in the air, on the ramps or indoors.
      if (
        s.air ||
        s.crash > 0 ||
        s.loc.s > this.track.course.startups!.hall[0] - 1 ||
        this.track.ramp(s.loc.s, s.loc.d) > 0.02
      )
        return this.tracks.lift(i);
      this.track.locate(s.x - c * 0.52, s.z - z * 0.52, s.loc.s, this.rear);
      this.tracks.press(
        i,
        s.x - c * 0.52,
        this.track.height(this.rear.s, this.rear.d) + 0.03,
        s.z - z * 0.52,
        this.sim.t,
      );
      if ((this.trail[i] += s.v * dt) < 0.42) return;
      this.trail[i] = 0;
      if (s.v > 5 && Math.random() < 0.55)
        this.fx.puff(
          s.x - c * 0.62,
          h - 0.04,
          s.z - z * 0.62,
          1,
          c * s.v * 0.55,
          z * s.v * 0.55,
          0.1 + Math.min(0.2, s.v * 0.011),
        );
    });
  }
  /** Where you are in the air, so whoever is underneath can duck. */
  private flyer(l: Loc, up: number, v: number) {
    if (this.world.yc) this.world.yc.over = up > 0.45 ? { s: l.s, d: l.d, v } : null;
  }
  /** The AI bubble pops: the same company, a tenth of the money. */
  private burst() {
    const s = this.sim;
    this.peak = worth(s.score) * ui.rate;
    this.bubble = Infinity;
    ui.rate = 1;
    ui.bubble(false);
    ui.pop('The bubble popped');
    this.sound.burst();
    this.chase.bump(0.35);
    this.fx.burst(
      'confetti',
      s.x + Math.cos(s.travel) * 5,
      s.y + 2.4,
      s.z + Math.sin(s.travel) * 5,
      40,
      Math.cos(s.travel) * s.v,
      Math.sin(s.travel) * s.v,
    );
  }
  /** The question on its way, who is asking, and which answer you are heading for. A graded one stays up for a moment. */
  private ask(s: Sim) {
    const G = this.track.course.startups?.gates;
    if (!G?.length) return;
    const n = s.answers.length,
      old = s.t < this.graded && n > 0,
      i = old ? n - 1 : n,
      g = G[i];
    if (this.state !== 'race' || s.crash > 0 || !g || (!old && g.s - s.loc.s > 74)) {
      ui.quiz(null);
      return;
    }
    const Q = QUESTIONS[g.q],
      who = this.mates[i % 2]?.who ?? null,
      a = old ? s.answers[i] : null,
      mood = a && !a.ok ? 'angry' : 'happy',
      face = who && pictured(who, mood) ? portrait(this.renderer, who, mood) : null;
    let lane = 0;
    g.doors.forEach((d, k) => {
      if (Math.abs(d - s.loc.d) < Math.abs(g.doors[lane] - s.loc.d)) lane = k;
    });
    ui.quiz({
      key: `${i}${this.seed}${mood}${!!face}`,
      name: who ? first(who) : 'Question',
      face,
      ask: Q.ask,
      say: g.order.map((k) => Q.say[k]),
      lane: a ? a.door : lane,
      right: a ? g.right : -1,
      left: STRIKES - s.wrong,
    });
  }
  private demo = 0;
  private best = { t: 0, pts: 0 };
  private tally!: Tally;
  /** Two short lessons, shown only until the player has done each thing once. */
  private teach(s: Sim) {
    const T = this.track,
      S = T.course.startups,
      k = this.ctl.touch,
      know = this.known,
      got = this.tally.got,
      l = s.loc.s;
    if (!know.trick && [...got.keys()].some((q) => /flip|360|Whip|Super/.test(q))) this.learn('trick');
    if (S?.bell && !s.crash && l > S.bell.s - 95 && l < S.bell.s - 8) {
      ui.hint('Go fast, straight up the middle, and through the bell');
      return;
    }
    const ramp =
        !know.trick && !s.crash && this.track.ramps.some((r) => s.loc.s > r.s - 26 && s.loc.s < r.s + r.len + 9),
      low =
        !know.jump && !s.crash
          ? T.moving.find((c) => {
              if (!c.scooter && !c.cart && (!c.beast || c.pen)) return false;
              const q = T.carAt(c, s.t) - l;
              return q > 0 && q < 48;
            })
          : undefined,
      gate = S?.gates[s.answers.length];
    if (!know.answer && gate && !s.crash && gate.s - l < 74 && s.answers.length < 2) {
      ui.hint('Steer into the lane with the right answer');
      return;
    }
    if (!know.mute && S?.chat && l > S.chat[0] + 10 && l < S.chat[1] - 20) {
      ui.hint('Ride over MUTE CHAT to clear the chat');
      return;
    }
    if (!know.terms && S?.sheets && !s.crash && s.t > 1 && l < 420) {
      const p = this.pack instanceof Chasers ? this.pack.suits.find((q) => q.phase === 'pitch') : undefined;
      ui.hint(
        !p?.p
          ? 'Ride into green term sheets. Stay away from red ones'
          : p.p.good
            ? 'Ride over and take the green one'
            : 'They want your signature. Steer away, or brake and let them pass',
      );
      return;
    }
    if (S && s.t < 60) {
      const soon = (z: { s: number }) => l > z.s - 34 && l < z.s;
      if (!know.trick && S.down && soon(S.down)) {
        ui.hint('Your startup is on Reddit. Orange arrow for upvotes, purple slows you down');
        return;
      }
    }
    ui.hint(
      ramp
        ? k
          ? 'In the air: hold a side to spin, both to backflip'
          : 'In the air: left or right spins, down backflips, up stretches out'
        : low
          ? `${k ? 'Swipe up' : 'Space'} to jump over the ${low.beast ? low.beast + 's' : low.cart ? 'carts' : 'Dashers'}`
          : '',
    );
  }
  private known = {
    trick: this.knows('trick'),
    jump: this.knows('jump'),
    answer: this.knows('answer'),
    mute: this.knows('mute'),
    terms: this.knows('terms'),
  };
  private knows(k: string) {
    try {
      return !!localStorage.getItem('hb-know-' + k);
    } catch {
      return false;
    }
  }
  private learn(k: 'trick' | 'jump' | 'answer' | 'mute' | 'terms') {
    if (this.known[k]) return;
    this.known[k] = true;
    try {
      localStorage.setItem('hb-know-' + k, '1');
    } catch {
      /* private mode */
    }
  }
  /** Level 1: clear the screen for your post, then count the vote. The downvote casts itself, as the 'down' event. */
  private reddit() {
    const s = this.sim,
      l = s.loc.s,
      post = this.world.yc?.reddit;
    if (!post) return;
    if (l >= post.from && l - s.v * TICK < post.from) ui.crew([]);
    if (!post.past(l)) return;
    post.cast(post.under(s.loc.d) ? 1 : 0, s.t);
    if (post.way > 0) this.sound.votes();
  }
  private events() {
    const s = this.sim,
      vx = Math.cos(s.travel) * s.v,
      vz = Math.sin(s.travel) * s.v,
      l0 = s.loc.s;
    for (const e of s.events) {
      if (e === 'crash' && !this.lost && this.state === 'race') this.lose(this.mates[s.felledBy] ?? null);
      if (e === 'crash') {
        if (!this.room) this.slow = this.lost?.rider ? 1.5 : 1;
        this.airborne = true;
        const impact = s.impact,
          speed = impact?.speed || this.was.v,
          force = Math.min(1, speed / 15);
        if (s.why !== 'slide') {
          this.sound.crash(speed, s.why);
          this.chase.bump(0.24 + force * 0.83);
          if (impact && impact.speed >= 8)
            this.fx.burst(
              'crash',
              s.x - impact.nx * 0.62,
              s.y + 0.4,
              s.z - impact.nz * 0.62,
              Math.round(9 * force),
              impact.vx * 0.27,
              impact.vz * 0.27,
            );
        }
        if (this.track.isCrooked(s.loc.s)) this.fx.burst('leaves', s.x, s.y + 0.5, s.z, 18, vx, vz);
        if (this.lost) ui.pop(this.lost.rider ? `You ran over ${first(this.lost.who)}!` : fall(this.lost.why).pop);
        if (this.lost?.why === 'dasher') {
          this.fx.burst('lunch', s.x + Math.cos(s.travel), s.y + 1, s.z + Math.sin(s.travel), 34, vx * 0.6, vz * 0.6);
          this.world.yc?.knock(s.hitId - 1000, s.t);
        } else if (this.lost?.why === 'bear' || this.lost?.why === 'bull') this.world.yc?.knock(s.hitId - 1000, s.t);
        else if (this.lost?.why === 'cart') {
          this.fx.burst('lunch', s.x + Math.cos(s.travel), s.y + 0.9, s.z + Math.sin(s.travel), 34, vx * 0.6, vz * 0.6);
          this.world.yc?.knock(s.hitId - 1000, s.t);
        } else if (s.why === 'whale' || s.why === 'desk' || s.why === 'candle')
          this.world.yc?.knock(s.hitId - 1000, s.t);
        else if (s.why === 'investors') this.world.yc?.judge(0, s.t);
        else if (s.why === 'tree') {
          // Whatever was sitting in the crown comes down: leaves, or in winter a good deal of snow.
          this.fx.burst('crown', s.x + vx * 0.06, s.y + 2.7, s.z + vz * 0.06, this.snow.o.visible ? 8 : 26, 0, 0);
          if (this.snow.o.visible)
            for (let i = 0; i < 16; i++)
              this.fx.puff(
                s.x + Math.random() * 2 - 1,
                s.y + 0.6 + Math.random() * 2,
                s.z + Math.random() * 2 - 1,
                1,
                0,
                0,
                0.7,
              );
        } else if (s.why === 'car' && s.hitId < 1000) {
          this.world.rock(s.hitId, Math.min(1.3, speed / 11), s.t, -Math.sign(s.loc.d) || 1, true);
        } else if (this.lost?.why === 'answer' || this.lost?.why === 'terms')
          this.fx.burst('paper', s.x, s.y + 1.2, s.z, 40, vx, vz);
        navigator.vibrate?.(120);
      } else if (e === 'scrape') {
        if (s.tick - this.live > 9) {
          this.tally.bumps++;
          this.sound.scrape();
          this.chase.bump(0.25);
          this.fx.burst(
            this.track.isCrooked(s.loc.s) ? 'leaves' : 'dust',
            s.x - s.loc.tz * Math.sign(s.loc.d) * 0.4,
            s.y + 0.4,
            s.z + s.loc.tx * Math.sign(s.loc.d) * 0.4,
            7,
            vx,
            vz,
          );
          this.live = s.tick;
        }
      } else if (e === 'near') {
        this.sound.near();
        this.near.push(s.t);
      } else if (e === 'air') {
        if (s.airLeft > 0.4) this.sound.whoosh();
      } else if (e === 'hop') {
        this.sound.hop();
        this.learn('jump');
      } else if (e === 'knock') {
        if (s.tick - this.live > 9) {
          this.live = s.tick;
          this.tally.bumps++;
          this.sound.bump();
          this.chase.bump(0.6);
          this.you.jolt(s.t, 0.9);
          navigator.vibrate?.(40);
        }
      } else if (e === 'bump') {
        this.shove(0.45);
        this.you.jolt(s.t, 0.6);
        this.tally.bumps++;
        this.sound.bump();
        this.chase.bump(0.5);
      } else if (e === 'roof') {
        this.shove(0.8);
        this.sound.roof();
        this.chase.bump(0.5);
      } else if (e === 'sketchy') {
        this.you.jolt(s.t, 0.75);
        this.sound.scrape();
        this.chase.bump(0.4);
      } else if (e === 'style')
        for (const q of s.styles) {
          this.tally.got.set(q.name, (this.tally.got.get(q.name) ?? 0) + 1);
          this.tally.chain = Math.max(this.tally.chain, q.chain);
          if (q.pts > this.best.pts && /flip|360|720|Super|Whip|hop|Over/.test(q.name))
            this.best = { t: s.t, pts: q.pts };
          const wet =
            q.name === 'Overtook a whale' ||
            ((q.name === 'Over a car' || q.name === 'Car hop') &&
              this.track.moving.some(
                (c) => c.whale && Math.abs(this.track.carAt(c, s.t) - s.loc.s) < 9 && Math.abs(c.d - s.loc.d) < 1.8,
              ));
          if (wet) this.sound.whale();
          ui.trick(
            q.name === 'Good terms'
              ? GOOD[s.papers.at(-1)!.terms].pop
              : wet && q.name === 'Over a car'
                ? 'Over a whale'
                : wet && q.name === 'Car hop'
                  ? 'Rode the containers'
                  : q.name,
            q.pts,
            q.chain,
            s.score,
          );
          this.sound.style(q.chain, q.pts >= 400);
        }
      else if (e === 'land') {
        this.sound.land(s.events.includes('soft') ? 0.23 : Math.min(1, 0.32 + this.was.airTime * 0.68));
        this.chase.bump(0.6);
        this.fx.puff(s.x, s.y, s.z, 6, vx, vz, 1.15);
      } else if (e === 'boost') {
        this.sound.boost();
      } else if (e === 'boxed') {
        this.sound.box();
        this.chase.bump(0.8);
        this.fx.burst('paper', s.x, s.y + 0.4, s.z, 40, vx, vz);
        ui.pop('Boxed in!');
        if (this.world.yc) this.world.yc.boxed = s.t;
      } else if (e === 'bounce') {
        this.sound.boing();
        this.chase.bump(0.4);
        if (this.world.yc) this.world.yc.bounced = s.t;
      } else if (e === 'fund') this.sound.cash();
      else if (e === 'down') {
        this.sound.sad();
        this.world.yc?.reddit?.cast(-1, s.t);
      } else if (e === 'right' || e === 'wrong') {
        const a = s.answers.at(-1)!;
        this.graded = s.t + 1.1;
        this.world.yc?.quiz?.passed.push({ ...a, t: s.t });
        const m = this.mates[a.gate % 2];
        if (e === 'right') {
          this.sound.right();
          this.fx.burst('paper', s.x, s.y + 1.4, s.z, 14, vx, vz);
          if (s.answers.filter((q) => q.ok).length > 1) this.learn('answer');
        } else {
          this.sound.wrong();
          this.you.jolt(s.t, 0.7);
          this.chase.bump(0.5);
          this.fx.burst('paper', s.x, s.y + 1.4, s.z, 26, vx, vz);
          if (!s.crash) ui.pop(a.door < 0 ? 'No comment?' : ['Wrong answer', 'Oh no', 'Hmm.'][a.gate % 3]);
          if (m) {
            if (m.cross <= 0) m.rider.setName(['Hmm.', 'Really?', 'Interesting.', 'Go on…'][a.gate % 4], '');
            m.cross = 3;
            m.rider.mood = 'angry';
          }
          navigator.vibrate?.(50);
        }
      } else if (e === 'mute') {
        this.sound.hush();
        this.chat.clear(s.t, 2.4);
        this.learn('mute');
      } else if (e === 'signed' || e === 'diluted') {
        const p = s.papers.at(-1)!,
          good = e === 'signed',
          S = this.track.course.startups!,
          i = S.sheets?.findIndex((q) => q.good === good && q.terms === p.terms && Math.abs(q.s - l0) < 1.6) ?? -1,
          by =
            this.pack instanceof Chasers
              ? this.pack.offers.findIndex((o) => {
                  const q = o.at(-1);
                  return q?.taken && Math.abs(q.t1 - s.t) < 0.03;
                })
              : -1,
          m = this.mates[by];
        if (!m && i >= 0) this.world.yc?.terms?.signed.push({ i, t: s.t });
        if (m) {
          m.cross = 0;
          m.rider.mood = 'happy';
          m.rider.setName(
            good ? 'Pleasure!' : ['Welcome aboard!', 'You’ll love us!', 'No take-backs!'][p.terms % 3],
            '',
          );
        }
        if (good) {
          this.sound.sign(true);
          this.fx.burst('paper', s.x, s.y + 1.3, s.z, 10, vx, vz);
          if (s.papers.filter((q) => q.good).length > 1) this.learn('terms');
        } else {
          this.sound.sign(false);
          this.you.jolt(s.t, 0.8);
          this.chase.bump(0.6);
          this.fx.burst('paper', s.x, s.y + 1.2, s.z, 30, vx, vz);
          if (!s.crash) ui.pop(BAD[p.terms].pop);
          navigator.vibrate?.(60);
        }
        ui.own(s.own);
      } else if (e === 'ring') {
        this.sound.dong();
        this.sound.pops();
        this.sound.cheer();
        this.chase.bump(0.5);
        if (!this.room) this.slow = 0.85;
        if (this.world.yc?.ipo) this.world.yc.ipo.rang = s.t;
        for (const q of [-1, 1])
          this.fx.burst(
            'confetti',
            s.x + vx * 0.3 - s.loc.tz * q * 2,
            s.y + 1.5,
            s.z + vz * 0.3 + s.loc.tx * q * 2,
            38,
            vx * 1.6,
            vz * 1.6,
          );
        navigator.vibrate?.([60, 40, 120]);
      } else if (e === 'soft') {
        this.sound.puff();
        this.chase.bump(0.5);
        this.fx.puff(s.x, s.y, s.z, 10, vx, vz, 1.5);
      } else if (e === 'coin') {
        this.chase.bump(0.6);
        const yc = this.world.yc!,
          c = yc.coinHit(l0, s.t);
        if (s.events.includes('crash')) {
          this.you.coin = c;
          this.sound.gong();
          this.fx.burst('gold', s.x + vx * 0.04, s.y + 1.3, s.z + vz * 0.04, 46, vx * 0.5, vz * 0.5);
        } else {
          this.sound.clang();
          yc.spin(c.id, s.t, Math.sign(s.loc.d - this.track.course.startups!.coins[c.id].d) || 1);
          this.fx.burst('gold', s.x, s.y + 1.3, s.z, 12, vx, vz);
        }
      } else if (e === 'judges') {
        this.sound.bump();
        this.chase.bump(0.5);
      } else if (e === 'demo') {
        this.sound.cheer();
        this.world.yc?.judge(s.judged, s.t);
        this.demo = s.t;
        ui.pop(`${s.judged} out of 10`);
      } else if (e === 'kerb') {
        this.sound.land(0.34);
        this.chase.bump(0.3);
      } else if (e === 'finish' && !this.lost) this.finish();
    }
  }

  /** Real seconds of slow motion left. The clock slows with the world, so it never costs time. */
  private slow = 0;
  /** You have come off the bike and not hit the ground yet. */
  private airborne = false;
  /** You have leaned on whichever parked car is right beside you, or landed on it. */
  private shove(k: number) {
    const l = this.sim.loc,
      i = this.track.parked.findIndex((c) => Math.abs(c.s - l.s) < 3 && Math.abs(c.d - l.d) < 1.7);
    if (i >= 0) this.world.rock(i, k, this.sim.t, Math.sign(this.track.parked[i].d - l.d) || 1);
  }
  /** Which way up the coin came to rest, once it has. It is worked out a little ahead, so the email knows in time. */
  private called = false;
  private verdict() {
    const w = this.you.wreck;
    if (!w?.coin || !this.lost || this.room) return;
    if (!w.toss) w.ahead(3);
    else if (!this.wrote) {
      this.wrote = true;
      ui.ps(
        {
          heads: 'P.S. The coin came up heads. That was our side.',
          tails: 'P.S. The coin came up tails. You were meant to call it in the air.',
          edge: 'P.S. The coin landed on its edge. We have never seen that before. Still no.',
        }[w.toss.up],
      );
    }
    if (w.toss && !this.called && this.sim.t >= w.toss.t) {
      this.called = true;
      ui.pop({ heads: 'Heads. We win.', tails: 'Tails. You lose.', edge: 'On its edge. Still no.' }[w.toss.up]);
    }
  }
  private wrote = false;
  /** Something hit the road: a body, a wheel, a frame. */
  private clatter(r: Rider, h: Hit) {
    const far = Math.hypot(h.x - this.cam.position.x, h.z - this.cam.position.z);
    if (far > 45) return;
    const k = Math.min(1, h.k / 7) / (1 + far * 0.09),
      y = this.track.height(this.track.locateGlobal(h.x, h.z).s, 0);
    if (h.what === 'slide') {
      // Sliding along on your back: dust, and the sound of a jacket wearing out.
      this.fx.puff(h.x, y, h.z, 1, 0, 0, 0.16 + Math.min(0.3, h.k * 0.025));
      this.sound.rasp(Math.min(1, h.k / 12) / (1 + far * 0.09));
      return;
    }
    if (h.what === 'grind') {
      if (h.k > 5) this.fx.burst('sparks', h.x, y, h.z, 2, 0, 0);
      return;
    }
    this.sound.clatter(h.what, k);
    if (h.what === 'body') {
      // The moment you meet the road is the one to see: time nearly stops for it, once.
      if (r === this.you && this.airborne && this.state !== 'replay') {
        this.airborne = false;
        if (!this.room) this.slow = Math.max(this.slow, 0.6);
      }
      for (let i = Math.min(6, 2 + Math.round(h.k * 0.7)); i > 0; i--)
        this.fx.puff(h.x + Math.random() * 1.4 - 0.7, y - 0.05, h.z + Math.random() * 1.4 - 0.7, 1, 0, 0, 0.42);
      if (r === this.you) this.chase.bump(Math.min(0.5, h.k * 0.07));
    } else if (h.what === 'frame' || h.what === 'bars')
      this.fx.burst('sparks', h.x, y, h.z, Math.min(9, 2 + Math.round(h.k * 1.5)), 0, 0);
    else if (h.what !== 'lid' && h.k > 2) this.fx.puff(h.x, y, h.z, 1, 0, 0, 0.35);
  }

  // ---------- finish, sharing, replay ----------
  /** The email slides in while you roll on, and is open by the time the replay starts. */
  private post(letter: Letter, who: Partner) {
    this.mail = { at: 0.55, letter, who };
    const f = portrait(this.renderer, who, letter.mood);
    ui.letter(letter, who, f, !!this.lost, !this.room);
  }
  /** You fell off: no time, no leaderboard, and an email from a partner who saw it, or from the one you hit. */
  private lose(m: Mate | null) {
    const s = this.sim,
      T = this.track.course,
      S = T.startups!,
      l = s.loc.s,
      why: Crash = m
        ? 'partner'
        : s.why === 'wall'
          ? l > S.hall[0]
            ? 'office'
            : T.tight.some((q) => l > q.a && l < q.b)
              ? 'railing'
              : 'wall'
          : s.why || 'landing';
    const saw =
        this.level === 4
          ? undefined
          : [...this.mates].sort((a, b) => Math.abs(a.sim.loc.s - l) - Math.abs(b.sim.loc.s - l))[0],
      who = m?.who ?? saw?.who ?? (this.pair ??= draw())[0];
    this.lost = { who, why, rider: m?.rider ?? null };
    if (m) {
      m.cross = 1e9;
      m.rider.mood = 'angry';
      m.rider.setName(m.who.name, '');
      m.rider.stay = true;
    }
    this.room?.send({ k: 'quit' });
    this.state = 'coast';
    ui.state('coast');
    ui.hint('');
    ui.crew([]);
    this.coast = m ? 2.3 : 1.9;
    this.you.stay = true;
    this.run = { time: s.t, frames: this.rec.frames };
    this.sound.sad();
    const past = l > S.hall[0] ? 'our front door' : S.signs.filter((q) => q.at < l).at(-1)?.name;
    Object.assign(this.tally, {
      time: s.t,
      score: this.was.score,
      value: worth(this.was.score) * ui.rate,
      top: s.topSpeed,
    });
    this.chat.reset();
    ui.quiz(null);
    this.post(
      rejection(me.name, why, {
        value: this.tally.value,
        metres: Math.max(1, Math.round(l - this.track.start)),
        mph: Math.max(5, Math.round(this.was.v * MPH)),
        past,
      }),
      who,
    );
    ui.goals(this.auto ? [] : goals.finish(this.level, this.tally, false).list);
    this.nextGoals();
    ui.text('stats', '');
    $<HTMLInputElement>('name').value = me.name;
    $('share').hidden = true;
    this.prepare();
    $('again').textContent = this.room ? 'Back to the room' : 'Reapply now';
    this.filming();
  }
  private was = { v: 0, score: 0, airTime: 0 };
  private filming() {
    const c = $<HTMLButtonElement>('clip');
    c.disabled = true;
    c.textContent = ClipRecorder.type() ? 'Filming your clip' : 'Clips not supported here';
  }
  private finish() {
    const s = this.sim,
      time = s.finished;
    this.state = 'coast';
    ui.state('coast');
    ui.hud(time, s.v * MPH, null, 0, false);
    ui.hint('');
    this.coast = 2;
    this.sound.cheer();
    this.fx.burst('confetti', s.x, s.y + 2.5, s.z, 60, 0, 0);
    this.chase.bump(0.4);
    const g: Ghost = (this.run = { time, frames: this.rec.frames.slice(0, Math.max(2, Math.round(time * GHOST_HZ))) }),
      old = me.best(board(this.level)),
      pb = !old || time < old.time,
      main = this.rivals.find((r) => r.main),
      beat = main && time < main.ghost.time;
    if (pb) me.saveBest(board(this.level), g);
    this.room?.send({ k: 'fin', t: time });
    ui.pop(beat ? `You beat ${main!.name.replace(' (bot)', '')}!` : pb && old ? 'New best!' : 'Finish!');
    const line = main
      ? Math.abs(main.ghost.time - time) < 0.005
        ? `Dead heat with ${main.name}`
        : beat
          ? `You beat ${main.name} by ${(main.ghost.time - time).toFixed(2)} s`
          : `${main.name} got you by ${(time - main.ghost.time).toFixed(2)} s`
      : 'Down in one piece';
    $('verdict').textContent = line;
    ui.text('final', clock(time));
    Object.assign(this.tally, { time, score: s.score, value: worth(s.score) * ui.rate, top: s.topSpeed, own: s.own });
    goals.score(this.level, s.score);
    if (!this.auto) me.unlock(this.level + 1);
    const base = `Top speed ${Math.round(s.topSpeed * MPH)} mph`;
    if (!this.auto) ui.goals(goals.finish(this.level, this.tally).list);
    this.nextGoals();
    ui.text('stats', base);
    {
      const kind = [...this.mates].sort((a, b) => a.knocks - b.knocks)[0];
      this.post(
        email(this.level, me.name, this.tally, {
          judged: s.judged,
          boxed: s.boxed,
          vote: this.world.yc?.reddit?.way,
          knocks: this.mates.reduce((a, m) => a + m.knocks, 0),
          right: s.answers.filter((a) => a.ok).length,
          asked: s.answers.length,
          peak: this.peak,
          own: s.own,
          rang: s.rang,
          good: s.papers.filter((q) => q.good).length,
          bad: s.papers.filter((q) => !q.good).length,
        }),
        (this.level === 4 ? undefined : kind?.who) ?? (this.pair ??= draw())[0],
      );
    }
    $<HTMLInputElement>('name').value = me.name;
    this.filming();
    $('share').hidden = false;
    $('again').textContent = this.room ? 'Back to the room' : 'Ride again';
    this.prepare();
    net
      .post(board(this.level), g)
      .then((p) => {
        if (this.run !== g) return;
        this.posted = p;
        ui.text('stats', `${base}. Rank\u00a0${p.rank}\u00a0of\u00a0${p.total}`);
        if (!this.challenge && !this.chosen && beat)
          void net
            .board(board(this.level), time * 1000)
            .then(async (b) => {
              if (b.next) this.chosen = await net.ghost(b.next.id);
            })
            .catch(() => {});
      })
      .catch(() => {
        if (this.run === g) ui.text('stats', `${base}. Leaderboard offline`);
      });
  }
  private async send(url: string, text: string, ok: string) {
    if (this.ctl.touch && navigator.share) {
      try {
        await navigator.share({ title: 'Down Round', text, url });
        return;
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
      }
    }
    await this.copy(`${url}`, ok);
  }
  private async copy(s: string, ok: string) {
    try {
      await navigator.clipboard.writeText(s);
      ui.toast(ok);
    } catch {
      const t = document.createElement('textarea');
      t.value = s;
      document.body.append(t);
      t.select();
      const done = document.execCommand('copy');
      t.remove();
      ui.toast(done ? ok : s, done ? 2600 : 9000);
    }
  }
  private async shareRun() {
    if (this.run && !this.lost)
      await this.send(
        challengeLink(this.level, this.posted, this.run),
        `Beat ${me.name}’s ${clock(this.run.time, false)} ${LEVEL[this.level].where}`,
        'Challenge link copied. Send it to a friend.',
      );
  }
  private async shareClip() {
    const f = this.clip.file;
    if (!f || !this.run) return;
    const url = this.lost ? `${location.origin}/${HILL}` : challengeLink(this.level, this.posted, this.run),
      text = this.lost
        ? `I ${this.lost.rider ? `ran over a cartoon ${this.lost.who.name}` : fall(this.lost.why).own} on the way to Y Combinator. Your turn: ${url}`
        : `${clock(this.run.time)} ${LEVEL[this.level].where}. Beat my ghost: ${url}`;
    if (this.ctl.touch && navigator.canShare?.({ files: [f] })) {
      try {
        await navigator.share({ files: [f], text });
        return;
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 20_000);
    await this.copy(text, 'Clip saved, caption and link copied. Paste them into your post.');
  }
  private beginReplay() {
    const F = this.rec.frames,
      T = this.run!.time,
      at = (i: number) => (i + 1) / GHOST_HZ,
      longest = (flag: number) => {
        let b = -1,
          bl = 0,
          st = -1;
        F.forEach((f, i) => {
          if (f.flags & flag) {
            if (st < 0) st = i;
            if (i - st + 1 > bl) {
              bl = i - st + 1;
              b = st;
            }
          } else st = -1;
        });
        return b < 0 ? null : { t: at(b), len: bl / GHOST_HZ };
      };
    const crash = longest(F_CRASH),
      slide = longest(F_SLIDE),
      air = longest(4),
      mid = () => {
        const l = loc0(this.track.start);
        let i = 0;
        for (; i < F.length; i++) {
          this.track.locate(F[i].x, F[i].z, l.s, l);
          if (l.s > this.track.ramps[0].s) break;
        }
        return at(i);
      };
    const one = crash
      ? crash.t - 0.5
      : slide && slide.len > 0.4
        ? slide.t - 0.3
        : this.near[0]
          ? this.near[0] - 0.7
          : mid();
    this.shots = [{ kind: 'low', from: Math.max(0.5, one), to: Math.max(0.5, one) + 1.7, rate: 0.55 }];
    const rang = this.world.yc?.ipo?.rang ?? -1;
    if (rang >= 0) this.shots.push({ kind: 'bell', from: rang - 0.75, to: rang + 0.85, rate: 0.4 });
    else if (this.demo) this.shots.push({ kind: 'stage', from: this.demo - 1.15, to: this.demo + 0.2, rate: 0.42 });
    else if (this.best.pts >= 70)
      this.shots.push({ kind: 'front', from: this.best.t - 1.25, to: this.best.t + 0.25, rate: 0.42 });
    else if (air && air.len > 0.35)
      this.shots.push({ kind: 'front', from: air.t - 0.25, to: air.t + air.len + 0.2, rate: 0.36 });
    else if (this.near.length)
      this.shots.push({ kind: 'pan', from: this.near.at(-1)! - 0.8, to: this.near.at(-1)! + 0.7, rate: 0.5 });
    if (this.lost)
      this.shots = [
        { kind: 'pan', from: Math.max(0.3, T - 0.7), to: T + 1.5, rate: 0.5 },
        { kind: 'front', from: Math.max(0.3, T - 0.35), to: T + 1.3, rate: 0.35 },
        ...(this.you.wreck?.off.front ? [{ kind: 'wheel' as const, from: T + 0.7, to: T + 3.6, rate: 0.9 }] : []),
      ];
    else this.shots.push({ kind: 'finish', from: T - 0.85, to: Math.min(T + 0.28, at(F.length - 2)), rate: 0.33 });
    this.shot = 0;
    this.shotT = 0;
    this.loop = 0;
    this.fx.clear();
    this.chase.bump(0);
    this.set('replay');
    for (const m of this.mates) {
      if (m.rider !== this.lost?.rider && m.cross > 0) {
        m.cross = 0;
        m.rider.mood = 'happy';
      }
      m.rider.setName(m.who.name, '');
    }
    for (const m of this.mates)
      m.tape = {
        name: m.who.name,
        color: m.who.bike,
        ghost: { time: m.rec.frames.length / GHOST_HZ, frames: m.rec.frames },
        rider: m.rider,
        prog: Float32Array.from(m.prog),
        loc: loc0(this.track.start),
        frame: blank(),
        prevYaw: 0,
        main: false,
      };
    for (const r of this.rivals) r.rider.fade(0.42);
    if (!this.clip.start(this.sound.tap()?.stream ?? null, innerWidth < innerHeight)) {
      $('clip').textContent = 'Clips not supported here';
    }
  }
  private film: Pose = { x: 0, y: 0, z: 0, ground: 0, yaw: 0, lean: 0, pitch: 0, flags: 0, speed: 0, steer: 0 };
  private filmF = blank();
  private filmYaw = 0;
  private filmT = 0;
  private replay(dt: number) {
    let sh = this.shots[this.shot];
    this.shotT += dt * sh.rate;
    if (sh.from + this.shotT >= sh.to) {
      this.shotT = 0;
      if (++this.shot >= this.shots.length) {
        this.shot = 0;
        if (!this.loop++)
          void this.clip.stop().then((f) => {
            const c = $<HTMLButtonElement>('clip');
            if (this.state !== 'replay') return;
            c.disabled = !f;
            c.textContent = f ? (this.ctl.touch ? 'Share clip' : 'Save clip') : 'No clip this time';
          });
      }
      sh = this.shots[this.shot];
    }
    const t = sh.from + this.shotT,
      sd = dt * sh.rate,
      G: Ghost = { time: this.lost ? this.rec.frames.length / GHOST_HZ : this.run!.time, frames: this.rec.frames },
      f = sampleGhost(G, t, this.filmF),
      k = Math.max(0, Math.min(G.frames.length - 2, Math.floor(t * GHOST_HZ - 1))),
      a = G.frames[k],
      b = G.frames[k + 1],
      v = Math.hypot(b.x - a.x, b.z - a.z) * GHOST_HZ;
    this.filmT = t;
    if (!this.shotT || Math.hypot(f.x - this.film.x, f.z - this.film.z) > 4) {
      this.replayLoc = this.track.locateGlobal(f.x, f.z);
      this.filmYaw = f.yaw;
    } else this.track.locate(f.x, f.z, this.replayLoc.s, this.replayLoc);
    const g = this.track.height(this.replayLoc.s, this.replayLoc.d),
      turn = Math.atan2(Math.sin(f.yaw - this.filmYaw), Math.cos(f.yaw - this.filmYaw)) / Math.max(sd, 0.004);
    this.filmYaw = f.yaw;
    const on = this.seat(f.x, f.z, f.yaw, this.replayLoc);
    Object.assign(this.film, {
      x: f.x,
      y: Math.max(g, on.up) + f.h,
      z: f.z,
      ground: g,
      yaw: f.yaw,
      lean: f.lean,
      pitch: on.pitch,
      flags: f.flags,
      flip: f.flip,
      speed: v,
      steer: Math.max(-1, Math.min(1, turn / 2.2)),
      time: t,
      s: this.replayLoc.s,
    });
    this.you.pose(this.film, sd);
    this.world.yc!.tossed = this.you.tossed;
    if (this.you.busy) {
      const q = this.you.spot;
      Object.assign(this.film, { x: q.x, y: q.y, z: q.z });
      this.track.locate(q.x, q.z, this.replayLoc.s, this.replayLoc);
    }
    for (const r of this.rivals) this.poseGhost(r, t, sd, f);
    this.props?.update(t, [], false);
    this.papers(t);
    for (const m of this.mates)
      if (m.tape) {
        this.poseGhost(m.tape, t, sd);
        if (Math.hypot(m.tape.frame.x - this.cam.position.x, m.tape.frame.z - this.cam.position.z) < 1.3)
          m.rider.visible = false;
      }
    this.movePeers(t, sd);
    const s0 = this.shotS(sh),
      wheel = sh.kind === 'wheel' ? this.you.runaway : null;
    if (wheel) this.chase.follow(wheel, this.shotT);
    else this.chase.shot(sh.kind === 'wheel' ? 'pan' : sh.kind, s0, this.shotT / (sh.to - sh.from), this.film);
    if (sh.kind === 'front') this.chase.shot('front', this.replayLoc.s, this.shotT / (sh.to - sh.from), this.film);
    for (const r of [this.you, ...this.mates.map((m) => m.rider)]) r.duck(this.cam.position);
    this.flyer(this.replayLoc, f.h, v);
    this.world.update(this.replayLoc.s, t);
    this.fx.update(sd, this.cam, f.yaw, 0, 0, false);
    this.sound.update(v * 0.8, {
      brick: this.track.isCrooked(this.replayLoc.s),
      air: !!(f.flags & 4),
      slide: f.flags & F_SLIDE ? 0.6 : 0,
      tuck: !!(f.flags & F_TUCK),
      rate: 0.5,
    });
  }
  private shotS(sh: Shot) {
    const i = Math.max(
        0,
        Math.min(this.rec.frames.length - 1, Math.round((sh.from + (sh.to - sh.from) * 0.5) * GHOST_HZ - 1)),
      ),
      f = this.rec.frames[i];
    return this.track.locateGlobal(f.x, f.z).s;
  }

  // ---------- live rooms ----------
  private join(code: string) {
    this.room?.leave();
    const r = (this.room = new Room(code));
    history.replaceState(null, '', `/${HILL}?room=${code}`);
    r.onGone = (why) => {
      if (this.room !== r) return;
      this.leave();
      ui.toast(why, 4000);
    };
    r.onState = (s) => {
      for (const p of s.players)
        if (p.id !== s.you && !this.peers.has(p.id))
          this.peers.set(p.id, {
            rider: new Rider(p.color, { name: p.name }).addTo(this.scene),
            name: p.name,
            color: p.color,
            buf: [],
            loc: loc0(this.track.start),
            s: this.track.start,
          });
      for (const [id, p] of this.peers) {
        const q = s.players.find((x) => x.id === id);
        if (!q) {
          p.rider.remove();
          this.peers.delete(id);
        } else if (q.name !== p.name) {
          p.name = q.name;
          p.rider.setName(q.name, q.color);
        }
      }
      this.paintYou();
      if (
        s.level &&
        s.level !== this.level &&
        s.phase === 'lobby' &&
        (this.state === 'lobby' || this.state === 'ready' || this.state === 'loading')
      ) {
        this.level = s.level;
        this.label();
        void this.pacer(s.level);
        const yc = this.world?.yc,
          l = s.level;
        if (yc && !yc.ready(l)) this.todo.unshift(() => (this.level === l ? yc.raise(l) : false));
      }
      ui.room(s);
      ui.levels('roomLevels', this.level, me.level, (l) => r.send({ k: 'level', level: l }));
      if (this.state === 'ready' || this.state === 'loading') this.lobby();
    };
    r.onCount = (ms, lane, level, seed) => {
      this.lane = lane;
      this.level = level;
      this.lay(newsOf(seed), seed);
      this.reset();
      this.brief();
      for (const p of this.peers.values()) {
        p.buf = [];
        p.loc = loc0(this.track.start);
        p.s = this.track.start;
      }
      this.goAt = performance.now() + ms;
      this.lastBeep = 9;
      this.chase.snap(this.target());
      this.set('count');
    };
    r.onPos = (m) => {
      for (const [id, a] of Object.entries(m)) {
        const p = this.peers.get(Number(id));
        if (p && a[0] !== p.buf.at(-1)?.[0]) {
          if (a[0] < (p.buf.at(-1)?.[0] ?? 0)) p.buf = [];
          p.buf.push(a);
          if (p.buf.length > 600) p.buf.shift();
        }
      }
    };
    this.lobby();
  }
  private painted = YOU;
  private paintYou() {
    const c = this.myColor;
    if (c === this.painted) return;
    this.painted = c;
    this.you.remove();
    this.you = new Rider(c, { hero: true }).addTo(this.scene);
  }
  private lobby() {
    this.lay('', 1);
    this.reset();
    this.room?.state && ui.levels('roomLevels', this.level, me.level, (l) => this.room?.send({ k: 'level', level: l }));
    this.t0 = performance.now();
    this.set('lobby');
    if (this.room?.state) ui.room(this.room.state);
    else ui.text('roomCode', 'joining');
  }
  private leave() {
    this.room?.leave();
    this.room = null;
    for (const p of this.peers.values()) p.rider.remove();
    this.peers.clear();
    this.paintYou();
    history.replaceState(null, '', `/${HILL}`);
    this.lane = 0;
    this.toTitle();
  }
  private counting(dt: number) {
    const left = (this.goAt - performance.now()) / 1000,
      n = Math.ceil(left);
    if (left <= 0) {
      this.sound.beep(true);
      this.set('race');
      ui.pop('Go!');
      return;
    }
    if (n <= 3 && n !== this.lastBeep) {
      this.lastBeep = n;
      ui.text('count', String(n));
      this.sound.beep();
    }
    const t = this.target();
    this.poseYou(dt, t);
    this.chase.update({ ...t, speed: 0 }, dt);
    this.world.update(t.s, 0);
    this.fx.update(dt, this.cam, t.travel, 0, 0, false);
    ui.hud(0, 0, null, 0, false);
    this.movePeers(0, dt);
  }
  /** Other riders, drawn 150 ms in the past so there is always a pair of samples to blend. */
  private movePeers(time: number, dt: number) {
    let i = 0;
    for (const p of this.peers.values()) {
      i++;
      const B = p.buf,
        t = time - (this.state === 'replay' ? 0 : 0.15);
      if (!B.length) {
        p.rider.visible = this.state === 'count' || (this.state === 'race' && time < 1);
        if (p.rider.group.visible) {
          const q = this.track.point(this.track.start, (((this.lane + i) % 8) - 3.5) * 1.15),
            a = this.track.at(this.track.start);
          p.rider.pose(
            {
              x: q.x,
              y: q.y,
              z: q.z,
              ground: q.y,
              yaw: Math.atan2(a.tz, a.tx),
              lean: 0,
              pitch: this.track.grade(this.track.start),
              flags: 0,
              speed: 0,
              steer: 0,
            },
            dt,
          );
        }
        continue;
      }
      let k = B.length - 1;
      while (k > 0 && B[k][0] > t) k--;
      const a = B[k],
        b = B[Math.min(B.length - 1, k + 1)],
        u = b[0] > a[0] ? Math.max(0, Math.min(1.5, (t - a[0]) / (b[0] - a[0]))) : 0,
        m = (j: number) => lerp(a[j], b[j], u),
        x = m(1),
        z = m(2);
      this.track.locate(x, z, p.loc.s, p.loc);
      if (Math.hypot(this.track.at(p.loc.s).x - x, this.track.at(p.loc.s).z - z) > 14)
        p.loc = this.track.locateGlobal(x, z);
      p.s = p.loc.s;
      const g = this.track.height(p.loc.s, p.loc.d);
      p.rider.visible = true;
      const on = this.seat(x, z, m(4), p.loc);
      p.rider.pose(
        {
          x,
          y: Math.max(g, on.up) + Math.max(0, m(3)),
          z,
          ground: g,
          yaw: m(4),
          lean: m(5),
          pitch: on.pitch,
          flags: a[6],
          flip: a.length > 8 && b.length > 8 ? m(8) : 0,
          speed: m(7),
          steer: Math.max(-1, Math.min(1, (b[4] - a[4]) * 6)),
          time: t,
          s: p.loc.s,
        },
        dt,
      );
    }
  }
  /** Debug: ride ahead to time t with the autopilot, without waiting. */
  warp(t: number) {
    while (this.sim.t < t && !this.sim.finished) {
      this.keep();
      const p = this.pack,
        q = p?.quiet;
      if (p) p.quiet = true;
      this.tick(drive(this.sim));
      if (p) p.quiet = q!;
    }
    this.chase.snap(this.target());
  }
  /** Debug camera: [x, y, z, lookX, lookY, lookZ, fov]. */
  free: number[] | null = null;
  pilot: (s: Sim) => Input = drive;
  private hop = false;
  auto = new URLSearchParams(location.search).has('autopilot');
  /** Read-only peek for automated checks. */
  get debug() {
    return {
      state: this.state,
      s: this.sim?.loc.s,
      d: this.sim?.loc.d,
      v: this.sim?.v,
      t: this.sim?.t,
      finished: this.sim?.finished,
      crashes: this.sim?.crashes,
      fps: this.quality?.fps,
      ms: this.quality?.ms,
      worst: this.quality?.worst,
      scale: this.quality?.scale,
      tier: this.quality?.tier,
      calls: this.renderer?.info.render.calls,
      tris: this.renderer?.info.render.triangles,
      geometries: this.renderer?.info.memory.geometries,
      clip: this.clip.file ? { size: this.clip.file.size, type: this.clip.file.type } : null,
      peers: this.peers.size,
      posted: this.posted?.id ?? null,
      level: this.level,
      news: this.news,
      busy: this.todo.length + this.more.length,
    };
  }
}
