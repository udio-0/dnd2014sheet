// Sorcerer: Shadow Magic. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Sorcerer',
  name: 'Shadow Magic',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Darkness', 2]]) },
  },
  resources: [
    { name: 'Strength of the Grave', maxAt: [{ level: 1, max: 1 }], refresh: 'lr', startLevel: 1 },
  ],
});
