// Paladin: Oath of Redemption. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Paladin',
  name: 'Oath of Redemption',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  grants: {
    3: { spells: ContentPacks.spells([['Sanctuary', 1], ['Sleep', 1]]) },
    5: { spells: ContentPacks.spells([['Calm Emotions', 2], ['Hold Person', 2]]) },
    9: { spells: ContentPacks.spells([['Counterspell', 3], ['Hypnotic Pattern', 3]]) },
    13: { spells: ContentPacks.spells([["Otiluke's Resilient Sphere", 4], ['Stoneskin', 4]]) },
    17: { spells: ContentPacks.spells([['Hold Monster', 5], ['Wall of Force', 5]]) },
  },
});
