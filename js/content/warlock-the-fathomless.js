// Warlock: The Fathomless. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Warlock',
  name: 'The Fathomless',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    10: { spells: ContentPacks.spells([["Evard's Black Tentacles", 4]]) },
  },
  expanded: { spells: ['Create or Destroy Water', 'Thunderwave', 'Gust of Wind', 'Silence', 'Lightning Bolt', 'Sleet Storm', 'Control Water', 'Summon Elemental', "Bigby's Hand", 'Cone of Cold'] },
  resources: [
    { name: 'Tentacle of the Deeps', maxAt: 'PB', refresh: 'lr', startLevel: 1 },
    { name: 'Grasping Tentacles', maxAt: [{ level: 10, max: 1 }], refresh: 'lr', startLevel: 10 },
    { name: 'Fathomless Plunge', maxAt: [{ level: 14, max: 1 }], refresh: 'sr', startLevel: 14 },
  ],
});
