// Paladin: Oath of the Crown. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Paladin',
  name: 'Oath of the Crown',
  source: { book: "Sword Coast Adventurer's Guide", code: 'SCAG' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Command', 1], ['Compelled Duel', 1]]) },
    5: { spells: ContentPacks.spells([['Warding Bond', 2], ['Zone of Truth', 2]]) },
    9: { spells: ContentPacks.spells([['Aura of Vitality', 3], ['Spirit Guardians', 3]]) },
    13: { spells: ContentPacks.spells([['Banishment', 4], ['Guardian of Faith', 4]]) },
    17: { spells: ContentPacks.spells([['Circle of Power', 5], ['Geas', 5]]) },
  },
  resources: [
    { name: 'Exalted Champion', maxAt: [{ level: 20, max: 1 }], refresh: 'lr', startLevel: 20 },
  ],
});
