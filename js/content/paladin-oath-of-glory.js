// Paladin: Oath of Glory. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Paladin',
  name: 'Oath of Glory',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Guiding Bolt', 1], ['Heroism', 1]]) },
    5: { spells: ContentPacks.spells([['Enhance Ability', 2], ['Magic Weapon', 2]]) },
    9: { spells: ContentPacks.spells([['Haste', 3], ['Protection from Energy', 3]]) },
    13: { spells: ContentPacks.spells([['Compulsion', 4], ['Freedom of Movement', 4]]) },
    17: { spells: ContentPacks.spells([['Commune', 5], ['Flame Strike', 5]]) },
  },
  resources: [
    { name: 'Glorious Defense', maxAt: { ability: 'cha' }, refresh: 'lr', startLevel: 15 },
    { name: 'Living Legend', maxAt: [{ level: 20, max: 1 }], refresh: 'lr', startLevel: 20 },
  ],
});
