/* =============================================
   HOME PAGE - Character Manager
   ============================================= */
'use strict';

window.Home = {
  init() {
    document.getElementById('btn-new-char')?.addEventListener('click', () => Router.navigate('#wizard'));
    document.getElementById('btn-import-home')?.addEventListener('click', () => document.getElementById('import-file-home')?.click());

    const saveAllBtn = document.getElementById('btn-save-all');
    if (saveAllBtn) {
      saveAllBtn.addEventListener('click', async () => {
        if (typeof FileSync === 'undefined') return;
        saveAllBtn.disabled = true;
        saveAllBtn.textContent = 'Saving...';
        try {
          await FileSync.saveAllDirty();
        } catch (e) {
          console.warn('Save all error:', e);
        }
        saveAllBtn.disabled = false;
        saveAllBtn.textContent = 'Save All';
        this.render();
      });
    }
    document.getElementById('import-file-home')?.addEventListener('change', function () {
      const file = this.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = e => {
        try {
          const parsed = JSON.parse(e.target.result);
          if (CharStore.isBackup(parsed)) {
            Home._restoreBackup(parsed);
            return;
          }
          const id = CharStore.importCharacter(e.target.result);
          // Immediately save to folder if connected
          if (typeof FileSync !== 'undefined' && FileSync.hasFolder()) {
            FileSync.saveCharacterToFile(id);
          }
          Home.render();
        } catch (err) { alert('Invalid character file: ' + err.message); }
      };
      reader.readAsText(file);
      this.value = '';
    });

    document.getElementById('btn-backup-all')?.addEventListener('click', () => FileSync.downloadBackup());

    // Folder picker
    const folderBtn = document.getElementById('btn-open-folder');
    const changeBtn = document.getElementById('btn-change-folder');
    if (folderBtn) {
      folderBtn.addEventListener('click', () => this._openFolder());
      // Hide if File System Access API not supported
      if (typeof FileSync !== 'undefined' && !FileSync.isSupported()) {
        folderBtn.style.display = 'none';
      }
    }
    if (changeBtn) {
      changeBtn.addEventListener('click', () => this._openFolder());
    }
  },

  _restoreBackup(backup) {
    const count = (backup.characters || []).length;
    const when = backup.createdAt ? new Date(backup.createdAt).toLocaleString() : 'an unknown date';
    if (!confirm(`Restore ${count} character(s), notes and settings from the backup made ${when}?\n\nCharacters and notes in the backup replace their current versions. A backup of what you have now downloads first.`)) return;
    FileSync.downloadBackup();
    const restored = CharStore.restoreEverything(backup);
    alert(`Restored ${restored} of ${count} character(s).`);
    location.reload();
  },

  async _openFolder() {
    if (typeof FileSync === 'undefined') {
      alert('FileSync module not loaded');
      return;
    }
    if (!FileSync.isSupported()) {
      alert('Your browser does not support the File System Access API.\nPlease use Chrome or Edge.');
      return;
    }
    try {
      const ok = await FileSync.pickFolder();
      if (!ok) return;

      // Sync characters from folder
      await FileSync.syncFromFolder();
      FileSync.markAllClean(); // freshly loaded = clean

      this._updateFolderStatus();
      this.render();
    } catch (err) {
      console.error('Open folder error:', err);
      alert('Error opening folder: ' + err.message);
    }
  },

  _updateSaveAllButton() {
    const btn = document.getElementById('btn-save-all');
    if (!btn || typeof FileSync === 'undefined') return;
    const hasDirty = FileSync._dirty.size > 0 || FileSync._notesDirty;
    btn.style.display = hasDirty ? '' : 'none';
    btn.classList.toggle('has-changes', hasDirty);
  },

  _updateFolderStatus() {
    const status = document.getElementById('folder-status');
    const folderBtn = document.getElementById('btn-open-folder');
    if (typeof FileSync === 'undefined' || !FileSync.hasFolder()) {
      if (status) status.style.display = 'none';
      if (folderBtn) folderBtn.style.display = '';
      return;
    }
    if (status) status.style.display = 'inline-flex';
    if (folderBtn) folderBtn.style.display = 'none';
    // Show folder name
    const textEl = document.getElementById('folder-status-text');
    if (textEl && FileSync._dirHandle) {
      textEl.textContent = FileSync._dirHandle.name || 'Local folder';
    }
  },

  async render() {
    // Auto-sync from folder if handle was restored from a previous session
    if (typeof FileSync !== 'undefined' && FileSync.hasFolder() && !this._synced) {
      this._synced = true;
      const ok = await FileSync.ensurePermission();
      if (ok) {
        await FileSync.syncFromFolder();
        FileSync.markAllClean();
      }
    }
    this._updateFolderStatus();
    this._updateSaveAllButton();
    const chars = CharStore.listCharacters();
    const grid = document.getElementById('character-cards');
    const empty = document.getElementById('empty-state');
    if (!grid) return;
    grid.innerHTML = '';

    if (!chars.length) {
      if (empty) empty.style.display = 'block';
      return;
    }
    if (empty) empty.style.display = 'none';

    chars.forEach(c => {
      const card = document.createElement('div');
      const isDirty = typeof FileSync !== 'undefined' && FileSync.isDirty(c.id);
      card.className = 'char-card' + (isDirty ? ' char-card--dirty' : '');
      const timeAgo = this._timeAgo(c.updatedAt);
      const data = CharStore.loadCharacter(c.id) || {};
      const esc = v => String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
      const name = c.name || 'Unnamed';
      const portrait = data.portraitData
        ? `<img src="${esc(data.portraitData)}" alt="">`
        : `<span class="char-card-initial">${esc(name.trim()[0] || '?')}</span>`;
      // Four levels of exhaustion halve the maximum, as on the sheet.
      const hpBase = parseInt(data.hpMax) || 0;
      const hpMax = (parseInt(data.combat_exhaustion) || 0) >= 4 && hpBase > 0 ? Math.max(1, Math.floor(hpBase / 2)) : hpBase;
      const stats = [
        hpMax ? `<span class="char-card-stat"><b>HP</b> ${parseInt(data.hpCurrent) || 0}/${hpMax}</span>` : '',
        parseInt(data.armorClass) ? `<span class="char-card-stat"><b>AC</b> ${parseInt(data.armorClass)}</span>` : '',
      ].join('');

      card.setAttribute('role', 'link');
      card.tabIndex = 0;
      card.setAttribute('aria-label', `Open ${name}`);
      // The name, what they are and their numbers have the card's width beside the portrait; when
      // it was saved and the two buttons share a line along the bottom.
      const meta = [`Level ${c.level || 1}`, c.race, c.class].filter(Boolean).map(esc).join(' ');
      const icon = n => (typeof Icons !== 'undefined' ? Icons.html(n) : '');
      card.innerHTML = `
        <div class="char-card-portrait">${portrait}</div>
        <div class="char-card-info">
          <div class="char-card-name" title="${esc(name)}">${esc(name)}</div>
          <div class="char-card-meta">${meta}</div>
          ${stats ? `<div class="char-card-stats">${stats}</div>` : ''}
        </div>
        <div class="char-card-foot">
          <span class="char-card-time">${timeAgo}${isDirty ? '<span class="char-card-unsaved">Unsaved changes</span>' : ''}</span>
          <div class="char-card-actions">
            <button type="button" class="char-card-btn card-export" title="Export to a file" aria-label="Export ${esc(name)} to a file">${icon('exportFile')}<span>Export</span></button>
            <button type="button" class="char-card-btn is-danger card-delete" title="Delete ${esc(name)}" aria-label="Delete ${esc(name)}">${icon('trash')}</button>
          </div>
        </div>
      `;

      card.querySelector('.card-export').addEventListener('click', () => {
        const json = CharStore.exportCharacter(c.id);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${(c.name || 'character').replace(/[^a-z0-9]/gi, '_')}.json`;
        a.click();
        URL.revokeObjectURL(url);
      });

      card.querySelector('.card-delete').addEventListener('click', async () => {
        if (confirm(`Delete "${c.name}"? This cannot be undone.`)) {
          // Also delete from folder
          if (typeof FileSync !== 'undefined') {
            await FileSync.deleteCharacterFile(c.id);
          }
          CharStore.deleteCharacter(c.id);
          this.render();
        }
      });

      // The whole card opens the character; its buttons keep their own jobs.
      const open = () => Router.navigate('#sheet/' + c.id);
      card.addEventListener('click', e => { if (!e.target.closest('button')) open(); });
      card.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === card) open(); });

      grid.appendChild(card);
    });
  },

  _timeAgo(dateStr) {
    if (!dateStr) return '';
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `${days}d ago`;
    return new Date(dateStr).toLocaleDateString();
  },
};
