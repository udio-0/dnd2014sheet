// Paladin: Oath of Vengeance. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Paladin',
  name: 'Oath of Vengeance',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Bane', 1], ["Hunter's Mark", 1]]) },
    5: { spells: ContentPacks.spells([['Hold Person', 2], ['Misty Step', 2]]) },
    9: { spells: ContentPacks.spells([['Haste', 3], ['Protection from Energy', 3]]) },
    13: { spells: ContentPacks.spells([['Banishment', 4], ['Dimension Door', 4]]) },
    17: { spells: ContentPacks.spells([['Hold Monster', 5], ['Scrying', 5]]) },
  },
  resources: [
    { name: 'Avenging Angel', maxAt: [{ level: 20, max: 1 }], refresh: 'lr', startLevel: 20 },
  ],
});
