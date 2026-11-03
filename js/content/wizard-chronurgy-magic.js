// Wizard: Chronurgy Magic. Rules text comes from the rules data; this pack says what the sheet tracks and grants.
ContentPacks.register({
  type: 'subclass',
  className: 'Wizard',
  name: 'Chronurgy Magic',
  source: { book: "Explorer's Guide to Wildemount", code: 'EGW' },
  review: { status: 'unreviewed', note: 'Taken from 5etools 2014 data, not yet checked against the book.' },
  expanded: { spells: ['Dark Star', "Fortune's Favor", 'Gift of Alacrity', 'Gravity Fissure', 'Gravity Sinkhole', 'Immovable Object', 'Magnify Gravity', 'Pulse Wave', 'Ravenous Void', 'Reality Break', 'Sapping Sting', 'Temporal Shunt', 'Tether Essence', 'Time Ravage', 'Wristpocket'] },
  resources: [
    { name: 'Chronal Shift', maxAt: [{ level: 2, max: 2 }], refresh: 'lr', startLevel: 2 },
    { name: 'Momentary Stasis', maxAt: { ability: 'int' }, refresh: 'lr', startLevel: 6 },
    { name: 'Arcane Abeyance', maxAt: [{ level: 10, max: 1 }], refresh: 'sr', startLevel: 10 },
  ],
});
