// What is written on the term sheets of level 4. The good ones are short. All invented.
export interface Terms {
  /** On the paper: one big line and one small one. */ big: string;
  small: string;
  /** What pops up when you have signed it. */ pop: string;
}
export const GOOD: Terms[] = [
  { big: '$12M', small: 'one page', pop: 'Clean terms!' },
  { big: '$15M', small: 'no board seat', pop: 'You keep the board' },
  { big: '$10M', small: 'wired today', pop: 'It’s in the bank!' },
  { big: '$20M', small: 'standard terms', pop: 'Lawyers are bored. Good' },
  { big: '$9M', small: 'and no advice', pop: 'Money, no advice!' },
  { big: '$14M', small: 'you stay CEO', pop: 'Still the CEO!' },
  { big: '$11M', small: 'read it twice', pop: 'It really is that simple' },
  { big: '$18M', small: 'no strings', pop: 'We checked for strings' },
];
export const BAD: Terms[] = [
  { big: '3×', small: 'they get paid first', pop: 'They get paid 3 times first' },
  { big: '51%', small: 'option pool', pop: 'That’s a big pool' },
  { big: 'NEW CEO', small: 'it’s my nephew', pop: 'Meet your new CEO' },
  { big: '5 MIN', small: 'exploding offer', pop: 'It exploded' },
  { big: 'RATCHET', small: 'fully loaded', pop: 'Full ratchet. Ouch' },
  { big: '4 SEATS', small: 'on a board of 5', pop: 'You’ve been outvoted' },
  { big: '$50M', small: '*see page 94', pop: 'You didn’t read page 94' },
  { big: 'YOUR DOG', small: 'as collateral', pop: 'They took the dog' },
  { big: 'PIVOT', small: 'to whatever’s hot', pop: 'You do blockchain now' },
];
/** You start out owning all of it. Every bad signature costs this much, and at `LEFT` or less the board replaces you. */
export const STAKE = 30,
  LEFT = 10;
