// Sorcerer: Storm Sorcery. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Sorcerer',
  name: 'Storm Sorcery',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Wind Soul', maxAt: [{ level: 18, max: 1 }], refresh: 'sr', startLevel: 18 },
  ],
});
