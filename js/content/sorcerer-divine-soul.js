// Sorcerer: Divine Soul. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Sorcerer',
  name: 'Divine Soul',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  expanded: { classes: ['Cleric'] },
  choices: [
    {
      id: 'variant',
      label: 'Choose your affinity. It sets the spell Divine Magic gives you.',
      level: 1,
      options: {
        'Good': { grants: {
          1: { spells: ContentPacks.spells([['Cure Wounds', 1]]) },
        } },
        'Evil': { grants: {
          1: { spells: ContentPacks.spells([['Inflict Wounds', 1]]) },
        } },
        'Law': { grants: {
          1: { spells: ContentPacks.spells([['Bless', 1]]) },
        } },
        'Chaos': { grants: {
          1: { spells: ContentPacks.spells([['Bane', 1]]) },
        } },
        'Neutrality': { grants: {
          1: { spells: ContentPacks.spells([['Protection from Evil and Good', 1]]) },
        } },
      },
    },
  ],
  resources: [
    { name: 'Favored by the Gods', maxAt: [{ level: 1, max: 1 }], refresh: 'sr', startLevel: 1 },
    { name: 'Unearthly Recovery', maxAt: [{ level: 18, max: 1 }], refresh: 'lr', startLevel: 18 },
  ],
});
