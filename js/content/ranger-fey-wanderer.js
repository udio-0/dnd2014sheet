// Ranger: Fey Wanderer. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Ranger',
  name: 'Fey Wanderer',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Charm Person', 1]]) },
    5: { spells: ContentPacks.spells([['Misty Step', 2]]) },
    9: { spells: ContentPacks.spells([['Dispel Magic', 3]]) },
    13: { spells: ContentPacks.spells([['Dimension Door', 4]]) },
    17: { spells: ContentPacks.spells([['Mislead', 5]]) },
  },
  // Otherworldly Glamour: one of three skills.
  choices: [
    { id: 'otherworldly-glamour', label: 'Otherworldly Glamour: choose the skill you gain proficiency in.', level: 3, options: {
      Deception: { desc: 'Charisma: hiding the truth, by word or deed.' },
      Performance: { desc: 'Charisma: delighting an audience with music, dance, acting or a story.' },
      Persuasion: { desc: 'Charisma: winning people over with tact, grace or good nature.' },
    } },
  ],
  resources: [
    { name: 'Fey Reinforcements', maxAt: [{ level: 11, max: 1 }], refresh: 'lr', startLevel: 11 },
    { name: 'Misty Wanderer', maxAt: { ability: 'wis' }, refresh: 'lr', startLevel: 15 },
  ],
});
