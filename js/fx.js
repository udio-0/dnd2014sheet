/* =============================================
   FX - the Arcane look's motion
   Ripples on presses, hit point hits and heals with floating numbers,
   a bump when a stat changes, and the score bars under each ability.
   Nothing here changes what the sheet stores or shows as text, and it
   all stays still in the Classic look or for anyone asking for less motion.
   ============================================= */
'use strict';

window.FX = {
  RIPPLE: '.btn, .rest-btn, .hp-action-btn, .sp-way, .more-item, .tab, .topbar-menu-btn, .dice-btn, .cover-btn, .spell-filter-btn, .notes-action-btn, .skin-btn, .hp-recalc-label, .ds-roll-label',

  // Values that bump when they change, and the element that does the bumping.
  WATCH: {
    ac: ['#armorClass', '.combat-value-container'],
    init: ['#initiative', '.combat-value-container'],
    speed: ['#speed', '.combat-value-container'],
    prof: ['#profBonus', '.combat-value-container'],
    dc: ['#dc-tile-value', null],
    str: ['#str-mod', null], dex: ['#dex-mod', null], con: ['#con-mod', null],
    int: ['#int-mod', null], wis: ['#wis-mod', null], cha: ['#cha-mod', null],
  },

  on() {
    return document.documentElement.dataset.skin === 'arcane'
      && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  },

  // A ripple from where the pointer pressed. Clicks made by code don't ripple.
  _ripple(e) {
    if (e.button !== 0 || !this.on()) return;
    const el = e.target.closest?.(this.RIPPLE);
    if (!el || el.disabled) return;
    const r = el.getBoundingClientRect();
    const size = Math.max(r.width, r.height) * 2.2;
    const dot = document.createElement('span');
    dot.className = 'fx-ripple';
    dot.setAttribute('aria-hidden', 'true');
    dot.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
    el.appendChild(dot);
    setTimeout(() => dot.remove(), 650);
  },

  _restart(el, cls, ms) {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    clearTimeout(el._fxTimer);
    el._fxTimer = setTimeout(() => el.classList.remove(cls), ms);
  },

  // Called whenever hit points are drawn. Opening a character sets the baseline;
  // after that a loss shakes the box and a gain glows, each with its number.
  hp(cur, max) {
    const box = document.querySelector('.hp-box');
    if (box) {
      box.classList.toggle('is-critical', max > 0 && cur > 0 && cur / max <= 0.25);
      box.classList.toggle('is-down', max > 0 && cur <= 0);
    }
    document.querySelector('.ds-box')?.classList.toggle('is-dying', max > 0 && cur <= 0);
    const id = typeof CharStore !== 'undefined' ? CharStore.activeId : null;
    const before = this._hp;
    this._hp = { id, cur };
    if (!box || !before || before.id !== id || before.cur === cur || !this.on()) return;
    const delta = cur - before.cur;
    const float = document.createElement('span');
    float.className = 'fx-float ' + (delta < 0 ? 'is-loss' : 'is-gain');
    float.setAttribute('aria-hidden', 'true');
    float.textContent = (delta < 0 ? '−' : '+') + Math.abs(delta);
    box.appendChild(float);
    setTimeout(() => float.remove(), 1300);
    box.classList.remove('fx-hit', 'fx-heal');
    this._restart(box, delta < 0 ? 'fx-hit' : 'fx-heal', 800);
  },

  // The level badge pulses once XP reaches the next level.
  _levelReady() {
    const btn = document.getElementById('btn-level-up');
    if (!btn || typeof Sheet === 'undefined' || !Sheet.XP_THRESHOLDS) return;
    const total = typeof Multiclass !== 'undefined' ? Multiclass.getTotalLevel() : Sheet.getLevel();
    const xp = parseInt(document.getElementById('charXP')?.value) || 0;
    const next = Sheet.XP_THRESHOLDS[total];
    const ready = total < 20 && next !== undefined && xp >= next;
    btn.classList.toggle('is-ready', ready);
    btn.title = ready ? 'You have enough XP to level up' : 'Level Up';
    // The XP bar fills from this level's threshold to the next one.
    const floor = Sheet.XP_THRESHOLDS[total - 1] || 0;
    const fill = document.getElementById('hero-xp-fill');
    const text = document.getElementById('hero-xp-text');
    const maxed = total >= 20 || next === undefined;
    if (fill) fill.style.width = maxed || ready ? '100%' : `${Math.max(0, Math.min(100, (xp - floor) / (next - floor) * 100)).toFixed(1)}%`;
    document.getElementById('hero-xp')?.classList.toggle('is-ready', ready);
    if (text) text.textContent = maxed ? 'Highest level' : ready ? `Level ${total + 1} is ready` : `${(next - xp).toLocaleString('en-US')} to level ${total + 1}`;
  },

  // Called after every recalculation.
  refresh() {
    this._levelReady();
    document.querySelectorAll('.ability-block').forEach(block => {
      const score = parseInt(block.querySelector('.ability-score-input')?.value) || 0;
      block.style.setProperty('--fx-score', Math.max(0, Math.min(100, score / 20 * 100)).toFixed(1));
    });
    const id = typeof CharStore !== 'undefined' ? CharStore.activeId : null;
    const now = {};
    Object.entries(this.WATCH).forEach(([key, [sel]]) => {
      const el = document.querySelector(sel);
      if (el) now[key] = 'value' in el && el.tagName === 'INPUT' ? el.value : el.textContent;
    });
    const before = this._stats;
    this._stats = { id, now };
    if (!before || before.id !== id || !this.on()) return;
    Object.entries(this.WATCH).forEach(([key, [sel, wrap]]) => {
      if (before.now[key] === undefined || before.now[key] === now[key]) return;
      const el = document.querySelector(sel);
      const target = (wrap && el?.closest(wrap)) || el;
      if (target) this._restart(target, 'fx-bump', 500);
    });
  },

  init() {
    document.addEventListener('pointerdown', e => this._ripple(e), true);
    // Typing XP doesn't recalculate the sheet, so the badge listens for it itself.
    document.addEventListener('input', e => { if (e.target.id === 'charXP') this._levelReady(); });
  },
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => FX.init());
else FX.init();
