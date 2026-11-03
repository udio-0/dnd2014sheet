// Druid: Circle of Spores. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Druid',
  name: 'Circle of Spores',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    2: { spells: ContentPacks.spells([['Chill Touch', 0]]) },
    3: { spells: ContentPacks.spells([['Blindness/Deafness', 2], ['Gentle Repose', 2]]) },
    5: { spells: ContentPacks.spells([['Animate Dead', 3], ['Gaseous Form', 3]]) },
    7: { spells: ContentPacks.spells([['Blight', 4], ['Confusion', 4]]) },
    9: { spells: ContentPacks.spells([['Cloudkill', 5], ['Contagion', 5]]) },
  },
  resources: [
    { name: 'Fungal Infestation', maxAt: { ability: 'wis' }, refresh: 'lr', startLevel: 6 },
  ],
});
