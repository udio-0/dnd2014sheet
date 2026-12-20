/* =============================================
   MULTI-CHARACTER STORAGE
   ============================================= */
'use strict';

window.CharStore = {
  INDEX_KEY: 'dnd14_characters_index',
  CHAR_PREFIX: 'dnd14_char_',
  OLD_KEY: 'dnd2014_char_v2',
  BACKUP_FORMAT: 'dnd2014-backup-v1',

  activeId: null,
  activeData: {},
  _loading: false,  // true while sheet is initializing — suppresses markDirty

  // ---- SAFE WRITES ----
  // Returns false and warns the user if the browser refuses the write (usually storage full).
  safeSet(key, value) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (e) {
      console.error('localStorage write failed:', e);
      if (typeof AppNotice !== 'undefined') {
        AppNotice.show('storage-failed',
          'Your latest changes are NOT saved: the browser refused to store them, usually because its storage is full. Use Back Up Everything or Export on the home page, then free some space.');
      }
      return false;
    }
  },

  // ---- UNDO / REDO ----
  _undoStack: [],
  _redoStack: [],
  _MAX_UNDO: 50,
  _skipSnapshot: false,
  _pendingSnapshot: null,
  _snapshotTimer: null,

  // The state as of the last step: what Undo goes back to. A step is the difference between it and
  // the state now, so a change made in place before it was saved (a resource's uses, an item's
  // count) is caught as well as one saved as a new value.
  _baseline: null,

  // The state as a step keeps it: without the time of the last save, which every save changes, so
  // a write of the same value (a millisecond later) isn't taken for a change.
  _stateJson(data = this.activeData) {
    const meta = data?._meta;
    return JSON.stringify(data, function (key, value) { return this === meta && key === 'updatedAt' ? undefined : value; });
  },

  _snapshot() {
    // Opening a sheet, and redrawing it after an undo, write what they work out; neither is an edit.
    if (this._skipSnapshot || this._loading || !this.activeId) return;
    this._pendingSnapshot = true;
    // Debounce: the changes of the next 800ms make one step.
    clearTimeout(this._snapshotTimer);
    this._snapshotTimer = setTimeout(() => {
      this._commitPending();
      this._updateUndoButtons();
    }, 800);
  },

  // Keeps a step when something changed since the last one. A write of the same value leaves none.
  _commitPending() {
    this._pendingSnapshot = null;
    const now = this._stateJson();
    if (this._baseline !== null && now !== this._baseline) {
      this._undoStack.push(this._baseline);
      if (this._undoStack.length > this._MAX_UNDO) this._undoStack.shift();
      this._redoStack = [];
    }
    this._baseline = now;
  },

  // Starts the step history over from the state now (a sheet just opened).
  _startHistory() {
    clearTimeout(this._snapshotTimer);
    this._pendingSnapshot = null;
    this._undoStack = [];
    this._redoStack = [];
    this._baseline = this.activeId ? this._stateJson() : null;
    this._updateUndoButtons();
  },

  // Swaps in a saved state and redraws the sheet. What the redraw writes back belongs to that
  // state, so it records no step (it used to, and that step wiped Redo a moment later).
  _applyState(data) {
    clearTimeout(this._snapshotTimer);
    this._pendingSnapshot = null;
    this._skipSnapshot = true;
    try {
      this.activeData = data;
      this.saveCharacter(this.activeId, this.activeData);
      this._refreshSheet();
    } finally {
      this._skipSnapshot = false;
      this._pendingSnapshot = null;
      this._baseline = this._stateJson();
    }
    this._updateUndoButtons();
  },

  _flushPendingSnapshot() {
    // Commit any pending snapshot immediately (before undo/redo)
    clearTimeout(this._snapshotTimer);
    this._commitPending();
  },

  undo() {
    if (!this.activeId) return;
    this._flushPendingSnapshot();
    if (!this._undoStack.length) return;
    this._redoStack.push(this._stateJson());
    this._applyState(JSON.parse(this._undoStack.pop()));
  },

  redo() {
    if (!this._redoStack.length || !this.activeId) return;
    this._flushPendingSnapshot();
    if (!this._redoStack.length) return; // an edit just made ends what could be redone
    this._undoStack.push(this._stateJson());
    this._applyState(JSON.parse(this._redoStack.pop()));
  },

  _updateUndoButtons() {
    const undoBtn = document.getElementById('btn-undo');
    const redoBtn = document.getElementById('btn-redo');
    if (undoBtn) undoBtn.disabled = !this._undoStack.length;
    if (redoBtn) redoBtn.disabled = !this._redoStack.length;
  },

  // ---- RESPEC ----
  // A respec puts the build back as it was at an earlier level: class and levels, ability scores,
  // skills, spells, feats, class choices and the hit point maximum. What was played since stays:
  // items and coins, XP, hit points and conditions, the story and the portrait, settings. The
  // points to go back to: the character as made (its creation snapshot), and each level confirmed.

  // What a respec keeps. Everything else is the build. (Keys starting with _ are kept too: the
  // creation wizard's own records, which never change after it, and these restore points.)
  RESPEC_KEEPS: new Set([
    // Who they are
    'charName', 'charAge', 'charAlignment', 'charEyes', 'charHair', 'charHeight', 'charSkin', 'charWeight',
    'portraitData', 'backstory', 'personalityTraits', 'ideals', 'bonds', 'flaws', 'allies',
    // What they carry, and its charges (and resources added by hand, kept by reconcileResources)
    'inventory', 'customItems', 'cp', 'sp', 'ep', 'gp', 'pp', 'equipmentNotes', 'attacks', 'resources',
    'armorClass', 'acBeforeArmor', 'acFromRules',
    // Where they are in play
    'charXP', 'hpCurrent', 'hpTemp', 'hitDiceUsed', 'conditions', 'customConditions', 'combat', 'inspiration',
    'coverLevel', 'stableWakeHours', 'spellLastCast', 'dcTileKey',
    // What they added themselves, and settings
    'customFeatures', 'profExtras', 'resistances', 'immunities', 'vulnerabilities', 'raceDefenses', 'classDefenses', 'condDefenses', 'bpsNonmagicalOnly',
    'initiativeMisc', 'hpMethod', 'encumbrance', 'coinWeight', 'bagLimits',
  ]),
  _keptByRespec(key) {
    return key.startsWith('_') || this.RESPEC_KEEPS.has(key) || /^(combat_|slotUsed_)/.test(key) || /^d[sf]\d$/.test(key);
  },
  // The build alone: what a restore point keeps.
  _buildOf(data) {
    return Object.fromEntries(Object.entries(data || {}).filter(([k]) => !this._keptByRespec(k)));
  },
  // A character's level: its main class and any others, together.
  _levelOf(data) {
    return Math.min(20, (parseInt(data?.charLevel) || 1) + (data?.multiclasses || []).reduce((s, m) => s + (parseInt(m.level) || 1), 0));
  },

  // True if the active character carries a wizard-creation snapshot.
  hasCreationSnapshot() {
    return !!(this.activeData && this.activeData._creationSnapshot);
  },

  // The build as it is now, to keep as a restore point once the level-up it starts is confirmed.
  levelUpStart() {
    return this.activeData ? { level: this._levelOf(this.activeData), build: JSON.stringify(this._buildOf(this.activeData)) } : null;
  },

  // Saves the build as it is now, as the point to come back to at this level. Points at this level
  // or above (from a build that was respecced away) give way to it. `start` (from levelUpStart) is
  // the build the level-up began from: kept too when nothing holds its level yet, so a character
  // made before points were kept can go back from its first level-up on.
  saveRestorePoint(level = this._levelOf(this.activeData), start = null) {
    if (!this.activeId) return;
    const at = new Date().toISOString();
    const points = (this.activeData._levelPoints || []).filter(p => p.level < level);
    let madeAt = null;
    try { madeAt = this._levelOf(JSON.parse(this.activeData._creationSnapshot)); } catch { /* none */ }
    if (start?.build && start.level < level && start.level !== madeAt && !points.some(p => p.level === start.level)) {
      points.push({ level: start.level, at, was: true, build: start.build });
    }
    points.push({ level, at, build: JSON.stringify(this._buildOf(this.activeData)) });
    points.sort((a, b) => a.level - b.level);
    this.sv('_levelPoints', points);
  },

  // Where a respec can go, lowest first: { level, made } for the character as made, { level, at }
  // for a level confirmed, { level, at, was } for the level a level-up started from. Only levels
  // below the one now.
  restorePoints() {
    const d = this.activeData;
    if (!d) return [];
    const now = this._levelOf(d);
    const out = [];
    if (d._creationSnapshot) {
      try { out.push({ level: this._levelOf(JSON.parse(d._creationSnapshot)), made: true }); } catch { /* unreadable: not offered */ }
    }
    (d._levelPoints || []).forEach(p => { if (!out.some(o => o.level === p.level)) out.push({ level: p.level, at: p.at, ...(p.was ? { was: true } : {}) }); });
    return out.filter(p => p.level < now).sort((a, b) => a.level - b.level);
  },

  // Rebuilds the character as it was at that level (see above). Undoable like any change.
  // Returns true when done.
  respecTo(level) {
    if (!this.activeId) return false;
    const d = this.activeData;
    const point = this.restorePoints().find(p => p.level === level);
    if (!point) return false;
    let build;
    try { build = JSON.parse(point.made ? d._creationSnapshot : d._levelPoints.find(p => p.level === level).build); } catch { return false; }
    const next = {};
    Object.entries(d).forEach(([k, v]) => { if (this._keptByRespec(k)) next[k] = v; });
    Object.entries(build).forEach(([k, v]) => { if (!this._keptByRespec(k)) next[k] = v; });
    next.charSpells = this._respecSpells(d.charSpells || [], next.charSpells || []);
    // Class uses the levels no longer reach go; what items and the player added stays, as do uses spent.
    next.resources = JSON.parse(JSON.stringify(d.resources || []));
    if (typeof ClassResources !== 'undefined') ClassResources.reconcileResources(next, d);
    // The items stay, so what they add to the maximum is what they add now, on the build's.
    const itemHp = parseInt(d.itemHpBonus) || 0, itemHpThen = parseInt(next.itemHpBonus) || 0;
    if (next.hpMax != null && itemHp !== itemHpThen) next.hpMax = Math.max(1, (parseInt(next.hpMax) || 0) + itemHp - itemHpThen);
    next.itemHpBonus = itemHp;
    // Hit points and hit dice spent come down to what there is now.
    const max = parseInt(next.hpMax) || 0;
    if (max && (parseInt(next.hpCurrent) || 0) > max) next.hpCurrent = max;
    const dice = parseInt(next.hitDiceTotal) || 0;
    if (dice && (parseInt(next.hitDiceUsed) || 0) > dice) next.hitDiceUsed = dice;
    // The levels above it are rebuilt from here, so their points go.
    next._levelPoints = (d._levelPoints || []).filter(p => p.level <= level);

    // Undoable: commit any pending change, then record the state as it was.
    this._flushPendingSnapshot();
    this._undoStack.push(this._baseline ?? this._stateJson());
    if (this._undoStack.length > this._MAX_UNDO) this._undoStack.shift();
    this._redoStack = [];
    this._applyState(next);
    return true;
  },

  // The spells after a respec: the build's, with what the inventory gives now in place of what it
  // gave then, and the spells learned from a scroll or added by hand (marked byHand) kept.
  _respecSpells(now, then) {
    const low = s => String(s.name || '').toLowerCase();
    const kept = then.filter(s => !s.itemSource);
    const has = s => kept.some(x => low(x) === low(s) && (x.level ?? 0) === (s.level ?? 0));
    return [...kept, ...now.filter(s => (s.itemSource || s.byHand) && !has(s))];
  },

  _refreshSheet() {
    // Re-render the entire sheet with the restored data
    if (typeof Sheet === 'undefined' || !this.activeId) return;

    // Restore all data-save fields
    document.querySelectorAll('[data-save]').forEach(el => {
      const key = el.dataset.save;
      const val = this.activeData[key];
      if (el.type === 'checkbox') el.checked = !!val;
      else if (val !== undefined && val !== null) el.value = val;
      else el.value = '';
    });

    // Update level display
    const display = document.getElementById('charLevel-display');
    if (display) {
      const totalLv = (typeof Multiclass !== 'undefined') ? Multiclass.getTotalLevel() : (this.activeData.charLevel || 1);
      display.textContent = totalLv;
    }

    // Recalculate everything
    Sheet.recalcAll();
    Sheet.buildAttacks();
    Sheet.renderFeats();
    Sheet.restoreSpells();
    Sheet.restoreInventory();
    if (typeof Sheet.restoreCharOptions === 'function') Sheet.restoreCharOptions();
    // Limited resources (there was no restoreResources: the list stayed as it was after an undo).
    Sheet.renderResources?.();
    if (typeof Sheet._renderConditions === 'function') Sheet._renderConditions();
    Sheet._refreshHpBar?.();
    Sheet._renderHeroPortrait?.(); // the name's initial and the portrait in the header
    // What the sheet draws once as it opens, drawn again for the state it went back to.
    document.querySelectorAll('.death-icon[data-save]').forEach(i => i.classList.toggle('filled', !!this.activeData[i.dataset.save]));
    Sheet._drawDeathState?.();
    const cover = this.activeData.coverLevel || '0';
    document.querySelectorAll('.cover-btn').forEach(b => b.classList.toggle('active', b.dataset.cover === cover));
    Sheet._updateResistSummary?.();
    Sheet._renderConcentration?.();
    Sheet._refreshRespecButton?.();


    // Restore class/race/background selections
    const className = this.activeData.charClass;
    if (className) Sheet.applyClassSelection(className);
    const race = this.activeData.charRace;
    if (race) Sheet.applyRaceSelection(race);
    const bg = this.activeData.charBackground;
    if (bg) Sheet.applyBackgroundSelection(bg);

  },

  initUndo() {
    document.getElementById('btn-undo')?.addEventListener('click', () => this.undo());
    document.getElementById('btn-redo')?.addEventListener('click', () => this.redo());
  },

  // ---- INDEX ----
  getIndex() {
    try {
      return JSON.parse(localStorage.getItem(this.INDEX_KEY)) || { version: 2, characters: [], lastOpenedId: null };
    } catch { return { version: 2, characters: [], lastOpenedId: null }; }
  },

  saveIndex(index) {
    return this.safeSet(this.INDEX_KEY, JSON.stringify(index));
  },

  generateId() {
    return 'char_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
  },

  // ---- CRUD ----
  listCharacters() {
    return this.getIndex().characters;
  },

  createCharacter(data) {
    const id = this.generateId();
    const now = new Date().toISOString();
    data._meta = { id, version: 2, wizardComplete: data._meta?.wizardComplete || false, createdAt: now, updatedAt: now };
    // Write the character first so a failed write can't leave an index entry with no data
    if (!this.safeSet(this.CHAR_PREFIX + id, JSON.stringify(data))) {
      throw new Error('Browser storage is full, so the character could not be saved.');
    }
    const index = this.getIndex();
    index.characters.push({
      id,
      name: data.charName || 'New Character',
      class: data.charClass || '',
      race: data.charRace || '',
      level: parseInt(data.charLevel) || 1,
      createdAt: now,
      updatedAt: now,
    });
    this.saveIndex(index);
    return id;
  },

  loadCharacter(id) {
    try {
      return JSON.parse(localStorage.getItem(this.CHAR_PREFIX + id)) || {};
    } catch { return {}; }
  },

  saveCharacter(id, data) {
    if (!id) return;
    const now = new Date().toISOString();
    if (data._meta) data._meta.updatedAt = now;
    this.safeSet(this.CHAR_PREFIX + id, JSON.stringify(data));

    // Update index summary
    const index = this.getIndex();
    const entry = index.characters.find(c => c.id === id);
    if (entry) {
      entry.name = data.charName || entry.name;
      entry.class = data.charClass || entry.class;
      entry.race = data.charRace || entry.race;
      entry.level = parseInt(data.charLevel) || entry.level;
      entry.updatedAt = now;
      this.saveIndex(index);
    }

    // Mark as dirty for file sync (skip during sheet initialization)
    if (!this._loading && typeof FileSync !== 'undefined') FileSync.markDirty(id);
    // The combat hotbar shows what's left (uses, slots, conditions), so it redraws.
    if (id === this.activeId && typeof Hotbar !== 'undefined') Hotbar.changed();
  },

  deleteCharacter(id) {
    const index = this.getIndex();
    index.characters = index.characters.filter(c => c.id !== id);
    if (index.lastOpenedId === id) index.lastOpenedId = null;
    this.saveIndex(index);
    localStorage.removeItem(this.CHAR_PREFIX + id);
  },

  // ---- ACTIVE CHARACTER ----
  openCharacter(id) {
    this._loading = true;
    // Remember if this character already had unsaved changes before we opened it
    this._wasAlreadyDirty = typeof FileSync !== 'undefined' && FileSync.isDirty(id);
    this.activeId = id;
    this.activeData = this.loadCharacter(id);
    if (this.migrateCharacter(this.activeData)) {
      this.safeSet(this.CHAR_PREFIX + id, JSON.stringify(this.activeData));
    }
    this._startHistory();
    const index = this.getIndex();
    index.lastOpenedId = id;
    this.saveIndex(index);
  },

  finishLoading() {
    this._loading = false;
    // A freshly opened sheet has nothing to undo yet.
    this._startHistory();
    // Only mark clean if the character had no unsaved changes before being opened
    if (this.activeId && typeof FileSync !== 'undefined' && !this._wasAlreadyDirty) {
      FileSync.markClean(this.activeId);
    }
    this._wasAlreadyDirty = false;
  },

  sv(key, val) {
    this._snapshot();
    this.activeData[key] = val;
    this.saveCharacter(this.activeId, this.activeData);
    // The sheet redraws what depends on these. Outside the page (tests) there is no sheet.
    if (typeof Sheet !== 'undefined') {
      if (key === 'hpCurrent' || key === 'hpMax' || key === 'hpTemp') Sheet._refreshHpBar?.();
      // A new maximum while exhaustion halves it: the Max field shows the half.
      if (key === 'hpMax') Sheet._syncHpMaxShown?.();
      if (key === 'portraitData' || key === 'charName') Sheet._renderHeroPortrait?.();
    }
  },

  lv(key, def) {
    return this.activeData[key] !== undefined ? this.activeData[key] : def;
  },

  closeCharacter() {
    if (this.activeId) {
      // Preserve the existing dirty state — closeCharacter is called on navigation
      // and shouldn't re-mark a character dirty if it was already saved to file
      const wasDirty = typeof FileSync !== 'undefined' && FileSync.isDirty(this.activeId);
      this.saveCharacter(this.activeId, this.activeData);
      if (!wasDirty && typeof FileSync !== 'undefined') FileSync.markClean(this.activeId);
    }
    this.activeId = null;
    this.activeData = {};
  },

  // ---- EXPORT / IMPORT ----
  exportCharacter(id) {
    const data = this.loadCharacter(id);
    const index = this.getIndex();
    const summary = index.characters.find(c => c.id === id);
    return JSON.stringify({ ...data, _exportName: summary?.name || 'character' }, null, 2);
  },

  // Every character plus all other app data (notes, themes, settings) in one object.
  exportEverything() {
    const characters = this.listCharacters().map(c => this.loadCharacter(c.id));
    const settings = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (this._isBackedUpSetting(key)) settings[key] = localStorage.getItem(key);
    }
    return { _format: this.BACKUP_FORMAT, createdAt: new Date().toISOString(), characters, settings };
  },

  // The rules data commit stays per-device: it describes this browser's cache.
  _isBackedUpSetting(key) {
    return key.startsWith('dnd14_') && !key.startsWith(this.CHAR_PREFIX)
      && key !== this.INDEX_KEY && !key.startsWith('dnd14_rules_commit');
  },

  isBackup(parsed) { return parsed?._format === this.BACKUP_FORMAT; },

  // Characters with the same id are replaced; others on this device are left alone.
  // Returns the number of characters restored.
  restoreEverything(backup) {
    const characters = backup.characters || [];
    const withId = characters.filter(data => data._meta?.id);
    const index = this.getIndex();
    let restored = 0;
    withId.forEach(data => {
      const id = data._meta.id;
      if (!this.safeSet(this.CHAR_PREFIX + id, JSON.stringify(data))) return;
      const summary = {
        id,
        name: data.charName || 'New Character',
        class: data.charClass || '',
        race: data.charRace || '',
        level: parseInt(data.charLevel) || 1,
        createdAt: data._meta.createdAt,
        updatedAt: data._meta.updatedAt,
      };
      const at = index.characters.findIndex(c => c.id === id);
      if (at === -1) index.characters.push(summary);
      else index.characters[at] = summary;
      restored++;
    });
    this.saveIndex(index);
    characters.filter(data => !data._meta?.id).forEach(data => { this.createCharacter(data); restored++; });
    Object.entries(backup.settings || {}).forEach(([key, value]) => {
      if (this._isBackedUpSetting(key)) this.safeSet(key, value);
    });
    return restored;
  },

  importCharacter(jsonString) {
    const data = JSON.parse(jsonString);
    delete data._meta; // Will be recreated
    const exportName = data._exportName;
    delete data._exportName;
    if (!data.charName && exportName) data.charName = exportName;
    return this.createCharacter(data);
  },

  // What the wizard works out from the rules data (a race's, background's and class's details) while
  // a character is made. It's read from the data again whenever it's needed, so it isn't saved:
  // it was most of a new character's size, twice over with the creation snapshot.
  WIZARD_LEFTOVERS: ['_raceInfo', '_bgInfo', '_classInfo', '_bgCharacteristics'],

  _dropWizardLeftovers(obj) {
    if (obj && typeof obj === 'object') this.WIZARD_LEFTOVERS.forEach(k => delete obj[k]);
    return obj;
  },

  // ---- MIGRATION ----

  // Save-format upgrades, run in order, once per character, when it is opened.
  // To change the format, append a function; never edit or reorder existing ones.
  // Fixes that need rules data stay in Sheet (migrateSubclassGrants, renderInventory, ...)
  // because rules data may not be loaded yet at this point.
  MIGRATIONS: [
    // 1: charSpecies renamed to charRace
    (data) => {
      if (data.charSpecies && !data.charRace) {
        data.charRace = data.charSpecies;
        delete data.charSpecies;
      }
    },
    // 2: 2014 rules corrections to tracked resources
    (data) => {
      if (!Array.isArray(data.resources)) return;
      const RENAMES = { 'Discipline Points': 'Ki Points' };
      // 2024 or UA features, and traits with no use limit in the 2014 rules.
      const GONE = new Set([
        'Innate Sorcery', 'Sorcerous Restoration', 'Foe Slayer', 'Psionic Energy Dice', 'Psionic Restoration',
        'Fiendish Legacy', 'Intimidating Presence', 'Otherworldly Wings', 'Ancestral Avatar', 'Total Defilement',
        'Spellfire Mastery', "Avatar's Touch", 'Phantasmal Creatures (Free Cast)', 'Spirit Guardians (Free Cast)',
        'Modified Spirit Guardians', 'Spirit Session (Free Cast)', 'Spirit Session (Modified)', 'Healer',
        'Astral Knowledge', 'Psychic Resilience', 'Sanguine Feast', 'Toughened Flesh', 'Bend Life Energy',
        'Minor Foreknowledge', 'Emotional Sense', 'Flexible Flesh', 'Limited Telepathy', 'Cunning Mind', 'Psi Boost',
      ]);
      data.resources.forEach(r => { if (RENAMES[r.name]) r.name = RENAMES[r.name]; });
      data.resources = data.resources.filter(r => !GONE.has(r.name));
      if (typeof ClassResources !== 'undefined') ClassResources.reconcileResources(data);
    },
    // 3: subclass features tracked by content packs
    (data) => {
      if (typeof ClassResources !== 'undefined') ClassResources.reconcileResources(data);
    },
    // 4: an attacks list a feat change doubled. Adding or removing a feat drew the saved attacks again
    // under the ones showing, and the next save kept every copy. Such a list is one run of attacks
    // repeated exactly, which a player would not type, so it goes back to one run.
    (data) => {
      const list = data.attacks;
      if (!Array.isArray(list)) return;
      const keys = list.map(a => JSON.stringify(a));
      for (let size = 2; size <= list.length / 2; size++) {
        if (list.length % size === 0 && keys.every((k, i) => k === keys[i % size])) {
          data.attacks = list.slice(0, size);
          return;
        }
      }
    },
    // 5: the wizard's leftovers (see WIZARD_LEFTOVERS) go, from the character, its creation snapshot
    // and its restore points.
    (data) => {
      CharStore._dropWizardLeftovers(data);
      const clean = json => { try { return JSON.stringify(CharStore._dropWizardLeftovers(JSON.parse(json))); } catch { return json; } };
      if (typeof data._creationSnapshot === 'string') data._creationSnapshot = clean(data._creationSnapshot);
      if (Array.isArray(data._levelPoints)) data._levelPoints.forEach(p => { if (typeof p?.build === 'string') p.build = clean(p.build); });
    },
  ],

  // Upgrades data in place. Returns true if anything ran, so the caller can save it.
  migrateCharacter(data) {
    if (!data || !Object.keys(data).length) return false;
    const from = data._meta?.schemaVersion || 0;
    if (from >= this.MIGRATIONS.length) return false;
    this.MIGRATIONS.slice(from).forEach(migrate => migrate(data));
    data._meta = { ...(data._meta || {}), schemaVersion: this.MIGRATIONS.length };
    return true;
  },

  migrateV1() {
    const old = localStorage.getItem(this.OLD_KEY);
    if (!old) return false;
    try {
      const data = JSON.parse(old);
      if (!data || typeof data !== 'object') return false;
      data.charName = data.charName || 'Migrated Character';
      data._meta = { wizardComplete: true };
      const id = this.createCharacter(data);
      localStorage.removeItem(this.OLD_KEY);
      return id;
    } catch { return false; }
  },
};
