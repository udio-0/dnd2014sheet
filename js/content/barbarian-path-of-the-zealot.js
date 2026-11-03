// Barbarian: Path of the Zealot. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Barbarian',
  name: 'Path of the Zealot',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Zealous Presence', maxAt: [{ level: 10, max: 1 }], refresh: 'lr', startLevel: 10 },
  ],
});
