// Bard: College of Lore. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Bard',
  name: 'College of Lore',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  choices: [
    { id: 'pick-6-0', label: 'Choose 1 spell.', level: 6, count: 1, spellLevels: [0, 1, 2, 3] },
    { id: 'pick-6-1', label: 'Choose 1 spell.', level: 6, count: 1, spellLevels: [0, 1, 2, 3] },
  ],
});
