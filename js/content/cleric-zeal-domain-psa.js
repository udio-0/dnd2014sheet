// Cleric: Zeal Domain (PSA). Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Cleric',
  name: 'Zeal Domain (PSA)',
  source: { book: 'Plane Shift: Amonkhet', code: 'PSA' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Searing Smite', 1], ['Thunderous Smite', 1]]) },
    3: { spells: ContentPacks.spells([['Magic Weapon', 2], ['Shatter', 2]]) },
    5: { spells: ContentPacks.spells([['Haste', 3], ['Fireball', 3]]) },
    7: { spells: ContentPacks.spells([['Fire Shield', 4], ['Freedom of Movement', 4]]) },
    9: { spells: ContentPacks.spells([['Destructive Wave', 5], ['Flame Strike', 5]]) },
  },
  resources: [
    { name: 'Priest of Zeal', maxAt: { ability: 'wis' }, refresh: 'lr', startLevel: 1 },
    { name: 'Blaze of Glory', maxAt: [{ level: 17, max: 1 }], refresh: 'lr', startLevel: 17 },
  ],
});
