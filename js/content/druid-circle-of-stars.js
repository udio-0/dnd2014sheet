// Druid: Circle of Stars. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Druid',
  name: 'Circle of Stars',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    2: { spells: ContentPacks.spells([['Guiding Bolt', 1], ['Guidance', 0]]) },
  },
  resources: [
    { name: 'Star Map: Guiding Bolt', feature: 'Star Map', maxAt: 'PB', refresh: 'lr', startLevel: 2 },
    { name: 'Cosmic Omen', maxAt: 'PB', refresh: 'lr', startLevel: 6 },
  ],
});
