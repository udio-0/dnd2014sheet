// Fighter: Eldritch Knight. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Fighter',
  name: 'Eldritch Knight',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  spellSchools: { names: 'abjuration or evocation', schools: ['A', 'V'], freeAt: { 3: 1, 8: 1, 14: 1, 20: 1 } },
  expanded: { classes: ['Wizard'] },
});
