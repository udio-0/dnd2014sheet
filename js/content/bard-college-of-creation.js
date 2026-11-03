// Bard: College of Creation. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Bard',
  name: 'College of Creation',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Performance of Creation', maxAt: [{ level: 3, max: 1 }], refresh: 'lr', startLevel: 3 },
    { name: 'Animating Performance', maxAt: [{ level: 6, max: 1 }], refresh: 'lr', startLevel: 6 },
  ],
});
