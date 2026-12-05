/* =============================================
   CONTENT PACKS
   One file per subclass in js/content/. Rules text comes from the rules
   data; a pack says what the sheet automates for that subclass, so adding
   one needs no engine changes. Add its <script> tag to index.html, after
   this file.

   A pack can hold:
     resources : limited-use features, as in ClassResources.CLASS_RESOURCES.
                 Also rechargeLongRests: '1d4' and surges: true (see ClassResources.applyRest).
                 feature names the 5etools feature when it differs from name.
     grants    : { level: { spells, spellMods, conditionalCantrip, ... } }
     expanded  : { classes, spells } added to the class spell list
     spellSchools : { schools, freeAt } limits new spells to those schools, except for
                 freeAt[level] picks at that level
     pickResources: { pickName: { prefix, maxAt, refresh } } gives each option picked its
                 own resource (Rune Knight's runes)
     choices   : decisions the player makes, offered on the sheet
                 { id, label, level, options: { Name: { grants, expanded } } }
                 { id, label, level, count, spellLevels, class?, school? }
                 { id, label, title, level, count, languages: true, suggest? } languages to learn
                 when() leaves a choice out for a character it doesn't apply to
   ============================================= */
'use strict';

window.ContentPacks = {
  REVIEW_STATUSES: ['verified', 'unreviewed'],
  all: [],
  _byKey: {},

  // Spell list entries as stored on a character. Cantrips aren't "always prepared".
  spells(list) {
    return list.map(([name, level]) => (level === 0
      ? { name, level, prepared: true, subclass: true }
      : { name, level, prepared: true, alwaysPrepared: true, subclass: true }));
  },

  // Returns a list of problems; empty means the pack is valid.
  validate(pack) {
    const problems = [];
    if (pack.type !== 'subclass') problems.push(`unknown type "${pack.type}"`);
    if (!pack.className) problems.push('missing className');
    if (!pack.name) problems.push('missing name');
    if (!pack.source?.book) problems.push('missing source.book');
    if (!pack.source?.code) problems.push('missing source.code');
    if (!this.REVIEW_STATUSES.includes(pack.review?.status)) problems.push(`bad review.status "${pack.review?.status}"`);
    (pack.resources || []).forEach(r => {
      if (!r.name || r.maxAt === undefined) problems.push(`resource "${r.name}" needs name and maxAt`);
      if (!['sr', 'lr', 'dawn', 'manual'].includes(r.refresh)) problems.push(`resource "${r.name}" has bad refresh "${r.refresh}"`);
    });
    const checkGrants = grants => Object.entries(grants || {}).forEach(([level, g]) => {
      if (!(parseInt(level) >= 1 && parseInt(level) <= 20)) problems.push(`grant level "${level}" is not 1-20`);
      (g.spells || []).forEach(s => {
        if (!s.name || typeof s.level !== 'number') problems.push(`granted spell "${s.name}" needs name and level`);
      });
    });
    checkGrants(pack.grants);
    (pack.choices || []).forEach(c => {
      if (!c.id || !c.label || !c.level) problems.push(`choice "${c.id}" needs id, label and level`);
      if (!c.options && !c.count) problems.push(`choice "${c.id}" needs options or count`);
      Object.values(c.options || {}).forEach(o => checkGrants(o.grants));
    });
    return problems;
  },

  register(pack) {
    const problems = this.validate(pack);
    if (problems.length) {
      const message = `Content pack "${pack.className}:${pack.name}" not loaded: ${problems.join('; ')}`;
      console.error(message);
      if (typeof AppNotice !== 'undefined') AppNotice.show(`pack-${pack.className}:${pack.name}`, message);
      return false;
    }
    const key = `${pack.className}:${pack.name}`;
    ClassResources.SUBCLASS_RESOURCES[key] = (pack.resources || []).map(({ description, ...def }) => def);
    (pack.resources || []).forEach(r => {
      if (r.description) ClassResources.RESOURCE_DESCRIPTIONS[r.name] = { text: r.description };
    });
    if (pack.grants) LevelUp.SUBCLASS_GRANTS[key] = pack.grants;
    this._byKey[key] = pack;
    this.all.push(pack);
    return true;
  },

  get(className, subclassName) { return this._byKey[`${className}:${subclassName}`] || null; },

  _choiceKey(className, subclassName, id) { return `${className}:${subclassName}:${id}`; },

  // The option picked for each choice, from a character's saved data.
  _chosenOptions(pack, data) {
    return (pack.choices || [])
      .filter(c => c.options)
      .map(c => c.options[data?.subclassChoices?.[this._choiceKey(pack.className, pack.name, c.id)]])
      .filter(Boolean);
  },

  // Grants from the options this character has picked, as a list of { level: grants } objects.
  chosenGrants(className, subclassName, data) {
    const pack = this.get(className, subclassName);
    return pack ? this._chosenOptions(pack, data).map(o => o.grants).filter(Boolean) : [];
  },

  // Everything a subclass adds to its class's spell list: { classes, spells }.
  expandedList(className, subclassName, data) {
    const pack = this.get(className, subclassName);
    const classes = new Set();
    const spells = new Set();
    [pack?.expanded, ...(pack ? this._chosenOptions(pack, data).map(o => o.expanded) : [])].forEach(e => {
      (e?.classes || []).forEach(c => classes.add(c));
      (e?.spells || []).forEach(s => spells.add(s.toLowerCase()));
    });
    return { classes: [...classes], spells: [...spells] };
  },

  // Choices this character's levels have reached but hasn't decided, as { pack, choice, key }.
  pendingChoices(data, classes) {
    const pending = [];
    classes.forEach(c => {
      const pack = this.get(c.className, c.subclassName);
      (pack?.choices || []).forEach(choice => {
        const key = this._choiceKey(c.className, c.subclassName, choice.id);
        if (c.level >= choice.level && data.subclassChoices?.[key] === undefined && (!choice.when || choice.when(data))) pending.push({ pack, choice, key });
      });
    });
    return pending;
  },
};
