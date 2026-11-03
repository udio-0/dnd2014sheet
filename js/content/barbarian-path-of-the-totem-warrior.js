// Barbarian: Path of the Totem Warrior. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Barbarian',
  name: 'Path of the Totem Warrior',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Beast Sense', 2], ['Speak with Animals', 1]]) },
    10: { spells: ContentPacks.spells([['Commune with Nature', 5]]) },
  },
});
