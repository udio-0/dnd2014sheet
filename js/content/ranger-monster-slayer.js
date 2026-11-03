// Ranger: Monster Slayer. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Ranger',
  name: 'Monster Slayer',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Protection from Evil and Good', 1]]) },
    5: { spells: ContentPacks.spells([['Zone of Truth', 2]]) },
    9: { spells: ContentPacks.spells([['Magic Circle', 3]]) },
    13: { spells: ContentPacks.spells([['Banishment', 4]]) },
    17: { spells: ContentPacks.spells([['Hold Monster', 5]]) },
  },
  resources: [
    { name: "Hunter's Sense", maxAt: { ability: 'wis' }, refresh: 'lr', startLevel: 3 },
    { name: "Magic-User's Nemesis", maxAt: [{ level: 11, max: 1 }], refresh: 'sr', startLevel: 11 },
  ],
});
