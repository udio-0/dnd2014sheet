/* =============================================
   CAST ROLLS - the dice a spell or attack rolls
   Rolls what happens as the spell is cast, and
   picks the weapon when an attack needs one.
   ============================================= */
'use strict';

const CastRolls = {
  DAMAGE_NAMES: { S: 'slashing', P: 'piercing', B: 'bludgeoning', N: 'necrotic', R: 'radiant', F: 'fire', C: 'cold', L: 'lightning', T: 'thunder', O: 'force', A: 'acid', Y: 'psychic', I: 'poison' },

  _esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  },

  _title(text) {
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
  },

  _level() {
    return typeof Multiclass !== 'undefined' ? Multiclass.getTotalLevel() : Sheet.getLevel();
  },

  // A race or feat can cast with its own ability, which changes the attack bonus and save DC.
  // A spell's ability, save DC and attack: its source's (its class, race or feat), else the header's.
  spellStats(saved, spell = null) {
    const classAbility = (Sheet.lv('spellcastingAbility', '') || '').toLowerCase();
    const origin = (saved?.name || spell?.name) && Sheet._spellOrigin ? Sheet._spellOrigin(saved, spell) : null;
    const own = saved?.featSpellAbility || (saved?.racial && Sheet.lv('racialSpellAbility', '')) || origin?.ability || '';
    const ability = (own || classAbility || 'int').toLowerCase();
    const mod = Sheet.getEffectiveMod(ability);
    const prof = Sheet._totalProfBonus();
    const shown = id => parseInt(document.getElementById(id)?.textContent);
    const classMod = classAbility ? Sheet.getEffectiveMod(classAbility) : 0;
    const attack = classAbility && !isNaN(shown('spellAttackBonus')) ? shown('spellAttackBonus') - classMod + mod : prof + mod;
    const dc = classAbility && !isNaN(shown('spellSaveDC')) ? shown('spellSaveDC') - classMod + mod : 8 + prof + mod;
    return { ability, mod, attack, dc };
  },

  plan(spell, castLevel) {
    return getSpellRollPlan(spell, Sheet._spellDice(spell, castLevel), castLevel, this._level());
  },

  // A critical hit rolls twice the dice, but adds the bonuses only once.
  _doubled(dice) {
    return dice.replace(/(\d+)d(\d+)/g, (_, count, sides) => `${count * 2}d${sides}`);
  },

  _signed(flat) {
    return flat ? `${flat > 0 ? '+' : ''}${flat}` : '';
  },

  // One line of results. Logged like every other roll.
  rollDice(label, dice, flat = 0, crit = false) {
    const joined = dice.map(d => d.replace(/\s/g, '')).join('+');
    const expr = (crit ? this._doubled(joined) : joined) + this._signed(flat);
    if (Dice.manual) return { label, total: Dice.prettyExpr(expr), detail: '', tone: 'manual' };
    const result = Dice.rollDamageString(expr);
    Dice._logRoll(label, result);
    return { label, total: result.total, detail: result.kept.length > 1 || result.modifier ? Dice._buildBreakdown(result) : '', tone: crit ? 'crit' : '' };
  },

  // Rolls to hit with whatever the character's conditions impose, which may first ask the player.
  rollToHit(label, bonus, done) {
    if (Dice.manual) {
      const { mode } = Sheet._getConditionRollMode('attack');
      done({
        label, total: `d20${Dice._signedText(bonus)}`, tone: 'manual',
        detail: Dice.modeText(mode),
        note: 'On a natural 20, roll the damage dice twice.',
      }, { crit: false, miss: false });
      return;
    }
    Sheet._conditionRollD20(label, bonus, 'attack', undefined, result => {
      const crit = result.used === 20;
      const miss = result.used === 1;
      done({
        label,
        total: result.total,
        detail: Dice._buildBreakdown(result),
        note: crit ? 'Critical hit! Damage dice are doubled.' : miss ? 'A natural 1 always misses.' : '',
        tone: crit ? 'crit' : miss ? 'miss' : '',
      }, { crit, miss });
    });
  },

  _weaponFrom(name, item, row) {
    const data = Sheet._findDndItem(name) || {};
    const typeCode = String(data.type || item?.typeCode || '');
    const props = [...(data.property || []).map(p => (typeof p === 'string' ? p : p.uid || '').split('|')[0]), item?.properties || ''].join(' ');
    const ranged = /^R/.test(typeCode);
    const finesse = /\bF\b|finesse/i.test(props);
    const best = ['str', 'dex'].sort((a, b) => Sheet.getEffectiveMod(b) - Sheet.getEffectiveMod(a))[0];
    const ability = row?.ability || (finesse ? best : ranged ? 'dex' : 'str');
    const known = [...(Sheet.lv('classWeaponProf', []) || []), ...(Sheet.lv('featWeaponProf', []) || []), Sheet.lv('profLanguages', '')].join(' ').toLowerCase();
    const prof = row ? !!row.prof : !known.trim() || known.includes(name.toLowerCase()) || !!(data.weaponCategory && known.includes(data.weaponCategory.toLowerCase()));
    // A weapon made in the builder has its damage in parts: its own, and what it adds on a hit.
    const parts = item?.damageParts?.length ? item.damageParts : null;
    const own = parts ? parts[0] : null;
    const dice = own ? own.dice || '' : (row?.damageDice || item?.damage || data.dmg1 || '').match(/\d+d\d+/)?.[0] || '';
    const ownType = own ? own.type || '' : row?.damageType || (item?.damage || '').match(/^\S+\s+([a-z]+)/i)?.[1] || this.DAMAGE_NAMES[data.dmgType] || '';
    const type = [ownType, item?.magicalDamage ? 'magical' : ''].filter(Boolean).join(', ');
    const extras = (parts || []).slice(1).filter(p => p.dice || parseInt(p.flat))
      .map(p => ({ label: `${name}${p.type ? ` (${String(p.type).toLowerCase()})` : ''}`, dice: p.dice ? [p.dice] : [], flat: parseInt(p.flat) || 0 }));
    const twoHanded = Sheet._versatileDice(name);
    const magic = Sheet._weaponMagicBonus(name);
    const mod = Sheet.getEffectiveMod(ability);
    // Feats switched on for this weapon in the attack table, like Sharpshooter, count here too.
    const feats = Sheet._featsFor?.(name, prof, row?.featToggles || []) || { on: [] };
    const featHit = feats.on.reduce((sum, f) => sum + (f.toHit || 0), 0);
    const featDamage = feats.on.reduce((sum, f) => sum + (f.damage || 0), 0);
    if (feats.on.some(f => f.sneak) && this._sneakDice()) extras.push({ label: `${name} (Sneak Attack)`, dice: [this._sneakDice()], flat: 0 });
    return {
      name, dice, ranged, finesse, ability, prof,
      versatile: twoHanded && twoHanded !== dice ? twoHanded : '',
      type: type.toLowerCase(),
      extras,
      toHit: mod + (prof ? Sheet._totalProfBonus() : 0) + magic + featHit,
      flat: mod + magic + Sheet._bowDamageBonus(name) + featDamage + (parseInt(own?.flat) || 0),
    };
  },

  // What the character could swing. Equipped weapons if there are any, otherwise everything they
  // have, since older characters have nothing marked as equipped.
  weapons(fits = () => true) {
    const items = (Sheet.lv('inventory', []) || []).filter(i => i.category === 'weapon');
    const rows = (Sheet.lv('attacks', []) || []).filter(a => !a.isSpell && a.name);
    const equipped = items.filter(i => i.equipped);
    const rowFor = name => rows.find(r => r.name.toLowerCase() === name.toLowerCase());
    const source = equipped.length ? equipped : items;
    const list = source.map(i => this._weaponFrom(i.name, i, rowFor(i.name)));
    if (!equipped.length) {
      rows.filter(r => !items.some(i => i.name.toLowerCase() === r.name.toLowerCase()) && !/^(unarmed strike|improvised weapon)$/i.test(r.name))
        .forEach(r => list.push(this._weaponFrom(r.name, null, r)));
    }
    // With no shield, a versatile weapon can be swung in both hands for its bigger die.
    const shield = Sheet._shieldEquipped();
    const withGrips = list.flatMap(w => (w.versatile && !shield ? [w, { ...w, name: `${w.name} (two hands)`, dice: w.versatile }] : [w]));
    const seen = new Set();
    return {
      anyEquipped: equipped.length > 0,
      list: withGrips.filter(w => {
        const key = w.name.toLowerCase();
        if (seen.has(key) || !w.dice || !fits(w)) return false;
        seen.add(key);
        return true;
      }),
    };
  },

  closePicker() {
    document.querySelector('.weapon-pick-overlay')?.remove();
  },

  // Calls onPick with the weapon, asking only if there's a choice. onNone gets the reason there isn't one.
  chooseWeapon(fits, kindText, onPick, onNone) {
    const { list, anyEquipped } = this.weapons(fits);
    if (!list.length) {
      onNone(anyEquipped ? `None of your equipped weapons can make ${kindText}.` : `You have no weapon that can make ${kindText}. Add one to your inventory first.`);
      return;
    }
    if (list.length === 1) { onPick(list[0]); return; }
    this.closePicker();
    const overlay = document.createElement('div');
    overlay.className = 'choice-overlay weapon-pick-overlay';
    overlay.innerHTML = `
      <div class="choice-modal weapon-pick" role="dialog" aria-modal="true" aria-label="Which weapon?" tabindex="-1">
        <h3 class="choice-title">Which weapon?</h3>
        ${anyEquipped ? '' : '<p class="sp-note">You have nothing equipped, so these are all your weapons.</p>'}
        <div class="weapon-pick-list">
          ${list.map((w, i) => `
            <button type="button" class="sp-list-row" data-weapon="${i}">
              <span class="sp-list-name">${this._esc(w.name)}</span>
              <span class="sp-list-time">${Sheet.fmtMod(w.toHit)} to hit, ${w.dice}${this._signed(w.flat)} ${this._esc(w.type)}</span>
            </button>`).join('')}
        </div>
        <div class="choice-actions"><button type="button" class="feat-opts-btn cancel weapon-pick-cancel">Cancel</button></div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', e => {
      if (e.target === overlay || e.target.closest('.weapon-pick-cancel')) { this.closePicker(); return; }
      const row = e.target.closest('[data-weapon]');
      if (!row) return;
      this.closePicker();
      onPick(list[parseInt(row.dataset.weapon)]);
    });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); this.closePicker(); } });
    overlay.querySelector('.weapon-pick').focus();
  },

  // A weapon attack, plus any dice that come along on the hit: [{ label, dice: [], flat }].
  rollWeaponHit(weapon, extras, done) {
    this.rollToHit(`${weapon.name} attack`, weapon.toHit, (hit, { crit, miss }) => {
      const rows = [hit];
      if (!miss) {
        const typed = weapon.type ? ' (' + weapon.type + ')' : '';
        rows.push(this.rollDice(`${weapon.name} damage${typed}`, [weapon.dice], weapon.flat, crit));
        [...(weapon.extras || []), ...extras].forEach(e => rows.push(this.rollDice(e.label, e.dice, e.flat || 0, crit)));
        const dealt = rows.slice(1);
        if (dealt.length > 1 && !Dice.manual) rows.push({ label: 'Total on a hit', total: dealt.reduce((sum, r) => sum + r.total, 0), detail: '', tone: 'total' });
      }
      done(rows);
    });
  },

  _damageLabel(plan, word = 'Damage') {
    return plan.damageType ? `${word} (${plan.damageType})` : word;
  },

  _fitsPlan(plan) {
    if (plan.melee) return w => !w.ranged;
    if (plan.ranged) return w => w.ranged;
    return () => true;
  },

  _kindText(plan) {
    return plan.melee ? 'a melee attack' : plan.ranged ? 'a ranged attack' : 'this attack';
  },

  // Rolls what the casting itself rolls. done gets { rows, buttons, note }.
  // A button is { label, roll(add) }, for dice that wait until something happens.
  castRolls(spell, castLevel, saved, weapon, done, statsOverride) {
    const plan = this.plan(spell, castLevel);
    const stats = { ...this.spellStats(saved, spell), ...statsOverride };
    // The save DC on the Character page follows the spell just cast. A scroll has its own DC, so it doesn't.
    if (!statsOverride && spell.savingThrow?.length) Sheet._noteCastDc?.(spell.name, stats.ability);
    const flat = plan.addMod ? stats.mod : 0;
    const out = { rows: [], buttons: [], note: '' };
    const damage = (crit, word) => this.rollDice(this._damageLabel(plan, word), plan.dice, flat, crit);

    if (plan.type === 'attack') {
      this.rollToHit('Spell attack', stats.attack, (hit, { crit, miss }) => {
        out.rows.push(hit);
        if (!miss) out.rows.push(damage(crit));
        done(out);
      });
      return;
    }
    if (plan.type === 'save') {
      out.rows.push({ label: `${this._title(plan.save)} save`, total: `DC ${stats.dc}`, detail: plan.half ? 'Half damage on a success' : '', tone: 'info' });
      out.rows.push(damage(false));
    } else if (plan.type === 'damage') {
      out.rows.push(damage(false));
    } else if (plan.type === 'heal') {
      out.rows.push(damage(false, plan.temp ? 'Temporary hit points' : 'Hit points regained'));
    } else if (plan.type === 'pool') {
      out.rows.push(damage(false, 'Hit points of creatures affected'));
    } else if (plan.type === 'later') {
      out.note = 'This spell\'s dice don\'t happen as you cast it. Roll them when they do.';
      if (plan.attack) {
        out.buttons.push({ label: `Spell attack ${Sheet.fmtMod(stats.attack)}`, roll: add => this.rollToHit('Spell attack', stats.attack, hit => add([hit])) });
      }
      out.buttons.push({ label: `Roll ${plan.dice.join(' + ')}${this._signed(flat)}`, roll: add => add([damage(false)]) });
    } else if (plan.type === 'multi') {
      this._rollHits(plan, stats, out, done);
      return;
    } else if (plan.type === 'weapon') {
      this._rollWeaponSpell(spell, plan, stats, weapon, out, done);
      return;
    } else if (plan.type === 'rider') {
      this._riderButtons(spell, plan, out);
    }
    done(out);
  },

  // A rider spell attacks with one weapon at a time. The weapon is remembered, with a button to change it.
  // "Next hit" spells stop offering an attack once one lands; the rest add to every hit while they last.
  _riderButtons(spell, plan, out) {
    const once = ONCE_RIDER_SPELLS.includes(spell.name.toLowerCase());
    const fits = this._fitsPlan(plan), kind = this._kindText(plan);
    const extras = plan.dice.length ? [{ label: `${spell.name}${plan.damageType ? ' (' + plan.damageType + ')' : ''}`, dice: plan.dice }] : [];
    const adds = plan.dice.length ? `It adds ${plan.dice.join(' + ')}${plan.damageType ? ' ' + plan.damageType : ''} on a hit.` : 'It changes your next hit.';
    const state = { weapon: null };
    out.hitGroups = new Set();
    const usedUp = () => once && out.hitGroups.size > 0;
    Object.defineProperty(out, 'note', {
      configurable: true,
      get: () => usedUp()
        ? 'Your hit used the spell. Remove that attack with × if it didn\'t count.'
        : once ? `${adds} It works on your next hit only, so a miss keeps it ready.`
          : `${adds} Every hit while the spell lasts gets it, so roll each attack you make.`,
    });
    const attack = (w, add) => {
      state.weapon = w;
      // Manual rolls can't tell a hit from a miss, so they never use the spell up.
      this.rollWeaponHit(w, extras, rows => add(rows, { hit: rows.length > 1 && !Dice.manual }));
    };
    const choices = () => this.weapons(fits).list.length;
    out.buttons.push({
      get label() { return state.weapon ? `Attack with ${state.weapon.name}` : 'Attack with a weapon'; },
      hidden: usedUp,
      roll: (add, fail) => (state.weapon ? attack(state.weapon, add) : this.chooseWeapon(fits, kind, w => attack(w, add), fail)),
    });
    out.buttons.push({
      label: 'Change weapon',
      hidden: () => usedUp() || !state.weapon || choices() < 2,
      roll: (add, fail) => this.chooseWeapon(fits, kind, w => { state.weapon = w; add([]); }, fail),
    });
  },

  _rollHits(plan, stats, out, done) {
    let flat = plan.addMod ? stats.mod : 0;
    if (plan.noun === 'Beam') {
      // Agonizing Blast adds Charisma to each beam.
      const picks = Object.values(Sheet.lv('optionalPicks', {}) || {}).flat();
      if (picks.includes('Agonizing Blast')) flat += Sheet.getEffectiveMod('cha');
    }
    const typed = plan.damageType ? ` (${plan.damageType})` : '';
    if (!plan.attack) {
      for (let i = 1; i <= plan.hits; i++) out.rows.push(this.rollDice(`${plan.noun} ${i}${typed}`, plan.dice, flat));
      if (!Dice.manual) out.rows.push({ label: 'Total if all hit one target', total: out.rows.reduce((sum, r) => sum + r.total, 0), detail: '', tone: 'total' });
      done(out);
      return;
    }
    const next = i => {
      if (i > plan.hits) { done(out); return; }
      this.rollToHit(`${plan.noun} ${i} attack`, stats.attack, (hit, { crit, miss }) => {
        out.rows.push(hit);
        if (!miss) out.rows.push(this.rollDice(`${plan.noun} ${i} damage${typed}`, plan.dice, flat, crit));
        next(i + 1);
      });
    };
    next(1);
  },

  _rollWeaponSpell(spell, plan, stats, weapon, out, done) {
    const typed = plan.damageType ? ` (${plan.damageType})` : '';
    const extras = plan.dice.length ? [{ label: `${spell.name}${typed}`, dice: plan.dice }] : [];
    this.rollWeaponHit(weapon, extras, rows => {
      out.rows.push(...rows);
      const later = plan.later;
      if (later) {
        const text = this._title(later.label);
        const flat = later.addMod ? stats.mod : 0;
        if (later.dice) {
          out.buttons.push({ label: `${text}: ${later.dice}${this._signed(flat)}`, roll: add => add([this.rollDice(text, [later.dice], flat)]) });
        } else if (flat) {
          out.note = `${text}: ${flat}, no roll needed.`;
        }
      }
      done(out);
    });
  },

  rowsHtml(rows) {
    return rows.map(r => `
      <div class="roll-row${r.tone ? ` is-${r.tone}` : ''}${r.groupStart ? ' starts-group' : ''}">
        ${r.groupStart ? `<button type="button" class="roll-row-remove" data-group="${r.group}" title="Remove this attack" aria-label="Remove this attack">&times;</button>` : ''}
        <div class="roll-row-text">
          <span class="roll-row-label">${this._esc(r.label)}</span>
          ${r.detail ? `<span class="roll-row-detail">${r.detail}</span>` : ''}
          ${r.note ? `<span class="roll-row-note">${this._esc(r.note)}</span>` : ''}
        </div>
        <span class="roll-row-total">${this._esc(r.total)}</span>
      </div>`).join('');
  },

  // ---- SNEAK ATTACK ----
  _sneakDice() {
    const rogue = Sheet._characterClasses().find(c => (c.className || '').toLowerCase() === 'rogue');
    return rogue ? `${Math.ceil((parseInt(rogue.level) || 1) / 2)}d6` : '';
  },

  renderExtras() {
    const smite = document.getElementById('btn-divine-smite');
    if (smite) {
      smite.hidden = !this._canSmite();
      if (!smite._wired) {
        smite._wired = true;
        smite.addEventListener('click', () => this.openSmite());
      }
    }
  },

  // ---- DIVINE SMITE ----
  _canSmite() {
    const paladin = Sheet._characterClasses().find(c => (c.className || '').toLowerCase() === 'paladin');
    return (parseInt(paladin?.level) || 0) >= 2;
  },

  // You choose to smite after you hit, so the attack is optional here: it may already be rolled.
  openSmite() {
    document.querySelector('.roll-result-overlay')?.remove();
    const state = { rows: [], extra: false, crit: false, undo: null, problem: '' };
    const overlay = document.createElement('div');
    overlay.className = 'choice-overlay roll-result-overlay';
    overlay.innerHTML = `
      <div class="choice-modal roll-result smite-panel" role="dialog" aria-modal="true" aria-label="Divine Smite" tabindex="-1">
        <h3 class="choice-title">Divine Smite</h3>
        <p class="sp-note">When you hit with a melee weapon, you can spend a spell slot for extra radiant damage. Already rolled your attack? Just pick a slot.</p>
        <div class="smite-body"></div>
        <div class="choice-actions"><button type="button" class="feat-opts-btn confirm roll-result-close">Close</button></div>
      </div>`;
    document.body.appendChild(overlay);
    const body = overlay.querySelector('.smite-body');
    const draw = () => {
      const ways = [];
      for (let lvl = 1; lvl <= 9; lvl++) {
        if (!Sheet.lv(`slotMax_${lvl}`, 0)) continue;
        const left = Sheet._slotsLeft(lvl);
        ways.push(`<button type="button" class="sp-way" data-smite="${lvl}" ${left ? '' : 'disabled'}>${SpellPopup.ORDINALS[lvl]} level: ${divineSmiteDice(lvl, state.extra)}<small>${left} left</small></button>`);
      }
      body.innerHTML = `
        <div class="sp-roll-buttons"><button type="button" class="btn btn-sm smite-attack">Attack with a weapon</button></div>
        <div class="smite-options">
          <label><input type="checkbox" class="smite-extra" ${state.extra ? 'checked' : ''}> Target is undead or a fiend</label>
          <label><input type="checkbox" class="smite-crit" ${state.crit ? 'checked' : ''}> Critical hit</label>
        </div>
        ${ways.length ? `<div class="sp-way-label">Smite using</div><div class="sp-ways">${ways.join('')}</div>` : '<p class="sp-note">You have no spell slots to smite with.</p>'}
        ${state.problem ? `<p class="sp-note sp-problem" role="alert">${this._esc(state.problem)}</p>` : ''}
        ${state.undo ? '<p class="sp-status" role="status">Slot spent. <button type="button" class="sp-undo">Undo</button></p>' : ''}
        <div class="sp-rolls">${this.rowsHtml(state.rows)}</div>`;
    };
    const close = () => overlay.remove();
    overlay.addEventListener('click', e => {
      if (e.target === overlay || e.target.closest('.roll-result-close')) { close(); return; }
      if (e.target.closest('.smite-attack')) {
        state.problem = '';
        this.chooseWeapon(w => !w.ranged, 'a melee attack', weapon => {
          this.rollWeaponHit(weapon, [], rows => {
            state.rows = rows;
            state.crit = rows[0].tone === 'crit';
            state.undo = null;
            draw();
          });
        }, reason => { state.problem = reason; draw(); });
        return;
      }
      const way = e.target.closest('[data-smite]');
      if (way && !way.disabled) {
        const lvl = parseInt(way.dataset.smite);
        if (!Sheet._useSlot(lvl)) return;
        const row = this.rollDice(`Divine Smite (radiant, ${SpellPopup.ORDINALS[lvl]}-level slot)`, [divineSmiteDice(lvl, state.extra)], 0, state.crit);
        state.rows.push(row);
        state.undo = () => { Sheet._regainSlot(lvl); state.rows.splice(state.rows.indexOf(row), 1); };
        draw();
        return;
      }
      if (e.target.closest('.sp-undo')) { state.undo?.(); state.undo = null; draw(); }
    });
    overlay.addEventListener('change', e => {
      if (e.target.closest('.smite-extra')) state.extra = e.target.checked;
      if (e.target.closest('.smite-crit')) state.crit = e.target.checked;
      draw();
    });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    draw();
    overlay.querySelector('.smite-panel').focus();
  },

  // Sneak Attack: with which weapon? Every weapon the character has, equipped ones first: what's
  // equipped isn't always what they'll sneak attack with. It asks even when one fits, so the pick is
  // theirs. One that can't (not finesse, not ranged) is shown, greyed, with why.
  chooseSneakWeapon(onPick) {
    const dice = this._sneakDice();
    if (!dice) return;
    const items = (Sheet.lv('inventory', []) || []).filter(i => i.category === 'weapon');
    const rows = (Sheet.lv('attacks', []) || []).filter(a => !a.isSpell && a.name && !/^(unarmed strike|improvised weapon|sneak attack)$/i.test(a.name));
    const rowFor = name => rows.find(r => r.name.toLowerCase() === name.toLowerCase() && !r.sneak) || rows.find(r => r.name.toLowerCase() === name.toLowerCase());
    const seen = new Set();
    const list = [];
    const add = (name, item, row, equipped) => {
      const key = name.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      const w = this._weaponFrom(name, item, row);
      if (w.dice) list.push({ ...w, equipped });
    };
    items.filter(i => i.equipped).forEach(i => add(i.name, i, rowFor(i.name), true));
    items.filter(i => !i.equipped).forEach(i => add(i.name, i, rowFor(i.name), false));
    rows.forEach(r => add(r.name, null, r, false));
    const fits = w => w.finesse || w.ranged;
    const usable = list.filter(fits).length;

    this.closePicker();
    const overlay = document.createElement('div');
    overlay.className = 'choice-overlay weapon-pick-overlay';
    overlay.innerHTML = `
      <div class="choice-modal weapon-pick sneak-pick" role="dialog" aria-modal="true" aria-label="Sneak Attack: which weapon?" tabindex="-1">
        <h3 class="choice-title">Sneak Attack</h3>
        <p class="sp-note">Which weapon? It takes a finesse or ranged weapon. Once per turn, add <b>${dice}</b> to its damage when you have advantage on the attack, or an ally of yours is next to the target.</p>
        ${list.length ? `<div class="weapon-pick-list">${list.map((w, i) => fits(w)
          ? `<button type="button" class="sp-list-row" data-weapon="${i}">
              <span class="sp-list-name">${this._esc(w.name)}${w.equipped ? '<small class="weapon-pick-tag">Equipped</small>' : ''}</span>
              <span class="sp-list-time">${Sheet.fmtMod(w.toHit)} to hit · ${w.dice}+${dice}${this._signed(w.flat)} ${this._esc(w.type)}</span>
            </button>`
          : `<button type="button" class="sp-list-row is-unfit" disabled>
              <span class="sp-list-name">${this._esc(w.name)}${w.equipped ? '<small class="weapon-pick-tag">Equipped</small>' : ''}</span>
              <span class="sp-list-time">Not finesse or ranged</span>
            </button>`).join('')}</div>` : ''}
        ${!usable ? `<p class="sp-note sp-problem" role="alert">${list.length ? 'None of your weapons can make a Sneak Attack.' : 'You have no weapon yet. Add one to your inventory first.'}</p>` : ''}
        <div class="choice-actions"><button type="button" class="feat-opts-btn cancel weapon-pick-cancel">Cancel</button></div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', e => {
      if (e.target === overlay || e.target.closest('.weapon-pick-cancel')) { this.closePicker(); return; }
      const row = e.target.closest('[data-weapon]');
      if (!row || row.disabled) return;
      this.closePicker();
      onPick(list[parseInt(row.dataset.weapon)]);
    });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); this.closePicker(); } });
    (overlay.querySelector('.sp-list-row:not([disabled])') || overlay.querySelector('.weapon-pick')).focus();
  },

  _showResults(title, rows, note) {
    document.querySelector('.roll-result-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.className = 'choice-overlay roll-result-overlay';
    overlay.innerHTML = `
      <div class="choice-modal roll-result" role="dialog" aria-modal="true" aria-label="${this._esc(title)}" tabindex="-1">
        <h3 class="choice-title">${this._esc(title)}</h3>
        ${note ? `<p class="sp-note">${this._esc(note)}</p>` : ''}
        <div class="sp-rolls">${this.rowsHtml(rows)}</div>
        <div class="choice-actions"><button type="button" class="feat-opts-btn confirm roll-result-close">Close</button></div>
      </div>`;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.addEventListener('click', e => { if (e.target === overlay || e.target.closest('.roll-result-close')) close(); });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    overlay.querySelector('.roll-result').focus();
  },
};
