'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('vm');
const { loadScripts, plain } = require('./helpers');

const app = loadScripts('js/rules-cache.js', 'js/data.js');
const PROG = { Wizard: 'full', Cleric: 'full', Paladin: '1/2', Ranger: '1/2', Warlock: 'pact', Artificer: 'artificer', Fighter: null, Rogue: null };
app.getClassInfo = name => ({ casterProgression: PROG[name] });
vm.runInContext(`
  DndData.classDetails.Fighter = { subclasses: [{ name: 'Eldritch Knight', casterProgression: '1/3' }, { name: 'Champion' }] };
  DndData.classDetails.Rogue = { subclasses: [{ name: 'Arcane Trickster', casterProgression: '1/3' }] };
`, app);
const slots = (...classes) => plain(app.getCharacterSpellSlots(classes.map(([className, level, subclassName]) => ({ className, level, subclassName })))).slice(0, 5).join();

test('one casting class uses its own table', () => {
  assert.equal(slots(['Ranger', 5]), '4,2,0,0,0');
  assert.equal(slots(['Ranger', 5], ['Rogue', 3]), '4,2,0,0,0');
  assert.equal(slots(['Artificer', 1]), '2,0,0,0,0');
});

test('half casters round down when multiclassing (PHB)', () => {
  assert.equal(slots(['Ranger', 5], ['Wizard', 3]), '4,3,2,0,0', 'floor(5/2) + 3 = caster level 5, not 6');
  assert.equal(slots(['Paladin', 4], ['Wizard', 3]), '4,3,2,0,0', 'caster level 5');
});

test('Eldritch Knight and Arcane Trickster', () => {
  assert.equal(slots(['Fighter', 3, 'Eldritch Knight']), '2,0,0,0,0');
  assert.equal(slots(['Fighter', 3, 'Champion']), '0,0,0,0,0');
  assert.equal(slots(['Fighter', 7, 'Eldritch Knight'], ['Wizard', 3]), '4,3,2,0,0', 'floor(7/3) + 3 = caster level 5');
});

test('Artificer rounds up when multiclassing', () => {
  assert.equal(slots(['Artificer', 3], ['Wizard', 3]), '4,3,2,0,0', 'ceil(3/2) + 3 = caster level 5, not 4');
});

test('two half casters too low for slots alone', () => {
  assert.equal(slots(['Paladin', 1], ['Ranger', 1]), '0,0,0,0,0');
});

test('a class without Spellcasting yet adds nothing, and the other keeps its own table', () => {
  assert.equal(slots(['Paladin', 5], ['Ranger', 1]), '4,2,0,0,0', 'Ranger 1 has no Spellcasting: Paladin 5 on its own table');
  assert.equal(slots(['Paladin', 3], ['Ranger', 1]), '3,0,0,0,0');
  assert.equal(slots(['Paladin', 1], ['Wizard', 5]), '4,3,2,0,0');
  assert.equal(slots(['Ranger', 1], ['Fighter', 3, 'Eldritch Knight']), '2,0,0,0,0');
  assert.equal(slots(['Paladin', 2], ['Ranger', 2]), '3,0,0,0,0', 'both cast: caster level 1 + 1');
});

test('Pact Magic never goes above 5th level', () => {
  const row = level => plain(app.getPactSlots([{ className: 'Warlock', level }])).join();
  assert.equal(row(1), '1,0,0,0,0,0,0,0,0');
  assert.equal(row(9), '0,0,0,0,2,0,0,0,0');
  assert.equal(row(11), '0,0,0,0,3,0,0,0,0');
  assert.equal(row(20), '0,0,0,0,4,0,0,0,0');
});

test('Pact Magic adds on top and is reported on its own', () => {
  assert.equal(slots(['Warlock', 3], ['Wizard', 5]), '4,5,2,0,0');
  assert.equal(plain(app.getPactSlots([{ className: 'Wizard', level: 5 }, { className: 'Warlock', level: 3 }])).slice(0, 3).join(), '0,2,0');
  assert.equal(plain(app.getPactSlots([{ className: 'Wizard', level: 5 }])).join(), '0,0,0,0,0,0,0,0,0');
});
