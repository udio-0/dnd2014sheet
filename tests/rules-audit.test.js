'use strict';
// Rules the 2014 audit found the app getting wrong, each checked against the book's numbers.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('vm');
const { loadScripts, plain } = require('./helpers');

const app = loadScripts('js/rules-cache.js', 'js/data.js');

test('a lineage\'s walking speed wins over the race\'s, and "true" speeds equal walking', () => {
  const elf = { speed: 30, flySpeed: 0, swimSpeed: 0, climbSpeed: 0 };
  assert.deepEqual(plain(app.getRaceSpeeds(elf, { speed: 35 })), { walk: 35, fly: 0, swim: 0, climb: 0 }, 'Wood Elf');
  assert.deepEqual(plain(app.getRaceSpeeds(elf, null)), { walk: 30, fly: 0, swim: 0, climb: 0 });
  assert.deepEqual(plain(app.getRaceSpeeds(elf, { speed: { walk: 30, swim: true } })), { walk: 30, fly: 0, swim: 30, climb: 0 }, 'Water Genasi (MPMM)');
  assert.deepEqual(plain(app.getRaceSpeeds({ speed: 20, flySpeed: 50 }, null)), { walk: 20, fly: 50, swim: 0, climb: 0 }, 'Aarakocra (DMG)');
  assert.deepEqual(plain(app.getRaceSpeeds({ speed: 35, climbSpeed: 35 }, null)), { walk: 35, fly: 0, swim: 0, climb: 35 }, 'Dhampir');
  assert.deepEqual(plain(app.getRaceSpeeds({ speed: 30 }, { speed: 40 })), { walk: 40, fly: 0, swim: 0, climb: 0 }, 'Kessig');
});

test('a class taken as a multiclass gives what the PHB table (p.164) lists, and only that', () => {
  // The 5etools-2014 data, as the classes have it.
  vm.runInContext(`
    DndData.classDetails.Bard = { class: { multiclassing: { proficienciesGained: { skills: [{ choose: { from: ['athletics', 'sleight of hand', 'animal handling'], count: 1 } }], toolProficiencies: [{ anyMusicalInstrument: 1 }], armor: ['light'] } } } };
    DndData.classDetails.Rogue = { class: { multiclassing: { proficienciesGained: { skills: [{ choose: { from: ['acrobatics', 'stealth'], count: 1 } }], toolProficiencies: [{ "thieves' tools": true }], armor: ['light'] } } } };
    DndData.classDetails.Artificer = { class: { multiclassing: { proficienciesGained: { toolProficiencies: [{ "thieves' tools": true, "tinker's tools": true }], armor: ['light', 'medium', 'shield'] } } } };
    DndData.classDetails.Druid = { class: { multiclassing: { proficienciesGained: { armor: ['light', 'medium', { proficiency: 'shield', full: 'shields (druids will not wear armor or use shields made of metal)' }] } } } };
    DndData.classDetails.Wizard = { class: { multiclassing: { requirements: { int: 13 } } } };
  `, app);
  const bard = plain(app.getMulticlassGains('Bard'));
  assert.deepEqual(bard.skill, { count: 1, from: ['athletics', 'sleightOfHand', 'animalHandling'] }, 'skill keys as the sheet names them');
  assert.equal(bard.instrument, true);
  assert.deepEqual(plain(app.getMulticlassGains('Artificer').tools), ["Thieves' Tools", "Tinker's Tools"], "tinker's, not Tinker'S");
  assert.deepEqual(plain(app.getMulticlassGains('Wizard')), { armor: [], weapons: [], tools: [], skill: null, instrument: false }, 'a Wizard gives nothing');
  assert.equal(app.getMulticlassGains('Druid').armor.length, 3, "a druid's shields stay, with their note");
  const all = plain(app.multiclassProficiencies([{ className: 'Bard', level: 1, profPicks: { skill: 'athletics', instrument: 'Lute' } }, { className: 'Rogue', level: 2 }]));
  assert.deepEqual(all, { armor: ['light', 'light'], weapons: [], tools: ['Lute', "Thieves' Tools"] });
});

test("a race's limited traits get their uses from their own words", () => {
  const w = loadScripts('js/rules-cache.js', 'js/data.js', 'js/resources.js');
  // Made-up race with each wording the 2014 books use.
  vm.runInContext(`
    DndData.races = [{ name: 'Testfolk', source: 'X', entries: [
      { name: 'Hop', entries: ['You can use it a number of times equal to your proficiency bonus, and you regain all expended uses when you finish a long rest.'] },
      { name: 'Roar', entries: ["Starting at 3rd level, you can roar. Once you use this trait, you can't use it again until you finish a short or long rest."] },
      { name: 'Step', entries: ["As a bonus action, you teleport. Once you use this trait, you can't do so again until you finish a long rest.", 'Starting at 3rd level, you also gain resistance.'] },
      { name: 'Magic', entries: ["You know the {@spell light} cantrip. Once you cast it, you can't do so again until you finish a long rest."] },
      { name: 'Agility', entries: ["Once you use this trait, you can't use it again until you move 0 feet on one of your turns."] },
    ] }];
    DndData.subraces = [];
  `, w);
  const at = level => plain(w.ClassResources.getRaceResources('Testfolk', level, '')).map(r => `${r.name} ${r.max}/${r.refresh}`);
  assert.deepEqual(at(1), ['Hop 2/lr', 'Step 1/lr'], 'a trait that adds something at 3rd level works from 1st; spells and turn limits are not counted here');
  assert.deepEqual(at(5), ['Hop 3/lr', 'Roar 1/sr', 'Step 1/lr'], 'one that opens with its level comes at that level');
});

test("a long rest gives back half of all Hit Dice together, at least one", () => {
  const w = loadScripts('js/rules-cache.js', 'js/data.js', 'js/sheet.js');
  const regain = dice => plain(vm.runInContext(`Sheet._regainHitDice(${JSON.stringify(dice)})`, w)).map(d => d.used);
  assert.deepEqual(regain([{ die: 10, total: 5, used: 5 }, { die: 6, total: 3, used: 3 }]), [1, 3], '8 dice: 4 back, the d10s first');
  assert.deepEqual(regain([{ die: 8, total: 1, used: 1 }]), [0], 'at least one');
  assert.deepEqual(regain([{ die: 12, total: 1, used: 1 }, { die: 10, total: 1, used: 1 }, { die: 8, total: 1, used: 1 }]), [0, 1, 1], 'three 1st-level classes: one die, not one of each');
});
