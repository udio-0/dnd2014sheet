// Warlock: The Genie. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Warlock',
  name: 'The Genie',
  source: { book: "Tasha's Cauldron of Everything", code: 'TCE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  choices: [
    {
      id: 'variant',
      label: 'Choose your genie patron. It sets your expanded spells.',
      level: 1,
      options: {
        'Dao': { expanded: { spells: ['Wish', 'Detect Evil and Good', 'Sanctuary', 'Phantasmal Force', 'Spike Growth', 'Create Food and Water', 'Meld into Stone', 'Phantasmal Killer', 'Stone Shape', 'Creation', 'Wall of Stone'] } },
        'Djinni': { expanded: { spells: ['Wish', 'Detect Evil and Good', 'Thunderwave', 'Phantasmal Force', 'Gust of Wind', 'Create Food and Water', 'Wind Wall', 'Phantasmal Killer', 'Greater Invisibility', 'Creation', 'Seeming'] } },
        'Efreeti': { expanded: { spells: ['Wish', 'Detect Evil and Good', 'Burning Hands', 'Phantasmal Force', 'Scorching Ray', 'Create Food and Water', 'Fireball', 'Phantasmal Killer', 'Fire Shield', 'Creation', 'Flame Strike'] } },
        'Marid': { expanded: { spells: ['Wish', 'Detect Evil and Good', 'Fog Cloud', 'Phantasmal Force', 'Blur', 'Create Food and Water', 'Sleet Storm', 'Phantasmal Killer', 'Control Water', 'Creation', 'Cone of Cold'] } },
      },
    },
  ],
  resources: [
    { name: 'Bottled Respite', maxAt: [{ level: 1, max: 1 }], refresh: 'lr', startLevel: 1 },
    { name: 'Elemental Gift', maxAt: 'PB', refresh: 'lr', startLevel: 6 },
    { name: 'Limited Wish', maxAt: [{ level: 14, max: 1 }], refresh: 'lr', rechargeLongRests: '1d4', startLevel: 14, description: 'Once used, this returns after 1d4 Long Rests. The sheet rolls the die at your next Long Rest and counts down.' },
  ],
});
