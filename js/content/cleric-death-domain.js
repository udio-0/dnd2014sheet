// Cleric: Death Domain. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Cleric',
  name: 'Death Domain',
  source: { book: "Dungeon Master's Guide", code: 'DMG' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['False Life', 1], ['Ray of Sickness', 1]]) },
    3: { spells: ContentPacks.spells([['Blindness/Deafness', 2], ['Ray of Enfeeblement', 2]]) },
    5: { spells: ContentPacks.spells([['Animate Dead', 3], ['Vampiric Touch', 3]]) },
    7: { spells: ContentPacks.spells([['Blight', 4], ['Death Ward', 4]]) },
    9: { spells: ContentPacks.spells([['Antilife Shell', 5], ['Cloudkill', 5]]) },
  },
  choices: [
    { id: 'pick-1-0', label: 'Choose 1 cantrip from the School of Necromancy.', level: 1, count: 1, spellLevels: [0], school: 'N' },
  ],
});
