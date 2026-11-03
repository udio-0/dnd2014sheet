// Bard: College of Glamour. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Bard',
  name: 'College of Glamour',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    6: { spells: ContentPacks.spells([['Command', 1]]) },
  },
  resources: [
    { name: 'Enthralling Performance', maxAt: [{ level: 3, max: 1 }], refresh: 'sr', startLevel: 3 },
    { name: 'Mantle of Majesty', maxAt: [{ level: 6, max: 1 }], refresh: 'lr', startLevel: 6 },
    { name: 'Unbreakable Majesty', maxAt: [{ level: 14, max: 1 }], refresh: 'sr', startLevel: 14 },
  ],
});
