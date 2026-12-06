/* =============================================
   UI - menus and folds that survive the sheet being rebuilt
   Listeners sit on the document, so a fresh copy of the sheet needs no wiring.
   ============================================= */
'use strict';

window.UI = {
  _closeMenu(menu) {
    menu.classList.remove('open');
    menu.querySelector('[aria-haspopup]')?.setAttribute('aria-expanded', 'false');
    menu.querySelectorAll('.theme-panel.open, .roll-log-panel.open').forEach(p => p.classList.remove('open'));
  },

  _setConditionPicker(open) {
    const picker = document.getElementById('conditions-picker');
    const btn = document.getElementById('btn-conditions-open');
    if (!picker || !btn) return;
    picker.hidden = !open;
    btn.textContent = open ? 'Done' : 'Add';
    btn.setAttribute('aria-expanded', String(open));
  },

  // Captured so a control that stops its click can't leave a menu hanging open.
  _onClickCapture(e) {
    const target = e.target;
    const toggle = target.closest('.more-menu > [aria-haspopup]');
    const inMenu = target.closest('.more-menu');
    document.querySelectorAll('.more-menu.open').forEach(menu => {
      if (menu !== inMenu) this._closeMenu(menu);
    });
    if (toggle) {
      const menu = toggle.parentElement;
      if (menu.classList.contains('open')) this._closeMenu(menu);
      else { menu.classList.add('open'); toggle.setAttribute('aria-expanded', 'true'); }
      return;
    }
    // Items that do their job straight away close the menu. Appearance and
    // Roll History open a panel, so the menu stays until the panel is done with.
    if (inMenu && target.closest('#btn-export-pdf, #btn-report-bug, #home-more-panel .more-item')) {
      this._closeMenu(inMenu);
    }

    if (!target.closest('#conditions-box')) this._setConditionPicker(false);
  },

  _onClick(e) {
    const details = e.target.closest('.char-details-toggle');
    if (details) {
      const open = details.closest('.char-header').classList.toggle('details-open');
      details.setAttribute('aria-expanded', String(open));
      details.textContent = open ? 'Less' : 'Details';
      return;
    }
    // A header field drawn as a chip: a click anywhere on it goes to its box. (Not a click on a
    // button of its own, like XP's +, or in the card that opens.)
    const chip = e.target.closest('.char-header .info-field-more');
    if (chip && !e.target.closest('input, button, select, .xp-add-pop')) chip.querySelector('input')?.focus();
    if (e.target.closest('#btn-conditions-open')) {
      this._setConditionPicker(document.getElementById('conditions-picker').hidden);
    }
  },

  // The printed sheet keeps AC and HP in its centre column.
  _printLayout(printing) {
    const grid = document.querySelector('.combat-grid');
    const centre = document.querySelector('.col-center');
    if (!grid || !centre) return;
    if (printing && grid.parentElement !== centre) {
      this._gridHome = grid.nextElementSibling;
      centre.prepend(grid);
    } else if (!printing && this._gridHome) {
      this._gridHome.before(grid);
      this._gridHome = null;
    }
  },

  // A window's backdrop closes it on a click. But selecting text in a field and letting go past the
  // window's edge sends the browser's click to the backdrop too (it's the nearest element holding
  // both ends of the drag), and the work in the window was lost. So a click counts on a backdrop
  // only when the press and the release were both on it.
  _press: null,
  _release: null,
  _isBackdrop(el) {
    if (!(el instanceof Element) || el === document.body || el === document.documentElement) return false;
    if (getComputedStyle(el).position !== 'fixed') return false;
    const r = el.getBoundingClientRect(), view = document.documentElement;
    return r.width >= view.clientWidth * 0.95 && r.height >= view.clientHeight * 0.95;
  },
  _onBackdropClick(e) {
    const { _press: press, _release: release } = this;
    this._press = this._release = null;
    // A click from the keyboard has no press, and goes through.
    if (!press || (press === e.target && release === e.target)) return;
    if (this._isBackdrop(e.target)) { e.stopImmediatePropagation(); e.preventDefault(); }
  },

  init() {
    Icons.mount();
    window.addEventListener('pointerdown', e => { this._press = e.target; this._release = null; }, true);
    window.addEventListener('pointerup', e => { this._release = e.target; }, true);
    window.addEventListener('click', e => this._onBackdropClick(e), true);
    document.addEventListener('click', e => this._onClickCapture(e), true);
    document.addEventListener('click', e => this._onClick(e));
    window.addEventListener('beforeprint', () => this._printLayout(true));
    window.addEventListener('afterprint', () => this._printLayout(false));
  },
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => UI.init());
else UI.init();
