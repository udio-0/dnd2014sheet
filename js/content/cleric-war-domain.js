// Cleric: War Domain. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Cleric',
  name: 'War Domain',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Divine Favor', 1], ['Shield of Faith', 1]]) },
    3: { spells: ContentPacks.spells([['Magic Weapon', 2], ['Spiritual Weapon', 2]]) },
    5: { spells: ContentPacks.spells([["Crusader's Mantle", 3], ['Spirit Guardians', 3]]) },
    7: { spells: ContentPacks.spells([['Freedom of Movement', 4], ['Stoneskin', 4]]) },
    9: { spells: ContentPacks.spells([['Flame Strike', 5], ['Hold Monster', 5]]) },
  },
  resources: [
    { name: 'War Priest', maxAt: { ability: 'wis' }, refresh: 'lr', startLevel: 1 },
  ],
});
