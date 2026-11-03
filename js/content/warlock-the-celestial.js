// Warlock: The Celestial. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Warlock',
  name: 'The Celestial',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Sacred Flame', 0], ['Light', 0]]) },
  },
  expanded: { spells: ['Cure Wounds', 'Guiding Bolt', 'Flaming Sphere', 'Lesser Restoration', 'Daylight', 'Revivify', 'Guardian of Faith', 'Wall of Fire', 'Flame Strike', 'Greater Restoration'] },
  resources: [
    { name: 'Healing Light', maxAt: { perLevel: 1, bonus: 1 }, refresh: 'lr', startLevel: 1 },
    { name: 'Searing Vengeance', maxAt: [{ level: 14, max: 1 }], refresh: 'lr', startLevel: 14 },
  ],
});
