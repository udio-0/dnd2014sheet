// Rogue: Swashbuckler. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Rogue',
  name: 'Swashbuckler',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Master Duelist', maxAt: [{ level: 17, max: 1 }], refresh: 'sr', startLevel: 17 },
  ],
});
