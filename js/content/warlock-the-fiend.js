// Warlock: The Fiend. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Warlock',
  name: 'The Fiend',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  expanded: { spells: ['Burning Hands', 'Command', 'Blindness/Deafness', 'Scorching Ray', 'Fireball', 'Stinking Cloud', 'Fire Shield', 'Wall of Fire', 'Flame Strike', 'Hallow'] },
  resources: [
    { name: "Dark One's Own Luck", maxAt: [{ level: 6, max: 1 }], refresh: 'sr', startLevel: 6 },
    { name: 'Hurl Through Hell', maxAt: [{ level: 14, max: 1 }], refresh: 'lr', startLevel: 14 },
  ],
});
