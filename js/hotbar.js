/* =============================================
   HOTBAR
   Everything the character can do in a fight, in one window that floats over the sheet: the
   actions, bonus actions and reactions, each a tile, with what it costs and what it does. A turn
   tracker on top shows what's left of the turn (the action, bonus action, reaction and movement),
   so a new player sees how a turn works while they play it.

   It opens from the Hotbar button in the sheet's tabs and stays over every tab. It reads the sheet:
   the attacks table (and rolls with its buttons), the spells that can be cast, the limited
   resources, and the class, race, feat and option features, whose rules text says what they cost.
   Using a tile spends what it would on the sheet (a resource's use; a spell's slot, through the
   spell window). The turn itself is kept in this browser tab only, not in the character.
   ============================================= */
'use strict';

window.Hotbar = {
  PREFS_KEY: 'dnd14_hotbar',
  TURN_PREFIX: 'dnd14_hotbar_turn_',

  GROUPS: [
    { key: 'action', label: 'Action', short: 'Action', rule: 'One on each of your turns: attack, cast a spell, Dash, Dodge and the rest.' },
    { key: 'bonus', label: 'Bonus Action', short: 'Bonus', rule: 'One a turn, and only for something that says it takes a bonus action.' },
    { key: 'reaction', label: 'Reaction', short: 'Reaction', rule: 'One a round, when its trigger happens, even on another creature\'s turn. It comes back at the start of your turn.' },
    { key: 'free', label: 'Free & On a Hit', short: 'Free', rule: 'No action of their own: they go with something else you do, or happen when you hit.' },
  ],
  // The tabs down the left of the slots: what to show, and each one's icon.
  FILTERS: [['all', 'All', 'grid'], ['attack', 'Attacks', 'sword'], ['spell', 'Spells', 'sparkles'], ['feature', 'Features', 'star'], ['basic', 'Basic actions', 'hand']],
  // A pool of uses shared by several slots (ki, superiority dice) sits in the resources, in its colour.
  POOL_COLORS: { 'ki points': '#7fd0f2', rage: '#e0564f', 'superiority dice': '#e0b860', 'sorcery points': '#d46bd6', 'bardic inspiration': '#f0a3d0', 'channel divinity': '#f5d76e', 'lay on hands': '#f5d76e', 'wild shape': '#8bd45a' },
  COST_WORDS: { action: 'Action', bonus: 'Bonus action', reaction: 'Reaction', free: 'No action', attack: 'One attack of the Attack action' },
  // The cards that aren't a slot's: a new fight, how a turn works, Haste.
  CARDS: ['fight', 'howto', 'haste'],

  // Line icons in the app's style (24 × 24, drawn with the text colour).
  ICONS: {
    sword: '<path d="M20 4h-5L6 13l5 5 9-9zM4 20l4-4M5 14l5 5"/>',
    fist: '<path d="M7 11V7.5a1.5 1.5 0 0 1 3 0V11M10 10.5V6a1.5 1.5 0 0 1 3 0v4.5M13 10.5V7a1.5 1.5 0 0 1 3 0v3.5M16 10.5V9a1.5 1.5 0 0 1 3 0v4a8 8 0 0 1-8 8h-.5A5.5 5.5 0 0 1 5 15.5V14a2 2 0 0 1 2-2h4"/>',
    dash: '<path d="M4 6l6 6-6 6M12 6l6 6-6 6"/>',
    disengage: '<circle cx="8.5" cy="12" r="5"/><path d="M13.5 12H22M18.5 8.5L22 12l-3.5 3.5"/>',
    dodge: '<path d="M12 3l8 3v6c0 5-3.4 8-8 9-4.6-1-8-4-8-9V6z"/><path d="M8.5 13.5c2 1.8 5.5 1.5 7-2"/>',
    help: '<circle cx="8" cy="7" r="3"/><circle cx="16.5" cy="7" r="3"/><path d="M2.5 21a5.5 5.5 0 0 1 11 0M14 15.6A5.5 5.5 0 0 1 22 21"/>',
    hide: '<path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c5 0 9 6 9 6a16 16 0 0 1-2.7 3.3M6.6 6.7C4.3 8.3 3 12 3 12s4 6 9 6c1.6 0 3-.4 4.3-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    ready: '<path d="M6 3h12M6 21h12M7.5 3v2.5c0 3 4.5 4.5 4.5 6.5s-4.5 3.5-4.5 6.5V21M16.5 3v2.5c0 3-4.5 4.5-4.5 6.5s4.5 3.5 4.5 6.5V21"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
    potion: '<path d="M9 3h6M10 3v5.5L5.6 16A3.5 3.5 0 0 0 8.6 21h6.8a3.5 3.5 0 0 0 3-5L14 8.5V3"/><path d="M7.2 14h9.6"/>',
    grapple: '<path d="M8 12.5V5.5a1.5 1.5 0 0 1 3 0V11M11 10.5V4a1.5 1.5 0 0 1 3 0v6.5M14 10.5V5.5a1.5 1.5 0 0 1 3 0V12M17 10a1.5 1.5 0 0 1 3 0v5a6 6 0 0 1-6 6h-2a6 6 0 0 1-5-2.7L4.3 14a1.5 1.5 0 0 1 2.4-1.8L8 14"/>',
    shove: '<path d="M3 12h11M10 7.5l4.5 4.5-4.5 4.5M19 4v16"/>',
    eye: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    bolt: '<path d="M13.5 2L4.5 14H11l-1 8 9-12h-6.5z"/>',
    hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11.5V4a1.5 1.5 0 0 1 3 0v7.5M14 11V5.5a1.5 1.5 0 0 1 3 0V13M17 9.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-2a6 6 0 0 1-5-2.7L4.2 14a1.5 1.5 0 0 1 2.5-1.7L8 14"/>',
    stand: '<circle cx="12" cy="4.5" r="2"/><path d="M12 7v7.5M8 21l4-6.5 4 6.5M7 10.5h10"/>',
    star: '<path d="M12 3l2.7 5.6 6.3.9-4.5 4.4 1 6.1-5.5-2.9L6.5 20l1-6.1L3 9.5l6.3-.9z"/>',
    sparkles: '<path d="M11 3l1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    heart: '<path d="M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z"/><path d="M12 9.5v5M9.5 12h5"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.4 8-8 9-4.6-1-8-4-8-9V6z"/>',
    flame: '<path d="M12.5 2.5c.8 3.6 5.5 5.6 5.5 11A6 6 0 0 1 12 20a6 6 0 0 1-6-6.5c0-2.8 1.4-4.8 3-6.1-.1 2 .9 3.6 2.4 3.7-.8-2.9-.2-5.9 1.1-8.6z"/>',
    snow: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M9.5 3.8L12 5.8l2.5-2M9.5 20.2L12 18.2l2.5 2"/>',
    drop: '<path d="M12 3c3.4 4.6 6.2 8 6.2 11.4a6.2 6.2 0 0 1-12.4 0C5.8 11 8.6 7.6 12 3z"/>',
    skull: '<path d="M12 3a8 8 0 0 0-8 8c0 2.6 1.3 4.6 3 5.8V20h10v-3.2c1.7-1.2 3-3.2 3-5.8a8 8 0 0 0-8-8z"/><circle cx="9" cy="11.5" r="1.6"/><circle cx="15" cy="11.5" r="1.6"/><path d="M10 20v-2M14 20v-2"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>',
    wave: '<circle cx="12" cy="12" r="2.2"/><path d="M8.3 8.3a5.3 5.3 0 0 0 0 7.4M15.7 8.3a5.3 5.3 0 0 1 0 7.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
    burst: '<path d="M12 2l2 6.5L20.5 6l-3.5 6 5 3-6.3.6L16 22l-4-5.2L8 22l.3-6.4L2 15l5-3-3.5-6L10 8.5z"/>',
    brain: '<path d="M9 4.5A3 3 0 0 0 6 7.4 3 3 0 0 0 4 10.2a3 3 0 0 0 1 4.3A3.2 3.2 0 0 0 9 19.5h.5V4.6zM15 4.5a3 3 0 0 1 3 2.9 3 3 0 0 1 2 2.8 3 3 0 0 1-1 4.3 3.2 3.2 0 0 1-4 5h-.5V4.6z"/>',
    vial: '<path d="M9 3h6M10 3v6l-5 8.5A2.5 2.5 0 0 0 7.2 21h9.6a2.5 2.5 0 0 0 2.2-3.5L14 9V3"/><circle cx="10" cy="16" r="1"/><circle cx="14" cy="14.5" r="1"/>',
    paw: '<circle cx="7" cy="9" r="1.8"/><circle cx="11" cy="5.8" r="1.8"/><circle cx="15.5" cy="6.5" r="1.8"/><circle cx="18.5" cy="10.5" r="1.8"/><path d="M12 12c-3 0-6 4-6 6.5 0 1.5 1.2 2.5 2.6 2.5 1.3 0 2.3-.8 3.4-.8s2.1.8 3.4.8c1.4 0 2.6-1 2.6-2.5C18 16 15 12 12 12z"/>',
    note: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
    wind: '<path d="M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7"/>',
    clover: '<path d="M12 12c-4-1-6-4-4-6s4 0 4 2c0-2 2-4 4-2s0 5-4 6zM12 12c1 4 4 6 6 4s0-4-2-4c2 0 4-2 2-4M12 12c-1 4-4 6-6 4s0-4 2-4M12 12v9"/>',
    grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/>',
    boot: '<path d="M8 3h5v8l5.2 1.9A2.6 2.6 0 0 1 20 15.4V18H5v-5.5L8 11z"/><path d="M5 21h15M13 14.5h2"/>',
    swords: '<path d="M4 4l12 12M4 4h4M4 4v4M13 19l6-6M17 17l3 3"/><path d="M20 4L8 16M20 4h-4M20 4v4M5 13l6 6M7 17l-3 3"/>',
    haste: '<circle cx="14.5" cy="12" r="7"/><path d="M14.5 8.2V12l2.6 1.6M2 8.5h4M3 12h3M2 15.5h4"/>',
    popout: '<path d="M14 4h6v6M20 4l-8 8"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    popin: '<path d="M20 4l-8 8M12 6.5V12h5.5"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  },

  isOpen: false,
  _el: null,
  _t: null,
  _selected: null,
  _preview: null,
  _result: null,
  _tiles: [],
  _filter: 'all',
  _timer: null,

  // ---------- Where it starts ----------

  // Each time a character's sheet opens: wire the tab button (the sheet's page is drawn afresh), and
  // open the window again if it was open.
  attach() {
    const btn = document.getElementById('btn-hotbar');
    if (btn && !btn._hbWired) {
      btn._hbWired = true;
      btn.addEventListener('click', () => this.toggle());
    }
    this._t = null;
    this._selected = this._preview = this._result = null;
    if (!this._globalWired) {
      this._globalWired = true;
      // Away from a sheet it hides, and it comes back with the sheet.
      window.addEventListener('hashchange', () => this._syncVisibility());
      // A new width fits a different number of slots in a row.
      window.addEventListener('resize', () => { if (this.isOpen) { this._place(); this.changed(); } });
    }
    if (this._prefs().open) this.open(); else this._markButton();
  },

  // The sheet closes (another character opens next, or the home page shows).
  detach() {
    if (this._el) this._el.hidden = true;
    this._t = null;
  },

  _onSheet() { return /^#sheet\//.test(window.location.hash) && !!CharStore.activeId; },

  _syncVisibility() {
    if (!this._el) return;
    this._el.hidden = !(this.isOpen && this._onSheet());
  },

  // In a window of its own, the tab brings that window forward.
  toggle() {
    if (this.isPopped()) { this._popup.focus(); return; }
    if (this.isOpen) this.close(); else this.open();
  },

  open() {
    this.isOpen = true;
    this._setPrefs({ open: true });
    if (!this._el) this._create();
    this._filter = this._prefs().filter || 'all';
    this._el.classList.toggle('is-collapsed', !!this._prefs().collapsed);
    // The first time ever, it opens with how a turn works.
    if (!this._prefs().seenHowto) { this._setPrefs({ seenHowto: true }); this._selected = 'howto'; }
    this._syncVisibility();
    this.render();
    this._place();
    this._markButton();
  },

  close() {
    this.isOpen = false;
    this._setPrefs({ open: false });
    // Its own window closes with it.
    if (this.isPopped()) this._putBack(true);
    if (this._el) this._el.hidden = true;
    this._markButton();
    document.getElementById('btn-hotbar')?.focus();
  },

  _markButton() {
    const btn = document.getElementById('btn-hotbar');
    if (btn) btn.setAttribute('aria-pressed', this.isOpen ? 'true' : 'false');
  },

  // Something the sheet keeps changed (a resource spent, a slot used, a weapon equipped).
  changed() {
    if (!this.isOpen || !this._el || this._el.hidden) return;
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.render(), 60);
  },

  // ---------- Preferences and the turn ----------

  _prefs() {
    try { return JSON.parse(localStorage.getItem(this.PREFS_KEY)) || {}; } catch { return {}; }
  },
  _setPrefs(patch) {
    try { localStorage.setItem(this.PREFS_KEY, JSON.stringify({ ...this._prefs(), ...patch })); } catch { /* kept for this visit only */ }
  },

  // `ambush`: a first-turn extra attack (Dread Ambusher) is '' (not taken), 'ready' (the Attack
  // action has it, as its last attack) or 'used'. `haste`: Haste's extra action is used, and
  // `hasteAttack` that it made a weapon attack. What lasts from turn to turn is in `lasting`: a
  // rage, Haste, and the lethargy after it (the last turn it covers).
  _freshTurn(turn = 1, keep = {}) {
    return { turn, actions: 1, actionsUsed: 0, bonus: false, reaction: false, attacksLeft: null, attackWeapons: [],
      moved: 0, dashes: 0, castBonus: false, castLeveled: false, flags: [], once: [], lasting: keep, ambush: '',
      haste: false, hasteAttack: false };
  },
  // Nothing done yet on the first turn of a fight.
  _isFresh(t) {
    return t.turn === 1 && !t.actionsUsed && !t.bonus && !t.reaction && !t.moved && !t.dashes && t.attacksLeft == null
      && !(t.flags || []).length && !(t.once || []).length && !t.lasting?.rage && !t.lasting?.haste && !t.lasting?.lethargy
      && !t.haste && t.actions === 1;
  },

  _turn() {
    const id = CharStore.activeId;
    if (this._t && this._t._id === id) return this._t;
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(this.TURN_PREFIX + id)); } catch { saved = null; }
    this._t = { ...this._freshTurn(), ...(saved || {}), _id: id };
    return this._t;
  },
  _saveTurn() {
    try { sessionStorage.setItem(this.TURN_PREFIX + CharStore.activeId, JSON.stringify(this._t)); } catch { /* kept for this visit only */ }
  },

  // A new turn: the action, bonus action, reaction and movement come back. A rage lasts, and Haste;
  // the lethargy after Haste lasts until after the turn it covers.
  newTurn() {
    const t = this._turn();
    const keep = { ...(t.lasting || {}) };
    if (keep.lethargy && t.turn + 1 > keep.lethargy) delete keep.lethargy;
    this._t = { ...this._freshTurn(t.turn + 1, keep), _id: t._id };
    this._saveTurn();
    this._result = null;
    // Last turn's card goes with it.
    if (this._selected !== 'howto') this._selected = null;
    this._preview = null;
    this.render();
  },

  // A new fight: back to turn 1 with everything fresh, and a rage over. Turn 1 is the first turn of
  // the fight, which some features care about (Dread Ambusher, Assassinate). Undo puts it back.
  newFight(note = '') {
    const t = this._turn();
    const res = this._result?.key === 'fight' ? this._result : null;
    // Already fresh (initiative rolled from this pane, say): keep the Undo there is.
    if (this._isFresh(t)) {
      this._result = { key: 'fight', note, undo: res?.undo || null };
    } else {
      const before = JSON.stringify(t);
      // Haste is over too (the sheet's AC goes back).
      const hadHaste = !!t.lasting?.haste;
      this._t = { ...this._freshTurn(1, {}), _id: t._id };
      this._saveTurn();
      if (hadHaste) this._hasteSheet();
      this._result = { key: 'fight', note, undo: () => { this._t = JSON.parse(before); this._saveTurn(); if (hadHaste) this._hasteSheet(); } };
    }
    this._selected = 'fight';
    this._preview = null;
    this.render();
  },

  // Initiative rolled on the sheet: a fight is starting.
  initiativeRolled() {
    if (!CharStore.activeId) return;
    this.newFight('You rolled initiative, so a new fight starts: this is turn 1.');
  },

  // ---------- Haste ----------

  // Haste on you (your own spell or an ally's): +2 AC, advantage on Dexterity saves, double speed,
  // and one more action each turn that can only Attack (one weapon attack), Dash, Disengage, Hide or
  // Use an Object. When it ends, a wave of lethargy: no moving or actions until after your next turn.
  // The sheet asks `hasted()` for its AC and Dexterity save.
  HASTE_BASICS: ['dash', 'disengage', 'hide', 'object'],
  HASTE_COLOR: '#5fd3e0',

  hasted() {
    if (!CharStore.activeId) return false;
    try { return !!this._turn().lasting?.haste; } catch { return false; }
  },
  // Haste's action is still there this turn.
  _hasteLeft(t = this._turn()) { return !!t.lasting?.haste && !t.haste && !this._lethargic(t); },
  _lethargic(t = this._turn()) { return !!t.lasting?.lethargy && t.turn <= t.lasting.lethargy; },

  // Haste starts (it's cast on you) or ends (lethargy follows). Undo puts it back.
  _setHaste(on) {
    const t = this._turn();
    const before = JSON.stringify(t);
    const lasting = { ...(t.lasting || {}) };
    if (on) { lasting.haste = true; delete lasting.lethargy; }
    else { delete lasting.haste; lasting.lethargy = t.turn + 1; }
    t.lasting = lasting;
    this._saveTurn();
    this._hasteSheet();
    this._selected = 'haste';
    this._preview = null;
    this._result = { key: 'haste',
      note: on ? 'You\'re hasted: the sheet adds the +2 AC and the advantage on Dexterity saves, your speed is doubled, and the Haste mark is your extra action each turn.'
        : 'Haste ended. A wave of lethargy: you can\'t move or take actions until after your next turn.',
      undo: () => { this._t = JSON.parse(before); this._saveTurn(); this._hasteSheet(); } };
    this.render();
  },

  // The sheet's AC and its Dexterity save follow Haste.
  _hasteSheet() {
    try { Sheet.recalcAll(); } catch (err) { console.error('Hotbar: Haste on the sheet', err); }
  },

  _hasteInfoHtml(res, pinned) {
    const t = this._turn();
    const on = !!t.lasting?.haste;
    return `${this._cardHead({ icon: this._icon('haste'), color: this.HASTE_COLOR, name: 'Haste', cost: on ? 'You\'re hasted' : this._lethargic(t) ? 'Lethargic: Haste wore off' : 'Not hasted', pinned })}
      <div class="hb-info-scroll">
        ${res?.note ? `<p class="hb-result-note">${this._esc(res.note)}</p>` : ''}
        ${res?.undo ? '<div class="hb-info-go"><button type="button" class="hb-btn is-quiet" data-hb-act="-1">Undo</button></div>' : ''}
        <div class="hb-info-body">
          <p>While Haste lasts (the caster's concentration, up to a minute): <b>+2 AC</b>, <b>advantage on Dexterity saves</b>, and <b>double speed</b>.</p>
          <p><span class="hb-mark is-haste"></span> And <b>one more action</b> on each of your turns, which can only Attack (one weapon attack), Dash, Disengage, Hide or Use an Object. The hotbar uses it for those when it can, keeping your own action for anything; with Extra Attack, your own Attack action goes first, as it makes more attacks.</p>
          <p class="hb-text-faint">When Haste ends you can't move or take actions (reactions included) until after your next turn. Press the Haste button again when it ends.</p>
        </div>
      </div>`;
  },

  // ---------- The window ----------

  _create() {
    const el = document.createElement('section');
    el.id = 'hotbar';
    el.className = 'hotbar';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Combat hotbar');
    el.hidden = true;
    // The top strip (drag it), the portrait, the turn's resources, the slots with their tabs, the
    // round New turn button, and the card that a slot shows over the bar.
    el.innerHTML = `
      <header class="hb-head">
        <span class="hb-grip" aria-hidden="true" title="Drag the top strip to move the hotbar. Double-click it to put it back at the bottom.">⠿</span>
        <span class="hb-title">Hotbar</span>
        <span class="hb-turn-no" aria-live="polite"></span>
        <span class="hb-head-hp"></span>
        <div class="hb-status hb-alerts" aria-live="polite"></div>
        <div class="hb-win">
          <button type="button" class="hb-icon-btn hb-pop"></button>
          <button type="button" class="hb-icon-btn hb-howto" title="How a turn works" aria-label="How a turn works">?</button>
          <button type="button" class="hb-icon-btn hb-min" title="Make it smaller" aria-label="Make the hotbar smaller">–</button>
          <button type="button" class="hb-icon-btn hb-x" title="Close" aria-label="Close the hotbar">✕</button>
        </div>
      </header>
      <div class="hb-port"></div>
      <div class="hb-econ"></div>
      <div class="hb-body">
        <div class="hb-filters" role="toolbar" aria-label="Show"></div>
        <div class="hb-groups"></div>
      </div>
      <div class="hb-turn">
        <button type="button" class="hb-newturn" title="Start your next turn: your action, bonus action, reaction and movement come back">${this._icon('ready')}<span>New <br>turn</span></button>
        <button type="button" class="hb-btn hb-newfight" title="Start a new fight: back to turn 1, the first turn of the fight, with everything fresh. Rolling initiative on the sheet does this too.">New fight</button>
        <button type="button" class="hb-btn hb-hastebtn" aria-pressed="false">${this._icon('haste')}<span>Haste</span></button>
      </div>
      <aside class="hb-info" aria-live="polite" hidden></aside>`;
    document.body.appendChild(el);
    this._el = el;
    this._wire(el);
    // When the bar changes size (a phone's bar settling above the tabs, more rows), the card moves with it.
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => { if (!el.querySelector('.hb-info').hidden) this._placeInfo(this._preview || this._selected); }).observe(el);
    }
  },

  _wire(el) {
    el.addEventListener('click', e => {
      const tile = e.target.closest('.hb-tile');
      if (tile) {
        if (this._touchPick === tile.dataset.key) { this._touchPick = null; return; }
        this._use(tile.dataset.key);
        return;
      }
      const act = e.target.closest('[data-hb-act]');
      if (act) { this._runAct(parseInt(act.dataset.hbAct)); return; }
      const go = e.target.closest('[data-hb-go]');
      if (go) { this._use(go.dataset.hbGo); return; }
      const econ = e.target.closest('[data-econ]');
      if (econ) { this._toggleEcon(econ.dataset.econ); return; }
      const move = e.target.closest('[data-move]');
      if (move) { this._move(parseInt(move.dataset.move)); return; }
      const flag = e.target.closest('[data-flag-x]');
      if (flag) { this._clearFlag(flag.dataset.flagX); return; }
      const filter = e.target.closest('[data-filter]');
      if (filter) { this._filter = filter.dataset.filter; this._setPrefs({ filter: this._filter }); this.render(); return; }
      if (e.target.closest('.hb-newfight')) { this.newFight(); return; }
      if (e.target.closest('.hb-hastebtn')) { this._setHaste(!this.hasted()); return; }
      if (e.target.closest('.hb-newturn')) { this.newTurn(); return; }
      if (e.target.closest('[data-hb-init]')) { document.getElementById('initiative')?.click(); return; }
      if (e.target.closest('[data-hb-close]')) { this._select(null); return; }
      if (e.target.closest('.hb-howto')) { this._select(this._selected === 'howto' ? null : 'howto'); return; }
      if (e.target.closest('.hb-pop')) { if (this.isPopped()) this._putBack(true); else this.popOut(); return; }
      if (e.target.closest('.hb-min')) {
        const collapsed = !el.classList.contains('is-collapsed');
        el.classList.toggle('is-collapsed', collapsed);
        this._setPrefs({ collapsed });
        // A slot's card goes with the slots.
        this._preview = null;
        if (collapsed && this._selected && !this.CARDS.includes(this._selected)) this._selected = null;
        this._place();
        this.render();
        return;
      }
      if (e.target.closest('.hb-x')) this.close();
    });
    // A finger has no hover: its first tap on a tile shows what it does, a second one uses it.
    el.addEventListener('pointerdown', e => {
      const tile = e.target.closest('.hb-tile');
      if (!tile || e.pointerType !== 'touch' || this._selected === tile.dataset.key) return;
      this._touchPick = tile.dataset.key;
      this._select(tile.dataset.key);
    });
    // Pointing at a slot (or a status) shows its card over the bar; the card stays while the pointer
    // goes up into it, and the one picked comes back when the pointer leaves.
    el.addEventListener('mouseover', e => {
      if (e.target.closest('.hb-info')) { this._holdHover(); return; }
      this._hover(e.target.closest('.hb-tile, .hb-chip[data-key]')?.dataset.key || null);
    });
    el.addEventListener('mouseleave', () => this._hover(null));
    el.addEventListener('focusin', e => {
      const key = e.target.closest('.hb-tile, .hb-chip[data-key]')?.dataset.key;
      if (!key) return;
      clearTimeout(this._hoverT);
      this._hoverTo = key;
      if (key !== this._preview) { this._preview = key; this._renderInfo(); }
    });
    el.addEventListener('focusout', e => { if (!el.contains(e.relatedTarget)) this._hover(null); });
    // With more slots than fit, the wheel scrolls them sideways.
    const groups = el.querySelector('.hb-groups');
    groups.addEventListener('wheel', e => {
      if (el.classList.contains('is-docked') || groups.scrollWidth <= groups.clientWidth + 1 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      groups.scrollLeft += e.deltaY;
      e.preventDefault();
    }, { passive: false });
    el.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || e.target.closest('input')) return;
      e.stopPropagation();
      // Escape puts a card away first, then the hotbar (not a window of its own: that has its ✕).
      if (this._selected) this._select(null); else if (!this.isPopped()) this.close();
    });
    this._wireDrag(el);
  },

  // The pointer is over a slot (`key`), or over nothing that has a card (null). Going from one card
  // to another waits a moment, so the pointer can cross a slot on its way up to the card shown.
  _hover(key) {
    if (this._hoverTo === key) return;
    clearTimeout(this._hoverT);
    this._hoverTo = key;
    if (key === this._preview) return;
    const go = () => { this._preview = key; this._renderInfo(); };
    if (key && !this._preview && !this._selected) go();
    else this._hoverT = setTimeout(go, key ? 90 : 220);
  },
  _holdHover() {
    clearTimeout(this._hoverT);
    this._hoverTo = this._preview;
  },

  // Dragged by its top strip; it stays inside the window, and goes back there after a resize.
  // A double-click puts it back at the bottom, in the middle.
  _wireDrag(el) {
    const bar = el.querySelector('.hb-head');
    let start = null;
    // In its own window it stays along the bottom.
    const fixed = () => el.classList.contains('is-docked') || el.classList.contains('is-popped');
    bar.addEventListener('dblclick', e => {
      if (e.target.closest('button') || fixed()) return;
      this._setPrefs({ left: null, top: null });
      this._place();
      this._renderInfo();
    });
    bar.addEventListener('pointerdown', e => {
      if (e.target.closest('button') || fixed() || e.button !== 0) return;
      const r = el.getBoundingClientRect();
      start = { x: e.clientX, y: e.clientY, left: r.left, top: r.top, moved: false };
      bar.setPointerCapture(e.pointerId);
    });
    bar.addEventListener('pointermove', e => {
      if (!start) return;
      // A click (or a double-click) on the strip isn't a drag.
      if (!start.moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4) return;
      start.moved = true;
      el.classList.add('is-dragging');
      this._moveTo(start.left + e.clientX - start.x, start.top + e.clientY - start.y);
    });
    const end = () => {
      if (!start) return;
      const moved = start.moved;
      start = null;
      el.classList.remove('is-dragging');
      if (!moved) return;
      const r = el.getBoundingClientRect();
      this._setPrefs({ left: Math.round(r.left), top: Math.round(r.top) });
      this._renderInfo();
    };
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
  },

  _moveTo(left, top) {
    const el = this._el;
    const w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = `${Math.max(4, Math.min(window.innerWidth - w - 4, left))}px`;
    el.style.top = `${Math.max(4, Math.min(window.innerHeight - Math.min(h, 48) - 4, top))}px`;
    el.style.bottom = 'auto';
    el.style.transform = 'none';
  },

  // A phone docks it along the bottom, above the tabs (which sit there on a phone). Otherwise it
  // goes where it was left, or bottom centre.
  // In a window of its own, it sits along that window's bottom.
  _place() {
    const el = this._el;
    if (!el || el.hidden) return;
    const docked = this._win().matchMedia('(max-width: 700px)').matches;
    el.classList.toggle('is-docked', docked);
    const p = this._prefs();
    if (this.isPopped()) el.style.cssText = '';
    else if (docked) {
      el.style.cssText = '';
      const tabs = document.getElementById('sheet-tabs');
      if (tabs && getComputedStyle(tabs).position === 'fixed') el.style.bottom = `${tabs.offsetHeight}px`;
    } else if (p.left != null && p.top != null) this._moveTo(p.left, p.top);
    else { el.style.left = ''; el.style.top = ''; el.style.bottom = ''; el.style.transform = ''; }
    // The card goes with the bar.
    if (!el.querySelector('.hb-info').hidden) this._placeInfo(this._preview || this._selected);
  },

  // ---------- A window of its own ----------

  // Popped out, the bar itself moves into a window of its own, for a second screen. The sheet's
  // window still rolls the dice and asks its questions (a spell's slot, which weapon to take up):
  // the bar's window shows each roll, and says when the sheet is asking something. Closing that
  // window puts the bar back. A reload of the sheet doesn't open it again: a browser opens a
  // window only on a click.
  // The room around the bar in its own window (its frame's rings and gilded corners).
  POP_MARGIN: 6,
  ASKING: '.choice-overlay,.levelup-backdrop, .rest-modal-backdrop, .dmg-modal-backdrop, .feat-opts-overlay, .condition-roll-popup-backdrop, .mc-picker-backdrop',
  _popup: null,

  isPopped() { return !!this._popup && !this._popup.closed; },
  // The window and page the bar is in now.
  _win() { return this._el?.ownerDocument?.defaultView || window; },
  _doc() { return this._el?.ownerDocument || document; },

  popOut() {
    const el = this._el;
    if (!el) return;
    if (this.isPopped()) { this._popup.focus(); return; }
    // The window starts the bar's size, where the bar was (with room for its frame).
    const r = el.getBoundingClientRect();
    const M = this.POP_MARGIN;
    const w = Math.min(Math.round(r.width) + 2 * M, screen.availWidth || 4000);
    const h = Math.min(Math.round(r.height) + 2 * M, screen.availHeight || 4000);
    // The sheet window's frame and toolbars (guessed, when zoom makes the numbers odd).
    const side = (window.outerWidth - window.innerWidth) / 2, top = window.outerHeight - window.innerHeight;
    const x = Math.round(window.screenX + (side >= 0 && side < 20 ? side : 0) + r.left - M);
    const y = Math.round(window.screenY + (top >= 0 && top < 250 ? top : 80) + r.top - M);
    let pop = null;
    try {
      pop = window.open('', 'dnd14-hotbar', `popup,width=${w},height=${h},left=${x},top=${y}`);
      if (pop) this._writePopup(pop);
    } catch (err) {
      console.error('Hotbar: its own window', err);
      try { pop?.close(); } catch { /* never opened */ }
      pop = null;
    }
    if (!pop) { Sheet._toastMsg?.('The browser didn\'t open the hotbar\'s window. Allow pop-ups for this page, then try again.', true); return; }
    this._popup = pop;
    this._syncRoot();
    el.classList.add('is-popped');
    el.style.cssText = '';
    pop.document.body.appendChild(el);
    // Its title bar goes above where the bar was, so the bar stays where it was on the screen.
    try {
      const chrome = pop.outerHeight - pop.innerHeight;
      if (chrome > 0 && chrome < 200) pop.moveTo(x - Math.round((pop.outerWidth - pop.innerWidth) / 2), y - chrome);
    } catch { /* the browser decides where it goes */ }
    // That window's size, and the bar's in it. When the bar gets taller or shorter (made smaller,
    // more rows of slots), the window follows it.
    pop.addEventListener('resize', () => { this._place(); this.changed(); });
    if (pop.ResizeObserver) {
      this._popRO = new pop.ResizeObserver(() => {
        this._fitPopup();
        if (!el.querySelector('.hb-info').hidden) this._placeInfo(this._preview || this._selected);
      });
      this._popRO.observe(el);
    }
    // Closing it (or reloading it) puts the bar back in the sheet's window.
    pop.addEventListener('pagehide', () => this._putBack(true));
    pop.document.querySelector('.hb-popout-ask button').addEventListener('click', () => window.focus());
    // The look follows the sheet's (theme, Arcane or Classic, text size), and so do the rolls.
    this._rootObs = new MutationObserver(() => this._syncRoot());
    this._rootObs.observe(document.documentElement, { attributes: true });
    this._toastObs = new MutationObserver(list => {
      if (list.some(m => [...m.addedNodes, ...m.removedNodes].some(n => n.classList?.contains('roll-toast')))) this._mirrorToast();
    });
    this._toastObs.observe(document.body, { childList: true });
    this._popTimer = setInterval(() => { if (!this.isPopped()) this._putBack(); else this._checkAsking(); }, 400);
    if (!this._unloadWired) {
      this._unloadWired = true;
      window.addEventListener('pagehide', () => { try { this._popup?.close(); } catch { /* already gone */ } });
    }
    this._markButton();
    this._syncVisibility();
    this._place();
    this.render();
    pop.focus();
  },

  // The window's height follows the bar's (not on a narrow window, where the bar stacks to fit it).
  _fitPopup() {
    const pop = this._popup, el = this._el;
    if (!this.isPopped() || !el || el.hidden || el.classList.contains('is-docked')) return;
    const diff = Math.ceil(el.getBoundingClientRect().height) + 2 * this.POP_MARGIN - pop.innerHeight;
    if (Math.abs(diff) > 2) { try { pop.resizeBy(0, diff); } catch { /* the browser keeps its size */ } }
  },

  // A page that uses the sheet's style sheets, with a note for when no sheet is open, and one for
  // when the sheet's window is asking something.
  _writePopup(pop) {
    const doc = pop.document;
    const sheets = [...document.querySelectorAll('link[rel="stylesheet"], style')].map(n => n.outerHTML).join('');
    doc.open();
    doc.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><base href="${this._esc(location.href.split('#')[0])}"><title>Hotbar</title>${sheets}</head>
      <body class="hb-popout">
        <p class="hb-popout-empty">Open a character's sheet in the sheet's window, and its hotbar shows here.</p>
        <div class="hb-popout-ask" role="alert" hidden><span>The sheet's window is asking you something. Answer it there.</span><button type="button" class="hb-btn is-primary">Go to the sheet</button></div>
      </body></html>`);
    doc.close();
  },

  // Back in the sheet's window, where it was. `closeWin`: close the bar's window too.
  _putBack(closeWin = false) {
    const pop = this._popup;
    if (!pop) return;
    this._popup = null;
    clearInterval(this._popTimer);
    [this._rootObs, this._toastObs, this._popRO].forEach(o => o?.disconnect());
    this._rootObs = this._toastObs = this._popRO = null;
    const el = this._el;
    if (el) {
      el.classList.remove('is-popped');
      document.body.appendChild(el);
    }
    if (closeWin) { try { pop.close(); } catch { /* already gone */ } }
    this._markButton();
    if (el && this.isOpen) { this._syncVisibility(); this._place(); this.render(); }
  },

  _syncRoot() {
    const to = this._popup?.document?.documentElement;
    if (!to) return;
    const from = document.documentElement;
    [...to.attributes].forEach(a => { if (!from.hasAttribute(a.name)) to.removeAttribute(a.name); });
    [...from.attributes].forEach(a => { if (to.getAttribute(a.name) !== a.value) to.setAttribute(a.name, a.value); });
  },

  // The roll the sheet's window shows, shown in the bar's window too.
  _mirrorToast() {
    const doc = this._popup?.document;
    if (!doc) return;
    doc.querySelectorAll('body > .roll-toast').forEach(t => t.remove());
    const src = [...document.querySelectorAll('body > .roll-toast')].pop();
    if (!src) return;
    const copy = doc.importNode(src, true);
    copy.classList.remove('show');
    // A roll to make by hand goes away on a click, in both windows.
    copy.addEventListener('click', () => { if (src.classList.contains('is-manual')) src.remove(); copy.remove(); });
    doc.body.appendChild(copy);
    setTimeout(() => copy.classList.add('show'), 20);
  },

  _checkAsking() {
    const note = this._popup?.document?.querySelector('.hb-popout-ask');
    if (!note) return;
    const asking = [...document.querySelectorAll(this.ASKING)].some(n => !n.hidden && n.getClientRects().length > 0);
    if (note.hidden === asking) note.hidden = !asking;
  },

  // ---------- Drawing ----------

  render() {
    if (!this._el || !this.isOpen || !CharStore.activeId) return;
    const el = this._el;
    const groupsEl = el.querySelector('.hb-groups');
    const scroll = { left: groupsEl.scrollLeft, top: groupsEl.scrollTop };
    const focusKey = this._doc().activeElement?.closest?.('.hb-tile')?.dataset.key;
    let tiles = [];
    try { tiles = this._buildTiles(); } catch (err) { console.error('Hotbar: could not list the tiles', err); }
    this._tiles = tiles;
    const t = this._turn();
    this._L = this._limits();
    const turnNo = el.querySelector('.hb-turn-no');
    turnNo.textContent = t.turn === 1 ? 'Turn 1 · first' : `Turn ${t.turn}`;
    turnNo.title = t.turn === 1 ? 'Your first turn of the fight. Some features only work now.' : `Turn ${t.turn} of the fight`;
    turnNo.classList.toggle('is-first', t.turn === 1);
    el.querySelector('.hb-econ').innerHTML = this._econHtml(t, tiles);
    el.querySelector('.hb-alerts').innerHTML = this._alertsHtml(t);
    this._renderPortrait();
    el.querySelector('.hb-filters').innerHTML = this.FILTERS.map(([k, label, icon]) => {
      const n = k === 'all' ? tiles.length : tiles.filter(x => x.kind === k).length;
      const on = this._filter === k;
      return `<button type="button" class="hb-filter${on ? ' is-on' : ''}" data-filter="${k}" aria-pressed="${on}" title="${label} (${n})" aria-label="${label}, ${n}">${this._icon(icon)}<span class="hb-filter-n" aria-hidden="true">${n}</span></button>`;
    }).join('');
    groupsEl.innerHTML = this._groupsHtml(tiles);
    groupsEl.scrollLeft = scroll.left;
    groupsEl.scrollTop = scroll.top;
    if (focusKey) groupsEl.querySelector(`.hb-tile[data-key="${CSS.escape(focusKey)}"]`)?.focus();
    // The round button calls for the next turn once the action (and any bonus action there is) is used.
    const actionDone = t.actionsUsed >= t.actions && !(t.attacksLeft > 0) && !this._hasteLeft(t);
    el.querySelector('.hb-newturn').classList.toggle('is-done', actionDone && (t.bonus || !tiles.some(x => x.cost === 'bonus')));
    el.querySelector('.hb-howto').classList.toggle('is-on', this._selected === 'howto');
    const popped = this.isPopped();
    const popBtn = el.querySelector('.hb-pop');
    if (popBtn.dataset.popped !== String(popped)) {
      popBtn.dataset.popped = String(popped);
      popBtn.innerHTML = this._icon(popped ? 'popin' : 'popout');
      popBtn.title = popped ? 'Put the hotbar back in the sheet\'s window' : 'Open the hotbar in a window of its own, for a second screen';
      popBtn.setAttribute('aria-label', popBtn.title);
    }
    if (popped) {
      const name = String(CharStore.lv('charName', '') || '').trim();
      this._popup.document.title = name ? `${name} · Hotbar` : 'Hotbar';
    }
    const hasteBtn = el.querySelector('.hb-hastebtn');
    const hasted = !!t.lasting?.haste;
    hasteBtn.classList.toggle('is-on', hasted);
    hasteBtn.classList.toggle('is-lethargic', this._lethargic(t));
    hasteBtn.setAttribute('aria-pressed', hasted ? 'true' : 'false');
    hasteBtn.title = hasted ? 'You\'re hasted. Click when Haste ends: lethargy follows (Undo puts it back).'
      : 'Haste cast on you? Click to mark it: one more action each turn, double speed, +2 AC and advantage on Dexterity saves.';
    if (this._selected && !this.CARDS.includes(this._selected) && !tiles.some(x => x.key === this._selected)) this._selected = null;
    this._renderInfo();
  },

  // The portrait (the sheet's picture, or the name's first letter), the armor class and the hit
  // points. The picture is only put in again when it changes.
  _renderPortrait() {
    const el = this._el;
    const name = String(CharStore.lv('charName', '') || '').trim();
    const pic = CharStore.lv('portraitData', '') || '';
    // As the sheet shows it: the field, or its placeholder while nothing is entered.
    const acEl = document.getElementById('armorClass');
    const ac = acEl?.value || acEl?.placeholder || '';
    const face = `<div class="hb-face">${pic ? `<img src="${this._esc(pic)}" alt="">` : `<span class="hb-face-initial">${this._esc((name[0] || '?').toUpperCase())}</span>`}${ac ? `<span class="hb-ac" title="Armor Class ${this._esc(ac)}"><span>${this._esc(ac)}</span></span>` : ''}</div>
      <div class="hb-name" title="${this._esc(name)}">${this._esc(name || 'Unnamed')}</div><div class="hb-port-hp"></div>`;
    const port = el.querySelector('.hb-port');
    if (this._faceHtml !== face) { port.innerHTML = face; this._faceHtml = face; }
    const hp = this._hpHtml();
    port.querySelector('.hb-port-hp').innerHTML = hp;
    el.querySelector('.hb-head-hp').innerHTML = `${hp}${ac ? `<span class="hb-ac-text">AC ${this._esc(ac)}</span>` : ''}`;
  },

  _hpHtml() {
    const cur = Math.max(0, parseInt(CharStore.lv('hpCurrent', 0)) || 0);
    let max = 0;
    try { max = Sheet.hpMaxNow(); } catch { max = parseInt(CharStore.lv('hpMax', 0)) || 0; }
    const temp = Math.max(0, parseInt(CharStore.lv('hpTemp', 0)) || 0);
    const scale = Math.max(1, max + temp, cur + temp);
    const pct = n => `${Math.round((n / scale) * 1000) / 10}%`;
    const low = max > 0 && cur / max <= 0.25;
    const tip = `Hit points: ${cur} of ${max}${temp ? `, and ${temp} temporary` : ''}`;
    return `<div class="hb-hp" title="${tip}" role="img" aria-label="${tip}">
      <span class="hb-hp-fill${low ? ' is-low' : ''}" style="width:${pct(cur)}"></span>
      ${temp ? `<span class="hb-hp-temp" style="left:${pct(cur)};width:${pct(temp)};right:auto"></span>` : ''}
      <span class="hb-hp-text">${cur} / ${max}${temp ? ` +${temp}` : ''}</span></div>`;
  },

  _esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  _icon(name) {
    const inner = this.ICONS[name] || this.ICONS.star;
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  },
  _ordinal(n) { return typeof SpellPopup !== 'undefined' ? SpellPopup.ORDINALS[n] : `${n}`; },
  _plural(n, word) { return `${n} ${word}${n === 1 ? '' : 's'}`; },

  // The turn: a mark for each action, bonus action and reaction (dim once used), the movement left,
  // the attacks left in an Attack action, then the spell slots and the pools several slots share.
  _econHtml(t, tiles = []) {
    const marks = (kind, total, used) => Array.from({ length: total }, (_, i) =>
      `<span class="hb-mark is-${kind}${i < total - used ? '' : ' is-used'}"></span>`).join('');
    const token = (kind, label, total, used, tip) => `
      <button type="button" class="hb-token${used >= total ? ' is-spent' : ''}" data-econ="${kind}" title="${this._esc(tip)}">
        <span class="hb-marks">${marks(kind, total, used)}</span><span class="hb-token-label">${label}</span>
      </button>`;
    const speed = this._speed();
    const total = speed * (1 + t.dashes);
    const left = Math.max(0, total - t.moved);
    const pct = total ? Math.round((left / total) * 100) : 0;
    // Before attacking: how many attacks the Attack action makes (when more than one).
    const count = t.attacksLeft == null && t.actionsUsed < t.actions ? this._attackCount() : null;
    const attacks = t.attacksLeft != null && t.attacksLeft > 0
      ? `<span class="hb-attacks" title="You took the Attack action. Each weapon attack, grapple or shove uses one of these.">${this._icon('sword')}${this._plural(t.attacksLeft, 'attack')} left</span>`
      : count && count.n > 1 ? `<span class="hb-attacks is-hint${count.amb ? ' is-first' : ''}" title="${this._esc(count.why)}">${this._icon('sword')}Attack action: ${count.n} attacks</span>` : '';
    const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];
    const pools = [];
    for (let lvl = 1; lvl <= 9; lvl++) {
      const max = CharStore.lv(`slotMax_${lvl}`, 0);
      if (!max) continue;
      const leftN = Sheet._slotsLeft(lvl);
      pools.push(`<span class="hb-slot${leftN ? '' : ' is-empty'}" title="${leftN} of ${max} ${this._ordinal(lvl)}-level spell slots left"><b>${ROMAN[lvl]}</b>${Array.from({ length: max }, (_, i) => `<i class="${i < leftN ? 'is-full' : ''}"></i>`).join('')}</span>`);
    }
    this._poolsFor(tiles).forEach(r => {
      const leftN = this._resLeft(r);
      const color = this.POOL_COLORS[r.name.toLowerCase()] || '';
      const marks = r.max <= 8
        ? Array.from({ length: r.max }, (_, i) => `<i class="${i < leftN ? 'is-full' : ''}"></i>`).join('')
        : `<span class="hb-pool-n">${leftN}<small>/${r.max}</small></span>`;
      pools.push(`<span class="hb-pool" title="${this._esc(`${leftN} of ${r.max} ${r.label || r.name} left. They come back on a ${this._restWord(r)}.`)}"${color ? ` style="--hb-pool:${color}"` : ''}><span class="hb-pool-name">${this._esc(r.label || r.name)}</span>${marks}</span>`);
    });
    return `
      <div class="hb-tokens">
        ${token('action', 'Action', t.actions, t.actionsUsed, 'Your action. Click to mark it used, or to get it back.')}
        ${token('bonus', 'Bonus', 1, t.bonus ? 1 : 0, 'Your bonus action. Click to mark it used, or to get it back.')}
        ${token('reaction', 'Reaction', 1, t.reaction ? 1 : 0, 'Your reaction: it comes back at the start of your turn. Click to mark it used, or to get it back.')}
        ${t.lasting?.haste ? token('haste', 'Haste', 1, t.haste ? 1 : 0, 'Haste\'s extra action: one weapon attack, Dash, Disengage, Hide or Use an Object. Click to mark it used, or to get it back.') : ''}
      </div>
      <span class="hb-sep" aria-hidden="true"></span>
      <div class="hb-move" title="Movement: you can split it up, before and after your action. Dash adds your speed again.">
        <span class="hb-move-icon" aria-hidden="true">${this._icon('boot')}</span>
        <span class="hb-move-bar"><span class="hb-move-fill" style="width:${pct}%"></span></span>
        <span class="hb-move-num"><b>${left}</b> / ${total} ft</span>
        <button type="button" class="hb-move-btn" data-move="5" aria-label="Move 5 feet" title="Move 5 feet"${left <= 0 ? ' disabled' : ''}>−5</button>
        <button type="button" class="hb-move-btn" data-move="-5" aria-label="Give back 5 feet" title="Give back 5 feet"${t.moved <= 0 ? ' disabled' : ''}>+5</button>
      </div>
      ${attacks}
      ${pools.length ? `<div class="hb-pools hb-slots" aria-label="Spell slots and uses">${pools.join('')}</div>` : ''}`;
  },

  // The limited resources that more than one slot spends (ki, superiority dice, Channel Divinity),
  // or that are a big pool (Lay on Hands). A resource only one slot uses shows on that slot.
  _poolsFor(tiles) {
    const uses = {};
    tiles.forEach(x => { if (x.resName) uses[x.resName] = (uses[x.resName] || 0) + 1; });
    return Object.entries(uses).map(([name, n]) => ({ r: this._resource(name), n }))
      .filter(({ r, n }) => r && r.max > 0 && (n > 1 || r.max > 9)).map(({ r }) => r);
  },

  // Conditions that change what you can do, and what's going on (Dodge, a rage, concentration).
  _alertsHtml(t) {
    const L = this._L || this._limits();
    const flagWords = {
      dodge: ['Dodging', 'Attacks against you have disadvantage, and your Dexterity saves have advantage, until your next turn.'],
      disengage: ['Disengaged', 'Moving away doesn\'t provoke opportunity attacks this turn.'],
      help: ['Helping', 'An ally has advantage on their next check, or their next attack on a creature next to you.'],
      ready: ['Readied', 'Your readied action waits for its trigger. Taking it uses your reaction.'],
      hidden: ['Hiding', 'Until you\'re found, or you attack or cast a spell.'],
      reckless: ['Reckless', 'Advantage on your Strength melee attacks this turn; attacks against you have advantage until your next turn.'],
    };
    // Each chip has a card (pointing at it shows it); some can be ended with their ✕.
    const list = [];
    (t.flags || []).forEach(f => { if (flagWords[f]) list.push({ id: f, label: flagWords[f][0], text: flagWords[f][1], end: f }); });
    if (t.lasting?.haste) list.push({ id: 'haste', label: 'Hasted', cls: 'is-haste', end: 'haste', text: '+2 AC and advantage on Dexterity saves (the sheet adds both), double speed, and one more action each turn: one weapon attack, Dash, Disengage, Hide or Use an Object. When it ends, lethargy: you can\'t move or take actions until after your next turn.' });
    if (t.lasting?.rage) list.push({ id: 'rage', label: 'Raging', cls: 'is-rage', end: 'rage', text: 'Advantage on Strength checks and saves, extra melee damage, resistance to bludgeoning, piercing and slashing damage. You can\'t cast or concentrate on spells. It ends after a minute, or early if your turn ends without you attacking or taking damage.' });
    const conc = CharStore.lv('combat_concentrating', false) && CharStore.lv('combat_concSpell', '');
    if (conc) list.push({ id: 'conc', label: `Concentrating: ${conc}`, cls: 'is-conc', text: 'Casting another concentration spell ends it. Taking damage asks for a Constitution save.' });
    L.notes.forEach((n, i) => list.push({ id: `note${i}`, label: n.label, text: n.text, end: n.end, cls: n.bad ? 'is-bad' : n.good ? 'is-good' : 'is-note' }));
    this._chips = list.map(c => ({ ...c, key: `chip:${c.id}` }));
    return this._chips.map(c => `<span class="hb-chip ${c.cls || ''}${c.end ? ' has-x' : ''}" data-key="${this._esc(c.key)}" tabindex="0" aria-label="${this._esc(`${c.label}. ${c.text}`)}">${this._esc(c.label)}${c.end ? `<button type="button" class="hb-chip-x" data-flag-x="${c.end}" aria-label="End ${this._esc(c.label)}">✕</button>` : ''}</span>`).join('');
  },

  // A section of slots for each kind of action, side by side, each filled row by row, with empty
  // slots evening out its last row; more empty slots fill the bar after the last section.
  _groupsHtml(tiles) {
    const shown = this._filter === 'all' ? tiles : tiles.filter(x => x.kind === this._filter);
    const groups = this.GROUPS.map(g => ({ g, list: shown.filter(x => x.group === g.key) })).filter(x => x.list.length);
    if (!groups.length) return '<p class="hb-none">Nothing of that kind yet.</p>';
    const { rows, spare } = this._layout(groups);
    this._el.querySelector('.hb-groups').dataset.rows = rows;
    const empty = n => '<span class="hb-empty" aria-hidden="true"></span>'.repeat(Math.max(0, n));
    const html = groups.map(({ g, list }) => {
      const cols = Math.ceil(list.length / rows);
      return `
      <section class="hb-group" data-group="${g.key}" aria-label="${this._esc(g.label)}">
        <h3 class="hb-group-head" title="${this._esc(`${g.label}: ${g.rule}`)}"><span class="hb-mark is-${g.key}"></span><span>${g.short}</span></h3>
        <div class="hb-tiles" style="--hb-cols:${cols}">${list.map(x => this._tileHtml(x)).join('')}${empty(cols * rows - list.length)}</div>
      </section>`;
    }).join('');
    return html + (spare ? `<div class="hb-group is-filler" aria-hidden="true"><span class="hb-group-head">&nbsp;</span><div class="hb-tiles" style="--hb-cols:${spare}">${empty(spare * rows)}</div></div>` : '');
  },

  // How many rows of slots (two, or more when they wouldn't fit across), and how many columns of
  // empty slots are left over after the last section.
  _layout(groups) {
    const box = this._el.querySelector('.hb-groups');
    const win = this._win();
    const cs = win.getComputedStyle(this._el);
    const slot = parseFloat(cs.getPropertyValue('--hb-slot')) || 64;
    const gap = parseFloat(cs.getPropertyValue('--hb-gap')) || 4;
    const bs = win.getComputedStyle(box);
    const pad = parseFloat(bs.paddingLeft) + parseFloat(bs.paddingRight);
    const room = box.clientWidth - pad;
    // Between two sections: the row's gap and the divider's padding.
    const between = 20;
    const width = r => groups.reduce((w, { list }, i) => {
      const cols = Math.ceil(list.length / r);
      return w + cols * slot + (cols - 1) * gap + (i ? between : 0);
    }, 0);
    let rows = 2;
    while (rows < 4 && width(rows) > room) rows++;
    // The filler section is one more section: the same space before it.
    const spare = Math.floor((room - width(rows) - between + gap) / (slot + gap));
    return { rows, spare: room > 0 ? Math.max(0, spare) : 0 };
  },

  _tileHtml(x) {
    const st = this._tileState(x);
    const cls = ['hb-tile', `is-${x.kind}`];
    if (st.spent) cls.push('is-spent');
    if (st.empty) cls.push('is-empty');
    if (st.blocked) cls.push('is-blocked');
    if (st.active) cls.push('is-active');
    if (this._selected === x.key) cls.push('is-selected');
    if (x.kind === 'spell' && !x.corner) cls.push('is-cantrip');
    const style = x.color ? ` style="--hb-ic:${this._esc(x.color)}"` : '';
    const label = `${x.name}. ${this.COST_WORDS[x.cost] || ''}${x.badge ? `. ${x.badgeTip || x.badge}` : ''}${st.why ? `. ${st.why}` : ''}`;
    return `<button type="button" class="${cls.join(' ')}" data-key="${this._esc(x.key)}" data-cost="${x.cost}"${style} aria-label="${this._esc(label)}">
      <span class="hb-tile-icon">${this._tileIcon(x)}</span>
      ${x.corner ? `<span class="hb-tile-corner">${this._esc(x.corner)}</span>` : ''}
      ${x.badge ? `<span class="hb-tile-badge">${this._esc(x.badge)}</span>` : ''}
      ${x.conc ? '<span class="hb-tile-conc" title="Concentration">C</span>' : ''}
      <span class="hb-tile-name">${this._esc(x.short || x.name)}</span>
    </button>`;
  },

  // A weapon wears the mark its row has in the attacks table (the Arcane look draws those).
  _tileIcon(x) {
    return x.mask
      ? `<span class="hb-tile-mask" style="-webkit-mask-image:${this._esc(x.mask)};mask-image:${this._esc(x.mask)}"></span>`
      : this._icon(x.icon);
  },

  // What stops a tile now, or dims it: its cost is used, it has nothing left, or a rule is in the way.
  _tileState(x) {
    const t = this._turn();
    const L = this._L || this._limits();
    const out = { spent: false, empty: false, blocked: false, active: false, why: '' };
    if (x.active?.()) out.active = true;
    const left = x.left?.();
    if (left === 0) { out.empty = true; out.why = x.emptyWhy || 'None left.'; }
    const block = x.blocked?.();
    if (block) { out.blocked = true; out.why = block; }
    if (L.noActions && x.cost !== 'free') { out.blocked = true; out.why = L.noActionsWhy; }
    if (!out.why) {
      const spent = this._costSpent(x.cost, t, x);
      if (spent) { out.spent = true; out.why = spent; }
      else if (x.onceUsed?.()) { out.spent = true; out.why = 'Used this turn.'; }
    }
    return out;
  },

  // `x`: the tile; Haste's action can still pay for some of them.
  _costSpent(cost, t, x = null) {
    const haste = this._hasteLeft(t);
    const can = haste && !!x?.haste;
    const notHaste = haste && !can ? ' Haste\'s action can only make one weapon attack, Dash, Disengage, Hide or Use an Object.' : '';
    if (cost === 'action' && t.actionsUsed >= t.actions && !can) return `You've used your action this turn.${notHaste}`;
    if (cost === 'attack' && !(t.attacksLeft > 0) && t.actionsUsed >= t.actions && !can) return `You've used your action this turn, and have no attacks left.${notHaste}`;
    if (cost === 'bonus' && t.bonus) return 'You\'ve used your bonus action this turn.';
    if (cost === 'reaction' && t.reaction) return 'You\'ve used your reaction. It comes back at the start of your turn.';
    return '';
  },

  // The card over the bar: the slot (or status) pointed at, or else the one picked, with what it
  // costs and does, and what using it did. With nothing pointed at or picked, there's no card.
  _renderInfo() {
    const pane = this._el?.querySelector('.hb-info');
    if (!pane) return;
    const key = this._preview || this._selected;
    const pinned = !!key && key === this._selected;
    let html = '';
    try { html = this._cardHtml(key, pinned); } catch (err) { console.error('Hotbar: could not draw the card', err); }
    if (!html) { pane.hidden = true; pane.innerHTML = ''; return; }
    pane.innerHTML = html;
    pane.hidden = false;
    pane.classList.toggle('is-pinned', pinned);
    this._placeInfo(key);
  },

  // The card's top: an icon in its frame, the name, and what it costs. A card that was picked (not
  // just pointed at) has a ✕ to put it away.
  _cardHead({ icon = '', color = '', mark = '', name, cost = '', pinned }) {
    return `<div class="hb-info-head">
      ${icon ? `<span class="hb-info-icon"${color ? ` style="--hb-ic:${this._esc(color)}"` : ''}>${icon}</span>` : ''}
      <div class="hb-info-title"><div class="hb-info-name">${this._esc(name)}</div>${cost ? `<div class="hb-info-cost">${mark ? `<span class="hb-mark is-${mark}"></span>` : ''}<span>${this._esc(cost)}</span></div>` : ''}</div>
      ${pinned ? '<button type="button" class="hb-icon-btn hb-info-close" data-hb-close title="Put this card away (Esc)" aria-label="Close the card">✕</button>' : ''}
    </div>`;
  },

  _cardHtml(key, pinned) {
    if (!key) return '';
    if (key === 'fight') return this._fightInfoHtml(this._result?.key === 'fight' ? this._result : null, pinned);
    if (key === 'howto') return this._howtoHtml(pinned);
    if (key === 'haste') return this._hasteInfoHtml(this._result?.key === 'haste' ? this._result : null, pinned);
    if (key.startsWith('chip:')) {
      const c = (this._chips || []).find(x => x.key === key);
      if (!c) return '';
      return `${this._cardHead({ name: c.label, pinned })}<div class="hb-info-scroll"><p class="hb-info-body">${this._esc(c.text)}</p>${c.end ? '<p class="hb-text-faint">Its ✕ ends it.</p>' : ''}</div>`;
    }
    const x = this._tiles.find(t => t.key === key);
    if (!x) return '';
    const st = this._tileState(x);
    const res = this._result?.key === x.key ? this._result : null;
    let body = '';
    try { body = x.info?.() || ''; } catch (err) { console.error(err); }
    const cost = x.cost === 'attack' ? 'Uses one attack of your Attack action' : this.COST_WORDS[x.cost];
    const head = this._cardHead({ icon: this._tileIcon(x), color: x.color, mark: x.cost === 'attack' ? 'action' : x.cost, name: x.name, cost: cost + (x.costNote ? ` · ${x.costNote}` : ''), pinned });
    // Just used, its cost being spent is what's expected, not news; a warning says it already.
    const why = st.why && !res?.warn && !(res && st.spent) ? `<p class="hb-info-why${st.blocked ? ' is-bad' : ''}">${this._esc(st.why)}</p>` : '';
    const result = res ? `<div class="hb-result">${res.note ? `<p class="hb-result-note${res.warn ? ' is-warn' : ''}">${res.note}</p>` : ''}${res.html || ''}
      <div class="hb-result-acts">${(res.buttons || []).map((b, i) => `<button type="button" class="hb-btn${b.primary ? ' is-primary' : ''}" data-hb-act="${i}">${this._esc(b.label)}</button>`).join('')}${res.undo ? `<button type="button" class="hb-btn is-quiet" data-hb-act="-1">Undo</button>` : ''}</div></div>` : '';
    // Picked with a tap and not used yet: a button uses it. (Pointed at, clicking the slot does.)
    const go = !res && pinned ? `<div class="hb-info-go"><button type="button" class="hb-btn is-primary" data-hb-go="${this._esc(x.key)}">${this._esc(x.verb || 'Use it')}</button></div>` : '';
    // Once it's used, what it does folds away under Details, so the card stays small.
    const details = !body ? '' : res ? `<details class="hb-rules"><summary>Details</summary><div class="hb-info-body">${body}</div></details>` : `<div class="hb-info-body">${body}</div>`;
    return `${head}<div class="hb-info-scroll">${why}${result}${go}${details}</div>`;
  },

  // Over the slot it's about (under it when the bar is near the top), kept on the screen. On a
  // phone it spans the width above the docked bar. In a window of its own, beside the slot.
  _placeInfo(key) {
    const el = this._el;
    const pane = el.querySelector('.hb-info');
    const box = el.getBoundingClientRect();
    const win = this._win();
    const sel = key === 'fight' ? '.hb-newfight' : key === 'howto' ? '.hb-howto' : key === 'haste' ? '.hb-hastebtn' : `[data-key="${CSS.escape(key)}"]`;
    const a = key ? el.querySelector(sel)?.getBoundingClientRect() : null;
    if (this.isPopped()) { this._placeInfoPopped(pane, a, box, win); return; }
    pane.style.top = '';
    if (el.classList.contains('is-docked')) {
      pane.classList.remove('is-below');
      pane.style.left = '';
      pane.style.maxHeight = `${Math.round(Math.max(140, Math.min(win.innerHeight * 0.45, box.top - 16)))}px`;
      return;
    }
    const above = box.top - 24;
    const below = win.innerHeight - box.bottom - 24;
    const flip = above < 260 && below > above;
    pane.classList.toggle('is-below', flip);
    pane.style.maxHeight = `${Math.round(Math.max(140, Math.min(win.innerHeight * 0.7, flip ? below : above)))}px`;
    const w = pane.offsetWidth;
    const cx = a && a.width ? a.left + a.width / 2 : box.left + box.width / 2;
    const left = Math.max(8, Math.min(win.innerWidth - w - 8, cx - w / 2));
    pane.style.left = `${Math.round(left - box.left)}px`;
  },

  // The bar fills its own window, so the card goes over the bar: beside the slot (the side with
  // room), level with it, so the pointer goes straight from the slot into the card without
  // crossing another slot. With no room beside it (a narrow window), above or below it. Never
  // over the slot itself, which stays there to click.
  _placeInfoPopped(pane, a, box, win) {
    const W = win.innerWidth, H = win.innerHeight, edge = 6, gap = 6;
    pane.classList.remove('is-below');
    pane.style.maxHeight = `${H - 2 * edge}px`;
    const w = pane.offsetWidth;
    const beside = a && (W - a.right - gap - edge >= w ? a.right + gap : a.left - gap - edge >= w ? a.left - gap - w : null);
    let left, top;
    if (!a || beside != null) {
      left = a ? beside : (W - w) / 2;
      const h = pane.offsetHeight;
      top = a ? Math.max(edge, Math.min(H - edge - h, a.top + a.height / 2 - h / 2)) : edge;
    } else {
      left = Math.max(edge, Math.min(W - w - edge, a.left + a.width / 2 - w / 2));
      const above = a.top - gap - edge, below = H - a.bottom - gap - edge;
      pane.style.maxHeight = `${Math.round(Math.max(100, Math.max(above, below)))}px`;
      top = above >= below ? a.top - gap - pane.offsetHeight : a.bottom + gap;
    }
    pane.style.left = `${Math.round(left - box.left)}px`;
    pane.style.top = `${Math.round(top - box.top)}px`;
  },

  _howtoHtml(pinned) {
    return `${this._cardHead({ icon: this._icon('ready'), name: 'Your turn', cost: 'How a turn works', pinned })}
      <div class="hb-info-scroll hb-howto-box">
        <p>On your turn you can <b>move</b> up to your speed and take <b>one action</b>. You can split your move around the action.</p>
        <p><span class="hb-mark is-action"></span> Your <b>action</b>: attack, cast a spell, Dash, Dodge and the rest.</p>
        <p><span class="hb-mark is-bonus"></span> A <b>bonus action</b> too, but only if a feature or spell gives you one.</p>
        <p><span class="hb-mark is-reaction"></span> One <b>reaction</b> a round, when its trigger happens, even on someone else's turn.</p>
        <p><span class="hb-mark is-free"></span> Some things take <b>no action</b>: speaking a few words, drawing a weapon as you attack, or a feature used when you hit.</p>
        <p class="hb-howto-tip">Point at a slot to see what it does. Click it to use it. Press <b>New turn</b> when your turn comes round again, and <b>New fight</b> when a fight starts (rolling initiative on the sheet does that too): some features work only on your first turn.</p>
      </div>`;
  },

  // The start of a fight: initiative, surprise, and what this character gets on its first turn.
  _fightInfoHtml(res, pinned) {
    const init = document.getElementById('initiative')?.textContent.trim() || '';
    const first = this._firstTurnFeatures();
    const t = this._turn();
    return `${this._cardHead({ icon: this._icon('swords'), name: 'A new fight', cost: t.turn === 1 ? 'Turn 1: your first turn of the fight' : `Turn ${t.turn} of the fight`, pinned })}
      <div class="hb-info-scroll">
        ${res?.note ? `<p class="hb-result-note">${this._esc(res.note)}</p>` : ''}
        <div class="hb-info-go">
          <button type="button" class="hb-btn is-primary" data-hb-init>Roll initiative${init ? ` ${this._esc(init)}` : ''}</button>
          ${res?.undo ? '<button type="button" class="hb-btn is-quiet" data-hb-act="-1">Undo</button>' : ''}
        </div>
        <div class="hb-info-body">
          <p>Everyone rolls initiative, and turns go from the highest roll down. When yours comes, use the slots; press <b>New turn</b> each time it comes round again.</p>
          ${first.length ? `<p class="hb-rule"><b>On your first turn</b></p>${first.map(f => `<p class="hb-first"><b>${this._esc(f.name)}.</b> ${this._esc(f.does)}</p>`).join('')}` : ''}
          <p class="hb-text-faint">Surprised? If you didn't notice the enemy before the fight began, you can't move or take an action on your first turn, and you can't take a reaction until that turn ends.</p>
        </div>
      </div>`;
  },

  _select(key) {
    this._selected = key;
    this._preview = null;
    this._el?.querySelectorAll('.hb-tile').forEach(b => b.classList.toggle('is-selected', b.dataset.key === key));
    this._el?.querySelector('.hb-howto')?.classList.toggle('is-on', key === 'howto');
    this._renderInfo();
  },

  // ---------- Using a tile ----------

  _use(key) {
    const x = this._tiles.find(t => t.key === key);
    if (!x) return;
    const st = this._tileState(x);
    this._selected = key;
    this._preview = null;
    if (st.empty) { this._result = { key, note: this._esc(x.emptyWhy || 'None left.'), warn: true }; this.render(); return; }
    const before = JSON.stringify(this._turn());
    let outcome = {};
    try { outcome = x.use?.(this) || {}; } catch (err) { console.error('Hotbar:', err); outcome = { note: 'That didn\'t work. The sheet still has it, on its own tab.', warn: true }; }
    if (outcome.cancel) { this.render(); return; }
    let note = outcome.note || '';
    let warn = !!outcome.warn;
    if (!outcome.noSpend) {
      const spent = this._spend(x.cost, x);
      if (spent.warn) { warn = true; note = spent.text + (note ? ` ${note}` : ''); }
      else if (spent.text) note = spent.text + (note ? ` ${note}` : '');
    }
    if (st.blocked && !warn) { warn = true; note = `${st.why} ${note}`; }
    if (x.once) this._turn().once.push(x.once);
    this._saveTurn();
    const undoTurn = () => { this._t = { ...JSON.parse(before) }; this._saveTurn(); };
    const undoMore = outcome.undo;
    this._result = { key, note: this._esc(note), warn, html: outcome.html || '', buttons: outcome.buttons || [],
      undo: () => { undoMore?.(); undoTurn(); } };
    this.render();
  },

  _runAct(i) {
    const res = this._result;
    if (!res) return;
    if (i === -1) { res.undo?.(); this._result = null; if (['fight', 'haste'].includes(this._selected)) this._selected = null; this.render(); return; }
    const b = res.buttons?.[i];
    if (!b) return;
    const more = b.run?.();
    if (more?.note) { res.note = this._esc(more.note); res.warn = !!more.warn; }
    if (b.once) res.buttons = res.buttons.filter(x => x !== b);
    this.render();
  },

  // Spends a tile's cost from the turn. Says what it used; warns, but doesn't stop, when there's
  // none left (the table may do it differently). `x`: the tile, when Haste's action could pay for
  // it: Dash, Disengage, Hide and Use an Object take it first, keeping your own action for
  // anything; a weapon attack takes it once your Attack action is used up, or first when that
  // action would make just the one attack too.
  _spend(cost, x = null) {
    const t = this._turn();
    const haste = !!x?.haste && this._hasteLeft(t);
    const ownLeft = t.actionsUsed < t.actions;
    const byHaste = what => {
      t.haste = true;
      if (cost === 'attack') t.hasteAttack = true;
      return { text: `That used Haste's action${what}.${ownLeft ? ' Your own action is still there.' : ''}` };
    };
    if (cost === 'action') {
      if (haste) return byHaste('');
      if (ownLeft) { t.actionsUsed++; return { text: '' }; }
      return { warn: true, text: 'Your action was already used this turn.' };
    }
    if (cost === 'attack') {
      if (t.attacksLeft > 0) {
        t.attacksLeft--;
        if (!t.attacksLeft && t.ambush === 'ready') t.ambush = 'used';
        const next = t.attacksLeft === 1 && t.ambush === 'ready' ? ` The next one is your ${this._ambush()?.name || 'first-turn'} attack.` : '';
        return { text: t.attacksLeft ? `${this._plural(t.attacksLeft, 'attack')} left in this Attack action.${next}` : `That was the last attack of your Attack action.${this._hasteLeft(t) ? ' Haste\'s action can make one more.' : ''}` };
      }
      if (haste && (!ownLeft || this._attackCount().n === 1)) return byHaste(': one weapon attack');
      if (t.actionsUsed < t.actions) {
        t.actionsUsed++;
        const per = this._attacksPerAction();
        // Dread Ambusher: on the first turn of a fight, the (first) Attack action has one more attack.
        const amb = !t.ambush ? this._ambush() : null;
        t.attacksLeft = per - 1 + (amb ? 1 : 0);
        if (amb) t.ambush = 'ready';
        const made = per + (amb ? 1 : 0);
        const why = [per > 1 ? `${per} with Extra Attack` : '', amb ? `1 more from ${amb.name}, as it's your first turn` : ''].filter(Boolean).join(', and ');
        const next = t.attacksLeft === 1 && amb ? ` The next one is your ${amb.name} attack.` : '';
        return { text: made > 1 ? `You took the Attack action, which makes ${made} attacks (${why}): ${this._plural(t.attacksLeft, 'attack')} left.${next}` : 'You took the Attack action: one attack.' };
      }
      return { warn: true, text: 'Your action was already used, with no attacks left this turn.' };
    }
    if (cost === 'bonus') {
      if (!t.bonus) { t.bonus = true; return { text: '' }; }
      return { warn: true, text: 'Your bonus action was already used this turn.' };
    }
    if (cost === 'reaction') {
      if (!t.reaction) { t.reaction = true; return { text: '' }; }
      return { warn: true, text: 'Your reaction was already used. It comes back at the start of your turn.' };
    }
    return { text: '' };
  },

  _toggleEcon(kind) {
    const t = this._turn();
    if (kind === 'action') {
      if (t.actionsUsed < t.actions) t.actionsUsed++;
      else { t.actionsUsed = Math.max(0, t.actionsUsed - 1); t.attacksLeft = null; }
    }
    if (kind === 'bonus') t.bonus = !t.bonus;
    if (kind === 'reaction') t.reaction = !t.reaction;
    if (kind === 'haste') { t.haste = !t.haste; if (!t.haste) t.hasteAttack = false; }
    this._saveTurn();
    this.render();
  },

  _move(feet) {
    const t = this._turn();
    const total = this._speed() * (1 + t.dashes);
    t.moved = Math.max(0, Math.min(total, t.moved + feet));
    this._saveTurn();
    this.render();
  },

  _setFlag(flag, on = true) {
    const t = this._turn();
    t.flags = (t.flags || []).filter(f => f !== flag);
    if (on) t.flags.push(flag);
  },
  _hasFlag(flag) { return (this._turn().flags || []).includes(flag); },
  _clearFlag(flag) {
    const t = this._turn();
    if (flag === 'haste') { this._setHaste(false); return; }
    if (flag === 'lethargy') { t.lasting = { ...(t.lasting || {}) }; delete t.lasting.lethargy; }
    else if (flag === 'rage') t.lasting = { ...(t.lasting || {}), rage: false };
    else this._setFlag(flag, false);
    this._saveTurn();
    this.render();
  },

  // ---------- What the character has ----------

  // The speed this turn: the sheet's, worked out the same way, plus a first-turn bonus (Dread
  // Ambusher's 10 feet). A condition still halves it or makes it 0.
  _speed() {
    try { return this._speedFrom(false); } catch { return parseInt(CharStore.lv('speed', 30)) || 30; }
  },

  // Speed on your feet. The sheet halves speed while Prone (crawling), but standing up costs
  // half of the full speed, so this works it out without Prone.
  _uprightSpeed() {
    try { return this._speedFrom(true); } catch { return this._speed(); }
  },

  // Haste doubles it; the lethargy after Haste makes it 0.
  _speedFrom(standing) {
    const s = Sheet._speedInfo();
    const t = this._turn();
    if (this._lethargic(t)) return 0;
    const extra = t.turn === 1 ? this._firstTurnFeatures().reduce((sum, f) => sum + (f.speed || 0), 0) : 0;
    const full = Math.max(0, s.base + s.bonuses.reduce((sum, b) => sum + b.value, 0) + extra) * (t.lasting?.haste ? 2 : 1);
    let conds = Sheet._activeConditions() || [];
    if (standing) conds = conds.filter(c => c !== 'Prone');
    const cond = ConditionRules.getStatEffects(conds, CharStore.lv('combat_exhaustion', 0)).speed;
    return cond ? (cond.type === 'zero' ? 0 : Math.floor(full / 2)) : full;
  },

  // What conditions stop or change, and what the first turn of a fight gives. Each note is a status
  // chip on the bar: its label, and the text its card shows.
  _limits() {
    const out = { noActions: false, noActionsWhy: '', notes: [] };
    const note = (label, text, kind = {}) => out.notes.push({ label, text, ...kind });
    let conds = [];
    try { conds = Sheet._activeConditions() || []; } catch { conds = CharStore.lv('conditions', []) || []; }
    const has = c => conds.includes(c);
    const down = ['Unconscious', 'Paralyzed', 'Petrified', 'Stunned', 'Incapacitated'].filter(has);
    if (down.length) {
      out.noActions = true;
      out.noActionsWhy = `${down[0]}: you can't take actions or reactions.`;
      note(down.join(', '), `You can't take actions or reactions.${down.some(c => c !== 'Incapacitated') ? ' You can\'t move either.' : ''}`, { bad: true });
    }
    // After Haste: no moving or actions until after the next turn. A reaction is an action too.
    if (this._lethargic()) {
      if (!out.noActions) { out.noActions = true; out.noActionsWhy = 'Haste wore off: you can\'t move or take actions until after your next turn.'; }
      note('Lethargic', 'Haste wore off: a wave of lethargy. You can\'t move or take actions (or reactions) until after your next turn.', { bad: true, end: 'lethargy' });
    }
    const hp = parseInt(CharStore.lv('hpCurrent', 1));
    if (!down.includes('Unconscious') && hp === 0 && parseInt(CharStore.lv('hpMax', 0)) > 0) {
      note('0 hit points', 'At 0 hit points you\'re unconscious: on your turn, roll a death saving throw instead.', { bad: true });
    }
    if (has('Restrained')) note('Restrained', 'Your speed is 0. Your attacks and Dexterity saves have disadvantage; attacks against you have advantage. To break free, use your action for an Athletics or Acrobatics check.', { bad: true });
    else if (has('Grappled')) note('Grappled', 'Your speed is 0. To break free, use your action for an Athletics or Acrobatics check.', { bad: true });
    if (has('Prone')) note('Prone', 'Standing up costs half your speed, and crawling costs double. Your attacks have disadvantage; attackers next to you have advantage.');
    if (has('Frightened')) note('Frightened', 'You can\'t move closer to what frightens you, and you have disadvantage on checks and attacks while you can see it.');
    if (has('Charmed')) note('Charmed', 'You can\'t attack the creature that charmed you, or target it with harmful spells or features.');
    if (has('Blinded')) note('Blinded', 'Your attacks have disadvantage, and attacks against you have advantage.');
    if (has('Poisoned')) note('Poisoned', 'Disadvantage on your attack rolls and ability checks.');
    if (this._turn().turn === 1) this._firstTurnFeatures().forEach(f => note(`First turn: ${f.name}`, f.does || f.short, { good: true }));
    return out;
  },

  // What some features give on your first turn of a fight (turn 1 here: New fight, or rolling
  // initiative, starts one). `attack`: one more attack in the Attack action; `speed`: more feet;
  // `damage` and `switch`: extra damage on that attack, by its switch in the attack's row.
  FIRST_TURN: {
    'Dread Ambusher': { attack: 1, speed: 10, damage: '1d8', switch: 'cf-dread', short: '+10 ft. of speed, and one more attack in your Attack action (+1d8 damage if it hits).',
      does: 'Your speed is 10 ft. more this turn, and the Attack action makes one more weapon attack. If that attack hits, it deals an extra 1d8 damage of the weapon\'s type. The hotbar counts all three for you.' },
    'Assassinate': { short: 'advantage against creatures that haven\'t acted yet; a hit on a surprised one is a critical hit.', does: 'Advantage on attack rolls against any creature that hasn\'t taken a turn yet. A hit on a surprised creature is a critical hit. Switch on Assassinate in the attack\'s row for the advantage.' },
    'Ambush Master': { short: 'the first creature you hit this round is attacked with advantage until your next turn.', does: 'The first creature you hit this round is easier to hit: attack rolls against it, yours and your allies\', have advantage until the start of your next turn.' },
    'Surprise Attack': { short: '+2d6 damage on a hit against a creature that hasn\'t acted yet (once a fight).', does: 'A hit on a creature that hasn\'t acted yet in this fight (or that you surprised) deals an extra 2d6 damage. Once a fight.' },
    'Feral Instinct': { short: 'if you\'re surprised, rage first and you can still act.', does: 'Even if you\'re surprised, you can act on this turn, as long as you enter your rage before doing anything else.' },
    'Alert': { short: 'you can\'t be surprised.', does: 'You can\'t be surprised while you\'re conscious.' },
  },

  _firstTurnFeatures() {
    const names = new Set(this._featureList().map(f => f.name));
    return Object.entries(this.FIRST_TURN).filter(([n]) => names.has(n)).map(([name, x]) => ({ name, ...x }));
  },

  // The first-turn feature that adds an attack, on the first turn.
  _ambush() {
    return this._turn().turn === 1 ? this._firstTurnFeatures().find(f => f.attack) || null : null;
  },

  // How many attacks one Attack action makes: Extra Attack (and the Fighter's later ones), or
  // Thirsting Blade. They don't add up across classes.
  _attacksPerAction() {
    let n = 1;
    this._featureList().forEach(f => {
      const m = /^Extra Attack(?: \((\d)\))?$/i.exec(f.name);
      if (m) n = Math.max(n, m[1] ? parseInt(m[1]) + 1 : 2);
    });
    const picks = Object.values(CharStore.lv('optionalPicks', {}) || {}).flat();
    if (picks.includes('Thirsting Blade')) n = Math.max(n, 2);
    return n;
  },

  // The attacks the Attack action makes (the one under way, or the next), and why: Extra Attack,
  // and a first-turn one.
  _attackCount() {
    const per = this._attacksPerAction();
    const amb = this._turn().ambush !== 'used' ? this._ambush() : null;
    const n = per + (amb ? 1 : 0);
    const parts = [per > 1 ? `${per} from Extra Attack` : '', amb ? `1 more from ${amb.name}, as it's your first turn` : ''].filter(Boolean);
    return { n, amb, why: n > 1 ? `One Attack action makes ${n} attacks (${parts.join(', and ')}).` : '' };
  },

  _classLevel(name) {
    return (Sheet._characterClasses() || []).find(c => c.className === name)?.level || 0;
  },

  _resource(name) {
    if (!name) return null;
    const list = CharStore.lv('resources', []) || [];
    const low = name.toLowerCase();
    return list.find(r => r.name.toLowerCase() === low || String(r.label || '').toLowerCase() === low) || null;
  },
  _resLeft(r) { return r ? Math.max(0, r.max - (r.used || 0)) : null; },
  _spendResource(name, n = 1) {
    const list = CharStore.lv('resources', []) || [];
    const r = list.find(x => x.name.toLowerCase() === name.toLowerCase() || String(x.label || '').toLowerCase() === name.toLowerCase());
    if (!r) return null;
    const before = r.used || 0;
    r.used = Math.min(r.max, before + n);
    CharStore.sv('resources', list);
    Sheet.renderResources?.();
    return () => {
      const again = CharStore.lv('resources', []) || [];
      const back = again.find(x => x.name === r.name);
      if (back) { back.used = before; CharStore.sv('resources', again); Sheet.renderResources?.(); }
    };
  },

  // Rolls a skill check the way the sheet does (its conditions, advantage and Reliable Talent).
  _rollSkill(key) { document.getElementById(`skill-${key}`)?.click(); },

  // ---------- The tiles ----------

  _buildTiles() {
    const tiles = [];
    const safely = (what, fn) => { try { fn(); } catch (err) { console.error(`Hotbar: ${what}`, err); } };
    safely('attacks', () => this._attackTiles(tiles));
    safely('features', () => this._featureTiles(tiles));
    safely('spells', () => this._spellTiles(tiles));
    safely('basics', () => this._basicTiles(tiles));
    return tiles;
  },

  // The attacks table's weapons. The spell rows there are left to the spells.
  _attackRows() {
    return [...document.querySelectorAll('#attacks-body tr')].filter(tr => tr.dataset.isSpell !== '1' && tr.querySelector('.atk-name')?.value.trim());
  },

  _rowFacts(tr) {
    const name = tr.querySelector('.atk-name').value.trim();
    const bonusBtn = tr.querySelector('.atk-bonus-btn');
    const diceBtn = tr.querySelector('.atk-dice-btn');
    const cs = getComputedStyle(tr);
    const mask = cs.getPropertyValue('--atk-icon').trim();
    const color = (tr.dataset.color || cs.getPropertyValue('--atk-c').trim()) || '';
    let melee = true, ranged = false, range = '';
    try {
      const w = Sheet._weaponProfile(name);
      const facts = Sheet._weaponFacts(name);
      ranged = !!(w?.ranged || facts?.ranged);
      melee = !ranged;
      if (w?.range) range = `${w.thrown && !w.ranged ? 'thrown ' : ''}${w.range.normal}${w.range.long > w.range.normal ? `/${w.range.long}` : ''} ft.`;
    } catch { /* an unknown weapon: melee */ }
    return { name, bonusBtn, diceBtn, toHit: bonusBtn?.textContent.trim() || '', dmg: diceBtn?.dataset.expr || '', type: tr.querySelector('.atk-type')?.value.trim() || '', mask: mask && mask !== 'none' ? mask : '', color, melee, ranged, range };
  },

  _rollRowAttack(tr) {
    const f = this._rowFacts(tr);
    f.bonusBtn?.click();
    return f;
  },

  // `feats`: switches in the attack's row to turn on just for this roll: 'offhand' (the off-hand
  // attack leaves out the ability modifier), or a first-turn attack's extra damage ('cf-dread').
  _damageButton(tr, label = 'Roll damage', feats = []) {
    return { label, primary: true, once: false, run: () => {
      const btn = tr.querySelector('.atk-dice-btn');
      if (!btn) return null;
      const had = new Set((tr.dataset.feats || '').split(',').filter(Boolean));
      let offered = [];
      try { offered = Sheet._attackFeats(tr).offered.map(f => f.key); } catch { offered = []; }
      const add = feats.filter(k => !had.has(k) && (k === 'offhand' || offered.includes(k)));
      if (add.length) { tr.dataset.feats = [...had, ...add].join(','); tr._refreshRow?.(); }
      btn.click();
      if (add.length) { if (had.size) tr.dataset.feats = [...had].join(','); else delete tr.dataset.feats; tr._refreshRow?.(); }
      // A row without that switch: the extra dice are rolled on their own.
      const missing = feats.filter(k => k !== 'offhand' && !had.has(k) && !offered.includes(k));
      missing.forEach(k => {
        const f = Object.entries(this.FIRST_TURN).find(([, x]) => x.switch === k);
        if (!f) return;
        const r = Dice.rollDamageString(f[1].damage);
        if (r?.total !== undefined) Dice.showResult(`${f[0]}: extra damage`, r);
      });
      return null;
    } };
  },

  // The weapon attack about to be made is the first-turn extra one (the last of the Attack action).
  _ambushAttackNow() {
    const t = this._turn();
    return t.ambush === 'ready' && t.attacksLeft === 1 ? this._ambush() : null;
  },

  _attackTiles(tiles) {
    const rows = this._attackRows();
    rows.forEach((tr, i) => {
      const f = this._rowFacts(tr);
      const key = `atk:${i}:${f.name}`;
      tiles.push({
        key, kind: 'attack', group: 'action', cost: 'attack', haste: true, name: f.name, mask: f.mask, color: f.color, icon: f.ranged ? 'bolt' : 'sword',
        corner: f.toHit && f.toHit !== '—' ? f.toHit : '', verb: 'Attack',
        costNote: this._attackCount().n > 1 ? `${this._attackCount().n} attacks per Attack action${this._attackCount().amb ? ' this turn' : ''}` : '',
        info: () => `<p class="hb-stats"><span><b>${this._esc(f.toHit)}</b> to hit</span><span><b>${this._esc(f.dmg || '—')}</b> ${this._esc(f.type.toLowerCase())}</span>${f.range ? `<span>${this._esc(f.range)}</span>` : f.melee ? '<span>Melee, 5 ft.</span>' : ''}</p>
          <p>Roll to hit and compare it with the target's Armor Class. If it's equal or higher, you hit: roll damage. A natural 20 is a critical hit, which rolls the damage dice twice.</p>
          ${this._attackCount().n > 1 ? `<p>${this._esc(this._attackCount().why)} They can be with different weapons, and you can move between them.</p>` : ''}`,
        use: () => {
          // A weapon not in hand: the sheet asks first whether to take it in hand.
          const unheld = !!Sheet._weaponNotInHand?.(f.name);
          const amb = this._ambushAttackNow();
          this._rollRowAttack(tr);
          const said = unheld ? '<p>It isn\'t in your hands, so the sheet asks whether to take it up first (drawing a weapon is part of the attack). If you cancel, use Undo here.</p>' : '<p>Rolled to hit. On a hit, roll its damage.</p>';
          if (amb) {
            return { html: `<p class="hb-first"><b>${this._esc(amb.name)}:</b> this is the extra attack of your first turn. If it hits, it deals an extra ${this._esc(amb.damage)} damage.</p>${said}`,
              buttons: [this._damageButton(tr, `Roll damage + ${amb.damage}`, [amb.switch])] };
          }
          return { html: said, buttons: [this._damageButton(tr)] };
        },
      });
      // The bonus-action attack with the other hand, when a light weapon is in each.
      let offhand = false;
      try { offhand = Sheet._attackFeats(tr).offered.some(o => o.offhand); } catch { offhand = false; }
      if (offhand) {
        tiles.push({
          key: `off:${i}:${f.name}`, kind: 'attack', group: 'bonus', cost: 'bonus', name: `Off-hand: ${f.name}`, short: `Off-hand ${f.name}`, mask: f.mask, color: f.color, icon: 'sword',
          corner: f.toHit, verb: 'Attack',
          blocked: () => (this._turn().attacksLeft == null && !this._turn().hasteAttack ? 'This comes after you take the Attack action with a light melee weapon this turn.' : ''),
          info: () => `<p>Two-weapon fighting: after you take the Attack action with a light melee weapon in one hand, your bonus action can attack with the light melee weapon in the other.</p>
            <p>${Sheet._hasFightingStyle?.('Two-Weapon Fighting') ? 'Your Two-Weapon Fighting style keeps your ability modifier on its damage.' : 'Its damage leaves out your ability modifier, unless that\'s negative.'}</p>`,
          use: () => {
            this._rollRowAttack(tr);
            return { html: '<p>Rolled to hit with your off hand.</p>', buttons: [this._damageButton(tr, 'Roll off-hand damage', ['offhand'])] };
          },
        });
      }
    });
    // Everyone can punch or kick. A monk's martial arts die makes it better.
    if (!rows.some(tr => /^unarmed strike$/i.test(tr.querySelector('.atk-name').value.trim()))) {
      tiles.push(this._unarmedTile());
    }
  },

  _unarmedTile() {
    const monk = this._classLevel('Monk');
    const str = Sheet.getEffectiveMod('str'), dex = Sheet.getEffectiveMod('dex');
    const mod = monk ? Math.max(str, dex) : str;
    const toHit = mod + Sheet._totalProfBonus();
    const die = monk ? (monk >= 17 ? '1d10' : monk >= 11 ? '1d8' : monk >= 5 ? '1d6' : '1d4') : '';
    const dmg = die ? `${die}${mod ? (mod > 0 ? `+${mod}` : mod) : ''}` : String(Math.max(1, 1 + mod));
    return {
      key: 'unarmed', kind: 'attack', group: 'action', cost: 'attack', haste: true, name: 'Unarmed Strike', icon: 'fist', corner: Sheet.fmtMod(toHit), verb: 'Attack',
      info: () => `<p class="hb-stats"><span><b>${Sheet.fmtMod(toHit)}</b> to hit</span><span><b>${dmg}</b> bludgeoning</span><span>Melee, 5 ft.</span></p>
        <p>A punch, kick or headbutt. You're proficient with it. ${monk ? 'Martial Arts: it uses your martial arts die, and Dexterity if that\'s better.' : `It deals 1 + your Strength modifier.`}</p>`,
      use: () => {
        Sheet._conditionRollD20('Unarmed Strike Attack', toHit, 'attack', monk && dex > str ? 'dex' : 'str', () => {});
        return { html: '<p>Rolled to hit. On a hit, roll its damage.</p>', buttons: [{ label: 'Roll damage', primary: true, run: () => {
          const r = Dice.rollDamageString(dmg);
          if (r?.total !== undefined) Dice.showResult('Unarmed Strike Damage', r);
          return null;
        } }] };
      },
    };
  },

  // The spells that can be cast now, by what casting them takes. Longer ones (a minute, a ritual)
  // aren't for a fight, so they stay on the Spells tab.
  _spellTiles(tiles) {
    if (typeof SpellPopup === 'undefined' || typeof DndData === 'undefined' || !DndData.spells) return;
    const spells = SpellPopup._castable();
    const DMG_COLORS = { fire: '#f0743e', cold: '#6cc6f0', lightning: '#f2c94c', thunder: '#8f8cf0', acid: '#8bd45a', poison: '#5fbf6a', necrotic: '#9b6bd6', radiant: '#f5d76e', force: '#d46bd6', psychic: '#f06bb0', slashing: '#a7b0bd', piercing: '#a7b0bd', bludgeoning: '#a7b0bd' };
    const DMG_ICONS = { fire: 'flame', cold: 'snow', lightning: 'bolt', thunder: 'wave', acid: 'drop', poison: 'vial', necrotic: 'skull', radiant: 'sun', force: 'burst', psychic: 'brain' };
    const seen = new Set();
    spells.forEach(spell => {
      const type = Sheet._getActionType(spell);
      if (!['action', 'bonus', 'reaction'].includes(type) || seen.has(spell.name)) return;
      seen.add(spell.name);
      const saved = SpellPopup._saved(spell);
      const free = SpellPopup._freeSource(saved);
      const dmg = (spell.damageInflict || [])[0] || '';
      const heals = (spell.miscTags || []).includes('HL');
      const level = spell.level || 0;
      const slotsFrom = l => { for (let s = l; s <= 9; s++) if (Sheet._slotsLeft(s) > 0) return s; return 0; };
      const left = () => {
        if (!level) return null;
        const freeLeft = free?.resource ? this._resLeft(free.resource) : (free ? 1 : 0);
        if (freeLeft) return null;
        if (free && !free.slots && free.resource) return 0;
        return slotsFrom(level) ? null : 0;
      };
      const conc = Sheet._isConcentration(spell);
      tiles.push({
        key: `spell:${spell.name}`, kind: 'spell', group: type, cost: type, name: spell.name,
        icon: heals ? 'heart' : DMG_ICONS[dmg] || (type === 'reaction' ? 'shield' : 'sparkles'),
        color: heals ? '#e0564f' : DMG_COLORS[dmg] || '', corner: level ? String(level) : '', conc, verb: 'Cast…',
        costNote: `${level ? `${this._ordinal(level)}-level spell` : 'Cantrip'}${conc ? ' · Concentration' : ''}`,
        left,
        emptyWhy: `No spell slots of ${this._ordinal(level)} level or higher left.`,
        blocked: () => this._spellBlocked(spell, type),
        info: () => this._spellInfo(spell, type, free),
        use: () => {
          if (CharStore.lv('combat_concentrating', false) && conc) this._noteConc = true;
          SpellPopup.open(spell);
          // The cost is counted when it's cast (see spellCast), not when the window opens.
          return { noSpend: true, note: 'Choose a slot and cast it in the spell window. The hotbar counts its cost when you cast.' };
        },
      });
    });
  },

  // 2014 rules: after a bonus-action spell, the only other spell that turn is an action cantrip.
  // Raging, you can't cast at all.
  _spellBlocked(spell, type) {
    const t = this._turn();
    if (t.lasting?.rage) return 'You can\'t cast spells while raging.';
    if (type === 'action' && spell.level > 0 && t.castBonus) return 'You cast a spell as a bonus action this turn, so the only other spell you can cast is a cantrip that takes one action.';
    if (type === 'bonus' && t.castLeveled) return 'You cast a spell of 1st level or higher this turn. A bonus-action spell would only leave room for a cantrip that takes one action.';
    return '';
  },

  _spellInfo(spell, type, free) {
    const stats = [];
    try {
      const s = CastRolls.spellStats(SpellPopup._saved(spell), spell);
      if (spell.spellAttack?.length) stats.push(`<span><b>${Sheet.fmtMod(s.attack)}</b> spell attack</span>`);
      if (spell.savingThrow?.length) stats.push(`<span><b>DC ${s.dc}</b> ${this._esc(CastRolls._title(spell.savingThrow[0]))} save</span>`);
    } catch { /* stats aren't needed to cast */ }
    const range = Sheet._shortRange?.(spell);
    if (range) stats.push(`<span>${this._esc(range)}</span>`);
    const dur = Sheet._shortDur?.(spell);
    if (dur) stats.push(`<span>${this._esc(dur)}</span>`);
    const text = typeof entriesToText === 'function' ? entriesToText(spell.entries || []) : '';
    const how = type === 'bonus' ? '<p class="hb-rule">A bonus-action spell: the only other spell you can cast this turn is a cantrip that takes one action.</p>'
      : type === 'reaction' ? '<p class="hb-rule">A reaction spell: cast it when its trigger happens, even on another creature\'s turn.</p>' : '';
    return `${stats.length ? `<p class="hb-stats">${stats.join('')}</p>` : ''}${how}
      ${free?.note ? `<p class="hb-rule">${this._esc(free.note)}</p>` : ''}
      <div class="hb-text">${this._paras(text)}</div>`;
  },

  _paras(text, max = 1400) {
    const clean = String(text || '').trim();
    const cut = clean.length > max ? `${clean.slice(0, max).replace(/\s+\S*$/, '')}…` : clean;
    return cut.split(/\n+/).filter(Boolean).map(p => `<p>${this._esc(p)}</p>`).join('');
  },

  // The spell window cast a spell: count what it took from the turn. Gives back how to undo that.
  spellCast(spell) {
    if (!this.isOpen || !CharStore.activeId) return null;
    const type = Sheet._getActionType(spell);
    if (!['action', 'bonus', 'reaction'].includes(type)) return null;
    const before = JSON.stringify(this._turn());
    const spent = this._spend(type);
    const t = this._turn();
    if (type === 'bonus') t.castBonus = true;
    if (type === 'action' && spell.level > 0) t.castLeveled = true;
    this._saveTurn();
    this._selected = `spell:${spell.name}`;
    this._result = { key: this._selected, note: this._esc(spent.text || `Cast ${spell.name}. That used your ${type === 'bonus' ? 'bonus action' : type}.`), warn: !!spent.warn };
    // Haste on yourself: the hotbar counts its extra action from now on.
    if (spell.name === 'Haste' && !this.hasted()) this._result.buttons = [{ label: 'On yourself? Mark Hasted', primary: true, run: () => { this._setHaste(true); return null; } }];
    this.render();
    return () => { this._t = JSON.parse(before); this._saveTurn(); this._result = null; this.render(); };
  },

  // ---------- Features ----------

  // What the character has from classes, subclasses, race, feats and options, with their rules text.
  _featureList() {
    const sig = JSON.stringify([Sheet._characterClasses(), CharStore.lv('feats', []), CharStore.lv('optionalPicks', {}), CharStore.lv('optionalFeatures', []), CharStore.lv('charRace', ''), CharStore.lv('subclassChoices', {}), !!DndData?.loaded]);
    if (this._featCache?.sig === sig) return this._featCache.list;
    const out = [];
    const seen = new Set();
    const strip = html => String(html || '').replace(/<\/(p|li|div|h\d)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
    const add = (name, text, from, extra = {}) => {
      const k = String(name).toLowerCase().replace(/\s*\(.*\)$/, '');
      if (!name || seen.has(k)) return;
      seen.add(k);
      out.push({ name, text: String(text || ''), from, ...extra });
    };
    (Sheet._characterClasses() || []).forEach(c => {
      if (!c.className) return;
      (Sheet._classFeatureEntries(c.className, c.subclassName, c.level) || []).forEach(e => {
        const name = e.feature?.name || e.name;
        const text = e.feature?.text || strip(e.feature?.html || e.html);
        add(name, text, e.subclass ? `${c.subclassName || c.className}` : `${c.className}`, { cls: c.className, level: e.level });
      });
    });
    const [info, sub] = Sheet._raceTraitsArgs || [];
    if (info) {
      const entries = [...(Array.isArray(info.traitsRaw) ? info.traitsRaw : (info._rawEntries || [])), ...(sub?.entries || [])].filter(e => e && typeof e === 'object' && e.name);
      entries.forEach(e => add(e.name, typeof entriesToText === 'function' ? entriesToText(e.entries || []) : '', info.name, { race: true }));
    }
    (CharStore.lv('feats', []) || []).forEach(f => {
      const name = Sheet._featName(f);
      const data = (DndData.feats || []).find(x => x.name === name);
      add(name, data && typeof entriesToText === 'function' ? entriesToText(data.entries || []) : '', 'Feat', { feat: true });
    });
    try {
      Sheet._heldOptions().forEach(o => add(o.name, typeof entriesToText === 'function' ? entriesToText(o.entries || []) : '', this._optionKind(o), { option: o.featureType || [] }));
    } catch { /* no options data yet */ }
    this._featCache = { sig, list: out };
    return out;
  },

  _optionKind(o) {
    const t = (o.featureType || [])[0] || '';
    return t.startsWith('MV') ? 'Maneuver' : t === 'EI' ? 'Invocation' : t.startsWith('FS') ? 'Fighting Style' : t === 'MM' ? 'Metamagic' : t === 'RN' ? 'Rune' : t === 'ED' ? 'Elemental Discipline' : t === 'AS' ? 'Arcane Shot' : 'Option';
  },

  // A feature's own words say what it takes: "as a bonus action", "use your reaction", "as an
  // action". The first one it says is the one it costs.
  classify(text) {
    const t = String(text || '');
    const rx = {
      reaction: /\b(?:use|uses|using|spend|expend|take) (?:your|its|their|a) reaction\b|\bas a reaction\b|\byour reaction (?:to|when)\b/i,
      // "use the bonus action granted by your Cunning Action" (Fast Hands): before "Action to" reads as an action.
      bonus: /\b(?:as a|use a|use your|uses a|uses its|take a|using a|with a|spend a|spend your|use the|uses the) bonus action\b|\bbonus action (?:to|on your turn)\b/i,
      action: /\b(?:as an|use an|use your|uses an|uses its|take an|using an|using your|with an|spend an|spend your) action\b|\b(?<!bonus )action to\b/i,
    };
    let best = null;
    Object.entries(rx).forEach(([k, r]) => { const m = r.exec(t); if (m && (!best || m.index < best.at)) best = { k, at: m.index }; });
    return best?.k || '';
  },

  // Features the sheet knows by name: a better word on what they do, what they cost, and what using
  // them does. A feature not here goes by its own rules text (classify).
  KNOWN: {
    'Action Surge': { group: 'free', icon: 'bolt', resource: 'Action Surge', does: 'Take one more action on this turn, on top of your usual one.', effect: 'surge' },
    'Second Wind': { group: 'bonus', icon: 'heart', resource: 'Second Wind', does: 'Regain 1d10 + your Fighter level hit points.', effect: 'secondWind' },
    'Indomitable': { group: 'free', icon: 'shield', resource: 'Indomitable', does: 'When you fail a saving throw, roll it again. You must use the new roll.' },
    'Rage': { group: 'bonus', icon: 'flame', resource: 'Rage', does: 'For a minute: advantage on Strength checks and saves, extra damage on Strength melee attacks, and resistance to bludgeoning, piercing and slashing damage. You can\'t cast spells or concentrate on them while raging. Wearing heavy armor stops it.', effect: 'rage' },
    'Reckless Attack': { group: 'free', icon: 'flame', does: 'When you make your first attack on your turn: advantage on Strength melee weapon attacks this turn, but attacks against you have advantage until your next turn.', effect: 'reckless', once: 'reckless' },
    'Bardic Inspiration': { group: 'bonus', icon: 'note', resource: 'Bardic Inspiration', does: 'A creature within 60 feet that can hear you gets an inspiration die. Within 10 minutes it can add the die to one ability check, attack roll or saving throw, after rolling but before knowing the result.' },
    'Cunning Action': { group: 'bonus', icon: 'dash', does: 'Dash, Disengage or Hide as a bonus action.', effect: 'cunning' },
    'Sneak Attack': { group: 'free', icon: 'eye', does: 'Once a turn, when you hit with a finesse or ranged weapon and have advantage (or an ally is next to the target, and you don\'t have disadvantage), add your Sneak Attack dice to the damage. Switch it on in the attack\'s row to roll it.', once: 'sneak', sneak: true },
    'Uncanny Dodge': { group: 'reaction', icon: 'shield', does: 'When an attacker you can see hits you, halve the attack\'s damage against you.' },
    'Divine Smite': { group: 'free', icon: 'sun', does: 'When you hit with a melee weapon attack, spend a spell slot to deal 2d8 extra radiant damage, plus 1d8 for each slot level above 1st (most 5d8), and 1d8 more against an undead or a fiend.', effect: 'smite' },
    'Lay on Hands': { group: 'action', icon: 'heart', resource: 'Lay on Hands', does: 'Touch a creature and restore hit points from your pool, or spend 5 points to cure one disease or neutralize one poison.', effect: 'layOnHands' },
    'Divine Sense': { group: 'action', icon: 'eye', resource: 'Divine Sense', does: 'Until the end of your next turn, you know where any celestial, fiend or undead is within 60 feet of you that isn\'t behind total cover.' },
    'Flurry of Blows': { group: 'bonus', icon: 'fist', resource: 'Ki Points', cost: 1, does: 'Right after you take the Attack action, spend 1 ki point to make two unarmed strikes as a bonus action.' },
    'Patient Defense': { group: 'bonus', icon: 'dodge', resource: 'Ki Points', cost: 1, does: 'Spend 1 ki point to take the Dodge action as a bonus action.', effect: 'dodge' },
    'Step of the Wind': { group: 'bonus', icon: 'wind', resource: 'Ki Points', cost: 1, does: 'Spend 1 ki point to Dash or Disengage as a bonus action. Your jump distance is doubled this turn.', effect: 'step' },
    'Stunning Strike': { group: 'free', icon: 'burst', resource: 'Ki Points', cost: 1, does: 'When you hit with a melee weapon attack, spend 1 ki point: the target makes a Constitution save or is stunned until the end of your next turn.' },
    'Martial Arts': { group: 'bonus', icon: 'fist', short: 'Bonus strike', does: 'After you take the Attack action with an unarmed strike or a monk weapon, make one unarmed strike as a bonus action.' },
    'Deflect Missiles': { group: 'reaction', icon: 'hand', does: 'When a ranged weapon attack hits you, reduce its damage by 1d10 + your Dexterity modifier + your Monk level. If that makes it 0, you can catch it, and spend 1 ki point to throw it back.' },
    'Slow Fall': { group: 'reaction', icon: 'wind', does: 'When you fall, reduce the falling damage by five times your Monk level.' },
    'Wild Shape': { group: 'action', icon: 'paw', resource: 'Wild Shape', does: 'Turn into a beast you have seen, for up to half your Druid level in hours. You take its hit points; when they run out you change back.' },
    'Combat Wild Shape': { group: 'bonus', icon: 'paw', resource: 'Wild Shape', does: 'Use Wild Shape as a bonus action. While transformed, spend a spell slot as a bonus action to regain 1d8 hit points per slot level.' },
    'Channel Divinity: Turn Undead': { group: 'action', icon: 'sun', resource: 'Channel Divinity', does: 'Each undead within 30 feet that can see or hear you makes a Wisdom save. If it fails, it\'s turned for a minute: it must spend its turns moving away from you.' },
    'Channel Divinity: Guided Strike': { group: 'free', icon: 'eye', resource: 'Channel Divinity', does: 'When you make an attack roll, add +10 to it. You decide after seeing the roll, but before you know if it hits.' },
    "Channel Divinity: War God's Blessing": { group: 'reaction', icon: 'eye', resource: 'Channel Divinity' },
    'Channel Divinity: Destructive Wrath': { group: 'free', icon: 'bolt', resource: 'Channel Divinity', does: 'When you roll lightning or thunder damage, deal the most it can be instead of rolling.' },
    'Divine Strike': { group: 'free', icon: 'sun', does: 'Once on each of your turns, when you hit a creature with a weapon attack, it takes extra damage (1d8, 2d8 from 14th level).', once: 'divineStrike' },
    'Blessed Strikes': { group: 'free', icon: 'sun', does: 'Once on each of your turns, when a creature takes damage from your cantrip or weapon attack, it takes an extra 1d8 radiant damage.', once: 'blessedStrikes' },
    'Favored Foe': { group: 'free', icon: 'eye', resource: 'Favored Foe', does: 'When you hit a creature with an attack roll, mark it as your favored foe for a minute (concentration). The first time on each of your turns you hit it, it takes extra damage. Switch it on in the attack\'s row.' },
    'Defensive Flourish': { group: 'free', icon: 'shield', resource: 'Bardic Inspiration', does: 'When you hit with a weapon attack, spend a Bardic Inspiration die: add it to the damage, and to your AC until your next turn.' },
    'Slashing Flourish': { group: 'free', icon: 'sword', resource: 'Bardic Inspiration', does: 'When you hit with a weapon attack, spend a Bardic Inspiration die: add it to the damage, and deal the roll to another creature within 5 feet.' },
    'Mobile Flourish': { group: 'free', icon: 'wind', resource: 'Bardic Inspiration', does: 'When you hit with a weapon attack, spend a Bardic Inspiration die: add it to the damage, and push the target 5 feet plus the roll.' },
    'Relentless Endurance': { group: 'free', icon: 'heart', resource: 'Relentless Endurance', does: 'When you\'re reduced to 0 hit points but not killed outright, drop to 1 hit point instead.' },
    'Lucky': { group: 'free', icon: 'clover', does: 'When you roll a 1 on the d20 for an attack, check or save, reroll it and use the new roll.' },
    'Fury of the Small': { group: 'free', icon: 'burst', resource: 'Fury of the Small', does: 'When you damage a creature larger than you, add your level to the damage.' },
    // First turn of a fight: what they do is in FIRST_TURN.
    'Dread Ambusher': { group: 'free', icon: 'eye', firstTurn: true },
    'Assassinate': { group: 'free', icon: 'skull', firstTurn: true },
    'Ambush Master': { group: 'free', icon: 'eye', firstTurn: true },
    'Surprise Attack': { group: 'free', icon: 'burst', firstTurn: true },
    // One more attack, once a turn.
    'Horde Breaker': { group: 'free', icon: 'sword', once: 'hordeBreaker', effect: 'moreAttack', does: 'Once on each of your turns, when you make a weapon attack, make another attack with the same weapon against a different creature within 5 feet of the first target (and in range).' },
    "Stalker's Flurry": { group: 'free', icon: 'sword', once: 'stalkersFlurry', effect: 'moreAttack', does: 'Once on each of your turns, when you miss with a weapon attack, make another weapon attack as part of the same action.' },
    'Rapid Strike': { group: 'free', icon: 'sword', once: 'rapidStrike', effect: 'moreAttack', does: 'Once a turn, when you take the Attack action and have advantage on an attack against a creature, give up the advantage on that roll to make one more weapon attack against it, as part of the same action.' },
    'Colossus Slayer': { group: 'free', icon: 'sword', once: 'colossus', does: 'Once a turn, when you hit a creature that\'s below its hit point maximum with a weapon attack, it takes an extra 1d8 damage. Switch it on in the attack\'s row to roll it.' },
    'Maneuvering Attack': { group: 'free' },
    'Commander\'s Strike': { group: 'bonus' },
    'Extra Attack': { skip: true }, 'Spellcasting': { skip: true }, 'Pact Magic': { skip: true }, 'Fighting Style': { skip: true },
    'Ability Score Improvement': { skip: true }, 'Ki': { skip: true }, 'Channel Divinity': { skip: true }, 'Eldritch Invocations': { skip: true },
    'Metamagic': { skip: true }, 'Combat Superiority': { skip: true }, 'Infuse Item': { skip: true }, 'Font of Magic': { skip: true },
  },

  // Features the sheet adds for a class at a level even when the rules data nests them in another
  // feature (a monk's ki options are written inside "Ki").
  BY_CLASS: [
    ['Monk', 2, ['Flurry of Blows', 'Patient Defense', 'Step of the Wind']], ['Monk', 1, ['Martial Arts']], ['Monk', 5, ['Stunning Strike']],
    ['Monk', 3, ['Deflect Missiles']], ['Monk', 4, ['Slow Fall']], ['Rogue', 1, ['Sneak Attack']], ['Rogue', 2, ['Cunning Action']],
    ['Rogue', 5, ['Uncanny Dodge']], ['Fighter', 1, ['Second Wind']], ['Fighter', 2, ['Action Surge']], ['Fighter', 9, ['Indomitable']],
    ['Barbarian', 1, ['Rage']], ['Barbarian', 2, ['Reckless Attack']], ['Paladin', 1, ['Divine Sense', 'Lay on Hands']], ['Paladin', 2, ['Divine Smite']],
    ['Bard', 1, ['Bardic Inspiration']], ['Cleric', 2, ['Channel Divinity: Turn Undead']], ['Druid', 2, ['Wild Shape']],
  ],

  // The resource a feature uses: one with its name, one whose definition names it as its feature, or
  // the Channel Divinity uses for a Channel Divinity option. A maneuver uses a superiority die.
  _featureResource(f, known) {
    if (known?.resource) return known.resource;
    if (this._resource(f.name)) return f.name;
    if (!this._resFeatureMap) {
      this._resFeatureMap = {};
      const lists = [ClassResources.CLASS_RESOURCES, ClassResources.SUBCLASS_RESOURCES, ClassResources.RACE_RESOURCES, ClassResources.FEAT_RESOURCES];
      lists.forEach(l => Object.values(l || {}).forEach(defs => (defs || []).forEach(d => { if (d?.feature) this._resFeatureMap[d.feature.toLowerCase()] = d.name; })));
    }
    const byDef = this._resFeatureMap[f.name.toLowerCase()];
    if (byDef && this._resource(byDef)) return byDef;
    // An oath's or domain's option is often named without the prefix ("Sacred Weapon"), but its
    // rules say it uses your Channel Divinity.
    const cd = /^Channel Divinity\b/i.test(f.name) || /\b(?:using|use|uses|expend|spend)\s+(?:a use of\s+|one use of\s+)?your Channel Divinity\b/i.test(f.text || '');
    if (cd && this._resource('Channel Divinity')) return 'Channel Divinity';
    if ((f.option || []).some(t => t.startsWith('MV')) && this._resource('Superiority Dice')) return 'Superiority Dice';
    return '';
  },

  _featureIcon(name, text, group) {
    const s = `${name} ${text.slice(0, 200)}`.toLowerCase();
    if (/heal|hit points|regain/.test(s)) return 'heart';
    if (/rage|fury|flame|fire/.test(s)) return 'flame';
    if (/shape|beast|wild/.test(s)) return 'paw';
    if (/inspir|song|perform/.test(s)) return 'note';
    if (/radian|divine|holy|smite|sun/.test(s)) return 'sun';
    if (/shield|ward|defen|parry|deflect|protect|dodge/.test(s)) return 'shield';
    if (/step|teleport|wind|leap|jump|fly|wings|dash/.test(s)) return 'wind';
    if (/strike|attack|blade|weapon/.test(s)) return 'sword';
    if (/see|sense|eye|sight|aware/.test(s)) return 'eye';
    return group === 'reaction' ? 'bolt' : 'star';
  },

  _featureTiles(tiles) {
    const list = [...this._featureList()];
    const names = new Set(list.map(f => f.name.toLowerCase()));
    this.BY_CLASS.forEach(([cls, level, feats]) => {
      if (this._classLevel(cls) < level) return;
      feats.forEach(n => { if (!names.has(n.toLowerCase())) { names.add(n.toLowerCase()); list.push({ name: n, text: '', from: cls, cls }); } });
    });
    const added = new Set();
    list.forEach(f => {
      const known = this.KNOWN[f.name] || this.KNOWN[f.name.replace(/\s*\(.*\)$/, '')];
      if (known?.skip) return;
      if (/^(Path|College|Circle|Oath|Way|School|Domain|Otherworldly Patron|Sacred Oath|Druid Circle|Bard College|Divine Domain|Primal Path|Martial Archetype|Monastic Tradition|Roguish Archetype|Sorcerous Origin|Arcane Tradition|Ranger Archetype|Artificer Specialist)\b/.test(f.name) && !known) return;
      const group = known?.group || this.classify(f.text) || ((f.option || []).some(t => t.startsWith('MV')) ? 'free' : '');
      if (!group) return;
      const resName = this._featureResource(f, known);
      const cost = known?.cost || 1;
      const k = f.name.toLowerCase();
      if (added.has(k)) return;
      added.add(k);
      const shortName = f.name.replace(/^Channel Divinity: /, '').replace(/\s*\(.*\)$/, '');
      const tile = {
        key: `feat:${f.name}`, kind: 'feature', group, cost: group, name: f.name, short: known?.short || shortName,
        icon: known?.icon || this._featureIcon(f.name, f.text, group),
        once: known?.once || '',
        resName,
        costNote: [resName, f.from].filter(Boolean).join(' · '),
        left: () => { const r = this._resource(resName); return r ? (this._resLeft(r) >= cost ? null : 0) : null; },
        emptyWhy: `No ${resName} left. It comes back on a ${this._restWord(this._resource(resName))}.`,
        onceUsed: () => !!known?.once && (this._turn().once || []).includes(known.once),
        active: () => (known?.effect === 'rage' && !!this._turn().lasting?.rage),
        info: () => this._featureInfo(f, known, resName, cost),
        use: () => this._useFeature(f, known, resName, cost),
      };
      const r = this._resource(resName);
      if (r) {
        const leftN = this._resLeft(r);
        tile.badge = r.max > 9 ? String(leftN) : `${leftN}/${r.max}`;
        tile.badgeTip = `${leftN} of ${r.max} ${resName} left`;
      }
      if (known?.effect === 'smite') {
        tile.left = () => ([1, 2, 3, 4, 5].some(l => Sheet._slotsLeft(l) > 0) ? null : 0);
        tile.emptyWhy = 'No spell slots left to smite with.';
      }
      // Lit on the first turn of a fight, dim after.
      if (known?.firstTurn) {
        tile.left = () => (this._turn().turn === 1 ? null : 0);
        tile.emptyWhy = 'Only on your first turn of a fight. New fight (or rolling initiative on the sheet) starts one.';
        tile.active = () => this._turn().turn === 1;
      }
      if (known?.effect === 'moreAttack') tile.blocked = () => (this._turn().attacksLeft == null ? 'Use it after a weapon attack this turn.' : '');
      tiles.push(tile);
    });
    // Limited resources that aren't a feature above, whose description says what they cost (an
    // item's power, one you added yourself).
    (CharStore.lv('resources', []) || []).forEach(r => {
      if (added.has(r.name.toLowerCase()) || tiles.some(x => x.resName === r.name)) return;
      const text = Sheet._getResourceTooltip?.(r.name) || r.desc || '';
      const group = this.classify(String(text).replace(/<[^>]+>/g, ' '));
      if (!group) return;
      added.add(r.name.toLowerCase());
      const leftN = this._resLeft(r);
      tiles.push({
        key: `res:${r.name}`, kind: 'feature', group, cost: group, name: r.label || r.name, icon: this._featureIcon(r.name, String(text), group),
        badge: r.max > 9 ? String(leftN) : `${leftN}/${r.max}`, badgeTip: `${leftN} of ${r.max} left`, costNote: `Limited resource · ${this._restWord(r)}`,
        left: () => (this._resLeft(this._resource(r.name)) > 0 ? null : 0), emptyWhy: `None left. It comes back on a ${this._restWord(r)}.`,
        info: () => `<div class="hb-text">${this._paras(String(text).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))}</div>`,
        use: () => { const undo = this._spendResource(r.name, 1); return { note: `Used one: ${this._resLeft(this._resource(r.name))} left.`, undo }; },
      });
    });
  },

  _restWord(r) {
    return !r ? 'rest' : r.refresh === 'sr' ? 'Short or Long Rest' : r.refresh === 'dawn' ? 'new dawn' : r.refresh === 'manual' ? 'refresh' : 'Long Rest';
  },

  _featureInfo(f, known, resName, cost) {
    const r = this._resource(resName);
    const uses = r ? `<p class="hb-stats"><span><b>${this._resLeft(r)}</b> of ${r.max} ${this._esc(resName)} left</span><span>Back on a ${this._restWord(r)}</span>${cost > 1 ? `<span>Costs ${cost}</span>` : ''}</p>` : '';
    let extra = '';
    if (known?.sneak) {
      const dice = CastRolls._sneakDice?.();
      if (dice) extra = `<p class="hb-stats"><span><b>${this._esc(dice)}</b> Sneak Attack</span></p>`;
    }
    const does = known?.does || (known?.firstTurn ? this.FIRST_TURN[f.name]?.does : '') || '';
    if (known?.firstTurn) extra += `<p class="hb-first">${this._turn().turn === 1 ? 'This is your first turn of the fight: it works now.' : 'Only on your first turn of a fight. Press New fight (or roll initiative on the sheet) when one starts.'}</p>`;
    const rules = f.text ? `<details class="hb-rules"${does ? '' : ' open'}><summary>Rules text</summary><div class="hb-text">${this._paras(f.text)}</div></details>` : '';
    return `${uses}${extra}${does ? `<p>${this._esc(does)}</p>` : ''}${rules}`;
  },

  _useFeature(f, known, resName, cost) {
    const r = this._resource(resName);
    if (r && this._resLeft(r) < cost) return { cancel: true };
    if (known?.firstTurn) {
      const ft = this.FIRST_TURN[f.name] || {};
      return { noSpend: true, note: ft.attack ? 'Counted for you this turn: the extra speed, and one more attack in your Attack action. That last attack adds the extra damage.' : 'It works on this turn.' };
    }
    // One more attack: after a weapon attack. Before one, the pane says so.
    if (known?.effect === 'moreAttack') {
      const t = this._turn();
      if (t.attacksLeft == null) return { cancel: true };
      t.attacksLeft = Math.max(0, t.attacksLeft) + 1;
      return { note: 'One more attack: use a weapon tile for it.' };
    }
    // Lay on Hands spends what you choose from its pool, not one use.
    if (known?.effect === 'layOnHands') return this._layOnHandsOutcome();
    const undo = resName && r ? this._spendResource(resName, cost) : null;
    const leftNow = r ? this._resLeft(this._resource(resName)) : null;
    const usedNote = r ? `${cost > 1 ? `${cost} ` : ''}${resName} spent: ${leftNow} left.` : '';
    const t = this._turn();
    const effect = known?.effect;
    if (effect === 'surge') {
      t.actions++;
      return { note: `${usedNote} You have one more action this turn.`, undo };
    }
    if (effect === 'rage') {
      t.lasting = { ...(t.lasting || {}), rage: true };
      return { note: `${usedNote} You're raging.`, undo };
    }
    if (effect === 'reckless') { this._setFlag('reckless'); return { note: 'Reckless: your Strength melee attacks this turn have advantage.', undo }; }
    if (effect === 'dodge') { this._setFlag('dodge'); return { note: `${usedNote} You're dodging until your next turn.`, undo }; }
    // Second Wind heals only you: it's rolled and healed at once.
    if (effect === 'secondWind') {
      const expr = `1d10+${this._classLevel('Fighter') || 1}`;
      if (Dice.manual) return { note: `${usedNote} Roll ${expr}, and heal that much with the sheet's Heal button.`, undo };
      const r = Dice.rollDamageString(expr);
      if (!r || r.total === undefined) return { note: usedNote, undo };
      Dice.showResult('Second Wind: healing', r);
      const hpBefore = CharStore.lv('hpCurrent', 0);
      Sheet._applyHeal?.(r.total);
      return { note: `${usedNote} You roll ${r.total} and regain that many hit points.`, undo: () => { undo?.(); this._restoreHp(hpBefore); } };
    }
    if (effect === 'smite') { CastRolls.openSmite?.(); return { noSpend: true, note: 'Pick the slot to spend in the smite window.' }; }
    if (effect === 'cunning' || effect === 'step') {
      const opts = effect === 'cunning' ? [['dash', 'Dash'], ['disengage', 'Disengage'], ['hide', 'Hide']] : [['dash', 'Dash'], ['disengage', 'Disengage']];
      return { note: `${usedNote} Which one?`, undo, buttons: opts.map(([k, label]) => ({ label, once: false, run: () => { this._quick(k); return { note: `${label}, as a bonus action.` }; } })) };
    }
    if (known?.sneak) return { note: 'Switch on Sneak Attack in the attack\'s row (the ✦ column), and the damage roll adds it.', undo };
    return { note: usedNote || 'Used.', undo };
  },

  // Puts the hit points back as they were (for Undo).
  _restoreHp(hp) {
    CharStore.sv('hpCurrent', hp);
    const el = document.getElementById('hpCurrent');
    if (el) { el.value = hp; el.dispatchEvent(new Event('change')); }
    Sheet._refreshHpBar?.();
  },

  // How many points to spend from the pool, then whether they heal you.
  _layOnHandsOutcome() {
    const left = this._resLeft(this._resource('Lay on Hands')) || 0;
    const undos = [];
    const amounts = [...new Set([1, 5, 10, left])].filter(n => n > 0 && n <= left).sort((a, b) => a - b);
    return {
      note: `${left} points in your pool. How many do you spend?`,
      undo: () => undos.splice(0).reverse().forEach(u => u?.()),
      buttons: amounts.map(n => ({ label: n === left && n > 10 ? `All ${n}` : `${n} point${n > 1 ? 's' : ''}`, run: () => {
        undos.push(this._spendResource('Lay on Hands', n));
        this._result.buttons = [{ label: `Heal myself ${n}`, primary: true, once: true, run: () => {
          const hpBefore = CharStore.lv('hpCurrent', 0);
          Sheet._applyHeal?.(n);
          undos.push(() => this._restoreHp(hpBefore));
          return { note: `Healed you ${n} hit points.` };
        } }];
        return { note: `Spent ${n} from Lay on Hands: ${this._resLeft(this._resource('Lay on Hands'))} left. Heal someone you touch, or yourself.` };
      } })),
    };
  },

  // Dash, Disengage and Hide, whether by action or bonus action.
  _quick(kind) {
    const t = this._turn();
    if (kind === 'dash') t.dashes++;
    if (kind === 'disengage') this._setFlag('disengage');
    if (kind === 'hide') { this._setFlag('hidden'); this._rollSkill('stealth'); }
    this._saveTurn();
  },

  // ---------- The basics everyone has ----------

  BASICS: [
    { id: 'dash', group: 'action', name: 'Dash', icon: 'dash', does: 'Gain extra movement this turn, as much as your speed (after any changes to it).' },
    { id: 'disengage', group: 'action', name: 'Disengage', icon: 'disengage', does: 'For the rest of the turn, moving out of an enemy\'s reach doesn\'t give it an opportunity attack.' },
    { id: 'dodge', group: 'action', name: 'Dodge', icon: 'dodge', does: 'Until your next turn, attacks against you have disadvantage if you can see the attacker, and you make Dexterity saves with advantage. You lose this if you\'re incapacitated or your speed drops to 0.' },
    { id: 'help', group: 'action', name: 'Help', icon: 'help', does: 'An ally gets advantage on the next ability check for a task you help with. Or, distract a creature within 5 feet of you: the next attack an ally makes against it before your next turn has advantage.' },
    { id: 'hide', group: 'action', name: 'Hide', icon: 'hide', does: 'Make a Dexterity (Stealth) check. You need to be out of sight (heavy cover, darkness): you can\'t hide from a creature that sees you clearly. Attacking or making noise gives you away.' },
    { id: 'ready', group: 'action', name: 'Ready', icon: 'ready', does: 'Choose a trigger and what you\'ll do: an action or a move. If the trigger happens before your next turn, use your reaction to do it, or ignore it. A readied spell is cast now and held with concentration; its slot is spent even if you never let it go.' },
    { id: 'search', group: 'action', name: 'Search', icon: 'search', does: 'Look for something: a Wisdom (Perception) check to spot it, or an Intelligence (Investigation) check to work it out.' },
    { id: 'object', group: 'action', name: 'Use an Object', icon: 'potion', does: 'Use something that needs your action: drink a potion, light a torch, pull a lever. Drawing a weapon or opening a door as part of your move or action is free, once a turn.' },
    { id: 'grapple', group: 'action', cost: 'attack', name: 'Grapple', icon: 'grapple', does: 'In place of one attack: with a free hand, make a Strength (Athletics) check against the target\'s Athletics or Acrobatics. If you win, its speed is 0 until it escapes. It can be at most one size larger than you. Moving it drags it at half your speed.' },
    { id: 'shove', group: 'action', cost: 'attack', name: 'Shove', icon: 'shove', does: 'In place of one attack: make a Strength (Athletics) check against the target\'s Athletics or Acrobatics. If you win, knock it prone or push it 5 feet away. It can be at most one size larger than you.' },
    { id: 'opportunity', group: 'reaction', name: 'Opportunity Attack', icon: 'eye', does: 'When a creature you can see moves out of your reach, make one melee attack against it, just before it leaves. A creature that Disengages, or is moved without using its own movement, doesn\'t give you one.' },
    { id: 'readied', group: 'reaction', name: 'Readied Action', icon: 'bolt', does: 'When the trigger you chose happens, take the action you readied (or move).' },
    { id: 'interact', group: 'free', name: 'Interact', icon: 'hand', does: 'One easy interaction with an object, as part of your move or action: draw or sheathe a weapon, open a door, pick up a dropped item, hand something over. A second one in a turn takes your action.', once: 'interact' },
    { id: 'stand', group: 'free', name: 'Stand Up', icon: 'stand', does: 'Get up from prone. It costs half your speed, and you can\'t if you don\'t have that much movement left.' },
  ],

  _basicTiles(tiles) {
    const prone = (() => { try { return Sheet._activeConditions().includes('Prone'); } catch { return false; } })();
    const potions = (CharStore.lv('inventory', []) || []).filter(i => /^potion\b|\bpotion of\b|\belixir\b/i.test(i.name || '') || String(i.typeCode || '').toUpperCase() === 'P');
    this.BASICS.forEach(b => {
      if (b.id === 'stand' && !prone) return;
      if (b.id === 'readied' && !this._hasFlag('ready')) return;
      const tile = {
        key: `basic:${b.id}`, kind: 'basic', group: b.group, cost: b.cost || b.group, name: b.name, icon: b.icon, once: b.once || '',
        haste: this.HASTE_BASICS.includes(b.id),
        verb: b.id === 'opportunity' ? 'Choose a weapon' : 'Use it',
        onceUsed: () => !!b.once && (this._turn().once || []).includes(b.once),
        active: () => ['dodge', 'disengage', 'help', 'ready'].includes(b.id) && this._hasFlag(b.id),
        info: () => `<p>${this._esc(b.does)}</p>${this._basicExtra(b, potions)}`,
        use: () => this._useBasic(b),
      };
      if (b.id === 'object' && potions.length) tile.badge = String(potions.reduce((n, p) => n + (parseInt(p.qty) || 1), 0)), tile.badgeTip = 'potions carried';
      tiles.push(tile);
    });
  },

  _basicExtra(b, potions) {
    if (b.id === 'object' && potions.length) return `<p class="hb-rule">You carry: ${potions.map(p => `${this._esc(p.name)}${(parseInt(p.qty) || 1) > 1 ? ` ×${parseInt(p.qty)}` : ''}`).join(', ')}.</p>`;
    if (b.id === 'grapple' || b.id === 'shove') {
      const v = document.getElementById('skill-athletics')?.textContent || '';
      return v ? `<p class="hb-stats"><span><b>${this._esc(v)}</b> Athletics</span></p>` : '';
    }
    if (b.id === 'hide') { const v = document.getElementById('skill-stealth')?.textContent || ''; return v ? `<p class="hb-stats"><span><b>${this._esc(v)}</b> Stealth</span></p>` : ''; }
    if (b.id === 'dash') return `<p class="hb-stats"><span>+<b>${this._speed()}</b> ft. this turn</span></p>`;
    if (b.id === 'stand') return `<p class="hb-stats"><span><b>${Math.floor(this._uprightSpeed() / 2)}</b> ft. of movement</span></p>`;
    return '';
  },

  _useBasic(b) {
    const t = this._turn();
    switch (b.id) {
      case 'dash': this._quick('dash'); return { note: `+${this._speed()} ft. of movement this turn.` };
      case 'disengage': this._quick('disengage'); return { note: 'Moving away won\'t provoke opportunity attacks this turn.' };
      case 'dodge': this._setFlag('dodge'); return { note: 'Dodging until your next turn.' };
      case 'help': this._setFlag('help'); return { note: 'Your ally has advantage on their next check or attack, as chosen.' };
      case 'ready': this._setFlag('ready'); return { note: 'Say what will trigger it, and what you\'ll do. When it happens, use the Readied Action tile (your reaction).' };
      case 'hide': this._quick('hide'); return { note: 'Rolled Stealth. Creatures look for you with Perception (or their passive Perception).' };
      case 'search': return { note: 'Which check?', buttons: [{ label: 'Perception', primary: true, run: () => { this._rollSkill('perception'); return null; } }, { label: 'Investigation', run: () => { this._rollSkill('investigation'); return null; } }] };
      case 'grapple':
      case 'shove': this._rollSkill('athletics'); return { note: `Rolled Athletics. The target rolls Athletics or Acrobatics; the higher wins (a tie keeps things as they are).` };
      case 'opportunity': {
        const rows = this._attackRows().filter(tr => this._rowFacts(tr).melee);
        if (!rows.length) return { note: 'You need a melee weapon in your attacks (or make an unarmed strike).', buttons: [{ label: 'Unarmed strike', run: () => { this._unarmedTile().use(); return null; } }] };
        return { note: 'Attack with which weapon?', buttons: rows.map(tr => {
          const f = this._rowFacts(tr);
          return { label: `${f.name} ${f.toHit}`, primary: true, run: () => { this._rollRowAttack(tr); this._result.buttons = [this._damageButton(tr)]; return { note: `Rolled ${f.name}. On a hit, roll its damage.` }; } };
        }) };
      }
      case 'readied': this._setFlag('ready', false); return { note: 'Do what you readied now.' };
      case 'stand': {
        const speed = this._uprightSpeed();
        const half = Math.floor(speed / 2);
        if (!speed) return { note: 'Your speed is 0, so you can\'t stand up.' };
        if (speed * (1 + t.dashes) - t.moved < half) return { note: `Standing up takes ${half} ft. of movement, and you don't have that much left this turn.` };
        t.moved += half;
        const had = CharStore.lv('conditions', []) || [];
        const redraw = () => { Sheet._renderConditions?.(); Sheet.recalcAll?.(); Sheet.applyConditionEffects?.(); };
        CharStore.sv('conditions', had.filter(c => c !== 'Prone'));
        redraw();
        return { note: `You stand up, using ${half} ft. of movement. Prone is off.`, undo: () => { CharStore.sv('conditions', had); redraw(); } };
      }
      default: return { note: '' };
    }
  },
};
