// Monk: Way of Mercy. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Monk',
  name: 'Way of Mercy',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Hand of Ultimate Mercy', maxAt: [{ level: 17, max: 1 }], refresh: 'lr', startLevel: 17 },
  ],
});
