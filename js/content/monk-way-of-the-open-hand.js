// Monk: Way of the Open Hand. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Monk',
  name: 'Way of the Open Hand',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    11: { spells: ContentPacks.spells([['Sanctuary', 1]]) },
  },
  resources: [
    { name: 'Wholeness of Body', maxAt: [{ level: 6, max: 1 }], refresh: 'lr', startLevel: 6 },
  ],
});
