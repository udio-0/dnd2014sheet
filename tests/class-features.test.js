'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts, plain } = require('./helpers');

const { ClassFeatures } = loadScripts('js/class-features.js');

// A character as ClassFeatures reads it: classes, saved values, ability modifiers.
const char = ({ classes, data = {}, mods = {}, primarySaves = [], featSaves = [] }) => ({
  classes,
  lv: (key, fallback) => (key in data ? data[key] : fallback),
  mod: ab => mods[ab] ?? 0,
  primarySaves,
  featSaves,
});

test('Gloom Stalker: Wisdom on initiative, darkvision, and Iron Mind at 7th level', () => {
  const fx = ClassFeatures.effects(char({ classes: [{ className: 'Ranger', level: 7, subclassName: 'Gloom Stalker' }], mods: { wis: 3 }, primarySaves: ['str', 'dex'] }));
  assert.deepEqual(plain(fx.initiative.map(b => [b.label, b.value])), [['Dread Ambusher', 3]]);
  assert.equal(fx.darkvision.none, 60);
  assert.equal(fx.darkvision.more, 30);
  assert.deepEqual(plain(fx.saves), { wis: 'Iron Mind' });
});

test('below the level, a subclass feature does nothing', () => {
  const fx = ClassFeatures.effects(char({ classes: [{ className: 'Ranger', level: 6, subclassName: 'Gloom Stalker' }], mods: { wis: 3 }, primarySaves: ['str', 'dex'] }));
  assert.deepEqual(plain(fx.saves), {});
  assert.equal(fx.initiative.length, 1);
});

test('Iron Mind: Wisdom saves from a first class mean the choice decides, Intelligence or Charisma', () => {
  const base = { classes: [{ className: 'Cleric', level: 1, subclassName: 'Life Domain' }, { className: 'Ranger', level: 7, subclassName: 'Gloom Stalker' }], primarySaves: ['wis', 'cha'] };
  assert.deepEqual(plain(ClassFeatures.effects(char(base)).saves), {});
  const chosen = char({ ...base, data: { subclassChoices: { 'Ranger:Gloom Stalker:iron-mind': 'Intelligence' } } });
  assert.deepEqual(plain(ClassFeatures.effects(chosen).saves), { int: 'Iron Mind' });
  assert.equal(ClassFeatures.wisSaveElsewhere(chosen), true);
});

test('a feature picked in a subclass choice applies only once picked (Steel Will)', () => {
  const hunter = data => ClassFeatures.effects(char({ classes: [{ className: 'Ranger', level: 7, subclassName: 'Hunter' }], data }));
  assert.equal(hunter({}).defenses.length, 0);
  assert.deepEqual(plain(hunter({ subclassChoices: { 'Ranger:Hunter:defensive-tactics': 'Steel Will' } }).defenses), [{ cond: 'Frightened', kind: 'adv', name: 'Steel Will' }]);
  assert.equal(hunter({ subclassChoices: { 'Ranger:Hunter:defensive-tactics': 'Escape the Horde' } }).defenses.length, 0);
});

test('optional features: Roving needs Deft Explorer; Favored Foe takes Favored Enemy\'s languages away', () => {
  const ranger = taken => char({ classes: [{ className: 'Ranger', level: 6, subclassName: '' }], data: { optionalFeatures: taken } });
  assert.deepEqual(plain(ClassFeatures.effects(ranger([])).speed), []);
  assert.deepEqual(plain(ClassFeatures.effects(ranger(['Deft Explorer'])).speed), [{ name: 'Roving', value: 5 }]);
  assert.deepEqual(plain(ClassFeatures.pendingChoices(ranger([])).map(p => p.choice.id)), ['favored-enemy-language-1', 'favored-enemy-language-6']);
  assert.deepEqual(plain(ClassFeatures.pendingChoices(ranger(['Favored Foe', 'Deft Explorer'])).map(p => p.choice.id)), ['canny-skill', 'canny-languages']);
});

test('what was chosen counts: Canny\'s expertise and languages, but not None', () => {
  const fx = ClassFeatures.effects(char({ classes: [{ className: 'Ranger', level: 3, subclassName: '' }], data: {
    optionalFeatures: ['Deft Explorer'],
    subclassChoices: { 'Ranger::canny-skill': ['animal_handling'], 'Ranger::canny-languages': ['Elvish', 'Sylvan'], 'Ranger::favored-enemy-language-1': ['None'] },
  } }));
  assert.deepEqual(plain(fx.skills), { animal_handling: { level: 2, from: 'Canny' } });
  assert.deepEqual(plain(fx.languages.map(l => l.name)), ['Elvish', 'Sylvan']);
});

test('Rogue: Reliable Talent, Uncanny Dodge, Slippery Mind; Scout and Swashbuckler', () => {
  const scout = ClassFeatures.effects(char({ classes: [{ className: 'Rogue', level: 15, subclassName: 'Scout' }] }));
  assert.equal(scout.reliable, 'Reliable Talent');
  assert.deepEqual(plain(scout.reactions), [{ name: 'Uncanny Dodge', kind: 'halve', uses: null }]);
  assert.deepEqual(plain(scout.saves), { wis: 'Slippery Mind' });
  assert.deepEqual(plain(scout.skills), { nature: { level: 2, from: 'Survivalist' }, survival: { level: 2, from: 'Survivalist' } });
  assert.deepEqual(plain(scout.speed), [{ name: 'Superior Mobility', value: 10 }]);
  assert.deepEqual(plain(scout.initiativeAdvantage), ['Ambush Master']);
  const swash = ClassFeatures.effects(char({ classes: [{ className: 'Rogue', level: 3, subclassName: 'Swashbuckler' }], mods: { cha: 4 } }));
  assert.deepEqual(plain(swash.initiative.map(b => [b.label, b.value])), [['Rakish Audacity', 4]]);
});

test('Otherworldly Glamour adds Wisdom to Charisma checks, at least +1', () => {
  const fey = wis => ClassFeatures.effects(char({ classes: [{ className: 'Ranger', level: 3, subclassName: 'Fey Wanderer' }], mods: { wis } })).checks[0].value;
  assert.equal(fey(3), 3);
  assert.equal(fey(-1), 1);
});

test('attack switches: dice grow with the level, and Foe Slayer needs a Wisdom bonus', () => {
  const at = (level, sub, data = {}, mods = {}) => ClassFeatures.attackSwitches(char({ classes: [{ className: 'Ranger', level, subclassName: sub }], data, mods }))
    .map(s => `${s.feat} ${s.dice || s.damage}${s.type ? ' ' + s.type : ''}`);
  assert.deepEqual(plain(at(3, 'Fey Wanderer')), ['Dreadful Strikes 1d4 psychic']);
  assert.deepEqual(plain(at(11, 'Horizon Walker')), ['Planar Warrior 2d8 force']);
  assert.deepEqual(plain(at(6, 'Hunter', { optionalFeatures: ['Favored Foe'], subclassChoices: { 'Ranger:Hunter:hunters-prey': 'Colossus Slayer' } })), ['Favored Foe 1d6', 'Colossus Slayer 1d8']);
  assert.deepEqual(plain(at(20, 'Beast Master', {}, { wis: 4 })), ['Foe Slayer 4']);
  assert.deepEqual(plain(at(20, 'Beast Master', {}, { wis: 0 })), []);
});

test('Psychic Blades belong to a Soulknife', () => {
  const blades = sub => ClassFeatures.weapons(char({ classes: [{ className: 'Rogue', level: 3, subclassName: sub }] })).map(w => w.name);
  assert.deepEqual(plain(blades('Soulknife')), ['Psychic Blades', 'Psychic Blade (bonus action)']);
  assert.deepEqual(plain(blades('Thief')), []);
});
