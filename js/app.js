/* =============================================
   APP BOOTSTRAP
   Initializes router, loads data, coordinates modules
   ============================================= */
'use strict';

// Blur any datalist input after a selection is made, app-wide
document.addEventListener('change', e => {
  if (e.target.tagName === 'INPUT' && e.target.getAttribute('list')) e.target.blur();
});

(function () {
  // ---- THEME ----
  // Each theme defines ALL CSS custom properties to ensure consistent contrast.
  // Roles: --red=primary accent/header bg, --gold=secondary accent/logo,
  //        --gold-light=text ON the dark topbar, --ink=main text ON parchment bg,
  //        --ink-light=secondary text, --ink-faint=placeholders/disabled.
  const THEMES = {
    // ===== LIGHT THEMES =====
    // 4 core colors: bg (card), accent (topbar/header), gold (secondary accent), ink (text)
    // Rules: topbar-bg=accent, tab-bar=accent darkened, body-bg=accent very dark, border=gold muted
    parchment: { dark: false, label: 'Parchment', bg: '#FDF1DC', accent: '#58180D',
      vars: {
        '--red':'#58180D', '--red-accent':'#8B2A1A',
        '--gold':'#C9AD6A', '--gold-light':'#E8D5A3', '--gold-dark':'#8B7240',
        '--parchment':'#FDF1DC', '--parchment-dk':'#EDE0C8',
        '--ink':'#1A1208', '--ink-light':'#3D2B18', '--ink-faint':'#8B7355',
        '--white':'#FFFFFF', '--border':'#C4A87A',
        '--body-bg':'#2C1810', '--topbar-bg':'#58180D', '--tab-bar-bg':'#3B1108',
        '--combat-border':'#58180D', '--input-bg':'#FDF1DC',
        '--ac-bg':'#FFFFFF', '--ac-hover':'#FDF1DC',
      }},
    ivory: { dark: false, label: 'Ivory', bg: '#F6F8FF', accent: '#1B3A6B',
      vars: {
        '--red':'#1B3A6B', '--red-accent':'#2E5A9B',
        '--gold':'#9B7A28', '--gold-light':'#D8BC70', '--gold-dark':'#7A5C18',
        '--parchment':'#F6F8FF', '--parchment-dk':'#E8ECF8',
        '--ink':'#080A18', '--ink-light':'#1E2A48', '--ink-faint':'#6070A0',
        '--white':'#FFFFFF', '--border':'#A8B8D8',
        '--body-bg':'#0A1228', '--topbar-bg':'#1B3A6B', '--tab-bar-bg':'#102048',
        '--combat-border':'#1B3A6B', '--input-bg':'#F6F8FF',
        '--ac-bg':'#FFFFFF', '--ac-hover':'#EEF0FF',
      }},
    sage: { dark: false, label: 'Sage', bg: '#F2F8EE', accent: '#1E4A1A',
      vars: {
        '--red':'#1E4A1A', '--red-accent':'#2E6828',
        '--gold':'#7A8830', '--gold-light':'#C8D080', '--gold-dark':'#5A6020',
        '--parchment':'#F2F8EE', '--parchment-dk':'#E0ECD8',
        '--ink':'#060E06', '--ink-light':'#183018', '--ink-faint':'#507050',
        '--white':'#FFFFFF', '--border':'#A0C098',
        '--body-bg':'#0A1A08', '--topbar-bg':'#1E4A1A', '--tab-bar-bg':'#143210',
        '--combat-border':'#1E4A1A', '--input-bg':'#F2F8EE',
        '--ac-bg':'#FFFFFF', '--ac-hover':'#E8F4E0',
      }},
    rose: { dark: false, label: 'Rose', bg: '#FFF0F6', accent: '#6A1040',
      vars: {
        '--red':'#6A1040', '--red-accent':'#901858',
        '--gold':'#C06840', '--gold-light':'#F0A878', '--gold-dark':'#904828',
        '--parchment':'#FFF0F6', '--parchment-dk':'#F8D8E8',
        '--ink':'#160610', '--ink-light':'#401030', '--ink-faint':'#A07090',
        '--white':'#FFFFFF', '--border':'#E0A0C0',
        '--body-bg':'#200818', '--topbar-bg':'#6A1040', '--tab-bar-bg':'#480A2A',
        '--combat-border':'#6A1040', '--input-bg':'#FFF0F6',
        '--ac-bg':'#FFFFFF', '--ac-hover':'#FDE8F2',
      }},
    stone: { dark: false, label: 'Stone', bg: '#F4F6F8', accent: '#2A3C50',
      vars: {
        '--red':'#2A3C50', '--red-accent':'#3C5470',
        '--gold':'#7080A0', '--gold-light':'#C0C8E0', '--gold-dark':'#506080',
        '--parchment':'#F4F6F8', '--parchment-dk':'#E4E8EE',
        '--ink':'#080C18', '--ink-light':'#1A2838', '--ink-faint':'#607080',
        '--white':'#FFFFFF', '--border':'#A8B8CC',
        '--body-bg':'#0A1220', '--topbar-bg':'#2A3C50', '--tab-bar-bg':'#1A2838',
        '--combat-border':'#2A3C50', '--input-bg':'#F4F6F8',
        '--ac-bg':'#FFFFFF', '--ac-hover':'#ECF0F4',
      }},
    // ===== DARK THEMES =====
    // 4 swatch colors: bg, accent (--red / block borders), gold (highlights), ink (text)
    // topbar-bg = darker shade of bg hue (derived, not a 5th color)
    dungeon: { dark: true, label: 'Dungeon', bg: '#262626', accent: '#6d5858',
      vars: {
        '--red':'#6d5858', '--red-accent':'#8d6e6e',
        '--gold':'#b9ac8d', '--gold-light':'#e0d4b1', '--gold-dark':'#7c7a74',
        '--parchment':'#262626', '--parchment-dk':'#1f1f1f',
        '--ink':'#dddcdb', '--ink-light':'#a8a8a8', '--ink-faint':'#6c6c6c',
        '--white':'#353535', '--border':'#484848',
        '--body-bg':'#141416', '--topbar-bg':'#1f1f21', '--tab-bar-bg':'#171719',
        '--combat-border':'#6d5858', '--input-bg':'#2f2f2f',
        '--ac-bg':'#353535', '--ac-hover':'#424242',
      }},
    abyss: { dark: true, label: 'Abyss', bg: '#1e1e1e', accent: '#826646',
      vars: {
        '--red':'#826646', '--red-accent':'#a37e55',
        '--gold':'#b09560', '--gold-light':'#d7be81', '--gold-dark':'#7e673c',
        '--parchment':'#272727', '--parchment-dk':'#1c1c1c',
        '--ink':'#e4e1dd', '--ink-light':'#acacac', '--ink-faint':'#656565',
        '--white':'#292929', '--border':'#424242',
        '--body-bg':'#171717', '--topbar-bg':'#1a1917', '--tab-bar-bg':'#131313',
        '--combat-border':'#826646', '--input-bg':'#272727',
        '--ac-bg':'#292929', '--ac-hover':'#353535',
      }},
    crimson: { dark: true, label: 'Crimson', bg: '#222222', accent: '#894747',
      vars: {
        '--red':'#894747', '--red-accent':'#a25e5e',
        '--gold':'#b39971', '--gold-light':'#dbc295', '--gold-dark':'#816f4f',
        '--parchment':'#282828', '--parchment-dk':'#1e1e1e',
        '--ink':'#e8e5e2', '--ink-light':'#b0b0b0', '--ink-faint':'#747474',
        '--white':'#2f2f2f', '--border':'#454545',
        '--body-bg':'#151515', '--topbar-bg':'#1b1b1b', '--tab-bar-bg':'#181818',
        '--combat-border':'#894747', '--input-bg':'#282828',
        '--ac-bg':'#2f2f2f', '--ac-hover':'#393939',
      }},
    emerald: { dark: true, label: 'Emerald', bg: '#242424', accent: '#40604e',
      vars: {
        '--red':'#40604e', '--red-accent':'#527a64',
        '--gold':'#a9a287', '--gold-light':'#cbc3a5', '--gold-dark':'#747060',
        '--parchment':'#282828', '--parchment-dk':'#1c1c1c',
        '--ink':'#e2e3e1', '--ink-light':'#b4b4b4', '--ink-faint':'#6c6c6c',
        '--white':'#2b2b2b', '--border':'#414141',
        '--body-bg':'#161616', '--topbar-bg':'#1c1c1c', '--tab-bar-bg':'#181818',
        '--combat-border':'#40604e', '--input-bg':'#292929',
        '--ac-bg':'#2b2b2b', '--ac-hover':'#353535',
      }},
    midnight: { dark: true, label: 'Midnight', bg: '#28292c', accent: '#5b628d',
      vars: {
        '--red':'#5b628d', '--red-accent':'#6e78ae',
        '--gold':'#ada99b', '--gold-light':'#cecaba', '--gold-dark':'#757473',
        '--parchment':'#2b2b2b', '--parchment-dk':'#212226',
        '--ink':'#e7e7e9', '--ink-light':'#bcbcbc', '--ink-faint':'#787878',
        '--white':'#333435', '--border':'#4b4c4f',
        '--body-bg':'#1b1b1d', '--topbar-bg':'#212329', '--tab-bar-bg':'#1b1d23',
        '--combat-border':'#5b628d', '--input-bg':'#313131',
        '--ac-bg':'#333435', '--ac-hover':'#3f3f41',
      }},
  };

  // ---- CUSTOM THEME ----
  // User-picked 4-color theme (bg, accent, gold, ink). Other CSS vars are derived.
  const CUSTOM_DEFAULTS = { bg: '#FDF1DC', accent: '#58180D', gold: '#C9AD6A', ink: '#1A1208' };

  function _hexToRgb(hex) {
    const c = (hex || '').replace('#','');
    const v = c.length === 3 ? c.split('').map(ch => ch + ch).join('') : c;
    return { r: parseInt(v.slice(0,2),16) || 0, g: parseInt(v.slice(2,4),16) || 0, b: parseInt(v.slice(4,6),16) || 0 };
  }
  function _rgbToHex(r, g, b) {
    const h = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return '#' + h(r) + h(g) + h(b);
  }
  // Linear blend in RGB space. t in [0,1]: 0 = a, 1 = b.
  function _mix(hexA, hexB, t) {
    const a = _hexToRgb(hexA), b = _hexToRgb(hexB);
    return _rgbToHex(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t);
  }
  // Relative luminance (0..1) — only used to set the data-theme attribute, not for derivations.
  function _lum(hex) {
    const { r, g, b } = _hexToRgb(hex);
    const ch = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
  }

  function _contrast(a, b) {
    const la = _lum(a), lb = _lum(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  function _toHsl(hex) {
    const { r, g, b } = _hexToRgb(hex);
    const [R, G, B] = [r / 255, g / 255, b / 255];
    const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
    const l = (max + min) / 2;
    if (!d) return { h: 0, s: 0, l };
    const s = d / (1 - Math.abs(2 * l - 1));
    const h = max === R ? ((G - B) / d + 6) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
    return { h: h * 60, s, l };
  }
  function _fromHsl({ h, s, l }) {
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return _rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
  }
  // The nearest shade of fg that can be read on every surface given.
  function _readable(fg, surfaces, { saturate = 0 } = {}) {
    const hsl = _toHsl(fg);
    const dark = _lum(surfaces[0]) < 0.25;
    if (dark) hsl.s = Math.max(hsl.s, saturate);
    let out = _fromHsl(hsl);
    for (let i = 0; i < 100 && surfaces.some(s => _contrast(out, s) < 4.5); i++) {
      hsl.l = Math.min(1, Math.max(0, hsl.l + (dark ? 0.01 : -0.01)));
      out = _fromHsl(hsl);
    }
    return out;
  }
  // Text colours are worked out from the theme, so custom themes stay readable too.
  function _setTextColors(root, vars) {
    const surfaces = [vars['--white'], vars['--parchment']];
    root.style.setProperty('--text-accent', _readable(vars['--red'], surfaces, { saturate: 0.55 }));
    root.style.setProperty('--ink-faint', _readable(vars['--ink-faint'], surfaces));
  }

  // A shade of hex dark enough to carry light text (the bar and the page around the sheet).
  function _darkenTo(hex, maxLum) {
    let out = hex;
    for (let t = 0; t <= 1 && _lum(out) > maxLum; t += 0.04) out = _mix(hex, '#000000', t);
    return out;
  }

  // Derive a full theme from the 4 picked colors, built the way the made themes are. A dark one
  // lifts its panels just off the background and frames the page in a deeper shade of it; a light
  // one has near-white panels and frames the page in the accent (darkened enough for light text).
  // It's dark when its text is lighter than its background, and the text is kept readable.
  function buildCustomTheme(colors) {
    const c = Object.assign({}, CUSTOM_DEFAULTS, colors || {});
    const W = '#FFFFFF', K = '#000000';
    const dark = _lum(c.bg) < _lum(c.ink);
    const panel = _mix(c.bg, W, dark ? 0.04 : 0.8);
    const ink = _readable(c.ink, [c.bg, panel]);
    if (dark) {
      return {
        dark: true, label: 'Custom', bg: c.bg, accent: c.accent,
        vars: {
          '--red': c.accent, '--red-accent': _mix(c.accent, W, 0.18),
          '--gold': c.gold, '--gold-light': _mix(c.gold, W, 0.3), '--gold-dark': _mix(c.gold, K, 0.3),
          '--parchment': c.bg, '--parchment-dk': _mix(c.bg, K, 0.22),
          '--ink': ink, '--ink-light': _mix(ink, c.bg, 0.3), '--ink-faint': _mix(ink, c.bg, 0.6),
          '--white': panel, '--border': _mix(_mix(c.bg, W, 0.13), c.gold, 0.15),
          '--body-bg': _mix(c.bg, K, 0.4), '--topbar-bg': _mix(_mix(c.bg, K, 0.22), c.accent, 0.1), '--tab-bar-bg': _mix(c.bg, K, 0.3),
          '--combat-border': c.accent, '--input-bg': c.bg,
          '--ac-bg': panel, '--ac-hover': _mix(c.bg, W, 0.1),
        },
      };
    }
    const frame = _darkenTo(c.accent, 0.09);
    return {
      dark: false, label: 'Custom', bg: c.bg, accent: c.accent,
      vars: {
        '--red': c.accent, '--red-accent': _mix(c.accent, W, 0.2),
        '--gold': c.gold, '--gold-light': _mix(c.gold, W, 0.35), '--gold-dark': _mix(c.gold, K, 0.3),
        '--parchment': c.bg, '--parchment-dk': _mix(c.bg, K, 0.07),
        '--ink': ink, '--ink-light': _mix(ink, c.bg, 0.3), '--ink-faint': _mix(ink, c.bg, 0.55),
        '--white': panel, '--border': _mix(c.gold, c.bg, 0.3),
        '--body-bg': _mix(frame, K, 0.5), '--topbar-bg': frame, '--tab-bar-bg': _mix(frame, K, 0.3),
        '--combat-border': c.accent, '--input-bg': c.bg,
        '--ac-bg': panel, '--ac-hover': _mix(c.bg, ink, 0.06),
      },
    };
  }

  function loadCustomColors() {
    try {
      const raw = localStorage.getItem('dnd14_custom_theme');
      if (raw) return Object.assign({}, CUSTOM_DEFAULTS, JSON.parse(raw));
    } catch (_) {}
    return Object.assign({}, CUSTOM_DEFAULTS);
  }

  function saveCustomColors(colors) {
    localStorage.setItem('dnd14_custom_theme', JSON.stringify(colors));
  }

  // A theme's swatch: the strip of its colours, and a little card of it (panel, accent bar, text).
  function _swatchVars(t) {
    const v = t.vars;
    return `--sw-bg:${v['--parchment']};--sw-panel:${v['--white']};--sw-accent:${v['--red']};--sw-gold:${v['--gold']};--sw-ink:${v['--ink']};--sw-frame:${v['--body-bg']}`;
  }
  function _swatchHtml(t) {
    const strip = [t.bg, t.vars['--gold'], t.accent, t.vars['--ink'] || '#000'].map(c => `<span class="swatch-color" style="background:${c}"></span>`).join('');
    return `<span class="swatch-strip">${strip}</span><span class="swatch-preview" aria-hidden="true"><span class="swatch-bar"></span><span class="swatch-card"></span></span><span class="swatch-label">${t.label}</span>`;
  }

  function applyCustomTheme(colors) {
    const t = buildCustomTheme(colors);
    THEMES.custom = t;
    // Its swatch shows the colours as they are now.
    const sw = document.querySelector('.theme-swatch[data-theme="custom"]');
    if (sw) { sw.setAttribute('style', _swatchVars(t)); sw.innerHTML = _swatchHtml(t); }
    const root = document.documentElement;
    root.setAttribute('data-theme', t.dark ? 'dark' : 'light');
    Object.entries(t.vars).forEach(([k, v]) => root.style.setProperty(k, v));
    _setTextColors(root, t.vars);
    localStorage.setItem('dnd14_theme_name', 'custom');
    document.querySelectorAll('.theme-swatch').forEach(el =>
      el.classList.toggle('active', el.dataset.theme === 'custom'));
  }

  const FONTS = [
    { id: 'classic',  label: 'Classic',  title: "'Cinzel', serif",                    body: "'Crimson Text', Georgia, serif" },
    { id: 'elegant',  label: 'Elegant',  title: "'Playfair Display', Georgia, serif",  body: "'Libre Baskerville', Georgia, serif" },
    { id: 'fantasy',  label: 'Fantasy',  title: "'Uncial Antiqua', serif",             body: "'IM Fell English', Georgia, serif" },
    { id: 'modern',   label: 'Modern',   title: "'Raleway', sans-serif",               body: "'Nunito', sans-serif" },
    { id: 'refined',  label: 'Refined',  title: "'Cormorant Garamond', serif",         body: "'Lato', sans-serif" },
    { id: 'clean',    label: 'Clean',    title: "'Inter', sans-serif",                  body: "'Inter', sans-serif" },
  ];

  const FONT_SIZES = [
    { id: 'xs',  label: 'XS',  value: '14px' },
    { id: 'sm',  label: 'S',   value: '15px' },
    { id: 'md',  label: 'M',   value: '16px' },
    { id: 'lg',  label: 'L',   value: '17px' },
    { id: 'xl',  label: 'XL',  value: '18px' },
  ];

  function applyBold(on) {
    document.documentElement.classList.toggle('font-bold', on);
    localStorage.setItem('dnd14_font_bold', on ? '1' : '0');
    const btn = document.getElementById('btn-font-bold');
    if (btn) btn.classList.toggle('active', on);
  }

  // The look: Arcane (framed, animated) or Classic. Set early in index.html; this keeps the buttons in step.
  function applySkin(name) {
    const skin = name === 'classic' ? 'classic' : 'arcane';
    document.documentElement.dataset.skin = skin;
    try { localStorage.setItem('dnd14_skin', skin); } catch (_) {}
    document.querySelectorAll('.skin-btn').forEach(b => b.classList.toggle('active', b.dataset.skin === skin));
  }

  function initTheme() {
    let savedSkin = 'arcane';
    try { savedSkin = localStorage.getItem('dnd14_skin') || 'arcane'; } catch (_) {}
    applySkin(savedSkin);
    document.getElementById('skin-options')?.addEventListener('click', e => {
      const btn = e.target.closest('.skin-btn');
      if (btn) applySkin(btn.dataset.skin);
    });
    const savedTheme = localStorage.getItem('dnd14_theme_name') || 'crimson';
    const savedFont  = localStorage.getItem('dnd14_font')       || 'classic';
    const savedSize  = localStorage.getItem('dnd14_font_size')  || 'md';
    const savedBold  = localStorage.getItem('dnd14_font_bold')  === '1';
    // Always pre-register the custom theme so it can be selected from the panel.
    THEMES.custom = buildCustomTheme(loadCustomColors());
    applyTheme(savedTheme);
    applyFont(savedFont);
    applyFontSize(savedSize);
    applyBold(savedBold);
    buildThemePanel();
    document.getElementById('btn-font-bold')?.addEventListener('click', () => {
      applyBold(!document.documentElement.classList.contains('font-bold'));
    });

    document.getElementById('btn-theme')?.addEventListener('click', e => {
      e.stopPropagation();
      document.getElementById('theme-panel')?.classList.toggle('open');
      document.getElementById('roll-log-panel')?.classList.remove('open');
    });
    document.addEventListener('click', e => {
      if (!e.target.closest('#theme-menu')) {
        document.getElementById('theme-panel')?.classList.remove('open');
      }
    });
  }

  function applyTheme(name) {
    if (name === 'custom') { applyCustomTheme(loadCustomColors()); return; }
    const t = THEMES[name];
    if (!t) return;
    const root = document.documentElement;
    root.setAttribute('data-theme', t.dark ? 'dark' : 'light');
    Object.entries(t.vars).forEach(([k, v]) => root.style.setProperty(k, v));
    _setTextColors(root, t.vars);
    localStorage.setItem('dnd14_theme_name', name);
    document.querySelectorAll('.theme-swatch').forEach(el =>
      el.classList.toggle('active', el.dataset.theme === name));
  }

  function applyFont(id) {
    const f = FONTS.find(x => x.id === id);
    if (!f) return;
    const root = document.documentElement;
    root.style.setProperty('--font-title', f.title);
    root.style.setProperty('--font-body', f.body);
    localStorage.setItem('dnd14_font', id);
    document.querySelectorAll('.font-btn').forEach(el =>
      el.classList.toggle('active', el.dataset.font === id));
  }

  function applyFontSize(id) {
    const s = FONT_SIZES.find(x => x.id === id);
    if (!s) return;
    document.documentElement.style.setProperty('font-size', s.value);
    localStorage.setItem('dnd14_font_size', id);
    document.querySelectorAll('.font-size-btn').forEach(el =>
      el.classList.toggle('active', el.dataset.size === id));
    requestAnimationFrame(() => fitAll());
  }

  // ---- AUTO-FIT TEXT ----
  // Shrinks font-size on elements whose content overflows their box.
  // Applied to inputs/elements matching AUTOFIT_SEL.
  const AUTOFIT_SEL = '.combat-value-input, [data-autofit]';

  function fitElement(el) {
    if (!el || !el.isConnected) return;
    el.style.fontSize = '';
    const base = parseFloat(getComputedStyle(el).fontSize) || 16;
    const min = Math.max(8, base * 0.4);
    const overflow = (e) =>
      e.tagName === 'INPUT' || e.tagName === 'TEXTAREA'
        ? e.scrollWidth > e.clientWidth + 1
        : e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1;
    let size = base;
    let guard = 40;
    while (overflow(el) && size > min && guard-- > 0) {
      size -= 0.5;
      el.style.fontSize = size + 'px';
    }
  }

  function fitAll(root) {
    (root || document).querySelectorAll(AUTOFIT_SEL).forEach(fitElement);
  }

  function initAutoFit() {
    document.addEventListener('input', (e) => {
      if (e.target.matches && e.target.matches(AUTOFIT_SEL)) fitElement(e.target);
    });
    window.addEventListener('resize', () => requestAnimationFrame(() => fitAll()));
    const mo = new MutationObserver(muts => {
      for (const m of muts) {
        m.addedNodes.forEach(n => {
          if (n.nodeType !== 1) return;
          if (n.matches && n.matches(AUTOFIT_SEL)) fitElement(n);
          if (n.querySelectorAll) n.querySelectorAll(AUTOFIT_SEL).forEach(fitElement);
        });
        if (m.type === 'attributes' && m.target.matches && m.target.matches(AUTOFIT_SEL)) {
          fitElement(m.target);
        }
      }
    });
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['value'] });
    // Re-fit after programmatic value changes (which don't fire 'input').
    document.addEventListener('change', (e) => {
      if (e.target.matches && e.target.matches(AUTOFIT_SEL)) fitElement(e.target);
    }, true);
    // Catch hydration from character load that sets .value directly.
    [100, 500, 1500].forEach(d => setTimeout(fitAll, d));
    requestAnimationFrame(() => fitAll());
    window.fitAutoFit = fitAll;
  }

  // While a window is open over the sheet (shown with display:flex), the body says so, and the
  // sheet's animations wait (style.css, body.has-open-window). Only the windows themselves are
  // watched: a CSS :has() asking the same made every change on the page restyle all of it.
  function initWindowPause() {
    const WINDOWS = '#levelup-backdrop, #hp-recalc-modal, #subclass-choice-modal, .dmg-modal-backdrop, .rest-modal-backdrop';
    const isOpen = el => el.matches(WINDOWS) && /flex/.test(el.getAttribute('style') || '');
    const sync = () => {
      const open = [...document.body.children].some(isOpen);
      if (document.body.classList.contains('has-open-window') !== open) document.body.classList.toggle('has-open-window', open);
    };
    const shown = new MutationObserver(sync);
    const watch = el => { if (el.nodeType === 1 && el.matches(WINDOWS)) shown.observe(el, { attributes: true, attributeFilter: ['style'] }); };
    new MutationObserver(muts => { muts.forEach(m => m.addedNodes.forEach(watch)); sync(); })
      .observe(document.body, { childList: true });
    [...document.body.children].forEach(watch);
    sync();
  }

  function buildThemePanel() {
    const lightEl = document.getElementById('light-swatches');
    const darkEl  = document.getElementById('dark-swatches');
    const fontEl  = document.getElementById('font-options');
    if (!lightEl || !darkEl || !fontEl) return;

    const savedTheme = localStorage.getItem('dnd14_theme_name') || 'crimson';
    const savedFont  = localStorage.getItem('dnd14_font')       || 'classic';

    // The custom colours: a pick shows at once and is kept as it's made (it used to wait for an
    // Apply button, so a reload brought back the old colours although the new ones were showing).
    const customColors = loadCustomColors();
    const pickers = [...document.querySelectorAll('#custom-theme-pickers .custom-theme-input')];
    const showPickers = () => pickers.forEach(inp => { if (customColors[inp.dataset.role]) inp.value = customColors[inp.dataset.role]; });
    const useCustom = () => { saveCustomColors(customColors); applyCustomTheme(customColors); };
    showPickers();
    pickers.forEach(inp => inp.addEventListener('input', () => { customColors[inp.dataset.role] = inp.value; useCustom(); }));
    // Start from the theme showing: its four colours go into the pickers, to change from there.
    document.getElementById('custom-theme-apply')?.addEventListener('click', () => {
      const name = localStorage.getItem('dnd14_theme_name') || 'crimson';
      const t = THEMES[name] && name !== 'custom' ? THEMES[name] : null;
      if (t) Object.assign(customColors, { bg: t.vars['--parchment'] || t.bg, accent: t.vars['--red'] || t.accent, gold: t.vars['--gold'], ink: t.vars['--ink'] });
      showPickers();
      useCustom();
    });
    document.getElementById('custom-theme-reset')?.addEventListener('click', () => {
      Object.assign(customColors, CUSTOM_DEFAULTS);
      showPickers();
      useCustom();
    });

    Object.entries(THEMES).forEach(([key, t]) => {
      const btn = document.createElement('button');
      btn.className = 'theme-swatch' + (key === savedTheme ? ' active' : '');
      btn.dataset.theme = key;
      btn.title = key === 'custom' ? 'Your own colours: pick them below' : t.label;
      btn.setAttribute('style', _swatchVars(t));
      btn.innerHTML = _swatchHtml(t);
      btn.addEventListener('click', () => applyTheme(key));
      // Your own theme has its place with the colour pickers, whichever kind it is.
      (key === 'custom' ? (document.getElementById('custom-swatch-slot') || (t.dark ? darkEl : lightEl)) : (t.dark ? darkEl : lightEl)).appendChild(btn);
    });

    FONTS.forEach(f => {
      const btn = document.createElement('button');
      btn.className = 'font-btn' + (f.id === savedFont ? ' active' : '');
      btn.dataset.font = f.id;
      btn.textContent = f.label;
      btn.style.fontFamily = f.title;
      btn.addEventListener('click', () => applyFont(f.id));
      fontEl.appendChild(btn);
    });

    const sizeEl = document.getElementById('font-size-options');
    const savedSize = localStorage.getItem('dnd14_font_size') || 'md';
    if (sizeEl) {
      FONT_SIZES.forEach(s => {
        const btn = document.createElement('button');
        btn.className = 'font-size-btn' + (s.id === savedSize ? ' active' : '');
        btn.dataset.size = s.id;
        btn.textContent = s.label;
        btn.addEventListener('click', () => applyFontSize(s.id));
        sizeEl.appendChild(btn);
      });
    }
  }

  // 2024-era source codes — used to EXCLUDE these from the 5e (2014) app
  const SOURCES_2024_SET = new Set(['XPHB', 'XDMG', 'XMM', 'EFA', 'LFL', 'ABH', 'FRHoF']);

  // Stubs for compatibility — this app is 2014-only
  window.isUAEnabled   = () => false;
  window.is2024Enabled = () => false;
  window.is2014Enabled = () => true;
  window.is2024Source  = src => SOURCES_2024_SET.has(src);
  window.is2014Source  = src => src !== 'UA2024' && !SOURCES_2024_SET.has(src);

  // ---- DATA LOADING ----
  let dataReady = false;
  let dataPromise = null;

  function loadData() {
    if (dataPromise) return dataPromise;
    dataPromise = loadAllData(progress => {
      const el = document.getElementById('loading-text');
      if (el) el.textContent = progress;
      const fill = document.getElementById('loading-fill');
      if (!fill) return;
      let pct = 5;
      if (progress.includes('base items')) pct = 8;
      else if (progress.includes('items')) pct = 15;
      else if (progress.includes('spell index')) pct = 20;
      else if (progress.includes('spells (')) {
        const m = progress.match(/(\d+)\/(\d+)/);
        if (m) pct = 20 + Math.floor((parseInt(m[1]) / parseInt(m[2])) * 30);
      }
      else if (progress.includes('spell class')) pct = 55;
      else if (progress.includes('races')) pct = 60;
      else if (progress.includes('backgrounds')) pct = 65;
      else if (progress.includes('feats')) pct = 70;
      else if (progress.includes('class index')) pct = 75;
      else if (progress.includes('classes (')) {
        const m = progress.match(/(\d+)\/(\d+)/);
        if (m) pct = 75 + Math.floor((parseInt(m[1]) / parseInt(m[2])) * 15);
      }
      else if (progress.includes('character options')) pct = 93;
      else if (progress === 'Ready!') pct = 100;
      fill.style.width = pct + '%';
    }).then(() => {
      if (DndData.loadErrors.length) {
        const shown = DndData.loadErrors.slice(0, 3).join(', ') + (DndData.loadErrors.length > 3 ? ', …' : '');
        AppNotice.show('rules-data',
          `Rules data is incomplete: ${DndData.loadErrors.length} file(s) couldn't load (${shown}). Classes, spells or items may be missing, so avoid creating or levelling characters until this clears. It usually means there is no internet connection.`,
          'Retry', () => location.reload());
      } else {
        RulesCache.prune();
      }
      dataReady = true;
      populateGlobalDataLists();
      // If the wizard is currently showing, re-render the current step so dropdowns populate
      if (document.getElementById('view-wizard')?.style.display !== 'none') {
        if (typeof Wizard !== 'undefined') Wizard.renderStep();
      }
    }).catch(err => {
      console.error('Data load error:', err);
      const el = document.getElementById('loading-text');
      if (el) el.textContent = 'Data load failed. App will work without autocomplete.';
    });
    return dataPromise;
  }

  // ---- POPULATE SHARED DATALISTS (global, called once data is ready) ----
  // 5e (2014) only — exclude 2024 and UA sources
  function populateGlobalDataLists() {
    const filter = item => {
      if (item.source === 'UA2024') return false;
      if (SOURCES_2024_SET.has(item.source) || item.edition === 'one') return false;
      return true;
    };

    const fill = (id, items, valueFn, textFn) => {
      const dl = document.getElementById(id);
      if (!dl) return;
      dl.innerHTML = '';
      items.forEach(item => {
        const opt = document.createElement('option');
        opt.value = valueFn(item);
        if (textFn) opt.textContent = textFn(item);
        dl.appendChild(opt);
      });
    };

    // Classes (deduplicated by name, prefer PHB)
    const seen = new Set();
    const sortedClasses = [...DndData.classes].sort((a, b) => {
      if (a.source === 'PHB' && b.source !== 'PHB') return -1;
      if (b.source === 'PHB' && a.source !== 'PHB') return 1;
      return a.name.localeCompare(b.name);
    }).filter(c => {
      if (!filter(c)) return false;
      if (seen.has(c.name)) return false;
      seen.add(c.name);
      return true;
    });
    fill('class-list', sortedClasses, c => c.name);

    // Races
    const _raceList = [...DndData.races].filter(r => !r._skipPlayer && filter(r)).sort((a, b) => a.name.localeCompare(b.name));
    const _raceNameCount = {};
    _raceList.forEach(r => { _raceNameCount[r.name] = (_raceNameCount[r.name] || 0) + 1; });
    const _raceLabel = r => _raceNameCount[r.name] > 1 ? `${r.name} — ${r._src}` : r.name;
    fill('race-list', _raceList, r => _raceLabel(r), r => _raceLabel(r));

    // Backgrounds
    const _bgList = [...DndData.backgrounds].filter(filter).sort((a, b) => a.name.localeCompare(b.name));
    const _bgNameCount = {};
    _bgList.forEach(b => { _bgNameCount[b.name] = (_bgNameCount[b.name] || 0) + 1; });
    const _bgLabel = b => `${b.name} — ${b._src}`;
    fill('bg-list', _bgList, b => _bgLabel(b), b => _bgLabel(b));
    // The wizard lists each family once, naming its variants so typing one still finds it.
    fill('bg-list-wizard', _bgList.filter(b => getBackgroundFamily(b.name)?.parent === b), b => backgroundFamilyLabel(b));

    // Feats

    // Char options
    fill('charopt-list', DndData.charOptions.filter(filter).sort((a, b) => a.name.localeCompare(b.name)),
      o => o.name, o => `${o.name} — ${o._typeName} — ${o._src}`);

    // Weapons (for attack auto-fill on sheet)
    let weaponList = document.getElementById('weapon-list');
    if (!weaponList) {
      weaponList = document.createElement('datalist');
      weaponList.id = 'weapon-list';
      document.body.appendChild(weaponList);
    }
    weaponList.innerHTML = '';
    DndData.allItems.filter(i => i.weaponCategory).sort((a, b) => a.name.localeCompare(b.name)).forEach(w => {
      const opt = document.createElement('option');
      opt.value = w.name;
      weaponList.appendChild(opt);
    });
  }

  function hideLoadingOverlay() {
    setTimeout(() => {
      document.getElementById('loading-overlay')?.classList.add('hidden');
    }, 400);
  }

  // ---- ROUTER SETUP ----
  function setupRouter() {
    // Home page
    Router.register('home', () => {
      Router._guard = null;
      Router.showView('view-home');
      const titleEl = document.getElementById('topbar-title');
      if (titleEl) titleEl.textContent = '';
      const pdfBtn = document.getElementById('btn-export-pdf');
      if (pdfBtn) pdfBtn.style.display = 'none';
      const saveBtn = document.getElementById('btn-save-char');
      if (saveBtn) saveBtn.style.display = 'none';
      Home.render();
    });

    // Wizard
    Router.register('wizard', () => {
      Router._guard = null;
      Router.showView('view-wizard');
      const titleEl = document.getElementById('topbar-title');
      if (titleEl) titleEl.textContent = '';
      const pdfBtn = document.getElementById('btn-export-pdf');
      if (pdfBtn) pdfBtn.style.display = 'none';
      const saveBtn2 = document.getElementById('btn-save-char');
      if (saveBtn2) saveBtn2.style.display = 'none';
      Wizard.start();
    });

    // Character sheet
    Router.register('sheet/:id', async (params) => {
      Router.showView('view-sheet');
      const pdfBtn = document.getElementById('btn-export-pdf');
      if (pdfBtn) pdfBtn.style.display = 'flex';
      const saveBtn = document.getElementById('btn-save-char');
      if (saveBtn) saveBtn.style.display = 'inline-flex';
      Sheet.teardown();
      await Sheet.init(params.id);
      // Guard: leaving a sheet with changes not saved to file asks first: save and leave, leave, or stay.
      // With auto-save, what's waiting is saved first, and it asks only if that couldn't be done.
      Router._guard = () => {
        if (typeof FileSync === 'undefined' || !FileSync.isDirty(params.id)) return true;
        if (!FileSync.autosaveOn()) return FileSync.confirmLeave('leave');
        return FileSync.flushAutosave().then(() => !FileSync.isDirty(params.id) || FileSync.confirmLeave('leave'));
      };

      // If data is ready, notify sheet
      if (dataReady) {
        Sheet.onDataReady();
      } else if (dataPromise) {
        dataPromise.then(() => {
          if (CharStore.activeId === params.id) {
            Sheet.onDataReady();
          }
        });
      }
    });
  }

  // ---- PDF EXPORT ----
  document.getElementById('btn-export-pdf').addEventListener('click', () => {
    document.body.classList.add('pdf-printing');
    window.print();
    window.addEventListener('afterprint', () => {
      document.body.classList.remove('pdf-printing');
    }, { once: true });
  });

  // ---- DATALIST SHOW-ALL ON FOCUS ----
  // Clears the input on focus so all datalist options show, restores if user doesn't pick anything
  document.addEventListener('focusin', e => {
    const el = e.target;
    if (el.tagName === 'INPUT' && el.hasAttribute('list')) {
      el._savedValue = el.value;
      el.value = '';
    }
  }, true);

  document.addEventListener('focusout', e => {
    const el = e.target;
    if (el.tagName === 'INPUT' && el.hasAttribute('list')) {
      if (el.value === '') {
        el.value = el._savedValue || '';
      }
      el._savedValue = undefined;
    }
  }, true);

  // ---- SAVE BUTTON ----
  function initSaveButton() {
    const btn = document.getElementById('btn-save-char');
    if (!btn) return;
    btn.addEventListener('click', async () => {
      btn.classList.add('saving');
      btn.querySelector('.save-btn-text').textContent = 'Saving...';
      try {
        // Save character data
        if (CharStore.activeId) {
          await FileSync.saveCharacterToFile(CharStore.activeId);
        }
        // Save notes (independent from character)
        await FileSync.saveNotesToFile();
      } catch (e) {
        console.warn('Save error:', e);
      }
      btn.classList.remove('saving');
      FileSync._updateSaveButton();
    });
    // Auto-save's switch, in the menu. The menu stays open, so the switch is seen to flip.
    document.getElementById('btn-autosave')?.addEventListener('click', () => {
      FileSync.setAutosave(!FileSync.autosaveOn());
      if (typeof Home !== 'undefined') Home._updateSaveAllButton();
    });
    FileSync._updateSaveButton();
  }

  // ---- INIT ----
  document.addEventListener('DOMContentLoaded', async () => {
    initTheme();
    initAutoFit();
    initWindowPause();
    Dice.initLogPanel();
    Dice.initModeToggle();
    CharStore.initUndo();

    // Init file sync (await so directory handle is restored before router starts)
    if (typeof FileSync !== 'undefined') await FileSync.init();

    // Migrate old single-character data if present
    CharStore.migrateV1();

    // Init home page event listeners
    Home.init();
    RulesCache.initDialog();

    // Init save button
    initSaveButton();

    // Setup router and start
    setupRouter();

    // Load data
    loadData().finally(() => {
      hideLoadingOverlay();
    });

    Router.init();
  });
})();
