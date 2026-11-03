// Cleric: Light Domain. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Cleric',
  name: 'Light Domain',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Burning Hands', 1], ['Faerie Fire', 1], ['Light', 0]]) },
    3: { spells: ContentPacks.spells([['Flaming Sphere', 2], ['Scorching Ray', 2]]) },
    5: { spells: ContentPacks.spells([['Daylight', 3], ['Fireball', 3]]) },
    7: { spells: ContentPacks.spells([['Guardian of Faith', 4], ['Wall of Fire', 4]]) },
    9: { spells: ContentPacks.spells([['Flame Strike', 5], ['Scrying', 5]]) },
  },
  resources: [
    { name: 'Warding Flare', maxAt: { ability: 'wis' }, refresh: 'lr', startLevel: 1 },
  ],
});
