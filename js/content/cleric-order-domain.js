// Cleric: Order Domain. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Cleric',
  name: 'Order Domain',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Command', 1], ['Heroism', 1]]) },
    3: { spells: ContentPacks.spells([['Hold Person', 2], ['Zone of Truth', 2]]) },
    5: { spells: ContentPacks.spells([['Mass Healing Word', 3], ['Slow', 3]]) },
    7: { spells: ContentPacks.spells([['Compulsion', 4], ['Locate Creature', 4]]) },
    9: { spells: ContentPacks.spells([['Commune', 5], ['Dominate Person', 5]]) },
  },
  resources: [
    { name: 'Embodiment of the Law', maxAt: { ability: 'wis' }, refresh: 'lr', startLevel: 6 },
  ],
});
