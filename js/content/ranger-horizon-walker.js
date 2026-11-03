// Ranger: Horizon Walker. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Ranger',
  name: 'Horizon Walker',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Protection from Evil and Good', 1]]) },
    5: { spells: ContentPacks.spells([['Misty Step', 2]]) },
    9: { spells: ContentPacks.spells([['Haste', 3]]) },
    13: { spells: ContentPacks.spells([['Banishment', 4]]) },
    17: { spells: ContentPacks.spells([['Teleportation Circle', 5]]) },
  },
  resources: [
    { name: 'Detect Portal', maxAt: [{ level: 3, max: 1 }], refresh: 'sr', startLevel: 3 },
    { name: 'Ethereal Step', maxAt: [{ level: 7, max: 1 }], refresh: 'sr', startLevel: 7 },
  ],
});
