// Bard: College of Whispers. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Bard',
  name: 'College of Whispers',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Words of Terror', maxAt: [{ level: 3, max: 1 }], refresh: 'sr', startLevel: 3 },
    { name: 'Mantle of Whispers', maxAt: [{ level: 6, max: 1 }], refresh: 'sr', startLevel: 6 },
    { name: 'Shadow Lore', maxAt: [{ level: 14, max: 1 }], refresh: 'lr', startLevel: 14 },
  ],
});
