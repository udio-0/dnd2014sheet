/* =============================================
   FILE SYNC - File System Access API integration
   Lets users save/load characters to a local folder
   Falls back to manual download/upload if unsupported
   ============================================= */
'use strict';

window.FileSync = {
  _dirHandle: null,      // FileSystemDirectoryHandle
  _supported: false,
  _dirty: new Set(),     // character IDs with unsaved changes
  _notesDirty: false,    // true if notes have unsaved changes
  NOTES_FILENAME: '_campaign_notes.json',

  // ---- INIT ----
  async init() {
    this._supported = typeof window.showDirectoryPicker === 'function';
    this._updateSaveButton();
    this._bindBeforeUnload();
    await this._restoreHandle();
  },

  isSupported()  { return this._supported; },
  hasFolder()    { return !!this._dirHandle; },
  isDirty(id)    { return id ? this._dirty.has(id) : this._dirty.size > 0; },
  markDirty(id)  {
    if (id) {
      this._rev.set(id, (this._rev.get(id) || 0) + 1);
      // With auto-save and no folder, the browser's copy is the saved one: nothing waits to be saved.
      if (!(this.autosaveOn() && !this._dirHandle)) {
        this._dirty.add(id);
        if (this.autosaveOn()) this._scheduleAuto(id);
      }
    }
    this._updateSaveButton();
  },
  markClean(id)  { this._dirty.delete(id); this._updateSaveButton(); },
  markAllClean() { this._dirty.clear(); this._notesDirty = false; this._updateSaveButton(); },
  markNotesDirty()  {
    this._notesRev++;
    if (!(this.autosaveOn() && !this._dirHandle)) {
      this._notesDirty = true;
      if (this.autosaveOn()) this._scheduleAuto(this.NOTES_FILENAME);
    }
    this._updateSaveButton();
  },
  markNotesClean()  { this._notesDirty = false; this._updateSaveButton(); },

  // ---- AUTO-SAVE ----
  // On unless it's switched off in the menu. With a folder, a change goes to its file a moment after
  // it's made. Without one, the browser keeps every change as it always has, so nothing is left unsaved.
  AUTOSAVE_KEY: 'dnd14_autosave',
  AUTOSAVE_DELAY: 500,
  _autoTimers: new Map(),  // a character's id, or the notes file's name → its wait before saving
  _writing: new Map(),     // the same keys → the save under way
  _rev: new Map(),         // character id → how many changes, so a save never clears a change made while it wrote
  _notesRev: 0,
  _autoError: false,       // the last save to the folder failed

  autosaveOn() {
    try { return localStorage.getItem(this.AUTOSAVE_KEY) !== '0'; } catch (e) { return true; }
  },

  setAutosave(on) {
    try { localStorage.setItem(this.AUTOSAVE_KEY, on ? '1' : '0'); } catch (e) { /* ignore */ }
    if (on && !this._dirHandle) {
      // The browser already holds every change.
      this._dirty.clear();
      this._notesDirty = false;
    } else if (on) {
      this._dirty.forEach(id => this._scheduleAuto(id));
      if (this._notesDirty) this._scheduleAuto(this.NOTES_FILENAME);
    } else {
      this._autoTimers.forEach(t => clearTimeout(t));
      this._autoTimers.clear();
    }
    this._updateSaveButton();
  },

  _scheduleAuto(key) {
    clearTimeout(this._autoTimers.get(key));
    this._autoTimers.set(key, setTimeout(() => { this._autoTimers.delete(key); this._autoSave(key); }, this.AUTOSAVE_DELAY));
  },

  // Saving on its own may not ask anything: only a folder the browser already lets the app write to.
  async _canWriteQuietly() {
    if (!this._dirHandle) return false;
    try { return (await this._dirHandle.queryPermission({ mode: 'readwrite' })) === 'granted'; } catch (e) { return false; }
  },

  // One save at a time for each file; a change made during one is saved after it.
  _autoSave(key) {
    const run = async () => {
      if (!this.autosaveOn()) return;
      const notes = key === this.NOTES_FILENAME;
      if (notes ? !this._notesDirty : !this._dirty.has(key)) return;
      if (!(await this._canWriteQuietly())) { this._updateSaveButton(); return; }
      const ok = notes ? await this.saveNotesToFile({ quiet: true }) : await this.saveCharacterToFile(key, { quiet: true });
      this._autoError = !ok;
    };
    const next = (this._writing.get(key) || Promise.resolve()).then(run, run).finally(() => {
      if (this._writing.get(key) === next) this._writing.delete(key);
      this._updateSaveButton();
    });
    this._writing.set(key, next);
    this._updateSaveButton();
    return next;
  },

  // Saves what's waiting now, and resolves once every save under way is done.
  async flushAutosave() {
    for (const [key, t] of [...this._autoTimers]) {
      clearTimeout(t);
      this._autoTimers.delete(key);
      this._autoSave(key);
    }
    await Promise.allSettled([...this._writing.values()]);
  },

  _autoBusy() { return this._autoTimers.size > 0 || this._writing.size > 0; },

  // ---- DIRECTORY PICKER ----
  async pickFolder() {
    if (!this._supported) return false;
    try {
      this._dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
      // Persist handle for next session
      this._persistHandle();
      return true;
    } catch (err) {
      // User cancelled or permission denied
      if (err.name !== 'AbortError') console.warn('Folder picker error:', err);
      return false;
    }
  },

  // ---- PERSIST / RESTORE DIRECTORY HANDLE (IndexedDB) ----
  async _persistHandle() {
    if (!this._dirHandle) return;
    try {
      const db = await this._openIDB();
      const tx = db.transaction('handles', 'readwrite');
      tx.objectStore('handles').put(this._dirHandle, 'charFolder');
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
    } catch (e) { /* ignore */ }
  },

  async _restoreHandle() {
    if (!this._supported) return;
    try {
      const db = await this._openIDB();
      const tx = db.transaction('handles', 'readonly');
      const req = tx.objectStore('handles').get('charFolder');
      const handle = await new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = rej; });
      if (handle) {
        // Verify permission
        const perm = await handle.queryPermission({ mode: 'readwrite' });
        if (perm === 'granted') {
          this._dirHandle = handle;
        }
        // If 'prompt', we'll request permission when user interacts
        else if (perm === 'prompt') {
          this._dirHandle = handle;
        }
      }
    } catch (e) { /* ignore - will show folder picker */ }
  },

  _openIDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('dnd14_filesync', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('handles');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },

  // ---- REQUEST PERMISSION (needed after restore) ----
  async ensurePermission() {
    if (!this._dirHandle) return false;
    try {
      const perm = await this._dirHandle.queryPermission({ mode: 'readwrite' });
      if (perm === 'granted') return true;
      const req = await this._dirHandle.requestPermission({ mode: 'readwrite' });
      return req === 'granted';
    } catch { return false; }
  },

  // ---- LOAD ALL CHARACTERS FROM FOLDER ----
  async loadFromFolder() {
    if (!this._dirHandle) return [];
    if (!(await this.ensurePermission())) return [];

    const characters = [];
    try {
      for await (const entry of this._dirHandle.values()) {
        if (entry.kind !== 'file' || !entry.name.endsWith('.json') || entry.name === this.NOTES_FILENAME) continue;
        try {
          const file = await entry.getFileHandle ? entry : await this._dirHandle.getFileHandle(entry.name);
          const fileObj = await (file.getFile ? file.getFile() : file);
          const text = await fileObj.text();
          const data = JSON.parse(text);
          // Validate it's a character file (has charName or _meta)
          if (data && (data.charName || data._meta)) {
            data._fileName = entry.name; // track original filename
            characters.push(data);
          }
        } catch (e) { /* skip invalid files */ }
      }
    } catch (e) {
      console.warn('Error reading folder:', e);
    }
    return characters;
  },

  // ---- SAVE CHARACTER TO FOLDER ----
  // quiet (auto-save): only to a folder already allowed, and never a download in its place.
  async saveCharacterToFile(id, { quiet = false } = {}) {
    const rev = this._rev.get(id) || 0;
    const data = CharStore.loadCharacter(id);
    if (!data || !Object.keys(data).length) return false;
    // A change made while this one wrote still waits to be saved.
    const cleanIfCurrent = () => { if ((this._rev.get(id) || 0) === rev) this.markClean(id); };

    // If we have a folder handle, write directly
    if (this._dirHandle && (quiet || await this.ensurePermission())) {
      const name = this._safeFileName(data.charName || 'character', id);
      try {
        const fileHandle = await this._dirHandle.getFileHandle(name, { create: true });
        const writable = await fileHandle.createWritable();
        const exportData = { ...data, _exportName: data.charName || 'character' };
        await writable.write(JSON.stringify(exportData, null, 2));
        await writable.close();
        cleanIfCurrent();
        this._autoError = false;

        // Clean up old filename if character was renamed
        if (data._fileName && data._fileName !== name) {
          try { await this._dirHandle.removeEntry(data._fileName); } catch (e) { /* ignore */ }
        }
        // Store the filename for next save (on the open character only: another one's name
        // would have its next save remove this file).
        data._fileName = name;
        if (id === CharStore.activeId) CharStore.activeData._fileName = name;

        return true;
      } catch (e) {
        console.warn('File save error:', e);
        if (quiet) return false;
      }
    }
    if (quiet) return false;

    // Fallback: download as file
    this._downloadCharacter(id, data);
    cleanIfCurrent();
    return true;
  },

  // ---- SAVE ALL DIRTY ----
  async saveAllDirty() {
    const ids = [...this._dirty];
    for (const id of ids) {
      await this.saveCharacterToFile(id);
    }
    if (this._notesDirty) await this.saveNotesToFile();
  },

  // ---- SAVE NOTES TO FOLDER ----
  // quiet (auto-save): only to a folder already allowed, and never a download. True when written.
  async saveNotesToFile({ quiet = false } = {}) {
    if (!this._dirHandle || !(quiet || await this.ensurePermission())) {
      if (quiet) return false;
      // Fallback: download
      if (typeof NotesManager !== 'undefined') {
        NotesManager.exportNotes();
      }
      this._notesDirty = false;
      return false;
    }
    const rev = this._notesRev;
    try {
      const store = typeof NotesManager !== 'undefined' ? NotesManager._loadStore() : null;
      if (!store) return false;
      const fileHandle = await this._dirHandle.getFileHandle(this.NOTES_FILENAME, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(JSON.stringify({ _format: 'dnd2024-notes-v1', ...store }, null, 2));
      await writable.close();
      if (this._notesRev === rev) this._notesDirty = false;
      this._updateSaveButton();
      return true;
    } catch (e) {
      console.warn('Notes file save error:', e);
      return false;
    }
  },

  // ---- LOAD NOTES FROM FOLDER ----
  async loadNotesFromFile() {
    if (!this._dirHandle || !(await this.ensurePermission())) return false;
    try {
      const fileHandle = await this._dirHandle.getFileHandle(this.NOTES_FILENAME);
      const file = await fileHandle.getFile();
      const text = await file.text();
      const data = JSON.parse(text);
      if (data._format !== 'dnd2024-notes-v1') return false;
      // Merge into NotesManager store
      const store = { folders: data.folders || [], notes: data.notes || [], lastOpen: data.lastOpen || null, _migrated: true };
      CharStore.safeSet('dnd14_campaign_notes_v1', JSON.stringify(store));
      return true;
    } catch (e) {
      // File doesn't exist yet — that's fine
      return false;
    }
  },

  // ---- DELETE CHARACTER FILE ----
  async deleteCharacterFile(id) {
    if (!this._dirHandle) return;
    const data = CharStore.loadCharacter(id);
    if (!data) return;
    const name = data._fileName || this._safeFileName(data.charName || 'character', id);
    try {
      if (await this.ensurePermission()) {
        await this._dirHandle.removeEntry(name);
      }
    } catch (e) { /* file might not exist */ }
    this._dirty.delete(id);
  },

  // ---- FALLBACK: DOWNLOAD ----
  _downloadCharacter(id, data) {
    const json = JSON.stringify({ ...data, _exportName: data.charName || 'character' }, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(data.charName || 'character').replace(/[^a-z0-9]/gi, '_')}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },

  // ---- BACK UP EVERYTHING ----
  downloadBackup() {
    const json = JSON.stringify(CharStore.exportEverything(), null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dnd14-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },

  // ---- FILE NAME HELPERS ----
  _safeFileName(name, id) {
    const safe = name.replace(/[^a-zA-Z0-9_\-\s]/g, '').replace(/\s+/g, '_').slice(0, 60);
    // Use a short ID suffix to avoid collisions between "Gandalf" and "Gandalf"
    const suffix = id ? '_' + id.slice(-6) : '';
    return (safe || 'character') + suffix + '.json';
  },

  // ---- SAVE BUTTON STATE ----
  _updateSaveButton() {
    this._updateAutosaveItem();
    const btn = document.getElementById('btn-save-char');
    if (!btn) return;
    // Only reflect the active character's state — other characters being dirty
    // shouldn't show a dot while you're editing a different one
    const activeId = typeof CharStore !== 'undefined' ? CharStore.activeId : null;
    const charDirty = activeId ? this._dirty.has(activeId) : this._dirty.size > 0;
    const dirty = charDirty || this._notesDirty;
    const auto = this.autosaveOn();
    // Auto-save has it in hand: a save waits a moment, or is being written.
    const busy = auto && dirty && this._autoBusy();
    btn.classList.toggle('has-changes', dirty && !busy);
    btn.classList.toggle('is-auto', auto);
    btn.classList.toggle('is-autosaving', busy);
    // Written only when it changes: this runs on every change made on the sheet.
    const text = btn.querySelector('.save-btn-text');
    const label = !auto ? 'Save' : busy ? 'Saving…' : dirty ? 'Save' : 'Saved';
    if (text && !btn.classList.contains('saving') && text.textContent !== label) text.textContent = label;
    const folder = this._dirHandle?.name ? `the folder ${this._dirHandle.name}` : 'your folder';
    const title = !auto
      ? (dirty ? 'Unsaved changes — click to save' : 'Save to folder')
      : busy ? `Saving your changes to ${folder}…`
      : dirty
        ? (this._autoError ? `Auto-save couldn't write to ${folder}. Click to save.` : `Click to let the app save to ${folder}. Auto-save goes on by itself from there.`)
        : this._dirHandle
          ? `Auto-save is on: each change is saved to ${folder} as you make it. Click to save now.`
          : 'Auto-save is on: each change is kept in this browser as you make it. Click to download a copy. (Open a folder on the home page to keep files there too.)';
    if (btn.title !== title) btn.title = title;
  },

  // The menu's switch.
  _updateAutosaveItem() {
    const item = document.getElementById('btn-autosave');
    if (!item) return;
    const on = this.autosaveOn();
    const title = on
      ? (this._dirHandle ? 'Each change is saved to your folder as you make it. Click to turn auto-save off.' : 'Each change is kept in this browser as you make it, with no reminder to save. Click to turn auto-save off.')
      : 'Changes wait for you to click Save. Click to save each change as you make it.';
    if (item.getAttribute('aria-checked') !== String(on)) item.setAttribute('aria-checked', String(on));
    if (item.title !== title) item.title = title;
  },

  // ---- LEAVING WITH CHANGES NOT SAVED ----
  // Names of what has changes not saved to file.
  _unsavedNames() {
    const names = [];
    for (const id of this._dirty) {
      try {
        const data = id === CharStore.activeId ? CharStore.activeData : CharStore.loadCharacter(id);
        names.push(data?.charName || 'A character');
      } catch (e) { /* ignore */ }
    }
    if (this._notesDirty) names.push('Campaign Notes');
    return names;
  },

  // Saves everything with changes. True when it all went to file.
  async saveEverything() {
    try {
      await this.saveAllDirty();
      await this.saveNotesToFile();
    } catch (e) { console.warn('Save error:', e); }
    return !this.isDirty() && !this._notesDirty;
  },

  // Asks before leaving: 'save', 'discard' or 'stay'. kind is 'leave' or 'reload'.
  askToLeave(kind = 'leave') {
    document.getElementById('leave-modal')?.remove();
    const names = this._unsavedNames();
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const what = names.length ? names.map(n => `<b>${esc(n)}</b>`).join(', ') : 'Your changes';
    const where = this.hasFolder() ? 'your folder' : 'a file';
    const back = document.createElement('div');
    back.id = 'leave-modal';
    back.className = 'dmg-modal-backdrop leave-modal-backdrop';
    back.setAttribute('role', 'dialog');
    back.setAttribute('aria-modal', 'true');
    back.setAttribute('aria-labelledby', 'leave-modal-title');
    back.style.display = 'flex';
    back.innerHTML = `<div class="dmg-modal leave-modal">
      <div class="dmg-modal-header"><span class="dmg-modal-title" id="leave-modal-title">Save before you ${kind === 'reload' ? 'reload' : 'go'}?</span></div>
      <p class="leave-modal-text">${what} ${names.length > 1 ? 'have' : 'has'} changes that aren't saved to ${where} yet. They stay in this browser either way, but a file is what keeps them safe.</p>
      <div class="leave-modal-actions">
        <button type="button" class="btn btn-sm leave-stay" data-choice="stay">Stay</button>
        <button type="button" class="btn btn-sm leave-discard" data-choice="discard">${kind === 'reload' ? 'Reload' : 'Leave'} without saving</button>
        <button type="button" class="btn btn-sm btn-primary leave-save" data-choice="save">Save and ${kind === 'reload' ? 'reload' : 'leave'}</button>
      </div>
    </div>`;
    document.body.appendChild(back);
    return new Promise(resolve => {
      const done = choice => { back.remove(); document.removeEventListener('keydown', onKey, true); resolve(choice); };
      const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done('stay'); } };
      document.addEventListener('keydown', onKey, true);
      back.addEventListener('click', e => {
        if (e.target === back) return done('stay');
        const b = e.target.closest('[data-choice]');
        if (b) done(b.dataset.choice);
      });
      back.querySelector('.leave-save').focus();
    });
  },

  // Asks, saves if that was the answer, and says whether to go ahead.
  async confirmLeave(kind = 'leave') {
    const choice = await this.askToLeave(kind);
    if (choice === 'stay') return false;
    if (choice === 'save') return await this.saveEverything();
    return true;
  },

  // ---- BEFORE UNLOAD ----
  _bindBeforeUnload() {
    // Reloading from the keyboard asks in the app's own window, which can offer to save first.
    // (Closing the tab, or the browser's reload button, can only show the browser's warning.)
    document.addEventListener('keydown', async (e) => {
      const reload = e.key === 'F5' || ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'r' || e.key === 'R'));
      if (!reload || !(this._dirty.size > 0 || this._notesDirty) || document.getElementById('leave-modal')) return;
      e.preventDefault();
      // Auto-save finishes what's waiting first, and asks only if that couldn't be saved.
      if (this.autosaveOn()) await this.flushAutosave();
      if (!(this._dirty.size > 0 || this._notesDirty) || await this.confirmLeave('reload')) { this._leaving = true; location.reload(); }
    });
    // Leaving the tab (another tab, the window minimised, or closing it) saves what's waiting now.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && this.autosaveOn()) this.flushAutosave();
    });
    window.addEventListener('beforeunload', (e) => {
      // Force-flush any pending notes save
      if (typeof NotesManager !== 'undefined' && NotesManager._saveTimer) {
        clearTimeout(NotesManager._saveTimer);
        NotesManager._saveTimer = null;
        NotesManager._saveActiveContent();
      }
      // A save still waiting starts now; the warning below covers the moment it takes.
      if (this.autosaveOn()) this.flushAutosave();
      // Warn if there are unsaved changes (characters or notes)
      if (!this._leaving && (this._dirty.size > 0 || this._notesDirty)) {
        e.preventDefault();
        const names = [];
        for (const id of this._dirty) {
          try {
            const data = CharStore.loadCharacter(id);
            if (data?.charName) names.push(data.charName);
          } catch (e) { /* ignore */ }
        }
        if (this._notesDirty) names.push('Campaign Notes');
        const nameList = names.length ? ' (' + names.join(', ') + ')' : '';
        e.returnValue = `Unsaved changes${nameList} — click "Save" before leaving.`;
        return e.returnValue;
      }
    });
  },

  // ---- LOAD SINGLE CHARACTER FROM FILE (file takes priority over localStorage) ----
  async loadCharacterFromFile(id) {
    if (!this._dirHandle || !(await this.ensurePermission())) return false;
    // Try the stored filename first (fastest path)
    const stored = CharStore.loadCharacter(id);
    const fileName = stored?._fileName;
    if (fileName) {
      try {
        const fileHandle = await this._dirHandle.getFileHandle(fileName);
        const file = await fileHandle.getFile();
        const text = await file.text();
        const data = JSON.parse(text);
        if (data && (data.charName || data._meta)) {
          data._fileName = fileName;
          // Write directly to localStorage to bypass markDirty
          CharStore.safeSet(CharStore.CHAR_PREFIX + id, JSON.stringify(data));
          return true;
        }
      } catch (e) { /* file renamed or missing — fall through to scan */ }
    }
    // Fall back: scan folder for a file whose _meta.id matches
    try {
      for await (const entry of this._dirHandle.values()) {
        if (entry.kind !== 'file' || !entry.name.endsWith('.json') || entry.name === this.NOTES_FILENAME) continue;
        try {
          const file = await entry.getFile();
          const text = await file.text();
          const data = JSON.parse(text);
          if (data?._meta?.id === id) {
            data._fileName = entry.name;
            CharStore.safeSet(CharStore.CHAR_PREFIX + id, JSON.stringify(data));
            return true;
          }
        } catch (e) { /* skip */ }
      }
    } catch (e) { /* ignore */ }
    return false;
  },

  // ---- IMPORT CHARACTERS + NOTES FROM FOLDER ----
  async syncFromFolder() {
    // Load notes file first, but only if notes are clean (don't overwrite unsaved changes)
    if (!this._notesDirty) await this.loadNotesFromFile();

    const characters = await this.loadFromFolder();
    if (!characters.length) return 0;

    let imported = 0;
    const existingIds = new Set(CharStore.listCharacters().map(c => c.id));

    characters.forEach(data => {
      // Check if already loaded (by _meta.id or by matching name+class)
      const metaId = data._meta?.id;
      if (metaId && existingIds.has(metaId)) {
        // Update existing character with file data (file is source of truth)
        CharStore.saveCharacter(metaId, data);
        return;
      }

      // Check by name match
      const existing = CharStore.listCharacters().find(
        c => c.name.toLowerCase() === (data.charName || '').toLowerCase()
      );
      if (existing) {
        CharStore.saveCharacter(existing.id, data);
        return;
      }

      // New character from folder
      delete data._meta; // will be recreated
      const exportName = data._exportName;
      delete data._exportName;
      if (!data.charName && exportName) data.charName = exportName;
      CharStore.createCharacter(data);
      imported++;
    });

    return imported;
  },
};
