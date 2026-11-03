// Fighter: Psi Warrior. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Fighter',
  name: 'Psi Warrior',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    18: { spells: ContentPacks.spells([['Telekinesis', 5]]) },
  },
  resources: [
    { name: 'Psionic Energy Dice', feature: 'Psionic Power', maxAt: { pb: 2 }, refresh: 'lr', startLevel: 3, description: 'You have a number of Psionic Energy dice equal to twice your proficiency bonus (d6, rising to d8 at 5th level, d10 at 11th and d12 at 17th). They fuel your psionic powers. You regain all of them on a Long Rest, and can regain one as a bonus action once per Short or Long Rest.' },
    { name: 'Recover Psionic Energy', feature: 'Psionic Power', maxAt: [{ level: 3, max: 1 }], refresh: 'sr', startLevel: 3, description: 'As a bonus action, you can regain one expended Psionic Energy die. Once used, you must finish a Short or Long Rest to use it again.' },
    { name: 'Telekinetic Movement', maxAt: [{ level: 3, max: 1 }], refresh: 'sr', startLevel: 3 },
    { name: 'Psi-Powered Leap', maxAt: [{ level: 7, max: 1 }], refresh: 'sr', startLevel: 7 },
    { name: 'Bulwark of Force', maxAt: [{ level: 15, max: 1 }], refresh: 'lr', startLevel: 15 },
    { name: 'Telekinetic Master', maxAt: [{ level: 18, max: 1 }], refresh: 'lr', startLevel: 18 },
  ],
});
