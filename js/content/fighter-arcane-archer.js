// Fighter: Arcane Archer. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Fighter',
  name: 'Arcane Archer',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  choices: [
    {
      id: 'variant',
      label: 'Choose your Arcane Archer Lore cantrip.',
      level: 3,
      options: {
        'Prestidigitation': { grants: {
          3: { spells: ContentPacks.spells([['Prestidigitation', 0]]) },
        } },
        'Druidcraft': { grants: {
          3: { spells: ContentPacks.spells([['Druidcraft', 0]]) },
        } },
      },
    },
  ],
  resources: [
    { name: 'Arcane Shot', maxAt: [{ level: 3, max: 2 }], refresh: 'sr', startLevel: 3 },
  ],
});
