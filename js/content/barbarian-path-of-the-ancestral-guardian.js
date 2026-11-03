// Barbarian: Path of the Ancestral Guardian. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Barbarian',
  name: 'Path of the Ancestral Guardian',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    10: { spells: ContentPacks.spells([['Augury', 2], ['Clairvoyance', 3]]) },
  },
  resources: [
    { name: 'Consult the Spirits', maxAt: [{ level: 10, max: 1 }], refresh: 'sr', startLevel: 10 },
  ],
});
