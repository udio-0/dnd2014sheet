// Ranger: Gloom Stalker. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Ranger',
  name: 'Gloom Stalker',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  // Iron Mind gives Wisdom saves; someone who has them already (a first class's, Resilient) chooses another.
  choices: [
    { id: 'iron-mind', label: 'Iron Mind: you have Wisdom saving throws already, so choose another.', level: 7,
      when: () => typeof ClassFeatures !== 'undefined' && ClassFeatures.wisSaveElsewhere(),
      options: {
        Intelligence: { desc: 'Proficiency in Intelligence saving throws.' },
        Charisma: { desc: 'Proficiency in Charisma saving throws.' },
      } },
  ],
  grants: {
    3: { spells: ContentPacks.spells([['Disguise Self', 1]]) },
    5: { spells: ContentPacks.spells([['Rope Trick', 2]]) },
    9: { spells: ContentPacks.spells([['Fear', 3]]) },
    13: { spells: ContentPacks.spells([['Greater Invisibility', 4]]) },
    17: { spells: ContentPacks.spells([['Seeming', 5]]) },
  },
});
