// Ranger: Swarmkeeper. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Ranger',
  name: 'Swarmkeeper',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Mage Hand', 0], ['Faerie Fire', 1]]) },
    5: { spells: ContentPacks.spells([['Web', 2]]) },
    9: { spells: ContentPacks.spells([['Gaseous Form', 3]]) },
    13: { spells: ContentPacks.spells([['Arcane Eye', 4]]) },
    17: { spells: ContentPacks.spells([['Insect Plague', 5]]) },
  },
  resources: [
    { name: 'Writhing Tide', maxAt: 'PB', refresh: 'lr', startLevel: 7 },
    { name: 'Swarming Dispersal', maxAt: 'PB', refresh: 'lr', startLevel: 15 },
  ],
});
