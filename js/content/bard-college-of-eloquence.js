// Bard: College of Eloquence. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Bard',
  name: 'College of Eloquence',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Universal Speech', maxAt: [{ level: 6, max: 1 }], refresh: 'lr', startLevel: 6 },
    { name: 'Infectious Inspiration', maxAt: { ability: 'cha' }, refresh: 'lr', startLevel: 14 },
  ],
});
