// Paladin: Oath of the Ancients. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Paladin',
  name: 'Oath of the Ancients',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Ensnaring Strike', 1], ['Speak with Animals', 1]]) },
    5: { spells: ContentPacks.spells([['Moonbeam', 2], ['Misty Step', 2]]) },
    9: { spells: ContentPacks.spells([['Plant Growth', 3], ['Protection from Energy', 3]]) },
    13: { spells: ContentPacks.spells([['Ice Storm', 4], ['Stoneskin', 4]]) },
    17: { spells: ContentPacks.spells([['Commune with Nature', 5], ['Tree Stride', 5]]) },
  },
  resources: [
    { name: 'Undying Sentinel', maxAt: [{ level: 15, max: 1 }], refresh: 'lr', startLevel: 15 },
    { name: 'Elder Champion', maxAt: [{ level: 20, max: 1 }], refresh: 'lr', startLevel: 20 },
  ],
});
