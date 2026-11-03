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
const { loadScripts } = require('../tests/helpers');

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
};

const stripTags = s => String(s).replace(/\{@\w+ ([^|}]+)[^}]*\}/g, '$1');
const cellValue = v => {
  if (v && typeof v === 'object') return v.value ?? v.bonus ?? null;
  if (/unlimited/i.test(String(v))) return 99;
  const n = parseInt(String(v).replace(/[^\d-]/g, ''));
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

// Finds a feature by name among all those of that name, at the lowest level it appears.
const findFeature = (features, name) => features
  .filter(f => f.name.toLowerCase() === name.toLowerCase())
  .sort((a, b) => a.level - b.level)[0];

async function main() {
  const app = loadScripts('js/rules-cache.js', 'js/resources.js', 'js/levelup.js');
  const { ClassResources, RulesCache, LevelUp } = app;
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

    // Subclass level vs the first subclass feature.
    const features = data.classFeature || [];
    const subclassFeature = features.find(f => f.name === cls.subclassTitle);
    if (subclassFeature && LevelUp.SUBCLASS_LEVELS[name] !== subclassFeature.level) {
      findings.push({ kind: 'MISMATCH', text: `${name}: subclass chosen at level ${LevelUp.SUBCLASS_LEVELS[name]} in the app, but the feature is level ${subclassFeature.level}` });
    }

    // Expertise levels (level 1 is handled by the wizard).
    const expertise = [...new Set(features.filter(f => f.name === 'Expertise').map(f => f.level))].filter(l => l > 1);
    const ourExpertise = [...(LevelUp.EXPERTISE_LEVELS[name] || [])];
    if (expertise.join() !== ourExpertise.join()) {
      findings.push({ kind: 'MISMATCH', text: `${name}: Expertise at [${ourExpertise}] in the app, but at [${expertise}] in the data` });
    }

    // Start levels and rest text vs the feature itself.
    for (const def of ClassResources.CLASS_RESOURCES[name] || []) {
      const featureName = RESOURCE_TO_FEATURE[def.name] || def.name;
      const feature = findFeature(features, featureName);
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

  // Subclass tables: lookups are exact, so a key matching no subclass never applies.
  for (const [key, defs] of Object.entries(ClassResources.SUBCLASS_RESOURCES)) {
    const features = subclassFeatures.get(key);
    if (!features) {
      findings.push({ kind: 'MISMATCH', text: `SUBCLASS_RESOURCES["${key}"] matches no 2014 subclass.` });
      continue;
    }
    for (const def of defs) {
      const featureName = RESOURCE_TO_FEATURE[def.name] || def.name;
      const feature = findFeature(features, featureName);
      if (!feature) {
        findings.push({ kind: 'REVIEW', text: `${key}: no feature is named "${featureName}", so ${def.name} could not be checked.` });
      } else if (feature.level !== (def.startLevel || 1)) {
        findings.push({ kind: 'MISMATCH', text: `${key}: ${def.name} starts at level ${def.startLevel || 1} in the app, but the feature is level ${feature.level}` });
      }
    }
  }
  for (const key of Object.keys(LevelUp.SUBCLASS_GRANTS)) {
    if (!subclassFeatures.has(key)) findings.push({ kind: 'MISMATCH', text: `SUBCLASS_GRANTS["${key}"] matches no 2014 subclass.` });
  }

  // Feats named in the tables must exist.
  const feats = new Set((await getJson('feats.json')).feat.map(f => f.name));
  for (const table of ['FEAT_RESOURCES', 'FEAT_SPELL_CHOICES', 'FEAT_CUSTOM_CHOICES']) {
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
