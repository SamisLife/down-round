// Every word on the page that belongs to 20th Street: names, prices, and the emails.
import type { HillId, Level, Mode, News } from '../shared/course.ts';
import { board } from '../shared/course.ts';
import { beyond, money } from '../shared/money.ts';
import type { Why } from '../shared/physics.ts';
import type { Storm } from '../shared/storm.ts';
import type { Tally } from './goals.ts';

export const HILL: HillId = '20th';
export const PLACE = {
  street: '20th St',
  bin: '/data/20th.bin',
  light: '/data/20th-light.webp',
  pace: (l: Level) => `/data/${board(l)}.ghost`,
  print: '20TH ST',
  bot: 'The Incumbent (bot)',
  race: 'Join my batch: race me down 20th St to Y Combinator, live',
};

/** The levels: what they are called, the line under the title, and what a friend is asked to beat. */
export const LEVEL: Record<Level, { name: string; dare: string; where: string }> = {
  1: { name: 'The Application', dare: '20th Street, the Y Combinator one', where: 'down 20th St' },
  2: { name: 'The Interview', dare: 'Seven questions. Ride into the right answer', where: 'through the YC interview' },
  3: { name: 'The Batch', dare: 'Runaway carts, loose whales, and chat is watching', where: 'through the YC batch' },
  4: { name: 'Series A', dare: 'Sign green, dodge red, mind the fog', where: 'through the fog to my Series A' },
  5: { name: 'IPO', dare: 'Night ride. Jump the bears, ring the bell', where: 'down the stock chart to my IPO' },
};
/** How hard a match is: what it is called, and what the lobby says about it. */
export const MODE: Record<Mode, { name: string; line: string }> = {
  easy: { name: 'Easy', line: 'Friends and family round. Quieter streets, politer investors, smaller valuations.' },
  medium: { name: 'Medium', line: 'Seed round. The street you know.' },
  hard: {
    name: 'Hard',
    line: 'Down market. Rain, floods, earthquakes and asteroids. Pays 1.5 times as much.',
  },
};
/** On hard, said while it counts down: fair warning. The first word is what falls, `storm` names the rest. */
const TWIST: Record<Level, string> = {
  1: 'a wrong-way Dasher',
  2: 'answers that show up late',
  3: 'whales that brake for nothing',
  4: 'green sheets with fine print',
  5: 'bears that see you coming',
};
export const twist = (l: Level, w?: Storm) =>
  `Asteroids, ${[...(w?.floods.length ? ['a flood'] : []), ...(w?.cracks.length ? ['an earthquake'] : []), ...(w?.gusts.length ? ['crosswinds'] : [])].slice(0, 2).join(', ')} and ${TWIST[l]}`;
/** The front page of the day, and what it does to your ride. */
export const PAPER: Record<Exclude<News, ''>, { head: string; sub: (l: Level) => string }> = {
  winter: {
    head: 'Crypto winter hits San Francisco',
    sub: (l) => (l === 1 ? 'Slippery road. The coins are not getting up' : 'Snow on 20th Street. The road is slippery'),
  },
  rush: {
    head: 'Lunch rush: entire city orders at once',
    sub: (l) => (l === 1 ? 'Twice as many Dashers' : 'Dashers everywhere'),
  },
  ai: { head: 'Everything is AI now', sub: () => 'You are worth 10 times more, until the bubble pops' },
  down: { head: 'Markets fall before breakfast', sub: () => 'Down round: you start at half the valuation' },
};
/** Dollars: the standard deal to start with, doubling every 600 points. Past a Decacorn it gets harder, as it does: no more doubling, but steps that stay about as big. */
export const worth = (score: number) => {
  const v = 5e5 * 2 ** (Math.max(0, score) / 600);
  return v <= 1e10 ? v : beyond(Math.log2(v / 1e10));
};
/** What a share opens at: about $20 for a company worth a billion, more for a bigger one, with as many shares as that takes. */
export const listing = (v: number) => {
  const p = Math.max(1, 20 * (Math.max(v, 1) / 1e9) ** 0.32),
    n = v / p;
  return {
    price: `$${p.toFixed(2)}`,
    shares:
      n >= 1e9
        ? `${(n / 1e9).toFixed(1)} billion`
        : n >= 1e6
          ? `${Math.round(n / 1e6)} million`
          : `${Math.max(1, Math.round(n / 1e3))},000`,
  };
};
export { money };
export const stage = (v: number) =>
  v >= 1e10 ? 'Decacorn' : v >= 1e9 ? 'Unicorn' : v >= 1e7 ? 'Ramen Profitable' : '';
const next = (v: number) =>
  v >= 1e10
    ? ''
    : v >= 1e9
      ? 'Decacorn starts at $10B.'
      : v >= 1e7
        ? 'Unicorn starts at $1B.'
        : 'Ramen Profitable starts at $10M.';

/** The letter you get at the end. `mood` is the face at the top of it. */
export interface Letter {
  subject: string;
  mood: 'happy' | 'meh' | 'angry';
  body: string[];
  /** The button in the email that takes you on. */
  next?: { level: Level; label: string; /** And how hard it should be. */ pick?: boolean };
}
/** What the letter wants to know about the ride. `peak`: what you were worth just before the bubble popped. */
export interface Ride {
  judged: number;
  boxed: boolean;
  /** Level 1: how the Reddit post did. 1 up, -1 down, 0 ignored. */
  vote?: 1 | 0 | -1;
  knocks: number;
  right: number;
  asked: number;
  peak: number;
  /** Level 4: percent still yours, and what you signed. */
  own?: number;
  good?: number;
  bad?: number;
  /** Level 5: went through the opening bell. */
  rang?: boolean;
  mode?: Mode;
  /** This was the last of all five on hard. */
  gold?: boolean;
}
export function email(level: Level, name: string, t: Tally, r: Ride): Letter {
  const v = t.value,
    s = stage(v),
    hi = `Hi ${name},`,
    rank = s === 'Unicorn' ? 'a Unicorn' : s === 'Decacorn' ? 'a Decacorn' : 'Ramen Profitable';
  const bump = r.knocks ? 'About that bump on the way down: we have decided to call it networking.' : '',
    pop =
      r.peak > v * 1.5
        ? `You were worth ${money(r.peak)} for a while there. Then the bubble popped. We all saw it.`
        : '';
  if (level === 5) {
    const { price: p, shares } = listing(v);
    const last = `There is no level six. ${
        r.gold
          ? 'You did all five in a down market, so we had your bike dipped in gold. Please don’t scratch it.'
          : r.mode === 'hard'
            ? 'You went public in a storm. We watched from indoors.'
            : r.mode === 'easy'
              ? 'That was the friends and family round. The real street is still out there.'
              : 'But second-time founders get to choose how hard it is.'
      }`,
      go = { level: 1 as Level, label: 'Start another startup', pick: true };
    if (!r.rang)
      return {
        subject: 'You’re public. Nobody heard',
        mood: 'meh',
        next: go,
        body: [
          hi,
          `You are a public company, worth ${money(v)}, at ${p} a share. There was one thing to do tonight. It was a bell. It was nine metres wide.`,
          pop || bump || 'Someone from the exchange tapped it with a pen afterwards. The clip has four views.',
          last,
        ],
      };
    return {
      subject: 'Congratulations, you’re public',
      mood: 'happy',
      next: go,
      body: [
        hi,
        s
          ? `Trading opened at ${p} a share, on ${shares} shares. That makes the company worth ${money(v)}, and you ${rank}. Strangers agree.`
          : `Trading opened at ${p} a share, on ${shares} shares. That makes the company worth ${money(v)}. ${next(v)}`,
        pop ||
          bump ||
          'Most founders ring the bell with a small hammer. The exchange has asked us who is paying for theirs.',
        'It started with an application, on this same hill. We always said we saw it coming. We have edited the notes to match.',
        last,
      ],
    };
  }
  if (level === 1) {
    const go = { level: 2 as Level, label: 'Start the interview' };
    if (s)
      return {
        subject: 'Congratulations, you have an interview',
        mood: 'happy',
        next: go,
        body: [
          hi,
          `We watched you come down 20th Street, and we would like to meet you. You raised at ${money(v)}. That makes you ${rank}.${next(v) ? ` ${next(v)}` : ''}`,
          pop ||
            bump ||
            (r.vote
              ? r.vote > 0
                ? 'We saw your post on Reddit. Half of the upvotes were us.'
                : 'We read the comments under your Reddit post. We are so sorry.'
              : 'Thank you for riding around us, and not through us.'),
          'The interview is ten minutes, on bikes. We ask, you steer.',
        ],
      };
    return {
      subject: 'You have an interview, somehow',
      mood: 'meh',
      next: go,
      body: [
        hi,
        `Thank you for applying. At ${money(v)} we had our doubts. ${pop || (r.boxed ? 'We also found you in the cardboard box.' : 'We liked the team, less so the tricks.')}`,
        'Come to the interview anyway. We had a cancellation.',
      ],
    };
  }
  if (level === 2) {
    const wrong = r.asked - r.right,
      go = { level: 3 as Level, label: 'Start the batch' };
    return {
      subject: wrong > 1 ? 'You’re in. We argued about it' : 'Congratulations, you’re in',
      mood: wrong > 1 ? 'meh' : 'happy',
      next: go,
      body: [
        hi,
        wrong
          ? `You got ${r.right} of ${r.asked} right. ${wrong > 1 ? 'One of us voted no. The other one had already bought you a hoodie.' : 'We enjoyed the wrong one most, and have been repeating it to each other all day.'}`
          : `You got all ${r.asked} right, on a bicycle, going downhill. Most founders can’t do it sitting down.`,
        `We would like to fund you. You raised at ${money(v)}${s ? `, which makes you ${rank}` : ''}.${pop ? ` ${pop}` : bump ? ` ${bump}` : ''}`,
        'The batch starts now. There are a few other companies on the road.',
      ],
    };
  }
  if (level === 4) {
    const own = r.own ?? 100,
      g = r.good ?? 0,
      one =
        own >= 100
          ? g
            ? 'You still own all of it, which our lawyer says cannot happen. She has asked to meet you.'
            : 'You didn’t sign a single thing. In fog like that, it might be the smartest round we have ever seen.'
          : own >= 70
            ? 'You own 70% of it. One of those sheets was red. We all sign one. It goes in the memoir.'
            : 'You own 40% of it. The investors own the rest, the chairs, and a say in your haircut.';
    return {
      subject:
        own >= 100
          ? 'Congratulations on your Series A'
          : own >= 70
            ? 'You closed your Series A. Mostly'
            : 'You closed. Then we read the paperwork',
      mood: own >= 70 ? 'happy' : 'meh',
      next: { level: 5, label: 'Go public' },
      body: [
        hi,
        `You came out of the fog with a company worth ${money(v)}.${s ? ` That makes you ${rank}.` : ` ${next(v)}`} ${one}`,
        pop ||
          (r.knocks
            ? 'Two investors have asked us about their bikes. We told them you move fast.'
            : 'The investors are still out there, waving. Please don’t make eye contact.'),
        'Next comes the IPO. It’s tonight. There is a bell, there are some bears, and somebody has built a ramp.',
      ],
    };
  }
  return {
    subject: 'You survived the batch',
    mood: s ? 'happy' : 'meh',
    next: { level: 4, label: 'Raise your Series A' },
    body: [
      hi,
      `Three months, ${r.judged ? `${r.judged} out of 10 at Demo Day` : 'no Demo Day to speak of'}, and you raised at ${money(v)}.${s ? ` That makes you ${rank}.` : ` ${next(v)}`}`,
      pop || bump || 'You were nearly run over by your own batchmates. That is most of the programme.',
      'Next comes your Series A. Every investor in town has heard about you, and it’s foggy out. Read before you sign.',
    ],
  };
}
/** What you ran into. A wall is a railing on the bridge, and an office wall indoors. */
export type Crash = Why | 'railing' | 'office';
/** What you were worth, and how hard you hit. */
export interface Wreckage {
  value: number;
  mph: number;
}
/** One set of letters per way to fall off: subject, face, what the clip calls it, what pops up on screen, how you own up to it when you share, and the letters. */
const FALLS: Record<
  Crash,
  {
    subject: string;
    mood: 'meh' | 'angry';
    reason: string;
    pop: string;
    own: string;
    tip: string;
    say: (mph: string, worth: string, price: string) => [string, string][];
  }
> = {
  friend: {
    subject: 'Co-founder trouble',
    mood: 'meh',
    reason: 'Pushed off by a friend',
    pop: 'You got pushed off!',
    own: 'got pushed off by a friend',
    tip: 'You can push back, you know.',
    say: (mph, v) => [
      [
        'Most startups die because the founders fight.',
        `Yours died of an elbow, at ${mph}. We had not seen that one before.`,
      ],
      [
        `You were worth ${v}, and you had a friend.`,
        'Pick your co-founders carefully. Then keep an arm’s length from them.',
      ],
      [
        'We ask every founder: how well do you know each other?',
        `Well enough, it seems, to know where to push at ${mph}.`,
      ],
    ],
  },
  partner: {
    subject: 'We’re not moving forward',
    mood: 'angry',
    reason: 'Ran over a partner',
    pop: '',
    own: 'ran over a YC partner',
    tip: 'Please go around next time.',
    say: (mph, v) => [
      [
        `Thank you for your application. It arrived at ${mph}, in the side of my bike.`,
        'We will not be moving forward. Neither will my front wheel.',
      ],
      [
        `I was going to offer you ${v}. Then you ran me over.`,
        'We tell founders to move fast and break things. We did not mean us.',
      ],
      [
        `We look for founders who run through walls. You ran through me, at ${mph}.`,
        'After careful consideration, and an ice pack, the answer is no.',
      ],
    ],
  },
  dasher: {
    subject: 'That was my lunch',
    mood: 'angry',
    reason: 'Hit a Dasher',
    pop: 'You hit a Dasher!',
    own: 'took out a Dasher',
    tip: 'You can jump over them, you know.',
    say: (mph, v) => [
      [
        'The Dasher you just hit was carrying my burrito.',
        'I watched the little scooter on the map. It was two minutes away. Then it was lying on its side.',
      ],
      [
        `You met a delivery scooter at ${mph}. My lunch is now a street food.`,
        `I was about to wire you ${v}. I have wired it to the Dasher.`,
      ],
      [
        'We funded DoorDash so that food would come to us. You have found a way to stop it.',
        'I am hungry, and I am the one who reads the applications.',
      ],
    ],
  },
  car: {
    subject: 'That car was parked',
    mood: 'meh',
    reason: 'Hit a parked car',
    pop: 'It was parked!',
    own: 'hit a parked car',
    tip: 'Cars can be jumped too. Aim for the roof.',
    say: (mph) => [
      [
        `You hit a parked car at ${mph}. It has been there since Tuesday.`,
        'We ask founders to see around corners. This one was on a straight road.',
      ],
      [
        'We ask every founder what surprised them most. We did not expect “a parked car”.',
        'The car showed great stability under pressure. We have invited it to interview.',
      ],
      [
        'Your growth was impressive until it met a hatchback.',
        'The hatchback has not grown at all in years, and it still beat you.',
      ],
    ],
  },
  wall: {
    subject: 'It’s a figure of speech',
    mood: 'meh',
    reason: 'Rode into a wall',
    pop: 'That’s a wall!',
    own: 'rode into a wall',
    tip: 'The road is the grey part.',
    say: (mph) => [
      [
        'We like founders who run through walls. It is a figure of speech.',
        `You tried it at ${mph}. The wall has asked us to stop saying it.`,
      ],
      [
        'You found a wall and gave it everything you had.',
        'We admire the focus. We would like to see it pointed at the road.',
      ],
      [
        'Every startup hits a wall. Most take eighteen months.',
        'You are very early. We usually mean that as a compliment.',
      ],
    ],
  },
  railing: {
    subject: 'Re: the bridge railing',
    mood: 'meh',
    reason: 'Hit the bridge railing',
    pop: 'That’s a railing!',
    own: 'hit a bridge railing',
    tip: 'The middle of the bridge is free.',
    say: (mph) => [
      [
        `You hit the bridge railing at ${mph}.`,
        'It is the only thing on this hill that was built to catch founders. It is also the only thing with product-market fit.',
      ],
      [
        'We always ask about your runway. Yours had a railing on both sides, and you still ran out of it.',
        'We don’t see how to fund that.',
      ],
    ],
  },
  office: {
    subject: 'About our wall',
    mood: 'angry',
    reason: 'Hit the office wall',
    pop: 'We just painted that!',
    own: 'rode into the wall of the YC office',
    tip: 'So close. Aim for the stage.',
    say: (mph) => [
      [
        'You made it into our office. Very few people do. Then you hit the wall.',
        `We had just painted it. It now has a founder-shaped dent, taken at ${mph}.`,
      ],
      [
        'We have an open door. It is thirteen metres wide.',
        'You rode through it, and then into the part that is not a door.',
      ],
    ],
  },
  pole: {
    subject: 'The pole is fine',
    mood: 'meh',
    reason: 'Hit a pole',
    pop: 'That’s a pole!',
    own: 'hit a pole',
    tip: 'Look where you want to go.',
    say: (mph) => [
      [
        'We tell founders to pick one thing and focus on it. You picked a pole.',
        `You did not look away once, all the way to ${mph}.`,
      ],
      [
        'This street is eleven metres wide. The pole is fifteen centimetres.',
        'With odds like that you should be in crypto.',
      ],
      [
        'We looked for traction. The pole had it. You did not.',
        'The pole is fine, by the way. Nobody asked, so I thought you should know.',
      ],
    ],
  },
  tree: {
    subject: 'Money does not grow there',
    mood: 'meh',
    reason: 'Hit a tree',
    pop: 'That’s a tree!',
    own: 'hit a tree',
    tip: 'Seed rounds are down the road, not up a tree.',
    say: (mph) => [
      [
        'You told us you were raising a seed round. We did not think you meant this.',
        `You went into the tree at ${mph}. It has been growing steadily for forty years. You have not.`,
      ],
      [
        'We like founders who branch out. You did it with your face.',
        'The tree has shown slow, steady growth and has never missed a quarter. We are now talking to the tree.',
      ],
      [
        'We asked for the root cause. It turns out that it has actual roots.',
        `Nobody here had seen anyone hug a tree at ${mph} before.`,
      ],
    ],
  },
  cart: {
    subject: 'Your groceries have arrived',
    mood: 'meh',
    reason: 'Hit a runaway cart',
    pop: 'Clean-up on 20th!',
    own: 'was taken out by a shopping cart',
    tip: 'Carts can be jumped. So can most problems.',
    say: (mph, v) => [
      [
        `You met a shopping cart at ${mph}. It had no driver, no brakes and forty carrots.`,
        'It is still growing faster than you are.',
      ],
      [
        'Your order has been substituted. You asked for “funding”. We have sent a cart.',
        `It would have been ${v}. The carrots are ripe, if that helps.`,
      ],
      [
        'Instacart will get your groceries to you in under an hour. This one took eleven seconds.',
        'Please rate your delivery. Your collarbone already has.',
      ],
    ],
  },
  whale: {
    subject: 'It worked on my machine',
    mood: 'meh',
    reason: 'Hit a Docker whale',
    pop: 'Whale!',
    own: 'hit a whale full of containers',
    tip: 'They stop when they feel like it. Leave some room.',
    say: (mph) => [
      [
        `You hit a whale at ${mph}. We ran the same hill here and it was fine.`,
        'We are closing this as “cannot reproduce”.',
      ],
      ['Everything you need to survive was inside the containers.', 'You were outside the containers.'],
      [
        'The whale is fully isolated from its surroundings. It has not noticed you.',
        'We have restarted you. That usually helps.',
      ],
    ],
  },
  answer: {
    subject: 'We have no further questions',
    mood: 'angry',
    reason: 'Three wrong answers',
    pop: 'Interview over!',
    own: 'answered three questions wrong at my YC interview',
    tip: 'The right answer is usually the small, true one.',
    say: (_, v) => [
      [
        'You had ten minutes. You were wrong for all of them.',
        'It takes some courage to ride into three wrong answers at that speed. We are not looking for courage.',
      ],
      [
        `We had ${v} ready. Then you started talking.`,
        'We have written your answers on the wall of the kitchen. People are stopping to read them.',
      ],
      [
        'Thank you for coming in. We learned a lot about you, all of it at the third door.',
        'We wish you luck with whichever of those three companies you go on to start.',
      ],
    ],
  },
  terms: {
    subject: 'The board has met',
    mood: 'angry',
    reason: 'Signed three bad term sheets',
    pop: 'You’ve been replaced!',
    own: 'signed away my own startup, on a bike',
    tip: 'Green paper is good. Red paper comes looking for you.',
    say: (mph, v) => [
      [
        'You own 10% of your company. The board met without you this morning. It was a short meeting.',
        'Your new CEO starts on Monday. He is somebody’s nephew. He has asked for your bike.',
      ],
      [
        `Your company is worth ${v}. After preferences, participation and page 94, your share is a tote bag.`,
        'We tell founders to read before they sign. We say it on day one, and we say it slowly.',
      ],
      [
        `You signed three bad term sheets at ${mph}, in fog, without stopping. Our lawyer had to sit down.`,
        'She has now stood up again, and would like it noted that she was never copied in.',
      ],
    ],
  },
  bear: {
    subject: 'It’s a bear market',
    mood: 'meh',
    reason: 'Hit a bear',
    pop: 'Bear market!',
    own: 'rode into a bear market',
    tip: 'Bears can be jumped. For the last eight, use the big ramp, and use it fast.',
    say: (mph, _worth, price) => [
      [
        `You entered a bear market at ${mph}. The bear had been there for two quarters.`,
        'He was not hurt. He says he has been expecting a correction.',
      ],
      [
        'Analysts told everyone to watch out for bears tonight. We forwarded you the email.',
        `Your shares opened at ${price} and closed under a bear.`,
      ],
      [
        'We say you should never try to time the market. You could have timed the bear.',
        'He crosses the road at the same speed every night. He is very punctual.',
      ],
    ],
  },
  bull: {
    subject: 'Too bullish',
    mood: 'meh',
    reason: 'Rode into a bull',
    pop: 'Too bullish!',
    own: 'was too bullish, into an actual bull',
    tip: 'They keep to their line. Pass them wide, or jump.',
    say: (mph) => [
      [
        'You rode into the back of a bull run.',
        `The bull was going one way. You were going the same way, at ${mph}, and still managed it.`,
      ],
      [
        'Everyone wants to get in on a bull market. You got in from behind.',
        'The bull has asked for some distance. So have the underwriters.',
      ],
      [
        'We asked you to be bullish on the company. We should have been clearer.',
        'The bull is up four percent. You are down one bicycle.',
      ],
    ],
  },
  candle: {
    subject: 'You hit resistance',
    mood: 'meh',
    reason: 'Hit a red candle',
    pop: 'Resistance!',
    own: 'crashed into a stock chart',
    tip: 'Go round the red ones, or jump them when they are low. Ride up the green ones.',
    say: (mph, v) => [
      [
        `Your stock hit resistance at ${mph}. It was red, and about two metres tall.`,
        'Technical analysts drew a line through the spot where you landed. They are calling it support.',
      ],
      [
        'Most people read the chart before trading. You read it with your front wheel.',
        `It said to sell. You were worth ${v} at the time.`,
      ],
      ['A red candle means the price closed lower than it opened.', 'So did you.'],
    ],
  },
  meteor: {
    subject: 'An act of God',
    mood: 'meh',
    reason: 'Hit by an asteroid',
    pop: 'Extinct!',
    own: 'was hit by an asteroid',
    tip: 'When a red ring lights up on the road, be somewhere else.',
    say: (mph, v) => [
      [
        `An asteroid hit 20th Street at forty thousand miles an hour. You hit the asteroid at ${mph}.`,
        'We checked our notes. Under “What could kill the company?” you had written “competitors”.',
      ],
      [
        'The dinosaurs also had product-market fit.',
        `You were worth ${v} when it landed. Your insurance does not cover space.`,
      ],
      ['We tell founders to aim for the stars.', 'We should have mentioned that they aim back.'],
    ],
  },
  quake: {
    subject: 'You were disrupted',
    mood: 'meh',
    reason: 'Rode into an earthquake',
    pop: 'Disrupted!',
    own: 'was disrupted by an earthquake',
    tip: 'Jump over the crack, or ride round the end of it.',
    say: (mph, v) => [
      [
        `You said you would find a gap in the market. You found it at ${mph}, front wheel first.`,
        'The city says it will be filled by spring.',
      ],
      [
        'For years you told us you were moving the ground under the incumbents.',
        'It turns out that was the San Andreas Fault.',
      ],
      [
        `The ground opened at a valuation of ${v}.`,
        'It was a small earthquake. Several people in the office thought it was a launch.',
      ],
    ],
  },
  desk: {
    subject: 'You need a booking',
    mood: 'meh',
    reason: 'Hit a desk at office hours',
    pop: 'Office hours!',
    own: 'crashed office hours',
    tip: 'Office hours are ten minutes, on foot.',
    say: (mph) => [
      [
        `You joined someone else’s office hours at ${mph}, through the desk.`,
        'They were about to find product-market fit. They have now found your front wheel.',
      ],
      [
        'We do say our door is always open. We never said that about our desks.',
        'The founder you hit has pivoted. Physically.',
      ],
    ],
  },
  coin: {
    subject: 'Your crypto exposure',
    mood: 'meh',
    reason: 'Hit by a coin',
    pop: 'Liquidated!',
    own: 'was flattened by a giant coin',
    tip: 'Ride under it on the way up.',
    say: () => [
      [
        'We noticed a sudden drop in the coin. So did you, from underneath.',
        'You are now fully exposed to crypto. Mostly your ribs.',
      ],
      [
        'We could not agree on your application, so we flipped a coin.',
        'It came down on your side. All of it, on your side, then on your legs.',
      ],
      ['Timing the market is hard. You timed it perfectly, with your face.', 'Please don’t call this diversifying.'],
    ],
  },
  investors: {
    subject: 'Investor relations',
    mood: 'angry',
    reason: 'Landed on the investors',
    pop: 'You hit the front row!',
    own: 'landed on the front row at Demo Day',
    tip: 'Take the stage faster, or jump off the end of it.',
    say: (_, v) => [
      [
        'We asked you to get in front of investors. You got on top of them.',
        `The front row was ready to put in ${v}. They have put in a complaint.`,
      ],
      [
        'Demo Day went well until you came down.',
        'Seven funds felt your impact. None of them are using the word in a good way.',
      ],
    ],
  },
  landing: {
    subject: 'Default dead',
    mood: 'meh',
    reason: 'Bad landing',
    pop: 'So close!',
    own: 'landed a trick on my head',
    tip: 'Let go of the keys a little sooner, and the bike lands itself.',
    say: () => [
      [
        'You ran out of runway halfway round.',
        'We look at whether a startup is default alive or default dead. You were upside down, so we turned the chart over. Still dead.',
      ],
      ['Great launch. We have some notes on the landing.', 'The main one is that it should be on the wheels.'],
      [
        'You promised a full turn. You shipped about two thirds of one.',
        'We do say launch early. We don’t say it about gravity.',
      ],
    ],
  },
};
export const fall = (why: Crash) => FALLS[why];
/** The one you get for falling off: no time, no money, and a partner who saw it. */
export function rejection(name: string, why: Crash, w: Wreckage, pick = Math.random()): Letter {
  const f = FALLS[why],
    v = money(w.value),
    list = f.say(`${w.mph}\u00a0mph`, v, listing(w.value).price),
    lines = list[Math.min(list.length - 1, Math.floor(pick * list.length))];
  return {
    subject: f.subject,
    mood: f.mood,
    body: [`Hi ${name},`, ...lines, `You may reapply right away. ${f.tip}`],
  };
}
