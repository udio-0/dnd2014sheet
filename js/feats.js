/* =============================================
   FEATS
   One set of rules for every place a feat is taken: the wizard, a level up and
   the sheet. What a feat gives is read from its data where the data says it, and
   from the tables below where only the text does.

   A taken feat is stored as { name, choices, granted }. `choices` holds what the
   player picked; `granted` records what was actually added, so removing the feat
   takes away that and nothing the character had from elsewhere.
   ============================================= */

const FEAT_ABILITY_NAMES = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };

// What the data leaves to the text.
const FEAT_TABLE = {
  // Bonuses the sheet works out by itself.
  Mobile: { speed: 10 },
  'Squat Nimbleness': { speed: 5 },
  Tough: { hpPerLevel: 2 },
  Observant: { passivePerception: 5, passiveInvestigation: 5 },
  Durable: { hitDieFloor: true },
  'Medium Armor Master': { mediumDexCap: 3 },
  'Dragon Hide': {
    unarmoredBase: 13,
    attack: { name: 'Claws', ability: 'str', prof: true, damageDice: '1d4', damageType: 'Slashing' },
  },
  'Tavern Brawler': {
    attack: { name: 'Unarmed Strike (Tavern Brawler)', ability: 'str', prof: true, damageDice: '1d4', damageType: 'Bludgeoning' },
  },
  // Choices the data doesn't describe.
  'Elemental Adept': {
    repeatable: true,
    extra: [{ key: 'damage', label: 'Damage type', from: ['Acid', 'Cold', 'Fire', 'Lightning', 'Thunder'] }],
  },
  'Strike of the Giants': {
    sets: ['Cloud Strike', 'Fire Strike', 'Frost Strike', 'Hill Strike', 'Stone Strike', 'Storm Strike'],
    setLabel: 'Giant strike',
  },
  'Scion of the Outer Planes': {
    setLabel: 'Plane',
    setResist: {
      'Chaotic Outer Plane': 'poison', 'Evil Outer Plane': 'necrotic', 'Good Outer Plane': 'radiant',
      'Lawful Outer Plane': 'force', 'The Outlands': 'psychic',
    },
  },
  'Magic Initiate': { setLabel: 'Spell list' },
  'Ritual Caster': { setLabel: 'Spell list', spellUsage: 'ritual' },
  'Spell Sniper': { setLabel: 'Spell list' },
  'Initiate of High Sorcery': { setLabel: 'Moon' },
  'Strixhaven Initiate': { setLabel: 'College' },
  'Divinely Favored': { setLabel: 'Alignment' },
  // The data lists all 14 rune spells; you know half your proficiency bonus of them.
  'Rune Shaper': { runes: true },
  // Resilient's save goes with the ability it raises.
  Resilient: { saveFollowsAbility: true },
  // The benefit is played at the table: the feat's text on the sheet is the feature.
  // The test suite reads this list, so a feat can't silently do nothing.
  ...Object.fromEntries([
    'Bountiful Luck', 'Charger', 'Crossbow Expert', 'Defensive Duelist', 'Dual Wielder', 'Dungeon Delver',
    'Grappler', 'Great Weapon Master', 'Healer', 'Inspiring Leader', 'Mage Slayer', 'Mounted Combatant',
    'Planar Wanderer', 'Polearm Master', 'Savage Attacker', 'Sentinel', 'Sharpshooter', 'Shield Master',
    'Skulker',
  ].map(name => [name, { atTheTable: true }])),
  // The sheet already handles these by name.
  Alert: { handledBySheet: true },
  'War Caster': { handledBySheet: true },
};

const FeatRules = {
  table: FEAT_TABLE,

  find(name) {
    const lower = String(name || '').toLowerCase();
    return (typeof DndData !== 'undefined' ? DndData.feats : []).find(f => f.name.toLowerCase() === lower) || null;
  },

  nameOf(entry) { return typeof entry === 'string' ? entry : entry?.name || ''; },

  // Every feat this edition offers, A to Z. Fighting Styles have their own pickers.
  all() {
    return (typeof DndData !== 'undefined' ? DndData.feats : [])
      .filter(f => f.category !== 'FS' && f.source !== 'UA2024' && !(typeof is2024Source === 'function' && is2024Source(f.source)))
      .slice().sort((a, b) => a.name.localeCompare(b.name));
  },

  isRepeatable(feat) { return !!(feat?.repeatable || FEAT_TABLE[feat?.name]?.repeatable); },

  skillKey(skill) {
    if (typeof _normalizeSkillKey === 'function') return _normalizeSkillKey(skill);
    return String(skill).toLowerCase().replace(/\s+(\w)/g, (_, c) => c.toUpperCase());
  },

  skillLabel(key) {
    if (typeof _skillLabel === 'function') return _skillLabel(key);
    return String(key).replace(/([A-Z])/g, ' $1').replace(/^\w/, c => c.toUpperCase());
  },

  // ---- WHO THE CHARACTER IS ----
  // Works on a saved character or a wizard draft, which use the same keys.
  // `over` replaces parts the caller knows better, like scores mid level up.
  characterOf(data, over = {}) {
    const lower = list => new Set((list || []).map(x => String(x).toLowerCase()));
    const classes = typeof ClassResources !== 'undefined' ? ClassResources._classesOf(data) : [];
    const scores = {};
    Object.keys(FEAT_ABILITY_NAMES).forEach(ab => { scores[ab] = parseInt(data[ab]) || 10; });
    const skills = new Set();
    const expert = new Set();
    const saves = new Set();
    Object.entries(data).forEach(([key, value]) => {
      if (!value) return;
      if (key.startsWith('skillProf_')) skills.add(key.slice(10));
      if (key.startsWith('skillExpert_')) expert.add(key.slice(12));
      if (key.startsWith('saveProf_')) saves.add(key.slice(9));
    });
    const hasSlots = classes.length && typeof getCharacterSpellSlots === 'function'
      && [...getCharacterSpellSlots(classes), ...getPactSlots(classes)].some(n => n > 0);
    const hasFeature = classes.some(c => {
      if (typeof _casterProgression === 'function' && _casterProgression(c.className, c.subclassName)) return hasSlots;
      return false;
    });
    const bgLanguages = data.bgLanguages?.fixed || [];
    // A class taken as a multiclass gives some of its proficiencies; a druid's shields are an object.
    const mcProf = typeof multiclassProficiencies === 'function' ? multiclassProficiencies(data.multiclasses) : { armor: [], weapons: [], tools: [] };
    const profText = v => { const t = typeof v === 'string' ? v : v?.proficiency || v?.full || ''; return (typeof stripTags === 'function' ? stripTags(String(t)) : String(t)).toLowerCase(); };
    const char = {
      race: data.charRace || '',
      subrace: data.charSubrace || '',
      background: data.charBackground || '',
      classes,
      level: classes.reduce((sum, c) => sum + c.level, 0) || parseInt(data.charLevel) || 1,
      scores,
      armor: [...(data.classArmorProf || []), ...mcProf.armor, ...(data.featArmorProf || [])].map(profText),
      weapons: [...(data.classWeaponProf || []), ...mcProf.weapons, ...(data.featWeaponProf || [])].map(profText),
      feats: data.feats || [],
      skills,
      expert,
      saves,
      tools: lower([...(data.toolProficiencies || []), ...mcProf.tools]),
      languages: lower([...(data.languages || []), ...bgLanguages, ...(data.classLanguages || []), ...(data.featLanguages || [])]),
      resist: lower(data.resistances),
      spells: lower((data.charSpells || []).map(s => s.name)),
      options: new Set(Object.values(data.optionalPicks || {}).flat()),
      hasSpell: !!(hasSlots || (data.charSpells || []).length),
      hasCastingFeature: !!hasFeature,
    };
    return { ...char, ...over };
  },

  // A character without what this entry gave, for changing its choices.
  withoutEntry(char, entry) {
    const g = entry?.granted;
    if (!g) return char;
    const drop = (set, list, map = x => x) => { const next = new Set(set); (list || []).forEach(x => next.delete(map(x))); return next; };
    const lower = x => String(x).toLowerCase();
    const scores = { ...char.scores };
    if (g.ability) scores[g.ability] -= 1;
    return {
      ...char,
      scores,
      feats: char.feats.filter(f => JSON.stringify(f) !== JSON.stringify(entry)),
      skills: drop(char.skills, g.skills),
      expert: drop(char.expert, g.expertise),
      saves: drop(char.saves, g.saves),
      tools: drop(char.tools, g.tools, lower),
      languages: drop(char.languages, g.languages, lower),
      resist: drop(char.resist, g.resist, lower),
      options: drop(char.options, g.options),
      spells: drop(char.spells, this.grantsOf(this.find(entry.name), entry.choices).spells.map(s => s.name), lower),
    };
  },

  // ---- PREREQUISITES ----
  _title(text) { return String(text).replace(/(^|[\s(-])([a-z])/g, (_, a, b) => a + b.toUpperCase()); },

  _prereqParts(group) {
    const parts = [];
    if (group.level != null) {
      const need = typeof group.level === 'object' ? group.level.level : group.level;
      const cls = group.level?.class?.name;
      parts.push(cls ? (need > 1 ? `${cls} level ${need}` : cls) : `Level ${need}`);
    }
    (group.ability ? [group.ability.map(o => Object.entries(o).map(([ab, n]) => `${FEAT_ABILITY_NAMES[ab]} ${n}`).join(' and ')).join(' or ')] : []).forEach(t => parts.push(t));
    if (group.race) {
      parts.push(group.race.map(r => r.displayEntry
        ? (typeof stripTags === 'function' ? stripTags(r.displayEntry) : r.displayEntry)
        : this._title(r.name) + (r.subrace ? ` (${this._title(r.subrace)})` : '')).join(' or '));
    }
    if (group.feat) {
      parts.push(group.feat.map(f => {
        const [name, , full] = f.split('|');
        const choice = full?.match(/\(([^)]+)\)/)?.[1];
        return (this.find(name)?.name || this._title(name)) + (choice ? ` (${this._title(choice)})` : '');
      }).join(' or '));
    }
    if (group.background) parts.push(`${group.background.map(b => b.name).join(' or ')} background`);
    if (group.proficiency) {
      parts.push(group.proficiency.map(p => {
        if (p.armor) return `${this._title(p.armor)} armor proficiency`;
        return `${this._title(p.weapon || p.weaponGroup)} weapon proficiency`;
      }).join(' or '));
    }
    if (group.spellcasting) parts.push('the ability to cast a spell');
    if (group.spellcasting2020 || group.spellcastingFeature) parts.push('Spellcasting or Pact Magic');
    if (group.other) parts.push(group.other);
    return parts;
  },

  _prereqMet(group, char) {
    if (group.level != null) {
      const need = typeof group.level === 'object' ? group.level.level : group.level;
      const cls = group.level?.class?.name;
      if (cls) {
        const held = char.classes.find(c => c.className.toLowerCase() === cls.toLowerCase());
        if (!held || held.level < need) return false;
      } else if (char.level < need) return false;
    }
    if (group.ability && !group.ability.some(o => Object.entries(o).every(([ab, n]) => (char.scores[ab] || 0) >= n))) return false;
    if (group.race && !group.race.some(r => this._raceMatches(r, char))) return false;
    if (group.feat && !group.feat.some(f => this._featMatches(f, char))) return false;
    if (group.background && !group.background.some(b => String(char.background).toLowerCase().includes(b.name.toLowerCase()))) return false;
    if (group.proficiency && !group.proficiency.some(p => {
      if (p.armor) return char.armor.some(a => a.includes(p.armor));
      return char.weapons.some(w => w.includes(p.weapon || p.weaponGroup));
    })) return false;
    if (group.spellcasting && !char.hasSpell) return false;
    if ((group.spellcasting2020 || group.spellcastingFeature) && !char.hasCastingFeature) return false;
    if (group.other && /dragonmark/i.test(group.other) && /mark of/i.test(`${char.race} ${char.subrace}`)) return false;
    return true;
  },

  _raceMatches(r, char) {
    const name = r.name.toLowerCase();
    if (name === 'small race') {
      const size = typeof getRaceInfo === 'function' ? getRaceInfo(char.race)?.size : '';
      return /^s/i.test(String(size || ''));
    }
    // "elf" must not match "half-elf".
    const race = char.race.toLowerCase();
    const at = race.indexOf(name);
    if (at < 0 || (at > 0 && /[a-z-]/.test(race[at - 1]))) return false;
    return !r.subrace || char.subrace.toLowerCase().includes(r.subrace.toLowerCase());
  },

  // A prerequisite can name a choice: "strike of the giants (fire strike)".
  _featMatches(text, char) {
    const parts = text.split('|');
    const name = parts[0].toLowerCase();
    const choice = parts[2]?.match(/\(([^)]+)\)/)?.[1]?.toLowerCase();
    return char.feats.some(entry => {
      if (this.nameOf(entry).toLowerCase() !== name) return false;
      if (!choice) return true;
      return String(entry.choices?.set?.[0] || '').toLowerCase().includes(choice);
    });
  },

  // { met, text, note }. text is the short explanation. A campaign can't be checked,
  // so it's a note for the player and never closes a feat.
  checkPrereqs(feat, char) {
    const groups = feat?.prerequisite || [];
    if (!groups.length) return { met: true, text: '', note: '' };
    const campaigns = [...new Set(groups.flatMap(g => g.campaign || []))];
    const note = campaigns.length ? `Meant for ${campaigns.join(' or ')} campaigns.` : '';
    const met = groups.some(g => this._prereqMet(g, char));
    const texts = groups.map(g => this._prereqParts(g).join(', ')).filter(Boolean);
    return { met, text: texts.length ? `Requires ${texts.join(' or ')}` : '', note };
  },

  // ---- SPELLS ----
  _spellName(raw) {
    const name = String(raw).split('#')[0].split('|')[0];
    const spell = (typeof DndData !== 'undefined' ? DndData.spells : []).find(s => s.name.toLowerCase() === name);
    return spell?.name || this._title(name);
  },

  // The spell sets of a feat, each { name, ability, fixed: [{ name, usage }], picks: [{ count, usage, filter, from }] }.
  spellSets(feat) {
    const usageOf = FEAT_TABLE[feat.name]?.spellUsage;
    return (feat.additionalSpells || []).map(set => {
      const fixed = [];
      const picks = [];
      const add = (entry, usage) => {
        const use = usageOf || usage;
        if (typeof entry === 'string') { fixed.push({ name: this._spellName(entry), usage: use }); return; }
        if (typeof entry?.choose === 'string') picks.push({ count: entry.count || 1, usage: use, filter: entry.choose });
        else if (entry?.choose?.from) picks.push({ count: entry.choose.count || 1, usage: use, from: entry.choose.from.map(n => this._spellName(n)) });
      };
      (set.known?._ || []).forEach(e => add(e, 'known'));
      const innate = set.innate?._ || {};
      (innate.will || []).forEach(e => add(e, 'will'));
      (innate.ritual || []).forEach(e => add(e, 'ritual'));
      Object.values(innate.daily || {}).flat().forEach(e => add(e, 'lr'));
      Object.values(innate.rest || {}).flat().forEach(e => add(e, 'sr'));
      return { name: set.name || '', ability: set.ability || null, fixed, picks };
    });
  },

  _setLabel(set) {
    if (!set.name) return '';
    if (/ Spells$/.test(set.name)) return set.name.replace(/ Spells$/, '');
    // Strixhaven lists each pair of cantrips as its own numbered set.
    if (/ \d+$/.test(set.name)) return `${set.name.replace(/ \d+$/, '')}: ${set.fixed.map(s => s.name).join(', ')}`;
    return set.name;
  },

  // "level=1|class=Cleric;Wizard|school=E;D|spell attack=m;r;o|components & miscellaneous=ritual"
  spellPool(pick) {
    const spells = typeof DndData !== 'undefined' ? DndData.spells : [];
    if (pick.from) return pick.from.map(name => spells.find(s => s.name === name)).filter(Boolean);
    const rules = Object.fromEntries(pick.filter.split('|').map(part => part.split('=')));
    let pool = spells.filter(s => !(typeof is2024Source === 'function' && is2024Source(s.source)));
    if (rules.level != null) pool = pool.filter(s => rules.level.split(';').includes(String(s.level)));
    if (rules.school) {
      const schools = rules.school.split(';');
      pool = pool.filter(s => schools.includes(s.school));
    }
    if (rules.class) {
      const names = new Set(rules.class.split(';').flatMap(c => {
        const cls = c.charAt(0).toUpperCase() + c.slice(1).toLowerCase();
        return getSpellsForClass(cls, '').map(s => s.name.toLowerCase());
      }));
      pool = pool.filter(s => names.has(s.name.toLowerCase()));
    }
    if (rules['components & miscellaneous'] === 'ritual') pool = pool.filter(s => s.meta?.ritual);
    if (rules['spell attack']) pool = pool.filter(s => s.spellAttack?.length);
    return pool.slice().sort((a, b) => a.name.localeCompare(b.name));
  },

  _pickLabel(pick) {
    const level = pick.filter?.match(/level=(\d)/)?.[1] ?? (pick.from ? typeof DndData !== 'undefined' && DndData.spells.find(s => s.name === pick.from[0])?.level : null);
    const kind = level === 0 || level === '0' ? 'Cantrip' : level != null ? `Level ${level} spell` : 'Spell';
    const school = pick.filter?.match(/school=([A-Z;]+)/)?.[1];
    const SCHOOLS = { A: 'Abjuration', C: 'Conjuration', D: 'Divination', E: 'Enchantment', I: 'Illusion', N: 'Necromancy', T: 'Transmutation', V: 'Evocation' };
    const ritual = /ritual/.test(pick.filter || '') ? ' (ritual)' : '';
    return `${kind}${school ? ` (${school.split(';').map(s => SCHOOLS[s]).join(' or ')})` : ''}${ritual}`;
  },

  _activeSet(feat, chosen) {
    const sets = this.spellSets(feat);
    if (!sets.length) return null;
    if (sets.length === 1) return sets[0];
    return sets.find(s => s.name === chosen?.set?.[0]) || null;
  },

  // ---- CHOICES ----
  // What the player has to decide: [{ key, label, count, options: [{ value, label, group, disabled, reason }] }].
  // Later choices can depend on earlier ones, so this is asked again after each change.
  getChoices(feat, chosen = {}, char) {
    const rule = FEAT_TABLE[feat.name] || {};
    const out = [];
    const HELD = 'already proficient';
    const offer = (key, label, count, options) => out.push({ key, label, count, options });

    // A set of options comes first, as others depend on it.
    const setNames = rule.sets || (feat.additionalSpells || []).map(s => s.name).filter(Boolean);
    if (setNames.length > 1) {
      const sets = this.spellSets(feat);
      offer('set', rule.setLabel || 'Option', 1, setNames.map(name => {
        const set = sets.find(s => s.name === name);
        // A list can have nothing that fits, like Spell Sniper on the cleric's list.
        const empty = !!set?.picks.some(p => !this.spellPool(p).length);
        return { value: name, label: set ? this._setLabel(set) : name, disabled: empty, reason: empty ? 'no spells fit' : '' };
      }));
    }

    (feat.ability || []).forEach(a => {
      if (!a.choose) return;
      offer('ability', 'Ability score (+1)', a.choose.amount && a.choose.count ? a.choose.count : 1, a.choose.from.map(ab => {
        const capped = (char.scores[ab] || 0) >= 20;
        return { value: ab, label: FEAT_ABILITY_NAMES[ab], disabled: capped, reason: capped ? 'already 20' : '' };
      }));
    });

    const set = this._activeSet(feat, chosen);
    if (set?.ability?.choose) {
      offer('spellAbility', 'Spellcasting ability', 1, set.ability.choose.map(ab => ({ value: ab, label: FEAT_ABILITY_NAMES[ab] })));
    }
    (feat.resist || []).forEach(r => {
      if (!r.choose || rule.setResist) return;
      offer('resist', 'Damage resistance', 1, r.choose.from.map(t => ({ value: t, label: this._title(t) })));
    });

    (feat.skillProficiencies || []).forEach(s => {
      const from = s.choose?.from || (s.any ? ALL_SKILL_KEYS : null);
      if (!from) return;
      offer('skills', 'Skill proficiency', s.choose?.count || s.any || 1, from.map(sk => {
        const key = this.skillKey(sk);
        const held = char.skills.has(key);
        return { value: key, label: this.skillLabel(key), disabled: held, reason: held ? HELD : '' };
      }));
    });
    (feat.expertise || []).forEach(e => {
      if (!e.anyProficientSkill) return;
      const proficient = new Set([...char.skills, ...(chosen.skills || []).filter(Boolean)]);
      const options = [...proficient].sort().map(key => {
        const expert = char.expert.has(key);
        return { value: key, label: this.skillLabel(key), disabled: expert, reason: expert ? 'already has expertise' : '' };
      });
      offer('expertise', 'Skill expertise', e.anyProficientSkill, options);
    });

    (feat.skillToolLanguageProficiencies || []).forEach(entry => {
      (entry.choose || []).forEach(c => {
        const options = [
          ...ALL_SKILL_KEYS.map(sk => {
            const key = this.skillKey(sk);
            const held = char.skills.has(key);
            return { value: `skill:${key}`, label: this.skillLabel(key), group: 'Skills', disabled: held, reason: held ? HELD : '' };
          }),
          ...this._toolGroups().flatMap(g => g.names.map(name => {
            const held = char.tools.has(name.toLowerCase());
            return { value: `tool:${name}`, label: name, group: g.group, disabled: held, reason: held ? HELD : '' };
          })),
        ];
        offer('mixed', 'Skill or tool', c.count || 1, options);
      });
    });

    (feat.toolProficiencies || []).forEach(t => {
      const artisans = t.anyArtisansTool || 0;
      const any = t.any || 0;
      if (!artisans && !any) return;
      const groups = artisans ? this._toolGroups().filter(g => g.group === "Artisan's Tools") : this._toolGroups();
      offer('tools', artisans ? "Artisan's tools" : 'Tool proficiency', artisans || any, groups.flatMap(g => g.names.map(name => {
        const held = char.tools.has(name.toLowerCase());
        return { value: name, label: name, group: artisans ? undefined : g.group, disabled: held, reason: held ? HELD : '' };
      })));
    });
    (feat.languageProficiencies || []).forEach(l => {
      if (!l.any) return;
      offer('languages', 'Language', l.any, STANDARD_LANGUAGES.map(name => {
        const held = char.languages.has(name.toLowerCase());
        return { value: name, label: name, disabled: held, reason: held ? 'already known' : '' };
      }));
    });
    (feat.weaponProficiencies || []).forEach(w => {
      if (!w.choose) return;
      offer('weapons', 'Weapon proficiency', w.choose.count || 1, this._mundaneWeapons().map(item => {
        const lower = item.name.toLowerCase();
        const held = char.weapons.some(p => p === lower || p === item.weaponCategory || p === `${item.weaponCategory} weapons`);
        return { value: item.name, label: item.name, group: this._title(`${item.weaponCategory} weapons`), disabled: held, reason: held ? HELD : '' };
      }));
    });
    (feat.optionalfeatureProgression || []).forEach(p => {
      offer('options', p.name, p.progression['*'] || 1, this._optionsFor(p, char));
    });
    set?.picks.forEach((pick, i) => {
      offer(`spells${i}`, this._pickLabel(pick), pick.count, this.spellPool(pick).map(s => {
        const known = char.spells.has(s.name.toLowerCase());
        return { value: s.name, label: s.name, disabled: known, reason: known ? 'already known' : '' };
      }));
    });
    if (rule.runes) {
      const pb = Math.floor((char.level - 1) / 4) + 2;
      const runes = this.spellSets(feat)[0].fixed.filter(s => s.name !== 'Comprehend Languages');
      offer('runes', 'Rune spell', Math.floor(pb / 2), runes.map(s => ({ value: s.name, label: s.name })));
    }
    (rule.extra || []).forEach(x => {
      const used = char.feats.filter(f => this.nameOf(f) === feat.name).flatMap(f => f.choices?.[x.key] || []);
      offer(x.key, x.label, 1, x.from.map(v => {
        const taken = used.includes(v);
        return { value: v, label: v, disabled: taken, reason: taken ? 'already taken' : '' };
      }));
    });
    return out;
  },

  _toolGroups() {
    return [
      { group: "Artisan's Tools", names: ARTISAN_TOOL_NAMES },
      { group: 'Musical Instruments', names: INSTRUMENT_NAMES },
      { group: 'Gaming Sets', names: GAMING_SET_NAMES },
      { group: 'Other Tools', names: OTHER_TOOL_NAMES },
    ];
  },

  _mundaneWeapons() {
    return (DndData.baseItems || [])
      .filter(i => (i.weaponCategory === 'simple' || i.weaponCategory === 'martial') && !(typeof is2024Source === 'function' && is2024Source(i.source)))
      .filter(i => !/firearm|renaissance|modern|futuristic/i.test(`${i.age || ''} ${i.firearm ? 'firearm' : ''}`))
      .slice().sort((a, b) => a.weaponCategory.localeCompare(b.weaponCategory) || a.name.localeCompare(b.name));
  },

  _optionsFor(progression, char) {
    const warlock = char.classes.find(c => c.className === 'Warlock');
    const pick = { className: warlock?.className || 'Warlock', level: warlock?.level || 0, featureType: progression.featureType };
    const knownSpells = [...char.spells];
    const chosenPicks = warlock ? { 'Warlock:Pact Boon': [...char.options] } : {};
    return getOptionalFeaturesFor(pick).map(o => {
      const held = char.options.has(o.name) || char.feats.some(f => this.nameOf(f) === o.name);
      const unmet = o.prerequisite?.length ? getOptionPrerequisites(o, pick, chosenPicks, knownSpells).unmet : [];
      const reason = held ? 'already have it' : unmet.join(', ');
      return { value: o.name, label: o.name, disabled: !!(held || unmet.length), reason };
    });
  },

  // Fills in what has only one possible answer.
  normalize(feat, chosen, char) {
    const out = { ...chosen };
    this.getChoices(feat, out, char).forEach(choice => {
      const open = choice.options.filter(o => !o.disabled);
      if (open.length === 1 && choice.count === 1) out[choice.key] = [open[0].value];
    });
    return out;
  },

  // Every choice answered? A list with fewer open options than slots asks for what it has.
  isComplete(feat, chosen, char) {
    return this.getChoices(feat, chosen, char).every(choice => {
      const open = choice.options.filter(o => !o.disabled || (chosen[choice.key] || []).includes(o.value)).length;
      return (chosen[choice.key] || []).filter(Boolean).length >= Math.min(choice.count, open);
    });
  },

  // ---- WHAT A FEAT GIVES ----
  grantsOf(feat, chosen = {}) {
    const g = { ability: null, skills: [], expertise: [], tools: [], languages: [], saves: [], resist: [], armor: [], weapons: [], options: [], spells: [], spellAbility: null, darkvision: 0, styles: [] };
    if (!feat) return g;
    const rule = FEAT_TABLE[feat.name] || {};
    const pick = key => (chosen[key] || []).filter(Boolean);
    (feat.ability || []).forEach(a => {
      if (a.choose) g.ability = pick('ability')[0] || null;
      else g.ability = Object.keys(a).find(k => FEAT_ABILITY_NAMES[k]) || null;
    });
    g.skills.push(...pick('skills'));
    g.expertise.push(...pick('expertise'));
    (feat.toolProficiencies || []).forEach(t => {
      Object.keys(t).filter(k => t[k] === true).forEach(k => g.tools.push(this._title(k)));
    });
    g.tools.push(...pick('tools'));
    (feat.languageProficiencies || []).forEach(l => {
      Object.keys(l).filter(k => l[k] === true).forEach(k => g.languages.push(this._title(k)));
    });
    g.languages.push(...pick('languages'));
    pick('mixed').forEach(v => {
      const [kind, ...rest] = v.split(':');
      (kind === 'skill' ? g.skills : g.tools).push(rest.join(':'));
    });
    if (rule.saveFollowsAbility && g.ability) g.saves.push(g.ability);
    (feat.resist || []).forEach(r => {
      if (typeof r === 'string') g.resist.push(r);
      else if (rule.setResist) { const t = rule.setResist[pick('set')[0]]; if (t) g.resist.push(t); }
      else g.resist.push(...pick('resist'));
    });
    (feat.armorProficiencies || []).forEach(a => {
      Object.keys(a).filter(k => a[k] === true).forEach(k => g.armor.push(k === 'shield' ? 'shields' : k));
    });
    (feat.weaponProficiencies || []).forEach(w => {
      Object.keys(w).filter(k => w[k] === true).forEach(k => g.weapons.push(k));
    });
    g.weapons.push(...pick('weapons'));
    const fighting = (feat.optionalfeatureProgression || []).some(p => p.featureType.some(t => t.startsWith('FS')));
    (fighting ? g.styles : g.options).push(...pick('options'));
    (feat.bonusSenses || []).forEach(s => { if (s.darkvision) g.darkvision = s.darkvision; });

    const set = this._activeSet(feat, chosen);
    if (set) {
      if (typeof set.ability === 'string' && set.ability !== 'inherit') g.spellAbility = set.ability;
      else if (set.ability === 'inherit') g.spellAbility = g.ability;
      else if (set.ability?.choose) g.spellAbility = pick('spellAbility')[0] || null;
      if (rule.runes) {
        g.spells.push(...set.fixed.filter(s => s.name === 'Comprehend Languages'));
        pick('runes').forEach(name => g.spells.push({ name, usage: 'lr' }));
      } else {
        g.spells.push(...set.fixed);
        set.picks.forEach((p, i) => pick(`spells${i}`).forEach(name => g.spells.push({ name, usage: p.usage })));
      }
    }
    return g;
  },

  // Uses of each spell cast without a slot, as resources.
  spellResources(entry) {
    const feat = this.find(this.nameOf(entry));
    if (!feat) return [];
    // The data says "daily" for a spell whose text gives it back on a short rest too (Fey Teleportation).
    const shortRest = /regain the ability to cast it[^.]*short or long rest/i.test(JSON.stringify(feat.entries || []));
    return this.grantsOf(feat, entry?.choices).spells
      .filter(s => s.usage === 'lr' || s.usage === 'sr')
      .map(s => ({ name: `${feat.name}: ${s.name}`, max: 1, used: 0, refresh: shortRest ? 'sr' : s.usage }));
  },

  // ---- APPLYING ----
  // get and set read and write the character, whether draft or saved.
  // Records what was actually added.
  apply(entryIn, get, set) {
    const entry = typeof entryIn === 'string' ? { name: entryIn } : { ...entryIn };
    const feat = this.find(entry.name);
    if (!feat) return entry;
    const g = this.grantsOf(feat, entry.choices);
    const did = {};
    const note = (key, value) => { (did[key] = did[key] || []).push(value); };
    if (g.ability && (parseInt(get(g.ability)) || 10) < 20) {
      set(g.ability, (parseInt(get(g.ability)) || 10) + 1);
      did.ability = g.ability;
    }
    g.skills.forEach(k => { if (!get(`skillProf_${k}`)) { set(`skillProf_${k}`, true); note('skills', k); } });
    g.expertise.forEach(k => { if (!get(`skillExpert_${k}`)) { set(`skillExpert_${k}`, true); note('expertise', k); } });
    g.saves.forEach(k => { if (!get(`saveProf_${k}`)) { set(`saveProf_${k}`, true); note('saves', k); } });
    const addTo = (storeKey, values, record) => {
      const list = [...(get(storeKey) || [])];
      values.forEach(v => {
        if (!list.some(x => String(x).toLowerCase() === String(v).toLowerCase())) { list.push(v); note(record, v); }
      });
      set(storeKey, list);
    };
    addTo('toolProficiencies', g.tools, 'tools');
    addTo('featLanguages', g.languages, 'languages');
    addTo('featArmorProf', g.armor, 'armor');
    addTo('featWeaponProf', g.weapons, 'weapons');
    addTo('resistances', g.resist, 'resist');
    if (g.options.length) {
      const picks = { ...(get('optionalPicks') || {}) };
      picks[`Feat:${feat.name}`] = g.options;
      set('optionalPicks', picks);
      did.options = g.options;
      if (feat.name === 'Metamagic Adept') entry.customChoices = g.options;
    }
    if (g.styles.length) {
      const feats = [...(get('feats') || [])];
      g.styles.forEach(style => { if (!feats.some(f => this.nameOf(f) === style)) { feats.push(style); note('styles', style); } });
      set('feats', feats);
    }
    const attack = FEAT_TABLE[feat.name]?.attack;
    if (attack) {
      const attacks = [...(get('attacks') || [])];
      if (!attacks.some(a => a.name === attack.name)) {
        attacks.push({ ...attack, _src: feat.name });
        set('attacks', attacks);
        did.attack = attack.name;
      }
    }
    if (g.spellAbility) entry.spellAbility = g.spellAbility;
    entry.granted = did;
    return entry;
  },

  undo(entry, get, set) {
    const did = entry?.granted;
    if (!did) return;
    if (did.ability) set(did.ability, (parseInt(get(did.ability)) || 10) - 1);
    (did.skills || []).forEach(k => set(`skillProf_${k}`, false));
    (did.expertise || []).forEach(k => set(`skillExpert_${k}`, false));
    (did.saves || []).forEach(k => set(`saveProf_${k}`, false));
    const dropFrom = (storeKey, values) => {
      if (!values?.length) return;
      const gone = new Set(values.map(v => String(v).toLowerCase()));
      set(storeKey, (get(storeKey) || []).filter(x => !gone.has(String(x).toLowerCase())));
    };
    dropFrom('toolProficiencies', did.tools);
    dropFrom('featLanguages', did.languages);
    dropFrom('featArmorProf', did.armor);
    dropFrom('featWeaponProf', did.weapons);
    dropFrom('resistances', did.resist);
    if (did.options) {
      const picks = { ...(get('optionalPicks') || {}) };
      delete picks[`Feat:${entry.name}`];
      set('optionalPicks', picks);
    }
    if (did.styles) set('feats', (get('feats') || []).filter(f => !did.styles.includes(this.nameOf(f))));
    if (did.attack) set('attacks', (get('attacks') || []).filter(a => a.name !== did.attack));
  },

  // Rebuilds the spells feats give, keeping everything else on the list.
  syncSpells(get, set) {
    const list = (get('charSpells') || []).filter(s => !s.featSource);
    (get('feats') || []).forEach(entry => {
      const feat = this.find(this.nameOf(entry));
      if (!feat) return;
      this.grantsOf(feat, entry.choices).spells.forEach(({ name }) => {
        const spell = DndData.spells.find(s => s.name.toLowerCase() === name.toLowerCase());
        if (!spell || list.some(s => s.name.toLowerCase() === spell.name.toLowerCase())) return;
        list.push({
          name: spell.name, level: spell.level, prepared: true, featSource: feat.name,
          ...(entry.spellAbility && { featSpellAbility: entry.spellAbility }),
        });
      });
    });
    set('charSpells', list);
  },

  // Tough adds to hit points as levels pass, so what it added is tracked apart.
  syncHitPoints(data, get, set) {
    const level = this.characterOf(data).level;
    const target = (get('feats') || []).reduce((sum, entry) => sum + (FEAT_TABLE[this.nameOf(entry)]?.hpPerLevel || 0) * level, 0);
    const delta = target - (parseInt(get('featHpBonus')) || 0);
    if (!delta) return 0;
    set('featHpBonus', target);
    set('hpMax', (parseInt(get('hpMax')) || 0) + delta);
    const current = (parseInt(get('hpCurrent')) || 0) + delta;
    set('hpCurrent', Math.max(0, current));
    return delta;
  },

  // Bonuses from feats held, for the sheet's totals.
  sheetEffects(feats) {
    const fx = { speed: [], passivePerception: 0, passiveInvestigation: 0, mediumDexCap: 2, unarmoredBase: 0, hitDieFloor: false, darkvision: 0 };
    (feats || []).forEach(entry => {
      const name = this.nameOf(entry);
      const rule = FEAT_TABLE[name];
      if (rule?.speed) fx.speed.push({ name, value: rule.speed });
      if (rule?.passivePerception) fx.passivePerception += rule.passivePerception;
      if (rule?.passiveInvestigation) fx.passiveInvestigation += rule.passiveInvestigation;
      if (rule?.mediumDexCap) fx.mediumDexCap = Math.max(fx.mediumDexCap, rule.mediumDexCap);
      if (rule?.unarmoredBase) fx.unarmoredBase = Math.max(fx.unarmoredBase, rule.unarmoredBase);
      if (rule?.hitDieFloor) fx.hitDieFloor = true;
      const dark = this.find(name)?.bonusSenses?.find(s => s.darkvision)?.darkvision;
      if (dark) fx.darkvision += dark;
    });
    return fx;
  },

  // Short words for what a feat gives, for comparing feats in a list.
  tags(feat) {
    const tags = [];
    (feat.ability || []).forEach(a => {
      const from = a.choose ? a.choose.from : Object.keys(a).filter(k => FEAT_ABILITY_NAMES[k]);
      tags.push(from.length === 6 ? '+1 any ability' : `+1 ${from.map(ab => ab.toUpperCase()).join('/')}`);
    });
    if (feat.skillProficiencies || feat.skillToolLanguageProficiencies) tags.push('Skills');
    if (feat.expertise) tags.push('Expertise');
    if (feat.toolProficiencies) tags.push('Tool');
    if (feat.languageProficiencies) tags.push('Language');
    if (feat.armorProficiencies) tags.push('Armor');
    if (feat.weaponProficiencies) tags.push('Weapons');
    if (feat.savingThrowProficiencies) tags.push('Save');
    if (feat.resist) tags.push('Resistance');
    if (feat.bonusSenses) tags.push('Darkvision');
    if (feat.additionalSpells) tags.push('Spells');
    return tags;
  },

  // What was picked, for the feat's card.
  summary(entry) {
    const feat = this.find(this.nameOf(entry));
    if (!feat) return [];
    const g = this.grantsOf(feat, entry?.choices);
    const out = [];
    if (entry?.choices?.set?.[0]) out.push(this._setLabel({ name: entry.choices.set[0], fixed: this._activeSet(feat, entry.choices)?.fixed || [] }));
    if (g.ability) out.push(`+1 ${FEAT_ABILITY_NAMES[g.ability]}`);
    g.skills.forEach(k => out.push(this.skillLabel(k)));
    g.expertise.forEach(k => out.push(`${this.skillLabel(k)} expertise`));
    g.saves.forEach(k => out.push(`${FEAT_ABILITY_NAMES[k]} saves`));
    g.tools.forEach(t => out.push(t));
    g.languages.forEach(l => out.push(l));
    g.armor.forEach(a => out.push(a === 'shields' ? 'Shields' : `${this._title(a)} armor`));
    g.weapons.forEach(w => out.push(this._title(w)));
    g.resist.forEach(r => out.push(`${this._title(r)} resistance`));
    if (g.darkvision) out.push(`Darkvision ${g.darkvision} ft.`);
    [...g.options, ...g.styles].forEach(o => out.push(o));
    (entry?.choices?.damage || []).forEach(d => out.push(d));
    g.spells.forEach(s => out.push(s.name));
    return out;
  },
};

/* ---- THE PICKER ----
   The same list and the same choices wherever a feat is taken. */
const FeatUI = {
  _esc(s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); },

  // Who can take what: { feat, locked, reason, note }. Feats held can't be taken again.
  _rows(char, ignorePrereqs) {
    return FeatRules.all().map(feat => {
      const pr = FeatRules.checkPrereqs(feat, char);
      const held = !FeatRules.isRepeatable(feat) && char.feats.some(f => FeatRules.nameOf(f).toLowerCase() === feat.name.toLowerCase());
      const locked = held || (!pr.met && !ignorePrereqs);
      return { feat, locked, reason: held ? 'You already have this feat' : (!pr.met ? pr.text : ''), note: pr.note };
    });
  },

  // opts: { char, selected, allowOverride, onSelect(feat) }. Open feats come first; closed
  // ones stay in the list, greyed, with what they need.
  renderPicker(host, opts) {
    const state = { query: '', ignore: false };
    host.innerHTML = `
      <div class="feat-picker">
        <input type="search" class="wiz-select feat-picker-search" placeholder="Search feats..." autocomplete="off">
        ${opts.allowOverride ? '<label class="feat-picker-override"><input type="checkbox"> Ignore prerequisites (homebrew)</label>' : ''}
        <div class="feat-picker-list" role="listbox" tabindex="0"></div>
      </div>`;
    const list = host.querySelector('.feat-picker-list');
    const draw = () => {
      const q = state.query.toLowerCase();
      const rows = this._rows(opts.char, state.ignore)
        .filter(r => !opts.only || opts.only.includes(r.feat.name))
        .filter(r => !q || r.feat.name.toLowerCase().includes(q));
      const ordered = [...rows.filter(r => !r.locked), ...rows.filter(r => r.locked)];
      list.innerHTML = ordered.length ? ordered.map(r => `
        <button type="button" class="feat-row${r.locked ? ' is-locked' : ''}${opts.selected === r.feat.name ? ' is-selected' : ''}" data-feat="${this._esc(r.feat.name)}"
          role="option" aria-selected="${opts.selected === r.feat.name}" ${r.locked ? 'aria-disabled="true"' : ''}>
          <span class="feat-row-main">
            <span class="feat-row-name">${this._esc(r.feat.name)}</span>
            <span class="feat-row-src">${this._esc(r.feat._src || r.feat.source)}</span>
          </span>
          <span class="feat-row-tags">${FeatRules.tags(r.feat).map(t => this._esc(t)).join(' · ')}</span>
          ${r.reason ? `<span class="feat-row-req">${this._esc(r.reason)}</span>` : ''}
          ${r.note && !r.locked ? `<span class="feat-row-note">${this._esc(r.note)}</span>` : ''}
        </button>`).join('') : '<div class="feat-picker-empty">No feats match.</div>';
    };
    host.querySelector('.feat-picker-search').addEventListener('input', e => { state.query = e.target.value; draw(); });
    host.querySelector('.feat-picker-override input')?.addEventListener('change', e => {
      state.ignore = e.target.checked;
      opts.onOverride?.(state.ignore);
      draw();
    });
    list.addEventListener('click', e => {
      const row = e.target.closest('.feat-row');
      if (!row || row.classList.contains('is-locked')) return;
      opts.selected = row.dataset.feat;
      draw();
      opts.onSelect(FeatRules.find(row.dataset.feat));
    });
    draw();
    return { redraw: draw };
  },

  // state: { chosen }, changed in place. Draws the feat's text and every choice it asks for.
  renderChoices(host, feat, state, char, onChange) {
    const draw = () => {
      state.chosen = FeatRules.normalize(feat, state.chosen || {}, char);
      const choices = FeatRules.getChoices(feat, state.chosen, char);
      const fixed = FeatRules.summary({ name: feat.name, choices: {} });
      host.innerHTML = `
        <div class="feat-detail">
          <div class="feat-detail-name">${this._esc(feat.name)} <span class="wiz-source">${this._esc(feat._src || feat.source)}</span></div>
          ${fixed.length ? `<div class="feat-detail-gives"><strong>You get:</strong> ${fixed.map(f => this._esc(f)).join(', ')}</div>` : ''}
          <div class="feat-detail-text">${typeof entriesToHtml === 'function' ? entriesToHtml(feat.entries) : ''}</div>
          ${choices.map(c => this._choiceHtml(c, state.chosen[c.key] || [])).join('')}
        </div>`;
      host.querySelectorAll('.feat-choice-select').forEach(sel => {
        sel.addEventListener('change', () => {
          const key = sel.dataset.key;
          const slots = [...(state.chosen[key] || [])];
          slots[parseInt(sel.dataset.slot)] = sel.value;
          state.chosen[key] = slots;
          // Spell picks belong to the list chosen above them.
          if (key === 'set') Object.keys(state.chosen).filter(k => /^spells\d/.test(k) || k === 'spellAbility').forEach(k => delete state.chosen[k]);
          // Expertise can't stay on a skill that's no longer held.
          if (key === 'skills' || key === 'mixed') {
            const open = FeatRules.getChoices(feat, state.chosen, char).find(c => c.key === 'expertise')?.options.map(o => o.value) || [];
            if (state.chosen.expertise) state.chosen.expertise = state.chosen.expertise.filter(v => open.includes(v));
          }
          draw();
          onChange?.();
        });
      });
    };
    draw();
    onChange?.();
  },

  _choiceHtml(choice, picks) {
    const slot = i => {
      const current = picks[i] || '';
      const others = picks.filter((p, j) => p && j !== i);
      const option = o => {
        const taken = others.includes(o.value);
        const closed = (o.disabled || taken) && o.value !== current;
        const why = taken ? 'already picked' : o.reason;
        return `<option value="${this._esc(o.value)}"${o.value === current ? ' selected' : ''}${closed ? ' disabled' : ''}>${this._esc(o.label)}${closed && why ? ` (${this._esc(why)})` : ''}</option>`;
      };
      const groups = [...new Set(choice.options.map(o => o.group).filter(Boolean))];
      const body = groups.length
        ? groups.map(g => `<optgroup label="${this._esc(g)}">${choice.options.filter(o => o.group === g).map(option).join('')}</optgroup>`).join('')
        : choice.options.map(option).join('');
      return `<select class="wiz-select feat-choice-select" data-key="${this._esc(choice.key)}" data-slot="${i}">
        <option value="">Choose...</option>${body}</select>`;
    };
    return `
      <div class="feat-choice">
        <div class="feat-choice-label">${this._esc(choice.label)}${choice.count > 1 ? ` (choose ${choice.count})` : ''}</div>
        ${Array.from({ length: choice.count }, (_, i) => slot(i)).join('')}
      </div>`;
  },

  // The whole thing in a window, for the sheet. `entry` changes an existing feat's choices;
  // `only` keeps the list to some feats (a background's), with `title` saying why.
  openModal({ char, entry, onConfirm, only = null, title = '' }) {
    document.querySelector('.feat-opts-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.className = 'feat-opts-overlay';
    const editing = !!entry;
    overlay.innerHTML = `
      <div class="feat-opts-modal feat-picker-modal" role="dialog" aria-modal="true">
        <h3 class="feat-picker-title">${editing ? `Change ${this._esc(entry.name)}` : this._esc(title || 'Add a Feat')}</h3>
        ${editing ? '' : '<div class="feat-modal-picker"></div>'}
        <div class="feat-modal-choices"></div>
        ${editing || only ? '' : `<div class="feat-custom-row">
          <input type="text" class="wiz-select feat-custom-name" placeholder="Or a feat of your own..." autocomplete="off">
          <button type="button" class="feat-opts-btn cancel feat-custom-add">Add custom</button>
        </div>`}
        <div class="feat-opts-actions">
          <button type="button" class="feat-opts-btn cancel feat-modal-cancel">Cancel</button>
          <button type="button" class="feat-opts-btn confirm feat-modal-confirm" disabled>${editing ? 'Save' : 'Add Feat'}</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const confirm = overlay.querySelector('.feat-modal-confirm');
    const choicesHost = overlay.querySelector('.feat-modal-choices');
    const state = { feat: null, chosen: {} };
    const refresh = () => { confirm.disabled = !state.feat || !FeatRules.isComplete(state.feat, state.chosen, char); };
    const show = feat => {
      state.feat = feat;
      state.chosen = editing ? { ...(entry.choices || {}) } : {};
      this.renderChoices(choicesHost, feat, state, char, refresh);
    };
    const close = () => overlay.remove();
    overlay.querySelector('.feat-modal-cancel').addEventListener('click', close);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    confirm.addEventListener('click', () => {
      onConfirm({ name: state.feat.name, choices: state.chosen });
      close();
    });
    overlay.querySelector('.feat-custom-add')?.addEventListener('click', () => {
      const name = overlay.querySelector('.feat-custom-name').value.trim();
      if (!name) return;
      onConfirm({ name, choices: {} });
      close();
    });
    if (editing) show(FeatRules.find(entry.name));
    else {
      // A background's feat comes with the background: what it needs is already met.
      this.renderPicker(overlay.querySelector('.feat-modal-picker'), { char, allowOverride: !only, only, onSelect: show });
      if (only?.length === 1 && FeatRules.find(only[0])) show(FeatRules.find(only[0]));
    }
    return overlay;
  },
};
