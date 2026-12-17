/* =============================================
   DETAIL BOARD
   The boxes that describe a race, background or class in the wizard: stat tiles,
   trait cards and keyword colors, with an explanation on hover, focus or tap, for
   players who don't know the rules yet.
   ============================================= */

// Plain-language explanations for new players.
const DETAIL_GLOSSARY = {
  abilities: 'Your six ability scores (Strength, Dexterity, Constitution, Intelligence, Wisdom, Charisma) measure what your character is good at. These are added to your scores. Every 2 points in a score is worth +1 on rolls that use it.',
  size: 'How much space you take up. Most characters are Medium. Small characters have disadvantage on attack rolls with heavy weapons.',
  speed: 'How many feet you can move on your turn. On a grid, one square is 5 feet, so 30 feet is 6 squares.',
  fly: 'You can move through the air at this speed.',
  swim: 'You can move through water at this speed, without it costing extra movement.',
  climb: 'You can climb at this speed, without it costing extra movement.',
  darkvision: 'You can see in the dark. Within this range, dim light counts as bright light and darkness counts as dim light. You see only shades of gray in darkness.',
  resistance: 'You take half damage of this type.',
  hitDie: 'Decides your hit points. At level 1 you get the highest number on this die plus your Constitution modifier. You gain more each level, and you can roll these dice during a short rest to heal. A bigger die means a tougher character.',
  saves: 'A saving throw is a roll to resist something, like a spell or a trap. You add your proficiency bonus to saves with these two abilities, so you resist those threats better.',
  armor: 'Armor you are trained to wear. Wearing armor you aren\'t trained in gives you disadvantage on Strength and Dexterity rolls, and you can\'t cast spells.',
  weapons: 'Weapons you are trained with. You add your proficiency bonus to attack rolls with them, so you hit more often.',
  skills: 'Things you are trained at. You add your proficiency bonus to ability checks with these skills.',
  tools: 'Tools you are trained with. You add your proficiency bonus to ability checks using them.',
  languages: 'Languages you can speak, read and write.',
  equipment: 'What you start the game with.',
  spellcasting: 'This class casts spells. This ability decides how likely your spells are to hit, and how hard they are to resist.',
  subclasses: 'A specialization within your class. It gives you extra features, and you choose it at a level your class sets.',
};

// Rules terms picked out in running text.
const DETAIL_TERMS = {
  resistance: 'You take half damage of this type.',
  advantage: 'Roll two d20s and use the higher.',
  disadvantage: 'Roll two d20s and use the lower.',
  'saving throw': 'A roll to resist something, like a spell or a trap: d20 + the ability modifier, plus your proficiency bonus if you are proficient.',
  'attack roll': 'A roll to see if you hit: d20 + your modifiers, against the target\'s Armor Class.',
  'ability check': 'A roll to see if you succeed at something: d20 + the ability modifier.',
  'spell attack': 'An attack roll made with a spell.',
  'spell save dc': 'The number a target has to reach on its saving throw to resist your spell.',
  ac: 'Armor Class: how hard you are to hit. An attack hits if it reaches this number.',
  'armor class': 'How hard you are to hit. An attack hits if it reaches this number.',
  concentration: 'Some spells need your focus to last. You can only concentrate on one at a time, and taking damage can break it.',
  ritual: 'You can cast this spell taking 10 minutes longer, without using a spell slot.',
  'bonus action': 'A second, smaller thing you can do on your turn, if something lets you.',
  action: 'The main thing you do on your turn, like attacking or casting a spell.',
  reaction: 'Something you can do once per round in response to a trigger, even on another creature\'s turn.',
  'short rest': 'An hour of downtime. You can spend hit dice to heal, and some abilities come back.',
  'long rest': 'Eight hours of downtime. You regain your hit points, and most abilities come back.',
};

// What a skill is for, in a line.
const SKILL_DETAILS = {
  acrobatics: 'Dexterity. Keeping your balance, tumbling and staying on your feet.',
  'animal handling': 'Wisdom. Calming, training and reading animals.',
  arcana: 'Intelligence. Knowing about spells, magic items and the planes.',
  athletics: 'Strength. Climbing, jumping, swimming and grappling.',
  deception: 'Charisma. Hiding the truth and telling convincing lies.',
  history: 'Intelligence. Knowing about past events, people and wars.',
  insight: 'Wisdom. Telling what someone really means or intends.',
  intimidation: 'Charisma. Getting your way through threats.',
  investigation: 'Intelligence. Looking for clues and working out what happened.',
  medicine: 'Wisdom. Stabilizing the dying and diagnosing illness.',
  nature: 'Intelligence. Knowing about terrain, plants, animals and weather.',
  perception: 'Wisdom. Noticing things with your senses. One of the most used skills.',
  performance: 'Charisma. Entertaining a crowd through music, dance or acting.',
  persuasion: 'Charisma. Winning people over with tact and good faith.',
  religion: 'Intelligence. Knowing about deities, rites and holy symbols.',
  'sleight of hand': 'Dexterity. Picking pockets and doing tricks with your hands.',
  stealth: 'Dexterity. Moving and hiding without being noticed.',
  survival: 'Wisdom. Tracking, hunting and finding your way in the wild.',
};

// Who speaks a language, and the script it's written in (Player's Handbook).
const LANGUAGE_DETAILS = {
  Common: 'Spoken by humans and most folk. The language nearly everyone shares.',
  Dwarvish: 'Spoken by dwarves. Written in Dwarvish script.',
  Elvish: 'Spoken by elves. Written in Elvish script.',
  Giant: 'Spoken by ogres and giants. Written in Dwarvish script.',
  Gnomish: 'Spoken by gnomes. Written in Dwarvish script.',
  Goblin: 'Spoken by goblinoids. Written in Dwarvish script.',
  Halfling: 'Spoken by halflings. Written in Common script.',
  Orc: 'Spoken by orcs. Written in Dwarvish script.',
  Abyssal: 'Exotic. Spoken by demons. Written in Infernal script.',
  Celestial: 'Exotic. Spoken by celestials. Written in Celestial script.',
  Draconic: 'Exotic. Spoken by dragons and dragonborn. Written in Draconic script.',
  'Deep Speech': 'Exotic. Spoken by aboleths and cloakers. It has no written form.',
  Infernal: 'Exotic. Spoken by devils. Written in Infernal script.',
  Primordial: 'Exotic. Spoken by elementals. Written in Dwarvish script.',
  Sylvan: 'Exotic. Spoken by fey creatures. Written in Elvish script.',
  Undercommon: 'Exotic. Spoken by traders in the Underdark. Written in Elvish script.',
};

const ABILITY_NAMES_FULL = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };

const ABILITY_DETAILS = {
  str: 'Physical power. Used for melee attacks, carrying, climbing and breaking things.',
  dex: 'Agility and reflexes. Used for finesse and ranged attacks, stealth, and avoiding danger.',
  con: 'Health and stamina. Adds to your hit points at every level.',
  int: 'Reasoning and memory. Used for knowledge and investigation. Artificers and wizards cast spells with it.',
  wis: 'Awareness and intuition. Used for perception and insight. Clerics, druids and rangers cast spells with it.',
  cha: 'Force of personality. Used for persuasion and deception. Bards, paladins, sorcerers and warlocks cast spells with it.',
};

const ABILITY_ICONS = {
  str: '<path d="M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10"/>',
  dex: '<path d="M19 4C11 4 6 9 6 16l-2 4M6 16c6 0 11-3 13-12M9 13l4-1M11 10l3-1"/>',
  con: '<path d="M12 20s-7-4.6-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.4-7 10-7 10z"/>',
  int: '<path d="M12 7c-2-1.6-4.6-2-7-2v13c2.4 0 5 .4 7 2 2-1.6 4.6-2 7-2V5c-2.4 0-5 .4-7 2zM12 7v13"/>',
  wis: '<path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.6"/>',
  cha: '<path d="M12 4l2.4 5 5.6.8-4 3.9.9 5.5L12 16.6 7.1 19.2l.9-5.5-4-3.9 5.6-.8z"/>',
};

const SIZE_DETAILS = {
  Small: 'About 3 to 4 feet tall. You have disadvantage on attack rolls with heavy weapons.',
  Medium: 'About 4 to 8 feet tall. The size of most characters, with no special rules.',
};

const DetailBoard = {
  _esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); },

  // Colors keywords in rules text. Lower-case damage types, which most text uses, and
  // resistance are added to what the sheet's highlighter picks out.
  highlight(html) {
    return String(html || '').split(/(<[^>]+>)/).map((part, i) => {
      if (i % 2) return part;
      let text = part;
      if (typeof Sheet !== 'undefined') text = Sheet._highlightSpellText(text);
      return text
        .replace(/\b(acid|cold|fire|lightning|thunder|poison|necrotic|radiant|force|psychic|bludgeoning|piercing|slashing)( damage)/g, '<span class="spell-kw-dmg">$1$2</span>')
        .replace(/\b(resistance|advantage|disadvantage)\b/g, '<span class="spell-kw-mech">$1</span>');
    }).join('');
  },

  skillDetail(key) {
    const label = typeof _skillLabel === 'function' ? _skillLabel(key) : String(key);
    return SKILL_DETAILS[label.toLowerCase()] || '';
  },

  abilityDetail(ab) { return ABILITY_DETAILS[ab] || ''; },
  sizeDetail(size) { return SIZE_DETAILS[size] || ''; },

  // The first sentences of rules text.
  shortText(entries, limit = 260) {
    const text = (typeof entries === 'string' ? entries : entriesToText(entries || [])).replace(/\s+/g, ' ').trim();
    if (text.length <= limit) return text;
    let out = '';
    for (const s of text.match(/[^.!?]+[.!?]+/g) || [text]) {
      if (out && (out + s).length > limit) break;
      out += s;
    }
    return out.trim().length > limit + 80 ? `${out.trim().slice(0, limit).replace(/\s+\S*$/, '')}...` : out.trim();
  },

  languageDetail(name) {
    return LANGUAGE_DETAILS[String(name).split(' (')[0]] || '';
  },

  // The rules data describes most tools, some at length: the first sentences are enough here.
  toolDetail(name) {
    if (INSTRUMENT_NAMES.includes(name)) return `A musical instrument. You add your proficiency bonus to checks to play the ${name.toLowerCase()}.`;
    if (GAMING_SET_NAMES.includes(name)) return 'A game of skill and chance. You add your proficiency bonus to checks to play it.';
    const item = (DndData.allItems || []).find(i => i.name.toLowerCase() === String(name).toLowerCase());
    const text = this.shortText((item?.entries?.length ? item.entries : item?.additionalEntries) || [], 240);
    return text || `You add your proficiency bonus to checks using ${String(name).toLowerCase()}.`;
  },

  // { name, src, intro, tiles: [{ label, value, kind, tip, wide, pick: { key, state, cta } }], ladder: { title, tip, rungs: [{ label, spells }] },
  //   body: html for pickers, traits: [{ name, html, wide }], lore }
  html(board) {
    const tile = t => this.tileHtml(t);
    const spell = name => `<span class="db-spell spell-kw-name" tabindex="0" data-tip="${this._esc(this.spellTip(name))}">${this._esc(name)}</span>`;
    const ladder = board.ladder?.rungs.length ? `
      <div class="db-ladder-box">
        <div class="db-trait-name${board.ladder.tip ? ' has-tip' : ''}"${board.ladder.tip ? ` tabindex="0" data-tip="${this._esc(board.ladder.tip)}"` : ''}>${this._esc(board.ladder.title)}</div>
        <div class="db-ladder">
          ${board.ladder.rungs.map(r => `<div class="db-rung"><span class="db-label">${this._esc(r.label)}</span><span>${r.spells.map(spell).join(', ')}</span></div>`).join('')}
        </div>
      </div>` : '';
    return `
      <div class="wiz-preview-card detail-board">
        <h3 class="db-name">${this._esc(board.name)} <span class="wiz-source">${this._esc(board.src)}</span></h3>
        ${board.intro ? `<div class="db-intro">${this.highlight(board.intro)}</div>` : ''}
        ${board.tiles.length ? `<div class="db-tiles">${board.tiles.map(tile).join('')}</div>
        <div class="db-hint">Hover over or tap a box for an explanation.</div>` : ''}
        ${board.body || ''}
        ${ladder}
        ${board.traits?.length ? `<div class="db-traits">${board.traits.map(t => `
          <div class="db-trait${t.wide ? ' is-wide' : ''}">
            ${t.name ? `<div class="db-trait-name">${this._esc(t.name)}</div>` : ''}
            <div class="db-trait-text">${this.highlight(t.html)}</div>
          </div>`).join('')}</div>` : ''}
        ${board.lore ? `<div class="db-lore">${this._esc(board.lore)}</div>` : ''}
      </div>`;
  },

  // A tile with a pick is a button, highlighted while something still needs choosing.
  tileHtml(t) {
    const tip = t.tip ? ` data-tip="${this._esc(t.tip)}"` : '';
    const body = `
        <span class="db-label">${this._esc(t.label)}</span>
        <span class="db-value${t.kind ? ` spell-kw-${t.kind}` : ''}">${this._esc(t.value)}</span>`;
    if (!t.pick) return `<div class="db-tile${t.wide ? ' is-wide' : ''}"${t.tip ? ' tabindex="0"' : ''}${tip}>${body}</div>`;
    return `<button type="button" class="db-tile is-pick is-${t.pick.state}${t.wide ? ' is-wide' : ''}" data-pick="${this._esc(t.pick.key)}"${tip}>${body}
        <span class="db-cta">${this._esc(t.pick.cta)}</span></button>`;
  },

  // Runs the handler for a pick tile clicked inside host. The host outlives what's drawn in it.
  bindPicks(host, handlers) {
    host._pickHandlers = handlers;
    if (host._picksBound) return;
    host._picksBound = true;
    host.addEventListener('click', e => {
      const btn = e.target.closest('[data-pick]');
      if (btn) host._pickHandlers?.[btn.dataset.pick]?.();
    });
  },

  // Named entries become cards. Long ones take the full width, and short ones sit in pairs,
  // moved up if they have to be, so no card has a gap beside it.
  traitsFrom(entries) {
    const cards = (entries || []).filter(Boolean).map(e => {
      const named = typeof e === 'object' && e.name;
      const html = entriesToHtml(named && e.entries ? e.entries : [e]);
      return { name: named ? e.name : '', html, wide: !named || html.length > 260 || /<table/i.test(html) };
    });
    const out = [];
    const rest = [...cards];
    while (rest.length) {
      const card = rest.shift();
      out.push(card);
      if (card.wide) continue;
      const partner = rest.findIndex(c => !c.wide);
      if (partner >= 0) out.push(rest.splice(partner, 1)[0]);
      else card.wide = true;
    }
    return out;
  },

  // A glossary line, then what this race or class says, when it says anything.
  tip(key, ownText) {
    return [DETAIL_GLOSSARY[key], ownText].filter(Boolean).join('\n\n');
  },

  spellTip(name) {
    const spell = DndData.spells.find(s => s.name.toLowerCase() === String(name).toLowerCase());
    if (!spell) return name;
    const kind = spell.level === 0 ? 'Cantrip' : `Level ${spell.level} spell`;
    const text = typeof entriesToText === 'function' ? entriesToText(spell.entries) : '';
    return `${spell.name} (${kind})\n\n${text.length > 650 ? `${text.slice(0, 650).replace(/\s+\S*$/, '')}...` : text}`;
  },

  // The explanation for a colored word in running text.
  _tipFor(el) {
    if (el.dataset.tip) return el.dataset.tip;
    const word = el.textContent.trim().toLowerCase();
    if (el.classList.contains('spell-kw-name')) return this.spellTip(el.textContent.trim());
    if (el.classList.contains('spell-kw-cond')) {
      const name = el.textContent.trim().replace(/^\w/, c => c.toUpperCase());
      return (typeof ConditionRules !== 'undefined' && ConditionRules.CONDITIONS?.[name]?.description) || '';
    }
    if (el.classList.contains('spell-kw-dmg')) return '';
    return DETAIL_TERMS[word] || '';
  },

  _target(node) {
    if (!(node instanceof Element)) return null;
    return node.closest('.detail-board [data-tip], .detail-board .spell-kw-name, .detail-board .spell-kw-mech, .detail-board .spell-kw-rest, .detail-board .spell-kw-cond');
  },

  hideTip() {
    const tip = document.getElementById('detail-tip');
    if (tip) tip.hidden = true;
    this._shownFor?.removeAttribute('aria-describedby');
    this._shownFor = null;
  },

  _show(el) {
    const text = this._tipFor(el);
    if (!text) return;
    let tip = document.getElementById('detail-tip');
    if (!tip) {
      tip = document.createElement('div');
      tip.id = 'detail-tip';
      tip.setAttribute('role', 'tooltip');
      document.body.appendChild(tip);
    }
    tip.textContent = text;
    tip.hidden = false;
    this._shownFor = el;
    el.setAttribute('aria-describedby', 'detail-tip');
    // Below the element if it fits, otherwise above, and always on screen.
    const box = el.getBoundingClientRect();
    const size = tip.getBoundingClientRect();
    const gap = 8;
    const left = Math.max(gap, Math.min(box.left, innerWidth - size.width - gap));
    const below = box.bottom + gap;
    const top = below + size.height <= innerHeight ? below : Math.max(gap, box.top - size.height - gap);
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  },

  init() {
    if (this._ready) return;
    this._ready = true;
    document.addEventListener('mouseover', e => {
      const el = this._target(e.target);
      if (el) { if (el !== this._shownFor) this._show(el); }
    });
    document.addEventListener('mouseout', e => {
      const el = this._target(e.target);
      if (el && el === this._shownFor && !el.contains(e.relatedTarget)) this.hideTip();
    });
    document.addEventListener('focusin', e => { const el = this._target(e.target); if (el) this._show(el); });
    document.addEventListener('focusout', e => { if (this._target(e.target) === this._shownFor) this.hideTip(); });
    // A tap shows it; a tap anywhere else hides it.
    document.addEventListener('click', e => {
      const el = this._target(e.target);
      // A pick tile opens its pop-up, which has its own explanations.
      if (el && !el.matches('.is-pick')) this._show(el); else this.hideTip();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') this.hideTip(); });
    document.addEventListener('scroll', () => this.hideTip(), true);
  },
};

DetailBoard.init();

/* ---- THE PICK POP-UP ----
   open({ title, sections, onDone }). Each section is
   { key, label, note, count, optional, custom, roll, selected: [values],
     options: [{ value, label, group, disabled, reason, detail }] }.
   Nothing changes until Done. A section with custom has a box for the player's own words,
   returned as "custom:text"; one with roll can fill itself at random. */
const ChoicePopup = {
  CUSTOM: 'custom:',

  open({ title, sections, onDone }) {
    this.close();
    DetailBoard.hideTip();
    const state = Object.fromEntries(sections.map(s => [s.key, [...(s.selected || [])]]));
    const esc = v => DetailBoard._esc(v);
    const overlay = document.createElement('div');
    overlay.className = 'choice-overlay';
    const hasDetails = sections.some(s => s.options.some(o => o.detail));
    const HINT = 'Hover over or tap an option to read about it.';
    overlay.innerHTML = `
      <div class="choice-modal pick-modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <h3 class="choice-title">${esc(title)}</h3>
        <div class="choice-body"></div>
        ${hasDetails ? this.detailBox(HINT, sections.flatMap(s => s.options.filter(o => o.detail).map(o => `${o.label}: ${o.detail}`))) : ''}
        <div class="choice-actions">
          <button type="button" class="feat-opts-btn cancel cp-cancel">Cancel</button>
          <button type="button" class="feat-opts-btn confirm cp-done">Done</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const body = overlay.querySelector('.choice-body');
    const detailEl = overlay.querySelector('.cp-detail');
    const find = (key, value) => sections.find(s => s.key === key)?.options.find(o => o.value === value);
    const usedElsewhere = (key, value) => sections.some(s => s.key !== key && state[s.key].includes(value));

    const draw = () => {
      const scroll = body.scrollTop;
      body.innerHTML = sections.map(s => {
        const picked = state[s.key];
        const customs = picked.filter(v => v.startsWith(this.CUSTOM));
        const full = picked.length >= s.count;
        const row = o => {
          const on = picked.includes(o.value);
          const taken = !on && usedElsewhere(s.key, o.value);
          const closed = !on && (o.disabled || taken || (full && s.count > 1));
          const why = taken ? 'already picked' : (o.disabled ? o.reason : '');
          return `<button type="button" class="cp-option${on ? ' is-on' : ''}${closed ? ' is-closed' : ''}" role="checkbox" aria-checked="${on}"
            ${closed ? 'aria-disabled="true"' : ''} data-section="${esc(s.key)}" data-value="${esc(o.value)}">
            <span class="cp-mark" aria-hidden="true">${on ? '✓' : ''}</span>
            <span class="cp-option-text">${esc(o.label)}${closed && why ? ` <em>(${esc(why)})</em>` : ''}</span>
          </button>`;
        };
        const groups = [...new Set(s.options.map(o => o.group || ''))];
        const list = groups.map(g => `${g ? `<div class="cp-group">${esc(g)}</div>` : ''}<div class="cp-options${s.options.every(o => o.label.length <= 26) ? ' is-short' : ''}">${s.options.filter(o => (o.group || '') === g).map(row).join('')}</div>`).join('');
        const customRows = customs.map(v => row({ value: v, label: v.slice(this.CUSTOM.length) })).join('');
        return `<section class="cp-section" data-section="${esc(s.key)}">
          <div class="cp-head">
            <div class="cp-label">${esc(s.label)}</div>
            <span class="cp-count${picked.length >= s.count ? ' is-full' : ''}">${picked.length}/${s.count}</span>
            ${s.roll ? `<button type="button" class="btn btn-sm cp-roll" data-section="${esc(s.key)}">Roll for me</button>` : ''}
          </div>
          ${s.note ? `<div class="wiz-char-note cp-note">${esc(s.note)}</div>` : ''}
          ${list}
          ${customRows ? `<div class="cp-options cp-custom-list">${customRows}</div>` : ''}
          ${s.custom ? `<div class="cp-custom">
            <input type="text" class="wiz-select cp-custom-input" data-section="${esc(s.key)}" maxlength="300" placeholder="Write your own..." autocomplete="off" aria-label="Write your own">
            <button type="button" class="btn btn-sm cp-custom-add" data-section="${esc(s.key)}">Add</button>
          </div>` : ''}
        </section>`;
      }).join('');
      body.scrollTop = scroll;
    };

    const showDetail = el => {
      if (!detailEl) return;
      const o = el.closest('.cp-option') && find(el.closest('.cp-option').dataset.section, el.closest('.cp-option').dataset.value);
      if (o?.detail) detailEl.textContent = `${o.label}: ${o.detail}`;
    };
    body.addEventListener('mouseover', e => showDetail(e.target));
    body.addEventListener('focusin', e => showDetail(e.target));

    const addCustom = key => {
      const s = sections.find(x => x.key === key);
      const input = body.querySelector(`.cp-custom-input[data-section="${CSS.escape(key)}"]`);
      const text = input.value.trim();
      if (!text) return;
      const value = this.CUSTOM + text;
      if (state[key].includes(value)) { input.value = ''; return; }
      // With one to pick, your own words replace the pick. With more, there has to be room.
      if (s.count === 1) state[key] = [value];
      else if (state[key].length < s.count) state[key].push(value);
      else return;
      draw();
    };
    const roll = key => {
      const s = sections.find(x => x.key === key);
      // Your own words stay; the rest is rolled again.
      const kept = state[key].filter(v => v.startsWith(this.CUSTOM));
      const open = s.options.filter(o => !o.disabled && !usedElsewhere(key, o.value)).map(o => o.value);
      const fresh = open.filter(v => !state[key].includes(v));
      const pool = fresh.length >= s.count - kept.length ? fresh : open;
      const out = [...kept];
      while (out.length < s.count && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      state[key] = out;
      draw();
    };

    body.addEventListener('click', e => {
      const add = e.target.closest('.cp-custom-add');
      if (add) { addCustom(add.dataset.section); return; }
      const rollBtn = e.target.closest('.cp-roll');
      if (rollBtn) { roll(rollBtn.dataset.section); return; }
      const btn = e.target.closest('.cp-option');
      if (!btn) return;
      showDetail(btn);
      if (btn.classList.contains('is-closed')) return;
      const key = btn.dataset.section;
      const value = btn.dataset.value;
      const s = sections.find(x => x.key === key);
      if (s.onPick) { s.onPick(value); return; }
      if (state[key].includes(value)) state[key] = state[key].filter(v => v !== value);
      else if (s.count === 1) state[key] = [value];
      else state[key] = [...state[key], value];
      draw();
      body.querySelector(`.cp-option[data-section="${CSS.escape(key)}"][data-value="${CSS.escape(value)}"]`)?.focus();
    });
    body.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.matches('.cp-custom-input')) { e.preventDefault(); addCustom(e.target.dataset.section); }
    });

    const close = () => this.close();
    overlay.querySelector('.cp-cancel').addEventListener('click', close);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    overlay.querySelector('.cp-done').addEventListener('click', () => {
      const result = state;
      close();
      onDone(result);
    });
    draw();
    (body.querySelector('.cp-option:not(.is-closed)') || overlay.querySelector('.cp-done')).focus();
    // Focus lands on the first option by itself: that's not asking about it.
    if (detailEl) detailEl.textContent = HINT;
    return overlay;
  },

  close() {
    document.querySelector('.choice-overlay')?.remove();
  },

  // The explanation area. It holds every text it might show, unseen, so it's always as
  // tall as the tallest of them and the pop-up doesn't jump as they change.
  detailBox(hint, texts) {
    const esc = v => DetailBoard._esc(v);
    return `<div class="cp-detail-box">
      <div class="cp-detail" aria-live="polite">${esc(hint)}</div>
      ${[hint, ...texts].map(t => `<div class="cp-detail-size" aria-hidden="true">${esc(t)}</div>`).join('')}
    </div>`;
  },
};

/* ---- THE ABILITY PICKER ----
   open({ modes: [{ label, slots: [{ amount, from }] }], mode, picks, onDone(mode, picks) }).
   The sets of bonuses are the choice of how to split them, and their tokens are what gets
   placed: pick a set, pick a token, tap an ability. */
const AbilityPicker = {
  open({ modes, mode, picks, onDone }) {
    ChoicePopup.close();
    DetailBoard.hideTip();
    const s = { mode, placed: modes[mode].slots.map((_, i) => picks?.[i] || null), active: 0 };
    const firstOpen = () => s.placed.findIndex(p => !p);
    if (firstOpen() >= 0) s.active = firstOpen();
    const slots = () => modes[s.mode].slots;
    const esc = v => DetailBoard._esc(v);
    const overlay = document.createElement('div');
    overlay.className = 'choice-overlay';
    const HINT = 'Hover over or tap an ability to read about it.';
    const CLOSED_NOTE = modes.every(m => m.slots.every(x => x.from.length === 6)) ? '' : ' This bonus can\'t go here for this race.';
    overlay.innerHTML = `
      <div class="choice-modal ab-modal pick-modal" role="dialog" aria-modal="true" aria-label="Ability Score Increases">
        <h3 class="choice-title">Ability Score Increases</h3>
        <div class="ab-body"></div>
        ${ChoicePopup.detailBox(HINT, Object.keys(ABILITY_NAMES_FULL).map(ab => `${ABILITY_NAMES_FULL[ab]}: ${ABILITY_DETAILS[ab]}${CLOSED_NOTE}`))}
        <div class="choice-actions">
          <button type="button" class="feat-opts-btn cancel cp-cancel">Cancel</button>
          <button type="button" class="feat-opts-btn confirm cp-done">Done</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const body = overlay.querySelector('.ab-body');
    const detail = overlay.querySelector('.cp-detail');
    const icon = ab => `<svg class="ab-icon" viewBox="0 0 24 24" aria-hidden="true">${ABILITY_ICONS[ab] || ''}</svg>`;
    const ALL = Object.keys(ABILITY_NAMES_FULL);
    const name = ab => ABILITY_NAMES_FULL[ab] || ab;
    // Abilities the bonus being placed can go on.
    const openFor = () => slots()[s.placed[s.active] ? firstOpen() : s.active]?.from || [];
    const caption = m => (m.slots.some(x => x.amount > 1) ? 'Focus on one' : 'Spread them out');

    const draw = focus => {
      const open = firstOpen();
      const allowed = openFor();
      const setHtml = (m, i) => {
        if (i !== s.mode) {
          return `<button type="button" class="ab-set" data-mode="${i}" aria-pressed="false">
            <span class="ab-tokens">${m.slots.map(x => `<span class="ab-token">+${x.amount}</span>`).join('')}</span>
            ${modes.length > 1 ? `<span class="ab-set-name">${esc(caption(m))}</span>` : ''}
          </button>`;
        }
        return `<div class="ab-set is-on">
          <span class="ab-tokens">${m.slots.map((x, j) => `<button type="button" class="ab-token${s.placed[j] ? ' is-used' : ''}${j === s.active && !s.placed[j] ? ' is-active' : ''}" data-token="${j}"
            aria-pressed="${j === s.active}" aria-label="Bonus plus ${x.amount}${s.placed[j] ? `, on ${esc(name(s.placed[j]))}` : ''}">+${x.amount}</button>`).join('')}</span>
          ${modes.length > 1 ? `<span class="ab-set-name">${esc(caption(m))}</span>` : ''}
        </div>`;
      };
      const given = s.placed.map((ab, i) => (ab ? `${name(ab)} +${slots()[i].amount}` : null)).filter(Boolean);
      const prompt = open < 0
        ? 'All placed. Tap one to take it back.'
        : `Choose where your +${slots()[s.placed[s.active] ? open : s.active].amount} goes.`;
      body.innerHTML = `
        <div class="ab-sets">${modes.map(setHtml).join('')}</div>
        <p class="ab-prompt">${esc(prompt)}</p>
        <div class="ab-cards">${ALL.map(ab => {
          const at = s.placed.indexOf(ab);
          const closed = at < 0 && open >= 0 && !allowed.includes(ab);
          return `<button type="button" class="ab-card${at >= 0 ? ' is-on' : ''}${closed ? ' is-closed' : ''}" data-ab="${ab}" aria-pressed="${at >= 0}" ${closed ? 'aria-disabled="true"' : ''}>
            ${icon(ab)}<span class="ab-name">${esc(name(ab))}</span>
            ${at >= 0 ? `<span class="ab-badge">+${slots()[at].amount}</span>` : ''}
          </button>`;
        }).join('')}</div>
        <p class="ab-given">${given.length ? `You get: <strong>${esc(given.join(', '))}</strong>` : '&nbsp;'}</p>`;
      if (focus) body.querySelector(focus)?.focus();
    };

    const show = el => {
      const ab = el.closest('[data-ab]')?.dataset.ab;
      if (!ab) return;
      const closed = el.closest('[data-ab]').classList.contains('is-closed');
      detail.textContent = `${name(ab)}: ${ABILITY_DETAILS[ab]}${closed ? CLOSED_NOTE : ''}`;
    };
    body.addEventListener('mouseover', e => show(e.target));
    body.addEventListener('focusin', e => show(e.target));
    body.addEventListener('click', e => {
      const setBtn = e.target.closest('button[data-mode]');
      if (setBtn) {
        s.mode = Number(setBtn.dataset.mode);
        s.placed = slots().map(() => null);
        s.active = 0;
        draw('[data-token="0"]');
        return;
      }
      const token = e.target.closest('[data-token]');
      if (token) {
        const i = Number(token.dataset.token);
        s.placed[i] = null;
        s.active = i;
        draw(`[data-token="${i}"]`);
        return;
      }
      const card = e.target.closest('[data-ab]');
      if (!card) return;
      show(card);
      if (card.classList.contains('is-closed')) return;
      const ab = card.dataset.ab;
      const at = s.placed.indexOf(ab);
      if (at >= 0) {
        s.placed[at] = null;
        s.active = at;
      } else {
        const slot = !s.placed[s.active] ? s.active : firstOpen();
        if (slot >= 0) {
          s.placed[slot] = ab;
          const next = firstOpen();
          s.active = next < 0 ? slot : next;
        }
      }
      draw(`[data-ab="${ab}"]`);
    });
    overlay.querySelector('.cp-cancel').addEventListener('click', () => ChoicePopup.close());
    overlay.addEventListener('click', e => { if (e.target === overlay) ChoicePopup.close(); });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); ChoicePopup.close(); } });
    overlay.querySelector('.cp-done').addEventListener('click', () => {
      const result = { mode: s.mode, picks: [...s.placed] };
      ChoicePopup.close();
      onDone(result.mode, result.picks);
    });
    draw();
    body.querySelector('.ab-card:not(.is-closed)')?.focus();
    detail.textContent = HINT;
    return overlay;
  },
};
