/* =============================================
   D&D 2014 CHARACTER SHEET - DATA LAYER
   Fetches & processes ALL official data from 5etools
   ============================================= */

'use strict';

const DATA_BASE = RulesCache.baseUrl();

// In the 2014 repo's class index, but not classes for this app: Mystic is Unearthed Arcana,
// and Sidekick classes are for NPC companions.
const EXCLUDED_CLASS_FILES = new Set(['class-mystic.json', 'class-sidekick.json']);

const SCHOOL_MAP = {
  A: 'Abjuration', C: 'Conjuration', D: 'Divination', E: 'Enchantment',
  V: 'Evocation', I: 'Illusion', N: 'Necromancy', T: 'Transmutation',
};

const DMG_TYPE_MAP = {
  S: 'slashing', P: 'piercing', B: 'bludgeoning', N: 'necrotic',
  R: 'radiant', F: 'fire', C: 'cold', L: 'lightning', T: 'thunder',
  O: 'force', A: 'acid', Y: 'psychic', I: 'poison',
};

const ITEM_TYPE_MAP = {
  S: 'Shield', LA: 'Light Armor', MA: 'Medium Armor', HA: 'Heavy Armor',
  M: 'Melee Weapon', R: 'Ranged Weapon', A: 'Ammunition', AF: 'Ammunition (Firearm)',
  G: 'Adventuring Gear', SCF: 'Spellcasting Focus', AT: "Artisan's Tools",
  T: 'Tools', INS: 'Instrument', GS: 'Gaming Set', OTH: 'Other',
  P: 'Potion', RD: 'Rod', RG: 'Ring', SC: 'Scroll', WD: 'Wand',
  W: 'Wondrous Item', EXP: 'Explosive', FD: 'Food/Drink',
  MNT: 'Mount', TAH: 'Tack and Harness', TG: 'Trade Good', VEH: 'Vehicle',
};

const PROPERTY_MAP = {
  A: 'Ammunition', AF: 'Ammunition (Firearm)', BF: 'Burst Fire', F: 'Finesse', H: 'Heavy',
  L: 'Light', LD: 'Loading', R: 'Reach', RLD: 'Reload', S: 'Special', T: 'Thrown',
  '2H': 'Two-Handed', V: 'Versatile',
};

// Human-readable source book names
const SOURCE_MAP = {
  PHB: "PHB", DMG: "DMG", MM: "MM",
  MPMM: "Multiverse", XGE: "Xanathar's", TCE: "Tasha's",
  VGM: "Volo's", MTF: "Mordenkainen's TF", FTD: "Fizban's",
  AAG: "Astral AG", SCC: "Strixhaven", DSotDQ: "Dragonlance",
  GGR: "Ravnica", MOT: "Theros", AI: "Acq. Inc.",
  EGW: "Wildemount", ERLW: "Eberron", SCAG: "Sword Coast",
  IDRotF: "Icewind Dale", BGG: "Bigby's", BMT: "Book of MT",
  CoS: "Strahd", WBtW: "Witchlight", PaBTSO: "Phandelver",
  VRGR: "Ravenloft", LLK: "Kwalish", SACoC: "Candlekeep",
  KftGV: "Keys Golden Vault", TTP: "Turning of Pages",
};

function sourceName(src) {
  return SOURCE_MAP[src] || src;
}

// ---- 5ETOOLS TEXT PARSER ----

// A reference to another feature ("Thunder Gauntlets|Artificer|TCE|Armorer|TCE|3", or a class
// feature's "name|class|source|level"): the feature it names in a class's details, or null.
function findFeatureRef(details, ref) {
  if (!details || !ref) return null;
  const parts = String(ref).split('|');
  const name = parts[0];
  if (parts.length >= 6) {
    const [, , , sub, , lvl] = parts;
    const pool = details.subclassFeatures || [];
    return pool.find(f => f.name === name && f.subclassShortName === sub && String(f.level) === lvl)
      || pool.find(f => f.name === name && f.subclassShortName === sub) || null;
  }
  const lvl = parts[3];
  return (details.features || []).find(f => f.name === name && (!lvl || String(f.level) === lvl)) || null;
}

// The feature a reference entry points to, wherever it's loaded (an option, too), or null.
function resolveFeatureRef(entry) {
  if (!entry || typeof DndData === 'undefined') return null;
  if (entry.type === 'refOptionalfeature') {
    const name = String(entry.optionalfeature || '').split('|')[0];
    return (DndData.optionalFeatures || []).find(o => o.name === name) || null;
  }
  const ref = entry.subclassFeature || entry.classFeature;
  if (!ref) return null;
  return findFeatureRef(DndData.classDetails?.[String(ref).split('|')[1]], ref);
}

const isFeatureRef = e => !!e && typeof e === 'object' && /^ref(Sub)?[cC]lassFeature$|^refOptionalfeature$/.test(e.type || '');

// Features a list in another feature names are shown inside it, so they're marked to be left out of
// the lists of features by level: an Armorer's Thunder Gauntlets comes with the Guardian model.
function markListedFeatures(details) {
  const found = [];
  const walk = e => {
    if (!e || typeof e !== 'object') return;
    if (Array.isArray(e)) { e.forEach(walk); return; }
    if (e.type === 'list') (e.items || []).forEach(i => { if (isFeatureRef(i)) found.push(i.subclassFeature || i.classFeature); else walk(i); });
    else { walk(e.entries); walk(e.entry); }
  };
  [...(details.features || []), ...(details.subclassFeatures || [])].forEach(f => walk(f.entries));
  found.forEach(ref => { const f = findFeatureRef(details, ref); if (f) f._inParentList = true; });
}

function parseEntry(entry) {
  if (typeof entry === 'string') return stripTags(entry);
  if (!entry || typeof entry !== 'object') return '';
  if (Array.isArray(entry)) return entry.map(parseEntry).filter(Boolean).join('\n');
  const addPunct = name => /[.!?:]$/.test(name) ? name : name + '.';
  if (entry.type === 'entries' || entry.type === 'inset' || entry.type === 'insetReadaloud') {
    const parts = [];
    if (entry.name) parts.push(addPunct(entry.name));
    if (entry.entries) parts.push(...entry.entries.map(parseEntry).filter(Boolean));
    return parts.join(' ');
  }
  if (entry.type === 'list') {
    return (entry.items || []).map(i => {
      if (!isFeatureRef(i)) return '• ' + parseEntry(i);
      const f = resolveFeatureRef(i);
      return f ? `• ${addPunct(f.name)} ${parseEntry(f.entries || [])}` : '';
    }).filter(Boolean).join('\n');
  }
  if (entry.type === 'table') {
    const headers = (entry.colLabels || []).map(h => typeof h === 'string' ? stripTags(h) : '').join(' | ');
    const resolveRollText = roll => {
      if (!roll) return '';
      if (roll.exact != null) return String(roll.exact);
      if (roll.min != null && roll.max != null) return `${roll.min}–${roll.max}`;
      return '';
    };
    const rows = (entry.rows || []).map(row => {
      const cells = (Array.isArray(row) ? row : (row.row || [])).map(c => {
        if (typeof c === 'string') return stripTags(c);
        if (typeof c === 'number') return String(c);
        if (c?.type === 'cell') return c.entry != null ? stripTags(String(c.entry)) : resolveRollText(c.roll);
        return c?.entry ? stripTags(c.entry) : resolveRollText(c?.roll);
      }).join(' | ');
      return cells;
    }).filter(Boolean).join('\n');
    return (entry.caption ? entry.caption + '\n' : '') + (headers ? headers + '\n' : '') + rows;
  }
  if (entry.type === 'cell') return parseEntry(entry.entry);
  if (entry.type === 'item') {
    let txt = entry.name ? addPunct(entry.name) + ' ' : '';
    txt += parseEntry(entry.entry || entry.entries || '');
    return txt;
  }
  if (entry.type === 'abilityDc' || entry.type === 'abilityAttackMod') {
    return entry.name || '';
  }
  return '';
}

function entriesToHtml(entries) {
  if (!entries) return '';
  if (typeof entries === 'string') return `<p>${stripTags(entries)}</p>`;
  if (Array.isArray(entries)) return entries.map(parseEntryHtml).filter(Boolean).join('');
  return parseEntryHtml(entries);
}

const FILLER_PHRASES = /^(you gain the following benefits\.?|you gain the following\.|choose one of the following options?\.?|you have the following benefits\.?)$/i;

function parseEntryHtml(entry) {
  if (typeof entry === 'string') {
    const text = stripTags(entry);
    if (FILLER_PHRASES.test(text.trim())) return '';
    // Split on double newlines into paragraphs; bold sub-feature names like "Name. text"
    if (text.includes('\n\n')) {
      return text.split(/\n\n+/).filter(p => p.trim()).map(p => {
        const bolded = p.replace(/^([A-Z][A-Za-z' ]+(?: [A-Z][A-Za-z' ]+)*\.)(\s)/, '<strong>$1</strong>$2');
        return `<p>${bolded}</p>`;
      }).join('');
    }
    return `<p>${text}</p>`;
  }
  if (!entry || typeof entry !== 'object') return '';
  if (Array.isArray(entry)) return entry.map(parseEntryHtml).filter(Boolean).join('');
  const addPunctHtml = name => /[.!?:]$/.test(name) ? name : name + '.';
  if (entry.type === 'inset') {
    // Inset entries are flavour/lore sidebars with no mechanical impact — skip them
    return '';
  }
  if (entry.type === 'entries') {
    let out = '';
    if (entry.name) out += `<p><strong>${addPunctHtml(entry.name)}</strong></p>`;
    if (entry.entries) out += entry.entries.map(e => parseEntryHtml(e)).filter(Boolean).join('');
    return out;
  }
  if (entry.type === 'list') {
    // An item naming another feature shows that feature: its name, then what it says.
    const refItem = i => {
      const f = resolveFeatureRef(i);
      if (!f) return '';
      const [first, ...rest] = f.entries || [];
      const lead = typeof first === 'string' ? ` ${stripTags(first)}` : '';
      const more = (typeof first === 'string' ? rest : f.entries || []).map(parseEntryHtml).filter(Boolean).join('');
      return `<li><p><strong>${addPunctHtml(f.name)}</strong>${lead}</p>${more}</li>`;
    };
    return '<ul>' + (entry.items || []).map(i => (typeof i === 'string' ? `<li>${stripTags(i)}</li>` : isFeatureRef(i) ? refItem(i) : `<li>${parseEntryHtml(i)}</li>`)).join('') + '</ul>';
  }
  if (entry.type === 'table') {
    const caption = entry.caption ? `<caption class="entry-table-caption">${stripTags(entry.caption)}</caption>` : '';
    const headers = (entry.colLabels || []).map(h => `<th>${stripTags(typeof h === 'string' ? h : (h.label || ''))}</th>`).join('');
    const thead = headers ? `<thead><tr>${headers}</tr></thead>` : '';
    const resolveRoll = roll => {
      if (!roll) return '';
      if (roll.exact != null) return String(roll.exact);
      if (roll.min != null && roll.max != null) return `${roll.min}–${roll.max}`;
      return '';
    };
    const renderCell = c => {
      let text = '';
      if (typeof c === 'string') text = c;
      else if (typeof c === 'number') text = String(c);
      else if (c && c.type === 'cell') {
        if (c.entry != null) text = typeof c.entry === 'string' ? c.entry : parseEntry(c.entry);
        else text = resolveRoll(c.roll);
      }
      else if (c && typeof c === 'object') {
        if (c.entry != null) text = typeof c.entry === 'string' ? c.entry : parseEntry(c.entry);
        else if (c.roll) text = resolveRoll(c.roll);
        else text = c.text || '';
      }
      // Extract {@b ...} bold markers before stripTags removes them
      const bolds = [];
      text = text.replace(/\{@b ([^}]+)\}/g, (_, inner) => { const id = `__BOLD${bolds.length}__`; bolds.push(inner); return id; });
      text = stripTags(text);
      bolds.forEach((b, i) => { text = text.replace(`__BOLD${i}__`, `<strong>${b}</strong>`); });
      return text;
    };
    const rows = (entry.rows || []).map(row => {
      const cells = (Array.isArray(row) ? row : (row.row || [])).map(c => `<td>${renderCell(c)}</td>`).join('');
      return `<tr>${cells}</tr>`;
    }).join('');
    return `<table class="entry-table">${caption}${thead}<tbody>${rows}</tbody></table>`;
  }
  if (entry.type === 'cell') return parseEntryHtml(entry.entry);
  if (entry.type === 'item') {
    return `<p>${entry.name ? `<strong>${addPunctHtml(entry.name)}</strong> ` : ''}${parseEntryHtml(entry.entry || entry.entries || '')}</p>`;
  }
  return '';
}

const PROPERTY_NAMES = {
  A: 'Ammunition', AF: 'Ammunition (Firearm)', BF: 'Burst Fire', F: 'Finesse',
  H: 'Heavy', L: 'Light', LD: 'Loading', R: 'Reach', RLD: 'Reload',
  S: 'Special', T: 'Thrown', '2H': 'Two-Handed', V: 'Versatile',
};

// Title-case a spell/name reference (e.g. "disguise self" → "Disguise Self"),
// leaving connective words lowercase ("wall of fire" → "Wall of Fire").
const _NAME_MINOR_WORDS = new Set(['of', 'the', 'and', 'in', 'on', 'to', 'a', 'an', 'from', 'with', 'per', 'at', 'by', 'for', 'or']);
function titleCaseName(s) {
  return (s || '').trim().toLowerCase().split(/\s+/).map((w, i) =>
    (i > 0 && _NAME_MINOR_WORDS.has(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1)
  ).join(' ');
}

function stripTags(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/\{@filter ([^|]+)\|[^}]*\}/g, '$1')   // {@filter display|...} → display text only
    // Spell references: prefer an explicit display segment, else title-case the name
    // ({@spell disguise self} → "Disguise Self") rather than passing raw lowercase through.
    .replace(/\{@spell ([^|}]+)\|[^|}]*\|([^}]+)\}/g, '$2')
    .replace(/\{@spell ([^|}]+)(?:\|[^}]*)?\}/g, (_, name) => titleCaseName(name))
    .replace(/\{@scaledice [^}]*\|[^}]*\|([^}|]+)[^}]*\}/g, '$1')
    .replace(/\{@(?:hit|atk) ([^}]+)\}/g, '$1')
    .replace(/\{@dc (\d+)\}/g, 'DC $1')
    .replace(/\{@(?:dice|damage) ([^|}]+)(?:\|[^}]*)?\}/g, '$1')
    .replace(/\{@itemProperty ([^|}]+)(?:\|[^|]*)?\|([^}]+)\}/g, '$2')  // {@itemProperty H|XPHB|Heavy} → Heavy
    .replace(/\{@itemProperty ([^|}]+)(?:\|[^}]*)?\}/g, (_, key) => PROPERTY_NAMES[key.trim()] || key.trim())
    .replace(/\{@(?:variantrule|condition|status|skill|sense) ([^|}]+)\|([^|}]*)\|([^}]+)\}/g, '$3')  // 3-segment: use display text
    .replace(/\{@(?:variantrule|condition|status|skill|sense) ([^|}]+)\|[^}]*\}/g, '$1')             // 2-segment: use name
    .replace(/\{@action ([^|]+)\|[^}]*\}/g, '$1')                // {@action Attack|XPHB} → Attack
    .replace(/\{@property ([^|}]+)(?:\|[^}]*)?\}/g, (_, key) => PROPERTY_NAMES[key.trim()] || key.trim())
    .replace(/\{@\w+ ([^|}]+)(?:\|[^}]*)?\}/g, '$1')
    .replace(/\{@\w+\}/g, '')
    .replace(/\{[^}]*\}/g, '');  // catch-all: remove any remaining braces
}

function entriesToText(entries) {
  if (!entries) return '';
  if (typeof entries === 'string') return stripTags(entries);
  if (Array.isArray(entries)) return entries.map(parseEntry).join('\n');
  return parseEntry(entries);
}

function cpToGold(cp) {
  if (!cp) return '0 gp';
  if (cp >= 100) return (cp / 100) + ' gp';
  if (cp >= 10) return (cp / 10) + ' sp';
  return cp + ' cp';
}

// ---- DATA STORE ----

const DndData = {
  baseItems: [],
  items: [],
  allItems: [],
  spells: [],
  spellSources: {},
  races: [],
  subraces: [],
  backgrounds: [],
  backgroundFluff: [],
  feats: [],
  classes: [],
  classDetails: {},
  classIndex: {},
  charOptions: [],
  optionalFeatures: [],
  loadErrors: [],
  loaded: false,
  loadingPromise: null,
  listeners: [],

  onReady(fn) {
    if (this.loaded) fn();
    else this.listeners.push(fn);
  },

  _notifyReady() {
    this.loaded = true;
    this.listeners.forEach(fn => fn());
    this.listeners = [];
  },
};

// ---- COPIED ENTRIES ----
// 5etools stores some entries as "a copy of X, with these changes" ({ _copy: { name, source, _mod } }).
// This fills them in, following chains, using pool to find what each one copies.
const _COPY_OWN_FIELDS = new Set(['name', 'source', 'page', 'srd', 'basicRules', 'otherSources', 'additionalSources', 'reprintedAs', 'hasFluff', 'hasFluffImages', '_copy']);

function _applyCopyMod(value, op) {
  const list = Array.isArray(value) ? [...value] : (value == null ? [] : [value]);
  const items = op.items === undefined ? [] : (Array.isArray(op.items) ? op.items : [op.items]);
  const nameOf = e => (e && typeof e === 'object' ? e.name : e);
  const indexOfNamed = target => list.findIndex(e => nameOf(e) === target);
  switch (op.mode) {
    case 'appendArr': return [...list, ...items];
    case 'prependArr': return [...items, ...list];
    case 'insertArr': { list.splice(op.index ?? list.length, 0, ...items); return list; }
    case 'replaceArr': {
      // The entry to replace is given by name, or by position as { index }.
      const at = typeof op.replace?.index === 'number' ? op.replace.index : indexOfNamed(op.replace?.name ?? op.replace);
      if (at !== -1 && at < list.length) list.splice(at, 1, ...items);
      return list;
    }
    case 'removeArr': {
      [].concat(op.names ?? []).forEach(n => { const at = indexOfNamed(n); if (at !== -1) list.splice(at, 1); });
      return list;
    }
    case 'replaceTxt': {
      const pattern = new RegExp(op.replace, op.flags || 'g');
      const walk = v => (typeof v === 'string' ? v.replace(pattern, op.with ?? '')
        : Array.isArray(v) ? v.map(walk)
          : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'name' ? x : walk(x)]))
            : v);
      return walk(list);
    }
    default: return value;
  }
}

// A lineage that is a choice of one feature (a SCAG half-elf's descent: Skill Versatility, or one of
// the elf traits, SCAG p.116) carries each choice as a version: each becomes a lineage of its own.
// The lineage with every option together stays, hidden from choosing, so characters saved with it
// still find it. A field a version sets is the whole of it for that lineage (overwrite).
function _expandLineageVersions(subraces) {
  return subraces.flatMap(sr => {
    const versions = (sr._versions || []).filter(v => v && v.name && !v._abstract);
    if (!versions.length) return [sr];
    const made = versions.map(v => {
      const out = { ...sr, overwrite: { ...(sr.overwrite || {}) } };
      delete out._versions;
      Object.entries(v).forEach(([key, value]) => {
        if (['_mod', 'name', 'source', 'overwrite'].includes(key)) return;
        if (value === null) delete out[key];
        else { out[key] = value; out.overwrite[key] = true; }
      });
      Object.assign(out.overwrite, v.overwrite || {});
      Object.entries(v._mod || {}).forEach(([prop, ops]) => {
        [].concat(ops).forEach(op => { if (op?.mode) out[prop] = _applyCopyMod(out[prop], op); });
      });
      out.name = v.name;
      return out;
    });
    return [{ ...sr, _hidden: true }, ...made];
  });
}

function resolveCopies(list, pool = list) {
  const keyOf = (name, source) => `${String(name).toLowerCase()}|${String(source).toLowerCase()}`;
  const byKey = new Map(pool.map(e => [keyOf(e.name, e.source), e]));
  const done = new Set();
  const resolve = (entry, seen = new Set()) => {
    if (!entry._copy || done.has(entry) || seen.has(entry)) return entry;
    seen.add(entry);
    const from = byKey.get(keyOf(entry._copy.name, entry._copy.source));
    if (!from) return entry;
    resolve(from, seen);
    Object.entries(from).forEach(([key, value]) => {
      if (!_COPY_OWN_FIELDS.has(key) && entry[key] === undefined) entry[key] = JSON.parse(JSON.stringify(value));
    });
    Object.entries(entry._copy._mod || {}).forEach(([prop, ops]) => {
      if (prop === '*') return;
      [].concat(ops).forEach(op => { if (op?.mode) entry[prop] = _applyCopyMod(entry[prop], op); });
    });
    done.add(entry);
    return entry;
  };
  list.forEach(entry => resolve(entry));
  return list;
}

// ---- HAND CORRECTIONS TO THE RULES DATA ----
// Two PHB variants change one item in the words of their equipment list, but 5etools leaves the
// list the app reads as the parent's. Each swaps that one item for the choice the rules give;
// the rest still comes from the data. tools/audit-rules.js fails if the data stops matching.
const BACKGROUND_EQUIPMENT_CORRECTIONS = {
  'Variant Entertainer (Gladiator)': {
    replaces: 'instrumentMusical',
    options: { a: ['trident|phb'], b: ['net|phb'] },
  },
  'Variant Guild Artisan (Guild Merchant)': {
    replaces: 'toolArtisan',
    options: { a: [{ equipmentType: 'toolArtisan' }], b: ['mule|phb', 'cart|phb'] },
  },
};

function applyBackgroundCorrections(backgrounds) {
  backgrounds.forEach(bg => {
    const fix = BACKGROUND_EQUIPMENT_CORRECTIONS[bg.name];
    const items = bg.startingEquipment?.[0]?._;
    if (!fix || !items?.some(it => it?.equipmentType === fix.replaces)) return;
    const rest = items.filter(it => it?.equipmentType !== fix.replaces);
    bg.startingEquipment = [Object.fromEntries(Object.entries(fix.options).map(([key, swap]) => [key, [...swap, ...rest]]))];
  });
  return backgrounds;
}

// A background's equipment can come in several rows, each fixed ("_") or a choice ("a", "b", ...).
// The wizard works with one row of complete packages, so this combines them: fixed items go in
// every package, and each mix of choices becomes one package.
function combineEquipmentRows(rows) {
  if (!Array.isArray(rows) || rows.length < 2) return rows;
  let packages = { '': [] };
  rows.forEach(row => {
    const next = {};
    Object.entries(packages).forEach(([key, items]) => {
      const fixed = row._ || [];
      const choices = Object.keys(row).filter(k => k !== '_');
      if (!choices.length) next[key] = [...items, ...fixed];
      choices.forEach(choice => { next[key + choice] = [...items, ...fixed, ...row[choice]]; });
    });
    packages = next;
  });
  // No choices at all: keep the "_" key the wizard treats as fixed.
  return [packages[''] ? { _: packages[''] } : packages];
}

// ---- FETCH HELPERS ----

async function fetchJson(url) {
  const cached = await RulesCache.get(url);
  if (cached) {
    try { return JSON.parse(cached); }
    catch (e) { console.warn(`Ignoring corrupt cache entry for ${url}:`, e); }
  }
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const data = JSON.parse(text);
    await RulesCache.put(url, text);
    return data;
  } catch (e) {
    console.warn(`Failed to fetch ${url}:`, e);
    DndData.loadErrors.push(url.slice(DATA_BASE.length + 1));
    return null;
  }
}

// ---- LOAD ALL DATA (ALL SOURCES) ----

async function loadAllData(progressCallback) {
  if (DndData.loadingPromise) return DndData.loadingPromise;

  DndData.loadingPromise = (async () => {
    const progress = progressCallback || (() => {});

    // BASE ITEMS
    progress('Loading base items...');
    const baseItemsData = await fetchJson(`${DATA_BASE}/items-base.json`);
    if (baseItemsData) {
      DndData.baseItems = (baseItemsData.baseitem || []);
      DndData.baseItems.forEach(processItem);
    }

    // MAGIC ITEMS
    progress('Loading items...');
    const itemsData = await fetchJson(`${DATA_BASE}/items.json`);
    if (itemsData) {
      DndData.items = resolveCopies(itemsData.item || [], [...(itemsData.item || []), ...DndData.baseItems]);
      DndData.items.forEach(item => { processItem(item); item._isMagic = true; });
    }
    // MAGIC VARIANTS (Armor of Resistance, Weapon of Warning, etc.)
    const magicVariantsData = await fetchJson(`${DATA_BASE}/magicvariants.json`);
    if (magicVariantsData) {
      const WEAPON_REQUIRE_KEYS = new Set(['sword','axe','bow','crossbow','spear','hammer','club','dagger','staff','mace','weapon','whip','flail','lance','pike','halberd','glaive','trident','rapier','scimitar','shortsword','longsword','greatsword','handaxe','battleaxe','greataxe','warhammer','maul','morningstar','quarterstaff','javelin','sling','dart']);
      const variants = (magicVariantsData.magicvariant || []).map(v => {
        const item = Object.assign({}, v, v.inherits || {});
        // Infer weapon category from requires before deleting it
        if (!item.weaponCategory && Array.isArray(v.requires)) {
          for (const req of v.requires) {
            if (req.weaponCategory) { item.weaponCategory = req.weaponCategory; break; }
            if (Object.keys(req).some(k => WEAPON_REQUIRE_KEYS.has(k))) { item.weaponCategory = 'martial'; break; }
          }
        }
        // A template: what it goes on (requires, excludes) and what it gives (inherits), for making
        // the real item once its base is chosen.
        item._requires = v.requires || null;
        item._excludes = v.excludes || null;
        item._inherits = v.inherits || {};
        delete item.inherits;
        delete item.requires;
        item._isMagic = true;
        processItem(item);
        return item;
      });
      // "+1 Weapon" and friends are templates: make a real item for each base weapon, armor and shield.
      const PLUS_N = /^\+[123] (Weapon|Armor|Shield)( \(\*\))?$/;
      const concrete = (magicVariantsData.magicvariant || []).filter(v => PLUS_N.test(v.name)).flatMap(v => {
        const kind = v.name.match(PLUS_N)[1];
        const bases = DndData.baseItems.filter(b => {
          const code = String(b.type || '').split('|')[0];
          if (kind === 'Weapon') return !!b.weaponCategory && code !== 'A' && code !== 'AF';
          if (kind === 'Shield') return code === 'S';
          return ['LA', 'MA', 'HA'].includes(code);
        });
        return bases.map(base => {
          const inherits = JSON.parse(JSON.stringify(v.inherits).replace(/\{=(bonus\w+)\}/g, (_, k) => v.inherits[k] ?? ''));
          const { namePrefix, ...rest } = inherits;
          const item = { ...base, ...rest, name: `${namePrefix}${base.name}`, _isMagic: true };
          delete item.value;
          processItem(item);
          return item;
        });
      });
      DndData.items = [...DndData.items, ...variants.filter(v => !PLUS_N.test(v.name)), ...concrete];
    }
    DndData.allItems = [...DndData.baseItems, ...DndData.items];
    // Deduplicate items: when the same name exists in multiple sources, prefer the PHB version.
    DndData.allItems = deduplicateByName(DndData.allItems, 'PHB');

    // The rules' own coins ("Copper (cp)", "Gold (gp)") are the coins made below, which have icons
    // and count as money: those are kept, so each coin is offered once. (The bars of trade goods,
    // "Copper" and "Gold", stay.)
    DndData.allItems = DndData.allItems.filter(i => String(i.type || '').split('|')[0] !== '$C');

    // Synthetic currency items: each coin type is a searchable inventory item.
    // 50 coins = 1 lb → 0.02 lb each. `coinKey` drives icon rendering and the
    // "Coin Weight" carrying-capacity toggle.
    const COIN_DEFS = [
      { key: 'cp', name: 'Copper Piece',   value: 1 },
      { key: 'sp', name: 'Silver Piece',   value: 10 },
      { key: 'ep', name: 'Electrum Piece', value: 50 },
      { key: 'gp', name: 'Gold Piece',     value: 100 },
      { key: 'pp', name: 'Platinum Piece', value: 1000 },
    ];
    COIN_DEFS.forEach(c => {
      DndData.allItems.push({
        name: c.name,
        weight: 0.02,
        source: 'PHB',
        type: 'CUR',
        _type: 'Currency',
        _dmgStr: '',
        _propStr: '',
        _valueStr: '',
        _category: 'gear',
        _src: 'PHB',
        _coinKey: c.key,
        _iconHtml: `<span class="coin-icon coin-${c.key}" aria-hidden="true"></span>`,
        rarity: 'none',
        entries: [`One ${c.name.toLowerCase()}. Fifty coins weigh one pound.`],
      });
    });

    // SPELLS - Load spell index, then ALL spell files
    progress('Loading spell index...');
    const spellIndex = await fetchJson(`${DATA_BASE}/spells/index.json`);
    if (spellIndex) {
      const spellFiles = Object.values(spellIndex).filter(f => f.endsWith('.json') && f !== 'sources.json');
      const totalFiles = spellFiles.length;
      let loadedFiles = 0;

      // Load in batches of 5 to avoid overwhelming
      for (let i = 0; i < spellFiles.length; i += 5) {
        const batch = spellFiles.slice(i, i + 5);
        progress(`Loading spells (${Math.min(i + 5, totalFiles)}/${totalFiles})...`);
        const results = await Promise.all(
          batch.map(f => fetchJson(`${DATA_BASE}/spells/${f}`))
        );
        results.forEach(data => {
          if (data && data.spell) {
            data.spell.forEach(spell => {
              spell._schoolName = SCHOOL_MAP[spell.school] || spell.school;
              spell._levelStr = spell.level === 0 ? 'Cantrip' : `Level ${spell.level}`;
              spell._castTime = formatCastTime(spell.time);
              spell._rangeStr = formatRange(spell.range);
              spell._durationStr = formatDuration(spell.duration);
              spell._componentsStr = formatComponents(spell.components);
              spell._src = sourceName(spell.source);
            });
            DndData.spells.push(...data.spell);
          }
        });
      }
    } else {
      // Fallback: just load PHB spells
      progress('Loading spells (fallback)...');
      const spellsData = await fetchJson(`${DATA_BASE}/spells/spells-phb.json`);
      if (spellsData) {
        DndData.spells = (spellsData.spell || []);
        DndData.spells.forEach(spell => {
          spell._schoolName = SCHOOL_MAP[spell.school] || spell.school;
          spell._levelStr = spell.level === 0 ? 'Cantrip' : `Level ${spell.level}`;
          spell._castTime = formatCastTime(spell.time);
          spell._rangeStr = formatRange(spell.range);
          spell._durationStr = formatDuration(spell.duration);
          spell._componentsStr = formatComponents(spell.components);
          spell._src = sourceName(spell.source);
        });
      }
    }

    // Deduplicate spells: prefer PHB version, then newest source
    DndData.spells = deduplicateByName(DndData.spells, 'PHB');

    // SPELL CLASS LISTS
    progress('Loading spell class lists...');
    const sourcesData = await fetchJson(`${DATA_BASE}/spells/sources.json`);
    if (sourcesData) {
      DndData.spellSources = sourcesData;
    }

    // RACES (ALL)
    progress('Loading races...');
    const racesData = await fetchJson(`${DATA_BASE}/races.json`);
    if (racesData) {
      const rawRaces = resolveCopies(racesData.race || []);
      // Build a lookup for resolving _copy
      const raceByKey = {};
      rawRaces.forEach(r => { raceByKey[`${r.name}__${r.source}`] = r; });

      DndData.races = rawRaces.map(r => {
        // Resolve _copy: if this race copies another, inherit its entries
        if (r._copy) {
          const src = raceByKey[`${r._copy.name}__${r._copy.source}`];
          if (src) {
            if (!r.size && src.size) r.size = src.size;
            if (!r.speed && src.speed) r.speed = src.speed;
            if (!r.darkvision && src.darkvision) r.darkvision = src.darkvision;
            if (!r.resist && src.resist) r.resist = src.resist;
            if (!r.additionalSpells && src.additionalSpells) r.additionalSpells = src.additionalSpells;
            if (!r.creatureTypes && src.creatureTypes) r.creatureTypes = src.creatureTypes;
            if (!r.entries && src.entries) {
              // Start with a shallow copy of the source entries array
              r.entries = src.entries.slice();
              // Apply _mod operations (5etools patch system)
              const mods = r._copy._mod?.entries;
              if (mods) {
                const modList = Array.isArray(mods) ? mods : [mods];
                modList.forEach(op => {
                  if (op.mode === 'replaceArr' && op.replace) {
                    const idx = r.entries.findIndex(e => typeof e === 'object' && e.name === op.replace);
                    if (idx !== -1) r.entries = r.entries.map((e, i) => i === idx ? op.items : e);
                  } else if (op.mode === 'appendArr') {
                    r.entries = r.entries.concat(Array.isArray(op.items) ? op.items : [op.items]);
                  } else if (op.mode === 'prependArr') {
                    r.entries = (Array.isArray(op.items) ? op.items : [op.items]).concat(r.entries);
                  }
                });
              }
            }
          }
        }
        r._src = sourceName(r.source);
        r._displayName = r.name;

        // Flag races that should not appear in the player-facing race list:
        // Known NPC/monster-only races (no player rules)
        const _npcRaces   = new Set(['Bullywug','Gnoll','Grimlock','Gith','Kuo-Toa','Skeleton','Troglodyte','Zombie']);
        r._skipPlayer = _npcRaces.has(r.name);

        return r;
      });
      // Build subrace lookup for _copy resolution
      const rawSubraces = racesData.subrace || [];
      const subraceByKey = {};
      rawSubraces.forEach(r => { subraceByKey[`${r.name}__${r.raceName}__${r.source}`] = r; });
      DndData.subraces = rawSubraces.map(r => {
        // Resolve _copy on subraces
        if (r._copy) {
          const srcKey = Object.keys(subraceByKey).find(k =>
            k.startsWith(`${r._copy.name}__`) && k.endsWith(`__${r._copy.source || r.source}`)
          ) || Object.keys(subraceByKey).find(k => k.startsWith(`${r._copy.name}__`));
          const src = srcKey ? subraceByKey[srcKey] : raceByKey[`${r._copy.name}__${r._copy.source}`];
          if (src) {
            if (!r.entries && src.entries) r.entries = src.entries;
            if (!r.darkvision && src.darkvision) r.darkvision = src.darkvision;
            if (!r.speed && src.speed) r.speed = src.speed;
            if (!r.resist && src.resist) r.resist = src.resist;
            if (!r.additionalSpells && src.additionalSpells) r.additionalSpells = src.additionalSpells;
          }
        }
        r._src = sourceName(r.source);
        r._displayName = r.raceName ? `${r.raceName} (${r.name})` : r.name;
        return r;
      });
    }

    // BACKGROUNDS (ALL)
    progress('Loading backgrounds...');
    const [bgData, bgFluffData] = await Promise.all([
      fetchJson(`${DATA_BASE}/backgrounds.json`),
      fetchJson(`${DATA_BASE}/fluff-backgrounds.json`),
    ]);
    if (bgData) {
      DndData.backgrounds = applyBackgroundCorrections(resolveCopies(bgData.background || [])).map(b => {
        b.startingEquipment = combineEquipmentRows(b.startingEquipment);
        b._src = sourceName(b.source);
        return b;
      });
    }
    if (bgFluffData) {
      DndData.backgroundFluff = bgFluffData.backgroundFluff || [];
    }

    // FEATS (ALL)
    progress('Loading feats...');
    const featsData = await fetchJson(`${DATA_BASE}/feats.json`);
    if (featsData) {
      DndData.feats = (featsData.feat || []).map(f => {
        f._src = sourceName(f.source);
        f._catName = '';
        return f;
      });
    }

    // CLASS INDEX + ALL CLASSES
    progress('Loading class index...');
    const classIdx = await fetchJson(`${DATA_BASE}/class/index.json`);
    if (classIdx) {
      DndData.classIndex = classIdx;
    }

    progress('Loading classes...');
    const classFiles = [...new Set(Object.values(DndData.classIndex || {}))].filter(f => !EXCLUDED_CLASS_FILES.has(f));

    // Load class files in batches of 4
    for (let i = 0; i < classFiles.length; i += 4) {
      const batch = classFiles.slice(i, i + 4);
      progress(`Loading classes (${Math.min(i + 4, classFiles.length)}/${classFiles.length})...`);
      const results = await Promise.all(batch.map(f => fetchJson(`${DATA_BASE}/class/${f}`)));
      results.forEach(data => {
        if (!data) return;
        const allClasses = (data.class || []);
        allClasses.forEach(cls => {
          cls._src = sourceName(cls.source);
          DndData.classes.push(cls);
          const key = `${cls.name} (${cls._src})`;
          DndData.classDetails[key] = {
            class: cls,
            subclasses: (data.subclass || []).filter(sc => sc.className === cls.name && sc.classSource === cls.source),
            features: (data.classFeature || []).filter(f => f.className === cls.name && f.classSource === cls.source),
            subclassFeatures: (data.subclassFeature || []).filter(f => f.className === cls.name && f.classSource === cls.source),
          };
          markListedFeatures(DndData.classDetails[key]);
          // Also store without source for simple lookup
          if (!DndData.classDetails[cls.name] || cls.source === 'PHB') {
            DndData.classDetails[cls.name] = DndData.classDetails[key];
          }
        });
      });
    }
    addOptionalSpellListFeatures();

    // OPTIONAL FEATURES (Eldritch Invocations, Maneuvers, Runes, ...)
    const optionalData = await fetchJson(`${DATA_BASE}/optionalfeatures.json`);
    DndData.optionalFeatures = optionalData?.optionalfeature || [];

    // CHAR CREATION OPTIONS (Supernatural Gifts, Dark Gifts, Character Secrets, etc.)
    progress('Loading character options...');
    const OPTION_TYPE_NAMES = {
      'SG': 'Supernatural Gift', 'DG': 'Dark Gift',
      'CS': 'Character Secret', 'RF:B': 'Background Feature',
      'OTH': 'Other',
    };

    const charOptsData = await fetchJson(`${DATA_BASE}/charcreationoptions.json`);
    if (charOptsData) {
      const mapped = (charOptsData.charoption || []).map(opt => {
        const types = Array.isArray(opt.optionType) ? opt.optionType : [opt.optionType];
        const typeName = OPTION_TYPE_NAMES[types[0]] || types[0];
        return {
          name: opt.name,
          source: opt.source,
          _src: sourceName(opt.source),
          _typeName: typeName,
          _typeCode: types[0],
          description: entriesToHtml(opt.entries),
        };
      });
      DndData.charOptions.push(...mapped);
    }

    DndData.charOptions.sort((a, b) => a.name.localeCompare(b.name));

    progress('Ready!');
    DndData._notifyReady();
  })();

  return DndData.loadingPromise;
}

// ---- DEDUPLICATION ----
// When same spell/item name appears in multiple sources, prefer preferredSource (string or predicate fn), else keep first found
function deduplicateByName(arr, preferredSource) {
  const isPreferred = typeof preferredSource === 'function'
    ? preferredSource
    : (src) => src === preferredSource;
  const byName = {};
  arr.forEach(item => {
    const key = item.name.toLowerCase();
    if (!byName[key]) {
      byName[key] = item;
    } else if (isPreferred(item.source) && !isPreferred(byName[key].source)) {
      byName[key] = item;
    }
    // Keep first found otherwise
  });
  return Object.values(byName);
}

// ---- PROCESS ITEM ----
function processItem(item) {
  item._type = getItemTypeLabel(item);
  item._dmgStr = formatItemDamage(item);
  item._propStr = formatItemProperties(item);
  item._valueStr = item.value ? cpToGold(item.value) : '';
  item._category = categorizeItem(item);
  item._src = sourceName(item.source);
  // reqAttune: true, false, or a string like "by a spellcaster"
  item._reqAttune = item.reqAttune || false;
  // Parse "+N" bonus fields from item data (e.g. Amulet of the Devout)
  const parseBonus = (v) => {
    if (v === undefined || v === null) return 0;
    const m = String(v).match(/-?\d+/);
    return m ? parseInt(m[0]) : 0;
  };
  item._bonusSpellAttack = parseBonus(item.bonusSpellAttack);
  item._bonusSpellSaveDc = parseBonus(item.bonusSpellSaveDc);
}

// ---- MAGIC ITEMS MADE ON A BASE ITEM ----
// A template from the rules data (Last Stand Armor, Flame Tongue, Mithral Armor, Giant Slayer...) goes
// on a kind of armor or weapon: it's a real item once one is chosen.
function isVariantTemplate(item) { return !!item?._requires; }

// The base items a template can go on: those meeting one of its requirements and none of its exclusions.
function getVariantBases(template) {
  const reqs = template?._requires || [];
  const ex = template?._excludes || {};
  const code = t => String(t ?? '').split('|')[0];
  const fits = (base, key, want) => {
    if (key === 'type') return code(base.type) === code(want);
    if (key === 'property') return (base.property || []).some(p => code(typeof p === 'string' ? p : p?.uid) === code(want));
    if (typeof want === 'boolean') return !!base[key] === want;
    return String(base[key] ?? '').toLowerCase() === String(want).toLowerCase();
  };
  const meets = (base, cond) => Object.entries(cond).every(([k, v]) => fits(base, k, v));
  const excluded = base => Object.entries(ex).some(([k, v]) => (Array.isArray(v) ? v : [v]).some(x => fits(base, k, x)));
  const seen = new Map();
  (DndData.baseItems || []).forEach(base => {
    if (!reqs.some(r => meets(base, r)) || excluded(base)) return;
    const prev = seen.get(base.name);
    if (!prev || base.source === 'PHB') seen.set(base.name, base);
  });
  return [...seen.values()];
}

// The real item: the base with what the template gives, named the way the rules data says
// ("Last Stand Chain Mail"). Its {=bonusAc} and {=baseName} and the like are filled in.
function makeVariantItem(template, base) {
  const inh = template._inherits || {};
  const DMG = { B: 'bludgeoning', P: 'piercing', S: 'slashing' };
  const fill = s => String(s).replace(/\{=(\w+)(?:\/(\w+))?\}/g, (m, key, mods = '') => {
    let v = key === 'baseName' ? base.name : key === 'dmgType' ? (DMG[base.dmgType] || base.dmgType || '') : (inh[key] ?? base[key] ?? '');
    v = String(v);
    if (mods.includes('l')) v = v.toLowerCase();
    if (mods.includes('t')) v = v.replace(/\b\w/g, c => c.toUpperCase());
    if (mods.includes('a')) v = (/^[aeiou]/i.test(v) ? 'an ' : 'a ') + v;
    return v;
  });
  const given = JSON.parse(JSON.stringify(inh), (k, v) => (typeof v === 'string' ? fill(v) : v));
  const { namePrefix = '', nameSuffix = '', nameRemove, weightMult, weightExpression, valueMult, valueExpression, ...rest } = given;
  const baseName = nameRemove ? base.name.replace(nameRemove, '') : base.name;
  const item = { ...base, ...rest, name: `${namePrefix}${baseName}${nameSuffix}`.replace(/\s+/g, ' ').trim(), _isMagic: true, _variantOf: { template: template.name, base: base.name } };
  if (weightMult && base.weight) item.weight = Math.round(base.weight * weightMult * 100) / 100;
  delete item.value;
  delete item._requires;
  processItem(item);
  return item;
}

// The real item for a template on a base, made once and kept with the other items, so the sheet finds
// it by name like any item (its damage, its properties, a feat's switch on it). Null if either's unknown.
function ensureVariantItem(templateName, baseName) {
  const all = DndData.allItems || [];
  const made = all.find(i => i._variantOf?.template === templateName && i._variantOf?.base === baseName);
  if (made) return made;
  const template = all.find(i => i.name === templateName && isVariantTemplate(i));
  const base = (DndData.baseItems || []).find(b => b.name === baseName);
  if (!template || !base) return null;
  const item = makeVariantItem(template, base);
  all.push(item);
  return item;
}

// ---- ITEM HELPERS ----

function getItemTypeLabel(item) {
  if (!item.type) {
    if (item.armor) return 'Armor';
    if (item.weaponCategory) return item.weaponCategory === 'martial' ? 'Martial Weapon' : 'Simple Weapon';
    if (item.wondrous) return 'Wondrous Item';
    return 'Item';
  }
  const code = item.type.split('|')[0];
  return ITEM_TYPE_MAP[code] || code;
}

function formatItemDamage(item) {
  if (!item.dmg1) return '';
  const type = DMG_TYPE_MAP[item.dmgType] || item.dmgType || '';
  let str = item.dmg1;
  if (type) str += ' ' + type;
  if (item.dmg2) str += ` (${item.dmg2} versatile)`;
  return str;
}

function formatItemProperties(item) {
  if (!item.property || !item.property.length) return '';
  return item.property.map(p => {
    const code = typeof p === 'string' ? p.split('|')[0] : p;
    // A firearm's Reload says how many shots it fires before it's reloaded.
    if (code === 'RLD' && item.reload) return `Reload (${item.reload} shots)`;
    return PROPERTY_MAP[code] || code;
  }).join(', ');
}

// The weapons a custom weapon can be (a Rapier, a Longbow, a Pistol), one of each name, with its
// kind: 'simple', 'martial' or 'firearm'. The DMG's firearms are martial weapons in the data, but
// being proficient with martial weapons doesn't cover them.
function getBaseWeapons() {
  const seen = new Map();
  (DndData.baseItems || []).filter(i => i.weaponCategory && (!i.rarity || i.rarity === 'none')
    && !(typeof is2024Source === 'function' && is2024Source(i.source))).forEach(i => {
    const had = seen.get(i.name);
    if (!had || (i.source === 'PHB' && had.source !== 'PHB')) seen.set(i.name, i);
  });
  return [...seen.values()].map(i => ({
    name: i.name, item: i, ranged: String(i.type || '').startsWith('R'),
    kind: i.firearm ? 'firearm' : i.weaponCategory,
  }));
}

function categorizeItem(item) {
  if (item.weaponCategory) return 'weapon';
  // Armor and shields by their type's code: a spellcasting focus (SCF) or a scroll (SC) isn't a shield.
  const code = String(item.type || '').split('|')[0];
  if (item.armor || ['LA', 'MA', 'HA', 'S'].includes(code)) return 'armor';
  if (item.wondrous || (item.rarity && item.rarity !== 'none')) return 'magic';
  return 'gear';
}

// ---- SPELL HELPERS ----

function formatCastTime(time) {
  if (!time || !time.length) return '';
  const t = time[0];
  return `${t.number} ${t.unit}`;
}

function formatRange(range) {
  if (!range) return '';
  if (range.type === 'point') {
    if (!range.distance) return 'Self';
    if (range.distance.type === 'self') return 'Self';
    if (range.distance.type === 'touch') return 'Touch';
    return `${range.distance.amount} ${range.distance.type}`;
  }
  if (range.type === 'special') return 'Special';
  return range.distance ? `${range.distance.amount} ${range.distance.type}` : '';
}

function formatDuration(duration) {
  if (!duration || !duration.length) return '';
  const d = duration[0];
  if (d.type === 'instant') return 'Instantaneous';
  if (d.type === 'permanent') return 'Until dispelled';
  if (d.type === 'special') return 'Special';
  if (d.type === 'timed') {
    const conc = d.concentration ? 'Conc., ' : '';
    return `${conc}${d.duration.amount} ${d.duration.type}${d.duration.amount > 1 ? 's' : ''}`;
  }
  return '';
}

function formatComponents(comp) {
  if (!comp) return '';
  const parts = [];
  if (comp.v) parts.push('V');
  if (comp.s) parts.push('S');
  if (comp.m) {
    const mat = typeof comp.m === 'string' ? comp.m : (comp.m.text || 'material');
    parts.push(`M (${mat})`);
  }
  return parts.join(', ');
}

// ---- SPELL CLASS FILTERING ----
// Check ALL source books in spellSources

// What an item's own bonuses add to its inventory entry. Armor's AC bonus counts while it's
// worn (see Sheet._computedAC); the rest apply through the item effects system.
function getItemBonusFields(item) {
  const num = v => { const m = String(v ?? '').match(/-?\d+/); return m ? parseInt(m[0]) : 0; };
  const code = String(item.type || '').split('|')[0];
  const isArmor = !!item.armor || ['LA', 'MA', 'HA', 'S'].includes(code);
  const out = {};
  const effects = {};
  // The Banner of the Krig Rune's bonuses belong to the area it creates, not to its bearer.
  if (/^Banner of the Krig Rune$/.test(item.name)) return out;
  const ac = num(item.bonusAc);
  if (ac && isArmor) out.armorBonus = ac;
  else if (ac) effects.ac = ac;
  const concentration = num(item.bonusSavingThrowConcentration);
  if (concentration) effects.concentration = concentration;
  // Bracers of Archery: the only item with this bonus, and it's for longbows and shortbows.
  const bowDamage = num(item.bonusWeaponDamage);
  if (bowDamage) effects.bowDamage = bowDamage;
  const saves = num(item.bonusSavingThrow);
  if (saves) effects.saves = { all: saves };
  const checks = num(item.bonusAbilityCheck);
  if (checks) effects.checks = checks;
  const prof = num(item.bonusProficiencyBonus);
  if (prof) effects.profBonus = prof;
  const weapon = num(item.bonusWeapon);
  if (weapon && item.weaponCategory) effects.weaponBonus = weapon;
  // Ability scores, from an item attuned to: one it sets (a Belt of Hill Giant Strength's 21) or one
  // it raises (an Ioun Stone's +2, to the maximum its text gives). A book read once (a Manual of
  // Bodily Health) changes the score itself, so it isn't counted while carried.
  const ABS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  if (item.reqAttune && item.ability && typeof item.ability === 'object') {
    const set = Object.entries(item.ability.static || {}).filter(([ab, v]) => ABS.includes(ab) && typeof v === 'number');
    if (set.length) effects.abilitiesSet = Object.fromEntries(set);
    const add = ABS.filter(ab => typeof item.ability[ab] === 'number').map(ab => [ab, item.ability[ab]]);
    if (add.length) {
      effects.abilities = Object.fromEntries(add);
      const cap = parseInt((JSON.stringify(item.entries || '').match(/to a maximum of (\d+)/i) || [])[1]);
      if (cap) effects.abilitiesMax = Object.fromEntries(add.map(([ab]) => [ab, cap]));
    }
  }
  if (Object.keys(effects).length) out.effects = effects;
  return out;
}

// Choices a class or subclass offers from the optional features list, at the levels reached:
// [{ key, name, featureType, count, required, className, level }]. Fighting Styles and
// Metamagic have their own pickers.
function getOptionalFeaturePicks(classes) {
  const countAt = (progression, level) => {
    if (Array.isArray(progression)) return progression[Math.min(level, 20) - 1] || 0;
    let count = 0;
    Object.entries(progression || {}).forEach(([at, n]) => { if (level >= parseInt(at)) count = n; });
    return count;
  };
  return classes.flatMap(c => {
    const details = DndData.classDetails[c.className];
    const sub = c.subclassName ? (details?.subclasses || []).find(s => s.name === c.subclassName) : null;
    return [...(details?.class?.optionalfeatureProgression || []), ...(sub?.optionalfeatureProgression || [])]
      .filter(p => !p.featureType.some(t => t.startsWith('FS') || t === 'MM'))
      .map(p => ({
        key: `${c.className}:${p.name}`, name: p.name, featureType: p.featureType, count: countAt(p.progression, c.level),
        required: p.required || null, className: c.className, level: c.level,
      }))
      .filter(p => p.count > 0);
  });
}

// What stands between a character and an option: { unmet: [reasons], notes: [reminders] }.
// An item prerequisite is what the option goes on (an infusion's armor), so it's a reminder.
function getOptionPrerequisites(option, pick, chosenPicks, knownSpells = []) {
  const pact = (chosenPicks?.[`${pick.className}:Pact Boon`] || []).join(' ').toLowerCase();
  const known = new Set(knownSpells.map(n => String(n).toLowerCase()));
  const unmet = [];
  const notes = [];
  (option.prerequisite || []).forEach(p => {
    if (p.level) {
      const need = typeof p.level === 'number' ? p.level : p.level.level;
      if (pick.level < need) unmet.push(`Needs ${pick.className} level ${need}`);
    }
    if (p.pact && !pact.includes(String(p.pact).toLowerCase())) unmet.push(`Needs Pact of the ${p.pact}`);
    if (p.spell) {
      const names = p.spell.filter(s => typeof s === 'string').map(s => s.split('#')[0].split('|')[0].toLowerCase());
      if (names.length && !names.some(n => known.has(n))) unmet.push(`Needs ${names.map(spellDisplayName).join(' or ')}`);
      p.spell.filter(s => typeof s === 'object' && s.entry).forEach(s => notes.push(stripTags(s.entry)));
    }
    (p.item || []).forEach(i => notes.push(`Goes on: ${i}`));
  });
  return { unmet, notes };
}

// Every option of a pick's type, A to Z.
function getOptionalFeaturesFor(pick) {
  return DndData.optionalFeatures
    .filter(o => o.featureType?.some(t => pick.featureType.includes(t)))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// The options a pick can take right now.
function getOptionalFeatureOptions(pick, chosenPicks, knownSpells) {
  return getOptionalFeaturesFor(pick).filter(o => !getOptionPrerequisites(o, pick, chosenPicks, knownSpells).unmet.length);
}

// What an option gives beyond its text: spells it lets you cast, and picks it asks for.
function getOptionGrants(option) {
  const spells = [];
  const picks = [];
  const walk = v => {
    if (typeof v === 'string') {
      const spell = DndData.spells.find(s => s.name.toLowerCase() === v.split('#')[0].split('|')[0].toLowerCase());
      if (spell && !spells.some(x => x[0] === spell.name)) spells.push([spell.name, spell.level]);
    } else if (Array.isArray(v)) {
      v.forEach(walk);
    } else if (v?.choose) {
      const choice = { count: v.count || 1, spellLevels: [] };
      String(v.choose).split('|').forEach(part => {
        const [key, value] = part.split('=');
        if (key === 'level') choice.spellLevels = value.split(';').map(Number);
        if (key === 'class') choice.class = value.charAt(0).toUpperCase() + value.slice(1);
        if (/Miscellaneous/.test(key) && value === 'ritual') choice.ritual = true;
      });
      picks.push(choice);
    } else if (v && typeof v === 'object') {
      Object.values(v).forEach(walk);
    }
  };
  (option.additionalSpells || []).forEach(entry => { walk(entry.innate); walk(entry.known); walk(entry.prepared); });
  return { spells, picks };
}

// An option's own limited use, read from its text: { maxAt, refresh } or null.
function getOptionUses(option) {
  const text = entriesToText(option.entries);
  if (/number of times equal to your proficiency bonus/i.test(text)) return { maxAt: 'PB', refresh: 'lr' };
  if (!/once you (use|do)\b[^.]*(again|so) until you finish|you can't do so again until you finish|regain the ability to do so when you finish|can't cast it in this way again until you finish/i.test(text)) return null;
  return { maxAt: [{ level: 1, max: 1 }], refresh: /short or long rest/i.test(text) ? 'sr' : 'lr' };
}

// The subclass a class on the open character has, or is being given in the level-up modal.
function _activeSubclassOf(className) {
  if (typeof LevelUp !== 'undefined' && LevelUp._activeClassTab === className) {
    const pending = Object.values(LevelUp._pending || {}).find(p => p.subclass);
    if (pending) return pending.subclass;
  }
  if (typeof CharStore === 'undefined') return '';
  return (CharStore.lv('charClass', '') === className
    ? CharStore.lv('charSubclass', '')
    : CharStore.lv(`mcSubclass_${className}`, '')) || '';
}

// Whether a spell is on a class's list. "class" is the list in the class's own book. "classVariant"
// is a later book adding to it: Xanathar's, Fizban's and the rest put their new spells on the class
// lists, and so does Tasha's for its own new spells, so those are the class's list too. Tasha's
// also offers older spells to a class as an optional rule (its "Additional Bard Spells"), which
// count only when the character has taken it (withOptional).
function _spellOnClassList(entry, spellSource, className, withOptional = false) {
  const lower = className.toLowerCase();
  if (entry.class?.some(c => c.name.toLowerCase() === lower)) return true;
  return !!entry.classVariant?.some(c => c.name.toLowerCase() === lower
    && (withOptional || c.definedInSource !== 'TCE' || spellSource === 'TCE'));
}

// Tasha's optional spell list for a class, taken like an optional class feature by this name.
function optionalSpellsFeatureName(className) { return `Additional ${className} Spells`; }
function takesOptionalSpells(className, data) {
  return (data?.optionalFeatures || []).includes(optionalSpellsFeatureName(className));
}
// The spells that rule adds: on the list with it, and not without it.
function getOptionalClassSpells(className) {
  const names = new Set();
  for (const [sourceBook, spellMap] of Object.entries(DndData.spellSources || {})) {
    for (const [spellName, entry] of Object.entries(spellMap)) {
      if (_spellOnClassList(entry, sourceBook, className, true) && !_spellOnClassList(entry, sourceBook, className)) names.add(spellName.toLowerCase());
    }
  }
  return (DndData.spells || []).filter(s => names.has(s.name.toLowerCase()));
}

// Each class with optional spells gets "Additional <Class> Spells" among its optional class features
// (Tasha's has them as features; the data has only the spells), so it's offered and taken like
// Magical Inspiration: in the Features tab, or when the character is made.
function addOptionalSpellListFeatures() {
  const ORDINAL = n => n + ({ 1: 'st', 2: 'nd', 3: 'rd' }[n] || 'th');
  new Set(Object.values(DndData.classDetails || {})).forEach(details => {
    const className = details.class?.name;
    if (!className) return;
    const name = optionalSpellsFeatureName(className);
    if (details.features.some(f => f.name === name)) return;
    const spells = getOptionalClassSpells(className);
    if (!spells.length) return;
    const level = { Paladin: 2, Ranger: 2 }[className] || 1;
    const byLevel = {};
    spells.forEach(s => (byLevel[s.level] = byLevel[s.level] || []).push(s.name));
    const lower = className.toLowerCase();
    details.features.push({
      name, source: 'TCE', className, classSource: details.class.source, level,
      isClassFeatureVariant: true, _optionalSpellList: true,
      entries: [
        `{@i ${ORDINAL(level)}-level ${lower} {@variantrule optional class features|tce|optional feature}}`,
        `The spells in the following list expand the ${lower} spell list in the Player's Handbook. Once you take this, they're on your ${lower} spell list, to choose like any other ${lower} spell.`,
        {
          type: 'table', colLabels: ['Spell Level', 'Spells'],
          rows: Object.keys(byLevel).map(Number).sort((a, b) => a - b)
            .map(l => [l === 0 ? 'Cantrip' : ORDINAL(l), byLevel[l].sort((a, b) => a.localeCompare(b)).map(n => `{@spell ${n}}`).join(', ')]),
        },
      ],
    });
  });
}

// Pass subclassName to say which subclass's expanded list applies ('' for none);
// leave it out to use the open character's. Tasha's optional spells count when `data` has taken them.
function getSpellsForClass(className, subclassName = _activeSubclassOf(className), data = typeof CharStore !== 'undefined' ? CharStore.activeData : null) {
  const base = _baseSpellsForClass(className, takesOptionalSpells(className, data));
  if (typeof ContentPacks === 'undefined' || !subclassName) return base;
  const { classes, spells } = ContentPacks.expandedList(className, subclassName, data);
  if (!classes.length && !spells.length) return base;
  const names = new Set([...base.map(s => s.name.toLowerCase()), ...spells]);
  classes.forEach(c => _baseSpellsForClass(c).forEach(s => names.add(s.name.toLowerCase())));
  return DndData.spells.filter(s => names.has(s.name.toLowerCase()));
}

function _baseSpellsForClass(className, withOptional = false) {
  // UA classes can define their spell list explicitly via spellListNames
  const details = DndData.classDetails[className];
  if (details?.class?.spellListNames?.length) {
    const names = new Set(details.class.spellListNames.map(n => n.toLowerCase()));
    return DndData.spells.filter(s => names.has(s.name.toLowerCase()));
  }

  const matchingNames = new Set();

  // Iterate over ALL source books in spellSources
  for (const [sourceBook, spellMap] of Object.entries(DndData.spellSources)) {
    for (const [spellName, data] of Object.entries(spellMap)) {
      if (_spellOnClassList(data, sourceBook, className, withOptional)) matchingNames.add(spellName.toLowerCase());
    }
  }

  return DndData.spells.filter(s => matchingNames.has(s.name.toLowerCase()));
}

// ---- CLASS HELPERS ----

function getClassFeaturesByLevel(className) {
  const details = DndData.classDetails[className];
  if (!details) return {};
  const byLevel = {};
  // The features where the class gains its subclass's (Path Feature, Bard College feature), as the
  // class's own list marks them.
  const gains = new Set((details.class?.classFeatures || [])
    .filter(e => e && typeof e === 'object' && e.gainSubclassFeature)
    .map(e => { const p = String(e.classFeature || '').split('|'); return `${p[0].toLowerCase()}|${parseInt(p[3]) || 1}`; }));
  details.features.forEach(f => {
    const lvl = f.level || 1;
    if (!byLevel[lvl]) byLevel[lvl] = [];
    byLevel[lvl].push({
      name: f.name,
      text: entriesToText(f.entries),
      html: entriesToHtml(f.entries),
      source: f.source,
      isVariant: !!f.isClassFeatureVariant,
      gainsSubclass: gains.has(`${String(f.name).toLowerCase()}|${lvl}`),
    });
  });
  return byLevel;
}

// Optional class features that teach spells as the class levels up (Primal Awareness), read
// from the feature's own table. Returns [{ feature, spells: [{ level, name, spellLevel }] }].
function getFeatureSpellTables(className) {
  const details = DndData.classDetails?.[className];
  if (!details) return [];
  const tables = [];
  details.features.filter(f => f.isClassFeatureVariant && /\blearn\b/i.test(JSON.stringify(f.entries))).forEach(f => {
    const table = (f.entries || []).find(e => e?.type === 'table' && /\{@spell /.test(JSON.stringify(e.rows)));
    if (!table) return;
    const spells = table.rows.flatMap(row => {
      const named = JSON.stringify(row[1]).match(/\{@spell ([^}|]+)/);
      const spell = named && DndData.spells.find(s => s.name.toLowerCase() === named[1].toLowerCase());
      return spell ? [{ level: parseInt(row[0]), name: spell.name, spellLevel: spell.level }] : [];
    });
    if (spells.length) tables.push({ feature: f.name, spells });
  });
  return tables;
}

// Parse tool proficiency choices from a class's startingProficiencies.tools array.
// Returns an array of choice groups, e.g.:
//   [{ type: 'artisan', count: 1, label: "Artisan's Tools" }]
//   [{ type: 'instrument', count: 3, label: 'Musical Instrument' }]
//   [{ type: 'artisanOrInstrument', count: 1, label: "Artisan's Tools or Musical Instrument" }]
// Returns null if no player choices are required (fixed tools).
function _parseClassToolProfChoices(toolsArr) {
  if (!toolsArr?.length) return null;
  const groups = [];

  for (const entry of toolsArr) {
    // Handle plain-text string format: e.g. "Choose one type of {@item Artisan's Tools|XPHB} or {@item Musical Instrument|XPHB}"
    if (typeof entry === 'string') {
      const text = entry;
      // Extract count word
      const countMatch = text.match(/choose\s+(one|two|three|four|\d+)/i);
      const WORD_TO_N = { one: 1, two: 2, three: 3, four: 4 };
      const n = countMatch ? (WORD_TO_N[countMatch[1].toLowerCase()] || parseInt(countMatch[1]) || 1) : 1;

      const hasArtisan = /artisan/i.test(text);
      const hasInstrument = /musical instrument/i.test(text);

      if (hasArtisan && hasInstrument) {
        groups.push({ type: 'artisanOrInstrument', count: n, label: "Artisan's Tools or Musical Instrument" });
      } else if (hasArtisan) {
        groups.push({ type: 'artisan', count: n, label: "Artisan's Tools" });
      } else if (hasInstrument) {
        groups.push({ type: 'instrument', count: n, label: 'Musical Instrument' });
      }
      continue;
    }

    if (typeof entry !== 'object') continue;

    for (const [rawKey, val] of Object.entries(entry)) {
      const key = rawKey.split('|')[0];
      const count = typeof val === 'number' ? val : (val?.count || 1);

      if (key === 'anyArtisansTool') {
        groups.push({ type: 'artisan', count, label: "Artisan's Tools" });
      } else if (key === 'anyMusicalInstrument') {
        groups.push({ type: 'instrument', count, label: 'Musical Instrument' });
      } else if (key === 'anyTool') {
        groups.push({ type: 'artisanOrInstrument', count, label: "Artisan's Tools or Musical Instrument" });
      } else if (key === 'choose' && typeof val === 'object') {
        const n = val.count || 1;
        const from = val.from || val.fromType || [];
        const hasArtisan = from.some(f => /artisan/i.test(String(f)));
        const hasInstrument = from.some(f => /musical|instrument|INS/i.test(String(f)));
        if (hasArtisan && hasInstrument) {
          groups.push({ type: 'artisanOrInstrument', count: n, label: "Artisan's Tools or Musical Instrument" });
        } else if (hasArtisan) {
          groups.push({ type: 'artisan', count: n, label: "Artisan's Tools" });
        } else if (hasInstrument) {
          groups.push({ type: 'instrument', count: n, label: 'Musical Instrument' });
        } else if (from.length) {
          groups.push({ type: 'list', count: n, from: from.map(f => String(f).split('|')[0]), label: 'Tool' });
        }
      }
    }
  }

  return groups.length ? groups : null;
}

const ALL_SKILL_KEYS = [
  'Acrobatics', 'Animal Handling', 'Arcana', 'Athletics', 'Deception',
  'History', 'Insight', 'Intimidation', 'Investigation', 'Medicine',
  'Nature', 'Perception', 'Performance', 'Persuasion', 'Religion',
  'Sleight of Hand', 'Stealth', 'Survival',
];

function _parseSkillChoices(skillsArr) {
  if (!skillsArr?.length) return null;
  const entry = skillsArr[0];
  // Standard format: { choose: { from: [...], count: N } }
  if (entry.choose) {
    const choose = entry.choose;
    // Handle "any" skill choice: from may be absent or contain "any"
    if (!choose.from || (choose.from.length === 1 && choose.from[0] === 'any') || choose.from.length === 0) {
      return { from: ALL_SKILL_KEYS, count: choose.count || 2 };
    }
    return choose;
  }
  // Alternative format: { any: N } — choose any N skills
  if (entry.any) {
    return { from: ALL_SKILL_KEYS, count: typeof entry.any === 'number' ? entry.any : 2 };
  }
  return null;
}

// getClassInfo, plus the casting of a subclass that casts when its class doesn't
// (Eldritch Knight, Arcane Trickster).
function getClassInfoFor(className, subclassName = _activeSubclassOf(className)) {
  const info = getClassInfo(className);
  if (!info || info.casterProgression || !subclassName) return info;
  const sub = (DndData.classDetails[className]?.subclasses || []).find(sc => sc.name === subclassName);
  if (!sub?.casterProgression) return info;
  return {
    ...info,
    casterProgression: sub.casterProgression,
    cantripProgression: sub.cantripProgression || null,
    spellsKnownProgression: sub.spellsKnownProgression || null,
    spellcastingAbility: sub.spellcastingAbility || null,
  };
}

// What a class gives when it's taken as a multiclass (PHB p.164): its armor, weapons and tools, a
// skill to choose (Bard: any; Ranger, Rogue: from their lists) and a musical instrument (Bard).
function getMulticlassGains(className) {
  const pg = DndData.classDetails?.[className]?.class?.multiclassing?.proficienciesGained;
  const gains = { armor: pg?.armor || [], weapons: pg?.weapons || [], tools: [], skill: null, instrument: false };
  (pg?.toolProficiencies || []).forEach(entry => Object.entries(entry || {}).forEach(([rawKey, val]) => {
    const key = rawKey.split('|')[0];
    if (key === 'anyMusicalInstrument') gains.instrument = true;
    else if (val === true) gains.tools.push(key.replace(/\b\w/g, c => c.toUpperCase()).replace(/'S\b/g, "'s"));
  }));
  const choose = (pg?.skills || []).find(s => s?.choose)?.choose;
  if (choose) gains.skill = { count: choose.count || 1, from: (choose.from || []).map(s => s.replace(/\s+(\w)/g, (m, c) => c.toUpperCase())) };
  return gains;
}

// The armor, weapons and tools the classes taken as a multiclass give, together, with the
// instrument picked for a Bard.
function multiclassProficiencies(multiclasses) {
  const out = { armor: [], weapons: [], tools: [] };
  (multiclasses || []).forEach(m => {
    const g = getMulticlassGains(m.className);
    out.armor.push(...g.armor); out.weapons.push(...g.weapons); out.tools.push(...g.tools);
    if (m.profPicks?.instrument) out.tools.push(m.profPicks.instrument);
  });
  return out;
}

function getClassInfo(className) {
  const details = DndData.classDetails[className];
  if (!details) return null;
  const cls = details.class;
  // Detect Expertise granted at level 1 (Rogue, Bard)
  const expertiseFeature = details.features.find(f => f.level === 1 && f.name === 'Expertise');
  // Detect Fighting Style feature (Fighter, Ranger, Paladin)
  const fightingStyleFeature = details.features.find(f => /fighting style/i.test(f.name));
  const fightingStyleLevel = fightingStyleFeature ? (fightingStyleFeature.level || 1) : 0;
  // Cantrips known at level 1
  const cantripCount = cls.cantripProgression?.[0] ?? null;
  // Full cantrip progression array (indexed by level-1)
  const cantripProgression = cls.cantripProgression || null;
  // Spells-known progression for "known" casters (2014 Ranger, Sorcerer, Bard, Warlock).
  // 5etools stores this under `spellsKnownProgression` (indexed by level-1); older data
  // used `spellsKnown`. Accept either so the wizard's level-1 count and the level-up
  // "learn new spells" picker both work.
  const spellsKnownProgression = cls.spellsKnown || cls.spellsKnownProgression || null;
  const spellsKnownAtL1 = spellsKnownProgression?.[0] ?? null;
  const preparedSpellsFormula = cls.preparedSpells || null;
  // Prepared spells progression (indexed by level-1) — some classes have this instead of formula
  const preparedSpellsProgression = cls.preparedSpellsProgression || null;

  // Spellbook caster detection (Wizard): starts with 6 spells, gains 2 per level. A level 1 feature,
  // or a part of one, named Spellbook. Text that only mentions one doesn't count: an Artificer's
  // Spellcasting says "you don't study a spellbook".
  const namedSpellbook = e => !!e && typeof e === 'object' && (/^spellbook$/i.test(e.name || '') || (e.entries || []).some(namedSpellbook));
  const isSpellbookCaster = className.toLowerCase() === 'wizard'
    || details.features.some(f => f.level === 1 && (/\bspellbook\b/i.test(f.name || '') || (f.entries || []).some(namedSpellbook)));
  const spellbookSpellsAtL1 = isSpellbookCaster ? 6 : null;
  const spellbookSpellsPerLevel = isSpellbookCaster ? 2 : null;

  // Spell slot progression — standard full/half/third/pact caster tables
  const casterProgression = cls.casterProgression || null;

  const toolProfChoices = _parseClassToolProfChoices(cls.startingProficiencies?.tools);

  // Extract fixed (non-choice) tool proficiencies, e.g. Rogue's Thieves' Tools
  // Uses toolProficiencies (not tools) — tools is display strings, toolProficiencies has the actual data
  const fixedToolProf = [];
  (cls.startingProficiencies?.toolProficiencies || []).forEach(entry => {
    if (typeof entry !== 'object') return;
    Object.entries(entry).forEach(([rawKey, val]) => {
      const key = rawKey.split('|')[0];
      if (key === 'anyArtisansTool' || key === 'anyMusicalInstrument' || key === 'anyTool' || key === 'choose') return;
      if (val === true) fixedToolProf.push(key.replace(/\b\w/g, c => c.toUpperCase()).replace(/'S\b/g, "'s"));
    });
  });

  return {
    name: cls.name,
    source: cls.source,
    src: cls._src,
    hitDie: cls.hd ? `d${cls.hd.faces}` : '',
    hitDieFaces: cls.hd?.faces || 8,
    savingThrows: cls.proficiency || [],
    armorProf: cls.startingProficiencies?.armor || [],
    weaponProf: cls.startingProficiencies?.weapons || [],
    skillChoices: _parseSkillChoices(cls.startingProficiencies?.skills),
    toolProfChoices,
    fixedToolProf,
    expertiseCount: expertiseFeature ? 2 : 0,
    fightingStyleLevel,
    subclasses: details.subclasses.map(sc => ({ name: sc.name, source: sc.source, src: sourceName(sc.source) })),
    primaryAbility: cls.primaryAbility || [],
    startingEquipment: cls.startingEquipment || null,
    cantripCount,
    cantripProgression,
    // A cantrip can be traded at a level-up (LevelUp._cantripSwapAt says when): Artificer, and Tasha's Versatility features.
    cantripSwapAllowed: cantripProgression != null && ['Artificer', 'Bard', 'Cleric', 'Druid', 'Sorcerer', 'Warlock'].includes(className),
    spellsKnownAtL1,
    spellsKnownProgression,
    preparedSpellsFormula,
    preparedSpellsProgression,
    spellcastingAbility: cls.spellcastingAbility || null,
    spellbookSpellsAtL1,
    spellbookSpellsPerLevel,
    casterProgression,
  };
}

// Standard spell slot tables by caster progression type
const SPELL_SLOT_TABLE = {
  full: [
    // lvl:  1st 2nd 3rd 4th 5th 6th 7th 8th 9th
    /* 1 */ [2, 0, 0, 0, 0, 0, 0, 0, 0],
    /* 2 */ [3, 0, 0, 0, 0, 0, 0, 0, 0],
    /* 3 */ [4, 2, 0, 0, 0, 0, 0, 0, 0],
    /* 4 */ [4, 3, 0, 0, 0, 0, 0, 0, 0],
    /* 5 */ [4, 3, 2, 0, 0, 0, 0, 0, 0],
    /* 6 */ [4, 3, 3, 0, 0, 0, 0, 0, 0],
    /* 7 */ [4, 3, 3, 1, 0, 0, 0, 0, 0],
    /* 8 */ [4, 3, 3, 2, 0, 0, 0, 0, 0],
    /* 9 */ [4, 3, 3, 3, 1, 0, 0, 0, 0],
    /*10 */ [4, 3, 3, 3, 2, 0, 0, 0, 0],
    /*11 */ [4, 3, 3, 3, 2, 1, 0, 0, 0],
    /*12 */ [4, 3, 3, 3, 2, 1, 0, 0, 0],
    /*13 */ [4, 3, 3, 3, 2, 1, 1, 0, 0],
    /*14 */ [4, 3, 3, 3, 2, 1, 1, 0, 0],
    /*15 */ [4, 3, 3, 3, 2, 1, 1, 1, 0],
    /*16 */ [4, 3, 3, 3, 2, 1, 1, 1, 0],
    /*17 */ [4, 3, 3, 3, 2, 1, 1, 1, 1],
    /*18 */ [4, 3, 3, 3, 3, 1, 1, 1, 1],
    /*19 */ [4, 3, 3, 3, 3, 2, 1, 1, 1],
    /*20 */ [4, 3, 3, 3, 3, 2, 2, 1, 1],
  ],
  half: [
    /* 1 */ [0, 0, 0, 0, 0, 0, 0, 0, 0],
    /* 2 */ [2, 0, 0, 0, 0, 0, 0, 0, 0],
    /* 3 */ [3, 0, 0, 0, 0, 0, 0, 0, 0],
    /* 4 */ [3, 0, 0, 0, 0, 0, 0, 0, 0],
    /* 5 */ [4, 2, 0, 0, 0, 0, 0, 0, 0],
    /* 6 */ [4, 2, 0, 0, 0, 0, 0, 0, 0],
    /* 7 */ [4, 3, 0, 0, 0, 0, 0, 0, 0],
    /* 8 */ [4, 3, 0, 0, 0, 0, 0, 0, 0],
    /* 9 */ [4, 3, 2, 0, 0, 0, 0, 0, 0],
    /*10 */ [4, 3, 2, 0, 0, 0, 0, 0, 0],
    /*11 */ [4, 3, 3, 0, 0, 0, 0, 0, 0],
    /*12 */ [4, 3, 3, 0, 0, 0, 0, 0, 0],
    /*13 */ [4, 3, 3, 1, 0, 0, 0, 0, 0],
    /*14 */ [4, 3, 3, 1, 0, 0, 0, 0, 0],
    /*15 */ [4, 3, 3, 2, 0, 0, 0, 0, 0],
    /*16 */ [4, 3, 3, 2, 0, 0, 0, 0, 0],
    /*17 */ [4, 3, 3, 3, 1, 0, 0, 0, 0],
    /*18 */ [4, 3, 3, 3, 1, 0, 0, 0, 0],
    /*19 */ [4, 3, 3, 3, 2, 0, 0, 0, 0],
    /*20 */ [4, 3, 3, 3, 2, 0, 0, 0, 0],
  ],
  third: [
    /* 1 */ [0, 0, 0, 0, 0, 0, 0, 0, 0],
    /* 2 */ [0, 0, 0, 0, 0, 0, 0, 0, 0],
    /* 3 */ [2, 0, 0, 0, 0, 0, 0, 0, 0],
    /* 4 */ [3, 0, 0, 0, 0, 0, 0, 0, 0],
    /* 5 */ [3, 0, 0, 0, 0, 0, 0, 0, 0],
    /* 6 */ [3, 0, 0, 0, 0, 0, 0, 0, 0],
    /* 7 */ [4, 2, 0, 0, 0, 0, 0, 0, 0],
    /* 8 */ [4, 2, 0, 0, 0, 0, 0, 0, 0],
    /* 9 */ [4, 2, 0, 0, 0, 0, 0, 0, 0],
    /*10 */ [4, 3, 0, 0, 0, 0, 0, 0, 0],
    /*11 */ [4, 3, 0, 0, 0, 0, 0, 0, 0],
    /*12 */ [4, 3, 0, 0, 0, 0, 0, 0, 0],
    /*13 */ [4, 3, 2, 0, 0, 0, 0, 0, 0],
    /*14 */ [4, 3, 2, 0, 0, 0, 0, 0, 0],
    /*15 */ [4, 3, 2, 0, 0, 0, 0, 0, 0],
    /*16 */ [4, 3, 3, 0, 0, 0, 0, 0, 0],
    /*17 */ [4, 3, 3, 0, 0, 0, 0, 0, 0],
    /*18 */ [4, 3, 3, 0, 0, 0, 0, 0, 0],
    /*19 */ [4, 3, 3, 1, 0, 0, 0, 0, 0],
    /*20 */ [4, 3, 3, 1, 0, 0, 0, 0, 0],
  ],
  pact: [
    /* 1 */ [1, 0, 0, 0, 0, 0, 0, 0, 0],
    /* 2 */ [2, 0, 0, 0, 0, 0, 0, 0, 0],
    /* 3 */ [0, 2, 0, 0, 0, 0, 0, 0, 0],
    /* 4 */ [0, 2, 0, 0, 0, 0, 0, 0, 0],
    /* 5 */ [0, 0, 2, 0, 0, 0, 0, 0, 0],
    /* 6 */ [0, 0, 2, 0, 0, 0, 0, 0, 0],
    /* 7 */ [0, 0, 0, 2, 0, 0, 0, 0, 0],
    /* 8 */ [0, 0, 0, 2, 0, 0, 0, 0, 0],
    /* 9 */ [0, 0, 0, 0, 2, 0, 0, 0, 0],
    /*10 */ [0, 0, 0, 0, 2, 0, 0, 0, 0],
    /*11 */ [0, 0, 0, 0, 3, 0, 0, 0, 0],
    /*12 */ [0, 0, 0, 0, 3, 0, 0, 0, 0],
    /*13 */ [0, 0, 0, 0, 3, 0, 0, 0, 0],
    /*14 */ [0, 0, 0, 0, 3, 0, 0, 0, 0],
    /*15 */ [0, 0, 0, 0, 3, 0, 0, 0, 0],
    /*16 */ [0, 0, 0, 0, 3, 0, 0, 0, 0],
    /*17 */ [0, 0, 0, 0, 4, 0, 0, 0, 0],
    /*18 */ [0, 0, 0, 0, 4, 0, 0, 0, 0],
    /*19 */ [0, 0, 0, 0, 4, 0, 0, 0, 0],
    /*20 */ [0, 0, 0, 0, 4, 0, 0, 0, 0],
  ],
  // Artificer progression: half-caster that gains slots at level 1
  artificer: [
    /* 1 */ [2, 0, 0, 0, 0, 0, 0, 0, 0],
    /* 2 */ [2, 0, 0, 0, 0, 0, 0, 0, 0],
    /* 3 */ [3, 0, 0, 0, 0, 0, 0, 0, 0],
    /* 4 */ [3, 0, 0, 0, 0, 0, 0, 0, 0],
    /* 5 */ [4, 2, 0, 0, 0, 0, 0, 0, 0],
    /* 6 */ [4, 2, 0, 0, 0, 0, 0, 0, 0],
    /* 7 */ [4, 3, 0, 0, 0, 0, 0, 0, 0],
    /* 8 */ [4, 3, 0, 0, 0, 0, 0, 0, 0],
    /* 9 */ [4, 3, 2, 0, 0, 0, 0, 0, 0],
    /*10 */ [4, 3, 2, 0, 0, 0, 0, 0, 0],
    /*11 */ [4, 3, 3, 0, 0, 0, 0, 0, 0],
    /*12 */ [4, 3, 3, 0, 0, 0, 0, 0, 0],
    /*13 */ [4, 3, 3, 1, 0, 0, 0, 0, 0],
    /*14 */ [4, 3, 3, 1, 0, 0, 0, 0, 0],
    /*15 */ [4, 3, 3, 2, 0, 0, 0, 0, 0],
    /*16 */ [4, 3, 3, 2, 0, 0, 0, 0, 0],
    /*17 */ [4, 3, 3, 3, 1, 0, 0, 0, 0],
    /*18 */ [4, 3, 3, 3, 1, 0, 0, 0, 0],
    /*19 */ [4, 3, 3, 3, 2, 0, 0, 0, 0],
    /*20 */ [4, 3, 3, 3, 2, 0, 0, 0, 0],
  ],
};

// 5etools encodes caster progression as "full", "1/2", "1/3", "pact", "artificer";
// the slot tables above are keyed "full"/"half"/"third"/"pact"/"artificer".
const CASTER_PROGRESSION_ALIAS = { '1/2': 'half', '1/3': 'third' };

/** Get spell slots for a class at a given level. Returns array of 9 values (1st-9th). */
function getSpellSlots(className, level) {
  const info = getClassInfo(className);
  if (!info) return [0,0,0,0,0,0,0,0,0];
  const prog = info.casterProgression;
  if (!prog) return [0,0,0,0,0,0,0,0,0];
  const table = SPELL_SLOT_TABLE[prog] || SPELL_SLOT_TABLE[CASTER_PROGRESSION_ALIAS[prog]];
  if (!table) return [0,0,0,0,0,0,0,0,0];
  return table[Math.min(level, 20) - 1] || [0,0,0,0,0,0,0,0,0];
}

// Slot table key for a class, or for its subclass when only the subclass casts
// (Eldritch Knight and Arcane Trickster use "1/3").
function _casterProgression(className, subclassName) {
  const own = getClassInfo(className)?.casterProgression;
  if (own) return CASTER_PROGRESSION_ALIAS[own] || own;
  const subclasses = DndData.classDetails[className]?.subclasses || [];
  const sub = subclassName ? subclasses.find(sc => sc.name === subclassName) : null;
  return sub?.casterProgression === '1/3' ? 'third' : null;
}

/**
 * Spell slots for a whole character. classes is [{ className, level, subclassName }].
 * One casting class uses its own table. Several add up on the Multiclass Spellcaster
 * table (PHB p.165): all levels of full casters, half rounded down for Paladin and
 * Ranger, a third rounded down for Eldritch Knight and Arcane Trickster, half rounded
 * up for Artificer (Tasha's p.9). Pact Magic is separate and is added on top.
 */
function getCharacterSpellSlots(classes) {
  const none = [0,0,0,0,0,0,0,0,0];
  const casters = classes
    .map(c => ({ ...c, prog: _casterProgression(c.className, c.subclassName) }))
    .filter(c => c.prog && SPELL_SLOT_TABLE[c.prog]);
  const rowFor = (prog, level) => SPELL_SLOT_TABLE[prog][Math.min(level, 20) - 1] || none;
  const pact = casters.filter(c => c.prog === 'pact');
  // Only a class that has Spellcasting yet counts: a 1st-level Paladin or Ranger, or a Fighter before
  // Eldritch Knight's 3rd level, adds nothing, and with one such class it's that class's own table.
  const shared = casters.filter(c => c.prog !== 'pact' && rowFor(c.prog, c.level).some(n => n > 0));
  let slots = none;
  if (shared.length === 1) {
    slots = rowFor(shared[0].prog, shared[0].level);
  } else if (shared.length > 1) {
    const total = shared.reduce((sum, c) => {
      if (c.prog === 'full') return sum + c.level;
      if (c.prog === 'half') return sum + Math.floor(c.level / 2);
      if (c.prog === 'third') return sum + Math.floor(c.level / 3);
      return sum + Math.ceil(c.level / 2);
    }, 0);
    slots = total > 0 ? rowFor('full', total) : none;
  }
  return pact.reduce((sum, c) => sum.map((n, i) => n + rowFor('pact', c.level)[i]), slots);
}

/** Pact Magic slots alone, which come back on a Short Rest. Array of 9 values. */
function getPactSlots(classes) {
  const warlock = classes.find(c => _casterProgression(c.className, c.subclassName) === 'pact');
  return warlock ? SPELL_SLOT_TABLE.pact[Math.min(warlock.level, 20) - 1] : [0,0,0,0,0,0,0,0,0];
}

/** Get the max spell level a class can cast at a given character level. */
function getMaxSpellLevel(className, level, subclassName = _activeSubclassOf(className)) {
  const slots = getCharacterSpellSlots([{ className, level, subclassName }]);
  for (let i = 8; i >= 0; i--) {
    if (slots[i] > 0) return i + 1;
  }
  return 0;
}


const STANDARD_SUBRACE = 'Standard';

function _rawRace(raceName) {
  const info = getRaceInfo(raceName);
  return info ? DndData.races.find(r => r.name === info.name && r.source === info.source) : null;
}

function _raceAbilityEntries(race, subrace) {
  return subrace?.overwrite?.ability
    ? (subrace.ability || [])
    : [...(race?.ability || []), ...(subrace?.ability || [])];
}

/**
 * Ability increases the player chooses, as a list of ways to take them:
 * [{ label, slots: [{ amount, from }] }]. Empty if there's nothing to choose.
 */
function getRaceAbilityModes(raceName, subraceName) {
  const race = _rawRace(raceName);
  if (!race) return [];
  const subrace = subraceName ? getRaceInfo(raceName)?.subraces?.find(sr => sr.name === subraceName) : null;
  const ALL = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  const slots = _raceAbilityEntries(race, subrace).filter(e => e.choose).flatMap(e => {
    const { from = ALL, count = 1, amount = 1 } = e.choose;
    return Array.from({ length: count }, () => ({ amount, from }));
  });
  if (slots.length) return [{ label: slots.map(s => `+${s.amount}`).join(', '), slots }];
  if (race.lineage && !_raceAbilityEntries(race, subrace).length) {
    return [
      { label: '+2 and +1', slots: [{ amount: 2, from: ALL }, { amount: 1, from: ALL }] },
      { label: '+1, +1 and +1', slots: [{ amount: 1, from: ALL }, { amount: 1, from: ALL }, { amount: 1, from: ALL }] },
    ];
  }
  return [];
}

/**
 * Ability score increases from a race and its chosen subrace: { str: 2, ... }.
 * chosen is { mode, picks } from the wizard, for the increases the player chooses.
 */
function getRacialAbilityBonuses(raceName, subraceName, chosen) {
  const race = _rawRace(raceName);
  if (!race) return {};
  const subrace = subraceName ? getRaceInfo(raceName)?.subraces?.find(sr => sr.name === subraceName) : null;
  const bonuses = {};
  _raceAbilityEntries(race, subrace).forEach(entry => {
    Object.entries(entry).forEach(([ab, value]) => {
      if (typeof value === 'number') bonuses[ab] = (bonuses[ab] || 0) + value;
    });
  });
  const mode = getRaceAbilityModes(raceName, subraceName)[chosen?.mode || 0];
  (mode?.slots || []).forEach((slot, i) => {
    const ab = chosen?.picks?.[i];
    if (ab) bonuses[ab] = (bonuses[ab] || 0) + slot.amount;
  });
  return bonuses;
}

function getRaceInfo(name, source) {
  // Try exact match by name and source first, then by name alone
  let race = null;
  if (source) {
    race = DndData.races.find(r => r.name === name && r.source === source);
  }
  if (!race) {
    race = DndData.races.find(r => r.name === name);
  }
  if (!race) {
    // Handle "Name — Source 2014 (RAWCODE)" — raw source code is the definitive lookup key
    const mRaw = name.match(/^(.+?)\s+—\s+.+?\s+\(([^)]+)\)$/);
    if (mRaw) race = DndData.races.find(r => r.name === mRaw[1] && r.source === mRaw[2]);
    if (!race) {
      // Handle "Name — Source 2014" or "Name — Source '24" — strip trailing year before matching _src
      const mYear = name.match(/^(.+?)\s+—\s+(.+?)\s+(?:20\d{2}|'\d{2})$/);
      if (mYear) race = DndData.races.find(r => r.name === mYear[1] && r._src === mYear[2]);
      // Also try plain "Name — Source" without any year
      if (!race) {
        const mPlain = name.match(/^(.+?)\s+—\s+(.+)$/);
        if (mPlain) race = DndData.races.find(r => r.name === mPlain[1] && r._src === mPlain[2]);
      }
    }
  }
  if (!race) {
    // Check subraces / display names
    race = DndData.races.find(r => r._displayName === name);
  }
  if (!race) return null;

  // The nameless subrace 5etools emits for races with named variants is the race as the PHB
  // prints it (standard Human, Dragonborn, Half-Elf, Half-Orc, Tiefling), so it's a real choice.
  let subraces = _expandLineageVersions(DndData.subraces
    .filter(sr => sr.raceName === race.name && sr.raceSource === race.source)
    .map(sr => (sr.name ? sr : { ...sr, name: STANDARD_SUBRACE }))
    .sort((a, b) => (b.name === STANDARD_SUBRACE) - (a.name === STANDARD_SUBRACE)));
  // A subrace is chosen and saved by its name, so two books' subraces of one name (the DMG's and
  // Mordenkainen's Eladrin) would always be the first. The first keeps its name, so characters
  // saved with it still find it; a later one carries its book: "Eladrin (MTF)".
  const seenNames = new Set();
  subraces = subraces.map(sr => {
    if (!seenNames.has(sr.name)) { seenNames.add(sr.name); return sr; }
    const named = { ...sr, name: `${sr.name} (${sr.source})` };
    seenNames.add(named.name);
    return named;
  });

  // If no subraces but _versions exist, treat versions as lineage choices.
  // Skip versions that are optional-feature variants (name starts with "Variant") —
  // those correspond to inset sidebars (like Gift of the Aetherborn) and aren't real lineages.
  const _realVersions = (race._versions || []).filter(v => {
    if (/^variant\b/i.test(v.name || '')) return false;
    // Skip versions with no stat differences and no meaningful entries — they'd show a blank picker
    const hasStat = v.darkvision || v.speed || v.resist?.length || v.additionalSpells?.length
      || v.ability?.length || v.skillProficiencies?.length;
    const hasMod = v._mod && Object.keys(v._mod).length > 0;
    return hasStat || hasMod;
  });
  // Handle _abstract/_implementations pattern (e.g. Dragonborn).
  // _versions contains one entry with _abstract (name template using {{var}})
  // and _implementations (the 10 concrete color variants with their resist values).
  if (subraces.length === 0) {
    for (const v of (race._versions || [])) {
      if (!v._abstract || !Array.isArray(v._implementations)) continue;
      const nameTemplate = v._abstract.name || race.name;
      v._implementations.forEach(impl => {
        const vars = impl._variables || {};
        const srName = nameTemplate.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] || k);
        subraces.push({
          name: srName,
          source: race.source,
          _src: race._src,
          darkvision: impl.darkvision || 0,
          speed: impl.speed || null,
          resist: Array.isArray(impl.resist) ? impl.resist : (Array.isArray(impl._variables?.resist) ? impl._variables.resist : []),
          additionalSpells: null,
          entries: [],
        });
      });
    }
  }

  if (subraces.length === 0 && _realVersions.length > 0) {
    subraces = _realVersions.map(v => {
      // Step 1: extract entries from _mod operations
      const mods = Array.isArray(v._mod?.entries)
        ? v._mod.entries
        : (v._mod?.entries ? [v._mod.entries] : []);
      const entries = mods.flatMap(mod => {
        if (mod.mode === 'prependArr' || mod.mode === 'appendArr')
          return Array.isArray(mod.items) ? mod.items : [mod.items];
        if (mod.mode === 'replaceArr' && mod.items) {
          const item = mod.items;
          return item.entries ? (Array.isArray(item.entries) ? item.entries : [item.entries]) : [item];
        }
        return [];
      });

      // Step 2: find the default cantrip from the entries text
      // e.g. "You know the {@spell Thorn Whip|XPHB} cantrip" → "thorn whip"
      const entryText = entries.map(e => typeof e === 'string' ? e : JSON.stringify(e)).join(' ');
      const cantripMatch = entryText.match(/\{@spell ([^|}]+)\|/i);
      const defaultCantrip = cantripMatch ? cantripMatch[1].trim().toLowerCase() : null;

      // Step 3: process additionalSpells — replace any {choose} cantrip with the default
      const rawSpells = v.additionalSpells;
      const additionalSpells = (() => {
        if (!rawSpells) return null;
        const arr = Array.isArray(rawSpells) ? rawSpells : [rawSpells];
        if (!defaultCantrip) return arr;
        return arr.map(block => {
          const k1 = block.known?.['1'];
          if (!Array.isArray(k1)) return block;
          const replaced = k1.map(s =>
            (s && typeof s === 'object' && s.choose) ? defaultCantrip : s
          );
          return { ...block, known: { ...block.known, '1': replaced } };
        });
      })();

      // Build a display name: use v.name directly, or derive from _variables
      // e.g. Dragonborn versions have no name but have _variables.color → "Dragonborn (Black)"
      const srName = v.name
        || (v._variables?.color ? `${race.name} (${v._variables.color})` : null);
      if (!srName) return null; // skip versions with no identifiable name

      return {
        name: srName,
        source: race.source,
        _src: race._src,
        darkvision: v.darkvision || 0,
        speed: v.speed || null,
        resist: v.resist || [],
        additionalSpells,
        entries,
      };
    }).filter(Boolean);
  }

  const flySpeed = typeof race.speed === 'object' && race.speed.fly
    ? (race.speed.fly === true ? (typeof race.speed === 'number' ? race.speed : (race.speed?.walk || 30)) : race.speed.fly)
    : 0;
  const swimSpeed = typeof race.speed === 'object' && race.speed.swim
    ? (race.speed.swim === true ? (typeof race.speed === 'number' ? race.speed : (race.speed?.walk || 30)) : race.speed.swim)
    : 0;
  const climbSpeed = typeof race.speed === 'object' && race.speed.climb
    ? (race.speed.climb === true ? (race.speed?.walk || 30) : race.speed.climb)
    : 0;

  return {
    name: race.name,
    source: race.source,
    src: race._src,
    size: (race.size || ['M']).map(s => ({ S: 'Small', M: 'Medium', L: 'Large', T: 'Tiny', H: 'Huge', G: 'Gargantuan' }[s] || s)).join(' or '),
    sizes: (race.size || ['M']).map(s => ({ S: 'Small', M: 'Medium', L: 'Large', T: 'Tiny', H: 'Huge', G: 'Gargantuan' }[s] || s)),
    speed: typeof race.speed === 'number' ? race.speed : (race.speed?.walk || 30),
    flySpeed,
    swimSpeed,
    climbSpeed,
    darkvision: race.darkvision || 0,
    traits: entriesToText(race.entries),
    traitsHtml: entriesToHtml(race.entries),
    traitsRaw: race.entries || [],
    resist: race.resist || [],
    immune: race.immune || [],
    vulnerable: race.vulnerable || [],
    languageProf: race.languageProficiencies || [],
    skillProficiencies: race.skillProficiencies || [],
    toolProf: race.toolProficiencies?.[0] || {},
    abilityBonus: formatAbilityBonus(race),
    subraces,
    hasLineage: !!race.lineage,
    additionalSpells: race.additionalSpells || [],
  };
}

// Parse racial additionalSpells into a simple { cantrips, level3, level5 } structure.
// subraceName is used to select the right entry when additionalSpells entries have a "name" field.
// pickedCantrip is the cantrip chosen where the race gives "one cantrip of your choice from the X
// spell list" (High Elf, Kobold's Draconic Sorcery): result.cantripPick says which list, and how many.
function parseRacialSpells(additionalSpells, subraceName, subraceEntries, chosenBlockIndex, pickedCantrip = null) {
  // Strip the 5etools trailing marker (`#c` concentration, `#2` cast level, etc.)
  // AND any `|source` segment, in either order (e.g. "hellish rebuke#2",
  // "thaumaturgy|xphb#c"). The marker always sits at the very end of the string.
  const cleanSpellName = s => stripTags(s.replace(/#.*$/, '').replace(/\|[^|]*/g, '').trim());

  const result = { cantrips: [], level1: [], level3: [], level5: [], ability: null, abilityChoices: null, cantripChoices: null, cantripPick: null };
  if (!additionalSpells?.length) return result;

  // Detect multi-block cantrip choice: multiple unnamed blocks each with a single known.1 cantrip
  const isMultiChoice = additionalSpells.length > 1 && additionalSpells.every(b => {
    if (b.name) return false;
    const k1 = b.known?.['1'];
    const k1arr = Array.isArray(k1) ? k1 : (k1?._ ? (Array.isArray(k1._) ? k1._ : [k1._]) : null);
    return k1arr && k1arr.length === 1 && typeof k1arr[0] === 'string' && !b.innate;
  });

  if (isMultiChoice) {
    // Extract the cantrip name from each block for the choice UI
    result.cantripChoices = additionalSpells.map(b => {
      const k1 = b.known['1'];
      const spell = Array.isArray(k1) ? k1[0] : k1;
      return cleanSpellName(spell);
    });
  }

  // Find the matching spell block
  let block;
  if (isMultiChoice && chosenBlockIndex != null && additionalSpells[chosenBlockIndex]) {
    block = additionalSpells[chosenBlockIndex];
  } else {
    block = additionalSpells.find(b => !b.name || b.name === subraceName)
      || additionalSpells[0];
  }
  if (!block) return result;

  // Spellcasting ability
  if (block.ability) {
    if (typeof block.ability === 'string') result.ability = block.ability;
    else if (block.ability.choose) {
      const ch = block.ability.choose;
      // Handle both formats: ["int","wis","cha"] or {from: ["int","wis","cha"]}
      result.abilityChoices = Array.isArray(ch) ? ch : (ch.from || []);
    }
  }

  // Cantrips / always-known spells (known.1)
  // known['1'] can be a plain array OR { "_": [...] } (5etools class-independent known format);
  // a Kobold's Draconic Sorcery is known['_'] itself.
  const known1raw = block.known?.['1'] ?? block.known?.['_'];
  const known1 = Array.isArray(known1raw) ? known1raw
    : (known1raw?._ ? (Array.isArray(known1raw._) ? known1raw._ : [known1raw._]) : null);
  if (known1) {
    known1.forEach(s => {
      if (typeof s === 'string') {
        result.cantrips.push(cleanSpellName(s));
      } else if (s && typeof s === 'object' && s.choose) {
        // "One cantrip of your choice from the wizard spell list": the player picks it.
        const filter = typeof s.choose === 'string' ? s.choose : '';
        const listClass = /(^|\|)level=0(\||$)/i.test(filter) ? filter.match(/class=([^|]+)/i)?.[1]?.trim() : null;
        if (listClass) {
          result.cantripPick = { className: listClass, count: s.count || 1 };
          if (pickedCantrip) result.cantrips.push(pickedCantrip);
          return;
        }
        // Free-choice cantrip — find the default from the subrace entries text
        // e.g. "You know the {@spell Thorn Whip|XPHB} cantrip" → "thorn whip"
        const entriesText = (subraceEntries || []).map(e => typeof e === 'string' ? e : JSON.stringify(e)).join(' ');
        const m = entriesText.match(/\{@spell ([^|}]+)\|/i);
        if (m) result.cantrips.push(m[1].trim().toLowerCase());
      }
    });
  }

  // Spells gained by character level, however the data says they're used: a plain list,
  // per day, per rest or at will. Plain known cantrips were handled above.
  const listed = data => (Array.isArray(data) ? data : [
    ...Object.values(data?.daily || {}).flat(),
    ...Object.values(data?.rest || {}).flat(),
    ...(data?.will || []),
    ...(data?._ || []),
  ]);
  const gain = (lvl, data) => listed(data).forEach(s => {
    if (typeof s !== 'string') return;
    const level = parseInt(lvl) || 1;
    (level <= 1 ? result.level1 : level < 5 ? result.level3 : result.level5).push(cleanSpellName(s));
  });
  Object.entries(block.innate || {}).forEach(([lvl, data]) => gain(lvl, data));
  Object.entries(block.known || {}).forEach(([lvl, data]) => {
    const plain = (lvl === '1' || lvl === '_') && (Array.isArray(data) || data?._ || lvl === '_');
    if (!plain) gain(lvl, data);
  });

  // Deduplicate spell lists (some race data yields the same cantrip via multiple paths)
  result.cantrips = [...new Set(result.cantrips)];
  result.level1  = [...new Set(result.level1)];
  result.level3  = [...new Set(result.level3)];
  result.level5  = [...new Set(result.level5)];

  return result;
}

// How often a race's spells can be cast. Each spell has its own uses: every trait that lists
// two says "you can't cast that spell again", not either. "#2" on a name means it's cast as a
// 2nd-level spell. The data leaves some spells as a plain list, so the trait naming the spell
// settles those, and whether spell slots can cast it too.
// Returns [{ spells: [name], count, refresh, level, castLevel, slots }].
function getRacialSpellUses(additionalSpells, subraceName, traits = []) {
  if (!additionalSpells?.length) return [];
  const block = additionalSpells.find(b => !b.name || b.name === subraceName) || additionalSpells[0];
  const clean = s => stripTags(s.replace(/#.*$/, '').replace(/\|[^|]*/g, '').trim());
  const traitText = name => traits
    .map(t => JSON.stringify(t))
    .filter(t => t.toLowerCase().includes(`{@spell ${name.toLowerCase()}`))
    .join(' ');
  const uses = [];
  const add = (spell, count, refresh, level) => {
    const name = clean(spell);
    uses.push({
      spells: [name], count, refresh, level,
      castLevel: parseInt(spell.match(/#(\d)/)?.[1]) || null,
      slots: /using (any )?spell slots/i.test(traitText(name)),
    });
  };
  const collect = (lists, refresh, level) => Object.entries(lists || {}).forEach(([count, names]) => {
    names.filter(n => typeof n === 'string').forEach(s => add(s, parseInt(count) || 1, refresh, level));
  });
  [block.innate, block.known].forEach((group, g) => Object.entries(group || {}).forEach(([lvl, data]) => {
    const level = parseInt(lvl) || 1;
    if (Array.isArray(data)) {
      // Known cantrips are also a plain list, and need no counting.
      if (g === 1) return;
      data.filter(s => typeof s === 'string').forEach(s => {
        const text = traitText(clean(s));
        if (/unlimited number of times/i.test(text)) return;
        add(s, 1, /short or long rest/i.test(text) ? 'sr' : 'lr', level);
      });
      return;
    }
    collect(data.daily, 'lr', level);
    collect(data.rest, 'sr', level);
  }));
  return uses;
}

// A spell's dice at the level it's cast: from its data's scaling tags, or for a cantrip, the
// character's level. A step that can't be added to the same dice (a new die type) is left out.
function scaleSpellDice(spell, dice, castLevel, characterLevel) {
  if (!dice?.length) return dice || [];
  if (!spell.level) {
    const rows = [spell.scalingLevelDice].flat().filter(Boolean);
    // The text lists every tier; only the one reached is a roll to offer.
    return [...new Set(dice.map(expr => {
      const row = rows.find(r => Object.values(r.scaling || {}).includes(expr));
      if (!row) return expr;
      const reached = Object.keys(row.scaling).map(Number).filter(l => l <= characterLevel).sort((a, b) => b - a)[0];
      return row.scaling[reached] || expr;
    }))];
  }
  const level = castLevel || spell.level;
  if (level <= spell.level) return dice;
  const tags = [...JSON.stringify(spell.entriesHigherLevel || '').matchAll(/\{@scale(?:damage|dice) ([^|}]+)\|([^|}]+)\|([^|}]+)/g)]
    .map(m => ({ bases: m[1].split(';'), levels: m[2], add: m[3] }));
  const steps = levels => {
    const range = levels.match(/^(\d+)-(\d+)$/);
    if (range) return Math.max(0, Math.min(level, +range[2]) - +range[1]);
    const list = levels.split(',').map(Number);
    return list.filter(l => l <= level).length - 1;
  };
  return dice.map(expr => {
    const found = tags.filter(t => t.bases.some(b => expr === b || expr.startsWith(`${b} `) || expr.startsWith(`${b}+`)));
    // Two different steps for one set of dice aren't a simple sum (Elemental Weapon).
    if (found.length !== 1) return expr;
    const parts = expr.match(/^(\d+)d(\d+)(.*)$/);
    const add = found[0].add.match(/^(\d+)d(\d+)$/);
    if (!parts || !add || parts[2] !== add[2]) return expr;
    return `${+parts[1] + steps(found[0].levels) * +add[1]}d${parts[2]}${parts[3]}`;
  });
}

// Spells that swing the weapon as part of casting them.
const WEAPON_SPELLS = ['booming blade', 'green-flame blade'];
// Spells cast first, that then change a weapon attack. The dice, where there are any, go on the hit.
const HIT_RIDER_SPELLS = {
  'searing smite': true, 'thunderous smite': true, 'wrathful smite': true, 'branding smite': true,
  'blinding smite': true, 'staggering smite': true, 'banishing smite': true, 'zephyr strike': true,
  "hunter's mark": true, hex: true, 'divine favor': true, 'elemental weapon': true, 'holy weapon': true,
  'flame arrows': true,
  // These change the attack another way, so they add no dice to the hit.
  'ensnaring strike': false, 'hail of thorns': false, 'lightning arrow': false,
};
// Riders that work on the next hit only ("the next time you hit"). The rest add to every hit while they last.
const ONCE_RIDER_SPELLS = ['searing smite', 'thunderous smite', 'wrathful smite', 'branding smite', 'blinding smite',
  'staggering smite', 'banishing smite', 'zephyr strike', 'ensnaring strike', 'hail of thorns', 'lightning arrow'];
// Spells that make several separate hits, each rolled by itself.
const MULTI_HIT_SPELLS = {
  'scorching ray': { noun: 'Ray', base: 3, perLevel: 1, attack: true },
  'eldritch blast': { noun: 'Beam', byLevel: { 1: 1, 5: 2, 11: 3, 17: 4 }, attack: true, dice: '1d10' },
  'magic missile': { noun: 'Dart', base: 3, perLevel: 1, attack: false },
  'steel wind strike': { noun: 'Target', base: 5, perLevel: 0, attack: true },
};

// The data can't tell when these spells' dice happen, because other wording gets in the way.
// Their damage comes after the casting, on a later action, or only if something else happens.
const LATER_DICE_SPELLS = [
  'contact other plane', 'elemental bane', 'flame blade', 'geas', 'glyph of warding', 'investiture of ice',
  'investiture of wind', "melf's minute meteors", 'phantasmal force', 'phantasmal killer', 'shadow blade',
  'storm of vengeance', 'symbol', "tenser's transformation", 'magic stone', 'crown of stars', 'wrath of nature',
  'storm sphere', 'wall of light', "bigby's hand",
];
// Damage with no attack or save to go with it.
const PLAIN_DAMAGE_SPELLS = ['heat metal', 'life transference'];

// Divine Smite: 2d8 from a 1st-level slot, 1d8 more per slot level, up to 5d8.
// Undead and fiends take 1d8 more, even past that limit.
function divineSmiteDice(slotLevel, undeadOrFiend) {
  return `${Math.min(5, slotLevel + 1) + (undeadOrFiend ? 1 : 0)}d8`;
}

// A spell scroll has its own save DC and attack bonus (Dungeon Master's Guide).
const SCROLL_CAST_STATS = [[13, 5], [13, 5], [13, 5], [15, 7], [15, 7], [17, 9], [17, 9], [18, 10], [18, 10], [19, 11]];
function scrollCastStats(spellLevel) {
  const [dc, attack] = SCROLL_CAST_STATS[spellLevel] || SCROLL_CAST_STATS[0];
  return { dc, attack };
}

function isWeaponSpell(spell) {
  return WEAPON_SPELLS.includes((spell?.name || '').toLowerCase());
}

function _reachedTier(scaling, characterLevel) {
  const tier = Object.keys(scaling || {}).map(Number).filter(l => l <= characterLevel).sort((a, b) => b - a)[0];
  return tier === undefined ? null : scaling[tier];
}

// How casting a spell rolls, from its data. dice is the spell's dice at this level.
// type: 'attack' 'save' 'heal' 'pool' 'multi' 'weapon' 'rider' 'later' 'none'.
function getSpellRollPlan(spell, dice, castLevel, characterLevel) {
  const name = (spell.name || '').toLowerCase();
  const raw = JSON.stringify(spell.entries || []);
  const damageTypes = (spell.damageInflict || []).join(' or ');
  const plan = { type: 'none', dice: [], damageType: damageTypes, addMod: false };

  // The first dice in the text, any dice added straight onto them, and what they are.
  const first = raw.match(/\{@(?:damage|dice) ([^}|]+)[^}]*\}((?: \+ \{@(?:damage|dice) [^}|]+[^}]*\})*)([^"]{0,80})/);
  if (first && dice?.length) {
    const joined = (first[2].match(/\{@/g) || []).length;
    plan.dice = dice.slice(0, joined + 1);
    plan.addMod = /^ \+ your spellcasting ability modifier/.test(first[3]);
    plan.damageType = first[3].match(/^(?: \+ your spellcasting ability modifier)? ([a-z]+(?:,? (?:or )?[a-z]+)*?) damage/)?.[1] || damageTypes;
  }

  if (isWeaponSpell(spell)) {
    const rows = [spell.scalingLevelDice].flat().filter(Boolean);
    const onHit = rows.find(r => /on hit/.test(r.label));
    const other = rows.find(r => r !== onHit);
    const text = other ? _reachedTier(other.scaling, characterLevel) : null;
    return {
      type: 'weapon', melee: true, damageType: damageTypes, addMod: false,
      dice: onHit ? [_reachedTier(onHit.scaling, characterLevel)].filter(Boolean) : [],
      later: text ? {
        label: other.label,
        dice: (text.match(/\d+d\d+/) || [''])[0],
        addMod: text.includes('spellcasting_mod'),
      } : null,
    };
  }
  const multi = MULTI_HIT_SPELLS[name];
  if (multi) {
    const level = castLevel || spell.level;
    const hits = multi.byLevel
      ? parseInt(_reachedTier(multi.byLevel, characterLevel))
      : multi.base + Math.max(0, level - spell.level) * multi.perLevel;
    return { ...plan, type: 'multi', attack: multi.attack, hits, noun: multi.noun, dice: [multi.dice || plan.dice[0]].filter(Boolean) };
  }
  if (name in HIT_RIDER_SPELLS) {
    return {
      ...plan, type: 'rider', dice: HIT_RIDER_SPELLS[name] ? plan.dice : [],
      melee: /melee weapon attack/.test(raw) && !/ranged weapon attack/.test(raw),
      ranged: /ranged weapon attack|ammunition/.test(raw),
    };
  }
  if (!plan.dice.length || name === 'soul cage') return { ...plan, type: 'none' };
  if (name === 'regenerate') return { ...plan, type: 'heal', damageType: '' };
  if (LATER_DICE_SPELLS.includes(name)) return { ...plan, type: 'later', attack: !!spell.spellAttack?.length };
  if (PLAIN_DAMAGE_SPELLS.includes(name)) return { ...plan, type: 'damage' };
  const lasts = (spell.duration || []).some(d => d.type !== 'instant');
  const happensLater = lasts && /enters|starts? (?:its|their) turn|start of each of|ends? (?:its|their) turn/.test(raw);
  if (spell.spellAttack?.length && spell.damageInflict?.length) return { ...plan, type: 'attack' };
  if (spell.damageInflict?.length && happensLater) return { ...plan, type: 'later' };
  if (spell.damageInflict?.length && spell.savingThrow?.length) {
    return { ...plan, type: 'save', save: spell.savingThrow[0], half: /half as much|half the/i.test(raw) };
  }
  if (spell.damageInflict?.length) return { ...plan, type: 'none' };
  if (/Roll \{@dice [^}]+\}[^"]*hit points/.test(raw)) return { ...plan, type: 'pool' };
  if (/regains? [^."]*hit points/i.test(raw)) return { ...plan, type: happensLater ? 'later' : 'heal', damageType: '' };
  if (/\{@dice [^}]+\}[^."]*temporary hit points|temporary hit points[^."]*\{@dice/i.test(raw) && !/Bear's Endurance/.test(raw)) {
    return { ...plan, type: 'heal', temp: true, damageType: '' };
  }
  return { ...plan, type: 'none' };
}

function formatAbilityBonus(race) {
  if (!race.ability || !race.ability.length) {
    if (race.lineage) return 'Lineage (choose your own)';
    return 'None';
  }
  const parts = [];
  race.ability.forEach(ab => {
    Object.entries(ab).forEach(([key, val]) => {
      if (typeof val === 'number') parts.push(`${key.toUpperCase()} +${val}`);
    });
    if (ab.choose) {
      const { from, count = 1, amount = 1 } = ab.choose;
      // Nearly every ability is "any": listing them all says less in more space.
      if (!from || from.length >= 5) {
        parts.push(`+${amount} to any${count > 1 ? ` ${count}` : ''}`);
      } else {
        parts.push(`+${amount} to ${count > 1 ? `${count} of ` : ''}${from.map(a => a.toUpperCase()).join(' or ')}`);
      }
    }
  });
  return parts.join('; ') || 'None';
}

// A race's speeds with its lineage, in feet: { walk, fly, swim, climb }, 0 for one it doesn't have.
// A lineage's own speed (a Wood Elf's 35, a Water Genasi's swimming) wins over the race's, and one
// the data gives as true is the same as the walking speed.
function getRaceSpeeds(raceInfo, subrace) {
  const own = subrace?.speed;
  const walk = typeof own === 'number' ? own : (parseInt(own?.walk) || raceInfo?.speed || 30);
  const of = kind => {
    const v = own && typeof own === 'object' && own[kind] !== undefined ? own[kind] : raceInfo?.[`${kind}Speed`];
    return v === true ? walk : (parseInt(v) || 0);
  };
  return { walk, fly: of('fly'), swim: of('swim'), climb: of('climb') };
}

// The spells a chosen lineage gives. A lineage with its own list uses it. One whose trait
// replaces the race's spell trait (Winged Tiefling) has none. The rest keep the race's.
function getLineageSpells(raceInfo, subrace) {
  if (subrace?.additionalSpells?.length) return subrace.additionalSpells;
  if (subrace?.entries?.some(e => e?.data?.overwrite)) return [];
  return raceInfo?.additionalSpells || [];
}

// What a race and its lineage do to damage: the types it resists, is immune to and is vulnerable to,
// and resistChoice, the types to choose one resistance from (a Dragonborn's), or null. With a table
// of dragons, ancestry lists each dragon with its damage type and breath. A lineage's own resistance
// replaces the race's, and one that replaces the Damage Resistance trait (Draconblood, Ravenite) has none.
function getRaceDefenses(raceInfo, subrace) {
  const out = { resist: [], immune: [], vulnerable: [], resistChoice: null, ancestry: null };
  if (!raceInfo) return out;
  const types = list => (list || []).filter(t => typeof t === 'string').map(t => t.toLowerCase());
  const dropped = (subrace?.entries || []).some(e => /^damage resistance$/i.test(e?.data?.overwrite || ''));
  const resist = subrace?.resist?.length ? subrace.resist : (dropped ? [] : raceInfo.resist || []);
  out.resist = types(resist);
  out.immune = types(subrace?.immune?.length ? subrace.immune : raceInfo.immune);
  out.vulnerable = types(subrace?.vulnerable?.length ? subrace.vulnerable : raceInfo.vulnerable);
  const choice = resist.find(r => r?.choose?.from);
  if (choice) {
    out.resistChoice = types(choice.choose.from);
    const table = (raceInfo.traitsRaw || [])
      .filter(e => /^draconic ancestry$/i.test(e?.name || ''))
      .flatMap(e => e.entries || [])
      .find(x => x?.type === 'table' && x.rows?.length);
    if (table) {
      out.ancestry = table.rows
        .map(r => ({ dragon: stripTags(String(r[0])), type: stripTags(String(r[1])).toLowerCase(), breath: stripTags(String(r[2] || '')) }))
        .filter(a => out.resistChoice.includes(a.type));
    }
  }
  return out;
}

// An eladrin's season (Mordenkainen's Tome of Foes, Monsters of the Multiverse): it decides what
// Fey Step does besides the teleport, and can change when a long rest ends. The rules give it as
// a list in Fey Step with an item per season.
const SEASONS = ['Autumn', 'Winter', 'Spring', 'Summer'];
const _isSeasonList = x => x?.type === 'list' && Array.isArray(x.items) && x.items.length > 1
  && x.items.every(i => SEASONS.includes(i?.name));

// The season items ({ name, entry }) in these entries, or none.
function seasonItems(entries) {
  for (const x of entries || []) {
    if (!x || typeof x !== 'object') continue;
    if (_isSeasonList(x)) return x.items;
    const inner = seasonItems(x.entries);
    if (inner.length) return inner;
  }
  return [];
}

// The race's (or lineage's) seasons: the items of the trait that lists them, or none.
function raceSeasons(raceInfo, subrace) {
  const own = seasonItems(subrace?.entries);
  return own.length ? own : seasonItems(raceInfo?.traitsRaw);
}

// The entries with each list of seasons cut to the chosen season. With no season, as they are.
function withSeason(entries, season) {
  if (!season || !Array.isArray(entries)) return entries;
  return entries.map(x => {
    if (!x || typeof x !== 'object') return x;
    if (_isSeasonList(x)) {
      const items = x.items.filter(i => i.name === season);
      return items.length ? { ...x, items } : x;
    }
    return Array.isArray(x.entries) ? { ...x, entries: withSeason(x.entries, season) } : x;
  });
}

// What the lineage picker compares: { ability, spells, traits, darkvision, speed, resist, source }.
function getLineageSummary(raceInfo, subrace) {
  const race = DndData.races.find(r => r.name === raceInfo.name && r.source === raceInfo.source);
  const ability = _raceAbilityEntries(race, subrace);
  const ownSpells = subrace.additionalSpells?.length > 0;
  const traits = (subrace.entries || [])
    // Descriptive entries that don't help to compare one lineage with another.
    .filter(e => e && typeof e === 'object' && e.name && !/^(Appearance|Age|Alignment|Size|Languages?)$/.test(e.name))
    // With its own spell list, a trait that replaces the race's spells would only repeat that list.
    .filter(e => !(ownSpells && e.data?.overwrite))
    .map(e => ({ name: e.name, text: entriesToText(e.entries) }));
  return {
    ability: formatAbilityBonus({ ability, lineage: race?.lineage }),
    spells: parseRacialSpells(getLineageSpells(raceInfo, subrace), subrace.name, subrace.entries),
    traits,
    // Left out when a trait already says it, like Superior Darkvision.
    darkvision: subrace.darkvision && subrace.darkvision !== raceInfo.darkvision && !traits.some(t => /darkvision/i.test(t.name)) ? subrace.darkvision : null,
    speed: subrace.speed ?? null,
    resist: (subrace.resist || []).filter(r => typeof r === 'string'),
    source: subrace.source || '',
  };
}

// A spell's name as the rules data writes it, from the lower-case form racial spell lists use.
function spellDisplayName(name) {
  const lower = String(name).toLowerCase();
  return DndData.spells.find(s => s.name.toLowerCase() === lower)?.name
    || String(name).replace(/\b\w/g, c => c.toUpperCase());
}

function _extractSuggestedCharacteristics(entries) {
  const result = { traits: [], ideals: [], bonds: [], flaws: [] };
  const findTables = (arr) => {
    for (const e of (arr || [])) {
      if (!e || typeof e !== 'object') continue;
      if (e.type === 'table' && Array.isArray(e.colLabels)) {
        const label = (e.colLabels[1] || e.colLabels[0] || '').toLowerCase();
        const rows = (e.rows || []).map(r => stripTags(String(r[1] || r[0] || ''))).filter(Boolean);
        if (label.includes('personality') || label.includes('trait')) result.traits = rows;
        else if (label.includes('ideal')) result.ideals = rows;
        else if (label.includes('bond')) result.bonds = rows;
        else if (label.includes('flaw')) result.flaws = rows;
      }
      if (e.entries) findTables(e.entries);
    }
  };
  findTables(entries);
  return result;
}

// A background's characteristic lists. Some (like City Watch) say to use another background's
// tables instead, so those fill in whatever it lacks: { traits, ideals, bonds, flaws, from }.
function getBackgroundCharacteristics(bg) {
  const lists = _extractSuggestedCharacteristics(bg.entries);
  const reference = JSON.stringify(bg.entries || []).match(/Use the tables for the \{@background ([^}|]+)/i);
  if (!reference) return { ...lists, from: null };
  const other = DndData.backgrounds.find(b => b.name.toLowerCase() === reference[1].trim().toLowerCase());
  if (!other) return { ...lists, from: null };
  const theirs = _extractSuggestedCharacteristics(other.entries);
  ['traits', 'ideals', 'bonds', 'flaws'].forEach(k => { if (!lists[k].length) lists[k] = theirs[k]; });
  return { ...lists, from: other.name };
}

// ---- BACKGROUND FAMILIES ----
// A variant is a background that copies another, or is named "Variant Parent (Kind)".
function _backgroundParentName(bg) {
  const byName = name => DndData.backgrounds.find(b => b.name === name);
  if (bg._copy) {
    let root = bg;
    while (root._copy && byName(root._copy.name)) root = byName(root._copy.name);
    if (root !== bg) return root.name;
  }
  const named = bg.name.match(/^Variant (.+?) \(/);
  return named && byName(named[1]) ? named[1] : null;
}

// { parent, variants } for any background in the family, by name. Null if it isn't known.
function getBackgroundFamily(name) {
  const bg = DndData.backgrounds.find(b => b.name === name);
  if (!bg) return null;
  const parentName = _backgroundParentName(bg) || bg.name;
  return {
    parent: DndData.backgrounds.find(b => b.name === parentName),
    variants: DndData.backgrounds
      .filter(b => _backgroundParentName(b) === parentName)
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// The short name for a variant's tab: "Variant Criminal (Spy)" is Spy under Criminal.
function backgroundVariantLabel(variant, parentName) {
  const name = variant.name;
  const variantOf = name.match(/^Variant .+? \((.+)\)$/);
  if (variantOf) return variantOf[1];
  const inBrackets = name.match(/^(.+?) \((.+)\)$/);
  if (inBrackets) return inBrackets[1] === parentName ? inBrackets[2] : inBrackets[1];
  return name.replace(new RegExp(`\\s*${parentName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*`, 'i'), '').trim() || name;
}

// What a family's top-level entry says in the wizard's list.
function backgroundFamilyLabel(bg) {
  const base = `${bg.name} — ${bg._src}`;
  const { variants } = getBackgroundFamily(bg.name);
  if (!variants.length) return base;
  const names = variants.map(v => backgroundVariantLabel(v, bg.name)).join(', ');
  return `${base} (${variants.length} variant${variants.length > 1 ? 's' : ''}: ${names})`;
}

// Back from that label to something getBackgroundInfo understands.
function stripBackgroundFamilyLabel(text) {
  return String(text || '').replace(/ \(\d+ variants?: .*\)$/, '');
}

// How a variant differs from its parent, as short phrases.
function describeBackgroundDifference(variant, parent) {
  const changes = [];
  const named = bg => (bg.entries || []).filter(e => e && typeof e === 'object' && e.name).map(e => e.name);
  const clean = n => n.replace(/^Feature:\s*/, '');
  const ours = named(variant);
  const theirs = named(parent);
  const added = ours.filter(n => !theirs.includes(n));
  const removed = theirs.filter(n => !ours.includes(n));
  const addedFeatures = added.filter(n => /^Feature:/.test(n));
  const removedFeatures = removed.filter(n => /^Feature:/.test(n));
  addedFeatures.forEach((n, i) => {
    changes.push(removedFeatures[i] ? `${clean(n)} replaces ${clean(removedFeatures[i])}` : `Adds ${clean(n)}`);
  });
  added.filter(n => !/^Feature:/.test(n)).forEach(n => changes.push(n === variant.name ? 'Adds notes on this variant' : `Adds ${clean(n)}`));
  removed.filter(n => !/^Feature:/.test(n)).forEach(n => changes.push(`Drops ${n}`));

  // Entries both have, but worded differently.
  const entryOf = (bg, name) => (bg.entries || []).find(e => e?.name === name);
  ours.filter(n => theirs.includes(n) && JSON.stringify(entryOf(variant, n)) !== JSON.stringify(entryOf(parent, n)))
    .forEach(n => changes.push(`Changes ${clean(n)}`));
  const plainText = bg => (bg.entries || []).filter(e => !(e && typeof e === 'object' && e.name));
  if (!changes.length && JSON.stringify(plainText(variant)) !== JSON.stringify(plainText(parent))) changes.push('Changes its description');

  // Proficiencies, in plain words.
  const words = key => key.split('|')[0].replace(/^any/, 'any ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  const describe = list => Object.entries(list?.[0] || {}).flatMap(([key, value]) => {
    if (key === 'choose') return [`${value.from?.map(words).join(' or ') || 'any'}`];
    return [typeof value === 'number' && value > 1 ? `${value} of ${words(key)}` : words(key)];
  }).sort().join(', ');
  [['skillProficiencies', 'Skills'], ['toolProficiencies', 'Tools'], ['languageProficiencies', 'Languages']].forEach(([field, label]) => {
    if (describe(variant[field]) !== describe(parent[field])) {
      changes.push(`${label}: ${describe(variant[field]) || 'none'} (${parent.name} has ${describe(parent[field]) || 'none'})`);
    }
  });
  if (JSON.stringify(variant.startingEquipment) !== JSON.stringify(parent.startingEquipment)
    || _backgroundEquipmentText(variant) !== _backgroundEquipmentText(parent)) changes.push('Different starting equipment');
  return [...new Set(changes)];
}

// ---- BACKGROUND SUMMARY AND CHOICES ----
const ARTISAN_TOOL_NAMES = ["Alchemist's Supplies", "Brewer's Supplies", "Calligrapher's Supplies", "Carpenter's Tools", "Cartographer's Tools", "Cobbler's Tools", "Cook's Utensils", "Glassblower's Tools", "Jeweler's Tools", "Leatherworker's Tools", "Mason's Tools", "Painter's Supplies", "Potter's Tools", "Smith's Tools", "Tinker's Tools", "Weaver's Tools", "Woodcarver's Tools"];
const INSTRUMENT_NAMES = ['Bagpipes', 'Bandore', 'Cittern', 'Drum', 'Dulcimer', 'Flute', 'Horn', 'Lute', 'Lyre', 'Pan Flute', 'Shawm', 'Viol', 'Yarting'];
const GAMING_SET_NAMES = ['Dice Set', 'Dragonchess Set', 'Playing Card Set', 'Three-Dragon Ante Set'];
const OTHER_TOOL_NAMES = ['Disguise Kit', 'Forgery Kit', 'Herbalism Kit', "Navigator's Tools", "Poisoner's Kit", "Thieves' Tools"];
const _SUMMARY_ITEM = /^(Skill Proficiencies|Tool Proficiencies|Languages|Languages and Tool Proficiencies|Equipment):?$/;

// The words a background's summary list uses for its equipment.
function _backgroundEquipmentText(bg) {
  for (const e of bg?.entries || []) {
    const item = e?.type === 'list' ? (e.items || []).find(i => /^Equipment/.test(i?.name || '')) : null;
    if (item) return entriesToText(item.entry ?? item.entries);
  }
  return null;
}

// True for a variant that rewords its equipment without changing the data its picker uses,
// so the picker alone would show the parent's gear.
function _variantRewordsEquipment(bg) {
  const parentName = _backgroundParentName(bg);
  const parent = parentName ? DndData.backgrounds.find(b => b.name === parentName) : null;
  return !!parent && JSON.stringify(bg.startingEquipment) === JSON.stringify(parent.startingEquipment)
    && _backgroundEquipmentText(bg) !== _backgroundEquipmentText(parent);
}

// The opening list of a background's text, as { rows, entries }: rows are what it grants, in
// the book's own words, and entries are the text without them. Equipment is left out when
// the equipment picker already shows it.
function _splitBackgroundSummary(bg) {
  const rows = [];
  const hideEquipment = bg.startingEquipment?.length && !_variantRewordsEquipment(bg);
  const isSummaryItem = item => _SUMMARY_ITEM.test(item?.name || '')
    && !(/^Equipment/.test(item.name) && !bg.startingEquipment?.length);
  const entries = (bg.entries || []).flatMap(e => {
    if (!e || e.type !== 'list' || !(e.items || []).some(isSummaryItem)) return [e];
    e.items.filter(isSummaryItem).filter(item => !(/^Equipment/.test(item.name) && hideEquipment)).forEach(item => {
      rows.push({ label: item.name.replace(/:$/, ''), text: entriesToText(item.entry ?? item.entries) });
    });
    const rest = e.items.filter(item => !isSummaryItem(item));
    return rest.length ? [{ ...e, items: rest }] : [];
  });
  return { rows, entries };
}

// What a background asks the player to choose: { skills: { from, count }, tools: [{ label, options }] }.
// Instruments and gaming sets on their own have their own pickers in the wizard.
function getBackgroundChoices(info) {
  const skillProf = info?.skillProf || {};
  const skills = skillProf.choose
    ? { from: skillProf.choose.from, count: skillProf.choose.count || 1 }
    : (skillProf.any ? { from: ALL_SKILL_KEYS, count: skillProf.any === true ? 1 : skillProf.any } : null);
  return { skills, tools: getToolSlots(info?.toolProf) };
}

// The tools a proficiency list names outright, in the app's spelling.
function getFixedTools(toolProf) {
  return Object.entries(toolProf || {})
    .filter(([key, value]) => value === true && !/^any/i.test(key) && key.toLowerCase() !== 'gaming set')
    .map(([key]) => key.split('|')[0].replace(/\b\w/g, c => c.toUpperCase()).replace(/'S\b/g, "'s"));
}

// One slot per tool the list leaves to the player: [{ options: [{ group, names }] }].
// A lone instrument or gaming set has its own picker in the background step (see below).
function getToolSlots(toolProf, { includeSingleKinds = false } = {}) {
  const ARTISAN = { group: "Artisan's Tools", names: ARTISAN_TOOL_NAMES };
  const INSTRUMENTS = { group: 'Musical Instruments', names: INSTRUMENT_NAMES };
  const GAMING = { group: 'Gaming Sets', names: GAMING_SET_NAMES };
  const optionsFor = kind => {
    const key = String(kind).split('|')[0];
    if (/artisan/i.test(key)) return [ARTISAN];
    if (/musical instrument/i.test(key)) return [INSTRUMENTS];
    if (/gaming set/i.test(key)) return [GAMING];
    return [{ group: 'Tools', names: [key.replace(/\b\w/g, c => c.toUpperCase()).replace(/'S\b/g, "'s")] }];
  };
  const times = (value, options) => Array.from({ length: typeof value === 'number' ? value : 1 }, () => ({ options }));
  return Object.entries(toolProf || {}).flatMap(([key, value]) => {
    if (/anyArtisansTool/i.test(key)) return times(value, [ARTISAN]);
    if (includeSingleKinds && /anyMusicalInstrument/i.test(key)) return times(value, [INSTRUMENTS]);
    if (includeSingleKinds && /anyGamingSet/i.test(key)) return times(value, [GAMING]);
    if (key === 'any') return times(value, [ARTISAN, INSTRUMENTS, GAMING, { group: 'Other Tools', names: OTHER_TOOL_NAMES }]);
    if (key === 'choose') return times(value.count || 1, value.from.flatMap(optionsFor));
    return [];
  });
}

// A background whose tools are one of a few sets (House Agent: by house, ERLW p.53): each set with
// what its table calls it, "Deneith or Orien: One gaming set and vehicles (land)". Null for the rest.
function _backgroundToolSets(bg) {
  const sets = bg.toolProficiencies || [];
  if (sets.length < 2) return null;
  const findTable = list => {
    for (const e of list || []) {
      if (!e || typeof e !== 'object') continue;
      if (e.type === 'table' && /tool/i.test(e.caption || '')) return e;
      const inner = findTable(e.entries || e.items);
      if (inner) return inner;
    }
    return null;
  };
  const table = findTable(bg.entries);
  const token = key => (key === 'anyGamingSet' ? 'gaming set' : key === 'anyMusicalInstrument' ? 'musical instrument'
    : key.replace(/\s*\(.*\)$/, '').toLowerCase());
  const title = key => (key === 'anyGamingSet' ? 'one gaming set' : key === 'anyMusicalInstrument' ? 'one musical instrument' : key);
  return {
    label: table?.colLabels?.[0] || 'Tool Proficiencies',
    options: sets.map(set => {
      const keys = Object.keys(set);
      const rows = (table?.rows || []).filter(r => keys.every(k => stripTags(String(r[1] || '')).toLowerCase().includes(token(k))));
      const what = rows.length ? stripTags(String(rows[0][1])) : keys.map(title).join(' and ');
      return { toolProf: set, label: rows.length ? `${rows.map(r => stripTags(String(r[0]))).join(' or ')}: ${what}` : what };
    }),
  };
}

function getBackgroundInfo(name) {
  // Support "Name — Source" format for disambiguating duplicates
  let bg = DndData.backgrounds.find(b => b.name === name);
  if (!bg) {
    const m = name.match(/^(.+?)\s+—\s+(.+)$/);
    if (m) bg = DndData.backgrounds.find(b => b.name === m[1] && b._src === m[2]);
  }
  if (!bg) return null;
  return {
    name: bg.name,
    source: bg.source,
    src: bg._src,
    skillProf: bg.skillProficiencies?.[0] || {},
    toolProf: bg.toolProficiencies?.[0] || {},
    description: entriesToText(bg.entries),
    descriptionHtml: entriesToHtml(_splitBackgroundSummary(bg).entries),
    descriptionEntries: _splitBackgroundSummary(bg).entries,
    summaryRows: _splitBackgroundSummary(bg).rows,
    startingEquipment: bg.startingEquipment || null,
    languageProf: bg.languageProficiencies?.[0] || {},
    // Clan Crafter: Dwarvish, or one of your choice if you already speak Dwarvish.
    languageAlternatives: (bg.languageProficiencies || []).length > 1 ? bg.languageProficiencies : null,
    suggestedCharacteristics: getBackgroundCharacteristics(bg),
    // Tools that are one of a few sets (House Agent), with the background's own names for them.
    toolSets: _backgroundToolSets(bg),
    // The feat it gives (Wildspacer: Tough), or the ones you choose one of (Rewarded, Ruined).
    featOptions: (bg.feats || []).flatMap(o => Object.keys(o || {}).filter(k => o[k] === true))
      .map(k => k.split('|')[0]).map(k => (DndData.feats || []).find(f => f.name.toLowerCase() === k.toLowerCase())?.name || k),
  };
}

// The language a race's data only calls "other": its own (Leonin, Quori, Keldon), named in its
// Languages trait (the lineage's first, then the race's), else the race's name.
function _raceOwnLanguage(race, sub, langProf) {
  const findLang = list => {
    for (const e of list || []) {
      if (!e || typeof e !== 'object') continue;
      if (/^languages?$/i.test(e.name || '')) return e;
      const inner = findLang(e.entries || e.items);
      if (inner) return inner;
    }
    return null;
  };
  const entry = findLang(sub?.entries) || findLang(race?.entries);
  const text = (entry ? [].concat(entry.entries || []).filter(x => typeof x === 'string').join(' ') : '').split(/\.\s/)[0];
  const named = new Set(Object.keys(langProf || {}).filter(k => langProf[k] === true && k !== 'other').map(k => k.toLowerCase()));
  const skip = n => !n || /^common\b/i.test(n) || named.has(n.toLowerCase());
  const tagged = [...text.matchAll(/\{@language ([^|}]+)/g)].map(m => m[1].trim()).filter(n => !skip(n));
  if (tagged.length) return tagged[0];
  const plain = text.replace(/\{@\w+ ([^|}]+)[^}]*\}/g, '$1').replace(/\([^)]*\)/g, '').replace(/^.*?\bwrite\s+/i, '');
  const names = plain.split(/,\s*(?:and\s+)?|\s+and\s+/).map(s => s.replace(/[.\s]+$/, '').trim())
    .filter(n => /^[A-Z][\w'-]*$/.test(n) && !skip(n));
  return names[0] || String(race?.name || '').replace(/\s*\(.*\)$/, '') || 'Other';
}

// A race's languages with its lineage's, { fixed, chooseCount }. A lineage that lists languages
// replaces the race's when its data says so (Duergar, High Elf, Deep Gnome), else adds to them
// (Sea Elf's Aquan, Mark of Finding's Goblin).
function getRaceLanguages(raceName, subraceName) {
  const race = raceName ? _rawRace(raceName) : null;
  if (!race) return { fixed: [], chooseCount: 0 };
  const sub = subraceName ? getRaceInfo(raceName)?.subraces?.find(s => s.name === subraceName) : null;
  // A race made the newer way (Monsters of the Multiverse, Spelljammer, Van Richten's lineages)
  // has no languages of its own: Common and one other of your choice (MPMM p.5, VRGR p.19).
  const raceLp = race.languageProficiencies?.[0] || (race.lineage ? { common: true, anyStandard: 1 } : {});
  const subLp = sub?.languageProficiencies?.[0];
  const lp = !subLp ? raceLp : sub.overwrite?.languageProficiencies ? subLp : { ...raceLp, ...subLp };
  return parseLanguageProf(lp, lp.other === true ? _raceOwnLanguage(race, sub, lp) : null);
}

// A background's languages for a character whose race gives raceFixed: the second of a background's
// alternatives when the race already gives what the first names (Clan Crafter's Dwarvish for a dwarf).
function backgroundLanguageProf(bgInfo, raceFixed = []) {
  const alts = bgInfo?.languageAlternatives;
  const first = parseLanguageProf(bgInfo?.languageProf || {});
  const known = new Set(raceFixed.map(l => String(l).toLowerCase()));
  if (alts?.[1] && first.fixed.length && first.fixed.every(l => known.has(l.toLowerCase()))) return parseLanguageProf(alts[1]);
  return first;
}

// Parse a languageProficiencies entry into { fixed: string[], chooseCount: number }.
// otherName names the language the data calls "other" (a race's own).
function parseLanguageProf(langProf, otherName = null) {
  const LANG_NAMES = {
    common: 'Common', dwarvish: 'Dwarvish', elvish: 'Elvish', giant: 'Giant',
    gnomish: 'Gnomish', goblin: 'Goblin', halfling: 'Halfling', orc: 'Orc',
    abyssal: 'Abyssal', celestial: 'Celestial', draconic: 'Draconic',
    deepSpeech: 'Deep Speech', infernal: 'Infernal', primordial: 'Primordial',
    sylvan: 'Sylvan', undercommon: 'Undercommon', thieves: "Thieves' Cant",
    druidic: 'Druidic', gith: 'Gith', minotaur: 'Minotaur', leonin: 'Leonin',
    loxodon: 'Loxodon', vedalken: 'Vedalken', aarakocra: 'Aarakocra',
  };
  const fixed = [];
  let chooseCount = 0;
  for (const [key, val] of Object.entries(langProf || {})) {
    if (key === 'anyStandard' || key === 'any') { chooseCount += (typeof val === 'number' ? val : 1); continue; }
    if (key === 'choose') { chooseCount += val?.count || 1; continue; }
    if (key === 'other' && val === true && otherName) { fixed.push(otherName); continue; }
    if (val === true) fixed.push(LANG_NAMES[key] || key.charAt(0).toUpperCase() + key.slice(1));
  }
  return { fixed, chooseCount };
}

const STANDARD_LANGUAGES = [
  'Common', 'Dwarvish', 'Elvish', 'Giant', 'Gnomish', 'Goblin', 'Halfling', 'Orc',
  'Abyssal', 'Celestial', 'Draconic', 'Deep Speech', 'Infernal',
  'Primordial (Aquan)', 'Primordial (Auran)', 'Primordial (Ignan)', 'Primordial (Terran)',
  'Sylvan', 'Undercommon',
];

function getFeatInfo(name, src) {
  const lower = (name || '').toLowerCase();
  const matches = DndData.feats.filter(f => f.name.toLowerCase() === lower);
  if (!matches.length) {
    // A Fighting Style is stored among the feats, and described like one.
    const style = getFightingStyles().find(s => s.name.toLowerCase() === lower);
    if (!style) return null;
    return { name: style.name, source: style.source, src: style._src, category: 'Fighting Style', prerequisite: [], description: entriesToHtml(style.entries), ability: [] };
  }
  // If a source was specified, prefer that exact match
  let feat = src ? (matches.find(f => f._src === src) || matches[0]) : null;
  // Otherwise prefer PHB source
  if (!feat) {
    feat = matches.find(f => f.source === 'PHB')
      || matches[0];
  }
  if (!feat) return null;
  return {
    name: feat.name,
    source: feat.source,
    src: feat._src,
    prerequisite: feat.prerequisite || [],
    description: entriesToHtml(feat.entries),
    ability: feat.ability || [],
  };
}

// ---- 2014 Ranger feature option lists ----
// Favored Enemy creature types (PHB), plus the "two humanoid races" option.
const FAVORED_ENEMY_TYPES = [
  'Aberrations', 'Beasts', 'Celestials', 'Constructs', 'Dragons', 'Elementals',
  'Fey', 'Fiends', 'Giants', 'Monstrosities', 'Oozes', 'Plants', 'Undead',
  'Two humanoid races',
];
// Natural Explorer favored terrains (PHB).
const FAVORED_TERRAINS = [
  'Arctic', 'Coast', 'Desert', 'Forest', 'Grassland', 'Mountain', 'Swamp', 'Underdark',
];
// Fighting Styles a 2014 Ranger may choose (FS:R).
const RANGER_FIGHTING_STYLES = ['Archery', 'Defense', 'Dueling', 'Two-Weapon Fighting'];

// The Fighting Styles a class may choose (all of them, with no class given), stored by name
// among the character's feats. In the 2014 data they are optional features.
const FIGHTING_STYLE_TYPES = { Fighter: 'FS:F', Ranger: 'FS:R', Paladin: 'FS:P', Bard: 'FS:B' };
function getFightingStyles(className) {
  const type = FIGHTING_STYLE_TYPES[className];
  const styles = (DndData.optionalFeatures || []).filter(o => (type
    ? o.featureType?.includes(type)
    : o.featureType?.some(t => t.startsWith('FS'))) && !(typeof is2024Source === 'function' && is2024Source(o.source)));
  const byName = new Map();
  styles.forEach(o => { if (!byName.has(o.name) || o.source === 'PHB') byName.set(o.name, o); });
  return [...byName.values()]
    .map(o => ({ ...o, _src: o._src || sourceName(o.source) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function getCharOptionInfo(name) {
  const opt = DndData.charOptions.find(o => o.name === name);
  if (!opt) return null;
  return {
    name: opt.name,
    source: opt.source,
    src: opt._src,
    typeName: opt._typeName,
    typeCode: opt._typeCode,
    description: opt.description,
  };
}
