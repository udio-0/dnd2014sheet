// Fighter: Cavalier. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Fighter',
  name: 'Cavalier',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Unwavering Mark', maxAt: { ability: 'str' }, refresh: 'lr', startLevel: 3 },
    { name: 'Warding Maneuver', maxAt: { ability: 'con' }, refresh: 'lr', startLevel: 7 },
  ],
});
