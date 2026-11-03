// Cleric: Trickery Domain. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Cleric',
  name: 'Trickery Domain',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Charm Person', 1], ['Disguise Self', 1]]) },
    3: { spells: ContentPacks.spells([['Mirror Image', 2], ['Pass without Trace', 2]]) },
    5: { spells: ContentPacks.spells([['Blink', 3], ['Dispel Magic', 3]]) },
    7: { spells: ContentPacks.spells([['Dimension Door', 4], ['Polymorph', 4]]) },
    9: { spells: ContentPacks.spells([['Dominate Person', 5], ['Modify Memory', 5]]) },
  },
});
