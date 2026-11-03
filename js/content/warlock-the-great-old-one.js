// Warlock: The Great Old One. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Warlock',
  name: 'The Great Old One',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  expanded: { spells: ['Dissonant Whispers', "Tasha's Hideous Laughter", 'Detect Thoughts', 'Phantasmal Force', 'Clairvoyance', 'Sending', 'Dominate Beast', "Evard's Black Tentacles", 'Dominate Person', 'Telekinesis'] },
  resources: [
    { name: 'Entropic Ward', maxAt: [{ level: 6, max: 1 }], refresh: 'sr', startLevel: 6 },
  ],
});
