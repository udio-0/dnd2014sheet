// Cleric: Tempest Domain. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Cleric',
  name: 'Tempest Domain',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Fog Cloud', 1], ['Thunderwave', 1]]) },
    3: { spells: ContentPacks.spells([['Gust of Wind', 2], ['Shatter', 2]]) },
    5: { spells: ContentPacks.spells([['Call Lightning', 3], ['Sleet Storm', 3]]) },
    7: { spells: ContentPacks.spells([['Control Water', 4], ['Ice Storm', 4]]) },
    9: { spells: ContentPacks.spells([['Destructive Wave', 5], ['Insect Plague', 5]]) },
  },
  resources: [
    { name: 'Wrath of the Storm', maxAt: { ability: 'wis' }, refresh: 'lr', startLevel: 1 },
  ],
});
