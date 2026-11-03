// Druid: Circle of the Moon. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Druid',
  name: 'Circle of the Moon',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    14: { spells: ContentPacks.spells([['Alter Self', 2]]) },
  },
});
