/* =============================================
   COMBO - a dropdown for typed fields with suggestions, and for menus
   Race, background, alignment and an attack's weapon keep their list of choices in a <datalist>,
   named by data-combo. The browser's own popup for a datalist can't be styled, so this draws the
   list instead: filtered by what's typed, with arrow keys, Enter and Escape, and a tap or click.
   A read-only field marked data-combo-pick is chosen, not typed: a tap opens the whole list.
   A <select> marked data-combo-select opens the same list in place of the browser's own menu.
   Before the list opens, its field gets a "comboopen" event, so a page can bring its options
   up to date (an option's data-label is shown in place of its text, and data-note beside it).
   ============================================= */
'use strict';

const Combo = {
  _pop: null,
  _input: null,
  _items: [],
  _active: -1,

  init() {
    if (this._wired) return;
    this._wired = true;
    document.addEventListener('focusin', e => {
      const input = e.target.closest?.('input[data-combo]');
      if (!input) return;
      delete input._comboPicked;
      if (this._usable(input)) this.open(input);
    });
    // A click on the field it's in (after Escape closed it) opens it again.
    document.addEventListener('click', e => {
      const input = e.target.closest?.('input[data-combo]');
      if (input && input === document.activeElement && !this._pop && this._usable(input)) this.open(input);
    });
    // Typing narrows the list (and opens it, if focus came without a focus event).
    document.addEventListener('input', e => {
      if (this._picking) return;
      if (e.target === this._input && !this._isSelect(e.target)) { this._active = -1; this.render(); return; }
      const input = e.target.closest?.('input[data-combo]');
      if (input && input === document.activeElement && !input.disabled && !input.readOnly) this.open(input);
    });
    // A menu: a press opens this list instead of the browser's (and closes it, pressed again).
    document.addEventListener('mousedown', e => {
      const sel = e.target.closest?.('select[data-combo-select]');
      if (!sel || e.button !== 0) return;
      e.preventDefault();
      this._toggleSelect(sel);
    }, true);
    // On a touch screen the browser's menu opens at the end of the tap, so the tap is taken there.
    // A finger that moved was scrolling the page.
    document.addEventListener('touchstart', e => {
      const t = e.touches[0];
      this._touch = t ? { x: t.clientX, y: t.clientY } : null;
    }, { passive: true, capture: true });
    document.addEventListener('touchend', e => {
      const sel = e.target.closest?.('select[data-combo-select]');
      const t = e.changedTouches[0];
      if (!sel || !t || !this._touch || Math.hypot(t.clientX - this._touch.x, t.clientY - this._touch.y) > 10) return;
      e.preventDefault();
      this._toggleSelect(sel);
    }, { passive: false, capture: true });
    document.addEventListener('keydown', e => this._key(e), true);
    document.addEventListener('focusout', e => {
      if (e.target !== this._input) return;
      setTimeout(() => { if (this._input && document.activeElement !== this._input) this.close(); }, 150);
    });
    document.addEventListener('pointerdown', e => {
      if (this._pop && !this._pop.contains(e.target) && e.target !== this._input) this.close();
    }, true);
    window.addEventListener('resize', () => this._place());
    document.addEventListener('scroll', e => { if (this._pop && !this._pop.contains(e.target)) this._place(); }, true);
    // A pick already sent its change; the browser's own one, when the field then loses focus, isn't sent again.
    document.addEventListener('change', e => {
      const input = e.target;
      if (!e.isTrusted || input?._comboPicked === undefined) return;
      const same = input._comboPicked === input.value;
      delete input._comboPicked;
      if (same) e.stopImmediatePropagation();
    }, true);
  },

  _isSelect(el) { return el?.tagName === 'SELECT'; },

  // A field it serves: one you can type in, a read-only one that's picked from the list, or a menu.
  _usable(input) {
    if (this._isSelect(input)) return !input.disabled;
    return !input.disabled && (!input.readOnly || input.hasAttribute('data-combo-pick'));
  },

  _toggleSelect(sel) {
    if (!this._usable(sel)) return;
    if (document.activeElement !== sel) sel.focus({ preventScroll: true });
    if (this._input === sel && this._pop) this.close();
    else this.open(sel);
  },

  _options(input) {
    if (this._isSelect(input)) {
      return [...input.options]
        .filter(o => !o.hidden)
        .map(o => ({ value: o.value, label: o.dataset.label || o.textContent.trim(), note: o.dataset.note || '', disabled: o.disabled }));
    }
    const list = document.getElementById(input.dataset.combo);
    if (!list) return [];
    return [...list.options]
      .map(o => ({ value: o.value, label: o.value, note: o.label && o.label !== o.value ? o.label : '' }))
      .filter(o => o.value);
  },

  open(input) {
    if (this._input !== input) this.close();
    this._input = input;
    this._active = -1;
    input.dispatchEvent(new CustomEvent('comboopen', { bubbles: true }));
    if (!this._pop) {
      const pop = document.createElement('div');
      pop.className = 'combo-pop';
      pop.id = 'combo-pop';
      pop.setAttribute('role', 'listbox');
      // Keeps the field focused while a choice is pressed; the choice is taken on the click.
      pop.addEventListener('mousedown', e => e.preventDefault());
      pop.addEventListener('click', e => {
        const opt = e.target.closest('.combo-opt');
        if (opt) this.pick(parseInt(opt.dataset.i));
      });
      document.body.appendChild(pop);
      this._pop = pop;
    }
    if (this._isSelect(input)) {
      // A menu starts on its current choice.
      this._pop.classList.add('is-menu');
      this._active = this._options(input).findIndex(o => o.value === input.value);
    } else {
      input.setAttribute('role', 'combobox');
      input.setAttribute('aria-autocomplete', 'list');
    }
    input.setAttribute('aria-controls', 'combo-pop');
    input.setAttribute('aria-expanded', 'true');
    this.render();
  },

  render() {
    const input = this._input;
    if (!input || !this._pop) return;
    const menu = this._isSelect(input);
    const all = this._options(input);
    // What's typed narrows the list, unless it's one of the choices already (or the field is only
    // picked from, or a menu): then all are offered.
    const q = menu || input.readOnly ? '' : input.value.trim().toLowerCase();
    const exact = all.some(o => o.value.toLowerCase() === q);
    this._items = !q || exact ? all : all.filter(o => o.value.toLowerCase().includes(q) || o.note.toLowerCase().includes(q));
    if (!this._items.length) { this._pop.hidden = true; input.setAttribute('aria-expanded', 'false'); return; }
    this._pop.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const mark = s => {
      if (!q || exact) return esc(s);
      const at = s.toLowerCase().indexOf(q);
      return at < 0 ? esc(s) : `${esc(s.slice(0, at))}<b>${esc(s.slice(at, at + q.length))}</b>${esc(s.slice(at + q.length))}`;
    };
    const current = menu ? input.value : input.value.trim().toLowerCase();
    this._pop.innerHTML = this._items.map((o, i) => {
      const cls = ['combo-opt'];
      if (i === this._active) cls.push('is-active');
      if (menu ? o.value === current : o.value.toLowerCase() === current) cls.push('is-current');
      if (/^✕/.test(o.label)) cls.push('is-danger');
      if (o.disabled) cls.push('is-disabled');
      return `<div class="${cls.join(' ')}" role="option" id="combo-opt-${i}" data-i="${i}" aria-selected="${i === this._active}"${o.disabled ? ' aria-disabled="true"' : ''}><span class="combo-opt-text">${mark(o.label)}</span>${o.note ? `<small class="combo-opt-note">${esc(o.note)}</small>` : ''}</div>`;
    }).join('');
    if (this._active >= 0) input.setAttribute('aria-activedescendant', `combo-opt-${this._active}`);
    else input.removeAttribute('aria-activedescendant');
    this._place();
    this._pop.querySelector('.is-active, .is-current')?.scrollIntoView({ block: 'nearest' });
  },

  // Under the field (or over it, when there's more room there). A typed field's list is at least
  // as wide as the field's box; a menu's, as the menu itself.
  _place() {
    const input = this._input, pop = this._pop;
    if (!input || !pop || pop.hidden) return;
    const menu = this._isSelect(input);
    const box = (menu ? input : (input.closest('.info-field, td') || input)).getBoundingClientRect();
    const below = innerHeight - box.bottom - 8, above = box.top - 8;
    const up = below < 180 && above > below;
    pop.style.maxHeight = `${Math.max(120, Math.min(320, up ? above : below) - 6)}px`;
    const width = Math.min(Math.max(box.width, menu ? 180 : 220), innerWidth - 16);
    pop.style.width = `${width}px`;
    pop.style.left = `${Math.max(8, Math.min(box.left, innerWidth - width - 8))}px`;
    pop.style.top = up ? '' : `${box.bottom + 6}px`;
    pop.style.bottom = up ? `${innerHeight - box.top + 6}px` : '';
    pop.classList.toggle('is-up', up);
  },

  pick(i) {
    const o = this._items[i];
    const input = this._input;
    if (!o || !input || o.disabled) return;
    const menu = this._isSelect(input);
    const changed = input.value !== o.value;
    input.value = o.value;
    if (!menu) input._comboPicked = o.value;
    this.close();
    this._picking = true;
    try {
      if (!menu || changed) {
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } finally { this._picking = false; }
    // A menu keeps the focus, for the keyboard; a typed field lets it go, so the list stays shut.
    if (!menu) input.blur();
  },

  close() {
    this._pop?.remove();
    this._pop = null;
    if (this._input) {
      this._input.setAttribute('aria-expanded', 'false');
      this._input.removeAttribute('aria-activedescendant');
    }
    this._input = null;
    this._items = [];
    this._active = -1;
  },

  // The next choice that can be taken, going one way or the other from the one lit.
  _step(dir) {
    const n = this._items.length;
    let i = this._active;
    for (let k = 0; k < n; k++) {
      i = i < 0 ? (dir > 0 ? 0 : n - 1) : (i + dir + n) % n;
      if (!this._items[i].disabled) return i;
    }
    return this._active;
  },

  _key(e) {
    if (!this._input || e.target !== this._input) {
      // A field only picked from opens on Enter, Space or the down arrow; a menu on those, the up
      // arrow, and Alt with the down arrow (the browser's own keys for its menu).
      const pickInput = e.target.closest?.('input[data-combo-pick]');
      if (pickInput && pickInput.readOnly && !this._pop && ['Enter', ' ', 'ArrowDown'].includes(e.key) && this._usable(pickInput)) { e.preventDefault(); this.open(pickInput); }
      const sel = e.target.closest?.('select[data-combo-select]');
      if (sel && !this._pop && ['Enter', ' ', 'ArrowDown', 'ArrowUp', 'F4'].includes(e.key) && this._usable(sel)) { e.preventDefault(); this.open(sel); }
      return;
    }
    const menu = this._isSelect(this._input);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!this._pop) { e.preventDefault(); this.open(this._input); return; }
      if (!this._items.length) return;
      e.preventDefault();
      this._active = this._step(e.key === 'ArrowDown' ? 1 : -1);
      this.render();
    } else if ((e.key === 'Enter' || (menu && e.key === ' ')) && this._pop && this._active >= 0) {
      e.preventDefault();
      this.pick(this._active);
    } else if (e.key === 'Escape' && this._pop) {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    } else if (e.key === 'Tab') {
      this.close();
    } else if (menu && e.key.length === 1 && this._pop) {
      // A letter goes to the next choice that starts with it.
      e.preventDefault();
      const letter = e.key.toLowerCase();
      const n = this._items.length;
      for (let k = 1; k <= n; k++) {
        const i = (this._active + k + n) % n;
        if (!this._items[i].disabled && this._items[i].label.toLowerCase().startsWith(letter)) { this._active = i; this.render(); break; }
      }
    }
  },
};

Combo.init();
