// Artificer: Alchemist. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Artificer',
  name: 'Alchemist',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Healing Word', 1], ['Ray of Sickness', 1]]) },
    5: { spells: ContentPacks.spells([['Flaming Sphere', 2], ["Melf's Acid Arrow", 2]]) },
    9: { spells: ContentPacks.spells([['Gaseous Form', 3], ['Mass Healing Word', 3]]) },
    13: { spells: ContentPacks.spells([['Blight', 4], ['Death Ward', 4]]) },
    17: { spells: ContentPacks.spells([['Cloudkill', 5], ['Raise Dead', 5]]) },
  },
  resources: [
    { name: 'Experimental Elixir', maxAt: [{ level: 3, max: 1 }, { level: 6, max: 2 }, { level: 15, max: 3 }], refresh: 'lr', startLevel: 3 },
    { name: 'Restorative Reagents', maxAt: { ability: 'int' }, refresh: 'lr', startLevel: 9 },
    { name: 'Chemical Mastery: Greater Restoration', feature: 'Chemical Mastery', maxAt: [{ level: 15, max: 1 }], refresh: 'lr', startLevel: 15 },
    { name: 'Chemical Mastery: Heal', feature: 'Chemical Mastery', maxAt: [{ level: 15, max: 1 }], refresh: 'lr', startLevel: 15 },
  ],
});
