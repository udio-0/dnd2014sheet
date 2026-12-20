// Fighter: Samurai. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Fighter',
  name: 'Samurai',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  // Elegant Courtier gives Wisdom saves; someone who has them already chooses Intelligence or Charisma.
  choices: [
    { id: 'elegant-courtier', label: 'Elegant Courtier: you have Wisdom saving throws already, so choose another.', level: 7,
      when: () => typeof ClassFeatures !== 'undefined' && ClassFeatures.wisSaveElsewhere(),
      options: {
        Intelligence: { desc: 'Proficiency in Intelligence saving throws.' },
        Charisma: { desc: 'Proficiency in Charisma saving throws.' },
      } },
  ],
  resources: [
    { name: 'Fighting Spirit', maxAt: [{ level: 3, max: 3 }], refresh: 'lr', startLevel: 3 },
    { name: 'Strength before Death', maxAt: [{ level: 18, max: 1 }], refresh: 'lr', startLevel: 18 },
  ],
});
