// Druid: Circle of Wildfire. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Druid',
  name: 'Circle of Wildfire',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    2: { spells: ContentPacks.spells([['Burning Hands', 1], ['Cure Wounds', 1]]) },
    3: { spells: ContentPacks.spells([['Flaming Sphere', 2], ['Scorching Ray', 2]]) },
    5: { spells: ContentPacks.spells([['Plant Growth', 3], ['Revivify', 3]]) },
    7: { spells: ContentPacks.spells([['Aura of Life', 4], ['Fire Shield', 4]]) },
    9: { spells: ContentPacks.spells([['Flame Strike', 5], ['Mass Cure Wounds', 5]]) },
  },
  resources: [
    { name: 'Cauterizing Flames', maxAt: 'PB', refresh: 'lr', startLevel: 10 },
    { name: 'Blazing Revival', maxAt: [{ level: 14, max: 1 }], refresh: 'lr', startLevel: 14 },
  ],
});
