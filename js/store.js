/* =============================================
   MULTI-CHARACTER STORAGE
   ============================================= */
'use strict';

window.CharStore = {
  INDEX_KEY: 'dnd14_characters_index',
  CHAR_PREFIX: 'dnd14_char_',
  OLD_KEY: 'dnd2014_char_v2',

  activeId: null,
  activeData: {},
  _loading: false,  // true while sheet is initializing — suppresses markDirty

  // ---- UNDO / REDO ----
  _undoStack: [],
  _redoStack: [],
  _MAX_UNDO: 50,
  _skipSnapshot: false,
  _pendingSnapshot: null,
  _snapshotTimer: null,

  _snapshot() {
    if (this._skipSnapshot || !this.activeId) return;
    // Capture current state before this change if we haven't already
    if (!this._pendingSnapshot) {
      this._pendingSnapshot = JSON.stringify(this.activeData);
    }
    // Debounce: commit the snapshot after 800ms of no changes
    clearTimeout(this._snapshotTimer);
    this._snapshotTimer = setTimeout(() => {
      if (this._pendingSnapshot) {
        this._undoStack.push(this._pendingSnapshot);
        if (this._undoStack.length > this._MAX_UNDO) this._undoStack.shift();
        this._redoStack = [];
        this._pendingSnapshot = null;
        this._updateUndoButtons();
      }
    }, 800);
  },

  _flushPendingSnapshot() {
    // Commit any pending snapshot immediately (before undo/redo)
    clearTimeout(this._snapshotTimer);
    if (this._pendingSnapshot) {
      this._undoStack.push(this._pendingSnapshot);
      if (this._undoStack.length > this._MAX_UNDO) this._undoStack.shift();
      this._redoStack = [];
      this._pendingSnapshot = null;
    }
  },

  undo() {
    if (!this.activeId) return;
    this._flushPendingSnapshot();
    if (!this._undoStack.length) return;
    this._redoStack.push(JSON.stringify(this.activeData));
    const prev = JSON.parse(this._undoStack.pop());
    this._skipSnapshot = true;
    this.activeData = prev;
    this.saveCharacter(this.activeId, this.activeData);
    this._skipSnapshot = false;
    this._updateUndoButtons();
    this._refreshSheet();
  },

  redo() {
    if (!this._redoStack.length || !this.activeId) return;
    this._undoStack.push(JSON.stringify(this.activeData));
    const next = JSON.parse(this._redoStack.pop());
    this._skipSnapshot = true;
    this.activeData = next;
    this.saveCharacter(this.activeId, this.activeData);
    this._skipSnapshot = false;
    this._updateUndoButtons();
    this._refreshSheet();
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
    this._undoStack.push(JSON.stringify(this.activeData));
    if (this._undoStack.length > this._MAX_UNDO) this._undoStack.shift();
    this._redoStack = [];

    // Preserve identity/meta and the snapshot itself across the swap.
    const meta = this.activeData._meta;
    this._skipSnapshot = true;
    this.activeData = snap;
    this.activeData._meta = meta;
    this.activeData._creationSnapshot = snapRaw;
    this.saveCharacter(this.activeId, this.activeData);
    this._skipSnapshot = false;

    this._updateUndoButtons();
    this._refreshSheet();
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
    if (typeof Sheet.restoreResources === 'function') Sheet.restoreResources();
    if (typeof Sheet._renderConditions === 'function') Sheet._renderConditions();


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
    localStorage.setItem(this.INDEX_KEY, JSON.stringify(index));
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
    localStorage.setItem(this.CHAR_PREFIX + id, JSON.stringify(data));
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
    localStorage.setItem(this.CHAR_PREFIX + id, JSON.stringify(data));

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
    this._migrateSpeciesToRace(this.activeData);
    this._migrateResourceNames(this.activeData);
    this._undoStack = [];
    this._redoStack = [];
    this._updateUndoButtons();
    const index = this.getIndex();
    index.lastOpenedId = id;
    this.saveIndex(index);
  },

  finishLoading() {
    this._loading = false;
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

  importCharacter(jsonString) {
    const data = JSON.parse(jsonString);
    delete data._meta; // Will be recreated
    const exportName = data._exportName;
    delete data._exportName;
    if (!data.charName && exportName) data.charName = exportName;
    return this.createCharacter(data);
  },

  // ---- MIGRATION ----

  // Migrate charSpecies -> charRace for characters created before the rename.
  _migrateSpeciesToRace(data) {
    if (data.charSpecies && !data.charRace) {
      data.charRace = data.charSpecies;
      delete data.charSpecies;
      localStorage.setItem(this.CHAR_PREFIX + this.activeId, JSON.stringify(data));
    }
  },

  // Rename resources that were saved under old names to match current definitions.
  _migrateResourceNames(data) {
    const RENAMES = {
      'Spirit Guardians (Free Cast)': 'Spirit Session (Free Cast)',
      'Modified Spirit Guardians':    'Spirit Session (Modified)',
    };
    const resources = data.resources;
    if (!Array.isArray(resources)) return;
    let changed = false;
    resources.forEach(r => {
      if (RENAMES[r.name]) { r.name = RENAMES[r.name]; changed = true; }
    });
    if (changed) localStorage.setItem(this.CHAR_PREFIX + this.activeId, JSON.stringify(data));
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
