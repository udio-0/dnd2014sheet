// Warlock: The Archfey. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Warlock',
  name: 'The Archfey',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  expanded: { spells: ['Faerie Fire', 'Sleep', 'Calm Emotions', 'Phantasmal Force', 'Blink', 'Plant Growth', 'Dominate Beast', 'Greater Invisibility', 'Dominate Person', 'Seeming'] },
  resources: [
    { name: 'Fey Presence', maxAt: [{ level: 1, max: 1 }], refresh: 'sr', startLevel: 1 },
    { name: 'Misty Escape', maxAt: [{ level: 6, max: 1 }], refresh: 'sr', startLevel: 6 },
    { name: 'Dark Delirium', maxAt: [{ level: 14, max: 1 }], refresh: 'sr', startLevel: 14 },
  ],
});
