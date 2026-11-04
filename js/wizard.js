/* =============================================
   CHARACTER CREATION WIZARD
   ============================================= */
'use strict';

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
  // A race's traits with the lineage's on top: a lineage trait replaces the one it names.
  _raceTraits(info, subrace) {
    const out = (info.traitsRaw || []).filter(e => e && typeof e === 'object' && e.name).map(e => ({ ...e }));
    (subrace?.entries || []).filter(e => e && typeof e === 'object' && e.name).forEach(e => {
      const target = e.data?.overwrite || e.name;
      const at = out.findIndex(x => x.name === target);
      if (at >= 0) out[at] = e; else out.push(e);
    });
    return out;
  },

  _raceBoardHtml(info, subrace, spells, extras) {
    return DetailBoard.html(this._raceBoard(info, subrace, spells, extras));
  },

  _raceBoard(info, subrace, spells, extras) {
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
    const fly = (typeof subrace?.speed === 'object' && subrace.speed?.fly) ? subrace.speed.fly : info.flySpeed;
    const swim = (typeof subrace?.speed === 'object' && subrace.speed?.swim) ? subrace.speed.swim : info.swimSpeed;
    const walk = fly === true || swim === true ? info.speed : null;
    const darkvision = subrace?.darkvision || info.darkvision;
    const resist = (subrace?.resist?.length ? subrace.resist : info.resist) || [];
    const cap = s => String(s).charAt(0).toUpperCase() + String(s).slice(1);
    const resistText = resist.map(r => (typeof r === 'string' ? cap(r) : (r?.choose?.from ? `${r.choose.from.map(cap).join(' or ')} (choose one)` : ''))).filter(Boolean).join(', ');
    const tiles = [
      { label: 'Abilities', value: (subrace ? getLineageSummary(info, subrace).ability : info.abilityBonus) || 'None', tip: DetailBoard.tip('abilities') },
      { label: 'Size', value: info.size, tip: DetailBoard.tip('size', text(sizeTrait)) },
      { label: 'Speed', value: `${info.speed} ft.`, kind: 'dice', tip: DetailBoard.tip('speed', text(speedTrait)) },
      ...(fly ? [{ label: 'Fly', value: `${fly === true ? walk : fly} ft.`, kind: 'dice', tip: DetailBoard.tip('fly') }] : []),
      ...(swim ? [{ label: 'Swim', value: `${swim === true ? walk : swim} ft.`, kind: 'dice', tip: DetailBoard.tip('swim') }] : []),
      ...(darkvision ? [{ label: 'Darkvision', value: `${darkvision} ft.`, kind: 'dice', tip: DetailBoard.tip('darkvision', text(darkTrait)) }] : []),
      ...(resistText ? [{ label: 'Resistance', value: resistText, kind: 'dmg', tip: DetailBoard.tip('resistance') }] : []),
    ];
    // Spells by level. The trait they come from goes behind the ladder's title.
    const names = list => (list || []).map(spellDisplayName);
    const rungs = [
      ...(spells?.cantrips?.length && !spells.cantripChoices ? [{ label: 'Level 1 (cantrip)', spells: names(spells.cantrips) }] : []),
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
    return { name: info.name, src: info.src, tiles, ladder, traits: DetailBoard.traitsFrom(traits), lore, body: extras };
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

  // In every tool list, what's already held is shown but closed, with the reason.
  _refreshToolSelects() {
    const held = this._heldToolNames();
    document.querySelectorAll('#wizard-body select.wiz-tool-select').forEach(sel => {
      [...sel.options].forEach(option => {
        if (!option.value) return;
        const taken = held.has(option.value.toLowerCase()) && option.value !== sel.value;
        option.dataset.base = option.dataset.base || option.textContent;
        option.textContent = taken ? `${option.dataset.base} (already proficient)` : option.dataset.base;
        option.disabled = taken;
      });
    });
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

  _renderToolOverlaps(host) {
    const d = this.draft;
    host.querySelector('.wiz-tool-overlaps')?.remove();
    const overlaps = this._toolOverlaps();
    if (!overlaps.length) return;
    const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const section = document.createElement('div');
    section.className = 'wiz-tool-overlaps';
    const groups = getToolSlots({ any: 1 })[0].options;
    section.innerHTML = overlaps.map(({ tool, sources }) => `
      <div class="lu-section" style="margin-top:12px">
        <div class="lu-section-title">Same Tool Twice: ${esc(tool)}</div>
        <div class="wiz-char-note">${esc(sources.join(' and '))} both give you this. You can take a different tool instead.</div>
        <select class="wiz-select wiz-tool-select wiz-tool-replacement" data-tool="${esc(tool)}">
          <option value="">Keep it as it is</option>
          ${groups.map(g => `<optgroup label="${esc(g.group)}">${g.names.map(n => `<option value="${esc(n)}"${(d._toolReplacements || {})[tool] === n ? ' selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>`).join('')}
        </select>
      </div>`).join('');
    host.appendChild(section);
    section.querySelectorAll('.wiz-tool-replacement').forEach(sel => {
      sel.addEventListener('change', () => {
        d._toolReplacements = { ...(d._toolReplacements || {}), [sel.dataset.tool]: sel.value };
        this._refreshToolSelects();
      });
    });
    this._refreshToolSelects();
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
    const raceProf = Array.isArray(d._raceInfo?.languageProf)
      ? (d._raceInfo.languageProf[0] || {})
      : (d._raceInfo?.languageProf || {});
    const raceLang = parse(raceProf);
    const bgLang = parse(d._bgInfo?.languageProf || {});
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
        ? parseRacialSpells(addSpells, d.charSubrace || '', null, d._racialCantripChoice) : null;
      if (racialSpells?.abilityChoices?.length && !d._racialSpellAbility) return 'Please choose a spellcasting ability for your racial spells.';
      if (racialSpells?.cantripChoices?.length && d._racialCantripChoice == null) return 'Please choose a racial cantrip.';
      if ((d._raceInfo?.sizes?.length || 0) > 1 && !d._raceSizeChoice) return 'Please choose a size for your race.';
      const _needSkillChoices = this._raceSkillChoice();
      if (_needSkillChoices) {
        const _count = _needSkillChoices.count;
        if ((d._raceSkillChoices || []).length < _count) return `Please choose ${_count} skill proficiency${_count > 1 ? 'ies' : 'y'} for your race.`;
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
    // Scores or class may have changed since the feat was picked.
    if (step === 'review' && this._raceGivesFeat() && d._raceFeat
      && !FeatRules.checkPrereqs(FeatRules.find(d._raceFeat), this._featCharacter()).met) {
      return `${d._raceFeat} is no longer open to this character. Go back to the Feat step and choose again.`;
    }
    if (step === 'background' && !d.charBackground) return 'Please select a background before continuing.';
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
        const styles = typeof getFightingStyles === 'function' ? getFightingStyles() : [];
        if (styles.length) return 'Please choose a Fighting Style for your class.';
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
        .filter(([key, limit]) => lists[key]?.length && d._bgCharacteristics[key].length < limit)
        .map(([key, limit]) => `${this.CHARACTERISTIC_LABELS[key]} (${d._bgCharacteristics[key].length}/${limit})`);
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
    if (d._bgCharacteristics?._lists) {
      const sc = d._bgCharacteristics._lists;
      const pick = (items, indices) => indices.map(i => items[i]).filter(Boolean).join('\n');
      if (d._bgCharacteristics.traits.length) d.personalityTraits = pick(sc.traits, d._bgCharacteristics.traits);
      if (d._bgCharacteristics.ideals.length)  d.ideals  = pick(sc.ideals,  d._bgCharacteristics.ideals);
      if (d._bgCharacteristics.bonds.length)   d.bonds   = pick(sc.bonds,   d._bgCharacteristics.bonds);
      if (d._bgCharacteristics.flaws.length)   d.flaws   = pick(sc.flaws,   d._bgCharacteristics.flaws);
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
    const EQUIP_TYPE_NAMES = { weaponMartial: 'Any martial weapon', weaponSimple: 'Any simple weapon', toolArtisan: 'Any artisan tool', setGaming: 'Any gaming set', instrumentMusical: 'Any musical instrument' };

    // Expand a single raw item entry into one or more { name, qty, category } objects
    // Packs get expanded into their contents
    const expandItem = (it, getPackContents) => {
      if (!it) return [];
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
          baseName = EQUIP_TYPE_NAMES[it.equipmentType] || capFirst(it.equipmentType);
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
    }

    // Apply racial spells from race
    const _subraceObj = d.charSubrace ? d._raceInfo?.subraces?.find(sr => sr.name === d.charSubrace) : null;
    const _addSpells = getLineageSpells(d._raceInfo, _subraceObj);
    if (_addSpells.length) {
      const racialSpells = parseRacialSpells(_addSpells, d.charSubrace || '', null, d._racialCantripChoice);
      const racialEntries = [];
      const capName = n => n ? n.replace(/\b\w/g, c => c.toUpperCase()) : n;
      racialSpells.cantrips.forEach(name => { if (name) racialEntries.push({ name: capName(name), level: 0, prepared: true, racial: true }); });
      // At level 1 only cantrips; level 3+ spells are gained later via level-up
      d.charSpells = [...(d.charSpells || []), ...racialEntries];
      if (d._raceInfo.flySpeed) d.flySpeed = d._raceInfo.flySpeed;
      // Store chosen spellcasting ability for racial spells
      if (d._racialSpellAbility) d.racialSpellAbility = d._racialSpellAbility;
      else if (racialSpells.ability) d.racialSpellAbility = racialSpells.ability;
      // Store chosen cantrip index (e.g. Astral Elf)
      if (d._racialCantripChoice != null) d.racialCantripChoice = d._racialCantripChoice;
    }

    // Apply race size choice
    if (d._raceSizeChoice) d.charSize = d._raceSizeChoice;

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
    (d._expertiseChoices || []).forEach(sk => { d['skillExpert_' + sk] = true; });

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

    // Save a snapshot of the just-finished character so the sheet can offer a
    // "Reset to creation state" button. Excludes _meta (recreated by the store)
    // and _creationSnapshot itself to avoid nesting a copy inside the copy.
    {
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
    if (step === 'feat') return !this._raceGivesFeat();
    return false;
  },

  _isSpellcaster() {
    if (!this.draft.charClass) return false;
    const info = getClassInfo(this.draft.charClass);
    if (!info) return false;
    const cls = DndData.classDetails[this.draft.charClass]?.class;
    return cls?.casterProgression || cls?.spellcastingAbility || false;
  },

  _renderProgress() {
    const bar = document.getElementById('wizard-progress');
    if (!bar) return;
    bar.innerHTML = '';
    let shown = 0;
    const lastShown = this.steps.length - 1;
    this.steps.forEach((s, i) => {
      if (s === 'feat' && !this._raceGivesFeat()) return;
      shown++;
      const step = document.createElement('div');
      const isOptionsLocked = this.steps[i] === 'options' && !(typeof is2014Enabled === 'function' && is2014Enabled());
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
    const rows = info.subraces.map(sr => {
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
          Cantrip: esc(s.spells.cantripChoices ? s.spells.cantripChoices.map(spellDisplayName).join(' or ') : names(s.spells.cantrips)),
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
      const word = Math.min(14, Math.max(...all.flatMap(t => t.split(/s+/)).map(w => w.length)));
      return `minmax(calc(${word}ch + 12px), ${share}fr)`;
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
        <input type="text" id="wiz-race-search" list="race-list" class="wiz-search" placeholder="Search races..." value="${d.charRace || ''}" autocomplete="off">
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
      const flySpeed = (typeof sr?.speed === 'object' && sr.speed?.fly) ? sr.speed.fly : info.flySpeed;
      const swimSpeed = (typeof sr?.speed === 'object' && sr.speed?.swim) ? sr.speed.swim : info.swimSpeed;
      const resist = (sr?.resist?.length ? sr.resist : info.resist) || [];
      const additionalSpells = getLineageSpells(info, subraceInfo);
      const racialSpells = typeof parseRacialSpells === 'function'
        ? parseRacialSpells(additionalSpells, subraceName, subraceInfo?.entries, d._racialCantripChoice) : { cantrips: [], level3: [], level5: [], ability: null, abilityChoices: null, cantripChoices: null };
      const hasSpells = racialSpells.cantrips.length || racialSpells.level3.length || racialSpells.level5.length;
      const abilityNames = { int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma', str: 'Strength', dex: 'Dexterity', con: 'Constitution' };
      const abilityPickerHtml = racialSpells.abilityChoices ? `
        <div class="wiz-stat-row" style="margin-top:8px">
          <strong>Spellcasting Ability for Racial Spells:</strong>
          <div style="display:flex;gap:8px;margin-top:4px;flex-wrap:wrap">
            ${racialSpells.abilityChoices.map(ab => `
              <label class="lu-asi-choice${d._racialSpellAbility === ab ? ' selected' : ''}" style="flex:none;padding:4px 12px;font-size:0.82rem">
                <input type="radio" name="wiz-racial-ab" value="${ab}" ${d._racialSpellAbility === ab ? 'checked' : ''}>
                ${abilityNames[ab] || ab.toUpperCase()}
              </label>`).join('')}
          </div>
        </div>` : (racialSpells.ability ? `<div class="wiz-stat-row" style="margin-top:4px;font-size:0.82rem"><strong>Spellcasting Ability:</strong> ${abilityNames[racialSpells.ability] || racialSpells.ability.toUpperCase()}</div>` : '');
      const capSpell = n => (n ? spellDisplayName(n) : n);
      // Hide racial spells until the player has picked a lineage
      const lineageChosen = !info.subraces.length || !!subraceInfo;
      // Cantrip choice picker (e.g. Astral Elf: choose one of Dancing Lights / Light / Sacred Flame)
      const cantripChoiceHtml = racialSpells.cantripChoices ? `
        <div style="margin-top:6px">
          <strong>Choose a Cantrip:</strong>
          <div style="display:flex;gap:8px;margin-top:4px;flex-wrap:wrap">
            ${racialSpells.cantripChoices.map((name, i) => `
              <label class="lu-asi-choice${d._racialCantripChoice === i ? ' selected' : ''}" style="flex:none;padding:4px 12px;font-size:0.82rem">
                <input type="radio" name="wiz-racial-cantrip" value="${i}" ${d._racialCantripChoice === i ? 'checked' : ''}>
                ${capSpell(name)}
              </label>`).join('')}
          </div>
        </div>` : '';
      const spellChoiceHtml = lineageChosen && (racialSpells.cantripChoices || racialSpells.abilityChoices) ? `
        ${racialSpells.cantripChoices ? `<div class="wiz-stat-row" style="margin-top:6px"><strong>Racial Spells:</strong> ${cantripChoiceHtml}</div>` : ''}
        ${abilityPickerHtml}` : '';
      // Size picker (when race can be Small or Medium)
      const hasSizeChoice = (info.sizes?.length || 0) > 1;
      const sizePickerHtml = hasSizeChoice ? `
        <div class="wiz-stat-row" style="margin-top:4px">
          <strong>Size:</strong> <em>Choose one:</em>
          <div style="display:flex;gap:8px;margin-top:4px;flex-wrap:wrap">
            ${info.sizes.map(s => `
              <label class="lu-asi-choice${d._raceSizeChoice === s ? ' selected' : ''}" style="flex:none;padding:4px 12px;font-size:0.82rem">
                <input type="radio" name="wiz-race-size" value="${s}" ${d._raceSizeChoice === s ? 'checked' : ''}> ${s}
              </label>`).join('')}
          </div>
        </div>` : '';

      // Ability increases the player chooses (Half-Elf, Variant Human, Monsters of the Multiverse)
      const _abilityModes = lineageChosen ? getRaceAbilityModes(d.charRace, subraceName) : [];
      const _abilityMode = _abilityModes[d._raceAbilityMode || 0];
      const abilityChoiceHtml = _abilityMode ? `
        <div class="wiz-stat-row" style="margin-top:6px">
          <strong>Choose Ability Increases:</strong>
          ${_abilityModes.length > 1 ? `<div style="display:flex;gap:8px;margin-top:4px;flex-wrap:wrap">${_abilityModes.map((m, i) => `
            <label class="lu-asi-choice${(d._raceAbilityMode || 0) === i ? ' selected' : ''}" style="flex:none;padding:4px 12px;font-size:0.82rem">
              <input type="radio" name="wiz-race-ab-mode" value="${i}" ${(d._raceAbilityMode || 0) === i ? 'checked' : ''}> ${m.label}
            </label>`).join('')}</div>` : ''}
          <div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap">${_abilityMode.slots.map((slot, i) => `
            <label style="font-size:0.82rem">+${slot.amount}
              <select class="wiz-race-ab-pick" data-slot="${i}">
                <option value="">Choose</option>
                ${slot.from.map(ab => `<option value="${ab}"${(d._raceAbilityPicks || [])[i] === ab ? ' selected' : ''}>${abilityNames[ab] || ab}</option>`).join('')}
              </select>
            </label>`).join('')}</div>
        </div>` : '';

      // Skill proficiency picker (e.g. Changeling Instincts — choose 2 from a list)
      const _raceSkillPick = lineageChosen ? this._raceSkillChoice() : null;
      const _skillChooseEntry = _raceSkillPick ? { choose: _raceSkillPick } : null;
      const SKILL_NAMES = { acrobatics:'Acrobatics', animalHandling:'Animal Handling', arcana:'Arcana', athletics:'Athletics', deception:'Deception', history:'History', insight:'Insight', intimidation:'Intimidation', investigation:'Investigation', medicine:'Medicine', nature:'Nature', perception:'Perception', performance:'Performance', persuasion:'Persuasion', religion:'Religion', sleightOfHand:'Sleight of Hand', stealth:'Stealth', survival:'Survival' };
      const skillPickerHtml = _skillChooseEntry ? (() => {
        const count = _skillChooseEntry.choose.count || 1;
        const from = _skillChooseEntry.choose.from || [];
        const chosen = d._raceSkillChoices || [];
        return `
        <div class="wiz-stat-row" style="margin-top:6px">
          <strong>Skill Proficiencies:</strong> Choose ${count}
          <div style="display:flex;gap:8px;margin-top:4px;flex-wrap:wrap">
            ${from.map(sk => {
              const label = SKILL_NAMES[sk] || sk.charAt(0).toUpperCase() + sk.slice(1);
              const sel = chosen.includes(sk);
              return `<label class="lu-asi-choice${sel ? ' selected' : ''}" style="flex:none;padding:4px 12px;font-size:0.82rem">
                <input type="checkbox" name="wiz-race-skill" value="${sk}" ${sel ? 'checked' : ''}> ${label}
              </label>`;
            }).join('')}
          </div>
          <div style="font-size:0.78rem;color:var(--ink-faint);margin-top:4px">${chosen.length}/${count} chosen</div>
        </div>`;
      })() : '';

      // Tool proficiencies the race leaves to the player (Dwarf, Githyanki, ...)
      const _raceToolSlots = lineageChosen ? getToolSlots(this._raceToolProf(), { includeSingleKinds: true }) : [];
      const _mixedCount = lineageChosen ? this._raceMixedCount() : 0;
      const _attr = s => String(s).replace(/"/g, '&quot;');
      const raceMixedHtml = Array.from({ length: _mixedCount }, (_, i) => {
        const current = (d._raceMixedChoices || [])[i];
        const option = (value, label) => `<option value="${_attr(value)}"${current === value ? ' selected' : ''}>${label}</option>`;
        return `
        <div class="wiz-stat-row" style="margin-top:6px">
          <strong>Skill or Tool${_mixedCount > 1 ? ` ${i + 1}` : ''}:</strong>
          <select class="wiz-select wiz-race-mixed-pick" data-slot="${i}">
            <option value="">Choose a skill or tool</option>
            <optgroup label="Skills">${ALL_SKILL_KEYS.map(sk => _normalizeSkillKey(sk)).map(sk => option('skill:' + sk, _skillLabel(sk))).join('')}</optgroup>
            ${getToolSlots({ any: 1 })[0].options.map(g => `<optgroup label="${_attr(g.group)}">${g.names.map(n => option('tool:' + n, n)).join('')}</optgroup>`).join('')}
          </select>
        </div>`;
      }).join('');
      const raceToolHtml = _raceToolSlots.map((slot, i) => `
        <div class="wiz-stat-row" style="margin-top:6px">
          <strong>Tool Proficiency${_raceToolSlots.length > 1 ? ` ${i + 1}` : ''}:</strong>
          <select class="wiz-select wiz-tool-select wiz-race-tool-pick" data-slot="${i}">
            <option value="">Choose a tool</option>
            ${slot.options.map(g => `<optgroup label="${g.group.replace(/"/g, '&quot;')}">${g.names.map(n => `<option value="${n.replace(/"/g, '&quot;')}"${(d._raceToolChoices || [])[i] === n ? ' selected' : ''}>${n}</option>`).join('')}</optgroup>`).join('')}
          </select>
        </div>`).join('');

      preview.innerHTML = `
${this._raceBoardHtml(info, subraceInfo, lineageChosen ? racialSpells : null, [
          abilityChoiceHtml, raceToolHtml, raceMixedHtml, sizePickerHtml, skillPickerHtml, spellChoiceHtml,
        ].join(''))}`;
      // Anything already held, by this list or another, is shown but closed.
      const refreshMixedPicks = () => {
        const skills = this._raceSkillKeys();
        const tools = this._heldToolNames();
        preview.querySelectorAll('.wiz-race-mixed-pick').forEach(sel => {
          [...sel.options].forEach(option => {
            if (!option.value) return;
            const name = option.value.slice(option.value.indexOf(':') + 1);
            const held = option.value.startsWith('skill:') ? skills.has(name) : tools.has(name.toLowerCase());
            const taken = held && option.value !== sel.value;
            option.dataset.base = option.dataset.base || option.textContent;
            option.textContent = taken ? `${option.dataset.base} (already proficient)` : option.dataset.base;
            option.disabled = taken;
          });
        });
      };
      preview.querySelectorAll('.wiz-race-mixed-pick').forEach(sel => {
        sel.addEventListener('change', () => {
          d._raceMixedChoices = d._raceMixedChoices || [];
          d._raceMixedChoices[parseInt(sel.dataset.slot)] = sel.value;
          refreshMixedPicks();
          this._refreshToolSelects();
        });
      });
      refreshMixedPicks();
      preview.querySelectorAll('.wiz-race-tool-pick').forEach(sel => {
        sel.addEventListener('change', () => {
          d._raceToolChoices = d._raceToolChoices || [];
          d._raceToolChoices[parseInt(sel.dataset.slot)] = sel.value;
          this._refreshToolSelects();
        });
      });
      this._refreshToolSelects();
      // Bind chosen ability increases
      preview.querySelectorAll('input[name="wiz-race-ab-mode"]').forEach(radio => {
        radio.addEventListener('change', () => {
          d._raceAbilityMode = parseInt(radio.value);
          d._raceAbilityPicks = [];
          showPreview(d.charRace);
        });
      });
      preview.querySelectorAll('.wiz-race-ab-pick').forEach(sel => {
        sel.addEventListener('change', () => {
          d._raceAbilityPicks = d._raceAbilityPicks || [];
          d._raceAbilityPicks[parseInt(sel.dataset.slot)] = sel.value;
        });
      });
      // Bind racial spellcasting ability picker
      preview.querySelectorAll('input[name="wiz-racial-ab"]').forEach(radio => {
        radio.addEventListener('change', () => {
          d._racialSpellAbility = radio.value;
          preview.querySelectorAll('input[name="wiz-racial-ab"]').forEach(r => r.closest('label.lu-asi-choice').classList.remove('selected'));
          radio.closest('label.lu-asi-choice').classList.add('selected');
        });
      });
      // Bind racial cantrip choice picker (e.g. Astral Elf)
      preview.querySelectorAll('input[name="wiz-racial-cantrip"]').forEach(radio => {
        radio.addEventListener('change', () => {
          d._racialCantripChoice = parseInt(radio.value);
          preview.querySelectorAll('input[name="wiz-racial-cantrip"]').forEach(r => r.closest('label.lu-asi-choice').classList.remove('selected'));
          radio.closest('label.lu-asi-choice').classList.add('selected');
        });
      });
      // Bind size choice picker
      preview.querySelectorAll('input[name="wiz-race-size"]').forEach(radio => {
        radio.addEventListener('change', () => {
          d._raceSizeChoice = radio.value;
          preview.querySelectorAll('input[name="wiz-race-size"]').forEach(r => r.closest('label.lu-asi-choice').classList.remove('selected'));
          radio.closest('label.lu-asi-choice').classList.add('selected');
        });
      });
      // Bind race skill proficiency pickers
      if (_skillChooseEntry) {
        const count = _skillChooseEntry.choose.count || 1;
        preview.querySelectorAll('input[name="wiz-race-skill"]').forEach(cb => {
          cb.addEventListener('change', () => {
            const chosen = Array.from(preview.querySelectorAll('input[name="wiz-race-skill"]:checked')).map(c => c.value);
            if (cb.checked && chosen.length > count) { cb.checked = false; return; }
            d._raceSkillChoices = Array.from(preview.querySelectorAll('input[name="wiz-race-skill"]:checked')).map(c => c.value);
            preview.querySelectorAll('input[name="wiz-race-skill"]').forEach(c => {
              c.closest('label.lu-asi-choice').classList.toggle('selected', c.checked);
            });
            const countEl = preview.querySelector('input[name="wiz-race-skill"]')?.closest('.wiz-stat-row')?.querySelector('div[style*="ink-faint"]');
            if (countEl) countEl.textContent = `${d._raceSkillChoices.length}/${count} chosen`;
          });
        });
      }
    };

    const showPreview = (name, subraceOverride) => {
      const info = getRaceInfo(name);
      if (!info) {
        preview.innerHTML = '<div class="wiz-hint">Select a race to see details</div>';
        d.charRace = null; d._raceInfo = null; d.charSubrace = null;
        return;
      }
      if (d.charRace !== name) { d._raceAbilityMode = 0; d._raceAbilityPicks = []; d._raceToolChoices = []; d._raceSkillChoices = []; d._raceMixedChoices = []; d._raceFeat = null; d._raceFeatChoices = {}; }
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
          if (d.charSubrace !== row.dataset.lineage) { d._raceAbilityMode = 0; d._raceAbilityPicks = []; d._raceToolChoices = []; d._raceSkillChoices = []; d._raceMixedChoices = []; d._raceFeat = null; d._raceFeatChoices = {}; }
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

    input.addEventListener('change', () => { d.charSubrace = null; d._racialCantripChoice = undefined; d._racialSpellAbility = undefined; showPreview(input.value); });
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
        <input type="text" id="wiz-bg-search" list="bg-list-wizard" class="wiz-search" placeholder="Search background..." value="${d.charBackground || ''}" autocomplete="off">
        <div id="wiz-bg-variants"></div>
        <div id="wiz-bg-preview" class="wiz-preview"></div>
        <div id="wiz-bg-choices"></div>
        <div id="wiz-bg-instrument-picker"></div>
        <div id="wiz-bg-gamingset-picker"></div>
        <div id="wiz-bg-equip" class="wiz-bg-equip"></div>
        <div id="wiz-bg-gear-tool"></div>
        <div id="wiz-bg-lang" class="wiz-bg-equip"></div>
        <div id="wiz-bg-characteristics"></div>
      </div>`;
    const input = document.getElementById('wiz-bg-search');
    const preview = document.getElementById('wiz-bg-preview');
    const equipDiv = document.getElementById('wiz-bg-equip');
    const langDiv = document.getElementById('wiz-bg-lang');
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
        const typeNames = { weaponMartial: 'any martial weapon', weaponSimple: 'any simple weapon', toolArtisan: 'any artisan tool', instrumentMusical: 'Musical Instrument (same as above)', setGaming: 'Gaming Set (same as above)' };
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

      let html = `<div class="lu-section" style="margin-top:12px"><div class="lu-section-title">Languages</div>`;
      html += `<div style="font-size:0.85rem;margin-bottom:6px">Granted by your race and background: <strong>${fixed.join(', ')}</strong>.`;
      if (chooseCount > 0) html += ` Choose ${chooseCount} additional language${chooseCount > 1 ? 's' : ''} (${prevChosen.length}/${chooseCount} chosen):`;
      html += `</div>`;
      if (chooseCount > 0) {
        html += `<div style="display:flex;flex-wrap:wrap;gap:6px">`;
        STANDARD_LANGUAGES.filter(l => !fixed.includes(l)).forEach(lang => {
          const isChosen = prevChosen.includes(lang);
          const disabled = !isChosen && prevChosen.length >= chooseCount;
          html += `<label class="lu-asi-choice${isChosen ? ' selected' : ''}${disabled ? ' disabled' : ''}" style="flex:none;padding:4px 10px;font-size:0.82rem;${disabled ? 'opacity:0.4;cursor:not-allowed' : ''}">
            <input type="checkbox" name="bg-lang" value="${lang}" ${isChosen ? 'checked' : ''} ${disabled ? 'disabled' : ''}>
            ${lang}
          </label>`;
        });
        html += `</div>`;
      }
      html += `</div>`;
      langDiv.innerHTML = html;

      langDiv.querySelectorAll('input[name="bg-lang"]').forEach(cb => {
        cb.addEventListener('change', () => {
          if (cb.checked) {
            const currentChosen = d._bgLanguages.filter(l => !fixed.includes(l));
            if (currentChosen.length < chooseCount) d._bgLanguages.push(cb.value);
            else cb.checked = false;
          } else {
            d._bgLanguages = d._bgLanguages.filter(l => l !== cb.value);
          }
          renderLangPicker();
        });
      });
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

    const renderBackgroundChoices = info => {
      const host = document.getElementById('wiz-bg-choices');
      const { skills, tools } = getBackgroundChoices(info);
      // Skills this background names that the race gives too. The PHB lets the player
      // take a different skill instead.
      const raceKeys = this._raceSkillKeys();
      const overlaps = Object.keys(info.skillProf).filter(k => k !== 'choose' && k !== 'any')
        .map(_normalizeSkillKey).filter(key => raceKeys.has(key));
      d._skillReplacements = Object.fromEntries(Object.entries(d._skillReplacements || {})
        .filter(([from, to]) => overlaps.includes(from) && !raceKeys.has(to)));
      applyBackgroundSkills(info);
      if (!skills && !tools.length && !overlaps.length) { host.innerHTML = ''; return; }
      const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      // Everything held already, apart from a control's own value.
      const heldSkills = () => new Set([
        ...raceKeys,
        ...Object.keys(info.skillProf).filter(k => k !== 'choose' && k !== 'any').map(_normalizeSkillKey),
        ...(d._bgSkillChoices || []),
        ...Object.values(d._skillReplacements || {}).filter(Boolean),
      ]);
      const chosenSkills = d._bgSkillChoices || [];
      const skillsHtml = skills ? `
        <div class="lu-section" style="margin-top:12px">
          <div class="lu-section-title">Choose ${skills.count} Skill Proficienc${skills.count === 1 ? 'y' : 'ies'} <span class="wiz-char-count" id="wiz-bg-skill-count">${chosenSkills.length}/${skills.count}</span></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">${skills.from.map(sk => {
            const key = _normalizeSkillKey(sk) || sk;
            const on = chosenSkills.includes(key);
            return `<label class="lu-asi-choice${on ? ' selected' : ''}" style="flex:none;padding:4px 12px;font-size:0.82rem">
              <input type="checkbox" class="wiz-bg-skill-pick" value="${esc(key)}" ${on ? 'checked' : ''}> <span class="wiz-skill-name">${esc(_skillLabel(key))}</span></label>`;
          }).join('')}</div>
        </div>` : '';
      const toolsHtml = tools.map((slot, i) => `
        <div class="lu-section" style="margin-top:12px">
          <div class="lu-section-title">Tool Proficiency${tools.length > 1 ? ` ${i + 1}` : ''}</div>
          <select class="wiz-select wiz-tool-select wiz-bg-tool-pick" data-slot="${i}">
            <option value="">Choose a tool</option>
            ${slot.options.map(group => (group.names.length > 1
              ? `<optgroup label="${esc(group.group)}">${group.names.map(n => `<option value="${esc(n)}"${(d._bgToolChoices || [])[i] === n ? ' selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>`
              : group.names.map(n => `<option value="${esc(n)}"${(d._bgToolChoices || [])[i] === n ? ' selected' : ''}>${esc(n)}</option>`).join(''))).join('')}
          </select>
        </div>`).join('');
      const overlapHtml = overlaps.map(key => `
        <div class="lu-section" style="margin-top:12px">
          <div class="lu-section-title">Same Skill Twice: ${esc(_skillLabel(key))}</div>
          <div class="wiz-char-note">Your race and your background both give you this. You can take a different skill instead.</div>
          <select class="wiz-select wiz-skill-replacement" data-skill="${esc(key)}">
            <option value="">Keep it as it is</option>
            ${ALL_SKILL_KEYS.map(sk => _normalizeSkillKey(sk)).map(sk => `<option value="${esc(sk)}"${(d._skillReplacements || {})[key] === sk ? ' selected' : ''}>${esc(_skillLabel(sk))}</option>`).join('')}
          </select>
        </div>`).join('');
      host.innerHTML = skillsHtml + toolsHtml + overlapHtml;

      const refreshReplacements = () => {
        const held = heldSkills();
        host.querySelectorAll('.wiz-skill-replacement option').forEach(option => {
          if (!option.value) return;
          const taken = held.has(option.value) && option.value !== option.parentElement.value;
          option.dataset.base = option.dataset.base || option.textContent;
          option.textContent = taken ? `${option.dataset.base} (already proficient)` : option.dataset.base;
          option.disabled = taken;
        });
      };
      host.querySelectorAll('.wiz-skill-replacement').forEach(sel => {
        sel.addEventListener('change', () => {
          d._skillReplacements = { ...(d._skillReplacements || {}), [sel.dataset.skill]: sel.value };
          applyBackgroundSkills(info);
          refreshReplacements();
          if (skills) refreshSkills();
        });
      });

      const refreshSkills = () => {
        const chosen = d._bgSkillChoices || [];
        const held = heldSkills();
        const count = document.getElementById('wiz-bg-skill-count');
        if (count) count.textContent = `${chosen.length}/${skills.count}`;
        host.querySelectorAll('.wiz-bg-skill-pick').forEach(box => {
          const on = chosen.includes(box.value);
          const alreadyHeld = !on && held.has(box.value);
          box.checked = on;
          box.disabled = alreadyHeld || (!on && chosen.length >= skills.count);
          const label = box.closest('label');
          const nameEl = label.querySelector('.wiz-skill-name');
          if (nameEl) nameEl.textContent = _skillLabel(box.value) + (alreadyHeld ? ' (already proficient)' : '');
          label.classList.toggle('selected', on);
          label.classList.toggle('is-full', box.disabled);
        });
      };
      host.querySelectorAll('.wiz-bg-skill-pick').forEach(box => {
        box.addEventListener('change', () => {
          const chosen = (d._bgSkillChoices || []).filter(k => k !== box.value);
          if (box.checked && chosen.length < skills.count) chosen.push(box.value);
          d._bgSkillChoices = chosen;
          applyBackgroundSkills(info);
          refreshSkills();
          refreshReplacements();
        });
      });
      host.querySelectorAll('.wiz-bg-tool-pick').forEach(sel => {
        sel.addEventListener('change', () => {
          d._bgToolChoices = d._bgToolChoices || [];
          d._bgToolChoices[parseInt(sel.dataset.slot)] = sel.value;
          // Starting equipment can include "one of your choice" of these.
          if (INSTRUMENT_NAMES.includes(sel.value)) d._bgInstrumentChoice = sel.value;
          if (GAMING_SET_NAMES.includes(sel.value)) d._bgGamingSetChoice = sel.value;
          if (d._bgInfo) renderEquipPicker(d._bgInfo);
          renderGearTool();
          this._refreshToolSelects();
        });
      });
      if (skills) refreshSkills();
      refreshReplacements();
      this._refreshToolSelects();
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
        document.getElementById('wiz-bg-choices').innerHTML = '';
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
      // Check if background grants an instrument or gaming set choice
      const bgNeedsInstrument = Object.keys(info.toolProf).some(k => /anyMusicalInstrument/i.test(k));
      const bgNeedsGamingSet = Object.keys(info.toolProf).some(k => /anyGamingSet/i.test(k) || k.toLowerCase() === 'gaming set');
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
      const GLOSSARY_FOR_ROW = [[/skill/i, 'skills'], [/tool/i, 'tools'], [/language/i, 'languages'], [/equipment/i, 'equipment']];
      const rowTip = label => DetailBoard.tip(GLOSSARY_FOR_ROW.find(([re]) => re.test(label))?.[1]);
      const bgTraits = isCustomBg
        ? [{ name: '', wide: true, html: `<p>Choose any two skill proficiencies, any two tool proficiencies or languages, and any feature from another background. Your ability score increases come from your race.</p>
           <p>For equipment, select any standard background below to use its starting equipment package.</p>` }]
        // The picker below already lists the suggested characteristics.
        : DetailBoard.traitsFrom((info.descriptionEntries || []).filter(e => !/^Suggested Characteristics$/i.test(e?.name || '')));
      // Text before the first named entry introduces the background.
      const bgIntro = bgTraits[0] && !bgTraits[0].name && !isCustomBg ? bgTraits.shift().html : '';

      preview.innerHTML = DetailBoard.html({
        name: info.name,
        src: info.src,
        intro: bgIntro,
        tiles: info.summaryRows.map(row => ({ label: row.label, value: row.text, wide: row.text.length > 42, tip: rowTip(row.label) })),
        traits: bgTraits,
      });
      renderBackgroundChoices(info);

      // Instrument proficiency picker for backgrounds that grant a musical instrument choice
      const instrPickerDiv = document.getElementById('wiz-bg-instrument-picker');
      if (bgNeedsInstrument && instrPickerDiv) {
        const BG_INSTRUMENTS = ['Bagpipes', 'Bandore', 'Cittern', 'Drum', 'Dulcimer', 'Flute', 'Horn', 'Lute', 'Lyre', 'Pan Flute', 'Shawm', 'Viol', 'Yarting'];
        instrPickerDiv.innerHTML = `
          <div class="lu-section" style="margin-top:12px">
            <div class="lu-section-title">Musical Instrument Proficiency</div>
            <select class="wiz-select wiz-tool-select" id="wiz-bg-instrument">
              <option value="">— Choose an instrument —</option>
              ${BG_INSTRUMENTS.map(n => `<option value="${n}" ${d._bgInstrumentChoice === n ? 'selected' : ''}>${n}</option>`).join('')}
            </select>
          </div>`;
        instrPickerDiv.querySelector('select').addEventListener('change', function () {
          d._bgInstrumentChoice = this.value || null;
          Wizard._refreshToolSelects();
          // Re-render equipment to update instrument name in equipment text
          if (!isCustomBg) renderEquipPicker(info);
        });
      } else if (instrPickerDiv) {
        instrPickerDiv.innerHTML = '';
      }

      // Gaming set proficiency picker for backgrounds that grant a gaming set choice (e.g. Carouser)
      const gamingPickerDiv = document.getElementById('wiz-bg-gamingset-picker');
      if (bgNeedsGamingSet && gamingPickerDiv) {
        const BG_GAMING_SETS = ["Dice Set", "Dragonchess Set", "Playing Card Set", "Three-Dragon Ante Set"];
        gamingPickerDiv.innerHTML = `
          <div class="lu-section" style="margin-top:12px">
            <div class="lu-section-title">Gaming Set Proficiency</div>
            <select class="wiz-select wiz-tool-select" id="wiz-bg-gamingset">
              <option value="">— Choose a gaming set —</option>
              ${BG_GAMING_SETS.map(n => `<option value="${n}" ${d._bgGamingSetChoice === n ? 'selected' : ''}>${n}</option>`).join('')}
            </select>
          </div>`;
        gamingPickerDiv.querySelector('select').addEventListener('change', function () {
          d._bgGamingSetChoice = this.value || null;
          Wizard._refreshToolSelects();
          // Re-render equipment to update gaming set name in equipment text
          if (!isCustomBg) renderEquipPicker(info);
        });
      } else if (gamingPickerDiv) {
        gamingPickerDiv.innerHTML = '';
      }

      if (isCustomBg) {
        renderCustomBgEquipPicker();
      } else {
        renderEquipPicker(info);
      }
      renderLangPicker();
      renderCharacteristicsPicker(info);
    };

    const renderCharacteristicsPicker = (info) => {
      // A Custom Background uses "the suggested characteristics from any background": the one chosen above.
      const isCustom = info?.name === 'Custom Background';
      const source = isCustom && d._customBgEquipSource ? getBackgroundInfo(d._customBgEquipSource) : null;
      const sc = isCustom ? source?.suggestedCharacteristics : info?.suggestedCharacteristics;
      const borrowedFrom = isCustom ? source?.name : sc?.from;
      // Picks carry across variants as long as the lists are the same.
      const stateKey = JSON.stringify([sc?.traits, sc?.ideals, sc?.bonds, sc?.flaws]);
      if (!info) { charDiv.innerHTML = ''; d._bgCharacteristics = null; return; }

      if (!d._bgCharacteristics || d._bgCharacteristics._bg !== stateKey) {
        d._bgCharacteristics = { _bg: stateKey, _lists: sc || null, traits: [], ideals: [], bonds: [], flaws: [] };
      }

      const limits = this.CHARACTERISTIC_LIMITS;
      const sections = Object.keys(limits).map(key => ({
        key, limit: limits[key], label: this.CHARACTERISTIC_LABELS[key], items: sc?.[key] || [],
      }));
      const shown = sections.filter(s => s.items.length);
      const missing = sections.filter(s => !s.items.length).map(s => s.label);
      const notes = [];
      if (isCustom && !source) notes.push('Choose a background above to use its suggested characteristics.');
      else {
        if (borrowedFrom) notes.push(`These come from the ${borrowedFrom} background${isCustom ? '' : ', as this background suggests'}. Reword them on the Chronicle tab to suit your character.`);
        if (missing.length) notes.push(`This background has no list for ${missing.join(', ')}: add yours on the Chronicle tab.`);
      }

      charDiv.innerHTML = `<div class="lu-section" style="margin-top:16px">
        <div class="lu-section-title">Suggested Characteristics <span style="font-size:0.75rem;font-weight:400;color:var(--ink-faint)">(2 personality traits, 1 ideal, 1 bond and 1 flaw, which go on the Chronicle tab)</span></div>
        ${notes.map(n => `<div class="wiz-char-note">${n}</div>`).join('')}
        ${shown.map(sec => `
          <div style="margin-top:10px">
            <div class="wiz-char-heading">${sec.label} <span class="wiz-char-count" data-count="${sec.key}"></span></div>
            <div class="wiz-char-list" data-key="${sec.key}">
              ${sec.items.map((text, i) => {
                const sel = d._bgCharacteristics[sec.key].includes(i);
                return `<label class="lu-asi-choice${sel ? ' selected' : ''}" style="font-size:0.8rem;padding:5px 10px;align-items:flex-start">
                  <input type="checkbox" data-key="${sec.key}" data-idx="${i}" ${sel ? 'checked' : ''} style="margin-top:2px;flex-shrink:0">
                  <span>${text}</span>
                </label>`;
              }).join('')}
            </div>
          </div>`).join('')}
      </div>`;

      // Show the count, and close the rest of a list once it's full.
      const refresh = key => {
        const chosen = d._bgCharacteristics[key];
        const limit = limits[key];
        const countEl = charDiv.querySelector(`[data-count="${key}"]`);
        if (countEl) countEl.textContent = `${chosen.length}/${limit}`;
        charDiv.querySelectorAll(`input[data-key="${key}"]`).forEach(box => {
          const on = chosen.includes(parseInt(box.dataset.idx));
          box.checked = on;
          // With a limit of one, picking another simply replaces it.
          const full = limit > 1 && chosen.length >= limit && !on;
          box.disabled = full;
          const label = box.closest('label');
          label.classList.toggle('selected', on);
          label.classList.toggle('is-full', full);
        });
      };
      charDiv.querySelectorAll('input[type="checkbox"][data-key]').forEach(cb => {
        cb.addEventListener('change', () => {
          const key = cb.dataset.key, idx = parseInt(cb.dataset.idx);
          const limit = limits[key];
          let arr = d._bgCharacteristics[key];
          if (!cb.checked) arr = arr.filter(i => i !== idx);
          else if (limit === 1) arr = [idx];
          else if (arr.length < limit && !arr.includes(idx)) arr = [...arr, idx];
          d._bgCharacteristics[key] = arr;
          refresh(key);
        });
      });
      Object.keys(limits).forEach(refresh);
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
          this._refreshToolSelects();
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
      this._refreshToolSelects();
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
        <input type="text" id="wiz-class-search" list="class-list" class="wiz-search" placeholder="Search class..." value="${d.charClass || ''}" autocomplete="off">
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
      d.speed = d._raceInfo?.speed || 30;

      const saves = info.savingThrows.map(s => s.toUpperCase()).join(', ');
      const sentence = s => s.charAt(0).toUpperCase() + s.slice(1);
      const armor = sentence((info.armorProf || []).map(stripTags).join(', ') || 'None');
      const weapons = sentence((info.weaponProf || []).map(stripTags).join(', ') || 'None');
      const castWith = DndData.classDetails[className]?.class?.spellcastingAbility;
      const ABILITY_NAME = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
      const subclassNames = info.subclasses.length ? [...new Map(info.subclasses.filter(s => { const _ua=typeof isUAEnabled==='function'?isUAEnabled():true; const _s24=typeof is2024Enabled==='function'?is2024Enabled():true; const _s14=typeof is2014Enabled==='function'?is2014Enabled():false; if(s.source==='UA2024') return _ua&&_s24; if(typeof is2024Source==='function'&&is2024Source(s.source)) return _s24; return _s14; }).map(s => [s.name, s])).values()].map(s => s.name).join(', ') : '';
      preview.innerHTML = DetailBoard.html({
        name: info.name,
        src: info.src,
        tiles: [
          { label: 'Hit Die', value: info.hitDie, kind: 'dice', tip: DetailBoard.tip('hitDie') },
          { label: 'Saving Throws', value: saves, tip: DetailBoard.tip('saves') },
          ...(castWith ? [{ label: 'Spellcasting', value: ABILITY_NAME[castWith] || castWith, tip: DetailBoard.tip('spellcasting') }] : []),
          { label: 'Armor', value: armor, wide: armor.length > 42, tip: DetailBoard.tip('armor') },
          { label: 'Weapons', value: weapons, wide: weapons.length > 42, tip: DetailBoard.tip('weapons') },
          ...(subclassNames ? [{ label: 'Subclasses', value: subclassNames, wide: true, tip: DetailBoard.tip('subclasses') }] : []),
        ],
      });

      this._renderSubclassPicker(className, info);

      // Skill choices (rendered below the preview card)
      renderSkillChoices(info, d);
      this._renderToolOverlaps(skillDiv);
    };

    const renderSkillChoices = (info, d) => {
      skillDiv.innerHTML = '';

      // ---- Skill proficiencies ----
      if (info.skillChoices) {
        const from = info.skillChoices.from || [];
        const count = info.skillChoices.count || 2;
        d._classSkillChoices = d._classSkillChoices || [];

        // Skills already granted by the chosen background or race
        const bgSkills = new Set(d._bgSkillKeys || []);
        const raceSkills = this._raceSkillKeys();
        const grantedSkills = new Set([...bgSkills, ...raceSkills]);

        // Remove any class picks that duplicate background/race skills
        d._classSkillChoices = d._classSkillChoices.filter(s => !grantedSkills.has(s));

        const heading = document.createElement('h4');
        heading.className = 'wiz-subtitle';
        heading.textContent = `Choose ${count} Skill Proficiencies`;
        skillDiv.appendChild(heading);

        const grid = document.createElement('div');
        grid.className = 'wiz-checkbox-grid';
        const updateSkillStates = () => {
          const atLimit = d._classSkillChoices.length >= count;
          grid.querySelectorAll('.wiz-checkbox-label').forEach(lbl => {
            const inp = lbl.querySelector('input');
            if (lbl.classList.contains('bg-granted')) return; // always locked
            const isChecked = inp.checked;
            const shouldDisable = atLimit && !isChecked;
            inp.disabled = shouldDisable;
            lbl.classList.toggle('disabled', shouldDisable);
          });
        };

        const _scSkillWarnings = _SUBCLASS_SKILL_WARNINGS[d.charClass] || [];

        from.forEach(sk => {
          const normSk = _normalizeSkillKey(sk);
          const labelText = _skillLabel(normSk);
          const fromBg = bgSkills.has(normSk);
          const fromRace = raceSkills.has(normSk);
          const isGranted = fromBg || fromRace;
          const checked = d._classSkillChoices.includes(normSk);
          const div = document.createElement('label');
          const grantTag = fromBg ? 'background' : 'race';
          const scWarn = _scSkillWarnings.find(w => w.skill === normSk);
          const scWarnBadge = scWarn ? ` <span class="wiz-bg-tag wiz-sc-warn-tag" title="${scWarn.subclass} grants this via ${scWarn.feature} at level ${scWarn.level}">⚠ ${scWarn.subclass}</span>` : '';
          div.className = 'wiz-checkbox-label' + (isGranted ? ' bg-granted disabled' : (checked ? ' selected' : ''));
          div.title = isGranted ? `Already granted by your ${grantTag}` : '';
          div.innerHTML = `<input type="checkbox" value="${normSk}" ${isGranted ? 'disabled' : (checked ? 'checked' : '')}> ${labelText}${isGranted ? ` <span class="wiz-bg-tag">${grantTag}</span>` : ''}${scWarnBadge}`;
          if (!isGranted) {
            div.querySelector('input').addEventListener('change', function () {
              if (this.checked) {
                if (d._classSkillChoices.length >= count) { this.checked = false; return; }
                d._classSkillChoices.push(normSk);
              } else {
                d._classSkillChoices = d._classSkillChoices.filter(s => s !== normSk);
              }
              d['skillProf_' + normSk] = this.checked;
              div.classList.toggle('selected', this.checked);
              updateSkillStates();
              renderExpertise();
            });
          }
          grid.appendChild(div);
        });
        updateSkillStates();
        skillDiv.appendChild(grid);
      }

      // ---- Expertise (Rogue, Bard, etc.) ----
      const renderExpertise = () => {
        const existing = skillDiv.querySelector('.wiz-expertise-section');
        if (existing) existing.remove();
        if (!info.expertiseCount) return;

        d._expertiseChoices = d._expertiseChoices || [];

        // Gather all currently proficient skills (background + class + race picks), normalised to camelCase
        const _spSkills = [];
        (d._raceInfo?.skillProficiencies || []).forEach(sp => {
          Object.keys(sp).forEach(sk => { if (sp[sk] === true) { const k = _normalizeSkillKey(sk); if (k) _spSkills.push(k); } });
        });
        const profSkills = new Set([
          ...Object.keys(d._bgInfo?.skillProf || {}).map(_normalizeSkillKey),
          ...(d._classSkillChoices || []),
          ..._spSkills,
        ]);
        if (profSkills.size === 0) return;

        const count = info.expertiseCount;
        const section = document.createElement('div');
        section.className = 'wiz-expertise-section';

        const heading = document.createElement('h4');
        heading.className = 'wiz-subtitle';
        heading.textContent = `Choose ${count} Skills for Expertise`;
        section.appendChild(heading);

        const note = document.createElement('p');
        note.className = 'wiz-desc';
        note.textContent = 'Expertise doubles your proficiency bonus for these skills.';
        section.appendChild(note);

        const grid = document.createElement('div');
        grid.className = 'wiz-checkbox-grid';

        [...profSkills].sort().forEach(sk => {
          const labelText = _skillLabel(sk);
          const checked = d._expertiseChoices.includes(sk);
          const disabled = !checked && d._expertiseChoices.length >= count;
          const div = document.createElement('label');
          div.className = 'wiz-checkbox-label' + (checked ? ' selected' : '') + (disabled ? ' disabled' : '');
          div.style.opacity = disabled ? '0.45' : '';
          div.innerHTML = `<input type="checkbox" value="${sk}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}> ${labelText.charAt(0).toUpperCase() + labelText.slice(1)}`;
          div.querySelector('input').addEventListener('change', function () {
            if (this.checked) {
              if (d._expertiseChoices.length >= count) { this.checked = false; return; }
              d._expertiseChoices.push(sk);
            } else {
              d._expertiseChoices = d._expertiseChoices.filter(s => s !== sk);
            }
            div.classList.toggle('selected', this.checked);
            renderExpertise();
          });
          grid.appendChild(div);
        });

        section.appendChild(grid);
        skillDiv.appendChild(section);
      };

      renderExpertise();

      // ---- Fighting Style (Fighter, Ranger, Paladin, etc.) ----
      if (info.fightingStyleLevel && info.fightingStyleLevel <= 1) {
        const styles = typeof getFightingStyles === 'function' ? getFightingStyles() : [];
        if (styles.length) {
          const fsSection = document.createElement('div');
          fsSection.className = 'wiz-fighting-style-section';

          const heading = document.createElement('h4');
          heading.className = 'wiz-subtitle';
          heading.textContent = 'Choose a Fighting Style';
          fsSection.appendChild(heading);

          const note = document.createElement('p');
          note.className = 'wiz-desc';
          note.textContent = 'Select one Fighting Style feat granted by your class.';
          fsSection.appendChild(note);

          const grid = document.createElement('div');
          grid.className = 'wiz-checkbox-grid';

          styles.forEach(f => {
            const checked = d._fightingStyle === f.name;
            const div = document.createElement('label');
            div.className = 'wiz-checkbox-label' + (checked ? ' selected' : '');
            div.innerHTML = `<input type="radio" name="wiz-fighting-style" value="${f.name}" ${checked ? 'checked' : ''}> ${f.name} <span class="wiz-source">${f._src}</span>`;
            div.querySelector('input').addEventListener('change', function () {
              d._fightingStyle = this.value;
              grid.querySelectorAll('.wiz-checkbox-label').forEach(l => l.classList.remove('selected'));
              div.classList.add('selected');
              // Show description
              const descEl = fsSection.querySelector('.wiz-fs-desc');
              const info = typeof getFeatInfo === 'function' ? getFeatInfo(this.value) : null;
              if (descEl && info) descEl.innerHTML = `<strong>${info.name}</strong>: ${info.description}`;
              else if (descEl) descEl.innerHTML = '';
            });
            grid.appendChild(div);
          });
          fsSection.appendChild(grid);

          const descEl = document.createElement('div');
          descEl.className = 'wiz-fs-desc wiz-preview-card';
          descEl.style.marginTop = '8px';
          if (d._fightingStyle) {
            const fsInfo = typeof getFeatInfo === 'function' ? getFeatInfo(d._fightingStyle) : null;
            if (fsInfo) descEl.innerHTML = `<strong>${fsInfo.name}</strong>: ${fsInfo.description}`;
          }
          fsSection.appendChild(descEl);

          skillDiv.appendChild(fsSection);
        }
      }

      // ---- Ranger Favored Enemy / Natural Explorer (level 1 choices) ----
      if (d.charClass === 'Ranger') {
        const buildChoice = (title, desc, options, draftKey, customPlaceholder) => {
          const section = document.createElement('div');
          section.className = 'wiz-fighting-style-section';
          const heading = document.createElement('h4');
          heading.className = 'wiz-subtitle';
          heading.textContent = title;
          section.appendChild(heading);
          const note = document.createElement('p');
          note.className = 'wiz-desc';
          note.textContent = desc;
          section.appendChild(note);

          const grid = document.createElement('div');
          grid.className = 'wiz-checkbox-grid';
          const stored = d[draftKey] || null;
          const isCustom = stored != null && !options.includes(stored);

          const customInput = document.createElement('input');
          customInput.type = 'text';
          customInput.className = 'wiz-search wiz-search-sm wiz-custom-input';
          customInput.placeholder = customPlaceholder;
          customInput.value = isCustom ? stored : '';
          customInput.style.marginTop = '8px';
          customInput.style.display = isCustom ? 'block' : 'none';

          const radioName = 'wiz-' + draftKey;
          const opts = [...options, '__custom__'];
          opts.forEach(o => {
            const isCustomOpt = o === '__custom__';
            const checked = isCustomOpt ? isCustom : stored === o;
            const label = document.createElement('label');
            label.className = 'wiz-checkbox-label' + (checked ? ' selected' : '');
            label.innerHTML = `<input type="radio" name="${radioName}" value="${o}" ${checked ? 'checked' : ''}> ${isCustomOpt ? 'Custom…' : o}`;
            label.querySelector('input').addEventListener('change', function () {
              grid.querySelectorAll('.wiz-checkbox-label').forEach(l => l.classList.remove('selected'));
              label.classList.add('selected');
              if (isCustomOpt) {
                customInput.style.display = 'block';
                customInput.focus();
                d[draftKey] = customInput.value.trim() || null;
              } else {
                customInput.style.display = 'none';
                d[draftKey] = this.value;
              }
            });
            grid.appendChild(label);
          });
          customInput.addEventListener('input', () => { d[draftKey] = customInput.value.trim() || null; });

          section.appendChild(grid);
          section.appendChild(customInput);
          skillDiv.appendChild(section);
        };

        if (typeof FAVORED_ENEMY_TYPES !== 'undefined') {
          buildChoice('Choose a Favored Enemy',
            'You also learn a language spoken by your favored enemies, if they speak one.',
            FAVORED_ENEMY_TYPES, '_favoredEnemy', 'Enter a custom favored enemy');
        }
        if (typeof FAVORED_TERRAINS !== 'undefined') {
          buildChoice('Choose a Favored Terrain (Natural Explorer)',
            'You are adept at traveling and surviving in this type of natural environment.',
            FAVORED_TERRAINS, '_favoredTerrain', 'Enter a custom favored terrain');
        }
      }


      // ---- Tool Proficiency Choices (Monk, Bard, etc.) ----
      if (info.toolProfChoices?.length) {
        d._classToolChoices = d._classToolChoices || [];
        d._classToolCategories = d._classToolCategories || [];

        const ARTISAN_TOOLS = ["Alchemist's Supplies", "Brewer's Supplies", "Calligrapher's Supplies", "Carpenter's Tools", "Cartographer's Tools", "Cobbler's Tools", "Cook's Utensils", "Glassblower's Tools", "Jeweler's Tools", "Leatherworker's Tools", "Mason's Tools", "Painter's Supplies", "Potter's Tools", "Smith's Tools", "Tinker's Tools", "Weaver's Tools", "Woodcarver's Tools"];
        const ALL_INSTRUMENTS = ['Bagpipes', 'Bandore', 'Cittern', 'Drum', 'Dulcimer', 'Flute', 'Horn', 'Lute', 'Lyre', 'Pan Flute', 'Shawm', 'Viol', 'Yarting'];
        // Exclude instrument already granted by the background
        const bgInstrument = d._bgInstrumentChoice || null;
        const INSTRUMENTS = bgInstrument ? ALL_INSTRUMENTS.filter(n => n !== bgInstrument) : ALL_INSTRUMENTS;

        const toolSection = document.createElement('div');
        toolSection.className = 'wiz-tool-prof-section';

        // Build flat list of picks
        const allPicks = [];
        let pickIdx = 0;
        info.toolProfChoices.forEach(group => {
          for (let i = 0; i < group.count; i++) {
            allPicks.push({ idx: pickIdx++, type: group.type });
          }
        });

        const totalPicks = allPicks.length;
        const heading = document.createElement('h4');
        heading.className = 'wiz-subtitle';
        heading.textContent = totalPicks === 1 ? 'Choose a Tool Proficiency' : `Choose ${totalPicks} Tool Proficiencies`;
        toolSection.appendChild(heading);
        if (bgInstrument) {
          const bgNote = document.createElement('div');
          bgNote.style.cssText = 'font-size:0.82rem;color:var(--ink-faint);margin-bottom:8px';
          bgNote.textContent = `Already proficient with ${bgInstrument} from your background.`;
          toolSection.appendChild(bgNote);
        }

        allPicks.forEach(pick => {
          const pickWrap = document.createElement('div');
          pickWrap.style.cssText = 'margin-bottom:12px';

          if (totalPicks > 1) {
            const lbl = document.createElement('div');
            lbl.style.cssText = 'font-size:0.82rem;color:var(--ink-faint);margin-bottom:6px';
            lbl.textContent = `Pick ${pick.idx + 1}`;
            pickWrap.appendChild(lbl);
          }

          const savedCategory = d._classToolCategories[pick.idx];

          // For artisanOrInstrument: show two toggle buttons
          if (pick.type === 'artisanOrInstrument') {
            const btnRow = document.createElement('div');
            btnRow.style.cssText = 'display:flex;gap:8px;margin-bottom:8px';

            const btnArtisan = document.createElement('button');
            btnArtisan.className = 'bg-asi-card' + (savedCategory === 'artisan' ? ' two' : '');
            btnArtisan.textContent = "Artisan's Tools";

            const btnInstrument = document.createElement('button');
            btnInstrument.className = 'bg-asi-card' + (savedCategory === 'instrument' ? ' two' : '');
            btnInstrument.textContent = 'Musical Instrument';

            btnRow.appendChild(btnArtisan);
            btnRow.appendChild(btnInstrument);
            pickWrap.appendChild(btnRow);

            const dropWrap = document.createElement('div');
            const renderDrop = (category) => {
              const allItems = category === 'artisan' ? ARTISAN_TOOLS : INSTRUMENTS;
              // Filter out items already chosen in other pick slots (prevent duplicates)
              const otherChosen = d._classToolChoices.filter((v, i) => i !== pick.idx && v && d._classToolCategories[i] === category);
              const items = allItems.filter(n => !otherChosen.includes(n));
              const cur = d._classToolChoices[pick.idx];
              dropWrap.innerHTML = `<select class="wiz-select wiz-tool-select">
                <option value="">— Choose a ${category === 'artisan' ? "tool" : "instrument"} —</option>
                ${items.map(n => `<option value="${n}" ${cur === n ? 'selected' : ''}>${n}</option>`).join('')}
              </select>`;
              Wizard._refreshToolSelects();
              dropWrap.querySelector('select').addEventListener('change', function () {
                d._classToolChoices[pick.idx] = this.value || null;
                Wizard._refreshToolSelects();
                // Re-render all other dropdowns to update available options
                toolSection.querySelectorAll('.wiz-tool-drop-wrap').forEach((w, i) => {
                  if (i !== pick.idx && w._renderDrop && d._classToolCategories[i]) w._renderDrop(d._classToolCategories[i]);
                });
              });
            };
            dropWrap.className = 'wiz-tool-drop-wrap';
            dropWrap._renderDrop = renderDrop;

            if (savedCategory) { renderDrop(savedCategory); Wizard._refreshToolSelects(); }
            pickWrap.appendChild(dropWrap);

            btnArtisan.addEventListener('click', () => {
              d._classToolCategories[pick.idx] = 'artisan';
              d._classToolChoices[pick.idx] = null;
              btnArtisan.classList.add('two');
              btnInstrument.classList.remove('two');
              renderDrop('artisan');
            });
            btnInstrument.addEventListener('click', () => {
              d._classToolCategories[pick.idx] = 'instrument';
              d._classToolChoices[pick.idx] = null;
              btnInstrument.classList.add('two');
              btnArtisan.classList.remove('two');
              renderDrop('instrument');
            });

          } else {
            // Single category — just a dropdown
            const allItems = pick.type === 'artisan' ? ARTISAN_TOOLS
                        : pick.type === 'list'    ? (pick.from || [])
                        :                          INSTRUMENTS;
            const label = pick.type === 'artisan' ? 'tool'
                        : pick.type === 'list'    ? 'tool'
                        :                          'instrument';
            const singleDropWrap = document.createElement('div');
            singleDropWrap.className = 'wiz-tool-drop-wrap';
            const renderSingleDrop = () => {
              const otherChosen = d._classToolChoices.filter((v, i) => i !== pick.idx && v && d._classToolCategories[i] === pick.type);
              const items = allItems.filter(n => !otherChosen.includes(n));
              const cur = d._classToolChoices[pick.idx];
              singleDropWrap.innerHTML = `<select class="wiz-select wiz-tool-select">
                <option value="">— Choose a ${label} —</option>
                ${items.map(n => `<option value="${n}" ${cur === n ? 'selected' : ''}>${n}</option>`).join('')}
              </select>`;
              Wizard._refreshToolSelects();
              singleDropWrap.querySelector('select').addEventListener('change', function () {
                d._classToolChoices[pick.idx] = this.value || null;
                d._classToolCategories[pick.idx] = pick.type;
                Wizard._refreshToolSelects();
                toolSection.querySelectorAll('.wiz-tool-drop-wrap').forEach((w, i) => {
                  if (i !== pick.idx && w._renderDrop && d._classToolCategories[i]) w._renderDrop(d._classToolCategories[i]);
                  else if (i !== pick.idx && w._renderSingleDrop) w._renderSingleDrop();
                });
              });
            };
            singleDropWrap._renderSingleDrop = renderSingleDrop;
            renderSingleDrop();
            pickWrap.appendChild(singleDropWrap);
          }

          toolSection.appendChild(pickWrap);
        });

        skillDiv.appendChild(toolSection);
        this._refreshToolSelects();
      }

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
    container.innerHTML = `
      <div class="wiz-step-content">
        <h2 class="wiz-title">Choose a Feat</h2>
        <p class="wiz-desc">Your race starts with a feat. Greyed feats show what they need.</p>
        <div id="wiz-feat-picker"></div>
        <div id="wiz-feat-choices"></div>
      </div>`;
    const choicesHost = container.querySelector('#wiz-feat-choices');
    const char = this._featCharacter();
    const show = feat => {
      const state = { chosen: d._raceFeat === feat.name ? (d._raceFeatChoices || {}) : {} };
      d._raceFeat = feat.name;
      FeatUI.renderChoices(choicesHost, feat, state, char, () => { d._raceFeatChoices = state.chosen; });
    };
    // A feat that's stopped being open is dropped rather than kept out of sight.
    const current = d._raceFeat ? FeatRules.find(d._raceFeat) : null;
    if (current && !FeatRules.checkPrereqs(current, char).met) { d._raceFeat = null; d._raceFeatChoices = {}; }
    FeatUI.renderPicker(container.querySelector('#wiz-feat-picker'), { char, selected: d._raceFeat, onSelect: show });
    if (d._raceFeat) show(FeatRules.find(d._raceFeat));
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
        const typeNames = { weaponMartial: 'any martial weapon', weaponSimple: 'any simple weapon', armorLight: 'any light armor', armorMedium: 'any medium armor', toolArtisan: 'any artisan tool', instrumentMusical: 'any musical instrument', setGaming: 'any gaming set' };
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

    container.innerHTML = `
      <div class="wiz-section">
        <h2 class="wiz-title">Starting Equipment</h2>
        <p class="wiz-desc">Choose your class equipment and add any additional items. You can always adjust your inventory later.</p>
        ${choicesHtml}
        ${instrumentPickerHtml}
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
        const _racialParsed = parseRacialSpells(_racialAddSpells, d.charSubrace || '', _srObj?.entries);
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

    // Spell limit at level 1:
    // - Spellbook casters (Wizard): pick 6 spells for the spellbook
    // - Known casters (Bard, Sorcerer, Warlock, Ranger): fixed spellsKnown count
    // - Prepared casters (Cleric, Druid, Paladin): level + ability mod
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
        const spellAb = classInfo.spellcastingAbility || 'int';
        const abScore = d[spellAb] || 10;
        const abMod = Math.floor((abScore - 10) / 2);
        maxSpells = 1 + abMod; // level 1 + ability mod
      }
    }
    // Never allow 0 or negative
    if (maxSpells !== null) maxSpells = Math.max(1, maxSpells);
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
    // Compute final spellcasting ability score including race ASI (applied in finish())
    // so the description matches what the sheet will show after creation.
    const _spAbKey = classInfo?.spellcastingAbility || 'int';
    let _finalAbScore = d[_spAbKey] || 10;
    if (d._raceInfo) {
      const _clampAb = (s, n) => Math.min(20, s + n);
      if (d._raceFeat && this._raceGivesFeat() && FeatRules.grantsOf(FeatRules.find(d._raceFeat), d._raceFeatChoices || {}).ability === _spAbKey) _finalAbScore += 1;
      _finalAbScore = _clampAb(_finalAbScore, getRacialAbilityBonuses(d.charRace, d.charSubrace, this._raceAbilityChoice())[_spAbKey] || 0);
    }
    const _preparedDescCount = Math.max(1, 1 + Math.floor((_finalAbScore - 10) / 2));
    const descText = isSpellbook
      ? `Choose ${maxCantrips || 3} cantrips and ${maxSpells} 1st-level spells for your ${className} spellbook. You can prepare up to ${_preparedDescCount} of these spells after a Long Rest (INT modifier + Wizard level).`
      : `Select cantrips and 1st-level spells for your ${className || 'class'}.`;

    container.innerHTML = `
      <div class="wiz-section">
        <h2 class="wiz-title">Choose Spells</h2>
        <p class="wiz-desc">${descText}</p>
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

    // Build subclass overlap map for warning badges (all subclasses of this class)
    const _wizScOverlapMap = (typeof LevelUp !== 'undefined' && typeof LevelUp._getSubclassOverlapMap === 'function')
      ? LevelUp._getSubclassOverlapMap(className, d.charSubclass || '') : new Map();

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
        const isRacial = level === 0 && (racialCantripNames.has(spell.name.toLowerCase()) || isClassGranted);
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
          <span class="wiz-spell-col-name"><span class="wiz-spell-col-name-text">${spell.name}</span>${spell.meta?.ritual ? '<span class="spell-badge spell-badge-ritual" title="Ritual">R</span>' : ''}${_wizWarnBadge}${isClassGranted ? '<small style="color:var(--ink-faint);white-space:nowrap">(from class)</small>' : isRacial ? '<small style="color:var(--ink-faint);white-space:nowrap">(from race)</small>' : ''}</span>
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
          <label>Character Name</label>
          <input type="text" id="wiz-char-name" class="wiz-search" placeholder="Enter character name" value="${d.charName || ''}">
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
          ${d._raceFeat && this._raceGivesFeat() ? `<div class="wiz-review-card">
            <h4>Feat</h4>
            <div><strong>${d._raceFeat}</strong></div>
            <div>${FeatRules.summary({ name: d._raceFeat, choices: d._raceFeatChoices || {} }).join(', ')}</div>
          </div>` : ''}
          <div class="wiz-review-card">
            <h4>Ability Scores</h4>
            ${(() => {
              // Compute race ASI bonuses for display (2014 rules)
              const raceBonus = getRacialAbilityBonuses(d.charRace, d.charSubrace, this._raceAbilityChoice());
              const featAbility = d._raceFeat && this._raceGivesFeat() ? FeatRules.grantsOf(FeatRules.find(d._raceFeat), d._raceFeatChoices || {}).ability : null;
              return ABS.map(ab => {
                const base = d[ab] || 10;
                const bonus = raceBonus[ab] || 0;
                const featBonus = featAbility === ab ? 1 : 0;
                const total = Math.min(20, base + bonus + featBonus);
                const bonusStr = (bonus > 0 ? ` <span style="color:var(--green);font-size:0.85rem">+${bonus} Race</span>` : '')
                  + (featBonus ? ` <span style="color:var(--green);font-size:0.85rem">+1 Feat</span>` : '');
                return `<div>${AB_NAMES[ab]}: <strong>${total}</strong> (${mod(total)})${bonusStr}</div>`;
              }).join('');
            })()}
          </div>
          <div class="wiz-review-card">
            ${(() => {
              const capFirst = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
              const ETYPE = { weaponMartial: 'Any martial weapon', weaponSimple: 'Any simple weapon', toolArtisan: 'Any artisan tool', setGaming: 'Any gaming set', instrumentMusical: 'Any musical instrument' };
              const cleanIt = it => {
                if (!it) return '';
                if (it.value != null) return '';
                let name, qty;
                if (typeof it === 'string') { name = capFirst(stripTags(it.replace(/\|[^,)|]+/g, '').trim())); qty = 1; }
                else if (it.equipmentType) { name = ETYPE[it.equipmentType] || capFirst(it.equipmentType); qty = it.quantity || 1; }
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
                const rs = parseRacialSpells(_revSpells, d.charSubrace || '');
                racialAbility = d._racialSpellAbility || rs.ability;
                const cap = n => n ? n.replace(/\b\w/g, c => c.toUpperCase()) : n;
                const all = [
                  ...rs.cantrips.map(n => `<div>• ${cap(n)} <span style="color:var(--gold);font-size:0.75rem">(racial cantrip)</span></div>`),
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

    document.getElementById('wiz-char-name')?.addEventListener('input', function () { d.charName = this.value; });
  },
};
