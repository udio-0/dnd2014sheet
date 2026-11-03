// Barbarian: Path of the Giant. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Barbarian',
  name: 'Path of the Giant',
  source: { book: 'Bigby Presents: Glory of the Giants', code: 'BGG' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  choices: [
    {
      id: 'variant',
      label: "Choose your Giant's Power cantrip.",
      level: 3,
      options: {
        'Druidcraft': { grants: {
          3: { spells: ContentPacks.spells([['Druidcraft', 0]]) },
        } },
        'Thaumaturgy': { grants: {
          3: { spells: ContentPacks.spells([['Thaumaturgy', 0]]) },
        } },
      },
    },
  ],
});
