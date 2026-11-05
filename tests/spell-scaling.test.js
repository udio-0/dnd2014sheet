'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts, plain } = require('./helpers');

const { scaleSpellDice, getRacialSpellUses } = loadScripts('js/rules-cache.js', 'js/data.js');

const higher = (...tags) => [{ type: 'entries', name: 'At Higher Levels', entries: tags.map(t => `increases by {@scaledamage ${t}}`) }];
const scaled = (...args) => plain(scaleSpellDice(...args));

test('a spell gains its dice for each slot level above its own', () => {
  const fireball = { level: 3, entriesHigherLevel: higher('8d6|3-9|1d6') };
  assert.deepEqual(scaled(fireball, ['8d6'], 3, 5), ['8d6']);
  assert.deepEqual(scaled(fireball, ['8d6'], 5, 5), ['10d6']);
  assert.deepEqual(scaled(fireball, ['8d6'], null, 5), ['8d6']);
});

test('a spell that scales every two levels only steps on those levels', () => {
  const weapon = { level: 2, entriesHigherLevel: higher('1d8|2,4,6,8|1d8') };
  assert.deepEqual(scaled(weapon, ['1d8'], 3, 5), ['1d8']);
  assert.deepEqual(scaled(weapon, ['1d8'], 4, 5), ['2d8']);
  assert.deepEqual(scaled(weapon, ['1d8'], 9, 5), ['4d8']);
});

test('only the dice a tag names change', () => {
  const storm = { level: 4, entriesHigherLevel: higher('2d8|4-9|1d8') };
  assert.deepEqual(scaled(storm, ['2d8', '4d6'], 5, 9), ['3d8', '4d6']);
  const arrow = { level: 3, entriesHigherLevel: higher('4d8;2d8|3-9|1d8') };
  assert.deepEqual(scaled(arrow, ['4d8', '2d8'], 4, 9), ['5d8', '3d8']);
});

test('dice that do not simply add up are left alone', () => {
  const weapon = { level: 3, entriesHigherLevel: higher('1d4|3-9|2d4', '1d4|3-9|3d4') };
  assert.deepEqual(scaled(weapon, ['1d4'], 7, 9), ['1d4']);
  const mixed = { level: 1, entriesHigherLevel: higher('2d8|1-9|1d6') };
  assert.deepEqual(scaled(mixed, ['2d8'], 3, 9), ['2d8']);
  assert.deepEqual(scaled({ level: 1 }, ['1d4 + 1'], 3, 9), ['1d4 + 1']);
});

test('a flat bonus stays on the roll', () => {
  const spell = { level: 1, entriesHigherLevel: higher('1d8|1-9|1d8') };
  assert.deepEqual(scaled(spell, ['1d8 + 4'], 2, 9), ['2d8 + 4']);
});

test('a cantrip offers one roll, for the character level', () => {
  const bolt = { level: 0, scalingLevelDice: { scaling: { 1: '1d10', 5: '2d10', 11: '3d10', 17: '4d10' } } };
  const tiers = ['1d10', '2d10', '3d10'];
  assert.deepEqual(scaled(bolt, tiers, null, 4), ['1d10']);
  assert.deepEqual(scaled(bolt, tiers, null, 5), ['2d10']);
  assert.deepEqual(scaled(bolt, tiers, null, 20), ['4d10']);
});

test('racial spell uses come from the data', () => {
  const tiefling = [{ innate: { 3: { daily: { 1: ['hellish rebuke#2'] } }, 5: { daily: { 1: ['darkness'] } } }, known: { 1: ['thaumaturgy#c'] } }];
  assert.deepEqual(plain(getRacialSpellUses(tiefling, '')), [
    { spells: ['hellish rebuke'], count: 1, refresh: 'lr', level: 3, castLevel: 2, slots: false },
    { spells: ['darkness'], count: 1, refresh: 'lr', level: 5, castLevel: null, slots: false },
  ]);
});

test('spells listed together each have their own use', () => {
  const listed = [{ known: { 1: { rest: { 1: ['detect magic', 'disguise self'] } } } }];
  assert.deepEqual(plain(getRacialSpellUses(listed, '')).map(u => [u.spells[0], u.count, u.refresh]), [
    ['detect magic', 1, 'sr'],
    ['disguise self', 1, 'sr'],
  ]);
  const each = [{ innate: { _: { daily: { '1e': ['blur', 'disguise self'] } } } }];
  assert.equal(getRacialSpellUses(each, '').length, 2);
});

test('a plain list follows the trait that names the spell', () => {
  const trait = text => ({ type: 'entries', entries: [text] });
  const uses = (spell, text) => plain(getRacialSpellUses([{ innate: { 1: [spell] } }], '', [trait(text)]));
  const once = uses('cure wounds', "You can cast {@spell cure wounds}. You can't cast it again until you finish a long rest.");
  assert.deepEqual(once.map(u => [u.count, u.refresh, u.slots]), [[1, 'lr', false]]);
  const rest = uses('jump', "You can cast {@spell jump}. You can't cast it again until you finish a short or long rest.");
  assert.equal(rest[0].refresh, 'sr');
  assert.deepEqual(uses('animal friendship', 'You can cast {@spell animal friendship} an unlimited number of times.'), []);
  const slots = uses('gust of wind', 'You can cast {@spell gust of wind}. You can also cast it using any spell slots you have.');
  assert.equal(slots[0].slots, true);
  const list = plain(getRacialSpellUses([{ known: { 1: ['thaumaturgy'] } }], '', []));
  assert.deepEqual(list, []);
});

test('another trait about the same spell does not confuse it', () => {
  const traits = [{ entries: ['{@spell shield} is on your class list. Slots are not mentioned here.'] }];
  assert.equal(plain(getRacialSpellUses([{ innate: { 1: ['sleep'] } }], '', traits))[0].slots, false);
});

test('racial spells are sorted by the character level that gains them', () => {
  const { parseRacialSpells } = loadScripts('js/rules-cache.js', 'js/data.js');
  const parsed = parseRacialSpells([{
    known: { 1: ['thaumaturgy#c'] },
    innate: { _: { daily: { 1: ['sleep'] } }, 1: ['cure wounds'], 3: { daily: { 1: ['hellish rebuke#2'] } }, 5: { will: ['darkness'] } },
  }], '');
  assert.deepEqual(plain(parsed.cantrips), ['thaumaturgy']);
  assert.deepEqual(plain(parsed.level1).sort(), ['cure wounds', 'sleep']);
  assert.deepEqual(plain(parsed.level3), ['hellish rebuke']);
  assert.deepEqual(plain(parsed.level5), ['darkness']);
});

test('spells usable per rest, known or innate, are gained too', () => {
  const { parseRacialSpells } = loadScripts('js/rules-cache.js', 'js/data.js');
  const known = parseRacialSpells([{ known: { 1: { rest: { 1: ['detect magic', 'disguise self'] } } } }], '');
  assert.deepEqual(plain(known.level1), ['detect magic', 'disguise self']);
  assert.deepEqual(plain(known.cantrips), []);
  const innate = parseRacialSpells([{ innate: { 1: { rest: { 1: ['comprehend languages'] } } } }], '');
  assert.deepEqual(plain(innate.level1), ['comprehend languages']);
});

test('the lineage named picks its own spells', () => {
  const blocks = [{ name: 'A', innate: { 3: { daily: { 1: ['sleep'] } } } }, { name: 'B', innate: { 3: { daily: { 1: ['shield'] } } } }];
  assert.deepEqual(plain(getRacialSpellUses(blocks, 'B'))[0].spells, ['shield']);
  assert.deepEqual(plain(getRacialSpellUses(null, 'B')), []);
});
