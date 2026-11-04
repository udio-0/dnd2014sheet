// Fighter: Rune Knight. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Fighter',
  name: 'Rune Knight',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  pickResources: {
    Runes: { prefix: 'Rune: ', maxAt: [{ level: 3, max: 1 }, { level: 15, max: 2 }], refresh: 'sr' },
  },
  resources: [
    { name: "Giant's Might", maxAt: 'PB', refresh: 'lr', startLevel: 3 },
    { name: 'Runic Shield', maxAt: 'PB', refresh: 'lr', startLevel: 7 },
  ],
});
