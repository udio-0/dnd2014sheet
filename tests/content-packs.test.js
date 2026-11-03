'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT, loadScripts, loadWithPacks, plain } = require('./helpers');

const packFiles = fs.readdirSync(path.join(ROOT, 'js/content')).filter(f => f.endsWith('.js'));

test('every pack file is loaded by index.html, and every script tag has a file', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const tags = [...html.matchAll(/src="js\/content\/([^"]+)"/g)].map(m => m[1]).sort();
  assert.deepEqual(tags, [...packFiles].sort());
});

test('packs load after the tables they fill in', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const at = s => html.indexOf(s);
  assert.ok(at('js/resources.js') < at('js/content-packs.js'));
  assert.ok(at('js/levelup.js') < at('js/content-packs.js'));
  assert.ok(at('js/content-packs.js') < at('js/content/'));
  assert.ok(at('js/content/') < at('js/app.js'));
});

test('every pack is valid', () => {
  const app = loadWithPacks();
  assert.equal(app.ContentPacks.all.length, packFiles.length);
  assert.deepEqual(plain(app.notices), []);
});

test('all 124 subclasses are covered, each named once', () => {
  const { ContentPacks } = loadWithPacks();
  const keys = ContentPacks.all.map(p => `${p.className}:${p.name}`);
  assert.equal(keys.length, 124);
  assert.equal(new Set(keys).size, 124);
});

test('a pack feeds resources and grants', () => {
  const { ClassResources, LevelUp } = loadWithPacks();
  const at = (cls, sub, level) => plain(ClassResources.getSubclassResources(cls, sub, level, { totalLevel: level, mods: { wis: 3 } }));
  assert.deepEqual(at('Cleric', 'Light Domain', 1), [{ name: 'Warding Flare', max: 3, used: 0, refresh: 'lr' }]);
  assert.equal(at('Fighter', 'Psi Warrior', 5).find(r => r.name === 'Psionic Energy Dice').max, 6);
  assert.deepEqual(at('Warlock', 'The Fiend', 5), []);
  assert.deepEqual(at('Warlock', 'The Fiend', 6).map(r => r.name), ["Dark One's Own Luck"]);
  assert.equal(plain(LevelUp.SUBCLASS_GRANTS['Cleric:Life Domain'][1].spells)[0].name, 'Bless');
  assert.equal(plain(LevelUp.SUBCLASS_GRANTS['Cleric:Life Domain'][1].spells)[0].alwaysPrepared, true);
});

test('a resource can be used during a Short Rest', () => {
  const { ClassResources } = loadWithPacks();
  const res = plain(ClassResources.getSubclassResources('Druid', 'Circle of the Land', 2));
  assert.equal(res[0].usableOnShortRest, true);
});

test('cantrips are not always prepared', () => {
  const { LevelUp } = loadWithPacks();
  const guidance = plain(LevelUp.SUBCLASS_GRANTS['Bard:College of Spirits'][3].spells)[0];
  assert.equal(guidance.name, 'Guidance');
  assert.equal(guidance.alwaysPrepared, undefined);
});

test('expanded spell lists follow the choice made', () => {
  const { ContentPacks } = loadWithPacks();
  const key = 'Warlock:The Genie:variant';
  assert.deepEqual(plain(ContentPacks.expandedList('Warlock', 'The Genie', {})).spells, []);
  const dao = plain(ContentPacks.expandedList('Warlock', 'The Genie', { subclassChoices: { [key]: 'Dao' } }));
  assert.ok(dao.spells.includes('wish') && dao.spells.includes('spike growth'));
  assert.equal(dao.spells.includes('burning hands'), false);
  assert.deepEqual(plain(ContentPacks.expandedList('Fighter', 'Eldritch Knight', {})).classes, ['Wizard']);
  assert.deepEqual(plain(ContentPacks.expandedList('Sorcerer', 'Divine Soul', {})).classes, ['Cleric']);
});

test('choices wait for their level and stop once decided', () => {
  const { ContentPacks } = loadWithPacks();
  const ids = (data, level) => plain(ContentPacks.pendingChoices(data, [{ className: 'Cleric', subclassName: 'Arcana Domain', level }])).map(p => p.choice.id);
  assert.equal(ids({}, 1).length, 1);
  assert.equal(ids({}, 17).length, 5);
  const cantrips = ContentPacks.get('Cleric', 'Arcana Domain').choices.find(c => c.spellLevels[0] === 0);
  const decided = { subclassChoices: { [`Cleric:Arcana Domain:${cantrips.id}`]: ['Light', 'Mending'] } };
  assert.equal(ids(decided, 1).length, 0);
});

test('reconcile picks up pack resources for every class', () => {
  const { ClassResources } = loadWithPacks();
  const data = {
    charClass: 'Fighter', charLevel: '3', charSubclass: 'Samurai', con: 14,
    multiclasses: [{ className: 'Warlock', level: 1 }], mcSubclass_Warlock: 'The Hexblade',
    resources: [],
  };
  ClassResources.reconcileResources(data);
  const byName = Object.fromEntries(plain(data.resources).map(r => [r.name, r]));
  assert.equal(byName['Fighting Spirit'].max, 3);
  assert.equal(byName["Hexblade's Curse"].refresh, 'sr');
});

test('ability limits on a subclass feature follow the score', () => {
  const { ClassResources } = loadWithPacks();
  const data = { charClass: 'Cleric', charLevel: '1', charSubclass: 'War Domain', resources: [{ name: 'War Priest', max: 1, used: 1, refresh: 'lr' }] };
  assert.equal(ClassResources.syncAbilityLimits(data, { wis: 4 }), true);
  assert.equal(data.resources[0].max, 4);
});

test('an invalid pack is refused with a visible warning', () => {
  const app = loadWithPacks();
  const ok = app.ContentPacks.register({
    type: 'subclass', className: 'Fighter', name: 'Broken',
    source: { book: 'Notes', code: 'HB' }, review: { status: 'unreviewed' },
    resources: [{ name: 'Oops', maxAt: 1, refresh: 'sometimes' }],
  });
  assert.equal(ok, false);
  assert.match(app.notices[0].message, /bad refresh/);
  assert.equal(app.ClassResources.SUBCLASS_RESOURCES['Fighter:Broken'], undefined);
});
