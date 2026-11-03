// Warlock: The Undying. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Warlock',
  name: 'The Undying',
  source: { book: "Sword Coast Adventurer's Guide", code: 'SCAG' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Spare the Dying', 0]]) },
  },
  expanded: { spells: ['False Life', 'Ray of Sickness', 'Blindness/Deafness', 'Silence', 'Feign Death', 'Speak with Dead', 'Aura of Life', 'Death Ward', 'Contagion', 'Legend Lore'] },
  resources: [
    { name: 'Defy Death', maxAt: [{ level: 6, max: 1 }], refresh: 'lr', startLevel: 6 },
    { name: 'Indestructible Life', maxAt: [{ level: 14, max: 1 }], refresh: 'sr', startLevel: 14 },
  ],
});
