// Paladin: Oath of Devotion. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Paladin',
  name: 'Oath of Devotion',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Protection from Evil and Good', 1], ['Sanctuary', 1]]) },
    5: { spells: ContentPacks.spells([['Lesser Restoration', 2], ['Zone of Truth', 2]]) },
    9: { spells: ContentPacks.spells([['Beacon of Hope', 3], ['Dispel Magic', 3]]) },
    13: { spells: ContentPacks.spells([['Freedom of Movement', 4], ['Guardian of Faith', 4]]) },
    17: { spells: ContentPacks.spells([['Commune', 5], ['Flame Strike', 5]]) },
  },
  resources: [
    { name: 'Holy Nimbus', maxAt: [{ level: 20, max: 1 }], refresh: 'lr', startLevel: 20 },
  ],
});
