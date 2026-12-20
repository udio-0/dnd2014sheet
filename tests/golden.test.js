'use strict';
// Expected 2014 values at levels 1, 5, 11 and 20, copied from the class tables and feature
// text in 5etools-2014-src (see RulesCache.PINNED_COMMIT). If a book disagrees, the book
// wins: change the table in js/resources.js and the value here together.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts, plain } = require('./helpers');

const { ClassResources, LevelUp } = loadScripts('js/resources.js', 'js/levelup.js');
const LEVELS = [1, 5, 11, 20];
const CTX = { mods: { cha: 3, int: 2 } };

const USES = {
  Barbarian: { Rage: [2, 3, 4, 99] },
  Bard: { 'Bardic Inspiration': [3, 3, 3, 3] },
  Cleric: { 'Channel Divinity': [0, 1, 2, 3], 'Divine Intervention': [0, 0, 1, 1] },
  Druid: { 'Wild Shape': [0, 2, 2, 99] },
  Fighter: { 'Second Wind': [1, 1, 1, 1], 'Action Surge': [0, 1, 1, 2], Indomitable: [0, 0, 1, 3] },
  Monk: { 'Ki Points': [0, 5, 11, 20] },
  Paladin: { 'Divine Sense': [4, 4, 4, 4], 'Lay on Hands': [5, 25, 55, 100], 'Channel Divinity': [0, 1, 1, 1], 'Cleansing Touch': [0, 0, 0, 3] },
  Rogue: { 'Stroke of Luck': [0, 0, 0, 1] },
  Sorcerer: { 'Sorcery Points': [0, 5, 11, 20] },
  Wizard: { 'Arcane Recovery': [1, 1, 1, 1] },
  Artificer: { 'Flash of Genius': [0, 0, 2, 2] },
};

for (const [cls, resources] of Object.entries(USES)) {
  for (const [name, expected] of Object.entries(resources)) {
    test(`${cls}: ${name} uses at levels ${LEVELS.join(', ')}`, () => {
      const actual = LEVELS.map(level =>
        plain(ClassResources.getClassResources(cls, level, CTX)).find(r => r.name === name)?.max ?? 0);
      assert.deepEqual(actual, expected);
    });
  }
}

test('Features that recharge on a Short Rest', () => {
  const refresh = (cls, level, name) => plain(ClassResources.getClassResources(cls, level, CTX)).find(r => r.name === name).refresh;
  assert.equal(refresh('Druid', 2, 'Wild Shape'), 'sr');
  assert.equal(refresh('Rogue', 20, 'Stroke of Luck'), 'sr');
  assert.equal(refresh('Monk', 2, 'Ki Points'), 'sr');
  assert.equal(refresh('Bard', 4, 'Bardic Inspiration'), 'lr');
  assert.equal(refresh('Bard', 5, 'Bardic Inspiration'), 'sr');
});

test('2024 and UA features are gone', () => {
  const names = Object.values(ClassResources.CLASS_RESOURCES).flat().map(d => d.name);
  ['Innate Sorcery', 'Sorcerous Restoration', 'Foe Slayer', 'Discipline Points', 'Psionic Energy Dice'].forEach(n => {
    assert.equal(names.includes(n), false, n);
  });
  assert.equal(ClassResources.CLASS_RESOURCES.Psion, undefined);
});

test('Barbarian: Rage damage', () => {
  assert.deepEqual([1, 8, 9, 15, 16, 20].map(l => ClassResources.getRageDamageBonus(l)), [2, 2, 3, 3, 4, 4]);
});

test('Feats', () => {
  assert.equal(plain(ClassResources.getFeatResources('Lucky', 20))[0].max, 3);
  assert.deepEqual([1, 5, 9, 13, 17].map(l => plain(ClassResources.getFeatResources('Knight of the Rose', l))[0].max), [2, 3, 4, 5, 6]);
  assert.equal(plain(ClassResources.getFeatResources('Martial Adept', 20))[0].refresh, 'sr');
});

test('Races', () => {
  const one = (race, level) => plain(ClassResources.getRaceResources(race, level, ''));
  // fromRace: a race's uses go when the race changes.
  assert.deepEqual(one('Dragonborn', 20), [{ name: 'Breath Weapon', max: 1, used: 0, refresh: 'sr', fromRace: true }]);
  assert.equal(one('Dragonborn (Chromatic)', 9)[0].max, 4);
  assert.deepEqual(one('Tiefling', 1), []);
  assert.deepEqual(one('Tiefling', 5).map(r => r.name), []); // its spells are read from the data
});

test('Metamagic costs and gains', () => {
  const cost = Object.fromEntries(plain(ClassResources.METAMAGIC_OPTIONS).map(o => [o.name, o.cost]));
  assert.equal(cost['Heightened Spell'], 3);
  assert.equal(cost['Seeking Spell'], 2);
  assert.deepEqual([2, 3, 4, 10, 17].map(l => LevelUp._metamagicGain(l)), [0, 2, 0, 1, 1]);
});

test('Expertise levels', () => {
  // Rogue 1 is reached in the level-up only by taking Rogue as a multiclass (PHB p.96, p.164).
  assert.deepEqual(plain(LevelUp.EXPERTISE_LEVELS), { Rogue: [1, 6], Bard: [3, 10] });
});

test('Subclass levels', () => {
  const s = LevelUp.SUBCLASS_LEVELS;
  assert.deepEqual([s.Cleric, s.Sorcerer, s.Warlock, s.Druid, s.Wizard, s.Fighter], [1, 1, 1, 2, 2, 3]);
});
