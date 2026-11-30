/* =============================================
   FX - the Arcane look's motion
   Ripples on presses, hit point hits and heals with floating numbers,
   and a bump when a stat changes.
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

  // Called whenever hit points are drawn. Opening a character sets the baseline; after that each
  // change flashes inside the box with its number floating up: a loss shakes it red, healing lifts
  // it green, temporary hit points lift it blue, and a hit they soak up alone shakes it blue.
  hp(cur, max, temp = 0) {
    const box = document.querySelector('.hp-box');
    if (box) {
      box.classList.toggle('is-critical', max > 0 && cur > 0 && cur / max <= 0.25);
      box.classList.toggle('is-down', max > 0 && cur <= 0);
    }
    document.querySelector('.ds-box')?.classList.toggle('is-dying', max > 0 && cur <= 0);
    const id = typeof CharStore !== 'undefined' ? CharStore.activeId : null;
    const before = this._hp;
    this._hp = { id, cur, temp };
    if (!box || !before || before.id !== id || !this.on()) return;
    const dCur = cur - before.cur, dTemp = temp - (before.temp || 0);
    if (!dCur && !dTemp) return;
    if (dTemp) this._float(box, dTemp, 'is-temp');
    if (dCur) this._float(box, dCur, dCur < 0 ? 'is-loss' : 'is-gain');
    const cls = dCur < 0 ? 'fx-hit' : dCur > 0 ? 'fx-heal' : dTemp < 0 ? 'fx-block' : 'fx-shield';
    box.classList.remove('fx-hit', 'fx-heal', 'fx-block', 'fx-shield');
    this._restart(box, cls, 800);
  },

  // A number floating up from the hit point box. Damage through temporary hit points makes two
  // at once, so each new one sits beside those still showing.
  _float(box, delta, kind) {
    const float = document.createElement('span');
    float.className = `fx-float ${kind}`;
    float.setAttribute('aria-hidden', 'true');
    float.textContent = (delta < 0 ? '−' : '+') + Math.abs(delta);
    float.style.setProperty('--fx-float-at', box.querySelectorAll('.fx-float').length);
    box.appendChild(float);
    setTimeout(() => float.remove(), 1300);
  },

  // This level's stretch of XP: the bar fills from its threshold to the next one.
  _xpBand() {
    const total = typeof Multiclass !== 'undefined' ? Multiclass.getTotalLevel() : Sheet.getLevel();
    const next = Sheet.XP_THRESHOLDS[total];
    const floor = Sheet.XP_THRESHOLDS[total - 1] || 0;
    const maxed = total >= 20 || next === undefined;
    const pct = xp => maxed || xp >= next ? 100 : Math.max(0, Math.min(100, (xp - floor) / (next - floor) * 100));
    return { total, next, floor, maxed, pct };
  },

  _xpText(xp, band = this._xpBand()) {
    if (band.maxed) return 'Highest level';
    return xp >= band.next ? `Level ${band.total + 1} is ready` : `${(band.next - xp).toLocaleString('en-US')} to level ${band.total + 1}`;
  },

  // What the bar shows: the XP field, except while a new number is being typed into it.
  _xpNow() {
    const el = document.getElementById('charXP');
    const id = typeof CharStore !== 'undefined' ? CharStore.activeId : null;
    if (this._xpTyping && el && document.activeElement === el && this._xpShown?.id === id) return this._xpShown.xp;
    return parseInt(el?.value) || 0;
  },

  // The XP bar and text, and the level badge pulses once XP reaches the next level.
  _levelReady() {
    const btn = document.getElementById('btn-level-up');
    if (!btn || typeof Sheet === 'undefined' || !Sheet.XP_THRESHOLDS) return;
    const band = this._xpBand();
    const xp = this._xpNow();
    const ready = !band.maxed && xp >= band.next;
    btn.classList.toggle('is-ready', ready);
    btn.title = ready ? 'You have enough XP to level up' : 'Level Up';
    const fill = document.getElementById('hero-xp-fill');
    const text = document.getElementById('hero-xp-text');
    if (fill) fill.style.width = `${band.pct(xp).toFixed(1)}%`;
    document.getElementById('hero-xp')?.classList.toggle('is-ready', ready);
    if (text && !this._xpTyping) text.textContent = this._xpText(xp, band);
    this._xpShown = { id: typeof CharStore !== 'undefined' ? CharStore.activeId : null, xp };
  },

  // Typing XP previews it: a striped stretch of the bar for what it adds (or takes away), and the
  // text says so and that Enter applies it. The bar itself waits for Enter.
  // With a number, it previews that total instead (Add XP's card).
  xpPreview(target) {
    const el = document.getElementById('charXP');
    const bar = document.getElementById('hero-xp');
    const text = document.getElementById('hero-xp-text');
    if (!el || !bar || !text || typeof Sheet === 'undefined' || !Sheet.XP_THRESHOLDS || !this._xpShown) return;
    const from = this._xpShown.xp;
    const typed = target === undefined;
    const to = typed ? parseInt(el.value) || 0 : target;
    // A count still running from the last change would write over the preview.
    cancelAnimationFrame(this._xpCount);
    let ghost = bar.querySelector('.hero-xp-ghost');
    if (!ghost) {
      ghost = document.createElement('div');
      ghost.className = 'hero-xp-ghost';
      bar.appendChild(ghost);
    }
    this._xpTyping = (!typed || el.value !== '') && to !== from;
    text.classList.toggle('is-preview', this._xpTyping);
    text.classList.toggle('is-loss', this._xpTyping && to < from);
    ghost.hidden = !this._xpTyping;
    if (!this._xpTyping) { text.textContent = this._xpText(from); return; }
    const band = this._xpBand();
    const a = band.pct(from), b = band.pct(to);
    ghost.classList.toggle('is-loss', to < from);
    ghost.style.left = `${Math.min(a, b).toFixed(1)}%`;
    ghost.style.width = `${Math.abs(b - a).toFixed(1)}%`;
    const levels = !band.maxed && from < band.next && to >= band.next;
    // XP can't go below what the level needs: Enter sets it to that.
    text.textContent = to < band.floor ? `Level ${band.total} starts at ${band.floor.toLocaleString('en-US')} XP`
      : `${to > from ? '+' : '−'}${Math.abs(to - from).toLocaleString('en-US')} XP · Enter to ${levels ? 'level up' : to > from ? 'add' : 'take off'}`;
  },

  // Enter (or leaving the field) applies typed XP: the bar runs to it with a spark at its edge, the
  // change floats up, and the count runs down. Reaching the next level bursts the bar. Returns how
  // long that takes, so the level-up can wait for it.
  xpCommit() {
    const el = document.getElementById('charXP');
    if (!el || typeof Sheet === 'undefined' || !Sheet.XP_THRESHOLDS) return 0;
    const id = typeof CharStore !== 'undefined' ? CharStore.activeId : null;
    const from = this._xpShown?.id === id ? this._xpShown.xp : null;
    const to = parseInt(el.value) || 0;
    this._xpTyping = false;
    const bar = document.getElementById('hero-xp');
    const text = document.getElementById('hero-xp-text');
    text?.classList.remove('is-preview', 'is-loss');
    const ghost = bar?.querySelector('.hero-xp-ghost');
    if (ghost) ghost.hidden = true;
    const band = this._xpBand();
    this._levelReady();
    if (from === null || from === to || !bar || !this.on()) return 0;
    const levels = !band.maxed && from < band.next && to >= band.next;
    bar.classList.remove('fx-xp-gain', 'fx-xp-loss', 'fx-xp-level');
    this._restart(bar, to > from ? 'fx-xp-gain' : 'fx-xp-loss', 1300);
    this._restart(el, 'fx-bump', 500);
    this._xpFloat(bar, `${to > from ? '+' : '−'}${Math.abs(to - from).toLocaleString('en-US')} XP`, to > from ? 'is-gain' : 'is-loss', band.pct(to));
    // The count runs with the bar.
    const t0 = performance.now();
    cancelAnimationFrame(this._xpCount);
    const step = now => {
      const k = Math.min(1, (now - t0) / 800);
      const xp = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
      if (text) text.textContent = this._xpText(k < 1 ? xp : to, band);
      if (k < 1) this._xpCount = requestAnimationFrame(step);
    };
    this._xpCount = requestAnimationFrame(step);
    if (!levels) return 0;
    clearTimeout(this._xpBurst);
    this._xpBurst = setTimeout(() => {
      this._restart(bar, 'fx-xp-level', 1300);
      this._xpFloat(bar, `Level ${band.total + 1}!`, 'is-level', 100, 2000);
      this._xpSparks(bar);
    }, 700);
    return 1900;
  },

  // A label floating up from a point along the XP bar.
  _xpFloat(bar, label, kind, pct, ms = 1500) {
    const host = bar.parentElement;
    const float = document.createElement('span');
    float.className = `fx-xp-float ${kind}`;
    float.setAttribute('aria-hidden', 'true');
    float.textContent = label;
    float.style.left = `${bar.offsetLeft + bar.offsetWidth * pct / 100}px`;
    float.style.top = `${bar.offsetTop}px`;
    host.appendChild(float);
    setTimeout(() => float.remove(), ms);
  },

  // Sparks thrown out from the full end of the XP bar.
  _xpSparks(bar) {
    const host = bar.parentElement;
    for (let i = 0; i < 14; i++) {
      const spark = document.createElement('span');
      spark.className = 'fx-xp-spark';
      spark.setAttribute('aria-hidden', 'true');
      const angle = (i / 14) * Math.PI * 2 + Math.random() * 0.4;
      const reach = 26 + Math.random() * 28;
      spark.style.cssText = `left:${bar.offsetLeft + bar.offsetWidth}px;top:${bar.offsetTop + bar.offsetHeight / 2}px;--dx:${(Math.cos(angle) * reach).toFixed(1)}px;--dy:${(Math.sin(angle) * reach * 0.7).toFixed(1)}px;animation-delay:${Math.round(Math.random() * 120)}ms`;
      host.appendChild(spark);
      setTimeout(() => spark.remove(), 1300);
    }
  },

  // Called after every recalculation.
  refresh() {
    this._levelReady();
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
    // Typing XP previews it on the bar; the sheet applies it on Enter (xpCommit).
    document.addEventListener('input', e => { if (e.target.id === 'charXP') this.xpPreview(); });
  },
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => FX.init());
else FX.init();
