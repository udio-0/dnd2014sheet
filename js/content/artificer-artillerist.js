// Artificer: Artillerist. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Artificer',
  name: 'Artillerist',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Shield', 1], ['Thunderwave', 1]]) },
    5: { spells: ContentPacks.spells([['Scorching Ray', 2], ['Shatter', 2]]) },
    9: { spells: ContentPacks.spells([['Fireball', 3], ['Wind Wall', 3]]) },
    13: { spells: ContentPacks.spells([['Ice Storm', 4], ['Wall of Fire', 4]]) },
    17: { spells: ContentPacks.spells([['Cone of Cold', 5], ['Wall of Force', 5]]) },
  },
  resources: [
    { name: 'Eldritch Cannon', maxAt: [{ level: 3, max: 1 }, { level: 15, max: 2 }], refresh: 'lr', startLevel: 3 },
  ],
});
