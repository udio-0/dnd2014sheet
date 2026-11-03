// Wizard: School of Conjuration. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Wizard',
  name: 'School of Conjuration',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Benign Transposition', maxAt: [{ level: 6, max: 1 }], refresh: 'lr', startLevel: 6 },
  ],
});
