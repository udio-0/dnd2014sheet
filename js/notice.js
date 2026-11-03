/* =============================================
   APP NOTICE - persistent warning banner
   For problems the user must see: missing rules
   data, browser storage full, etc.
   ============================================= */
'use strict';

window.AppNotice = {
  // Shows (or replaces) the notice with this key. Message is plain text.
  show(key, message, actionLabel, onAction) {
    const host = document.getElementById('app-notices');
    if (!host) return;
    this.clear(key);
    const el = document.createElement('div');
    el.className = 'app-notice';
    el.dataset.noticeKey = key;
    el.setAttribute('role', 'alert');

    const text = document.createElement('span');
    text.className = 'app-notice-text';
    text.textContent = message;
    el.appendChild(text);

    if (actionLabel) {
      const action = document.createElement('button');
      action.className = 'btn btn-sm';
      action.textContent = actionLabel;
      action.addEventListener('click', onAction);
      el.appendChild(action);
    }

    const close = document.createElement('button');
    close.className = 'btn btn-sm';
    close.textContent = 'Dismiss';
    close.addEventListener('click', () => el.remove());
    el.appendChild(close);

    host.appendChild(el);
  },

  clear(key) {
    document.querySelector(`#app-notices [data-notice-key="${key}"]`)?.remove();
  },
};
