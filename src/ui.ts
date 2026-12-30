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

export const ui = {
  /** What the headline does to every dollar on screen. */
  rate: 1,
  /** The result is an email: the same buttons and fields, put where a mail window has them. */
  inbox() {
    const box = $('done'),
      el = (html: string) => {
        const t = document.createElement('template');
        t.innerHTML = html.trim();
        return t.content.firstElementChild as HTMLElement;
      },
      letter = el('<div id="letter"></div>'),
      acts = el('<div id="acts"></div>');
    const from = el(
        '<div id="from"><span id="face"></span><p><b id="sender"></b><span id="addr"></span></p><time id="when"></time><div id="to"></div></div>',
      ),
      label = box.querySelector('label')!;
    label.textContent = 'to';
    from.querySelector('#to')!.append(label, $('name'));
    letter.append(
      $('verdict'),
      from,
      el('<div id="mail"></div>'),
      el('<dl id="deal"></dl>'),
      $('cta'),
      $('stats'),
      $('goals'),
      el('<p id="sign"></p>'),
      $('clip'),
      el('<p id="legal"></p>'),
    );
    acts.append($('again'), $('share'));
    $('final').hidden = true;
    box.replaceChildren(
      el(
        '<div id="bar3" aria-hidden="true"><i class="back"></i><i class="box"></i><i class="bin"></i><i class="dot"></i><span>1 of 1</span></div>',
      ),
      letter,
      acts,
      $('final'),
    );
    box.setAttribute('aria-label', 'Email with your result');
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
    $('deal').replaceChildren(
      ...m.deal.flatMap(([k, v, was]) => {
        const a = document.createElement('dt'),
          b = document.createElement('dd');
        a.textContent = k;
        if (was) {
          const s = document.createElement('s');
          s.textContent = was;
          b.append(s, ' ');
        }
        b.append(v);
        return [a, b];
      }),
    );
    const b = document.createElement('b'),
      r = document.createElement('span');
    b.textContent = first;
    r.textContent = `${who.role}, cartoon edition`;
    $('sign').replaceChildren(b, r);
    text('legal', `Parody. ${who.name} did not write this and Y Combinator did not send it.`);
    $('letter').scrollTop = 0;
  },
  /** One more line at the end of the email, for something that was still in the air when it was written. */
  ps(s: string) {
    const p = document.createElement('p');
    p.textContent = s;
    $('mail').append(p);
  },
  /** The banner that drops in when the email arrives. */
  ping(name: string, subject: string, face: HTMLCanvasElement) {
    const e = $('ping'),
      p = document.createElement('p'),
      b = document.createElement('b');
    b.textContent = name;
    p.append(b, subject);
    face.className = '';
    const c = document.createElement('canvas');
    c.width = c.height = 120;
    c.getContext('2d')!.drawImage(face, 0, 0, 120, 120);
    e.replaceChildren(c, p);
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
          b.disabled = true;
          const s = document.createElement('small');
          s.textContent = `Finish level ${l - 1} first`;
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
    $('done').hidden = s !== 'replay';
    if (s !== 'coast') $('ping').classList.remove('on');
    $('lobby').hidden = s !== 'lobby';
    if (s !== 'count') text('count', '');
  },
  text,
  ready(touch: boolean) {
    text('goText', touch ? 'Tap to drop in' : 'Drop in');
    text(
      'keys',
      touch
        ? 'Hold a side to steer, both sides to skid. Swipe up to jump.'
        : 'Any key to start. Arrows or A D steer, up tucks, down brakes. Space jumps, shift skids.',
    );
  },
  plain(line: string) {
    document.body.classList.remove('dared');
    text('dare', line);
    document.title = 'Down Round';
  },
  dare(name: string, time: number) {
    document.body.classList.add('dared');
    text('dare', `Beat ${name}’s ${clock(time, false)}`);
    document.title = `Beat ${name}’s ${clock(time, false)}`;
  },
  hud(t: number, mph: number, gap: number | null, charge: number, sliding: boolean) {
    text('time', clock(t));
    text('mph', String(Math.round(mph)));
    if (gap === null) text('gap', '');
    else {
      text('gap', `${gap > 0 ? '+' : '−'}${Math.abs(gap).toFixed(2)}`);
      $('gap').className = gap > 0 ? 'down' : 'up';
    }
    $('charge').classList.toggle('on', sliding);
    if (sliding) ($('charge').firstElementChild as HTMLElement).style.transform = `scaleX(${charge.toFixed(2)})`;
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
