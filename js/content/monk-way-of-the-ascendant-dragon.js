// Monk: Way of the Ascendant Dragon. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Monk',
  name: 'Way of the Ascendant Dragon',
  source: { book: "Fizban's Treasury of Dragons", code: 'FTD' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Breath of the Dragon', maxAt: 'PB', refresh: 'lr', startLevel: 3 },
    { name: 'Draconic Disciple', maxAt: [{ level: 3, max: 1 }], refresh: 'lr', startLevel: 3 },
    { name: 'Wings Unfurled', maxAt: 'PB', refresh: 'lr', startLevel: 6 },
    { name: 'Aspect of the Wyrm', maxAt: [{ level: 11, max: 1 }], refresh: 'lr', startLevel: 11 },
  ],
});
