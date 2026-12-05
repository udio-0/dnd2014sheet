// Rogue: Mastermind. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Rogue',
  name: 'Mastermind',
  source: { book: "Xanathar's Guide to Everything", code: 'XGE' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  // Master of Intrigue: two kits, a gaming set of your choice, and two languages of your choice.
  grants: {
    3: { toolProficiencies: ['Disguise Kit', 'Forgery Kit'] },
  },
  choices: [
    { id: 'gaming-set', label: 'Master of Intrigue: choose the gaming set you are proficient with.', level: 3, options: Object.fromEntries(
      [['Dice Set', 'Dice of bone or wood.'], ['Dragonchess Set', 'A game of strategy on a three-level board.'], ['Playing Card Set', 'A deck of cards.'], ['Three-Dragon Ante Set', 'A card game of dragons, bets and luck.']]
        .map(([set, desc]) => [set, { desc, grants: { 3: { toolProficiencies: [set] } } }])) },
    { id: 'languages', title: 'Master of Intrigue', label: 'Choose two languages to speak, read and write.', level: 3, count: 2, languages: true },
  ],
});
