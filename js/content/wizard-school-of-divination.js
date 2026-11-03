// Wizard: School of Divination. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Wizard',
  name: 'School of Divination',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Portent', maxAt: [{ level: 2, max: 2 }, { level: 14, max: 3 }], refresh: 'lr', startLevel: 2 },
    { name: 'The Third Eye', maxAt: [{ level: 10, max: 1 }], refresh: 'sr', startLevel: 10 },
  ],
});
