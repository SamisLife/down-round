// The interview. The first answer is the right one, the other two are the ones people give. Short enough to read at 35 miles an hour.
export const QUESTIONS: { ask: string; say: [string, string, string] }[] = [
  { ask: 'What are you making?', say: ['It finds you parking', 'A synergy layer', 'It’s in stealth'] },
  { ask: 'Who wants this?', say: ['Eleven people, badly', 'Everyone', 'My mum'] },
  { ask: 'How many users?', say: ['Nine. We call them', '1% of China', 'Soon, millions'] },
  { ask: 'How fast do you grow?', say: ['10% a week', 'We’re pre-growth', 'Spiritually, a lot'] },
  { ask: 'How do you make money?', say: ['We charge for it', 'We’ll add ads', 'Is that urgent?'] },
  { ask: 'Who do you compete with?', say: ['A spreadsheet', 'We have none', 'Google, Apple, God'] },
  { ask: 'Why you two?', say: ['We had this problem', 'We met on Tuesday', 'Our horoscopes'] },
  { ask: 'Who writes the code?', say: ['We both do', 'An agency', 'We need a coder'] },
  { ask: 'What did you ship this week?', say: ['Version 14', 'A new logo', 'A mission statement'] },
  { ask: 'What if Google does it?', say: ['They’ll take years', 'We’d cry', 'We’d sue'] },
  { ask: 'Why now?', say: ['It just got possible', 'I got laid off', 'Mercury is direct'] },
  { ask: 'How long will the money last?', say: ['Five months', 'What money?', 'Vibes are strong'] },
  { ask: 'What do users hate?', say: ['The signup. Fixed it', 'Nothing at all', 'Us, mostly'] },
  { ask: 'How did you find users?', say: ['We knocked on doors', 'We plan to', 'We bought them'] },
  { ask: 'What do you spend on?', say: ['Rent and ramen', 'The office slide', 'A Super Bowl ad'] },
  { ask: 'Have you launched?', say: ['Yes, and it’s ugly', 'Once it’s perfect', 'Our waitlist did'] },
  { ask: 'What have you learned?', say: ['We were wrong twice', 'That we’re right', 'Latin'] },
  { ask: 'How big can this get?', say: ['Small, then huge', 'It’s a $9T market', 'Medium'] },
  { ask: 'What is the money for?', say: ['Two engineers', 'A podcast', 'Matching vests'] },
  { ask: 'What’s the hard part?', say: ['The first 100 users', 'Choosing a name', 'Mornings'] },
  { ask: 'Are you both full time?', say: ['Since March', 'Evenings, mostly', 'In our hearts'] },
  { ask: 'Do people come back?', say: ['Every day', 'We don’t look', 'They can’t leave'] },
  { ask: 'Who is the CEO?', say: ['I am', 'We take turns', 'My dad'] },
  { ask: 'What would you do without us?', say: ['Build it anyway', 'Law school', 'Email you weekly'] },
];
/** Three wrong answers and the interview is over. */
export const STRIKES = 3;
