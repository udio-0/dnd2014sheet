// Wizard: School of Abjuration. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Wizard',
  name: 'School of Abjuration',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Arcane Ward', maxAt: { perLevel: 2, ability: 'int' }, refresh: 'lr', startLevel: 2, description: "The ward's hit points. Track damage it has taken here. Casting an abjuration spell of 1st level or higher restores twice the spell's level." },
  ],
});
