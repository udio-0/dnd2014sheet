// Cleric: Knowledge Domain. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Cleric',
  name: 'Knowledge Domain',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Command', 1], ['Identify', 1]]) },
    3: { spells: ContentPacks.spells([['Augury', 2], ['Suggestion', 2]]) },
    5: { spells: ContentPacks.spells([['Nondetection', 3], ['Speak with Dead', 3]]) },
    7: { spells: ContentPacks.spells([['Arcane Eye', 4], ['Confusion', 4]]) },
    9: { spells: ContentPacks.spells([['Legend Lore', 5], ['Scrying', 5]]) },
  },
  resources: [
    { name: 'Visions of the Past', maxAt: [{ level: 17, max: 1 }], refresh: 'sr', startLevel: 17 },
  ],
});
