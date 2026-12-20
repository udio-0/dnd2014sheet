/* =============================================
   CHARACTER CREATION WIZARD
   ============================================= */
'use strict';

// What a class's or background's "any ..." starting equipment stands for, as it reads in a list.
const EQUIP_TYPE_LABELS = {
  weaponSimple: 'any simple weapon', weaponMartial: 'any martial weapon',
  weaponSimpleMelee: 'any simple melee weapon', weaponMartialMelee: 'any martial melee weapon',
  armorLight: 'any light armor', armorMedium: 'any medium armor',
  toolArtisan: 'any artisan tool', setGaming: 'any gaming set', instrumentMusical: 'any musical instrument',
  focusSpellcastingHoly: 'a holy symbol', focusSpellcastingArcane: 'an arcane focus',
  focusSpellcastingDruidic: 'a druidic focus', focusSpellcasting: 'a spellcasting focus',
};
// A spellcasting focus is one of these items, picked in the equipment step (the first, unless changed).
const FOCUS_ITEMS = {
  focusSpellcastingHoly: { label: 'holy symbol', items: ['Amulet', 'Emblem', 'Reliquary'] },
  focusSpellcastingArcane: { label: 'arcane focus', items: ['Crystal', 'Orb', 'Rod', 'Staff', 'Wand'] },
  focusSpellcastingDruidic: { label: 'druidic focus', items: ['Sprig of Mistletoe', 'Totem', 'Wooden Staff', 'Yew Wand'] },
};
FOCUS_ITEMS.focusSpellcasting = { label: 'spellcasting focus', items: ['Crystal', 'Orb', 'Rod', 'Staff', 'Wand', 'Amulet', 'Emblem', 'Reliquary'] };
// "A martial weapon" and the like: the weapon is picked in the equipment step, from the base weapons
// of that kind (no firearms, no magic ones).
const WEAPON_PICKS = {
  weaponSimple: { category: 'simple' }, weaponMartial: { category: 'martial' },
  weaponSimpleMelee: { category: 'simple', melee: true }, weaponMartialMelee: { category: 'martial', melee: true },
};
const weaponPickNames = type => {
  const spec = WEAPON_PICKS[type];
  if (!spec) return [];
  const names = (DndData.allItems || []).filter(i => i.weaponCategory === spec.category && (!spec.melee || /^M\b/.test(i.type || ''))
    && !i.firearm && !i.age && (!i.rarity || i.rarity === 'none')).map(i => i.name);
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
};
// An "any ..." item as an inventory name: a focus is the one picked; anything else says what to swap in.
const equipTypeItemName = (type, picks = {}) => FOCUS_ITEMS[type]
  ? (picks[type] || FOCUS_ITEMS[type].items[0])
  : (EQUIP_TYPE_LABELS[type] ? EQUIP_TYPE_LABELS[type][0].toUpperCase() + EQUIP_TYPE_LABELS[type].slice(1)
    : type.replace(/([A-Z])/g, ' $1').trim().replace(/^./, c => c.toUpperCase()));

// Canonical skill definitions — used for key normalization throughout the wizard
const _SKILL_DEFS = [
  {key:'acrobatics',    l:'acrobatics'},    {key:'animalHandling', l:'animal handling'},
  {key:'arcana',        l:'arcana'},        {key:'athletics',      l:'athletics'},
  {key:'deception',     l:'deception'},     {key:'history',        l:'history'},
  {key:'insight',       l:'insight'},       {key:'intimidation',   l:'intimidation'},
  {key:'investigation', l:'investigation'}, {key:'medicine',       l:'medicine'},
  {key:'nature',        l:'nature'},        {key:'perception',     l:'perception'},
  {key:'performance',   l:'performance'},   {key:'persuasion',     l:'persuasion'},
  {key:'religion',      l:'religion'},      {key:'sleightOfHand',  l:'sleight of hand'},
  {key:'stealth',       l:'stealth'},       {key:'survival',       l:'survival'},
];
// Subclass features that grant skill proficiencies — used to warn during character creation
// so the player doesn't waste a class skill pick on a skill they'll get later.
const _SUBCLASS_SKILL_WARNINGS = {
  'Fighter': [
    { skill: 'athletics', subclass: 'Champion', feature: 'Remarkable Athlete', level: 3 },
  ],
};

// Convert any skill key format (spaces/camelCase) to the canonical camelCase key the sheet uses
function _normalizeSkillKey(sk) {
  if (!sk) return sk;
  const lower = sk.toLowerCase().replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return _SKILL_DEFS.find(s => s.l === lower || s.key === sk)?.key || sk;
}
// Return a properly capitalised display label for a normalised skill key
function _skillLabel(key) {
  const l = _SKILL_DEFS.find(s => s.key === key)?.l || key;
  return l.replace(/\b\w/g, c => c.toUpperCase());
}


// Parse background ability array → { pool, modes, fixedBonus, isFixed }

// Highlight D&D keywords in spell tooltip HTML
function _highlightSpellKeywords(html) {
  // Skip content inside HTML tags to avoid breaking attributes
  const _hlOutsideTags = (text, fn) => text.replace(/([^<]*)(<[^>]*>)?/g, (_, outside, tag) => fn(outside || '') + (tag || ''));

  // Damage types
  const dmgTypes = 'acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder';
  html = _hlOutsideTags(html, t => t.replace(new RegExp(`\\b(${dmgTypes})( damage)\\b`, 'gi'), '<span class="wiz-kw-dmg">$1$2</span>'));
  html = _hlOutsideTags(html, t => t.replace(new RegExp(`\\b(${dmgTypes})\\b(?!<\\/span>| damage)`, 'gi'), '<span class="wiz-kw-dmg">$1</span>'));
  // Conditions
  const conditions = 'blinded|charmed|deafened|frightened|grappled|incapacitated|invisible|paralyzed|petrified|poisoned|prone|restrained|stunned|unconscious|exhaustion';
  html = _hlOutsideTags(html, t => t.replace(new RegExp(`\\b(${conditions})( condition)?\\b`, 'gi'), '<span class="wiz-kw-cond">$1$2</span>'));
  // Dice rolls (e.g. 1d6, 2d8, 8d6, 1d20)
  html = _hlOutsideTags(html, t => t.replace(/\b(\d+d\d+(?:\s*\+\s*\d+)?)\b/g, '<span class="wiz-kw-dice">$1</span>'));
  // Saving throws (e.g. "Dexterity saving throw", "DC 15")
  html = _hlOutsideTags(html, t => t.replace(/\b(DC\s*\d+)\b/g, '<span class="wiz-kw-dc">$1</span>'));
  html = _hlOutsideTags(html, t => t.replace(/\b((?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+saving\s+throw)s?\b/gi, '<span class="wiz-kw-save">$1</span>'));
  // Spell attack / attack roll
  html = _hlOutsideTags(html, t => t.replace(/\b((?:ranged|melee)\s+(?:spell\s+)?attack(?:\s+roll)?)\b/gi, '<span class="wiz-kw-atk">$1</span>'));
  // Action economy
  html = _hlOutsideTags(html, t => t.replace(/\b(Bonus Action|Reaction|Action)\b/g, '<span class="wiz-kw-action">$1</span>'));
  // Healing / hit points
  html = _hlOutsideTags(html, t => t.replace(/\b(Hit Points?|Temporary Hit Points?|regains?\s+(?:hit points|HP))\b/gi, '<span class="wiz-kw-heal">$1</span>'));
  // Rest types
  html = _hlOutsideTags(html, t => t.replace(/\b(Short Rest|Long Rest)\b/g, '<span class="wiz-kw-rest">$1</span>'));
  // Advantage / Disadvantage
  html = _hlOutsideTags(html, t => t.replace(/\b(Advantage|Disadvantage)\b/g, '<span class="wiz-kw-advdis">$1</span>'));
  // Speed / movement
  html = _hlOutsideTags(html, t => t.replace(/\b(\d+[\s-]?(?:foot|feet|ft\.?)(?:\s+(?:Emanation|radius|cone|line|sphere|cube|square))?)\b/gi, '<span class="wiz-kw-range">$1</span>'));
  // Proficiency bonus
  html = _hlOutsideTags(html, t => t.replace(/\b(proficiency bonus)\b/gi, '<span class="wiz-kw-prof">$1</span>'));
  return html;
}

function _positionSpellTooltip(tip, e) {
  const pad = 12;
  const vw = window.innerWidth, vh = window.innerHeight;
  let x = e.clientX + pad, y = e.clientY + pad;
  const rect = tip.getBoundingClientRect();
  if (x + rect.width > vw - pad) x = e.clientX - rect.width - pad;
  if (y + rect.height > vh - pad) y = e.clientY - rect.height - pad;
  if (x < pad) x = pad;
  if (y < pad) y = pad;
  tip.style.left = x + 'px';
  tip.style.top = y + 'px';
}

window.Wizard = {
  // PHB: two personality traits, one ideal, one bond and one flaw.
  CHARACTERISTIC_LIMITS: { traits: 2, ideals: 1, bonds: 1, flaws: 1 },
  CHARACTERISTIC_LABELS: { traits: 'Personality Traits', ideals: 'Ideal', bonds: 'Bond', flaws: 'Flaw' },

  steps: ['race', 'background', 'class', 'abilities', 'feat', 'equipment', 'spells', 'options', 'review'],
  stepLabels: ['Race', 'Background', 'Class', 'Abilities', 'Feat', 'Equipment', 'Spells', 'Options', 'Review'],
  stepChapters: {
    race: 'Of Blood and Lineage', background: 'The Life Before', class: 'The Calling', abilities: 'Gifts of Birth',
    feat: 'A Rare Talent', equipment: 'Provisions for the Road', spells: 'The Weave', options: 'Secrets and Boons',
    review: 'The Legend Begins',
  },
  currentStep: 0,
  draft: {},

  start() {
    this.draft = { charLevel: 1, feats: [], charSpells: [], inventory: [], attacks: [], charOptions: [] };
    this.currentStep = 0;
    this.maxVisitedStep = 0;
    this.renderStep();
  },

  renderStep() {
    DetailBoard.hideTip();
    ChoicePopup.close();
    this._renderProgress();
    this._renderNav();
    const body = document.getElementById('wizard-body');
    if (!body) return;
    body.innerHTML = '';
    const banner = document.getElementById('wiz-validation-banner');
    if (banner) banner.style.display = 'none';
    const stepName = this.steps[this.currentStep];
    const renderer = this['_step_' + stepName];
    if (renderer) renderer.call(this, body);
    body.dataset.step = stepName;
    const title = body.querySelector('.wiz-title');
    if (title) title.dataset.kicker = this._chapterLine(this.currentStep);
  },

  // "Chapter III · The Calling": counted as the progress bar counts the steps shown.
  _chapterLine(index) {
    const step = this.steps[index];
    if (step === 'review') return `Final Chapter · ${this.stepChapters.review}`;
    const n = this.steps.slice(0, index + 1).filter(s => !(s === 'feat' && !this._featStepNeeded())).length;
    const roman = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][n] || String(n);
    return `Chapter ${roman} · ${this.stepChapters[step] || this.stepLabels[index]}`;
  },

  next() {
    const err = this._validateStep();
    if (err) {
      this._showValidationError(err);
      return;
    }
    const warn = this._warnStep();
    if (warn && !this._warnBypassed) {
      this._showValidationWarning(warn);
      return;
    }
    this._warnBypassed = false;
    this._doNext();
  },

  _doNext() {
    this._warnBypassed = false;
    if (this.currentStep < this.steps.length - 1) {
      this.currentStep++;
      while (this._stepSkipped(this.currentStep)) this.currentStep++;
      if (this.currentStep > (this.maxVisitedStep || 0)) this.maxVisitedStep = this.currentStep;
      this.renderStep();
      document.getElementById('wizard-body')?.scrollTo(0, 0);
    }
  },

  // 2014 rules: languages are granted by the race (Common + a racial language, sometimes
  // plus a choice) and the background (choices). Returns the fixed languages known and how
  // many additional languages of choice the character gets in total.
  // ---- DETAIL BOARDS ----
  // What a pick tile says for how much of it is answered.
  _pickState(needed, done, swappable) {
    if (needed > done) return { state: 'needs', cta: done ? `Choose ${needed - done} more` : `Choose ${needed}` };
    if (needed) return { state: 'done', cta: 'Change' };
    return swappable ? { state: 'optional', cta: 'Repeats another source: you can swap' } : null;
  },

  // Tool lists for a pop-up: what's held is closed, apart from what this pop-up itself holds.
  _toolOptions(groups, own) {
    const mine = own.filter(Boolean).map(t => t.toLowerCase());
    const held = [...this._heldToolNames()].filter(t => !mine.includes(t));
    return groups.flatMap(g => g.names.map(name => {
      const closed = held.includes(name.toLowerCase());
      return { value: name, label: name, group: g.group, disabled: closed, reason: closed ? 'already proficient' : '', detail: DetailBoard.toolDetail(name) };
    }));
  },

  // The optional swap for a tool two sources give. Sections for the pop-up.
  _toolSwapSections(overlaps, own) {
    return overlaps.map(o => ({
      key: `swap:${o.tool}`,
      label: `Same Tool Twice: ${o.tool}`,
      note: `${o.sources.join(' and ')} both give you this. You can take a different tool instead, or leave this empty to keep it.`,
      count: 1,
      optional: true,
      selected: (this.draft._toolReplacements || {})[o.tool] ? [this.draft._toolReplacements[o.tool]] : [],
      options: this._toolOptions(getToolSlots({ any: 1 })[0].options, own),
    }));
  },

  _saveToolSwaps(overlaps, result) {
    const swaps = { ...(this.draft._toolReplacements || {}) };
    overlaps.forEach(o => { swaps[o.tool] = result[`swap:${o.tool}`]?.[0] || ''; });
    this.draft._toolReplacements = swaps;
  },

  // A race's traits with the lineage's on top: a lineage trait replaces the one it names.
  _raceTraits(info, subrace) {
    const out = (info.traitsRaw || []).filter(e => e && typeof e === 'object' && e.name).map(e => ({ ...e }));
    (subrace?.entries || []).filter(e => e && typeof e === 'object' && e.name).forEach(e => {
      const target = e.data?.overwrite || e.name;
      const at = out.findIndex(x => x.name === target);
      if (at >= 0) out[at] = e; else out.push(e);
    });
    // An eladrin's season, once chosen: Fey Step shows only what it adds.
    const season = SEASONS.includes(this.draft?._eladrinSeason) ? this.draft._eladrinSeason : '';
    return season ? out.map(e => ({ ...e, entries: withSeason(e.entries, season) })) : out;
  },

  _raceBoardHtml(info, subrace, spells, picks) {
    return DetailBoard.html(this._raceBoard(info, subrace, spells, picks));
  },

  // The pop-up for a race's one resistance to choose. With a table of dragons (a Dragonborn's ancestry),
  // the dragon is chosen and decides the damage type. onPick(type, dragon).
  chooseRaceResist(defenses, current, onPick) {
    const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
    const dragons = defenses.ancestry;
    ChoicePopup.open({
      title: dragons ? 'Draconic Ancestry' : 'Damage Resistance',
      sections: [{
        key: 'pick', label: 'Choose 1', count: 1,
        note: dragons ? 'Your dragon decides the damage you resist, and the damage your breath weapon deals.' : '',
        selected: dragons ? (current.dragon ? [current.dragon] : []) : (current.type ? [current.type] : []),
        options: dragons
          ? dragons.map(a => ({ value: a.dragon, label: `${a.dragon} dragon · ${cap(a.type)}`, detail: `Resistance to ${a.type} damage. Breath weapon: ${a.type} damage, ${a.breath}.` }))
          : defenses.resistChoice.map(t => ({ value: t, label: cap(t), detail: 'You take half damage of this type.' })),
      }],
      onDone: result => {
        const v = result.pick[0];
        if (!v) return;
        const dragon = dragons?.find(a => a.dragon === v);
        onPick(dragon ? dragon.type : v, dragon ? dragon.dragon : '');
      },
    });
  },

  _raceBoard(info, subrace, spells, picks = {}) {
    const text = e => (e ? entriesToText(e.entries) : '');
    let traits = this._raceTraits(info, subrace);
    const take = pattern => {
      const found = traits.filter(e => pattern.test(e.name));
      traits = traits.filter(e => !pattern.test(e.name));
      return found;
    };
    // What the tiles and the last line say doesn't need its own card.
    const lore = take(/^(Age|Alignment|Appearance|Physical Description)$/).map(text).join(' ');
    const sizeTrait = take(/^Size$/)[0];
    const speedTrait = take(/^Speed$/)[0];
    const darkTrait = take(/darkvision/i)[0];
    const { walk, fly, swim, climb } = getRaceSpeeds(info, subrace);
    const darkvision = subrace?.darkvision || info.darkvision;
    const defenses = getRaceDefenses(info, subrace);
    const cap = s => String(s).charAt(0).toUpperCase() + String(s).slice(1);
    const resistText = [...defenses.resist.map(cap), ...(defenses.resistChoice ? [`${defenses.resistChoice.map(cap).join(' or ')} (choose one)`] : [])].join(', ');
    const immuneText = defenses.immune.map(cap).join(', ');
    const tiles = [
      { label: 'Abilities', value: (subrace ? getLineageSummary(info, subrace).ability : info.abilityBonus) || 'None', tip: DetailBoard.tip('abilities'), ...picks.abilities },
      { label: 'Size', value: info.size, tip: DetailBoard.tip('size', text(sizeTrait)), ...picks.size },
      { label: 'Speed', value: `${walk} ft.`, kind: 'dice', tip: DetailBoard.tip('speed', text(speedTrait)) },
      ...(fly ? [{ label: 'Fly', value: `${fly} ft.`, kind: 'dice', tip: DetailBoard.tip('fly') }] : []),
      ...(swim ? [{ label: 'Swim', value: `${swim} ft.`, kind: 'dice', tip: DetailBoard.tip('swim') }] : []),
      ...(climb ? [{ label: 'Climb', value: `${climb} ft.`, kind: 'dice', tip: DetailBoard.tip('climb') }] : []),
      ...(darkvision ? [{ label: 'Darkvision', value: `${darkvision} ft.`, kind: 'dice', tip: DetailBoard.tip('darkvision', text(darkTrait)) }] : []),
      ...(resistText ? [{ label: 'Resistance', value: resistText, kind: 'dmg', tip: DetailBoard.tip('resistance'), ...picks.resist }] : []),
      ...(immuneText ? [{ label: 'Immunity', value: immuneText, kind: 'dmg', tip: 'You take no damage of this type.' }] : []),
      ...(picks.more || []),
    ];
    // Spells by level. The trait they come from goes behind the ladder's title.
    const names = list => (list || []).map(spellDisplayName);
    const rungs = [
      ...(spells?.cantrips?.length && !spells.cantripChoices ? [{ label: 'Level 1 (cantrip)', spells: names(spells.cantrips) }]
        : spells?.cantripPick ? [{ label: 'Level 1 (cantrip)', spells: [`One of your choice from the ${spells.cantripPick.className.toLowerCase()} list`] }] : []),
      ...(spells?.level1?.length ? [{ label: 'Level 1', spells: names(spells.level1) }] : []),
      ...(spells?.level3?.length ? [{ label: 'Level 3', spells: names(spells.level3) }] : []),
      ...(spells?.level5?.length ? [{ label: 'Level 5', spells: names(spells.level5) }] : []),
    ];
    let ladder = null;
    if (rungs.length) {
      const first = rungs[0].spells[0].toLowerCase();
      const source = traits.find(e => text(e).toLowerCase().includes(first));
      if (source) traits = traits.filter(e => e !== source);
      ladder = { title: source?.name || 'Racial Spells', tip: source ? text(source) : '', rungs };
    }
    const lineage = subrace?.name ? subrace.name.replace(/^Variant; (.+)$/, '$1 (variant)') : '';
    return {
      name: lineage ? `${info.name}: ${lineage}` : info.name,
      src: subrace?.source || info.src,
      tiles, ladder, traits: DetailBoard.traitsFrom(traits), lore,
    };
  },

  // ---- RACE SKILLS AND FEAT ----
  _chosenSubrace() {
    const d = this.draft;
    return d.charSubrace ? d._raceInfo?.subraces?.find(sr => sr.name === d.charSubrace) : null;
  },

  // A lineage's skills add to its race's, unless it says they replace them.
  _raceSkillEntries() {
    const subrace = this._chosenSubrace();
    const own = subrace?.skillProficiencies || [];
    return subrace?.overwrite?.skillProficiencies ? own : [...(this.draft._raceInfo?.skillProficiencies || []), ...own];
  },

  // What the race leaves to the player: { count, from }, or null.
  _raceSkillChoice() {
    let count = 0;
    let from = null;
    this._raceSkillEntries().forEach(sp => {
      if (sp.choose) { count += sp.choose.count || 1; from = sp.choose.from; }
      if (sp.any) { count += sp.any === true ? 1 : sp.any; from = from || ALL_SKILL_KEYS; }
    });
    return count ? { count, from } : null;
  },

  // Some lineages offer "any skill or tool" (Githyanki, Tajuru Nation, Nephalia).
  // Returns how many picks they get. Each pick is stored as skill:key or tool:name.
  _raceMixedCount() {
    return (this._chosenSubrace()?.skillToolLanguageProficiencies || [])
      .flatMap(entry => entry.choose || [])
      .reduce((total, choice) => total + (choice.count || 1), 0);
  },

  _raceMixedPicks(kind) {
    const prefix = kind + ':';
    return (this.draft._raceMixedChoices || [])
      .filter(pick => pick && pick.startsWith(prefix))
      .map(pick => pick.slice(prefix.length));
  },

  // Skills the race gives, fixed and chosen, as sheet keys.
  _raceSkillKeys() {
    const d = this.draft;
    const keys = new Set();
    this._raceSkillEntries().forEach(sp => {
      Object.keys(sp).forEach(sk => { if (sp[sk] === true) keys.add(_normalizeSkillKey(sk)); });
    });
    [...(d._raceSkillChoices || []), ...this._raceMixedPicks('skill')].forEach(sk => keys.add(_normalizeSkillKey(sk)));
    return keys;
  },

  // Variant Human and Custom Lineage start with a feat of their choice.
  _raceGivesFeat() {
    const d = this.draft;
    if (!d._raceInfo) return false;
    const race = DndData.races.find(r => r.name === d._raceInfo.name && r.source === d._raceInfo.source);
    return !!(this._chosenSubrace()?.feats?.length || race?.feats?.length);
  },

  // The feat the background gives (Wildspacer: Tough), or the ones it lets you choose from (Rewarded).
  _bgFeatOptions() {
    return (this.draft._bgInfo?.featOptions || []).filter(n => typeof FeatRules !== 'undefined' && FeatRules.find(n));
  },

  _featStepNeeded() {
    return this._raceGivesFeat() || this._bgFeatOptions().length > 0;
  },

  // The feats the character starts with: the race's and the background's, as { name, choices }.
  _startingFeats() {
    const d = this.draft;
    return [
      ...(d._raceFeat && this._raceGivesFeat() ? [{ name: d._raceFeat, choices: d._raceFeatChoices || {} }] : []),
      ...(d._bgFeat && this._bgFeatOptions().includes(d._bgFeat) ? [{ name: d._bgFeat, choices: d._bgFeatChoices || {}, background: d.charBackground || d._bgInfo?.name }] : []),
    ];
  },

  // ---- TOOL PROFICIENCIES ACROSS STEPS ----
  _raceToolProf() {
    const d = this.draft;
    const subrace = d.charSubrace ? d._raceInfo?.subraces?.find(sr => sr.name === d.charSubrace) : null;
    return subrace?.toolProficiencies?.[0] || d._raceInfo?.toolProf || {};
  },

  // Tools each source gives outright, and those the player has picked.
  _toolSources() {
    const d = this.draft;
    const toolProf = d._bgInfo?.toolProf || {};
    const bgPicks = [...(d._bgToolChoices || [])];
    if (Object.keys(toolProf).some(k => /anyMusicalInstrument/i.test(k))) bgPicks.push(d._bgInstrumentChoice);
    if (Object.keys(toolProf).some(k => /anyGamingSet/i.test(k) || k.toLowerCase() === 'gaming set')) bgPicks.push(d._bgGamingSetChoice);
    return {
      fixed: {
        race: getFixedTools(this._raceToolProf()),
        background: getFixedTools(toolProf),
        class: d.charClass ? (getClassInfo(d.charClass)?.fixedToolProf || []) : [],
      },
      picks: [
        ...(d._raceToolChoices || []), ...this._raceMixedPicks('tool'), ...bgPicks, ...(d._classToolChoices || []),
        ...Object.values(d._toolReplacements || {}),
      ].filter(Boolean),
    };
  },

  _heldToolNames() {
    const { fixed, picks } = this._toolSources();
    return new Set([...Object.values(fixed).flat(), ...picks].map(t => t.toLowerCase()));
  },

  // Tools given outright by one source and also held from another. The PHB lets the
  // player take a different tool instead: [{ tool, sources }].
  _toolOverlaps() {
    const { fixed, picks } = this._toolSources();
    const LABELS = { race: 'your race', background: 'your background', class: 'your class' };
    const given = Object.entries(fixed).flatMap(([source, tools]) => tools.map(tool => ({ tool, source: LABELS[source] })));
    const seen = new Map();
    given.forEach(({ tool, source }) => {
      const key = tool.toLowerCase();
      seen.set(key, { tool, sources: [...(seen.get(key)?.sources || []), source] });
    });
    picks.forEach(pick => {
      const entry = seen.get(pick.toLowerCase());
      if (entry) entry.picked = true;
    });
    return [...seen.values()].filter(e => e.sources.length > 1);
  },

  _duplicateToolPick() {
    const picks = this._toolSources().picks;
    const lower = picks.map(t => t.toLowerCase());
    return picks.find((t, i) => lower.indexOf(t.toLowerCase()) !== i) || null;
  },

  // The artisan's tools a chosen equipment package gives, if no proficiency choice decides them.
  _bgGearNeedsTool() {
    const d = this.draft;
    const row = d._bgInfo?.startingEquipment?.[0];
    const items = row && d._bgEquipChoice ? (row[d._bgEquipChoice] || []) : [];
    if (!items.some(it => it?.equipmentType === 'toolArtisan')) return false;
    return !(d._bgToolChoices || []).some(t => ARTISAN_TOOL_NAMES.includes(t));
  },

  _raceAbilityChoice() {
    return { mode: this.draft._raceAbilityMode || 0, picks: this.draft._raceAbilityPicks || [] };
  },

  _langRequirements(d) {
    const parse = typeof parseLanguageProf === 'function'
      ? parseLanguageProf : () => ({ fixed: [], chooseCount: 0 });
    // The race's with its lineage's (a High Elf's extra language, a Duergar's Undercommon).
    const raceLang = d.charRace && typeof getRaceLanguages === 'function'
      ? getRaceLanguages(d.charRace, d.charSubrace) : { fixed: [], chooseCount: 0 };
    const bgLang = typeof backgroundLanguageProf === 'function' ? backgroundLanguageProf(d._bgInfo, raceLang.fixed) : parse(d._bgInfo?.languageProf || {});
    const fixed = [];
    raceLang.fixed.concat(bgLang.fixed).forEach(l => { if (!fixed.includes(l)) fixed.push(l); });
    if (!fixed.includes('Common')) fixed.unshift('Common');
    return { fixed, chooseCount: raceLang.chooseCount + bgLang.chooseCount };
  },

  _validateStep() {
    const d = this.draft;
    const step = this.steps[this.currentStep];
    if (step === 'race' && !d.charRace) return 'Please select a race before continuing.';
    if (step === 'race' && d._raceInfo?.subraces?.length && !d.charSubrace) return 'Please choose a lineage before continuing.';
    if (step === 'race' && d.charRace) {
      const subraceObj = d.charSubrace ? d._raceInfo?.subraces?.find(sr => sr.name === d.charSubrace) : null;
      const addSpells = getLineageSpells(d._raceInfo, subraceObj);
      const racialSpells = typeof parseRacialSpells === 'function'
        ? parseRacialSpells(addSpells, d.charSubrace || '', null, d._racialCantripChoice, d._racialCantripPick) : null;
      if (racialSpells?.abilityChoices?.length && !d._racialSpellAbility) return 'Please choose a spellcasting ability for your racial spells.';
      if (racialSpells?.cantripChoices?.length && d._racialCantripChoice == null) return 'Please choose a racial cantrip.';
      if (racialSpells?.cantripPick && !d._racialCantripPick) return `Please choose your race's cantrip from the ${racialSpells.cantripPick.className.toLowerCase()} spell list.`;
      const defenses = getRaceDefenses(d._raceInfo, subraceObj);
      if (defenses.resistChoice && !defenses.resistChoice.includes(d._raceResistChoice)) return defenses.ancestry ? 'Please choose your draconic ancestry.' : 'Please choose a damage resistance for your race.';
      if (raceSeasons(d._raceInfo, subraceObj).length && !SEASONS.includes(d._eladrinSeason)) return 'Please choose your season.';
      if ((d._raceInfo?.sizes?.length || 0) > 1 && !d._raceSizeChoice) return 'Please choose a size for your race.';
      const _needSkillChoices = this._raceSkillChoice();
      if (_needSkillChoices) {
        const _count = _needSkillChoices.count;
        if ((d._raceSkillChoices || []).length < _count) return `Please choose ${_count} skill proficienc${_count > 1 ? 'ies' : 'y'} for your race.`;
      }
    }
    if (step === 'race' && d.charRace) {
      const _mode = getRaceAbilityModes(d.charRace, d.charSubrace)[d._raceAbilityMode || 0];
      if (_mode) {
        const _picks = (d._raceAbilityPicks || []).filter(Boolean);
        if (_picks.length < _mode.slots.length) return 'Please choose your ability score increases.';
        if (new Set(_picks).size < _picks.length) return 'Please choose a different ability for each increase.';
      }
    }
    if (step === 'race' && d.charRace) {
      const _mixedCount = this._raceMixedCount();
      if ((d._raceMixedChoices || []).filter(Boolean).length < _mixedCount) {
        return `Please choose ${_mixedCount} skill or tool proficienc${_mixedCount > 1 ? 'ies' : 'y'} for your race.`;
      }
      const _raceSlots = getToolSlots(this._raceToolProf(), { includeSingleKinds: true });
      if ((d._raceToolChoices || []).filter(Boolean).length < _raceSlots.length) {
        return `Please choose ${_raceSlots.length === 1 ? 'a tool proficiency' : `${_raceSlots.length} tool proficiencies`} for your race.`;
      }
    }
    if (['race', 'background', 'class'].includes(step)) {
      const _twice = this._duplicateToolPick();
      if (_twice) return `You've chosen ${_twice} twice. Please choose a different tool.`;
    }
    if (step === 'feat' && this._raceGivesFeat()) {
      if (!d._raceFeat) return 'Please choose a feat before continuing.';
      const feat = FeatRules.find(d._raceFeat);
      const char = this._featCharacter();
      const pr = FeatRules.checkPrereqs(feat, char);
      if (!pr.met) return `${d._raceFeat} isn't open to this character. ${pr.text}.`;
      if (!FeatRules.isComplete(feat, d._raceFeatChoices || {}, char)) return `Please finish the choices for ${d._raceFeat}.`;
    }
    if (step === 'feat' && this._bgFeatOptions().length) {
      const options = this._bgFeatOptions();
      if (options.length === 1 && !d._bgFeat) d._bgFeat = options[0];
      if (!options.includes(d._bgFeat)) return `Please choose the feat your background gives you (${options.join(', ')}).`;
      const feat = FeatRules.find(d._bgFeat);
      if (!FeatRules.isComplete(feat, d._bgFeatChoices || {}, this._featCharacter())) return `Please finish the choices for ${d._bgFeat}.`;
      if (this._raceGivesFeat() && d._raceFeat === d._bgFeat && !FeatRules.isRepeatable(feat)) return `Your background already gives you ${d._bgFeat}. Choose a different feat for your race.`;
    }
    // Scores or class may have changed since the feat was picked.
    if (step === 'review' && this._raceGivesFeat() && d._raceFeat
      && !FeatRules.checkPrereqs(FeatRules.find(d._raceFeat), this._featCharacter()).met) {
      return `${d._raceFeat} is no longer open to this character. Go back to the Feat step and choose again.`;
    }
    if (step === 'background' && !d.charBackground) return 'Please select a background before continuing.';
    if (step === 'background' && d._bgInfo?.toolSets && d._bgToolSet == null) return `Please choose your ${d._bgInfo.toolSets.label.replace(/^your\s+/i, '').toLowerCase()} for your background: it decides your tool proficiencies.`;
    if (step === 'background' && d._bgInfo?.name === 'Custom Background' && !d._customBgEquipSource) return 'Please select a background to use as your equipment source.';
    if (step === 'background' && d._bgInfo?.startingEquipment?.length && !d._bgEquipChoice) return 'Please choose a starting equipment option (A or B) before continuing.';
    if (step === 'background' && d._bgInfo?.toolProf && Object.keys(d._bgInfo.toolProf).some(k => /anyMusicalInstrument/i.test(k)) && !d._bgInstrumentChoice) return 'Please choose a musical instrument proficiency for your background.';
    if (step === 'background' && d._bgInfo?.toolProf && Object.keys(d._bgInfo.toolProf).some(k => /anyGamingSet/i.test(k) || k.toLowerCase() === 'gaming set') && !d._bgGamingSetChoice) return 'Please choose a gaming set proficiency for your background.';
    if (step === 'background' && d._bgInfo) {
      const { skills, tools } = getBackgroundChoices(d._bgInfo);
      if (skills && (d._bgSkillChoices || []).length < skills.count) return `Please choose ${skills.count} skill proficienc${skills.count === 1 ? 'y' : 'ies'} for your background.`;
      const toolPicks = (d._bgToolChoices || []).filter(Boolean);
      if (toolPicks.length < tools.length) return `Please choose ${tools.length === 1 ? 'a tool proficiency' : `${tools.length} tool proficiencies`} for your background.`;
      if (new Set(toolPicks).size < toolPicks.length) return 'Please choose different tools for your background.';
    }
    if (step === 'background' && this._bgGearNeedsTool() && !d._bgEquipArtisanTool) return "Please choose which artisan's tools you start with.";
    if (step === 'background') {
      const { fixed, chooseCount } = this._langRequirements(d);
      if (chooseCount > 0) {
        const chosenLangs = (d._bgLanguages || []).filter(l => !fixed.includes(l));
        if (chosenLangs.length < chooseCount) return `Please choose ${chooseCount} language${chooseCount > 1 ? 's' : ''} (${chosenLangs.length}/${chooseCount} chosen).`;
      }
    }
    if (step === 'class') {
      if (!d.charClass) return 'Please select a class before continuing.';
      const info = d._classInfo;
      if (LevelUp.SUBCLASS_LEVELS[d.charClass] === 1) {
        if (!d.charSubclass) return `Please choose your ${DndData.classDetails[d.charClass]?.class?.subclassTitle || 'subclass'}.`;
        for (const c of this._firstLevelSubclassChoices(d.charClass, d.charSubclass)) {
          const saved = (d.subclassChoices || {})[ContentPacks._choiceKey(d.charClass, d.charSubclass, c.id)];
          const done = c.options ? !!saved : (saved || []).filter(Boolean).length === c.count && new Set(saved).size === c.count;
          if (!done) return `${c.label} (${d.charSubclass})`;
        }
      }
      if (info?.skillChoices) {
        const needed = info.skillChoices.count || 2;
        const chosen = (d._classSkillChoices || []).length;
        if (chosen < needed) return `Please choose ${needed} skill proficienc${needed === 1 ? 'y' : 'ies'} (${chosen}/${needed} selected).`;
      }
      if (info?.expertiseCount) {
        const chosen = (d._expertiseChoices || []).length;
        if (chosen < info.expertiseCount) return `Please choose ${info.expertiseCount} expertise skills (${chosen}/${info.expertiseCount} selected).`;
      }
      if (info?.fightingStyleLevel && info.fightingStyleLevel <= 1 && !d._fightingStyle) {
        if (getFightingStyles(d.charClass).length) return 'Please choose a Fighting Style for your class.';
      }
      if (info?.toolProfChoices?.length) {
        const totalNeeded = info.toolProfChoices.reduce((s, g) => s + g.count, 0);
        const chosen = (d._classToolChoices || []).filter(Boolean).length;
        if (chosen < totalNeeded) {
          const hasUnpickedCategory = info.toolProfChoices.some(g => g.type === 'artisanOrInstrument')
            && (d._classToolCategories || []).filter(Boolean).length < totalNeeded;
          if (hasUnpickedCategory) return `Please choose between Artisan's Tools or Musical Instrument.`;
          return `Please choose ${totalNeeded} tool proficienc${totalNeeded === 1 ? 'y' : 'ies'} (${chosen}/${totalNeeded} selected).`;
        }
      }
    }
    if (step === 'equipment') {
      const classInfo = d.charClass ? getClassInfo(d.charClass) : null;
      const equip = classInfo?.startingEquipment;
      if (equip?.defaultData?.length) {
        for (let i = 0; i < equip.defaultData.length; i++) {
          const row = equip.defaultData[i];
          const keys = Object.keys(row).filter(k => k !== '_');
          if (row._ || !keys.length) continue;
          if (!d[`_equipChoice_${i}`]) return 'Please choose a starting equipment option (A or B) before continuing.';
        }
      }
      // Validate instrument choice if the selected equipment option includes one
      if (equip?.defaultData?.length) {
        for (let i = 0; i < equip.defaultData.length; i++) {
          const row = equip.defaultData[i];
          if (row._) continue;
          const chosenKey = d[`_equipChoice_${i}`];
          if (chosenKey && Array.isArray(row[chosenKey]) && row[chosenKey].some(it => it?.equipmentType === 'instrumentMusical') && !d._equipInstrumentChoice) {
            return 'Please choose a musical instrument for your starting equipment.';
          }
        }
      }
      const spent = (d.inventory || []).reduce((sum, it) => sum + (it._valueCp || 0) / 100, 0);
      const available = d.gp || 0;
      if (spent > available) return `Not enough gold — you've spent ${spent.toFixed(2).replace(/\.00$/, '')} gp but only have ${available} gp available.`;
    }
    return null;
  },

  _warnStep() {
    const d = this.draft;
    const step = this.steps[this.currentStep];
    if (step === 'background' && d._bgCharacteristics?._lists) {
      const lists = d._bgCharacteristics._lists;
      const short = Object.entries(this.CHARACTERISTIC_LIMITS)
        .map(([key, limit]) => [key, limit, d._bgCharacteristics[key].length + (d._bgCharacteristics.own?.[key]?.length || 0)])
        .filter(([key, limit, have]) => lists[key]?.length && have < limit)
        .map(([key, limit, have]) => `${this.CHARACTERISTIC_LABELS[key]} (${have}/${limit})`);
      if (short.length) return `Still to choose: ${short.join(', ')}. You can also add these on the Chronicle tab later.`;
    }
    if (step === 'spells' && d.charClass) {
      const _ci = getClassInfo(d.charClass);
      const _nonRacial = (d.charSpells || []).filter(s => !s.racial);
      const _cantripsSel = _nonRacial.filter(s => s.level === 0).length;
      const _prepSel = _nonRacial.filter(s => s.level === 1).length;
      let _maxC = _ci?.cantripCount ?? null;
      // Spellbook casters: use spellbook count (6); otherwise known or prepared count
      let _maxP;
      if (_ci?.spellbookSpellsAtL1 != null) {
        _maxP = _ci.spellbookSpellsAtL1;
      } else {
        _maxP = _ci?.spellsKnownAtL1 ?? null;
        if (_maxP === null && _ci?.preparedSpellsProgression?.length) {
          _maxP = _ci.preparedSpellsProgression[0];
        }
        if (_maxP === null && _ci?.preparedSpellsFormula) {
          const _spAb = _ci.spellcastingAbility || 'int';
          _maxP = Math.max(1, 1 + Math.floor(((d[_spAb] || 10) - 10) / 2));
        }
      }
      if (_maxC !== null && _cantripsSel < _maxC) return `Choose ${_maxC} cantrip${_maxC !== 1 ? 's' : ''} (${_cantripsSel}/${_maxC} selected).`;
      const _spellLabel = _ci?.spellbookSpellsAtL1 != null ? 'spellbook spell' : '1st-level spell';
      if (_maxP !== null && _prepSel < _maxP) return `Choose ${_maxP} ${_spellLabel}${_maxP !== 1 ? 's' : ''} (${_prepSel}/${_maxP} selected).`;
    }
    if (step === 'abilities') {
      const ABS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
      const method = d._abilityMethod || 'standard';
      if (method === 'roll') {
        const assigned = ABS.filter(ab => d._rollAssign?.[ab] != null).length;
        if (assigned < 6) return `You have only assigned ${assigned}/6 rolled stats.`;
      } else if (method === 'standard') {
        const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
        const assigned = ABS.filter(ab => d[ab] && STANDARD_ARRAY.includes(d[ab])).length;
        if (assigned < 6) return `You have only assigned ${assigned}/6 standard array values.`;
      } else if (method === 'pointbuy') {
        const COSTS = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
        const spent = ABS.reduce((sum, ab) => sum + (COSTS[d[ab]] || 0), 0);
        const remaining = 27 - spent;
        if (remaining > 0) return `You have ${remaining} unspent point buy point${remaining !== 1 ? 's' : ''}.`;
      }
    }
    return null;
  },

  _showValidationWarning(msg) {
    this._warnBypassed = false;
    let banner = document.getElementById('wiz-validation-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'wiz-validation-banner';
      banner.style.cssText = 'background:var(--danger,#b71c1c);color:#fff;padding:8px 16px;border-radius:6px;margin:8px 0;font-size:0.88rem;font-weight:600;text-align:center;';
      const nav = document.getElementById('wizard-nav');
      if (nav) nav.insertAdjacentElement('beforebegin', banner);
    }
    let countdown = 3;
    banner.dataset.kind = 'warn';
    banner.style.background = '#c0720a';
    banner.style.display = 'block';
    const nextBtn = document.getElementById('wiz-next');
    if (nextBtn) nextBtn.disabled = true;
    const tick = () => {
      if (countdown > 0) {
        banner.textContent = `⚠ ${msg} Press Next again in ${countdown}s to continue anyway.`;
        countdown--;
        setTimeout(tick, 1000);
      } else {
        banner.textContent = `⚠ ${msg} Press Next to continue anyway.`;
        this._warnBypassed = true;
        if (nextBtn) nextBtn.disabled = false;
      }
    };
    tick();
  },

  _showValidationError(msg) {
    let banner = document.getElementById('wiz-validation-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'wiz-validation-banner';
      banner.style.cssText = 'background:var(--danger,#b71c1c);color:#fff;padding:8px 16px;border-radius:6px;margin:8px 0;font-size:0.88rem;font-weight:600;text-align:center;';
      const nav = document.getElementById('wizard-nav');
      if (nav) nav.insertAdjacentElement('beforebegin', banner);
    }
    banner.textContent = msg;
    banner.dataset.kind = 'error';
    banner.style.background = 'var(--danger,#b71c1c)';
    banner.style.display = 'block';
    setTimeout(() => { if (banner) banner.style.display = 'none'; }, 4000);
  },

  back() {
    if (this.currentStep > 0) {
      this.currentStep--;
      while (this.currentStep > 0 && this._stepSkipped(this.currentStep)) this.currentStep--;
      this.renderStep();
    }
  },

  finish() {
    const d = this.draft;
    d._meta = { wizardComplete: true };
    d.charName = d.charName?.trim() || 'New Character';

    // Save languages
    if (d._bgLanguages?.length) d.languages = d._bgLanguages;

    // Populate chronicle fields from selected suggested characteristics
    if (d._bgCharacteristics) {
      const sc = d._bgCharacteristics._lists || {};
      const own = d._bgCharacteristics.own || {};
      const pick = key => [...d._bgCharacteristics[key].map(i => sc[key]?.[i]), ...(own[key] || [])].filter(Boolean).join('\n');
      if (pick('traits')) d.personalityTraits = pick('traits');
      if (pick('ideals')) d.ideals = pick('ideals');
      if (pick('bonds')) d.bonds = pick('bonds');
      if (pick('flaws')) d.flaws = pick('flaws');
    }

    // Apply race ability score increases (2014 rules: ASIs come from race, not background)
    if (d._raceInfo) {
      const clamp = (ab, n) => Math.min(20, (d[ab] || 10) + n);
      Object.entries(getRacialAbilityBonuses(d.charRace, d.charSubrace, this._raceAbilityChoice())).forEach(([ab, n]) => { d[ab] = clamp(ab, n); });
    }

    // Set hit dice
    const classInfo = getClassInfo(d.charClass);
    if (classInfo) {
      d.hitDice = JSON.stringify([{ die: classInfo.hitDieFaces, total: 1, used: 0 }]);
      d.hpMax = d.hpMax || (classInfo.hitDieFaces + (Math.floor(((d.con || 10) - 10) / 2)));
      d.hpCurrent = d.hpMax;

      // Set saving throws
      classInfo.savingThrows.forEach(ab => { d['saveProf_' + ab] = true; });
    }

    // Helper: convert a raw equipment item entry to { name, qty }
    const capFirst = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
    const parseItemName = s => capFirst(stripTags(s.replace(/\|[^,)|]+/g, '').trim()));
    // Expand a single raw item entry into one or more { name, qty, category } objects
    // Packs get expanded into their contents
    let weaponUse = null; // counts the picks used, while the class's equipment is turned into items
    const expandItem = (it, getPackContents) => {
      if (!it) return [];
      if (weaponUse && WEAPON_PICKS[it.equipmentType]) {
        const picks = d._equipWeapons?.[it.equipmentType] || [];
        const names = Array.from({ length: it.quantity || 1 }, () => {
          const at = weaponUse[it.equipmentType] = (weaponUse[it.equipmentType] || 0) + 1;
          return picks[at - 1] || null;
        });
        const counts = new Map();
        names.forEach(n => counts.set(n, (counts.get(n) || 0) + 1));
        return [...counts].flatMap(([n, qty]) => (n ? expandItem(n, getPackContents).map(x => ({ ...x, qty }))
          : [{ name: equipTypeItemName(it.equipmentType, d._equipFocus), qty, category: 'adventuring gear' }]));
      }
      if (it.value != null) return []; // gold only, skip
      let baseName, qty;
      if (typeof it === 'string') {
        baseName = parseItemName(it);
        // Handle items like "Arrows (20)" → name "Arrows", qty 20
        const qtyMatch = baseName.match(/^(.*?)\s*\((\d+)\)\s*$/);
        if (qtyMatch) { baseName = capFirst(qtyMatch[1].trim()); qty = parseInt(qtyMatch[2]); } else qty = 1;
      } else if (it.equipmentType) {
        // Resolve tool/instrument placeholders to the specific chosen tool
        const toolChoices = d._classToolChoices?.filter(Boolean) || [];
        if ((it.equipmentType === 'toolArtisan' || it.equipmentType === 'instrumentMusical') && toolChoices.length) {
          baseName = toolChoices[0];
        } else {
          baseName = equipTypeItemName(it.equipmentType, d._equipFocus);
        }
        qty = it.quantity || 1;
      } else if (it.special) {
        baseName = capFirst(it.special);
        qty = it.quantity || 1;
      } else if (it.item || it.displayName) {
        // Prefer canonical name from DndData when we have an item reference
        const canonicalParsed = it.item ? parseItemName(it.item) : null;
        const dndMatch = canonicalParsed
          ? (DndData.allItems || []).find(i => i.name.toLowerCase() === canonicalParsed.toLowerCase())
          : null;
        const rawName = dndMatch
          ? dndMatch.name
          : (canonicalParsed || (it.displayName
              ? it.displayName.replace(/\s+\d+(\.\d+)?\s*(cp|sp|ep|gp|pp)$/i, '').trim()
              : ''));
        baseName = capFirst(rawName);
        qty = it.quantity || 1;
        // Handle names like "Arrows (20)" → name "Arrows", qty 20
        const qtyMatch = baseName.match(/^(.*?)\s*\((\d+)\)\s*$/);
        if (qtyMatch) { baseName = capFirst(qtyMatch[1].trim()); qty = parseInt(qtyMatch[2]) * (it.quantity || 1); }
      } else {
        return [];
      }
      // Resolve baseName to canonical DndData name (handles "10 feet of string" → "String (10 feet)", etc.)
      const _allDnd = DndData.allItems || [];
      const _low = baseName.toLowerCase();
      const _resolved = _allDnd.find(i => i.name.toLowerCase() === _low) || (() => {
        const m = _low.match(/^(\d+)\s+feet?\s+of\s+(.+)$/);
        if (m) {
          return _allDnd.find(i => i.name.toLowerCase() === `${m[2]} (${m[1]} feet)`)
              || _allDnd.find(i => i.name.toLowerCase() === `${m[2]} (${m[1]} ft.)`)
              || _allDnd.find(i => i.name.toLowerCase() === m[2]);
        }
        return null;
      })();
      if (_resolved) baseName = _resolved.name;

      // Check if this is a pack — look it up in DndData
      const lowerName = baseName.toLowerCase();
      if (lowerName.includes("pack") && typeof getPackContents === 'function') {
        const contents = getPackContents(lowerName);
        if (contents?.length) return contents;
      }
      return [{ name: baseName, qty, category: 'adventuring gear' }];
    };

    const getPackContents = (packName) => {
      const allItems = DndData.allItems || DndData.items || [];
      const pack = allItems.find(i => i.name.toLowerCase() === packName && i.packContents?.length);
      if (!pack) return null;
      return pack.packContents.flatMap(c => expandItem(c, null));
    };

    const _CONTAINER_NAMES = /^(backpacks?|bags? of holding|chests?|sacks?|haversacks?|portable holes?|heward's handy haversacks?|pouche?s?)$/i;
    const _singularize = n => n
      .replace(/ches$/i, 'ch').replace(/ies$/i, 'y').replace(/([^aeiou])s$/i, '$1')
      .replace(/^./, c => c.toUpperCase());

    // Liquid vessel names — must match Sheet._LIQUID_CONTAINERS
    const _LIQUID_NAMES = new Set(['waterskin','flask','vial','jug','pitcher','pot','tankard','bottle']);
    const _LIQUID_PINTS = { waterskin:4, flask:1, vial:1, jug:1, pitcher:1, pot:1, tankard:1, bottle:1 };
    const _isLiquid = n => _LIQUID_NAMES.has((n || '').toLowerCase().trim());

    const toInvEntry = ({ name, qty }) => {
      const allItems = DndData.allItems || [];
      const found = allItems.find(i => i.name.toLowerCase() === name.toLowerCase())
               || allItems.find(i => i.name.toLowerCase() === _singularize(name).toLowerCase());
      // Volume-only containerCapacity (liquid vessels) should NOT become folder containers — matches sheet.js logic
      const hasVolumeOnlyCapacity = found?.containerCapacity
        && !found.containerCapacity.weight
        && !found.containerCapacity.item
        && found.containerCapacity.volume;
      const isLiquid = _isLiquid(name);
      const isContainer = !isLiquid && !!(
        (!hasVolumeOnlyCapacity && (found?.containerCapacity || found?.capacity)) ||
        _CONTAINER_NAMES.test(name || '')
      );
      // When splitting plural-named containers into individual entries, use the singular form
      const entryName = (isContainer && (qty || 1) > 1) ? _singularize(name) : name;
      const fullWeight = found?.weight || 0;
      const maxPints = isLiquid ? (_LIQUID_PINTS[(name || '').toLowerCase().trim()] || 0) : 0;
      const PINT_LBS = 1;
      const emptyWeight = isLiquid ? Math.max(0, fullWeight - maxPints * PINT_LBS) : 0;
      const makeOne = () => ({
        name: entryName,
        qty: isContainer ? 1 : (qty || 1),
        type: found?._type || '',
        typeCode: String(found?.type || '').split('|')[0],
        damage: found?._dmgStr || '',
        properties: found?._propStr || '',
        weight: fullWeight,
        value: found?._valueStr || '',
        // Starting gear is given, not bought. Only items bought in the equipment step cost gold.
        _valueCp: 0,
        ac: found?.ac || 0,
        rarity: found?.rarity || 'none',
        category: isContainer ? 'gear' : (found?._category || 'gear'),
        isContainer, containerOpen: true, containerId: null,
        ...(isContainer && {
          containerKey: Date.now().toString(36) + Math.random().toString(36).slice(2),
          containerCapacity: found?.containerCapacity || null,
          capacityStr: found?.capacity || null,
        }),
        ...(isLiquid && {
          pints: maxPints,
          emptyWeight,
          liquidKey: Date.now().toString(36) + Math.random().toString(36).slice(2),
        }),
      });
      // Containers don't stack — expand qty into separate entries
      if (isContainer && (qty || 1) > 1) {
        return Array.from({ length: qty }, () => makeOne());
      }
      return makeOne();
    };

    // Merge background starting equipment into inventory
    if (d._bgInfo?.startingEquipment?.length && d._bgEquipChoice) {
      const bgRow = d._bgInfo.startingEquipment[0];
      const chosenArtisanTool = (d._bgToolChoices || []).find(t => ARTISAN_TOOL_NAMES.includes(t)) || d._bgEquipArtisanTool;
      const bgItems = (bgRow[d._bgEquipChoice] || []).map(it => {
        if (it?.equipmentType === 'toolArtisan' && chosenArtisanTool) return chosenArtisanTool;
        if (it?.equipmentType === 'instrumentMusical' && d._bgInstrumentChoice) return d._bgInstrumentChoice;
        if (it?.equipmentType === 'setGaming' && d._bgGamingSetChoice) return d._bgGamingSetChoice;
        return it;
      });
      const bgInventory = bgItems.flatMap(it => expandItem(it, getPackContents)).flatMap(item => [].concat(toInvEntry(item)));
      d.inventory = [...(d.inventory || []), ...bgInventory];
    }

    // Merge class equipment choices into inventory
    weaponUse = {};
    if (d._equipChoices) {
      const classItems = Object.values(d._equipChoices)
        .flatMap(arr => (arr || []).flatMap(it => expandItem(it, getPackContents)))
        .flatMap(item => [].concat(toInvEntry(item)));
      d.inventory = [...(d.inventory || []), ...classItems];
    }

    // Merge mandatory class equipment (always-included items, row._)
    if (d._mandatoryEquip?.length) {
      const mandatoryItems = d._mandatoryEquip.flatMap(it => expandItem(it, getPackContents)).flatMap(item => [].concat(toInvEntry(item)));
      d.inventory = [...(d.inventory || []), ...mandatoryItems];
    }
    weaponUse = null;

    // Deduplicate inventory: merge non-container entries with the same name; containers are always kept separate
    if (d.inventory?.length) {
      const merged = [];
      for (const item of d.inventory) {
        if (item.isContainer || item.liquidKey) {
          merged.push({ ...item });
        } else {
          const existing = merged.find(i => i.name.toLowerCase() === item.name.toLowerCase() && !i.isContainer && !i.liquidKey);
          if (existing) existing.qty += item.qty || 1;
          else merged.push({ ...item });
        }
      }
      d.inventory = merged;
      // The armor and shield the class starts with are worn, so the AC counts them from the start.
      const kind = i => String(i.typeCode || '').toUpperCase();
      const body = d.inventory.find(i => i.category === 'armor' && ['LA', 'MA', 'HA'].includes(kind(i)));
      const shield = d.inventory.find(i => i.category === 'armor' && kind(i) === 'S');
      if (body) body.equipped = true;
      if (shield) shield.equipped = true;
    }

    // Apply racial spells from race
    const _subraceObj = d.charSubrace ? d._raceInfo?.subraces?.find(sr => sr.name === d.charSubrace) : null;
    // Walking speed: the lineage's own (a Wood Elf's 35) wins over the race's.
    if (d._raceInfo) d.speed = getRaceSpeeds(d._raceInfo, _subraceObj).walk;
    const _addSpells = getLineageSpells(d._raceInfo, _subraceObj);
    if (_addSpells.length) {
      const racialSpells = parseRacialSpells(_addSpells, d.charSubrace || '', null, d._racialCantripChoice, d._racialCantripPick);
      const racialEntries = [];
      const capName = n => n ? (DndData.spells.find(s => s.name.toLowerCase() === n.toLowerCase())?.name || n.replace(/\b\w/g, c => c.toUpperCase())) : n;
      racialSpells.cantrips.forEach(name => { if (name) racialEntries.push({ name: capName(name), level: 0, prepared: true, racial: true }); });
      racialSpells.level1.forEach(name => {
        const spell = DndData.spells.find(s => s.name.toLowerCase() === name.toLowerCase());
        if (spell && !(d.charSpells || []).some(s => s.name === spell.name)) racialEntries.push({ name: spell.name, level: spell.level, prepared: true, alwaysPrepared: true, racial: true });
      });
      // Level 3+ spells arrive with those levels
      d.charSpells = [...(d.charSpells || []), ...racialEntries];
      if (d._raceInfo.flySpeed) d.flySpeed = d._raceInfo.flySpeed;
      // Store chosen spellcasting ability for racial spells
      if (d._racialSpellAbility) d.racialSpellAbility = d._racialSpellAbility;
      else if (racialSpells.ability) d.racialSpellAbility = racialSpells.ability;
      // Store chosen cantrip index (e.g. Astral Elf)
      if (d._racialCantripChoice != null) d.racialCantripChoice = d._racialCantripChoice;
      // And the cantrip picked from a class's list (High Elf, Kobold)
      if (racialSpells.cantripPick && d._racialCantripPick) d.racialCantripPick = d._racialCantripPick;
    }

    // Apply race size choice
    if (d._raceSizeChoice) d.charSize = d._raceSizeChoice;
    // A Dragonborn's ancestry. The sheet puts the resistance on when it opens.
    if (d._raceResistChoice) d.raceResistChoice = d._raceResistChoice;
    if (d._draconicAncestry) d.draconicAncestry = d._draconicAncestry;
    // An eladrin's season.
    if (SEASONS.includes(d._eladrinSeason) && raceSeasons(d._raceInfo, this._chosenSubrace()).length) d.eladrinSeason = d._eladrinSeason;

    // Apply race skill proficiencies (fixed ones like Astral Elf -> Perception, and chosen ones like Changeling)
    const _specSkills = this._raceSkillEntries();
    _specSkills.forEach(sp => {
      Object.keys(sp).forEach(sk => {
        if (sp[sk] === true) {
          const key = _normalizeSkillKey(sk);
          if (key) d['skillProf_' + key] = true;
        }
      });
    });
    // Apply chosen skill proficiencies (e.g. Changeling Instincts)
    [...(d._raceSkillChoices || []), ...this._raceMixedPicks('skill')].forEach(sk => {
      const key = _normalizeSkillKey(sk);
      if (key) d['skillProf_' + key] = true;
    });

    // Add attacks granted by selected character options (e.g. Gift of the Aetherborn → Drain Life)
    (d.charOptions || []).forEach(optName => {
      const optInfo = DndData.charOptions.find(o => o.name === optName);
      if (optInfo?._grantsAttack) {
        const atk = optInfo._grantsAttack;
        if (!d.attacks) d.attacks = [];
        if (!d.attacks.some(a => a.name === atk.name)) d.attacks.push({ ...atk });
      }
    });

    // Apply tool proficiency choices from class step
    if (d._classToolChoices?.length) {
      const existing = new Set((d.toolProficiencies || []).map(t => t.toLowerCase()));
      const toAdd = d._classToolChoices.filter(Boolean).filter(t => !existing.has(t.toLowerCase()));
      if (toAdd.length) d.toolProficiencies = [...(d.toolProficiencies || []), ...toAdd];
      // Add the chosen tool/instrument to inventory with full item data if available
      d._classToolChoices.filter(Boolean).forEach(toolName => {
        const found = (DndData.allItems || []).find(i => i.name.toLowerCase() === toolName.toLowerCase());
        const invEntry = found ? toInvEntry({ name: found.name, qty: 1 }) : {
          name: toolName, qty: 1, type: '', damage: '', properties: '',
          weight: 0, value: '', _valueCp: 0, ac: 0, rarity: 'none', category: 'gear',
          isContainer: false, containerOpen: false, containerId: null,
        };
        d.inventory = [...(d.inventory || []), invEntry];
      });
    }
    // Apply fixed class tool proficiencies (e.g. Rogue's Thieves' Tools)
    {
      const classInfo = d.charClass ? getClassInfo(d.charClass) : null;
      const fixedProfs = classInfo?.fixedToolProf || [];
      if (fixedProfs.length) {
        const existing = new Set((d.toolProficiencies || []).map(t => t.toLowerCase()));
        fixedProfs.forEach(toolName => {
          if (!existing.has(toolName.toLowerCase())) {
            d.toolProficiencies = [...(d.toolProficiencies || []), toolName];
            existing.add(toolName.toLowerCase());
          }
        });
        // Add fixed tool items to inventory if they're physical items in equipment
        // (they often appear in the class starting equipment by name, so no need to double-add here)
      }
    }

    // Apply fixed tool proficiencies from background and mark background as already applied
    // so the sheet's applyBackgroundSelection doesn't overwrite toolProficiencies on first load
    if (d._bgInfo) {
      const existingTools = new Set((d.toolProficiencies || []).map(t => t.toLowerCase()));
      if (d._bgInfo.toolProf) {
        for (const [key, val] of Object.entries(d._bgInfo.toolProf)) {
          // Handle instrument choice (anyMusicalInstrument)
          if (/anyMusicalInstrument/i.test(key) && d._bgInstrumentChoice) {
            if (!existingTools.has(d._bgInstrumentChoice.toLowerCase())) {
              d.toolProficiencies = [...(d.toolProficiencies || []), d._bgInstrumentChoice];
              existingTools.add(d._bgInstrumentChoice.toLowerCase());
            }
          // Handle gaming set choice (anyGamingSet or "gaming set")
          } else if ((/anyGamingSet/i.test(key) || key.toLowerCase() === 'gaming set') && d._bgGamingSetChoice) {
            if (!existingTools.has(d._bgGamingSetChoice.toLowerCase())) {
              d.toolProficiencies = [...(d.toolProficiencies || []), d._bgGamingSetChoice];
              existingTools.add(d._bgGamingSetChoice.toLowerCase());
            }
          // Handle fixed tool proficiencies (skip generic "gaming set" — handled above)
          } else if (val === true && key.toLowerCase() !== 'gaming set') {
            const name = key.split('|')[0];
            if (!existingTools.has(name.toLowerCase())) {
              d.toolProficiencies = [...(d.toolProficiencies || []), name];
              existingTools.add(name.toLowerCase());
            }
          }
        }
      }
      // Race tools, what the background picked, and tools taken in place of a repeated one.
      [
        ...getFixedTools(this._raceToolProf()), ...(d._raceToolChoices || []), ...this._raceMixedPicks('tool'),
        ...(d._bgToolChoices || []), ...Object.values(d._toolReplacements || {}),
      ].filter(Boolean).forEach(name => {
        if (!existingTools.has(name.toLowerCase())) {
          d.toolProficiencies = [...(d.toolProficiencies || []), name];
          existingTools.add(name.toLowerCase());
        }
      });
      // Mark the background as applied so the sheet won't overwrite toolProficiencies on init
      d._appliedBg = d.charBackground;
    }

    // Apply expertise choices from class step
    // (Thieves' tools: the key the sheet gives "Thieves' Tools".)
    (d._expertiseChoices || []).forEach(sk => { d[sk === 'tool:thieves' ? 'toolExpert_tool_thieves_tools' : 'skillExpert_' + sk] = true; });

    // Feat from the race
    if (d._raceFeat && this._raceGivesFeat() && !(d.feats || []).some(f => (typeof f === 'string' ? f : f.name) === d._raceFeat)) {
      const get = k => d[k];
      const set = (k, v) => { d[k] = v; };
      const conBefore = Math.floor(((d.con || 10) - 10) / 2);
      const entry = FeatRules.apply({ name: d._raceFeat, choices: d._raceFeatChoices || {} }, get, set);
      d.feats = [...(d.feats || []), entry];
      // Hit points were worked out before the feat raised Constitution.
      const gain = Math.floor(((d.con || 10) - 10) / 2) - conBefore;
      if (gain) { d.hpMax = (d.hpMax || 0) + gain; d.hpCurrent = d.hpMax; }
      FeatRules.syncSpells(get, set);
      FeatRules.syncHitPoints(d, get, set);
    }

    // Feat from the background
    const _bgFeat = this._startingFeats().find(f => f.background);
    if (_bgFeat && !(d.feats || []).some(f => (typeof f === 'string' ? f : f.name) === _bgFeat.name)) {
      const get = k => d[k];
      const set = (k, v) => { d[k] = v; };
      const conBefore = Math.floor(((d.con || 10) - 10) / 2);
      d.feats = [...(d.feats || []), FeatRules.apply(_bgFeat, get, set)];
      const gain = Math.floor(((d.con || 10) - 10) / 2) - conBefore;
      if (gain) { d.hpMax = (d.hpMax || 0) + gain; d.hpCurrent = d.hpMax; }
      FeatRules.syncSpells(get, set);
      FeatRules.syncHitPoints(d, get, set);
    }

    // Apply fighting style as a feat
    if (d._fightingStyle) {
      if (!d.feats) d.feats = [];
      if (!d.feats.some(f => (typeof f === 'string' ? f : f.name).toLowerCase() === d._fightingStyle.toLowerCase())) {
        d.feats.push(d._fightingStyle);
      }
    }

    // Apply Ranger Favored Enemy / Favored Terrain (level 1 choices)
    if (d._favoredEnemy) d.favoredEnemies = [d._favoredEnemy];
    if (d._favoredTerrain) d.favoredTerrains = [d._favoredTerrain];

    // Spells picked for a subclass in the class step
    this._firstLevelSubclassChoices(d.charClass, d.charSubclass).filter(c => !c.options).forEach(c => {
      ((d.subclassChoices || {})[ContentPacks._choiceKey(d.charClass, d.charSubclass, c.id)] || []).forEach(name => {
        const spell = DndData.spells.find(s => s.name === name);
        if (spell && !d.charSpells.some(s => s.name === name)) d.charSpells.push(...ContentPacks.spells([[name, spell.level]]));
      });
    });

    // Auto-populate class, race, and feat resources
    if (typeof ClassResources !== 'undefined') {
      ClassResources.addStartingResources(d);
    }

    // Auto-set spell slots based on class at level 1
    if (d.charClass && typeof getSpellSlots === 'function') {
      const slots = getCharacterSpellSlots([{ className: d.charClass, level: 1, subclassName: d.charSubclass || '' }]);
      for (let i = 0; i < 9; i++) {
        d[`slotMax_${i + 1}`] = slots[i];
      }
    }

    // Set spellcasting ability from class
    if (classInfo?.spellcastingAbility) {
      d.spellcastingAbility = classInfo.spellcastingAbility;
    }

    // Deduct gold spent on purchased equipment, converting leftover fractions to sp/cp
    const spentCp = (d.inventory || []).reduce((sum, it) => sum + (it._valueCp || 0) * (it.qty || 1), 0);
    const startingCp = Math.round((d.gp || 0) * 100);
    const remainingCp = Math.max(0, startingCp - spentCp);
    d.gp = Math.floor(remainingCp / 100);
    const leftoverCp = remainingCp - d.gp * 100;
    d.sp = (d.sp || 0) + Math.floor(leftoverCp / 10);
    d.cp = (d.cp || 0) + (leftoverCp % 10);

    // Init combat state
    d.combat = { actionUsed: false, bonusActionUsed: false, reactionUsed: false, movementUsed: 0, freeInteractionUsed: false, concentratingOn: null, conditions: [], exhaustionLevel: 0, equippedMainHand: null, equippedOffHand: null };

    // Save a snapshot of the just-finished character: a respec can go back to the
    // build as made. Excludes _meta (recreated by the store)
    // and _creationSnapshot itself to avoid nesting a copy inside the copy.
    {
      // The rules data's details the wizard worked from aren't kept (CharStore.WIZARD_LEFTOVERS).
      CharStore._dropWizardLeftovers(d);
      const snap = { ...d };
      delete snap._meta;
      delete snap._creationSnapshot;
      d._creationSnapshot = JSON.stringify(snap);
    }

    const id = CharStore.createCharacter(d);
    Router.navigate('#sheet/' + id);
  },

  // Steps that don't apply to this character.
  _stepSkipped(index) {
    const step = this.steps[index];
    if (step === 'spells') return !this._isSpellcaster();
    if (step === 'feat') return !this._featStepNeeded();
    return false;
  },

  // Whether the class casts at 1st level: cantrips, or spell slots. A Paladin's and a Ranger's
  // Spellcasting comes at 2nd level, so they have no spells to pick here.
  _isSpellcaster() {
    if (!this.draft.charClass) return false;
    const info = getClassInfo(this.draft.charClass);
    if (!info) return false;
    const cls = DndData.classDetails[this.draft.charClass]?.class;
    if (!(cls?.casterProgression || cls?.spellcastingAbility)) return false;
    return !!info.cantripCount || getCharacterSpellSlots([{ className: this.draft.charClass, level: 1, subclassName: this.draft.charSubclass }]).some(n => n > 0);
  },

  _renderProgress() {
    const bar = document.getElementById('wizard-progress');
    if (!bar) return;
    bar.innerHTML = '';
    let shown = 0;
    const lastShown = this.steps.length - 1;
    this.steps.forEach((s, i) => {
      if (s === 'feat' && !this._featStepNeeded()) return;
      shown++;
      const step = document.createElement('div');
      const isOptionsLocked = this.steps[i] === 'options' && !(typeof is2014Enabled === 'function' && is2014Enabled());
      step.dataset.step = s;
      step.className = 'wiz-step' + (i === this.currentStep ? ' active' : '') + (i < this.currentStep ? ' done' : '') + (isOptionsLocked ? ' locked' : '');
      if (isOptionsLocked) {
        step.title = 'Enable 2014 content to unlock this step';
      }
      const maxVisited = this.maxVisitedStep || 0;
      const isVisited = i <= maxVisited && i > this.currentStep;
      if (isVisited) step.className += ' visited';
      step.innerHTML = `<div class="wiz-step-dot">${i < this.currentStep ? '✓' : shown}</div><div class="wiz-step-label">${this.stepLabels[i]}</div>`;
      if (i !== this.currentStep && i <= maxVisited && !isOptionsLocked) {
        step.style.cursor = 'pointer';
        step.addEventListener('click', () => { this.currentStep = i; this.renderStep(); });
      }
      bar.appendChild(step);
      if (i < lastShown) {
        const line = document.createElement('div');
        line.className = 'wiz-step-line' + (i < this.currentStep ? ' done' : '');
        bar.appendChild(line);
      }
    });
  },

  _renderNav() {
    const nav = document.getElementById('wizard-nav');
    if (!nav) return;
    const isFirst = this.currentStep === 0;
    const isLast = this.currentStep === this.steps.length - 1;
    nav.innerHTML = `
      <button class="btn btn-lg ${isFirst ? 'btn-disabled' : ''}" id="wiz-back" ${isFirst ? 'disabled' : ''}>← Back</button>
      <button class="btn btn-primary btn-lg" id="wiz-next">${isLast ? 'Create Character ✓' : 'Next →'}</button>
    `;
    nav.querySelector('#wiz-back')?.addEventListener('click', () => this.back());
    nav.querySelector('#wiz-next')?.addEventListener('click', () => {
      if (isLast) {
        if (!this.draft.charName?.trim()) {
          this._showValidationError('Please enter a character name before finishing.');
          const nameInput = document.getElementById('wiz-char-name');
          if (nameInput) { nameInput.focus(); nameInput.style.outline = '2px solid var(--danger, #c00)'; }
          return;
        }
        this.finish();
      } else {
        this.next();
      }
    });
  },

  // ========== STEP: RACE ==========
  // One row per lineage, with a column only for what at least one of them has.
  _lineageTableHtml(info, chosen) {
    const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const names = list => list.map(spellDisplayName).join(', ');
    // Cantrips and level 1 spells arrive together, so they share a column and the table stays narrow.
    // A lineage kept only for characters saved with it isn't offered (a SCAG descent with every option together).
    const lineages = info.subraces.filter(sr => !sr._hidden);
    const firstColumn = lineages.some(sr => getLineageSummary(info, sr).spells.level1.length) ? 'Level 1' : 'Cantrip';
    const rows = lineages.map(sr => {
      const s = getLineageSummary(info, sr);
      const other = [
        ...s.traits.map(t => `<span class="wiz-lineage-trait" title="${esc(t.text)}">${esc(t.name)}</span>`),
        ...(s.darkvision ? [`Darkvision ${s.darkvision} ft.`] : []),
        ...(s.speed?.fly ? [`Fly ${s.speed.fly === true ? 'speed' : `${s.speed.fly} ft.`}`] : []),
        ...(s.speed?.swim ? [`Swim ${s.speed.swim === true ? 'speed' : `${s.speed.swim} ft.`}`] : []),
        ...s.resist.map(r => `Resist ${esc(r)}`),
      ];
      return {
        sr,
        source: s.source,
        label: sr.name.replace(/^Variant; (.+)$/, '$1 (variant)'),
        columns: {
          'Ability Scores': esc(s.ability),
          [firstColumn]: [
            esc(s.spells.cantripChoices ? s.spells.cantripChoices.map(spellDisplayName).join(' or ') : s.spells.cantripPick ? `one ${s.spells.cantripPick.className.toLowerCase()} cantrip of your choice` : names(s.spells.cantrips)),
            esc(names(s.spells.level1)),
          ].filter(Boolean).join(', '),
          'Level 3': esc(names(s.spells.level3)),
          'Level 5': esc(names(s.spells.level5)),
          'Other Traits': other.join(', '),
        },
      };
    });
    // A column only for what at least one lineage has.
    const shown = Object.keys(rows[0].columns).filter(label => rows.some(r => r.columns[label] && r.columns[label] !== 'None'));
    const cell = (label, html) => `<td data-label="${label}"${html ? '' : ' class="is-empty"'}>${html || '—'}</td>`;
    // Each column's share follows its longest text, so none sits half empty. Fractions, not
    // content sizes, so the header and every row share the same columns. The cap stops one
    // long list of traits squeezing the rest: it wraps instead. The minimum keeps the longest
    // word whole when the window is narrow.
    const textOf = html => String(html || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
    const track = (label, texts) => {
      const all = [label, ...texts.map(textOf)];
      const share = Math.min(44, Math.max(...all.map(t => t.length)));
      // Capped: some text has no spaces to break at, like a list of abilities.
      const word = Math.min(14, Math.max(...all.flatMap(t => t.split(/\s+/)).map(w => w.length)));
      return `minmax(calc(${word + 1}ch + 16px), ${share}fr)`;
    };
    const columns = [
      track('Lineage', rows.map(r => `${r.label} ${r.source || ''}`)),
      ...shown.map(label => track(label, rows.map(r => r.columns[label]))),
    ].join(' ');
    return `
      <div class="wiz-lineage-title">Choose a Lineage</div>
      <table class="wiz-lineage-table" style="--lineage-cols: ${columns}">
        <thead><tr><th>Lineage</th>${shown.map(label => `<th>${label}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(r => `
          <tr class="wiz-lineage-row${chosen === r.sr.name ? ' selected' : ''}" data-lineage="${esc(r.sr.name)}"
              tabindex="0" role="button" aria-pressed="${chosen === r.sr.name}">
            <td data-label="Lineage"><span class="wiz-lineage-name">${esc(r.label)}</span>${r.source ? ` <span class="wiz-lineage-source">${esc(r.source)}</span>` : ''}</td>
            ${shown.map(label => cell(label, r.columns[label])).join('')}
          </tr>`).join('')}</tbody>
      </table>`;
  },

  _step_race(container) {
    const d = this.draft;
    container.innerHTML = `
      <div class="wiz-section">
        <h2 class="wiz-title">Choose Your Race</h2>
        <p class="wiz-desc">Your race determines your physical traits, innate abilities, and how you interact with the world.</p>
        <input type="text" id="wiz-race-search" data-combo="race-list" class="wiz-search" placeholder="Search races..." value="${d.charRace || ''}" autocomplete="off">
        <div id="wiz-race-preview" class="wiz-preview"></div>
      </div>
      <div id="wiz-optional-tooltip" style="display:none;position:fixed;z-index:9999;width:500px;max-width:min(500px,90vw);background:var(--parchment,#FDF1DC);border:1px solid var(--border,#C4A87A);border-radius:8px;padding:12px 16px;font-size:0.82rem;color:var(--ink-light,#3D2B18);line-height:1.55;box-shadow:0 6px 20px rgba(0,0,0,0.4);pointer-events:none"></div>`;
    const input = document.getElementById('wiz-race-search');
    const preview = document.getElementById('wiz-race-preview');
    const renderPreview = (info, subraceInfo) => {
      const subraceName = subraceInfo?.name || d.charSubrace || '';
      // Merge subrace physical stats — subrace values take priority
      const sr = subraceInfo;
      const darkvision = sr?.darkvision || info.darkvision;
      const { fly: flySpeed, swim: swimSpeed } = getRaceSpeeds(info, sr);
      const resist = (sr?.resist?.length ? sr.resist : info.resist) || [];
      const additionalSpells = getLineageSpells(info, subraceInfo);
      const racialSpells = typeof parseRacialSpells === 'function'
        ? parseRacialSpells(additionalSpells, subraceName, subraceInfo?.entries, d._racialCantripChoice, d._racialCantripPick) : { cantrips: [], level1: [], level3: [], level5: [], ability: null, abilityChoices: null, cantripChoices: null, cantripPick: null };
      const hasSpells = racialSpells.cantrips.length || racialSpells.level1.length || racialSpells.level3.length || racialSpells.level5.length;
      const abilityNames = { int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma', str: 'Strength', dex: 'Dexterity', con: 'Constitution' };
      const lineageChosen = !info.subraces.length || !!subraceInfo;
      const handlers = {};
      const picks = { more: [] };
      const redraw = () => showPreview(d.charRace);

      // ---- Ability increases (Half-Elf, Variant Human, Monsters of the Multiverse) ----
      const abilityModes = lineageChosen ? getRaceAbilityModes(d.charRace, subraceName) : [];
      const currentMode = abilityModes[d._raceAbilityMode || 0];
      if (currentMode) {
        const done = (d._raceAbilityPicks || []).filter(Boolean).length;
        const bonuses = Object.entries(getRacialAbilityBonuses(d.charRace, d.charSubrace, this._raceAbilityChoice()));
        picks.abilities = {
          pick: { key: 'abilities', ...this._pickState(currentMode.slots.length, done) },
          ...(done >= currentMode.slots.length && bonuses.length ? { value: bonuses.map(([ab, n]) => `${abilityNames[ab] || ab} +${n}`).join(', ') } : {}),
        };
        handlers.abilities = () => AbilityPicker.open({
          modes: abilityModes,
          mode: d._raceAbilityMode || 0,
          picks: d._raceAbilityPicks,
          onDone: (mode, chosen) => {
            d._raceAbilityMode = mode;
            d._raceAbilityPicks = chosen.map(ab => ab || '');
            redraw();
          },
        });
      }

      // ---- Size ----
      if ((info.sizes?.length || 0) > 1) {
        picks.size = {
          pick: { key: 'size', ...this._pickState(1, d._raceSizeChoice ? 1 : 0) },
          ...(d._raceSizeChoice ? { value: d._raceSizeChoice } : {}),
        };
        handlers.size = () => ChoicePopup.open({
          title: 'Size',
          sections: [{
            key: 'size', label: 'Choose 1', count: 1, selected: d._raceSizeChoice ? [d._raceSizeChoice] : [],
            options: info.sizes.map(s => ({ value: s, label: s, detail: DetailBoard.sizeDetail(s) })),
          }],
          onDone: result => { d._raceSizeChoice = result.size[0] || null; redraw(); },
        });
      }

      // ---- Skills ----
      const skillChoice = lineageChosen ? this._raceSkillChoice() : null;
      const fixedSkills = lineageChosen ? [...this._raceSkillKeys()].filter(k => !(d._raceSkillChoices || []).map(_normalizeSkillKey).includes(k) && !this._raceMixedPicks('skill').map(_normalizeSkillKey).includes(k)) : [];
      if (skillChoice || fixedSkills.length) {
        const chosen = d._raceSkillChoices || [];
        const names = [...fixedSkills, ...chosen.map(_normalizeSkillKey)].map(_skillLabel);
        picks.more.push({
          label: 'Skill Proficiencies',
          value: names.join(', ') || 'Nothing chosen yet',
          wide: names.join(', ').length > 42,
          tip: DetailBoard.tip('skills'),
          ...(skillChoice ? { pick: { key: 'raceSkills', ...this._pickState(skillChoice.count, chosen.length) } } : {}),
        });
        if (skillChoice) {
          handlers.raceSkills = () => ChoicePopup.open({
            title: 'Skill Proficiencies',
            sections: [{
              key: 'raceSkills', label: `Choose ${skillChoice.count}`, count: skillChoice.count, selected: chosen,
              options: skillChoice.from.map(sk => {
                const key = _normalizeSkillKey(sk);
                const held = fixedSkills.includes(key);
                return { value: sk, label: _skillLabel(key), disabled: held, reason: held ? 'already proficient' : '', detail: DetailBoard.skillDetail(key) };
              }),
            }],
            onDone: result => { d._raceSkillChoices = result.raceSkills; redraw(); },
          });
        }
      }

      // ---- Tools (Dwarf, Githyanki, ...) ----
      const toolSlots = lineageChosen ? getToolSlots(this._raceToolProf(), { includeSingleKinds: true }) : [];
      if (toolSlots.length) {
        const chosen = (d._raceToolChoices || []).filter(Boolean);
        picks.more.push({
          label: 'Tool Proficiency',
          value: chosen.join(', ') || 'Nothing chosen yet',
          tip: DetailBoard.tip('tools'),
          pick: { key: 'raceTools', ...this._pickState(toolSlots.length, chosen.length) },
        });
        handlers.raceTools = () => {
          const own = d._raceToolChoices || [];
          ChoicePopup.open({
            title: 'Tool Proficiency',
            sections: toolSlots.map((slot, i) => ({
              key: `slot${i}`, label: toolSlots.length > 1 ? `Tool ${i + 1}` : 'Choose 1', count: 1,
              selected: own[i] ? [own[i]] : [],
              options: this._toolOptions(slot.options, own),
            })),
            onDone: result => {
              d._raceToolChoices = toolSlots.map((_, i) => result[`slot${i}`]?.[0] || '');
              redraw();
            },
          });
        };
      }

      // ---- Any skill or tool (Githyanki, Tajuru Nation, Nephalia) ----
      const mixedCount = lineageChosen ? this._raceMixedCount() : 0;
      if (mixedCount) {
        const chosen = (d._raceMixedChoices || []).filter(Boolean);
        const nameOf = v => (v.startsWith('skill:') ? _skillLabel(v.slice(6)) : v.slice(v.indexOf(':') + 1));
        picks.more.push({
          label: 'Skill or Tool',
          value: chosen.map(nameOf).join(', ') || 'Nothing chosen yet',
          wide: chosen.map(nameOf).join(', ').length > 42,
          tip: 'Choose skills, tools, or some of each. You add your proficiency bonus to checks with them.',
          pick: { key: 'raceMixed', ...this._pickState(mixedCount, chosen.length) },
        });
        handlers.raceMixed = () => {
          const fixed = fixedSkills;
          ChoicePopup.open({
            title: 'Skill or Tool',
            sections: [{
              key: 'raceMixed', label: `Choose ${mixedCount}`, count: mixedCount, selected: chosen,
              options: [
                ...ALL_SKILL_KEYS.map(sk => {
                  const key = _normalizeSkillKey(sk);
                  const held = fixed.includes(key);
                  return { value: `skill:${key}`, label: _skillLabel(key), group: 'Skills', disabled: held, reason: held ? 'already proficient' : '', detail: DetailBoard.skillDetail(key) };
                }),
                ...this._toolOptions(getToolSlots({ any: 1 })[0].options, this._raceMixedPicks('tool')).map(o => ({ ...o, value: `tool:${o.value}` })),
              ],
            }],
            onDone: result => { d._raceMixedChoices = result.raceMixed; redraw(); },
          });
        };
      }

      // ---- A resistance to choose: a Dragonborn's ancestry ----
      const defenses = lineageChosen ? getRaceDefenses(info, subraceInfo) : null;
      if (defenses?.resistChoice) {
        const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
        const chosen = defenses.resistChoice.includes(d._raceResistChoice);
        picks.resist = {
          value: chosen ? `${cap(d._raceResistChoice)}${d._draconicAncestry ? ` (${d._draconicAncestry} dragon)` : ''}` : 'Nothing chosen yet',
          pick: { key: 'raceResist', ...this._pickState(1, chosen ? 1 : 0) },
        };
        handlers.raceResist = () => Wizard.chooseRaceResist(defenses, { dragon: d._draconicAncestry, type: d._raceResistChoice }, (type, dragon) => {
          d._raceResistChoice = type;
          d._draconicAncestry = dragon;
          redraw();
        });
      }

      // ---- An eladrin's season: it decides what Fey Step does ----
      const seasons = lineageChosen ? raceSeasons(info, subraceInfo) : [];
      if (seasons.length) {
        const chosen = SEASONS.includes(d._eladrinSeason) ? d._eladrinSeason : '';
        picks.more.push({
          label: 'Season',
          value: chosen || 'Nothing chosen yet',
          tip: 'Your season decides what your Fey Step does besides teleporting, from 3rd level. You can change it when you finish a long rest.',
          pick: { key: 'raceSeason', ...this._pickState(1, chosen ? 1 : 0) },
        });
        handlers.raceSeason = () => ChoicePopup.open({
          title: 'Season',
          sections: [{
            key: 'season', label: 'Choose 1', count: 1, selected: chosen ? [chosen] : [],
            note: 'It decides what your Fey Step does besides teleporting, from 3rd level. You can change it when you finish a long rest.',
            options: seasons.map(i => ({ value: i.name, label: i.name, detail: stripTags(i.entry || '') })),
          }],
          onDone: result => { d._eladrinSeason = result.season[0] || null; redraw(); },
        });
      }

      // ---- Spells (Astral Elf's cantrip, and spell abilities some races choose) ----
      if (lineageChosen && racialSpells.cantripChoices) {
        const chosen = d._racialCantripChoice;
        picks.more.push({
          label: 'Cantrip',
          value: chosen != null ? spellDisplayName(racialSpells.cantripChoices[chosen]) : 'Nothing chosen yet',
          tip: 'A spell you can cast whenever you like, without limit.',
          pick: { key: 'raceCantrip', ...this._pickState(1, chosen != null ? 1 : 0) },
        });
        handlers.raceCantrip = () => ChoicePopup.open({
          title: 'Cantrip',
          sections: [{
            key: 'raceCantrip', label: 'Choose 1', count: 1, selected: chosen != null ? [String(chosen)] : [],
            options: racialSpells.cantripChoices.map((name, i) => {
              const spell = DndData.spells.find(s => s.name.toLowerCase() === String(name).toLowerCase());
              return { value: String(i), label: spellDisplayName(name), detail: spell ? DetailBoard.shortText(spell.entries) : '' };
            }),
          }],
          onDone: result => {
            d._racialCantripChoice = result.raceCantrip.length ? Number(result.raceCantrip[0]) : null;
            redraw();
          },
        });
      }
      // "One cantrip of your choice from the wizard spell list" (High Elf, Kobold, Zendikar merfolk).
      if (lineageChosen && racialSpells.cantripPick) {
        const list = racialSpells.cantripPick.className;
        const chosen = d._racialCantripPick || '';
        picks.more.push({
          label: 'Cantrip',
          value: chosen ? spellDisplayName(chosen) : 'Nothing chosen yet',
          tip: `A cantrip of your choice from the ${list.toLowerCase()} spell list, which you know from your race.`,
          pick: { key: 'raceCantripPick', ...this._pickState(1, chosen ? 1 : 0) },
        });
        handlers.raceCantripPick = () => ChoicePopup.open({
          title: `Cantrip (${list} list)`,
          sections: [{
            key: 'raceCantripPick', label: 'Choose 1', count: 1, selected: chosen ? [chosen] : [],
            options: getSpellsForClass(list, '').filter(s => s.level === 0).sort((a, b) => a.name.localeCompare(b.name))
              .map(s => ({ value: s.name, label: spellDisplayName(s.name), detail: DetailBoard.shortText(s.entries) })),
          }],
          onDone: result => { d._racialCantripPick = result.raceCantripPick[0] || null; redraw(); },
        });
      }
      if (lineageChosen && racialSpells.abilityChoices) {
        const chosen = d._racialSpellAbility;
        picks.more.push({
          label: 'Spell Ability',
          value: chosen ? (abilityNames[chosen] || chosen) : 'Nothing chosen yet',
          tip: 'This ability decides how likely your racial spells are to hit, and how hard they are to resist.',
          pick: { key: 'raceSpellAbility', ...this._pickState(1, chosen ? 1 : 0) },
        });
        handlers.raceSpellAbility = () => ChoicePopup.open({
          title: 'Spell Ability',
          sections: [{
            key: 'raceSpellAbility', label: 'Choose 1', count: 1, selected: chosen ? [chosen] : [],
            options: racialSpells.abilityChoices.map(ab => ({ value: ab, label: abilityNames[ab] || ab, detail: DetailBoard.abilityDetail(ab) })),
          }],
          onDone: result => { d._racialSpellAbility = result.raceSpellAbility[0] || null; redraw(); },
        });
      } else if (lineageChosen && racialSpells.ability) {
        picks.more.push({ label: 'Spell Ability', value: abilityNames[racialSpells.ability] || String(racialSpells.ability).toUpperCase(), tip: 'This ability decides how likely your racial spells are to hit, and how hard they are to resist.' });
      }

      preview.innerHTML = lineageChosen
        ? this._raceBoardHtml(info, subraceInfo, racialSpells, picks)
        : '<div class="wiz-hint">Pick a lineage above to see its details.</div>';
      DetailBoard.bindPicks(preview, handlers);
    };

    const showPreview = (name, subraceOverride) => {
      const info = getRaceInfo(name);
      if (!info) {
        preview.innerHTML = '<div class="wiz-hint">Select a race to see details</div>';
        d.charRace = null; d._raceInfo = null; d.charSubrace = null;
        return;
      }
      if (d.charRace !== name) { d._raceAbilityMode = 0; d._raceAbilityPicks = []; d._raceToolChoices = []; d._raceSkillChoices = []; d._raceMixedChoices = []; d._raceFeat = null; d._raceFeatChoices = {}; d._raceResistChoice = null; d._draconicAncestry = null; d._eladrinSeason = null; }
      d.charRace = name;
      d._raceInfo = info;
      this._renderProgress();

      // Resolve subrace from override or saved draft
      const subraceInfo = subraceOverride
        ? info.subraces.find(sr => sr.name === subraceOverride)
        : (d.charSubrace ? info.subraces.find(sr => sr.name === d.charSubrace) : null);

      renderPreview(info, subraceInfo);

      // If this race has lineage choices, insert a comparison table at the top of the preview
      // so every option's differences are visible at once, without selecting each in turn.
      if (info.subraces.length > 0) {
        const pickerEl = document.createElement('div');
        pickerEl.className = 'wiz-lineage-picker';
        pickerEl.innerHTML = this._lineageTableHtml(info, d.charSubrace);
        const choose = row => {
          if (d.charSubrace !== row.dataset.lineage) { d._raceAbilityMode = 0; d._raceAbilityPicks = []; d._raceToolChoices = []; d._raceSkillChoices = []; d._raceMixedChoices = []; d._raceFeat = null; d._raceFeatChoices = {}; d._racialCantripPick = null; }
          d.charSubrace = row.dataset.lineage;
          this._renderProgress();
          showPreview(d.charRace);
          preview.querySelector(`.wiz-lineage-row[data-lineage="${CSS.escape(d.charSubrace)}"]`)?.focus();
        };
        pickerEl.querySelectorAll('.wiz-lineage-row').forEach(row => {
          row.addEventListener('click', () => choose(row));
          row.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(row); }
          });
        });
        preview.insertBefore(pickerEl, preview.firstChild);
      }
    };

    // Wire optional-feature badge tooltips (delegated so it works after every renderPreview)
    const _tooltip = document.getElementById('wiz-optional-tooltip');
    if (_tooltip) {
      preview.addEventListener('mouseenter', e => {
        const badge = e.target.closest('[data-wiz-tooltip]');
        if (!badge) return;
        const parts = badge.dataset.wizTooltip.split('||').filter(Boolean);
        const badgeLabel = badge.textContent.replace(/^Optional:\s*/,'').trim();
        _tooltip.innerHTML = `<div style="font-weight:700;font-size:0.85rem;margin-bottom:6px;color:var(--ink,#1A1208);border-bottom:1px solid var(--border,#C4A87A);padding-bottom:4px">${badgeLabel}</div>`
          + parts.map(p => `<p style="margin:0 0 6px">${p}</p>`).join('');
        _tooltip.style.display = 'block';
      }, true);
      preview.addEventListener('mousemove', e => {
        const badge = e.target.closest('[data-wiz-tooltip]');
        if (!badge) { _tooltip.style.display = 'none'; return; }
        const x = e.clientX + 14, y = e.clientY + 14;
        const tw = _tooltip.offsetWidth, th = _tooltip.offsetHeight;
        _tooltip.style.left = (x + tw > window.innerWidth ? e.clientX - tw - 8 : x) + 'px';
        _tooltip.style.top  = (y + th > window.innerHeight ? e.clientY - th - 8 : y) + 'px';
      }, true);
      preview.addEventListener('mouseleave', () => { _tooltip.style.display = 'none'; }, true);
    }

    input.addEventListener('change', () => { d.charSubrace = null; d._racialCantripChoice = undefined; d._racialCantripPick = null; d._racialSpellAbility = undefined; showPreview(input.value); });
    if (d.charRace) showPreview(d.charRace, d.charSubrace);
    else showPreview('');
  },

  // ========== STEP: BACKGROUND ==========
  _step_background(container) {
    const d = this.draft;
    container.innerHTML = `
      <div class="wiz-section">
        <h2 class="wiz-title">Choose Your Background</h2>
        <p class="wiz-desc">Your background defines where you came from and what skills you've picked up along the way. It grants skill proficiencies, tool proficiencies, languages, and a feature.</p>
        <input type="text" id="wiz-bg-search" data-combo="bg-list-wizard" class="wiz-search" placeholder="Search background..." value="${d.charBackground || ''}" autocomplete="off">
        <div id="wiz-bg-variants"></div>
        <div id="wiz-bg-preview" class="wiz-preview"></div>
        <div id="wiz-bg-characteristics"></div>
        <div id="wiz-bg-equip" class="wiz-bg-equip"></div>
        <div id="wiz-bg-gear-tool"></div>
      </div>`;
    const input = document.getElementById('wiz-bg-search');
    const preview = document.getElementById('wiz-bg-preview');
    const equipDiv = document.getElementById('wiz-bg-equip');
    const charDiv = document.getElementById('wiz-bg-characteristics');

    const stripPrice = s => s.replace(/\s+\d+(\.\d+)?\s*(cp|sp|ep|gp|pp)$/i, '').trim();
    const priceToGp = s => { const m = s?.match(/(\d+(?:\.\d+)?)\s*(cp|sp|ep|gp|pp)$/i); if (!m) return 0; const n = parseFloat(m[1]); return ({cp:0.01,sp:0.1,ep:0.5,gp:1,pp:10}[m[2].toLowerCase()] || 1) * n; };
    const cleanItem = it => {
      if (!it) return '';
      if (typeof it === 'string') return stripTags(it.replace(/\|[^,)|]+/g, '').trim());
      if (it.value != null) return (it.value / 100) + ' GP';
      if (it.displayName) {
        let name = stripPrice(it.displayName);
        // Resolve gaming set placeholder to the chosen gaming set
        if (/gaming set.*chosen|same as chosen/i.test(name) && d._bgGamingSetChoice) name = d._bgGamingSetChoice;
        return (it.quantity ? `${it.quantity}× ` : '') + name;
      }
      if (it.equipmentType) {
        const typeNames = { ...EQUIP_TYPE_LABELS, instrumentMusical: 'Musical Instrument (same as above)', setGaming: 'Gaming Set (same as above)' };
        // Resolve tool placeholder to the chosen background tool
        const _chosenTool = (d._bgToolChoices || []).find(t => ARTISAN_TOOL_NAMES.includes(t)) || d._bgEquipArtisanTool;
        if (it.equipmentType === 'toolArtisan' && _chosenTool) {
          return (it.quantity ? `${it.quantity}× ` : '') + _chosenTool;
        }
        // Resolve instrument placeholder to the chosen background instrument
        if (it.equipmentType === 'instrumentMusical' && d._bgInstrumentChoice) {
          return (it.quantity ? `${it.quantity}× ` : '') + d._bgInstrumentChoice;
        }
        // Resolve gaming set placeholder to the chosen background gaming set
        if (it.equipmentType === 'setGaming' && d._bgGamingSetChoice) {
          return (it.quantity ? `${it.quantity}× ` : '') + d._bgGamingSetChoice;
        }
        return (it.quantity ? `${it.quantity}× ` : '') + (typeNames[it.equipmentType] || it.equipmentType.replace(/([A-Z])/g, ' $1').trim().toLowerCase());
      }
      if (it.item) return (it.quantity ? `${it.quantity}× ` : '') + stripTags(it.item.replace(/\|[^,)|]+/g, '').trim());
      if (it.special) return it.special;
      return '';
    };
    const formatItemList = arr => {
      const parts = [];
      arr.forEach(it => {
        const name = cleanItem(it);
        if (name) parts.push(name);
        // If a displayName had an embedded price, emit it as a separate gold entry
        if (it?.displayName) {
          const gp = priceToGp(it.displayName);
          if (gp > 0) parts.push(gp + ' GP');
        }
        // Coins held in a pouch or purse
        if (it?.containsValue) parts.push((it.containsValue / 100) + ' GP');
      });
      const result = parts.filter(Boolean).join(', ');
      return result.charAt(0).toUpperCase() + result.slice(1);
    };
    const choiceGold = arr => arr.reduce((sum, it) => {
      if (!it) return sum;
      if (it.value != null) return sum + it.value / 100;
      if (it.containsValue) return sum + it.containsValue / 100;
      if (it.displayName) return sum + priceToGp(it.displayName);
      return sum;
    }, 0);

    const renderEquipPicker = (info) => {
      const equip = info.startingEquipment;
      if (!equip?.length) { equipDiv.innerHTML = ''; return; }
      const row = equip[0];
      const keys = Object.keys(row);
      if (!keys.length) { equipDiv.innerHTML = ''; return; }

      // Single option — auto-select silently, show as plain text
      if (keys.length === 1) {
        const onlyKey = keys[0];
        if (d._bgEquipChoice !== onlyKey) {
          const prevGold = choiceGold(row[d._bgEquipChoice] || []);
          d.gp = Math.max(0, (d.gp || 0) - prevGold + choiceGold(row[onlyKey]));
          d._bgEquipChoice = onlyKey;
          d._bgEquipGoldApplied = true;
        }
        const items = formatItemList(row[onlyKey]);
        equipDiv.innerHTML = `<div class="lu-section" style="margin-top:12px">
          <div class="lu-section-title">${info.name} Starting Equipment</div>
          <div class="lu-asi-options" style="flex-direction:column;gap:6px">
            <label class="lu-asi-choice selected" style="font-size:0.82rem;padding:6px 12px;pointer-events:none">
              <input type="radio" checked style="pointer-events:none">
              <span>${items}</span>
            </label>
          </div>
        </div>`;
        return;
      }

      const saved = d._bgEquipChoice || '';
      let html = `<div class="lu-section" style="margin-top:12px">`;
      html += `<div class="lu-section-title">${info.name} Starting Equipment</div>`;
      html += `<div class="lu-asi-options" style="flex-direction:column;gap:6px" id="bg-equip-choices">`;
      keys.forEach(k => {
        const items = formatItemList(row[k]);
        html += `<label class="lu-asi-choice${saved === k ? ' selected' : ''}" style="font-size:0.82rem;padding:6px 12px">
          <input type="radio" name="bg-equip" value="${k}" ${saved === k ? 'checked' : ''}>
          <span>${items}</span>
        </label>`;
      });
      html += `</div></div>`;
      equipDiv.innerHTML = html;

      // Apply gold for the already-selected choice on initial render
      if (saved && !d._bgEquipGoldApplied) {
        d.gp = (d.gp || 0) + choiceGold(row[saved] || []);
        d._bgEquipGoldApplied = true;
      }

      equipDiv.querySelectorAll('input[name="bg-equip"]').forEach(radio => {
        radio.addEventListener('change', () => {
          equipDiv.querySelectorAll('.lu-asi-choice').forEach(el => el.classList.remove('selected'));
          radio.closest('.lu-asi-choice').classList.add('selected');
          const prevGold = choiceGold(row[d._bgEquipChoice] || []);
          d._bgEquipChoice = radio.value;
          const newGold = choiceGold(row[radio.value] || []);
          d.gp = Math.max(0, (d.gp || 0) - prevGold + newGold);
          d._bgEquipGoldApplied = true;
        });
      });
    };

    const renderLangPicker = () => {
      // 2014 rules: languages come from the race (Common + a racial language, sometimes plus
      // a choice) and the background (choices). Compute both from the selected race/background.
      const { fixed, chooseCount } = this._langRequirements(d);

      // Reconcile stored selections: keep previously chosen languages that aren't already
      // granted as fixed, capped at the current choose count (race/background may have changed).
      const prevChosen = (d._bgLanguages || []).filter(l => !fixed.includes(l)).slice(0, chooseCount);
      d._bgLanguages = [...fixed, ...prevChosen];

      drawBgBoard();
    };

    const renderCustomBgEquipPicker = () => {
      // Each family together, variants indented under their parent.
      const sourceBgs = (DndData.backgrounds || [])
        .filter(b => b.name !== 'Custom Background' && b.startingEquipment?.length && getBackgroundFamily(b.name)?.parent === b)
        .sort((a, b) => a.name.localeCompare(b.name))
        .flatMap(b => [
          { bg: b, text: b.name },
          ...getBackgroundFamily(b.name).variants
            .filter(v => v.startingEquipment?.length)
            .map(v => ({ bg: v, text: `\u00A0\u00A0\u2514 ${backgroundVariantLabel(v, b.name)}` })),
        ]);

      const current = d._customBgEquipSource || '';
      equipDiv.innerHTML = `<div class="lu-section" style="margin-top:12px">
        <div class="lu-section-title">Equipment Package Source</div>
        <div class="custom-bg-equip-row">
          <select id="custom-bg-equip-source" class="wiz-search" style="margin-bottom:0;flex:1">
            <option value="">— Select a background —</option>
            ${sourceBgs.map(({ bg, text }) => `<option value="${bg.name}"${bg.name === current ? ' selected' : ''}>${text} [${bg._src || bg.source || '?'}]</option>`).join('')}
          </select>
        </div>
        <div id="custom-bg-equip-options"></div>
      </div>`;

      const optionsDiv = equipDiv.querySelector('#custom-bg-equip-options');
      if (current) {
        const srcInfo = getBackgroundInfo(current);
        if (srcInfo?.startingEquipment?.length) {
          const row = srcInfo.startingEquipment[0];
          const keys = Object.keys(row);
          const saved = d._bgEquipChoice || '';
          let html = `<div style="margin-top:8px"><div class="lu-asi-options" style="flex-direction:column;gap:6px">`;
          keys.forEach(k => {
            const items = formatItemList(row[k]);
            html += `<label class="lu-asi-choice${saved === k ? ' selected' : ''}" style="font-size:0.82rem;padding:6px 12px">
              <input type="radio" name="bg-equip" value="${k}" ${saved === k ? 'checked' : ''}>
              <span><strong>(${k.toUpperCase()})</strong> ${items}</span>
            </label>`;
          });
          html += `</div></div>`;
          optionsDiv.innerHTML = html;
          if (saved && !d._bgEquipGoldApplied) {
            d.gp = (d.gp || 0) + choiceGold(row[saved] || []);
            d._bgEquipGoldApplied = true;
          }
          optionsDiv.querySelectorAll('input[name="bg-equip"]').forEach(radio => {
            radio.addEventListener('change', () => {
              optionsDiv.querySelectorAll('.lu-asi-choice').forEach(el => el.classList.remove('selected'));
              radio.closest('.lu-asi-choice').classList.add('selected');
              const prevGold = choiceGold(row[d._bgEquipChoice] || []);
              d._bgEquipChoice = radio.value;
              const newGold = choiceGold(row[radio.value] || []);
              d.gp = Math.max(0, (d.gp || 0) - prevGold + newGold);
              d._bgEquipGoldApplied = true;
              d._bgInfo = Object.assign({}, d._bgInfo, { startingEquipment: srcInfo.startingEquipment });
            });
          });
          d._bgInfo = Object.assign({}, d._bgInfo, { startingEquipment: srcInfo.startingEquipment });
        }
      }

      equipDiv.querySelector('#custom-bg-equip-source').addEventListener('change', e => {
        const srcName = e.target.value;
        if (d._bgEquipChoice && d._bgInfo?.startingEquipment?.length) {
          const prevGold = choiceGold(d._bgInfo.startingEquipment[0][d._bgEquipChoice] || []);
          d.gp = Math.max(0, (d.gp || 0) - prevGold);
        }
        d._bgEquipChoice = null;
        d._bgEquipGoldApplied = false;
        d._customBgEquipSource = srcName;
        renderCustomBgEquipPicker();
        renderCharacteristicsPicker(d._bgInfo);
      });

    };

    // A background's skills, fixed and chosen, leave with it.
    const applyBackgroundSkills = info => {
      (d._bgSkillKeys || []).forEach(key => { delete d['skillProf_' + key]; });
      d._bgSkillKeys = [];
      [
        ...Object.keys(info.skillProf).filter(k => k !== 'choose' && k !== 'any'),
        ...(d._bgSkillChoices || []),
        ...Object.values(d._skillReplacements || {}).filter(Boolean),
      ].forEach(sk => {
        const key = _normalizeSkillKey(sk);
        if (key) { d['skillProf_' + key] = true; d._bgSkillKeys.push(key); }
      });
      // A skill the race also gives stays, as the race still grants it.
      this._raceSkillKeys().forEach(key => { d['skillProf_' + key] = true; });
    };

    // Skills this background names that the race gives too. The PHB lets the player take
    // a different skill instead.
    const bgSkillOverlaps = info => {
      const raceKeys = this._raceSkillKeys();
      return Object.keys(info.skillProf).filter(k => k !== 'choose' && k !== 'any')
        .map(_normalizeSkillKey).filter(key => raceKeys.has(key));
    };

    const renderBackgroundChoices = info => {
      const raceKeys = this._raceSkillKeys();
      const overlaps = bgSkillOverlaps(info);
      d._skillReplacements = Object.fromEntries(Object.entries(d._skillReplacements || {})
        .filter(([from, to]) => overlaps.includes(from) && !raceKeys.has(to)));
      applyBackgroundSkills(info);
    };

    // What each row of the box says, and what it opens.
    let bgBoardBase = null;
    const drawBgBoard = () => {
      const info = d._bgInfo;
      if (!info || !bgBoardBase) return;
      const { skills, tools } = getBackgroundChoices(info);
      const overlaps = bgSkillOverlaps(info);
      const fixedSkills = Object.keys(info.skillProf).filter(k => k !== 'choose' && k !== 'any').map(_normalizeSkillKey);
      const needsInstrument = Object.keys(info.toolProf).some(k => /anyMusicalInstrument/i.test(k));
      const needsGaming = Object.keys(info.toolProf).some(k => /anyGamingSet/i.test(k) || k.toLowerCase() === 'gaming set');
      const toolOverlaps = this._toolOverlaps().filter(o => o.sources.includes('your background'));
      const { fixed: langFixed, chooseCount: langCount } = this._langRequirements(d);
      const langPicks = (d._bgLanguages || []).filter(l => !langFixed.includes(l));

      // ---- Skills ----
      const skillSections = () => {
        const raceKeys = this._raceSkillKeys();
        const replaced = Object.values(d._skillReplacements || {}).filter(Boolean);
        const options = (from, own) => from.map(sk => {
          const key = _normalizeSkillKey(sk) || sk;
          const held = !own.includes(key) && (raceKeys.has(key) || fixedSkills.includes(key));
          return { value: key, label: _skillLabel(key), disabled: held, reason: held ? 'already proficient' : '', detail: DetailBoard.skillDetail(key) };
        });
        return [
          ...(skills ? [{ key: 'skills', label: `Choose ${skills.count}`, count: skills.count, selected: d._bgSkillChoices || [], options: options(skills.from, d._bgSkillChoices || []) }] : []),
          ...overlaps.map(key => ({
            key: `swap:${key}`,
            label: `Same Skill Twice: ${_skillLabel(key)}`,
            note: 'Your race and your background both give you this. You can take a different skill instead, or leave this empty to keep it.',
            count: 1,
            optional: true,
            selected: (d._skillReplacements || {})[key] ? [d._skillReplacements[key]] : [],
            options: options(ALL_SKILL_KEYS, replaced),
          })),
        ];
      };
      const openSkills = () => ChoicePopup.open({
        title: 'Skill Proficiencies',
        sections: skillSections(),
        onDone: result => {
          if (result.skills) d._bgSkillChoices = result.skills;
          const swaps = {};
          overlaps.forEach(key => { const to = result[`swap:${key}`]?.[0]; if (to) swaps[key] = to; });
          d._skillReplacements = swaps;
          applyBackgroundSkills(info);
          drawBgBoard();
        },
      });

      // ---- Tools ----
      const toolPicks = [
        ...tools.map((slot, i) => ({ key: `slot${i}`, groups: slot.options, value: (d._bgToolChoices || [])[i] })),
        ...(needsInstrument ? [{ key: 'instrument', groups: [{ group: '', names: INSTRUMENT_NAMES }], value: d._bgInstrumentChoice }] : []),
        ...(needsGaming ? [{ key: 'gaming', groups: [{ group: '', names: GAMING_SET_NAMES }], value: d._bgGamingSetChoice }] : []),
      ];
      const toolSections = () => {
        const own = [...toolPicks.map(p => p.value), ...toolOverlaps.map(o => (d._toolReplacements || {})[o.tool])].filter(Boolean).map(t => t.toLowerCase());
        const held = [...this._heldToolNames()];
        const remaining = held.filter(t => !own.includes(t));
        const options = groups => groups.flatMap(g => g.names.map(name => {
          const closed = remaining.includes(name.toLowerCase());
          return { value: name, label: name, group: g.group, disabled: closed, reason: closed ? 'already proficient' : '', detail: DetailBoard.toolDetail(name) };
        }));
        const LABEL = { instrument: 'Musical Instrument', gaming: 'Gaming Set' };
        return [
          ...toolPicks.map((p, i) => ({
            key: p.key,
            label: LABEL[p.key] || (tools.length > 1 ? `Tool ${i + 1}` : 'Tool'),
            count: 1,
            selected: p.value ? [p.value] : [],
            options: options(p.groups),
          })),
          ...toolOverlaps.map(o => ({
            key: `swap:${o.tool}`,
            label: `Same Tool Twice: ${o.tool}`,
            note: `${o.sources.join(' and ')} both give you this. You can take a different tool instead, or leave this empty to keep it.`,
            count: 1,
            optional: true,
            selected: (d._toolReplacements || {})[o.tool] ? [d._toolReplacements[o.tool]] : [],
            options: options(getToolSlots({ any: 1 })[0].options),
          })),
        ];
      };
      // A House Agent chooses a house first: it decides which tools (and choices) come with it.
      const setSection = info.toolSets ? [{
        key: 'toolSet', label: info.toolSets.label, count: 1,
        note: 'Your choice decides your two tool proficiencies. Choose again here to change it.',
        selected: d._bgToolSet != null ? [String(d._bgToolSet)] : [],
        options: info.toolSets.options.map((o, i) => ({ value: String(i), label: o.label })),
      }] : [];
      const openTools = () => ChoicePopup.open({
        title: 'Tool Proficiencies',
        sections: [...setSection, ...toolSections()],
        onDone: result => {
          if (info.toolSets && result.toolSet?.length) {
            const pick = Number(result.toolSet[0]);
            if (pick !== d._bgToolSet) {
              d._bgToolSet = pick;
              d._bgInfo = { ...d._bgInfo, toolProf: info.toolSets.options[pick].toolProf };
              d._bgGamingSetChoice = null; d._bgInstrumentChoice = null;
              renderEquipPicker(d._bgInfo);
              renderGearTool();
              drawBgBoard();
              return;
            }
          }
          d._bgToolChoices = tools.map((_, i) => result[`slot${i}`]?.[0] || '');
          // Starting equipment can include "one of your choice" of these.
          d._bgToolChoices.forEach(pick => {
            if (INSTRUMENT_NAMES.includes(pick)) d._bgInstrumentChoice = pick;
            if (GAMING_SET_NAMES.includes(pick)) d._bgGamingSetChoice = pick;
          });
          if (needsInstrument) d._bgInstrumentChoice = result.instrument?.[0] || null;
          if (needsGaming) d._bgGamingSetChoice = result.gaming?.[0] || null;
          const swaps = { ...(d._toolReplacements || {}) };
          toolOverlaps.forEach(o => { swaps[o.tool] = result[`swap:${o.tool}`]?.[0] || ''; });
          d._toolReplacements = swaps;
          if (info.name === 'Custom Background') renderCustomBgEquipPicker();
          else renderEquipPicker(info);
          renderGearTool();
          drawBgBoard();
        },
      });

      // ---- Languages ----
      const openLanguages = () => ChoicePopup.open({
        title: 'Languages',
        sections: [{
          key: 'languages',
          label: `Choose ${langCount}`,
          note: langFixed.length ? `You already know ${langFixed.join(', ')}.` : '',
          count: langCount,
          selected: langPicks,
          options: STANDARD_LANGUAGES.filter(l => !langFixed.includes(l)).map(l => ({ value: l, label: l, detail: DetailBoard.languageDetail(l) })),
        }],
        onDone: result => {
          d._bgLanguages = [...langFixed, ...result.languages];
          drawBgBoard();
        },
      });

      // ---- Tiles ----
      const pickState = (needed, done, swappable) => {
        if (needed > done) return { state: 'needs', cta: needed - done === needed ? `Choose ${needed}` : `Choose ${needed - done} more` };
        if (needed) return { state: 'done', cta: 'Change' };
        return swappable ? { state: 'optional', cta: 'Same as your race: you can swap' } : null;
      };
      const rows = info.summaryRows.map(r => ({ ...r }));
      const rowFor = (re, label) => {
        let row = rows.find(r => re.test(r.label));
        if (!row) { row = { label, text: '' }; rows.unshift(row); }
        return row;
      };
      const handlers = {};
      const extra = {};
      if (skills || overlaps.length) {
        const row = rowFor(/skill/i, 'Skill Proficiencies');
        const chosen = d._bgSkillChoices || [];
        const names = [
          ...fixedSkills.map(k => { const to = (d._skillReplacements || {})[k]; return to ? _skillLabel(to) : _skillLabel(k); }),
          ...chosen.map(_skillLabel),
        ];
        if (chosen.length || !skills || !row.text) row.text = names.join(', ') || row.text || 'Your choice';
        const state = pickState(skills?.count || 0, chosen.length, overlaps.length);
        extra[row.label] = { key: 'skills', ...state };
        handlers.skills = openSkills;
      }
      if (toolPicks.length || toolOverlaps.length || info.toolSets) {
        const row = rowFor(/tool/i, 'Tool Proficiencies');
        const chosen = toolPicks.map(p => p.value).filter(Boolean);
        const fixedNames = getFixedTools(info.toolProf).map(t => (d._toolReplacements || {})[t] || t);
        const setChosen = info.toolSets && d._bgToolSet != null;
        if (chosen.length || setChosen) row.text = [...fixedNames, ...chosen].join(', ');
        const state = pickState(toolPicks.length + (info.toolSets ? 1 : 0), chosen.length + (setChosen ? 1 : 0), toolOverlaps.length);
        extra[row.label] = { key: 'tools', ...state };
        handlers.tools = openTools;
      }
      const langRow = langFixed.length || langCount ? rowFor(/language/i, 'Languages') : null;
      if (langRow) {
        const names = [...langFixed, ...langPicks];
        if (names.length) langRow.text = names.join(', ');
        if (langCount) {
          extra[langRow.label] = { key: 'languages', ...pickState(langCount, langPicks.length, false) };
          handlers.languages = openLanguages;
        }
      }
      const GLOSSARY_FOR_ROW = [[/skill/i, 'skills'], [/tool/i, 'tools'], [/language/i, 'languages'], [/equipment/i, 'equipment']];
      preview.innerHTML = DetailBoard.html({
        ...bgBoardBase,
        tiles: rows.map(row => ({
          label: row.label,
          value: row.text,
          wide: row.text.length > 42,
          tip: DetailBoard.tip(GLOSSARY_FOR_ROW.find(([re]) => re.test(row.label))?.[1]),
          ...(extra[row.label] ? { pick: extra[row.label] } : {}),
        })),
      });
      DetailBoard.bindPicks(preview, handlers);
    };

    // Equipment that includes artisan's tools, when no proficiency choice says which.
    const renderGearTool = () => {
      const host = document.getElementById('wiz-bg-gear-tool');
      if (!host) return;
      if (!this._bgGearNeedsTool()) { host.innerHTML = ''; return; }
      host.innerHTML = `
        <div class="lu-section" style="margin-top:12px">
          <div class="lu-section-title">Which Artisan's Tools Do You Start With?</div>
          <select class="wiz-select" id="wiz-bg-gear-tool-pick">
            <option value="">Choose a tool</option>
            ${ARTISAN_TOOL_NAMES.map(n => `<option value="${n.replace(/"/g, '&quot;')}"${d._bgEquipArtisanTool === n ? ' selected' : ''}>${n}</option>`).join('')}
          </select>
        </div>`;
      host.querySelector('select').addEventListener('change', e => {
        d._bgEquipArtisanTool = e.target.value || null;
        renderEquipPicker(d._bgInfo);
      });
    };
    // Any change to the equipment choice can open or close it.
    equipDiv.addEventListener('change', () => renderGearTool());

    const showPreview = (name) => {
      const info = getBackgroundInfo(name);
      if (!info) {
        preview.innerHTML = '<div class="wiz-hint">Select a background to see details</div>';
        equipDiv.innerHTML = '';
        return;
      }
      // Reset background equipment gold if the equipment changed. Variants often share it,
      // and then the choice carries over.
      const sameEquipment = JSON.stringify(d._bgInfo?.startingEquipment) === JSON.stringify(info.startingEquipment);
      if (d.charBackground !== name && !sameEquipment) {
        const prevInfo = d._bgInfo;
        if (prevInfo?.startingEquipment?.length && d._bgEquipChoice) {
          const prevRow = prevInfo.startingEquipment[0];
          const prevGold = choiceGold(prevRow[d._bgEquipChoice] || []);
          d.gp = Math.max(0, (d.gp || 0) - prevGold);
        }
        d._bgEquipChoice = null;
        d._bgEquipGoldApplied = false;
      }
      d.charBackground = name;
      d._bgInfo = info;
      // A House Agent's house: its set of tools stands for the background's.
      if (d._bgToolSetFor !== name) { d._bgToolSet = null; d._bgToolSetFor = name; }
      if (info.toolSets && d._bgToolSet != null) d._bgInfo = { ...info, toolProf: info.toolSets.options[d._bgToolSet].toolProf };
      // Choices carry across variants as long as they're offered the same choices.
      const choiceKey = JSON.stringify([info.skillProf, info.toolProf]);
      if (d._bgChoiceKey !== choiceKey) {
        d._bgChoiceKey = choiceKey;
        d._bgSkillChoices = [];
        d._bgToolChoices = [];
        d._skillReplacements = {};
      }
      applyBackgroundSkills(info);

      const isCustomBg = info.name === 'Custom Background';
      const bgTraits = isCustomBg
        ? [{ name: '', wide: true, html: `<p>Choose any two skill proficiencies, any two tool proficiencies or languages, and any feature from another background. Your ability score increases come from your race.</p>
           <p>For equipment, select any standard background below to use its starting equipment package.</p>` }]
        // The picker below already lists the suggested characteristics.
        : DetailBoard.traitsFrom((info.descriptionEntries || []).filter(e => !/^Suggested Characteristics$/i.test(e?.name || '')));
      // Text before the first named entry introduces the background.
      const bgIntro = bgTraits[0] && !bgTraits[0].name && !isCustomBg ? bgTraits.shift().html : '';

      bgBoardBase = { name: info.name, src: info.src, intro: bgIntro, traits: bgTraits };
      renderBackgroundChoices(info);

      if (isCustomBg) {
        renderCustomBgEquipPicker();
      } else {
        renderEquipPicker(info);
      }
      renderLangPicker();
      renderCharacteristicsPicker(info);
      drawBgBoard();
    };

    const renderCharacteristicsPicker = (info) => {
      // A Custom Background uses "the suggested characteristics from any background": the one chosen above.
      const isCustom = info?.name === 'Custom Background';
      const source = isCustom && d._customBgEquipSource ? getBackgroundInfo(d._customBgEquipSource) : null;
      const sc = isCustom ? source?.suggestedCharacteristics : info?.suggestedCharacteristics;
      const borrowedFrom = isCustom ? source?.name : sc?.from;
      // Picks carry across variants as long as the lists are the same. Your own words
      // stay whatever the lists do.
      const stateKey = JSON.stringify([sc?.traits, sc?.ideals, sc?.bonds, sc?.flaws]);
      if (!info) { charDiv.innerHTML = ''; d._bgCharacteristics = null; return; }

      if (!d._bgCharacteristics || d._bgCharacteristics._bg !== stateKey) {
        d._bgCharacteristics = { _bg: stateKey, _lists: sc || null, traits: [], ideals: [], bonds: [], flaws: [], own: d._bgCharacteristics?.own || {} };
      }
      const chars = d._bgCharacteristics;
      chars.own = chars.own || {};

      const limits = this.CHARACTERISTIC_LIMITS;
      const missing = Object.keys(limits).filter(key => !sc?.[key]?.length).map(key => this.CHARACTERISTIC_LABELS[key]);
      const notes = [];
      if (isCustom && !source) notes.push('Choose a background above to use its suggested characteristics, or write your own.');
      else {
        if (borrowedFrom) notes.push(`These come from the ${borrowedFrom} background${isCustom ? '' : ', as this background suggests'}. Reword them on the Chronicle tab to suit ${info.name}.`);
        if (missing.length) notes.push(`This background has no list for ${missing.join(', ')}: write your own here, or on the Chronicle tab.`);
      }
      const texts = key => [...chars[key].map(i => sc?.[key]?.[i]).filter(Boolean), ...(chars.own[key] || [])];
      const TIPS = {
        traits: 'How your character acts and speaks. You choose two.',
        ideals: 'What your character believes in most.',
        bonds: 'The person, place or thing your character cares about most.',
        flaws: 'A weakness or vice that others could use against your character.',
      };
      // With every list filled, the button rolls them all again (your own words stay).
      const allFull = () => Object.keys(limits).every(key => !sc?.[key]?.length || texts(key).length >= limits[key]);
      const draw = () => {
        charDiv.innerHTML = `<div class="lu-section" style="margin-top:12px">
          <div class="wiz-char-top">
            <div class="lu-section-title">Suggested Characteristics</div>
            <button type="button" class="btn btn-sm" id="wiz-char-roll-all">${allFull() ? 'Roll them again' : 'Roll the rest for me'}</button>
          </div>
          ${notes.map(n => `<div class="wiz-char-note">${n}</div>`).join('')}
          <div class="db-tiles db-char-tiles detail-board">${Object.keys(limits).map(key => {
            const picked = texts(key);
            const limit = limits[key];
            const left = limit - picked.length;
            return DetailBoard.tileHtml({
              label: `${this.CHARACTERISTIC_LABELS[key]} ${picked.length}/${limit}`,
              value: picked.join(' / ') || 'Nothing chosen yet',
              tip: TIPS[key],
              pick: { key, state: left > 0 ? 'needs' : 'done', cta: left > 0 ? `Choose ${left}${left < limit ? ' more' : ''}` : 'Change' },
            });
          }).join('')}</div>
        </div>`;
        charDiv.querySelector('#wiz-char-roll-all').addEventListener('click', () => {
          const again = allFull();
          Object.keys(limits).forEach(key => {
            const items = sc?.[key] || [];
            if (!items.length) return;
            // Again: the rolled picks go, and new ones are drawn from the rest where there are enough.
            const before = again ? chars[key] : [];
            if (again) chars[key] = [];
            const need = limits[key] - texts(key).length;
            const open = items.map((_, i) => i).filter(i => !chars[key].includes(i));
            const fresh = open.filter(i => !before.includes(i));
            const pool = fresh.length >= need ? fresh : open;
            while (texts(key).length < limits[key] && pool.length) {
              chars[key].push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
            }
          });
          draw();
        });
      };
      const open = key => {
        const limit = limits[key];
        ChoicePopup.open({
          title: this.CHARACTERISTIC_LABELS[key],
          sections: [{
            key,
            label: limit > 1 ? `Choose ${limit}` : 'Choose 1',
            count: limit,
            custom: true,
            roll: !!sc?.[key]?.length,
            selected: [...chars[key].map(String), ...(chars.own[key] || []).map(t => ChoicePopup.CUSTOM + t)],
            options: (sc?.[key] || []).map((text, i) => ({ value: String(i), label: text })),
          }],
          onDone: result => {
            const picked = result[key];
            chars[key] = picked.filter(v => !v.startsWith(ChoicePopup.CUSTOM)).map(Number);
            chars.own[key] = picked.filter(v => v.startsWith(ChoicePopup.CUSTOM)).map(v => v.slice(ChoicePopup.CUSTOM.length));
            draw();
          },
        });
      };
      DetailBoard.bindPicks(charDiv, Object.fromEntries(Object.keys(limits).map(key => [key, () => open(key)])));
      draw();
    };

    // One tab per variant, the original first, with what makes the open one different.
    const renderVariantTabs = (family, currentName) => {
      const host = document.getElementById('wiz-bg-variants');
      if (!family?.variants.length) { host.innerHTML = ''; return; }
      const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      const tabs = [
        { name: family.parent.name, label: family.parent.name, src: family.parent.source },
        ...family.variants.map(v => ({ name: v.name, label: backgroundVariantLabel(v, family.parent.name), src: v.source })),
      ];
      const current = family.variants.find(v => v.name === currentName);
      const changes = current ? describeBackgroundDifference(current, family.parent) : [];
      const summary = !current
        ? `The original. Pick a tab to see a variant of it.`
        : (changes.length ? changes.join(' · ') : `Same rules as ${family.parent.name}, set in another place or story.`);
      host.innerHTML = `
        <div class="wiz-variant-tabs" role="tablist" aria-label="Variants of ${esc(family.parent.name)}">
          ${tabs.map(t => `<button type="button" class="wiz-variant-tab${t.name === currentName ? ' active' : ''}" role="tab"
            aria-selected="${t.name === currentName}" data-variant="${esc(t.name)}">${esc(t.label)} <span class="wiz-variant-src">${esc(t.src)}</span></button>`).join('')}
        </div>
        <div class="wiz-variant-summary">${esc(summary)}</div>`;
      host.querySelectorAll('.wiz-variant-tab').forEach(btn => {
        btn.addEventListener('click', () => {
          showPreview(btn.dataset.variant);
          renderVariantTabs(family, btn.dataset.variant);
          renderGearTool();
        });
      });
    };

    // Whatever was chosen or typed: a family's label, a parent's name or a variant's name.
    const chooseBackground = text => {
      const clean = stripBackgroundFamilyLabel(text);
      const info = getBackgroundInfo(clean);
      if (!info) { showPreview(clean); renderVariantTabs(null); return; }
      const family = getBackgroundFamily(info.name);
      if (family?.variants.length) input.value = `${family.parent.name} — ${family.parent._src}`;
      showPreview(info.name);
      renderVariantTabs(family, info.name);
      renderGearTool();
    };

    renderLangPicker();
    input.addEventListener('change', () => chooseBackground(input.value));
    if (d.charBackground) chooseBackground(d.charBackground);
    else showPreview('');
  },

  // ========== STEP: CLASS ==========
  // Cleric, Sorcerer and Warlock choose a subclass at 1st level, along with anything it asks for.
  _firstLevelSubclassChoices(className, subclassName) {
    const pack = typeof ContentPacks !== 'undefined' ? ContentPacks.get(className, subclassName) : null;
    return (pack?.choices || []).filter(c => c.level === 1);
  },

  _renderSubclassPicker(className, info) {
    const d = this.draft;
    const host = document.getElementById('wiz-subclass-choices');
    if (!host) return;
    host.innerHTML = '';
    if (LevelUp.SUBCLASS_LEVELS[className] !== 1) return;
    const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const title = DndData.classDetails[className]?.class?.subclassTitle || 'Subclass';
    const choices = d.charSubclass ? this._firstLevelSubclassChoices(className, d.charSubclass) : [];
    const keyOf = c => ContentPacks._choiceKey(className, d.charSubclass, c.id);
    const choiceHtml = choices.map(c => {
      const key = keyOf(c);
      const saved = (d.subclassChoices || {})[key];
      if (c.options) {
        return `<label class="wiz-subclass-choice">${esc(c.label)}
          <select class="wiz-search wiz-search-sm" data-choice="${esc(key)}"><option value="">Choose</option>
            ${Object.keys(c.options).map(o => `<option value="${esc(o)}"${saved === o ? ' selected' : ''}>${esc(o)}</option>`).join('')}
          </select></label>`;
      }
      const pool = Sheet._subclassChoiceSpells(c);
      return `<div class="wiz-subclass-choice">${esc(c.label)}${Array.from({ length: c.count }, (_, i) => `
        <select class="wiz-search wiz-search-sm" data-choice="${esc(key)}" data-slot="${i}"><option value="">Choose</option>
          ${pool.map(s => `<option value="${esc(s.name)}"${saved?.[i] === s.name ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}
        </select>`).join('')}</div>`;
    }).join('');
    host.innerHTML = `
      <div class="wiz-subtitle">${esc(title)}</div>
      <select id="wiz-subclass-select" class="wiz-search wiz-search-sm"><option value="">Choose</option>
        ${info.subclasses.slice().sort((a, b) => a.name.localeCompare(b.name)).map(sc => `<option value="${esc(sc.name)}"${d.charSubclass === sc.name ? ' selected' : ''}>${esc(sc.name)} [${esc(sc.src || sc.source)}]</option>`).join('')}
      </select>
      ${choiceHtml}`;
    host.querySelector('#wiz-subclass-select').addEventListener('change', e => {
      d.charSubclass = e.target.value;
      d.subclassChoices = {};
      this._renderSubclassPicker(className, info);
    });
    host.querySelectorAll('select[data-choice]').forEach(sel => {
      sel.addEventListener('change', () => {
        d.subclassChoices = d.subclassChoices || {};
        if (sel.dataset.slot === undefined) {
          d.subclassChoices[sel.dataset.choice] = sel.value;
        } else {
          const list = d.subclassChoices[sel.dataset.choice] || [];
          list[parseInt(sel.dataset.slot)] = sel.value;
          d.subclassChoices[sel.dataset.choice] = list;
        }
      });
    });
  },

  _step_class(container) {
    const d = this.draft;
    container.innerHTML = `
      <div class="wiz-section">
        <h2 class="wiz-title">Choose Your Class</h2>
        <p class="wiz-desc">Your class is your primary adventuring role — how you fight, what you can do, and how you grow.</p>
        <input type="text" id="wiz-class-search" data-combo="class-list" class="wiz-search" placeholder="Search class..." value="${d.charClass || ''}" autocomplete="off">
        <div id="wiz-class-preview" class="wiz-preview"></div>
        <div id="wiz-subclass-choices" class="wiz-choices"></div>
        <div id="wiz-skill-choices" class="wiz-choices"></div>
      </div>`;
    const input = document.getElementById('wiz-class-search');
    const preview = document.getElementById('wiz-class-preview');
    const skillDiv = document.getElementById('wiz-skill-choices');

    const showPreview = (className) => {
      const info = getClassInfo(className);
      if (!info) { preview.innerHTML = '<div class="wiz-hint">Select a class to see details</div>'; skillDiv.innerHTML = ''; return; }
      // Reset class-specific choices when class changes
      if (d.charClass !== className) {
        // The last class's skills go with it, unless something else gives them.
        const kept = new Set([...(d._bgSkillKeys || []), ...this._raceSkillKeys()]);
        (d._classSkillChoices || []).forEach(k => { if (!kept.has(k)) delete d['skillProf_' + k]; });
        d._classSkillChoices = [];
        d._expertiseChoices = [];
        d._fightingStyle = null;
        d._classToolChoices = [];
        d._classToolCategories = [];
        d.charSubclass = '';
        d.subclassChoices = {};
      }
      d.charClass = className;
      d._classInfo = info;
      d.speed = d._raceInfo ? getRaceSpeeds(d._raceInfo, d._raceInfo.subraces?.find(sr => sr.name === d.charSubrace)).walk : 30;

      this._renderSubclassPicker(className, info);
      drawClassBoard(className, info);
    };

    const drawClassBoard = (className, info) => {
      const saves = info.savingThrows.map(s => s.toUpperCase()).join(', ');
      const sentence = s => s.charAt(0).toUpperCase() + s.slice(1);
      const armor = sentence((info.armorProf || []).map(stripTags).join(', ') || 'None');
      const weapons = sentence((info.weaponProf || []).map(stripTags).join(', ') || 'None');
      const castWith = DndData.classDetails[className]?.class?.spellcastingAbility;
      const ABILITY_NAME = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
      const subclassNames = info.subclasses.length ? [...new Map(info.subclasses.filter(s => { const _ua=typeof isUAEnabled==='function'?isUAEnabled():true; const _s24=typeof is2024Enabled==='function'?is2024Enabled():true; const _s14=typeof is2014Enabled==='function'?is2014Enabled():false; if(s.source==='UA2024') return _ua&&_s24; if(typeof is2024Source==='function'&&is2024Source(s.source)) return _s24; return _s14; }).map(s => [s.name, s])).values()].map(s => s.name).join(', ') : '';
      const redraw = () => drawClassBoard(className, info);
      const handlers = {};
      const NOTHING = 'Nothing chosen yet';
      const tiles = [
        { label: 'Hit Die', value: info.hitDie, kind: 'dice', tip: DetailBoard.tip('hitDie') },
        { label: 'Saving Throws', value: saves, tip: DetailBoard.tip('saves') },
        ...(castWith ? [{ label: 'Spellcasting', value: ABILITY_NAME[castWith] || castWith, tip: DetailBoard.tip('spellcasting') }] : []),
        { label: 'Armor', value: armor, wide: armor.length > 42, tip: DetailBoard.tip('armor') },
        { label: 'Weapons', value: weapons, wide: weapons.length > 42, tip: DetailBoard.tip('weapons') },
      ];

      // Skills granted elsewhere, and what they leave of this class's picks.
      const bgSkills = new Set(d._bgSkillKeys || []);
      const raceSkills = this._raceSkillKeys();
      d._classSkillChoices = (d._classSkillChoices || []).filter(s => !bgSkills.has(s) && !raceSkills.has(s));

      // ---- Skills ----
      if (info.skillChoices) {
        const count = info.skillChoices.count || 2;
        const chosen = d._classSkillChoices;
        const warnings = _SUBCLASS_SKILL_WARNINGS[d.charClass] || [];
        const names = chosen.map(_skillLabel).join(', ');
        tiles.push({
          label: 'Skill Proficiencies',
          value: names || NOTHING,
          wide: names.length > 42,
          tip: DetailBoard.tip('skills'),
          pick: { key: 'classSkills', ...this._pickState(count, chosen.length) },
        });
        handlers.classSkills = () => ChoicePopup.open({
          title: 'Skill Proficiencies',
          sections: [{
            key: 'skills', label: `Choose ${count}`, count, selected: chosen,
            options: (info.skillChoices.from || []).map(sk => {
              const key = _normalizeSkillKey(sk);
              const from = bgSkills.has(key) ? 'background' : (raceSkills.has(key) ? 'race' : '');
              const warn = warnings.find(w => w.skill === key);
              const later = warn ? ` Note: the ${warn.subclass} subclass grants this at level ${warn.level}, through ${warn.feature}.` : '';
              return { value: key, label: _skillLabel(key), disabled: !!from, reason: from ? `from your ${from}` : '', detail: DetailBoard.skillDetail(key) + later };
            }),
          }],
          onDone: result => {
            chosen.forEach(k => { delete d['skillProf_' + k]; });
            d._classSkillChoices = result.skills;
            result.skills.forEach(k => { d['skillProf_' + k] = true; });
            // Expertise can't stay on a skill no longer held.
            const held = new Set([...bgSkills, ...raceSkills, ...result.skills, 'tool:thieves']);
            d._expertiseChoices = (d._expertiseChoices || []).filter(k => held.has(k));
            redraw();
          },
        });
      }

      // ---- Expertise ----
      if (info.expertiseCount) {
        const count = info.expertiseCount;
        d._expertiseChoices = d._expertiseChoices || [];
        const held = [...new Set([...bgSkills, ...raceSkills, ...d._classSkillChoices])].sort();
        // A Rogue's Expertise can take their thieves' tools for one of the skills (PHB p.96).
        const thievesTools = (info.fixedToolProf || []).some(t => /^thieves.? tools$/i.test(t));
        const expLabel = k => (k === 'tool:thieves' ? "Thieves' Tools" : _skillLabel(k));
        const names = d._expertiseChoices.map(expLabel).join(', ');
        tiles.push({
          label: 'Expertise',
          value: names || NOTHING,
          wide: names.length > 42,
          tip: 'Doubles your proficiency bonus for these skills. Choose from skills you are proficient in, so pick your skills first.',
          pick: { key: 'expertise', ...this._pickState(count, d._expertiseChoices.length) },
        });
        handlers.expertise = () => ChoicePopup.open({
          title: 'Expertise',
          sections: [{
            key: 'expertise', label: `Choose ${count}`, count, selected: d._expertiseChoices,
            note: held.length ? 'Expertise doubles your proficiency bonus for these skills.' : 'Choose your skill proficiencies first.',
            options: [...held.map(k => ({ value: k, label: _skillLabel(k), detail: DetailBoard.skillDetail(k) })),
              ...(thievesTools ? [{ value: 'tool:thieves', label: "Thieves' Tools", detail: "Doubles your proficiency bonus for ability checks you make with thieves' tools, like picking a lock or disarming a trap." }] : [])],
          }],
          onDone: result => { d._expertiseChoices = result.expertise; redraw(); },
        });
      }

      // ---- Fighting Style ----
      const styles = info.fightingStyleLevel && info.fightingStyleLevel <= 1 ? getFightingStyles(className) : [];
      if (styles.length) {
        tiles.push({
          label: 'Fighting Style',
          value: d._fightingStyle || NOTHING,
          tip: 'A way of fighting you specialize in, which gives you a lasting benefit.',
          pick: { key: 'style', ...this._pickState(1, d._fightingStyle ? 1 : 0) },
        });
        handlers.style = () => ChoicePopup.open({
          title: 'Fighting Style',
          sections: [{
            key: 'style', label: 'Choose 1', count: 1, selected: d._fightingStyle ? [d._fightingStyle] : [],
            options: styles.map(s => ({ value: s.name, label: s.name, detail: DetailBoard.shortText(s.entries) })),
          }],
          onDone: result => { d._fightingStyle = result.style[0] || null; redraw(); },
        });
      }

      // ---- Ranger: Favored Enemy and Natural Explorer ----
      if (d.charClass === 'Ranger') {
        const rangerChoice = (key, draftKey, label, options, tip) => {
          const stored = d[draftKey] || null;
          tiles.push({ label, value: stored || NOTHING, tip, pick: { key, ...this._pickState(1, stored ? 1 : 0) } });
          handlers[key] = () => ChoicePopup.open({
            title: label,
            sections: [{
              key, label: 'Choose 1', count: 1, custom: true,
              selected: stored ? [options.includes(stored) ? stored : ChoicePopup.CUSTOM + stored] : [],
              options: options.map(o => ({ value: o, label: o })),
            }],
            onDone: result => {
              const value = result[key][0] || null;
              d[draftKey] = value?.startsWith(ChoicePopup.CUSTOM) ? value.slice(ChoicePopup.CUSTOM.length) : value;
              redraw();
            },
          });
        };
        if (typeof FAVORED_ENEMY_TYPES !== 'undefined') rangerChoice('enemy', '_favoredEnemy', 'Favored Enemy', FAVORED_ENEMY_TYPES, 'A kind of creature you have studied. You also learn a language it speaks, if it speaks one.');
        if (typeof FAVORED_TERRAINS !== 'undefined') rangerChoice('terrain', '_favoredTerrain', 'Favored Terrain', FAVORED_TERRAINS, 'A kind of land you are adept at traveling and surviving in.');
      }

      // ---- Tools ----
      const toolPicks = (info.toolProfChoices || []).flatMap(group => Array.from({ length: group.count }, () => group));
      const toolOverlaps = this._toolOverlaps().filter(o => o.sources.includes('your class'));
      const fixedTools = info.fixedToolProf || [];
      if (toolPicks.length || fixedTools.length) {
        d._classToolChoices = d._classToolChoices || [];
        d._classToolCategories = d._classToolCategories || [];
        const chosen = d._classToolChoices.filter(Boolean);
        const shown = [...fixedTools.map(t => (d._toolReplacements || {})[t] || t), ...chosen].join(', ');
        const needed = toolPicks.length;
        const state = this._pickState(needed, chosen.length, toolOverlaps.length);
        tiles.push({
          label: 'Tool Proficiencies',
          value: shown || NOTHING,
          wide: shown.length > 42,
          tip: DetailBoard.tip('tools'),
          ...(state ? { pick: { key: 'classTools', ...state } } : {}),
        });
        const ARTISAN = { group: "Artisan's Tools", names: ARTISAN_TOOL_NAMES };
        const INSTRUMENTS = { group: 'Musical Instruments', names: INSTRUMENT_NAMES };
        const groupsFor = pick => (pick.type === 'artisan' ? [ARTISAN]
          : pick.type === 'instrument' ? [INSTRUMENTS]
          : pick.type === 'list' ? [{ group: '', names: pick.from || [] }]
          : [ARTISAN, INSTRUMENTS]);
        handlers.classTools = () => {
          const own = [...d._classToolChoices, ...toolOverlaps.map(o => (d._toolReplacements || {})[o.tool])];
          ChoicePopup.open({
            title: 'Tool Proficiencies',
            sections: [
              ...toolPicks.map((pick, i) => ({
                key: `tool${i}`,
                label: needed > 1 ? `${pick.label || 'Tool'} ${i + 1}` : (pick.label || 'Choose 1'),
                count: 1,
                selected: d._classToolChoices[i] ? [d._classToolChoices[i]] : [],
                options: this._toolOptions(groupsFor(pick), own),
              })),
              ...this._toolSwapSections(toolOverlaps, own),
            ],
            onDone: result => {
              d._classToolChoices = toolPicks.map((_, i) => result[`tool${i}`]?.[0] || null);
              d._classToolCategories = d._classToolChoices.map((tool, i) => (!tool ? null
                : toolPicks[i].type !== 'artisanOrInstrument' ? toolPicks[i].type
                : (INSTRUMENT_NAMES.includes(tool) ? 'instrument' : 'artisan')));
              this._saveToolSwaps(toolOverlaps, result);
              redraw();
            },
          });
        };
      }
      if (subclassNames) tiles.push({ label: 'Subclasses', value: subclassNames, wide: true, tip: DetailBoard.tip('subclasses') });

      preview.innerHTML = DetailBoard.html({ name: info.name, src: info.src, tiles });
      DetailBoard.bindPicks(preview, handlers);
      skillDiv.innerHTML = '';
    };

    input.addEventListener('change', () => showPreview(input.value));
    if (d.charClass) showPreview(d.charClass);
    else showPreview('');
  },

  // ========== DICE THROW ANIMATION ==========
  _playDiceAnimation(btn, rolls, onDone) {
    const TRANSITION = 1500; // ms — must match CSS transition-duration on .d6

    // Dot face layouts for the 3D cube
    const DOT_LAYOUTS = [
      ['d6-one-1'],
      ['d6-two-1','d6-two-2'],
      ['d6-three-1','d6-three-2','d6-three-3'],
      ['d6-four-1','d6-four-2','d6-four-3','d6-four-4'],
      ['d6-five-1','d6-five-2','d6-five-3','d6-five-4','d6-five-5'],
      ['d6-six-1','d6-six-2','d6-six-3','d6-six-4','d6-six-5','d6-six-6'],
    ];
    const makeDie = (id, valId) => {
      const faces = DOT_LAYOUTS.map(dots =>
        `<div class="d6-side">${dots.map(c => `<div class="d6-dot ${c}"></div>`).join('')}</div>`
      ).join('');
      return `<div class="d6-wrap">
        <div id="${id}" class="d6">${faces}</div>
        <div class="d6-val" id="${valId}"></div>
      </div>`;
    };

    // ── Build overlay ──────────────────────────────────────────
    const overlay = document.createElement('div');
    overlay.className = 'droll-overlay';

    const stage = document.createElement('div');
    stage.className = 'droll-stage';

    const title = document.createElement('div');
    title.className = 'droll-title';
    title.textContent = 'Roll Your Fate';

    const grid = document.createElement('div');
    grid.className = 'droll-grid';   // 2-column, 3-row

    const bottomBar = document.createElement('div');
    bottomBar.className = 'droll-bottom-bar';

    const rollAllBtn = document.createElement('button');
    rollAllBtn.type = 'button';
    rollAllBtn.className = 'btn wiz-roll-all-btn droll-roll-all-btn';
    rollAllBtn.innerHTML = '&#127922; Roll All';

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'btn droll-confirm-btn';
    confirmBtn.innerHTML = '&#10003; Confirm Results';
    confirmBtn.style.display = 'none';

    bottomBar.append(rollAllBtn, confirmBtn);
    stage.append(title, grid, bottomBar);
    overlay.appendChild(stage);
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('droll-overlay--in'));

    // ── Build 6 groups ─────────────────────────────────────────
    const rolledGroups = new Set();
    const groupRollBtns = [];

    rolls.forEach((roll, i) => {
      const group = document.createElement('div');
      group.className = 'droll-group';

      const diceRow = document.createElement('div');
      diceRow.className = 'droll-dice-row';
      roll.rolls.forEach((_, j) => { diceRow.innerHTML += makeDie(`d6-${i}-${j}`, `d6-val-${i}-${j}`); });

      const groupBtn = document.createElement('button');
      groupBtn.type = 'button';
      groupBtn.className = 'droll-group-roll-btn';
      groupBtn.innerHTML = '&#127922; Roll';
      groupBtn.addEventListener('click', e => { e.stopPropagation(); rollGroup(i); });
      groupRollBtns.push(groupBtn);

      const totalEl = document.createElement('div');
      totalEl.className = 'droll-group-total';
      totalEl.id = `droll-total-${i}`;

      const actionSlot = document.createElement('div');
      actionSlot.className = 'droll-action-slot';
      actionSlot.append(groupBtn, totalEl);

      group.append(diceRow, actionSlot);
      grid.appendChild(group);
    });

    // ── Roll logic ─────────────────────────────────────────────
    const rollGroup = i => {
      if (rolledGroups.has(i)) return;
      rolledGroups.add(i);

      const roll = rolls[i];
      const groupBtn = groupRollBtns[i];
      if (groupBtn) { groupBtn.disabled = true; groupBtn.textContent = '…'; }

      // Identify dropped dice using kept list (more reliable with duplicates)
      const keptCopy = [...roll.kept];
      const droppedFlags = roll.rolls.map(v => {
        const idx = keptCopy.indexOf(v);
        if (idx !== -1) { keptCopy.splice(idx, 1); return false; } // it's kept
        return true; // not found in kept → dropped
      });

      // Spin each die to its value with a tiny per-die stagger
      roll.rolls.forEach((val, j) => {
        setTimeout(() => {
          const dieEl = document.getElementById(`d6-${i}-${j}`);
          if (!dieEl) return;
          const wrapEl = dieEl.parentElement;
          if (droppedFlags[j]) wrapEl.classList.add('d6-wrap--dropped');
          const FACE_MAP = {1:1, 2:6, 3:4, 4:5, 5:2, 6:3};
          dieEl.classList.add(`d6-show-${FACE_MAP[val] || val}`);
          // Reveal numeric label after die settles
          setTimeout(() => {
            const valEl = document.getElementById(`d6-val-${i}-${j}`);
            if (valEl) { valEl.textContent = val; valEl.classList.add('d6-val--in'); }
          }, TRANSITION - 100);
        }, j * 120);
      });

      // After all dice settle: reveal total, hide roll btn, maybe show confirm
      const settleMs = TRANSITION + (roll.rolls.length - 1) * 120 + 150;
      setTimeout(() => {
        const totalEl = document.getElementById(`droll-total-${i}`);
        if (totalEl) {
          totalEl.textContent = roll.total;
          totalEl.classList.add('droll-group-total--in');
        }
        if (groupBtn) groupBtn.style.visibility = 'hidden';

        if (rolledGroups.size === rolls.length) {
          // All groups done — swap Roll All for Confirm
          rollAllBtn.classList.add('droll-btn-fadeout');
          setTimeout(() => {
            rollAllBtn.style.display = 'none';
            confirmBtn.style.display = '';
            requestAnimationFrame(() => confirmBtn.classList.add('droll-confirm--in'));
          }, 350);
        }
      }, settleMs);
    };

    const rollAll = () => {
      rolls.forEach((_, i) => {
        if (!rolledGroups.has(i)) setTimeout(() => rollGroup(i), i * 120);
      });
    };

    rollAllBtn.addEventListener('click', e => { e.stopPropagation(); rollAll(); });
    confirmBtn.addEventListener('click', e => {
      e.stopPropagation();
      overlay.classList.add('droll-overlay--out');
      setTimeout(() => { overlay.remove(); onDone(); }, 400);
    });
  },

  // ========== STEP: ABILITIES ==========
  _step_abilities(container) {
    const d = this.draft;
    const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
    const ABS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
    const AB_SHORT = { str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA' };
    const method = d._abilityMethod || 'standard';
    const COSTS = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
    const modStr = s => { const m = Math.floor(((s || 10) - 10) / 2); return (m >= 0 ? '+' : '') + m; };

    container.innerHTML = `
      <div class="wiz-section">
        <h2 class="wiz-title">Set Ability Scores</h2>
        <div class="wiz-method-tabs">
          <button class="wiz-method-btn ${method === 'standard' ? 'active' : ''}" data-method="standard">Standard Array</button>
          <button class="wiz-method-btn ${method === 'pointbuy' ? 'active' : ''}" data-method="pointbuy">Point Buy</button>
          <button class="wiz-method-btn ${method === 'roll' ? 'active' : ''}" data-method="roll">Roll 4d6</button>
          <button class="wiz-method-btn ${method === 'manual' ? 'active' : ''}" data-method="manual">Manual</button>
        </div>
        <div id="wiz-ab-info" class="wiz-ab-info-bar"></div>
        <div class="wiz-ab-boxes" id="wiz-ab-boxes"></div>
        <div id="wiz-ab-extra"></div>
      </div>`;

    container.querySelectorAll('.wiz-method-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const newMethod = btn.dataset.method;
        if (newMethod === d._abilityMethod) return;
        d._abilityMethod = newMethod;
        // Reset scores: manual defaults to 10, point buy sets to 8 on render, others blank
        ABS.forEach(ab => { d[ab] = newMethod === 'manual' ? 10 : null; });
        d._rolls = [];
        d._rollAssign = {};
        this._step_abilities(container);
      });
    });

    const infoEl = container.querySelector('#wiz-ab-info');
    const boxesEl = container.querySelector('#wiz-ab-boxes');
    const extraEl = container.querySelector('#wiz-ab-extra');

    const modStrOrBlank = s => s == null ? '—' : modStr(s);

    // Build 6 ability boxes; innerFn(ab, score) returns the HTML for the control inside the box
    const renderBoxes = (innerFn) => {
      boxesEl.innerHTML = ABS.map(ab => {
        const score = d[ab] ?? null;
        return `<div class="wiz-ab-box" data-ab="${ab}">
          <div class="wiz-ab-box-name">${AB_SHORT[ab]}</div>
          ${innerFn(ab, score)}
          <div class="wiz-ab-box-mod">${modStrOrBlank(score)}</div>
        </div>`;
      }).join('');
    };

    const refreshMod = (ab) => {
      const box = boxesEl.querySelector(`.wiz-ab-box[data-ab="${ab}"]`);
      if (box) box.querySelector('.wiz-ab-box-mod').textContent = modStrOrBlank(d[ab]);
    };

    // ---- Standard Array ----
    if (method === 'standard') {
      const render = () => {
        const used = new Set(ABS.map(ab => d[ab]).filter(v => v && STANDARD_ARRAY.includes(v)));
        infoEl.innerHTML = `<div class="wiz-std-remaining">${
          STANDARD_ARRAY.map(v => `<span class="${used.has(v) ? 'used' : 'avail'}">${v}</span>`).join('')
        }</div>`;
        renderBoxes((ab) => {
          const myVal = STANDARD_ARRAY.includes(d[ab]) ? d[ab] : null;
          const opts = ['<option value="">—</option>',
            ...STANDARD_ARRAY.filter(v => !used.has(v) || v === myVal)
              .map(v => `<option value="${v}" ${v === myVal ? 'selected' : ''}>${v}</option>`)
          ].join('');
          return `<select class="wiz-ab-select" data-ab="${ab}">${opts}</select>`;
        });
        boxesEl.querySelectorAll('.wiz-ab-select').forEach(sel => {
          sel.addEventListener('change', () => { d[sel.dataset.ab] = parseInt(sel.value) || null; render(); });
        });
      };
      render();

    // ---- Point Buy ----
    } else if (method === 'pointbuy') {
      ABS.forEach(ab => { if (d[ab] == null || d[ab] < 8 || d[ab] > 15) d[ab] = 8; });
      const pts = () => 27 - ABS.reduce((s, ab) => s + (COSTS[d[ab]] || 0), 0);
      const render = () => {
        const p = pts();
        infoEl.innerHTML = `<div class="wiz-points-remaining">Points remaining: <strong>${p}</strong> / 27</div>`;
        renderBoxes((ab, score) => {
          const cost = COSTS[score] || 0;
          const canUp = score < 15 && p - (COSTS[score + 1] - cost) >= 0;
          const canDown = score > 8;
          return `<div class="wiz-ab-pb-row">
            <button class="wiz-pb-btn" data-ab="${ab}" data-dir="-1"${canDown ? '' : ' disabled'}>−</button>
            <div class="wiz-ab-pb-score">${score}</div>
            <button class="wiz-pb-btn" data-ab="${ab}" data-dir="1"${canUp ? '' : ' disabled'}>+</button>
          </div>
          <div class="wiz-ab-box-cost">${cost} pts</div>`;
        });
        boxesEl.querySelectorAll('.wiz-pb-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            const ab = btn.dataset.ab, dir = parseInt(btn.dataset.dir), nv = d[ab] + dir;
            if (nv < 8 || nv > 15 || pts() - (COSTS[nv] - COSTS[d[ab]]) < 0) return;
            d[ab] = nv; render();
          });
        });
      };
      render();

    // ---- Roll 4d6 ----
    } else if (method === 'roll') {
      d._rolls = d._rolls || [];
      const showState = () => {
        if (d._rolls.length === 6) {
          const totals = d._rolls.map(r => r.total);
          if (!d._rollAssign) d._rollAssign = {};
          const diceHtml = d._rolls.map(r => {
            const dice = r.rolls.map((die, j) => {
              const drop = r.dropped.includes(die) && j === r.rolls.indexOf(die);
              return `<span class="roll-die ${drop ? 'dropped' : 'kept'}">${die}</span>`;
            }).join('');
            return `<div class="wiz-roll-row"><span class="wiz-roll-dice">${dice}</span><span class="wiz-roll-total">= ${r.total}</span></div>`;
          }).join('');
          infoEl.innerHTML = `<button class="btn wiz-roll-all-btn" id="wiz-roll-all">&#127922; Re-Roll</button>`;
          extraEl.innerHTML = `<div class="wiz-roll-results" style="margin-top:12px">${diceHtml}</div>`;
          const renderAssign = () => {
            const usedIdx = new Set(Object.values(d._rollAssign));
            renderBoxes((ab) => {
              const myIdx = d._rollAssign[ab] ?? null;
              const opts = ['<option value="">—</option>',
                ...totals.map((v, idx) => usedIdx.has(idx) && idx !== myIdx ? '' : `<option value="${idx}" ${idx === myIdx ? 'selected' : ''}>${v}</option>`)
              ].join('');
              return `<select class="wiz-ab-select" data-ab="${ab}">${opts}</select>`;
            });
            boxesEl.querySelectorAll('.wiz-ab-select').forEach(sel => {
              sel.addEventListener('change', () => {
                const ab = sel.dataset.ab;
                if (sel.value !== '') { const idx = parseInt(sel.value); d._rollAssign[ab] = idx; d[ab] = totals[idx]; }
                else { delete d._rollAssign[ab]; d[ab] = null; }
                renderAssign();
              });
            });
          };
          renderAssign();
        } else {
          infoEl.innerHTML = `<button class="btn wiz-roll-all-btn pulse" id="wiz-roll-all">&#127922; Roll Your Fate</button>`;
          extraEl.innerHTML = '';
          renderBoxes(() => `<div class="wiz-ab-pb-score">—</div>`);
        }
        infoEl.querySelector('#wiz-roll-all')?.addEventListener('click', (e) => {
          if (Dice.manual) {
            Dice.showManual('Ability scores', '4d6 six times', { note: 'Drop the lowest die each time. Then choose Manual above and type in your six totals.' });
            return;
          }
          d._rolls = []; d._rollAssign = {};
          for (let i = 0; i < 6; i++) d._rolls.push(Dice.roll4d6DropLowest());
          this._playDiceAnimation(e.currentTarget, d._rolls, () => showState());
        });
      };
      showState();

    // ---- Manual ----
    } else {
      ABS.forEach(ab => { if (d[ab] == null) d[ab] = 10; });
      infoEl.innerHTML = `<p class="wiz-desc">Enter any score from 1–30 directly.</p>`;
      renderBoxes((ab, score) => `<div class="wiz-ab-manual-row">
        <button class="wiz-pb-btn wiz-manual-btn" data-ab="${ab}" data-dir="-1"${(score ?? 10) <= 1 ? ' disabled' : ''}>−</button>
        <input type="number" class="wiz-ab-input" data-ab="${ab}" value="${score ?? 10}" placeholder="10" min="1" max="30">
        <button class="wiz-pb-btn wiz-manual-btn" data-ab="${ab}" data-dir="1"${(score ?? 10) >= 30 ? ' disabled' : ''}>+</button>
      </div>`);
      const refreshManualBtns = (ab) => {
        const box = boxesEl.querySelector(`.wiz-ab-box[data-ab="${ab}"]`);
        if (!box) return;
        const minus = box.querySelector('.wiz-manual-btn[data-dir="-1"]');
        const plus = box.querySelector('.wiz-manual-btn[data-dir="1"]');
        if (minus) minus.disabled = (d[ab] ?? 10) <= 1;
        if (plus) plus.disabled = (d[ab] ?? 10) >= 30;
      };
      boxesEl.querySelectorAll('.wiz-ab-input').forEach(inp => {
        inp.addEventListener('input', () => {
          d[inp.dataset.ab] = inp.value !== '' ? (parseInt(inp.value) || null) : null;
          refreshMod(inp.dataset.ab);
          refreshManualBtns(inp.dataset.ab);
        });
      });
      boxesEl.querySelectorAll('.wiz-manual-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const ab = btn.dataset.ab, dir = parseInt(btn.dataset.dir);
          const cur = d[ab] ?? 10;
          const nv = cur + dir;
          if (nv < 1 || nv > 30) return;
          d[ab] = nv;
          const inp = boxesEl.querySelector(`.wiz-ab-input[data-ab="${ab}"]`);
          if (inp) inp.value = nv;
          refreshMod(ab);
          refreshManualBtns(ab);
        });
      });
    }

  },

  // ========== STEP: EQUIPMENT ==========
  // The character so far, for feat prerequisites. Race bonuses aren't on the scores
  // until the end, and class proficiencies aren't on the draft yet.
  _featCharacter() {
    const d = this.draft;
    const bonus = getRacialAbilityBonuses(d.charRace, d.charSubrace, this._raceAbilityChoice());
    const scores = {};
    ['str', 'dex', 'con', 'int', 'wis', 'cha'].forEach(ab => { scores[ab] = Math.min(20, (d[ab] || 10) + (bonus[ab] || 0)); });
    const classInfo = d.charClass ? getClassInfo(d.charClass) : null;
    const base = FeatRules.characterOf(d);
    const clean = list => (list || []).map(x => stripTags(String(x)).toLowerCase());
    return {
      ...base,
      scores,
      skills: new Set([...base.skills, ...this._raceSkillKeys()]),
      tools: this._heldToolNames(),
      armor: clean(classInfo?.armorProf),
      weapons: clean(classInfo?.weaponProf),
      hasSpell: base.hasSpell || !!getLineageSpells(d._raceInfo, this._chosenSubrace())?.length,
      feats: [],
    };
  },

  _step_feat(container) {
    const d = this.draft;
    const fromRace = this._raceGivesFeat();
    const bgOptions = this._bgFeatOptions();
    if (d._bgFeat && !bgOptions.includes(d._bgFeat)) { d._bgFeat = null; d._bgFeatChoices = {}; }
    if (bgOptions.length === 1 && d._bgFeat !== bgOptions[0]) { d._bgFeat = bgOptions[0]; d._bgFeatChoices = {}; }
    const esc = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const bgName = d._bgInfo?.name || 'Your background';
    container.innerHTML = `
      <div class="wiz-step-content">
        <h2 class="wiz-title">${fromRace && bgOptions.length ? 'Choose Your Feats' : 'Choose a Feat'}</h2>
        <p class="wiz-desc">${[fromRace ? 'Your race starts with a feat.' : '', bgOptions.length ? (bgOptions.length > 1 ? `${esc(bgName)} gives you one of ${bgOptions.length} feats.` : `${esc(bgName)} gives you ${esc(bgOptions[0])}.`) : ''].filter(Boolean).join(' ')}${fromRace ? ' Greyed feats show what they need.' : ''}</p>
        ${fromRace ? `${bgOptions.length ? '<div class="lu-section-title">From your race</div>' : ''}<div id="wiz-feat-picker"></div><div id="wiz-feat-choices"></div>` : ''}
        ${bgOptions.length ? `<div class="lu-section-title">From your background: ${esc(bgName)}</div>
          ${bgOptions.length > 1 ? '<div id="wiz-bgfeat-picker"></div>' : ''}<div id="wiz-bgfeat-choices"></div>` : ''}
      </div>`;
    const char = this._featCharacter();

    // The background's feat: given, or one of a few.
    const bgHost = container.querySelector('#wiz-bgfeat-choices');
    const showBg = feat => {
      const state = { chosen: d._bgFeat === feat.name ? (d._bgFeatChoices || {}) : {} };
      d._bgFeat = feat.name;
      FeatUI.renderChoices(bgHost, feat, state, char, () => { d._bgFeatChoices = state.chosen; });
    };
    // The race's feat can't be one the background already gives (unless it can be taken twice).
    const raceChar = d._bgFeat ? { ...char, feats: [{ name: d._bgFeat }] } : char;
    let bgPicker = null;
    if (bgOptions.length > 1) {
      const bgChar = fromRace && d._raceFeat ? { ...char, feats: [{ name: d._raceFeat }] } : char;
      bgPicker = FeatUI.renderPicker(container.querySelector('#wiz-bgfeat-picker'), { char: bgChar, only: bgOptions, selected: d._bgFeat, onSelect: feat => { showBg(feat); raceRedraw?.(); } });
    }
    if (d._bgFeat) showBg(FeatRules.find(d._bgFeat));

    // The race's feat.
    let raceRedraw = null;
    if (fromRace) {
      const choicesHost = container.querySelector('#wiz-feat-choices');
      const show = feat => {
        const state = { chosen: d._raceFeat === feat.name ? (d._raceFeatChoices || {}) : {} };
        d._raceFeat = feat.name;
        FeatUI.renderChoices(choicesHost, feat, state, char, () => { d._raceFeatChoices = state.chosen; });
      };
      // A feat that's stopped being open is dropped rather than kept out of sight.
      const current = d._raceFeat ? FeatRules.find(d._raceFeat) : null;
      if (current && !FeatRules.checkPrereqs(current, char).met) { d._raceFeat = null; d._raceFeatChoices = {}; }
      // With two pickers, each greys out what the other took: picking draws the step again.
      FeatUI.renderPicker(container.querySelector('#wiz-feat-picker'), { char: raceChar, selected: d._raceFeat, onSelect: feat => { show(feat); if (bgPicker) this._step_feat(container); } });
      raceRedraw = () => this._step_feat(container);
      if (d._raceFeat) show(FeatRules.find(d._raceFeat));
    }
  },

  _step_equipment(container) {
    const d = this.draft;
    const classInfo = d.charClass ? getClassInfo(d.charClass) : null;
    const equip = classInfo?.startingEquipment;

    const cleanItem = it => {
      if (!it) return '';
      if (typeof it === 'string') return stripTags(it.replace(/\|[^,)|]+/g, '').trim());
      if (it.value != null) {
        // value is in copper pieces; convert to GP
        const gp = it.value / 100;
        return gp + ' GP';
      }
      if (it.equipmentType) {
        const typeNames = EQUIP_TYPE_LABELS;
        // Resolve tool/instrument to specific choice if available
        if (it.equipmentType === 'instrumentMusical' && d._equipInstrumentChoice) {
          return (it.quantity ? `${it.quantity}× ` : '') + d._equipInstrumentChoice;
        }
        if (it.equipmentType === 'toolArtisan') {
          const artisanChoice = (d._classToolChoices || []).find((v, i) => v && d._classToolCategories?.[i] === 'artisan');
          if (artisanChoice) return (it.quantity ? `${it.quantity}× ` : '') + artisanChoice;
        }
        const label = typeNames[it.equipmentType] || it.equipmentType.replace(/([A-Z])/g, ' $1').trim().toLowerCase();
        return (it.quantity ? `${it.quantity}× ` : '') + label;
      }
      if (it.item) return (it.quantity ? `${it.quantity}× ` : '') + stripTags(it.item.replace(/\|[^,)|]+/g, '').trim());
      if (it.special) return it.special;
      return '';
    };

    // Returns the total GP embedded in a choice's item list (from {value} objects or displayName prices)
    const priceToGp = s => { const m = s?.match(/(\d+(?:\.\d+)?)\s*(cp|sp|ep|gp|pp)$/i); if (!m) return 0; const n = parseFloat(m[1]); return ({cp:0.01,sp:0.1,ep:0.5,gp:1,pp:10}[m[2].toLowerCase()] || 1) * n; };
    const choiceGold = arr => arr.reduce((sum, it) => {
      if (!it) return sum;
      if (it.value != null) return sum + it.value / 100;
      if (it.displayName) return sum + priceToGp(it.displayName);
      return sum;
    }, 0);

    const formatItemList = arr => arr.map(it => cleanItem(it)).filter(Boolean).join(', ');

    // Build class choices HTML
    let choicesHtml = '';
    if (equip?.defaultData?.length) {
      choicesHtml = '<div class="lu-section" id="wiz-class-equip">';
      choicesHtml += `<div class="lu-section-title">${d.charClass} Starting Equipment</div>`;

      // If the source has a human-readable entries description, show it as context
      if (equip.entries?.length) {
        const desc = equip.entries.map(e => typeof e === 'string' ? stripTags(e) : '').filter(Boolean).join(' ');
        if (desc) choicesHtml += `<p style="font-size:0.82rem;color:var(--ink-faint);margin:4px 0 10px;font-style:italic">${desc}</p>`;
      }

      equip.defaultData.forEach((row, i) => {
        const keys = Object.keys(row).filter(k => k !== '_');
        if (row._) {
          choicesHtml += `<p style="font-size:0.85rem;color:var(--ink-faint);margin:4px 0"><em>Always included:</em> ${formatItemList(row._)}</p>`;
          return;
        }
        if (!keys.length) return;
        const saved = d[`_equipChoice_${i}`] || '';
        // Only show "Choice N:" header if there's no entries description or multiple choices
        if (!equip.entries?.length || equip.defaultData.filter(r => !r._).length > 1) {
          choicesHtml += `<p style="font-size:0.85rem;font-weight:600;margin:8px 0 4px">Choice ${i + 1}:</p>`;
        }
        choicesHtml += `<div class="lu-asi-options" style="flex-direction:column;gap:6px" id="equip-choice-${i}">`;
        keys.forEach(k => {
          const items = formatItemList(row[k]);
          choicesHtml += `<label class="lu-asi-choice${saved === k ? ' selected' : ''}" style="font-size:0.82rem;padding:6px 12px">
            <input type="radio" name="equip-${i}" value="${k}" ${saved === k ? 'checked' : ''}>
            <span><strong>(${k.toUpperCase()})</strong> ${items}</span>
          </label>`;
        });
        choicesHtml += '</div>';
      });
      if (equip.goldAlternative) {
        const goldText = stripTags(equip.goldAlternative);
        choicesHtml += `<p style="font-size:0.78rem;color:var(--ink-faint);margin-top:8px">Or start with ${goldText} instead of equipment.</p>`;
      }
      choicesHtml += '</div><hr style="border:none;border-top:1px solid var(--border);margin:12px 0">';
    }

    // Find which equipment choice row/key contains an instrumentMusical item
    let instrChoiceRow = -1;
    let instrChoiceKey = null;
    if (equip?.defaultData?.length) {
      equip.defaultData.forEach((row, i) => {
        if (row._) return;
        for (const [k, arr] of Object.entries(row)) {
          if (Array.isArray(arr) && arr.some(it => it?.equipmentType === 'instrumentMusical')) {
            instrChoiceRow = i;
            instrChoiceKey = k;
            break;
          }
        }
      });
    }
    const equipNeedsInstrument = instrChoiceRow >= 0;
    // Only show the instrument picker if the relevant option is currently selected
    const instrPickerVisible = equipNeedsInstrument && d[`_equipChoice_${instrChoiceRow}`] === instrChoiceKey;
    let instrumentPickerHtml = '';
    if (equipNeedsInstrument) {
      const EQUIP_INSTRUMENTS = ['Bagpipes', 'Bandore', 'Cittern', 'Drum', 'Dulcimer', 'Flute', 'Horn', 'Lute', 'Lyre', 'Pan Flute', 'Shawm', 'Viol', 'Yarting'];
      instrumentPickerHtml = `
        <div class="lu-section" style="margin-bottom:12px;${instrPickerVisible ? '' : 'display:none'}" id="wiz-equip-instrument-section">
          <div class="lu-section-title">Choose Your Musical Instrument</div>
          <select class="wiz-select" id="wiz-equip-instrument">
            <option value="">— Choose an instrument —</option>
            ${EQUIP_INSTRUMENTS.map(n => `<option value="${n}" ${d._equipInstrumentChoice === n ? 'selected' : ''}>${n}</option>`).join('')}
          </select>
        </div>`;
    }

    // A spellcasting focus in the equipment (always given, or in an option): which one. Shown while
    // it's part of what you get; the first is picked until you change it.
    const focusTypesIn = arr => (Array.isArray(arr) ? arr : []).filter(it => FOCUS_ITEMS[it?.equipmentType]).map(it => it.equipmentType);
    const focusNeeded = () => new Set((equip?.defaultData || []).flatMap((row, i) => row._ ? focusTypesIn(row._) : focusTypesIn(row[d[`_equipChoice_${i}`]])));
    const allFocusTypes = [...new Set((equip?.defaultData || []).flatMap(row => Object.values(row).flatMap(focusTypesIn)))];
    d._equipFocus = d._equipFocus || {};
    const needed = focusNeeded();
    const focusPickerHtml = allFocusTypes.map(type => {
      const f = FOCUS_ITEMS[type];
      const options = f.items.map(n => {
        const w = (DndData.allItems || []).find(i => i.name === n)?.weight;
        return `<option value="${n}" ${(d._equipFocus[type] || f.items[0]) === n ? 'selected' : ''}>${n}${w ? ` (${w} lb.)` : ''}</option>`;
      }).join('');
      return `<div class="lu-section wiz-equip-focus" data-focus="${type}" style="margin-bottom:12px;${needed.has(type) ? '' : 'display:none'}">
          <div class="lu-section-title">Choose Your ${f.label.replace(/\b\w/g, c => c.toUpperCase())}</div>
          <select class="wiz-select wiz-equip-focus-select" data-focus="${type}" aria-label="Your ${f.label}">${options}</select>
        </div>`;
    }).join('');

    // "A martial weapon", "two simple melee weapons": which ones, in the order the items are made
    // (the chosen options row by row, then what every option has). Unchosen, the item keeps its kind's name.
    const chosenEquipItems = () => [
      ...(equip?.defaultData || []).flatMap((row, i) => (row._ ? [] : (row[d[`_equipChoice_${i}`]] || []))),
      ...(equip?.defaultData || []).flatMap(row => row._ || []),
    ];
    const drawWeaponPicks = () => {
      const host = container.querySelector('#wiz-equip-weapons');
      if (!host) return;
      const slots = {};
      chosenEquipItems().forEach(it => { if (WEAPON_PICKS[it?.equipmentType]) slots[it.equipmentType] = (slots[it.equipmentType] || 0) + (it.quantity || 1); });
      d._equipWeapons = d._equipWeapons || {};
      const esc = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      host.innerHTML = Object.entries(slots).map(([type, n]) => {
        const kind = (EQUIP_TYPE_LABELS[type] || type).replace(/^any /, '');
        const picks = d._equipWeapons[type] || [];
        const names = weaponPickNames(type);
        return `<div class="lu-section wiz-equip-weapon" data-wtype="${type}" style="margin-bottom:12px">
          <div class="lu-section-title">Choose ${n > 1 ? `Your ${n} ` : 'Your '}${kind.replace(/\b\w/g, c => c.toUpperCase())}${n > 1 ? 's' : ''}</div>
          ${Array.from({ length: n }, (_, k) => `<select class="wiz-select wiz-equip-weapon-select" data-wtype="${type}" data-slot="${k}" aria-label="${esc(kind)} ${k + 1}">
            <option value="">Choose...</option>${names.map(nm => `<option value="${esc(nm)}"${picks[k] === nm ? ' selected' : ''}>${esc(nm)}</option>`).join('')}</select>`).join('')}
        </div>`;
      }).join('');
      host.querySelectorAll('.wiz-equip-weapon-select').forEach(sel => sel.addEventListener('change', () => {
        (d._equipWeapons[sel.dataset.wtype] ??= [])[parseInt(sel.dataset.slot)] = sel.value || null;
      }));
    };

    container.innerHTML = `
      <div class="wiz-section">
        <h2 class="wiz-title">Starting Equipment</h2>
        <p class="wiz-desc">Choose your class equipment and add any additional items. You can always adjust your inventory later.</p>
        ${choicesHtml}
        ${instrumentPickerHtml}
        ${focusPickerHtml}
        <div id="wiz-equip-weapons"></div>
        <div class="wiz-equip-search">
          <input type="text" id="wiz-item-search" class="wiz-search" placeholder="Search items to add..." autocomplete="off">
          <div id="wiz-item-results" class="autocomplete-dropdown" style="display:none"></div>
          <label class="wiz-magic-toggle"><input type="checkbox" id="wiz-item-magic"${d._wizShowMagicItems ? ' checked' : ''}> Include magic items, if your DM lets you start with one</label>
        </div>
        <div id="wiz-equip-list" class="wiz-equip-list"></div>
        <div class="wiz-currency-row">
          <h4>Starting Gold</h4>
          <div class="wiz-currency-input"><label>GP</label><input type="number" id="wiz-gp" value="${d.gp || 0}" min="0"></div>
        </div>
        <div id="wiz-gp-summary" class="wiz-gp-summary"></div>
      </div>`;

    // Collect mandatory (row._) items into draft
    if (equip?.defaultData?.length) {
      d._mandatoryEquip = equip.defaultData.filter(row => row._).flatMap(row => row._);
    }

    // Bind choice radios
    if (equip?.defaultData?.length) {
      equip.defaultData.forEach((row, i) => {
        const keys = Object.keys(row).filter(k => k !== '_');
        if (!keys.length) return;
        container.querySelectorAll(`input[name="equip-${i}"]`).forEach(radio => {
          radio.addEventListener('change', () => {
            container.querySelectorAll(`#equip-choice-${i} .lu-asi-choice`).forEach(el => el.classList.remove('selected'));
            radio.closest('.lu-asi-choice').classList.add('selected');
            d[`_equipChoice_${i}`] = radio.value;
            if (!d._equipChoices) d._equipChoices = {};
            d._equipChoices[i] = row[radio.value];
            // Apply embedded gold: subtract previously applied gold for this choice slot, then add new
            if (!d._equipGold) d._equipGold = {};
            const prevGold = d._equipGold[i] || 0;
            const newGold = choiceGold(row[radio.value] || []);
            d.gp = Math.max(0, (d.gp || 0) - prevGold + newGold);
            d._equipGold[i] = newGold;
            const gpInput = document.getElementById('wiz-gp');
            if (gpInput) gpInput.value = d.gp;
            updateGpSummary();
            drawWeaponPicks();
            // A focus picker shows while a chosen option gives one.
            const nowNeeded = focusNeeded();
            container.querySelectorAll('.wiz-equip-focus').forEach(sec => { sec.style.display = nowNeeded.has(sec.dataset.focus) ? '' : 'none'; });
            // Toggle instrument picker visibility based on whether the selected option contains an instrument
            if (i === instrChoiceRow) {
              const instrSection = document.getElementById('wiz-equip-instrument-section');
              if (instrSection) {
                instrSection.style.display = radio.value === instrChoiceKey ? '' : 'none';
                if (radio.value !== instrChoiceKey) d._equipInstrumentChoice = null;
              }
            }
          });
        });
      });
    }

    container.querySelectorAll('.wiz-equip-focus-select').forEach(sel => {
      sel.addEventListener('change', () => { d._equipFocus[sel.dataset.focus] = sel.value; });
    });
    drawWeaponPicks();

    // Bind instrument picker for equipment
    const equipInstrSel = document.getElementById('wiz-equip-instrument');
    if (equipInstrSel) {
      equipInstrSel.addEventListener('change', function () {
        d._equipInstrumentChoice = this.value || null;
        // Re-render equipment choices to update labels that reference the instrument
        if (equip?.defaultData?.length) {
          equip.defaultData.forEach((row, i) => {
            const keys = Object.keys(row).filter(k => k !== '_');
            keys.forEach(k => {
              const label = container.querySelector(`#equip-choice-${i} input[value="${k}"]`);
              if (label) {
                const span = label.closest('.lu-asi-choice')?.querySelector('span');
                if (span) span.innerHTML = `<strong>(${k.toUpperCase()})</strong> ${formatItemList(row[k])}`;
              }
            });
          });
        }
      });
    }

    const spentGp = () => (d.inventory || []).reduce((sum, it) => sum + (it._valueCp || 0) / 100 * (it.qty || 1), 0);

    const updateGpSummary = () => {
      const spent = spentGp();
      const available = d.gp || 0;
      const remaining = available - spent;
      const el = document.getElementById('wiz-gp-summary');
      if (!el) return;
      el.innerHTML = `Spent: <strong>${spent.toFixed(2).replace(/\.00$/, '')} gp</strong> &nbsp;|&nbsp; Available: <strong>${available} gp</strong> &nbsp;|&nbsp; Remaining: <strong style="color:${remaining < 0 ? '#c0392b' : 'var(--gold)'}">${remaining.toFixed(2).replace(/\.00$/, '')} gp</strong>`;
    };

    const canAffordOneMore = (idx) => {
      const item = d.inventory[idx];
      const unitCp = item._valueCp || 0;
      const currentSpentCp = (d.inventory || []).reduce((sum, it) => sum + (it._valueCp || 0) * (it.qty || 1), 0);
      const availableCp = (d.gp || 0) * 100;
      return (currentSpentCp + unitCp) <= availableCp;
    };

    const renderList = () => {
      const list = document.getElementById('wiz-equip-list');
      list.innerHTML = (d.inventory || []).map((it, i) => {
        const incDisabled = !canAffordOneMore(i) ? 'disabled' : '';
        return `
        <div class="wiz-equip-item">
          <span class="wiz-equip-name">${it.name}${it.damage ? ' <span class="wiz-equip-dmg">(' + it.damage + ')</span>' : ''}</span>
          <span class="wiz-equip-price">${it.value || ''}</span>
          <div class="wiz-qty-ctrl">
            <button class="qty-btn qty-dec" data-idx="${i}">−</button>
            <input class="wiz-qty-input" type="number" min="1" data-idx="${i}" value="${it.qty || 1}">
            <button class="qty-btn qty-inc" data-idx="${i}" ${incDisabled}>+</button>
          </div>
          <button class="del-btn" data-idx="${i}">✕</button>
        </div>`;
      }).join('') || '<div class="wiz-hint">No items added yet</div>';
      list.querySelectorAll('.del-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          d.inventory.splice(parseInt(btn.dataset.idx), 1);
          renderList();
          updateGpSummary();
        });
      });
      list.querySelectorAll('.qty-dec').forEach(btn => {
        btn.addEventListener('click', () => {
          const idx = parseInt(btn.dataset.idx);
          if ((d.inventory[idx].qty || 1) > 1) {
            d.inventory[idx].qty = (d.inventory[idx].qty || 1) - 1;
            renderList();
          }
        });
      });
      list.querySelectorAll('.qty-inc').forEach(btn => {
        btn.addEventListener('click', () => {
          const idx = parseInt(btn.dataset.idx);
          d.inventory[idx].qty = (d.inventory[idx].qty || 1) + 1;
          renderList();
        });
      });
      list.querySelectorAll('.wiz-qty-input').forEach(inp => {
        inp.addEventListener('change', () => {
          const idx = parseInt(inp.dataset.idx);
          const val = parseInt(inp.value);
          const item = d.inventory[idx];
          const unitCp = item._valueCp || 0;
          const availableCp = (d.gp || 0) * 100;
          const otherSpentCp = (d.inventory || []).reduce((sum, it, j) => j === idx ? sum : sum + (it._valueCp || 0) * (it.qty || 1), 0);
          const maxQty = unitCp > 0 ? Math.max(1, Math.floor((availableCp - otherSpentCp) / unitCp)) : (isNaN(val) || val < 1 ? 1 : val);
          item.qty = (isNaN(val) || val < 1) ? 1 : Math.min(val, maxQty);
          inp.value = item.qty;
          renderList();
        });
      });
      updateGpSummary();
    };
    renderList();

    document.getElementById('wiz-gp')?.addEventListener('input', function () { d.gp = parseFloat(this.value) || 0; updateGpSummary(); });

    // Item search — only show items with a known value
    const input = document.getElementById('wiz-item-search');
    const dropdown = document.getElementById('wiz-item-results');
    document.getElementById('wiz-item-magic')?.addEventListener('change', e => { d._wizShowMagicItems = e.target.checked; });
    input.addEventListener('input', () => {
      const q = input.value.toLowerCase().trim();
      if (q.length < 2) { dropdown.style.display = 'none'; return; }
      const matches = DndData.allItems.filter(i => (i.value || (d._wizShowMagicItems && i._isMagic)) && i.name.toLowerCase().includes(q)).slice(0, 20);
      dropdown.innerHTML = '';
      if (!matches.length) { dropdown.style.display = 'none'; return; }
      matches.forEach(item => {
        const div = document.createElement('div');
        div.className = 'ac-item';
        div.innerHTML = `<span class="ac-item-name">${item.name} <small>[${item._src}]</small></span><span class="ac-item-detail">${item._type}${item._dmgStr ? ' | ' + item._dmgStr : ''} | ${item._valueStr}</span>`;
        // Use mousedown + preventDefault so the input doesn't blur (which would tear down the dropdown before click fires)
        div.addEventListener('mousedown', (e) => {
          e.preventDefault();
          if (!d.inventory) d.inventory = [];
          const existing = d.inventory.find(e => e.name === item.name);
          if (existing) {
            existing.qty = (existing.qty || 1) + 1;
          } else {
            d.inventory.push({ ...getItemBonusFields(item), reqAttune: item._reqAttune || false, attuned: false, name: item.name, type: item._type, damage: item._dmgStr || '', properties: item._propStr || '', weight: item.weight || 0, value: item._valueStr || '', _valueCp: item.value || 0, ac: item.ac || 0, rarity: item.rarity || 'none', category: item._category, qty: 1 });
          }
          renderList();
          input.value = '';
          dropdown.style.display = 'none';
        });
        dropdown.appendChild(div);
      });
      dropdown.style.display = 'block';
    });
    input.addEventListener('blur', () => setTimeout(() => dropdown.style.display = 'none', 200));
  },

  // ========== STEP: SPELLS ==========
  _step_spells(container) {
    const d = this.draft;
    const className = d.charClass || '';
    const ua     = typeof isUAEnabled  === 'function' ? isUAEnabled()  : true;
    const show24 = typeof is2024Enabled === 'function' ? is2024Enabled() : true;
    const show14 = typeof is2014Enabled === 'function' ? is2014Enabled() : false;
    const allSpells = className ? getSpellsForClass(className, d.charSubclass || '', d) : DndData.spells;
    const spells = allSpells.filter(s => {
      if (s.source === 'UA2024') return ua && show24;
      if (typeof is2024Source === 'function' && is2024Source(s.source)) return show24;
      return show14;
    });
    const cantrips = spells.filter(s => s.level === 0);
    const level1 = spells.filter(s => s.level === 1);
    d.charSpells = d.charSpells || [];

    // Detect racial cantrips from race so we can grey them out
    const racialCantripNames = new Set();
    if (d._raceInfo && typeof parseRacialSpells === 'function') {
      const _srObj = d.charSubrace ? d._raceInfo.subraces?.find(sr => sr.name === d.charSubrace) : null;
      const _racialAddSpells = getLineageSpells(d._raceInfo, _srObj);
      if (_racialAddSpells.length) {
        const _racialParsed = parseRacialSpells(_racialAddSpells, d.charSubrace || '', _srObj?.entries, d._racialCantripChoice, d._racialCantripPick);
        (_racialParsed.cantrips || []).filter(Boolean).forEach(n => racialCantripNames.add(n.toLowerCase()));
      }
      // Fallback: scan race/subrace traits text for "{@spell X}" cantrip references
      // This catches race whose cantrip is described in traits but not in additionalSpells
      if (racialCantripNames.size === 0) {
        const traitsHtml = _srObj?.entries
          ? (Array.isArray(_srObj.entries) ? _srObj.entries : [_srObj.entries]).map(e => typeof e === 'string' ? e : JSON.stringify(e)).join(' ')
          : (d._raceInfo.traitsHtml || '');
        const cantripMatches = traitsHtml.matchAll(/\{@spell ([^|}]+)[^}]*\}/gi);
        for (const m of cantripMatches) {
          const spellName = m[1].trim().toLowerCase();
          // Only add if it's actually a cantrip in the spell data
          const isCantrip = cantrips.some(c => c.name.toLowerCase() === spellName);
          if (isCantrip) racialCantripNames.add(spellName);
        }
      }
    }

    // Cantrips granted by a class feature would be excluded from cantrip picks; no 2014 class has one
    const classGrantedCantripNames = new Set();

    // Determine limits from class data
    const classInfo = className ? getClassInfo(className) : null;
    let maxCantrips = classInfo?.cantripCount ?? null;
    const isSpellbook = classInfo?.spellbookSpellsAtL1 != null;

    // The spellcasting ability as the sheet will have it: the race's increases (and a racial feat's),
    // which come on when the character is made, count already.
    const _spAbKey = classInfo?.spellcastingAbility || 'int';
    let _finalAbScore = d[_spAbKey] || 10;
    if (d._raceInfo) {
      const _clampAb = (s, n) => Math.min(20, s + n);
      this._startingFeats().forEach(f => { if (FeatRules.grantsOf(FeatRules.find(f.name), f.choices).ability === _spAbKey) _finalAbScore += 1; });
      _finalAbScore = _clampAb(_finalAbScore, getRacialAbilityBonuses(d.charRace, d.charSubrace, this._raceAbilityChoice())[_spAbKey] || 0);
    }
    const _spAbMod = Math.floor((_finalAbScore - 10) / 2);

    // Spell limit at level 1:
    // - Spellbook casters (Wizard): pick 6 spells for the spellbook
    // - Known casters (Bard, Sorcerer, Warlock): fixed spellsKnown count (a Ranger's is 0)
    // - Prepared casters (Cleric, Druid, Artificer): the level (half of it, rounded down, for an
    //   Artificer) + the ability modifier, at least 1
    let maxSpells;
    if (isSpellbook) {
      maxSpells = classInfo.spellbookSpellsAtL1; // 6 for Wizard
    } else {
      maxSpells = classInfo?.spellsKnownAtL1 ?? null;
      // Prepared spells progression, for data that has one
      if (maxSpells === null && classInfo?.preparedSpellsProgression?.length) {
        maxSpells = classInfo.preparedSpellsProgression[0]; // level 1 value
      }
      if (maxSpells === null && classInfo?.preparedSpellsFormula) {
        const halfLevel = /\/\s*2/.test(classInfo.preparedSpellsFormula);
        maxSpells = Math.max(1, (halfLevel ? 0 : 1) + _spAbMod);
      }
    }
    // A class without Spellcasting at 1st level (a Paladin's and a Ranger's come at 2nd) prepares none.
    if (maxSpells !== null && !getCharacterSpellSlots([{ className, level: 1, subclassName: d.charSubclass }]).some(n => n > 0)) maxSpells = 0;
    const maxPrepared = maxSpells; // alias for backward compat in renderCounter

    const countSelected = (level) => d.charSpells.filter(s => s.level === level && !s.racial && !s.classGranted).length;

    const renderCounter = (level) => {
      const id = level === 0 ? 'wiz-cantrip-counter' : 'wiz-spell1-counter';
      const max = level === 0 ? maxCantrips : maxPrepared;
      const count = countSelected(level);
      const el = document.getElementById(id);
      if (!el) return;
      if (max !== null) {
        el.textContent = `${count} / ${max} selected`;
        el.style.color = count > max ? 'var(--danger, #c00)' : count === max ? 'var(--success, #2a7)' : 'var(--ink-faint)';
      } else {
        el.textContent = `${count} selected`;
        el.style.color = 'var(--ink-faint)';
      }
    };

    const cantripLabel = maxCantrips !== null ? `Cantrips <small style="font-weight:normal;color:var(--ink-faint)">(choose ${maxCantrips})</small>` : 'Cantrips';
    const spellSectionTitle = isSpellbook ? 'Spellbook' : '1st-Level Spells';
    const spellSectionHint = isSpellbook
      ? `(choose ${maxSpells} for your spellbook)`
      : maxSpells !== null ? `(choose ${maxSpells})` : '';
    const prepLabel = spellSectionHint
      ? `${spellSectionTitle} <small style="font-weight:normal;color:var(--ink-faint)">${spellSectionHint}</small>`
      : spellSectionTitle;
    const _preparedDescCount = Math.max(1, 1 + _spAbMod);
    const descText = isSpellbook
      ? `Choose ${maxCantrips || 3} cantrips and ${maxSpells} 1st-level spells for your ${className} spellbook. You can prepare up to ${_preparedDescCount} of these spells after a Long Rest (INT modifier + Wizard level).`
      : `Select cantrips and 1st-level spells for your ${className || 'class'}.`;

    // Tasha's optional spells for the class (Additional Bard Spells), if the DM allows them: taken
    // here, they're on the list now and after, like any optional class feature.
    const optName = className && typeof optionalSpellsFeatureName === 'function' ? optionalSpellsFeatureName(className) : '';
    const optSpells = optName ? getOptionalClassSpells(className) : [];
    const optOn = optName && takesOptionalSpells(className, d);
    const optSample = [...optSpells].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)).slice(0, 3).map(s => s.name);
    const optHtml = optSpells.length ? `
        <label class="wiz-optional-spells" title="An optional class feature from Tasha's Cauldron of Everything">
          <input type="checkbox" id="wiz-optional-spells"${optOn ? ' checked' : ''}>
          <span><b>${optName}</b> <span class="wiz-optional-spells-note">optional, if your DM allows</span><br>
          Adds ${optSpells.length} spells to the ${className.toLowerCase()} spell list, like ${optSample.join(', ')}. You can take it or put it down later in the Features tab.</span>
        </label>` : '';
    container.innerHTML = `
      <div class="wiz-section">
        <h2 class="wiz-title">Choose Spells</h2>
        <p class="wiz-desc">${descText}</p>
        ${optHtml}
        <div class="wiz-spell-group">
          <h3>${cantripLabel} <span id="wiz-cantrip-counter" style="font-size:0.82rem;margin-left:8px"></span></h3>
          <input type="text" id="wiz-cantrip-filter" class="wiz-search wiz-search-sm" placeholder="Filter cantrips..." autocomplete="off">
          <div id="wiz-cantrip-list" class="wiz-spell-list"></div>
        </div>
        <div class="wiz-spell-group">
          <h3>${prepLabel} <span id="wiz-spell1-counter" style="font-size:0.82rem;margin-left:8px"></span></h3>
          <input type="text" id="wiz-spell1-filter" class="wiz-search wiz-search-sm" placeholder="Filter spells..." autocomplete="off">
          <div id="wiz-spell1-list" class="wiz-spell-list"></div>
        </div>
      </div>`;

    // Taking it or putting it down redraws the lists; spells chosen from it go when it's put down.
    document.getElementById('wiz-optional-spells')?.addEventListener('change', e => {
      d.optionalFeatures = (d.optionalFeatures || []).filter(n => n !== optName);
      if (e.target.checked) d.optionalFeatures.push(optName);
      else {
        const added = new Set(optSpells.map(s => s.name));
        d.charSpells = (d.charSpells || []).filter(s => s.racial || s.classGranted || !added.has(s.name));
      }
      this._step_spells(container);
    });

    // Build subclass overlap map for warning badges (all subclasses of this class)
    const _wizScOverlapMap = (typeof LevelUp !== 'undefined' && typeof LevelUp._getSubclassOverlapMap === 'function')
      ? LevelUp._getSubclassOverlapMap(className, d.charSubclass || '') : new Map();
    // The chosen subclass's own 1st-level spells (a Cleric's domain spells) are always prepared and
    // don't count: they show as had, and one picked before the subclass was chosen is let go.
    const subclassFreeNames = new Set(d.charSubclass ? [..._wizScOverlapMap].filter(([, list]) => list.some(e => e.grantLevel <= 1)).map(([name]) => name) : []);
    if (subclassFreeNames.size) d.charSpells = (d.charSpells || []).filter(s => s.racial || s.classGranted || !(s.level > 0 && subclassFreeNames.has(s.name.toLowerCase())));

    const renderSpellList = (spellsToRender, containerId, level) => {
      const el = document.getElementById(containerId);
      if (!el) return;
      const max = level === 0 ? maxCantrips : maxPrepared;
      el.innerHTML = '';
      // Table header
      const header = document.createElement('div');
      header.className = 'wiz-spell-row wiz-spell-header';
      header.innerHTML = `
        <span class="wiz-spell-col-check"></span>
        <span class="wiz-spell-col-name">Name</span>
        <span class="wiz-spell-col-school">School</span>
        <span class="wiz-spell-col-cast">Casting Time</span>
        <span class="wiz-spell-col-range">Range</span>
        <span class="wiz-spell-col-comp">Components</span>
        <span class="wiz-spell-col-dur">Duration</span>`;
      el.appendChild(header);
      spellsToRender.forEach(spell => {
        const isClassGranted = level === 0 && classGrantedCantripNames.has(spell.name.toLowerCase());
        const isSubclassFree = level > 0 && subclassFreeNames.has(spell.name.toLowerCase());
        const isRacial = (level === 0 && (racialCantripNames.has(spell.name.toLowerCase()) || isClassGranted)) || isSubclassFree;
        const isSelected = d.charSpells.some(s => s.name === spell.name);
        const atMax = max !== null && countSelected(level) >= max && !isSelected;
        const isDisabled = isRacial || atMax;
        const row = document.createElement('label');
        row.className = 'wiz-spell-row' + (isSelected ? ' selected' : '') + (isDisabled ? ' disabled' : '');
        if (isDisabled) row.style.opacity = '0.45';
        const _wizWarnBadge = (typeof LevelUp !== 'undefined' && typeof LevelUp._subclassWarnBadge === 'function' && !isRacial)
          ? LevelUp._subclassWarnBadge(_wizScOverlapMap, spell.name, '') : '';
        row.innerHTML = `
          <span class="wiz-spell-col-check"><input type="checkbox" ${isRacial ? 'checked disabled' : (isSelected ? 'checked' : '')} ${atMax ? 'disabled' : ''}></span>
          <span class="wiz-spell-col-name"><span class="wiz-spell-col-name-text">${spell.name}</span>${spell.meta?.ritual ? '<span class="spell-badge spell-badge-ritual" title="Ritual">R</span>' : ''}${_wizWarnBadge}${isSubclassFree ? `<small style="color:var(--ink-faint);white-space:nowrap">(from ${d.charSubclass}, always prepared)</small>` : isClassGranted ? '<small style="color:var(--ink-faint);white-space:nowrap">(from class)</small>' : isRacial ? '<small style="color:var(--ink-faint);white-space:nowrap">(from race)</small>' : ''}</span>
          <span class="wiz-spell-col-school">${spell._schoolName || ''}</span>
          <span class="wiz-spell-col-cast">${spell._castTime || ''}</span>
          <span class="wiz-spell-col-range">${spell._rangeStr || ''}</span>
          <span class="wiz-spell-col-comp">${spell._componentsStr || ''}</span>
          <span class="wiz-spell-col-dur">${spell._durationStr || ''}</span>`;
        // Tooltip on hover
        row.addEventListener('mouseenter', (e) => {
          let tip = document.getElementById('wiz-spell-tooltip');
          if (!tip) {
            tip = document.createElement('div');
            tip.id = 'wiz-spell-tooltip';
            tip.className = 'wiz-spell-tooltip';
            document.body.appendChild(tip);
          }
          const desc = entriesToHtml(spell.entries || []);
          const higher = spell.entriesHigherLevel ? `<p class="wiz-tip-higher"><strong>At Higher Levels.</strong> ${entriesToHtml(spell.entriesHigherLevel)}</p>` : '';
          const header = `<div class="wiz-tip-header"><span class="wiz-tip-name">${spell.name}</span><span class="wiz-tip-level">${spell._levelStr} ${spell._schoolName ? '— ' + spell._schoolName : ''}</span></div>`;
          const meta = `<div class="wiz-tip-meta">${spell._castTime || ''} | ${spell._rangeStr || ''} | ${spell._componentsStr || ''} | ${spell._durationStr || ''}</div>`;
          tip.innerHTML = header + meta + '<div class="wiz-tip-body">' + _highlightSpellKeywords(desc + higher) + '</div>';
          tip.style.display = 'block';
          _positionSpellTooltip(tip, e);
        });
        row.addEventListener('mousemove', (e) => {
          const tip = document.getElementById('wiz-spell-tooltip');
          if (tip) _positionSpellTooltip(tip, e);
        });
        row.addEventListener('mouseleave', () => {
          const tip = document.getElementById('wiz-spell-tooltip');
          if (tip) tip.style.display = 'none';
        });
        row.querySelector('input').addEventListener('change', function () {
          if (isRacial) { this.checked = true; return; } // cannot toggle racial cantrips
          if (this.checked) {
            if (max !== null && countSelected(level) >= max) { this.checked = false; return; }
            // Cantrips are always prepared; known=prepared classes auto-prepare all spells.
            // Spells explicitly chosen during character creation are marked prepared for
            // full-list preparers (cleric/druid/paladin/artificer) since the user's pick
            // is a clear intent to have them prepared on day one.
            const autoPrepare = level === 0 || (typeof Sheet !== 'undefined'
              && (Sheet._isKnownEqualsPrepared(className) || Sheet._isFullListPreparer(className)));
            d.charSpells.push({ name: spell.name, level, prepared: autoPrepare });
          } else {
            d.charSpells = d.charSpells.filter(s => s.name !== spell.name);
          }
          row.classList.toggle('selected', this.checked);
          renderCounter(level);
          const q = (level === 0
            ? document.getElementById('wiz-cantrip-filter')
            : document.getElementById('wiz-spell1-filter'))?.value.toLowerCase() || '';
          const filtered = (level === 0 ? cantrips : level1).filter(s => !q || s.name.toLowerCase().includes(q));
          renderSpellList(filtered, containerId, level);
        });
        if (typeof _attachSubclassWarnTooltip === 'function') _attachSubclassWarnTooltip(row);
        el.appendChild(row);
      });
      renderCounter(level);
    };

    renderSpellList(cantrips, 'wiz-cantrip-list', 0);
    renderSpellList(level1, 'wiz-spell1-list', 1);

    // Filters
    document.getElementById('wiz-cantrip-filter')?.addEventListener('input', function () {
      const q = this.value.toLowerCase();
      renderSpellList(cantrips.filter(s => s.name.toLowerCase().includes(q)), 'wiz-cantrip-list', 0);
    });
    document.getElementById('wiz-spell1-filter')?.addEventListener('input', function () {
      const q = this.value.toLowerCase();
      renderSpellList(level1.filter(s => s.name.toLowerCase().includes(q)), 'wiz-spell1-list', 1);
    });
  },

  // ========== STEP: OPTIONS ==========
  _step_options(container) {
    const d = this.draft;
    if (!d.charOptions) d.charOptions = [];

    const show14 = typeof is2014Enabled === 'function' && is2014Enabled();
    if (!show14) {
      container.innerHTML = `
        <div class="wiz-section">
          <h2 class="wiz-title">Other Character Options</h2>
          <div class="wiz-locked-notice">
            <p>These options are only available with 2014 edition content.</p>
            <p>Enable 2014 content using the <strong>'14</strong> button in the top-right corner to unlock this step.</p>
          </div>
        </div>`;
      return;
    }

    const TYPE_LABELS = {
      'SG': 'Supernatural Gifts', 'DG': 'Dark Gifts',
      'CS': 'Character Secrets', 'RF:B': 'Background Features', '': 'All'
    };
    const typeFilter = { current: '' };

    const renderList = () => {
      const list = document.getElementById('wiz-opts-list');
      const preview = document.getElementById('wiz-opts-preview');
      if (!list) return;
      list.innerHTML = '';
      const query = (document.getElementById('wiz-opts-search')?.value || '').toLowerCase();
      const ua     = typeof isUAEnabled  === 'function' ? isUAEnabled()  : true;
      const show24 = typeof is2024Enabled === 'function' ? is2024Enabled() : true;
      const show14 = typeof is2014Enabled === 'function' ? is2014Enabled() : false;
      const filtered = DndData.charOptions.filter(o => {
        if (o.source === 'UA2024') { if (!ua || !show24) return false; }
        else if (typeof is2024Source === 'function' && is2024Source(o.source)) { if (!show24) return false; }
        else { if (!show14) return false; }
        const _raceBase = (d.charRace || '').split(' — ')[0].trim().toLowerCase();
        if (o._requiresRace && o._requiresRace.toLowerCase() !== _raceBase) return false;
        if (typeFilter.current && o._typeCode !== typeFilter.current) return false;
        if (query.length > 1 && !o.name.toLowerCase().includes(query)) return false;
        return true;
      }).slice(0, 40);

      filtered.forEach(opt => {
        const item = document.createElement('div');
        item.className = 'wiz-opts-item' + (d.charOptions.includes(opt.name) ? ' selected' : '');
        item.innerHTML = `
          <div class="wiz-opts-name">${opt.name}</div>
          <div class="wiz-opts-meta">${opt._typeName} — ${opt._src}</div>`;
        item.addEventListener('click', () => {
          const idx = d.charOptions.indexOf(opt.name);
          const wasSelected = idx >= 0;
          if (wasSelected) {
            d.charOptions.splice(idx, 1);
          } else {
            d.charOptions.push(opt.name);
          }
          if (preview) {
            preview.innerHTML = `<div class="wiz-preview-card">
              <h3>${opt.name} <span class="wiz-source">${opt._src}</span></h3>
              <div class="wiz-stat-row"><strong>${opt._typeName}</strong></div>
              <div class="wiz-traits">${(opt.description || '').replace(/\n/g, '<br>')}</div>
            </div>`;
          }
          // Clear search so the full list shows and the item is visible
          const searchEl = document.getElementById('wiz-opts-search');
          if (searchEl && searchEl.value) {
            searchEl.value = '';
          }
          renderList();
          updateChosen();
          // If we just selected, scroll to the item in the refreshed list
          if (!wasSelected) {
            const listEl = document.getElementById('wiz-opts-list');
            const target = listEl?.querySelector('.wiz-opts-item.selected');
            if (target) target.scrollIntoView({ block: 'nearest' });
          }
        });
        item.addEventListener('mouseenter', () => {
          if (preview) {
            preview.innerHTML = `<div class="wiz-preview-card">
              <h3>${opt.name} <span class="wiz-source">${opt._src}</span></h3>
              <div class="wiz-stat-row"><strong>${opt._typeName}</strong></div>
              <div class="wiz-traits">${(opt.description || '').replace(/\n/g, '<br>')}</div>
            </div>`;
          }
        });
        list.appendChild(item);
      });
      if (!filtered.length) {
        list.innerHTML = '<div class="wiz-hint">No options found. Try a different filter or search.</div>';
      }
    };

    container.innerHTML = `
      <div class="wiz-section">
        <h2 class="wiz-title">Other Character Options</h2>
        <p class="wiz-desc">Add supernatural gifts, dark gifts, character secrets, or other special options from any source book. These are optional — skip if not needed.</p>
        <div class="wiz-opts-filters">
          ${Object.entries(TYPE_LABELS).map(([code, label]) =>
            `<button class="charopt-filter-btn wiz-opts-filter-btn${code === '' ? ' active' : ''}" data-type="${code}">${label}</button>`
          ).join('')}
        </div>
        <input type="text" id="wiz-opts-search" class="wiz-search" placeholder="Search options..." autocomplete="off">
        <div class="wiz-opts-layout">
          <div id="wiz-opts-list" class="wiz-opts-list"></div>
          <div id="wiz-opts-preview" class="wiz-opts-preview"><div class="wiz-hint">Hover or click an option to see details</div></div>
        </div>
        <div class="wiz-opts-chosen" id="wiz-opts-chosen"></div>
      </div>`;

    // Render chosen
    const updateChosen = () => {
      const chosen = document.getElementById('wiz-opts-chosen');
      if (!chosen) return;
      if (!d.charOptions.length) { chosen.innerHTML = ''; return; }
      chosen.innerHTML = `<div class="wiz-opts-chosen-label">Selected:</div>` +
        d.charOptions.map(name => `<span class="wiz-opts-tag">${name} <button class="wiz-opts-tag-del" data-name="${name}">✕</button></span>`).join('');
      chosen.querySelectorAll('.wiz-opts-tag-del').forEach(btn => {
        btn.addEventListener('click', () => {
          const n = btn.dataset.name;
          const i = d.charOptions.indexOf(n);
          if (i >= 0) d.charOptions.splice(i, 1);
          updateChosen();
          renderList();
        });
      });
    };

    // Type filter
    container.querySelectorAll('.wiz-opts-filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        container.querySelectorAll('.wiz-opts-filter-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        typeFilter.current = btn.dataset.type;
        renderList();
      });
    });

    document.getElementById('wiz-opts-search')?.addEventListener('input', renderList);

    // Proxy renderList to also updateChosen
    const origRender = renderList;
    const renderWithChosen = () => { origRender(); updateChosen(); };
    container.querySelectorAll('.wiz-opts-filter-btn').forEach(btn => {
      btn.addEventListener('click', updateChosen);
    });
    document.getElementById('wiz-opts-search')?.addEventListener('input', updateChosen);

    renderList();
    updateChosen();
  },

  // ========== STEP: REVIEW ==========
  _step_review(container) {
    const d = this.draft;
    const mod = (score) => { const m = Math.floor(((score || 10) - 10) / 2); return (m >= 0 ? '+' : '') + m; };
    const ABS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
    const AB_NAMES = { str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA' };

    container.innerHTML = `
      <div class="wiz-section">
        <h2 class="wiz-title">Review Your Character</h2>
        <div class="wiz-review-name">
          <span class="wiz-review-seal" aria-hidden="true">${(d.charName || '').trim().charAt(0).toUpperCase() || '?'}</span>
          <label for="wiz-char-name">Character Name</label>
          <input type="text" id="wiz-char-name" class="wiz-search" placeholder="Enter character name" value="${d.charName || ''}">
          <div class="wiz-review-tagline">${[d.charRace, d.charBackground, d.charClass ? `${d.charClass} ${d.charLevel || 1}` : ''].filter(Boolean).join(' · ')}</div>
        </div>
        <div class="wiz-review-grid">
          <div class="wiz-review-card">
            <h4>Identity</h4>
            <div>Race: <strong>${d.charRace || '—'}</strong></div>
            <div>Background: <strong>${d.charBackground || '—'}</strong></div>
            <div>Class: <strong>${d.charClass || '—'}</strong></div>
            <div>Level: <strong>${d.charLevel || 1}</strong></div>
            ${d._bgLanguages?.length ? `<div>Languages: <strong>${d._bgLanguages.join(', ')}</strong></div>` : ''}
          </div>
          ${this._startingFeats().length ? `<div class="wiz-review-card">
            <h4>Feat${this._startingFeats().length > 1 ? 's' : ''}</h4>
            ${this._startingFeats().map(f => `<div><strong>${f.name}</strong>${f.background ? ` <span style="color:var(--ink-faint);font-size:0.8rem">(${f.background})</span>` : ''}</div>
            <div>${FeatRules.summary(f).join(', ')}</div>`).join('')}
          </div>` : ''}
          <div class="wiz-review-card">
            <h4>Ability Scores</h4>
            ${(() => {
              // Compute race ASI bonuses for display (2014 rules)
              const raceBonus = getRacialAbilityBonuses(d.charRace, d.charSubrace, this._raceAbilityChoice());
              const featAbilities = this._startingFeats().map(f => FeatRules.grantsOf(FeatRules.find(f.name), f.choices).ability).filter(Boolean);
              return ABS.map(ab => {
                const base = d[ab] || 10;
                const bonus = raceBonus[ab] || 0;
                const featBonus = featAbilities.filter(a => a === ab).length;
                const total = Math.min(20, base + bonus + featBonus);
                const bonusStr = (bonus > 0 ? ` <span style="color:var(--green);font-size:0.85rem">+${bonus} Race</span>` : '')
                  + (featBonus ? ` <span style="color:var(--green);font-size:0.85rem">+${featBonus} Feat</span>` : '');
                return `<div data-ab="${ab}">${AB_NAMES[ab]}: <strong>${total}</strong> (${mod(total)})${bonusStr}</div>`;
              }).join('');
            })()}
          </div>
          <div class="wiz-review-card">
            ${(() => {
              const capFirst = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
              const cleanIt = it => {
                if (!it) return '';
                if (it.value != null) return '';
                let name, qty;
                if (typeof it === 'string') { name = capFirst(stripTags(it.replace(/\|[^,)|]+/g, '').trim())); qty = 1; }
                else if (it.equipmentType) { name = equipTypeItemName(it.equipmentType, d._equipFocus); qty = it.quantity || 1; }
                else if (it.special) { name = capFirst(it.special); qty = it.quantity || 1; }
                else if (it.displayName || it.item) {
                  const rawName = it.displayName
                    ? it.displayName.replace(/\s+\d+(\.\d+)?\s*(cp|sp|ep|gp|pp)$/i, '').trim()
                    : stripTags(it.item.replace(/\|[^,)|]+/g, '').trim());
                  name = capFirst(rawName); qty = it.quantity || 1;
                } else return '';
                return qty > 1 ? `${name} ×${qty}` : name;
              };
              // Pack expansion for review
              const expandPackReview = (it) => {
                const n = cleanIt(it);
                if (!n) return [];
                if (n.toLowerCase().includes('pack')) {
                  const allItems = DndData.allItems || DndData.items || [];
                  const pack = allItems.find(i => i.name.toLowerCase() === n.toLowerCase() && i.packContents?.length);
                  if (pack) return pack.packContents.map(cleanIt).filter(Boolean);
                }
                return [n];
              };
              // Background items
              let bgSection = '';
              if (d._bgInfo?.startingEquipment?.length && d._bgEquipChoice) {
                const raw = (d._bgInfo.startingEquipment[0][d._bgEquipChoice] || []).flatMap(expandPackReview).filter(Boolean);
                if (raw.length) bgSection = `<div style="font-size:0.78rem;color:var(--ink-faint);margin-top:4px">Background:</div>${raw.map(n => `<div>• ${n}</div>`).join('')}`;
              }
              // Class equipment choices
              let classSection = '';
              if (d._equipChoices && Object.keys(d._equipChoices).length) {
                const classItems = Object.values(d._equipChoices).flatMap(arr => (arr || []).flatMap(expandPackReview).filter(Boolean));
                if (classItems.length) classSection = `<div style="font-size:0.78rem;color:var(--ink-faint);margin-top:4px">Class equipment:</div>${classItems.map(n => `<div>• ${n}</div>`).join('')}`;
              }
              // Purchased items
              const purchased = (d.inventory || []).map(i => `<div>• ${i.name}</div>`).join('');
              const purchasedSection = purchased ? `<div style="font-size:0.78rem;color:var(--ink-faint);margin-top:4px">Purchased:</div>${purchased}` : '';
              const hasAny = bgSection || classSection || purchased;
              return `<h4>Equipment</h4>${hasAny ? bgSection + classSection + purchasedSection : '<div>None</div>'}${d.gp ? `<div style="margin-top:4px">Gold: <strong>${d.gp} gp</strong></div>` : ''}`;
            })()}
          </div>
          <div class="wiz-review-card">
            ${(() => {
              const chosenSpells = (d.charSpells || []).map(s => `<div>• ${s.name}</div>`).join('');
              let racialHtml = '';
              let racialAbility = null;
              const _revSubrace = d.charSubrace ? d._raceInfo?.subraces?.find(sr => sr.name === d.charSubrace) : null;
              const _revSpells = getLineageSpells(d._raceInfo, _revSubrace);
              if (_revSpells.length) {
                const rs = parseRacialSpells(_revSpells, d.charSubrace || '', null, d._racialCantripChoice, d._racialCantripPick);
                racialAbility = d._racialSpellAbility || rs.ability;
                const cap = n => n ? n.replace(/\b\w/g, c => c.toUpperCase()) : n;
                const all = [
                  ...rs.cantrips.map(n => `<div>• ${cap(n)} <span style="color:var(--gold);font-size:0.75rem">(racial cantrip)</span></div>`),
                  ...rs.level1.map(n => `<div>• ${cap(n)} <span style="color:var(--gold);font-size:0.75rem">(racial)</span></div>`),
                  ...rs.level3.map(n => `<div>• ${cap(n)} <span style="color:var(--gold);font-size:0.75rem">(racial, at level 3)</span></div>`),
                  ...rs.level5.map(n => `<div>• ${cap(n)} <span style="color:var(--gold);font-size:0.75rem">(racial, at level 5)</span></div>`),
                ];
                if (all.length) racialHtml = all.join('');
              }
              const abilityNames = { int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma', str: 'Strength', dex: 'Dexterity', con: 'Constitution' };
              const racialAbHtml = (racialHtml && racialAbility)
                ? `<div style="font-size:0.8rem;color:var(--ink-faint);margin-bottom:4px">Racial spellcasting ability: <strong>${abilityNames[racialAbility] || racialAbility.toUpperCase()}</strong></div>` : '';
              return `<h4>Spells</h4>${racialAbHtml}${racialHtml}${chosenSpells || (!racialHtml ? '<div>None</div>' : '')}`;
            })()}
          </div>
          <div class="wiz-review-card">
            <h4>Other Options (${(d.charOptions || []).length})</h4>
            ${(d.charOptions || []).map(o => `<div>• ${o}</div>`).join('') || '<div>None</div>'}
          </div>
          <div class="wiz-review-card">
            ${(() => {
              const bgSkills = new Set(d._bgSkillKeys || []);
              const classSkills = new Set((d._classSkillChoices || []).map(_normalizeSkillKey));
              const raceFixedSkills = this._raceSkillKeys();
              const allSkills = [...new Set([...bgSkills, ...classSkills, ...raceFixedSkills])].sort();
              const _reviewScWarnings = _SUBCLASS_SKILL_WARNINGS[d.charClass] || [];
              const rows = allSkills.map(sk => {
                const label = _skillLabel(sk);
                const sources = [
                  raceFixedSkills.has(sk) ? 'race' : null,
                  bgSkills.has(sk) ? 'background' : null,
                  classSkills.has(sk) ? 'class' : null,
                ].filter(Boolean);
                const tag = sources.length ? ` <span class="wiz-review-skill-tag">${sources.join(' &amp; ')}</span>` : '';
                const scWarn = _reviewScWarnings.find(w => w.skill === sk);
                const warnTag = scWarn && classSkills.has(sk) ? ` <span class="wiz-review-skill-tag wiz-sc-warn-tag" title="${scWarn.subclass} grants this via ${scWarn.feature} at level ${scWarn.level}">⚠ ${scWarn.subclass} L${scWarn.level}</span>` : '';
                return `<div>• ${label}${tag}${warnTag}</div>`;
              }).join('');
              return `<h4>Skill Proficiencies (${allSkills.length})</h4>${rows || '<div>None</div>'}`;
            })()}
          </div>
        </div>
      </div>`;

    document.getElementById('wiz-char-name')?.addEventListener('input', function () {
      d.charName = this.value;
      const seal = container.querySelector('.wiz-review-seal');
      if (seal) seal.textContent = this.value.trim().charAt(0).toUpperCase() || '?';
    });
  },
};
