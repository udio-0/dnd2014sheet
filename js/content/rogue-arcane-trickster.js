// Rogue: Arcane Trickster. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Rogue',
  name: 'Arcane Trickster',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  spellSchools: { names: 'enchantment or illusion', schools: ['E', 'I'], freeAt: { 3: 1, 8: 1, 14: 1, 20: 1 } },
  grants: {
    3: { spells: ContentPacks.spells([['Mage Hand', 0]]) },
  },
  expanded: { classes: ['Wizard'] },
  resources: [
    { name: 'Spell Thief', maxAt: [{ level: 17, max: 1 }], refresh: 'lr', startLevel: 17 },
  ],
});
