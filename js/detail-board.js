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

  // { name, src, intro, tiles: [{ label, value, kind, tip, wide }], ladder: { title, tip, rungs: [{ label, spells }] },
  //   body: html for pickers, traits: [{ name, html, wide }], lore }
  html(board) {
    const tile = t => `
      <div class="db-tile${t.wide ? ' is-wide' : ''}"${t.tip ? ` tabindex="0" data-tip="${this._esc(t.tip)}"` : ''}>
        <span class="db-label">${this._esc(t.label)}</span>
        <span class="db-value${t.kind ? ` spell-kw-${t.kind}` : ''}">${this._esc(t.value)}</span>
      </div>`;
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
      if (el) this._show(el); else this.hideTip();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') this.hideTip(); });
    document.addEventListener('scroll', () => this.hideTip(), true);
  },
};

DetailBoard.init();
