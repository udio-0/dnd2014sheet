'use strict';

// ---- MULTICLASSING SYSTEM ----
// PHB multiclassing ability score prerequisites, data management,
// and the class-picker modal (opened from the "+" tab in the level-up modal).

const Multiclass = {

  // PHB multiclassing prerequisites.
  // Each entry is an array of requirement objects evaluated with AND logic.
  // A { ab, min, or } object = "ab >= min OR or >= min" (Fighter rule).
  REQUIREMENTS: {
    'Barbarian': [{ ab: 'str', min: 13 }],
    'Bard':      [{ ab: 'cha', min: 13 }],
    'Cleric':    [{ ab: 'wis', min: 13 }],
    'Druid':     [{ ab: 'wis', min: 13 }],
    'Fighter':   [{ ab: 'str', min: 13, or: 'dex' }], // STR 13 OR DEX 13
    'Monk':      [{ ab: 'dex', min: 13 }, { ab: 'wis', min: 13 }],
    'Paladin':   [{ ab: 'str', min: 13 }, { ab: 'cha', min: 13 }],
    'Ranger':    [{ ab: 'dex', min: 13 }, { ab: 'wis', min: 13 }],
    'Rogue':     [{ ab: 'dex', min: 13 }],
    'Sorcerer':  [{ ab: 'cha', min: 13 }],
    'Warlock':   [{ ab: 'cha', min: 13 }],
    'Wizard':    [{ ab: 'int', min: 13 }],
    'Artificer': [{ ab: 'int', min: 13 }],
  },

  AB_NAMES: {
    str: 'Strength', dex: 'Dexterity', con: 'Constitution',
    int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma',
  },

  // Returns true if the current character meets the prerequisites for the given class.
  meetsRequirements(className) {
    const reqs = this.REQUIREMENTS[className];
    if (!reqs) return true;
    return reqs.every(req => {
      const score = Sheet.getAbilityScore(req.ab);
      if (req.or) return score >= req.min || Sheet.getAbilityScore(req.or) >= req.min;
      return score >= req.min;
    });
  },

  // The classes the character has now whose own prerequisites aren't met. To take a new class, the
  // character must meet the prerequisites of the classes they have as well as the new one's (PHB p.163).
  unmetCurrentClasses() {
    const have = [Sheet.lv('charClass', ''), ...this.getMulticlasses().map(m => m.className)].filter(Boolean);
    return have.filter(c => !this.meetsRequirements(c));
  },

  // Whether the character can take a level in a new class: { ok, reason }.
  canAdd(className) {
    if (!this.meetsRequirements(className)) {
      return { ok: false, reason: `You do not meet the ability score requirements for ${className} (${this.getRequirementText(className)}).` };
    }
    const unmet = this.unmetCurrentClasses();
    if (unmet.length) {
      return { ok: false, reason: `To multiclass, you also need your current class's requirements: ${unmet.map(c => `${c} (${this.getRequirementText(c)})`).join(', ')}.` };
    }
    return { ok: true };
  },

  // Returns a human-readable description of the prerequisites.
  getRequirementText(className) {
    const reqs = this.REQUIREMENTS[className];
    if (!reqs || !reqs.length) return 'None';
    return reqs.map(req => {
      if (req.or) return `${this.AB_NAMES[req.ab]} ${req.min} or ${this.AB_NAMES[req.or]} ${req.min}`;
      return `${this.AB_NAMES[req.ab]} ${req.min}`;
    }).join(' & ');
  },

  // ---- Data Accessors ----

  getMulticlasses() {
    return CharStore.lv('multiclasses', []) || [];
  },

  // Total character level = primary class level + all multiclass levels (capped at 20).
  getTotalLevel() {
    const primary = Sheet.getLevel();
    const multi   = this.getMulticlasses().reduce((s, m) => s + (parseInt(m.level) || 1), 0);
    return Math.min(20, primary + multi);
  },

  // ---- Mutations ----

  // Adds a new multiclass. Returns { ok: true } or { ok: false, reason }.
  addMulticlass(className) {
    const can = this.canAdd(className);
    if (!can.ok) return can;
    const classes = this.getMulticlasses();
    if (classes.some(m => m.className === className)) {
      return { ok: false, reason: `${className} is already one of your multiclass choices.` };
    }
    if (Sheet.lv('charClass', '') === className) {
      return { ok: false, reason: `${className} is already your primary class.` };
    }
    const effectiveTotal = this._pendingTotalLevel ?? this.getTotalLevel();
    if (effectiveTotal >= 20) {
      return { ok: false, reason: 'Your character is already at the maximum level of 20.' };
    }
    classes.push({ className, level: 1 });
    CharStore.sv('multiclasses', classes);
    if (typeof Sheet !== 'undefined') Sheet.recalcAll();
    // The class features list every class, so a new or dropped class redraws them.
    if (typeof Sheet !== 'undefined') Sheet.displayClassFeatures?.(Sheet.lv('charClass', ''));

    // If the level-up modal is open, notify it to switch to the new class tab.
    if (typeof LevelUp !== 'undefined' && typeof this._pendingTabCallback === 'function') {
      const cb = this._pendingTabCallback;
      this._pendingTabCallback = null;
      this._closePicker();
      cb(className);
    } else {
      this._closePicker();
    }
    return { ok: true };
  },

  // Remove a multiclass entirely.
  removeMulticlass(className) {
    const classes = this.getMulticlasses().filter(m => m.className !== className);
    CharStore.sv('multiclasses', classes);
    if (typeof Sheet !== 'undefined') Sheet.recalcAll();
    // The class features list every class, so a new or dropped class redraws them.
    if (typeof Sheet !== 'undefined') Sheet.displayClassFeatures?.(Sheet.lv('charClass', ''));
  },

  // Directly set a multiclass's level (used by the level-up confirm flow).
  // Does NOT enforce the level cap — the caller is responsible for that.
  _applyLevelDirect(className, newLevel) {
    const classes = this.getMulticlasses();
    const mc = classes.find(m => m.className === className);
    if (!mc) return;
    mc.level = Math.max(1, parseInt(newLevel) || 1);
    CharStore.sv('multiclasses', classes);
    if (typeof Sheet !== 'undefined') Sheet.recalcAll();
  },

  // ---- Main-sheet multiclass section ----

  // Render (or re-render) the consolidated class field: the summary button label
  // (e.g. "Cleric 1 / Fighter 1") and the read-only breakdown popover.
  renderSection() {
    const el = document.getElementById('class-summary-text');
    if (!el) return;

    const multiclasses = this.getMulticlasses();
    const primaryClass = (typeof Sheet !== 'undefined') ? Sheet.lv('charClass', '') : '';
    const primaryLevel = (typeof Sheet !== 'undefined') ? Sheet.getLevel() : 1;
    const primarySub   = (typeof Sheet !== 'undefined') ? Sheet.lv('charSubclass', '') : '';

    // Summary label: primary class (with its own level) first, then each multiclass.
    const parts = [];
    if (primaryClass) parts.push(`${primaryClass} ${primaryLevel}`);
    multiclasses.forEach(mc => parts.push(`${mc.className} ${mc.level}`));
    el.textContent = parts.length ? parts.join(' / ') : '—';

    // Mirror the full breakdown into the button's tooltip.
    const btn = document.getElementById('class-summary-btn');
    if (btn) btn.title = parts.length ? parts.join('\n') : 'Class breakdown';

    // ---- Popover chips ----
    const setChip = (id, text, empty) => {
      const chip = document.getElementById(id);
      if (!chip) return;
      chip.textContent = text;
      chip.classList.toggle('is-empty', !!empty);
    };
    setChip('class-chip-name',  primaryClass || '—', !primaryClass);
    setChip('class-chip-sub',   primarySub || '—',   !primarySub);
    setChip('class-chip-level', `Lv ${primaryLevel}`, false);

    const mcWrap = document.getElementById('class-popover-mc');
    if (mcWrap) {
      mcWrap.innerHTML = multiclasses.map(mc => {
        const sub = (typeof Sheet !== 'undefined') ? Sheet.lv(`mcSubclass_${mc.className}`, '') : '';
        return `<div class="class-popover-row">` +
          `<div class="class-chip class-chip-name">${mc.className}</div>` +
          `<div class="class-chip class-chip-sub${sub ? '' : ' is-empty'}">${sub || '—'}</div>` +
          `<div class="class-chip class-chip-level">Lv ${mc.level}</div>` +
          `</div>`;
      }).join('');
    }
  },

  // Toggle / close the read-only class breakdown popover.
  _toggleClassPopover(force) {
    const pop = document.getElementById('class-popover');
    const btn = document.getElementById('class-summary-btn');
    if (!pop) return;
    const show = (typeof force === 'boolean') ? force : pop.hidden;
    pop.hidden = !show;
    if (btn) btn.classList.toggle('is-open', show);
  },

  // ---- Picker Modal ----

  // Optional callback set by LevelUp when it opens the picker from the "+" tab.
  _pendingTabCallback: null,
  // Pending total level passed by LevelUp so cap checks reflect unsaved level increases.
  _pendingTotalLevel: null,

  init() {
    const closeBtn = document.getElementById('mc-picker-close');
    if (closeBtn) closeBtn.addEventListener('click', () => this._closePicker());

    const backdrop = document.getElementById('mc-picker-backdrop');
    if (backdrop) backdrop.addEventListener('click', e => {
      if (e.target === backdrop) this._closePicker();
    });

    // Class summary button toggles the read-only breakdown popover.
    const summaryBtn = document.getElementById('class-summary-btn');
    if (summaryBtn) {
      summaryBtn.addEventListener('click', e => {
        e.stopPropagation();
        this._toggleClassPopover();
      });
    }
    // Close the popover on outside click or Escape.
    document.addEventListener('click', e => {
      const field = document.getElementById('class-summary-btn')?.closest('.class-field');
      if (field && !field.contains(e.target)) this._toggleClassPopover(false);
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') this._toggleClassPopover(false);
    });

    this.renderSection();
  },

  _openPicker() {
    this._buildPickerContent();
    const backdrop = document.getElementById('mc-picker-backdrop');
    if (backdrop) {
      backdrop.hidden = false;
      backdrop.style.display = 'flex';
    }
  },

  _closePicker() {
    const backdrop = document.getElementById('mc-picker-backdrop');
    if (backdrop) {
      backdrop.hidden = true;
      backdrop.style.display = '';
    }
    this._pendingTotalLevel = null;
  },

  _buildPickerContent() {
    const list = document.getElementById('mc-picker-list');
    if (!list) return;

    const primaryClass  = Sheet.lv('charClass', '');
    const existingMulti = this.getMulticlasses().map(m => m.className);
    const atCap         = (this._pendingTotalLevel ?? this.getTotalLevel()) >= 20;

    list.innerHTML = '';
    // The classes the character has must meet their own requirements too.
    const unmetNow = this.unmetCurrentClasses();
    if (unmetNow.length) {
      const note = document.createElement('div');
      note.className = 'mc-picker-note mc-status-fail';
      note.textContent = `To take a new class, you also need your current class's requirements: ${unmetNow.map(c => `${c} (${this.getRequirementText(c)})`).join(', ')}.`;
      list.appendChild(note);
    }

    Object.keys(this.REQUIREMENTS).sort().forEach(className => {
      const met         = this.meetsRequirements(className) && !unmetNow.length;
      const isPrimary   = className === primaryClass;
      const isDuplicate = existingMulti.includes(className);
      const blocked     = isPrimary || isDuplicate || atCap || !met;

      const reqs = this.REQUIREMENTS[className] || [];
      const reqDetails = reqs.map(req => {
        if (req.or) {
          const aScore = Sheet.getAbilityScore(req.ab);
          const bScore = Sheet.getAbilityScore(req.or);
          const orMet  = aScore >= req.min || bScore >= req.min;
          return `<span class="mc-req-detail${orMet ? ' req-ok' : ' req-fail'}">` +
            `${this.AB_NAMES[req.ab]} ${req.min} <em>(${aScore})</em> ` +
            `or ${this.AB_NAMES[req.or]} ${req.min} <em>(${bScore})</em>` +
            `</span>`;
        }
        const score  = Sheet.getAbilityScore(req.ab);
        const reqMet = score >= req.min;
        return `<span class="mc-req-detail${reqMet ? ' req-ok' : ' req-fail'}">` +
          `${this.AB_NAMES[req.ab]} ${req.min} <em>(${score})</em>` +
          `</span>`;
      }).join('');

      let statusClass, statusIcon, statusLabel;
      if (isPrimary) {
        statusClass = 'mc-status-info';  statusIcon = '★'; statusLabel = 'Primary class';
      } else if (isDuplicate) {
        statusClass = 'mc-status-info';  statusIcon = '✓'; statusLabel = 'Already added';
      } else if (atCap) {
        statusClass = 'mc-status-warn';  statusIcon = '⚠'; statusLabel = 'Level cap reached (20)';
      } else if (met) {
        statusClass = 'mc-status-ok';    statusIcon = '✓'; statusLabel = 'Requirements met — click to add';
      } else {
        statusClass = 'mc-status-fail';  statusIcon = '✗';
        statusLabel = this.meetsRequirements(className) ? 'Your current class\'s requirements aren\'t met' : 'Requirements not met';
      }

      const card = document.createElement('div');
      card.className = 'mc-class-card' + (blocked ? ' mc-card-blocked' : '');
      card.innerHTML = `
        <div class="mc-card-name">${className}</div>
        <div class="mc-card-reqs">${reqDetails || '<span class="mc-req-detail req-ok">No requirements</span>'}</div>
        <div class="mc-card-status ${statusClass}">${statusIcon} ${statusLabel}</div>
      `;

      if (!blocked) {
        card.addEventListener('click', () => {
          const result = this.addMulticlass(className);
          if (!result.ok) alert(result.reason);
        });
      }

      list.appendChild(card);
    });
  },
};
