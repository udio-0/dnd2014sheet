// Wizard: War Magic. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Wizard',
  name: 'War Magic',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Power Surge', maxAt: { ability: 'int' }, refresh: 'manual', startLevel: 6, description: 'You can store a number of surges equal to your Intelligence modifier (minimum 1). A Long Rest resets you to one; ending a Short Rest with none gives you one; a successful Counterspell or Dispel Magic gives you one. Spend one to deal extra force damage equal to half your Wizard level.' },
  ],
});
