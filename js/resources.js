/* =============================================
   CLASS, SPECIES & FEAT RESOURCE AUTO-POPULATION
   Defines resource tables for all classes and
   helper functions for wizard + level-up integration
   ============================================= */
'use strict';

window.ClassResources = {

  /* ================================================================
     RESOURCE DESCRIPTIONS — level-aware tooltips for limited resources.
     Each entry: { text, die?, dieAt? }
       text    : base description
       die     : if present, a die that scales with level
       dieAt   : array of { level, die } for scaling
     ================================================================ */
  RESOURCE_DESCRIPTIONS: {
    'Rage': {
      text: 'You can enter a Rage as a Bonus Action. While raging you have advantage on Strength checks and saving throws, gain a bonus to melee damage, and have resistance to Bludgeoning, Piercing, and Slashing damage. Rage lasts for 1 minute.',
      extra: [
        { level: 1, note: 'Rage damage at current level: +2' }, { level: 9, note: 'Rage damage at current level: +3' }, { level: 16, note: 'Rage damage at current level: +4' },
      ],
    },
    'Bardic Inspiration': {
      text: 'You can use a Bonus Action to inspire a creature within 60 feet that can hear you. It gains a Bardic Inspiration die it can add to one ability check, attack roll, or saving throw in the next 10 minutes.',
      extra: [
        { level: 1, note: 'Inspiration die at current level: d6' }, { level: 5, note: 'Inspiration die at current level: d8' },
        { level: 10, note: 'Inspiration die at current level: d10' }, { level: 15, note: 'Inspiration die at current level: d12' },
      ],
    },
    'Channel Divinity': {
      text: 'You can channel divine energy to fuel magical effects. Each option provided by your class or subclass explains how to use it. When you use your Channel Divinity, you choose which option to use, then must finish a Short or Long Rest to use it again.',
    },
    'Wild Shape': {
      text: 'As an action, you can magically assume the shape of a beast you have seen before. You can stay in beast shape for a number of hours equal to half your Druid level (rounded down). You regain expended uses when you finish a Short or Long Rest.',
    },
    'Second Wind': {
      text: 'On your turn, you can use a Bonus Action to regain Hit Points equal to 1d10 + your Fighter level.',
    },
    'Action Surge': {
      text: 'On your turn, you can take one additional action. Once used, you must finish a Short or Long Rest before using it again.',
    },
    'Indomitable': {
      text: 'You can reroll a saving throw that you fail. You must use the new roll.',
    },
    'Ki Points': {
      text: 'You have a pool of Ki Points used to fuel various Monk features like Flurry of Blows, Patient Defense, and Step of the Wind. You regain all expended Ki when you finish a Short or Long Rest, and must spend at least 30 minutes of the rest meditating to do so.',
    },
    'Lay on Hands': {
      text: 'You have a pool of healing power that replenishes on a Long Rest. As an action, you can touch a creature and restore Hit Points from this pool, or spend 5 points to cure a disease or neutralize a poison.',
    },
    'Sorcery Points': {
      text: `You can tap into the wellspring of magic within yourself. This wellspring is represented by Sorcery Points, which allow you to create a variety of magical effects. You gain more Sorcery Points as you reach higher levels, as shown in the Sorcerer Features table. You can't have more Sorcery Points than the number shown for your level. You regain all expended Sorcery Points when you finish a Long Rest.

<b>Converting Spell Slots to Sorcery Points.</b> As a Bonus Action, you can expend one spell slot and gain a number of Sorcery Points equal to the slot's level.

<b>Creating Spell Slots.</b> As a Bonus Action, you can transform unexpended Sorcery Points into one spell slot. You can create a spell slot no higher than level 5. Any spell slot you create with this feature vanishes when you finish a Long Rest.

<table style="width:100%;border-collapse:collapse;font-size:0.82em;margin-top:2px">
  <thead><tr style="border-bottom:1px solid var(--border)">
    <th style="text-align:left;padding:3px 8px 3px 0;color:var(--ink-faint)">Spell Slot Level</th>
    <th style="text-align:center;padding:3px 8px;color:var(--ink-faint)">Sorcery Point Cost</th>
  </tr></thead>
  <tbody>
    <tr><td style="padding:2px 8px 2px 0">1st</td><td style="text-align:center;padding:2px 8px">2</td></tr>
    <tr><td style="padding:2px 8px 2px 0">2nd</td><td style="text-align:center;padding:2px 8px">3</td></tr>
    <tr><td style="padding:2px 8px 2px 0">3rd</td><td style="text-align:center;padding:2px 8px">5</td></tr>
    <tr><td style="padding:2px 8px 2px 0">4th</td><td style="text-align:center;padding:2px 8px">6</td></tr>
    <tr><td style="padding:2px 8px 2px 0">5th</td><td style="text-align:center;padding:2px 8px">7</td></tr>
  </tbody>
</table>`,
    },
    'Superiority Dice': {
      text: 'You have Superiority Dice (d8s, upgrading to d10s at 10th and d12s at 18th level) used to fuel Battle Master Maneuvers. You add the die roll to the maneuver effect.',
      extra: [
        { level: 3, note: 'Superiority die at current level: d8' }, { level: 10, note: 'Superiority die at current level: d10' }, { level: 18, note: 'Superiority die at current level: d12' },
      ],
    },
    'Portent': {
      text: 'After a Long Rest, roll two d20s and record the numbers. You can replace any attack roll, saving throw, or ability check made by you or a creature you can see with one of these foretelling rolls.',
    },
    'Arcane Recovery': {
      text: 'Once per day when you finish a Short Rest, you can recover expended spell slots with a combined level equal to no more than half your Wizard level (rounded up). None of the slots can be 6th level or higher.',
    },
    'Tides of Chaos': {
      text: 'You can gain Advantage on one attack roll, ability check, or saving throw. Once used, you must finish a Long Rest before using again — unless you trigger a Wild Magic Surge.',
    },
    'Luck Points': {
      text: 'You have Luck Points you can spend to roll an additional d20 on an attack roll, ability check, or saving throw — then choose which d20 to use. You can also spend a point when attacked to roll a d20; if higher than the attack roll, the attack misses.',
    },
    'Breath Weapon': {
      text: 'You can use your Breath Weapon as an action. Each creature in the area must make a saving throw. The damage and area are determined by your Draconic Ancestry.',
    },
    'Relentless Endurance': {
      text: 'When you are reduced to 0 Hit Points but not killed outright, you drop to 1 Hit Point instead.',
    },
    'Starlight Step': {
      text: 'As a Bonus Action, you can magically teleport up to 30 feet to an unoccupied space you can see.',
    },
    'Astral Trance': {
      text: "You don't need to sleep, and magic can't put you to sleep. You can finish a Long Rest in 4 hours in a trancelike meditation. After each trance, you gain proficiency in one skill and one weapon or tool of your choice until your next Long Rest.",
    },
    'Healing Hands': {
      text: 'As an action, you can touch a creature and restore Hit Points to it: equal to your level (Volo\'s Guide), or a number of d4s equal to your Proficiency Bonus (Monsters of the Multiverse). Once used, you must finish a Long Rest to use it again.',
    },
    "Stone's Endurance": {
      text: 'When you take damage, you can use your Reaction to roll a d12 + your Constitution modifier and reduce the damage by that amount.',
    },
    'Infernal Legacy': {
      text: 'You can cast the spell this trait gives you once with this trait, without a spell slot. You regain the ability to cast it this way when you finish a Long Rest.',
    },
    'Magic Initiate Spell': {
      text: 'You can cast the 1st-level spell you chose from the Magic Initiate feat once without expending a spell slot. You regain the ability to cast it in this way after a Long Rest.',
    },
    'Fey Touched: Misty Step': {
      text: 'You can cast Misty Step once without expending a spell slot. You regain the ability after a Long Rest.',
    },
    'Fey Touched': {
      text: 'You can cast this spell once without expending a spell slot (chosen from Divination or Enchantment when you took the feat). You regain the ability after a Long Rest.',
    },
    'Shadow Touched: Invisibility': {
      text: 'You can cast Invisibility once without expending a spell slot. You regain the ability after a Long Rest.',
    },
    'Shadow Touched': {
      text: 'You can cast this spell once without expending a spell slot (chosen from Illusion or Necromancy when you took the feat). You regain the ability after a Long Rest.',
    },
    'Metamagic Sorcery Points': {
      text: `Granted by the <b>Metamagic Adept</b> feat. You gain 2 Sorcery Points usable only for Metamagic options. These are added to any Sorcery Points you already have from the Sorcerer class.

<b>Spend SP to modify a spell when you cast it</b> (one option per spell unless noted). Chosen options appear in your Sorcery Points tooltip.`,
    },
    'Illusory Self': {
      text: 'When a creature makes an attack roll against you, you can use your Reaction to interpose an illusory duplicate. The attack automatically misses. Once used, you must finish a Short or Long Rest before using it again.',
    },
    'Favored by the Gods': {
      text: 'If you fail a saving throw or miss with an attack roll, you can roll 2d4 and add it to the total, possibly changing the outcome. Once you use this feature, you can\'t use it again until you finish a Short or Long Rest.',
    },
    'Unearthly Recovery': {
      text: 'When you are below half your Hit Point maximum, you can use a Bonus Action to regain Hit Points equal to half your Hit Point maximum. Once you use this feature, you can\'t do so again until you finish a Long Rest.',
    },
    'Strength of the Grave': {
      text: 'When damage reduces you to 0 Hit Points, you can make a Charisma saving throw (DC 5 + the damage taken). On a success, you instead drop to 1 Hit Point. Radiant damage and critical hits automatically fail this save. Once you succeed, you can\'t use this feature again until you finish a Long Rest.',
    },
    'Bladesong': {
      text: 'As a Bonus Action, you invoke an elven magic called the Bladesong (provided you aren\'t wearing medium or heavy armor or using a shield). For 1 minute: your AC increases by your Intelligence modifier (minimum +1), your Speed increases by 10 feet, you have Advantage on Acrobatics checks, and you add your Intelligence modifier to Constitution saving throws to maintain Concentration. You can use this feature a number of times equal to your Proficiency Bonus, and regain all expended uses on a Long Rest.',
    },
    'Form of Dread': {
      text: 'As a Bonus Action, you transform for 1 minute. While transformed: you gain Temporary Hit Points equal to 1d10 + your Warlock level; once per turn when you hit a creature with an attack roll you can force it to make a Wisdom saving throw or become Frightened of you until the end of your next turn; and you are immune to the Frightened condition. You can use this feature a number of times equal to your Proficiency Bonus, and regain all uses on a Long Rest.',
    },
    'Tireless': {
      text: 'As an action, you give yourself temporary hit points equal to 1d8 + your Wisdom modifier (at least 1). You can do this a number of times equal to your proficiency bonus, and regain all uses on a long rest. Also, whenever you finish a short rest, your exhaustion level, if you have any, goes down by 1.',
    },
    'Spirit Projection': {
      text: 'As an action, you can project your spirit from your body for up to 1 hour or until your concentration is broken (as if concentrating on a spell). Your spirit can pass through creatures and objects, and your body is unconscious while it is away. Once used, you must finish a Long Rest before using it again.',
    },
  },

  /**
   * Get a level-aware description for a resource.
   * Returns a string (plain text) or null if no description is found.
   */
  getResourceDescription(resourceName, level) {
    // Try exact match, then try base name without parenthetical
    let desc = this.RESOURCE_DESCRIPTIONS[resourceName];
    if (!desc) {
      const noParens = resourceName.replace(/\s*\(.*\)$/, '').trim();
      const afterColon = noParens.replace(/^.+?:\s*/, '').trim();
      const beforeColon = noParens.includes(':') ? noParens.split(':')[0].trim() : null;
      desc = this.RESOURCE_DESCRIPTIONS[afterColon]
          || (beforeColon && this.RESOURCE_DESCRIPTIONS[beforeColon])
          || null;
    }
    if (!desc) return null;

    let text = desc.text;
    // Find the highest applicable level note
    if (desc.extra?.length && level) {
      let best = null;
      for (const e of desc.extra) {
        if (level >= e.level) best = e;
      }
      if (best) text += `\n\n${best.note}`;
    }
    return text;
  },

  /* ================================================================
     RAGE TABLE — Barbarian rage uses and damage by level
     ================================================================ */
  RAGE_TABLE: [
    { level: 1,  uses: 2, damage: 2 },
    { level: 3,  uses: 3, damage: 2 },
    { level: 6,  uses: 4, damage: 2 },
    { level: 9,  uses: 4, damage: 3 },
    { level: 12, uses: 5, damage: 3 },
    { level: 16, uses: 5, damage: 4 },
    { level: 17, uses: 6, damage: 4 },
    { level: 20, uses: 99, damage: 4 }, // Unlimited
  ],

  /* ================================================================
     CLASS RESOURCE DEFINITIONS
     Each class has an array of resource entries. Each entry:
       name       : display name
       maxAt      : array of { level, max } — max uses at each threshold
                    OR a string like 'PB' for proficiency bonus, 'LEVEL' for class level
                    OR a formula: { ability, times, bonus, perLevel, pb, min } adds up
                    times x ability modifier + bonus + perLevel x class level + pb x proficiency
                    bonus. The result is at least min, or 1 if min isn't given.
       optional   : true if it needs the named optional class feature switched on
       rechargeLongRests : a die, for a feature that returns after that many Long Rests
       surges     : true for War Magic's Power Surge (see applyRest)
       refresh    : 'sr' | 'lr' | 'dawn' | 'manual'
       startLevel : level at which this resource is gained (default 1)
       notes      : optional flavor text
     ================================================================ */
  CLASS_RESOURCES: {
    Barbarian: [
      { name: 'Rage', maxAt: [
        { level: 1, max: 2 }, { level: 3, max: 3 }, { level: 6, max: 4 },
        { level: 9, max: 4 }, { level: 12, max: 5 }, { level: 17, max: 6 },
        { level: 20, max: 99 },
      ], refresh: 'lr', startLevel: 1 },
    ],
    Bard: [
      { name: 'Bardic Inspiration', maxAt: { ability: 'cha' }, refresh: 'lr', refreshAt: [{ level: 5, refresh: 'sr' }], startLevel: 1 },
    ],
    Cleric: [
      { name: 'Channel Divinity', maxAt: [
        { level: 2, max: 1 }, { level: 6, max: 2 }, { level: 18, max: 3 },
      ], refresh: 'sr', startLevel: 2 },
      { name: 'Divine Intervention', maxAt: [{ level: 10, max: 1 }], refresh: 'lr', startLevel: 10 },
      { name: 'Harness Divine Power', feature: 'Channel Divinity: Harness Divine Power', optional: true, maxAt: [
        { level: 2, max: 1 }, { level: 6, max: 2 }, { level: 18, max: 3 },
      ], refresh: 'lr', startLevel: 2 },
    ],
    Druid: [
      // Archdruid (level 20) makes it unlimited.
      { name: 'Wild Shape', maxAt: [{ level: 2, max: 2 }, { level: 20, max: 99 }], refresh: 'sr', startLevel: 2 },
    ],
    Fighter: [
      { name: 'Second Wind', maxAt: [{ level: 1, max: 1 }], refresh: 'sr', startLevel: 1 },
      { name: 'Action Surge', maxAt: [
        { level: 2, max: 1 }, { level: 17, max: 2 },
      ], refresh: 'sr', startLevel: 2 },
      { name: 'Indomitable', maxAt: [
        { level: 9, max: 1 }, { level: 13, max: 2 }, { level: 17, max: 3 },
      ], refresh: 'lr', startLevel: 9 },
    ],
    Monk: [
      { name: 'Ki Points', maxAt: 'LEVEL', refresh: 'sr', startLevel: 2 },
    ],
    Paladin: [
      { name: 'Divine Sense', maxAt: { ability: 'cha', bonus: 1 }, refresh: 'lr', startLevel: 1 },
      { name: 'Lay on Hands', maxAt: 'LEVELx5', refresh: 'lr', startLevel: 1 },
      { name: 'Channel Divinity', maxAt: [{ level: 3, max: 1 }], refresh: 'sr', startLevel: 3 },
      { name: 'Cleansing Touch', maxAt: { ability: 'cha' }, refresh: 'lr', startLevel: 14 },
      { name: 'Harness Divine Power', feature: 'Channel Divinity: Harness Divine Power', optional: true, maxAt: [
        { level: 3, max: 1 }, { level: 7, max: 2 }, { level: 15, max: 3 },
      ], refresh: 'lr', startLevel: 3 },
    ],
    Ranger: [
      { name: 'Favored Foe', optional: true, maxAt: 'PB', refresh: 'lr', startLevel: 1 },
      { name: "Nature's Veil", optional: true, maxAt: 'PB', refresh: 'lr', startLevel: 10 },
      { name: 'Tireless', feature: 'Deft Explorer Improvement', optional: true, maxAt: 'PB', refresh: 'lr', startLevel: 10 },
      { name: 'Primal Awareness', optional: true, maxAt: [
        { level: 3, max: 1 }, { level: 5, max: 2 }, { level: 9, max: 3 }, { level: 13, max: 4 }, { level: 17, max: 5 },
      ], refresh: 'lr', startLevel: 3 },
    ],
    Rogue: [
      { name: 'Stroke of Luck', maxAt: [{ level: 20, max: 1 }], refresh: 'sr', startLevel: 20 },
    ],
    Sorcerer: [
      // Sorcerous Restoration (level 20) has no use limit: see Sheet._doShortRest.
      { name: 'Sorcery Points', maxAt: 'LEVEL', refresh: 'lr', startLevel: 2 },
    ],
    Warlock: [
      // Pact Magic slots refresh on SR — see Sheet._restorePactSlots
      // Mystic Arcanum: one use per LR per level 6/7/8/9
      { name: 'Mystic Arcanum (6th)', maxAt: [{ level: 11, max: 1 }], refresh: 'lr', startLevel: 11 },
      { name: 'Mystic Arcanum (7th)', maxAt: [{ level: 13, max: 1 }], refresh: 'lr', startLevel: 13 },
      { name: 'Mystic Arcanum (8th)', maxAt: [{ level: 15, max: 1 }], refresh: 'lr', startLevel: 15 },
      { name: 'Mystic Arcanum (9th)', maxAt: [{ level: 17, max: 1 }], refresh: 'lr', startLevel: 17 },
      { name: 'Eldritch Master', maxAt: [{ level: 20, max: 1 }], refresh: 'lr', startLevel: 20 },
    ],
    Wizard: [
      { name: 'Arcane Recovery', maxAt: [{ level: 1, max: 1 }], refresh: 'lr', startLevel: 1,
        usableOnShortRest: true },
      { name: 'Cantrip Formulas', optional: true, maxAt: [{ level: 3, max: 1 }], refresh: 'lr', startLevel: 3 },
    ],
    Artificer: [
      { name: 'Flash of Genius', maxAt: { ability: 'int' }, refresh: 'lr', startLevel: 7 },
      // Storing a spell, which restarts the count, happens at the end of a Long Rest.
      { name: 'Spell-Storing Item', maxAt: { ability: 'int', times: 2, min: 2 }, refresh: 'lr', startLevel: 11 },
    ],
  },

  /* ================================================================
     SUBCLASS RESOURCE DEFINITIONS
     Key format: "ClassName:SubclassName". Filled in by js/content/.
     ================================================================ */
  SUBCLASS_RESOURCES: {},

  /* ================================================================
     SPECIES RESOURCE DEFINITIONS
     ================================================================ */
  RACE_RESOURCES: {
    'Dragonborn': [
      { name: 'Breath Weapon', maxAt: [{ level: 1, max: 1 }], refresh: 'sr' },
    ],
    'Dragonborn (Chromatic)': [
      { name: 'Breath Weapon', maxAt: 'PB', refresh: 'lr' },
    ],
    'Dragonborn (Metallic)': [
      { name: 'Breath Weapon', maxAt: 'PB', refresh: 'lr' },
      { name: 'Metallic Breath Weapon', maxAt: [{ level: 5, max: 1 }], refresh: 'lr' },
    ],
    'Dragonborn (Gem)': [
      { name: 'Breath Weapon', maxAt: 'PB', refresh: 'lr' },
      { name: 'Gem Flight', maxAt: [{ level: 5, max: 1 }], refresh: 'lr' },
    ],
    // Its spells have uses of their own, read from the lineage's data: see getRaceSpellResources.
    'Tiefling': [],
    // Book-specific entries are keyed "Name|SOURCE" and win over the plain name.
    'Aasimar|DMG': [],
    'Goliath|VGM': [
      { name: "Stone's Endurance", maxAt: [{ level: 1, max: 1 }], refresh: 'sr' },
    ],
    'Half-Orc': [
      { name: 'Relentless Endurance', maxAt: [{ level: 1, max: 1 }], refresh: 'lr' },
    ],
    'Orc': [],
    'Orc|MPMM': [
      { name: 'Relentless Endurance', maxAt: [{ level: 1, max: 1 }], refresh: 'lr' },
    ],
    'Aasimar': [
      { name: 'Healing Hands', maxAt: [{ level: 1, max: 1 }], refresh: 'lr' },
    ],
    'Goliath': [
      { name: "Stone's Endurance", maxAt: 'PB', refresh: 'lr' },
    ],
    'Astral Elf': [
      { name: 'Starlight Step', maxAt: 'PB', refresh: 'lr' },
    ],
    'Elf': [
      // Base elf has no tracked resources; subrace resources are added via subrace name match
    ],
    // Fey Step, a bonus-action teleport of 30 feet. Mordenkainen's Monsters of the Multiverse:
    // proficiency bonus times a Long Rest. Mordenkainen's Tome of Foes (the elf's Eladrin): once a
    // Short or Long Rest. The DMG's elf Eladrin casts Misty Step instead, counted with the race's
    // spells, so it has nothing here (which also keeps it from matching the race's entry).
    'Eladrin|MPMM': [
      { name: 'Fey Step', maxAt: 'PB', refresh: 'lr' },
    ],
    'Eladrin (MTF)': [
      { name: 'Fey Step', maxAt: [{ level: 1, max: 1 }], refresh: 'sr' },
    ],
    'Eladrin': [],
  },

  /* ================================================================
     FEAT RESOURCE DEFINITIONS
     ================================================================ */
  FEAT_RESOURCES: {
    'Lucky': [{ name: 'Luck Points', maxAt: 3, refresh: 'lr' }],
    'Metamagic Adept': [{ name: 'Metamagic Sorcery Points', maxAt: 2, refresh: 'lr' }],
    'Martial Adept': [{ name: 'Martial Adept: Superiority Die', maxAt: 1, refresh: 'sr' }],
    'Agent of Order': [{ name: 'Agent of Order: Stasis Strike', maxAt: 'PB', refresh: 'lr' }],
    'Baleful Scion': [{ name: 'Baleful Scion: Grasp of Avarice', maxAt: 'PB', refresh: 'lr' }],
    'Righteous Heritor': [{ name: 'Righteous Heritor: Soothe Pain', maxAt: 'PB', refresh: 'lr' }],
    'Chef': [{ name: 'Chef: Treats', maxAt: 'PB', refresh: 'lr' }],
    'Ember of the Fire Giant': [{ name: 'Ember of the Fire Giant: Searing Ignition', maxAt: 'PB', refresh: 'lr' }],
    'Fury of the Frost Giant': [{ name: 'Fury of the Frost Giant: Frigid Retaliation', maxAt: 'PB', refresh: 'lr' }],
    'Guile of the Cloud Giant': [{ name: 'Guile of the Cloud Giant: Cloudy Escape', maxAt: 'PB', refresh: 'lr' }],
    'Keenness of the Stone Giant': [{ name: 'Keenness of the Stone Giant: Stone Throw', maxAt: 'PB', refresh: 'lr' }],
    'Soul of the Storm Giant': [{ name: 'Soul of the Storm Giant: Maelstrom Aura', maxAt: 'PB', refresh: 'lr' }],
    'Strike of the Giants': [{ name: 'Strike of the Giants: Strike', maxAt: 'PB', refresh: 'lr' }],
    'Gift of the Chromatic Dragon': [
      { name: 'Gift of the Chromatic Dragon: Chromatic Infusion', maxAt: 1, refresh: 'lr' },
      { name: 'Gift of the Chromatic Dragon: Reactive Resistance', maxAt: 'PB', refresh: 'lr' },
    ],
    'Gift of the Gem Dragon': [{ name: 'Gift of the Gem Dragon: Telekinetic Reprisal', maxAt: 'PB', refresh: 'lr' }],
    'Gift of the Metallic Dragon': [{ name: 'Gift of the Metallic Dragon: Protective Wings', maxAt: 'PB', refresh: 'lr' }],
    'Knight of the Crown': [{ name: 'Knight of the Crown: Commanding Rally', maxAt: 'PB', refresh: 'lr' }],
    'Knight of the Rose': [{ name: 'Knight of the Rose: Bolstering Rally', maxAt: 'PB', refresh: 'lr' }],
    'Knight of the Sword': [{ name: 'Knight of the Sword: Demoralizing Strike', maxAt: 'PB', refresh: 'lr' }],
    'Squire of Solamnia': [{ name: 'Squire of Solamnia: Precise Strike', maxAt: 'PB', refresh: 'lr' }],
    'Adept of the Red Robes': [{ name: 'Adept of the Red Robes: Magical Balance', maxAt: 'PB', refresh: 'lr' }],
    'Fade Away': [{ name: 'Fade Away', maxAt: 1, refresh: 'sr' }],
    'Orcish Fury': [{ name: 'Orcish Fury: Extra Die', maxAt: 1, refresh: 'sr' }],
    'Second Chance': [{ name: 'Second Chance', maxAt: 1, refresh: 'sr' }],
    'Vampiric Exultation': [{ name: 'Vampiric Exultation', maxAt: 1, refresh: 'sr' }],
  },

  /* ================================================================
     FEAT CUSTOM CHOICES — non-spell picks (e.g. Metamagic Adept).
     Each entry: { type, label, count, hint }
     ================================================================ */
  FEAT_CUSTOM_CHOICES: {
    'Metamagic Adept': {
      type: 'metamagic',
      label: 'Choose Metamagic Options',
      count: 2,
      hint: 'Choose 2 Metamagic options. You can use them with your Sorcery Points.',
    },
  },

  /* ================================================================
     METAMAGIC OPTIONS — used by Sorcerer and Metamagic Adept feat.
     Each entry: { name, cost, text }
     ================================================================ */
  METAMAGIC_OPTIONS: [
    { name: 'Careful Spell',    cost: 1, text: "When you cast a spell that forces other creatures to make a saving throw, choose up to your Charisma modifier (minimum 1) of those creatures. A chosen creature automatically succeeds on its saving throw against the spell." },
    { name: 'Distant Spell',    cost: 1, text: 'When you cast a spell with a range of 5 feet or greater, double its range. When you cast a spell with a range of touch, its range becomes 30 feet.' },
    { name: 'Empowered Spell',  cost: 1, text: 'When you roll damage for a spell, reroll up to your Charisma modifier (minimum 1) of the damage dice. You must use the new rolls. You can use Empowered Spell even if you have already used a different Metamagic option during the casting.' },
    { name: 'Extended Spell',   cost: 1, text: 'When you cast a spell with a duration of 1 minute or longer, double its duration, to a maximum of 24 hours.' },
    { name: 'Heightened Spell', cost: 3, text: 'When you cast a spell that forces a creature to make a saving throw to resist its effects, give one target of the spell disadvantage on its first saving throw against the spell.' },
    { name: 'Quickened Spell',  cost: 2, text: 'When you cast a spell with a casting time of 1 action, change the casting time to 1 bonus action for this casting.' },
    { name: 'Seeking Spell',    cost: 2, text: "If you make an attack roll for a spell and miss, reroll the d20. You must use the new roll. You can use Seeking Spell even if you have already used a different Metamagic option during the casting. (Tasha's)" },
    { name: 'Subtle Spell',     cost: 1, text: 'When you cast a spell, you can cast it without any somatic or verbal components.' },
    { name: 'Transmuted Spell', cost: 1, text: "When you cast a spell that deals acid, cold, fire, lightning, poison, or thunder damage, change that damage type to another type from the list. (Tasha's)" },
    { name: 'Twinned Spell',    cost: 'Spell level', text: "When you cast a spell that targets only one creature and doesn't have a range of self, spend sorcery points equal to the spell's level (1 for a cantrip) to target a second creature in range. The spell must be incapable of targeting more than one creature at its current level." },
  ],

  /* ================================================================
     PREPARED SPELL CLASSES — classes that change prepared spells on LR
     ================================================================ */
  PREPARED_SPELL_CLASSES: ['Wizard', 'Cleric', 'Druid', 'Paladin', 'Artificer'],

  /* ================================================================
     HELPER FUNCTIONS
     ================================================================ */

  /** Get proficiency bonus for a given level */
  _profBonus(level) {
    return Math.floor(((parseInt(level) || 1) - 1) / 4) + 2;
  },

  /** Resolve a maxAt definition to a concrete number for a given level */
  // ctx: { totalLevel, mods }. Proficiency bonus uses total character level, not class level.
  _resolveMax(maxAt, level, className, ctx = {}) {
    if (maxAt === 'PB') return this._profBonus(ctx.totalLevel || level);
    if (maxAt && typeof maxAt === 'object' && !Array.isArray(maxAt)) {
      const total = (maxAt.ability ? (maxAt.times ?? 1) * (ctx.mods?.[maxAt.ability] || 0) : 0)
        + (maxAt.bonus || 0)
        + (maxAt.perLevel || 0) * (Math.max(1, parseInt(level) || 1))
        + (maxAt.pb || 0) * this._profBonus(ctx.totalLevel || level);
      return Math.max(maxAt.min ?? 1, total);
    }
    if (maxAt === 'LEVEL') return Math.max(1, parseInt(level) || 1);
    if (maxAt === 'LEVELx5') return (Math.max(1, parseInt(level) || 1)) * 5;
    if (Array.isArray(maxAt)) {
      let result = 0;
      for (const entry of maxAt) {
        if (level >= entry.level) result = entry.max;
      }
      return result;
    }
    return parseInt(maxAt) || 1;
  },

  /** Get Barbarian rage damage bonus for a given level */
  getRageDamageBonus(level) {
    let damage = 0;
    for (const entry of this.RAGE_TABLE) {
      if (level >= entry.level) damage = entry.damage;
    }
    return damage;
  },

  /**
   * Get all resources a class should have at a given level.
   * Returns [{name, max, used, refresh, notes?}]
   */
  getClassResources(className, level, ctx = {}) {
    const defs = this.CLASS_RESOURCES[className] || [];
    const resources = [];
    for (const def of defs) {
      const startLevel = def.startLevel || 1;
      if (level < startLevel) continue;
      // An optional feature's Improvement (Deft Explorer's) is held with the feature.
      const needs = def.feature || def.name;
      if (def.optional && !(ctx.optionalFeatures || []).some(n => n === needs || n === needs.replace(/ Improvement$/, ''))) continue;
      const max = this._resolveMax(def.maxAt, level, className, ctx);
      if (max <= 0) continue;
      // Resolve level-dependent refresh (e.g. Bardic Inspiration: LR at 1-4, SR at 5+)
      let refresh = def.refresh;
      if (def.refreshAt?.length) {
        for (const ra of def.refreshAt) {
          if (level >= ra.level) refresh = ra.refresh;
        }
      }
      resources.push({
        name: def.name,
        max,
        used: 0,
        refresh,
        ...(def.usableOnShortRest && { usableOnShortRest: true }),
      });
    }
    return resources;
  },

  /**
   * Get subclass resources at a given level.
   */
  getSubclassResources(className, subclassName, level, ctx = {}) {
    const key = `${className}:${subclassName}`;
    const defs = this.SUBCLASS_RESOURCES[key] || [];
    const resources = [];
    for (const def of defs) {
      if (level < (def.startLevel || 1)) continue;
      const max = this._resolveMax(def.maxAt, level, className, ctx);
      if (max <= 0) continue;
      resources.push({
        name: def.name,
        max,
        // Power Surge: you start with one.
        used: def.surges ? max - 1 : 0,
        refresh: def.refresh,
        ...(def.usableOnShortRest && { usableOnShortRest: true }),
        ...(def.rechargeLongRests && { rechargeLongRests: def.rechargeLongRests }),
        ...(def.surges && { surges: true }),
      });
    }
    return resources;
  },

  /**
   * Refresh resources after a rest. types is ['sr'], ['lr', 'sr'] or ['dawn'].
   * rollDie(sides) can be replaced for testing.
   */
  applyRest(resources, types, rollDie = sides => 1 + Math.floor(Math.random() * sides)) {
    const longRest = types.includes('lr');
    resources.forEach(res => {
      if (res.surges) {
        // A Long Rest resets you to one surge; ending a Short Rest with none gives you one.
        if (longRest) res.used = Math.max(0, res.max - 1);
        else if (types.includes('sr') && res.used >= res.max) res.used = res.max - 1;
      } else if (res.rechargeLongRests) {
        // The roll is made at the first Long Rest after it's used, then counted down.
        if (!longRest || !res.used) return;
        if (res.restsLeft == null) res.restsLeft = rollDie(parseInt(String(res.rechargeLongRests).split('d')[1]) || 4);
        res.restsLeft -= 1;
        if (res.restsLeft <= 0) { res.used = 0; delete res.restsLeft; }
      } else if (types.includes(res.refresh)) {
        res.used = 0;
      }
    });
  },

  /**
   * Get race resources.
   */
  getRaceResources(raceLabel, level, subraceName) {
    // The name may carry its book ("Goliath — Volo's"), which decides which version applies.
    const info = typeof getRaceInfo === 'function' ? getRaceInfo(raceLabel) : null;
    const raceName = info?.name || raceLabel;
    // Try the book's version, then subrace (e.g. "Astral Elf"), then race name
    let defs = info ? this.RACE_RESOURCES[`${info.name}|${info.source}`] : null;
    if (!defs && subraceName) {
      defs = this.RACE_RESOURCES[subraceName];
      if (!defs) {
        for (const [key, val] of Object.entries(this.RACE_RESOURCES)) {
          if (subraceName.toLowerCase().includes(key.toLowerCase()) ||
              key.toLowerCase().includes(subraceName.toLowerCase())) {
            defs = val; break;
          }
        }
      }
    }
    if (!defs) defs = this.RACE_RESOURCES[raceName];
    if (!defs) {
      // Try matching partial name (e.g. "Chromatic Dragonborn" from "Dragonborn (Chromatic)")
      for (const [key, val] of Object.entries(this.RACE_RESOURCES)) {
        if (raceName.toLowerCase().includes(key.toLowerCase()) ||
            key.toLowerCase().includes(raceName.toLowerCase())) {
          defs = val;
          break;
        }
      }
    }
    // The table's, then the uses the race's and lineage's own traits state (see _raceTraitUses).
    const listed = new Set((defs || []).map(d => d.name.toLowerCase()));
    const all = [...(defs || []), ...this._raceTraitUses(info, subraceName).filter(d => !listed.has(d.name.toLowerCase()))];
    const resources = [];
    for (const def of all) {
      if (def.startLevel && level < def.startLevel) continue;
      const max = this._resolveMax(def.maxAt, level);
      if (max <= 0) continue;
      resources.push({ name: def.name, max, used: 0, refresh: def.refresh, fromRace: true });
    }
    return resources;
  },

  // A racial trait's uses, from its words: "Once you use this trait, you can't use it again until you
  // finish a short or long rest" (one), or "a number of times equal to your proficiency bonus, and you
  // regain all expended uses when you finish a long rest". "Starting at 3rd level" sets when it comes.
  // A trait that casts spells is counted with the race's spells instead (getRaceSpellResources).
  _raceTraitUses(info, subraceName) {
    if (!info) return [];
    const sub = subraceName ? info.subraces?.find(sr => sr.name === subraceName) : null;
    const entries = [...(info.traitsRaw || []), ...(sub?.entries || [])].filter(e => e && typeof e === 'object' && e.name);
    return entries.flatMap(e => {
      const text = JSON.stringify(e.entries || []);
      if (/\{@spell /.test(text)) return [];
      const name = String(e.name).replace(/^Variant Feature; /, '');
      const rest = m => (/short or long rest/i.test(m) ? 'sr' : 'lr');
      // Only a trait that opens with its level comes later ("Starting at 3rd level, you can use your action
      // to transform"); one that adds something later ("Starting at 3rd level, you also...") works from 1st.
      const opening = typeof e.entries?.[0] === 'string' ? e.entries[0] : '';
      const startLevel = parseInt(opening.match(/^\W*(?:starting at|when you reach|at) (\d+)(?:st|nd|rd|th) level/i)?.[1]) || 1;
      const pb = text.match(/a number of times equal to your proficiency bonus[^"]*?when you finish an? (?:short or long|long) rest/i);
      if (pb) return [{ name, maxAt: 'PB', refresh: rest(pb[0]), startLevel }];
      const once = text.match(/can'?t [^."]*?again until you finish an? (?:short or long|long) rest/i);
      if (once) return [{ name, maxAt: [{ level: startLevel, max: 1 }], refresh: rest(once[0]), startLevel }];
      return [];
    });
  },

  /**
   * The uses of a race's spells, one row per spell or per group sharing their uses.
   */
  getRaceSpellResources(raceLabel, subraceName, level) {
    if (typeof getRaceInfo !== 'function' || typeof getRacialSpellUses !== 'function') return [];
    const info = getRaceInfo(raceLabel);
    if (!info) return [];
    const subrace = info.subraces?.find(s => s.name === subraceName);
    const proper = name => DndData.spells?.find(s => s.name.toLowerCase() === name.toLowerCase())?.name
      || name.replace(/(^|[\s/])(\w)/g, (_, a, b) => a + b.toUpperCase());
    const traits = [...(subrace?.entries || []), ...(info.traitsRaw || [])];
    return getRacialSpellUses(getLineageSpells(info, subrace), subraceName, traits)
      .filter(u => u.level <= level)
      .map(u => ({
        name: `${info.name}: ${u.spells.map(proper).join(' / ')}`,
        max: u.count, used: 0, refresh: u.refresh, fromRace: true,
        spells: u.spells.map(s => s.toLowerCase()),
        ...(u.castLevel && { castLevel: u.castLevel }),
        ...(u.slots && { slots: true }),
      }));
  },

  /**
   * Get feat resources.
   */
  getFeatResources(featNameOrObj, level) {
    const featName = typeof featNameOrObj === 'string' ? featNameOrObj : featNameOrObj?.name || '';
    const lvl = parseInt(level) || (typeof CharStore !== 'undefined' ? parseInt(CharStore.lv('charLevel', 1)) : 1);
    const defs = this.FEAT_RESOURCES[featName] || [];
    const uses = defs.map(def => ({ name: def.name, max: this._resolveMax(def.maxAt, lvl, null, { totalLevel: lvl }), used: 0, refresh: def.refresh }));
    // Each spell cast without a slot has its own use.
    const spells = typeof FeatRules !== 'undefined' ? FeatRules.spellResources(featNameOrObj) : [];
    return [...uses, ...spells];
  },

  // Every class on a character, primary first. Works on a draft or a saved character.
  _classesOf(data) {
    const classes = data.charClass
      ? [{ className: data.charClass, level: parseInt(data.charLevel) || 1, subclassName: data.charSubclass || '' }]
      : [];
    (data.multiclasses || []).forEach(mc => {
      classes.push({ className: mc.className, level: parseInt(mc.level) || 1, subclassName: data[`mcSubclass_${mc.className}`] || '' });
    });
    return classes;
  },

  _contextOf(data, classes = this._classesOf(data)) {
    const mods = {};
    ['str', 'dex', 'con', 'int', 'wis', 'cha'].forEach(ab => {
      mods[ab] = Math.floor(((parseInt(data[ab]) || 10) - 10) / 2);
    });
    const totalLevel = Math.min(20, classes.reduce((sum, c) => sum + c.level, 0)) || 1;
    return { totalLevel, mods, optionalFeatures: data.optionalFeatures || [] };
  },

  /** Every resource this character should have, with its limit. */
  targetResources(data) {
    const classes = this._classesOf(data);
    const ctx = this._contextOf(data, classes);
    const byName = new Map();
    const add = r => {
      const existing = byName.get(r.name);
      // A feature gained from two classes, like Channel Divinity, gives no extra uses.
      if (existing) existing.max = Math.max(existing.max, r.max);
      else byName.set(r.name, r);
    };
    classes.forEach(c => {
      this.getClassResources(c.className, c.level, ctx).forEach(add);
      if (c.subclassName) this.getSubclassResources(c.className, c.subclassName, c.level, ctx).forEach(add);
    });
    if (data.charRace) {
      this.getRaceResources(data.charRace, ctx.totalLevel, data.charSubrace || '').forEach(add);
      this.getRaceSpellResources(data.charRace, data.charSubrace || '', ctx.totalLevel).forEach(add);
    }
    // Options picked from a pack's list, each with its own uses (Rune Knight's runes).
    classes.forEach(c => {
      const pack = typeof ContentPacks !== 'undefined' ? ContentPacks.get(c.className, c.subclassName) : null;
      Object.entries(pack?.pickResources || {}).forEach(([pickName, def]) => {
        (data.optionalPicks?.[`${c.className}:${pickName}`] || []).forEach(name => {
          add({ name: `${def.prefix}${name}`, max: this._resolveMax(def.maxAt, c.level, c.className, ctx), used: 0, refresh: def.refresh });
        });
      });
    });
    // Options with their own uses (Tomb of Levistus, Pact of the Talisman, ...).
    if (typeof getOptionUses === 'function') {
      classes.forEach(c => {
        Object.entries(data.optionalPicks || {}).filter(([key]) => key.startsWith(`${c.className}:`)).forEach(([, names]) => {
          names.forEach(name => {
            const option = DndData.optionalFeatures.find(o => o.name === name);
            const uses = option && getOptionUses(option);
            if (uses && !byName.has(`Rune: ${name}`)) add({ name, max: this._resolveMax(uses.maxAt, c.level, c.className, ctx), used: 0, refresh: uses.refresh, fromOption: true });
          });
        });
      });
    }
    (data.feats || []).forEach(f => {
      this.getFeatResources(f, ctx.totalLevel).forEach(r => {
        // Metamagic Adept's points join a Sorcerer's existing pool
        const pool = byName.get('Sorcery Points');
        if (r.name === 'Metamagic Sorcery Points' && pool) { pool.max += r.max; return; }
        add({ ...r, fromFeat: true });
      });
    });
    return [...byName.values()];
  },

  /**
   * Brings data.resources in line with the tables: corrects limits and refresh, adds what's
   * missing, and removes class features the character's levels no longer reach. Used counts
   * and anything the player added by hand are kept. `was` is the character before a respec: the
   * classes and subclasses it had count as tables too, so what they gave goes when they do.
   */
  reconcileResources(data, was = null) {
    if (!data.charClass) return;
    const classes = [...this._classesOf(data), ...(was?.charClass ? this._classesOf(was) : [])];
    const target = this.targetResources(data);
    const targetNames = new Set(target.map(r => r.name));
    const tableNames = new Set();
    classes.forEach(c => {
      (this.CLASS_RESOURCES[c.className] || []).forEach(d => tableNames.add(d.name));
      (this.SUBCLASS_RESOURCES[`${c.className}:${c.subclassName}`] || []).forEach(d => tableNames.add(d.name));
    });
    const pickPrefixes = classes.flatMap(c => {
      const pack = typeof ContentPacks !== 'undefined' ? ContentPacks.get(c.className, c.subclassName) : null;
      return Object.values(pack?.pickResources || {}).map(def => def.prefix);
    });
    const optionsLoaded = typeof DndData !== 'undefined' && DndData.optionalFeatures?.length > 0;
    const racesLoaded = typeof DndData !== 'undefined' && DndData.races?.length > 0;
    // Tiefling's spells used to share these two rows; they now have one each.
    const replaced = name => /^Infernal Legacy \((3rd|5th) level\)$/.test(name);
    const resources = (data.resources || []).filter(r => targetNames.has(r.name)
      || (!tableNames.has(r.name) && !pickPrefixes.some(p => r.name.startsWith(p)) && !(r.fromOption && optionsLoaded) && !r.fromFeat
        && !(r.fromRace && racesLoaded) && !replaced(r.name)));
    target.forEach(t => {
      const existing = resources.find(r => r.name === t.name);
      if (!existing) { resources.push(t); return; }
      // Uses and recharge changed by hand (Edit, in the sheet) are kept.
      existing.max = existing.customMax ?? t.max;
      existing.used = Math.min(existing.used || 0, existing.max);
      existing.refresh = existing.customRefresh || t.refresh;
      if (t.usableOnShortRest) existing.usableOnShortRest = true;
      if (t.rechargeLongRests) existing.rechargeLongRests = t.rechargeLongRests;
      if (t.surges) existing.surges = true;
      if (t.fromOption) existing.fromOption = true;
      if (t.fromFeat) existing.fromFeat = true;
      if (t.fromRace) {
        existing.fromRace = true;
        existing.spells = t.spells;
        if (t.castLevel) existing.castLevel = t.castLevel;
        if (t.slots) existing.slots = true;
      }
    });
    data.resources = resources;
    const barbarian = this._classesOf(data).find(c => c.className === 'Barbarian');
    if (barbarian) data.rageDamageBonus = this.getRageDamageBonus(barbarian.level);
  },

  /**
   * Add starting resources to a wizard draft object.
   * Called from wizard.js finish().
   */
  addStartingResources(draft) {
    this.reconcileResources(draft);
  },

  /**
   * Update resources on level-up, once the new level is saved.
   * Called from levelup.js confirm().
   */
  updateResourcesOnLevelUp() {
    this.reconcileResources(CharStore.activeData);
    CharStore.sv('resources', CharStore.activeData.resources);
    if (CharStore.activeData.rageDamageBonus !== undefined) {
      CharStore.sv('rageDamageBonus', CharStore.activeData.rageDamageBonus);
    }
  },

  /**
   * Limits that follow an ability modifier change when the score does.
   * Returns true if a saved limit changed. mods is the sheet's current modifiers.
   */
  syncAbilityLimits(data, mods) {
    const resources = data.resources;
    if (!Array.isArray(resources)) return false;
    let changed = false;
    this._classesOf(data).forEach(c => {
      [...(this.CLASS_RESOURCES[c.className] || []), ...(this.SUBCLASS_RESOURCES[`${c.className}:${c.subclassName}`] || [])].forEach(def => {
        if (!def.maxAt?.ability || c.level < (def.startLevel || 1)) return;
        const existing = resources.find(r => r.name === def.name);
        const max = this._resolveMax(def.maxAt, c.level, c.className, { mods });
        if (!existing || existing.customMax != null || existing.max === max) return;
        existing.max = max;
        existing.used = Math.min(existing.used || 0, max);
        changed = true;
      });
    });
    return changed;
  },

  /**
   * Detect magic item charges from item text entries.
   * Returns { max, refresh, rechargeRoll } or null if no charges detected.
   */
  detectItemCharges(item) {
    if (!item) return null;
    // Flatten entries text
    const text = (function flatten(entries) {
      if (!entries) return '';
      return entries.map(e => {
        if (typeof e === 'string') return e;
        if (e.entries) return flatten(e.entries);
        if (e.items) return flatten(e.items);
        return '';
      }).join(' ');
    })(item.entries);

    if (!text) return null;

    // Pattern: "X charges" ... "regains" ... "Y" ... "at dawn"
    const chargeMatch = text.match(/(\d+)\s+charges/i);
    if (chargeMatch) {
      const max = parseInt(chargeMatch[1]);
      const dawnMatch = text.match(/regains?\s+(?:(\d+d\d+(?:\s*[+-]\s*\d+)?)|(\d+))\s+(?:expended\s+)?charges?\s+(?:daily\s+)?at\s+dawn/i);
      if (dawnMatch) {
        return {
          max,
          refresh: 'dawn',
          rechargeRoll: dawnMatch[1] || dawnMatch[2],
        };
      }
      // Check for long rest recharge
      if (/long rest/i.test(text)) {
        return { max, refresh: 'lr' };
      }
      // Default charges to dawn
      return { max, refresh: 'dawn' };
    }

    // "once per long rest" or "once per day"
    if (/once\s+per\s+(long\s+rest|day)/i.test(text)) {
      return { max: 1, refresh: 'lr' };
    }
    if (/once\s+per\s+short\s+rest/i.test(text)) {
      return { max: 1, refresh: 'sr' };
    }

    return null;
  },
};
