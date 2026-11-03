/* =============================================
   LEVEL UP SYSTEM
   Modal-driven level up with features, subclass, ASI/feat, and HP
   ============================================= */
'use strict';

// Attaches a fast custom tooltip to a .subclass-spell-warn badge inside a spell row.
// Hides the spell tooltip while the badge tooltip is visible to avoid conflicts.
function _attachSubclassWarnTooltip(row) {
  const badge = row.querySelector('.subclass-spell-warn');
  if (!badge) return;
  const label = badge.dataset.warnLabel || '';
  badge.addEventListener('mouseenter', (e) => {
    e.stopPropagation();
    // Hide spell tooltip so both don't show at once
    const spellTip = document.getElementById('wiz-spell-tooltip');
    if (spellTip) spellTip.style.display = 'none';
    let tip = document.getElementById('subclass-warn-tooltip');
    if (!tip) {
      tip = document.createElement('div');
      tip.id = 'subclass-warn-tooltip';
      tip.className = 'subclass-warn-tooltip';
      document.body.appendChild(tip);
    }
    tip.textContent = label;
    tip.style.display = 'block';
    _positionSubclassWarnTooltip(tip, e);
  });
  badge.addEventListener('mousemove', (e) => {
    e.stopPropagation();
    const tip = document.getElementById('subclass-warn-tooltip');
    if (tip) _positionSubclassWarnTooltip(tip, e);
  });
  badge.addEventListener('mouseleave', () => {
    const tip = document.getElementById('subclass-warn-tooltip');
    if (tip) tip.style.display = 'none';
  });
}

function _positionSubclassWarnTooltip(tip, e) {
  const margin = 12;
  const w = tip.offsetWidth || 220;
  const h = tip.offsetHeight || 40;
  let x = e.clientX + margin;
  let y = e.clientY + margin;
  if (x + w > window.innerWidth - 8) x = e.clientX - w - margin;
  if (y + h > window.innerHeight - 8) y = e.clientY - h - margin;
  tip.style.left = x + 'px';
  tip.style.top  = y + 'px';
}

// Attaches the spell tooltip (shared with wizard.js) to a spell row element.
// Reuses .wiz-spell-tooltip CSS, _highlightSpellKeywords, _positionSpellTooltip (wizard.js globals).
function _luAttachSpellTooltip(row, spell) {
  row.addEventListener('mouseenter', (e) => {
    let tip = document.getElementById('wiz-spell-tooltip');
    if (!tip) {
      tip = document.createElement('div');
      tip.id = 'wiz-spell-tooltip';
      tip.className = 'wiz-spell-tooltip';
      document.body.appendChild(tip);
    }
    const desc = typeof entriesToHtml === 'function' ? entriesToHtml(spell.entries || []) : '';
    const higher = spell.entriesHigherLevel
      ? `<p class="wiz-tip-higher"><strong>At Higher Levels.</strong> ${typeof entriesToHtml === 'function' ? entriesToHtml(spell.entriesHigherLevel) : ''}</p>`
      : '';
    const header = `<div class="wiz-tip-header"><span class="wiz-tip-name">${spell.name}</span><span class="wiz-tip-level">${spell._levelStr || ''} ${spell._schoolName ? '— ' + spell._schoolName : ''}</span></div>`;
    const meta = `<div class="wiz-tip-meta">${[spell._castTime, spell._rangeStr, spell._componentsStr, spell._durationStr].filter(Boolean).join(' | ')}</div>`;
    const body = typeof _highlightSpellKeywords === 'function' ? _highlightSpellKeywords(desc + higher) : (desc + higher);
    tip.innerHTML = header + meta + '<div class="wiz-tip-body">' + body + '</div>';
    tip.style.display = 'block';
    if (typeof _positionSpellTooltip === 'function') _positionSpellTooltip(tip, e);
  });
  row.addEventListener('mousemove', (e) => {
    const tip = document.getElementById('wiz-spell-tooltip');
    if (tip && typeof _positionSpellTooltip === 'function') _positionSpellTooltip(tip, e);
  });
  row.addEventListener('mouseleave', () => {
    const tip = document.getElementById('wiz-spell-tooltip');
    if (tip) tip.style.display = 'none';
  });
}

window.LevelUp = {
  ASI_LEVELS: [4, 8, 12, 16, 19],
  EXTRA_ASI_LEVELS: { 'Fighter': [6, 14], 'Rogue': [10] },
  EXPERTISE_LEVELS: { 'Rogue': [6], 'Bard': [2, 9], 'Wizard': [2] },
  // How many skills to pick (default 2; Wizard Scholar picks only 1)
  EXPERTISE_COUNTS: { 'Wizard': 1 },
  // Skills restricted for expertise; null = all proficient skills
  EXPERTISE_SKILL_FILTERS: {
    'Wizard': ['arcana', 'history', 'investigation', 'medicine', 'nature', 'religion'],
  },
  SUBCLASS_LEVELS: {
    'Barbarian': 3, 'Bard': 3, 'Cleric': 1, 'Druid': 2, 'Fighter': 3,
    'Monk': 3, 'Paladin': 3, 'Ranger': 3, 'Rogue': 3, 'Sorcerer': 1,
    'Warlock': 1, 'Wizard': 2, 'Artificer': 3,
  },

  // Per-level choices: subclass, asi, expertise
  _pending: {},
  // Shared HP state
  _hp: { choice: 'avg', rolls: [], manualValue: null },

  _newLevel: 1,
  _startLevel: 1,
  _initialized: false,
  _activeClassTab: null, // className of the tab currently shown in the modal
  _statsByClass: {}, // saved state per class tab { pending, hp, newLevel }

  // Returns the class name for the currently active tab.
  _getActiveClass() {
    return this._activeClassTab || CharStore.lv('charClass', '');
  },

  // Returns the CharStore key for the subclass of the active tab.
  // Primary class uses 'charSubclass'; multiclasses use 'mcSubclass_<ClassName>'.
  _getActiveSubclassKey() {
    const primary = CharStore.lv('charClass', '');
    const active  = this._getActiveClass();
    return (active === primary || !active) ? 'charSubclass' : `mcSubclass_${active}`;
  },

  // Returns the current stored level for a given class.
  _getClassCurrentLevel(className) {
    const primary = CharStore.lv('charClass', '');
    if (!className || className === primary) return Sheet.getLevel();
    if (typeof Multiclass === 'undefined') return 1;
    return Multiclass.getMulticlasses().find(m => m.className === className)?.level || 1;
  },

  // Returns the maximum achievable target level for a class, respecting the overall level-20 cap.
  // Uses pending levels from _statsByClass for other tabs so the cap is enforced across all tabs.
  _getMaxLevelForClass(className) {
    if (typeof Multiclass === 'undefined') return 20;
    const primary      = CharStore.lv('charClass', '');
    const multiclasses = Multiclass.getMulticlasses();
    // For each class, prefer the pending level saved in _statsByClass over the stored level.
    const pendingLevel = (cls) => {
      const saved = this._statsByClass[cls];
      return saved ? saved.newLevel : null;
    };
    const effectivePrimaryLevel = pendingLevel(primary) ?? Sheet.getLevel();
    let otherLevels;
    if (className === primary || !className) {
      otherLevels = multiclasses.reduce((s, m) => s + (pendingLevel(m.className) ?? (parseInt(m.level) || 1)), 0);
    } else {
      otherLevels = effectivePrimaryLevel
        + multiclasses.filter(m => m.className !== className)
                      .reduce((s, m) => s + (pendingLevel(m.className) ?? (parseInt(m.level) || 1)), 0);
    }
    return Math.max(1, 20 - otherLevels);
  },

  open() {
    // Restore the last leveled class tab, falling back to the primary class.
    const primary    = CharStore.lv('charClass', '');
    const lastClass  = Sheet.lv('lastLeveledClass', '') || primary;
    const mcClasses  = typeof Multiclass !== 'undefined' ? Multiclass.getMulticlasses().map(m => m.className) : [];
    this._activeClassTab = (lastClass === primary || mcClasses.includes(lastClass)) ? lastClass : primary;

    this._startLevel = this._getClassCurrentLevel(this._getActiveClass());
    // Default the target to the current level — leveling the current class is a
    // manual choice (the user may instead want to multiclass). No auto-increment.
    this._newLevel   = this._startLevel;
    this._pending = {};
    this._statsByClass = {};
    this._cantripRenderers = [];
    this._preparedRenderers = [];
    const savedHpMethod = Sheet.lv('hpMethod', null);
    this._hp = { choice: savedHpMethod || 'avg', rolls: [], manualValue: null };
    this._buildModal();
    document.getElementById('levelup-backdrop').style.display = 'flex';
    const levelupBody = document.getElementById('levelup-body');
    if (levelupBody) levelupBody.scrollTop = 0;
  },

  // Switch the active class tab, saving/restoring state per class.
  // Pass isNew=true when switching to a freshly-added multiclass (starts at level 0→1).
  _selectTab(className, isNew = false) {
    // Save current tab's state before switching
    const currentClass = this._getActiveClass();
    this._statsByClass[currentClass] = {
      pending:    this._pending,
      hp:         { ...this._hp, rolls: [...this._hp.rolls] },
      newLevel:   this._newLevel,
      startLevel: this._startLevel,
    };

    this._activeClassTab = className;
    this._cantripRenderers = [];
    this._preparedRenderers = [];

    // Restore saved state for this tab, or initialize fresh
    const saved = this._statsByClass[className];
    if (saved) {
      this._pending    = saved.pending;
      this._hp         = saved.hp;
      this._newLevel   = saved.newLevel;
      this._startLevel = saved.startLevel ?? this._getClassCurrentLevel(className);
    } else if (isNew) {
      // Brand-new multiclass: show level 1 features from scratch
      this._pending    = {};
      const savedHpMethod = Sheet.lv('hpMethod', null);
      this._hp         = { choice: savedHpMethod || 'avg', rolls: [], manualValue: null };
      this._startLevel = 0;
      this._newLevel   = 1;
    } else {
      this._pending    = {};
      const savedHpMethod = Sheet.lv('hpMethod', null);
      this._hp         = { choice: savedHpMethod || 'avg', rolls: [], manualValue: null };
      this._startLevel = this._getClassCurrentLevel(className);
      // Default the target to the current level — no auto-increment when just
      // switching to an existing class tab; the user chooses whether to level it.
      this._newLevel   = this._startLevel;
    }
    this._buildModal();
    const levelupBody = document.getElementById('levelup-body');
    if (levelupBody) levelupBody.scrollTop = 0;
  },

  // Build the HTML string for the tab bar (primary class + multiclasses + "+" button).
  _buildTabsHTML() {
    const primaryClass = CharStore.lv('charClass', '');
    const multiclasses = typeof Multiclass !== 'undefined' ? Multiclass.getMulticlasses() : [];
    const active       = this._getActiveClass();
    const atCap        = this._getPendingTotalLevel() >= 20;

    let html = '';

    // Primary class tab (no remove button)
    html += `<button class="lu-tab${active === primaryClass ? ' lu-tab-active' : ''}" data-lu-tab="${primaryClass}">`
      + `${primaryClass || 'Class'}`
      + `</button>`;

    // Multiclass tabs — wrapped in a div so the × remove button sits as a sibling
    multiclasses.forEach(mc => {
      const isActive = active === mc.className;
      html += `<div class="lu-tab-wrap${isActive ? ' lu-tab-wrap-active' : ''}">`
        + `<button class="lu-tab lu-tab-mc${isActive ? ' lu-tab-active' : ''}" data-lu-tab="${mc.className}">`
        + `${mc.className}`
        + `</button>`
        + `<button class="lu-tab-remove" data-lu-remove="${mc.className}" title="Remove ${mc.className} multiclass">×</button>`
        + `</div>`;
    });

    // "+" add multiclass button
    html += `<button class="lu-tab lu-tab-add" id="lu-tab-add"${atCap ? ' disabled title="Level 20 reached"' : ''}>+ Multiclass</button>`;

    return html;
  },

  // Bind click events on all tab buttons (called after tab bar is injected into the DOM).
  _bindTabEvents() {
    const slot = document.getElementById('levelup-tabs');
    if (!slot) return;
    slot.querySelectorAll('[data-lu-tab]').forEach(btn => {
      btn.addEventListener('click', e => {
        // If the click landed on the × remove span, let that handler take over
        if (e.target.closest('[data-lu-remove]')) return;
        const cls = btn.dataset.luTab;
        if (cls !== this._getActiveClass()) this._selectTab(cls);
      });
    });
    // × spans inside multiclass tabs
    slot.querySelectorAll('[data-lu-remove]').forEach(span => {
      span.addEventListener('click', e => {
        e.stopPropagation();
        this._removeMulticlassTab(span.dataset.luRemove);
      });
    });
    document.getElementById('lu-tab-add')?.addEventListener('click', () => {
      if (typeof Multiclass !== 'undefined') {
        Multiclass._pendingTotalLevel = this._getPendingTotalLevel();
        Multiclass._pendingTabCallback = (newClass) => {
          this._selectTab(newClass, true); // isNew=true: start at level 0→1
        };
        Multiclass._openPicker();
      }
    });
  },

  // Remove a multiclass and switch back to the primary class tab.
  _removeMulticlassTab(className) {
    if (typeof Multiclass === 'undefined') return;
    Multiclass.removeMulticlass(className);
    // If we were on this tab, fall back to the primary class
    if (this._activeClassTab === className) {
      this._activeClassTab = CharStore.lv('charClass', '');
    }
    this._startLevel = this._getClassCurrentLevel(this._getActiveClass());
    this._newLevel   = this._startLevel; // no auto-increment after removing a tab
    this._pending    = {};
    this._hp         = { choice: Sheet.lv('hpMethod', null) || 'avg', rolls: [], manualValue: null };
    this._buildModal();
    const body = document.getElementById('levelup-body');
    if (body) body.scrollTop = 0;
  },

  close() {
    // Revert XP if level-up was triggered by XP change and not confirmed
    if (this._xpBeforeLevelUp !== undefined) {
      const xpEl = document.getElementById('charXP');
      if (xpEl) {
        xpEl.value = this._xpBeforeLevelUp;
        Sheet.sv('charXP', this._xpBeforeLevelUp);
      }
      this._xpBeforeLevelUp = undefined;
    }
    document.getElementById('levelup-backdrop').style.display = 'none';
  },

  // Returns the effective base score for an ability, including pending ASI deltas from all levels < beforeLevel
  _getPendingScore(ab, beforeLevel) {
    let score = Sheet.getAbilityScore(ab);
    for (const [lvl, pending] of Object.entries(this._pending)) {
      if (parseInt(lvl) >= beforeLevel) continue;
      if (pending.asi?.type === 'asi' && pending.asi.deltas) {
        score += pending.asi.deltas[ab] || 0;
      } else if (pending.asi?.type === 'feat' && pending.asi.featAbility === ab) {
        score += 1;
      }
    }
    return score;
  },

  _isAsiLevel(level, className) {
    if (this.ASI_LEVELS.includes(level)) return true;
    return (this.EXTRA_ASI_LEVELS[className] || []).includes(level);
  },

  _isExpertiseLevel(level, className) {
    return (this.EXPERTISE_LEVELS[className] || []).includes(level);
  },
  _expertiseCount(className) { return this.EXPERTISE_COUNTS[className] ?? 2; },
  _expertiseSkillFilter(className) { return this.EXPERTISE_SKILL_FILTERS[className] ?? null; },

  // Subclass features that should be absorbed into a parent feature during rendering.
  // Key: 'ClassName:SubclassName:ParentFeatureName'
  // Value: array of child feature names to merge into the parent's tooltip HTML.
  SUBCLASS_FEATURE_MERGES: {
    'Sorcerer:Spellfire Sorcery:Spellfire Burst':   ['Bolstering Flames', 'Radiant Fire'], // FRHoF name
    'Sorcerer:Spellfire Sorcerer:Spellfire Burst':  ['Bolstering Flames', 'Radiant Fire'], // UA2024 name
    'Sorcerer:Spellfire:Spellfire Burst':           ['Bolstering Flames', 'Radiant Fire'], // shortName fallback
  },

  // Subclass mechanical grants: spells, tool proficiencies, spell modifications
  SUBCLASS_GRANTS: {
    'Bard:College of Spirits': {
      3: {
        spells: [{ name: 'Guidance', level: 0, prepared: true, subclass: true }],
        spellMods: { 'Guidance': { rangeOverride: '60 feet' } },
        toolProficiencies: ['Playing Cards'],
        grantedItems: [{ name: 'Playing Cards', type: 'Gaming Set', typeCode: 'GS', weight: 0, category: 'gear' }],
      },
      6: {
        spells: [{ name: 'Spirit Guardians', level: 3, prepared: true, alwaysPrepared: true, subclass: true }],
      },
    },
    'Wizard:Illusionist': {
      3: {
        // Improved Illusions: grant Minor Illusion, or let user pick any Wizard cantrip if already known
        conditionalCantrip: { primary: 'Minor Illusion', altClass: 'Wizard' },
        // Illusion Savant: pick 2 Illusion Wizard spells of level 1–2 for free spellbook
        spellPicks: { count: 2, school: 'I', minLevel: 1, maxLevel: 2, label: 'Illusion Savant' },
      },
      5:  { spellPicks: { count: 1, school: 'I', minLevel: 3, maxLevel: 3, label: 'Illusion Savant' } },
      6:  { spells: [
        { name: 'Summon Beast', level: 2, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Summon Fey', level: 3, prepared: true, alwaysPrepared: true, subclass: true },
      ]},
      7:  { spellPicks: { count: 1, school: 'I', minLevel: 4, maxLevel: 4, label: 'Illusion Savant' } },
      9:  { spellPicks: { count: 1, school: 'I', minLevel: 5, maxLevel: 5, label: 'Illusion Savant' } },
      11: { spellPicks: { count: 1, school: 'I', minLevel: 6, maxLevel: 6, label: 'Illusion Savant' } },
      13: { spellPicks: { count: 1, school: 'I', minLevel: 7, maxLevel: 7, label: 'Illusion Savant' } },
      15: { spellPicks: { count: 1, school: 'I', minLevel: 8, maxLevel: 8, label: 'Illusion Savant' } },
      17: { spellPicks: { count: 1, school: 'I', minLevel: 9, maxLevel: 9, label: 'Illusion Savant' } },
    },
    // Sorcerer subclasses that grant specific always-known spells
    'Sorcerer:Draconic Sorcery': {
      3: { spells: [
        { name: 'Alter Self',       level: 2, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Chromatic Orb',    level: 1, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Command',          level: 1, prepared: true, alwaysPrepared: true, subclass: true },
        { name: "Dragon's Breath",  level: 2, prepared: true, alwaysPrepared: true, subclass: true },
      ]},
      5: { spells: [
        { name: 'Fear', level: 3, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Fly',  level: 3, prepared: true, alwaysPrepared: true, subclass: true },
      ]},
      7: { spells: [
        { name: 'Arcane Eye',    level: 4, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Charm Monster', level: 4, prepared: true, alwaysPrepared: true, subclass: true },
      ]},
      9: { spells: [
        { name: 'Legend Lore',   level: 5, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Summon Dragon', level: 5, prepared: true, alwaysPrepared: true, subclass: true },
      ]},
    },
    'Sorcerer:Divine Soul': {
      3: {
        spells: [{ name: 'Cure Wounds', level: 1, prepared: true, alwaysPrepared: true, subclass: true }],
      },
    },
    'Sorcerer:Shadow Magic': {
      3: {
        spells: [{ name: 'Darkness', level: 2, prepared: true, alwaysPrepared: true, subclass: true }],
      },
    },
    'Sorcerer:Spellfire Sorcery': {
      3: { spells: [
        { name: 'Cure Wounds',       level: 1, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Guiding Bolt',      level: 1, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Lesser Restoration',level: 2, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Scorching Ray',     level: 2, prepared: true, alwaysPrepared: true, subclass: true },
      ]},
      5: { spells: [
        { name: 'Aura of Vitality',  level: 3, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Dispel Magic',      level: 3, prepared: true, alwaysPrepared: true, subclass: true },
      ]},
      6: { spells: [
        { name: 'Counterspell',      level: 3, prepared: true, alwaysPrepared: true, subclass: true },
      ]},
      7: { spells: [
        { name: 'Fire Shield',       level: 4, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Wall of Fire',      level: 4, prepared: true, alwaysPrepared: true, subclass: true },
      ]},
      9: { spells: [
        { name: 'Greater Restoration', level: 5, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Flame Strike',        level: 5, prepared: true, alwaysPrepared: true, subclass: true },
      ]},
    },
    'Sorcerer:Spellfire Sorcerer': {  // UA2024 name alias
      3: { spells: [
        { name: 'Cure Wounds',       level: 1, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Guiding Bolt',      level: 1, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Lesser Restoration',level: 2, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Scorching Ray',     level: 2, prepared: true, alwaysPrepared: true, subclass: true },
      ]},
      5: { spells: [
        { name: 'Aura of Vitality',  level: 3, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Dispel Magic',      level: 3, prepared: true, alwaysPrepared: true, subclass: true },
      ]},
      6: { spells: [
        { name: 'Counterspell',      level: 3, prepared: true, alwaysPrepared: true, subclass: true },
      ]},
      7: { spells: [
        { name: 'Fire Shield',       level: 4, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Wall of Fire',      level: 4, prepared: true, alwaysPrepared: true, subclass: true },
      ]},
      9: { spells: [
        { name: 'Greater Restoration', level: 5, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Flame Strike',        level: 5, prepared: true, alwaysPrepared: true, subclass: true },
      ]},
    },
    // 2014 PHB naming alias
    'Wizard:School of Illusion': {
      3: {
        conditionalCantrip: { primary: 'Minor Illusion', altClass: 'Wizard' },
        spellPicks: { count: 2, school: 'I', minLevel: 1, maxLevel: 2, label: 'Illusion Savant' },
      },
      5:  { spellPicks: { count: 1, school: 'I', minLevel: 3, maxLevel: 3, label: 'Illusion Savant' } },
      6:  { spells: [
        { name: 'Summon Beast', level: 2, prepared: true, alwaysPrepared: true, subclass: true },
        { name: 'Summon Fey', level: 3, prepared: true, alwaysPrepared: true, subclass: true },
      ]},
      7:  { spellPicks: { count: 1, school: 'I', minLevel: 4, maxLevel: 4, label: 'Illusion Savant' } },
      9:  { spellPicks: { count: 1, school: 'I', minLevel: 5, maxLevel: 5, label: 'Illusion Savant' } },
      11: { spellPicks: { count: 1, school: 'I', minLevel: 6, maxLevel: 6, label: 'Illusion Savant' } },
      13: { spellPicks: { count: 1, school: 'I', minLevel: 7, maxLevel: 7, label: 'Illusion Savant' } },
      15: { spellPicks: { count: 1, school: 'I', minLevel: 8, maxLevel: 8, label: 'Illusion Savant' } },
      17: { spellPicks: { count: 1, school: 'I', minLevel: 9, maxLevel: 9, label: 'Illusion Savant' } },
    },
  },

  _applySubclassGrants(subclassName, className, level) {
    const key = `${className}:${subclassName}`;
    const allGrants = this.SUBCLASS_GRANTS[key];
    if (!allGrants) return;

    // Apply grants for this level and all lower subclass levels being gained
    for (const [grantLevel, grants] of Object.entries(allGrants)) {
      if (parseInt(grantLevel) > level) continue;

      // Add granted spells
      if (grants.spells?.length) {
        const spells = Sheet.lv('charSpells', []) || [];
        grants.spells.forEach(sp => {
          if (!spells.some(s => s.name === sp.name && s.level === sp.level)) {
            spells.push({ ...sp });
          }
        });
        Sheet.sv('charSpells', spells);
      }

      // Apply spell modifications (e.g. range overrides)
      if (grants.spellMods) {
        const mods = Sheet.lv('spellMods', {}) || {};
        for (const [spellName, mod] of Object.entries(grants.spellMods)) {
          mods[spellName] = { ...(mods[spellName] || {}), ...mod };
        }
        Sheet.sv('spellMods', mods);
      }

      // Add granted items to inventory
      if (grants.grantedItems?.length) {
        const inv = Sheet.lv('inventory', []) || [];
        const allItems = DndData.allItems || [];
        grants.grantedItems.forEach(gi => {
          const itemName = typeof gi === 'string' ? gi : gi.name;
          if (inv.some(i => i.name.toLowerCase() === itemName.toLowerCase())) return;
          // Try exact match, then partial match
          let found = allItems.find(i => i.name.toLowerCase() === itemName.toLowerCase());
          if (!found) found = allItems.find(i => i.name.toLowerCase().includes(itemName.toLowerCase()));
          if (found) {
            inv.push({
              name: found.name, type: found._type || '', damage: found._dmgStr || '',
              properties: found._propStr || '', weight: found.weight || 0,
              value: found._valueStr || '', _valueCp: found.value || 0,
              ac: found.ac || 0, rarity: found.rarity || 'none',
              category: found._category || '', qty: 1,
              itemId: `item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              typeCode: found.typeCode || '',
            });
          } else {
            // Fallback: create item manually if not found in data
            const fallback = typeof gi === 'object' ? gi : {};
            inv.push({
              name: itemName, type: fallback.type || 'Gaming Set', damage: '',
              properties: '', weight: fallback.weight || 0,
              value: fallback.value || '', _valueCp: fallback._valueCp || 0,
              ac: 0, rarity: 'none', category: fallback.category || 'gear', qty: 1,
              itemId: `item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              typeCode: fallback.typeCode || 'GS',
            });
          }
        });
        Sheet.sv('inventory', inv);
      }

      // Add tool proficiencies
      if (grants.toolProficiencies?.length) {
        const tools = CharStore.lv('toolProficiencies', []) || [];
        grants.toolProficiencies.forEach(t => {
          if (!tools.some(e => e.toLowerCase() === t.toLowerCase())) tools.push(t);
        });
        CharStore.sv('toolProficiencies', tools);
      }

      // Add armor proficiencies (e.g. College of Valor)
      if (grants.armorProficiencies?.length) {
        const arm = Sheet.lv('classArmorProf', []) || [];
        grants.armorProficiencies.forEach(p => {
          if (!arm.some(e => e.toLowerCase() === p.toLowerCase())) arm.push(p);
        });
        Sheet.sv('classArmorProf', arm);
      }

      // Add weapon proficiencies (e.g. College of Valor)
      if (grants.weaponProficiencies?.length) {
        const wpn = Sheet.lv('classWeaponProf', []) || [];
        grants.weaponProficiencies.forEach(p => {
          if (!wpn.some(e => e.toLowerCase() === p.toLowerCase())) wpn.push(p);
        });
        Sheet.sv('classWeaponProf', wpn);
      }

      // Apply speed bonus (e.g. College of Dance +10 ft)
      if (grants.speedBonus) {
        const currentBonus = parseInt(Sheet.lv('subclassSpeedBonus', 0)) || 0;
        const newBonus = Math.max(currentBonus, grants.speedBonus);
        Sheet.sv('subclassSpeedBonus', newBonus);
        const speedEl = document.getElementById('speed');
        if (speedEl) {
          const cur = parseInt(speedEl.value) || 30;
          const baseSpeed = cur - currentBonus;
          speedEl.value = baseSpeed + newBonus;
          Sheet.sv('speed', baseSpeed + newBonus);
        }
      }

      // Apply unarmored defense formula (e.g. College of Dance: 10 + Dex + Cha)
      if (grants.unarmoredDefense) {
        Sheet.sv('subclassUnarmoredDefense', grants.unarmoredDefense);
        // Auto-calculate and apply if character isn't wearing armor
        this._applyUnarmoredDefense(grants.unarmoredDefense);
      }

      // Apply skill proficiency choices (handled via UI picker, applied in confirm())
      // skillProficiencyChoices and magicalDiscoveries are handled by the UI injection
    }
  },

  /**
   * Apply unarmored defense AC formula if character has no armor equipped.
   * Formula: 10 + sum of ability modifiers for the given abilities.
   */
  _applyUnarmoredDefense(config) {
    if (!config?.abilities?.length) return;
    const acEl = document.getElementById('armorClass');
    if (!acEl) return;
    const total = 10 + config.abilities.reduce((sum, ab) => {
      return sum + (Sheet.getModFromScore(Sheet.getAbilityScore(ab)) || 0);
    }, 0);
    const currentAC = parseInt(acEl.value) || 10;
    // Only override if unarmored AC is better than current
    if (total > currentAC) {
      acEl.value = total;
      Sheet.sv('armorClass', total);
      Sheet._baseAC = total;
    }
  },

  _numLevels() {
    return Math.max(0, this._newLevel - this._startLevel);
  },

  /**
   * Returns the effective subclass for the given level: checks pending picks at or below
   * `level`, then falls back to the stored charSubclass. Returns '' if none chosen yet.
   */
  _getEffectiveSubclass(level) {
    for (const [lvl, p] of Object.entries(this._pending)) {
      if (parseInt(lvl) <= level && p.subclass) return p.subclass;
    }
    return Sheet.lv(this._getActiveSubclassKey(), '') || '';
  },

  // Maps alias subclass names → canonical display name (prevents duplicate warnings)
  SUBCLASS_CANONICAL: {
    'Spellfire Sorcerer': 'Spellfire Sorcery',
    'School of Illusion':  'Illusionist',
  },

  _canonicalSubclass(name) {
    return this.SUBCLASS_CANONICAL[name] || name;
  },

  /**
   * Build a map of spellName (lowercase) → [{subclass, grantLevel}] for all subclasses
   * of the given class that grant that spell via SUBCLASS_GRANTS.
   * Aliases are collapsed to their canonical name to avoid duplicate warnings.
   */
  _getSubclassOverlapMap(className) {
    const result = new Map();
    for (const [key, grants] of Object.entries(this.SUBCLASS_GRANTS)) {
      const colonIdx = key.indexOf(':');
      const cls = key.slice(0, colonIdx);
      const sc  = this._canonicalSubclass(key.slice(colonIdx + 1));
      if (cls.toLowerCase() !== (className || '').toLowerCase()) continue;
      for (const [lvl, grant] of Object.entries(grants)) {
        for (const sp of (grant.spells || [])) {
          const lower = sp.name.toLowerCase();
          if (!result.has(lower)) result.set(lower, []);
          const existing = result.get(lower);
          // Deduplicate: skip if same canonical subclass+level already recorded
          if (!existing.some(e => e.subclass === sc && e.grantLevel === parseInt(lvl))) {
            existing.push({ subclass: sc, grantLevel: parseInt(lvl) });
          }
        }
        // Also include conditionalCantrip grants (e.g. Illusionist's Minor Illusion)
        if (grant.conditionalCantrip?.primary) {
          const lower = grant.conditionalCantrip.primary.toLowerCase();
          if (!result.has(lower)) result.set(lower, []);
          const existing = result.get(lower);
          if (!existing.some(e => e.subclass === sc && e.grantLevel === parseInt(lvl))) {
            existing.push({ subclass: sc, grantLevel: parseInt(lvl) });
          }
        }
      }
    }
    return result;
  },

  /**
   * Build a map of spellName (lowercase) → [{subclass, grantLevel, isRacial}]
   * for spells granted by the character's current race at levels 3 and 5.
   */
  _getRacialOverlapMap() {
    const result = new Map();
    const raceName = Sheet.lv('charRace', '') || Sheet.lv('charRace', '');
    const subraceName = Sheet.lv('charSubrace', '');
    if (!raceName) return result;
    const raceInfo = typeof getRaceInfo === 'function' ? getRaceInfo(raceName) : null;
    if (!raceInfo?.additionalSpells?.length) return result;
    const parsed = typeof parseRacialSpells === 'function'
      ? parseRacialSpells(raceInfo.additionalSpells, subraceName)
      : null;
    if (!parsed) return result;
    const label = `${raceName} (race)`;
    const addSpell = (name, grantLevel) => {
      if (!name) return;
      const lower = name.toLowerCase();
      if (!result.has(lower)) result.set(lower, []);
      result.get(lower).push({ subclass: label, grantLevel, isRacial: true });
    };
    (parsed.cantrips || []).forEach(n => addSpell(n, 1));
    (parsed.level3  || []).forEach(n => addSpell(n, 3));
    (parsed.level5  || []).forEach(n => addSpell(n, 5));
    return result;
  },

  /**
   * Merge a racial overlap map into a subclass overlap map, returning a combined map.
   */
  _mergeOverlapMaps(subclassMap, racialMap) {
    const merged = new Map(subclassMap);
    racialMap.forEach((entries, spellLower) => {
      if (!merged.has(spellLower)) merged.set(spellLower, []);
      merged.get(spellLower).push(...entries);
    });
    return merged;
  },

  /**
   * Return a warning badge HTML string if `spellName` overlaps with any subclass or racial grant.
   * If `currentSubclass` is set (i.e. one has already been chosen), only show warnings
   * for that subclass — never for subclasses the character won't have.
   * Racial entries (isRacial: true) are always shown regardless of subclass filter.
   * If no subclass is chosen yet, show all overlapping subclasses as a heads-up.
   */
  _subclassWarnBadge(overlapMap, spellName, currentSubclass) {
    const all = overlapMap.get((spellName || '').toLowerCase());
    if (!all?.length) return '';
    const canonical = currentSubclass ? this._canonicalSubclass(currentSubclass) : null;
    const matches = canonical
      ? all.filter(m => m.isRacial || m.subclass === canonical)
      : all;
    if (!matches.length) return '';
    const sorted = [...matches].sort((a, b) => a.grantLevel - b.grantLevel);
    const label = sorted.map(m => `${m.subclass} (lv. ${m.grantLevel})`).join(', ');
    const cls = 'subclass-spell-warn' + (currentSubclass ? ' subclass-spell-warn--current' : '');
    return `<span class="${cls}" data-warn-label="Always prepared for free from: ${label}">⚠</span>`;
  },

  _getHpStats() {
    const className = this._getActiveClass();
    const classInfo = className ? getClassInfo(className) : null;
    const hitDieFaces = classInfo?.hitDieFaces || 8;
    // Account for pending CON increases from ASI/feats in this level-up
    const conScore = this._getPendingScore('con', (this._newLevel || 99) + 1);
    const conMod = Sheet.getModFromScore(conScore);
    return { hitDieFaces, conMod };
  },

  _calcHpGain() {
    const n = this._numLevels();
    if (n <= 0) return 0;
    const { hitDieFaces, conMod } = this._getHpStats();
    const avgRoll  = hitDieFaces / 2 + 0.5;
    const avgHp    = Math.floor(avgRoll) + conMod;
    const fixedHp  = Math.floor(hitDieFaces / 2) + 1 + conMod;
    const maxHp    = hitDieFaces + conMod;
    switch (this._hp.choice) {
      case 'max':    return n * Math.max(1, maxHp);
      case 'avg':    return n * Math.max(1, avgHp);
      case 'fixed':  return n * Math.max(1, fixedHp);
      case 'roll':   return this._hp.rolls.reduce((s, r) => s + r.gain, 0);
      case 'manual': return this._hp.manualValue ?? Math.max(1, avgHp) * n;
      default:       return 0;
    }
  },

  // Parse allowed abilities from a feat's ability array
  _parseFeatAbilities(abilityArr) {
    const result = new Set();
    (abilityArr || []).forEach(ab => {
      if (ab.choose) {
        (ab.choose.from || []).forEach(a => result.add(a));
      } else {
        Object.keys(ab).forEach(a => { if (a !== 'count') result.add(a); });
      }
    });
    return [...result];
  },

  // Evaluate a feat's prerequisites against the current character.
  // Returns { met: bool, unmet: [readable strings] }. Only race, ability, and
  // level are reliably checkable here; other prereq types (proficiency,
  // spellcasting, etc.) are left unflagged to avoid false warnings.
  _evalFeatPrereqs(featInfo, level) {
    const groups = featInfo?.prerequisite || [];
    if (!groups.length) return { met: true, unmet: [] };

    const ABBR = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
    const raceLower = (Sheet.lv('charRace', '') || '').toLowerCase();
    const totalLevel = typeof this._getPendingTotalLevel === 'function' ? this._getPendingTotalLevel() : Sheet.getLevel();
    const cap = s => s.replace(/\b\w/g, c => c.toUpperCase());

    // Each top-level group is OR'd; a group is met when it has no unmet conditions.
    let bestUnmet = null;
    for (const g of groups) {
      const unmet = [];

      if (g.race) {
        // Race options with vague names (e.g. "small race") can't be verified — skip if present.
        const checkable = g.race.filter(r => !/\b(race|size|small|medium|large|tiny|huge)\b/i.test(r.name || ''));
        const hasUncheckable = g.race.length > checkable.length;
        const matched = checkable.some(r => raceLower.includes((r.name || '').toLowerCase()));
        if (!matched && !hasUncheckable) {
          unmet.push('Race: ' + g.race.map(r => cap(r.displayEntry || r.name || '')).join(' or '));
        }
      }

      if (g.ability) {
        // g.ability is a list of ability-requirement objects, OR'd together.
        const meets = g.ability.some(o =>
          Object.entries(o).every(([ab, req]) => Sheet.getAbilityScore(ab) >= req));
        if (!meets) {
          const txt = g.ability.map(o =>
            Object.entries(o).map(([ab, req]) => `${ABBR[ab] || ab.toUpperCase()} ${req}`).join(' & ')
          ).join(' or ');
          unmet.push('Ability: ' + txt);
        }
      }

      if (g.level != null) {
        const req = typeof g.level === 'object' ? g.level.level : g.level;
        if (req && totalLevel < req) unmet.push(`Level ${req}+`);
      }

      if (unmet.length === 0) return { met: true, unmet: [] };
      if (!bestUnmet || unmet.length < bestUnmet.length) bestUnmet = unmet;
    }
    return { met: false, unmet: bestUnmet || [] };
  },

  // Get UA subclass features for a specific level by parsing entry name prefixes
  _getUASubclassFeaturesByLevel(subclassName, className, level) {
    const ORDINALS = {
      1:'1st',2:'2nd',3:'3rd',4:'4th',5:'5th',6:'6th',7:'7th',8:'8th',
      9:'9th',10:'10th',11:'11th',12:'12th',13:'13th',14:'14th',15:'15th',
      16:'16th',17:'17th',18:'18th',19:'19th',20:'20th',
    };
    const prefix = ORDINALS[level];
    if (!prefix) return [];

    const uaData = window.UA2024_DATA;
    if (!uaData) return [];

    const sc = (uaData.subclass || []).find(
      s => s.name === subclassName && s.className === className
    );
    if (!sc) return [];

    const features = [];
    const parseEntries = (entries) => {
      if (!Array.isArray(entries)) return;
      entries.forEach(e => {
        if (typeof e === 'object' && e.type === 'entries') {
          if (e.name && e.name.startsWith(`${prefix} Level:`)) {
            const featureName = e.name.replace(`${prefix} Level:`, '').trim();
            const text = Array.isArray(e.entries)
              ? (typeof entriesToHtml === 'function' ? entriesToHtml(e.entries) : e.entries.filter(x => typeof x === 'string').join(' '))
              : '';
            features.push({ name: featureName, text, _isHtml: typeof entriesToHtml === 'function' });
          } else if (Array.isArray(e.entries)) {
            parseEntries(e.entries);
          }
        }
      });
    };

    sc.entries.forEach(topEntry => {
      if (Array.isArray(topEntry.entries)) parseEntries(topEntry.entries);
    });

    return features;
  },

  // Get standard subclass features from 5etools data for a specific level
  _getStandardSubclassFeaturesByLevel(subclassName, className, level) {
    const details = DndData.classDetails[className];
    if (!details?.subclassFeatures) {
      console.warn(`[LevelUp] No subclassFeatures found for class "${className}". classDetails keys:`, Object.keys(DndData.classDetails));
      return [];
    }
    // subclassName is the full name (e.g. "Path of the Berserker").
    // subclassFeature entries use shortName (e.g. "Berserker"), so resolve it.
    const scEntry = (details.subclasses || []).find(sc => sc.name === subclassName);
    const shortName = scEntry?.shortName || subclassName;

    let results = details.subclassFeatures
      .filter(f => f.level === level &&
        (f.subclassShortName === shortName || f.subclassShortName === subclassName));

    // Fallback: try case-insensitive match on shortName or full name
    if (!results.length) {
      const lowerShort = shortName.toLowerCase();
      const lowerFull = subclassName.toLowerCase();
      results = details.subclassFeatures
        .filter(f => f.level === level &&
          (f.subclassShortName?.toLowerCase() === lowerShort ||
           f.subclassShortName?.toLowerCase() === lowerFull));
    }

    // Fallback: try to match by extracting shortName from the full name
    // e.g. "Path of the Berserker" → "Berserker", "College of Lore" → "Lore"
    if (!results.length && !scEntry) {
      const extracted = subclassName.replace(/^(Path of the |Path of |College of |Circle of the |Circle of |School of |Order of the |Order of |Way of the |Way of |Oath of the |Oath of |Domain of the |Domain of |Pact of the |The )/, '');
      if (extracted !== subclassName) {
        results = details.subclassFeatures
          .filter(f => f.level === level && f.subclassShortName === extracted);
      }
    }

    // Only warn if this level actually has subclass feature entries for *some* subclass
    // (avoids noisy warnings for levels like 2, 4, 5 that have no subclass features at all)
    if (!results.length && details.subclassFeatures.some(f => f.level === level)) {
      console.warn(`[LevelUp] No subclass features matched for "${subclassName}" (shortName="${shortName}") at level ${level}. unique shortNames:`, [...new Set(details.subclassFeatures.map(f => f.subclassShortName))]);
    }

    return results.map(f => ({
      name: f.name,
      text: typeof entriesToHtml === 'function' ? entriesToHtml(f.entries) : (typeof entriesToText === 'function' ? entriesToText(f.entries) : ''),
      _isHtml: typeof entriesToHtml === 'function',
    }));
  },

  // Get all subclass features at a level (tries UA then standard)
  _getSubclassFeaturesAtLevel(subclassName, className, level) {
    if (!subclassName) return [];
    const ua = this._getUASubclassFeaturesByLevel(subclassName, className, level);
    if (ua.length) return ua;
    return this._getStandardSubclassFeaturesByLevel(subclassName, className, level);
  },

  // Sum of all pending level deltas across every class tab (active + all visited tabs in _statsByClass).
  _getPendingTotalLevel() {
    const saved       = (typeof Multiclass !== 'undefined') ? Multiclass.getTotalLevel() : this._startLevel;
    const activeClass = this._getActiveClass();
    let delta = this._newLevel - this._getClassCurrentLevel(activeClass);
    for (const [cls, state] of Object.entries(this._statsByClass)) {
      if (cls === activeClass) continue;
      delta += state.newLevel - this._getClassCurrentLevel(cls);
    }
    return Math.min(20, saved + delta);
  },

  // ---- Full modal rebuild ----
  _buildModal() {
    const body = document.getElementById('levelup-body');
    body.innerHTML = '';
    const cl        = this._startLevel;
    const nl        = this._newLevel;
    const className = this._getActiveClass();
    const maxLvl    = this._getMaxLevelForClass(className);
    const isDown    = nl < cl;
    const isSame    = nl === cl;

    // Update title bar with pending total character level
    const totalLvlEl = document.getElementById('levelup-total-level');
    if (totalLvlEl) totalLvlEl.textContent = `Character Level ${this._getPendingTotalLevel()}`;

    // Render tab bar into the modal header slot
    const tabsSlot = document.getElementById('levelup-tabs');
    if (tabsSlot) {
      tabsSlot.innerHTML = this._buildTabsHTML();
      this._bindTabEvents();
    }

    // Level picker
    body.insertAdjacentHTML('beforeend', `
      <div class="lu-section lu-level-picker">
        <div class="lu-section-title">Target Level</div>
        <div class="lu-level-row">
          <button class="lu-level-btn" id="lu-lvl-dec" ${nl <= 1 ? 'disabled' : ''}>−</button>
          <div class="lu-level-value" id="lu-level-val">${nl}</div>
          <button class="lu-level-btn" id="lu-lvl-inc" ${nl >= maxLvl ? 'disabled' : ''}>+</button>
          <div class="lu-level-note" id="lu-level-note">${this._levelNote(cl, nl)}</div>
        </div>
      </div>`);

    body.querySelector('#lu-lvl-dec').addEventListener('click', () => this._decLevel());
    body.querySelector('#lu-lvl-inc').addEventListener('click', () => this._incLevel());

    if (isSame) return;

    if (!isDown) {
      // Feature / subclass / ASI sections per level
      body.insertAdjacentHTML('beforeend', `<div id="lu-levels-container"></div>`);
      for (let lvl = cl + 1; lvl <= nl; lvl++) {
        this._appendLevelSection(lvl);
      }
      // Single shared HP section at the bottom
      body.insertAdjacentHTML('beforeend', `<div id="lu-hp-section-wrapper"></div>`);
      this._renderHpSection();
    } else {
      this._renderLevelDownSection(body);
    }
  },

  _levelNote(cl, nl) {
    if (nl < cl) return `<span style="color:var(--red)">⚠ Reducing from ${cl}</span>`;
    if (nl === cl) return `<span style="color:var(--ink-faint)">Same as current</span>`;
    return `<span style="color:var(--ink-faint)">Current: ${cl}</span>`;
  },

  _updatePickerUI() {
    const cl        = this._startLevel, nl = this._newLevel;
    const className = this._getActiveClass();
    const maxLvl    = this._getMaxLevelForClass(className);
    document.getElementById('lu-level-val').textContent = nl;
    document.getElementById('lu-lvl-dec').disabled = nl <= 1;
    document.getElementById('lu-lvl-inc').disabled = nl >= maxLvl;
    document.getElementById('lu-level-note').innerHTML = this._levelNote(cl, nl);
    const totalLvlEl = document.getElementById('levelup-total-level');
    if (totalLvlEl) totalLvlEl.textContent = `Character Level ${this._getPendingTotalLevel()}`;
    const addBtn = document.getElementById('lu-tab-add');
    if (addBtn) addBtn.disabled = this._getPendingTotalLevel() >= 20;
  },

  _incLevel() {
    const maxLvl = this._getMaxLevelForClass(this._getActiveClass());
    if (this._newLevel >= maxLvl) return;
    const cl = this._startLevel;
    this._newLevel++;
    this._updatePickerUI();

    if (this._newLevel > cl) {
      let container = document.getElementById('lu-levels-container');
      if (!container) {
        this._buildModal(); return;
      }
      this._appendLevelSection(this._newLevel);
      // If a subclass was chosen during this session, also update the consolidated desc
      this._refreshSubclassDesc();
      this._updateHpSection();
    } else {
      this._buildModal();
    }
  },

  _decLevel() {
    if (this._newLevel <= 1) return;
    const cl = this._startLevel;
    const removingLevel = this._newLevel;

    if (removingLevel > cl) {
      const section = document.getElementById(`lu-level-section-${removingLevel}`);
      if (section) section.remove();
      delete this._pending[removingLevel];
      // Trim any extra rolls
      const needed = this._numLevels() - 1; // numLevels after decrement
      if (this._hp.rolls.length > needed) this._hp.rolls = this._hp.rolls.slice(0, needed);
    }

    this._newLevel--;
    this._updatePickerUI();

    if (this._newLevel <= cl) {
      this._buildModal();
    } else {
      this._refreshSubclassDesc();
      this._updateHpSection();
    }
  },

  // ---- Per-level features / subclass / ASI (no HP) ----
  _appendLevelSection(level) {
    const container = document.getElementById('lu-levels-container');
    if (!container) return;

    const className = this._getActiveClass();
    const classInfo = className ? getClassInfo(className) : null;
    const features = className ? getClassFeaturesByLevel(className) : {};
    const featuresAtLevel = features[level] || [];

    if (!this._pending[level]) this._pending[level] = {};

    const subclassLevel = this.SUBCLASS_LEVELS[className] || 3;
    const storedSubclass = (Sheet.lv(this._getActiveSubclassKey(), '') || '').trim();
    // Also check pending subclass choice (user may have picked one during this session)
    const pendingSubclass = this._pending[subclassLevel]?.subclass || '';
    const existingSubclass = pendingSubclass || storedSubclass;
    // Always show subclass picker at the subclass level (even if already chosen)
    const showsSubclass = level === subclassLevel && classInfo?.subclasses?.length > 0;
    const needsAsi = this._isAsiLevel(level, className);
    const needsExpertise = this._isExpertiseLevel(level, className);

    // Subclass features for currently selected subclass at this level
    const subclassFeatures = existingSubclass
      ? this._getSubclassFeaturesAtLevel(existingSubclass, className, level)
      : [];

    let html = `<div class="lu-level-section" id="lu-level-section-${level}">`;
    html += `<div class="lu-level-section-header">Level ${level}</div>`;

    // Class features — hide generic "Subclass Feature" placeholders when we have real data
    // or replace them with a hint when no subclass is chosen yet
    const hasSubclassPlaceholder = featuresAtLevel.some(f => /subclass feature/i.test(f.name));
    let filteredClassFeatures;
    if (subclassFeatures.length) {
      // We have real subclass features — remove generic placeholders
      filteredClassFeatures = featuresAtLevel.filter(f => !/subclass feature/i.test(f.name));
    } else if (hasSubclassPlaceholder && !existingSubclass) {
      // No subclass chosen yet — replace placeholder with a hint
      filteredClassFeatures = featuresAtLevel.map(f => {
        if (/subclass feature/i.test(f.name)) {
          return { name: f.name, text: `Choose a subclass at Level ${subclassLevel} to see details.` };
        }
        return f;
      });
    } else {
      filteredClassFeatures = featuresAtLevel;
    }

    const _hl = typeof _highlightSpellKeywords === 'function' ? _highlightSpellKeywords : t => t;

    if (filteredClassFeatures.length) {
      this._pending[level].optionalFeatures ??= [];
      const enabledOpt = this._pending[level].optionalFeatures;
      const featureHtml = filteredClassFeatures.map(f => {
        const body = f.html || f.text || '';
        // Optional class-feature variants (e.g. Steady Aim) are opt-in toggles, off by default.
        if (f.isVariant) {
          const on = enabledOpt.includes(f.name);
          return `
        <li class="lu-optional-feature">
          <label class="lu-opt-toggle">
            <input type="checkbox" class="lu-opt-feat-check" data-feat="${f.name}" ${on ? 'checked' : ''}>
            <span class="lu-feature-name">${f.name} <span class="lu-opt-badge">optional</span></span>
          </label>
          ${body ? `<div class="lu-feature-desc lu-feature-desc--html">${body}</div>` : ''}
        </li>`;
        }
        return `
        <li>
          <div class="lu-feature-name">${f.name}</div>
          ${body ? `<div class="lu-feature-desc lu-feature-desc--html">${body}</div>` : ''}
        </li>`;
      }).join('');
      html += `
        <div class="lu-section">
          <ul class="lu-features-list">${featureHtml}</ul>
        </div>`;
    }

    // Subclass features at this level
    if (subclassFeatures.length) {
      const scFeatHtml = subclassFeatures.map(f => {
        const body = f._isHtml ? f.text : (f.html || f.text || '');
        return `
        <li>
          <div class="lu-feature-name">${f.name}</div>
          ${body ? `<div class="lu-feature-desc lu-feature-desc--html">${body}</div>` : ''}
        </li>`;
      }).join('');
      html += `
        <div class="lu-section lu-subclass-features-section" id="lu-sc-feat-section-${level}">
          <div class="lu-section-title">${existingSubclass} Features</div>
          <ul class="lu-features-list">${scFeatHtml}</ul>
        </div>`;
    }

    // Subclass picker (always shown at subclass level)
    if (showsSubclass) {
      const globalUA = typeof isUAEnabled === 'function' ? isUAEnabled() : true;
      html += `
        <div class="lu-section" id="lu-subclass-section-${level}">
          <div class="lu-subclass-title-row">
            <div class="lu-section-title" style="margin:0">Choose Your Subclass${existingSubclass ? ' <span style="font-size:0.8rem;color:var(--ink-faint)">(currently: ' + existingSubclass + ')</span>' : ''}</div>
            <button type="button" class="lu-ua-toggle-btn${globalUA ? ' active' : ''}" id="lu-ua-toggle-${level}"
              title="${globalUA ? 'UA subclasses shown — click to hide' : 'Click to show Unearthed Arcana subclasses'}">
              UA
            </button>
          </div>
          <select id="lu-subclass-select-${level}" class="lu-subclass-select">
            <option value="">— Select a subclass —</option>
          </select>
          <div id="lu-subclass-desc-${level}" class="lu-subclass-desc"></div>
        </div>`;
      // Pre-fill pending with existing subclass so validation doesn't block
      if (existingSubclass) this._pending[level].subclass = existingSubclass;
    }

    // ASI section — 2 options: Ability Score Improvement or Take a Feat
    if (needsAsi) {
      this._pending[level].asi ??= { type: null };
      const ua      = typeof isUAEnabled  === 'function' ? isUAEnabled()  : true;
      const show24f = typeof is2024Enabled === 'function' ? is2024Enabled() : true;
      const show14f = typeof is2014Enabled === 'function' ? is2014Enabled() : false;
      // All feats are available at ASI levels in 2014 rules (exclude only Fighting Styles)
      const featOptions = DndData.feats
        .filter(f => {
          if (f.category === 'FS') return false; // Fighting Styles are separate
          // UA2024 feats require both UA and 2024 toggles on
          if (f.source === 'UA2024') return ua && show24f;
          // Other 2024-edition feats (XPHB etc.)
          if (typeof is2024Source === 'function' && is2024Source(f.source)) return show24f;
          // Everything else is 2014-era (including old UA like UAFeats, UAGrappler…)
          return show14f;
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      const featDatalist = featOptions.map(f => `<option value="${f.name} — ${f._src || ''}">`).join('');

      html += `
        <div class="lu-section" id="lu-asi-section-${level}">
          <div class="lu-section-title">Ability Score Improvement</div>
          <div class="lu-asi-options">
            <label class="lu-asi-choice">
              <input type="radio" name="lu-asi-type-${level}" value="asi">
              <div class="lu-asi-label">Ability Score Improvement <span style="color:var(--ink-faint);font-size:0.85rem">(+2 points to spend)</span></div>
            </label>
            <label class="lu-asi-choice">
              <input type="radio" name="lu-asi-type-${level}" value="feat">
              <div class="lu-asi-label">Take a Feat</div>
            </label>
          </div>

          <div id="lu-asi-points-${level}" style="display:none; margin-top:0.75rem;">
            <div class="lu-asi-point-bar">
              <span class="lu-asi-point-label">Points to spend</span>
              <span class="lu-asi-point-pips" id="lu-asi-pts-left-${level}">
                <span class="lu-pip lu-pip--full"></span><span class="lu-pip lu-pip--full"></span>
              </span>
              <span class="lu-asi-point-hint">max +2 to any one ability</span>
            </div>
            <div class="lu-ab-card-grid">
              ${Sheet.ABILITIES.map(ab => `
                <div class="lu-ab-card" id="lu-ab-card-${level}-${ab}">
                  <div class="lu-ab-card-label">${ab.toUpperCase()}</div>
                  <button type="button" class="lu-ab-stepper-btn" data-ab="${ab}" data-dir="1" aria-label="Increase ${ab}">+</button>
                  <span class="lu-ab-stepper-val" id="lu-ab-val-${level}-${ab}">${this._getPendingScore(ab, level)}</span>
                  <button type="button" class="lu-ab-stepper-btn" data-ab="${ab}" data-dir="-1" aria-label="Decrease ${ab}">−</button>
                  <div class="lu-ab-card-delta" id="lu-ab-delta-${level}-${ab}"></div>
                </div>`).join('')}
            </div>
          </div>

          <div id="lu-asi-feat-${level}" style="display:none; margin-top:0.75rem;">
            <input class="lu-feat-search" id="lu-feat-input-${level}" list="lu-feat-datalist-${level}"
              placeholder="Search feats…" autocomplete="off">
            <datalist id="lu-feat-datalist-${level}">${featDatalist}</datalist>
            <div id="lu-feat-prereq-${level}" class="lu-feat-prereq" style="display:none;"></div>
            <div id="lu-feat-desc-${level}" class="lu-feat-desc" style="display:none;"></div>
            <div id="lu-feat-ability-panel-${level}" style="display:none; margin-top:0.85rem;">
              <div class="lu-feat-ability-header">This feat grants <strong>+1</strong> to one ability score:</div>
              <div class="lu-feat-ab-cards" id="lu-feat-ability-grid-${level}"></div>
            </div>
            <div id="lu-feat-spell-panel-${level}" style="display:none; margin-top:0.85rem;"></div>
            <div id="lu-feat-psionic-panel-${level}" style="display:none; margin-top:0.85rem;"></div>
            <div id="lu-feat-metamagic-panel-${level}" style="display:none; margin-top:0.85rem;"></div>
          </div>
        </div>`;
    }

    // Expertise section (e.g. Rogue level 6, Bard level 2, Wizard level 2 Scholar)
    if (needsExpertise) {
      const expCount = this._expertiseCount(className);
      const expFilter = this._expertiseSkillFilter(className);
      const proficientSkills = Sheet.SKILLS.filter(s => Sheet.lv(`skillProf_${s.key}`, false));
      const alreadyExpert = Sheet.SKILLS
        .filter(s => Sheet.lv(`skillExpert_${s.key}`, false))
        .map(s => s.key);
      let eligible = proficientSkills.filter(s => !alreadyExpert.includes(s.key));
      if (expFilter) eligible = eligible.filter(s => expFilter.includes(s.key));
      const isScholar = className === 'Wizard';
      const sectionTitle = isScholar ? 'Scholar — Choose 1 Skill' : `Expertise — Choose ${expCount} Skills`;
      const sectionDesc = isScholar
        ? 'Choose one of your proficient skills from the Scholar list (Arcana, History, Investigation, Medicine, Nature, or Religion) to gain Expertise in.'
        : `Select ${expCount} skills you're proficient in to gain Expertise (double proficiency bonus).`;

      html += `
        <div class="lu-section" id="lu-expertise-section-${level}">
          <div class="lu-section-title">${sectionTitle}</div>
          <div style="font-size:0.85rem;color:var(--ink-faint);margin-bottom:0.5rem;">${sectionDesc}</div>
          <div class="lu-expertise-grid">
            ${eligible.length ? eligible.map(s => `
              <label class="lu-expertise-choice">
                <input type="checkbox" class="lu-expertise-cb" data-skill="${s.key}" value="${s.key}">
                ${s.label}
              </label>`).join('') : '<span style="color:var(--ink-faint)">No eligible skills found.</span>'}
          </div>
          <div class="lu-points-left" id="lu-expertise-msg-${level}">Select ${expCount} skill${expCount > 1 ? 's' : ''} (<span id="lu-expertise-left-${level}">${expCount}</span> remaining)</div>
        </div>`;
      this._pending[level].expertise ??= [];
    }

    // Spellbook spell selection (Wizard: gain 2 new spells per level)
    const spellbookPerLevel = classInfo?.spellbookSpellsPerLevel || 0;
    const hasNewSpellbookSlots = spellbookPerLevel > 0 && level > 1;
    if (hasNewSpellbookSlots) {
      const maxSpellLevel = typeof getMaxSpellLevel === 'function' ? getMaxSpellLevel(className, level) : 1;
      const prevMaxSpellLevel = typeof getMaxSpellLevel === 'function' ? getMaxSpellLevel(className, level - 1) : 1;
      this._pending[level].newSpells ??= [];
      // Build spell level tabs
      const tabsHtml = Array.from({ length: maxSpellLevel }, (_, i) => {
        const sl = i + 1;
        const isNew = sl > prevMaxSpellLevel;
        const isDefault = sl === maxSpellLevel;
        return `<button class="lu-spell-tab${isDefault ? ' active' : ''}" data-splvl="${sl}">${sl === 1 ? '1st' : sl === 2 ? '2nd' : sl === 3 ? '3rd' : sl + 'th'}${isNew ? ' ✦' : ''}</button>`;
      }).join('');
      html += `
        <div class="lu-section" id="lu-spellbook-section-${level}">
          <div class="lu-section-title">Spellbook — Add ${spellbookPerLevel} New Spell${spellbookPerLevel > 1 ? 's' : ''}</div>
          <div style="font-size:0.85rem;color:var(--ink-faint);margin-bottom:0.5rem;">
            Choose ${spellbookPerLevel} ${className} spell${spellbookPerLevel > 1 ? 's' : ''} to add to your spellbook (up to level ${maxSpellLevel}).
          </div>
          <div class="lu-spell-tabs" id="lu-spell-tabs-${level}">${tabsHtml}</div>
          <input type="text" class="lu-spell-search wiz-search wiz-search-sm" id="lu-spell-search-${level}" placeholder="Search spells..." autocomplete="off" style="margin-bottom:6px">
          <div class="lu-spellbook-list" id="lu-spellbook-list-${level}" style="max-height:260px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius);"></div>
          <div class="lu-points-left" id="lu-spell-msg-${level}">Select ${spellbookPerLevel} spell${spellbookPerLevel > 1 ? 's' : ''} (<span id="lu-spell-left-${level}">${spellbookPerLevel}</span> remaining)</div>
        </div>`;
    }

    // Cantrip gain (e.g., Wizard gains a cantrip at levels 4 and 10)
    const cantripProg = classInfo?.cantripProgression;
    const prevCantrips = cantripProg ? (cantripProg[level - 2] ?? 0) : 0;
    const newCantrips = cantripProg ? (cantripProg[level - 1] ?? 0) : 0;
    const cantripGain = newCantrips - prevCantrips;
    if (cantripGain > 0 && level > 1) {
      this._pending[level].newCantrips ??= [];
      html += `
        <div class="lu-section" id="lu-cantrip-section-${level}">
          <div class="lu-section-title">New Cantrip${cantripGain > 1 ? 's' : ''}</div>
          <div style="font-size:0.85rem;color:var(--ink-faint);margin-bottom:0.5rem;">
            You learn ${cantripGain} new ${className} cantrip${cantripGain > 1 ? 's' : ''}.
          </div>
          <input type="text" class="lu-cantrip-search wiz-search wiz-search-sm" id="lu-cantrip-search-${level}" placeholder="Search cantrips..." autocomplete="off" style="margin-bottom:6px">
          <div class="lu-cantrip-list" id="lu-cantrip-list-${level}" style="max-height:160px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius);"></div>
          <div class="lu-points-left" id="lu-cantrip-msg-${level}">Select ${cantripGain} cantrip${cantripGain > 1 ? 's' : ''} (<span id="lu-cantrip-left-${level}">${cantripGain}</span> remaining)</div>
        </div>`;
    }

    // Metamagic (Sorcerer) — gain at levels 2/10/17; replace 1 every level from 2+
    const MM_TOTALS = { 2: 2, 10: 4, 17: 6 };
    const mmGain = (className === 'Sorcerer' && MM_TOTALS[level] != null)
      ? MM_TOTALS[level] - (MM_TOTALS[level - 1] ?? (level > 2 ? 2 : 0))
      : 0;
    const mmGainFixed = (className === 'Sorcerer' && level === 2) ? 2
      : (className === 'Sorcerer' && (level === 10 || level === 17)) ? 2 : 0;
    const mmSwapAllowed = className === 'Sorcerer' && level > 2;
    if (mmGainFixed > 0 || mmSwapAllowed) {
      this._pending[level].newMetamagic ??= [];
      this._pending[level].mmSwapOut ??= null;
      this._pending[level].mmSwapIn  ??= null;
      const mmOptions = ClassResources?.METAMAGIC_OPTIONS || [];
      const allMMHtml = mmOptions.map(o => `<option value="${o.name}">${o.name} (${o.cost} SP)</option>`).join('');
      if (mmGainFixed > 0) {
        html += `
        <div class="lu-section" id="lu-metamagic-section-${level}">
          <div class="lu-section-title">Metamagic — Choose ${mmGainFixed}</div>
          <div style="font-size:0.85rem;color:var(--ink-faint);margin-bottom:0.5rem;">
            Choose ${mmGainFixed} Metamagic option${mmGainFixed > 1 ? 's' : ''} from the list below.
          </div>
          <div id="lu-mm-pick-list-${level}"></div>
          <div class="lu-points-left" id="lu-mm-msg-${level}">Select ${mmGainFixed} option${mmGainFixed > 1 ? 's' : ''} (<span id="lu-mm-left-${level}">${mmGainFixed}</span> remaining)</div>
        </div>`;
      }
      if (mmSwapAllowed) {
        html += `
        <div class="lu-section" id="lu-mm-swap-section-${level}">
          <div class="lu-section-title">Metamagic Swap <span style="font-size:0.8rem;color:var(--ink-faint)">(optional)</span></div>
          <div style="font-size:0.85rem;color:var(--ink-faint);margin-bottom:0.5rem;">
            You may replace one known Metamagic option with a different one.
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px;">
            <label style="font-size:0.85rem;">Replace:</label>
            <select id="lu-mm-swap-out-${level}" class="lu-subclass-select" style="flex:1;min-width:160px;">
              <option value="">— none —</option>
            </select>
          </div>
          <div id="lu-mm-swap-in-section-${level}" style="display:none;margin-top:4px;">
            <div style="font-size:0.85rem;color:var(--ink-faint);margin-bottom:4px;">Choose a replacement:</div>
            <div id="lu-mm-swap-in-list-${level}"></div>
            <div id="lu-mm-swap-chosen-${level}" style="font-size:0.85rem;margin-top:4px;color:var(--ink-faint);">No replacement selected.</div>
          </div>
        </div>`;
      }
    }

    // Prepared/known spells: learn new spells + optional swap (Bard, Ranger, Sorcerer, Warlock, etc.)
    // Prefer preparedSpellsProgression; fall back to spellsKnownProgression (Sorcerer, Warlock)
    const prepProg = classInfo?.preparedSpellsProgression || classInfo?.spellsKnownProgression;
    const isKnownSpellsCaster = !classInfo?.preparedSpellsProgression && !!classInfo?.spellsKnownProgression;
    const prevPrepMax = prepProg ? (prepProg[level - 2] ?? 0) : 0;
    const newPrepMax = prepProg ? (prepProg[level - 1] ?? 0) : 0;
    const prepGain = level > 1 ? Math.max(0, newPrepMax - prevPrepMax) : 0;
    const hasPreparedGain = prepProg && level > 1 && !classInfo?.spellbookSpellsPerLevel;
    if (hasPreparedGain) {
      this._pending[level].newPreparedSpells ??= [];
      this._pending[level].swapOut ??= null;
      this._pending[level].swapIn ??= null;
      const maxSpellLevel = typeof getMaxSpellLevel === 'function' ? getMaxSpellLevel(className, level) : 1;
      const tabsHtml = Array.from({ length: maxSpellLevel }, (_, i) => {
        const sl = i + 1;
        return `<button class="lu-spell-tab${sl === 1 ? ' active' : ''}" data-splvl="${sl}">${sl === 1 ? '1st' : sl === 2 ? '2nd' : sl === 3 ? '3rd' : sl + 'th'}</button>`;
      }).join('');
      if (prepGain > 0) {
        const _spellSectionTitle = isKnownSpellsCaster ? `Known Spells (${prevPrepMax} → ${newPrepMax})` : `Prepared Spells (${prevPrepMax} → ${newPrepMax})`;
        const _spellSectionVerb = isKnownSpellsCaster ? 'learn' : 'prepare';
        html += `
        <div class="lu-section" id="lu-prepared-section-${level}">
          <div class="lu-section-title">${_spellSectionTitle}</div>
          <div style="font-size:0.85rem;color:var(--ink-faint);margin-bottom:0.5rem;">
            Choose ${prepGain} new ${className} spell${prepGain > 1 ? 's' : ''} to ${_spellSectionVerb} (up to level ${maxSpellLevel}).
          </div>
          <div class="lu-spell-tabs" id="lu-prep-tabs-${level}">${tabsHtml}</div>
          <input type="text" class="lu-spell-search wiz-search wiz-search-sm" id="lu-prep-search-${level}" placeholder="Search spells..." autocomplete="off" style="margin-bottom:6px">
          <div class="lu-spellbook-list" id="lu-prep-list-${level}" style="max-height:260px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius);"></div>
          <div class="lu-points-left" id="lu-prep-msg-${level}">Select ${prepGain} spell${prepGain > 1 ? 's' : ''} (<span id="lu-prep-left-${level}">${prepGain}</span> remaining)</div>
        </div>`;
      }
      const _swapTitle = isKnownSpellsCaster ? 'Known Spell Swap' : 'Spell Swap';
      html += `
        <div class="lu-section" id="lu-swap-section-${level}">
          <div class="lu-section-title">${_swapTitle} <span style="font-size:0.8rem;color:var(--ink-faint)">(optional)</span></div>
          <div style="font-size:0.85rem;color:var(--ink-faint);margin-bottom:0.5rem;">
            You may exchange one ${isKnownSpellsCaster ? 'known' : ''} spell for a different ${className} spell.
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px;">
            <label style="font-size:0.85rem;">Replace:</label>
            <select id="lu-swap-out-${level}" class="lu-subclass-select" style="flex:1;min-width:140px;">
              <option value="">— none —</option>
            </select>
          </div>
          <div id="lu-swap-in-section-${level}" style="display:none;margin-top:4px;">
            <div style="font-size:0.85rem;color:var(--ink-faint);margin-bottom:4px;">Choose a replacement spell:</div>
            <div class="lu-spell-tabs" id="lu-swap-tabs-${level}"></div>
            <input type="text" class="lu-spell-search wiz-search wiz-search-sm" id="lu-swap-search-${level}" placeholder="Search spells..." autocomplete="off" style="margin-bottom:6px">
            <div class="lu-spellbook-list" id="lu-swap-list-${level}" style="max-height:220px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius);"></div>
            <div id="lu-swap-chosen-${level}" style="font-size:0.85rem;margin-top:4px;color:var(--ink-faint);">No replacement selected.</div>
          </div>
        </div>`;
    }

    // Cantrip swap (optional — Sorcerer, Bard, Warlock, Wizard)
    if (classInfo?.cantripSwapAllowed && level > 1) {
      this._pending[level].cantripSwapOut ??= null;
      this._pending[level].cantripSwapIn  ??= null;
      html += `
        <div class="lu-section" id="lu-cantrip-swap-section-${level}">
          <div class="lu-section-title">Cantrip Swap <span style="font-size:0.8rem;color:var(--ink-faint)">(optional)</span></div>
          <div style="font-size:0.85rem;color:var(--ink-faint);margin-bottom:0.5rem;">
            You may replace one of your ${className} cantrips with a different ${className} cantrip.
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px;">
            <label style="font-size:0.85rem;">Replace:</label>
            <select id="lu-cantrip-swap-out-${level}" class="lu-subclass-select" style="flex:1;min-width:140px;">
              <option value="">— none —</option>
            </select>
          </div>
          <div id="lu-cantrip-swap-in-section-${level}" style="display:none;margin-top:4px;">
            <div style="font-size:0.85rem;color:var(--ink-faint);margin-bottom:4px;">Choose a replacement cantrip:</div>
            <input type="text" class="lu-cantrip-search wiz-search wiz-search-sm" id="lu-cantrip-swap-search-${level}" placeholder="Search cantrips..." autocomplete="off" style="margin-bottom:6px">
            <div class="lu-cantrip-list" id="lu-cantrip-swap-list-${level}" style="max-height:180px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius);"></div>
            <div id="lu-cantrip-swap-chosen-${level}" style="font-size:0.85rem;margin-top:4px;color:var(--ink-faint);">No replacement selected.</div>
          </div>
        </div>`;
    }

    html += `</div>`;
    container.insertAdjacentHTML('beforeend', html);

    const sectionEl = document.getElementById(`lu-level-section-${level}`);
    if (showsSubclass) this._bindSubclassForLevel(sectionEl, level, existingSubclass);
    if (needsAsi)      this._bindAsiLogicForLevel(sectionEl, level);
    if (needsExpertise) this._bindExpertiseForLevel(sectionEl, level);
    // Bind prepared spells picker
    if (hasPreparedGain) {
      this._bindPreparedSpellsForLevel(sectionEl, level, className, classInfo, prepGain);
    }
    // Inject Additional Fighting Style picker if subclass grants one at this level
    this._injectFightingStylePicker(sectionEl, level, className, existingSubclass);
    // Bind opt-in toggles for optional class-feature variants (e.g. Steady Aim)
    this._bindOptionalFeaturesForLevel(sectionEl, level);
    // Inject base (non-subclass) Fighting Style picker (e.g. Ranger level 2)
    this._injectBaseFightingStylePicker(sectionEl, level, className);
    // Inject Ranger Favored Enemy / Favored Terrain pickers
    this._injectFavoredEnemyPicker(sectionEl, level, className);
    this._injectFavoredTerrainPicker(sectionEl, level, className);
    // Bind spellbook spell selection
    if (hasNewSpellbookSlots) {
      this._bindSpellbookForLevel(sectionEl, level, className, classInfo);
    }
    // Bind cantrip gain selection
    if (cantripGain > 0 && level > 1) {
      this._bindCantripGainForLevel(sectionEl, level, className, cantripGain);
    }
    // Bind Metamagic picks + swap
    if (className === 'Sorcerer' && level >= 2) {
      this._bindMetamagicForLevel(sectionEl, level);
    }
    // Bind cantrip swap (optional)
    if (classInfo?.cantripSwapAllowed && level > 1) {
      this._bindCantripSwapForLevel(sectionEl, level, className);
    }
    // Inject subclass spell picks (e.g. Illusion Savant) and conditional cantrip grants
    this._injectSubclassSpellPicksSections(sectionEl, level, className, existingSubclass);
  },

  // ---- Spellbook spell selection for level-up ----
  _bindSpellbookForLevel(_sectionEl, level, className, classInfo) {
    const maxSpellLevel = typeof getMaxSpellLevel === 'function' ? getMaxSpellLevel(className, level) : 1;
    const maxPicks = classInfo?.spellbookSpellsPerLevel || 2;
    const allSpells = typeof getSpellsForClass === 'function' ? getSpellsForClass(className) : [];
    const ua = typeof isUAEnabled === 'function' ? isUAEnabled() : true;
    const show24 = typeof is2024Enabled === 'function' ? is2024Enabled() : true;
    const show14 = typeof is2014Enabled === 'function' ? is2014Enabled() : false;
    const eligible = allSpells.filter(s => {
      if (s.level < 1 || s.level > maxSpellLevel) return false;
      if (s.source === 'UA2024') return ua && show24;
      if (typeof is2024Source === 'function' && is2024Source(s.source)) return show24;
      return show14;
    }).sort((a, b) => a.name.localeCompare(b.name));

    const listEl = document.getElementById(`lu-spellbook-list-${level}`);
    const searchEl = document.getElementById(`lu-spell-search-${level}`);
    const tabsEl = document.getElementById(`lu-spell-tabs-${level}`);
    if (!listEl) return;

    // Default to highest spell level (new unlocked level gets priority)
    let activeTabLevel = maxSpellLevel;

    const currentSpells = new Set((Sheet.lv('charSpells', []) || []).map(s => s.name.toLowerCase()));
    const _scOverlapMap1 = this._mergeOverlapMaps(this._getSubclassOverlapMap(className), this._getRacialOverlapMap());

    const renderList = (filter) => {
      listEl.innerHTML = '';
      const q = (filter || '').toLowerCase();
      const _curSc1 = this._getEffectiveSubclass(level);
      const filtered = eligible.filter(s =>
        s.level === activeTabLevel && (!q || s.name.toLowerCase().includes(q))
      );
      filtered.forEach(spell => {
        const alreadyKnown = currentSpells.has(spell.name.toLowerCase());
        const isSelected = (this._pending[level].newSpells || []).includes(spell.name);
        const atMax = !isSelected && (this._pending[level].newSpells || []).length >= maxPicks;
        const row = document.createElement('label');
        row.className = 'wiz-spell-row' + (isSelected ? ' selected' : '') + (atMax || alreadyKnown ? ' disabled' : '');
        if (atMax || alreadyKnown) row.style.opacity = '0.45';
        const warnBadge1 = alreadyKnown ? '' : this._subclassWarnBadge(_scOverlapMap1, spell.name, _curSc1);
        row.innerHTML = `
          <span class="wiz-spell-col-check"><input type="checkbox" ${isSelected ? 'checked' : ''} ${atMax || alreadyKnown ? 'disabled' : ''}></span>
          <span class="wiz-spell-col-name"><span class="wiz-spell-col-name-text">${spell.name}</span>${spell.meta?.ritual ? ' <span class="spell-badge spell-badge-ritual" title="Ritual">R</span>' : ''}${warnBadge1}${alreadyKnown ? ' <small>(known)</small>' : ''}</span>
          <span class="wiz-spell-col-school">${spell._schoolName || ''}</span>
          <span class="wiz-spell-col-cast">${spell._castTime || ''}</span>
          <span class="wiz-spell-col-range">${spell._rangeStr || ''}</span>
          <span class="wiz-spell-col-comp">${spell._componentsStr || ''}</span>
          <span class="wiz-spell-col-dur">${spell._durationStr || ''}</span>`;
        _luAttachSpellTooltip(row, spell);
        _attachSubclassWarnTooltip(row);
        const cb = row.querySelector('input');
        cb.addEventListener('change', () => {
          if (!this._pending[level].newSpells) this._pending[level].newSpells = [];
          if (cb.checked) {
            if (this._pending[level].newSpells.length >= maxPicks) { cb.checked = false; return; }
            this._pending[level].newSpells.push(spell.name);
          } else {
            this._pending[level].newSpells = this._pending[level].newSpells.filter(n => n !== spell.name);
          }
          renderList(searchEl?.value || '');
          const leftEl = document.getElementById(`lu-spell-left-${level}`);
          if (leftEl) leftEl.textContent = maxPicks - this._pending[level].newSpells.length;
        });
        listEl.appendChild(row);
      });
    };

    // Bind tab clicks
    if (tabsEl) {
      tabsEl.querySelectorAll('.lu-spell-tab').forEach(tab => {
        tab.addEventListener('click', () => {
          activeTabLevel = parseInt(tab.dataset.splvl);
          tabsEl.querySelectorAll('.lu-spell-tab').forEach(t => t.classList.remove('active'));
          tab.classList.add('active');
          if (searchEl) searchEl.value = '';
          renderList('');
        });
      });
    }

    renderList('');
    searchEl?.addEventListener('input', () => renderList(searchEl.value));
  },

  // ---- Prepared spell gain + swap for level-up (Bard, Ranger, etc.) ----
  _bindPreparedSpellsForLevel(_sectionEl, level, className, classInfo, prepGain) {
    const maxSpellLevel = typeof getMaxSpellLevel === 'function' ? getMaxSpellLevel(className, level) : 1;
    let allSpells = typeof getSpellsForClass === 'function' ? getSpellsForClass(className) : [];

    // Magical Secrets: Bard level 10+ can pick from Cleric, Druid, and Wizard lists
    if (className === 'Bard' && level >= 10 && typeof getSpellsForClass === 'function') {
      const existingNames = new Set(allSpells.map(s => s.name.toLowerCase()));
      ['Cleric', 'Druid', 'Wizard'].forEach(cls => {
        getSpellsForClass(cls).forEach(s => {
          if (!existingNames.has(s.name.toLowerCase())) {
            existingNames.add(s.name.toLowerCase());
            allSpells.push(s);
          }
        });
      });
    }
    const ua = typeof isUAEnabled === 'function' ? isUAEnabled() : true;
    const show24 = typeof is2024Enabled === 'function' ? is2024Enabled() : true;
    const show14 = typeof is2014Enabled === 'function' ? is2014Enabled() : false;
    const eligible = allSpells.filter(s => {
      if (s.level < 1 || s.level > maxSpellLevel) return false;
      if (s.source === 'UA2024') return ua && show24;
      if (typeof is2024Source === 'function' && is2024Source(s.source)) return show24;
      return show14;
    }).sort((a, b) => a.name.localeCompare(b.name));

    const listEl = document.getElementById(`lu-prep-list-${level}`);
    const searchEl = document.getElementById(`lu-prep-search-${level}`);
    const tabsEl = document.getElementById(`lu-prep-tabs-${level}`);
    if (!listEl) return;

    let activeTabLevel = 1;
    const _baseSpells = new Set((Sheet.lv('charSpells', []) || []).filter(s => s.level > 0).map(s => s.name.toLowerCase()));

    // Build currentSpells dynamically to include subclass-granted spells.
    // Must be a function so it picks up the subclass after the user selects it.
    const getCurrentSpells = () => {
      const set = new Set(_baseSpells);
      const _pendingSubclass = (() => {
        for (const [lvl, p] of Object.entries(this._pending)) {
          if (parseInt(lvl) <= level && p.subclass) return p.subclass;
        }
        return Sheet.lv(this._getActiveSubclassKey(), '');
      })();
      if (_pendingSubclass) {
        const _scKey = `${className}:${_pendingSubclass}`;
        const _allScGrants = this.SUBCLASS_GRANTS[_scKey] || {};
        for (const [_grantLvl, _grantData] of Object.entries(_allScGrants)) {
          if (parseInt(_grantLvl) <= level) {
            (_grantData.spells || []).forEach(sp => { if (sp.level > 0) set.add(sp.name.toLowerCase()); });
          }
        }
      }
      // Include spells chosen at earlier pending levels
      for (const [lvl, p] of Object.entries(this._pending)) {
        if (parseInt(lvl) < level) {
          if (p.newPreparedSpells) p.newPreparedSpells.forEach(n => set.add(n.toLowerCase()));
          if (p.swapIn) set.add(p.swapIn.toLowerCase());
          if (p.swapOut) set.delete(p.swapOut.toLowerCase());
        }
      }
      return set;
    };

    // Collect spells chosen at other pending levels to prevent duplicates
    const _otherPendingSpells = () => {
      const set = new Set();
      for (const [lvl, p] of Object.entries(this._pending)) {
        if (parseInt(lvl) !== level && p.newPreparedSpells) {
          p.newPreparedSpells.forEach(n => set.add(n.toLowerCase()));
        }
      }
      return set;
    };
    const _scOverlapMap2 = this._mergeOverlapMaps(this._getSubclassOverlapMap(className), this._getRacialOverlapMap());

    const renderList = (filter) => {
      listEl.innerHTML = '';
      const q = (filter || '').toLowerCase();
      const _curSc2 = this._getEffectiveSubclass(level);
      const otherPending = _otherPendingSpells();
      const currentSpells = getCurrentSpells();
      const filtered = eligible.filter(s =>
        s.level === activeTabLevel && (!q || s.name.toLowerCase().includes(q))
      );
      filtered.forEach(spell => {
        const alreadyKnown = currentSpells.has(spell.name.toLowerCase()) || otherPending.has(spell.name.toLowerCase());
        const isSelected = (this._pending[level].newPreparedSpells || []).includes(spell.name);
        const atMax = prepGain > 0 && !isSelected && (this._pending[level].newPreparedSpells || []).length >= prepGain;
        const row = document.createElement('label');
        row.className = 'wiz-spell-row' + (isSelected ? ' selected' : '') + ((atMax || alreadyKnown) && !isSelected ? ' disabled' : '');
        if ((atMax || alreadyKnown) && !isSelected) row.style.opacity = '0.45';
        const warnBadge2 = alreadyKnown ? '' : this._subclassWarnBadge(_scOverlapMap2, spell.name, _curSc2);
        row.innerHTML = `
          <span class="wiz-spell-col-check"><input type="checkbox" ${isSelected ? 'checked' : ''} ${(atMax || alreadyKnown) && !isSelected ? 'disabled' : ''}></span>
          <span class="wiz-spell-col-name"><span class="wiz-spell-col-name-text">${spell.name}</span>${spell.meta?.ritual ? ' <span class="spell-badge spell-badge-ritual" title="Ritual">R</span>' : ''}${warnBadge2}${alreadyKnown ? ' <small>(known)</small>' : ''}</span>
          <span class="wiz-spell-col-school">${spell._schoolName || ''}</span>
          <span class="wiz-spell-col-cast">${spell._castTime || ''}</span>
          <span class="wiz-spell-col-range">${spell._rangeStr || ''}</span>
          <span class="wiz-spell-col-comp">${spell._componentsStr || ''}</span>
          <span class="wiz-spell-col-dur">${spell._durationStr || ''}</span>`;
        _luAttachSpellTooltip(row, spell);
        _attachSubclassWarnTooltip(row);
        const cb = row.querySelector('input');
        cb.addEventListener('change', () => {
          if (!this._pending[level].newPreparedSpells) this._pending[level].newPreparedSpells = [];
          if (cb.checked) {
            if (prepGain > 0 && this._pending[level].newPreparedSpells.length >= prepGain) { cb.checked = false; return; }
            this._pending[level].newPreparedSpells.push(spell.name);
          } else {
            this._pending[level].newPreparedSpells = this._pending[level].newPreparedSpells.filter(n => n !== spell.name);
          }
          this._rerenderAllPrepared();
          const leftEl = document.getElementById(`lu-prep-left-${level}`);
          if (leftEl) leftEl.textContent = prepGain - this._pending[level].newPreparedSpells.length;
        });
        listEl.appendChild(row);
      });
    };
    this._preparedRenderers.push(() => renderList(searchEl?.value || ''));

    if (tabsEl) {
      tabsEl.querySelectorAll('.lu-spell-tab').forEach(tab => {
        tab.addEventListener('click', () => {
          activeTabLevel = parseInt(tab.dataset.splvl);
          tabsEl.querySelectorAll('.lu-spell-tab').forEach(t => t.classList.remove('active'));
          tab.classList.add('active');
          if (searchEl) searchEl.value = '';
          renderList('');
        });
      });
    }
    renderList('');
    searchEl?.addEventListener('input', () => renderList(searchEl.value));

    // Spell swap
    const swapOutEl = document.getElementById(`lu-swap-out-${level}`);
    const swapInSection = document.getElementById(`lu-swap-in-section-${level}`);
    const swapTabsEl = document.getElementById(`lu-swap-tabs-${level}`);
    const swapSearchEl = document.getElementById(`lu-swap-search-${level}`);
    const swapListEl = document.getElementById(`lu-swap-list-${level}`);
    const swapChosenEl = document.getElementById(`lu-swap-chosen-${level}`);
    if (swapOutEl && swapInSection) {
      // Populate swap-out: all class-learned spells (level 1+) excluding always-prepared,
      // racial, feat-sourced, and class-auto-granted spells — prepared flag is irrelevant
      const swappableSpells = (Sheet.lv('charSpells', []) || []).filter(s =>
        s.level > 0 && !s.alwaysPrepared && !s.racial && !s.featSource && !s.classGranted && !s.subclass
      );
      // Include spells chosen/swapped at earlier pending levels
      for (const [lvl, p] of Object.entries(this._pending)) {
        if (parseInt(lvl) < level) {
          if (p.newPreparedSpells) {
            p.newPreparedSpells.forEach(name => {
              const spell = DndData.spells.find(s => s.name === name);
              if (spell && !swappableSpells.some(s => s.name === name)) {
                swappableSpells.push({ name, level: spell.level });
              }
            });
          }
          if (p.swapIn && !swappableSpells.some(s => s.name === p.swapIn)) {
            const spell = DndData.spells.find(s => s.name === p.swapIn);
            if (spell) swappableSpells.push({ name: p.swapIn, level: spell.level });
          }
          // Remove spells swapped out at earlier levels
          if (p.swapOut) {
            const idx = swappableSpells.findIndex(s => s.name === p.swapOut);
            if (idx !== -1) swappableSpells.splice(idx, 1);
          }
        }
      }
      swappableSpells.sort((a, b) => a.name.localeCompare(b.name)).forEach(s => {
        swapOutEl.insertAdjacentHTML('beforeend', `<option value="${s.name}">${s.name} (Lvl ${s.level})</option>`);
      });

      let swapActiveTab = 1;

      const renderSwapList = (filter) => {
        if (!swapListEl) return;
        swapListEl.innerHTML = '';
        const outName = swapOutEl.value;
        if (!outName) return;
        const knownSpells = new Set(getCurrentSpells());
        const q = (filter || '').toLowerCase();
        const _curScSwap = this._getEffectiveSubclass(level);
        eligible
          .filter(s => s.level === swapActiveTab && (!q || s.name.toLowerCase().includes(q)))
          .forEach(spell => {
            const alreadyKnown = knownSpells.has(spell.name.toLowerCase());
            const isSelected = this._pending[level].swapIn === spell.name;
            const row = document.createElement('label');
            row.className = 'wiz-spell-row' + (isSelected ? ' selected' : '') + (alreadyKnown ? ' disabled' : '');
            if (alreadyKnown) row.style.opacity = '0.45';
            const wb = alreadyKnown ? '' : this._subclassWarnBadge(_scOverlapMap2, spell.name, _curScSwap);
            row.innerHTML = `
              <span class="wiz-spell-col-check"><input type="radio" name="lu-swap-in-radio-${level}" ${isSelected ? 'checked' : ''} ${alreadyKnown ? 'disabled' : ''}></span>
              <span class="wiz-spell-col-name"><span class="wiz-spell-col-name-text">${spell.name}</span>${spell.meta?.ritual ? ' <span class="spell-badge spell-badge-ritual" title="Ritual">R</span>' : ''}${wb}${alreadyKnown ? ' <small>(known)</small>' : ''}</span>
              <span class="wiz-spell-col-school">${spell._schoolName || ''}</span>
              <span class="wiz-spell-col-cast">${spell._castTime || ''}</span>
              <span class="wiz-spell-col-range">${spell._rangeStr || ''}</span>
              <span class="wiz-spell-col-comp">${spell._componentsStr || ''}</span>
              <span class="wiz-spell-col-dur">${spell._durationStr || ''}</span>`;
            _luAttachSpellTooltip(row, spell);
            _attachSubclassWarnTooltip(row);
            if (!alreadyKnown) {
              row.addEventListener('click', () => {
                this._pending[level].swapIn = spell.name;
                if (swapChosenEl) swapChosenEl.innerHTML = `Replacing <strong>${outName}</strong> with <strong>${spell.name}</strong>`;
                renderSwapList(swapSearchEl?.value || '');
              });
            }
            swapListEl.appendChild(row);
          });
      };

      const showSwapInSection = () => {
        const outName = swapOutEl.value;
        if (!outName) {
          swapInSection.style.display = 'none';
          this._pending[level].swapOut = null;
          this._pending[level].swapIn = null;
          return;
        }
        this._pending[level].swapOut = outName;
        this._pending[level].swapIn = null;
        if (swapChosenEl) swapChosenEl.innerHTML = 'No replacement selected.';
        swapInSection.style.display = '';
        // Build tabs based on eligible spell levels
        const levelSet = [...new Set(eligible.map(s => s.level))].sort((a, b) => a - b);
        swapActiveTab = levelSet[0] || 1;
        if (swapTabsEl) {
          swapTabsEl.innerHTML = levelSet.map(sl => {
            const lbl = sl === 1 ? '1st' : sl === 2 ? '2nd' : sl === 3 ? '3rd' : sl + 'th';
            return `<button class="lu-spell-tab${sl === swapActiveTab ? ' active' : ''}" data-splvl="${sl}">${lbl}</button>`;
          }).join('');
          swapTabsEl.querySelectorAll('.lu-spell-tab').forEach(tab => {
            tab.addEventListener('click', () => {
              swapActiveTab = parseInt(tab.dataset.splvl);
              swapTabsEl.querySelectorAll('.lu-spell-tab').forEach(t => t.classList.remove('active'));
              tab.classList.add('active');
              if (swapSearchEl) swapSearchEl.value = '';
              renderSwapList('');
            });
          });
        }
        renderSwapList('');
      };

      swapOutEl.addEventListener('change', showSwapInSection);
      swapSearchEl?.addEventListener('input', () => renderSwapList(swapSearchEl.value));
    }
  },

  // Cross-level re-render registries
  _cantripRenderers: [],
  _preparedRenderers: [],

  _rerenderAllCantrips() {
    this._cantripRenderers.forEach(fn => fn());
  },

  _rerenderAllPrepared() {
    this._preparedRenderers.forEach(fn => fn());
  },

  // ---- Cantrip gain selection for level-up ----
  _bindCantripGainForLevel(_sectionEl, level, className, maxPicks) {
    const allSpells = typeof getSpellsForClass === 'function' ? getSpellsForClass(className) : [];
    const ua = typeof isUAEnabled === 'function' ? isUAEnabled() : true;
    const show24 = typeof is2024Enabled === 'function' ? is2024Enabled() : true;
    const show14 = typeof is2014Enabled === 'function' ? is2014Enabled() : false;
    const cantrips = allSpells.filter(s => {
      if (s.level !== 0) return false;
      if (s.source === 'UA2024') return ua && show24;
      if (typeof is2024Source === 'function' && is2024Source(s.source)) return show24;
      return show14;
    }).sort((a, b) => a.name.localeCompare(b.name));

    const listEl = document.getElementById(`lu-cantrip-list-${level}`);
    const searchEl = document.getElementById(`lu-cantrip-search-${level}`);
    if (!listEl) return;

    const currentCantrips = new Set(
      (Sheet.lv('charSpells', []) || []).filter(s => s.level === 0).map(s => s.name.toLowerCase())
    );
    // Also block cantrips auto-granted by class features (e.g. Mage Hand for Psion)
    (ClassResources?.CLASS_AUTO_CANTRIPS?.[className] || []).forEach(n => currentCantrips.add(n.toLowerCase()));

    // Collect cantrips chosen at other pending levels to prevent duplicates
    const _otherPendingCantrips = () => {
      const set = new Set();
      for (const [lvl, p] of Object.entries(this._pending)) {
        if (parseInt(lvl) !== level && p.newCantrips) {
          p.newCantrips.forEach(n => set.add(n.toLowerCase()));
        }
      }
      return set;
    };
    const _scOverlapMap3 = this._mergeOverlapMaps(this._getSubclassOverlapMap(className), this._getRacialOverlapMap());

    const renderList = (filter) => {
      listEl.innerHTML = '';
      const q = (filter || '').toLowerCase();
      const _curSc3 = this._getEffectiveSubclass(level);
      const otherPending = _otherPendingCantrips();
      const filtered = cantrips.filter(s => !q || s.name.toLowerCase().includes(q));
      filtered.forEach(spell => {
        const alreadyKnown = currentCantrips.has(spell.name.toLowerCase()) || otherPending.has(spell.name.toLowerCase());
        const isSelected = (this._pending[level].newCantrips || []).includes(spell.name);
        const atMax = !isSelected && (this._pending[level].newCantrips || []).length >= maxPicks;
        const row = document.createElement('label');
        row.className = 'wiz-spell-row' + (isSelected ? ' selected' : '') + (atMax || alreadyKnown ? ' disabled' : '');
        if (atMax || alreadyKnown) row.style.opacity = '0.45';
        const warnBadge3 = alreadyKnown ? '' : this._subclassWarnBadge(_scOverlapMap3, spell.name, _curSc3);
        row.innerHTML = `
          <span class="wiz-spell-col-check"><input type="checkbox" ${isSelected ? 'checked' : ''} ${atMax || alreadyKnown ? 'disabled' : ''}></span>
          <span class="wiz-spell-col-name"><span class="wiz-spell-col-name-text">${spell.name}</span>${spell.meta?.ritual ? ' <span class="spell-badge spell-badge-ritual" title="Ritual">R</span>' : ''}${warnBadge3}${alreadyKnown ? ' <small>(known)</small>' : ''}</span>
          <span class="wiz-spell-col-school">${spell._schoolName || ''}</span>
          <span class="wiz-spell-col-cast">${spell._castTime || ''}</span>
          <span class="wiz-spell-col-range">${spell._rangeStr || ''}</span>
          <span class="wiz-spell-col-comp">${spell._componentsStr || ''}</span>
          <span class="wiz-spell-col-dur">${spell._durationStr || ''}</span>`;
        _luAttachSpellTooltip(row, spell);
        _attachSubclassWarnTooltip(row);
        const cb = row.querySelector('input');
        cb.addEventListener('change', () => {
          if (!this._pending[level].newCantrips) this._pending[level].newCantrips = [];
          if (cb.checked) {
            if (this._pending[level].newCantrips.length >= maxPicks) { cb.checked = false; return; }
            this._pending[level].newCantrips.push(spell.name);
          } else {
            this._pending[level].newCantrips = this._pending[level].newCantrips.filter(n => n !== spell.name);
          }
          this._rerenderAllCantrips();
          const leftEl = document.getElementById(`lu-cantrip-left-${level}`);
          if (leftEl) leftEl.textContent = maxPicks - this._pending[level].newCantrips.length;
        });
        listEl.appendChild(row);
      });
    };
    this._cantripRenderers.push(() => renderList(searchEl?.value || ''));
    renderList('');
    searchEl?.addEventListener('input', () => renderList(searchEl.value));
  },

  // ---- Cantrip swap (optional replace on level-up) ----
  _bindCantripSwapForLevel(_sectionEl, level, className) {
    const swapOutEl = document.getElementById(`lu-cantrip-swap-out-${level}`);
    const swapInSec = document.getElementById(`lu-cantrip-swap-in-section-${level}`);
    const swapListEl = document.getElementById(`lu-cantrip-swap-list-${level}`);
    const swapSearchEl = document.getElementById(`lu-cantrip-swap-search-${level}`);
    const swapChosenEl = document.getElementById(`lu-cantrip-swap-chosen-${level}`);
    if (!swapOutEl) return;

    // Populate "replace" dropdown with current class cantrips (non-racial, non-subclass)
    const currentSpells = Sheet.lv('charSpells', []) || [];
    const knownCantrips = currentSpells.filter(s => s.level === 0 && !s.racial && !s.subclass);
    // Include cantrips chosen/swapped at earlier pending levels
    for (const [lvl, p] of Object.entries(this._pending)) {
      if (parseInt(lvl) < level) {
        if (p.newCantrips) {
          p.newCantrips.forEach(name => {
            if (!knownCantrips.some(s => s.name === name)) {
              knownCantrips.push({ name, level: 0 });
            }
          });
        }
        if (p.cantripSwapIn && !knownCantrips.some(s => s.name === p.cantripSwapIn)) {
          knownCantrips.push({ name: p.cantripSwapIn, level: 0 });
        }
        // Remove cantrips swapped out at earlier levels
        if (p.cantripSwapOut) {
          const idx = knownCantrips.findIndex(s => s.name === p.cantripSwapOut);
          if (idx !== -1) knownCantrips.splice(idx, 1);
        }
      }
    }
    knownCantrips.sort((a, b) => a.name.localeCompare(b.name));
    knownCantrips.forEach(s => {
      const opt = document.createElement('option');
      opt.value = s.name;
      opt.textContent = s.name;
      swapOutEl.appendChild(opt);
    });

    // Full cantrip pool for this class
    const allSpells = typeof getSpellsForClass === 'function' ? getSpellsForClass(className) : [];
    const ua = typeof isUAEnabled === 'function' ? isUAEnabled() : true;
    const show24 = typeof is2024Enabled === 'function' ? is2024Enabled() : true;
    const show14 = typeof is2014Enabled === 'function' ? is2014Enabled() : false;
    const cantripPool = allSpells.filter(s => {
      if (s.level !== 0) return false;
      if (s.source === 'UA2024') return ua && show24;
      if (typeof is2024Source === 'function' && is2024Source(s.source)) return show24;
      return show14;
    }).sort((a, b) => a.name.localeCompare(b.name));

    const renderSwapList = (filter) => {
      if (!swapListEl) return;
      swapListEl.innerHTML = '';
      const q = (filter || '').toLowerCase();
      const excluded = new Set(knownCantrips.map(s => s.name.toLowerCase()));
      const swappingOut = this._pending[level].cantripSwapOut?.toLowerCase();
      if (swappingOut) excluded.delete(swappingOut); // allow picking same name back (edge case)
      cantripPool
        .filter(s => (!q || s.name.toLowerCase().includes(q)) && !excluded.has(s.name.toLowerCase()))
        .forEach(spell => {
          const isSelected = this._pending[level].cantripSwapIn === spell.name;
          const row = document.createElement('label');
          row.className = 'wiz-spell-row' + (isSelected ? ' selected' : '');
          row.innerHTML = `
            <span class="wiz-spell-col-check"><input type="radio" name="cantrip-swap-in-${level}" ${isSelected ? 'checked' : ''}></span>
            <span class="wiz-spell-col-name">${spell.name}</span>
            <span class="wiz-spell-col-school">${spell._schoolName || ''}</span>
            <span class="wiz-spell-col-cast">${spell._castTime || ''}</span>
            <span class="wiz-spell-col-range">${spell._rangeStr || ''}</span>`;
          _luAttachSpellTooltip(row, spell);
          row.querySelector('input').addEventListener('change', () => {
            this._pending[level].cantripSwapIn = spell.name;
            if (swapChosenEl) swapChosenEl.textContent = `Replacement: ${spell.name}`;
            renderSwapList(swapSearchEl?.value || '');
          });
          swapListEl.appendChild(row);
        });
    };

    swapOutEl.addEventListener('change', () => {
      const val = swapOutEl.value;
      this._pending[level].cantripSwapOut = val || null;
      this._pending[level].cantripSwapIn = null;
      if (swapInSec) swapInSec.style.display = val ? '' : 'none';
      if (swapChosenEl) swapChosenEl.textContent = 'No replacement selected.';
      renderSwapList('');
    });
    swapSearchEl?.addEventListener('input', () => renderSwapList(swapSearchEl.value));
  },

  // ---- Metamagic picks + swap (Sorcerer) ----
  _bindMetamagicForLevel(_sectionEl, level) {
    const MM_GAIN = { 2: 2, 10: 2, 17: 2 };
    const gain = MM_GAIN[level] || 0;
    const mmOptions = ClassResources?.METAMAGIC_OPTIONS || [];

    // Known metamagic so far (from charMetamagic)
    const _knownMM = () => new Set([
      ...(CharStore.lv('charMetamagic', []) || []),
      ...((this._pending[level].newMetamagic) || []),
    ]);

    // --- Gain section ---
    const pickListEl = document.getElementById(`lu-mm-pick-list-${level}`);
    if (gain > 0 && pickListEl) {
      const renderPickList = () => {
        pickListEl.innerHTML = '';
        const known = _knownMM();
        mmOptions.forEach(opt => {
          const isChosen = (this._pending[level].newMetamagic || []).includes(opt.name);
          const alreadyKnown = known.has(opt.name) && !isChosen;
          const atMax = !isChosen && (this._pending[level].newMetamagic || []).length >= gain;
          const row = document.createElement('div');
          row.style.cssText = 'display:flex;gap:8px;align-items:flex-start;padding:4px 6px;border-radius:4px;cursor:pointer;' + (isChosen ? 'background:var(--accent-faint,rgba(139,90,43,0.12))' : '');
          if (alreadyKnown || atMax) row.style.opacity = '0.45';
          row.innerHTML = `
            <input type="checkbox" ${isChosen ? 'checked' : ''} ${alreadyKnown || atMax ? 'disabled' : ''} style="margin-top:3px;flex-shrink:0">
            <div>
              <div style="font-weight:600;font-size:0.85rem">${opt.name} <span style="font-weight:400;color:var(--ink-faint)">(${opt.cost} SP)</span></div>
              <div style="font-size:0.78rem;color:var(--ink-light)">${opt.text}</div>
            </div>`;
          const cb = row.querySelector('input');
          cb.addEventListener('change', () => {
            if (!this._pending[level].newMetamagic) this._pending[level].newMetamagic = [];
            if (cb.checked) {
              if (this._pending[level].newMetamagic.length >= gain) { cb.checked = false; return; }
              this._pending[level].newMetamagic.push(opt.name);
            } else {
              this._pending[level].newMetamagic = this._pending[level].newMetamagic.filter(n => n !== opt.name);
            }
            const leftEl = document.getElementById(`lu-mm-left-${level}`);
            if (leftEl) leftEl.textContent = gain - (this._pending[level].newMetamagic || []).length;
            renderPickList();
            _refreshSwapLists();
          });
          pickListEl.appendChild(row);
        });
      };
      renderPickList();
    }

    // --- Swap section ---
    const swapOutEl = document.getElementById(`lu-mm-swap-out-${level}`);
    const swapInSec = document.getElementById(`lu-mm-swap-in-section-${level}`);
    const swapInList = document.getElementById(`lu-mm-swap-in-list-${level}`);
    const swapChosenEl = document.getElementById(`lu-mm-swap-chosen-${level}`);

    const _refreshSwapLists = () => {
      if (!swapOutEl) return;
      const known = CharStore.lv('charMetamagic', []) || [];
      // Rebuild out dropdown
      const curOut = swapOutEl.value;
      swapOutEl.innerHTML = '<option value="">— none —</option>';
      known.forEach(name => {
        const opt = document.createElement('option');
        opt.value = name; opt.textContent = name;
        if (name === curOut) opt.selected = true;
        swapOutEl.appendChild(opt);
      });
      // Rebuild in list
      if (swapInList && this._pending[level].mmSwapOut) {
        const pending = new Set(this._pending[level].newMetamagic || []);
        const knownSet = new Set(known);
        swapInList.innerHTML = '';
        mmOptions
          .filter(o => !knownSet.has(o.name) && !pending.has(o.name))
          .forEach(opt => {
            const isSelected = this._pending[level].mmSwapIn === opt.name;
            const row = document.createElement('div');
            row.style.cssText = 'display:flex;gap:8px;align-items:flex-start;padding:4px 6px;border-radius:4px;cursor:pointer;' + (isSelected ? 'background:var(--accent-faint,rgba(139,90,43,0.12))' : '');
            row.innerHTML = `
              <input type="radio" name="mm-swap-in-${level}" ${isSelected ? 'checked' : ''} style="margin-top:3px;flex-shrink:0">
              <div>
                <div style="font-weight:600;font-size:0.85rem">${opt.name} <span style="font-weight:400;color:var(--ink-faint)">(${opt.cost} SP)</span></div>
                <div style="font-size:0.78rem;color:var(--ink-light)">${opt.text}</div>
              </div>`;
            row.querySelector('input').addEventListener('change', () => {
              this._pending[level].mmSwapIn = opt.name;
              if (swapChosenEl) swapChosenEl.textContent = `Replacement: ${opt.name}`;
              _refreshSwapLists();
            });
            swapInList.appendChild(row);
          });
      }
    };

    if (swapOutEl) {
      _refreshSwapLists();
      swapOutEl.addEventListener('change', () => {
        this._pending[level].mmSwapOut = swapOutEl.value || null;
        this._pending[level].mmSwapIn = null;
        if (swapInSec) swapInSec.style.display = swapOutEl.value ? '' : 'none';
        if (swapChosenEl) swapChosenEl.textContent = 'No replacement selected.';
        _refreshSwapLists();
      });
    }
  },

  // ---- Subclass spell picks + conditional cantrip injection ----
  // ---- Additional Fighting Style picker (e.g. Champion Fighter level 7) ----
  // Called from _appendLevelSection (initial render) and from subclass change handler.
  // Removes any existing picker first, then injects if the subclass grants one at this level.
  _injectFightingStylePicker(sec, level, className, chosenSubclass, resetChoices = false) {
    // Remove existing picker
    sec.querySelector(`#lu-add-fs-section-${level}`)?.remove();
    if (resetChoices && this._pending[level]) delete this._pending[level].additionalFightingStyle;

    if (!chosenSubclass) return;
    const feats = this._getSubclassFeaturesAtLevel(chosenSubclass, className, level);
    if (!feats.some(f => /fighting style/i.test(f.name))) return;

    const styles = typeof getFightingStyles === 'function' ? getFightingStyles() : [];
    const existingFeats = (Sheet.lv('feats', []) || []).map(f => (typeof f === 'string' ? f : f.name).toLowerCase());
    // Also exclude styles chosen at other pending levels
    for (const [, p] of Object.entries(this._pending)) {
      if (p.additionalFightingStyle) existingFeats.push(p.additionalFightingStyle.toLowerCase());
    }
    const availableStyles = styles.filter(s => !existingFeats.includes(s.name.toLowerCase()));
    if (!availableStyles.length) return;

    this._pending[level].additionalFightingStyle ??= null;
    const existingFS = this._pending[level].additionalFightingStyle;

    const div = document.createElement('div');
    div.className = 'lu-section';
    div.id = `lu-add-fs-section-${level}`;
    div.innerHTML = `
      <div class="lu-section-title">Additional Fighting Style</div>
      <div style="font-size:0.85rem;color:var(--ink-faint);margin-bottom:0.5rem;">
        Choose a second Fighting Style feat.
      </div>
      <div class="lu-fs-grid" id="lu-fs-grid-${level}">
        ${availableStyles.map(f => `
          <label class="lu-asi-choice" style="cursor:pointer;">
            <input type="radio" name="lu-add-fs-${level}" value="${f.name}">
            <div class="lu-asi-label">${f.name} <span style="font-size:0.8rem;color:var(--ink-faint)">${f._src || ''}</span></div>
          </label>`).join('')}
      </div>
      <div id="lu-fs-preview-${level}" style="font-size:0.85rem;color:var(--ink-faint);margin-top:6px;"></div>`;

    // Insert after the subclass features section, or after the subclass picker
    const scFeatSection = sec.querySelector(`#lu-sc-feat-section-${level}`);
    const asiSection = sec.querySelector(`#lu-asi-section-${level}`);
    const insertBefore = asiSection || null;
    if (scFeatSection) scFeatSection.insertAdjacentElement('afterend', div);
    else if (insertBefore) sec.insertBefore(div, insertBefore);
    else sec.appendChild(div);

    // Bind radio buttons
    const fsPreview = div.querySelector(`#lu-fs-preview-${level}`);
    div.querySelectorAll('input[type="radio"]').forEach(radio => {
      if (existingFS && radio.value === existingFS) {
        radio.checked = true;
        const fInfo = typeof getFeatInfo === 'function' ? getFeatInfo(radio.value) : null;
        if (fsPreview && fInfo) fsPreview.innerHTML = `<strong>${fInfo.name}</strong>: ${fInfo.description}`;
      }
      radio.addEventListener('change', () => {
        this._pending[level].additionalFightingStyle = radio.value;
        const fInfo = typeof getFeatInfo === 'function' ? getFeatInfo(radio.value) : null;
        if (fsPreview && fInfo) fsPreview.innerHTML = `<strong>${fInfo.name}</strong>: ${fInfo.description}`;
      });
    });
  },

  // ---- Optional class-feature variant toggles (e.g. Steady Aim) ----
  _bindOptionalFeaturesForLevel(sec, level) {
    this._pending[level].optionalFeatures ??= [];
    sec.querySelectorAll('.lu-opt-feat-check').forEach(cb => {
      cb.addEventListener('change', () => {
        const name = cb.dataset.feat;
        const arr = this._pending[level].optionalFeatures;
        const idx = arr.indexOf(name);
        if (cb.checked) { if (idx === -1) arr.push(name); }
        else if (idx !== -1) arr.splice(idx, 1);
      });
    });
  },

  // ---- Base (non-subclass) Fighting Style picker (e.g. Ranger level 2) ----
  _injectBaseFightingStylePicker(sec, level, className) {
    sec.querySelector(`#lu-base-fs-section-${level}`)?.remove();
    const classInfo = className ? getClassInfo(className) : null;
    if (!classInfo?.fightingStyleLevel || classInfo.fightingStyleLevel !== level) return;

    const styles = typeof getFightingStyles === 'function' ? getFightingStyles(className) : [];
    if (!styles.length) return;
    // Exclude styles already held (as feats) or chosen at another pending level.
    const existing = (Sheet.lv('feats', []) || []).map(f => (typeof f === 'string' ? f : f.name).toLowerCase());
    for (const [, p] of Object.entries(this._pending)) {
      if (p.fightingStyle) existing.push(p.fightingStyle.toLowerCase());
    }
    const available = styles.filter(s => !existing.includes(s.name.toLowerCase()));
    if (!available.length) return;

    this._pending[level].fightingStyle ??= null;
    const chosen = this._pending[level].fightingStyle;

    const div = document.createElement('div');
    div.className = 'lu-section';
    div.id = `lu-base-fs-section-${level}`;
    div.innerHTML = `
      <div class="lu-section-title">Fighting Style</div>
      <div style="font-size:0.85rem;color:var(--ink-faint);margin-bottom:0.5rem;">
        Choose a Fighting Style feat granted by your class.
      </div>
      <div class="lu-fs-grid" id="lu-base-fs-grid-${level}">
        ${available.map(f => `
          <label class="lu-asi-choice" style="cursor:pointer;">
            <input type="radio" name="lu-base-fs-${level}" value="${f.name}">
            <div class="lu-asi-label">${f.name} <span style="font-size:0.8rem;color:var(--ink-faint)">${f._src || ''}</span></div>
          </label>`).join('')}
      </div>
      <div id="lu-base-fs-preview-${level}" style="font-size:0.85rem;color:var(--ink-faint);margin-top:6px;"></div>`;
    sec.appendChild(div);

    const preview = div.querySelector(`#lu-base-fs-preview-${level}`);
    div.querySelectorAll('input[type="radio"]').forEach(radio => {
      if (chosen && radio.value === chosen) {
        radio.checked = true;
        const fInfo = typeof getFeatInfo === 'function' ? getFeatInfo(radio.value) : null;
        if (preview && fInfo) preview.innerHTML = `<strong>${fInfo.name}</strong>: ${fInfo.description}`;
      }
      radio.addEventListener('change', () => {
        this._pending[level].fightingStyle = radio.value;
        const fInfo = typeof getFeatInfo === 'function' ? getFeatInfo(radio.value) : null;
        if (preview && fInfo) preview.innerHTML = `<strong>${fInfo.name}</strong>: ${fInfo.description}`;
      });
    });
  },

  // ---- Ranger Favored Enemy picker (level 1, +6, +14) ----
  _injectFavoredEnemyPicker(sec, level, className) {
    sec.querySelector(`#lu-fav-enemy-section-${level}`)?.remove();
    if (className !== 'Ranger' || ![1, 6, 14].includes(level)) return;
    const options = typeof FAVORED_ENEMY_TYPES !== 'undefined' ? FAVORED_ENEMY_TYPES : [];
    if (!options.length) return;
    this._injectSimpleChoicePicker(sec, level, {
      id: `lu-fav-enemy-section-${level}`,
      key: 'favoredEnemy',
      radioName: `lu-fav-enemy-${level}`,
      title: 'Favored Enemy',
      desc: 'Choose a type of favored enemy. You also learn a language spoken by that enemy.',
      options,
    });
  },

  // ---- Ranger Natural Explorer / Favored Terrain picker (level 1, +6, +10) ----
  _injectFavoredTerrainPicker(sec, level, className) {
    sec.querySelector(`#lu-fav-terrain-section-${level}`)?.remove();
    if (className !== 'Ranger' || ![1, 6, 10].includes(level)) return;
    const options = typeof FAVORED_TERRAINS !== 'undefined' ? FAVORED_TERRAINS : [];
    if (!options.length) return;
    this._injectSimpleChoicePicker(sec, level, {
      id: `lu-fav-terrain-section-${level}`,
      key: 'favoredTerrain',
      radioName: `lu-fav-terrain-${level}`,
      title: 'Natural Explorer — Favored Terrain',
      desc: 'Choose one type of favored terrain you are adept at traveling and surviving in.',
      options,
    });
  },

  // Shared radio-list picker with a "Custom…" free-text option. Stores the chosen
  // string (or the custom text) into this._pending[level][cfg.key].
  _injectSimpleChoicePicker(sec, level, cfg) {
    const stored = this._pending[level][cfg.key] ?? null;
    const isCustom = stored != null && !cfg.options.includes(stored);

    const div = document.createElement('div');
    div.className = 'lu-section';
    div.id = cfg.id;
    div.innerHTML = `
      <div class="lu-section-title">${cfg.title}</div>
      <div style="font-size:0.85rem;color:var(--ink-faint);margin-bottom:0.5rem;">${cfg.desc}</div>
      <div class="lu-fs-grid">
        ${cfg.options.map(o => `
          <label class="lu-asi-choice" style="cursor:pointer;">
            <input type="radio" name="${cfg.radioName}" value="${o}" ${stored === o ? 'checked' : ''}>
            <div class="lu-asi-label">${o}</div>
          </label>`).join('')}
        <label class="lu-asi-choice" style="cursor:pointer;">
          <input type="radio" name="${cfg.radioName}" value="__custom__" ${isCustom ? 'checked' : ''}>
          <div class="lu-asi-label">Custom…</div>
        </label>
      </div>
      <input type="text" class="lu-custom-input wiz-search wiz-search-sm" id="${cfg.id}-custom"
             placeholder="Enter a custom ${cfg.title.replace(/ —.*/, '').toLowerCase()}"
             value="${isCustom ? stored : ''}" style="margin-top:8px;display:${isCustom ? 'block' : 'none'};">`;
    sec.appendChild(div);

    const customInput = div.querySelector(`#${cfg.id}-custom`);
    div.querySelectorAll(`input[name="${cfg.radioName}"]`).forEach(radio => {
      radio.addEventListener('change', () => {
        if (radio.value === '__custom__') {
          customInput.style.display = 'block';
          customInput.focus();
          this._pending[level][cfg.key] = customInput.value.trim() || null;
        } else {
          customInput.style.display = 'none';
          this._pending[level][cfg.key] = radio.value;
        }
      });
    });
    customInput.addEventListener('input', () => {
      this._pending[level][cfg.key] = customInput.value.trim() || null;
    });
  },

  // Called from _appendLevelSection (initial render) and from _bindSubclassForLevel (on change).
  // Removes any existing sections, then re-injects them if the subclass has picks at this level.
  _injectSubclassSpellPicksSections(sec, level, className, chosenSubclass, resetChoices = false) {
    // Always remove old sections first
    sec.querySelector(`#lu-sc-spell-picks-section-${level}`)?.remove();
    sec.querySelector(`#lu-sc-cantrip-section-${level}`)?.remove();
    sec.querySelector(`#lu-sc-skill-picks-section-${level}`)?.remove();
    sec.querySelector(`#lu-sc-magical-disc-section-${level}`)?.remove();
    if (resetChoices && this._pending[level]) {
      delete this._pending[level].subclassSpellPicks;
      delete this._pending[level].conditionalCantrip;
      delete this._pending[level].subclassSkillPicks;
      delete this._pending[level].magicalDiscoveries;
    }

    if (!chosenSubclass) return;
    const scKey = `${className}:${chosenSubclass}`;
    const grants = this.SUBCLASS_GRANTS[scKey]?.[level] || {};
    const { spellPicks, conditionalCantrip, skillProficiencyChoices, magicalDiscoveries } = grants;
    if (!spellPicks && !conditionalCantrip && !skillProficiencyChoices && !magicalDiscoveries) return;

    if (!this._pending[level]) this._pending[level] = {};

    // --- Conditional cantrip (e.g. Improved Illusions) ---
    if (conditionalCantrip) {
      const knownSpells = new Set((Sheet.lv('charSpells', []) || []).map(s => s.name.toLowerCase()));
      const primaryKnown = knownSpells.has(conditionalCantrip.primary.toLowerCase());
      if (primaryKnown) {
        // Minor Illusion already known — show picker for an alternate cantrip
        this._pending[level].conditionalCantrip ??= null;
        const div = document.createElement('div');
        div.className = 'lu-section';
        div.id = `lu-sc-cantrip-section-${level}`;
        div.innerHTML = `
          <div class="lu-section-title">Improved Illusions — Bonus Cantrip</div>
          <div style="font-size:0.85rem;color:var(--ink-faint);margin-bottom:0.5rem;">
            You already know Minor Illusion. Choose any ${conditionalCantrip.altClass || className} cantrip instead (doesn't count against cantrips known).
          </div>
          <input type="text" class="lu-spell-search wiz-search wiz-search-sm" id="lu-sc-cantrip-search-${level}" placeholder="Search cantrips..." autocomplete="off" style="margin-bottom:6px">
          <div class="lu-cantrip-list" id="lu-sc-cantrip-list-${level}" style="max-height:160px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius);"></div>
          <div class="lu-points-left" id="lu-sc-cantrip-msg-${level}">Select 1 cantrip</div>`;
        sec.appendChild(div);
        this._bindConditionalCantripForLevel(sec, level, className, conditionalCantrip);
      }
      // If not known: no UI needed — will be auto-granted in confirm()
    }

    // --- Subclass spell picks (e.g. Illusion Savant) ---
    if (spellPicks) {
      this._pending[level].subclassSpellPicks ??= [];
      const { count = 1, label = 'Subclass Spells', minLevel = 1, maxLevel: spMaxLevel = 9 } = spellPicks;
      const rangeStr = minLevel === spMaxLevel ? `level ${minLevel}` : `levels ${minLevel}–${spMaxLevel}`;
      const div = document.createElement('div');
      div.className = 'lu-section';
      div.id = `lu-sc-spell-picks-section-${level}`;
      div.innerHTML = `
        <div class="lu-section-title">${label} — ${count} Free Spell${count > 1 ? 's' : ''}</div>
        <div style="font-size:0.85rem;color:var(--ink-faint);margin-bottom:0.5rem;">
          Choose ${count} Illusion spell${count > 1 ? 's' : ''} (${rangeStr}) from the ${className} spell list to add to your spellbook for free.
        </div>
        <input type="text" class="lu-spell-search wiz-search wiz-search-sm" id="lu-sc-spell-search-${level}" placeholder="Search spells..." autocomplete="off" style="margin-bottom:6px">
        <div class="lu-spellbook-list" id="lu-sc-spell-list-${level}" style="max-height:260px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius);"></div>
        <div class="lu-points-left" id="lu-sc-spell-msg-${level}">Select ${count} spell${count > 1 ? 's' : ''} (<span id="lu-sc-spell-left-${level}">${count}</span> remaining)</div>`;
      sec.appendChild(div);
      this._bindSubclassSpellPicksForLevel(sec, level, className, spellPicks);
    }

    // --- Skill proficiency choices (e.g. College of Lore) ---
    if (skillProficiencyChoices) {
      const count = typeof skillProficiencyChoices === 'number' ? skillProficiencyChoices : skillProficiencyChoices.count || 3;
      this._pending[level].subclassSkillPicks ??= [];
      const alreadyProficient = new Set(
        Sheet.SKILLS.filter(s => Sheet.lv(`skillProf_${s.key}`, false)).map(s => s.key)
      );
      const eligible = Sheet.SKILLS.filter(s => !alreadyProficient.has(s.key));
      const div = document.createElement('div');
      div.className = 'lu-section';
      div.id = `lu-sc-skill-picks-section-${level}`;
      div.innerHTML = `
        <div class="lu-section-title">Bonus Proficiencies — Choose ${count} Skills</div>
        <div style="font-size:0.85rem;color:var(--ink-faint);margin-bottom:0.5rem;">
          Choose ${count} skill${count > 1 ? 's' : ''} you are not already proficient in to gain proficiency.
        </div>
        <div class="lu-expertise-grid" id="lu-sc-skill-grid-${level}">
          ${eligible.length ? eligible.map(s => `
            <label class="lu-expertise-choice">
              <input type="checkbox" class="lu-sc-skill-cb" data-skill="${s.key}" value="${s.key}">
              ${s.label}
            </label>`).join('') : '<span style="color:var(--ink-faint)">No eligible skills found.</span>'}
        </div>
        <div class="lu-points-left" id="lu-sc-skill-msg-${level}">Select ${count} skill${count > 1 ? 's' : ''} (<span id="lu-sc-skill-left-${level}">${count}</span> remaining)</div>`;
      sec.appendChild(div);
      this._bindSubclassSkillPicksForLevel(sec, level, count);
    }

    // --- Magical Discoveries (e.g. College of Lore level 6) ---
    if (magicalDiscoveries) {
      const { count = 2, label = 'Magical Discoveries' } = magicalDiscoveries;
      this._pending[level].magicalDiscoveries ??= [];
      const maxSpellLevel = typeof getMaxSpellLevel === 'function' ? getMaxSpellLevel(className, level) : 3;
      const div = document.createElement('div');
      div.className = 'lu-section';
      div.id = `lu-sc-magical-disc-section-${level}`;
      div.innerHTML = `
        <div class="lu-section-title">${label} — ${count} Spell${count > 1 ? 's' : ''} from Any List</div>
        <div style="font-size:0.85rem;color:var(--ink-faint);margin-bottom:0.5rem;">
          Choose ${count} spell${count > 1 ? 's' : ''} from any class's spell list (up to level ${maxSpellLevel}). They count as ${className} spells for you and are always prepared.
        </div>
        <input type="text" class="lu-spell-search wiz-search wiz-search-sm" id="lu-sc-magical-disc-search-${level}" placeholder="Search spells..." autocomplete="off" style="margin-bottom:6px">
        <div class="lu-spellbook-list" id="lu-sc-magical-disc-list-${level}" style="max-height:260px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius);"></div>
        <div class="lu-points-left" id="lu-sc-magical-disc-msg-${level}">Select ${count} spell${count > 1 ? 's' : ''} (<span id="lu-sc-magical-disc-left-${level}">${count}</span> remaining)</div>`;
      sec.appendChild(div);
      this._bindMagicalDiscoveriesForLevel(sec, level, className, magicalDiscoveries);
    }
  },

  // ---- Bind subclass skill proficiency picks (e.g. College of Lore) ----
  _bindSubclassSkillPicksForLevel(_sectionEl, level, count) {
    const gridEl = document.getElementById(`lu-sc-skill-grid-${level}`);
    if (!gridEl) return;
    const checkboxes = gridEl.querySelectorAll('.lu-sc-skill-cb');
    const existing = new Set(this._pending[level]?.subclassSkillPicks || []);
    checkboxes.forEach(cb => {
      if (existing.has(cb.value)) cb.checked = true;
    });
    const initialChosen = [...gridEl.querySelectorAll('.lu-sc-skill-cb:checked')].map(c => c.value);
    checkboxes.forEach(c => { if (!c.checked) c.disabled = initialChosen.length >= count; });
    const initLeftEl = document.getElementById(`lu-sc-skill-left-${level}`);
    if (initLeftEl) initLeftEl.textContent = count - initialChosen.length;
    checkboxes.forEach(cb => {
      cb.addEventListener('change', () => {
        const chosen = [...gridEl.querySelectorAll('.lu-sc-skill-cb:checked')].map(c => c.value);
        if (chosen.length > count) { cb.checked = false; return; }
        this._pending[level].subclassSkillPicks = chosen;
        checkboxes.forEach(c => {
          if (!c.checked) c.disabled = chosen.length >= count;
        });
        const leftEl = document.getElementById(`lu-sc-skill-left-${level}`);
        if (leftEl) leftEl.textContent = count - chosen.length;
      });
    });
  },

  // ---- Bind Magical Discoveries spell picker (any class spell list) ----
  _bindMagicalDiscoveriesForLevel(_sectionEl, level, className, config) {
    const { count = 2 } = config;
    const maxSpellLevel = typeof getMaxSpellLevel === 'function' ? getMaxSpellLevel(className, level) : 3;
    // Gather ALL spells from all classes
    const allSpells = (DndData.spells || []).filter(s => {
      if (s.level < 1 || s.level > maxSpellLevel) return false;
      const ua = typeof isUAEnabled === 'function' ? isUAEnabled() : true;
      const show24 = typeof is2024Enabled === 'function' ? is2024Enabled() : true;
      const show14 = typeof is2014Enabled === 'function' ? is2014Enabled() : false;
      if (s.source === 'UA2024') return ua && show24;
      if (typeof is2024Source === 'function' && is2024Source(s.source)) return show24;
      return show14;
    }).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));

    const listEl = document.getElementById(`lu-sc-magical-disc-list-${level}`);
    const searchEl = document.getElementById(`lu-sc-magical-disc-search-${level}`);
    if (!listEl) return;

    const currentSpells = new Set((Sheet.lv('charSpells', []) || []).map(s => s.name.toLowerCase()));

    const renderList = (filter) => {
      listEl.innerHTML = '';
      const q = (filter || '').toLowerCase();
      const filtered = allSpells.filter(s => !q || s.name.toLowerCase().includes(q));
      // Limit displayed to 100 for performance
      const display = filtered.slice(0, 100);
      display.forEach(spell => {
        const alreadyKnown = currentSpells.has(spell.name.toLowerCase());
        const isSelected = (this._pending[level].magicalDiscoveries || []).includes(spell.name);
        const atMax = !isSelected && (this._pending[level].magicalDiscoveries || []).length >= count;
        const row = document.createElement('label');
        row.className = 'wiz-spell-row' + (isSelected ? ' selected' : '') + (atMax || alreadyKnown ? ' disabled' : '');
        if (atMax || alreadyKnown) row.style.opacity = '0.45';
        row.innerHTML = `
          <span class="wiz-spell-col-check"><input type="checkbox" ${isSelected ? 'checked' : ''} ${atMax || alreadyKnown ? 'disabled' : ''}></span>
          <span class="wiz-spell-col-name"><span class="wiz-spell-col-name-text">${spell.name}</span>${spell.meta?.ritual ? ' <span class="spell-badge spell-badge-ritual" title="Ritual">R</span>' : ''}${alreadyKnown ? ' <small>(known)</small>' : ''}</span>
          <span class="wiz-spell-col-school">${spell._schoolName || ''}</span>
          <span class="wiz-spell-col-cast">${spell._castTime || ''}</span>
          <span class="wiz-spell-col-range">${spell._rangeStr || ''}</span>
          <span class="wiz-spell-col-comp">${spell._componentsStr || ''}</span>
          <span class="wiz-spell-col-dur">${spell._durationStr || ''}</span>`;
        if (typeof _luAttachSpellTooltip === 'function') _luAttachSpellTooltip(row, spell);
        const cb = row.querySelector('input');
        cb.addEventListener('change', () => {
          if (!this._pending[level].magicalDiscoveries) this._pending[level].magicalDiscoveries = [];
          if (cb.checked) {
            if (this._pending[level].magicalDiscoveries.length >= count) { cb.checked = false; return; }
            this._pending[level].magicalDiscoveries.push(spell.name);
          } else {
            this._pending[level].magicalDiscoveries = this._pending[level].magicalDiscoveries.filter(n => n !== spell.name);
          }
          renderList(searchEl?.value || '');
          const leftEl = document.getElementById(`lu-sc-magical-disc-left-${level}`);
          if (leftEl) leftEl.textContent = count - this._pending[level].magicalDiscoveries.length;
        });
        listEl.appendChild(row);
      });
      if (filtered.length > 100) {
        listEl.insertAdjacentHTML('beforeend', `<div style="padding:8px;color:var(--ink-faint);font-size:0.8rem;text-align:center;">Showing 100 of ${filtered.length} — type to filter</div>`);
      }
      if (!filtered.length) {
        listEl.innerHTML = '<div style="padding:8px;color:var(--ink-faint);font-size:0.85rem;">No spells found.</div>';
      }
    };

    renderList('');
    if (searchEl) {
      searchEl.addEventListener('input', () => renderList(searchEl.value));
    }
  },

  // ---- Bind subclass free spell picks (e.g. Illusion Savant) ----
  _bindSubclassSpellPicksForLevel(_sectionEl, level, className, config) {
    const { count = 1, school, minLevel = 1, maxLevel: cfgMax = 9 } = config;
    const allSpells = typeof getSpellsForClass === 'function' ? getSpellsForClass(className) : [];
    const ua = typeof isUAEnabled === 'function' ? isUAEnabled() : true;
    const show24 = typeof is2024Enabled === 'function' ? is2024Enabled() : true;
    const show14 = typeof is2014Enabled === 'function' ? is2014Enabled() : false;
    const eligible = allSpells.filter(s => {
      if (s.level < minLevel || s.level > cfgMax) return false;
      if (school && s.school !== school) return false;
      if (s.source === 'UA2024') return ua && show24;
      if (typeof is2024Source === 'function' && is2024Source(s.source)) return show24;
      return show14;
    }).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));

    const listEl = document.getElementById(`lu-sc-spell-list-${level}`);
    const searchEl = document.getElementById(`lu-sc-spell-search-${level}`);
    if (!listEl) return;

    const currentSpells = new Set((Sheet.lv('charSpells', []) || []).map(s => s.name.toLowerCase()));

    const renderList = (filter) => {
      listEl.innerHTML = '';
      const q = (filter || '').toLowerCase();
      const filtered = eligible.filter(s => !q || s.name.toLowerCase().includes(q));
      filtered.forEach(spell => {
        const alreadyKnown = currentSpells.has(spell.name.toLowerCase());
        const isSelected = (this._pending[level].subclassSpellPicks || []).includes(spell.name);
        const atMax = !isSelected && (this._pending[level].subclassSpellPicks || []).length >= count;
        const row = document.createElement('label');
        row.className = 'wiz-spell-row' + (isSelected ? ' selected' : '') + (atMax || alreadyKnown ? ' disabled' : '');
        if (atMax || alreadyKnown) row.style.opacity = '0.45';
        row.innerHTML = `
          <span class="wiz-spell-col-check"><input type="checkbox" ${isSelected ? 'checked' : ''} ${atMax || alreadyKnown ? 'disabled' : ''}></span>
          <span class="wiz-spell-col-name"><span class="wiz-spell-col-name-text">${spell.name}</span>${spell.meta?.ritual ? ' <span class="spell-badge spell-badge-ritual" title="Ritual">R</span>' : ''}${alreadyKnown ? ' <small>(known)</small>' : ''}</span>
          <span class="wiz-spell-col-school">${spell._schoolName || ''}</span>
          <span class="wiz-spell-col-cast">${spell._castTime || ''}</span>
          <span class="wiz-spell-col-range">${spell._rangeStr || ''}</span>
          <span class="wiz-spell-col-comp">${spell._componentsStr || ''}</span>
          <span class="wiz-spell-col-dur">${spell._durationStr || ''}</span>`;
        _luAttachSpellTooltip(row, spell);
        const cb = row.querySelector('input');
        cb.addEventListener('change', () => {
          if (!this._pending[level].subclassSpellPicks) this._pending[level].subclassSpellPicks = [];
          if (cb.checked) {
            if (this._pending[level].subclassSpellPicks.length >= count) { cb.checked = false; return; }
            this._pending[level].subclassSpellPicks.push(spell.name);
          } else {
            this._pending[level].subclassSpellPicks = this._pending[level].subclassSpellPicks.filter(n => n !== spell.name);
          }
          renderList(searchEl?.value || '');
          const leftEl = document.getElementById(`lu-sc-spell-left-${level}`);
          if (leftEl) leftEl.textContent = count - this._pending[level].subclassSpellPicks.length;
        });
        listEl.appendChild(row);
      });
      if (!filtered.length) {
        listEl.innerHTML = '<div style="padding:8px;color:var(--ink-faint);font-size:0.85rem;">No spells found.</div>';
      }
    };
    renderList('');
    searchEl?.addEventListener('input', () => renderList(searchEl.value));
  },

  // ---- Bind conditional cantrip picker (e.g. Improved Illusions alternate cantrip) ----
  _bindConditionalCantripForLevel(_sectionEl, level, className, config) {
    const altClass = config.altClass || className;
    const primaryName = config.primary;
    const allSpells = typeof getSpellsForClass === 'function' ? getSpellsForClass(altClass) : [];
    const ua = typeof isUAEnabled === 'function' ? isUAEnabled() : true;
    const show24 = typeof is2024Enabled === 'function' ? is2024Enabled() : true;
    const show14 = typeof is2014Enabled === 'function' ? is2014Enabled() : false;
    const cantrips = allSpells.filter(s => {
      if (s.level !== 0) return false;
      if (s.name.toLowerCase() === primaryName.toLowerCase()) return false; // exclude the primary
      if (s.source === 'UA2024') return ua && show24;
      if (typeof is2024Source === 'function' && is2024Source(s.source)) return show24;
      return show14;
    }).sort((a, b) => a.name.localeCompare(b.name));

    const listEl = document.getElementById(`lu-sc-cantrip-list-${level}`);
    const searchEl = document.getElementById(`lu-sc-cantrip-search-${level}`);
    if (!listEl) return;

    const currentCantrips = new Set(
      (Sheet.lv('charSpells', []) || []).filter(s => s.level === 0).map(s => s.name.toLowerCase())
    );

    const renderList = (filter) => {
      listEl.innerHTML = '';
      const q = (filter || '').toLowerCase();
      const filtered = cantrips.filter(s => !q || s.name.toLowerCase().includes(q));
      filtered.forEach(spell => {
        const alreadyKnown = currentCantrips.has(spell.name.toLowerCase());
        const isSelected = this._pending[level].conditionalCantrip === spell.name;
        const atMax = !isSelected && !!this._pending[level].conditionalCantrip;
        const row = document.createElement('label');
        row.className = 'wiz-spell-row' + (isSelected ? ' selected' : '') + (atMax || alreadyKnown ? ' disabled' : '');
        if (atMax || alreadyKnown) row.style.opacity = '0.45';
        row.innerHTML = `
          <span class="wiz-spell-col-check"><input type="radio" name="lu-sc-cantrip-pick-${level}" ${isSelected ? 'checked' : ''} ${atMax || alreadyKnown ? 'disabled' : ''}></span>
          <span class="wiz-spell-col-name"><span class="wiz-spell-col-name-text">${spell.name}</span>${alreadyKnown ? ' <small>(known)</small>' : ''}</span>
          <span class="wiz-spell-col-school">${spell._schoolName || ''}</span>
          <span class="wiz-spell-col-cast">${spell._castTime || ''}</span>
          <span class="wiz-spell-col-range">${spell._rangeStr || ''}</span>
          <span class="wiz-spell-col-comp">${spell._componentsStr || ''}</span>
          <span class="wiz-spell-col-dur">${spell._durationStr || ''}</span>`;
        _luAttachSpellTooltip(row, spell);
        const rb = row.querySelector('input');
        rb.addEventListener('change', () => {
          if (rb.checked) {
            this._pending[level].conditionalCantrip = spell.name;
            renderList(searchEl?.value || '');
            const msgEl = document.getElementById(`lu-sc-cantrip-msg-${level}`);
            if (msgEl) msgEl.textContent = `Selected: ${spell.name}`;
          }
        });
        listEl.appendChild(row);
      });
      if (!filtered.length) {
        listEl.innerHTML = '<div style="padding:8px;color:var(--ink-faint);font-size:0.85rem;">No cantrips found.</div>';
      }
    };
    renderList('');
    searchEl?.addEventListener('input', () => renderList(searchEl.value));
  },

  // ---- Single shared HP section ----
  _renderHpSection() {
    const wrapper = document.getElementById('lu-hp-section-wrapper');
    if (!wrapper) return;

    const n = this._numLevels();
    const { hitDieFaces, conMod } = this._getHpStats();
    const avgRoll = hitDieFaces / 2 + 0.5;
    const avgHp   = Math.max(1, Math.floor(avgRoll) + conMod);
    const fixedHp = Math.max(1, Math.floor(hitDieFaces / 2) + 1 + conMod);
    const maxHp   = Math.max(1, hitDieFaces + conMod);
    const conStr  = conMod >= 0 ? `+${conMod}` : `${conMod}`;
    const currentMax = parseInt(Sheet.lv('hpMax', 0)) || 0;
    const manualMax  = n * maxHp;
    const manualDef  = this._hp.manualValue ?? (n * avgHp);

    // Ensure manualValue is set
    if (this._hp.manualValue === null) this._hp.manualValue = n * avgHp;

    wrapper.innerHTML = `
      <div class="lu-section lu-hp-shared-section">
        <div class="lu-section-title">Hit Points</div>
        <div class="lu-hp-method-options">
          <label class="lu-asi-choice${this._hp.choice === 'max'    ? ' selected' : ''}" id="lu-hp-max">
            <input type="radio" name="lu-hp-method" value="max"   ${this._hp.choice === 'max'    ? 'checked' : ''}>
            <div class="lu-asi-label"><strong>Maximum</strong> — ${n} × ${maxHp} = <strong>${n * maxHp}</strong></div>
          </label>
          <label class="lu-asi-choice${this._hp.choice === 'avg'    ? ' selected' : ''}" id="lu-hp-avg">
            <input type="radio" name="lu-hp-method" value="avg"   ${this._hp.choice === 'avg'    ? 'checked' : ''}>
            <div class="lu-asi-label"><strong>Average</strong> — ${n} × ${avgHp} = <strong>${n * avgHp}</strong></div>
          </label>
          <label class="lu-asi-choice${this._hp.choice === 'fixed'  ? ' selected' : ''}" id="lu-hp-fixed">
            <input type="radio" name="lu-hp-method" value="fixed" ${this._hp.choice === 'fixed'  ? 'checked' : ''}>
            <div class="lu-asi-label"><strong>Fixed Average</strong> — ${n} × ${fixedHp} = <strong>${n * fixedHp}</strong></div>
          </label>
          <label class="lu-asi-choice${this._hp.choice === 'roll'   ? ' selected' : ''}" id="lu-hp-roll">
            <input type="radio" name="lu-hp-method" value="roll"  ${this._hp.choice === 'roll'   ? 'checked' : ''}>
            <div class="lu-asi-label"><strong>Roll</strong> — 1d${hitDieFaces}${conStr} per level</div>
          </label>
          <label class="lu-asi-choice${this._hp.choice === 'manual' ? ' selected' : ''}" id="lu-hp-manual">
            <input type="radio" name="lu-hp-method" value="manual"${this._hp.choice === 'manual' ? 'checked' : ''}>
            <div class="lu-asi-label"><strong>Manual</strong> — enter total HP gain
              <input type="number" id="lu-manual-hp-total"
                min="${n}" max="${manualMax}" value="${Math.min(manualMax, Math.max(n, manualDef))}"
                ${this._hp.choice !== 'manual' ? 'disabled' : ''}
                style="width:70px;margin-left:8px;padding:2px 6px;border:1px solid var(--border);border-radius:4px;background:var(--bg-input,var(--parchment));color:var(--ink)">
              <span style="font-size:0.78rem;color:var(--ink-faint);margin-left:4px">(${n}–${manualMax})</span>
            </div>
          </label>
        </div>

        <div id="lu-hp-roll-panel" style="display:${this._hp.choice === 'roll' ? 'block' : 'none'};margin-top:0.75rem;">
          <div id="lu-hp-rolls-list" class="lu-hp-rolls-list"></div>
          <div style="margin-top:0.5rem;display:flex;align-items:center;gap:10px;">
            <button type="button" class="btn btn-sm" id="lu-roll-hp-btn">🎲 Roll</button>
            <span id="lu-roll-progress" style="font-size:0.82rem;color:var(--ink-faint)"></span>
            <button type="button" class="btn btn-sm" id="lu-roll-reset-btn" style="margin-left:auto;font-size:0.78rem;opacity:0.7">↺ Reset</button>
          </div>
        </div>

        <div class="lu-hp-gain" style="margin-top:10px">
          Max HP: ${currentMax} → <strong id="lu-hp-new-total">${currentMax + this._calcHpGain()}</strong>
          <span id="lu-hp-gain-detail" style="font-size:0.8rem;color:var(--ink-faint);margin-left:6px">(+${this._calcHpGain()})</span>
        </div>
      </div>`;

    this._bindHpSection(wrapper, hitDieFaces, conMod, currentMax, n, maxHp, manualMax);
    this._refreshHpRollList(wrapper);
    this._refreshHpProgress(wrapper, n);
  },

  _bindHpSection(wrapper, hitDieFaces, conMod, currentMax, n, maxHp, manualMax) {
    wrapper.querySelectorAll('input[name="lu-hp-method"]').forEach(radio => {
      radio.addEventListener('change', () => {
        wrapper.querySelectorAll('.lu-hp-method-options .lu-asi-choice').forEach(el => el.classList.remove('selected'));
        radio.closest('.lu-asi-choice').classList.add('selected');
        this._hp.choice = radio.value;
        const manualInput = wrapper.querySelector('#lu-manual-hp-total');
        if (manualInput) manualInput.disabled = radio.value !== 'manual';
        const rollPanel = wrapper.querySelector('#lu-hp-roll-panel');
        if (rollPanel) rollPanel.style.display = radio.value === 'roll' ? 'block' : 'none';
        this._refreshHpTotal(wrapper, currentMax);
      });
    });

    // Manual input
    wrapper.querySelector('#lu-manual-hp-total')?.addEventListener('input', e => {
      const val = parseInt(e.target.value) || n;
      const clamped = Math.max(n, Math.min(manualMax, val));
      this._hp.manualValue = clamped;
      this._refreshHpTotal(wrapper, currentMax);
    });

    // Roll button
    wrapper.querySelector('#lu-roll-hp-btn')?.addEventListener('click', () => {
      const needed = this._numLevels();
      if (this._hp.rolls.length >= needed) return;
      const roll = Math.floor(Math.random() * hitDieFaces) + 1;
      const gain = Math.max(1, roll + conMod);
      this._hp.rolls.push({ roll, gain, conMod });
      this._refreshHpRollList(wrapper);
      this._refreshHpProgress(wrapper, needed);
      this._refreshHpTotal(wrapper, currentMax);
    });

    // Reset rolls
    wrapper.querySelector('#lu-roll-reset-btn')?.addEventListener('click', () => {
      this._hp.rolls = [];
      this._refreshHpRollList(wrapper);
      this._refreshHpProgress(wrapper, this._numLevels());
      this._refreshHpTotal(wrapper, currentMax);
    });
  },

  _refreshHpRollList(wrapper) {
    const list = wrapper.querySelector('#lu-hp-rolls-list');
    if (!list) return;
    if (this._hp.rolls.length === 0) {
      list.innerHTML = '';
      return;
    }
    const conStr = r => r.conMod === 0 ? '' : (r.conMod > 0 ? ` +${r.conMod}` : ` ${r.conMod}`);
    list.innerHTML = this._hp.rolls.map((r, i) => `
      <div class="lu-roll-entry">
        <span class="lu-roll-num">Level ${this._startLevel + 1 + i}</span>
        <span class="lu-roll-die">d${r.roll + Math.abs(r.conMod) === r.gain ? '' : ''}${r.roll}</span>
        <span class="lu-roll-con">${conStr(r)}</span>
        <span class="lu-roll-eq">=</span>
        <span class="lu-roll-gain">+${r.gain} HP</span>
      </div>`).join('');
  },

  _refreshHpProgress(wrapper, needed) {
    const done = this._hp.rolls.length;
    const btn  = wrapper.querySelector('#lu-roll-hp-btn');
    const prog = wrapper.querySelector('#lu-roll-progress');
    if (btn)  btn.disabled = done >= needed;
    if (btn)  btn.textContent = done >= needed ? '✓ Done' : `🎲 Roll (${done + 1}/${needed})`;
    if (prog) prog.textContent = done >= needed
      ? `All ${needed} roll${needed !== 1 ? 's' : ''} complete`
      : `${needed - done} roll${needed - done !== 1 ? 's' : ''} remaining`;
  },

  _refreshHpTotal(wrapper, currentMax) {
    const gain = this._calcHpGain();
    const newEl = wrapper.querySelector('#lu-hp-new-total');
    const detEl = wrapper.querySelector('#lu-hp-gain-detail');
    if (newEl) newEl.textContent = gain > 0 ? currentMax + gain : '?';
    if (detEl) detEl.textContent = gain > 0 ? `(+${gain})` : '';
  },

  // Called when levels change without a full modal rebuild
  _updateHpSection() {
    const wrapper = document.getElementById('lu-hp-section-wrapper');
    if (!wrapper) return;
    // Re-render the HP section with updated level count
    this._hp.manualValue = null; // reset so it recalculates default
    this._renderHpSection();
  },

  // ---- Level-down section ----
  _renderLevelDownSection(body) {
    const className = this._getActiveClass();
    const classInfo = className ? getClassInfo(className) : null;
    const hitDieFaces = classInfo?.hitDieFaces || 8;
    const conMod = Sheet.getModFromScore(Sheet.getAbilityScore('con'));
    const currentMax = parseInt(Sheet.lv('hpMax', 0)) || 0;
    const nl = this._newLevel;
    const cl = this._startLevel;

    // Level 1 HP = max hit die + CON mod; levels 2+ = floor(die/2) + 1 + CON mod
    const level1Hp  = Math.max(1, hitDieFaces + conMod);
    const perLevel  = Math.max(1, Math.floor(hitDieFaces / 2) + 1 + conMod);
    const recalcTotal = level1Hp + (nl - 1) * perLevel;
    const recalcDelta = recalcTotal - currentMax;

    this._hp = { choice: 'recalc', rolls: [], manualValue: recalcDelta };

    // Build summary of features being lost
    const lostItems = [];
    const subclassLevel = this.SUBCLASS_LEVELS[className] || 3;
    if (nl < subclassLevel && cl >= subclassLevel) {
      const sc = (Sheet.lv(this._getActiveSubclassKey(), '') || '').trim();
      lostItems.push(`Subclass${sc ? ' (' + sc + ')' : ''}`);
    }
    for (let lvl = nl + 1; lvl <= cl; lvl++) {
      if (this._isAsiLevel(lvl, className)) lostItems.push(`Level ${lvl}: Ability Score Improvement / Feat`);
      if (this._isExpertiseLevel(lvl, className)) lostItems.push(`Level ${lvl}: Expertise`);
    }

    const lostHtml = lostItems.length
      ? `<div class="lu-section">
          <div class="lu-section-title" style="color:var(--red)">Features That Will Be Removed</div>
          <ul class="lu-features-list">${lostItems.map(i => `<li><div class="lu-feature-name">${i}</div></li>`).join('')}</ul>
          <div style="font-size:0.8rem;color:var(--ink-faint);margin-top:0.4rem;">Expertise will be automatically removed. ASI / feat changes must be reverted manually.</div>
        </div>`
      : '';

    body.insertAdjacentHTML('beforeend', lostHtml + `
      <div class="lu-section">
        <div class="lu-section-title">Hit Points</div>
        <div class="lu-hp-method-options">
          <label class="lu-asi-choice" id="lu-hp-none">
            <input type="radio" name="lu-hp-method-down" value="none">
            <div class="lu-asi-label">Don't adjust HP (manual)</div>
          </label>
          <label class="lu-asi-choice selected" id="lu-hp-recalc">
            <input type="radio" name="lu-hp-method-down" value="recalc" checked>
            <div class="lu-asi-label">Recalculate HP for new level</div>
          </label>
        </div>
        <div style="font-size:0.8rem;color:var(--ink-faint);margin-bottom:0.4rem;">
          d${hitDieFaces} hit die, ${conMod >= 0 ? '+' : ''}${conMod} CON mod &mdash;
          Level 1: ${level1Hp} HP, Levels 2+: ${perLevel} HP each
        </div>
        <div class="lu-hp-gain" style="margin-top:8px">
          Max HP: ${currentMax}<span id="lu-hp-arrow-down"> &rarr; <strong>${recalcTotal}</strong></span>
        </div>
      </div>`);

    body.querySelectorAll('input[name="lu-hp-method-down"]').forEach(radio => {
      radio.addEventListener('change', () => {
        body.querySelectorAll('.lu-hp-method-options .lu-asi-choice').forEach(el => el.classList.remove('selected'));
        radio.closest('.lu-asi-choice').classList.add('selected');
        this._hp.choice = radio.value;
        const arrowEl = body.querySelector('#lu-hp-arrow-down');
        if (radio.value === 'none') {
          this._hp.manualValue = 0;
          if (arrowEl) arrowEl.innerHTML = '';
        } else if (radio.value === 'recalc') {
          this._hp.manualValue = recalcDelta;
          if (arrowEl) arrowEl.innerHTML = ` &rarr; <strong>${recalcTotal}</strong>`;
        }
      });
    });
  },

  // ---- Refresh the consolidated subclass feature desc when level range changes ----
  _refreshSubclassDesc() {
    const className = this._getActiveClass();
    const subclassLevel = this.SUBCLASS_LEVELS[className] || 3;
    const chosenSubclass = this._pending[subclassLevel]?.subclass || (Sheet.lv(this._getActiveSubclassKey(), '') || '').trim();
    if (!chosenSubclass) return;

    // Inject/refresh per-level subclass feature sections
    for (let lvl = this._startLevel + 1; lvl <= this._newLevel; lvl++) {
      const sec = document.getElementById(`lu-level-section-${lvl}`);
      if (!sec) continue;

      sec.querySelector('.lu-subclass-features-section')?.remove();

      const feats = this._getSubclassFeaturesAtLevel(chosenSubclass, className, lvl);
      const _hl2 = typeof _highlightSpellKeywords === 'function' ? _highlightSpellKeywords : t => t;
      if (feats.length) {
        const scFeatHtml = feats.map(f => {
          const body = f._isHtml ? f.text : (f.html || f.text || '');
          return `
          <li>
            <div class="lu-feature-name">${f.name}</div>
            ${body ? `<div class="lu-feature-desc lu-feature-desc--html">${body}</div>` : ''}
          </li>`;
        }).join('');
        const scDiv = document.createElement('div');
        scDiv.className = 'lu-section lu-subclass-features-section';
        scDiv.id = `lu-sc-feat-section-${lvl}`;
        scDiv.innerHTML = `<div class="lu-section-title">${chosenSubclass} Features</div><ul class="lu-features-list">${scFeatHtml}</ul>`;
        const asiSection = sec.querySelector(`#lu-asi-section-${lvl}`);
        const expertiseSection = sec.querySelector(`#lu-expertise-section-${lvl}`);
        const insertBefore = asiSection || expertiseSection || null;
        if (insertBefore) sec.insertBefore(scDiv, insertBefore);
        else sec.appendChild(scDiv);
      }
    }
  },

  // ---- Subclass binding ----
  _bindSubclassForLevel(sectionEl, level, existingSubclass) {
    const sel     = sectionEl.querySelector(`#lu-subclass-select-${level}`);
    const desc    = sectionEl.querySelector(`#lu-subclass-desc-${level}`);
    const uaBtn   = sectionEl.querySelector(`#lu-ua-toggle-${level}`);
    if (!sel) return;

    const className = this._getActiveClass();
    const classInfo = className ? getClassInfo(className) : null;

    // Local UA override: starts at the global toggle value
    let localUA = typeof isUAEnabled === 'function' ? isUAEnabled() : true;

    const buildOptions = () => {
      const show24 = typeof is2024Enabled === 'function' ? is2024Enabled() : true;
      const show14 = typeof is2014Enabled === 'function' ? is2014Enabled() : false;
      const subclasses = (classInfo?.subclasses || [])
        .filter(sc => {
          if (sc.source === 'UA2024') return localUA && show24;
          if (typeof is2024Source === 'function' && is2024Source(sc.source)) return show24;
          return show14;
        })
        .sort((a, b) => a.name.localeCompare(b.name));

      const current = sel.value || existingSubclass || '';
      sel.innerHTML = `<option value="">— Select a subclass —</option>` +
        subclasses.map(sc =>
          `<option value="${sc.name}"${sc.name === current ? ' selected' : ''}>${sc.name}${sc.src ? '  [' + sc.src + ']' : ''}</option>`
        ).join('');
    };

    // Initial population
    buildOptions();

    // UA toggle button
    if (uaBtn) {
      uaBtn.addEventListener('click', () => {
        localUA = !localUA;
        uaBtn.classList.toggle('active', localUA);
        uaBtn.title = localUA ? 'UA subclasses shown — click to hide' : 'Click to show Unearthed Arcana subclasses';
        buildOptions();
      });
    }

    sel.addEventListener('change', () => {
      if (!this._pending[level]) this._pending[level] = {};
      this._pending[level].subclass = sel.value || existingSubclass || null;

      // Re-render spell/cantrip pickers so subclass-granted spells update their warning badges
      (this._preparedRenderers || []).forEach(fn => fn());
      (this._cantripRenderers || []).forEach(fn => fn());

      // Remove generic "Subclass Feature" placeholders and inject per-level subclass features
      const chosenSubclass = sel.value || existingSubclass || '';

      const injectSubclassFeatures = (sec, secLevel) => {
        // Remove generic placeholder list items
        sec.querySelectorAll('.lu-feature-name').forEach(el => {
          if (/subclass feature/i.test(el.textContent)) el.closest('li')?.remove();
        });
        // Remove old injected subclass feature section (if any)
        sec.querySelector('.lu-subclass-features-section')?.remove();
        // Inject new subclass feature section
        if (chosenSubclass) {
          const feats = this._getSubclassFeaturesAtLevel(chosenSubclass, className, secLevel);
          if (feats.length) {
            const _hl2 = typeof _highlightSpellKeywords === 'function' ? _highlightSpellKeywords : t => t;
            const scFeatHtml = feats.map(f => {
              const body = f._isHtml ? f.text : (f.html || f.text || '');
              return `
              <li>
                <div class="lu-feature-name">${f.name}</div>
                ${body ? `<div class="lu-feature-desc lu-feature-desc--html">${body}</div>` : ''}
              </li>`;
            }).join('');
            const scDiv = document.createElement('div');
            scDiv.className = 'lu-section lu-subclass-features-section';
            scDiv.id = `lu-sc-feat-section-${secLevel}`;
            scDiv.innerHTML = `<div class="lu-section-title">${chosenSubclass} Features</div><ul class="lu-features-list">${scFeatHtml}</ul>`;
            const asiSection = sec.querySelector(`#lu-asi-section-${secLevel}`);
            const expertiseSection = sec.querySelector(`#lu-expertise-section-${secLevel}`);
            const subclassSection = sec.querySelector(`#lu-subclass-section-${secLevel}`);
            const insertBefore = asiSection || expertiseSection || null;
            if (insertBefore) sec.insertBefore(scDiv, insertBefore);
            else if (subclassSection) subclassSection.insertAdjacentElement('afterend', scDiv);
            else sec.appendChild(scDiv);
          }
        }
      };

      document.querySelectorAll('[id^="lu-level-section-"]').forEach(sec => {
        const secLevel = parseInt(sec.id.replace('lu-level-section-', ''));
        injectSubclassFeatures(sec, secLevel);
        this._injectFightingStylePicker(sec, secLevel, className, chosenSubclass, true);
        this._injectSubclassSpellPicksSections(sec, secLevel, className, chosenSubclass, true);
      });

      // Clear consolidated desc (features are shown per-level above)
      if (desc) desc.innerHTML = '';
    });
  },

  // ---- ASI binding (2 options: ASI with +/- buttons, or Feat) ----
  _bindAsiLogicForLevel(sectionEl, level) {
    const typeRadios = sectionEl.querySelectorAll(`input[name="lu-asi-type-${level}"]`);
    const asiPanel  = sectionEl.querySelector(`#lu-asi-points-${level}`);
    const featPanel = sectionEl.querySelector(`#lu-asi-feat-${level}`);

    // Track deltas per ability
    const deltas = {};
    Sheet.ABILITIES.forEach(ab => { deltas[ab] = 0; });
    let totalSpent = 0;

    typeRadios.forEach(radio => {
      radio.addEventListener('change', () => {
        sectionEl.querySelectorAll('.lu-asi-options .lu-asi-choice').forEach(el => el.classList.remove('selected'));
        radio.closest('.lu-asi-choice').classList.add('selected');
        if (asiPanel)  asiPanel.style.display  = radio.value === 'asi'  ? 'block' : 'none';
        if (featPanel) featPanel.style.display = radio.value === 'feat' ? 'block' : 'none';
        if (!this._pending[level]) this._pending[level] = {};
        this._pending[level].asi = { type: radio.value };
        // Reset deltas when switching types
        Sheet.ABILITIES.forEach(ab => { deltas[ab] = 0; });
        totalSpent = 0;
        Sheet.ABILITIES.forEach(ab => {
          const valEl   = sectionEl.querySelector(`#lu-ab-val-${level}-${ab}`);
          const deltaEl = sectionEl.querySelector(`#lu-ab-delta-${level}-${ab}`);
          const cardEl  = sectionEl.querySelector(`#lu-ab-card-${level}-${ab}`);
          if (valEl)   valEl.textContent = this._getPendingScore(ab, level);
          if (deltaEl) { deltaEl.textContent = ''; deltaEl.className = 'lu-ab-card-delta'; }
          if (cardEl)  cardEl.classList.remove('lu-ab-card--raised');
        });
        const pipsEl = sectionEl.querySelector(`#lu-asi-pts-left-${level}`);
        if (pipsEl) pipsEl.innerHTML = '<span class="lu-pip lu-pip--full"></span><span class="lu-pip lu-pip--full"></span>';
      });
    });

    // +/- stepper buttons for ASI
    sectionEl.querySelectorAll('.lu-ab-stepper-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const ab  = btn.dataset.ab;
        const dir = parseInt(btn.dataset.dir);
        const newDelta = deltas[ab] + dir;
        const newTotal = totalSpent + dir;
        if (newTotal < 0 || newTotal > 2) return;
        if (newDelta < 0 || newDelta > 2) return;
        if (this._getPendingScore(ab, level) + newDelta > 20) return;
        deltas[ab] = newDelta;
        totalSpent = newTotal;

        const valEl   = sectionEl.querySelector(`#lu-ab-val-${level}-${ab}`);
        const deltaEl = sectionEl.querySelector(`#lu-ab-delta-${level}-${ab}`);
        const cardEl  = sectionEl.querySelector(`#lu-ab-card-${level}-${ab}`);
        if (valEl) {
          const base = this._getPendingScore(ab, level);
          valEl.textContent = base + newDelta;
        }
        if (deltaEl) {
          deltaEl.textContent = newDelta > 0 ? `+${newDelta}` : '';
          deltaEl.className = `lu-ab-card-delta${newDelta > 0 ? ' lu-ab-card-delta--active' : ''}`;
        }
        if (cardEl) cardEl.classList.toggle('lu-ab-card--raised', newDelta > 0);

        // Update pip indicators
        const pipsEl = sectionEl.querySelector(`#lu-asi-pts-left-${level}`);
        if (pipsEl) {
          const left = 2 - totalSpent;
          pipsEl.innerHTML = [0,1].map(i =>
            `<span class="lu-pip${i < left ? ' lu-pip--full' : ' lu-pip--empty'}"></span>`
          ).join('');
        }

        if (!this._pending[level]) this._pending[level] = {};
        this._pending[level].asi = { type: 'asi', deltas: { ...deltas } };
        this._updateHpSection();
      });
    });

    // Feat search input
    const featInput = sectionEl.querySelector(`#lu-feat-input-${level}`);
    if (featInput) {
      featInput.addEventListener('input', e => {
        const val  = e.target.value;
        const parts = val.includes(' — ') ? val.split(' — ') : [val];
        const name = parts[0].trim();
        const src  = parts[1]?.trim() || null;
        if (!this._pending[level]) this._pending[level] = {};
        this._pending[level].asi = { type: 'feat', feat: name, featAbility: null };

        // Check if this feat has an ability bonus and render picker
        const abilityPanel = sectionEl.querySelector(`#lu-feat-ability-panel-${level}`);
        const abilityGrid  = sectionEl.querySelector(`#lu-feat-ability-grid-${level}`);
        if (!abilityPanel || !abilityGrid) return;

        const featInfo = typeof getFeatInfo === 'function' ? getFeatInfo(name, src) : null;

        // Prerequisite check — warn + require acknowledgment if unmet (homebrew override)
        const prereqEl = sectionEl.querySelector(`#lu-feat-prereq-${level}`);
        if (prereqEl) {
          const pr = featInfo ? this._evalFeatPrereqs(featInfo, level) : { met: true, unmet: [] };
          if (!pr.met) {
            this._pending[level].asi.prereqOverride = false;
            prereqEl.style.display = 'block';
            prereqEl.innerHTML = `
              <div class="lu-feat-prereq-warn">
                <span class="lu-feat-prereq-icon">⚠</span>
                <div>
                  <div class="lu-feat-prereq-title">You don't meet this feat's prerequisite${pr.unmet.length > 1 ? 's' : ''}:</div>
                  <ul class="lu-feat-prereq-list">${pr.unmet.map(u => `<li>${u}</li>`).join('')}</ul>
                  <label class="lu-feat-prereq-ack">
                    <input type="checkbox" id="lu-feat-prereq-ack-${level}">
                    <span>I understand my character doesn't qualify, but I want to take it anyway (homebrew).</span>
                  </label>
                </div>
              </div>`;
            const ack = prereqEl.querySelector(`#lu-feat-prereq-ack-${level}`);
            ack.addEventListener('change', () => {
              if (this._pending[level]?.asi) this._pending[level].asi.prereqOverride = ack.checked;
            });
          } else {
            prereqEl.style.display = 'none';
            prereqEl.innerHTML = '';
            if (this._pending[level]?.asi) this._pending[level].asi.prereqOverride = true;
          }
        }

        // Show/update feat description
        const descEl = sectionEl.querySelector(`#lu-feat-desc-${level}`);
        if (descEl) {
          if (featInfo?.description) {
            descEl.innerHTML = `
              <div class="lu-feat-desc-header">
                <span class="lu-feat-desc-name">${featInfo.name}</span>
                ${featInfo.category ? `<span class="lu-feat-desc-cat">${featInfo.category}</span>` : ''}
                ${featInfo.src ? `<span class="lu-feat-desc-src">${featInfo.src}</span>` : ''}
              </div>
              <div class="lu-feat-desc-body">${featInfo.description}</div>`;
            descEl.style.display = 'block';
          } else {
            descEl.style.display = 'none';
            descEl.innerHTML = '';
          }
        }

        const customConfig = ClassResources?.FEAT_CUSTOM_CHOICES?.[name];
        // 2014 feats with metamagic custom choices grant +1 to any ability
        const rawAllowed = featInfo?.ability?.length ? this._parseFeatAbilities(featInfo.ability) : [];
        const allowed = rawAllowed.length === 0 && customConfig?.type === 'metamagic'
          ? ['str', 'dex', 'con', 'int', 'wis', 'cha']
          : rawAllowed;

        if (allowed.length) {
          abilityPanel.style.display = 'block';
          abilityGrid.className = 'lu-feat-ab-cards';
          abilityGrid.innerHTML = allowed.map(ab => {
            const score = this._getPendingScore(ab, level);
            const atCap = score >= 20;
            return `
            <div class="lu-feat-ab-card${atCap ? ' lu-feat-ab-card--capped' : ''}" data-ab="${ab}">
              <div class="lu-feat-ab-card-name">${ab.toUpperCase()}</div>
              ${atCap
                ? `<div class="lu-feat-ab-card-score">${score} <span class="lu-feat-ab-arrow" style="color:var(--ink-faint)">—</span> <span style="color:var(--ink-faint);font-size:0.8rem">at max</span></div>
                   <div class="lu-feat-ab-card-tag" style="background:var(--parchment-dk);color:var(--ink-faint)">cap</div>`
                : `<div class="lu-feat-ab-card-score">${score} <span class="lu-feat-ab-arrow">→</span> <span class="lu-feat-ab-new">${score + 1}</span></div>
                   <div class="lu-feat-ab-card-tag">+1</div>`
              }
            </div>`;
          }).join('');

          // Bind feat ability cards — only one can be selected, capped abilities are inert
          const selectableCards = [...abilityGrid.querySelectorAll('.lu-feat-ab-card:not(.lu-feat-ab-card--capped)')];

          // If only one option, auto-select it with no way to deselect
          if (selectableCards.length === 1) {
            selectableCards[0].classList.add('selected');
            this._pending[level].asi.featAbility = selectableCards[0].dataset.ab;
          }

          selectableCards.forEach(card => {
            card.addEventListener('click', () => {
              // Single option: clicking does nothing (already locked in)
              if (selectableCards.length === 1) return;
              const ab = card.dataset.ab;
              const isSelected = this._pending[level]?.asi?.featAbility === ab;
              abilityGrid.querySelectorAll('.lu-feat-ab-card').forEach(c => c.classList.remove('selected'));
              if (!isSelected) {
                card.classList.add('selected');
                this._pending[level].asi.featAbility = ab;
              } else {
                this._pending[level].asi.featAbility = null;
              }
              this._updateHpSection();
            });
          });
        } else {
          abilityPanel.style.display = 'none';
          if (this._pending[level]?.asi) this._pending[level].asi.featAbility = null;
        }

        // Check if this feat has spell choices
        const spellPanel = sectionEl.querySelector(`#lu-feat-spell-panel-${level}`);
        if (spellPanel) {
          const spellConfig = ClassResources?.FEAT_SPELL_CHOICES?.[name];
          if (spellConfig) {
            spellPanel.style.display = 'block';
            spellPanel.innerHTML = '';
            this._pending[level].asi.featSpells = [];
            this._pending[level].asi.featSpellClass = '';

            // Reuse Sheet's spell picker builder via a simpler inline version
            const chosenSpells = [];
            const buildLuPickers = (selectedClass) => {
              spellPanel.innerHTML = '';

              if (spellConfig.requireClassPick) {
                const classRow = document.createElement('div');
                classRow.className = 'feat-spell-class-row';
                classRow.innerHTML = `<label class="feat-spell-label">Spell Class:</label>`;
                const select = document.createElement('select');
                select.className = 'feat-spell-class-select';
                select.innerHTML = `<option value="">Choose class...</option>` +
                  spellConfig.classOptions.map(c =>
                    `<option value="${c}" ${c === selectedClass ? 'selected' : ''}>${c}</option>`
                  ).join('');
                select.addEventListener('change', () => {
                  chosenSpells.length = 0;
                  this._pending[level].asi.featSpellClass = select.value;
                  this._pending[level].asi.featSpells = [];
                  buildLuPickers(select.value);
                });
                classRow.appendChild(select);
                spellPanel.appendChild(classRow);
              }

              if (spellConfig.autoSpells?.length) {
                const autoDiv = document.createElement('div');
                autoDiv.className = 'feat-spell-auto-row';
                autoDiv.innerHTML = `<span class="feat-spell-label">Always prepared:</span> ${
                  spellConfig.autoSpells.map(s => `<span class="feat-spell-tag feat-spell-auto">${s}</span>`).join('')
                }`;
                spellPanel.appendChild(autoDiv);
              }

              (spellConfig.picks || []).forEach((pickDef, pickIdx) => {
                const pool = ClassResources.getFeatSpellPool(pickDef, selectedClass);
                const section = document.createElement('div');
                section.className = 'feat-spell-pick-section';

                const label = document.createElement('div');
                label.className = 'feat-spell-pick-label';
                label.textContent = pickDef.label || `Choose ${pickDef.count} spell(s)`;
                section.appendChild(label);

                const prevCount = spellConfig.picks.slice(0, pickIdx).reduce((s, p) => s + p.count, 0);
                const mySpells = chosenSpells.slice(prevCount, prevCount + pickDef.count);

                const tagsDiv = document.createElement('div');
                tagsDiv.className = 'feat-spell-selected-tags';
                mySpells.forEach((spellName, i) => {
                  const tag = document.createElement('span');
                  tag.className = 'feat-spell-tag';
                  tag.innerHTML = `${spellName} <button class="feat-spell-tag-remove" title="Remove">&times;</button>`;
                  tag.querySelector('.feat-spell-tag-remove').addEventListener('click', () => {
                    chosenSpells.splice(prevCount + i, 1);
                    this._pending[level].asi.featSpells = [...chosenSpells];
                    buildLuPickers(selectedClass);
                  });
                  tagsDiv.appendChild(tag);
                });
                section.appendChild(tagsDiv);

                if (mySpells.length < pickDef.count && pool.length) {
                  const searchWrap = document.createElement('div');
                  searchWrap.className = 'feat-spell-search-wrap';
                  const input = document.createElement('input');
                  input.type = 'text';
                  input.className = 'feat-spell-search';
                  input.placeholder = `Search ${pickDef.label || 'spells'}...`;
                  const dropdown = document.createElement('div');
                  dropdown.className = 'feat-spell-dropdown';

                  const renderDropdown = (filter) => {
                    const query = (filter || '').toLowerCase();
                    const filtered = pool.filter(s =>
                      s.name.toLowerCase().includes(query) &&
                      !chosenSpells.some(c => c.toLowerCase() === s.name.toLowerCase())
                    ).slice(0, 30);
                    dropdown.innerHTML = '';
                    if (!filtered.length) {
                      dropdown.innerHTML = '<div class="feat-spell-dd-empty">No matches</div>';
                      return;
                    }
                    filtered.forEach(spell => {
                      const item = document.createElement('div');
                      item.className = 'feat-spell-dd-item';
                      item.innerHTML = `<span class="feat-spell-dd-name">${spell.name}</span>
                        <span class="feat-spell-dd-meta">${spell._schoolName} · ${spell._src || ''}</span>`;
                      item.addEventListener('click', () => {
                        chosenSpells.splice(prevCount + mySpells.length, 0, spell.name);
                        this._pending[level].asi.featSpells = [...chosenSpells];
                        buildLuPickers(selectedClass);
                      });
                      dropdown.appendChild(item);
                    });
                  };

                  input.addEventListener('input', () => { dropdown.style.display = 'block'; renderDropdown(input.value); });
                  input.addEventListener('focus', () => { dropdown.style.display = 'block'; renderDropdown(input.value); });
                  document.addEventListener('click', (e) => {
                    if (!searchWrap.contains(e.target)) dropdown.style.display = 'none';
                  });

                  searchWrap.appendChild(input);
                  searchWrap.appendChild(dropdown);
                  section.appendChild(searchWrap);
                }

                spellPanel.appendChild(section);
              });
            };

            buildLuPickers('');
          } else {
            spellPanel.style.display = 'none';
            spellPanel.innerHTML = '';
          }
        }

        // Check if this feat requires a spellcasting ability choice
        const psionicPanel = sectionEl.querySelector(`#lu-feat-psionic-panel-${level}`);
        if (psionicPanel) {
          const customConfig = ClassResources?.FEAT_CUSTOM_CHOICES?.[name];
          if (customConfig?.type === 'spellAbility') {
            psionicPanel.style.display = 'block';
            psionicPanel.innerHTML = `<div class="lu-feat-psionic-label">${customConfig.label || 'Spellcasting Ability'} <span style="font-size:0.8rem;color:var(--ink-faint)">(Choose one)</span></div>
              <div class="lu-feat-psionic-hint" style="font-size:0.8rem;color:var(--ink-faint);margin-bottom:6px">${customConfig.hint || ''}</div>`;
            if (this._pending[level]?.asi) this._pending[level].asi.psionicAbility = null;
            const abGrid = document.createElement('div');
            abGrid.className = 'lu-feat-ab-cards';
            [['int', 'INT', 'Intelligence'], ['wis', 'WIS', 'Wisdom'], ['cha', 'CHA', 'Charisma']].forEach(([key, abbr, label]) => {
              const card = document.createElement('div');
              card.className = 'lu-feat-ab-card';
              card.dataset.ab = key;
              card.innerHTML = `<div class="lu-feat-ab-card-name">${abbr}</div><div class="lu-feat-ab-card-score" style="font-size:0.8rem">${label}</div>`;
              card.addEventListener('click', () => {
                abGrid.querySelectorAll('.lu-feat-ab-card').forEach(c => c.classList.remove('selected'));
                card.classList.add('selected');
                if (this._pending[level]?.asi) this._pending[level].asi.psionicAbility = key;
              });
              abGrid.appendChild(card);
            });
            psionicPanel.appendChild(abGrid);
          } else {
            psionicPanel.style.display = 'none';
            psionicPanel.innerHTML = '';
            if (this._pending[level]?.asi) delete this._pending[level].asi.psionicAbility;
          }
        }

        // Check if this feat requires metamagic choices (e.g. Metamagic Adept)
        const metamagicPanel = sectionEl.querySelector(`#lu-feat-metamagic-panel-${level}`);
        if (metamagicPanel) {
          if (customConfig?.type === 'metamagic') {
            const mmOptions = ClassResources?.METAMAGIC_OPTIONS || [];
            const count = customConfig.count || 2;
            // Exclude options already taken by Sorcerer class metamagic
            const classChosen = Sheet.lv('charMetamagic', []) || [];
            const available = mmOptions.filter(o => !classChosen.includes(o.name));

            metamagicPanel.style.display = 'block';
            metamagicPanel.innerHTML = `
              <div class="lu-feat-psionic-label">${customConfig.label} <span style="font-size:0.8rem;color:var(--ink-faint)">(Choose ${count})</span></div>
              <div class="lu-feat-psionic-hint" style="font-size:0.8rem;color:var(--ink-faint);margin-bottom:8px">${customConfig.hint || ''}</div>
              <div class="lu-feat-mm-pick-list"></div>`;

            if (this._pending[level]?.asi) this._pending[level].asi.metamagicChoices = [];
            const listEl = metamagicPanel.querySelector('.lu-feat-mm-pick-list');

            const renderFeatMmList = () => {
              listEl.innerHTML = '';
              available.forEach(opt => {
                const chosen = this._pending[level]?.asi?.metamagicChoices || [];
                const isChosen = chosen.includes(opt.name);
                const atMax = !isChosen && chosen.length >= count;
                const row = document.createElement('div');
                row.style.cssText = 'display:flex;gap:8px;align-items:flex-start;padding:4px 6px;border-radius:4px;cursor:pointer;' + (isChosen ? 'background:var(--accent-faint,rgba(139,90,43,0.12))' : '');
                if (atMax) row.style.opacity = '0.45';
                row.innerHTML = `
                  <input type="checkbox" ${isChosen ? 'checked' : ''} ${atMax ? 'disabled' : ''} style="margin-top:3px;flex-shrink:0">
                  <div>
                    <div style="font-weight:600;font-size:0.85rem">${opt.name} <span style="font-weight:400;color:var(--ink-faint)">(${opt.cost} SP)</span></div>
                    <div style="font-size:0.78rem;color:var(--ink-light)">${opt.text}</div>
                  </div>`;
                const cb = row.querySelector('input');
                cb.addEventListener('change', () => {
                  if (!this._pending[level].asi.metamagicChoices) this._pending[level].asi.metamagicChoices = [];
                  if (cb.checked) {
                    if (this._pending[level].asi.metamagicChoices.length >= count) { cb.checked = false; return; }
                    this._pending[level].asi.metamagicChoices.push(opt.name);
                  } else {
                    this._pending[level].asi.metamagicChoices = this._pending[level].asi.metamagicChoices.filter(n => n !== opt.name);
                  }
                  renderFeatMmList();
                });
                listEl.appendChild(row);
              });
            };
            renderFeatMmList();
          } else {
            metamagicPanel.style.display = 'none';
            metamagicPanel.innerHTML = '';
            if (this._pending[level]?.asi) delete this._pending[level].asi.metamagicChoices;
          }
        }
      });
    }
  },

  // ---- Expertise binding ----
  _bindExpertiseForLevel(sectionEl, level) {
    const className = this._getActiveClass();
    const maxPicks = this._expertiseCount(className);
    const checkboxes = sectionEl.querySelectorAll('.lu-expertise-cb');
    checkboxes.forEach(cb => {
      cb.addEventListener('change', () => {
        const chosen = [...sectionEl.querySelectorAll('.lu-expertise-cb:checked')].map(c => c.value);
        if (chosen.length > maxPicks) {
          cb.checked = false;
          return;
        }
        if (!this._pending[level]) this._pending[level] = {};
        this._pending[level].expertise = chosen;
        const leftEl = sectionEl.querySelector(`#lu-expertise-left-${level}`);
        if (leftEl) leftEl.textContent = maxPicks - chosen.length;
        // Disable unchecked boxes when maxPicks are selected
        checkboxes.forEach(other => {
          if (!other.checked) other.disabled = chosen.length >= maxPicks;
        });
      });
    });

  },

  // ---- Psionic Discipline binding ----
  _bindDisciplinesForLevel(sectionEl, level) {
    const gainCount = level === 2 ? 2 : 1;
    const _getTip = () => {
      let t = document.getElementById('lu-discipline-tooltip');
      if (!t) {
        t = document.createElement('div');
        t.id = 'lu-discipline-tooltip';
        t.className = 'wiz-spell-tooltip';
        t.style.maxWidth = '340px';
        document.body.appendChild(t);
      }
      return t;
    };
    sectionEl.querySelectorAll('.lu-discipline-label').forEach(lbl => {
      const rawText = lbl.dataset.disciplineText || '';
      const name = lbl.querySelector('input')?.value || '';
      lbl.addEventListener('mouseenter', e => {
        const tip = _getTip();
        const highlighted = typeof _highlightSpellKeywords === 'function'
          ? _highlightSpellKeywords(_highlightPsionicKeywords(rawText))
          : rawText;
        tip.innerHTML = `<div class="wiz-tip-header"><span class="wiz-tip-name">${name}</span><span class="wiz-tip-level">Psionic Discipline</span></div><div class="wiz-tip-body">${highlighted}</div>`;
        tip.style.display = 'block';
        if (typeof _positionSpellTooltip === 'function') _positionSpellTooltip(tip, e);
      });
      lbl.addEventListener('mousemove', e => {
        const tip = document.getElementById('lu-discipline-tooltip');
        if (tip && typeof _positionSpellTooltip === 'function') _positionSpellTooltip(tip, e);
      });
      lbl.addEventListener('mouseleave', () => {
        const tip = document.getElementById('lu-discipline-tooltip');
        if (tip) tip.style.display = 'none';
      });
    });
    const disciplineCbs = sectionEl.querySelectorAll('.lu-discipline-cb');
    disciplineCbs.forEach(cb => {
      cb.addEventListener('change', () => {
        const lvl = parseInt(cb.dataset.level);
        const chosen = [...sectionEl.querySelectorAll('.lu-discipline-cb:checked')].map(c => c.value);
        if (chosen.length > gainCount) { cb.checked = false; return; }
        if (!this._pending[lvl]) this._pending[lvl] = {};
        this._pending[lvl].psionicDisciplines = chosen;
        const leftEl = sectionEl.querySelector(`#lu-discipline-left-${lvl}`);
        if (leftEl) leftEl.textContent = gainCount - chosen.length;
        disciplineCbs.forEach(other => {
          if (!other.checked) other.disabled = chosen.length >= gainCount;
        });
      });
    });
  },

  // ---- Confirm ----
  confirm() {
    // Save current tab, then process every tab that has a pending level change
    const _activeNow = this._getActiveClass();
    this._statsByClass[_activeNow] = {
      pending:    this._pending,
      hp:         { ...this._hp, rolls: [...this._hp.rolls] },
      newLevel:   this._newLevel,
      startLevel: this._startLevel,
    };
    const tabs = Object.entries(this._statsByClass).filter(([, s]) => s.newLevel !== s.startLevel);
    if (tabs.length === 0) { this.close(); return; }
    const primaryClass = CharStore.lv('charClass', '');

    for (const [cls, tabState] of tabs) {
      this._activeClassTab = cls;
      this._pending    = tabState.pending;
      this._hp         = tabState.hp;
      this._newLevel   = tabState.newLevel;
      this._startLevel = tabState.startLevel;

      const newLevel     = this._newLevel;
      const currentLevel = this._startLevel;
      const className    = cls;
      const classInfo    = className ? getClassInfo(className) : null;
      const isLevelDown  = newLevel < currentLevel;

    if (isLevelDown) {
      if (this._hp.choice !== 'none' && this._hp.manualValue) {
        const currentMax = parseInt(Sheet.lv('hpMax', 0)) || 0;
        const newMax = Math.max(1, currentMax + this._hp.manualValue);
        const hpMaxEl = document.getElementById('hpMax');
        if (hpMaxEl) hpMaxEl.value = newMax;
        Sheet.sv('hpMax', newMax);
      }
      // Clear subclass if dropping below its unlock level
      const subclassLevel = this.SUBCLASS_LEVELS[className] || 3;
      if (newLevel < subclassLevel) {
        const subInput = document.getElementById('charSubclass');
        if (subInput) subInput.value = '';
        Sheet.sv('charSubclass', '');
        // Clear subclass-granted mechanical bonuses
        Sheet.sv('subclassSpeedBonus', 0);
        Sheet.sv('subclassUnarmoredDefense', null);
        Sheet._unarmoredACActive = false;
        if (typeof Sheet.updateSubclassAccess === 'function') Sheet.updateSubclassAccess();
      }
      // Remove expertise gained at removed levels
      for (let lvl = newLevel + 1; lvl <= currentLevel; lvl++) {
        if (this._isExpertiseLevel(lvl, className)) {
          Sheet.SKILLS.forEach(s => {
            if (Sheet.lv(`skillExpert_${s.key}`, false)) {
              Sheet.sv(`skillExpert_${s.key}`, false);
              const el = document.getElementById(`skillExpert_${s.key}`);
              if (el) el.checked = false;
            }
          });
        }
      }
      // Ranger: pop Favored Enemy / Favored Terrain choices gained at removed levels
      if (className === 'Ranger') {
        const dropEnemies = [1, 6, 14].filter(l => l > newLevel && l <= currentLevel).length;
        if (dropEnemies) {
          const list = Sheet.lv('favoredEnemies', []) || [];
          Sheet.sv('favoredEnemies', list.slice(0, Math.max(0, list.length - dropEnemies)));
        }
        const dropTerrains = [1, 6, 10].filter(l => l > newLevel && l <= currentLevel).length;
        if (dropTerrains) {
          const list = Sheet.lv('favoredTerrains', []) || [];
          Sheet.sv('favoredTerrains', list.slice(0, Math.max(0, list.length - dropTerrains)));
        }
        // Remove base Fighting Style feat if dropping below the grant level
        const fsLevel = classInfo?.fightingStyleLevel || 0;
        if (fsLevel && newLevel < fsLevel && typeof Sheet.removeFeat === 'function') {
          const styles = typeof getFightingStyles === 'function' ? getFightingStyles(className) : [];
          (Sheet.lv('feats', []) || []).slice().forEach(f => {
            const nm = (typeof f === 'string' ? f : f.name);
            if (styles.some(s => s.name.toLowerCase() === nm.toLowerCase())) Sheet.removeFeat(f);
          });
        }
      }
    } else {
      // Validate per-level choices
      for (let lvl = currentLevel + 1; lvl <= newLevel; lvl++) {
        const p = this._pending[lvl] || {};
        const subclassLevel = this.SUBCLASS_LEVELS[className] || 3;
        const showsSubclass = lvl === subclassLevel && classInfo?.subclasses?.length > 0;
        const existingSubclass = (Sheet.lv(this._getActiveSubclassKey(), '') || '').trim();
        if (showsSubclass && !p.subclass && !existingSubclass) {
          alert(`Please choose a subclass at level ${lvl} before confirming.`); return;
        }
        if (this._isAsiLevel(lvl, className)) {
          if (!p.asi?.type) { alert(`Please make an ASI choice for level ${lvl}.`); return; }
          if (p.asi.type === 'asi') {
            const total = Object.values(p.asi.deltas || {}).reduce((s, v) => s + v, 0);
            if (total < 2) { alert(`Please spend all 2 ASI points at level ${lvl}.`); return; }
          }
          if (p.asi.type === 'feat' && !p.asi.feat) { alert(`Please select a feat for level ${lvl}.`); return; }
          if (p.asi.type === 'feat' && p.asi.feat) {
            const fi = typeof getFeatInfo === 'function' ? getFeatInfo(p.asi.feat) : null;
            // Prerequisite gate — allow override only if the user acknowledged it (homebrew)
            const pr = fi ? this._evalFeatPrereqs(fi, lvl) : { met: true, unmet: [] };
            if (!pr.met && !p.asi.prereqOverride) {
              alert(`"${p.asi.feat}" requires ${pr.unmet.join('; ')} at level ${lvl}.\n\nTick the acknowledgment box under the feat to take it anyway (homebrew).`);
              return;
            }
            const abilOptions = fi?.ability?.length ? this._parseFeatAbilities(fi.ability) : [];
            const nonCapped = abilOptions.filter(ab => Sheet.getAbilityScore(ab) < 20);
            // For metamagic feats with no ability data, all 6 are valid — treat as requiring a choice
            const mmCfg = ClassResources?.FEAT_CUSTOM_CHOICES?.[p.asi.feat];
            const effectiveNonCapped = nonCapped.length === 0 && mmCfg?.type === 'metamagic'
              ? ['str', 'dex', 'con', 'int', 'wis', 'cha'].filter(ab => Sheet.getAbilityScore(ab) < 20)
              : nonCapped;
            if (effectiveNonCapped.length > 1 && !p.asi.featAbility) {
              alert(`Please select an ability score bonus for your feat at level ${lvl}.`); return;
            }
            // Validate metamagic choices
            if (mmCfg?.type === 'metamagic') {
              const needed = mmCfg.count || 2;
              if (!p.asi.metamagicChoices || p.asi.metamagicChoices.length < needed) {
                alert(`Please choose ${needed} Metamagic options for your feat at level ${lvl}.`); return;
              }
            }
          }
        }
        if (this._isExpertiseLevel(lvl, className)) {
          const needed = this._expertiseCount(className);
          if (!p.expertise || p.expertise.length < needed) {
            alert(`Please select ${needed} skill${needed > 1 ? 's' : ''} for Expertise at level ${lvl}.`); return;
          }
        }
        // Spellbook spells — must pick the required number
        const _classInfoLu = classInfo || (className ? getClassInfo(className) : null);
        if (_classInfoLu?.spellbookSpellsPerLevel && lvl > 1) {
          const needed = _classInfoLu.spellbookSpellsPerLevel;
          if (!p.newSpells || p.newSpells.length < needed) {
            alert(`Please choose ${needed} new spellbook spell${needed > 1 ? 's' : ''} at level ${lvl}.`); return;
          }
        }
        // Additional Fighting Style — must pick one if section was shown
        if (p.additionalFightingStyle === null && document.getElementById(`lu-add-fs-section-${lvl}`)) {
          alert(`Please choose an Additional Fighting Style at level ${lvl}.`); return;
        }
        // Base Fighting Style — must pick one if section was shown
        if (!p.fightingStyle && document.getElementById(`lu-base-fs-section-${lvl}`)) {
          alert(`Please choose a Fighting Style at level ${lvl}.`); return;
        }
        // Favored Enemy — must pick one (or enter custom) if section was shown
        if (!p.favoredEnemy && document.getElementById(`lu-fav-enemy-section-${lvl}`)) {
          alert(`Please choose a Favored Enemy at level ${lvl}.`); return;
        }
        // Favored Terrain — must pick one (or enter custom) if section was shown
        if (!p.favoredTerrain && document.getElementById(`lu-fav-terrain-section-${lvl}`)) {
          alert(`Please choose a Favored Terrain at level ${lvl}.`); return;
        }
        // Cantrip gain — must pick the required number
        if (_classInfoLu?.cantripProgression && lvl > 1) {
          const prevC = _classInfoLu.cantripProgression[lvl - 2] ?? 0;
          const newC = _classInfoLu.cantripProgression[lvl - 1] ?? 0;
          const gain = newC - prevC;
          if (gain > 0 && (!p.newCantrips || p.newCantrips.length < gain)) {
            alert(`Please choose ${gain} new cantrip${gain > 1 ? 's' : ''} at level ${lvl}.`); return;
          }
        }
        // Cantrip swap — if one side is set, both must be
        if (_classInfoLu?.cantripSwapAllowed && lvl > 1) {
          if (p.cantripSwapOut && !p.cantripSwapIn) {
            alert(`Please choose a replacement cantrip at level ${lvl}.`); return;
          }
        }
        // Metamagic gain — must pick required number
        const mmGainNeeded = (className === 'Sorcerer' && (lvl === 2 || lvl === 10 || lvl === 17)) ? 2 : 0;
        if (mmGainNeeded > 0 && (!p.newMetamagic || p.newMetamagic.length < mmGainNeeded)) {
          alert(`Please choose ${mmGainNeeded} Metamagic options at level ${lvl}.`); return;
        }
        // Metamagic swap — if one side is set, both must be
        if (className === 'Sorcerer' && lvl >= 2 && p.mmSwapOut && !p.mmSwapIn) {
          alert(`Please choose a replacement Metamagic option at level ${lvl}.`); return;
        }
        // Prepared/known spell gain — must pick the required number
        const _spellProg = _classInfoLu?.preparedSpellsProgression || _classInfoLu?.spellsKnownProgression;
        if (_spellProg && !_classInfoLu?.spellbookSpellsPerLevel && lvl > 1) {
          const prevMax = _spellProg[lvl - 2] ?? 0;
          const newMax = _spellProg[lvl - 1] ?? 0;
          const gain = Math.max(0, newMax - prevMax);
          const _isKnown = !_classInfoLu?.preparedSpellsProgression && !!_classInfoLu?.spellsKnownProgression;
          if (gain > 0 && (!p.newPreparedSpells || p.newPreparedSpells.length < gain)) {
            alert(`Please choose ${gain} new ${_isKnown ? 'known' : 'prepared'} spell${gain > 1 ? 's' : ''} at level ${lvl}.`); return;
          }
          // Validate swap: if one is set, both must be
          if ((p.swapOut && !p.swapIn) || (!p.swapOut && p.swapIn)) {
            alert(`Please complete the spell swap (select both a spell to replace and its replacement) or leave both empty.`); return;
          }
        }
        // Subclass spell picks (e.g. Illusion Savant)
        const _scKeyVal = `${className}:${p.subclass || existingSubclass || (Sheet.lv(this._getActiveSubclassKey(), '') || '').trim()}`;
        const _scGrantsVal = this.SUBCLASS_GRANTS[_scKeyVal]?.[lvl] || {};
        if (_scGrantsVal.spellPicks) {
          const needed = _scGrantsVal.spellPicks.count || 1;
          if (!p.subclassSpellPicks || p.subclassSpellPicks.length < needed) {
            const lbl = _scGrantsVal.spellPicks.label || 'subclass';
            alert(`Please choose ${needed} ${lbl} spell${needed > 1 ? 's' : ''} at level ${lvl}.`); return;
          }
        }
        // Conditional cantrip (e.g. Improved Illusions)
        if (_scGrantsVal.conditionalCantrip && 'conditionalCantrip' in p && !p.conditionalCantrip) {
          alert(`Please choose a bonus cantrip from Improved Illusions at level ${lvl}.`); return;
        }
        // Subclass skill proficiency picks (e.g. College of Lore)
        if (_scGrantsVal.skillProficiencyChoices) {
          const needed = typeof _scGrantsVal.skillProficiencyChoices === 'number'
            ? _scGrantsVal.skillProficiencyChoices : (_scGrantsVal.skillProficiencyChoices.count || 3);
          if (!p.subclassSkillPicks || p.subclassSkillPicks.length < needed) {
            alert(`Please choose ${needed} skill proficienc${needed > 1 ? 'ies' : 'y'} at level ${lvl}.`); return;
          }
        }
        // Magical Discoveries spell picks (e.g. College of Lore level 6)
        if (_scGrantsVal.magicalDiscoveries) {
          const needed = _scGrantsVal.magicalDiscoveries.count || 2;
          if (!p.magicalDiscoveries || p.magicalDiscoveries.length < needed) {
            const lbl = _scGrantsVal.magicalDiscoveries.label || 'Magical Discoveries';
            alert(`Please choose ${needed} ${lbl} spell${needed > 1 ? 's' : ''} at level ${lvl}.`); return;
          }
        }
      }

      // Validate HP
      if (this._hp.choice === 'roll' && this._hp.rolls.length < this._numLevels()) {
        alert(`Please roll HP for all ${this._numLevels()} level${this._numLevels() !== 1 ? 's' : ''} before confirming.`); return;
      }

      // Apply per-level choices
      for (let lvl = currentLevel + 1; lvl <= newLevel; lvl++) {
        const p = this._pending[lvl] || {};

        // Apply subclass (update even if same, allows changing mind)
        if (p.subclass) {
          const scKey = this._getActiveSubclassKey();
          Sheet.sv(scKey, p.subclass);
          // Only update the header UI input for the primary class subclass
          if (scKey === 'charSubclass') {
            const subInput = document.getElementById('charSubclass');
            if (subInput) subInput.value = p.subclass;
          }
        }

        // Apply subclass grants at every level (spells, proficiencies, etc.)
        const activeSubclass = p.subclass || Sheet.lv(this._getActiveSubclassKey(), '');
        if (activeSubclass) {
          this._applySubclassGrants(activeSubclass, className, lvl);
        }

        if (this._isAsiLevel(lvl, className) && p.asi?.type) {
          if (p.asi.type === 'asi' && p.asi.deltas) {
            Object.entries(p.asi.deltas).forEach(([ab, delta]) => {
              if (delta > 0) {
                const cur = Sheet.getAbilityScore(ab);
                const el = document.getElementById(ab);
                if (el) el.value = Math.min(20, cur + delta);
                Sheet.sv(ab, Math.min(20, cur + delta));
              }
            });
          } else if (p.asi.type === 'feat' && p.asi.feat) {
            // Check if this feat has spell choices
            const spellConfig = ClassResources?.FEAT_SPELL_CHOICES?.[p.asi.feat];
            const spellAbility = p.asi.psionicAbility || p.asi.featAbility || null;
            const mmCfgConfirm = ClassResources?.FEAT_CUSTOM_CHOICES?.[p.asi.feat];
            if (spellConfig && (p.asi.featSpells?.length || spellConfig.autoSpells?.length || spellAbility)) {
              const featObj = {
                name: p.asi.feat,
                ...(p.asi.featSpells?.length && { chosenSpells: p.asi.featSpells.flat() }),
                ...(p.asi.featSpellClass && { spellClass: p.asi.featSpellClass }),
                ...(spellAbility && { spellAbility }),
              };
              if (typeof Sheet.addFeat === 'function') Sheet.addFeat(featObj);
            } else if (mmCfgConfirm?.type === 'metamagic' && p.asi.metamagicChoices?.length) {
              const featObj = {
                name: p.asi.feat,
                customChoices: p.asi.metamagicChoices,
              };
              if (typeof Sheet.addFeat === 'function') Sheet.addFeat(featObj);
            } else {
              if (typeof Sheet.addFeatByName === 'function') Sheet.addFeatByName(p.asi.feat);
            }
            // Apply feat ability bonus if chosen
            if (p.asi.featAbility) {
              const cur = Sheet.getAbilityScore(p.asi.featAbility);
              const el = document.getElementById(p.asi.featAbility);
              if (el) el.value = Math.min(20, cur + 1);
              Sheet.sv(p.asi.featAbility, Math.min(20, cur + 1));
            }
          }
        }

        // Apply additional fighting style (e.g. Champion Fighter)
        if (p.additionalFightingStyle) {
          if (typeof Sheet.addFeatByName === 'function') Sheet.addFeatByName(p.additionalFightingStyle);
        }

        // Apply base (non-subclass) fighting style (e.g. Ranger level 2)
        if (p.fightingStyle) {
          if (typeof Sheet.addFeatByName === 'function') Sheet.addFeatByName(p.fightingStyle);
        }

        // Apply Favored Enemy / Favored Terrain (Ranger), appending each choice.
        if (p.favoredEnemy) {
          const list = Sheet.lv('favoredEnemies', []) || [];
          if (!list.includes(p.favoredEnemy)) list.push(p.favoredEnemy);
          Sheet.sv('favoredEnemies', list);
        }
        if (p.favoredTerrain) {
          const list = Sheet.lv('favoredTerrains', []) || [];
          if (!list.includes(p.favoredTerrain)) list.push(p.favoredTerrain);
          Sheet.sv('favoredTerrains', list);
        }

        // Apply enabled optional class-feature variants (e.g. Steady Aim)
        if (p.optionalFeatures?.length) {
          const list = Sheet.lv('optionalFeatures', []) || [];
          p.optionalFeatures.forEach(n => { if (!list.includes(n)) list.push(n); });
          Sheet.sv('optionalFeatures', list);
        }

        // Apply expertise choices
        if (p.expertise?.length) {
          p.expertise.forEach(sk => {
            Sheet.sv(`skillExpert_${sk}`, true);
            const toggle = document.querySelector(`.skill-state-toggle[data-skill="${sk}"]`);
            if (toggle) toggle.dataset.state = '2';
          });
        }

        // Apply new spellbook spells
        if (p.newSpells?.length) {
          const spells = Sheet.lv('charSpells', []) || [];
          p.newSpells.forEach(name => {
            const spell = DndData.spells.find(s => s.name === name);
            const spellLevel = spell?.level || 1;
            if (!spells.some(s => s.name === name)) {
              spells.push({ name, level: spellLevel, prepared: false });
            }
          });
          Sheet.sv('charSpells', spells);
        }

        // Apply new cantrips
        if (p.newCantrips?.length) {
          const spells = Sheet.lv('charSpells', []) || [];
          p.newCantrips.forEach(name => {
            if (!spells.some(s => s.name === name && s.level === 0)) {
              spells.push({ name, level: 0, prepared: true });
            }
          });
          Sheet.sv('charSpells', spells);
        }

        // Apply Metamagic picks + swap
        if (p.newMetamagic?.length || (p.mmSwapOut && p.mmSwapIn)) {
          const mm = CharStore.lv('charMetamagic', []) || [];
          if (p.newMetamagic?.length) {
            p.newMetamagic.forEach(name => { if (!mm.includes(name)) mm.push(name); });
          }
          if (p.mmSwapOut && p.mmSwapIn) {
            const idx = mm.indexOf(p.mmSwapOut);
            if (idx !== -1) mm.splice(idx, 1);
            if (!mm.includes(p.mmSwapIn)) mm.push(p.mmSwapIn);
          }
          CharStore.sv('charMetamagic', mm);
        }

        // Apply cantrip swap
        if (p.cantripSwapOut && p.cantripSwapIn) {
          const spells = Sheet.lv('charSpells', []) || [];
          const idx = spells.findIndex(s => s.name === p.cantripSwapOut && s.level === 0);
          if (idx !== -1) spells.splice(idx, 1);
          if (!spells.some(s => s.name === p.cantripSwapIn && s.level === 0)) {
            spells.push({ name: p.cantripSwapIn, level: 0, prepared: true });
          }
          Sheet.sv('charSpells', spells);
        }

        // Apply new prepared spells
        if (p.newPreparedSpells?.length) {
          const spells = Sheet.lv('charSpells', []) || [];
          p.newPreparedSpells.forEach(name => {
            const spell = DndData.spells.find(s => s.name === name);
            const spellLevel = spell?.level || 1;
            if (!spells.some(s => s.name === name)) {
              spells.push({ name, level: spellLevel, prepared: true });
            }
          });
          Sheet.sv('charSpells', spells);
        }

        // Apply spell swap
        if (p.swapOut && p.swapIn) {
          const spells = Sheet.lv('charSpells', []) || [];
          const idx = spells.findIndex(s => s.name === p.swapOut && s.level > 0);
          if (idx !== -1) {
            spells.splice(idx, 1);
            const spell = DndData.spells.find(s => s.name === p.swapIn);
            const spellLevel = spell?.level || 1;
            if (!spells.some(s => s.name === p.swapIn)) {
              spells.push({ name: p.swapIn, level: spellLevel, prepared: true });
            }
          }
          Sheet.sv('charSpells', spells);
        }

        // Apply subclass spell picks (free spellbook additions, e.g. Illusion Savant)
        if (p.subclassSpellPicks?.length) {
          const spells = Sheet.lv('charSpells', []) || [];
          p.subclassSpellPicks.forEach(name => {
            if (!spells.some(s => s.name === name)) {
              const spell = DndData.spells.find(s => s.name === name);
              spells.push({ name, level: spell?.level || 1, prepared: false, subclass: true });
            }
          });
          Sheet.sv('charSpells', spells);
        }

        // Apply subclass skill proficiency picks (e.g. College of Lore)
        if (p.subclassSkillPicks?.length) {
          p.subclassSkillPicks.forEach(sk => {
            Sheet.sv(`skillProf_${sk}`, true);
            const toggle = document.querySelector(`.skill-state-toggle[data-skill="${sk}"]`);
            if (toggle && parseInt(toggle.dataset.state || '0') < 1) toggle.dataset.state = '1';
          });
        }

        // Apply Magical Discoveries (e.g. College of Lore level 6 — any-class spells, always prepared)
        if (p.magicalDiscoveries?.length) {
          const spells = Sheet.lv('charSpells', []) || [];
          p.magicalDiscoveries.forEach(name => {
            if (!spells.some(s => s.name === name)) {
              const spell = DndData.spells.find(s => s.name === name);
              spells.push({ name, level: spell?.level || 1, prepared: true, alwaysPrepared: true, subclass: true });
            }
          });
          Sheet.sv('charSpells', spells);
        }

        // Apply psionic discipline choices
        if (p.psionicDisciplines?.length) {
          const current = CharStore.lv('charPsionicDisciplines', []) || [];
          p.psionicDisciplines.forEach(d => { if (!current.includes(d)) current.push(d); });
          CharStore.sv('charPsionicDisciplines', current);
        }

        // Apply conditional cantrip grant (e.g. Improved Illusions)
        const _scKeyApp = `${className}:${p.subclass || activeSubclass}`;
        const _scGrantsApp = this.SUBCLASS_GRANTS[_scKeyApp]?.[lvl] || {};
        if (_scGrantsApp.conditionalCantrip) {
          const primaryName = _scGrantsApp.conditionalCantrip.primary;
          const spells = Sheet.lv('charSpells', []) || [];
          const primaryKnown = spells.some(s => s.name === primaryName && s.level === 0);
          if (!primaryKnown) {
            // Auto-grant the primary cantrip (Minor Illusion)
            spells.push({ name: primaryName, level: 0, prepared: true, subclass: true });
            Sheet.sv('charSpells', spells);
          } else if (p.conditionalCantrip) {
            // Grant the chosen alternate cantrip
            const current = Sheet.lv('charSpells', []) || [];
            if (!current.some(s => s.name === p.conditionalCantrip)) {
              current.push({ name: p.conditionalCantrip, level: 0, prepared: true, subclass: true });
              Sheet.sv('charSpells', current);
            }
          }
        }
      }

      // Save HP method preference for future level-ups
      Sheet.sv('hpMethod', this._hp.choice);

      // Apply HP (single total gain)
      const hpGain = this._calcHpGain();
      if (hpGain > 0) {
        const currentMax = parseInt(Sheet.lv('hpMax', 0)) || 0;
        const newMax = Math.max(1, currentMax + hpGain);
        const hpMaxEl = document.getElementById('hpMax');
        if (hpMaxEl) hpMaxEl.value = newMax;
        Sheet.sv('hpMax', newMax);
      }
    }

    // Apply level to the correct class (primary or multiclass)
    const isPrimaryTab = !className || className === primaryClass;
    Sheet.sv('lastLeveledClass', className || primaryClass);

    if (isPrimaryTab) {
      const levelEl = document.getElementById('charLevel');
      if (levelEl) levelEl.value = newLevel;
      Sheet.sv('charLevel', newLevel);
      const display = document.getElementById('charLevel-display');
      if (display) display.textContent = (typeof Multiclass !== 'undefined') ? Multiclass.getTotalLevel() : newLevel;

      // Auto-populate XP to match the new level
      const xpEl = document.getElementById('charXP');
      if (xpEl && Sheet.XP_THRESHOLDS) {
        const minXP = Sheet.XP_THRESHOLDS[newLevel - 1] || 0;
        const currentXP = parseInt(xpEl.value) || 0;
        if (currentXP < minXP) {
          xpEl.value = minXP;
          Sheet.sv('charXP', minXP);
        }
      }
    } else {
      // Multiclass tab — update that class's level in the multiclasses array
      if (typeof Multiclass !== 'undefined') Multiclass._applyLevelDirect(className, newLevel);
    }

    Combat.syncHitDice();
    if (typeof Sheet.updateSubclassAccess === 'function') Sheet.updateSubclassAccess();

    // Update class/race resources for new level
    if (typeof ClassResources !== 'undefined') {
      ClassResources.updateResourcesOnLevelUp(newLevel);
    }

    // Racial spells
    if (!isLevelDown) {
      for (let lvl = currentLevel + 1; lvl <= newLevel; lvl++) {
        if (lvl === 3 || lvl === 5) {
          const raceName = Sheet.lv('charRace', '');
          const subraceName = Sheet.lv('charSubrace', '');
          if (raceName) {
            const raceInfo = getRaceInfo(raceName);
            // Prefer the chosen subrace/legacy's own spell list (e.g. Tiefling "Glasya")
            // over the base race's default set, matching _applyRacialSpells / the wizard.
            const _subraceObj = raceInfo?.subraces?.find(sr => sr.name === subraceName);
            const _addSpells = _subraceObj?.additionalSpells?.length ? _subraceObj.additionalSpells : raceInfo?.additionalSpells;
            if (_addSpells?.length) {
              const racialSpells = parseRacialSpells(_addSpells, subraceName, _subraceObj?.entries);
              const existing = new Set((Sheet.lv('charSpells', []) || []).filter(s => s.racial).map(s => s.name));
              const toAdd = [];
              if (lvl === 3) racialSpells.level3.forEach(n => { if (n && !existing.has(n)) toAdd.push({ name: n, level: 1, prepared: true, racial: true }); });
              if (lvl === 5) racialSpells.level5.forEach(n => { if (n && !existing.has(n)) toAdd.push({ name: n, level: 2, prepared: true, racial: true }); });
              if (toAdd.length) Sheet.sv('charSpells', [...(Sheet.lv('charSpells', []) || []), ...toAdd]);
            }
          }
        }
      }
    }

    // Auto-set spell slots based on class progression
    if (className && typeof getSpellSlots === 'function') {
      const slots = getSpellSlots(className, newLevel);
      for (let i = 0; i < 9; i++) {
        const slotKey = `slotMax_${i + 1}`;
        Sheet.sv(slotKey, slots[i]);
        // Also update the slot input if visible
        const inp = document.querySelector(`.slot-total-input[data-lvl="${i + 1}"]`);
        if (inp) {
          inp.value = slots[i];
          if (typeof renderSlotCheckboxes === 'function') renderSlotCheckboxes(i + 1, slots[i]);
        }
      }
    }

      if (className) Sheet.displayClassFeatures(className);
    } // end for (const [cls, tabState] of tabs)

    // Final cleanup — runs once after all tabs are confirmed
    const totalLevel = typeof Multiclass !== 'undefined' ? Multiclass.getTotalLevel() : Sheet.getLevel();
    const btn = document.getElementById('btn-level-up');
    if (btn) btn.disabled = totalLevel >= 20;
    const lvDisplay = document.getElementById('charLevel-display');
    if (lvDisplay) lvDisplay.textContent = totalLevel;
    Sheet.recalcAll();
    Sheet.restoreSpells();
    Sheet.renderInventory();
    Sheet.refreshProfLanguages();
    this._statsByClass = {};
    this._xpBeforeLevelUp = undefined;
    // Apply long rest effects on level up
    if (typeof Combat !== 'undefined') Combat._doLongRest(null);
    this.close();
  },

  init() {
    if (this._initialized) {
      const stored     = parseInt(CharStore.lv('charLevel', 1)) || 1;
      const totalLevel = typeof Multiclass !== 'undefined' ? Multiclass.getTotalLevel() : stored;
      const display    = document.getElementById('charLevel-display');
      if (display) display.textContent = totalLevel;
      const btn        = document.getElementById('btn-level-up');
      if (btn) btn.disabled = totalLevel >= 20;
      return;
    }
    this._initialized = true;

    document.getElementById('btn-level-up')?.addEventListener('click', () => this.open());
    document.getElementById('levelup-close')?.addEventListener('click', () => this.close());
    document.getElementById('levelup-cancel')?.addEventListener('click', () => this.close());
    document.getElementById('levelup-confirm')?.addEventListener('click', () => this.confirm());
    // Backdrop click intentionally does nothing — use Cancel button to close

    const stored     = parseInt(CharStore.lv('charLevel', 1)) || 1;
    const totalLevel = typeof Multiclass !== 'undefined' ? Multiclass.getTotalLevel() : stored;
    const display    = document.getElementById('charLevel-display');
    if (display) display.textContent = totalLevel;
    const btn        = document.getElementById('btn-level-up');
    if (totalLevel >= 20 && btn) btn.disabled = true;
  },
};
