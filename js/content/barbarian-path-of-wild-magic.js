// Barbarian: Path of Wild Magic. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Barbarian',
  name: 'Path of Wild Magic',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Magic Awareness', maxAt: 'PB', refresh: 'lr', startLevel: 3 },
    { name: 'Bolstering Magic', maxAt: 'PB', refresh: 'lr', startLevel: 6 },
  ],
});
