// Wizard: War Magic. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Wizard',
  name: 'War Magic',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  resources: [
    { name: 'Power Surge', maxAt: { ability: 'int' }, refresh: 'lr', surges: true, startLevel: 6, description: 'You can store a number of surges equal to your Intelligence modifier (minimum 1). Rests are handled for you: a Long Rest resets you to one, and ending a Short Rest with none gives you one. A successful Counterspell or Dispel Magic gives you one, so mark that here. Spend one to deal extra force damage equal to half your Wizard level.' },
  ],
});
