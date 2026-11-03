// Druid: Circle of Dreams. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Druid',
  name: 'Circle of Dreams',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Balm of the Summer Court', maxAt: 'LEVEL', refresh: 'lr', startLevel: 2 },
    { name: 'Hidden Paths', maxAt: { ability: 'wis' }, refresh: 'lr', startLevel: 10 },
    { name: 'Walker in Dreams', maxAt: [{ level: 14, max: 1 }], refresh: 'lr', startLevel: 14 },
  ],
});
