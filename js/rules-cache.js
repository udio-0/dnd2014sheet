/* =============================================
   RULES DATA CACHE
   Rules data is pinned to one 5etools commit and kept in
   IndexedDB, so the app works offline and upstream changes
   only arrive when the user chooses to update.
   ============================================= */
'use strict';

window.RulesCache = {
  REPO: '5etools-mirror-3/5etools-2014-src',
  // Change this only after running tools/audit-rules.js against the new commit.
  PINNED_COMMIT: '874dd65a9321be74f393534661c70ca80b896e95',
  COMMIT_KEY: 'dnd14_rules_commit',
  PREV_COMMIT_KEY: 'dnd14_rules_commit_prev',
  _dbPromise: null,

  // ---- COMMIT SELECTION ----
  _read(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  },

  commit() { return this._read(this.COMMIT_KEY) || this.PINNED_COMMIT; },
  previousCommit() { return this._read(this.PREV_COMMIT_KEY); },
  baseUrl() { return `https://raw.githubusercontent.com/${this.REPO}/${this.commit()}/data`; },

  switchTo(commit) {
    localStorage.setItem(this.PREV_COMMIT_KEY, this.commit());
    localStorage.setItem(this.COMMIT_KEY, commit);
  },

  // ---- INDEXEDDB ----
  _open() {
    if (!this._dbPromise) {
      this._dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open('dnd14_rules_cache', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('files');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return this._dbPromise;
  },

  // A cache failure must never stop the app: reads miss and writes are skipped.
  async get(url) {
    try {
      const db = await this._open();
      const req = db.transaction('files', 'readonly').objectStore('files').get(url);
      return await new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
    } catch (e) {
      console.warn('Rules cache read failed:', e);
      return undefined;
    }
  },

  async put(url, text) {
    try {
      const db = await this._open();
      const tx = db.transaction('files', 'readwrite');
      tx.objectStore('files').put(text, url);
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
    } catch (e) {
      console.warn('Rules cache write failed:', e);
    }
  },

  // Drops files from commits other than the current and previous one.
  async prune() {
    try {
      const keep = [this.commit(), this.previousCommit()].filter(Boolean);
      const db = await this._open();
      const store = db.transaction('files', 'readwrite').objectStore('files');
      const req = store.getAllKeys();
      req.onsuccess = () => {
        req.result.forEach(key => {
          if (!keep.some(commit => String(key).includes(`/${commit}/`))) store.delete(key);
        });
      };
    } catch (e) {
      console.warn('Rules cache prune failed:', e);
    }
  },

  // ---- UPDATES ----
  // Files the app reads, as paths in the 5etools repo.
  _isUsedFile(path) {
    return /^data\/(items-base|items|magicvariants|races|backgrounds|fluff-backgrounds|feats|charcreationoptions|optionalfeatures)\.json$/.test(path)
      || /^data\/(spells|class)\/[^/]+\.json$/.test(path);
  },

  // Compares the current commit with upstream main.
  async checkForUpdate() {
    const res = await fetch(`https://api.github.com/repos/${this.REPO}/compare/${this.commit()}...main`);
    if (!res.ok) throw new Error(`GitHub returned HTTP ${res.status}`);
    const data = await res.json();
    const files = (data.files || [])
      .filter(f => this._isUsedFile(f.filename))
      .map(f => ({ path: f.filename.replace(/^data\//, ''), additions: f.additions, deletions: f.deletions }));
    return {
      latest: data.commits?.length ? data.commits[data.commits.length - 1].sha : this.commit(),
      commitCount: data.total_commits || 0,
      files,
      // GitHub's compare API lists at most 300 files.
      truncated: (data.files || []).length >= 300,
    };
  },

  // ---- UPDATE DIALOG ----
  initDialog() {
    const modal = document.getElementById('rules-data-modal');
    if (!modal) return;
    const $ = id => document.getElementById(id);
    const truncatedNote = update => (update.truncated ? ' (list may be incomplete)' : '');

    const reset = () => {
      $('rules-data-current').textContent = `Using 5etools commit ${this.commit().slice(0, 8)}.`;
      $('rules-data-result').textContent = '';
      $('rules-data-files').innerHTML = '';
      $('rules-data-apply').hidden = true;
      $('rules-data-revert').hidden = !this.previousCommit();
    };

    $('btn-rules-data')?.addEventListener('click', () => { reset(); modal.hidden = false; });
    $('rules-data-close')?.addEventListener('click', () => { modal.hidden = true; });

    $('rules-data-check')?.addEventListener('click', async () => {
      const result = $('rules-data-result');
      const list = $('rules-data-files');
      const apply = $('rules-data-apply');
      result.textContent = 'Checking…';
      list.innerHTML = '';
      apply.hidden = true;
      try {
        const update = await this.checkForUpdate();
        if (!update.commitCount || update.latest === this.commit()) {
          result.textContent = 'You already have the latest data.';
          return;
        }
        result.textContent = update.files.length
          ? `${update.commitCount} new commit(s). ${update.files.length} file(s) this app uses changed${truncatedNote(update)}:`
          : `${update.commitCount} new commit(s), but none change files this app uses${truncatedNote(update)}.`;
        update.files.forEach(f => {
          const li = document.createElement('li');
          li.textContent = `${f.path} (+${f.additions} / -${f.deletions} lines)`;
          list.appendChild(li);
        });
        apply.hidden = false;
        apply.onclick = () => { this.switchTo(update.latest); location.reload(); };
      } catch (e) {
        result.textContent = `Couldn't check for updates: ${e.message}`;
      }
    });

    $('rules-data-revert')?.addEventListener('click', () => {
      const previous = this.previousCommit();
      if (!previous) return;
      this.switchTo(previous);
      location.reload();
    });
  },
};
