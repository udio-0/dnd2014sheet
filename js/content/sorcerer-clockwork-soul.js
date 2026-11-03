// Sorcerer: Clockwork Soul. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Sorcerer',
  name: 'Clockwork Soul',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Alarm', 1], ['Protection from Evil and Good', 1]]) },
    3: { spells: ContentPacks.spells([['Aid', 2], ['Lesser Restoration', 2]]) },
    5: { spells: ContentPacks.spells([['Dispel Magic', 3], ['Protection from Energy', 3]]) },
    7: { spells: ContentPacks.spells([['Freedom of Movement', 4], ['Summon Construct', 4]]) },
    9: { spells: ContentPacks.spells([['Greater Restoration', 5], ['Wall of Force', 5]]) },
  },
  resources: [
    { name: 'Restore Balance', maxAt: 'PB', refresh: 'lr', startLevel: 1 },
    { name: 'Trance of Order', maxAt: [{ level: 14, max: 1 }], refresh: 'lr', startLevel: 14 },
    { name: 'Clockwork Cavalcade', maxAt: [{ level: 18, max: 1 }], refresh: 'lr', startLevel: 18 },
  ],
});
