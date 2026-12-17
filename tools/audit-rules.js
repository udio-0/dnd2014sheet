#!/usr/bin/env node
// Compares the app's hand-written rule tables with 5etools' 2014 data at the
// commit the app is pinned to. Reads only; changes nothing.
//
//   node tools/audit-rules.js              check the pinned commit
//   node tools/audit-rules.js main         check upstream before updating the pin
//
// MISMATCH items disagree with a class table, a feature level or a stated cost.
// REVIEW items come from a text heuristic, so a person should read the feature.
// 5etools is not the final word: check your book before changing a rule.
// Exits 1 if there are any MISMATCH items.
'use strict';
const vm = require('vm');
const { loadScripts, loadWithPacks } = require('../tests/helpers');

const CLASSES = ['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard', 'artificer'];

// Class table column -> our resource name in CLASS_RESOURCES.
const COLUMN_TO_RESOURCE = {
  Barbarian: { Rages: 'Rage' },
  Monk: { 'Ki Points': 'Ki Points' },
  Sorcerer: { 'Sorcery Points': 'Sorcery Points' },
};

// Our resource name -> 5etools feature name, where they differ.
const RESOURCE_TO_FEATURE = {
  'Ki Points': 'Ki',
  'Sorcery Points': 'Font of Magic',
  'Superiority Dice': 'Combat Superiority',
  Rage: 'Rage',
};

// Resources not matching a feature by name: Mystic Arcanum's rows share one feature.
const NOT_A_FEATURE = /^Mystic Arcanum \(/;

// A person read these and accepted the difference from the heuristic.
const REVIEWED = {
  'Bard:Bardic Inspiration': 'Long Rest until Font of Inspiration at level 5, then Short Rest, through refreshAt.',
  'Wizard:Arcane Recovery': 'Once per day, used during its own Short Rest prompt.',
  'Warlock:Eldritch Master': 'Once per Long Rest; the rest it mentions is how it restores slots.',
  'Sorcerer:Sorcery Points': 'The refresh is in the Sorcery Points sub-entry of Font of Magic, on a Long Rest.',
  'Bard:College of Spirits:Spirit Session': 'The ritual can happen during a Short Rest; it is once per Long Rest.',
  'Druid:Circle of Dreams:Walker in Dreams': 'Cast when finishing a Short Rest; it is once per Long Rest.',
  'Druid:Circle of Stars:Star Map: Guiding Bolt': 'The Short Rest is for replacing the map; the casts come back on a Long Rest.',
  'Druid:Circle of the Land:Natural Recovery': 'Used during a Short Rest; it is once per Long Rest.',
  'Fighter:Psi Warrior:Psionic Energy Dice': 'All dice return on a Long Rest; Recover Psionic Energy covers the Short Rest die.',
  'Rogue:Soulknife:Psionic Energy Dice': 'All dice return on a Long Rest; Recover Psionic Energy covers the Short Rest die.',
  'Ranger:Tireless': 'The uses come back on a Long Rest; the Short Rest in its text lowers exhaustion.',
  'Wizard:War Magic:Power Surge': 'A Long Rest resets it to one and a Short Rest can add one, through surges in ClassResources.applyRest.',
  'Wizard:Order of Scribes:Awakened Spellbook': 'The Short Rest is for replacing the book; the benefit comes back on a Long Rest.',
};

// Reads as limited use: a person checked each match below and chose not to track it.
const LIMITED_USE = /number of times|times equal to|regain (all )?expended uses|once you (use|do|cast|create|take|enter|bind|assume|capture|animate)\b[^.]*\bagain until you finish|you can't use (this feature|it) again until you finish/i;
const UNTRACKED = {
  'Fighter:Rune Knight:Master of Runes': 'Each rune has its own resource, which doubles at 15th level (pickResources).',
  'Sorcerer:Lunar Sorcery:Waxing and Waning': 'Counted in Lunar Embodiment, which rises to 3 at 6th level.',
};

const stripTags = s => String(s).replace(/\{@\w+ ([^|}]+)[^}]*\}/g, '$1');
const cellValue = v => {
  if (v && typeof v === 'object') return v.value ?? v.bonus ?? null;
  if (/unlimited/i.test(String(v))) return 99;
  const n = parseInt(stripTags(v).replace(/[^\d-]/g, ''));
  return Number.isNaN(n) ? 0 : n;
};
const flatten = o => (typeof o === 'string' ? o : Array.isArray(o) ? o.map(flatten).join(' ') : o && typeof o === 'object' ? flatten(o.entries ?? o.items ?? o.entry ?? '') : '');
const summarize = values => {
  const parts = [];
  values.forEach((v, i) => { if (i === 0 || v !== values[i - 1]) parts.push(`${v} at ${i + 1}`); });
  return parts.join(', ');
};

function compareColumn(findings, label, source, ours) {
  const firstBad = source.findIndex((v, i) => v !== ours[i]);
  if (firstBad === -1) return;
  findings.push({
    kind: 'MISMATCH',
    text: `${label}\n      source: ${summarize(source)}\n      app:    ${summarize(ours)}`,
  });
}

// Finds a feature by name: the one at the given level if there is one (Deft Explorer Improvement
// comes at 6th and 10th), otherwise the lowest level it appears.
const findFeature = (features, name, level) => features
  .filter(f => f.name.toLowerCase() === name.toLowerCase())
  .sort((a, b) => (b.level === level) - (a.level === level) || a.level - b.level)[0];

async function main() {
  const app = loadWithPacks('js/rules-cache.js');
  const { ClassResources, RulesCache, LevelUp, ContentPacks } = app;
  // These are top-level consts in data.js, so read them through the sandbox's scope.
  const dataApp = loadScripts('js/rules-cache.js', 'js/data.js');
  const slotTables = vm.runInContext('SPELL_SLOT_TABLE', dataApp);
  const ALIAS = vm.runInContext('CASTER_PROGRESSION_ALIAS', dataApp);
  const ref = process.argv[2] || RulesCache.PINNED_COMMIT;
  const base = `https://raw.githubusercontent.com/${RulesCache.REPO}/${ref}/data`;
  const getJson = async path => {
    const res = await fetch(`${base}/${path}`);
    if (!res.ok) throw new Error(`Could not fetch ${path}: HTTP ${res.status}`);
    return res.json();
  };
  console.log(`Auditing against ${RulesCache.REPO} @ ${ref}\n`);

  const findings = [];
  const subclassFeatures = new Map();
  const subclassData = new Map();
  const levels = Array.from({ length: 20 }, (_, i) => i + 1);
  const maxByLevel = (name, cls) => levels.map(level => {
    const def = (ClassResources.CLASS_RESOURCES[cls] || []).find(d => d.name === name);
    if (!def || level < (def.startLevel || 1)) return 0;
    return ClassResources._resolveMax(def.maxAt, level, cls);
  });

  for (const file of CLASSES) {
    const data = await getJson(`class/class-${file}.json`);
    const cls = data.class[0];
    const name = cls.name;
    (data.subclass || []).filter(s => s.classSource === cls.source).forEach(s => {
      subclassFeatures.set(`${name}:${s.name}`, (data.subclassFeature || []).filter(f => f.subclassShortName === s.shortName && f.subclassSource === s.source));
      subclassData.set(`${name}:${s.name}`, s);
    });

    const columns = {};
    for (const group of cls.classTableGroups || []) {
      (group.colLabels || []).forEach((label, i) => {
        if (group.rows) columns[stripTags(label)] = group.rows.map(r => cellValue(r[i]));
      });
    }

    // Resource counts vs the class table.
    for (const [column, resource] of Object.entries(COLUMN_TO_RESOURCE[name] || {})) {
      if (!columns[column]) continue;
      compareColumn(findings, `${name}: ${resource} uses`, columns[column], maxByLevel(resource, name));
    }
    if (name === 'Barbarian' && columns['Rage Damage']) {
      compareColumn(findings, 'Barbarian: Rage damage', columns['Rage Damage'], levels.map(l => ClassResources.getRageDamageBonus(l)));
    }

    // Spell slots vs the class table.
    const slotGroup = (cls.classTableGroups || []).find(g => g.rowsSpellProgression);
    const ownProgression = cls.casterProgression && (ALIAS[cls.casterProgression] || cls.casterProgression);
    if (slotGroup && ownProgression) {
      levels.forEach(level => {
        const source = slotGroup.rowsSpellProgression[level - 1].slice(0, 9);
        while (source.length < 9) source.push(0);
        const ours = [...slotTables[ownProgression][level - 1]];
        if (source.join() !== ours.join()) findings.push({ kind: 'MISMATCH', text: `${name} ${level}: slots ${ours} in the app, ${source} in the class table` });
      });
    }
    if (ownProgression === 'pact') {
      levels.forEach(level => {
        const count = columns['Spell Slots']?.[level - 1];
        const at = parseInt(columns['Slot Level']?.[level - 1]);
        const ours = slotTables.pact[level - 1];
        const expected = Array.from({ length: 9 }, (_, i) => (i + 1 === at ? count : 0));
        if (count !== undefined && ours.join() !== expected.join()) findings.push({ kind: 'MISMATCH', text: `Warlock ${level}: slots ${ours} in the app, ${count} at level ${at} in the class table` });
      });
    }
    (data.subclass || []).filter(s => s.casterProgression === '1/3').forEach(s => {
      const group = (s.subclassTableGroups || []).find(g => g.rowsSpellProgression);
      levels.forEach(level => {
        const source = (group?.rowsSpellProgression?.[level - 1] || []).slice(0, 9);
        while (source.length < 9) source.push(0);
        if (group && source.join() !== slotTables.third[level - 1].join()) findings.push({ kind: 'MISMATCH', text: `${s.name} ${level}: slots ${slotTables.third[level - 1]} in the app, ${source} in the table` });
      });
    });

    // Subclass level vs the first subclass feature.
    const features = data.classFeature || [];
    const subclassFeature = features.find(f => f.name === cls.subclassTitle);
    if (subclassFeature && LevelUp.SUBCLASS_LEVELS[name] !== subclassFeature.level) {
      findings.push({ kind: 'MISMATCH', text: `${name}: subclass chosen at level ${LevelUp.SUBCLASS_LEVELS[name]} in the app, but the feature is level ${subclassFeature.level}` });
    }

    // Expertise levels. Level 1 counts too: the wizard gives it to a new character, and the level-up
    // to a class taken as a multiclass (a Rogue's, PHB p.164).
    const expertise = [...new Set(features.filter(f => f.name === 'Expertise').map(f => f.level))].sort((a, b) => a - b);
    const ourExpertise = [...(LevelUp.EXPERTISE_LEVELS[name] || [])];
    if (expertise.join() !== ourExpertise.join()) {
      findings.push({ kind: 'MISMATCH', text: `${name}: Expertise at [${ourExpertise}] in the app, but at [${expertise}] in the data` });
    }

    // Start levels and rest text vs the feature itself.
    for (const def of ClassResources.CLASS_RESOURCES[name] || []) {
      const featureName = def.feature || RESOURCE_TO_FEATURE[def.name] || def.name;
      const feature = findFeature(features, featureName, def.startLevel || 1);
      if (def.optional && feature && !feature.isClassFeatureVariant) {
        findings.push({ kind: 'MISMATCH', text: `${name}: ${def.name} is marked optional, but the feature isn't an optional class feature.` });
      }
      if (!feature) {
        if (!NOT_A_FEATURE.test(def.name)) findings.push({ kind: 'REVIEW', text: `${name}: no 2014 feature is named "${featureName}", so ${def.name} could not be checked.` });
        continue;
      }
      const start = def.startLevel || 1;
      if (feature.level !== start) {
        findings.push({ kind: 'MISMATCH', text: `${name}: ${def.name} starts at level ${start} in the app, but the feature is level ${feature.level}` });
      }
      if (REVIEWED[`${name}:${def.name}`]) continue;
      const text = stripTags(flatten(feature.entries));
      // The 2014 wording is usually "a short or long rest", which counts as both.
      const mentionsShort = /short (or long )?rest/i.test(text);
      const mentionsLong = /long rest/i.test(text);
      if (!mentionsShort && !mentionsLong) {
        findings.push({ kind: 'REVIEW', text: `${name}: ${def.name} is tracked as limited use, but the feature text mentions no rest. It may not need tracking.` });
      } else if (def.refresh === 'lr' && !def.refreshAt && mentionsShort) {
        findings.push({ kind: 'REVIEW', text: `${name}: ${def.name} refreshes only on a Long Rest in the app, but the feature text also mentions a Short Rest.` });
      } else if (def.refresh === 'sr' && !mentionsShort) {
        findings.push({ kind: 'REVIEW', text: `${name}: ${def.name} refreshes on a Short Rest in the app, but the feature text only mentions a Long Rest.` });
      }
    }
  }

  // Every subclass has one pack, and every pack matches a subclass.
  for (const key of subclassFeatures.keys()) {
    const [className, ...rest] = key.split(':');
    if (!ContentPacks.get(className, rest.join(':'))) findings.push({ kind: 'MISMATCH', text: `${key} has no content pack.` });
  }
  const spellsByName = new Map();
  const spellIndex = await getJson('spells/index.json');
  for (const file of Object.values(spellIndex)) {
    (await getJson(`spells/${file}`)).spell.forEach(s => spellsByName.set(s.name.toLowerCase(), s));
  }
  const lowerName = raw => String(raw).split('|')[0].split('#')[0].toLowerCase().trim();
  const stringsIn = v => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(stringsIn) : v && typeof v === 'object' && !v.choose && !v.all ? Object.values(v).flatMap(stringsIn) : []);

  for (const pack of ContentPacks.all) {
    const key = `${pack.className}:${pack.name}`;
    const features = subclassFeatures.get(key);
    if (!features) {
      findings.push({ kind: 'MISMATCH', text: `Pack ${key} matches no 2014 subclass.` });
      continue;
    }
    const sub = subclassData.get(key);
    if (pack.source.code !== sub.source) findings.push({ kind: 'MISMATCH', text: `${key}: pack cites ${pack.source.code}, the data says ${sub.source}.` });

    // Spells the pack names must exist at the stated level.
    const grantSets = [pack.grants, ...(pack.choices || []).flatMap(c => Object.values(c.options || {}).map(o => o.grants))].filter(Boolean);
    const granted = new Set();
    grantSets.forEach(set => Object.values(set).forEach(g => (g.spells || []).forEach(s => {
      granted.add(s.name.toLowerCase());
      const real = spellsByName.get(s.name.toLowerCase());
      if (!real) findings.push({ kind: 'MISMATCH', text: `${key}: granted spell "${s.name}" isn't in the 2014 data.` });
      else if (real.level !== s.level) findings.push({ kind: 'MISMATCH', text: `${key}: ${s.name} is level ${real.level}, the pack says ${s.level}.` });
    })));
    const expanded = new Set();
    [pack.expanded, ...(pack.choices || []).flatMap(c => Object.values(c.options || {}).map(o => o.expanded))].filter(Boolean).forEach(e => {
      (e.spells || []).forEach(n => {
        expanded.add(n.toLowerCase());
        if (!spellsByName.has(n.toLowerCase())) findings.push({ kind: 'MISMATCH', text: `${key}: expanded spell "${n}" isn't in the 2014 data.` });
      });
    });

    // Every spell the data lists for this subclass must be in the pack.
    (sub.additionalSpells || []).forEach(entry => {
      ['prepared', 'known', 'innate'].forEach(kind => stringsIn(entry[kind]).forEach(raw => {
        const n = lowerName(raw);
        if (!granted.has(n) && !(pack.grants && Object.values(pack.grants).some(g => g.conditionalCantrip?.primary.toLowerCase() === n))) {
          findings.push({ kind: 'MISMATCH', text: `${key}: the data grants "${n}", the pack doesn't.` });
        }
      }));
      stringsIn(entry.expanded).forEach(raw => {
        if (!expanded.has(lowerName(raw))) findings.push({ kind: 'MISMATCH', text: `${key}: the data expands the list with "${lowerName(raw)}", the pack doesn't.` });
      });
    });

    // Resources vs the feature they track.
    const tracked = new Set();
    for (const def of ClassResources.SUBCLASS_RESOURCES[key] || []) {
      const featureName = def.feature || RESOURCE_TO_FEATURE[def.name] || def.name;
      tracked.add(featureName.toLowerCase());
      const feature = findFeature(features, featureName);
      if (!feature) {
        findings.push({ kind: 'MISMATCH', text: `${key}: no feature is named "${featureName}", so ${def.name} could not be checked.` });
        continue;
      }
      if (feature.level !== (def.startLevel || 1)) {
        findings.push({ kind: 'MISMATCH', text: `${key}: ${def.name} starts at level ${def.startLevel || 1} in the app, but the feature is level ${feature.level}` });
      }
      if (REVIEWED[`${key}:${def.name}`]) continue;
      const text = stripTags(flatten(feature.entries));
      const mentionsShort = /short (or long )?rest/i.test(text);
      if (def.refresh === 'sr' && !mentionsShort && !/finish a rest/i.test(text)) findings.push({ kind: 'REVIEW', text: `${key}: ${def.name} refreshes on a Short Rest, but the feature text doesn't mention one.` });
      if (def.refresh === 'lr' && mentionsShort) findings.push({ kind: 'REVIEW', text: `${key}: ${def.name} refreshes on a Long Rest, but the feature text also mentions a Short Rest.` });
    }

    // Limited-use wording on a feature nothing tracks.
    for (const feature of features) {
      if (tracked.has(feature.name.toLowerCase()) || UNTRACKED[`${key}:${feature.name}`]) continue;
      const text = stripTags(flatten(feature.entries));
      if (LIMITED_USE.test(text)) findings.push({ kind: 'REVIEW', text: `${key}: "${feature.name}" (level ${feature.level}) reads as limited use, but no resource tracks it.` });
    }
  }
  for (const key of Object.keys(ClassResources.SUBCLASS_RESOURCES)) {
    const [className, ...rest] = key.split(':');
    if (!ContentPacks.get(className, rest.join(':'))) findings.push({ kind: 'MISMATCH', text: `SUBCLASS_RESOURCES["${key}"] has no pack.` });
  }

  // Hand corrections must still fit the data: if 5etools fixes a variant, the correction should go.
  const dataSandbox = loadScripts('js/rules-cache.js', 'js/data.js');
  const corrections = vm.runInContext('BACKGROUND_EQUIPMENT_CORRECTIONS', dataSandbox);
  const rawBackgrounds = (await getJson('backgrounds.json')).background;
  for (const [name, fix] of Object.entries(corrections)) {
    const variant = rawBackgrounds.find(b => b.name === name);
    const parent = variant?._copy && rawBackgrounds.find(b => b.name === variant._copy.name);
    const parentItems = parent?.startingEquipment?.[0]?._ || [];
    if (!variant || !parent) {
      findings.push({ kind: 'MISMATCH', text: `Correction for "${name}": it's no longer a copy of another background in the data.` });
    } else if (variant.startingEquipment) {
      findings.push({ kind: 'MISMATCH', text: `Correction for "${name}": the data now has its own starting equipment, so the correction may be out of date.` });
    } else if (!parentItems.some(it => it?.equipmentType === fix.replaces)) {
      findings.push({ kind: 'MISMATCH', text: `Correction for "${name}": ${parent.name} no longer has the item it replaces (${fix.replaces}).` });
    }
  }

  // Feats named in the tables must exist.
  const feats = new Set((await getJson('feats.json')).feat.map(f => f.name));
  for (const table of ['FEAT_RESOURCES', 'FEAT_CUSTOM_CHOICES']) {
    Object.keys(ClassResources[table]).filter(n => !feats.has(n)).forEach(n => {
      findings.push({ kind: 'MISMATCH', text: `${table}["${n}"] matches no 2014 feat.` });
    });
  }

  // Metamagic costs vs the text of each option.
  const options = (await getJson('optionalfeatures.json')).optionalfeature.filter(o => o.featureType?.includes('MM'));
  const NUMBER = { 1: 1, 2: 2, 3: 3 };
  for (const opt of options) {
    const ours = ClassResources.METAMAGIC_OPTIONS.find(o => o.name === opt.name);
    if (!ours) { findings.push({ kind: 'MISMATCH', text: `Metamagic option ${opt.name} is missing from the app.` }); continue; }
    const m = stripTags(flatten(opt.entries)).match(/spend (\d) sorcery point/i);
    if (m && NUMBER[m[1]] !== ours.cost) findings.push({ kind: 'MISMATCH', text: `${opt.name} costs ${ours.cost} in the app, but ${m[1]} in the data.` });
  }

  for (const kind of ['MISMATCH', 'REVIEW']) {
    const items = findings.filter(f => f.kind === kind);
    console.log(`${kind} (${items.length})`);
    items.forEach(f => console.log(`  - ${f.text}`));
    console.log('');
  }
  process.exitCode = findings.some(f => f.kind === 'MISMATCH') ? 1 : 0;
}

main().catch(e => { console.error(e); process.exitCode = 2; });
