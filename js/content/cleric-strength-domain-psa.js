// Cleric: Strength Domain (PSA). Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Cleric',
  name: 'Strength Domain (PSA)',
  source: { book: 'Plane Shift: Amonkhet', code: 'PSA' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Divine Favor', 1], ['Shield of Faith', 1]]) },
    3: { spells: ContentPacks.spells([['Enhance Ability', 2], ['Protection from Poison', 2]]) },
    5: { spells: ContentPacks.spells([['Haste', 3], ['Protection from Energy', 3]]) },
    7: { spells: ContentPacks.spells([['Dominate Beast', 4], ['Stoneskin', 4]]) },
    9: { spells: ContentPacks.spells([['Destructive Wave', 5], ['Insect Plague', 5]]) },
  },
  choices: [
    { id: 'pick-1-0', label: 'Choose 1 cantrip from the Druid list.', level: 1, count: 1, spellLevels: [0], class: 'Druid' },
  ],
});
