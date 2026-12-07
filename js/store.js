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

  // ---- RESET TO CREATION STATE ----
  // True if the active character carries a wizard-creation snapshot it can be reset to.
  hasCreationSnapshot() {
    return !!(this.activeData && this.activeData._creationSnapshot);
  },

  // Restore the character to the exact state it had when the creation wizard finished.
  // The reset is pushed onto the undo stack so it can be reverted. Returns true on success.
  resetToCreation() {
    if (!this.activeId) return false;
    const snapRaw = this.activeData._creationSnapshot;
    if (!snapRaw) return false;
    let snap;
    try { snap = JSON.parse(snapRaw); } catch { return false; }

    // Make the reset undoable: commit any pending change, then record the current state.
    this._flushPendingSnapshot();
    this._undoStack.push(this._baseline ?? this._stateJson());
    if (this._undoStack.length > this._MAX_UNDO) this._undoStack.shift();
    this._redoStack = [];

    // Preserve identity/meta and the snapshot itself across the swap.
    snap._meta = this.activeData._meta;
    snap._creationSnapshot = snapRaw;
    this._applyState(snap);
    return true;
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
