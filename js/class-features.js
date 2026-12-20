/* =============================================
   CLASS FEATURES
   What class and subclass features do to the sheet's numbers: initiative, saves, skills, speed,
   darkvision, saves against conditions, Reliable Talent's floor on the d20, the reactions that
   lessen damage, the damage a feature adds to an attack, a feature's weapon (Psychic Blades),
   and the languages and skills a feature lets you choose.

   It's worked out each time from the character's classes and levels, subclasses, the choices
   made and the optional features taken. Nothing here is stored, so a character made before a
   rule was added gets it when the sheet opens, and loses it again with the level that gave it.
   ============================================= */
'use strict';

window.ClassFeatures = {
  // Who has a feature: a class at a level; maybe a subclass, a feature picked in a subclass choice
  // (`pick`: Hunter's Prey and the like), or an optional feature taken (`optional`). An optional
  // feature that replaces it (`unless`) takes it away.
  RULES: [
    // ---- Barbarian ----
    // Speed: wear says what mustn't be worn (noHeavy: heavy armor; none: any armor or a shield).
    { name: 'Fast Movement', cls: 'Barbarian', level: 5, speed: 10, wear: 'noHeavy' },
    { name: 'Feral Instinct', cls: 'Barbarian', level: 7, initiativeAdvantage: true },
    // ---- Monk ----
    { name: 'Unarmored Movement', cls: 'Monk', level: 2, speed: c => (c.level >= 18 ? 30 : c.level >= 14 ? 25 : c.level >= 10 ? 20 : c.level >= 6 ? 15 : 10), wear: 'none' },
    { name: 'Purity of Body', cls: 'Monk', level: 10, defenses: [['Disease', 'imm'], ['Poisoned', 'imm']], damage: { immune: ['poison'] } },
    { name: 'Diamond Soul', cls: 'Monk', level: 14, saves: ['str', 'dex', 'con', 'int', 'wis', 'cha'] },
    // ---- Fighter ----
    // Elegant Courtier: Wisdom saves, or for someone who has them, Intelligence or Charisma (as Iron Mind);
    // and Wisdom on Persuasion checks.
    { name: 'Elegant Courtier', cls: 'Fighter', sub: 'Samurai', level: 7, ironMind: 'elegant-courtier', checks: { ability: 'cha', skill: 'persuasion', bonus: 'wis' } },
    { name: 'Guarded Mind', cls: 'Fighter', sub: 'Psi Warrior', level: 10, damage: { resist: ['psychic'] } },
    // ---- Cleric ----
    { name: 'Eyes of Night', cls: 'Cleric', sub: 'Twilight Domain', level: 1, darkvision: { set: 300 } },
    { name: 'Soul of the Forge', cls: 'Cleric', sub: 'Forge Domain', level: 6, damage: { resist: ['fire'] } },
    { name: 'Saint of Forge and Fire', cls: 'Cleric', sub: 'Forge Domain', level: 17, damage: { immune: ['fire'] } },
    // ---- Druid ----
    { name: "Nature's Ward", cls: 'Druid', sub: 'Circle of the Land', level: 10, defenses: [['Disease', 'imm'], ['Poisoned', 'imm']], damage: { immune: ['poison'] } },
    { name: 'Fungal Body', cls: 'Druid', sub: 'Circle of Spores', level: 14, defenses: [['Blinded', 'imm'], ['Deafened', 'imm'], ['Frightened', 'imm'], ['Poisoned', 'imm']] },
    // ---- Sorcerer ----
    { name: 'Eyes of the Dark', cls: 'Sorcerer', sub: 'Shadow Magic', level: 1, darkvision: { set: 120 } },
    { name: 'Heart of the Storm', cls: 'Sorcerer', sub: 'Storm Sorcery', level: 6, damage: { resist: ['lightning', 'thunder'] } },
    { name: 'Psychic Defenses', cls: 'Sorcerer', sub: 'Aberrant Mind', level: 6, damage: { resist: ['psychic'] } },
    { name: 'Fire in the Veins', cls: 'Sorcerer', sub: 'Pyromancer (PSK)', level: 6, damage: { resist: ['fire'] } },
    { name: 'Lunar Empowerment', cls: 'Sorcerer', sub: 'Lunar Sorcery', level: 14, damage: { resist: ['necrotic', 'radiant'] } },
    // ---- Warlock ----
    { name: 'Gift of the Sea', cls: 'Warlock', sub: 'The Fathomless', level: 1, swim: 40 },
    { name: 'Oceanic Soul', cls: 'Warlock', sub: 'The Fathomless', level: 6, damage: { resist: ['cold'] } },
    { name: 'Radiant Soul', cls: 'Warlock', sub: 'The Celestial', level: 6, damage: { resist: ['radiant'] } },
    { name: 'Beguiling Defenses', cls: 'Warlock', sub: 'The Archfey', level: 10, defenses: [['Charmed', 'imm']] },
    { name: 'Necrotic Husk', cls: 'Warlock', sub: 'The Undead', level: 10, damage: { resist: ['necrotic'] } },
    // ---- Wizard ----
    { name: 'Tactical Wit', cls: 'Wizard', sub: 'War Magic', level: 2, initiative: 'int' },
    { name: 'Temporal Awareness', cls: 'Wizard', sub: 'Chronurgy Magic', level: 2, initiative: 'int' },
    { name: 'Inured to Undeath', cls: 'Wizard', sub: 'School of Necromancy', level: 10, damage: { resist: ['necrotic'] } },
    // ---- Artificer ----
    { name: 'Chemical Mastery', cls: 'Artificer', sub: 'Alchemist', level: 15, defenses: [['Poisoned', 'imm']], damage: { resist: ['acid', 'poison'] } },
    // ---- Ranger ----
    { name: 'Roving', cls: 'Ranger', level: 6, optional: 'Deft Explorer', speed: 5, climbSwim: true },
    { name: 'Dread Ambusher', cls: 'Ranger', sub: 'Gloom Stalker', level: 3, initiative: 'wis' },
    { name: 'Umbral Sight', cls: 'Ranger', sub: 'Gloom Stalker', level: 3, darkvision: { none: 60, more: 30 } },
    { name: 'Iron Mind', cls: 'Ranger', sub: 'Gloom Stalker', level: 7, ironMind: 'iron-mind' },
    { name: 'Steel Will', cls: 'Ranger', sub: 'Hunter', level: 7, pick: ['defensive-tactics', 'Steel Will'], defenses: [['Frightened', 'adv']] },
    { name: 'Uncanny Dodge', cls: 'Ranger', sub: 'Hunter', level: 15, pick: ['superior-hunters-defense', 'Uncanny Dodge'], reaction: 'halve' },
    { name: 'Otherworldly Glamour', cls: 'Ranger', sub: 'Fey Wanderer', level: 3, checks: { ability: 'cha', bonus: 'wis', min: 1 }, skillPick: 'otherworldly-glamour' },
    { name: 'Beguiling Twist', cls: 'Ranger', sub: 'Fey Wanderer', level: 7, defenses: [['Charmed', 'adv'], ['Frightened', 'adv']] },
    { name: 'Spectral Defense', cls: 'Ranger', sub: 'Horizon Walker', level: 15, reaction: 'resist' },
    { name: 'Swarming Dispersal', cls: 'Ranger', sub: 'Swarmkeeper', level: 15, reaction: 'resist', uses: 'Swarming Dispersal' },
    // ---- Rogue ----
    { name: 'Uncanny Dodge', cls: 'Rogue', level: 5, reaction: 'halve' },
    { name: 'Reliable Talent', cls: 'Rogue', level: 11, reliable: true },
    { name: 'Slippery Mind', cls: 'Rogue', level: 15, saves: ['wis'] },
    { name: 'Rakish Audacity', cls: 'Rogue', sub: 'Swashbuckler', level: 3, initiative: 'cha' },
    { name: 'Survivalist', cls: 'Rogue', sub: 'Scout', level: 3, skills: { nature: 2, survival: 2 } },
    { name: 'Superior Mobility', cls: 'Rogue', sub: 'Scout', level: 9, speed: 10 },
    { name: 'Ambush Master', cls: 'Rogue', sub: 'Scout', level: 13, initiativeAdvantage: true },
    // Not seeing the target doesn't give disadvantage on the attack (Blinded's does, otherwise).
    { name: 'Feral Senses', cls: 'Ranger', level: 18, attackIgnores: ['Blinded'] },
    // ---- Paladin ----
    { name: 'Divine Health', cls: 'Paladin', level: 3, defenses: [['Disease', 'imm']] },
    // Your Charisma modifier (at least +1) on every save, while you're conscious.
    { name: 'Aura of Protection', cls: 'Paladin', level: 6, saveBonus: { ability: 'cha', min: 1 } },
    { name: 'Aura of Courage', cls: 'Paladin', level: 10, defenses: [['Frightened', 'imm']] },
    { name: 'Aura of Devotion', cls: 'Paladin', sub: 'Oath of Devotion', level: 7, defenses: [['Charmed', 'imm']] },
    { name: 'Aura of Alacrity', cls: 'Paladin', sub: 'Oath of Glory', level: 7, speed: 10 },
    // Your proficiency bonus on initiative (and your allies' in the aura).
    { name: 'Aura of the Sentinel', cls: 'Paladin', sub: 'Oath of the Watchers', level: 7, initiative: 'pb' },
    // Every hit with a melee weapon: rolled beside the weapon's damage, as radiant.
    { name: 'Improved Divine Smite', cls: 'Paladin', level: 11, meleeDamage: { dice: '1d8', type: 'radiant' } },
    { name: 'Unyielding Spirit', cls: 'Paladin', sub: 'Oath of the Crown', level: 15, defenses: [['Paralyzed', 'adv'], ['Stunned', 'adv']] },
  ],

  // What applies only at the moment: tracking your favored enemy, moving no more than half your speed.
  // The sheet can't know, so a roll it could apply to asks first. Which rolls: skills by key, checks
  // with an ability (skillOnly: only skill checks), saves by ability ('all' for every one). What it
  // gives: advantage (adv), proficiency doubled on a skill you're proficient in (double), a die to
  // add (dice), or a least the d20 counts as (floor). when() says the moment, as the question shows it.
  SITUATIONAL: [
    { name: 'Danger Sense', cls: 'Barbarian', level: 2, adv: true, saves: ['dex'],
      when: () => 'Against an effect you can see, such as a trap or a spell (not while blinded, deafened, or incapacitated)' },
    { name: 'Favored Enemy', cls: 'Ranger', level: 1, unless: 'Favored Foe', adv: true, skills: ['survival'],
      when: x => `Tracking ${ClassFeatures._chosen(x, 'favoredEnemies', 'your favored enemies')}` },
    { name: 'Favored Enemy', cls: 'Ranger', level: 1, unless: 'Favored Foe', adv: true, abilities: ['int'],
      when: x => `Recalling information about ${ClassFeatures._chosen(x, 'favoredEnemies', 'your favored enemies')}` },
    { name: 'Natural Explorer', cls: 'Ranger', level: 1, unless: 'Deft Explorer', double: true, abilities: ['int', 'wis'], skillOnly: true,
      when: x => `About your favored terrain${ClassFeatures._chosen(x, 'favoredTerrains', '') ? ` (${ClassFeatures._chosen(x, 'favoredTerrains', '')})` : ''}` },
    { name: "Land's Stride", cls: 'Ranger', level: 8, adv: true, saves: ['str', 'dex'],
      when: () => 'Against plants made or moved by magic to hold you back, like Entangle' },
    { name: 'Supernatural Defense', cls: 'Ranger', sub: 'Monster Slayer', level: 7, dice: '1d6', saves: 'all', skills: ['athletics', 'acrobatics'],
      when: () => 'Against the target of your Slayer\'s Prey (a save it forces, or escaping its grapple)' },
    { name: 'Supreme Sneak', cls: 'Rogue', sub: 'Thief', level: 9, adv: true, skills: ['stealth'],
      when: () => 'You move no more than half your speed this turn' },
    { name: 'Steady Eye', cls: 'Rogue', sub: 'Inquisitive', level: 9, adv: true, skills: ['perception', 'investigation'],
      when: () => 'You move no more than half your speed this turn' },
    { name: 'Ear for Deceit', cls: 'Rogue', sub: 'Inquisitive', level: 3, floor: 8, skills: ['insight'],
      when: () => 'Telling whether a creature is lying' },
    { name: 'Elegant Maneuver', cls: 'Rogue', sub: 'Swashbuckler', level: 13, adv: true, skills: ['acrobatics', 'athletics'],
      when: () => 'You used your bonus action for it this turn' },
  ],

  // Choices a class feature asks for (a subclass's are in its content pack). Kept with the
  // subclass choices, under "Class::id". `none` offers None, for a favored enemy that doesn't speak.
  CHOICES: [
    { id: 'favored-enemy-language-1', title: 'Favored Enemy', cls: 'Ranger', level: 1, unless: 'Favored Foe', count: 1, languages: true, none: true,
      label: 'Choose a language your favored enemy speaks. If it speaks none, choose None.' },
    { id: 'favored-enemy-language-6', title: 'Favored Enemy', cls: 'Ranger', level: 6, unless: 'Favored Foe', count: 1, languages: true, none: true,
      label: 'Choose a language your second favored enemy speaks. If it speaks none, choose None.' },
    { id: 'favored-enemy-language-14', title: 'Favored Enemy', cls: 'Ranger', level: 14, unless: 'Favored Foe', count: 1, languages: true, none: true,
      label: 'Choose a language your third favored enemy speaks. If it speaks none, choose None.' },
    { id: 'canny-skill', title: 'Canny', cls: 'Ranger', level: 1, optional: 'Deft Explorer', count: 1, skills: true,
      label: 'Choose one of your skill proficiencies. Your proficiency bonus is doubled for checks with it.' },
    { id: 'canny-languages', title: 'Canny', cls: 'Ranger', level: 1, optional: 'Deft Explorer', count: 2, languages: true,
      label: 'Choose two languages to speak, read and write.' },
  ],

  // Extra damage a feature adds to a weapon attack: a switch on the attacks it fits, like Sneak
  // Attack's. `dice` is worked out from the class entry; `flat` is an ability whose modifier adds.
  ATTACK_SWITCHES: [
    { key: 'cf-favored-foe', feat: 'Favored Foe', cls: 'Ranger', level: 1, optional: 'Favored Foe', dice: c => (c.level >= 14 ? '1d8' : c.level >= 6 ? '1d6' : '1d4'),
      does: 'The first time on each of your turns that you hit the creature you marked as your favored foe, it takes extra damage.',
      rule: 'Marking a creature you hit uses one Favored Foe and your concentration, for up to a minute.' },
    { key: 'cf-colossus', feat: 'Colossus Slayer', cls: 'Ranger', sub: 'Hunter', level: 3, pick: ['hunters-prey', 'Colossus Slayer'], dice: () => '1d8',
      does: 'When you hit a creature that is below its hit point maximum, it takes an extra 1d8 damage.', rule: 'A weapon attack, once a turn.' },
    { key: 'cf-dread', feat: 'Dread Ambusher', cls: 'Ranger', sub: 'Gloom Stalker', level: 3, dice: () => '1d8', once: 'That attack only',
      does: 'On the first turn of each combat, the Attack action gives you one more weapon attack. If it hits, it deals an extra 1d8 damage.',
      rule: 'Only that extra attack, on your first turn of a combat.' },
    { key: 'cf-planar', feat: 'Planar Warrior', cls: 'Ranger', sub: 'Horizon Walker', level: 3, dice: c => (c.level >= 11 ? '2d8' : '1d8'), type: 'force',
      does: 'Choose a creature with a bonus action. The next time you hit it this turn with a weapon attack, all its damage becomes force damage, and it takes extra force damage.',
      rule: 'Its damage type here stays the weapon\'s: it all counts as force.' },
    { key: 'cf-slayer', feat: "Slayer's Prey", cls: 'Ranger', sub: 'Monster Slayer', level: 3, dice: () => '1d6',
      does: 'The first time each turn you hit the creature you designated with a bonus action, it takes an extra 1d6 damage.', rule: 'A weapon attack against your prey.' },
    { key: 'cf-dreadful', feat: 'Dreadful Strikes', cls: 'Ranger', sub: 'Fey Wanderer', level: 3, dice: c => (c.level >= 11 ? '1d6' : '1d4'), type: 'psychic',
      does: 'When you hit a creature with a weapon, you can deal it extra psychic damage.', rule: 'A creature can take it only once per turn.' },
    { key: 'cf-swarm', feat: 'Gathered Swarm', cls: 'Ranger', sub: 'Swarmkeeper', level: 3, dice: c => (c.level >= 11 ? '1d8' : '1d6'), type: 'piercing',
      does: 'Once on each of your turns, after you hit a creature, your swarm can deal it extra piercing damage (or move it, or move you).', rule: 'Any attack, once a turn.' },
    { key: 'cf-foe-slayer', feat: 'Foe Slayer', cls: 'Ranger', level: 20, flat: 'wis',
      does: 'Once on each of your turns, add your Wisdom modifier to the attack roll or the damage roll of an attack against one of your favored enemies.',
      rule: 'Here it adds to the damage. To add it to the attack roll instead, add it yourself before you know if you hit.' },
    { key: 'cf-eye-weakness', feat: 'Eye for Weakness', cls: 'Rogue', sub: 'Inquisitive', level: 17, dice: () => '3d6', fits: w => w.finesse || w.ranged,
      does: 'While your Insightful Fighting applies to a creature, your Sneak Attack deals an extra 3d6 to it.', rule: 'With Sneak Attack, on the creature you read.' },
  ],

  // Advantage on an attack that a feature gives at the moment: a switch, like the extra damage.
  ATTACK_ADVANTAGE: [
    { key: 'cf-assassinate', feat: 'Assassinate', cls: 'Rogue', sub: 'Assassin', level: 3, once: 'Until it has acted',
      does: 'Advantage on attack rolls against a creature that hasn\'t taken a turn in the combat yet. A hit on a surprised creature is a critical hit.',
      rule: 'Only while the target hasn\'t acted. Mark a hit on a surprised creature as a critical yourself.' },
    { key: 'cf-steady-aim', feat: 'Steady Aim', cls: 'Rogue', level: 3, optional: 'Steady Aim', once: 'Your next attack',
      does: 'As a bonus action, advantage on your next attack roll this turn.', rule: 'Only if you haven\'t moved this turn, and your speed is 0 until it ends.' },
    { key: 'cf-versatile', feat: 'Versatile Trickster', cls: 'Rogue', sub: 'Arcane Trickster', level: 13, once: 'This turn',
      does: 'As a bonus action, advantage on attack rolls this turn against a creature within 5 feet of your Mage Hand.', rule: 'The creature must be within 5 feet of the hand.' },
    { key: 'cf-ambush', feat: 'Ambush Master', cls: 'Rogue', sub: 'Scout', level: 13, once: 'Until your next turn',
      does: 'The first creature you hit in the first round of a combat: attack rolls against it have advantage until the start of your next turn.', rule: 'Only against that creature.' },
  ],

  // A feature's own weapon: offered in the attack list, and known to the attack rows.
  WEAPONS: [
    { name: 'Psychic Blades', cls: 'Rogue', sub: 'Soulknife', level: 3, dice: '1d6', type: 'Psychic', finesse: true, thrown: true, range: { normal: 60, long: 120 } },
    { name: 'Psychic Blade (bonus action)', cls: 'Rogue', sub: 'Soulknife', level: 3, dice: '1d4', type: 'Psychic', finesse: true, thrown: true, range: { normal: 60, long: 120 } },
  ],

  ABILITY_NAMES: { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma', pb: 'Proficiency bonus' },

  // Whether what's worn lets a rule apply: noHeavy (no heavy armor), none (no armor and no shield).
  _wearOk(rule, x) {
    if (!rule.wear) return true;
    const worn = x.armor || { body: null, shield: false };
    if (rule.wear === 'noHeavy') return worn.body !== 'HA';
    if (rule.wear === 'none') return !worn.body && !worn.shield;
    return true;
  },

  // The character, from the sheet unless given (the tests give one).
  _ctx(ctx) {
    if (ctx) return ctx;
    return {
      classes: Sheet._characterClasses(),
      lv: (key, fallback) => Sheet.lv(key, fallback),
      mod: ab => Sheet.getEffectiveMod(ab),
      get pb() { return typeof Sheet._totalProfBonus === 'function' ? Sheet._totalProfBonus() : 2; },
      // What's worn: the equipped body armor's kind (LA, MA, HA) or null, and whether a shield is.
      get armor() {
        const inv = Sheet.lv('inventory', []) || [];
        const body = inv.find(i => i.equipped && i.category === 'armor' && !Sheet._isShield(i));
        return { body: body ? (String(body.typeCode || '').toUpperCase() || 'LA') : null, shield: inv.some(i => i.equipped && Sheet._isShield(i)) };
      },
      // The saves the first class gives, and those feats give (Resilient), looked up when asked.
      get primarySaves() {
        const primary = Sheet.lv('charClass', '');
        return (primary && typeof getClassInfo === 'function' ? getClassInfo(primary)?.savingThrows : null) || [];
      },
      get featSaves() {
        if (typeof FeatRules === 'undefined') return [];
        return (Sheet.lv('feats', []) || []).flatMap(f => {
          const feat = FeatRules.find(typeof f === 'string' ? f : f?.name);
          try { return feat ? FeatRules.grantsOf(feat, f?.choices).saves : []; } catch { return []; }
        });
      },
    };
  },

  choiceKey(cls, id) { return `${cls}::${id}`; },
  _subKey(c, id) { return `${c.className}:${c.subclassName}:${id}`; },

  // Does this class entry ({ className, level, subclassName }) have the rule?
  _has(rule, c, x) {
    if (c.className !== rule.cls || c.level < rule.level) return false;
    if (rule.sub && c.subclassName !== rule.sub) return false;
    const taken = x.lv('optionalFeatures', []) || [];
    if (rule.optional && !taken.includes(rule.optional)) return false;
    if (rule.unless && taken.includes(rule.unless)) return false;
    if (rule.pick && (x.lv('subclassChoices', {}) || {})[this._subKey(c, rule.pick[0])] !== rule.pick[1]) return false;
    return true;
  },

  // Every rule the character has, each with the class entry that gives it.
  active(ctx) {
    const x = this._ctx(ctx);
    const out = [];
    x.classes.forEach(c => this.RULES.forEach(r => { if (this._has(r, c, x)) out.push({ ...r, c }); }));
    return out;
  },

  // Wisdom saves from something other than Iron Mind: the first class, a feat, or Slippery Mind.
  wisSaveElsewhere(ctx) {
    const x = this._ctx(ctx);
    return x.primarySaves.includes('wis') || x.featSaves.includes('wis') || this.active(x).some(r => (r.saves || []).includes('wis'));
  },

  _skill(fx, key, level, from) {
    const k = String(key || '').toLowerCase().replace(/\s+/g, '_');
    if (!k) return;
    const was = fx.skills[k];
    if (!was || level > was.level) fx.skills[k] = { level, from };
  },

  // Everything the features add up to.
  effects(ctx) {
    const x = this._ctx(ctx);
    const choices = x.lv('subclassChoices', {}) || {};
    const fx = { initiative: [], initiativeAdvantage: [], saves: {}, saveBonus: [], skills: {}, checks: [], speed: [], climbSwim: [], swim: [], darkvision: null, defenses: [], damage: { resist: [], immune: [] }, reliable: null, reactions: [], languages: [], attackIgnores: [], meleeDamage: [] };
    const value = ab => (ab === 'pb' ? x.pb : x.mod(ab));
    const rules = this.active(x);
    rules.forEach(r => {
      if (r.saveBonus && !fx.saveBonus.some(b => b.label === r.name)) {
        const { ability, min } = r.saveBonus;
        fx.saveBonus.push({ label: r.name, value: Math.max(min ?? -Infinity, x.mod(ability)), note: `${this.ABILITY_NAMES[ability]} modifier${min ? `, at least +${min}` : ''}, while you're conscious` });
      }
      if (r.meleeDamage && !fx.meleeDamage.some(m => m.name === r.name)) fx.meleeDamage.push({ name: r.name, ...r.meleeDamage });
      if (r.initiative && !fx.initiative.some(i => i.label === r.name)) fx.initiative.push({ label: r.name, value: value(r.initiative), note: `${this.ABILITY_NAMES[r.initiative]}${r.initiative === 'pb' ? '' : ' modifier'} (${r.sub || r.cls})` });
      if (r.initiativeAdvantage && !fx.initiativeAdvantage.includes(r.name)) fx.initiativeAdvantage.push(r.name);
      (r.saves || []).forEach(ab => { fx.saves[ab] ??= r.name; });
      Object.entries(r.skills || {}).forEach(([k, level]) => this._skill(fx, k, level, r.name));
      if (r.skillPick) { const picked = choices[this._subKey(r.c, r.skillPick)]; if (picked) this._skill(fx, picked, 1, r.name); }
      if (r.checks && !fx.checks.some(c => c.label === r.name)) fx.checks.push({ ability: r.checks.ability, skill: r.checks.skill || null, value: Math.max(r.checks.min ?? -Infinity, x.mod(r.checks.bonus)), label: r.name, note: `${this.ABILITY_NAMES[r.checks.bonus]} modifier${r.checks.min ? `, at least +${r.checks.min}` : ''}` });
      // Speed: a number, or one that grows with the class's level (Unarmored Movement), while what's worn allows.
      if (r.speed && this._wearOk(r, x) && !fx.speed.some(sp => sp.name === r.name)) fx.speed.push({ name: r.name, value: typeof r.speed === 'function' ? r.speed(r.c) : r.speed });
      if (r.swim && !fx.swim.some(sw => sw.name === r.name)) fx.swim.push({ name: r.name, value: r.swim });
      ['resist', 'immune'].forEach(kind => (r.damage?.[kind] || []).forEach(type => {
        if (!fx.damage[kind].some(d => d.type === type)) fx.damage[kind].push({ type, name: r.name });
      }));
      if (r.climbSwim) fx.climbSwim.push(r.name);
      // Darkvision: more for someone who has it (Umbral Sight), or a range that's the least it is (Eyes of Night).
      if (r.darkvision && !(fx.darkvision?.set && r.darkvision.set && fx.darkvision.set >= r.darkvision.set)) fx.darkvision = { ...r.darkvision, name: r.name };
      (r.defenses || []).forEach(([cond, kind]) => { if (!fx.defenses.some(d => d.cond === cond && d.kind === kind && d.name === r.name)) fx.defenses.push({ cond, kind, name: r.name }); });
      if (r.reliable) fx.reliable = r.name;
      if (r.reaction && !fx.reactions.some(q => q.name === r.name)) fx.reactions.push({ name: r.name, kind: r.reaction, uses: r.uses || null });
      (r.attackIgnores || []).forEach(cond => fx.attackIgnores.push({ cond, name: r.name }));
    });
    // Iron Mind and Elegant Courtier: Wisdom saves, or, for someone who has them already, Intelligence
    // or Charisma, as chosen (the rule names its choice).
    rules.filter(r => r.ironMind).forEach(r => {
      if (!this.wisSaveElsewhere(x)) { fx.saves.wis ??= r.name; return; }
      const ab = { Intelligence: 'int', Charisma: 'cha' }[choices[this._subKey(r.c, r.ironMind)]];
      if (ab) fx.saves[ab] ??= r.name;
    });
    // What was chosen for a class feature (Canny), and languages chosen for a subclass's (Master of Intrigue).
    this._heldClassChoices(x).forEach(({ choice, key, value }) => {
      const list = [].concat(value || []).filter(v => v && v !== 'None');
      if (choice.skills) list.forEach(k => this._skill(fx, k, 2, choice.title));
      if (choice.languages) list.forEach(name => fx.languages.push({ name, from: choice.title, key }));
    });
    x.classes.forEach(c => {
      const pack = typeof ContentPacks !== 'undefined' && c.subclassName ? ContentPacks.get(c.className, c.subclassName) : null;
      (pack?.choices || []).filter(ch => ch.languages && c.level >= ch.level).forEach(ch => {
        [].concat(choices[this._subKey(c, ch.id)] || []).filter(v => v && v !== 'None').forEach(name => fx.languages.push({ name, from: ch.title || c.subclassName, key: this._subKey(c, ch.id) }));
      });
    });
    return fx;
  },

  // Class choices this character has reached, and what they hold (undefined when not yet made).
  _reachedClassChoices(x) {
    const taken = x.lv('optionalFeatures', []) || [];
    const saved = x.lv('subclassChoices', {}) || {};
    return this.CHOICES.filter(ch => x.classes.some(c => c.className === ch.cls && c.level >= ch.level)
      && (!ch.optional || taken.includes(ch.optional)) && (!ch.unless || !taken.includes(ch.unless)))
      .map(choice => ({ choice, key: this.choiceKey(choice.cls, choice.id), value: saved[this.choiceKey(choice.cls, choice.id)] }));
  },
  _heldClassChoices(x) { return this._reachedClassChoices(x).filter(h => h.value !== undefined); },

  // Class choices still to make, shaped like a subclass choice for the sheet's pick window.
  pendingChoices(ctx) {
    return this._reachedClassChoices(this._ctx(ctx)).filter(h => h.value === undefined)
      .map(({ choice, key }) => ({ key, choice, pack: { className: choice.cls, name: '' } }));
  },

  // The damage switches this character's features add to attacks.
  attackSwitches(ctx) {
    const x = this._ctx(ctx);
    const out = [];
    x.classes.forEach(c => this.ATTACK_ADVANTAGE.forEach(s => {
      if (!this._has(s, c, x) || out.some(o => o.key === s.key)) return;
      out.push({ key: s.key, feat: s.feat, adv: true, dice: '', type: '', damage: 0, once: s.once, classFeature: true, fits: () => true, does: s.does, rule: s.rule,
        onText: 'The attack roll here has advantage. Switch it off once it no longer applies.' });
    }));
    x.classes.forEach(c => this.ATTACK_SWITCHES.forEach(s => {
      if (!this._has(s, c, x) || out.some(o => o.key === s.key)) return;
      const dice = s.dice ? s.dice(c) : '';
      const damage = s.flat ? x.mod(s.flat) : 0;
      if (!dice && damage <= 0) return;
      out.push({
        key: s.key, feat: s.feat, dice, type: s.type || '', damage, once: s.once || 'Once a turn', classFeature: true,
        fits: s.fits || (() => true), does: s.does, rule: s.rule,
        onText: `The damage here includes ${dice ? `the ${dice}${s.type ? ` ${s.type}` : ''}` : `your ${this.ABILITY_NAMES[s.flat]} modifier`}. Switch it off once you've used it.`,
      });
    }));
    return out;
  },

  // A list the player chose (favored enemies, terrains), as words, or the fallback.
  _chosen(x, key, fallback) {
    const list = (x.lv(key, []) || []).filter(Boolean);
    return list.length ? list.join(list.length > 2 ? ', ' : ' or ').replace(/, ([^,]+)$/, ', or $1') : fallback;
  },

  // What a moment's feature could do for this roll: rollType 'check' (with the ability and the skill,
  // if it's a skill check) or 'save' (with the ability). Each { name, when, adv, double, dice, floor }.
  situational(rollType, abilityKey, skillKey, ctx) {
    const x = this._ctx(ctx);
    const out = [];
    x.classes.forEach(c => this.SITUATIONAL.forEach(s => {
      if (!this._has(s, c, x)) return;
      const hit = rollType === 'save' ? (s.saves === 'all' || (s.saves || []).includes(abilityKey))
        : rollType === 'check' ? ((s.skills || []).includes(skillKey) || ((s.abilities || []).includes(abilityKey) && (!s.skillOnly || !!skillKey)))
        : false;
      if (!hit) return;
      const when = s.when(x);
      if (out.some(o => o.name === s.name && o.when === when)) return;
      out.push({ name: s.name, when, adv: !!s.adv, double: !!s.double, dice: s.dice || '', floor: s.floor || 0 });
    }));
    return out;
  },

  // A feature's weapon this character has, by name; or all of them.
  weapons(ctx) {
    const x = this._ctx(ctx);
    return this.WEAPONS.filter(w => x.classes.some(c => this._has(w, c, x)));
  },
  weapon(name, ctx) {
    const low = String(name || '').trim().toLowerCase();
    return low ? this.weapons(ctx).find(w => w.name.toLowerCase() === low) || null : null;
  },
};
