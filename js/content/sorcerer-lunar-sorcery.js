// Sorcerer: Lunar Sorcery. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Sorcerer',
  name: 'Lunar Sorcery',
  source: { book: 'Dragonlance: Shadow of the Dragon Queen', code: 'DSotDQ' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Sacred Flame', 0], ['Shield', 1], ['Ray of Sickness', 1], ['Color Spray', 1]]) },
    3: { spells: ContentPacks.spells([['Lesser Restoration', 2], ['Blindness/Deafness', 2], ['Alter Self', 2]]) },
    5: { spells: ContentPacks.spells([['Dispel Magic', 3], ['Vampiric Touch', 3], ['Phantom Steed', 3]]) },
    7: { spells: ContentPacks.spells([['Death Ward', 4], ['Confusion', 4], ['Hallucinatory Terrain', 4]]) },
    9: { spells: ContentPacks.spells([["Rary's Telepathic Bond", 5], ['Hold Monster', 5], ['Mislead', 5]]) },
  },
  resources: [
    { name: 'Lunar Embodiment', maxAt: [{ level: 1, max: 1 }, { level: 6, max: 3 }], refresh: 'lr', startLevel: 1, description: 'Cast the 1st-level spell of your current lunar phase once without a spell slot. From 6th level (Waxing and Waning) you can do this once for each phase, while in that phase.' },
    { name: 'Lunar Boons', maxAt: 'PB', refresh: 'lr', startLevel: 6 },
    { name: 'Lunar Phenomenon', maxAt: [{ level: 18, max: 3 }], refresh: 'lr', startLevel: 18, description: 'Each of the three bonus action benefits can be used once. Spend 5 Sorcery Points to use one again.' },
  ],
});
