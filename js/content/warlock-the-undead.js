// Warlock: The Undead. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Warlock',
  name: 'The Undead',
  source: { book: "Van Richten's Guide to Ravenloft", code: 'VRGR' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  expanded: { spells: ['Bane', 'False Life', 'Blindness/Deafness', 'Phantasmal Force', 'Phantom Steed', 'Speak with Dead', 'Death Ward', 'Greater Invisibility', 'Antilife Shell', 'Cloudkill'] },
  resources: [
    { name: 'Form of Dread', maxAt: 'PB', refresh: 'lr', startLevel: 1 },
    { name: 'Necrotic Husk', maxAt: [{ level: 10, max: 1 }], refresh: 'lr', rechargeLongRests: '1d4', startLevel: 10, description: 'Once used, this returns after 1d4 Long Rests. The sheet rolls the die at your next Long Rest and counts down.' },
    { name: 'Spirit Projection', maxAt: [{ level: 14, max: 1 }], refresh: 'lr', startLevel: 14 },
  ],
});
