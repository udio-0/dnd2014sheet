/* =============================================
   ICONS - one line-drawn set, coloured by the text around it
   ============================================= */
'use strict';

window.Icons = {
  _paths: {
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.4 8-8 9-4.6-1-8-4-8-9V6z"/>',
    pin: '<path d="M12 22s7-6.6 7-12a7 7 0 1 0-14 0c0 5.4 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
    swords: '<path d="M4 4l12 12M4 4h4M4 4v4M13 19l6-6M17 17l3 3"/><path d="M20 4L8 16M20 4h-4M20 4v4M5 13l6 6M7 17l-3 3"/>',
    sword: '<path d="M20 4h-5L6 13l5 5 9-9zM4 20l4-4M5 14l5 5"/>',
    bag: '<path d="M6 9a6 6 0 0 1 12 0v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z"/><path d="M9 21v-6h6v6M9 5.500V4a3 3 0 0 1 6 0v1.500"/>',
    calendar: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
    scroll: '<path d="M8 4h10a2 2 0 0 1 2 2v12a3 3 0 0 1-3 3H8a3 3 0 0 0 3-3V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v3h7"/><path d="M14 9h3M14 13h3"/>',
    landmark: '<path d="M3 10l9-6 9 6zM5 10v8M10 10v8M14 10v8M19 10v8M4 18h16M3 21h18"/>',
    book: '<path d="M12 6c-2-1.500-5-2-9-2v15c4 0 7 .5 9 2 2-1.500 5-2 9-2V4c-4 0-7 .5-9 2zM12 6v15"/>',
    exportFile: '<path d="M12 15V4M8 8l4-4 4 4"/><path d="M5 14v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    folderOpen: '<path d="M3 18V7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v1"/><path d="M3 18l2.500-7a2 2 0 0 1 1.900-1H21l-2.600 8.600A2 2 0 0 1 16.500 20H5a2 2 0 0 1-2-2z"/>',
    note: '<path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M9 7V4h6v3"/>',
    heart: '<path d="M12 20s-8-5-8-11a4.500 4.500 0 0 1 8-2.800A4.500 4.500 0 0 1 20 9c0 6-8 11-8 11z"/>',
    bug: '<rect x="8" y="8" width="8" height="12" rx="4"/><path d="M9 8a3 3 0 0 1 6 0M4 6l4 3M20 6l-4 3M3 13h5M21 13h-5M4 20l4-3M20 20l-4-3"/>',
    history: '<path d="M4 12a8 8 0 1 0 2.600-5.900L4 8"/><path d="M4 4v4h4M12 8v4l3 2"/>',
    palette: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    save: '<path d="M5 3h11l4 4v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 1-2z"/><path d="M8 3v5h7V3M8 21v-6h8v6"/>',
    sparkles: '<path d="M11 3l1.800 5.200L18 10l-5.200 1.800L11 17l-1.800-5.200L4 10l5.200-1.800zM19 15l.8 2.200L22 18l-2.200.8L19 21l-.8-2.200L16 18l2.200-.8z"/>',
    star: '<path d="M12 3l2.700 5.600 6.300.9-4.500 4.400 1 6.100-5.500-2.900L6.500 20l1-6.100L3 9.500l6.300-.9z"/>',
    castle: '<path d="M4 21V6h3v3h3V6h4v3h3V6h3v15zM10 21v-5a2 2 0 0 1 4 0v5"/>',
    dice: '<path d="M12 2.500l8.500 5v9l-8.500 5-8.500-5v-9z"/><path d="M12 7.500l4.500 7.500h-9zM12 2.500v5M3.500 7.500l8.500 0M20.500 7.500H12M7.500 15l-4 1.500M16.500 15l4 1.500M7.500 15L12 21.500 16.500 15"/>',
  },

  html(name) {
    const inner = this._paths[name];
    if (!inner) return '';
    return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  },

  // Fills every [data-icon] placeholder inside root.
  mount(root = document) {
    root.querySelectorAll('[data-icon]').forEach(el => {
      if (!el.firstElementChild) el.innerHTML = this.html(el.dataset.icon);
    });
  },
};
