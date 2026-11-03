// Fighter: Echo Knight. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Fighter',
  name: 'Echo Knight',
  source: { book: "Explorer's Guide to Wildemount", code: 'EGW' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Unleash Incarnation', maxAt: { ability: 'con' }, refresh: 'lr', startLevel: 3 },
    { name: 'Shadow Martyr', maxAt: [{ level: 10, max: 1 }], refresh: 'sr', startLevel: 10 },
    { name: 'Reclaim Potential', maxAt: { ability: 'con' }, refresh: 'lr', startLevel: 15 },
  ],
});
