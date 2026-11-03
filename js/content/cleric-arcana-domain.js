// Cleric: Arcana Domain. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Cleric',
  name: 'Arcana Domain',
  source: { book: "Sword Coast Adventurer's Guide", code: 'SCAG' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Detect Magic', 1], ['Magic Missile', 1]]) },
    3: { spells: ContentPacks.spells([['Magic Weapon', 2], ["Nystul's Magic Aura", 2]]) },
    5: { spells: ContentPacks.spells([['Dispel Magic', 3], ['Magic Circle', 3]]) },
    7: { spells: ContentPacks.spells([['Arcane Eye', 4], ["Leomund's Secret Chest", 4]]) },
    9: { spells: ContentPacks.spells([['Planar Binding', 5], ['Teleportation Circle', 5]]) },
  },
  choices: [
    { id: 'pick-17-0', label: 'Choose 1 level 6 spell from the Wizard list.', level: 17, count: 1, spellLevels: [6], class: 'Wizard' },
    { id: 'pick-17-1', label: 'Choose 1 level 7 spell from the Wizard list.', level: 17, count: 1, spellLevels: [7], class: 'Wizard' },
    { id: 'pick-17-2', label: 'Choose 1 level 8 spell from the Wizard list.', level: 17, count: 1, spellLevels: [8], class: 'Wizard' },
    { id: 'pick-17-3', label: 'Choose 1 level 9 spell from the Wizard list.', level: 17, count: 1, spellLevels: [9], class: 'Wizard' },
    { id: 'pick-1-4', label: 'Choose 2 cantrips from the Wizard list.', level: 1, count: 2, spellLevels: [0], class: 'Wizard' },
  ],
});
