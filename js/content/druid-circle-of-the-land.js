// Druid: Circle of the Land. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Druid',
  name: 'Circle of the Land',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  choices: [
    {
      id: 'variant',
      label: 'Choose the land where you became a druid. It sets your circle spells.',
      level: 2,
      options: {
        'Arctic': { grants: {
          3: { spells: ContentPacks.spells([['Hold Person', 2], ['Spike Growth', 2]]) },
          5: { spells: ContentPacks.spells([['Sleet Storm', 3], ['Slow', 3]]) },
          7: { spells: ContentPacks.spells([['Freedom of Movement', 4], ['Ice Storm', 4]]) },
          9: { spells: ContentPacks.spells([['Commune with Nature', 5], ['Cone of Cold', 5]]) },
        } },
        'Coast': { grants: {
          3: { spells: ContentPacks.spells([['Mirror Image', 2], ['Misty Step', 2]]) },
          5: { spells: ContentPacks.spells([['Water Breathing', 3], ['Water Walk', 3]]) },
          7: { spells: ContentPacks.spells([['Control Water', 4], ['Freedom of Movement', 4]]) },
          9: { spells: ContentPacks.spells([['Conjure Elemental', 5], ['Scrying', 5]]) },
        } },
        'Desert': { grants: {
          3: { spells: ContentPacks.spells([['Blur', 2], ['Silence', 2]]) },
          5: { spells: ContentPacks.spells([['Create Food and Water', 3], ['Protection from Energy', 3]]) },
          7: { spells: ContentPacks.spells([['Blight', 4], ['Hallucinatory Terrain', 4]]) },
          9: { spells: ContentPacks.spells([['Insect Plague', 5], ['Wall of Stone', 5]]) },
        } },
        'Forest': { grants: {
          3: { spells: ContentPacks.spells([['Barkskin', 2], ['Spider Climb', 2]]) },
          5: { spells: ContentPacks.spells([['Call Lightning', 3], ['Plant Growth', 3]]) },
          7: { spells: ContentPacks.spells([['Divination', 4], ['Freedom of Movement', 4]]) },
          9: { spells: ContentPacks.spells([['Commune with Nature', 5], ['Tree Stride', 5]]) },
        } },
        'Grassland': { grants: {
          3: { spells: ContentPacks.spells([['Invisibility', 2], ['Pass without Trace', 2]]) },
          5: { spells: ContentPacks.spells([['Daylight', 3], ['Haste', 3]]) },
          7: { spells: ContentPacks.spells([['Divination', 4], ['Freedom of Movement', 4]]) },
          9: { spells: ContentPacks.spells([['Dream', 5], ['Insect Plague', 5]]) },
        } },
        'Mountain': { grants: {
          3: { spells: ContentPacks.spells([['Spider Climb', 2], ['Spike Growth', 2]]) },
          5: { spells: ContentPacks.spells([['Lightning Bolt', 3], ['Meld into Stone', 3]]) },
          7: { spells: ContentPacks.spells([['Stone Shape', 4], ['Stoneskin', 4]]) },
          9: { spells: ContentPacks.spells([['Passwall', 5], ['Wall of Stone', 5]]) },
        } },
        'Swamp': { grants: {
          3: { spells: ContentPacks.spells([['Darkness', 2], ["Melf's Acid Arrow", 2]]) },
          5: { spells: ContentPacks.spells([['Water Walk', 3], ['Stinking Cloud', 3]]) },
          7: { spells: ContentPacks.spells([['Freedom of Movement', 4], ['Locate Creature', 4]]) },
          9: { spells: ContentPacks.spells([['Insect Plague', 5], ['Scrying', 5]]) },
        } },
        'Underdark': { grants: {
          3: { spells: ContentPacks.spells([['Spider Climb', 2], ['Web', 2]]) },
          5: { spells: ContentPacks.spells([['Gaseous Form', 3], ['Stinking Cloud', 3]]) },
          7: { spells: ContentPacks.spells([['Greater Invisibility', 4], ['Stone Shape', 4]]) },
          9: { spells: ContentPacks.spells([['Cloudkill', 5], ['Insect Plague', 5]]) },
        } },
      },
    },
    { id: 'cantrip', label: 'Choose 1 cantrip from the Druid list.', level: 2, count: 1, spellLevels: [0], class: 'Druid' },
  ],
  resources: [
    { name: 'Natural Recovery', maxAt: [{ level: 2, max: 1 }], refresh: 'lr', startLevel: 2, usableOnShortRest: true },
  ],
});
