// Cleric: Forge Domain. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Cleric',
  name: 'Forge Domain',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Identify', 1], ['Searing Smite', 1]]) },
    3: { spells: ContentPacks.spells([['Heat Metal', 2], ['Magic Weapon', 2]]) },
    5: { spells: ContentPacks.spells([['Elemental Weapon', 3], ['Protection from Energy', 3]]) },
    7: { spells: ContentPacks.spells([['Fabricate', 4], ['Wall of Fire', 4]]) },
    9: { spells: ContentPacks.spells([['Animate Objects', 5], ['Creation', 5]]) },
  },
  resources: [
    { name: 'Blessing of the Forge', maxAt: [{ level: 1, max: 1 }], refresh: 'lr', startLevel: 1 },
  ],
});
