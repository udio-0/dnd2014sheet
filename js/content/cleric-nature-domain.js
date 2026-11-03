// Cleric: Nature Domain. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Cleric',
  name: 'Nature Domain',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Animal Friendship', 1], ['Speak with Animals', 1]]) },
    3: { spells: ContentPacks.spells([['Barkskin', 2], ['Spike Growth', 2]]) },
    5: { spells: ContentPacks.spells([['Plant Growth', 3], ['Wind Wall', 3]]) },
    7: { spells: ContentPacks.spells([['Dominate Beast', 4], ['Grasping Vine', 4]]) },
    9: { spells: ContentPacks.spells([['Insect Plague', 5], ['Tree Stride', 5]]) },
  },
  choices: [
    { id: 'pick-1-0', label: 'Choose 1 cantrip from the Druid list.', level: 1, count: 1, spellLevels: [0], class: 'Druid' },
  ],
});
