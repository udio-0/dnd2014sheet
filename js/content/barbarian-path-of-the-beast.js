// Barbarian: Path of the Beast. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Barbarian',
  name: 'Path of the Beast',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Infectious Fury', maxAt: 'PB', refresh: 'lr', startLevel: 10 },
    { name: 'Call the Hunt', maxAt: 'PB', refresh: 'lr', startLevel: 14 },
  ],
});
