// Cleric: Grave Domain. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Cleric',
  name: 'Grave Domain',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Bane', 1], ['False Life', 1], ['Spare the Dying', 0]]) },
    3: { spells: ContentPacks.spells([['Gentle Repose', 2], ['Ray of Enfeeblement', 2]]) },
    5: { spells: ContentPacks.spells([['Revivify', 3], ['Vampiric Touch', 3]]) },
    7: { spells: ContentPacks.spells([['Blight', 4], ['Death Ward', 4]]) },
    9: { spells: ContentPacks.spells([['Antilife Shell', 5], ['Raise Dead', 5]]) },
  },
  resources: [
    { name: 'Eyes of the Grave', maxAt: { ability: 'wis' }, refresh: 'lr', startLevel: 1 },
    { name: "Sentinel at Death's Door", maxAt: { ability: 'wis' }, refresh: 'lr', startLevel: 6 },
  ],
});
