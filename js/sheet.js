/* =============================================
   CHARACTER SHEET - Main sheet view logic
   Refactored from app.js to use CharStore
   ============================================= */
'use strict';

// Instant custom tooltip — reuses .cf-tooltip styling, shows with zero delay.
// Call on any element: attachInstantTooltip(el, '<strong>Title</strong><br>Body text')
window.attachInstantTooltip = function(el, html) {
  let tip = null;
  el.removeAttribute('title');
  el.addEventListener('mouseenter', () => {
    tip = document.createElement('div');
    tip.className = 'cf-tooltip';
    tip.innerHTML = html;
    document.body.appendChild(tip);
    const rect = el.getBoundingClientRect();
    const vh = window.innerHeight, vw = window.innerWidth;
    let top = rect.bottom + 4, left = rect.left;
    tip.style.visibility = 'hidden';
    tip.style.display = 'block';
    if (top + tip.offsetHeight > vh) top = rect.top - tip.offsetHeight - 4;
    top = Math.max(8, Math.min(top, vh - tip.offsetHeight - 8));
    left = Math.max(8, Math.min(left, vw - tip.offsetWidth - 8));
    tip.style.top = top + 'px';
    tip.style.left = left + 'px';
    tip.style.visibility = '';
    tip.addEventListener('mouseleave', () => { tip?.remove(); tip = null; });
  });
  el.addEventListener('mouseleave', (e) => {
    if (tip && e.relatedTarget && tip.contains(e.relatedTarget)) return;
    tip?.remove(); tip = null;
  });
};

window.Sheet = {
  // ---- CONSTANTS ----
  ABILITIES: ['str', 'dex', 'con', 'int', 'wis', 'cha'],
  ABILITY_NAMES: { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' },
  SKILLS: [
    { key: 'acrobatics',     label: 'Acrobatics',      ability: 'dex' },
    { key: 'animalHandling', label: 'Animal Handling',  ability: 'wis' },
    { key: 'arcana',         label: 'Arcana',           ability: 'int' },
    { key: 'athletics',      label: 'Athletics',        ability: 'str' },
    { key: 'deception',      label: 'Deception',        ability: 'cha' },
    { key: 'history',        label: 'History',          ability: 'int' },
    { key: 'insight',        label: 'Insight',          ability: 'wis' },
    { key: 'intimidation',   label: 'Intimidation',     ability: 'cha' },
    { key: 'investigation',  label: 'Investigation',    ability: 'int' },
    { key: 'medicine',       label: 'Medicine',         ability: 'wis' },
    { key: 'nature',         label: 'Nature',           ability: 'int' },
    { key: 'perception',     label: 'Perception',       ability: 'wis' },
    { key: 'performance',    label: 'Performance',      ability: 'cha' },
    { key: 'persuasion',     label: 'Persuasion',       ability: 'cha' },
    { key: 'religion',       label: 'Religion',         ability: 'int' },
    { key: 'sleightOfHand',  label: 'Sleight of Hand',  ability: 'dex' },
    { key: 'stealth',        label: 'Stealth',          ability: 'dex' },
    { key: 'survival',       label: 'Survival',         ability: 'wis' },
  ],
  attackId: 0,

  // XP thresholds per level (index 0 = level 1)
  XP_THRESHOLDS: [
    0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000,
    85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000
  ],

  levelForXP(xp) {
    for (let i = this.XP_THRESHOLDS.length - 1; i >= 0; i--) {
      if (xp >= this.XP_THRESHOLDS[i]) return i + 1;
    }
    return 1;
  },

  // Character level, across every class.
  totalLevel() {
    return typeof Multiclass !== 'undefined' ? Multiclass.getTotalLevel() : this.getLevel();
  },

  // XP is at least what the character's level needs (all classes together). Levelling by milestone,
  // with the Level Up button, leaves XP behind otherwise, and the bar would count from far too low.
  syncXPToLevel({ redraw = true } = {}) {
    const xpEl = this.$('charXP');
    if (!xpEl) return;
    const minXP = this.XP_THRESHOLDS[this.totalLevel() - 1] || 0;
    const currentXP = parseInt(xpEl.value) || 0;
    if (currentXP < minXP) {
      xpEl.value = minXP;
      this.sv('charXP', minXP);
    }
    if (redraw) window.FX?._levelReady?.();
  },

  // Shorthand helpers
  $(id) { return document.getElementById(id); },
  qs(sel) { return document.querySelector(sel); },
  qsa(sel) { return document.querySelectorAll(sel); },
  sv(key, val) { CharStore.sv(key, val); },
  lv(key, def) { return CharStore.lv(key, def); },

  getModFromScore(score) { return Math.floor(((parseInt(score) || 10) - 10) / 2); },
  fmtMod(mod) { return (mod >= 0 ? '+' : '') + mod; },
  getProfBonus(level) { return Math.floor(((parseInt(level) || 1) - 1) / 4) + 2 + (this._itemEffectsCache?.profBonus || 0); },
  getAbilityScore(ab) { return parseInt(this.$(ab)?.value) || 10; },
  getLevel() { return Math.max(1, Math.min(20, parseInt(this.$('charLevel')?.value) || 1)); },
  // Proficiency bonus follows total character level, across every class.
  _totalProfBonus() {
    return this.getProfBonus(typeof Multiclass !== 'undefined' ? Multiclass.getTotalLevel() : this.getLevel());
  },

  // A concentration save is a Constitution save, plus anything aimed at concentration.
  _concentrationMod() {
    const fx = this._activeItemEffects();
    const conMod = typeof this.getEffectiveMod === 'function'
      ? this.getEffectiveMod('con')
      : Math.floor(((parseInt(this.$('con')?.value) || 10) - 10) / 2);
    return conMod + (this.lv('saveProf_con', false) ? this._totalProfBonus() : 0)
      + (fx.saves.con || 0) + (fx.saves.all || 0) + fx.concentration
      + this._classFx().saveBonus.reduce((sum, b) => sum + b.value, 0);
  },

  // Every class on this character, primary first: [{ className, level, subclassName }]
  _characterClasses(primaryClass = this.lv('charClass', ''), primaryLevel = this.getLevel()) {
    const classes = primaryClass ? [{ className: primaryClass, level: primaryLevel, subclassName: this.lv('charSubclass', '') }] : [];
    (typeof Multiclass !== 'undefined' ? Multiclass.getMulticlasses() : []).forEach(mc => {
      classes.push({ className: mc.className, level: parseInt(mc.level) || 1, subclassName: this.lv(`mcSubclass_${mc.className}`, '') });
    });
    return classes;
  },

  // ---- PACT MAGIC ----
  // Pact slots share the slot rows with other classes' slots, so a Short Rest only
  // gives back as many used slots at each level as Pact Magic provides there.
  _pactSlotInfo() {
    const pact = typeof getPactSlots === 'function' ? getPactSlots(this._characterClasses()) : [];
    const info = [];
    pact.forEach((count, i) => {
      if (!count) return;
      const lvl = i + 1;
      const max = this.lv(`slotMax_${lvl}`, 0);
      let used = 0;
      for (let s = 0; s < max; s++) { if (this.lv(`slotUsed_${lvl}_${s}`, false)) used++; }
      if (used > 0) info.push(`Level ${lvl}: ${Math.min(used, count)}/${count} used`);
    });
    return info;
  },

  _restorePactSlots() {
    const pact = typeof getPactSlots === 'function' ? getPactSlots(this._characterClasses()) : [];
    let restored = false;
    pact.forEach((count, i) => {
      const lvl = i + 1;
      const max = this.lv(`slotMax_${lvl}`, 0);
      let left = count;
      for (let s = 0; s < max && left > 0; s++) {
        if (this.lv(`slotUsed_${lvl}_${s}`, false)) {
          this.sv(`slotUsed_${lvl}_${s}`, false);
          left--;
          restored = true;
        }
      }
    });
    if (restored) this.buildSpellSlots();
    return pact.some(Boolean);
  },

  // Sorcerous Restoration (Sorcerer 20): regain 4 Sorcery Points on every Short Rest.
  _applySorcerousRestoration() {
    if (this.lv('charClass', '') !== 'Sorcerer' || this.getLevel() < 20) return;
    const resources = this.lv('resources', []) || [];
    const points = resources.find(r => r.name === 'Sorcery Points');
    if (!points || !points.used) return;
    points.used = Math.max(0, points.used - 4);
    this.sv('resources', resources);
    this.renderResources();
  },

  _sorcerousRestorationHtml() {
    if (this.lv('charClass', '') !== 'Sorcerer' || this.getLevel() < 20) return '';
    return `
      <div class="rest-modal-section">
        <div class="rest-modal-section-title">Sorcerous Restoration</div>
        <p class="rest-modal-desc">You regain 4 expended Sorcery Points when this Short Rest ends.</p>
      </div>`;
  },

  // ---- CUSTOM ITEM EFFECTS ----
  // An item's effects apply while it is "on": attunement-required items must be
  // attuned; other items respect their active flag (default on).
  _itemEffectActive(item) {
    if (!item || !item.effects) return false;
    return item.reqAttune ? !!item.attuned : (item.active !== false);
  },

  _emptyItemEffects() {
    return {
      ac: 0,
      abilities:    { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
      abilitiesSet: { str: null, dex: null, con: null, int: null, wis: null, cha: null },
      // The most an item's raise takes a score to (an Ioun Stone's 20), when it says.
      abilitiesMax: { str: null, dex: null, con: null, int: null, wis: null, cha: null },
      saves:  { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0, all: 0 },
      skills: {},
      spellAtk: 0, spellDc: 0, speed: 0, hpMax: 0, initiative: 0, weaponBonus: 0, profBonus: 0, concentration: 0, checksAll: 0,
      advantage: [],
      disadvantage: [], // [{roll, key, when}] like advantage: a curse's
      dmgDefenses: [], // [{kind: 'res'|'vul'|'imm', type}] resistance, vulnerability or immunity to a damage type
      conditions: [], // conditions the item gives you while it's on: [{cond, name}] once gathered
      spells: [], // [{name, cost}] spells this item lets you cast (cost = charges used)
      customAbilities: [], // [{name, cost, desc}] non-spell powers
      condDefenses: [], // [{cond, kind: 'adv'|'dis'|'imm'}] saves against a condition, or immunity to it
      modBonuses: [], // [{to, from}] a bonus equal to a modifier: { to: 'skill:perception', from: 'cha' }
      sources: {}, // field -> [{name, value}] for tooltips (e.g. 'ac', 'ability_str', 'save_dex', 'skill_stealth')
    };
  },

  // What a bonus equal to a modifier can add to: the general numbers, then each skill and each save.
  _modBonusTargets() {
    return [
      { value: 'initiative', label: 'Initiative' },
      { value: 'ac', label: 'Armor Class' },
      { value: 'checks', label: 'Every ability check' },
      { value: 'save:all', label: 'Every saving throw' },
      { value: 'spellAtk', label: 'Spell attack' },
      { value: 'spellDc', label: 'Spell save DC' },
      { value: 'hpMax', label: 'Hit point maximum' },
      ...this.SKILLS.map(s => ({ value: `skill:${s.key}`, label: s.label, note: 'skill' })),
      ...this.ABILITIES.map(ab => ({ value: `save:${ab}`, label: `${this.ABILITY_NAMES[ab]} saves`, note: 'saving throw' })),
    ];
  },
  // ...and what it can equal: an ability modifier, or the proficiency bonus.
  _modBonusFromLabel(from, short = false) {
    if (from === 'PB') return short ? 'prof. bonus' : 'proficiency bonus';
    return short ? `${String(from).toUpperCase()} mod` : `${this.ABILITY_NAMES[from] || from} modifier`;
  },

  // Adds a bonus to one of the targets above, crediting it for the tooltips.
  _addItemBonusTo(agg, to, value, name, addSrc) {
    if (!value) return;
    const [kind, key] = String(to).split(':');
    if (kind === 'skill') { agg.skills[key] = (agg.skills[key] || 0) + value; addSrc('skill_' + key, name, value); return; }
    if (kind === 'save') { if (key in agg.saves) { agg.saves[key] += value; addSrc('save_' + key, name, value); } return; }
    if (kind === 'checks') {
      // Every ability check: each skill, and initiative, which is a Dexterity check.
      this.SKILLS.forEach(s => { agg.skills[s.key] = (agg.skills[s.key] || 0) + value; addSrc('skill_' + s.key, name, value); });
      agg.initiative += value; addSrc('initiative', name, value);
      agg.checksAll += value; addSrc('checks', name, value);
      return;
    }
    if (['ac', 'initiative', 'spellAtk', 'spellDc', 'hpMax'].includes(kind)) { agg[kind] += value; addSrc(kind, name, value); }
  },

  // Aggregate all currently-active custom-item effects into one object.
  _activeItemEffects() {
    const agg = this._emptyItemEffects();
    const inv = this.lv('inventory', []) || [];
    const pendingMods = [];
    const addSrc = (field, name, value) => {
      if (!value) return;
      (agg.sources[field] = agg.sources[field] || []).push({ name, value });
    };
    inv.forEach(item => {
      if (!this._itemEffectActive(item)) return;
      const e = item.effects || {};
      const nm = item.name || 'Item';
      if (e.ac) { agg.ac += e.ac; addSrc('ac', nm, e.ac); }
      this.ABILITIES.forEach(ab => {
        const b = e.abilities?.[ab] || 0;
        if (b) { agg.abilities[ab] += b; addSrc('ability_' + ab, nm, b); }
        const cap = e.abilitiesMax?.[ab];
        if (b && cap != null) agg.abilitiesMax[ab] = Math.max(agg.abilitiesMax[ab] ?? 0, cap);
        const setV = e.abilitiesSet?.[ab];
        if (setV != null) {
          if (agg.abilitiesSet[ab] == null || setV > agg.abilitiesSet[ab]) agg.abilitiesSet[ab] = setV;
          addSrc('abilityset_' + ab, nm, setV);
        }
        const sv = e.saves?.[ab] || 0;
        if (sv) { agg.saves[ab] += sv; addSrc('save_' + ab, nm, sv); }
      });
      if (e.saves?.all) { agg.saves.all += e.saves.all; addSrc('save_all', nm, e.saves.all); }
      Object.entries(e.skills || {}).forEach(([k, v]) => {
        if (v) { agg.skills[k] = (agg.skills[k] || 0) + v; addSrc('skill_' + k, nm, v); }
      });
      if (e.spellAtk)   { agg.spellAtk   += e.spellAtk;   addSrc('spellAtk', nm, e.spellAtk); }
      if (e.spellDc)    { agg.spellDc    += e.spellDc;    addSrc('spellDc', nm, e.spellDc); }
      if (e.speed)      { agg.speed      += e.speed;      addSrc('speed', nm, e.speed); }
      if (e.hpMax)      { agg.hpMax      += e.hpMax;      addSrc('hpMax', nm, e.hpMax); }
      if (e.initiative) { agg.initiative += e.initiative; addSrc('initiative', nm, e.initiative); }
      if (e.profBonus) agg.profBonus += e.profBonus;
      if (e.concentration) agg.concentration += e.concentration;
      // All ability checks: every skill, and initiative, which is a Dexterity check.
      if (e.checks) {
        this.SKILLS.forEach(s => {
          agg.skills[s.key] = (agg.skills[s.key] || 0) + e.checks;
          addSrc('skill_' + s.key, nm, e.checks);
        });
        agg.initiative += e.checks;
        addSrc('initiative', nm, e.checks);
        agg.checksAll += e.checks;
        addSrc('checks', nm, e.checks);
      }
      (e.advantage || []).forEach(a => agg.advantage.push({ ...a, name: nm }));
      (e.disadvantage || []).forEach(a => agg.disadvantage.push({ ...a, name: nm }));
      (e.dmgDefenses || []).forEach(d => agg.dmgDefenses.push({ ...d, name: nm }));
      (e.conditions || []).forEach(cond => agg.conditions.push({ cond, name: nm }));
      (e.condDefenses || []).forEach(d => agg.condDefenses.push({ ...d, name: nm }));
      (e.modBonuses || []).forEach(m => { if (m?.to && m?.from) pendingMods.push({ ...m, name: nm }); });
    });
    // Bonuses equal to a modifier (Perception + your Charisma modifier) follow the modifier as it
    // changes. The score it's read from counts the items' own bonuses, gathered above; it's worked
    // out here rather than asked of the sheet, which would gather the items again.
    if (pendingMods.length) {
      const level = typeof Multiclass !== 'undefined' ? Multiclass.getTotalLevel() : this.getLevel();
      const modOf = from => {
        if (from === 'PB') return Math.floor((Math.max(1, level) - 1) / 4) + 2 + agg.profBonus;
        if (!this.ABILITIES.includes(from)) return 0;
        const base = this.getAbilityScore(from), setV = agg.abilitiesSet[from];
        return this.getModFromScore((setV != null ? Math.max(base, setV) : base) + (agg.abilities[from] || 0));
      };
      pendingMods.forEach(m => this._addItemBonusTo(agg, m.to, modOf(m.from), `${m.name} (${this._modBonusFromLabel(m.from)})`, addSrc));
    }
    return agg;
  },

  // ---- Conditions a character is guarded against, or weak to ----
  // The rules' conditions, exhaustion, magical sleep (an elf's Fey Ancestry) and disease.
  get DEFENSE_CONDITIONS() {
    return [...(typeof ConditionRules !== 'undefined' ? ConditionRules.CONDITION_LIST : []), 'Exhaustion', 'Magical sleep', 'Disease'];
  },
  _COND_KINDS: [
    { key: '', short: '—', label: 'Normal' },
    { key: 'adv', short: 'Adv', label: 'Advantage on saves against it' },
    { key: 'dis', short: 'Dis', label: 'Disadvantage on saves against it' },
    { key: 'imm', short: 'Immune', label: 'Immune: it can\'t happen to you' },
  ],
  // "being charmed", "being put to sleep by magic", "disease".
  _condWords(cond) {
    return { 'Magical sleep': 'being put to sleep by magic', Disease: 'disease', Exhaustion: 'exhaustion' }[cond] || `being ${String(cond).toLowerCase()}`;
  },
  // Each condition with a defense: yours (set in the Resistances window) and your items'. Immunity
  // wins; advantage and disadvantage together cancel out ('both').
  _conditionDefenses() {
    const by = new Map();
    const add = (cond, kind, from) => {
      if (!cond || !kind) return;
      const e = by.get(cond) || { cond, kinds: new Set(), sources: [] };
      e.kinds.add(kind); e.sources.push({ kind, from });
      by.set(cond, e);
    };
    Object.entries(this.lv('condDefenses', {}) || {}).forEach(([c, k]) => add(c, k, ''));
    ((this._itemEffectsCache || this._activeItemEffects()).condDefenses || []).forEach(d => add(d.cond, d.kind, d.name));
    this._classFx().defenses.forEach(d => add(d.cond, d.kind, d.name));
    const order = this.DEFENSE_CONDITIONS;
    return [...by.values()].map(e => ({ cond: e.cond, sources: e.sources,
      kind: e.kinds.has('imm') ? 'imm' : e.kinds.has('adv') && e.kinds.has('dis') ? 'both' : e.kinds.has('adv') ? 'adv' : 'dis' }))
      .sort((a, b) => order.indexOf(a.cond) - order.indexOf(b.cond));
  },
  // The conditions you can be given say which you're immune to.
  _markImmuneConditions(conds = this._conditionDefenses()) {
    document.querySelectorAll('.cond-cell[data-condition]').forEach(cell => {
      const imm = conds.some(d => d.cond === cell.dataset.condition && d.kind === 'imm');
      cell.classList.toggle('is-immune', imm);
      if (imm) cell.dataset.immune = 'Immune'; else delete cell.dataset.immune;
    });
  },

  _condMark(d) {
    const cat = { adv: 'ca', dis: 'cd', imm: 'ci', both: 'cb' }[d.kind] || '';
    return `<span class="resist-btn-mark cond-mark" data-cat="${cat}" data-cond-mark="${this._escA(d.cond)}"></span>`;
  },
  _condLine(d) {
    const what = this._condWords(d.cond);
    return d.kind === 'imm' ? `Immune to ${what}` : d.kind === 'adv' ? `Advantage on saves against ${what}` : d.kind === 'dis' ? `Disadvantage on saves against ${what}` : `Advantage and disadvantage against ${what} (they cancel out)`;
  },

  // In the Saving Throws box: what you roll with advantage or disadvantage against, and what can't
  // happen to you.
  _renderSaveDefenses(conds = this._conditionDefenses()) {
    const box = this.$('save-list')?.closest('.saves-box');
    if (!box) return;
    let line = this.$('save-defenses');
    const groups = [['adv', 'Advantage against'], ['dis', 'Disadvantage against'], ['imm', 'Immune to']].map(([k, words]) => {
      const list = conds.filter(c => c.kind === k);
      if (!list.length) return '';
      return `<div class="save-def" data-kind="${k}"><span class="save-def-words">${words}</span>${list.map(c => `<span class="save-def-cond" title="${this._escA(this._condLine(c))}${c.sources.some(s => s.from) ? ' (' + this._escA(c.sources.filter(s => s.from).map(s => s.from).join(', ')) + ')' : ''}">${this._condMark(c)}${this._esc(c.cond)}</span>`).join('')}</div>`;
    }).join('');
    if (!groups) { line?.remove(); return; }
    if (!line) { line = document.createElement('div'); line.id = 'save-defenses'; line.className = 'save-defenses'; box.appendChild(line); }
    line.innerHTML = groups;
  },

  // Effective ability score = max(base, any fixed-score override) + flat item bonuses.
  // Uses the per-recalc cache when available to avoid recomputing the aggregate.
  // Primal Champion (Barbarian 20th level): Strength and Constitution 4 higher, to at most 24.
  _primalChampion(ab) {
    return (ab === 'str' || ab === 'con') && this._characterClasses().some(c => c.className === 'Barbarian' && c.level >= 20) ? 4 : 0;
  },
  getEffectiveAbilityScore(ab) { return this._effectiveScoreFrom(ab, this.getAbilityScore(ab)); },
  // The score an ability has with this one as its own: Primal Champion, then items that set or raise it.
  _effectiveScoreFrom(ab, own) {
    const champ = this._primalChampion(ab);
    const base = champ ? Math.min(24, Math.max(own, own + champ)) : own;
    const fx = this._itemEffectsCache || this._activeItemEffects();
    const setV = fx.abilitiesSet?.[ab];
    let score = (setV != null) ? Math.max(base, setV) : base;
    const raised = score + (fx.abilities?.[ab] || 0);
    const cap = fx.abilitiesMax?.[ab];
    score = cap != null && raised > score ? Math.max(score, Math.min(cap, raised)) : raised;
    return score;
  },
  getEffectiveMod(ab) { return this.getModFromScore(this.getEffectiveAbilityScore(ab)); },

  // Build calc-tooltip "parts" for an ability score, crediting each item source.
  _abilityScoreTipParts(ab, fx) {
    const own = this.getAbilityScore(ab);
    const champ = this._primalChampion(ab) ? Math.max(0, Math.min(24, own + 4) - own) : 0;
    const base = own + champ;
    const parts = [];
    const setSrcs = fx.sources['abilityset_' + ab] || [];
    const bonusSrcs = fx.sources['ability_' + ab] || [];
    const winningSet = fx.abilitiesSet?.[ab];
    if (winningSet != null && winningSet > base) {
      const src = setSrcs.find(s => s.value === winningSet);
      parts.push({ label: src ? src.name : 'Set score', value: winningSet, signed: false, note: `overrides base ${base}` });
    } else {
      parts.push({ label: 'Ability score', value: own, signed: false });
      if (champ) parts.push({ label: 'Primal Champion', value: champ, note: 'Barbarian 20th level, to at most 24' });
    }
    bonusSrcs.forEach(s => parts.push({ label: s.name, value: s.value, note: 'item bonus' }));
    // An item's raise that stops at its maximum (an Ioun Stone's 20).
    const shown = parts.reduce((sum, p) => sum + p.value, 0);
    const effective = this._effectiveScoreFrom(ab, own);
    if (shown > effective) parts.push({ label: 'Over the maximum', value: effective - shown, note: `an item raises it to at most ${fx.abilitiesMax?.[ab] ?? effective}` });
    return parts;
  },

  // ---- INIT (called when navigating to #sheet/:id) ----
  async init(charId) {
    // Always prefer the file on disk over localStorage if a folder is connected
    if (typeof FileSync !== 'undefined' && FileSync.hasFolder()) {
      await FileSync.loadCharacterFromFile(charId);
    }
    CharStore.openCharacter(charId);
    this._resetSheetDom();

    // Set topbar title
    const titleEl = this.$('topbar-title');
    if (titleEl) titleEl.textContent = '';

    this.initTabs();
    this.buildAbilityColumn();
    this.buildSaves();
    this.buildSkills();
    this.bindSimpleFields();
    this.buildSpellSlots();
    this.buildSpellLevelSections();
    this.initDiceRoller();
    this.initSheetButtons();
    this.initNumberSpinners();
    this.initClassSelect();
    this.initRaceSelect();
    this.initBackgroundSelect();
    this.initFeatSystem();
    this.initCharOptions();
    this.initResources();
    this.initCustomItemModal();
    this.initCustomItemsManager();
    this.initHpControls();
    this.initWeightTracking();
    this._initSpellConcentration();
    this._initSpellFilters();
    this._initSpellAttackRoll();
    this._initDeathSaves();
    this._initHpRecalc();
    this._initHitDice();
    this._initRestButtons();
    this._initScrollButtons();
    this._initCalcTooltip();
    this._initThemeTooltip();
    this._initRollMenu();
    this._initResetCreation();

    this._dcCastNote = null; // the last spell cast belongs to the character it was cast by
    this._renderHeroPortrait();
    this.$('hero-portrait')?.addEventListener('click', () => this.$('portrait-file')?.click());
    this.recalcAll();
    this._renderConditions();
    this._refreshHpBar();
    this._closeStatCard();
    this._initStatRows();
    Icons.mount(this.$('view-sheet'));
    Icons.mount(this.$('dice-roller'));
    this.syncXPToLevel();
    this.refreshAttackList();
    this.updateSubclassAccess();
    if (typeof LevelUp !== 'undefined') LevelUp.init();
    if (typeof Multiclass !== 'undefined') Multiclass.init();
    if (typeof NotesManager !== 'undefined') NotesManager.init();
    // A prompt left open belongs to the character that was showing before.
    document.getElementById('subclass-choice-modal')?.remove();
    this._deferredChoices = null;
    this.migrateSubclassGrants();
    if (typeof Hotbar !== 'undefined') Hotbar.attach();
  },

  onDataReady() {
    this.populateDataLists();
    this.buildAttacks();
    this._initAddSpellButton();
    this.initItemSearch();
    this.initMagicItemSearch();
    this.restoreSpells();
    this.restoreInventory();
    this._syncItemSpells();
    this._syncFeatureSpells();
    this.restoreFeats();
    this.restoreCharOptions();
    this.initPortrait();
    this.applyClassSelection(this.lv('charClass', ''));
    this.applyRaceSelection(this.lv('charRace', ''));
    this.applyBackgroundSelection(this.lv('charBackground', ''));
    // All init writes are done — clear the loading flag so user edits mark dirty normally
    CharStore.finishLoading();
    // The attacks, spells and features are there now.
    if (typeof Hotbar !== 'undefined') Hotbar.changed();
  },

  teardown() {
    CharStore.closeCharacter();
    // Clear dynamic content
    const containers = ['ability-column', 'save-list', 'skill-list', 'attacks-body',
      'spell-slots-bar', 'spell-levels-mount', 'spell-cards-0',
      'charopts-container', 'full-charopts-list', 'charopt-list'];
    containers.forEach(id => {
      const el = this.$(id);
      if (el) el.innerHTML = '';
    });
    this.attackId = 0;
    if (typeof NotesManager !== 'undefined') NotesManager.teardown();
    if (typeof Hotbar !== 'undefined') Hotbar.detach();
  },

  // Each open wires up the sheet's controls. Starting from an untouched copy of the page means
  // a control can't end up wired twice, which made one click count double on the second open.
  _SHEET_ROOTS: ['view-sheet', 'dice-roller', 'mc-picker-backdrop', 'damage-type-modal', 'resist-editor-modal'],
  // Wired once when the app starts, so these stay as they are.
  _SHEET_KEEP: ['btn-undo', 'btn-redo'],

  _resetSheetDom() {
    if (!this._pristineSheet) {
      this._pristineSheet = this._SHEET_ROOTS.map(id => this.$(id)?.cloneNode(true));
      return;
    }
    this._SHEET_ROOTS.forEach((id, i) => {
      const live = this.$(id);
      const fresh = this._pristineSheet[i]?.cloneNode(true);
      if (!live || !fresh) return;
      this._SHEET_KEEP.forEach(keep => {
        const old = live.querySelector(`#${keep}`);
        if (!old) return;
        old.style.display = '';
        fresh.querySelector(`#${keep}`)?.replaceWith(old);
      });
      if (id === 'view-sheet') {
        // The router has already shown this view.
        fresh.className = live.className;
        fresh.style.cssText = live.style.cssText;
      }
      live.replaceWith(fresh);
    });
  },

  // ---- TABS ----
  initTabs() {
    const sheetView = this.$('view-sheet');
    if (!sheetView) return;
    // The Hotbar button is in the row but isn't a page (it has no data-tab): js/hotbar.js wires it.
    sheetView.querySelectorAll('.tab[data-tab]').forEach(tab => {
      tab.addEventListener('click', () => {
        sheetView.querySelectorAll('.tab[data-tab]').forEach(t => t.classList.remove('active'));
        sheetView.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
        tab.classList.add('active');
        const panel = this.$(`tab-${tab.dataset.tab}`);
        if (panel) panel.classList.add('active');
        // Hide undo/redo on Notes tab
        const isNotes = tab.dataset.tab === 'notes';
        const undoBtn = this.$('btn-undo');
        const redoBtn = this.$('btn-redo');
        if (undoBtn) undoBtn.style.display = isNotes ? 'none' : '';
        if (redoBtn) redoBtn.style.display = isNotes ? 'none' : '';
        // The notes fill the window to its bottom edge once they show.
        if (isNotes && typeof NotesManager !== 'undefined') requestAnimationFrame(() => NotesManager.fitHeight());
      });
    });
  },

  // The rarities that get a loot colour in the Arcane look. Common and unknown ones stay plain.
  _rarityKey(rarity) {
    const key = String(rarity || '').toLowerCase().trim().replace(/\s+/g, '-');
    return ['uncommon', 'rare', 'very-rare', 'legendary', 'artifact'].includes(key) ? key : '';
  },

  // ---- BUILD ABILITY COLUMN ----
  buildAbilityColumn() {
    const container = this.$('ability-column');
    if (!container) return;
    container.innerHTML = '';
    this.ABILITIES.forEach(ab => {
      const block = document.createElement('div');
      block.className = 'ability-block';
      block.dataset.ab = ab;
      const savedScore = this.lv(ab, 10);
      block.innerHTML = `
        <div class="ability-name">${this.ABILITY_NAMES[ab]}</div>
        <div class="ability-mod-circle" id="${ab}-mod" role="button" tabindex="0">${this.fmtMod(this.getModFromScore(savedScore))}</div>
        <div class="spin-wrap">
          <button class="spin-btn spin-minus" tabindex="-1">−</button>
          <input type="number" class="ability-score-input" id="${ab}" value="${savedScore}" min="1" max="30" data-save="${ab}">
          <button class="spin-btn spin-plus" tabindex="-1">+</button>
        </div>`;
      container.appendChild(block);
      // The modifier rolls a plain check with the ability, for when the DM asks for one.
      const medal = block.querySelector('.ability-mod-circle');
      medal.addEventListener('click', () => this._rollAbilityCheck(ab));
      medal.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this._rollAbilityCheck(ab); } });
    });
  },

  // Jack of All Trades (Bard 2nd level) adds half the proficiency bonus to any ability check made
  // without proficiency, whichever of the character's classes the Bard is.
  _hasJackOfAllTrades() {
    return this._characterClasses().some(c => c.className === 'Bard' && c.level >= 2);
  },

  // Half the proficiency bonus on a check made without proficiency: Jack of All Trades (any check,
  // rounded down) or a Champion's Remarkable Athlete (Strength, Dexterity and Constitution checks,
  // rounded up). They don't add together: the larger counts. { value, label, note } or null.
  _halfProfCheck(ab, prof = this._totalProfBonus()) {
    const options = [];
    if (this._hasJackOfAllTrades()) options.push({ value: Math.floor(prof / 2), label: 'Jack of All Trades', note: '½ proficiency (Bard)' });
    if (['str', 'dex', 'con'].includes(ab) && this._characterClasses().some(c => c.className === 'Fighter' && c.subclassName === 'Champion' && c.level >= 7)) {
      options.push({ value: Math.ceil(prof / 2), label: 'Remarkable Athlete', note: '½ proficiency, rounded up (Champion)' });
    }
    return options.filter(o => o.value > 0).sort((a, b) => b.value - a.value)[0] || null;
  },

  // What class and subclass features add to the sheet (js/class-features.js), worked out fresh. A
  // fault there never stops the sheet: it adds nothing instead.
  _classFx() {
    try { if (typeof ClassFeatures !== 'undefined') return ClassFeatures.effects(); } catch (e) { console.error('Class features:', e); }
    return { initiative: [], initiativeAdvantage: [], saves: {}, saveBonus: [], skills: {}, checks: [], speed: [], climbSwim: [], swim: [], darkvision: null, defenses: [], damage: { resist: [], immune: [] }, reliable: null, reactions: [], languages: [], attackIgnores: [], meleeDamage: [] };
  },

  // A bonus a feature gives every check with one ability (Otherworldly Glamour, to Charisma), or to one
  // skill's (Elegant Courtier, to Persuasion), as tip lines.
  _featureCheckParts(ab, cfx = this._classFx(), skillKey = null) {
    return cfx.checks.filter(c => c.ability === ab && (!c.skill || c.skill === skillKey)).map(c => ({ label: c.label, value: c.value, note: c.note }));
  },

  // A plain ability check: the modifier, Jack of All Trades, and a feature's bonus to that ability's checks.
  _abilityCheckMod(ab) {
    return this.getEffectiveMod(ab) + (this._halfProfCheck(ab)?.value || 0)
      + this._featureCheckParts(ab).reduce((sum, p) => sum + p.value, 0)
      + ((this._itemEffectsCache || this._activeItemEffects()).checksAll || 0);
  },

  // A moment's features (js/class-features.js) that could apply to a check or save: tracking your
  // favored enemy, moving no more than half your speed. Natural Explorer's doubling needs a skill
  // you're proficient in, and gives nothing on top of expertise.
  _situationalOffers(rollType, abilityKey, skillKey) {
    let offers = [];
    if (typeof ClassFeatures !== 'undefined' && (rollType === 'check' || rollType === 'save')) {
      try { offers = ClassFeatures.situational(rollType, abilityKey, skillKey); } catch (e) { console.error('Class features:', e); }
    }
    const state = skillKey ? parseInt(this.qs(`.skill-state-toggle[data-skill="${skillKey}"]`)?.dataset.state || '0') : 0;
    offers = offers.filter(o => !o.double || state === 1).map(o => (o.double ? { ...o, bonus: this._totalProfBonus() } : o));
    // An item's advantage that applies only at a moment ("when moving silently").
    ((this._itemEffectsCache || this._activeItemEffects()).advantage || []).filter(a => a.when && this._advFits(a, rollType, abilityKey, skillKey)).forEach(a => {
      if (!offers.some(o => o.name === a.name && o.when === a.when)) offers.push({ name: a.name, when: a.when.charAt(0).toUpperCase() + a.when.slice(1), adv: true, item: true });
    });
    // An item's disadvantage that applies only at a moment ("with any other weapon").
    ((this._itemEffectsCache || this._activeItemEffects()).disadvantage || []).filter(a => a.when && this._advFits(a, rollType, abilityKey, skillKey)).forEach(a => {
      if (!offers.some(o => o.name === a.name && o.when === a.when)) offers.push({ name: a.name, when: a.when.charAt(0).toUpperCase() + a.when.slice(1), dis: true, item: true });
    });
    // What always applies (boots that always quiet your steps) leaves the same, sometimes, nothing to add.
    if (offers.some(o => o.adv || o.dis)) {
      const now = this._getConditionRollMode(rollType, abilityKey, skillKey);
      offers = offers.filter(o => !(o.adv && now.advSources.length) && !(o.dis && now.disSources.length));
    }
    return offers;
  },
  _situationalEffect(o) {
    return o.adv ? 'advantage' : o.dis ? 'disadvantage' : o.double ? `proficiency bonus doubled (+${o.bonus})` : o.dice ? `+${o.dice}` : o.floor ? `a d20 roll of ${o.floor - 1} or lower counts as ${o.floor}` : '';
  },
  // Conditional advantage and the like, on the numbers they could apply to: a teal outline, beside the
  // green of advantage that always applies, and on hover, each moment and what it gives.
  _applySituationalGlows() {
    const mark = (el, offers) => {
      if (!el || !offers.length) return;
      if (offers.some(o => !o.dis)) el.classList.add('cond-sit-glow');
      if (offers.some(o => o.dis)) el.classList.add('cond-sit-dis');
      el._sitEffect = offers;
      if (el.getAttribute('data-has-calc') !== '1') el.title = offers.map(o => `${o.when}: ${this._situationalEffect(o)} (${o.name})`).join('\n');
    };
    this.SKILLS.forEach(s => mark(this.$(`skill-${s.key}`), this._situationalOffers('check', s.ability, s.key)));
    this.ABILITIES.forEach(ab => {
      mark(this.$(`save-${ab}`), this._situationalOffers('save', ab));
      mark(this.$(`${ab}-mod`), this._situationalOffers('check', ab));
    });
    mark(this.$('initiative'), this._situationalOffers('initiative', 'dex'));
    const onAttacks = this._situationalOffers('attack');
    this.qsa('.atk-bonus-btn').forEach(btn => mark(btn, onAttacks));
    mark(this.$('spellAttackBonus'), onAttacks);
  },
  // ---- RIGHT-CLICK: ROLL WITH ADVANTAGE OR DISADVANTAGE ----
  // Anything that rolls a d20 opens a small menu on a right-click (or the menu key): Advantage, Normal or
  // Disadvantage, the moments when a feature or item gives one, and a moment's bonus to tick and add.
  ROLL_TARGETS: '#skill-list .stat-val[id^="skill-"], #save-list .save-tile, .ability-mod-circle, #initiative, .atk-bonus-btn, #spellAttackBonus, .spell-origin-atk, .tool-prof-row .stat-val, .prof-chip[data-group="tools"], .conc-roll, #btn-conc-check, #btn-conc-check-dmg, #btn-death-save-roll, .sp-check-roll, [data-d20]',

  // What a roll target rolls: its name, and what decides what could apply to it.
  _rollSpec(el) {
    const num = t => (/^\s*[+−-]?\d+\s*$/.test(String(t || '')) ? String(t).trim() : '');
    const skill = this.SKILLS.find(s => el.id === `skill-${s.key}`);
    if (skill) return { title: `${skill.label} check`, rollType: 'check', abilityKey: skill.ability, skillKey: skill.key, mod: num(el.textContent) };
    if (el.classList.contains('save-tile')) return { title: `${this.ABILITY_NAMES[el.dataset.saveAb]} save`, rollType: 'save', abilityKey: el.dataset.saveAb, mod: num(this.$(`save-${el.dataset.saveAb}`)?.textContent) };
    if (el.classList.contains('ability-mod-circle')) { const ab = el.id.replace(/-mod$/, ''); return { title: `${this.ABILITY_NAMES[ab]} check`, rollType: 'check', abilityKey: ab, mod: this.fmtMod(this._abilityCheckMod(ab)) }; }
    if (el.id === 'initiative') return { title: 'Initiative', rollType: 'initiative', abilityKey: 'dex', mod: num(el.textContent) };
    if (el.classList.contains('atk-bonus-btn')) return { title: `${el.closest('tr')?.querySelector('.atk-name')?.value || 'Weapon'} attack`, rollType: 'attack', mod: num(el.textContent) };
    if (el.id === 'spellAttackBonus' || el.classList.contains('spell-origin-atk')) return { title: 'Spell attack', rollType: 'attack', mod: num(el.textContent) };
    if (el.closest('.tool-prof-row')) return { title: `${el.closest('.tool-prof-row').querySelector('.stat-label')?.textContent || 'Tool'} check`, rollType: 'tool', mod: num(el.textContent) };
    if (el.classList.contains('prof-chip')) return { title: `${el.dataset.name} check`, rollType: 'tool', mod: el.dataset.bonus || '' };
    if (el.matches('.conc-roll, #btn-conc-check, #btn-conc-check-dmg')) return { title: 'Concentration save', rollType: 'save', abilityKey: 'con', mod: this.fmtMod(this._concentrationMod()) };
    if (el.id === 'btn-death-save-roll') return { title: 'Death save', rollType: 'death', mod: '' };
    return { title: el.getAttribute('aria-label') || el.title || 'Roll', rollType: 'other', mod: '' };
  },

  _initRollMenu() {
    if (this._rollMenuWired) return;
    this._rollMenuWired = true;
    document.addEventListener('contextmenu', e => {
      const el = e.target.closest?.(this.ROLL_TARGETS);
      if (!el) return;
      // While marking save proficiencies, a save isn't a roll.
      if (el.classList.contains('save-tile') && this.$('save-list')?.classList.contains('is-editing')) return;
      e.preventDefault();
      // The menu key has no pointer: the menu opens under the number.
      const r = el.getBoundingClientRect();
      const fromKey = !e.clientX && !e.clientY;
      this._openRollMenu(el, fromKey ? r.left : e.clientX, fromKey ? r.bottom + 4 : e.clientY);
    });
    // A mode asked for waits for its roll; something else clicked or typed first, and it goes.
    const drop = e => { if (Dice.pending && !e.target.closest?.('.roll-menu, .dice-ask-overlay')) Dice.pending = null; };
    document.addEventListener('pointerdown', drop, true);
    document.addEventListener('keydown', drop, true);
  },

  _openRollMenu(el, x, y) {
    this._closeRollMenu();
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const lower = s => s.charAt(0).toLowerCase() + s.slice(1);
    const spec = this._rollSpec(el);
    const offers = ['check', 'save', 'initiative', 'attack'].includes(spec.rollType) ? this._situationalOffers(spec.rollType, spec.abilityKey, spec.skillKey) : [];
    const whens = offers.filter(o => o.adv || o.dis);
    const extras = offers.filter(o => !o.adv && !o.dis);
    const menu = document.createElement('div');
    menu.className = 'roll-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', `Roll ${spec.title}`);
    // A tray of three dice: two kept high, one, two kept low. Under them, when a feature gives one,
    // and a moment's bonus to tick.
    const tile = (mode, cls, label, sub, dice) => `<button type="button" role="menuitem" class="roll-menu-btn ${cls}" data-mode="${mode}" aria-label="${label}: ${sub}">
        <span class="rm-dice" aria-hidden="true">${'<i class="rm-die"></i>'.repeat(dice)}</span><b class="rm-label">${label}</b><small class="rm-sub">${sub}</small></button>`;
    menu.innerHTML = `<div class="roll-menu-head"><span class="rm-emblem" aria-hidden="true"></span><span class="roll-menu-title">${esc(spec.title)}</span>${spec.mod ? `<b class="rm-mod">${esc(spec.mod)}</b>` : ''}</div>
      <div class="roll-menu-modes">
        ${tile('advantage', 'is-adv', 'Advantage', '2d20, keep the higher', 2)}
        ${tile('', 'is-normal', 'Normal', 'One d20', 1)}
        ${tile('disadvantage', 'is-dis', 'Disadvantage', '2d20, keep the lower', 2)}
      </div>
      ${whens.map(o => `<p class="roll-menu-when${o.dis ? ' is-dis' : ''}"><b>${o.dis ? 'Disadvantage' : 'Advantage'}</b> when ${esc(lower(o.when))} <span>· ${esc(o.name)}</span></p>`).join('')}
      ${extras.length ? `<div class="roll-menu-extras">${extras.map((o, i) => `<label class="roll-menu-extra"><input type="checkbox" data-i="${i}"><span><b>${esc(o.name)}</b>: ${esc(this._situationalEffect(o))}<small>${esc(o.when)}</small></span></label>`).join('')}</div>` : ''}`;
    document.body.appendChild(menu);
    const w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
    menu.style.top = `${Math.max(8, y + h + 8 > innerHeight ? y - h : y)}px`;
    menu.addEventListener('click', ev => {
      const btn = ev.target.closest('.roll-menu-btn');
      if (!btn) return;
      const picked = [...menu.querySelectorAll('.roll-menu-extra input:checked')].map(cb => extras[cb.dataset.i]);
      this._closeRollMenu();
      Dice.setPending(btn.dataset.mode || undefined, picked);
      el.click();
    });
    menu.addEventListener('keydown', ev => {
      if (ev.key === 'Escape') { ev.preventDefault(); this._closeRollMenu(); el.focus?.({ preventScroll: true }); return; }
      if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
      const btns = [...menu.querySelectorAll('.roll-menu-btn')];
      const at = btns.indexOf(document.activeElement);
      if (at < 0) return;
      ev.preventDefault();
      btns[(at + (ev.key === 'ArrowRight' ? 1 : btns.length - 1)) % btns.length].focus();
    });
    this._rollMenu = menu;
    this._rollMenuAway = ev => { if (!menu.contains(ev.target)) this._closeRollMenu(); };
    this._rollMenuScroll = () => this._closeRollMenu();
    document.addEventListener('pointerdown', this._rollMenuAway, true);
    window.addEventListener('scroll', this._rollMenuScroll, { passive: true, capture: true });
    menu.querySelector('.roll-menu-btn').focus({ preventScroll: true });
  },

  _closeRollMenu() {
    if (!this._rollMenu) return;
    this._rollMenu.remove();
    this._rollMenu = null;
    document.removeEventListener('pointerdown', this._rollMenuAway, true);
    window.removeEventListener('scroll', this._rollMenuScroll, true);
  },

  // Reliable Talent: on a check that adds your proficiency bonus, a d20 roll of 9 or lower counts as 10.
  // Gives the feature's name when it applies to this check (a skill's or a tool's).
  _reliableFor(rollType, skillKey, toolKey) {
    const name = rollType === 'check' ? this._classFx().reliable : null;
    if (!name) return '';
    const toggle = skillKey ? this.qs(`.skill-state-toggle[data-skill="${skillKey}"]`) : toolKey ? this.qs(`.skill-state-toggle[data-toolkey="${toolKey}"]`) : null;
    return parseInt(toggle?.dataset.state || '0') >= 1 ? name : '';
  },
  _reliableRoll(result, rollType, skillKey, toolKey) {
    const name = this._reliableFor(rollType, skillKey, toolKey);
    return name ? Dice.withFloor(result, 10, name) : result;
  },

  _rollAbilityCheck(ab) {
    this._conditionRollD20(`${this.ABILITY_NAMES[ab]} Check`, this._abilityCheckMod(ab), 'check', ab);
  },

  // ---- BUILD SAVES ----
  buildSaves() {
    const container = this.$('save-list');
    if (!container) return;
    container.innerHTML = '';
    const SAVES = this.ABILITIES.map(a => ({ key: a, label: this.ABILITY_NAMES[a] }));
    SAVES.forEach(s => {
      const row = document.createElement('div');
      row.className = 'stat-row save-tile';
      row.dataset.saveAb = s.key;
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.innerHTML = `
        <input type="checkbox" class="save-prof" data-save-ab="${s.key}" tabindex="-1" aria-hidden="true">
        <span class="stat-val stat-val-btn" id="save-${s.key}">+0</span>
        <span class="stat-label">${s.label}</span>`;
      container.appendChild(row);
      const cb = row.querySelector('.save-prof');
      cb.checked = this.lv(`saveProf_${s.key}`, false);
      cb.addEventListener('change', () => { this.sv(`saveProf_${s.key}`, cb.checked); this.recalcAll(); this._labelSave(row); });
      // The whole tile rolls the save. While editing, a click marks proficiency instead, so it
      // can't be changed by a roll that missed the number.
      const act = () => {
        if (container.classList.contains('is-editing')) {
          if (row.dataset.feature) return; // a feature gives it, so there's nothing to change
          cb.checked = !cb.checked;
          cb.dispatchEvent(new Event('change'));
          return;
        }
        const mod = parseInt(this.$(`save-${s.key}`)?.textContent) || 0;
        this._conditionRollD20(`${s.label} Save`, mod, 'save', s.key);
      };
      row.addEventListener('click', act);
      row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } });
    });
    const edit = this.$('btn-save-edit');
    if (edit && !edit.dataset.wired) {
      edit.dataset.wired = '1';
      edit.addEventListener('click', () => this._setSaveEditing(!this.$('save-list')?.classList.contains('is-editing')));
    }
    this._setSaveEditing(false);
  },

  // Edit (in the Saving Throws title): a click on a save marks proficiency instead of rolling.
  _setSaveEditing(on) {
    const list = this.$('save-list');
    if (!list) return;
    list.classList.toggle('is-editing', on);
    const btn = this.$('btn-save-edit');
    if (btn) {
      btn.textContent = on ? 'Done' : 'Edit';
      btn.classList.toggle('carry-toggle-on', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    list.querySelectorAll('.save-tile').forEach(row => this._labelSave(row));
  },

  _labelSave(row) {
    const name = this.ABILITY_NAMES[row.dataset.saveAb];
    const prof = row.querySelector('.save-prof').checked;
    if (this.$('save-list')?.classList.contains('is-editing')) {
      row.setAttribute('aria-pressed', String(prof));
      row.title = row.dataset.feature ? `Proficient in ${name} saves, from ${row.dataset.feature}` : `${prof ? 'Proficient' : 'Not proficient'} in ${name} saves: click to change`;
    } else {
      row.removeAttribute('aria-pressed');
      row.title = `Roll a ${name} save`;
    }
  },

  // ---- BUILD TOOL PROFICIENCIES (appended to skill-list) ----
  buildToolProficiencies() {
    const container = this.$('skill-list');
    if (!container) return;
    // Remove any existing tool rows
    container.querySelectorAll('.tool-prof-row').forEach(r => r.remove());
    container.querySelectorAll('.tool-group').forEach(h => h.remove());
    const tools = this._allToolNames();
    if (!tools.length) return;
    // The tools aren't skills, and use no one ability: they have a heading of their own at the end.
    const head = document.createElement('div');
    head.className = 'skill-group tool-group';
    head.textContent = 'Tools';
    container.appendChild(head);
    const prof = this._totalProfBonus();
    const caseName = n => n.replace(/(^|[\s(\-/])([a-z])/g, (m, a, b) => a + b.toUpperCase());
    tools.forEach(toolName => {
      const key = 'tool_' + toolName.replace(/\W+/g, '_').toLowerCase();
      const isProf = CharStore.lv(`toolProf_${key}`, true);
      const isExpert = CharStore.lv(`toolExpert_${key}`, false);
      const initState = isExpert ? 2 : isProf ? 1 : 0;
      const bonus = isExpert ? prof * 2 : isProf ? prof : 0;
      const row = document.createElement('div');
      row.className = 'stat-row tool-prof-row';
      row.innerHTML = `
        <span class="skill-state-toggle" data-toolkey="${key}" data-state="${initState}" title="Click to cycle: none / proficient / expertise"></span>
        <span class="stat-val stat-val-btn" id="tool-val-${key}" title="Roll ${caseName(toolName)} check">${this.fmtMod(bonus)}</span>
        <span class="stat-label">${caseName(toolName)}</span>`;
      container.appendChild(row);
      const toggle = row.querySelector('.skill-state-toggle');
      toggle.addEventListener('click', () => {
        const cur = parseInt(toggle.dataset.state);
        const next = (cur + 1) % 3;
        toggle.dataset.state = next;
        CharStore.sv(`toolProf_${key}`, next >= 1);
        CharStore.sv(`toolExpert_${key}`, next === 2);
        this.recalcAll();
      });
      row.querySelector('.stat-val').addEventListener('click', () => {
        const p = this._totalProfBonus();
        const st = parseInt(toggle.dataset.state);
        const b = st === 2 ? p * 2 : st === 1 ? p : 0;
        Dice.showResult(`${caseName(toolName)} Check`, this._reliableRoll(Dice.rollD20(b), 'check', null, key));
      });
    });
  },

  // ---- MAGIC ITEMS ON A BASE ----
  // How a template's base is spoken of: "a suit of armor", and what it gives ("its AC, weight and properties").
  _variantWords(kind) {
    return {
      armor: { a: 'a suit of armor', gives: 'its AC, weight and properties' },
      shield: { a: 'a shield', gives: 'its AC and weight' },
      weapon: { a: 'a weapon', gives: 'its damage, weight and properties' },
    }[kind] || { a: 'a base item', gives: 'its weight and properties' };
  },
  // What kind of thing a template goes on, in a word: armor, a weapon, a sword...
  _variantKind(template) {
    const bases = getVariantBases(template);
    if (bases.length && bases.every(b => b.armor || ['LA', 'MA', 'HA'].includes(String(b.type || '').split('|')[0]))) return 'armor';
    if (bases.length && bases.every(b => String(b.type || '').split('|')[0] === 'S')) return 'shield';
    if (bases.length && bases.every(b => b.weaponCategory)) return 'weapon';
    return 'item';
  },

  // The pop-up for a template's base: grouped by kind, each with its AC or damage. onPick(realItem).
  _chooseVariantBase(template, onPick) {
    const bases = getVariantBases(template);
    if (!bases.length) { this._toastMsg(`No base item for ${template.name} was found in the rules data.`, true); return; }
    const kind = this._variantKind(template);
    const KIND = { LA: 'Light armor', MA: 'Medium armor', HA: 'Heavy armor', S: 'Shields', A: 'Ammunition', AF: 'Ammunition', SCF: 'Spellcasting focuses' };
    const group = b => {
      const code = String(b.type || '').split('|')[0];
      if (KIND[code]) return KIND[code];
      if (b.weaponCategory) return `${b.weaponCategory === 'martial' ? 'Martial' : 'Simple'} ${code === 'R' ? 'ranged' : 'melee'} weapons`;
      return 'Other';
    };
    const detail = b => {
      const bits = [];
      if (b.ac) bits.push(`AC ${b.ac}${String(b.type || '').startsWith('LA') ? ' + Dex' : String(b.type || '').startsWith('MA') ? ' + Dex (max 2)' : ''}`);
      if (b._dmgStr) bits.push(b._dmgStr);
      if (b._propStr) bits.push(b._propStr);
      if (b.stealth) bits.push('Stealth disadvantage');
      if (b.strength) bits.push(`Str ${b.strength}`);
      return bits.join(' · ');
    };
    const ORDER = ['Light armor', 'Medium armor', 'Heavy armor', 'Shields', 'Simple melee weapons', 'Simple ranged weapons', 'Martial melee weapons', 'Martial ranged weapons', 'Ammunition', 'Spellcasting focuses', 'Other'];
    const options = bases
      .map(b => ({ value: b.name, label: b.name, group: group(b), detail: detail(b) }))
      .sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group) || a.label.localeCompare(b.label));
    const word = kind === 'item' ? 'item' : kind;
    const words = this._variantWords(kind);
    ChoicePopup.open({
      title: template.name,
      sections: [{
        key: 'base', label: `Which ${word} is it?`, count: 1, selected: [],
        note: `${template.name} is made from ${words.a}: ${words.gives} come from it, and the magic adds to them.`,
        options,
      }],
      onDone: result => {
        const baseName = result.base[0];
        if (!baseName) return;
        const made = ensureVariantItem(template.name, baseName);
        if (made) onPick(made);
      },
    });
  },

  // A template already in the inventory (added before it asked) becomes the real item, in its place:
  // the same quantity, attunement and switches.
  _setVariantBase(itemId) {
    const inv = this.lv('inventory', []);
    const at = inv.findIndex(i => i.itemId === itemId);
    const old = inv[at];
    const template = old && (DndData.allItems || []).find(i => i.name === old.name && isVariantTemplate(i));
    if (!template) return;
    this._chooseVariantBase(template, made => {
      const list = this.lv('inventory', []);
      const idx = list.findIndex(i => i.itemId === itemId);
      if (idx < 0) return;
      const prev = list[idx];
      list[idx] = {
        ...getItemBonusFields(made),
        name: made.name, type: made._type, typeCode: String(made.type || '').split('|')[0],
        damage: made._dmgStr || '', properties: made._propStr || '', weight: made.weight || 0,
        value: made._valueStr || '', ac: made.ac || 0, rarity: made.rarity || prev.rarity || 'none',
        category: made._category, qty: prev.qty || 1,
        reqAttune: made._reqAttune || false, attuned: !!prev.attuned, ...(prev.active === false && { active: false }),
        bonusSpellAttack: made._bonusSpellAttack || 0, bonusSpellSaveDc: made._bonusSpellSaveDc || 0,
        description: entriesToHtml(made.entries), isContainer: false, containerOpen: true, containerId: prev.containerId ?? null,
        itemId: prev.itemId, variantOf: { ...made._variantOf },
      };
      this.sv('inventory', list);
      this.renderInventory();
      this.refreshAttackList?.();
      this.recalcAll();
      this._toastMsg(`It's ${made.name} now.`);
    });
  },

  // ---- PROFICIENCIES & LANGUAGES ----
  // The languages in the rules: what kind, who speaks them, and the script they're written in.
  LANGUAGES: Object.fromEntries([
    ['Common', 'standard', 'Humans', 'Common'], ['Dwarvish', 'standard', 'Dwarves', 'Dwarvish'],
    ['Elvish', 'standard', 'Elves', 'Elvish'], ['Giant', 'standard', 'Ogres and giants', 'Dwarvish'],
    ['Gnomish', 'standard', 'Gnomes', 'Dwarvish'], ['Goblin', 'standard', 'Goblinoids', 'Dwarvish'],
    ['Halfling', 'standard', 'Halflings', 'Common'], ['Orc', 'standard', 'Orcs', 'Dwarvish'],
    ['Abyssal', 'exotic', 'Demons', 'Infernal'], ['Celestial', 'exotic', 'Celestials', 'Celestial'],
    ['Draconic', 'exotic', 'Dragons and dragonborn', 'Draconic'], ['Deep Speech', 'exotic', 'Aboleths and cloakers', ''],
    ['Infernal', 'exotic', 'Devils', 'Infernal'], ['Primordial', 'exotic', 'Elementals', 'Dwarvish'],
    ['Aquan', 'exotic', 'Water elementals (a dialect of Primordial)', 'Dwarvish'], ['Auran', 'exotic', 'Air elementals (a dialect of Primordial)', 'Dwarvish'],
    ['Ignan', 'exotic', 'Fire elementals (a dialect of Primordial)', 'Dwarvish'], ['Terran', 'exotic', 'Earth elementals (a dialect of Primordial)', 'Dwarvish'],
    ['Sylvan', 'exotic', 'Fey creatures', 'Elvish'], ['Undercommon', 'exotic', 'Underworld traders', 'Elvish'],
    ["Thieves' Cant", 'secret', 'Rogues', '', 'A secret mix of dialect, jargon and code that hides messages in ordinary talk.'],
    ['Druidic', 'secret', 'Druids', '', 'The secret language of druids. You can leave hidden messages that only druids notice.'],
  ].map(([name, kind, speakers, script, note]) => [name.toLowerCase(), { name, kind, speakers, script, note }])),
  PROF_ARMOR: ['light', 'medium', 'heavy', 'shields'],
  PROF_WEAPONS: ['simple', 'martial'],

  // Tool proficiencies the sheet knows, plus the ones the player added.
  _allToolNames() {
    const known = CharStore.lv('toolProficiencies', []) || [];
    const added = this._profExtras().tools.filter(t => !known.some(k => k.toLowerCase() === t.toLowerCase()));
    return [...known, ...added];
  },

  _profExtras() {
    const x = this.lv('profExtras', null) || {};
    return { armor: x.armor || [], weapons: x.weapons || [], tools: x.tools || [], languages: x.languages || [] };
  },

  // Everything the character is proficient with, and where it comes from:
  // class, race (racial training lives in the race data), feats, and what the player added.
  getProficiencies() {
    // "{@item hand crossbow|phb|hand crossbows}" reads as what it shows: "hand crossbows".
    const clean = v => {
      const text = String(typeof v === 'string' ? v : v?.full || v?.proficiency || '').replace(/\{@\w+ [^|}]+\|[^|}]*\|([^}]+)\}/g, '$1');
      return (typeof stripTags === 'function' ? stripTags(text) : text).trim();
    };
    const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
    const extras = this._profExtras();
    const raceName = this.lv('charRace', ''), subName = this.lv('charSubrace', '');
    const race = raceName && typeof _rawRace === 'function' ? _rawRace(raceName) : null;
    const sub = race && subName ? getRaceInfo(raceName)?.subraces?.find(s => s.name === subName) : null;
    const raceLabel = race ? (sub && sub.name !== STANDARD_SUBRACE ? `${sub.name} ${race.name}` : race.name) : '';
    const raceWeapons = [], raceArmor = [], weaponHints = [];
    [race, sub].forEach(src => {
      (src?.weaponProficiencies || []).forEach(entry => Object.entries(entry).forEach(([k, v]) => {
        if (k === 'choose') {
          const n = v?.count || 1;
          weaponHints.push(`${n} ${/martial/i.test(v?.fromFilter || '') ? 'martial ' : ''}weapon${n > 1 ? 's' : ''} of your choice, from your race`);
        } else if (v === true) raceWeapons.push(k.split('|')[0].replace(/([^s])$/, '$1s')); // named like the class lists: "longbows"
      }));
      (src?.armorProficiencies || []).forEach(entry => Object.entries(entry).forEach(([k, v]) => { if (v === true) raceArmor.push(k); }));
    });

    // A class taken as a multiclass gives some of its proficiencies (PHB p.164).
    const mcProf = typeof multiclassProficiencies === 'function' ? multiclassProficiencies(this.lv('multiclasses', []) || []) : { armor: [], weapons: [], tools: [] };

    // Armor: four kinds. A class can add a note, like the druid's metal rule.
    const armor = {}, armorNotes = [];
    const addArmor = (list, from) => (list || []).forEach(a => {
      const text = clean(a);
      const kind = /shield/i.test(text) ? 'shields' : (text.match(/\b(light|medium|heavy)\b/i)?.[1] || '').toLowerCase();
      if (kind && !armor[kind]) armor[kind] = from;
      const note = text.match(/\(([^)]+)\)/)?.[1];
      if (note && !armorNotes.includes(cap(note))) armorNotes.push(cap(note));
    });
    addArmor(this.lv('classArmorProf', []), 'class'); addArmor(mcProf.armor, 'class'); addArmor(raceArmor, 'race');
    addArmor(this.lv('featArmorProf', []), 'feat'); addArmor(extras.armor, 'custom');

    // Weapons: simple and martial as a whole, then single weapons. "Longswords" and "longsword" are one.
    const weaponKinds = {}, weapons = [];
    const addWeapons = (list, from) => (list || []).forEach(w => {
      if (w && typeof w === 'object' && w.optional) return;
      const name = clean(w);
      if (!name) return;
      const kind = name.match(/^(simple|martial)(\s+weapons?)?$/i)?.[1]?.toLowerCase();
      if (kind) { weaponKinds[kind] ??= from; return; }
      const key = name.toLowerCase().replace(/s$/, '');
      if (!weapons.some(x => x.key === key)) weapons.push({ key, name: cap(name), from });
    });
    addWeapons(this.lv('classWeaponProf', []), 'class'); addWeapons(mcProf.weapons, 'class'); addWeapons(raceWeapons, 'race');
    addWeapons(this.lv('featWeaponProf', []), 'feat'); addWeapons(extras.weapons, 'custom');
    // A single weapon that "simple" or "martial" already covers adds nothing, so it isn't listed
    // (a fighter dwarf's axes and hammers), unless the player added it.
    const covered = w => {
      if (w.from === 'custom' || typeof DndData === 'undefined') return false;
      const item = this._findDndItem(w.key);
      // Martial weapons don't cover a firearm (DMG).
      if (item?.firearm) return false;
      const category = item?.weaponCategory;
      return !!(category && weaponKinds[category.toLowerCase()]);
    };
    for (let i = weapons.length - 1; i >= 0; i--) if (covered(weapons[i])) weapons.splice(i, 1);

    // Tools, with the bonus their checks get.
    const pb = this._totalProfBonus();
    const titled = s => String(s).replace(/(^|\s)(\w)/g, (m, sp, c) => sp + c.toUpperCase());
    const tools = [];
    const addTools = (list, from) => (list || []).forEach(t => {
      const name = clean(t);
      if (!name || tools.some(x => x.name.toLowerCase() === name.toLowerCase())) return;
      const key = 'tool_' + name.replace(/\W+/g, '_').toLowerCase();
      const expert = this.lv(`toolExpert_${key}`, false), prof = this.lv(`toolProf_${key}`, true);
      tools.push({ name: titled(name), raw: name, from, bonus: expert ? pb * 2 : prof ? pb : 0, expert });
    });
    addTools(this.lv('toolProficiencies', []), 'known'); addTools(mcProf.tools, 'known'); addTools(extras.tools, 'custom');

    // Languages, named the way the rules write them, with where each comes from: fixed by the race or
    // the background, picked for them (pick: changeable within that choice), the class's, a feat's, a
    // feature's choice (Favored Enemy's, changeable too), or added by you.
    const langs = [];
    const addLangs = (list, from, extra = {}) => (list || []).forEach(l => {
      const text = clean(l);
      if (!text) return;
      const info = this.LANGUAGES[text.toLowerCase()] || null;
      const name = info?.name || titled(text);
      if (!langs.some(x => x.name.toLowerCase() === name.toLowerCase())) langs.push({ name, from, info, ...extra });
    });
    const chosen = this.lv('languages', []) || [];
    // The background's, from its data (a character the wizard made has none saved), else as saved.
    const bgInfo = typeof getBackgroundInfo === 'function' && this.lv('charBackground', '') ? getBackgroundInfo(this.lv('charBackground', '')) : null;
    const raceLangs = race && typeof getRaceLanguages === 'function' ? getRaceLanguages(raceName, subName) : { fixed: [] };
    const bgLang = (bgInfo && typeof backgroundLanguageProf === 'function' ? backgroundLanguageProf(bgInfo, raceLangs.fixed) : null)
      || this.lv('bgLanguages', { fixed: [], chooseCount: 0 }) || {};
    const raceFixed = new Set(['common', ...raceLangs.fixed.map(n => n.toLowerCase())]);
    const bgFixed = new Set((bgLang.fixed || []).map(n => String(n).toLowerCase()));
    // A character made before the race's own language had its name saved it as "Other".
    const has = n => chosen.some(c => clean(c).toLowerCase() === n.toLowerCase());
    const own = raceLangs.fixed.find(n => !has(n));
    const listed = (chosen.length ? chosen : bgLang.fixed || []).map(l => (own && clean(l).toLowerCase() === 'other' ? own : l));
    // A race's languages always count, even if they weren't saved (a lineage's, before they were read).
    raceLangs.fixed.forEach(n => { if (!listed.some(l => clean(l).toLowerCase() === n.toLowerCase())) listed.push(n); });
    let picked = 0;
    listed.forEach(l => {
      const low = clean(l).toLowerCase();
      if (raceFixed.has(low)) addLangs([l], 'race');
      else if (bgFixed.has(low)) addLangs([l], 'background');
      else { picked++; addLangs([l], 'pick', { pick: { store: 'languages', value: clean(l) } }); }
    });
    addLangs(this.lv('classLanguages', []), 'class');
    addLangs(this.lv('featLanguages', []), 'feat');
    this._classFx().languages.forEach(l => addLangs([l.name], 'feature', { fromName: l.from, ...(l.key && { pick: { store: 'choice', key: l.key, value: l.name } }) }));
    addLangs(extras.languages, 'custom');
    // The race's and the background's languages of your choice that aren't chosen yet.
    const unpicked = (raceLangs.chooseCount || 0) + (bgLang.chooseCount || 0) - picked;
    const langHint = unpicked > 0 ? `${unpicked} more of your choice` : '';

    return { armor, armorNotes, weaponKinds, weapons, weaponHints, tools, langs, langHint, raceLabel, pb };
  },

  // Keeps the proficiency text (which attack rolls read) in step, and draws the box.
  refreshProfLanguages() {
    const el = this.$('profLanguages');
    if (!el) return;
    const p = this.getProficiencies();
    const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
    const parts = [];
    if (p.langs.length) parts.push(`Languages: ${p.langs.map(l => l.name).join(', ')}`);
    else if (p.langHint) parts.push(`Languages: +${p.langHint}`);
    if (p.tools.length) parts.push(`Tools: ${p.tools.map(t => t.name).join(', ')}`);
    const wpn = [...this.PROF_WEAPONS.filter(k => p.weaponKinds[k]).map(cap), ...p.weapons.map(w => w.name)];
    if (wpn.length) parts.push(`Weapons: ${wpn.join(', ')}`);
    const arm = this.PROF_ARMOR.filter(k => p.armor[k]).map(cap);
    if (arm.length) parts.push(`Armor: ${arm.join(', ')}`);
    const text = parts.join('\n');
    if (el.value !== text) el.value = text;
    if (this.lv('profLanguages', '') !== text) CharStore.sv('profLanguages', text);
    this.renderProfView(p);
  },

  renderProfView(p = this.getProficiencies()) {
    const view = this.$('prof-view');
    if (!view) return;
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
    const pb = this.fmtMod(p.pb);
    const from = f => ({ class: 'from your class', race: `from your race${p.raceLabel ? ` (${p.raceLabel})` : ''}`, feat: 'from a feat', custom: 'added by you' }[f] || '');
    const kindTile = (group, key) => {
      const f = (group === 'armor' ? p.armor : p.weaponKinds)[key];
      const label = key === 'shields' ? 'Shields' : cap(key);
      const what = group === 'armor' ? (key === 'shields' ? 'shields' : `${key} armor`) : `${key} weapons`;
      const title = f
        ? `${cap(what)}: proficient, ${from(f)}. ${group === 'armor' ? 'You can use it with no penalty.' : `You add your proficiency bonus (${pb}) to attacks with them.`}${f === 'custom' ? ' Click to take it away.' : ''}`
        : `Not proficient with ${what}. ${group === 'armor' ? "Using it gives disadvantage on any ability check, saving throw or attack roll that uses Strength or Dexterity, and you can't cast spells." : 'Attacks with them get no proficiency bonus.'} Click if your DM grants it.`;
      return `<button type="button" class="prof-kind${f ? ' is-on' : ''}${f === 'custom' ? ' is-custom' : ''}" data-group="${group}" data-kind="${key}" aria-pressed="${!!f}" ${f && f !== 'custom' ? 'aria-disabled="true" ' : ''}title="${esc(title)}"><span class="prof-kind-name">${label}</span></button>`;
    };
    // A tile: its name, where it's from underneath, and the one thing it does. Tools roll; a language
    // picked for a choice changes within it; one you added comes off with its ×; the rest are fixed.
    const chip = (group, item, label, title, { extra = '', caption = '', button = false, pick = false } = {}) => {
      const custom = item.from === 'custom';
      const tag = button ? 'button type="button"' : 'span';
      return `<${tag} class="prof-chip${custom ? ' is-custom' : ''}${pick ? ' is-pick' : ''}"${extra} data-group="${group}" data-name="${esc(item.raw || item.name)}" title="${esc(title)}">`
        + `<span class="prof-chip-name">${esc(label)}</span>${caption ? `<span class="prof-chip-from">${esc(caption)}</span>` : ''}`
        + `${custom ? `<span class="prof-chip-x" role="button" tabindex="0" aria-label="Remove ${esc(item.name)}" title="Remove">×</span>` : ''}${pick ? '<span class="prof-chip-edit" aria-hidden="true"></span>' : ''}</${button ? 'button' : 'span'}>`;
    };
    const add = (group, what) => `<button type="button" class="prof-add" data-group="${group}" title="Add ${what} you're proficient with"><span aria-hidden="true">+</span> Add</button>`;
    const hint = text => `<span class="prof-hint">${esc(text)}</span>`;
    const ORIGIN = { race: 'Race', background: 'Background', pick: 'Your pick', class: 'Class', feat: 'Feat', custom: 'Added by you', known: 'Known' };

    const weaponChips = p.weapons.map(w => chip('weapons', w, w.name, `${w.name}: proficient, ${from(w.from)}. You add your proficiency bonus (${pb}) to attacks with them.`,
      { caption: ORIGIN[w.from] || '' })).join('');
    const toolChips = p.tools.map(t => chip('tools', t, t.name,
      `${t.name}: ${t.expert ? 'expertise' : 'proficient'}${t.from === 'custom' ? ', added by you' : ''}. Add ${this.fmtMod(t.bonus)} to ability checks you make with them. Click to roll.`,
      { extra: ` data-bonus="${this.fmtMod(t.bonus)}"`, button: true })).join('');
    const langChips = p.langs.map(l => {
      const i = l.info;
      const about = !i ? 'A language you know.' : i.note || `${cap(i.kind)} language, spoken by ${i.speakers.charAt(0).toLowerCase() + i.speakers.slice(1)}. Script: ${i.script || 'none'}.`;
      const caption = l.from === 'feature' ? l.fromName : ORIGIN[l.from] || '';
      const where = { race: `From your race${p.raceLabel ? ` (${p.raceLabel})` : ''}.`, background: 'From your background.', class: 'From your class.', feat: 'From a feat.', custom: 'Added by you.' }[l.from]
        || (l.pick ? `Picked for ${l.from === 'feature' ? l.fromName : 'your race or background'}: click to change it.` : `From ${caption}.`);
      return chip('languages', l, l.name, `${l.name}: ${about} ${where}`, { extra: i ? ` data-kind="${i.kind}"` : '', caption, button: !!l.pick, pick: !!l.pick });
    }).join('');

    const html = `
      <section class="prof-group" data-group="armor">
        <h4 class="prof-head">Armor</h4>
        <div class="prof-kinds">${this.PROF_ARMOR.map(k => kindTile('armor', k)).join('')}</div>
        ${p.armorNotes.map(n => `<p class="prof-note">${esc(n)}.</p>`).join('')}
      </section>
      <section class="prof-group" data-group="weapons">
        <h4 class="prof-head">Weapons</h4>
        <div class="prof-kinds">${this.PROF_WEAPONS.map(k => kindTile('weapons', k)).join('')}</div>
        <div class="prof-chips prof-grid">${weaponChips}${add('weapons', 'a weapon')}${p.weaponHints.map(hint).join('')}</div>
      </section>
      <section class="prof-group" data-group="tools">
        <h4 class="prof-head">Tools</h4>
        <div class="prof-chips prof-grid">${toolChips}${add('tools', 'a tool')}</div>
      </section>
      <section class="prof-group" data-group="languages">
        <h4 class="prof-head">Languages</h4>
        <div class="prof-chips prof-grid is-langs">${langChips}${add('languages', 'a language')}${p.langHint ? hint(p.langHint) : ''}</div>
      </section>`;
    // Only redraw when something changed, so a half-typed addition survives a recalculation.
    if (view._html !== html) { view.innerHTML = html; view._html = html; }
    this._wireProfView(view);
  },

  _wireProfView(view) {
    if (view._wired) return;
    view._wired = true;
    const save = fn => {
      const x = this._profExtras();
      fn(x);
      this.sv('profExtras', x);
      this.refreshProfLanguages();
      this.buildToolProficiencies();
      this.recalcAll();
    };
    const openAdd = btn => {
      const group = btn.dataset.group;
      const p = this.getProficiencies();
      const held = new Set((group === 'languages' ? p.langs : group === 'tools' ? p.tools : p.weapons).map(x => String(x.raw || x.name).toLowerCase()));
      const word = { languages: 'language', tools: 'tool', weapons: 'weapon' }[group];
      const closed = name => held.has(String(name).toLowerCase());
      let options;
      if (group === 'languages') {
        const kinds = { standard: 'Standard', exotic: 'Exotic', secret: 'Secret' };
        options = Object.values(this.LANGUAGES).map(l => ({ value: l.name, label: l.name, group: kinds[l.kind] || 'Other', disabled: closed(l.name), reason: 'known',
          detail: l.note || `Spoken by ${l.speakers.charAt(0).toLowerCase()}${l.speakers.slice(1)}.` }));
      } else if (group === 'tools') {
        const kind = i => ({ AT: "Artisan's tools", GS: 'Gaming sets', INS: 'Musical instruments' }[String(i.type || '').split('|')[0]] || 'Other tools');
        const seen = new Set();
        options = (DndData.allItems || []).filter(i => /^(AT|GS|INS|T)(\||$)/.test(String(i.type || '')) && !seen.has(i.name) && seen.add(i.name))
          .sort((a, b) => kind(a).localeCompare(kind(b)) || a.name.localeCompare(b.name))
          .map(i => ({ value: i.name, label: i.name, group: kind(i), disabled: closed(i.name), reason: 'proficient' }));
      } else {
        // Firearms are a group of their own: proficiency with martial weapons doesn't cover them (DMG).
        const kind = i => (i.firearm ? 'Firearms' : `${i.weaponCategory === 'martial' ? 'Martial' : 'Simple'} ${String(i.type || '').startsWith('R') ? 'ranged' : 'melee'}`);
        const seen = new Set();
        options = (DndData.allItems || []).filter(i => i.weaponCategory && (!i.rarity || i.rarity === 'none') && !seen.has(i.name) && seen.add(i.name))
          .sort((a, b) => kind(a).localeCompare(kind(b)) || a.name.localeCompare(b.name))
          .map(i => {
            const covered = i.firearm ? closed('Firearms') || closed('Firearm') : !!p.weaponKinds[i.weaponCategory];
            return { value: i.name, label: i.name, group: kind(i), disabled: closed(i.name) || closed(i.name.replace(/s$/, '')) || covered, reason: covered ? `${i.firearm ? 'firearms' : i.weaponCategory} covers it` : 'proficient' };
          });
        const allGuns = closed('Firearms') || closed('Firearm');
        options.unshift({ value: 'Firearms', label: 'Firearms (all of them)', group: 'Firearms', disabled: allGuns, reason: 'proficient',
          detail: 'Every firearm: pistols, muskets, revolvers, rifles, shotguns and the like. In most campaigns no one has this; the DM decides who can learn it.' });
      }
      ChoicePopup.open({
        title: `Add a ${word}`,
        sections: [{ key: 'add', label: `A ${word} you're proficient with`, note: 'Or write your own at the bottom, for something homebrew.', count: 1, custom: true, selected: [], options }],
        onDone: result => {
          let value = result.add?.[0];
          if (!value) return;
          if (value.startsWith(ChoicePopup.CUSTOM)) value = value.slice(ChoicePopup.CUSTOM.length).trim();
          if (value) save(x => { if (!x[group].some(v => v.toLowerCase() === value.toLowerCase())) x[group].push(value); });
        },
      });
    };
    // A language picked for a choice (your race's or background's, Favored Enemy's): another of the
    // same choice in its place. Those known already can't be taken twice.
    const changeLanguage = chipEl => {
      const p = this.getProficiencies();
      const lang = p.langs.find(l => l.name === chipEl.dataset.name);
      if (!lang?.pick) return;
      const others = new Set(p.langs.filter(l => l !== lang).map(l => l.name.toLowerCase()));
      const options = Object.values(this.LANGUAGES).filter(l => l.kind !== 'secret').map(l => ({
        value: l.name, label: l.name, group: l.kind === 'exotic' ? 'Exotic' : 'Standard', disabled: others.has(l.name.toLowerCase()), reason: 'known',
        detail: `Spoken by ${l.speakers.charAt(0).toLowerCase()}${l.speakers.slice(1)}.`,
      }));
      const whose = lang.from === 'feature' ? lang.fromName : 'your race or background';
      ChoicePopup.open({
        title: `Change ${lang.name}`,
        sections: [{ key: 'lang', label: `A language of your choice, for ${whose}`, count: 1, custom: true, selected: [lang.name], options }],
        onDone: result => {
          let pick = result.lang?.[0];
          if (!pick) return;
          if (pick.startsWith(ChoicePopup.CUSTOM)) pick = pick.slice(ChoicePopup.CUSTOM.length).trim();
          if (!pick || pick.toLowerCase() === lang.name.toLowerCase()) return;
          const same = v => String(v).trim().toLowerCase() === lang.pick.value.toLowerCase();
          if (lang.pick.store === 'languages') this.sv('languages', (this.lv('languages', []) || []).map(v => (same(v) ? pick : v)));
          else {
            const all = { ...(this.lv('subclassChoices', {}) || {}) };
            all[lang.pick.key] = [].concat(all[lang.pick.key] || []).map(v => (same(v) ? pick : v));
            this.sv('subclassChoices', all);
          }
          this.refreshProfLanguages();
          this.recalcAll();
          this._toastMsg(`${lang.name} is now ${pick}.`);
        },
      });
    };
    const remove = x => {
      const chip = x.closest('.prof-chip');
      const { group, name } = chip.dataset;
      save(e => { e[group] = e[group].filter(v => v.toLowerCase() !== name.toLowerCase()); });
    };
    view.addEventListener('click', e => {
      const x = e.target.closest('.prof-chip-x');
      if (x) { e.stopPropagation(); remove(x); return; }
      const kind = e.target.closest('.prof-kind');
      if (kind) {
        if (kind.getAttribute('aria-disabled') === 'true') return;
        const { group, kind: key } = kind.dataset;
        save(x => { x[group] = x[group].includes(key) ? x[group].filter(v => v !== key) : [...x[group], key]; });
        return;
      }
      const addBtn = e.target.closest('.prof-add');
      if (addBtn) { openAdd(addBtn); return; }
      const picked = e.target.closest('.prof-chip.is-pick[data-group="languages"]');
      if (picked) { changeLanguage(picked); return; }
      const tool = e.target.closest('.prof-chip[data-group="tools"]');
      if (tool) Dice.showResult(`${tool.dataset.name.replace(/(^|\s)(\w)/g, (m, sp, c) => sp + c.toUpperCase())} Check`,
        this._reliableRoll(Dice.rollD20(parseInt(tool.dataset.bonus) || 0), 'check', null, 'tool_' + tool.dataset.name.replace(/\W+/g, '_').toLowerCase()));
    });
    view.addEventListener('keydown', e => {
      const x = e.target.closest('.prof-chip-x');
      if (x && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); remove(x); }
    });
  },

  // ---- BUILD SKILLS ----
  buildSkills() {
    const container = this.$('skill-list');
    if (!container) return;
    container.innerHTML = '';
    this.SKILLS.forEach(s => {
      const isProficient = this.lv(`skillProf_${s.key}`, false);
      const isExpert = this.lv(`skillExpert_${s.key}`, false);
      const initState = isExpert ? 2 : isProficient ? 1 : 0;
      const row = document.createElement('div');
      row.className = 'stat-row';
      row.dataset.skill = s.key;
      row.dataset.ability = s.ability;
      row.innerHTML = `
        <span class="skill-state-toggle" data-skill="${s.key}" data-state="${initState}" title="Click to cycle: none / proficient / expertise"></span>
        <span class="stat-val stat-val-btn" id="skill-${s.key}" title="Roll ${s.label} check">+0</span>
        <span class="stat-label">${s.label}</span>
        <span class="stat-tag">${s.ability.toUpperCase()}</span>`;
      container.appendChild(row);
      const toggle = row.querySelector('.skill-state-toggle');
      toggle.addEventListener('click', () => {
        // A feature's proficiency stays: a click goes from there up to expertise and back.
        const min = parseInt(toggle.dataset.min || '0');
        if (min >= 2) return;
        const cur = parseInt(toggle.dataset.state);
        const next = cur >= 2 ? min : cur + 1;
        toggle.dataset.state = next;
        if (!min) this.sv(`skillProf_${s.key}`, next >= 1);
        this.sv(`skillExpert_${s.key}`, next === 2);
        this.recalcAll();
      });
      row.querySelector('.stat-val').addEventListener('click', () => {
        const mod = parseInt(this.$(`skill-${s.key}`)?.textContent) || 0;
        this._conditionRollD20(`${s.label} Check`, mod, 'check', s.ability, undefined, s.key);
      });
    });
    this._orderSkills();
    document.querySelectorAll('.skill-order-btn').forEach(btn => {
      if (btn.dataset.wired) return;
      btn.dataset.wired = '1';
      btn.addEventListener('click', () => {
        try { localStorage.setItem('dnd14_skillOrder', btn.dataset.order); } catch { /* kept for this visit only */ }
        this._skillOrderNow = btn.dataset.order;
        this._orderSkills();
      });
    });
    this.buildToolProficiencies();
  },

  // Skills A–Z, or grouped by the ability they use under small headings. A way of viewing, kept on
  // this device for every character.
  _skillOrder() {
    if (this._skillOrderNow) return this._skillOrderNow;
    try { return localStorage.getItem('dnd14_skillOrder') === 'ability' ? 'ability' : 'alpha'; } catch { return 'alpha'; }
  },

  _orderSkills() {
    const list = this.$('skill-list');
    if (!list) return;
    const order = this._skillOrder();
    const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
    const name = row => row.querySelector('.stat-label')?.textContent || '';
    const rows = [...list.querySelectorAll('.stat-row[data-skill]')].sort((a, b) =>
      (order === 'ability' ? ABILITIES.indexOf(a.dataset.ability) - ABILITIES.indexOf(b.dataset.ability) : 0) || name(a).localeCompare(name(b)));
    list.querySelectorAll('.skill-group:not(.tool-group)').forEach(h => h.remove());
    let group = null;
    rows.forEach(row => {
      if (order === 'ability' && row.dataset.ability !== group) {
        group = row.dataset.ability;
        const head = document.createElement('div');
        head.className = 'skill-group';
        head.dataset.ab = group;
        head.textContent = this.ABILITY_NAMES[group];
        list.appendChild(head);
      }
      list.appendChild(row);
    });
    list.querySelectorAll('.tool-group, .tool-prof-row').forEach(el => list.appendChild(el));
    list.classList.toggle('is-by-ability', order === 'ability');
    document.querySelectorAll('.skill-order-btn').forEach(btn => {
      const on = btn.dataset.order === order;
      btn.classList.toggle('carry-toggle-on', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  },

  // ---- RECALCULATION ENGINE ----
  recalcAll() {
    if (typeof CastRolls !== 'undefined') CastRolls.renderExtras();
    const level = this.getLevel();
    // Proficiency bonus is based on total character level (primary + multiclass levels).
    const totalLevel = (typeof Multiclass !== 'undefined') ? Multiclass.getTotalLevel() : level;
    const lvDisplay = this.$('charLevel-display');
    if (lvDisplay) lvDisplay.textContent = totalLevel;
    this._itemEffectsCache = this._activeItemEffects();
    // An item ability's own uses follow the level and modifiers they're counted from.
    this._syncItemAbilityResources();
    this._markResistButton?.();
    const prof = this.getProfBonus(totalLevel);
    const mods = {};

    // Aggregate active custom-item effects once for this recalc pass.
    const itemFx = this._itemEffectsCache = this._activeItemEffects();
    // Half proficiency on checks without it (Jack of All Trades, Remarkable Athlete): _halfProfCheck.
    const cfx = this._classFx();

    this.ABILITIES.forEach(ab => {
      const score = this.getEffectiveAbilityScore(ab);
      mods[ab] = this.getModFromScore(score);
      const el = this.$(`${ab}-mod`);
      if (el) {
        const name = this.ABILITY_NAMES[ab];
        const featureParts = [...this._featureCheckParts(ab, cfx), ...(itemFx.sources.checks || []).map(s => ({ label: s.name, value: s.value }))];
        const half = this._halfProfCheck(ab, prof);
        const check = mods[ab] + (half?.value || 0) + featureParts.reduce((sum, p) => sum + p.value, 0);
        const withs = [half ? `${this.fmtMod(half.value)} from ${half.label}` : '', ...featureParts.map(p => `${this.fmtMod(p.value)} from ${p.label}`)].filter(Boolean);
        el.textContent = this.fmtMod(mods[ab]);
        el.setAttribute('aria-label', `${name} ${this.fmtMod(mods[ab])}. Roll a ${name} check`);
        this._setCalcTip(el, {
          title: `${name} Modifier`,
          subtitle: `(score − 10) ÷ 2, rounded down`,
          parts: this._abilityScoreTipParts(ab, itemFx),
          total: mods[ab],
          totalFormatted: this.fmtMod(mods[ab]),
          footer: `Click to roll a ${name} check: d20 ${this.fmtMod(check)}${withs.length ? `, with ${withs.join(' and ')}` : ''}.`,
        });
      }
    });

    const profEl = this.$('profBonus');
    if (profEl) {
      profEl.textContent = this.fmtMod(prof);
      this._setCalcTip(profEl, {
        title: 'Proficiency Bonus',
        subtitle: `⌊(level − 1) ÷ 4⌋ + 2`,
        parts: [
          { label: 'Character level', value: totalLevel, signed: false, note: (totalLevel !== level) ? 'total across all classes' : null },
        ],
        total: prof,
        totalFormatted: this.fmtMod(prof),
      });
    }

    const initEl = this.$('initiative');
    let _hasAlert = false;
    if (initEl) {
      const _initMisc = parseInt(this.lv('initiativeMisc', 0)) || 0;
      // Alert feat: +5 to initiative
      const _feats = this.lv('feats', []);
      _hasAlert = _feats.some(f => this._featName(f).toLowerCase() === 'alert');
      const featureInit = cfx.initiative.reduce((sum, b) => sum + b.value, 0);
      const initHalf = this._halfProfCheck('dex', prof);
      const initMod = mods.dex + (initHalf?.value || 0) + (_hasAlert ? 5 : 0) + featureInit + (itemFx.initiative || 0) + _initMisc;
      initEl.textContent = this.fmtMod(initMod);
      if (!initEl.dataset.rollBound) {
        initEl.dataset.rollBound = '1';
        initEl.style.cursor = 'pointer';
        initEl.addEventListener('click', () => {
          const mod = parseInt(initEl.textContent) || 0;
          this._conditionRollD20('Initiative', mod, 'initiative', 'dex');
          // A fight starts: the combat hotbar goes back to turn 1.
          if (typeof Hotbar !== 'undefined') Hotbar.initiativeRolled();
        });
      }
      const initParts = [{ label: 'Dexterity modifier', value: mods.dex }];
      if (initHalf) initParts.push(initHalf);
      if (_hasAlert) initParts.push({ label: 'Alert feat', value: 5 });
      cfx.initiative.forEach(b => initParts.push({ label: b.label, value: b.value, note: b.note }));
      if (_initMisc) initParts.push({ label: 'Other bonus', value: _initMisc, note: 'set by hand' });
      // (Another bonus is set in the Initiative card: see _statCardHtml.)
      (itemFx.sources['initiative'] || []).forEach(s => initParts.push({ label: s.name, value: s.value, note: 'item bonus' }));
      this._setCalcTip(initEl, {
        title: 'Initiative',
        parts: initParts,
        total: initMod,
        totalFormatted: this.fmtMod(initMod),
      });
    }

    // Saves
    const coverBonus = this._getCoverBonus();
    const coverLvl = this.lv('coverLevel', '0');
    const SAVES = this.ABILITIES.map(a => ({ key: a, label: this.ABILITY_NAMES[a] }));
    SAVES.forEach(s => {
      const cb = this.qs(`.save-prof[data-save-ab="${s.key}"]`);
      // A feature's proficiency (Slippery Mind) shows as marked, and can't be unmarked: it isn't stored.
      const fromFeature = cfx.saves[s.key] || '';
      const marked = !!this.lv(`saveProf_${s.key}`, false);
      if (cb) {
        cb.checked = marked || !!fromFeature;
        const tile = cb.closest('.save-tile');
        if (tile && (tile.dataset.feature || '') !== fromFeature) { tile.dataset.feature = fromFeature; this._labelSave(tile); }
      }
      const isProf = marked || !!fromFeature;
      let total = mods[s.key] + (isProf ? prof : 0);
      // Cover applies to Dex saves
      if (s.key === 'dex' && coverBonus > 0) total += coverBonus;
      // Custom-item save bonuses (specific ability + "all saves")
      const saveItemSrcs = [...(itemFx.sources['save_' + s.key] || []), ...(itemFx.sources['save_all'] || [])];
      const saveItemBonus = (itemFx.saves[s.key] || 0) + (itemFx.saves.all || 0);
      total += saveItemBonus;
      // A feature's bonus to every save (Aura of Protection).
      total += cfx.saveBonus.reduce((sum, b) => sum + b.value, 0);
      const el = this.$(`save-${s.key}`);
      if (el) {
        el.textContent = this.fmtMod(total);
        const parts = [{ label: `${s.label} modifier`, value: mods[s.key] }];
        if (isProf) parts.push({ label: 'Proficiency bonus', value: prof, note: fromFeature && !marked ? fromFeature : 'saving throw proficiency' });
        if (s.key === 'dex' && coverBonus > 0) {
          parts.push({ label: `${coverLvl === '5' ? 'Three-quarters' : 'Half'} cover`, value: coverBonus, note: 'bonus to Dex saves' });
        }
        saveItemSrcs.forEach(src => parts.push({ label: src.name, value: src.value, note: 'item bonus' }));
        cfx.saveBonus.forEach(b => parts.push({ label: b.label, value: b.value, note: b.note }));
        this._setCalcTip(el, {
          title: `${s.label} Save`,
          parts,
          total,
          totalFormatted: this.fmtMod(total),
        });
      }
    });

    // Skills
    let percBonus = 0;
    let percItemBonus = 0;
    let percIsProf = false;
    let percIsExpert = false;
    let percIsJoat = false;
    const skillTotals = {};
    this.SKILLS.forEach(s => {
      const toggle = this.qs(`.skill-state-toggle[data-skill="${s.key}"]`);
      // A feature's proficiency or expertise (Survivalist) is the least the skill can be. It isn't stored.
      const feature = cfx.skills[s.key] || null;
      const marked = this.lv(`skillExpert_${s.key}`, false) ? 2 : this.lv(`skillProf_${s.key}`, false) ? 1 : 0;
      const state = Math.max(marked, feature?.level || 0);
      if (toggle) {
        toggle.dataset.state = state;
        toggle.dataset.min = feature?.level || 0;
        toggle.title = !feature ? 'Click to cycle: none / proficient / expertise'
          : feature.level === 2 ? `Expertise, from ${feature.from}`
          : state === 2 ? `Expertise (proficient from ${feature.from}): click to take expertise away` : `Proficient, from ${feature.from}: click for expertise`;
      }
      const isProficient = state >= 1;
      const isExpert = state === 2;
      const half = isProficient ? null : this._halfProfCheck(s.ability, prof);
      const bonus = isExpert ? prof * 2 : isProficient ? prof : (half?.value || 0);
      const skillItemBonus = itemFx.skills[s.key] || 0;
      const featureCheck = this._featureCheckParts(s.ability, cfx, s.key);
      const total = mods[s.ability] + bonus + skillItemBonus + featureCheck.reduce((sum, p) => sum + p.value, 0);
      skillTotals[s.key] = total;
      const el = this.$(`skill-${s.key}`);
      if (el) {
        el.textContent = this.fmtMod(total);
        const parts = [{ label: `${this.ABILITY_NAMES[s.ability]} modifier`, value: mods[s.ability] }];
        if (isExpert) parts.push({ label: 'Proficiency bonus', value: prof * 2, note: feature?.level === 2 ? `Expertise (×2), from ${feature.from}` : 'Expertise (×2)' });
        else if (isProficient) parts.push({ label: 'Proficiency bonus', value: prof, note: feature && !marked ? `from ${feature.from}` : null });
        else if (half) parts.push(half);
        parts.push(...featureCheck);
        (itemFx.sources['skill_' + s.key] || []).forEach(src => parts.push({ label: src.name, value: src.value, note: 'item bonus' }));
        this._setCalcTip(el, {
          title: `${s.label} Check`,
          subtitle: this.ABILITY_NAMES[s.ability],
          parts,
          total,
          totalFormatted: this.fmtMod(total),
        });
      }
      if (s.key === 'perception') {
        percBonus = bonus;
        percItemBonus = skillItemBonus;
        percIsProf = isProficient;
        percIsExpert = isExpert;
        percIsJoat = half;
      }
    });

    // Tool proficiencies
    const tools = this._allToolNames();
    tools.forEach(toolName => {
      const key = 'tool_' + toolName.replace(/\W+/g, '_').toLowerCase();
      const toggle = this.qs(`.skill-state-toggle[data-toolkey="${key}"]`);
      const state = parseInt(toggle?.dataset.state || '1');
      const bonus = state === 2 ? prof * 2 : state === 1 ? prof : 0;
      const el = this.$(`tool-val-${key}`);
      if (el) {
        el.textContent = this.fmtMod(bonus);
        const parts = [];
        if (state === 2) parts.push({ label: 'Proficiency bonus', value: prof * 2, note: 'Expertise (×2)' });
        else if (state === 1) parts.push({ label: 'Proficiency bonus', value: prof });
        else parts.push({ label: 'No proficiency', value: 0, note: 'add relevant ability mod when rolling' });
        this._setCalcTip(el, {
          title: `${toolName} (Tool)`,
          subtitle: 'Add relevant ability modifier when rolling',
          parts,
          total: bonus,
          totalFormatted: this.fmtMod(bonus),
        });
      }
    });

    // Passive perception
    const passiveEl = this.$('passivePerception');
    if (passiveEl) {
      const featPassive = typeof FeatRules !== 'undefined' ? FeatRules.sheetEffects(this.lv('feats', [])).passivePerception : 0;
      const passiveVal = 10 + mods.wis + percBonus + percItemBonus + featPassive;
      const parts = [
        { label: 'Base', value: 10, signed: false },
        { label: 'Wisdom modifier', value: mods.wis },
      ];
      if (percIsExpert) parts.push({ label: 'Perception proficiency', value: percBonus, note: 'Expertise (×2)' });
      else if (percIsProf) parts.push({ label: 'Perception proficiency', value: percBonus });
      else if (percIsJoat) parts.push(percIsJoat);
      if (featPassive) parts.push({ label: 'Observant', value: featPassive });
      (itemFx.sources['skill_perception'] || []).forEach(src => parts.push({ label: src.name, value: src.value, note: 'item bonus' }));
      this._passiveBase = { perception: { id: 'passivePerception', name: 'Perception', value: passiveVal, parts } };
    }

    // Passive Investigation and Insight: 10 + the check bonus (Observant adds 5 to Investigation).
    [['investigation', 'passiveInvestigation', 'Investigation'], ['insight', 'passiveInsight', 'Insight']].forEach(([skill, id, name]) => {
      const el = this.$(id);
      if (!el) return;
      const featBonus = skill === 'investigation' && typeof FeatRules !== 'undefined' ? FeatRules.sheetEffects(this.lv('feats', [])).passiveInvestigation : 0;
      const value = 10 + (skillTotals[skill] || 0) + featBonus;
      const parts = [{ label: 'Base', value: 10, signed: false }, { label: `${name} check bonus`, value: skillTotals[skill] || 0 }];
      if (featBonus) parts.push({ label: 'Observant', value: featBonus });
      (this._passiveBase ||= {})[skill] = { id, name, value, parts };
    });

    // Spell stats
    this._syncSpellcastingHeader();
    const spellAb = this.$('spellcastingAbility')?.value;
    if (spellAb && mods[spellAb] !== undefined) {
      const sm = mods[spellAb];
      const abName = this.ABILITY_NAMES[spellAb] || spellAb;
      const dcEl = this.$('spellSaveDC');
      const atkEl = this.$('spellAttackBonus');
      // Sum magic-item bonuses from attuned inventory (e.g. Amulet of the Devout)
      const inv = this.lv('inventory', []) || [];
      const allItems = (typeof DndData !== 'undefined' && (DndData.allItems || DndData.items)) || [];
      const itemBonuses = inv.filter(i => i.attuned).map(i => {
        let atk = i.bonusSpellAttack || 0;
        let dc = i.bonusSpellSaveDc || 0;
        if (!atk && !dc) {
          const src = allItems.find(x => x.name === i.name);
          if (src) { atk = src._bonusSpellAttack || 0; dc = src._bonusSpellSaveDc || 0; }
        }
        return { name: i.name, atk, dc };
      }).filter(b => b.atk || b.dc);
      // Custom-item spell bonuses (gated by attunement/active), merged by item name.
      const spellSrc = {};
      (itemFx.sources['spellAtk'] || []).forEach(s => { spellSrc[s.name] = spellSrc[s.name] || { name: s.name, atk: 0, dc: 0 }; spellSrc[s.name].atk += s.value; });
      (itemFx.sources['spellDc']  || []).forEach(s => { spellSrc[s.name] = spellSrc[s.name] || { name: s.name, atk: 0, dc: 0 }; spellSrc[s.name].dc  += s.value; });
      Object.values(spellSrc).forEach(b => itemBonuses.push(b));
      const bonusAtk = itemBonuses.reduce((s, b) => s + b.atk, 0);
      const bonusDc = itemBonuses.reduce((s, b) => s + b.dc, 0);
      if (dcEl) {
        const dc = 8 + prof + sm + bonusDc;
        dcEl.textContent = dc;
        const parts = [
          { label: 'Base', value: 8, signed: false },
          { label: 'Proficiency bonus', value: prof },
          { label: `${abName} modifier`, value: sm, note: 'spellcasting ability' },
        ];
        itemBonuses.filter(b => b.dc).forEach(b => parts.push({ label: b.name, value: b.dc, note: 'attuned item' }));
        this._setCalcTip(dcEl, {
          title: 'Spell Save DC',
          subtitle: '8 + proficiency + spellcasting modifier',
          parts,
          total: dc,
          totalFormatted: String(dc),
          signedTotal: false,
        });
      }
      if (atkEl) {
        const atk = prof + sm + bonusAtk;
        atkEl.textContent = this.fmtMod(atk);
        const parts = [
          { label: 'Proficiency bonus', value: prof },
          { label: `${abName} modifier`, value: sm, note: 'spellcasting ability' },
        ];
        itemBonuses.filter(b => b.atk).forEach(b => parts.push({ label: b.name, value: b.atk, note: 'attuned item' }));
        this._setCalcTip(atkEl, {
          title: 'Spell Attack Bonus',
          subtitle: 'proficiency + spellcasting modifier',
          parts,
          total: atk,
          totalFormatted: this.fmtMod(atk),
        });
      }
    }

    // Auto-calculate prepared spells max and spell slots
    this._calcPreparedMax(mods, level);
    if (typeof ClassResources !== 'undefined' && ClassResources.syncAbilityLimits(CharStore.activeData, mods)) {
      this.sv('resources', CharStore.activeData.resources);
      this.renderResources();
    }
    this.buildSpellSlots();

    this.renderCarryCapacity();
    this.qsa('#attacks-body tr').forEach(tr => tr._refreshRow?.());
    this.syncHitDice();
    this.applyConditionEffects();
    this._renderDcTile();

    // Armor Class: what's worn and what gives it (_computedAC). With armor or a shield on, that's the
    // AC. With neither, an AC typed in stays while it's higher (armor the inventory doesn't hold); an
    // AC the sheet wrote itself (acFromRules) isn't one typed in, so it follows the rules again.
    const acCalc = this._computedAC(mods);
    const isRuleAC = v => v !== '' && v != null && String(v) === String(this.lv('acFromRules', ''));
    // While armor or a shield sets the AC, the one that was there (typed in) is kept aside, and it
    // comes back when they come off: before, the shield's 14 stayed after it was gone.
    const before = this.lv('acBeforeArmor', null);
    if (acCalc.worn && before == null) { const was = this.lv('armorClass', ''); this.sv('acBeforeArmor', isRuleAC(was) ? '' : String(was ?? '')); }
    if (!acCalc.worn && before != null) { this.sv('armorClass', before); this.sv('acBeforeArmor', null); }
    const storedAC = this.lv('armorClass', '');
    const typedAC = storedAC === '' || storedAC == null || isRuleAC(storedAC) ? NaN : parseInt(storedAC);
    const useCalc = acCalc.worn || isNaN(typedAC) || acCalc.ac >= typedAC;
    this._acArmorBreakdown = useCalc ? acCalc : null;
    if (useCalc) {
      this.sv('armorClass', acCalc.ac);
      this.sv('acFromRules', acCalc.ac);
      this._baseAC = acCalc.ac;
    } else this._baseAC = typedAC;
    this._armorACActive = acCalc.worn;
    this._unarmoredACActive = useCalc && !acCalc.worn;

    // Apply custom-item AC bonus on top of the base AC (single source of truth).
    this._applyItemACBonus(itemFx);
    this._syncItemHitPoints(itemFx);
    this._syncLevelHitPoints();

    // Re-render multiclass section on main sheet
    if (typeof Multiclass !== 'undefined') Multiclass.renderSection();

    // Invalidate the per-pass effects cache so out-of-recalc callers recompute.
    this._itemEffectsCache = null;
    this.refreshProfLanguages();
    // A level that changes a feature's darkvision (Umbral Sight) redraws the racial traits that show it.
    if (this._raceTraitsArgs && JSON.stringify(cfx.darkvision) !== this._classDarkKey) this._renderRaceTraits(...this._raceTraitsArgs);
    // What class features give against damage, and what items give (a curse's vulnerability), shows with the resistances.
    this._syncClassDefenses(cfx);
    if (this.$('btn-edit-resistances')) this._updateResistSummary();
    window.FX?.refresh();
  },

  // Displays base AC + summed active-item AC bonus in the AC field, while the
  // stored `armorClass` value remains the base. A calc tooltip breaks it down.
  // Hit points are stored, so what items add is tracked apart, like Tough's. A rising
  // maximum doesn't heal: otherwise taking an item off and on again would.
  _syncItemHitPoints(itemFx) {
    const target = itemFx?.hpMax || 0;
    const delta = target - (parseInt(this.lv('itemHpBonus', 0)) || 0);
    const hpEl = this.$('hpMax');
    if (hpEl) {
      const sources = (itemFx?.sources?.hpMax || []).map(s => `${s.name} ${s.value > 0 ? '+' : ''}${s.value}`).join(', ');
      hpEl.title = sources ? `Includes ${sources}` : '';
    }
    if (!delta) return;
    this.sv('itemHpBonus', target);
    const max = Math.max(1, (parseInt(this.lv('hpMax', 0)) || 0) + delta);
    this.sv('hpMax', max);
    if (hpEl) hpEl.value = this.hpMaxNow();
    if ((parseInt(this.lv('hpCurrent', 0)) || 0) > max) {
      this.sv('hpCurrent', max);
      const curEl = this.$('hpCurrent');
      if (curEl) curEl.value = max;
    }
  },

  // Bonuses a recalculation of hit points has to keep.
  _hpBonuses() {
    return (parseInt(this.lv('featHpBonus', 0)) || 0) + (parseInt(this.lv('itemHpBonus', 0)) || 0)
      + (parseInt(this.lv('hpLevelParts', null)?.extra) || 0);
  },

  // A hit point each level: from the race (Dwarven Toughness) and, by class, from a subclass
  // (Draconic Resilience, for each Sorcerer level). { race: 0 or 1, classes: { Sorcerer: 1 } }.
  _hpPerLevelRates() {
    const label = this.lv('charRace', '');
    const info = label && typeof getRaceInfo === 'function' ? getRaceInfo(label) : null;
    const sr = info?.subraces?.find(x => x.name === this.lv('charSubrace', ''));
    const text = `${info?.traits || ''} ${sr && typeof entriesToText === 'function' ? entriesToText(sr.entries || []) : ''}`;
    const race = /hit point maximum increases by 1,? and it increases by 1 every time you gain a level/i.test(text) ? 1 : 0;
    const classes = {};
    this._characterClasses().forEach(c => { if (c.className === 'Sorcerer' && c.subclassName === 'Draconic Bloodline') classes.Sorcerer = 1; });
    return { race, classes };
  },

  // Hit points that follow the character, not a level's die: the Constitution modifier for every
  // level (a higher Constitution raises the levels before too, PHB p.177), and a race's or subclass's
  // hit point a level. hpLevelParts keeps what the maximum holds of each ({ con, extra }), so a change
  // adds or takes back the difference; a level-up adds only its die's share. Before this was kept, a
  // maximum had the Constitution modifier for each level and nothing from a race or subclass. A
  // maximum set by hand ('manual') is left alone. At full hit points, a raise keeps them full.
  _syncLevelHitPoints() {
    // Only once the sheet shows the saved character (its fields fill in before the first recalc).
    const shows = k => (parseInt(this.$(k)?.value) || 0) === (parseInt(this.lv(k, 0)) || 0);
    if (!this.$('hpMax') || !shows('con') || !shows('charLevel')) return;
    const classes = this._characterClasses();
    const level = Math.min(20, classes.reduce((sum, c) => sum + c.level, 0));
    const rates = this._hpPerLevelRates();
    const con = this.getEffectiveMod('con') * level;
    const extra = rates.race * level + classes.reduce((sum, c) => sum + (rates.classes[c.className] || 0) * c.level, 0);
    const rec = this.lv('hpLevelParts', null);
    const had = rec || { con, extra: 0 };
    if (this.hpMethod() === 'manual') {
      if (!rec || rec.con !== con || rec.extra !== extra) this.sv('hpLevelParts', { con, extra });
      return;
    }
    const delta = (con - had.con) + (extra - had.extra);
    if (!rec || delta) this.sv('hpLevelParts', { con, extra });
    if (!delta) return;
    const before = parseInt(this.lv('hpMax', 0)) || 0;
    const max = Math.max(1, before + delta);
    const cur = parseInt(this.lv('hpCurrent', 0)) || 0;
    this.sv('hpMax', max);
    const el = this.$('hpMax');
    if (el && !this._hpHalved()) el.value = max;
    if (cur > max || (delta > 0 && cur >= before)) {
      this.sv('hpCurrent', max);
      const curEl = this.$('hpCurrent');
      if (curEl) curEl.value = max;
    }
    this._syncHpMaxShown?.();
    this._refreshHpBar?.();
  },

  _applyItemACBonus(itemFx) {
    const acEl = this.$('armorClass');
    if (!acEl) return;
    const fx = itemFx || this._itemEffectsCache || this._activeItemEffects();
    const cover = this._getCoverBonus();
    // Dual Wielder: +1 AC while holding a separate melee weapon in each hand.
    const held = this._heldWeapons();
    const dual = this._hasFeat('Dual Wielder') && held.length === 2 && held.every(i => { const w = this._weaponProfile(i.name); return w && !w.ranged; }) ? 1 : 0;
    // Haste, marked on the hotbar: +2 while it lasts.
    const haste = typeof Hotbar !== 'undefined' && Hotbar.hasted?.() ? 2 : 0;
    const bonus = (fx.ac || 0) + cover + dual + haste;
    // When armor/shield is equipped, its computed value is the base and its
    // breakdown seeds the tooltip; otherwise the manual field value is the base.
    const armorBd = this._acArmorBreakdown;
    const stored = this.lv('armorClass', '');
    const hasBase = stored !== '' && stored != null;
    // With no AC entered, a bonus starts from the unarmored 10 + Dex, not from 0.
    const base = armorBd ? armorBd.ac : (hasBase ? (parseInt(stored) || 0) : 10 + this.getEffectiveMod('dex'));
    acEl.dataset.acItemBonus = bonus;
    // Don't stomp the field while the user is actively editing it.
    if (document.activeElement !== acEl) {
      if (bonus) acEl.value = base + bonus;
      else if (armorBd || hasBase) acEl.value = base;   // restore base if a bonus was just removed
      else acEl.value = '';   // nothing entered: back to the placeholder, with no bonus's number left behind
    }
    if (bonus || armorBd) {
      const parts = armorBd
        ? armorBd.parts.slice()
        : [{ label: 'Base AC', value: base, signed: false }];
      (fx.sources['ac'] || []).forEach(s => parts.push({ label: s.name, value: s.value, note: 'item bonus' }));
      if (cover) parts.push({ label: cover === 5 ? 'Three-quarters cover' : 'Half cover', value: cover, note: 'until you leave cover' });
      if (dual) parts.push({ label: 'Dual Wielder', value: 1, note: 'a melee weapon in each hand' });
      if (haste) parts.push({ label: 'Haste', value: 2, note: 'while the spell lasts' });
      this._setCalcTip(acEl, {
        title: 'Armor Class',
        subtitle: armorBd ? armorBd.subtitle : fx.ac ? 'base AC + active item bonuses' : cover ? 'base AC + cover' : haste ? 'base AC + Haste' : 'base AC + active item bonuses',
        parts,
        total: base + bonus,
        totalFormatted: String(base + bonus),
        signedTotal: false,
      });
    } else {
      // No bonus — clear any previously-set breakdown.
      acEl.removeAttribute('data-has-calc');
      acEl._calcBreakdown = null;
    }
  },

  // A shield is armor whose type code is 'S' (or whose name/type says "shield").
  _isShield(item) {
    if (!item) return false;
    const tc = (item.typeCode || '').toUpperCase();
    return tc === 'S' || /shield/i.test(item.name || '') || /shield/i.test(item.type || '');
  },

  // Race traits that set Armor Class, by race and book. base + abilities: an AC while not wearing
  // armor (overArmor: also when the armor worn would give less; noArmor: armor gives nothing, as a
  // Tortle's shell). bonus: always added.
  RACE_ARMOR: {
    'Lizardfolk|VGM': { name: 'Natural Armor', base: 13, abilities: ['dex'], overArmor: true },
    'Lizardfolk|MPMM': { name: 'Natural Armor', base: 13, abilities: ['dex'], overArmor: true },
    'Locathah|LR': { name: 'Natural Armor', base: 12, abilities: ['dex'], overArmor: true },
    'Loxodon|GGR': { name: 'Natural Armor', base: 12, abilities: ['con'], overArmor: true },
    'Autognome|AAG': { name: 'Armored Casing', base: 13, abilities: ['dex'] },
    'Thri-kreen|AAG': { name: 'Chameleon Carapace', base: 13, abilities: ['dex'] },
    'Goblin|PSZ': { name: 'Grit', base: 11, abilities: ['dex'] },
    'Tortle|TTP': { name: 'Natural Armor', base: 17, abilities: [], noArmor: true },
    'Tortle|MPMM': { name: 'Natural Armor', base: 17, abilities: [], noArmor: true },
    'Lizardfolk|DMG': { name: 'Natural Armor', bonus: 3 },
    'Troglodyte|DMG': { name: 'Natural Armor', bonus: 1 },
    'Warforged|ERLW': { name: 'Integrated Protection', bonus: 1 },
  },
  _raceArmor() {
    const label = this.lv('charRace', '');
    const info = label && typeof getRaceInfo === 'function' ? getRaceInfo(label) : null;
    return info ? this.RACE_ARMOR[`${info.name}|${info.source}`] || null : null;
  },

  // Armor Class from what's worn and what gives it. Body armor's own (or a natural armor that does
  // better); without body armor, the best unarmored AC the character has: 10 + Dex, Unarmored Defense
  // (Barbarian 10 + Dex + Con; Monk 10 + Dex + Wis, without a shield), Draconic Resilience, a race's
  // natural armor, Dragon Hide. Then a shield, Defense, and a race's own bonus (Warforged).
  // Returns { ac, parts, subtitle, worn }: worn when armor or a shield is equipped.
  _computedAC(mods) {
    const inv = this.lv('inventory', []) || [];
    const bodyArmor = inv.find(i => i.equipped && i.category === 'armor' && !this._isShield(i));
    const shield    = inv.find(i => i.equipped && this._isShield(i));
    const ABBR = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
    const dex = mods.dex || 0;
    const race = this._raceArmor();
    const classes = this._characterClasses();
    // A formula: a base and the ability modifiers added to it, as an AC and its tooltip lines.
    const formula = (name, base, abilities, label = name) => ({
      name, ac: base + abilities.reduce((sum, ab) => sum + (mods[ab] || 0), 0),
      parts: [{ label, value: base, signed: false }, ...abilities.map(ab => ({ label: `${ABBR[ab]} modifier`, value: mods[ab] || 0 }))],
    });
    const unarmored = () => {
      const options = [formula('Unarmored', 10, ['dex'], 'Base')];
      if (classes.some(c => c.className === 'Barbarian')) options.push(formula('Unarmored Defense (Barbarian)', 10, ['dex', 'con'], 'Base'));
      if (classes.some(c => c.className === 'Monk') && !shield) options.push(formula('Unarmored Defense (Monk)', 10, ['dex', 'wis'], 'Base'));
      if (classes.some(c => c.className === 'Sorcerer' && c.subclassName === 'Draconic Bloodline')) options.push(formula('Draconic Resilience', 13, ['dex']));
      if (race?.base) options.push(formula(race.name, race.base, race.abilities));
      const hideBase = typeof FeatRules !== 'undefined' ? FeatRules.sheetEffects(this.lv('feats', [])).unarmoredBase : 0;
      if (hideBase) options.push(formula('Dragon Hide', hideBase, ['dex']));
      const ud = this.lv('subclassUnarmoredDefense', null);
      if (ud?.abilities?.length) options.push(formula('Unarmored Defense', 10, ud.abilities, 'Base'));
      return options.reduce((best, o) => (o.ac > best.ac ? o : best));
    };

    let ac, parts, subtitle;
    const armorCounts = bodyArmor && !race?.noArmor;
    if (armorCounts) {
      const armorBase = (parseInt(bodyArmor.ac) || 10) + (bodyArmor.armorBonus || 0);
      const tc = (bodyArmor.typeCode || '').toUpperCase();
      parts = [{ label: bodyArmor.name || 'Armor', value: armorBase, signed: false, note: 'base AC' }];
      if (tc === 'HA') {
        ac = armorBase;
        subtitle = 'Heavy armor (no Dex)';
      } else if (tc === 'MA') {
        // Medium Armor Master lifts the limit to +3.
        const dexCap = typeof FeatRules !== 'undefined' ? FeatRules.sheetEffects(this.lv('feats', [])).mediumDexCap : 2;
        const capped = Math.min(dex, dexCap);
        ac = armorBase + capped;
        parts.push({ label: 'Dexterity modifier', value: capped, note: dex > dexCap ? `capped at +${dexCap} (medium armor)` : null });
        subtitle = `Medium armor (Dex max +${dexCap})`;
      } else {
        ac = armorBase + dex;
        parts.push({ label: 'Dexterity modifier', value: dex });
        subtitle = 'Light armor';
      }
      // A natural armor used instead when the armor would give less (Lizardfolk, Loxodon).
      if (race?.overArmor) {
        const nat = formula(race.name, race.base, race.abilities);
        if (nat.ac > ac) { ({ ac, parts } = nat); subtitle = `${race.name} (better than ${bodyArmor.name || 'the armor'})`; }
      }
    } else {
      const best = unarmored();
      ({ ac, parts } = best);
      subtitle = bodyArmor ? `${best.name} (armor gives no benefit)` : best.name;
    }

    if (shield) {
      const sAc = (parseInt(shield.ac) || 2) + (shield.armorBonus || 0);
      ac += sAc;
      parts.push({ label: shield.name || 'Shield', value: sAc });
    }
    // Defense, a Fighting Style: +1 while wearing armor.
    if (armorCounts && this._hasFightingStyle('Defense')) {
      ac += 1;
      parts.push({ label: 'Defense', value: 1, note: 'Fighting Style, while wearing armor' });
    }
    if (race?.bonus) {
      ac += race.bonus;
      parts.push({ label: race.name, value: race.bonus, note: 'race' });
    }
    // Soul of the Forge (Forge Domain 6th level): +1 while wearing heavy armor.
    if (armorCounts && String(bodyArmor.typeCode || '').toUpperCase() === 'HA'
      && classes.some(c => c.className === 'Cleric' && c.subclassName === 'Forge Domain' && c.level >= 6)) {
      ac += 1;
      parts.push({ label: 'Soul of the Forge', value: 1, note: 'while wearing heavy armor' });
    }
    return { ac, parts, subtitle, worn: !!(bodyArmor || shield) };
  },

  // Toggle whether armor, a shield or a weapon is equipped. Only one body armor and one
  // shield can be equipped at a time; equipping a second unequips the first.
  // ---- HANDS ----
  // A weapon takes one hand, or both if it's two-handed; a shield takes one. Two hands in all.
  _isTwoHandedWeapon(item) { return item?.category === 'weapon' && !!this._weaponProfile(item.name)?.twoHanded; },
  // A pair of one-handed weapons from one stack (two daggers) can be held, one in each hand.
  _canHoldPair(item) { return item?.category === 'weapon' && !this._isTwoHandedWeapon(item) && (parseInt(item.qty) || 1) >= 2; },
  _handsFor(item) {
    if (!item?.equipped || item.isCoin) return 0;
    if (this._isShield(item)) return 1;
    if (item.category !== 'weapon') return 0;
    return this._isTwoHandedWeapon(item) ? 2 : Math.min(2, item.equippedQty || 1);
  },
  // The weapons in hand, one for each (a pair of daggers is two), as inventory items.
  _heldWeapons() {
    return (this.lv('inventory', []) || [])
      .filter(i => i.equipped && i.category === 'weapon' && !i.isCoin)
      .flatMap(i => Array(this._isTwoHandedWeapon(i) ? 1 : Math.min(2, i.equippedQty || 1)).fill(i));
  },
  _sameWeapon(item, name) { return String(item?.name || '').trim().toLowerCase() === String(name || '').trim().toLowerCase(); },
  // Whether a weapon can be held in both hands: nothing else in them. With nothing marked equipped,
  // the sheet takes it the weapon is held as its attack says.
  _bothHandsFree(name) {
    const held = this._heldWeapons();
    if (this._shieldEquipped()) return false;
    return !held.length || held.every(i => this._sameWeapon(i, name)) && held.length === 1;
  },
  // Whether this weapon is the only one in hand (or nothing is marked equipped, so it's taken to be).
  _onlyWeaponInHand(name) {
    const held = this._heldWeapons();
    return !held.length || (held.length === 1 && this._sameWeapon(held[0], name));
  },
  // A weapon in each hand, both melee and light (any one-handed melee ones with Dual Wielder), and
  // this one of them: it can make the off-hand attack, a bonus action.
  _canOffhand(name) {
    const held = this._heldWeapons();
    if (held.length !== 2 || !held.some(i => this._sameWeapon(i, name))) return false;
    const dual = this._hasFeat('Dual Wielder');
    return held.every(i => { const w = this._weaponProfile(i.name); return w && !w.ranged && !w.twoHanded && (w.light || dual); });
  },
  _hasFeat(name) { return (this.lv('feats', []) || []).some(f => this._featName(f) === name); },
  // Whether an attack row's weapon is held in two hands: a two-handed one, or a versatile one held so.
  _wieldedTwoHanded(tr, name) {
    const w = this._weaponProfile(name);
    if (!w || w.ranged) return false;
    if (w.twoHanded) return this._onlyWeaponInHand(name) && !this._shieldEquipped();
    return tr.dataset.twoHanded === '1' && !!this._versatileDice(name) && this._bothHandsFree(name);
  },

  // Equipping. Body armor and shields: one of each. Weapons and the shield share two hands: what
  // doesn't fit is put away (weapons before the shield, the one taken up longest ago first), and a
  // note says so. A stack of two one-handed weapons goes from one in hand, to both, to none.
  toggleEquipArmor(itemId) {
    const inv = this.lv('inventory', []);
    const item = inv.find(i => i.itemId === itemId);
    if (!item) return;
    const isWeapon = item.category === 'weapon';
    const shield = this._isShield(item);
    const step = !item.equipped ? 1 : (this._canHoldPair(item) && (item.equippedQty || 1) === 1 ? 2 : 0);
    // A cursed item that holds you can't be taken off, nor pushed off by another (armor for armor, or
    // hands that are full), until the curse is broken.
    const handsNeeded = step === 0 ? 0 : this._handsFor({ ...item, equipped: true });
    const stuck = step === 0 ? (this._curseHolds(item) ? item : null)
      : inv.find(i => i !== item && i.equipped && this._curseHolds(i) && (
        (item.category === 'armor' && i.category === 'armor' && this._isShield(i) === this._isShield(item))
        || (handsNeeded && this._handsFor(i) > 0 && inv.filter(o => o !== item).reduce((s, o) => s + this._handsFor(o), 0) + handsNeeded > 2)));
    if (stuck) { this._askCurse(stuck, stuck === item ? 'take it off' : 'put it away', () => this.toggleEquipArmor(itemId)); return; }
    const away = [];
    if (step === 0) {
      item.equipped = false;
      delete item.equippedQty;
    } else {
      if (item.category === 'armor') {
        inv.forEach(i => {
          if (i.itemId === itemId) return;
          if (i.category === 'armor' && this._isShield(i) === shield && i.equipped) { i.equipped = false; if (shield) away.push(i.name); }
        });
      }
      if (isWeapon || shield) {
        const need = shield ? 1 : this._isTwoHandedWeapon(item) ? 2 : step;
        const others = inv.filter(i => i !== item && this._handsFor(i) > 0)
          .sort((a, b) => (this._isShield(a) - this._isShield(b)) || ((a.equippedAt || 0) - (b.equippedAt || 0)));
        let used = others.reduce((s, i) => s + this._handsFor(i), 0);
        for (const o of others) {
          if (used + need <= 2) break;
          // A pair gives up one of its two, if that's room enough.
          if ((o.equippedQty || 1) === 2 && used + need - 1 <= 2) { o.equippedQty = 1; used -= 1; away.push(`one ${o.name}`); continue; }
          used -= this._handsFor(o);
          o.equipped = false;
          delete o.equippedQty;
          away.push(o.name);
        }
      }
      item.equipped = true;
      item.equippedAt = Date.now();
      if (step === 2) item.equippedQty = 2; else delete item.equippedQty;
    }
    this.sv('inventory', inv);
    this.renderInventory();
    this.recalcAll();
    if (away.length && (isWeapon || shield)) {
      const what = step === 2 ? `Two ${item.name}s take both hands` : this._isTwoHandedWeapon(item) ? `The ${item.name} takes both hands` : `The ${item.name} takes a hand`;
      this._toastMsg(`${what}: ${away.join(' and ')} put away.`);
    }
  },

  // ---- BIND SIMPLE FIELDS ----
  bindSimpleFields() {
    this.qsa('[data-save]').forEach(el => {
      const key = el.dataset.save;
      if (el.type === 'checkbox') el.checked = this.lv(key, false);
      else el.value = this.lv(key, '');
      const handler = () => {
        if (el.type === 'number' && el.value !== '') {
          const n = Number(el.value);
          if (el.min !== '' && n < Number(el.min)) el.value = el.min;
          if (el.max !== '' && n > Number(el.max)) el.value = el.max;
          if (key === 'hpCurrent') {
            const max = this.hpMaxNow();
            if (max > 0 && Number(el.value) > max) el.value = max;
          }
        }
        // AC shows base + active item bonus; persist only the base so bonuses
        // aren't double-counted on the next recalc/reload.
        if (key === 'armorClass') {
          const shown = parseInt(el.value) || 0;
          const itemBonus = parseInt(el.dataset.acItemBonus) || 0;
          this.sv('armorClass', Math.max(0, shown - itemBonus));
          this._baseAC = Math.max(0, shown - itemBonus);
          return;
        }
        this.sv(key, el.type === 'checkbox' ? el.checked : el.value);
        if (this.ABILITIES.includes(key) || key === 'charLevel' || key === 'spellcastingAbility') this.recalcAll();
        if (key === 'charLevel') this.updateSubclassAccess();
        if (key === 'spellPreparedMax') this._updatePreparedCount();
        if (key === 'charSubclass' || key.startsWith('mcSubclass_')) { const cls = this.lv('charClass', ''); if (cls) this.displayClassFeatures(cls); }
        if (key === 'charName') {
          const titleEl = this.$('topbar-title');
          if (titleEl) titleEl.textContent = el.value || 'Character Sheet';
        }
      };
      el.addEventListener('change', handler);
      el.addEventListener('input', handler);
    });

    // XP change -> detect level difference and open level-up
    const xpEl = this.$('charXP');
    if (xpEl) {
      let xpSnapshot = parseInt(xpEl.value) || 0;
      xpEl.addEventListener('focus', () => {
        xpSnapshot = parseInt(xpEl.value) || 0;
      });
      // Typing previews the new XP on the bar: Enter applies it, Escape puts the old number back.
      xpEl.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); xpEl.blur(); }
        if (e.key === 'Escape') {
          xpEl.value = xpSnapshot;
          this.sv('charXP', xpSnapshot);
          window.FX?.xpPreview?.();
          xpEl.blur();
        }
      });
      xpEl.addEventListener('change', () => {
        // Less than the character's level needs goes back up to it.
        this.syncXPToLevel({ redraw: false });
        const xp = parseInt(xpEl.value) || 0;
        const xpLevel = this.levelForXP(xp);
        const currentLevel = this.totalLevel();
        // The bar fills first; reaching a level opens the level-up once it has burst.
        const wait = window.FX?.xpCommit?.() || 0;
        if (xpLevel > currentLevel && xpLevel <= 20) {
          const before = xpSnapshot;
          // The level XP gives goes to the class being levelled (the main one, or the last levelled).
          // One at a time: a second level XP reached opens once the first is confirmed.
          const open = () => {
            LevelUp._xpBeforeLevelUp = before;
            LevelUp.open({ levels: 1 });
          };
          if (wait) setTimeout(open, wait); else open();
        } else {
          xpSnapshot = xp;
        }
      });

      // Add XP: the + by the number opens a card for what was earned, which goes on top of what's
      // there. The bar previews it as it's typed; Enter (or Add) applies it like typing the total.
      const addBtn = this.$('btn-xp-add');
      const pop = this.$('xp-add-pop');
      const amount = this.$('xp-add-amount');
      const note = this.$('xp-add-note');
      if (addBtn && pop && amount && note) {
        const fmt = n => n.toLocaleString('en-US');
        const current = () => parseInt(xpEl.value) || 0;
        const earned = () => Math.max(0, parseInt(amount.value) || 0);
        const describe = () => {
          const from = current(), n = earned(), to = from + n;
          const reaches = this.levelForXP(to) > this.totalLevel() ? this.levelForXP(to) : 0;
          note.textContent = n ? `${fmt(from)} → ${fmt(to)} XP${reaches ? ` · Level ${reaches}!` : ''}` : `Goes on top of your ${fmt(from)} XP.`;
          note.classList.toggle('is-level', !!reaches);
          window.FX?.xpPreview?.(to);
        };
        const close = ({ focus = false } = {}) => {
          if (pop.hidden) return;
          pop.hidden = true;
          addBtn.setAttribute('aria-expanded', 'false');
          amount.value = '';
          window.FX?.xpPreview?.(current());
          if (focus) addBtn.focus();
        };
        const openPop = () => {
          pop.hidden = false;
          addBtn.setAttribute('aria-expanded', 'true');
          // Under the button, kept inside the row and on screen.
          const host = pop.offsetParent || pop.parentElement;
          let left = Math.max(0, Math.min(addBtn.offsetLeft, host.clientWidth - pop.offsetWidth));
          pop.style.left = `${left}px`;
          const box = pop.getBoundingClientRect();
          const over = box.right - (document.documentElement.clientWidth - 8);
          if (over > 0) left -= Math.min(over, box.left - 8);
          pop.style.left = `${left}px`;
          describe();
          amount.focus();
        };
        const add = () => {
          const n = earned();
          if (!n) { amount.focus(); return; }
          const from = current();
          close();
          xpSnapshot = from;
          xpEl.value = from + n;
          this.sv('charXP', from + n);
          xpEl.dispatchEvent(new Event('change', { bubbles: true }));
        };
        addBtn.addEventListener('click', () => (pop.hidden ? openPop() : close()));
        amount.addEventListener('input', describe);
        amount.addEventListener('keydown', e => {
          if (e.key === 'Enter') { e.preventDefault(); add(); }
          if (e.key === 'Escape') { e.preventDefault(); close({ focus: true }); }
        });
        this.$('xp-add-go')?.addEventListener('click', add);
        // A press anywhere else closes it. (The sheet is rebuilt for each character; the page's
        // listener is added once and closes whichever card is current.)
        this._closeXpAdd = close;
        if (!this._xpAddWired) {
          this._xpAddWired = true;
          document.addEventListener('pointerdown', e => {
            const p = this.$('xp-add-pop');
            if (p && !p.hidden && !p.contains(e.target) && !this.$('btn-xp-add')?.contains(e.target)) this._closeXpAdd?.();
          });
        }
      }
    }
  },

  // ---- ATTACKS ----
  buildAttacks() {
    this._registerVariantItems();
    // A rebuild (after a feat changes, say) replaces the rows. Adding to them doubled the table,
    // and the next save kept the copies.
    this.$('attacks-body')?.replaceChildren();
    const saved = this.lv('attacks', []);
    saved.forEach(a => this.addAttackRow(a));
    this._fitAttackTypeCol();
    this._initAttackDragDrop();
    this._initAttackAbilityMenu();
    this._initAttackFeatTips();
    this._refreshFeatTip?.();
    CastRolls.renderExtras();
  },

  // An attack's ability menu names each ability in full, with its modifier as it is now.
  _initAttackAbilityMenu() {
    const tbody = this.$('attacks-body');
    if (!tbody || tbody._abilityMenuInited) return;
    tbody._abilityMenuInited = true;
    tbody.addEventListener('comboopen', e => {
      if (!e.target.matches('.atk-ability')) return;
      [...e.target.options].forEach(o => {
        const m = this.getEffectiveMod(o.value);
        o.dataset.label = this.ABILITY_NAMES[o.value] || o.textContent;
        o.dataset.note = `${m < 0 ? '−' : '+'}${Math.abs(m)}`;
      });
    });
  },

  _initAttackDragDrop() {
    const tbody = this.$('attacks-body');
    if (!tbody || tbody._dragInited) return;
    tbody._dragInited = true;
    let dragRow = null;

    tbody.addEventListener('dragstart', e => {
      const tr = e.target.closest('tr');
      if (!tr || !tbody.contains(tr)) return;
      dragRow = tr;
      tr.classList.add('atk-dragging');
      e.dataTransfer.effectAllowed = 'move';
    });

    tbody.addEventListener('dragend', e => {
      if (dragRow) dragRow.classList.remove('atk-dragging');
      tbody.querySelectorAll('tr').forEach(r => r.classList.remove('atk-drag-over'));
      dragRow = null;
    });

    tbody.addEventListener('dragover', e => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const tr = e.target.closest('tr');
      if (!tr || tr === dragRow || !tbody.contains(tr)) return;
      tbody.querySelectorAll('tr').forEach(r => r.classList.remove('atk-drag-over'));
      tr.classList.add('atk-drag-over');
    });

    tbody.addEventListener('dragleave', e => {
      const tr = e.target.closest('tr');
      if (tr) tr.classList.remove('atk-drag-over');
    });

    tbody.addEventListener('drop', e => {
      e.preventDefault();
      const tr = e.target.closest('tr');
      if (!tr || !dragRow || tr === dragRow || !tbody.contains(tr)) return;
      // Determine if we should insert before or after
      const rect = tr.getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      if (e.clientY < midY) {
        tbody.insertBefore(dragRow, tr);
      } else {
        tbody.insertBefore(dragRow, tr.nextSibling);
      }
      tbody.querySelectorAll('tr').forEach(r => r.classList.remove('atk-drag-over'));
      this.saveAttacks();
    });
  },

  addAttackRow(data = {}) {
    const tbody = this.$('attacks-body');
    if (!tbody) return;
    const id = this.attackId++;
    const tr = document.createElement('tr');
    tr.dataset.id = id;
    if (data.isSpell) tr.dataset.isSpell = '1';
    if (data.twoHanded) tr.dataset.twoHanded = '1';
    if (data.sneak && !(data.featToggles || []).includes('sneak')) data = { ...data, featToggles: [...(data.featToggles || []), 'sneak'] };
    if (data.riderOff?.length) tr.dataset.ridersOff = data.riderOff.join('|');
    if (data.ammo) tr.dataset.ammo = data.ammo;
    if (data.shots != null) tr.dataset.shots = data.shots;

    const abilities = ['str','dex','con','int','wis','cha'];
    const savedAb = data.ability || 'str';
    const abilityOpts = abilities.map(a =>
      `<option value="${a}"${savedAb === a ? ' selected' : ''}>${a.toUpperCase()}</option>`
    ).join('');

    tr.innerHTML = `
      <td class="atk-drag-cell"><span class="atk-drag-handle" title="Drag to reorder">⠿</span></td>
      <td><input type="text" class="atk-name" maxlength="60" placeholder="${data.isSpell ? 'Spell' : 'Choose a weapon'}" value="${data.name || ''}" data-combo="${data.isSpell ? 'attack-spell-list' : 'attack-list'}" data-combo-pick readonly title="${data.isSpell ? 'Remove this spell from your attacks' : 'Change the weapon, or remove this attack'}"></td>
      <td class="atk-mods-cell"></td>
      <td class="atk-ability-cell"><select class="atk-ability" data-combo-select aria-label="Ability for this attack">${abilityOpts}</select></td>
      <td class="atk-prof-cell"><span class="skill-state-toggle atk-prof-cb" data-state="${data.prof ? '1' : '0'}" title="Add proficiency bonus to attack roll"></span></td>
      <td class="atk-bonus-cell"><button class="atk-bonus-btn" title="Click to roll attack">+0</button></td>
      <td class="atk-dice-cell">
        <button class="atk-dice-btn" title="Click to roll damage · Double-click to edit dice">—</button>
        <input type="text" class="atk-dice-edit" placeholder="1d8" value="${data.damageDice || ''}" style="display:none">
      </td>
      <td><input type="text" class="atk-type" placeholder="Slashing" value="${data.damageType || ''}"></td>`;
    tbody.appendChild(tr);

    // Drag handle — only allow drag when grabbing the handle
    const handle = tr.querySelector('.atk-drag-handle');
    handle.addEventListener('mousedown', () => { tr.draggable = true; });
    tr.addEventListener('dragend', () => { tr.draggable = false; });

    const nameInput    = tr.querySelector('.atk-name');
    const abilitySelect= tr.querySelector('.atk-ability');
    const profCb       = tr.querySelector('.atk-prof-cb');
    const bonusBtn     = tr.querySelector('.atk-bonus-btn');
    const diceBtn      = tr.querySelector('.atk-dice-btn');
    const diceEdit     = tr.querySelector('.atk-dice-edit');

    // The old "source variant" picker was removed from the markup; keep these
    // references declared and null-safe so restoring saved attacks never throws
    // (strict mode would otherwise ReferenceError on the undeclared identifiers).
    const srcBtn = tr.querySelector('.atk-src-btn');
    let variants = [], variantIdx = 0;
    const updateSrcBtn = () => {
      if (!srcBtn) return;
      const v = variants[variantIdx];
      srcBtn.textContent = v?._src || '';
      srcBtn.dataset.src = v?._src || '';
    };

    const DMG_NAMES = { S:'Slashing', P:'Piercing', B:'Bludgeoning', N:'Necrotic', R:'Radiant', F:'Fire', C:'Cold', L:'Lightning', T:'Thunder', O:'Force', A:'Acid', Y:'Psychic', I:'Poison' };

    const rowSpell = () => (tr.dataset.isSpell === '1'
      ? DndData.spells?.find(s => s.name.toLowerCase() === nameInput.value.trim().toLowerCase())
      : null);

    // Where the damage comes from, a line each: { label, dice, flat, note, type, kind }. The weapon's
    // dice, Sneak Attack and the flat bonuses are the main roll ('main'); a weapon's extra damage
    // ('extra') and a spell on the hit, like Hunter's Mark ('rider'), are rolled beside it.
    const damageSources = () => {
      const out = [];
      const spell = rowSpell();
      const name = nameInput.value;
      const isSpell = tr.dataset.isSpell === '1';
      const scaled = spell ? this._spellRowDamage(spell, diceEdit.value.trim()) : null;
      if (scaled) {
        const w = this._splitDiceFlat(scaled.expr);
        out.push({ label: spell.name, dice: w.ok ? w.dice : scaled.expr, kind: 'main' });
        if (w.ok && w.flat) out.push({ label: 'Its bonus', flat: w.flat, kind: 'main' });
      } else {
        const big = !isSpell && tr.dataset.twoHanded === '1' && this._bothHandsFree(name) ? this._versatileDice(name) : '';
        const raw = big || diceEdit.value.trim();
        if (!raw) return out;
        const written = this._splitDiceFlat(raw);
        out.push({ label: big ? `${name} (two hands)` : (name || (isSpell ? 'Spell' : 'Weapon')), dice: written.ok ? written.dice : raw, kind: 'main' });
        if (written.ok && written.flat) out.push({ label: isSpell ? 'Its bonus' : 'The weapon\'s own bonus', flat: written.flat, kind: 'main' });
        if (!isSpell) {
          // A feat switched on for this attack, like Great Weapon Master's +10, adds to the damage. The
          // off-hand attack adds no ability modifier (unless it's negative), but for Two-Weapon Fighting.
          const switched = this._attackFeats(tr).on;
          const abMod = this.getEffectiveMod(abilitySelect.value);
          const noMod = switched.some(f => f.offhand) && !this._hasFightingStyle('Two-Weapon Fighting');
          const modDamage = noMod ? Math.min(0, abMod) : abMod;
          if (modDamage || noMod) out.push({ label: `${this.ABILITY_NAMES[abilitySelect.value] || abilitySelect.value} modifier`, flat: modDamage, kind: 'main', note: noMod ? 'Off-hand: no modifier, unless it\'s negative' : '' });
          const magic = this._weaponMagicBonus(name);
          if (magic) out.push({ label: 'Magic weapon', flat: magic, kind: 'main' });
          const bow = this._bowDamageBonus(name);
          if (bow) out.push({ label: 'An item for bows', flat: bow, kind: 'main' });
          switched.forEach(f => { if (f.damage) out.push({ label: f.feat, flat: f.damage, kind: 'main' }); });
          const sneakDice = switched.some(f => f.sneak) ? CastRolls._sneakDice() : '';
          const duel = this._duelingBonus(tr, name);
          if (duel) out.push({ label: 'Dueling', flat: duel, kind: 'main', note: 'One weapon, in one hand' });
          if (sneakDice) out.push({ label: 'Sneak Attack', dice: sneakDice, kind: 'main', note: 'Once a turn' });
          // A class feature's dice: of the weapon's type in the main roll, or of their own type beside it.
          switched.filter(f => f.dice).forEach(f => out.push({ label: f.feat, dice: f.dice, kind: f.type ? 'extra' : 'main', type: f.type || '', note: f.once }));
          // Damage a feature adds to every melee weapon hit, with no switch (Improved Divine Smite).
          if (this._weaponFacts(name)?.melee) this._classFx().meleeDamage.forEach(m => out.push({ label: m.name, dice: m.dice, type: m.type, kind: 'extra', note: 'Every hit with a melee weapon' }));
        }
      }
      if (!isSpell) this._extraDamageParts(name).forEach(p => out.push({ label: this._damageTypeLabel(p.type) || 'More damage', dice: p.dice || '', flat: parseInt(p.flat) || 0, type: p.type, kind: 'extra', note: 'The weapon\'s extra damage' }));
      // Loaded ammunition: its magic bonus, its damage, and against its kind of creature, more.
      const ammo = isSpell ? null : this._loadedAmmo(tr);
      if (ammo) {
        const a = ammo.ammo;
        if (a.bonus) out.push({ label: `${ammo.name}`, flat: a.bonus, kind: 'main', note: 'Its magic bonus' });
        (a.damage || []).filter(p => p.dice || parseInt(p.flat)).forEach(p => out.push({ label: ammo.name, dice: p.dice || '', flat: parseInt(p.flat) || 0, type: p.type || '', kind: 'extra', note: 'The ammunition\'s damage' }));
        if (a.slay?.type) {
          const dice = a.slay.how === 'dice' ? a.slay.dice : out[0]?.dice;
          if (dice) out.push({ label: `Against ${this._slayPlural(a.slay.type)}`, dice, type: (tr.querySelector('.atk-type')?.value || '').trim().toLowerCase(), kind: 'cond', slayType: a.slay.type, note: `${ammo.name}: only against ${this._slayPlural(a.slay.type)}, not in the total` });
        }
      }
      const weaponType = (tr.querySelector('.atk-type')?.value || '').trim().toLowerCase();
      this._ridersFor(tr).filter(r => r.on).forEach(r => out.push({ label: r.name, dice: r.dice.join('+'), type: r.type || weaponType, kind: 'rider', once: r.once, note: r.once ? 'This hit only' : 'While you concentrate' }));
      return out;
    };

    // What the damage button rolls: the main roll (the extra damage is rolled beside it).
    const damageExpr = () => {
      const main = damageSources().filter(s => s.kind === 'main');
      if (!main.length) return '';
      const dice = main.map(s => s.dice).filter(Boolean).join('+');
      const flat = main.reduce((sum, s) => sum + (s.flat || 0), 0);
      return dice ? dice + CastRolls._signed(flat) : String(flat);
    };

    // ---- refreshRow: recalculate bonus and damage display ----
    const refreshRow = () => {
      const prof  = this._totalProfBonus();
      const ab    = abilitySelect.value;
      const mod   = this.getEffectiveMod(ab);
      const isSpellRow = tr.dataset.isSpell === '1';
      const abName = this.ABILITY_NAMES[ab] || ab;
      const tipParts = [{ label: `${abName} modifier`, value: mod }];
      if (profCb.dataset.state === '1') tipParts.push({ label: 'Proficiency bonus', value: prof });
      let bonus = mod + (profCb.dataset.state === '1' ? prof : 0);
      // Magic weapon bonus (e.g. a +1 longbow) — applies to a matching custom weapon.
      const wpnBonus = isSpellRow ? 0 : this._weaponMagicBonus(nameInput.value);
      if (wpnBonus) { bonus += wpnBonus; tipParts.push({ label: 'Magic weapon', value: wpnBonus, note: 'item bonus' }); }
      // A feat switched on for this attack, like Sharpshooter's −5 to hit.
      const feats = this._attackFeats(tr);
      feats.on.forEach(f => { if (f.toHit) { bonus += f.toHit; tipParts.push({ label: f.feat, value: f.toHit, note: `+${f.damage} damage` }); } });
      const loaded = isSpellRow ? null : this._loadedAmmo(tr, { live: true });
      if (loaded?.ammo?.bonus) { bonus += loaded.ammo.bonus; tipParts.push({ label: loaded.name, value: loaded.ammo.bonus, note: 'magic ammunition' }); }
      this._drawAttackMods(tr, feats, this._ridersFor(tr), isSpellRow ? [] : this._ammoFor(tr));
      // A weapon with a range shows it; Archery adds +2 to attacks with ranged weapons.
      const weapon = isSpellRow ? null : this._weaponProfile(nameInput.value);
      const extras = isSpellRow ? [] : this._extraDamageParts(nameInput.value);
      this._drawAttackSub(nameInput, weapon, '', extras);
      if (weapon?.ranged && this._hasFightingStyle('Archery')) { bonus += 2; tipParts.push({ label: 'Archery', value: 2, note: 'Fighting Style: ranged weapons' }); }
      if (isSpellRow) {
        const inv = this.lv('inventory', []) || [];
        const allItems = (typeof DndData !== 'undefined' && (DndData.allItems || DndData.items)) || [];
        inv.filter(i => i.attuned).forEach(i => {
          let atk = i.bonusSpellAttack || 0;
          if (!atk) {
            const src = allItems.find(x => x.name === i.name);
            if (src) atk = src._bonusSpellAttack || 0;
          }
          if (atk) { bonus += atk; tipParts.push({ label: i.name, value: atk, note: 'attuned item' }); }
        });
      }
      // A spell that swings a weapon rolls that weapon, which the cast asks for.
      const swings = isSpellRow && isWeaponSpell({ name: nameInput.value.trim() });
      tr.classList.toggle('atk-weapon-spell', swings);
      if (swings) {
        bonusBtn.textContent = '—';
        diceBtn.textContent = 'Wpn';
        diceBtn.dataset.expr = '';
        delete diceBtn._calcBreakdown; diceBtn.removeAttribute('data-has-calc');
        bonusBtn.title = diceBtn.title = 'Uses your weapon. Click to cast this spell.';
        return;
      }
      // A spell with no attack roll has nothing for this button to roll.
      const spellHere = rowSpell();
      const noAttack = !!spellHere && !spellHere.spellAttack?.length;
      bonusBtn.classList.toggle('is-dc', noAttack && !!spellHere.savingThrow?.length);
      tr.classList.toggle('atk-no-attack', noAttack);
      if (noAttack) {
        const saves = spellHere.savingThrow?.length;
        const dc = saves ? CastRolls.spellStats(SpellPopup._saved(spellHere), spellHere).dc : 0;
        // "DC" sits small above the number, so the number fits the pill.
        if (saves) bonusBtn.innerHTML = `<span class="atk-dc-tag">DC </span>${dc}`;
        else bonusBtn.textContent = '—';
        bonusBtn.title = (saves ? `Targets make a ${CastRolls._title(spellHere.savingThrow[0])} save. ` : 'This spell has no attack roll. ') + 'Click to cast it.';
        delete bonusBtn._calcBreakdown; bonusBtn.removeAttribute("data-has-calc");
      } else {
      bonusBtn.textContent = this.fmtMod(bonus);
      this._setCalcTip(bonusBtn, {
        title: `${nameInput.value || (isSpellRow ? 'Spell' : 'Attack')} — To Hit`,
        subtitle: isSpellRow ? 'Spell attack bonus' : 'Attack bonus',
        parts: tipParts,
        total: bonus,
        totalFormatted: this.fmtMod(bonus),
        footer: weapon?.range ? `${weapon.thrown && !weapon.ranged ? 'Thrown, range' : 'Range'} ${weapon.range.normal} ft${weapon.range.long > weapon.range.normal ? `; out to ${weapon.range.long} ft, the attack has disadvantage` : ''}.` : undefined,
      });
      }

      // The damage type names the row's icon.
      tr.dataset.dmg = (tr.querySelector('.atk-type')?.value || '').trim().toLowerCase().split(/\s+/)[0] || '';

      // A versatile weapon can be held in two hands, unless a shield is in the way.
      const handsBtn = tr.querySelector('.atk-hands');
      if (handsBtn) {
        const big = this._versatileDice(nameInput.value);
        // Both hands have to be free: no shield, and no other weapon in hand.
        const can = !!big && this._bothHandsFree(nameInput.value);
        handsBtn.hidden = !can;
        const two = tr.dataset.twoHanded === '1';
        handsBtn.textContent = two ? '2H' : '1H';
        handsBtn.setAttribute('aria-pressed', two ? 'true' : 'false');
        handsBtn.title = two ? `Held in two hands, for ${big}. Click for one hand.` : `Held in one hand. Click for two hands and ${big}.`;
        tr.classList.toggle('atk-has-hands', can);
      }

      const expr = damageExpr();
      diceBtn.dataset.expr = expr;
      const sources = expr ? damageSources() : [];
      const critReady = tr.dataset.crit === '1' && !!expr;
      tr.classList.toggle('atk-crit-ready', critReady);
      const span = this._damageRange(sources, critReady);
      const spanText = span.min === span.max ? String(span.min) : `${span.min}–${span.max}`;
      if (expr) diceBtn.innerHTML = `${critReady ? '<span class="atk-crit-tag">Crit</span>' : ''}<span class="atk-dmg-span">${spanText}</span>`;
      else diceBtn.textContent = '—';
      const level = rowSpell() && this.lv('spellLastCast', {})[nameInput.value.trim().toLowerCase()];
      const dueling = !isSpellRow && this._duelingBonus(tr, nameInput.value) ? 'Includes +2 from Dueling (one weapon, in one hand). ' : '';
      const gwf = !isSpellRow && this._hasFightingStyle('Great Weapon Fighting') && this._wieldedTwoHanded(tr, nameInput.value) ? 'Great Weapon Fighting: a 1 or 2 on a damage die is rolled again. ' : '';
      const offhandOn = !isSpellRow && this._attackFeats(tr).on.some(f => f.offhand);
      const offNote = offhandOn ? (this._hasFightingStyle('Two-Weapon Fighting') ? 'Off-hand attack: Two-Weapon Fighting keeps your ability modifier on the damage. ' : 'Off-hand attack: no ability modifier on the damage. ') : '';
      const sneakDice = !isSpellRow && this._attackFeats(tr).on.some(f => f.sneak) ? CastRolls._sneakDice() : '';
      const sneakNote = sneakDice ? `Includes Sneak Attack's ${sneakDice}: once per turn, when you have advantage on the attack or an ally is next to the target. ` : '';
      const featureNote = isSpellRow ? '' : this._attackFeats(tr).on.filter(f => f.classFeature && (f.dice || f.damage)).map(f => `Includes ${f.dice ? `${f.dice}${f.type ? ` ${f.type}` : ''}` : this.fmtMod(f.damage)} from ${f.feat}. `).join('');
      const extraNote = extras.length ? `Also on every hit: ${extras.map(p => this._damagePartText(p)).join(', ')}. ` : '';
      const loadedNow = isSpellRow ? null : this._loadedAmmo(tr);
      const magicNote = !isSpellRow && (this._isMagicalWeapon(nameInput.value) || loadedNow?.ammo?.magical) ? 'Magical damage. ' : '';
      const ammoNote = !loadedNow ? '' : loadedNow.qty > 0 ? `Loaded with ${loadedNow.name} (${loadedNow.qty} left): each attack uses one. ` : `Includes your last ${loadedNow.name}, fired with the attack. `;
      const notes = (level && level > rowSpell().level ? `As last cast, at level ${level}. ` : '') + dueling + gwf + offNote + sneakNote + featureNote + extraNote + ammoNote + magicNote;
      if (!expr) {
        delete diceBtn._calcBreakdown; diceBtn.removeAttribute('data-has-calc');
        diceBtn.title = 'Click to roll damage · Double-click to edit dice';
      } else {
        // Hovering shows each source of the damage, and the least and most it can be.
        this._setCalcTip(diceBtn, {
          title: `${nameInput.value || (isSpellRow ? 'Spell' : 'Attack')} — Damage`,
          subtitle: critReady ? 'After your natural 20: a critical hit rolls every die twice.' : 'On a hit, from the least to the most it can be.',
          parts: sources.map(s => ({ label: s.label, formatted: this._damageSourceText(s, critReady), value: 1, note: [s.type && s.kind !== 'main' ? this._damageTypeLabel(s.type) : '', s.note].filter(Boolean).join(' · ') })),
          totalFormatted: spanText,
          footer: `${notes}${critReady ? 'Your next damage roll here is the critical hit. ' : ''}Click to roll · Double-click to change the dice.`,
        });
        diceBtn.setAttribute('aria-label', `Damage ${spanText}${critReady ? ', critical hit' : ''}: roll it`);
      }
    };
    tr._refreshRow = refreshRow;

    // A firearm's shots under its name: click them to reload; Burst Fire spends ten.
    tr.addEventListener('click', e => {
      const act = e.target.closest?.('.atk-sub [data-act]');
      if (act) this._attackSubAction(tr, act.dataset.act);
    });
    tr.addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.atk-sub [data-act]')) { e.preventDefault(); this._attackSubAction(tr, e.target.dataset.act); }
    });

    // ---- bonus button: click to roll attack ----
    const openSwingSpell = (forAttack = false) => {
      if (!tr.classList.contains('atk-weapon-spell') && !(forAttack && tr.classList.contains('atk-no-attack'))) return false;
      const sp = DndData.spells?.find(s => s.name.toLowerCase() === nameInput.value.trim().toLowerCase());
      if (sp) SpellPopup.open(sp);
      return true;
    };
    bonusBtn.addEventListener('click', () => {
      if (openSwingSpell(true)) return;
      // Read when it rolls: taking the weapon in hand first can change the bonus.
      const attack = () => {
        const toHit = parseInt(bonusBtn.textContent) || 0;
        if (!this._spendShot(tr)) return;
        this._spendAmmo(tr);
        this._conditionRollD20(`${nameInput.value || 'Attack'} Attack`, toHit, 'attack', undefined, result => {
          // A natural 20 makes this attack's next damage roll a critical hit; any other roll doesn't.
          if (Dice.manual || !result) return;
          if (result.used === 20) tr.dataset.crit = '1'; else delete tr.dataset.crit;
          refreshRow();
        }, undefined, this._attackFeats(tr).on.filter(f => f.adv).map(f => ({ name: f.feat, adv: true })));
      };
      if (tr.dataset.isSpell !== '1' && this._askToEquip(nameInput.value, attack)) return;
      attack();
    });

    // ---- damage button: click to roll, double-click to edit ----
    diceBtn.addEventListener('click', () => {
      if (openSwingSpell()) return;
      const plain = damageExpr();
      if (!plain) return;
      // After a natural 20 on this attack, every die is rolled twice (the bonuses once).
      const crit = tr.dataset.crit === '1';
      const expr = crit ? CastRolls._doubled(plain) : plain;
      const magical = tr.dataset.isSpell !== '1' && this._isMagicalWeapon(nameInput.value);
      const label = `${nameInput.value || 'Attack'} Damage${crit ? ' — critical hit' : ''}${magical ? ' (magical)' : ''}${tr.dataset.isSpell !== '1' && this._attackFeats(tr).on.some(f => f.sneak) && CastRolls._sneakDice() ? ' (with Sneak Attack)' : ''}`;
      const beside = damageSources().filter(s => s.kind !== 'main');
      const extras = beside.filter(s => s.kind !== 'cond').map(s => ({ dice: s.dice, flat: s.flat || 0, type: s.type, ...(s.kind === 'rider' && { label: `+ ${s.label}${s.type ? ` (${s.type})` : ''}` }) }));
      const ammoNow = tr.dataset.isSpell === '1' ? null : this._loadedAmmo(tr);
      const show = (text, result) => (extras.length ? this._showDamageParts(nameInput.value || 'Attack', text, result, extras, crit) : Dice.showResult(text, result));
      // The roll uses the critical hit up, and a "next hit" spell (a smite) with it.
      setTimeout(() => {
        const spent = beside.find(s => s.once);
        if (spent) { this.sv('combat_riderSpent', this.lv('combat_concSince', 0)); this._refreshAttackRows(); }
        if (crit) { delete tr.dataset.crit; refreshRow(); }
        if (tr._lastShot) { delete tr._lastShot; refreshRow(); }
      });
      // Great Weapon Fighting: a 1 or 2 on a damage die, with a weapon held in two hands, is rolled again.
      const gwf = tr.dataset.isSpell !== '1' && this._hasFightingStyle('Great Weapon Fighting') && this._wieldedTwoHanded(tr, nameInput.value);
      const rollOpts = gwf ? { rerollUpTo: 2 } : {};
      // More than the main roll (a weapon's extra damage, a spell on the hit): a window lists each.
      if ((extras.length || beside.length) && !Dice.manual) {
        this._rollDamageBreakdown({
          name: nameInput.value || 'Attack', label, sources: damageSources(), crit, gwf, magical: magical || !!ammoNow?.ammo?.magical,
          impact: ammoNow ? this._ammoImpact(ammoNow) : '',
          savage: this._attackFeats(tr).on.some(f => f.reroll), weaponType: (tr.querySelector('.atk-type')?.value || '').trim().toLowerCase(),
        });
        return;
      }
      const gwfNote = r => (gwf && r?.rerolled?.length ? ` (Great Weapon Fighting: ${r.rerolled.map(([a, b]) => `${a} → ${b}`).join(', ')})` : '');
      // Savage Attacker: roll the damage twice and keep the better total.
      if (this._attackFeats(tr).on.some(f => f.reroll)) {
        if (Dice.manual) {
          const result = Dice.rollDamageString(expr);
          if (result && result.total !== undefined) show(`${label} (Savage Attacker: roll the damage dice twice and use either total)`, result);
          return;
        }
        const first = Dice.rollDamageString(expr, rollOpts), second = Dice.rollDamageString(expr, rollOpts);
        if (first?.total !== undefined && second?.total !== undefined) {
          const best = second.total > first.total ? second : first;
          show(`${label} — Savage Attacker: ${first.total} or ${second.total}, keeping ${best.total}${gwfNote(best)}`, best);
          return;
        }
      }
      const result = Dice.rollDamageString(expr, rollOpts);
      if (result && result.total !== undefined) show(label + gwfNote(result), result);
    });
    // A feat's switch on this attack: on for this attack until switched off.
    tr.addEventListener('click', e => {
      if (e.target.closest('.atk-mods-btn')) { this._toggleAttackModsPop(tr); return; }
      const text = e.target.closest('.atk-mod-text');
      if (text) { text.previousElementSibling?.click(); return; }
      if (e.target.closest('.atk-rider')) { this._toggleAttackRider(tr, e.target.closest('.atk-rider')); return; }
      if (e.target.closest('.atk-ammo')) { this._toggleAttackAmmo(tr, e.target.closest('.atk-ammo')); return; }
      const chip = e.target.closest('.atk-feat');
      if (!chip) return;
      const chosen = new Set((tr.dataset.feats || '').split(',').filter(Boolean));
      if (chosen.has(chip.dataset.feat)) chosen.delete(chip.dataset.feat); else chosen.add(chip.dataset.feat);
      if (chosen.size) tr.dataset.feats = [...chosen].join(','); else delete tr.dataset.feats;
      refreshRow();
      this.saveAttacks();
      this._refreshFeatTip?.();
    });
    diceBtn.addEventListener('dblclick', () => {
      diceBtn.style.display = 'none';
      diceEdit.style.display = '';
      diceEdit.focus(); diceEdit.select();
    });
    diceEdit.addEventListener('blur', () => {
      diceEdit.style.display = 'none';
      diceBtn.style.display = '';
      refreshRow(); this.saveAttacks();
    });
    diceEdit.addEventListener('keydown', e => {
      if (e.key === 'Enter') diceEdit.blur();
      if (e.key === 'Escape') { diceEdit.style.display = 'none'; diceBtn.style.display = ''; }
    });

    // ---- change listeners ----
    abilitySelect.addEventListener('change', () => { refreshRow(); this.saveAttacks(); });
    profCb.addEventListener('click', () => { profCb.dataset.state = profCb.dataset.state === '1' ? '0' : '1'; refreshRow(); this.saveAttacks(); });
    tr.querySelectorAll('.atk-name, .atk-type').forEach(i => i.addEventListener('input', () => this.saveAttacks()));
    tr.querySelector('.atk-type').addEventListener('input', e => { tr.dataset.dmg = e.target.value.trim().toLowerCase().split(/\s+/)[0] || ''; });

    // ---- fill row from a DndData weapon item ----
    const fillFromItem = (item) => {
      if (!item) return;
      const isFinesse = item.property?.some(p => p === 'F' || (typeof p === 'string' && p.startsWith('F')));
      const isRanged  = item.type?.startsWith?.('R');
      abilitySelect.value = isFinesse ? 'dex' : isRanged ? 'dex' : 'str';
      diceEdit.value = item.dmg1 || '';
      tr.querySelector('.atk-type').value = DMG_NAMES[item.dmgType] || item.dmgType || '';
      refreshRow();
    };

    // ---- name change: auto-fill from DndData ----
    nameInput.addEventListener('focus', () => { tr.dataset.prevName = nameInput.value; });
    nameInput.addEventListener('change', () => {
      const val = nameInput.value.trim().toLowerCase();
      if (val === '✕ delete this entry') { tr.remove(); this.saveAttacks(); this.refreshAttackList(); return; }
      if (!val) return;
      if (tr.dataset.isSpell === '1') { this.saveAttacks(); return; }

      // An attack that isn't in the inventory (a race's claws, say): its name is typed this once.
      if (val.startsWith('✎')) {
        nameInput.value = tr.dataset.prevName || '';
        setTimeout(() => {
          nameInput.readOnly = false;
          nameInput.placeholder = 'Type the attack\'s name';
          nameInput.addEventListener('blur', () => { nameInput.readOnly = true; nameInput.placeholder = 'Choose a weapon'; }, { once: true });
          nameInput.focus();
          nameInput.select();
        }, 0);
        return;
      }


      // A feature's weapon (Psychic Blades): finesse, so the better of Strength and Dexterity.
      const featureWeapon = typeof ClassFeatures !== 'undefined' ? ClassFeatures.weapon(val) : null;
      if (featureWeapon) {
        abilitySelect.value = this.getEffectiveMod('dex') >= this.getEffectiveMod('str') ? 'dex' : 'str';
        diceEdit.value = featureWeapon.dice;
        tr.querySelector('.atk-type').value = featureWeapon.type;
        profCb.dataset.state = '1';
        refreshRow(); this.saveAttacks(); return;
      }
      // Another weapon: its shots start full.
      delete tr.dataset.shots;
      // Everyone is proficient with an unarmed strike; an improvised weapon takes Tavern Brawler.
      if (val === 'unarmed strike') {
        abilitySelect.value = 'str'; diceEdit.value = '';
        tr.querySelector('.atk-type').value = 'Bludgeoning';
        profCb.dataset.state = '1';
        refreshRow(); this.saveAttacks(); return;
      }
      if (val === 'improvised weapon') {
        abilitySelect.value = 'str'; diceEdit.value = '1d4';
        tr.querySelector('.atk-type').value = 'Bludgeoning';
        profCb.dataset.state = this._hasFeat('Tavern Brawler') ? '1' : '0';
        refreshRow(); this.saveAttacks(); return;
      }

      const matches = DndData.loaded
        ? DndData.allItems.filter(i => i.name.toLowerCase() === val && i.weaponCategory)
        : [];
      if (matches.length > 0) {
        fillFromItem(matches[0]);
      } else {
        const invItem = this.lv('inventory', []).find(i => i.name.toLowerCase() === val);
        if (invItem) {
          const own = this._damageParts(invItem)[0] || {};
          diceEdit.value = this._damageAmountText(own);
          tr.querySelector('.atk-type').value = this._damageTypeLabel(own.type);
          const w = this._weaponProfile(invItem.name);
          if (w?.ranged || w?.finesse) abilitySelect.value = 'dex';
          refreshRow();
        }
      }
      // An item with an icon of its own gives it to the row (the player can still pick another);
      // one without takes back the icon the last weapon gave.
      const pickedItem = this.lv('inventory', []).find(i => (i.name || '').toLowerCase() === val);
      if (pickedItem?.icon) { tr.dataset.icon = pickedItem.icon; tr.dataset.iconItem = '1'; }
      else if (tr.dataset.iconItem) { delete tr.dataset.icon; delete tr.dataset.iconItem; }
      // Proficient with it or not, from what the character is proficient with (still a switch).
      const proficient = this._weaponProficiency(nameInput.value);
      if (proficient !== null) profCb.dataset.state = proficient ? '1' : '0';
      // Whatever it is now, the row shows it (a typed name drops the old weapon's range).
      refreshRow();
      this.saveAttacks();
    });

    // ---- restore saved state on load ----
    if (data.isSpell) {
      if (srcBtn) {
        srcBtn.textContent = 'Spell';
        srcBtn.dataset.src = '';
        srcBtn.disabled = true;
      }
      const typeInput = tr.querySelector('.atk-type');
      if (typeInput) typeInput.placeholder = '—';
      // Opens the spell, to read it or cast it.
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'atk-spell-open';
      openBtn.title = 'Read this spell, choose a slot and cast it';
      openBtn.textContent = 'Cast';
      openBtn.addEventListener('click', () => {
        const nm = nameInput.value.trim().toLowerCase();
        const sp = DndData.spells?.find(s => s.name.toLowerCase() === nm);
        if (sp) SpellPopup.open(sp);
      });
      nameInput.parentElement.classList.add('atk-name-cell');
      tr.querySelector('.atk-mods-cell').appendChild(openBtn);
    } else {
      // One hand or two, for a versatile weapon.
      const hands = document.createElement('button');
      hands.type = 'button';
      hands.className = 'atk-hands';
      hands.hidden = true;
      hands.addEventListener('click', () => {
        tr.dataset.twoHanded = tr.dataset.twoHanded === '1' ? '' : '1';
        refreshRow();
        this.saveAttacks();
      });
      nameInput.parentElement.classList.add('atk-name-cell');
      nameInput.parentElement.appendChild(hands);
    }
    // The mark beside the name: picked from a set, or drawn from the damage type.
    if (data.icon) tr.dataset.icon = data.icon;
    if (data.icon && data.iconFromItem) tr.dataset.iconItem = '1';
    if (data.iconColor) this._applyAttackColor(tr, data.iconColor);
    if (data.featToggles?.length) tr.dataset.feats = data.featToggles.join(',');
    const iconBtn = document.createElement('button');
    iconBtn.type = 'button';
    iconBtn.className = 'atk-icon-btn';
    iconBtn.title = 'Choose this attack\'s mark';
    iconBtn.setAttribute('aria-label', 'Choose an icon for this attack');
    iconBtn.addEventListener('click', e => { e.stopPropagation(); this._openAttackIconPicker(tr, iconBtn); });
    nameInput.parentElement.insertBefore(iconBtn, nameInput);
    if (!data.isSpell && data.name) {
      variants = (DndData.allItems || []).filter(i =>
        i.name.toLowerCase() === data.name.toLowerCase() && i.weaponCategory
      );
      variantIdx = data._src ? Math.max(0, variants.findIndex(v => v._src === data._src)) : 0;
      updateSrcBtn();
    }
    refreshRow();
  },

  _shieldEquipped() {
    return (this.lv('inventory', []) || []).some(i => i.equipped && this._isShield(i));
  },

  // The bigger die a versatile weapon rolls in two hands, if it is one.
  _versatileDice(name) {
    if (!name) return '';
    const item = (this.lv('inventory', []) || []).find(i => (i.name || '').toLowerCase() === name.trim().toLowerCase());
    const listed = String(item?.properties || '').match(/versatile\s*\(\s*(\d+d\d+(?:\s*\+\s*\d+d\d+)*)\s*\)/i);
    if (listed) return listed[1].replace(/\s/g, '');
    const fromText = `${item?.damage || ''} ${item?.properties || ''}`.match(/(\d+d\d+) versatile|versatile\s*\(?(\d+d\d+)/i);
    if (fromText) return fromText[1] || fromText[2];
    return (typeof DndData !== 'undefined' && DndData.allItems) ? (this._findDndItem(name)?.dmg2 || '') : '';
  },

  // Remembers what level a spell was last cast at, so its damage button rolls the same dice.
  // Gives back a way to undo that.
  _rememberCastLevel(spell, level) {
    const key = spell.name.toLowerCase();
    const levels = { ...this.lv('spellLastCast', {}) };
    const before = levels[key];
    levels[key] = level;
    this.sv('spellLastCast', levels);
    this._refreshAttackRows();
    return () => {
      const now = { ...this.lv('spellLastCast', {}) };
      if (before) now[key] = before; else delete now[key];
      this.sv('spellLastCast', now);
      this._refreshAttackRows();
    };
  },

  _refreshAttackRows() {
    this.qsa('#attacks-body tr').forEach(tr => tr._refreshRow?.());
  },

  // What a spell row's damage button rolls: the spell's own dice at the level last cast, which
  // also follow the character's level for a cantrip. Null if someone typed their own dice.
  _spellRowDamage(spell, typed) {
    const clean = d => (d || '').replace(/\s/g, '');
    const tiers = [spell.scalingLevelDice].flat().filter(Boolean).flatMap(r => Object.values(r.scaling || {}));
    if (!typed || ![...this._extractDice(spell), ...tiers].map(clean).includes(clean(typed))) return null;
    const level = spell.level ? this.lv('spellLastCast', {})[spell.name.toLowerCase()] : null;
    const plan = CastRolls.plan(spell, level);
    if (!plan.dice.length) return null;
    const flat = plan.addMod ? CastRolls.spellStats(SpellPopup._saved(spell), spell).mod : 0;
    return { expr: plan.dice.map(clean).join('+') + CastRolls._signed(flat), level };
  },

  saveAttacks() {
    const rows = [];
    this.qsa('#attacks-body tr').forEach(tr => {
      rows.push({
        name:       tr.querySelector('.atk-name')?.value || '',
        ability:    tr.querySelector('.atk-ability')?.value || 'str',
        prof:       tr.querySelector('.atk-prof-cb')?.dataset.state === '1' || false,
        damageDice: tr.querySelector('.atk-dice-edit')?.value || '',
        damageType: tr.querySelector('.atk-type')?.value || '',
        _src:       tr.querySelector('.atk-src-btn')?.dataset.src || '',
        ...(tr.dataset.twoHanded === '1' && { twoHanded: true }),
        ...(tr.dataset.icon && { icon: tr.dataset.icon }),
        ...(tr.dataset.icon && tr.dataset.iconItem && { iconFromItem: true }),
        ...(tr.dataset.color && { iconColor: tr.dataset.color }),
        ...(tr.dataset.feats && { featToggles: tr.dataset.feats.split(',').filter(Boolean) }),
        ...(tr.dataset.ridersOff && { riderOff: tr.dataset.ridersOff.split('|').filter(Boolean) }),
        ...(tr.dataset.ammo && { ammo: tr.dataset.ammo }),
        ...(tr.dataset.shots !== undefined && { shots: parseInt(tr.dataset.shots) || 0 }),
        isSpell:    tr.dataset.isSpell === '1',
      });
    });
    this.sv('attacks', rows);
    this.refreshAttackList();
    this._fitAttackTypeCol();
  },

  // The Type column takes the width of its longest damage type (or a row's placeholder), measured in
  // the field's own font, and no more: a fixed width left a gap after short words like "Piercing".
  // It is measured again when the look, theme or font changes, and once the fonts have loaded.
  _fitAttackTypeCol() {
    const table = this.$('attacks-body')?.closest('table');
    if (!table) return;
    const fields = [...table.querySelectorAll('#attacks-body .atk-type')];
    if (!fields.length) { table.style.removeProperty('--atk-type-w'); return; }
    const cs = getComputedStyle(fields[0]);
    const cell = getComputedStyle(fields[0].closest('td'));
    const ctx = (this._atkMeasure ||= document.createElement('canvas').getContext('2d'));
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const shown = { capitalize: v => v.replace(/(^|\s)(\S)/g, (m, sp, c) => sp + c.toUpperCase()), uppercase: v => v.toUpperCase(), lowercase: v => v.toLowerCase() }[cs.textTransform] || (v => v);
    const spacing = parseFloat(cs.letterSpacing) || 0;
    const px = v => parseFloat(v) || 0;
    // Each field with its own padding: a magical weapon's leaves room for its star.
    const widest = Math.max(...fields.map(i => {
      const v = shown(i.value || i.placeholder || ''), own = getComputedStyle(i);
      return ctx.measureText(v).width + spacing * v.length + px(own.paddingLeft) + px(own.paddingRight) + px(own.borderLeftWidth) + px(own.borderRightWidth);
    }));
    const room = px(cell.paddingLeft) + px(cell.paddingRight);
    table.style.setProperty('--atk-type-w', `${Math.min(160, Math.max(56, Math.ceil(widest + room + 2)))}px`);
    // The magical star goes just after its type's word, which is now as wide as it'll be.
    fields.forEach(i => {
      const mark = i.parentElement.querySelector('.atk-magic');
      if (!mark) return;
      const own = getComputedStyle(i), v = shown(i.value || i.placeholder || '');
      // From the box as drawn (an input's clientWidth can leave out its padding).
      const inner = i.getBoundingClientRect().width - px(own.borderLeftWidth) - px(own.borderRightWidth) - px(own.paddingLeft) - px(own.paddingRight);
      const text = Math.min(inner, ctx.measureText(v).width + spacing * v.length);
      const start = own.textAlign === 'center' ? (inner - text) / 2 : own.textAlign === 'right' || own.textAlign === 'end' ? inner - text : 0;
      mark.style.left = `${Math.round(i.offsetLeft + px(own.borderLeftWidth) + px(own.paddingLeft) + start + text + 3)}px`;
    });
    if (!this._atkTypeFitWired) {
      this._atkTypeFitWired = true;
      const again = () => requestAnimationFrame(() => this._fitAttackTypeCol());
      document.fonts?.ready.then(again);
      new MutationObserver(again).observe(document.documentElement, { attributes: true, attributeFilter: ['data-skin', 'data-theme', 'class', 'style'] });
    }
  },

  // Feats that give an attack a choice the player makes each time (2014 rules). Each one shows
  // as an icon switch on the attacks it fits, and when it's on, the numbers and rolls include it.
  // Hovering or focusing the switch says what the feat does (`does`), when it applies (`rule`),
  // and what the sheet does with it switched on (`onText`).
  ATTACK_FEATS: [
    { key: 'gwm', feat: 'Great Weapon Master', toHit: -5, damage: 10, fits: w => w.melee && w.heavy && w.prof,
      does: 'Take −5 on the attack roll for +10 damage.', rule: 'Heavy melee weapons you\'re proficient with.',
      onText: 'The to-hit and damage here include the −5 and +10.' },
    { key: 'ss', feat: 'Sharpshooter', toHit: -5, damage: 10, fits: w => w.ranged && w.prof,
      does: 'Take −5 on the attack roll for +10 damage.', rule: 'Ranged weapons you\'re proficient with.',
      onText: 'The to-hit and damage here include the −5 and +10.' },
    { key: 'savage', feat: 'Savage Attacker', reroll: true, fits: w => w.melee,
      does: 'Roll the weapon\'s damage dice twice and use either total.', rule: 'Once per turn, with a melee weapon.',
      onText: 'Damage rolls twice and keeps the higher. Switch it off once you\'ve used it this turn.' },
    { key: 'offhand', feat: 'Off-hand attack', offhand: true, fits: w => w.offhand,
      does: 'The bonus-action attack with the weapon in your other hand, after you attack with the first. Its damage leaves out your ability modifier (unless that\'s negative).',
      rule: 'A light melee weapon in each hand; any one-handed melee weapons with Dual Wielder. The Two-Weapon Fighting style keeps the modifier.',
      onText: 'The damage here leaves out your ability modifier.' },
    { key: 'sneak', feat: 'Sneak Attack', sneak: true, fits: w => w.finesse || w.ranged,
      does: 'Once a turn, extra damage on a hit when you have advantage on the attack, or an ally of yours is next to the target (and you don\'t have disadvantage).',
      rule: 'A finesse or ranged weapon. Its dice grow with your Rogue level.',
      onText: 'The damage here includes the Sneak Attack dice. Switch it off once you\'ve used it this turn.' },
    { key: 'charge', feat: 'Charger', damage: 5, fits: w => w.melee,
      does: '+5 damage on the bonus-action melee attack you make after you Dash.', rule: 'You must move at least 10 feet straight toward the target first.',
      onText: 'The damage here includes the +5.' },
  ],

  // Melee or ranged, and heavy, from the item data. Null for anything that isn't a known weapon.
  _weaponFacts(name) {
    if (typeof DndData === 'undefined' || !name) return null;
    const data = this._findDndItem(name);
    if (data?.weaponCategory) {
      const type = String(data.type || '').split('|')[0];
      const props = (data.property || []).map(p => String(typeof p === 'string' ? p : p?.uid || '').split('|')[0]);
      return { ranged: type === 'R', melee: type === 'M', heavy: props.includes('H'), finesse: props.includes('F') };
    }
    const own = (this.lv('inventory', []) || []).find(i => i.category === 'weapon' && String(i.name || '').trim().toLowerCase() === String(name).trim().toLowerCase());
    if (!own) {
      const feature = typeof ClassFeatures !== 'undefined' ? ClassFeatures.weapon(name) : null;
      return feature ? { ranged: false, melee: true, heavy: false, finesse: !!feature.finesse } : null;
    }
    const w = this._weaponProfile(name) || {};
    return { ranged: !!w.ranged, melee: !w.ranged, heavy: /\bheavy\b/i.test(own.properties || ''), finesse: !!w.finesse };
  },

  // The feat choices a weapon attack offers, and those switched on. Shared with attacks a spell makes.
  _featsFor(name, prof, chosen = []) {
    const facts = this._weaponFacts(name);
    if (!facts) return { offered: [], on: [] };
    const owned = new Set((this.lv('feats', []) || []).map(f => this._featName(f)));
    // The off-hand attack needs no feat: a weapon in each hand.
    const offhand = this._canOffhand(name);
    // The off-hand attack needs no feat, and Sneak Attack is a Rogue's.
    const rogue = typeof CastRolls !== 'undefined' && !!CastRolls._sneakDice();
    const fits = { ...facts, prof, offhand };
    const offered = this.ATTACK_FEATS.filter(f => (f.offhand || (f.sneak && rogue) || owned.has(f.feat)) && f.fits(fits));
    // A class feature's extra damage (Colossus Slayer, Favored Foe...), from js/class-features.js.
    if (typeof ClassFeatures !== 'undefined') offered.push(...ClassFeatures.attackSwitches().filter(f => f.fits(fits)));
    return { offered, on: offered.filter(f => chosen.includes(f.key)) };
  },

  _attackFeats(tr) {
    if (tr.dataset.isSpell === '1') return { offered: [], on: [] };
    return this._featsFor(tr.querySelector('.atk-name')?.value.trim(), tr.querySelector('.atk-prof-cb')?.dataset.state === '1',
      (tr.dataset.feats || '').split(',').filter(Boolean));
  },

  // What can add to an attack, in the column after its name: the feats that fit it (Sharpshooter…)
  // and a spell you're concentrating on that adds to hits (Hunter's Mark…). One shows as its switch;
  // more than one open from a single button, which counts those switched on.
  _drawAttackMods(tr, { offered, on }, riders = [], ammo = []) {
    const cell = tr.querySelector('.atk-mods-cell');
    if (!cell) return;
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const loaded = tr.dataset.ammo || '';
    tr.classList.toggle('atk-feat-on', on.length > 0 || riders.some(r => r.on) || ammo.some(a => a.itemId === loaded));
    const count = offered.length + riders.length + ammo.length;
    let box = cell._modsBox, more = cell.querySelector('.atk-mods-btn');
    if (!count) { if (cell.classList.contains('is-open')) this._closeAttackModsPop(); box?.remove(); cell._modsBox = null; more?.remove(); cell.classList.remove('has-many-mods'); this._fitAttackModsCol(); return; }
    if (!box) { box = document.createElement('span'); box.className = 'atk-feats'; cell.appendChild(box); cell._modsBox = box; }
    // The same switches stay put, so focus and the hover card stay with them; only their state changes.
    const keys = [...offered.map(f => 'f:' + f.key), ...riders.map(r => 'r:' + r.key), ...ammo.map(a => 'a:' + a.itemId + ':' + a.qty)].join();
    if (box.dataset.keys !== keys) {
      box.dataset.keys = keys;
      const effect = f => (f.toHit ? `${f.toHit} to hit, +${f.damage} damage` : f.adv ? `Advantage, ${f.once.charAt(0).toLowerCase()}${f.once.slice(1)}` : f.dice ? `+${f.dice}${f.type ? ` ${f.type}` : ''}, ${f.once.charAt(0).toLowerCase()}${f.once.slice(1)}` : f.damage ? `+${f.damage} damage` : f.reroll ? 'Damage rolled twice' : f.offhand ? 'No modifier on the damage' : f.sneak ? `+${CastRolls._sneakDice()} damage, once a turn` : '');
      box.innerHTML = offered.map(f => `<span class="atk-mod"><button type="button" class="atk-feat" data-feat="${f.key}"><span class="atk-feat-ic" aria-hidden="true"></span></button><span class="atk-mod-text"><b>${esc(f.feat)}</b><small>${esc(effect(f))}</small></span></span>`).join('')
        + riders.map(r => `<span class="atk-mod"><button type="button" class="atk-rider" data-rider="${esc(r.key)}"><span class="atk-feat-ic" aria-hidden="true"></span></button><span class="atk-mod-text"><b>${esc(r.name)}</b><small>+${esc(r.dice.join(' + '))}${r.type ? ' ' + esc(r.type) : ''} on a hit${r.once ? ', this one' : ''}</small></span></span>`).join('')
        + ammo.map(a => `<span class="atk-mod"><button type="button" class="atk-ammo" data-ammo="${esc(a.itemId)}"><span class="atk-feat-ic" aria-hidden="true"></span><span class="atk-ammo-left">${a.qty}</span></button><span class="atk-mod-text"><b>${esc(a.name)}</b><small>${esc(this._ammoSummary(a))} · ${a.qty} left</small></span></span>`).join('');
    }
    offered.forEach((f, i) => {
      const btn = box.children[i].querySelector('button');
      btn.setAttribute('aria-pressed', on.includes(f));
      btn.setAttribute('aria-label', `${f.feat}${f.sneak ? ` (+${CastRolls._sneakDice()})` : f.dice ? ` (+${f.dice})` : ''}: ${f.does}`);
    });
    riders.forEach((r, i) => {
      const btn = box.children[offered.length + i].querySelector('button');
      btn.setAttribute('aria-pressed', r.on);
      btn.setAttribute('aria-label', `${r.name}: +${r.dice.join(' + ')} on a hit`);
    });
    ammo.forEach((a, i) => {
      const btn = box.children[offered.length + riders.length + i].querySelector('button');
      btn.setAttribute('aria-pressed', a.itemId === loaded);
      btn.setAttribute('aria-label', `${a.name}, ${a.qty} left: ${a.itemId === loaded ? 'loaded' : 'not loaded'}`);
    });
    const many = count > 1;
    cell.classList.toggle('has-many-mods', many);
    if (many) {
      if (!more) {
        more = document.createElement('button');
        more.type = 'button';
        more.className = 'atk-mods-btn';
        more.setAttribute('aria-haspopup', 'true');
        cell.prepend(more);
      }
      const onCount = on.length + riders.filter(r => r.on).length + (ammo.some(a => a.itemId === loaded) ? 1 : 0);
      more.innerHTML = `<span class="atk-mods-ic" aria-hidden="true"></span><span class="atk-mods-count">${onCount}</span>`;
      more.classList.toggle('has-on', onCount > 0);
      more.setAttribute('aria-expanded', cell.classList.contains('is-open') ? 'true' : 'false');
      more.setAttribute('aria-label', `What adds to this attack: ${onCount} of ${count} on`);
      more.title = `What adds to this attack (${onCount} of ${count} on)`;
    } else {
      if (cell.classList.contains('is-open')) this._closeAttackModsPop();
      more?.remove();
    }
    this._fitAttackModsCol();
  },

  // The column is as wide as what's in it: none when no attack has anything there.
  _fitAttackModsCol() {
    const table = this.$('attacks-body')?.closest('table');
    if (!table) return;
    const cells = [...table.querySelectorAll('#attacks-body .atk-mods-cell')];
    const need = Math.max(0, ...cells.map(c => {
      const kids = [...c.children].filter(k => !k.hidden && k.offsetParent !== null);
      return kids.reduce((w, k) => w + k.getBoundingClientRect().width, 0) + Math.max(0, kids.length - 1) * 4;
    }));
    table.classList.toggle('has-atk-mods', need > 0);
    table.style.setProperty('--atk-mods-w', need > 0 ? `${Math.ceil(need + 6)}px` : '0px');
  },

  _toggleAttackModsPop(tr) {
    const cell = tr.querySelector('.atk-mods-cell');
    if (cell?.classList.contains('is-open')) { this._closeAttackModsPop(); return; }
    this._closeAttackModsPop();
    const box = cell?._modsBox, btn = cell?.querySelector('.atk-mods-btn');
    if (!box || !btn) return;
    // Out of the table while open, so its scroll box doesn't cut it off.
    cell.classList.add('is-open');
    btn.setAttribute('aria-expanded', 'true');
    box.classList.add('atk-mods-pop');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'What adds to this attack');
    box._tr = tr;
    document.body.appendChild(box);
    const r = btn.getBoundingClientRect();
    const below = r.bottom + 6 + box.offsetHeight <= window.innerHeight - 8;
    box.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - box.offsetWidth - 8))}px`;
    box.style.top = `${below ? r.bottom + 6 : Math.max(8, r.top - box.offsetHeight - 6)}px`;
    this._modsPopOpen = { tr, cell, box };
    box.querySelector('button')?.focus();
    if (!this._modsPopWired) {
      this._modsPopWired = true;
      document.addEventListener('pointerdown', e => {
        const o = this._modsPopOpen;
        if (o && !o.box.contains(e.target) && !e.target.closest('.atk-mods-btn')) this._closeAttackModsPop();
      });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && this._modsPopOpen) { const btn = this._modsPopOpen.cell.querySelector('.atk-mods-btn'); this._closeAttackModsPop(); btn?.focus(); } });
      window.addEventListener('scroll', e => { if (this._modsPopOpen && !this._modsPopOpen.box.contains(e.target)) this._closeAttackModsPop(); }, { passive: true, capture: true });
      // While it's out of the table, a click on a switch goes to its attack.
      document.addEventListener('click', e => {
        const o = this._modsPopOpen;
        if (!o || !o.box.contains(e.target)) return;
        const text = e.target.closest('.atk-mod-text');
        const btn = text ? text.previousElementSibling : e.target.closest('.atk-feat, .atk-rider, .atk-ammo');
        if (!btn) return;
        if (btn.classList.contains('atk-ammo')) this._toggleAttackAmmo(o.tr, btn);
        else if (btn.classList.contains('atk-rider')) this._toggleAttackRider(o.tr, btn);
        else this._toggleAttackFeat(o.tr, btn);
      });
    }
  },

  _closeAttackModsPop() {
    const o = this._modsPopOpen;
    if (!o) return;
    this._modsPopOpen = null;
    o.box.classList.remove('atk-mods-pop');
    o.box.style.left = o.box.style.top = '';
    if (o.cell.isConnected) o.cell.appendChild(o.box); else o.box.remove();
    o.cell.classList.remove('is-open');
    o.cell.querySelector('.atk-mods-btn')?.setAttribute('aria-expanded', 'false');
  },

  // A feat switched on or off for one attack.
  _toggleAttackFeat(tr, chip) {
    const chosen = new Set((tr.dataset.feats || '').split(',').filter(Boolean));
    if (chosen.has(chip.dataset.feat)) chosen.delete(chip.dataset.feat); else chosen.add(chip.dataset.feat);
    if (chosen.size) tr.dataset.feats = [...chosen].join(','); else delete tr.dataset.feats;
    tr._refreshRow?.();
    this.saveAttacks();
    this._refreshFeatTip?.();
  },

  // A spell on the hit switched off for one attack (another target), or on again. It's kept for
  // this casting only: casting it again puts it back on every attack.
  _toggleAttackRider(tr, btn) {
    const r = this._activeRider();
    if (!r) return;
    const tag = `${r.key}@${r.stamp}`;
    const off = new Set((tr.dataset.ridersOff || '').split('|').filter(Boolean));
    if (off.has(tag)) off.delete(tag); else off.add(tag);
    if (off.size) tr.dataset.ridersOff = [...off].join('|'); else delete tr.dataset.ridersOff;
    tr._refreshRow?.();
    this.saveAttacks();
    this._refreshFeatTip?.();
  },

  // ---- Ammunition ----
  _slayPlural(type) {
    return ({ Undead: 'undead', Fey: 'fey', Monstrosity: 'monstrosities' }[type] || String(type).toLowerCase() + 's');
  },
  _AMMO_FOR: { 'bow-crossbow': 'Bows and crossbows', bow: 'Bows', crossbow: 'Crossbows', sling: 'Slings', blowgun: 'Blowguns', firearm: 'Firearms', any: 'Any ranged weapon' },
  // Whether a weapon fires that ammunition: by its name (longbow, hand crossbow...), a firearm by its
  // kind, or, for any, its range.
  _ammoFits(kind, weaponName) {
    const n = String(weaponName || '').toLowerCase();
    const cross = /crossbow/.test(n), bow = !cross && /(long|short)?bow\b/.test(n), sling = /\bsling\b/.test(n), blow = /blowgun/.test(n);
    if (kind === 'firearm') return this._weaponKind(weaponName)?.kind === 'firearm';
    return { 'bow-crossbow': bow || cross, bow, crossbow: cross, sling, blowgun: blow, any: bow || cross || sling || blow || !!this._weaponProfile(weaponName)?.ranged }[kind || 'bow-crossbow'] || false;
  },
  // What a ranged attack can load: ammunition in the inventory, with some left, that its weapon fires.
  _ammoFor(tr) {
    const name = tr?.querySelector('.atk-name')?.value.trim();
    if (!name) return [];
    return (this.lv('inventory', []) || []).filter(i => i.ammo && (parseInt(i.qty) || 0) > 0 && this._ammoFits(i.ammo.for, name));
  },
  // What's loaded. After an attack, the arrow that flew counts for that attack's damage, even when
  // it was the last one; `live` asks only for what's still in the inventory (for the next attack).
  _loadedAmmo(tr, { live = false } = {}) {
    const id = tr?.dataset.ammo;
    if (!id) return null;
    const found = this._ammoFor(tr).find(i => i.itemId === id);
    if (found || live) return found || null;
    return tr._lastShot?.itemId === id ? tr._lastShot : null;
  },
  // A line of what it does: what fires it, its bonus and damage, its saving throw and area, slaying.
  _ammoSummary(item) {
    const a = item.ammo || {};
    return [this._AMMO_FOR[a.for] || 'Bows and crossbows', a.bonus ? `+${a.bonus}` : '',
      ...(a.damage || []).map(p => '+' + this._damagePartText(p)),
      a.save ? `DC ${a.dc || '?'} ${String(a.save).toUpperCase()}` : '', a.area ? `${a.area}-ft area` : '',
      a.slay?.type ? `${a.slay.type} slaying` : ''].filter(Boolean).join(' · ');
  },
  // What it does, line by line, for its tooltip in the inventory.
  _ammoDetailsHtml(item) {
    const a = item.ammo || {};
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const line = (label, text) => (text ? `<p><b>${label}:</b> ${esc(text)}</p>` : '');
    const damage = (a.damage || []).filter(p => p.dice || parseInt(p.flat)).map(p => '+' + this._damagePartText(p)).join(', ');
    const slay = a.slay?.type ? `against ${this._slayPlural(a.slay.type)}, ${a.slay.how === 'dice' && a.slay.dice ? '+' + a.slay.dice : 'the weapon\'s damage dice again'}` : '';
    return line('Fired from', this._AMMO_FOR[a.for] || this._AMMO_FOR['bow-crossbow'])
      + line('Magic bonus', a.bonus ? `+${a.bonus} to the attack and the damage` : '')
      + line('On a hit', damage)
      + line('Where it lands', this._ammoImpact(item))
      + line('Slaying', slay)
      + (a.magical ? '<p>Its damage is magical.</p>' : '');
  },

  // Where it lands, said in words for the damage window.
  _ammoImpact(item) {
    const a = item.ammo || {};
    const save = a.save ? `a DC ${a.dc || '?'} ${this.ABILITY_NAMES[a.save] || a.save} saving throw` : '';
    const head = [a.area ? `Within ${a.area} feet` : '', save].filter(Boolean).join(', ');
    return [head, a.effect].filter(Boolean).join(': ');
  },
  // An attack with it loaded uses one; with none left, it goes from the inventory. Undo puts it back.
  _spendAmmo(tr) {
    delete tr._lastShot;
    const item = this._loadedAmmo(tr, { live: true });
    if (!item) return;
    const before = JSON.parse(JSON.stringify(this.lv('inventory', [])));
    const inv = this.lv('inventory', []);
    const it = inv.find(i => i.itemId === item.itemId);
    it.qty = Math.max(0, (parseInt(it.qty) || 1) - 1);
    const last = it.qty === 0;
    tr._lastShot = JSON.parse(JSON.stringify(it));
    if (last) inv.splice(inv.indexOf(it), 1);
    this.sv('inventory', inv);
    this.renderInventory();
    this._refreshAttackRows();
    this._showUndoToast?.(last ? `That was your last ${item.name}.` : `Fired ${item.name}: ${it.qty} left.`, () => {
      this.sv('inventory', before);
      this.renderInventory();
      this._refreshAttackRows();
    });
  },
  // Load it on this attack (only one at a time), or unload it.
  _toggleAttackAmmo(tr, btn) {
    if (tr.dataset.ammo === btn.dataset.ammo) delete tr.dataset.ammo; else tr.dataset.ammo = btn.dataset.ammo;
    tr._refreshRow?.();
    this.saveAttacks();
    this._refreshFeatTip?.();
  },
  _ammoTipHtml(item, on) {
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const impact = this._ammoImpact(item);
    return `<div class="atk-feat-tip-head"><span class="atk-feat-tip-ic" data-ammo="1" aria-hidden="true"></span>`
      + `<strong>${esc(item.name)}</strong><span class="atk-feat-tip-state${on ? ' is-on' : ''}">${on ? 'Loaded' : 'Not loaded'}</span></div>`
      + `<p>${esc(this._ammoSummary(item))}. ${item.qty} left.</p>`
      + (impact ? `<p class="atk-feat-tip-rule">${esc(impact)}</p>` : '')
      + `<p class="atk-feat-tip-hint">${on ? 'Each attack uses one. Click to unload it.' : 'Click to load it: each attack uses one.'}</p>`;
  },

  // The spell you're concentrating on, if it adds dice to your hits (Hunter's Mark, Hex, Divine
  // Favor, a smite…): its dice at the level it was cast, and which attacks it can go on.
  _activeRider() {
    if (!this.lv('combat_concentrating', false) || typeof HIT_RIDER_SPELLS === 'undefined') return null;
    const key = String(this.lv('combat_concSpell', '') || '').trim().toLowerCase();
    if (!HIT_RIDER_SPELLS[key]) return null;
    const spell = (typeof DndData !== 'undefined' ? DndData.spells || [] : []).find(s => s.name.toLowerCase() === key);
    if (!spell) return null;
    const plan = CastRolls.plan(spell, this.lv('spellLastCast', {})[key] || spell.level);
    if (!plan.dice?.length) return null;
    const stamp = this.lv('combat_concSince', 0) || 0;
    const once = ONCE_RIDER_SPELLS.includes(key);
    // A "next hit" spell is used up by the hit that rolls it.
    if (once && this.lv('combat_riderSpent', null) === stamp) return null;
    return { key, name: spell.name, dice: plan.dice, type: plan.damageType || '', melee: !!plan.melee, ranged: !!plan.ranged, anyAttack: key === 'hex', once, stamp };
  },

  // That spell on this attack, if it fits it (Hex goes on spell attacks too), and whether it's on.
  _ridersFor(tr) {
    const r = this._activeRider();
    if (!r || !tr) return [];
    const name = tr.querySelector('.atk-name')?.value.trim();
    if (!name) return [];
    if (tr.dataset.isSpell === '1') {
      const sp = (DndData.spells || []).find(s => s.name.toLowerCase() === name.toLowerCase());
      if (!r.anyAttack || !sp?.spellAttack?.length) return [];
    } else {
      const w = this._weaponProfile(name);
      if (r.melee && w?.ranged) return [];
      if (r.ranged && w && !w.ranged) return [];
    }
    const off = (tr.dataset.ridersOff || '').split('|').includes(`${r.key}@${r.stamp}`);
    return [{ ...r, on: !off }];
  },

  // The least and the most a list of damage sources can come to (a crit rolls every die twice).
  _damageRange(sources, crit = false) {
    let min = 0, max = 0;
    sources.filter(s => s.kind !== 'cond').forEach(s => {
      (String(s.dice || '').match(/\d+d\d+/gi) || []).forEach(t => {
        const [c, d] = t.toLowerCase().split('d').map(Number);
        const n = crit ? c * 2 : c;
        min += n; max += n * d;
      });
      min += s.flat || 0; max += s.flat || 0;
    });
    return { min: Math.max(0, min), max: Math.max(0, max) };
  },

  _damageSourceText(s, crit = false) {
    const dice = s.dice ? (crit ? CastRolls._doubled(s.dice) : s.dice) : '';
    return dice ? dice + CastRolls._signed(s.flat || 0) : `${(s.flat || 0) >= 0 ? '+' : ''}${s.flat || 0}`;
  },

  // The card a spell's switch shows: what it adds, for how long, and whether it's on here.
  _riderTipHtml(r, on) {
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const adds = `+${r.dice.join(' + ')}${r.type ? ' ' + esc(r.type) : ' of the weapon\'s damage type'} on a hit`;
    return `<div class="atk-feat-tip-head"><span class="atk-feat-tip-ic" data-rider="${esc(r.key)}" aria-hidden="true"></span>`
      + `<strong>${esc(r.name)}</strong><span class="atk-feat-tip-state${on ? ' is-on' : ''}">${on ? 'On' : 'Off'}</span></div>`
      + `<p>${adds}${r.once ? ', the next time you hit' : ', while you concentrate on it'}.</p>`
      + `<p class="atk-feat-tip-rule">${r.once ? 'It\'s used up by the hit that rolls it.' : 'Only against the creature it\'s on: switch it off for an attack on another one.'}</p>`
      + `<p class="atk-feat-tip-hint">${on ? 'The damage here includes it. Click to switch it off.' : 'Click to add it to this attack.'}</p>`;
  },

  // The card a feat switch shows on hover or focus: what the feat does, and whether it's on here.
  _featTipHtml(f, on) {
    return `<div class="atk-feat-tip-head"><span class="atk-feat-tip-ic" data-feat="${f.key}" aria-hidden="true"></span>`
      + `<strong>${f.feat}</strong><span class="atk-feat-tip-state${on ? ' is-on' : ''}">${on ? 'On' : 'Off'}</span></div>`
      + `<p>${f.sneak ? `+${CastRolls._sneakDice()}: ` : f.dice ? `+${f.dice}${f.type ? ` ${f.type}` : ''}: ` : f.classFeature && f.damage ? `+${f.damage}: ` : ''}${f.does}</p><p class="atk-feat-tip-rule">${f.rule}</p>`
      + `<p class="atk-feat-tip-hint">${on ? `${f.offhand && this._hasFightingStyle('Two-Weapon Fighting') ? 'Two-Weapon Fighting keeps your ability modifier on its damage.' : f.onText} Click to switch it off.` : 'Click to use it on this attack.'}</p>`;
  },

  // One card for every feat switch in the table, shown on hover or keyboard focus (a tap focuses too).
  _initAttackFeatTips() {
    const tbody = this.$('attacks-body');
    if (!tbody || tbody._featTipsInited) return;
    tbody._featTipsInited = true;
    let tip = null, anchor = null;
    const hide = () => { tip?.remove(); tip = anchor = null; };
    const show = btn => {
      const rider = btn.classList.contains('atk-rider') ? this._activeRider() : null;
      const ammoItem = btn.classList.contains('atk-ammo') ? (this.lv('inventory', []) || []).find(i => i.itemId === btn.dataset.ammo) : null;
      const f = rider || ammoItem ? null : this.ATTACK_FEATS.find(x => x.key === btn.dataset.feat);
      if (!f && !rider && !ammoItem) { hide(); return; }
      if (!tip) {
        tip = document.createElement('div');
        tip.className = 'cf-tooltip atk-feat-tip';
        tip.setAttribute('role', 'tooltip');
        document.body.appendChild(tip);
      }
      anchor = btn;
      const pressed = btn.getAttribute('aria-pressed') === 'true';
      tip.innerHTML = f ? this._featTipHtml(f, pressed) : ammoItem ? this._ammoTipHtml(ammoItem, pressed) : this._riderTipHtml(rider, pressed);
      // Above the switch, or under it when there's no room above.
      const r = btn.getBoundingClientRect();
      const top = r.top - tip.offsetHeight - 8 >= 8 ? r.top - tip.offsetHeight - 8 : r.bottom + 8;
      tip.style.top = `${top}px`;
      tip.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - tip.offsetWidth / 2, window.innerWidth - tip.offsetWidth - 8))}px`;
    };
    this._refreshFeatTip = () => { if (anchor?.isConnected) show(anchor); else hide(); };
    tbody.addEventListener('mouseover', e => { const b = e.target.closest('.atk-feat, .atk-rider, .atk-ammo'); if (b && b !== anchor) show(b); });
    tbody.addEventListener('mouseout', e => { const b = e.target.closest('.atk-feat, .atk-rider, .atk-ammo'); if (b && !b.contains(e.relatedTarget) && !b.matches(':focus-visible')) hide(); });
    tbody.addEventListener('focusin', e => { const b = e.target.closest('.atk-feat, .atk-rider, .atk-ammo'); if (b) show(b); });
    tbody.addEventListener('focusout', e => { if (e.target.closest('.atk-feat, .atk-rider, .atk-ammo')) hide(); });
    window.addEventListener('scroll', () => { if (tip) hide(); }, { passive: true, capture: true });
  },

  // Marks a player can give an attack, so their own table is easy to read at a glance.
  ATTACK_ICONS: [
    'sword', 'greatsword', 'scimitar', 'rapier', 'dagger', 'axe', 'hammer', 'club', 'morningstar', 'halberd', 'spear', 'trident',
    'sickle', 'whip', 'bow', 'crossbow', 'arrow', 'sling', 'staff', 'wand', 'orb', 'book', 'fist', 'claw',
    'paw', 'shield', 'flame', 'snow', 'bolt', 'thunder', 'wind', 'rock', 'drop', 'vial', 'skull', 'ghost',
    'sun', 'moon', 'burst', 'eye', 'leaf', 'feather', 'heart', 'cross', 'rune', 'crown', 'target', 'd20', 'note'],
  // Colours a mark can take; "Auto" keeps the damage type's.
  ATTACK_COLORS: [['Gold', '#d6b25e'], ['Steel', '#a7b0bd'], ['Bone', '#efe6d2'], ['Blood', '#e0564f'], ['Ember', '#f0743e'], ['Sun', '#f2c94c'],
    ['Leaf', '#5fbf6a'], ['Sea', '#3cc4b4'], ['Sky', '#5aa0f0'], ['Arcane', '#9b6bd6'], ['Rose', '#f06bb0'], ['Shadow', '#8a7f99']],

  _applyAttackColor(tr, color) {
    if (color) { tr.dataset.color = color; tr.style.setProperty('--atk-ic', color); }
    else { delete tr.dataset.color; tr.style.removeProperty('--atk-ic'); }
  },

  // Pick an attack's mark and its colour. An icon picked here is the row's own, so the item's icon
  // no longer replaces it.
  _openAttackIconPicker(tr, anchor) {
    this._openIconPicker(anchor, {
      label: 'Choose a mark for this attack',
      icons: [...this.ATTACK_ICONS, ...this.ITEM_ICONS],
      autoTitle: 'Match the damage type',
      colors: true,
      current: () => ({ icon: tr.dataset.icon || '', color: tr.dataset.color || '' }),
      onPick: ({ icon, color }) => {
        if (icon !== undefined) {
          if (icon) tr.dataset.icon = icon; else delete tr.dataset.icon;
          delete tr.dataset.iconItem;
        } else this._applyAttackColor(tr, color);
        this.saveAttacks();
      },
    });
  },

  // Marks an item can have: on its Magic Items card, and on the attacks it's used for.
  ITEM_ICONS: ['ring', 'amulet', 'gem', 'cloak', 'armor', 'helm', 'hat', 'mask', 'gauntlet', 'boots', 'belt', 'bag', 'potion', 'key',
    'scroll', 'coin', 'chains', 'lantern', 'candle', 'hourglass', 'horn', 'harp', 'pentagram', 'runestone'],

  // The picker of icons (and, for an attack, colours). It stays open until Done, a click away, or Escape.
  // current() gives { icon, color } as they are; onPick gets { icon } or { color }.
  _openIconPicker(anchor, { label, icons, autoTitle, colors = false, current, onPick }) {
    document.querySelector('.atk-icon-picker')?.remove();
    const picker = document.createElement('div');
    picker.className = 'atk-icon-picker';
    picker.setAttribute('role', 'dialog');
    picker.setAttribute('aria-label', label);
    const title = k => k.charAt(0).toUpperCase() + k.slice(1);
    picker.innerHTML = `
      <div class="atk-pick-title">Icon</div>
      <div class="atk-pick-grid" role="listbox" aria-label="Icon">
        <button type="button" class="atk-icon-opt is-auto" data-icon="" role="option" title="${autoTitle}">Auto</button>
        ${icons.map(k => `<button type="button" class="atk-icon-opt" data-icon="${k}" role="option" title="${title(k)}" aria-label="${title(k)}"></button>`).join('')}
      </div>
      ${colors ? `<div class="atk-pick-title">Colour</div>
      <div class="atk-pick-grid atk-pick-colors" role="listbox" aria-label="Colour">
        <button type="button" class="atk-color-opt is-auto" data-color="" role="option" title="The damage type's colour">Auto</button>
        ${this.ATTACK_COLORS.map(([name, hex]) => `<button type="button" class="atk-color-opt" data-color="${hex}" style="--sw:${hex}" role="option" title="${name}" aria-label="${name}"></button>`).join('')}
      </div>` : ''}
      <div class="atk-pick-foot"><button type="button" class="atk-pick-done">Done</button></div>`;
    // Inside an open window (the item builder), so it isn't drawn under it.
    (anchor.closest('dialog, .dmg-modal-backdrop') || document.body).appendChild(picker);
    const mark = () => {
      const { icon = '', color = '' } = current();
      picker.querySelectorAll('.atk-icon-opt').forEach(o => { const on = o.dataset.icon === icon; o.classList.toggle('is-on', on); o.setAttribute('aria-selected', on); });
      picker.querySelectorAll('.atk-color-opt').forEach(o => { const on = o.dataset.color === color; o.classList.toggle('is-on', on); o.setAttribute('aria-selected', on); });
      // The icons preview in the colour chosen.
      if (color) picker.style.setProperty('--pick-c', color); else picker.style.removeProperty('--pick-c');
    };
    mark();
    const r = anchor.getBoundingClientRect();
    const w = picker.offsetWidth, h = picker.offsetHeight;
    picker.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left))}px`;
    picker.style.top = `${r.bottom + 6 + h > window.innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6}px`;
    const close = () => { picker.remove(); document.removeEventListener('click', outside, true); };
    const outside = e => { if (!picker.contains(e.target) && !anchor.contains(e.target)) close(); };
    setTimeout(() => document.addEventListener('click', outside, true));
    picker.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); anchor.focus(); } });
    picker.addEventListener('click', e => {
      if (e.target.closest('.atk-pick-done')) { close(); anchor.focus(); return; }
      const icon = e.target.closest('.atk-icon-opt');
      const color = e.target.closest('.atk-color-opt');
      if (icon) onPick({ icon: icon.dataset.icon });
      else if (color) onPick({ color: color.dataset.color });
      else return;
      mark();
    });
    (picker.querySelector('.atk-icon-opt.is-on') || picker.querySelector('.atk-icon-opt')).focus();
  },

  // Attack rows with an item's name follow its icon, unless the player picked one of their own there.
  _syncAttackIcons(itemName, icon) {
    const name = String(itemName || '').trim().toLowerCase();
    let changed = false;
    this.qsa('#attacks-body tr').forEach(tr => {
      if (tr.dataset.isSpell === '1' || (tr.querySelector('.atk-name')?.value || '').trim().toLowerCase() !== name) return;
      if (tr.dataset.icon && !tr.dataset.iconItem) return;
      if (icon) { tr.dataset.icon = icon; tr.dataset.iconItem = '1'; }
      else { delete tr.dataset.icon; delete tr.dataset.iconItem; }
      changed = true;
    });
    if (changed) this.saveAttacks();
  },

  // An item's own icon, picked on its Magic Items card. Auto goes back to its usual one: the custom
  // item's icon if it has one, or the gem.
  _setItemIcon(itemId, icon) {
    const inv = this.lv('inventory', []);
    const item = inv.find(i => i.itemId === itemId);
    if (!item) return;
    const def = item.defId ? (this.lv('customItems', []) || []).find(d => d.id === item.defId) : null;
    if (icon) { item.icon = icon; item.iconOwn = true; }
    else { delete item.iconOwn; if (def?.icon) item.icon = def.icon; else delete item.icon; }
    this.sv('inventory', inv);
    // The card changes in place, so the picker stays by it.
    this.qsa('#magic-items-list .feat-card').forEach(c => {
      if (c.dataset.itemId !== itemId) return;
      if (item.icon) c.dataset.icon = item.icon; else delete c.dataset.icon;
    });
    this._syncAttackIcons(item.name, item.icon);
  },

  // ---- CLASS SELECTION ----
  initClassSelect() {
    const input = this.$('charClass');
    if (!input) return;
    input.addEventListener('change', () => {
      this.sv('charClass', input.value);
      this.applyClassSelection(input.value);
      this.recalcAll();
      this._updateLearnScrollVisibility();
    });
  },

  applyClassSelection(className) {
    if (!className || !DndData.loaded) return;
    const info = getClassInfo(className);
    if (!info) return;

    // Sync hit dice from class/level
    this.syncHitDice();

    // Clear all saving throw proficiencies first, then apply the new class's
    ['str','dex','con','int','wis','cha'].forEach(ab => {
      const cb = this.qs(`.save-prof[data-save-ab="${ab}"]`);
      // A save from a feat (Resilient) isn't the class's to take away.
      const fromFeat = (this.lv('feats', []) || []).some(f => f.granted?.saves?.includes(ab));
      if (cb && !fromFeat) { cb.checked = false; this.sv(`saveProf_${ab}`, false); }
    });
    info.savingThrows.forEach(ab => {
      const cb = this.qs(`.save-prof[data-save-ab="${ab}"]`);
      if (cb) { cb.checked = true; this.sv(`saveProf_${ab}`, true); }
    });

    this._syncSpellcastingHeader();

    // Store class weapon/armor proficiencies
    this.sv('classWeaponProf', info.weaponProf || []);
    this.sv('classArmorProf', info.armorProf || []);

    // Store fixed class tool proficiencies (e.g. Rogue's Thieves' Tools) and merge into toolProficiencies
    const fixedClassTools = info.fixedToolProf || [];
    this.sv('classFixedToolProf', fixedClassTools);
    if (fixedClassTools.length) {
      const existing = (this.lv('toolProficiencies', []) || []).map(t => t.toLowerCase());
      const toAdd = fixedClassTools.filter(t => !existing.includes(t.toLowerCase()));
      if (toAdd.length) this.sv('toolProficiencies', [...(this.lv('toolProficiencies', []) || []), ...toAdd]);
    }

    // Store class language proficiencies (e.g. Thieves' Cant for Rogue, Druidic)
    const classLangs = [];
    if (typeof getClassFeaturesByLevel === 'function') {
      const features = getClassFeaturesByLevel(className);
      const level1 = features[1] || [];
      level1.filter(f => /thieves.+cant|druidic/i.test(f.name)).forEach(f => classLangs.push(f.name));
    }
    this.sv('classLanguages', classLangs);

    this.refreshProfLanguages();
    this.displayClassFeatures(className);
    this.renderFightingStylePicker(info);

    const subList = this.$('subclass-list');
    if (subList) {
      subList.innerHTML = '';
      const ua     = typeof isUAEnabled  === 'function' ? isUAEnabled()  : true;
      const show24 = typeof is2024Enabled === 'function' ? is2024Enabled() : true;
      const show14 = typeof is2014Enabled === 'function' ? is2014Enabled() : false;
      info.subclasses
        .filter(sc => {
          if (sc.source === 'UA2024') return ua && show24;
          if (typeof is2024Source === 'function' && is2024Source(sc.source)) return show24;
          return show14;
        })
        .sort((a, b) => (a.name ?? a).localeCompare(b.name ?? b))
        .forEach(sc => {
          const opt = document.createElement('option');
          opt.value = sc.name ?? sc;
          opt.textContent = sc.src ? `${sc.name} — ${sc.src}` : (sc.name ?? sc);
          subList.appendChild(opt);
        });
    }

    this.updateSubclassAccess();
    this.recalcAll();
  },

  // Enable or disable the subclass input based on current level vs subclass unlock level
  updateSubclassAccess() {
    const subInput = this.$('charSubclass');
    if (!subInput) return;
    const className = this.lv('charClass', '');
    const level = this.getLevel();
    const subclassLevel = (typeof LevelUp !== 'undefined' && LevelUp.SUBCLASS_LEVELS)
      ? (LevelUp.SUBCLASS_LEVELS[className] || 3)
      : 3;
    const locked = level < subclassLevel;
    subInput.disabled = locked;
    subInput.title = locked ? `Subclass unlocks at level ${subclassLevel}` : '';
    if (locked) {
      subInput.value = '';
      this.sv('charSubclass', '');
    }
  },

  // One class's features from level 1 to upTo, its subclass's own features in place of the
  // placeholders ("Martial Archetype" and the like). Plain features come back as { level, feature }.
  _classFeatureEntries(className, subclassName, upTo) {
    const features = (typeof getClassFeaturesByLevel === 'function' && getClassFeaturesByLevel(className)) || {};
    const details = DndData.classDetails?.[className];
    const scEntry = subclassName ? (details?.subclasses || []).find(sc => sc.name === subclassName) : null;
    const scShortName = scEntry?.shortName || subclassName;
    const subclassTitle = details?.class?.subclassTitle;
    // Only what was taken: an optional feature shows once chosen, and then the feature it replaces
    // doesn't (Primal Awareness for Primeval Awareness). A subclass choice between features (Hunter's
    // Prey) shows the one picked.
    const opt = this._optionalFeatureState(features);
    const pack = typeof ContentPacks !== 'undefined' && subclassName ? ContentPacks.get(className, subclassName) : null;
    const picks = this.lv('subclassChoices', {}) || {};
    const notPicked = new Set();
    (pack?.choices || []).filter(ch => ch.options).forEach(ch => {
      const picked = picks[ContentPacks._choiceKey(className, subclassName, ch.id)];
      if (picked !== undefined) Object.keys(ch.options).forEach(n => { if (n !== picked) notPicked.add(n); });
    });
    // Optional subclass features (Blessed Strikes) show once taken, and then what they replace doesn't.
    const scGone = new Set();
    this._subclassVariants(className, subclassName).filter(sf => opt.isTaken(sf.name)).forEach(sf => {
      const m = (typeof entriesToText === 'function' ? entriesToText(sf.entries) : '').match(/replaces? the ([A-Z][A-Za-z' ]+?) feature/);
      if (m) m[1].split(/,? or |,? and |, /).forEach(n => scGone.add(n.trim()));
    });
    const out = [];
    for (let l = 1; l <= upTo; l++) {
      (features[l] || []).forEach(f => {
        if ((f.isVariant && !opt.isTaken(f.name)) || opt.isReplaced(f.name)) return;
        const isPlaceholder = f.gainsSubclass || /subclass feature/i.test(f.name) || /\bsubclass$/i.test(f.name)
          || (subclassTitle && f.name === subclassTitle);
        if (isPlaceholder && subclassName && details) {
          const scFeatures = (details.subclassFeatures || []).filter(sf =>
            sf.level === l && !sf._inParentList && (
              sf.subclassShortName === scShortName ||
              sf.subclassShortName === subclassName ||
              sf.subclassShortName?.toLowerCase() === scShortName.toLowerCase() ||
              sf.subclassShortName?.toLowerCase() === subclassName.toLowerCase()
            )
          );
          if (scFeatures.length) {
            this._mergeSubclassFeatures(scFeatures, className, subclassName, scShortName)
              .filter(sf => !notPicked.has(sf.name) && !scGone.has(sf.name) && !(sf.isClassFeatureVariant && !opt.isTaken(sf.name)))
              .forEach(sf => {
                const html = sf._mergedHtml || (typeof entriesToHtml === 'function' ? entriesToHtml(sf.entries) : '');
                out.push({ level: l, name: sf.name, html, subclass: true, optional: !!sf.isClassFeatureVariant });
              });
            return;
          }
          // Fallback: UA subclass data (features stored inline in subclass entries)
          const uaFeatures = this._getUASubclassFeatures(subclassName, className, l);
          if (uaFeatures.length) {
            uaFeatures.forEach(sf => out.push({ level: l, name: sf.name, html: sf.html, subclass: true }));
            return;
          }
        }
        out.push({ level: l, feature: f });
      });
    }
    return out;
  },

  // A subclass's optional features (Blessed Strikes, Primal Companion), from the class's data.
  _subclassVariants(className, subclassName) {
    const details = subclassName ? DndData.classDetails?.[className] : null;
    if (!details) return [];
    const scEntry = (details.subclasses || []).find(sc => sc.name === subclassName);
    const names = [scEntry?.shortName, subclassName].filter(Boolean).map(n => String(n).toLowerCase());
    return (details.subclassFeatures || []).filter(sf => sf.isClassFeatureVariant && names.includes(String(sf.subclassShortName || '').toLowerCase()));
  },

  // Which optional class features are taken, and what they replace. An optional feature's later
  // Improvement (Deft Explorer's, at 6th and 10th level) comes with it. A feature it replaces goes,
  // and so do that feature's own later improvements (Natural Explorer's).
  _optionalFeatureState(features, taken = this.lv('optionalFeatures', []) || []) {
    const isTaken = name => taken.includes(name) || (/ Improvement$/.test(name) && taken.includes(name.replace(/ Improvement$/, '')));
    const gone = new Set();
    Object.values(features || {}).flat().forEach(f => {
      if (!f?.isVariant || !isTaken(f.name)) return;
      const m = String(f.html || f.text || '').replace(/<[^>]+>/g, '').match(/replaces? the ([A-Z][A-Za-z' ]+?) feature/);
      if (m) gone.add(m[1].trim());
    });
    const isReplaced = name => {
      if (gone.has(name)) return true;
      const m = String(name).match(/^(.+?) improvements?$/i);
      return !!m && m[1].split(/ and /).every(part => gone.has(part.trim()));
    };
    return { isTaken, isReplaced };
  },

  // Features tab: the optional class features (Tasha's) a class's level has reached and that weren't
  // taken, each with what it replaces, what it does, and a button to take it.
  _renderOptionalFeatureOffers(classes = this._characterClasses()) {
    const box = this.$('full-optfeat-box'), list = this.$('full-optfeat-list');
    if (!box || !list) return;
    const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const taken = this.lv('optionalFeatures', []) || [];
    const offers = classes.flatMap(c => Object.entries((typeof getClassFeaturesByLevel === 'function' && getClassFeaturesByLevel(c.className)) || {})
      .flatMap(([lvl, feats]) => (feats || [])
        .filter(f => f.isVariant && parseInt(lvl) <= c.level && !/ Improvement$/.test(f.name) && !taken.includes(f.name))
        .map(f => ({ c, lvl: parseInt(lvl), f }))))
      // And the subclass's own (Blessed Strikes), once its level is reached.
      .concat(classes.flatMap(c => this._subclassVariants(c.className, c.subclassName)
        .filter(sf => (sf.level || 1) <= c.level && !taken.includes(sf.name))
        .map(sf => ({ c, lvl: sf.level || 1, f: { name: sf.name, html: typeof entriesToHtml === 'function' ? entriesToHtml(sf.entries) : '' } }))));
    box.style.display = offers.length ? '' : 'none';
    list.innerHTML = offers.map(({ c, lvl, f }) => {
      const text = String(f.html || f.text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const replaces = text.match(/replaces? the ([A-Z][A-Za-z' ]+?) feature/)?.[1];
      // What it does: its text after the line that says it's optional (and what it replaces).
      const does = text.replace(/^\d+(st|nd|rd|th)-level \w+ optional (class )?features?(, which replaces the [A-Z][A-Za-z' ]+? feature)?( and works with the [A-Z][A-Za-z' ]+? feature)?\s*/i, '');
      const short = does.length > 230 ? does.slice(0, 227).replace(/\s+\S*$/, '').replace(/[.,;:]+$/, '') + '…' : does;
      return `<div class="feature-entry optfeat-offer">
        <div class="feature-entry-header"><span class="feature-entry-name">${esc(f.name)}</span><span class="feature-entry-level">${esc(c.className)} ${lvl}</span></div>
        <div class="feature-entry-text">${replaces ? `<p class="optfeat-replaces">In place of ${esc(replaces)}.</p>` : ''}<p>${esc(short)}</p>
          <button type="button" class="btn btn-sm feature-entry-change" data-opt-feature="${esc(f.name)}">Use it</button></div>
      </div>`;
    }).join('');
    if (!list._wired) {
      list._wired = true;
      list.addEventListener('click', e => {
        const btn = e.target.closest('[data-opt-feature]');
        if (btn) this._toggleOptionalFeature(btn.dataset.optFeature);
      });
    }
  },

  // Takes an optional class feature (Deft Explorer, in place of Natural Explorer), or puts it down.
  // Its spells, uses and numbers follow, and a choice it asks for (Canny's skill) comes next.
  _toggleOptionalFeature(name) {
    const list = [...(this.lv('optionalFeatures', []) || [])];
    const at = list.indexOf(name);
    if (at >= 0) list.splice(at, 1); else list.push(name);
    this.sv('optionalFeatures', list);
    this._syncFeatureSpells();
    if (typeof ClassResources !== 'undefined') {
      ClassResources.reconcileResources(CharStore.activeData);
      this.sv('resources', CharStore.activeData.resources);
      this.renderResources();
    }
    this.displayClassFeatures(this.lv('charClass', ''));
    this.recalcAll();
    this._toastMsg(at >= 0 ? `You no longer use ${name}.` : `You use ${name} now.`);
    this._promptSubclassChoices();
  },

  // What a class level's Ability Score Improvement became, from the level-up's record: the scores it
  // raised ("Intelligence +2") or the feat taken, as { name, html }. Null when there's no record.
  _asiChoice(className, level) {
    const rec = (this.lv('levelLog', {}) || {})[className]?.[level];
    if (!rec) return null;
    const esc = v => String(v ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    if (rec.feat) {
      const about = typeof getFeatInfo === 'function' ? getFeatInfo(rec.feat)?.description : '';
      return { name: `Feat: ${esc(rec.feat)}`, html: `<div class="cf-choice">Ability Score Improvement, taken as the ${esc(rec.feat)} feat.</div>${about ? `<p>${about}</p>` : ''}` };
    }
    const raised = Object.entries(rec.asi || {}).filter(([, d]) => d > 0);
    if (!raised.length) return null;
    const words = raised.map(([ab, d]) => `${this.ABILITY_NAMES[ab] || ab} +${d}`).join(', ');
    return { name: words, html: `<div class="cf-choice">Ability Score Improvement: ${words}.</div>` };
  },

  // An Ability Score Improvement from before the level-up kept a record: the player says what it was,
  // and that's noted (so it shows by name, and comes off with the level). The scores aren't changed.
  _tellAsiChoice(className, level) {
    const ABS = this.ABILITIES;
    const log = this.lv('levelLog', {}) || {};
    const recordedFeats = new Set(Object.values(log).flatMap(levels => Object.values(levels || {}).map(r => r?.feat).filter(Boolean)));
    const feats = (this.lv('feats', []) || []).map(f => this._featName(f)).filter(n => !this._isFightingStyle(n) && !recordedFeats.has(n));
    const name = ab => this.ABILITY_NAMES[ab];
    const options = [
      ...ABS.map(ab => ({ value: `asi:${ab}:${ab}`, label: `${name(ab)} +2`, group: 'Two points in one score' })),
      ...ABS.flatMap((a, i) => ABS.slice(i + 1).map(b => ({ value: `asi:${a}:${b}`, label: `${name(a)} +1, ${name(b)} +1`, group: 'A point in each of two' }))),
      ...feats.map(f => ({ value: `feat:${f}`, label: f, group: 'A feat you have' })),
    ];
    ChoicePopup.open({
      title: `${className} level ${level}`,
      sections: [{ key: 'asi', label: 'What did this Ability Score Improvement give?', note: 'Your scores stay as they are: this only notes it, so it shows by name and comes off if the level does.', count: 1, selected: [], options }],
      onDone: result => {
        const v = result.asi[0];
        if (!v) return;
        const rec = {};
        if (v.startsWith('feat:')) rec.feat = v.slice(5);
        else {
          const [, a, b] = v.split(':');
          rec.asi = a === b ? { [a]: 2 } : { [a]: 1, [b]: 1 };
        }
        const next = this.lv('levelLog', {}) || {};
        (next[className] ??= {})[level] = { ...(next[className][level] || {}), ...rec };
        this.sv('levelLog', next);
        this.displayClassFeatures(this.lv('charClass', ''));
      },
    });
  },

  // The class features of every class the character has, primary first, on the sheet and on the
  // Features tab. (Level-up calls this once for each class it changed; each call draws them all.)
  displayClassFeatures(className) {
    const classes = this._characterClasses(this.lv('charClass', '') || className);
    if (!classes.length) return;
    const multi = classes.length > 1;
    const enabledOptional = this.lv('optionalFeatures', []) || [];
    const favoredEnemies = this.lv('favoredEnemies', []) || [];
    const favoredTerrains = this.lv('favoredTerrains', []) || [];

    const box = this.$('class-features-box');
    const textEl = this.$('class-features-text');
    const subtitleEl = this.$('class-features-subtitle');
    if (box && textEl) {
      box.style.display = 'block';
      if (subtitleEl) subtitleEl.textContent = `(${classes.map(c => `${c.className} Lv.${c.level}`).join(' · ')})`;
      const items = [];
      const groups = classes.map(c => {
        const start = items.length;
        this._classFeatureEntries(c.className, c.subclassName, c.level).forEach(e => {
          if (!e.feature) { items.push({ level: e.level, name: e.name, html: e.html, subclass: true, cls: c.className, sub: c.subclassName }); return; }
          const f = e.feature;
          let html = f.html || f.text || '';
          // Append chosen Metamagic options to the Metamagic feature tooltip
          if (/^Metamagic$/i.test(f.name)) {
            html = this._appendMetamagicChoices(html, 'Metamagic');
          }
          // Append chosen Favored Enemy / Favored Terrain to their tooltips
          let labelSuffix = '';
          if (/^Favored Enemy$/i.test(f.name) && favoredEnemies.length) {
            html += `<div class="cf-choice">Chosen: ${favoredEnemies.join(', ')}</div>`;
            labelSuffix = ` — ${favoredEnemies.join(', ')}`;
          }
          if (/^Natural Explorer$/i.test(f.name) && favoredTerrains.length) {
            html += `<div class="cf-choice">Chosen terrain: ${favoredTerrains.join(', ')}</div>`;
            labelSuffix = ` — ${favoredTerrains.join(', ')}`;
          }
          if (/^(Additional )?Fighting Style$/i.test(f.name)) {
            const chosen = this._stylesFor(c.className, f.name);
            if (chosen.length) {
              labelSuffix = `: ${chosen.join(', ')}`;
              html += chosen.map(n => `<div class="cf-choice">Chosen: ${n}</div>${typeof getFeatInfo === 'function' && getFeatInfo(n)?.description ? `<p>${getFeatInfo(n).description}</p>` : ''}`).join('');
            }
          }
          // An Ability Score Improvement goes by what it became: the scores raised, or the feat.
          const asi = /^Ability Score Improvement$/i.test(f.name) ? this._asiChoice(c.className, e.level) : null;
          if (asi) html = asi.html + html;
          items.push({ level: e.level, name: asi ? asi.name : f.name + labelSuffix, html, cls: c.className });
        });
        return { c, start, end: items.length };
      });
      if (!items.length) {
        textEl.innerHTML = '<div>No features found.</div>';
      } else {
        const itemHtml = (it, i) =>
          `<div class="cf-item${it.subclass ? ' is-subclass' : ''}" data-cf-idx="${i}" data-level="${it.level}"><span class="cf-level" title="Level ${it.level}">${it.level}</span><span class="cf-name">${it.name}</span></div>`;
        // With more than one class, each gets a heading over its own two columns.
        textEl.innerHTML = groups.map(g => (multi ? `<div class="cf-class" data-cls="${g.c.className}"><span class="cf-class-name">${g.c.className}</span><span class="cf-class-level">Level ${g.c.level}</span></div>` : '')
          + `<div class="cf-two-col">${items.slice(g.start, g.end).map((it, k) => itemHtml(it, g.start + k)).join('')}</div>`).join('');
        // JS-driven tooltips with keyword highlighting
        let tip = null;
        const _highlightTooltip = this._highlightKeywords.bind(this);
        textEl.querySelectorAll('.cf-item').forEach(el => {
          const idx = parseInt(el.dataset.cfIdx);
          const it = items[idx];
          const rawHtml = it?.html;
          if (!rawHtml) return;
          el.addEventListener('mouseenter', () => {
            if (tip) tip.remove();
            tip = document.createElement('div');
            tip.className = 'cf-tooltip cf-feature-tip';
            // The feature's name, then its class and level (and subclass), over what it does.
            const tags = [`${it.cls} · Level ${it.level}`, it.subclass ? it.sub : ''].filter(Boolean).map(t => `<span class="cf-tip-tag">${t}</span>`).join('');
            tip.innerHTML = `<div class="cf-tip-head"><div class="cf-tip-name">${it.name}</div><div class="cf-tip-tags">${tags}</div></div><div class="cf-tip-body">${_highlightTooltip(rawHtml)}</div>`;
            document.body.appendChild(tip);
            const rect = el.getBoundingClientRect();
            const vh = window.innerHeight;
            const vw = window.innerWidth;
            let top = rect.bottom + 4;
            let left = rect.left;
            // Flip above if overflowing bottom
            if (top + tip.offsetHeight > vh) top = rect.top - tip.offsetHeight - 4;
            // Clamp to viewport edges
            top = Math.max(8, Math.min(top, vh - tip.offsetHeight - 8));
            left = Math.max(8, Math.min(left, vw - tip.offsetWidth - 8));
            tip.style.top = top + 'px';
            tip.style.left = left + 'px';
            // Allow mouse to enter tooltip for scrolling
            tip.addEventListener('mouseleave', () => { if (tip) { tip.remove(); tip = null; } });
          });
          el.addEventListener('mouseleave', (e) => {
            // Don't remove if mouse moved onto the tooltip itself
            if (tip && e.relatedTarget && tip.contains(e.relatedTarget)) return;
            if (tip) { tip.remove(); tip = null; }
          });
        });
      }
    }

    const fullEl = this.$('full-class-features');
    const fullSub = this.$('full-class-subtitle');
    if (fullEl) {
      if (fullSub) fullSub.textContent = `(${classes.map(c => c.className).join(' · ')})`;
      fullEl.innerHTML = '';
      classes.forEach(c => {
        // With more than one class, each class's features sit under its own heading.
        let host = fullEl;
        if (multi) {
          host = document.createElement('section');
          host.className = 'features-class';
          host.dataset.cls = c.className;
          host.innerHTML = `<h3 class="features-class-heading"><span class="features-class-name">${c.className}</span><span class="features-class-level">Level ${c.level}${c.subclassName ? ` · ${c.subclassName}` : ''}</span></h3>`;
          fullEl.appendChild(host);
        }
        this._classFeatureEntries(c.className, c.subclassName, 20).forEach(e => {
          const l = e.level;
          const div = document.createElement('div');
          div.dataset.cls = c.className;
          div.dataset.classLevel = c.level;
          if (!e.feature) {
            div.className = 'feature-entry feature-entry-subclass';
            div.style.opacity = l > c.level ? '0.4' : '1';
            div.innerHTML = `
              <div class="feature-entry-header">
                <span class="feature-entry-name">${e.name}</span>
                <span class="feature-entry-level">Level ${l}</span>
                <span class="feature-entry-subclass-badge">${c.subclassName}</span>
                ${e.optional ? '<span class="feature-entry-opt-badge">optional · active</span>' : ''}
              </div>
              <div class="feature-entry-text">${this._highlightSpellText(e.html)}${e.optional
                ? `<button type="button" class="btn btn-sm feature-entry-change" data-opt-feature="${String(e.name).replace(/"/g, '&quot;')}">Stop using it</button>` : ''}</div>`;
            host.appendChild(div);
            return;
          }
          const f = e.feature;
          let featureHtml = f.html || f.text || '';
          if (/^Metamagic$/i.test(f.name)) {
            featureHtml = this._appendMetamagicChoices(featureHtml, 'Metamagic');
          }
          if (/^Favored Enemy$/i.test(f.name) && favoredEnemies.length) {
            featureHtml += `<div class="cf-choice">Chosen: ${favoredEnemies.join(', ')}</div>`;
          }
          if (/^Natural Explorer$/i.test(f.name) && favoredTerrains.length) {
            featureHtml += `<div class="cf-choice">Chosen terrain: ${favoredTerrains.join(', ')}</div>`;
          }
          let nameSuffix = '';
          if (/^(Additional )?Fighting Style$/i.test(f.name)) {
            const chosen = this._stylesFor(c.className, f.name);
            if (chosen.length) {
              nameSuffix = `: ${chosen.join(', ')}`;
              featureHtml += chosen.map(n => `<div class="cf-choice">Chosen: ${n}</div>${typeof getFeatInfo === 'function' && getFeatInfo(n)?.description ? `<p>${getFeatInfo(n).description}</p>` : ''}`).join('');
              if (c === classes[0] && !/^Additional/i.test(f.name)) featureHtml += `<button type="button" class="btn btn-sm feature-entry-change" data-fs-class="${c.className}" data-fs-style="${chosen[0]}">Change fighting style</button>`;
            }
          }
          // An Ability Score Improvement goes by what it became. One from before the level-up kept a
          // record can be told: what's said is noted, and the scores stay as they are.
          let featureName = f.name + nameSuffix;
          if (/^Ability Score Improvement$/i.test(f.name) && l <= c.level) {
            const asi = this._asiChoice(c.className, l);
            if (asi) { featureName = asi.name; featureHtml = asi.html + featureHtml; }
            else featureHtml += `<button type="button" class="btn btn-sm feature-entry-change" data-asi-class="${c.className}" data-asi-level="${l}">Say what you took</button>`;
          }
          // Optional class-feature variants: badge them. One taken can be put down here (its Improvement
          // follows it); those not taken are offered in a box of their own (_renderOptionalFeatureOffers).
          const optActive = f.isVariant && this._optionalFeatureState({}, enabledOptional).isTaken(f.name);
          if (optActive && !/ Improvement$/.test(f.name)) {
            featureHtml += `<button type="button" class="btn btn-sm feature-entry-change" data-opt-feature="${String(f.name).replace(/"/g, '&quot;')}">Stop using it</button>`;
          }
          const optBadge = f.isVariant
            ? `<span class="feature-entry-opt-badge">optional${optActive ? ' · active' : ''}</span>` : '';
          div.className = 'feature-entry';
          div.style.opacity = (l > c.level || (f.isVariant && !optActive)) ? '0.4' : '1';
          div.innerHTML = `
            <div class="feature-entry-header">
              <span class="feature-entry-name">${featureName}</span>
              <span class="feature-entry-level">Level ${l}</span>
              ${optBadge}
            </div>
            <div class="feature-entry-text">${this._highlightSpellText(featureHtml)}</div>`;
          host.appendChild(div);
        });
      });
      this._enhanceFeatureList(this.getLevel());
      this._renderOptionalFeatureOffers(classes);
      if (!fullEl._fsWired) {
        fullEl._fsWired = true;
        fullEl.addEventListener('click', e => {
          const btn = e.target.closest('.feature-entry-change');
          if (!btn) return;
          e.stopPropagation();
          if (btn.dataset.asiClass) { this._tellAsiChoice(btn.dataset.asiClass, parseInt(btn.dataset.asiLevel)); return; }
          if (btn.dataset.optFeature) { this._toggleOptionalFeature(btn.dataset.optFeature); return; }
          this._changeFightingStyle(btn.dataset.fsClass, btn.dataset.fsStyle);
        });
      }
    }
  },

  _openFeatures: new Set(),
  _showLaterFeatures: false,

  _featureKey(entry) {
    return (entry.dataset.cls || '') + '|' + entry.querySelector('.feature-entry-name')?.textContent + '|' + entry.querySelector('.feature-entry-level')?.textContent;
  },

  // Each feature folds to its name; features above your level wait behind a button.
  _enhanceFeatureList(level) {
    const list = this.$('full-class-features');
    if (!list) return;
    list.querySelectorAll('.feature-entry').forEach(entry => {
      const entryLevel = parseInt(entry.querySelector('.feature-entry-level')?.textContent.replace(/\D/g, '')) || 0;
      const dimmed = entry.style.opacity === '0.4';
      entry.style.opacity = '';
      if (entryLevel > (parseInt(entry.dataset.classLevel) || level)) entry.classList.add('feature-entry--later');
      else if (dimmed) entry.classList.add('feature-entry--off');
      const header = entry.querySelector('.feature-entry-header');
      if (!header.querySelector('.feature-entry-gem')) header.insertAdjacentHTML('afterbegin', `<span class="feature-entry-gem" aria-hidden="true">${entryLevel || ''}</span>`);
      header.setAttribute('role', 'button');
      header.tabIndex = 0;
      const open = this._openFeatures.has(this._featureKey(entry));
      entry.classList.toggle('is-open', open);
      header.setAttribute('aria-expanded', String(open));
    });
    this._wireFeatureTools(list);
    this._applyFeatureFilter();
  },

  _setFeatureOpen(entry, open) {
    entry.classList.toggle('is-open', open);
    entry.querySelector('.feature-entry-header').setAttribute('aria-expanded', String(open));
    if (open) this._openFeatures.add(this._featureKey(entry));
    else this._openFeatures.delete(this._featureKey(entry));
  },

  _wireFeatureTools(list) {
    if (list._wired) return;
    list._wired = true;
    const toggle = header => {
      const entry = header.closest('.feature-entry');
      this._setFeatureOpen(entry, !entry.classList.contains('is-open'));
      this._syncFeatureExpand();
    };
    list.addEventListener('click', e => {
      const header = e.target.closest('.feature-entry-header');
      if (header) toggle(header);
    });
    list.addEventListener('keydown', e => {
      const header = e.target.closest('.feature-entry-header');
      if (header && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(header); }
    });
    this.$('features-search')?.addEventListener('input', () => this._applyFeatureFilter());
    this.$('features-later')?.addEventListener('click', () => {
      this._showLaterFeatures = !this._showLaterFeatures;
      this._applyFeatureFilter();
    });
    this.$('features-expand')?.addEventListener('click', () => {
      const shown = this._shownFeatures();
      const open = shown.some(e => !e.classList.contains('is-open'));
      shown.forEach(e => this._setFeatureOpen(e, open));
      this._syncFeatureExpand();
    });
  },

  _shownFeatures() {
    return [...(this.$('full-class-features')?.querySelectorAll('.feature-entry:not([hidden])') || [])];
  },

  _syncFeatureExpand() {
    const btn = this.$('features-expand');
    const shown = this._shownFeatures();
    if (btn) btn.textContent = shown.length && shown.every(e => e.classList.contains('is-open')) ? 'Collapse all' : 'Expand all';
  },

  // A search looks at every level; otherwise later levels follow the button.
  _applyFeatureFilter() {
    const list = this.$('full-class-features');
    if (!list) return;
    const q = (this.$('features-search')?.value || '').trim().toLowerCase();
    const entries = [...list.querySelectorAll('.feature-entry')];
    entries.forEach(entry => {
      const later = entry.classList.contains('feature-entry--later');
      entry.hidden = q ? !entry.textContent.toLowerCase().includes(q) : later && !this._showLaterFeatures;
    });
    list.querySelectorAll('.features-class').forEach(sec => { sec.hidden = !sec.querySelector('.feature-entry:not([hidden])'); });
    const none = this.$('features-none');
    if (none) none.hidden = !q || entries.some(e => !e.hidden);
    list.classList.toggle('is-searching', !!q);
    const btn = this.$('features-later');
    const count = entries.filter(e => e.classList.contains('feature-entry--later')).length;
    if (btn) {
      btn.hidden = !count;
      btn.textContent = this._showLaterFeatures ? 'Hide later levels' : `Show later levels (${count})`;
      btn.setAttribute('aria-pressed', String(this._showLaterFeatures));
    }
    this._syncFeatureExpand();
  },

  // Merge child subclass features into their parent based on LevelUp.SUBCLASS_FEATURE_MERGES.
  // Returns a new array with child features absorbed into the parent's HTML, children removed.
  _mergeSubclassFeatures(scFeatures, className, subclassName, scShortName) {
    if (typeof LevelUp === 'undefined' || !LevelUp.SUBCLASS_FEATURE_MERGES) return scFeatures;
    const toAbsorb = new Set();
    const overrides = {};
    for (const [key, childNames] of Object.entries(LevelUp.SUBCLASS_FEATURE_MERGES)) {
      const colonIdx = key.indexOf(':');
      const secondColon = key.indexOf(':', colonIdx + 1);
      const kClass   = key.slice(0, colonIdx);
      const kSubclass = key.slice(colonIdx + 1, secondColon);
      const kParent  = key.slice(secondColon + 1);
      if (kClass !== className) continue;
      if (kSubclass !== subclassName && kSubclass !== (scShortName || '')) continue;
      const parent = scFeatures.find(sf => sf.name === kParent);
      if (!parent) continue;
      let parentHtml = typeof entriesToHtml === 'function' ? entriesToHtml(parent.entries) : '';
      for (const childName of childNames) {
        const child = scFeatures.find(sf => sf.name === childName);
        if (!child) continue;
        const childHtml = typeof entriesToHtml === 'function' ? entriesToHtml(child.entries) : '';
        parentHtml += `<p><strong>${childName}.</strong></p>${childHtml}`;
        toAbsorb.add(childName);
      }
      overrides[kParent] = parentHtml;
    }
    return scFeatures
      .filter(sf => !toAbsorb.has(sf.name))
      .map(sf => overrides[sf.name] ? { ...sf, _mergedHtml: overrides[sf.name] } : sf);
  },

  // Extract UA subclass features for a given level from inline entries
  _getUASubclassFeatures(subclassName, className, level) {
    const ORDINALS = {1:'1st',2:'2nd',3:'3rd',4:'4th',5:'5th',6:'6th',7:'7th',8:'8th',
      9:'9th',10:'10th',11:'11th',12:'12th',13:'13th',14:'14th',15:'15th',
      16:'16th',17:'17th',18:'18th',19:'19th',20:'20th'};
    const prefix = ORDINALS[level];
    if (!prefix) return [];
    const uaData = window.UA2024_DATA;
    if (!uaData) return [];
    const sc = (uaData.subclass || []).find(s => s.name === subclassName && s.className === className);
    if (!sc) return [];
    const results = [];
    const walk = (entries) => {
      if (!Array.isArray(entries)) return;
      entries.forEach(e => {
        if (typeof e === 'object' && e.type === 'entries') {
          if (e.name && e.name.startsWith(`${prefix} Level:`)) {
            const featureName = e.name.replace(`${prefix} Level:`, '').trim();
            const html = Array.isArray(e.entries) && typeof entriesToHtml === 'function'
              ? entriesToHtml(e.entries) : '';
            results.push({ name: featureName, html });
          } else if (Array.isArray(e.entries)) {
            walk(e.entries);
          }
        }
      });
    };
    (sc.entries || []).forEach(topEntry => {
      if (Array.isArray(topEntry.entries)) walk(topEntry.entries);
    });
    return results;
  },

  // ---- FIGHTING STYLE PICKER (shown when class grants one) ----
  renderFightingStylePicker(info) {
    // Remove any existing picker
    const existing = document.getElementById('fighting-style-picker');
    if (existing) existing.remove();

    if (!info?.fightingStyleLevel) return;
    const level = this.getLevel();
    if (level < info.fightingStyleLevel) return;

    // Check if user already has a fighting style feat
    const feats = this.lv('feats', []);
    const styles = typeof getFightingStyles === 'function' ? getFightingStyles(info.name) : [];
    if (!styles.length) return;
    const hasOne = feats.some(f => styles.some(s => s.name.toLowerCase() === this._featName(f).toLowerCase()));
    if (hasOne) return;

    // Build picker UI
    const box = this.$('class-features-box');
    if (!box) return;

    const picker = document.createElement('div');
    picker.id = 'fighting-style-picker';
    picker.className = 'sheet-box fighting-style-picker';
    picker.innerHTML = `
      <div class="box-title">Choose a Fighting Style</div>
      <p class="fs-picker-desc">Your class gives you a Fighting Style. Choose one:</p>
      <div class="fs-picker-grid"></div>
      <div class="fs-picker-preview"></div>`;

    const grid = picker.querySelector('.fs-picker-grid');
    const preview = picker.querySelector('.fs-picker-preview');

    styles.forEach(f => {
      const btn = document.createElement('button');
      btn.className = 'fs-picker-btn';
      btn.textContent = f.name;
      btn.title = f._src;
      btn.addEventListener('mouseenter', () => {
        const fInfo = typeof getFeatInfo === 'function' ? getFeatInfo(f.name) : null;
        if (fInfo) preview.innerHTML = `<strong>${fInfo.name}</strong>: ${fInfo.description}`;
      });
      btn.addEventListener('click', () => {
        this.addFeat(f.name);
        picker.remove();
      });
      grid.appendChild(btn);
    });

    box.insertAdjacentElement('afterend', picker);
  },

  // ---- SPECIES SELECTION ----
  initRaceSelect() {
    const input = this.$('charRace');
    if (!input) return;
    input.addEventListener('change', () => {
      this.sv('charRace', input.value);
      this.applyRaceSelection(input.value);
      this.populateCharOptsList();
    });
  },

  applyRaceSelection(name, subraceOverride) {
    if (!DndData.loaded) return;
    const info = name ? getRaceInfo(name) : null;
    // No race, or one the rules don't know: what the last race gave comes off.
    if (!info) { this._syncRaceDefenses(null, null); return; }

    // If this race has subraces and none chosen yet, show picker
    const savedSubrace = subraceOverride || this.lv('charSubrace', '');
    if (info.subraces.length > 0 && !savedSubrace) {
      this._syncRaceDefenses(info, null);
      this._showSubracePicker(info);
      return;
    }

    // Merge subrace traits if chosen
    let subraceInfo = null;
    if (savedSubrace && info.subraces.length > 0) {
      subraceInfo = info.subraces.find(sr => sr.name === savedSubrace);
    }

    // Resistances, immunities and vulnerabilities the race gives.
    this._syncRaceDefenses(info, subraceInfo);

    const speedInput = this.$('speed');
    // Walking speed, the lineage's own if it has one. One saved before lineages set it (a Wood Elf at
    // the race's 30) is put right.
    const walk = getRaceSpeeds(info, subraceInfo).walk;
    if (speedInput && (!speedInput.value || (walk !== info.speed && parseInt(speedInput.value) === info.speed))) {
      speedInput.value = walk;
      this.sv('speed', String(walk));
    }

    // Apply fly speed
    if (info.flySpeed) {
      const flyEl = this.$('flySpeed');
      if (flyEl) { flyEl.value = info.flySpeed; this.sv('flySpeed', info.flySpeed); }
    }

    // Apply racial spells
    this._applyRacialSpells(info, savedSubrace);

    // Apply racial spellcasting ability if no class-based one is set
    const racialSpellAb = this.lv('racialSpellAbility', '');
    if (racialSpellAb) {
      const spellAbEl = this.$('spellcastingAbility');
      if (spellAbEl && !spellAbEl.value) {
        spellAbEl.value = racialSpellAb.toLowerCase();
        this.sv('spellcastingAbility', racialSpellAb.toLowerCase());
        this.recalcAll();
      }
    }

    this._renderRaceTraits(info, subraceInfo);
  },

  // A race's resistances, immunities and vulnerabilities go on the sheet by themselves, like a
  // Tiefling's resistance to fire. What the race gave is remembered (raceDefenses: for each list, what
  // it gave and what it added), so another race takes off only what this one added, and one the player
  // took off by hand stays off.
  _syncRaceDefenses(info, subraceInfo) {
    const d = info && typeof getRaceDefenses === 'function' ? getRaceDefenses(info, subraceInfo) : null;
    const choice = this.lv('raceResistChoice', '');
    this._syncGivenDefenses('raceDefenses', {
      resistances: [...(d?.resist || []), ...(d?.resistChoice?.includes(choice) ? [choice] : [])],
      immunities: d?.immune || [],
      vulnerabilities: d?.vulnerable || [],
    });
  },

  // What class features give against damage (Purity of Body, Heart of the Storm), with the level that gives it.
  _syncClassDefenses(cfx = this._classFx()) {
    this._syncGivenDefenses('classDefenses', {
      resistances: cfx.damage.resist.map(d => d.type),
      immunities: cfx.damage.immune.map(d => d.type),
      vulnerabilities: [],
    });
  },

  // Puts what one source gives (recordKey: raceDefenses, classDefenses) on the damage lists, and takes
  // back what it gave and no longer does. One the player had already stays when it goes.
  _syncGivenDefenses(recordKey, want) {
    const known = new Set(this.DAMAGE_TYPES.map(t => t.key));
    const record = { ...(this.lv(recordKey, null) || {}) };
    let changed = false;
    Object.entries(want).forEach(([cat, types]) => {
      const wanted = [...new Set(types.filter(t => known.has(t)))];
      let given = [...(record[cat]?.given || [])];
      let added = [...(record[cat]?.added || [])];
      let list = [...(this.lv(cat, []) || [])];
      const before = JSON.stringify([given, added, list]);
      given.filter(t => !wanted.includes(t)).forEach(t => {
        if (added.includes(t)) list = list.filter(x => x !== t);
        given = given.filter(x => x !== t);
        added = added.filter(x => x !== t);
      });
      wanted.filter(t => !given.includes(t)).forEach(t => {
        given.push(t);
        if (!list.includes(t)) { list.push(t); added.push(t); }
      });
      if (JSON.stringify([given, added, list]) === before) return;
      changed = true;
      record[cat] = { given, added };
      this.sv(cat, list);
    });
    if (!changed) return;
    this.sv(recordKey, record);
    this._updateResistSummary();
  },

  // Whether the race gave this damage type to this list (resistances, immunities, vulnerabilities).
  _raceGave(cat, key) {
    return (this.lv('raceDefenses', null)?.[cat]?.given || []).includes(key);
  },
  // The class feature that gave this damage type to this list (Heart of the Storm), or ''.
  _featureGave(cat, key) {
    if (!(this.lv('classDefenses', null)?.[cat]?.given || []).includes(key)) return '';
    const kind = { resistances: 'resist', immunities: 'immune' }[cat];
    return (this._classFx().damage[kind] || []).filter(d => d.type === key).map(d => d.name).join(', ') || 'a class feature';
  },

  // A Dragonborn's ancestry, chosen (or changed) from the race's traits on the sheet.
  _chooseRaceResist(info, subraceInfo) {
    const defenses = getRaceDefenses(info, subraceInfo);
    if (!defenses.resistChoice) return;
    Wizard.chooseRaceResist(defenses, { dragon: this.lv('draconicAncestry', ''), type: this.lv('raceResistChoice', '') }, (type, dragon) => {
      this.sv('raceResistChoice', type);
      this.sv('draconicAncestry', dragon);
      this.applyRaceSelection(info.name, subraceInfo?.name);
    });
  },

  // The race and lineage the character has now: [info, lineage], or [] with no race.
  _raceAndLineage() {
    const info = typeof getRaceInfo === 'function' ? getRaceInfo(this.lv('charRace', '')) : null;
    if (!info) return [];
    return [info, info.subraces?.find(s => s.name === this.lv('charSubrace', ''))];
  },

  // An eladrin's season, when the race has seasons and one is chosen; otherwise ''.
  _raceSeason(info, subraceInfo) {
    const season = this.lv('eladrinSeason', '');
    return SEASONS.includes(season) && raceSeasons(info, subraceInfo).length ? season : '';
  },

  _setRaceSeason(season) {
    if (!SEASONS.includes(season) || season === this.lv('eladrinSeason', '')) return;
    this.sv('eladrinSeason', season);
    const [info, sr] = this._raceAndLineage();
    if (info) this._renderRaceTraits(info, sr);
  },

  // An eladrin's season, chosen (or changed) from the race's traits on the sheet.
  _chooseRaceSeason(info, subraceInfo) {
    const items = raceSeasons(info, subraceInfo);
    if (!items.length) return;
    const current = this._raceSeason(info, subraceInfo);
    ChoicePopup.open({
      title: 'Season',
      sections: [{
        key: 'season', label: 'Choose 1', count: 1,
        note: 'Your season decides what your Fey Step does besides teleporting, from 3rd level. You can change it when you finish a long rest.',
        selected: current ? [current] : [],
        options: items.map(i => ({ value: i.name, label: i.name, detail: stripTags(i.entry || '') })),
      }],
      onDone: result => this._setRaceSeason(result.season[0]),
    });
  },

  // The class whose list a race's cantrip of your choice comes from (High Elf: Wizard), or ''.
  _raceCantripList(info, subraceInfo) {
    if (!info || typeof parseRacialSpells !== 'function') return '';
    const spells = parseRacialSpells(getLineageSpells(info, subraceInfo), subraceInfo?.name || '', subraceInfo?.entries);
    return spells.cantripPick?.className || '';
  },

  _chooseRaceCantrip(info, subraceInfo) {
    const list = this._raceCantripList(info, subraceInfo);
    if (!list) return;
    const current = this.lv('racialCantripPick', '');
    ChoicePopup.open({
      title: `Cantrip (${list} list)`,
      sections: [{
        key: 'cantrip', label: 'Choose 1', count: 1,
        note: `Your race gives you one cantrip of your choice from the ${list.toLowerCase()} spell list.`,
        selected: current ? [current] : [],
        options: getSpellsForClass(list, '').filter(s => s.level === 0).sort((a, b) => a.name.localeCompare(b.name))
          .map(s => ({ value: s.name, label: s.name, detail: typeof DetailBoard !== 'undefined' ? DetailBoard.shortText(s.entries) : '' })),
      }],
      onDone: result => {
        const name = result.cantrip[0];
        if (!name || name === current) return;
        this.sv('racialCantripPick', name);
        this._applyRacialSpells(info, subraceInfo?.name || '');
        this._renderRaceTraits(info, subraceInfo);
      },
    });
  },

  _applyRacialSpells(info, subraceName) {
    // A chosen subrace/legacy (e.g. Tiefling "Glasya") carries its own spell list that
    // replaces the base race's. Prefer it; fall back to the base race spells (which for
    // Tiefling are the default Asmodeus legacy) only when the subrace defines none.
    const subrace = info.subraces?.find(sr => sr.name === subraceName);
    const addSpells = getLineageSpells(info, subrace);
    if (!addSpells?.length) return;
    const subraceEntries = subrace?.entries;
    const cantripChoice = this.lv('racialCantripChoice', null);
    const racialSpells = parseRacialSpells(addSpells, subraceName, subraceEntries, cantripChoice, this.lv('racialCantripPick', null));
    const level = typeof Multiclass !== 'undefined' ? Multiclass.getTotalLevel() : this.getLevel();

    // What this race grants at this character level, with each spell's real name and level.
    const wanted = new Map();
    const want = (name, always) => {
      if (!name) return;
      const found = DndData.spells?.find(s => s.name.toLowerCase() === name.toLowerCase());
      wanted.set(name.toLowerCase(), {
        name: found?.name || name.replace(/(^|[\s/])(\w)/g, (_, a, b) => a + b.toUpperCase()),
        level: found ? found.level : (always ? 1 : 0),
        known: !!found,
        always,
      });
    };
    racialSpells.cantrips.forEach(name => want(name, false));
    racialSpells.level1.forEach(name => want(name, true));
    if (level >= 3) racialSpells.level3.forEach(name => want(name, true));
    if (level >= 5) racialSpells.level5.forEach(name => want(name, true));

    // Saved racial spells come into line: no duplicates, nothing above this level or from another
    // lineage, and each under its real name and spell level.
    const current = this.lv('charSpells', []) || [];
    const seen = new Set();
    let changed = false;
    const list = [];
    current.forEach(s => {
      if (!s.racial) { list.push(s); return; }
      const key = s.name.toLowerCase();
      const entry = wanted.get(key);
      if (!entry || seen.has(key)) { changed = true; return; }
      seen.add(key);
      if (entry.known && (s.name !== entry.name || s.level !== entry.level)) changed = true;
      list.push(entry.known ? { ...s, name: entry.name, level: entry.level } : s);
    });
    wanted.forEach((entry, key) => {
      // An item giving the same spell doesn't stand in for the race's: the item can go.
      if (list.some(s => s.name.toLowerCase() === key && !s.itemSource)) return;
      changed = true;
      list.push({ name: entry.name, level: entry.level, prepared: true, ...(entry.always && { alwaysPrepared: true }), racial: true });
    });
    if (!changed) return;
    this.sv('charSpells', list);
    this.restoreSpells();
  },

  // Racial spells follow the character's level, up and down.
  _syncRacialSpells() {
    const info = typeof getRaceInfo === 'function' ? getRaceInfo(this.lv('charRace', '')) : null;
    if (info) this._applyRacialSpells(info, this.lv('charSubrace', ''));
  },

  _showSubracePicker(info) {
    const existing = document.getElementById('subrace-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'subrace-modal';
    modal.className = 'levelup-backdrop';
    modal.style.display = 'flex';

    modal.innerHTML = `
      <div class="levelup-modal">
        <div class="levelup-header">
          <h2 class="levelup-title">Choose ${info.name} Lineage</h2>
          <button class="levelup-close" id="subrace-close">&times;</button>
        </div>
        <div class="levelup-body">
          <p style="margin-bottom:0.8rem;font-size:0.9rem;color:var(--ink-faint)">
            This race requires you to choose a subrace or lineage.
          </p>
          ${Wizard._lineageTableHtml(info, null)}
        </div>
        <div class="levelup-footer">
          <button class="btn levelup-btn-cancel" id="subrace-cancel">Cancel</button>
          <button class="btn levelup-btn-confirm" id="subrace-confirm">Confirm</button>
        </div>
      </div>`;

    document.body.appendChild(modal);

    modal.querySelector('#subrace-close').addEventListener('click', () => modal.remove());
    modal.querySelector('#subrace-cancel').addEventListener('click', () => modal.remove());
    const pick = row => {
      modal.querySelectorAll('.wiz-lineage-row').forEach(el => el.classList.toggle('selected', el === row));
    };
    modal.querySelectorAll('.wiz-lineage-row').forEach(row => {
      row.addEventListener('click', () => pick(row));
      row.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(row); }
      });
    });
    modal.querySelector('#subrace-confirm').addEventListener('click', () => {
      const chosen = modal.querySelector('.wiz-lineage-row.selected')?.dataset.lineage;
      if (!chosen) { alert('Please choose a lineage.'); return; }
      this.sv('charSubrace', chosen);
      modal.remove();
      this.applyRaceSelection(info.name, chosen);
    });
  },

  _renderRaceTraits(info, subraceInfo) {
    // Merge subrace physical stats — subrace values take priority over parent race
    const sr = subraceInfo;
    this._raceTraitsArgs = [info, subraceInfo];
    const featDark = typeof FeatRules !== 'undefined' ? FeatRules.sheetEffects(this.lv('feats', [])).darkvision : 0;
    const raceDark = ((sr?.darkvision ?? info.darkvision) || 0) + featDark;
    // Umbral Sight: darkvision of 60 feet, or 30 feet more for someone who has it already. Eyes of
    // Night and Eyes of the Dark: a range, unless the race's is longer.
    const sight = this._classFx().darkvision;
    this._classDarkKey = JSON.stringify(sight);
    const setsRange = sight?.set && sight.set > raceDark;
    const darkvision = !sight ? raceDark : sight.set ? Math.max(raceDark, sight.set) : (raceDark ? raceDark + sight.more : sight.none);
    const darkFrom = !sight || (sight.set && !setsRange) ? '' : setsRange ? ` From ${sight.name}.`
      : (raceDark ? ` ${raceDark} feet from your race, and ${sight.more} more from ${sight.name}.` : ` From ${sight.name}.`);
    const { fly: flySpeed, swim: raceSwim, climb: climbSpeed } = getRaceSpeeds(info, sr);
    const swimSpeed = Math.max(raceSwim, ...this._classFx().swim.map(sw => sw.value));
    const defenses = getRaceDefenses(info, sr);
    const capType = x => x.charAt(0).toUpperCase() + x.slice(1);
    const choice = this.lv('raceResistChoice', '');
    const chosen = defenses.resistChoice?.includes(choice) ? choice : '';
    const resist = [...defenses.resist, ...(chosen ? [chosen] : [])].map(capType);
    const immune = defenses.immune.map(capType);
    const vulnerable = defenses.vulnerable.map(capType);
    // An eladrin's season: Fey Step shows only what that season adds.
    const season = this._raceSeason(info, sr);

    const box = this.$('race-info-box');
    const textEl = this.$('race-traits-text');
    if (box && textEl) {
      box.style.display = 'block';
      const titleEl = box.querySelector('.box-title');
      if (titleEl) titleEl.textContent = `Racial Traits · ${info.name}`;
      const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      // The numbers first, as chips; then each trait as a card.
      const chosenSize = this.lv('charSize', '');
      const stat = (kind, label, value, title = '') => `<span class="trait-stat" data-kind="${kind}"${title ? ` title="${esc(title)}"` : ''}><span class="trait-stat-label">${label}</span><span class="trait-stat-value">${esc(value)}</span></span>`;
      const stats = [stat('size', 'Size', chosenSize || info.size)];
      if (flySpeed) stats.push(stat('fly', 'Fly', `${flySpeed} ft.`));
      if (swimSpeed) stats.push(stat('swim', 'Swim', `${swimSpeed} ft.`));
      if (climbSpeed) stats.push(stat('climb', 'Climb', `${climbSpeed} ft.`));
      if (darkvision) stats.push(stat('darkvision', 'Darkvision', `${darkvision} ft.`, `You see in dim light within ${darkvision} feet as if it were bright, and in darkness as if it were dim light (shades of gray only).${darkFrom}`));
      if (defenses.resistChoice) {
        // A Dragonborn's ancestry: chosen here, and changed here.
        const dragon = chosen ? this.lv('draconicAncestry', '') : '';
        const value = chosen ? `${capType(chosen)}${dragon ? ` · ${dragon} dragon` : ''}` : 'Choose';
        const tip = chosen
          ? `Resistance: you take half damage of this type. Click to change your ${defenses.ancestry ? 'draconic ancestry' : 'resistance'}.`
          : `Choose your ${defenses.ancestry ? 'draconic ancestry: it decides the damage you resist' : 'damage resistance'}.`;
        stats.push(`<button type="button" class="trait-stat is-pick${chosen ? '' : ' is-needed'}" data-kind="resist" id="race-resist-pick" title="${esc(tip)}"><span class="trait-stat-label">${chosen ? 'Resists' : (defenses.ancestry ? 'Ancestry' : 'Resists')}</span><span class="trait-stat-value">${esc(value)}</span></button>`);
      } else if (resist.length) stats.push(stat('resist', 'Resists', resist.join(', '), `Resistance: you take half damage of ${resist.length > 1 ? 'these types' : 'this type'}.`));
      if (immune.length) stats.push(stat('resist', 'Immune', immune.join(', '), `Immunity: you take no damage of ${immune.length > 1 ? 'these types' : 'this type'}.`));
      if (vulnerable.length) stats.push(stat('resist', 'Vulnerable', vulnerable.join(', '), `Vulnerability: you take double damage of ${vulnerable.length > 1 ? 'these types' : 'this type'}.`));
      if (subraceInfo && subraceInfo.name !== STANDARD_SUBRACE) stats.push(stat('lineage', 'Lineage', subraceInfo.name));
      if (raceSeasons(info, subraceInfo).length) {
        const tip = season ? 'Your season decides what Fey Step does. You can change it when you finish a long rest, or here.' : 'Choose your season: it decides what your Fey Step does.';
        stats.push(`<button type="button" class="trait-stat is-pick${season ? '' : ' is-needed'}" data-kind="season" id="race-season-pick" title="${esc(tip)}"><span class="trait-stat-label">Season</span><span class="trait-stat-value">${esc(season || 'Choose')}</span></button>`);
      }
      // "One cantrip of your choice from the wizard spell list": chosen here, and changed here.
      const cantripList = this._raceCantripList(info, sr);
      if (cantripList) {
        const pick = this.lv('racialCantripPick', '');
        const tip = pick ? `Your race's cantrip, from the ${cantripList.toLowerCase()} spell list. Click to change it.` : `Choose a cantrip from the ${cantripList.toLowerCase()} spell list: your race gives you one.`;
        stats.push(`<button type="button" class="trait-stat is-pick${pick ? '' : ' is-needed'}" data-kind="cantrip" id="race-cantrip-pick" title="${esc(tip)}"><span class="trait-stat-label">Cantrip</span><span class="trait-stat-value">${esc(pick || 'Choose')}</span></button>`);
      }
      const parts = [`<div class="trait-stats">${stats.join('')}</div>`];
      // Extract trait names from race entries for the compact box
      const traitEntries = [
        ...(Array.isArray(info.traitsRaw) ? info.traitsRaw : (info._rawEntries || [])),
        ...(subraceInfo?.entries || []),
      ].filter(e => e && typeof e === 'object' && e.name);
      if (!traitEntries.length && info.traitsHtml) {
        // Fallback: parse trait names from entries on the actual race object
        const raceObj = DndData?.races?.find(r => r.name === info.name);
        if (raceObj?.entries) {
          raceObj.entries.filter(e => e && typeof e === 'object' && e.name).forEach(e => traitEntries.push(e));
        }
        if (subraceInfo) {
          // Also get subrace entries from the versions/subraces data
          const srObj = raceObj?._versions?.find(v => v.name === subraceInfo.name)
            || DndData?.subraces?.find(sr => sr.name === subraceInfo.name && sr.raceName === info.name);
          if (srObj?.entries) srObj.entries.filter(e => e && typeof e === 'object' && e.name).forEach(e => traitEntries.push(e));
        }
      }
      // Skip traits that are already represented by stats above
      const skipNames = /^(creature type|size|darkvision|speed)$/i;
      // A SCAG half-elf's descent takes its variant feature in place of Skill Versatility (which it shows itself, if chosen).
      const replacedByVariant = (subraceInfo?.entries || []).some(e => /^Variant Feature;/.test(e?.name || ''));
      const shownTraits = traitEntries.filter(e => e.name && !skipNames.test(e.name) && !(replacedByVariant && e.name === 'Skill Versatility'))
        .map(e => season ? { ...e, entries: withSeason(e.entries, season) } : e);
      const textOf = e => (e.entries || []).map(x => {
        if (typeof x === 'string') return stripTags(x);
        if (Array.isArray(x?.items)) return x.items.map(i => stripTags(typeof i === 'string' ? i : (i?.name && i?.entry ? `${i.name}: ${i.entry}` : i?.entry || i?.name || ''))).join('; ');
        return '';
      }).join(' ').trim();
      // A card per trait: its first sentence, and the rest folded away.
      const card = e => {
        const text = textOf(e);
        const first = text.match(/^.*?[.!?](?=\s+[A-Z(]|$)/)?.[0] || text;
        const rest = text.slice(first.length).trim();
        return `<div class="trait-card"><div class="trait-name">${esc(e.name)}</div>${first ? `<p class="trait-sum">${esc(first)}</p>` : ''}${rest ? `<details class="trait-more"><summary>More</summary><p>${esc(rest)}</p></details>` : ''}</div>`;
      };
      // Age, alignment and languages are background; they fold together at the end.
      const lore = /^(age|alignment|languages?)$/i;
      const core = shownTraits.filter(e => !lore.test(e.name));
      const about = shownTraits.filter(e => lore.test(e.name));
      if (core.length) parts.push(`<div class="trait-list">${core.map(card).join('')}</div>`);
      if (about.length) parts.push(`<details class="trait-lore"><summary>${about.map(e => esc(e.name)).join(' · ')}</summary><div class="trait-list">${about.map(card).join('')}</div></details>`);
      textEl.innerHTML = parts.join('');
      textEl.querySelector('#race-resist-pick')?.addEventListener('click', () => this._chooseRaceResist(info, subraceInfo));
      textEl.querySelector('#race-season-pick')?.addEventListener('click', () => this._chooseRaceSeason(info, subraceInfo));
      textEl.querySelector('#race-cantrip-pick')?.addEventListener('click', () => this._chooseRaceCantrip(info, subraceInfo));
    }

    const fullEl = this.$('full-race-traits');
    if (fullEl) {
      fullEl.innerHTML = '';

      // Base race entry
      const div = document.createElement('div');
      div.className = 'feature-entry';
      let statsHtml = `<p><strong>Size:</strong> ${this.lv('charSize', '') || info.size}`;
      if (flySpeed) statsHtml += ` &nbsp;|&nbsp; <strong>Fly:</strong> ${flySpeed} ft.`;
      if (swimSpeed) statsHtml += ` &nbsp;|&nbsp; <strong>Swim:</strong> ${swimSpeed} ft.`;
      if (climbSpeed) statsHtml += ` &nbsp;|&nbsp; <strong>Climb:</strong> ${climbSpeed} ft.`;
      if (darkvision) statsHtml += ` &nbsp;|&nbsp; <strong>Darkvision:</strong> ${darkvision} ft.`;
      if (resist.length) statsHtml += `</p><p><strong>Resistances:</strong> ${resist.join(', ')}`;
      if (immune.length) statsHtml += `</p><p><strong>Immunities:</strong> ${immune.join(', ')}`;
      if (vulnerable.length) statsHtml += `</p><p><strong>Vulnerabilities:</strong> ${vulnerable.join(', ')}`;
      statsHtml += '</p>';
      div.innerHTML = `
        <div class="feature-entry-header">
          <span class="feature-entry-name">${info.name}</span>
          <span class="feature-entry-level">${info.src}</span>
        </div>
        <div class="feature-entry-text">${this._highlightSpellText(statsHtml + ((season ? entriesToHtml(withSeason(info.traitsRaw, season)) : info.traitsHtml) || ''))}</div>`;
      fullEl.appendChild(div);

      // Subrace entry
      if (subraceInfo) {
        const srDiv = document.createElement('div');
        srDiv.className = 'feature-entry';
        srDiv.innerHTML = `
          <div class="feature-entry-header">
            <span class="feature-entry-name">${subraceInfo.name} Lineage</span>
            <span class="feature-entry-level">${subraceInfo._src || info.src}</span>
          </div>
          <div class="feature-entry-text">${this._highlightSpellText(entriesToHtml(withSeason(subraceInfo.entries, season)))}</div>`;
        fullEl.appendChild(srDiv);
      }
    }
  },

  // ---- BACKGROUND SELECTION ----
  initBackgroundSelect() {
    const input = this.$('charBackground');
    if (!input) return;
    input.addEventListener('change', () => {
      this.sv('charBackground', input.value);
      this.applyBackgroundSelection(input.value);
    });
  },

  applyBackgroundSelection(name) {
    if (!name || !DndData.loaded) return;
    const info = getBackgroundInfo(name);
    if (!info) return;

    // Track background changes to clean up the old one
    const prevBg = this.lv('_appliedBg', '');
    const isNewBg = prevBg !== name;
    if (isNewBg) {
      // The feat the old background gave goes with it.
      if (prevBg) (this.lv('feats', []) || []).filter(f => f && typeof f === 'object' && f.background === prevBg).forEach(f => this.removeFeat(f));
      this.sv('_appliedBg', name);
      // And the new one's is chosen now (a Wildspacer's Tough, a Rewarded's one of three).
      if (prevBg && this._bgFeatOptions(name).length && !this._bgFeatHeld(name)) setTimeout(() => this._chooseBgFeat(name), 0);
    }

    // Apply skill proficiency via 3-state toggle
    const skillMap = {};
    this.SKILLS.forEach(s => skillMap[s.label.toLowerCase()] = s.key);
    Object.keys(info.skillProf).forEach(sk => {
      const key = skillMap[sk.toLowerCase()];
      if (key) {
        const toggle = this.qs(`.skill-state-toggle[data-skill="${key}"]`);
        if (toggle && parseInt(toggle.dataset.state || '0') < 1) {
          toggle.dataset.state = '1';
          this.sv(`skillProf_${key}`, true);
          this.sv(`skillExpert_${key}`, false);
        }
      }
    });

    // Store background tool & language proficiencies, then refresh display
    if (isNewBg) {
      // Tool proficiencies → go to skills list, not the textarea
      const toolKeys = Object.keys(info.toolProf);
      const fixedTools = toolKeys.filter(k => k !== 'choose' && info.toolProf[k] === true);
      const chooseTools = info.toolProf.choose;
      const allTools = [...fixedTools];
      if (chooseTools) {
        const count = chooseTools.count || 1;
        for (let i = 0; i < count; i++) allTools.push(`Tool (choose ${i + 1})`);
      }
      // Preserve class-chosen tools (e.g. Monk's artisan/instrument choice) so they aren't lost
      const classChosenTools = this.lv('_classToolChoices', []).filter(Boolean);
      classChosenTools.forEach(t => { if (!allTools.some(x => x.toLowerCase() === t.toLowerCase())) allTools.push(t); });
      // Preserve fixed class tool profs (e.g. Rogue's Thieves' Tools)
      const classFixedTools = this.lv('classFixedToolProf', []).filter(Boolean);
      classFixedTools.forEach(t => { if (!allTools.some(x => x.toLowerCase() === t.toLowerCase())) allTools.push(t); });
      this.sv('toolProficiencies', allTools);
      this.buildToolProficiencies();

      // Languages → store for textarea
      if (typeof parseLanguageProf === 'function') {
        const lang = parseLanguageProf(info.languageProf);
        this.sv('bgLanguages', { fixed: lang.fixed, chooseCount: lang.chooseCount });
      } else {
        this.sv('bgLanguages', { fixed: [], chooseCount: 0 });
      }
      this.refreshProfLanguages();
    }

    // Look up flavor text from the fluff file (matched by name + source)
    const bgNameMatch = name.match(/^(.+?)\s+—\s+(.+)$/);
    const bgBaseName = bgNameMatch ? bgNameMatch[1] : name;
    const rawBg = DndData.backgrounds.find(b => b.name === name) ||
      (bgNameMatch ? DndData.backgrounds.find(b => b.name === bgBaseName && b._src === bgNameMatch[2]) : null);
    const fluff = (DndData.backgroundFluff || []).find(f =>
      f.name === bgBaseName && f.source === rawBg?.source
    );
    const flavorHtml = typeof entriesToHtml === 'function'
      ? entriesToHtml(fluff?.entries || [])
      : (fluff?.entries || []).map(e => typeof e === 'string' ? `<p>${stripTags(e)}</p>` : '').join('');

    // Chronicle tab: flavor text only
    const box = this.$('bg-flavor-box');
    const textEl = this.$('bg-flavor-text');
    const titleEl = this.$('bg-flavor-title');
    if (box && textEl) {
      // Shown only with a story to tell.
      box.style.display = flavorHtml ? 'block' : 'none';
      if (titleEl) titleEl.textContent = `Background: ${name}`;
      textEl.innerHTML = flavorHtml;
    }

    // Features tab: what the background gives, skipping the proficiency summary list
    const featuresBox = this.$('full-background-box');
    const featuresEl = this.$('full-background-text');
    if (featuresBox && featuresEl) {
      const named = (rawBg?.entries || []).filter(e => e && typeof e === 'object' && e.name);
      featuresBox.style.display = rawBg ? '' : 'none';
      featuresEl.innerHTML = this._bgFeatChipHtml(name) + named.map((e, i) => `<details class="bg-entry"${i === 0 ? ' open' : ''}><summary class="bg-entry-name">${stripTags(e.name)}</summary>`
        + `<div class="bg-entry-text">${typeof entriesToHtml === 'function' ? entriesToHtml(e.entries) : `<p>${entriesToText(e.entries)}</p>`}</div></details>`).join('');
      featuresEl.querySelector('#bg-feat-pick')?.addEventListener('click', () => this._chooseBgFeat(name));
    }

    this.recalcAll();
  },

  // ---- CHAR OPTIONS SYSTEM ----
  initCharOptions() {
    const addBtn = this.$('btn-add-charopt');
    const searchInput = this.$('charopt-search');
    if (addBtn && searchInput) {
      addBtn.addEventListener('click', () => {
        const name = searchInput.value.trim();
        if (!name) return;
        this.addCharOption(name);
        searchInput.value = '';
      });
    }

    // Type filter buttons
    this.qsa('.charopt-filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.qsa('.charopt-filter-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this._currentCharOptFilter = btn.dataset.type;
        this.renderCharOptions();
      });
    });

    this._currentCharOptFilter = '';
  },

  addCharOption(name) {
    const match = DndData.charOptions.find(o => o.name.toLowerCase() === name.toLowerCase());
    const actualName = match ? match.name : name;
    const opts = this.lv('charOptions', []);
    if (opts.includes(actualName)) return;
    opts.push(actualName);
    this.sv('charOptions', opts);
    this.renderCharOptions();
    // If this option grants an attack, add it automatically
    if (match?._grantsAttack) {
      const atk = match._grantsAttack;
      const attacks = this.lv('attacks', []);
      if (!attacks.some(a => a.name === atk.name)) {
        attacks.push({ ...atk });
        this.sv('attacks', attacks);
        this.buildAttacks();
      }
    }
  },

  removeCharOption(name) {
    const match = DndData.charOptions.find(o => o.name === name);
    const opts = this.lv('charOptions', []).filter(o => o !== name);
    this.sv('charOptions', opts);
    this.renderCharOptions();
    // Remove the granted attack if present
    if (match?._grantsAttack) {
      const atkName = match._grantsAttack.name;
      const attacks = this.lv('attacks', []).filter(a => a.name !== atkName);
      this.sv('attacks', attacks);
      this.buildAttacks();
    }
  },

  restoreCharOptions() { this.renderCharOptions(); },

  initPortrait() {
    const img = this.$('portrait-img');
    const placeholder = this.$('portrait-placeholder');
    const fileInput = this.$('portrait-file');
    const uploadBtn = this.$('portrait-upload-btn');
    const clearBtn = this.$('portrait-clear-btn');
    const portrait = this.$('chronicle-portrait');
    if (!img || !fileInput) return;

    const saved = this.lv('portraitData', '');
    if (saved) {
      img.src = saved;
      img.style.display = 'block';
      if (placeholder) placeholder.style.display = 'none';
      if (clearBtn) clearBtn.style.display = '';
    }

    const applyImage = dataUrl => {
      img.src = dataUrl;
      img.style.display = 'block';
      if (placeholder) placeholder.style.display = 'none';
      if (clearBtn) clearBtn.style.display = '';
      this.sv('portraitData', dataUrl);
    };

    fileInput.addEventListener('change', () => {
      const file = fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      // The picture opens in an editor first, to move, zoom and turn it.
      reader.onload = e => this._openPortraitEditor(e.target.result, applyImage);
      reader.readAsDataURL(file);
      fileInput.value = '';
    });

    if (uploadBtn) uploadBtn.addEventListener('click', () => fileInput.click());
    if (portrait) portrait.addEventListener('click', () => fileInput.click());

    if (clearBtn) clearBtn.addEventListener('click', e => {
      e.stopPropagation();
      img.src = '';
      img.style.display = 'none';
      if (placeholder) placeholder.style.display = '';
      clearBtn.style.display = 'none';
      this.sv('portraitData', '');
      fileInput.value = '';
    });
  },

  // Move, zoom and turn a picture inside the portrait's circle, then keep a square crop of it.
  _openPortraitEditor(src, done) {
    document.getElementById('portrait-editor')?.remove();
    const img = new Image();
    img.onload = () => {
      const modal = document.createElement('div');
      modal.id = 'portrait-editor';
      modal.className = 'levelup-backdrop portrait-backdrop';
      modal.style.display = 'flex';
      modal.innerHTML = `
        <div class="levelup-modal portrait-modal" role="dialog" aria-modal="true" aria-labelledby="portrait-editor-title" style="max-width:420px;height:auto">
          <div class="levelup-header">
            <h2 class="levelup-title" id="portrait-editor-title">Portrait</h2>
            <button class="levelup-close" data-act="cancel" aria-label="Close">&times;</button>
          </div>
          <div class="levelup-body">
            <div class="portrait-stage"><canvas class="portrait-canvas" width="280" height="280" aria-label="Drag to move the picture"></canvas></div>
            <p class="portrait-hint">Drag to move it. Scroll or use the slider to zoom.</p>
            <label class="portrait-control"><span>Zoom</span><input type="range" class="portrait-zoom" min="1" max="4" step="0.01" value="1" aria-label="Zoom"></label>
            <div class="portrait-control portrait-turns">
              <button type="button" class="portrait-turn" data-turn="-90" title="Turn left" aria-label="Turn left">⟲</button>
              <input type="range" class="portrait-tilt" min="-45" max="45" step="1" value="0" aria-label="Tilt">
              <button type="button" class="portrait-turn" data-turn="90" title="Turn right" aria-label="Turn right">⟳</button>
            </div>
          </div>
          <div class="levelup-footer">
            <button class="btn levelup-btn-cancel" data-act="reset">Reset</button>
            <button class="btn levelup-btn-cancel" data-act="cancel">Cancel</button>
            <button class="btn levelup-btn-confirm" data-act="save">Use this portrait</button>
          </div>
        </div>`;
      document.body.appendChild(modal);
      const canvas = modal.querySelector('.portrait-canvas');
      const zoomIn = modal.querySelector('.portrait-zoom');
      const tiltIn = modal.querySelector('.portrait-tilt');
      const size = 280;
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      canvas.width = canvas.height = size * dpr;
      const state = { zoom: 1, turn: 0, tilt: 0, x: 0, y: 0 };
      // Paint the picture so it always fills the square, however it's turned.
      const paint = (ctx, px, overlay) => {
        const angle = (state.turn + state.tilt) * Math.PI / 180;
        const bw = Math.abs(img.width * Math.cos(angle)) + Math.abs(img.height * Math.sin(angle));
        const bh = Math.abs(img.width * Math.sin(angle)) + Math.abs(img.height * Math.cos(angle));
        const scale = Math.max(px / bw, px / bh) * state.zoom;
        const k = px / size;
        ctx.save();
        ctx.clearRect(0, 0, px, px);
        ctx.fillStyle = '#1a1410';
        ctx.fillRect(0, 0, px, px);
        ctx.translate(px / 2 + state.x * k, px / 2 + state.y * k);
        ctx.rotate(angle);
        ctx.drawImage(img, -img.width * scale / 2, -img.height * scale / 2, img.width * scale, img.height * scale);
        ctx.restore();
        if (overlay) {
          ctx.save();
          ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
          ctx.beginPath();
          ctx.rect(0, 0, px, px);
          ctx.arc(px / 2, px / 2, px / 2 - 2 * k, 0, Math.PI * 2, true);
          ctx.fill('evenodd');
          ctx.strokeStyle = 'rgba(214, 178, 94, 0.9)';
          ctx.lineWidth = 2 * k;
          ctx.beginPath();
          ctx.arc(px / 2, px / 2, px / 2 - 2 * k, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      };
      const draw = () => paint(canvas.getContext('2d'), size * dpr, true);
      draw();
      zoomIn.addEventListener('input', () => { state.zoom = parseFloat(zoomIn.value); draw(); });
      tiltIn.addEventListener('input', () => { state.tilt = parseFloat(tiltIn.value); draw(); });
      canvas.addEventListener('wheel', e => {
        e.preventDefault();
        state.zoom = Math.min(4, Math.max(1, state.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)));
        zoomIn.value = state.zoom;
        draw();
      }, { passive: false });
      let drag = null;
      canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX - state.x, y: e.clientY - state.y }; canvas.setPointerCapture(e.pointerId); });
      canvas.addEventListener('pointermove', e => { if (!drag) return; state.x = e.clientX - drag.x; state.y = e.clientY - drag.y; draw(); });
      canvas.addEventListener('pointerup', () => { drag = null; });
      canvas.addEventListener('pointercancel', () => { drag = null; });
      const close = () => modal.remove();
      modal.addEventListener('click', e => {
        if (e.target === modal) { close(); return; }
        const turn = e.target.closest('.portrait-turn');
        if (turn) { state.turn = (state.turn + parseInt(turn.dataset.turn) + 360) % 360; draw(); return; }
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'cancel') close();
        else if (act === 'reset') { Object.assign(state, { zoom: 1, turn: 0, tilt: 0, x: 0, y: 0 }); zoomIn.value = 1; tiltIn.value = 0; draw(); }
        else if (act === 'save') {
          const out = document.createElement('canvas');
          out.width = out.height = 512;
          paint(out.getContext('2d'), 512, false);
          done(out.toDataURL('image/jpeg', 0.9));
          close();
        }
      });
      modal.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
      modal.querySelector('[data-act="save"]').focus();
    };
    img.src = src;
  },

  renderCharOptions() {
    const container = this.$('charopts-container');
    const fullList = this.$('full-charopts-list');
    if (!container) return;
    container.innerHTML = '';
    if (fullList) fullList.innerHTML = '';

    const opts = this.lv('charOptions', []);
    const filter = this._currentCharOptFilter || '';

    opts.forEach(name => {
      const info = typeof getCharOptionInfo === 'function' ? getCharOptionInfo(name) : null;
      if (filter && info && info.typeCode !== filter) return;

      const desc = info?.description || '';
      const card = document.createElement('div');
      card.className = 'feat-card charopt-card';
      card.innerHTML = `
        <div class="feat-card-header">
          <div class="feat-card-meta">
            <span class="feat-card-name">${name}</span>
            <span class="feat-card-cat charopt-type-badge" data-type="${info?.typeCode || ''}">${info?.typeName || 'Custom'}${info?.src ? ' — ' + info.src : ''}</span>
          </div>
          <div class="feat-card-actions">
            ${desc ? `<button class="feat-card-toggle" title="Expand description">▶</button>` : ''}
            <button class="feat-card-del" title="Remove">✕</button>
          </div>
        </div>
        ${desc ? `<div class="feat-card-body" style="display:none"><div class="feat-card-desc">${desc}</div></div>` : ''}`;
      if (desc) {
        const toggle = card.querySelector('.feat-card-toggle');
        const body = card.querySelector('.feat-card-body');
        toggle.addEventListener('click', () => {
          const open = body.style.display !== 'none';
          body.style.display = open ? 'none' : 'block';
          toggle.textContent = open ? '▶' : '▼';
          toggle.classList.toggle('open', !open);
        });
      }
      card.querySelector('.feat-card-del').addEventListener('click', () => this.removeCharOption(name));
      container.appendChild(card);

      if (fullList) {
        const entry = document.createElement('div');
        entry.className = 'feature-entry';
        entry.innerHTML = `
          <div class="feature-entry-header">
            <span class="feature-entry-name">${name}</span>
            <span class="feature-entry-level charopt-type-badge" data-type="${info?.typeCode || ''}">${info?.typeName || 'Custom'}</span>
            ${info?.src ? `<span class="feature-entry-level">${info.src}</span>` : ''}
          </div>
          <div class="feature-entry-text">${this._highlightSpellText(info?.description || '(No data found — check the source book)')}</div>`;
        fullList.appendChild(entry);
      }
    });

    if (fullList && !opts.length) {
      fullList.innerHTML = '<div style="color:var(--ink-faint);font-size:0.82rem">No character options added.</div>';
    }
  },

  populateCharOptsList() {
    const datalist = this.$('charopt-list');
    if (!datalist) return;
    datalist.innerHTML = '';
    const currentRace = (this.lv('charRace', '') || '').toLowerCase();
    DndData.charOptions.forEach(opt => {
      if (opt._requiresRace && opt._requiresRace.toLowerCase() !== currentRace) return;
      const o = document.createElement('option');
      o.value = opt.name;
      o.textContent = `${opt.name} — ${opt._typeName} — ${opt._src}`;
      datalist.appendChild(o);
    });
  },

  // ---- FEAT SYSTEM ----
  initFeatSystem() {
    this.$('btn-add-feat')?.addEventListener('click', () => {
      FeatUI.openModal({ char: this._featCharacter(), onConfirm: picked => this.addFeat(picked) });
    });
  },

  _featCharacter() { return FeatRules.characterOf(CharStore.activeData); },
  _featGet() { return k => this.lv(k, undefined); },
  _featSet() { return (k, v) => this.sv(k, v); },

  // Everything on the sheet a feat can change.
  _afterFeatChange() {
    this.ABILITIES.forEach(ab => {
      const el = this.$(ab);
      if (el) el.value = this.lv(ab, el.value);
    });
    FeatRules.syncSpells(this._featGet(), this._featSet());
    FeatRules.syncHitPoints(CharStore.activeData, this._featGet(), this._featSet());
    ['hpMax', 'hpCurrent'].forEach(k => {
      const el = this.$(k);
      if (el) el.value = this.lv(k, el.value);
    });
    ClassResources.reconcileResources(CharStore.activeData);
    this.sv('resources', CharStore.activeData.resources);
    this.buildSkills();
    this.buildSaves();
    this.buildAttacks();
    this.refreshProfLanguages();
    this._updateResistSummary();
    this.renderResources();
    if (typeof DndData !== 'undefined' && DndData.spells) this.restoreSpells();
    this.renderFeats();
    // A feat can change what the race's chips say (Keenness of the Stone Giant's darkvision).
    const [raceInfo, raceSub] = this._raceAndLineage();
    if (raceInfo) this._renderRaceTraits(raceInfo, raceSub);
    this.recalcAll();
  },

  // Helper: extract feat name from string or object
  _featName(f) { return typeof f === 'string' ? f : f.name; },

  // ---- A BACKGROUND'S FEAT ----
  // The feat a background gives, or the ones it lets you choose from (Rewarded, Ruined).
  _bgFeatOptions(name = this.lv('charBackground', '')) {
    if (!name || typeof getBackgroundInfo !== 'function') return [];
    return (getBackgroundInfo(name)?.featOptions || []).filter(n => typeof FeatRules !== 'undefined' && FeatRules.find(n));
  },

  // The feat the character has from it: tagged with the background, or one of its feats taken some other way.
  _bgFeatHeld(name = this.lv('charBackground', '')) {
    const options = this._bgFeatOptions(name);
    const feats = this.lv('feats', []) || [];
    return feats.find(f => f && typeof f === 'object' && f.background === name)
      || feats.find(f => options.includes(this._featName(f))) || null;
  },

  // A chip at the top of the background's features: the feat, or a call to choose it.
  _bgFeatChipHtml(name) {
    if (!this._bgFeatOptions(name).length) return '';
    const held = this._bgFeatHeld(name);
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const tip = held ? `${this._featName(held)}, from your background. It's on your Feats list.` : `Your background gives you a feat: ${this._bgFeatOptions(name).join(' or ')}. Choose it here.`;
    return `<div class="trait-stats"><button type="button" class="trait-stat is-pick${held ? '' : ' is-needed'}" data-kind="feat" id="bg-feat-pick" title="${esc(tip)}"${held ? ' disabled' : ''}><span class="trait-stat-label">Feat</span><span class="trait-stat-value">${esc(held ? this._featName(held) : 'Choose')}</span></button></div>`;
  },

  _chooseBgFeat(name = this.lv('charBackground', '')) {
    const only = this._bgFeatOptions(name);
    if (!only.length || this._bgFeatHeld(name) || typeof FeatUI === 'undefined') return;
    FeatUI.openModal({
      char: this._featCharacter(), only,
      title: only.length > 1 ? `${name.replace(/\s+—.*$/, '')}: choose a feat` : `${name.replace(/\s+—.*$/, '')} gives you ${only[0]}`,
      onConfirm: picked => {
        this.addFeat({ ...picked, background: name });
        this.applyBackgroundSelection?.(name);
      },
    });
  },

  addFeat(nameOrObj) {
    const asked = typeof nameOrObj === 'string' ? { name: nameOrObj } : nameOrObj;
    const feat = FeatRules.find(asked.name);
    const canonical = feat?.name || asked.name;
    const held = this.lv('feats', []).some(f => this._featName(f).toLowerCase() === canonical.toLowerCase());
    if (held && !FeatRules.isRepeatable(feat)) return;
    // Applied first: a feat can add other entries, like a Fighting Style.
    const entry = FeatRules.apply({ ...asked, name: canonical }, this._featGet(), this._featSet());
    this.sv('feats', [...this.lv('feats', []), feat ? entry : canonical]);
    this._afterFeatChange();
  },

  addFeatByName(name) { this.addFeat(name); },

  removeFeat(nameOrObj) {
    const feats = this.lv('feats', []);
    const name = this._featName(nameOrObj);
    const exact = feats.findIndex(f => JSON.stringify(f) === JSON.stringify(nameOrObj));
    const at = exact >= 0 ? exact : feats.findIndex(f => this._featName(f) === name);
    if (at < 0) return;
    FeatRules.undo(feats[at], this._featGet(), this._featSet());
    // Undoing can change the list too, so read it again.
    const list = this.lv('feats', []);
    const place = list.findIndex(f => JSON.stringify(f) === JSON.stringify(feats[at]));
    if (place >= 0) list.splice(place, 1);
    this.sv('feats', list);
    this._afterFeatChange();
  },

  // Change a feat's choices: what it gave goes back, then the new choices apply.
  _editFeat(entry) {
    const stored = typeof entry === 'string' ? { name: entry, choices: {} } : entry;
    FeatUI.openModal({
      char: FeatRules.withoutEntry(this._featCharacter(), stored),
      entry: stored,
      onConfirm: picked => {
        FeatRules.undo(stored, this._featGet(), this._featSet());
        const next = FeatRules.apply({ name: stored.name, choices: picked.choices, ...(stored.background && { background: stored.background }) }, this._featGet(), this._featSet());
        const list = this.lv('feats', []);
        list[list.findIndex(f => JSON.stringify(f) === JSON.stringify(entry))] = next;
        this.sv('feats', list);
        this._afterFeatChange();
      },
    });
  },

  restoreFeats() { this.renderFeats(); },

  renderFeats() {
    const container = this.$('feats-container');
    const fullList = this.$('full-feats-list');
    if (!container) return;
    container.innerHTML = '';
    if (fullList) fullList.innerHTML = '';

    const feats = this.lv('feats', []);
    feats.forEach((entry, idx) => {
      const name = this._featName(entry);
      // A Fighting Style shows with the class feature that gave it, not as a feat.
      if (this._isFightingStyle(name)) return;
      const featObj = typeof entry === 'object' ? entry : null;
      const info = typeof getFeatInfo === 'function' ? getFeatInfo(name) : null;
      const desc = info?.description || '';
      const card = document.createElement('div');
      card.className = 'feat-card';

      // What was picked, and whether anything is still to pick.
      const feat = typeof FeatRules !== 'undefined' ? FeatRules.find(name) : null;
      const choices = feat ? FeatRules.getChoices(feat, featObj?.choices || {}, FeatRules.withoutEntry(this._featCharacter(), featObj)) : [];
      const picked = feat ? FeatRules.summary(featObj || name) : [];
      const needsPick = !!feat && !FeatRules.isComplete(feat, FeatRules.normalize(feat, featObj?.choices || {}, FeatRules.withoutEntry(this._featCharacter(), featObj)), FeatRules.withoutEntry(this._featCharacter(), featObj));
      const choicesHtml = (picked.length || choices.length) ? `<div class="feat-spell-choices">
          ${picked.map(p => `<span class="feat-spell-tag">${p}</span>`).join('')}
          ${needsPick ? '<span class="feat-spell-needed">Choices to make</span>' : ''}
          ${choices.length ? `<button class="feat-spell-edit-btn" title="Change this feat's choices">${needsPick ? 'Choose' : 'Change'}</button>` : ''}
        </div>` : '';

      card.innerHTML = `
        <div class="feat-card-header">
          <div class="feat-card-meta">
            <span class="feat-card-name">${info?.name || name}</span>
            ${info?.category ? `<span class="feat-card-cat">${info.category}</span>` : ''}
          </div>
          <div class="feat-card-actions">
            ${desc ? `<button class="feat-card-toggle" title="Expand description">▶</button>` : ''}
            <button class="feat-card-del" title="Remove">✕</button>
          </div>
        </div>
        ${choicesHtml}
        ${desc ? `<div class="feat-card-body" style="display:none"><div class="feat-card-desc">${desc}</div></div>` : ''}`;
      if (desc) {
        const toggle = card.querySelector('.feat-card-toggle');
        const body = card.querySelector('.feat-card-body');
        toggle.addEventListener('click', () => {
          const open = body.style.display !== 'none';
          body.style.display = open ? 'none' : 'block';
          toggle.textContent = open ? '▶' : '▼';
          toggle.classList.toggle('open', !open);
        });
      }
      card.querySelector('.feat-card-del').addEventListener('click', () => this.removeFeat(entry));

      card.querySelector('.feat-spell-edit-btn')?.addEventListener('click', () => this._editFeat(entry));

      container.appendChild(card);

      if (fullList && info) {
        const entry2 = document.createElement('div');
        entry2.className = 'feature-entry';
        entry2.innerHTML = `
          <div class="feature-entry-header">
            <span class="feature-entry-name">${info.name}</span>
            ${info.category ? `<span class="feature-entry-level">${info.category}</span>` : ''}
          </div>
          <div class="feature-entry-text">${this._highlightSpellText(info.description || '')}</div>`;
        fullList.appendChild(entry2);
      }
    });
  },

  // ---- FEAT SPELL SYNC ----
  // Keeps charSpells in sync with feat-sourced spells
  _syncFeatSpells() {
    FeatRules.syncSpells(this._featGet(), this._featSet());
    this.restoreSpells();
  },

  // Keeps charSpells in sync with spells granted by active custom items
  // (e.g. a Wand of Magic Missiles). Mirrors _syncFeatSpells: item spells are
  // always prepared, don't count against the prepared limit, and are removed
  // automatically when the item is inactive/unattuned/deleted.
  _syncItemSpells() {
    const charSpells = this.lv('charSpells', []) || [];
    // Strip previously item-granted spells, then re-add from active items.
    const kept = charSpells.filter(s => !s.itemSource);
    const inv = this.lv('inventory', []) || [];
    inv.forEach(item => {
      if (!this._itemEffectActive(item)) return;
      (item.effects?.spells || []).forEach(entry => {
        const { name, cost } = this._normSpell(entry);
        const key = name.toLowerCase();
        // The same spell known another way still shows: this one casts through the item.
        if (kept.some(s => s.itemSource === item.name && s.name.toLowerCase() === key)) return;
        const data = (typeof DndData !== 'undefined' && DndData.spells)
          ? DndData.spells.find(s => s.name.toLowerCase() === key) : null;
        if (!data) return; // spell data not loaded / unknown name — skip (re-runs after data loads)
        kept.push({ name: data.name, level: data.level, prepared: true, itemSource: item.name, ...(cost ? { itemSpellCost: cost } : {}) });
      });
    });
    // Only persist/re-render if the item-spell set actually changed.
    const sig = arr => arr.filter(s => s.itemSource).map(s => s.name + ':' + (s.itemSpellCost || 0)).sort().join('|');
    const before = sig(charSpells);
    const after = sig(kept);
    if (before === after) return;
    this.sv('charSpells', kept);
    if (typeof DndData !== 'undefined' && DndData.spells) this.restoreSpells();
    this._updatePreparedCount();
  },

  // ---- POPULATE DATALISTS ----
  // Global datalists (class-list, race-list, bg-list, feat-list, charopt-list, weapon-list)
  // are populated by app.js once data loads. This is a no-op kept for compatibility.
  populateDataLists() {},

  // ---- ADD SPELL BUTTON + MODAL ----
  _initAddSpellButton() {
    const btn = this.$('btn-add-spell');
    if (!btn) return;
    btn.addEventListener('click', () => this._openAddSpellModal());
  },

  _openAddSpellModal() {
    const primaryClass = this.lv('charClass', '');
    const mcClasses = (typeof Multiclass !== 'undefined' ? Multiclass.getMulticlasses() : [])
      .map(m => m.className);
    const classes = [primaryClass, ...mcClasses].filter(Boolean);
    let pool;
    if (classes.length) {
      pool = [];
      const seen = new Set();
      classes.forEach(cls => {
        const fullList = this._isFullListPreparer(cls);
        getSpellsForClass(cls).forEach(s => {
          // Full-list preparers: level 1+ spells are always available on the sheet,
          // so the modal only needs to offer cantrips (which remain individually learned).
          if (fullList && s.level > 0) return;
          const key = s.name.toLowerCase();
          if (!seen.has(key)) { seen.add(key); pool.push(s); }
        });
      });
    } else {
      pool = DndData.spells;
    }

    // Group spells by level
    const byLevel = {};
    pool.forEach(s => {
      if (!byLevel[s.level]) byLevel[s.level] = [];
      byLevel[s.level].push(s);
    });
    Object.values(byLevel).forEach(arr => arr.sort((a, b) => a.name.localeCompare(b.name)));

    const levels = Object.keys(byLevel).map(Number).sort((a, b) => a - b);
    const startLevel = levels[0] || 0;

    document.getElementById('add-spell-modal-backdrop')?.remove();

    const backdrop = document.createElement('div');
    backdrop.id = 'add-spell-modal-backdrop';
    backdrop.className = 'rest-modal-backdrop';
    backdrop.style.display = 'flex';

    const tabsHtml = levels.map(lv =>
      `<button class="add-spell-tab${lv === startLevel ? ' active' : ''}" data-level="${lv}">${lv === 0 ? 'Cantrips' : 'Level ' + lv}</button>`
    ).join('');

    backdrop.innerHTML = `
      <div class="rest-modal add-spell-modal">
        <div class="rest-modal-header">
          <h2 class="rest-modal-title">Add Spell</h2>
          <button class="rest-modal-close" title="Close">✕</button>
        </div>
        <div class="rest-modal-body add-spell-body">
          <div class="add-spell-tabs">${tabsHtml}</div>
          <input type="text" class="add-spell-search" id="add-spell-search" placeholder="Search spells..." autocomplete="off">
          <div class="add-spell-layout">
            <div class="add-spell-list" id="add-spell-list"></div>
            <div class="add-spell-preview" id="add-spell-preview">
              <p class="add-spell-preview-empty">Hover over a spell to see its details</p>
            </div>
          </div>
        </div>
      </div>`;
    document.body.appendChild(backdrop);

    const close = () => backdrop.remove();
    backdrop.querySelector('.rest-modal-close').addEventListener('click', close);
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });

    const listEl = backdrop.querySelector('#add-spell-list');
    const previewEl = backdrop.querySelector('#add-spell-preview');
    const searchInput = backdrop.querySelector('#add-spell-search');
    let currentLevel = startLevel;

    const alreadyAdded = new Set(this.lv('charSpells', []).map(s => s.name.toLowerCase()));

    const renderLevel = (lv) => {
      const spells = byLevel[lv] || [];
      const q = searchInput.value.toLowerCase().trim();
      const filtered = q ? spells.filter(s => s.name.toLowerCase().includes(q)) : spells;

      listEl.innerHTML = '';
      filtered.forEach(s => {
        const added = alreadyAdded.has(s.name.toLowerCase());
        const btn = document.createElement('button');
        btn.className = 'add-spell-item' + (added ? ' added' : '');
        btn.dataset.spell = s.name;
        btn.innerHTML = `<span class="add-spell-item-name">${s.name}</span>
          <span class="add-spell-item-meta">${s._schoolName || ''}${s._castTime ? ' · ' + s._castTime : ''}</span>
          ${added ? '<span class="add-spell-item-check">✓</span>' : ''}`;

        btn.addEventListener('mouseenter', () => {
          previewEl.innerHTML = this._buildSpellDetailHTML(s);
        });

        btn.addEventListener('click', () => {
          if (added) return;
          this.addSpellToSheet(s);
          alreadyAdded.add(s.name.toLowerCase());
          btn.classList.add('added');
          if (!btn.querySelector('.add-spell-item-check')) {
            const ck = document.createElement('span');
            ck.className = 'add-spell-item-check';
            ck.textContent = '✓';
            btn.appendChild(ck);
          }
        });

        listEl.appendChild(btn);
      });

      if (!filtered.length) {
        listEl.innerHTML = '<p style="color:var(--ink-faint);text-align:center;padding:20px;">No spells found.</p>';
      }
    };

    // Tab switching
    backdrop.querySelectorAll('.add-spell-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        backdrop.querySelectorAll('.add-spell-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        currentLevel = parseInt(tab.dataset.level);
        renderLevel(currentLevel);
        previewEl.innerHTML = '<p class="add-spell-preview-empty">Hover over a spell to see its details</p>';
      });
    });

    // Search
    searchInput.addEventListener('input', () => renderLevel(currentLevel));

    // Keyboard shortcut
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    const origClose = close;
    backdrop._close = () => { origClose(); document.removeEventListener('keydown', onKey); };
    backdrop.querySelector('.rest-modal-close').removeEventListener('click', close);
    backdrop.querySelector('.rest-modal-close').addEventListener('click', backdrop._close);
    backdrop.removeEventListener('click', close);
    backdrop.addEventListener('click', e => { if (e.target === backdrop) backdrop._close(); });

    renderLevel(startLevel);
    searchInput.focus();
  },

  // ---- SPELL HELPERS ----
  _isConcentration(spell) {
    return spell.duration && spell.duration[0] && spell.duration[0].concentration;
  },

  _isRitual(spell) {
    return !!(spell.meta && spell.meta.ritual);
  },

  _getActionType(spell) {
    const ct = (spell._castTime || '').toLowerCase();
    if (ct.includes('bonus')) return 'bonus';
    if (ct.includes('reaction')) return 'reaction';
    if (ct.includes('action') || ct === '1 action') return 'action';
    return 'other';
  },

  _actionColorClass(spell) {
    const type = this._getActionType(spell);
    if (type === 'action') return 'spell-action-action';
    if (type === 'bonus') return 'spell-action-bonus';
    if (type === 'reaction') return 'spell-action-reaction';
    return '';
  },

  // Short format helpers — try formatter function first, then derive from precomputed string
  _shortCastTime(spell) {
    if (typeof formatCastTimeShort === 'function' && spell.time) return formatCastTimeShort(spell.time);
    const ct = (spell._castTime || '').toLowerCase();
    if (ct.includes('bonus')) return '●';
    if (ct.includes('reaction')) return '●';
    if (ct.includes('action')) return '●';
    return spell._castTime || '';
  },
  _shortRange(spell) {
    if (typeof formatRangeShort === 'function' && spell.range) return formatRangeShort(spell.range);
    return (spell._rangeStr || '').replace(/\s*feet?\b/gi, ' ft').replace(/\s*miles?\b/gi, ' mi');
  },
  _shortComp(spell) {
    if (typeof formatComponentsShort === 'function' && spell.components) return formatComponentsShort(spell.components);
    return (spell._componentsStr || '').replace(/\s*\(.*\)/, '');
  },
  _shortDur(spell) {
    if (typeof formatDurationShort === 'function' && spell.duration) return formatDurationShort(spell.duration);
    const d = spell._durationStr || '';
    return d.replace(/^Conc\.\,\s*/i, '').replace('Instantaneous', 'Inst.').replace(/\bminutes?\b/gi, 'm').replace(/\bhours?\b/gi, 'h').replace(/\brounds?\b/gi, 'rd');
  },

  _extractDice(spell) {
    // Extract dice expressions from spell entries text
    if (!spell.entries) return [];
    const text = typeof entriesToText === 'function' ? entriesToText(spell.entries) : spell.entries.map(e => typeof e === 'string' ? e : '').join(' ');
    // A "+ 3" belongs to the roll; the "+ 1" of "+ 1d6" doesn't.
    const dicePattern = /(\d+d\d+(?:\s*\+\s*\d+(?![\dd]))?)/gi;
    const matches = [...new Set(text.match(dicePattern) || [])];
    return matches.slice(0, 3); // max 3 dice expressions
  },

  // A spell's dice when cast at this level. With no level given, at its own level.
  _spellDice(spell, castLevel) {
    const total = typeof Multiclass !== 'undefined' ? Multiclass.getTotalLevel() : this.getLevel();
    return scaleSpellDice(spell, this._extractDice(spell), castLevel, total);
  },

  // Classes where every known spell is always prepared (no separate preparation step).
  // These classes pick specific spells and all of them are "prepared" at all times.
  _KNOWN_EQUALS_PREPARED: ['bard', 'sorcerer', 'warlock', 'ranger', 'psion'],

  // Classes that prepare from the entire class spell list after each long rest.
  // These render the full class list as selectable cards at levels 1+.
  _FULL_LIST_PREPARERS: ['cleric', 'druid', 'paladin', 'artificer'],

  /**
   * Returns true if the current character's class auto-prepares all known spells.
   * For these classes, every spell in charSpells should have prepared: true.
   */
  _isKnownEqualsPrepared(className) {
    const cls = (className || this.lv('charClass', '') || '').toLowerCase().trim();
    return this._KNOWN_EQUALS_PREPARED.includes(cls);
  },

  _isFullListPreparer(className) {
    const cls = (className || '').toLowerCase().trim();
    return this._FULL_LIST_PREPARERS.includes(cls);
  },

  // Returns the combined full class-list spells (level 1+) for every full-list-preparer
  // class the character has (primary + multiclass). Cantrips are excluded; those remain
  // individually learned via the Add Spell modal.
  _getFullListPreparerSpells() {
    const primary = this.lv('charClass', '');
    const primaryLevel = parseInt(this.lv('charLevel', 1)) || 1;
    const mc = (typeof Multiclass !== 'undefined' ? Multiclass.getMulticlasses() : []);
    const entries = [];
    if (this._isFullListPreparer(primary)) entries.push({ cls: primary, level: primaryLevel });
    mc.forEach(m => { if (this._isFullListPreparer(m.className)) entries.push({ cls: m.className, level: parseInt(m.level) || 1 }); });
    if (!entries.length) return [];
    const seen = new Set();
    const result = [];
    entries.forEach(({ cls, level }) => {
      const maxLvl = typeof getMaxSpellLevel === 'function' ? getMaxSpellLevel(cls, level) : 9;
      const pool = typeof getSpellsForClass === 'function' ? getSpellsForClass(cls) : [];
      pool.forEach(s => {
        if (s.level === 0 || s.level > maxLvl) return;
        const key = s.name.toLowerCase();
        if (!seen.has(key)) { seen.add(key); result.push(s); }
      });
    });
    return result;
  },

  _isOnFullClassList(spell) {
    if (!spell || spell.level === 0) return false;
    const primary = this.lv('charClass', '');
    const mc = (typeof Multiclass !== 'undefined' ? Multiclass.getMulticlasses() : []).map(m => m.className);
    const classes = [primary, ...mc].filter(c => this._isFullListPreparer(c));
    if (!classes.length) return false;
    const nm = spell.name.toLowerCase();
    return classes.some(cls => {
      const pool = typeof getSpellsForClass === 'function' ? getSpellsForClass(cls) : [];
      return pool.some(s => s.name.toLowerCase() === nm);
    });
  },

  // Spells known by level for classes that know a fixed number (PHB class tables)
  _PREPARED_TABLES: {
    bard:     [0, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20, 22, 22, 22],
    ranger:   [0, 0, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11],
    sorcerer: [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 13, 14, 14, 15, 15, 15, 15],
    warlock:  [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15],
  },

  // The spell list's header names the classes that cast, and the first one's spellcasting ability,
  // which its rules set: it's shown, not chosen. With no class that casts, the ability is chosen.
  _syncSpellcastingHeader() {
    if (typeof DndData === 'undefined' || !DndData.loaded) return;
    const casters = this._casterClasses();
    const names = casters.map(c => c.className).join(' · ');
    const input = this.$('spellcastingClass');
    if (input) {
      input.value = names;
      input.placeholder = 'None';
      input.title = names ? `Classes that cast spells: ${names}` : 'None of your classes casts spells';
    }
    if (this.lv('spellcastingClass', '') !== names) this.sv('spellcastingClass', names);
    const main = casters[0];
    const ab = main ? (getClassInfoFor(main.className, main.subclassName)?.spellcastingAbility || '').toLowerCase() : '';
    const sel = this.$('spellcastingAbility');
    const shown = this.$('spellcastingAbilityText');
    if (sel) sel.hidden = !!ab;
    if (shown) {
      shown.hidden = !ab;
      shown.textContent = this.ABILITY_NAMES[ab] || '';
      shown.title = ab ? `The ${main.className}'s spellcasting ability, set by its rules` : '';
    }
    if (!ab) return;
    if (this.lv('spellcastingAbility', '') !== ab) this.sv('spellcastingAbility', ab);
    if (sel && sel.value !== ab) sel.value = ab;
  },

  // How many spells a class can prepare, or know, at its own level. A multiclass character keeps
  // each class's number apart, from that class's level (PHB p.164). null: the class has none.
  _preparedMaxFor(c, mods = {}) {
    const className = String(c?.className || '').toLowerCase().trim();
    const level = Math.min(Math.max(parseInt(c?.level) || 1, 1), 20);
    // Fixed-table casters
    if (this._PREPARED_TABLES[className]) return this._PREPARED_TABLES[className][level] || 0;
    // Eldritch Knight and Arcane Trickster
    const known = typeof getClassInfoFor === 'function' ? getClassInfoFor(c.className, c.subclassName)?.spellsKnownProgression : null;
    if (known) return known[level - 1] || 0;
    // Level + ability mod casters
    if (className === 'wizard') return Math.max(1, level + (mods.int || 0));
    if (className === 'cleric' || className === 'druid') return Math.max(1, level + (mods.wis || 0));
    // A Paladin's Spellcasting comes at 2nd level: until then, nothing to prepare.
    if (className === 'paladin') return level < 2 ? 0 : Math.max(1, Math.floor(level / 2) + (mods.cha || 0));
    // Half the Artificer level, rounded down (Tasha's p.11), at least one.
    if (className === 'artificer') return Math.max(1, Math.floor(level / 2) + (mods.int || 0));
    return null;
  },

  _calcPreparedMax(mods, level) {
    const maxEl = this.$('spellPreparedMax');
    if (!maxEl) return;
    // Each class that casts, at its own level; before any does, the main class.
    let classes = this._casterClasses();
    if (!classes.length) {
      const className = this.lv('charClass', '');
      if (!className) return;
      classes = [{ className, level, subclassName: this.lv('charSubclass', '') }];
    }
    const byClass = {};
    let max = null;
    classes.forEach(c => {
      const n = this._preparedMaxFor(c, mods);
      if (n === null) return;
      byClass[c.className] = n;
      max = (max || 0) + n;
    });
    if (JSON.stringify(this.lv('spellPreparedMaxByClass', {}) || {}) !== JSON.stringify(byClass)) this.sv('spellPreparedMaxByClass', byClass);

    // The sheet shows the classes' numbers added up; each class is held to its own.
    if (max !== null) {
      maxEl.value = max;
      this.sv('spellPreparedMax', max);
      this._updatePreparedCount();
    }
  },

  // A spell that takes up one of a class's prepared (or known) places: a spell the player chose,
  // not a cantrip (unless Magical Secrets took it: then it's a spell known), nor one a race, feat,
  // item, feature, option or subclass gives.
  _countsAsPrepared(s) {
    return !!s?.prepared && (s.level > 0 || !!s.magicalSecret) && !s.alwaysPrepared && !s.featSource && !s.subclass && !s.racial
      && !s.itemSource && !s.featureSource && !s.optionSource && !s.arcanum;
  },

  // With two or more classes that keep a limit: each one's limit and how many of its spells take a
  // place, [{ className, max, count }]. Otherwise empty: the one number on the sheet is the limit.
  _preparedLimits() {
    const byClass = this.lv('spellPreparedMaxByClass', {}) || {};
    const names = Object.keys(byClass);
    if (names.length < 2) return [];
    const counted = (this.lv('charSpells', []) || []).filter(s => this._countsAsPrepared(s));
    return names.map(className => ({
      className, max: byClass[className],
      count: counted.filter(s => this._spellOrigin(s).cls === className).length,
    }));
  },

  // The limit a spell would go over if it were prepared now ({ max, className? }), or null.
  _prepareLimitHit(saved, spell) {
    if (!spell || !(spell.level > 0)) return null;
    const limits = this._preparedLimits();
    if (limits.length) {
      const cls = this._spellOrigin(saved, spell).cls;
      const hit = limits.find(l => l.className === cls);
      return hit && hit.count >= hit.max ? hit : null;
    }
    const max = parseInt(this.lv('spellPreparedMax', '')) || 0;
    return max > 0 && this._preparedCount() >= max ? { max } : null;
  },

  _preparedLimitText(hit, where = 'first') {
    const spells = n => `${n} ${n === 1 ? 'spell' : 'spells'}`;
    return hit.className
      ? `You already have ${spells(hit.max)} of the ${hit.className}'s prepared, its limit. Unprepare one of them ${where}.`
      : `You already have ${spells(hit.max)} prepared, your limit. Unprepare one ${where}.`;
  },

  _updatePreparedCount() {
    const el = this.$('spellPreparedCount');
    if (!el) return;
    const count = this._preparedCount();
    el.textContent = count;
    const maxEl = this.$('spellPreparedMax');
    const display = el.closest('.spell-prepared-display');
    if (display && maxEl) {
      const max = parseInt(maxEl.value);
      // Several classes: over when any one of them is, and the count says how each stands.
      const limits = this._preparedLimits();
      const over = limits.length ? limits.some(l => l.count > l.max) : (!isNaN(max) && max > 0 && count > max);
      display.classList.toggle('over-limit', over);
      if (limits.length) display.title = 'Prepared or known, each class on its own: ' + limits.map(l => `${l.className} ${l.count}/${l.max}`).join(' · ');
      else display.removeAttribute('title');
      // How full the prepared list is, drawn as a bar under the count.
      const field = display.closest('.spell-prepared-count');
      if (field) {
        field.style.setProperty('--prep', !isNaN(max) && max > 0 ? Math.min(1, count / max) : 0);
        field.classList.toggle('is-full', !isNaN(max) && max > 0 && count >= max);
      }
    }

    // Grey out unprepared spell cards
    this.qsa('.spell-card').forEach(card => {
      const isPrepared = card.dataset.isPrepared === '1';
      card.classList.toggle('spell-not-prepared', !isPrepared);
    });
  },

  _showPreparedWarning(hit, x, y) {
    document.getElementById('prepared-limit-warning')?.remove();
    const warn = document.createElement('div');
    warn.id = 'prepared-limit-warning';
    warn.className = 'prepared-limit-warning';
    warn.textContent = this._preparedLimitText(typeof hit === 'object' ? hit : { max: hit });
    document.body.appendChild(warn);
    const rect = warn.getBoundingClientRect();
    let left = x - rect.width / 2;
    let top = y - rect.height - 8;
    if (left < 8) left = 8;
    if (left + rect.width > window.innerWidth - 8) left = window.innerWidth - rect.width - 8;
    if (top < 8) top = y + 24;
    warn.style.left = left + 'px';
    warn.style.top = top + 'px';
    setTimeout(() => warn.remove(), 2500);
  },

  addSpellToSheet(spell) {
    const level = spell.level;
    const spells = this.lv('charSpells', []);
    if (spells.find(s => s.name === spell.name && s.level === level)) return;
    // Cantrips are always prepared; known=prepared classes auto-prepare all spells
    const origin = this._spellOrigin(null, spell);
    const autoPrepare = level === 0 || this._isKnownEqualsPrepared(origin.cls);
    // Marked as added by hand (or learned from a scroll), so a respec keeps it.
    spells.push({ name: spell.name, level, prepared: autoPrepare, ...(origin.cls && { cls: origin.cls }), byHand: true });
    this.sv('charSpells', spells);
    this.restoreSpells();
  },

  // The subclass a spell came with: the one of the class it's logged under, else the main class's.
  _spellSubclassName(saved) {
    const c = this._characterClasses().find(c => saved?.cls && c.className.toLowerCase() === String(saved.cls).toLowerCase());
    return (c?.subclassName || this.lv('charSubclass', '') || 'Subclass').trim();
  },

  renderSpellCard(spell, level, savedEntry = null) {
    const container = this.$(`spell-cards-${level}`);
    if (!container) return;
    const same = this.lv('charSpells', []).filter(s => s.name.toLowerCase() === spell.name.toLowerCase());
    // No entry: a card from a full-list preparer's list, so your own copy or none (never an item's).
    const saved = savedEntry || same.find(s => !s.itemSource);
    const isRacial = saved?.racial || !!saved?.featSource || !!saved?.itemSource || !!saved?.featureSource;
    // A subclass's own spells (oath, domain, circle) are always prepared: ticked, and they can't be unticked.
    const isOath = !isRacial && !!(saved?.subclass && saved?.alwaysPrepared);
    const isPrepared = isRacial || isOath || saved?.prepared;
    const isConc = this._isConcentration(spell);
    const isRitual = this._isRitual(spell);
    const actionType = this._getActionType(spell);
    const actionClass = this._actionColorClass(spell);

    // Check if this spell is currently being concentrated on
    const concSpell = this.lv('combat_concSpell', '');
    const isConcentrating = this.lv('combat_concentrating', false);
    const isActiveConc = isConc && isConcentrating && concSpell.toLowerCase() === spell.name.toLowerCase();

    const card = document.createElement('div');
    card.className = 'spell-card' + (spell.level ? '' : ' spell-card--cantrip') + (isRacial ? ' spell-racial' : '') + (isActiveConc ? ' spell-concentrating' : '')
      + (saved ? '' : ' spell-card--list-only') + (this._spellPicks?.has(spell.name.toLowerCase()) ? ' is-picked' : '');
    card.tabIndex = 0;
    card.dataset.spellName = spell.name;
    // Anything you added can be removed. What a race, feat or item gave stays with its source.
    card.dataset.removable = saved && !isRacial && !isOath ? '1' : '';
    card.dataset.actionType = actionType;
    card.dataset.isConcentration = isConc ? '1' : '';
    card.dataset.isRitual = isRitual ? '1' : '';
    card.dataset.isPrepared = isPrepared ? '1' : '';
    card.dataset.school = (spell._schoolName || '').toLowerCase();
    const origin = this._spellOrigin(saved, spell);
    card.dataset.origin = origin.key;
    card.dataset.level = level;

    // Build badges
    let badges = '';
    if ((this._spellOriginList || []).length > 1) {
      const s = this._originStats(origin);
      const tip = `${origin.label} spell${s ? `: ${this.ABILITY_NAMES[s.ability] || ''}, DC ${s.dc}, ${this.fmtMod(s.attack)} to hit` : ''}`;
      const color = origin.ability ? `--org-c: var(--ab-${origin.ability}, var(--gold))` : '--org-c: var(--gold)';
      badges += `<span class="spell-badge spell-badge-origin" data-kind="${origin.kind}" style="${color}" title="${tip.replace(/"/g, '&quot;')}">${origin.short || origin.label}</span>`;
    }
    if (isConc) badges += `<span class="spell-badge spell-badge-conc" title="Concentration">C</span>`;
    if (isRitual) badges += `<span class="spell-badge spell-badge-ritual" title="Ritual">R</span>`;
    // A race's spell (an item's has its own badge below, and casts through the item).
    if (saved?.racial) {
      badges += `<span class="spell-badge spell-badge-racial" title="Racial spell — always prepared">✦</span>`;
      // Show which ability this racial spell uses
      const racialAb = (this.lv('racialSpellAbility', '') || '').toLowerCase();
      const classAb = (this.lv('spellcastingAbility', '') || '').toLowerCase();
      const abNames = { int: 'INT', wis: 'WIS', cha: 'CHA', str: 'STR', dex: 'DEX', con: 'CON' };
      if (racialAb && classAb && racialAb !== classAb) {
        badges += `<span class="spell-badge spell-badge-racial-ab" title="Casts with ${abNames[racialAb] || racialAb} (race) instead of ${abNames[classAb] || classAb} (class)">${abNames[racialAb] || racialAb}</span>`;
      }
    }
    if (saved?.subclass && saved?.alwaysPrepared) {
      const subclassName = this._spellSubclassName(saved).replace(/"/g, '&quot;');
      badges += `<span class="spell-badge spell-badge-subclass" title="${subclassName} — always prepared">✦</span>`;
    }
    if (saved?.featSource) {
      badges += `<span class="spell-badge spell-badge-feat" title="${saved.featSource} — always prepared">✦</span>`;
      if (saved.featSpellAbility) {
        const featAb = saved.featSpellAbility.toLowerCase();
        const classAb = (this.lv('spellcastingAbility', '') || '').toLowerCase();
        const abNames = { int: 'INT', wis: 'WIS', cha: 'CHA', str: 'STR', dex: 'DEX', con: 'CON' };
        if (featAb && classAb && featAb !== classAb) {
          badges += `<span class="spell-badge spell-badge-racial-ab" title="Casts with ${abNames[featAb] || featAb} (${saved.featSource}) instead of ${abNames[classAb] || classAb} (class)">${abNames[featAb] || featAb}</span>`;
        }
      }
    }
    if (saved?.featureSource) {
      badges += `<span class="spell-badge spell-badge-feat" title="${saved.featureSource}: learned for free, and doesn't count against your known spells">✦</span>`;
    }
    if (saved?.itemSource) {
      const costTxt = saved.itemSpellCost ? ` — costs ${saved.itemSpellCost} charge${saved.itemSpellCost > 1 ? 's' : ''}` : '';
      badges += `<span class="spell-badge spell-badge-item" title="From ${saved.itemSource}${costTxt} (track charges in Limited Resources)">✦</span>`;
    }

    // Apply subclass spell modifications for display
    const _spellMods = this.lv('spellMods', {}) || {};
    const _sMod = _spellMods[spell.name];
    if (_sMod?.rangeOverride) spell = { ...spell, _rangeStr: _sMod.rangeOverride };

    // Tooltip content
    const tooltipParts = [];
    if (spell._rangeStr) tooltipParts.push(`Range: ${spell._rangeStr}`);
    if (spell._componentsStr) tooltipParts.push(`Components: ${spell._componentsStr}`);
    if (spell._durationStr) tooltipParts.push(`Duration: ${spell._durationStr}`);
    const tooltipText = tooltipParts.join(' | ');

    card.innerHTML = `
      <input type="checkbox" title="${isOath ? `Always prepared: ${this._spellSubclassName(saved).replace(/"/g, '&quot;')}` : 'Prepared'}" ${isPrepared ? 'checked' : ''} ${isRacial || isOath ? 'disabled' : ''}>
      <span class="spell-card-name spell-card-name-clickable" title="${tooltipText}">${spell.name}<span class="spell-card-school">${spell._schoolName || ''}</span></span>
      <span class="spell-card-badges">${badges}</span>
      <span class="spell-card-meta"><span class="spell-cast-time ${actionClass}" title="${spell._castTime || ''}">${{ action: 'Action', bonus: 'Bonus', reaction: 'Reaction' }[actionType] || this._shortCastTime(spell)}</span></span>
      <span class="spell-card-range" title="${spell._rangeStr || ''}">${this._shortRange(spell)}</span>
      <span class="spell-card-comp" title="${spell._componentsStr || ''}">${this._shortComp(spell)}</span>
      <span class="spell-card-dur" title="${spell._durationStr || ''}">${this._shortDur(spell)}</span>
      <span class="spell-card-select" aria-hidden="true"></span>`;

    // A click opens the spell, or while editing the list, selects it.
    card.addEventListener('click', e => {
      if (this._spellEditing) { this._toggleSpellPick(card); return; }
      if (e.target.closest('input, button')) return;
      SpellPopup.open(spell, { saved });
    });
    card.addEventListener('keydown', e => {
      if (e.target !== card || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      card.click();
    });


    // Dice buttons
    card.querySelectorAll('.spell-dice-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const expr = btn.dataset.dice.replace(/\s/g, '');
        const result = Dice.rollExpression(expr);
        Dice.showResult(`${spell.name} (${expr})`, result);
      });
    });

    if (!isRacial && !isOath) {
      card.querySelector('input[type="checkbox"]').addEventListener('change', function () {
        // Block preparing past the limit: the spell's class's, with several (cantrips are exempt)
        if (this.checked && spell.level > 0) {
          const hit = Sheet._prepareLimitHit(saved, spell);
          if (hit) {
            this.checked = false;
            const rect = this.getBoundingClientRect();
            Sheet._showPreparedWarning(hit, rect.left + rect.width / 2, rect.top);
            return;
          }
        }
        const spells = CharStore.lv('charSpells', []);
        let s = spells.find(s => s.name === spell.name && !s.itemSource);
        if (s) {
          s.prepared = this.checked;
        } else {
          // A card from a class's whole list: it stays that class's spell.
          spells.push({ name: spell.name, level: spell.level, prepared: this.checked, ...(origin.cls && { cls: origin.cls }) });
        }
        CharStore.sv('charSpells', spells);
        card.dataset.isPrepared = this.checked ? '1' : '';
        if (typeof Sheet !== 'undefined') Sheet._updatePreparedCount();
      });
    }

    container.appendChild(card);
  },

  restoreSpells() {
    // Clear all existing spell cards to prevent duplicates
    for (let i = 0; i <= 9; i++) {
      const container = this.$(`spell-cards-${i}`);
      if (container) container.innerHTML = '';
    }
    const originMount = this.$('spell-origin-mount');
    if (originMount) originMount.innerHTML = '';
    this._spellListMemo = null; // a class's list can differ between characters (a subclass's added spells)
    const spells = this.lv('charSpells', []);
    // Where the spells come from, known before the cards are drawn so each can say so.
    const savedNames = new Set(spells.filter(s => !s.itemSource).map(s => s.name.toLowerCase()));
    this._spellOriginList = this._collectSpellOrigins([
      ...spells.map(s => ({ saved: s, spell: s })),
      ...this._getFullListPreparerSpells().filter(sp => !savedNames.has(sp.name.toLowerCase())).map(sp => ({ saved: null, spell: sp })),
    ]);
    const rendered = new Set();
    spells.forEach(s => {
      const spell = DndData.spells.find(sp => sp.name.toLowerCase() === s.name.toLowerCase())
        || { name: s.name, level: s.level, _schoolName: s.racial ? 'Racial' : '', _castTime: '' };
      // Each saved spell is its own card: the same spell from a class and from an item are two.
      this.renderSpellCard(spell, s.level, s);
      if (!s.itemSource) rendered.add(s.name.toLowerCase());
    });
    // Full-list preparers (cleric/druid/paladin/artificer): render the rest of the class
    // list as unprepared cards so users can toggle prep directly from the sheet.
    this._getFullListPreparerSpells().forEach(spell => {
      if (rendered.has(spell.name.toLowerCase())) return;
      this.renderSpellCard(spell, spell.level);
      rendered.add(spell.name.toLowerCase());
    });
    this._applySpellView();
    this._updatePreparedCount();
    this._refreshConcentrationHighlight();
    this.renderCharSlots();
    this._updateSpellEditBar();
    // Keeps the filter that's on, and hides the levels with nothing in them.
    this._applySpellFilter(this.qs('.spell-filter-btn.active')?.dataset.filter || 'all');
  },

  _redrawSpellList() {
    this.restoreSpells();
  },

  _preparedCount() {
    return (this.lv('charSpells', []) || []).filter(s => this._countsAsPrepared(s)).length;
  },

  // ---- EDITING THE SPELL LIST ----
  // Runs each time a character opens, so editing starts off and the buttons are wired once.
  _initSpellEditor() {
    const btn = this.$('btn-edit-spells');
    if (btn && !btn._wired) {
      btn._wired = true;
      btn.addEventListener('click', () => this._setSpellEditing(!this._spellEditing));
      this.$('spell-edit-remove')?.addEventListener('click', () => this._removePickedSpells());
    }
    this._setSpellEditing(false);
  },

  _setSpellEditing(on) {
    this._spellEditing = on;
    this._spellPicks = new Set();
    this.qsa('.spell-card.is-picked').forEach(c => c.classList.remove('is-picked'));
    this.$('tab-spells')?.classList.toggle('spell-editing', on);
    const btn = this.$('btn-edit-spells');
    if (btn) {
      btn.textContent = on ? 'Done' : 'Edit List';
      btn.setAttribute('aria-pressed', String(on));
    }
    const bar = this.$('spell-edit-bar');
    if (bar) bar.hidden = !on;
    this._updateSpellEditBar();
  },

  _toggleSpellPick(card) {
    if (card.dataset.removable !== '1') {
      const same = (this.lv('charSpells', []) || []).filter(s => s.name === card.dataset.spellName);
      const saved = card.dataset.origin === 'item' ? same.find(s => s.itemSource) : (same.find(s => !s.itemSource) || same[0]);
      const source = saved?.featureSource || saved?.featSource || saved?.itemSource
        || (saved?.subclass && saved?.alwaysPrepared ? this._spellSubclassName(saved) : 'your race');
      this._updateSpellEditBar(`${card.dataset.spellName} comes from ${source}, so it stays while you have that.`);
      return;
    }
    const name = card.dataset.spellName.toLowerCase();
    const picked = !this._spellPicks.has(name);
    if (picked) this._spellPicks.add(name); else this._spellPicks.delete(name);
    card.classList.toggle('is-picked', picked);
    this._updateSpellEditBar();
  },

  _updateSpellEditBar(message) {
    const count = this._spellPicks?.size || 0;
    const msg = this.$('spell-edit-msg');
    const remove = this.$('spell-edit-remove');
    if (msg) msg.textContent = message || (count ? `${count} selected` : 'Select the spells you want to remove.');
    if (remove) {
      remove.disabled = !count;
      remove.textContent = count ? `Remove ${count} Spell${count > 1 ? 's' : ''}` : 'Remove';
    }
  },

  _removePickedSpells() {
    const picks = this._spellPicks;
    if (!picks?.size) return;
    // What an item gives stays while the item does, even when the same spell is removed.
    this.sv('charSpells', (this.lv('charSpells', []) || []).filter(s => s.itemSource || !picks.has(s.name.toLowerCase())));
    this._spellPicks = new Set();
    // A spell a feature teaches comes back as the free copy once your own is gone.
    this._syncFeatureSpells();
    this._redrawSpellList();
  },

  // ---- CONCENTRATION ADVANTAGE DETECTION ----
  // Checks feats, class features, and character options for sources of advantage
  // on Constitution saving throws to maintain concentration.
  _concSaveMode() {
    // Known feats that grant advantage on concentration saves
    const CONC_ADV_FEATS = ['war caster'];
    const featNames = (this.lv('feats', []) || []).map(f => this._featName(f).toLowerCase());
    if (featNames.some(f => CONC_ADV_FEATS.some(k => f.includes(k)))) return 'advantage';

    // Check character options (supernatural gifts, dark gifts, etc.)
    const charOpts = (this.lv('charOptions', []) || []).map(o => (typeof o === 'string' ? o : o.name || '').toLowerCase());
    if (charOpts.some(o => CONC_ADV_FEATS.some(k => o.includes(k)))) return 'advantage';

    return undefined;
  },

  // ---- CONCENTRATION TRACKER (Character page and Spells tab) ----
  _CONC_HOSTS: ['char-conc-bar', 'spell-conc-bar'],

  _initSpellConcentration() {
    this._renderConcentration();
  },

  _concentrationHtml() {
    const esc = v => SpellPopup._esc(v);
    if (!this.lv('combat_concentrating', false)) {
      return `
        <p class="conc-idle">Not concentrating on anything.</p>
        <p class="conc-hint">Casting a concentration spell starts this for you. For anything else, name it here.</p>
        <div class="conc-start-row">
          <input type="text" class="conc-name-input" placeholder="Spell name" maxlength="60" autocomplete="off" aria-label="Spell to concentrate on">
          <button type="button" class="btn btn-sm conc-start">Start</button>
        </div>`;
    }
    const name = this.lv('combat_concSpell', '') || 'a spell';
    const advantage = this._concSaveMode() === 'advantage' ? ', with advantage' : '';
    return `
      <div class="conc-now">
        <div class="conc-now-text">
          <span class="conc-now-label">Concentrating on</span>
          <strong class="conc-now-name">${esc(name)}</strong>
        </div>
        <button type="button" class="btn btn-sm conc-end">End</button>
      </div>
      <div class="conc-save">
        <div class="conc-save-row">
          <label class="conc-dmg-field">Damage taken
            <input type="number" class="conc-dmg" min="0" placeholder="0" inputmode="numeric">
          </label>
          <button type="button" class="btn btn-sm conc-roll">Roll save, DC 10</button>
        </div>
        <p class="conc-hint">Taking damage can break it. The DC is half the damage, and at least 10. Your save is ${this.fmtMod(this._concentrationMod())}${advantage}.</p>
      </div>`;
  },

  _concDc(host) {
    const damage = parseInt(host.querySelector('.conc-dmg')?.value) || 0;
    return Math.max(10, Math.floor(damage / 2));
  },

  _renderConcentration() {
    const on = !!this.lv('combat_concentrating', false);
    this._CONC_HOSTS.forEach(id => {
      const host = this.$(id);
      if (!host) return;
      host.innerHTML = this._concentrationHtml();
      host.classList.toggle('is-on', on);
      if (host._wired) return;
      host._wired = true;
      const start = () => {
        const name = host.querySelector('.conc-name-input')?.value.trim();
        if (name) this._setConcentration(name);
      };
      host.addEventListener('click', e => {
        if (e.target.closest('.conc-end')) this._endConcentration();
        else if (e.target.closest('.conc-start')) start();
        else if (e.target.closest('.conc-roll')) this._rollConcentrationSave(this._concDc(host));
      });
      host.addEventListener('keydown', e => {
        if (e.key === 'Enter' && e.target.closest('.conc-name-input')) start();
      });
      host.addEventListener('input', e => {
        if (!e.target.closest('.conc-dmg')) return;
        host.querySelector('.conc-roll').textContent = `Roll save, DC ${this._concDc(host)}`;
      });
    });
    this._refreshConcentrationHighlight();
  },

  _rollConcentrationSave(dc) {
    const mode = this._concSaveMode();
    if (Dice.manual) {
      Dice.askOutcome({
        title: `Concentration save, DC ${dc}`,
        text: `Roll d20${Dice._signedText(this._concentrationMod())}. ${Dice.modeText(mode)} Did you reach ${dc}?`,
        yes: 'I kept it', no: 'I lost it',
      }, kept => { if (!kept) this._endConcentration(); });
      return;
    }
    const result = Dice.rollD20(this._concentrationMod(), mode);
    const passed = result.total >= dc;
    const modeLabel = mode === 'advantage' ? ' — Adv: War Caster' : '';
    Dice.showResult(`Concentration (Con Save vs DC ${dc}${modeLabel}) — ${passed ? 'Maintained!' : 'Lost!'}`, result);
    if (!passed) this._endConcentration();
  },

  _setConcentration(spellName) {
    this.sv('combat_concentrating', true);
    this.sv('combat_concSpell', spellName);
    this.sv('combat_concSince', Date.now());
    this._renderConcentration();
    this._refreshAttackRows();
  },

  _endConcentration() {
    this.sv('combat_concentrating', false);
    this.sv('combat_concSpell', '');
    this._renderConcentration();
    this._refreshAttackRows();
  },

  _refreshConcentrationHighlight() {
    const concSpell = this.lv('combat_concSpell', '').toLowerCase();
    const isConc = this.lv('combat_concentrating', false);
    this.qsa('.spell-card').forEach(card => {
      const name = (card.dataset.spellName || '').toLowerCase();
      const isMatch = isConc && concSpell && name === concSpell && card.dataset.isConcentration === '1';
      card.classList.toggle('spell-concentrating', isMatch);
    });
  },

  // ---- SPELL FILTERS ----
  _initSpellFilters() {
    this._initSpellEditor();
    this.$('btn-spells-together')?.addEventListener('click', () => this._setSpellView(this._spellView() === 'all' ? 'source' : 'all'));
    this.$('tab-spells')?.addEventListener('click', e => {
      const atk = e.target.closest('.spell-origin-atk');
      if (!atk) return;
      const o = (this._spellOriginList || []).find(x => x.key === atk.dataset.origin);
      const s = o && this._originStats(o);
      if (s) this._conditionRollD20(`${o.label} Spell Attack`, s.attack, 'attack');
    });
    const filterBtns = this.qsa('.spell-filter-btn');
    filterBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        filterBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this._applySpellFilter(btn.dataset.filter);
      });
    });
  },

  _applySpellFilter(filter) {
    this.qsa('.spell-card').forEach(card => {
      let show = true;
      if (filter === 'prepared') show = card.dataset.isPrepared === '1';
      else if (filter === 'action') show = card.dataset.actionType === 'action';
      else if (filter === 'bonus') show = card.dataset.actionType === 'bonus';
      else if (filter === 'reaction') show = card.dataset.actionType === 'reaction';
      else if (filter === 'concentration') show = card.dataset.isConcentration === '1';
      else if (filter === 'ritual') show = card.dataset.isRitual === '1';
      card.style.display = show ? '' : 'none';
    });

    // Hide empty level sections, and sources with nothing showing
    this.qsa('.spell-level-section, .spell-origin-section').forEach(section => {
      const visibleCards = section.querySelectorAll('.spell-card:not([style*="display: none"])');
      section.style.display = visibleCards.length > 0 ? '' : 'none';
    });
    // The first one showing sits close under the buttons.
    this.qsa('#tab-spells .is-first-shown').forEach(x => x.classList.remove('is-first-shown'));
    const bySource = this.qs('#tab-spells .spells-body')?.classList.contains('is-by-source');
    const tops = bySource ? this.qsa('#spell-origin-mount > .spell-origin-section') : this.qsa('#spell-section-0, #spell-levels-mount > .spell-level-section');
    [...tops].find(x => x.style.display !== 'none')?.classList.add('is-first-shown');
    const empty = this.$('spell-list-empty');
    if (empty) empty.hidden = !!this.qs('.spell-card');
  },

  // ---- SPELL ATTACK ROLL ----
  _initSpellAttackRoll() {
    const atkEl = this.$('spellAttackBonus');
    if (!atkEl) return;
    atkEl.style.cursor = 'pointer';
    atkEl.addEventListener('click', () => {
      const mod = parseInt(atkEl.textContent) || 0;
      this._conditionRollD20('Spell Attack', mod, 'attack');
    });
  },

  _buildSpellDetailHTML(spell) {
    const bodyHtml = typeof entriesToHtml === 'function' && spell.entries
      ? entriesToHtml(spell.entries)
      : (spell.entries ? spell.entries.map(e => typeof e === 'string' ? `<p>${e}</p>` : `<p><strong>${e.name}:</strong> ${(e.entries || []).join(' ')}</p>`).join('') : '<p>No description available.</p>');

    // Check for subclass spell modifications (e.g. range overrides)
    const spellMods = this.lv('spellMods', {}) || {};
    const mod = spellMods[spell.name];
    if (mod?.rangeOverride && spell._rangeStr) {
      spell = { ...spell, _rangeStr: mod.rangeOverride + ' (modified by subclass)' };
    }

    const isConc = this._isConcentration(spell);
    const isRitual = this._isRitual(spell);
    const actionClass = this._actionColorClass(spell);
    const diceExprs = this._spellDice(spell);

    let tagsHtml = `<span class="spell-detail-tag">${spell._levelStr || (spell.level === 0 ? 'Cantrip' : `Level ${spell.level}`)}</span>`;
    tagsHtml += `<span class="spell-detail-tag">${spell._schoolName || ''}</span>`;
    if (isConc) tagsHtml += `<span class="spell-detail-tag spell-tag-conc">Concentration</span>`;
    if (isRitual) tagsHtml += `<span class="spell-detail-tag spell-tag-ritual">Ritual</span>`;
    if (spell._src) tagsHtml += `<span class="spell-detail-tag">${spell._src}</span>`;

    let diceSection = '';
    if (diceExprs.length > 0) {
      diceSection = `<div class="spell-detail-dice">${diceExprs.map(d => `<button class="spell-detail-dice-btn" data-dice="${d}">Roll ${d}</button>`).join('')}</div>`;
    }

    let concBtn = '';
    if (isConc && spell.level > 0) {
      concBtn = `<button class="btn btn-sm spell-detail-conc-btn spell-hover-conc-btn">Concentrate on this spell</button>`;
    }

    // Racial spell ability warning
    const same = this.lv('charSpells', []).filter(s => s.name.toLowerCase() === spell.name.toLowerCase());
    const saved = same.find(s => !s.itemSource) || same[0];
    let racialAbNote = '';
    if (saved?.racial) {
      const racialAb = (this.lv('racialSpellAbility', '') || '').toLowerCase();
      const classAb = (this.lv('spellcastingAbility', '') || '').toLowerCase();
      const abNames = { int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma', str: 'Strength', dex: 'Dexterity', con: 'Constitution' };
      if (racialAb && classAb && racialAb !== classAb) {
        racialAbNote = `<div style="background:rgba(218,165,32,0.15);border:1px solid var(--gold);border-radius:4px;padding:4px 8px;margin-top:6px;font-size:0.78rem"><strong>Note:</strong> This racial spell uses <strong>${abNames[racialAb] || racialAb}</strong> as its spellcasting ability, not your class ability (${abNames[classAb] || classAb}).</div>`;
      }
    }
    if (saved?.featSource && saved?.featSpellAbility) {
      const featAb = saved.featSpellAbility.toLowerCase();
      const classAb = (this.lv('spellcastingAbility', '') || '').toLowerCase();
      const abNames = { int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma', str: 'Strength', dex: 'Dexterity', con: 'Constitution' };
      if (featAb && classAb && featAb !== classAb) {
        racialAbNote = `<div style="background:rgba(218,165,32,0.15);border:1px solid var(--gold);border-radius:4px;padding:4px 8px;margin-top:6px;font-size:0.78rem"><strong>Note:</strong> This feat spell (${saved.featSource}) uses <strong>${abNames[featAb] || featAb}</strong> as its spellcasting ability, not your class ability (${abNames[classAb] || classAb}).</div>`;
      }
    }

    return `
      <div class="spell-hover-header"><strong>${spell.name}</strong></div>
      <div class="spell-detail-tags">${tagsHtml}</div>
      <div class="spell-detail-stats">
        ${spell._castTime ? `<div><strong>Casting Time:</strong> <span class="${actionClass}">${spell._castTime}</span></div>` : ''}
        ${spell._rangeStr ? `<div><strong>Range:</strong> ${spell._rangeStr}</div>` : ''}
        ${spell._componentsStr ? `<div><strong>Components:</strong> ${spell._componentsStr}</div>` : ''}
        ${spell._durationStr ? `<div><strong>Duration:</strong> ${spell._durationStr}${isConc ? ' <span class="spell-tag-conc" style="font-size:0.75rem;padding:1px 5px;border-radius:3px">Concentration</span>' : ''}</div>` : ''}
      </div>
      ${diceSection}
      <div class="spell-detail-body">${this._highlightSpellText(bodyHtml)}</div>
      ${spell.entriesHigherLevel ? `<div class="spell-detail-body spell-detail-higher">${this._highlightSpellText(typeof entriesToHtml === 'function' ? entriesToHtml(spell.entriesHigherLevel) : '')}</div>` : ''}
      ${racialAbNote}
      ${concBtn}`;
  },

  _wireSpellHoverButtons(tip, spell) {
    tip.querySelectorAll('.spell-detail-dice-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const expr = btn.dataset.dice.replace(/\s/g, '');
        const result = Dice.rollExpression(expr);
        Dice.showResult(`${spell.name} (${expr})`, result);
      });
    });
  },

  // ---- SPELL SLOTS ----
  buildSpellSlots() {
    const bar = this.$('spell-slots-bar');
    if (!bar) return;
    bar.innerHTML = '';

    // Auto-calculate from class + level
    const className = this.lv('charClass', '');
    const level = this.getLevel();
    if (className && typeof getCharacterSpellSlots === 'function') {
      const slots = getCharacterSpellSlots(this._characterClasses(className, level));
      for (let i = 0; i < 9; i++) {
        this.sv(`slotMax_${i + 1}`, slots[i]);
      }
    }

    this._renderSlotTiles();
    this.renderCharSlots();
  },

  _slotsLeft(level) {
    const max = this.lv(`slotMax_${level}`, 0);
    let left = 0;
    for (let i = 0; i < max; i++) { if (!this.lv(`slotUsed_${level}_${i}`, false)) left++; }
    return left;
  },

  // Spends a slot of this level. False if none are left.
  _useSlot(level) {
    const max = this.lv(`slotMax_${level}`, 0);
    for (let i = 0; i < max; i++) {
      if (this.lv(`slotUsed_${level}_${i}`, false)) continue;
      this.sv(`slotUsed_${level}_${i}`, true);
      this._refreshSlotViews(level);
      return true;
    }
    return false;
  },

  _regainSlot(level) {
    for (let i = this.lv(`slotMax_${level}`, 0) - 1; i >= 0; i--) {
      if (!this.lv(`slotUsed_${level}_${i}`, false)) continue;
      this.sv(`slotUsed_${level}_${i}`, false);
      this._refreshSlotViews(level);
      return true;
    }
    return false;
  },

  _refreshSlotViews() {
    this._renderSlotTiles();
    this.renderCharSlots();
  },

  // A filled pip is a slot you still have. Click one to spend it, or an empty one to get it back.
  // What's left sits on the right; what's spent empties from the left, like every other resource.
  _slotPipsHtml(lvl) {
    const max = this.lv(`slotMax_${lvl}`, 0);
    const left = this._slotsLeft(lvl);
    return Array.from({ length: max }, (_, i) => {
      const full = i >= max - left;
      return `<button type="button" class="slot-pip${full ? ' is-full' : ''}" data-lvl="${lvl}" title="${full ? 'Spend this slot' : 'Get this slot back'}" aria-label="${full ? 'Spend' : 'Get back'} a level ${lvl} slot"></button>`;
    }).join('');
  },

  _wireSlotPips(host) {
    if (host._wired) return;
    host._wired = true;
    host.addEventListener('click', e => {
      const pip = e.target.closest('.slot-pip');
      if (!pip) return;
      const lvl = parseInt(pip.dataset.lvl);
      if (pip.classList.contains('is-full')) this._useSlot(lvl); else this._regainSlot(lvl);
    });
  },

  // The Spells tab's slots: only the levels this character has.
  _renderSlotTiles() {
    const host = this.$('spell-slots-bar');
    const panel = this.$('spell-slots-panel');
    if (!host) return;
    const tiles = [];
    for (let lvl = 1; lvl <= 9; lvl++) {
      const max = this.lv(`slotMax_${lvl}`, 0);
      if (!max) continue;
      const left = this._slotsLeft(lvl);
      tiles.push(`
        <div class="slot-tile${left ? '' : ' is-empty'}">
          <div class="slot-tile-head">
            <span class="slot-tile-level">${SpellPopup.ORDINALS[lvl]} level</span>
            <span class="slot-tile-count">${left} of ${max} left</span>
          </div>
          <div class="slot-tile-pips">${this._slotPipsHtml(lvl)}</div>
        </div>`);
    }
    host.innerHTML = tiles.join('');
    if (panel) panel.hidden = !tiles.length;
    this._wireSlotPips(host);
  },

  // The slots left, on the Character page: the first group in Limited Resources, a row per level like
  // the other resources. A filled crystal is a slot you still have. Pact Magic's come back on a Short Rest.
  renderCharSlots() {
    const host = this.$('char-slots');
    const box = this.$('char-spells-box');
    if (!host || !box) return;
    const pact = typeof getPactSlots === 'function' ? getPactSlots(this._characterClasses()) : [];
    const rows = [];
    for (let lvl = 1; lvl <= 9; lvl++) {
      const max = this.lv(`slotMax_${lvl}`, 0);
      if (!max) continue;
      const left = this._slotsLeft(lvl);
      const pips = this._slotPipsHtml(lvl);
      const fromPact = Math.min(max, pact[lvl - 1] || 0);
      const back = !fromPact ? { cls: 'lr', text: 'Comes back on a Long Rest' }
        : fromPact >= max ? { cls: 'sr', text: 'Pact Magic: comes back on a Short Rest' }
        : { cls: 'sr', text: `${fromPact} (Pact Magic) come back on a Short Rest, the rest on a Long Rest` };
      rows.push(`<div class="resource-row slot-row${left ? '' : ' is-spent'}" data-lvl="${lvl}"><span class="res-drag res-drag-gap" aria-hidden="true">⠿</span><span class="resource-name slot-name">${SpellPopup.ORDINALS[lvl]} level</span><div class="resource-pips">${pips}</div><span class="resource-count slot-count" title="${left} of ${max} left"><b>${left}</b>/${max}</span><span class="resource-refresh-badge ${back.cls}" title="${back.text}">${back.cls.toUpperCase()}</span></div>`);
    }
    host.innerHTML = rows.join('') || '<span class="char-slot-none">No spell slots</span>';
    const casts = rows.length || (this.lv('charSpells', []) || []).length;
    box.style.display = casts ? '' : 'none';
    this.$('resources-box')?.classList.toggle('has-slots', !!casts);
    // Characters with no magic don't need these on their main page.
    const concBox = this.$('char-conc-box');
    if (concBox) concBox.style.display = casts || this.lv('combat_concentrating', false) ? '' : 'none';
    this._wireSlotPips(host);
    const castBtn = this.$('btn-cast-spell');
    if (castBtn && !castBtn._wired) {
      castBtn._wired = true;
      castBtn.addEventListener('click', () => SpellPopup.openPicker());
    }
  },

  buildSpellLevelSections() {
    const mount = this.$('spell-levels-mount');
    if (!mount) return;
    mount.innerHTML = '';
    for (let lvl = 1; lvl <= 9; lvl++) {
      const section = document.createElement('div');
      section.className = 'spell-level-section';
      section.id = `spell-section-${lvl}`;
      section.innerHTML = `
        <h3 class="spell-level-heading">${['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'][lvl]} Level</h3>
        <div class="spell-cards" id="spell-cards-${lvl}"></div>`;
      mount.appendChild(section);
    }
  },

  // ---- CUSTOM ITEM BUILDER ----
  initCustomItemModal() {
    const modal = this.$('custom-item-modal');
    const form = this.$('custom-item-form');
    if (!modal || !form || modal._ciInited) return;
    modal._ciInited = true;

    // Ability scores: a bonus row and a "set to" row under the six abilities. Saving throws: all of
    // them, then each. Both grids have seven columns, so the abilities line up.
    const abGrid = this.$('ci-abilities');
    if (abGrid) {
      const head = this.ABILITIES.map(ab => `<span class="ci-ab-label" title="${this.ABILITY_NAMES[ab]}">${ab.toUpperCase()}</span>`).join('');
      abGrid.innerHTML = `<span class="ci-row-label" aria-hidden="true"></span>${head}
        <span class="ci-row-label">Bonus</span>${this.ABILITIES.map(ab => `<input type="number" class="ci-ab-bonus" data-ab="${ab}" placeholder="+0" aria-label="Bonus to ${this.ABILITY_NAMES[ab]}">`).join('')}
        <span class="ci-row-label">Set to</span>${this.ABILITIES.map(ab => `<input type="number" class="ci-ab-set" data-ab="${ab}" placeholder="—" min="1" max="30" aria-label="Set ${this.ABILITY_NAMES[ab]} to" title="Makes ${this.ABILITY_NAMES[ab]} this score, when it's higher than yours">`).join('')}`;
    }
    const saveGrid = this.$('ci-saves');
    if (saveGrid) {
      const cells = [{ key: 'all', label: 'All', name: 'all saving throws' }, ...this.ABILITIES.map(ab => ({ key: ab, label: ab.toUpperCase(), name: `${this.ABILITY_NAMES[ab]} saves` }))];
      saveGrid.innerHTML = cells.map(c => `<span class="ci-ab-label${c.key === 'all' ? ' is-all' : ''}">${c.label}</span>`).join('')
        + cells.map(c => `<input type="number" class="ci-save-bonus${c.key === 'all' ? ' is-all' : ''}" data-ci-save="${c.key}" placeholder="+0" aria-label="Bonus to ${c.name}">`).join('');
    }

    const close = () => this._closeCustomItemModal();
    this.$('custom-item-close')?.addEventListener('click', close);
    this.$('custom-item-cancel')?.addEventListener('click', close);
    // The item's icon: the gem until one is picked. Copies on the sheet show it on their Magic Items
    // card and on the attacks they're used for.
    this.$('ci-icon-btn')?.addEventListener('click', e => {
      this._openIconPicker(e.currentTarget, {
        label: 'Choose an icon for the item',
        icons: [...this.ITEM_ICONS, ...this.ATTACK_ICONS],
        autoTitle: 'The usual gem',
        current: () => ({ icon: form.icon?.value || '' }),
        onPick: ({ icon }) => this._ciSetIcon(icon),
      });
    });
    modal.addEventListener('click', e => { if (e.target === modal) close(); });
    // Escape closes it (an open dropdown takes the Escape first).
    modal.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); close(); } });

    // Category → show/hide weapon & armor fields
    form.category.addEventListener('change', () => this._ciSyncCategory());
    form.armorType.addEventListener('change', () => this._ciSyncCategory());
    // Attunement → show/hide condition field
    form.reqAttune.addEventListener('change', () => {
      const cond = form.querySelector('.ci-attune-cond');
      if (cond) cond.style.display = form.reqAttune.checked ? '' : 'none';
    });

    this.$('ci-add-skill')?.addEventListener('click', () => { this._addCiSkillRow(); this._ciFocusLast('ci-skills-rows'); });
    this.$('ci-add-modbonus')?.addEventListener('click', () => { this._addCiModBonusRow(); this._ciFocusLast('ci-modbonus-rows'); });
    this.$('ci-add-adv')?.addEventListener('click', () => { this._addCiAdvRow(); this._ciFocusLast('ci-adv-rows'); });
    this.$('ci-add-cond')?.addEventListener('click', () => { this._addCiCondRow(); this._ciFocusLast('ci-cond-rows'); });
    this.$('ci-add-dmgdef')?.addEventListener('click', () => { this._addCiDmgDefRow(); this._ciFocusLast('ci-dmgdef-rows'); });
    this.$('custom-item-form')?.cursed?.addEventListener('change', () => this._ciSyncCurse());
    this.$('ci-add-ammo-damage')?.addEventListener('click', () => { this._addCiDamageRow({}, false, this._CI_AMMO_ROW); this._ciFocusLast('ci-ammo-damage-rows'); });
    if (this.$('ci-ammo-slay-dice') && !this.$('ci-ammo-slay-dice')._setDice) this._mountDicePicker(this.$('ci-ammo-slay-dice'), '', () => {});
    ['ammoSlay', 'ammoSlayHow'].forEach(n => this.$('custom-item-form')?.[n]?.addEventListener('change', () => this._ciSyncCategory()));
    this.$('ci-add-spell')?.addEventListener('click', () => { this._addCiSpellRow(); this._ciFocusLast('ci-spell-rows'); });
    this.$('ci-add-power')?.addEventListener('click', () => { this._addCiPowerRow(); this._ciFocusLast('ci-power-rows'); });
    this.$('ci-add-damage')?.addEventListener('click', () => { this._addCiDamageRow({}, false)?.querySelector('.ci-die')?.focus(); });
    this._mountDicePicker(this.$('ci-versatile-dice'), '', text => { form.versatileDamage.value = text; });
    // Regains: dice and a number, like the damage. Nothing picked: all of them.
    this._mountDicePicker(this.$('ci-regain-dice'), '', () => this._ciSaveRegain());
    this.$('ci-regain-flat')?.addEventListener('input', () => this._ciSaveRegain());
    const magical = form.magicalDamage;
    magical?.addEventListener('change', () => { magical.dataset.touched = '1'; });
    form.ammoMagical?.addEventListener('change', () => { form.ammoMagical.dataset.touched = '1'; });
    form.addEventListener('input', () => this._ciRefreshMagic());
    form.addEventListener('change', () => { this._ciRefreshMagic(); this._ciRegainNote(); });

    // Tab switching
    this.$('ci-tabs')?.querySelectorAll('.ci-tab').forEach(btn => {
      btn.addEventListener('click', () => this._ciShowTab(btn.dataset.tab));
    });

    // The weapon it is (a Rapier, a Pistol): it fills what's still empty, and says who's proficient.
    form.baseWeapon?.addEventListener('change', () => this._ciApplyBaseWeapon());

    // Weapon properties: pick from the menu → chip
    const propSel = this.$('ci-prop-select');
    if (propSel) {
      propSel.addEventListener('change', () => {
        if (propSel.value) { this._addCiPropChip(propSel.value); propSel.value = ''; }
      });
    }

    // What each tab holds is counted on it, and the charge columns show only with charges.
    form.addEventListener('input', e => {
      if (e.target === form.name) { form.name.classList.remove('is-invalid'); this.$('custom-item-status').textContent = ''; }
      this._ciRefreshCounts();
    });
    form.addEventListener('change', () => this._ciRefreshCounts());

    form.addEventListener('submit', e => { e.preventDefault(); this.saveCustomItem(); });
    this.$('custom-item-save-add')?.addEventListener('click', () => this.saveCustomItem({ addToSheet: true }));
  },

  // The newest row's first field, ready to fill.
  _ciFocusLast(mountId) {
    this.$(mountId)?.lastElementChild?.querySelector('input, select')?.focus();
  },

  // Normalize a granted-spell entry (legacy string or {name, cost}) to {name, cost}.
  _normSpell(s) {
    if (typeof s === 'string') return { name: s, cost: 0 };
    return { name: s.name, cost: parseInt(s.cost) || 0 };
  },

  _ciShowTab(tab) {
    const modal = this.$('custom-item-modal');
    if (!modal) return;
    modal.querySelectorAll('.ci-tab').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === tab);
      b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    });
    modal.querySelectorAll('.ci-tab-panel').forEach(p => p.classList.toggle('active', p.dataset.panel === tab));
    const body = modal.querySelector('.ci-tab-body');
    if (body) body.scrollTop = 0;
  },

  // How many things each tab sets, shown on the tab; and whether the item has charges.
  _ciRefreshCounts() {
    const form = this.$('custom-item-form');
    if (!form) return;
    const set = el => el.value.trim() !== '' && el.value.trim() !== '0';
    const bonuses = [form.fx_ac, form.fx_initiative, form.fx_spellAtk, form.fx_spellDc, form.fx_speed, form.fx_hpMax, form.fx_checks,
      ...form.querySelectorAll('.ci-ab-bonus, .ci-ab-set, .ci-save-bonus')].filter(el => el && set(el)).length
      + this.$('ci-skills-rows').children.length + (this.$('ci-modbonus-rows')?.children.length || 0)
      + this.$('ci-adv-rows').children.length + (this.$('ci-cond-rows')?.children.length || 0)
      + (this.$('ci-dmgdef-rows')?.children.length || 0);
    const charges = parseInt(form.charges.value) > 0;
    const powers = [...this.$('ci-spell-rows').querySelectorAll('.ci-spell-name')].filter(el => el.value.trim()).length
      + [...this.$('ci-power-rows').querySelectorAll('.ci-power-row')].filter(row => this._ciPowerRowSet(row)).length + (charges ? 1 : 0);
    const show = (tab, n) => {
      const badge = form.querySelector(`.ci-tab[data-tab="${tab}"] .ci-tab-count`);
      if (!badge) return;
      badge.hidden = !n;
      badge.textContent = n || '';
    };
    show('bonuses', bonuses);
    show('powers', powers);
    show('curse', form.cursed?.checked ? 1 : 0);
    form.classList.toggle('ci-no-charges', !charges);
  },

  _addCiPropChip(name) {
    const mount = this.$('ci-prop-chips');
    if (!mount || !name) return;
    // Avoid duplicates (case-insensitive).
    if ([...mount.querySelectorAll('.ci-chip')].some(c => c.dataset.val.toLowerCase() === name.toLowerCase())) return;
    const chip = document.createElement('span');
    chip.className = 'ci-chip';
    chip.dataset.val = name;
    chip.innerHTML = `${this._esc(name)}<button type="button" class="ci-chip-x" title="Remove ${this._esc(name)}" aria-label="Remove ${this._esc(name)}">✕</button>`;
    chip.querySelector('.ci-chip-x').addEventListener('click', () => { chip.remove(); this._ciSyncRangeFields(true); });
    mount.appendChild(chip);
    this._ciSyncRangeFields();
  },

  _ciPropChipValues() {
    return [...this.$('ci-prop-chips').querySelectorAll('.ci-chip')].map(c => c.dataset.val);
  },

  // Properties that give a weapon a normal/long range.
  _RANGE_PROPS: ['range', 'thrown', 'ammunition', 'ammunition (firearm)'],

  // The weapon types on offer, filled once: every weapon in the rules by kind, then one of your own.
  _ciFillBaseWeapons() {
    const sel = this.$('ci-base-weapon');
    if (!sel || sel.options.length > 1 || typeof getBaseWeapons !== 'function') return;
    const ORDER = ['simple', 'martial', 'firearm'];
    const kindText = w => (w.kind === 'firearm' ? 'Firearm' : `${w.kind === 'martial' ? 'Martial' : 'Simple'} ${w.ranged ? 'ranged' : 'melee'}`);
    const weapons = getBaseWeapons().sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.ranged - b.ranged || a.name.localeCompare(b.name));
    sel.insertAdjacentHTML('beforeend',
      weapons.map(w => `<option value="${this._esc(w.name)}" data-note="${kindText(w)}">${this._esc(w.name)}</option>`).join('')
      + ORDER.map(k => `<option value="other:${k}" data-note="your own">${k === 'firearm' ? 'Other firearm' : `Other ${k} weapon`}</option>`).join(''));
  },

  // The weapon type chosen: { name, item (the rules weapon, or null for one of your own), kind }.
  _ciBaseWeapon() {
    const v = this.$('custom-item-form')?.baseWeapon?.value || '';
    if (v.startsWith('other:')) return { name: '', item: null, kind: v.slice(6), ranged: false };
    const w = v && typeof getBaseWeapons === 'function' ? getBaseWeapons().find(x => x.name === v) : null;
    return w ? { name: w.name, item: w.item, kind: w.kind, ranged: w.ranged } : null;
  },

  // A weapon type chosen: what's still empty takes that weapon's own (damage, properties, range,
  // two-handed damage, weight, shots), and the line beside it says if the character is proficient.
  _ciApplyBaseWeapon() {
    const form = this.$('custom-item-form');
    const it = this._ciBaseWeapon()?.item;
    if (form && it) {
      const main = this.$('ci-damage-rows')?.querySelector('.ci-damage-row');
      const own = this._readCiDamageRows()[0] || {};
      if (it.dmg1 && !own.dice && !own.flat) {
        const row = this._addCiDamageRow({ dice: it.dmg1, type: DMG_TYPE_MAP[it.dmgType] || own.type || '' }, true);
        if (main && row) main.replaceWith(row);
      }
      if (!this._ciPropChipValues().length) {
        (it.property || []).map(p => String(typeof p === 'string' ? p : p?.uid || '').split('|')[0])
          .forEach(code => { if (PROPERTY_MAP[code]) this._addCiPropChip(PROPERTY_MAP[code]); });
      }
      const [near, far] = String(it.range || '').split('/').map(x => parseInt(x) || 0);
      if (near && this._ciHasRangeProp() && !form.rangeNormal.value) {
        form.rangeNormal.value = near;
        if (far && !form.rangeLong.value) form.rangeLong.value = far;
      }
      if (it.dmg2 && !form.versatileDamage.value) { form.versatileDamage.value = it.dmg2; this.$('ci-versatile-dice')?._setDice(it.dmg2); }
      if (it.weight && !form.weight.value) form.weight.value = it.weight;
      if (it.reload && form.reload && !form.reload.value) form.reload.value = it.reload;
      this._ciSyncRangeFields();
      this._ciRefreshMagic();
      this._ciRefreshCounts();
    }
    this._ciBaseNote();
  },

  _ciBaseNote() {
    const note = this.$('ci-base-note');
    if (!note) return;
    const w = this._ciBaseWeapon();
    if (!w) { note.textContent = 'Choose one, and the attack table knows if you\'re proficient with it.'; return; }
    const what = w.kind === 'firearm' ? 'A firearm: it takes proficiency with firearms.'
      : `A ${w.kind} ${w.item ? (w.ranged ? 'ranged ' : 'melee ') : ''}weapon.`;
    const known = typeof CharStore !== 'undefined' && CharStore.activeId;
    note.textContent = known ? `${what} ${this._proficientWith({ base: w.name, kind: w.kind }) ? 'You\'re proficient with it.' : 'You aren\'t proficient with it.'}` : what;
  },

  _ciHasRangeProp() {
    return this._ciPropChipValues().some(v => this._RANGE_PROPS.includes(v.toLowerCase()));
  },

  // The range fields appear with a property that gives a range (Range, Thrown, Ammunition), and the
  // two-handed damage with Versatile. A property already added is greyed in the menu.
  _ciSyncRangeFields(clearIfDisabled = false) {
    const form = this.$('custom-item-form');
    if (!form) return;
    const enabled = this._ciHasRangeProp();
    const row = form.querySelector('.ci-range-row');
    if (row) row.hidden = !enabled;
    [form.rangeNormal, form.rangeLong].forEach(el => {
      if (!el) return;
      el.disabled = !enabled;
      if (!enabled && clearIfDisabled) el.value = '';
    });
    const chips = this._ciPropChipValues().map(v => v.toLowerCase());
    const versatile = chips.includes('versatile');
    form.querySelector('.ci-versatile-only')?.toggleAttribute('hidden', !versatile);
    if (!versatile && clearIfDisabled) { form.versatileDamage.value = ''; this.$('ci-versatile-dice')?._setDice(''); }
    // A firearm's Reload: how many shots before it's reloaded.
    const reload = chips.includes('reload');
    form.querySelector('.ci-reload-only')?.toggleAttribute('hidden', !reload);
    if (!reload && clearIfDisabled && form.reload) form.reload.value = '';
    [...(this.$('ci-prop-select')?.options || [])].forEach(o => {
      if (!o.value) return;
      o.disabled = chips.includes(o.value.toLowerCase());
      o.dataset.note = o.disabled ? 'added' : '';
    });
  },

  // Fill the spell-name datalist from loaded spell data (once, lazily).
  _populateCiSpellList() {
    const dl = this.$('ci-spell-list');
    if (!dl || dl.childElementCount) return;
    const spells = (typeof DndData !== 'undefined' && DndData.spells) || [];
    if (!spells.length) return;
    dl.innerHTML = spells
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(s => `<option value="${s.name.replace(/"/g, '&quot;')}">${s.level === 0 ? 'Cantrip' : 'Level ' + s.level}</option>`)
      .join('');
  },

  _ciSyncCategory() {
    const form = this.$('custom-item-form');
    if (!form) return;
    const cat = form.category.value;
    form.querySelectorAll('.ci-weapon-only').forEach(el => el.style.display = cat === 'weapon' ? '' : 'none');
    form.querySelectorAll('.ci-armor-only').forEach(el => el.style.display = cat === 'armor' ? '' : 'none');
    form.querySelectorAll('.ci-ammo-only').forEach(el => el.style.display = cat === 'ammo' ? '' : 'none');
    form.querySelectorAll('.ci-tattoo-only').forEach(el => el.style.display = cat === 'tattoo' ? '' : 'none');
    form.querySelectorAll('.ci-not-tattoo').forEach(el => el.style.display = cat === 'tattoo' ? 'none' : '');
    const slayOn = !!form.ammoSlay?.value;
    form.querySelector('.ci-slay-how')?.toggleAttribute('hidden', !slayOn);
    form.querySelector('.ci-slay-dice-field')?.toggleAttribute('hidden', !slayOn || form.ammoSlayHow?.value !== 'dice');
    // A shield adds to the AC; armor sets it.
    const shield = form.armorType.value === 'S';
    const acLabel = form.querySelector('.ci-armor-ac-label');
    if (acLabel) acLabel.textContent = shield ? 'AC bonus' : 'Base AC';
    form.baseArmorAC.placeholder = shield ? 'e.g. 2' : 'e.g. 14';
    this._ciSyncRangeFields();
  },

  _addCiSkillRow(skillKey = '', bonus = '') {
    const mount = this.$('ci-skills-rows');
    if (!mount) return;
    const row = document.createElement('div');
    row.className = 'ci-dyn-row';
    const opts = this.SKILLS.map(s => `<option value="${s.key}"${s.key === skillKey ? ' selected' : ''}>${s.label}</option>`).join('');
    row.innerHTML = `
      <select class="ci-skill-key" data-combo-select aria-label="Skill">${opts}</select>
      <input type="number" class="ci-skill-bonus" placeholder="+0" value="${bonus}" aria-label="Bonus">
      <button type="button" class="ci-dyn-del" title="Remove" aria-label="Remove this skill bonus">✕</button>`;
    row.querySelector('.ci-dyn-del').addEventListener('click', () => { row.remove(); this._ciRefreshCounts(); });
    mount.appendChild(row);
    this._ciRefreshCounts();
  },

  // A bonus equal to a modifier: "Perception + your Charisma modifier". A line beside it says what
  // that comes to for this character now.
  _addCiModBonusRow(entry = {}) {
    const mount = this.$('ci-modbonus-rows');
    if (!mount) return;
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const row = document.createElement('div');
    row.className = 'ci-dyn-row ci-modbonus-row';
    const targets = this._modBonusTargets().map(t => `<option value="${t.value}"${t.note ? ` data-note="${t.note}"` : ''}>${esc(t.label)}</option>`).join('');
    const froms = [...this.ABILITIES, 'PB'].map(f => `<option value="${f}">${esc(this._modBonusFromLabel(f))}</option>`).join('');
    row.innerHTML = `
      <select class="ci-mb-to" data-combo-select aria-label="What it adds to">${targets}</select>
      <span class="ci-mb-join" aria-hidden="true">+ your</span>
      <select class="ci-mb-from" data-combo-select aria-label="Equal to your">${froms}</select>
      <span class="ci-mb-now" aria-live="polite"></span>
      <button type="button" class="ci-dyn-del" title="Remove" aria-label="Remove this bonus">✕</button>`;
    const to = row.querySelector('.ci-mb-to'), from = row.querySelector('.ci-mb-from');
    if (entry.to && [...to.options].some(o => o.value === entry.to)) to.value = entry.to;
    else to.value = 'skill:perception';
    from.value = [...this.ABILITIES, 'PB'].includes(entry.from) ? entry.from : 'wis';
    const now = () => {
      const el = row.querySelector('.ci-mb-now');
      if (typeof CharStore === 'undefined' || !CharStore.activeId) { el.textContent = ''; return; }
      const v = from.value === 'PB' ? this._totalProfBonus() : this.getEffectiveMod(from.value);
      el.textContent = `${this.fmtMod(v)} now`;
      el.title = `Your ${this._modBonusFromLabel(from.value)} is ${this.fmtMod(v)} now, so this adds ${this.fmtMod(v)}. It changes when the ${from.value === 'PB' ? 'bonus' : 'modifier'} does.`;
    };
    from.addEventListener('change', now);
    now();
    row.querySelector('.ci-dyn-del').addEventListener('click', () => { row.remove(); this._ciRefreshCounts(); });
    mount.appendChild(row);
    this._ciRefreshCounts();
  },

  _addCiSpellRow(name = '', cost = '') {
    const mount = this.$('ci-spell-rows');
    if (!mount) return;
    this._populateCiSpellList();
    const row = document.createElement('div');
    row.className = 'ci-dyn-row ci-spell-row';
    row.innerHTML = `
      <input type="text" class="ci-spell-name" data-combo="ci-spell-list" placeholder="Spell name, e.g. Magic Missile" value="${String(name).replace(/"/g, '&quot;')}" aria-label="Spell">
      <input type="number" class="ci-spell-cost ci-cost-col" min="0" placeholder="0" title="Charges this spell spends when cast" aria-label="Charges it spends" value="${cost === 0 ? '' : cost}">
      <button type="button" class="ci-dyn-del" title="Remove" aria-label="Remove this spell">✕</button>`;
    row.querySelector('.ci-dyn-del').addEventListener('click', () => { row.remove(); this._ciRefreshCounts(); });
    mount.appendChild(row);
    this._ciRefreshCounts();
  },

  // An ability: its name, what it does, and how often it can be used. It can spend the item's
  // charges, have uses of its own (a number, your proficiency bonus, an ability modifier or your
  // level, back after a rest or at dawn), or be used at will. Uses of its own are a limited
  // resource by themselves, apart from the charges and any other ability's uses.
  _addCiPowerRow(name = '', cost = '', desc = '', uses = null) {
    const mount = this.$('ci-power-rows');
    if (!mount) return;
    const row = document.createElement('div');
    row.className = 'ci-power-row';
    const max = uses?.max ?? 1;
    const maxKey = typeof max === 'number' || /^\d+$/.test(String(max)) ? 'fixed' : max;
    const mode = uses ? 'own' : cost ? 'charges' : 'free';
    const abOpts = this.ABILITIES.map(a => `<option value="mod:${a}">Your ${this.ABILITY_NAMES[a] || a} modifier</option>`).join('');
    row.innerHTML = `
      <div class="ci-power-head">
        <input type="text" class="ci-power-name" placeholder="Name (optional), e.g. Ram" value="${String(name).replace(/"/g, '&quot;')}" aria-label="Ability name">
        <button type="button" class="ci-dyn-del" title="Remove" aria-label="Remove this ability">✕</button>
      </div>
      <div class="ci-power-uses">
        <select class="ci-power-mode" data-combo-select aria-label="How often it can be used">
          <option value="free">Any time</option>
          <option value="charges">Spends the item's charges</option>
          <option value="own">Uses of its own</option>
        </select>
        <span class="ci-power-charges"><input type="number" class="ci-power-cost" min="1" max="99" placeholder="1" title="Charges it spends when used" aria-label="Charges it spends" value="${cost || ''}"><span class="ci-power-unit">charges</span></span>
        <span class="ci-power-own">
          <select class="ci-power-max" data-combo-select aria-label="How many uses">
            <option value="fixed">A number of times</option>
            <option value="PB">Your proficiency bonus</option>
            ${abOpts}
            <option value="LEVEL">Your level</option>
          </select>
          <input type="number" class="ci-power-count" min="1" max="99" value="${maxKey === 'fixed' ? (parseInt(max) || 1) : 1}" aria-label="How many times">
          <select class="ci-power-refresh" data-combo-select aria-label="When the uses come back">
            <option value="lr">per Long Rest</option>
            <option value="sr">per Short Rest</option>
            <option value="dawn">per dawn</option>
          </select>
        </span>
      </div>
      <p class="ci-power-note" aria-live="polite"></p>
      <textarea class="ci-power-desc" rows="2" maxlength="600" placeholder="What it does" aria-label="What it does">${String(desc).replace(/</g, '&lt;')}</textarea>`;
    const modeSel = row.querySelector('.ci-power-mode'), maxSel = row.querySelector('.ci-power-max');
    modeSel.value = mode;
    maxSel.value = maxKey;
    row.querySelector('.ci-power-refresh').value = uses?.refresh || 'lr';
    // Only the fields for the choice show, and a line says what it comes to now.
    const show = () => {
      const m = modeSel.value;
      row.dataset.mode = m;
      row.querySelector('.ci-power-charges').hidden = m !== 'charges';
      row.querySelector('.ci-power-own').hidden = m !== 'own';
      row.querySelector('.ci-power-count').hidden = maxSel.value !== 'fixed';
      const cost = Math.max(1, parseInt(row.querySelector('.ci-power-cost').value) || 1);
      row.querySelector('.ci-power-unit').textContent = cost === 1 ? 'charge' : 'charges';
      const note = row.querySelector('.ci-power-note');
      if (m === 'own') {
        const u = this._ciPowerUses(row);
        const n = this._itemAbilityMax(u);
        const why = { PB: 'your proficiency bonus', LEVEL: 'your level' }[u.max] || (String(u.max).startsWith('mod:') ? `your ${this.ABILITY_NAMES[u.max.slice(4)] || u.max.slice(4)} modifier` : '');
        const back = { lr: 'after a Long Rest', sr: 'after a Short or Long Rest', dawn: 'at dawn' }[u.refresh];
        note.textContent = `${n} use${n === 1 ? '' : 's'}${why ? ` now (${why}, so it changes with it)` : ''}, back ${back}. They're counted apart from the charges and other abilities.`;
      } else note.textContent = m === 'charges' ? 'It uses up the item\'s charges, set under Charges above.' : 'No limit: it can be used whenever you like.';
    };
    row.addEventListener('change', show);
    row.addEventListener('input', show);
    show();
    row.querySelector('.ci-dyn-del').addEventListener('click', () => { row.remove(); this._ciRefreshCounts(); });
    mount.appendChild(row);
    this._ciRefreshCounts();
  },

  // An ability row counts once anything's in it: a name, what it does, or how often it's used. A row
  // left as it was added is skipped.
  _ciPowerRowSet(row) {
    return !!(row.querySelector('.ci-power-name').value.trim() || row.querySelector('.ci-power-desc').value.trim()
      || (row.querySelector('.ci-power-mode')?.value || 'free') !== 'free');
  },

  // An ability row's own uses, as saved: { max: 3 | 'PB' | 'LEVEL' | 'mod:cha', refresh }.
  _ciPowerUses(row) {
    const maxKey = row.querySelector('.ci-power-max').value;
    return {
      max: maxKey === 'fixed' ? Math.max(1, Math.min(99, parseInt(row.querySelector('.ci-power-count').value) || 1)) : maxKey,
      refresh: row.querySelector('.ci-power-refresh').value || 'lr',
    };
  },

  // How many uses that comes to now: proficiency bonus and level follow the character, a modifier
  // too (at least 1).
  _itemAbilityMax(uses) {
    const m = uses?.max;
    if (m === 'PB') return this._totalProfBonus();
    if (m === 'LEVEL') return typeof Multiclass !== 'undefined' ? Multiclass.getTotalLevel() : this.getLevel();
    if (typeof m === 'string' && m.startsWith('mod:')) return Math.max(1, this.getEffectiveMod(m.slice(4)));
    return Math.max(1, parseInt(m) || 1);
  },

  _itemAbilityUsesText(uses) {
    const m = uses?.max;
    const what = m === 'PB' ? 'proficiency bonus' : m === 'LEVEL' ? 'level' : String(m).startsWith('mod:') ? `${String(m).slice(4).toUpperCase()} mod` : `${parseInt(m) || 1}×`;
    return `${what}/${{ lr: 'LR', sr: 'SR', dawn: 'dawn' }[uses?.refresh] || 'LR'}`;
  },

  // An ability's own uses are a resource of their own, named for the item and the ability. They're
  // made, kept to their number (which follows level and modifiers), and taken away with the item.
  _itemAbilityResourceName(item, p) { return `${item.name}: ${p.name}`; },
  _syncItemAbilityResources() {
    if (typeof CharStore === 'undefined' || !CharStore.activeId) return;
    const want = new Map();
    (this.lv('inventory', []) || []).filter(i => i.custom).forEach(item => (item.effects?.customAbilities || []).forEach(p => {
      if (p.uses && p.name) want.set(this._itemAbilityResourceName(item, p), { max: this._itemAbilityMax(p.uses), refresh: p.uses.refresh || 'lr' });
    }));
    const resources = this.lv('resources', []) || [];
    let changed = false;
    for (let i = resources.length - 1; i >= 0; i--) {
      if (resources[i].itemAbility && !want.has(resources[i].name)) { resources.splice(i, 1); changed = true; }
    }
    want.forEach((w, name) => {
      const r = resources.find(x => x.name === name);
      if (!r) { resources.push({ name, max: w.max, used: 0, refresh: w.refresh, itemAbility: true }); changed = true; return; }
      if (r.max !== w.max) { r.max = w.max; r.used = Math.min(r.used || 0, w.max); changed = true; }
      if (r.refresh !== w.refresh) { r.refresh = w.refresh; changed = true; }
      if (!r.itemAbility) { r.itemAbility = true; changed = true; }
    });
    if (!changed) return;
    this.sv('resources', resources);
    this.renderResources?.();
  },

  // Using an ability with uses of its own spends one of them.
  _useItemAbility(item, p) {
    const name = this._itemAbilityResourceName(item, p);
    this._syncItemAbilityResources();
    const resources = this.lv('resources', []);
    const res = resources.find(r => r.name === name);
    if (!res) { this._toastMsg(`${p.name} used.`); return; }
    const left = (res.max || 0) - (res.used || 0);
    if (left < 1) { this._toastMsg(`${p.name} has no uses left. They come back ${{ lr: 'after a Long Rest', sr: 'after a Short or Long Rest', dawn: 'at dawn' }[res.refresh] || 'after a rest'}.`, true); return; }
    res.used = (res.used || 0) + 1;
    this.sv('resources', resources);
    this.renderResources();
    this._toastMsg(`${p.name}: −1 use · ${left - 1} left.`);
  },

  // The card an ability's uses show in Limited Resources: the item, what it does, and its uses.
  _itemAbilityTooltip(resourceName) {
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    for (const item of this.lv('inventory', []) || []) {
      const p = (item.effects?.customAbilities || []).find(a => a.uses && this._itemAbilityResourceName(item, a) === resourceName);
      if (!p) continue;
      const m = p.uses.max;
      const why = m === 'PB' ? ', your proficiency bonus' : m === 'LEVEL' ? ', your level' : String(m).startsWith('mod:') ? `, your ${this.ABILITY_NAMES[String(m).slice(4)] || ''} modifier` : '';
      const n = this._itemAbilityMax(p.uses);
      const back = { lr: 'after a Long Rest', sr: 'after a Short or Long Rest', dawn: 'at dawn' }[p.uses.refresh] || 'after a Long Rest';
      return [`<p><strong>${esc(p.name)}</strong>, from your ${esc(item.name)}.</p>`, p.desc ? `<p>${esc(p.desc)}</p>` : '', `<p>${n} use${n === 1 ? '' : 's'}${why}. They come back ${back}.</p>`].join('');
    }
    return null;
  },

  // A condition the item guards against (or makes you weak to): advantage or disadvantage on saves
  // against it, or immunity.
  // The kinds, as toggles under the basics.
  _drawCiKinds(on = []) {
    const mount = this.$('ci-kind-chips');
    if (!mount) return;
    mount.innerHTML = this.ITEM_KINDS.map(k => `<button type="button" class="ci-kind-chip" data-kind="${k.key}" aria-pressed="${on.includes(k.key)}" title="${this._escA(k.tip)}"><span class="item-kind-badge" data-kind="${k.key}" aria-hidden="true"></span>${this._esc(k.label)}</button>`).join('');
    if (mount._wired) return;
    mount._wired = true;
    mount.addEventListener('click', e => {
      const chip = e.target.closest('.ci-kind-chip');
      if (chip) chip.setAttribute('aria-pressed', chip.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
    });
  },
  _ciKinds() { return [...(this.$('ci-kind-chips')?.querySelectorAll('.ci-kind-chip[aria-pressed="true"]') || [])].map(c => c.dataset.kind); },

  _addCiCondRow(entry = {}) {
    const mount = this.$('ci-cond-rows');
    if (!mount) return;
    const row = document.createElement('div');
    row.className = 'ci-dyn-row ci-cond-row';
    row.innerHTML = `
      <select class="ci-cond-kind" data-combo-select aria-label="What it gives">
        <option value="has">It gives you</option>
        <option value="adv">Advantage on saves against</option>
        <option value="dis">Disadvantage on saves against</option>
        <option value="imm">Immunity to</option>
      </select>
      <select class="ci-cond-name" data-combo-select aria-label="Which condition"></select>
      <button type="button" class="ci-dyn-del" title="Remove" aria-label="Remove this condition">✕</button>`;
    const kindSel = row.querySelector('.ci-cond-kind'), nameSel = row.querySelector('.ci-cond-name');
    // One it gives you is one of the rules' conditions; saves and immunity cover magical sleep and disease too.
    const syncNames = () => {
      const keep = nameSel.value;
      const list = kindSel.value === 'has' ? (typeof ConditionRules !== 'undefined' ? ConditionRules.CONDITION_LIST : []) : this.DEFENSE_CONDITIONS;
      nameSel.innerHTML = list.map(c => `<option value="${this._escA(c)}">${this._esc(c)}</option>`).join('');
      if (list.includes(keep)) nameSel.value = keep;
    };
    kindSel.value = entry.kind || 'adv';
    syncNames();
    if (entry.cond) nameSel.value = entry.cond;
    kindSel.addEventListener('change', syncNames);
    row.querySelector('.ci-dyn-del').addEventListener('click', () => { row.remove(); this._ciRefreshCounts(); });
    mount.appendChild(row);
    this._ciRefreshCounts();
  },

  // A kind of damage the item gives resistance, vulnerability or immunity to.
  _addCiDmgDefRow(entry = {}) {
    const mount = this.$('ci-dmgdef-rows');
    if (!mount) return;
    const row = document.createElement('div');
    row.className = 'ci-dyn-row ci-dmgdef-row';
    row.innerHTML = `
      <select class="ci-dmgdef-kind" data-combo-select aria-label="What it gives">
        <option value="res">Resistance to</option>
        <option value="vul">Vulnerability to</option>
        <option value="imm">Immunity to</option>
      </select>
      <select class="ci-dmgdef-type" data-combo-select aria-label="Which damage">${this.ITEM_DAMAGE_TYPES.map(t => `<option value="${t}">${t.charAt(0).toUpperCase() + t.slice(1)}</option>`).join('')}</select>
      <button type="button" class="ci-dyn-del" title="Remove" aria-label="Remove this damage type">✕</button>`;
    if (entry.kind) row.querySelector('.ci-dmgdef-kind').value = entry.kind;
    if (entry.type) row.querySelector('.ci-dmgdef-type').value = entry.type;
    row.querySelector('.ci-dyn-del').addEventListener('click', () => { row.remove(); this._ciRefreshCounts(); });
    mount.appendChild(row);
    this._ciRefreshCounts();
  },
  ITEM_DAMAGE_TYPES: ['bludgeoning', 'piercing', 'slashing', 'acid', 'cold', 'fire', 'lightning', 'thunder', 'force', 'necrotic', 'poison', 'psychic', 'radiant'],

  // The curse's fields show once the item is cursed.
  _ciSyncCurse() {
    const form = this.$('custom-item-form');
    if (!form?.cursed) return;
    form.querySelectorAll('.ci-needs-curse').forEach(el => { el.hidden = !form.cursed.checked; });
    this._ciRefreshCounts();
  },

  // Advantage or disadvantage on a roll, always or only when something's so.
  _addCiAdvRow(entry = {}, mode = 'adv') {
    const mount = this.$('ci-adv-rows');
    if (!mount) return;
    const row = document.createElement('div');
    row.className = 'ci-dyn-row';
    row.innerHTML = `
      <select class="ci-adv-mode" data-combo-select aria-label="Advantage or disadvantage">
        <option value="adv">Advantage on</option>
        <option value="dis">Disadvantage on</option>
      </select>
      <select class="ci-adv-type" data-combo-select aria-label="On what">
        <option value="attack">Attack rolls</option>
        <option value="initiative">Initiative</option>
        <option value="save">Saving throws</option>
        <option value="skill">A skill</option>
        <option value="check">Ability checks</option>
      </select>
      <select class="ci-adv-target" data-combo-select aria-label="Which one"></select>
      <button type="button" class="ci-dyn-del" title="Remove" aria-label="Remove this advantage">✕</button>
      <input type="text" class="ci-adv-when" maxlength="120" placeholder="Only when… (leave empty for always)" aria-label="Only when (leave empty for always)">`;
    row.classList.add('ci-adv-row');
    row.querySelector('.ci-adv-mode').value = mode === 'dis' ? 'dis' : 'adv';
    if (entry.when) row.querySelector('.ci-adv-when').value = entry.when;
    const typeSel = row.querySelector('.ci-adv-type');
    const targetSel = row.querySelector('.ci-adv-target');
    const syncTarget = () => {
      const t = typeSel.value;
      if (t === 'attack' || t === 'initiative') {
        targetSel.style.display = 'none';
        targetSel.innerHTML = '';
      } else if (t === 'skill') {
        targetSel.style.display = '';
        targetSel.innerHTML = this.SKILLS.map(s => `<option value="${s.key}">${s.label}</option>`).join('');
      } else { // save or check
        targetSel.style.display = '';
        targetSel.innerHTML = `<option value="all">All of them</option>` +
          this.ABILITIES.map(ab => `<option value="${ab}">${this.ABILITY_NAMES[ab]}</option>`).join('');
      }
    };
    typeSel.addEventListener('change', syncTarget);
    row.querySelector('.ci-dyn-del').addEventListener('click', () => { row.remove(); this._ciRefreshCounts(); });
    mount.appendChild(row);
    // Preset values (when editing)
    if (entry.roll) { typeSel.value = entry.roll; syncTarget(); if (entry.key) targetSel.value = entry.key; }
    else syncTarget();
    this._ciRefreshCounts();
  },

  // ---- A WEAPON'S DAMAGE, IN PARTS ----
  // A custom weapon deals its own damage (your ability modifier and its magic bonus are added to that)
  // and any more it deals on a hit: each part is dice, a number added, and a type. A magical weapon's
  // damage gets past resistance to nonmagical attacks.
  DMG_TYPE_KEYS: ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'],

  // "1d8+1d6+2" → { dice: '1d8+1d6', flat: 2, ok: true }. ok is false for anything else in it.
  _splitDiceFlat(text) {
    const terms = String(text || '').replace(/\s/g, '').toLowerCase().match(/[+-]?[^+-]+/g) || [];
    const dice = [];
    let flat = 0, ok = true;
    terms.forEach(t => {
      if (/^[+-]?\d+d\d+$/.test(t)) dice.push(t.replace(/^\+/, ''));
      else if (/^[+-]?\d+$/.test(t)) flat += parseInt(t);
      else ok = false;
    });
    return { dice: dice.join('+').replace(/\+-/g, '-'), flat, ok };
  },

  // Damage in words, "1d8 slashing" or "2d6 fire plus 1d6 cold", as parts.
  _parseDamageText(text) {
    return String(text || '').split(/\s*(?:,|\bplus\b|\band\b)\s*|(?<=[a-z)])\s*\+\s*/i).map(seg => {
      const m = seg.trim().match(/^([\dd+\-\s]*?)\s*([a-z][a-z\s'-]*)?$/i);
      if (!m) return null;
      const { dice, flat } = this._splitDiceFlat(m[1]);
      const type = (m[2] || '').trim().toLowerCase();
      return dice || flat || type ? { dice, flat, type } : null;
    }).filter(Boolean);
  },

  // A weapon's damage parts, its own first. Items from before parts are read from their words.
  _damageParts(item) {
    if (Array.isArray(item?.damageParts) && item.damageParts.length) return item.damageParts;
    return this._parseDamageText(item?.damage);
  },

  _damageTypeLabel(type) {
    const t = String(type || '').trim();
    return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
  },

  // "1d8+2", "1d8", or "5".
  _damageAmountText(part) {
    const dice = part?.dice || '', flat = parseInt(part?.flat) || 0;
    if (!dice) return flat ? String(flat) : '';
    return dice + (flat ? (flat > 0 ? '+' : '') + flat : '');
  },

  // "1d8+2 piercing".
  _damagePartText(part) {
    return [this._damageAmountText(part), String(part?.type || '').toLowerCase()].filter(Boolean).join(' ');
  },

  // All of it: "1d8 piercing + 10 radiant (magical)".
  _damageText(item) {
    const parts = this._damageParts(item).map(p => this._damagePartText(p)).filter(Boolean);
    return parts.join(' + ') + (parts.length && item?.magicalDamage ? ' (magical)' : '');
  },

  // The weapon in the inventory an attack is made with, what it deals besides its own damage, and
  // whether that damage is magical.
  _invWeapon(name) {
    const low = String(name || '').trim().toLowerCase();
    return low ? (this.lv('inventory', []) || []).find(i => i.category === 'weapon' && String(i.name || '').trim().toLowerCase() === low) : null;
  },
  _extraDamageParts(name) {
    const item = this._invWeapon(name);
    return item?.damageParts?.length > 1 ? item.damageParts.slice(1).filter(p => p.dice || parseInt(p.flat)) : [];
  },
  _isMagicalWeapon(name) { return !!this._invWeapon(name)?.magicalDamage; },

  // A weapon in the inventory with none of it in hand. (A typed attack, or one with no weapon behind
  // it, like an unarmed strike, isn't one.)
  _weaponNotInHand(name) {
    const low = String(name || '').trim().toLowerCase();
    const mine = low ? (this.lv('inventory', []) || []).filter(i => i.category === 'weapon' && String(i.name || '').trim().toLowerCase() === low) : [];
    return mine.length && !mine.some(i => i.equipped) ? mine[0] : null;
  },

  // Attacking with it: take it in hand first (drawing a weapon is part of an attack), or attack as it
  // is. True when it asked.
  _askToEquip(name, attack) {
    const item = this._weaponNotInHand(name);
    if (!item || typeof Dice === 'undefined' || !Dice.askOutcome) return false;
    Dice.askOutcome({
      title: `${this._esc(item.name)} isn't in your hands`,
      text: 'It\'s in your inventory but not equipped. Drawing a weapon is part of an attack, so take it in hand and attack, or attack as it is.',
      yes: 'Equip and attack', no: 'Attack anyway',
    }, equip => {
      if (equip) this.toggleEquipArmor(item.itemId);
      attack();
    });
    return true;
  },

  // Rolls an attack's damage a source at a time, and shows each: the dice rolled (each die), then
  // every bonus or penalty, then the total. A critical hit rolls every die twice; Great Weapon
  // Fighting rolls a weapon's 1s and 2s again; Savage Attacker rolls the weapon's own dice twice and
  // keeps the better.
  _rollDamageBreakdown({ name, label, sources, crit = false, gwf = false, savage = false, magical = false, weaponType = '', impact = '' }) {
    const lines = sources.map((s, i) => {
      const line = { label: s.label, kind: s.kind, type: s.kind === 'main' && i === 0 ? weaponType : s.type || '', note: s.note || '', dice: '', faces: [], rerolled: [], flat: s.flat || 0, value: s.flat || 0 };
      if (s.dice) {
        line.dice = crit ? CastRolls._doubled(s.dice) : s.dice;
        const opts = gwf && s.kind === 'main' ? { rerollUpTo: 2 } : {};
        let r = Dice.rollDamageString(line.dice, opts);
        if (savage && i === 0 && s.kind === 'main') {
          const again = Dice.rollDamageString(line.dice, opts);
          line.savage = [r.total, again.total];
          if (again.total > r.total) r = again;
        }
        line.faces = r.kept || r.rolls || [];
        line.rerolled = r.rerolled || [];
        line.value += (r.total || 0) - (r.modifier || 0);
      }
      return line;
    });
    // The rolls first, then what's added or taken off.
    // What only counts against one kind of creature goes last, with a total of its own.
    const plain = lines.filter(l => l.kind !== 'cond'), cond = lines.filter(l => l.kind === 'cond');
    const ordered = [...plain.filter(l => l.dice), ...plain.filter(l => !l.dice)];
    const total = Math.max(0, plain.reduce((sum, l) => sum + l.value, 0));
    const against = cond.map(l => ({ line: l, total: total + l.value, type: sources.find(s => s.label === l.label)?.slayType || '' }));
    const faces = lines.flatMap(l => l.faces);
    const flats = plain.filter(l => !l.dice).reduce((sum, l) => sum + l.value, 0);
    Dice._logRoll(label, { total, kept: plain.flatMap(l => l.faces), modifier: flats, rolls: faces, dropped: [] });
    this._showDamageBreakdown({ name, lines: ordered, total, crit, magical, against, impact });
  },

  _showDamageBreakdown({ name, lines, total, crit, magical, against = [], impact = '' }) {
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const sidesOf = dice => (String(dice).match(/\d+d\d+/g) || []).flatMap(t => { const [c, d] = t.split('d').map(Number); return Array(c).fill(d); });
    const signed = n => (n < 0 ? `-${Math.abs(n)}` : `+${n}`);
    const row = l => {
      const sides = sidesOf(l.dice);
      const faces = l.faces.map((f, i) => `<span class="dmg-die${f === sides[i] ? ' is-max' : f === 1 ? ' is-min' : ''}" title="d${sides[i] || '?'}">${f}</span>`).join('');
      const type = l.type && l.type.toLowerCase() !== String(l.label).toLowerCase() ? l.type : '';
      const spec = [l.dice ? `${l.dice}${l.flat ? signed(l.flat) : ''}` : '', type, crit && l.dice ? 'dice ×2' : ''].filter(Boolean).join(' · ');
      const extra = [l.note, l.savage ? `Savage Attacker: ${l.savage[0]} or ${l.savage[1]}, keeping ${Math.max(...l.savage)}` : '', l.rerolled.length ? `Great Weapon Fighting: ${l.rerolled.map(([a, b]) => `${a} → ${b}`).join(', ')}` : ''].filter(Boolean).join(' · ');
      return `<div class="roll-row dmg-line" data-kind="${l.dice ? 'roll' : l.value < 0 ? 'minus' : 'plus'}">
          <div class="roll-row-text"><span class="roll-row-label">${esc(l.label)}</span>${spec || extra ? `<span class="roll-row-detail dmg-line-spec">${esc([spec, extra].filter(Boolean).join(' — '))}</span>` : ''}</div>
          ${faces ? `<span class="dmg-dice">${faces}${l.flat ? `<span class="dmg-die-plus">${signed(l.flat)}</span>` : ''}</span>` : ''}
          <span class="roll-row-total">${l.dice ? l.value : signed(l.value)}</span>
        </div>`;
    };
    document.querySelector('.roll-result-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.className = 'choice-overlay roll-result-overlay';
    overlay.innerHTML = `
      <div class="choice-modal roll-result dmg-card" role="dialog" aria-modal="true" aria-label="${esc(name)}: damage" tabindex="-1">
        <h3 class="choice-title">${esc(name)}</h3>
        <div class="dmg-tags"><span class="dmg-tag">Damage on a hit</span>${crit ? '<span class="dmg-tag is-crit">Critical hit · every die twice</span>' : ''}${magical ? '<span class="dmg-tag is-magic">✦ Magical</span>' : ''}</div>
        <div class="sp-rolls dmg-lines">
          ${lines.map(row).join('')}
          <div class="roll-row is-total"><div class="roll-row-text"><span class="roll-row-label">Total on a hit</span></div><span class="roll-row-total">${total}</span></div>
          ${against.map(a => `${row(a.line).replace('data-kind="roll"', 'data-kind="cond"')}<div class="roll-row is-total is-against"><div class="roll-row-text"><span class="roll-row-label">Total against ${esc(this._slayPlural(a.type))}</span></div><span class="roll-row-total">${a.total}</span></div>`).join('')}
        </div>
        ${impact ? `<p class="sp-note dmg-impact"><b>Where it lands:</b> ${esc(impact)}</p>` : ''}
        ${magical ? '<p class="sp-note">Magical: this damage gets past resistance to nonmagical attacks.</p>' : ''}
        <div class="choice-actions"><button type="button" class="feat-opts-btn confirm roll-result-close">Close</button></div>
      </div>`;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.addEventListener('click', e => { if (e.target === overlay || e.target.closest('.roll-result-close')) close(); });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    overlay.querySelector('.roll-result').focus();
  },

  // A damage roll with more than one part: a line for each, then the total.
  _showDamageParts(name, label, result, extras, crit = false) {
    const item = this._invWeapon(name);
    const words = [String(this._damageParts(item)[0]?.type || '').toLowerCase(), item?.magicalDamage ? 'magical' : ''].filter(Boolean).join(', ');
    const own = { label: `${name}${words ? ` (${words})` : ''}`, total: Dice.manual ? Dice.formulaOf(result) : result.total, detail: '', tone: Dice.manual ? 'manual' : '' };
    if (!Dice.manual) {
      if (result.kept?.length > 1 || result.modifier) own.detail = Dice._buildBreakdown(result);
      Dice._logRoll(label, result);
    }
    const rows = [own, ...extras.map(p => {
      const text = p.label || `+ ${this._damageTypeLabel(p.type) || 'More damage'}`;
      return p.dice ? CastRolls.rollDice(text, [p.dice], parseInt(p.flat) || 0, crit) : { label: text, total: parseInt(p.flat) || 0, detail: '' };
    })];
    if (!Dice.manual) rows.push({ label: 'Total on a hit', total: rows.reduce((sum, r) => sum + (Number(r.total) || 0), 0), detail: '', tone: 'total' });
    CastRolls._showResults(label, rows, item?.magicalDamage ? 'Magical: this damage gets past resistance to nonmagical attacks.' : '');
  },

  // ---- THE DICE PICKER: a die's button adds one; a chip's − and + take one away or add another. ----
  _CI_DIE_SIDES: [4, 6, 8, 10, 12, 20],
  _diceGroups(text) {
    const groups = [];
    (String(text || '').toLowerCase().match(/\d+d\d+/g) || []).forEach(t => {
      const [count, sides] = t.split('d').map(Number);
      const g = groups.find(x => x.sides === sides);
      if (g) g.count += count; else if (count > 0) groups.push({ count, sides });
    });
    return groups;
  },
  _diceText(groups) { return groups.filter(g => g.count > 0).map(g => `${g.count}d${g.sides}`).join('+'); },

  // A dice picker in host, starting at value. Its dice are kept in host.dataset.value; onChange
  // hears of every change. host._setDice(text) sets it again.
  _mountDicePicker(host, value, onChange = () => {}) {
    if (!host) return;
    let groups = this._diceGroups(value);
    host.innerHTML = `<div class="ci-dice-chips" aria-live="polite"></div>
      <div class="ci-dice-pick" role="group" aria-label="Add a die">${this._CI_DIE_SIDES.map(s => `<button type="button" class="ci-die" data-sides="${s}" title="Add a d${s}">d${s}</button>`).join('')}</div>`;
    const draw = () => {
      host.dataset.value = this._diceText(groups);
      host.querySelector('.ci-dice-chips').innerHTML = groups.length
        ? groups.map(g => `<span class="ci-dice-chip" data-sides="${g.sides}"><button type="button" class="ci-dice-less" title="One d${g.sides} fewer" aria-label="One d${g.sides} fewer">−</button><b>${g.count}d${g.sides}</b><button type="button" class="ci-dice-more" title="One more d${g.sides}" aria-label="One more d${g.sides}"${g.count >= 99 ? ' disabled' : ''}>+</button></span>`).join('<span class="ci-dice-plus" aria-hidden="true">+</span>')
        : '<span class="ci-dice-empty">No dice</span>';
    };
    host.addEventListener('click', e => {
      const btn = e.target.closest('button');
      const sides = Number(btn?.closest('[data-sides]')?.dataset.sides);
      if (!btn || !sides) return;
      const g = groups.find(x => x.sides === sides);
      if (btn.classList.contains('ci-dice-less')) {
        if (g && --g.count <= 0) groups = groups.filter(x => x !== g);
      } else if (g) g.count = Math.min(99, g.count + 1);
      else groups.push({ count: 1, sides });
      draw();
      onChange(host.dataset.value);
    });
    host._setDice = text => { groups = this._diceGroups(text); draw(); };
    draw();
  },

  // A line of damage in the builder: its dice, a number added, and its type (or one you name).
  _addCiDamageRow(part = {}, main = false, { mountId = 'ci-damage-rows', label = 'Extra damage', note = 'Dealt on every hit as well.' } = {}) {
    const mount = this.$(mountId);
    if (!mount) return null;
    const type = String(part.type || '').trim().toLowerCase();
    const known = !type || this.DMG_TYPE_KEYS.includes(type);
    const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const row = document.createElement('div');
    row.className = `ci-damage-row${main ? ' is-main' : ''}`;
    row.innerHTML = `
      <div class="ci-damage-top">
        <span class="ci-damage-label">${main ? 'Its damage' : label}</span>
        <span class="ci-damage-note">${main ? 'Your ability modifier and its magic bonus are added to this.' : note}</span>
        ${main ? '' : '<button type="button" class="ci-dyn-del" title="Remove" aria-label="Remove this damage">✕</button>'}
      </div>
      <div class="ci-damage-body">
        <div class="ci-dice"></div>
        <label class="ci-damage-flat" title="A number added to the dice, or the damage on its own"><span aria-hidden="true">+</span><input type="number" class="ci-damage-bonus" min="-99" max="999" placeholder="0" value="${parseInt(part.flat) || ''}" aria-label="A number added to the dice"></label>
        <select class="ci-damage-type" data-combo-select aria-label="Damage type">
          <option value="" hidden${type ? '' : ' selected'}>Damage type</option>
          ${this.DMG_TYPE_KEYS.map(k => `<option value="${k}"${k === type ? ' selected' : ''}>${this._damageTypeLabel(k)}</option>`).join('')}
          <option value="other" data-note="name your own"${known ? '' : ' selected'}>Other…</option>
        </select>
        <input type="text" class="ci-damage-custom" maxlength="24" placeholder="Its name, e.g. Holy" aria-label="The damage type's name" value="${known ? '' : esc(type)}"${known ? ' hidden' : ''}>
      </div>`;
    this._mountDicePicker(row.querySelector('.ci-dice'), part.dice || '', () => this._ciRefreshMagic());
    const sel = row.querySelector('.ci-damage-type'), own = row.querySelector('.ci-damage-custom');
    sel.addEventListener('change', () => {
      own.hidden = sel.value !== 'other';
      if (!own.hidden) own.focus();
    });
    row.querySelector('.ci-dyn-del')?.addEventListener('click', () => { row.remove(); this._ciRefreshMagic(); });
    mount.appendChild(row);
    this._ciRefreshMagic();
    return row;
  },

  // The magic bonus and Magical, said plainly, and what the weapon rolls in words.
  _ciRefreshMagic() {
    const form = this.$('custom-item-form');
    const am = form?.ammoMagical;
    if (am) {
      const ab = Math.max(0, parseInt(form.ammoBonus.value) || 0);
      am.disabled = ab > 0;
      if (ab > 0) am.checked = true;
      else if (!am.dataset.touched) am.checked = form.rarity.value !== 'none';
    }
    const magical = form?.magicalDamage;
    if (!magical) return;
    const bonus = Math.max(0, parseInt(form.fx_weaponBonus.value) || 0);
    // A weapon with a magic bonus is a magic weapon, so its damage is magical.
    magical.disabled = bonus > 0;
    if (bonus > 0) magical.checked = true;
    else if (!magical.dataset.touched) magical.checked = form.rarity.value !== 'none';
    const hint = this.$('ci-magic-hint');
    if (hint) {
      hint.textContent = bonus > 0
        ? `A +${bonus} weapon adds ${bonus} to its attack rolls and ${bonus} to its damage rolls, once each. It's a magic weapon, so its damage is magical.`
        : 'The magic bonus adds to the attack and the damage. Magical damage adds nothing to the rolls: it gets past resistance to nonmagical attacks.';
    }
    const summary = this.$('ci-damage-summary');
    if (summary) {
      const [own = {}, ...extras] = this._readCiDamageRows();
      const plus = bonus ? ` + ${bonus}` : '';
      const ownAmount = this._damageAmountText(own);
      const ownText = [ownAmount ? `${ownAmount} + your modifier${plus}` : `your modifier${plus}`, own.type].filter(Boolean).join(' ');
      const more = extras.map(p => `, + ${this._damagePartText(p)}`).join('');
      summary.innerHTML = `<span>To hit: d20 + your modifier + proficiency${plus}.</span> <span>Damage: ${this._esc(ownText + more)}${magical.checked ? ' (magical)' : ''}.</span>`;
    }
  },

  // The charges' regain, from the picker and the number to the field that's saved, and back.
  _ciSaveRegain() {
    const form = this.$('custom-item-form');
    if (!form) return;
    const dice = this.$('ci-regain-dice')?.dataset.value || '';
    const flat = Math.max(0, parseInt(this.$('ci-regain-flat')?.value) || 0);
    form.chargeRoll.value = dice ? dice + (flat ? `+${flat}` : '') : (flat ? String(flat) : '');
    this._ciRegainNote();
  },
  _ciLoadRegain() {
    const form = this.$('custom-item-form');
    if (!form) return;
    const saved = form.chargeRoll.value.trim();
    const { dice, flat, ok } = this._splitDiceFlat(saved);
    this.$('ci-regain-dice')?._setDice(ok ? dice : '');
    const flatEl = this.$('ci-regain-flat');
    if (flatEl) flatEl.value = ok && flat > 0 ? flat : '';
    this._ciRegainNote();
  },
  _ciRegainNote() {
    const form = this.$('custom-item-form'), note = this.$('ci-regain-note');
    if (!form || !note) return;
    const roll = form.chargeRoll.value.trim();
    const when = { dawn: 'at dawn', lr: 'after a Long Rest', sr: 'after a Short or Long Rest' }[form.chargeRefresh.value] || 'at dawn';
    note.textContent = roll ? `It regains ${roll} charges ${when}.` : `It regains all its charges ${when}.`;
  },

  // What the builder's damage lines say: the weapon's own first, then each extra with something in it.
  _readCiDamageRows(mountId = 'ci-damage-rows') {
    const keepFirst = mountId === 'ci-damage-rows';
    return [...(this.$(mountId)?.querySelectorAll('.ci-damage-row') || [])].map(row => {
      const sel = row.querySelector('.ci-damage-type');
      const type = sel.value === 'other' ? row.querySelector('.ci-damage-custom').value.trim().toLowerCase() : sel.value;
      return { dice: row.querySelector('.ci-dice').dataset.value || '', flat: parseInt(row.querySelector('.ci-damage-bonus').value) || 0, type };
    }).filter((p, i) => (keepFirst && i === 0) || p.dice || p.flat);
  },
  _CI_AMMO_ROW: { mountId: 'ci-ammo-damage-rows', label: 'Damage', note: 'Added to the weapon\'s damage on a hit.' },

  openCustomItemModal(existing = null) {
    const modal = this.$('custom-item-modal');
    const form = this.$('custom-item-form');
    if (!modal || !form) return;
    this._ciFillBaseWeapons();
    form.reset();
    // A reset leaves hidden fields as they were: these are emptied by hand, so a new item starts clean.
    form.chargeRoll.value = '';
    form.versatileDamage.value = '';
    this._ciSetIcon('');
    form.name.classList.remove('is-invalid');
    this.$('ci-skills-rows').innerHTML = '';
    if (this.$('ci-modbonus-rows')) this.$('ci-modbonus-rows').innerHTML = '';
    this.$('ci-adv-rows').innerHTML = '';
    if (this.$('ci-cond-rows')) this.$('ci-cond-rows').innerHTML = '';
    if (this.$('ci-dmgdef-rows')) this.$('ci-dmgdef-rows').innerHTML = '';
    this._ciSyncCurse();
    if (this.$('ci-ammo-damage-rows')) this.$('ci-ammo-damage-rows').innerHTML = '';
    this.$('ci-ammo-slay-dice')?._setDice?.('');
    this._drawCiKinds([]);
    this.$('ci-spell-rows').innerHTML = '';
    this.$('ci-power-rows').innerHTML = '';
    this.$('ci-prop-chips').innerHTML = '';
    this.$('ci-damage-rows').innerHTML = '';
    if (form.magicalDamage) form.magicalDamage.dataset.touched = '';
    if (form.ammoMagical) form.ammoMagical.dataset.touched = '';
    this.$('custom-item-status').textContent = '';
    this._populateCiSpellList();
    this._ciShowTab('basics');
    // `existing` is a library definition when editing, or null when creating.
    this._editingLibraryId = existing?.id || null;

    this.$('custom-item-title').textContent = existing ? '✦ Edit Custom Item' : '✦ Create Custom Item';
    this.$('custom-item-submit').textContent = existing ? 'Save Changes' : 'Save to Library';
    // Copies already on the sheet change with the item, so adding one is for new items.
    const saveAdd = this.$('custom-item-save-add');
    if (saveAdd) saveAdd.hidden = !!existing;

    if (existing) this._populateCustomItemForm(existing);
    else this._addCiDamageRow({}, true);
    this.$('ci-versatile-dice')?._setDice(form.versatileDamage.value);
    this._ciLoadRegain();

    this._ciSyncCategory();
    this._ciSyncRangeFields();
    this._ciBaseNote();
    this._ciRefreshCounts();
    this._ciRefreshMagic();
    const cond = form.querySelector('.ci-attune-cond');
    if (cond) cond.style.display = form.reqAttune.checked ? '' : 'none';

    modal.hidden = false;
    modal.style.display = 'flex';
    setTimeout(() => form.name.focus(), 30);
  },

  // The builder's icon: kept in a hidden field, shown on its button.
  _ciSetIcon(icon) {
    const form = this.$('custom-item-form'), btn = this.$('ci-icon-btn');
    if (form?.icon) form.icon.value = icon || '';
    if (!btn) return;
    if (icon) btn.dataset.icon = icon; else delete btn.dataset.icon;
    const label = icon ? `Icon: ${icon.charAt(0).toUpperCase() + icon.slice(1)}. Click to choose another.` : 'Choose an icon for the item (the gem until you do)';
    btn.title = label;
    btn.setAttribute('aria-label', label);
  },

  _closeCustomItemModal() {
    const modal = this.$('custom-item-modal');
    if (!modal) return;
    if (typeof Combo !== 'undefined') Combo.close();
    modal.hidden = true;
    modal.style.display = 'none';
    this._editingLibraryId = null;
  },

  _populateCustomItemForm(item) {
    const form = this.$('custom-item-form');
    const e = item.effects || {};
    form.name.value = item.name || '';
    this._ciSetIcon(item.icon || '');
    form.category.value = item.category || 'magic';
    form.rarity.value = item.rarity || 'none';
    form.weight.value = item.weight || '';
    form.value.value = item.value || '';
    form.qty.value = item.qty || 1;
    form.placement.value = item.placement || '';
    if (item.ammo) {
      const a = item.ammo;
      form.ammoFor.value = a.for || 'bow-crossbow';
      form.ammoBonus.value = a.bonus || '';
      form.ammoMagical.checked = !!a.magical;
      form.ammoMagical.dataset.touched = '1';
      (a.damage || []).forEach(p => this._addCiDamageRow(p, false, this._CI_AMMO_ROW));
      form.ammoArea.value = a.area || '';
      form.ammoSave.value = a.save || '';
      form.ammoDc.value = a.dc || '';
      form.ammoEffect.value = a.effect || '';
      form.ammoSlay.value = a.slay?.type || '';
      form.ammoSlayHow.value = a.slay?.how || 'double';
      this.$('ci-ammo-slay-dice')?._setDice?.(a.slay?.dice || '');
    }
    const parts = this._damageParts(item);
    (parts.length ? parts : [{}]).forEach((p, i) => this._addCiDamageRow(p, i === 0));
    if (form.magicalDamage) {
      form.magicalDamage.checked = item.magicalDamage ?? ((item.rarity && item.rarity !== 'none') || (parseInt(e.weaponBonus) || 0) > 0);
      if (item.magicalDamage !== undefined) form.magicalDamage.dataset.touched = '1';
    }
    form.properties.value = item.properties || '';
    // "Versatile (1d10)" was the only way to give the two-handed damage before it had its own field.
    let versatile = item.versatileDamage || '';
    (item.properties || '').split(',').map(s => s.trim()).filter(Boolean).forEach(p => {
      const v = p.match(/^versatile\s*\((\d+d\d+)\)$/i);
      if (v) { versatile = versatile || v[1]; p = 'Versatile'; }
      this._addCiPropChip(p);
    });
    form.versatileDamage.value = versatile;
    // Backfill a Range property for items that stored a range before it was gated.
    if ((parseInt(item.rangeNormal) || 0) > 0 && !this._ciHasRangeProp()) this._addCiPropChip('Range');
    form.rangeNormal.value = item.rangeNormal || '';
    form.rangeLong.value = item.rangeLong || '';
    // The weapon it is, and a firearm's shots.
    if (form.baseWeapon) form.baseWeapon.value = item.baseWeapon || (item.weaponKind ? `other:${item.weaponKind}` : '');
    if (form.reload) form.reload.value = item.reload || '';
    this._ciSyncRangeFields();
    // Items saved before armor had a kind were all treated as light armor; a shield named so is one.
    form.armorType.value = item.armorType || (/shield/i.test(item.name || '') ? 'S' : 'LA');
    form.baseArmorAC.value = item.baseArmorAC || item.ac || '';
    form.description.value = item.description ?? item._rawDescription ?? '';
    form.reqAttune.checked = !!item.reqAttune;
    if (form.cursed) {
      form.cursed.checked = !!item.cursed;
      form.curse.value = item.curse || '';
      form.curseLock.checked = item.curseLock !== false;
      this._ciSyncCurse();
    }
    form.attuneCond.value = (typeof item.reqAttune === 'string') ? item.reqAttune : '';
    form.fx_ac.value = e.ac || '';
    form.fx_initiative.value = e.initiative || '';
    form.fx_spellAtk.value = e.spellAtk || '';
    form.fx_spellDc.value = e.spellDc || '';
    form.fx_weaponBonus.value = e.weaponBonus || '';
    if (form.fx_speed) form.fx_speed.value = e.speed || '';
    if (form.fx_hpMax) form.fx_hpMax.value = e.hpMax || '';
    if (form.fx_checks) form.fx_checks.value = e.checks || '';
    this.ABILITIES.forEach(ab => {
      const b = form.querySelector(`.ci-ab-bonus[data-ab="${ab}"]`);
      const s = form.querySelector(`.ci-ab-set[data-ab="${ab}"]`);
      if (b) b.value = e.abilities?.[ab] || '';
      if (s) s.value = e.abilitiesSet?.[ab] != null ? e.abilitiesSet[ab] : '';
    });
    ['all', ...this.ABILITIES].forEach(k => {
      const el = form.querySelector(`.ci-save-bonus[data-ci-save="${k}"]`);
      if (el) el.value = e.saves?.[k] || '';
    });
    Object.entries(e.skills || {}).forEach(([k, v]) => this._addCiSkillRow(k, v));
    (e.modBonuses || []).forEach(m => this._addCiModBonusRow(m));
    (e.advantage || []).forEach(a => this._addCiAdvRow(a));
    (e.disadvantage || []).forEach(a => this._addCiAdvRow(a, 'dis'));
    (e.conditions || []).forEach(cond => this._addCiCondRow({ kind: 'has', cond }));
    (e.condDefenses || []).forEach(d => this._addCiCondRow(d));
    (e.dmgDefenses || []).forEach(d => this._addCiDmgDefRow(d));
    this._drawCiKinds(item.tags || []);
    (e.spells || []).forEach(sp => { const n = this._normSpell(sp); this._addCiSpellRow(n.name, n.cost); });
    (e.customAbilities || []).forEach(p => this._addCiPowerRow(p.name, p.cost || 0, p.desc || '', p.uses || null));
    // Rechargeable charges (stored on the definition)
    form.charges.value = item.charges || '';
    form.chargeRefresh.value = item.chargeRefresh || 'dawn';
    form.chargeRoll.value = item.chargeRoll || '';
    form.chargeNote.value = item.chargeNote || '';
  },

  _readCustomItemForm() {
    const form = this.$('custom-item-form');
    const name = form.name.value.trim();
    if (!name) {
      // The name is on the first tab: go there, so it can be filled in.
      this.$('custom-item-status').textContent = 'Give the item a name first.';
      this._ciShowTab('basics');
      form.name.classList.add('is-invalid');
      form.name.focus();
      return null;
    }

    const num = el => { const v = parseInt(el.value); return isNaN(v) ? 0 : v; };
    const effects = this._emptyItemEffects();
    delete effects.sources;
    effects.ac = num(form.fx_ac);
    effects.initiative = num(form.fx_initiative);
    effects.spellAtk = num(form.fx_spellAtk);
    effects.spellDc = num(form.fx_spellDc);
    effects.weaponBonus = form.category.value === 'weapon' ? num(form.fx_weaponBonus) : 0;
    effects.speed = num(form.fx_speed);
    effects.hpMax = num(form.fx_hpMax);
    effects.checks = num(form.fx_checks);
    delete effects.checksAll;
    this.ABILITIES.forEach(ab => {
      effects.abilities[ab] = num(form.querySelector(`.ci-ab-bonus[data-ab="${ab}"]`));
      const s = form.querySelector(`.ci-ab-set[data-ab="${ab}"]`);
      const sv = parseInt(s.value);
      effects.abilitiesSet[ab] = isNaN(sv) ? null : sv;
    });
    ['all', ...this.ABILITIES].forEach(k => {
      effects.saves[k] = num(form.querySelector(`.ci-save-bonus[data-ci-save="${k}"]`));
    });
    effects.skills = {};
    this.$('ci-skills-rows').querySelectorAll('.ci-dyn-row').forEach(row => {
      const key = row.querySelector('.ci-skill-key').value;
      const b = parseInt(row.querySelector('.ci-skill-bonus').value);
      if (key && !isNaN(b) && b !== 0) effects.skills[key] = (effects.skills[key] || 0) + b;
    });
    effects.modBonuses = [];
    this.$('ci-modbonus-rows')?.querySelectorAll('.ci-modbonus-row').forEach(row => {
      const to = row.querySelector('.ci-mb-to').value, from = row.querySelector('.ci-mb-from').value;
      if (to && from && !effects.modBonuses.some(m => m.to === to && m.from === from)) effects.modBonuses.push({ to, from });
    });
    effects.advantage = [];
    effects.disadvantage = [];
    this.$('ci-adv-rows').querySelectorAll('.ci-dyn-row').forEach(row => {
      const roll = row.querySelector('.ci-adv-type').value;
      const targetSel = row.querySelector('.ci-adv-target');
      const key = (roll === 'attack' || roll === 'initiative') ? undefined : targetSel.value;
      const when = row.querySelector('.ci-adv-when')?.value.trim();
      (row.querySelector('.ci-adv-mode')?.value === 'dis' ? effects.disadvantage : effects.advantage).push({ roll, ...(key && { key }), ...(when && { when }) });
    });
    effects.condDefenses = [];
    effects.conditions = [];
    this.$('ci-cond-rows')?.querySelectorAll('.ci-cond-row').forEach(row => {
      const cond = row.querySelector('.ci-cond-name').value, kind = row.querySelector('.ci-cond-kind').value;
      if (kind === 'has') { if (cond && !effects.conditions.includes(cond)) effects.conditions.push(cond); return; }
      if (cond && kind && !effects.condDefenses.some(d => d.cond === cond && d.kind === kind)) effects.condDefenses.push({ cond, kind });
    });
    effects.dmgDefenses = [];
    this.$('ci-dmgdef-rows')?.querySelectorAll('.ci-dmgdef-row').forEach(row => {
      const kind = row.querySelector('.ci-dmgdef-kind').value, type = row.querySelector('.ci-dmgdef-type').value;
      if (kind && type && !effects.dmgDefenses.some(d => d.kind === kind && d.type === type)) effects.dmgDefenses.push({ kind, type });
    });
    effects.spells = [];
    this.$('ci-spell-rows').querySelectorAll('.ci-spell-row').forEach(row => {
      const nm = row.querySelector('.ci-spell-name').value.trim();
      const cost = Math.max(0, parseInt(row.querySelector('.ci-spell-cost').value) || 0);
      if (nm && !effects.spells.some(s => s.name.toLowerCase() === nm.toLowerCase())) effects.spells.push({ name: nm, cost });
    });
    effects.customAbilities = [];
    // A name isn't needed. One left without is called Ability, and a name used twice gets a number
    // (Ability 2), so no ability is lost: the name is what its uses are kept under.
    const named = new Set();
    const uniqueName = base => {
      let nm = base;
      for (let n = 2; named.has(nm.toLowerCase()); n++) nm = `${base} ${n}`;
      named.add(nm.toLowerCase());
      return nm;
    };
    this.$('ci-power-rows').querySelectorAll('.ci-power-row').forEach(row => {
      if (!this._ciPowerRowSet(row)) return;
      const nm = uniqueName(row.querySelector('.ci-power-name').value.trim() || 'Ability');
      const desc = row.querySelector('.ci-power-desc').value.trim();
      const mode = row.querySelector('.ci-power-mode')?.value || 'charges';
      if (mode === 'own') effects.customAbilities.push({ name: nm, cost: 0, desc, uses: this._ciPowerUses(row) });
      else effects.customAbilities.push({ name: nm, cost: mode === 'charges' ? Math.max(1, parseInt(row.querySelector('.ci-power-cost').value) || 1) : 0, desc });
    });

    const reqAttune = form.reqAttune.checked
      ? (form.attuneCond.value.trim() || true)
      : false;
    const props = this._ciPropChipValues();
    const isWeapon = form.category.value === 'weapon';
    const damageParts = isWeapon ? this._readCiDamageRows() : [];
    const base = isWeapon ? this._ciBaseWeapon() : null;

    return {
      name,
      ...(form.icon?.value && { icon: form.icon.value }),
      category: form.category.value,
      rarity: form.rarity.value,
      weight: form.category.value === 'tattoo' ? 0 : (parseFloat(form.weight.value) || 0),
      value: form.value.value.trim(),
      qty: form.category.value === 'tattoo' ? 1 : Math.max(1, parseInt(form.qty.value) || 1),
      placement: form.category.value === 'tattoo' ? form.placement.value.trim() : '',
      cursed: !!form.cursed?.checked,
      curse: form.cursed?.checked ? form.curse.value.trim() : '',
      curseLock: form.curseLock ? form.curseLock.checked : true,
      damage: isWeapon ? this._damagePartText(damageParts[0] || {}) : '',
      damageParts,
      magicalDamage: isWeapon && !!form.magicalDamage?.checked,
      properties: props.join(', '),
      versatileDamage: props.some(p => /^versatile$/i.test(p)) ? form.versatileDamage.value.trim() : '',
      rangeNormal: this._ciHasRangeProp() ? (parseInt(form.rangeNormal.value) || 0) : 0,
      rangeLong: this._ciHasRangeProp() ? (parseInt(form.rangeLong.value) || 0) : 0,
      // What weapon it is (a Rapier), or a kind of one's own: simple, martial or firearm.
      baseWeapon: base?.name || '',
      weaponKind: base?.kind || '',
      reload: isWeapon && props.some(p => /^reload$/i.test(p)) ? Math.max(0, parseInt(form.reload?.value) || 0) : 0,
      armorType: form.category.value === 'armor' ? form.armorType.value : '',
      baseArmorAC: parseInt(form.baseArmorAC.value) || 0,
      description: form.description.value.trim(),
      tags: this._ciKinds(),
      ammo: form.category.value === 'ammo' ? (() => {
        const bonus = Math.max(0, parseInt(form.ammoBonus.value) || 0);
        return {
          for: form.ammoFor.value || 'bow-crossbow', bonus, damage: this._readCiDamageRows('ci-ammo-damage-rows'),
          magical: !!form.ammoMagical.checked || bonus > 0,
          area: Math.max(0, parseInt(form.ammoArea.value) || 0), save: form.ammoSave.value, dc: Math.max(0, parseInt(form.ammoDc.value) || 0),
          effect: form.ammoEffect.value.trim(),
          slay: form.ammoSlay.value ? { type: form.ammoSlay.value, how: form.ammoSlayHow.value || 'double', dice: this.$('ci-ammo-slay-dice')?.dataset.value || '' } : null,
        };
      })() : null,
      reqAttune,
      effects,
      charges: Math.max(0, parseInt(form.charges.value) || 0),
      chargeRefresh: form.chargeRefresh.value,
      chargeRoll: form.chargeRoll.value.trim(),
      chargeNote: form.chargeNote.value.trim(),
    };
  },

  // Build an inventory item object from the form definition.
  _customDefToInvItem(def, base = {}) {
    const catType = { weapon: 'Weapon', armor: 'Armor', gear: 'Adventuring Gear', magic: 'Wondrous Item', tattoo: 'Tattoo', mystery: 'Undefined' };
    const esc = s => String(s).replace(/</g, '&lt;');
    let descHtml = def.description ? `<p>${esc(def.description).replace(/\n/g, '<br>')}</p>` : '';
    // Append custom abilities so they're visible in tooltips and the magic panel.
    (def.effects?.customAbilities || []).forEach(p => {
      const costTxt = p.uses ? ` <em>(${this._itemAbilityUsesText(p.uses)})</em>` : p.cost ? ` <em>(${p.cost} charge${p.cost > 1 ? 's' : ''})</em>` : '';
      descHtml += `<p><strong>${esc(p.name)}.</strong>${costTxt} ${esc(p.desc || '')}</p>`;
    });
    if (def.cursed) descHtml += `<p class="inv-curse-text"><strong>Curse.</strong> ${esc(def.curse || 'This item is cursed.')}</p>`;
    const armorType = def.category === 'armor' ? (def.armorType || 'LA') : '';
    // "Versatile (1d10)": how the sheet finds the damage in two hands. "Reload (6 shots)" says its shots.
    const props = def.category === 'weapon'
      ? String(def.properties || '').split(',').map(p => p.trim()).filter(Boolean)
        .map(p => (/^versatile$/i.test(p) && def.versatileDamage ? `Versatile (${def.versatileDamage})` : /^reload$/i.test(p) && def.reload ? `Reload (${def.reload} shots)` : p)).join(', ')
      : '';
    // Ranged like the weapon it's based on, or with ammunition.
    const baseItem = def.category === 'weapon' && def.baseWeapon && typeof getBaseWeapons === 'function' ? getBaseWeapons().find(w => w.name === def.baseWeapon) : null;
    const ranged = baseItem ? baseItem.ranged : /\bammunition\b/i.test(def.properties || '');
    return {
      name: def.name,
      type: armorType === 'S' ? 'Shield' : def.category === 'ammo' ? 'Ammunition' : (catType[def.category] || 'Item'),
      typeCode: def.category === 'weapon' ? (ranged ? 'R' : 'M') : def.category === 'armor' ? armorType : def.category === 'ammo' ? 'A' : 'G',
      ...(def.category === 'weapon' && def.baseWeapon && { baseWeapon: def.baseWeapon }),
      ...(def.category === 'weapon' && def.weaponKind && { weaponKind: def.weaponKind }),
      ...(def.category === 'weapon' && def.reload && { reload: def.reload }),
      ...(def.category === 'ammo' && def.ammo ? { ammo: JSON.parse(JSON.stringify(def.ammo)) } : {}),
      ...(def.category === 'tattoo' && { tattoo: true, placement: def.placement || '' }),
      ...(def.cursed && { cursed: true, curse: def.curse || '', curseLock: def.curseLock !== false, ...(base.curseBroken && { curseBroken: true }) }),
      damage: def.category === 'weapon' ? def.damage : '',
      damageParts: def.category === 'weapon' ? (def.damageParts || this._parseDamageText(def.damage)) : [],
      magicalDamage: def.category === 'weapon' && !!def.magicalDamage,
      properties: props,
      rangeNormal: def.category === 'weapon' ? (def.rangeNormal || 0) : 0,
      rangeLong: def.category === 'weapon' ? (def.rangeLong || 0) : 0,
      weight: def.weight || 0,
      value: def.value || '',
      ac: def.category === 'armor' ? (def.baseArmorAC || 0) : 0,
      rarity: def.rarity || 'none',
      // Ammunition and an undefined item (a mystery) are kept with the gear, and go in bags.
      category: def.category === 'ammo' || def.category === 'mystery' ? 'gear' : def.category,
      qty: def.category === 'tattoo' ? 1 : base.qty !== undefined ? base.qty : (def.qty || 1),
      reqAttune: def.reqAttune || false,
      attuned: base.attuned || false,
      active: base.active !== undefined ? base.active : true,
      bonusSpellAttack: 0, bonusSpellSaveDc: 0,
      description: descHtml,
      _rawDescription: def.description || '',
      isContainer: false, containerOpen: true, containerId: null,
      itemId: base.itemId || (Date.now().toString(36) + Math.random().toString(36).slice(2)),
      custom: true,
      tags: [...(def.tags || [])],
      effects: def.effects,
      ...(def.charges > 0 ? { charges: def.charges, chargeRefresh: def.chargeRefresh || 'dawn', chargeRoll: def.chargeRoll || '', chargeNote: def.chargeNote || '' } : {}),
      ...(def.id ? { defId: def.id } : {}),
      ...(base.linkedResourceName ? { linkedResourceName: base.linkedResourceName } : {}),
      ...(base.iconOwn ? { icon: base.icon, iconOwn: true } : def.icon ? { icon: def.icon } : {}),
    };
  },

  // Create/refresh a resource tied to a custom item. Returns the resource name or null.
  _syncLinkedResource(def, oldName) {
    const resources = this.lv('resources', []);
    if (oldName) {
      const i = resources.findIndex(r => r.name === oldName);
      if (i >= 0) resources.splice(i, 1);
    }
    if (!def.charges || def.charges <= 0) { this.sv('resources', resources); return null; }
    const resName = `${def.name} Charges`;
    const existing = resources.find(r => r.name === resName);
    const payload = {
      name: resName, max: def.charges, refresh: def.chargeRefresh || 'dawn',
      ...(def.chargeRoll ? { rechargeRoll: def.chargeRoll } : {}),
    };
    if (existing) {
      existing.max = def.charges;
      existing.used = Math.min(existing.used || 0, def.charges);
      existing.refresh = payload.refresh;
      if (def.chargeRoll) existing.rechargeRoll = def.chargeRoll; else delete existing.rechargeRoll;
    } else {
      resources.push({ ...payload, used: 0 });
    }
    this.sv('resources', resources);
    return resName;
  },

  // Save the builder form to the custom-items LIBRARY (not directly to inventory).
  // Editing updates the definition and propagates to any copies already on the sheet.
  saveCustomItem({ addToSheet = false } = {}) {
    const def = this._readCustomItemForm();
    if (!def) return;
    const lib = this._ensureLibraryIds();

    if (this._editingLibraryId) {
      const idx = lib.findIndex(d => d.id === this._editingLibraryId);
      if (idx >= 0) {
        def.id = this._editingLibraryId;
        lib[idx] = def;
        this.sv('customItems', lib);
        this._propagateDefEdit(def);
      }
    } else {
      def.id = this._genId();
      lib.push(def);
      this.sv('customItems', lib);
    }

    this._closeCustomItemModal();
    if (addToSheet) {
      this.addCustomLibraryItem(def.name);
      this._toastMsg(`${def.name} saved, and added to your inventory.`);
    }
    this._renderCustomItemsList();
  },

  _genId() { return 'ci_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); },

  // Backfill stable ids on any library defs that predate them.
  _ensureLibraryIds() {
    const lib = this.lv('customItems', []) || [];
    let changed = false;
    lib.forEach(d => { if (!d.id) { d.id = this._genId(); changed = true; } });
    if (changed) this.sv('customItems', lib);
    return lib;
  },

  // When a library definition changes, refresh any inventory copies linked to it.
  _propagateDefEdit(def) {
    const inv = this.lv('inventory', []);
    let changed = false;
    inv.forEach((it, idx) => {
      if (it.defId !== def.id) return;
      const linkedName = this._syncLinkedResource(def, it.linkedResourceName);
      inv[idx] = this._customDefToInvItem(def, {
        itemId: it.itemId, attuned: it.attuned, active: it.active, qty: it.qty,
        linkedResourceName: linkedName || undefined,
        ...(it.iconOwn && { icon: it.icon, iconOwn: true }),
      });
      if (inv[idx].icon !== it.icon) this._syncAttackIcons(inv[idx].name, inv[idx].icon);
      changed = true;
    });
    if (changed) {
      this.sv('inventory', inv);
      this.renderInventory();
      this.renderResources();
      this.recalcAll();
      this._syncItemSpells();
    }
  },

  // Add a library definition to inventory as a fresh instance (from the manager or search).
  addCustomLibraryItem(name) {
    const def = (this._ensureLibraryIds()).find(d => d.name.toLowerCase() === name.toLowerCase());
    if (!def) return;
    const inv = this.lv('inventory', []);
    const linkedName = this._syncLinkedResource(def, null);
    inv.push(this._customDefToInvItem(def, { linkedResourceName: linkedName || undefined }));
    this.sv('inventory', inv);
    this.renderInventory();
    this.renderResources();
    this.recalcAll();
    this._syncItemSpells();
  },

  editCustomLibraryItem(id) {
    const def = (this.lv('customItems', []) || []).find(d => d.id === id);
    if (def) this.openCustomItemModal(def);
  },

  // ---- CUSTOM ITEMS MANAGER ----
  initCustomItemsManager() {
    const modal = this.$('custom-items-modal');
    if (!modal || modal._ciMgrInited) return;
    modal._ciMgrInited = true;
    this.$('btn-custom-items')?.addEventListener('click', () => this.openCustomItemsManager());
    this.$('custom-items-close')?.addEventListener('click', () => this._closeCustomItemsManager());
    modal.addEventListener('click', e => { if (e.target === modal) this._closeCustomItemsManager(); });
    this.$('ci-mgr-create')?.addEventListener('click', () => this.openCustomItemModal());
    this.$('ci-mgr-selectall')?.addEventListener('change', e => this._ciMgrSelectAll(e.target.checked));
    this.$('ci-mgr-search')?.addEventListener('input', () => { this._ciMgrFilter(); this._ciMgrUpdateSelection(); });
    this.$('ci-mgr-addsel')?.addEventListener('click', () => this._ciMgrAddSelected());
    this.$('ci-mgr-delete')?.addEventListener('click', () => this._ciMgrDeleteSelected());
    this.$('ci-mgr-export')?.addEventListener('click', () => this._ciMgrExport());
    this.$('ci-mgr-import')?.addEventListener('click', () => this.$('ci-mgr-import-file')?.click());
    this.$('ci-mgr-import-file')?.addEventListener('change', e => {
      const file = e.target.files?.[0];
      if (file) this._ciMgrImport(file);
      e.target.value = '';
    });
  },

  openCustomItemsManager() {
    const modal = this.$('custom-items-modal');
    if (!modal) return;
    this._ensureLibraryIds();
    this._renderCustomItemsList();
    modal.hidden = false;
    modal.style.display = 'flex';
  },

  _closeCustomItemsManager() {
    const modal = this.$('custom-items-modal');
    if (!modal) return;
    modal.hidden = true;
    modal.style.display = 'none';
  },

  _esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); },
  // For attribute values too: quotes as well.
  _escA(s) { return this._esc(s).replace(/"/g, '&quot;').replace(/'/g, '&#39;'); },

  _TRASH_SVG: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/></svg>',

  _renderCustomItemsList() {
    const list = this.$('ci-manager-list');
    if (!list) return;
    const table = this.$('ci-mgr-table');
    const empty = this.$('ci-manager-empty');
    const lib = this.lv('customItems', []) || [];
    list.innerHTML = '';
    if (table) table.style.display = lib.length ? '' : 'none';
    if (empty) empty.style.display = lib.length ? 'none' : 'block';
    // How many of each this character has, all its stacks together.
    const have = new Map();
    (this.lv('inventory', []) || []).forEach(i => { if (i.defId) have.set(i.defId, (have.get(i.defId) || 0) + (parseInt(i.qty) || 1)); });
    const title = s => String(s).replace(/\b\w/g, c => c.toUpperCase());
    const addRow = def => {
      const tr = document.createElement('tr');
      tr.className = 'ci-mgr-row';
      tr.dataset.id = def.id;
      // In the builder's words: "Wondrous item", "Shield", "Rare".
      const kind = def.category === 'armor'
        ? ({ S: 'Shield', MA: 'Medium armor', HA: 'Heavy armor' }[def.armorType] || 'Light armor')
        : ({ magic: 'Wondrous item', weapon: 'Weapon', gear: 'Gear', ammo: 'Ammunition', tattoo: 'Tattoo', mystery: 'Undefined' }[def.category] || title(def.category || 'Gear'));
      const a = def.category === 'ammo' ? def.ammo : null;
      const meta = [
        kind,
        def.rarity && def.rarity !== 'none' ? title(def.rarity) : '',
        def.cursed ? 'Cursed' : '',
        this._customEffectSummary(def.effects),
        ...(a ? [...(a.damage || []).filter(p => p.dice || parseInt(p.flat)).map(p => '+' + this._damagePartText(p)), a.slay?.type ? `${a.slay.type} slaying` : ''] : []),
        def.charges ? `${def.charges} charges` : '',
      ].filter(Boolean).join(' · ');
      const count = have.get(def.id) || 0;
      const rarity = this._rarityKey(def.rarity);
      tr.dataset.search = `${def.name} ${meta}`.toLowerCase();
      tr.innerHTML = `
        <td class="ci-mgr-col-check"><input type="checkbox" class="ci-mgr-check" aria-label="Select ${this._escA(def.name)}"></td>
        <td class="ci-mgr-name"${rarity ? ` data-rarity="${rarity}"` : ''} title="${this._escA(def.name)}">${def.icon ? `<span class="item-icon" data-icon="${this._escA(def.icon)}" aria-hidden="true"></span>` : ''}${this._esc(def.name)}<small class="ci-mgr-sub">${this._esc(meta)}</small></td>
        <td class="ci-mgr-meta" title="${this._escA(meta)}">${this._esc(meta)}</td>
        <td class="ci-mgr-col-onsheet">${count ? `<span class="ci-mgr-onsheet" title="This character has ${count}">${count}</span>` : '<span class="ci-mgr-none" aria-label="None">—</span>'}</td>
        <td class="ci-mgr-row-actions">
          <button type="button" class="ci-mgr-add" title="${count ? 'Add another copy to this character' : "Add a copy to this character's inventory"}">+ Add</button>
          <button type="button" class="ci-mgr-edit" title="Edit ${this._esc(def.name)}" aria-label="Edit ${this._esc(def.name)}"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg></button>
        </td>`;
      tr.querySelector('.ci-mgr-check').addEventListener('change', () => this._ciMgrUpdateSelection());
      tr.querySelector('.ci-mgr-add').addEventListener('click', () => { this.addCustomLibraryItem(def.name); this._renderCustomItemsList(); this._toastMsg(`${def.name} added to your inventory.`); });
      tr.querySelector('.ci-mgr-edit').addEventListener('click', () => this.editCustomLibraryItem(def.id));
      list.appendChild(tr);
    };
    const onSheet = lib.filter(d => have.get(d.id));
    const rest = lib.filter(d => !have.get(d.id));
    const heading = (text, n) => {
      const tr = document.createElement('tr');
      tr.className = 'ci-mgr-group';
      tr.innerHTML = `<td colspan="5">${text}<span class="ci-mgr-group-count">${n}</span></td>`;
      list.appendChild(tr);
    };
    if (onSheet.length) {
      heading('On this character', onSheet.length);
      onSheet.forEach(addRow);
      if (rest.length) heading('Not on this character', rest.length);
    }
    rest.forEach(addRow);
    this._ciMgrFilter();
    this._ciMgrUpdateSelection();
  },

  // The search: only the rows whose name or details have every word typed.
  _ciMgrFilter() {
    const words = (this.$('ci-mgr-search')?.value || '').toLowerCase().split(/\s+/).filter(Boolean);
    const rows = [...(this.$('ci-manager-list')?.querySelectorAll('.ci-mgr-row') || [])];
    rows.forEach(r => { r.hidden = !words.every(w => r.dataset.search.includes(w)); });
    // A heading goes when the search leaves nothing under it.
    this.$('ci-manager-list')?.querySelectorAll('.ci-mgr-group').forEach(h => {
      let r = h.nextElementSibling, any = false;
      for (; r && !r.classList.contains('ci-mgr-group'); r = r.nextElementSibling) if (!r.hidden) { any = true; break; }
      h.hidden = !any;
    });
    const none = rows.length > 0 && rows.every(r => r.hidden);
    const msg = this.$('ci-manager-nomatch');
    if (msg) msg.hidden = !none;
  },

  // What's picked among the rows on show: a search hides the rest, so they're never acted on unseen.
  _ciMgrVisibleRows() {
    return [...this.$('ci-manager-list').querySelectorAll('.ci-mgr-row')].filter(r => !r.hidden);
  },

  _ciMgrSelectedIds() {
    return this._ciMgrVisibleRows()
      .filter(r => r.querySelector('.ci-mgr-check')?.checked)
      .map(r => r.dataset.id);
  },

  // A copy of each selected item to the inventory, all at once.
  _ciMgrAddSelected() {
    const ids = this._ciMgrSelectedIds();
    if (!ids.length) return;
    const lib = this._ensureLibraryIds();
    const defs = ids.map(id => lib.find(d => d.id === id)).filter(Boolean);
    const inv = this.lv('inventory', []);
    defs.forEach(def => {
      const linkedName = this._syncLinkedResource(def, null);
      inv.push(this._customDefToInvItem(def, { linkedResourceName: linkedName || undefined }));
    });
    this.sv('inventory', inv);
    this.renderInventory();
    this.renderResources();
    this.recalcAll();
    this._syncItemSpells();
    this._renderCustomItemsList();
    this._toastMsg(defs.length === 1 ? `${defs[0].name} added to your inventory.` : `${defs.length} items added to your inventory.`);
  },

  _ciMgrUpdateSelection() {
    const ids = this._ciMgrSelectedIds();
    const total = this._ciMgrVisibleRows().length;
    const addBtn = this.$('ci-mgr-addsel');
    if (addBtn) {
      addBtn.disabled = ids.length === 0;
      addBtn.title = ids.length ? `Add the ${ids.length} selected item${ids.length > 1 ? 's' : ''} to this character's inventory` : 'Select items to add them all at once';
      const cnt = addBtn.querySelector('.ci-mgr-addsel-count');
      if (cnt) cnt.textContent = ids.length ? String(ids.length) : '';
    }
    const delBtn = this.$('ci-mgr-delete');
    if (delBtn) {
      delBtn.disabled = ids.length === 0;
      delBtn.title = ids.length ? `Delete selected (${ids.length})` : 'Delete selected';
      const cnt = delBtn.querySelector('.ci-mgr-trash-count');
      if (cnt) cnt.textContent = ids.length || '';
    }
    const exportBtn = this.$('ci-mgr-export');
    if (exportBtn) {
      exportBtn.disabled = ids.length === 0;
      exportBtn.title = ids.length ? `Export ${ids.length} selected item${ids.length > 1 ? 's' : ''} to a file` : 'Select items to export';
    }
    const selAll = this.$('ci-mgr-selectall');
    if (selAll) {
      selAll.checked = total > 0 && ids.length === total;
      selAll.indeterminate = ids.length > 0 && ids.length < total;
    }
  },

  _ciMgrSelectAll(checked) {
    this._ciMgrVisibleRows().forEach(r => { const cb = r.querySelector('.ci-mgr-check'); if (cb) cb.checked = checked; });
    this._ciMgrUpdateSelection();
  },

  _ciMgrDeleteSelected() {
    const ids = this._ciMgrSelectedIds();
    if (!ids.length) return;
    if (!confirm(`Delete ${ids.length} custom item${ids.length > 1 ? 's' : ''} from your library?\n\nThis cannot be undone. Copies already on a character are not removed.`)) return;
    const idSet = new Set(ids);
    this.sv('customItems', (this.lv('customItems', []) || []).filter(d => !idSet.has(d.id)));
    this._renderCustomItemsList();
  },

  // Strip default/empty values so exported files stay small and readable.
  _cleanEffectsForExport(e) {
    if (!e) return null;
    const out = {};
    ['ac', 'initiative', 'spellAtk', 'spellDc', 'weaponBonus', 'speed', 'hpMax', 'checks'].forEach(k => { if (e[k]) out[k] = e[k]; });
    const ab = {}; this.ABILITIES.forEach(a => { if (e.abilities?.[a]) ab[a] = e.abilities[a]; });
    if (Object.keys(ab).length) out.abilities = ab;
    const abSet = {}; this.ABILITIES.forEach(a => { if (e.abilitiesSet?.[a] != null) abSet[a] = e.abilitiesSet[a]; });
    if (Object.keys(abSet).length) out.abilitiesSet = abSet;
    const sv = {}; ['all', ...this.ABILITIES].forEach(a => { if (e.saves?.[a]) sv[a] = e.saves[a]; });
    if (Object.keys(sv).length) out.saves = sv;
    const sk = {}; Object.entries(e.skills || {}).forEach(([k, v]) => { if (v) sk[k] = v; });
    if (Object.keys(sk).length) out.skills = sk;
    if (e.modBonuses?.length) out.modBonuses = e.modBonuses.map(m => ({ to: m.to, from: m.from }));
    if (e.advantage?.length) out.advantage = e.advantage;
    if (e.spells?.length) out.spells = e.spells.map(s => { const n = this._normSpell(s); return n.cost ? { name: n.name, cost: n.cost } : { name: n.name }; });
    if (e.customAbilities?.length) out.customAbilities = e.customAbilities.map(p => { const o = { name: p.name }; if (p.cost) o.cost = p.cost; if (p.desc) o.desc = p.desc; if (p.uses) o.uses = { ...p.uses }; return o; });
    if (e.condDefenses?.length) out.condDefenses = e.condDefenses.map(d => ({ cond: d.cond, kind: d.kind }));
    if (e.disadvantage?.length) out.disadvantage = e.disadvantage;
    if (e.conditions?.length) out.conditions = [...e.conditions];
    if (e.dmgDefenses?.length) out.dmgDefenses = e.dmgDefenses.map(d => ({ kind: d.kind, type: d.type }));
    return Object.keys(out).length ? out : null;
  },

  _cleanDefForExport(def) {
    const out = { name: def.name, category: def.category || 'gear' };
    if (def.rarity && def.rarity !== 'none') out.rarity = def.rarity;
    if (def.weight) out.weight = def.weight;
    if (def.value) out.value = def.value;
    if (def.qty && def.qty > 1) out.qty = def.qty;
    if (def.category === 'weapon') {
      if (def.damage) out.damage = def.damage;
      if (def.properties) out.properties = def.properties;
      if (def.rangeNormal) out.rangeNormal = def.rangeNormal;
      if (def.rangeLong) out.rangeLong = def.rangeLong;
      if (def.versatileDamage) out.versatileDamage = def.versatileDamage;
      if (def.baseWeapon) out.baseWeapon = def.baseWeapon;
      if (def.weaponKind) out.weaponKind = def.weaponKind;
      if (def.reload) out.reload = def.reload;
    }
    if (def.category === 'armor' && def.armorType) out.armorType = def.armorType;
    if (def.category === 'armor' && def.baseArmorAC) out.baseArmorAC = def.baseArmorAC;
    if (def.category === 'ammo' && def.ammo) out.ammo = JSON.parse(JSON.stringify(def.ammo));
    if (def.category === 'tattoo' && def.placement) out.placement = def.placement;
    if (def.cursed) {
      out.cursed = true;
      if (def.curse) out.curse = def.curse;
      if (def.curseLock === false) out.curseLock = false;
    }
    if (def.tags?.length) out.tags = [...def.tags];
    if (def.description) out.description = def.description;
    if (def.reqAttune) out.reqAttune = def.reqAttune;
    if (def.charges) {
      out.charges = def.charges;
      out.chargeRefresh = def.chargeRefresh || 'dawn';
      if (def.chargeRoll) out.chargeRoll = def.chargeRoll;
    }
    const fx = this._cleanEffectsForExport(def.effects);
    if (fx) out.effects = fx;
    return out;
  },

  _ciMgrExport() {
    const ids = this._ciMgrSelectedIds();
    if (!ids.length) { this._toastMsg('Select the items you want to export first.', true); return; }
    const lib = this.lv('customItems', []) || [];
    const chosen = lib.filter(d => ids.includes(d.id));
    if (!chosen.length) return;
    const payload = { type: 'dnd-custom-items', version: 1, items: chosen.map(d => this._cleanDefForExport(d)) };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `custom-items-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this._toastMsg(`Exported ${chosen.length} item${chosen.length > 1 ? 's' : ''}.`);
  },

  _ciMgrImport(file) {
    const reader = new FileReader();
    reader.onload = () => {
      let items;
      try {
        const data = JSON.parse(reader.result);
        items = Array.isArray(data) ? data : (data.items || data.customItems);
      } catch { this._toastMsg('Could not read that file (invalid JSON).', true); return; }
      if (!Array.isArray(items) || !items.length) { this._toastMsg('No custom items found in that file.', true); return; }
      const lib = this.lv('customItems', []) || [];
      const existingNames = new Set(lib.map(d => (d.name || '').toLowerCase()));
      let added = 0;
      items.forEach(raw => {
        if (!raw || !raw.name || typeof raw.name !== 'string') return;
        const def = { ...raw };
        // Ensure a unique name so an import never clobbers an existing item.
        let name = def.name, n = 2;
        while (existingNames.has(name.toLowerCase())) name = `${def.name} (${n++})`;
        def.name = name;
        def.id = this._genId();
        existingNames.add(name.toLowerCase());
        lib.push(def);
        added++;
      });
      this.sv('customItems', lib);
      this._renderCustomItemsList();
      this._toastMsg(added ? `Imported ${added} item${added > 1 ? 's' : ''}.` : 'Nothing valid to import.', !added);
    };
    reader.onerror = () => this._toastMsg('Could not read that file.', true);
    reader.readAsText(file);
  },

  // A cursed item holds you while it's on (attuned, or switched on), until its curse is broken.
  _curseHolds(item) {
    return !!item?.cursed && item.curseLock !== false && !item.curseBroken && (item.reqAttune ? !!item.attuned : item.active !== false);
  },
  // Trying to part with it asks: keep it, or the curse is broken (remove curse), and then go on.
  _askCurse(item, what, go) {
    if (typeof Dice === 'undefined' || !Dice._ask) return;
    const esc = s => this._esc(s);
    const overlay = Dice._ask(`
      <div class="curse-ask-sigil" aria-hidden="true"><span class="curse-ask-skull"></span></div>
      <h3 class="choice-title curse-ask-title">${esc(item.name)} is cursed</h3>
      <p class="curse-ask-what">You can't ${esc(what)} while its curse holds you.</p>
      ${item.curse ? `<blockquote class="curse-ask-words">${esc(item.curse)}</blockquote>` : ''}
      <p class="curse-ask-how">A <b>remove curse</b> spell, or magic like it, breaks the curse.</p>
      <div class="choice-actions curse-ask-actions">
        <button type="button" class="feat-opts-btn cancel dice-ask-cancel curse-ask-keep">Keep it</button>
        <button type="button" class="feat-opts-btn confirm curse-ask-break"><span class="curse-ask-break-ic" aria-hidden="true"></span>Break the curse</button>
      </div>`, (e, close) => {
      if (!e.target.closest('.curse-ask-break')) return;
      close();
      const inv = this.lv('inventory', []);
      const it = inv.find(i => i.itemId === item.itemId);
      if (it) { it.curseBroken = true; this.sv('inventory', inv); }
      go();
    });
    overlay.classList.add('curse-ask-overlay');
    overlay.querySelector('.dice-ask')?.classList.add('curse-ask');
    overlay.querySelector('.curse-ask-keep')?.focus();
  },

  // Toggle a non-attunement custom item's active state (effects on/off).
  toggleItemActive(itemId) {
    const inv = this.lv('inventory', []);
    const item = inv.find(i => i.itemId === itemId);
    if (!item) return;
    if (item.active !== false && this._curseHolds(item)) { this._askCurse(item, 'switch it off', () => this.toggleItemActive(itemId)); return; }
    item.active = item.active === false;
    // Switched on again, a cursed item's curse comes back.
    if (item.active !== false) delete item.curseBroken;
    this.sv('inventory', inv);
    this.renderInventory();
    this.recalcAll();
    this._syncItemSpells();
  },

  // Spend N charges from an item's linked resource when a spell/ability is used.
  _spendItemCharges(itemId, n, label) {
    const item = (this.lv('inventory', []) || []).find(i => i.itemId === itemId);
    if (!item) return;
    if (!n) { this._toastMsg(`${label} used.`); return; } // no cost — just confirm
    if (!item.linkedResourceName) { this._toastMsg(`${label}: add charges to this item to track uses.`, true); return; }
    const resources = this.lv('resources', []);
    const res = resources.find(r => r.name === item.linkedResourceName);
    if (!res) { this._toastMsg(`${label}: no charge pool found.`, true); return; }
    const remaining = (res.max || 0) - (res.used || 0);
    if (remaining < n) { this._toastMsg(`Not enough charges for ${label} (need ${n}, have ${remaining}).`, true); return; }
    res.used = (res.used || 0) + n;
    this.sv('resources', resources);
    this.renderResources();
    this._toastMsg(`${label}: −${n} charge${n > 1 ? 's' : ''} · ${res.max - res.used} left.`);
  },

  // Lightweight transient message toast (reuses roll-toast styling).
  _toastMsg(text, isError) {
    document.querySelectorAll('.roll-toast').forEach(t => t.remove());
    const toast = document.createElement('div');
    toast.className = 'roll-toast' + (isError ? ' roll-toast-error' : '');
    toast.innerHTML = `<div class="roll-toast-label">${text}</div>`;
    document.body.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => { toast.classList.remove('show'); setTimeout(() => toast.remove(), 300); }, 2600);
  },

  _advLabel(a) {
    if (a.roll === 'attack') return 'Adv: Attacks';
    if (a.roll === 'initiative') return 'Adv: Initiative';
    if (a.roll === 'skill') { const s = this.SKILLS.find(x => x.key === a.key); return 'Adv: ' + (s ? s.label : a.key); }
    if (a.roll === 'save') return 'Adv: ' + (a.key === 'all' ? 'all saves' : (this.ABILITY_NAMES[a.key] || a.key) + ' saves');
    if (a.roll === 'check') return 'Adv: ' + (a.key === 'all' ? 'all checks' : (this.ABILITY_NAMES[a.key] || a.key) + ' checks');
    return 'Adv';
  },
  // With its moment, when it has one.
  _advText(a) { return this._advLabel(a) + (a.when ? ` when ${a.when}` : ''); },

  // Short human-readable badge strings for a custom item's effects.
  _effectBadgeList(item) {
    const e = item.effects;
    if (!e) return [];
    const sgn = v => (v > 0 ? '+' : '') + v;
    const out = [];
    if (e.ac) out.push(`${sgn(e.ac)} AC`);
    if (e.weaponBonus) out.push(`${sgn(e.weaponBonus)} atk & dmg`);
    this.ABILITIES.forEach(ab => {
      if (e.abilitiesSet?.[ab] != null) out.push(`${ab.toUpperCase()} = ${e.abilitiesSet[ab]}`);
      else if (e.abilities?.[ab]) out.push(`${sgn(e.abilities[ab])} ${ab.toUpperCase()}`);
    });
    if (e.saves?.all) out.push(`${sgn(e.saves.all)} all saves`);
    this.ABILITIES.forEach(ab => { if (e.saves?.[ab]) out.push(`${sgn(e.saves[ab])} ${ab.toUpperCase()} save`); });
    Object.entries(e.skills || {}).forEach(([k, v]) => { const s = this.SKILLS.find(x => x.key === k); out.push(`${sgn(v)} ${s ? s.label : k}`); });
    (e.modBonuses || []).forEach(m => {
      const t = this._modBonusTargets().find(x => x.value === m.to);
      if (t) out.push(`${t.label} + ${this._modBonusFromLabel(m.from, true)}`);
    });
    if (e.spellAtk)   out.push(`${sgn(e.spellAtk)} spell atk`);
    if (e.spellDc)    out.push(`${sgn(e.spellDc)} spell DC`);
    if (e.initiative) out.push(`${sgn(e.initiative)} init`);
    if (e.speed) out.push(`${sgn(e.speed)} ft speed`);
    if (e.hpMax) out.push(`${sgn(e.hpMax)} HP max`);
    if (e.checks) out.push(`${sgn(e.checks)} ability checks`);
    (e.advantage || []).forEach(a => out.push(this._advText(a)));
    (e.disadvantage || []).forEach(a => out.push(this._advText(a).replace(/^Adv/, 'Dis')));
    (e.conditions || []).forEach(c => out.push(`Gives you: ${c}`));
    (e.dmgDefenses || []).forEach(d => out.push(`${{ res: 'Resists', vul: 'Vulnerable to', imm: 'Immune to' }[d.kind] || d.kind} ${d.type}`));
    (e.spells || []).forEach(sp => { const n = this._normSpell(sp); out.push(`Casts: ${n.name}${n.cost ? ` (${n.cost}c)` : ''}`); });
    (e.customAbilities || []).forEach(p => out.push(`${p.name}${p.uses ? ` (${this._itemAbilityUsesText(p.uses)})` : p.cost ? ` (${p.cost}c)` : ''}`));
    (e.condDefenses || []).forEach(d => out.push(d.kind === 'imm' ? `Immune: ${d.cond}` : `${d.kind === 'adv' ? 'Adv' : 'Dis'} vs ${d.cond}`));
    if (item.linkedResourceName) {
      const res = (this.lv('resources', []) || []).find(r => r.name === item.linkedResourceName);
      if (res) out.push(`${res.max} charges`);
    }
    return out;
  },

  _customEffectSummary(effects) {
    return this._effectBadgeList({ effects }).slice(0, 4).join(', ');
  },

  // ---- ITEM SEARCH ----
  initItemSearch() {
    const input = this.$('item-search');
    const dropdown = this.$('item-search-results');
    if (!input || !dropdown) return;

    let selectedIdx = -1;

    input.addEventListener('input', () => {
      const query = input.value.toLowerCase().trim();
      if (query.length < 2) { dropdown.style.display = 'none'; return; }

      const matches = DndData.allItems.filter(i => i.name.toLowerCase().includes(query)).slice(0, 30);
      // Custom-library definitions matching the query show first, tagged "custom".
      const customMatches = (this.lv('customItems', []) || []).filter(d => d.name.toLowerCase().includes(query)).slice(0, 10);
      dropdown.innerHTML = '';
      selectedIdx = -1;
      if (!matches.length && !customMatches.length) { dropdown.style.display = 'none'; return; }

      customMatches.forEach(def => {
        const div = document.createElement('div');
        div.className = 'ac-item';
        const bits = [def.category, def.rarity && def.rarity !== 'none' ? def.rarity : '', this._customEffectSummary(def.effects)].filter(Boolean);
        div.innerHTML = `
          <span class="ac-item-name">✦ ${def.name} <small style="color:var(--accent,#a33)">[custom]</small></span>
          <span class="ac-item-detail">${bits.join(' | ')}</span>`;
        div.addEventListener('mousedown', e => e.preventDefault());
        div.addEventListener('click', () => {
          this.addCustomLibraryItem(def.name);
          input.value = '';
          dropdown.style.display = 'none';
        });
        dropdown.appendChild(div);
      });

      matches.forEach((item) => {
        const div = document.createElement('div');
        div.className = 'ac-item';
        let detail = item._type;
        if (item._dmgStr) detail += ` | ${item._dmgStr}`;
        if (item._valueStr) detail += ` | ${item._valueStr}`;
        if (item.weight) detail += ` | ${item.weight} lb.`;
        if (item._propStr) detail += ` | ${item._propStr}`;
        if (item.rarity && item.rarity !== 'none') detail += ` | ${item.rarity}`;
        div.innerHTML = `
          <span class="ac-item-name">${item._iconHtml || ''}${item.name} <small style="color:var(--ink-faint)">[${item._src || ''}]</small></span>
          <span class="ac-item-detail">${detail}</span>`;
        div.addEventListener('mousedown', e => e.preventDefault());
        div.addEventListener('click', () => {
          this.addItemToInventory(item);
          input.value = '';
          dropdown.style.display = 'none';
        });
        dropdown.appendChild(div);
      });
      dropdown.style.display = 'block';
    });

    input.addEventListener('keydown', e => {
      const items = dropdown.querySelectorAll('.ac-item');
      if (e.key === 'ArrowDown') { e.preventDefault(); selectedIdx = Math.min(selectedIdx + 1, items.length - 1); this._updateACSelection(items, selectedIdx); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); selectedIdx = Math.max(selectedIdx - 1, 0); this._updateACSelection(items, selectedIdx); }
      else if (e.key === 'Enter' && selectedIdx >= 0) { e.preventDefault(); items[selectedIdx]?.click(); }
      else if (e.key === 'Escape') { dropdown.style.display = 'none'; }
    });

    input.addEventListener('blur', () => setTimeout(() => dropdown.style.display = 'none', 200));
  },

  initMagicItemSearch() {
    const input = this.$('magic-item-search');
    const dropdown = this.$('magic-item-search-results');
    if (!input || !dropdown) return;

    let selectedIdx = -1;

    input.addEventListener('input', () => {
      const query = input.value.toLowerCase().trim();
      if (query.length < 2) { dropdown.style.display = 'none'; return; }

      const matches = DndData.allItems
        .filter(i => i._isMagic && i.name.toLowerCase().includes(query))
        .slice(0, 30);
      dropdown.innerHTML = '';
      selectedIdx = -1;
      if (!matches.length) { dropdown.style.display = 'none'; return; }

      matches.forEach(item => {
        const div = document.createElement('div');
        div.className = 'ac-item';
        let detail = item.rarity && item.rarity !== 'none' ? item.rarity : item._type;
        if (item._reqAttune) detail += ' | Requires Attunement' + (typeof item._reqAttune === 'string' ? ` (${item._reqAttune})` : '');
        div.innerHTML = `
          <span class="ac-item-name">${item.name} <small style="color:var(--ink-faint)">[${item._src || ''}]</small></span>
          <span class="ac-item-detail">${detail}</span>`;
        div.addEventListener('mousedown', e => e.preventDefault());
        div.addEventListener('click', () => {
          this.addItemToInventory(item);
          input.value = '';
          dropdown.style.display = 'none';
        });
        dropdown.appendChild(div);
      });
      dropdown.style.display = 'block';
    });

    input.addEventListener('keydown', e => {
      const items = dropdown.querySelectorAll('.ac-item');
      if (e.key === 'ArrowDown') { e.preventDefault(); selectedIdx = Math.min(selectedIdx + 1, items.length - 1); this._updateACSelection(items, selectedIdx); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); selectedIdx = Math.max(selectedIdx - 1, 0); this._updateACSelection(items, selectedIdx); }
      else if (e.key === 'Enter' && selectedIdx >= 0) { e.preventDefault(); items[selectedIdx]?.click(); }
      else if (e.key === 'Escape') { dropdown.style.display = 'none'; }
    });

    input.addEventListener('blur', () => setTimeout(() => dropdown.style.display = 'none', 200));
  },

  // Realistic Capacity (on unless switched off): bags hold only what they can carry. Off, they hold
  // anything; what a bag takes (a quiver, arrows) still applies, and it all still counts as carried.
  _bagLimitsOn() { return this.lv('bagLimits', true) !== false; },

  // Returns the max weight a container can hold, or null if unlimited.
  // Checks structured containerCapacity.weight first, then parses the string capacity field.
  _containerMaxWeight(container) {
    if (!this._bagLimitsOn()) return null;
    if (container.containerCapacity?.weight?.[0] != null) return container.containerCapacity.weight[0];
    if (container.capacityStr) {
      const m = String(container.capacityStr).match(/([\d.]+)\s*lb/i);
      if (m) return parseFloat(m[1]);
    }
    return null;
  },

  // What an item weighs in a bag. With Coin Weight off, coins weigh nothing at all, so a pouch
  // holds any number of them.
  _loadWeight(item, countCoins = this.lv('coinWeight', false)) {
    if (item.isCoin && !countCoins) return 0;
    return (parseFloat(item.weight) || 0) * (parseInt(item.qty) || 1);
  },
  // What's in a container now, in pounds, leaving out one item (the one being changed or moved),
  // named by its id or given itself.
  _containerLoad(inv, containerKey, except = null) {
    const countCoins = this.lv('coinWeight', false);
    const left = i => except != null && (i === except || (typeof except === 'string' && i.itemId === except));
    return inv.filter(i => i.containerId === containerKey && !left(i))
      .reduce((sum, i) => sum + this._loadWeight(i, countCoins), 0);
  },
  // How a container's load reads: "5.5 lb./6 lb."
  _lbText(n) { return `${Number.isInteger(n) ? n : parseFloat(n.toFixed(2))} lb.`; },

  // What a container sees an item as: made ammunition by what fires it (a bow's arrows go in a
  // quiver, a sling's bullets in a pouch), whatever it's called; anything else by its name.
  _AMMO_CONTAINER_NAMES: { bow: ['arrow'], crossbow: ['crossbow bolt'], 'bow-crossbow': ['arrow', 'crossbow bolt'], sling: ['sling bullet'], blowgun: ['blowgun needle'], firearm: ['renaissance bullet', 'modern bullet', 'energy cell'], any: ['arrow', 'crossbow bolt', 'sling bullet', 'blowgun needle'] },
  _containerNamesFor(item) {
    const names = typeof item === 'string' ? [item] : item?.ammo ? (this._AMMO_CONTAINER_NAMES[item.ammo.for] || this._AMMO_CONTAINER_NAMES['bow-crossbow']) : [item?.name || ''];
    return names.map(n => n.toLowerCase().replace(/\s*\(\d+\)\s*$/, '').trim());
  },
  // "arrow|phb" holds Arrow, Arrows (20) and Arrow +1.
  _containerKeyFits(key, names) {
    const base = key.split('|')[0].toLowerCase();
    return names.some(lower => lower === base || lower === base + 's' || lower + 's' === base || lower.startsWith(base) || base.startsWith(lower));
  },

  // Returns the max item count a container allows for a given item, or null if unlimited.
  // 5etools stores this as containerCapacity.item: [{"arrow|phb": 20}] where the value is the count.
  _containerMaxItemCount(container, item) {
    const restrictions = container.containerCapacity?.item;
    if (!restrictions || !this._bagLimitsOn()) return null;
    const names = this._containerNamesFor(item);
    for (const r of restrictions) {
      if (typeof r !== 'object' || r === null) continue;
      for (const [key, val] of Object.entries(r)) {
        if (typeof val === 'number' && this._containerKeyFits(key, names)) return val;
      }
    }
    return null;
  },

  // Strict fallback for items not found in 5etools data (containerCapacity is the primary check)
  _CONTAINER_NAMES: /^(backpacks?|bags? of holding|chests?|sacks?|haversacks?|portable holes?|heward's handy haversacks?|pouche?s?)$/i,

  // Items that have containerCapacity in the data but are liquid/consumable vessels — NOT gear bags
  _LIQUID_CONTAINERS: {
    'waterskin': 4,
    'flask':     1,
    'vial':      1,
    'jug':       1,
    'pitcher':   1,
    'pot':       1,
    'tankard':   1,
    'bottle':    1,
  },

  _isLiquidContainer(name) {
    return Object.prototype.hasOwnProperty.call(this._LIQUID_CONTAINERS, (name || '').toLowerCase().trim());
  },

  _MAX_INVENTORY_ITEMS: 500,

  addItemToInventory(item) {
    // A magic item that goes on a kind of armor or weapon (Last Stand Armor, Flame Tongue): which one, first.
    if (typeof isVariantTemplate === 'function' && isVariantTemplate(item)) {
      this._chooseVariantBase(item, made => this.addItemToInventory(made));
      return;
    }
    // Detect spell scroll — prompt user to assign a spell before adding
    const tc = (item.type || '').split('|')[0].toUpperCase();
    if (tc === 'SC' && !item._scrollSpellAssigned) {
      const scrollLevel = this._parseScrollLevel(item.name);
      if (scrollLevel !== null) {
        this._promptScrollSpellPicker(item, scrollLevel);
        return;
      }
    }

    const inv = this.lv('inventory', []);
    if (inv.length >= this._MAX_INVENTORY_ITEMS) {
      alert(`Your inventory is full (${this._MAX_INVENTORY_ITEMS} different items). Remove something first.`);
      return;
    }
    // Volume-only containerCapacity (liquid vessels) should NOT become folder containers
    const hasVolumeOnlyCapacity = item.containerCapacity
      && !item.containerCapacity.weight
      && !item.containerCapacity.item
      && item.containerCapacity.volume;
    const isContainer = !!(
      (!hasVolumeOnlyCapacity && item.containerCapacity) ||
      this._CONTAINER_NAMES.test(item.name || '')
    );
    const isLiquid = this._isLiquidContainer(item.name);
    if (!isContainer && !isLiquid) {
      const same = inv.filter(i => i.name === item.name && !i.isContainer && i.scrollSpell === item._scrollSpell);
      // One more joins a stack, unless that stack is in a bag with no room for it.
      const fullBag = s => {
        const bag = s.containerId ? inv.find(c => c.containerKey === s.containerId) : null;
        if (!bag) return null;
        const max = this._containerMaxWeight(bag), each = this._loadWeight({ ...s, qty: 1 });
        if (max != null && each > 0 && this._containerLoad(inv, bag.containerKey) + each > max + 1e-9) return bag;
        const maxCount = this._containerMaxItemCount(bag, s);
        if (maxCount != null && inv.filter(i => i.containerId === bag.containerKey && this._containerAcceptsItem(bag, i)).reduce((n, i) => n + (parseInt(i.qty) || 1), 0) + 1 > maxCount) return bag;
        return null;
      };
      const existing = same.find(s => !fullBag(s));
      if (existing) { existing.qty++; this.sv('inventory', inv); this.renderInventory(); return; }
      // Every stack is in a full bag: this one starts a stack of its own, loose.
      if (same.length) this._showInvWarning(`${fullBag(same[0]).name} is full, so the new ${item.name} is with your loose gear.`);
    }
    const containerKey = isContainer
      ? (Date.now().toString(36) + Math.random().toString(36).slice(2))
      : undefined;
    const maxPints = isLiquid ? this._LIQUID_CONTAINERS[item.name.toLowerCase().trim()] : 0;
    const PINT_LBS = 1;
    const fullWeight = item.weight || 0;
    const emptyWeight = isLiquid ? Math.max(0, fullWeight - maxPints * PINT_LBS) : 0;

    inv.push({
      ...getItemBonusFields(item),
      name: item._scrollSpell ? `Spell Scroll (${item._scrollSpell})` : item.name,
      type: item._type,
      typeCode: (item.type || '').split('|')[0],
      damage: item._dmgStr || '', properties: item._propStr || '', weight: fullWeight,
      value: item._valueStr || '', ac: item.ac || 0,
      rarity: item.rarity || 'none', category: item._category, qty: 1,
      reqAttune: item._reqAttune || false, attuned: false,
      bonusSpellAttack: item._bonusSpellAttack || 0,
      bonusSpellSaveDc: item._bonusSpellSaveDc || 0,
      description: typeof entriesToHtml === 'function' ? entriesToHtml(item.entries) : '',
      isContainer, containerOpen: true, containerId: null,
      itemId: Date.now().toString(36) + Math.random().toString(36).slice(2),
      ...(item._scrollSpell && { scrollSpell: item._scrollSpell }),
      ...(item._variantOf && { variantOf: { ...item._variantOf } }),
      ...(item._coinKey && { isCoin: true, coinKey: item._coinKey }),
      ...(item.tattoo && { tattoo: true }),
      ...(isContainer && { containerKey, containerCapacity: item.containerCapacity || null, capacityStr: item.capacity || null }),
      ...(isLiquid && { pints: maxPints, emptyWeight, liquidKey: Date.now().toString(36) + Math.random().toString(36).slice(2) }),
    });
    this.sv('inventory', inv);
    this.renderInventory();

    // Auto-detect magic item charges and offer to track as a resource
    if (item._isMagic || (item.rarity && item.rarity !== 'none')) {
      if (typeof ClassResources !== 'undefined') {
        const charges = ClassResources.detectItemCharges(item);
        if (charges) {
          const resources = this.lv('resources', []);
          const resName = `${item.name} Charges`;
          if (!resources.some(r => r.name === resName)) {
            if (confirm(`"${item.name}" has ${charges.max} charges (recharges ${charges.refresh === 'dawn' ? 'at dawn' : 'on ' + charges.refresh.toUpperCase()}). Track as a resource?`)) {
              resources.push({
                name: resName,
                max: charges.max,
                used: 0,
                refresh: charges.refresh,
                ...(charges.rechargeRoll && { rechargeRoll: charges.rechargeRoll }),
              });
              this.sv('resources', resources);
              this.renderResources();
            }
          }
        }
      }
    }
  },

  removeFromInventory(itemId) {
    const all = this.lv('inventory', []);
    const removed = all.find(i => i.itemId === itemId);
    if (this._curseHolds(removed)) { this._askCurse(removed, 'get rid of it', () => this.removeFromInventory(itemId)); return; }
    const inv = all.filter(i => i.itemId !== itemId);
    this.sv('inventory', inv);
    // Drop any resource that was auto-created for this custom item.
    if (removed?.linkedResourceName) this._removeLinkedResource(removed.linkedResourceName);
    this.renderInventory();
    // Recompute derived stats in case the item carried live effects.
    if (removed?.effects) this.recalcAll();
    // Remove any spells this item granted.
    if (removed?.effects?.spells?.length) this._syncItemSpells();
  },

  _removeLinkedResource(name) {
    const resources = this.lv('resources', []);
    const next = resources.filter(r => r.name !== name);
    if (next.length !== resources.length) {
      this.sv('resources', next);
      this.renderResources();
    }
  },

  removeContainerFromInventory(containerKey) {
    const inv = this.lv('inventory', []);
    const contained = inv.filter(i => i.containerId === containerKey);

    if (contained.length > 0) {
      // Show confirmation popup
      this._showBagDeletePopup(containerKey, contained.length);
      return;
    }

    const newInv = inv.filter(i => i.containerKey !== containerKey);
    this.sv('inventory', newInv);
    this.renderInventory();
  },

  _showBagDeletePopup(containerKey, itemCount) {
    const existing = document.getElementById('bag-delete-popup');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'bag-delete-popup';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.45);z-index:9999;display:flex;align-items:center;justify-content:center;';

    const modal = document.createElement('div');
    modal.style.cssText = 'background:var(--white);border-radius:var(--radius);padding:20px 24px;max-width:320px;width:90%;box-shadow:0 8px 32px rgba(0,0,0,0.25);font-family:var(--font-body);';
    modal.innerHTML = `
      <div style="font-weight:700;font-size:1rem;color:var(--ink);margin-bottom:8px;">Delete bag?</div>
      <div style="font-size:0.85rem;color:var(--ink-light);margin-bottom:18px;">This bag contains <strong>${itemCount} item${itemCount !== 1 ? 's' : ''}</strong>. What would you like to do?</div>
      <div style="display:flex;flex-direction:column;gap:8px;">
        <button id="bag-del-all" style="background:#c0392b;color:#fff;border:none;border-radius:var(--radius);padding:8px 14px;cursor:pointer;font-size:0.85rem;font-family:var(--font-body);font-weight:600;">Delete bag and all items</button>
        <button id="bag-del-only" style="background:var(--parchment-dk);color:var(--ink);border:1px solid var(--border);border-radius:var(--radius);padding:8px 14px;cursor:pointer;font-size:0.85rem;font-family:var(--font-body);">Delete bag only — move items to inventory</button>
        <button id="bag-del-cancel" style="background:none;color:var(--ink-faint);border:none;border-radius:var(--radius);padding:6px 14px;cursor:pointer;font-size:0.82rem;font-family:var(--font-body);">Cancel</button>
      </div>`;

    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    document.getElementById('bag-del-cancel').addEventListener('click', () => overlay.remove());

    document.getElementById('bag-del-all').addEventListener('click', () => {
      const inv = this.lv('inventory', []).filter(i => i.containerKey !== containerKey && i.containerId !== containerKey);
      this.sv('inventory', inv);
      this.renderInventory();
      overlay.remove();
    });

    document.getElementById('bag-del-only').addEventListener('click', () => {
      const inv = this.lv('inventory', [])
        .filter(i => i.containerKey !== containerKey)
        .map(i => i.containerId === containerKey ? { ...i, containerId: null } : i);
      this.sv('inventory', inv);
      this.renderInventory();
      overlay.remove();
    });
  },

  _saveInvQty(itemId, qty) {
    const inv = this.lv('inventory', []);
    const it = inv.find(i => i.itemId === itemId);
    if (!it) return;
    // If inside a container, validate capacity before saving
    if (it.containerId) {
      const container = inv.find(i => i.containerKey === it.containerId);
      if (container) {
        const maxWeight = this._containerMaxWeight(container);
        const each = this._loadWeight({ ...it, qty: 1 });
        if (maxWeight != null && each > 0) {
          const otherWeight = this._containerLoad(inv, container.containerKey, it);
          if (otherWeight + each * qty > maxWeight + 1e-9) {
            const maxQty = Math.max(1, Math.floor((maxWeight - otherWeight) / each + 1e-9));
            this._showInvWarning(`${container.name} can only fit ${maxQty}× ${it.name} (${maxWeight} lb. limit).`);
            it.qty = maxQty;
            this.sv('inventory', inv);
            this.renderInventory();
            return;
          }
        }
        const maxCount = this._containerMaxItemCount(container, it);
        if (maxCount != null && qty > maxCount) {
          this._showInvWarning(`${container.name} can only hold ${maxCount} ${this._containerAcceptedLabel(container)}.`);
          it.qty = maxCount;
          this.sv('inventory', inv);
          this.renderInventory();
          return;
        }
      }
    }
    it.qty = qty;
    this.sv('inventory', inv);
    this.renderCarryCapacity();
    this.refreshAttackList();
  },

  _showSplitPopup(item) {
    const existing = document.getElementById('inv-split-popup');
    if (existing) existing.remove();

    const total = item.qty;
    const half  = Math.floor(total / 2);

    const overlay = document.createElement('div');
    overlay.id = 'inv-split-popup';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;padding:16px;';

    overlay.innerHTML = `
      <div style="background:var(--parchment);border:2px solid var(--border);border-radius:8px;box-shadow:0 8px 40px rgba(0,0,0,0.35);width:100%;max-width:340px;font-family:var(--font-body);">
        <div style="padding:14px 18px 10px;border-bottom:1px solid var(--border);background:var(--parchment-dk,var(--parchment));border-radius:6px 6px 0 0;display:flex;align-items:center;justify-content:space-between;">
          <span style="font-family:var(--font-title);font-size:1rem;font-weight:700;color:var(--ink);">Split ${item.name}</span>
          <button id="inv-split-close" style="background:none;border:none;cursor:pointer;font-size:1rem;color:var(--ink-light);padding:2px 6px;border-radius:3px;">✕</button>
        </div>
        <div style="padding:18px 20px 14px;display:flex;flex-direction:column;gap:14px;">
          <div style="display:flex;align-items:center;justify-content:center;gap:10px;font-size:1.1rem;font-weight:700;color:var(--ink);">
            <span id="inv-split-a" style="min-width:32px;text-align:right;">${half}</span>
            <span style="color:var(--ink-faint);font-size:0.9rem;">⇄</span>
            <span id="inv-split-b" style="min-width:32px;text-align:left;">${total - half}</span>
          </div>
          <input id="inv-split-slider" type="range" min="1" max="${total - 1}" value="${half}"
            style="width:100%;accent-color:var(--gold-dark);cursor:pointer;">
          ${item.weight ? `<div id="inv-split-weight" style="text-align:center;font-size:0.72rem;color:var(--ink-faint);">${(item.weight * half).toFixed(2).replace(/\.?0+$/,'')} lb. &nbsp;⇄&nbsp; ${(item.weight * (total - half)).toFixed(2).replace(/\.?0+$/,'')} lb.</div>` : ''}
        </div>
        <div style="padding:10px 18px 14px;border-top:1px solid var(--border);background:var(--parchment-dk,var(--parchment));border-radius:0 0 6px 6px;display:flex;gap:8px;justify-content:flex-end;">
          <button id="inv-split-cancel" style="background:var(--parchment-dk);border:1px solid var(--border);border-radius:var(--radius);padding:6px 14px;cursor:pointer;font-size:0.82rem;font-family:var(--font-body);color:var(--ink);">Cancel</button>
          <button id="inv-split-confirm" style="background:var(--gold-dark,#7a5c1e);color:#fff;border:none;border-radius:var(--radius);padding:6px 16px;cursor:pointer;font-size:0.85rem;font-family:var(--font-body);font-weight:600;">Split</button>
        </div>
      </div>`;

    document.body.appendChild(overlay);

    const slider  = overlay.querySelector('#inv-split-slider');
    const aEl     = overlay.querySelector('#inv-split-a');
    const bEl     = overlay.querySelector('#inv-split-b');
    const wEl     = overlay.querySelector('#inv-split-weight');

    slider.addEventListener('input', () => {
      const a = parseInt(slider.value);
      const b = total - a;
      aEl.textContent = a;
      bEl.textContent = b;
      if (wEl && item.weight) {
        const fmt = n => parseFloat(n.toFixed(2)).toString();
        wEl.innerHTML = `${fmt(item.weight * a)} lb. &nbsp;⇄&nbsp; ${fmt(item.weight * b)} lb.`;
      }
    });

    const close = () => overlay.remove();
    overlay.querySelector('#inv-split-close').addEventListener('click', close);
    overlay.querySelector('#inv-split-cancel').addEventListener('click', close);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });

    overlay.querySelector('#inv-split-confirm').addEventListener('click', () => {
      this._splitInvItem(item, parseInt(slider.value));
      close();
    });
  },

  _splitInvItem(item, splitQty) {
    const inv = this.lv('inventory', []);
    const it  = inv.find(i => i.itemId === item.itemId);
    if (!it || splitQty < 1 || splitQty >= it.qty) return;
    it.qty -= splitQty;
    inv.push({ ...it, qty: splitQty, itemId: Date.now().toString(36) + Math.random().toString(36).slice(2) });
    this.sv('inventory', inv);
    this.renderInventory();
  },

  _mergeInvItem(item) {
    const inv = this.lv('inventory', []);
    const loc = item.containerId ?? null;
    const dupes = inv.filter(i => i.name === item.name && (i.containerId ?? null) === loc && i.itemId !== item.itemId && !i.isContainer);
    if (!dupes.length) { this._showInvWarning(`No other ${item.name} stacks to merge.`); return; }
    const target = inv.find(i => i.itemId === item.itemId);
    target.qty += dupes.reduce((sum, i) => sum + (i.qty || 1), 0);
    const dupeIds = new Set(dupes.map(i => i.itemId));
    this.sv('inventory', inv.filter(i => !dupeIds.has(i.itemId)));
    this.renderInventory();
  },

  // Returns true if the container accepts the named item.
  // Item-type restrictions are only enforced for ammo-specific containers (no weight capacity).
  // General containers (backpack, pouch, chest, etc.) with a weight limit accept anything.
  // `item` is the inventory item, or just a name.
  _containerAcceptsItem(container, item) {
    const restrictions = container.containerCapacity?.item;
    if (!restrictions) return true;
    // If the container also has a weight capacity, treat it as general-purpose — accept anything.
    if (container.containerCapacity?.weight?.[0] != null) return true;
    const accepted = restrictions
      .filter(r => typeof r === 'object' && r !== null)
      .flatMap(r => Object.keys(r));
    if (!accepted.length) return true;
    const names = this._containerNamesFor(item);
    return accepted.some(key => this._containerKeyFits(key, names));
  },

  _moveToContainer(itemId, containerKey) {
    const inv = this.lv('inventory', []);
    const item = inv.find(i => i.itemId === itemId) || inv.find(i => i.name === itemId);
    if (!item) { this.renderInventory(); return; }
    if (containerKey) {
      const container = inv.find(i => i.containerKey === containerKey || i.name === containerKey);
      if (container) {
        if (!this._containerAcceptsItem(container, item)) {
          this._showInvWarning(`${container.name} can only hold ${this._containerAcceptedLabel(container)}.`);
          return;
        }
        const maxWeight = this._containerMaxWeight(container);
        if (maxWeight != null) {
          // Not counting the item itself, if it's in this container already.
          const currentWeight = this._containerLoad(inv, container.containerKey, item);
          const itemWeight = this._loadWeight(item);
          if (itemWeight > 0 && currentWeight + itemWeight > maxWeight + 1e-9) {
            this._showInvWarning(`${container.name} is full (${this._lbText(currentWeight)}/${maxWeight} lb.). Remove items first.`);
            return;
          }
        }
        const maxCount = this._containerMaxItemCount(container, item);
        if (maxCount != null) {
          const currentCount = inv
            .filter(i => i.containerId === container.containerKey && this._containerAcceptsItem(container, i))
            .reduce((sum, i) => sum + (i.qty || 1), 0);
          if (currentCount + (item.qty || 1) > maxCount) {
            this._showInvWarning(`${container.name} can only hold ${maxCount} ${this._containerAcceptedLabel(container)}.`);
            return;
          }
        }
      }
    }
    item.containerId = containerKey || null;
    this.sv('inventory', inv);
    this.renderInventory();
  },

  _containerAcceptedLabel(container) {
    const restrictions = container.containerCapacity?.item;
    if (!restrictions) return 'items';
    const accepted = restrictions.filter(r => typeof r === 'object' && r !== null).flatMap(r => Object.keys(r));
    if (!accepted.length) return 'items';
    return accepted.map(key => {
      const [name, src] = key.split('|');
      const pretty = name.replace(/\b\w/g, c => c.toUpperCase()) + 's';
      return src ? `${pretty} [${src.toUpperCase()}]` : pretty;
    }).join(', ');
  },

  _showInvWarning(msg) {
    const existing = document.getElementById('inv-drop-warning');
    if (existing) existing.remove();
    const el = document.createElement('div');
    el.id = 'inv-drop-warning';
    el.className = 'inv-warning-toast';
    el.textContent = msg;
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 300);
    }, 3000);
  },

  _makeInvCard(item, draggable = false) {
    let detail = '';
    const damageText = item.damageParts?.length ? this._damageText(item) : item.damage;
    if (damageText) detail += damageText;
    const dataRange = !item.rangeNormal && item.category === 'weapon' ? this._weaponProfile(item.name)?.range : null;
    const rangeStr = this._itemRangeStr(item) || (dataRange ? `Range ${this._weaponRangeText(dataRange)}` : '');
    if (rangeStr) detail += (detail ? ' | ' : '') + rangeStr;
    if (item.properties) detail += (detail ? ' | ' : '') + item.properties;
    if (item.ac) detail += (detail ? ' | ' : '') + `AC ${item.ac}`;
    if (item.weight) detail += (detail ? ' | ' : '') + `${item.weight} lb.`;
    if (item.value) detail += (detail ? ' | ' : '') + item.value;
    if (item.rarity && item.rarity !== 'none') detail += (detail ? ' | ' : '') + item.rarity;
    // Ammunition, made or from the rules, reads like a plain arrow: its weight and worth. What it does,
    // its kinds and its rarity are in its tooltip (the rarity is its colour too).
    const isAmmo = !!item.ammo || String(item.typeCode || '').toUpperCase() === 'A';
    if (isAmmo) detail = [item.weight ? `${item.weight} lb.` : '', item.value || ''].filter(Boolean).join(' | ');
    // A tattoo says where it is; there's one of it, on your skin.
    const isTattoo = !!item.tattoo || item.category === 'tattoo';
    if (isTattoo && item.placement) detail = this._esc(item.placement) + (detail ? ' | ' + detail : '');

    const isLiquid = this._isLiquidContainer(item.name);
    const totalWeight = item.weight ? item.weight * (item.qty || 1) : 0;
    // Its actions sit in a small toolbar on the card's top edge, shown when the card is pointed at or
    // focused: split (more than one), merge (another stack of it in the same place) and remove.
    const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const otherStacks = (this.lv('inventory', []) || []).some(i => i.name === item.name && (i.containerId ?? null) === (item.containerId ?? null) && i.itemId !== item.itemId && !i.isContainer);
    const tools = ({ split, merge }) => `<div class="inv-tools" role="group" aria-label="${esc(item.name)}">
        <button type="button" class="inv-tool inv-split-btn" title="Split this stack" aria-label="Split stack"${split ? '' : ' hidden'}></button>
        <button type="button" class="inv-tool inv-merge-btn" title="Merge the other ${esc(item.name)} stacks into this one" aria-label="Merge stacks"${merge && otherStacks ? '' : ' hidden'}></button>
        <button type="button" class="inv-tool inv-del-btn" title="Remove" aria-label="Remove ${esc(item.name)}"></button>
      </div>`;
    const totalWStr = (!isLiquid && totalWeight) ? `${Number.isInteger(totalWeight) ? totalWeight : totalWeight.toFixed(2)} lb.` : '';

    const card = document.createElement('div');
    card.className = 'inv-card';
    const rarity = this._rarityKey(item.rarity);
    if (rarity) card.dataset.rarity = rarity;
    if (draggable) { card.draggable = true; card.dataset.item = item.name; }

    if (isLiquid) {
      // Liquid containers: no qty controls, only pint tracker
      card.innerHTML = `
        ${tools({ split: false, merge: false })}
        <div class="inv-card-info">
          <div class="inv-card-name">${item.name}</div>
          ${detail ? `<div class="inv-card-detail">${detail}</div>` : ''}
        </div>
        <div class="inv-card-qty">
          <div class="inv-pints-row"></div>
        </div>`;

      const maxPints   = this._LIQUID_CONTAINERS[item.name.toLowerCase().trim()];
      const curPints   = item.pints ?? maxPints;
      const PINT_LBS   = 1;
      const emptyWeight = item.emptyWeight ?? Math.max(0, (item.weight || 0) - maxPints * PINT_LBS);

      const pintsRow = card.querySelector('.inv-pints-row');
      pintsRow.innerHTML = `
        <button class="qty-btn inv-pints-minus" tabindex="-1">−</button>
        <span class="inv-pints-val${curPints === 0 ? ' inv-pints-empty' : ''}">
          <span class="inv-pints-cur">${curPints}</span><span class="inv-pints-max">/${maxPints} pt</span>
        </span>
        <button class="qty-btn inv-pints-plus" tabindex="-1">+</button>`;

      const valEl = pintsRow.querySelector('.inv-pints-val');
      const curEl = pintsRow.querySelector('.inv-pints-cur');

      const savePints = (v) => {
        v = Math.max(0, Math.min(maxPints, v));
        const inv2 = this.lv('inventory', []);
        const it2  = item.liquidKey
          ? inv2.find(i => i.liquidKey === item.liquidKey)
          : inv2.find(i => i.name === item.name);
        // Filling it in a bag can't take the bag past what it holds: the liquid weighs as much as
        // anything else in there. It fills as far as there's room.
        const was = it2?.pints ?? curPints;
        const bag = it2?.containerId ? inv2.find(i => i.containerKey === it2.containerId) : null;
        const bagMax = bag ? this._containerMaxWeight(bag) : null;
        if (bagMax != null && v > was) {
          const room = bagMax - this._containerLoad(inv2, bag.containerKey, it2) - emptyWeight;
          const fits = Math.max(was, Math.floor(room / PINT_LBS + 1e-9));
          if (v > fits) {
            this._showInvWarning(`${bag.name} is full: the ${item.name} can only hold ${fits} pint${fits === 1 ? '' : 's'} in it (${bagMax} lb. limit).`);
            v = fits;
            if (v === was) return;
          }
        }
        curEl.textContent = v;
        valEl.classList.toggle('inv-pints-empty', v === 0);
        const newWeight = emptyWeight + v * PINT_LBS;
        if (it2) { it2.pints = v; it2.weight = newWeight; this.sv('inventory', inv2); }
        const detailEl = card.querySelector('.inv-card-detail');
        if (detailEl) detailEl.textContent = detailEl.textContent.replace(/[\d.]+\s*lb\./, `${newWeight} lb.`);
        this.renderInventory();
      };

      pintsRow.querySelector('.inv-pints-minus').addEventListener('click', () => savePints(parseInt(curEl.textContent || 0) - 1));
      pintsRow.querySelector('.inv-pints-plus').addEventListener('click',  () => savePints(parseInt(curEl.textContent || 0) + 1));

      // Delete by liquidKey so each waterskin is independent
      card.querySelector('.inv-del-btn').addEventListener('click', () => {
        if (item.liquidKey) {
          const inv2 = this.lv('inventory', []).filter(i => i.liquidKey !== item.liquidKey);
          this.sv('inventory', inv2); this.renderInventory();
        } else {
          this.removeFromInventory(item.itemId);
        }
      });
    } else {
      // Normal items: qty controls
      const nameIcon = item.isCoin && item.coinKey
        ? `<span class="coin-icon coin-${item.coinKey}" aria-hidden="true"></span>`
        : '';
      card.innerHTML = `
        ${tools({ split: !isTattoo && item.qty > 1, merge: !isTattoo })}
        <div class="inv-card-info">
          <div class="inv-card-name">${nameIcon}${item.name}</div>
          ${detail ? `<div class="inv-card-detail">${detail}</div>` : ''}
        </div>
        <div class="inv-card-qty">
          ${isTattoo ? '' : `<div class="qty-wrap">
            <div class="qty-controls">
              <button class="qty-btn qty-minus" tabindex="-1">−</button>
              <input type="text" inputmode="numeric" enterkeyhint="done" autocomplete="off" value="${this._fmtCount(item.qty)}" data-item="${this._esc(item.name)}" aria-label="How many" title="${(item.qty || 1).toLocaleString('en-US')}">
              <button class="qty-btn qty-plus" tabindex="-1">+</button>
            </div>
            ${totalWStr ? `<div class="inv-card-total-weight">${totalWStr}</div>` : ''}
          </div>`}
        </div>`;
      if (isTattoo) card.classList.add('inv-card-tattoo');

      // The box shows the count short (1.5k); typing in it shows all of it.
      const input = card.querySelector('input');
      let count = Math.max(1, parseInt(item.qty) || 1);
      const showCount = () => {
        input.value = document.activeElement === input ? String(count) : this._fmtCount(count);
        input.title = count.toLocaleString('en-US');
      };
      const applyQty = (qty) => {
        count = Math.min(this.MAX_STACK, Math.max(1, qty));
        showCount();
        const tw = card.querySelector('.inv-card-total-weight');
        if (tw && item.weight) { const t = item.weight * count; tw.textContent = `${Number.isInteger(t) ? t : t.toFixed(2)} lb.`; }
        const splitBtn = card.querySelector('.inv-split-btn');
        if (splitBtn) splitBtn.hidden = count <= 1;
        this._saveInvQty(item.itemId, count);
      };
      input?.addEventListener('focus', () => { input.value = String(count); setTimeout(() => input.select(), 0); });
      input?.addEventListener('blur', showCount);
      input?.addEventListener('change', e => { const n = this._parseCount(e.target.value); if (n === null) showCount(); else applyQty(n); });
      input?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
      card.querySelector('.qty-minus')?.addEventListener('click', () => applyQty(count - 1));
      card.querySelector('.qty-plus')?.addEventListener('click',  () => applyQty(count + 1));
      card.querySelector('.inv-del-btn').addEventListener('click', () => this.removeFromInventory(item.itemId));
      card.querySelector('.inv-split-btn')?.addEventListener('click', e => { e.stopPropagation(); this._showSplitPopup(item); });
      card.querySelector('.inv-merge-btn').addEventListener('click', e => { e.stopPropagation(); this._mergeInvItem(item); });
    }

    // Set flag on qty mousedown so the re-render triggered by the click doesn't
    // immediately show the tooltip on the freshly built card's mouseenter.
    // The flag is cleared lazily on the next mousemove over the card body,
    // which also re-shows the tooltip so it comes back as soon as the cursor moves.
    card.querySelector('.qty-controls')?.addEventListener('mousedown', () => { this._invQtyActive = true; });

    const _qtySelectors = '.qty-btn, .qty-controls input, .inv-tools';
    const _showTooltip = (e) => {
      // Made ammunition is its own: a rules item of the same name doesn't stand in for it.
      const found = item.custom && item.ammo ? null : this._findDndItem(item.name);
      let descHtml = (found?.entries && typeof entriesToHtml === 'function')
        ? entriesToHtml(found.entries)
        : (item.description || '');
      if (item.ammo) descHtml = this._ammoDetailsHtml(item) + descHtml + '<p class="inv-tooltip-hint">Load it on a weapon in your attacks: each attack uses one.</p>';
      const kinds = isAmmo ? this._itemBadges(item) : [];
      if (!descHtml && !found && !kinds.length && !isTattoo) return;
      const src  = found ? (found._src || '') : '';
      const page = found?.page ? ` p${found.page}` : '';
      const type = item.type || (found ? found._type || '' : '');
      const rarity = isAmmo && item.rarity && item.rarity !== 'none' ? item.rarity.replace(/\b\w/g, c => c.toUpperCase()) : '';
      const where = isTattoo && item.placement ? this._esc(item.placement) : '';
      const meta = [src + page, type, rarity, where].filter(Boolean).join(' · ');
      this._showInvTooltip(item.name, meta, descHtml, e, kinds);
    };

    // Tooltip: show item description on hover (suppress over qty controls)
    card.addEventListener('mouseenter', e => {
      if (this._invQtyActive || e.target.closest(_qtySelectors)) return;
      _showTooltip(e);
    });
    card.addEventListener('mousemove', e => {
      if (e.target.closest(_qtySelectors)) { this._hideInvTooltip(); return; }
      if (this._invQtyActive) this._invQtyActive = false;
      const tip = document.getElementById('inv-tooltip');
      if (!tip || tip.style.display === 'none') { _showTooltip(e); return; }
      this._positionInvTooltip(e);
    });
    card.addEventListener('mouseleave', () => this._hideInvTooltip());

    // Custom-item footer. Attunement is shown/managed in the Magic Items panel
    // and the Custom Items manager, so attunement items stay plain here (no note,
    // no greying). Non-attunement items keep their Active/Off toggle.
    if (item.custom) {
      card.classList.add('inv-card-custom');
      // Its Active switch, only when it gives something (a bonus, a spell, an ability...): an item
      // for selling or a quest has nothing to switch.
      if (!item.reqAttune && item.effects && this._hasAnyEffect(item.effects)) {
        const gated = this._itemEffectActive(item);
        if (item.effects && this._hasAnyEffect(item.effects) && !gated) card.classList.add('inv-card-inactive');
        const on = item.active !== false;
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = `inv-fx-toggle ${on ? 'on' : 'off'}`;
        toggle.setAttribute('aria-pressed', on ? 'true' : 'false');
        toggle.title = on ? 'Active: what this item gives counts on your sheet. Click to switch it off.' : 'Off: what this item gives doesn\'t count. Click to switch it on.';
        toggle.textContent = on ? 'Active' : 'Off';
        toggle.addEventListener('click', e => { e.stopPropagation(); this.toggleItemActive(item.itemId); });
        card.insertBefore(toggle, card.querySelector('.inv-card-qty'));
      }
    }
    // An item that needs attunement says whether it has it. Attuning takes an hour, so it's done at a rest.
    if (item.reqAttune) {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `inv-attune-pill${item.attuned ? ' on' : ''}`;
      pill.textContent = item.attuned ? 'Attuned' : 'Not attuned';
      const cond = typeof item.reqAttune === 'string' ? ` It needs attunement ${item.reqAttune}.` : '';
      pill.title = (item.attuned ? 'Attuned: its magic works for you.' : 'Not attuned: its magic doesn\'t work for you until you attune to it.') + cond + ' Attune or end attunement during a Short or Long Rest.';
      pill.addEventListener('click', e => { e.stopPropagation(); this._toastMsg('Attuning takes an hour: attune or end attunement during a Short or Long Rest.'); });
      card.insertBefore(pill, card.querySelector('.inv-card-qty'));
    }

    // A magic item that goes on a kind of armor or weapon, added before the sheet asked which: choose it.
    const template = String(item.typeCode || '').toUpperCase() === 'GV' && typeof isVariantTemplate === 'function'
      ? (DndData.allItems || []).find(i => i.name === item.name && isVariantTemplate(i)) : null;
    if (template) {
      const word = this._variantKind(template);
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'inv-equip-toggle inv-variant-pick';
      pick.textContent = `Choose ${word === 'item' ? 'type' : word}`;
      pick.title = `${item.name} is made from ${this._variantWords(word).a}. Choose which, and it can be equipped.`;
      pick.addEventListener('click', e => { e.stopPropagation(); this._setVariantBase(item.itemId); });
      card.insertBefore(pick, card.querySelector('.inv-card-qty'));
    }

    // Its badges: made in the builder, and what kind of item it is.
    const badges = isAmmo ? '' : this._itemBadgesHtml(item);
    if (badges) {
      let line = card.querySelector('.inv-card-detail');
      if (!line) {
        line = document.createElement('div');
        line.className = 'inv-card-detail';
        card.querySelector('.inv-card-info')?.appendChild(line);
      }
      line.insertAdjacentHTML('afterbegin', badges);
    }

    // Equip toggle. Armor and shields count towards AC, and weapons are what attacks offer.
    if ((item.category === 'armor' || item.category === 'weapon') && !item.isCoin) {
      const on = !!item.equipped;
      if (on) card.classList.add('inv-card-equipped');
      const isWeapon = item.category === 'weapon';
      const kind = isWeapon ? 'weapon' : this._isShield(item) ? 'shield' : 'armor';
      const pair = on && isWeapon && (item.equippedQty || 1) === 2;
      const canPair = isWeapon && this._canHoldPair(item);
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = `inv-equip-toggle${on ? ' on' : ''}`;
      toggle.setAttribute('aria-pressed', on ? 'true' : 'false');
      const hands = this._isTwoHandedWeapon(item) ? ' It takes both hands.' : this._isShield(item) ? ' It takes a hand.' : isWeapon ? ' It takes a hand.' : '';
      toggle.title = isWeapon
        ? (pair ? 'Both in hand, one in each. Click to put them away.'
          : on ? `Equipped.${hands} Spells and attacks that need a weapon offer this one.${canPair ? ' Click to hold a second one in your other hand.' : ''}`
          : `Equip this weapon so spells and attacks can use it.${hands}`)
        : (on ? `Equipped. This ${kind} counts towards your AC.${hands}` : `Equip this ${kind} to count it towards your AC.${hands}`);
      // A pair in hand: "Equipped", with ×2 in a gem on the button's corner, so it keeps its size.
      toggle.textContent = on ? 'Equipped' : 'Equip';
      if (pair) {
        toggle.insertAdjacentHTML('beforeend', '<span class="inv-equip-pair" aria-hidden="true">×2</span>');
        toggle.setAttribute('aria-label', 'Equipped, one in each hand');
      }
      toggle.addEventListener('click', e => { e.stopPropagation(); this.toggleEquipArmor(item.itemId); });
      card.insertBefore(toggle, card.querySelector('.inv-card-qty'));
    }

    return card;
  },

  // Summed magic weapon bonus (+1/+2/+3) from active/attuned custom weapons whose
  // name matches an attack row — applies to both the to-hit and the damage roll.
  // Items that add to damage with longbows and shortbows (Bracers of Archery).
  _bowDamageBonus(name) {
    if (!/\b(long|short)bow\b/i.test(name || '')) return 0;
    return (this.lv('inventory', []) || [])
      .filter(i => this._itemEffectActive(i))
      .reduce((sum, i) => sum + (i.effects?.bowDamage || 0), 0);
  },

  _weaponMagicBonus(name) {
    if (!name) return 0;
    const low = name.trim().toLowerCase();
    let bonus = 0;
    (this.lv('inventory', []) || []).forEach(i => {
      if (!i.effects || !i.effects.weaponBonus) return;
      if ((i.name || '').trim().toLowerCase() !== low) return;
      if (!this._itemEffectActive(i)) return;
      bonus += i.effects.weaponBonus;
    });
    return bonus;
  },

  // What a weapon is, for its attack: ranged or melee, thrown, held in two hands, finesse, and its
  // range in feet (normal and long). From the rules data by name, else from a weapon made in Custom Items.
  _weaponProfile(name) {
    const low = String(name || '').trim().toLowerCase();
    if (!low) return null;
    const data = (typeof DndData !== 'undefined' ? DndData.allItems || [] : []).find(i => i.weaponCategory && i.name.toLowerCase() === low);
    if (data) {
      const props = (data.property || []).map(p => String(typeof p === 'string' ? p : p?.uid || '').split('|')[0]);
      const [n, l] = String(data.range || '').split('/').map(x => parseInt(x) || 0);
      return { ranged: String(data.type || '').startsWith('R'), thrown: props.includes('T'), twoHanded: props.includes('2H'), finesse: props.includes('F'), light: props.includes('L'), range: n ? { normal: n, long: l || n } : null };
    }
    const feature = typeof ClassFeatures !== 'undefined' ? ClassFeatures.weapon(low) : null;
    if (feature) return { ranged: false, thrown: !!feature.thrown, twoHanded: false, finesse: !!feature.finesse, light: false, range: feature.range || null };
    const own = (this.lv('inventory', []) || []).find(i => i.category === 'weapon' && String(i.name || '').trim().toLowerCase() === low);
    if (!own) return null;
    const props = String(own.properties || '').toLowerCase().split(/\s*,\s*/);
    const n = parseInt(own.rangeNormal) || 0, l = parseInt(own.rangeLong) || 0;
    const thrown = props.includes('thrown');
    return { ranged: props.some(p => p.startsWith('ammunition')) || (props.includes('range') && !thrown), thrown, twoHanded: props.includes('two-handed'), finesse: props.includes('finesse'), light: props.includes('light'), range: n ? { normal: n, long: l || n } : null };
  },

  // What kind of weapon this is, for proficiency: the weapon it is at heart (a +1 Longsword is a
  // longsword; a custom weapon is the one it was made as), and 'simple', 'martial' or 'firearm'.
  // Null for a weapon the sheet can't tell.
  _weaponKind(name) {
    const low = String(name || '').trim().toLowerCase();
    if (!low || typeof DndData === 'undefined') return null;
    const kindOf = item => (item?.weaponCategory ? (item.firearm ? 'firearm' : item.weaponCategory) : '');
    const own = (this.lv('inventory', []) || []).find(i => i.category === 'weapon' && String(i.name || '').trim().toLowerCase() === low);
    if (own?.custom && (own.baseWeapon || own.weaponKind)) {
      const base = own.baseWeapon ? this._findDndItem(own.baseWeapon) : null;
      const kind = kindOf(base) || own.weaponKind;
      return kind ? { base: own.baseWeapon || '', kind } : null;
    }
    const data = this._findDndItem(name);
    const baseName = own?.variantOf?.base || String(data?.baseItem || '').split('|')[0] || (data?.weaponCategory ? data.name : '');
    const base = baseName ? this._findDndItem(baseName) : null;
    const kind = kindOf(base) || kindOf(data);
    return kind ? { base: base?.name || baseName, kind } : null;
  },

  // Whether the character is proficient with a kind of weapon ({ base, kind }, and the weapon's own
  // name). A weapon named on its own (an elf's longswords) counts; simple and martial cover their
  // weapons; a firearm takes proficiency with firearms, or with that gun, as the DMG has it.
  _proficientWith(w, name = '') {
    const p = this.getProficiencies();
    const key = s => String(s || '').trim().toLowerCase().replace(/s$/, '');
    const own = new Set(p.weapons.map(x => x.key));
    if ((name && own.has(key(name))) || (w.base && own.has(key(w.base)))) return true;
    if (w.kind === 'firearm') return own.has('firearm');
    return !!p.weaponKinds[w.kind];
  },

  // Proficient with this weapon: true or false, or null when the sheet can't tell.
  _weaponProficiency(name) {
    const w = this._weaponKind(name);
    return w ? this._proficientWith(w, name) : null;
  },

  // A firearm's Reload: how many shots it fires before it's reloaded. 0 for a weapon without it.
  _weaponReload(name) {
    const low = String(name || '').trim().toLowerCase();
    if (!low || typeof DndData === 'undefined') return 0;
    const own = (this.lv('inventory', []) || []).find(i => i.custom && i.category === 'weapon' && String(i.name || '').trim().toLowerCase() === low);
    if (own) return /\breload\b/i.test(own.properties || '') ? parseInt(own.reload) || 0 : 0;
    const data = this._findDndItem(name);
    return data?.weaponCategory && this._dataProps(data).includes('RLD') ? parseInt(data.reload) || 0 : 0;
  },
  _weaponBurstFire(name) {
    const low = String(name || '').trim().toLowerCase();
    if (!low || typeof DndData === 'undefined') return false;
    const own = (this.lv('inventory', []) || []).find(i => i.custom && i.category === 'weapon' && String(i.name || '').trim().toLowerCase() === low);
    if (own) return /\bburst fire\b/i.test(own.properties || '');
    const data = this._findDndItem(name);
    return !!data?.weaponCategory && this._dataProps(data).includes('BF');
  },
  _dataProps(item) { return (item?.property || []).map(p => String(typeof p === 'string' ? p : p?.uid || '').split('|')[0]); },

  // The shots a Reload weapon's attack has left: { left, max }, or null for a weapon without Reload.
  _shotsLeft(tr) {
    if (!tr || tr.dataset.isSpell === '1') return null;
    const max = this._weaponReload(tr.querySelector('.atk-name')?.value);
    if (!max) return null;
    const n = parseInt(tr.dataset.shots);
    return { max, left: Number.isNaN(n) ? max : Math.min(max, Math.max(0, n)) };
  },
  // An attack fires one shot; with none left, it asks for a reload first (false: don't roll).
  _spendShot(tr) {
    const shots = this._shotsLeft(tr);
    if (!shots) return true;
    const name = this._esc(tr.querySelector('.atk-name')?.value.trim() || 'The weapon');
    if (!shots.left) { this._toastMsg(`${name} is out of shots. Reload it first (an action or a bonus action): click its shots.`, true); return false; }
    tr.dataset.shots = shots.left - 1;
    tr._refreshRow?.();
    this.saveAttacks();
    return true;
  },
  // Under a firearm's name: click its shots to reload, or Burst Fire to spend ten.
  _attackSubAction(tr, act) {
    const shots = this._shotsLeft(tr);
    if (!shots) return;
    const name = this._esc(tr.querySelector('.atk-name')?.value.trim() || 'The weapon');
    if (act === 'reload') {
      tr.dataset.shots = shots.max;
      this._toastMsg(`${name} reloaded: ${shots.max} shots. Reloading takes an action or a bonus action.`);
    } else if (act === 'burst') {
      if (shots.left < 10) { this._toastMsg(`Burst Fire uses 10 shots, and ${name} has ${shots.left}. Reload it first.`, true); return; }
      tr.dataset.shots = shots.left - 10;
      this._toastMsg(`Burst Fire: 10 shots spray a 10-foot cube. Each creature in it makes a DC 15 Dexterity saving throw, or takes ${name}'s damage: roll it.`);
    } else return;
    tr._refreshRow?.();
    this.saveAttacks();
  },

  // "150/600 ft." (or "30 ft." with one range).
  _weaponRangeText(range) { return range ? `${range.normal}${range.long !== range.normal ? '/' + range.long : ''} ft.` : ''; },

  // The line under a weapon's name in the attack table: Sneak Attack's dice, and the weapon's range.
  _drawAttackSub(nameInput, weapon, sneakDice, extras = []) {
    const cell = nameInput.parentElement;
    let sub = cell.querySelector('.atk-sub');
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const parts = [];
    const tr = nameInput.closest('tr');
    // Not in hand: a badge on the weapon's mark (its words for screen readers and on hover), so the
    // line under the name keeps to what the attack does.
    const unheld = !!tr && !tr.dataset.isSpell && !!this._weaponNotInHand(nameInput.value);
    let badge = cell.querySelector('.atk-unheld');
    if (unheld && !badge) {
      badge = document.createElement('span');
      badge.className = 'atk-unheld';
      badge.title = 'Not in your hands: it\'s in your pack. Equip it in the inventory, or when you attack with it.';
      badge.textContent = 'Not in hand';
      (cell.querySelector('.atk-icon-btn') || nameInput).after(badge);
      this._packBadges(cell);
    } else if (!unheld) badge?.remove();
    tr?.classList.toggle('is-unheld', unheld);
    // Magical: a mark by the damage type, which is what it changes.
    const magical = this._isMagicalWeapon(nameInput.value);
    const typeCell = tr?.querySelector('.atk-type')?.parentElement;
    let mark = typeCell?.querySelector('.atk-magic');
    if (magical && typeCell && !mark) {
      mark = document.createElement('span');
      mark.className = 'atk-magic';
      mark.title = 'Magical: its damage gets past resistance to nonmagical attacks.';
      mark.textContent = 'Magical';
      typeCell.append(mark);
      typeCell.classList.add('atk-type-cell');
      tr.querySelector('.atk-type')?.addEventListener('input', () => this._fitAttackTypeCol());
      requestAnimationFrame(() => this._fitAttackTypeCol());
    } else if (!magical && mark) { mark.remove(); requestAnimationFrame(() => this._fitAttackTypeCol()); }
    if (sneakDice) parts.push(`<span class="atk-sneak" title="${esc(`Sneak Attack: once per turn, add ${sneakDice} to this weapon's damage when you have advantage on the attack, or an ally of yours is next to the target (and you don't have disadvantage). To make it a plain attack, pick the weapon again in the list.`)}">Sneak +${sneakDice}</span>`);
    if (weapon?.range) {
      const thrown = weapon.thrown && !weapon.ranged;
      const tip = `${thrown ? 'Thrown: ' : ''}range ${weapon.range.normal} ft${weapon.range.long > weapon.range.normal ? `; out to ${weapon.range.long} ft with disadvantage` : ''}.`;
      parts.push(`<span class="atk-range${thrown ? ' is-thrown' : ''}" title="${esc(tip)}">${this._weaponRangeText(weapon.range).replace(' ft.', ' ft')}</span>`);
    }
    // A firearm's Reload: its shots, a click to reload; and Burst Fire, which spends ten.
    const shots = this._shotsLeft(tr);
    if (shots) {
      const tip = `Reload: ${shots.max} shots, then it's reloaded with an action or a bonus action. ${shots.left ? `${shots.left} left` : 'Out of shots'}: click to reload.`;
      parts.push(`<span class="atk-shots${shots.left ? '' : ' is-empty'}" role="button" tabindex="0" data-act="reload" title="${esc(tip)}">${shots.left}/${shots.max} shots</span>`);
      if (this._weaponBurstFire(nameInput.value)) parts.push(`<span class="atk-burst" role="button" tabindex="0" data-act="burst" title="${esc('Burst Fire: spray a 10-foot cube within normal range with 10 shots. Each creature in it makes a DC 15 Dexterity saving throw, or takes the weapon\'s damage. Click to spend the shots.')}">Burst</span>`);
    }
    // The first extra in full, and how many more: all of them are on the hover, and in the roll.
    if (extras.length) {
      const all = extras.map(p => this._damagePartText(p));
      parts.push(`<span class="atk-extra" title="${esc(`Also on every hit: ${all.join(', ')}.`)}">+${esc(all[0])}${all.length > 1 ? ` +${all.length - 1} more` : ''}</span>`);
    }
    if (!parts.length) { sub?.remove(); return; }
    if (!sub) {
      sub = document.createElement('span');
      sub.className = 'atk-sub';
      nameInput.after(sub);
      cell.classList.add('atk-name-cell');
    }
    sub.innerHTML = parts.join('');
  },

  // Fighting Styles are kept with the feats (that's how they're chosen), but they aren't feats.
  _isFightingStyle(name) {
    return (typeof DndData !== 'undefined' ? DndData.optionalFeatures || [] : []).some(o => o.name === name && o.featureType?.some(t => String(t).startsWith('FS')));
  },
  _fightingStyles() { return (this.lv('feats', []) || []).map(f => this._featName(f)).filter(n => this._isFightingStyle(n)); },
  _hasFightingStyle(name) { return this._fightingStyles().includes(name); },

  // The style a class's Fighting Style feature took (Additional Fighting Style: the ones after it).
  _stylesFor(className, featureName) {
    const open = new Set((typeof getFightingStyles === 'function' ? getFightingStyles(className) : []).map(s => s.name));
    const mine = this._fightingStyles().filter(n => open.has(n));
    return /^Additional/i.test(featureName) ? mine.slice(1) : mine.slice(0, 1);
  },

  // Change a Fighting Style: it comes off, and the picker under Class Features offers the styles again.
  _changeFightingStyle(className, style) {
    const entry = (this.lv('feats', []) || []).find(f => this._featName(f) === style);
    if (entry) this.removeFeat(entry);
    this.displayClassFeatures(this.lv('charClass', ''));
    const info = typeof getClassInfo === 'function' ? getClassInfo(className) : null;
    if (info) this.renderFightingStylePicker(info);
    document.querySelector('.tab[data-tab="main"], [data-tab="main"]')?.click();
    setTimeout(() => document.getElementById('fighting-style-picker')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 150);
  },

  // Dueling: +2 damage with a melee weapon held in one hand and no other weapon. With weapons marked
  // equipped, it has to be the only one in hand; with none, it's taken to be.
  _duelingBonus(tr, name) {
    if (!this._hasFightingStyle('Dueling')) return 0;
    const w = this._weaponProfile(name);
    if (!w || w.ranged || w.twoHanded || this._wieldedTwoHanded(tr, name)) return 0;
    return this._onlyWeaponInHand(name) ? 2 : 0;
  },

  // The opening words of a subclass feature, for a choice between features.
  _subclassFeatureSummary(className, subclassName, name) {
    const d = DndData.classDetails?.[className];
    const sc = (d?.subclasses || []).find(s => s.name === subclassName);
    const short = String(sc?.shortName || subclassName || '').toLowerCase();
    const f = (d?.subclassFeatures || []).find(x => x.name === name && String(x.subclassShortName || '').toLowerCase() === short);
    const first = (f?.entries || []).find(e => typeof e === 'string');
    const text = first && typeof stripTags === 'function' ? stripTags(first) : String(first || '');
    return text.length > 240 ? text.slice(0, 237).trimEnd() + '…' : text;
  },

  // Formats a weapon's normal/long range for display, e.g. "Range 150/600 ft.".
  _itemRangeStr(item) {
    const n = parseInt(item.rangeNormal) || 0;
    const l = parseInt(item.rangeLong) || 0;
    if (!n) return '';
    return `Range ${n}${l && l !== n ? '/' + l : ''} ft.`;
  },

  // True if an effects object carries at least one live effect.
  // Kinds an item can be (more than one at once), each a badge in the inventory.
  ITEM_KINDS: [
    { key: 'sell', label: 'To sell', tip: 'Treasure or trade goods: its value is what it\'s for.' },
    { key: 'quest', label: 'Quest item', tip: 'The story needs it: keep it safe.' },
    { key: 'mystery', label: 'Unidentified', tip: 'You don\'t know what it does yet.' },
    { key: 'usable', label: 'Usable', tip: 'It can be used: its description says how.' },
    { key: 'consumable', label: 'Consumable', tip: 'It\'s used up when it\'s used.' },
    { key: 'keepsake', label: 'Keepsake', tip: 'Worth more to you than to anyone else.' },
  ],

  // The badges an inventory item wears: made in the builder, its kinds, and for an item from the
  // rules, what its type says (a potion or a scroll is used up; gems, art and trade goods are sold).
  _itemBadges(item) {
    const out = [];
    const kind = key => this.ITEM_KINDS.find(k => k.key === key);
    if (item.custom) out.push({ key: 'custom', label: 'Custom', tip: 'An item you made in the builder.' });
    if (item.cursed) out.push({ key: 'cursed', label: 'Cursed', tip: item.curseBroken ? 'Its curse on you is broken. Attuning to it (or switching it on) again brings the curse back.' : (item.curse || 'This item is cursed.') });
    if (item.tattoo || item.category === 'tattoo') out.push({ key: 'tattoo', label: 'Tattoo', tip: `On your skin${item.placement ? ` (${item.placement})` : ''}: it can't be dropped, sold or put in a bag.` });
    if (item.ammo || String(item.typeCode || '').toUpperCase() === 'A') out.push({ key: 'ammo', label: 'Ammunition', tip: item.ammo ? 'Load it on a weapon in your attacks: each attack uses one.' : 'Fired by a ranged weapon.' });
    const tags = new Set(item.tags || []);
    if (!item.custom) {
      const type = String(item.typeCode || '').toUpperCase();
      if (/^(P|SC)$/.test(type)) tags.add('consumable');
      if (/^(\$|\$G|\$A|\$C|TG)$/.test(type)) tags.add('sell');
    }
    this.ITEM_KINDS.forEach(k => {
      if (!tags.has(k.key)) return;
      const tip = k.key === 'sell' && item.value ? `${k.tip} Worth ${item.value}.` : k.tip;
      out.push({ key: k.key, label: kind(k.key).label, tip });
    });
    return out;
  },
  _itemBadgesHtml(item) {
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const badges = this._itemBadges(item);
    return badges.length ? `<span class="inv-badges">${badges.map(b => `<span class="item-kind-badge" data-kind="${b.key}" role="img" aria-label="${esc(b.label)}" title="${esc(`${b.label}: ${b.tip}`)}"></span>`).join('')}</span>` : '';
  },

  _hasAnyEffect(e) {
    if (!e) return false;
    if (e.ac || e.spellAtk || e.spellDc || e.initiative || e.weaponBonus) return true;
    if (e.speed || e.hpMax || e.profBonus || e.concentration || e.checks || e.bowDamage) return true;
    if (this.ABILITIES.some(ab => e.abilities?.[ab] || e.abilitiesSet?.[ab] != null || e.saves?.[ab])) return true;
    if (e.saves?.all) return true;
    if (Object.values(e.skills || {}).some(Boolean)) return true;
    if ((e.modBonuses || []).length) return true;
    if ((e.advantage || []).length || (e.disadvantage || []).length) return true;
    if ((e.dmgDefenses || []).length || (e.conditions || []).length) return true;
    if ((e.spells || []).length) return true;
    if ((e.customAbilities || []).length) return true;
    if ((e.condDefenses || []).length) return true;
    return false;
  },

  _findDndItem(name) {
    const items = DndData?.allItems || [];
    const low = name.toLowerCase().trim();
    // 1. Exact match
    let found = items.find(i => i.name.toLowerCase() === low);
    if (found) return found;
    // 2. Plural → singular: "Arrows" → "Arrow"
    if (low.endsWith('s')) {
      found = items.find(i => i.name.toLowerCase() === low.slice(0, -1));
      if (found) return found;
    }
    // 3. Singular → plural: "Arrow" → "Arrows"
    found = items.find(i => i.name.toLowerCase() === low + 's');
    if (found) return found;
    // 4. "10 feet of Name" → "Name (10 feet)" or "Name"
    const feetMatch = low.match(/^(\d+)\s+feet?\s+of\s+(.+)$/);
    if (feetMatch) {
      const [, qty, base] = feetMatch;
      found = items.find(i => i.name.toLowerCase() === `${base} (${qty} feet)`) ||
              items.find(i => i.name.toLowerCase() === `${base} (${qty} ft.)`) ||
              items.find(i => i.name.toLowerCase() === base);
      if (found) return found;
    }
    // 5. Partial: item name starts with stored name or vice versa
    found = items.find(i => i.name.toLowerCase().startsWith(low) || low.startsWith(i.name.toLowerCase()));
    return found || null;
  },

  _showInvTooltip(name, meta, descHtml, e, kinds = []) {
    let tip = document.getElementById('inv-tooltip');
    if (!tip) {
      tip = document.createElement('div');
      tip.id = 'inv-tooltip';
      tip.className = 'inv-tooltip';
      document.body.appendChild(tip);
    }
    // The source and the kind of item, each a tag.
    const words = (meta || '').split(' · ').filter(Boolean);
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    // A kind with the same name as a tag (Ammunition) lends it its icon rather than repeating it.
    const kindTag = k => `<span class="inv-tooltip-tag has-kind" title="${esc(k.tip)}"><span class="item-kind-badge" data-kind="${k.key}" aria-hidden="true"></span>${esc(k.label)}</span>`;
    const tags = words.map(t => { const k = kinds.find(x => x.label === t); return k ? kindTag(k) : `<span class="inv-tooltip-tag">${t}</span>`; }).join('')
      + kinds.filter(k => !words.includes(k.label)).map(kindTag).join('');
    tip.innerHTML = `
      <div class="inv-tooltip-name">${name}</div>
      ${tags ? `<div class="inv-tooltip-meta">${tags}</div>` : ''}
      ${descHtml ? `<div class="inv-tooltip-body">${descHtml}</div>` : ''}`;
    tip.style.display = 'block';
    this._positionInvTooltip(e);
  },

  _positionInvTooltip(e) {
    const tip = document.getElementById('inv-tooltip');
    if (!tip) return;
    const pad = 12;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = e.clientX + pad, y = e.clientY + pad;
    if (x + tw > window.innerWidth  - pad) x = e.clientX - tw - pad;
    if (y + th > window.innerHeight - pad) y = e.clientY - th - pad;
    tip.style.left = x + 'px';
    tip.style.top  = y + 'px';
  },

  _hideInvTooltip() {
    const tip = document.getElementById('inv-tooltip');
    if (tip) tip.style.display = 'none';
  },

  restoreInventory() { this._registerVariantItems(); this.renderInventory(); },

  // Equipment codes from the rules data that once went into inventories as names, by their squashed
  // lower-case form: what they become.
  _EQUIP_CODE_NAMES: {
    focusspellcastingholy: 'Amulet', focusspellcastingarcane: 'Crystal', focusspellcastingdruidic: 'Sprig of Mistletoe', focusspellcasting: 'Crystal',
    weaponsimplemelee: 'Any simple melee weapon', weaponmartialmelee: 'Any martial melee weapon',
  },

  // The character's magic items made on a base (Last Stand Chain Mail) are made again when it opens, so
  // the sheet knows them by name like any other item.
  _registerVariantItems() {
    if (typeof ensureVariantItem !== 'function' || !DndData.loaded) return;
    (this.lv('inventory', []) || []).forEach(i => { if (i.variantOf) ensureVariantItem(i.variantOf.template, i.variantOf.base); });
  },

  renderInventory() {
    // Migrate old saved items: retroactively mark known containers
    const inv = this.lv('inventory', []);
    const allItems = (typeof DndData !== 'undefined' ? DndData.allItems : null) || [];
    let migrated = false;
    // Backfill itemId for items added before this field existed
    inv.forEach(item => { if (!item.itemId) { item.itemId = Date.now().toString(36) + Math.random().toString(36).slice(2); migrated = true; } });
    // An item that sets or raises an ability score (an Amulet of Health) once came without it.
    if (allItems.length && typeof getItemBonusFields === 'function') inv.forEach(item => {
      if (item.effects || !item.reqAttune || item.isCoin) return;
      const found = allItems.find(i => i.name.toLowerCase() === String(item.name || '').toLowerCase() && i.ability);
      const fx = found ? getItemBonusFields(found).effects : null;
      if (fx && (fx.abilities || fx.abilitiesSet)) { item.effects = fx; migrated = true; }
    });
    // Armor from the creation wizard once came without its kind (light, medium, heavy, shield), so
    // chain mail counted as light armor, with all of Dex. It's looked up.
    if (allItems.length) inv.forEach(item => {
      if (item.category !== 'armor' || item.typeCode) return;
      const found = allItems.find(i => i.name.toLowerCase() === String(item.name || '').toLowerCase() && ['LA', 'MA', 'HA', 'S'].includes(String(i.type || '').split('|')[0]));
      if (found) { item.typeCode = String(found.type).split('|')[0]; migrated = true; }
    });
    // A spellcasting focus or a scroll was once filed as armor (its type starts with an S, like a
    // shield's), so it had an Equip button that set the AC. It's gear (or a magic item) now.
    inv.forEach(item => {
      if (item.category !== 'armor' || !['SCF', 'SC'].includes(String(item.typeCode || '').toUpperCase())) return;
      item.category = item.rarity && item.rarity !== 'none' ? 'magic' : 'gear';
      delete item.equipped;
      migrated = true;
    });

    // LEGACY COIN MIGRATION: old sheets stored coins as cp/sp/ep/gp/pp fields.
    // Convert any non-zero legacy values to coin inventory items (once).
    // TODO: remove this block once all test sheets have been opened and migrated.
    const COIN_NAMES = { cp: 'Copper Piece', sp: 'Silver Piece', ep: 'Electrum Piece', gp: 'Gold Piece', pp: 'Platinum Piece' };
    ['cp','sp','ep','gp','pp'].forEach(key => {
      const qty = parseInt(this.lv(key, 0)) || 0;
      if (qty <= 0) return;
      const existing = inv.find(i => i.isCoin && i.coinKey === key);
      if (existing) {
        existing.qty = (existing.qty || 0) + qty;
      } else {
        inv.push({
          name: COIN_NAMES[key], type: 'Currency', typeCode: 'CUR',
          damage: '', mastery: '', properties: '', weight: 0.02,
          value: '', ac: 0, rarity: 'none', category: 'gear', qty,
          reqAttune: false, attuned: false,
          bonusSpellAttack: 0, bonusSpellSaveDc: 0,
          description: '', isContainer: false, containerOpen: true, containerId: null,
          itemId: Date.now().toString(36) + Math.random().toString(36).slice(2),
          isCoin: true, coinKey: key,
        });
      }
      this.sv(key, 0);
      migrated = true;
    });
    // Starting equipment once saved under its code ("FocusSpellcastingHoly"): the item it stands for
    // (a focus is the first of its kind, to swap if you carry another), or what to swap in.
    if (allItems.length) inv.forEach(item => {
      const to = this._EQUIP_CODE_NAMES[String(item.name || '').replace(/\s+/g, '').toLowerCase()];
      if (!to) return;
      const found = allItems.find(i => i.name === to && (i.source === 'PHB' || !i.rarity || i.rarity === 'none'));
      Object.assign(item, { name: to }, found && {
        type: found._type || item.type, typeCode: (found.type || '').split('|')[0], weight: found.weight || 0,
        value: found._valueStr || '', category: found._category || item.category || 'gear',
        description: typeof entriesToHtml === 'function' ? entriesToHtml(found.entries) : item.description,
      });
      migrated = true;
    });
    inv.forEach(item => {
      if (!item.isContainer && !item.containerId) {
        const found = allItems.find(i => i.name.toLowerCase() === item.name.toLowerCase());
        const hasVolumeOnly = found?.containerCapacity && !found.containerCapacity.weight && !found.containerCapacity.item && found.containerCapacity.volume;
        if (!hasVolumeOnly && (found?.containerCapacity || found?.capacity || this._CONTAINER_NAMES.test(item.name || ''))) {
          item.isContainer = true;
          item.containerOpen = item.containerOpen ?? true;
          item.containerKey = item.containerKey || (Date.now().toString(36) + Math.random().toString(36).slice(2));
          if (found?.containerCapacity) item.containerCapacity = found.containerCapacity;
          if (found?.capacity && !item.capacityStr) item.capacityStr = found.capacity;
          item.category = 'gear'; // normalize containers to gear regardless of rarity classification
          migrated = true;
        }
      }
    });
    // Heal liquid container state — use DndData as ground truth when available,
    // and enforce the invariant: weight = emptyWeight + pints * PINT_LBS
    const PINT_LBS = 1;
    inv.forEach(item => {
      if (!this._isLiquidContainer(item.name)) return;
      const maxPints = this._LIQUID_CONTAINERS[item.name.toLowerCase().trim()];
      item.pints = item.pints ?? maxPints;
      const found = allItems.find(i => i.name.toLowerCase() === item.name.toLowerCase());
      if (found?.weight != null) {
        // Data is available — recompute emptyWeight from the known full weight
        const correctEmpty = Math.max(0, found.weight - maxPints * PINT_LBS);
        if (item.emptyWeight !== correctEmpty) { item.emptyWeight = correctEmpty; migrated = true; }
      } else if (item.emptyWeight == null) {
        // No data — fall back to inferring from current stored weight
        item.emptyWeight = Math.max(0, (item.weight || 0) - item.pints * PINT_LBS);
        migrated = true;
      }
      // Enforce: weight must always equal emptyWeight + pints (single source of truth)
      const expected = (item.emptyWeight || 0) + item.pints * PINT_LBS;
      if (item.weight !== expected) { item.weight = expected; migrated = true; }
    });
    // Ammunition made before it counted as gear.
    inv.forEach(item => { if (item.category === 'ammo') { item.category = 'gear'; migrated = true; } });
    if (migrated) this.sv('inventory', inv);

    const weaponEl = this.$('inv-weapons');
    const armorEl  = this.$('inv-armor');
    const gearEl   = this.$('inv-gear');
    if (weaponEl) weaponEl.innerHTML = '';
    if (armorEl)  armorEl.innerHTML = '';
    if (gearEl)   gearEl.innerHTML = '';

    // Weapons & armor — simple column list
    inv.filter(i => i.category === 'weapon').forEach(item => weaponEl?.appendChild(this._makeInvCard(item)));
    inv.filter(i => i.category === 'armor').forEach(item => armorEl?.appendChild(this._makeInvCard(item)));
    // Unknown categories fall to gear (but skip containers — they render as folders below)
    inv.filter(i => !['weapon','armor','gear'].includes(i.category) && !i.isContainer).forEach(item => gearEl?.appendChild(this._makeInvCard(item)));

    if (!gearEl) { this.refreshAttackList(); this.renderMagicItems(); return; }

    // Make the whole gear section an eject zone — dropping anywhere outside a bag moves the item to loose inventory
    gearEl.addEventListener('dragover', e => { e.preventDefault(); });
    gearEl.addEventListener('drop', e => {
      // Only act if not dropped on a container (containers stop propagation)
      const id = e.dataTransfer.getData('text/plain');
      if (id) this._moveToContainer(id, null);
    });

    const containers = inv.filter(i => i.isContainer);
    const loose = inv.filter(i => i.category === 'gear' && !i.isContainer && !i.containerId);
    const bagBtn = this.$('bag-limits-btn');
    if (bagBtn) bagBtn.hidden = !containers.length;

    // ---- Containers ----
    containers.forEach(container => {
      const cKey = container.containerKey || container.name; // fallback for legacy saved data
      const contained = inv.filter(i => i.containerId === cKey);
      const isOpen = container.containerOpen !== false;

      // Weight display
      const currentWeight = this._containerLoad(inv, cKey);
      const maxWeight = this._containerMaxWeight(container);
      // With Realistic Capacity off, just what's in it.
      const weightStr = maxWeight != null ? `${this._lbText(currentWeight)}/${maxWeight} lb.`
        : !this._bagLimitsOn() && currentWeight > 0 ? this._lbText(currentWeight) : null;
      // Over its limit (coins counted again once Coin Weight is on): the load shows it.
      const over = maxWeight != null && currentWeight > maxWeight + 1e-9;

      const el = document.createElement('div');
      el.className = 'inv-container';

      el.innerHTML = `
        <div class="inv-container-header">
          <span class="inv-container-toggle${isOpen ? ' open' : ''}">▶</span>
          <span class="inv-container-name">${container.name}</span>
          <span class="inv-container-count${over ? ' is-over' : ''}"${over ? ` title="More than ${this._esc(container.name)} can hold"` : ''}>${contained.length} item${contained.length !== 1 ? 's' : ''}${weightStr ? ` · ${weightStr}` : ''}</span>
          <button class="inv-container-del del-btn" title="Remove">✕</button>
        </div>
        <div class="inv-container-items${isOpen ? '' : ' hidden'}"></div>`;

      el.querySelector('.inv-container-del').addEventListener('click', () => this.removeContainerFromInventory(cKey));

      const header = el.querySelector('.inv-container-header');
      const itemsEl = el.querySelector('.inv-container-items');
      const toggle  = el.querySelector('.inv-container-toggle');

      // Toggle collapse
      header.addEventListener('click', e => {
        if (e.target.closest('input, button')) return;
        const isNowHidden = itemsEl.classList.toggle('hidden');
        toggle.classList.toggle('open', !isNowHidden);
        const inv2 = this.lv('inventory', []);
        const c = inv2.find(i => i.containerKey === cKey || i.name === container.name);
        if (c) { c.containerOpen = !isNowHidden; this.sv('inventory', inv2); }
      });

      // Drag-drop: the entire container element accepts drops
      const setDragOver = (on) => el.classList.toggle('drag-over-container', on);
      el.addEventListener('dragover',  e => { e.preventDefault(); e.stopPropagation(); setDragOver(true); });
      el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) setDragOver(false); });
      el.addEventListener('drop', e => {
        e.preventDefault(); e.stopPropagation(); setDragOver(false);
        const id = e.dataTransfer.getData('text/plain');
        if (id && id !== container.itemId && id !== container.name) this._moveToContainer(id, cKey);
      });

      // Render contained items
      contained.forEach(item => {
        const card = this._makeInvCard(item, true);
        card.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', item.itemId || item.name); card.classList.add('dragging'); this._hideInvTooltip(); });
        card.addEventListener('dragend',   () => card.classList.remove('dragging'));
        itemsEl.appendChild(card);
      });

      // Empty state hint
      if (!contained.length) {
        const hint = document.createElement('div');
        hint.className = 'inv-container-drop-zone';
        hint.textContent = 'Drag gear items here to store inside';
        itemsEl.appendChild(hint);
      }

      gearEl.appendChild(el);
    });

    // ---- Loose gear: 2-column grid ----
    // Always create the grid when containers exist so items can be dragged out of bags
    if (loose.length || containers.length) {
      const grid = document.createElement('div');
      grid.className = 'inv-gear-grid';

      grid.addEventListener('dragover',  e => { e.preventDefault(); e.stopPropagation(); grid.classList.add('drag-over'); });
      grid.addEventListener('dragleave', e => { if (!grid.contains(e.relatedTarget)) grid.classList.remove('drag-over'); });
      grid.addEventListener('drop', e => {
        e.preventDefault(); e.stopPropagation(); grid.classList.remove('drag-over');
        const id = e.dataTransfer.getData('text/plain');
        if (id) this._moveToContainer(id, null);
      });

      loose.forEach(item => {
        const card = this._makeInvCard(item, true);
        card.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', item.itemId || item.name); card.classList.add('dragging'); this._hideInvTooltip(); });
        card.addEventListener('dragend',   () => card.classList.remove('dragging'));
        grid.appendChild(card);
      });

      if (!loose.length) {
        const hint = document.createElement('div');
        hint.className = 'inv-container-drop-zone';
        hint.textContent = 'Drop items here to remove from bag';
        grid.appendChild(hint);
      }
      gearEl.appendChild(grid);
    } else if (!containers.length) {
      // No items at all — show hint
      const hint = document.createElement('div');
      hint.className = 'inv-container-drop-zone';
      hint.style.margin = '4px 0';
      hint.textContent = 'No gear yet. Search items above to add.';
      gearEl.appendChild(hint);
    }


    this.refreshAttackList();
    this.renderMagicItems();
    this.renderCarryCapacity();
  },

  // ---- WEIGHT TRACKING & CARRYING CAPACITY ----
  initWeightTracking() {
    const _syncBtn = (id, key) => {
      const btn = this.$(id);
      if (!btn) return;
      const on = this.lv(key, false);
      btn.classList.toggle('carry-toggle-on', on);
      btn.addEventListener('click', () => {
        const next = !this.lv(key, false);
        this.sv(key, next);
        btn.classList.toggle('carry-toggle-on', next);
        // Coin Weight also decides what the bags say they hold.
        if (key === 'coinWeight') this.renderInventory();
        this.renderCarryCapacity();
      });
    };
    _syncBtn('coin-weight-btn', 'coinWeight');
    _syncBtn('carry-rule-btn', 'encumbrance');
    // Realistic Capacity is on until switched off.
    const bagBtn = this.$('bag-limits-btn');
    if (bagBtn && !bagBtn._wired) {
      bagBtn._wired = true;
      const show = () => { const on = this._bagLimitsOn(); bagBtn.classList.toggle('carry-toggle-on', on); bagBtn.setAttribute('aria-pressed', String(on)); };
      show();
      bagBtn.addEventListener('click', () => {
        this.sv('bagLimits', !this._bagLimitsOn());
        show();
        this.renderInventory();
      });
    }
  },

  _WEIGHTLESS_CONTAINERS: /^(bags? of holding|portable holes?|heward'?s? handy haversacks?)$/i,

  getTotalWeight() {
    const inv = this.lv('inventory', []);
    const weightlessKeys = new Set(
      inv.filter(i => i.isContainer && this._WEIGHTLESS_CONTAINERS.test(i.name || ''))
        .map(i => i.containerKey)
    );
    const countCoinWeight = this.lv('coinWeight', false);
    const w = inv.reduce((sum, i) => {
      if (i.containerId && weightlessKeys.has(i.containerId)) return sum;
      if (i.isCoin && !countCoinWeight) return sum;
      return sum + (i.weight || 0) * (i.qty || 1);
    }, 0);
    return Math.round(w * 100) / 100;
  },

  renderCarryCapacity() {
    const el = this.$('carry-capacity-display');
    if (!el) return;
    const useEncumbrance = this.lv('encumbrance', false);
    const str = this.getAbilityScore('str');
    const current = this.getTotalWeight();
    const fmt = n => Number.isInteger(n) ? n : n.toFixed(1);
    const max = str * 15;
    const pct = Math.min(100, (current / max) * 100);

    if (!useEncumbrance) {
      const color = pct >= 100 ? 'var(--red)' : pct >= 75 ? '#c87000' : 'var(--green, #3a7a3a)';
      el.innerHTML = `
        <div class="carry-cap-stats">
          <span class="carry-cap-current" style="color:${color}">${fmt(current)} lb.</span>
          <span class="carry-cap-sep">/</span>
          <span class="carry-cap-max">${max} lb.</span>
          <span class="carry-cap-push">Push/Drag/Lift: ${str * 30} lb.</span>
        </div>
        <div class="carry-cap-bar-wrap">
          <div class="carry-cap-bar" style="width:${pct}%;background:${color}"></div>
        </div>`;
    } else {
      // Encumbrance variant (2014 DMG): thresholds at STR×5, STR×10, STR×15
      const enc = str * 5, heavy = str * 10;
      const status = current > heavy ? 'Heavily Encumbered' : current > enc ? 'Encumbered' : 'Unencumbered';
      const color = current > heavy ? 'var(--red)' : current > enc ? '#c87000' : 'var(--green, #3a7a3a)';
      const encPct = (enc / max) * 100, heavyPct = (heavy / max) * 100;
      el.innerHTML = `
        <div class="carry-cap-stats">
          <span class="carry-cap-current" style="color:${color}">${fmt(current)} lb.</span>
          <span class="carry-cap-sep">/</span>
          <span class="carry-cap-max">${max} lb.</span>
          <span class="carry-cap-status" style="color:${color}">${status}</span>
        </div>
        <div class="carry-cap-bar-wrap carry-enc-bar-wrap">
          <div class="carry-cap-bar" style="width:${pct}%;background:${color}"></div>
          <div class="carry-enc-marker" style="left:${encPct}%" title="Encumbered (${enc} lb.)"></div>
          <div class="carry-enc-marker" style="left:${heavyPct}%" title="Heavily Encumbered (${heavy} lb.)"></div>
        </div>
        <div class="carry-enc-labels">
          <span style="left:${encPct}%">Enc. (${enc} lb.)</span>
          <span style="left:${heavyPct}%">Heavy (${heavy} lb.)</span>
        </div>`;
    }
  },

  // Levels in one class, whether it's the first class or a multiclass.
  _levelsIn(className) {
    const low = String(className).toLowerCase();
    let n = String(this.lv('charClass', '')).toLowerCase() === low ? this.getLevel() : 0;
    (typeof Multiclass !== 'undefined' ? Multiclass.getMulticlasses() : []).forEach(mc => { if (String(mc.className).toLowerCase() === low) n += parseInt(mc.level) || 0; });
    return n;
  },

  // Three items at once; an Artificer four at 10th level, five at 14th and six at 18th.
  _attunementLimit() {
    const art = this._levelsIn('Artificer');
    return 3 + (art >= 18 ? 3 : art >= 14 ? 2 : art >= 10 ? 1 : 0);
  },

  // In the inventory's title: a gem for each item you can be attuned to, lit for each you are.
  _renderAttuneTracker() {
    const el = this.$('attune-tracker');
    if (!el) return;
    const need = (this.lv('inventory', []) || []).filter(i => i.reqAttune);
    el.hidden = !need.length;
    if (!need.length) return;
    const on = need.filter(i => i.attuned), off = need.filter(i => !i.attuned);
    const max = this._attunementLimit();
    const over = on.length > max;
    el.classList.toggle('is-over', over);
    el.innerHTML = `<span class="attune-label">Attuned</span><span class="attune-gems" aria-hidden="true">${Array.from({ length: Math.max(max, on.length) }, (_, k) => `<i class="${k < on.length ? (k >= max ? 'is-over' : 'is-on') : ''}"></i>`).join('')}</span><span class="attune-count">${on.length}/${max}</span>`;
    el.title = [
      `You're attuned to ${on.length} of the ${max} items you can be attuned to at once${max > 3 ? ' (an Artificer can be attuned to more)' : ''}.`,
      on.length ? `Attuned: ${on.map(i => i.name).join(', ')}.` : '',
      off.length ? `Not attuned: ${off.map(i => i.name).join(', ')}.` : '',
      over ? 'That is more than you can be: end attunement to one during a rest.' : '',
      'Attune or end attunement during a Short or Long Rest.',
    ].filter(Boolean).join('\n');
    el.setAttribute('aria-label', el.title);
  },

  renderMagicItems() {
    this._renderAttuneTracker();
    const container = this.$('magic-items-list');
    if (!container) return;
    const inv = this.lv('inventory', []);
    const isAmmo = i => !!i.ammo || String(i.typeCode || '').toUpperCase() === 'A';
    const magic = inv.filter(i => !isAmmo(i) && (i.category === 'magic' || (i.rarity && i.rarity !== 'none') || i.reqAttune));
    container.innerHTML = '';

    magic.forEach(item => {
      const card = document.createElement('div');
      card.className = 'feat-card' + (item.attuned ? ' magic-attuned' : '');
      card.dataset.itemId = item.itemId;
      if (item.icon) card.dataset.icon = item.icon;
      const rarityKey = this._rarityKey(item.rarity);
      if (rarityKey) card.dataset.rarity = rarityKey;

      // Look up live data for description (works even for items saved before description was stored)
      const liveData = DndData?.allItems?.find(i => i.name.toLowerCase() === item.name.toLowerCase());
      const description = item.description || (liveData ? entriesToHtml(liveData.entries) : '');
      const reqAttune = item.reqAttune !== undefined ? item.reqAttune : (liveData?.reqAttune || false);

      const rarity = item.rarity && item.rarity !== 'none' ? item.rarity : '';
      const attuneTxt = reqAttune
        ? (typeof reqAttune === 'string' ? `Requires attunement (${reqAttune})` : 'Requires attunement')
        : '';
      // Custom items already show their full stats on the equipment card, so
      // skip the repeated stats line here to keep the Magic Items entry concise.
      const stats = item.custom ? '' : [item.type, this._itemRangeStr(item), item.properties, item.value || '', item.weight ? `${item.weight} lb.` : '']
        .filter(Boolean).join(' · ');

      // Activated powers (spells + custom abilities) with charge-spend buttons.
      const esc = s => String(s).replace(/</g, '&lt;');
      const powers = [];
      if (item.custom && item.effects) {
        (item.effects.spells || []).forEach(sp => { const n = this._normSpell(sp); powers.push({ kind: 'spell', name: n.name, cost: n.cost }); });
        (item.effects.customAbilities || []).forEach(p => powers.push({ kind: 'ability', name: p.name, cost: p.uses ? 0 : p.cost || 0, uses: p.uses || null, ability: p }));
      }
      const powersHtml = powers.length
        ? `<div class="magic-item-powers">${powers.map((p, i) =>
            `<div class="magic-power-row">
               <button type="button" class="magic-power-use" data-idx="${i}" title="${p.uses ? `Spend one of its uses (${this._itemAbilityUsesText(p.uses)})` : p.cost ? `Spend ${p.cost} charge${p.cost > 1 ? 's' : ''}` : 'Mark used'}">Use${p.uses ? ' −1' : p.cost ? ` −${p.cost}` : ''}</button>
               <span class="magic-power-name">${p.kind === 'spell' ? '✦ ' : ''}${esc(p.name)}</span>
             </div>`).join('')}</div>`
        : '';

      const bodyContent = [
        stats ? `<p class="magic-item-stats">${stats}</p>` : '',
        attuneTxt ? `<p><em>${attuneTxt}</em></p>` : '',
        powersHtml,
        description,
      ].filter(Boolean).join('');

      card.innerHTML = `
        <div class="feat-card-header">
          <div class="feat-card-meta">
            <span class="feat-card-name"><button type="button" class="mi-icon-btn" title="Choose this item's icon" aria-label="Choose an icon for ${this._escA(item.name)}"></button>${item.name}</span>
            ${rarity ? `<span class="feat-card-cat">${rarity}</span>` : ''}
          </div>
          <div class="feat-card-actions">
            ${reqAttune ? `<label class="attune-check-label" title="Attunement is changed during a Short or Long Rest. Open a Short or Long Rest to attune or un-attune this item."><span class="attune-cb-display${item.attuned ? ' attuned' : ''}" aria-label="${item.attuned ? 'Attuned' : 'Not attuned'}"></span> <span class="attune-cb-text">${item.attuned ? 'Attuned' : 'Attune'}</span></label>` : ''}
            ${bodyContent ? `<button class="feat-card-toggle" title="Show details">▶</button>` : ''}
            <button class="feat-card-del" title="Remove">✕</button>
          </div>
        </div>
        ${bodyContent ? `<div class="feat-card-body" style="display:none"><div class="feat-card-desc">${bodyContent}</div></div>` : ''}`;

      card.querySelectorAll('.magic-power-use').forEach(btn => {
        btn.addEventListener('click', e => {
          e.stopPropagation();
          const p = powers[parseInt(btn.dataset.idx)];
          if (p?.uses) this._useItemAbility(item, p.ability);
          else if (p) this._spendItemCharges(item.itemId, p.cost, p.name);
        });
      });

      if (bodyContent) {
        const toggle = card.querySelector('.feat-card-toggle');
        const body = card.querySelector('.feat-card-body');
        toggle.addEventListener('click', () => {
          const open = body.style.display !== 'none';
          body.style.display = open ? 'none' : 'block';
          toggle.textContent = open ? '▶' : '▼';
        });
      }

      if (reqAttune) {
        const attuneLbl = card.querySelector('.attune-check-label');
        if (attuneLbl) {
          attuneLbl.style.cursor = 'not-allowed';
          attuneLbl.addEventListener('click', e => {
            e.preventDefault();
            // Show tooltip nudge
            let tip = attuneLbl.querySelector('.attune-tip');
            if (!tip) {
              tip = document.createElement('div');
              tip.className = 'attune-tip';
              tip.textContent = 'Use a Short or Long Rest to attune/un-attune items.';
              attuneLbl.appendChild(tip);
              setTimeout(() => tip.remove(), 2800);
            }
          });
        }
      }

      card.querySelector('.mi-icon-btn').addEventListener('click', e => {
        e.stopPropagation();
        this._openIconPicker(e.currentTarget, {
          label: `Choose an icon for ${item.name}`,
          icons: [...this.ITEM_ICONS, ...this.ATTACK_ICONS],
          autoTitle: item.defId ? "The custom item's own icon, or the gem" : 'The usual gem',
          current: () => { const it = this.lv('inventory', []).find(i => i.itemId === item.itemId); return { icon: it?.iconOwn ? it.icon : '' }; },
          onPick: ({ icon }) => this._setItemIcon(item.itemId, icon),
        });
      });
      card.querySelector('.feat-card-del').addEventListener('click', () => this.removeFromInventory(item.itemId));
      container.appendChild(card);
    });
  },

  refreshAttackList() {
    let dl = document.getElementById('attack-list');
    if (!dl) {
      dl = document.createElement('datalist');
      dl.id = 'attack-list';
      document.body.appendChild(dl);
    }
    dl.innerHTML = '';

    // Count how many times each weapon name is used in attack rows
    const usedCounts = {};
    this.qsa('#attacks-body .atk-name').forEach(i => {
      const n = i.value.trim().toLowerCase();
      if (n) usedCounts[n] = (usedCounts[n] || 0) + 1;
    });

    const inv = this.lv('inventory', []);
    const seen = new Set();
    inv.filter(i => i.category === 'weapon').forEach(w => {
      const nameLower = w.name.toLowerCase();
      const used = usedCounts[nameLower] || 0;
      const available = (w.qty || 1) - used;
      if (available <= 0) return; // all qty assigned
      if (seen.has(nameLower)) return;
      seen.add(nameLower);
      const opt = document.createElement('option');
      opt.value = w.name;
      dl.appendChild(opt);
    });
    const featureWeapons = typeof ClassFeatures !== 'undefined' ? ClassFeatures.weapons().map(w => w.name) : [];
    [...featureWeapons, 'Unarmed Strike', 'Improvised Weapon'].forEach(name => {
      const used = usedCounts[name.toLowerCase()] || 0;
      if (used < 1) {
        const opt = document.createElement('option');
        opt.value = name;
        dl.appendChild(opt);
      }
    });
    const typeOpt = document.createElement('option');
    typeOpt.value = '✎ Type a name…';
    typeOpt.label = 'for one not in your inventory';
    dl.appendChild(typeOpt);
    const delOpt = document.createElement('option');
    delOpt.value = '✕ Delete this entry';
    dl.appendChild(delOpt);
    // A spell's row: only taking it off.
    let spellDl = document.getElementById('attack-spell-list');
    if (!spellDl) {
      spellDl = document.createElement('datalist');
      spellDl.id = 'attack-spell-list';
      document.body.appendChild(spellDl);
    }
    spellDl.innerHTML = '<option value="✕ Delete this entry"></option>';
  },

  // ---- LIMITED RESOURCES ----
  initResources() {
    this.$('btn-add-resource')?.addEventListener('click', () => {
      if (this._resEditIdx != null) { this._saveResourceEdit(); return; }
      const name = this.$('res-name')?.value.trim();
      const max = Math.max(1, parseInt(this.$('res-max')?.value) || 1);
      const refresh = this.$('res-refresh')?.value || 'lr'; // refresh type still stored for rest-modal logic
      const tip = this.$('res-desc')?.value.trim() || '';
      if (!name) return;
      const resources = this.lv('resources', []);
      resources.push({ name, max, used: 0, refresh, ...(tip && { tip }) });
      this.sv('resources', resources);
      this.$('res-name').value = '';
      this.renderResources();
      this._showResourceForm(false);
    });
    this.$('btn-res-edit')?.addEventListener('click', () => this._setResourceEditing(!this._resEditing));
    this._setResourceEditing(false);
    this.$('res-name')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') this.$('btn-add-resource')?.click();
      if (e.key === 'Escape') this._showResourceForm(false);
    });
    // The form to add one stays folded away until it's wanted.
    this.$('btn-res-add-open')?.addEventListener('click', () => this._showResourceForm(true));
    this.$('btn-res-add-cancel')?.addEventListener('click', () => this._showResourceForm(false));
    this.renderResources();
  },

  _showResourceForm(open) {
    const row = this.$('resource-add-row');
    const opener = this.$('btn-res-add-open');
    if (!row || !opener) return;
    // Opened to add, the form sits under the add button, empty; closing it ends any edit.
    if (!open || this._resEditIdx != null) this._endResourceEdit();
    row.hidden = !open;
    opener.hidden = open;
    if (open) this.$('res-name')?.focus();
  },

  // ---- Changing a resource ----
  // Edit (in the title) turns a click on a resource into opening it in the form, under its row:
  // its name, its uses, when it comes back, and what its tooltip says. A resource the app gives
  // keeps its own name underneath, so level-ups still find it; uses and recharge you change stay
  // changed when it levels up.
  _setResourceEditing(on) {
    this._resEditing = on;
    const box = this.$('resources-box');
    box?.classList.toggle('is-editing', on);
    const btn = this.$('btn-res-edit');
    if (btn) {
      btn.textContent = on ? 'Done' : 'Edit';
      btn.classList.toggle('carry-toggle-on', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    if (!on && this._resEditIdx != null) this._showResourceForm(false);
    this.$('resources-list')?.querySelectorAll(':scope > .resource-row').forEach(row => {
      if (on) { row.tabIndex = 0; row.setAttribute('role', 'button'); } else { row.removeAttribute('tabindex'); row.removeAttribute('role'); }
      // A pool's number and buttons stand aside while editing: a tap opens the resource instead.
      row.querySelectorAll('.res-pool-input, .res-pool-btn').forEach(el => {
        if (on) el.tabIndex = -1; else el.removeAttribute('tabindex');
        if (el.matches('input')) el.readOnly = on;
      });
    });
  },

  // What the app gives this resource, or null for one added by hand.
  _appResource(name) {
    if (typeof ClassResources === 'undefined' || !CharStore.activeData) return null;
    return ClassResources.targetResources(CharStore.activeData).find(t => t.name === name) || null;
  },

  // A tooltip as plain text, for the form.
  _tipText(html) {
    const t = document.createElement('textarea');
    t.innerHTML = String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n\n').replace(/<[^>]+>/g, '');
    return t.value.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  },

  _openResourceEditor(idx) {
    const res = this.lv('resources', [])[idx];
    const form = this.$('resource-add-row');
    const row = this.$('resources-list')?.querySelectorAll(':scope > .resource-row')[idx];
    if (!res || !form || !row) return;
    this._endResourceEdit();
    this._resEditIdx = idx;
    row.classList.add('is-being-edited');
    row.after(form);
    form.hidden = false;
    form.classList.add('is-edit');
    this.$('btn-res-add-open').hidden = true;
    this.$('res-name').value = res.label || res.name;
    this.$('res-max').value = res.max;
    this.$('res-refresh').value = res.refresh || 'lr';
    this.$('res-desc').value = res.tip || this._tipText(this._autoResourceTooltip(res.name));
    this.$('btn-add-resource').textContent = 'Save';
    this.$('res-name').focus();
  },

  // Puts the form back under the add button, empty.
  _endResourceEdit() {
    const form = this.$('resource-add-row');
    const opener = this.$('btn-res-add-open');
    this._resEditIdx = null;
    this.$('resources-list')?.querySelector('.is-being-edited')?.classList.remove('is-being-edited');
    if (!form || !opener) return;
    if (form.previousElementSibling !== opener) opener.after(form);
    form.classList.remove('is-edit');
    this.$('btn-add-resource').textContent = 'Add';
    this.$('res-name').value = '';
    this.$('res-max').value = 1;
    this.$('res-refresh').value = 'lr';
    this.$('res-desc').value = '';
  },

  _saveResourceEdit() {
    const idx = this._resEditIdx;
    const resources = this.lv('resources', []).map(r => ({ ...r }));
    const res = resources[idx];
    if (!res) { this._showResourceForm(false); return; }
    const name = this.$('res-name').value.trim();
    const max = Math.max(1, parseInt(this.$('res-max').value) || 1);
    const refresh = this.$('res-refresh').value || 'lr';
    const tip = this.$('res-desc').value.trim();
    if (name && name !== res.name) res.label = name; else delete res.label;
    const app = this._appResource(res.name);
    if (app) {
      if (max !== app.max) res.customMax = max; else delete res.customMax;
      if (refresh !== app.refresh) res.customRefresh = refresh; else delete res.customRefresh;
    }
    res.max = max;
    res.used = Math.min(res.used || 0, max);
    res.refresh = refresh;
    // Text left as the app wrote it isn't kept, so the app's own stays up to date.
    const norm = s => s.replace(/\s+/g, ' ').trim();
    if (tip && norm(tip) !== norm(this._tipText(this._autoResourceTooltip(res.name)))) res.tip = tip; else delete res.tip;
    this.sv('resources', resources);
    this._showResourceForm(false);
    this.renderResources();
  },

  // A resource's tooltip: what you wrote for it, or what the app knows about it.
  _getResourceTooltip(resourceName) {
    const own = (this.lv('resources', []) || []).find(r => r.name === resourceName)?.tip;
    if (own) return String(own).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/\n\n/g, '<br><br>').replace(/\n/g, '<br>');
    return this._autoResourceTooltip(resourceName);
  },

  // Look up a feature description by name from class features, race entries, subclass features
  _autoResourceTooltip(resourceName) {
    const ownItem = (this.lv('inventory', []) || []).find(i => i.custom && i.linkedResourceName === resourceName);
    if (ownItem) return this._itemChargesTooltip(ownItem);
    const abilityTip = this._itemAbilityTooltip(resourceName);
    if (abilityTip) return abilityTip;
    const lowerName = resourceName.toLowerCase().replace(/\s*\(.*\)$/, '').trim();
    const level = this.getLevel();

    // 1. Check curated resource descriptions (level-aware, with scaling info)
    if (ClassResources?.getResourceDescription) {
      const curated = ClassResources.getResourceDescription(resourceName, level);
      if (curated) {
        const cfg = ClassResources?.FEAT_CUSTOM_CHOICES?.[resourceName]
          || (resourceName.toLowerCase().includes('metamagic') ? { type: 'metamagic' } : null);
        if (cfg?.type === 'metamagic') return this._appendMetamagicChoices(curated, resourceName);
        // Sorcery Points tooltip: also append metamagic choices if Sorcerer
        if (resourceName === 'Sorcery Points' && this.lv('charClass', '') === 'Sorcerer') {
          return this._appendMetamagicChoices(curated, resourceName);
        }
        return curated;
      }
    }

    // 2. Check race entries (base + subrace)
    const raceName = this.lv('charRace', '');
    const subraceName = this.lv('charSubrace', '');
    if (raceName && typeof getRaceInfo === 'function') {
      const info = getRaceInfo(raceName);
      if (info) {
        const allEntries = [...(info.traitsRaw || [])];
        const sr = subraceName ? info.subraces?.find(s => s.name === subraceName) : null;
        if (sr?.entries) allEntries.push(...sr.entries);
        const season = this._raceSeason(info, sr);
        for (const e of allEntries) {
          if (e && typeof e === 'object' && e.name && e.name.toLowerCase() === lowerName) {
            // Drawn whole, so a list in it is kept: Fey Step's seasons, or only the one chosen.
            const entries = withSeason(e.entries || [], season);
            const html = typeof entriesToHtml === 'function' ? entriesToHtml(entries) : '';
            const text = html || entries.map(x => typeof x === 'string' ? stripTags(x) : '').join(' ').trim();
            if (text) return text;
          }
        }
      }
    }

    // 3. and 4. Every class's features, then its subclass's (a feature's text can be in entries,
    // or already drawn as html).
    const featText = feat => (typeof entriesToHtml === 'function' && feat.entries ? entriesToHtml(feat.entries) : '')
      || feat.html || (feat.entries || []).map(x => typeof x === 'string' ? stripTags(x) : '').join(' ').trim();
    const classes = this._characterClasses();
    for (const c of classes) {
      const d = DndData?.classDetails?.[c.className];
      const hit = d?.features?.find(f => f?.name?.toLowerCase() === lowerName)
        || d?.subclassFeatures?.find(f => f?.name?.toLowerCase() === lowerName
          && (!c.subclassName || !f.subclassShortName || c.subclassName.toLowerCase().includes(String(f.subclassShortName).toLowerCase())));
      const text = hit && featText(hit);
      if (text) return text;
    }

    // 5. Check notes field from resource definitions
    const allDefs = [
      ...classes.flatMap(c => [
        ...(ClassResources?.CLASS_RESOURCES?.[c.className] || []),
        ...(ClassResources?.SUBCLASS_RESOURCES?.[`${c.className}:${c.subclassName}`] || []),
      ]),
      ...(ClassResources?.RACE_RESOURCES?.[subraceName] || ClassResources?.RACE_RESOURCES?.[raceName] || []),
    ];
    for (const def of allDefs) {
      if (def.name === resourceName && def.notes) return def.notes;
    }

    // 6. Look up the feat that owns this resource and return its description
    if (typeof getFeatInfo === 'function') {
      for (const entry of this.lv('feats', []) || []) {
        const featName = this._featName(entry);
        // exact match OR prefix match (e.g. "Fey Touched: Bless" → feat "Fey Touched")
        const owned = (ClassResources?.FEAT_RESOURCES?.[featName] || []).some(d => d.name === resourceName)
          || resourceName.toLowerCase().startsWith(featName.toLowerCase() + ':');
        if (owned) {
          const info = getFeatInfo(featName);
          if (info?.description) return stripTags(info.description);
        }
      }
    }

    // 7. Fallback: stored resource notes
    const res = this.lv('resources', []).find(r => r.name === resourceName);
    if (res?.notes) return res.notes;

    // 8. An item's charges: the item. A spell (on its own, or after "Feat: "): the spell.
    const itemName = resourceName.replace(/\s+Charges$/i, '');
    if (itemName !== resourceName) {
      const item = this._findDndItem(itemName);
      if (item?.entries && typeof entriesToHtml === 'function') return entriesToHtml(item.entries);
    }
    const spellName = resourceName.replace(/^[^:]+:\s*/, '').replace(/\s*\(.*\)$/, '').trim().toLowerCase();
    const spell = (DndData?.spells || []).find(s => s.name.toLowerCase() === spellName);
    if (spell?.entries && typeof entriesToHtml === 'function') return entriesToHtml(spell.entries);

    return null;
  },

  _itemChargesTooltip(item) {
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const def = (this.lv('customItems', []) || []).find(d => d.id === item.defId) || item;
    const note = def.chargeNote || item.chargeNote || '';
    const spends = [
      ...(item.effects?.spells || []).map(s => this._normSpell(s)).map(s => ({ name: s.name, cost: s.cost })),
      ...(item.effects?.customAbilities || []).filter(p => !p.uses).map(p => ({ name: p.name, cost: p.cost || 0 })),
    ].filter(p => p.name);
    const when = { dawn: 'at dawn', lr: 'after a Long Rest', sr: 'after a Short or Long Rest' }[def.chargeRefresh || 'dawn'] || 'at dawn';
    const back = def.chargeRoll ? `It regains ${esc(def.chargeRoll)} charges ${when}.` : `It regains all its charges ${when}.`;
    return [
      `<p>${note ? esc(note) : `The charges of your ${esc(item.name)}.`}</p>`,
      spends.length ? `<p><strong>Spent on:</strong> ${spends.map(p => `${esc(p.name)}${p.cost ? ` (${p.cost} charge${p.cost > 1 ? 's' : ''})` : ''}`).join(', ')}.</p>` : '',
      `<p>${back}</p>`,
    ].join('');
  },

  _appendMetamagicChoices(baseText, resourceName) {
    const mmOptions = ClassResources?.METAMAGIC_OPTIONS || [];

    // Class Metamagic (Sorcerer charMetamagic)
    const classChosen = this.lv('charMetamagic', []) || [];

    // Feat Metamagic (Metamagic Adept customChoices)
    const feats = this.lv('feats', []);
    const featChosen = [];
    for (const f of feats) {
      const featName = typeof f === 'string' ? f : f?.name;
      const cfg = ClassResources?.FEAT_CUSTOM_CHOICES?.[featName];
      if (cfg?.type === 'metamagic' && f?.customChoices?.length) {
        featChosen.push(...f.customChoices);
      }
    }

    const allChosen = [...new Set([...classChosen, ...featChosen])];
    if (!allChosen.length) return baseText;

    const lines = allChosen.map(name => {
      const opt = mmOptions.find(o => o.name === name);
      return opt
        ? `<p style="margin:6px 0 0"><span style="color:var(--red,#8B2222);font-weight:700">${opt.name}</span> <span style="color:var(--ink-faint)">(${opt.cost} SP)</span><br><span style="font-size:0.9em">${opt.text}</span></p>`
        : `<p style="margin:6px 0 0">${name}</p>`;
    });
    return baseText + '<p style="margin:8px 0 2px;font-weight:700;border-top:1px solid var(--border);padding-top:6px">Chosen Metamagic:</p>' + lines.join('');
  },

  // Up to this many uses a resource shows pips; more, and it's a number with − and +.
  RES_PIP_LIMIT: 12,

  // The most of one item a stack holds.
  MAX_STACK: 999999999,
  // A count as it fits a small box: 999, then 1k, 1.5k, 12k, 999k, 1M, 2.5M. Rounded down, so it
  // never claims more than there is.
  _fmtCount(n) {
    n = Math.max(0, Math.floor(Number(n) || 0));
    if (n < 1000) return String(n);
    const [div, unit] = n < 1e6 ? [1e3, 'k'] : [1e6, 'M'];
    const v = n / div;
    return `${v < 10 ? Math.floor(v * 10) / 10 : Math.floor(v)}${unit}`;
  },
  // A typed count: 1500, 1,500, 1.5k or 2M. Anything else is null.
  _parseCount(text) {
    const m = String(text ?? '').trim().replace(/[,\s_]/g, '').match(/^(\d+(?:\.\d+)?)([km]?)$/i);
    if (!m) return null;
    return Math.round(parseFloat(m[1]) * { '': 1, k: 1e3, m: 1e6 }[m[2].toLowerCase()]);
  },

  // What's left after typing in a pool: a number is what's left, −5 spends 5 and +5 gets 5 back.
  // Anything else is null. The answer stays between 0 and the maximum.
  _poolValue(text, left, max) {
    const m = String(text ?? '').trim().replace(/[−–—]/g, '-').match(/^([+-])?\s*(\d+)$/);
    if (!m) return null;
    const n = parseInt(m[2], 10);
    const next = m[1] === '-' ? left - n : m[1] === '+' ? left + n : n;
    return Math.max(0, Math.min(max, next));
  },

  // A pool's − and + and its number. A change is saved and drawn in place, so focus stays where it is.
  _wireResourcePool(row, idx) {
    const input = row.querySelector('.res-pool-input');
    const minus = row.querySelector('.res-pool-minus');
    const plus = row.querySelector('.res-pool-plus');
    const current = () => this.lv('resources', [])[idx];
    const leftOf = r => Math.max(0, r.max - r.used);
    const show = r => {
      const left = leftOf(r);
      input.value = left;
      row.style.setProperty('--res-left', left / r.max);
      row.classList.toggle('is-spent', left === 0);
      minus.toggleAttribute('aria-disabled', left === 0);
      plus.toggleAttribute('aria-disabled', left === r.max);
    };
    const setLeft = next => {
      const list = this.lv('resources', []);
      const r = list[idx];
      if (!r) return;
      const left = Math.max(0, Math.min(r.max, next));
      if (left !== leftOf(r)) {
        r.used = r.max - left;
        this.sv('resources', list);
      }
      show(r);
    };
    // While the list is being edited, a click opens the resource instead (see _setResourceEditing).
    if (this._resEditing) { input.readOnly = true; [input, minus, plus].forEach(el => { el.tabIndex = -1; }); }
    minus.addEventListener('click', () => { const r = current(); if (r) setLeft(leftOf(r) - 1); });
    plus.addEventListener('click', () => { const r = current(); if (r) setLeft(leftOf(r) + 1); });
    // Typing replaces the number, so it's all selected when you get there.
    input.addEventListener('focus', () => setTimeout(() => input.setSelectionRange(0, input.value.length), 0));
    const commit = () => {
      const r = current();
      if (!r) return;
      const next = this._poolValue(input.value, leftOf(r), r.max);
      if (next === null) show(r); else setLeft(next);
    };
    input.addEventListener('change', commit);
    input.addEventListener('keydown', e => {
      const r = current();
      if (!r) return;
      if (e.key === 'Enter') { e.preventDefault(); commit(); input.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); show(r); input.blur(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setLeft(leftOf(r) + (e.key === 'ArrowUp' ? 1 : -1)); input.select(); }
    });
  },

  renderResources() {
    const list = this.$('resources-list');
    if (!list) return;
    this._initResourceSort(list);
    // The form may be open under a row; it's kept while the rows are drawn again.
    const form = this.$('resource-add-row');
    if (form && list.contains(form)) list.after(form);
    list.innerHTML = '';
    const resources = this.lv('resources', []);
    const LABELS = { lr: 'LR', sr: 'SR', dawn: 'DN', manual: 'MR' };
    // With spell slots above, "Features & items" heads these only when there are some.
    this.$('resources-box')?.classList.toggle('has-uses', resources.length > 0);
    if (!resources.length) {
      list.innerHTML = '<div class="res-none" style="color:var(--ink-faint);font-size:0.75rem;padding:4px 0 2px">No resources yet — add class features, spells, or items with limited uses.</div>';
      return;
    }
    resources.forEach((res, idx) => {
      const row = document.createElement('div');
      row.className = 'resource-row';
      // The count is what's left to use, the way the filled pips read. As with spell slots, what's
      // left sits on the right and what's spent empties from the left.
      const left = Math.max(0, res.max - res.used);
      // More uses than fit as pips (Lay on Hands' pool, a staff's charges): a number to change instead.
      const pool = res.max > this.RES_PIP_LIMIT;
      const pipsHtml = pool ? '' : Array.from({ length: res.max }, (_, i) =>
        `<span class="resource-pip${i < res.used ? ' used' : ''}" data-pip="${i}" title="${i < res.used ? 'Get one use back' : 'Spend one use'}"></span>`
      ).join('');
      const shownName = res.label || res.name;
      const nameAttr = String(shownName).replace(/"/g, '&quot;');
      const restsNote = res.restsLeft ? ` · back in ${res.restsLeft} Long Rest${res.restsLeft > 1 ? 's' : ''}` : '';
      row.classList.toggle('is-spent', left === 0);
      row.classList.toggle('is-pool', pool);
      if (pool) row.style.setProperty('--res-left', left / res.max);
      row.innerHTML = `
        <button type="button" class="res-drag" title="Drag to reorder, or onto the button below to remove" aria-label="Move ${nameAttr}: drag, or use the up and down arrow keys. Delete removes it.">⠿</button>
        <span class="resource-name">${String(shownName).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</span>
        ${pool ? `<div class="resource-pool">
          <button type="button" class="res-pool-btn res-pool-minus" aria-label="Spend one ${nameAttr}" title="Spend one"${left === 0 ? ' aria-disabled="true"' : ''}>−</button>
          <input type="text" inputmode="numeric" enterkeyhint="done" autocomplete="off" class="res-pool-input" value="${left}" aria-label="${nameAttr} left, of ${res.max}" title="What's left. Type a number, or −5 to spend 5, +5 to get 5 back">
          <span class="res-pool-max">/${res.max}${restsNote}</span>
          <button type="button" class="res-pool-btn res-pool-plus" aria-label="Get one ${nameAttr} back" title="Get one back"${left === res.max ? ' aria-disabled="true"' : ''}>+</button>
        </div>`
        : `<div class="resource-pips">${pipsHtml}</div>
        <span class="resource-count" title="${left} of ${res.max} left"><b>${left}</b>/${res.max}${restsNote}</span>`}
        ${res.refresh === 'manual'
          ? `<button type="button" class="resource-refresh-badge manual resource-manual-refresh" title="Refresh: get every use back" aria-label="Refresh ${String(res.name).replace(/"/g, '&quot;')}">${LABELS.manual}</button>`
          : `<span class="resource-refresh-badge ${res.refresh}" title="Comes back on a ${res.refresh === 'lr' ? 'Long Rest' : res.refresh === 'sr' ? 'Short Rest' : 'new dawn'}">${LABELS[res.refresh] || res.refresh}</span>`}`;
      // In Edit mode, a click anywhere but the handle opens the resource in the form.
      if (this._resEditing) { row.tabIndex = 0; row.setAttribute('role', 'button'); }
      row.addEventListener('click', e => {
        if (!this._resEditing || e.target.closest('.res-drag')) return;
        e.preventDefault();
        e.stopPropagation();
        this._openResourceEditor(idx);
      }, true);
      row.addEventListener('keydown', e => {
        if (!this._resEditing || e.target !== row || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        this._openResourceEditor(idx);
      });
      row.querySelectorAll('.resource-pip').forEach((pip, i) => {
        pip.addEventListener('click', () => {
          const r = this.lv('resources', []);
          // Like a spell slot: any filled pip spends one use, any empty one gets one back.
          const spent = pip.classList.contains('used');
          r[idx].used = Math.max(0, Math.min(r[idx].max, r[idx].used + (spent ? -1 : 1)));
          this.sv('resources', r);
          this.renderResources();
        });
      });
      if (pool) this._wireResourcePool(row, idx);
      const manualBtn = row.querySelector('.resource-manual-refresh');
      if (manualBtn) {
        manualBtn.addEventListener('click', () => {
          const r = this.lv('resources', []);
          r[idx].used = 0;
          this.sv('resources', r);
          this.renderResources();
        });
      }
      // Tooltip on hover over resource name
      const nameEl = row.querySelector('.resource-name');
      if (nameEl) {
        nameEl.style.cursor = 'help';
        nameEl.addEventListener('mouseenter', (e) => {
          const desc = this._getResourceTooltip(res.name);
          if (!desc) return;
          let tip = document.getElementById('resource-tooltip');
          if (!tip) {
            tip = document.createElement('div');
            tip.id = 'resource-tooltip';
            tip.className = 'res-tooltip';
            document.body.appendChild(tip);
          }
          const _descHtml = desc.includes('<') ? desc : desc.replace(/\n\n/g, '<br><br>').replace(/\n/g, '<br>');
          tip.innerHTML = `<div class="res-tip-name">${String(shownName).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</div><div class="res-tip-body">${this._highlightKeywords(_descHtml)}</div>`;
          tip.style.display = 'block';
          const x = e.clientX + 12, y = e.clientY + 12;
          tip.style.left = x + 'px';
          tip.style.top = y + 'px';
          requestAnimationFrame(() => {
            const tr = tip.getBoundingClientRect();
            if (x + tr.width > window.innerWidth - 8) tip.style.left = (e.clientX - tr.width - 8) + 'px';
            if (y + tr.height > window.innerHeight - 8) tip.style.top = (e.clientY - tr.height - 8) + 'px';
          });
        });
        nameEl.addEventListener('mousemove', (e) => {
          const tip = document.getElementById('resource-tooltip');
          if (tip) { tip.style.left = (e.clientX + 12) + 'px'; tip.style.top = (e.clientY + 12) + 'px'; }
        });
        nameEl.addEventListener('mouseleave', () => {
          const tip = document.getElementById('resource-tooltip');
          if (tip) tip.style.display = 'none';
        });
      }

      list.appendChild(row);
    });
    // A resource being changed keeps its form under it.
    if (this._resEditIdx != null) {
      const row = list.querySelectorAll(':scope > .resource-row')[this._resEditIdx];
      if (row && form) { row.classList.add('is-being-edited'); row.after(form); }
    }
  },

  // Limited resources go in any order. Drag a row by its handle (mouse, pen or touch): the others
  // slide aside as it passes them, and the list scrolls near the screen's edge. Or focus the handle
  // and press the up and down arrows. Escape puts a row being dragged back. Spell slots stay above.
  // While a row is dragged, the add button below becomes the place to drop it to remove it; Delete on
  // a focused handle removes one too. Either way a note offers Undo.
  _initResourceSort(list) {
    if (list._sortWired) return;
    list._sortWired = true;
    const rows = () => [...list.querySelectorAll(':scope > .resource-row')];
    const quick = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 170);
    // Saves the new order and draws the list again; the moved row eases in from where it was let go.
    const save = (from, to, { focus = false, fromY = 0 } = {}) => {
      if (from !== to) {
        // A copy: the sheet's undo keeps the list as it was before this change.
        const r = [...this.lv('resources', [])];
        const [moved] = r.splice(from, 1);
        r.splice(to, 0, moved);
        this.sv('resources', r);
      }
      this.renderResources();
      const row = rows()[to];
      if (fromY && quick()) row?.animate([{ transform: `translateY(${fromY}px)` }, { transform: 'none' }], { duration: quick(), easing: 'ease-out' });
      if (focus) row?.querySelector('.res-drag')?.focus();
    };

    // Takes a resource off the list, and says so with a way back. Its Undo puts back just that
    // resource where it was; the sheet's own Undo takes back just the removal too (the changes
    // before it are kept as a step of their own).
    const remove = (at, { focus = false } = {}) => {
      const r = [...this.lv('resources', [])];
      const [gone] = r.splice(at, 1);
      if (!gone) return;
      CharStore._flushPendingSnapshot?.();
      this.sv('resources', r);
      this.renderResources();
      this._showUndoToast(`Removed ${gone.name}`, () => {
        const now = [...this.lv('resources', [])];
        if (now.some(x => x.name === gone.name)) return;
        now.splice(Math.min(at, now.length), 0, gone);
        this.sv('resources', now);
        this.renderResources();
      });
      if (focus) (list.querySelectorAll('.res-drag')[Math.min(at, r.length - 1)] || this.$('btn-res-add-open'))?.focus();
    };

    list.addEventListener('keydown', e => {
      const handle = e.target.closest('.res-drag');
      if (handle && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        remove(rows().indexOf(handle.closest('.resource-row')), { focus: true });
        return;
      }
      if (!handle || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      const all = rows(), from = all.indexOf(handle.closest('.resource-row'));
      const to = Math.max(0, Math.min(all.length - 1, from + (e.key === 'ArrowUp' ? -1 : 1)));
      if (to !== from) save(from, to, { focus: true });
    });

    list.addEventListener('pointerdown', e => {
      const handle = e.target.closest('.res-drag');
      if (!handle || e.button > 0) return;
      e.preventDefault();
      handle.focus({ preventScroll: true });
      const row = handle.closest('.resource-row');
      const from = rows().indexOf(row);
      const top = () => list.getBoundingClientRect().top;
      const grab = e.clientY - top() - row.offsetTop;
      let y = e.clientY, ty = 0, frame = 0, done = false;
      document.getElementById('resource-tooltip')?.style.setProperty('display', 'none');
      row.classList.add('is-dragging');
      list.classList.add('is-sorting');
      // The add button turns into the place to drop a row to remove it.
      const box = this.$('resources-box'), zone = this.$('btn-res-add-open');
      box?.classList.add('res-dragging');
      let armed = false;
      const arm = () => {
        const z = zone?.getBoundingClientRect();
        armed = !!z && z.width > 0 && y > z.top - 8 && y < z.bottom + 8;
        zone?.classList.toggle('is-armed', armed);
        row.classList.toggle('is-doomed', armed);
      };
      try { handle.setPointerCapture(e.pointerId); } catch (_) {}

      // The row follows the pointer. A neighbour steps aside once the row's edge passes its middle.
      // The neighbours are the ones moved in the page, so the row keeps hold of the pointer (a touch
      // loses it if the row it started on is taken out and put back).
      const mid = r => r.offsetTop + r.offsetHeight / 2;
      const follow = () => {
        const all = rows();
        const i = all.indexOf(row);
        const others = all.filter(r => r !== row);
        const dragTop = y - top() - grab, dragBottom = dragTop + row.offsetHeight;
        let j = i;
        while (j > 0 && dragTop < mid(all[j - 1])) j--;
        if (j === i) while (j < all.length - 1 && dragBottom > mid(all[j + 1])) j++;
        const target = j < i ? all[j] : j > i ? (all[j + 1] || null) : (all[i + 1] || null);
        if (target !== (all[i + 1] || null)) {
          const was = new Map(others.map(r => [r, r.offsetTop]));
          const j = target ? all.indexOf(target) : all.length;
          if (j > i) all.slice(i + 1, j).forEach(r => list.insertBefore(r, row));
          else all.slice(j, i).reverse().forEach(r => list.insertBefore(r, row.nextSibling));
          if (quick()) others.forEach(r => { const d = was.get(r) - r.offsetTop; if (d) r.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: quick(), easing: 'ease-out' }); });
        }
        ty = y - top() - grab - row.offsetTop;
        row.style.transform = `translateY(${ty}px)`;
        arm();
      };
      // Near the top or bottom of the screen, the page scrolls on its own while the row is held there.
      const edge = () => {
        if (done) return;
        const pad = 56, speed = y < pad ? -(pad - y) / 4 : y > innerHeight - pad ? (y - (innerHeight - pad)) / 4 : 0;
        if (speed) { scrollBy(0, speed); follow(); }
        frame = requestAnimationFrame(edge);
      };
      frame = requestAnimationFrame(edge);

      const id = e.pointerId;
      const onMove = ev => { if (ev.pointerId !== id) return; y = ev.clientY; follow(); };
      const finish = keep => {
        if (done) return;
        done = true;
        cancelAnimationFrame(frame);
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onUp);
        document.removeEventListener('keydown', onKey, true);
        row.classList.remove('is-dragging', 'is-doomed');
        list.classList.remove('is-sorting');
        box?.classList.remove('res-dragging');
        zone?.classList.remove('is-armed');
        row.style.transform = '';
        if (keep && armed) { remove(from); return; }
        save(from, keep ? rows().indexOf(row) : from, { focus: true, fromY: keep ? ty : 0 });
      };
      const onUp = ev => { if (ev.pointerId === id) finish(true); };
      const onKey = ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(false); } };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onUp);
      document.addEventListener('keydown', onKey, true);
    });
  },

  // A short note at the foot of the screen, with Undo: undo() if given, else the sheet's own undo.
  _showUndoToast(msg, undo) {
    document.getElementById('undo-toast')?.remove();
    const el = document.createElement('div');
    el.id = 'undo-toast';
    el.className = 'undo-toast';
    el.setAttribute('role', 'status');
    el.innerHTML = '<span class="undo-toast-text"></span><button type="button" class="undo-toast-btn">Undo</button>';
    el.querySelector('.undo-toast-text').textContent = msg;
    el.querySelector('.undo-toast-btn').addEventListener('click', () => { (undo || (() => CharStore.undo()))(); el.remove(); });
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(this._undoToastTimer);
    this._undoToastTimer = setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, 6000);
  },

  // Called by rest buttons to refresh resources
  resetResourcesByType(types) {
    const r = this.lv('resources', []);
    ClassResources.applyRest(r, types);
    this.sv('resources', r);
    this.renderResources();
  },

  // ---- GENERIC NUMBER SPINNERS ----
  initNumberSpinners() {
    this.qsa('.spin-btn').forEach(btn => {
      const input = btn.closest('.spin-wrap, .currency-coin, .hp-sub-field')
                      ?.querySelector('input[type=number]');
      if (!input) return;
      btn.addEventListener('click', () => {
        const delta = btn.classList.contains('spin-minus') ? -1 : 1;
        const min = input.min !== '' ? parseInt(input.min) : -Infinity;
        const max = input.max !== '' ? parseInt(input.max) : Infinity;
        const next = Math.min(max, Math.max(min, (parseInt(input.value) || 0) + delta));
        input.value = next;
        input.dispatchEvent(new Event('change'));
        input.dispatchEvent(new Event('input'));
      });
    });
  },

  // Highlight D&D keywords and dice in tooltip text
  _highlightKeywords(raw) {
    let out = raw.replace(/\b(\d*d\d+(?:\s*[+\-]\s*\d+)?)\b/g, '<span class="cf-tip-dice">$1</span>');
    const keywords = [
      'Advantage', 'Disadvantage', 'Proficiency Bonus',
      'Saving Throw', 'Saving Throws', 'Attack Roll', 'Attack Rolls',
      'Ability Check', 'Ability Checks', 'D20 Test',
      'Short Rest', 'Long Rest',
      'Hit Points', 'Hit Point', 'Hit Point Die', 'Hit Point Dice',
      'Bonus Action', 'Reaction', 'Action',
      'Temporary Hit Points',
      'Resistance', 'Immunity', 'Vulnerable',
      'Bludgeoning', 'Piercing', 'Slashing', 'Fire', 'Cold', 'Lightning',
      'Thunder', 'Acid', 'Poison', 'Necrotic', 'Radiant', 'Force', 'Psychic',
      'Bloodied', 'Construct', 'Undead',
      'Concentration', 'Cantrip',
      'Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma',
    ];
    const kwPattern = new RegExp(`\\b(${keywords.join('|')})\\b`, 'g');
    out = out.replace(kwPattern, '<span class="cf-tip-kw">$1</span>');
    return out;
  },

  // ---- SHEET BUTTONS ----
  initSheetButtons() {
    // Clamp speed to 0–999 on manual input
    const speedInput = this.$('speed');
    if (speedInput) {
      speedInput.addEventListener('change', () => {
        const v = parseInt(speedInput.value);
        if (isNaN(v) || v < 0) speedInput.value = 0;
        else if (v > 999) speedInput.value = 999;
        else speedInput.value = v;
        speedInput.dispatchEvent(new Event('input'));
      });
    }

    // Clamp armorClass to 0–99 on manual input
    const acInput = this.$('armorClass');
    if (acInput) {
      acInput.addEventListener('change', () => {
        const v = parseInt(acInput.value);
        if (isNaN(v) || v < 0) acInput.value = 0;
        else if (v > 99) acInput.value = 99;
        else acInput.value = v;
        acInput.dispatchEvent(new Event('input'));
      });
    }

    // Cover buttons
    this._initCoverButtons();

    // HP current +/- buttons (handled separately — full-height buttons)
    const hpInput = this.$('hpCurrent');
    this.qs('.hp-btn-minus')?.addEventListener('click', () => {
      if (!hpInput) return;
      hpInput.value = (parseInt(hpInput.value) || 0) - 1;
      hpInput.dispatchEvent(new Event('change'));
    });
    this.qs('.hp-btn-plus')?.addEventListener('click', () => {
      if (!hpInput || this._refuseIfDead('Healing')) return;
      hpInput.value = (parseInt(hpInput.value) || 0) + 1;
      hpInput.dispatchEvent(new Event('change'));
    });

    this.$('btn-add-attack')?.addEventListener('click', () => this.addAttackRow());
    this.$('btn-add-spell-attack')?.addEventListener('click', () => this._openSpellAttackPicker());
  },

  // ---- Respec ----
  // Rebuilds the character from an earlier level: the one it was made at, or one confirmed since
  // (CharStore.respecTo). Items, coins, XP, hit points and the story stay. Undo takes it back.
  _initResetCreation() {
    const btn = this.$('btn-reset-creation');
    if (!btn) return;
    this._refreshRespecButton();
    // The button is part of the sheet, which is drawn fresh on every open, so it's wired every time.
    // (Wired only once, it did nothing after going home and opening a character again.)
    btn.addEventListener('click', () => this._openResetCreationModal());

    if (this._resetCreationBound) return;
    this._resetCreationBound = true;

    this.$('reset-creation-close')?.addEventListener('click', () => this._closeResetCreationModal());
    this.$('reset-creation-cancel')?.addEventListener('click', () => this._closeResetCreationModal());
    this.$('reset-creation-confirm')?.addEventListener('click', () => this._confirmResetCreation());
    this.$('respec-points')?.addEventListener('click', e => {
      const pick = e.target.closest('.respec-point');
      if (pick) this._pickRespecPoint(parseInt(pick.dataset.level));
    });

    const modal = this.$('reset-creation-modal');
    modal?.addEventListener('click', (e) => {
      if (e.target === modal) this._closeResetCreationModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal && !modal.hidden) this._closeResetCreationModal();
    });
  },

  // Shown when there is a level below this one to go back to.
  _refreshRespecButton() {
    const btn = this.$('btn-reset-creation');
    if (btn) btn.hidden = !(typeof CharStore !== 'undefined' && CharStore.restorePoints().length);
  },

  _openResetCreationModal() {
    const modal = this.$('reset-creation-modal');
    const list = this.$('respec-points');
    if (!modal || !list) return;
    const when = p => {
      const d = new Date(p.at);
      if (isNaN(d)) return '';
      const day = d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
      return p.was ? `as it was on ${day}` : `levelled up ${day}`;
    };
    list.innerHTML = CharStore.restorePoints().slice().reverse().map(p => `
      <button type="button" class="respec-point" role="radio" aria-checked="false" data-level="${p.level}">
        <b>Level ${p.level}</b> <small>${p.made ? 'as you made it' : when(p)}</small>
      </button>`).join('');
    this._respecLevel = null;
    this._pickRespecPoint(null);
    modal.removeAttribute('hidden');
    modal.style.display = 'flex';
    list.querySelector('.respec-point')?.focus();
  },

  _pickRespecPoint(level) {
    this._respecLevel = level;
    this.qsa('#respec-points .respec-point').forEach(b => b.setAttribute('aria-checked', String(parseInt(b.dataset.level) === level)));
    const confirmBtn = this.$('reset-creation-confirm');
    if (!confirmBtn) return;
    confirmBtn.disabled = level == null;
    confirmBtn.textContent = level == null ? 'Pick a level' : `Respec to level ${level}`;
  },

  _closeResetCreationModal() {
    const modal = this.$('reset-creation-modal');
    if (modal) {
      modal.style.display = 'none';
      modal.setAttribute('hidden', '');
    }
  },

  _confirmResetCreation() {
    const level = this._respecLevel;
    if (level == null || typeof CharStore === 'undefined') return;
    this._closeResetCreationModal();
    if (!CharStore.respecTo(level)) return;
    // What the sheet works out from the build (spells a subclass, feature or race gives, the level
    // shown, the Level Up button) belongs to the respec: Undo takes it back with it.
    CharStore._skipSnapshot = true;
    try {
      this.migrateSubclassGrants();
      this._syncFeatureSpells();
      this._syncRacialSpells();
      this.restoreSpells();
      this.renderResources();
      if (typeof LevelUp !== 'undefined') LevelUp.init();
      this.recalcAll();
    } finally {
      CharStore._skipSnapshot = false;
      CharStore._baseline = CharStore._stateJson();
    }
    this._refreshRespecButton();
    window.FX?._levelReady?.();
  },

  _spellToAttackData(spell) {
    const DMG_NAMES = { S:'Slashing', P:'Piercing', B:'Bludgeoning', N:'Necrotic', R:'Radiant', F:'Fire', C:'Cold', L:'Lightning', T:'Thunder', O:'Force', A:'Acid', Y:'Psychic', I:'Poison' };
    const dice = this._spellDice(spell);
    const dmgArr = spell.damageInflict || [];
    const dmgType = dmgArr.length
      ? dmgArr.map(d => d.charAt(0).toUpperCase() + d.slice(1)).join(', ')
      : '';
    const same = (this.lv('charSpells', []) || []).filter(s => s.name.toLowerCase() === spell.name.toLowerCase());
    const saved = same.find(s => !s.itemSource) || same[0];
    const ab = (this._spellOrigin(saved, spell).ability || this.lv('spellcastingAbility', '') || 'int').toLowerCase();
    return {
      name: spell.name,
      ability: ab,
      prof: true,
      damageDice: dice[0] || '',
      damageType: dmgType,
      isSpell: true,
    };
  },

  _openSpellAttackPicker() {
    const charSpells = this.lv('charSpells', []) || [];
    if (!charSpells.length || !(typeof DndData !== 'undefined' && DndData.spells)) {
      alert('No known spells available.'); return;
    }
    const resolved = charSpells
      .map(cs => DndData.spells.find(s => s.name.toLowerCase() === cs.name.toLowerCase()))
      .filter(Boolean);

    const existing = document.getElementById('spell-atk-picker');
    if (existing) existing.remove();

    // Drawn like the Add Spell window (the dialog's frame and colours come from its backdrop's class).
    const backdrop = document.createElement('div');
    backdrop.id = 'spell-atk-picker';
    backdrop.className = 'rest-modal-backdrop';
    backdrop.style.display = 'flex';
    backdrop.innerHTML = `
      <div class="rest-modal spell-atk-modal">
        <div class="rest-modal-header">
          <h2 class="rest-modal-title">Add Spell to Attacks</h2>
          <button class="rest-modal-close" title="Close">✕</button>
        </div>
        <div class="rest-modal-body add-spell-body">
          <input type="text" class="add-spell-search" id="spell-atk-search" placeholder="Search spells..." autocomplete="off">
          <div class="add-spell-list" id="spell-atk-list"></div>
        </div>
      </div>`;
    document.body.appendChild(backdrop);

    const close = () => backdrop.remove();
    backdrop.querySelector('.rest-modal-close').addEventListener('click', close);
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });

    const listEl = backdrop.querySelector('#spell-atk-list');
    const searchInput = backdrop.querySelector('#spell-atk-search');

    const render = () => {
      const q = searchInput.value.toLowerCase().trim();
      const filtered = q ? resolved.filter(s => s.name.toLowerCase().includes(q)) : resolved;
      filtered.sort((a, b) => (a.level - b.level) || a.name.localeCompare(b.name));
      listEl.innerHTML = '';
      if (!filtered.length) { listEl.innerHTML = '<p class="add-spell-preview-empty">No spells found.</p>'; return; }
      filtered.forEach(s => {
        const dice = this._extractDice(s);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'add-spell-item';
        btn.innerHTML = `<span class="add-spell-item-name">${s.name}</span>
          <span class="add-spell-item-meta">${s.level === 0 ? 'Cantrip' : 'Level ' + s.level}${s._schoolName ? ' · ' + s._schoolName : ''}</span>
          <span class="add-spell-item-dice">${dice[0] || '—'}</span>`;
        btn.addEventListener('click', () => {
          this.addAttackRow(this._spellToAttackData(s));
          this.saveAttacks();
          close();
        });
        listEl.appendChild(btn);
      });
    };
    searchInput.addEventListener('input', render);
    render();
    searchInput.focus();
  },

  // ---- DICE ROLLER ----
  _diceMode: 'normal',    // 'normal', 'advantage', 'disadvantage'
  _diceExpression: [],     // Array of { count, sides, mode }

  initDiceRoller() {
    const roller = this.$('dice-roller');
    const toggle = this.$('dice-toggle');
    const panel = this.$('dice-panel');
    const rollBtn = this.$('dice-roll-btn');
    const clearBtn = this.$('dice-clear-btn');
    if (!roller || !toggle || !panel) return;

    // Start with idle pulse
    toggle.classList.add('idle-pulse');

    // Toggle panel open/close
    toggle.addEventListener('click', (e) => {
      e.stopPropagation();
      roller.classList.toggle('open');
      if (roller.classList.contains('open')) {
        toggle.classList.remove('idle-pulse');
      }
    });

    // Close panel on outside click
    if (!this._diceOutsideWired) {
      this._diceOutsideWired = true;
      document.addEventListener('click', (e) => {
        const box = this.$('dice-roller');
        if (!box || box.contains(e.target)) return;
        box.classList.remove('open');
        this.$('dice-toggle')?.classList.add('idle-pulse');
      });
    }

    // Spinner +/- buttons for mod
    panel.querySelectorAll('.dice-opt-minus, .dice-opt-plus').forEach(btn => {
      btn.addEventListener('click', () => {
        const input = this.$(btn.dataset.target);
        if (!input) return;
        const delta = btn.classList.contains('dice-opt-minus') ? -1 : 1;
        input.value = (parseInt(input.value) || 0) + delta;
        this._renderFormulaBar();
      });
    });

    // Also update formula bar when mod is typed manually
    const modInput = this.$('diceMod');
    if (modInput) {
      modInput.addEventListener('input', () => this._renderFormulaBar());
    }

    // Advantage / disadvantage: for the whole roll, on one die of any size (rolled twice, the
    // higher or lower kept). It can be picked before the die; with more dice than one it's off.
    this._diceMode = 'normal';
    panel.querySelectorAll('.dice-mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const mode = btn.dataset.mode;
        this._diceMode = (this._diceMode === mode && mode !== 'normal') ? 'normal' : mode;
        this._renderFormulaBar();
      });
    });

    // Dice buttons — each click adds 1 die (merges if same type)
    this.qsa('.dice-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const sides = parseInt(btn.dataset.sides);
        const existing = this._diceExpression.find(g => g.sides === sides);
        if (existing) existing.count += 1;
        else this._diceExpression.push({ count: 1, sides, mode: 'normal' });
        this._renderFormulaBar();
      });
    });

    // Roll button
    if (rollBtn) {
      rollBtn.addEventListener('click', () => {
        const mod = parseInt(this.$('diceMod')?.value) || 0;
        if (!this._diceExpression.length && !mod) return;

        // If expression is empty but there's a mod, just show the mod
        if (!this._diceExpression.length) {
          const result = { total: mod, modifier: mod, compound: true, groups: [], used: null };
          Dice.showResult(`Modifier`, result, null, { always: true });
          this._updateDiceResult(result);
          return;
        }

        const result = Dice.rollCompound(this._rollerGroups(), mod);

        // Build label from expression
        const label = this._buildExpressionLabel();
        Dice.showResult(label, result, null, { always: true });
        this._updateDiceResult(result);
      });
    }

    // Clear button
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        this._diceExpression = [];
        const modInput = this.$('diceMod');
        if (modInput) modInput.value = 0;
        this._renderFormulaBar();
        const resultEl = this.$('dice-result');
        if (resultEl) {
          resultEl.innerHTML = 'Build an expression, then roll';
          resultEl.classList.remove('has-roll');
        }
      });
    }

    // Initial render
    this._renderFormulaBar();
  },

  // How many dice the roll has, and the groups as they roll (the mode on the one die, if one).
  _rollerDiceCount() { return this._diceExpression.reduce((n, g) => n + g.count, 0); },
  _rollerGroups() {
    const mode = this._rollerDiceCount() === 1 ? (this._diceMode || 'normal') : 'normal';
    return this._diceExpression.map(g => ({ ...g, mode }));
  },

  _buildExpressionLabel() {
    const parts = this._rollerGroups().map(g => {
      let s = `${g.count}d${g.sides}`;
      if (g.mode === 'advantage') s += ' (Adv)';
      else if (g.mode === 'disadvantage') s += ' (Dis)';
      return s;
    });
    const mod = parseInt(this.$('diceMod')?.value) || 0;
    if (mod) parts.push(mod > 0 ? `+${mod}` : `${mod}`);
    return parts.join(' + ');
  },

  _renderFormulaBar() {
    const bar = this.$('dice-formula-bar');
    const chips = this.$('dice-formula-chips');
    const rollBtn = this.$('dice-roll-btn');
    if (!bar || !chips) return;

    chips.innerHTML = '';
    const mod = parseInt(this.$('diceMod')?.value) || 0;
    const hasContent = this._diceExpression.length > 0 || mod !== 0;

    bar.classList.toggle('empty', !hasContent);
    if (rollBtn) rollBtn.disabled = !hasContent;

    // More dice than one: advantage has nothing to apply to, so it's off and its buttons rest.
    const many = this._rollerDiceCount() > 1;
    if (many) this._diceMode = 'normal';
    this.$('dice-panel')?.querySelectorAll('.dice-mode-btn').forEach(b => {
      const pick = b.dataset.mode !== 'normal';
      b.classList.toggle('active', b.dataset.mode === (this._diceMode || 'normal'));
      b.disabled = pick && many;
      if (pick) b.title = many
        ? 'Advantage and disadvantage take one die: remove the others to use them.'
        : (b.dataset.mode === 'advantage' ? 'Advantage: roll the die twice and keep the higher.' : 'Disadvantage: roll the die twice and keep the lower.');
    });

    this._rollerGroups().forEach((g, i) => {
      if (i > 0) {
        const plus = document.createElement('span');
        plus.className = 'dice-chip-plus';
        plus.textContent = '+';
        chips.appendChild(plus);
      }

      const chip = document.createElement('span');
      let label = `${g.count}d${g.sides}`;
      if (g.mode === 'advantage') {
        label += ' Adv';
        chip.className = 'dice-chip chip-adv';
      } else if (g.mode === 'disadvantage') {
        label += ' Dis';
        chip.className = 'dice-chip chip-dis';
      } else {
        chip.className = 'dice-chip';
      }

      const text = document.createTextNode(label);
      chip.appendChild(text);

      const removeBtn = document.createElement('button');
      removeBtn.className = 'dice-chip-remove';
      removeBtn.textContent = '\u00D7';
      removeBtn.title = 'Remove';
      removeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._diceExpression.splice(i, 1);
        this._renderFormulaBar();
      });
      chip.appendChild(removeBtn);
      chips.appendChild(chip);
    });

    // Show modifier chip if non-zero
    if (mod !== 0) {
      if (this._diceExpression.length > 0) {
        const plus = document.createElement('span');
        plus.className = 'dice-chip-plus';
        plus.textContent = mod > 0 ? '+' : '';
        chips.appendChild(plus);
      }
      const modChip = document.createElement('span');
      modChip.className = 'dice-chip chip-mod';
      modChip.textContent = mod > 0 ? `+${mod}` : `${mod}`;
      chips.appendChild(modChip);
    }
  },

  _updateDiceResult(result) {
    const resultEl = this.$('dice-result');
    const badge = this.$('dice-toggle-result');

    if (resultEl) {
      const breakdown = Dice._buildBreakdown(result);
      resultEl.innerHTML = `<span class="dice-result-detail">${breakdown}</span><span class="dice-result-total">${result.total}</span>`;
      resultEl.classList.add('has-roll');
    }

    if (badge) {
      badge.textContent = result.total;
      badge.className = 'dice-toggle-result visible';
      if (result.used === 20) badge.classList.add('crit');
      else if (result.used === 1) badge.classList.add('fumble');
      badge.style.animation = 'none';
      badge.offsetHeight;
      badge.style.animation = '';
    }
  },

  // Standard conditions sourced from ConditionRules
  get CONDITIONS() { return ConditionRules.CONDITION_LIST; },

  /* ---- COMBAT ECONOMY (Action / Bonus Action / Reaction / Movement) ---- */
  _initDeathSaves() {
    // Restore saved state for the success and failure marks
    document.querySelectorAll('.death-icon').forEach(icon => {
      const key = icon.dataset.save;
      if (!key) return;
      icon.classList.toggle('filled', this.lv(key, false));
      icon.addEventListener('click', () => {
        // Death saves belong to 0 hit points; above that, any marks would be cleared straight away.
        if ((parseInt(this.lv('hpCurrent', 0)) || 0) > 0) { this._showHpToast('Death saves are only made at 0 hit points.', 'info'); return; }
        // Marks fill from the first, like spell slots: clicking the third fills all three.
        // Clicking the last one marked takes just that one away.
        const prefix = key.slice(0, 2), i = parseInt(key.slice(2));
        const count = [0, 1, 2].filter(n => this.lv(`${prefix}${n}`, false)).length;
        this._setDeathSaves(prefix, count === i + 1 ? i : i + 1);
      });
    });

    // Roll button on the label
    const dsRollBtn = document.getElementById('btn-death-save-roll');
    if (dsRollBtn) {
      dsRollBtn.addEventListener('click', () => this._rollDeathSave());
    }
    // The gem between the two runs sets both back to zero.
    document.getElementById('btn-death-save-reset')?.addEventListener('click', () => this._resetDeathSaves());
    this._drawDeathState();
  },

  _deathSaveCount(prefix) {
    return [0, 1, 2].filter(n => this.lv(`${prefix}${n}`, false)).length;
  },

  // Sets how many successes ('ds') or failures ('df') are marked, always from the first.
  // The third success says the character is stable, the third failure that they have died;
  // { quiet: true } sets the marks without saying so (an Undo putting them back).
  _setDeathSaves(prefix, count, { quiet = false, cause = 'saves', undo = null } = {}) {
    const before = this._deathSaveCount(prefix);
    for (let n = 0; n < 3; n++) {
      const on = n < count;
      this.sv(`${prefix}${n}`, on);
      document.querySelector(`.death-icon[data-save="${prefix}${n}"]`)?.classList.toggle('filled', on);
    }
    // No longer stable (woken, healed, hit, reset): the hours until waking go too.
    if (prefix === 'ds' && count < 3 && this.lv('stableWakeHours', null)) this.sv('stableWakeHours', null);
    this._drawDeathState();
    if (quiet || count < 3 || before >= 3) return;
    if (prefix === 'ds') this._openStableModal();
    else this._openDeathModal({ cause, undo: undo || (() => this._setDeathSaves('df', before, { quiet: true })) });
  },

  // Regaining any hit points (or a long rest) sets both counts back to zero.
  _clearDeathSaves() {
    document.getElementById('stable-modal')?.remove();
    document.getElementById('death-modal')?.remove();
    if (!this._deathSaveCount('ds') && !this._deathSaveCount('df')) return;
    this._setDeathSaves('ds', 0);
    this._setDeathSaves('df', 0);
  },

  // Three failures, or damage that killed outright.
  _isDead() { return this._deathSaveCount('df') >= 3; },

  // The dead can't be healed, rest, spend hit dice or gain temporary hit points: only magic brings them
  // back (the death pop-up's "Brought back"). Says so, with a way to that pop-up; true if it refused.
  _refuseIfDead(what) {
    if (!this._isDead()) return false;
    this._showHpToast(`${what} can't help the dead. Only magic like Revivify brings them back.`, 'info', { label: 'Ways back', run: () => this._openDeathModal() });
    return true;
  },

  // The gem between successes and failures: both back to zero, with a way to undo it.
  _resetDeathSaves() {
    const s = this._deathSaveCount('ds'), f = this._deathSaveCount('df');
    const gem = document.getElementById('btn-death-save-reset');
    if (!s && !f) {
      gem?.classList.remove('is-nudged'); void gem?.offsetWidth; gem?.classList.add('is-nudged');
      return;
    }
    const hours = this.lv('stableWakeHours', null);
    this._clearDeathSaves();
    gem?.classList.remove('is-spun'); void gem?.offsetWidth; gem?.classList.add('is-spun');
    this._showHpToast(`Death saves reset (were ${s} success${s === 1 ? '' : 'es'}, ${f} failure${f === 1 ? '' : 's'})`, 'info', {
      label: 'Undo',
      run: () => {
        this._setDeathSaves('ds', s, { quiet: true });
        this._setDeathSaves('df', f, { quiet: true });
        if (hours) { this.sv('stableWakeHours', hours); this._drawDeathState(); }
      },
    });
  },

  // What the death saves mean right now, shown on the track, the roll plaque, the gem and the health bar:
  // dying (0 hit points), stable (three successes), dead (three failures), or nothing to roll yet.
  _drawDeathState() {
    const s = this._deathSaveCount('ds'), f = this._deathSaveCount('df');
    const hp = parseInt(this.lv('hpCurrent', 0)) || 0;
    const dead = f >= 3, stable = !dead && s >= 3;
    const box = document.querySelector('.ds-box'), hpBox = document.querySelector('.hp-box');
    [box, hpBox].forEach(el => { el?.classList.toggle('is-dead', dead); el?.classList.toggle('is-stable', stable); });
    box?.classList.toggle('is-alive', hp > 0 && !dead);
    // Once the saves resolve, the plaque names the next step, even after its pop-up was closed:
    // Wake up when stable, Revive when dead. It opens that pop-up again.
    const roll = document.getElementById('btn-death-save-roll');
    if (roll) {
      const idle = hp > 0 && !dead && !stable;
      roll.setAttribute('aria-disabled', idle ? 'true' : 'false');
      const hours = stable ? parseInt(this.lv('stableWakeHours', 0)) || 0 : 0;
      roll.textContent = dead ? 'Revive' : stable ? (hours ? 'Wake up now' : 'Wake up') : 'Death Saves';
      roll.title = dead ? 'Dead. Revive: what can bring you back, with 1 hit point'
        : hours ? `Stable and unconscious. You wake with 1 hit point in ${hours} hour${hours === 1 ? '' : 's'}; wake up now when they have passed`
        : stable ? 'Stable. Wake up with 1 hit point, now or after 1d4 hours'
        : idle ? 'Death saves are rolled only at 0 hit points'
        : 'Roll a death saving throw (DC 10)';
      // Beside the plaque, how long until waking.
      const wake = document.getElementById('ds-wake-in');
      if (wake) {
        // Short, beside the hourglass, so the track keeps its room; the full sentence is its title.
        wake.hidden = !hours;
        wake.textContent = hours ? `${hours} h` : '';
        wake.title = hours ? `Unconscious: you regain 1 hit point and wake up in ${hours} hour${hours === 1 ? '' : 's'}` : '';
        if (hours) wake.setAttribute('aria-label', wake.title); else wake.removeAttribute('aria-label');
      }
    }
    const gem = document.getElementById('btn-death-save-reset');
    if (gem) {
      gem.setAttribute('aria-disabled', s || f ? 'false' : 'true');
      gem.title = s || f ? 'Reset death saves' : 'No death saves to reset';
    }
  },

  // Three failures, or damage that kills outright: the character dies. Says what can bring them back,
  // with a way to take back what killed them (a mis-click, a wrong number).
  _openDeathModal({ cause = 'saves', undo = null } = {}) {
    // Opened again later (from the roll plaque), Undo takes back the last failure.
    undo = undo || (cause === 'saves' ? () => this._setDeathSaves('df', 2, { quiet: true }) : null);
    document.getElementById('death-modal')?.remove();
    document.getElementById('stable-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'death-modal';
    modal.className = 'levelup-backdrop death-backdrop';
    modal.style.display = 'flex';
    const lead = cause === 'massive' ? 'The blow kills you outright.' : 'Three failures: you have died.';
    const why = cause === 'massive'
      ? 'The damage left over after reaching 0 hit points was at least your hit point maximum. That is instant death, with no death saves.'
      : 'Your character is dead. Only magic can bring them back now:';
    modal.innerHTML = `
      <div class="levelup-modal death-modal" role="dialog" aria-modal="true" aria-labelledby="death-title" style="max-width:460px;height:auto">
        <div class="levelup-header">
          <h2 class="levelup-title" id="death-title">Dead</h2>
          <button class="levelup-close" data-act="close" aria-label="Close">&times;</button>
        </div>
        <div class="levelup-body">
          <div class="death-emblem" aria-hidden="true"></div>
          <p class="stable-lead">${lead}</p>
          <p class="stable-text">${why}</p>
          <ul class="death-ways">
            <li><strong>Revivify</strong> (3rd level) within 1 minute: back with 1 hit point.</li>
            <li><strong>Raise Dead</strong> or <strong>Reincarnate</strong> (5th level) within 10 days.</li>
            <li><strong>Resurrection</strong> (7th level) within 100 years; <strong>True Resurrection</strong> (9th level) within 200.</li>
            <li><strong>Wish</strong>, or a divine intervention.</li>
          </ul>
        </div>
        <div class="levelup-footer">
          ${undo ? '<button class="btn levelup-btn-cancel" data-act="undo">Undo</button>' : ''}
          <button class="btn levelup-btn-cancel" data-act="close">Close</button>
          <button class="btn levelup-btn-confirm" data-act="revive">Brought back (1 HP)</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.addEventListener('click', e => {
      if (e.target === modal) { close(); return; }
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'close') close();
      else if (act === 'undo') { close(); undo(); }
      else if (act === 'revive') {
        close();
        this._setCurrentHp(1);
        this._showHpToast('Back from the dead, with 1 hit point', 'heal');
      }
    });
    modal.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    modal.querySelector('[data-act="close"]').focus();
  },

  _setCurrentHp(n) {
    this.sv('hpCurrent', n);
    const el = this.$('hpCurrent');
    if (el) { el.value = n; el.dispatchEvent(new Event('change')); }
  },

  // Three successes: stable, but unconscious at 0 hit points until 1d4 hours pass.
  _openStableModal() {
    document.getElementById('stable-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'stable-modal';
    modal.className = 'levelup-backdrop stable-backdrop';
    modal.style.display = 'flex';
    modal.innerHTML = `
      <div class="levelup-modal stable-modal" role="dialog" aria-modal="true" aria-labelledby="stable-title" style="max-width:440px;height:auto">
        <div class="levelup-header">
          <h2 class="levelup-title" id="stable-title">Stable</h2>
          <button class="levelup-close" data-act="close" aria-label="Close">&times;</button>
        </div>
        <div class="levelup-body">
          <div class="stable-emblem" aria-hidden="true"></div>
          <p class="stable-lead">Three successes: you stop dying.</p>
          <p class="stable-text">You're stable, but still unconscious at 0 hit points. Unless someone heals you first, you regain 1 hit point and wake up after <strong>1d4 hours</strong>.</p>
          <p class="stable-result" id="stable-result" hidden></p>
        </div>
        <div class="levelup-footer">
          <button class="btn levelup-btn-cancel" data-act="close">Later</button>
          <button class="btn levelup-btn-confirm" data-act="roll">Roll 1d4 hours</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    const close = () => modal.remove();
    // The hours rolled are kept, so closing this to look at the sheet doesn't lose them: the plaque
    // says how long is left, and opening this again shows them instead of rolling anew.
    const showHours = hours => {
      if (this.lv('stableWakeHours', null) !== hours) { this.sv('stableWakeHours', hours); this._drawDeathState(); }
      const out = modal.querySelector('#stable-result');
      out.hidden = false;
      out.innerHTML = `You wake up in <strong>${hours} hour${hours === 1 ? '' : 's'}</strong>, with 1 hit point.`;
      const btn = modal.querySelector('.levelup-btn-confirm');
      btn.dataset.act = 'wake';
      btn.textContent = 'Wake up now (1 HP)';
      modal.querySelector('.levelup-btn-cancel').textContent = 'Close';
    };
    const known = parseInt(this.lv('stableWakeHours', 0)) || 0;
    if (known) showHours(known);
    modal.addEventListener('click', e => {
      if (e.target === modal) { close(); return; }
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'close') close();
      else if (act === 'roll') {
        if (Dice.manual) Dice.askNumber({ title: 'Hours until you wake', text: 'Roll 1d4: that many hours pass before you regain 1 hit point.', max: 4 }, showHours);
        else {
          const result = Dice.rollExpression('1d4');
          Dice.showResult('Hours until you wake', result);
          showHours(result.total);
        }
      } else if (act === 'wake') {
        close();
        this._setCurrentHp(1);
        this._showHpToast('You wake up with 1 hit point', 'heal');
      }
    });
    modal.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    modal.querySelector('.levelup-btn-confirm').focus();
  },

  _rollDeathSave() {
    // Dead: nothing to roll, only what can bring them back.
    if (this._deathSaveCount('df') >= 3) { this._openDeathModal(); return; }
    // Already stable: there's nothing to roll, but the way back is a roll of its own.
    if (this._deathSaveCount('ds') >= 3) { this._openStableModal(); return; }
    // Death saves are only made at 0 hit points.
    if ((parseInt(this.lv('hpCurrent', 0)) || 0) > 0) {
      const roll = document.getElementById('btn-death-save-roll');
      roll?.classList.remove('is-nudged'); void roll?.offsetWidth; roll?.classList.add('is-nudged');
      this._showHpToast('Death saves are only rolled at 0 hit points.', 'info');
      return;
    }
    if (Dice.manual) {
      Dice.showManual('Death Save', 'd20', { note: '10 or higher is a success. A 1 counts as two failures, and a 20 brings you back with 1 hit point. Mark it on the death saves.' });
      return;
    }
    const result = Dice.rollD20(0);
    const roll = result.total;
    let label = 'Death Save';
    if (roll === 20) {
      // A natural 20: you regain 1 hit point, which also clears the death saves.
      Dice.showResult('Death Save — NAT 20! You regain 1 hit point', result);
      this._setCurrentHp(1);
      return;
    } else if (roll === 1) {
      label = 'Death Save — NAT 1! Two Failures';
      this._markNextDeathSave('fail');
      this._markNextDeathSave('fail');
    } else if (roll >= 10) {
      label = 'Death Save — Success';
      this._markNextDeathSave('success');
    } else {
      label = 'Death Save — Failure';
      this._markNextDeathSave('fail');
    }
    Dice.showResult(label, result);
  },

  _markNextDeathSave(type) {
    const prefix = type === 'success' ? 'ds' : 'df';
    this._setDeathSaves(prefix, Math.min(3, this._deathSaveCount(prefix) + 1));
  },

  /* ---- HP RECALCULATION ---- */
  _initHpRecalc() {
    const btn = document.getElementById('btn-hp-recalc');
    if (btn) btn.addEventListener('click', () => this._openHpRecalcModal());
  },

  // The hit points this character has under each way they can grow: level 1 takes the whole hit
  // die, each later level its own class's die, and feats and items add theirs.
  _hpTotals() {
    const className = this.lv('charClass', '');
    const hitDieFaces = (className ? getClassInfo(className) : null)?.hitDieFaces || 8;
    const conMod = this.getEffectiveMod('con');
    const bonus = this._hpBonuses();
    const primaryLevel = Math.max(1, parseInt(this.lv('charLevel', 1)) || 1);
    const multiclasses = (typeof Multiclass !== 'undefined') ? Multiclass.getMulticlasses() : [];
    const segments = [{ faces: hitDieFaces, levels: primaryLevel, name: className }];
    multiclasses.forEach(mc => {
      const info = getClassInfo(mc.className);
      segments.push({ faces: info?.hitDieFaces || 8, levels: Math.max(1, parseInt(mc.level) || 1), name: mc.className });
    });
    const level1Hp = Math.max(1, hitDieFaces + conMod);
    const per = {
      fixed: fc => Math.max(1, Math.floor(fc / 2) + 1 + conMod),
      avg:   fc => Math.max(1, Math.floor(fc / 2 + 0.5) + conMod),
      max:   fc => Math.max(1, fc + conMod),
    };
    const total = way => segments.reduce((sum, seg, i) => sum + (i ? seg.levels : seg.levels - 1) * per[way](seg.faces), level1Hp) + bonus;
    return {
      className, hitDieFaces, conMod, bonus, segments, level1Hp, per,
      level: segments.reduce((sum, seg) => sum + seg.levels, 0), isMulti: segments.length > 1,
      fixed: total('fixed'), avg: total('avg'), max: total('max'),
    };
  },

  // How hit points grow: the way picked in Maximum HP's settings. Before one is picked, the way
  // the maximum already matches (the fixed value first, as a new character's always does), or
  // else the Player's Handbook's fixed value.
  hpMethod() {
    const stored = this.lv('hpMethod', null);
    if (['fixed', 'avg', 'max', 'roll', 'manual'].includes(stored)) return stored;
    const t = this._hpTotals();
    const max = parseInt(this.lv('hpMax', 0)) || 0;
    return ['fixed', 'avg', 'max'].find(w => t[w] === max) || 'fixed';
  },

  // Maximum HP's settings: how hit points grow each level (the level-up window follows this), and
  // the maximum worked out again from it. onSave runs after a change is kept (the level-up window
  // redraws its hit point line).
  _openHpRecalcModal({ onSave } = {}) {
    const t = this._hpTotals();
    const { className, hitDieFaces, conMod, bonus, segments, isMulti, level, level1Hp, per } = t;
    const conStr = conMod >= 0 ? `+${conMod}` : `−${Math.abs(conMod)}`;
    const currentMax = parseInt(this.lv('hpMax', 0)) || 0;
    const total = way => t[way];
    const perText = way => isMulti
      ? segments.map(seg => `${per[way](seg.faces)} as ${seg.name || 'd' + seg.faces}`).join(', ')
      : `${per[way](hitDieFaces)}`;
    const dieText = isMulti ? segments.map(seg => `d${seg.faces}`).join(' / ') : `d${hitDieFaces}`;

    const ways = [
      { key: 'fixed', name: 'Fixed value', what: `${perText('fixed')} a level: half the die + 1, and Constitution. The Player's Handbook's choice.`, hp: total('fixed') },
      { key: 'avg', name: 'Half the die', what: `${perText('avg')} a level: half the die, and Constitution.`, hp: total('avg') },
      { key: 'max', name: 'Maximum', what: `${perText('max')} a level: the whole die, and Constitution. A house rule some tables use.`, hp: total('max') },
      { key: 'roll', name: 'Roll', what: `Roll the ${dieText}${conMod ? ' ' + conStr : ''} for each new level when you level up. What you have now stays.`, hp: currentMax },
      { key: 'manual', name: 'Manual', what: 'You set it yourself; level-ups leave it alone.', hp: currentMax },
    ];
    const savedMethod = this.hpMethod();
    const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    document.getElementById('hp-recalc-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'hp-recalc-modal';
    modal.className = 'levelup-backdrop';
    modal.style.display = 'flex';
    modal.innerHTML = `
      <div class="levelup-modal hp-set-modal" role="dialog" aria-modal="true" aria-labelledby="hp-set-title">
        <div class="levelup-title-bar">
          <span class="levelup-title-label" id="hp-set-title">Maximum HP</span>
          <span class="levelup-total-level">Level ${level} ${esc(isMulti ? 'multiclass' : className || 'character')} · ${dieText} hit die · Con ${conStr}</span>
          <button type="button" class="levelup-close" id="hp-recalc-close" title="Close" aria-label="Close">&times;</button>
        </div>
        <div class="levelup-body">
          <div class="lu-section-title">How hit points grow</div>
          <p class="hp-set-note">Level 1 always takes the whole hit die: <b>${level1Hp}</b>. Each level after it adds the way you pick here, and level-ups use it too.${bonus ? ` Feats and items add <b>${bonus > 0 ? '+' : ''}${bonus}</b>.` : ''}</p>
          <div class="lu-hp-method-options hp-set-ways" role="radiogroup" aria-labelledby="hp-set-title">
            ${ways.map(w => `<label class="lu-asi-choice hp-way${w.key === savedMethod ? ' selected' : ''}" data-way="${w.key}" data-hp-val="${w.hp}">
              <input type="radio" name="hp-recalc-method" value="${w.key}"${w.key === savedMethod ? ' checked' : ''}>
              <span class="lu-asi-label"><strong>${w.name}</strong><span class="hp-way-what">${w.what}</span></span>
              ${w.key === 'manual'
                ? `<input type="number" id="hp-recalc-manual" class="hp-way-input" min="1" max="999" value="${currentMax}" aria-label="Maximum HP"${savedMethod !== 'manual' ? ' disabled' : ''}>`
                : `<b class="hp-way-total">${w.hp}</b>`}
            </label>`).join('')}
          </div>
          <div class="lu-hp-gain hp-set-result" aria-live="polite">Max HP <b class="hp-set-from">${currentMax}</b><span class="hp-set-arrow" aria-hidden="true">→</span><strong id="hp-recalc-new">${currentMax}</strong></div>
        </div>
        <div class="levelup-footer">
          <button type="button" class="btn levelup-btn-cancel" id="hp-recalc-cancel">Cancel</button>
          <button type="button" class="btn levelup-btn-confirm" id="hp-recalc-confirm">Save</button>
        </div>
      </div>`;
    document.body.appendChild(modal);

    const newTotalEl = modal.querySelector('#hp-recalc-new');
    const manualInput = modal.querySelector('#hp-recalc-manual');
    const resultEl = modal.querySelector('.hp-set-result');
    const chosen = () => modal.querySelector('input[name="hp-recalc-method"]:checked');
    const valueOf = radio => radio.value === 'manual'
      ? Math.max(1, Math.min(999, parseInt(manualInput.value) || currentMax || 1))
      : parseInt(radio.closest('label').dataset.hpVal) || currentMax;
    const updatePreview = () => {
      const radio = chosen();
      if (!radio) return;
      const v = valueOf(radio);
      newTotalEl.textContent = v;
      resultEl.classList.toggle('is-same', v === currentMax);
      resultEl.classList.toggle('is-down', v < currentMax);
    };
    modal.querySelectorAll('input[name="hp-recalc-method"]').forEach(radio => {
      radio.addEventListener('change', () => {
        modal.querySelectorAll('.hp-way').forEach(el => el.classList.toggle('selected', el.contains(radio)));
        manualInput.disabled = radio.value !== 'manual';
        if (radio.value === 'manual') manualInput.focus();
        updatePreview();
      });
    });
    manualInput.addEventListener('input', updatePreview);
    updatePreview();

    const close = () => { modal.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    modal.querySelector('#hp-recalc-close').addEventListener('click', close);
    modal.querySelector('#hp-recalc-cancel').addEventListener('click', close);
    modal.addEventListener('click', e => { if (e.target === modal) close(); });

    modal.querySelector('#hp-recalc-confirm').addEventListener('click', () => {
      const radio = chosen();
      if (!radio) return;
      const newMax = valueOf(radio);
      this.sv('hpMethod', radio.value);
      if (newMax !== currentMax) {
        const hpMaxEl = document.getElementById('hpMax');
        if (hpMaxEl) hpMaxEl.value = newMax;
        this.sv('hpMax', newMax);
        // Current hit points never sit above the maximum.
        const curHp = parseInt(this.lv('hpCurrent', 0)) || 0;
        if (curHp > newMax) {
          const hpCurEl = document.getElementById('hpCurrent');
          if (hpCurEl) hpCurEl.value = newMax;
          this.sv('hpCurrent', newMax);
        }
        this._refreshHpBar?.();
      }
      close();
      onSave?.();
    });
    (chosen() || modal.querySelector('input[name="hp-recalc-method"]')).focus();
  },

  /* ---- HIT DICE ---- */
  getHitDice() {
    try { return JSON.parse(this.lv('hitDice', '[]')) || []; }
    catch { return []; }
  },
  saveHitDice(arr) { this.sv('hitDice', JSON.stringify(arr)); },

  // A long rest gives back spent Hit Dice up to half the character's total number of them, at least
  // one (PHB p.186): all kinds together, not half of each. The biggest come back first.
  _regainHitDice(dice) {
    let left = Math.max(1, Math.floor(dice.reduce((n, hd) => n + (parseInt(hd.total) || 0), 0) / 2));
    [...dice].sort((a, b) => (parseInt(b.die) || 0) - (parseInt(a.die) || 0)).forEach(hd => {
      const back = Math.min(parseInt(hd.used) || 0, left);
      hd.used = (parseInt(hd.used) || 0) - back;
      left -= back;
    });
    return dice;
  },

  // Retroactively apply any missing subclass spell grants for existing characters.
  // Safe to call multiple times — _applySubclassGrants skips spells already in charSpells.
  migrateSubclassGrants() {
    if (typeof LevelUp === 'undefined') return;
    const className  = (this.lv('charClass',    '') || '').trim();
    const subclass   = (this.lv('charSubclass', '') || '').trim();
    if (!className) return;
    this._characterClasses(className, parseInt(this.lv('charLevel', '1')) || 1).forEach(c => {
      if (c.subclassName) LevelUp._applySubclassGrants(c.subclassName, c.className, c.level);
    });
    // Always prepared means prepared: an oath spell (or a feat's, or a race's) saved unticked is ticked
    // again. Its tick box can't be cleared any more, but sheets saved before that could have one.
    const spells = this.lv('charSpells', []) || [];
    const unticked = spells.filter(s => s.alwaysPrepared && !s.prepared);
    if (unticked.length) { unticked.forEach(s => { s.prepared = true; }); this.sv('charSpells', spells); }
    // A subclass that casts gives a class without its own casting a spellcasting ability.
    const caster = typeof getClassInfoFor === 'function' ? getClassInfoFor(className, subclass) : null;
    if (caster?.spellcastingAbility && !this.lv('spellcastingAbility', '')) {
      this.sv('spellcastingAbility', caster.spellcastingAbility);
    }
    this._syncOptionSpells();
    this._renderChosenOptions();
    this._promptSubclassChoices();
  },

  // ---- SUBCLASS CHOICES ----
  // Decisions a content pack leaves to the player, offered one at a time. "Later" leaves
  // the rest until the sheet next opens.
  _promptSubclassChoices() {
    if (typeof ContentPacks === 'undefined' || document.getElementById('subclass-choice-modal')) return;
    // Don't stack on top of the lineage prompt.
    if (document.getElementById('subrace-modal')) {
      setTimeout(() => this._promptSubclassChoices(), 500);
      return;
    }
    const data = CharStore.activeData;
    const next = ContentPacks.pendingChoices(data, this._characterClasses()).find(p => !this._deferredChoices?.has(p.key));
    if (next) { this._showSubclassChoice(next); return; }
    // A class feature's choices: Favored Enemy's languages, Canny's skill and languages.
    const fromClass = typeof ClassFeatures !== 'undefined' ? ClassFeatures.pendingChoices().find(p => !this._deferredChoices?.has(p.key)) : null;
    if (fromClass) { this._showSubclassChoice(fromClass); return; }
    const pick = this._pendingOptionalPick();
    if (pick) { this._showOptionalPick(pick); return; }
    const spellPick = this._pendingOptionSpellPick();
    if (spellPick) this._showSubclassChoice(spellPick);
  },

  // Options held: picks, plus Fighting Styles, which are stored as feats.
  _heldOptions() {
    const picks = Object.values(this.lv('optionalPicks', {}) || {}).flat();
    const feats = (this.lv('feats', []) || []).map(f => this._featName(f));
    return DndData.optionalFeatures.filter(o => picks.includes(o.name)
      || (o.featureType?.some(t => t.startsWith('FS')) && feats.includes(o.name)));
  },

  // Spells an optional class feature teaches (Primal Awareness) arrive with the class levels
  // that grant them, and leave with them. An option from levels no longer held goes too.
  _syncFeatureSpells() {
    const classes = this._characterClasses();
    const details = DndData.classDetails || {};
    if (!classes.length || !DndData.spells?.length || classes.some(c => !details[c.className])) return;
    const isOption = (d, name) => d.features?.some(f => f.isClassFeatureVariant && f.name === name);
    const held = (this.lv('optionalFeatures', []) || []).filter(name =>
      classes.some(c => details[c.className].features.some(f => f.isClassFeatureVariant && f.name === name && (f.level || 1) <= c.level))
      || !Object.values(details).some(d => isOption(d, name)));
    if (held.length !== (this.lv('optionalFeatures', []) || []).length) this.sv('optionalFeatures', held);

    const wanted = new Map();
    classes.forEach(c => getFeatureSpellTables(c.className).forEach(table => {
      if (!held.includes(table.feature)) return;
      table.spells.filter(s => s.level <= c.level).forEach(s => wanted.set(s.name.toLowerCase(), { ...s, feature: table.feature }));
    }));
    const spells = this.lv('charSpells', []) || [];
    const list = spells.filter(s => !s.featureSource || wanted.has(s.name.toLowerCase()));
    wanted.forEach(s => {
      if (list.some(x => x.name.toLowerCase() === s.name.toLowerCase())) return;
      list.push({ name: s.name, level: s.spellLevel, prepared: true, alwaysPrepared: true, featureSource: s.feature });
    });
    const changed = list.length !== spells.length || list.some((s, i) => s !== spells[i]);
    if (!changed) return;
    this.sv('charSpells', list);
    this.restoreSpells();
  },

  // Spells an option lets you cast go on the sheet, and leave again with the option.
  _syncOptionSpells() {
    const held = this._heldOptions();
    const wanted = new Map(held.flatMap(o => getOptionGrants(o).spells.map(([name, level]) => [name, { level, source: o.name }])));
    const spells = this.lv('charSpells', []) || [];
    const kept = spells.filter(s => !s.optionSource || wanted.get(s.name)?.source === s.optionSource
      || held.some(o => o.name === s.optionSource));
    wanted.forEach(({ level, source }, name) => {
      if (kept.some(s => s.name === name)) return;
      const [entry] = ContentPacks.spells([[name, level]]);
      kept.push({ ...entry, optionSource: source });
    });
    if (kept.length !== spells.length) {
      this.sv('charSpells', kept);
      if (typeof this.renderSpells === 'function') this.renderSpells();
    }
  },

  // Options that ask for spells of your choice (Pact of the Tome, Blessed Warrior, ...).
  _pendingOptionSpellPick() {
    const saved = this.lv('subclassChoices', {}) || {};
    for (const option of this._heldOptions()) {
      const picks = getOptionGrants(option).picks;
      for (let i = 0; i < picks.length; i++) {
        const key = `option:${option.name}:${i}`;
        if (saved[key] !== undefined || this._deferredChoices?.has(key)) continue;
        const c = picks[i];
        const kind = c.spellLevels[0] === 0 ? 'cantrip' : `level ${c.spellLevels[0]} spell`;
        return {
          key,
          pack: { name: option.name },
          choice: { ...c, id: key, label: `Choose ${c.count} ${c.ritual ? 'ritual ' : ''}${kind}${c.count > 1 ? 's' : ''}${c.class ? ` from the ${c.class} list` : ''}.` },
        };
      }
    }
    return null;
  },

  // ---- OPTIONAL CLASS FEATURES ----
  // Invocations, Pact Boons, Maneuvers, Arcane Shots, Runes, Disciplines and Infusions.
  _pendingOptionalPick() {
    if (typeof getOptionalFeaturePicks !== 'function') return null;
    const saved = this.lv('optionalPicks', {}) || {};
    // A Pact Boon comes first: it decides which Invocations are open.
    const ordered = getOptionalFeaturePicks(this._characterClasses()).sort((a, b) => (b.name === 'Pact Boon') - (a.name === 'Pact Boon'));
    for (const pick of ordered) {
      if (this._deferredChoices?.has(pick.key)) continue;
      const required = Object.entries(pick.required || {})
        .filter(([at]) => pick.level >= parseInt(at))
        .flatMap(([, names]) => names.map(n => n.split('|')[0]));
      const chosen = saved[pick.key] || [];
      const missing = required.filter(n => !chosen.includes(n));
      if (missing.length) {
        this.sv('optionalPicks', { ...saved, [pick.key]: [...chosen, ...missing] });
        return this._pendingOptionalPick();
      }
      if (chosen.length < pick.count) return { ...pick, chosen };
    }
    return null;
  },

  // A choice the sheet still needs, in the level-up window's frame, with its cards: no more than the
  // number can be chosen, and Confirm waits for them. "Later" leaves it until the sheet next opens.
  // A level-up asks for these itself; this is for one left from before, or changed on the Features tab.
  _showPickModal({ title, sub, hint, items, need, multi, onDone, onLater }) {
    document.getElementById('subclass-choice-modal')?.remove();
    const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    let picked = [];
    const modal = document.createElement('div');
    modal.id = 'subclass-choice-modal';
    modal.className = 'levelup-backdrop';
    modal.style.display = 'flex';
    modal.innerHTML = `
      <div class="levelup-modal pick-modal" role="dialog" aria-modal="true" aria-labelledby="pick-modal-title">
        <div class="levelup-title-bar">
          <span class="levelup-title-label" id="pick-modal-title">${esc(title)}</span>
          <span class="levelup-total-level">${esc(sub)}</span>
        </div>
        <div class="levelup-body">
          <div class="lu-section lu-choice-section">
            <div class="lu-choice-hint">${esc(hint)}</div>
            <div class="pick-modal-cards"></div>
            ${multi ? '<div class="lu-points-left pick-modal-count"></div>' : ''}
          </div>
        </div>
        <div class="levelup-footer">
          <button type="button" class="btn levelup-btn-cancel" id="subclass-choice-later">Later</button>
          <button type="button" class="btn levelup-btn-confirm" id="subclass-choice-confirm">Confirm</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    const cards = modal.querySelector('.pick-modal-cards');
    const confirm = modal.querySelector('#subclass-choice-confirm');
    const draw = () => {
      cards.innerHTML = LevelUp._optionCardsHtml(items, { picked, need, multi, label: title });
      const count = modal.querySelector('.pick-modal-count');
      if (count) count.textContent = `${picked.length} of ${need} chosen`;
      confirm.disabled = picked.length !== need;
      confirm.title = picked.length === need ? '' : `Choose ${need - picked.length} more`;
    };
    cards.addEventListener('click', e => {
      const card = e.target.closest('.lu-opt-card');
      if (!card || card.classList.contains('is-closed')) return;
      picked = LevelUp._toggleOption(picked, card.dataset.opt, need, multi);
      draw();
    });
    modal.querySelector('#subclass-choice-later').addEventListener('click', () => { modal.remove(); onLater(); });
    confirm.addEventListener('click', () => {
      if (picked.length !== need) return;
      modal.remove();
      onDone(picked);
    });
    draw();
  },

  _showOptionalPick(pick) {
    const knownSpells = (this.lv('charSpells', []) || []).map(s => s.name);
    const items = getOptionalFeaturesFor(pick)
      .filter(o => !pick.chosen.includes(o.name))
      .map(o => {
        const { unmet, notes } = getOptionPrerequisites(o, pick, this.lv('optionalPicks', {}), knownSpells);
        return { value: o.name, label: o.name, src: o.source, desc: entriesToText(o.entries), unmet, notes };
      })
      // What you can take comes first; what you can't stays visible, with the reason.
      .sort((a, b) => (a.unmet.length > 0) - (b.unmet.length > 0) || a.label.localeCompare(b.label));
    const later = () => { (this._deferredChoices ??= new Set()).add(pick.key); this._promptSubclassChoices(); };
    // Never more than can be taken: with none open yet (a level or a Pact Boon to come), it waits.
    const need = Math.min(pick.count - pick.chosen.length, items.filter(i => !i.unmet.length).length);
    if (need <= 0) { later(); return; }
    this._showPickModal({
      title: pick.name,
      sub: `${pick.className} level ${pick.level}`,
      hint: `Choose ${need}${pick.chosen.length ? ` more (you have ${pick.chosen.length})` : ''}.`,
      items, need, multi: true,
      onLater: later,
      onDone: picked => {
        this.sv('optionalPicks', { ...this.lv('optionalPicks', {}), [pick.key]: [...pick.chosen, ...picked] });
        ClassResources.reconcileResources(CharStore.activeData);
        this.sv('resources', CharStore.activeData.resources);
        this.renderResources();
        this._syncOptionSpells();
        this._renderChosenOptions();
        this._promptSubclassChoices();
      },
    });
  },

  // Features tab: what's been picked, with a way to change it.
  _renderChosenOptions() {
    const box = this.$('full-options-box');
    const list = this.$('full-options-list');
    if (!box || !list || typeof getOptionalFeaturePicks !== 'function') return;
    const saved = this.lv('optionalPicks', {}) || {};
    const picks = getOptionalFeaturePicks(this._characterClasses());
    box.style.display = picks.length ? '' : 'none';
    list.innerHTML = '';
    picks.forEach(pick => {
      const group = document.createElement('div');
      group.className = 'chosen-options-group';
      const chosen = saved[pick.key] || [];
      const knownSpells = (this.lv('charSpells', []) || []).map(s => s.name);
      const rows = chosen.map(name => {
        const o = DndData.optionalFeatures.find(x => x.name === name);
        const lapsed = o ? getOptionPrerequisites(o, pick, saved, knownSpells).unmet : [];
        return `<p><strong>${name}.</strong> ${lapsed.length ? `<span class="option-reason">${lapsed.join('. ')}.</span> ` : ''}${o ? entriesToText(o.entries) : ''}</p>`;
      }).join('');
      group.innerHTML = `
        <div class="chosen-options-title">${pick.name} (${chosen.length}/${pick.count})
          <button type="button" class="btn btn-sm" data-change="${pick.key}">Change</button></div>${rows}`;
      group.querySelector('[data-change]').addEventListener('click', () => {
        this._deferredChoices?.delete(pick.key);
        const next = { ...(this.lv('optionalPicks', {}) || {}) };
        delete next[pick.key];
        this.sv('optionalPicks', next);
        ClassResources.reconcileResources(CharStore.activeData);
        this.sv('resources', CharStore.activeData.resources);
        this.renderResources();
        this._syncOptionSpells();
        this._renderChosenOptions();
        this._promptSubclassChoices();
      });
      list.appendChild(group);
    });
  },

  // Languages to choose from: those not known yet, any a choice suggests first (Draconic), then the
  // standard ones and the exotic. A choice that allows it starts with None (an enemy that doesn't speak).
  _languageChoiceItems(choice) {
    const known = new Set(this.getProficiencies().langs.map(l => l.name.toLowerCase()));
    const suggest = (choice.suggest || []).map(s => s.toLowerCase());
    const order = { standard: 0, exotic: 1 };
    const list = Object.values(this.LANGUAGES).filter(l => l.kind !== 'secret' && !known.has(l.name.toLowerCase()))
      .sort((a, b) => (suggest.includes(b.name.toLowerCase()) - suggest.includes(a.name.toLowerCase()))
        || (order[a.kind] - order[b.kind]) || a.name.localeCompare(b.name))
      .map(l => ({ value: l.name, label: l.name, src: l.kind === 'exotic' ? 'Exotic' : 'Standard', desc: `Spoken by ${l.speakers.charAt(0).toLowerCase()}${l.speakers.slice(1)}.` }));
    return choice.none ? [{ value: 'None', label: 'None', desc: 'It doesn\'t speak a language.' }, ...list] : list;
  },

  // Skills you're proficient in, and not yet expert at: for a feature that doubles one (Canny).
  _skillChoiceItems() {
    return this.SKILLS.filter(s => parseInt(this.qs(`.skill-state-toggle[data-skill="${s.key}"]`)?.dataset.state || '0') === 1)
      .map(s => ({ value: s.key, label: s.label, src: this.ABILITY_NAMES[s.ability] }));
  },

  _subclassChoiceSpells(choice) {
    const pool = choice.class ? getSpellsForClass(choice.class, '') : DndData.spells;
    return pool
      .filter(s => choice.spellLevels.includes(s.level) && (!choice.school || s.school === choice.school) && (!choice.ritual || s.meta?.ritual))
      .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  },

  _showSubclassChoice({ pack, choice, key }) {
    const isOption = !!choice.options;
    const isSpells = !isOption && !choice.languages && !choice.skills;
    const items = isOption
      ? Object.keys(choice.options).map(name => ({ value: name, label: name, desc: choice.options[name].desc || (pack.className ? this._subclassFeatureSummary(pack.className, pack.name, name) : '') }))
      : choice.languages ? this._languageChoiceItems(choice)
      : choice.skills ? this._skillChoiceItems()
      : this._subclassChoiceSpells(choice).map(s => ({ value: s.name, label: s.name, src: s.level ? `Level ${s.level}` : 'Cantrip', desc: DetailBoard?.shortText ? DetailBoard.shortText(s.entries) : '' }));
    // Never more than there is to choose from. With nothing left to choose (every language known), it's done.
    const need = isOption ? 1 : Math.min(choice.count, items.length);
    if (!need) {
      this.sv('subclassChoices', { ...this.lv('subclassChoices', {}), [key]: [] });
      this._promptSubclassChoices();
      return;
    }
    const [head, ...rest] = String(choice.label).split(':');
    this._showPickModal({
      title: choice.title || (isOption ? head : pack.name),
      sub: [pack.className, pack.name].filter(Boolean).join(' · '),
      hint: isOption && !choice.title ? (rest.join(':').trim() || 'Choose one.') : choice.label,
      items, need, multi: !isOption && need > 1,
      onLater: () => {
        (this._deferredChoices ??= new Set()).add(key);
        this._promptSubclassChoices();
      },
      onDone: picked => {
        const choices = { ...this.lv('subclassChoices', {}), [key]: isOption ? picked[0] : picked };
        this.sv('subclassChoices', choices);
        if (isSpells) {
          const spells = this.lv('charSpells', []) || [];
          picked.forEach(name => {
            const spell = DndData.spells.find(s => s.name === name);
            if (spell && !spells.some(s => s.name === name)) spells.push(...ContentPacks.spells([[name, spell.level]]));
          });
          this.sv('charSpells', spells);
        }
        // A choice between features shows the one picked; what it gives (a skill, a save) counts now.
        this.displayClassFeatures(this.lv('charClass', ''));
        this.recalcAll();
        this.migrateSubclassGrants();
        if (typeof this.renderSpells === 'function') this.renderSpells();
      },
    });
  },

  migrateHitDice() {
    const existing = this.getHitDice();
    if (existing.length) return;
    const oldTotal = this.lv('hitDiceTotal', '');
    if (!oldTotal) return;
    const m = oldTotal.match(/(\d+)d(\d+)/i);
    if (!m) return;
    const total = parseInt(m[1]);
    const faces = parseInt(m[2]);
    const used = parseInt(this.lv('hitDiceUsed', '0')) || 0;
    this.saveHitDice([{ die: faces, total, used }]);
  },

  syncHitDice() {
    const className = this.lv('charClass', '');
    if (!className) { this.saveHitDice([]); this.renderHitDice(); return; }
    const info = typeof getClassInfo === 'function' ? getClassInfo(className) : null;
    if (!info || !info.hitDieFaces) return;

    // Pool hit dice by die-face across the primary class and every multiclass.
    // Classes that share a die size (e.g. two d8 classes) stack into one pool.
    const totals = {};
    const primaryLevel = Math.max(1, Math.min(20, parseInt(this.$('charLevel')?.value) || 1));
    totals[info.hitDieFaces] = (totals[info.hitDieFaces] || 0) + primaryLevel;

    const multiclasses = (typeof Multiclass !== 'undefined') ? Multiclass.getMulticlasses() : [];
    multiclasses.forEach(mc => {
      const mcInfo = typeof getClassInfo === 'function' ? getClassInfo(mc.className) : null;
      if (!mcInfo || !mcInfo.hitDieFaces) return;
      const lvl = Math.max(1, parseInt(mc.level) || 1);
      totals[mcInfo.hitDieFaces] = (totals[mcInfo.hitDieFaces] || 0) + lvl;
    });

    // Rebuild the die list, preserving spent (used) counts per die type and
    // dropping any die type no longer present in the character's classes.
    const dice = this.getHitDice();
    const result = Object.keys(totals).map(Number).sort((a, b) => a - b).map(faces => {
      const total = totals[faces];
      const existing = dice.find(hd => hd.die === faces);
      return { die: faces, total, used: existing ? Math.min(existing.used, total) : 0 };
    });
    this.saveHitDice(result);
    this.renderHitDice();
  },

  renderHitDice() {
    this._renderDsHitDie();
  },

  _renderDsHitDie() {
    const el = this.$('ds-hd-section');
    if (!el) return;
    const dice = this.getHitDice();
    if (!dice.length) {
      el.innerHTML = '<span class="rest-hd-empty">—</span>';
      return;
    }
    // Show a single pooled total (across all die types) to keep the button uncluttered.
    // The per-die breakdown remains available in the short-rest modal.
    const rem = dice.reduce((s, hd) => s + Math.max(0, hd.total - hd.used), 0);
    const total = dice.reduce((s, hd) => s + hd.total, 0);
    const low = rem === 0 ? ' depleted' : rem <= Math.ceil(total / 4) ? ' low' : '';
    el.innerHTML = `<div class="rest-hd-row${low}"><span class="rest-hd-rem">${rem}</span><span class="rest-hd-sep">/</span><span class="rest-hd-tot">${total}</span><span class="rest-hd-die">HD</span></div>`;
  },

  _rollHitDie(index, rolled) {
    if (this._refuseIfDead('Hit dice')) return;
    const dice = this.getHitDice();
    const hd = dice[index];
    if (!hd) return;
    if (hd.total - hd.used <= 0) return;
    const conScore = parseInt(this.$('con')?.value) || 10;
    const conMod = Math.floor((conScore - 10) / 2);
    if (rolled === undefined && Dice.manual) {
      Dice.askNumber({ title: `Hit Die (d${hd.die})`, text: `Roll a d${hd.die}. Your Constitution modifier (${this.fmtMod(conMod)}) is added for you.`, max: hd.die }, n => this._rollHitDie(index, n));
      return;
    }
    const roll = rolled ?? Dice.roll(hd.die);
    // Durable: the die counts as at least twice the Constitution modifier (minimum 2).
    const durable = typeof FeatRules !== 'undefined' && FeatRules.sheetEffects(this.lv('feats', [])).hitDieFloor;
    const healing = Math.max(1, (durable ? Math.max(roll, Math.max(2, 2 * conMod)) : roll) + conMod);
    const maxHP = this.hpMaxNow();
    const currentHP = parseInt(this.lv('hpCurrent', 0)) || 0;
    const newHP = Math.min(maxHP, currentHP + healing);
    this.sv('hpCurrent', newHP);
    const hpInput = this.$('hpCurrent');
    if (hpInput) hpInput.value = newHP;
    dice[index].used++;
    this.saveHitDice(dice);
    this.renderHitDice();
    Dice.showResult(`Hit Die (d${hd.die})`, { r1: roll, r2: null, used: roll, total: healing, modifier: conMod }, null, { always: true });
  },

  _initHitDice() {
    this.migrateHitDice();
    this.syncHitDice();
  },

  /* ---- SCROLL SYSTEM ---- */
  SCROLL_SCRIBE_COST: [15, 25, 50, 100, 250, 500, 1250, 2500, 5000, 12500],
  SCROLL_SCRIBE_TIME: ['1 hour', '1 day', '3 days', '1 week', '2 weeks', '4 weeks', '8 weeks', '16 weeks', '24 weeks', '48 weeks'],

  _initScrollButtons() {
    this.$('btn-learn-scroll')?.addEventListener('click', () => this._openLearnScrollModal());
    this.$('btn-cast-scroll')?.addEventListener('click', () => this._openCastScrollModal());
    this.$('spell-tab-learn-scroll')?.addEventListener('click', () => this._openLearnScrollModal());
    this.$('spell-tab-cast-scroll')?.addEventListener('click', () => this._openCastScrollModal());
    this._updateLearnScrollVisibility();
  },

  _updateLearnScrollVisibility() {
    const isWizard = (this.lv('charClass', '') || '').toLowerCase() === 'wizard';
    ['btn-learn-scroll', 'spell-tab-learn-scroll'].forEach(id => {
      const btn = this.$(id);
      if (btn) btn.style.display = isWizard ? '' : 'none';
    });
  },

  _getScrollsFromInventory() {
    const inv = this.lv('inventory', []);
    const scrolls = [];
    inv.forEach(item => {
      if ((item.typeCode || '').toUpperCase() !== 'SC') return;
      if (!item.scrollSpell) return;
      const spell = DndData.spells.find(s => s.name.toLowerCase() === item.scrollSpell.toLowerCase());
      if (!spell) return;
      scrolls.push({ item, spell, qty: item.qty || 1 });
    });
    return scrolls;
  },

  _parseScrollLevel(name) {
    // "Spell Scroll (Cantrip)" → 0
    if (/cantrip/i.test(name)) return 0;
    // "Spell Scroll (1st Level)" → 1, "Spell Scroll (2nd Level)" → 2, etc.
    const m = name.match(/(\d+)(?:st|nd|rd|th)\s*level/i);
    if (m) return parseInt(m[1]);
    return null;
  },

  _promptScrollSpellPicker(item, scrollLevel) {
    const spells = DndData.spells.filter(s => s.level === scrollLevel).sort((a, b) => a.name.localeCompare(b.name));
    if (!spells.length) {
      alert(`No spells found for level ${scrollLevel}.`);
      return;
    }

    // Build a lookup map for quick access
    const spellMap = {};
    spells.forEach(s => { spellMap[s.name] = s; });

    document.getElementById('scroll-spell-picker-backdrop')?.remove();

    const backdrop = document.createElement('div');
    backdrop.id = 'scroll-spell-picker-backdrop';
    backdrop.className = 'rest-modal-backdrop';
    backdrop.style.display = 'flex';
    backdrop.innerHTML = `
      <div class="rest-modal scroll-modal scroll-picker-modal">
        <div class="rest-modal-header">
          <h2 class="rest-modal-title">Assign Spell to Scroll</h2>
          <button class="rest-modal-close" title="Close">✕</button>
        </div>
        <div class="rest-modal-body scroll-picker-body">
          <p class="rest-modal-desc">This is a <strong>${scrollLevel === 0 ? 'Cantrip' : 'Level ' + scrollLevel}</strong> spell scroll. Choose which spell it contains:</p>
          <input type="text" class="scroll-search" id="scroll-picker-search" placeholder="Search spells..." autocomplete="off">
          <div class="scroll-picker-layout">
            <div class="scroll-picker-list" id="scroll-picker-list">
              ${spells.map(s => {
                const school = s._schoolName || '';
                const castTime = s._castTime || '';
                return `<button class="scroll-picker-item" data-spell="${s.name}">
                  <span class="scroll-picker-name">${s.name}</span>
                  <span class="scroll-picker-meta">${school}${castTime ? ' · ' + castTime : ''}</span>
                </button>`;
              }).join('')}
            </div>
            <div class="scroll-picker-preview" id="scroll-picker-preview">
              <p class="scroll-picker-preview-empty">Hover over a spell to see its details</p>
            </div>
          </div>
        </div>
        <div class="rest-modal-footer">
          <button class="btn" id="scroll-picker-cancel">Cancel</button>
        </div>
      </div>`;
    document.body.appendChild(backdrop);

    const close = () => backdrop.remove();
    backdrop.querySelector('.rest-modal-close').addEventListener('click', close);
    backdrop.querySelector('#scroll-picker-cancel').addEventListener('click', close);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

    // Preview panel
    const preview = backdrop.querySelector('#scroll-picker-preview');

    // Search filter
    const search = backdrop.querySelector('#scroll-picker-search');
    search.addEventListener('input', () => {
      const q = search.value.toLowerCase();
      backdrop.querySelectorAll('.scroll-picker-item').forEach(el => {
        el.style.display = el.dataset.spell.toLowerCase().includes(q) ? '' : 'none';
      });
    });
    search.focus();

    // Hover to show spell details + Spell selection
    backdrop.querySelectorAll('.scroll-picker-item').forEach(btn => {
      btn.addEventListener('mouseenter', () => {
        const spell = spellMap[btn.dataset.spell];
        if (spell) {
          preview.innerHTML = this._buildSpellDetailHTML(spell);
        }
      });
    });

    backdrop.querySelectorAll('.scroll-picker-item').forEach(btn => {
      btn.addEventListener('click', () => {
        item._scrollSpell = btn.dataset.spell;
        item._scrollSpellAssigned = true;
        this.addItemToInventory(item);
        close();
      });
    });
  },

  _getScribeDiscount() {
    const subclass = this.lv('charSubclass', '');
    if (subclass.toLowerCase().includes('scribes')) return 0.5;
    return 1;
  },

  _getScribeCost(spellLevel) {
    const baseCost = this.SCROLL_SCRIBE_COST[spellLevel] || 0;
    return Math.floor(baseCost * this._getScribeDiscount());
  },

  _getCoinQty(key) {
    const inv = this.lv('inventory', []);
    return inv
      .filter(i => i.isCoin && i.coinKey === key)
      .reduce((sum, i) => sum + (parseInt(i.qty) || 0), 0);
  },

  _getTotalGold() {
    const cp = this._getCoinQty('cp');
    const sp = this._getCoinQty('sp');
    const ep = this._getCoinQty('ep');
    const gp = this._getCoinQty('gp');
    const pp = this._getCoinQty('pp');
    return pp * 10 + gp + ep * 0.5 + sp * 0.1 + cp * 0.01;
  },

  _deductGold(amount) {
    let remaining = Math.round(amount * 100);
    const inv = this.lv('inventory', []);
    const values = { pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 };
    ['pp', 'gp', 'ep', 'sp', 'cp'].forEach(key => {
      const coinVal = values[key];
      // Deduct proportionally across every stack of this coin type (e.g. multiple pouches).
      const stacks = inv.filter(i => i.isCoin && i.coinKey === key);
      for (const stack of stacks) {
        if (remaining <= 0) break;
        const have = parseInt(stack.qty) || 0;
        const spend = Math.min(have, Math.floor(remaining / coinVal));
        if (spend > 0) {
          stack.qty = have - spend;
          remaining -= spend * coinVal;
        }
      }
    });
    // Drop any stacks that were fully spent so they disappear from inventory.
    const pruned = inv.filter(i => !(i.isCoin && (parseInt(i.qty) || 0) <= 0));
    this.sv('inventory', pruned);
    this.renderInventory();
  },

  _openLearnScrollModal() {
    const charClass = this.lv('charClass', '');
    if (!charClass) { alert('Select a class first.'); return; }
    if (charClass.toLowerCase() !== 'wizard') {
      alert('Only Wizards can learn spells from scrolls.');
      return;
    }

    const scrolls = this._getScrollsFromInventory();
    if (!scrolls.length) {
      this._showScrollPopup('No Scrolls', '<p class="rest-modal-empty">No spell scrolls found in your inventory.</p>');
      return;
    }

    const totalGold = this._getTotalGold();
    const discount = this._getScribeDiscount();
    const discountLabel = discount < 1 ? ` <span class="scroll-discount">(${Math.round((1 - discount) * 100)}% Order of Scribes discount)</span>` : '';
    const knownSpells = this.lv('charSpells', []).map(s => s.name.toLowerCase());

    let html = `<div class="scroll-learn-list">`;
    scrolls.forEach(({ item, spell }) => {
      const already = knownSpells.includes(spell.name.toLowerCase());
      const cost = this._getScribeCost(spell.level);
      const time = this.SCROLL_SCRIBE_TIME[spell.level] || '—';
      const canAfford = totalGold >= cost;
      const disabled = already || !canAfford;
      let reason = '';
      if (already) reason = '<span class="scroll-reason">Already known</span>';
      else if (!canAfford) reason = `<span class="scroll-reason scroll-reason-gold">Not enough gold (need ${cost} gp, have ${Math.floor(totalGold)} gp)</span>`;

      html += `
        <div class="scroll-learn-row${disabled ? ' disabled' : ''}">
          <div class="scroll-learn-info">
            <span class="scroll-learn-name">${spell.name}</span>
            <span class="scroll-learn-level">${spell.level === 0 ? 'Cantrip' : 'Level ' + spell.level}</span>
          </div>
          <div class="scroll-learn-cost">
            <span>${cost} gp</span>
            <span class="scroll-learn-time">${time}</span>
          </div>
          <div class="scroll-learn-action">
            ${reason || `<button class="btn btn-sm scroll-learn-btn" data-spell="${spell.name}" data-cost="${cost}" data-item="${item.itemId}">Learn</button>`}
          </div>
        </div>`;
    });
    html += `</div>`;
    if (discountLabel) html = `<p class="scroll-discount-note">${discountLabel}</p>` + html;

    const modal = this._showScrollPopup('Learn from Scroll', html);
    modal.querySelectorAll('.scroll-learn-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const spellName = btn.dataset.spell;
        const cost = parseInt(btn.dataset.cost);
        const itemId = btn.dataset.item;
        const spell = DndData.spells.find(s => s.name === spellName);
        if (!spell) return;

        this._deductGold(cost);
        this.addSpellToSheet(spell);

        // Remove scroll from inventory
        const inv = this.lv('inventory', []);
        const idx = inv.findIndex(i => i.itemId === itemId);
        if (idx >= 0) {
          if (inv[idx].qty > 1) inv[idx].qty--;
          else inv.splice(idx, 1);
          this.sv('inventory', inv);
          this.renderInventory();
        }

        btn.closest('.scroll-learn-row').classList.add('disabled');
        btn.replaceWith(Object.assign(document.createElement('span'), { className: 'scroll-reason', textContent: 'Learned!' }));
      });
    });
  },

  // ---- WHERE A SPELL COMES FROM ----
  // The classes that cast spells at their level: by their own Spellcasting, or a subclass's
  // (Eldritch Knight, Arcane Trickster). A Paladin or Ranger casts from 2nd level.
  _casterClasses() {
    if (typeof getClassInfoFor !== 'function') return [];
    return this._characterClasses().filter(c => getClassInfoFor(c.className, c.subclassName)?.spellcastingAbility
      && (typeof getMaxSpellLevel !== 'function' || getMaxSpellLevel(c.className, c.level, c.subclassName) > 0));
  },

  // A class's spellcasting ability. The first caster's follows the header's choice.
  _classCastingAbility(c) {
    const own = (getClassInfoFor(c.className, c.subclassName)?.spellcastingAbility || '').toLowerCase();
    if (this._casterClasses()[0]?.className !== c.className) return own;
    return (this.lv('spellcastingAbility', '') || own).toLowerCase();
  },

  // The spells on a class's list (an Eldritch Knight or Arcane Trickster learns from the Wizard's).
  _classSpellNames(c) {
    const key = `${c.className}|${c.subclassName || ''}`;
    const memo = (this._spellListMemo ||= new Map());
    if (memo.has(key)) return memo.get(key);
    const list = c.subclassName === 'Eldritch Knight' || c.subclassName === 'Arcane Trickster'
      ? getSpellsForClass('Wizard', '') : getSpellsForClass(c.className, c.subclassName);
    const names = new Set(list.map(s => s.name.toLowerCase()));
    if (DndData?.spells?.length) memo.set(key, names);
    return names;
  },

  // Where a spell comes from, and what it casts with: { key, label, short, kind, ability }.
  // kind is 'class', 'race', 'feat', 'item' or 'other'. A spell learned at a class's level-up says
  // which class; an older one is put with the class that logged it, else the first whose list has it.
  _spellOrigin(saved, spell = null) {
    const name = (saved?.name || spell?.name || '').toLowerCase();
    const classAb = (this.lv('spellcastingAbility', '') || '').toLowerCase();
    if (saved?.itemSource) return { key: 'item', label: 'Magic items', short: 'ITEM', kind: 'item', ability: '' };
    if (saved?.racial) {
      const race = this.lv('charRace', '');
      return { key: 'race', label: race || 'Race', short: 'RACE', kind: 'race', ability: (this.lv('racialSpellAbility', '') || classAb).toLowerCase() };
    }
    if (saved?.featSource) return { key: 'feat:' + saved.featSource, label: saved.featSource, short: 'FEAT', kind: 'feat', ability: (saved.featSpellAbility || classAb).toLowerCase() };
    const casters = this._casterClasses();
    if (!casters.length) return { key: 'other', label: 'Spells', short: '', kind: 'other', ability: classAb };
    const asClass = c => ({ key: 'class:' + c.className, label: c.className, short: c.className.slice(0, 3).toUpperCase(), kind: 'class', ability: this._classCastingAbility(c), cls: c.className });
    const find = test => casters.find(test);
    if (saved?.cls) { const c = find(c => c.className === saved.cls); if (c) return asClass(c); }
    if (casters.length === 1) return asClass(casters[0]);
    if (saved?.featureSource && typeof getFeatureSpellTables === 'function') {
      const c = find(c => getFeatureSpellTables(c.className).some(t => t.feature === saved.featureSource));
      if (c) return asClass(c);
    }
    if (saved?.subclass && typeof LevelUp !== 'undefined') {
      const c = find(c => c.subclassName && Object.values(LevelUp.SUBCLASS_GRANTS[`${c.className}:${c.subclassName}`] || {})
        .some(g => (g.spells || []).some(s => s.name.toLowerCase() === name)));
      if (c) return asClass(c);
    }
    const log = this.lv('spellLog', {}) || {};
    const logged = find(c => Object.values(log[c.className] || {}).some(l => (l.added || []).some(n => String(n).toLowerCase() === name)));
    if (logged) return asClass(logged);
    return asClass(find(c => this._classSpellNames(c).has(name)) || casters[0]);
  },

  // A source's save DC and attack bonus (none for items: they say their own, or use yours).
  _originStats(origin) {
    if (origin.kind === 'item' || typeof CastRolls === 'undefined') return null;
    return CastRolls.spellStats({ featSpellAbility: origin.ability || undefined });
  },

  // How the spell list is grouped: by source (the way it starts), or all together by level. Kept on this device.
  _spellView() {
    if (this._spellViewNow) return this._spellViewNow;
    try { return localStorage.getItem('dnd14_spellsTogether') === '1' ? 'all' : 'source'; } catch { return 'source'; }
  },

  _setSpellView(view) {
    this._spellViewNow = view;
    try { if (view === 'all') localStorage.setItem('dnd14_spellsTogether', '1'); else localStorage.removeItem('dnd14_spellsTogether'); } catch { /* kept for this visit only */ }
    this.restoreSpells();
  },

  // The sources of the spells on the list, classes first (in class order), then race, feats, items.
  _collectSpellOrigins(entries) {
    const byKey = new Map();
    entries.forEach(({ saved, spell }) => {
      const o = this._spellOrigin(saved, spell);
      if (!byKey.has(o.key)) byKey.set(o.key, o);
    });
    const rank = { class: 0, race: 1, feat: 2, other: 3, item: 4 };
    const classOrder = this._characterClasses().map(c => 'class:' + c.className);
    return [...byKey.values()].sort((a, b) => rank[a.kind] - rank[b.kind] || classOrder.indexOf(a.key) - classOrder.indexOf(b.key));
  },

  // A source as a seal in the nameplate: its name and ability over its save DC (a shield) and its
  // attack (a coin, which rolls).
  _originChipHtml(o) {
    const s = this._originStats(o);
    const esc = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const color = o.ability ? `--org-c: var(--ab-${o.ability}, var(--gold))` : '--org-c: var(--gold)';
    const ab = `<span class="spell-origin-ab">${s ? this.ABILITY_NAMES[s.ability] || '' : ''}</span>`;
    const stats = s
      ? `${ab}<span class="spell-origin-dc"><small>DC</small><b>${s.dc}</b></span><button type="button" class="spell-origin-atk" data-origin="${esc(o.key)}" aria-label="Roll a ${esc(o.label)} spell attack, ${this.fmtMod(s.attack)}">${this.fmtMod(s.attack)}</button>`
      : '<span class="spell-origin-note">The item\'s own DC, or yours</span>';
    return `<div class="spell-origin-chip" data-kind="${o.kind}" data-origin="${esc(o.key)}" style="${color}"><span class="spell-origin-name">${esc(o.label)}</span>${stats}</div>`;
  },

  // What a seal's DC and attack are made of, in the window that shows on hover.
  _originCalcTips(strip) {
    const prof = this._totalProfBonus();
    // A condition on attack rolls marks each seal's attack, as it marks the nameplate's own.
    const onAttacks = typeof ConditionRules !== 'undefined' ? ConditionRules.getStatEffects(this._activeConditions(), this.lv('combat_exhaustion', 0)).attackRolls : null;
    strip.querySelectorAll('.spell-origin-chip').forEach(chip => {
      const o = (this._spellOriginList || []).find(x => x.key === chip.dataset.origin);
      const s = o && this._originStats(o);
      if (!s) return;
      const abName = this.ABILITY_NAMES[s.ability] || s.ability;
      const why = o.kind === 'class' ? `the ${o.label}'s spellcasting ability` : o.kind === 'race' ? 'your race\'s spellcasting ability' : 'spellcasting ability';
      const itemsDc = s.dc - 8 - prof - s.mod, itemsAtk = s.attack - prof - s.mod;
      const dcParts = [{ label: 'Base', value: 8, signed: false }, { label: 'Proficiency bonus', value: prof }, { label: `${abName} modifier`, value: s.mod, note: why }];
      if (itemsDc) dcParts.push({ label: 'Magic items', value: itemsDc, note: 'attuned items' });
      const atkParts = [{ label: 'Proficiency bonus', value: prof }, { label: `${abName} modifier`, value: s.mod, note: why }];
      if (itemsAtk) atkParts.push({ label: 'Magic items', value: itemsAtk, note: 'attuned items' });
      this._setCalcTip(chip.querySelector('.spell-origin-dc'), { title: `${o.label} Spell Save DC`, subtitle: '8 + proficiency + spellcasting modifier', parts: dcParts, total: s.dc, totalFormatted: String(s.dc), signedTotal: false, footer: 'A creature that has to save against this spell rolls against this number.' });
      this._setCalcTip(chip.querySelector('.spell-origin-atk'), { title: `${o.label} Spell Attack`, subtitle: 'proficiency + spellcasting modifier', parts: atkParts, total: s.attack, totalFormatted: this.fmtMod(s.attack), footer: 'Click to roll a spell attack.' });
      if (onAttacks) {
        const kind = onAttacks.type === 'auto-fail' ? 'fail' : onAttacks.type === 'disadvantage' ? 'dis' : 'adv';
        this._applyCondGlow(chip.querySelector('.spell-origin-atk'), kind, (kind === 'fail' ? 'Auto-fail: ' : kind === 'dis' ? 'Disadv: ' : 'Adv: ') + onAttacks.sources.join(', '));
      }
    });
  },

  // Draws the sources above the list and, grouped by source, moves each card under its source.
  _applySpellView() {
    const body = this.qs('#tab-spells .spells-body');
    const mount = this.$('spell-origin-mount');
    const strip = this.$('spell-origins');
    const toggle = this.$('btn-spells-together');
    const origins = this._spellOriginList || [];
    const multi = origins.length > 1;
    const view = multi ? this._spellView() : 'all';
    if (toggle) {
      toggle.hidden = !multi;
      toggle.classList.toggle('carry-toggle-on', view === 'all');
      toggle.setAttribute('aria-pressed', String(view === 'all'));
    }
    // With more than one source, the nameplate shows a seal for each in place of its one DC and attack.
    this.qs('#tab-spells .spells-header')?.classList.toggle('has-sources', multi);
    if (strip) {
      strip.hidden = !multi;
      strip.innerHTML = multi ? origins.map(o => this._originChipHtml(o)).join('') : '';
      if (multi) this._originCalcTips(strip);
    }
    if (mount) mount.innerHTML = '';
    body?.classList.toggle('is-by-source', view === 'source');
    if (view !== 'source' || !mount) return;
    const ordinal = ['Cantrips', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];
    origins.forEach(o => {
      const sec = document.createElement('section');
      sec.className = 'spell-origin-section';
      sec.dataset.origin = o.key;
      sec.dataset.kind = o.kind;
      sec.style.cssText = o.ability ? `--org-c: var(--ab-${o.ability}, var(--gold))` : '--org-c: var(--gold)';
      const s = this._originStats(o);
      const sub = s ? `${this.ABILITY_NAMES[s.ability] || ''} · DC ${s.dc} · ${this.fmtMod(s.attack)} to hit` : 'The item\'s own DC, or yours';
      sec.innerHTML = `<h3 class="spell-origin-heading"><span class="spell-origin-name"></span><span class="spell-origin-sub">${sub}</span></h3>`;
      sec.querySelector('.spell-origin-name').textContent = o.label;
      for (let lvl = 0; lvl <= 9; lvl++) {
        const cards = [...this.qsa(`#spell-cards-${lvl} > .spell-card`)].filter(c => c.dataset.origin === o.key);
        if (!cards.length) continue;
        const group = document.createElement('div');
        group.className = 'spell-level-section spell-origin-level';
        group.dataset.level = lvl;
        group.style.setProperty('--fx-lvl', lvl ? `'${lvl}'` : "'✦'");
        group.innerHTML = `<h4 class="spell-level-heading">${lvl ? ordinal[lvl] + ' Level' : 'Cantrips'}</h4><div class="spell-cards"></div>`;
        cards.forEach(c => group.lastElementChild.appendChild(c));
        sec.appendChild(group);
      }
      mount.appendChild(sec);
    });
  },

  // A scroll can only be read if its spell is on a spell list of one of your classes.
  // Multiclassing gives you each class's list, and subclasses that cast use their own.
  _classesWithSpell(spell) {
    const low = spell.name.toLowerCase();
    return this._characterClasses().filter(({ className, subclassName }) => {
      const list = subclassName === 'Eldritch Knight' || subclassName === 'Arcane Trickster'
        ? getSpellsForClass('Wizard', '')
        : getSpellsForClass(className, subclassName);
      return list.some(s => s.name.toLowerCase() === low);
    });
  },

  // A high-level Thief can use any magic item (Use Magic Device).
  _usesAnyMagicItem() {
    return this._characterClasses().some(c => c.className === 'Rogue' && c.subclassName === 'Thief' && c.level >= 13);
  },

  _spellOnClassLists(spell) {
    return this._usesAnyMagicItem() || this._classesWithSpell(spell).length > 0;
  },

  // A spell on your list but above what you can cast takes a check to read from a scroll.
  // Null if it needs none. A spell off your lists is the DM's call, so this rule isn't applied.
  _scrollCheckFor(spell) {
    if (!spell.level || this._usesAnyMagicItem()) return null;
    const classes = this._classesWithSpell(spell);
    if (!classes.length) return null;
    const warlock = this._characterClasses().find(c => c.className === 'Warlock')?.level || 0;
    const arcanum = warlock >= 17 ? 9 : warlock >= 15 ? 8 : warlock >= 13 ? 7 : warlock >= 11 ? 6 : 0;
    if (spell.level <= arcanum) return null;
    for (let lvl = spell.level; lvl <= 9; lvl++) {
      if (this.lv(`slotMax_${lvl}`, 0)) return null;
    }
    const { className, subclassName } = classes[0];
    const ability = (getClassInfoFor(className, subclassName)?.spellcastingAbility || this.lv('spellcastingAbility', '') || 'int').toLowerCase();
    return {
      dc: 10 + spell.level,
      ability,
      abilityName: this.ABILITY_NAMES[ability] || ability,
      mod: this._abilityCheckMod(ability), // an ability check, so Jack of All Trades counts
    };
  },

  _openCastScrollModal() {
    const scrolls = this._getScrollsFromInventory();
    if (!scrolls.length) {
      this._showScrollPopup('No Scrolls', '<p class="rest-modal-empty">No spell scrolls found in your inventory.</p>');
      return;
    }

    // Sort by level then name
    scrolls.sort((a, b) => a.spell.level - b.spell.level || a.spell.name.localeCompare(b.spell.name));

    let listHtml = '<div class="scroll-cast-list">';
    scrolls.forEach(({ item, spell }) => {
      const school = spell._schoolName || '';
      const castTime = spell._castTime || '';
      const levelLabel = spell.level === 0 ? 'Cantrip' : `Lvl ${spell.level}`;
      const desc = this._buildSpellDetailHTML(spell);
      listHtml += `
        <div class="scroll-cast-row">
          <div class="scroll-cast-info">
            <span class="scroll-cast-name">${spell.name}</span>
            <span class="scroll-cast-meta">${levelLabel} · ${school}${castTime ? ' · ' + castTime : ''}${this._spellOnClassLists(spell) ? '' : ' · <span class="scroll-off-list">Not on your spell lists</span>'}</span>
            <span class="scroll-cast-qty">&times;${item.qty || 1}</span>
          </div>
          <div class="scroll-cast-actions">
            <button class="btn btn-sm scroll-detail-btn" title="View spell details">Details</button>
            <button class="btn btn-sm scroll-cast-btn" data-spell="${spell.name}" data-item="${item.itemId}">Cast</button>
          </div>
          <div class="scroll-cast-detail" style="display:none">${desc}</div>
        </div>`;
    });
    listHtml += '</div>';

    const modal = this._showScrollPopup('Cast Scroll', listHtml);

    // Detail toggles
    modal.querySelectorAll('.scroll-detail-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const detail = btn.closest('.scroll-cast-row').querySelector('.scroll-cast-detail');
        if (detail) {
          const showing = detail.style.display !== 'none';
          detail.style.display = showing ? 'none' : '';
          btn.textContent = showing ? 'Details' : 'Hide';
        }
      });
    });

    // Casting opens the spell pop-up, which warns about concentration and rolls the dice.
    modal.querySelectorAll('.scroll-cast-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const spell = DndData.spells.find(s => s.name === btn.dataset.spell);
        if (!spell) return;
        document.getElementById('scroll-modal-backdrop')?.remove();
        SpellPopup.open(spell, { scrollId: btn.dataset.item });
      });
    });

    // Wire up dice buttons inside detail sections
    modal.querySelectorAll('.spell-detail-dice-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const expr = btn.dataset.dice.replace(/\s/g, '');
        const result = Dice.rollExpression(expr);
        const row = btn.closest('.scroll-cast-row');
        const spellName = row?.querySelector('.scroll-cast-btn')?.dataset.spell || 'Scroll';
        Dice.showResult(`${spellName} (${expr})`, result);
      });
    });
  },

  _showScrollPopup(title, bodyHtml) {
    // Remove any existing scroll modal
    document.getElementById('scroll-modal-backdrop')?.remove();

    const backdrop = document.createElement('div');
    backdrop.id = 'scroll-modal-backdrop';
    backdrop.className = 'rest-modal-backdrop';
    backdrop.style.display = 'flex';
    backdrop.innerHTML = `
      <div class="rest-modal scroll-modal">
        <div class="rest-modal-header">
          <h2 class="rest-modal-title">${title}</h2>
          <button class="rest-modal-close" title="Close">✕</button>
        </div>
        <div class="rest-modal-body">${bodyHtml}</div>
        <div class="rest-modal-footer">
          <button class="btn" id="scroll-modal-close">Close</button>
        </div>
      </div>`;
    document.body.appendChild(backdrop);

    const close = () => backdrop.remove();
    backdrop.querySelector('.rest-modal-close').addEventListener('click', close);
    backdrop.querySelector('#scroll-modal-close').addEventListener('click', close);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

    return backdrop;
  },

  /* ---- REST MODAL SYSTEM ---- */
  _initRestButtons() {
    this.$('btn-short-rest-main')?.addEventListener('click', () => this._openRestModal('short'));
    this.$('btn-long-rest-main')?.addEventListener('click', () => this._openRestModal('long'));
    this.$('btn-dawn-rest-main')?.addEventListener('click', () => this._openRestModal('dawn'));
  },

  _openRestModal(type) {
    if (type !== 'dawn' && this._refuseIfDead('Resting')) return;
    const backdrop = this.$('rest-modal-backdrop');
    const title = this.$('rest-modal-title');
    const body = this.$('rest-modal-body');
    const confirmBtn = this.$('rest-modal-confirm');
    const cancelBtn = this.$('rest-modal-cancel');
    const closeBtn = this.$('rest-modal-close');
    if (!backdrop || !body) return;

    if (type === 'short') {
      title.textContent = 'Short Rest';
      this._buildShortRestBody(body);
      confirmBtn.textContent = 'Finish Short Rest';
      confirmBtn.onclick = () => { this._doShortRest(body); this._closeRestModal(); };
    } else if (type === 'long') {
      title.textContent = 'Long Rest';
      this._buildLongRestBody(body);
      confirmBtn.textContent = 'Finish Long Rest';
      confirmBtn.onclick = () => { this._doLongRest(body); this._closeRestModal(); };
    } else if (type === 'dawn') {
      title.textContent = 'Dawn';
      this._buildDawnBody(body);
      confirmBtn.textContent = 'Confirm Dawn';
      confirmBtn.onclick = () => { this._doDawn(); this._closeRestModal(); };
    }

    backdrop.dataset.rest = type;
    const close = () => this._closeRestModal();
    cancelBtn.onclick = close;
    closeBtn.onclick = close;
    backdrop.onclick = (e) => { if (e.target === backdrop) close(); };
    backdrop.style.display = 'flex';
  },

  _closeRestModal() {
    const backdrop = this.$('rest-modal-backdrop');
    if (backdrop) backdrop.style.display = 'none';
  },

  _buildShortRestBody(body) {
    const dice = this.getHitDice();
    const conScore = parseInt(this.$('con')?.value) || 10;
    const conMod = Math.floor((conScore - 10) / 2);
    const maxHP = this.hpMaxNow();
    let currentHP = parseInt(this.lv('hpCurrent', 0)) || 0;

    const resources = this.lv('resources', []) || [];
    const srResources = resources.filter(r => r.refresh === 'sr' && r.used > 0);
    const srUsable = resources.filter(r => r.usableOnShortRest && r.refresh === 'lr' && r.used < r.max);

    const charClass = this.lv('charClass', '');
    const charLevel = parseInt(this.lv('charLevel', 1)) || 1;
    let warlockSlotHtml = '';
    const slotInfo = this._pactSlotInfo();
    if (slotInfo.length) {
      warlockSlotHtml = `
      <div class="rest-modal-section">
        <div class="rest-modal-section-title">Pact Magic — Slots Restored on Short Rest</div>
        <ul class="rest-feature-list">
          ${slotInfo.map(s => `<li><span class="rest-feature-name">${s}</span> <span class="rest-feature-uses">→ will restore</span></li>`).join('')}
        </ul>
      </div>`;
    }

    body.innerHTML = `
      <div class="rest-modal-section">
        <div class="rest-modal-section-title">Hit Dice</div>
        <div class="sr-hd-status">
          <div class="sr-hd-hp-bar">
            <span class="sr-hd-hp-label">HP</span>
            <span class="sr-hd-hp-val" id="sr-hp-display">${currentHP}</span>
            <span class="sr-hd-hp-sep">/</span>
            <span class="sr-hd-hp-max">${maxHP}</span>
          </div>
          <div class="sr-hd-con">CON ${conMod >= 0 ? '+' : ''}${conMod}</div>
        </div>
        ${dice.length === 0 ? '<p class="rest-modal-empty">No hit dice available — all spent.</p>' : ''}
        <div class="rest-hd-list" id="rest-hd-list"></div>
        <div class="rest-roll-log" id="rest-roll-log"></div>
      </div>
      ${warlockSlotHtml}
      ${this._sorcerousRestorationHtml()}
      ${srResources.length ? `
      <div class="rest-modal-section">
        <div class="rest-modal-section-title">Features Refreshed on Short Rest</div>
        <ul class="rest-feature-list">
          ${srResources.map(r => `<li><span class="rest-feature-name">${r.name}</span> <span class="rest-feature-uses">(${r.used}/${r.max} uses spent → will reset)</span></li>`).join('')}
        </ul>
      </div>` : ''}
      ${srUsable.length ? `
      <div class="rest-modal-section">
        <div class="rest-modal-section-title">Once-per-Day Features (Usable During Short Rest)</div>
        <ul class="rest-feature-list">
          ${srUsable.map(r => `<li><span class="rest-feature-name">${r.name}</span> <span class="rest-feature-uses">(available — use before finishing rest)</span></li>`).join('')}
        </ul>
      </div>` : ''}
      ${this._attuneSectionHtml()}
    `;

    const hdList = body.querySelector('#rest-hd-list');
    const rollLog = body.querySelector('#rest-roll-log');
    const hpDisplay = body.querySelector('#sr-hp-display');
    const liveDice = JSON.parse(JSON.stringify(dice));

    const renderHdButtons = () => {
      hdList.innerHTML = '';
      liveDice.forEach((hd, idx) => {
        const remaining = hd.total - hd.used;
        const wrap = document.createElement('div');
        wrap.className = 'sr-hd-entry';
        wrap.innerHTML = `
          <button class="hd-die-btn rest-hd-btn${remaining <= 0 ? ' disabled' : ''}" ${remaining <= 0 ? 'disabled' : ''}>
            Roll d${hd.die}
          </button>
          <span class="sr-hd-pips">
            ${Array.from({length: hd.total}, (_, i) =>
              `<span class="sr-hd-pip${i < remaining ? ' avail' : ' spent'}"></span>`
            ).join('')}
          </span>
          <span class="sr-hd-count">${remaining}/${hd.total}</span>`;
        const spendDie = roll => {
          if (liveDice[idx].used >= liveDice[idx].total) return;
          const healing = Math.max(1, roll + conMod);
          currentHP = Math.min(maxHP, currentHP + healing);
          liveDice[idx].used++;
          this.sv('hpCurrent', currentHP);
          const hpInput = this.$('hpCurrent');
          if (hpInput) hpInput.value = currentHP;
          this.saveHitDice(liveDice);
          this.renderHitDice();
          if (hpDisplay) { hpDisplay.textContent = `${currentHP}`; hpDisplay.classList.remove('is-healed'); void hpDisplay.offsetWidth; hpDisplay.classList.add('is-healed'); }
          const entry = document.createElement('div');
          entry.className = 'rest-roll-entry';
          entry.innerHTML = `<span class="rest-roll-die">d${hd.die}</span> rolled <strong>${roll}</strong> + ${conMod} CON = <strong class="rest-roll-heal">+${healing} HP</strong>`;
          rollLog.prepend(entry);
          renderHdButtons();
        };
        wrap.querySelector('button').addEventListener('click', () => {
          if (liveDice[idx].used >= liveDice[idx].total) return;
          if (!Dice.manual) { spendDie(Dice.roll(hd.die)); return; }
          Dice.askNumber({ title: `Hit Die (d${hd.die})`, text: `Roll a d${hd.die}. Your Constitution modifier (${this.fmtMod(conMod)}) is added for you.`, max: hd.die }, spendDie);
        });
        hdList.appendChild(wrap);
      });
    };
    renderHdButtons();

    // Wire up attunement toggles (attuning needs only a Short Rest / 1 hour)
    this._wireAttuneSection(body);
  },

  _buildLongRestBody(body) {
    this._pendingAttune = null;
    const charClass = this.lv('charClass', '');
    const level = parseInt(this.lv('charLevel', 1)) || 1;

    const resources = this.lv('resources', []) || [];
    const lrResources = resources.filter(r => (r.refresh === 'lr' || r.refresh === 'sr') && r.used > 0);

    const maxHP = this._hpMaxAfterLongRest();
    const exhaustion = this.lv('combat_exhaustion', 0);

    const attunedNote = this._attuneSectionHtml();

    const lrResourcesHtml = lrResources.length ? `
      <div class="rest-modal-section">
        <div class="rest-modal-section-title">Features & Resources Restored</div>
        <ul class="rest-feature-list">
          ${lrResources.map(r => `<li><span class="rest-feature-name">${r.name}</span> <span class="rest-feature-uses">(${r.used}/${r.max} uses spent → will reset)</span></li>`).join('')}
        </ul>
      </div>` : '';

    const isPreparedCaster = typeof ClassResources !== 'undefined' && ClassResources.PREPARED_SPELL_CLASSES.includes(charClass);
    const preparedSpellHtml = isPreparedCaster ? `
      <div class="rest-modal-section">
        <div class="rest-modal-section-title">Prepared Spells</div>
        <p class="rest-modal-desc">As a <strong>${charClass}</strong>, you may change your prepared spells after completing a Long Rest.</p>
        <button class="btn btn-sm" id="rest-go-spells">Go to Spells Tab</button>
      </div>` : '';

    // A Wizard's Cantrip Formulas (Tasha's, 3rd level): one wizard cantrip for another as a long rest ends.
    // (An Artificer trades a cantrip when it gains a level: that's in the level-up.)
    const cantripFormulas = (Sheet._characterClasses().find(c => c.className === 'Wizard')?.level || 0) >= 3;
    const knownCantrips = cantripFormulas
      ? (this.lv('charSpells', []) || []).filter(s => s.level === 0 && !s.racial && !s.featSource && !s.subclass && !s.classGranted
        && !s.itemSource && !s.featureSource && !s.optionSource && (!s.cls || s.cls === 'Wizard'))
      : [];
    const cantripFormulasHtml = cantripFormulas && knownCantrips.length ? `
      <div class="rest-modal-section" id="rest-artificer-cantrip-section">
        <div class="rest-modal-section-title">Cantrip Swap</div>
        <p class="rest-modal-desc"><strong>Cantrip Formulas</strong> (an optional rule from Tasha's Cauldron of Everything): you may replace one wizard cantrip you know with another from the wizard spell list.</p>
        <div class="rest-swap-fields">
          <label class="rest-label">Swap out:
            <select id="rest-cantrip-remove" class="rest-select">
              <option value="">— Keep all current —</option>
              ${knownCantrips.map(s => `<option value="${s.name}">${s.name}</option>`).join('')}
            </select>
          </label>
          <label class="rest-label" id="rest-cantrip-add-wrap" style="display:none">Replace with:
            <select id="rest-cantrip-add" class="rest-select">
              <option value="">— Choose new cantrip —</option>
            </select>
          </label>
        </div>
      </div>` : '';

    // An eladrin can change season as a long rest ends.
    const [raceInfo, raceSub] = this._raceAndLineage();
    const seasonOptions = raceInfo ? raceSeasons(raceInfo, raceSub) : [];
    const seasonNow = raceInfo ? this._raceSeason(raceInfo, raceSub) : '';
    const seasonHtml = seasonOptions.length ? `
      <div class="rest-modal-section" id="rest-season-section">
        <div class="rest-modal-section-title">Season</div>
        <p class="rest-modal-desc">As an <strong>eladrin</strong>, you can change your season when you finish a long rest. It decides what your Fey Step does.</p>
        <div class="rest-swap-fields">
          <select id="rest-season" class="rest-select" aria-label="Season">
            ${seasonNow ? '' : '<option value="">— Choose —</option>'}
            ${seasonOptions.map(i => `<option value="${i.name}"${i.name === seasonNow ? ' selected' : ''}>${i.name}</option>`).join('')}
          </select>
        </div>
      </div>` : '';

    body.innerHTML = `
      <div class="rest-modal-section rest-summary-section">
        <div class="rest-modal-section-title">Long Rest Summary</div>
        <ul class="rest-summary-list">
          <li>HP restored to maximum <strong>(${maxHP} HP)</strong></li>
          <li>Temporary HP removed</li>
          <li>Half your hit dice restored (minimum 1)</li>
          <li>All spell slots restored</li>
          <li>Death saves reset</li>
          ${exhaustion > 0 ? `<li>Exhaustion reduced from ${exhaustion} to ${exhaustion - 1}</li>` : ''}
        </ul>
      </div>
      ${cantripFormulasHtml}
      ${seasonHtml}
      ${lrResourcesHtml}
      ${preparedSpellHtml}
      ${attunedNote}
    `;

    body.querySelector('#rest-go-spells')?.addEventListener('click', () => {
      this._closeRestModal();
      const spellsTab = document.querySelector('[data-tab="spells"]');
      if (spellsTab) spellsTab.click();
    });

    // Bind the Cantrip Formulas selects
    if (cantripFormulas && knownCantrips.length) {
      const cantripRemove = body.querySelector('#rest-cantrip-remove');
      const cantripAddWrap = body.querySelector('#rest-cantrip-add-wrap');
      const cantripAdd = body.querySelector('#rest-cantrip-add');
      if (cantripRemove && cantripAdd && cantripAddWrap) {
        const wizardSpells = typeof getSpellsForClass === 'function' ? getSpellsForClass('Wizard', '') : [];
        const ua = typeof isUAEnabled === 'function' ? isUAEnabled() : true;
        const show24 = typeof is2024Enabled === 'function' ? is2024Enabled() : true;
        const show14 = typeof is2014Enabled === 'function' ? is2014Enabled() : false;
        const allCantrips = wizardSpells.filter(s => {
          if (s.level !== 0) return false;
          if (s.source === 'UA2024') return ua && show24;
          if (typeof is2024Source === 'function' && is2024Source(s.source)) return show24;
          return show14;
        }).sort((a, b) => a.name.localeCompare(b.name));
        const knownNames = new Set(knownCantrips.map(s => s.name.toLowerCase()));
        cantripRemove.addEventListener('change', () => {
          const swapOut = cantripRemove.value;
          if (!swapOut) { cantripAddWrap.style.display = 'none'; return; }
          cantripAddWrap.style.display = '';
          cantripAdd.innerHTML = '<option value="">— Choose new cantrip —</option>';
          allCantrips.filter(c => !knownNames.has(c.name.toLowerCase()) || c.name === swapOut).forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.name;
            opt.textContent = `${c.name} (${c._schoolName || ''})`;
            cantripAdd.appendChild(opt);
          });
        });
      }
    }

    this._wireAttuneSection(body);
  },

  /* ---- Attunement section (shared by Short & Long Rest) ----
     Attuning to a magic item requires 1 uninterrupted hour, which can be
     part of either a Short or a Long Rest (PHB "Attunement"). Both rest
     modals therefore expose the same attune/un-attune UI. */
  _attuneSectionHtml() {
    const inv = this.lv('inventory', []);
    const attunableItems = inv.filter(i => i.reqAttune);
    const attuneCount = attunableItems.filter(i => i.attuned).length;
    const MAX_ATTUNE = this._attunementLimit();
    return attunableItems.length ? `
      <div class="rest-modal-section" id="rest-attune-section">
        <div class="rest-modal-section-title">Attunement <span style="font-size:0.72rem;font-weight:400;color:var(--ink-faint)">(${attuneCount}/${MAX_ATTUNE} slots used)</span></div>
        <p class="rest-modal-desc">Click items to attune or un-attune. Attuning requires 1 uninterrupted hour (a Short or Long Rest). Up to ${MAX_ATTUNE} items can be attuned at once.</p>
        <div class="rest-attune-list">
          ${attunableItems.map((it, idx) => `
            <label class="rest-attune-row" data-attune-idx="${idx}">
              <span class="rest-attune-cb${it.attuned ? ' checked' : ''}" data-attune-idx="${idx}"></span>
              <span class="rest-attune-name">${it.name}</span>
              <span class="rest-attune-req">${typeof it.reqAttune === 'string' ? it.reqAttune : ''}</span>
            </label>`).join('')}
        </div>
        <div class="rest-attune-warning" id="rest-attune-warning" style="display:none"></div>
      </div>` : `
      <div class="rest-modal-section">
        <div class="rest-modal-section-title">Attunement</div>
        <p class="rest-modal-empty">No items in inventory require attunement.</p>
      </div>`;
  },

  _wireAttuneSection(body) {
    const inv = this.lv('inventory', []);
    const attunableItems = inv.filter(i => i.reqAttune);
    if (!attunableItems.length) { this._pendingAttune = null; return; }
    const MAX_ATTUNE = this._attunementLimit();
    const liveAttune = attunableItems.map(it => ({ name: it.name, attuned: !!it.attuned }));
    const updateAttuneDisplay = () => {
      const count = liveAttune.filter(a => a.attuned).length;
      const section = body.querySelector('#rest-attune-section');
      if (!section) return;
      const titleEl = section.querySelector('.rest-modal-section-title');
      if (titleEl) titleEl.innerHTML = `Attunement <span style="font-size:0.72rem;font-weight:400;color:var(--ink-faint)">(${count}/${MAX_ATTUNE} slots used)</span>`;
      liveAttune.forEach((a, idx) => {
        const cb = section.querySelector(`.rest-attune-cb[data-attune-idx="${idx}"]`);
        if (cb) cb.classList.toggle('checked', a.attuned);
      });
    };
    body.querySelectorAll('.rest-attune-row').forEach((row, idx) => {
      row.addEventListener('click', () => {
        const a = liveAttune[idx];
        const warning = body.querySelector('#rest-attune-warning');
        // A cursed item's attunement holds until its curse is broken.
        const cursed = a.attuned ? (this.lv('inventory', []) || []).find(i => i.name === a.name && this._curseHolds(i)) : null;
        if (cursed) { this._askCurse(cursed, 'end your attunement to it', () => { a.attuned = false; updateAttuneDisplay(); }); return; }
        if (!a.attuned && liveAttune.filter(x => x.attuned).length >= MAX_ATTUNE) {
          if (warning) { warning.textContent = `You can only be attuned to ${MAX_ATTUNE} items at once.`; warning.style.display = ''; setTimeout(() => { warning.style.display = 'none'; }, 2500); }
          return;
        }
        a.attuned = !a.attuned;
        updateAttuneDisplay();
      });
    });
    this._pendingAttune = liveAttune;
  },

  // Persist any attunement changes chosen in a rest modal to the inventory.
  _applyPendingAttune() {
    if (!this._pendingAttune) return;
    const inv = this.lv('inventory', []);
    this._pendingAttune.forEach(a => {
      const it = inv.find(i => i.name === a.name);
      if (!it) return;
      // Attuned again, a cursed item's curse comes back.
      if (a.attuned && !it.attuned) delete it.curseBroken;
      it.attuned = a.attuned;
    });
    this.sv('inventory', inv);
    this._pendingAttune = null;
    this.renderInventory();
    // Attuning/un-attuning may grant or revoke item spells.
    this._syncItemSpells();
    // Recalculate derived stats so attunement-based bonuses (e.g. Amulet of
    // the Devout's +1 to spell attack and save DC) take effect immediately.
    this.recalcAll?.();
  },

  _buildDawnBody(body) {
    const resources = this.lv('resources', []) || [];
    const dawnResources = resources.filter(r => r.refresh === 'dawn');

    body.innerHTML = `
      <div class="rest-modal-section">
        <div class="rest-modal-section-title">Dawn</div>
        <p class="rest-modal-desc">The following features and resources recharge at dawn. These are <strong>not</strong> tied to Short or Long Rests — they reset when the sun rises, regardless of when you last rested.</p>
        ${dawnResources.length === 0 ? '<p class="rest-modal-empty">No dawn-refresh features tracked. Add resources with "At Dawn" refresh type.</p>' : `
        <ul class="rest-feature-list">
          ${dawnResources.map(r => {
            const rechargeInfo = r.rechargeRoll ? ` · Recharges: ${r.rechargeRoll}` : '';
            return `<li>
              <span class="rest-feature-name">${r.name}</span>
              <span class="rest-feature-uses">${r.used > 0 ? `(${r.used}/${r.max} uses spent → will reset)` : `(${r.max - r.used}/${r.max} available — already full)`}${rechargeInfo}</span>
              ${r.rechargeRoll ? `<button class="btn btn-sm rest-dawn-roll" data-roll="${r.rechargeRoll}" data-name="${r.name}" style="margin-left:6px;font-size:0.72rem">Roll ${r.rechargeRoll}</button>` : ''}
            </li>`;
          }).join('')}
        </ul>`}
      </div>
    `;

    body.querySelectorAll('.rest-dawn-roll').forEach(btn => {
      btn.addEventListener('click', () => {
        const expr = btn.dataset.roll;
        if (Dice.manual) { Dice.showManual(`${btn.dataset.name} Recharge`, Dice.prettyExpr(expr)); return; }
        const result = typeof Dice !== 'undefined' ? Dice.rollDamageString(expr) : null;
        if (result && result.total !== undefined) {
          btn.textContent = `Rolled: ${result.total}`;
          btn.disabled = true;
          Dice.showResult(`${btn.dataset.name} Recharge`, result);
        }
      });
    });
  },

  _doShortRest() {
    this.resetResourcesByType(['sr']);

    this._applySorcerousRestoration();
    this._restorePactSlots();

    // Apply any attunement changes chosen during the Short Rest
    this._applyPendingAttune();

    this.renderHitDice();
  },

  _doLongRest(body) {
    const maxHP = this._hpMaxAfterLongRest();
    this.sv('hpCurrent', maxHP);
    const hpInput = this.$('hpCurrent');
    if (hpInput) hpInput.value = maxHP;

    this.sv('hpTemp', 0);
    const tempInput = this.$('hpTemp');
    if (tempInput) tempInput.value = 0;

    const dice = Sheet._regainHitDice(this.getHitDice());
    this.saveHitDice(dice);
    this.renderHitDice();

    for (let lvl = 1; lvl <= 9; lvl++) {
      const max = this.lv(`slotMax_${lvl}`, 0);
      for (let i = 0; i < max; i++) {
        this.sv(`slotUsed_${lvl}_${i}`, false);
      }
    }

    for (let i = 0; i < 3; i++) {
      this.sv(`ds${i}`, false);
      this.sv(`df${i}`, false);
      const ds = document.querySelector(`[data-save="ds${i}"]`);
      const df = document.querySelector(`[data-save="df${i}"]`);
      if (ds) ds.classList.remove('filled');
      if (df) df.classList.remove('filled');
    }

    this.resetResourcesByType(['lr', 'sr']);

    const exhaustion = this.lv('combat_exhaustion', 0);
    if (exhaustion > 0) this.sv('combat_exhaustion', exhaustion - 1);

    this._endConcentration();
    this.sv('spellLastCast', {});
    this._refreshAttackRows();

    // Apply pending attunement changes from the rest modal
    this._applyPendingAttune();

    if (body) {
      // Cantrip Formulas
      const cantripRemove = body.querySelector('#rest-cantrip-remove');
      const cantripAdd = body.querySelector('#rest-cantrip-add');
      if (cantripRemove?.value && cantripAdd?.value) {
        const spells = this.lv('charSpells', []) || [];
        const idx = spells.findIndex(s => s.name === cantripRemove.value && s.level === 0 && (!s.cls || s.cls === 'Wizard') && !s.racial && !s.itemSource);
        if (idx !== -1) spells.splice(idx, 1);
        if (!spells.some(s => s.name === cantripAdd.value && s.level === 0)) {
          spells.push({ name: cantripAdd.value, level: 0, prepared: true, cls: 'Wizard' });
        }
        this.sv('charSpells', spells);
      }
      // An eladrin's season, changed as the rest ends.
      this._setRaceSeason(body.querySelector('#rest-season')?.value);
    }

    this.buildSpellSlots();
    this.restoreSpells();
    this.recalcAll();
  },

  _doDawn() {
    this.resetResourcesByType(['dawn']);
  },

  /* ---- COVER SYSTEM ---- */
  _initCoverButtons() {
    const btns = document.querySelectorAll('.cover-btn');
    const saved = this.lv('coverLevel', '0');
    btns.forEach(btn => {
      if (btn.dataset.cover === saved) btn.classList.add('active');
      btn.addEventListener('click', () => {
        const val = btn.dataset.cover;
        const current = this.lv('coverLevel', '0');
        // Toggle: clicking active cover resets to none
        const newVal = (val === current && val !== '0') ? '0' : val;
        this.sv('coverLevel', newVal);
        btns.forEach(b => b.classList.toggle('active', b.dataset.cover === newVal));
        this.recalcAll();
      });
    });
  },

  _getCoverBonus() {
    const cover = this.lv('coverLevel', '0');
    if (cover === '2') return 2;
    if (cover === '5') return 5;
    return 0;
  },

  /* ---- CALC TOOLTIP: shows origin of calculated numbers on hover ---- */
  // Buttons whose number is only part of them: the window opens anywhere over the button.
  CALC_TIP_HOSTS: '.save-tile, .passive-row, .combat-box.stat-row',

  // What a hover over this node is a hover over: the button holding a number, or the number itself.
  // A tap on a phone keeps to the number, as before, so tapping a tile's name doesn't cover its card.
  _calcTipHostOf(node, touch = false) {
    if (!node || !node.closest) return null;
    const host = touch ? null : node.closest(this.CALC_TIP_HOSTS);
    if (host && host.querySelector('[data-has-calc="1"]')) return host;
    return node.closest('[data-has-calc="1"]');
  },

  _initCalcTooltip() {
    if (this._calcTipInited) return;
    this._calcTipInited = true;
    // A touch is followed by made-up mouse events; those keep to the number.
    let lastTouch = 0;
    const touchNow = () => Date.now() - lastTouch < 1000;
    document.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse') { lastTouch = Date.now(); return; }
      // A click hides the window until the pointer leaves: it would cover the roll, or the card a tile opens.
      const host = this._calcTipHostOf(e.target);
      if (!host) return;
      this._calcTipMuted = host;
      this._calcTipEl = null;
      this._hideCalcTip();
    }, true);
    document.addEventListener('mouseover', (e) => {
      const host = this._calcTipHostOf(e.target, touchNow());
      if (!host || this._calcTipEl === host || this._calcTipMuted === host) return;
      this._calcTipEl = host;
      this._showCalcTip(host.matches('[data-has-calc="1"]') ? host : host.querySelector('[data-has-calc="1"]'), e);
    });
    document.addEventListener('mouseout', (e) => {
      const host = this._calcTipHostOf(e.target, touchNow());
      if (!host) return;
      if (this._calcTipHostOf(e.relatedTarget, touchNow()) === host) return;
      if (this._calcTipMuted === host) this._calcTipMuted = null;
      if (this._calcTipEl !== host) return;
      this._calcTipEl = null;
      this._hideCalcTip();
    });
    document.addEventListener('mousemove', (e) => {
      const tip = document.getElementById('calc-tip-active');
      if (!tip) return;
      this._positionCalcTip(tip, e);
    });
    document.addEventListener('scroll', () => this._hideCalcTip(), true);
  },

  _setCalcTip(el, breakdown) {
    if (!el || !breakdown) return;
    el._calcBreakdown = breakdown;
    el.setAttribute('data-has-calc', '1');
    // Remove native title so the browser tooltip doesn't overlap the custom one
    if (el.hasAttribute('title')) {
      el.dataset.origTitle = el.getAttribute('title');
      el.removeAttribute('title');
    }
  },

  _showCalcTip(el, ev) {
    this._hideCalcTip();
    const b = el._calcBreakdown;
    if (!b) return;
    const tip = document.createElement('div');
    tip.className = 'calc-tip';
    tip.id = 'calc-tip-active';
    tip.innerHTML = this._buildCalcTipHTML(b, el._condEffect, el._sitEffect);
    document.body.appendChild(tip);
    this._positionCalcTip(tip, ev);
    requestAnimationFrame(() => tip.classList.add('show'));
  },

  _positionCalcTip(tip, ev) {
    const r = tip.getBoundingClientRect();
    const pad = 14;
    let left = ev.clientX + pad;
    let top = ev.clientY + pad;
    if (left + r.width > window.innerWidth - 8) left = ev.clientX - r.width - pad;
    if (top + r.height > window.innerHeight - 8) top = ev.clientY - r.height - pad;
    if (left < 8) left = 8;
    if (top < 8) top = 8;
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  },

  _hideCalcTip() {
    const tip = document.getElementById('calc-tip-active');
    if (tip) tip.remove();
  },

  _buildCalcTipHTML(b, condEffect, sitEffect) {
    const fmt = v => (v >= 0 ? '+' + v : '' + v);
    const rows = (b.parts || []).filter(p => {
      // Hide zero-valued signed modifiers — they contribute nothing to the total.
      if (p.formatted != null) return true;
      if (p.signed === false) return true;
      return p.value !== 0;
    }).map(p => {
      const valTxt = p.formatted != null ? p.formatted : (p.signed === false ? String(p.value) : fmt(p.value));
      const valClass = (p.value < 0) ? 'neg' : (p.signed === false || p.value === 0 ? 'neu' : 'pos');
      const note = p.note ? `<div class="calc-tip-note">${p.note}</div>` : '';
      return `<div class="calc-tip-row">
        <div class="calc-tip-label"><span>${p.label}</span>${note}</div>
        <div class="calc-tip-val ${valClass}">${valTxt}</div>
      </div>`;
    }).join('');
    const totalTxt = b.totalFormatted != null ? b.totalFormatted : (b.signedTotal === false ? String(b.total) : fmt(b.total || 0));
    const subtitle = b.subtitle ? `<div class="calc-tip-subtitle">${b.subtitle}</div>` : '';
    const footer = b.footer ? `<div class="calc-tip-footer">${b.footer}</div>` : '';
    const condWords = { fail: 'Auto-Fail', dis: 'Disadvantage', pen: 'Penalty', adv: 'Advantage', even: 'Cancel out' };
    const condBlock = condEffect ? `<div class="calc-tip-cond type-${condEffect.type}">
        <span class="calc-tip-cond-kw">${condEffect.word || condWords[condEffect.type] || 'Effect'}</span>${condEffect.text || ''}
      </div>` : '';
    const sitBlock = sitEffect?.length ? `<div class="calc-tip-cond type-sit">
        <span class="calc-tip-cond-kw">Sometimes</span>
        <ul class="calc-tip-sit">${sitEffect.map(o => {
          const effect = this._situationalEffect(o);
          return `<li><b>${this._esc(effect.charAt(0).toUpperCase() + effect.slice(1))}</b> when ${this._esc(o.when.charAt(0).toLowerCase() + o.when.slice(1))} <span class="calc-tip-sit-from">${this._esc(o.name)}</span></li>`;
        }).join('')}</ul>
        <div class="calc-tip-sit-hint">Right-click to roll with it.</div>
      </div>` : '';
    return `<div class="calc-tip-header">
        <div class="calc-tip-title">${b.title || ''}</div>
        ${subtitle}
      </div>
      <div class="calc-tip-body">${rows || '<div class="calc-tip-empty">No modifiers</div>'}</div>
      <div class="calc-tip-total">
        <span>Total</span>
        <span class="calc-tip-total-val">${totalTxt}</span>
      </div>
      ${condBlock}
      ${sitBlock}
      ${footer}`;
  },

  /* ---- THEME TOOLTIP: simple title + body hover tooltip matching parchment theme ---- */
  _initThemeTooltip() {
    if (this._themeTipInited) return;
    this._themeTipInited = true;
    document.addEventListener('mouseover', (e) => {
      const el = e.target && e.target.closest ? e.target.closest('[data-has-theme-tip="1"]') : null;
      if (!el) return;
      if (this._themeTipEl === el) return;
      this._themeTipEl = el;
      this._showThemeTip(el, e);
    });
    document.addEventListener('mouseout', (e) => {
      const el = e.target && e.target.closest ? e.target.closest('[data-has-theme-tip="1"]') : null;
      if (!el) return;
      const to = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('[data-has-theme-tip="1"]') : null;
      if (to === el) return;
      this._themeTipEl = null;
      this._hideThemeTip();
    });
    document.addEventListener('mousemove', (e) => {
      const tip = document.getElementById('theme-tip-active');
      if (!tip) return;
      this._positionThemeTip(tip, e);
    });
    document.addEventListener('scroll', () => this._hideThemeTip(), true);
  },

  _setThemeTip(el, data) {
    if (!el) return;
    if (!data || (!data.title && !data.body)) {
      el.removeAttribute('data-has-theme-tip');
      el._themeTipData = null;
      return;
    }
    el._themeTipData = data;
    el.setAttribute('data-has-theme-tip', '1');
    if (el.hasAttribute('title')) el.removeAttribute('title');
  },

  _showThemeTip(el, ev) {
    this._hideThemeTip();
    const d = el._themeTipData;
    if (!d) return;
    const tip = document.createElement('div');
    tip.className = 'theme-tip';
    tip.id = 'theme-tip-active';
    const subtitle = d.subtitle ? `<div class="theme-tip-subtitle">${d.subtitle}</div>` : '';
    const header = (d.title || d.subtitle) ? `<div class="theme-tip-header"><div class="theme-tip-title">${d.title || ''}</div>${subtitle}</div>` : '';
    const body = d.body ? `<div class="theme-tip-body">${d.body}</div>` : '';
    tip.innerHTML = header + body;
    document.body.appendChild(tip);
    this._positionThemeTip(tip, ev);
    requestAnimationFrame(() => tip.classList.add('show'));
  },

  _positionThemeTip(tip, ev) {
    const r = tip.getBoundingClientRect();
    const pad = 14;
    let left = ev.clientX + pad;
    let top = ev.clientY + pad;
    if (left + r.width > window.innerWidth - 8) left = ev.clientX - r.width - pad;
    if (top + r.height > window.innerHeight - 8) top = ev.clientY - r.height - pad;
    if (left < 8) left = 8;
    if (top < 8) top = 8;
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  },

  _hideThemeTip() {
    const tip = document.getElementById('theme-tip-active');
    if (tip) tip.remove();
  },

  /* ---- CONDITION EFFECTS: glow on affected roll buttons ---- */
  applyConditionEffects() {
    this._syncHpMaxShown();
    // Clear all condition glow classes, tooltips, and event listeners
    this.$('speed-effective')?.remove();
    document.querySelectorAll('.cond-sit-glow, .cond-sit-dis').forEach(el => {
      el.classList.remove('cond-sit-glow', 'cond-sit-dis');
      el._sitEffect = null;
      if (el.getAttribute('data-has-calc') !== '1') el.removeAttribute('title');
    });
    document.querySelectorAll('.cond-fail-glow, .cond-dis-glow, .cond-pen-glow, .cond-adv-glow, .cond-even-glow').forEach(el => {
      el.classList.remove('cond-fail-glow', 'cond-dis-glow', 'cond-pen-glow', 'cond-adv-glow', 'cond-even-glow');
      el.removeAttribute('data-cond-tip');
      el.removeAttribute('data-cond-tag');
      el.removeAttribute('data-cond-kind');
      el.removeAttribute('title');
      el._condEffect = null;
      el._condAdvDis = null;
      // Remove old hover listeners by replacing with clone
      if (el._condEnter) {
        el.removeEventListener('mouseenter', el._condEnter);
        el.removeEventListener('mouseleave', el._condLeave);
        delete el._condEnter;
        delete el._condLeave;
      }
    });
    this._hideConditionTooltip();

    // Advantage granted by active custom items (independent of conditions), and what applies only sometimes.
    this._applyItemAdvantageGlows();
    if (this._hasteAdv('save', 'dex').length) this._applyCondGlow(this.$('save-dex'), 'adv', 'Adv: Haste');
    this._applySituationalGlows();
    this._renderConditionStatus();
    this._renderPassives();

    const active = this._activeConditions();
    const exhaustionLevel = this.lv('combat_exhaustion', 0);
    const featSpeed = this._speedInfo().bonuses;
    const speedBonus = featSpeed.reduce((sum, s) => sum + s.value, 0);
    if (speedBonus) {
      const speedEl = this.$('speed');
      if (speedEl) {
        const effEl = document.createElement('div');
        effEl.id = 'speed-effective';
        effEl.className = 'speed-effective-display';
        effEl.textContent = `→ ${Math.max(0, (parseInt(speedEl.value) || 30) + speedBonus)} ft`;
        effEl.title = featSpeed.map(s => `${s.name} ${s.value > 0 ? '+' : ''}${s.value}`).join(', ');
        speedEl.closest('.combat-box')?.appendChild(effEl);
      }
    }
    // Cover is marked with or without conditions (after them, so a condition's mark on a Dex save comes first).
    if (!active.length && exhaustionLevel === 0) { this._applyCoverGlow(); return; }

    const fx = ConditionRules.getStatEffects(active, exhaustionLevel);

    // Speed glow + effective speed
    if (fx.speed) {
      const speedEl = this.$('speed');
      if (speedEl) {
        const base = Math.max(0, (parseInt(speedEl.value) || 30) + speedBonus);
        document.getElementById('speed-effective')?.remove();
        let eff, label;
        if (fx.speed.type === 'zero') { eff = 0; label = 'Speed 0: ' + fx.speed.sources.join(', '); }
        else { eff = Math.floor(base / 2); label = 'Speed halved: ' + fx.speed.sources.join(', '); }
        this._applyCondGlow(speedEl, 'dis', label);
        const effEl = document.createElement('div');
        effEl.id = 'speed-effective';
        effEl.className = 'speed-effective-display';
        effEl.textContent = `→ ${eff} ft`;
        speedEl.closest('.combat-box')?.appendChild(effEl);
      }
    }

    // AC glow — enemies have advantage on attacks against you
    if (fx.attacksAgainst) {
      const acEl = this.$('armorClass');
      if (acEl) {
        const label = 'Attacks against you have Adv: ' + fx.attacksAgainst.sources.join(', ');
        this._applyCondGlow(acEl, 'dis', label);
      }
    }

    this._applyCoverGlow();

    // Attack roll glow
    if (fx.attackRolls) {
      const isFail = fx.attackRolls.type === 'auto-fail';
      const isDis = fx.attackRolls.type === 'disadvantage';
      const label = (isFail ? 'Auto-fail: ' : isDis ? 'Disadv: ' : 'Adv: ') + fx.attackRolls.sources.join(', ');
      const cls = isFail ? 'fail' : isDis ? 'dis' : 'adv';
      this.qsa('.atk-bonus-btn, .spell-origin-atk').forEach(btn => this._applyCondGlow(btn, cls, label));
      const spAtkEl = this.$('spellAttackBonus');
      if (spAtkEl) this._applyCondGlow(spAtkEl, cls, label);
    }

    // Save glow
    this.ABILITIES.forEach(ab => {
      if (fx.saves[ab]) {
        const el = this.$(`save-${ab}`);
        if (el) {
          const isAutoFail = fx.saves[ab].type === 'auto-fail';
          const label = (isAutoFail ? 'Auto-fail: ' : 'Disadv: ') + fx.saves[ab].sources.join(', ');
          this._applyCondGlow(el, isAutoFail ? 'fail' : 'dis', label);
        }
      }
    });

    // Ability check glow
    if (fx.abilityChecks) {
      const label = 'Disadv: ' + fx.abilityChecks.sources.join(', ');
      this.qsa('.stat-val-btn').forEach(btn => {
        if (btn.id && btn.id.startsWith('skill-')) this._applyCondGlow(btn, 'dis', label);
      });
      const initEl = this.$('initiative');
      if (initEl) this._applyCondGlow(initEl, 'dis', label);
    }

    // Exhaustion Lv 4+ (2014): hit point maximum is halved (applied in _syncHpMaxShown).
    if (fx.hpMaxHalved) {
      const hpMaxEl = this.$('hpMax');
      if (hpMaxEl) this._applyCondGlow(hpMaxEl, 'pen', `Exhaustion: hit point maximum halved, ${parseInt(this.lv('hpMax', 0)) || 0} → ${this.hpMaxNow()}`);
    }
  },

  // Cover's mark: a flat bonus on Dex saves (half +2, three-quarters +5); total cover, no bonus, as
  // nothing can target you.
  _applyCoverGlow() {
    const coverLvl = this.lv('coverLevel', '0');
    if (coverLvl === 'total') {
      const acEl = this.$('armorClass');
      if (acEl && !acEl.classList.contains('cond-dis-glow') && !acEl.classList.contains('cond-fail-glow')) {
        this._applyCondGlow(acEl, 'adv', 'Total cover: attacks and spells can\'t target you. Only an area effect that reaches around your cover can affect you.', { tag: 'TOTAL COVER', word: 'Cover' });
      }
    }
    if (coverLvl === '2' || coverLvl === '5') {
      const dexSaveEl = this.$('save-dex');
      if (dexSaveEl && !dexSaveEl.matches('.cond-fail-glow, .cond-dis-glow, .cond-even-glow')) {
        this._applyCondGlow(dexSaveEl, 'adv', `${coverLvl === '5' ? 'Three-quarters' : 'Half'} cover adds +${coverLvl} to Dexterity saving throws.`, { tag: `COVER +${coverLvl}`, word: 'Bonus' });
      }
    }
  },

  // opts.tag and opts.word name an effect that isn't advantage or disadvantage, like cover's bonus:
  // the tag on the number, and the word that heads its explanation.
  _applyCondGlow(el, type, tipText, opts = {}) {
    // type: 'fail' (red), 'dis' (orange), 'pen' (yellow), 'adv' (green), 'even' (slate: both, cancelled)
    // Advantage and disadvantage on one roll cancel out, however many of each (PHB p. 173): a number
    // given both says so, rather than whichever came last. An automatic failure stands.
    if ((type === 'adv' || type === 'dis') && !opts.tag) {
      const both = el._condAdvDis ||= { adv: [], dis: [] };
      both[type].push(tipText);
      if (el.classList.contains('cond-fail-glow')) return;
      if (both.adv.length && both.dis.length) {
        el.classList.remove('cond-adv-glow', 'cond-dis-glow');
        type = 'even';
        tipText = `${[...both.adv, ...both.dis].join('; ')}. One cancels the other, so you roll normally.`;
      }
    }
    if (type === 'fail') el.classList.remove('cond-adv-glow', 'cond-dis-glow', 'cond-even-glow');
    const glowClasses = { fail: 'cond-fail-glow', dis: 'cond-dis-glow', pen: 'cond-pen-glow', adv: 'cond-adv-glow', even: 'cond-even-glow' };
    el.classList.add(glowClasses[type] || 'cond-dis-glow');
    el.dataset.condTip = tipText;
    const tag = opts.tag || { fail: 'FAIL', dis: 'DIS', adv: 'ADV', even: 'EVEN' }[type];
    if (tag && el.tagName !== 'INPUT') el.dataset.condTag = tag;
    if (opts.tag) el.dataset.condKind = 'named';
    el._condEffect = { type, text: tipText, word: opts.word };
    // If the element already has a calc tooltip, the effect is merged into it — skip the standalone tooltip.
    if (el.getAttribute('data-has-calc') === '1') return;
    // Rich tooltip on hover (same style as condition tooltips)
    const enter = (e) => {
      this._hideConditionTooltip();
      const tip = document.createElement('div');
      tip.className = 'condition-tooltip';
      tip.id = 'condition-tooltip-active';
      const kwMap = { fail: 'cond-kw-bad', dis: 'cond-kw-bad', pen: 'cond-kw-mech', adv: 'cond-kw-good', even: 'cond-kw-mech' };
      const wordMap = { fail: 'Auto-Fail', dis: 'Disadvantage', pen: 'Penalty', adv: 'Advantage', even: 'Cancel out' };
      const kwClass = kwMap[type] || 'cond-kw-bad';
      const modeWord = opts.word || wordMap[type] || 'Disadvantage';
      tip.innerHTML = `<span class="${kwClass}">${modeWord}</span> — ${tipText}`;
      document.body.appendChild(tip);
      const rect = e.target.getBoundingClientRect();
      let top = rect.bottom + 6;
      let left = rect.left;
      requestAnimationFrame(() => {
        const tr = tip.getBoundingClientRect();
        if (top + tr.height > window.innerHeight - 8) top = rect.top - tr.height - 6;
        if (left + tr.width > window.innerWidth - 8) left = window.innerWidth - tr.width - 8;
        if (left < 8) left = 8;
        tip.style.top = top + 'px';
        tip.style.left = left + 'px';
        tip.classList.add('show');
      });
      tip.style.top = top + 'px';
      tip.style.left = left + 'px';
    };
    const leave = () => this._hideConditionTooltip();
    el._condEnter = enter;
    el._condLeave = leave;
    el.addEventListener('mouseenter', enter);
    el.addEventListener('mouseleave', leave);
  },

  /* ---- ITEM-GRANTED ADVANTAGE ---- */
  // Green "advantage" glow on roll targets for each active custom item that grants it.
  _applyItemAdvantageGlows() {
    const fx = this._itemEffectsCache || this._activeItemEffects();
    const place = (a, type) => {
      const nm = a.name || 'Item';
      const glow = el => { if (el) this._applyCondGlow(el, type, `${type === 'adv' ? 'Adv' : 'Dis'}: ${nm}`); };
      if (a.roll === 'attack') { this.qsa('.atk-bonus-btn').forEach(btn => glow(btn)); glow(this.$('spellAttackBonus')); }
      else if (a.roll === 'initiative') glow(this.$('initiative'));
      else if (a.roll === 'save') (a.key === 'all' ? this.ABILITIES : [a.key]).forEach(ab => glow(this.$(`save-${ab}`)));
      else if (a.roll === 'skill') glow(this.$(`skill-${a.key}`));
      else if (a.roll === 'check') {
        const abils = a.key === 'all' ? this.ABILITIES : [a.key];
        this.SKILLS.filter(s => abils.includes(s.ability)).forEach(s => glow(this.$(`skill-${s.key}`)));
        // The plain ability check too (its modifier rolls one).
        abils.forEach(ab => glow(this.$(`${ab}-mod`)));
        if (abils.includes('dex')) glow(this.$('initiative'));
      }
    };
    // A feature's advantage on initiative (Ambush Master) glows the same way.
    this._classFx().initiativeAdvantage.forEach(name => place({ roll: 'initiative', name }, 'adv'));
    (fx.advantage || []).filter(a => !a.when).forEach(a => place(a, 'adv'));
    // A curse's disadvantage that always applies.
    (fx.disadvantage || []).filter(a => !a.when).forEach(a => place(a, 'dis'));
  },

  // Conditions an item gives you while it's on (a curse's): [{ cond, name }].
  _itemConditions() { return (this._itemEffectsCache || this._activeItemEffects()).conditions || []; },
  // Your conditions: those marked, and those an item gives you, unless you're immune to it.
  _activeConditions() {
    const marked = this.lv('conditions', []) || [];
    const fromItems = this._itemConditions().map(c => c.cond);
    if (!fromItems.length) return marked;
    const immune = new Set(this._conditionDefenses().filter(d => d.kind === 'imm').map(d => d.cond));
    return [...new Set([...marked, ...fromItems.filter(c => !immune.has(c))])];
  },

  // Names of active items giving disadvantage that always applies on a roll (a curse's).
  _itemDisadvantageSources(rollType, abilityKey, skillKey) {
    return ((this._itemEffectsCache || this._activeItemEffects()).disadvantage || [])
      .filter(a => !a.when && this._advFits(a, rollType, abilityKey, skillKey)).map(a => a.name || 'Item');
  },

  // Does an item's advantage (or disadvantage) fit this roll?
  _advFits(a, rollType, abilityKey, skillKey) {
    return (a.roll === 'attack' && rollType === 'attack')
      || (a.roll === 'initiative' && rollType === 'initiative')
      || (a.roll === 'save' && rollType === 'save' && (a.key === 'all' || a.key === abilityKey))
      || (a.roll === 'skill' && rollType === 'check' && a.key === skillKey)
      || (a.roll === 'check' && (rollType === 'check' || rollType === 'initiative') && (a.key === 'all' || a.key === abilityKey));
  },

  // Names of active items granting advantage that always applies on a specific roll (fed to
  // resolveRollMode), and a feature's advantage on initiative (Ambush Master). One that applies only
  // at a moment asks instead (_situationalOffers).
  _itemAdvantageSources(rollType, abilityKey, skillKey) {
    const adv = ((this._itemEffectsCache || this._activeItemEffects()).advantage || []).filter(a => !a.when);
    const out = adv.filter(a => this._advFits(a, rollType, abilityKey, skillKey)).map(a => a.name || 'Item');
    if (rollType === 'initiative') out.push(...this._classFx().initiativeAdvantage);
    return out;
  },

  /* ---- CONDITION-AWARE D20 ROLLING ---- */
  // Haste, marked on the hotbar: advantage on Dexterity saves.
  _hasteAdv(rollType, abilityKey) {
    return rollType === 'save' && abilityKey === 'dex' && typeof Hotbar !== 'undefined' && Hotbar.hasted?.() ? ['Haste'] : [];
  },

  _getConditionRollMode(rollType, abilityKey, skillKey, extraAdv = [], extraDis = []) {
    const active = this._activeConditions();
    const exhaustionLevel = this.lv('combat_exhaustion', 0);

    const res = ConditionRules.resolveRollMode({
      rollType, abilityKey, activeConditions: active,
      exhaustionLevel,
      extraAdvSources: [...this._itemAdvantageSources(rollType, abilityKey, skillKey), ...this._hasteAdv(rollType, abilityKey), ...extraAdv],
      extraDisSources: [...this._itemDisadvantageSources(rollType, abilityKey, skillKey), ...extraDis],
    });
    // Feral Senses: not seeing the target gives no disadvantage on the attack.
    const ignore = rollType === 'attack' ? this._classFx().attackIgnores.map(i => i.cond) : [];
    if (ignore.length && res.disSources.some(s => ignore.includes(s))) {
      res.disSources = res.disSources.filter(s => !ignore.includes(s));
      res.mode = res.advSources.length && res.disSources.length ? undefined : res.disSources.length ? 'disadvantage' : res.advSources.length ? 'advantage' : undefined;
    }
    return res;
  },

  // preset: what applies for certain (an attack's switches). A right-click's choice (Dice.pending) adds
  // its advantage or disadvantage, and any moment's bonus ticked with it (Natural Explorer's doubling).
  _conditionRollD20(label, modifier, rollType, abilityKey, callback, skillKey, preset = []) {
    const asked = Dice.takePending();
    const picked = [...preset, ...(asked?.extras || [])];
    const { mode, disSources, advSources, penalty } = this._getConditionRollMode(rollType, abilityKey, skillKey,
      [...picked.filter(o => o.adv).map(o => o.name), ...(asked?.mode === 'advantage' ? ['your choice'] : [])],
      asked?.mode === 'disadvantage' ? ['your choice'] : []);
    // Proficiency doubled (Natural Explorer) adds to the modifier, a die (Supernatural Defense) to the
    // roll, and the d20 counts as at least the highest floor that applies (Reliable Talent, Ear for Deceit).
    const adjMod = modifier + picked.reduce((sum, o) => sum + (o.bonus || 0), 0);
    const dice = picked.filter(o => o.dice);
    const reliable = this._reliableFor(rollType, skillKey);
    const floor = [...picked.filter(o => o.floor).map(o => ({ n: o.floor, name: o.name })), ...(reliable ? [{ n: 10, name: reliable }] : [])].sort((a, b) => b.n - a.n)[0];
    const extras = picked.map(o => (o.double ? `${o.name}: proficiency doubled` : o.dice ? `${o.name} +${o.dice}` : '')).filter(Boolean);
    label += extras.length ? ` (${extras.join(', ')})` : '';
    const finish = r => {
      let out = floor ? Dice.withFloor(r, floor.n, floor.name) : r;
      dice.forEach(o => {
        const d = Dice.rollDamageString(o.dice);
        out = { ...out, total: out.total + d.total, bonusDice: [...(out.bonusDice || []), { name: o.name, dice: o.dice, value: d.total }] };
      });
      return out;
    };
    if (Dice.manual) {
      const why = mode === 'disadvantage' ? disSources : mode === 'advantage' ? advSources : [];
      Dice.showManual(label, `d20${Dice._signedText(adjMod)}${dice.map(o => ` + ${o.dice}`).join('')}`, {
        mode: mode && mode !== 'normal' ? `${Dice.modeText(mode)}${why.length ? ` (${why.join(', ')})` : ''}`
          : advSources.length && disSources.length ? `Normal: advantage (${advSources.join(', ')}) and disadvantage (${disSources.join(', ')}) cancel` : '',
        note: [penalty > 0 ? `Includes −${penalty} from exhaustion.` : '', floor ? `${floor.name}: a d20 roll of ${floor.n - 1} or lower counts as ${floor.n}.` : ''].filter(Boolean).join(' '),
      });
      return;
    }

    // Check if any condition has a rollPrompt (needs DM confirmation)
    const active = this._activeConditions();
    const promptConditions = active
      .filter(c => ConditionRules.CONDITIONS[c]?.rollPrompt)
      .filter(c => {
        // Only show prompt if this condition actually affects this roll type
        const fx = ConditionRules.CONDITIONS[c].effects;
        if (rollType === 'attack' && (fx.attackRolls === 'disadvantage' || fx.attackRolls === 'auto-fail')) return true;
        if (rollType === 'check' && fx.abilityChecks === 'disadvantage') return true;
        if (rollType === 'save') {
          if (abilityKey === 'str' && fx.strSaves) return true;
          if (abilityKey === 'dex' && fx.dexSaves) return true;
        }
        return false;
      });

    if (promptConditions.length > 0 && mode === 'disadvantage') {
      // Show DM confirmation popup
      const promptText = promptConditions.map(c => ConditionRules.CONDITIONS[c].rollPrompt).join('\n\n');
      this._showConditionRollPopup(label, adjMod, promptText, mode, callback, finish);
      return;
    }

    // No prompt needed — roll directly
    const result = finish(Dice.rollD20(adjMod, mode));
    const modeLabel = mode === 'disadvantage' ? ` (Disadv: ${disSources.join(', ')})` :
                      mode === 'advantage' ? ` (Adv: ${advSources.join(', ')})` :
                      advSources.length && disSources.length ? ` (Adv: ${advSources.join(', ')} and Disadv: ${disSources.join(', ')} cancel)` : '';
    const penaltyLabel = penalty > 0 ? ` [−${penalty} Exhaustion]` : '';
    Dice.showResult(label + modeLabel + penaltyLabel, result);
    if (callback) callback(result);
  },

  _showConditionRollPopup(label, modifier, promptText, _mode, callback, adjust = r => r) {
    document.querySelector('.condition-roll-popup-backdrop')?.remove();

    const backdrop = document.createElement('div');
    backdrop.className = 'condition-roll-popup-backdrop';

    const popup = document.createElement('div');
    popup.className = 'condition-roll-popup';
    popup.innerHTML = `
      <div class="condition-roll-popup-title">${label}</div>
      <div class="condition-roll-popup-text">${promptText.replace(/\n/g, '<br>')}</div>
      <div class="condition-roll-popup-actions">
        <button class="btn condition-roll-btn-normal">Roll Normally</button>
        <button class="btn btn-primary condition-roll-btn-dis">Roll with Disadvantage</button>
      </div>`;

    backdrop.appendChild(popup);
    document.body.appendChild(backdrop);
    requestAnimationFrame(() => backdrop.classList.add('show'));

    const doRoll = (rollMode) => {
      backdrop.classList.remove('show');
      setTimeout(() => backdrop.remove(), 200);
      const result = adjust(Dice.rollD20(modifier, rollMode));
      const modeLabel = rollMode === 'disadvantage' ? ' (Disadv)' : '';
      Dice.showResult(label + modeLabel, result);
      if (callback) callback(result);
    };

    popup.querySelector('.condition-roll-btn-normal').addEventListener('click', () => doRoll(undefined));
    popup.querySelector('.condition-roll-btn-dis').addEventListener('click', () => doRoll('disadvantage'));
    // Close on backdrop click
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) { backdrop.classList.remove('show'); setTimeout(() => backdrop.remove(), 200); }
    });
  },

  // A passive score is 10 + the check bonus. Advantage on the check adds 5 and disadvantage takes 5
  // off (PHB, Passive Checks); with both they cancel, as on the roll.
  _renderPassives() {
    Object.entries(this._passiveBase || {}).forEach(([skill, p]) => {
      const el = this.$(p.id);
      if (!el) return;
      const ability = this.SKILLS.find(s => s.key === skill)?.ability;
      const { mode, advSources, disSources } = this._getConditionRollMode('check', ability, skill);
      const shift = mode === 'advantage' ? 5 : mode === 'disadvantage' ? -5 : 0;
      const parts = [...p.parts];
      const value = p.value + shift;
      if (shift > 0) parts.push({ label: 'Advantage', value: 5, note: advSources.join(', ') });
      if (shift < 0) parts.push({ label: 'Disadvantage', value: -5, note: disSources.join(', ') });
      if (!mode && advSources.length && disSources.length) parts.push({ label: 'Advantage and disadvantage', value: 0, note: `${[...advSources, ...disSources].join(', ')}: they cancel` });
      el.textContent = value;
      this._setCalcTip(el, { title: `Passive ${p.name}`, subtitle: `10 + ${p.name} check bonus`, parts, total: value, totalFormatted: String(value), signedTotal: false });
      if (advSources.length) this._applyCondGlow(el, 'adv', `Adv: ${advSources.join(', ')} (+5 to the passive score)`);
      if (disSources.length) this._applyCondGlow(el, 'dis', `Disadv: ${disSources.join(', ')} (−5 to the passive score)`);
    });
  },

  // The portrait in the hero banner: the Chronicle picture, or the name's first letter.
  _renderHeroPortrait() {
    const img = this.$('hero-portrait-img');
    const initial = this.$('hero-portrait-initial');
    if (!img || !initial) return;
    const data = this.lv('portraitData', '');
    img.hidden = !data;
    if (data) img.src = data; else img.removeAttribute('src');
    initial.textContent = data ? '' : ((this.lv('charName', '') || '').trim()[0] || '?').toUpperCase();
  },

  // ---- SAVE DC TILE ----
  // Every DC this character can ask for: one per spellcasting ability, then features with their own DC.
  _dcOptions() {
    const opts = [];
    const add = (key, label, ability, dc, attack = null) => { if (!opts.some(o => o.key === key)) opts.push({ key, label, ability, dc, attack }); };
    const spellOpt = (ability, label) => {
      if (!ability) return;
      const s = CastRolls.spellStats({ featSpellAbility: ability });
      add('spell:' + ability, label, ability, s.dc, s.attack);
    };
    const classes = this._characterClasses();
    const classAb = (this.lv('spellcastingAbility', '') || '').toLowerCase();
    const casters = this._casterClasses();
    if (classAb) spellOpt(classAb, casters[0] ? `${casters[0].className} spells` : 'Spells');
    casters.slice(1).forEach(c => spellOpt(this._classCastingAbility(c), `${c.className} spells`));
    const spells = this.lv('charSpells', []) || [];
    if (spells.some(s => s.racial)) spellOpt((this.lv('racialSpellAbility', '') || '').toLowerCase(), 'Racial spells');
    spells.filter(s => s.featSpellAbility).forEach(s => spellOpt(s.featSpellAbility.toLowerCase(), `${s.featSource || 'Feat'} spells`));

    const prof = this._totalProfBonus();
    const mod = ab => this.getEffectiveMod(ab);
    const monk = classes.find(c => c.className === 'Monk');
    if (monk && monk.level >= 2) add('ki', 'Ki', 'wis', 8 + prof + mod('wis'));
    if (classes.some(c => c.className === 'Fighter' && /battle master/i.test(c.subclassName || ''))) {
      const ab = mod('dex') > mod('str') ? 'dex' : 'str';
      add('maneuvers', 'Maneuvers', ab, 8 + prof + mod(ab));
    }
    if (/dragonborn/i.test(this.lv('charRace', ''))) add('breath', 'Breath Weapon', 'con', 8 + prof + mod('con'));
    return opts;
  },

  // Kept with the character, but outside undo: it's a view choice, not an edit.
  _setDcKey(key) {
    if (!CharStore.activeData) return;
    CharStore.activeData.dcTileKey = key;
    CharStore.saveCharacter(CharStore.activeId, CharStore.activeData);
  },

  // Casting a spell with a save switches the tile to that spell's DC and names it.
  _noteCastDc(spellName, ability) {
    if (!this._dcOptions().some(o => o.key === 'spell:' + ability)) return;
    this._setDcKey('spell:' + ability);
    this._dcCastNote = spellName;
    this._renderDcTile(true);
  },

  _renderDcTile(fresh = false) {
    const tile = this.$('dc-tile');
    if (!tile) return;
    const opts = this._dcOptions();
    tile.hidden = !opts.length;
    tile.closest('.combat-grid')?.classList.toggle('no-dc', !opts.length);
    if (!opts.length) return;
    const pick = opts.find(o => o.key === this.lv('dcTileKey', '')) || opts[0];
    const many = opts.length > 1;
    this.$('dc-tile-value').textContent = `DC ${pick.dc}`;
    // Which ability the DC uses, beside the attack bonus or the spell just cast.
    const note = pick.key.startsWith('spell:') && this._dcCastNote;
    const lead = note || (pick.attack !== null ? `${this.fmtMod(pick.attack)} to hit` : '');
    const abilityName = this.ABILITY_NAMES[pick.ability] || '';
    this.$('dc-tile-sub').textContent = [lead, abilityName].filter(Boolean).join(' · ');
    this.$('dc-tile-label').textContent = pick.label;
    // More than one: the card lets you choose which to show.
    tile.classList.toggle('has-menu', many);
    this.$('dc-tile-btn').title = many ? 'Your save DCs: choose which to show' : `${pick.label} save DC: how it is worked out`;
    if (fresh) {
      tile.classList.remove('is-fresh');
      void tile.offsetWidth;
      tile.classList.add('is-fresh');
    }
  },

  // ---- The stat list's cards ----
  // Every row (Initiative, Speed, Proficiency, the save DC) opens a card under it: what the number
  // is for, what makes it, and anything to change. Initiative's number itself still rolls.
  _initStatRows() {
    document.querySelectorAll('.combat-grid .stat-row').forEach(row => {
      row.addEventListener('click', e => {
        if (e.target.closest('#initiative')) return;
        this._toggleStatCard(row.dataset.stat);
      });
    });
    if (this._statCardWired) return;
    this._statCardWired = true;
    document.addEventListener('pointerdown', e => {
      const card = this.$('stat-card');
      if (card && !card.contains(e.target) && !e.target.closest?.('.stat-row')) this._closeStatCard();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && this.$('stat-card')) this._closeStatCard({ focus: true }); });
    // A resize (a phone's keyboard coming up, say) keeps it with its row.
    window.addEventListener('resize', () => this._placeStatCard());
  },

  _toggleStatCard(stat) {
    if (this.$('stat-card')?.dataset.stat === stat) this._closeStatCard({ focus: true });
    else this._openStatCard(stat);
  },

  _closeStatCard({ focus = false } = {}) {
    const card = this.$('stat-card');
    if (!card) return;
    const row = document.querySelector(`.combat-grid .stat-row[data-stat="${card.dataset.stat}"]`);
    card.remove();
    row?.classList.remove('is-open');
    const btn = row?.querySelector('.stat-open');
    btn?.setAttribute('aria-expanded', 'false');
    if (focus) btn?.focus();
  },

  _openStatCard(stat) {
    this._closeStatCard();
    const row = document.querySelector(`.combat-grid .stat-row[data-stat="${stat}"]`);
    if (!row) return;
    const card = document.createElement('div');
    card.id = 'stat-card';
    card.className = `stat-card stat-card--${stat}`;
    card.dataset.stat = stat;
    card.setAttribute('role', 'dialog');
    card.tabIndex = -1;
    // The row's emblem heads the card.
    const emblem = getComputedStyle(row).getPropertyValue('--fx-emblem').trim();
    if (emblem) card.style.setProperty('--fx-emblem', emblem);
    document.body.appendChild(card);
    row.classList.add('is-open');
    row.querySelector('.stat-open')?.setAttribute('aria-expanded', 'true');
    this._fillStatCard();
    card.addEventListener('click', e => this._statCardClick(e));
    card.addEventListener('change', e => this._statCardInput(e));
    card.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.sc-step input')) { e.preventDefault(); this._statCardInput(e); } });
    this._placeStatCard();
    (card.querySelector('[data-autofocus]') || card.querySelector('button, input') || card).focus({ preventScroll: true });
  },

  // Under its row, or above it near the bottom of the screen; kept on screen.
  _placeStatCard() {
    const card = this.$('stat-card');
    const row = card && document.querySelector(`.combat-grid .stat-row[data-stat="${card.dataset.stat}"]`);
    if (!row) return;
    const r = row.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const left = Math.min(Math.max(8, r.left), vw - card.offsetWidth - 8);
    let top = r.bottom + 6;
    if (top + card.offsetHeight > window.innerHeight - 8 && r.top - card.offsetHeight - 6 > 8) top = r.top - card.offsetHeight - 6;
    card.style.left = `${left + window.scrollX}px`;
    card.style.top = `${top + window.scrollY}px`;
  },

  // The card's insides, drawn again after each change (keeping focus where it was).
  _fillStatCard(focusSel) {
    const card = this.$('stat-card');
    if (!card) return;
    const { title, html } = this._statCardHtml(card.dataset.stat);
    card.setAttribute('aria-label', title);
    card.innerHTML = html;
    if (card.style.top) this._placeStatCard();
    if (focusSel) card.querySelector(focusSel)?.focus({ preventScroll: true });
  },

  _statCardHtml(stat) {
    const esc = v => SpellPopup._esc(String(v));
    const sign = n => this.fmtMod(n);
    const head = (title, value, sub = '') => `<div class="sc-head"><span class="sc-emblem" aria-hidden="true"></span><div class="sc-title"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div><span class="sc-value">${value}</span></div>`;
    const about = text => `<p class="sc-about">${text}</p>`;
    const parts = list => list.length ? `<ul class="sc-parts">${list.map(p => `<li><span>${esc(p.label)}${p.note ? `<small>${esc(p.note)}</small>` : ''}</span><b>${esc(p.value)}</b></li>`).join('')}</ul>` : '';
    const stepper = (key, label, value, note, step, unit = '') => `<div class="sc-step" data-step="${key}" data-by="${step}"><span class="sc-step-label">${esc(label)}${note ? `<small>${esc(note)}</small>` : ''}</span>`
      + `<span class="sc-step-ctl"><button type="button" data-d="-1" aria-label="${esc(label)}: ${step} less">−</button><input type="number" value="${value}" step="${step}" aria-label="${esc(label)}">${unit ? `<span class="sc-unit">${unit}</span>` : ''}<button type="button" data-d="1" aria-label="${esc(label)}: ${step} more">+</button></span></div>`;

    if (stat === 'init') {
      const el = this.$('initiative');
      const bd = el?._calcBreakdown || { parts: [], total: 0, totalFormatted: '+0' };
      const misc = parseInt(this.lv('initiativeMisc', 0)) || 0;
      const fx = el?._condEffect;
      return {
        title: 'Initiative',
        html: head('Initiative', bd.totalFormatted)
          + about('Who acts first in a fight. Everyone rolls a d20 and adds this; the highest goes first.')
          + parts(bd.parts.filter(p => p.label !== 'Other bonus').map(p => ({ ...p, value: sign(p.value) })))
          + stepper('init', 'Other bonus', misc, 'Something the sheet doesn\'t add itself. Features like Dread Ambusher are in already.', 1)
          + (fx ? `<p class="cond-line is-${fx.type}">${esc(fx.text)}</p>` : '')
          + `<button type="button" class="sc-action" data-act="roll" data-autofocus><span class="sc-d20" aria-hidden="true"></span>Roll initiative <b>${esc(bd.totalFormatted)}</b></button>`,
      };
    }
    if (stat === 'speed') {
      const s = this._speedInfo();
      const changes = s.bonuses.map(b => ({ label: b.name, value: `${b.value > 0 ? '+' : '−'}${Math.abs(b.value)} ft` }));
      return {
        title: 'Speed',
        html: head('Speed', `${s.effective}<small>ft</small>`, s.effective !== s.base ? `Walking ${s.base} ft` : '')
          + about('How far you can move on your turn. You can split it up, before and after your action.')
          + stepper('speed', 'Walking speed', s.base, 'Your race sets it.', 5, 'ft')
          + parts(changes)
          + (s.other.length ? `<p class="sc-note sc-other-speeds">${s.other.map(o => `${o.kind} ${o.value} ft`).join(' · ')}, from ${esc(s.otherFrom)}: the same as your walking speed.</p>` : '')
          + (s.cond ? `<p class="cond-line is-pen">Speed ${s.cond.type === 'zero' ? 'is 0' : 'is halved'} (${esc(s.cond.sources.join(', '))}).</p>` : ''),
      };
    }
    if (stat === 'prof') {
      const level = this.totalLevel();
      const pb = this._totalProfBonus();
      const base = Math.floor((level - 1) / 4) + 2;
      const tiers = [[1, 4], [5, 8], [9, 12], [13, 16], [17, 20]];
      const next = tiers.find(([a]) => a > level);
      return {
        title: 'Proficiency bonus',
        html: head('Proficiency bonus', sign(pb), `Level ${level}`)
          + about('Added to every roll you are trained in: attacks with weapons you are proficient with, your proficient saves and skills, and your spell attacks and save DCs.')
          + `<div class="sc-tiers">${tiers.map(([a, b], i) => `<span class="${level >= a && level <= b ? 'is-now' : ''}"><b>+${i + 2}</b><small>Lv ${a}–${b}</small></span>`).join('')}</div>`
          + (pb !== base ? parts([{ label: 'From items', value: sign(pb - base) }]) : '')
          + `<p class="sc-note">${next ? `It rises to +${base + 1} at level ${next[0]}.` : 'This is as high as it goes.'}</p>`,
      };
    }
    if (stat === 'dc') {
      const opts = this._dcOptions();
      const pick = opts.find(o => o.key === this.lv('dcTileKey', '')) || opts[0];
      if (!pick) return { title: 'Save DC', html: '' };
      const prof = this._totalProfBonus();
      const mod = this.getEffectiveMod(pick.ability);
      const ab = this.ABILITY_NAMES[pick.ability] || '';
      const extra = pick.dc - (8 + prof + mod);
      return {
        title: `${pick.label} save DC`,
        html: head(`${pick.label}`, `DC ${pick.dc}`, pick.attack !== null ? `${sign(pick.attack)} to hit` : ab)
          + about('When a creature resists one of your spells or abilities, it rolls a save and needs this number or more.')
          + `<p class="sc-formula">8 <small>base</small> + ${prof} <small>proficiency</small> ${mod < 0 ? '−' : '+'} ${Math.abs(mod)} <small>${esc(ab)}</small>${extra ? ` ${extra < 0 ? '−' : '+'} ${Math.abs(extra)} <small>items</small>` : ''} = <b>${pick.dc}</b></p>`
          + (pick.attack !== null ? `<p class="sc-note">Spell attacks: d20 ${sign(pick.attack)} (proficiency and ${esc(ab)}).</p>` : '')
          + (opts.length > 1 ? `<span class="sc-label">Show on the sheet</span><div class="sc-opts" role="radiogroup" aria-label="Which save DC to show">${opts.map(o => `<button type="button" class="sc-opt${o === pick ? ' is-on' : ''}" role="radio" aria-checked="${o === pick}" data-key="${esc(o.key)}"${o === pick ? ' data-autofocus' : ''}><i class="sc-radio" aria-hidden="true"></i><span>${esc(o.label)}<small>${esc(this.ABILITY_NAMES[o.ability] || '')}${o.attack !== null ? ` · ${sign(o.attack)} to hit` : ''}</small></span><b>DC ${o.dc}</b></button>`).join('')}</div>` : ''),
      };
    }
    return { title: '', html: '' };
  },

  _statCardClick(e) {
    const card = this.$('stat-card');
    if (!card) return;
    if (e.target.closest('[data-act="roll"]')) {
      this._closeStatCard();
      this.$('initiative')?.click();
      return;
    }
    const opt = e.target.closest('.sc-opt');
    if (opt) {
      this._setDcKey(opt.dataset.key);
      this._dcCastNote = null;
      this._renderDcTile(true);
      this._fillStatCard(`.sc-opt[data-key="${opt.dataset.key}"]`);
      return;
    }
    const d = e.target.closest('.sc-step-ctl button')?.dataset.d;
    if (d) {
      const step = e.target.closest('.sc-step');
      const input = step.querySelector('input');
      input.value = (parseInt(input.value) || 0) + Number(d) * Number(step.dataset.by);
      this._statCardInput({ target: input }, `.sc-step[data-step="${step.dataset.step}"] button[data-d="${d}"]`);
    }
  },

  // A stepper's number: Initiative's other bonus, or walking speed (in feet, never below 0).
  _statCardInput(e, focusSel) {
    const step = e.target.closest?.('.sc-step');
    if (!step) return;
    const n = parseInt(e.target.value) || 0;
    if (step.dataset.step === 'init') {
      this.sv('initiativeMisc', n);
      this.recalcAll();
    } else if (step.dataset.step === 'speed') {
      const speed = this.$('speed');
      speed.value = Math.max(0, n);
      speed.dispatchEvent(new Event('input', { bubbles: true }));
      speed.dispatchEvent(new Event('change', { bubbles: true }));
      this.recalcAll();
    }
    this._fillStatCard(focusSel || `.sc-step[data-step="${step.dataset.step}"] input`);
  },

  // Heavy armor whose Strength the character doesn't have: 10 feet less speed (PHB p.144), unless the
  // race's speed isn't reduced by heavy armor (a dwarf's). { name, strength } or null.
  _heavyArmorSlowdown() {
    const body = (this.lv('inventory', []) || []).find(i => i.equipped && i.category === 'armor' && !this._isShield(i) && String(i.typeCode || '').toUpperCase() === 'HA');
    if (!body) return null;
    const data = (DndData.allItems || []).find(i => i.name.toLowerCase() === String(body.name || '').toLowerCase());
    const need = parseInt(body.strength ?? data?.strength) || 0;
    if (!need || this.getEffectiveAbilityScore('str') >= need) return null;
    const label = this.lv('charRace', '');
    const info = label && typeof getRaceInfo === 'function' ? getRaceInfo(label) : null;
    if (info && /not reduced by wearing heavy armor/i.test(info.traits || '')) return null;
    return { name: body.name, strength: need };
  },

  // Walking speed, what feats and items add, and what conditions do to it now.
  _speedInfo() {
    const base = parseInt(this.$('speed')?.value) || 30;
    const itemSpeed = (this._itemEffectsCache || this._activeItemEffects()).sources?.speed || [];
    const cfx = this._classFx();
    const heavy = this._heavyArmorSlowdown();
    const bonuses = [...(typeof FeatRules !== 'undefined' ? FeatRules.sheetEffects(this.lv('feats', [])).speed : []), ...cfx.speed, ...itemSpeed,
      ...(heavy ? [{ name: `${heavy.name} (needs Strength ${heavy.strength})`, value: -10 }] : [])];
    const withBonus = Math.max(0, base + bonuses.reduce((sum, b) => sum + b.value, 0));
    const cond = ConditionRules.getStatEffects(this._activeConditions(), this.lv('combat_exhaustion', 0)).speed || null;
    const effective = cond ? (cond.type === 'zero' ? 0 : Math.floor(withBonus / 2)) : withBonus;
    // Climbing and swimming speeds equal to the walking speed (Roving).
    const other = cfx.climbSwim.length ? [{ kind: 'Climb', value: effective }, { kind: 'Swim', value: effective }] : [];
    return { base, bonuses, cond, effective, other, otherFrom: cfx.climbSwim.join(', ') };
  },

  // The bar under the hit points. Temporary hit points lie over it as a shield that starts where
  // the hit points end (or ends at the bar's end when there isn't room), with their number beside.
  // Exhaustion of level 4 or more halves the hit point maximum (2014 rules).
  _hpHalved() { return (parseInt(this.lv('combat_exhaustion', 0)) || 0) >= 4; },
  // The hit point maximum right now: the stored one, or half of it (rounded down) while halved.
  // The stored one stays as it was, so it comes back when the exhaustion goes.
  hpMaxNow() {
    const base = parseInt(this.lv('hpMax', 0)) || 0;
    return this._hpHalved() && base > 0 ? Math.max(1, Math.floor(base / 2)) : base;
  },
  // What a Long Rest fills hit points to: the maximum once it has taken a level of exhaustion away.
  _hpMaxAfterLongRest() {
    const base = parseInt(this.lv('hpMax', 0)) || 0;
    return (parseInt(this.lv('combat_exhaustion', 0)) || 0) - 1 >= 4 && base > 0 ? Math.max(1, Math.floor(base / 2)) : base;
  },
  // While halved, Max shows the halved maximum and can't be changed (Manage HP still changes the
  // real one), and hit points above it are lost.
  _syncHpMaxShown() {
    const el = this.$('hpMax');
    if (!el) return;
    const halved = this._hpHalved();
    const was = el.dataset.halved === '1';
    if (halved) el.value = this.hpMaxNow();
    else if (was) el.value = parseInt(this.lv('hpMax', 0)) || 0;
    el.dataset.halved = halved ? '1' : '';
    el.readOnly = halved;
    el.closest('.spin-wrap')?.querySelectorAll('.spin-btn').forEach(b => { b.disabled = halved; });
    if (halved) {
      const max = this.hpMaxNow();
      if ((parseInt(this.lv('hpCurrent', 0)) || 0) > max) {
        this.sv('hpCurrent', max);
        const cur = this.$('hpCurrent');
        if (cur) cur.value = max;
      }
    }
    if (halved !== was) this._refreshHpBar();
  },

  _refreshHpBar() {
    const fill = this.$('hp-bar-fill');
    if (!fill) return;
    const cur = parseInt(this.lv('hpCurrent', 0)) || 0;
    const max = this.hpMaxNow();
    const temp = parseInt(this.lv('hpTemp', 0)) || 0;
    const share = max > 0 ? Math.min(1, cur / max) : 0;
    // A loss drops the bar and its ghost drains after it; a gain shows its ghost first and the
    // bar fills up to it. (Not on the first draw, which has nothing to grow from.)
    // A redraw with no change (healing draws twice) leaves the direction as it was.
    const was = fill.style.width === '' ? null : parseFloat(fill.style.width);
    if (was === null || Math.abs(share * 100 - was) > 0.01) this.$('hp-bar')?.classList.toggle('is-gaining', was !== null && share * 100 > was);
    fill.style.width = `${share * 100}%`;
    const trail = this.$('hp-bar-trail');
    if (trail) trail.style.width = `${share * 100}%`;
    const box = fill.closest('.hp-box');
    box?.classList.toggle('has-temp', temp > 0);
    // The maximum, and any temporary hit points, show beside the number inside the bar.
    const curBox = box?.querySelector('.hp-current-box');
    if (curBox) {
      if (max > 0) curBox.dataset.max = max; else delete curBox.dataset.max;
      let badge = curBox.querySelector('.hp-temp-badge');
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'hp-temp-badge';
        badge.setAttribute('aria-hidden', 'true');
        curBox.appendChild(badge);
      }
      badge.textContent = temp > 0 ? `+${temp}` : '';
      badge.hidden = !(temp > 0);
    }
    // Back above 0, by any healing: the death saves go back to zero.
    if (cur > 0) this._clearDeathSaves?.();
    this._drawDeathState?.();
    window.FX?.hp(cur, max, temp);
    fill.classList.toggle('is-low', share <= 0.25);
    fill.classList.toggle('is-hurt', share > 0.25 && share <= 0.5);
    // The lines across the bar mark hit points in even steps (5 each; more for a big pool, 1 for a
    // small one), on the same scale as the health and the shield, so their ends meet a line.
    const hpBar = this.$('hp-bar');
    if (hpBar && max > 0) {
      const step = max < 20 ? 1 : ([5, 10, 25, 50, 100].find(s => max / s <= 20) || 100);
      hpBar.style.setProperty('--hp-tick', `${(step / max) * 100}%`);
      hpBar.dataset.hpStep = step;
    }
    const tempBar = this.$('hp-bar-temp');
    if (tempBar) {
      const part = temp > 0 && max > 0 ? Math.min(1, temp / max) : 0;
      tempBar.style.left = `${Math.max(0, Math.min(share, 1 - part)) * 100}%`;
      tempBar.style.width = `${part * 100}%`;
    }
    this.$('hp-bar')?.setAttribute('aria-label', `${cur} of ${max} hit points${temp ? `, plus ${temp} temporary` : ''}`);
  },

  // What the active conditions do right now, one line per effect: { kind, text }. The kind is
  // dis (a disadvantage, or advantage against you), fail (an automatic failure), adv, or pen (speed
  // or hit points). Without sources, a line leaves out which conditions cause it (for one chip's card).
  _conditionEffects(active, exhaustionLevel, { sources = true } = {}) {
    const fx = ConditionRules.getStatEffects(active, exhaustionLevel);
    const groups = new Map();
    const add = (type, what, from) => {
      const key = type + '|' + from.join(', ');
      if (!groups.has(key)) groups.set(key, { type, what: [], from });
      groups.get(key).what.push(what);
    };
    const HOW = { disadvantage: 'Disadvantage on', advantage: 'Advantage on', 'auto-fail': 'Automatically fail' };
    const KIND = { disadvantage: 'dis', advantage: 'adv', 'auto-fail': 'fail' };
    if (fx.attackRolls) add(fx.attackRolls.type, 'attack rolls', fx.attackRolls.sources);
    if (fx.abilityChecks) add(fx.abilityChecks.type, 'ability checks', fx.abilityChecks.sources);
    const NAMES = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
    Object.entries(fx.saves).forEach(([ab, s]) => add(s.type, `${NAMES[ab]} saves`, s.sources));
    const tail = from => sources ? ` (${from.join(', ')}).` : '.';
    const lines = [...groups.values()].map(g => {
      // All six saves read as one.
      const saves = g.what.filter(w => / saves$/.test(w));
      const what = saves.length === 6 ? [...g.what.filter(w => !/ saves$/.test(w)), 'saving throws'] : g.what;
      return { kind: KIND[g.type], text: `${HOW[g.type]} ${what.join(', ').replace(/, ([^,]*)$/, ' and $1')}${tail(g.from)}` };
    });
    if (fx.attacksAgainst) lines.push({ kind: 'dis', text: `Attacks against you have advantage${tail(fx.attacksAgainst.sources)}` });
    if (fx.speed) lines.push({ kind: 'pen', text: `Speed ${fx.speed.type === 'zero' ? 'is 0' : 'is halved'}${tail(fx.speed.sources)}` });
    if (fx.hpMaxHalved) lines.push({ kind: 'pen', text: `Hit point maximum is halved${tail(['Exhaustion'])}` });
    return lines;
  },

  // The chips for what's active. What each one does is in its card (on hover, focus or a tap), so the
  // box keeps its size however many there are.
  _renderConditionStatus() {
    const host = this.$('conditions-active');
    if (!host) return;
    if (this._cardChip) this._hideConditionTooltip();
    const esc = v => SpellPopup._esc(v);
    const active = this.lv('conditions', []);
    const customs = this.lv('customConditions', []).filter(c => c.active);
    const exhaustion = this.lv('combat_exhaustion', 0);
    const chip = (name, data, cls = '', label = esc(name)) => `<span class="cond-chip${cls}" data-chip-name="${esc(name)}"><button type="button" class="cond-chip-name">${label}</button><button type="button" class="cond-chip-x" ${data} aria-label="Remove ${esc(name)}">&times;</button></span>`;
    const all = this._activeConditions();
    const fromItems = this._itemConditions().filter((c, i, list) => !active.includes(c.cond) && all.includes(c.cond) && list.findIndex(x => x.cond === c.cond) === i);
    host.innerHTML = [
      ...active.map(c => chip(c, `data-remove="${esc(c)}"`)),
      ...fromItems.map(c => `<span class="cond-chip cond-chip--item" data-chip-name="${esc(c.cond)}" data-from="${esc(c.name)}" title="${esc(`From ${c.name}`)}"><button type="button" class="cond-chip-name">${esc(c.cond)}</button></span>`),
      ...customs.map(c => chip(c.name, `data-remove-custom="${esc(c.name)}"`, ' cond-chip--custom')),
      ...(exhaustion ? [chip(`Exhaustion ${exhaustion}`, 'data-remove-exhaustion="1"', ' cond-chip--exh', `Exhaustion <span class="cond-chip-lv">${exhaustion}</span>`)] : []),
    ].join('') || '<span class="cond-none">None. You\'re good.</span>';

    // Everything they do together, a line each, marked by kind. On screen the cards say it; this
    // list is for screen readers.
    const lines = this.$('conditions-effects');
    if (lines) {
      const list = this._conditionEffects(all, exhaustion);
      lines.innerHTML = list.map(l => `<span class="cond-line is-${l.kind}">${esc(l.text)}</span>`).join(' ');
      lines.hidden = !list.length;
    }
    this._fitConditionChips();
    if (host._wired) return;
    host._wired = true;
    // The cards: hover a chip, focus it, or tap it.
    const chipOf = t => t?.closest?.('.cond-chip');
    host.addEventListener('mouseover', e => { const c = chipOf(e.target); if (c && c !== this._cardChip) this._showChipCard(c); });
    host.addEventListener('mouseout', e => {
      const c = chipOf(e.target);
      if (c && !c.contains(e.relatedTarget) && !c.contains(document.activeElement)) this._hideConditionTooltip();
    });
    host.addEventListener('focusin', e => { const c = chipOf(e.target); if (c && c !== this._cardChip) this._showChipCard(c); });
    host.addEventListener('focusout', e => { if (this._cardChip && !this._cardChip.contains(e.relatedTarget)) this._hideConditionTooltip(); });
    host.addEventListener('keydown', e => { if (e.key === 'Escape' && this._cardChip) this._hideConditionTooltip(); });
    // The page's listeners go on once: the sheet (and this box) is rebuilt for each character.
    if (!this._condCardWired) {
      this._condCardWired = true;
      document.addEventListener('pointerdown', e => { if (this._cardChip && !chipOf(e.target)) this._hideConditionTooltip(); });
      window.addEventListener('scroll', () => { if (this._cardChip) this._hideConditionTooltip(); }, { passive: true, capture: true });
    }
    // Chips that would take more than two rows fold to their marks (the names stay in the cards).
    let width = 0;
    new ResizeObserver(() => { if (host.clientWidth !== width) { width = host.clientWidth; this._fitConditionChips(); } }).observe(host);
    host.addEventListener('click', e => {
      const name = e.target.closest('.cond-chip-name');
      if (name) { const c = chipOf(name); if (c !== this._cardChip) this._showChipCard(c); return; }
      const x = e.target.closest('.cond-chip-x');
      if (!x) return;
      if (x.dataset.remove) this.sv('conditions', this.lv('conditions', []).filter(c => c !== x.dataset.remove));
      else if (x.dataset.removeCustom) {
        const list = this.lv('customConditions', []);
        const found = list.find(c => c.name === x.dataset.removeCustom);
        if (found) found.active = false;
        this.sv('customConditions', list);
      } else this.sv('combat_exhaustion', 0);
      this._hideConditionTooltip();
      this._renderConditions();
      this.recalcAll();
      this.applyConditionEffects();
    });
  },

  // Fold the chips to their marks when they'd take more than two rows.
  _fitConditionChips() {
    const host = this.$('conditions-active');
    if (!host) return;
    host.classList.remove('is-dense');
    const chips = [...host.querySelectorAll('.cond-chip')];
    if (chips.length < 3) return;
    host.classList.toggle('is-dense', new Set(chips.map(c => c.offsetTop)).size > 2);
  },

  // A chip's card: what the condition does to the sheet right now, then its rule.
  _showChipCard(chip) {
    const esc = v => SpellPopup._esc(v);
    const name = chip.dataset.chipName;
    const exh = chip.classList.contains('cond-chip--exh');
    const custom = chip.classList.contains('cond-chip--custom');
    const level = exh ? this.lv('combat_exhaustion', 0) : 0;
    const now = custom ? [] : this._conditionEffects(exh ? [] : [name], level, { sources: false });
    const rule = exh ? this.EXHAUSTION_LEVELS.slice(1, level + 1).join('\n')
      : custom ? 'A condition you added. The sheet changes no numbers for it, so keep track of what it does yourself.'
      : ConditionRules.CONDITIONS[name]?.description || '';
    const onSheet = custom ? ''
      : `<span class="ct-label">On your sheet</span>${now.length
        ? now.map(l => `<span class="cond-line is-${l.kind}">${esc(l.text)}</span>`).join('')
        : '<span class="ct-none">No numbers change. Play it by the rule below.</span>'}`;
    const from = chip.dataset.from ? `<span class="ct-from">From ${esc(chip.dataset.from)}: it lasts while that's on you.</span>` : '';
    const tip = this._showConditionCard(chip, `<strong class="ct-name">${esc(name)}</strong>${from}${onSheet}${rule ? `<p class="ct-rule">${this._highlightConditionText(rule)}</p>` : ''}`);
    tip.classList.add('is-chip-card', exh ? 'is-exh' : custom ? 'is-custom' : 'is-cond');
    const icon = getComputedStyle(chip).getPropertyValue('--cond-ic').trim();
    if (icon) tip.style.setProperty('--cond-ic', icon);
    this._cardChip = chip;
    chip.querySelector('.cond-chip-name')?.setAttribute('aria-describedby', tip.id);
  },

  // D&D 2014 exhaustion ladder — effects are cumulative.
  EXHAUSTION_LEVELS: [
    '', // 0 — no effect
    'Level 1: Disadvantage on ability checks.',
    'Level 2: Speed halved.',
    'Level 3: Disadvantage on attack rolls and saving throws.',
    'Level 4: Hit point maximum halved.',
    'Level 5: Speed reduced to 0.',
    'Level 6: Death.',
  ],

  _renderConditions() {
    const el = this.$('conditions-grid');
    if (!el) return;
    const active = this.lv('conditions', []);
    const custom = this.lv('customConditions', []);

    el.innerHTML = '';

    // Standard conditions — 2-column table, always visible, click to toggle
    ConditionRules.CONDITION_LIST.forEach(cName => {
      const rule = ConditionRules.CONDITIONS[cName];
      const isActive = active.includes(cName);
      const cell = document.createElement('div');
      cell.className = 'cond-cell' + (isActive ? ' active' : '');
      cell.textContent = cName;
      cell.dataset.condition = cName;


      // Click to toggle
      const toggle = () => {
        const conds = this.lv('conditions', []);
        const idx = conds.indexOf(cName);
        if (idx >= 0) {
          // Turning off — only remove this one (implied ones stay, must be toggled individually)
          conds.splice(idx, 1);
        } else {
          // Turning on — also activate implied conditions
          conds.push(cName);
          ConditionRules.getImplied(cName).forEach(imp => {
            if (!conds.includes(imp)) conds.push(imp);
          });
        }
        this.sv('conditions', conds);
        this._renderConditions();
        this.applyConditionEffects();
      };
      // Immune to it (asked when it's clicked, as an item can change it): adding it asks first.
      cell.addEventListener('click', () => {
        const immune = this._conditionDefenses().find(d => d.cond === cName && d.kind === 'imm');
        if (immune && !this.lv('conditions', []).includes(cName) && typeof Dice !== 'undefined' && Dice.askOutcome) {
          const from = immune.sources.filter(s => s.from).map(s => s.from);
          Dice.askOutcome({ title: `You're immune to ${this._esc(this._condWords(cName))}`, text: `${from.length ? `From ${from.join(', ')}. ` : ''}It can't happen to you. Add it anyway?`, yes: 'Add it anyway', no: 'Leave it off' }, ok => { if (ok) toggle(); });
          return;
        }
        toggle();
      });

      // Tooltip on hover
      if (rule) {
        cell.addEventListener('mouseenter', (e) => this._showConditionTooltip(cName, rule.description, e));
        cell.addEventListener('mouseleave', () => this._hideConditionTooltip());
      }

      el.appendChild(cell);
    });
    this._markImmuneConditions();

    // Custom conditions
    custom.forEach(c => {
      const cell = document.createElement('div');
      cell.className = 'cond-cell cond-custom' + (c.active ? ' active' : '');
      cell.innerHTML = `<span title="${c.name}">${c.name}</span><button class="cond-custom-del" title="Delete">&times;</button>`;
      cell.addEventListener('click', (e) => {
        if (e.target.classList.contains('cond-custom-del')) return;
        const customs = this.lv('customConditions', []);
        const ci = customs.findIndex(x => x.name === c.name);
        if (ci >= 0) { customs[ci].active = !customs[ci].active; this.sv('customConditions', customs); }
        cell.classList.toggle('active');
        this.applyConditionEffects();
      });
      cell.querySelector('.cond-custom-del').addEventListener('click', (e) => {
        e.stopPropagation();
        const customs = this.lv('customConditions', []);
        const ci = customs.findIndex(x => x.name === c.name);
        if (ci >= 0) { customs.splice(ci, 1); this.sv('customConditions', customs); }
        this._renderConditions();
        this.applyConditionEffects();
      });
      el.appendChild(cell);
    });

    // Add custom button (always last)
    const addCell = document.createElement('div');
    addCell.className = 'cond-cell cond-add';
    addCell.textContent = '+ Custom';
    addCell.addEventListener('click', () => {
      addCell.innerHTML = '<input type="text" class="cond-add-input" placeholder="Name..." autofocus>';
      const inp = addCell.querySelector('input');
      inp.addEventListener('click', e => e.stopPropagation());
      inp.addEventListener('keydown', e => {
        if (e.key === 'Enter' && inp.value.trim()) {
          const name = inp.value.trim();
          const customs = this.lv('customConditions', []);
          if (!customs.some(x => x.name === name)) {
            customs.push({ name, active: true });
            this.sv('customConditions', customs);
          }
          this._renderConditions();
          this.applyConditionEffects();
        }
        if (e.key === 'Escape') this._renderConditions();
      });
      inp.addEventListener('blur', () => this._renderConditions());
      inp.focus();
    });
    el.appendChild(addCell);

    // ---- Exhaustion tracker ----
    const exhDiv = document.createElement('div');
    exhDiv.className = 'cond-exhaustion';

    const exhLabel = document.createElement('span');
    exhLabel.className = 'cond-exh-label';
    exhLabel.textContent = 'Exhaustion';
    exhDiv.appendChild(exhLabel);

    const exhPips = document.createElement('div');
    exhPips.className = 'cond-exh-pips';
    const currentLevel = this.lv('combat_exhaustion', 0);

    const EXHAUSTION_EFFECTS = this.EXHAUSTION_LEVELS;

    for (let i = 1; i <= 6; i++) {
      const pip = document.createElement('button');
      pip.className = 'cond-exh-pip' + (i <= currentLevel ? ' active' : '');
      pip.textContent = i;

      pip.addEventListener('click', () => {
        const cur = this.lv('combat_exhaustion', 0);
        const newLevel = cur === i ? i - 1 : i;
        this.sv('combat_exhaustion', newLevel);
        this._renderConditions();
        this.recalcAll();
      });

      // Tooltip on hover for current effect
      pip.addEventListener('mouseenter', (e) => {
        this._showConditionTooltip('Exhaustion', EXHAUSTION_EFFECTS[i], e);
      });
      pip.addEventListener('mouseleave', () => this._hideConditionTooltip());

      exhPips.appendChild(pip);
    }

    exhDiv.appendChild(exhPips);
    el.appendChild(exhDiv);
    this._renderConditionStatus();
  },

  _highlightSpellText(html) {
    // Damage types (red)
    html = html.replace(/\b(Fire|Cold|Lightning|Thunder|Acid|Poison|Necrotic|Radiant|Force|Psychic|Bludgeoning|Piercing|Slashing)\b(?:\s+damage)?/g,
      (match) => `<span class="spell-kw-dmg">${match}</span>`);
    // Healing keywords (green)
    html = html.replace(/\b(hit points?|regains?|heals?|healing|temporary hit points)\b/gi,
      '<span class="spell-kw-heal">$1</span>');
    // Conditions (purple)
    html = html.replace(/\b(Blinded|Charmed|Deafened|Frightened|Grappled|Incapacitated|Invisible|Paralyzed|Petrified|Poisoned|Prone|Restrained|Stunned|Unconscious|Exhaustion)\b/g,
      '<span class="spell-kw-cond">$1</span>');
    // Rest keywords (teal)
    html = html.replace(/\b(Short Rest|Long Rest|Dawn)\b/g,
      '<span class="spell-kw-rest">$1</span>');
    // Mechanical terms (gold)
    html = html.replace(/\b(saving throw|attack roll|spell attack|ability check|Advantage|Disadvantage|AC|Armor Class|spell save DC|concentration|ritual|bonus action|action|reaction|opportunity attack|difficult terrain|proficiency bonus|ability modifier|spell slot|cantrip)\b/gi,
      '<span class="spell-kw-mech">$1</span>');
    // Dice expressions (blue)
    html = html.replace(/\b(\d+d\d+(?:\s*\+\s*\d+)?)\b/g,
      '<span class="spell-kw-dice">$1</span>');
    // Distances and durations (blue)
    html = html.replace(/\b(\d+[\s-](?:feet|foot|ft|mile|miles|minutes?|hours?|rounds?))\b/gi,
      '<span class="spell-kw-dice">$1</span>');
    // Schools of magic (orange italic)
    html = html.replace(/\b(Abjuration|Conjuration|Divination|Enchantment|Evocation|Illusion|Necromancy|Transmutation)\b/g,
      '<span class="spell-kw-school">$1</span>');
    // Spell names (cyan) — match known spells from loaded data
    if (typeof DndData !== 'undefined' && DndData.spells) {
      if (!this._spellNamePattern) {
        const names = DndData.spells.map(s => s.name).filter(n => n.length > 3).sort((a, b) => b.length - a.length);
        const escaped = names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        this._spellNamePattern = new RegExp('\\b(' + escaped.join('|') + ')\\b', 'g');
      }
      html = html.replace(this._spellNamePattern, (match) => {
        // Don't double-wrap if already inside a span
        return `<span class="spell-kw-name">${match}</span>`;
      });
    }
    return html;
  },

  _highlightConditionText(text) {
    let html = text.replace(/\n/g, '<br>');
    // Negative keywords (red)
    html = html.replace(/\b(Disadvantage|automatically fails?|can't|cannot|Auto-fail)\b/gi,
      '<span class="cond-kw-bad">$1</span>');
    // Positive keywords (green)
    html = html.replace(/\b(Advantage|Resistance)\b/g,
      '<span class="cond-kw-good">$1</span>');
    // Mechanical keywords (gold)
    html = html.replace(/\b(Speed|Attack rolls?|saving throws?|ability checks?|Actions?|Bonus Actions?|Reactions?|Critical Hit|Incapacitated|Prone|D20 Tests?|Exhaustion level|Long Rest)\b/gi,
      '<span class="cond-kw-mech">$1</span>');
    // Numeric/dice values (cyan)
    html = html.replace(/\b(\d+ feet|\d+ times|factor of ten|within 5 feet)\b/gi,
      '<span class="cond-kw-num">$1</span>');
    return html;
  },

  _showConditionTooltip(name, text, event) {
    this._showConditionCard(event.target, `<strong>${name}</strong><br>${this._highlightConditionText(text)}`);
  },

  // The one condition card, under its anchor (or above it, near the bottom), kept on screen.
  _showConditionCard(anchor, html) {
    this._hideConditionTooltip();
    const tip = document.createElement('div');
    tip.className = 'condition-tooltip';
    tip.id = 'condition-tooltip-active';
    tip.setAttribute('role', 'tooltip');
    tip.innerHTML = html;
    document.body.appendChild(tip);

    const rect = anchor.getBoundingClientRect();
    let top = rect.bottom + 6;
    let left = rect.left;

    // Viewport clamp
    requestAnimationFrame(() => {
      const tipRect = tip.getBoundingClientRect();
      if (top + tipRect.height > window.innerHeight - 8) top = rect.top - tipRect.height - 6;
      if (left + tipRect.width > window.innerWidth - 8) left = window.innerWidth - tipRect.width - 8;
      if (left < 8) left = 8;
      tip.style.top = top + 'px';
      tip.style.left = left + 'px';
      tip.classList.add('show');
    });
    tip.style.top = top + 'px';
    tip.style.left = left + 'px';
    return tip;
  },

  _hideConditionTooltip() {
    document.getElementById('condition-tooltip-active')?.remove();
    this._cardChip?.querySelector('.cond-chip-name')?.removeAttribute('aria-describedby');
    this._cardChip = null;
  },

  // =============================================
  // HP CONTROLS & RESISTANCES / VULNERABILITIES
  // =============================================

  _GI_BASE: 'https://cdn.jsdelivr.net/gh/game-icons/icons@master/',

  DAMAGE_TYPES: [
    { key: 'slashing',            label: 'Slashing',    gi: 'lorc/quick-slash.svg',          color: '#6b6b6b' },
    { key: 'piercing',            label: 'Piercing',    gi: 'lorc/chained-arrow-heads.svg',  color: '#6b6b6b' },
    { key: 'bludgeoning',         label: 'Bludgeoning', gi: 'lorc/punch.svg',                color: '#6b6b6b' },
    { key: 'fire',                label: 'Fire',        gi: 'lorc/small-fire.svg',           color: '#c0522a',
      gradient: 'linear-gradient(145deg, #ff8c42 0%, #c0522a 55%, #7a1a00 100%)' },
    { key: 'slashing-magical',    label: 'Slashing',    gi: 'lorc/serrated-slash.svg',       color: '#7b5ea7', magical: true,
      gradient: 'linear-gradient(145deg, #b39ddb 0%, #7b5ea7 55%, #4a2c80 100%)' },
    { key: 'piercing-magical',    label: 'Piercing',    gi: 'lorc/fast-arrow.svg',           color: '#7b5ea7', magical: true,
      gradient: 'linear-gradient(145deg, #b39ddb 0%, #7b5ea7 55%, #4a2c80 100%)' },
    { key: 'bludgeoning-magical', label: 'Bludgeoning', gi: 'lorc/punch-blast.svg',          color: '#7b5ea7', magical: true,
      gradient: 'linear-gradient(145deg, #b39ddb 0%, #7b5ea7 55%, #4a2c80 100%)' },
    { key: 'cold',                label: 'Cold',        gi: 'lorc/beveled-star.svg',         color: '#3a88c5',
      gradient: 'linear-gradient(145deg, #c8eaf8 0%, #3a88c5 55%, #1a4f80 100%)' },
    { key: 'acid',                label: 'Acid',        gi: 'lorc/acid-blob.svg',            color: '#3d8b3d',
      gradient: 'linear-gradient(145deg, #8fd68f 0%, #3d8b3d 55%, #1a4f1a 100%)' },
    { key: 'radiant',             label: 'Radiant',     gi: 'lorc/sun.svg',                  color: '#c8960c',
      gradient: 'linear-gradient(145deg, #f5d060 0%, #c8960c 55%, #7a5500 100%)' },
    { key: 'lightning',           label: 'Lightning',   gi: 'lorc/lightning-tree.svg',       color: '#28388d',
      gradient: 'linear-gradient(145deg, #7b9fe8 0%, #28388d 55%, #0d1f5c 100%)' },
    { key: 'force',               label: 'Force',       gi: 'lorc/rolling-energy.svg',       color: '#8b2a2a',
      gradient: 'linear-gradient(145deg, #e06060 0%, #8b2a2a 55%, #4a0000 100%)' },
    { key: 'poison',              label: 'Poison',      gi: 'lorc/poison-bottle.svg',        color: '#7b3fa0',
      gradient: 'linear-gradient(145deg, #c090e0 0%, #7b3fa0 55%, #3e1060 100%)' },
    { key: 'necrotic',            label: 'Necrotic',    gi: 'lorc/dread-skull.svg',          color: '#9faf6c',
      gradient: 'linear-gradient(145deg, #d4e090 0%, #9faf6c 55%, #5a6f30 100%)' },
    { key: 'thunder',             label: 'Thunder',     gi: 'lorc/resonance.svg',            color: '#6a0dad',
      gradient: 'linear-gradient(145deg, #c070e8 0%, #6a0dad 55%, #35006e 100%)' },
    { key: 'psychic',             label: 'Psychic',     gi: 'lorc/brain.svg',                color: '#a04080',
      gradient: 'linear-gradient(145deg, #e090c0 0%, #a04080 55%, #5c1040 100%)' },
  ],

  _giCache: {},

  // Fetch all game-icons SVGs, strip the opaque background path, and cache transparent data URLs.
  // Re-renders the damage grid/summary once all are ready.
  async _loadGiIcons() {
    // The damage types' signs, and the pack on a weapon that isn't in hand.
    const unique = [...new Set([...this.DAMAGE_TYPES.map(dt => dt.gi), this._PACK_GI])];
    await Promise.all(unique.map(async gi => {
      if (this._giCache[gi]) return;
      try {
        const resp = await fetch(this._GI_BASE + gi);
        const text = await resp.text();
        // Remove the solid black background rect so the SVG has a transparent bg
        const transparent = text.replace(/<path d="M0 0h512v512H0z"\/>/g, '');
        this._giCache[gi] = 'data:image/svg+xml,' + encodeURIComponent(transparent);
      } catch {
        this._giCache[gi] = this._GI_BASE + gi; // fallback to original
      }
    }));
    this._buildDamageTypeGrid();
    this._updateResistSummary();
    this._packBadges();
  },

  _PACK_GI: 'delapouite/backpack.svg',
  // Puts the pack sign on the Not-in-hand badges once it's loaded (as a mask, it has to be the copy
  // without its square background; until then the badge shows a "!").
  _packBadges(root = document) {
    const url = this._giCache[this._PACK_GI];
    if (!url || !url.startsWith('data:')) return;
    root.querySelectorAll('.atk-unheld').forEach(b => { b.style.setProperty('--gi', `url('${url}')`); b.classList.add('has-sign'); });
  },

  _giIconHtml(dt, pillSize = false) {
    const cls = pillSize ? 'dmg-gi-icon dmg-gi-pill' : 'dmg-gi-icon';
    const url = this._giCache[dt.gi] || this._GI_BASE + dt.gi;
    // Darken dt.color ~50% for the icon tint so it contrasts against the button
    const hex = dt.color.replace('#', '');
    const r = Math.round(parseInt(hex.slice(0, 2), 16) * 0.5).toString(16).padStart(2, '0');
    const g = Math.round(parseInt(hex.slice(2, 4), 16) * 0.5).toString(16).padStart(2, '0');
    const b = Math.round(parseInt(hex.slice(4, 6), 16) * 0.5).toString(16).padStart(2, '0');
    const darkColor = `#${r}${g}${b}`;
    const spread = pillSize ? '-3px' : '-7px';
    return `<span class="dmg-gi-wrap" style="--gi-glow:${dt.color};--gi-spread:${spread}"><span class="${cls}" aria-label="${dt.label}" style="background-color:${darkColor};-webkit-mask-image:url('${url}');mask-image:url('${url}')"></span></span>`;
  },

  initHpControls() {
    this._loadGiIcons(); // fetch transparent SVG data URLs, then re-renders grid/summary
    this._buildDamageTypeGrid();
    this._updateResistSummary();

    // Damage, Heal and Temp HP. Pressed with no amount, the button waits for one: the field takes
    // its colour, and typing a number then Enter does what it was pressed for.
    const input = this.$('hp-action-amount');
    // Damage is a split button: the main half takes the damage in full, the small half asks for its
    // type first, so resistances, immunities and vulnerabilities count.
    const ACTIONS = {
      damage: amt => this._applyDamage(amt, null),
      'damage-type': amt => this._openDamageTypeModal(amt),
      heal: amt => this._applyHeal(amt),
      temp: amt => this._applyTempHP(amt),
    };
    const act = kind => {
      const amt = parseInt(input?.value) || 0;
      if (amt <= 0) { this._armHpAction(kind); return; }
      this._armHpAction(null);
      ACTIONS[kind](amt);
    };
    Object.keys(ACTIONS).forEach(kind => this.$(`btn-do-${kind}`)?.addEventListener('click', () => act(kind)));
    input?.addEventListener('keydown', e => {
      if (!this._hpArmed) return;
      if (e.key === 'Enter') { e.preventDefault(); act(this._hpArmed); }
      else if (e.key === 'Escape') { e.stopPropagation(); this._armHpAction(null); }
    });
    // Leaving the field stops the wait, unless it's to press one of the buttons.
    input?.addEventListener('blur', e => { if (!e.relatedTarget?.closest?.('#hp-actions-box .hp-action-btn')) this._armHpAction(null); });

    // Open resistance editor
    this.$('btn-edit-resistances')?.addEventListener('click', () => this._openResistEditor());

    // Damage modal close
    this.$('dmg-modal-close')?.addEventListener('click', () => this._closeDamageTypeModal());
    this.$('dmg-cancel-btn')?.addEventListener('click', () => this._closeDamageTypeModal());
    this.$('damage-type-modal')?.addEventListener('click', (e) => {
      if (e.target === this.$('damage-type-modal')) this._closeDamageTypeModal();
    });

    // Resistance editor modal
    this.$('resist-editor-close')?.addEventListener('click', () => this._closeResistEditor());
    this.$('resist-editor-done')?.addEventListener('click', () => this._closeResistEditor());
    this.$('resist-editor-modal')?.addEventListener('click', (e) => {
      if (e.target === this.$('resist-editor-modal')) this._closeResistEditor();
    });

    // Escape key closes whichever modal is open
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (this.$('damage-type-modal')?.style.display !== 'none') this._closeDamageTypeModal();
      if (this.$('resist-editor-modal')?.style.display !== 'none') this._closeResistEditor();
    });
  },

  // The button waiting for an amount ('damage', 'heal' or 'temp'), or none. The field and that
  // button take its colour and the field says what it's for; pressing the same button again, still
  // with no amount, nudges the field.
  _armHpAction(kind) {
    const input = this.$('hp-action-amount');
    if (!input) return;
    const again = !!kind && kind === this._hpArmed;
    this._hpArmed = kind || null;
    const LABELS = { damage: 'Damage', 'damage-type': 'By type', heal: 'Heal', temp: 'Temp HP' };
    const NAMES = { damage: 'damage', 'damage-type': 'damage, by type', heal: 'healing', temp: 'temporary hit points' };
    if (kind) input.dataset.armed = kind; else delete input.dataset.armed;
    input.placeholder = kind ? `${LABELS[kind]}…` : 'Amount';
    input.setAttribute('aria-label', kind ? `How much ${NAMES[kind]}? Press Enter to apply` : 'Amount of damage or healing');
    document.querySelectorAll('#hp-actions-box .hp-action-btn').forEach(b => b.classList.toggle('is-armed', !!kind && b.id === `btn-do-${kind}`));
    if (!kind) return;
    if (again) { input.classList.remove('is-nudged'); void input.offsetWidth; input.classList.add('is-nudged'); }
    input.focus();
  },

  // ---- Resistance Editor ----

  _openResistEditor() {
    const modal = this.$('resist-editor-modal');
    if (!modal) return;
    this._buildResistEditorGrid();
    modal.removeAttribute('hidden');
    modal.style.display = 'flex';
  },

  _closeResistEditor() {
    const modal = this.$('resist-editor-modal');
    if (modal) {
      modal.style.display = 'none';
      modal.setAttribute('hidden', '');
    }
    this._updateResistSummary();
  },

  // ---- How each kind of damage lands ----
  // One setting per damage type. Slashing, piercing and bludgeoning can also be resisted only
  // when the hit isn't magical (Stoneskin, many monsters). Plain resistance (a barbarian's Rage)
  // covers magic weapons too, as the 2014 rules have it.
  _RESIST_STATES: [
    { key: '', short: '—', label: 'Normal', desc: 'takes full damage.' },
    { key: 'res', short: '½', label: 'Resistant', desc: 'takes half damage, from magic weapons too.' },
    { key: 'res-nm', short: '½', sub: 'nonmagic', label: 'Resistant to nonmagical attacks', desc: 'takes half damage from ordinary weapons; magic weapons deal full damage.', physical: true },
    { key: 'vul', short: '×2', label: 'Vulnerable', desc: 'takes double damage.' },
    { key: 'imm', short: '×0', label: 'Immune', desc: 'takes no damage.' },
  ],
  _PHYSICAL: ['slashing', 'piercing', 'bludgeoning'],

  _getResistState(key) {
    if (this.lv('immunities', []).includes(key)) return 'imm';
    if (this.lv('vulnerabilities', []).includes(key)) return 'vul';
    const res = this.lv('resistances', []);
    if (res.includes(key)) return 'res';
    if (res.includes(`${key}-nonmagical`)) return 'res-nm';
    return '';
  },

  // Set `key` to one state ('' clears it), so it sits in only one list.
  _setResistState(key, state) {
    const lists = Object.fromEntries(['resistances', 'vulnerabilities', 'immunities'].map(c => [c, new Set(this.lv(c, []))]));
    Object.values(lists).forEach(l => { l.delete(key); l.delete(`${key}-nonmagical`); });
    if (state === 'res') lists.resistances.add(key);
    else if (state === 'res-nm') lists.resistances.add(`${key}-nonmagical`);
    else if (state === 'vul') lists.vulnerabilities.add(key);
    else if (state === 'imm') lists.immunities.add(key);
    Object.entries(lists).forEach(([c, l]) => this.sv(c, [...l]));
  },

  // How damage of a type lands: 'immune', 'resistant', 'vulnerable', or '' for in full.
  // "slashing-magical" is slashing from a magic weapon: plain resistance still halves it,
  // resistance to nonmagical slashing doesn't.
  _damageDefense(typeKey) {
    const magical = /-magical$/.test(typeKey || '');
    const base = String(typeKey || '').replace(/-magical$/, '');
    const has = (list, k) => this.lv(list, []).includes(k);
    // What items give: Armor of Vulnerability's resistance, and the vulnerabilities of its curse.
    const fromItems = kind => this._itemDamageDefenses().some(d => d.kind === kind && d.type === base);
    if (has('immunities', base) || fromItems('imm')) return 'immune';
    const resist = has('resistances', base) || (!magical && has('resistances', `${base}-nonmagical`)) || fromItems('res');
    const vulnerable = has('vulnerabilities', base) || fromItems('vul');
    // Both at once cancel out (halved, then doubled).
    if (resist && vulnerable) return '';
    if (resist) return 'resistant';
    if (vulnerable) return 'vulnerable';
    return '';
  },
  _itemDamageDefenses() { return (this._itemEffectsCache || this._activeItemEffects()).dmgDefenses || []; },

  // Older characters had one checkbox that made every physical resistance nonmagical-only.
  _migrateNonmagicalFlag() {
    if (!this.lv('bpsNonmagicalOnly', false)) return;
    this.sv('resistances', [...new Set(this.lv('resistances', []).map(k => this._PHYSICAL.includes(k) ? `${k}-nonmagical` : k))]);
    this.sv('bpsNonmagicalOnly', false);
  },

  _buildResistEditorGrid() {
    const grid = this.$('resist-editor-grid');
    if (!grid) return;
    const groups = [
      ['Physical', this._PHYSICAL],
      ['Elemental', ['acid', 'cold', 'fire', 'lightning', 'thunder']],
      ['Magical and other', ['force', 'necrotic', 'poison', 'psychic', 'radiant']],
    ];
    const row = key => {
      const dt = this.DAMAGE_TYPES.find(d => d.key === key);
      if (!dt) return '';
      const state = this._getResistState(key);
      const options = this._RESIST_STATES.filter(o => !o.physical || this._PHYSICAL.includes(key));
      const now = options.find(o => o.key === state) || options[0];
      const cat = { res: 'resistances', 'res-nm': 'resistances', imm: 'immunities', vul: 'vulnerabilities' }[state];
      const race = cat && this._raceGave(cat, key) ? ` · ${this.lv('charRace', '') || 'race'}` : cat && this._featureGave(cat, key) ? ` · ${this._featureGave(cat, key)}` : '';
      return `<div class="resist-row${state ? ' is-set' : ''}" data-type="${key}" data-state="${state}" style="--dt-c:${dt.color}">
          <span class="resist-icon">${this._giIconHtml(dt)}</span>
          <span class="resist-name">${dt.label}<span class="resist-now">${now.label}${this._esc(race)}</span></span>
          <span class="resist-seg" role="radiogroup" aria-label="${dt.label} damage">${options.map(o =>
            `<button type="button" role="radio" class="resist-opt${o.sub ? ' has-sub' : ''}" data-state="${o.key}" aria-checked="${o.key === state}" title="${o.label}: ${o.desc}">${o.short}${o.sub ? `<small>${o.sub}</small>` : ''}</button>`).join('')}</span>
        </div>`;
    };
    // Conditions: advantage or disadvantage on saves against one, or immunity. An item's shows beside it.
    const conds = this._conditionDefenses();
    const condRow = c => {
      const mine = (this.lv('condDefenses', {}) || {})[c] || '';
      const now = conds.find(d => d.cond === c);
      const from = (now?.sources || []).filter(s => s.from).map(s => `${s.from} (${{ adv: 'Adv', dis: 'Dis', imm: 'Immune' }[s.kind]})`);
      const nowText = now ? { adv: 'Advantage on saves', dis: 'Disadvantage on saves', imm: 'Immune', both: 'Advantage and disadvantage' }[now.kind] : 'Normal';
      return `<div class="resist-row cond-row${now ? ' is-set' : ''}" data-cond="${this._escA(c)}" data-state="${mine}">
          <span class="resist-icon">${now ? this._condMark(now) : this._condMark({ cond: c, kind: '' })}</span>
          <span class="resist-name">${this._esc(c)}<span class="resist-now">${nowText}${from.length ? ' · ' + this._esc(from.join(', ')) : ''}</span></span>
          <span class="resist-seg" role="radiogroup" aria-label="${this._escA(c)}">${this._COND_KINDS.map(o =>
            `<button type="button" role="radio" class="resist-opt" data-state="${o.key}" aria-checked="${o.key === mine}" title="${o.label}">${o.short}</button>`).join('')}</span>
        </div>`;
    };
    grid.innerHTML = groups.map(([title, keys]) => `
      <section class="resist-group">
        <h4 class="resist-group-title">${title}</h4>
        ${keys.map(row).join('')}
        ${title === 'Physical' ? '<p class="resist-note"><b>½ nonmagic</b> halves hits from ordinary weapons only, so magic weapons hit in full (Stoneskin, many monsters). Plain <b>½</b> halves magic weapons too (a barbarian\'s Rage).</p>' : ''}
      </section>`).join('') + `
      <section class="resist-group resist-group-cond">
        <h4 class="resist-group-title">Conditions</h4>
        ${this.DEFENSE_CONDITIONS.map(condRow).join('')}
        <p class="resist-note"><b>Adv</b> and <b>Dis</b> are on saving throws against the condition (an elf's Fey Ancestry: Adv against Charmed, Immune to Magical sleep). <b>Immune</b>: it can't happen to you. An item's own show beside them while it's active.</p>
      </section>`;
    if (grid._wired) return;
    grid._wired = true;
    grid.addEventListener('click', e => {
      const opt = e.target.closest('.resist-opt');
      if (!opt) return;
      const condRow = opt.closest('.cond-row');
      if (condRow) {
        const all = { ...(this.lv('condDefenses', {}) || {}) };
        if (opt.dataset.state) all[condRow.dataset.cond] = opt.dataset.state; else delete all[condRow.dataset.cond];
        this.sv('condDefenses', all);
        this._buildResistEditorGrid();
        this._updateResistSummary();
        this.$('resist-editor-grid')?.querySelector(`.cond-row[data-cond="${CSS.escape(condRow.dataset.cond)}"] .resist-opt[aria-checked="true"]`)?.focus();
        return;
      }
      this._setResistState(opt.closest('.resist-row').dataset.type, opt.dataset.state);
      this._buildResistEditorGrid();
      this._buildDamageTypeGrid();
      this.$('resist-editor-grid')?.querySelector(`.resist-row[data-type="${opt.closest('.resist-row')?.dataset.type}"] .resist-opt[aria-checked="true"]`)?.focus();
    });
  },

  // Show compact summary pills below the edit button
  _updateResistSummary() {
    this._migrateNonmagicalFlag();
    this._markResistButton();
    const container = this.$('resist-summary');
    if (!container) return;
    container.innerHTML = '';

    const cats = [
      { key: 'resistances',     cls: 'cat-r', label: 'Resistance' },
      { key: 'vulnerabilities', cls: 'cat-v', label: 'Vulnerability' },
      { key: 'immunities',      cls: 'cat-i', label: 'Immunity' },
    ];

    cats.forEach(({ key, cls, label }) => {
      this.lv(key, []).forEach(typeKey => {
        const nonmagical = /-nonmagical$/.test(typeKey);
        const dt = this.DAMAGE_TYPES.find(d => d.key === typeKey.replace(/-nonmagical$/, ''));
        if (!dt) return;
        const pill = document.createElement('span');
        pill.className = `resist-summary-pill ${cls}${nonmagical ? ' is-nonmagical' : ''}`;
        pill.style.background = dt.color;
        pill.title = `${label}: ${dt.label}${nonmagical ? ' (nonmagical attacks only)' : ''}${this._raceGave(key, typeKey) ? `, from your race (${this.lv('charRace', '')})` : this._featureGave(key, typeKey) ? `, from ${this._featureGave(key, typeKey)}` : ''}`;
        pill.innerHTML = this._giIconHtml(dt, true);
        container.appendChild(pill);
      });
    });
    this._itemDamageDefenses().forEach(d => {
      const dt = this.DAMAGE_TYPES.find(x => x.key === d.type);
      const c = cats.find(x => x.key === { res: 'resistances', vul: 'vulnerabilities', imm: 'immunities' }[d.kind]);
      if (!dt || !c) return;
      const pill = document.createElement('span');
      pill.className = `resist-summary-pill ${c.cls} is-item`;
      pill.style.background = dt.color;
      pill.title = `${c.label}: ${dt.label}, from ${d.name}`;
      pill.innerHTML = this._giIconHtml(dt, true);
      container.appendChild(pill);
    });
  },

  // The Resistances button carries a small mark for each damage type that's set (up to four, then
  // a count), so a Tiefling's fire resistance shows on the sheet without opening it.
  _markResistButton() {
    const btn = this.$('btn-edit-resistances');
    if (!btn) return;
    const cats = [['immunities', 'i', 'Immune to'], ['resistances', 'r', 'Resistant to'], ['vulnerabilities', 'v', 'Vulnerable to']];
    const set = [];
    cats.forEach(([key, cat, words]) => (this.lv(key, []) || []).forEach(typeKey => {
      const dt = this.DAMAGE_TYPES.find(d => d.key === String(typeKey).replace(/-nonmagical$/, ''));
      if (dt) set.push({ dt, cat, words, nonmagical: /-nonmagical$/.test(typeKey), race: this._raceGave(key, typeKey), feature: this._featureGave(key, typeKey) });
    }));
    // An item's (a curse's vulnerability, say), while the item is on.
    this._itemDamageDefenses().forEach(d => {
      const dt = this.DAMAGE_TYPES.find(x => x.key === d.type);
      const cat = { imm: 'i', res: 'r', vul: 'v' }[d.kind];
      if (dt && cat) set.push({ dt, cat, words: cats.find(c => c[1] === cat)[2], item: d.name });
    });
    let marks = btn.querySelector('.resist-btn-marks');
    // A strip of them under the button, at the end of the death saves' row (the Arcane look shows it
    // there; the button stays as wide as its word). It only shows them: the button opens the editor.
    let strip = this.$('resist-strip');
    const dsBox = this.$('btn-death-save-roll')?.closest('.combat-box');
    if (!strip && dsBox) {
      strip = document.createElement('div');
      strip.id = 'resist-strip';
      strip.className = 'resist-strip';
      strip.tabIndex = 0; // so the keyboard can reach its card too
      strip.setAttribute('role', 'img');
      // Hovering or focusing it shows what each one does; it's centred under the button above it.
      strip.addEventListener('mouseenter', () => this._showResistTip(strip));
      strip.addEventListener('focus', () => this._showResistTip(strip));
      strip.addEventListener('mouseleave', () => this._hideResistTip());
      strip.addEventListener('blur', () => this._hideResistTip());
      if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this._fitResistStrip()).observe(btn);
      dsBox.appendChild(strip);
    }
    const conds = this._conditionDefenses();
    this._resistSet = set;
    this._resistConds = conds;
    this._renderSaveDefenses(conds);
    this._markImmuneConditions(conds);
    if (strip) strip.hidden = !set.length && !conds.length;
    if (!set.length && !conds.length) {
      marks?.remove();
      this._hideResistTip();
      btn.title = 'Edit resistances, vulnerabilities, immunities and conditions';
      return;
    }
    if (!marks) {
      marks = document.createElement('span');
      marks.className = 'resist-btn-marks';
      marks.setAttribute('aria-hidden', 'true');
      btn.appendChild(marks);
    }
    const dmgMark = ({ dt, cat }) => `<span class="resist-btn-mark" data-cat="${cat}" style="--dt-c:${dt.color};--gi:url('${this._giCache[dt.gi] || this._GI_BASE + dt.gi}')"></span>`;
    const all = [...set.map(dmgMark), ...conds.map(d => this._condMark(d))];
    const shown = all.slice(0, all.length > 4 ? 3 : 4);
    marks.innerHTML = shown.join('') + (all.length > shown.length ? `<span class="resist-btn-more">+${all.length - shown.length}</span>` : '');
    btn.title = [...set.map(({ dt, words, nonmagical, race, feature }) => `${words} ${dt.label.toLowerCase()}${nonmagical ? ' (nonmagical)' : ''}${race ? ', from your race' : feature ? `, from ${feature}` : ''}`), ...conds.map(d => this._condLine(d))].join('\n') + '\n\nClick to edit.';
    if (strip) {
      // Every mark goes in; as many as fit the button's width show, then a count of the rest.
      strip.innerHTML = all.join('') + '<span class="resist-btn-more" style="display:none"></span>';
      strip.removeAttribute('title');
      strip.setAttribute('aria-label', btn.title.replace(/\n+/g, '. '));
      this._fitResistStrip();
      if (this._resistTip) this._showResistTip(strip);
    }
  },

  // The strip is as wide as its marks, up to the width of the Resistances button above it (then the
  // marks that fit show and the rest are counted), and it's centred under that button.
  _fitResistStrip() {
    const strip = this.$('resist-strip'), btn = this.$('btn-edit-resistances');
    if (!strip || !btn || strip.hidden) return;
    const w = btn.getBoundingClientRect().width;
    if (!w || getComputedStyle(strip).display === 'none') return;
    strip.style.width = '';
    strip.style.maxWidth = `${Math.round(w)}px`;
    const marks = [...strip.querySelectorAll('.resist-btn-mark')], more = strip.querySelector('.resist-btn-more');
    const room = Math.max(1, Math.floor((w - 16 + 4) / 22)); // 18px marks, 4px apart, 8px in from each end
    const keep = marks.length > room ? Math.max(1, room - 1) : marks.length;
    marks.forEach((m, i) => { m.style.display = i < keep ? '' : 'none'; });
    if (more) { more.textContent = `+${marks.length - keep}`; more.style.display = keep < marks.length ? '' : 'none'; }
    // Centred under the button, whatever the two boxes' insets.
    strip.style.marginRight = '';
    const b = btn.getBoundingClientRect(), s = strip.getBoundingClientRect();
    const dx = (b.left + b.width / 2) - (s.left + s.width / 2);
    if (Math.abs(dx) > 0.5 && Math.abs(dx) < b.width) strip.style.marginRight = `${-dx}px`;
  },

  // A card of the damage the character takes differently, by kind, with what each kind does.
  _showResistTip(anchor) {
    const set = this._resistSet || [], conds = this._resistConds || [];
    if ((!set.length && !conds.length) || !anchor?.isConnected) return this._hideResistTip();
    let tip = this._resistTip;
    if (!tip) {
      tip = this._resistTip = document.createElement('div');
      tip.className = 'resist-tip';
      tip.id = 'resist-tip';
      tip.setAttribute('role', 'tooltip');
      document.body.appendChild(tip);
      anchor.setAttribute('aria-describedby', 'resist-tip');
      if (!this._resistTipScrollWired) {
        this._resistTipScrollWired = true;
        window.addEventListener('scroll', () => this._hideResistTip(), { passive: true, capture: true });
      }
    }
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const KINDS = [['i', 'Immune', 'Takes no damage of these.'], ['r', 'Resistant', 'Takes half damage of these, rounded down.'], ['v', 'Vulnerable', 'Takes double damage of these.']];
    tip.innerHTML = KINDS.map(([cat, title, does]) => {
      const rows = set.filter(s => s.cat === cat);
      if (!rows.length) return '';
      return `<div class="resist-tip-group" data-cat="${cat}"><div class="resist-tip-head"><b>${title}</b><span>${does}</span></div>
        ${rows.map(({ dt, nonmagical, race, feature, item }) => {
          const url = this._giCache[dt.gi] || this._GI_BASE + dt.gi;
          const notes = [nonmagical ? 'only from nonmagical attacks' : '', race ? 'from your race' : '', feature ? `from ${feature}` : '', item ? `from ${item}` : ''].filter(Boolean).join(' · ');
          return `<div class="resist-tip-row"><span class="resist-btn-mark" data-cat="${cat}" style="--dt-c:${dt.color};--gi:url('${url}')"></span><span class="resist-tip-name">${esc(dt.label)}</span>${notes ? `<span class="resist-tip-note">${esc(notes)}</span>` : ''}</div>`;
        }).join('')}</div>`;
    }).join('') + [['imm', 'Condition immunities', 'These can\'t happen to you.'], ['adv', 'Advantage on saves against', 'Roll the saving throw twice, keep the higher.'], ['dis', 'Disadvantage on saves against', 'Roll the saving throw twice, keep the lower.'], ['both', 'Advantage and disadvantage', 'Both at once: they cancel out.']].map(([kind, title, does]) => {
      const rows = conds.filter(d => d.kind === kind);
      if (!rows.length) return '';
      return `<div class="resist-tip-group" data-cat="c${kind.charAt(0)}"><div class="resist-tip-head"><b>${title}</b><span>${does}</span></div>
        ${rows.map(d => {
          const from = d.sources.filter(s => s.from).map(s => s.from);
          const notes = [kind === 'imm' && /^(Magical sleep|Disease|Exhaustion)$/.test(d.cond) ? this._condWords(d.cond) : '', from.length ? `from ${from.join(', ')}` : ''].filter(Boolean).join(' · ');
          return `<div class="resist-tip-row">${this._condMark(d)}<span class="resist-tip-name">${esc(d.cond)}</span>${notes ? `<span class="resist-tip-note">${esc(notes)}</span>` : ''}</div>`;
        }).join('')}</div>`;
    }).join('') + '<div class="resist-tip-foot">Change them with the Resistances button.</div>';
    tip.hidden = false;
    const r = anchor.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    const left = Math.max(8, Math.min(window.innerWidth - tw - 8, r.right - tw));
    const below = r.bottom + 8 + th <= window.innerHeight - 8;
    tip.style.left = `${left}px`;
    tip.style.top = `${below ? r.bottom + 8 : Math.max(8, r.top - th - 8)}px`;
  },

  _hideResistTip() {
    if (this._resistTip) { this._resistTip.remove(); this._resistTip = null; }
  },

  // ---- Damage Type Modal ----

  _buildDamageTypeGrid() {
    const grid = this.$('dmg-type-grid');
    if (!grid) return;
    const pendingAmt = parseInt(this.$('dmg-modal-amount')?.textContent) || 0;
    grid.innerHTML = '';

    this.DAMAGE_TYPES.forEach(dt => {
      const btn = document.createElement('button');
      btn.className = 'dmg-type-btn';
      btn.style.background = dt.gradient || dt.color;
      btn.style.borderColor = dt.color;

      btn.dataset.dmgType = dt.key;

      const resultText = pendingAmt > 0 ? this._calcDamageResult(pendingAmt, dt.key) : '';
      btn.innerHTML = `
        ${this._giIconHtml(dt)}
        <span class="dmg-label">${dt.label}${dt.magical ? '<span class="dmg-magical-tag">✦ Magical</span>' : ''}</span>
        ${resultText ? `<span class="dmg-result">${resultText}</span>` : ''}
      `;

      btn.addEventListener('click', () => {
        const amt = parseInt(this.$('dmg-modal-amount')?.textContent) || 0;
        this._applyDamage(amt, dt.key);
        this._closeDamageTypeModal();
      });

      grid.appendChild(btn);
    });
  },

  _calcDamageResult(amount, typeKey) {
    const defense = this._damageDefense(typeKey);
    return `→ ${this._damageAfter(amount, defense).amount}${{ immune: ' (immune)', resistant: ' (resist)', vulnerable: ' (vuln!)' }[defense] || ''}`;
  },

  // Reactions that lessen a hit, as switches in the damage window: Uncanny Dodge halves it, Spectral
  // Defense and Swarming Dispersal give resistance to it. Switching one on shows the new numbers.
  _renderDamageReactions() {
    const host = this.$('dmg-reactions');
    if (!host) return;
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const res = this.lv('resources', []) || [];
    const list = this._classFx().reactions.map(r => {
      const pool = r.uses ? res.find(x => x.name === r.uses) : null;
      return { ...r, left: pool ? Math.max(0, (pool.max || 0) - (pool.used || 0)) : null };
    });
    host.hidden = !list.length;
    host.innerHTML = list.map(r => {
      const does = r.kind === 'halve' ? 'half damage' : 'resistance';
      const tip = r.kind === 'halve' ? 'Your reaction, when an attacker you can see hits you: halve the attack\'s damage.' : 'Your reaction, when you take damage: resistance to it.';
      const left = r.left != null ? `, ${r.left} left` : '';
      return `<label class="dmg-crit dmg-reaction" title="${esc(tip)}"><input type="checkbox" data-reaction="${r.kind}" data-name="${esc(r.name)}" data-uses="${esc(r.uses || '')}"${r.left === 0 ? ' disabled' : ''}> ${esc(r.name)} <small>(${does}${left})</small></label>`;
    }).join('');
    host.querySelectorAll('input').forEach(cb => cb.addEventListener('change', () => this._buildDamageTypeGrid()));
  },

  // The reactions switched on, while the damage window is open.
  _damageReactions() {
    const open = this.$('damage-type-modal')?.style.display === 'flex';
    const on = open ? [...(this.$('dmg-reactions')?.querySelectorAll('input:checked') || [])] : [];
    return { halve: on.some(cb => cb.dataset.reaction === 'halve'), resist: on.some(cb => cb.dataset.reaction === 'resist'),
      names: on.map(cb => cb.dataset.name), uses: on.map(cb => cb.dataset.uses).filter(Boolean) };
  },

  // What a hit comes to: halved first by a reaction that halves it (Uncanny Dodge); then resistance,
  // which a reaction's resistance doesn't add to; then vulnerability.
  _damageAfter(raw, defense, r = this._damageReactions()) {
    let amount = r.halve ? Math.floor(raw / 2) : raw;
    const notes = [...r.names];
    if (defense === 'immune') return { amount: 0, note: [...notes, 'immune'].join(', ') };
    if (defense === 'resistant' || r.resist) amount = Math.floor(amount / 2);
    if (defense === 'resistant') notes.push('resistant');
    if (defense === 'vulnerable') { amount *= 2; notes.push('vulnerable'); }
    return { amount, note: notes.join(', ') };
  },

  // A reaction used on a hit spends its use (Swarming Dispersal).
  _spendDamageReactions(r) {
    if (!r.uses.length) return;
    const res = this.lv('resources', []) || [];
    r.uses.forEach(name => { const pool = res.find(x => x.name === name); if (pool && pool.used < pool.max) pool.used++; });
    this.sv('resources', res);
    this.renderResources();
  },

  _openDamageTypeModal(amount) {
    const modal = this.$('damage-type-modal');
    const amtEl = this.$('dmg-modal-amount');
    if (!modal || !amtEl) return;
    amtEl.textContent = amount;
    // At 0 hit points a critical hit is two death save failures, so it asks.
    const critWrap = this.$('dmg-crit-wrap');
    if (critWrap) { critWrap.hidden = (parseInt(this.lv('hpCurrent', 0)) || 0) !== 0; this.$('dmg-crit').checked = false; }
    this._renderDamageReactions();
    this._buildDamageTypeGrid();
    modal.removeAttribute('hidden');
    modal.style.display = 'flex';
    requestAnimationFrame(() => modal.querySelector('.dmg-type-btn')?.focus());
  },

  _closeDamageTypeModal() {
    const modal = this.$('damage-type-modal');
    if (modal) {
      modal.style.display = 'none';
      modal.setAttribute('hidden', '');
    }
  },

  // ---- Apply HP changes ----

  _applyDamage(rawAmount, typeKey) {
    const defense = this._damageDefense(typeKey);
    const reactions = this._damageReactions();
    const after = this._damageAfter(rawAmount, defense, reactions);
    let finalAmount = after.amount;
    let note = after.note;
    this._spendDamageReactions(reactions);

    if (finalAmount <= 0) {
      this._showHpToast(defense === 'immune' ? 'Immune — 0 damage taken!' : `0 damage taken (${note})`, 'heal');
      if (this.$('hp-action-amount')) this.$('hp-action-amount').value = '';
      return;
    }

    // What it was before, for an Undo if this damage kills.
    const tempBefore = parseInt(this.lv('hpTemp', 0)) || 0;
    const hpBefore = parseInt(this.lv('hpCurrent', 0)) || 0;
    const savesBefore = { s: this._deathSaveCount('ds'), f: this._deathSaveCount('df') };
    const crit = !this.$('dmg-crit-wrap')?.hidden && !!this.$('dmg-crit')?.checked;
    if (this.$('dmg-crit')) this.$('dmg-crit').checked = false;

    // Temp HP absorbs damage first
    let tempHP = parseInt(this.lv('hpTemp', 0)) || 0;
    if (tempHP > 0) {
      const absorbed = Math.min(tempHP, finalAmount);
      tempHP -= absorbed;
      finalAmount -= absorbed;
      this.sv('hpTemp', tempHP);
      const tempEl = this.$('hpTemp');
      if (tempEl) tempEl.value = tempHP;
    }

    let curHP = parseInt(this.lv('hpCurrent', 0)) || 0;
    const maxHP = this.hpMaxNow();
    curHP = Math.max(0, curHP - finalAmount);
    this.sv('hpCurrent', curHP);
    const hpEl = this.$('hpCurrent');
    if (hpEl) {
      hpEl.value = curHP;
      hpEl.dispatchEvent(new Event('change'));
      this._flashHpElement(hpEl, 'damage');
    }

    const dt = this.DAMAGE_TYPES.find(d => d.key === typeKey);
    const label = dt ? `${dt.emoji ? `${dt.emoji} ` : ''}${dt.label}${dt.magical ? ' (Magical)' : ''}` : (typeKey || 'Damage');
    const noteStr = note ? ` [${note}]` : '';
    const dmgShown = rawAmount !== finalAmount + (parseInt(this.lv('hpTemp',0)) < tempHP ? (tempHP - parseInt(this.lv('hpTemp',0))) : 0)
      ? `${rawAmount}→${finalAmount}` : `${finalAmount}`;

    // The 2014 rules for damage and dying. Damage left over after reaching 0 hit points that is at least
    // the hit point maximum kills outright. Damage taken at 0 hit points is a death save failure (two for a
    // critical hit), and a stable character who takes it starts dying again.
    let dying = curHP === 0 ? ' (down!)' : '';
    let toastAction = null;
    if (finalAmount > 0 && savesBefore.f < 3) {
      if (maxHP > 0 && finalAmount - hpBefore >= maxHP) {
        dying = ' — massive damage';
        this._setDeathSaves('df', 3, { cause: 'massive', undo: () => {
          this._setDeathSaves('ds', savesBefore.s, { quiet: true });
          this._setDeathSaves('df', savesBefore.f, { quiet: true });
          this.sv('hpTemp', tempBefore);
          if (this.$('hpTemp')) this.$('hpTemp').value = tempBefore;
          this._setCurrentHp(hpBefore);
        } });
      } else if (hpBefore === 0) {
        if (savesBefore.s >= 3) this._setDeathSaves('ds', 0, { quiet: true });
        const add = crit ? 2 : 1;
        dying = ` — ${add === 2 ? 'two death save failures (critical hit)' : 'a death save failure'}${savesBefore.s >= 3 ? ', no longer stable' : ''}`;
        this._setDeathSaves('df', Math.min(3, savesBefore.f + add));
        // Full damage skips the pop-up that asks about critical hits, so the message offers it.
        if (add === 1 && !this._isDead()) toastAction = { label: 'Was a crit', run: () => this._setDeathSaves('df', Math.min(3, this._deathSaveCount('df') + 1)) };
      }
    }
    this._showHpToast(`${label}${noteStr}: −${dmgShown} damage${dying}`, 'damage', toastAction);
    if (this.$('hp-action-amount')) this.$('hp-action-amount').value = '';
  },

  _applyHeal(amount) {
    if (this._refuseIfDead('Healing')) return;
    const maxHP = this.hpMaxNow();
    let curHP = parseInt(this.lv('hpCurrent', 0)) || 0;
    const newHP = Math.min(maxHP, curHP + amount);
    this.sv('hpCurrent', newHP);
    const hpEl = this.$('hpCurrent');
    if (hpEl) {
      hpEl.value = newHP;
      hpEl.dispatchEvent(new Event('change'));
      this._flashHpElement(hpEl, 'heal');
    }
    this._showHpToast(`Healed ${newHP - curHP} HP (${newHP}/${maxHP})`, 'heal');
    if (this.$('hp-action-amount')) this.$('hp-action-amount').value = '';
  },

  _applyTempHP(amount) {
    if (this._refuseIfDead('Temporary hit points')) return;
    const curTemp = parseInt(this.lv('hpTemp', 0)) || 0;
    const newTemp = Math.max(curTemp, amount); // doesn't stack — take higher
    this.sv('hpTemp', newTemp);
    const tempEl = this.$('hpTemp');
    if (tempEl) {
      tempEl.value = newTemp;
      tempEl.dispatchEvent(new Event('change'));
    }
    const msg = newTemp === amount
      ? `Set Temp HP to ${newTemp}`
      : `Kept existing Temp HP (${curTemp} > ${amount})`;
    this._showHpToast(msg, 'heal');
    if (this.$('hp-action-amount')) this.$('hp-action-amount').value = '';
  },

  _flashHpElement(el, type) {
    el.classList.remove('hp-flash-damage', 'hp-flash-heal');
    void el.offsetWidth;
    el.classList.add(type === 'damage' ? 'hp-flash-damage' : 'hp-flash-heal');
    el.addEventListener('animationend', () => {
      el.classList.remove('hp-flash-damage', 'hp-flash-heal');
    }, { once: true });
  },

  // A short message by the hit points: 'damage' red, 'heal' green, 'info' neutral. An action
  // ({ label, run }) adds a button, such as Undo, and keeps the message up a little longer.
  _showHpToast(message, type, action = null) {
    // One at a time: a new message takes the place of the last.
    document.querySelectorAll('.hp-toast').forEach(t => t.remove());
    const toast = document.createElement('div');
    toast.className = `hp-toast is-${type}`;
    toast.setAttribute('role', 'status');
    toast.style.cssText = `
      position:fixed; bottom:80px; right:20px; z-index:10000;
      background:${type === 'damage' ? '#7b1a1a' : type === 'info' ? '#3a3226' : '#155724'};
      color:#fff; border-radius:8px; padding:10px 16px;
      font-family:var(--font-ui); font-size:0.88rem; font-weight:600;
      box-shadow:0 4px 16px rgba(0,0,0,0.35);
      max-width:300px; word-break:break-word;
      display:flex; align-items:center; gap:12px;
      transition: opacity 0.4s;
    `;
    const text = document.createElement('span');
    text.textContent = message;
    toast.appendChild(text);
    let timer;
    const fade = () => { toast.style.opacity = '0'; setTimeout(() => toast.remove(), 400); };
    if (action) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hp-toast-action';
      btn.textContent = action.label;
      btn.style.cssText = 'flex:none; padding:4px 10px; border:1px solid rgba(255,255,255,0.6); border-radius:999px; background:transparent; color:#fff; font:inherit; cursor:pointer;';
      btn.addEventListener('click', () => { clearTimeout(timer); toast.remove(); action.run(); });
      toast.appendChild(btn);
    }
    document.body.appendChild(toast);
    timer = setTimeout(fade, action ? 6000 : 2800);
  },

};
