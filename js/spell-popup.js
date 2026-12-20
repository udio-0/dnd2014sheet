/* =============================================
   SPELL POPUP - a spell's details, and casting it
   Opens from the spell list, the attack table and
   the Cast a Spell list on the Character page.
   ============================================= */
'use strict';

const SpellPopup = {
  ORDINALS: ['Cantrip', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'],
  // Classes with the Ritual Casting feature. A Wizard needn't have the spell prepared.
  RITUAL_CLASSES: ['bard', 'cleric', 'druid', 'wizard', 'artificer'],

  _esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  },

  // The spell as the character has it: the card that was opened, else their own copy before an item's.
  _saved(spell) {
    if (this._savedFor && this._savedFor.name.toLowerCase() === spell.name.toLowerCase()) return this._savedFor;
    const same = (CharStore.lv('charSpells', []) || []).filter(s => s.name.toLowerCase() === spell.name.toLowerCase());
    return same.find(s => !s.itemSource) || same[0];
  },

  _classNames() {
    return Sheet._characterClasses().map(c => (c.className || '').toLowerCase());
  },

  _resource(name) {
    return (CharStore.lv('resources', []) || []).find(r => r.name === name);
  },

  _per(res) {
    return res.refresh === 'sr' ? 'short or long rest' : res.refresh === 'dawn' ? 'dawn' : 'long rest';
  },

  // What, other than the class's slots, lets this spell be cast, and what that uses up.
  // Null if nothing does. No resource means there's nothing to count.
  _freeSource(saved) {
    if (!saved) return null;
    const list = CharStore.lv('resources', []) || [];
    if (saved.featureSource) {
      const resource = this._resource(saved.featureSource);
      return { resource, cost: 1, slots: true, note: `${saved.featureSource} lets you cast this once per long rest without a slot.` };
    }
    if (saved.featSource) {
      const name = `${saved.featSource}: ${saved.name}`.toLowerCase();
      const resource = list.find(r => r.name.toLowerCase() === name);
      return { resource, cost: 1, slots: true, note: resource
        ? `${saved.featSource} lets you cast this ${resource.max > 1 ? `${resource.max} times` : 'once'} per ${this._per(resource)} without a slot.`
        : `${saved.featSource} lets you cast this without a slot.` };
    }
    if (saved.racial) {
      const resource = list.find(r => r.fromRace && r.spells?.includes(saved.name.toLowerCase()));
      const asLevel = resource?.castLevel ? ` as a ${this.ORDINALS[resource.castLevel]}-level spell` : '';
      return { resource, cost: 1, slots: !!resource?.slots, castLevel: resource?.castLevel, note: resource
        ? `Your race lets you cast this${asLevel} ${resource.max > 1 ? `${resource.max} times` : 'once'} per ${this._per(resource)} without a slot.${resource.slots ? ' You can also use a spell slot.' : ''}`
        : 'Your race lets you cast this as often as you like.' };
    }
    if (saved.arcanum) {
      const resource = this._resource(`Mystic Arcanum (${this.ORDINALS[saved.level]})`);
      return { resource, cost: 1, slots: false, note: `Your Mystic Arcanum lets you cast this once per long rest without a spell slot.` };
    }
    if (saved.itemSource) {
      const item = (CharStore.lv('inventory', []) || []).find(i => i.name === saved.itemSource);
      const cost = saved.itemSpellCost || 0;
      const resource = cost && item?.linkedResourceName ? this._resource(item.linkedResourceName) : null;
      const charges = `${cost} charge${cost > 1 ? 's' : ''}`;
      return { resource, cost: cost || 1, slots: false, charges: !!resource, note: resource
        ? `Casting this through ${saved.itemSource} costs ${charges}.`
        : cost ? `Casting this through ${saved.itemSource} costs ${charges}. Add charges to the item to count them.` : `Cast through ${saved.itemSource}.` };
    }
    return null;
  },

  // A preparing class can't cast a spell it hasn't prepared. Classes that simply know spells can.
  _mustPrepare(spell, saved) {
    if (!spell.level || this._freeSource(saved) || saved?.prepared || saved?.alwaysPrepared) return false;
    const classes = Sheet._characterClasses();
    return classes.length > 0 && !classes.some(c => Sheet._isKnownEqualsPrepared(c.className));
  },

  _canRitual(spell, saved) {
    if (!Sheet._isRitual(spell)) return false;
    const names = this._classNames();
    if (names.includes('wizard')) return true;
    const byClass = names.some(n => this.RITUAL_CLASSES.includes(n));
    const feats = (CharStore.lv('feats', []) || []).map(f => (typeof f === 'string' ? f : f.name));
    const picks = Object.values(CharStore.lv('optionalPicks', {}) || {}).flat();
    if (feats.includes('Ritual Caster') || picks.includes('Book of Ancient Secrets')) return true;
    return byClass && !this._mustPrepare(spell, saved);
  },

  _castHtml(spell) {
    const esc = v => this._esc(v);
    const saved = this._saved(spell);
    const isConc = Sheet._isConcentration(spell);
    const parts = [];

    if (this._pending !== null) {
      const name = CharStore.lv('combat_concSpell', '') || 'another spell';
      const same = name.toLowerCase() === spell.name.toLowerCase();
      parts.push(`<div class="sp-warn" role="alert">
        <p><strong>You're already concentrating on ${esc(name)}.</strong> ${same ? 'Casting it again ends the first casting.' : `You can only concentrate on one spell, so casting ${esc(spell.name)} ends it.`}</p>
        <div class="sp-warn-actions">
          <button type="button" class="btn btn-sm sp-conc-yes">Cast and end ${esc(name)}</button>
          <button type="button" class="btn btn-sm sp-conc-no">Keep ${esc(name)}</button>
        </div>
      </div>`);
      return parts.join('');
    }
    if (this._scrollCheck) {
      const { dc, abilityName, mod, manual } = this._scrollCheck;
      parts.push(`<div class="sp-warn sp-scroll-check">
        <p><strong>${esc(spell.name)} is above the level you can cast.</strong> Reading it takes a DC ${dc} ${esc(abilityName)} check, with your modifier of ${Sheet.fmtMod(mod)}. If you fail, the spell fades and the scroll is used up.</p>
        ${manual
          ? `<p>Did your roll reach ${dc}?</p>
             <div class="sp-warn-actions">
               <button type="button" class="btn btn-sm sp-check-pass">I succeeded</button>
               <button type="button" class="btn btn-sm sp-check-fail">I failed</button>
               <button type="button" class="btn btn-sm sp-check-back">Back</button>
             </div>`
          : `<div class="sp-warn-actions">
               <button type="button" class="btn btn-sm sp-check-roll">Roll in the app</button>
               <button type="button" class="btn btn-sm sp-check-manual">Manual Roll</button>
               <button type="button" class="btn btn-sm sp-check-cancel">Not now</button>
             </div>`}
      </div>`);
      return parts.join('');
    }
    const scroll = this._scrollItem();
    // Just cast: the result and Undo, and the ways to cast step aside behind "Cast again", so a
    // second tap can't spend another slot or scroll by mistake.
    const done = !!this._status && !this._again;
    this._previewLevel = null;
    if (this._scrollId) {
      const { dc, attack } = scrollCastStats(spell.level);
      parts.push(`<p class="sp-note">Reading a scroll uses it up. It has its own save DC of ${dc} and attack bonus of +${attack}.</p>`);
      const offList = !Sheet._spellOnClassLists(spell);
      if (offList && scroll) {
        const names = [...new Set(Sheet._characterClasses().map(c => c.className))];
        const lists = names.length ? `the ${names.join(' or ')} spell list` : 'a spell list of one of your classes';
        parts.push(`<div class="sp-warn" role="alert">
          <p><strong>${esc(spell.name)} isn't on ${esc(lists)}.</strong> By the rules, you can only read a scroll of a spell on your class's list. Your DM can allow it anyway.</p>
          <label class="sp-override"><input type="checkbox" class="sp-scroll-override" ${this._scrollOverride ? 'checked' : ''}> Ignore this rule (my DM allows it)</label>
        </div>`);
      }
      if (!done) {
        parts.push(scroll
          ? `<div class="sp-ways"><button type="button" class="sp-way" data-cast="scroll" ${offList && !this._scrollOverride ? 'disabled' : ''}>Read the scroll<small>${scroll.qty || 1} left</small></button></div>`
          : '<p class="sp-note">You have no more of these scrolls.</p>');
      }
    } else if (!spell.level) {
      parts.push('<p class="sp-note">Cantrips don\'t use a spell slot.</p>');
      if (!done) parts.push('<div class="sp-ways"><button type="button" class="sp-way" data-cast="free">Cast</button></div>');
    } else {
      // A spell with a level: pick how (a slot level, no slot, a ritual), which spends nothing and
      // shows what it rolls at that level; then the one Cast button spends it.
      const options = [];
      if (this._mustPrepare(spell, saved)) {
        parts.push(`<p class="sp-note">You need to prepare this spell before you can cast it.</p>
          <div class="sp-ways"><button type="button" class="sp-way" data-prepare>Prepare it</button></div>`);
      } else {
        const free = this._freeSource(saved);
        if (free) {
          const res = free.resource;
          const left = res ? Math.max(0, res.max - (res.used || 0)) : null;
          const count = left === null ? '' : `${left} ${free.charges ? `charge${left === 1 ? '' : 's'} ` : ''}left`;
          options.push({ key: 'free', label: 'Without a slot', sub: count, disabled: left !== null && left < free.cost, castLevel: free.castLevel || spell.level, go: 'Cast without a slot' });
          parts.push(`<p class="sp-note">${esc(free.note)}</p>`);
        }
        if (!free || free.slots) {
          for (let lvl = spell.level; lvl <= 9; lvl++) {
            if (!CharStore.lv(`slotMax_${lvl}`, 0)) continue;
            const left = Sheet._slotsLeft(lvl);
            // The slots at that level as crystals, the ones left lit.
            const pips = Array.from({ length: Math.min(9, CharStore.lv(`slotMax_${lvl}`, 0)) }, (_, i) => `<i${i < left ? ' class="on"' : ''}></i>`).join('');
            options.push({ key: String(lvl), label: `${this.ORDINALS[lvl]} level`, sub: `${left} left`, pips: `<span class="sp-way-pips" aria-hidden="true">${pips}</span>`, disabled: !left, castLevel: lvl, go: `Cast at ${this.ORDINALS[lvl]} level` });
          }
        }
        if (!options.length && !this._canRitual(spell, saved)) parts.push(`<p class="sp-note">You have no spell slots of ${this.ORDINALS[spell.level]} level or higher.</p>`);
      }
      if (this._canRitual(spell, saved)) {
        options.push({ key: 'ritual', label: 'As a ritual', sub: 'No slot, takes 10 minutes longer', wide: true, castLevel: spell.level, go: 'Cast as a ritual' });
      }
      if (options.length && !done) {
        const choice = this._pickChoice(options, spell);
        parts.push(`<div class="sp-way-label">Cast using</div><div class="sp-ways sp-choices" role="radiogroup" aria-label="Cast using">${options.map(o =>
          `<button type="button" class="sp-way${o.wide ? ' sp-way-wide' : ''}" role="radio" aria-checked="${o.key === choice}" data-pick="${o.key}" ${o.disabled ? 'disabled' : ''}>${o.label}${o.sub ? `<small>${o.sub}</small>` : ''}${o.pips || ''}</button>`).join('')}</div>`);
        const chosen = options.find(o => o.key === choice);
        if (chosen) {
          this._previewLevel = chosen.castLevel;
          const preview = this._previewText(spell, chosen.castLevel, saved);
          if (preview) parts.push(`<p class="sp-preview">${preview}</p>`);
          parts.push(`<div class="sp-ways"><button type="button" class="sp-way sp-way-wide sp-cast-go" data-cast="${chosen.key}">${chosen.go}</button></div>`);
        } else if (!this._mustPrepare(spell, saved)) {
          parts.push('<p class="sp-note">You have no slots left that can cast it.</p>');
        }
      }
    }
    if (this._problem) parts.push(`<p class="sp-note sp-problem" role="alert">${esc(this._problem)}</p>`);
    if (this._status) {
      parts.push(`<p class="sp-status" role="status">${esc(this._status)} <button type="button" class="sp-undo">Undo</button></p>`);
    }
    const rolled = this._rolled;
    if (rolled) {
      if (Dice.manual && rolled.rows.length) parts.push('<p class="sp-note">Manual rolls are on, so here is what to roll.</p>');
      parts.push(`<div class="sp-rolls">${CastRolls.rowsHtml(rolled.rows)}</div>`);
      if (rolled.note) parts.push(`<p class="sp-note">${esc(rolled.note)}</p>`);
      if (rolled.buttons.length) {
        parts.push(`<div class="sp-roll-buttons">${rolled.buttons.map((b, i) => (b.hidden?.() ? '' : `<button type="button" class="btn btn-sm sp-roll-more" data-roll="${i}">${esc(b.label)}</button>`)).join('')}</div>`);
      }
    }
    if (done) parts.push('<div class="sp-ways sp-again-row"><button type="button" class="sp-way sp-way-wide sp-again">Cast again</button></div>');
    return parts.join('');
  },

  // The way picked to cast: the one chosen, if it can still be used; else no slot (a feat's or an
  // item's free casting), else the level it was last cast at, else the lowest slot left, else a ritual.
  _pickChoice(options, spell) {
    const ok = key => options.some(o => o.key === key && !o.disabled);
    if (this._choice != null && ok(this._choice)) return this._choice;
    const last = String((CharStore.lv('spellLastCast', {}) || {})[spell.name.toLowerCase()] || '');
    const slots = options.filter(o => /^\d$/.test(o.key)).map(o => o.key);
    this._choice = ['free', last, ...slots, 'ritual'].find(ok) || null;
    return this._choice;
  },

  // What the spell rolls when cast at that level, in a line: "4d6 fire damage", "3 darts, 1d4 + 1
  // force damage each", "2d8 + 3 hit points back". Empty when it rolls nothing then.
  _previewText(spell, castLevel, saved) {
    if (typeof CastRolls === 'undefined') return '';
    const plan = CastRolls.plan(spell, castLevel);
    if (!plan.dice?.length || plan.type === 'weapon') return '';
    const flat = plan.addMod ? CastRolls.spellStats(saved, spell).mod : 0;
    const dice = plan.dice.join(' + ') + (flat ? ` ${flat > 0 ? '+' : '−'} ${Math.abs(flat)}` : '');
    const type = plan.damageType ? ` ${this._esc(plan.damageType)}` : '';
    const what = plan.type === 'multi' ? `${plan.hits} ${this._esc(String(plan.noun || 'hit').toLowerCase())}${plan.hits === 1 ? '' : 's'}, ${dice}${type} damage each`
      : plan.type === 'heal' ? `${dice} ${plan.temp ? 'temporary hit points' : 'hit points back'}`
      : plan.type === 'pool' ? `${dice} hit points of creatures`
      : `${dice}${type} damage`;
    return `<span class="sp-preview-level">${this.ORDINALS[castLevel]} level</span> ${what}`;
  },

  _scrollItem() {
    return this._scrollId ? (CharStore.lv('inventory', []) || []).find(i => i.itemId === this._scrollId) : null;
  },

  // Uses up one scroll. Gives back a way to put it back.
  _spendScroll() {
    const before = JSON.parse(JSON.stringify(CharStore.lv('inventory', [])));
    const inv = CharStore.lv('inventory', []);
    const index = inv.findIndex(i => i.itemId === this._scrollId);
    if (index >= 0) {
      if ((inv[index].qty || 1) > 1) inv[index].qty--;
      else inv.splice(index, 1);
      CharStore.sv('inventory', inv);
      Sheet.renderInventory();
    }
    return () => { CharStore.sv('inventory', before); Sheet.renderInventory(); };
  },

  _inAttacks(spell) {
    return (CharStore.lv('attacks', []) || []).some(a => (a.name || '').toLowerCase() === spell.name.toLowerCase());
  },

  _drawCast() {
    const overlay = document.querySelector('.spell-popup-overlay');
    if (!overlay) return;
    const { spell } = this;
    const cast = overlay.querySelector('.sp-cast');
    cast.innerHTML = this._castHtml(spell);
    // Until there are rolls to show, casting sits under the spell, so no column stands empty beside it.
    overlay.querySelector('.spell-popup')?.classList.toggle('is-single', !cast.querySelector('.roll-row'));
    cast.querySelector('.sp-rolls')?.scrollIntoView({ block: 'nearest' });
    // The roll buttons follow the level it was cast at.
    const dice = Sheet._spellDice(spell, this._castLevel ?? this._previewLevel);
    overlay.querySelectorAll('.spell-detail-dice-btn').forEach((btn, i) => {
      if (!dice[i]) return;
      btn.dataset.dice = dice[i];
      btn.textContent = `Roll ${dice[i]}`;
    });
    const add = overlay.querySelector('.sp-add-attack');
    const inAttacks = this._inAttacks(spell);
    add.disabled = inAttacks;
    add.textContent = inAttacks ? 'In Your Attacks' : 'Add to Attacks';
    add.hidden = typeof HIT_RIDER_SPELLS !== 'undefined' && spell.name.toLowerCase() in HIT_RIDER_SPELLS;
  },

  // Concentrating on a new spell ends the last one, and Undo puts it back.
  _startConcentration(spell) {
    const before = { on: !!CharStore.lv('combat_concentrating', false), name: CharStore.lv('combat_concSpell', '') };
    if (!Sheet._isConcentration(spell)) return { undo() {}, text: '' };
    Sheet._setConcentration(spell.name);
    return {
      text: before.on && before.name && before.name !== spell.name ? ` You stopped concentrating on ${before.name}.` : ' You are now concentrating on it.',
      undo() {
        if (before.on) Sheet._setConcentration(before.name);
        else Sheet._endConcentration();
      },
    };
  },

  _rollScrollCheck() {
    const { spell } = this;
    const { dc, abilityName, ability, mod } = this._scrollCheck;
    const label = `${abilityName} check, DC ${dc}`;
    Sheet._conditionRollD20(label, mod, 'check', ability, result => {
      if (this.spell !== spell || !document.querySelector('.spell-popup-overlay')) return;
      const passed = result.total >= dc;
      this._answerScrollCheck(passed, {
        label, total: result.total, detail: Dice._buildBreakdown(result),
        note: passed ? 'Success' : 'Failed', tone: passed ? '' : 'miss',
      });
    });
  },

  // The player's answer, whichever way they rolled.
  _answerScrollCheck(passed, row = null) {
    this._scrollCheck = null;
    this._checkRow = row;
    if (passed) {
      this._cast('scroll', true, true);
      return;
    }
    // Failing costs the scroll, but no spell happens, so concentration stays as it was.
    const undo = this._spendScroll();
    this._status = 'You failed the check. The spell fades and the scroll is used up.';
    this._undo = () => { undo(); this._rolled = null; };
    this._rolled = row ? { rows: [row], buttons: [], note: '' } : null;
    this._drawCast();
  },

  _cast(how, confirmed = false, checked = false) {
    const { spell } = this;
    const saved = this._saved(spell);
    this._problem = '';
    // Ending a spell by accident is costly, so ask before it happens.
    if (!confirmed && Sheet._isConcentration(spell) && CharStore.lv('combat_concentrating', false)) {
      this._pending = how;
      this._drawCast();
      return;
    }
    // The weapon comes first: backing out of the choice shouldn't cost a slot.
    if (isWeaponSpell(spell) && !this._weapon) {
      CastRolls.chooseWeapon(CastRolls._fitsPlan({ melee: true }), 'a melee attack', weapon => {
        this._weapon = weapon;
        this._cast(how, true);
      }, reason => {
        this._problem = reason;
        this._drawCast();
      });
      return;
    }
    if (how === 'scroll' && !checked) {
      const check = Sheet._scrollCheckFor(spell);
      if (check) {
        this._scrollCheck = { ...check, manual: Dice.manual };
        this._drawCast();
        return;
      }
    }
    const weapon = this._weapon;
    this._weapon = null;
    const conc = this._startConcentration(spell);
    let text;
    let undo;
    let castLevel = spell.level;
    if (how === 'scroll') {
      text = 'Cast from the scroll, which is now used up.';
      undo = this._spendScroll();
    } else if (how === 'ritual') {
      text = 'Cast as a ritual, with no slot used.';
      undo = () => {};
    } else if (how === 'free') {
      const free = this._freeSource(saved);
      const name = free?.resource?.name;
      const spend = n => {
        if (!name) return;
        const list = CharStore.lv('resources', []);
        const entry = list.find(r => r.name === name);
        if (entry) entry.used = Math.min(entry.max, Math.max(0, (entry.used || 0) + n));
        CharStore.sv('resources', list);
        Sheet.renderResources();
      };
      spend(free?.cost || 0);
      if (free?.castLevel) castLevel = free.castLevel;
      const after = name ? this._resource(name) : null;
      const left = after ? ` ${after.max - (after.used || 0)} ${free.charges ? 'charges' : 'uses'} left.` : '';
      text = !spell.level ? 'Cast.' : `Cast with no slot used${castLevel > spell.level ? `, as a ${this.ORDINALS[castLevel]}-level spell` : ''}.${left}`;
      undo = () => spend(-(free?.cost || 0));
    } else {
      const level = parseInt(how);
      if (!Sheet._useSlot(level)) return;
      const left = Sheet._slotsLeft(level);
      castLevel = level;
      text = `Cast with a ${this.ORDINALS[level]}-level slot. ${left} left at that level.`;
      undo = () => Sheet._regainSlot(level);
    }
    this._status = text + conc.text;
    this._again = false;
    this._castLevel = castLevel;
    const forgetLevel = spell.level ? Sheet._rememberCastLevel(spell, castLevel) : () => {};
    // The combat hotbar counts the action, bonus action or reaction the cast took.
    const untakeTurn = typeof Hotbar !== 'undefined' ? Hotbar.spellCast(spell) : null;
    this._undo = () => { undo(); conc.undo(); forgetLevel(); untakeTurn?.(); this._castLevel = null; this._rolled = null; };
    this._rolled = null;
    this._drawCast();
    CastRolls.castRolls(spell, spell.level ? castLevel : null, saved, weapon, rolled => {
      // A condition can ask about the roll first, and the pop-up may have been closed by then.
      if (this.spell !== spell || !document.querySelector('.spell-popup-overlay')) return;
      // Show the check that let the scroll work, ahead of what the spell rolled.
      if (this._checkRow) rolled.rows.unshift(this._checkRow);
      this._checkRow = null;
      this._rolled = rolled;
      this._drawCast();
    }, how === 'scroll' ? scrollCastStats(spell.level) : null);
  },

  _rollMore(index) {
    const button = this._rolled?.buttons[index];
    if (!button) return;
    this._problem = '';
    button.roll((rows, meta = {}) => {
      if (!this._rolled) return;
      // Each roll is a group that can be taken back with its ×.
      if (rows.length) {
        const group = (this._groupSeq = (this._groupSeq || 0) + 1);
        rows.forEach((r, i) => { r.group = group; r.groupStart = i === 0; });
        if (meta.hit) this._rolled.hitGroups?.add(group);
      }
      this._rolled.rows.push(...rows);
      this._drawCast();
    }, reason => {
      this._problem = reason;
      this._drawCast();
    });
  },

  _prepare() {
    const { spell } = this;
    const list = CharStore.lv('charSpells', []) || [];
    const entry = list.find(s => s.name.toLowerCase() === spell.name.toLowerCase() && !s.itemSource);
    // The limit is the spell's class's, when there are several.
    const hit = Sheet._prepareLimitHit(entry || this._savedFor || null, spell);
    if (hit) {
      const note = document.querySelector('.spell-popup-overlay .sp-cast .sp-note');
      if (note) note.textContent = Sheet._preparedLimitText(hit, 'on the Spells tab first');
      return;
    }
    const cls = entry ? null : Sheet._spellOrigin(null, spell).cls;
    if (entry) entry.prepared = true;
    else list.push({ name: spell.name, level: spell.level, prepared: true, ...(cls && { cls }) });
    CharStore.sv('charSpells', list);
    Sheet._redrawSpellList();
    this._drawCast();
  },

  open(spell, { scrollId = null, saved = null } = {}) {
    this.close();
    this._savedFor = saved;
    this.spell = spell;
    this._scrollId = scrollId;
    this._scrollOverride = false;
    this._scrollCheck = null;
    this._checkRow = null;
    this._status = '';
    this._undo = null;
    this._castLevel = null;
    this._rolled = null;
    this._pending = null;
    this._problem = '';
    this._weapon = null;
    this._choice = null;
    this._again = false;
    this._previewLevel = null;
    const overlay = document.createElement('div');
    overlay.className = 'choice-overlay spell-popup-overlay';
    overlay.innerHTML = `
      <div class="choice-modal spell-popup" role="dialog" aria-modal="true" aria-label="${this._esc(spell.name)}" tabindex="-1">
        <div class="sp-details">${Sheet._buildSpellDetailHTML(spell)}</div>
        <div class="sp-cast"></div>
        <div class="choice-actions">
          <button type="button" class="feat-opts-btn cancel sp-add-attack">Add to Attacks</button>
          <button type="button" class="feat-opts-btn confirm sp-close">Close</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    Sheet._wireSpellHoverButtons(overlay.querySelector('.sp-details'), spell);
    this._drawCast();

    overlay.addEventListener('click', e => {
      if (e.target === overlay || e.target.closest('.sp-close')) { this.close(); return; }
      // Picking a way spends nothing: it shows what it rolls, and Cast spends it.
      const pick = e.target.closest('[data-pick]');
      if (pick && !pick.disabled) {
        this._choice = pick.dataset.pick;
        this._drawCast();
        overlay.querySelector(`[data-pick="${pick.dataset.pick}"]`)?.focus();
        return;
      }
      const way = e.target.closest('[data-cast]');
      if (way && !way.disabled) { this._cast(way.dataset.cast); return; }
      if (e.target.closest('.sp-again')) {
        this._again = true;
        this._castLevel = null;
        this._rolled = null;
        this._drawCast();
        overlay.querySelector('.sp-cast-go, [data-cast]')?.focus();
        return;
      }
      if (e.target.closest('.sp-conc-yes') || e.target.closest('.sp-conc-no')) {
        const how = this._pending;
        this._pending = null;
        if (e.target.closest('.sp-conc-yes')) this._cast(how, true);
        else this._drawCast();
        return;
      }
      if (e.target.closest('.sp-check-roll')) { this._rollScrollCheck(); return; }
      if (e.target.closest('.sp-check-manual')) { this._scrollCheck.manual = true; this._drawCast(); return; }
      if (e.target.closest('.sp-check-back')) { this._scrollCheck.manual = false; this._drawCast(); return; }
      if (e.target.closest('.sp-check-cancel')) { this._scrollCheck = null; this._drawCast(); return; }
      if (e.target.closest('.sp-check-pass')) { this._answerScrollCheck(true); return; }
      if (e.target.closest('.sp-check-fail')) { this._answerScrollCheck(false); return; }
      const remove = e.target.closest('.roll-row-remove');
      if (remove && this._rolled) {
        const group = parseInt(remove.dataset.group);
        this._rolled.rows = this._rolled.rows.filter(r => r.group !== group);
        this._rolled.hitGroups?.delete(group);
        this._drawCast();
        return;
      }
      const more = e.target.closest('.sp-roll-more');
      if (more) { this._rollMore(parseInt(more.dataset.roll)); return; }
      if (e.target.closest('[data-prepare]')) { this._prepare(); return; }
      if (e.target.closest('.sp-undo')) {
        this._undo?.();
        this._undo = null;
        this._status = '';
        this._again = false;
        this._drawCast();
        return;
      }
      if (e.target.closest('.sp-add-attack') && !this._inAttacks(spell)) {
        Sheet.addAttackRow(Sheet._spellToAttackData(spell));
        Sheet.saveAttacks();
        this._drawCast();
      }
    });
    overlay.addEventListener('change', e => {
      if (!e.target.closest('.sp-scroll-override')) return;
      this._scrollOverride = e.target.checked;
      this._drawCast();
    });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } });
    overlay.querySelector('.spell-popup').focus();
  },

  close() {
    document.querySelector('.spell-popup-overlay')?.remove();
    this._savedFor = null;
  },

  // What the character could cast right now, for the Cast a Spell list.
  _castable() {
    return (CharStore.lv('charSpells', []) || [])
      .map(saved => ({ saved, spell: DndData.spells.find(s => s.name.toLowerCase() === saved.name.toLowerCase()) || { name: saved.name, level: saved.level } }))
      .filter(({ spell, saved }) => !this._mustPrepare(spell, saved))
      .map(({ spell }) => spell)
      .sort((a, b) => (a.level - b.level) || a.name.localeCompare(b.name));
  },

  openPicker() {
    this.close();
    const spells = this._castable();
    const overlay = document.createElement('div');
    overlay.className = 'choice-overlay spell-popup-overlay';
    overlay.innerHTML = `
      <div class="choice-modal spell-picker" role="dialog" aria-modal="true" aria-label="Cast a Spell" tabindex="-1">
        <h3 class="choice-title">Cast a Spell</h3>
        ${spells.length > 8 ? '<input type="text" class="sp-search" placeholder="Search your spells..." autocomplete="off" aria-label="Search your spells">' : ''}
        <div class="sp-list"></div>
        <div class="choice-actions"><button type="button" class="feat-opts-btn confirm sp-close">Close</button></div>
      </div>`;
    document.body.appendChild(overlay);
    const list = overlay.querySelector('.sp-list');
    const draw = q => {
      const shown = spells.filter(s => s.name.toLowerCase().includes(q));
      const levels = [...new Set(shown.map(s => s.level))];
      // The level, the school and the kind of action are marked for the Arcane look's gems and colours.
      list.innerHTML = levels.map(lvl => `
        <div class="sp-list-level" data-level="${lvl}">${lvl ? `${this.ORDINALS[lvl]} Level` : 'Cantrips'}</div>
        ${shown.filter(s => s.level === lvl).map(s => `
          <button type="button" class="sp-list-row" data-name="${this._esc(s.name)}" data-school="${this._esc((s._schoolName || '').toLowerCase())}">
            <span class="sp-list-name">${this._esc(s.name)}</span>
            <span class="sp-list-time" data-act="${Sheet._getActionType(s)}">${this._esc(s._castTime || '')}</span>
          </button>`).join('')}`).join('')
        || `<p class="sp-note">${spells.length ? 'No spells match that.' : 'You have no spells to cast yet. Add them on the Spells tab.'}</p>`;
    };
    draw('');
    overlay.querySelector('.sp-search')?.addEventListener('input', e => draw(e.target.value.trim().toLowerCase()));
    overlay.addEventListener('click', e => {
      if (e.target === overlay || e.target.closest('.sp-close')) { this.close(); return; }
      const row = e.target.closest('.sp-list-row');
      if (row) this.open(spells.find(s => s.name === row.dataset.name));
    });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } });
    (overlay.querySelector('.sp-search') || overlay.querySelector('.spell-picker')).focus();
  },
};
