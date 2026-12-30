import type { Task } from './goals.ts';
import { clock } from '../shared/money.ts';
import { me, type BoardRow, type RoomState } from './net.ts';
import { LEVEL, money, worth, type Letter, MODE } from './place.ts';
import { LEVELS, MODES, type Level, type Mode } from '../shared/course.ts';
import { MIN_PLAYERS, SPREAD, nextLevel, points, weight } from '../shared/match.ts';
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export { clock };
export type Skill = 'steer' | 'jump' | 'fast' | 'brake' | 'flip' | 'spin';
export type State = 'loading' | 'ready' | 'race' | 'coast' | 'replay' | 'lobby' | 'count' | 'watch' | 'stage';
const last = new Map<string, string>();
const text = (id: string, v: string) => {
  if (last.get(id) !== v) {
    last.set(id, v);
    $(id).textContent = v;
  }
}; // skip DOM writes that change nothing
let toastT = 0,
  pingT = 0,
  crewT = 0,
  lossT = 0,
  rowsKey = '';

/** One of the two numbers of a ride. `best`: better than ever before. `note`: how it compares. */
export interface Feat {
  v: number;
  best: boolean;
  note: string;
}
/** How a ride went: what stands over the replay. */
export interface Mark {
  time: Feat;
  worth: Feat;
}
let mark: Mark | null = null,
  rise = 0;

/** A question from the partners, as the panel shows it. `right`: which door was right, once you are through; -1 before. */
export interface Quiz {
  key: string;
  name: string;
  face: HTMLCanvasElement | null;
  ask: string;
  say: string[];
  lane: number;
  right: number;
  left: number;
}
let quizKey = '',
  quizLane = -2,
  quizRight = -2;
const copy = (f: HTMLCanvasElement, n: number) => {
  const c = document.createElement('canvas');
  c.width = c.height = n;
  c.getContext('2d')!.drawImage(f, 0, 0, n, n);
  return c;
};

const GMAIL =
  '<svg class="m" viewBox="52 42 88 66"><path fill="#4285f4" d="M58 108h14V74L52 59v43c0 3.32 2.69 6 6 6"/><path fill="#34a853" d="M120 108h14c3.32 0 6-2.69 6-6V59l-20 15"/><path fill="#fbbc04" d="M120 48v26l20-15v-8c0-7.42-8.47-11.65-14.4-7.2"/><path fill="#ea4335" d="M72 74V48l24 18 24-18v26L96 92"/><path fill="#c5221f" d="M52 51v8l20 15V48l-5.6-4.2c-5.94-4.45-14.4-.22-14.4 7.2"/></svg>';
const el = (html: string) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
};

export const ui = {
  /** What the headline does to every dollar on screen. */
  rate: 1,
  /** In a match: what a dollar is worth on this difficulty. */ pays: 1,
  /** In a match: the points you came into this level with, and how much this level counts. */
  held: null as { base: number; level: Level } | null,
  stake(base: number | null, level: Level = 1) {
    ui.held = base === null ? null : { base, level };
  },
  /** Your time and your valuation, for the replay. Null: nothing to be proud of. */
  mark(m: Mark | null) {
    const fresh = !mark;
    mark = m;
    if (!m) {
      cancelAnimationFrame(rise);
      rise = 0;
      $('mark').classList.remove('in');
    }
    $('mark').hidden = !m;
    if (!m) return;
    $('markFast').hidden = !m.time.best;
    $('markRich').hidden = !m.worth.best;
    text('markTimeNote', m.time.note);
    text('markWorthNote', m.worth.note);
    if (fresh && document.body.dataset.state === 'replay') ui.count();
    else if (!rise) ui.numbers(1);
  },
  numbers(k: number) {
    if (!mark) return;
    text('markTime', clock(mark.time.v * k));
    // From the $500K everybody starts with, by the same factor in each moment, as money does here.
    text('markWorth', money(5e5 * (mark.worth.v / 5e5) ** k));
  },
  /** The numbers run up to what they are, and then the badges land. */
  count() {
    cancelAnimationFrame(rise);
    rise = 0;
    const e = $('mark');
    e.classList.remove('in');
    if (!mark) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      ui.numbers(1);
      e.classList.add('in');
      return;
    }
    const from = performance.now(),
      step = (now: number) => {
        const k = Math.max(0, Math.min(1, (now - from) / 900));
        ui.numbers(1 - (1 - k) ** 3);
        if (k < 1) rise = requestAnimationFrame(step);
        else {
          rise = 0;
          e.classList.add('in');
        }
      };
    ui.numbers(0);
    rise = requestAnimationFrame(step);
  },
  /** What a score is worth on screen. */
  value(score: number) {
    return ui.held ? worth((ui.held.base + score * weight(ui.held.level)) / SPREAD) * ui.pays : worth(score) * ui.rate;
  },
  /** The valuation of the friend you are watching. */
  money(score: number) {
    text('pts', money(ui.value(score)));
    text('mult', '');
  },
  /** What they have just made. */
  gain(v: number) {
    text('trickName', '');
    text('trickPts', `+${money(v)}`);
    const e = $('trick');
    e.classList.remove('go', 'bad');
    void e.offsetWidth;
    e.classList.add('go', 'on');
    clearTimeout(lossT);
    lossT = window.setTimeout(() => e.classList.remove('on'), 1600);
  },
  /** The bar under a friend you are watching. `n`: how many there are to choose from. */
  watch(s: RoomState, id: number, n: number) {
    const p = s.players.find((q) => q.id === id),
      mine = s.players.find((q) => q.id === s.you),
      next = nextLevel(s.level);
    if (!p) return;
    $('watchDot').style.background = p.color;
    text('watchName', `Watching ${p.name}`);
    text(
      'watchLine',
      p.fin
        ? `Down in ${clock(p.fin)}`
        : p.out
          ? 'Ran out of time'
          : s.left === null
            ? ''
            : `${clock(Math.max(0, s.left - (performance.now() - s.at)) / 1000, false)} left`,
    );
    $('watchBack').hidden = $('watchNext').hidden = n < 2;
    $('watchReady').hidden = !next;
    $<HTMLButtonElement>('watchReady').disabled = !!mine?.ready;
    if (next) text('watchReady', mine?.ready ? 'Ready' : `Ready for level ${next}`);
  },
  /** What a fall has just cost, where the points for tricks show. */
  loss(v: number) {
    text('trickName', 'Down round');
    text('trickPts', `−${money(v)}`);
    const e = $('trick');
    e.classList.remove('go');
    void e.offsetWidth;
    e.classList.add('go', 'on', 'bad');
    clearTimeout(lossT);
    lossT = window.setTimeout(() => e.classList.remove('on', 'bad'), 2000);
  },
  /** The result is an email in Gmail: the same buttons and fields, put where Gmail has them. */
  inbox() {
    const box = $('done'),
      card = el('<div id="card"></div>'),
      letter = el('<div id="letter"></div>'),
      acts = el('<div id="acts"></div>');
    const from = el(
        '<div id="from"><span id="face"></span><p><b id="sender"></b><span id="addr"></span></p><span id="meta"><time id="when"></time><i class="star"></i><i class="more"></i></span><div id="to"></div></div>',
      ),
      label = box.querySelector('label')!;
    label.textContent = 'to';
    from.querySelector('#to')!.append(label, $('name'), el('<i class="down"></i>'));
    letter.append(
      $('verdict'),
      from,
      el('<div id="mail"></div>'),
      $('onward'),
      $('goals'),
      el('<p id="sign"></p>'),
      $('clip'),
      el('<p id="legal"></p>'),
    );
    acts.append($('again'), $('race'));
    $('final').hidden = true;
    card.append(
      el(
        '<div id="tools" aria-hidden="true"><i class="back"></i><i class="box"></i><i class="spam"></i><i class="bin"></i><i class="dot"></i><i class="more"></i><span>1 of 1</span><i class="prev"></i><i class="next"></i></div>',
      ),
      letter,
      acts,
    );
    box.replaceChildren(
      el(
        `<div id="gmail" aria-hidden="true"><i class="menu"></i>${GMAIL}<svg class="word" viewBox="0 0 66 25"><path d="M17.3 6.2A8 8 0 1 0 19 11.3h-7.6M23.6 19V8.6m0 4.6c0-5.4 7-5.4 7 0V19m0-5.8c0-5.4 7-5.4 7 0V19M52.4 8.6V19M60.2 0.8V19M56.3 8.6V19"/><circle cx="47.3" cy="13.8" r="5.05"/><circle class="dotted" cx="56.3" cy="4.4" r="1.5"/></svg><p><i class="find"></i>Search mail</p><b id="you"></b></div>`,
      ),
      card,
      $('final'),
    );
    box.setAttribute('aria-label', 'Email with your result');
    $('name').addEventListener('input', () => ui.initial());
  },
  /** Who the email is to, and the first letter of it in the corner. */
  to(name: string) {
    $<HTMLInputElement>('name').value = name;
    ui.initial();
  },
  initial() {
    text('you', ([...$<HTMLInputElement>('name').value.trim()][0] ?? '?').toUpperCase());
  },
  letter(m: Letter, who: { name: string; role: string }, face: HTMLCanvasElement, lost = false, solo = true) {
    const go = $('cta');
    go.hidden = !m.next || !solo;
    go.textContent = m.next?.label ?? '';
    go.dataset.level = String(m.next?.level ?? '');
    $('harder').hidden = go.hidden || !m.next?.pick;
    $('done').classList.toggle('on', !go.hidden);
    const small = document.createElement('canvas');
    small.width = small.height = 160;
    small.getContext('2d')!.drawImage(face, 0, 0, 160, 160);
    const first = who.name.split(' ')[0];
    $('face').replaceChildren(small);
    $('done').classList.toggle('no', lost);
    text('verdict', m.subject);
    text('sender', who.name);
    text('addr', `<${first.toLowerCase()}@downround.example>`);
    text('when', new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
    $('mail').replaceChildren(
      ...m.body.map((s) => {
        const p = document.createElement('p');
        p.textContent = s;
        return p;
      }),
    );
    const b = document.createElement('b'),
      r = document.createElement('span');
    b.textContent = first;
    r.textContent = `${who.role}, cartoon edition`;
    $('sign').replaceChildren(b, r);
    text('legal', `Parody, not real mail. ${who.name} did not write it, and neither Y Combinator nor Gmail sent it.`);
    $('letter').scrollTop = 0;
  },
  /** One more line at the end of the email, for something that was still in the air when it was written. */
  ps(s: string) {
    const p = document.createElement('p');
    p.textContent = s;
    $('mail').append(p);
  },
  /** The notification that drops in when the email arrives, as a phone shows new mail. */
  ping(name: string, m: Letter, face: HTMLCanvasElement) {
    const e = $('ping'),
      p = el('<p><small>Gmail<time>now</time></small><b></b><span></span><em></em></p>');
    p.querySelector('b')!.textContent = name;
    p.querySelector('span')!.textContent = m.subject;
    p.querySelector('em')!.textContent = m.body.slice(1).join(' ');
    e.replaceChildren(el(`<i>${GMAIL}</i>`), p, copy(face, 144));
    e.classList.add('on');
    clearTimeout(pingT);
    pingT = window.setTimeout(() => e.classList.remove('on'), 2600);
  },
  /** Who you are riding with, for the first few seconds. */
  crew(
    list: { name: string; face: HTMLCanvasElement | null }[],
    head = '',
    line = list.length ? 'Your YC partners today. One fall and it’s over' : '',
    paper: { head: string; sub: string } | null = null,
  ) {
    const e = $('crew');
    clearTimeout(crewT);
    if (!list.length && !head) {
      e.classList.remove('on');
      return;
    }
    e.replaceChildren(
      ...list.map((q) => {
        const d = document.createElement('div'),
          n = document.createElement('b');
        if (q.face) {
          const c = document.createElement('canvas');
          c.width = c.height = 160;
          c.getContext('2d')!.drawImage(q.face, 0, 0, 160, 160);
          d.append(c);
        }
        n.textContent = q.name;
        d.append(n);
        return d;
      }),
    );
    const h = document.createElement('h2');
    h.textContent = head;
    e.prepend(h);
    if (line) {
      const p = document.createElement('p');
      p.textContent = line;
      e.append(p);
    }
    if (paper) {
      const n = document.createElement('article'),
        m = document.createElement('small'),
        t = document.createElement('strong'),
        q = document.createElement('span');
      m.textContent = 'The Daily Pivot';
      t.textContent = paper.head;
      q.textContent = paper.sub;
      n.append(m, t, q);
      e.append(n);
    }
    e.classList.add('on');
    crewT = window.setTimeout(() => e.classList.remove('on'), paper ? 5600 : 4200);
  },
  /** The question coming up. Only touches the page when something in it has changed. */
  quiz(q: Quiz | null) {
    const e = $('quiz');
    if (!q) {
      if (quizKey) {
        quizKey = '';
        e.classList.remove('on');
        document.body.classList.remove('asked');
      }
      return;
    }
    if (q.key !== quizKey) {
      quizKey = q.key;
      quizLane = quizRight = -2;
      const f = document.createElement('div'),
        b = document.createElement('b'),
        p = document.createElement('p'),
        ol = document.createElement('ol');
      f.className = 'who';
      if (q.face) f.append(copy(q.face, 128));
      b.textContent = q.name;
      f.append(b);
      p.textContent = q.ask;
      ol.append(
        ...q.say.map((s) => {
          const li = document.createElement('li');
          li.textContent = s;
          return li;
        }),
      );
      const x = document.createElement('small');
      x.id = 'strikes';
      e.replaceChildren(f, p, ol, x);
      // The answer turns green or red in place. A new question slides in.
      if (q.right < 0) for (const c of [f, p, ol]) c.className += ' new';
      e.classList.add('on');
      document.body.classList.add('asked');
    }
    if (q.lane !== quizLane || q.right !== quizRight) {
      quizLane = q.lane;
      quizRight = q.right;
      [...e.querySelectorAll('li')].forEach((li, i) => {
        li.className =
          q.right >= 0 ? (i === q.right ? 'right' : i === q.lane ? 'wrong' : '') : i === q.lane ? 'here' : '';
      });
      e.querySelector('#strikes')!.textContent =
        q.left >= 3
          ? '3 wrong answers and it’s over'
          : q.left === 2
            ? 'You can get 1 more wrong'
            : q.left === 1
              ? 'One more wrong answer and it’s over'
              : 'That was the third one';
    }
  },
  /** While everything is AI, the money sits in a bubble. */
  bubble(on: boolean) {
    $('score').classList.toggle('bubble', on);
  },
  /** How much of the company is still yours. Null: nobody is asking. */
  own(pct: number | null) {
    const e = $('own');
    if (pct === null) {
      e.className = '';
      return;
    }
    const n = `You own ${pct}%`;
    if (e.textContent !== n) {
      const less = pct < Number(e.dataset.pct ?? 100);
      e.textContent = n;
      e.dataset.pct = String(pct);
      e.className = 'on';
      if (less) {
        void e.offsetWidth;
        e.className = pct <= 40 ? 'on hit low' : 'on hit';
      }
    } else e.classList.add('on');
  },
  /** The way down, on the title: five stops, those behind you ticked off, those still to come locked. */
  levels(now: Level, open: Level, did: Level[], pick: (l: Level) => void) {
    $('levels').hidden = false;
    const b = document.createElement('b');
    b.textContent = `Level ${now}`;
    $('levelName').replaceChildren(b, ` ${LEVEL[now].name}`);
    $('levels').replaceChildren(
      ...LEVELS.map((l) => {
        const b = document.createElement('button'),
          n = document.createElement('b'),
          shut = l > open && l !== now,
          done = did.includes(l),
          first = `Finish level ${l - 1} first`;
        b.type = 'button';
        n.textContent = String(l);
        b.append(n);
        b.title = shut ? first : `Level ${l}: ${LEVEL[l].name}`;
        b.setAttribute(
          'aria-label',
          shut ? `Level ${l}, locked. ${first}` : `Level ${l}, ${LEVEL[l].name}${done ? ', finished' : ''}`,
        );
        b.setAttribute('aria-pressed', String(l === now));
        b.classList.toggle('did', done);
        b.classList.toggle('shut', shut);
        if (shut)
          n.insertAdjacentHTML(
            'beforeend',
            '<svg class="lock" viewBox="0 0 11 13" aria-hidden="true"><path d="M1.5 5.5h8a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1Z"/><path d="M2.7 6V3.7a2.8 2.8 0 0 1 5.6 0V6" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
          );
        else if (done)
          n.insertAdjacentHTML(
            'beforeend',
            '<svg class="tick" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.6 6.3 5 8.6l4.4-5"/></svg>',
          );
        b.onclick = () => {
          b.blur();
          // Locked, and a click says how to open it.
          if (shut) ui.toast(`Finish level ${l - 1} to open this one`);
          else pick(l);
        };
        return b;
      }),
    );
  },
  /** Easy, Medium or Hard, riding alone: on the title, and in the last email. Not there until you have been all the way. */
  modes(id: 'hard' | 'harder', now: Mode, on: boolean, pick: (m: Mode) => void) {
    const box = $(id);
    box.hidden = !on;
    if (!on) return;
    const head = document.createElement('p'),
      row = document.createElement('div'),
      line = document.createElement('p');
    head.innerHTML = '<b>Difficulty</b>';
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Difficulty');
    line.className = 'line';
    line.textContent = ui.about(now);
    row.append(
      ...MODES.map((m) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = MODE[m].name;
        b.title = MODE[m].line;
        b.setAttribute('aria-pressed', String(m === now));
        b.onclick = () => {
          b.blur();
          pick(m);
        };
        return b;
      }),
    );
    box.replaceChildren(head, row, line);
  },
  about: (m: Mode) => MODE[m].line + (m === 'hard' && !me.gold ? ' Finish all five for a gold bike.' : ''),
  state(s: State) {
    if (s === 'replay' && document.body.dataset.state !== s) ui.count();
    document.body.dataset.state = s;
    if (s !== 'race') ui.press(null); // no keys to press once you are off the bike
    const live = document.body.classList.contains('live');
    $('done').hidden = s !== 'replay' || live;
    if (s !== 'coast') $('ping').classList.remove('on');
    $('watch').hidden = s !== 'watch';
    if (s === 'watch') $('trick').classList.remove('on', 'bad');
    $('lobby').hidden = s !== 'lobby' && s !== 'stage' && !(s === 'replay' && live);
    $('lobby').classList.toggle('wait', s === 'stage'); // no word of who won before the bell
    if (s !== 'count') text('count', '');
  },
  text,
  ready(touch: boolean) {
    text('goText', touch ? 'Tap to drop in' : 'Drop in');
    document.body.classList.toggle('touch', touch);
  },
  plain(line: string) {
    document.body.classList.remove('dared');
    text('dare', '');
    text('motto', line);
    document.title = 'Down Round';
  },
  dare(name: string, time: number, how: string) {
    document.body.classList.add('dared');
    text('dare', `Beat ${name}’s ${clock(time, false)}${how}`);
    document.title = `Beat ${name}’s ${clock(time, false)}${how}`;
  },
  /** `gap`: seconds behind (+) or ahead of a ghost; leave it out to keep what is there. */
  hud(t: number, mph: number, gap?: number | null) {
    text('time', clock(t));
    text('mph', String(Math.round(mph)));
    if (gap === undefined) return;
    if (gap === null) text('gap', '');
    else {
      text('gap', `${gap > 0 ? '+' : '−'}${Math.abs(gap).toFixed(2)}`);
      $('gap').className = gap > 0 ? 'down' : 'up';
    }
  },
  /** Under the clock in a match: the friend to catch, or the one to keep behind you. */
  rival(r: { who: string; gap: number; ahead: boolean } | null) {
    text(
      'gap',
      !r
        ? ''
        : r.gap < 0.15
          ? `Level with ${r.who}`
          : `${r.gap.toFixed(1)} s ${r.ahead ? 'behind' : 'ahead of'} ${r.who}`,
    );
    $('gap').className = r?.ahead ? 'down' : 'up';
  },
  /** How many of the jump's three chevrons are back, drawn at a point on the screen. Null hides them. */
  jump(back: number | null, x = 0, y = 0) {
    const e = $('jump');
    e.classList.toggle('on', back !== null);
    if (back === null) return;
    e.classList.toggle('ready', back === e.children.length);
    e.dataset.back = String(back);
    for (let i = 0; i < e.children.length; i++) e.children[i].classList.toggle('in', i < back);
    e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    // The key for it sits right beside, or on an upright phone just under, where there is room.
    const p = $('press');
    e.classList.toggle('ask', p.matches('.beside.on:not(.done)'));
    if (!p.matches('.beside')) return;
    const under = innerWidth <= 640,
      w = p.offsetWidth,
      left = Math.min(innerWidth - w - 12, under ? x - w / 2 : x + 30),
      top = under ? y + 26 : y - p.offsetHeight / 2;
    p.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
  },
  /** They fly off when you jump, bob when they are all back, and shake when you ask too soon. */
  nudge(how: 'spent' | 'rested' | 'tired') {
    const e = $('jump');
    e.classList.remove('spent', 'rested', 'tired');
    void e.getBoundingClientRect(); // so that the same animation can run twice
    e.classList.add(how);
  },
  /** The latest move, its points, and how long the chain has left. */
  /** `when`: in a match, whether you got there first or how late you were. */
  trick(name: string, pts: number, chain: number, score = 0, when = '') {
    text('trickName', name);
    text(
      'trickPts',
      `+${money(ui.value(score) - ui.value(score - pts))}${chain > 1 ? `  ×${Math.min(5, chain)}` : ''}${when ? `, ${when}` : ''}`,
    );
    const e = $('trick');
    e.classList.remove('go', 'bad');
    clearTimeout(lossT);
    void e.offsetWidth;
    e.classList.add('go', 'on');
  },
  chain(left: number, score: number, chain: number) {
    if (left > 0 || !$('trick').classList.contains('bad')) $('trick').classList.toggle('on', left > 0);
    if (left > 0)
      ($('trick').lastElementChild!.firstElementChild as HTMLElement).style.transform = `scaleX(${left.toFixed(2)})`;
    text('pts', money(ui.value(score)));
    text('mult', chain > 1 ? `×${Math.min(5, chain)}` : '');
  },
  hint(s: string) {
    if (s) text('hint', s);
    $('hint').classList.toggle('on', !!s);
  },
  /** One control, drawn as on the loading card: these keys are down. `done`: that was it. */
  press(skill: Skill | null, down: string[] = [], done = false) {
    const e = $('press');
    if (!skill) return e.classList.remove('on');
    if (e.dataset.skill !== skill) {
      e.dataset.skill = skill;
      e.classList.toggle('beside', skill === 'jump');
      e.style.transform = '';
      e.replaceChildren(document.querySelector(`#teach [data-skill='${skill}']`)!.cloneNode(true));
    }
    e.classList.add('on');
    e.classList.toggle('done', done);
    for (const k of e.querySelectorAll<HTMLElement>('[data-key]'))
      k.classList.toggle('down', down.includes(k.dataset.key!));
  },
  /** The goals at the side of the road. Only what changed is touched, so that a tick lands once. */
  tasks(list: Task[], fresh = false) {
    const box = $('tasks');
    box.hidden = !list.length;
    if (fresh) {
      // New elements start their fade from the top. Asking for a layout here instead would hold up the start of the ride.
      const el = (tag: string, s = '') => Object.assign(document.createElement(tag), { textContent: s }),
        ul = el('ul');
      for (const q of list) {
        const li = el('li');
        li.append(el('span', q.text), el('b'));
        ul.append(li);
      }
      box.replaceChildren(el('p', 'Optional bonuses'), ul);
    }
    const all = box.querySelectorAll('li');
    list.forEach((q, i) => {
      const say = q.done ? (q.paid ? `+${money(q.paid)}` : '') : q.of > 1 ? `${q.have} of ${q.of}` : '',
        b = all[i].lastElementChild!;
      if (b.textContent !== say) b.textContent = say;
      all[i].classList.toggle('done', q.done);
    });
  },
  goals(list: { text: string; done: boolean }[]) {
    $('goals').replaceChildren(
      ...list.map((g) => {
        const li = document.createElement('li');
        li.textContent = g.text;
        if (g.done) li.className = 'done';
        return li;
      }),
    );
  },
  dots(list: { color: string; at: number }[]) {
    const box = $('dots');
    while (box.children.length < list.length) box.append(document.createElement('b'));
    while (box.children.length > list.length) box.lastChild!.remove();
    const h = $('line').clientHeight;
    list.forEach((d, i) => {
      const e = box.children[i] as HTMLElement;
      if (e.style.backgroundColor !== d.color) e.style.background = d.color;
      e.style.transform = `translateY(${(Math.min(1, d.at) * h).toFixed(1)}px)`;
    });
  },
  pop(s: string) {
    const p = $('pop');
    p.textContent = s;
    p.classList.remove('go');
    void p.offsetWidth;
    p.classList.add('go');
  },
  toast(s: string, ms = 2600) {
    const t = $('toast');
    t.textContent = s;
    t.classList.add('on');
    clearTimeout(toastT);
    toastT = window.setTimeout(() => t.classList.remove('on'), ms);
  },
  /** The line at the top of a warm-up: who is here, and how to start. */
  call(s: string | null) {
    const e = $('call');
    e.hidden = !s;
    if (s) text('call', s);
  },
  /** The name field in the room. Empty while the game made your name up. */
  nick(name: string, made: string, ask: boolean) {
    const e = $<HTMLInputElement>('roomName');
    if (document.activeElement === e) return;
    e.value = name;
    e.placeholder = name ? '' : `Your name, or ${made}`;
    if (ask) e.focus({ preventScroll: true });
  },
  /** The bell has rung: the results may come in. */
  rung() {
    $('lobby').classList.remove('wait');
  },
  /** How hard the next match is. Everybody sees it, the host picks it. */
  roomModes(now: Mode, yours: boolean, on: boolean) {
    $('roomMode').hidden = !on;
    if (!on) return;
    for (const m of MODES) {
      const b = $<HTMLButtonElement>(`mode-${m}`);
      b.disabled = !yours;
      b.setAttribute('aria-pressed', String(m === now));
    }
    text('modeLine', ui.about(now));
  },
  /** Everybody in the match. `live`: how somebody still riding is doing right now. `typed`: the name you are still writing. `best`: no match of yours ended higher. */
  room(
    s: RoomState,
    live: (id: number) => { score: number; down: number } | null,
    typed: string | null = null,
    best = false,
  ) {
    const mine = s.players.find((p) => p.id === s.you),
      here = s.players.filter((p) => !p.away),
      others = here.filter((p) => p.id !== s.you),
      riding = others.filter((p) => p.racing && !p.fin && !p.out),
      next = nextLevel(s.level),
      host = s.players.find((p) => p.id === s.host),
      lobby = s.phase === 'lobby',
      few = here.length < MIN_PLAYERS,
      names = (l: { name: string }[]) => (l.length > 2 ? `${l.length} friends` : l.map((p) => p.name).join(' and ')),
      worthOf = (pts: number) => worth(pts / SPREAD) * ui.pays;
    const rows = s.players.map((p) => {
      const on = s.phase === 'race' && p.racing && !p.fin && !p.out,
        l = on || lobby ? live(p.id) : null,
        pts = on && l ? p.base + points(l.score, -1, s.level) : p.total,
        falls = p.falls ? `, ${p.falls} ${p.falls === 1 ? 'fall' : 'falls'}` : '',
        won = p.wins ? `${p.wins} ${p.wins === 1 ? 'win' : 'wins'}` : '';
      let what = '';
      if (p.away) what = 'Getting back in';
      else if (lobby) what = l && l.down > 0.002 ? 'Warming up' : p.id === s.host ? 'Host' : 'Here';
      else if (on) what = l ? `${Math.round(l.down * 100)}% down` : 'Riding';
      else if (p.fin) what = `${p.place === 0 ? 'First down, ' : ''}${clock(p.fin)}${falls}`;
      else if (p.out) what = `Ran out of time${falls}`;
      else what = 'In from the next level';
      return {
        p,
        name: (p.id === s.you && typed) || p.name,
        pts,
        what,
        right: lobby ? won : money(worthOf(pts)),
        won: s.phase === 'final' ? won : '',
      };
    });
    if (!lobby) rows.sort((a, b) => b.pts - a.pts || a.p.id - b.p.id);
    const top = rows[0],
      second = rows[1],
      tied = rows.length > 1 && top.pts === second.pts,
      secs = s.next === null ? '' : ` (${Math.max(0, Math.ceil((s.next - (performance.now() - s.at)) / 1000))})`;
    let title = others.length > 1 ? 'Race your friends' : 'Race a friend',
      line = few
        ? 'Send them the link. As soon as they open it, you are on the same street, and you race down it together.'
        : 'Five levels. Getting there first, and fast, pays more. The highest valuation at the IPO wins.',
      go = 'Copy invite link',
      off = false;
    if (lobby) {
      if (!few) {
        off = s.host !== s.you;
        go = off ? `${host?.name ?? 'The host'} starts the match` : 'Start the match';
      }
    } else if (s.phase === 'final') {
      title = tied ? 'A tie at the top' : top.p.id === s.you ? 'You win the match' : `${top.p.name} wins the match`;
      line = tied
        ? 'The bankers have never seen this.'
        : second
          ? `${money(worthOf(top.pts))} at the IPO, ahead of ${second.p.id === s.you ? 'your' : `${second.p.name}’s`} ${money(worthOf(second.pts))}.`
          : `${money(worthOf(top.pts))} at the IPO.`;
      if (best) line += ' Your best match so far.';
      if (!few) {
        off = !!mine?.ready;
        go = `${off ? `Waiting for ${names(others.filter((p) => !p.ready))}` : 'Rematch'}${secs}`;
      }
    } else {
      title = `Level ${s.level} of ${LEVELS.length}${s.mode === 'medium' ? '' : `, ${MODE[s.mode].name}`}`;
      const late = !mine?.racing && s.phase === 'race';
      line = late
        ? 'You are in from the next level.'
        : riding.length && s.phase === 'race'
          ? `${names(riding)} ${riding.length > 1 ? 'are' : 'is'} still riding.`
          : next && weight(next) > 1
            ? 'The IPO counts double. Anyone can still win this.'
            : tied
              ? 'Neck and neck.'
              : `${top.p.id === s.you ? 'You lead' : `${top.p.name} leads`} by ${money(worthOf(top.pts) - worthOf(second?.pts ?? 0))}.`;
      off = !!mine?.ready || !next;
      go = !next
        ? `Waiting for ${names(riding) || 'the last one'}`
        : off
          ? `Ready${secs}`
          : `Ready for level ${next}${secs}`;
    }
    text('roomTitle', title);
    text('roomLine', line);
    const b = $<HTMLButtonElement>('roomGo');
    text('roomGo', go);
    b.disabled = off;
    ui.roomModes(s.want, s.host === s.you, lobby || (s.phase === 'final' && !few));
    $('roomNick').hidden = !lobby;
    $('roomWarm').hidden = !lobby;
    $('roomWatch').hidden = s.phase !== 'race' || !riding.length;
    $('roomCopy').hidden = (lobby || s.phase === 'final') && few;
    // The list is only drawn again when something in it has changed.
    const key = JSON.stringify([s.phase, s.you, rows.map((r) => [r.p.id, r.name, r.p.ready, r.what, r.right, r.won])]);
    if (key === rowsKey) return;
    rowsKey = key;
    $('peers').replaceChildren(
      ...rows.map((r, i) => {
        const li = el('<li><em></em><i></i><p><b></b><small></small></p><span></span></li>'),
          put = (q: string, v: string) => (li.querySelector(q)!.textContent = v);
        li.classList.toggle('you', r.p.id === s.you);
        li.classList.toggle('ready', r.p.ready);
        li.classList.toggle('away', r.p.away);
        li.querySelector('i')!.style.background = r.p.color;
        put('em', lobby ? '' : String(i + 1));
        put('b', r.name + (r.p.id === s.you ? ' (you)' : ''));
        put('small', [r.what, r.p.ready ? 'ready' : '', r.won].filter(Boolean).join(', '));
        put('span', r.right);
        return li;
      }),
    );
  },
  board(rows: BoardRow[], riders: number, pick: (r: BoardRow) => void) {
    const ol = $('rows');
    ol.replaceChildren();
    rows.forEach((r, i) => {
      const li = document.createElement('li'),
        b = document.createElement('button'),
        n = document.createElement('b'),
        s = document.createElement('span'),
        e = document.createElement('em');
      n.textContent = String(i + 1);
      s.textContent = r.name;
      e.textContent = clock(r.ms / 1000);
      b.append(n, s, e);
      b.onclick = () => pick(r);
      li.append(b);
      ol.append(li);
    });
    $('boardNote').textContent = rows.length
      ? `${riders} ${riders === 1 ? 'rider' : 'riders'} so far. Pick one to race their ghost.`
      : 'No runs yet. Set the first time.';
  },
};
