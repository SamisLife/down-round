import * as THREE from 'three';
import { parseHill } from '../shared/hill.ts';
import { Track, type Loc } from '../shared/track.ts';
import { JUMP_REST, Sim, TICK, type Input } from '../shared/physics.ts';
import { drive } from '../shared/bot.ts';
import { BONUS, goals, type Tally, type Task } from './goals.ts';
import {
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
import { RiderView, type Stance, type Rival, type Peer } from './rider-view.ts';
import { Rider, loadPeople, type Pose, dressRiders, prepare } from './rider.ts';
import { Chase, type Target } from './camera.ts';
import { Fx } from './fx.ts';
import { Sound } from './audio.ts';
import { Controls } from './input.ts';
import { Quality } from './quality.ts';
import { Tracks } from './tracks.ts';
import { planReplay, type Shot } from './replay.ts';
import { ClipRecorder } from './clip.ts';
import { canShare, copyField, shareLink, shareSheet, shareVideo } from './sharing.ts';
import {
  Room,
  challengeFromUrl,
  cardOf,
  challengeLink,
  me,
  net,
  type Challenge,
  type Posted,
  type RoomState,
} from './net.ts';
import { $, clock, ui, type Feat, type State } from './ui.ts';
import {
  LEVEL,
  PAPER,
  PLACE,
  email,
  fall,
  money,
  rejection,
  worth,
  type Crash,
  type Letter,
  MODE,
  twist,
} from './place.ts';
import { Podium, BEEPS } from './world/podium.ts';
import { RING, strikes } from './world/bell-motion.ts';
import {
  LEVELS,
  MODES,
  PAYS,
  board,
  newsOf,
  popAt,
  type Level,
  type Mode,
  type MovingCar,
  type News,
} from '../shared/course.ts';
import { LEVEL_WITH, MIN_PLAYERS, SPREAD, Splits, nextLevel, slot } from '../shared/match.ts';
import { Guidance } from './guidance.ts';
import { build, fetchBlob, fetchBytes, progress } from './loading.ts';
import { Snow } from './world/snow.ts';
import { Storm, type Bang } from './world/storm.ts';
import { METEOR } from '../shared/storm.ts';
import { Chat } from './chat.ts';
import { Pack } from '../shared/pack.ts';
import { Chasers } from '../shared/investors.ts';
import { BAD, GOOD } from '../shared/terms.ts';
import { INVESTORS, draw, first, pictured, portrait, type Partner } from './partners.ts';

const MPH = 2.23694,
  YOU = '#e2523c';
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
const loc0 = (s: number): Loc => ({ s, d: 0, tx: 1, tz: 0, hw: 0 });
const blank = (): GhostFrame => ({ x: 0, z: 0, h: 0, yaw: 0, lean: 0, flags: 0 });
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export class Game {
  private renderer!: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(66, 1, 0.15, 14000);
  private track!: Track;
  private riders!: RiderView;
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
  /** On its way to the leaderboard. */
  private posting: Promise<unknown> | null = null;
  private run: Ghost | null = null;
  private coast = 0;
  private shots: Shot[] = [];
  private shot = 0;
  private shotT = 0;
  private loop = 0;
  private replayLoc = loc0(0);
  private room: Room | null = null;
  private peers = new Map<number, Peer>();
  /** When the level began, on the wall clock (`Date.now`): in a match time does not stop for anybody. */
  private goAt = 0;
  private hiddenAt = 0;
  private pulse = 0;
  private cuts = new Splits(0);
  /** Whose ride you are watching, how long that has been over, and whether you would rather see the standings. */
  private watching = 0;
  private lull = 0;
  private aside = false;
  private seen = { score: 0, falls: 0 };
  /** Where you line up with your friends, in metres from the middle of the road. */
  private lane = 0;
  /** Riding about while the friends come in: nothing counts. */
  private warming = false;
  /** How your ride in this level ended, until the server has it. */
  private done: { k: 'fin'; t: number; p: number; f: number; at: number } | null = null;
  private rows = 0;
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
  private storm = new Storm();
  private tracks = new Tracks();
  private chat = new Chat($('chat'));
  private guidance = new Guidance();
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
    const font = Promise.race([
      Promise.all([document.fonts.load('900 40px Overpass'), document.fonts.load('700 20px Overpass')]),
      new Promise((r) => setTimeout(r, 900)),
    ]);
    // Only the lowest quality draws straight to the screen, so only then are smooth edges worth their memory: on a sharp screen, when it was the setting that suited this device last time.
    const lowest = /"tier":0/.test(localStorage.getItem('hb-quality') ?? '') || /[?&]q=0/.test(location.search),
      antialias = lowest || ((devicePixelRatio || 1) < 2.5 && navigator.hardwareConcurrency <= 8),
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
    this.lens.phone = this.quality.phone;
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
      [this.snow.o, this.tracks.o, ...this.storm.parts],
    );
    const shaded = shaders.rest((k) => progress('shaders', k));
    shaded.catch(() => {}); // reported where it is awaited, below
    const asked = challengeFromUrl().then((c) => {
        this.level = this.entry(c.challenge);
        return c;
      }),
      phone = this.quality.phone,
      // A road seen from a bike is all grazing angles: this is what keeps it from turning to mush.
      sharpness = this.quality.tier ? 8 : 4,
      art = loadArt(sharpness),
      [bin, light, , ch] = await Promise.all([
        fetchBytes(PLACE.bin),
        fetchBlob(PLACE.light).then((b) => createImageBitmap(b)),
        asked.then(() => this.pacer(this.level)),
        asked,
        font,
        art,
        loadLeaves(sharpness, art),
        loadPeople(),
      ]);
    setAniso(Math.min(this.quality.tier === 0 ? 2 : 8, this.renderer.capabilities.getMaxAnisotropy()));
    const hill = parseHill(bin);
    this.track = new Track(hill, { level: this.level, news: '', seed: 1 });
    this.riders = new RiderView(this.track, this.cam.position);
    Rider.land = new Land(this.track);
    Rider.onHit = (r, h) => this.clatter(r, h);
    this.world = new World(hill, this.track, light);
    this.scene.add(this.world.root);
    this.lens.visibility = this.world.visibility;
    this.scene.matrixWorldAutoUpdate = true;
    this.chase = new Chase(this.cam, this.track);
    this.chase.calm = this.storm.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.fx = new Fx(this.scene);
    this.scene.add(this.snow.o, this.tracks.o, this.storm.o);
    this.storm.on = (e, at) => this.bang(e, at);
    this.ctl = new Controls(canvas);
    this.you = new Rider(YOU, { hero: true }).addTo(this.scene);
    this.challenge = ch.challenge;
    this.fit();
    this.label();
    if (ch.missing) ui.toast('That ghost could not be loaded. Racing the pace bot instead.', 4500);
    const steps = this.world.steps(this.quality.tier === 0);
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
    this.sun = new Light(this.renderer, this.scene, this.track, this.quality.tier === 0 ? 768 : phone ? 1024 : 1280);
    const sharp = async () => {
      if (this.quality.tier > 0 && !(phone && (navigator as { deviceMemory?: number }).deviceMemory! < 4))
        await sharpen(this.renderer, sharpness, () => this.calm());
    };
    // Only sharper pictures of what is already there may come after you can ride.
    this.todo = [
      () => void loadSky(this.renderer).catch(() => {}),
      () => void loadDetail(sharpness).catch(() => {}),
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
    await build([
      ...steps.first,
      dressRiders,
      () => this.litter(),
      ...this.casting(),
      ...steps.near,
      ...steps.rest,
      () => this.reset(),
    ]);
    // Nobody rides before everything on the road can be seen: the shaders, the pictures on the signs, the light, and one whole frame.
    await shaded;
    this.warm = true;
    this.applyTier(this.quality.tier);
    const next = (this.level === 4 ? this.suits : this.pair) ?? [];
    await build([
      ...next.flatMap((w) => [...prepare(w), () => void portrait(this.renderer, w, 'happy')]),
      ...this.world.yc!.pictures(this.level).map((t) => () => this.renderer.initTexture(t)),
      ...this.bakeLight(),
    ]);
    if (this.track.draw.level !== this.level) this.reset(); // another level was picked meanwhile
    this.prepare();
    this.chase.title(this.target(), 0);
    for (const r of this.rivals) r.rider.visible = false;
    this.lens.cut();
    this.lens.render(this.scene, this.cam, 0.016, 0);
    await this.shown(gl as WebGL2RenderingContext);
    this.bind();
    this.set('ready');
    ui.ready(this.ctl.touch);
    this.t0 = this.last = performance.now();
    performance.mark('playable');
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
              this.scene.children.filter(
                (o) => o !== this.world.root && o !== this.snow.o && o !== this.tracks.o && o !== this.storm.o,
              ),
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
    this.storm.quality(t);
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
      // On a phone the finished picture always has its full size, so names, edges and the rider stay crisp; only the street behind it is drawn with fewer points.
      P = cap * (q.phone && q.tier ? 1 : Math.min(1, (q.scale / q.max) * (q.tier ? 1.25 : 1)));
    this.lens.res = Math.min(0.8, (cap * q.scale * 0.8) / (q.max * P));
    // A render-scale change can affect only the film's internal resolution.
    // Reallocating the output canvas in that case stalls the next frame.
    if (
      this.renderer.getPixelRatio() !== P ||
      this.renderer.domElement.width !== Math.floor(w * P) ||
      this.renderer.domElement.height !== Math.floor(h * P)
    ) {
      this.renderer.setDrawingBufferSize(w, h, P);
    }
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    this.chase.lift(this.state !== 'race' && this.state !== 'coast' && this.state !== 'count', this.panel(this.state));
  }
  /** When the email came up. */
  private mailed = 0;
  private set(s: State) {
    if (s === 'replay' && this.state !== s) this.mailed = performance.now();
    this.state = s;
    ui.state(s);
    if (s !== 'watch') this.host(null, 0);
    if (s !== 'stage' && this.podium?.open) {
      this.sound.endPodium();
      this.podium.close();
    }
    this.chase?.lift(s === 'ready' || s === 'lobby' || s === 'replay' || s === 'stage', this.panel(s));
  }
  private panel(s: State) {
    return s === 'replay' || s === 'lobby' || s === 'stage'
      ? Math.min(0.62, $(this.room ? 'lobby' : 'done').offsetWidth / innerWidth)
      : 0;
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
    ui.levels(this.level, me.level, me.did(this.mode), (l) => this.pick(l));
    ui.modes('hard', this.mode, me.done, (m) => this.swap(m));
    if (c) ui.dare(c.name, c.ghost.time, this.how);
    else ui.plain(this.level === 1 ? 'Do things that don’t brake' : L.dare);
    ui.text('boardTitle', `Level ${this.level}, ${L.name}${this.mode === 'medium' ? '' : `, ${MODE[this.mode].name}`}`);
  }
  /** The friend you are racing, if they rode this level. */
  private get lead() {
    const c = this.chosen ?? this.challenge;
    return c?.level === this.level && c.mode === this.mode ? c : null;
  }
  /** The difficulty you picked by hand on this visit: it goes before the one of a friend's ride. */
  private want: Mode | null = null;
  /** Alone, how hard this level is: as you or the friend you race had it. */
  private fit() {
    const c = this.chosen ?? this.challenge;
    this.play(this.auto ? 'medium' : (this.want ?? (c?.level === this.level ? c.mode : me.mode)));
  }
  /** The switch on the title. */
  private swap(m: Mode) {
    if (this.state !== 'ready' || m === this.mode) return;
    me.mode = this.want = m;
    this.awake = 0;
    this.play(m);
    this.label();
    this.sound.unlock();
    if (!this.lit) return; // it is being laid out already
    this.reset();
    this.prepare();
  }
  /** Said after a time, if it was not on the street everybody knows. */
  private get how() {
    return this.mode === 'medium' ? '' : ` on ${MODE[this.mode].name}`;
  }
  private pick(l: Level) {
    if (l === this.level && this.lit) return;
    this.awake = 0;
    this.level = l;
    this.chosen = null;
    this.fit();
    this.label();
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
    const seen = [this.world.visibility, this.sun.loose];
    for (const o of this.props?.batches ?? []) for (const v of seen) v.remove(o);
    this.props?.remove();
    this.propsFor = this.level;
    const p = (this.props = new Props(this.track));
    for (const o of p.batches) for (const v of seen) v.add(o, true);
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
  /** How hard it is: in a match as the host has it, alone as you picked it once you had been all the way. */
  private mode: Mode = 'medium';
  private play(m: Mode) {
    const same = m === this.mode;
    this.mode = m;
    ui.pays = PAYS[m];
    if (!same && this.state === 'lobby') this.lay('', 1);
  }
  /** What points come to in a match. */
  private sum(points: number) {
    return worth(points / SPREAD) * ui.pays;
  }
  /** Lay the street out for one run. Only a change of level has to redraw the shadows. */
  private lay(news: News, seed: number) {
    this.news = news;
    this.seed = seed;
    this.mine = null;
    this.track.set({ level: this.level, news, seed, mode: this.mode });
    if (this.world.yc!.show(this.level, news)) {
      this.world.freeze();
      this.sun.street();
    }
    this.expose(!!this.track.course.night);
    this.lit = true;
    if (this.props && this.propsFor !== this.level) this.litter();
    this.bubble = news === 'ai' ? popAt(seed) : Infinity;
    this.peak = 0;
    ui.rate = (news === 'ai' ? 10 : news === 'down' ? 0.5 : 1) * PAYS[this.mode];
    ui.bubble(news === 'ai');
    this.snow.o.visible = this.tracks.o.visible = this.fx.winter = news === 'winter';
    this.storm.set(this.track);
    this.fx.wet = !!this.track.course.storm?.rain;
    this.told.clear();
  }
  /** How hard the next startup will be: the switch in the last email. */
  private next: Mode | null = null;
  private choose(m: Mode) {
    this.next = m;
    ui.modes('harder', m, true, (q) => this.choose(q));
  }
  /** Going on from the email: the next level, straight away. */
  private onward = () => {
    const l = ($('cta').dataset.level ?? '') as string;
    if (this.state !== 'replay' || this.room || !l) return;
    this.level = Number(l) as Level;
    this.chosen = null;
    this.soon = null;
    if (me.done) this.want = this.mode; // go on as you were
    if (this.next) me.mode = this.want = this.next;
    this.fit();
    this.label();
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
    // With friends the road is full enough, but investors come after everybody. Yours are only there for you.
    if (this.room && this.level !== 4) return;
    const A = this.level === 4,
      pair = (A ? this.suits : this.pair) ?? draw(Math.random, [], A ? INVESTORS : undefined),
      side = this.room ? () => (this.seed % 2 ? 0.2 : 0.8) : Math.random, // the same deals from the same side for everybody
      pack = (this.pack = A ? new Chasers(this.track, side) : new Pack(this.track));
    pack.quiet = this.auto;
    if (pack instanceof Chasers) pack.shy = !this.room;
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
    if (this.room) return; // the next ones are found while the standings are up
    const jobs = this.casting();
    this.later.unshift(...jobs);
  }
  /** `match`: this is the start of a level with friends. */
  private reset(ride = false, match = false) {
    if (!this.room) {
      const n = ride ? (this.soon ?? this.roll()) : { news: '' as News, seed: 1 };
      this.lay(n.news, n.seed);
      if (ride) {
        this.soon = null;
        if (!this.auto) me.news = n.news;
      }
    }
    this.you.clear();
    this.you.visible = true;
    this.props?.clear();
    this.chat.reset();
    this.guidance.gradedUntil = 0;
    this.guidance.fresh();
    this.pace = 1;
    ui.quiz(null);
    this.slow = 0;
    this.sim = new Sim(this.track, this.room ? this.lane : 0);
    this.sim.final = !this.room;
    this.sim.match = !!this.room;
    this.rec = new Recorder();
    this.near = [];
    this.cuts = new Splits(this.track.start);
    this.best = { t: 0, pts: 0 };
    this.tally = { time: 0, score: 0, value: 0, bumps: 0, chain: 0, top: 0, got: new Map() };
    // Not in a match: everybody has other goals there, and what they pay would decide it.
    this.tasks = ride && !this.auto && !this.room ? goals.open(this.level) : [];
    ui.tasks(this.tasks, true);
    this.acc = 0;
    this.hop = false;
    ui.chain(0, 0, 0);
    ui.hint('');
    ui.own(null);
    this.posted = null;
    this.posting = null;
    this.run = null;
    ui.mark(null);
    ui.text('stats', '');
    this.lost = null;
    this.mail = null;
    this.next = null;
    if (!this.room) this.paintYou(); // you may have earned the gold one
    ui.crew([]);
    this.world.yc?.reset(me.name);
    this.world.settle();
    this.called = this.wrote = false;
    this.demo = 0;
    if (ride || match) this.enlist();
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
      pace = this.mode === 'medium' ? this.paces.get(this.level) : null;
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
    if (this.room) return this.press();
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
      `Level ${this.level}, ${LEVEL[this.level].name}${this.mode === 'medium' ? '' : `, ${MODE[this.mode].name}`}`,
      this.mode === 'hard'
        ? twist(this.level, this.track.course.storm)
        : !this.mates.length
          ? undefined
          : this.level === 4
            ? 'Sign the green paper. Dodge the red'
            : this.level === 5
              ? 'Ride up green, steer round red. Then jump through the bell'
              : undefined,
      this.news ? { head: PAPER[this.news].head, sub: PAPER[this.news].sub(this.level) } : null,
    );
  }
  private toTitle() {
    this.fit();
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
    $('esc').addEventListener('click', () => {
      $('esc').blur();
      this.back();
    });
    $('again').addEventListener('click', this.start);
    $('cta').addEventListener('click', this.onward);
    let tabbed = false; // going from button to button with the keyboard
    addEventListener('pointerdown', () => (tabbed = false), true);
    this.ctl.onKey = (k) => {
      if (k === 'Tab') tabbed = true;
      if (k === 'KeyF') {
        $('fps').hidden = !$('fps').hidden;
        return;
      }
      if (k === 'KeyM') {
        this.mute();
        return;
      }
      if (document.querySelector('dialog[open]')) return;
      if (k === 'Tab' || k === 'Escape' || /^(Shift|Alt|Control|Meta)/.test(k)) {
        if (k === 'Escape' && this.state !== 'loading') this.back();
        return;
      }
      if (this.room) {
        const on = document.activeElement instanceof HTMLButtonElement && tabbed;
        if (this.state === 'watch' && /^(Key[AD]|Arrow(Left|Right))$/.test(k)) this.turn(/A|Left/.test(k) ? -1 : 1);
        else if (this.state === 'lobby' && /^(Key[WASD]|Arrow(Up|Down|Left|Right)|Space)$/.test(k) && !on)
          this.warmUp();
        else if (k === 'Enter' && !on && (this.warming || /^(lobby|replay|watch|stage)$/.test(this.state)))
          this.press();
        else if (k === 'Space' && !on && this.state === 'stage') this.press();
        else if (k === 'Space' && !on && this.state === 'replay' && performance.now() - this.mailed > 700) this.press();
        return;
      }
      if (this.state === 'ready') {
        // The keys you ride with, space among them, and Enter for the button. Any other key may well be meant for the browser.
        const at = document.activeElement,
          busy = at instanceof HTMLButtonElement || at instanceof HTMLAnchorElement;
        if (k === 'Space') {
          // A button reached with Tab is pressed by space. One that was only clicked before lets go of it.
          if (tabbed && at instanceof HTMLButtonElement) return;
          if (at instanceof HTMLElement) at.blur();
          this.ctl.takeHop(); // it starts the ride, it is not a jump as well
          this.start();
        } else if (/^(Key[WASD]|Arrow(Up|Down|Left|Right))$/.test(k) || (k === 'Enter' && !busy)) this.start();
      } else if (k === 'KeyR' && this.state !== 'loading') this.start();
      else if (
        // Space too, as that is where your thumb is. Not at once: you may still be asking for a jump.
        (k === 'Enter' || (k === 'Space' && performance.now() - this.mailed > 700)) &&
        this.state === 'replay' &&
        !(document.activeElement instanceof HTMLButtonElement)
      ) {
        if ($('cta').hidden) this.start();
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
      $('roomGo').blur();
      this.press();
    });
    for (const m of MODES)
      $(`mode-${m}`).addEventListener('click', () => {
        $(`mode-${m}`).blur();
        this.room?.send({ k: 'mode', mode: m });
      });
    $('roomWarm').addEventListener('click', () => {
      this.sound.unlock();
      $('roomWarm').blur();
      this.warmUp();
    });
    $('call').addEventListener('click', () => {
      $('call').blur();
      if (this.hosting) this.press();
      else this.back();
    });
    const eye = $('back'),
      hold = (on: boolean) => (e: Event) => {
        e.preventDefault();
        this.ctl.held = on;
        eye.classList.toggle('down', on);
      };
    eye.addEventListener('pointerdown', hold(true));
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture', 'contextmenu'])
      eye.addEventListener(t, hold(false));
    $('roomLeave').addEventListener('click', () => this.leave());
    $('roomWatch').addEventListener('click', () => this.watch());
    $('watchBack').addEventListener('click', () => this.turn(-1));
    $('watchNext').addEventListener('click', () => this.turn(1));
    $('watchReady').addEventListener('click', () => {
      $('watchReady').blur();
      this.press();
    });
    $('watchTable').addEventListener('click', () => this.table());
    $('roomCopy').addEventListener('click', () => {
      $('roomCopy').blur();
      this.invite();
    });
    const nick = $<HTMLInputElement>('roomName');
    // The list shows it as you type. The others see it once you are done: Enter, or a click somewhere else.
    nick.addEventListener('input', () => this.standings());
    nick.addEventListener('blur', () => this.standings());
    nick.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        nick.value = me.nameless ? '' : me.name; // never mind
        e.stopPropagation();
      }
      if (e.key === 'Enter' || e.key === 'Escape') nick.blur();
    });
    nick.addEventListener('change', () => {
      if (!nick.value.trim()) return;
      me.name = nick.value;
      nick.value = me.name;
      this.room?.send({ k: 'name', name: me.name });
    });
    $('share').addEventListener('click', () => this.shareRun());
    $('clip').addEventListener('click', () => void this.shareClip());
    const n = $<HTMLInputElement>('name');
    n.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') n.blur();
    });
    n.addEventListener('change', () => {
      this.rename(n.value);
    });
    const from = $<HTMLInputElement>('duelName'),
      link = $<HTMLInputElement>('duelLink');
    from.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') from.blur();
    });
    from.addEventListener('change', () => {
      if (from.value.trim()) this.rename(from.value);
      from.value = me.name;
      this.link();
      this.said('');
    });
    link.addEventListener('focus', () => link.select());
    $('duelPic').addEventListener('load', () => $('duelPic').classList.add('on'));
    $('duelCopy').addEventListener('click', () => {
      void copyField(link).then((ok) =>
        ok
          ? this.said('Now send it to somebody who thinks they are faster.')
          : ui.toast('Press Ctrl or Cmd and C to copy'),
      );
    });
    $('duelShare').addEventListener('click', () => void shareSheet(link.value, this.invitation));
    document.addEventListener('visibilitychange', () => {
      this.last = performance.now();
      if (this.sound.ctx) void (document.hidden ? this.sound.ctx.suspend() : this.sound.ctx.resume());
      clearInterval(this.pulse);
      if (document.hidden) {
        this.hiddenAt = Date.now();
        this.pulse = window.setInterval(() => this.unseen(), 100);
      } else {
        this.unseen();
        if (this.matched && Date.now() - this.hiddenAt > 1500) ui.toast('You kept rolling while you were away', 2600);
      }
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
      const b = await net.board(board(this.level, this.mode));
      ui.board(b.top, b.riders, (r) => {
        void net.ghost(r.id).then(
          (c) => {
            this.chosen = c;
            this.want = null;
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
  private resting = false;
  private awake = 0;
  /**
   * The film covers the title, so the street behind it need not be drawn, and the film gets the machine to itself.
   * It is drawn for a moment after every change, so that nothing is seen for the first time during the ride,
   * and long enough on a first visit to find out how much this machine can do.
   */
  private nap(now: number) {
    const was = this.resting;
    this.resting = false;
    if (this.state !== 'ready' || this.free || !$('fps').hidden) this.awake = 0;
    else {
      this.awake ||= now + (this.quality.known ? 700 : 1800);
      if (this.fresh || this.todo.length || this.later.length || this.more.length)
        this.awake = Math.max(this.awake, now + 300);
      this.resting = now > this.awake && !this.quality.unsure;
    }
    if (was && !this.resting) this.lens.cut();
    return this.resting;
  }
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
      else if (this.later.length && this.state === 'ready') this.later.shift()!();
      else {
        share.ms = this.state === 'ready' ? 9 : 2.5;
        if (this.todo[0]() !== true) {
          this.todo.shift();
          this.applyTier(this.quality.tier);
        }
      }
    } else {
      const still = /^(ready|replay|lobby|stage)$/.test(this.state);
      this.quality.calm = still;
      if (!this.resting) this.quality.frame(raw);
      if (still) {
        if (this.later.length) this.later.shift()!();
        else if (this.more.length) {
          share.ms = 2.5;
          const j = this.more[0];
          if (j() !== true) this.more.splice(this.more.indexOf(j), 1);
        }
      }
    }
    if (this.nap(now)) return;
    if (this.state === 'race' || this.state === 'coast') {
      const k = this.slow > 0 ? (this.lost ? 0.3 : 0.38) : 1;
      this.slow = Math.max(0, this.slow - dt);
      const pace =
        this.state === 'race' && !this.auto ? this.guidance.coach(this.sim, this.ctl.state, dt, !this.room) : 1;
      this.pace += (pace - this.pace) * Math.min(1, dt * (pace < this.pace ? 14 : 7));
      let step = dt * k * (this.slow > 0 ? 1 : this.pace);
      if (this.matched) {
        // In a match everybody is on the same clock, also a page that stood still for a while or cannot keep up.
        const late = this.late - step;
        if (late > 1) this.unattended(late);
        else if (late > 0.1) step += late;
      }
      if (this.state === 'race' || this.state === 'coast') this.ride(step);
    } else if (this.state === 'replay') this.replay(dt);
    else if (this.state === 'watch') this.look(dt);
    else if (this.state === 'count') this.counting(dt);
    else if (this.state === 'stage') this.celebrate(dt);
    else this.idle(dt, now);
    if (this.free) {
      this.cam.position.set(...(this.free.slice(0, 3) as [number, number, number]));
      this.cam.up.set(0, 1, 0);
      this.cam.lookAt(this.free[3], this.free[4], this.free[5]);
      this.cam.fov = this.free[6] ?? 60;
      this.cam.updateProjectionMatrix();
      // Beside the rider the street is already right. Elsewhere, show what is around the camera.
      const at = this.track.locateGlobal(this.free[0], this.free[2]).s;
      if (this.state !== 'race' || Math.abs(at - this.sim.loc.s) > 30) this.world.update(at, this.sim.t);
    }
    if (
      this.room &&
      (this.state === 'replay' || this.state === 'lobby' || this.state === 'stage') &&
      now - this.rows > 250
    )
      this.standings();
    this.snow.update(now / 1000, dt, this.cam, this.renderer.domElement.height);
    this.tracks.show(this.state === 'replay' ? this.filmT : Infinity, this.renderer.domElement.height);
    this.lens.carts = this.world.yc?.carts ?? [];
    const star = this.state === 'watch' ? this.peers.get(this.watching) : undefined; // who the light is for
    const near = this.free
        ? this.track.locateGlobal(this.free[0], this.free[2]).s
        : this.state === 'replay'
          ? this.replayLoc.s
          : this.state === 'stage'
            ? this.podium!.s
            : (star?.s ?? this.sim.loc.s),
      y = this.state === 'stage' ? this.podium!.spot : (star?.rider ?? this.you).group.position;
    this.sun.near(near);
    if (this.storm.o.visible) {
      this.storm.update(near, shared.uTime.value, now / 1000, dt, this.cam, this.renderer.domElement.height);
      const out = this.track.course.storm?.rain && near < this.track.course.startups!.hall[0];
      this.sound.rain(out ? (this.state === 'race' || this.state === 'count' ? 1 : 0.5) : 0);
    }
    if (this.state === 'stage') this.podium!.lamp(this.staged);
    else {
      const h = shared.uHead.value,
        a = this.state === 'replay' ? this.filmYaw : (star?.view?.travel ?? this.sim.yaw),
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
    // Shadows, the street and the name overlay all use the same pose.
    this.scene.updateMatrixWorld();
    this.scene.matrixWorldAutoUpdate = false;
    try {
      this.sun.rider(y.x, y.y, y.z, this.quality.tier > 0 && this.warm);
      this.lens.render(
        this.scene,
        this.cam,
        dt,
        this.chase.calm || this.state === 'ready' || this.state === 'lobby' || this.state === 'stage'
          ? 0
          : slow * (0.008 + 0.007 * Math.min(1, this.sim.v / 23)) * (this.quality.phone ? 0.5 : 1), // on a small screen a long blur is just a blur
      );
    } finally {
      this.scene.matrixWorldAutoUpdate = true;
    }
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
    };
  }
  private poseYou(dt: number, t: Target) {
    this.riders.poseSim(this.acc, this.you, this.sim, this.prev, this.sit, dt, t.x, t.y, t.z);
  }
  /** What is left of your jump floats at the rider's right hip, clear of the road ahead. */
  private legs(t: Target) {
    const rest = this.sim.rest;
    if (this.state !== 'race' || this.sim.crash || !this.guidance.jumps) return ui.jump(null);
    if (rest > this.rest) ui.nudge('spent');
    this.rest = rest;
    this.cam.updateMatrixWorld();
    const right = this.cam.matrixWorld.elements,
      p = this.beacon.set(t.x + right[0] * 0.8, t.y + 0.8, t.z + right[2] * 0.8).project(this.cam);
    ui.jump(Math.floor(3 - (3 * rest) / JUMP_REST), ((p.x + 1) / 2) * innerWidth, ((1 - p.y) / 2) * innerHeight);
  }
  private glancing = false;
  /** Look behind you while the key is down: to see who is coming, or who is no longer coming. */
  private glance(t: Target) {
    const on = this.ctl.back && !this.auto;
    if (on !== this.glancing) this.lens.cut(); // a cut, not a very fast pan
    this.glancing = on;
    if (!on) return;
    this.chase.behind(t);
    this.guidance.learn('back');
  }
  /** Somebody is after you, and you cannot see them. */
  private get after() {
    if (!this.matched) return false;
    for (const p of this.peers.values())
      if (p.heard && this.sim.loc.s - p.s > 6 && this.sim.loc.s - p.s < 60) return true;
    return false;
  }
  private beacon = new THREE.Vector3();
  private rest = 0;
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
  private idle(dt: number, now: number) {
    // Not in this level yourself: ride along with somebody as soon as the street is up.
    if (this.state === 'lobby' && !this.aside && !this.more.length && this.watch()) return this.look(dt);
    const t = this.target();
    Rider.felled = this.world.yc?.down ?? null;
    this.poseYou(dt, t);
    for (const r of this.rivals) r.rider.visible = false;
    if (this.room) this.riders.movePeers(this.peers, this.state, 0, dt);
    else for (const p of this.peers.values()) p.rider.visible = false;
    // The title looks down on the city. A lobby is at eye level: you, whoever is here, and the street.
    const lobby = this.state === 'lobby';
    if (this.world.yc) this.world.yc.thin = lobby ? 1 : 0.42;
    if (lobby) this.chase.line(this.track.start, this.peers.size + 1, this.lane, (now - this.t0) / 1000);
    else this.chase.title(t, (now - this.t0) / 1000);
    this.world.update(t.s, 0);
    this.fx.update(dt, this.cam, t.travel, 0, 0, false);
    this.sound.update(0, { brick: false, air: false, scrub: 0, tuck: false });
  }
  /** One step of the world: you, then the two partners, then whatever touched. */
  private tick(i: Input) {
    const s = this.sim;
    this.was = { v: s.v, score: s.score, airTime: s.airTime };
    s.step(i);
    if (this.matched) {
      this.rank();
      this.shoulder();
    }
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
  /** What friends have done to you since the last tick. */
  private shoves: { from: number; a: number[] }[] = [];
  /** You and your friends are as solid as everybody else: ride into them and both of you feel it. */
  private shoulder() {
    const s = this.sim,
      felt = this.shoves.splice(0);
    if (this.state !== 'race') return;
    for (const { from, a } of felt) {
      const p = this.peers.get(from),
        [vs, vd, into, fall] = a;
      // Seen here already, and it came to the same.
      if (!p || (s.t - p.touched < 0.5 && !fall)) continue;
      p.touched = s.t;
      s.push({ vs, vd, into, fall: !!fall }, from);
      p.rider.jolt(p.time, 0.6);
    }
    for (const [id, p] of this.peers) {
      const l = p.live,
        on = l ? s.t - l.t : 0;
      if (!l || on > 0.2) continue;
      const hit = s.brush(
        { s: l.s + l.vs * on, d: l.d + l.vd * on, y: l.y + this.track.grade(l.s) * l.vs * on, vs: l.vs, vd: l.vd },
        id,
      );
      if (!hit || s.t - p.touched < 0.5) continue;
      p.touched = s.t;
      if (!s.crash && Math.abs(hit.vd) > Math.abs(hit.vs)) p.shoved = s.t;
      p.rider.jolt(p.time, 0.9);
      const a = [hit.vs, hit.vd, hit.into].map((v) => Math.round(Math.max(-25, Math.min(25, v)) * 100) / 100);
      this.room!.send({ k: 'push', to: id, a: [...a, hit.fall ? 1 : 0] });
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
      this.riders.poseSim(
        this.acc,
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
  /** One tick of your ride, and word of it to your friends. Without input: past the finish, rolling to a stop. */
  private advance(inp: Input | null) {
    const s = this.sim;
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
      d.brake = s.loc.s > this.track.finish + 6;
      this.tick(d);
    }
    if (s.events.length) this.events();
    this.reddit();
    if (this.room && s.tick % 4 === 0 && this.state !== 'replay') {
      const f = snapshot(s);
      this.room.send({
        k: 's',
        a: [s.t, f.x, f.z, f.h, f.yaw, f.lean, f.flags, s.v, f.flip ?? 0, s.score, s.crashes].map(
          (v) => Math.round(v * 1000) / 1000,
        ),
        b: this.company(),
      });
    }
  }
  /** Your investors as your friends see them when they look on: who, x, z, height, heading, lean, speed and what is held up. */
  private company() {
    const p = this.pack;
    if (!(p instanceof Chasers)) return undefined;
    const out: number[] = [];
    this.mates.forEach((m, i) => {
      const s = m.sim;
      if (Math.abs(s.loc.s - this.sim.loc.s) > 45) return;
      const f = snapshot(s),
        o = p.offers[i].at(-1),
        up = o && s.t < o.t1 ? 1 + (o.good ? 1 : 0) + (o.side > 0 ? 2 : 0) + 4 * o.terms : 0;
      for (const v of [INVESTORS.indexOf(m.who), f.x, f.z, f.h, f.yaw, f.lean, s.v, up])
        out.push(Math.round(v * 100) / 100);
    });
    return out.length ? out : undefined;
  }
  /** The investors after the friend you are watching. */
  private guests = new Map<number, { rider: Rider; loc: Loc; up: number; seen: boolean }>();
  private host(p: Peer | null, dt: number) {
    for (const g of this.guests.values()) g.seen = false;
    if (p) {
      const t = p.time,
        i = Math.max(
          0,
          p.suits.findLastIndex((q) => q.t <= t),
        ),
        a = p.suits[i],
        b = p.suits[i + 1] ?? a,
        k = a && b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
      if (a && Math.abs(t - a.t) < 0.6)
        for (let n = 0; n + 7 < a.a.length; n += 8) {
          const id = a.a[n],
            who = INVESTORS[id];
          if (!who) continue;
          let m = 0;
          while (m + 7 < b.a.length && b.a[m] !== id) m += 8;
          const at = (j: number) => (m + 7 < b.a.length ? lerp(a.a[n + j], b.a[m + j], k) : a.a[n + j]),
            x = at(1),
            z = at(2);
          let g = this.guests.get(id);
          if (!g) {
            g = {
              rider: new Rider(who.bike, { partner: who, name: who.name }).addTo(this.scene),
              loc: loc0(p.s),
              up: 0,
              seen: true,
            };
            this.guests.set(id, g);
          }
          g.seen = true;
          this.track.locate(x, z, p.s, g.loc);
          const yaw = at(4),
            on = this.riders.seat(x, z, yaw, g.loc),
            ground = this.track.height(g.loc.s, g.loc.d),
            paper = a.a[n + 7];
          g.rider.pose(
            {
              x,
              y: Math.max(ground, on.up) + at(3),
              z,
              ground,
              yaw,
              lean: at(5),
              pitch: on.pitch,
              flags: 0,
              speed: at(6),
              steer: 0,
              time: t,
              s: g.loc.s,
            },
            dt,
          );
          g.up += ((paper ? 1 : 0) - g.up) * (1 - Math.exp(-dt * 7));
          if (paper || g.up < 0.02)
            g.rider.offer(
              paper ? { good: !!((paper - 1) & 1), side: (paper - 1) & 2 ? 1 : -1, terms: (paper - 1) >> 2 } : null,
              g.up,
            );
          else g.rider.offer(null, 0);
          g.rider.visible = Math.hypot(x - this.cam.position.x, z - this.cam.position.z) > 1.15;
        }
    }
    for (const g of this.guests.values()) if (!g.seen) g.rider.visible = false;
  }
  /** Riding in a match, where it counts. */
  private get matched() {
    return !!this.room && !this.warming && (this.state === 'race' || this.state === 'coast');
  }
  /** Seconds your ride is behind the clock of the match. */
  private get late() {
    return (Date.now() - this.goAt) / 1000 - this.sim.t - this.acc;
  }
  /** The tab is hidden, so nothing is drawn, but the match goes on: hands off the bars, and whatever is in the way is in the way. */
  private unseen() {
    if (!this.room || this.warming) return;
    if (this.state === 'count' && Date.now() >= this.goAt) this.set('race');
    if (this.matched && this.late > 0.05) this.unattended(this.late);
  }
  private unattended(sec: number) {
    this.sound.unheard(() => {
      for (let n = Math.floor(sec / TICK); n > 0 && this.matched; n--) {
        this.advance(this.state === 'race' ? { steer: 0, tuck: false, brake: false } : null);
        if (this.state === 'coast' && (this.coast -= TICK) <= 0) this.beginReplay();
      }
    });
    this.acc = 0;
    if (sec < 1) return;
    this.you.clear();
    if (this.matched) this.chase.snap(this.target());
    this.lens.cut();
  }
  private ride(dt: number) {
    const yc = this.world.yc;
    if (yc && yc.thin < 1) yc.thin = Math.min(1, yc.thin + dt * 0.4); // the fog rolls in as you drop in
    const s = this.sim;
    this.acc += dt;
    const inp = this.state === 'race' ? (this.auto ? this.pilot(s) : this.ctl.read(dt, s)) : null;
    if (this.ctl.takeHop()) this.hop = true;
    while (this.acc >= TICK) {
      this.acc -= TICK;
      this.advance(inp);
    }
    if (s.loc.s > this.bubble && this.state === 'race') this.burst();
    // With friends there are no partners on the road, but somebody has to ask the questions.
    this.guidance.quiz(
      s,
      this.state,
      this.seed,
      this.renderer,
      this.room && this.pair ? this.pair.map((who) => ({ who })) : this.mates,
    );
    const S = this.track.course.startups;
    if (this.room && s.papers.length && !s.crash && this.state === 'race') ui.own(s.own);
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
      if (this.room && t.crash) s.body = l.s;
    }
    this.poseMates(dt, t);
    for (const r of [this.you, ...this.mates.map((m) => m.rider)]) r.duck(this.cam.position);
    const time = s.t + this.acc;
    for (const r of this.rivals) this.riders.poseGhost(r, time, dt, t);
    this.riders.movePeers(this.peers, this.state, time, dt, this.matched && this.state === 'race' ? s : null);
    this.strike(time);
    this.verdict();
    this.world.yc!.tossed = this.you.tossed;
    this.chase.update(t, dt);
    this.glance(t);
    this.flyer(s.loc, s.air ? s.y - this.track.height(s.loc.s, s.loc.d) : 0, s.v);
    this.world.update(t.s, time);
    if (this.snow.o.visible) this.powder(dt);
    this.fx.update(dt, this.cam, t.travel, s.v, s.boost, true);
    this.sound.update(s.v, {
      brick: this.track.isCrooked(s.loc.s),
      air: s.air,
      scrub: s.braking && s.v > 3 ? 0.25 : 0,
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
      gap = main && time > 1.5 ? this.riders.gap(main, s.loc.s, time) : null,
      L = this.track.finish - this.track.start,
      at = (x: number) => Math.max(0, (x - this.track.start) / L);
    if (this.state === 'race') {
      ui.hud(time, s.v * MPH, this.matched ? undefined : gap);
      if (this.matched && s.tick % 12 < 2) this.rivalry();
      ui.chain(Math.max(0, s.chainT / 4.5), s.score, s.chain);
      this.guidance.hint(s, this.pack, this.after, this.ctl.touch);
      this.forecast(s);
      const wrong = this.track.moving.find((c) => c.wrong),
        off = wrong ? this.track.carAt(wrong, s.t) - s.loc.s : -1;
      if (off > 20 && off < 75 && this.honked !== wrong) {
        this.honked = wrong;
        ui.pop('Wrong-way Dasher!');
        this.sound.beep();
      }
    }
    this.legs(t);
    if (s.tick % 6 < 2)
      ui.dots([
        ...(this.room ? [] : this.mates).map((m) => ({ color: m.who.bike, at: at(m.sim.loc.s) })),
        ...this.rivals.filter((r) => !r.hidden).map((r) => ({ color: r.color, at: at(r.loc.s) })),
        ...[...this.peers.values()].map((p) => ({ color: p.color, at: at(p.s) })),
        { color: this.myColor, at: at(s.loc.s) },
      ]);
    if (this.mail && (this.state === 'coast' || this.room) && this.mail.at > 0 && (this.mail.at -= dt) <= 0) {
      this.sound.mail();
      ui.ping(this.mail.who.name, this.mail.letter, portrait(this.renderer, this.mail.who, this.mail.letter.mood));
    }
    if (this.state === 'coast' && (this.coast -= dt) <= 0) this.beginReplay();
  }
  /** What the storm has announced already on this ride. */
  private told = new Set<object>();
  /** Fair warning, once each: the word for it as it comes into view, and spray off a wet road. */
  private forecast(s: Sim) {
    const W = this.track.course.storm;
    if (!W) return;
    const say = (q: object, at: number, from: number, word: string) => {
      const gap = at - s.loc.s;
      if (gap < 3 || gap > from || this.told.has(q)) return false;
      this.told.add(q);
      ui.pop(word);
      return true;
    };
    for (const f of W.floods) say(f, f.s, 62, 'Liquidity event!');
    for (const g of W.gusts) if (say(g, g.s, 16, 'Headwinds!')) this.sound.whoosh();
    if (W.rain && !s.air && !s.crash && s.v > 7 && s.tick % 6 < 2 && s.loc.s < this.track.course.startups!.hall[0]) {
      const c = Math.cos(s.travel),
        z = Math.sin(s.travel);
      this.fx.puff(s.x - c * 0.6, s.y + 0.02, s.z - z * 0.6, 1, c * s.v * 0.5, z * s.v * 0.5, 0.34);
    }
  }
  /** Something in the storm goes off, on your ride, in the film of it or on a friend's. */
  private bang(e: Bang, at: THREE.Vector3) {
    const near = Math.max(0, 1 - at.distanceTo(this.cam.position) / 70),
      race = this.state === 'race';
    if (e === 'fall') {
      if (race) ui.pop('Asteroid!');
      this.sound.falling(METEOR.fall);
    } else if (e === 'land') {
      this.sound.boom();
      this.chase.bump(0.35 + 0.75 * near);
      this.fx.burst('crash', at.x, at.y + 0.3, at.z, 26);
      this.fx.burst('sparks', at.x, at.y + 0.5, at.z, 22);
      if (race) navigator.vibrate?.(60);
    } else if (e === 'open') {
      if (race) ui.pop('Disruption!');
      this.sound.rumble();
      this.chase.bump(1);
      this.fx.puff(at.x, at.y + 0.2, at.z, 9, 0, 0, 1.6);
    } else if (e === 'thunder') this.sound.thunder(race ? 0.8 : 0.4);
  }
  /** The one that has already made itself heard. */
  private honked?: MovingCar;
  private get myColor() {
    const st = this.room?.state;
    return st?.players.find((p) => p.id === st.you)?.color ?? YOU;
  }
  private get hosting() {
    const st = this.room?.state;
    return (
      !!st && st.phase === 'lobby' && st.host === st.you && st.players.filter((p) => !p.away).length >= MIN_PLAYERS
    );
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
    ui.rate = PAYS[this.mode];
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
  private demo = 0;
  private best = { t: 0, pts: 0 };
  private tally!: Tally;
  private tasks: Task[] = [];
  /** Tick off what the ride has just done, and pay for it. */
  private award() {
    const s = this.sim,
      now = goals.check(this.level, this.tasks, this.tally);
    for (const q of now) {
      const had = ui.value(s.score);
      s.score += BONUS;
      q.paid = ui.value(s.score) - had;
    }
    if (now.length) this.sound.cash();
    ui.tasks(this.tasks);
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
    let told = false;
    for (const e of s.events) {
      if (e === 'crash' && !this.lost && this.state === 'race') {
        if (this.room) this.stumble();
        else this.lose(this.mates[s.felledBy] ?? null);
      }
      if (e === 'crash') {
        const why = this.lost?.why ?? this.blame(null);
        if (!this.room) this.slow = this.lost?.rider ? 1.5 : 1;
        this.airborne = true;
        const impact = s.impact,
          speed = impact?.speed || this.was.v,
          force = Math.min(1, speed / 15);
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
        if (this.track.isCrooked(s.loc.s)) this.fx.burst('leaves', s.x, s.y + 0.5, s.z, 18, vx, vz);
        if (this.lost || this.state === 'race')
          ui.pop(
            this.lost?.rider
              ? `You ran over ${first(this.lost.who)}!`
              : this.room && why === 'friend'
                ? `${this.peers.get(s.felledBy)?.name ?? 'Your friend'} pushed you off!`
                : fall(why).pop,
          );
        if (why === 'dasher') {
          this.fx.burst('lunch', s.x + Math.cos(s.travel), s.y + 1, s.z + Math.sin(s.travel), 34, vx * 0.6, vz * 0.6);
          this.world.yc?.knock(s.hitId - 1000, s.t);
        } else if (why === 'bear' || why === 'bull') this.world.yc?.knock(s.hitId - 1000, s.t);
        else if (why === 'cart') {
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
        } else if (why === 'answer' || why === 'terms') this.fx.burst('paper', s.x, s.y + 1.2, s.z, 40, vx, vz);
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
        this.guidance.jumped();
      } else if (e === 'rested' || e === 'tired') {
        if (this.state !== 'race') continue;
        ui.nudge(e);
        this.sound[e]();
      } else if (e === 'knock') {
        if (s.tick - this.live > 9) {
          this.live = s.tick;
          this.tally.bumps++;
          this.sound.bump();
          this.chase.bump(0.6);
          this.you.jolt(s.t, 0.9);
          navigator.vibrate?.(40);
        }
      } else if (e === 'splash') {
        this.sound.splash();
        this.chase.bump(0.55);
        this.fx.puff(s.x, s.y + 0.3, s.z, 12, vx * 0.8, vz * 0.8, 1.3);
        if (this.state === 'race') ui.pop('Under water!');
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
      } else if (e === 'style') {
        if (told) continue; // two in one tick are both in the list already
        told = true;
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
            !this.matched || !this.peers.size ? '' : s.behind > LEVEL_WITH ? `${s.behind.toFixed(1)} s late` : 'first',
          );
          this.sound.style(q.chain, q.pts >= 400);
        }
        if (this.tasks.length) this.award();
      } else if (e === 'land') {
        this.sound.land(s.events.includes('soft') ? 0.23 : Math.min(1, 0.32 + this.was.airTime * 0.68));
        this.chase.bump(0.6);
        this.fx.puff(s.x, s.y, s.z, 6, vx, vz, 1.15);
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
        this.guidance.gradedUntil = s.t + (a.ok ? 0.45 : 0.75); // just long enough to see how it went
        this.world.yc?.quiz?.passed.push({ ...a, t: s.t });
        const m = this.mates[a.gate % 2];
        if (e === 'right') {
          this.sound.right();
          this.fx.burst('paper', s.x, s.y + 1.4, s.z, 14, vx, vz);
          if (s.answers.filter((q) => q.ok).length > 1) this.guidance.learn('answer');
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
        this.guidance.learn('mute');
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
          if (s.papers.filter((q) => q.good).length > 1) this.guidance.learn('terms');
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
        this.sound.jumpBell(s.v);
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
  /** How fast time runs while the first ramps are being explained. */
  private pace = 1;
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
  /** What you hit, in the words of the letters. */
  private blame(m: Mate | null): Crash {
    const s = this.sim,
      T = this.track.course,
      l = s.loc.s;
    if (m) return 'partner';
    if (s.why !== 'wall') return s.why || 'landing';
    if (l > T.startups!.hall[0]) return 'office';
    return T.tight.some((q) => l > q.a && l < q.b) ? 'railing' : 'wall';
  }
  /** You fell off among friends: it costs money and about three seconds, and a partner writes to you on the way. */
  private stumble() {
    const s = this.sim,
      why = this.blame(null),
      before = ui.value(this.was.score);
    this.sound.sad();
    this.you.stay = false;
    ui.quiz(null);
    if (this.warming) return;
    const cost = before - ui.value(s.score);
    if (cost > 0) ui.loss(cost);
    const who = (this.pair ??= draw())[s.crashes % 2],
      f = fall(why);
    // A portrait takes a moment to draw, which is not to be had in the middle of a ride.
    if (pictured(who, f.mood))
      this.mail = {
        at: 1.2, // once you have seen what it cost
        letter: rejection(me.name, why, { value: before, mph: Math.max(5, Math.round(this.was.v * MPH)) }),
        who,
      };
  }
  /** You fell off: no time, no leaderboard, and an email from a partner who saw it, or from the one you hit. */
  private lose(m: Mate | null) {
    const s = this.sim,
      l = s.loc.s,
      why = this.blame(m);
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
    this.state = 'coast';
    ui.state('coast');
    ui.hint('');
    ui.crew([]);
    this.coast = m ? 2.3 : 1.9;
    this.you.stay = true;
    this.run = { time: s.t, frames: this.rec.frames };
    this.sound.sad();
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
        mph: Math.max(5, Math.round(this.was.v * MPH)),
      }),
      who,
    );
    ui.goals(this.tasks);
    ui.text('stats', '');
    ui.to(me.name);
    $('share').hidden = true;
    this.prepare();
    $('again').textContent = 'Reapply now';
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
      time = Math.round(s.finished * 1000) / 1000; // as ghosts keep it, so that every place shows the same hundredth
    this.state = 'coast';
    ui.state('coast');
    ui.hud(time, s.v * MPH, null);
    ui.hint('');
    this.coast = 2;
    this.sound.cheer();
    this.fx.burst('confetti', s.x, s.y + 2.5, s.z, 60, 0, 0);
    this.chase.bump(0.4);
    if (this.room) return this.arrive(time);
    const g: Ghost = (this.run = { time, frames: this.rec.frames.slice(0, Math.max(2, Math.round(time * GHOST_HZ))) }),
      B = board(this.level, this.mode),
      old = me.best(B),
      pb = !old || time < old.time,
      main = this.rivals.find((r) => r.main),
      beat = main && time < main.ghost.time;
    if (pb) me.saveBest(B, g);
    const value = worth(s.score) * ui.rate,
      top = goals.top(this.level, this.mode),
      rich = goals.worth(B, value, top ? worth(top) : 0);
    ui.mark({
      time: this.fast(time, old?.time ?? 0, this.lead),
      worth: this.rich(value, rich),
    });
    ui.pop(
      beat
        ? `You beat ${main!.name.replace(' (bot)', '')}!`
        : pb && old
          ? 'New best!'
          : rich && value > rich
            ? 'Best valuation yet!'
            : 'Finish!',
    );
    Object.assign(this.tally, { time, score: s.score, value, top: s.topSpeed, own: s.own });
    goals.score(this.level, this.mode, s.score);
    let gold = false;
    if (!this.auto) {
      me.finish(this.level, this.mode);
      gold = !me.gold && me.did('hard').length === LEVELS.length;
      if (gold) me.earn();
    }
    const base = `Top speed ${Math.round(s.topSpeed * MPH)} mph`;
    ui.goals(this.tasks);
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
          mode: this.mode,
          gold,
          good: s.papers.filter((q) => q.good).length,
          bad: s.papers.filter((q) => !q.good).length,
        }),
        (this.level === 4 ? undefined : kind?.who) ?? (this.pair ??= draw())[0],
      );
    }
    // Been all the way: the next one may as well be harder.
    if (this.level === LEVELS.length && me.done) this.choose('hard');
    if (gold) ui.toast('All five levels on Hard. The gold bike is yours', 6000);
    ui.to(me.name);
    this.filming();
    $('share').hidden = false;
    $('again').textContent = 'Ride again';
    this.prepare();
    this.posting = net
      .post(B, g, value)
      .then((p) => {
        if (this.run !== g) return;
        this.posted = p;
        const rank = `Rank\u00a0${p.rank}\u00a0of\u00a0${p.total}`;
        ui.text('stats', `${rank}. ${base}`);
        if (p.rank > 1)
          void net
            .board(B, p.best)
            .then(async (b) => {
              if (this.run !== g || !b.next) return;
              // Somebody just out of reach is the best reason to go again.
              ui.text(
                'stats',
                `${rank}, ${p.best - b.next.ms < 10 ? 'a hair' : `${((p.best - b.next.ms) / 1000).toFixed(2)} s`} behind ${b.next.name}`,
              );
              if (!this.challenge && !this.chosen && beat) this.chosen = await net.ghost(b.next.id);
            })
            .catch(() => {});
      })
      .catch(() => {
        if (this.run === g) ui.text('stats', `${base}. Leaderboard offline`);
      });
  }
  /** How this time compares: with the friend whose ghost you raced, else with your own best before it (0: none). */
  private fast(time: number, old: number, lead: Challenge | null): Feat {
    const d = lead ? time - lead.ghost.time : 0;
    return {
      v: time,
      best: !!old && time < old,
      note: lead
        ? Math.abs(d) < 0.005
          ? `Dead heat with ${lead.name}`
          : d < 0
            ? `You beat ${lead.name} by ${(-d).toFixed(2)} s`
            : `${lead.name} got you by ${d.toFixed(2)} s`
        : !old
          ? 'Your time to beat'
          : time < old
            ? `${Math.max(0.01, old - time).toFixed(2)} s faster than before`
            : `${(time - old).toFixed(2)} s off your best`,
    };
  }
  private rich(v: number, old: number): Feat {
    return {
      v,
      best: !!old && v > old,
      note: !old ? 'Your valuation to beat' : v > old ? `Up from ${money(old)}` : `Your best is ${money(old)}`,
    };
  }
  private get invitation() {
    return `Beat ${me.name}’s ${clock(this.run!.time, false)} ${LEVEL[this.level].where}${this.how}`;
  }
  /** The menu for sending your ghost to a friend. */
  private shareRun() {
    if (!this.run || this.lost) return;
    const run = this.run;
    ui.text(
      'duelLine',
      `They ride against your ghost ${this.level === 1 ? 'down 20th Street' : `on level ${this.level}, ${LEVEL[this.level].name}`}${this.how && `,${this.how}`}. Can they beat this?`,
    );
    ui.text('duelTime', clock(run.time));
    ui.text('duelWorth', money(this.tally.value));
    $<HTMLInputElement>('duelName').value = me.name;
    $('duelShare').hidden = !canShare();
    this.said('');
    this.picture();
    $<HTMLInputElement>('duelLink').value = '';
    $<HTMLInputElement>('duelLink').placeholder = 'Making your link';
    $<HTMLButtonElement>('duelCopy').disabled = true;
    $<HTMLDialogElement>('duel').showModal();
    // The short link needs the leaderboard. Without it the link carries the whole ride.
    void Promise.race([this.posting, new Promise((r) => setTimeout(r, 3000))]).then(() => {
      if (this.run !== run) return;
      this.link();
      this.picture();
      $<HTMLButtonElement>('duelCopy').disabled = false;
      if ($<HTMLDialogElement>('duel').open && document.activeElement?.id !== 'duelName') $('duelCopy').focus();
    });
  }
  private link() {
    if (this.run) $<HTMLInputElement>('duelLink').value = challengeLink(this.level, this.mode, this.posted, this.run);
  }
  /** What the friend will see in their chat. Until it is there, or without the leaderboard, the bare numbers. */
  private picture() {
    const e = $<HTMLImageElement>('duelPic'),
      src = this.posted ? cardOf(this.posted, me.name) : '';
    if (src && e.getAttribute('src') === src) return;
    e.classList.remove('on');
    if (src) e.src = src;
    else e.removeAttribute('src');
  }
  /** What the copy button has to say for itself. */
  private said(line: string) {
    ui.text('duelSaid', line);
    ui.text('duelCopy', line ? 'Copied' : 'Copy');
    $('duelCopy').classList.toggle('ok', !!line);
  }
  private rename(name: string) {
    me.name = name;
    ui.to(me.name);
    if (this.posted)
      net
        .rename(this.posted, me.name)
        .then(() => this.picture()) // it is drawn with the name the server knows
        .catch(() => ui.toast('Could not update the name on the leaderboard.'));
  }
  private async shareClip() {
    const f = this.clip.file;
    if (!f || !this.run) return;
    const url = this.lost ? location.origin : challengeLink(this.level, this.mode, this.posted, this.run),
      text = this.lost
        ? `I ${this.lost.rider ? `ran over a cartoon ${this.lost.who.name}` : fall(this.lost.why).own} on the way to Y Combinator. Your turn: ${url}`
        : `${clock(this.run.time)} ${LEVEL[this.level].where}${this.how}. Beat my ghost: ${url}`;
    await shareVideo(this.ctl.touch, f, text);
  }
  /** Over the line, with friends. A ride without a fall also counts as your own best, and for the leaderboard. */
  private arrive(time: number) {
    const s = this.sim,
      g: Ghost = (this.run = { time, frames: this.rec.frames.slice(0, Math.max(2, Math.round(time * GHOST_HZ))) });
    Object.assign(this.tally, { time, score: s.score, value: ui.value(s.score), top: s.topSpeed, own: s.own });
    if (this.warming) return ui.pop('Nicely warmed up');
    this.done = { k: 'fin', t: time, p: s.score, f: s.crashes, at: performance.now() };
    this.report();
    const ahead = this.room!.state!.players.filter((p) => p.fin && p.id !== this.room!.state!.you).length;
    ui.pop(['First one down!', 'Second down', 'Third down'][ahead] ?? 'You made it');
    this.pb = s.crashes || this.mode !== 'medium' ? 0 : (me.best(board(this.level))?.time ?? 0);
    if (s.crashes || this.auto) return;
    if (this.mode !== 'medium') return void me.unlock(this.level + 1); // times only compare on the same street
    if (!this.pb || time < this.pb) me.saveBest(board(this.level), g);
    me.unlock(this.level + 1);
    void net.post(board(this.level), g).catch(() => {});
  }
  /** Your best time before this ride, or 0. */
  private pb = 0;
  private before = 0;
  /** Your own numbers in a match: how far behind the first one, and what the level has brought in. */
  private feat(s: RoomState) {
    const you = s.players.find((p) => p.id === s.you),
      first = s.players.find((p) => p.place === 0);
    if (s.phase === 'final' && you && !this.before)
      this.before = goals.worth(this.mode === 'medium' ? 'match' : `match-${this.mode}`, this.sum(you.total)) || -1;
    if (!you || !this.run || this.state !== 'replay') return ui.mark(null);
    const total = this.sum(you.total),
      t = this.done ? this.fast(this.run.time, this.pb, null) : null;
    if (!t || !this.done) return ui.mark(null); // ran out of time
    ui.mark({
      time: {
        ...t,
        note:
          first && first.id !== s.you && you.fin
            ? `${Math.max(0.01, you.fin - first.fin).toFixed(2)} s behind ${first.name}`
            : t.best
              ? t.note
              : 'First down',
      },
      worth: {
        v: total,
        best: false,
        note: `Up ${money(total - this.sum(you.base))} on this level`,
      },
    });
  }
  /** Tell the server how it went, again if the line was down the first time. */
  private report() {
    if (!this.done) return;
    const { at, ...m } = this.done;
    this.room?.send({ ...m, w: Math.round((performance.now() - at) / 1000) });
  }
  // ---------- the winner rings the bell ----------
  private podium: Podium | null = null;
  /** Seconds since it began. */
  private staged = 0;
  /** The match is over: everybody on one stage, and whoever won gets the bell. */
  private crown(s: RoomState) {
    const p = (this.podium ??= this.build()),
      top = Math.max(...s.players.map((q) => q.total));
    this.staged = 0;
    this.storm.clear(); // the sky clears for the ceremony
    this.sound.rain(0);
    this.sound.endPodium();
    void this.sound.preparePodium();
    // Freeze the traffic and pedestrians in the background for the whole ceremony.
    this.world.update(p.s, 0);
    this.fx.clear();
    this.chase.bump(0);
    for (const r of [this.you, ...this.mates.map((m) => m.rider), ...[...this.peers.values()].map((q) => q.rider)])
      r.visible = false;
    p.show(
      [...s.players]
        .sort((a, b) => b.total - a.total || a.id - b.id)
        .map((q) => ({
          id: q.id,
          name: q.name,
          color: q.color,
          worth: this.sum(q.total),
          won: q.total === top,
        })),
    );
    this.set('stage');
    this.lens.cut();
    this.standings();
  }
  private build() {
    void this.sound.preparePodium();
    const p = new Podium(this.track);
    this.scene.add(p.root);
    return p;
  }
  private celebrate(dt: number) {
    const p = this.podium!,
      was = this.staged,
      t = (this.staged += dt),
      past = (at: number) => was < at && t >= at,
      calm = this.chase.calm;
    if (BEEPS.some(past)) this.sound.podiumTick();
    for (const hit of strikes) if (past(hit.at)) this.sound.podiumStrike(hit.speed, hit === strikes[0]);
    if (past(RING)) {
      ui.rung();
      navigator.vibrate?.(45);
    }
    if (past(RING + 4) && this.room?.state?.players.find((q) => q.id === this.room!.state!.you)?.gold && !me.gold) {
      me.earn();
      this.paintYou();
      this.you.visible = false;
      ui.toast('All five levels on Hard. The gold bike is yours', 6000);
    }
    this.keep();
    this.world.yc?.ipo?.salute(calm ? -1 : t - RING);
    p.update(t, calm, this.cam.aspect < 1);
    p.shoot(this.cam, t, calm, this.panel('stage'));
    for (const q of this.peers.values()) q.rider.visible = false;
    this.fx.update(dt, this.cam, 0, 0, 0, false);
    this.sound.update(0, { brick: false, air: false, scrub: 0, tuck: false });
  }
  private beginReplay() {
    if (this.warming) return this.lobby();
    if (this.room && !this.aside && this.watch()) return;
    if (this.room?.state?.phase === 'final') return this.crown(this.room.state);
    this.mine?.();
    this.mine = null;
    this.shots = planReplay(this.track, this.rec.frames, {
      duration: this.run!.time,
      lost: !!this.lost,
      frontWheelLoose: !!this.you.wreck?.off.front,
      bell: this.world.yc?.ipo?.rang ?? -1,
      stage: this.demo,
      best: this.best,
      closeCalls: this.near,
    });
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
    if (this.room) this.standings();
    else if (!this.clip.start(this.sound.tap()?.stream ?? null, innerWidth < innerHeight)) {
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
    const on = this.riders.seat(f.x, f.z, f.yaw, this.replayLoc);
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
    for (const r of this.rivals) this.riders.poseGhost(r, t, sd, f);
    this.props?.update(t, [], false);
    this.papers(t);
    for (const m of this.mates)
      if (m.tape) {
        this.riders.poseGhost(m.tape, t, sd);
        if (Math.hypot(m.tape.frame.x - this.cam.position.x, m.tape.frame.z - this.cam.position.z) < 1.3)
          m.rider.visible = false;
      }
    this.riders.movePeers(this.peers, this.state, t, sd);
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
      scrub: 0,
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

  // ---------- a match with friends ----------
  private join(code: string) {
    this.room?.leave();
    const r = (this.room = new Room(code));
    document.body.classList.add('live');
    history.replaceState(null, '', `/?room=${code}`);
    r.onGone = (why) => {
      if (this.room !== r) return;
      this.leave();
      ui.toast(why, 4000);
    };
    r.onLine = (up) => ui.toast(up ? 'You are back' : 'Connection lost. Getting you back in', up ? 1600 : 25_000);
    let was: RoomState | null = null;
    r.onState = (s) => {
      const old = was;
      was = s;
      this.play(s.mode);
      this.seats(s, old);
      this.paintYou();
      this.follow(s, old);
      this.standings();
    };
    r.onCount = ({ ms, lane, of, level, mode, seed, base }) => {
      this.play(mode);
      this.warming = this.aside = false;
      this.before = 0;
      this.done = null;
      this.lane = slot(lane, of);
      this.level = level;
      this.street(seed);
      ui.stake(base, level);
      this.reset(false, true);
      this.brief();
      for (const p of this.peers.values()) this.line(p);
      this.goAt = Date.now() + ms;
      this.lastBeep = 9;
      this.chase.snap(this.target());
      this.set('count');
      this.guidance.tip(level, this.ctl.touch);
      this.standings();
    };
    r.onPush = (from, a) => {
      if (this.matched && this.state === 'race' && this.shoves.length < 8) this.shoves.push({ from, a });
    };
    r.onPos = (m, suits) => {
      const now = performance.now() / 1000;
      for (const [id, a] of Object.entries(m)) {
        const p = this.peers.get(Number(id));
        if (!p || a[0] === p.buf.at(-1)?.[0]) continue;
        if (a[0] < (p.buf.at(-1)?.[0] ?? 0)) this.line(p);
        // The freshest news sets their clock. It may drift back a little, for when the line gets slower.
        const off = a[0] - now;
        p.off = p.off === null || Math.abs(off - p.off) > 0.6 ? off : Math.max(off, p.off - 0.003);
        // Down, right after you leaned on them.
        if (this.matched && (a[10] ?? 0) > (p.buf.at(-1)?.[10] ?? 0) && this.sim.t - p.shoved < 2) {
          p.shoved = -9;
          ui.pop(`You pushed ${p.name} off!`);
          this.sound.cheer();
        }
        p.buf.push(a);
        if (suits[id]) {
          p.suits.push({ t: a[0], a: suits[id] });
          if (p.suits.length > 30) p.suits.shift();
        }
        if (p.buf.length > 2400) p.buf.shift();
        p.heard = now;
        this.track.locate(a[1], a[2], p.at.s, p.at);
        const on = this.track.at(p.at.s);
        if (Math.hypot(on.x - a[1], on.z - a[2]) > 14) p.at = this.track.locateGlobal(a[1], a[2]);
        p.cuts.add(p.at.s, a[0]);
      }
      if (document.hidden) this.unseen(); // a hidden page gets few turns of its own; the news of the others wakes it more often
    };
    this.lobby();
  }
  /** Back to the start line, as far as we know. */
  private line(p: Peer) {
    p.buf = [];
    p.off = null;
    Object.assign(p, this.fromLine());
  }
  private fromLine() {
    const s = this.track.start;
    return {
      loc: loc0(s),
      at: loc0(s),
      s,
      cuts: new Splits(s),
      heard: 0,
      led: false,
      passed: false,
      view: null,
      time: 0,
      now: null,
      clock: null,
      lead: 0,
      drawn: null,
      slip: { x: 0, y: 0, z: 0 },
      rise: null,
      live: null,
      touched: -9,
      shoved: -9,
      suits: [],
    };
  }
  /** Lay out the street of a match. Bubbles and down rounds change what a dollar is worth, which would decide it. Weather and traffic may. */
  private street(seed: number) {
    const n = newsOf(seed);
    this.lay(n === 'ai' || n === 'down' ? '' : n, seed);
  }
  /** Who was here first, and how long ago: that is what everything on the road pays by. */
  private rank() {
    const s = this.sim,
      l = s.loc.s,
      now = performance.now() / 1000;
    this.cuts.add(l, s.t);
    let first = Infinity;
    for (const p of this.peers.values()) {
      const at = p.cuts.when(l);
      if (at !== null) {
        first = Math.min(first, at);
        if (s.t - at > 0.7) p.led = true;
      } else if (
        p.led &&
        !p.passed &&
        !s.crash &&
        now - p.heard < 1 && // not just silent
        l > p.cuts.s + s.v * 0.25 // their news is a moment old
      ) {
        p.passed = true;
        s.overtook(p.name);
      }
    }
    s.behind = Math.max(0, s.t - first);
  }
  /** Under the clock: the friend right ahead of you, or if there is none the one on your heels. */
  private rivalry() {
    const s = this.sim;
    let gap = Infinity,
      ahead = false,
      who = '';
    for (const p of this.peers.values()) {
      if (!p.heard) continue;
      const at = p.cuts.when(s.loc.s),
        mine = at === null ? this.cuts.when(p.cuts.s) : null,
        d = at !== null ? s.t - at : mine !== null ? s.t - mine : Infinity;
      if (d === Infinity || (ahead && at === null) || (ahead === (at !== null) && d >= gap)) continue;
      gap = Math.max(0, d);
      ahead = at !== null;
      who = p.name;
    }
    ui.rival(s.t > 2 && who ? { who, gap, ahead } : null);
  }
  /** Who has come, who has gone, and who is called what. */
  private seats(s: RoomState, old: RoomState | null) {
    const on = s.players.filter((p) => s.phase !== 'race' || p.racing);
    on.forEach((p, i) => {
      const lane = slot(i, on.length);
      if (p.id !== s.you || this.state !== 'lobby' || lane === this.lane) return;
      this.lane = lane;
      if (s.phase !== 'lobby') return;
      this.sim = new Sim(this.track, lane); // move over for whoever has come
      this.keep();
    });
    for (const p of s.players) {
      if (p.id === s.you) continue;
      const at = slot(Math.max(0, on.indexOf(p)), on.length);
      let q = this.peers.get(p.id);
      if (!q) {
        q = {
          rider: new Rider(p.color, { name: p.name, friend: true, gold: p.gold }).addTo(this.scene),
          name: p.name,
          color: p.color,
          gold: p.gold,
          buf: [],
          off: null,
          slot: at,
          ...this.fromLine(),
        };
        this.peers.set(p.id, q);
        if (old) {
          if (s.phase !== 'lobby') ui.toast(`${p.name} joined`); // in the room, the list says so
          this.sound.bell();
        }
      }
      q.slot = at;
      if (p.gold && !q.gold) {
        q.gold = true;
        q.rider.remove();
        q.rider = new Rider(p.color, { name: p.name, friend: true, gold: true }).addTo(this.scene);
      }
      if (q.name !== p.name) {
        q.name = p.name;
        q.rider.setName(p.name, p.color);
      }
    }
    for (const [id, p] of this.peers)
      if (!s.players.some((x) => x.id === id)) {
        p.rider.remove();
        this.peers.delete(id);
        ui.toast(`${p.name} left`);
      }
  }
  /** Do what the match does next. */
  private follow(s: RoomState, old: RoomState | null) {
    const mine = s.players.find((p) => p.id === s.you),
      riding = !this.warming && (this.state === 'race' || this.state === 'count');
    if (s.phase === 'race') {
      if (mine?.racing && !mine.fin && !mine.out) {
        if (this.done)
          this.report(); // it got lost on the way
        else if (!riding) this.room?.send({ k: 'quit' }); // the page was loaded again: this level is gone, the match is not
      }
      const first = s.players.find((p) => p.place === 0);
      if (riding && first && first.id !== s.you && !old?.players.some((p) => p.fin))
        ui.toast(`${first.name} is down. You have a minute`, 3400);
      if (this.warming) this.lobby(); // started without you: you were off the line
    } else if (s.phase === 'lobby') {
      if (this.state !== 'lobby' && !this.warming) this.lobby();
    } else if (riding && !this.done) {
      ui.pop('Time’s up');
      this.run = { time: Math.max(1, this.sim.t), frames: this.rec.frames };
      this.coast = 0.9;
      this.state = 'coast';
      ui.state('coast');
    }
    if (this.state === 'ready' || this.state === 'loading') this.lobby();
    // Come in half-way, or back after a reload: get this street ready and look on.
    if (s.phase === 'race' && this.state === 'lobby' && this.level !== s.level && old?.level !== s.level)
      this.ahead(s.level);
    // The last one is down while you look at your own ride again.
    if (s.phase === 'final' && old?.phase === 'race' && this.state === 'replay') this.crown(s);
    // Build the next street while everybody looks at the standings.
    if (s.phase !== old?.phase && (s.phase === 'break' || s.phase === 'final')) this.ahead(nextLevel(s.level) ?? 1);
  }
  /** Get a level ready, and two partners to write to whoever falls in it. */
  private ahead(l: Level) {
    const yc = this.world.yc!,
      up = (t: THREE.Texture) => {
        this.renderer.initTexture(t);
      };
    this.more = [
      () => yc.raise(l),
      () => {
        if (l === 5) {
          this.expose(true);
          this.podium ??= this.build();
        }
      },
      () => {
        this.more.push(...yc.pictures(l).map((t) => () => up(t)));
      },
    ];
    const p = (this.pair = draw(Math.random, this.pair ?? []));
    this.later = p.flatMap((w) =>
      (['happy', 'angry', 'meh'] as const).map((m) => () => {
        void portrait(this.renderer, w, m);
      }),
    );
    if (l !== 4) return;
    this.suits = null;
    this.later.unshift(...this.scout());
  }
  /** The big button, whatever it says right now. */
  private press() {
    const s = this.room?.state;
    if (!s || (this.state === 'stage' && this.staged < RING + 0.7)) return; // still looking up at the bell
    if (s.phase === 'lobby') {
      if (this.hosting) this.room!.send({ k: 'go' });
      else if (s.players.length < MIN_PLAYERS && this.state === 'lobby') this.invite();
    } else if (s.phase === 'final' && s.players.length < MIN_PLAYERS) this.invite();
    else this.room!.send({ k: 'ready' });
  }
  private invite() {
    void shareLink(
      this.ctl.touch,
      `${location.origin}/?room=${this.room?.state?.code ?? ''}`,
      PLACE.race,
      'Invite link copied. Send it to your friends',
    );
  }
  /** Ride about until the others are here. */
  private warmUp() {
    if (this.room?.state?.phase !== 'lobby') return;
    this.warming = true;
    this.reset();
    this.chase.snap(this.target());
    this.sound.bell();
    this.set('race');
    this.standings();
  }
  private leaving = 0;
  /** Escape, or the button for it. */
  private back() {
    if (!this.room) return this.toTitle();
    if (this.warming) return this.lobby();
    if (this.state === 'watch') return this.table();
    if (this.state === 'lobby') return this.leave();
    // Nobody should walk out on their friends by accident.
    if (performance.now() - this.leaving < 3000) return this.leave();
    this.leaving = performance.now();
    ui.toast(this.ctl.touch ? 'Tap again to leave the match' : 'Press Esc again to leave the match', 3000);
  }
  /** Friends still on the road, the one furthest down first. */
  private get out() {
    const s = this.room?.state;
    if (s?.phase !== 'race') return [];
    return s.players
      .filter((p) => p.id !== s.you && p.racing && !p.fin && !p.out && !p.away && this.peers.get(p.id)?.buf.length)
      .sort((a, b) => this.peers.get(b.id)!.at.s - this.peers.get(a.id)!.at.s);
  }
  /** Ride along behind a friend. False if there is nobody to watch. */
  private watch(id = 0) {
    const s = this.room?.state,
      out = this.out,
      who = out.find((p) => p.id === id) ?? out[0];
    if (!s || !who || this.state === 'count' || (this.state === 'race' && !this.done)) return false;
    if (this.state === 'lobby') {
      // You were not on this street yourself.
      this.level = s.level;
      this.street(s.seed);
      this.reset();
      this.you.visible = false;
    }
    const p = this.peers.get(who.id)!;
    if (this.watching !== who.id || this.state !== 'watch') {
      this.mine ??= this.track.memory();
      this.track.forget();
    }
    this.watching = who.id;
    this.lull = 0;
    this.aside = false;
    this.seen = { score: p.buf.at(-1)![9] ?? 0, falls: p.buf.at(-1)![10] ?? 0 };
    ui.stake(who.base, s.level);
    ui.chain(0, this.seen.score, 0);
    ui.quiz(null);
    ui.hint('');
    ui.own(null);
    ui.rival(null);
    ui.jump(null);
    if (this.state !== 'watch') this.set('watch');
    this.riders.movePeers(this.peers, this.state, 0, 0.001);
    if (p.view) this.chase.snap(p.view);
    this.lens.cut();
    this.caption();
    return true;
  }
  /** Puts back what the street did on your own ride. */
  private mine: (() => void) | null = null;
  /** The next friend along. */
  private turn(by: number) {
    const out = this.out,
      i = out.findIndex((p) => p.id === this.watching);
    if (out.length > 1 || i < 0) this.watch(out.at((i + by) % out.length)?.id);
  }
  /** From watching to the standings, and your own replay if you have one. */
  private table() {
    const s = this.room?.state;
    this.aside = true;
    if (s?.phase === 'final') this.crown(s);
    else if (this.run && this.done) this.beginReplay();
    else this.lobby();
  }
  /** Behind a friend, live. */
  private look(dt: number) {
    const p = this.peers.get(this.watching),
      v = p?.view;
    this.riders.movePeers(this.peers, this.state, 0, dt);
    // Stay a moment after they are down, then go on to the next one or to the standings.
    if (!p || !v || !this.out.some((q) => q.id === this.watching)) this.lull += dt;
    if (!p || !v || this.lull > 1.8) {
      if (!this.watch()) this.table();
      return;
    }
    const t = p.time,
      a = p.now!;
    this.keep();
    if (this.done) this.poseYou(dt, this.target());
    for (const r of [this.you, ...[...this.peers.values()].map((q) => q.rider)]) r.duck(this.cam.position);
    this.props?.update(t, [], false);
    this.track.notice(p.s, p.loc.d, t, v.speed);
    this.host(p, dt);
    for (const m of this.mates) m.rider.visible = false;
    this.chase.update(v, dt);
    this.glance(v);
    this.flyer(p.loc, a[3], v.speed);
    this.world.update(v.s, t);
    this.fx.update(dt, this.cam, v.travel, v.speed, 0, true);
    this.sound.update(v.speed, {
      brick: this.track.isCrooked(v.s),
      air: v.air,
      scrub: v.braking && v.speed > 3 ? 0.25 : 0,
      tuck: !!(a[6] & F_TUCK),
    });
    ui.hud(Math.max(0, t), v.speed * MPH);
    const score = a[9] ?? 0,
      falls = a[10] ?? 0;
    if (falls > this.seen.falls) {
      if (this.seen.score > score) ui.loss(ui.value(this.seen.score) - ui.value(score));
      this.sound.sad();
    } else if (score > this.seen.score) ui.gain(ui.value(score) - ui.value(this.seen.score));
    this.seen = { score, falls };
    ui.money(score);
    if (performance.now() - this.rows > 250) this.caption();
    const L = this.track.finish - this.track.start;
    ui.dots(
      [...this.peers.values()].map((q) => ({
        color: q.color,
        at: Math.max(0, Math.min(1, (q.s - this.track.start) / L)),
      })),
    );
  }
  private caption() {
    const s = this.room?.state;
    if (!s) return;
    this.rows = performance.now();
    ui.watch(s, this.watching, this.out.length);
  }
  /** The panel with everybody on it, and the line at the top of a warm-up. */
  private standings() {
    const s = this.room?.state;
    if (!s) return;
    this.rows = performance.now();
    this.feat(s);
    const L = this.track.finish - this.track.start,
      nick = $<HTMLInputElement>('roomName'),
      you = s.players.find((p) => p.id === s.you);
    ui.room(
      s,
      (id) => {
        const p = this.peers.get(id),
          a = p?.buf.at(-1);
        if (!p || !a) return null;
        // Not where the picture has them: behind the panel runs your own replay.
        const at = this.track.locateGlobal(a[1], a[2]).s;
        return { score: a[9] ?? 0, down: Math.max(0, Math.min(0.99, (at - this.track.start) / L)) };
      },
      s.phase === 'lobby' ? (document.activeElement === nick && nick.value.trim()) || me.name : null,
      s.phase === 'final' && !!you && this.before > 0 && this.sum(you.total) > this.before,
    );
    const mates = s.players.filter((p) => p.id !== s.you && !p.away);
    ui.call(
      !this.warming || this.state !== 'race'
        ? null
        : !mates.length
          ? 'Warming up. Your friends show up here'
          : this.hosting
            ? `${mates.length > 1 ? `${mates.length} friends are` : `${mates[0].name} is`} here. ${this.ctl.touch ? 'Tap' : 'Press Enter'} to start`
            : `Warming up. ${s.players.find((p) => p.id === s.host)?.name ?? 'The host'} starts the match`,
    );
  }
  private painted = YOU;
  private paintYou() {
    const c = this.myColor,
      gold = me.gold,
      look = c + (gold ? ' gold' : '');
    if (look === this.painted) return;
    this.painted = look;
    this.you.remove();
    this.you = new Rider(c, { hero: true, gold }).addTo(this.scene);
  }
  private lobby() {
    const s = this.room?.state;
    this.warming = false;
    this.level = s?.level ?? 1;
    if (s?.phase === 'race' && !this.world.yc!.ready(this.level)) this.level = 1; // looking on while the others ride
    this.lay('', 1);
    ui.stake(0, 1);
    this.reset();
    this.t0 = performance.now();
    this.set('lobby');
    ui.nick(me.nameless ? '' : me.name, me.name, me.nameless && !this.ctl.touch);
    if (s) this.standings();
    if (!s || s.phase === 'lobby') this.ahead(1);
  }
  private leave() {
    this.room?.leave();
    this.room = null;
    this.warming = false;
    this.done = null;
    ui.stake(null);
    ui.call(null);
    document.body.classList.remove('live');
    for (const p of [...this.peers.values(), ...this.guests.values()]) p.rider.remove();
    this.peers.clear();
    this.guests.clear();
    this.paintYou();
    history.replaceState(null, '', '/');
    this.lane = 0;
    this.toTitle();
  }
  private counting(dt: number) {
    const left = (this.goAt - Date.now()) / 1000,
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
    this.glance(t); // try it right away
    this.world.update(t.s, 0);
    this.fx.update(dt, this.cam, t.travel, 0, 0, false);
    ui.hud(0, 0, null);
    this.riders.movePeers(this.peers, this.state, 0, dt);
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
