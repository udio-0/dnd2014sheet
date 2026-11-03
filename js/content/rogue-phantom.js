// Rogue: Phantom. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Rogue',
  name: 'Phantom',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Wails from the Grave', maxAt: 'PB', refresh: 'lr', startLevel: 3 },
    { name: 'Ghost Walk', maxAt: [{ level: 13, max: 1 }], refresh: 'lr', startLevel: 13 },
  ],
});
