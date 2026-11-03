// Druid: Circle of the Shepherd. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Druid',
  name: 'Circle of the Shepherd',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Spirit Totem', maxAt: [{ level: 2, max: 1 }], refresh: 'sr', startLevel: 2 },
    { name: 'Faithful Summons', maxAt: [{ level: 14, max: 1 }], refresh: 'lr', startLevel: 14 },
  ],
});
