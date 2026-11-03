// Cleric: Solidarity Domain (PSA). Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Cleric',
  name: 'Solidarity Domain (PSA)',
  source: { book: 'Plane Shift: Amonkhet', code: 'PSA' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Bless', 1], ['Guiding Bolt', 1]]) },
    3: { spells: ContentPacks.spells([['Aid', 2], ['Warding Bond', 2]]) },
    5: { spells: ContentPacks.spells([['Beacon of Hope', 3], ["Crusader's Mantle", 3]]) },
    7: { spells: ContentPacks.spells([['Aura of Life', 4], ['Guardian of Faith', 4]]) },
    9: { spells: ContentPacks.spells([['Circle of Power', 5], ['Mass Cure Wounds', 5]]) },
  },
  resources: [
    { name: "Solidarity's Action", maxAt: { ability: 'wis' }, refresh: 'lr', startLevel: 1 },
  ],
});
