// Monk: Way of the Sun Soul. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Monk',
  name: 'Way of the Sun Soul',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    6: { spells: ContentPacks.spells([['Burning Hands', 1]]) },
  },
});
