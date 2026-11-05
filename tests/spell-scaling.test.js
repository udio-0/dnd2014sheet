'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts, plain } = require('./helpers');

const { scaleSpellDice, getRacialSpellUses, getSpellRollPlan, divineSmiteDice, scrollCastStats } = loadScripts('js/rules-cache.js', 'js/data.js');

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

const plan = (spell, dice, castLevel, characterLevel = 5) => plain(getSpellRollPlan(spell, dice, castLevel, characterLevel));

test('a spell attack rolls to hit, then its damage', () => {
  const p = plan({ name: 'Fire Bolt', level: 0, spellAttack: ['R'], damageInflict: ['fire'], entries: ['You deal {@damage 1d10} fire damage.'] }, ['2d10']);
  assert.equal(p.type, 'attack');
  assert.deepEqual(p.dice, ['2d10']);
  assert.equal(p.damageType, 'fire');
});

test('a saving throw spell names the save and rolls its damage', () => {
  const p = plan({ name: 'Burning Hands', level: 1, savingThrow: ['dexterity'], damageInflict: ['fire'], duration: [{ type: 'instant' }], entries: ['Takes {@damage 3d6} fire damage on a failed save, or half as much damage on a successful one.'] }, ['3d6']);
  assert.equal(p.type, 'save');
  assert.equal(p.save, 'dexterity');
  assert.equal(p.half, true);
});

test('damage that comes later is left until then', () => {
  const p = plan({ name: 'Moonbeam', level: 2, savingThrow: ['constitution'], damageInflict: ['radiant'], duration: [{ type: 'timed', concentration: true }], entries: ['When a creature enters the area or starts its turn there, it takes {@damage 2d10} radiant damage.'] }, ['2d10']);
  assert.equal(p.type, 'later');
});

test('healing adds the spellcasting modifier only where the spell says so', () => {
  const cure = plan({ name: 'Cure Wounds', level: 1, entries: ['A creature regains a number of hit points equal to {@dice 1d8} + your spellcasting ability modifier.'] }, ['1d8']);
  assert.equal(cure.type, 'heal');
  assert.equal(cure.addMod, true);
});

test('dice added together roll together, and later dice do not', () => {
  const bolt = plan({ name: 'Chaos Bolt', level: 1, spellAttack: ['R'], damageInflict: ['acid'], entries: ['On a hit, the target takes {@damage 2d8} + {@damage 1d6} damage.'] }, ['2d8', '1d6']);
  assert.deepEqual(bolt.dice, ['2d8', '1d6']);
  const knife = plan({ name: 'Ice Knife', level: 1, spellAttack: ['R'], damageInflict: ['cold'], entries: ['On a hit, {@damage 1d10} piercing damage.', 'It explodes for {@damage 2d6} cold damage.'] }, ['1d10', '2d6']);
  assert.deepEqual(knife.dice, ['1d10']);
});

test('spells with several hits count them', () => {
  const ray = { name: 'Scorching Ray', level: 2, spellAttack: ['R'], damageInflict: ['fire'], entries: ['Each ray deals {@damage 2d6} fire damage.'] };
  assert.equal(plan(ray, ['2d6'], 2).hits, 3);
  assert.equal(plan(ray, ['2d6'], 4).hits, 5);
  const blast = { name: 'Eldritch Blast', level: 0, spellAttack: ['R'], damageInflict: ['force'], entries: ['{@damage 1d10} force damage.'] };
  assert.deepEqual([1, 5, 11, 17].map(l => plan(blast, ['2d10'], null, l).hits), [1, 2, 3, 4]);
  assert.deepEqual(plan(blast, ['2d10'], null, 5).dice, ['1d10']);
});

test('a weapon spell adds its on-hit dice from the tier reached', () => {
  const blade = { name: 'Booming Blade', level: 0, spellAttack: ['M'], damageInflict: ['thunder'], entries: [], scalingLevelDice: [
    { label: 'thunder damage on moving', scaling: { 1: '1d8', 5: '2d8', 11: '3d8', 17: '4d8' } },
    { label: 'thunder damage on hit', scaling: { 5: '1d8', 11: '2d8', 17: '3d8' } },
  ] };
  const low = plan(blade, [], null, 1);
  assert.equal(low.type, 'weapon');
  assert.deepEqual(low.dice, []);
  assert.equal(low.later.dice, '1d8');
  const high = plan(blade, [], null, 11);
  assert.deepEqual(high.dice, ['2d8']);
  assert.equal(high.later.dice, '3d8');
});

test('a smite waits for the hit, and knows which attacks it can go on', () => {
  const smite = plan({ name: 'Searing Smite', level: 1, damageInflict: ['fire'], entries: ['The next time you hit a creature with a melee weapon attack, it deals an extra {@damage 1d6} fire damage.'] }, ['1d6']);
  assert.equal(smite.type, 'rider');
  assert.equal(smite.melee, true);
  assert.deepEqual(smite.dice, ['1d6']);
  const thorns = plan({ name: 'Hail of Thorns', level: 1, damageInflict: ['piercing'], entries: ['The next time you hit a creature with a ranged weapon attack, thorns deal {@damage 1d10} piercing damage.'] }, ['1d10']);
  assert.deepEqual(thorns.dice, []);
  assert.equal(thorns.ranged, true);
});

test('spells whose dice come later wait, whatever the wording around them', () => {
  const geas = plan({ name: 'Geas', level: 5, savingThrow: ['wisdom'], damageInflict: ['psychic'], entries: ['If it acts against your instructions it takes {@damage 5d10} psychic damage.'] }, ['5d10']);
  assert.equal(geas.type, 'later');
  const heat = plan({ name: 'Heat Metal', level: 2, savingThrow: ['constitution'], damageInflict: ['fire'], entries: ['Any creature touching it takes {@damage 2d8} fire damage when you cast the spell.'] }, ['2d8']);
  assert.equal(heat.type, 'damage');
  const regen = plan({ name: 'Regenerate', level: 7, duration: [{ type: 'timed' }], entries: ['The target regains {@dice 4d8 + 15} hit points. It regains 1 at the start of its turn.'] }, ['4d8 + 15']);
  assert.equal(regen.type, 'heal');
});

test('a damage type stops at the word damage', () => {
  const p = plan({ name: 'Burning Hands', level: 1, savingThrow: ['dexterity'], damageInflict: ['fire'], entries: ['It takes {@damage 3d6} fire damage on a failed save, or half as much damage on a successful one.'] }, ['3d6']);
  assert.equal(p.damageType, 'fire');
});

test('a spell with dice that are not damage rolls nothing by itself', () => {
  assert.equal(plan({ name: 'Bless', level: 1, entries: ['Add a {@dice d4} to the roll.'] }, ['1d4']).type, 'none');
  assert.equal(plan({ name: 'Sleep', level: 1, entries: ['Roll {@dice 5d8}; the total is how many hit points of creatures this spell can affect.'] }, ['5d8']).type, 'pool');
});

test('Divine Smite grows with the slot, up to 5d8', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 9].map(l => divineSmiteDice(l, false)), ['2d8', '3d8', '4d8', '5d8', '5d8', '5d8']);
});

test('undead and fiends take 1d8 more, even past the limit', () => {
  assert.equal(divineSmiteDice(1, true), '3d8');
  assert.equal(divineSmiteDice(4, true), '6d8');
});

test('a scroll has the save DC and attack bonus for its level', () => {
  assert.deepEqual(plain(scrollCastStats(0)), { dc: 13, attack: 5 });
  assert.deepEqual(plain(scrollCastStats(3)), { dc: 15, attack: 7 });
  assert.deepEqual(plain(scrollCastStats(5)), { dc: 17, attack: 9 });
  assert.deepEqual(plain(scrollCastStats(7)), { dc: 18, attack: 10 });
  assert.deepEqual(plain(scrollCastStats(9)), { dc: 19, attack: 11 });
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
