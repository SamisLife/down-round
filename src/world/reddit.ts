// The Reddit stop on level 1: your startup is a post. Ride under the orange arrow and it reaches the front page, under the purple one and
// it does not. The vote is cast once per run; from then on everything here depends only on ride time, so replays show the same thing.
import * as THREE from 'three';
import type { News } from '../../shared/course.ts';
import { L, Mesher, plain, rng } from './geo.ts';
import { cast } from './light.ts';
import { flatMat, mat } from './material.ts';
import { FONT, art, mark, say, type G } from './signs.ts';
import type { Startup } from './startups.ts';

const UP = '#ff4500',
  DOWN = '#6a5cff',
  INK = '#0f1a1c',
  GREY = '#5c6c74';

/** Where you posted it, and what you called it. Keep titles under about 46 characters: two lines. */
const POSTS: [string, string][] = [
  ['r/startups', 'I quit my job to ride a bike downhill. AMA'],
  ['r/startups', 'We have no users. Is that product market fit?'],
  ['r/startups', 'My brakes are still in beta. Do I launch?'],
  ['r/roastmystartup', 'My startup is a bike. Please be nice'],
  ['r/AITA', 'AITA for racing my investors to the office?'],
  ['r/Entrepreneur', 'How I raised $500K before the first corner'],
  ['r/LifeProTips', 'LPT: pitch going downhill. Nobody can leave'],
  ['r/explainlikeimfive', 'ELI5: what does my startup do?'],
  ['r/mildlyinteresting', 'This hill goes down faster than our revenue'],
];
type Comment = [who: string, text: string];
/** The comments, by how the vote went. Four are drawn each run. */
const LOVED: Comment[] = [
  ['calves_of_steel', 'Came for the startup, stayed for the calves'],
  ['actual_gravity', 'So your growth engine is me'],
  ['seed_stage_steve', 'Take my upvote and $500K'],
  ['big_wheel', 'Finally, a startup that moves'],
  ['the_brakes', 'I feel left out of this'],
  ['downhill_dan', 'Can confirm. I am the hill'],
  ['nan_of_five', 'Proud of you dear. How do I log out'],
  ['not_a_vc', 'Upvoted before reading, like a real investor'],
  ['mod_bot', 'Removed. This post contains revenue'],
];
const HATED: Comment[] = [
  ['reply_guy', 'Congrats, you invented the bike'],
  ['spreadsheet_fan', 'This could have been a spreadsheet'],
  ['nephews_uncle', 'My nephew built this in a weekend'],
  ['armchair_cto', 'What if Google does it?'],
  ['well_actually', 'Downhill is not a business model'],
  ['your_mom', 'I tell people you are a dentist'],
  ['mod_bot', 'Removed. No pedalling your own product'],
  ['ftp_enjoyer', 'Dropbox is next? I can do that with FTP'],
];
const IGNORED: Comment[] = [
  ['mod_bot', 'I am a bot. I am also your only reader'],
  ['your_mom', 'I liked it'],
  ['lurker_9000', 'You scrolled past your own post?'],
  ['first_lol', 'first'],
  ['tumbleweed', '...'],
];
const TODAY: Partial<Record<News, Comment>> = {
  ai: ['prompt_engineer', 'Does it have AI? No? Then no'],
  winter: ['bear_market', 'In this economy?'],
  rush: ['hungry_hungry', 'Wrong thread, where is my burrito'],
  down: ['chart_guy', 'Already priced in'],
};

/** The vote arrow, two metres tall, pointing up. */
const POINTS = [
  [0, 1],
  [0.98, 0.02],
  [0.42, 0.02],
  [0.42, -1],
  [-0.42, -1],
  [-0.42, 0.02],
  [-0.98, 0.02],
];
const SPRAY = 26,
  COMMENTS = 4,
  COUNT_FOR = 2.4;
const short = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : n < 0 ? `−${-n}` : String(n));
/** The sun is behind the arrows, so they get paint that is brighter than paint. */
const bright = (c: string) => new THREE.Color(c).multiplyScalar(1.7);
const pick = <T>(from: readonly T[]) => from[Math.floor(Math.random() * from.length)];

function arrow(g: G, x: number, y: number, r: number, col: string, up: boolean) {
  g.beginPath();
  for (const [px, py] of POINTS) g.lineTo(x + px * r, y + (up ? -py : py) * r);
  g.closePath();
  g.fillStyle = g.strokeStyle = col;
  g.lineJoin = 'round';
  g.lineWidth = r * 0.22;
  g.stroke();
  g.fill();
}
/** Text on one line or two, smaller if it has to be. `y` is the middle of the block. */
function lines(g: G, text: string, x: number, y: number, px: number, max: number) {
  let rows: string[] = [];
  for (; px > 20; px -= 4) {
    g.font = `900 ${px}px ${FONT}`;
    rows = [''];
    for (const word of text.split(' ')) {
      const longer = `${rows.at(-1)} ${word}`.trim();
      if (rows.at(-1) && g.measureText(longer).width > max) rows.push(word);
      else rows[rows.length - 1] = longer;
    }
    if (rows.length < 3) break;
  }
  rows.forEach((r, i) => say(g, r, x, y + (i - (rows.length - 1) / 2) * px * 1.12, px, INK, max));
}
function pill(g: G, x: number, y: number, w: number, h: number, col: string) {
  g.fillStyle = col;
  g.beginPath();
  g.roundRect(x, y, w, h, h / 2);
  g.fill();
}
function avatar(g: G, x: number, y: number, r: number, col: string) {
  g.fillStyle = col;
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fill();
  mark(g, 'reddit', x, y, r * 1.36, '#fff');
}

/** A card that can be painted again. Drawn on the finished picture, so its words stay sharp at speed: it must be on layer 3 and no other. */
class Card {
  readonly o: THREE.Mesh;
  private g: G;
  private map: THREE.Texture;
  constructor(w: number, h: number, px: number) {
    this.map = art(px, Math.round((px * h) / w), (g) => (this.g = g));
    this.g = (this.map.image as HTMLCanvasElement).getContext('2d')!;
    this.o = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      flatMat({ map: this.map, brand: true, double: true, over: true }),
    );
    this.o.layers.set(3);
  }
  paint(draw: (g: G, w: number, h: number) => void) {
    const { width: w, height: h } = this.g.canvas;
    this.g.clearRect(0, 0, w, h);
    this.g.textAlign = 'left';
    this.g.textBaseline = 'middle';
    draw(this.g, w, h);
    this.map.needsUpdate = true;
  }
}

export class Reddit {
  private k: Startup;
  private post?: Card;
  private votes?: Card;
  private comments: { card: Card; s: number }[] = [];
  private arrows?: THREE.InstancedMesh;
  private vote: { way: 1 | 0 | -1; t: number; total: number } | null = null;
  private replies: Comment[] = [];
  /** How many of the comments are painted, and what the counter says now. */
  private painted = 0;
  private said = '';
  private last = '';
  private name = '';
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private z = new THREE.Vector3();
  private e = new THREE.Euler();
  private seeds = new Float32Array(SPRAY * 5);
  constructor(k: Startup) {
    this.k = k;
    const r = rng(2005);
    for (let i = 0; i < this.seeds.length; i++) this.seeds[i] = r();
  }
  private get up() {
    return this.k.course.ramps.find((r) => r.look === 'up')!;
  }

  *build(): Generator {
    const k = this.k,
      up = this.up,
      s = up.s + 21,
      m = new Mesher().use(L.NONE, 0.45, 0.4);
    // The post, on a frame across the street, low enough to fly at.
    m.at(k.at(s));
    for (const x of [-6.35, 6.35]) m.tube([x, -0.5, 0], [x, 8.9, 0], 0.13, 0.1, '#3c4245', 8);
    for (const y of [4.1, 8.1]) m.tube([-6.35, y, -0.1], [6.35, y, -0.1], 0.07, 0.07, '#3c4245', 6, false);
    k.add(cast(new THREE.Mesh(m.build(), mat())), 'sign-post', s, s);
    this.post = new Card(9.8, 5.2, 1024);
    this.post.o.applyMatrix4(k.at(s, 0, 6.1));
    this.votes = new Card(4.6, 1.5, 480);
    this.votes.o.applyMatrix4(k.at(s, 2.3, 4.52).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.03)));
    this.votes.o.renderOrder = 1;
    k.add(this.post.o, 'mark-post', s, s);
    k.add(this.votes.o, 'mark-votes', s, s);
    yield;
    for (let i = 0; i < COMMENTS; i++) {
      const at = s + 13 + i * 8.5,
        side = i % 2 ? 1 : -1,
        card = new Card(5.8, 2.3, 640);
      card.o.applyMatrix4(k.at(at, side * 5.5, 3.5).multiply(new THREE.Matrix4().makeRotationY(side * -0.24)));
      card.o.userData.full = card.o.matrix.clone();
      this.comments.push({ card, s: at });
      k.add(card.o, 'comment', at, at, true);
      yield;
    }
    // One set of arrows: the two over the lanes, then the ones that fly when you vote.
    const shape = new THREE.Shape(POINTS.map(([x, y]) => new THREE.Vector2(x * 0.9, y * 0.9))),
      g = new THREE.ExtrudeGeometry(shape, {
        depth: 0.3,
        bevelSize: 0.1,
        bevelThickness: 0.08,
        bevelSegments: 2,
        steps: 1,
      });
    g.translate(0, 0, -0.15);
    const a = (this.arrows = new THREE.InstancedMesh(plain(g, 0.6), mat(), 2 + SPRAY));
    for (let i = 0; i < a.count; i++) a.setColorAt(i, bright(i === 1 ? DOWN : UP));
    a.frustumCulled = false;
    k.add(cast(a), 'mark-arrows', up.s, up.s + 40, true);
    yield;
    this.reset(this.name);
  }

  /** A new run: a new post, by you, with the one vote you gave it yourself. */
  reset(name = '') {
    this.name = name;
    this.vote = null;
    this.replies = [];
    this.painted = 0;
    this.said = '';
    if (!this.arrows) return;
    let p = pick(POSTS);
    while (p[1] === this.last) p = pick(POSTS);
    this.last = p[1];
    this.post!.paint((g, w, h) => {
      g.fillStyle = '#fbfcfc';
      g.beginPath();
      g.roundRect(0, 0, w, h, 44);
      g.fill();
      avatar(g, 84, 84, 44, UP);
      say(g, p[0], 148, 64, 46, INK, 540);
      say(g, `u/${name.trim().replace(/\s+/g, '_') || 'founder'}, just now`, 148, 110, 34, GREY, 620, 700);
      mark(g, 'reddit', w - 250, 84, 62, UP);
      say(g, 'reddit', w - 206, 86, 62, UP, 170);
      lines(g, p[1], 44, 246, 84, w - 88);
      pill(g, 44, h - 174, 206, 128, '#e5ebee');
      pill(g, 268, h - 174, 220, 128, '#e5ebee');
      // A speech bubble, and what is in it so far.
      g.strokeStyle = INK;
      g.lineWidth = 9;
      g.lineJoin = 'round';
      g.beginPath();
      g.arc(114, h - 112, 27, 2.6, 2.6 + 5.6);
      g.lineTo(88, h - 82);
      g.closePath();
      g.stroke();
      say(g, String(COMMENTS), 164, h - 110, 62, INK);
      say(g, 'Share', 304, h - 110, 56, INK);
    });
    this.count(0);
  }

  /** Where the post should have the screen to itself. */
  get from() {
    return this.up.s - 7;
  }
  /** Beyond the end of the ramp, where the vote is settled. */
  past(s: number) {
    const r = this.up;
    return !this.vote && s > r.s + r.len;
  }
  /** In the lane of the orange arrow. */
  under(d: number) {
    const r = this.up;
    return Math.abs(d - r.d) < r.w / 2 + 0.2;
  }
  get way() {
    return this.vote?.way ?? 0;
  }
  /** Cast once a run: 1 off the ramp, -1 over the downvote, 0 if you rode between them. */
  cast(way: 1 | 0 | -1, t: number) {
    if (this.vote) return;
    const total = way > 0 ? 9000 + Math.random() * 60000 : way < 0 ? 180 + Math.random() * 800 : 0,
      pool = [...(way > 0 ? LOVED : way < 0 ? HATED : IGNORED)],
      today = TODAY[this.k.t.draw.news];
    this.vote = { way, t, total: Math.round(total) };
    while (this.replies.length < COMMENTS)
      this.replies.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    if (today) this.replies[1] = today;
    const col = bright(way < 0 ? DOWN : UP);
    for (let i = 0; i < SPRAY; i++) this.arrows?.setColorAt(2 + i, col);
    if (this.arrows?.instanceColor) this.arrows.instanceColor.needsUpdate = true;
  }

  private count(time: number) {
    const v = this.vote && time >= this.vote.t ? this.vote : null,
      // About ten steps a second: enough to look like it is racing, without a new picture every frame.
      u = v ? Math.min(1, Math.floor(((time - v.t) / COUNT_FOR) * 24) / 24) : 0,
      n = Math.round(1 + (v ? v.way * v.total * (1 - (1 - u) ** 3) : 0)),
      way = v?.way ?? 0,
      now = `${way}${n}`;
    if (now === this.said) return;
    this.said = now;
    this.votes!.paint((g, w, h) => {
      const on = way !== 0;
      pill(g, 8, 8, w - 16, h - 16, way > 0 ? UP : way < 0 ? DOWN : '#e5ebee');
      arrow(g, 74, h / 2, 34, on ? (way > 0 ? '#fff' : 'rgba(255,255,255,.45)') : UP, true);
      arrow(g, w - 74, h / 2, 34, on ? (way < 0 ? '#fff' : 'rgba(255,255,255,.45)') : DOWN, false);
      g.textAlign = 'center';
      say(g, short(n), w / 2, h / 2 + 2, 88, on ? '#fff' : INK, w - 230);
    });
  }
  private comment(i: number) {
    const [who, text] = this.replies[i],
      way = this.vote!.way,
      n = way > 0 ? Math.round((this.vote!.total * (0.4 - i * 0.07)) / 3) : way < 0 ? 900 - i * 170 : 1;
    this.comments[i].card.paint((g, w, h) => {
      g.fillStyle = '#fbfcfc';
      g.beginPath();
      g.roundRect(0, 0, w, h, 36);
      g.fill();
      avatar(g, 56, 52, 32, ['#46a1ff', '#ff8717', '#24a0a0', '#c23bd3'][i]);
      say(g, who, 102, 54, 36, GREY, w - 270);
      arrow(g, w - 134, 52, 15, UP, true);
      say(g, short(n), w - 106, 54, 36, UP, 96);
      lines(g, text, 30, 164, 60, w - 60);
    });
  }

  update(s: number, time: number) {
    const a = this.arrows;
    if (!a?.visible) return;
    this.count(time);
    const v = this.vote && time >= this.vote.t ? this.vote : null,
      age = v ? time - v.t : -1,
      up = this.up,
      down = this.k.S.down!,
      put = (i: number, k: number) => a.setMatrixAt(i, this.m.compose(this.p, this.q, this.z.setScalar(k)));
    if (v && this.painted < COMMENTS) this.comment(this.painted++); // one a frame
    this.comments.forEach((c, i) => {
      // Each one pops up as you get near, a little past its size and back.
      const u = v && i < this.painted ? THREE.MathUtils.clamp((s - c.s + 31 - i * 2) / 6, 0, 1) : 0,
        k = u && 1 + 2.2 * (u - 1) ** 3 + 1.2 * (u - 1) ** 2;
      c.card.o.visible &&= k > 0.01;
      c.card.o.matrix.copy(c.card.o.userData.full).scale(this.z.setScalar(Math.max(0.001, k)));
      c.card.o.matrix.decompose(c.card.o.position, c.card.o.quaternion, c.card.o.scale);
    });
    // The two over the lanes. The one you took goes off like a cork.
    for (const [i, d, y, size] of [
      [0, up.d, 3.6, 1.12],
      [1, down.d, 3.35, 1],
    ]) {
      const took = v && v.way === (i ? -1 : 1) ? Math.min(1, age / 0.45) : 0;
      this.q.setFromRotationMatrix(this.m.copy(this.k.at(up.s + 1, d)));
      this.q.multiply(
        this.qz.setFromEuler(this.e.set(0, 0.34 * Math.sin(time * 2.1 + i * 2) + took * 5, i ? Math.PI : 0)),
      );
      this.p.setFromMatrixPosition(this.m);
      this.p.y += y + 0.16 * Math.sin(time * 3.4 + i) + (i ? -1.6 : 8) * took * took;
      put(i, size * (1 - took ** 3));
    }
    const at = this.k.at(up.s + up.len, v && v.way < 0 ? down.d : up.d),
      R = this.seeds;
    for (let i = 0; i < SPRAY; i++) {
      const r = (n: number) => R[i * 5 + n],
        u = v?.way ? age - r(0) * 0.5 : -1,
        life = 1.5 + r(1) * 0.7;
      if (u < 0 || u > life) {
        put(2 + i, 0);
        continue;
      }
      const good = v!.way > 0,
        // Ahead of you at about your own speed: upvotes are thrown up, downvotes rain down.
        x = (r(2) - 0.5) * (good ? 2 + u * 7 : 9),
        h = good ? 1 + u * (5 + r(3) * 4) - 2.6 * u * u : 7 + r(3) * 2 - 4.4 * u,
        f = 7 + r(4) * 9 + u * 12;
      this.p.set(x, Math.max(0.3, h), -f).applyMatrix4(at);
      this.q
        .setFromRotationMatrix(at)
        .multiply(this.qz.setFromEuler(this.e.set(0, Math.sin(u * 4 + i) * 0.9, good ? 0 : Math.PI)));
      put(2 + i, (0.24 + r(1) * 0.2) * Math.min(1, u * 7, (life - u) * 4));
    }
    a.instanceMatrix.needsUpdate = true;
  }
  private qz = new THREE.Quaternion();
}
