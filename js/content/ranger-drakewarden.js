// Ranger: Drakewarden. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Ranger',
  name: 'Drakewarden',
  source: { book: "Fizban's Treasury of Dragons", code: 'FTD' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Thaumaturgy', 0]]) },
  },
  // Draconic Gift: Tongue of Dragons.
  choices: [
    { id: 'tongue-of-dragons', title: 'Tongue of Dragons', label: 'You learn Draconic, or another language of your choice.', level: 3, count: 1, languages: true, suggest: ['Draconic'] },
  ],
  resources: [
    { name: 'Drake Companion', maxAt: [{ level: 3, max: 1 }], refresh: 'lr', startLevel: 3 },
    { name: "Drake's Breath", maxAt: [{ level: 11, max: 1 }], refresh: 'lr', startLevel: 11 },
    { name: 'Perfected Bond', maxAt: 'PB', refresh: 'lr', startLevel: 15 },
  ],
});
