// Sorcerer: Wild Magic. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Sorcerer',
  name: 'Wild Magic',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Tides of Chaos', maxAt: [{ level: 1, max: 1 }], refresh: 'lr', startLevel: 1 },
  ],
});
