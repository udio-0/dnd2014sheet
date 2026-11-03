// Monk: Way of Shadow. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Monk',
  name: 'Way of Shadow',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Minor Illusion', 0], ['Darkness', 2], ['Darkvision', 2], ['Pass without Trace', 2], ['Silence', 2]]) },
  },
});
