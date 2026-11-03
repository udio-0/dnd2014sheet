// Paladin: Oath of Conquest. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Paladin',
  name: 'Oath of Conquest',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Armor of Agathys', 1], ['Command', 1]]) },
    5: { spells: ContentPacks.spells([['Hold Person', 2], ['Spiritual Weapon', 2]]) },
    9: { spells: ContentPacks.spells([['Bestow Curse', 3], ['Fear', 3]]) },
    13: { spells: ContentPacks.spells([['Dominate Beast', 4], ['Stoneskin', 4]]) },
    17: { spells: ContentPacks.spells([['Cloudkill', 5], ['Dominate Person', 5]]) },
  },
  resources: [
    { name: 'Invincible Conqueror', maxAt: [{ level: 20, max: 1 }], refresh: 'lr', startLevel: 20 },
  ],
});
