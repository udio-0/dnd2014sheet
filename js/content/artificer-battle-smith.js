// Artificer: Battle Smith. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Artificer',
  name: 'Battle Smith',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Heroism', 1], ['Shield', 1]]) },
    5: { spells: ContentPacks.spells([['Branding Smite', 2], ['Warding Bond', 2]]) },
    9: { spells: ContentPacks.spells([['Aura of Vitality', 3], ['Conjure Barrage', 3]]) },
    13: { spells: ContentPacks.spells([['Aura of Purity', 4], ['Fire Shield', 4]]) },
    17: { spells: ContentPacks.spells([['Banishing Smite', 5], ['Mass Cure Wounds', 5]]) },
  },
  resources: [
    { name: 'Arcane Jolt', maxAt: { ability: 'int' }, refresh: 'lr', startLevel: 9 },
  ],
});
