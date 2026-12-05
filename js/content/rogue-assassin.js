// Rogue: Assassin. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Rogue',
  name: 'Assassin',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  // Bonus Proficiencies.
  grants: {
    3: { toolProficiencies: ['Disguise Kit', "Poisoner's Kit"] },
  },
});
