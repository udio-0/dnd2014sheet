'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts, plain } = require('./helpers');

const newStore = () => loadScripts('js/resources.js', 'js/store.js');

test('legacy character upgrades once and keeps its values', () => {
  const app = newStore();
  const { CharStore } = app;
  const id = CharStore.createCharacter({
    charName: 'Old Timer', charClass: 'Monk', charLevel: '5', charSpecies: 'Human',
    resources: [{ name: 'Discipline Points', max: 5, used: 3, refresh: 'sr' }],
  });

  CharStore.openCharacter(id);
  const after = plain(CharStore.activeData);

  assert.equal(after._meta.schemaVersion, CharStore.MIGRATIONS.length);
  assert.equal(after.charRace, 'Human');
  assert.equal(after.charSpecies, undefined);
  assert.deepEqual(after.resources, [{ name: 'Ki Points', max: 5, used: 3, refresh: 'sr' }]);

  // Saved to storage, and a second open changes nothing.
  assert.deepEqual(plain(CharStore.loadCharacter(id)), after);
  CharStore.openCharacter(id);
  assert.deepEqual(plain(CharStore.activeData), after);
});

test('2014 corrections fix limits and drop features that are not in the 2014 rules', () => {
  const { CharStore } = newStore();
  const data = {
    charName: 'S', charClass: 'Sorcerer', charLevel: '5', cha: 16, charRace: 'Dragonborn',
    feats: ['Lucky'],
    resources: [
      { name: 'Sorcery Points', max: 5, used: 2, refresh: 'lr' },
      { name: 'Innate Sorcery', max: 2, used: 0, refresh: 'lr' },
      { name: 'Sorcerous Restoration', max: 1, used: 1, refresh: 'lr' },
      { name: 'Breath Weapon', max: 3, used: 2, refresh: 'lr' },
      { name: 'Luck Points', max: 3, used: 1, refresh: 'lr' },
      { name: 'My Homebrew', max: 2, used: 1, refresh: 'sr' },
    ],
  };
  CharStore.migrateCharacter(data);
  assert.deepEqual(plain(data.resources), [
    { name: 'Sorcery Points', max: 5, used: 2, refresh: 'lr' },
    { name: 'Breath Weapon', max: 1, used: 1, refresh: 'sr', fromRace: true },
    { name: 'Luck Points', max: 3, used: 1, refresh: 'lr', fromFeat: true },
    { name: 'My Homebrew', max: 2, used: 1, refresh: 'sr' },
  ]);
});

test('characters adopt the missing features they earned', () => {
  const { CharStore } = newStore();
  const data = { charName: 'P', charClass: 'Paladin', charLevel: '1', cha: 14, resources: [] };
  CharStore.migrateCharacter(data);
  assert.deepEqual(plain(data.resources).map(r => [r.name, r.max]), [['Divine Sense', 3], ['Lay on Hands', 5]]);
});

test('storage keys never touch the 2024 app', () => {
  const app = newStore();
  const { CharStore } = app;
  const id = CharStore.createCharacter({ charName: 'Mine' });
  CharStore.openCharacter(id);
  CharStore.sv('charName', 'Mine too');
  clearTimeout(CharStore._snapshotTimer);
  for (let i = 0; i < app.localStorage.length; i++) {
    assert.match(app.localStorage.key(i), /^dnd14_/);
  }
});

test('backup round trip restores characters and settings', () => {
  const source = newStore();
  const id = source.CharStore.createCharacter({ charName: 'Bram', charLevel: '4', charRace: 'Elf' });
  const backup = plain(source.CharStore.exportEverything());
  backup.settings.dnd14_campaign_notes_v1 = '{"notes":[]}';

  const target = newStore();
  assert.equal(target.CharStore.isBackup(backup), true);
  assert.equal(target.CharStore.restoreEverything(backup), 1);
  assert.equal(target.CharStore.loadCharacter(id).charName, 'Bram');
  const summary = target.CharStore.listCharacters()[0];
  assert.equal(summary.id, id);
  assert.equal(summary.level, 4);
  assert.equal(summary.race, 'Elf');
  assert.equal(target.localStorage.getItem('dnd14_campaign_notes_v1'), '{"notes":[]}');
});

test('backup leaves other characters alone and replaces matching ones', () => {
  const { CharStore } = newStore();
  const keep = CharStore.createCharacter({ charName: 'Keep' });
  const change = CharStore.createCharacter({ charName: 'Before' });
  const backup = plain(CharStore.exportEverything());
  backup.characters = backup.characters.filter(c => c._meta.id === change);
  backup.characters[0].charName = 'After';

  CharStore.restoreEverything(backup);

  assert.equal(CharStore.loadCharacter(keep).charName, 'Keep');
  assert.equal(CharStore.loadCharacter(change).charName, 'After');
  assert.equal(CharStore.listCharacters().length, 2);
});

test('backup does not carry the rules data commit, or 2024 app settings', () => {
  const app = newStore();
  app.localStorage.setItem('dnd14_rules_commit', 'abc');
  app.localStorage.setItem('dnd14_theme_name', 'crimson');
  app.localStorage.setItem('dnd_theme_name', 'not mine');
  const { settings } = app.CharStore.exportEverything();
  assert.equal('dnd14_rules_commit' in settings, false);
  assert.equal(settings.dnd14_theme_name, 'crimson');
  assert.equal('dnd_theme_name' in settings, false);
});

test('a failed write warns the user instead of throwing', () => {
  const app = newStore();
  const { CharStore } = app;
  const id = CharStore.createCharacter({ charName: 'Full' });
  CharStore.openCharacter(id);
  app.localStorage.failWrites = true;

  assert.doesNotThrow(() => CharStore.sv('charName', 'Changed'));
  assert.equal(app.notices[0].key, 'storage-failed');
  clearTimeout(CharStore._snapshotTimer);
});

test('a failed create leaves no orphan index entry', () => {
  const app = newStore();
  app.localStorage.failWrites = true;
  assert.throws(() => app.CharStore.createCharacter({ charName: 'Nope' }), /storage is full/);
  app.localStorage.failWrites = false;
  assert.equal(app.CharStore.listCharacters().length, 0);
});

test('an attacks list a feat change doubled goes back to one of each', () => {
  const { CharStore } = newStore();
  const bow = { name: 'Longbow', ability: 'dex', prof: true, damageDice: '1d8', damageType: 'Piercing', _src: '', isSpell: false };
  const spell = { name: 'Ensnaring Strike', ability: 'wis', prof: true, damageDice: '1d6', damageType: 'Piercing', _src: '', isSpell: true };
  const sword = { ...bow, name: 'Rapier', ability: 'dex' };
  const run = [spell, bow, sword];
  const fix = attacks => { const data = { charName: 'R', attacks: plain(attacks), _meta: { schemaVersion: 3 } }; CharStore.migrateCharacter(data); return plain(data.attacks); };

  assert.deepEqual(fix([...run, ...run]), run);
  assert.deepEqual(fix([...run, ...run, ...run]), run);
  // Lists a player could have made stay as they are.
  assert.deepEqual(fix([bow, bow]), [bow, bow]);
  assert.deepEqual(fix([...run, spell, bow, { ...sword, featToggles: ['savage'] }]).length, 6);
  assert.deepEqual(fix(run), run);
});

test('undo and redo walk the edits, and a redraw after an undo leaves Redo alone', () => {
  const { CharStore } = newStore();
  const id = CharStore.createCharacter({ charName: 'Ana', gp: 1 });
  CharStore.openCharacter(id);
  CharStore.sv('gp', 99); // a write while the sheet opens is not an edit
  CharStore.finishLoading();
  assert.equal(CharStore._undoStack.length, 0);

  CharStore.sv('charName', 'Bea');
  CharStore._flushPendingSnapshot();
  CharStore.sv('gp', 5);
  CharStore._flushPendingSnapshot();
  assert.equal(CharStore._undoStack.length, 2);

  // Writing the same value again leaves nothing to undo, even when the save's time has moved on.
  CharStore.sv('gp', 5);
  CharStore._flushPendingSnapshot();
  assert.equal(CharStore._undoStack.length, 2);
  CharStore.activeData._meta.updatedAt = '2099-01-01T00:00:00.000Z';
  CharStore.sv('gp', 5);
  CharStore._flushPendingSnapshot();
  assert.equal(CharStore._undoStack.length, 2);

  CharStore.undo();
  assert.equal(CharStore.activeData.gp, 99);
  // What the sheet writes as it redraws doesn't count as an edit.
  CharStore._skipSnapshot = true; CharStore.sv('gp', 99); CharStore._skipSnapshot = false;
  CharStore.undo();
  assert.equal(CharStore.activeData.charName, 'Ana');
  CharStore.redo();
  CharStore.redo();
  assert.equal(CharStore.activeData.charName, 'Bea');
  assert.equal(CharStore.activeData.gp, 5);
  assert.equal(CharStore.loadCharacter(id).gp, 5);

  // A new edit after an undo ends what could be redone.
  CharStore.undo();
  CharStore.sv('charName', 'Cy');
  CharStore.redo();
  assert.equal(CharStore.activeData.charName, 'Cy');
  assert.equal(CharStore._redoStack.length, 0);
  clearTimeout(CharStore._snapshotTimer);
});

test('a respec to the character as made puts the build back, keeps what was played, and can be undone', () => {
  const { CharStore } = newStore();
  const made = { charName: 'Start', charLevel: '1', str: 15, feats: [], gp: 10, hpMax: 12, hpCurrent: 12, inventory: [] };
  const id = CharStore.createCharacter({ ...made });
  CharStore.openCharacter(id);
  CharStore.activeData._creationSnapshot = JSON.stringify(made);
  CharStore.finishLoading();
  // Played and built since: a level, a feat, a score, more hit points; coins, an item, XP, a new name.
  Object.assign(CharStore.activeData, { charLevel: '2', str: 17, feats: ['Tough'], hpMax: 30, hpCurrent: 25, subclassChoices: { a: 1 } });
  CharStore.sv('gp', 500);
  CharStore.sv('inventory', [{ name: 'Rope' }]);
  CharStore.sv('charXP', 300);
  CharStore.sv('charName', 'Renamed');
  assert.deepEqual(plain(CharStore.restorePoints()), [{ level: 1, made: true }]);
  assert.equal(CharStore.respecTo(1), true);
  const d = CharStore.activeData;
  assert.deepEqual([d.charLevel, d.str, plain(d.feats), d.hpMax, d.subclassChoices], ['1', 15, [], 12, undefined]);
  assert.deepEqual([d.gp, d.inventory.length, d.charXP, d.charName], [500, 1, 300, 'Renamed']);
  assert.equal(d.hpCurrent, 12, 'hit points come down to the maximum');
  assert.ok(d._creationSnapshot);
  assert.equal(d._meta.id, id);
  CharStore.undo();
  assert.deepEqual([CharStore.activeData.charLevel, CharStore.activeData.str], ['2', 17]);
  CharStore.redo();
  assert.equal(CharStore.activeData.str, 15);
  clearTimeout(CharStore._snapshotTimer);
});

test('each level confirmed is a point to come back to; a respec there drops the ones above', () => {
  const { CharStore } = newStore();
  const id = CharStore.createCharacter({ charName: 'Ida', charLevel: '1', int: 16, charSpells: [{ name: 'Magic Missile', level: 1 }] });
  CharStore.openCharacter(id);
  CharStore.activeData._creationSnapshot = JSON.stringify({ charLevel: '1', int: 16, charSpells: [{ name: 'Magic Missile', level: 1 }] });
  CharStore.finishLoading();
  const levelTo = (n, spells, extra = {}) => {
    Object.assign(CharStore.activeData, { charLevel: String(n), charSpells: spells, ...extra });
    CharStore.saveRestorePoint(n);
  };
  levelTo(2, [{ name: 'Magic Missile', level: 1 }, { name: 'Shield', level: 1 }]);
  levelTo(3, [{ name: 'Magic Missile', level: 1 }, { name: 'Shield', level: 1 }, { name: 'Misty Step', level: 2 }], { int: 18 });
  levelTo(4, [{ name: 'Magic Missile', level: 1 }, { name: 'Shield', level: 1 }, { name: 'Misty Step', level: 2 }, { name: 'Web', level: 2 }]);
  // The points don't carry what is played: no coins, no items, no notes of the story.
  CharStore.sv('gp', 99);
  assert.ok(!JSON.parse(CharStore.activeData._levelPoints[0].build).gp);
  assert.deepEqual(plain(CharStore.restorePoints()).map(p => p.level), [1, 2, 3]);
  // Learned from a scroll, and given by a ring: both stay through a respec.
  CharStore.activeData.charSpells.push({ name: 'Fireball', level: 3, byHand: true }, { name: 'Light', level: 0, itemSource: 'Ring of Light' });
  assert.equal(CharStore.respecTo(2), true);
  const d = CharStore.activeData;
  assert.equal(d.charLevel, '2');
  assert.equal(d.int, 16);
  assert.deepEqual(plain(d.charSpells.map(s => s.name)), ['Magic Missile', 'Shield', 'Fireball', 'Light']);
  assert.equal(d.gp, 99);
  assert.deepEqual(plain(d._levelPoints.map(p => p.level)), [2], 'the levels above are rebuilt from here');
  assert.deepEqual(plain(CharStore.restorePoints()).map(p => p.level), [1]);
  assert.equal(CharStore.respecTo(3), false, 'a point given up is gone');
  clearTimeout(CharStore._snapshotTimer);
});

test('a character with no points yet keeps the level its first level-up started from', () => {
  const { CharStore } = newStore();
  const id = CharStore.createCharacter({ charName: 'Old', charLevel: '5', str: 16, gp: 20 });
  CharStore.openCharacter(id);
  CharStore.finishLoading();
  assert.deepEqual(plain(CharStore.restorePoints()), [], 'made before points were kept: nothing to go back to');
  const start = CharStore.levelUpStart();
  assert.equal(start.level, 5);
  Object.assign(CharStore.activeData, { charLevel: '6', str: 18 });
  CharStore.saveRestorePoint(6, start);
  assert.deepEqual(plain(CharStore.restorePoints()), [{ level: 5, at: CharStore.activeData._levelPoints[0].at, was: true }]);
  // The next level-up starts where a point is already: it isn't kept twice.
  const next = CharStore.levelUpStart();
  Object.assign(CharStore.activeData, { charLevel: '7' });
  CharStore.saveRestorePoint(7, next);
  assert.deepEqual(plain(CharStore.activeData._levelPoints.map(p => p.level + (p.was ? 'was' : ''))), ['5was', '6', '7']);
  assert.equal(CharStore.respecTo(5), true);
  assert.equal(CharStore.activeData.str, 16);
  assert.equal(CharStore.activeData.charLevel, '5');

  // As made at the level the level-up starts from: the snapshot is that point already.
  const id2 = CharStore.createCharacter({ charName: 'New', charLevel: '1' });
  CharStore.openCharacter(id2);
  CharStore.activeData._creationSnapshot = JSON.stringify({ charLevel: '1' });
  CharStore.finishLoading();
  const s2 = CharStore.levelUpStart();
  CharStore.activeData.charLevel = '2';
  CharStore.saveRestorePoint(2, s2);
  assert.deepEqual(plain(CharStore.activeData._levelPoints.map(p => p.level)), [2]);
  assert.deepEqual(plain(CharStore.restorePoints()), [{ level: 1, made: true }]);
  clearTimeout(CharStore._snapshotTimer);
});
