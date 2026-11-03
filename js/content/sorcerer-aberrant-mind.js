// Sorcerer: Aberrant Mind. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Sorcerer',
  name: 'Aberrant Mind',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Mind Sliver', 0], ['Arms of Hadar', 1], ['Dissonant Whispers', 1]]) },
    3: { spells: ContentPacks.spells([['Calm Emotions', 2], ['Detect Thoughts', 2]]) },
    5: { spells: ContentPacks.spells([['Hunger of Hadar', 3], ['Sending', 3]]) },
    7: { spells: ContentPacks.spells([["Evard's Black Tentacles", 4], ['Summon Aberration', 4]]) },
    9: { spells: ContentPacks.spells([["Rary's Telepathic Bond", 5], ['Telekinesis', 5]]) },
  },
  resources: [
    { name: 'Warping Implosion', maxAt: [{ level: 18, max: 1 }], refresh: 'lr', startLevel: 18 },
  ],
});
