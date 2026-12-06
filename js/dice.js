/* =============================================
   DICE ENGINE
   ============================================= */
'use strict';

window.Dice = {
  // Session roll log
  _rollLog: [],

  // ---- MANUAL ROLLS ----
  // With manual rolls on, roll buttons say what to roll and what's added, and the player rolls.
  MODE_KEY: 'dnd14_rollMode',

  get manual() {
    try { return localStorage.getItem(this.MODE_KEY) === 'manual'; } catch { return false; }
  },

  setManual(on) {
    try { localStorage.setItem(this.MODE_KEY, on ? 'manual' : 'auto'); } catch { /* the choice just won't be kept */ }
    this._drawModeToggle();
  },

  _drawModeToggle() {
    const manual = this.manual;
    document.querySelectorAll('[data-roll-mode]').forEach(btn => {
      btn.setAttribute('aria-pressed', String((btn.dataset.rollMode === 'manual') === manual));
    });
  },

  initModeToggle() {
    const group = document.getElementById('roll-mode');
    if (!group) return;
    group.addEventListener('click', e => {
      const btn = e.target.closest('[data-roll-mode]');
      if (!btn) return;
      // Phones show only the mode that's on, so clicking it switches to the other.
      const picked = btn.dataset.rollMode === 'manual';
      this.setManual(picked === this.manual ? !picked : picked);
    });
    this._drawModeToggle();
    // Remembers which button was clicked, so its breakdown of modifiers can be shown.
    document.addEventListener('click', e => {
      const el = e.target.closest?.('[data-has-calc]');
      this._lastCalc = el ? { el, at: Date.now() } : null;
    }, true);
  },

  _clickedBreakdown() {
    const last = this._lastCalc;
    return last && Date.now() - last.at < 1500 ? last.el._calcBreakdown : null;
  },

  _signedText(n) {
    return n ? ` ${n > 0 ? '+' : '−'} ${Math.abs(n)}` : '';
  },

  // "2d6+3" as "2d6 + 3".
  prettyExpr(expr) {
    return String(expr).replace(/\s/g, '').replace(/([+-])/g, m => (m === '+' ? ' + ' : ' − '));
  },

  // What a result would have been rolled with, without its numbers.
  formulaOf(result) {
    if (result.r1 !== undefined) return `d20${this._signedText(result.modifier || 0)}`;
    if (result.compound) {
      return (result.groups || []).map(g => g.groupLabel).join(' + ') + this._signedText(result.modifier || 0) || String(result.modifier || 0);
    }
    return this.prettyExpr(result.expr || '');
  },

  modeText(mode) {
    if (mode === 'advantage') return 'With advantage: roll two d20s and keep the higher.';
    if (mode === 'disadvantage') return 'With disadvantage: roll two d20s and keep the lower.';
    return '';
  },

  // A toast that says what to roll. parts: [{ label, value }] from the button's breakdown.
  showManual(label, formula, { mode = '', note = '', parts = this._clickedBreakdown()?.parts || [] } = {}) {
    document.querySelectorAll('.roll-toast').forEach(t => t.remove());
    const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const sign = v => (typeof v === 'number' ? (v >= 0 ? `+${v}` : `−${Math.abs(v)}`) : esc(v));
    const toast = document.createElement('div');
    toast.className = 'roll-toast is-manual';
    toast.setAttribute('role', 'status');
    toast.innerHTML = `
      <div class="roll-toast-label">${esc(label)}</div>
      <div class="roll-toast-formula">Roll ${esc(formula)}</div>
      ${mode ? `<div class="roll-toast-mode">${esc(this.modeText(mode) || mode)}</div>` : ''}
      ${parts.length ? `<ul class="roll-toast-parts">${parts.map(p => `<li><span>${esc(p.label)}</span><span>${sign(p.value)}</span></li>`).join('')}</ul>` : ''}
      ${note ? `<div class="roll-toast-note">${esc(note)}</div>` : ''}`;
    toast.addEventListener('click', () => toast.remove());
    document.body.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    }, 9000);
  },

  _ask(html, onClick) {
    document.querySelector('.dice-ask-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.className = 'choice-overlay dice-ask-overlay';
    overlay.innerHTML = `<div class="choice-modal dice-ask" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.addEventListener('click', e => {
      if (e.target === overlay || e.target.closest('.dice-ask-cancel')) { close(); return; }
      onClick(e, close, overlay);
    });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    (overlay.querySelector('input') || overlay.querySelector('.dice-ask')).focus();
    return overlay;
  },

  // Asks for the number the player rolled. cb gets it. Each face of the die is a button, so one
  // click uses it; typing the number picks it too (two digits for 10 and up), and the arrows move
  // between faces. A die with more than 20 faces gets a box to type in instead.
  askNumber({ title, text, max }, cb) {
    const faces = Array.from({ length: max }, (_, i) => i + 1);
    const typedOnly = max > 20;
    const cols = max <= 6 ? max : max <= 12 ? Math.ceil(max / 2) : 5;
    const overlay = this._ask(`
      <div class="dice-ask-die" aria-hidden="true">d${max}</div>
      <h3 class="choice-title">${title}</h3>
      <p class="sp-note">${text}</p>
      ${typedOnly ? `<label class="dice-ask-field">You rolled
        <input type="number" class="dice-ask-input" min="1" max="${max}" inputmode="numeric">
      </label>
      <p class="sp-note sp-problem dice-ask-error" hidden>Enter a number from 1 to ${max}.</p>`
      : `<div class="dice-ask-faces" role="group" aria-label="You rolled" style="--faces:${cols}">${faces.map(n => `<button type="button" class="dice-face" data-n="${n}">${n}</button>`).join('')}</div>`}
      <div class="choice-actions">
        <button type="button" class="feat-opts-btn cancel dice-ask-cancel">Cancel</button>
        ${typedOnly ? '<button type="button" class="feat-opts-btn confirm dice-ask-ok">Use this roll</button>' : ''}
      </div>`, (e, close, el) => {
      const face = e.target.closest('.dice-face');
      if (face) { close(); cb(parseInt(face.dataset.n)); return; }
      if (!e.target.closest('.dice-ask-ok')) return;
      const n = parseInt(el.querySelector('.dice-ask-input').value);
      if (!(n >= 1 && n <= max)) { el.querySelector('.dice-ask-error').hidden = false; return; }
      close();
      cb(n);
    });
    if (typedOnly) {
      overlay.querySelector('.dice-ask-input').addEventListener('keydown', e => {
        if (e.key === 'Enter') overlay.querySelector('.dice-ask-ok').click();
      });
      return;
    }
    // Typing picks a face: at once when no bigger face starts with what was typed, otherwise after a
    // moment, in case a second digit is coming (1, then 2, for 12).
    let typed = '', timer;
    const pick = n => overlay.querySelector(`.dice-face[data-n="${n}"]`)?.click();
    overlay.addEventListener('keydown', e => {
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        clearTimeout(timer);
        typed += e.key;
        const n = parseInt(typed);
        const more = faces.some(f => f > n && String(f).startsWith(typed));
        if (!more) { typed = ''; if (n >= 1 && n <= max) pick(n); return; }
        timer = setTimeout(() => { typed = ''; if (n >= 1 && n <= max) pick(n); }, 700);
        return;
      }
      const btns = [...overlay.querySelectorAll('.dice-face')];
      const at = btns.indexOf(document.activeElement);
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (step) { e.preventDefault(); btns[(Math.max(at, 0) + step + btns.length) % btns.length].focus(); }
    });
    overlay.querySelector('.dice-face').focus();
  },

  // Asks whether the roll worked. cb gets true or false.
  askOutcome({ title, text, yes, no }, cb) {
    this._ask(`
      <h3 class="choice-title">${title}</h3>
      <p class="sp-note">${text}</p>
      <div class="choice-actions">
        <button type="button" class="feat-opts-btn cancel dice-ask-cancel">Cancel</button>
        <button type="button" class="feat-opts-btn cancel dice-ask-no">${no}</button>
        <button type="button" class="feat-opts-btn confirm dice-ask-yes">${yes}</button>
      </div>`, (e, close) => {
      const yesBtn = e.target.closest('.dice-ask-yes');
      if (!yesBtn && !e.target.closest('.dice-ask-no')) return;
      close();
      cb(!!yesBtn);
    });
  },

  // Roll a single die
  roll(sides) {
    return Math.floor(Math.random() * sides) + 1;
  },

  // Roll multiple dice: "2d6", "1d20", etc. With rerollUpTo, a die showing that or less is rolled
  // once more and the new one kept (Great Weapon Fighting's 1s and 2s); each is noted in rerolled.
  rollDice(count, sides, rerollUpTo = 0, rerolled = null) {
    const rolls = [];
    for (let i = 0; i < count; i++) {
      let r = this.roll(sides);
      if (rerollUpTo && r <= rerollUpTo) {
        const again = this.roll(sides);
        rerolled?.push([r, again]);
        r = again;
      }
      rolls.push(r);
    }
    return rolls;
  },

  // Parse and roll a dice expression: "2d6+3", "1d20-1", "4d6kh3" (keep highest 3)
  rollExpression(expr, { rerollUpTo = 0 } = {}) {
    expr = expr.trim().toLowerCase();
    const parts = expr.match(/^(\d+)d(\d+)(kh(\d+)|kl(\d+))?\s*([+-]\s*\d+)?$/);
    if (!parts) return { rolls: [], total: 0, expr, kept: [], dropped: [] };

    const count = parseInt(parts[1]);
    const sides = parseInt(parts[2]);
    const keepHighest = parts[4] ? parseInt(parts[4]) : null;
    const keepLowest = parts[5] ? parseInt(parts[5]) : null;
    const modifier = parts[6] ? parseInt(parts[6].replace(/\s/g, '')) : 0;

    const rerolled = [];
    let rolls = this.rollDice(count, sides, rerollUpTo, rerolled);
    let kept = [...rolls];
    let dropped = [];

    if (keepHighest && keepHighest < count) {
      const sorted = [...rolls].map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v);
      const keepIndices = new Set(sorted.slice(0, keepHighest).map(x => x.i));
      kept = [];
      dropped = [];
      rolls.forEach((r, i) => {
        if (keepIndices.has(i)) kept.push(r);
        else dropped.push(r);
      });
    } else if (keepLowest && keepLowest < count) {
      const sorted = [...rolls].map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
      const keepIndices = new Set(sorted.slice(0, keepLowest).map(x => x.i));
      kept = [];
      dropped = [];
      rolls.forEach((r, i) => {
        if (keepIndices.has(i)) kept.push(r);
        else dropped.push(r);
      });
    }

    const sum = kept.reduce((a, b) => a + b, 0);
    return { rolls, kept, dropped, modifier, total: sum + modifier, expr, rerolled };
  },

  // Roll with advantage (2d20, take higher)
  rollAdvantage(modifier) {
    const r1 = this.roll(20);
    const r2 = this.roll(20);
    const used = Math.max(r1, r2);
    return { r1, r2, used, total: used + modifier, advantage: true, modifier };
  },

  // Roll with disadvantage (2d20, take lower)
  rollDisadvantage(modifier) {
    const r1 = this.roll(20);
    const r2 = this.roll(20);
    const used = Math.min(r1, r2);
    return { r1, r2, used, total: used + modifier, disadvantage: true, modifier };
  },

  // ---- A ROLL ASKED FOR WITH A RIGHT-CLICK ----
  // Advantage or disadvantage (and any extras, like Natural Explorer's doubling) for the next d20 only.
  // Whatever rolls it takes it: the sheet's own rolls (_conditionRollD20) read it all, and any other
  // d20 (a tool, a death save) its mode. It goes if something else is clicked first, or after a minute.
  pending: null,
  setPending(mode, extras = []) { this.pending = { mode, extras, at: Date.now() }; },
  takePending() {
    const p = this.pending;
    this.pending = null;
    return p && Date.now() - p.at < 60000 ? p : null;
  },
  // Two modes together: advantage and disadvantage cancel out.
  combineModes(...modes) {
    const set = new Set(modes.filter(m => m === 'advantage' || m === 'disadvantage'));
    return set.size === 1 ? [...set][0] : undefined;
  },

  // A d20 roll that can't count below a number: Reliable Talent makes a 9 or lower a 10. The roll
  // keeps what the die showed (raisedFrom), so the result can say so.
  withFloor(result, floor, why = '') {
    if (!result || result.used == null || result.used >= floor) return result;
    return { ...result, raisedFrom: result.used, raisedBy: why, used: floor, total: floor + (result.modifier || 0) };
  },

  // Roll d20 with modifier, respecting advantage mode
  rollD20(modifier, mode) {
    const asked = this.takePending();
    if (asked) mode = this.combineModes(mode, asked.mode);
    if (mode === 'advantage') return this.rollAdvantage(modifier);
    if (mode === 'disadvantage') return this.rollDisadvantage(modifier);
    const r = this.roll(20);
    return { r1: r, r2: null, used: r, total: r + modifier, modifier };
  },

  // 4d6 drop lowest (for ability score rolling)
  roll4d6DropLowest() {
    const result = this.rollExpression('4d6kh3');
    return { rolls: result.rolls, kept: result.kept, dropped: result.dropped, total: result.total };
  },

  // Parse a damage string like "1d8+3" or "2d6+5" and roll it
  rollDamageString(dmgStr, { rerollUpTo = 0 } = {}) {
    const cleaned = dmgStr.replace(/\s/g, '').toLowerCase();
    // One set of dice, which may also keep the highest or lowest.
    if (/^\d+d\d+(k[hl]\d+)?([+-]\d+)?$/.test(cleaned)) return this.rollExpression(cleaned, { rerollUpTo });
    // Several sets, such as "1d8+2d6+3".
    const parts = cleaned.match(/[+-]?[^+-]+/g) || [];
    if (!parts.length || !parts.every(p => /^[+-]?(\d+d\d+|\d+)$/.test(p))) return this.rollExpression(cleaned);
    const rolls = [];
    const rerolled = [];
    let modifier = 0;
    parts.forEach(part => {
      const dice = part.match(/^[+-]?(\d+)d(\d+)$/);
      if (dice) rolls.push(...this.rollDice(parseInt(dice[1]), parseInt(dice[2]), rerollUpTo, rerolled));
      else modifier += parseInt(part);
    });
    const sum = rolls.reduce((a, b) => a + b, 0);
    return { rolls, kept: rolls, dropped: [], modifier, total: sum + modifier, expr: cleaned, rerolled };
  },

  // Roll a compound expression: array of dice groups + flat modifier
  // Each group: { count, sides, mode: 'normal'|'advantage'|'disadvantage' }
  rollCompound(groups, flatMod = 0) {
    const groupResults = groups.map(g => {
      // Advantage or disadvantage on a single die of any size: roll it twice, keep the higher or lower.
      if (g.count === 1 && (g.mode === 'advantage' || g.mode === 'disadvantage')) {
        const adv = g.mode === 'advantage', r1 = this.roll(g.sides), r2 = this.roll(g.sides);
        const used = adv ? Math.max(r1, r2) : Math.min(r1, r2);
        return { r1, r2, used, total: used, modifier: 0, sides: g.sides, advantage: adv, disadvantage: !adv, groupLabel: `d${g.sides} (${adv ? 'Adv' : 'Dis'})` };
      }
      const result = this.rollExpression(`${g.count}d${g.sides}+0`);
      return { ...result, groupLabel: `${g.count}d${g.sides}` };
    });

    const subtotal = groupResults.reduce((sum, r) => sum + r.total, 0);
    const grandTotal = subtotal + flatMod;

    // Detect nat20/nat1 from the first d20 group (if any); a kept d8 of 1 is no fumble.
    const d20Group = groupResults.find((r, i) => r.used !== undefined && groups[i].sides === 20);
    const used = d20Group ? d20Group.used : null;

    return {
      groups: groupResults,
      modifier: flatMod,
      total: grandTotal,
      used,
      compound: true,
    };
  },

  // Format modifier as signed string
  _fmtMod(mod) {
    if (mod === undefined || mod === null) return ' + 0';
    if (mod === 0) return ' + 0';
    return mod > 0 ? ` + ${mod}` : ` - ${Math.abs(mod)}`;
  },

  // Build the breakdown line: "rolled + mod = total"
  _buildBreakdown(result) {
    // Compound multi-group rolls
    if (result.compound) {
      const parts = result.groups.map(g => {
        if (g.advantage || g.disadvantage) {
          const tag = g.advantage ? 'Adv' : 'Dis';
          const r1c = g.used === g.r1 ? 'roll-kept' : 'roll-dropped';
          const r2c = g.used === g.r2 ? 'roll-kept' : 'roll-dropped';
          return `<span class="${r1c}">${g.r1}</span>,<span class="${r2c}">${g.r2}</span> (${tag})→${g.used}`;
        }
        if (g.kept && g.kept.length) return g.kept.join('+');
        return `${g.total}`;
      });
      const modVal = result.modifier || 0;
      const modStr = modVal ? (modVal > 0 ? ` + ${modVal}` : ` - ${Math.abs(modVal)}`) : '';
      return parts.join(' + ') + modStr + ` = <strong>${result.total}</strong>`;
    }

    const mod = result.modifier || 0;
    // A die raised to a floor (Reliable Talent): what it showed, struck through, then what it counts as.
    const raised = result.raisedFrom != null
      ? `<span class="roll-dropped">${result.raisedFrom}</span> → <span class="roll-kept" title="${result.raisedBy || 'Raised'}: counts as ${result.used}">${result.used}</span>` : '';
    const shown = result.raisedFrom ?? result.used;
    // A die a feature adds to the roll (Supernatural Defense's d6), after the modifier.
    const added = (result.bonusDice || []).map(b => ` + ${b.value} (${b.dice})`).join('');
    // Advantage / disadvantage d20 rolls
    if (result.advantage || result.disadvantage) {
      const tag = result.advantage ? 'Adv' : 'Dis';
      const r1Class = shown === result.r1 ? 'roll-kept' : 'roll-dropped';
      const r2Class = shown === result.r2 ? 'roll-kept' : 'roll-dropped';
      const modStr = this._fmtMod(mod);
      return `<span class="${r1Class}">${result.r1}</span>, <span class="${r2Class}">${result.r2}</span> (${tag}) → ${raised || `<span class="roll-kept">${result.used}</span>`}${modStr}${added} = <strong>${result.total}</strong>`;
    }
    // Normal d20 roll
    if (result.used !== undefined && result.r1 !== undefined) {
      const modStr = this._fmtMod(mod);
      return `${raised || `<span class="roll-kept">${result.used}</span>`}${modStr}${added} = <strong>${result.total}</strong>`;
    }
    // Expression roll (damage, etc.)
    if (result.kept && result.kept.length) {
      const diceStr = result.kept.join(' + ');
      // One die and nothing to add has nothing to break down.
      if (!mod && result.kept.length === 1) return `<strong>${result.total}</strong>`;
      const modStr = mod ? this._fmtMod(mod) : '';
      return `${diceStr}${modStr} = <strong>${result.total}</strong>`;
    }
    return `<strong>${result.total}</strong>`;
  },

  // Add to roll log and update panel
  _logRoll(label, result) {
    if (this.manual) return;
    const groups = result.groups || [];
    const entry = {
      label,
      total: result.total,
      breakdown: this._buildBreakdown(result),
      nat20: result.used === 20,
      nat1: result.used === 1,
      // How it was rolled and when, for the history's marks.
      mode: result.advantage || groups.some(g => g.advantage) ? 'adv' : result.disadvantage || groups.some(g => g.disadvantage) ? 'dis' : '',
      at: Date.now(),
    };
    this._rollLog.push(entry);
    this._renderLogPanel();
  },

  _renderLogPanel() {
    const list = document.getElementById('roll-log-list');
    if (!list) return;
    const count = document.getElementById('roll-log-count');
    if (count) count.textContent = this._rollLog.length ? String(this._rollLog.length) : '';
    if (!this._rollLog.length) {
      list.innerHTML = '<div class="roll-log-empty">No rolls yet this session.</div>';
      return;
    }
    list.innerHTML = '';
    const time = t => t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    // Most recent first: the total in a medallion, what was rolled, and when.
    [...this._rollLog].reverse().forEach((e, i) => {
      const row = document.createElement('div');
      row.className = 'roll-log-row' + (e.nat20 ? ' crit' : '') + (e.nat1 ? ' fumble' : '') + (i === 0 ? ' is-latest' : '');
      if (e.mode) row.dataset.mode = e.mode;
      const tag = e.nat20 ? '<span class="roll-log-tag is-crit">Natural 20</span>' : e.nat1 ? '<span class="roll-log-tag is-fumble">Natural 1</span>' : '';
      row.innerHTML = `<span class="roll-log-total">${e.total}</span><span class="roll-log-main"><span class="roll-log-row-label">${e.label}${tag}</span><span class="roll-log-row-breakdown">${e.breakdown}</span></span><span class="roll-log-time">${time(e.at)}</span>`;
      list.appendChild(row);
    });
  },

  initLogPanel() {
    const btn = document.getElementById('btn-roll-log');
    const panel = document.getElementById('roll-log-panel');
    const clearBtn = document.getElementById('roll-log-clear');
    if (!btn || !panel) return;

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      panel.classList.toggle('open');
      // Close theme panel if open
      document.getElementById('theme-panel')?.classList.remove('open');
    });

    clearBtn?.addEventListener('click', () => {
      this._rollLog = [];
      this._renderLogPanel();
    });

    // Close on outside click
    document.addEventListener('click', (e) => {
      if (!panel.contains(e.target) && e.target !== btn) {
        panel.classList.remove('open');
      }
    });
  },

  // Show a roll result toast
  showResult(label, result, element, { always = false } = {}) {
    if (this.manual && !always) { this.showManual(label, this.formulaOf(result)); return; }
    // Remove any existing toast
    document.querySelectorAll('.roll-toast').forEach(t => t.remove());

    const toast = document.createElement('div');
    toast.className = 'roll-toast';

    const nat20 = result.used === 20;
    const nat1  = result.used === 1;
    if (nat20) toast.classList.add('is-crit');
    else if (nat1) toast.classList.add('is-fumble');
    const totalClass = nat20 ? 'crit-success' : nat1 ? 'crit-fail' : '';
    const breakdown = this._buildBreakdown(result);

    if (result.raisedBy) label = `${label} (${result.raisedBy})`;
    toast.innerHTML = `
      <div class="roll-toast-label">${label}</div>
      <div class="roll-toast-breakdown">${breakdown}</div>
      <div class="roll-toast-total ${totalClass}">${result.total}</div>
      ${nat20 ? '<div class="roll-toast-crit">CRITICAL!</div>' : ''}
      ${nat1  ? '<div class="roll-toast-crit fail">FUMBLE!</div>' : ''}
    `;

    document.body.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    }, 4000);

    // Log this roll
    this._logRoll(label, result);
  },
};
