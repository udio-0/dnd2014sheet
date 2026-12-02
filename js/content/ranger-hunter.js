// Ranger: Hunter. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Ranger',
  name: 'Hunter',
  source: { book: "Player's Handbook", code: 'PHB' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  // Four times the Hunter takes one feature of a few; the sheet shows the one picked.
  choices: [
    { id: 'hunters-prey', label: "Hunter's Prey: choose the feature you gain.", level: 3, options: { 'Colossus Slayer': {}, 'Giant Killer': {}, 'Horde Breaker': {} } },
    { id: 'defensive-tactics', label: 'Defensive Tactics: choose the feature you gain.', level: 7, options: { 'Escape the Horde': {}, 'Multiattack Defense': {}, 'Steel Will': {} } },
    { id: 'multiattack', label: 'Multiattack: choose the feature you gain.', level: 11, options: { 'Volley': {}, 'Whirlwind Attack': {} } },
    { id: 'superior-hunters-defense', label: "Superior Hunter's Defense: choose the feature you gain.", level: 15, options: { 'Evasion': {}, 'Stand Against the Tide': {}, 'Uncanny Dodge': {} } },
  ],
});
