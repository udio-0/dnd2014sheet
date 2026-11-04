'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts, plain } = require('./helpers');

const { resolveCopies, applyBackgroundCorrections, combineEquipmentRows } = loadScripts('js/rules-cache.js', 'js/data.js');
const feature = name => ({ name, type: 'entries', entries: ['Text.'] });

test('a copy takes what it lacks from the original', () => {
  const [, copy] = plain(resolveCopies([
    { name: 'Base', source: 'PHB', page: 1, skills: ['a'], entries: [feature('One')] },
    { name: 'Copy', source: 'XGE', page: 9, _copy: { name: 'Base', source: 'PHB' } },
  ]));
  assert.deepEqual(copy.skills, ['a']);
  assert.equal(copy.entries[0].name, 'One');
  assert.equal(copy.source, 'XGE', 'its own source stays');
  assert.equal(copy.page, 9, 'its own page stays');
});

test('what a copy sets itself wins', () => {
  const [, copy] = plain(resolveCopies([
    { name: 'Base', source: 'PHB', skills: ['a'] },
    { name: 'Copy', source: 'PHB', skills: ['b'], _copy: { name: 'Base', source: 'PHB' } },
  ]));
  assert.deepEqual(copy.skills, ['b']);
});

test('changes to entries are applied', () => {
  const base = { name: 'Base', source: 'PHB', entries: [feature('One'), feature('Two')] };
  const names = mod => plain(resolveCopies([JSON.parse(JSON.stringify(base)), { name: 'Copy', source: 'PHB', _copy: { name: 'Base', source: 'PHB', _mod: { entries: mod } } }]))[1].entries.map(e => e.name);
  assert.deepEqual(names({ mode: 'replaceArr', replace: 'One', items: feature('New') }), ['New', 'Two']);
  assert.deepEqual(names({ mode: 'replaceArr', replace: { index: 1 }, items: feature('New') }), ['One', 'New']);
  assert.deepEqual(names({ mode: 'replaceArr', replace: { index: 9 }, items: feature('New') }), ['One', 'Two']);
  assert.deepEqual(names({ mode: 'insertArr', index: 1, items: feature('New') }), ['One', 'New', 'Two']);
  assert.deepEqual(names({ mode: 'appendArr', items: feature('New') }), ['One', 'Two', 'New']);
  assert.deepEqual(names({ mode: 'removeArr', names: 'One' }), ['Two']);
  assert.deepEqual(names([{ mode: 'appendArr', items: feature('A') }, { mode: 'prependArr', items: feature('B') }]), ['B', 'One', 'Two', 'A']);
});

test('a copy does not change the original', () => {
  const [base] = plain(resolveCopies([
    { name: 'Base', source: 'PHB', entries: [feature('One')] },
    { name: 'Copy', source: 'PHB', _copy: { name: 'Base', source: 'PHB', _mod: { entries: { mode: 'appendArr', items: feature('New') } } } },
  ]));
  assert.equal(base.entries.length, 1);
});

test('copies of copies resolve, in any order', () => {
  const [last] = plain(resolveCopies([
    { name: 'C', source: 'X', _copy: { name: 'B', source: 'X' } },
    { name: 'B', source: 'X', _copy: { name: 'A', source: 'X', _mod: { entries: { mode: 'appendArr', items: feature('FromB') } } } },
    { name: 'A', source: 'X', skills: ['a'], entries: [feature('FromA')] },
  ]));
  assert.deepEqual(last.skills, ['a']);
  assert.deepEqual(last.entries.map(e => e.name), ['FromA', 'FromB']);
});

test('a loop or a missing original leaves the entry alone', () => {
  const list = plain(resolveCopies([
    { name: 'A', source: 'X', _copy: { name: 'B', source: 'X' } },
    { name: 'B', source: 'X', _copy: { name: 'A', source: 'X' } },
    { name: 'C', source: 'X', _copy: { name: 'Gone', source: 'X' } },
  ]));
  assert.equal(list.length, 3);
  assert.equal(list[2].entries, undefined);
});

test('a correction swaps one item and keeps the rest', () => {
  const [gladiator] = plain(applyBackgroundCorrections([{
    name: 'Variant Entertainer (Gladiator)',
    startingEquipment: [{ _: [{ equipmentType: 'instrumentMusical' }, 'costume clothes|phb', { item: 'pouch|phb', containsValue: 1500 }] }],
  }]));
  const row = gladiator.startingEquipment[0];
  assert.deepEqual(Object.keys(row), ['a', 'b']);
  assert.equal(row.a[0], 'trident|phb');
  assert.equal(row.b[0], 'net|phb');
  assert.equal(row.a.length, 3);
  assert.equal(row.b[2].containsValue, 1500);
  assert.equal(row.a.some(it => it.equipmentType), false);
});

test('a correction leaves everything else, and data it no longer fits, alone', () => {
  const other = { name: 'Entertainer', startingEquipment: [{ _: [{ equipmentType: 'instrumentMusical' }] }] };
  const changed = { name: 'Variant Entertainer (Gladiator)', startingEquipment: [{ _: ['trident|phb'] }] };
  const before = JSON.stringify([other, changed]);
  assert.equal(JSON.stringify(applyBackgroundCorrections([other, changed])), before);
});

test('equipment rows combine into complete packages', () => {
  const combine = rows => plain(combineEquipmentRows(rows));
  assert.deepEqual(combine([{ _: ['x'] }]), [{ _: ['x'] }], 'one row is left alone');
  assert.deepEqual(combine([{ _: ['x'] }, { a: ['p'], b: ['q'] }]), [{ a: ['x', 'p'], b: ['x', 'q'] }]);
  assert.deepEqual(combine([{ a: ['p'], b: ['q'] }, { _: ['x'] }]), [{ a: ['p', 'x'], b: ['q', 'x'] }]);
  assert.deepEqual(combine([{ _: ['x'] }, { _: ['y'] }]), [{ _: ['x', 'y'] }]);
  assert.deepEqual(combine([{ a: ['p'], b: ['q'] }, { a: ['r'], b: ['s'] }, { _: ['x'] }]), [{
    aa: ['p', 'r', 'x'], ab: ['p', 's', 'x'], ba: ['q', 'r', 'x'], bb: ['q', 's', 'x'],
  }]);
  assert.equal(combineEquipmentRows(undefined), undefined);
});

test('names match in any case', () => {
  const [, copy] = plain(resolveCopies([
    { name: 'Base Item', source: 'PHB', weight: 3 },
    { name: 'Copy', source: 'PHB', _copy: { name: 'base item', source: 'phb' } },
  ]));
  assert.equal(copy.weight, 3);
});
