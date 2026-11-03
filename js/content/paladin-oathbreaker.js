// Paladin: Oathbreaker. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Paladin',
  name: 'Oathbreaker',
  source: { book: "Dungeon Master's Guide", code: 'DMG' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Hellish Rebuke', 1], ['Inflict Wounds', 1]]) },
    5: { spells: ContentPacks.spells([['Crown of Madness', 2], ['Darkness', 2]]) },
    9: { spells: ContentPacks.spells([['Animate Dead', 3], ['Bestow Curse', 3]]) },
    13: { spells: ContentPacks.spells([['Blight', 4], ['Confusion', 4]]) },
    17: { spells: ContentPacks.spells([['Contagion', 5], ['Dominate Person', 5]]) },
  },
  resources: [
    { name: 'Dread Lord', maxAt: [{ level: 20, max: 1 }], refresh: 'lr', startLevel: 20 },
  ],
});
