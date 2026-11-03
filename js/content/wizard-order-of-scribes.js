// Wizard: Order of Scribes. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Wizard',
  name: 'Order of Scribes',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Awakened Spellbook', maxAt: [{ level: 2, max: 1 }], refresh: 'lr', startLevel: 2 },
    { name: 'Manifest Mind', maxAt: 'PB', refresh: 'lr', startLevel: 6 },
    { name: 'One with the Word', maxAt: [{ level: 14, max: 1 }], refresh: 'lr', startLevel: 14 },
  ],
});
