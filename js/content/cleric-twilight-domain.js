// Cleric: Twilight Domain. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Cleric',
  name: 'Twilight Domain',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Faerie Fire', 1], ['Sleep', 1]]) },
    3: { spells: ContentPacks.spells([['Moonbeam', 2], ['See Invisibility', 2]]) },
    5: { spells: ContentPacks.spells([['Aura of Vitality', 3], ["Leomund's Tiny Hut", 3]]) },
    7: { spells: ContentPacks.spells([['Aura of Life', 4], ['Greater Invisibility', 4]]) },
    9: { spells: ContentPacks.spells([['Circle of Power', 5], ['Mislead', 5]]) },
  },
  resources: [
    { name: 'Eyes of Night', maxAt: [{ level: 1, max: 1 }], refresh: 'lr', startLevel: 1 },
    { name: 'Steps of Night', maxAt: 'PB', refresh: 'lr', startLevel: 6 },
  ],
});
