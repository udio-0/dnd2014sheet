// Paladin: Oath of the Watchers. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Paladin',
  name: 'Oath of the Watchers',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Alarm', 1], ['Detect Magic', 1]]) },
    5: { spells: ContentPacks.spells([['Moonbeam', 2], ['See Invisibility', 2]]) },
    9: { spells: ContentPacks.spells([['Counterspell', 3], ['Nondetection', 3]]) },
    13: { spells: ContentPacks.spells([['Aura of Purity', 4], ['Banishment', 4]]) },
    17: { spells: ContentPacks.spells([['Hold Monster', 5], ['Scrying', 5]]) },
  },
  resources: [
    { name: 'Mortal Bulwark', maxAt: [{ level: 20, max: 1 }], refresh: 'lr', startLevel: 20 },
  ],
});
