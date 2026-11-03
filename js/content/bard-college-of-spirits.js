// Bard: College of Spirits. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Bard',
  name: 'College of Spirits',
  source: { book: "Van Richten's Guide to Ravenloft", code: 'VRGR' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Guidance', 0]]), spellMods: { Guidance: { rangeOverride: '60 feet' } } },
  },
  resources: [
    { name: 'Spirit Session', maxAt: [{ level: 6, max: 1 }], refresh: 'lr', startLevel: 6 },
  ],
});
