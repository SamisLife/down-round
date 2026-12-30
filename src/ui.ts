import type { BoardRow, RoomState } from './net.ts';
import { LEVEL, money, worth, type Letter } from './place.ts';
import { LEVELS, type Level } from '../shared/course.ts';
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const clock = (s: number, cents = true) => {
  const c = Math.floor(s * 100 + 1e-6),
    m = Math.floor(c / 6000),
    r = c % 6000;
  return `${m}:${String(Math.floor(r / 100)).padStart(2, '0')}${cents ? '.' + String(r % 100).padStart(2, '0') : ''}`;
};
export type Skill = 'steer' | 'jump' | 'fast' | 'brake' | 'flip' | 'spin';
export type State = 'loading' | 'ready' | 'race' | 'coast' | 'replay' | 'lobby' | 'count';
const last = new Map<string, string>();
const text = (id: string, v: string) => {
  if (last.get(id) !== v) {
    last.set(id, v);
    $(id).textContent = v;
  }
}; // skip DOM writes that change nothing
let toastT = 0,
  pingT = 0,
  crewT = 0;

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
      $('cta'),
      $('stats'),
      $('goals'),
      el('<p id="sign"></p>'),
      $('clip'),
      el('<p id="legal"></p>'),
    );
    acts.append($('again'), $('share'));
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
    line = 'Your YC partners today. One fall and it’s over',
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
    if (list.length) {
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
  /** The level buttons, on the title and in the lobby. */
  levels(id: 'levels' | 'roomLevels', now: Level, open: Level, pick: (l: Level) => void) {
    $(id).hidden = false;
    $(id).replaceChildren(
      ...LEVELS.map((l) => {
        const b = document.createElement('button'),
          n = document.createElement('b'),
          t = document.createElement('span');
        b.type = 'button';
        n.textContent = String(l);
        t.textContent = LEVEL[l].name;
        b.append(n, t);
        if (l > open && l !== now) {
          const first = `Finish level ${l - 1} first`;
          b.title = first;
          b.setAttribute('aria-label', `Level ${l}, locked. ${first}`);
          if (id === 'levels') {
            // Locked, and a click says how to open it.
            b.classList.add('shut');
            b.insertAdjacentHTML(
              'beforeend',
              '<svg class="lock" viewBox="0 0 11 13" aria-hidden="true"><path d="M1.5 5.5h8a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1Z"/><path d="M2.7 6V3.7a2.8 2.8 0 0 1 5.6 0V6" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
            );
            b.onclick = () => {
              b.blur();
              ui.toast(`Finish level ${l - 1} to open this one`);
            };
            b.setAttribute('aria-pressed', 'false');
            return b;
          }
          b.disabled = true;
          const s = document.createElement('small');
          s.textContent = first;
          b.append(s);
        }
        b.setAttribute('aria-pressed', String(l === now));
        b.onclick = () => {
          b.blur();
          pick(l);
        };
        return b;
      }),
    );
  },
  state(s: State) {
    document.body.dataset.state = s;
    if (s !== 'race') ui.press(null); // no keys to press once you are off the bike
    $('done').hidden = s !== 'replay';
    if (s !== 'coast') $('ping').classList.remove('on');
    $('lobby').hidden = s !== 'lobby';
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
  dare(name: string, time: number) {
    document.body.classList.add('dared');
    text('dare', `Beat ${name}’s ${clock(time, false)}`);
    document.title = `Beat ${name}’s ${clock(time, false)}`;
  },
  hud(t: number, mph: number, gap: number | null) {
    text('time', clock(t));
    text('mph', String(Math.round(mph)));
    if (gap === null) text('gap', '');
    else {
      text('gap', `${gap > 0 ? '+' : '−'}${Math.abs(gap).toFixed(2)}`);
      $('gap').className = gap > 0 ? 'down' : 'up';
    }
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
  trick(name: string, pts: number, chain: number, score = 0) {
    text('trickName', name);
    text(
      'trickPts',
      `+${money((worth(score) - worth(score - pts)) * ui.rate)}${chain > 1 ? `  ×${Math.min(5, chain)}` : ''}`,
    );
    const e = $('trick');
    e.classList.remove('go');
    void e.offsetWidth;
    e.classList.add('go', 'on');
  },
  chain(left: number, score: number, chain: number) {
    $('trick').classList.toggle('on', left > 0);
    if (left > 0)
      ($('trick').lastElementChild!.firstElementChild as HTMLElement).style.transform = `scaleX(${left.toFixed(2)})`;
    text('pts', money(worth(score) * ui.rate));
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
  room(s: RoomState) {
    text('roomCode', s.code);
    const ol = $('peers');
    ol.replaceChildren();
    const done = s.players.some((p) => p.fin);
    for (const p of [...s.players].sort((a, b) => (a.fin || 1e9) - (b.fin || 1e9))) {
      const li = document.createElement('li'),
        i = document.createElement('i'),
        n = document.createElement('b'),
        t = document.createElement('span');
      i.style.background = p.color;
      n.textContent = p.name + (p.id === s.you ? ' (you)' : '');
      t.textContent = p.fin ? clock(p.fin) : p.out ? 'crashed' : p.racing ? 'riding' : '';
      li.append(i, n, t);
      ol.append(li);
    }
    const b = $<HTMLButtonElement>('roomGo');
    b.disabled = s.phase !== 'lobby';
    b.textContent =
      s.phase !== 'lobby'
        ? 'Race in progress'
        : done
          ? 'Race again'
          : s.players.length < 2
            ? 'Start alone, or wait'
            : 'Start the race';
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
