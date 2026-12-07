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
  EXPERTISE_LEVELS: { 'Rogue': [6], 'Bard': [3, 10] },
  // How many skills to pick (default 2)
  EXPERTISE_COUNTS: {},
  // Skills restricted for expertise; null = all proficient skills
  EXPERTISE_SKILL_FILTERS: {},
  SUBCLASS_LEVELS: {
    'Barbarian': 3, 'Bard': 3, 'Cleric': 1, 'Druid': 2, 'Fighter': 3,
    'Monk': 3, 'Paladin': 3, 'Ranger': 3, 'Rogue': 3, 'Sorcerer': 1,
    'Warlock': 1, 'Wizard': 2, 'Artificer': 3,
  },

  // Per-level choices: subclass, asi, expertise
  _pending: {},
  // Shared HP state
  _hp: { rolls: [] },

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

  // levels: whether to put the next level in to start with (the Level Up button, or XP reaching it).
  // With none, the window starts at the current level. One level at a time, however many XP reached:
  // the next opens once this one is confirmed.
  open({ levels = 0 } = {}) {
    levels = Math.min(1, Math.max(0, levels));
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
    this._spellbookRenderers = [];
    this._preparedRenderers = [];
    this._hp = { rolls: [] };
    // Classes added in this window (they go again on Cancel), and the levels put in by the window,
    // not the player: a class added takes one of those, so multiclassing is taking that level in it.
    this._added = new Set();
    this._autoTab = this._getActiveClass();
    this._newLevel = Math.max(this._startLevel, Math.min(this._startLevel + levels, this._getMaxLevelForClass(this._autoTab)));
    this._auto = this._newLevel - this._startLevel;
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
    this._spellbookRenderers = [];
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
      this._hp         = { rolls: [] };
      this._startLevel = 0;
      this._newLevel   = 1;
    } else {
      this._pending    = {};
      this._hp         = { rolls: [] };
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
    const atCap        = this._atCap();
    const canAdd       = this._canAddClass();
    const gainedIn     = this._levelGainedIn() || active;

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
    const addTip = atCap ? 'Level 20 reached' : !canAdd ? `One level at a time: take back the level in ${gainedIn} first` : '';
    html += `<button class="lu-tab lu-tab-add" id="lu-tab-add"${canAdd ? '' : ` disabled title="${addTip}"`}>+ Multiclass</button>`;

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
        Multiclass._pendingTotalLevel = this._getPendingTotalLevel() - (this._auto ? 1 : 0);
        Multiclass._pendingTabCallback = (newClass) => {
          this._added.add(newClass);
          this._releaseAutoLevel();
          this._selectTab(newClass, true); // isNew=true: start at level 0→1
        };
        Multiclass._openPicker();
      }
    });
  },

  // A level the window put in by itself (the Level Up button's, or one XP reached) goes to a class
  // added now: one level, in the new class, not one more on top.
  _releaseAutoLevel() {
    if (!this._auto) return;
    const live = this._getActiveClass() === this._autoTab;
    const st = live ? this : this._statsByClass[this._autoTab];
    if (!st || st._newLevel === undefined && st.newLevel === undefined) { this._auto = 0; return; }
    const key = live ? '_newLevel' : 'newLevel';
    const start = live ? this._startLevel : st.startLevel;
    const pending = live ? this._pending : st.pending;
    const hp = live ? this._hp : st.hp;
    if (st[key] <= start) { this._auto = 0; return; }
    delete pending[st[key]];
    st[key]--;
    if (hp.rolls.length > st[key] - start) hp.rolls = hp.rolls.slice(0, st[key] - start);
    this._auto--;
  },

  // Whether the character is at level 20 with what's chosen (not counting a level the window put in,
  // which a new class would take).
  _atCap() {
    return this._getPendingTotalLevel() - (this._auto ? 1 : 0) >= 20;
  },

  // One level at a time: the window gains one level, in one class (or a new one). The level the
  // window put in by itself doesn't count, as it moves to whichever class is raised or added.
  // Taking levels off is still any number.
  _gainsLevel(cls) {
    const active = cls === this._getActiveClass();
    const st = active ? { newLevel: this._newLevel, startLevel: this._startLevel } : this._statsByClass[cls];
    if (!st || st.newLevel <= st.startLevel) return false;
    return !(this._auto && cls === this._autoTab);
  },

  // The class gaining this window's level, if it isn't the one shown.
  _levelGainedIn() {
    const active = this._getActiveClass();
    return Object.keys(this._statsByClass).find(cls => cls !== active && this._gainsLevel(cls)) || null;
  },

  // Whether + can raise the class shown: a level taken off can come back, and one level can be gained.
  _canGainLevel() {
    if (this._newLevel >= this._getMaxLevelForClass(this._getActiveClass())) return false;
    if (this._newLevel < this._startLevel) return true;
    return this._newLevel === this._startLevel && !this._levelGainedIn();
  },

  // Whether a class can be added: it takes this window's one level.
  _canAddClass() {
    return !this._atCap() && !this._gainsLevel(this._getActiveClass()) && !this._levelGainedIn();
  },

  // Remove a multiclass and switch back to the primary class tab.
  _removeMulticlassTab(className) {
    if (typeof Multiclass === 'undefined') return;
    this._added?.delete(className);
    delete this._statsByClass[className];
    const held = this._getClassCurrentLevel(className);
    const { lose, restore } = this._spellsLostGoingDown(className, held, 0);
    this._applySpellLoss(className, 0, lose.map(s => s.name), restore);
    this._applyExpertiseLoss(className, 0, this._expertiseLostGoingDown(className, held, 0).recorded.map(e => e.key));
    this._takeBackLevels(className, held, 0);
    this._afterOptionsChange();
    const wasHeld = !this._added?.has(className);
    Multiclass.removeMulticlass(className);
    // The class's levels came off with it, and their XP: not one added in this window, which had none yet.
    if (wasHeld) Sheet.setXPToLevelStart();
    Sheet._syncFeatureSpells();
    Sheet._syncRacialSpells();
    Sheet.restoreSpells();
    // If we were on this tab, fall back to the primary class
    if (this._activeClassTab === className) {
      this._activeClassTab = CharStore.lv('charClass', '');
    }
    this._startLevel = this._getClassCurrentLevel(this._getActiveClass());
    this._newLevel   = this._startLevel; // no auto-increment after removing a tab
    this._pending    = {};
    this._hp         = { rolls: [] };
    this._buildModal();
    const body = document.getElementById('levelup-body');
    if (body) body.scrollTop = 0;
  },

  close() {
    // A next level XP reached waits: the Level Up button calls it out, and takes it when pressed.
    this._xpChain = false;
    // Revert XP if level-up was triggered by XP change and not confirmed
    if (this._xpBeforeLevelUp !== undefined) {
      const xpEl = document.getElementById('charXP');
      if (xpEl) {
        xpEl.value = this._xpBeforeLevelUp;
        Sheet.sv('charXP', this._xpBeforeLevelUp);
      }
      this._xpBeforeLevelUp = undefined;
      // The XP bar slides back with it.
      window.FX?._levelReady?.();
    }
    // A class added in the window and not confirmed comes off again.
    if (this._added?.size && typeof Multiclass !== 'undefined') {
      this._added.forEach(c => Multiclass.removeMulticlass(c));
      this._added = new Set();
      Sheet._syncFeatureSpells?.();
      Sheet.restoreSpells?.();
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
  _showsSubclassPicker(level, subclassLevel, storedSubclass) {
    if (level === subclassLevel) return true;
    return !storedSubclass && level > subclassLevel && level === this._startLevel + 1;
  },
  _metamagicGain(level) { return level === 3 ? 2 : (level === 10 || level === 17) ? 1 : 0; },
  _expertiseCount(className) { return this.EXPERTISE_COUNTS[className] ?? 2; },
  _expertiseSkillFilter(className) { return this.EXPERTISE_SKILL_FILTERS[className] ?? null; },

  // Subclass features that should be absorbed into a parent feature during rendering.
  // Key: 'ClassName:SubclassName:ParentFeatureName'
  // Value: array of child feature names to merge into the parent's tooltip HTML.
  SUBCLASS_FEATURE_MERGES: {},

  // Subclass mechanical grants: spells, tool proficiencies, spell modifications
  SUBCLASS_GRANTS: {},

  _applySubclassGrants(subclassName, className, level) {
    const key = `${className}:${subclassName}`;
    const grantSets = [
      this.SUBCLASS_GRANTS[key] || {},
      ...(typeof ContentPacks !== 'undefined' ? ContentPacks.chosenGrants(className, subclassName, CharStore.activeData) : []),
    ];

    // Apply grants for this level and all lower subclass levels being gained
    for (const [grantLevel, grants] of grantSets.flatMap(set => Object.entries(set))) {
      if (parseInt(grantLevel) > level) continue;

      // Add granted spells. One the player already had from this class (prepared, or ticked once
      // and unticked, before the subclass gave it) becomes the subclass's: always prepared, and not
      // counted against the spells they prepare. What a race, feat or item gives stays its own.
      if (grants.spells?.length) {
        const spells = Sheet.lv('charSpells', []) || [];
        grants.spells.forEach(sp => {
          const had = spells.find(s => s.name.toLowerCase() === sp.name.toLowerCase() && !s.itemSource);
          if (!had) { spells.push({ ...sp, cls: className }); return; }
          const free = had.racial || had.featSource || had.featureSource || (had.subclass && had.alwaysPrepared);
          if (sp.alwaysPrepared && !free && (!had.cls || String(had.cls).toLowerCase() === className.toLowerCase())) Object.assign(had, sp, { cls: className });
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
  SUBCLASS_CANONICAL: {},

  _canonicalSubclass(name) {
    return this.SUBCLASS_CANONICAL[name] || name;
  },

  /**
   * Build a map of spellName (lowercase) → [{subclass, grantLevel}] for the spells this
   * character's subclass grants via SUBCLASS_GRANTS.
   * Aliases are collapsed to their canonical name to avoid duplicate warnings.
   */
  _getSubclassOverlapMap(className, chosenSubclass = this._getEffectiveSubclass(20)) {
    const result = new Map();
    const chosenKey = `${className}:${chosenSubclass}`.toLowerCase();
    for (const [key, grants] of Object.entries(this.SUBCLASS_GRANTS)) {
      const colonIdx = key.indexOf(':');
      const cls = key.slice(0, colonIdx);
      const sc  = this._canonicalSubclass(key.slice(colonIdx + 1));
      if (key.toLowerCase() !== chosenKey) continue;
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
    (parsed.level1  || []).forEach(n => addSpell(n, 1));
    (parsed.level3  || []).forEach(n => addSpell(n, 3));
    (parsed.level5  || []).forEach(n => addSpell(n, 5));
    return result;
  },

  /**
   * Merge a racial overlap map into a subclass overlap map, returning a combined map.
   */
  _mergeOverlapMaps(subclassMap, racialMap) {
    const merged = new Map(subclassMap);
    [racialMap, this._getFeatureOverlapMap()].forEach(map => map.forEach((entries, spellLower) => {
      if (!merged.has(spellLower)) merged.set(spellLower, []);
      merged.get(spellLower).push(...entries);
    }));
    return merged;
  },

  // Is this optional feature held, or ticked anywhere in this level-up?
  _optionalFeatureOn(name) {
    return (Sheet.lv('optionalFeatures', []) || []).includes(name)
      || Object.values(this._pending || {}).some(p => p?.optionalFeatures?.includes(name));
  },

  // Spells an optional feature will teach by the level being reached: spellName -> { feature, level }.
  _freeFeatureSpells(className = this._getActiveClass()) {
    const free = new Map();
    getFeatureSpellTables(className).forEach(table => {
      if (!this._optionalFeatureOn(table.feature)) return;
      table.spells.filter(s => s.level <= this._newLevel).forEach(s => free.set(s.name.toLowerCase(), { feature: table.feature, level: s.level }));
    });
    return free;
  },

  // A heads-up on spells an optional feature teaches, while that option can still be taken.
  _getFeatureOverlapMap() {
    const result = new Map();
    getFeatureSpellTables(this._getActiveClass()).forEach(table => {
      const on = this._optionalFeatureOn(table.feature);
      if (!on && table.spells[0].level <= this._startLevel) return;
      table.spells.forEach(s => {
        const note = on
          ? `Free from ${table.feature} at level ${s.level}, so there's no need to pick it.`
          : `Free at level ${s.level} if you take the optional ${table.feature} feature.`;
        result.set(s.name.toLowerCase(), [{ subclass: table.feature, grantLevel: s.level, note }]);
      });
    });
    return result;
  },

  // What an optional feature does for you, shown under its checkbox once it's ticked.
  _optionalFeatureNote(name, dropped = []) {
    const table = getFeatureSpellTables(this._getActiveClass()).find(t => t.feature === name);
    if (!table || !this._optionalFeatureOn(name)) return '';
    const spells = table.spells.filter(s => s.level <= this._newLevel);
    if (!spells.length) return '';
    const held = Sheet.lv('charSpells', []) || [];
    const known = spells.filter(s => held.some(x => x.name.toLowerCase() === s.name.toLowerCase() && !x.featureSource)).map(s => s.name);
    const fresh = spells.filter(s => !known.includes(s.name)).map(s => s.name);
    return [
      fresh.length ? `You'll learn ${fresh.join(', ')} for free.` : '',
      known.length ? `You already know ${known.join(', ')}, so this adds nothing new. You can replace it in the spell swap below.` : '',
      dropped.length ? `${dropped.join(', ')} came off your picks, so you can choose something else.` : '',
    ].filter(Boolean).join(' ');
  },

  // ---- Spells and levels ----
  _isAutoSpell(s) {
    return !!(s.featSource || s.itemSource || s.optionSource || s.featureSource);
  },

  // A spell or cantrip the class chose (at creation or a level-up): the only kind a level's swap
  // replaces. Not one a race, feat, item, invocation, feature, subclass or the class itself gives,
  // nor another class's pick.
  _isChosenClassSpell(s, className) {
    if (!s || this._isAutoSpell(s) || s.racial || s.classGranted || s.subclass || s.alwaysPrepared) return false;
    if (s.cls) return s.cls === className;
    const multi = typeof Multiclass !== 'undefined' && Multiclass.getMulticlasses().length;
    return !multi || Sheet._spellOrigin?.(s)?.cls === className;
  },

  // Notes what a level changed on the spell list, so lowering the level can undo exactly that.
  _logSpellChanges(className, level, before) {
    const after = Sheet.lv('charSpells', []) || [];
    const has = (list, s) => list.some(x => x.name.toLowerCase() === s.name.toLowerCase());
    const added = after.filter(s => !has(before, s) && !this._isAutoSpell(s)).map(s => s.name);
    const removed = before.filter(s => !has(after, s) && !this._isAutoSpell(s));
    if (!added.length && !removed.length) return;
    const log = Sheet.lv('spellLog', {}) || {};
    log[className] ??= {};
    const entry = log[className][level] ??= { added: [], removed: [] };
    entry.added.push(...added);
    entry.removed.push(...removed);
    Sheet.sv('spellLog', log);
  },

  // Which spells go when a class drops from one level to another, and which come back.
  // Levels taken before this log existed are covered by what the class can still cast.
  _spellsLostGoingDown(className, from, to) {
    const spells = Sheet.lv('charSpells', []) || [];
    const log = (Sheet.lv('spellLog', {}) || {})[className] || {};
    const lower = n => n.toLowerCase();
    const has = name => spells.some(s => lower(s.name) === lower(name));
    const lose = new Map();
    const restore = [];
    for (let lvl = from; lvl > to; lvl--) {
      (log[lvl]?.added || []).forEach(name => {
        const saved = spells.find(s => lower(s.name) === lower(name));
        if (saved && !saved.racial) lose.set(lower(name), { name: saved.name, why: `Learned at level ${lvl}`, ticked: true });
      });
      (log[lvl]?.removed || []).forEach(s => { if (!has(s.name)) restore.push(s); });
    }
    const subclass = _activeSubclassOf(className);
    const subclassLevel = this.SUBCLASS_LEVELS[className] || 3;
    const subclassGoes = to < subclassLevel && from >= subclassLevel;
    const reaches = (cls, level, sub, s) => level > 0 && getMaxSpellLevel(cls, level, sub) >= s.level
      && getSpellsForClass(cls, sub).some(x => lower(x.name) === lower(s.name));
    const others = Sheet._characterClasses().filter(c => c.className !== className);
    spells.forEach(s => {
      if (this._isAutoSpell(s) || s.racial || s.level === 0 || lose.has(lower(s.name))) return;
      if (s.subclass && subclassGoes) {
        lose.set(lower(s.name), { name: s.name, why: 'From your subclass', ticked: true });
        return;
      }
      if (!getSpellsForClass(className, subclass).some(x => lower(x.name) === lower(s.name))) return;
      const stays = reaches(className, to, subclassGoes ? '' : subclass, s) || others.some(c => reaches(c.className, c.level, c.subclassName, s));
      if (!stays) lose.set(lower(s.name), { name: s.name, why: `Too high for level ${to}`, ticked: true });
    });
    return { lose: [...lose.values()], restore };
  },

  _applySpellLoss(className, to, names, restore) {
    const gone = new Set(names.map(n => n.toLowerCase()));
    const list = (Sheet.lv('charSpells', []) || []).filter(s => !gone.has(s.name.toLowerCase()));
    restore.forEach(s => { if (!list.some(x => x.name.toLowerCase() === s.name.toLowerCase())) list.push(s); });
    Sheet.sv('charSpells', list);
    const log = Sheet.lv('spellLog', {}) || {};
    if (log[className]) {
      Object.keys(log[className]).forEach(lvl => { if (parseInt(lvl) > to) delete log[className][lvl]; });
      Sheet.sv('spellLog', log);
    }
  },

  // Which Expertise goes when a class drops levels. Recorded choices are ticked already. A level
  // taken before the record existed asks the player, since the sheet can't tell which skills it gave.
  _expertiseLostGoingDown(className, from, to) {
    const log = (Sheet.lv('expertiseLog', {}) || {})[className] || {};
    const held = key => !!Sheet.lv(`skillExpert_${key}`, false);
    const recorded = [];
    let need = 0;
    for (let lvl = to + 1; lvl <= from; lvl++) {
      if (!this._isExpertiseLevel(lvl, className)) continue;
      if (log[lvl]) log[lvl].filter(held).forEach(key => recorded.push({ key, level: lvl, ticked: true }));
      else need += this._expertiseCount(className);
    }
    if (!need) return { recorded, need: 0, options: [], picked: [] };
    // Not recorded at a level being kept, and not from a feat: those stay whatever happens.
    const kept = new Set(Object.values(log).flat());
    (Sheet.lv('feats', []) || []).forEach(f => (f.granted?.expertise || []).forEach(key => kept.add(key)));
    const options = Sheet.SKILLS.map(s => s.key).filter(key => held(key) && !kept.has(key));
    const count = Math.min(need, options.length);
    return { recorded, need: count, options, picked: count === options.length ? [...options] : [] };
  },

  _expertiseSectionHtml() {
    const down = this._pending._downExpert;
    if (!down.recorded.length && !down.need) return '';
    const label = key => FeatRules.skillLabel(key);
    const recorded = down.recorded.map(e => `
      <label class="lu-down-spell">
        <input type="checkbox" data-down-expert="${e.key}" ${e.ticked ? 'checked' : ''}>
        <span class="lu-down-spell-name">${label(e.key)}</span>
        <span class="lu-down-spell-why">Chosen at level ${e.level}</span>
      </label>`).join('');
    const choose = down.need ? `
      <div class="lu-down-hint">The levels you're removing gave Expertise in ${down.need} skill${down.need > 1 ? 's' : ''}, and these were chosen before the app kept a record. Choose which ${down.need > 1 ? down.need + ' to give' : 'one to give'} up.</div>
      ${down.options.map(key => `
      <label class="lu-down-spell">
        <input type="checkbox" data-down-expert-pick="${key}" ${down.picked.includes(key) ? 'checked' : ''}>
        <span class="lu-down-spell-name">${label(key)}</span>
      </label>`).join('')}` : '';
    return `
      <div class="lu-section" id="lu-down-expertise">
        <div class="lu-section-title" style="color:var(--red)">Expertise</div>
        ${recorded ? `<div class="lu-down-hint">Ticked skills go back to plain proficiency. Your other Expertise stays.</div>${recorded}` : ''}
        ${choose}
      </div>`;
  },

  _bindLevelDownExpertise(body) {
    const down = this._pending._downExpert;
    body.querySelectorAll('[data-down-expert]').forEach(cb => {
      cb.addEventListener('change', () => {
        const entry = down.recorded.find(e => e.key === cb.dataset.downExpert);
        if (entry) entry.ticked = cb.checked;
      });
    });
    body.querySelectorAll('[data-down-expert-pick]').forEach(cb => {
      cb.addEventListener('change', () => {
        const key = cb.dataset.downExpertPick;
        if (cb.checked && down.picked.length >= down.need) { cb.checked = false; return; }
        down.picked = cb.checked ? [...down.picked, key] : down.picked.filter(k => k !== key);
      });
    });
  },

  // Takes Expertise off skills, leaving them proficient, and forgets the levels being removed.
  _applyExpertiseLoss(className, to, keys) {
    keys.forEach(key => {
      Sheet.sv(`skillExpert_${key}`, false);
      const toggle = document.querySelector(`.skill-state-toggle[data-skill="${key}"]`);
      if (toggle) toggle.dataset.state = Sheet.lv(`skillProf_${key}`, false) ? '1' : '0';
    });
    const log = Sheet.lv('expertiseLog', {}) || {};
    if (!log[className]) return;
    Object.keys(log[className]).forEach(lvl => { if (parseInt(lvl) > to) delete log[className][lvl]; });
    Sheet.sv('expertiseLog', log);
  },

  // The spells section of lowering a level: ticked spells go, and any can be kept.
  _levelDownSpellsHtml(className, to) {
    const down = this._pending._down;
    if (!down.lose.length && !down.restore.length) return '';
    const rows = down.lose.map(s => `
      <label class="lu-down-spell">
        <input type="checkbox" data-down-spell="${s.name}" ${s.ticked ? 'checked' : ''}>
        <span class="lu-down-spell-name">${s.name}</span>
        <span class="lu-down-spell-why">${s.why}</span>
      </label>`).join('');
    return `
      <div class="lu-section" id="lu-down-spells">
        <div class="lu-section-title" style="color:var(--red)">Spells</div>
        ${rows ? `<div class="lu-down-hint">Ticked spells leave your sheet. Untick any you want to keep.</div>${rows}` : ''}
        ${down.restore.length ? `<div class="lu-down-hint">Coming back, since you swapped them away at those levels: ${down.restore.map(s => s.name).join(', ')}.</div>` : ''}
        <div class="lu-down-note" id="lu-down-spell-note">${this._levelDownSpellNote(className, to)}</div>
      </div>`;
  },

  // Warns when a class with a fixed number of known spells would still be over it.
  _levelDownSpellNote(className, to) {
    const table = Sheet._PREPARED_TABLES[(className || '').toLowerCase()];
    if (!table || Sheet._characterClasses().length > 1) return '';
    const down = this._pending._down;
    const going = new Set(down.lose.filter(s => s.ticked).map(s => s.name.toLowerCase()));
    const counted = s => s.level > 0 && !s.alwaysPrepared && !s.subclass && !s.racial && !this._isAutoSpell(s);
    const count = (Sheet.lv('charSpells', []) || []).filter(s => counted(s) && !going.has(s.name.toLowerCase())).length
      + down.restore.filter(counted).length;
    return count > table[to]
      ? `You'd still know ${count} spells, and a level ${to} ${className} knows ${table[to]}. You can remove extras with the ✕ on the sheet.`
      : '';
  },

  _bindLevelDownSpells(body, className, to) {
    body.querySelectorAll('[data-down-spell]').forEach(cb => {
      cb.addEventListener('change', () => {
        const spell = this._pending._down.lose.find(s => s.name === cb.dataset.downSpell);
        if (spell) spell.ticked = cb.checked;
        const note = body.querySelector('#lu-down-spell-note');
        if (note) note.textContent = this._levelDownSpellNote(className, to);
      });
    });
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
      ? all.filter(m => m.isRacial || m.note || m.subclass === canonical)
      : all;
    if (!matches.length) return '';
    const sorted = [...matches].sort((a, b) => a.grantLevel - b.grantLevel);
    const named = sorted.filter(m => !m.note).map(m => `${m.subclass} (lv. ${m.grantLevel})`).join(', ');
    const label = [named && `Always prepared for free from: ${named}`, ...sorted.filter(m => m.note).map(m => m.note)].filter(Boolean).join(' ');
    const cls = 'subclass-spell-warn' + (currentSubclass ? ' subclass-spell-warn--current' : '');
    return `<span class="${cls}" data-warn-label="${label}">⚠</span>`;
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

  // How hit points grow, as Maximum HP's settings on the sheet say: the fixed value, half the
  // hit die, the whole die, a roll for each new level, or left to the player ('manual').
  _hpMethod() {
    return Sheet.hpMethod();
  },

  // The hit die's share of a level for a way (a roll counts as the fixed value until it is rolled).
  _hpDieShare(method, faces) {
    return { max: faces, avg: Math.floor(faces / 2 + 0.5) }[method] ?? Math.floor(faces / 2) + 1;
  },

  _calcHpGain() {
    const n = this._numLevels();
    if (n <= 0) return 0;
    const method = this._hpMethod();
    if (method === 'manual') return 0;
    const { hitDieFaces, conMod } = this._getHpStats();
    if (method === 'roll') return this._hp.rolls.slice(0, n).reduce((sum, r) => sum + Math.max(1, r.roll + conMod), 0);
    return n * Math.max(1, this._hpDieShare(method, hitDieFaces) + conMod);
  },

  // What the level change does to the hit point maximum. Going down takes off what a level gives
  // (the fixed value, for rolled hit points). Tough's share comes and goes with the levels too.
  _hpPlan() {
    const n = this._newLevel - this._startLevel;
    if (!n) return null;
    const method = this._hpMethod();
    const { hitDieFaces: faces, conMod } = this._getHpStats();
    const share = this._hpDieShare(method, faces);
    const before = parseInt(Sheet.lv('hpMax', 0)) || 0;
    const plan = { n, method, faces, conMod, share, before, change: 0, after: before };
    if (method === 'manual') return plan;
    const tough = (Sheet.lv('feats', []) || []).reduce((sum, ft) => sum + (FeatRules.table[FeatRules.nameOf(ft)]?.hpPerLevel || 0), 0) * n;
    if (n > 0 && method === 'roll' && this._hp.rolls.length < n) return { ...plan, change: null, after: null };
    plan.change = n > 0 ? this._calcHpGain() : n * Math.max(1, share + conMod);
    plan.after = Math.max(1, before + plan.change + tough);
    return plan;
  },

  // The hit point line under the level track: the maximum now and after, and how it grows.
  _hpLineHtml() {
    const p = this._hpPlan();
    if (!p) return '';
    const con = p.conMod ? ` ${p.conMod < 0 ? '−' : '+'} ${Math.abs(p.conMod)}` : '';
    const how = p.method === 'manual' ? 'stays as it is: you change it yourself'
      : p.method === 'roll' && p.n > 0 ? `roll 1d${p.faces}${con} for each level when you confirm`
      : `${{ fixed: 'fixed value', avg: 'half the hit die', max: 'whole hit die', roll: 'fixed value' }[p.method]}, ${p.share}${con} a level`;
    const delta = p.after === null || p.method === 'manual' ? '' : `<span class="lu-hp-delta">${p.after >= p.before ? '+' : '−'}${Math.abs(p.after - p.before)}</span>`;
    const to = p.method === 'manual' ? '' : `<span class="lu-hp-arrow" aria-label="to">→</span><b class="lu-hp-to">${p.after ?? '?'}</b>`;
    return `<span class="lu-hp-k">Max HP</span><b class="lu-hp-from">${p.before}</b>${to}${delta}<span class="lu-hp-how">${how}</span>`
      + `<button type="button" class="lu-hp-set" title="How hit points grow (Maximum HP settings)" aria-label="How hit points grow"></button>`;
  },

  // Hit points by roll: each new level's hit die is rolled when the level-up is confirmed, or the
  // player gives their own rolls (with their own dice). done() carries the level-up on.
  _rollHitPoints(tabs, done) {
    const queue = [];
    tabs.forEach(([cls, st]) => {
      const faces = (cls ? getClassInfo(cls) : null)?.hitDieFaces || 8;
      for (let i = st.hp.rolls.length; i < st.newLevel - st.startLevel; i++) queue.push({ st, faces, cls, level: st.startLevel + 1 + i });
    });
    if (!Dice.manual) {
      queue.forEach(q => q.st.hp.rolls.push({ roll: Dice.roll(q.faces), faces: q.faces }));
      done();
      return;
    }
    const next = () => {
      const q = queue.shift();
      if (!q) { done(); return; }
      Dice.askNumber({ title: `Hit points: ${q.cls || 'level'} ${q.level}`, text: `Roll a d${q.faces} for this level's hit points. Your Constitution modifier is added for you.`, max: q.faces },
        roll => { q.st.hp.rolls.push({ roll, faces: q.faces, own: true }); next(); });
    };
    next();
  },

  // The character as they stand at this level of the level up.
  _featCharacterAt(level) {
    const scores = {};
    Sheet.ABILITIES.forEach(ab => { scores[ab] = this._getPendingScore(ab, level); });
    const base = FeatRules.characterOf(CharStore.activeData);
    const earlier = Object.entries(this._pending)
      .filter(([lvl, p]) => parseInt(lvl) < level && p.asi?.type === 'feat' && p.asi.feat)
      .map(([, p]) => ({ name: p.asi.feat, choices: p.asi.featChoices || {} }));
    return {
      ...base,
      scores,
      level: typeof this._getPendingTotalLevel === 'function' ? this._getPendingTotalLevel() : base.level,
      feats: [...base.feats, ...earlier],
    };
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
      .filter(f => f.level === level && !f._inParentList &&
        (f.subclassShortName === shortName || f.subclassShortName === subclassName));

    // Fallback: try case-insensitive match on shortName or full name
    if (!results.length) {
      const lowerShort = shortName.toLowerCase();
      const lowerFull = subclassName.toLowerCase();
      results = details.subclassFeatures
        .filter(f => f.level === level && !f._inParentList &&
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
    this._drawTitleLevel();
    document.getElementById('lu-need')?.remove();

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
          <button class="lu-level-btn" id="lu-lvl-inc" ${this._canGainLevel() ? '' : 'disabled'} title="${this._incTip()}">+</button>
          <div class="lu-level-note" id="lu-level-note">${this._levelNote(cl, nl)}</div>
        </div>
        <div class="lu-level-track" id="lu-level-track" aria-hidden="true">${this._levelTrackHtml(cl, nl, maxLvl)}</div>
        <div class="lu-hp-line" id="lu-hp-line">${this._hpLineHtml()}</div>
      </div>`);

    body.querySelector('#lu-lvl-dec').addEventListener('click', () => this._decLevel());
    body.querySelector('#lu-lvl-inc').addEventListener('click', () => this._incLevel());
    // The gear opens Maximum HP's settings over the window; the line follows what is chosen.
    body.querySelector('#lu-hp-line').addEventListener('click', e => {
      if (!e.target.closest('.lu-hp-set')) return;
      Sheet._openHpRecalcModal({ onSave: () => { this._hp.rolls = []; this._updateHpSection(); } });
    });

    if (isSame) return;

    if (!isDown) {
      // Feature / subclass / ASI sections per level
      body.insertAdjacentHTML('beforeend', `<div id="lu-levels-container"></div>`);
      for (let lvl = cl + 1; lvl <= nl; lvl++) {
        this._appendLevelSection(lvl);
      }
    } else {
      this._renderLevelDownSection(body);
    }
  },

  // "Character level 3 → 4" (total level, across classes), or just the level when nothing changes.
  _drawTitleLevel() {
    const el = document.getElementById('levelup-total-level');
    if (!el) return;
    // A class added in this window is already kept with the character, at level 1; it isn't yet.
    const added = [...(this._added || [])].reduce((s, c) => s + this._getClassCurrentLevel(c), 0);
    const before = ((typeof Multiclass !== 'undefined') ? Multiclass.getTotalLevel() : this._startLevel) - added;
    const after = this._getPendingTotalLevel();
    el.innerHTML = after === before ? `Character level <b>${after}</b>`
      : `Character level <b class="lu-lvl-from">${before}</b><span class="lu-lvl-arrow" aria-label="to">→</span><b>${after}</b>`;
  },

  // The class's levels as a row of gems: held, gained now (or given up), and beyond what it can reach.
  _levelTrackHtml(cl, nl, maxLvl) {
    let html = '';
    for (let i = 1; i <= 20; i++) {
      const state = i <= Math.min(cl, nl) ? 'is-have' : i <= nl ? 'is-new' : i <= cl ? 'is-lost' : i > maxLvl ? 'is-out' : '';
      html += `<i class="${state}"${i === nl ? ' data-now' : ''}></i>`;
    }
    return html;
  },

  // Brings a section to the middle of the window's body. Only the body scrolls: scrolling the page
  // to it would shift the window itself and hide its title.
  _scrollBodyTo(el) {
    const body = el.closest('.levelup-body');
    if (!body) return;
    const offset = el.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
    const top = offset - (body.clientHeight - Math.min(el.offsetHeight, body.clientHeight)) / 2;
    body.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  },

  // Scrolls to a choice still to make: its section when one is named in the message, else its level.
  _showChoice({ msg, lvl, section }) {
    const named = section && document.getElementById(section);
    if (named) {
      this._scrollBodyTo(named);
      named.classList.remove('lu-wants-choice');
      void named.offsetWidth;
      named.classList.add('lu-wants-choice');
      return;
    }
    if (lvl == null) return;
    const sections = [
      [/spellbook/i, 'lu-spellbook-section'], [/Expertise/, 'lu-expertise-section'], [/Additional Fighting Style/, 'lu-add-fs-section'],
      [/Fighting Style/, 'lu-base-fs-section'], [/Favored Enemy/, 'lu-fav-enemy-section'], [/Favored Terrain/, 'lu-fav-terrain-section'],
    ];
    const hit = sections.find(([re]) => re.test(msg));
    const el = (hit && document.getElementById(`${hit[1]}-${lvl}`)) || document.getElementById(`lu-level-section-${lvl}`);
    if (!el) return;
    this._scrollBodyTo(el);
    el.classList.remove('lu-wants-choice');
    void el.offsetWidth;
    el.classList.add('lu-wants-choice');
  },

  // A choice still to make, said in the window above its buttons (not a browser alert); the Confirm
  // button shakes. It goes once something in the window changes.
  _needChoice(msg) {
    const footer = document.querySelector('#levelup-backdrop .levelup-footer');
    if (!footer) return;
    let note = document.getElementById('lu-need');
    if (!note) {
      note = document.createElement('div');
      note.id = 'lu-need';
      note.className = 'lu-need';
      note.setAttribute('role', 'alert');
      footer.before(note);
    }
    note.textContent = msg;
    note.classList.remove('is-shown');
    void note.offsetWidth;
    note.classList.add('is-shown');
    const btn = document.getElementById('levelup-confirm');
    if (btn) {
      btn.classList.remove('is-refused');
      void btn.offsetWidth;
      btn.classList.add('is-refused');
    }
    document.getElementById('levelup-body')?.addEventListener('change', () => note.remove(), { once: true });
  },

  _levelNote(cl, nl) {
    if (nl < cl) return `<span style="color:var(--red)">⚠ Reducing from ${cl}</span>`;
    const elsewhere = nl === cl && this._levelGainedIn();
    if (elsewhere) return `<span class="lu-one-level" style="color:var(--ink-faint)">One level at a time: this one goes to ${elsewhere}</span>`;
    if (nl === cl) return `<span style="color:var(--ink-faint)">Same as current</span>`;
    // XP that reached further: the levels after this one follow, one at a time.
    const xp = parseInt(document.getElementById('charXP')?.value) || 0;
    const due = Math.min(20, Sheet.levelForXP?.(xp) || 0);
    const chained = this._xpBeforeLevelUp !== undefined || this._xpChain;
    const next = chained && due > this._getPendingTotalLevel()
      ? ` <span class="lu-next-level">· XP reaches level ${due}: the next level follows this one</span>` : '';
    return `<span style="color:var(--ink-faint)">Current: ${cl}${next}</span>`;
  },

  _updatePickerUI() {
    const cl        = this._startLevel, nl = this._newLevel;
    const className = this._getActiveClass();
    const maxLvl    = this._getMaxLevelForClass(className);
    document.getElementById('lu-level-val').textContent = nl;
    document.getElementById('lu-lvl-dec').disabled = nl <= 1;
    const inc = document.getElementById('lu-lvl-inc');
    inc.disabled = !this._canGainLevel();
    inc.title = this._incTip();
    document.getElementById('lu-level-note').innerHTML = this._levelNote(cl, nl);
    this._drawTitleLevel();
    const track = document.getElementById('lu-level-track');
    if (track) track.innerHTML = this._levelTrackHtml(cl, nl, maxLvl);
    this._updateHpSection();
    const addBtn = document.getElementById('lu-tab-add');
    if (addBtn) {
      addBtn.disabled = !this._canAddClass();
      addBtn.title = this._atCap() ? 'Level 20 reached' : addBtn.disabled ? `One level at a time: take back the level in ${this._levelGainedIn() || this._getActiveClass()} first` : '';
    }
  },

  // What + does, or why it can't.
  _incTip() {
    if (this._canGainLevel()) return this._newLevel < this._startLevel ? 'Put a level back' : 'Gain a level';
    if (this._newLevel >= this._getMaxLevelForClass(this._getActiveClass())) return 'Level 20 reached';
    const elsewhere = this._levelGainedIn();
    return elsewhere ? `One level at a time: take back the level in ${elsewhere} first`
      : 'One level at a time: confirm this level, then level up again for the next';
  },

  _incLevel() {
    if (!this._canGainLevel()) return;
    // Raising another class takes the level the window put in (Level Up's, or XP's) from where it was:
    // the level goes to this class instead of one more on top.
    if (this._auto && this._getActiveClass() !== this._autoTab) this._releaseAutoLevel();
    this._auto = 0;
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
    this._auto = 0;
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
    const classInfo = className ? getClassInfoFor(className, this._getEffectiveSubclass(level)) : null;
    const features = className ? getClassFeaturesByLevel(className) : {};
    const featuresAtLevel = features[level] || [];

    if (!this._pending[level]) this._pending[level] = {};

    const subclassLevel = this.SUBCLASS_LEVELS[className] || 3;
    const storedSubclass = (Sheet.lv(this._getActiveSubclassKey(), '') || '').trim();
    // Also check pending subclass choice (user may have picked one during this session)
    const pendingSubclass = this._pending[subclassLevel]?.subclass || this._pending[level]?.subclass || '';
    const existingSubclass = pendingSubclass || storedSubclass;
    // Always show subclass picker at the subclass level (even if already chosen), or at
    // the first level gained if that level has passed without one.
    const showsSubclass = this._showsSubclassPicker(level, subclassLevel, storedSubclass) && classInfo?.subclasses?.length > 0;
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

    // An optional feature taken replaces its original and that one's improvements (Deft Explorer for
    // Natural Explorer). Its own Improvement comes with it, not as another choice, and doesn't show without it.
    const optState = Sheet._optionalFeatureState(features, [...(Sheet.lv('optionalFeatures', []) || []), ...Object.values(this._pending).flatMap(p => p?.optionalFeatures || [])]);
    filteredClassFeatures = filteredClassFeatures
      .filter(f => !optState.isReplaced(f.name) && !(f.isVariant && / Improvement$/.test(f.name) && !optState.isTaken(f.name)))
      .map(f => (f.isVariant && / Improvement$/.test(f.name) ? { ...f, isVariant: false } : f));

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
          <div class="lu-opt-note" data-note-for="${f.name}">${on ? this._optionalFeatureNote(f.name) : ''}</div>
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
            <div id="lu-feat-picker-${level}"></div>
            <div id="lu-feat-choices-${level}"></div>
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

    // Metamagic (Sorcerer) — 2 options at level 3, then 1 more at 10 and 17.
    // Replacing one is Tasha's Sorcerous Versatility, at Ability Score Improvement levels.
    const mmGainFixed = className === 'Sorcerer' ? this._metamagicGain(level) : 0;
    const mmSwapAllowed = className === 'Sorcerer' && this.ASI_LEVELS.includes(level);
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
            ${this._spellSchoolHint(className, level)}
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
    // Class options (Infusions, Invocations...) and subclass feature choices this level asks for.
    this._renderLevelChoices(level);
  },

  // ---- Class options and subclass feature choices, asked in the window ----
  // Cards to choose from: a class's options (Infusions, Invocations, Maneuvers...), a subclass's
  // features (Hunter's Prey), or spells. Each has its name, book, what stands in its way, and what it
  // does. Once enough are chosen the rest close, so no more can be taken than the level gives.
  // items: [{ value, label, src, desc, unmet: [], notes: [] }].
  _optionCardsHtml(items, { picked = [], need = 1, multi = true, label = '' } = {}) {
    const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const full = picked.length >= need;
    if (!items.length) return '<div class="lu-opt-none">Nothing to choose from.</div>';
    return `<div class="lu-sc-cards lu-opt-cards" role="${multi ? 'group' : 'radiogroup'}"${label ? ` aria-label="${esc(label)}"` : ''}>${items.map(it => {
      const on = picked.includes(it.value);
      const closed = !on && (it.unmet?.length > 0 || (multi && full));
      const why = it.unmet?.length ? `${it.unmet.join('. ')}.` : (closed ? `You've chosen ${need}. Take one off to choose this.` : '');
      return `<button type="button" class="lu-sc-card lu-opt-card${on ? ' is-on' : ''}${closed ? ' is-closed' : ''}" role="${multi ? 'checkbox' : 'radio'}" aria-checked="${on}"${closed ? ' aria-disabled="true"' : ''} data-opt="${esc(it.value)}"${it.desc || why ? ` title="${esc([why, it.desc].filter(Boolean).join('\n\n'))}"` : ''}>
        <span class="lu-sc-name">${esc(it.label)}</span>${it.src ? `<span class="lu-sc-src">${esc(it.src)}</span>` : ''}
        ${it.unmet?.length ? `<span class="lu-opt-why">${esc(it.unmet.join('. '))}.</span>` : ''}
        ${it.notes?.length ? `<span class="lu-opt-note">${esc(it.notes.join('. '))}.</span>` : ''}
        ${it.desc ? `<span class="lu-sc-blurb">${esc(it.desc)}</span>` : ''}</button>`;
    }).join('')}</div>`;
  },

  // A card pressed: on or off. With several to choose, no more than the number; with one, it replaces.
  _toggleOption(list, value, need, multi = true) {
    if (list.includes(value)) return list.filter(v => v !== value);
    if (!multi) return [value];
    return list.length < need ? [...list, value] : list;
  },

  // The class options a level asks for (Infusions, Invocations, Maneuvers, a Pact Boon...), each with
  // how many to choose there: what the level allows, less what's held, required, or chosen at the
  // levels before it in this window.
  _optionPicksAt(level) {
    if (typeof getOptionalFeaturePicks !== 'function') return [];
    const className = this._getActiveClass();
    const held = Sheet.lv('optionalPicks', {}) || {};
    return getOptionalFeaturePicks([{ className, level, subclassName: this._getEffectiveSubclass(level) }]).map(pick => {
      const required = Object.entries(pick.required || {}).filter(([at]) => level >= parseInt(at)).flatMap(([, names]) => names.map(n => n.split('|')[0]));
      const earlier = Object.entries(this._pending).filter(([l]) => Number(l) < level).flatMap(([, p]) => p?.options?.[pick.key] || []);
      const have = [...new Set([...(held[pick.key] || []), ...required, ...earlier])];
      return { ...pick, level, required, have, need: Math.max(0, pick.count - have.length) };
    }).filter(p => p.need > 0);
  },

  // What a class option can be, as cards: what's held already isn't offered, and what can't be taken
  // yet (a level, a Pact Boon, a spell) shows why. A Pact Boon chosen in this window counts.
  _optionItems(pick) {
    const chosen = { ...(Sheet.lv('optionalPicks', {}) || {}) };
    Object.entries(this._pending).forEach(([l, p]) => {
      if (Number(l) > pick.level) return;
      Object.entries(p?.options || {}).forEach(([k, names]) => { chosen[k] = [...(chosen[k] || []), ...names]; });
    });
    const known = (Sheet.lv('charSpells', []) || []).map(s => s.name);
    return getOptionalFeaturesFor(pick)
      .filter(o => !pick.have.includes(o.name))
      .map(o => {
        const { unmet, notes } = getOptionPrerequisites(o, pick, chosen, known);
        return { value: o.name, label: o.name, src: o.source, desc: entriesToText(o.entries), unmet, notes };
      })
      .sort((a, b) => (a.unmet.length > 0) - (b.unmet.length > 0) || a.label.localeCompare(b.label));
  },

  // A subclass's feature choices (a Hunter's Prey) a level asks for: each at the first level in the
  // window that reaches it, unless it's made already.
  _subclassChoicesAt(level) {
    const className = this._getActiveClass();
    const sub = this._getEffectiveSubclass(level);
    const pack = sub && typeof ContentPacks !== 'undefined' ? ContentPacks.get(className, sub) : null;
    if (!pack?.choices) return [];
    const saved = Sheet.lv('subclassChoices', {}) || {};
    return pack.choices
      .filter(c => c.options && (!c.when || c.when()) && level === Math.max(c.level, this._startLevel + 1))
      .map(c => ({ pack, choice: c, key: ContentPacks._choiceKey(className, sub, c.id) }))
      .filter(({ key }) => saved[key] === undefined);
  },

  // The id of a choice's section in the window.
  _choiceSectionId(level, key) { return `lu-choice-${level}-${String(key).replace(/[^a-z0-9]+/gi, '-')}`; },

  // A level's class options and subclass choices, drawn (again) into its section. They follow the
  // subclass chosen and the levels before, so a change there draws the later levels again.
  _renderLevelChoices(level) {
    const sectionEl = document.getElementById(`lu-level-section-${level}`);
    if (!sectionEl) return;
    const p = this._pending[level] ??= {};
    p.options ??= {};
    p.choices ??= {};
    const picks = this._optionPicksAt(level);
    const choices = this._subclassChoicesAt(level);
    // Choices that aren't asked here any more (another subclass) go.
    Object.keys(p.options).forEach(k => { if (!picks.some(x => x.key === k)) delete p.options[k]; });
    Object.keys(p.choices).forEach(k => { if (!choices.some(x => x.key === k)) delete p.choices[k]; });
    let host = sectionEl.querySelector(':scope > .lu-choices-host');
    if (!picks.length && !choices.length) { host?.remove(); return; }
    if (!host) {
      host = document.createElement('div');
      host.className = 'lu-choices-host';
      sectionEl.appendChild(host);
      host.addEventListener('click', e => {
        const card = e.target.closest('.lu-opt-card');
        if (!card || card.classList.contains('is-closed')) return;
        const sec = card.closest('[data-choice-key]');
        const key = sec.dataset.choiceKey;
        const pend = this._pending[level];
        if (sec.dataset.choiceKind === 'option') {
          const pick = this._optionPicksAt(level).find(x => x.key === key);
          if (!pick) return;
          pend.options[key] = this._toggleOption(pend.options[key] || [], card.dataset.opt, pick.need, true);
        } else if (pend.choices[key] === card.dataset.opt) delete pend.choices[key];
        else pend.choices[key] = card.dataset.opt;
        // Later levels follow: what's left to choose, and what a Pact Boon opens.
        for (let l = level; l <= this._newLevel; l++) this._renderLevelChoices(l);
        document.getElementById('levelup-body')?.dispatchEvent(new Event('change'));
      });
    }
    const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    host.innerHTML = [
      ...picks.map(pick => {
        const items = this._optionItems(pick);
        const picked = (p.options[pick.key] = (p.options[pick.key] || []).filter(n => items.some(i => i.value === n)).slice(0, pick.need));
        return `<div class="lu-section lu-choice-section" id="${this._choiceSectionId(level, pick.key)}" data-choice-kind="option" data-choice-key="${esc(pick.key)}">
          <div class="lu-section-title">${esc(pick.name)}</div>
          <div class="lu-choice-hint">Choose ${pick.need}${pick.have.length ? ` more (you have ${pick.have.length})` : ''}. ${esc(pick.className)} level ${level} lets you have ${pick.count}.</div>
          ${this._optionCardsHtml(items, { picked, need: pick.need, label: pick.name })}
          <div class="lu-points-left">${picked.length} of ${pick.need} chosen</div>
        </div>`;
      }),
      ...choices.map(({ pack, choice, key }) => {
        const items = Object.keys(choice.options).map(name => ({ value: name, label: name, desc: choice.options[name].desc || Sheet._subclassFeatureSummary(pack.className, pack.name, name) }));
        const picked = p.choices[key] ? [p.choices[key]] : [];
        return `<div class="lu-section lu-choice-section" id="${this._choiceSectionId(level, key)}" data-choice-kind="subclass" data-choice-key="${esc(key)}">
          <div class="lu-section-title">${esc(choice.label.split(':')[0])}</div>
          <div class="lu-choice-hint">${esc(choice.label.split(':').slice(1).join(':').trim() || 'Choose one.')}</div>
          ${this._optionCardsHtml(items, { picked, need: 1, multi: false, label: choice.label })}
        </div>`;
      }),
    ].join('');
  },

  // Going down: the class options and subclass choices the removed levels gave. Recorded ones go
  // by the record; options held beyond what the lower level allows, unrecorded, are the player's to
  // pick. [{ key, name, gone: [names], need, offer: [names], picked: [] }] and subclass choice keys.
  _choicesLostGoingDown(className, from, to) {
    const levelLog = (Sheet.lv('levelLog', {}) || {})[className] || {};
    const held = Sheet.lv('optionalPicks', {}) || {};
    const subNow = _activeSubclassOf(className);
    const subclassGoes = to < (this.SUBCLASS_LEVELS[className] || 3);
    const subAfter = subclassGoes ? '' : subNow;
    const recordedGone = {};
    for (let lvl = from; lvl > to; lvl--) {
      Object.entries(levelLog[lvl]?.options || {}).forEach(([k, names]) => { (recordedGone[k] ??= []).push(...names); });
    }
    const before = typeof getOptionalFeaturePicks === 'function' ? getOptionalFeaturePicks([{ className, level: from, subclassName: subNow }]) : [];
    const after = to > 0 && typeof getOptionalFeaturePicks === 'function' ? getOptionalFeaturePicks([{ className, level: to, subclassName: subAfter }]) : [];
    const options = before.map(pick => {
      const have = held[pick.key] || [];
      const gone = (recordedGone[pick.key] || []).filter(n => have.includes(n));
      const left = have.filter(n => !gone.includes(n));
      const allowed = after.find(x => x.key === pick.key)?.count || 0;
      const need = Math.max(0, left.length - allowed);
      return { key: pick.key, name: pick.name, gone, need, offer: need ? left : [], picked: need && need === left.length ? [...left] : [] };
    }).filter(o => o.gone.length || o.need);
    // A subclass choice goes with its level, or with the subclass.
    const pack = subNow && typeof ContentPacks !== 'undefined' ? ContentPacks.get(className, subNow) : null;
    const saved = Sheet.lv('subclassChoices', {}) || {};
    const choices = (pack?.choices || [])
      .map(c => ({ key: ContentPacks._choiceKey(className, subNow, c.id), label: c.label.split(':')[0], level: c.level }))
      .filter(c => saved[c.key] !== undefined && (subclassGoes || c.level > to))
      .map(c => ({ ...c, value: Array.isArray(saved[c.key]) ? saved[c.key].join(', ') : saved[c.key] }));
    return { options, choices };
  },

  // What the removed levels gave that the window takes back, from the record: ability increases,
  // feats, Fighting Styles, Favored Enemies and Terrains, class feature variants, Metamagic, skills.
  // Levels taken before the record existed are listed for the player to change.
  _levelGainsGoingDown(className, from, to) {
    const levelLog = (Sheet.lv('levelLog', {}) || {})[className] || {};
    const lines = [];
    const unrecordedAsi = [];
    for (let lvl = from; lvl > to; lvl--) {
      const rec = levelLog[lvl];
      if (!rec) {
        if (this._isAsiLevel(lvl, className)) unrecordedAsi.push(lvl);
        continue;
      }
      const asi = Object.entries(rec.asi || {}).filter(([, d]) => d).map(([ab, d]) => `${Sheet.ABILITY_NAMES[ab] || ab} −${d}`);
      if (asi.length) lines.push(`Level ${lvl}: ${asi.join(', ')}`);
      if (rec.feat) lines.push(`Level ${lvl}: the ${rec.feat} feat`);
      (rec.styles || []).forEach(s => lines.push(`Level ${lvl}: Fighting Style: ${s}`));
      if (rec.favoredEnemy) lines.push(`Level ${lvl}: Favored Enemy: ${rec.favoredEnemy}`);
      if (rec.favoredTerrain) lines.push(`Level ${lvl}: Favored Terrain: ${rec.favoredTerrain}`);
      (rec.variants || []).forEach(v => lines.push(`Level ${lvl}: ${v}`));
      (rec.metamagic?.added || []).forEach(m => lines.push(`Level ${lvl}: Metamagic: ${m}`));
      if (rec.metamagic?.swapIn) lines.push(`Level ${lvl}: Metamagic ${rec.metamagic.swapIn} goes back to ${rec.metamagic.swapOut}`);
      (rec.skills || []).forEach(k => lines.push(`Level ${lvl}: proficiency in ${FeatRules.skillLabel(k)}`));
    }
    return { lines, unrecordedAsi };
  },

  // Takes back what a level gave, by its record. Returns whether it had one.
  _undoLevel(className, lvl) {
    const log = Sheet.lv('levelLog', {}) || {};
    const rec = log[className]?.[lvl];
    if (!rec) return false;
    Object.entries(rec.asi || {}).forEach(([ab, d]) => {
      if (!d) return;
      const v = Math.max(1, Sheet.getAbilityScore(ab) - d);
      const el = document.getElementById(ab);
      if (el) el.value = v;
      Sheet.sv(ab, v);
    });
    const dropFeat = name => {
      const entry = (Sheet.lv('feats', []) || []).find(f => Sheet._featName(f) === name);
      if (entry) Sheet.removeFeat(entry);
    };
    if (rec.feat) dropFeat(rec.feat);
    (rec.styles || []).forEach(dropFeat);
    const dropOne = (key, value) => {
      const list = [...(Sheet.lv(key, []) || [])];
      const at = list.lastIndexOf(value);
      if (at >= 0) { list.splice(at, 1); Sheet.sv(key, list); }
    };
    if (rec.favoredEnemy) dropOne('favoredEnemies', rec.favoredEnemy);
    if (rec.favoredTerrain) dropOne('favoredTerrains', rec.favoredTerrain);
    (rec.variants || []).forEach(v => dropOne('optionalFeatures', v));
    if (rec.metamagic) {
      let mm = [...(Sheet.lv('charMetamagic', []) || [])].filter(m => !(rec.metamagic.added || []).includes(m));
      if (rec.metamagic.swapIn) mm = mm.map(m => (m === rec.metamagic.swapIn ? rec.metamagic.swapOut : m));
      Sheet.sv('charMetamagic', mm);
    }
    (rec.skills || []).forEach(k => {
      Sheet.sv(`skillProf_${k}`, false);
      const toggle = document.querySelector(`.skill-state-toggle[data-skill="${k}"]`);
      if (toggle) toggle.dataset.state = Sheet.lv(`skillExpert_${k}`, false) ? '2' : '0';
    });
    if (rec.options) {
      const picks = { ...(Sheet.lv('optionalPicks', {}) || {}) };
      Object.entries(rec.options).forEach(([k, names]) => { if (picks[k]) picks[k] = picks[k].filter(n => !names.includes(n)); });
      Sheet.sv('optionalPicks', picks);
    }
    if (rec.choices?.length) {
      const saved = { ...(Sheet.lv('subclassChoices', {}) || {}) };
      rec.choices.forEach(k => delete saved[k]);
      Sheet.sv('subclassChoices', saved);
    }
    delete log[className][lvl];
    Sheet.sv('levelLog', log);
    return true;
  },

  // All a class's levels from one to another come off: what each recorded level gave, then class
  // options and subclass choices beyond what the lower level allows.
  _takeBackLevels(className, from, to, lost = this._choicesLostGoingDown(className, from, to)) {
    for (let lvl = from; lvl > to; lvl--) this._undoLevel(className, lvl);
    const picks = { ...(Sheet.lv('optionalPicks', {}) || {}) };
    lost.options.forEach(o => {
      const drop = new Set([...o.gone, ...o.picked]);
      if (picks[o.key]) picks[o.key] = picks[o.key].filter(n => !drop.has(n));
      if (picks[o.key] && !picks[o.key].length) delete picks[o.key];
    });
    if (to === 0) Object.keys(picks).forEach(k => { if (k.startsWith(`${className}:`)) delete picks[k]; });
    Sheet.sv('optionalPicks', picks);
    const saved = { ...(Sheet.lv('subclassChoices', {}) || {}) };
    lost.choices.forEach(c => delete saved[c.key]);
    if (to === 0) Object.keys(saved).forEach(k => { if (k.startsWith(`${className}:`)) delete saved[k]; });
    Sheet.sv('subclassChoices', saved);
    const log = Sheet.lv('levelLog', {}) || {};
    if (log[className]) {
      Object.keys(log[className]).forEach(l => { if (parseInt(l) > to) delete log[className][l]; });
      Sheet.sv('levelLog', log);
    }
  },

  // What happens after class options change: their resources, spells, and the Features tab.
  _afterOptionsChange() {
    if (typeof ClassResources !== 'undefined') {
      ClassResources.reconcileResources(CharStore.activeData);
      Sheet.sv('resources', CharStore.activeData.resources);
      Sheet.renderResources?.();
    }
    Sheet._syncOptionSpells?.();
    Sheet._renderChosenOptions?.();
  },

  // The level-down's section for class options and subclass choices that go.
  _choicesDownHtml() {
    const lost = this._pending._downChoices;
    if (!lost || (!lost.options.length && !lost.choices.length)) return '';
    const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const rows = [
      ...lost.choices.map(c => `<li><div class="lu-feature-name">${esc(c.label)}: ${esc(c.value)}</div></li>`),
      ...lost.options.flatMap(o => [...o.gone, ...(o.need && o.offer.length === o.need ? o.offer : [])].map(n => `<li><div class="lu-feature-name">${esc(o.name)}: ${esc(n)}</div></li>`)),
    ].join('');
    const asks = lost.options.filter(o => o.need && o.offer.length > o.need).map(o => `
      <div class="lu-down-hint">The levels you're removing allowed ${o.need} more ${esc(o.name)}, and the app has no record of which. Choose ${o.need} to give up.</div>
      <div class="lu-down-choose" data-down-option="${esc(o.key)}">${o.offer.map(n => `
        <label class="lu-down-spell"><input type="checkbox" data-down-option-pick="${esc(n)}"${o.picked.includes(n) ? ' checked' : ''}><span class="lu-down-spell-name">${esc(n)}</span></label>`).join('')}</div>`).join('');
    return `<div class="lu-section lu-down-choices" id="lu-down-choices">
        <div class="lu-section-title" style="color:var(--red)">Class Options That Go</div>
        ${rows ? `<ul class="lu-features-list">${rows}</ul>` : ''}${asks}
      </div>`;
  },

  _bindChoicesDown(body) {
    const lost = this._pending._downChoices;
    body.querySelectorAll('[data-down-option]').forEach(box => {
      const o = lost.options.find(x => x.key === box.dataset.downOption);
      box.addEventListener('change', e => {
        const cb = e.target.closest('[data-down-option-pick]');
        if (!cb || !o) return;
        const name = cb.dataset.downOptionPick;
        if (cb.checked) {
          if (o.picked.length >= o.need) { cb.checked = false; return; }
          o.picked.push(name);
        } else o.picked = o.picked.filter(n => n !== name);
        box.querySelectorAll('[data-down-option-pick]').forEach(x => { x.disabled = !x.checked && o.picked.length >= o.need; });
      });
      box.querySelectorAll('[data-down-option-pick]').forEach(x => { x.disabled = !x.checked && o.picked.length >= o.need; });
    });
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
      // A spell chosen for another level in this window is taken: the same one twice would be one.
      const chosenAt = new Map();
      Object.entries(this._pending).forEach(([l, pend]) => {
        if (Number(l) !== level) (pend?.newSpells || []).forEach(n => chosenAt.set(n.toLowerCase(), l));
      });
      filtered.forEach(spell => {
        const takenAt = chosenAt.get(spell.name.toLowerCase());
        const alreadyKnown = currentSpells.has(spell.name.toLowerCase()) || !!takenAt;
        const isSelected = (this._pending[level].newSpells || []).includes(spell.name);
        const atMax = !isSelected && (this._pending[level].newSpells || []).length >= maxPicks;
        const row = document.createElement('label');
        row.className = 'wiz-spell-row' + (isSelected ? ' selected' : '') + (atMax || alreadyKnown ? ' disabled' : '');
        if (atMax || alreadyKnown) row.style.opacity = '0.45';
        const warnBadge1 = alreadyKnown ? '' : this._subclassWarnBadge(_scOverlapMap1, spell.name, _curSc1);
        row.innerHTML = `
          <span class="wiz-spell-col-check"><input type="checkbox" ${isSelected ? 'checked' : ''} ${atMax || alreadyKnown ? 'disabled' : ''}></span>
          <span class="wiz-spell-col-name"><span class="wiz-spell-col-name-text">${spell.name}</span>${spell.meta?.ritual ? ' <span class="spell-badge spell-badge-ritual" title="Ritual">R</span>' : ''}${warnBadge1}${takenAt ? ` <small>(chosen at level ${takenAt})</small>` : alreadyKnown ? ' <small>(known)</small>' : ''}</span>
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
          // Every level's list redraws: a spell taken here is closed at the others.
          this._spellbookRenderers.forEach(fn => fn());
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
    this._spellbookRenderers.push(() => { if (listEl.isConnected) renderList(searchEl?.value || ''); });
  },

  // ---- Prepared spell gain + swap for level-up (Bard, Ranger, etc.) ----
  // Eldritch Knight and Arcane Trickster: new spells come from two schools, with free picks at set levels.
  _spellSchoolRule(className, level) {
    return typeof ContentPacks !== 'undefined' ? ContentPacks.get(className, this._getEffectiveSubclass(level))?.spellSchools : null;
  },

  _spellSchoolHint(className, level) {
    const rule = this._spellSchoolRule(className, level);
    if (!rule) return '';
    const free = rule.freeAt[level] || 0;
    return `They must be ${rule.names} spells${free ? `, except for ${free} from any school` : ''}.`;
  },

  // A known spell from outside the two schools can only be one of the free picks, and
  // replacing one of those is the one swap that may leave the schools.
  _swapSchoolAllowed(className, level, outName, spell) {
    const rule = this._spellSchoolRule(className, level);
    if (!rule || rule.schools.includes(spell.school)) return true;
    const out = DndData.spells.find(s => s.name === outName);
    return !!out && !rule.schools.includes(out.school);
  },

  _schoolPickBlocked(className, level, spell) {
    const rule = this._spellSchoolRule(className, level);
    if (!rule || rule.schools.includes(spell.school)) return false;
    const outside = (this._pending[level].newPreparedSpells || [])
      .filter(name => !rule.schools.includes(DndData.spells.find(s => s.name === name)?.school)).length;
    return outside >= (rule.freeAt[level] || 0);
  },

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
      const freeSpells = this._freeFeatureSpells(className);
      const leftEl = document.getElementById(`lu-prep-left-${level}`);
      if (leftEl) leftEl.textContent = prepGain - (this._pending[level].newPreparedSpells || []).length;
      const filtered = eligible.filter(s =>
        s.level === activeTabLevel && (!q || s.name.toLowerCase().includes(q))
      );
      filtered.forEach(spell => {
        const freeFrom = freeSpells.get(spell.name.toLowerCase());
        const alreadyKnown = !!freeFrom || currentSpells.has(spell.name.toLowerCase()) || otherPending.has(spell.name.toLowerCase());
        const isSelected = (this._pending[level].newPreparedSpells || []).includes(spell.name);
        const atMax = (prepGain > 0 && !isSelected && (this._pending[level].newPreparedSpells || []).length >= prepGain)
          || (!isSelected && this._schoolPickBlocked(className, level, spell));
        const row = document.createElement('label');
        row.className = 'wiz-spell-row' + (isSelected ? ' selected' : '') + ((atMax || alreadyKnown) && !isSelected ? ' disabled' : '');
        if ((atMax || alreadyKnown) && !isSelected) row.style.opacity = '0.45';
        const warnBadge2 = freeFrom ? `<span class="lu-free-tag" title="Free from ${freeFrom.feature}">(free)</span>` : alreadyKnown ? '' : this._subclassWarnBadge(_scOverlapMap2, spell.name, _curSc2);
        row.innerHTML = `
          <span class="wiz-spell-col-check"><input type="checkbox" ${isSelected ? 'checked' : ''} ${(atMax || alreadyKnown) && !isSelected ? 'disabled' : ''}></span>
          <span class="wiz-spell-col-name"><span class="wiz-spell-col-name-text">${spell.name}</span>${spell.meta?.ritual ? ' <span class="spell-badge spell-badge-ritual" title="Ritual">R</span>' : ''}${warnBadge2}${alreadyKnown && !freeFrom ? ' <small>(known)</small>' : ''}</span>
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
      // Populate swap-out: the spells (level 1+) this class chose, not ones given by a race, feat,
      // item, feature or subclass — prepared flag is irrelevant
      const swappableSpells = (Sheet.lv('charSpells', []) || []).filter(s =>
        s.level > 0 && this._isChosenClassSpell(s, className)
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
          .filter(s => s.level === swapActiveTab && (!q || s.name.toLowerCase().includes(q)) && this._swapSchoolAllowed(className, level, outName, s))
          .forEach(spell => {
            const freeFrom = this._freeFeatureSpells(className).get(spell.name.toLowerCase());
            const alreadyKnown = !!freeFrom || knownSpells.has(spell.name.toLowerCase());
            const isSelected = this._pending[level].swapIn === spell.name;
            const row = document.createElement('label');
            row.className = 'wiz-spell-row' + (isSelected ? ' selected' : '') + (alreadyKnown ? ' disabled' : '');
            if (alreadyKnown) row.style.opacity = '0.45';
            const wb = freeFrom ? `<span class="lu-free-tag" title="Free from ${freeFrom.feature}">(free)</span>` : alreadyKnown ? '' : this._subclassWarnBadge(_scOverlapMap2, spell.name, _curScSwap);
            row.innerHTML = `
              <span class="wiz-spell-col-check"><input type="radio" name="lu-swap-in-radio-${level}" ${isSelected ? 'checked' : ''} ${alreadyKnown ? 'disabled' : ''}></span>
              <span class="wiz-spell-col-name"><span class="wiz-spell-col-name-text">${spell.name}</span>${spell.meta?.ritual ? ' <span class="spell-badge spell-badge-ritual" title="Ritual">R</span>' : ''}${wb}${alreadyKnown && !freeFrom ? ' <small>(known)</small>' : ''}</span>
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

      this._preparedRenderers.push(() => renderSwapList(swapSearchEl?.value || ''));
      swapOutEl.addEventListener('change', showSwapInSection);
      swapSearchEl?.addEventListener('input', () => renderSwapList(swapSearchEl.value));
    }
  },

  // Cross-level re-render registries
  _cantripRenderers: [],
  _preparedRenderers: [],
  _spellbookRenderers: [],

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

    // Populate "replace" dropdown with the cantrips this class chose (not a race's, feat's, item's...)
    const currentSpells = Sheet.lv('charSpells', []) || [];
    const knownCantrips = currentSpells.filter(s => s.level === 0 && this._isChosenClassSpell(s, className));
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
    const gain = this._metamagicGain(level);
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
        // A spell this makes free comes off your picks, so the pick isn't wasted.
        const free = this._freeFeatureSpells();
        const dropped = [];
        Object.entries(this._pending).forEach(([lvl, p]) => {
          if (!parseInt(lvl)) return;
          (p.newPreparedSpells || []).filter(n => free.has(n.toLowerCase())).forEach(n => dropped.push(n));
          if (p.newPreparedSpells) p.newPreparedSpells = p.newPreparedSpells.filter(n => !free.has(n.toLowerCase()));
          if (p.swapIn && free.has(p.swapIn.toLowerCase())) {
            dropped.push(p.swapIn);
            document.getElementById(`lu-swap-out-${lvl}`)?.dispatchEvent(new Event('change'));
          }
        });
        this._rerenderAllPrepared();
        const note = sec.querySelector(`.lu-opt-note[data-note-for="${name}"]`);
        if (note) note.textContent = this._optionalFeatureNote(name, dropped);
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
    if (className !== 'Ranger' || ![1, 6, 14].includes(level) || this._optionalFeatureOn('Favored Foe')) return;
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
    if (className !== 'Ranger' || ![1, 6, 10].includes(level) || this._optionalFeatureOn('Deft Explorer')) return;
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

  // The hit point line follows the levels, and any Constitution raised on the way.
  _updateHpSection() {
    const line = document.getElementById('lu-hp-line');
    if (line) line.innerHTML = this._hpLineHtml();
  },

  // ---- Level-down section ----
  _renderLevelDownSection(body) {
    const className = this._getActiveClass();
    const nl = this._newLevel;
    const cl = this._startLevel;

    // Build summary of features being lost
    const lostItems = [];
    const subclassLevel = this.SUBCLASS_LEVELS[className] || 3;
    if (nl < subclassLevel && cl >= subclassLevel) {
      const sc = (Sheet.lv(this._getActiveSubclassKey(), '') || '').trim();
      lostItems.push(`Subclass${sc ? ' (' + sc + ')' : ''}`);
    }
    const escD = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const gains = this._levelGainsGoingDown(className, cl, nl);
    lostItems.push(...gains.lines.map(escD));
    gains.unrecordedAsi.forEach(lvl => lostItems.push(`Level ${lvl}: Ability Score Improvement or feat`));
    getFeatureSpellTables(className).forEach(table => {
      if (!this._optionalFeatureOn(table.feature)) return;
      table.spells.filter(s => s.level > nl && s.level <= cl).forEach(s => lostItems.push(`Level ${s.level}: ${s.name} (${table.feature})`));
    });
    this._pending._down = this._spellsLostGoingDown(className, cl, nl);
    this._pending._downExpert = this._expertiseLostGoingDown(className, cl, nl);
    this._pending._downChoices = this._choicesLostGoingDown(className, cl, nl);

    const lostHtml = lostItems.length
      ? `<div class="lu-section">
          <div class="lu-section-title" style="color:var(--red)">Features That Will Be Removed</div>
          <ul class="lu-features-list">${lostItems.map(i => `<li><div class="lu-feature-name">${i}</div></li>`).join('')}</ul>
          <div class="lu-down-hint">${gains.unrecordedAsi.length
            ? `These come off when you confirm, except the Ability Score Improvement or feat from level${gains.unrecordedAsi.length > 1 ? 's' : ''} ${gains.unrecordedAsi.join(', ')}: it was taken before the app kept a record, so change it yourself.`
            : 'These come off when you confirm.'}</div>
        </div>`
      : '';

    body.insertAdjacentHTML('beforeend', lostHtml + this._choicesDownHtml() + this._expertiseSectionHtml() + this._levelDownSpellsHtml(className, nl));

    this._bindLevelDownSpells(body, className, nl);
    this._bindLevelDownExpertise(body);
    this._bindChoicesDown(body);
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
      drawCards(subclasses);
    };

    // The same choice as cards: the name, its book, and the first line of what it is.
    const esc = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const blurb = name => {
      // The subclass's own intro feature, wherever it sits (Sorcerer origins open at 1st level, say).
      const levels = [this.SUBCLASS_LEVELS[className] || 3, ...Array.from({ length: 20 }, (_, i) => i + 1)];
      let intro = null;
      for (const l of levels) {
        const feats = this._getSubclassFeaturesAtLevel(name, className, l) || [];
        intro = feats.find(f => f.name === name) || (l === levels[0] ? null : feats[0]) || null;
        if (intro) break;
      }
      const text = String(intro?.text || intro?.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const first = (text.match(/^.*?[.!?](\s|$)/) || [text])[0].trim();
      return first.length > 150 ? first.slice(0, 147).replace(/\s+\S*$/, '') + '…' : first;
    };
    const drawCards = list => {
      let grid = sectionEl.querySelector(`#lu-sc-cards-${level}`);
      if (!grid) {
        grid = document.createElement('div');
        grid.id = `lu-sc-cards-${level}`;
        grid.className = 'lu-sc-cards';
        grid.setAttribute('role', 'radiogroup');
        grid.setAttribute('aria-label', 'Subclass');
        sel.after(grid);
        grid.addEventListener('click', e => {
          const card = e.target.closest('.lu-sc-card');
          if (!card || sel.value === card.dataset.sc) return;
          sel.value = card.dataset.sc;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        });
      }
      const current = sel.value || existingSubclass || '';
      grid.innerHTML = list.map(sc => `<button type="button" class="lu-sc-card${sc.name === current ? ' is-on' : ''}" role="radio" aria-checked="${sc.name === current}" data-sc="${esc(sc.name)}">
          <span class="lu-sc-name">${esc(sc.name)}</span>${sc.src ? `<span class="lu-sc-src">${esc(sc.src)}</span>` : ''}
          <span class="lu-sc-blurb">${esc(blurb(sc.name))}</span></button>`).join('');
    };
    const markCards = () => sectionEl.querySelectorAll(`#lu-sc-cards-${level} .lu-sc-card`).forEach(card => {
      const on = card.dataset.sc === sel.value;
      card.classList.toggle('is-on', on);
      card.setAttribute('aria-checked', String(on));
    });
    sel.addEventListener('change', markCards);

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
      const castingBefore = getClassInfoFor(className, this._pending[level].subclass || '')?.casterProgression;
      this._pending[level].subclass = sel.value || existingSubclass || null;

      // A subclass that brings its own casting needs spell and cantrip sections this level.
      if (getClassInfoFor(className, this._pending[level].subclass || '')?.casterProgression !== castingBefore) {
        this._buildModal();
        return;
      }

      // Re-render spell/cantrip pickers so subclass-granted spells update their warning badges
      (this._preparedRenderers || []).forEach(fn => fn());
      (this._cantripRenderers || []).forEach(fn => fn());
      // A subclass brings its own options (Maneuvers) and choices (Hunter's Prey).
      for (let l = this._startLevel + 1; l <= this._newLevel; l++) this._renderLevelChoices(l);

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

    // Feat list: open feats, then greyed ones with what they need.
    const featPicker = sectionEl.querySelector(`#lu-feat-picker-${level}`);
    const featChoices = sectionEl.querySelector(`#lu-feat-choices-${level}`);
    if (featPicker && featChoices) {
      let ignorePrereqs = false;
      const openList = () => {
        FeatUI.renderPicker(featPicker, {
          char: this._featCharacterAt(level),
          allowOverride: true,
          onOverride: on => { ignorePrereqs = on; if (this._pending[level]?.asi) this._pending[level].asi.prereqOverride = on; },
          onSelect: feat => {
            const state = { chosen: {} };
            const asi = { type: 'feat', feat: feat.name, featChoices: state.chosen, featAbility: null, prereqOverride: ignorePrereqs };
            if (!this._pending[level]) this._pending[level] = {};
            this._pending[level].asi = asi;
            FeatUI.renderChoices(featChoices, feat, state, this._featCharacterAt(level), () => {
              asi.featChoices = state.chosen;
              asi.featAbility = FeatRules.grantsOf(feat, state.chosen).ability;
              this._updateHpSection();
            });
          },
        });
        featChoices.innerHTML = '';
      };
      // The list depends on scores and earlier feats, so it's drawn when opened.
      typeRadios.forEach(radio => radio.addEventListener('change', () => { if (radio.value === 'feat') openList(); }));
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

  // ---- Confirm ----
  // The first choice still to make for the class on screen: { msg, lvl } (lvl is the level it's
  // at, when it has one), or null. Some checks look for a section in the window, so its tab is shown.
  _missingChoice() {
    const newLevel     = this._newLevel;
    const currentLevel = this._startLevel;
    const className    = this._getActiveClass();
    const classInfo    = className ? getClassInfo(className) : null;
    if (newLevel < currentLevel) {
      const downExpert = this._pending._downExpert;
      if (downExpert && downExpert.picked.length < downExpert.need) {
        return { msg: `Please choose ${downExpert.need} skill${downExpert.need > 1 ? 's' : ''} to give up Expertise in.`, lvl: null };
      }
      const short = this._pending._downChoices?.options.find(o => o.picked.length < o.need);
      if (short) return { msg: `Please choose ${short.need} ${short.name} to give up.`, lvl: null, section: 'lu-down-choices' };
      return null;
    }
    for (let lvl = currentLevel + 1; lvl <= newLevel; lvl++) {
      const p = this._pending[lvl] || {};
      const subclassLevel = this.SUBCLASS_LEVELS[className] || 3;
      const showsSubclass = this._showsSubclassPicker(lvl, subclassLevel, (Sheet.lv(this._getActiveSubclassKey(), '') || '').trim()) && classInfo?.subclasses?.length > 0;
      const existingSubclass = (Sheet.lv(this._getActiveSubclassKey(), '') || '').trim();
      if (showsSubclass && !p.subclass && !existingSubclass) {
        return { msg: `Please choose a subclass at level ${lvl} before confirming.`, lvl };
      }
      if (this._isAsiLevel(lvl, className)) {
        if (!p.asi?.type) { return { msg: `Please make an ASI choice for level ${lvl}.`, lvl }; }
        if (p.asi.type === 'asi') {
          const total = Object.values(p.asi.deltas || {}).reduce((s, v) => s + v, 0);
          if (total < 2) { return { msg: `Please spend all 2 ASI points at level ${lvl}.`, lvl }; }
        }
        if (p.asi.type === 'feat' && !p.asi.feat) { return { msg: `Please select a feat for level ${lvl}.`, lvl }; }
        if (p.asi.type === 'feat' && p.asi.feat) {
          const feat = FeatRules.find(p.asi.feat);
          const char = this._featCharacterAt(lvl);
          const pr = FeatRules.checkPrereqs(feat, char);
          if (!pr.met && !p.asi.prereqOverride) {
            return { msg: `"${p.asi.feat}": ${pr.text}.`, lvl };
          }
          if (!FeatRules.isComplete(feat, p.asi.featChoices || {}, char)) {
            return { msg: `Please finish the choices for ${p.asi.feat} at level ${lvl}.`, lvl };
          }
        }
      }
      if (this._isExpertiseLevel(lvl, className)) {
        const needed = this._expertiseCount(className);
        if (!p.expertise || p.expertise.length < needed) {
          return { msg: `Please select ${needed} skill${needed > 1 ? 's' : ''} for Expertise at level ${lvl}.`, lvl };
        }
      }
      // Spellbook spells — must pick the required number
      const _classInfoLu = classInfo || (className ? getClassInfo(className) : null);
      if (_classInfoLu?.spellbookSpellsPerLevel && lvl > 1) {
        const needed = _classInfoLu.spellbookSpellsPerLevel;
        if (!p.newSpells || p.newSpells.length < needed) {
          return { msg: `Please choose ${needed} new spellbook spell${needed > 1 ? 's' : ''} at level ${lvl}.`, lvl };
        }
      }
      // Additional Fighting Style — must pick one if section was shown
      if (p.additionalFightingStyle === null && document.getElementById(`lu-add-fs-section-${lvl}`)) {
        return { msg: `Please choose an Additional Fighting Style at level ${lvl}.`, lvl };
      }
      // Base Fighting Style — must pick one if section was shown
      if (!p.fightingStyle && document.getElementById(`lu-base-fs-section-${lvl}`)) {
        return { msg: `Please choose a Fighting Style at level ${lvl}.`, lvl };
      }
      // Favored Enemy — must pick one (or enter custom) if section was shown
      if (!p.favoredEnemy && document.getElementById(`lu-fav-enemy-section-${lvl}`)) {
        return { msg: `Please choose a Favored Enemy at level ${lvl}.`, lvl };
      }
      // Favored Terrain — must pick one (or enter custom) if section was shown
      if (!p.favoredTerrain && document.getElementById(`lu-fav-terrain-section-${lvl}`)) {
        return { msg: `Please choose a Favored Terrain at level ${lvl}.`, lvl };
      }
      // Cantrip gain — must pick the required number
      if (_classInfoLu?.cantripProgression && lvl > 1) {
        const prevC = _classInfoLu.cantripProgression[lvl - 2] ?? 0;
        const newC = _classInfoLu.cantripProgression[lvl - 1] ?? 0;
        const gain = newC - prevC;
        if (gain > 0 && (!p.newCantrips || p.newCantrips.length < gain)) {
          return { msg: `Please choose ${gain} new cantrip${gain > 1 ? 's' : ''} at level ${lvl}.`, lvl };
        }
      }
      // Cantrip swap — if one side is set, both must be
      if (_classInfoLu?.cantripSwapAllowed && lvl > 1) {
        if (p.cantripSwapOut && !p.cantripSwapIn) {
          return { msg: `Please choose a replacement cantrip at level ${lvl}.`, lvl };
        }
      }
      // Metamagic gain — must pick required number
      const mmGainNeeded = className === 'Sorcerer' ? this._metamagicGain(lvl) : 0;
      if (mmGainNeeded > 0 && (!p.newMetamagic || p.newMetamagic.length < mmGainNeeded)) {
        return { msg: `Please choose ${mmGainNeeded} Metamagic option${mmGainNeeded > 1 ? 's' : ''} at level ${lvl}.`, lvl };
      }
      // Metamagic swap — if one side is set, both must be
      if (className === 'Sorcerer' && lvl >= 2 && p.mmSwapOut && !p.mmSwapIn) {
        return { msg: `Please choose a replacement Metamagic option at level ${lvl}.`, lvl };
      }
      // Prepared/known spell gain — must pick the required number
      const _spellProg = _classInfoLu?.preparedSpellsProgression || _classInfoLu?.spellsKnownProgression;
      if (_spellProg && !_classInfoLu?.spellbookSpellsPerLevel && lvl > 1) {
        const prevMax = _spellProg[lvl - 2] ?? 0;
        const newMax = _spellProg[lvl - 1] ?? 0;
        const gain = Math.max(0, newMax - prevMax);
        const _isKnown = !_classInfoLu?.preparedSpellsProgression && !!_classInfoLu?.spellsKnownProgression;
        if (gain > 0 && (!p.newPreparedSpells || p.newPreparedSpells.length < gain)) {
          return { msg: `Please choose ${gain} new ${_isKnown ? 'known' : 'prepared'} spell${gain > 1 ? 's' : ''} at level ${lvl}.`, lvl };
        }
        // Validate swap: if one is set, both must be
        if ((p.swapOut && !p.swapIn) || (!p.swapOut && p.swapIn)) {
          return { msg: `Please complete the spell swap (select both a spell to replace and its replacement) or leave both empty.`, lvl };
        }
      }
      // Subclass spell picks (e.g. Illusion Savant)
      const _scKeyVal = `${className}:${p.subclass || existingSubclass || (Sheet.lv(this._getActiveSubclassKey(), '') || '').trim()}`;
      const _scGrantsVal = this.SUBCLASS_GRANTS[_scKeyVal]?.[lvl] || {};
      if (_scGrantsVal.spellPicks) {
        const needed = _scGrantsVal.spellPicks.count || 1;
        if (!p.subclassSpellPicks || p.subclassSpellPicks.length < needed) {
          const lbl = _scGrantsVal.spellPicks.label || 'subclass';
          return { msg: `Please choose ${needed} ${lbl} spell${needed > 1 ? 's' : ''} at level ${lvl}.`, lvl };
        }
      }
      // Conditional cantrip (e.g. Improved Illusions)
      if (_scGrantsVal.conditionalCantrip && 'conditionalCantrip' in p && !p.conditionalCantrip) {
        return { msg: `Please choose a bonus cantrip from Improved Illusions at level ${lvl}.`, lvl };
      }
      // Subclass skill proficiency picks (e.g. College of Lore)
      if (_scGrantsVal.skillProficiencyChoices) {
        const needed = typeof _scGrantsVal.skillProficiencyChoices === 'number'
          ? _scGrantsVal.skillProficiencyChoices : (_scGrantsVal.skillProficiencyChoices.count || 3);
        if (!p.subclassSkillPicks || p.subclassSkillPicks.length < needed) {
          return { msg: `Please choose ${needed} skill proficienc${needed > 1 ? 'ies' : 'y'} at level ${lvl}.`, lvl };
        }
      }
      // Magical Discoveries spell picks (e.g. College of Lore level 6)
      if (_scGrantsVal.magicalDiscoveries) {
        const needed = _scGrantsVal.magicalDiscoveries.count || 2;
        if (!p.magicalDiscoveries || p.magicalDiscoveries.length < needed) {
          const lbl = _scGrantsVal.magicalDiscoveries.label || 'Magical Discoveries';
          return { msg: `Please choose ${needed} ${lbl} spell${needed > 1 ? 's' : ''} at level ${lvl}.`, lvl };
        }
      }
      // Class options and subclass feature choices this level asks for.
      for (const pick of this._optionPicksAt(lvl)) {
        if ((p.options?.[pick.key] || []).length < pick.need) {
          return { msg: `Please choose ${pick.need} ${pick.name} at level ${lvl}.`, lvl, section: this._choiceSectionId(lvl, pick.key) };
        }
      }
      for (const { choice, key } of this._subclassChoicesAt(lvl)) {
        if (!p.choices?.[key]) return { msg: `Please choose ${choice.label.split(':')[0]} at level ${lvl}.`, lvl, section: this._choiceSectionId(lvl, key) };
      }
    }

    return null;
  },

  confirm() {
    // Save current tab, then process every tab that has a pending level change
    const _activeNow = this._getActiveClass();
    this._statsByClass[_activeNow] = {
      pending:    this._pending,
      hp:         { ...this._hp, rolls: [...this._hp.rolls] },
      newLevel:   this._newLevel,
      startLevel: this._startLevel,
    };
    let tabs = Object.entries(this._statsByClass).filter(([, s]) => s.newLevel !== s.startLevel);
    if (tabs.length === 0) { this.close(); return; }
    // Every class's choices are checked before anything changes. One still to make opens its class's
    // tab at it, so it can be made there; nothing is applied until all of them are.
    for (const [cls] of tabs) {
      if (cls !== this._getActiveClass()) this._selectTab(cls);
      const missing = this._missingChoice();
      if (missing) {
        this._needChoice(tabs.length > 1 ? `${cls}: ${missing.msg}` : missing.msg);
        this._showChoice(missing);
        return;
      }
    }
    // Checking may have changed tabs: save the one on screen again, and take the states as they are.
    const _shownNow = this._getActiveClass();
    this._statsByClass[_shownNow] = {
      pending:    this._pending,
      hp:         { ...this._hp, rolls: [...this._hp.rolls] },
      newLevel:   this._newLevel,
      startLevel: this._startLevel,
    };
    tabs = Object.entries(this._statsByClass).filter(([, s]) => s.newLevel !== s.startLevel);
    // Whether the character's level goes down overall, for its XP (a class added here counts as new).
    const levelDrop = tabs.reduce((s, [, st]) => s + (st.newLevel - st.startLevel), 0) < 0;
    // Rolled hit points are rolled now, before anything changes; then the level-up carries on.
    if (this._hpMethod() === 'roll') {
      const toRoll = tabs.filter(([, st]) => st.newLevel > st.startLevel && st.hp.rolls.length < st.newLevel - st.startLevel);
      // The open tab's rolls go back into its live state, which confirm() saves again.
      if (toRoll.length) { this._rollHitPoints(toRoll, () => { this._hp.rolls = [...this._statsByClass[_shownNow].hp.rolls]; this._updateHpSection(); this.confirm(); }); return; }
    }
    const hpRolled = { rolls: [], modifier: 0, total: 0 };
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
      const downExpert = this._pending._downExpert;
      const down = this._pending._down;
      if (down) this._applySpellLoss(className, newLevel, down.lose.filter(s => s.ticked).map(s => s.name), down.restore);
      // What the removed levels gave comes back off: by their record, and class options and subclass
      // choices beyond what the lower level allows.
      const recordedLevels = new Set(Object.keys((Sheet.lv('levelLog', {}) || {})[className] || {}).map(Number));
      this._takeBackLevels(className, currentLevel, newLevel, this._pending._downChoices || this._choicesLostGoingDown(className, currentLevel, newLevel));
      // Hit points go down by what the levels gave (Tough's share is taken off with the level).
      const hpDown = this._hpPlan()?.change || 0;
      if (hpDown) {
        const currentMax = parseInt(Sheet.lv('hpMax', 0)) || 0;
        const newMax = Math.max(1, currentMax + hpDown);
        const hpMaxEl = document.getElementById('hpMax');
        if (hpMaxEl) hpMaxEl.value = newMax;
        Sheet.sv('hpMax', newMax);
      }
      // Clear subclass if dropping below its unlock level
      const subclassLevel = this.SUBCLASS_LEVELS[className] || 3;
      if (newLevel < subclassLevel) {
        // This class's subclass (a multiclass keeps its own), not the main class's.
        const scKey = this._getActiveSubclassKey();
        if (scKey === 'charSubclass') {
          const subInput = document.getElementById('charSubclass');
          if (subInput) subInput.value = '';
        }
        Sheet.sv(scKey, '');
        // Clear subclass-granted mechanical bonuses
        Sheet.sv('subclassSpeedBonus', 0);
        Sheet.sv('subclassUnarmoredDefense', null);
        Sheet._unarmoredACActive = false;
        if (typeof Sheet.updateSubclassAccess === 'function') Sheet.updateSubclassAccess();
      }
      // Remove only the Expertise gained at the removed levels
      if (downExpert) {
        this._applyExpertiseLoss(className, newLevel, [...downExpert.recorded.filter(e => e.ticked).map(e => e.key), ...downExpert.picked]);
      }
      // Ranger: pop Favored Enemy / Favored Terrain choices gained at removed levels
      if (className === 'Ranger') {
        // Levels with a record took theirs back above.
        const dropEnemies = [1, 6, 14].filter(l => l > newLevel && l <= currentLevel && !recordedLevels.has(l)).length;
        if (dropEnemies) {
          const list = Sheet.lv('favoredEnemies', []) || [];
          Sheet.sv('favoredEnemies', list.slice(0, Math.max(0, list.length - dropEnemies)));
        }
        const dropTerrains = [1, 6, 10].filter(l => l > newLevel && l <= currentLevel && !recordedLevels.has(l)).length;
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
      // The choices were checked before anything changed: _missingChoice().
      // Apply per-level choices
      for (let lvl = currentLevel + 1; lvl <= newLevel; lvl++) {
        const p = this._pending[lvl] || {};
        const spellsBefore = (Sheet.lv('charSpells', []) || []).map(s => ({ ...s }));
        // What this level gives, kept so taking the level off can take exactly that back.
        const rec = {};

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
                (rec.asi ??= {})[ab] = Math.min(20, cur + delta) - cur;
              }
            });
          } else if (p.asi.type === 'feat' && p.asi.feat) {
            Sheet.addFeat({ name: p.asi.feat, choices: p.asi.featChoices || {} });
            rec.feat = p.asi.feat;
          }
        }

        // Apply additional fighting style (e.g. Champion Fighter)
        if (p.additionalFightingStyle) {
          if (typeof Sheet.addFeatByName === 'function') Sheet.addFeatByName(p.additionalFightingStyle);
          (rec.styles ??= []).push(p.additionalFightingStyle);
        }

        // Apply base (non-subclass) fighting style (e.g. Ranger level 2)
        if (p.fightingStyle) {
          if (typeof Sheet.addFeatByName === 'function') Sheet.addFeatByName(p.fightingStyle);
          (rec.styles ??= []).push(p.fightingStyle);
        }

        // Apply Favored Enemy / Favored Terrain (Ranger), appending each choice.
        if (p.favoredEnemy) {
          const list = Sheet.lv('favoredEnemies', []) || [];
          if (!list.includes(p.favoredEnemy)) { list.push(p.favoredEnemy); rec.favoredEnemy = p.favoredEnemy; }
          Sheet.sv('favoredEnemies', list);
        }
        if (p.favoredTerrain) {
          const list = Sheet.lv('favoredTerrains', []) || [];
          if (!list.includes(p.favoredTerrain)) { list.push(p.favoredTerrain); rec.favoredTerrain = p.favoredTerrain; }
          Sheet.sv('favoredTerrains', list);
        }

        // Apply enabled optional class-feature variants (e.g. Steady Aim)
        if (p.optionalFeatures?.length) {
          const list = Sheet.lv('optionalFeatures', []) || [];
          p.optionalFeatures.forEach(n => { if (!list.includes(n)) { list.push(n); (rec.variants ??= []).push(n); } });
          Sheet.sv('optionalFeatures', list);
        }

        // Apply expertise choices
        if (p.expertise?.length) {
          p.expertise.forEach(sk => {
            Sheet.sv(`skillExpert_${sk}`, true);
            const toggle = document.querySelector(`.skill-state-toggle[data-skill="${sk}"]`);
            if (toggle) toggle.dataset.state = '2';
          });
          const expertiseLog = Sheet.lv('expertiseLog', {}) || {};
          (expertiseLog[className] ??= {})[lvl] = [...p.expertise];
          Sheet.sv('expertiseLog', expertiseLog);
        }

        // Apply new spellbook spells
        if (p.newSpells?.length) {
          const spells = Sheet.lv('charSpells', []) || [];
          p.newSpells.forEach(name => {
            const spell = DndData.spells.find(s => s.name === name);
            const spellLevel = spell?.level || 1;
            if (!spells.some(s => s.name === name)) {
              spells.push({ name, level: spellLevel, prepared: false, cls: className });
            }
          });
          Sheet.sv('charSpells', spells);
        }

        // Apply new cantrips
        if (p.newCantrips?.length) {
          const spells = Sheet.lv('charSpells', []) || [];
          p.newCantrips.forEach(name => {
            if (!spells.some(s => s.name === name && s.level === 0)) {
              spells.push({ name, level: 0, prepared: true, cls: className });
            }
          });
          Sheet.sv('charSpells', spells);
        }

        // Apply Metamagic picks + swap
        if (p.newMetamagic?.length || (p.mmSwapOut && p.mmSwapIn)) {
          const mm = CharStore.lv('charMetamagic', []) || [];
          if (p.newMetamagic?.length) {
            p.newMetamagic.forEach(name => { if (!mm.includes(name)) { mm.push(name); ((rec.metamagic ??= {}).added ??= []).push(name); } });
          }
          if (p.mmSwapOut && p.mmSwapIn) {
            rec.metamagic = { ...rec.metamagic, swapOut: p.mmSwapOut, swapIn: p.mmSwapIn };
            const idx = mm.indexOf(p.mmSwapOut);
            if (idx !== -1) mm.splice(idx, 1);
            if (!mm.includes(p.mmSwapIn)) mm.push(p.mmSwapIn);
          }
          CharStore.sv('charMetamagic', mm);
        }

        // Apply cantrip swap
        if (p.cantripSwapOut && p.cantripSwapIn) {
          const spells = Sheet.lv('charSpells', []) || [];
          // The class's own copy goes, not an item's or a race's of the same cantrip.
          const idx = spells.findIndex(s => s.name === p.cantripSwapOut && s.level === 0 && this._isChosenClassSpell(s, className));
          if (idx !== -1) spells.splice(idx, 1);
          if (!spells.some(s => s.name === p.cantripSwapIn && s.level === 0)) {
            spells.push({ name: p.cantripSwapIn, level: 0, prepared: true, cls: className });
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
              spells.push({ name, level: spellLevel, prepared: true, cls: className });
            }
          });
          Sheet.sv('charSpells', spells);
        }

        // Apply spell swap
        if (p.swapOut && p.swapIn) {
          const spells = Sheet.lv('charSpells', []) || [];
          const idx = spells.findIndex(s => s.name === p.swapOut && s.level > 0 && this._isChosenClassSpell(s, className));
          if (idx !== -1) {
            spells.splice(idx, 1);
            const spell = DndData.spells.find(s => s.name === p.swapIn);
            const spellLevel = spell?.level || 1;
            if (!spells.some(s => s.name === p.swapIn)) {
              spells.push({ name: p.swapIn, level: spellLevel, prepared: true, cls: className });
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
              spells.push({ name, level: spell?.level || 1, prepared: false, subclass: true, cls: className });
            }
          });
          Sheet.sv('charSpells', spells);
        }

        // Apply subclass skill proficiency picks (e.g. College of Lore)
        if (p.subclassSkillPicks?.length) {
          p.subclassSkillPicks.forEach(sk => {
            if (!Sheet.lv(`skillProf_${sk}`, false)) (rec.skills ??= []).push(sk);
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
        // Class options (with any the level requires) and subclass feature choices.
        if (typeof getOptionalFeaturePicks === 'function') {
          const picks = { ...(Sheet.lv('optionalPicks', {}) || {}) };
          const added = {};
          getOptionalFeaturePicks([{ className, level: lvl, subclassName: activeSubclass }]).forEach(pick => {
            const required = Object.entries(pick.required || {}).filter(([at]) => lvl >= parseInt(at)).flatMap(([, names]) => names.map(n => n.split('|')[0]));
            const list = picks[pick.key] || [];
            const fresh = [...new Set([...required, ...(p.options?.[pick.key] || [])])].filter(n => !list.includes(n));
            if (fresh.length) { picks[pick.key] = [...list, ...fresh]; added[pick.key] = fresh; }
          });
          if (Object.keys(added).length) { Sheet.sv('optionalPicks', picks); rec.options = added; }
        }
        const madeChoices = Object.entries(p.choices || {}).filter(([, v]) => v);
        if (madeChoices.length) {
          Sheet.sv('subclassChoices', { ...(Sheet.lv('subclassChoices', {}) || {}), ...Object.fromEntries(madeChoices) });
          rec.choices = madeChoices.map(([k]) => k);
        }
        const levelLog = Sheet.lv('levelLog', {}) || {};
        (levelLog[className] ??= {})[lvl] = rec;
        Sheet.sv('levelLog', levelLog);
        this._logSpellChanges(className, lvl, spellsBefore);
      }

      // Hit points, by the way Maximum HP's settings say (rolled ones were rolled above).
      const hpGain = this._calcHpGain();
      if (this._hpMethod() === 'roll') {
        const n = this._numLevels();
        this._hp.rolls.slice(0, n).forEach(r => { if (!r.own) hpRolled.rolls.push(r.roll); });
        if (!this._hp.rolls[0]?.own) { hpRolled.modifier += n * this._getHpStats().conMod; hpRolled.total += hpGain; }
      }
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
    } else {
      // Multiclass tab — update that class's level in the multiclasses array
      if (typeof Multiclass !== 'undefined') Multiclass._applyLevelDirect(className, newLevel);
    }

    Combat.syncHitDice();
    if (typeof Sheet.updateSubclassAccess === 'function') Sheet.updateSubclassAccess();

    // Update class/race resources for new level
    if (typeof ClassResources !== 'undefined') {
      // Tough grows with every level, including the feat taken in this one.
      FeatRules.syncHitPoints(CharStore.activeData, k => Sheet.lv(k, undefined), (k, v) => Sheet.sv(k, v));
      ClassResources.updateResourcesOnLevelUp();
    }

    // Auto-set spell slots based on class progression
    if (className && typeof getCharacterSpellSlots === 'function') {
      const slots = getCharacterSpellSlots(Sheet._characterClasses().map(c =>
        (c.className === className ? { ...c, level: newLevel } : c)));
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

    Sheet.migrateSubclassGrants();
    Sheet._syncFeatureSpells();
    Sheet._syncRacialSpells();
    this._afterOptionsChange();

    // Final cleanup — runs once after all tabs are confirmed
    const totalLevel = typeof Multiclass !== 'undefined' ? Multiclass.getTotalLevel() : Sheet.getLevel();
    const btn = document.getElementById('btn-level-up');
    if (btn) btn.disabled = totalLevel >= 20;
    const lvDisplay = document.getElementById('charLevel-display');
    if (lvDisplay) lvDisplay.textContent = totalLevel;
    // XP comes up to the new level (all classes together): a milestone level-up leaves it behind. A level
    // taken off takes its XP too: it goes to the least the new level needs.
    if (levelDrop) Sheet.setXPToLevelStart();
    else Sheet.syncXPToLevel();
    Sheet.recalcAll();
    Sheet.restoreSpells();
    Sheet.renderInventory();
    Sheet.refreshProfLanguages();
    this._statsByClass = {};
    // XP that reached more than one level: the next opens once this one is in, one level at a time.
    const fromXP = this._xpBeforeLevelUp !== undefined || this._xpChain;
    this._xpBeforeLevelUp = undefined;
    this._added = new Set();
    // Apply long rest effects on level up
    if (typeof Combat !== 'undefined') Combat._doLongRest(null);
    this.close();
    // The hit dice rolled for the new levels, shown like any other roll.
    if (hpRolled.rolls.length) Dice.showResult('Hit points', { rolls: hpRolled.rolls, kept: hpRolled.rolls, dropped: [], modifier: hpRolled.modifier, total: hpRolled.total, expr: '' }, null, { always: true });
    const xp = parseInt(document.getElementById('charXP')?.value) || 0;
    if (fromXP && !levelDrop && totalLevel < 20 && Sheet.levelForXP(xp) > totalLevel) {
      const id = CharStore.activeId;
      clearTimeout(this._nextLevelTimer);
      this._nextLevelTimer = setTimeout(() => {
        if (CharStore.activeId !== id || document.getElementById('levelup-backdrop')?.style.display === 'flex') return;
        this._xpChain = true;
        this.open({ levels: 1 });
      }, 700);
    }
  },

  // The Level Up button is in the sheet, which is put back fresh for each character opened, so it's
  // wired again each time (the window's own buttons are outside it, and wired once).
  _wireLevelButton() {
    const btn = document.getElementById('btn-level-up');
    if (!btn || btn._luWired) return;
    btn._luWired = true;
    // A milestone: the button puts the next level in, and XP comes up to it when it's confirmed.
    btn.addEventListener('click', () => this.open({ levels: 1 }));
  },

  init() {
    this._wireLevelButton();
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
