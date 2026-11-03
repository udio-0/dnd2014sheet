// Cleric: Life Domain. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Cleric',
  name: 'Life Domain',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    1: { spells: ContentPacks.spells([['Bless', 1], ['Cure Wounds', 1]]) },
    3: { spells: ContentPacks.spells([['Lesser Restoration', 2], ['Spiritual Weapon', 2]]) },
    5: { spells: ContentPacks.spells([['Beacon of Hope', 3], ['Revivify', 3]]) },
    7: { spells: ContentPacks.spells([['Death Ward', 4], ['Guardian of Faith', 4]]) },
    9: { spells: ContentPacks.spells([['Mass Cure Wounds', 5], ['Raise Dead', 5]]) },
  },
});
