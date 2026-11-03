// Fighter: Rune Knight. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Fighter',
  name: 'Rune Knight',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: "Giant's Might", maxAt: 'PB', refresh: 'lr', startLevel: 3 },
    { name: 'Runic Shield', maxAt: 'PB', refresh: 'lr', startLevel: 7 },
    { name: 'Rune Invocations', feature: 'Rune Carver', maxAt: [{ level: 3, max: 2 }, { level: 7, max: 3 }, { level: 10, max: 4 }, { level: 15, max: 10 }], refresh: 'sr', startLevel: 3, description: "Each rune you know can be invoked once between Short or Long Rests, twice from 15th level (Master of Runes). This counts them together, so check you aren't using one rune too often." },
  ],
});
