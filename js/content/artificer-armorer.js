// Artificer: Armorer. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Artificer',
  name: 'Armorer',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Magic Missile', 1], ['Thunderwave', 1]]) },
    5: { spells: ContentPacks.spells([['Mirror Image', 2], ['Shatter', 2]]) },
    9: { spells: ContentPacks.spells([['Hypnotic Pattern', 3], ['Lightning Bolt', 3]]) },
    13: { spells: ContentPacks.spells([['Fire Shield', 4], ['Greater Invisibility', 4]]) },
    17: { spells: ContentPacks.spells([['Passwall', 5], ['Wall of Force', 5]]) },
  },
  resources: [
    { name: 'Defensive Field', maxAt: 'PB', refresh: 'lr', startLevel: 3 },
    { name: 'Guardian', maxAt: 'PB', refresh: 'lr', startLevel: 15 },
  ],
});
