// Fighter: Battle Master. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Fighter',
  name: 'Battle Master',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Superiority Dice', feature: 'Combat Superiority', maxAt: [{ level: 3, max: 4 }, { level: 7, max: 5 }, { level: 15, max: 6 }], refresh: 'sr', startLevel: 3 },
  ],
});
