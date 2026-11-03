// Cleric: Ambition Domain (PSA). Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Cleric',
  name: 'Ambition Domain (PSA)',
  source: { book: 'Plane Shift: Amonkhet', code: 'PSA' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Bane', 1], ['Disguise Self', 1]]) },
    3: { spells: ContentPacks.spells([['Mirror Image', 2], ['Ray of Enfeeblement', 2]]) },
    5: { spells: ContentPacks.spells([['Bestow Curse', 3], ['Vampiric Touch', 3]]) },
    7: { spells: ContentPacks.spells([['Death Ward', 4], ['Dimension Door', 4]]) },
    9: { spells: ContentPacks.spells([['Dominate Person', 5], ['Modify Memory', 5]]) },
  },
  resources: [
    { name: 'Warding Flare', maxAt: { ability: 'wis' }, refresh: 'lr', startLevel: 1 },
  ],
});
