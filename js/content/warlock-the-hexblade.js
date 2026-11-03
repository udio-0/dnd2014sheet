// Warlock: The Hexblade. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Warlock',
  name: 'The Hexblade',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  expanded: { spells: ['Shield', 'Wrathful Smite', 'Blur', 'Branding Smite', 'Blink', 'Elemental Weapon', 'Phantasmal Killer', 'Staggering Smite', 'Banishing Smite', 'Cone of Cold'] },
  resources: [
    { name: "Hexblade's Curse", maxAt: [{ level: 1, max: 1 }], refresh: 'sr', startLevel: 1 },
    { name: 'Accursed Specter', maxAt: [{ level: 6, max: 1 }], refresh: 'lr', startLevel: 6 },
  ],
});
