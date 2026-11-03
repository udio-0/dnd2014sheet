// Cleric: Peace Domain. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Cleric',
  name: 'Peace Domain',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Heroism', 1], ['Sanctuary', 1]]) },
    3: { spells: ContentPacks.spells([['Aid', 2], ['Warding Bond', 2]]) },
    5: { spells: ContentPacks.spells([['Beacon of Hope', 3], ['Sending', 3]]) },
    7: { spells: ContentPacks.spells([['Aura of Purity', 4], ["Otiluke's Resilient Sphere", 4]]) },
    9: { spells: ContentPacks.spells([['Greater Restoration', 5], ["Rary's Telepathic Bond", 5]]) },
  },
  resources: [
    { name: 'Emboldening Bond', maxAt: 'PB', refresh: 'lr', startLevel: 1 },
  ],
});
