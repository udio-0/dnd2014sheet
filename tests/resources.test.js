'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts, plain } = require('./helpers');

// Rule VALUES are checked by tools/audit-rules.js against source data, not here.
// These tests cover how the tables are read.
const { ClassResources } = loadScripts('js/resources.js');

test('proficiency bonus by level', () => {
  const expected = { 1: 2, 4: 2, 5: 3, 8: 3, 9: 4, 13: 5, 17: 6, 20: 6 };
  for (const [level, pb] of Object.entries(expected)) {
    assert.equal(ClassResources._profBonus(level), pb, `level ${level}`);
  }
});

test('table limits use the highest row reached', () => {
  const table = [{ level: 2, max: 1 }, { level: 6, max: 3 }];
  assert.equal(ClassResources._resolveMax(table, 1), 0);
  assert.equal(ClassResources._resolveMax(table, 5), 1);
  assert.equal(ClassResources._resolveMax(table, 6), 3);
  assert.equal(ClassResources._resolveMax(table, 20), 3);
});

test('level-based limits scale with level', () => {
  assert.equal(ClassResources._resolveMax('LEVEL', 7), 7);
  assert.equal(ClassResources._resolveMax('LEVELx5', 7), 35);
});

test('formula limits add up their parts', () => {
  const ctx = { mods: { int: 3 }, totalLevel: 9 };
  assert.equal(ClassResources._resolveMax({ perLevel: 1, bonus: 1 }, 5, 'Warlock', ctx), 6);
  assert.equal(ClassResources._resolveMax({ perLevel: 2, ability: 'int' }, 5, 'Wizard', ctx), 13);
  assert.equal(ClassResources._resolveMax({ pb: 2 }, 3, 'Fighter', ctx), 8);
  assert.equal(ClassResources._resolveMax({ ability: 'int', times: 2, min: 2 }, 11, 'Artificer', { mods: { int: -1 } }), 2);
});

test('optional class features stay off until switched on', () => {
  const names = optionalFeatures => plain(ClassResources.getClassResources('Ranger', 10, { optionalFeatures })).map(r => r.name);
  assert.deepEqual(names([]), []);
  assert.deepEqual(names(['Favored Foe', "Nature's Veil"]), ['Favored Foe', "Nature's Veil"]);
});

test('ability-based limits use the modifier plus bonus, minimum 1', () => {
  const ctx = { mods: { cha: 3 } };
  assert.equal(ClassResources._resolveMax({ ability: 'cha' }, 1, 'Bard', ctx), 3);
  assert.equal(ClassResources._resolveMax({ ability: 'cha', bonus: 1 }, 1, 'Paladin', ctx), 4);
  assert.equal(ClassResources._resolveMax({ ability: 'cha' }, 1, 'Bard', { mods: { cha: -1 } }), 1);
});

test('proficiency-based limits use total level, not class level', () => {
  assert.equal(ClassResources._resolveMax('PB', 4, 'Warlock', { totalLevel: 9 }), 4);
});

test('resources are withheld until their start level', () => {
  const names = level => plain(ClassResources.getClassResources('Sorcerer', level)).map(r => r.name);
  assert.equal(names(1).includes('Sorcery Points'), false);
  assert.equal(names(2).includes('Sorcery Points'), true);
});

test('a feature that returns after 1d4 Long Rests rolls once and counts down', () => {
  const res = [{ name: 'Limited Wish', max: 1, used: 1, refresh: 'lr', rechargeLongRests: '1d4' }];
  let rolls = 0;
  const roll = sides => { rolls++; assert.equal(sides, 4); return 3; };
  ClassResources.applyRest(res, ['sr'], roll);
  assert.equal(rolls, 0, 'a Short Rest does nothing');
  ClassResources.applyRest(res, ['lr', 'sr'], roll);
  assert.deepEqual([res[0].used, res[0].restsLeft], [1, 2]);
  ClassResources.applyRest(res, ['lr', 'sr'], roll);
  assert.deepEqual([res[0].used, res[0].restsLeft], [1, 1]);
  ClassResources.applyRest(res, ['lr', 'sr'], roll);
  assert.equal(res[0].used, 0);
  assert.equal(res[0].restsLeft, undefined);
  assert.equal(rolls, 1, 'only the first Long Rest rolls');
  ClassResources.applyRest(res, ['lr', 'sr'], roll);
  assert.equal(rolls, 1, 'an unused feature does not roll');
});

test('Power Surge resets to one, and a Short Rest only helps if you have none', () => {
  const res = [{ name: 'Power Surge', max: 4, used: 0, refresh: 'lr', surges: true }];
  ClassResources.applyRest(res, ['lr', 'sr']);
  assert.equal(res[0].used, 3, 'a Long Rest leaves one of four');
  ClassResources.applyRest(res, ['sr']);
  assert.equal(res[0].used, 3, 'a Short Rest with one left adds nothing');
  res[0].used = 4;
  ClassResources.applyRest(res, ['sr']);
  assert.equal(res[0].used, 3, 'a Short Rest with none gives one');
});

test('ordinary resources refresh as before', () => {
  const res = [
    { name: 'A', max: 2, used: 2, refresh: 'sr' }, { name: 'B', max: 2, used: 2, refresh: 'lr' }, { name: 'C', max: 2, used: 2, refresh: 'dawn' },
  ];
  ClassResources.applyRest(res, ['sr']);
  assert.deepEqual(res.map(r => r.used), [0, 2, 2]);
  ClassResources.applyRest(res, ['lr', 'sr']);
  assert.deepEqual(res.map(r => r.used), [0, 0, 2]);
});

test('every resource definition is well formed', () => {
  const groups = { ...ClassResources.CLASS_RESOURCES, ...ClassResources.SUBCLASS_RESOURCES, ...ClassResources.RACE_RESOURCES, ...ClassResources.FEAT_RESOURCES };
  for (const [owner, defs] of Object.entries(groups)) {
    for (const def of defs) {
      assert.ok(def.name, `${owner}: missing name`);
      assert.ok(['sr', 'lr', 'dawn', 'manual'].includes(def.refresh), `${owner}/${def.name}: bad refresh ${def.refresh}`);
      assert.ok(def.maxAt !== undefined, `${owner}/${def.name}: missing maxAt`);
    }
  }
});

test('reconcile corrects limits, keeps used counts and hand-added resources', () => {
  const data = {
    charClass: 'Druid', charLevel: '5', wis: 16,
    resources: [
      { name: 'Wild Shape', max: 3, used: 1, refresh: 'lr' },
      { name: 'Ring charges', max: 7, used: 2, refresh: 'dawn' },
    ],
  };
  ClassResources.reconcileResources(data);
  assert.deepEqual(plain(data.resources), [
    { name: 'Wild Shape', max: 2, used: 1, refresh: 'sr' },
    { name: 'Ring charges', max: 7, used: 2, refresh: 'dawn' },
  ]);
});

test('reconcile removes class features the level no longer reaches', () => {
  const data = { charClass: 'Cleric', charLevel: '1', resources: [{ name: 'Channel Divinity', max: 1, used: 0, refresh: 'sr' }] };
  ClassResources.reconcileResources(data);
  assert.deepEqual(plain(data.resources), []);
});

test('reconcile covers every class of a multiclass character', () => {
  const data = {
    charClass: 'Fighter', charLevel: '9', cha: 16,
    multiclasses: [{ className: 'Bard', level: 1 }],
    resources: [],
  };
  ClassResources.reconcileResources(data);
  const byName = Object.fromEntries(plain(data.resources).map(r => [r.name, r.max]));
  assert.equal(byName['Indomitable'], 1, 'levelling a second class must not lower the first class to its level');
  assert.equal(byName['Action Surge'], 1);
  assert.equal(byName['Bardic Inspiration'], 3);
});

test('Channel Divinity from two classes gives no extra uses', () => {
  const data = { charClass: 'Cleric', charLevel: '6', multiclasses: [{ className: 'Paladin', level: 3 }], cha: 10, resources: [] };
  ClassResources.reconcileResources(data);
  const uses = plain(data.resources).filter(r => r.name === 'Channel Divinity');
  assert.equal(uses.length, 1);
  assert.equal(uses[0].max, 2);
});

test('Metamagic Adept adds to a Sorcerer pool', () => {
  const data = { charClass: 'Sorcerer', charLevel: '5', feats: [{ name: 'Metamagic Adept' }], resources: [] };
  ClassResources.reconcileResources(data);
  assert.equal(plain(data.resources).find(r => r.name === 'Sorcery Points').max, 7);
  assert.equal(plain(data.resources).some(r => r.name === 'Metamagic Sorcery Points'), false);
});

test('ability limits follow the score', () => {
  const data = { charClass: 'Bard', charLevel: '1', resources: [{ name: 'Bardic Inspiration', max: 2, used: 2, refresh: 'lr' }] };
  assert.equal(ClassResources.syncAbilityLimits(data, { cha: 1 }), true);
  assert.equal(data.resources[0].max, 1);
  assert.equal(data.resources[0].used, 1);
  assert.equal(ClassResources.syncAbilityLimits(data, { cha: 1 }), false);
});
