#!/usr/bin/env node
// End-to-end checks in real headless Edge or Chrome, using throwaway browser
// profiles, so your own characters are never touched. Needs network for the
// first load. Run with: node tools/browser-check.js
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PAGE = 'file:///' + path.join(__dirname, '..', 'index.html').replace(/\\/g, '/').replace(/ /g, '%20');
const BROWSERS = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];

const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
function check(label, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures++;
}

// Drive the pick tiles and their pop-up the way a player would.
const PAGE_HELPERS = String.raw`if (window.FileSync && !FileSync.askToLeave.auto) {
  // Like the dialogs accepted below: leaving a sheet with changes doesn't wait on the app's window.
  const real = FileSync.askToLeave;
  FileSync.askToLeave = Object.assign(() => Promise.resolve('discard'), { auto: true, real });
}
if (!window.__open) {
  const pause = ms => new Promise(r => setTimeout(r, ms));
  window.__tile = label => [...document.querySelectorAll('#wizard-body .is-pick')].find(t => t.querySelector('.db-label').textContent.startsWith(label));
  window.__open = async label => { window.__tile(label).click(); await pause(30); };
  window.__opts = key => [...document.querySelectorAll('.cp-option[data-section="' + key + '"]')].map(b => ({
    value: b.dataset.value, text: b.querySelector('.cp-option-text').textContent.trim(), closed: b.classList.contains('is-closed'), on: b.classList.contains('is-on'),
  }));
  window.__opt = (key, value) => window.__opts(key).find(o => o.value === value);
  window.__tap = async (key, value) => { document.querySelector('.cp-option[data-section="' + key + '"][data-value="' + CSS.escape(value) + '"]').click(); await pause(10); };
  window.__done = async () => { document.querySelector('.cp-done').click(); await pause(30); };
  window.__cancel = async () => { document.querySelector('.cp-cancel').click(); await pause(20); };
  window.__pick = async (label, picks) => {
    await window.__open(label);
    for (const [key, values] of Object.entries(picks)) for (const value of values) await window.__tap(key, value);
    await window.__done();
  };
  // Answers every highlighted tile it matches with the first options open.
  window.__fillNeeds = async pattern => {
    for (const tile of [...document.querySelectorAll('#wizard-body .is-pick.is-needs')]) {
      const label = tile.querySelector('.db-label').textContent;
      if (!pattern.test(label)) continue;
      await window.__open(label);
      for (const section of [...document.querySelectorAll('.cp-section')]) {
        const key = section.dataset.section;
        if (key.startsWith('swap:')) continue;
        const [have, want] = section.querySelector('.cp-count').textContent.split('/').map(Number);
        for (let i = have; i < want; i++) {
          const open = window.__opts(key).find(o => !o.closed && !o.on);
          if (open) await window.__tap(key, open.value);
        }
      }
      await window.__done();
    }
  };
}`;

// A browser left on a port would otherwise be reused, with someone else's storage.
const portIsFree = port => new Promise(resolve => {
  const probe = require('net').createServer();
  probe.once('error', () => resolve(false));
  probe.once('listening', () => probe.close(() => resolve(true)));
  probe.listen(port, '127.0.0.1');
});

async function launch(port) {
  while (!(await portIsFree(port))) port++;
  const exe = BROWSERS.find(p => fs.existsSync(p));
  if (!exe) throw new Error('No Edge or Chrome found');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-check-'));
  const proc = spawn(exe, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--disable-extensions', 'about:blank'], { stdio: 'ignore' });
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(500);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find(t => t.type === 'page');
    } catch { /* still starting */ }
  }
  if (!target) throw new Error('Browser did not start');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let nextId = 1;
  const pending = new Map();
  const errors = [];
  const dialogs = [];
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    // Accept dialogs (such as the unsaved-changes prompt), which would otherwise block the page.
    if (msg.method === 'Page.javascriptDialogOpening') {
      dialogs.push(msg.params.message);
      ws.send(JSON.stringify({ id: nextId++, method: 'Page.handleJavaScriptDialog', params: { accept: true } }));
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errors.push(d.exception?.description || d.text);
    }
  };
  const send = (method, params = {}) => new Promise(res => {
    const id = nextId++;
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    await send('Runtime.evaluate', { expression: PAGE_HELPERS });
    const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result?.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || expression);
    return result?.result?.value;
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  // The page counts as focused, as a window someone is using is, so focus and blur work in checks.
  // (A headless page has no focus of its own; it used to get it from accepting a confirm() box.)
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });

  const waitFor = async (expression, timeoutMs = 180000) => {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      try { if (await evaluate(expression)) return true; } catch { /* page still loading */ }
      await sleep(300);
    }
    return false;
  };
  const load = async () => {
    await send('Page.navigate', { url: PAGE });
    await sleep(500);
    return waitFor('typeof DndData !== "undefined" && DndData.loaded === true');
  };
  const offline = on => send('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const close = async () => {
    ws.close();
    proc.kill();
    await sleep(500);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* browser may still hold files */ }
  };
  return { send, evaluate, waitFor, load, offline, close, errors, dialogs };
}

const COUNTS = '({ classes: DndData.classes.length, spells: DndData.spells.length, items: DndData.allItems.length, feats: DndData.feats.length, races: DndData.races.length, errors: DndData.loadErrors.length })';
const CACHE_KEYS = `new Promise(res => { const r = indexedDB.open('dnd14_rules_cache', 1); r.onsuccess = () => { const q = r.result.transaction('files').objectStore('files').getAllKeys(); q.onsuccess = () => res(q.result); }; })`;

async function openFixture(b, fixture) {
  const id = await b.evaluate('CharStore.createCharacter(' + JSON.stringify({
    charName: 'Check', charRace: 'Human', charSubrace: 'Standard', str: 12, dex: 14, con: 14, int: 12, wis: 12, cha: 16,
    hpMax: 40, hpCurrent: 40, feats: [], resources: [], charSpells: [],
    _meta: { wizardComplete: true }, ...fixture,
  }) + ')');
  await b.evaluate(`location.hash = '#home'`);
  await sleep(300);
  await b.evaluate(`location.hash = '#sheet/${id}'`);
  const opened = await b.waitFor(`CharStore.activeId === '${id}' && !CharStore._loading`, 30000);
  await sleep(1200);
  return opened;
}
const resources = b => b.evaluate(`Object.fromEntries(CharStore.lv('resources').map(r => [r.name, { max: r.max, used: r.used, refresh: r.refresh }]))`);
const slotRow = b => b.evaluate(`[1,2,3,4,5].map(i => parseInt(CharStore.lv('slotMax_' + i, 0)) || 0).join()`);

async function mainProfile() {
  const b = await launch(9343);
  try {
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
    console.log('\n-- First load, online');
    check('data finishes loading', await b.load());
    const online = await b.evaluate(COUNTS);
    console.log('      ', JSON.stringify(online));
    check('no load errors', online.errors === 0);
    check('real amounts of content', online.classes === 13 && online.spells > 500 && online.items > 1000 && online.feats > 50, JSON.stringify(online));
    const keys = await b.evaluate(CACHE_KEYS);
    check('files are cached', keys.length > 25, `${keys.length} files`);
    const commit = await b.evaluate('RulesCache.PINNED_COMMIT');
    check('every file came from the pinned 2014 commit', keys.every(k => k.includes('5etools-2014-src') && k.includes(`/${commit}/`)));
    check('no warning banner', (await b.evaluate('document.querySelectorAll(".app-notice").length')) === 0);

    console.log('\n-- 2014 content only');
    const content = await b.evaluate(`(() => {
      const NEWER = new Set(['XPHB', 'XDMG', 'XMM', 'EFA', 'AU', 'RHW', 'FRHoF', 'LFL', 'ABH', 'UA2024']);
      const leaks = list => list.filter(x => NEWER.has(x.source)).map(x => x.name + '/' + x.source);
      return {
        classes: DndData.classes.map(c => c.name).sort(),
        spellLeaks: leaks(DndData.spells), featLeaks: leaks(DndData.feats), raceLeaks: leaks(DndData.races),
        itemLeaks: leaks(DndData.allItems), backgroundLeaks: leaks(DndData.backgrounds),
        enervation: DndData.spells.find(s => s.name === 'Enervation')?.source,
        blade: DndData.spells.find(s => s.name === 'Blade of Disaster')?.source,
        coin: DndData.allItems.find(i => i.name === 'Gold Piece')?.source,
      };
    })()`);
    check('13 classes, no Mystic or Sidekicks', content.classes.join() === 'Artificer,Barbarian,Bard,Cleric,Druid,Fighter,Monk,Paladin,Ranger,Rogue,Sorcerer,Warlock,Wizard', content.classes.join());
    check('no newer spells', content.spellLeaks.length === 0, content.spellLeaks.slice(0, 5).join());
    check('no newer feats', content.featLeaks.length === 0, content.featLeaks.slice(0, 5).join());
    check('no newer races', content.raceLeaks.length === 0, content.raceLeaks.slice(0, 5).join());
    check('no newer items', content.itemLeaks.length === 0, content.itemLeaks.slice(0, 5).join());
    check('no newer backgrounds', content.backgroundLeaks.length === 0, content.backgroundLeaks.slice(0, 5).join());
    check('Enervation and Blade of Disaster are the 2014 versions', content.enervation === 'XGE' && content.blade === 'TCE', content.enervation + ' ' + content.blade);
    check('coins are still searchable items', content.coin === 'PHB');

    console.log('\n-- Races');
    const races = await b.evaluate(`(() => {
      const std = n => getRaceInfo(n).subraces[0]?.name;
      return {
        standard: ['Human', 'Dragonborn', 'Half-Elf', 'Half-Orc', 'Tiefling'].map(std),
        dwarf: getRaceInfo('Dwarf').subraces.some(s => s.name === 'Standard'),
        human: getRacialAbilityBonuses('Human', 'Standard'),
        highElf: getRacialAbilityBonuses('Elf', 'High'),
        hillDwarf: getRacialAbilityBonuses('Dwarf', 'Hill'),
        dragonborn: getRacialAbilityBonuses('Dragonborn', 'Standard'),
      };
    })()`);
    check('standard PHB races can be chosen', races.standard.every(n => n === 'Standard') && !races.dwarf, races.standard.join());
    check('standard Human gets +1 to all six', Object.values(races.human).join() === '1,1,1,1,1,1', JSON.stringify(races.human));
    check('subrace bonuses add to race bonuses', races.highElf.dex === 2 && races.highElf.int === 1 && races.hillDwarf.con === 2 && races.hillDwarf.wis === 1, JSON.stringify([races.highElf, races.hillDwarf]));
    check('standard Dragonborn keeps its bonuses', races.dragonborn.str === 2 && races.dragonborn.cha === 1, JSON.stringify(races.dragonborn));

    console.log('\n-- Offline, from cache');
    await b.offline(true);
    check('data loads with no network', await b.load());
    const off = await b.evaluate(COUNTS);
    check('same content as online', JSON.stringify(off) === JSON.stringify(online), JSON.stringify(off));
    check('no warning banner offline', (await b.evaluate('document.querySelectorAll(".app-notice").length')) === 0);
    await b.offline(false);

    console.log('\n-- Saved character migrates');
    check('sheet opens', await openFixture(b, {
      charClass: 'Monk', charLevel: '5', charRace: undefined, charSpecies: 'Dwarf',
      resources: [{ name: 'Discipline Points', max: 5, used: 3, refresh: 'sr' }],
    }));
    let res = await resources(b);
    check('Discipline Points became Ki Points, keeping used', res['Ki Points']?.max === 5 && res['Ki Points']?.used === 3 && !res['Discipline Points'], JSON.stringify(res));
    check('charSpecies became charRace', (await b.evaluate(`CharStore.lv('charRace')`)) === 'Dwarf');

    console.log('\n-- Class rules on the sheet');
    await openFixture(b, { charClass: 'Bard', charLevel: '5' });
    res = await resources(b);
    check('Bardic Inspiration = Charisma modifier, Short Rest from level 5', res['Bardic Inspiration']?.max === 3 && res['Bardic Inspiration']?.refresh === 'sr', JSON.stringify(res));
    await b.evaluate(`(() => { const el = document.getElementById('cha'); el.value = 20; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(300);
    res = await resources(b);
    check('Bardic Inspiration follows a Charisma change', res['Bardic Inspiration']?.max === 5, JSON.stringify(res['Bardic Inspiration']));
    check('known spells use the 2014 table', (await b.evaluate(`parseInt(document.getElementById('spellPreparedMax')?.value)`)) === 8);

    await openFixture(b, { charClass: 'Fighter', charLevel: '1', dex: 14, feats: ['Alert'] });
    check('Alert adds +5 to initiative', (await b.evaluate(`document.getElementById('initiative').textContent.trim()`)) === '+7');

    await openFixture(b, { charClass: 'Paladin', charLevel: '1' });
    res = await resources(b);
    check('Paladin 1 has Lay on Hands and Divine Sense', res['Lay on Hands']?.max === 5 && res['Divine Sense']?.max === 4, JSON.stringify(res));

    console.log('\n-- Multiclass spell slots on the sheet');
    await openFixture(b, { charClass: 'Ranger', charLevel: '5', charSubclass: 'Hunter', multiclasses: [{ className: 'Wizard', level: 3 }], mcSubclass_Wizard: '' });
    check('Ranger 5 / Wizard 3 = caster level 5', (await slotRow(b)) === '4,3,2,0,0', await slotRow(b));
    await openFixture(b, { charClass: 'Fighter', charLevel: '3', charSubclass: 'Eldritch Knight' });
    check('Eldritch Knight 3 gets its slots', (await slotRow(b)) === '2,0,0,0,0', await slotRow(b));
    await openFixture(b, { charClass: 'Wizard', charLevel: '5', multiclasses: [{ className: 'Warlock', level: 3 }] });
    check('Wizard 5 / Warlock 3 adds Pact Magic on top', (await slotRow(b)) === '4,5,2,0,0', await slotRow(b));

    console.log('\n-- Short Rest');
    await b.evaluate(`['slotUsed_1_0', 'slotUsed_2_0', 'slotUsed_2_1', 'slotUsed_2_2'].forEach(k => CharStore.sv(k, true))`);
    await b.evaluate(`Sheet._doShortRest()`);
    const usedAfter = await b.evaluate(`[CharStore.lv('slotUsed_1_0'), [0,1,2].filter(i => CharStore.lv('slotUsed_2_' + i)).length].join()`);
    check('only Pact Magic slots come back', usedAfter === 'true,1', usedAfter);

    await openFixture(b, { charClass: 'Sorcerer', charLevel: '20', resources: [{ name: 'Sorcery Points', max: 20, used: 10, refresh: 'lr' }] });
    await b.evaluate(`Sheet._doShortRest()`);
    res = await resources(b);
    check('Sorcerer 20 regains 4 Sorcery Points', res['Sorcery Points']?.used === 6, JSON.stringify(res['Sorcery Points']));
    check('Sorcerous Restoration is not a tracked resource', !res['Sorcerous Restoration']);

    console.log('\n-- Level up');
    const titlesAt = async fixture => {
      await openFixture(b, fixture);
      await b.evaluate('LevelUp.open()');
      await sleep(800);
      return b.evaluate(`[...document.querySelectorAll('#levelup-body .lu-section-title')].map(e => e.textContent.trim())`);
    };
    const closeLevelUp = async () => { await b.evaluate(`document.getElementById('levelup-cancel').click()`); await sleep(300); };
    let titles = await titlesAt({ charClass: 'Sorcerer', charLevel: '2', charSubclass: 'Draconic Bloodline', spellcastingAbility: 'cha', charMetamagic: [] });
    check('Sorcerer 3 chooses 2 Metamagic options', titles.some(t => /Metamagic.*Choose 2/.test(t)), titles.join(' | '));
    check('the Metamagic list shows 2014 costs', await b.evaluate(`(() => { const t = document.getElementById('lu-mm-pick-list-3').textContent; return /Heightened Spell\\s*\\(3 SP\\)/.test(t) && /Seeking Spell\\s*\\(2 SP\\)/.test(t); })()`));
    await closeLevelUp();
    titles = await titlesAt({ charClass: 'Sorcerer', charLevel: '1', charSubclass: 'Draconic Bloodline', spellcastingAbility: 'cha' });
    check('Sorcerer 2 chooses no Metamagic', !titles.some(t => /Metamagic/.test(t)), titles.join(' | '));
    await closeLevelUp();
    titles = await titlesAt({ charClass: 'Bard', charLevel: '2', spellcastingAbility: 'cha' });
    check('Bard 3 gets Expertise', titles.some(t => /Expertise/.test(t)), titles.join(' | '));
    await closeLevelUp();
    titles = await titlesAt({ charClass: 'Bard', charLevel: '1', spellcastingAbility: 'cha' });
    check('Bard 2 does not', !titles.some(t => /Expertise/.test(t)), titles.join(' | '));
    await closeLevelUp();
    titles = await titlesAt({ charClass: 'Wizard', charLevel: '1', charSubclass: '', int: 16 });
    check('Wizard 2 does not', !titles.some(t => /Expertise/.test(t)), titles.join(' | '));
    await closeLevelUp();

    console.log('\n-- Opening a character again');
    await openFixture(b, { charClass: 'Wizard', charLevel: '5', spellcastingAbility: 'int' });
    await b.evaluate(`(() => {
      window.__wired = new Map();
      const add = EventTarget.prototype.addEventListener;
      EventTarget.prototype.addEventListener = function (type, fn, opts) {
        if (this.isConnected && this.closest) {
          const seen = window.__wired.get(this) || {};
          seen[type] = (seen[type] || 0) + 1;
          window.__wired.set(this, seen);
        }
        return add.call(this, type, fn, opts);
      };
      window.__wiredBefore = new Set(document.querySelectorAll('*'));
    })()`);
    await openFixture(b, { charClass: 'Wizard', charLevel: '5', spellcastingAbility: 'int' });
    const rewired = await b.evaluate(`[...window.__wiredBefore].filter(el => el.isConnected && window.__wired.has(el) && el.closest('#app, #dice-roller, .dmg-modal-backdrop, .mc-picker-backdrop')).map(el => el.id || el.className)`);
    check('nothing already wired gets wired again', !rewired.length, JSON.stringify(rewired));
    const clickDie = () => b.evaluate(`document.querySelector('.dice-btn[data-sides="6"]').click()`);
    await b.evaluate(`document.getElementById('dice-toggle').click()`); await sleep(40);
    check('the dice button opens the roller', await b.evaluate(`document.getElementById('dice-roller').classList.contains('open')`));
    await clickDie(); await sleep(20);
    check('a die adds one to the roll', await b.evaluate(`Sheet._diceExpression.length === 1 && Sheet._diceExpression[0].count === 1`), await b.evaluate(`JSON.stringify(Sheet._diceExpression)`));
    await b.evaluate(`document.getElementById('dice-roll-btn').click()`); await sleep(20);
    check('and rolling it shows a result', await b.evaluate(`document.getElementById('dice-result').classList.contains('has-roll') && !!document.querySelector('.roll-toast')`));
    await b.evaluate(`document.body.click()`); await sleep(20);
    check('a click elsewhere closes it', !(await b.evaluate(`document.getElementById('dice-roller').classList.contains('open')`)));
    await b.evaluate(`Sheet._diceExpression = []`);
    await b.evaluate(`document.getElementById('btn-add-attack').click()`); await sleep(30);
    check('Add Attack adds one row', await b.evaluate(`document.querySelectorAll('#attacks-body tr').length === 1`));
    const undoWorks = await b.evaluate(`(() => { const u = document.getElementById('btn-undo'); return !!u && u.isConnected; })()`);
    check('the undo button survives', undoWorks);
    await b.evaluate(`(() => { const el = document.querySelector('.ci-save-bonus[data-ci-save="str"]'); el.value = 3; el.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(20);
    check("a custom item's save bonus leaves the ability score alone", await b.evaluate(`String(CharStore.lv('str')) === '12'`), await b.evaluate(`String(CharStore.lv('str'))`));
    await b.evaluate(`document.querySelector('.tab[data-tab="spells"]').click()`); await sleep(30);
    check('tabs still switch', await b.evaluate(`document.getElementById('tab-spells').classList.contains('active')`));
    await b.evaluate(`document.querySelector('.tab[data-tab="main"]').click()`); await sleep(30);

    console.log('\n-- Casting rolls its dice');
    const castFix = { charClass: 'Wizard', charLevel: '5', spellcastingAbility: 'int', int: 16, str: 12, dex: 14, charSubclass: 'School of Evocation' };
    const castSpells = [{ name: 'Fire Bolt', level: 0 }, { name: 'Booming Blade', level: 0 }, { name: 'Bless', level: 1, prepared: true }, { name: 'Hold Person', level: 2, prepared: true }, { name: 'Burning Hands', level: 1, prepared: true }, { name: 'Cure Wounds', level: 1, prepared: true }, { name: 'Moonbeam', level: 2, prepared: true }, { name: 'Scorching Ray', level: 2, prepared: true }, { name: 'Magic Missile', level: 1, prepared: true }, { name: 'Searing Smite', level: 1, prepared: true }];
    const sword = { itemId: 'w1', name: 'Longsword', category: 'weapon', damage: '1d8 slashing', qty: 1 };
    const dagger = { itemId: 'w2', name: 'Dagger', category: 'weapon', damage: '1d4 piercing', qty: 1 };
    const bow = { itemId: 'w3', name: 'Longbow', category: 'weapon', damage: '1d8 piercing', qty: 1 };
    const popSpell = name => b.evaluate(`SpellPopup.open(DndData.spells.find(s => s.name === ${JSON.stringify(name)}))`);
    const rollRows = () => b.evaluate(`[...document.querySelectorAll('.spell-popup .roll-row')].map(r => r.querySelector('.roll-row-label').textContent + ': ' + r.querySelector('.roll-row-total').textContent)`);
    const slotsAt = l => b.evaluate(`Sheet._slotsLeft(${l})`);
    await openFixture(b, { ...castFix, charSpells: castSpells, inventory: [sword, dagger, bow] });
    await b.evaluate(`window.__random = Math.random`);
    const fixDie = v => b.evaluate(`Math.random = () => ${v}`);
    await fixDie(0.5);

    await popSpell('Fire Bolt'); await sleep(30);
    check('a cantrip can always be cast', await b.evaluate(`!!document.querySelector('.spell-popup [data-cast="free"]')`));
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="free"]')?.click(); p.querySelector('[data-cast="free"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(50);
    let rr = await rollRows();
    check('a spell attack rolls to hit and damage', /^Spell attack: 17$/.test(rr[0]) && /^Damage \(fire\): 12$/.test(rr[1]) && rr.length === 2, JSON.stringify(rr));
    await b.evaluate(`SpellPopup.close()`);
    await fixDie(0.99);
    await popSpell('Fire Bolt'); await sleep(30);
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="free"]')?.click(); p.querySelector('[data-cast="free"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(50);
    rr = await rollRows();
    check('a natural 20 doubles the damage dice', /Spell attack: 26/.test(rr[0]) && /Damage \(fire\): 40/.test(rr[1]) && await b.evaluate(`/Critical hit/.test(document.querySelector('.spell-popup .roll-row').textContent)`), JSON.stringify(rr));
    await b.evaluate(`SpellPopup.close()`);
    await fixDie(0);
    await popSpell('Fire Bolt'); await sleep(30);
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="free"]')?.click(); p.querySelector('[data-cast="free"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(50);
    rr = await rollRows();
    check('a natural 1 misses and rolls no damage', rr.length === 1 && await b.evaluate(`/always misses/.test(document.querySelector('.spell-popup .roll-row').textContent)`), JSON.stringify(rr));
    await b.evaluate(`SpellPopup.close()`);
    await fixDie(0.5);

    await popSpell('Burning Hands'); await sleep(30);
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="2"]')?.click(); p.querySelector('[data-cast="2"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(50);
    rr = await rollRows();
    check('a save spell names the save and DC', /^Dexterity save: DC 14$/.test(rr[0]), JSON.stringify(rr));
    check('and its damage follows the slot used', /^Damage \(fire\): 16$/.test(rr[1]), JSON.stringify(rr));
    check('and the slot is spent', (await slotsAt(2)) === 2);
    await b.evaluate(`document.querySelector('.spell-popup .sp-undo').click()`); await sleep(30);
    check('Undo gives the slot back and clears the dice', (await slotsAt(2)) === 3 && (await rollRows()).length === 0);
    await b.evaluate(`SpellPopup.close()`);

    await popSpell('Cure Wounds'); await sleep(30);
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="1"]')?.click(); p.querySelector('[data-cast="1"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(50);
    rr = await rollRows();
    check('healing adds the spellcasting modifier', /^Hit points regained: 8$/.test(rr[0]), JSON.stringify(rr));
    await b.evaluate(`SpellPopup.close()`);

    await popSpell('Moonbeam'); await sleep(30);
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="2"]')?.click(); p.querySelector('[data-cast="2"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(50);
    check('damage that comes later waits', (await rollRows()).length === 0 && await b.evaluate(`/Roll 2d10/.test(document.querySelector('.sp-roll-more').textContent)`));
    await b.evaluate(`document.querySelector('.sp-roll-more').click()`); await sleep(30);
    rr = await rollRows();
    check('until you roll it', /radiant/.test(rr[0]) && rr.length === 1, JSON.stringify(rr));
    await b.evaluate(`SpellPopup.close()`);

    console.log('\n-- Concentrating');
    check('Moonbeam started concentration', await b.evaluate(`CharStore.lv('combat_concSpell') === 'Moonbeam' && CharStore.lv('combat_concentrating') === true`));
    await popSpell('Bless'); await sleep(30);
    const slotBefore = await slotsAt(1);
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="1"]')?.click(); p.querySelector('[data-cast="1"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(40);
    check('casting another warns first', await b.evaluate(`/already concentrating on Moonbeam/.test(document.querySelector('.sp-warn').textContent)`));
    check('and has spent nothing yet', (await slotsAt(1)) === slotBefore && await b.evaluate(`CharStore.lv('combat_concSpell') === 'Moonbeam'`));
    await b.evaluate(`document.querySelector('.sp-conc-no').click()`); await sleep(30);
    check('keeping it changes nothing', (await slotsAt(1)) === slotBefore && await b.evaluate(`CharStore.lv('combat_concSpell') === 'Moonbeam' && !document.querySelector('.sp-warn')`));
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="1"]')?.click(); p.querySelector('[data-cast="1"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(30);
    await b.evaluate(`document.querySelector('.sp-conc-yes').click()`); await sleep(40);
    check('going ahead swaps the spell and spends the slot', (await slotsAt(1)) === slotBefore - 1 && await b.evaluate(`CharStore.lv('combat_concSpell') === 'Bless'`));
    await b.evaluate(`document.querySelector('.spell-popup .sp-undo').click()`); await sleep(30);
    check('and Undo brings the old spell back', (await slotsAt(1)) === slotBefore && await b.evaluate(`CharStore.lv('combat_concSpell') === 'Moonbeam'`));
    await b.evaluate(`SpellPopup.close()`);
    await popSpell('Fire Bolt'); await sleep(30);
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="free"]')?.click(); p.querySelector('[data-cast="free"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(30);
    check('a spell without concentration does not warn', await b.evaluate(`!document.querySelector('.sp-warn') && CharStore.lv('combat_concSpell') === 'Moonbeam'`));
    await b.evaluate(`SpellPopup.close()`);

    console.log('\n-- Spells that use a weapon');
    await popSpell('Booming Blade'); await sleep(30);
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="free"]')?.click(); p.querySelector('[data-cast="free"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(40);
    let picks = await b.evaluate(`[...document.querySelectorAll('.weapon-pick .sp-list-name')].map(n => n.textContent)`);
    check('with several weapons, it asks which, and offers two hands for a versatile one', picks.join() === 'Longsword,Longsword (two hands),Dagger', JSON.stringify(picks));
    check('and leaves out what cannot make the attack', !picks.includes('Longbow'));
    check('saying nothing is equipped', await b.evaluate(`/nothing equipped/.test(document.querySelector('.weapon-pick').textContent)`));
    await b.evaluate(`document.querySelector('.weapon-pick-cancel').click()`); await sleep(20);
    check('cancelling casts nothing', (await rollRows()).length === 0 && !(await b.evaluate(`!!document.querySelector('.weapon-pick')`)));
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="free"]')?.click(); p.querySelector('[data-cast="free"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(40);
    await b.evaluate(`document.querySelector('.weapon-pick [data-weapon="0"]').click()`); await sleep(50);
    rr = await rollRows();
    check('it rolls the weapon and adds the on-hit dice', /^Longsword attack: 12$/.test(rr[0]) && /^Longsword damage \(slashing\): 6$/.test(rr[1]) && /^Booming Blade \(thunder\): 5$/.test(rr[2]) && /^Total on a hit: 11$/.test(rr[3]), JSON.stringify(rr));
    check('and offers the later damage as a button', await b.evaluate(`/moving: 2d8/.test(document.querySelector('.sp-roll-more').textContent)`), await b.evaluate(`document.querySelector('.sp-roll-more')?.textContent`));
    await b.evaluate(`SpellPopup.close()`);
    await b.evaluate(`(() => { document.querySelector('[data-tab="main"]').click(); const inv = CharStore.lv('inventory'); inv.find(i => i.name === 'Dagger').equipped = true; CharStore.sv('inventory', inv); Sheet.renderInventory(); })()`); await sleep(40);
    await popSpell('Booming Blade'); await sleep(30);
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="free"]')?.click(); p.querySelector('[data-cast="free"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(50);
    rr = await rollRows();
    check('with one equipped, it uses it without asking', /^Dagger attack/.test(rr[0]) && !(await b.evaluate(`!!document.querySelector('.weapon-pick')`)), JSON.stringify(rr));
    check('and a finesse weapon uses the better ability', /^Dagger attack: 16$/.test(rr[0]), JSON.stringify(rr));
    await b.evaluate(`SpellPopup.close()`);
    await popSpell('Searing Smite'); await sleep(30);
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="1"]')?.click(); p.querySelector('[data-cast="1"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(40);
    await b.evaluate(`document.querySelector('.sp-conc-yes').click()`); await sleep(40);
    check('a smite is cast, not attacked with: it waits on the next hit in the attack table', (await rollRows()).length === 0 && await b.evaluate(`/Your next hit adds 1d6 fire.*attack table/.test(document.querySelector('.spell-popup .sp-cast').textContent) && Sheet._activeRider()?.name === 'Searing Smite'`));
    await b.evaluate(`SpellPopup.close()`);
    await popSpell('Scorching Ray'); await sleep(30);
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="3"]')?.click(); p.querySelector('[data-cast="3"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(40);
    await b.evaluate(`document.querySelector('.sp-conc-yes')?.click()`); await sleep(50);
    rr = await rollRows();
    check('each ray rolls on its own, with one more for the higher slot', rr.filter(r => /^Ray \d attack/.test(r)).length === 4 && rr.filter(r => /^Ray \d damage/.test(r)).length === 4, JSON.stringify(rr));
    await b.evaluate(`SpellPopup.close()`);
    await popSpell('Magic Missile'); await sleep(30);
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="1"]')?.click(); p.querySelector('[data-cast="1"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(50);
    rr = await rollRows();
    check('darts need no attack roll', rr.filter(r => /^Dart/.test(r)).length === 3 && !rr.some(r => /attack/.test(r)) && /^Total if all hit one target: 12$/.test(rr[3]), JSON.stringify(rr));
    await b.evaluate(`SpellPopup.close()`);

    await openFixture(b, { charClass: 'Wizard', charLevel: '1', spellcastingAbility: 'int', int: 16, charSpells: [{ name: 'Booming Blade', level: 0 }] });
    await popSpell('Booming Blade'); await sleep(30);
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="free"]')?.click(); p.querySelector('[data-cast="free"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(40);
    check('with no weapon, it says so and casts nothing', await b.evaluate(`/no weapon/.test(document.querySelector('.sp-problem')?.textContent || '') && !document.querySelector('.sp-status')`));
    await b.evaluate(`SpellPopup.close()`);

    console.log('\n-- Spells that add to your hits');
    await openFixture(b, { charClass: 'Ranger', charLevel: '5', spellcastingAbility: 'wis', wis: 14, dex: 16, str: 12, slotMax_1: 4,
      charSpells: [{ name: "Hunter's Mark", level: 1, prepared: true }, { name: 'Searing Smite', level: 1, prepared: true }],
      inventory: [{ ...sword, equipped: true }, { ...dagger, equipped: true }],
      attacks: [{ name: 'Longsword', ability: 'str', prof: true, damageDice: '1d8', damageType: 'Slashing' }, { name: 'Dagger', ability: 'dex', prof: true, damageDice: '1d4', damageType: 'Piercing' }] });
    const riderButtons = () => b.evaluate(`[...document.querySelectorAll('.spell-popup .sp-roll-more')].map(x => x.textContent).join('|')`);
    const riderRows = () => b.evaluate(`[...document.querySelectorAll('#attacks-body tr')].map(tr => tr.querySelector('.atk-name').value + ':' + [...tr.querySelectorAll('.atk-rider')].map(x => x.dataset.rider + (x.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(',') + ':' + tr.querySelector('.atk-dice-btn').textContent).join(' | ')`);
    check('before casting, no spell is on the attacks', (await riderRows()) === 'Longsword::2–9 | Dagger::4–7', await riderRows());
    await popSpell("Hunter's Mark"); await sleep(30);
    const addHidden = await b.evaluate(`document.querySelector('.spell-popup .sp-add-attack').hidden`);
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="1"]')?.click(); p.querySelector('[data-cast="1"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(40);
    check("Hunter's Mark is cast, not attacked with: no rolls, and it says the attack table carries it", (await rollRows()).length === 0 && addHidden && await b.evaluate(`/Every hit adds 1d6 while you concentrate.*attack table.*another creature/.test(document.querySelector('.spell-popup .sp-cast').textContent)`) && await riderButtons() === 'Go to your attacks', await riderButtons());
    check('every weapon attack in the table gets it, switched on, in its damage', (await riderRows()) === "Longsword:hunter's mark*:3–15 | Dagger:hunter's mark*:5–13", await riderRows());
    await b.evaluate(`document.querySelector('.sp-roll-more').click()`); await sleep(60);
    check('the button goes to the attacks', await b.evaluate(`!document.querySelector('.spell-popup')`));
    await popSpell('Searing Smite'); await sleep(30);
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="1"]')?.click(); p.querySelector('[data-cast="1"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(40);
    await b.evaluate(`document.querySelector('.sp-conc-yes')?.click()`); await sleep(40);
    await b.evaluate(`SpellPopup.close()`);
    check('a smite goes on the melee weapon attacks, and casting it ends the mark with its concentration', (await riderRows()).startsWith("Longsword:searing smite*:3–15"), await riderRows());
    const smiteRoll = await b.evaluate(`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      document.querySelectorAll('.roll-result-overlay').forEach(o => o.remove());
      [...document.querySelectorAll('#attacks-body tr')][0].querySelector('.atk-dice-btn').click(); await wait(60);
      const rows = [...document.querySelectorAll('.roll-result-overlay .roll-row-label')].map(x => x.textContent);
      document.querySelector('.roll-result-overlay')?.remove();
      return rows.join(',');
    })()`);
    check('the next damage roll adds the smite, and then it is used up', /Searing Smite/.test(smiteRoll) && (await riderRows()) === 'Longsword::2–9 | Dagger::4–7', smiteRoll + ' → ' + await riderRows());

    console.log('\n-- Sneak Attack');
    await openFixture(b, { charClass: 'Rogue', charLevel: '5', charSubclass: 'Thief', dex: 16, str: 10,
      inventory: [{ ...sword, equipped: true }, { itemId: 'w4', name: 'Rapier', category: 'weapon', damage: '1d8 piercing', qty: 1, equipped: true }],
      attacks: [{ name: 'Longsword', ability: 'str', prof: true, damageDice: '1d8', damageType: 'Slashing' }, { name: 'Rapier', ability: 'dex', prof: true, damageDice: '1d8', damageType: 'Piercing' }] });
    const sneakRowOf = n => `[...document.querySelectorAll('#attacks-body tr')].find(r => r.querySelector('.atk-name').value === '${n}')`;
    const sneakOffer = await b.evaluate(`[!!${sneakRowOf('Longsword')}.querySelector('.atk-feat[data-feat="sneak"]'), !!${sneakRowOf('Rapier')}.querySelector('.atk-mods-cell .atk-feat[data-feat="sneak"]'), [...document.getElementById('attack-list').options].some(o => o.value === 'Sneak Attack'), !!document.getElementById('btn-sneak-attack')].join(' | ')`);
    check('a Rogue\'s Sneak Attack is a switch in the column after the name, on finesse and ranged weapons only (not an entry in the weapon list)', sneakOffer === 'false | true | false | false', sneakOffer);
    await b.evaluate(`${sneakRowOf('Rapier')}.querySelector('.atk-feat[data-feat="sneak"]').click()`); await sleep(60);
    const sneakOn = await b.evaluate(`(r => [r.querySelector('.atk-dice-btn').dataset.expr, r.querySelector('.atk-dice-btn').textContent, r.querySelector('.atk-sub')?.textContent || '-', JSON.stringify(CharStore.lv('attacks').find(a => a.name === 'Rapier').featToggles), /\\+3d6/.test(r.querySelector('.atk-feat[data-feat="sneak"]').getAttribute('aria-label'))].join(' | '))(${sneakRowOf('Rapier')})`);
    check('switched on, the weapon\'s damage takes the dice for the Rogue\'s level, and the line under the name stays clear', sneakOn === '1d8+3d6+3 | 7–29 | - | ["sneak"] | true', sneakOn);
    await b.evaluate(`document.querySelectorAll('.roll-toast').forEach(t => t.remove()); ${sneakRowOf('Rapier')}.querySelector('.atk-dice-btn').click()`); await sleep(60);
    check('its damage rolls with the Sneak Attack dice', await b.evaluate(`/Rapier Damage \\(with Sneak Attack\\)/.test(document.querySelector('.roll-toast')?.textContent || '')`), await b.evaluate(`document.querySelector('.roll-toast')?.textContent || ''`));
    await openFixture(b, { charClass: 'Rogue', charLevel: '5', charSubclass: 'Thief', dex: 16,
      inventory: [{ itemId: 'w6', name: 'Rapier', category: 'weapon', damage: '1d8 piercing', qty: 1, equipped: true }],
      attacks: [{ name: 'Rapier', ability: 'dex', prof: true, damageDice: '1d8', damageType: 'Piercing', sneak: true }] });
    const oldRow = await b.evaluate(`(r => { Sheet.saveAttacks(); return [r.querySelector('.atk-feat[data-feat="sneak"]').getAttribute('aria-pressed'), r.querySelector('.atk-dice-btn').dataset.expr, 'sneak' in CharStore.lv('attacks')[0] ? 'kept' : 'gone', JSON.stringify(CharStore.lv('attacks')[0].featToggles)].join(' | '); })(${sneakRowOf('Rapier')})`);
    check('an attack saved as a Sneak Attack row comes back with the switch on', oldRow === 'true | 1d8+3d6+3 | gone | ["sneak"]', oldRow);
    await openFixture(b, { charClass: 'Wizard', charLevel: '5', spellcastingAbility: 'int', inventory: [{ itemId: 'w7', name: 'Dagger', category: 'weapon', damage: '1d4 piercing', qty: 1, equipped: true }], attacks: [{ name: 'Dagger', ability: 'dex', prof: true, damageDice: '1d4', damageType: 'Piercing' }] });
    check('other classes do not see it', await b.evaluate(`!document.querySelector('#attacks-body .atk-feat[data-feat="sneak"]') && ![...(document.getElementById('attack-list')?.options || [])].some(o => o.value === 'Sneak Attack')`));

    console.log('\n-- Versatile weapons');
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', charSubclass: 'Champion', str: 16, inventory: [{ ...sword, damage: '1d8 slashing (1d10 versatile)', equipped: true }], attacks: [{ name: 'Longsword', ability: 'str', prof: true, damageDice: '1d8', damageType: 'Slashing' }] });
    const atkRow = () => `[...document.querySelectorAll('#attacks-body tr')].find(r => r.querySelector('.atk-name').value === 'Longsword')`;
    const atkDmg = () => b.evaluate(`${atkRow()}.querySelector('.atk-dice-btn').dataset.expr`);
    check('a versatile weapon starts in one hand', (await atkDmg()) === '1d8+3', await atkDmg());
    await b.evaluate(`${atkRow()}.querySelector('.atk-hands').click()`); await sleep(30);
    check('and can be held in two', (await atkDmg()) === '1d10+3', await atkDmg());
    check('which is saved', await b.evaluate(`CharStore.lv('attacks')[0].twoHanded === true`));
    await b.evaluate(`Math.random = () => 0.5`);
    await b.evaluate(`${atkRow()}.querySelector('.atk-dice-btn').click()`); await sleep(30);
    check('and the damage button rolls it', await b.evaluate(`Dice._rollLog[Dice._rollLog.length - 1].total === 9`), await b.evaluate(`JSON.stringify(Dice._rollLog[Dice._rollLog.length - 1])`));
    await b.evaluate(`Sheet.addAttackRow({ name: 'Dagger', ability: 'dex', prof: true, damageDice: '1d4' })`); await sleep(30);
    check('a weapon that is not versatile has no choice to make', await b.evaluate(`[...document.querySelectorAll('#attacks-body tr')].pop().querySelector('.atk-hands').hidden`));
    await b.evaluate(`(() => { const inv = CharStore.lv('inventory'); inv.push({ itemId: 's1', name: 'Shield', category: 'armor', type: 'Shield', ac: 2, qty: 1, equipped: true }); CharStore.sv('inventory', inv); Sheet.recalcAll(); })()`); await sleep(40);
    check('a shield takes it back to one hand', (await atkDmg()) === '1d8+3' && await b.evaluate(`${atkRow()}.querySelector('.atk-hands').hidden`), await atkDmg());

    console.log('\n-- Divine Smite');
    await openFixture(b, { charClass: 'Paladin', charLevel: '5', charSubclass: 'Oath of Devotion', str: 16, cha: 14, spellcastingAbility: 'cha', inventory: [{ ...sword, equipped: true }, { ...bow, equipped: true }] });
    check('a Paladin sees the button', await b.evaluate(`!document.getElementById('btn-divine-smite').hidden`));
    await b.evaluate(`document.getElementById('btn-divine-smite').click()`); await sleep(40);
    const smiteWays = () => b.evaluate(`[...document.querySelectorAll('.smite-panel [data-smite]')].map(w => w.textContent.trim().replace(/\\s+/g, ' ')).join(' | ')`);
    check('it offers each slot with its dice', (await smiteWays()) === '1st level: 2d84 left | 2nd level: 3d82 left', await smiteWays());
    await b.evaluate(`(() => { const c = document.querySelector('.smite-extra'); c.click(); })()`); await sleep(30);
    check('undead or fiend adds a die', /1st level: 3d8/.test(await smiteWays()), await smiteWays());
    await b.evaluate(`document.querySelector('.smite-extra').click()`); await sleep(30);
    const smiteRows = () => b.evaluate(`[...document.querySelectorAll('.smite-panel .roll-row')].map(r => r.querySelector('.roll-row-label').textContent + ': ' + r.querySelector('.roll-row-total').textContent)`);
    await b.evaluate(`document.querySelector('[data-smite="2"]').click()`); await sleep(30);
    let sm = await smiteRows();
    check('picking a slot rolls it, even with no attack here', /^Divine Smite \(radiant, 2nd-level slot\): 15$/.test(sm[0]), JSON.stringify(sm));
    check('and spends the slot', await b.evaluate(`Sheet._slotsLeft(2) === 1`));
    await b.evaluate(`document.querySelector('.smite-panel .sp-undo').click()`); await sleep(30);
    check('Undo gives it back', await b.evaluate(`Sheet._slotsLeft(2) === 2`) && (await smiteRows()).length === 0);
    await b.evaluate(`Math.random = () => 0.99`);
    await b.evaluate(`document.querySelector('.smite-attack').click()`); await sleep(50);
    sm = await smiteRows();
    check('the attack uses a melee weapon, skipping the bow', /^Longsword attack/.test(sm[0]) || await b.evaluate(`!!document.querySelector('.weapon-pick')`), JSON.stringify(sm));
    await b.evaluate(`document.querySelector('.weapon-pick [data-weapon="0"]')?.click()`); await sleep(50);
    check('and a natural 20 ticks Critical hit', await b.evaluate(`document.querySelector('.smite-crit').checked`));
    await b.evaluate(`document.querySelector('[data-smite="1"]').click()`); await sleep(30);
    sm = await smiteRows();
    check('which doubles the smite dice', sm.some(r => /^Divine Smite \(radiant, 1st-level slot\): 32$/.test(r)), JSON.stringify(sm));
    await b.evaluate(`document.querySelector('.roll-result-close').click()`);
    await b.evaluate(`Math.random = () => 0.5`);
    await openFixture(b, { charClass: 'Paladin', charLevel: '1', str: 16 });
    check('a 1st-level Paladin has no smite yet', await b.evaluate(`document.getElementById('btn-divine-smite').hidden`));

    console.log('\n-- Scrolls');
    await openFixture(b, { charClass: 'Wizard', charLevel: '5', spellcastingAbility: 'int', int: 16, combat_concentrating: true, combat_concSpell: 'Bless', inventory: [{ itemId: 'sc1', name: 'Spell Scroll (3rd Level)', category: 'gear', typeCode: 'SC', scrollSpell: 'Fireball', qty: 2 }, { itemId: 'sc2', name: 'Spell Scroll (1st Level)', category: 'gear', typeCode: 'SC', scrollSpell: 'Hold Person', qty: 1 }] });
    const scrollBtn = n => `document.querySelector('.scroll-cast-btn[data-spell="${n}"]')`;
    const scrollQty = id => b.evaluate(`(CharStore.lv('inventory').find(i => i.itemId === '${id}') || {}).qty || 0`);
    await b.evaluate(`document.getElementById('btn-cast-scroll').click()`); await sleep(40);
    await b.evaluate(`${scrollBtn('Hold Person')}.click()`); await sleep(40);
    check('a scroll opens the spell', await b.evaluate(`!!document.querySelector('.spell-popup [data-cast="scroll"]') && !document.getElementById('scroll-modal-backdrop')`));
    await b.evaluate(`document.querySelector('[data-cast="scroll"]').click()`); await sleep(40);
    check('a concentration scroll warns first', await b.evaluate(`/already concentrating on Bless/.test(document.querySelector('.sp-warn').textContent)`) && (await scrollQty('sc2')) === 1);
    await b.evaluate(`document.querySelector('.sp-conc-no').click()`); await sleep(30);
    check('and keeping your spell keeps the scroll', (await scrollQty('sc2')) === 1 && await b.evaluate(`CharStore.lv('combat_concSpell') === 'Bless'`));
    await b.evaluate(`document.querySelector('[data-cast="scroll"]').click()`); await sleep(30);
    await b.evaluate(`document.querySelector('.sp-conc-yes').click()`); await sleep(40);
    check('going ahead uses it up', (await scrollQty('sc2')) === 0 && await b.evaluate(`CharStore.lv('combat_concSpell') === 'Hold Person'`));
    await b.evaluate(`document.querySelector('.sp-undo').click()`); await sleep(30);
    check('and Undo puts it back', (await scrollQty('sc2')) === 1 && await b.evaluate(`CharStore.lv('combat_concSpell') === 'Bless'`));
    await b.evaluate(`SpellPopup.close()`);
    await b.evaluate(`document.getElementById('btn-cast-scroll').click()`); await sleep(40);
    await b.evaluate(`${scrollBtn('Fireball')}.click()`); await sleep(40);
    await b.evaluate(`document.querySelector('[data-cast="scroll"]').click()`); await sleep(50);
    rr = await rollRows();
    check("a scroll uses its own DC, not the caster's", /^Dexterity save: DC 15$/.test(rr[0]) && /^Damage \(fire\): 32$/.test(rr[1]), JSON.stringify(rr));
    check('and leaves the rest of the stack', (await scrollQty('sc1')) === 1);
    await b.evaluate(`SpellPopup.close()`);

    console.log('\n-- Scrolls and spell lists');
    const offScroll = { itemId: 'sc3', name: 'Spell Scroll (Cure Wounds)', category: 'gear', typeCode: 'SC', scrollSpell: 'Cure Wounds', qty: 1 };
    const openScroll = async () => {
      await b.evaluate(`document.getElementById('btn-cast-scroll').click()`); await sleep(40);
      await b.evaluate(`document.querySelector('.scroll-cast-btn').click()`); await sleep(40);
    };
    const readBtnOff = () => b.evaluate(`document.querySelector('[data-cast="scroll"]').disabled`);
    const hasListWarn = () => b.evaluate(`!!document.querySelector('.sp-scroll-override')`);
    await openFixture(b, { charClass: 'Wizard', charLevel: '5', spellcastingAbility: 'int', int: 16, inventory: [offScroll] });
    await b.evaluate(`document.getElementById('btn-cast-scroll').click()`); await sleep(40);
    check('the scroll list says when a spell is not on your lists', await b.evaluate(`/Not on your spell lists/.test(document.querySelector('.scroll-cast-meta').textContent)`));
    await b.evaluate(`document.querySelector('.scroll-cast-btn').click()`); await sleep(40);
    check('and the pop-up explains it, naming the class', await b.evaluate(`/isn't on the Wizard spell list/.test(document.querySelector('.sp-warn').textContent) && /DM/.test(document.querySelector('.sp-warn').textContent)`));
    check('with reading off until the rule is ignored', await readBtnOff());
    await b.evaluate(`document.querySelector('.sp-scroll-override').click()`); await sleep(30);
    check('ticking the box allows it', !(await readBtnOff()) && await b.evaluate(`document.querySelector('.sp-scroll-override').checked`));
    await b.evaluate(`document.querySelector('[data-cast="scroll"]').click()`); await sleep(50);
    check('and the scroll can then be read', await b.evaluate(`!CharStore.lv('inventory').some(i => i.itemId === 'sc3') && !!document.querySelector('.sp-status')`));
    await b.evaluate(`SpellPopup.close()`);
    await openFixture(b, { charClass: 'Cleric', charLevel: '5', spellcastingAbility: 'wis', charSubclass: 'Life Domain', inventory: [offScroll] });
    await openScroll();
    check('a spell on your class list has no warning', !(await hasListWarn()) && !(await readBtnOff()));
    await b.evaluate(`SpellPopup.close()`);
    await openFixture(b, { charClass: 'Wizard', charLevel: '3', spellcastingAbility: 'int', multiclasses: [{ className: 'Cleric', level: 2 }], inventory: [offScroll] });
    await openScroll();
    check('a multiclass character can use any of their lists', !(await hasListWarn()) && !(await readBtnOff()));
    await b.evaluate(`SpellPopup.close()`);
    const fireScroll = { ...offScroll, itemId: 'sc4', name: 'Spell Scroll (Fireball)', scrollSpell: 'Fireball' };
    await openFixture(b, { charClass: 'Barbarian', charLevel: '3', multiclasses: [{ className: 'Rogue', level: 2 }], inventory: [fireScroll] });
    await openScroll();
    check('and every class is named when none has it', await b.evaluate(`/the Barbarian or Rogue spell list/.test(document.querySelector('.sp-warn').textContent)`) && (await readBtnOff()));
    await b.evaluate(`SpellPopup.close()`);
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', charSubclass: 'Eldritch Knight', spellcastingAbility: 'int', inventory: [fireScroll] });
    await openScroll();
    check('an Eldritch Knight reads from the Wizard list', !(await hasListWarn()) && !(await readBtnOff()));
    await b.evaluate(`SpellPopup.close()`);
    await openFixture(b, { charClass: 'Rogue', charLevel: '13', charSubclass: 'Thief', inventory: [fireScroll] });
    await openScroll();
    check('a level 13 Thief can read anything', !(await hasListWarn()) && !(await readBtnOff()));
    await b.evaluate(`SpellPopup.close()`);
    await openFixture(b, { charClass: 'Rogue', charLevel: '12', charSubclass: 'Thief', inventory: [fireScroll] });
    await openScroll();
    check('but not a level 12 one', await hasListWarn());
    await b.evaluate(`SpellPopup.close()`);

    console.log('\n-- Scrolls above your level');
    const stack = { itemId: 'sc5', name: 'Spell Scroll (Fireball)', category: 'gear', typeCode: 'SC', scrollSpell: 'Fireball', qty: 3 };
    const stackLeft = () => b.evaluate(`(CharStore.lv('inventory').find(i => i.itemId === 'sc5') || {}).qty || 0`);
    const readIt = () => b.evaluate(`document.querySelector('[data-cast="scroll"]').click()`);
    const checkShown = () => b.evaluate(`!!document.querySelector('.sp-scroll-check')`);
    const rowsNow = () => b.evaluate(`[...document.querySelectorAll('.spell-popup .roll-row')].map(r => r.querySelector('.roll-row-label').textContent + ': ' + r.querySelector('.roll-row-total').textContent)`);
    await openFixture(b, { charClass: 'Wizard', charLevel: '1', spellcastingAbility: 'int', int: 16, inventory: [stack] });
    await openScroll(); await readIt(); await sleep(40);
    check('a spell above your slots asks for a check', await checkShown() && await b.evaluate(`/DC 13 Intelligence check/.test(document.querySelector('.sp-scroll-check').textContent)`));
    check('and has spent nothing yet', (await stackLeft()) === 3);
    await b.evaluate(`document.querySelector('.sp-check-cancel').click()`); await sleep(30);
    check('Not now backs out', !(await checkShown()) && (await stackLeft()) === 3);

    await readIt(); await sleep(30);
    await b.evaluate(`document.querySelector('.sp-check-manual').click()`); await sleep(30);
    check('Manual Roll asks how it went', await b.evaluate(`!!document.querySelector('.sp-check-pass') && !!document.querySelector('.sp-check-fail')`));
    await b.evaluate(`document.querySelector('.sp-check-back').click()`); await sleep(30);
    check('and Back returns to the choice', await b.evaluate(`!!document.querySelector('.sp-check-manual')`));
    await b.evaluate(`document.querySelector('.sp-check-manual').click()`); await sleep(30);
    await b.evaluate(`document.querySelector('.sp-check-fail').click()`); await sleep(40);
    check('saying you failed uses the scroll with no spell', (await stackLeft()) === 2 && /failed the check/.test(await b.evaluate(`document.querySelector('.sp-status').textContent`)) && (await rowsNow()).length === 0);
    await b.evaluate(`document.querySelector('.sp-undo').click()`); await sleep(30);
    check('and Undo puts it back', (await stackLeft()) === 3);

    await readIt(); await sleep(30);
    await b.evaluate(`document.querySelector('.sp-check-manual').click()`); await sleep(30);
    await b.evaluate(`document.querySelector('.sp-check-pass').click()`); await sleep(50);
    let chk = await rowsNow();
    check('saying you succeeded casts it', (await stackLeft()) === 2 && /^Dexterity save: DC 15$/.test(chk[0]), JSON.stringify(chk));
    await b.evaluate(`document.querySelector('.sp-undo').click()`); await sleep(30);

    await b.evaluate(`window.__rng = Math.random; Math.random = () => 0.95`);
    await readIt(); await sleep(30);
    await b.evaluate(`document.querySelector('.sp-check-roll').click()`); await sleep(50);
    chk = await rowsNow();
    check('rolling well in the app casts it, showing the check first', /^Intelligence check, DC 13: 23$/.test(chk[0]) && /^Dexterity save/.test(chk[1]) && (await stackLeft()) === 2, JSON.stringify(chk));
    await b.evaluate(`document.querySelector('.sp-undo').click()`); await sleep(30);
    await b.evaluate(`Math.random = () => 0`);
    await readIt(); await sleep(30);
    await b.evaluate(`document.querySelector('.sp-check-roll').click()`); await sleep(50);
    chk = await rowsNow();
    check('rolling badly uses it up, with the roll shown', chk.length === 1 && /^Intelligence check, DC 13: 4$/.test(chk[0]) && (await stackLeft()) === 2, JSON.stringify(chk));
    await b.evaluate(`Math.random = window.__rng; SpellPopup.close()`);

    const holdScroll = { ...stack, name: 'Spell Scroll (Hold Person)', scrollSpell: 'Hold Person' };
    await openFixture(b, { charClass: 'Wizard', charLevel: '1', spellcastingAbility: 'int', int: 16, combat_concentrating: true, combat_concSpell: 'Bless', inventory: [holdScroll] });
    await openScroll(); await readIt(); await sleep(30);
    await b.evaluate(`document.querySelector('.sp-conc-yes').click()`); await sleep(30);
    await b.evaluate(`document.querySelector('.sp-check-manual').click()`); await sleep(30);
    await b.evaluate(`document.querySelector('.sp-check-fail').click()`); await sleep(40);
    check('a failed check leaves your concentration alone', await b.evaluate(`CharStore.lv('combat_concSpell') === 'Bless'`));
    await b.evaluate(`SpellPopup.close()`);
    await openFixture(b, { charClass: 'Wizard', charLevel: '5', spellcastingAbility: 'int', int: 16, inventory: [stack] });
    await openScroll(); await readIt(); await sleep(40);
    check('a spell you can cast needs no check', !(await checkShown()) && (await stackLeft()) === 2);
    await b.evaluate(`SpellPopup.close()`);
    await openFixture(b, { charClass: 'Barbarian', charLevel: '5', inventory: [stack] });
    await openScroll();
    await b.evaluate(`document.querySelector('.sp-scroll-override').click()`); await sleep(30);
    await readIt(); await sleep(40);
    check('a spell allowed by the DM needs no check', !(await checkShown()) && (await stackLeft()) === 2);
    await b.evaluate(`SpellPopup.close()`);
    await openFixture(b, { charClass: 'Bard', charLevel: '2', spellcastingAbility: 'cha', cha: 16, inventory: [{ ...stack, name: 'Spell Scroll (Hypnotic Pattern)', scrollSpell: 'Hypnotic Pattern' }] });
    await openScroll(); await readIt(); await sleep(40);
    check('Jack of All Trades adds to the check', await b.evaluate(`/DC 13 Charisma check, with your modifier of \\+4/.test(document.querySelector('.sp-scroll-check').textContent)`), await b.evaluate(`document.querySelector('.sp-scroll-check')?.textContent || ''`));
    await b.evaluate(`SpellPopup.close()`);

    console.log('\n-- Warlock scrolls');
    await openFixture(b, { charClass: 'Warlock', charLevel: '11', charSubclass: 'The Fiend', spellcastingAbility: 'cha', inventory: [{ ...stack, name: 'Spell Scroll (Circle of Death)', scrollSpell: 'Circle of Death' }, { ...stack, itemId: 'sc6', name: 'Spell Scroll (Finger of Death)', scrollSpell: 'Finger of Death' }] });
    await b.evaluate(`document.getElementById('btn-cast-scroll').click()`); await sleep(40);
    await b.evaluate(`document.querySelector('.scroll-cast-btn[data-spell="Circle of Death"]').click()`); await sleep(40);
    await readIt(); await sleep(40);
    check('Mystic Arcanum lets a Warlock read a 6th-level scroll with no check', !(await checkShown()));
    await b.evaluate(`SpellPopup.close()`);
    await b.evaluate(`document.getElementById('btn-cast-scroll').click()`); await sleep(40);
    await b.evaluate(`document.querySelector('.scroll-cast-btn[data-spell="Finger of Death"]').click()`); await sleep(40);
    await readIt(); await sleep(40);
    check('but a 7th-level one still takes the check', await checkShown());
    await b.evaluate(`SpellPopup.close()`);

    console.log('\n-- Manual rolls');
    const setMode = m => b.evaluate(`document.querySelector('[data-roll-mode="${m}"]').click()`);
    const toastText = () => b.evaluate(`(document.querySelector('.roll-toast.is-manual')?.textContent || '').replace(/\\s+/g, ' ').trim()`);
    await openFixture(b, { charClass: 'Wizard', charLevel: '5', spellcastingAbility: 'int', int: 16, dex: 14, hpCurrent: 20, charSpells: [{ name: 'Fire Bolt', level: 0 }, { name: 'Burning Hands', level: 1, prepared: true }], combat_concentrating: true, combat_concSpell: 'Bless', inventory: [{ ...sword, equipped: true }] });
    await setMode('manual'); await sleep(20);
    check('the toggle switches to manual, and remembers it', await b.evaluate(`Dice.manual && localStorage.getItem('dnd14_rollMode') === 'manual' && document.querySelector('[data-roll-mode="manual"]').getAttribute('aria-pressed') === 'true'`));
    const logBefore = await b.evaluate(`Dice._rollLog.length`);
    await b.evaluate(`document.getElementById('skill-stealth').click()`); await sleep(30);
    let tt = await toastText();
    check('a skill shows what to roll and what is added', /Roll d20 \+ 2/.test(tt) && /Dexterity modifier\s*\+2/.test(tt), tt);
    check('and rolls nothing', (await b.evaluate(`Dice._rollLog.length`)) === logBefore);
    await b.evaluate(`(() => { const c = CharStore.lv('conditions') || []; c.push('Poisoned'); CharStore.sv('conditions', c); })()`);
    await b.evaluate(`document.getElementById('skill-stealth').click()`); await sleep(30);
    tt = await toastText();
    check('a condition says to roll with disadvantage', /disadvantage/i.test(tt) && /Poisoned/.test(tt), tt);
    await b.evaluate(`CharStore.sv('conditions', [])`);
    await popSpell('Fire Bolt'); await sleep(30);
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="free"]')?.click(); p.querySelector('[data-cast="free"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(40);
    rr = await rollRows();
    check('casting lists the dice to roll', /^Spell attack: d20 \+ 6$/.test(rr[0]) && /^Damage \(fire\): 2d10$/.test(rr[1]), JSON.stringify(rr));
    check('and how a critical hit works', await b.evaluate(`/natural 20, roll the damage dice twice/.test(document.querySelector('.spell-popup .sp-cast').textContent)`));
    await b.evaluate(`SpellPopup.close()`);
    await b.evaluate(`document.querySelector('#char-conc-bar .conc-roll').click()`); await sleep(30);
    check('a concentration save asks how it went', await b.evaluate(`/Roll d20/.test(document.querySelector('.dice-ask').textContent)`));
    await b.evaluate(`document.querySelector('.dice-ask-yes').click()`); await sleep(20);
    check('keeping it keeps it', await b.evaluate(`CharStore.lv('combat_concSpell') === 'Bless'`));
    await b.evaluate(`document.querySelector('#char-conc-bar .conc-roll').click()`); await sleep(30);
    await b.evaluate(`document.querySelector('.dice-ask-no').click()`); await sleep(20);
    check('losing it ends it', await b.evaluate(`CharStore.lv('combat_concentrating') === false`));
    await b.evaluate(`Sheet._rollHitDie(0)`); await sleep(30);
    const askFaces = await b.evaluate(`[...document.querySelectorAll('.dice-ask .dice-face')].map(f => f.textContent).join()`);
    check('a hit die asks for the roll in a small card, offering just the faces of the die', askFaces === '1,2,3,4,5,6' && await b.evaluate(`document.querySelector('.dice-ask-die')?.textContent === 'd6' && document.activeElement?.classList.contains('dice-face') && document.querySelector('.dice-ask').getBoundingClientRect().width <= 360`), askFaces);
    await b.evaluate(`document.querySelector('.dice-ask').dispatchEvent(new KeyboardEvent('keydown', { key: '7', bubbles: true }))`); await sleep(20);
    check('a number the die cannot roll picks nothing', await b.evaluate(`!!document.querySelector('.dice-ask') && parseInt(CharStore.lv('hpCurrent')) === 20`));
    await b.evaluate(`document.querySelector('.dice-ask').dispatchEvent(new KeyboardEvent('keydown', { key: '4', bubbles: true }))`); await sleep(30);
    check('typing a face picks it, and heals by the roll plus Constitution', await b.evaluate(`!document.querySelector('.dice-ask') && parseInt(CharStore.lv('hpCurrent')) === 26`), await b.evaluate(`CharStore.lv('hpCurrent')`));
    await b.evaluate(`Sheet._rollDeathSave()`); await sleep(20);
    check('above 0 hit points a death save is not rolled, and says why', await b.evaluate(`![0,1,2].some(i => CharStore.lv('ds' + i) || CharStore.lv('df' + i)) && /only rolled at 0 hit points/.test([...document.querySelectorAll('.hp-toast')].map(t => t.textContent).join())`));
    await b.evaluate(`document.querySelectorAll('.hp-toast').forEach(t => t.remove()); CharStore.sv('hpCurrent', 0); Sheet._rollDeathSave()`); await sleep(20);
    check('a death save marks nothing by itself', await b.evaluate(`![0,1,2].some(i => CharStore.lv('ds' + i) || CharStore.lv('df' + i))`) && /10 or higher/.test(await toastText()));
    await b.evaluate(`CharStore.sv('hpCurrent', 26)`);
    await b.evaluate(`document.querySelector('.dice-btn[data-sides="6"]').click(); document.getElementById('dice-roll-btn').click()`); await sleep(20);
    check('the dice roller still rolls', await b.evaluate(`document.getElementById('dice-result').classList.contains('has-roll')`));
    await b.evaluate(`Sheet._diceExpression = []`);
    await b.evaluate(`document.querySelector('[data-roll-mode="manual"]').click()`); await sleep(20);
    check('clicking the mode that is on switches to the other, as phones show one button', await b.evaluate(`!Dice.manual`));
    await setMode('manual'); await setMode('auto'); await sleep(20);
    check('and auto puts it back', await b.evaluate(`!Dice.manual`));

    console.log('\n-- Spells in the attack table');
    await openFixture(b, { charClass: 'Wizard', charLevel: '11', spellcastingAbility: 'int', int: 16, charSubclass: 'School of Evocation', charSpells: [{ name: 'Fire Bolt', level: 0 }, { name: 'Burning Hands', level: 1, prepared: true }, { name: 'Cure Wounds', level: 1, prepared: true }, { name: 'Fireball', level: 3, prepared: true }],
      attacks: [{ name: 'Fire Bolt', ability: 'int', prof: true, damageDice: '1d10', damageType: 'Fire', isSpell: true }, { name: 'Burning Hands', ability: 'int', prof: true, damageDice: '3d6', damageType: 'Fire', isSpell: true }, { name: 'Cure Wounds', ability: 'int', prof: true, damageDice: '1d8', isSpell: true }, { name: 'Fireball', ability: 'int', prof: true, damageDice: '99d6', damageType: 'Fire', isSpell: true }] });
    const cell = (n, cls) => b.evaluate(`(el => el.dataset.expr || el.textContent)([...document.querySelectorAll('#attacks-body tr')].find(r => r.querySelector('.atk-name').value === ${JSON.stringify(n)}).querySelector('.${cls}'))`);
    check('a cantrip follows the character level', (await cell('Fire Bolt', 'atk-dice-btn')) === '3d10', await cell('Fire Bolt', 'atk-dice-btn'));
    check('healing shows its modifier', (await cell('Cure Wounds', 'atk-dice-btn')) === '1d8+3', await cell('Cure Wounds', 'atk-dice-btn'));
    check('dice someone typed are left alone', (await cell('Fireball', 'atk-dice-btn')) === '99d6', await cell('Fireball', 'atk-dice-btn'));
    check('a save spell shows its DC instead of an attack bonus', (await cell('Burning Hands', 'atk-bonus-btn')) === 'DC 15', await cell('Burning Hands', 'atk-bonus-btn'));
    check('a spell with neither shows a dash', (await cell('Cure Wounds', 'atk-bonus-btn')) === '—', await cell('Cure Wounds', 'atk-bonus-btn'));
    check('an attack spell still shows its bonus', (await cell('Fire Bolt', 'atk-bonus-btn')) === '+7', await cell('Fire Bolt', 'atk-bonus-btn'));
    await popSpell('Burning Hands'); await sleep(30);
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="3"]')?.click(); p.querySelector('[data-cast="3"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(50);
    check('casting at a higher level moves the damage button with it', (await cell('Burning Hands', 'atk-dice-btn')) === '5d6', await cell('Burning Hands', 'atk-dice-btn'));
    await b.evaluate(`document.querySelector('.sp-undo').click()`); await sleep(30);
    check('Undo moves it back', (await cell('Burning Hands', 'atk-dice-btn')) === '3d6', await cell('Burning Hands', 'atk-dice-btn'));
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="3"]')?.click(); p.querySelector('[data-cast="3"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(50);
    await b.evaluate(`SpellPopup.close()`);
    await b.evaluate(`Sheet._doLongRest(null)`); await sleep(40);
    check('a long rest resets it', (await cell('Burning Hands', 'atk-dice-btn')) === '3d6', await cell('Burning Hands', 'atk-dice-btn'));
    await b.evaluate(`[...document.querySelectorAll('#attacks-body tr')].find(r => r.querySelector('.atk-name').value === 'Burning Hands').querySelector('.atk-bonus-btn').click()`); await sleep(40);
    check('the DC button opens the spell', await b.evaluate(`/Burning Hands/.test(document.querySelector('.spell-popup')?.textContent || '')`));
    await b.evaluate(`SpellPopup.close()`);

    console.log('\n-- Equipping');
    await openFixture(b, { charClass: 'Fighter', charLevel: '1', inventory: [{ ...sword }, { itemId: 'a1', name: 'Leather Armor', category: 'armor', type: 'Light Armor', ac: 11, qty: 1 }] });
    const equipBtn = n => `[...document.querySelectorAll('.inv-card')].find(c => c.querySelector('.inv-card-name').textContent === ${JSON.stringify(n)}).querySelector('.inv-equip-toggle')`;
    const equipBox = n => b.evaluate(`(() => { const r = ${equipBtn(n)}.getBoundingClientRect(); return r.width + 'x' + r.height + ' at ' + Math.round(r.right); })()`);
    const offSize = await equipBox('Leather Armor');
    await b.evaluate(`${equipBtn('Leather Armor')}.click()`); await sleep(40);
    check('the Equip button keeps its size and place', (await equipBox('Leather Armor')) === offSize, offSize + ' / ' + await equipBox('Leather Armor'));
    await b.evaluate(`${equipBtn('Longsword')}.click()`); await sleep(40);
    check('weapons can be equipped too', await b.evaluate(`CharStore.lv('inventory').find(i => i.name === 'Longsword').equipped === true`));
    check('and that leaves armor alone', await b.evaluate(`CharStore.lv('inventory').find(i => i.name === 'Leather Armor').equipped === true`));
    await b.evaluate(`Math.random = window.__random`);

    console.log('\n-- The Spells tab');
    await openFixture(b, { charClass: 'Wizard', charLevel: '5', spellcastingAbility: 'int', int: 16, charSpells: [{ name: 'Fire Bolt', level: 0 }, { name: 'Bless', level: 1, prepared: true }] });
    const tiles = () => b.evaluate(`[...document.querySelectorAll('.slot-tile')].map(t => t.querySelector('.slot-tile-level').textContent + ': ' + t.querySelector('.slot-tile-count').textContent).join(', ')`);
    check('it shows only the slot levels the character has', (await tiles()) === '1st level: 4 of 4 left, 2nd level: 3 of 3 left, 3rd level: 2 of 2 left', await tiles());
    await b.evaluate(`document.querySelector('#spell-slots-bar .slot-pip.is-full[data-lvl="3"]').click()`); await sleep(30);
    check('a pip spends a slot, and both pages agree', /3rd level: 1 of 2 left/.test(await tiles()) && await b.evaluate(`Sheet._slotsLeft(3) === 1 && /1\\/2/.test(document.querySelector('#char-slots').textContent)`), await tiles());
    await b.evaluate(`document.querySelector('#spell-slots-bar .slot-pip:not(.is-full)[data-lvl="3"]').click()`); await sleep(30);
    // On the Character page they are the first group in Limited Resources, a row per level like the others.
    check('spell slots head Limited Resources, a row per level with a Long Rest mark, then features and items', await b.evaluate(`(() => {
      const box = document.getElementById('resources-box'), rows = [...box.querySelectorAll('#char-slots .slot-row')];
      const titles = [...box.querySelectorAll('.res-group-title')].filter(t => t.offsetParent).map(t => t.textContent).join(' / ');
      return box.firstElementChild.nextElementSibling.id === 'char-spells-box' && rows.length === 3 && rows.every(r => r.matches('.resource-row') && r.querySelector('.resource-refresh-badge.lr'))
        && titles === 'Spell slots / Features & items' && !!box.querySelector('.char-slot-actions #btn-cast-spell') && !document.getElementById('char-spells-box').matches('.sheet-box'); })()`));
    await b.evaluate(`document.querySelector('#char-slots .slot-pip.is-full[data-lvl="1"]').click()`); await sleep(30);
    check('a crystal there spends a slot too, and the Spells tab agrees', await b.evaluate(`Sheet._slotsLeft(1) === 3 && document.querySelectorAll('#spell-slots-bar .slot-pip:not(.is-full)[data-lvl="1"]').length === 1 && document.querySelector('.slot-row[data-lvl="1"] .slot-count').textContent === '3/4'`));
    await b.evaluate(`document.querySelector('#char-slots .slot-pip:not(.is-full)[data-lvl="1"]').click()`); await sleep(30);
    check('an empty pip gets it back', /3rd level: 2 of 2 left/.test(await tiles()));
    check('levels with no spells are hidden', await b.evaluate(`getComputedStyle(document.getElementById('spell-section-2')).display === 'none' && getComputedStyle(document.getElementById('spell-section-1')).display !== 'none'`));
    check('a cantrip has no prepared circle, and is not dimmed', await b.evaluate(`(() => { const c = [...document.querySelectorAll('.spell-card')].find(x => x.dataset.spellName === 'Fire Bolt'); return getComputedStyle(c.querySelector('input')).display === 'none' && getComputedStyle(c).opacity === '1'; })()`));
    check('casting time is in words', await b.evaluate(`[...document.querySelectorAll('.spell-card')].find(x => x.dataset.spellName === 'Bless').querySelector('.spell-cast-time').textContent === 'Action'`));
    const concText = id => b.evaluate(`document.getElementById('${id}').textContent.replace(/\\s+/g, ' ').trim()`);
    check('not concentrating says so on both pages', /Not concentrating/.test(await concText('spell-conc-bar')) && /Not concentrating/.test(await concText('char-conc-bar')));
    await b.evaluate(`(() => { const h = document.getElementById('spell-conc-bar'); h.querySelector('.conc-name-input').value = 'Hex'; h.querySelector('.conc-start').click(); })()`); await sleep(30);
    check('it can be started by name, and both pages show it', /Concentrating on Hex/.test(await concText('spell-conc-bar')) && /Concentrating on Hex/.test(await concText('char-conc-bar')) && await b.evaluate(`CharStore.lv('combat_concentrating') === true`));
    await b.evaluate(`(() => { const h = document.getElementById('char-conc-bar'); const i = h.querySelector('.conc-dmg'); i.value = 40; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(20);
    check('damage sets the DC on the button', await b.evaluate(`document.querySelector('#char-conc-bar .conc-roll').textContent === 'Roll save, DC 20'`));
    await b.evaluate(`Math.random = () => 0`);
    await b.evaluate(`document.querySelector('#char-conc-bar .conc-roll').click()`); await sleep(30);
    check('failing the save ends it', await b.evaluate(`CharStore.lv('combat_concentrating') === false && CharStore.lv('combat_concSpell') === ''`) && /Not concentrating/.test(await concText('spell-conc-bar')));
    await b.evaluate(`Math.random = window.__random`);
    await b.evaluate(`Sheet._setConcentration('Bless')`); await sleep(20);
    check('the spell being concentrated on is marked in the list', await b.evaluate(`[...document.querySelectorAll('.spell-card')].find(x => x.dataset.spellName === 'Bless').classList.contains('spell-concentrating')`));
    await b.evaluate(`document.querySelector('#spell-conc-bar .conc-end').click()`); await sleep(20);
    check('End stops it, and clears the mark', await b.evaluate(`CharStore.lv('combat_concentrating') === false && ![...document.querySelectorAll('.spell-card')].find(x => x.dataset.spellName === 'Bless').classList.contains('spell-concentrating')`));
    await openFixture(b, { charClass: 'Fighter', charLevel: '3' });
    check('a character with no magic has no slots panel', await b.evaluate(`document.getElementById('spell-slots-panel').hidden && document.getElementById('char-conc-box').style.display === 'none'`));

    console.log('\n-- Buttons on a light page');
    await openFixture(b, { charClass: 'Wizard', charLevel: '5', spellcastingAbility: 'int', combat_concentrating: true, combat_concSpell: 'Bless' });
    await b.evaluate(`document.querySelector('.theme-swatch[data-theme="parchment"]').click()`); await sleep(400);
    // The colours fade into the new theme; measure once they have finished, not mid-fade.
    await b.waitFor(`['#char-conc-bar .conc-end', '#char-conc-bar .conc-roll', '#btn-add-attack', '#btn-cast-spell', '#btn-edit-spells'].every(s => !document.querySelector(s)?.getAnimations().length)`, 5000);
    const buttonContrast =await b.evaluate(`(() => {
      const lum = c => { const [r, g, bl] = c.match(/[\\d.]+/g).map(Number).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
      const page = lum(getComputedStyle(document.documentElement).getPropertyValue('--parchment').trim().replace(/^#(..)(..)(..)$/, (_, r, g, bl) => 'rgb(' + parseInt(r, 16) + ',' + parseInt(g, 16) + ',' + parseInt(bl, 16) + ')'));
      return ['#char-conc-bar .conc-end', '#char-conc-bar .conc-roll', '#btn-add-attack', '#btn-cast-spell', '#btn-edit-spells'].map(sel => {
        const text = lum(getComputedStyle(document.querySelector(sel)).color);
        return [sel, Math.round((Math.max(text, page) + 0.05) / (Math.min(text, page) + 0.05) * 10) / 10];
      });
    })()`);
    check('plain buttons are readable', buttonContrast.every(([, ratio]) => ratio >= 4.5), JSON.stringify(buttonContrast));
    await b.evaluate(`document.querySelector('.theme-swatch[data-theme="crimson"]').click()`); await sleep(40);

    console.log('\n-- The redesigned sheet');
    await openFixture(b, { charClass: 'Wizard', charLevel: '5', charSubclass: 'School of Evocation', spellcastingAbility: 'int', hpMax: 32, hpCurrent: 16, armorClass: 15, conditions: ['Poisoned'], attacks: [{ name: 'Staff', ability: 'str', prof: true, dmg: '1d6', type: 'Bludgeoning' }] });
    const qs = sel => `document.querySelector('${sel}')`;
    check('the play strip comes before the columns', await b.evaluate(`${qs('.combat-grid')}.nextElementSibling === ${qs('.sheet-body')} && !!${qs('.combat-grid #conditions-box')} && !!${qs('.combat-grid #char-conc-box')}`));
    // Most used at the top: saves over the abilities; skills, then features, in the middle; attacks on the right.
    check('saving throws head the left column, above the abilities', await b.evaluate(`(() => { const first = ${qs('.col-left')}.firstElementChild; return first.matches('.saves-box') && first.contains(document.getElementById('save-list')) && first.getBoundingClientRect().bottom <= document.getElementById('ability-column').getBoundingClientRect().top && !${qs('.col-left #skill-list')}; })()`));
    check('skills head the right column, with class features under them', await b.evaluate(`(() => { const kids = [...${qs('.col-right')}.children]; return kids[0].matches('.skills-box') && kids[0].contains(document.getElementById('skill-list')) && kids[1].id === 'class-features-box'; })()`));
    check('the middle column holds attacks, limited resources (spell slots among them) and inventory', await b.evaluate(`(() => { const kids = [...${qs('.col-center')}.children]; return kids[0].id === 'attacks-box' && kids[1].id === 'resources-box' && kids[1].contains(document.getElementById('char-slots')) && !!kids[2].querySelector('#inv-weapons') && kids.length === 3; })()`));
    check('the two side columns are as wide as each other, and the middle takes the rest', await b.evaluate(`(() => { const w = s => document.querySelector(s).getBoundingClientRect().width; return Math.abs(w('.col-left') - w('.col-right')) < 1 && w('.col-center') > w('.col-right'); })()`));
    // Narrower laptops: three columns would squeeze the attack table, so the right one goes under the left.
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(250);
    check('on a narrower laptop the right column sits under the left, and attacks keep their room', await b.evaluate(`(() => { const r = s => document.querySelector(s).getBoundingClientRect(); const box = document.getElementById('attacks-box'); return Math.abs(r('.col-right').left - r('.col-left').left) < 1 && Math.abs(r('.col-right').top - r('.col-left').bottom) < 2 && box.scrollWidth <= box.clientWidth + 1; })()`));
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(250);
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(250);
    check('the skills stay in one column, even on a wide screen, every name whole', await b.evaluate(`(() => { const rows = [...document.querySelectorAll('#skill-list .stat-row')]; return rows.length === 18 && rows.every(r => Math.abs(r.getBoundingClientRect().left - rows[0].getBoundingClientRect().left) < 1) && [...document.querySelectorAll('#skill-list .stat-label')].every(e => e.scrollWidth <= e.clientWidth + 1); })()`));
    // A wide attack table: Type and Damage keep to their words, and the name takes the rest.
    const atkCols = await b.evaluate(`(() => { const w = i => Math.round(document.querySelector('.attack-table thead th:nth-child(' + i + ')').getBoundingClientRect().width); return { name: w(2), dmg: w(7), type: w(8), table: Math.round(document.querySelector('.attack-table').getBoundingClientRect().width) }; })()`);
    check('a wide attack table leaves no gap after Type: the name column takes the room', atkCols.type <= 100 && atkCols.dmg <= 104 && atkCols.name > atkCols.table * 0.4, JSON.stringify(atkCols));
    // Type is as wide as its longest word at any width: nothing empty after it, nothing cut off.
    const typeFit = () => b.evaluate(`(() => { const th = document.querySelector('.attack-table thead th:nth-child(8)'); const fields = [...document.querySelectorAll('#attacks-body .atk-type')]; const c = document.createElement('canvas').getContext('2d'); const cs = getComputedStyle(fields[0]); c.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily; const words = Math.max(...fields.map(f => c.measureText(f.value || f.placeholder).width)); return { col: Math.round(th.getBoundingClientRect().width), words: Math.round(words), fits: fields.every(f => f.scrollWidth <= f.clientWidth) }; })()`);
    const typeFitOk = t => t.fits && t.col >= t.words && t.col - t.words <= 30;
    const typeShort = await typeFit();
    await b.evaluate(`Sheet.addAttackRow({ name: 'Mace', ability: 'str', prof: true, damageDice: '1d6', damageType: 'Bludgeoning' }); Sheet.saveAttacks()`); await sleep(60);
    const typeLong = await typeFit();
    check('the Type column is as wide as its longest word, and grows for a longer one', typeFitOk(typeShort) && typeFitOk(typeLong) && typeLong.col > typeShort.col, JSON.stringify([typeShort, typeLong]));
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(250);
    const typeNarrow = await typeFit();
    check('on a narrower screen too: the word fits, with no room left after it', typeFitOk(typeNarrow) && typeNarrow.col === typeLong.col, JSON.stringify(typeNarrow));
    await b.evaluate(`document.querySelector('#attacks-body tr:last-child').remove(); Sheet.saveAttacks()`); await sleep(60);
    // A–Z, or grouped by ability under headings; the choice is kept on this device.
    const skillSeq = () => b.evaluate(`[...document.getElementById('skill-list').children].map(e => e.dataset.skill || '[' + e.textContent + ']').join(' ')`);
    await b.evaluate(`document.querySelector('.skill-order-btn[data-order="ability"]').click()`); await sleep(30);
    const byAbility = await skillSeq();
    check('By ability groups the skills under each ability, with no tag repeating it', byAbility.startsWith('[Strength] athletics [Dexterity] acrobatics sleightOfHand stealth [Intelligence] arcana history investigation nature religion [Wisdom]') && byAbility.endsWith('[Charisma] deception intimidation performance persuasion')
      && await b.evaluate(`getComputedStyle(document.querySelector('#skill-list .stat-tag')).display === 'none' && localStorage.getItem('dnd14_skillOrder') === 'ability' && document.querySelector('.skill-order-btn[data-order="ability"]').getAttribute('aria-pressed') === 'true'`), byAbility);
    await b.evaluate(`document.querySelector('.skill-order-btn[data-order="alpha"]').click()`); await sleep(30);
    const byName = await skillSeq();
    check('A–Z puts them back in alphabetical order, tags and all', byName.startsWith('acrobatics animalHandling arcana athletics deception') && !byName.includes('[') && await b.evaluate(`getComputedStyle(document.querySelector('#skill-list .stat-tag')).display !== 'none' && localStorage.getItem('dnd14_skillOrder') === 'alpha'`), byName);
    // Tool proficiencies are rows under the skills; switching the order keeps them there.
    const toolsWere = await b.evaluate(`JSON.stringify(CharStore.lv('toolProficiencies', []))`);
    await b.evaluate(`CharStore.sv('toolProficiencies', ["Thieves' Tools"]); Sheet.buildToolProficiencies(); document.querySelector('.skill-order-btn[data-order="ability"]').click(); document.querySelector('.skill-order-btn[data-order="alpha"]').click(); document.querySelector('.skill-order-btn[data-order="ability"]').click()`); await sleep(30);
    check('tool rows stay under the skills whichever the order', await b.evaluate(`(() => { const kids = [...document.getElementById('skill-list').children]; const tool = kids.findIndex(k => k.classList.contains('tool-prof-row')); return tool > 0 && tool > kids.map(k => !!k.dataset.skill).lastIndexOf(true); })()`));
    await b.evaluate(`CharStore.sv('toolProficiencies', ${toolsWere}); Sheet.buildToolProficiencies(); document.querySelector('.skill-order-btn[data-order="alpha"]').click()`); await sleep(30);
    check('the attack table needs no scrollbar at laptop width', await b.evaluate(`(() => { const box = document.getElementById('attacks-box'); return box.scrollWidth <= box.clientWidth + 1; })()`));
    check('half hit points fill half the bar, in the warning colour', await b.evaluate(`(() => { const f = document.getElementById('hp-bar-fill'); return f.style.width === '50%' && f.classList.contains('is-hurt'); })()`));
    await b.evaluate(`document.getElementById('hp-action-amount').value = 12; CharStore.sv('hpCurrent', 4)`); await sleep(20);
    check('the bar follows hit points as they change', await b.evaluate(`(() => { const f = document.getElementById('hp-bar-fill'); return f.style.width === '12.5%' && f.classList.contains('is-low'); })()`));
    // Damage, Heal or Temp HP pressed with no amount waits for one; Enter then does what was pressed.
    const amountField = `document.getElementById('hp-action-amount')`;
    const armedState = () => b.evaluate(`(i => (i.dataset.armed || '-') + '|' + (document.activeElement === i) + '|' + i.placeholder + '|' + ([...document.querySelectorAll('#hp-actions-box .is-armed')].map(x => x.id).join() || '-'))(${amountField})`);
    const pressEnter = n => b.evaluate(`(i => { i.value = ${n}; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })(${amountField})`);
    await b.evaluate(`${amountField}.value = ''; document.getElementById('btn-do-heal').click()`); await sleep(20);
    const healArmed = await armedState();
    const healColour = await b.evaluate(`getComputedStyle(${amountField}).getPropertyValue('--armed-c').trim()`);
    await pressEnter(3); await sleep(30);
    check('a button pressed with no amount waits for one in its colour, and Enter applies it', healArmed === 'heal|true|Heal…|btn-do-heal' && healColour === '#3fc477',`${healArmed} ${healColour}`);
    check('and the healing is done, and the wait is over', Number(await b.evaluate(`CharStore.lv('hpCurrent')`)) === 7 &&(await armedState()).startsWith('-|'), await armedState());
    await b.evaluate(`document.getElementById('btn-do-damage').click(); document.getElementById('btn-do-temp').click()`); await sleep(20);
    const switched = await armedState();
    await b.evaluate(`${amountField}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await sleep(20);
    check('another button takes over the wait, and Escape ends it', switched === 'temp|true|Temp HP…|btn-do-temp' && (await armedState()).startsWith('-|'), switched);
    await b.evaluate(`document.getElementById('btn-do-damage').click()`); await sleep(20);
    await pressEnter(2); await sleep(30);
    check('Enter after Damage takes the damage in full, with no question', Number(await b.evaluate(`CharStore.lv('hpCurrent')`)) === 5 && await b.evaluate(`getComputedStyle(document.getElementById('damage-type-modal')).display === 'none' && !${amountField}.dataset.armed`));
    await b.evaluate(`document.querySelectorAll('.hp-toast').forEach(t => t.remove()); document.getElementById('btn-do-damage-type').click()`); await sleep(20);
    const typeArmed = await armedState();
    await pressEnter(2); await sleep(30);
    check('the caret half of Damage asks for the damage type first, for resistances', typeArmed === 'damage-type|true|By type…|btn-do-damage-type' && await b.evaluate(`getComputedStyle(document.getElementById('damage-type-modal')).display !== 'none'`), typeArmed);
    // Back to 4, which the character card check further on expects.
    await b.evaluate(`Sheet._closeDamageTypeModal(); ${amountField}.value = ''; CharStore.sv('hpCurrent', 4)`); await sleep(20);
    check('the picker is closed until asked for', await b.evaluate(`document.getElementById('conditions-picker').hidden`));
    check('an active condition shows as a chip, and says what it does', await b.evaluate(`${qs('.cond-chip')}.dataset.chipName === 'Poisoned' && /Disadvantage on attack rolls and ability checks \\(Poisoned\\)/.test(document.getElementById('conditions-effects').textContent)`));
    check('a rolled stat under disadvantage is tagged DIS', await b.evaluate(`document.getElementById('initiative').dataset.condTag === 'DIS' && getComputedStyle(document.getElementById('initiative')).animationName === 'none'`));
    const arcaneOn = `document.documentElement.dataset.skin === 'arcane'`;
    check('what the conditions do is a line each, marked by kind', await b.evaluate(`document.querySelectorAll('#conditions-effects .cond-line.is-dis').length >= 1 && [...document.querySelectorAll('#conditions-effects .cond-line')].every(l => /^is-(dis|fail|adv|pen)$/.test(l.classList[1]))`));
    // That list is for screen readers: on screen each chip's card says it, so the box doesn't grow.
    check('the box doesn\'t list what they do, so it keeps its size', await b.evaluate(`document.getElementById('conditions-effects').getBoundingClientRect().height <= 1`));
    const chipCard = () => b.evaluate(`(() => { const t = document.getElementById('condition-tooltip-active'); return t ? [...t.querySelectorAll('.cond-line')].map(l => l.classList[1] + ':' + l.textContent).join('|') + '#' + (t.querySelector('.ct-rule')?.textContent || '') : ''; })()`);
    await b.evaluate(`document.querySelector('.cond-chip-name').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`); await sleep(30);
    const poisonCard = await chipCard();
    check('hovering a chip shows its card: what it does on the sheet, then the rule', /^is-dis:Disadvantage on attack rolls and ability checks\.#A Poisoned creature/.test(poisonCard), poisonCard);
    await b.evaluate(`document.querySelector('.cond-chip-name').dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }))`); await sleep(20);
    check('and leaving the chip hides it', !(await chipCard()));
    await b.evaluate(`document.querySelector('.cond-chip-name').focus()`); await sleep(20);
    const focusCard = await chipCard();
    await b.evaluate(`document.activeElement.blur()`); await sleep(20);
    check('focusing a chip (or tapping it) shows the card too, until focus moves on', !!focusCard && !(await chipCard()), focusCard);
    check('when every check is affected, the skills say so once instead of tagging each', await b.evaluate(`!(${arcaneOn}) || (getComputedStyle(document.getElementById('skill-list'), '::before').content.includes('Disadvantage') && getComputedStyle(document.querySelector('#skill-list [data-cond-tag]'), '::after').display === 'none')`));
    await b.evaluate(`document.getElementById('btn-conditions-open').click()`); await sleep(20);
    check('Add opens the picker', await b.evaluate(`!document.getElementById('conditions-picker').hidden && document.getElementById('btn-conditions-open').textContent === 'Done'`));
    // The picker hangs below the strip; the columns under it used to cover its last rows.
    check('the open picker sits above the columns below it, each condition with its mark', await b.evaluate(`(() => { const pk = document.getElementById('conditions-picker'); pk.scrollIntoView({ block: 'center' }); const r = pk.getBoundingClientRect();
      const low = [0.2, 0.5, 0.8].every(fx => pk.contains(document.elementFromPoint(r.left + r.width * fx, r.bottom - 6)));
      const marks = !(${arcaneOn}) || [...pk.querySelectorAll('.cond-cell:not(.cond-add)')].every(c => getComputedStyle(c, '::before').maskImage.startsWith('url('));
      return low && marks; })()`));
    await b.evaluate(`document.querySelector('#conditions-grid [data-condition="Prone"]').click()`); await sleep(30);
    check('the picker stays open while you choose, and adds a chip', await b.evaluate(`!document.getElementById('conditions-picker').hidden && document.querySelectorAll('.cond-chip').length === 2`));
    await b.evaluate(`document.querySelector('.col-left').click()`); await sleep(20);
    check('a click elsewhere closes the picker', await b.evaluate(`document.getElementById('conditions-picker').hidden`));
    await b.evaluate(`document.querySelector('.cond-chip-x[data-remove="Poisoned"]').click()`); await sleep(30);
    check('the x removes a condition and its effects', await b.evaluate(`CharStore.lv('conditions').join() === 'Prone' && !document.getElementById('initiative').dataset.condTag`));
    await b.evaluate(`document.querySelector('.cond-chip-x[data-remove="Prone"]').click()`); await sleep(30);
    check('with nothing active the status says so', await b.evaluate(`/None/.test(document.getElementById('conditions-active').textContent) && document.getElementById('conditions-effects').hidden`));
    // Many at once: the chips fold to their marks rather than wrap row after row, and the strip keeps its height.
    const stripHeight = () => b.evaluate(`Math.round(document.querySelector('.combat-grid').getBoundingClientRect().height)`);
    const emptyStrip = await stripHeight();
    await b.evaluate(`CharStore.sv('conditions', ['Poisoned', 'Restrained', 'Frightened', 'Prone']); CharStore.sv('combat_exhaustion', 3); Sheet._renderConditions(); Sheet.recalcAll(); Sheet.applyConditionEffects()`); await sleep(60);
    const fullStrip = await stripHeight();
    check('five at once fold to their marks, and the strip stays the same height', !(await b.evaluate(arcaneOn)) || (await b.evaluate(`document.getElementById('conditions-active').classList.contains('is-dense') && getComputedStyle(document.querySelector('.cond-chip-name')).fontSize === '0px'`) && fullStrip === emptyStrip), `${emptyStrip} -> ${fullStrip}`);
    await b.evaluate(`document.querySelector('.cond-chip--exh .cond-chip-name').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`); await sleep(30);
    const exhCard = await chipCard();
    check('the Exhaustion card lists what its levels do', /Disadvantage on attack rolls and saving throws\./.test(exhCard) && /Level 1: .*Level 2: .*Level 3: /.test(exhCard) && !/Level 4/.test(exhCard), exhCard);
    check('a slowed speed sits beside the struck-through one, not over it', !(await b.evaluate(arcaneOn)) || await b.evaluate(`(() => { const pill = document.getElementById('speed-effective').getBoundingClientRect(), num = document.getElementById('speed').getBoundingClientRect(); return pill.left >= num.right && Math.abs((pill.top + pill.bottom) / 2 - (num.top + num.bottom) / 2) < 8; })()`));
    await b.evaluate(`Sheet._hideConditionTooltip(); CharStore.sv('conditions', []); CharStore.sv('combat_exhaustion', 0); Sheet._renderConditions(); Sheet.recalcAll(); Sheet.applyConditionEffects()`); await sleep(40);

    await b.evaluate(`document.getElementById('btn-more').click()`); await sleep(20);
    check('the menu opens', await b.evaluate(`document.getElementById('more-menu').classList.contains('open') && !!${qs('#more-panel #btn-export-pdf')}`));
    await b.evaluate(`document.getElementById('btn-theme').click()`); await sleep(20);
    check('Appearance opens its panel and the menu stays', await b.evaluate(`document.getElementById('theme-panel').classList.contains('open') && document.getElementById('more-menu').classList.contains('open')`));
    await b.evaluate(`document.querySelector('.col-left').click()`); await sleep(20);
    check('a click elsewhere closes both', await b.evaluate(`!document.getElementById('theme-panel').classList.contains('open') && !document.getElementById('more-menu').classList.contains('open')`));
    check('the dice sit in the top bar, not over the page', await b.evaluate(`!!${qs('.topbar #dice-roller')} && getComputedStyle(document.getElementById('dice-roller')).position !== 'fixed'`));
    const unreadable = await b.evaluate(`(() => {
      const lum = c => { const [r, g, bl] = c.match(/[\\d.]+/g).map(Number).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
      const hex = h => 'rgb(' + parseInt(h.slice(1, 3), 16) + ',' + parseInt(h.slice(3, 5), 16) + ',' + parseInt(h.slice(5, 7), 16) + ')';
      const bad = [];
      for (const s of document.querySelectorAll('.theme-swatch')) {
        s.click();
        const st = document.documentElement.style, v = n => hex(st.getPropertyValue(n).trim());
        for (const fg of ['--text-accent', '--ink-faint']) for (const bg of ['--white', '--parchment']) {
          const a = lum(v(fg)), z = lum(v(bg));
          const ratio = (Math.max(a, z) + 0.05) / (Math.min(a, z) + 0.05);
          if (ratio < 4.5) bad.push(s.dataset.theme + ' ' + fg + ' on ' + bg + ' ' + ratio.toFixed(2));
        }
      }
      document.querySelector('.theme-swatch[data-theme="crimson"]').click();
      return bad;
    })()`);
    check('accent and faint text are readable in every theme', unreadable.length === 0, unreadable.join('; '));

    await b.evaluate(`UI._printLayout(true)`);
    check('printing puts HP and AC back in the centre column', await b.evaluate(`${qs('.combat-grid')}.parentElement === ${qs('.col-center')}`));
    await b.evaluate(`UI._printLayout(false)`);
    check('and they return after printing', await b.evaluate(`${qs('.combat-grid')}.nextElementSibling === ${qs('.sheet-body')}`));

    await b.evaluate(`document.querySelector('.tab[data-tab="features"]').click()`); await sleep(50);
    const featRow = n => `[...document.querySelectorAll('#full-class-features .feature-entry')].find(e => e.querySelector('.feature-entry-name').textContent === '${n}')`;
    check('features start folded to their names', await b.evaluate(`getComputedStyle(${featRow('Spellcasting')}.querySelector('.feature-entry-text')).display === 'none'`));
    check('racial traits are not folded', await b.evaluate(`getComputedStyle(document.querySelector('#full-race-traits .feature-entry-text, #full-race-traits p, #full-race-traits div')).display !== 'none'`));
    await b.evaluate(`${featRow('Spellcasting')}.querySelector('.feature-entry-header').click()`); await sleep(20);
    check('clicking a name opens it', await b.evaluate(`getComputedStyle(${featRow('Spellcasting')}.querySelector('.feature-entry-text')).display !== 'none'`));
    check('features above your level wait behind a button', await b.evaluate(`${featRow('Spell Mastery')}.hidden && /Show later levels \\(\\d+\\)/.test(document.getElementById('features-later').textContent)`));
    await b.evaluate(`document.getElementById('features-later').click()`); await sleep(20);
    check('the button shows them', await b.evaluate(`!${featRow('Spell Mastery')}.hidden && document.getElementById('features-later').textContent === 'Hide later levels'`));
    await b.evaluate(`document.getElementById('features-later').click(); { const s = document.getElementById('features-search'); s.value = 'mastery'; s.dispatchEvent(new Event('input')); }`); await sleep(20);
    check('a search finds later levels too, and hides the rest', await b.evaluate(`!${featRow('Spell Mastery')}.hidden && ${featRow('Spellcasting')}.hidden`));
    await b.evaluate(`{ const s = document.getElementById('features-search'); s.value = 'zzzz'; s.dispatchEvent(new Event('input')); }`); await sleep(20);
    check('a search with no match says so', await b.evaluate(`!document.getElementById('features-none').hidden`));
    await b.evaluate(`{ const s = document.getElementById('features-search'); s.value = ''; s.dispatchEvent(new Event('input')); } document.querySelector('.tab[data-tab="main"]').click();`); await sleep(20);

    await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 1, mobile: true }); await sleep(250);
    const phoneView = await b.evaluate(`(async () => {
      const out = {};
      for (const t of ['main', 'spells', 'features', 'chronicle', 'notes']) {
        document.querySelector('.tab[data-tab="' + t + '"]').click();
        await new Promise(r => setTimeout(r, 120));
        out[t] = document.documentElement.scrollWidth;
      }
      document.querySelector('.tab[data-tab="main"]').click();
      await new Promise(r => setTimeout(r, 120));
      const tabs = [...document.querySelectorAll('.tab')].map(e => e.getBoundingClientRect());
      out.bar = getComputedStyle(document.getElementById('sheet-tabs')).position;
      out.fits = tabs.every(r => r.left >= 0 && r.right <= innerWidth);
      out.hpFirst = document.querySelector('.hp-box').getBoundingClientRect().bottom < innerHeight;
      const atk = document.querySelector('.atk-name').getBoundingClientRect();
      out.nameWide = atk.width > 100;
      out.attacksAbove = document.getElementById('attacks-box').getBoundingClientRect().top < document.getElementById('ability-column').getBoundingClientRect().top;
      out.firstUp = ['#attacks-box', '.saves-box', '#ability-column', '.skills-box', '.passives-box'].map(s => ({ s, y: document.querySelector(s).getBoundingClientRect().top })).sort((a, b) => a.y - b.y).map(o => o.s).join(' ');
      out.narrow = [...document.querySelectorAll('.sheet-body .sheet-box')].filter(e => e.offsetParent && e.getBoundingClientRect().width < 360).map(e => e.id || e.className);
      return out;
    })()`, true);
    check('nothing runs off the side of a phone', ['main', 'spells', 'features', 'chronicle', 'notes'].every(t => phoneView[t] <= 390), JSON.stringify(phoneView));
    check('on a phone the tabs sit at the bottom, all five in view', phoneView.bar === 'fixed' && phoneView.fits, JSON.stringify(phoneView));
    check('on a phone hit points are on the first screen', phoneView.hpFirst);
    check('on a phone attacks come before abilities, with room for the name', phoneView.attacksAbove && phoneView.nameWide, JSON.stringify(phoneView));
    check('on a phone, after attacks: saves, abilities, skills, then passives', phoneView.firstUp === '#attacks-box .saves-box #ability-column .skills-box .passives-box', phoneView.firstUp);
    check('on a phone every box uses the full width', phoneView.narrow.length === 0, phoneView.narrow.join());
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(250);

    await b.evaluate(`location.hash = '#home'`); await sleep(600);
    const homeCard = `[...document.querySelectorAll('.char-card')].pop()`;
    check('a character card shows hit points and armor class', await b.evaluate(`/HP\\s*4\\/32/.test(${homeCard}.textContent) && /AC\\s*15/.test(${homeCard}.textContent)`), await b.evaluate(`${homeCard}.textContent.replace(/\\s+/g, ' ')`));
    check('the main home actions stay out, the rest are in a menu', await b.evaluate(`!!document.querySelector('#home-more-panel #btn-backup-all') && !!document.querySelector('.home-actions > #btn-new-char')`));
    await b.evaluate(`window.__urlBefore = location.hash; window.URL.createObjectURL = () => 'blob:x'; HTMLAnchorElement.prototype.click = function () {}; ${homeCard}.querySelector('.card-export').click()`); await sleep(100);
    check('a card button keeps its own job', await b.evaluate(`location.hash === window.__urlBefore`));
    await b.evaluate(`${homeCard}.querySelector('.char-card-name').click()`); await sleep(1500);
    check('clicking the card opens the character', await b.evaluate(`location.hash.startsWith('#sheet/')`));

    console.log('\n-- Save DC, Proficiency, Inspiration and passives');
    await openFixture(b, { charClass: 'Wizard', charLevel: '5', spellcastingAbility: 'int', int: 18, wis: 12, cha: 16, armorClass: 12, feats: ['Observant'],
      charSpells: [{ name: 'Hold Person', level: 2, prepared: true }, { name: 'Fire Bolt', level: 0, prepared: true }, { name: 'Command', level: 1, prepared: true, featSource: 'Magic Initiate', featSpellAbility: 'cha' }] });
    const dcTile = () => b.evaluate(`['dc-tile-value', 'dc-tile-sub', 'dc-tile-label'].map(id => document.getElementById(id).textContent).join(' | ')`);
    check('the strip shows proficiency and the class spell DC with its attack', await b.evaluate(`document.querySelector('.combat-grid #profBonus').textContent === '+3'`) && await dcTile() === 'DC 15 | +7 to hit · Intelligence | Wizard spells', await dcTile());
    check('passives: Perception and Investigation get Observant, Insight does not', await b.evaluate(`['passivePerception', 'passiveInvestigation', 'passiveInsight'].map(id => document.getElementById(id).textContent).join()`) === '16,19,11',
      await b.evaluate(`['passivePerception', 'passiveInvestigation', 'passiveInsight'].map(id => document.getElementById(id).textContent).join()`));
    const passives = () => b.evaluate(`['passivePerception', 'passiveInvestigation', 'passiveInsight'].map(id => document.getElementById(id).textContent + (document.getElementById(id).dataset.condTag ? '!' : '')).join()`);
    await b.evaluate(`document.getElementById('btn-conditions-open').click(); document.querySelector('#conditions-grid [data-condition="Poisoned"]').click()`); await sleep(40);
    check('disadvantage on checks takes 5 off every passive, and tags it', await passives() === '11!,14!,6!', await passives());
    await b.evaluate(`document.querySelector('.cond-chip-x[data-remove="Poisoned"]').click(); CharStore.sv('combat_exhaustion', 1); Sheet.recalcAll()`); await sleep(40);
    check('exhaustion does the same', await passives() === '11!,14!,6!', await passives());
    await b.evaluate(`CharStore.sv('combat_exhaustion', 0); Sheet.recalcAll()`); await sleep(40);
    check('and they come back when it ends', await passives() === '16,19,11', await passives());
    // The window showing where a number comes from opens anywhere over its button, not only over the number.
    const tipAt = async (sel, where = 'center') => {
      await b.evaluate(`document.querySelector('${sel}').scrollIntoView({ block: 'center' })`); await sleep(150);
      const pt = await b.evaluate(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return '${where}' === 'corner' ? { x: r.left + 5, y: r.bottom - 5 } : { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 }); await sleep(60);
      await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y }); await sleep(120);
      return { pt, title: await b.evaluate(`document.querySelector('#calc-tip-active .calc-tip-title')?.textContent || ''`) };
    };
    const tipTitles = [(await tipAt('.save-tile[data-save-ab="wis"]', 'corner')).title, (await tipAt('.passive-row[data-passive="insight"] label')).title, (await tipAt('#btn-init-misc')).title];
    check('the window opens over the whole button: a save\'s corner, a passive\'s name, a stat\'s caption', tipTitles.join('|') === 'Wisdom Save|Passive Insight|Initiative', tipTitles.join('|'));
    const { pt: insightPt } = await tipAt('.passive-row[data-passive="insight"] label');
    check('the window wears the Arcane card: rounded, a pill for each source, the total on a gilded band', await b.evaluate(`(() => {
      const t = document.getElementById('calc-tip-active'); if (!t) return false;
      return getComputedStyle(t).borderTopLeftRadius === '12px' && getComputedStyle(t.querySelector('.calc-tip-val')).borderTopLeftRadius === '999px'
        && getComputedStyle(t.querySelector('.calc-tip-total')).borderTopStyle === 'solid' && getComputedStyle(t.querySelector('.calc-tip-title'), '::before').rotate === '45deg';
    })()`));
    for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, x: insightPt.x, y: insightPt.y, button: 'left', clickCount: 1 });
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: insightPt.x + 3, y: insightPt.y }); await sleep(120);
    const tipAfterClick = await b.evaluate(`!!document.getElementById('calc-tip-active')`);
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 }); await sleep(60);
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: insightPt.x, y: insightPt.y }); await sleep(120);
    check('a click puts the window away until the pointer leaves', !tipAfterClick && await b.evaluate(`!!document.getElementById('calc-tip-active')`));
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 }); await sleep(60);
    const tipTap = await b.evaluate(`(() => {
      const row = document.querySelector('.passive-row[data-passive="insight"]'), name = row.querySelector('label');
      name.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }));
      name.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      const onName = !!document.getElementById('calc-tip-active');
      row.querySelector('.badge').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      const onNumber = !!document.getElementById('calc-tip-active');
      row.querySelector('.badge').dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
      return [onName, onNumber].join();
    })()`);
    check('a tap on a phone keeps to the number, as before', tipTap === 'false,true', tipTap);
    const passiveCentres = await b.evaluate(`[...document.querySelectorAll('.passives-box .passive-row')].map(r => {
      const box = r.getBoundingClientRect(), mid = box.left + box.width / 2, v = r.querySelector('.badge').getBoundingClientRect();
      const icon = parseFloat(getComputedStyle(r, '::before').width), gap = parseFloat(getComputedStyle(r).columnGap);
      const rg = document.createRange(); rg.selectNodeContents(r.querySelector('label')); const t = rg.getBoundingClientRect();
      return Math.round(Math.max(Math.abs(t.left + t.width / 2 - mid), Math.abs((v.left - gap - icon + v.right) / 2 - mid)) * 10) / 10;
    })`);
    check('each passive sits centred in its tile, sigil and number together, the name under them', passiveCentres.length === 3 && passiveCentres.every(d => d < 2.5), JSON.stringify(passiveCentres));
    // Every stat row opens a card from a plain caption (it used to be plaques, a menu and a browser prompt).
    check('each stat row opens its card from a plain caption button', await b.evaluate(`(() => { const label = document.querySelector('.combat-box:has(#initiative) .combat-label'); return label.id === 'btn-init-misc' && label.tagName === 'BUTTON' && label.textContent === 'Initiative' && label.getAttribute('aria-haspopup') === 'dialog' && !label.classList.contains('hp-recalc-label') && ['init', 'speed', 'prof', 'dc'].every(s => document.querySelector('.stat-row[data-stat="' + s + '"] > .stat-open')); })()`));
    await b.evaluate(`document.getElementById('btn-init-misc').click()`); await sleep(40);
    const initCard = await b.evaluate(`(() => { const c = document.getElementById('stat-card'); return c ? [c.dataset.stat, document.activeElement.dataset.act, c.querySelector('.sc-parts li')?.textContent, !!c.querySelector('.sc-step[data-step="init"]')].join('|') : 'none'; })()`);
    check('Initiative opens a card: what makes it, another bonus, and Roll ready to press', /^init\|roll\|Dexterity modifier[+-]\d+\|true$/.test(initCard), initCard);
    const initBefore = Number(await b.evaluate(`document.getElementById('initiative').textContent`));
    await b.evaluate(`document.querySelector('#stat-card .sc-step button[data-d="1"]').click()`); await sleep(30);
    await b.evaluate(`document.querySelector('#stat-card .sc-step button[data-d="1"]').click()`); await sleep(30);
    const initAfter = await b.evaluate(`[CharStore.lv('initiativeMisc'), document.getElementById('initiative').textContent, document.querySelector('#stat-card .sc-value').textContent].join('|')`);
    const signed = n => (n >= 0 ? '+' : '') + n;
    const initWant = `2|${signed(initBefore + 2)}|${signed(initBefore + 2)}`;
    check('its + adds another bonus, to the card and the row at once', initAfter === initWant, `${initAfter} (want ${initWant})`);
    await b.evaluate(`(i => { i.value = '0'; i.dispatchEvent(new Event('change', { bubbles: true })); })(document.querySelector('#stat-card .sc-step input'))`); await sleep(30);
    await b.evaluate(`document.querySelectorAll('.roll-toast').forEach(t => t.remove()); document.querySelector('#stat-card [data-act="roll"]').click()`); await sleep(150);
    check('Roll initiative rolls it, and the card closes', await b.evaluate(`!document.getElementById('stat-card') && CharStore.lv('initiativeMisc') === 0 && !!document.querySelector('.roll-toast')`));
    await b.evaluate(`document.querySelectorAll('.roll-toast').forEach(t => t.remove()); document.getElementById('initiative').click()`); await sleep(150);
    check('the Initiative number itself still rolls, with no card', await b.evaluate(`!document.getElementById('stat-card') && !!document.querySelector('.roll-toast')`));
    await b.evaluate(`document.querySelectorAll('.roll-toast').forEach(t => t.remove()); document.querySelector('.prof-tile .stat-open').click()`); await sleep(40);
    const profCard = await b.evaluate(`(() => { const c = document.getElementById('stat-card'); return c ? [c.querySelector('.sc-value').textContent, c.querySelector('.sc-tiers .is-now')?.textContent, c.querySelector('.sc-note')?.textContent].join('|') : 'none'; })()`);
    check('Proficiency opens a card with the bonus by level, this one lit', profCard === '+3|+3Lv 5–8|It rises to +4 at level 9.', profCard);
    await b.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await sleep(20);
    check('Escape closes a card and gives focus back to its row', await b.evaluate(`!document.getElementById('stat-card') && document.activeElement.dataset.stat === 'prof' && document.querySelector('.prof-tile .stat-open').getAttribute('aria-expanded') === 'false'`));
    const acShown = () => b.evaluate(`document.getElementById('armorClass').value + '/' + CharStore.lv('armorClass')`);
    const acBefore = await acShown();
    await b.evaluate(`document.querySelector('.cover-btn[data-cover="2"]').click()`); await sleep(30);
    const acHalf = await acShown();
    await b.evaluate(`document.querySelector('.cover-btn[data-cover="5"]').click()`); await sleep(30);
    const acThree = await acShown();
    await b.evaluate(`document.querySelector('.cover-btn[data-cover="5"]').click()`); await sleep(30);
    const base = parseInt(acBefore.split('/')[0]);
    check('cover adds to the AC shown, but not to the AC saved', acHalf === `${base + 2}/${base}` && acThree === `${base + 5}/${base}` && await acShown() === acBefore, [acBefore, acHalf, acThree].join(' '));
    // Cover is a stair of stones under the shield, and the shield takes cover behind a rampart that rises with it.
    const coverAt = c => b.evaluate(`(() => { document.querySelector('.cover-btn[data-cover="${c}"]').click(); const box = getComputedStyle(document.querySelector('.ac-cover-box')); return ['--wall-h', '--wall-tag', '--tower-h'].map(v => box.getPropertyValue(v).trim()).join(' '); })()`);
    const steps = await b.evaluate(`[...document.querySelectorAll('.ac-cover-box .cover-btn')].map(b => getComputedStyle(b).getPropertyValue('--blk').trim() + (getComputedStyle(b).borderTopLeftRadius === '0px' ? '' : ' round')).join()`);
    await b.evaluate(`document.querySelector('.cover-btn[data-cover="0"]').click()`);
    const walls = [await coverAt('2'), await coverAt('5'), await coverAt('total'), await coverAt('0')];
    check('cover is a stair of stones, low to high, each saying its bonus, and none of it round', steps === '5px,14px,20px,26px', steps);
    check('the shield takes cover: a rampart marked +2 or +5 rises before it, and at total cover a tower hides it', walls.join(' | ') === "18px '+2' 0px | 30px '+5' 0px | 0px '' 84px | 0px '' 0px", walls.join(' | '));
    const coverFonts = () => b.evaluate(`[getComputedStyle(document.querySelector('.cover-btn[data-cover="2"]'), '::after').fontFamily, getComputedStyle(document.querySelector('.ac-cover-layout'), '::before').fontFamily, getComputedStyle(document.querySelector('.cover-btn[data-cover="5"]'), '::after').content].join(' | ')`);
    const fontsBefore = await coverFonts();
    const fontWas = await b.evaluate(`(() => { const was = document.querySelector('.font-btn.active'); [...document.querySelectorAll('.font-btn')].find(x => x !== was)?.click(); return was?.dataset.font || ''; })()`); await sleep(30);
    const fontsAfter = await coverFonts();
    await b.evaluate(`document.querySelector('.font-btn[data-font="${fontWas}"]')?.click()`); await sleep(30);
    const stairTop = c => b.evaluate(`(() => { document.querySelector('.cover-btn[data-cover="${c}"]').click(); return Math.round(document.querySelector('.cover-btn[data-cover="0"]').getBoundingClientRect().top); })()`);
    const stairAt = [await stairTop('0'), await stairTop('total')]; await stairTop('0');
    check('the tower rises past the shield without pushing the stair down', stairAt[0] === stairAt[1], stairAt.join(' → '));
    check('the cover numbers keep the interface font, whatever font is picked', !!fontWas && fontsBefore === fontsAfter && /system-ui/.test(fontsBefore) && fontsBefore.endsWith('"+5"'), `${fontsBefore} → ${fontsAfter}`);
    check('Armor Class sits on its shield, with the cover buttons in a row under it',await b.evaluate(`(() => { const num = document.getElementById('armorClass').getBoundingClientRect(); const pies = [...document.querySelectorAll('.ac-cover-box .cover-btn')].map(b => b.getBoundingClientRect()); return pies.every(p => p.top > num.bottom - 4 && Math.abs(p.top - pies[0].top) < 2 && p.width < 30); })()`));
    await b.evaluate(`document.querySelector('.insp-tile').click()`); await sleep(30);
    check('the Inspiration tile toggles inspiration', await b.evaluate(`CharStore.lv('inspiration') === true && document.querySelector('.insp-tile input').checked`));
    check('with two DCs, the title opens a card to choose from', await b.evaluate(`(() => { const t = document.getElementById('dc-tile-btn'); return t.classList.contains('stat-open') && !t.classList.contains('hp-recalc-label') && document.getElementById('dc-tile').classList.contains('has-menu'); })()`));
    await b.evaluate(`document.getElementById('dc-tile-btn').click()`); await sleep(30);
    check('the card works the DC out, and lists both to choose from', await b.evaluate(`[...document.querySelectorAll('#stat-card .sc-opt')].map(o => o.dataset.key + ' ' + o.querySelector('b').textContent).join() === 'spell:int DC 15,spell:cha DC 14' && document.querySelector('#stat-card .sc-formula').textContent === '8 base + 3 proficiency + 4 Intelligence = 15'`),
      await b.evaluate(`document.getElementById('stat-card')?.innerText.replace(/\\n+/g, ' | ')`));
    await b.evaluate(`document.querySelector('#stat-card .sc-opt[data-key="spell:cha"]').click()`); await sleep(20);
    check('picking one shows it, and it is remembered', await dcTile() === 'DC 14 | +6 to hit · Charisma | Magic Initiate spells' && await b.evaluate(`CharStore.lv('dcTileKey') === 'spell:cha' && document.querySelector('#stat-card .sc-opt.is-on').dataset.key === 'spell:cha'`));
    await b.evaluate(`Sheet._closeStatCard()`);
    const castFirst = async name => { await b.evaluate(`SpellPopup.open(DndData.spells.find(s => s.name === ${JSON.stringify(name)}))`); await sleep(40); await b.evaluate(`document.querySelector('.spell-popup [data-cast]').click()`); await sleep(60); await b.evaluate(`SpellPopup.close()`); await sleep(20); };
    await castFirst('Hold Person');
    check('casting a spell with a save switches to its DC and names it', await dcTile() === 'DC 15 | Hold Person · Intelligence | Wizard spells', await dcTile());
    await castFirst('Fire Bolt');
    check('a spell with no save leaves it alone', await dcTile() === 'DC 15 | Hold Person · Intelligence | Wizard spells', await dcTile());
    await castFirst('Command');
    check('a feat spell switches to the feat ability DC', await dcTile() === 'DC 14 | Command · Charisma | Magic Initiate spells', await dcTile());
    await openFixture(b, { charClass: 'Fighter', charLevel: '3', charSubclass: 'Battle Master', str: 16, dex: 12 });
    check('a Battle Master gets the maneuver DC, with nothing to choose', await dcTile() === 'DC 13 | Strength | Maneuvers' && await b.evaluate(`!document.getElementById('dc-tile').classList.contains('has-menu')`), await dcTile());
    await openFixture(b, { charClass: 'Barbarian', charLevel: '3', charRace: 'Human' });
    check('with no DC to show, the tile goes and Inspiration takes the space', await b.evaluate(`document.getElementById('dc-tile').hidden && document.querySelector('.combat-grid').classList.contains('no-dc') && document.querySelector('.insp-tile').getBoundingClientRect().width > 200`));
    await openFixture(b, { charClass: 'Fighter', charLevel: '1', dex: 14 });
    await b.evaluate(`document.querySelector('.cover-btn[data-cover="2"]').click()`); await sleep(30);
    check('with no AC entered, cover starts from 10 + Dex', await b.evaluate(`document.getElementById('armorClass').value`) === '14', await b.evaluate(`document.getElementById('armorClass').value`));
    await b.evaluate(`document.querySelector('.cover-btn[data-cover="0"]').click()`); await sleep(30);
    // The sheet fills in an unarmored character's AC (10 + Dex), so leaving cover goes back to that, with nothing of the cover left.
    check('and leaving cover goes back to the AC without it, with no number left behind', await b.evaluate(`document.getElementById('armorClass').value`) === '12', await b.evaluate(`document.getElementById('armorClass').value`));

    console.log('\n-- The Arcane look');
    await openFixture(b, { charClass: 'Wizard', charLevel: '5', spellcastingAbility: 'int', int: 18, hpMax: 30, hpCurrent: 30, charXP: 14000,
      charSpells: [{ name: 'Fireball', level: 3, prepared: true }],
      inventory: [{ itemId: 'r1', name: 'Staff of Power', category: 'gear', qty: 1, rarity: 'very rare' }, { itemId: 'r2', name: 'Potion of Healing', category: 'gear', qty: 1, rarity: 'common' }] });
    const panelLook = () => b.evaluate(`getComputedStyle(document.getElementById('attacks-box')).backgroundImage.includes('gradient')`);
    check('the Arcane look is on by default, with framed panels', await b.evaluate(`document.documentElement.dataset.skin === 'arcane' && document.querySelector('.skin-btn[data-skin="arcane"]').classList.contains('active')`) && await panelLook());
    check('opening a character floats nothing', await b.evaluate(`!document.querySelector('.fx-float') && !document.querySelector('.hp-box').classList.contains('fx-hit')`));
    const rect = sel => `document.querySelector('${sel}').getBoundingClientRect()`;
    check('the banner shows a portrait, here the first letter of the name', await b.evaluate(`document.getElementById('hero-portrait-initial').textContent === 'C' && document.getElementById('hero-portrait-img').hidden && ${rect('#hero-portrait')}.width > 60`));
    check('the XP bar shows the way to the next level', await b.evaluate(`document.getElementById('hero-xp').classList.contains('is-ready') && document.getElementById('hero-xp-fill').style.width === '100%' && /Level 6 is ready/.test(document.getElementById('hero-xp-text').textContent)`),
      await b.evaluate(`document.getElementById('hero-xp-text').textContent`));
    check('the hit points sit inside the health bar, with the maximum beside them', await b.evaluate(`(() => { const bar = ${rect('#hp-bar')}, num = ${rect('#hpCurrent')}; return num.left >= bar.left && num.right <= bar.right && num.top >= bar.top - 2 && num.bottom <= bar.bottom + 2 && document.querySelector('.hp-current-box').dataset.max === '30'; })()`));
    check('the stats are a list: one compact row each, in one column', await b.evaluate(`(() => { const rows = ['.init-tile', '.speed-tile', '.prof-tile', '.dc-tile', '.insp-tile'].map(s => document.querySelector(s).getBoundingClientRect()); return rows.every(r => r.height < 60 && Math.abs(r.left - rows[0].left) < 2) && rows.every((r, i) => !i || r.top > rows[i - 1].top); })()`));
    check('the abilities form a grid of three across', await b.evaluate(`(() => { const tops = [...document.querySelectorAll('.ability-block')].map(b => Math.round(b.getBoundingClientRect().top)); return tops[0] === tops[1] && tops[1] === tops[2] && tops[3] > tops[0] && tops[3] === tops[5]; })()`));
    const VALUES = `['#initiative', '.speed-tile .spin-wrap', '#profBonus', '#dc-tile-value', '.insp-state']`;
    check('the values in the stat list end on one edge, Speed included', await b.evaluate(`(() => { const rights = ${VALUES}.map(s => document.querySelector(s).getBoundingClientRect().right); return Math.max(...rights) - Math.min(...rights) < 1.5; })()`),
      await b.evaluate(`${VALUES}.map(s => Math.round(document.querySelector(s).getBoundingClientRect().right)).join()`));
    // Speed is set in its card, five feet at a time; the number in the row is for reading.
    check('Speed in the row is for reading, with no − and + around it', await b.evaluate(`document.getElementById('speed').readOnly && !document.querySelector('.speed-tile .spin-btn')`));
    const speedNow = () => b.evaluate(`document.getElementById('speed').value`);
    await b.evaluate(`document.querySelector('.speed-tile .stat-open').click()`); await sleep(30);
    const speedBase = Number(await b.evaluate(`document.querySelector('#stat-card .sc-step input').value`));
    await b.evaluate(`document.querySelector('#stat-card .sc-step button[data-d="1"]').click()`); await sleep(20);
    const speedUp = await speedNow();
    await b.evaluate(`document.querySelector('#stat-card .sc-step button[data-d="-1"]').click()`); await sleep(20);
    check('its card steps it five feet at a time, and it is kept', +speedUp === speedBase + 5 && +(await speedNow()) === speedBase && await b.evaluate(`Number(CharStore.lv('speed')) === ${speedBase}`), `${speedBase} → ${speedUp}`);
    await b.evaluate(`Sheet._closeStatCard()`);
    check('the titles you can click are gilded plaques with a mark for what they do', await b.evaluate(`['#btn-hp-recalc', '#btn-death-save-roll'].every(s => { const el = document.querySelector(s), cs = getComputedStyle(el); return cs.clipPath.startsWith('polygon') && parseFloat(cs.left) === 0 && getComputedStyle(el, '::after').maskImage.includes('svg'); })`));
    check('and they stay where their titles were', await b.evaluate(`(() => { const r = s => document.querySelector(s).getBoundingClientRect(); return Math.abs(r('#btn-hp-recalc').left - r('#hp-bar').left) < 6 && r('#btn-death-save-roll').right < r('.death-saves-grid').left && r('#btn-init-misc').right < r('#initiative').left; })()`));
    check('boxes have a gilded top edge, and no corner pieces', await b.evaluate(`(() => {
      const edged = cs => cs.backgroundImage.includes('linear-gradient(90deg') && !cs.backgroundImage.includes('radial-gradient(circle at');
      const grid = document.querySelector('.combat-grid');
      return ['#attacks-box', '.ability-block', '.play-status'].every(s => edged(getComputedStyle(document.querySelector(s)))) && edged(getComputedStyle(grid, '::before'));
    })()`));
    const svgs = [...fs.readFileSync(path.join(__dirname, '..', 'arcane.css'), 'utf8').matchAll(/url\("data:image\/svg\+xml,([^"]*)"\)/g)].map(m => decodeURIComponent(m[1]));
    const badSvg = await b.evaluate(`${JSON.stringify(svgs)}.filter(s => new DOMParser().parseFromString(s, 'image/svg+xml').querySelector('parsererror')).length`);
    check('every picture in the Arcane look is a valid drawing', svgs.length > 10 && badSvg === 0, `${badSvg} of ${svgs.length} broken`);
    await b.evaluate(`document.querySelector('.cover-btn[data-cover="2"]').click()`); await sleep(30);
    check('the armor class caption names the cover in use', await b.evaluate(`getComputedStyle(document.querySelector('.ac-cover-box > .combat-label'), '::after').content.includes('half cover')`));
    await b.evaluate(`document.querySelector('.cover-btn[data-cover="2"]').click()`); await sleep(30);
    await b.evaluate(`CharStore.sv('hpCurrent', 18)`); await sleep(30);
    check('a loss floats its number, shakes the box, and the ghost bar follows', await b.evaluate(`(() => { const f = [...document.querySelectorAll('.fx-float')].pop(); return f?.textContent === '−12' && f.classList.contains('is-loss') && document.querySelector('.hp-box').classList.contains('fx-hit') && document.getElementById('hp-bar-trail').style.width === '60%'; })()`));
    await b.evaluate(`CharStore.sv('hpCurrent', 25)`); await sleep(30);
    check('a heal floats a gain and glows', await b.evaluate(`[...document.querySelectorAll('.fx-float')].pop()?.textContent === '+7' && document.querySelector('.hp-box').classList.contains('fx-heal')`));
    // Healing flashes inside the box like a hit, not as a ring around it, and its ghost leads the bar.
    check('a heal flashes green inside the box, and the bar fills up to its ghost', await b.evaluate(`(() => { const box = document.querySelector('.hp-box'), a = getComputedStyle(box, '::after');
      return getComputedStyle(box).animationName === 'fx-lift' && a.animationName === 'fx-flash' && a.inset === '0px' && /rgba\\(63, 196, 119/.test(a.backgroundImage) && document.getElementById('hp-bar').classList.contains('is-gaining'); })()`));
    const tempState = () => b.evaluate(`(() => { const box = document.querySelector('.hp-box'), bar = document.getElementById('hp-bar-temp'), badge = box.querySelector('.hp-temp-badge'), f = [...box.querySelectorAll('.fx-float')].pop();
      return { has: box.classList.contains('has-temp'), fx: (box.className.match(/fx-(shield|block)/) || [''])[0], left: Math.round(parseFloat(bar.style.left)), width: Math.round(parseFloat(bar.style.width)), badge: badge && !badge.hidden ? badge.textContent : '', badgeShown: !!badge && getComputedStyle(badge).display !== 'none', float: f ? f.className.split(' ')[1] + ' ' + f.textContent : '' }; })()`);
    await b.evaluate(`CharStore.sv('hpTemp', 10)`); await sleep(30);
    const tempOn = await tempState();
    check('temporary hit points lie over the end of the bar as a shield, with their number beside the hit points', tempOn.has && tempOn.fx === 'fx-shield' && tempOn.left === 67 && tempOn.width === 33 && tempOn.badge === '+10' && tempOn.badgeShown && tempOn.float === 'is-temp +10', tempOn);
    await b.evaluate(`CharStore.sv('hpTemp', 4)`); await sleep(30);
    const tempHit = await tempState();
    check('a hit they soak up alone shakes the box blue and floats in blue', tempHit.fx === 'fx-block' && tempHit.float === 'is-temp −6' && tempHit.badge === '+4', tempHit);
    await b.evaluate(`CharStore.sv('hpTemp', 0)`); await sleep(30);
    const tempOff = await tempState();
    check('with none left, the shield and its number go', !tempOff.has && tempOff.width === 0 && tempOff.badge === '', tempOff);
    await b.evaluate(`CharStore.sv('hpCurrent', 5)`); await sleep(30);
    check('low hit points beat inside the health bar, without spilling past it', await b.evaluate(`(() => { const box = document.querySelector('.hp-box'); return box.classList.contains('is-critical') && !/heartbeat/.test(getComputedStyle(box).animationName) && getComputedStyle(box.querySelector('.hp-bar'), '::before').animationName === 'fx-bar-beat'; })()`));
    check('and at 0 the bar says Down, and the death saves call from inside their own row', await b.evaluate(`(() => { CharStore.sv('hpCurrent', 0); const box = document.querySelector('.hp-box'), ds = document.querySelector('.ds-box'); return ds.classList.contains('is-dying') && !/dying/.test(getComputedStyle(ds).animationName) && getComputedStyle(box.querySelector('.hp-bar'), '::before').content.includes('Down') && getComputedStyle(ds.querySelector('.ds-roll-label')).animationName === 'fx-plaque-call'; })()`));
    const dsLeft = `k => document.querySelector('[data-save="' + k + '"]').getBoundingClientRect().left`;
    check('death saves are a track: successes run toward the ankh, failures toward the gravestone', await b.evaluate(`(x => x('ds2') < x('ds1') && x('ds1') < x('ds0') && x('ds0') < x('df0') && x('df0') < x('df1') && x('df1') < x('df2'))(${dsLeft})`));
    const dsAt = `(k, fx, fy) => { const r = document.querySelector('[data-save="' + k + '"]').getBoundingClientRect(); return document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy)?.dataset.save; }`;
    await b.evaluate(`document.querySelector('.ds-box').scrollIntoView({ block: 'center' })`); await sleep(50);
    check('each chevron takes the click only where it is drawn, even where it nests into the next', await b.evaluate(`(at => at('ds0', 0.08, 0.5) === 'ds0' && at('ds1', 0.92, 0.1) === 'ds1' && at('df0', 0.92, 0.5) === 'df0' && at('df1', 0.08, 0.1) === 'df1')(${dsAt})`),
      await b.evaluate(`(at => [at('ds0', 0.08, 0.5), at('df0', 0.92, 0.5)].join())(${dsAt})`));
    const tip = await b.evaluate(`(() => { const r = document.querySelector('[data-save="ds0"]').getBoundingClientRect(); return { x: r.left + r.width * 0.08, y: r.top + r.height / 2 }; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, x: tip.x, y: tip.y, button: 'left', clickCount: 1 });
    await sleep(50);
    check('clicking the tip of the first success marks that one', await b.evaluate(`CharStore.lv('ds0') === true && !CharStore.lv('ds1') && document.querySelector('[data-save="ds0"]').classList.contains('filled')`));
    const dsCount = p => b.evaluate(`[0, 1, 2].filter(i => CharStore.lv('${p}' + i)).length`);
    await b.evaluate(`document.querySelector('[data-save="ds2"]').click()`);
    check('clicking the third success fills all three, like spell slots', (await dsCount('ds')) === 3 && await b.evaluate(`[0, 1, 2].every(i => document.querySelector('[data-save="ds' + i + '"]').classList.contains('filled'))`));
    check('and the third success says the character is stable', await b.evaluate(`/Three successes/.test(document.getElementById('stable-modal')?.textContent || '')`));
    await b.evaluate(`document.querySelector('#stable-modal [data-act="close"]').click()`);
    await b.evaluate(`document.querySelector('[data-save="ds2"]').click()`);
    check('clicking the last one marked takes back just that one', (await dsCount('ds')) === 2);
    await b.evaluate(`document.querySelector('[data-save="ds0"]').click(); document.querySelector('[data-save="df1"]').click()`);
    check('clicking the first brings it down to one, and failures fill the same way', (await dsCount('ds')) === 1 && (await dsCount('df')) === 2);
    const dsMark = (s, f) => b.evaluate(`[0, 1, 2].forEach(i => { for (const [p, n] of [['ds', ${s}], ['df', ${f}]]) { CharStore.sv(p + i, i < n); document.querySelector('[data-save="' + p + i + '"]').classList.toggle('filled', i < n); } })`);
    const dsEnd = side => b.evaluate(`getComputedStyle(document.querySelector('.ds-box .death-saves-grid'), '${side}').filter.includes('drop-shadow')`);
    await dsMark(3, 1); await sleep(600);
    check('three successes light the ankh and fade the failures', await dsEnd('::before') && !(await dsEnd('::after')) && await b.evaluate(`getComputedStyle(document.querySelector('[data-save="df0"]')).opacity === '0.35'`));
    await dsMark(1, 3); await sleep(600);
    check('three failures light the gravestone', await dsEnd('::after') && !(await dsEnd('::before')));
    await dsMark(0, 0);
    await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await b.evaluate(`document.querySelectorAll('.fx-float').forEach(f => f.remove()); CharStore.sv('hpCurrent', 20)`); await sleep(30);
    check('asking for less motion floats nothing', await b.evaluate(`!document.querySelector('.fx-float')`));
    await b.send('Emulation.setEmulatedMedia', { features: [] });
    check('the abilities have no score bar under them (the mark behind each is its sign)', await b.evaluate(`(() => { const a = getComputedStyle(document.getElementById('int').closest('.ability-block'), '::after'); return a.content === 'none' || (a.maskImage.includes('svg') && a.width === a.height); })()`));
    check('spell cards carry their school, and items their rarity', await b.evaluate(`document.querySelector('.spell-card[data-spell-name="Fireball"]').dataset.school === 'evocation' && [...document.querySelectorAll('.inv-card')].map(c => c.dataset.rarity || '-').sort().join() === '-,very-rare'`),
      await b.evaluate(`[...document.querySelectorAll('.inv-card')].map(c => c.dataset.rarity || '-').join()`));
    check('enough XP for the next level makes the level badge call out', await b.evaluate(`document.getElementById('btn-level-up').classList.contains('is-ready')`));
    await b.evaluate(`const xp = document.getElementById('charXP'); xp.value = 9000; xp.dispatchEvent(new Event('change', { bubbles: true }));`); await sleep(20);
    check('and stops once it falls short', await b.evaluate(`!document.getElementById('btn-level-up').classList.contains('is-ready')`));
    // Typing XP previews it on the bar; Enter applies it, and the bar runs to it.
    const xpState = () => b.evaluate(`(() => { const g = document.querySelector('.hero-xp-ghost'); return [document.getElementById('hero-xp-fill').style.width, g && !g.hidden ? g.style.left + '+' + g.style.width : '-', document.getElementById('hero-xp-text').textContent].join(' | '); })()`);
    const typeXp = async text => { await b.evaluate(`(x => { x.focus(); x.select(); })(document.getElementById('charXP'))`); await b.send('Input.insertText', { text }); await sleep(30); };
    const xpKey = async (key, code) => { await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code }); await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code }); };
    await typeXp('11000');
    const typedXp = await xpState();
    check('typing XP shows what it adds on the bar, and waits for Enter', typedXp === '33.3% | 33.3%+26.7% | +2,000 XP · Enter to add', typedXp);
    await xpKey('Enter', 13); await sleep(60);
    const appliedXp = await b.evaluate(`[parseFloat(document.getElementById('hero-xp-fill').style.width), document.getElementById('hero-xp').classList.contains('fx-xp-gain'), document.querySelector('.fx-xp-float.is-gain')?.textContent, document.activeElement.id !== 'charXP', CharStore.lv('charXP')].join()`);
    check('Enter applies it: the bar runs to it with a spark, and the gain floats up', appliedXp === '60,true,+2,000 XP,true,11000', appliedXp);
    await typeXp('500'); await xpKey('Escape', 27); await sleep(30);
    check('Escape puts the old XP back', await b.evaluate(`document.getElementById('charXP').value === '11000' && Number(CharStore.lv('charXP')) === 11000 && document.querySelector('.hero-xp-ghost').hidden && parseFloat(document.getElementById('hero-xp-fill').style.width) === 60`),
      await xpState());
    await typeXp('14000');
    const levelText = await b.evaluate(`document.getElementById('hero-xp-text').textContent`);
    await xpKey('Enter', 13); await sleep(60);
    const openAtOnce = await b.evaluate(`document.getElementById('levelup-backdrop').style.display === 'flex'`);
    await sleep(900);
    const xpBurst = await b.evaluate(`document.getElementById('hero-xp').classList.contains('fx-xp-level') && document.querySelector('.fx-xp-float.is-level')?.textContent === 'Level 6!' && document.querySelectorAll('.fx-xp-spark').length >= 10`);
    await sleep(1200);
    check('reaching a level bursts the bar, then the level-up opens', levelText === '+3,000 XP · Enter to level up' && !openAtOnce && xpBurst && await b.evaluate(`document.getElementById('levelup-backdrop').style.display === 'flex'`), `${levelText} ${openAtOnce} ${xpBurst}`);
    await b.evaluate(`LevelUp.close()`); await sleep(30);
    check('closing it puts the XP and the bar back', await b.evaluate(`document.getElementById('charXP').value === '11000' && parseFloat(document.getElementById('hero-xp-fill').style.width) === 60`), await xpState());
    await b.evaluate(`(() => { const btn = document.getElementById('btn-add-attack'); const r = btn.getBoundingClientRect(); btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: r.left + 5, clientY: r.top + 5 })); })()`);
    check('pressing a button sends out a ripple', await b.evaluate(`!!document.querySelector('#btn-add-attack .fx-ripple')`));
    await b.evaluate(`Dice.showResult('Test roll', { used: 20, r1: 20, total: 25, modifier: 5 })`); await sleep(30);
    check('a natural 20 gets the critical roll card', await b.evaluate(`document.querySelector('.roll-toast').classList.contains('is-crit')`));
    await b.evaluate(`Dice.showResult('Test roll', { used: 1, r1: 1, total: 6, modifier: 5 })`); await sleep(30);
    check('a natural 1 gets the fumble card', await b.evaluate(`document.querySelector('.roll-toast').classList.contains('is-fumble')`));
    await b.evaluate(`document.querySelector('.roll-toast')?.remove(); document.querySelector('.skin-btn[data-skin="classic"]').click()`); await sleep(50);
    check('Classic brings back the plain look, and is remembered', await b.evaluate(`document.documentElement.dataset.skin === 'classic' && localStorage.getItem('dnd14_skin') === 'classic'`) && !(await panelLook()));
    await b.evaluate(`CharStore.sv('hpCurrent', 12)`); await sleep(30);
    check('the Classic look has no floating numbers', await b.evaluate(`!document.querySelector('.fx-float')`));
    await b.evaluate(`document.querySelector('.skin-btn[data-skin="arcane"]').click()`); await sleep(50);
    check('and Arcane comes back', await b.evaluate(`document.documentElement.dataset.skin === 'arcane'`) && await panelLook());

    console.log('\n-- The nameplate header');
    check('the name, class, race, background and alignment share one line', await b.evaluate(`(() => { const mid = s => { const r = document.querySelector(s).getBoundingClientRect(); return r.top + r.height / 2; }; const m = mid('#charName'); return ['#class-summary-btn', '#charRace', '#charBackground', '#charAlignment'].every(s => Math.abs(mid(s) - m) < 12); })()`));
    check('the XP bar is a slim track beneath them', await b.evaluate(`(() => { const bar = document.getElementById('hero-xp').getBoundingClientRect(), name = document.getElementById('charName').getBoundingClientRect(); return bar.height <= 8 && bar.top > name.bottom && bar.width > 300; })()`));
    await b.evaluate(`document.querySelector('.info-field-background .field-label').click()`);
    check('a click anywhere on a chip puts you in its box', await b.evaluate(`document.activeElement === document.getElementById('charBackground')`));
    await b.evaluate(`document.activeElement.blur()`);
    await b.evaluate(`document.getElementById('class-summary-btn').click()`); await sleep(50);
    check('the class breakdown opens over the sheet, not behind it', await b.evaluate(`(() => { const r = document.getElementById('class-popover').getBoundingClientRect(); return r.height > 40 && !!document.elementFromPoint(r.left + 20, r.bottom - 8)?.closest('#class-popover'); })()`));
    await b.evaluate(`document.getElementById('class-summary-btn').click()`); await sleep(30);
    check('the level badge rises into an arrow on hover, with no text squeezed in', await (async () => {
      await b.send('DOM.enable'); await b.send('CSS.enable');
      const { result: { root } } = await b.send('DOM.getDocument');
      const { result: { nodeId } } = await b.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#btn-level-up' });
      await b.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] });
      // The arrow fades in; wait for it rather than reading it mid-fade.
      const ok = await b.waitFor(`(() => { const a = getComputedStyle(document.getElementById('btn-level-up'), '::before'); return a.content === '""' && a.maskImage.includes('svg') && parseFloat(a.opacity) > 0.9; })()`, 3000);
      await b.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
      return ok;
    })());

    console.log('\n-- Proficiencies & Languages');
    await openFixture(b, { charClass: 'Rogue', charLevel: '5', charRace: 'Elf', charSubrace: 'High', languages: ['Common', 'Elvish'], classLanguages: ["Thieves' Cant"] });
    const profText = () => b.evaluate(`CharStore.lv('profLanguages')`);
    const kinds = () => b.evaluate(`[...document.querySelectorAll('.prof-kind.is-on')].map(k => k.dataset.kind + (k.classList.contains('is-custom') ? '*' : '')).join()`);
    check('armor and weapon kinds are tiles, lit for what the class gives', (await kinds()) === 'light,simple' && await b.evaluate(`document.querySelectorAll('.prof-kind').length === 6`), await kinds());
    check("a High Elf's weapon training counts, without doubling the rogue's longswords or listing bows that Simple covers", await b.evaluate(`(() => { const names = [...document.querySelectorAll('.prof-chip[data-group="weapons"]')].map(c => c.dataset.name); return names.includes('Longbows') && !names.includes('Shortbows') && names.filter(n => /^longsword/i.test(n)).length === 1; })()`) && /Longbows/.test(await profText()),
      await b.evaluate(`[...document.querySelectorAll('.prof-chip[data-group="weapons"]')].map(c => c.dataset.name).join()`));
    await b.evaluate(`document.querySelector('.prof-kind[data-kind="light"]').click()`); await sleep(30);
    check("what the class gives can't be clicked away", (await kinds()) === 'light,simple');
    await b.evaluate(`document.querySelector('.prof-kind[data-kind="medium"]').click()`); await sleep(30);
    check('a kind the DM grants lights up as your own, and counts', (await kinds()) === 'light,medium*,simple' && /Armor: Light, Medium/.test(await profText()));
    await b.evaluate(`document.querySelector('.prof-kind[data-kind="medium"]').click()`); await sleep(30);
    check('and clicks off again', (await kinds()) === 'light,simple');
    const addProf = (group, value) => b.evaluate(`(() => {
      document.querySelector('.prof-add[data-group="${group}"]').click();
      const o = [...document.querySelectorAll('.choice-overlay .cp-option')].find(x => x.dataset.value.toLowerCase() === ${JSON.stringify(value)}.toLowerCase());
      if (o) o.click(); else { document.querySelector('.choice-overlay .cp-custom-input').value = ${JSON.stringify(value)}; document.querySelector('.choice-overlay .cp-custom-add').click(); }
      document.querySelector('.choice-overlay .cp-done').click();
    })()`);
    await addProf('languages', 'sylvan'); await sleep(50);
    check('an added language is named the way the rules write it, with who speaks it', await b.evaluate(`(() => { const c = document.querySelector('.prof-chip[data-name="Sylvan"]'); return !!c && c.classList.contains('is-custom') && c.dataset.kind === 'exotic' && /fey creatures/i.test(c.title) && CharStore.lv('profExtras').languages.some(l => l.toLowerCase() === 'sylvan'); })()`) && /Sylvan/.test(await profText()));
    await b.evaluate(`document.querySelector('.prof-chip[data-name="Sylvan"] .prof-chip-x').click()`); await sleep(50);
    check('and can be taken away', await b.evaluate(`!document.querySelector('.prof-chip[data-name="Sylvan"]')`) && !/Sylvan/.test(await profText()));
    await addProf('tools', 'Lute'); await sleep(50);
    check('an added tool gets its bonus and a row in the skills list', await b.evaluate(`document.querySelector('.prof-chip[data-name="Lute"]')?.dataset.bonus === '+3' && !!document.getElementById('tool-val-tool_lute')`));
    await b.evaluate(`document.querySelector('.roll-toast')?.remove(); document.querySelector('.prof-chip[data-name="Lute"]').click()`); await sleep(30);
    check('and its chip rolls the check', await b.evaluate(`/Lute Check/.test(document.querySelector('.roll-toast')?.textContent || '')`));
    await b.evaluate(`document.querySelector('.roll-toast')?.remove(); document.querySelector('.prof-chip[data-name="Lute"] .prof-chip-x').click()`); await sleep(50);
    check("Thieves' Cant is marked as a secret language", await b.evaluate(`document.querySelector('.prof-chip[data-group="languages"][data-kind="secret"]')?.textContent.includes("Thieves' Cant")`));
    // Languages say where they come from: fixed ones stay put, a pick changes within its choice, yours come off.
    await openFixture(b, { charClass: 'Ranger', charLevel: '3', charRace: 'Half-Elf', charSubrace: 'Standard', spellcastingAbility: 'wis',
      languages: ['Common', 'Elvish', 'Dwarvish'], bgLanguages: { fixed: [], chooseCount: 0 }, favoredEnemies: ['Fiends'],
      subclassChoices: { 'Ranger::favored-enemy-language-1': ['Abyssal'] }, profExtras: { armor: [], weapons: [], tools: [], languages: ['Sylvan'] } });
    await dismissPrompts(b);
    const langTiles = () => b.evaluate(`[...document.querySelectorAll('.prof-grid .prof-chip[data-group="languages"]')].map(c => c.dataset.name + ':' + (c.querySelector('.prof-chip-from')?.textContent || '') + (c.classList.contains('is-pick') ? '*' : '') + (c.querySelector('.prof-chip-x') ? 'x' : '')).join(', ')`);
    const tilesBefore = await langTiles();
    check('each language says where it comes from: the race\'s fixed, a pick (changeable), a feature\'s pick, yours', tilesBefore === 'Common:Race, Elvish:Race, Dwarvish:Your pick*, Abyssal:Favored Enemy*, Sylvan:Added by youx', tilesBefore);
    const sameWidth = await b.evaluate(`(() => { const w = [...document.querySelectorAll('.prof-grid.is-langs > *')].map(c => Math.round(c.getBoundingClientRect().width)); return new Set(w).size === 1; })()`);
    check('the tiles line up: every one the same width', sameWidth);
    const fixedClick = await b.evaluate(`(() => { document.querySelector('.prof-chip[data-name="Common"]').click(); return !document.querySelector('.choice-overlay'); })()`);
    check('a fixed language opens nothing', fixedClick);
    const pickChange = await b.evaluate(`(async () => {
      document.querySelector('.prof-chip.is-pick[data-name="Dwarvish"]').click();
      await new Promise(r => setTimeout(r, 100));
      const pop = document.querySelector('.choice-overlay');
      const title = pop.querySelector('.choice-title').textContent;
      const elvishClosed = pop.querySelector('.cp-option[data-value="Elvish"]').getAttribute('aria-disabled') === 'true';
      pop.querySelector('.cp-option[data-value="Giant"]').click();
      pop.querySelector('.cp-done').click();
      await new Promise(r => setTimeout(r, 150));
      document.querySelector('.prof-chip.is-pick[data-name="Abyssal"]').click();
      await new Promise(r => setTimeout(r, 100));
      const pop2 = document.querySelector('.choice-overlay');
      pop2.querySelector('.cp-option[data-value="Infernal"]').click();
      pop2.querySelector('.cp-done').click();
      await new Promise(r => setTimeout(r, 150));
      return [title, elvishClosed, CharStore.lv('languages').join('/'), JSON.stringify(CharStore.lv('subclassChoices')['Ranger::favored-enemy-language-1'])].join(' | ');
    })()`);
    check('a pick changes to another language of the same choice, with those known closed', pickChange === 'Change Dwarvish | true | Common/Elvish/Giant | ["Infernal"]', pickChange);
    const tilesAfter = await langTiles();
    check('and shows as the new language, still a pick', tilesAfter === 'Common:Race, Elvish:Race, Giant:Your pick*, Infernal:Favored Enemy*, Sylvan:Added by youx', tilesAfter);
    const addPop = await b.evaluate(`(() => { document.querySelector('.prof-add[data-group="languages"]').click(); const pop = document.querySelector('.choice-overlay'); const r = [pop.querySelector('.choice-title').textContent, pop.querySelector('.cp-option[data-value="Giant"]').getAttribute('aria-disabled'), [...pop.querySelectorAll('.cp-group')].map(g => g.textContent).join('/')].join(' | '); pop.querySelector('.cp-cancel').click(); return r; })()`);
    check('adding opens the themed pick window, grouped, with what you know closed', addPop === 'Add a language | true | Standard/Exotic/Secret', addPop);
    await openFixture(b, { charClass: 'Druid', charLevel: '1' });
    check("a druid's armor carries the class's metal rule", await b.evaluate(`/will not wear armor or use shields made of metal/i.test(document.querySelector('.prof-group[data-group="armor"] .prof-note')?.textContent || '')`) && (await kinds()) === 'light,medium,shields', await kinds());

    console.log("\n-- The sheet's sections");
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', charSubclass: 'Champion', charRace: 'Dwarf', charSubrace: 'Mountain', str: 16, con: 16, skillProf_athletics: true,
      attacks: [{ name: 'Longsword', ability: 'str', prof: true, damageDice: '1d8', damageType: 'Slashing' }, { name: 'Fire Bolt', ability: 'int', prof: true, damageDice: '1d10', damageType: 'Fire', isSpell: true }] });
    check('saving throws are six tiles, three across, the proficient ones gilded', await b.evaluate(`(() => {
      const rows = [...document.querySelectorAll('#save-list .stat-row')], tops = rows.map(r => Math.round(r.getBoundingClientRect().top));
      const style = ab => getComputedStyle(document.querySelector('.save-prof[data-save-ab="' + ab + '"]').closest('.stat-row')).borderTopStyle;
      return rows.length === 6 && tops[0] === tops[2] && tops[3] > tops[0] && style('str') === 'solid' && style('con') === 'solid' && style('dex') === 'dashed';
    })()`));
    // The whole tile rolls; proficiency changes only after Edit, so a roll that misses the number can't change it.
    const saveToast = () => b.evaluate(`document.querySelector('.roll-toast')?.textContent.replace(/\\s+/g, ' ') || ''`);
    await b.evaluate(`document.querySelectorAll('.roll-toast').forEach(t => t.remove()); document.querySelector('.save-tile[data-save-ab="dex"] .stat-label').click()`); await sleep(150);
    const dexRoll = await saveToast();
    check('a click anywhere on a saving throw rolls it, and the gem can\'t be ticked by mistake', /Dexterity Save/.test(dexRoll) && await b.evaluate(`CharStore.lv('saveProf_dex') !== true && getComputedStyle(document.querySelector('.save-prof[data-save-ab="dex"]')).pointerEvents === 'none' && document.querySelector('.save-tile[data-save-ab="dex"]').tabIndex === 0`), dexRoll);
    await b.evaluate(`document.querySelectorAll('.roll-toast').forEach(t => t.remove()); document.getElementById('btn-save-edit').click(); document.querySelector('.save-tile[data-save-ab="dex"]').click()`); await sleep(80);
    check('Edit makes a click mark proficiency instead, with no roll', await b.evaluate(`CharStore.lv('saveProf_dex') === true && !document.querySelector('.roll-toast') && document.getElementById('btn-save-edit').textContent === 'Done' && document.querySelector('.save-tile[data-save-ab="dex"]').getAttribute('aria-pressed') === 'true'`));
    await b.evaluate(`document.querySelector('.save-tile[data-save-ab="dex"]').click(); document.getElementById('btn-save-edit').click()`); await sleep(80);
    check('Done goes back to rolling', await b.evaluate(`CharStore.lv('saveProf_dex') === false && document.getElementById('btn-save-edit').textContent === 'Edit' && !document.getElementById('save-list').classList.contains('is-editing')`));
    await b.evaluate(`document.querySelectorAll('.roll-toast').forEach(t => t.remove())`);
    check('each skill shows its ability, and a proficient one stands out', await b.evaluate(`(() => {
      const row = document.getElementById('skill-athletics').closest('.stat-row'), tag = row.querySelector('.stat-tag');
      const plain = document.getElementById('skill-arcana').closest('.stat-row');
      return tag.textContent.trim() === 'STR' && getComputedStyle(tag).display !== 'none' && getComputedStyle(row).backgroundImage !== getComputedStyle(plain).backgroundImage;
    })()`));
    check('each passive has its own sigil', await b.evaluate(`[...document.querySelectorAll('.passives-box .passive-row')].map(r => getComputedStyle(r, '::before').maskImage).filter(m => m.includes('svg')).length === 3`));
    check('each attack carries its damage type, for its mark', await b.evaluate(`[...document.querySelectorAll('#attacks-body tr')].map(r => r.dataset.dmg).join() === 'slashing,fire' && getComputedStyle(document.querySelector('#attacks-body .atk-icon-btn'), '::before').maskImage.includes('svg')`));
    const resRow = name => `[...document.querySelectorAll('.resource-row')].find(r => r.querySelector('.resource-name').textContent === '${name}')`;
    check('a resource counts what is left', await b.evaluate(`${resRow('Second Wind')}?.querySelector('.resource-count').textContent.startsWith('1/1')`));
    await b.evaluate(`${resRow('Second Wind')}.querySelector('.resource-pip').click()`); await sleep(30);
    check('and spending it leaves none, marked as spent', await b.evaluate(`(() => { const r = ${resRow('Second Wind')}; return r.querySelector('.resource-count').textContent.startsWith('0/1') && r.classList.contains('is-spent'); })()`));
    // Charges read the way spell slots do: what's left sits on the right, what's spent empties from the left.
    const pipsRead = await b.evaluate(`(() => {
      CharStore.sv('resources', [{ name: 'Ki', max: 5, used: 2, refresh: 'sr' }]); Sheet.renderResources();
      const row = () => [...document.querySelectorAll('#resources-list .resource-row')].find(r => r.querySelector('.resource-name').textContent === 'Ki');
      const read = () => [...row().querySelectorAll('.resource-pip')].map(p => p.classList.contains('used') ? 'o' : 'x').join('') + ' ' + CharStore.lv('resources')[0].used;
      const out = [read()];
      row().querySelectorAll('.resource-pip')[4].click(); out.push(read());
      row().querySelectorAll('.resource-pip')[0].click(); out.push(read());
      row().querySelectorAll('.resource-pip')[2].click(); out.push(read());
      return out.join(' | ');
    })()`);
    check('charges sit on the right like spell slots; any filled pip spends one, any empty one gets one back', pipsRead === 'ooxxx 2 | oooxx 3 | ooxxx 2 | oooxx 3', pipsRead);
    const slotsRead = await b.evaluate(`(() => {
      const keep = [CharStore.lv('slotMax_1', 0), CharStore.lv('slotUsed_1_0', false)];
      CharStore.sv('slotMax_1', 4); CharStore.sv('slotUsed_1_0', true);
      const box = document.createElement('div'); box.innerHTML = Sheet._slotPipsHtml(1);
      const read = [...box.children].map(x => x.classList.contains('is-full') ? 'x' : 'o').join('');
      CharStore.sv('slotMax_1', keep[0]); CharStore.sv('slotUsed_1_0', keep[1]);
      return read;
    })()`);
    check('spell slots read the same way round', slotsRead === 'oxxx', slotsRead);
    check('the form to add one stays folded until asked for', await b.evaluate(`document.getElementById('resource-add-row').hidden && !document.getElementById('btn-res-add-open').hidden`));
    await b.evaluate(`document.getElementById('btn-res-add-open').click()`); await sleep(30);
    check('and opens ready to type', await b.evaluate(`!document.getElementById('resource-add-row').hidden && document.activeElement === document.getElementById('res-name')`));
    await b.evaluate(`document.getElementById('res-name').value = 'Lucky'; document.getElementById('res-max').value = 3; document.getElementById('btn-add-resource').click()`); await sleep(30);
    check('adding one closes it again', await b.evaluate(`!!${resRow('Lucky')} && document.getElementById('resource-add-row').hidden`));
    check('racial traits lead with the numbers as chips', await b.evaluate(`[...document.querySelectorAll('#race-traits-text .trait-stat')].map(s => s.dataset.kind).join() === 'size,darkvision,resist,lineage' && document.querySelector('#race-info-box .box-title').textContent === 'Racial Traits · Dwarf'`),
      await b.evaluate(`[...document.querySelectorAll('#race-traits-text .trait-stat')].map(s => s.dataset.kind).join()`));
    check('then a card for each trait, with age and languages folded away', await b.evaluate(`(() => {
      const names = [...document.querySelectorAll('#race-traits-text > .trait-list .trait-name')].map(n => n.textContent);
      const lore = document.querySelector('#race-traits-text .trait-lore');
      return names.includes('Stonecunning') && names.includes('Dwarven Resilience') && !names.includes('Age') && !!lore && !lore.open && /Age/.test(lore.querySelector('summary').textContent);
    })()`));
    check('class features show a level gem and a name', await b.evaluate(`(() => { const f = [...document.querySelectorAll('#class-features-text .cf-item')].find(i => /Second Wind/.test(i.textContent)); return f?.querySelector('.cf-level')?.textContent === '1' && f.querySelector('.cf-name').textContent === 'Second Wind'; })()`));
    check('the add-resource button keeps readable text on hover', await (async () => {
      await b.send('DOM.enable');
      const { result: { root } } = await b.send('DOM.getDocument');
      const { result: { nodeId } } = await b.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#btn-res-add-open' });
      await b.send('CSS.enable');
      await b.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] });
      const color = await b.evaluate(`getComputedStyle(document.getElementById('btn-res-add-open')).color`);
      await b.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
      return color !== 'rgb(26, 18, 8)';
    })());

    console.log('\n-- Attack marks');
    await b.evaluate(`document.querySelector('#attacks-body tr .atk-icon-btn').click()`); await sleep(50);
    check('an attack mark opens a picker of icons, with Auto first', await b.evaluate(`(() => { const opts = [...document.querySelectorAll('.atk-icon-picker .atk-icon-opt')]; return opts.length === Sheet.ATTACK_ICONS.length + Sheet.ITEM_ICONS.length + 1 && opts[0].classList.contains('is-auto') && opts[0].classList.contains('is-on'); })()`));
    await b.evaluate(`document.querySelector('.atk-icon-opt[data-icon="axe"]').click()`); await sleep(50);
    check('picking one keeps it with the attack', await b.evaluate(`CharStore.lv('attacks')[0].icon === 'axe' && document.querySelector('#attacks-body tr').dataset.icon === 'axe' && getComputedStyle(document.querySelector('#attacks-body tr .atk-icon-btn'), '::before').maskImage.includes('svg') && document.querySelector('.atk-icon-opt[data-icon="axe"]').classList.contains('is-on')`));
    await b.evaluate(`document.querySelector('.atk-color-opt[data-color="#5aa0f0"]').click()`); await sleep(50);
    check('and a colour of its own, which the damage pill keeps out of', await b.evaluate(`(() => {
      const tr = document.querySelector('#attacks-body tr');
      return CharStore.lv('attacks')[0].iconColor === '#5aa0f0' && getComputedStyle(tr.querySelector('.atk-icon-btn'), '::before').backgroundColor === 'rgb(90, 160, 240)'
        && getComputedStyle(tr.querySelector('.atk-dice-btn')).getPropertyValue('--atk-c').trim() !== '#5aa0f0';
    })()`));
    await b.evaluate(`document.querySelector('.atk-pick-done').click()`); await sleep(30);
    check('Done closes the picker', await b.evaluate(`!document.querySelector('.atk-icon-picker')`));
    await b.evaluate(`document.querySelector('#attacks-body tr .atk-icon-btn').click()`); await sleep(50);
    await b.evaluate(`document.querySelector('.atk-icon-opt.is-auto').click(); document.querySelector('.atk-color-opt.is-auto').click(); document.querySelector('.atk-pick-done').click()`); await sleep(50);
    check('and Auto goes back to the damage type', await b.evaluate(`!CharStore.lv('attacks')[0].icon && !CharStore.lv('attacks')[0].iconColor && !document.querySelector('#attacks-body tr').dataset.icon && !document.querySelector('#attacks-body tr').style.getPropertyValue('--atk-ic')`));

    console.log('\n-- Dying, stable and back');
    const hpTo = n => b.evaluate(`(() => { const i = document.getElementById('hpCurrent'); i.value = ${n}; CharStore.sv('hpCurrent', ${n}); })()`);
    const marks = () => b.evaluate(`[0, 1, 2].filter(i => CharStore.lv('ds' + i)).length + '/' + [0, 1, 2].filter(i => CharStore.lv('df' + i)).length`);
    await hpTo(0);
    await b.evaluate(`document.querySelector('[data-save="ds1"]').click(); document.querySelector('[data-save="df0"]').click()`);
    await b.evaluate(`Sheet._applyHeal(4)`); await sleep(30);
    check('healing from 0 clears the death saves', (await marks()) === '0/0' && (await b.evaluate(`CharStore.lv('hpCurrent')`)) == 4);
    await hpTo(0);
    await b.evaluate(`document.querySelector('[data-save="df1"]').click()`);
    await b.evaluate(`(() => { const r = Math.random; Math.random = () => 0.999; Sheet._rollDeathSave(); Math.random = r; document.querySelector('.roll-toast')?.remove(); })()`); await sleep(30);
    check('a natural 20 brings you back with 1 hit point and clears the saves', (await marks()) === '0/0' && (await b.evaluate(`CharStore.lv('hpCurrent')`)) == 1);
    await hpTo(0);
    await b.evaluate(`(() => { const r = Math.random; Math.random = () => 0.6; for (let i = 0; i < 3; i++) Sheet._rollDeathSave(); Math.random = r; document.querySelectorAll('.roll-toast').forEach(t => t.remove()); })()`); await sleep(50);
    check('three rolled successes say the character is stable', (await marks()) === '3/0' && await b.evaluate(`!!document.getElementById('stable-modal')`));
    check('and the roll plaque now says Wake up', await b.evaluate(`document.getElementById('btn-death-save-roll').textContent === 'Wake up'`));
    await b.evaluate(`(() => { const r = Math.random; Math.random = () => 0.3; document.querySelector('#stable-modal [data-act="roll"]').click(); Math.random = r; document.querySelector('.roll-toast')?.remove(); })()`); await sleep(30);
    check('the stable pop-up rolls the hours until waking', await b.evaluate(`/You wake up in 2 hours, with 1 hit point/.test(document.getElementById('stable-result').textContent)`),
      await b.evaluate(`document.getElementById('stable-result')?.textContent`));
    // Closed to look at the sheet, the hours are kept: the plaque says Wake up now, with an hourglass beside it.
    await b.evaluate(`document.querySelector('#stable-modal [data-act="close"]').click()`); await sleep(30);
    const waiting = await b.evaluate(`(() => { const w = document.getElementById('ds-wake-in'); return document.getElementById('btn-death-save-roll').textContent + ' | ' + (w.hidden ? '-' : w.textContent) + ' | ' + CharStore.lv('stableWakeHours'); })()`);
    check('closed, the hours are kept: the plaque says Wake up now, with the hours beside it', waiting === 'Wake up now | 2 h | 2', waiting);
    await b.evaluate(`document.getElementById('btn-death-save-roll').click()`); await sleep(30);
    check('and opening it again shows those hours instead of rolling anew', await b.evaluate(`/in 2 hours/.test(document.getElementById('stable-result').textContent) && !document.getElementById('stable-result').hidden && !!document.querySelector('#stable-modal [data-act="wake"]')`));
    await b.evaluate(`document.querySelector('#stable-modal [data-act="wake"]').click()`); await sleep(30);
    check('and waking up gives 1 hit point and clears the saves', (await marks()) === '0/0' && (await b.evaluate(`CharStore.lv('hpCurrent')`)) == 1 && await b.evaluate(`!document.getElementById('stable-modal') && !CharStore.lv('stableWakeHours') && document.getElementById('ds-wake-in').hidden`));
    const clearToasts = () => b.evaluate(`document.querySelectorAll('.hp-toast, .roll-toast').forEach(t => t.remove())`);
    // Death saves belong to 0 hit points.
    await hpTo(5);
    await b.evaluate(`(() => { const r = Math.random; Math.random = () => 0.6; Sheet._rollDeathSave(); Math.random = r; })()`); await sleep(20);
    check('above 0 hit points nothing is rolled, and the plaque says so', (await marks()) === '0/0' && await b.evaluate(`(r => r.getAttribute('aria-disabled') === 'true' && /rolled only at 0/.test(r.title) && document.querySelector('.ds-box').classList.contains('is-alive'))(document.getElementById('btn-death-save-roll'))`));
    await clearToasts();
    // The gem between the two runs resets them, with Undo.
    await hpTo(0);
    await b.evaluate(`document.querySelector('[data-save="ds1"]').click(); document.querySelector('[data-save="df0"]').click(); document.getElementById('btn-death-save-reset').click()`); await sleep(20);
    const afterReset = await marks();
    await b.evaluate(`document.querySelector('.hp-toast .hp-toast-action').click()`); await sleep(20);
    check('the gem between them resets the death saves, and Undo puts them back', afterReset === '0/0' && (await marks()) === '2/1', `${afterReset} → ${await marks()}`);
    // Three failures: dead, with the ways back, and an Undo for a mistake.
    await b.evaluate(`(() => { const r = Math.random; Math.random = () => 0.2; Sheet._rollDeathSave(); Sheet._rollDeathSave(); Math.random = r; })()`); await sleep(50); await clearToasts();
    check('the third failure says the character has died, and what can bring them back', (await marks()) === '2/3' && await b.evaluate(`(m => /Three failures/.test(m?.textContent || '') && /Revivify/.test(m.textContent) && document.querySelector('.hp-box').classList.contains('is-dead')
      && (document.documentElement.dataset.skin !== 'arcane' || getComputedStyle(document.getElementById('hp-bar'), '::before').content.includes('Dead')))(document.getElementById('death-modal'))`));
    await b.evaluate(`document.querySelector('#death-modal [data-act="undo"]').click()`); await sleep(20);
    check('and Undo takes that failure back', (await marks()) === '2/2' && await b.evaluate(`!document.getElementById('death-modal') && !document.querySelector('.hp-box').classList.contains('is-dead')`));
    // Damage at 0 hit points: a failure, two for a critical hit; and it ends being stable.
    await b.evaluate(`Sheet._setDeathSaves('df', 0, { quiet: true }); Sheet._applyDamage(3, 'force')`); await sleep(20);
    const oneFail = await marks();
    await b.evaluate(`Sheet._openDamageTypeModal(3); document.getElementById('dmg-crit').checked = true; Sheet._applyDamage(3, 'force'); Sheet._closeDamageTypeModal()`); await sleep(20);
    check('damage at 0 hit points is a death save failure, and a critical hit two', oneFail === '2/1' && (await marks()) === '2/3', `${oneFail} → ${await marks()}`);
    await b.evaluate(`document.querySelector('#death-modal [data-act="close"]')?.click(); Sheet._setDeathSaves('df', 0, { quiet: true }); Sheet._setDeathSaves('ds', 3, { quiet: true }); Sheet._applyDamage(2, 'force')`); await sleep(20);
    check('a stable character who takes damage starts dying again', (await marks()) === '0/1');
    await clearToasts();
    // Massive damage: what is left over after 0 is at least the maximum.
    await b.evaluate(`Sheet._setDeathSaves('df', 0, { quiet: true })`); await hpTo(3);
    const maxHp = Number(await b.evaluate(`CharStore.lv('hpMax')`));
    await b.evaluate(`Sheet._applyDamage(${3 + maxHp}, 'force')`); await sleep(30);
    const massive = await b.evaluate(`document.querySelector('#death-modal .stable-lead')?.textContent || ''`);
    await b.evaluate(`document.querySelector('#death-modal [data-act="undo"]')?.click()`); await sleep(30);
    check('damage leaving the maximum over after 0 kills outright, and Undo takes the blow back', maxHp > 0 && /outright/.test(massive) && (await marks()) === '0/0' && Number(await b.evaluate(`CharStore.lv('hpCurrent')`)) === 3, `${maxHp} ${massive}`);
    await b.evaluate(`Sheet._applyDamage(${2 + maxHp}, 'force')`); await sleep(30);
    check('one short of that only drops you to 0', !(await b.evaluate(`!!document.getElementById('death-modal')`)) && (await marks()) === '0/0' && Number(await b.evaluate(`CharStore.lv('hpCurrent')`)) === 0);
    // Full damage at 0 skips the critical hit question, so its message offers it.
    await b.evaluate(`Sheet._applyDamage(2, null)`); await sleep(20);
    const critOffer = await b.evaluate(`document.querySelector('.hp-toast .hp-toast-action')?.textContent || ''`);
    await b.evaluate(`document.querySelector('.hp-toast .hp-toast-action')?.click()`); await sleep(20);
    check('full damage at 0 offers "Was a crit", which adds the second failure', critOffer === 'Was a crit' && (await marks()) === '0/2', `${critOffer} ${await marks()}`);
    // The dead are not healed: only "Brought back" in the death pop-up revives them.
    await b.evaluate(`Sheet._setDeathSaves('df', 3, { quiet: true })`);
    await b.evaluate(`Sheet._applyHeal(5); Sheet._applyTempHP(5); document.querySelector('.hp-btn-plus').click(); Sheet._openRestModal('long')`); await sleep(30);
    const deadHeal = await b.evaluate(`({ hp: Number(CharStore.lv('hpCurrent')), temp: Number(CharStore.lv('hpTemp') || 0), rest: getComputedStyle(document.getElementById('rest-modal-backdrop')).display, msg: document.querySelector('.hp-toast')?.textContent || '' })`);
    check('the dead are not healed, rested or given temporary hit points', deadHeal.hp === 0 && deadHeal.temp === 0 && deadHeal.rest === 'none' && /can't help the dead/.test(deadHeal.msg), deadHeal);
    await b.evaluate(`document.querySelector('.hp-toast .hp-toast-action').click()`); await sleep(40);
    check('the death pop-up wears the Arcane frame: a plaque for its title and a medallion', await b.evaluate(`document.documentElement.dataset.skin !== 'arcane' || (getComputedStyle(document.querySelector('#death-modal .levelup-title')).clipPath.startsWith('polygon') && getComputedStyle(document.querySelector('#death-modal .death-emblem')).borderRadius === '50%')`));
    check('dead, the roll plaque says Revive', await b.evaluate(`document.getElementById('btn-death-save-roll').textContent === 'Revive'`));
    await b.evaluate(`document.querySelector('#death-modal [data-act="revive"]').click()`); await sleep(30);
    check('only being brought back revives them, with 1 hit point', Number(await b.evaluate(`CharStore.lv('hpCurrent')`)) === 1 && (await marks()) === '0/0' && await b.evaluate(`document.getElementById('btn-death-save-roll').textContent === 'Death Saves'`));
    await clearToasts(); await hpTo(1);

    console.log('\n-- Damage modifiers');
    await b.evaluate(`document.getElementById('btn-edit-resistances').click()`); await sleep(50);
    check('the damage modifiers pop-up wears the Arcane frame: a plaque title and choices in a sunken track', await b.evaluate(`document.documentElement.dataset.skin !== 'arcane' || (getComputedStyle(document.querySelector('#resist-editor-modal .dmg-modal-title')).clipPath.startsWith('polygon') && /inset/.test(getComputedStyle(document.querySelector('.resist-seg')).boxShadow))`));
    check('each damage type has its own row of choices', await b.evaluate(`(() => { const rows = [...document.querySelectorAll('#resist-editor-grid .resist-row:not(.cond-row)')]; const n = t => document.querySelectorAll('.resist-row[data-type="' + t + '"] .resist-opt').length; return rows.length === 13 && n('slashing') === 5 && n('fire') === 4 && !document.querySelector('.resist-nonmagical-toggle'); })()`));
    await b.evaluate(`document.querySelector('.resist-row[data-type="piercing"] .resist-opt[data-state="res-nm"]').click(); document.querySelector('.resist-row[data-type="cold"] .resist-opt[data-state="imm"]').click()`); await sleep(30);
    check('picking one marks it and saves it', await b.evaluate(`(() => { const r = CharStore.lv('resistances'), i = CharStore.lv('immunities'); return r.includes('piercing-nonmagical') && i.includes('cold') && document.querySelector('.resist-row[data-type="piercing"] .resist-opt[data-state="res-nm"]').getAttribute('aria-checked') === 'true' && /nonmagical/.test(document.querySelector('.resist-row[data-type="piercing"] .resist-now').textContent); })()`));
    check('a magic weapon gets through resistance to nonmagical piercing; an ordinary one does not', await b.evaluate(`/→ 10$/.test(Sheet._calcDamageResult(10, 'piercing-magical')) && /→ 5/.test(Sheet._calcDamageResult(10, 'piercing')) && /→ 0/.test(Sheet._calcDamageResult(10, 'cold'))`));
    await b.evaluate(`document.querySelector('.resist-row[data-type="piercing"] .resist-opt[data-state=""]').click(); document.querySelector('.resist-row[data-type="cold"] .resist-opt[data-state=""]').click(); document.getElementById('resist-editor-done').click()`);
    check('and "Normal" clears it', await b.evaluate(`!CharStore.lv('resistances').some(k => /piercing/.test(k)) && !CharStore.lv('immunities').includes('cold')`));
    await b.evaluate(`Sheet.sv('resistances', ['slashing', 'fire']); Sheet.sv('bpsNonmagicalOnly', true); Sheet._updateResistSummary()`);
    check('an older character with the nonmagical checkbox keeps the same protection', await b.evaluate(`JSON.stringify(CharStore.lv('resistances').sort()) === JSON.stringify(['fire', 'slashing-nonmagical']) && !CharStore.lv('bpsNonmagicalOnly')`));
    await b.evaluate(`Sheet.sv('resistances', []); Sheet._updateResistSummary()`);

    console.log('\n-- XP that keeps up with the level');
    // Levelling by milestone (the Level Up button) left XP behind, and the bar counted from far too low.
    const xpRow = () => b.evaluate(`[document.getElementById('charXP').value, document.getElementById('hero-xp-text').textContent].join(' | ')`);
    const xpEnter = async text => {
      await b.evaluate(`(x => { x.focus(); x.select(); })(document.getElementById('charXP'))`);
      await b.send('Input.insertText', { text }); await sleep(30);
      const preview = await b.evaluate(`document.getElementById('hero-xp-text').textContent`);
      await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); await sleep(60);
      return preview;
    };
    await openFixture(b, { charClass: 'Fighter', charLevel: '7', charSubclass: 'Champion', charXP: 2500, hpMax: 60, hpCurrent: 60 });
    check('a level 7 character with XP left behind opens at the level 7 minimum, counting to level 8', await xpRow() === '23000 | 11,000 to level 8', await xpRow());
    const lowPreview = await xpEnter('2500');
    check('less XP than the level needs says so, and Enter puts it back up', lowPreview === 'Level 7 starts at 23,000 XP' && (await xpRow()).startsWith('23000 |'), `${lowPreview} / ${await xpRow()}`);
    await openFixture(b, { charClass: 'Fighter', charLevel: '4', charSubclass: 'Champion', charXP: 2700, multiclasses: [{ className: 'Rogue', level: 3 }], hpMax: 50, hpCurrent: 50 });
    check('every class counts: Fighter 4 / Rogue 3 starts at the level 7 minimum', await xpRow() === '23000 | 11,000 to level 8', await xpRow());
    await xpEnter('34000'); await sleep(2100);
    const xpLevelUp = await b.evaluate(`[document.getElementById('levelup-backdrop').style.display, LevelUp._getActiveClass(), LevelUp._startLevel, LevelUp._newLevel].join()`);
    check('XP for one more level levels one class by one, not the main class to 8', xpLevelUp === 'flex,Fighter,4,5', xpLevelUp);
    await b.evaluate(`LevelUp.close()`); await sleep(30);
    await openFixture(b, { charClass: 'Rogue', charSubclass: 'Thief', charLevel: '4', charXP: 900, hpMax: 30, hpCurrent: 30 });
    await b.evaluate(`LevelUp.open(); LevelUp._newLevel = 5; LevelUp._buildModal(); document.getElementById('levelup-confirm').click()`); await sleep(1200);
    check('a milestone level-up with the button brings XP up to the new level', await xpRow() === '6500 | 7,500 to level 6', await xpRow());
    // Add XP: what was earned goes on top, from a card by the number (which stays for corrections).
    const addKey = async (key, code) => { await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code }); await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code }); };
    await b.evaluate(`document.getElementById('btn-xp-add').click()`); await sleep(30);
    const addOpen = await b.evaluate(`!document.getElementById('xp-add-pop').hidden && document.activeElement.id === 'xp-add-amount' && document.getElementById('btn-xp-add').getAttribute('aria-expanded') === 'true'`);
    await b.send('Input.insertText', { text: '300' }); await sleep(30);
    const addNote = await b.evaluate(`document.getElementById('xp-add-note').textContent + ' | ' + document.getElementById('hero-xp-text').textContent`);
    check('+ opens a card for the XP earned, and the bar previews it', addOpen && addNote === '6,500 → 6,800 XP | +300 XP · Enter to add', addNote);
    await addKey('Enter', 13); await sleep(900);
    check('Enter adds it on top, and the card closes', await xpRow() === '6800 | 7,200 to level 6' && await b.evaluate(`document.getElementById('xp-add-pop').hidden`), await xpRow());
    await b.evaluate(`document.getElementById('btn-xp-add').click()`); await sleep(30);
    await b.send('Input.insertText', { text: '50' }); await sleep(20);
    await addKey('Escape', 27); await sleep(30);
    check('Escape closes it without adding, and the bar goes back', await xpRow() === '6800 | 7,200 to level 6' && await b.evaluate(`document.getElementById('xp-add-pop').hidden && !document.querySelector('.hero-xp-ghost:not([hidden])') && document.activeElement.id === 'btn-xp-add'`), await xpRow());
    await b.evaluate(`document.getElementById('btn-xp-add').click()`); await sleep(30);
    await b.send('Input.insertText', { text: '7200' }); await sleep(30);
    const levelNote = await b.evaluate(`document.getElementById('xp-add-note').textContent`);
    await b.evaluate(`document.getElementById('xp-add-go').click()`); await sleep(2100);
    const addLevel = await b.evaluate(`[document.getElementById('levelup-backdrop').style.display, LevelUp._startLevel, LevelUp._newLevel].join()`);
    check('adding enough for a level says so, and the level-up opens after the burst', levelNote === '6,800 → 14,000 XP · Level 6!' && addLevel === 'flex,5,6', `${levelNote} / ${addLevel}`);
    await b.evaluate(`LevelUp.close()`); await sleep(30);
    check('closing the level-up takes the added XP back off', await xpRow() === '6800 | 7,200 to level 6', await xpRow());

    console.log('\n-- Feats that change an attack');
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', charSubclass: 'Champion', str: 16, dex: 16, charXP: 900,
      feats: [{ name: 'Sharpshooter', choices: {}, granted: {} }, { name: 'Great Weapon Master', choices: {}, granted: {} }, { name: 'Savage Attacker', choices: {}, granted: {} }],
      attacks: [{ name: 'Longbow', ability: 'dex', prof: true, damageDice: '1d8', damageType: 'Piercing' }, { name: 'Greatsword', ability: 'str', prof: true, damageDice: '2d6', damageType: 'Slashing' }, { name: 'Shortsword', ability: 'dex', prof: true, damageDice: '1d6', damageType: 'Piercing' }] });
    const atkRowOf = n => `[...document.querySelectorAll('#attacks-body tr')].find(r => r.querySelector('.atk-name').value === '${n}')`;
    const chips = n => b.evaluate(`[...${atkRowOf(n)}.querySelectorAll('.atk-feat')].map(c => c.dataset.feat + (c.getAttribute('aria-pressed') === 'true' ? '*' : '')).join()`);
    const rowNums = n => b.evaluate(`(r => r.querySelector('.atk-bonus-btn').textContent + ' ' + r.querySelector('.atk-dice-btn').dataset.expr)(${atkRowOf(n)})`);
    check('each feat offers its switch only on the weapons it fits', (await chips('Longbow')) === 'ss' && (await chips('Greatsword')) === 'gwm,savage' && (await chips('Shortsword')) === 'savage',
      [await chips('Longbow'), await chips('Greatsword'), await chips('Shortsword')].join(' | '));
    check('each switch is an icon, named for screen readers', await b.evaluate(`(btn => btn.textContent.trim() === '' && getComputedStyle(btn.querySelector('.atk-feat-ic')).maskImage.startsWith('url(') && /^Sharpshooter: /.test(btn.getAttribute('aria-label')))(${atkRowOf('Longbow')}.querySelector('.atk-feat'))`));
    const savageSwitch = `${atkRowOf('Shortsword')}.querySelector('.atk-feat[data-feat="savage"]')`;
    const featTip = () => b.evaluate(`(t => t ? t.querySelector('strong').textContent + ' | ' + t.querySelector('.atk-feat-tip-state').textContent + ' | ' + t.querySelector('.atk-feat-tip-hint').textContent : '')(document.querySelector('.atk-feat-tip'))`);
    await b.evaluate(`${savageSwitch}.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`);
    const tipOff = await featTip();
    await b.evaluate(`${savageSwitch}.click()`); await sleep(30);
    const tipOn = await featTip();
    await b.evaluate(`${savageSwitch}.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }))`);
    check('hovering a switch says what the feat does and whether it is on, and clicking switches it', /^Savage Attacker \| Off \| Click to use/.test(tipOff) && /^Savage Attacker \| On \| .*switch it off/.test(tipOn) && !(await b.evaluate(`!!document.querySelector('.atk-feat-tip')`)), `${tipOff} → ${tipOn}`);
    await b.evaluate(`${savageSwitch}.click()`); await sleep(30);
    check('a switch sits in the row, in the column after the name, like the Cast button',await b.evaluate(`(r => { const f = r.querySelector('.atk-feat').getBoundingClientRect(), n = r.querySelector('.atk-name').getBoundingClientRect(); return f.top < n.bottom && f.bottom > n.top; })(${atkRowOf('Longbow')})`));
    const bowBefore = await rowNums('Longbow');
    await b.evaluate(`${atkRowOf('Longbow')}.querySelector('.atk-feat[data-feat="ss"]').click()`); await sleep(30);
    check('Sharpshooter switched on takes 5 off the hit and adds 10 to the damage', bowBefore === '+6 1d8+3' && (await rowNums('Longbow')) === '+1 1d8+13', `${bowBefore} → ${await rowNums('Longbow')}`);
    check('and the switch is kept with the attack', await b.evaluate(`JSON.stringify(CharStore.lv('attacks')[0].featToggles) === '["ss"]'`));
    await b.evaluate(`(r => r.querySelector('.atk-prof-cb').click())(${atkRowOf('Longbow')})`); await sleep(30);
    check('a weapon you are not proficient with loses the switch, and its effect', (await chips('Longbow')) === '' && /1d8\+3$/.test(await rowNums('Longbow')));
    await b.evaluate(`(r => r.querySelector('.atk-prof-cb').click())(${atkRowOf('Longbow')})`); await sleep(30);
    await b.evaluate(`${atkRowOf('Greatsword')}.querySelector('.atk-feat[data-feat="savage"]').click()`); await sleep(30);
    await b.evaluate(`(() => { const seq = [0.1, 0.1, 0.9, 0.9]; const r = Math.random; Math.random = () => seq.length ? seq.shift() : r(); ${atkRowOf('Greatsword')}.querySelector('.atk-dice-btn').click(); Math.random = r; })()`); await sleep(30);
    check('Savage Attacker rolls the damage twice and keeps the better', await b.evaluate(`/Savage Attacker: 5 or 15, keeping 15/.test(document.querySelector('.roll-toast')?.textContent || '')`),
      await b.evaluate(`(document.querySelector('.roll-toast')?.textContent || '').replace(/\\s+/g, ' ').slice(0, 90)`));
    await b.evaluate(`document.querySelector('.roll-toast')?.remove()`);
    check('the XP number uses lining figures, centred in its box', await b.evaluate(`(() => { const cs = getComputedStyle(document.getElementById('charXP')); return /lining-nums/.test(cs.fontVariantNumeric) && cs.textAlign === 'center' && parseFloat(cs.height) >= 24; })()`));
    // Adding or removing a feat redraws the attacks; it used to draw them again under the old ones.
    const atkCount = () => b.evaluate(`document.querySelectorAll('#attacks-body tr').length + '/' + CharStore.lv('attacks').length`);
    await b.evaluate(`Sheet.addFeat('Charger')`); await sleep(50);
    const afterAdd = await atkCount();
    await b.evaluate(`Sheet.removeFeat('Charger'); Sheet.saveAttacks()`); await sleep(50);
    check('adding or removing a feat keeps one row per attack', afterAdd === '3/3' && (await atkCount()) === '3/3', `${afterAdd}, then ${await atkCount()}`);
    check('and a redrawn attack keeps its switch on', await b.evaluate(`${atkRowOf('Longbow')}.querySelector('.atk-feat[data-feat="ss"]').getAttribute('aria-pressed') === 'true'`));

    console.log('\n-- Portrait editor');
    const testPicture = await b.evaluate(`(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 300; const x = c.getContext('2d'); x.fillStyle = '#3a6'; x.fillRect(0, 0, 600, 300); x.fillStyle = '#fd5'; x.fillRect(250, 100, 100, 100); return c.toDataURL(); })()`);
    await b.evaluate(`CharStore.sv('portraitData', ''); Sheet._openPortraitEditor(${JSON.stringify(testPicture)}, url => Sheet.sv('portraitData', url))`); await sleep(300);
    check('a chosen picture opens in the editor first', await b.evaluate(`!!document.querySelector('#portrait-editor .portrait-canvas') && !CharStore.lv('portraitData')`));
    await b.evaluate(`document.querySelector('#portrait-editor [data-act="cancel"]').click()`); await sleep(30);
    check('Cancel keeps the old portrait', await b.evaluate(`!document.getElementById('portrait-editor') && !CharStore.lv('portraitData')`));
    await b.evaluate(`Sheet._openPortraitEditor(${JSON.stringify(testPicture)}, url => Sheet.sv('portraitData', url))`); await sleep(300);
    await b.evaluate(`(() => { const z = document.querySelector('.portrait-zoom'); z.value = 2; z.dispatchEvent(new Event('input')); document.querySelector('.portrait-turn[data-turn="90"]').click(); document.querySelector('#portrait-editor [data-act="save"]').click(); })()`); await sleep(100);
    check('zoomed and turned, it is kept as a square picture', await b.evaluate(`(async () => { const u = CharStore.lv('portraitData'); if (!/^data:image\\/jpeg/.test(u || '')) return false; const i = new Image(); await new Promise(r => { i.onload = r; i.src = u; }); return i.width === 512 && i.height === 512; })()`));
    await b.evaluate(`CharStore.sv('portraitData', '')`);

    console.log('\n-- Spell pop-up');
    await openFixture(b, { charClass: 'Ranger', charLevel: '5', spellcastingAbility: 'wis', wis: 16, charSpells: [{ name: 'Ensnaring Strike', level: 1, prepared: true }],
      attacks: [{ name: 'Ensnaring Strike', ability: 'wis', prof: true, damageDice: '1d6', damageType: 'Piercing', isSpell: true }, { name: 'Rapier', ability: 'dex', prof: true, damageDice: '1d8', damageType: 'Piercing' }] });
    check('a save spell in the attacks shows its whole DC', await b.evaluate(`(btn => /^DC \\d+$/.test(btn.textContent) && btn.scrollWidth <= btn.clientWidth + 1)(document.querySelector('#attacks-body .atk-bonus-btn'))`));
    // A taller DC pill left the name cell short of the row, and its bottom edge showed as a line.
    const dcRow = await b.evaluate(`(() => { const [spell, sword] = document.querySelectorAll('#attacks-body tr'); const r = spell.getBoundingClientRect(), n = spell.querySelector('.atk-name-cell').getBoundingClientRect();
      return { spell: Math.round(r.height), sword: Math.round(sword.getBoundingClientRect().height), gap: Math.round(r.bottom - n.bottom) }; })()`);
    check('its row is as tall as a weapon\'s, and the name cell fills it', dcRow.spell === dcRow.sword && dcRow.gap <= 1, dcRow);
    await b.evaluate(`document.querySelector('#attacks-body .atk-bonus-btn').click()`); await sleep(100);
    check('with nothing rolled yet, casting sits under the spell, one column with no empty side', await b.evaluate(`(() => { const p = document.querySelector('.spell-popup'), d = p.querySelector('.sp-details').getBoundingClientRect(), c = p.querySelector('.sp-cast').getBoundingClientRect(); return p.classList.contains('is-single') && c.top >= d.bottom - 1 && Math.abs(c.left - d.left) < 2; })()`));
    check('with rolls, they sit beside the spell, not under it', await b.evaluate(`(() => { SpellPopup._rolled = { rows: [{ label: 'Spell attack', total: 12, detail: '' }], buttons: [], note: '' }; SpellPopup._drawCast(); const p = document.querySelector('.spell-popup'), d = p.querySelector('.sp-details').getBoundingClientRect(), c = p.querySelector('.sp-cast').getBoundingClientRect(); const ok = !p.classList.contains('is-single') && c.left >= d.right && c.top < d.top + 20; SpellPopup._rolled = null; SpellPopup._drawCast(); return ok; })()`));
    check('each slot level shows its slots as crystals, the ones left lit', await b.evaluate(`(() => { const w = document.querySelector('.spell-popup .sp-way[data-pick="1"]'); return w.querySelectorAll('.sp-way-pips i').length === CharStore.lv('slotMax_1') && w.querySelectorAll('.sp-way-pips i.on').length === Sheet._slotsLeft(1); })()`));
    await b.evaluate(`document.querySelector('.spell-popup .sp-close').click()`);

    console.log('\n-- Notes: folders and links');
    const savedNotes = await b.evaluate(`localStorage.getItem('dnd14_campaign_notes_v1')`);
    await b.evaluate(`localStorage.setItem('dnd14_campaign_notes_v1', JSON.stringify({ folders: [{ id: 'f_loc', name: 'Locations', parentId: null, collapsed: false }], notes: [{ id: 'n_old', folderId: null, title: 'Old Friend', content: '', tags: ['npc'], pinned: false, created: '2026-01-01', modified: '2026-01-01' }, { id: 'n_loose', folderId: null, title: 'Loose', content: '', tags: [], pinned: false, created: '2026-01-01', modified: '2026-01-01' }], lastOpen: null }))`);
    await openFixture(b, { charClass: 'Fighter', charLevel: '1' });
    await b.evaluate(`document.querySelector('.tab[data-tab="notes"]').click()`); await sleep(50);
    const folders = await b.evaluate(`(() => { const fs = NotesManager.getFolders(); const by = t => fs.find(f => f.tag === t); return { tags: fs.filter(f => f.tag).map(f => f.tag).sort().join(), count: fs.length, loc: by('location')?.id, npc: by('npc')?.id, player: by('player')?.name, old: NotesManager.getNoteById('n_old').folderId }; })()`);
    check('every category has a folder, Players included', folders.tags === 'event,faction,item,location,lore,npc,player,quest,session' && folders.player === 'Players', folders.tags);
    check('a Locations folder already there is used, not doubled', folders.loc === 'f_loc' && folders.count === 9, JSON.stringify(folders));
    check('a loose NPC note moves into the NPCs folder', folders.old === folders.npc);
    await b.evaluate(`window.__type = s => { const ed = document.getElementById('notes-editor-content'); for (const ch of s) { const p = ed.selectionStart; ed.value = ed.value.slice(0, p) + ch + ed.value.slice(ed.selectionEnd); ed.selectionStart = ed.selectionEnd = p + 1; ed.dispatchEvent(new Event('input')); } }; window.__key = k => document.getElementById('notes-editor-content').dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));`);
    await b.evaluate(`NotesManager._activeFolder = null; NotesManager.createNote(); __type('Met @Jon'); __key('Enter');`); await sleep(30);
    const jon = await b.evaluate(`(() => { const n = NotesManager.getNotes().find(x => x.title === 'Jon'); return { text: document.getElementById('notes-editor-content').value, tags: n && n.tags.join(), inNpcs: n && n.folderId === NotesManager.getFolders().find(f => f.tag === 'npc').id }; })()`);
    check('Enter on a new name makes the link with a space after it', jon.text === 'Met @[Jon] ', JSON.stringify(jon.text));
    check('the new NPC is filed in the NPCs folder', jon.tags === 'npc' && jon.inNpcs, JSON.stringify(jon));
    await b.evaluate(`__type("'s sword")`);
    check("an apostrophe straight after takes the space back out", await b.evaluate(`document.getElementById('notes-editor-content').value`) === "Met @[Jon]'s sword");
    await b.evaluate(`__type(' and @Mira'); __key('ArrowDown'); __key('Enter'); __type('x');`); await sleep(30);
    const mira = await b.evaluate(`(() => { const n = NotesManager.getNotes().find(x => x.title === 'Mira'); return { text: document.getElementById('notes-editor-content').value, tags: n && n.tags.join(), inPlayers: n && n.folderId === NotesManager.getFolders().find(f => f.tag === 'player').id }; })()`);
    check('@ also offers to make a player, filed in Players', mira.tags === 'player' && mira.inPlayers, JSON.stringify(mira));
    check('any other letter keeps the space', mira.text.endsWith('and @[Mira] x'), JSON.stringify(mira.text));
    // Typed with the caret in the note, as a person would.
    await b.evaluate(`document.getElementById('notes-editor-content').focus(); __type(' @')`);
    await b.waitFor(`document.querySelectorAll('#notes-ac-dropdown .notes-ac-title').length >= 3`, 3000);
    const people = await b.evaluate(`[...document.querySelectorAll('#notes-ac-dropdown .notes-ac-title')].map(e => e.textContent).sort().join()`);
    check('@ lists players and NPCs together', people === 'Jon,Mira,Old Friend', people || await b.evaluate(`JSON.stringify({ active: NotesManager._acActive, symbol: NotesManager._acSymbol, results: (NotesManager._acResults || []).length, dropdown: !!document.getElementById('notes-ac-dropdown'), focus: document.activeElement?.id || document.activeElement?.tagName, text: document.getElementById('notes-editor-content').value.slice(-24) })`));
    await b.evaluate(`__key('Escape'); __type(' $5 gold')`); await sleep(20);
    check('a number after a symbol, like $5, is not a link', await b.evaluate(`!document.getElementById('notes-ac-dropdown') && !NotesManager._acActive`));
    check('a link to a player shows in the player colour', await b.evaluate(`/#16a085/.test(NotesManager._markdownToHtml('@[Mira] and @[Jon]')) && /#8e44ad/.test(NotesManager._markdownToHtml('@[Jon]'))`));
    const filed = await b.evaluate(`(() => { const npc = NotesManager.getFolders().find(f => f.tag === 'npc').id; NotesManager.createNote(npc); const made = NotesManager.getNoteById(NotesManager._activeNoteId); NotesManager.addTag('n_loose', 'quest'); return { made: made.tags.join(), loose: NotesManager.getNoteById('n_loose').folderId === NotesManager.getFolders().find(f => f.tag === 'quest').id }; })()`);
    check('a new note in the NPCs folder is tagged NPC', filed.made === 'npc', JSON.stringify(filed));
    check('tagging a loose note files it in that folder', filed.loose);
    await b.evaluate(`(() => { const fs = NotesManager.getFolders().filter(f => f.tag !== 'item'); NotesManager.saveFolders(fs); NotesManager._createLinkedNote('Sword', 'item'); })()`);
    check('a deleted category folder comes back when it is needed', await b.evaluate(`(() => { const f = NotesManager.getFolders().find(x => x.tag === 'item'); return !!f && NotesManager.getNotes().find(n => n.title === 'Sword').folderId === f.id; })()`));
    await openFixture(b, { charClass: 'Rogue', charLevel: '1' });
    await b.evaluate(`document.querySelector('.tab[data-tab="notes"]').click(); document.getElementById('notes-btn-new').click(); __type('@Ka'); __key('Enter');`); await sleep(30);
    check('the notes buttons and links still work after opening another character', await b.evaluate(`document.getElementById('notes-editor-content').value === '@[Ka] ' && NotesManager.getNotes().filter(n => n.title === 'Untitled Note').length === 3`), await b.evaluate(`document.getElementById('notes-editor-content').value`));
    await b.evaluate(`localStorage.setItem('dnd14_campaign_notes_v1', ${JSON.stringify(savedNotes || JSON.stringify({ folders: [], notes: [], lastOpen: null }))})`);

    console.log('\n-- Editing the spell list');
    const removable = () => b.evaluate(`Object.fromEntries([...document.querySelectorAll('.spell-card')].map(c => [c.dataset.spellName, c.dataset.removable === '1']))`);
    const card = name => `document.querySelector('.spell-card[data-spell-name="${name}"]')`;
    const someSpells = [{ name: 'Cure Wounds', level: 1, prepared: true }, { name: 'Hail of Thorns', level: 1, prepared: true }, { name: 'Goodberry', level: 1, prepared: true }, { name: 'Guidance', level: 0, prepared: true }, { name: 'Thaumaturgy', level: 0, prepared: true, racial: true }];
    await openFixture(b, { charClass: 'Ranger', charLevel: '5', charSubclass: 'Hunter', spellcastingAbility: 'wis', wis: 14, charSpells: someSpells });
    check('no spell has its own remove button', await b.evaluate(`!document.querySelector('.spell-card .del-btn') && !document.querySelector('.spell-card button')`));
    await b.evaluate(`document.getElementById('btn-edit-spells').click()`); await sleep(50);
    check('Edit List turns on, and off is labelled Done', await b.evaluate(`document.getElementById('tab-spells').classList.contains('spell-editing') && document.getElementById('btn-edit-spells').textContent === 'Done' && !document.getElementById('spell-edit-bar').hidden && document.getElementById('spell-edit-remove').disabled`));
    await b.evaluate(`${card('Cure Wounds')}.click(); ${card('Goodberry')}.click(); ${card('Guidance')}.click(); ${card('Guidance')}.click();`); await sleep(50);
    const editBar = await b.evaluate(`[document.getElementById('spell-edit-remove').textContent, document.querySelectorAll('.spell-card.is-picked').length, !!document.querySelector('.spell-popup')].join()`);
    check('several spells can be selected at once, without opening them', editBar === 'Remove 2 Spells,2,false', editBar);
    await b.evaluate(`${card('Thaumaturgy')}.click()`); await sleep(30);
    check('a racial spell explains why it stays', await b.evaluate(`/comes from your race/.test(document.getElementById('spell-edit-msg').textContent) && !${card('Thaumaturgy')}.classList.contains('is-picked')`));
    await b.evaluate(`document.getElementById('spell-edit-remove').click()`); await sleep(100);
    const left = await b.evaluate(`CharStore.lv('charSpells').map(s => s.name).join()`);
    check('Remove takes away only what was selected', left === 'Hail of Thorns,Guidance,Thaumaturgy', left);
    check('the list stays in edit mode with nothing selected', await b.evaluate(`document.getElementById('tab-spells').classList.contains('spell-editing') && document.getElementById('spell-edit-remove').disabled`));
    await b.evaluate(`document.getElementById('btn-edit-spells').click()`); await sleep(30);
    await b.evaluate(`${card('Guidance')}.click()`); await sleep(50);
    check('with editing off, a click opens the spell again', await b.evaluate(`!!document.querySelector('.spell-popup')`));
    await b.evaluate(`SpellPopup.close()`);
    await openFixture(b, { charClass: 'Druid', charLevel: '3', spellcastingAbility: 'wis', multiclasses: [{ className: 'Ranger', level: 2 }], charSpells: someSpells });
    const del = await removable();
    check('a spell also on a Druid list can be removed', del['Cure Wounds']);
    check('a list spell never added has nothing to remove', !del['Moonbeam']);
    await b.evaluate(`document.getElementById('btn-edit-spells').click()`); await sleep(30);
    check('list spells never added stay out of the way while editing', await b.evaluate(`getComputedStyle(${card('Moonbeam')}).display === 'none'`));
    await b.evaluate(`${card('Cure Wounds')}.click(); document.getElementById('spell-edit-remove').click()`); await sleep(150);
    await b.evaluate(`document.getElementById('btn-edit-spells').click()`); await sleep(30);
    check('the Druid can still prepare it after that', await b.evaluate(`!CharStore.lv('charSpells').some(s => s.name === 'Cure Wounds') && !${card('Cure Wounds')}.querySelector('input').checked`));

    console.log('\n-- The spell pop-up');
    const ways = () => b.evaluate(`[...document.querySelectorAll('.spell-popup .sp-way:not(.sp-cast-go):not(.sp-again)')].map(w => w.textContent.trim().replace(/\\s+/g, ' ') + (w.disabled ? ' (off)' : '')).join(' | ')`);
    const pips = () => b.evaluate(`[...document.querySelectorAll('.slot-row')].map(r => r.querySelector('.slot-name').textContent + ' ' + r.querySelector('.slot-count').textContent).join(', ')`);
    const way = n => `(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="${n}"]')?.click(); p.querySelector('[data-cast="${n}"]').click(); })(document.querySelector('.spell-popup'))`;
    await openFixture(b, { charClass: 'Ranger', charLevel: '5', charSubclass: 'Hunter', spellcastingAbility: 'wis', wis: 14, charSpells: [{ name: 'Cure Wounds', level: 1, prepared: true }, { name: 'Hail of Thorns', level: 1, prepared: true }, { name: 'Lesser Restoration', level: 2, prepared: true }, { name: 'Speak with Animals', level: 1, prepared: true }, { name: 'Guidance', level: 0, prepared: true }] });
    check('the Character page shows the slots left', (await pips()) === '1st level 4/4, 2nd level 2/2', await pips());
    await b.evaluate(`${card('Cure Wounds')}.querySelector('.spell-card-name').click()`); await sleep(80);
    check('a click opens the pop-up, which stays open', await b.evaluate(`/Cure Wounds/.test(document.querySelector('.spell-popup').textContent) && !document.getElementById('spell-hover-active')`));
    check('At Higher Levels is shown once', await b.evaluate(`(document.querySelector('.sp-details').textContent.match(/At Higher Levels/g) || []).length === 1`));
    let w = await ways();
    check('a spell offers each slot level it can use', w === '1st level4 left | 2nd level2 left', w);
    const chooser = () => b.evaluate(`(() => { const p = document.querySelector('.spell-popup'); return [[...p.querySelectorAll('[data-pick]')].map(x => x.dataset.pick + (x.getAttribute('aria-checked') === 'true' ? '*' : '')).join(' '), p.querySelector('.sp-cast-go')?.textContent || '-', p.querySelector('.sp-preview')?.textContent || '-'].join(' | '); })()`);
    check('the lowest level with a slot is picked, with what it rolls and one Cast button', (await chooser()) === '1* 2 | Cast at 1st level | 1st level 1d8 + 2 hit points back', await chooser());
    await b.evaluate(`document.querySelector('.spell-popup [data-pick="2"]').click(); document.querySelector('.spell-popup [data-pick="1"]').click(); document.querySelector('.spell-popup [data-pick="2"]').click();`); await sleep(40);
    check('picking levels to compare them spends nothing, and shows each one\'s dice', (await pips()) === '1st level 4/4, 2nd level 2/2' && (await chooser()) === '1 2* | Cast at 2nd level | 2nd level 2d8 + 2 hit points back', (await pips()) + ' ' + await chooser());
    await b.evaluate(`document.querySelector('.spell-popup .sp-cast-go').click(); document.querySelector('.spell-popup .sp-cast-go')?.click();`); await sleep(50);
    check('Cast spends one slot, and a second tap finds no Cast button, only Cast again', (await pips()) === '1st level 4/4, 2nd level 1/2' && await b.evaluate(`!document.querySelector('.spell-popup [data-pick], .spell-popup .sp-cast-go') && !!document.querySelector('.spell-popup .sp-again')`), await pips());
    await b.evaluate(`document.querySelector('.spell-popup .sp-again').click()`); await sleep(30);
    check('Cast again brings the choice back, still on the level picked, with Undo kept', (await chooser()).startsWith('1 2* | Cast at 2nd level') && await b.evaluate(`!!document.querySelector('.spell-popup .sp-undo')`), await chooser());
    await b.evaluate(`document.querySelector('.spell-popup .sp-undo').click()`); await sleep(30);
    check('and Undo there gives the slot back', (await pips()) === '1st level 4/4, 2nd level 2/2', await pips());
    await b.evaluate(way(2)); await sleep(50);
    check('casting spends a slot of the level chosen', (await pips()) === '1st level 4/4, 2nd level 1/2', await pips());
    check('the spell tab agrees', await b.evaluate(`document.querySelectorAll('#spell-slots-bar .slot-pip:not(.is-full)[data-lvl="2"]').length === 1`));
    check('the pop-up says what happened', await b.evaluate(`/2nd-level slot\\. 1 left/.test(document.querySelector('.sp-status').textContent)`));
    await b.evaluate(`document.querySelector('.sp-undo').click()`); await sleep(50);
    check('Undo gives the slot back', (await pips()) === '1st level 4/4, 2nd level 2/2' && await b.evaluate(`!document.querySelector('.sp-status')`), await pips());
    await b.evaluate(`${way(2)}; ${way(2)}; document.querySelector('.spell-popup .sp-again').click();`); await sleep(50);
    check('a level with no slots left is off', /2nd level\s*0 left \(off\)/.test(await ways()), await ways());
    await b.evaluate(`document.querySelector('.spell-popup .sp-add-attack').click()`); await sleep(100);
    check('Add to Attacks adds the spell once', await b.evaluate(`CharStore.lv('attacks').filter(a => a.name === 'Cure Wounds' && a.isSpell).length === 1 && document.querySelector('.sp-add-attack').disabled`));
    await b.evaluate(`SpellPopup.close()`);
    await b.evaluate(`SpellPopup.open(DndData.spells.find(s => s.name === 'Lesser Restoration'))`); await sleep(50);
    check('a 2nd-level spell with no slots left says so through its buttons', /2nd level\s*0 left \(off\)/.test(await ways()) && !/1st/.test(await ways()), await ways());
    await b.evaluate(`SpellPopup.close()`);
    await b.evaluate(`SpellPopup.open(DndData.spells.find(s => s.name === 'Hail of Thorns'))`); await sleep(50);
    await b.evaluate(way(1)); await sleep(50);
    check('a concentration spell starts concentration', await b.evaluate(`CharStore.lv('combat_concSpell') === 'Hail of Thorns' && CharStore.lv('combat_concentrating') === true && document.querySelector('#char-conc-bar .conc-now-name').textContent === 'Hail of Thorns'`));
    await b.evaluate(`document.querySelector('.sp-undo').click()`); await sleep(50);
    check('Undo ends it again', await b.evaluate(`CharStore.lv('combat_concentrating') === false`));
    await b.evaluate(`SpellPopup.close()`);
    await b.evaluate(`SpellPopup.open(DndData.spells.find(s => s.name === 'Speak with Animals'))`); await sleep(50);
    check('a Ranger has no ritual casting', !/ritual/i.test(await ways()), await ways());
    await b.evaluate(`SpellPopup.close()`);
    await b.evaluate(`SpellPopup.open(DndData.spells.find(s => s.name === 'Guidance'))`); await sleep(50);
    check('a cantrip needs no slot', /don't use a spell slot/.test(await b.evaluate(`document.querySelector('.sp-cast').textContent`)));
    await b.evaluate(`SpellPopup.close()`);
    await b.evaluate(`document.querySelector('.slot-pip.is-full[data-lvl="1"]').click()`); await sleep(30);
    check('a pip on the Character page spends a slot', (await pips()) === '1st level 3/4, 2nd level 0/2', await pips());
    await b.evaluate(`document.querySelector('.slot-pip:not(.is-full)[data-lvl="2"]').click()`); await sleep(30);
    check('and an empty pip gets one back', (await pips()) === '1st level 3/4, 2nd level 1/2', await pips());
    await b.evaluate(`document.querySelector('#spell-slots-bar .slot-pip.is-full[data-lvl="1"]').click()`); await sleep(30);
    check('ticking a slot on the Spells tab updates the Character page', (await pips()) === '1st level 2/4, 2nd level 1/2', await pips());
    await b.evaluate(`Combat._doLongRest(null)`); await sleep(100);
    check('a long rest fills them', (await pips()) === '1st level 4/4, 2nd level 2/2', await pips());
    await b.evaluate(`document.querySelector('.atk-spell-open').click()`); await sleep(50);
    check('a spell in the attack table opens the pop-up', await b.evaluate(`/Cure Wounds/.test(document.querySelector('.spell-popup')?.textContent || '')`));
    await b.evaluate(`SpellPopup.close()`);
    await b.evaluate(`document.getElementById('btn-cast-spell').click()`); await sleep(50);
    const castList = await b.evaluate(`[...document.querySelectorAll('.sp-list-name')].map(e => e.textContent).join()`);
    check('Cast a Spell lists what can be cast', castList === 'Guidance,Cure Wounds,Hail of Thorns,Speak with Animals,Lesser Restoration', castList);
    await b.evaluate(`[...document.querySelectorAll('.sp-list-row')].find(r => /Cure Wounds/.test(r.textContent)).click()`); await sleep(50);
    check('picking one opens it', await b.evaluate(`!!document.querySelector('.spell-popup') && !document.querySelector('.spell-picker')`));
    await b.evaluate(`SpellPopup.close()`);

    await openFixture(b, { charClass: 'Wizard', charLevel: '3', spellcastingAbility: 'int', int: 16, spellPreparedMax: 1, charSpells: [{ name: 'Detect Magic', level: 1, prepared: false }, { name: 'Sleep', level: 1, prepared: false }, { name: 'Shield', level: 1, prepared: true }] });
    await b.evaluate(`SpellPopup.open(DndData.spells.find(s => s.name === 'Detect Magic'))`); await sleep(50);
    w = await ways();
    check('an unprepared spell has to be prepared first, though a Wizard can still ritual it', /Prepare it/.test(w) && /As a ritual/.test(w) && !/1st level/.test(w), w);
    const wizMax = await b.evaluate(`parseInt(CharStore.lv('spellPreparedMax'))`);
    await b.evaluate(`CharStore.sv('spellPreparedMax', 1); document.querySelector('[data-prepare]').click()`); await sleep(50);
    check('Prepare respects the limit', /your limit/.test(await b.evaluate(`document.querySelector('.sp-cast').textContent`)), String(wizMax));
    await b.evaluate(`CharStore.sv('spellPreparedMax', 5); document.querySelector('[data-prepare]').click()`); await sleep(80);
    check('preparing it offers the slots', /1st level/.test(await ways()) && await b.evaluate(`CharStore.lv('charSpells').find(s => s.name === 'Detect Magic').prepared === true`), await ways());
    await b.evaluate(`SpellPopup.close()`);
    await b.evaluate(`document.getElementById('btn-cast-spell').click()`); await sleep(50);
    check('Cast a Spell leaves out what is not prepared', !/Sleep/.test(await b.evaluate(`document.querySelector('.sp-list').textContent`)));
    await b.evaluate(`SpellPopup.close()`);

    await openFixture(b, { charClass: 'Warlock', charLevel: '3', charSubclass: 'The Fiend', spellcastingAbility: 'cha', cha: 16, charSpells: [{ name: 'Hex', level: 1, prepared: true }] });
    check('a Warlock\'s pact slots show they come back on a Short Rest', await b.evaluate(`[...document.querySelectorAll('.slot-row')].map(r => r.querySelector('.slot-name').textContent + ' ' + r.querySelector('.resource-refresh-badge').classList.contains('sr')).join()`) === '2nd level true',
      await b.evaluate(`[...document.querySelectorAll('.slot-row')].map(r => r.textContent).join()`));
    await openFixture(b, { charClass: 'Fighter', charLevel: '3', charSubclass: 'Champion' });
    check('a character with no magic has no spell slots in Limited Resources, and no headings', await b.evaluate(`getComputedStyle(document.getElementById('char-spells-box')).display === 'none' && !document.getElementById('resources-box').classList.contains('has-slots') && ![...document.querySelectorAll('#resources-box .res-group-title')].some(t => t.offsetParent)`));

    console.log('\n-- Rolls follow the level cast');
    const rolls = () => b.evaluate(`[...document.querySelectorAll('.spell-popup .spell-detail-dice-btn')].map(x => x.textContent.replace('Roll ', '')).join()`);
    const openSpell = name => b.evaluate(`SpellPopup.open(DndData.spells.find(s => s.name === ${JSON.stringify(name)}))`);
    await openFixture(b, { charClass: 'Wizard', charLevel: '11', spellcastingAbility: 'int', int: 16, charSpells: [{ name: 'Fireball', level: 3, prepared: true }, { name: 'Fire Bolt', level: 0, prepared: true }, { name: 'Magic Missile', level: 1, prepared: true }] });
    await openSpell('Fireball'); await sleep(50);
    check('before casting it shows its own dice', (await rolls()) === '8d6', await rolls());
    await b.evaluate(way(5)); await sleep(50);
    check('casting it higher raises the dice', (await rolls()) === '10d6', await rolls());
    await b.evaluate(`document.querySelector('.spell-detail-dice-btn').click()`); await sleep(100);
    check('and the roll uses them', await b.evaluate(`document.querySelector('.spell-detail-dice-btn').dataset.dice === '10d6'`));
    await b.evaluate(`document.querySelector('.sp-undo').click()`); await sleep(50);
    check('Undo keeps 5th level picked, so its dice stay', (await rolls()) === '10d6', await rolls());
    await b.evaluate(`document.querySelector('.spell-popup [data-pick="3"]').click()`); await sleep(30);
    check('and picking 3rd level again, before casting, shows its own', (await rolls()) === '8d6', await rolls());
    await b.evaluate(`SpellPopup.close()`);
    await openSpell('Fire Bolt'); await sleep(50);
    check('a cantrip offers one roll, for the character level', (await rolls()) === '3d10', await rolls());
    await b.evaluate(`SpellPopup.close()`);
    await openSpell('Magic Missile'); await sleep(50);
    const missile = await rolls();
    await b.evaluate(way(3)); await sleep(50);
    check('a spell that adds darts, not dice, keeps its roll', (await rolls()) === missile, await rolls());
    await b.evaluate(`SpellPopup.close()`);
    await b.evaluate(`document.querySelector('.tab[data-tab="main"]')?.click(); SpellPopup.open(DndData.spells.find(s => s.name === 'Fire Bolt')); document.querySelector('.sp-add-attack').click(); SpellPopup.close();`); await sleep(100);
    check('a cantrip added to attacks uses its current dice', await b.evaluate(`CharStore.lv('attacks').find(a => a.name === 'Fire Bolt').damageDice === '3d10'`));

    console.log('\n-- Free spells are counted');
    const uses = () => b.evaluate(`Object.fromEntries(CharStore.lv('resources').map(r => [r.name, (r.max - (r.used || 0)) + '/' + r.max + ' ' + r.refresh]))`);
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', charRace: 'Tiefling', charSubrace: 'Zariel', resources: [{ name: 'Infernal Legacy (3rd level)', max: 1, used: 1, refresh: 'lr' }], charSpells: [{ name: 'Thaumaturgy', level: 0, prepared: true, racial: true }, { name: 'Searing Smite', level: 1, prepared: true, alwaysPrepared: true, racial: true }, { name: 'Branding Smite', level: 2, prepared: true, alwaysPrepared: true, racial: true }] });
    let rows = await uses();
    check('each lineage spell has its own row, in place of the old shared ones', rows['Tiefling: Searing Smite'] === '1/1 lr' && rows['Tiefling: Branding Smite'] === '1/1 lr' && !rows['Infernal Legacy (3rd level)'], JSON.stringify(rows));
    await openSpell('Searing Smite'); await sleep(50);
    check('a racial spell offers no slots, only its use', (await ways()) === 'Without a slot1 left', await ways());
    check('it says how often, and at what level', /as a 2nd-level spell once per long rest/.test(await b.evaluate(`document.querySelector('.sp-cast').textContent`)));
    await b.evaluate(way('free')); await sleep(80);
    check('its dice are for that level', (await rolls()) === '2d6', await rolls());
    await b.evaluate(`document.querySelector('.spell-popup .sp-again').click()`); await sleep(30);
    check('casting uses it up', (await uses())['Tiefling: Searing Smite'] === '0/1 lr' && /0 left \(off\)/.test(await ways()), await ways());
    await b.evaluate(`document.querySelector('.sp-undo').click()`); await sleep(80);
    check('Undo returns the use', (await uses())['Tiefling: Searing Smite'] === '1/1 lr');
    await b.evaluate(way('free')); await sleep(50);
    await b.evaluate(`SpellPopup.close()`);
    await b.evaluate(`Combat._doLongRest(null)`); await sleep(100);
    check('a long rest brings it back', (await uses())['Tiefling: Searing Smite'] === '1/1 lr');
    await openFixture(b, { charClass: 'Fighter', charLevel: '2', charRace: 'Tiefling', charSubrace: 'Zariel', resources: [{ name: 'Tiefling: Searing Smite', max: 1, used: 0, refresh: 'lr', fromRace: true, spells: ['searing smite'] }] });
    check('a row goes when its level is lost', !(await uses())['Tiefling: Searing Smite']);

    await openFixture(b, { charClass: 'Fighter', charLevel: '3', charRace: "Firbolg — Volo's (VGM)" });
    rows = await uses();
    check('spells listed together each get a row', rows['Firbolg: Detect Magic'] === '1/1 sr' && rows['Firbolg: Disguise Self'] === '1/1 sr', JSON.stringify(rows));

    await openFixture(b, { charClass: 'Wizard', charLevel: '3', spellcastingAbility: 'int', feats: [{ name: 'Fey Touched', choices: { spells0: ['Bless'] } }], charSpells: [{ name: 'Misty Step', level: 2, prepared: true, featSource: 'Fey Touched' }] });
    await openSpell('Misty Step'); await sleep(50);
    w = await ways();
    check('a feat spell offers its use and slots', /^Without a slot1 left \| 2nd level/.test(w), w);
    await b.evaluate(way('free')); await sleep(80);
    check('its use is counted', (await uses())['Fey Touched: Misty Step'] === '0/1 lr', JSON.stringify(await uses()));
    check('slots are untouched', await b.evaluate(`Sheet._slotsLeft(2) === CharStore.lv('slotMax_2')`));
    await b.evaluate(`SpellPopup.close()`);

    await openFixture(b, { charClass: 'Fighter', charLevel: '3', resources: [{ name: 'Staff Charges', max: 5, used: 2, refresh: 'dawn' }], inventory: [{ itemId: 'x1', name: 'Staff', custom: true, linkedResourceName: 'Staff Charges', effects: { spells: [{ name: 'Fireball', cost: 2 }] } }], charSpells: [{ name: 'Fireball', level: 3, prepared: true, itemSource: 'Staff', itemSpellCost: 2 }] });
    await openSpell('Fireball'); await sleep(50);
    check('an item spell shows its charges', (await ways()) === 'Without a slot3 charges left', await ways());
    await b.evaluate(way('free')); await sleep(80);
    await b.evaluate(`document.querySelector('.spell-popup .sp-again').click()`); await sleep(30);
    check('casting spends them', (await uses())['Staff Charges'] === '1/5 dawn' && /1 charges left \(off\)|1 charge left \(off\)/.test(await ways()), await ways());
    await b.evaluate(`document.querySelector('.sp-undo').click()`); await sleep(50);
    check('Undo returns them', (await uses())['Staff Charges'] === '3/5 dawn');
    await b.evaluate(`SpellPopup.close()`);

    console.log('\n-- Racial spells reach the list');
    const raceSweep = await b.evaluate(`(() => {
      const missing = new Set(); let total = 0;
      DndData.races.forEach(race => {
        const info = getRaceInfo(race.name, race.source);
        [null, ...(info?.subraces || [])].forEach(sub => {
          const p = parseRacialSpells(getLineageSpells(info, sub), sub?.name || '', sub?.entries);
          [...p.cantrips, ...p.level1, ...p.level3, ...p.level5].filter(Boolean).forEach(n => {
            total++;
            if (!DndData.spells.some(s => s.name.toLowerCase() === n.toLowerCase())) missing.add(race.name + ': ' + n);
          });
        });
      });
      return { total, missing: [...missing] };
    })()`);
    check('every racial spell in the data is a real spell', raceSweep.total > 100 && !raceSweep.missing.length, JSON.stringify(raceSweep));
    const lineageCell = await b.evaluate(`(() => {
      const html = Wizard._lineageTableHtml(getRaceInfo('Halfling'), null);
      const box = document.createElement('div');
      box.innerHTML = html;
      const row = [...box.querySelectorAll('.wiz-lineage-row')].find(r => r.dataset.lineage === 'Mark of Healing');
      return { first: row.querySelector('[data-label="Level 1"]')?.textContent || '', cantrip: !!box.querySelector('[data-label="Cantrip"]') };
    })()`);
    check('the lineage table lists level 1 spells in one column', /Cure Wounds/i.test(lineageCell.first) && !lineageCell.cantrip, JSON.stringify(lineageCell));
    const usesOf = async (race, sub) => {
      await openFixture(b, { charClass: 'Wizard', charLevel: '5', spellcastingAbility: 'int', charRace: race, ...(sub && { charSubrace: sub }) });
      return b.evaluate(`Object.fromEntries(CharStore.lv('resources').filter(r => r.fromRace).map(r => [r.name.split(': ')[1], r.max + ' ' + r.refresh + (r.slots ? ' slots' : '')]))`);
    };
    let raceUses = await usesOf('Halfling', 'Mark of Healing');
    check('Mark of Healing counts each spell per long rest', raceUses['Cure Wounds'] === '1 lr' && raceUses['Lesser Restoration'] === '1 lr', JSON.stringify(raceUses));
    raceUses = await usesOf('Half-Elf', 'Variant; Mark of Detection');
    check('Mark of Detection counts its three', ['Detect Magic', 'Detect Poison and Disease', 'See Invisibility'].every(n => raceUses[n] === '1 lr'), JSON.stringify(raceUses));
    raceUses = await usesOf('Human', 'Variant; Mark of Finding');
    check('Mark of Finding counts its two', raceUses["Hunter's Mark"] === '1 lr' && raceUses['Locate Object'] === '1 lr', JSON.stringify(raceUses));
    raceUses = await usesOf('Half-Orc', 'Variant; Mark of Finding');
    check('and for a Half-Orc too', raceUses["Hunter's Mark"] === '1 lr', JSON.stringify(raceUses));
    raceUses = await usesOf('Yuan-ti Pureblood — Volo\'s (VGM)');
    check('unlimited Animal Friendship has no counter, while Suggestion does', !raceUses['Animal Friendship'] && raceUses['Suggestion'] === '1 lr', JSON.stringify(raceUses));
    raceUses = await usesOf('Aarakocra — Multiverse');
    check('Multiverse Aarakocra counts Gust of Wind, and can use slots', raceUses['Gust of Wind'] === '1 lr slots', JSON.stringify(raceUses));
    await openSpell('Gust of Wind'); await sleep(50);
    w = await ways();
    check('so its pop-up offers both', /^Without a slot1 left \| 2nd level/.test(w), w);
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="2"]')?.click(); p.querySelector('[data-cast="2"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(60);
    await b.evaluate(`document.querySelector('.spell-popup .sp-again').click()`); await sleep(30);
    check('and a slot leaves the free use', (await b.evaluate(`CharStore.lv('resources').find(r => r.name.endsWith('Gust of Wind')).used || 0`)) === 0 && /^Without a slot1 left/.test(await ways()), await ways());
    await b.evaluate(`SpellPopup.close()`);
    raceUses = await usesOf('Tiefling', 'Zariel');
    check('a Tiefling cannot use slots for these', raceUses['Searing Smite'] === '1 lr', JSON.stringify(raceUses));

    // Every spell a race grants is raceUses, or its trait says it is unlimited.
    const uncounted = await b.evaluate(`(() => {
      const out = [];
      DndData.races.forEach(race => {
        const info = getRaceInfo(race.name, race.source);
        [null, ...(info?.subraces || [])].forEach(sub => {
          const spells = getLineageSpells(info, sub);
          if (!spells?.length) return;
          const traits = [...(sub?.entries || []), ...(info.traitsRaw || [])];
          const p = parseRacialSpells(spells, sub?.name || '', sub?.entries);
          const rows = getRacialSpellUses(spells, sub?.name || '', traits).flatMap(u => u.spells).map(n => n.toLowerCase());
          [...p.level1, ...p.level3, ...p.level5].forEach(n => {
            if (rows.includes(n.toLowerCase())) return;
            const said = traits.map(t => JSON.stringify(t)).join(' ');
            const atWill = /unlimited number of times|at will/i.test(said) || JSON.stringify(spells).includes('"will"');
            if (!atWill) out.push(race.name + ' ' + (sub?.name || '') + ': ' + n);
          });
        });
      });
      return out;
    })()`);
    check('every racial spell is counted, or unlimited by its trait', !uncounted.length, JSON.stringify(uncounted));
    const racial = () => b.evaluate(`CharStore.lv('charSpells').filter(s => s.racial).map(s => s.name + ':' + s.level).sort().join()`);
    await openFixture(b, { charClass: 'Fighter', charLevel: '1', charRace: "Firbolg — Volo's (VGM)" });
    check('spells usable once per rest appear', (await racial()) === 'Detect Magic:1,Disguise Self:1', await racial());
    await openSpell('Disguise Self'); await sleep(50);
    check('and can be cast from their own use', (await ways()) === 'Without a slot1 left', await ways());
    await b.evaluate(`(p => { p.querySelector('.sp-again')?.click(); p.querySelector('[data-pick="free"]')?.click(); p.querySelector('[data-cast="free"]').click(); })(document.querySelector('.spell-popup'))`); await sleep(60);
    await b.evaluate(`SpellPopup.close()`);
    await openSpell('Detect Magic'); await sleep(50);
    check('casting one leaves the other', (await ways()) === 'Without a slot1 left', await ways());
    await b.evaluate(`SpellPopup.close()`);
    await openFixture(b, { charClass: 'Fighter', charLevel: '1', charRace: "Firbolg — Multiverse (MPMM)" });
    check('a plain list of spells appears too', /Detect Magic:1/.test(await racial()), await racial());
    await openFixture(b, { charClass: 'Fighter', charLevel: '1', charRace: "Triton — Volo's (VGM)" });
    check('a level 1 spell is there at level 1, and later ones wait', (await racial()) === 'Fog Cloud:1', await racial());
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', charRace: "Triton — Volo's (VGM)", charSpells: [{ name: 'gust of wind', level: 1, prepared: true, racial: true }, { name: 'wall of water', level: 2, prepared: true, racial: true }] });
    check('spells sit under their real level, including ones already saved', (await racial()) === 'Fog Cloud:1,Gust of Wind:2,Wall of Water:3', await racial());
    check('and show under that level', await b.evaluate(`!!document.querySelector('#spell-cards-3 .spell-card[data-spell-name="Wall of Water"]')`));
    await openFixture(b, { charClass: 'Fighter', charLevel: '4', multiclasses: [{ className: 'Rogue', level: 1 }], charRace: "Triton — Volo's (VGM)" });
    check('the character level counts, not one class', /Wall of Water/.test(await racial()), await racial());

    console.log('\n-- Reordering limited resources');
    await openFixture(b, { charClass: 'Wizard', charLevel: '5', spellcastingAbility: 'int',
      resources: ['Alpha', 'Bravo', 'Charlie', 'Delta'].map((name, i) => ({ name, max: i + 2, used: i % 2, refresh: ['lr', 'sr', 'dawn', 'manual'][i] })) });
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(250);
    const resOrder = () => b.evaluate(`CharStore.lv('resources').map(r => r.name).slice(0, 4).join(',')`);
    const resShown = () => b.evaluate(`[...document.querySelectorAll('#resources-list .resource-name')].slice(0, 4).map(e => e.textContent).join(',')`);
    await b.evaluate(`document.getElementById('resources-box').scrollIntoView({ block: 'center' })`); await sleep(200);
    const resHandle = i => b.evaluate(`(() => { const h = document.querySelectorAll('#resources-list .res-drag')[${i}].getBoundingClientRect(); return { x: h.left + h.width / 2, y: h.top + h.height / 2, row: document.querySelector('#resources-list .resource-row').getBoundingClientRect().height + 6 }; })()`);
    const resMouse = (type, x, y) => b.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    const resKey = async key => { for (const type of ['rawKeyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: { ArrowUp: 38, ArrowDown: 40, Escape: 27 }[key] }); };
    check('each resource has a handle to drag it by, and the spell slots keep a space so the names line up', await b.evaluate(`(() => { const handles = document.querySelectorAll('#resources-list .resource-row > .res-drag:first-child'); const a = document.querySelector('#char-slots .resource-name').getBoundingClientRect().left, c = document.querySelector('#resources-list .resource-name').getBoundingClientRect().left; return handles.length === document.querySelectorAll('#resources-list .resource-row').length && handles[0].tagName === 'BUTTON' && !document.querySelector('#char-slots button.res-drag') && Math.abs(a - c) < 1; })()`));
    let rh = await resHandle(0);
    await resMouse('mousePressed', rh.x, rh.y);
    for (let k = 1; k <= 10; k++) { await resMouse('mouseMoved', rh.x, rh.y + rh.row * 2.3 * k / 10); await sleep(15); }
    const resMid = await b.evaluate(`document.querySelector('#resources-list .resource-row.is-dragging .resource-name')?.textContent`) + ' | ' + await resShown();
    await resMouse('mouseReleased', rh.x, rh.y + rh.row * 2.3); await sleep(300);
    check('dragging a row moves the others aside as it goes, and dropping it keeps the order', resMid === 'Alpha | Bravo,Charlie,Alpha,Delta' && await resOrder() === 'Bravo,Charlie,Alpha,Delta', resMid + ' → ' + await resOrder());
    await resKey('ArrowUp'); await sleep(150);
    check('its handle keeps focus, and the arrow keys move it too', await resOrder() === 'Bravo,Alpha,Charlie,Delta' && await b.evaluate(`document.activeElement.closest('.resource-row')?.querySelector('.resource-name').textContent === 'Alpha'`), await resOrder());
    rh = await resHandle(3);
    await resMouse('mousePressed', rh.x, rh.y);
    for (let k = 1; k <= 8; k++) { await resMouse('mouseMoved', rh.x, rh.y - rh.row * 2.5 * k / 8); await sleep(15); }
    await resKey('Escape'); await sleep(200);
    await resMouse('mouseReleased', rh.x, rh.y - rh.row * 2.5); await sleep(200);
    check('Escape while dragging puts the row back', await resOrder() === 'Bravo,Alpha,Charlie,Delta' && await resShown() === 'Bravo,Alpha,Charlie,Delta' && await b.evaluate(`!document.querySelector('.resource-row.is-dragging')`), await resOrder());
    rh = await resHandle(3);
    await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: rh.x, y: rh.y }] });
    for (let k = 1; k <= 10; k++) { await b.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: rh.x, y: rh.y - rh.row * 3.4 * k / 10 }] }); await sleep(15); }
    await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(300);
    check('a finger can drag one too', await resOrder() === 'Delta,Bravo,Alpha,Charlie', await resOrder());
    await b.evaluate(`document.querySelector('#resources-list .resource-row .resource-pip:last-child').click()`); await sleep(60);
    check('and after moving, each row keeps its own charges', await b.evaluate(`(() => { const r = CharStore.lv('resources'); return r[0].name === 'Delta' && r[0].used === 2 && r[1].name === 'Bravo' && r[1].used === 1; })()`));
    // Removing: no ✕ on the rows; drag one onto the add button (which says so), or press Delete. Undo brings it back.
    check('resource rows end with the mark for when they come back, with nothing after it', await b.evaluate(`[...document.querySelectorAll('#resources-list .resource-row, #char-slots .resource-row')].every(r => r.lastElementChild.matches('.resource-refresh-badge') && r.getBoundingClientRect().right - r.lastElementChild.getBoundingClientRect().right < 16) && !document.querySelector('.resource-del')`));
    rh = await resHandle(1);
    const resZoneY = await b.evaluate(`(() => { const z = document.getElementById('btn-res-add-open').getBoundingClientRect(); return z.top + z.height / 2; })()`);
    await resMouse('mousePressed', rh.x, rh.y);
    for (let k = 1; k <= 12; k++) { await resMouse('mouseMoved', rh.x, rh.y + (resZoneY - rh.y) * k / 12); await sleep(15); }
    const resZone = await b.evaluate(`(() => { const z = document.getElementById('btn-res-add-open'); return [getComputedStyle(z.querySelector('.res-drop-word')).display !== 'none' && getComputedStyle(z.querySelector('.res-add-word')).display === 'none', z.classList.contains('is-armed'), !!document.querySelector('#resources-list .resource-row.is-doomed')].join(); })()`);
    await resMouse('mouseReleased', rh.x, resZoneY); await sleep(300);
    const resGone = await b.evaluate(`[CharStore.lv('resources').map(r => r.name).join(','), document.querySelector('#undo-toast .undo-toast-text')?.textContent, getComputedStyle(document.querySelector('#btn-res-add-open .res-add-word')).display].join(' | ')`);
    check('dragging one onto the add button, which now says to drop it there, removes it with a note', resZone === 'true,true,true' && /^Delta,Alpha,Charlie,Arcane Recovery \| Removed Bravo \| (inline|block)/.test(resGone), resZone + ' / ' + resGone);
    await sleep(900);
    await b.evaluate(`document.querySelector('#undo-toast .undo-toast-btn').click()`); await sleep(300);
    check('and its Undo puts it back, on the page too', await resOrder() === 'Delta,Bravo,Alpha,Charlie' && await resShown() === 'Delta,Bravo,Alpha,Charlie', await resOrder() + ' / ' + await resShown());
    await b.evaluate(`document.querySelectorAll('#resources-list .res-drag')[2].focus()`);
    await resKey('Delete'); await sleep(150);
    check('Delete on a focused handle removes it too, and the next handle takes the focus', await resOrder() === 'Delta,Bravo,Charlie,Arcane Recovery' && await b.evaluate(`document.activeElement.closest('.resource-row')?.querySelector('.resource-name').textContent === 'Charlie'`), await resOrder());
    await b.evaluate(`(() => { const r = [...CharStore.lv('resources')]; r[0] = { ...r[0], used: 4 }; CharStore.sv('resources', r); Sheet.renderResources(); })()`); await sleep(40);
    await b.evaluate(`document.querySelector('#resources-list .resource-row button.resource-refresh-badge.manual').click()`); await sleep(60);
    check('a resource refreshed by hand: its badge is the button that refreshes it', await b.evaluate(`CharStore.lv('resources')[0].used === 0 && !document.querySelector('.resource-manual-refresh:not(.resource-refresh-badge)')`));
    // The inventory: an item's actions sit in a toolbar on its top edge, clear of the amount.
    await b.evaluate(`(() => {
      const find = n => DndData.allItems.find(i => i.name === n);
      ['Dagger', 'Torch'].forEach(n => Sheet.addItemToInventory({ ...find(n) }));
      const inv = [...CharStore.lv('inventory')];
      const dag = inv.find(i => i.name === 'Dagger');
      inv.splice(inv.indexOf(dag), 1, { ...dag, qty: 3 }, { ...dag, itemId: 'check-dagger-2', qty: 1 });
      CharStore.sv('inventory', inv); Sheet.renderInventory();
    })()`); await sleep(150);
    await b.evaluate(`document.getElementById('inv-weapons').scrollIntoView({ block: 'center' })`); await sleep(200);
    const invCard = i => b.evaluate(`(() => { const c = document.querySelectorAll('#inv-weapons .inv-card, #inv-gear .inv-card')[${i}].getBoundingClientRect(); return { x: c.left + c.width * 0.4, y: c.top + c.height / 2 }; })()`);
    let ic = await invCard(0);
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: ic.x, y: ic.y }); await sleep(250);
    const invTools = await b.evaluate(`(() => {
      const card = document.querySelector('#inv-weapons .inv-card'), tools = card.querySelector('.inv-tools'), qty = card.querySelector('.qty-controls');
      const t = tools.getBoundingClientRect(), q = qty.getBoundingClientRect();
      const shown = [...tools.querySelectorAll('.inv-tool')].filter(x => !x.hidden).map(x => x.className.match(/inv-(\\w+)-btn/)[1]).join();
      return { visible: getComputedStyle(tools).opacity === '1', clear: t.bottom <= q.top, shown, old: !!card.querySelector(':scope > .inv-del-btn, :scope > .inv-merge-btn') };
    })()`);
    check('pointing at an item shows its toolbar on the card\'s top edge, clear of the amount', invTools.visible && invTools.clear && invTools.shown === 'split,merge,del' && !invTools.old, JSON.stringify(invTools));
    const torchTools = await b.evaluate(`(() => { const torch = [...document.querySelectorAll('#inv-gear .inv-card')].find(c => /Torch/.test(c.textContent)); return [...torch.querySelectorAll('.inv-tool')].filter(x => !x.hidden).map(x => x.className.match(/inv-(\\w+)-btn/)[1]).join(); })()`);
    check('split and merge show only when they can do something', torchTools === 'del', torchTools);
    await b.evaluate(`document.querySelector('#inv-weapons .inv-card .inv-merge-btn').click()`); await sleep(150);
    check('merge joins the stacks', await b.evaluate(`(() => { const d = CharStore.lv('inventory').filter(i => i.name === 'Dagger'); return d.length === 1 && d[0].qty === 4; })()`));
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(250);

    console.log('\n-- Spells, Features, Chronicle and Notes');
    await openFixture(b, { charClass: 'Wizard', charLevel: '5', charSubclass: 'School of Evocation', spellcastingAbility: 'int', int: 18, charBackground: 'Sage',
      feats: [{ name: 'War Caster', choices: {} }], spellPreparedMax: 4,
      charSpells: [{ name: 'Fire Bolt', level: 0, prepared: true }, { name: 'Magic Missile', level: 1, prepared: true }, { name: 'Shield', level: 1, prepared: true }, { name: 'Sleep', level: 1, prepared: false }] });
    await b.evaluate(`document.querySelector('.tab[data-tab="spells"]').click()`); await sleep(300);
    const spellLook = await b.evaluate(`(() => {
      const field = document.querySelector('.spell-prepared-count');
      const card = document.querySelector('#spell-cards-1 .spell-card');
      const want = +document.getElementById('spellPreparedCount').textContent / +document.getElementById('spellPreparedMax').value;
      return { prep: getComputedStyle(field).getPropertyValue('--prep').trim(), want, pick: getComputedStyle(card.querySelector('.spell-card-select')).display,
        gem: getComputedStyle(document.querySelector('#spell-section-1 .spell-level-heading'), '::before').content };
    })()`);
    check('the prepared count carries how full the list is, the level heading its number, and the pick box waits for editing', spellLook.want > 0 && Math.abs(+spellLook.prep - spellLook.want) < 1e-9 && spellLook.pick === 'none' && spellLook.gem === '"1"', JSON.stringify(spellLook));
    await b.evaluate(`document.querySelector('.tab[data-tab="features"]').click()`); await sleep(300);
    const featLook = await b.evaluate(`(() => {
      const gems = [...document.querySelectorAll('#full-class-features .feature-entry')].map(e => e.querySelector('.feature-entry-gem')?.textContent + '|' + e.querySelector('.feature-entry-level')?.textContent);
      const bg = [...document.querySelectorAll('#full-background-text details.bg-entry')];
      return { gems: gems.slice(0, 2), allGems: gems.every(g => /^(\\d+)\\|Level \\1$/.test(g)), feat: document.getElementById('full-feats-list').textContent.includes('undefined'),
        bg: bg.map(d => d.open).join(), tables: document.querySelectorAll('#full-background-text table').length };
    })()`);
    check('each class feature wears a gem with its level', featLook.allGems && featLook.gems.length === 2, JSON.stringify(featLook.gems));
    check('a feat with no category says nothing about one ("undefined" was shown)', !featLook.feat);
    check('the background\'s parts fold, the feature open, and its tables are tables', /^true(,false)+$/.test(featLook.bg) && featLook.tables > 0, JSON.stringify(featLook));
    await b.evaluate(`document.querySelector('.tab[data-tab="chronicle"]').click()`); await sleep(300);
    const chron = await b.evaluate(`(() => {
      const box = document.getElementById('bg-flavor-box'), right = document.querySelector('.chronicle-right');
      const r = s => document.querySelector(s).closest('.sheet-box').getBoundingClientRect();
      return { shown: getComputedStyle(box).display !== 'none', story: document.getElementById('bg-flavor-text').textContent.trim().length,
        side: Math.abs(r('#personalityTraits').top - r('#ideals').top) < 2 && r('#ideals').left > r('#personalityTraits').right, round: getComputedStyle(document.getElementById('chronicle-portrait')).borderRadius };
    })()`);
    check('the Chronicle tells the background\'s story (its text was nested and came out empty)', chron.shown && chron.story > 40, JSON.stringify(chron));
    check('the traits sit two by two, and the portrait is a medallion', chron.side && chron.round === '50%', JSON.stringify(chron));
    await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await sleep(300);
    await b.evaluate(`document.querySelector('.tab[data-tab="notes"]').click()`); await sleep(300);
    await b.evaluate(`document.getElementById('notes-btn-new').click()`); await sleep(400);
    check('on a phone a note fits the screen, its title too', await b.evaluate(`(() => { const ed = document.querySelector('.notes-editor'); return ed.scrollWidth <= ed.clientWidth + 1 && ed.scrollLeft === 0; })()`));
    await b.evaluate(`document.getElementById('notes-btn-back')?.click()`); await sleep(200);
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(250);
    await b.evaluate(`document.querySelector('.tab[data-tab="main"]').click()`); await sleep(200);

    console.log('\n-- Multiclass features, ability colours, stat icons, column widths');
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', charSubclass: 'Champion', multiclasses: [{ className: 'Wizard', level: 2 }], mcSubclass_Wizard: 'School of Evocation', spellcastingAbility: 'int' });
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(300);
    const cfBox = await b.evaluate(`(() => ({ heads: [...document.querySelectorAll('#class-features-text .cf-class .cf-class-name')].map(h => h.textContent).join(), names: [...document.querySelectorAll('#class-features-text .cf-name')].map(n => n.textContent), sub: document.getElementById('class-features-subtitle').textContent }))()`);
    check('class features on the sheet list every class, each under its heading', cfBox.heads === 'Fighter,Wizard' && cfBox.names.includes('Extra Attack') && cfBox.names.includes('Arcane Recovery') && cfBox.names.includes('Sculpt Spells') && cfBox.sub === '(Fighter Lv.5 · Wizard Lv.2)', JSON.stringify(cfBox));
    const cfTab = await b.evaluate(`(() => [...document.querySelectorAll('#full-class-features .features-class')].map(s => s.dataset.cls + ':' + [...s.querySelectorAll('.feature-entry:not([hidden])')].map(e => e.querySelector('.feature-entry-level').textContent.replace('Level ', '')).reduce((m, l) => Math.max(m, +l), 0)).join())()`);
    check('the Features tab has a section for each class, each up to its own level', cfTab === 'Fighter:5,Wizard:2', cfTab);
    await b.evaluate(`(() => { const s = document.getElementById('features-search'); s.value = 'Action Surge'; s.dispatchEvent(new Event('input')); })()`); await sleep(40);
    check('a search hides a class with nothing that matches', await b.evaluate(`[...document.querySelectorAll('.features-class')].map(s => s.dataset.cls + ':' + s.hidden).join() === 'Fighter:false,Wizard:true'`));
    await b.evaluate(`(() => { const s = document.getElementById('features-search'); s.value = ''; s.dispatchEvent(new Event('input')); })()`); await sleep(40);
    const abLook = await b.evaluate(`(() => {
      const blocks = [...document.querySelectorAll('#ability-column .ability-block')];
      const cols = blocks.map(bl => getComputedStyle(bl).getPropertyValue('--ab').trim());
      return { keys: blocks.map(bl => bl.dataset.ab).join(), distinct: new Set(cols).size, gems: blocks.filter(bl => getComputedStyle(bl.querySelector('.ability-mod-circle'), '::after').backgroundImage.includes('svg')).length,
        tag: getComputedStyle(document.querySelector('#skill-list .stat-row[data-ability="dex"] .stat-tag')).color !== getComputedStyle(document.querySelector('#skill-list .stat-row[data-ability="int"] .stat-tag')).color };
    })()`);
    check('each ability wears its own colour and sign, and its skills carry the colour', abLook.keys === 'str,dex,con,int,wis,cha' && abLook.distinct === 6 && abLook.gems === 6 && abLook.tag, JSON.stringify(abLook));
    const widths = await b.evaluate(`(() => { const w = s => Math.round(document.querySelector(s).getBoundingClientRect().width), x = s => Math.round(document.querySelector(s).getBoundingClientRect().left);
      return { skills: w('.skills-box'), status: w('.play-status'), stats: w('.init-tile') + 20, statusLeft: x('.play-status'), skillsLeft: x('.skills-box') }; })()`);
    check('the stats and the conditions are as wide as the skills column, and line up with it', widths.status === widths.skills && widths.stats === widths.skills && widths.statusLeft === widths.skillsLeft, JSON.stringify(widths));
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(300);
    check('on a narrower screen health keeps room for its buttons', await b.evaluate(`document.querySelector('.hp-box').getBoundingClientRect().width >= 469 && document.documentElement.scrollWidth <= innerWidth`));
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(300);
    const statAnims = [];
    for (const [sel, pseudo] of [['.init-tile', '::before'], ['.speed-tile', '::before'], ['.prof-tile', '::before'], ['.dc-tile', '::before'], ['.insp-tile', '.insp-mark']]) {
      await b.evaluate(`document.querySelector('.combat-grid > ${sel}').scrollIntoView({ block: 'center' })`); await sleep(100);
      const pt = await b.evaluate(`(() => { const r = document.querySelector('.combat-grid > ${sel}').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y }); await sleep(120);
      statAnims.push(await b.evaluate(`(() => { const t = document.querySelector('.combat-grid > ${sel}'); return '${pseudo}' === '::before' ? getComputedStyle(t, '::before').animationName : getComputedStyle(t.querySelector('${pseudo}')).animationName; })()`));
    }
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 }); await sleep(60);
    check('each stat\'s icon has its own hover animation: a crackle, a stride, a turning star, the spell sigil, a rising star', statAnims.join() === 'fx-zap,fx-stride,fx-star-turn,fx-spin,fx-inspire', statAnims.join());
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(250);

    console.log('\n-- Ability checks from the medallion, the ring round it, the item card');
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', charSubclass: 'Champion', multiclasses: [{ className: 'Bard', level: 2 }], str: 16 });
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(300);
    await b.evaluate(`document.querySelector('.ability-block[data-ab="str"]').scrollIntoView({ block: 'center' })`); await sleep(150);
    const strTile = await b.evaluate(`(() => { const r = document.querySelector('.ability-block[data-ab="str"]').getBoundingClientRect(); return { x: r.left + 8, y: r.bottom - 8 }; })()`);
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: strTile.x, y: strTile.y }); await sleep(450);
    const abRing = await b.evaluate(`(() => {
      const bl = document.querySelector('.ability-block[data-ab="str"]'), c = bl.querySelector('.ability-mod-circle'), cs = getComputedStyle(c), ring = getComputedStyle(c, '::before');
      const r = c.getBoundingClientRect(), top = r.top + parseFloat(cs.borderTopWidth) + parseFloat(ring.top), bottom = r.bottom - parseFloat(cs.borderBottomWidth) - parseFloat(ring.bottom);
      return { shown: parseFloat(ring.opacity) > 0, clearName: top >= bl.querySelector('.ability-name').getBoundingClientRect().bottom, clearScore: bottom <= bl.querySelector('.ability-score-input').getBoundingClientRect().top };
    })()`);
    check('the ring that turns round an ability on hover clears its name and its score', abRing.shown && abRing.clearName && abRing.clearScore, JSON.stringify(abRing));
    await b.evaluate(`(() => { window.__rolls = []; const show = Dice.showResult; Dice.__show = show; Dice.showResult = function (label, result, ...rest) { window.__rolls.push(label + ' ' + result.modifier); return show.call(this, label, result, ...rest); }; })()`);
    const medal = await b.evaluate(`(() => { const r = document.getElementById('str-mod').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: medal.x, y: medal.y }); await sleep(200);
    const medalFoot = await b.evaluate(`document.querySelector('#calc-tip-active .calc-tip-footer')?.textContent || ''`);
    check('the medallion\'s window says a click rolls the check, and what the roll adds', medalFoot === 'Click to roll a Strength check: d20 +4, with +1 from Jack of All Trades.', medalFoot);
    await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: medal.x, y: medal.y, button: 'left', clickCount: 1 });
    await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: medal.x, y: medal.y, button: 'left', clickCount: 1 }); await sleep(150);
    await b.evaluate(`(() => { const m = document.getElementById('wis-mod'); m.focus(); m.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`); await sleep(100);
    const abRolls = await b.evaluate(`window.__rolls.join(' / ')`);
    check('clicking an ability\'s medallion rolls a plain check with it, and Enter does too', abRolls === 'Strength Check 4 / Wisdom Check 2', abRolls);
    await b.evaluate(`(() => { Dice.showResult = Dice.__show; delete Dice.__show; document.querySelectorAll('.roll-toast').forEach(t => t.remove()); })()`);
    const athletics = await b.evaluate(`document.getElementById('skill-athletics').textContent`);
    check('Jack of All Trades counts when the Bard is not the first class', athletics === '+4', athletics);
    await b.evaluate(`Sheet.addItemToInventory({ ...DndData.allItems.find(i => i.name === 'Torch') })`); await sleep(200);
    await b.evaluate(`[...document.querySelectorAll('.inv-card')].find(c => c.textContent.includes('Torch')).scrollIntoView({ block: 'center' })`); await sleep(200);
    const torchAt = await b.evaluate(`(() => { const r = [...document.querySelectorAll('.inv-card')].find(c => c.textContent.includes('Torch')).getBoundingClientRect(); return { x: r.left + 30, y: r.top + r.height / 2 }; })()`);
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 }); await sleep(60);
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: torchAt.x, y: torchAt.y }); await sleep(250);
    const itemCard = await b.evaluate(`(() => { const t = document.getElementById('inv-tooltip'), cs = getComputedStyle(t);
      return { shown: cs.display === 'block', radius: cs.borderTopLeftRadius, tags: [...t.querySelectorAll('.inv-tooltip-tag')].map(x => x.textContent).join(' | '),
        chip: getComputedStyle(t.querySelector('.inv-tooltip-tag')).borderTopLeftRadius, gem: getComputedStyle(t.querySelector('.inv-tooltip-name'), '::before').rotate, rule: getComputedStyle(t.querySelector('.inv-tooltip-body'), '::before').height }; })()`);
    check('an item\'s description shows on an Arcane card: a gem by its name, its source and kind on tags', itemCard.shown && itemCard.radius === '12px' && itemCard.tags === 'PHB p153 | Adventuring Gear' && itemCard.chip === '999px' && itemCard.gem === '45deg' && itemCard.rule === '1px', JSON.stringify(itemCard));
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 }); await sleep(60);
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(250);

    console.log('\n-- Saves on hover, the class-feature card, changing resources, spells by source');
    await openFixture(b, { charClass: 'Fighter', charLevel: '4', charSubclass: 'Champion', multiclasses: [{ className: 'Wizard', level: 3 }], mcSubclass_Wizard: 'School of Evocation', spellcastingAbility: '', int: 16,
      charSpells: [{ name: 'Fire Bolt', level: 0, prepared: true }, { name: 'Magic Missile', level: 1, prepared: true }] });
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(300);
    await b.evaluate(`document.getElementById('save-dex').scrollIntoView({ block: 'center' })`); await sleep(150);
    const svAt = await b.evaluate(`(() => { const r = document.getElementById('save-dex').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: svAt.x, y: svAt.y }); await sleep(300);
    const saveHover = await b.evaluate(`(() => { const cs = getComputedStyle(document.getElementById('save-dex')); return { bg: cs.backgroundColor, img: cs.backgroundImage, pop: cs.transform !== 'none' }; })()`);
    check('pointing at a saving throw\'s number pops it, with no box behind it', saveHover.pop && saveHover.img === 'none' && saveHover.bg === 'rgba(0, 0, 0, 0)', JSON.stringify(saveHover));
    const covered = await b.evaluate(`(() => {
      const key = Object.keys(ConditionRules.CONDITIONS).find(k => /poison/i.test(k));
      CharStore.sv('conditions', [key]); CharStore.sv('coverLevel', '5'); Sheet.recalcAll();
      const e = document.getElementById('save-dex');
      const out = { tag: e.dataset.condTag, shown: getComputedStyle(e, '::after').content, word: e._condEffect && e._condEffect.word, save: Sheet._getConditionRollMode('save', 'dex').mode || 'normal', check: Sheet._getConditionRollMode('check', 'dex').mode };
      CharStore.sv('conditions', []); CharStore.sv('coverLevel', '0'); Sheet.recalcAll();
      return out;
    })()`);
    check('in cover and poisoned, a Dex save shows cover\'s bonus, not advantage, and rolls normally', covered.tag === 'COVER +5' && covered.shown === '"COVER +5"' && covered.word === 'Bonus' && covered.save === 'normal' && covered.check === 'disadvantage', JSON.stringify(covered));
    const coverOnly = await b.evaluate(`(() => {
      const dex = () => document.getElementById('save-dex');
      CharStore.sv('conditions', []); CharStore.sv('coverLevel', '2'); Sheet.recalcAll();
      const half = { tag: dex().dataset.condTag, tip: dex()._condEffect && dex()._condEffect.text };
      CharStore.sv('coverLevel', 'total'); Sheet.recalcAll();
      const total = { dexTag: dex().dataset.condTag || '', ac: (() => { const e = document.getElementById('armorClass'); return e.classList.contains('cond-adv-glow') && e._condEffect ? e._condEffect.word + ': ' + e._condEffect.text : ''; })() };
      CharStore.sv('coverLevel', '0'); Sheet.recalcAll();
      return { half, total };
    })()`);
    check('cover is marked without any condition too; total cover marks the AC, with no bonus on the save', coverOnly.half.tag === 'COVER +2' && coverOnly.half.tip === 'Half cover adds +2 to Dexterity saving throws.' && coverOnly.total.dexTag === '' && coverOnly.total.ac === 'Cover: Total cover: attacks and spells can\'t target you. Only an area effect that reaches around your cover can affect you.', JSON.stringify(coverOnly));
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 }); await sleep(60);
    await b.evaluate(`[...document.querySelectorAll('#class-features-text .cf-item')].find(x => /Action Surge/.test(x.textContent)).scrollIntoView({ block: 'center' })`); await sleep(150);
    const cfAt = await b.evaluate(`(() => { const r = [...document.querySelectorAll('#class-features-text .cf-item')].find(x => /Action Surge/.test(x.textContent)).getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; })()`);
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cfAt.x, y: cfAt.y }); await sleep(250);
    const cfCard = await b.evaluate(`(() => { const t = document.querySelector('.cf-tooltip'); if (!t) return null; return { radius: getComputedStyle(t).borderTopLeftRadius, name: t.querySelector('.cf-tip-name')?.textContent, tags: [...t.querySelectorAll('.cf-tip-tag')].map(x => x.textContent).join(' | '), body: !!t.querySelector('.cf-tip-body p') }; })()`);
    check('a class feature\'s tooltip is an Arcane card: its name, then its class and level, then what it does', !!cfCard && cfCard.radius === '12px' && cfCard.name === 'Action Surge' && cfCard.tags === 'Fighter · Level 2' && cfCard.body, JSON.stringify(cfCard));
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 }); await sleep(60);
    const resEdit = await b.evaluate(`(() => {
      document.getElementById('btn-res-edit').click();
      const at = CharStore.lv('resources').findIndex(x => x.name === 'Action Surge');
      document.querySelectorAll('#resources-list .resource-row')[at].click();
      const form = document.getElementById('resource-add-row');
      const opened = { under: !!form.previousElementSibling?.classList.contains('is-being-edited'), name: document.getElementById('res-name').value, desc: document.getElementById('res-desc').value.length > 20, btn: document.getElementById('btn-add-resource').textContent };
      document.getElementById('res-name').value = 'Surge';
      document.getElementById('res-max').value = 2;
      document.getElementById('res-desc').value = 'Twice, my DM says.';
      document.getElementById('btn-add-resource').click();
      ClassResources.reconcileResources(CharStore.activeData);
      const r = CharStore.lv('resources').find(x => x.name === 'Action Surge');
      return { opened, max: r.max, label: r.label, shown: document.querySelectorAll('#resources-list .resource-name')[at].textContent, tip: Sheet._getResourceTooltip('Action Surge') };
    })()`);
    check('in Edit mode a resource opens under itself, filled in with what it is and says', resEdit.opened.under && resEdit.opened.name === 'Action Surge' && resEdit.opened.desc && resEdit.opened.btn === 'Save' && resEdit.shown === 'Surge', JSON.stringify(resEdit));
    check('a resource the app gives keeps what you change when the app checks it again, and its tooltip says what you wrote', resEdit.max === 2 && resEdit.label === 'Surge' && resEdit.tip === 'Twice, my DM says.', JSON.stringify(resEdit));
    const resNew = await b.evaluate(`(() => {
      document.getElementById('btn-res-edit').click();
      document.getElementById('btn-res-add-open').click();
      document.getElementById('res-name').value = 'Lucky Coin';
      document.getElementById('res-max').value = 3;
      document.getElementById('res-desc').value = 'Flip it before a roll.';
      document.getElementById('btn-add-resource').click();
      return { tip: Sheet._getResourceTooltip('Lucky Coin'), editing: document.getElementById('resources-box').classList.contains('is-editing') };
    })()`);
    check('a new resource can have its own tooltip', resNew.tip === 'Flip it before a roll.' && !resNew.editing, JSON.stringify(resNew));
    check('an item\'s charges explain themselves with the item', /magic missile/i.test(await b.evaluate(`Sheet._getResourceTooltip('Wand of Magic Missiles Charges') || ''`)));
    await b.evaluate(`document.querySelector('[data-tab="spells"]').click()`); await sleep(400);
    const fw = await b.evaluate(`({ cls: document.getElementById('spellcastingClass').value, ab: document.getElementById('spellcastingAbility').value, dc: document.getElementById('spellSaveDC').textContent })`);
    check('a Fighter who took up Wizard casts as a Wizard: the spell header says so, with Intelligence', fw.cls === 'Wizard' && fw.ab === 'int' && fw.dc === '14', JSON.stringify(fw));
    await openFixture(b, { charClass: 'Cleric', charLevel: '3', charSubclass: 'Life Domain', spellcastingAbility: 'wis', multiclasses: [{ className: 'Wizard', level: 2 }], mcSubclass_Wizard: 'School of Evocation', int: 16, wis: 14,
      charSpells: [{ name: 'Sacred Flame', level: 0, prepared: true }, { name: 'Fire Bolt', level: 0, prepared: true, cls: 'Wizard' }, { name: 'Bless', level: 1, prepared: true }, { name: 'Magic Missile', level: 1, prepared: true }] });
    await b.evaluate(`document.querySelector('[data-tab="spells"]').click()`); await sleep(400);
    const cw = await b.evaluate(`(() => ({ cls: document.getElementById('spellcastingClass').value, chips: [...document.querySelectorAll('.spell-origin-chip')].map(c => c.dataset.origin + ' ' + c.querySelector('.spell-origin-dc b')?.textContent + ' ' + c.querySelector('.spell-origin-atk')?.textContent).join(' | '), toggle: !document.getElementById('btn-spells-together').hidden, mm: document.querySelector('.spell-card[data-spell-name="Magic Missile"] .spell-badge-origin')?.textContent }))()`);
    check('spells from two classes: each class with its own save DC and attack, and each spell says whose it is', cw.cls === 'Cleric · Wizard' && cw.chips === 'class:Cleric 13 +5 | class:Wizard 14 +6' && cw.toggle && cw.mm === 'WIZ', JSON.stringify(cw));
    const startView = await b.evaluate(`(() => { const h = document.querySelector('#tab-spells .spells-header'); return { bySource: document.querySelector('#tab-spells .spells-body').classList.contains('is-by-source'), seals: h.classList.contains('has-sources') && !document.getElementById('spell-origins').hidden, oneDcGone: getComputedStyle(document.getElementById('spellSaveDC').closest('.spell-info-field')).display === 'none', together: document.getElementById('btn-spells-together').getAttribute('aria-pressed') }; })()`);
    check('the spells start grouped by source, and the nameplate shows a seal for each source in place of its one DC and attack', startView.bySource && startView.seals && startView.oneDcGone && startView.together === 'false', JSON.stringify(startView));
    const plate = await b.evaluate(`(async () => {
      const h = document.querySelector('#tab-spells .spells-header'); const gone = n => getComputedStyle(h.querySelector('.spell-info-field:nth-child(' + n + ')')).display === 'none';
      const nameGone = gone(1) && gone(2), picks = document.querySelectorAll('#spell-origins select').length;
      CharStore.sv('spellcastingAbility', 'int'); Sheet.recalcAll(); Sheet.restoreSpells(); await new Promise(r => setTimeout(r, 100));
      const ruled = CharStore.lv('spellcastingAbility') + ' ' + document.querySelector('.spell-origin-chip[data-origin="class:Cleric"] .spell-origin-ab').textContent;
      const key = Object.keys(ConditionRules.CONDITIONS).find(k => /poison/i.test(k));
      CharStore.sv('conditions', [key]); Sheet.recalcAll(); Sheet.restoreSpells(); await new Promise(r => setTimeout(r, 100));
      const coins = [...document.querySelectorAll('.spell-origin-atk')].map(c => c.dataset.condTag).join();
      CharStore.sv('conditions', []); Sheet.recalcAll(); Sheet.restoreSpells();
      return { nameGone, picks, ruled, coins };
    })()`);
    check('with several sources the nameplate shows only the seals; a class\'s spellcasting ability is the one its rules set, shown rather than offered', plate.nameGone && plate.picks === 0 && plate.ruled === 'wis Wisdom', JSON.stringify(plate));
    check('poisoned, each seal\'s attack coin is marked with disadvantage, as the nameplate\'s own was', plate.coins === 'DIS,DIS', JSON.stringify(plate));
    const spellTop = await b.evaluate(`(() => { const sl = document.getElementById('spell-slots-panel').getBoundingClientRect(), co = document.getElementById('spell-conc-bar').closest('.sheet-box').getBoundingClientRect(); const bar = document.getElementById('spell-filter-bar').getBoundingClientRect().bottom; const first = document.querySelector('#spell-origin-mount .spell-card').getBoundingClientRect().top; return { same: Math.abs(sl.height - co.height) <= 1 && Math.abs(sl.top - co.top) <= 1, gap: Math.round(first - bar) }; })()`);
    check('spell slots and concentration stand the same height, and the first spell sits close under the buttons', spellTop.same && spellTop.gap <= 90, JSON.stringify(spellTop));
    const bySrc = await b.evaluate(`[...document.querySelectorAll('.spell-origin-section')].map(s => s.dataset.origin + ':' + [...s.querySelectorAll('.spell-card')].map(c => c.dataset.spellName).filter(n => ['Fire Bolt', 'Magic Missile', 'Bless', 'Sacred Flame'].includes(n)).join('+')).join(' | ')`);
    check('grouped by source, each class heads its own spells', bySrc === 'class:Cleric:Sacred Flame+Bless | class:Wizard:Fire Bolt+Magic Missile', bySrc);
    const castStats = await b.evaluate(`['Magic Missile', 'Bless'].map(n => { const sp = DndData.spells.find(s => s.name === n); const s = CastRolls.spellStats(SpellPopup._saved(sp), sp); return n + ' ' + s.ability + ' ' + s.dc; }).join(' | ')`);
    check('a spell is cast with its own class\'s ability and DC', castStats === 'Magic Missile int 14 | Bless wis 13', castStats);
    await b.evaluate(`document.getElementById('btn-spells-together').click()`); await sleep(250);
    const together = await b.evaluate(`[document.querySelector('#tab-spells .spells-body').classList.contains('is-by-source'), document.getElementById('btn-spells-together').getAttribute('aria-pressed'), document.querySelectorAll('.spell-origin-section').length].join()`);
    await b.evaluate(`document.getElementById('btn-spells-together').click()`); await sleep(250);
    const apartAgain = await b.evaluate(`document.querySelector('#tab-spells .spells-body').classList.contains('is-by-source') && document.getElementById('btn-spells-together').getAttribute('aria-pressed') === 'false'`);
    check('All together is one toggle: on, every spell by level; off, by source again', together === 'false,true,0' && apartAgain, together);
    await b.evaluate(`document.querySelector('[data-tab="main"]').click()`); await sleep(200);
    const calm = await b.evaluate(`(async () => {
      const sheen = () => getComputedStyle(document.getElementById('hp-bar-fill'), '::before').animationPlayState;
      const before = sheen();
      LevelUp.open(); await new Promise(r => setTimeout(r, 400));
      const during = sheen(), medal = getComputedStyle(document.querySelector('#levelup-backdrop .levelup-title-bar'), '::before').animationIterationCount;
      document.getElementById('levelup-close').click(); await new Promise(r => setTimeout(r, 300));
      return { before, during, after: sheen(), medal, loading: getComputedStyle(document.getElementById('loading-overlay')).visibility };
    })()`);
    check('while the level-up window is open the sheet\'s animations wait, its own glow doesn\'t loop for ever, and the loading screen is gone', calm.before === 'running' && calm.during === 'paused' && calm.after === 'running' && calm.medal === '2' && calm.loading === 'hidden', JSON.stringify(calm));
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(250);

    console.log('\n-- Notes: the tags in a grid, the delete zone in view');
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(200);
    await b.evaluate(`(() => { window.__keptNotes = NotesManager.getNotes(); const now = Date.now(); NotesManager.saveNotes(Array.from({ length: 60 }, (_, i) => ({ id: 'n_chk' + i, title: 'Check note ' + (i + 1), content: '', tags: [], folderId: null, pinned: false, created: new Date(now - i * 1000).toISOString(), modified: new Date(now - i * 1000).toISOString() }))); document.querySelector('[data-tab="notes"]').click(); NotesManager.renderSidebar(); })()`); await sleep(400);
    const notesZone = await b.evaluate(`(async () => {
      const t = document.getElementById('notes-trash'), tree = document.getElementById('notes-folder-tree');
      const inView = () => { const r = t.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; };
      const cols = getComputedStyle(document.getElementById('notes-tag-filters')).gridTemplateColumns.split(' ').length;
      const atTop = inView(); tree.scrollTop = 99999; await new Promise(r => setTimeout(r, 50));
      const atBottom = inView() && tree.scrollTop > 0; tree.scrollTop = 0;
      const s = document.getElementById('notes-search'); s.value = 'Check note 1'; s.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 300));
      const searching = document.body.contains(t) && inView(); s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true }));
      return { cols, pills: document.querySelectorAll('.notes-filter-pill').length, inTree: tree.contains(t), atTop, atBottom, searching };
    })()`);
    check('the nine note tags sit three by three, and the delete zone stays in view however far the notes scroll, searching too', notesZone.cols === 3 && notesZone.pills === 9 && !notesZone.inTree && notesZone.atTop && notesZone.atBottom && notesZone.searching, JSON.stringify(notesZone));
    await b.evaluate(`NotesManager.saveNotes(window.__keptNotes || []); NotesManager.renderSidebar(); document.querySelector('[data-tab="main"]').click()`); await sleep(200);
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(250);

    console.log('\n-- Fighting styles, weapon ranges, features you took, the notes help');
    await openFixture(b, { charClass: 'Ranger', charLevel: '5', charSubclass: 'Hunter', dex: 16, feats: [{ name: 'Archery' }], optionalFeatures: ['Primal Awareness'], subclassChoices: { 'Ranger:Hunter:hunters-prey': 'Colossus Slayer' } });
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(250);
    const ranger = await b.evaluate(`(() => {
      const find = n => DndData.allItems.find(i => i.name === n); ['Longbow', 'Dagger'].forEach(n => Sheet.addItemToInventory({ ...find(n) }));
      Sheet.addAttackRow({ name: 'Longbow', ability: 'dex', prof: true, damageDice: '1d8', damageType: 'Piercing' });
      Sheet.addAttackRow({ name: 'Dagger', ability: 'dex', prof: true, damageDice: '1d4', damageType: 'Piercing' });
      Sheet.recalcAll();
      const row = n => [...document.querySelectorAll('#attacks-body tr')].find(tr => tr.querySelector('.atk-name').value === n);
      const names = [...document.querySelectorAll('#class-features-text .cf-name')].map(x => x.textContent);
      return {
        bow: row('Longbow').querySelector('.atk-bonus-btn').textContent, dagger: row('Dagger').querySelector('.atk-bonus-btn').textContent,
        bowRange: row('Longbow').querySelector('.atk-range')?.textContent, daggerRange: (row('Dagger').querySelector('.atk-range.is-thrown') || {}).textContent,
        card: [...document.querySelectorAll('.inv-card')].some(c => /Longbow/.test(c.textContent) && /Range 150\\/600 ft\\./.test(c.textContent)),
        style: names.find(n => /Fighting Style/.test(n)), primeval: names.includes('Primeval Awareness'), primal: names.includes('Primal Awareness'),
        prey: names.filter(n => /Slayer|Killer|Breaker/.test(n)).join(), deft: names.includes('Deft Explorer'),
        tab: [...document.querySelectorAll('#full-class-features .feature-entry-name')].map(x => x.textContent).filter(n => /Awareness|Deft Explorer|Favored Foe/.test(n)).join(),
        feats: document.getElementById('feats-container').textContent.trim(),
      };
    })()`);
    check('Archery adds +2 to a ranged weapon\'s attack (a thrown dagger isn\'t one), and weapons with a range show it', ranger.bow === '+8' && ranger.dagger === '+6' && ranger.bowRange === '150/600 ft' && ranger.daggerRange === '20/60 ft' && ranger.card, JSON.stringify(ranger));
    check('a Fighting Style shows as its class feature, named, and not as a feat', ranger.style === 'Fighting Style: Archery' && ranger.feats === '', JSON.stringify(ranger));
    check('class features show only what was taken: Primal Awareness in place of Primeval Awareness, the Hunter\'s Prey picked, no untaken options', ranger.primal && !ranger.primeval && ranger.prey === 'Colossus Slayer' && !ranger.deft && ranger.tab === 'Primal Awareness', JSON.stringify(ranger));
    await openFixture(b, { charClass: 'Fighter', charLevel: '3', charSubclass: 'Champion', str: 16, feats: [{ name: 'Defense' }, { name: 'Dueling' }] });
    const fighter = await b.evaluate(`(() => {
      const find = n => DndData.allItems.find(i => i.name === n); ['Chain Mail', 'Longsword', 'Greatsword'].forEach(n => Sheet.addItemToInventory({ ...find(n) }));
      const inv = CharStore.lv('inventory'); inv.find(i => i.name === 'Chain Mail').equipped = true; CharStore.sv('inventory', inv);
      Sheet.addAttackRow({ name: 'Longsword', ability: 'str', prof: true, damageDice: '1d8', damageType: 'Slashing' });
      Sheet.addAttackRow({ name: 'Greatsword', ability: 'str', prof: true, damageDice: '2d6', damageType: 'Slashing' });
      Sheet.recalcAll();
      return { ac: document.getElementById('armorClass').value, dmg: [...document.querySelectorAll('#attacks-body tr')].map(tr => tr.querySelector('.atk-dice-btn').dataset.expr).join(' | ') };
    })()`);
    check('Defense adds +1 AC in armor, and Dueling +2 damage to a one-handed melee weapon (not a two-handed one)', fighter.ac === '17' && fighter.dmg === '1d8+5 | 2d6+3', JSON.stringify(fighter));
    const helpPlace = await b.evaluate(`(() => { const w = document.querySelector('.notes-help-wrap'); return !!w && document.getElementById('notes-tag-bar').contains(w); })()`);
    check('the notes formatting help sits at the end of the tag row, not on a row of its own', helpPlace);
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(250);

    console.log('\n-- The header\'s fields and their dropdowns');
    await openFixture(b, { charClass: 'Fighter', charLevel: '3', charRace: 'Human', charSubrace: 'Standard', charBackground: 'Soldier — PHB', charAlignment: 'Lawful Good' });
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(250);
    const chipSizes = () => b.evaluate(`['charRace', 'charBackground', 'charAlignment'].map(id => Math.round(document.getElementById(id).closest('.info-field').getBoundingClientRect().width)).join('/')`);
    const chipsBefore = await chipSizes();
    await b.evaluate(`(() => { const i = document.getElementById('charRace'); i.focus(); i.value = 'Dwa'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(150);
    const chipsTyping = await chipSizes();
    const combo = await b.evaluate(`(() => { const pop = document.getElementById('combo-pop'); return pop && !pop.hidden ? { opts: [...pop.querySelectorAll('.combo-opt')].map(o => o.textContent), radius: getComputedStyle(pop).borderTopLeftRadius } : null; })()`);
    check('the race, background and alignment fields keep their size while you type in them', chipsBefore === chipsTyping, chipsBefore + ' → ' + chipsTyping);
    check('typing in one opens its own dropdown, narrowed to what\'s typed', !!combo && combo.opts.length > 0 && combo.opts.every(o => /dwa/i.test(o)) && combo.radius === '12px', JSON.stringify(combo));
    await b.evaluate(`[...document.querySelectorAll('#combo-pop .combo-opt')].find(o => o.textContent === 'Dwarf').click()`); await sleep(300);
    check('picking a choice fills the field and saves it', await b.evaluate(`document.getElementById('charRace').value === 'Dwarf' && CharStore.lv('charRace') === 'Dwarf' && !document.getElementById('combo-pop')`));
    await b.evaluate(`document.querySelectorAll('#subrace-modal, .choice-overlay').forEach(o => o.remove())`);
    await b.evaluate(`(() => { CharStore.sv('inventory', [{ itemId: 'pk1', name: 'Dagger', category: 'weapon', damage: '1d4 piercing', qty: 1 }, { itemId: 'pk2', name: 'Shortbow', category: 'weapon', damage: '1d6 piercing', qty: 1 }]); CharStore.sv('attacks', [{ name: 'Dagger', ability: 'dex', prof: true, damageDice: '1d4', damageType: 'Piercing' }, { name: 'Fire Bolt', ability: 'int', prof: true, damageDice: '1d10', damageType: 'Fire', isSpell: true }]); Sheet.buildAttacks(); Sheet.refreshAttackList(); document.getElementById('attacks-body').scrollIntoView({ block: 'center' }); })()`); await sleep(200);
    const tapName = async n => { const at = await b.evaluate(`(() => { const r = [...document.querySelectorAll('#attacks-body .atk-name')].find(i => i.value === '${n}').getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; })()`); for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 }); await sleep(150); };
    await tapName('Dagger');
    const weaponList = await b.evaluate(`({ pickOnly: document.activeElement.readOnly && document.activeElement.hasAttribute('data-combo-pick'), opts: [...document.querySelectorAll('#combo-pop .combo-opt-text')].map(o => o.textContent).join('|') })`);
    await b.send('Input.insertText', { text: 'zz' }); await sleep(30);
    const untyped = await b.evaluate(`[...document.querySelectorAll('#attacks-body .atk-name')].some(i => i.value === 'Dagger')`);
    await b.evaluate(`[...document.querySelectorAll('#combo-pop .combo-opt')].find(o => o.textContent.startsWith('Shortbow')).click()`); await sleep(150);
    const weaponSwapped = await b.evaluate(`[...document.querySelectorAll('#attacks-body .atk-name')].map(i => i.value).join(',')`);
    check('an attack\'s weapon is picked, not typed: a tap opens its list (another weapon, a typed name, or taking it off)', weaponList.pickOnly && untyped && /Shortbow/.test(weaponList.opts) && /✎ Type a name/.test(weaponList.opts) && /✕ Delete this entry/.test(weaponList.opts) && weaponSwapped === 'Shortbow,Fire Bolt', JSON.stringify(weaponList) + ' ' + weaponSwapped);
    await tapName('Fire Bolt');
    const spellList = await b.evaluate(`[...document.querySelectorAll('#combo-pop .combo-opt')].map(o => o.textContent).join('|')`);
    await b.evaluate(`document.querySelector('#combo-pop .combo-opt').click()`); await sleep(150);
    check('a spell\'s row offers only to take it off', spellList === '✕ Delete this entry' && (await b.evaluate(`CharStore.lv('attacks').map(a => a.name).join(',')`)) === 'Shortbow', spellList);
    const subFont = await b.evaluate(`parseFloat(getComputedStyle([...document.querySelectorAll('#attacks-body .atk-sub')][0]).fontSize)`);
    check('the line under a weapon\'s name is big enough to read', subFont >= 11, String(subFont));
    await b.evaluate(`document.querySelectorAll('#subrace-modal, .choice-overlay').forEach(o => o.remove())`);
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(250);

    console.log('\n-- Resistances from the race');
    await openFixture(b, { charRace: 'Tiefling', charSubrace: 'Asmodeus', resistances: [] });
    await dismissPrompts(b);
    const defs = () => b.evaluate(`JSON.stringify({ r: CharStore.lv('resistances', []), i: CharStore.lv('immunities', []) })`);
    check('a Tiefling resists fire on its own', (await defs()) === '{"r":["fire"],"i":[]}', await defs());
    check('and the Resistances button shows it', await b.evaluate(`(() => { const btn = document.getElementById('btn-edit-resistances'); return btn.querySelectorAll('.resist-btn-mark[data-cat="r"]').length === 1 && /fire, from your race/.test(btn.title); })()`), await b.evaluate(`document.getElementById('btn-edit-resistances').title`));
    await b.evaluate(`Sheet._setResistState('fire', ''); Sheet.applyRaceSelection('Tiefling')`);
    check('taken off by hand, it stays off', (await defs()) === '{"r":[],"i":[]}', await defs());
    await b.evaluate(`Sheet._setResistState('fire', 'res'); Sheet.sv('resistances', [...CharStore.lv('resistances'), 'acid'])`);
    await b.evaluate(`(() => { const i = document.getElementById('charRace'); CharStore.sv('charSubrace', 'Hill'); i.value = 'Dwarf'; i.dispatchEvent(new Event('change')); })()`); await sleep(100);
    await dismissPrompts(b);
    check('another race takes off what the last one gave, and keeps the rest', (await defs()) === '{"r":["acid","poison"],"i":[]}', await defs());
    await b.evaluate(`(() => { CharStore.sv('charSubrace', ''); const i = document.getElementById('charRace'); i.value = 'Yuan-ti Pureblood'; i.dispatchEvent(new Event('change')); })()`); await sleep(100);
    await dismissPrompts(b);
    check('a race immune to a damage type gets the immunity', (await defs()) === '{"r":["acid"],"i":["poison"]}', await defs());
    await b.evaluate(`(() => { CharStore.sv('charSubrace', 'Standard'); const i = document.getElementById('charRace'); i.value = 'Dragonborn'; i.dispatchEvent(new Event('change')); })()`); await sleep(100);
    await dismissPrompts(b);
    const ancestry = await b.evaluate(`document.getElementById('race-resist-pick')?.textContent`);
    check('a Dragonborn is asked for its ancestry on the sheet', /Ancestry\s*Choose/.test(ancestry || '') && (await defs()) === '{"r":["acid"],"i":[]}', String(ancestry));
    await b.evaluate(`document.getElementById('race-resist-pick').click()`); await sleep(100);
    const dragons = await b.evaluate(`[...document.querySelectorAll('.choice-overlay .cp-option')].map(o => o.textContent.trim()).join('|')`);
    await b.evaluate(`[...document.querySelectorAll('.choice-overlay .cp-option')].find(o => /^Red dragon/.test(o.textContent.trim())).click(); document.querySelector('.choice-overlay .cp-done').click()`); await sleep(100);
    check('the dragons are offered with their damage, and a red dragon gives fire', /Black dragon · Acid/.test(dragons) && /White dragon · Cold/.test(dragons) && (await defs()) === '{"r":["acid","fire"],"i":[]}' && (await b.evaluate(`CharStore.lv('draconicAncestry')`)) === 'Red', dragons.slice(0, 120) + ' ' + (await defs()));
    await b.evaluate(`(() => { CharStore.sv('charSubrace', 'Draconblood'); Sheet.applyRaceSelection('Dragonborn', 'Draconblood'); })()`); await sleep(60);
    check('a lineage that replaces the resistance (Draconblood) has none', (await defs()) === '{"r":["acid"],"i":[]}' && !(await b.evaluate(`!!document.getElementById('race-resist-pick')`)), await defs());
    check('a chromatic dragonborn resists its colour\'s damage', await b.evaluate(`getRaceDefenses(getRaceInfo('Dragonborn (Chromatic)'), getRaceInfo('Dragonborn (Chromatic)').subraces.find(s => /Green/.test(s.name))).resist.join() === 'poison'`));

    console.log('\n-- An eladrin\'s season');
    const seasonsIn = s => ['Autumn', 'Winter', 'Spring', 'Summer'].filter(x => new RegExp(x).test(s || '')).join();
    const seasonChip = () => b.evaluate(`(() => { const c = document.getElementById('race-season-pick'); return c ? c.textContent + (c.classList.contains('is-needed') ? ' (needed)' : '') : ''; })()`);
    const feyTip = async () => seasonsIn(await b.evaluate(`Sheet._getResourceTooltip('Fey Step')`));
    await openFixture(b, { charRace: 'Eladrin', charSubrace: '', charClass: 'Bard', charLevel: '3' });
    await dismissPrompts(b);
    const noSeason = `${await seasonChip()} | ${await feyTip()}`;
    check('an eladrin with no season is asked for one, and Fey Step lists all four', noSeason === 'SeasonChoose (needed) | Autumn,Winter,Spring,Summer', noSeason);
    await b.evaluate(`document.getElementById('race-season-pick').click()`); await sleep(150);
    const seasonOpts = await b.evaluate(`[...document.querySelectorAll('.choice-overlay .cp-option')].map(o => o.dataset.value).join()`);
    await b.evaluate(`document.querySelector('.choice-overlay .cp-option[data-value="Winter"]').click(); document.querySelector('.choice-overlay .cp-done').click()`); await sleep(150);
    const winter = await b.evaluate(`(() => {
      const card = [...document.querySelectorAll('#race-traits-text .trait-card')].find(x => x.querySelector('.trait-name').textContent === 'Fey Step');
      return [CharStore.lv('eladrinSeason'), card?.textContent || '', document.getElementById('full-race-traits').textContent];
    })()`);
    const winterShown = `${seasonOpts} | ${winter[0]} | ${await seasonChip()} | ${seasonsIn(winter[1])} ${/Winter: When you use your Fey Step/.test(winter[1])} | ${seasonsIn(winter[2])} | ${await feyTip()}`;
    check('Winter chosen: Fey Step shows only Winter, on its card, in the Features tab and in its tooltip', winterShown === 'Autumn,Winter,Spring,Summer | Winter | SeasonWinter | Winter true | Winter | Winter', winterShown);
    await b.evaluate(`Sheet._openRestModal('long')`); await sleep(150);
    const restSeasons = await b.evaluate(`[...document.getElementById('rest-season')?.options || []].map(o => o.value + (o.selected ? '*' : '')).join()`);
    await b.evaluate(`(() => { document.getElementById('rest-season').value = 'Summer'; document.getElementById('rest-modal-confirm').click(); })()`); await sleep(200);
    const summer = `${restSeasons} | ${await b.evaluate(`CharStore.lv('eladrinSeason')`)} | ${await seasonChip()} | ${await feyTip()}`;
    check('a long rest offers to change the season, and Fey Step follows', summer === 'Autumn,Winter*,Spring,Summer | Summer | SeasonSummer | Summer', summer);
    await openFixture(b, { charRace: 'Elf', charSubrace: 'Eladrin (MTF)', charClass: 'Bard', charLevel: '3', eladrinSeason: 'Spring' });
    await dismissPrompts(b);
    const tomeOfFoes = `${await seasonChip()} | ${await feyTip()}`;
    await openFixture(b, { charRace: 'Elf', charSubrace: 'Eladrin', charClass: 'Bard', charLevel: '3', eladrinSeason: 'Spring' });
    await dismissPrompts(b);
    const dmgEladrin = await seasonChip();
    await b.evaluate(`Sheet._openRestModal('long')`); await sleep(150);
    const dmgRest = await b.evaluate(`!!document.getElementById('rest-season-section')`);
    await b.evaluate(`document.getElementById('rest-modal-cancel').click()`); await sleep(80);
    check('the Tome of Foes eladrin has seasons too; the DMG\'s has none, on the sheet or at a long rest', tomeOfFoes === 'SeasonSpring | Spring' && !dmgEladrin && !dmgRest, `${tomeOfFoes} | ${dmgEladrin} | ${dmgRest}`);

    console.log('\n-- Adding a spell to the attacks');
    await openFixture(b, { charClass: 'Wizard', charLevel: '3', int: 16, charSpells: [{ name: 'Fire Bolt', level: 0, prepared: true }, { name: 'Shield', level: 1, prepared: true }] });
    await dismissPrompts(b);
    await b.evaluate(`document.getElementById('btn-add-spell-attack').click()`); await sleep(200);
    const spellPicker = await b.evaluate(`(() => {
      const m = document.querySelector('#spell-atk-picker .rest-modal'), row = document.querySelector('#spell-atk-picker .add-spell-item');
      const solid = el => { const s = getComputedStyle(el); return s.backgroundImage !== 'none' || !/rgba\\(0, 0, 0, 0\\)|transparent/.test(s.backgroundColor); };
      return [document.getElementById('spell-atk-picker').className, solid(m), solid(row), solid(document.getElementById('spell-atk-search')), [...document.querySelectorAll('#spell-atk-picker .add-spell-item')].map(r => r.textContent.replace(/\\s+/g, ' ').trim()).join(' | ')].join(' / ');
    })()`);
    await b.evaluate(`[...document.querySelectorAll('#spell-atk-picker .add-spell-item')].find(r => /Fire Bolt/.test(r.textContent)).click()`); await sleep(150);
    const spellAdded = await b.evaluate(`!document.getElementById('spell-atk-picker') && [...document.querySelectorAll('#attacks-body .atk-name')].some(i => i.value === 'Fire Bolt')`);
    check('Add Spell is a dialog like the others: solid, its spells with their dice; one picked joins the attacks', spellPicker === 'rest-modal-backdrop / true / true / true / Fire Bolt Cantrip · Evocation 1d10 | Shield Level 1 · Abjuration —' && spellAdded, spellPicker);

    console.log('\n-- Weapon types, proficiency and firearms');
    // A new attack row with this weapon picked, as the player would; its index.
    const pickWeapon = name => b.evaluate(`(() => {
      Sheet.addAttackRow();
      const rows = document.querySelectorAll('#attacks-body tr'), tr = rows[rows.length - 1];
      const i = tr.querySelector('.atk-name'); i.value = ${JSON.stringify(name)}; i.dispatchEvent(new Event('change'));
      return rows.length - 1;
    })()`);
    const gunRowDo = (i, what) => b.evaluate(`(() => { const tr = document.querySelectorAll('#attacks-body tr')[${i}]; return ${what}; })()`);
    const profOf = i => gunRowDo(i, `tr.querySelector('.atk-prof-cb').dataset.state`);
    const subOf = i => gunRowDo(i, `tr.querySelector('.atk-sub')?.textContent || ''`);
    const gunLabels = await b.evaluate(`['Revolver', 'Automatic Rifle', 'Pistol'].map(n => DndData.allItems.find(i => i.name === n && !i._isMagic)).map(i => i._propStr)`);
    check('firearms read Ammunition (Firearm), Reload with its shots, and Burst Fire', gunLabels[0] === 'Ammunition (Firearm), Reload (6 shots)' && /Burst Fire.*Reload \(30 shots\)/.test(gunLabels[1]) && gunLabels[2] === 'Ammunition (Firearm), Loading', JSON.stringify(gunLabels));
    await openFixture(b, { charClass: 'Wizard', charLevel: '3', int: 16, dex: 14, inventory: [] });
    await dismissPrompts(b);
    const wizardProf = [];
    for (const n of ['Dagger', 'Longsword', 'Quarterstaff', 'Unarmed Strike']) wizardProf.push(await profOf(await pickWeapon(n)));
    check('picking a weapon marks proficiency: a wizard\'s dagger, longsword, quarterstaff, unarmed strike', wizardProf.join() === '1,0,1,1', wizardProf.join());
    await openFixture(b, { charClass: 'Fighter', charLevel: '3', dex: 16, inventory: [] });
    await dismissPrompts(b);
    await b.evaluate(`['Revolver', 'Automatic Rifle', 'Longbow'].forEach(n => Sheet.addItemToInventory(DndData.allItems.find(i => i.name === n && !i._isMagic)))`); await sleep(100);
    await b.evaluate(`(() => { const inv = CharStore.lv('inventory'); inv.forEach(i => { i.equipped = true; }); CharStore.sv('inventory', inv); Sheet.renderInventory(); })()`); await sleep(100);
    const firstRevolver = await pickWeapon('Revolver'), longbowRow = await pickWeapon('Longbow');
    check('a fighter is proficient with a longbow, not a revolver: martial weapons don\'t cover firearms', `${await profOf(longbowRow)},${await profOf(firstRevolver)}` === '1,0');
    await b.evaluate(`document.querySelector('.prof-add[data-group="weapons"]').click()`); await sleep(200);
    const gunGroup = await b.evaluate(`[...document.querySelectorAll('.choice-overlay .cp-option')].filter(o => /^(Firearms|Revolver|Longsword)$/.test(o.dataset.value)).map(o => o.dataset.value + (o.getAttribute('aria-disabled') === 'true' ? ' (closed)' : '')).join(', ')`);
    await b.evaluate(`document.querySelector('.choice-overlay .cp-option[data-value="Firearms"]').click(); document.querySelector('.choice-overlay .cp-done').click()`); await sleep(200);
    const revolverRow = await pickWeapon('Revolver');
    check('the weapon proficiency picker offers Firearms; taken, a revolver is proficient', /^Firearms, .*Revolver.*Longsword \(closed\)$/.test(gunGroup) && (await profOf(revolverRow)) === '1', `${gunGroup} | ${await profOf(revolverRow)}`);
    const fullShots = await subOf(revolverRow);
    await gunRowDo(revolverRow, `tr.querySelector('.atk-bonus-btn').click()`); await sleep(150);
    const oneFired = await subOf(revolverRow);
    for (let k = 0; k < 5; k++) { await gunRowDo(revolverRow, `tr.querySelector('.atk-bonus-btn').click()`); await sleep(60); }
    const noShots = await subOf(revolverRow);
    await gunRowDo(revolverRow, `tr.querySelector('.atk-bonus-btn').click()`); await sleep(100);
    const reloadToast = await b.evaluate(`document.querySelector('.roll-toast')?.textContent || ''`);
    await gunRowDo(revolverRow, `tr.querySelector('.atk-shots').click()`); await sleep(100);
    const reloadedShots = await subOf(revolverRow);
    check('a Reload weapon counts its shots: each attack fires one; out of them, it asks for a reload; a click reloads', /40\/120 ft.*6\/6 shots/.test(fullShots) && /5\/6 shots/.test(oneFired) && /0\/6 shots/.test(noShots) && /out of shots/i.test(reloadToast) && /6\/6 shots/.test(reloadedShots), [fullShots, oneFired, noShots, reloadToast.slice(0, 40), reloadedShots].join(' / '));
    const rifleRow = await pickWeapon('Automatic Rifle');
    await gunRowDo(rifleRow, `tr.querySelector('.atk-burst').click()`); await sleep(100);
    check('Burst Fire spends ten shots', /20\/30 shots.*Burst/.test(await subOf(rifleRow)), await subOf(rifleRow));
    await openFixture(b, { charClass: 'Fighter', charLevel: '3', dex: 16, inventory: [], customItems: [] });
    await dismissPrompts(b);
    const makeWeapon = (name, base) => b.evaluate(`(() => {
      Sheet.openCustomItemModal();
      const f = document.getElementById('custom-item-form');
      f.name.value = ${JSON.stringify(name)}; f.category.value = 'weapon'; f.category.dispatchEvent(new Event('change', { bubbles: true }));
      f.baseWeapon.value = ${JSON.stringify(base)}; f.baseWeapon.dispatchEvent(new Event('change', { bubbles: true }));
      const out = [Sheet._damagePartText(Sheet._readCiDamageRows()[0] || {}), Sheet._ciPropChipValues().join(', '), f.weight.value, f.reload.value, document.getElementById('ci-base-note').textContent].join(' | ');
      Sheet.saveCustomItem({ addToSheet: true });
      return out;
    })()`);
    const sting = await makeWeapon('Sting', 'Rapier');
    check('a weapon type fills what\'s empty and says who\'s proficient: a Rapier', sting === '1d8 piercing | Finesse | 2 |  | A martial melee weapon. You\'re proficient with it.', sting);
    const dragon = await makeWeapon('Dragon Pistol', 'Revolver');
    check('and a Revolver: firearm ammunition, Reload with its 6 shots, firearm proficiency', dragon === '2d8 piercing | Ammunition (Firearm), Reload | 3 | 6 | A firearm: it takes proficiency with firearms. You aren\'t proficient with it.', dragon);
    await b.evaluate(`(() => {
      Sheet.openCustomItemModal();
      const f = document.getElementById('custom-item-form');
      f.name.value = 'Silver Bullet'; f.category.value = 'ammo'; f.category.dispatchEvent(new Event('change', { bubbles: true })); f.ammoFor.value = 'firearm'; f.qty.value = 6;
      Sheet.saveCustomItem({ addToSheet: true });
    })()`); await sleep(150);
    const stingRow = await pickWeapon('Sting'), dragonRow = await pickWeapon('Dragon Pistol');
    const madeGuns = [await profOf(stingRow), await profOf(dragonRow), await gunRowDo(dragonRow, `Sheet._ammoFor(tr).map(a => a.name).join()`), (await subOf(dragonRow)).replace(/\s+/g, ' '),
      await b.evaluate(`CharStore.lv('inventory').find(i => i.name === 'Dragon Pistol').properties`)].join(' | ');
    check('the made weapons in the attack table: Sting proficient; the gun not, with its shots and the firearm ammunition', madeGuns === '1 | 0 | Silver Bullet | 40/120 ft6/6 shots | Ammunition (Firearm), Reload (6 shots)', madeGuns);

    console.log('\n-- The attack ability menu');
    await openFixture(b, { charClass: 'Rogue', charLevel: '5', dex: 16, str: 8, attacks: [{ name: 'Rapier', ability: 'dex', prof: true, damageDice: '1d8', damageType: 'Piercing' }] });
    await dismissPrompts(b);
    const abilityAt = await b.evaluate(`(() => { const s = document.querySelector('#attacks-body .atk-ability'); s.scrollIntoView({ block: 'center' }); const r = s.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, x: abilityAt.x, y: abilityAt.y, button: 'left', clickCount: 1 });
    await sleep(150);
    const abilityList = await b.evaluate(`[...document.querySelectorAll('#combo-pop .combo-opt')].map(o => o.querySelector('.combo-opt-text').textContent + ' ' + (o.querySelector('.combo-opt-note')?.textContent || '') + (o.classList.contains('is-current') ? '*' : '')).join('|')`);
    check('a click opens the themed list: each ability by name, its modifier, the current one lit', abilityList === 'Strength −1|Dexterity +3*|Constitution +2|Intelligence +1|Wisdom +1|Charisma +3', abilityList);
    await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 }); await sleep(30);
    await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); await sleep(100);
    check('the keys move through it, and Enter takes one and saves it', (await b.evaluate(`document.querySelector('#attacks-body .atk-ability').value + ':' + CharStore.lv('attacks')[0].ability + ':' + !document.getElementById('combo-pop')`)) === 'str:str:true', await b.evaluate(`document.querySelector('#attacks-body .atk-ability').value + ':' + CharStore.lv('attacks')[0].ability`));

    console.log('\n-- The custom item builder');
    await b.evaluate(`Sheet.openCustomItemsManager(); document.getElementById('ci-mgr-create').click()`); await sleep(150);
    check('Basics, Bonuses, Spells & Charges, and Curse', (await b.evaluate(`[...document.querySelectorAll('#ci-tabs .ci-tab')].map(t => t.dataset.tab).join()`)) === 'basics,bonuses,powers,curse');
    await b.evaluate(`(() => { const f = document.getElementById('custom-item-form'); f.name.value = ''; document.querySelector('.ci-tab[data-tab="bonuses"]').click(); document.getElementById('custom-item-submit').click(); })()`); await sleep(60);
    check('saving without a name goes back to the name, and says so', await b.evaluate(`document.querySelector('.ci-tab.active').dataset.tab === 'basics' && document.querySelector('#custom-item-form [name=name]').classList.contains('is-invalid') && /name/.test(document.getElementById('custom-item-status').textContent) && !document.getElementById('custom-item-modal').hidden`));
    const rangeShown = () => b.evaluate(`!document.querySelector('#custom-item-form .ci-range-row').hidden`);
    await b.evaluate(`(() => { const f = document.getElementById('custom-item-form'); f.name.value = 'Storm Spear'; f.category.value = 'weapon'; f.category.dispatchEvent(new Event('change')); const r = document.querySelector('#ci-damage-rows .ci-damage-row'); r.querySelector('.ci-die[data-sides="6"]').click(); const t = r.querySelector('.ci-damage-type'); t.value = 'piercing'; t.dispatchEvent(new Event('change')); })()`);
    const rangeBefore = await rangeShown();
    await b.evaluate(`(() => { const s = document.getElementById('ci-prop-select'); s.value = 'Thrown'; s.dispatchEvent(new Event('change')); s.value = 'Versatile'; s.dispatchEvent(new Event('change')); })()`); await sleep(30);
    check('the range fields come with a range property, the two-handed damage with Versatile, and an added property is greyed', !rangeBefore && (await rangeShown()) && await b.evaluate(`!document.querySelector('#custom-item-form .ci-versatile-only').hidden && document.querySelector('#ci-prop-select option[value="Thrown"]').disabled`));
    await b.evaluate(`(() => { const f = document.getElementById('custom-item-form'); document.querySelector('#ci-versatile-dice .ci-die[data-sides="8"]').click(); f.rangeNormal.value = 20; f.rangeLong.value = 60; f.fx_ac.value = 1; f.charges.value = 3; f.dispatchEvent(new Event('input')); document.getElementById('ci-add-spell').click(); })()`); await sleep(30);
    check('each tab counts what it holds, and a charge cost column shows with charges', (await b.evaluate(`[...document.querySelectorAll('#ci-tabs .ci-tab-count')].map(c => c.hidden ? '-' : c.textContent).join()`)) === '1,1,-' && await b.evaluate(`!document.getElementById('custom-item-form').classList.contains('ci-no-charges')`), await b.evaluate(`[...document.querySelectorAll('#ci-tabs .ci-tab-count')].map(c => c.hidden ? '-' : c.textContent).join()`));
    check('a spell is picked from the themed list', await b.evaluate(`document.querySelector('#ci-spell-rows .ci-spell-name').dataset.combo === 'ci-spell-list' && document.getElementById('ci-spell-list').options.length > 300`));
    await b.evaluate(`document.querySelector('#ci-spell-rows .ci-dyn-del').click(); document.getElementById('custom-item-save-add').click()`); await sleep(150);
    const spear = await b.evaluate(`(() => { const i = CharStore.lv('inventory').find(x => x.name === 'Storm Spear'); return i ? [i.properties, i.rangeNormal, i.rangeLong].join(' | ') : 'missing'; })()`);
    check('Save & Add puts a copy in the inventory, its two-handed damage with it', spear === 'Thrown, Versatile (1d8) | 20 | 60' && (await b.evaluate(`Sheet._versatileDice('Storm Spear')`)) === '1d8', spear);
    await b.evaluate(`(() => { Sheet.openCustomItemModal(); const f = document.getElementById('custom-item-form'); f.name.value = 'Tower Shield'; f.category.value = 'armor'; f.category.dispatchEvent(new Event('change')); f.armorType.value = 'S'; f.armorType.dispatchEvent(new Event('change')); f.baseArmorAC.value = 3; f.description.value = 'Heavy and tall.'; document.getElementById('custom-item-save-add').click(); })()`); await sleep(150);
    check('a shield is a shield: its kind is kept, and it reads as an AC bonus', await b.evaluate(`(() => { const i = CharStore.lv('inventory').find(x => x.name === 'Tower Shield'); return i.typeCode === 'S' && i.ac === 3 && Sheet._isShield(i); })()`));
    const shieldDef = await b.evaluate(`CharStore.lv('customItems').find(d => d.name === 'Tower Shield').id`);
    await b.evaluate(`Sheet.editCustomLibraryItem('${shieldDef}')`); await sleep(60);
    check('editing an item brings back its description, kind and AC', (await b.evaluate(`(() => { const f = document.getElementById('custom-item-form'); return [f.description.value, f.armorType.value, f.baseArmorAC.value, document.querySelector('.ci-armor-ac-label').textContent, document.getElementById('custom-item-save-add').hidden].join('|'); })()`)) === 'Heavy and tall.|S|3|AC bonus|true', await b.evaluate(`(() => { const f = document.getElementById('custom-item-form'); return [f.description.value, f.armorType.value, f.baseArmorAC.value].join('|'); })()`));
    await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await sleep(60);
    check('Escape closes it', await b.evaluate(`document.getElementById('custom-item-modal').hidden`));
    check('the library names kinds as the builder does', /(^|\|)Shield\b/.test(await b.evaluate(`[...document.querySelectorAll('#ci-manager-list .ci-mgr-meta')].map(m => m.textContent).join('|')`)), await b.evaluate(`[...document.querySelectorAll('#ci-manager-list .ci-mgr-meta')].map(m => m.textContent).join('|')`));
    await b.evaluate(`Sheet._closeCustomItemsManager()`);

    console.log('\n-- Milestones, and multiclassing in the level-up');
    await openFixture(b, { charClass: 'Fighter', charLevel: '4', charSubclass: 'Champion', charXP: 2700, hpMethod: 'fixed', hpMax: 36, hpCurrent: 36 });
    await dismissPrompts(b);
    await b.evaluate(`scrollTo(0, 0); document.getElementById('btn-level-up').click()`); await sleep(500);
    const milestone = await b.evaluate(`[document.getElementById('levelup-total-level').textContent, LevelUp._startLevel + '->' + LevelUp._newLevel, !!document.getElementById('lu-level-section-5')].join(' | ')`);
    check('the Level Up button puts the next level in, without XP (on a character opened after another, too)', milestone === 'Character level 4→5 | 4->5 | true', milestone);
    await b.evaluate(`document.getElementById('levelup-confirm').click()`); await sleep(1200);
    const reached = await b.evaluate(`[CharStore.lv('charLevel'), CharStore.lv('charXP')].join()`);
    check('confirmed, XP comes up to the new level', reached === '5,6500', reached);

    const wizard4 = { charClass: 'Wizard', charLevel: '4', charSubclass: 'School of Evocation', charXP: 2700, int: 16, hpMethod: 'fixed', hpMax: 22, hpCurrent: 22, spellcastingAbility: 'int', charSpells: [{ name: 'Magic Missile', level: 1, prepared: true }, { name: 'Shield', level: 1, prepared: true }] };
    const addArtificer = async () => {
      await b.evaluate(`document.getElementById('lu-tab-add').click()`); await sleep(300);
      await b.evaluate(`[...document.querySelectorAll('#mc-picker-backdrop .mc-class-card')].find(c => /Artificer/.test(c.textContent)).click()`); await sleep(500);
    };
    const luState = () => b.evaluate(`[document.getElementById('levelup-total-level').textContent, LevelUp._getActiveClass(), document.querySelector('.lu-tab-active')?.dataset.luTab, ...Object.entries(LevelUp._statsByClass).map(([k, v]) => k + ' ' + v.startLevel + '->' + v.newLevel)].join(' | ')`);
    await openFixture(b, wizard4);
    await dismissPrompts(b);
    await b.evaluate(`document.getElementById('btn-level-up').click()`); await sleep(500);
    await addArtificer();
    const moved = await luState();
    check('adding a class takes the level the button put in: one level, in the new class', moved === 'Character level 4→5 | Artificer | Artificer | Wizard 4->4', moved);
    await b.evaluate(`document.getElementById('levelup-cancel').click()`); await sleep(400);
    const afterCancel = await b.evaluate(`JSON.stringify(CharStore.lv('multiclasses', []))`);
    check('Cancel takes the class added in the window off again', afterCancel === '[]', afterCancel);

    // One level at a time: the window gains one level, with no − or + to take more or take it back.
    await b.evaluate(`document.getElementById('btn-level-up').click()`); await sleep(500);
    const oneLevel = await b.evaluate(`[document.getElementById('levelup-total-level').textContent, LevelUp._startLevel + '->' + LevelUp._newLevel, !!document.querySelector('#lu-lvl-inc, #lu-lvl-dec, .lu-level-btn'), document.querySelector('.lu-level-picker .lu-section-title').textContent.trim(), document.getElementById('lu-level-val').textContent].join(' | ')`);
    check('one level at a time: the Wizard gains one level, with no − or + to change it', oneLevel === 'Character level 4→5 | 4->5 | false | Wizard Level | 5', oneLevel);
    await b.evaluate(`document.getElementById('levelup-confirm').click()`); await sleep(600);
    const sentBack = await b.evaluate(`[document.getElementById('lu-need')?.textContent, CharStore.lv('charLevel')].join(' | ')`);
    check('a choice missing is named, and nothing is applied', sentBack === 'Please choose 2 new spellbook spells at level 5. | 4', sentBack);
    const pickTwo = lvl => b.evaluate(`(() => { for (let k = 0; k < 2; k++) document.querySelector('#lu-spellbook-list-${lvl} .wiz-spell-row:not(.disabled):not(.selected) input')?.click(); return LevelUp._pending[${lvl}].newSpells.join(); })()`);
    await pickTwo(5); await sleep(100);
    await b.evaluate(`document.getElementById('levelup-confirm').click()`); await sleep(1500);
    // The next level goes to a new class.
    await b.evaluate(`document.getElementById('btn-level-up').click()`); await sleep(500);
    await addArtificer();
    const twoClasses = await luState();
    check('the next level-up can go to a new class instead, and the title counts the level before right', twoClasses === 'Character level 5→6 | Artificer | Artificer | Wizard 5->5', twoClasses);
    await b.evaluate(`document.querySelector('.lu-tab[data-lu-tab="Wizard"]').click()`); await sleep(400);
    const onWizard = await b.evaluate(`[LevelUp._getActiveClass(), LevelUp._startLevel + '->' + LevelUp._newLevel, document.getElementById('lu-level-note').textContent].join(' | ')`);
    await b.evaluate(`document.querySelector('.lu-tab[data-lu-tab="Artificer"]').click()`); await sleep(400);
    check('the tabs switch both ways, and the Wizard says the level went to the Artificer', onWizard === 'Wizard | 5->5 | One level at a time: this one goes to Artificer. Remove Artificer to give it to this class.' && (await b.evaluate(`LevelUp._getActiveClass()`)) === 'Artificer', onWizard);
    // A class taken as a multiclass learns its 1st-level cantrips like any new caster: the Artificer's two.
    const artNeeds = await b.evaluate(`LevelUp._missingChoice()?.msg || ''`);
    check('a new Artificer asks for its two cantrips first', /2 new cantrips at level 1/.test(artNeeds), artNeeds);
    await b.evaluate(`(() => { for (let k = 0; k < 2; k++) document.querySelector('#lu-cantrip-list-1 .wiz-spell-row:not(.disabled):not(.selected) input')?.click(); })()`); await sleep(100);
    await b.evaluate(`document.getElementById('levelup-confirm').click()`); await sleep(1500);
    const done = await b.evaluate(`[CharStore.lv('charLevel'), CharStore.lv('multiclasses', []).map(m => m.className + m.level).join(), Multiclass.getTotalLevel(), CharStore.lv('charXP'), new Set(CharStore.lv('charSpells').map(s => s.name)).size].join(' | ')`);
    check('then it all goes through, a level at a time: Wizard 5, Artificer 1, level 6, its XP, two new spells and two cantrips', done === '5 | Artificer1 | 6 | 14000 | 6', done);
    await dismissPrompts(b);

    {
      const ev = x => b.evaluate(x);
      const picker = () => ev(`(() => {
        const add = document.getElementById('lu-tab-add');
        return { lvl: document.getElementById('lu-level-val').textContent, add: add?.disabled, addTip: add?.title || '',
          note: document.getElementById('lu-level-note').textContent, title: document.getElementById('levelup-total-level').textContent.replace(/\\s+/g, ''),
          tab: LevelUp._getActiveClass(), steppers: !!document.querySelector('#lu-lvl-inc, #lu-lvl-dec'),
          x: [...document.querySelectorAll('#levelup-tabs .lu-tab-remove')].map(e => e.dataset.luRemove).join() };
      })()`);
      const isOpen = () => ev(`document.getElementById('levelup-backdrop').style.display === 'flex'`);

      console.log('\n-- One level at a time');
      await openFixture(b, { charClass: 'Fighter', charLevel: '4', charSubclass: 'Champion', hpMethod: 'fixed', hpMax: 36, hpCurrent: 36, charXP: 2700 });
      await ev(`document.getElementById('btn-level-up').click()`); await sleep(600);
      let p = await picker();
      check('the Level Up button puts one level in, with no − or + beside it', p.lvl === '5' && !p.steppers && p.title === 'Characterlevel4→5' && /^Current: 4$/.test(p.note), JSON.stringify(p));
      check('a class can still be added: it takes that level', p.add === false, JSON.stringify(p));
      check('the level-up has nothing left to step levels with, or take them back', await ev(`['_incLevel', '_decLevel', '_takeBackLevels', '_renderLevelDownSection'].every(k => typeof LevelUp[k] === 'undefined')`));
      await ev(`document.getElementById('levelup-cancel').click()`); await sleep(300);

      // A multiclass: the level goes to the class whose tab is picked; only a class added now has a ×.
      await openFixture(b, { charClass: 'Fighter', charLevel: '4', charSubclass: 'Champion', multiclasses: [{ className: 'Rogue', level: 2 }], str: 14, dex: 14, int: 14, hpMethod: 'fixed', hpMax: 50, hpCurrent: 50, charXP: 14000 });
      await ev(`LevelUp.open()`); await sleep(600);
      p = await picker();
      check('a multiclass opens with the level in the main class, and no × on a class the character has', p.tab === 'Fighter' && p.lvl === '5' && p.x === '' && p.title === 'Characterlevel6→7', JSON.stringify(p));
      await ev(`document.querySelector('[data-lu-tab="Rogue"]').click()`); await sleep(500);
      p = await picker();
      const fighterThen = await ev(`LevelUp._statsByClass.Fighter.startLevel + '->' + LevelUp._statsByClass.Fighter.newLevel`);
      check('picking the Rogue tab moves the level there', p.tab === 'Rogue' && p.lvl === '3' && fighterThen === '4->4' && p.title === 'Characterlevel6→7', `${JSON.stringify(p)} Fighter ${fighterThen}`);
      await ev(`document.querySelector('[data-lu-tab="Fighter"]').click()`); await sleep(500);
      p = await picker();
      const rogueThen = await ev(`LevelUp._statsByClass.Rogue.startLevel + '->' + LevelUp._statsByClass.Rogue.newLevel`);
      check('and picking the Fighter moves it back', p.tab === 'Fighter' && p.lvl === '5' && rogueThen === '2->2', `${JSON.stringify(p)} Rogue ${rogueThen}`);
      // A class added in the window takes the level, has a ×, and leaves no class to add on top.
      await ev(`document.getElementById('lu-tab-add').click()`); await sleep(300);
      await ev(`[...document.querySelectorAll('#mc-picker-backdrop .mc-class-card')].find(c => /Artificer/.test(c.textContent)).click()`); await sleep(500);
      p = await picker();
      check('a class added takes the level, and is the only one with a ×', p.tab === 'Artificer' && p.lvl === '1' && p.x === 'Artificer' && p.add === true && /remove Artificer first/.test(p.addTip), JSON.stringify(p));
      await ev(`document.querySelector('[data-lu-tab="Rogue"]').click()`); await sleep(500);
      p = await picker();
      check('with the level in a class added now, another tab says where it went', p.tab === 'Rogue' && p.lvl === '2' && /this one goes to Artificer\. Remove Artificer/.test(p.note), JSON.stringify(p));
      await ev(`document.querySelector('#levelup-tabs .lu-tab-remove[data-lu-remove="Artificer"]').click()`); await sleep(500);
      p = await picker();
      const mcLeft = await ev(`CharStore.lv('multiclasses').map(m => m.className).join()`);
      check('its × takes it off again, and the level goes to the class shown', p.tab === 'Rogue' && p.lvl === '3' && p.x === '' && mcLeft === 'Rogue', `${JSON.stringify(p)} ${mcLeft}`);
      await ev(`document.getElementById('levelup-cancel').click()`); await sleep(300);

      console.log('\n-- XP that reaches more than one level');
      await openFixture(b, { charClass: 'Fighter', charLevel: '3', charSubclass: 'Champion', hpMethod: 'fixed', hpMax: 28, hpCurrent: 28, charXP: 900 });
      await ev(`(() => { const x = document.getElementById('charXP'); x.value = 6500; x.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(2600);
      p = await picker();
      check('XP for level 5 opens the level-up at 4, and says level 5 follows', await isOpen() && p.lvl === '4' && /XP reaches level 5: the next level follows/.test(p.note), JSON.stringify(p));
      await ev(`(() => { LevelUp._pending[4] ??= {}; LevelUp._pending[4].asi = { type: 'asi', deltas: { str: 2 } }; document.getElementById('levelup-confirm').click(); })()`); await sleep(400);
      const between = await ev(`[CharStore.lv('charLevel'), document.getElementById('levelup-backdrop').style.display].join()`);
      await sleep(1200);
      p = await picker();
      check('confirmed, level 4 is in, and the level-up for 5 opens by itself', /^4,/.test(between) && await isOpen() && p.lvl === '5' && p.title === 'Characterlevel4→5' && !/follows/.test(p.note), `${between} ${JSON.stringify(p)}`);
      await ev(`document.getElementById('levelup-cancel').click()`); await sleep(500);
      const kept = await ev(`[CharStore.lv('charLevel'), CharStore.lv('charXP'), document.getElementById('btn-level-up').classList.contains('is-ready'), document.getElementById('levelup-backdrop').style.display].join()`);
      check('closing the second keeps level 4 and the XP; the Level Up button calls the next one out', kept === '4,6500,true,none', kept);
      await sleep(900);
      check('and nothing opens again by itself', !(await isOpen()));
      await ev(`document.getElementById('btn-level-up').click()`); await sleep(600);
      p = await picker();
      check('Level Up then takes level 5', p.lvl === '5', JSON.stringify(p));
      await ev(`document.getElementById('levelup-confirm').click()`); await sleep(1500);
      check('level 5 confirmed; XP needed no more, so nothing else opens', String(await ev(`CharStore.lv('charLevel')`)) === '5' && !(await isOpen()), await ev(`CharStore.lv('charLevel')`));

      console.log('\n-- Swapping only spells the class chose');
      await openFixture(b, { charName: 'Swap', charRace: 'Tiefling', charClass: 'Sorcerer', charLevel: '3', charSubclass: 'Draconic Bloodline', spellcastingAbility: 'cha', cha: 16,
        hpMethod: 'fixed', hpMax: 20, hpCurrent: 20, charMetamagic: ['Quickened Spell', 'Twinned Spell'],
        charSpells: [
          { name: 'Fire Bolt', level: 0, prepared: true },
          { name: 'Prestidigitation', level: 0, prepared: true, cls: 'Sorcerer' },
          { name: 'Magic Missile', level: 1, prepared: true },
          { name: 'Sleep', level: 1, prepared: true, cls: 'Sorcerer' },
        ] });
      await ev(`(() => {
        const effects = Object.assign(Sheet._emptyItemEffects(), { spells: [{ name: 'Detect Magic' }, { name: 'Mage Hand' }, { name: 'Magic Missile', cost: 1 }] });
        const inv = Sheet.lv('inventory', []) || [];
        inv.push({ name: 'Ring of Echoes', custom: true, active: true, qty: 1, effects });
        Sheet.sv('inventory', inv);
        Sheet._syncItemSpells(); Sheet._syncRacialSpells(); Sheet.restoreSpells();
      })()`); await sleep(400);
      const held = await ev(`(CharStore.lv('charSpells') || []).map(s => s.name + (s.itemSource ? '[item]' : s.racial ? '[race]' : '')).sort().join()`);
      check('the fixture holds chosen, racial and item spells', /Detect Magic\[item\]/.test(held) && /Thaumaturgy\[race\]/.test(held) && /Magic Missile\[item\]/.test(held) && /Hellish Rebuke\[race\]/.test(held), held);

      // The badge: an item's spell isn't called racial.
      const badges = await ev(`(() => {
        const card = n => [...document.querySelectorAll('.spell-card')].filter(c => c.dataset.spellName === n);
        const say = c => [...c.querySelectorAll('.spell-badge')].map(x => x.className.replace('spell-badge ', '') + ':' + (x.title || '').slice(0, 30)).join('|');
        return { detect: card('Detect Magic').map(say), rebuke: card('Hellish Rebuke').map(say), dcRacial: Sheet._dcOptions().filter(o => /Racial/.test(o.label)).length };
      })()`);
      check('an item\'s spell has the item badge, not "Racial spell"', badges.detect.length === 1 && /spell-badge-item/.test(badges.detect[0]) && !/racial/i.test(badges.detect[0]), JSON.stringify(badges));
      check('a race\'s spell still has the racial badge', badges.rebuke.length === 1 && /spell-badge-racial:Racial spell/.test(badges.rebuke[0]), JSON.stringify(badges));

      await ev(`document.getElementById('btn-level-up').click()`); await sleep(800);
      const swaps = await ev(`(() => {
        const opts = id => [...(document.getElementById(id)?.options || [])].map(o => o.value).filter(Boolean).join();
        return { spells: opts('lu-swap-out-4'), cantrips: opts('lu-cantrip-swap-out-4') };
      })()`);
      check('the spell swap offers only the Sorcerer\'s picks (no item or racial spells)', swaps.spells === 'Magic Missile,Sleep', JSON.stringify(swaps));
      check('the cantrip swap offers only the Sorcerer\'s picks (no item or racial cantrips)', swaps.cantrips === 'Fire Bolt,Prestidigitation', JSON.stringify(swaps));
      // Swapping Magic Missile takes the class's copy, and the ring's stays.
      const after = await ev(`(async () => {
        const wait = ms => new Promise(r => setTimeout(r, ms));
        const p = LevelUp._pending[4];
        p.asi = { type: 'asi', deltas: { cha: 2 } };
        p.newPreparedSpells = ['Shield'];
        p.swapOut = 'Magic Missile'; p.swapIn = 'Chromatic Orb';
        p.cantripSwapOut = 'Fire Bolt'; p.cantripSwapIn = 'Ray of Frost';
        p.newCantrips = ['Light'];
        document.getElementById('levelup-confirm').click(); await wait(1500);
        return (CharStore.lv('charSpells') || []).map(s => s.name + (s.itemSource ? '[item]' : s.racial ? '[race]' : '')).sort().join();
      })()`);
      check('confirmed: the class\'s Magic Missile and Fire Bolt go, the ring\'s Magic Missile stays', !/Magic Missile,/.test(after.replace('Magic Missile[item]', '')) && /Magic Missile\[item\]/.test(after) && /Chromatic Orb/.test(after) && !/Fire Bolt/.test(after) && /Ray of Frost/.test(after), after);
    }

    console.log('\n-- Class options in the level-up, and a respec taking them back');
    // Goes back to a level with the Respec window, as a player would.
    const respecTo = async lvl => {
      await b.evaluate(`document.getElementById('btn-reset-creation').click()`); await sleep(200);
      const list = await b.evaluate(`[...document.querySelectorAll('#respec-points .respec-point')].map(p => p.textContent.replace(/\\s+/g, ' ').trim()).join(' / ')`);
      await b.evaluate(`document.querySelector('#respec-points .respec-point[data-level="${lvl}"]').click(); document.getElementById('reset-creation-confirm').click()`); await sleep(900);
      await dismissPrompts(b);
      return list;
    };
    const artFix = { charClass: 'Wizard', charLevel: '6', charSubclass: 'School of Evocation', int: 16, hpMethod: 'fixed', hpMax: 40, hpCurrent: 40, spellcastingAbility: 'int', multiclasses: [{ className: 'Artificer', level: 1 }], lastLeveledClass: 'Artificer', charSpells: [{ name: 'Magic Missile', level: 1, prepared: true }] };
    await openFixture(b, { ...artFix, _creationSnapshot: JSON.stringify(artFix) });
    await dismissPrompts(b);
    await b.evaluate(`document.getElementById('btn-level-up').click()`); await sleep(500);
    const infSec = '[data-choice-key="Artificer:Infusions"]';
    const infAsk = await b.evaluate(`[LevelUp._getActiveClass() + ' ' + LevelUp._startLevel + '->' + LevelUp._newLevel, !!document.querySelector('${infSec}'), document.querySelectorAll('${infSec} .lu-opt-card').length > 8, !!document.getElementById('lu-spellbook-section-2')].join(' | ')`);
    check('an Artificer reaching level 2 chooses its Infusions in the window, and has no spellbook to fill', infAsk === 'Artificer 1->2 | true | true | false', infAsk);
    await b.evaluate(`(() => { for (let k = 0; k < 5; k++) document.querySelector('${infSec} .lu-opt-card:not(.is-on):not(.is-closed)')?.click(); })()`); await sleep(100);
    const capped = await b.evaluate(`(() => { const s = document.querySelector('${infSec}'); const cards = s.querySelectorAll('.lu-opt-card'); return [s.querySelectorAll('.lu-opt-card.is-on').length, s.querySelectorAll('.lu-opt-card.is-closed').length === cards.length - 4, LevelUp._pending[2].options['Artificer:Infusions'].length].join(); })()`);
    check('no more than four: once four are chosen the rest close', capped === '4,true,4', capped);
    await b.evaluate(`document.getElementById('levelup-confirm').click()`); await sleep(1500);
    const infDone = await b.evaluate(`[Multiclass.getMulticlasses()[0].level, (CharStore.lv('optionalPicks', {})['Artificer:Infusions'] || []).length, !!document.getElementById('subclass-choice-modal'), document.getElementById('levelup-backdrop').style.display].join()`);
    check('confirmed, they are on the sheet and nothing pops up after', infDone === '2,4,false,none', infDone);
    const infList = await respecTo(7);
    const infBack = await b.evaluate(`[Multiclass.getMulticlasses()[0].level, (CharStore.lv('optionalPicks', {})['Artificer:Infusions'] || []).length].join()`);
    check('a respec to the character as made takes the level and its Infusions back', infList === 'Level 7 as you made it' && infBack === '1,0', infList + ' ' + infBack);

    // The leftover pop-up: the same cards in the level-up frame, capped, Confirm waiting for the count.
    await b.evaluate(`(() => { CharStore.sv('multiclasses', [{ className: 'Artificer', level: 2 }]); Sheet._deferredChoices = new Set(); Sheet._promptSubclassChoices(); })()`); await sleep(400);
    const pop = await b.evaluate(`(() => { const m = document.getElementById('subclass-choice-modal'); if (!m) return 'none'; const before = m.querySelector('#subclass-choice-confirm').disabled; for (let k = 0; k < 6; k++) m.querySelector('.lu-opt-card:not(.is-on):not(.is-closed)')?.click(); return [m.querySelector('.levelup-title-label')?.textContent, before, m.querySelectorAll('.lu-opt-card.is-on').length, m.querySelector('#subclass-choice-confirm').disabled].join(' | '); })()`);
    check('a choice left for later asks in the level-up frame, with the same cap', pop === 'Infusions | true | 4 | false', pop);
    await dismissPrompts(b);

    // An ability increase comes off with its level. Made before restore points were kept: the first
    // level-up keeps the level it started from.
    await openFixture(b, { charClass: 'Wizard', charLevel: '3', charSubclass: 'School of Evocation', int: 16, hpMethod: 'fixed', hpMax: 20, hpCurrent: 20, spellcastingAbility: 'int', charSpells: [{ name: 'Magic Missile', level: 1, prepared: true }, { name: 'Fire Bolt', level: 0, prepared: true }] });
    await dismissPrompts(b);
    const noPoint = await b.evaluate(`document.getElementById('btn-reset-creation').hidden`);
    await b.evaluate(`document.getElementById('btn-level-up').click()`); await sleep(500);
    await b.evaluate(`(() => { const p = LevelUp._pending[4]; p.asi = { type: 'asi', deltas: { int: 2 } }; p.newCantrips = ['Light']; p.newSpells = ['Sleep', 'Grease']; document.getElementById('levelup-confirm').click(); })()`); await sleep(1500);
    const asiUp = await b.evaluate(`[CharStore.lv('charLevel'), CharStore.lv('int'), document.getElementById('btn-reset-creation').hidden].join()`);
    const asiList = await respecTo(3);
    const asiDown = await b.evaluate(`[CharStore.lv('charLevel'), CharStore.lv('int'), CharStore.lv('charSpells').map(s => s.name).sort().join('+')].join()`);
    check('a character with no restore point has no Respec button; its first level-up gives one', noPoint === true && /^4,18,false$/.test(asiUp), noPoint + ' ' + asiUp);
    check('the level it started from is offered as it was', /^Level 3 as it was on \d+ \w+ \d{4}$/.test(asiList), asiList);
    check('an ability increase, and the spells, come off with their level', asiDown === '3,16,Fire Bolt+Magic Missile', asiDown);

    // A respec below a multiclass's subclass level takes its subclass, and what it gave, not the main class's.
    const alcFix = { charClass: 'Wizard', charLevel: '4', charSubclass: 'School of Evocation', int: 16, hpMethod: 'fixed', hpMax: 40, hpCurrent: 40, spellcastingAbility: 'int', multiclasses: [{ className: 'Artificer', level: 2 }], lastLeveledClass: 'Artificer', optionalPicks: { 'Artificer:Infusions': ['Enhanced Defense', 'Enhanced Weapon', 'Repeating Shot', 'Returning Weapon'] } };
    await openFixture(b, alcFix);
    await dismissPrompts(b);
    await b.evaluate(`document.getElementById('btn-level-up').click()`); await sleep(500);
    await b.evaluate(`(() => { const sel = document.querySelector('#lu-level-section-3 .lu-subclass-select'); sel.value = 'Alchemist'; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(400);
    await b.evaluate(`document.getElementById('levelup-confirm').click()`); await sleep(1500);
    await dismissPrompts(b);
    const alcRes = `CharStore.lv('resources', []).filter(r => /Experimental Elixir/.test(r.name)).length`;
    const subsUp = await b.evaluate(`[CharStore.lv('mcSubclass_Artificer'), Multiclass.getMulticlasses()[0].level, ${alcRes}].join(' | ')`);
    await respecTo(6);
    const subs = await b.evaluate(`[CharStore.lv('charSubclass'), CharStore.lv('mcSubclass_Artificer') || '', Multiclass.getMulticlasses()[0].level, ${alcRes}].join(' | ')`);
    check('a respec below a multiclass\'s subclass level takes its subclass and its uses, and the main class keeps its', /^Alchemist \| 3 \| [1-9]/.test(subsUp) && subs === 'School of Evocation |  | 2 | 0', subsUp + ' / ' + subs);

    // The level the button puts in moves to the class whose tab is picked.
    await openFixture(b, { charClass: 'Wizard', charLevel: '4', charSubclass: 'School of Evocation', int: 16, hpMethod: 'fixed', hpMax: 40, hpCurrent: 40, multiclasses: [{ className: 'Artificer', level: 1 }], lastLeveledClass: 'Wizard' });
    await dismissPrompts(b);
    await b.evaluate(`document.getElementById('btn-level-up').click()`); await sleep(500);
    await b.evaluate(`document.querySelector('.lu-tab[data-lu-tab="Artificer"]').click()`); await sleep(400);
    const moved2 = await b.evaluate(`[document.getElementById('levelup-total-level').textContent, LevelUp._statsByClass.Wizard.startLevel + '->' + LevelUp._statsByClass.Wizard.newLevel, LevelUp._startLevel + '->' + LevelUp._newLevel].join(' | ')`);
    check('picking another class\'s tab takes the level the button put in: one level, not two', moved2 === 'Character level 5→6 | 4->4 | 1->2', moved2);
    await b.evaluate(`document.getElementById('levelup-cancel').click()`); await sleep(300);

    // A feature that lists others (an Armorer's Armor Model) shows them, and they aren't listed twice.
    await openFixture(b, { charClass: 'Artificer', charLevel: '2', int: 16, hpMethod: 'fixed', hpMax: 20, hpCurrent: 20, optionalPicks: { 'Artificer:Infusions': ['Enhanced Defense', 'Enhanced Weapon', 'Repeating Shot', 'Returning Weapon'] } });
    await dismissPrompts(b);
    await b.evaluate(`document.getElementById('btn-level-up').click()`); await sleep(500);
    await b.evaluate(`(() => { const sel = document.querySelector('#lu-level-section-3 .lu-subclass-select'); sel.value = 'Armorer'; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(400);
    const armor = await b.evaluate(`(() => { const names = [...document.querySelectorAll('#lu-level-section-3 .lu-feature-name')].map(n => n.textContent.trim()); const li = [...document.querySelectorAll('#lu-level-section-3 .lu-feature-name')].find(n => n.textContent.trim() === 'Armor Model')?.closest('li'); return [[...li.querySelectorAll('li > p > strong')].map(s => s.textContent).join(','), [...li.querySelectorAll('li')].filter(x => !x.textContent.trim()).length, names.filter(n => /Thunder Gauntlets|Dampening Field/.test(n)).length].join(' | '); })()`);
    check('Armor Model shows the features of each model, and they are not listed again on their own', armor === 'Thunder Gauntlets.,Defensive Field.,Lightning Launcher.,Powered Steps.,Dampening Field. | 0 | 0', armor);
    await b.evaluate(`document.getElementById('levelup-cancel').click()`); await sleep(300);
    // Confirm without the Infusions an Artificer 2 needs scrolls the body to them; the window stays put.
    await openFixture(b, { charClass: 'Artificer', charLevel: '1', int: 16, hpMethod: 'fixed', hpMax: 10, hpCurrent: 10 });
    await dismissPrompts(b);
    await b.evaluate(`document.getElementById('btn-level-up').click()`); await sleep(500);
    const winTop = () => b.evaluate(`Math.round(document.querySelector('#levelup-backdrop .levelup-modal').getBoundingClientRect().top) + ':' + Math.round(document.querySelector('#levelup-backdrop .levelup-title-bar').getBoundingClientRect().top)`);
    const topBefore = await winTop();
    await b.evaluate(`document.getElementById('levelup-confirm').click()`); await sleep(300);
    // The body scrolls smoothly; under load it can take longer than a fixed wait.
    await b.waitFor(`document.getElementById('levelup-body').scrollTop > 0`, 3000);
    check('going to a missing choice scrolls the body of the window, not the window', (await winTop()) === topBefore && (await b.evaluate(`document.getElementById('levelup-body').scrollTop > 0`)), topBefore + ' ' + (await winTop()));
    await b.evaluate(`document.getElementById('levelup-cancel').click()`); await sleep(300);

    console.log('\n-- Builder tabs that keep their size, a Tools heading, and XP through a respec');
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', charSubclass: 'Champion', charXP: 9000, hpMethod: 'fixed', hpMax: 44, hpCurrent: 44, toolProficiencies: ["Thieves' Tools", "Tinker's Tools"] });
    await dismissPrompts(b);
    await b.evaluate(`Sheet.openCustomItemModal()`); await sleep(300);
    const tabSizes = () => b.evaluate(`[...document.querySelectorAll('#ci-tabs .ci-tab')].map(t => { const r = t.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); }).join(' ')`);
    const sizesBefore = await tabSizes();
    await b.evaluate(`(() => { const f = document.getElementById('custom-item-form'); f.fx_ac.value = 1; f.charges.value = 2; f.dispatchEvent(new Event('input')); })()`); await sleep(400);
    const sizesAfter = await tabSizes();
    check('a tab showing its count keeps its size', sizesBefore === sizesAfter && (await b.evaluate(`[...document.querySelectorAll('#ci-tabs .ci-tab-count')].map(c => c.hidden ? '-' : c.textContent).join()`)) === '1,1,-', sizesBefore + ' / ' + sizesAfter);
    await b.evaluate(`Sheet._closeCustomItemModal()`);
    const toolHead = async () => b.evaluate(`(() => { const list = document.getElementById('skill-list'); const kids = [...list.children]; const h = list.querySelector('.tool-group'); return [h?.textContent, kids.indexOf(h) === kids.length - 3, [...list.querySelectorAll('.tool-prof-row .stat-label')].map(x => x.textContent).join(', ')].join(' | '); })()`);
    const headAlpha = await toolHead();
    await b.evaluate(`document.querySelector('.skill-order-btn[data-order="ability"]').click()`); await sleep(100);
    const headAbility = await toolHead();
    await b.evaluate(`document.querySelector('.skill-order-btn[data-order="alpha"]').click()`); await sleep(100);
    check('the tools have a heading of their own after the skills, in either order, with their names as written', headAlpha === "Tools | true | Thieves' Tools, Tinker's Tools" && headAbility === headAlpha, headAlpha + ' / ' + headAbility);
    await b.evaluate(`document.getElementById('btn-level-up').click()`); await sleep(500);
    await b.evaluate(`(() => { (LevelUp._pending[6] ??= {}).asi = { type: 'asi', deltas: { str: 2 } }; document.getElementById('levelup-confirm').click(); })()`); await sleep(1500);
    await dismissPrompts(b);
    const xpUp =await b.evaluate(`[CharStore.lv('charLevel'), CharStore.lv('charXP')].join()`);
    await respecTo(5);
    const xpDown = await b.evaluate(`[CharStore.lv('charLevel'), CharStore.lv('charXP'), document.getElementById('charXP').value, document.getElementById('btn-level-up').classList.contains('is-ready')].join()`);
    check('a respec keeps the XP earned, so the level can be taken again straight away', xpUp === '6,14000' && xpDown === '5,14000,14000,true', xpUp + ' / ' + xpDown);

    console.log('\n-- Features apart, the notes filling the window');
    // A multiclass groups its features by class: apart within each group too.
    await openFixture(b, { charClass: 'Rogue', charLevel: '3', charSubclass: 'Assassin', multiclasses: [{ className: 'Ranger', level: 1 }] });
    await dismissPrompts(b);
    await b.evaluate(`document.querySelector('.tab[data-tab="features"]').click()`); await sleep(400);
    const featGap = await b.evaluate(`(() => { const e = [...document.querySelectorAll('#full-class-features .features-class > .feature-entry')]; return Math.round(e[1].getBoundingClientRect().top - e[0].getBoundingClientRect().bottom); })()`);
    check('each class feature is its own card, a little apart', featGap >= 4, String(featGap));
    for (const [w, h] of [[1650, 900], [1280, 720]]) {
      await b.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      await b.evaluate(`scrollTo(0, 0); document.querySelector('.tab[data-tab="notes"]').click()`); await sleep(900);
      const fit = await b.evaluate(`(() => { const s = document.querySelector('.notes-sidebar').getBoundingClientRect(), e = document.querySelector('.notes-editor').getBoundingClientRect(), t = document.getElementById('notes-trash').getBoundingClientRect(); return [Math.round(innerHeight - s.bottom), Math.round(innerHeight - e.bottom), document.documentElement.scrollHeight - innerHeight, Math.round(s.bottom - t.bottom) < 20].join(); })()`);
      check(`at ${w}x${h} the notes reach the bottom of the window, the delete zone at the foot of the sidebar, and the page does not scroll`, fit === '14,14,0,true', fit);
    }
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
    const ioIcon = await b.evaluate(`(() => { const s = getComputedStyle(document.getElementById('notes-btn-export'), '::before'); return s.position + ' ' + s.translate; })()`);
    check('the Save and Load icons sit in the middle of their buttons', /^absolute -50% -50%/.test(ioIcon), ioIcon);
    await b.evaluate(`document.querySelector('.tab[data-tab="main"]').click()`); await sleep(200);

    console.log('\n-- The hit point bar lines, and an Ability Score Improvement by name');
    await openFixture(b, { charClass: 'Fighter', charLevel: '3', charSubclass: 'Champion', str: 15, hpMethod: 'fixed', hpMax: 55, hpCurrent: 50, hpTemp: 5, charXP: 900 });
    await dismissPrompts(b);
    await sleep(500);
    const ticks = await b.evaluate(`(() => { const bar = document.getElementById('hp-bar'); const w = bar.getBoundingClientRect(); const f = document.getElementById('hp-bar-fill').getBoundingClientRect(); const t = document.getElementById('hp-bar-temp').getBoundingClientRect(); const tick = parseFloat(bar.style.getPropertyValue('--hp-tick')) / 100 * w.width; const at = x => ((x - w.left) / tick).toFixed(1); return [bar.dataset.hpStep, at(f.right), at(t.left), at(t.right)].join(); })()`);
    check('the lines across the hit point bar mark 5 hit points each, and the health and the shield end on them', ticks === '5,10.0,10.0,11.0', ticks);
    await b.evaluate(`document.getElementById('btn-level-up').click()`); await sleep(500);
    await b.evaluate(`(() => { LevelUp._pending[4].asi = { type: 'asi', deltas: { str: 2 } }; document.getElementById('levelup-confirm').click(); })()`); await sleep(1500);
    const asiNamed = await b.evaluate(`[[...document.querySelectorAll('#class-features-text .cf-name')].some(n => n.textContent === 'Strength +2'), [...document.querySelectorAll('#full-class-features .feature-entry-name')].some(n => n.textContent.trim() === 'Strength +2')].join()`);
    check('an Ability Score Improvement shows what it gave, on the sheet and the Features tab', asiNamed === 'true,true', asiNamed);
    await b.evaluate(`(() => { const log = CharStore.lv('levelLog'); delete log.Fighter[4]; CharStore.sv('levelLog', log); CharStore.sv('feats', ['Alert']); Sheet.displayClassFeatures('Fighter'); })()`); await sleep(200);
    await b.evaluate(`document.querySelector('#full-class-features [data-asi-level="4"]').click()`); await sleep(300);
    await b.evaluate(`[...document.querySelectorAll('.choice-overlay .cp-option')].find(o => o.textContent.trim() === 'Alert').click(); document.querySelector('.choice-overlay .cp-done').click()`); await sleep(300);
    const told = await b.evaluate(`[[...document.querySelectorAll('#full-class-features .feature-entry-name')].some(n => n.textContent.trim() === 'Feat: Alert'), CharStore.lv('str'), CharStore.lv('levelLog').Fighter[4].feat].join()`);
    check('one from before the record can be told, and shows by name with the scores left alone', told === 'true,17,Alert', told);

    console.log('\n-- Two hands: what fits, and what cares');
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', charSubclass: 'Champion', str: 16, dex: 14, armorClass: 12, feats: ['Dueling'],
      inventory: [{ itemId: 'h-ls', name: 'Longsword', category: 'weapon', damage: '1d8 slashing', qty: 1 }, { itemId: 'h-sh', name: 'Shield', category: 'armor', typeCode: 'S', ac: 2, qty: 1 }, { itemId: 'h-gs', name: 'Greatsword', category: 'weapon', damage: '2d6 slashing', qty: 1 }, { itemId: 'h-dg', name: 'Dagger', category: 'weapon', damage: '1d4 piercing', qty: 2 }],
      attacks: [{ name: 'Longsword', ability: 'str', prof: true, damageDice: '1d8', damageType: 'Slashing' }, { name: 'Greatsword', ability: 'str', prof: true, damageDice: '2d6', damageType: 'Slashing' }, { name: 'Dagger', ability: 'dex', prof: true, damageDice: '1d4', damageType: 'Piercing' }] });
    await dismissPrompts(b);
    const inHand = () => b.evaluate(`CharStore.lv('inventory').filter(i => i.equipped).map(i => i.name + (i.equippedQty === 2 ? '×2' : '')).join(',')`);
    const equipIt = async id => { await b.evaluate(`document.querySelectorAll('.roll-toast').forEach(t => t.remove()); Sheet.toggleEquipArmor('${id}')`); await sleep(80); return [await inHand(), await b.evaluate(`document.querySelector('.roll-toast')?.textContent || ''`)].join(' | '); };
    const rowDmg = n => b.evaluate(`[...document.querySelectorAll('#attacks-body tr')].find(tr => tr.querySelector('.atk-name').value === '${n}').querySelector('.atk-dice-btn').dataset.expr`);
    await equipIt('h-ls'); await equipIt('h-sh');
    const duelShield = await rowDmg('Longsword');
    const big = await equipIt('h-gs');
    check('a two-handed weapon takes both hands: the sword and shield are put away, and it says so', big === 'Greatsword | The Greatsword takes both hands: Longsword and Shield put away.', big);
    await equipIt('h-dg');
    const pair = await equipIt('h-dg');
    check('two of a one-handed weapon can be held, one in each hand', pair.startsWith('Dagger×2'), pair);
    const swap = await equipIt('h-ls');
    check('a third weapon puts one of them away', swap === 'Longsword,Dagger | The Longsword takes a hand: one Dagger put away.', swap);
    check('Dueling counts with a shield, but not with a second weapon in hand', duelShield === '1d8+5' && (await rowDmg('Longsword')) === '1d8+3', duelShield + ' / ' + await rowDmg('Longsword'));
    await equipIt('h-dg');
    const offOffered = await b.evaluate(`[...document.querySelectorAll('#attacks-body tr')].map(tr => tr.querySelector('.atk-name').value + ':' + [...tr.querySelectorAll('.atk-feat')].map(x => x.dataset.feat).join('+')).join(' ')`);
    const offBefore = await rowDmg('Dagger');
    await b.evaluate(`[...document.querySelectorAll('#attacks-body tr')].find(tr => tr.querySelector('.atk-name').value === 'Dagger').querySelector('.atk-feat[data-feat="offhand"]').click()`); await sleep(60);
    const offAfter = await rowDmg('Dagger');
    await b.evaluate(`CharStore.sv('feats', ['Two-Weapon Fighting']); Sheet.recalcAll()`); await sleep(60);
    check('with a light weapon in each hand, the off-hand attack leaves out the modifier, unless Two-Weapon Fighting', offOffered === 'Longsword: Greatsword: Dagger:offhand' && offBefore === '1d4+2' && offAfter === '1d4' && (await rowDmg('Dagger')) === '1d4+2', [offOffered, offBefore, offAfter, await rowDmg('Dagger')].join(' / '));
    await b.evaluate(`CharStore.sv('feats', ['Great Weapon Fighting']); Sheet.recalcAll()`);
    await equipIt('h-gs');
    await b.evaluate(`(() => { const seq = [0, 0.99, 0.2, 0.99]; let i = 0; const orig = Math.random; Math.random = () => (i < seq.length ? seq[i++] : orig()); [...document.querySelectorAll('#attacks-body tr')].find(tr => tr.querySelector('.atk-name').value === 'Greatsword').querySelector('.atk-dice-btn').click(); Math.random = orig; })()`); await sleep(200);
    const gwfRoll = await b.evaluate(`document.querySelector('.roll-toast')?.textContent.replace(/\\s+/g, ' ') || ''`);
    check('Great Weapon Fighting rolls a 1 or 2 again, with a weapon in both hands', /Great Weapon Fighting: 1 → 6, 2 → 6/.test(gwfRoll), gwfRoll.slice(0, 120));
    await equipIt('h-sh');
    await equipIt('h-sh');
    check('taking the shield off brings the AC back to what it was', (await b.evaluate(`document.getElementById('armorClass').value`)) === '12', await b.evaluate(`document.getElementById('armorClass').value`));
    await b.evaluate(`(() => { const inv = CharStore.lv('inventory'); inv.push({ itemId: 'h-ls2', name: 'Longsword', category: 'weapon', damage: '1d8 slashing', qty: 2 }); CharStore.sv('inventory', inv); CharStore.sv('feats', ['Dual Wielder']); Sheet.renderInventory(); Sheet.recalcAll(); })()`);
    await equipIt('h-ls2'); await equipIt('h-ls2');
    const dual = await b.evaluate(`[document.getElementById('armorClass').value, [...document.querySelectorAll('#attacks-body tr')].find(tr => tr.querySelector('.atk-name').value === 'Longsword').querySelector('.atk-feat[data-feat="offhand"]') ? 'offhand' : '-', [...document.querySelectorAll('#attacks-body tr')].find(tr => tr.querySelector('.atk-name').value === 'Longsword').querySelector('.atk-hands').hidden].join(',')`);
    check('Dual Wielder: +1 AC with a melee weapon in each hand, the off-hand with non-light ones; and no two-handed grip then', dual === '13,offhand,true', dual);

    console.log('\n-- Magic items made on armor or a weapon');
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', str: 16, dex: 12, armorClass: 11,
      inventory: [{ itemId: 'v-old', name: 'Last Stand Armor', type: 'Generic Variant', typeCode: 'GV', category: 'magic', rarity: 'very rare', qty: 1 }, { itemId: 'v-wand', name: 'Wand', type: 'Spellcasting Focus', typeCode: 'SCF', category: 'armor', qty: 1, equipped: true }] });
    await dismissPrompts(b);
    const vtTemplates = await b.evaluate(`(() => { const t = DndData.allItems.filter(isVariantTemplate); return t.length + ':' + t.filter(x => !getVariantBases(x).length).length; })()`);
    check('every magic item that goes on a kind of armor or weapon has bases to choose from', /^\d{3}:0$/.test(vtTemplates), vtTemplates);
    const vtWand = await b.evaluate(`[DndData.allItems.find(i => i.name === 'Wand')._category, CharStore.lv('inventory').find(i => i.itemId === 'v-wand').category, !![...document.querySelectorAll('.inv-card')].find(c => c.querySelector('.inv-card-name').textContent === 'Wand')?.querySelector('.inv-equip-toggle')].join()`);
    check('a spellcasting focus is gear, not armor, and one saved as armor is put right', vtWand === 'gear,gear,false', vtWand);
    const vtOldCard = await b.evaluate(`document.querySelector('.inv-variant-pick')?.textContent || ''`);
    await b.evaluate(`document.querySelector('.inv-variant-pick').click()`); await sleep(200);
    const vtBaseKinds = await b.evaluate(`[...document.querySelectorAll('.choice-overlay .cp-group')].map(g => g.textContent).join(',')`);
    await b.evaluate(`[...document.querySelectorAll('.choice-overlay .cp-option')].find(o => o.textContent.trim() === 'Chain Mail').click(); document.querySelector('.choice-overlay .cp-done').click()`); await sleep(300);
    const vtMade = await b.evaluate(`(() => { const i = CharStore.lv('inventory').find(x => x.itemId === 'v-old'); return [i.name, i.category, i.typeCode, i.ac, i.armorBonus].join(','); })()`);
    await b.evaluate(`Sheet.toggleEquipArmor('v-old')`); await sleep(100);
    check('one added before: the card asks which armor, and it becomes that armor with its magic, and equips', vtOldCard === 'Choose armor' && vtBaseKinds === 'Light armor,Medium armor,Heavy armor' && vtMade === 'Last Stand Chain Mail,armor,HA,16,1' && (await b.evaluate(`document.getElementById('armorClass').value`)) === '17', [vtOldCard, vtBaseKinds, vtMade, await b.evaluate(`document.getElementById('armorClass').value`)].join(' / '));
    await b.evaluate(`Sheet.addItemToInventory(DndData.allItems.find(i => i.name === 'Flame Tongue'))`); await sleep(200);
    const vtAsked = await b.evaluate(`[...document.querySelectorAll('.choice-overlay .cp-option')].map(o => o.textContent.trim()).join(',')`);
    await b.evaluate(`[...document.querySelectorAll('.choice-overlay .cp-option')].find(o => o.textContent.trim() === 'Longsword').click(); document.querySelector('.choice-overlay .cp-done').click()`); await sleep(300);
    const vtSword = await b.evaluate(`(() => { const i = CharStore.lv('inventory').find(x => /Flame Tongue/.test(x.name)); return [i?.name, i?.category, [...document.getElementById('attack-list').options].some(o => o.value === i?.name)].join(','); })()`);
    check('added from the search, it asks first (a Flame Tongue: which sword), and the sword is in the attack list', /Longsword/.test(vtAsked) && /Rapier/.test(vtAsked) && !/Dagger/.test(vtAsked) && vtSword === 'Flame Tongue Longsword,weapon,true', vtAsked + ' / ' + vtSword);
    const vtSaved = await b.evaluate(`JSON.stringify(CharStore.lv('inventory').filter(i => i.variantOf))`);
    // As after a reload: the vtMade items are gone from the rules data until the character opens.
    await b.evaluate(`DndData.allItems = DndData.allItems.filter(i => !i._variantOf)`);
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', str: 16, inventory: JSON.parse(vtSaved) });
    await dismissPrompts(b);
    check('opened again, the sheet still knows them as weapons and armor', (await b.evaluate(`[!!Sheet._weaponProfile('Flame Tongue Longsword'), Sheet._findDndItem('Last Stand Chain Mail')?.name].join()`)) === 'true,Last Stand Chain Mail', await b.evaluate(`[!!Sheet._weaponProfile('Flame Tongue Longsword'), Sheet._findDndItem('Last Stand Chain Mail')?.name].join()`));

    console.log('\n-- The pick pop-up, Add a Feat and the wizard in the Arcane look');
    await openFixture(b, { charClass: 'Fighter', charLevel: '4', feats: [] });
    await dismissPrompts(b);
    await b.evaluate(`Sheet.addItemToInventory(DndData.allItems.find(i => i.name === 'Last Stand Armor'))`); await sleep(400);
    const awPick = await b.evaluate(`(() => {
      const m = document.querySelector('.choice-overlay .choice-modal'), cs = getComputedStyle(m), count = () => document.querySelector('.choice-overlay .cp-count');
      const was = [count().textContent, count().classList.contains('is-full')];
      document.querySelector('.choice-overlay .cp-option:not(.is-closed)').click();
      const mark = getComputedStyle(document.querySelector('.choice-overlay .cp-option.is-on .cp-mark')).backgroundImage;
      return [m.classList.contains('pick-modal'), cs.borderTopLeftRadius, cs.animationName, ...was, count().textContent, count().classList.contains('is-full'), mark.includes('data:image/svg')].join();
    })()`);
    check('the pick pop-up wears the Arcane frame, and its count turns gold once enough is picked', awPick === 'true,18px,fx-modal,0/1,false,1/1,true,true', awPick);
    await b.evaluate(`document.querySelector('.choice-overlay .cp-cancel')?.click(); document.querySelectorAll('.choice-overlay').forEach(o => o.remove())`);
    await b.evaluate(`FeatUI.openModal({ char: Sheet._featCharacter(), onConfirm: () => {} }); document.querySelector('.feat-row:not(.is-locked)').click()`); await sleep(300);
    const awFeat = await b.evaluate(`(() => {
      const m = document.querySelector('.feat-picker-modal'), r = m.getBoundingClientRect();
      m.scrollTop = 0;
      const btn = m.querySelector('.feat-modal-cancel').getBoundingClientRect();
      return [getComputedStyle(m).borderTopLeftRadius, getComputedStyle(m.querySelector('.feat-opts-actions')).position, btn.top >= r.top && btn.bottom <= r.bottom, getComputedStyle(m.querySelector('.feat-picker-search')).borderTopLeftRadius, m.getBoundingClientRect().width > 560, m.clientTop, m.querySelector('.feat-picker-list').clientTop].join();
    })()`);
    check('Add a Feat is in the same frame, Cancel and Add stay in view while it scrolls, and its scrollbars clear the rounded corners', awFeat === '18px,sticky,true,999px,true,14,8', awFeat);
    await b.evaluate(`document.querySelectorAll('.feat-opts-overlay').forEach(o => o.remove())`);

    await b.evaluate(`location.hash = '#home'`); await sleep(400);
    await b.evaluate(`document.getElementById('btn-new-char').click()`); await sleep(700);
    const awWiz = await b.evaluate(`(() => {
      const t = document.querySelector('#wizard-body .wiz-title'), dot = getComputedStyle(document.querySelector('.wiz-step.active .wiz-step-dot'), '::before');
      const search = document.getElementById('wiz-race-search');
      return [t.dataset.kicker, t.textContent, document.querySelector('.wiz-step.active').dataset.step, (dot.maskImage || dot.webkitMaskImage || '').includes('data:image/svg'),
        getComputedStyle(document.getElementById('wizard-body')).borderTopLeftRadius, search.dataset.combo, search.hasAttribute('list')].join(' | ');
    })()`);
    check('each wizard step is a chapter, with its sign on the path, and the race search uses the app\'s own list', awWiz === 'Chapter I · Of Blood and Lineage | Choose Your Race | race | true | 18px | race-list | false', awWiz);
    await b.evaluate(`(() => { const i = document.getElementById('wiz-race-search'); i.focus(); i.value = 'Dwarf'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(250);
    const awCombo = await b.evaluate(`(() => {
      const opts = [...document.querySelectorAll('#combo-pop .combo-opt')];
      const o = opts.find(x => x.querySelector('.combo-opt-text').textContent.trim() === 'Dwarf');
      if (!o) return 'options: ' + opts.map(x => x.textContent.trim()).slice(0, 5).join('/');
      o.click();
      return [Wizard.draft.charRace, document.querySelectorAll('#wiz-race-preview .wiz-lineage-row').length > 1, !document.getElementById('combo-pop')].join();
    })()`); await sleep(200);
    check('picking a race from that list chooses it, as typing it did', awCombo === 'Dwarf,true,true', awCombo);
    const awSize = await b.evaluate(`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const box = () => { const r = document.getElementById('wizard-body').getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); };
      const sizes = [];
      for (const race of ['Elf', 'Tiefling', 'Dragonborn', 'Dwarf']) {
        const i = document.getElementById('wiz-race-search'); i.value = race; i.dispatchEvent(new Event('change', { bubbles: true })); await wait(40);
        sizes.push(race + ' ' + box());
      }
      for (const step of ['background', 'abilities', 'review', 'race']) { Wizard.currentStep = Wizard.steps.indexOf(step); Wizard.renderStep(); await wait(40); sizes.push(step + ' ' + box()); }
      const body = document.getElementById('wizard-body');
      return [new Set(sizes.map(x => x.split(' ').pop())).size, body.clientTop, innerHeight - document.querySelector('.wizard-nav').getBoundingClientRect().bottom >= 0, sizes.join('/')].join(' | ');
    })()`);
    check('the wizard\'s box keeps one size whatever the race or step, with its scrollbar clear of the rounded corners and the buttons on screen', /^1 \| 14 \| true \| /.test(awSize), awSize);
    // The chapters count the steps shown: with no feat step, Equipment is the fifth.
    const awChapters = await b.evaluate(`(() => { const raceFeat = Wizard._raceGivesFeat(); return [raceFeat, Wizard._chapterLine(Wizard.steps.indexOf('equipment')), Wizard._chapterLine(Wizard.steps.indexOf('review'))].join(' | '); })()`);
    check('chapters are numbered as the path shows them, and the last is the Final Chapter', awChapters === 'false | Chapter V · Provisions for the Road | Final Chapter · The Legend Begins', awChapters);
    await b.evaluate(`Wizard.currentStep = Wizard.steps.indexOf('review'); Wizard.maxVisitedStep = Wizard.currentStep; Wizard.renderStep()`); await sleep(300);
    const awSeal = await b.evaluate(`(() => {
      const seal = () => document.querySelector('.wiz-review-seal').textContent, i = document.getElementById('wiz-char-name');
      const was = seal();
      i.value = 'elowen'; i.dispatchEvent(new Event('input', { bubbles: true }));
      const abs = [...document.querySelectorAll('.wiz-review-card > [data-ab]')].map(x => x.dataset.ab).join('');
      return [was, seal(), Wizard.draft.charName, abs, getComputedStyle(document.querySelector('.wiz-review-seal')).display !== 'none'].join();
    })()`);
    check('the review seals the name with its first letter as it is typed, and the abilities wear their colours', awSeal === '?,E,elowen,strdexconintwischa,true', awSeal);
    await b.evaluate(`Wizard.draft.charName = ''; Wizard.renderStep(); document.getElementById('wiz-next').click()`); await sleep(150);
    const awBanner = await b.evaluate(`(() => { const x = document.getElementById('wiz-validation-banner'); return [x.dataset.kind, x.style.display, getComputedStyle(x).borderTopLeftRadius].join(); })()`);
    check('a missing name is said in a red banner marked as an error', awBanner === 'error,block,12px', awBanner);
    await b.evaluate(`document.querySelector('.skin-btn[data-skin="classic"]').click()`); await sleep(100);
    const awClassic = await b.evaluate(`[getComputedStyle(document.querySelector('.wiz-review-seal')).display, document.querySelector('#wizard-body .wiz-title').dataset.kicker ? getComputedStyle(document.querySelector('#wizard-body .wiz-title'), '::before').content : ''].join()`);
    check('in the Classic look the seal and the chapter line stay hidden', awClassic === 'none,none', awClassic);
    await b.evaluate(`document.querySelector('.skin-btn[data-skin="arcane"]').click()`); await sleep(100);

    console.log('\n-- A weapon\'s damage, in parts');
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', str: 10, dex: 16, feats: [],
      inventory: [{ itemId: 'wd-old', name: 'Old Blade', category: 'weapon', type: 'Weapon', typeCode: 'M', damage: '1d8 slashing', custom: true, qty: 1 }] });
    await dismissPrompts(b);
    await b.evaluate(`Sheet.openCustomItemModal()`); await sleep(150);
    const wdBuilt = await b.evaluate(`(() => {
      const f = document.getElementById('custom-item-form');
      f.name.value = 'Sunfire Bow'; f.category.value = 'weapon'; f.category.dispatchEvent(new Event('change'));
      const was = f.magicalDamage.checked;
      f.rarity.value = 'rare'; f.rarity.dispatchEvent(new Event('change'));
      const main = document.querySelector('#ci-damage-rows .ci-damage-row');
      const die = (row, s) => row.querySelector('.ci-die[data-sides="' + s + '"]').click();
      die(main, 8); die(main, 8); main.querySelector('.ci-dice-less').click();
      const t = main.querySelector('.ci-damage-type'); t.value = 'piercing'; t.dispatchEvent(new Event('change'));
      const add = (flat, type, dice) => {
        document.getElementById('ci-add-damage').click();
        const r = [...document.querySelectorAll('#ci-damage-rows .ci-damage-row')].pop();
        (dice || []).forEach(s => die(r, s));
        r.querySelector('.ci-damage-bonus').value = flat;
        const s = r.querySelector('.ci-damage-type'); s.value = type; s.dispatchEvent(new Event('change'));
        return r;
      };
      add(10, 'radiant'); add(5, 'fire');
      const holy = add('', 'other', [6, 4, 6]);
      const named = !holy.querySelector('.ci-damage-custom').hidden;
      holy.querySelector('.ci-damage-custom').value = 'Holy';
      add('', 'cold');
      const rows = document.querySelectorAll('#ci-damage-rows .ci-damage-row').length;
      return [was, f.magicalDamage.checked, main.querySelector('.ci-dice').dataset.value, holy.querySelector('.ci-dice').dataset.value, named, document.querySelectorAll('#ci-damage-rows .ci-damage-type option').length / rows].join();
    })()`);
    check('damage is picked: dice from buttons, a number, a type from the list or one you name, and as many extra lines as you like', wdBuilt === 'false,true,1d8,2d6+1d4,true,15', wdBuilt);
    const wdMagic = await b.evaluate(`(() => {
      const f = document.getElementById('custom-item-form'), m = f.magicalDamage, read = () => [m.checked, m.disabled].join('/');
      f.fx_weaponBonus.value = 1; f.fx_weaponBonus.dispatchEvent(new Event('input', { bubbles: true }));
      const withBonus = [read(), document.getElementById('ci-damage-summary').textContent.trim(), /adds 1 to its attack rolls and 1 to its damage rolls/.test(document.getElementById('ci-magic-hint').textContent)];
      f.fx_weaponBonus.value = ''; f.fx_weaponBonus.dispatchEvent(new Event('input', { bubbles: true }));
      return [...withBonus, read()].join(' | ');
    })()`);
    check('a magic bonus adds once to the attack and once to the damage, and makes the damage magical; the builder says so', wdMagic === 'true/true | To hit: d20 + your modifier + proficiency + 1. Damage: 1d8 + your modifier + 1 piercing, + 10 radiant, + 5 fire, + 2d6+1d4 holy (magical). | true | true/false', wdMagic);
    await b.evaluate(`document.getElementById('custom-item-save-add').click()`); await sleep(200);
    const wdItem = await b.evaluate(`(() => { const i = CharStore.lv('inventory').find(x => x.name === 'Sunfire Bow'); return [i.damage, i.magicalDamage, i.damageParts.length, Sheet._damageText(i)].join(' | '); })()`);
    check('it is saved with every part (an empty line is left out), and its own damage in words too', wdItem === '1d8 piercing | true | 4 | 1d8 piercing + 10 radiant + 5 fire + 2d6+1d4 holy (magical)', wdItem);
    await b.evaluate(`(() => { Sheet.addAttackRow({ name: '', ability: 'dex', prof: true }); const n = document.querySelector('#attacks-body tr:last-child .atk-name'); n.value = 'Sunfire Bow'; n.dispatchEvent(new Event('change')); })()`); await sleep(150);
    const wdRow = await b.evaluate(`(() => { const tr = document.querySelector('#attacks-body tr:last-child'), extra = tr.querySelector('.atk-extra'); return [tr.querySelector('.atk-dice-btn').dataset.expr, tr.querySelector('.atk-type').value, tr.querySelector('.atk-magic')?.textContent, extra?.textContent, /10 radiant, 5 fire, 2d6\\+1d4 holy/.test(extra?.title || '')].join(' | '); })()`);
    check('in the attack table: its own damage with the modifier, its type, Magical, and the extra damage in short', wdRow === '1d8+3 | Piercing | Magical | +10 radiant +2 more | true', wdRow);
    await sleep(100);
    const starAfter = await b.evaluate(`(() => {
      const tr = document.querySelector('#attacks-body tr:last-child'), i = tr.querySelector('.atk-type'), m = tr.querySelector('.atk-magic'), td = i.closest('td');
      const cs = getComputedStyle(i), s = document.createElement('span');
      s.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font:' + cs.font + ';text-transform:' + cs.textTransform; s.textContent = i.value; document.body.appendChild(s);
      const textEnd = i.getBoundingClientRect().left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft) + s.getBoundingClientRect().width; s.remove();
      const star = m.getBoundingClientRect(), cell = td.getBoundingClientRect();
      return [star.left >= textEnd - 1, star.left - textEnd < 12, star.right <= cell.right + 1, i.scrollWidth <= i.clientWidth + 1].join(' | ');
    })()`);
    check('the magical star sits just after the damage type, which shows in full', starAfter === 'true | true | true | true', starAfter);
    await b.evaluate(`document.querySelector('#attacks-body tr:last-child .atk-dice-btn').click()`); await sleep(250);
    const wdRoll = await b.evaluate(`(() => {
      const rows = [...document.querySelectorAll('.roll-result .roll-row')].map(r => [r.querySelector('.roll-row-label').textContent.trim(), +r.querySelector('.roll-row-total').textContent, r.querySelectorAll('.dmg-die').length]);
      const by = n => rows.find(r => r[0] === n) || [];
      const sum = rows.slice(0, -1).reduce((s, r) => s + r[1], 0);
      return [rows.map(r => r[0]).join(','), by('Sunfire Bow')[2], by('Holy')[2], by('Holy')[1] >= 3 && by('Holy')[1] <= 16, by('Radiant')[1], by('Fire')[1], rows[rows.length - 1][1] === sum, !!document.querySelector('.roll-result .dmg-tag.is-magic'), /nonmagical/.test(document.querySelector('.roll-result .sp-note')?.textContent || '')].join(' | ');
    })()`);
    check('rolling it lists each roll with its dice, then each addition, then the total, and says the damage is magical', /^Sunfire Bow,Holy,Dexterity modifier,Radiant,Fire,Total on a hit \| 1 \| 3 \| true \| 10 \| 5 \| true \| true \| true$/.test(wdRoll), wdRoll);
    await b.evaluate(`document.querySelectorAll('.roll-result-overlay').forEach(o => o.remove())`);
    const wdSwing = await b.evaluate(`(() => { const w = CastRolls._weaponFrom('Sunfire Bow', CharStore.lv('inventory').find(x => x.name === 'Sunfire Bow'), null); return [w.dice, w.type, w.extras.map(e => e.label + ':' + e.dice.join('+') + ':' + e.flat).join(',')].join(' | '); })()`);
    check('a spell that swings the weapon rolls its extra damage too', wdSwing === '1d8 | piercing, magical | Sunfire Bow (radiant)::10,Sunfire Bow (fire)::5,Sunfire Bow (holy):2d6+1d4:0', wdSwing);
    const wdOld = await b.evaluate(`(() => { const old = CharStore.lv('inventory').find(x => x.name === 'Old Blade'); return [JSON.stringify(Sheet._damageParts(old)), JSON.stringify(Sheet._parseDamageText('2d6+1 fire plus 1d6 cold, 5 radiant'))].join(' | '); })()`);
    check('damage written in words before is read into parts', wdOld === '[{"dice":"1d8","flat":0,"type":"slashing"}] | [{"dice":"2d6","flat":1,"type":"fire"},{"dice":"1d6","flat":0,"type":"cold"},{"dice":"","flat":5,"type":"radiant"}]', wdOld);
    await b.evaluate(`Sheet.editCustomLibraryItem(CharStore.lv('customItems').find(d => d.name === 'Sunfire Bow').id)`); await sleep(200);
    const wdEdit = await b.evaluate(`[...document.querySelectorAll('#ci-damage-rows .ci-damage-row')].map(r => r.querySelector('.ci-dice').dataset.value + '+' + (r.querySelector('.ci-damage-bonus').value || 0) + ' ' + (r.querySelector('.ci-damage-type').value === 'other' ? r.querySelector('.ci-damage-custom').value : r.querySelector('.ci-damage-type').value)).join(' / ') + ' | ' + document.getElementById('custom-item-form').magicalDamage.checked`);
    check('editing it brings every line back, a named type too', wdEdit === '1d8+0 piercing / +10 radiant / +5 fire / 2d6+1d4+0 holy | true', wdEdit);
    await b.evaluate(`Sheet._closeCustomItemModal()`);

    console.log('\n-- Attunement, the Active switch, and what charges are for');
    await openFixture(b, { charClass: 'Artificer', charLevel: '10', int: 18, inventory: [
      { itemId: 'at1', name: 'Cloak of Protection', category: 'magic', type: 'Wondrous Item', rarity: 'uncommon', reqAttune: true, attuned: true, qty: 1 },
      { itemId: 'at2', name: 'Ring of Protection', category: 'magic', type: 'Ring', rarity: 'rare', reqAttune: true, attuned: false, qty: 1 },
    ] });
    await dismissPrompts(b);
    const atTrack = await b.evaluate(`(() => { const t = document.getElementById('attune-tracker'); return [t.hidden, t.querySelector('.attune-count').textContent, t.querySelectorAll('.attune-gems i').length, t.querySelectorAll('.attune-gems i.is-on').length, /Not attuned: Ring of Protection/.test(t.title)].join(' | '); })()`);
    check('the inventory counts attuned items against the limit (an Artificer 10 has four)', atTrack === 'false | 1/4 | 4 | 1 | true', atTrack);
    const atPills = await b.evaluate(`[...document.querySelectorAll('.inv-card')].map(c => c.querySelector('.inv-card-name').textContent + ':' + (c.querySelector('.inv-attune-pill')?.textContent || '')).join(',')`);
    check('an item that needs attunement says whether it has it', atPills === 'Cloak of Protection:Attuned,Ring of Protection:Not attuned', atPills);
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', inventory: ['A', 'B', 'C', 'D'].map((n, k) => ({ itemId: 'ax' + k, name: 'Trinket ' + n, category: 'magic', rarity: 'rare', reqAttune: true, attuned: true, qty: 1 })) });
    await dismissPrompts(b);
    const atOver = await b.evaluate(`(() => { const t = document.getElementById('attune-tracker'), rest = Sheet._attuneSectionHtml(); return [t.classList.contains('is-over'), t.querySelector('.attune-count').textContent, t.querySelectorAll('.attune-gems i.is-over').length, /4\\/3 slots used/.test(rest) && /Up to 3 items/.test(rest)].join(' | '); })()`);
    check('one past the limit turns the count red, and the rest window counts against the same limit', atOver === 'true | 4/3 | 1 | true', atOver);
    await b.evaluate(`CharStore.sv('customItems', [{ id: 'ci_ember', name: 'Ember Blade', category: 'weapon', rarity: 'rare', qty: 1, damage: '1d8 slashing', damageParts: [{ dice: '1d8', flat: 0, type: 'slashing' }], magicalDamage: true, properties: '', effects: { ...Sheet._emptyItemEffects(), ac: 1, spells: [{ name: 'Burning Hands', cost: 1 }], customAbilities: [{ name: 'Flare', cost: 2, desc: 'It flares.' }] }, charges: 3, chargeRefresh: 'dawn', chargeRoll: '1d3', chargeNote: 'Spend a charge to make the blade burst into flame.' }]); Sheet.addCustomLibraryItem('Ember Blade')`); await sleep(200);
    const atActive = await b.evaluate(`(() => {
      const card = () => [...document.querySelectorAll('.inv-card')].find(x => x.querySelector('.inv-card-name').textContent === 'Ember Blade');
      const kids = [...card().children].map(k => k.className.split(' ')[0]);
      const before = card().querySelector('.inv-fx-toggle').textContent;
      card().querySelector('.inv-fx-toggle').click();
      return [kids.indexOf('inv-card-info') < kids.indexOf('inv-fx-toggle') && kids.indexOf('inv-fx-toggle') < kids.indexOf('inv-card-qty'), !card().querySelector('.inv-card-custom-footer'), before, card().querySelector('.inv-fx-toggle').textContent].join(' | ');
    })()`);
    check('Active sits in the card\'s row of controls, and switches the item off and on', atActive === 'true | true | Active | Off', atActive);
    const atTip = await b.evaluate(`Sheet._getResourceTooltip('Ember Blade Charges')`);
    check('an item\'s charges say what they are for, what spends them, and how they come back', atTip === '<p>Spend a charge to make the blade burst into flame.</p><p><strong>Spent on:</strong> Burning Hands (1 charge), Flare (2 charges).</p><p>It regains 1d3 charges at dawn.</p>', atTip);
    await b.evaluate(`Sheet.editCustomLibraryItem('ci_ember')`); await sleep(150);
    check('the builder keeps what the charges are for', (await b.evaluate(`document.getElementById('custom-item-form').chargeNote.value`)) === 'Spend a charge to make the blade burst into flame.');
    await b.evaluate(`Sheet._closeCustomItemModal()`);

    console.log('\n-- What charges regain, and the rest windows');
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', con: 14, hpMax: 44, hpCurrent: 20, hitDice: [{ die: 10, total: 5, used: 1 }],
      resources: [{ name: 'Second Wind', max: 1, used: 1, refresh: 'sr' }],
      inventory: [{ itemId: 'rs1', name: 'Cloak of Protection', category: 'magic', rarity: 'uncommon', reqAttune: true, attuned: false, qty: 1 }] });
    await dismissPrompts(b);
    const rgBuilt = await b.evaluate(`(() => {
      Sheet.openCustomItemModal(); const f = document.getElementById('custom-item-form');
      f.name.value = 'Wand of Sparks'; f.charges.value = 7; f.dispatchEvent(new Event('input'));
      const empty = [f.chargeRoll.value, document.getElementById('ci-regain-note').textContent].join(' / ');
      document.querySelector('#ci-regain-dice .ci-die[data-sides="6"]').click();
      const flat = document.getElementById('ci-regain-flat'); flat.value = 1; flat.dispatchEvent(new Event('input', { bubbles: true }));
      f.chargeRefresh.value = 'lr'; f.chargeRefresh.dispatchEvent(new Event('change', { bubbles: true }));
      return [empty, f.chargeRoll.value, document.getElementById('ci-regain-note').textContent].join(' | ');
    })()`);
    check('what charges regain is picked like damage: dice and a number, or nothing for all of them, said in words', rgBuilt === ' / It regains all its charges at dawn. | 1d6+1 | It regains 1d6+1 charges after a Long Rest.', rgBuilt);
    await b.evaluate(`document.getElementById('custom-item-save-add').click()`); await sleep(200);
    const rgKept = await b.evaluate(`(() => {
      const res = CharStore.lv('resources').find(r => r.name === 'Wand of Sparks Charges');
      Sheet.editCustomLibraryItem(CharStore.lv('customItems').find(d => d.name === 'Wand of Sparks').id);
      const back = [document.querySelector('#ci-regain-dice').dataset.value, document.getElementById('ci-regain-flat').value].join('+');
      Sheet._closeCustomItemModal();
      return [res?.rechargeRoll, res?.refresh, back].join(' | ');
    })()`);
    check('the charges come back by that roll, and editing the item shows it again', rgKept === '1d6+1 | lr | 1d6+1', rgKept);
    const restLooks = await b.evaluate(`(() => {
      const out = [];
      for (const type of ['short', 'long', 'dawn']) {
        Sheet._openRestModal(type);
        const back = document.getElementById('rest-modal-backdrop'), head = getComputedStyle(document.querySelector('.rest-modal-header'), '::before');
        out.push([back.dataset.rest, getComputedStyle(back).getPropertyValue('--rest').trim(), head.backgroundImage.includes('data:image/svg'), getComputedStyle(document.querySelector('.rest-modal-header'), '::after').content.length > 10, getComputedStyle(document.getElementById('rest-modal-confirm')).borderTopLeftRadius].join(':'));
        Sheet._closeRestModal();
      }
      return out.join(' | ');
    })()`);
    check('each rest window has its colour, its sign in a medallion and a line of what it is', restLooks === 'short:#e8913a:true:true:999px | long:#7b93e8:true:true:999px | dawn:#f0b95a:true:true:999px', restLooks);
    await b.evaluate(`Sheet._openRestModal('short')`); await sleep(100);
    const restRoll = await b.evaluate(`(() => { const pips = document.querySelectorAll('.sr-hd-pip.avail').length; document.querySelector('.rest-hd-btn').click(); const hp = document.getElementById('sr-hp-display'); return [hp.classList.contains('is-healed'), Number(hp.textContent) > 20, document.querySelectorAll('.sr-hd-pip.avail').length === pips - 1, document.querySelectorAll('.rest-attune-row').length, /Up to 3 items/.test(document.getElementById('rest-attune-section').textContent)].join(' | '); })()`);
    check('a Short Rest still spends hit dice to heal, and lists attunement against the limit', restRoll === 'true | true | true | 1 | true', restRoll);
    await b.evaluate(`Sheet._closeRestModal()`);

    console.log('\n-- A weapon in hand, magic items, resistances, and an item\'s spells');
    await openFixture(b, { charClass: 'Wizard', charLevel: '6', int: 18, dex: 14,
      resistances: ['fire', 'cold', 'poison', 'slashing-nonmagical'], immunities: ['psychic'],
      charSpells: [{ name: 'Fireball', level: 3, prepared: true }],
      inventory: [
        { itemId: 'h1', name: 'Dagger', category: 'weapon', type: 'Melee Weapon', typeCode: 'M', damage: '1d4 piercing', properties: 'Finesse, Light, Thrown', qty: 1, equipped: false },
        { itemId: 'h2', name: 'Quarterstaff', category: 'weapon', type: 'Melee Weapon', typeCode: 'M', damage: '1d6 bludgeoning', qty: 1, equipped: true },
        { itemId: 'h3', name: 'Cloak of Protection', category: 'magic', type: 'Wondrous Item', rarity: 'uncommon', reqAttune: true, attuned: true, qty: 1 },
        { itemId: 'h4', name: 'Bag of Holding', category: 'magic', type: 'Wondrous Item', rarity: 'uncommon', qty: 1 },
      ],
      attacks: [{ name: 'Dagger', ability: 'dex', prof: true, damageDice: '1d4', damageType: 'Piercing' }, { name: 'Quarterstaff', ability: 'str', prof: true, damageDice: '1d6', damageType: 'Bludgeoning' }] });
    await dismissPrompts(b);
    const hdRow = n => `[...document.querySelectorAll('#attacks-body tr')].find(tr => tr.querySelector('.atk-name').value === '${n}')`;
    const handIn = await b.evaluate(`(() => {
      document.querySelectorAll('.roll-toast, .dice-ask-overlay').forEach(x => x.remove());
      ${hdRow('Quarterstaff')}.querySelector('.atk-bonus-btn').click();
      const held = [!!document.querySelector('.dice-ask-overlay'), !!document.querySelector('.roll-toast'), !${hdRow('Quarterstaff')}.querySelector('.atk-unheld')];
      document.querySelectorAll('.roll-toast').forEach(x => x.remove());
      const tag = ${hdRow('Dagger')}.querySelector('.atk-unheld')?.textContent;
      ${hdRow('Dagger')}.querySelector('.atk-bonus-btn').click();
      const ask = document.querySelector('.dice-ask-overlay .choice-title')?.textContent, rolled = !!document.querySelector('.roll-toast');
      document.querySelector('.dice-ask-overlay .dice-ask-yes').click();
      return [...held, tag, ask, rolled, !!document.querySelector('.roll-toast'), CharStore.lv('inventory').find(i => i.itemId === 'h1').equipped].join(' | ');
    })()`); await sleep(150);
    check('a weapon in hand rolls at once; one in the pack says so, and asks to equip it before it attacks', handIn === 'false | true | true | Not in hand | Dagger isn\'t in your hands | false | true | true', handIn);
    const resist = await b.evaluate(`(() => {
      const btn = document.getElementById('btn-edit-resistances'), strip = document.getElementById('resist-strip'), ds = strip.closest('.combat-box');
      const b = btn.getBoundingClientRect(), s = strip.getBoundingClientRect(), d = ds.getBoundingClientRect(), track = ds.querySelector('.death-saves-grid').getBoundingClientRect();
      const shown = [...strip.querySelectorAll('.resist-btn-mark')].filter(m => m.style.display !== 'none').length;
      return [btn.scrollWidth <= btn.clientWidth + 1, getComputedStyle(btn.querySelector('.resist-btn-marks')).display, strip.querySelectorAll('.resist-btn-mark').length + ':' + (strip.querySelector('.resist-btn-more')?.textContent === '+' + (5 - shown)), s.width <= b.width + 1 && Math.abs((s.left + s.right) / 2 - (b.left + b.right) / 2) <= 1, s.top > b.bottom, (track.right <= s.left + 1 || s.top >= track.bottom - 1) && track.left >= d.left && s.right <= d.right + 1].join(' | ');
    })()`);
    check('the resistances sit in a strip no wider than their button, centred under it, with a count of what doesn\'t fit', resist === 'true | none | 5:true | true | true | true', resist);
    const magicRow = await b.evaluate(`(() => {
      const card = [...document.querySelectorAll('#magic-items-list .feat-card')].find(c => /Cloak/.test(c.textContent));
      const mid = el => { const r = el.getBoundingClientRect(); return Math.round(r.top + r.height / 2); };
      const name = card.querySelector('.feat-card-name').getBoundingClientRect(), cat = card.querySelector('.feat-card-cat').getBoundingClientRect();
      const ys = [card.querySelector('.attune-check-label'), card.querySelector('.feat-card-toggle'), card.querySelector('.feat-card-del')].map(mid);
      return [cat.top >= name.bottom - 1, Math.max(...ys) - Math.min(...ys) <= 2, getComputedStyle(card.querySelector('.attune-check-label')).borderTopLeftRadius].join(' | ');
    })()`);
    check('a magic item: its rarity under its name, and attunement, open and remove on one line', magicRow === 'true | true | 999px', magicRow);
    await b.evaluate(`(() => { CharStore.sv('customItems', [{ id: 'ci_flames', name: 'Staff of Flames', category: 'magic', rarity: 'rare', qty: 1, effects: { ...Sheet._emptyItemEffects(), spells: [{ name: 'Fireball', cost: 3 }] }, charges: 10, chargeRefresh: 'dawn' }]); Sheet.addCustomLibraryItem('Staff of Flames'); })()`); await sleep(300);
    const itemSpell = await b.evaluate(`(() => {
      const cards = [...document.querySelectorAll('.spell-card')].filter(c => c.dataset.spellName === 'Fireball');
      const item = cards.find(c => c.dataset.origin === 'item');
      item?.querySelector('.spell-card-name').click();
      const pop = document.querySelector('.spell-popup')?.textContent || '';
      SpellPopup.close();
      return [cards.length, cards.map(c => c.dataset.origin).sort().join(','), /Staff of Flames/.test(pop) && /3 charges/.test(pop)].join(' | ');
    })()`);
    check('a spell an item gives shows beside the same spell known another way, and casts through the item', itemSpell === '2 | class:Wizard,item | true', itemSpell);
    await openFixture(b, { charClass: 'Cleric', charLevel: '3', wis: 16 });
    await dismissPrompts(b);
    await b.evaluate(`(() => { CharStore.sv('customItems', [{ id: 'ci_dawn', name: 'Holy Symbol of Dawn', category: 'magic', rarity: 'uncommon', qty: 1, effects: { ...Sheet._emptyItemEffects(), spells: [{ name: 'Bless', cost: 1 }] }, charges: 3, chargeRefresh: 'dawn' }]); Sheet.addCustomLibraryItem('Holy Symbol of Dawn'); })()`); await sleep(300);
    const clericDup = await b.evaluate(`(() => {
      const cards = () => [...document.querySelectorAll('.spell-card')].filter(c => c.dataset.spellName === 'Bless');
      const own = cards().find(c => c.dataset.origin !== 'item'), box = own?.querySelector('input[type="checkbox"]');
      if (box) { box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true })); }
      const saved = CharStore.lv('charSpells').filter(s => s.name === 'Bless');
      return [cards().length, saved.length, saved.filter(s => s.itemSource).length, saved.some(s => !s.itemSource && s.prepared), saved.find(s => s.itemSource).itemSpellCost === 1].join(' | ');
    })()`);
    check('a Cleric whose item gives a spell on their list still prepares their own copy of it', clericDup === '2 | 2 | 1 | true | true', clericDup);

    await b.evaluate(`location.hash = '#home'`); await sleep(300);
    await b.evaluate(`document.getElementById('btn-new-char').click()`); await sleep(500);
    await b.evaluate(`Wizard.currentStep = 1; Wizard.renderStep()`); await sleep(200);
    await b.evaluate(`(() => { const i = document.getElementById('wiz-bg-search'); i.value = 'Acolyte'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(300);
    const reroll = await b.evaluate(`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const btn = () => document.getElementById('wiz-char-roll-all');
      const picks = () => JSON.stringify(['traits', 'ideals', 'bonds', 'flaws'].map(k => Wizard.draft._bgCharacteristics[k]));
      const first = btn().textContent;
      btn().click(); await wait(30);
      const filled = picks(), second = btn().textContent;
      btn().click(); await wait(30);
      return [first, second, filled !== picks(), Wizard.draft._bgCharacteristics.traits.length].join(' | ');
    })()`);
    check('suggested characteristics roll again once they are all filled', reroll === 'Roll the rest for me | Roll them again | true | 2', reroll);

    console.log('\n-- Undo, redo and respec');
    await openFixture(b, { charClass: 'Wizard', charLevel: '5', int: 16, resistances: ['fire'], resources: [{ name: 'Arcane Recovery', max: 1, used: 0, refresh: 'lr' }] });
    await dismissPrompts(b);
    const undoState = `[!document.getElementById('btn-undo').disabled, !document.getElementById('btn-redo').disabled].join('/')`;
    check('a sheet just opened has nothing to undo', (await b.evaluate(undoState)) === 'false/false', await b.evaluate(undoState));
    await b.evaluate(`(() => { const i = document.getElementById('charName'); i.value = 'Zed'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(1000);
    await b.evaluate(`document.getElementById('btn-undo').click()`); await sleep(1300);
    const undone = await b.evaluate(`[CharStore.lv('charName'), document.getElementById('charName').value, document.getElementById('hero-portrait-initial').textContent, ${undoState}].join(' | ')`);
    check('Undo takes back a change, the header too, and Redo is still there a moment later', undone === 'Check | Check | C | false/true', undone);
    await b.evaluate(`document.getElementById('btn-redo').click()`); await sleep(100);
    check('Redo puts it back', (await b.evaluate(`CharStore.lv('charName') + ' ' + document.getElementById('hero-portrait-initial').textContent`)) === 'Zed Z');
    await sleep(900);
    await b.evaluate(`(() => { const r = Sheet.lv('resources'); r[0].used = 1; Sheet.sv('resources', r); Sheet.renderResources(); })()`); await sleep(1000);
    await b.evaluate(`document.getElementById('btn-undo').click()`); await sleep(100);
    const inPlace = await b.evaluate(`[CharStore.lv('resources')[0].used, document.querySelector('#resources-list .resource-count b').textContent].join(' | ')`);
    check('a change made in place (a use spent) can be undone, and the list shows it', inPlace === '0 | 1', inPlace);
    // Made at level 4 with less Intelligence: a respec can go back there.
    await b.evaluate(`(() => { const snap = JSON.parse(JSON.stringify(CharStore.activeData)); Object.assign(snap, { charName: 'Fresh', charLevel: '4', int: 14 }); delete snap._creationSnapshot; CharStore.activeData._creationSnapshot = JSON.stringify(snap); CharStore.saveCharacter(CharStore.activeId, CharStore.activeData); })()`);
    const resetId = await b.evaluate('CharStore.activeId');
    await b.evaluate(`location.hash = '#home'`); await sleep(400);
    await b.evaluate(`location.hash = '#sheet/${resetId}'`); await b.waitFor(`CharStore.activeId === '${resetId}' && !CharStore._loading`, 30000); await sleep(1000);
    await dismissPrompts(b);
    const resetOpen = await b.evaluate(`(() => { const btn = document.getElementById('btn-reset-creation'); const shown = !btn.hidden; btn.click(); return [shown, !document.getElementById('reset-creation-modal').hidden, [...document.querySelectorAll('#respec-points .respec-point')].map(p => p.textContent.replace(/\\s+/g, ' ').trim()).join(' / ')].join(' | '); })()`);
    check('the Respec button shows, and opens its window, after opening the character again', resetOpen === 'true | true | Level 4 as you made it', resetOpen);
    const resetDone = await b.evaluate(`(() => { const row = () => [CharStore.lv('charLevel'), CharStore.lv('int'), CharStore.lv('charName')].join(); document.querySelector('#respec-points .respec-point').click(); document.getElementById('reset-creation-confirm').click(); const after = row(); document.getElementById('btn-undo').click(); return after + ' | ' + row(); })()`);
    check('the respec brings back the build as made, keeps the name, and Undo takes it back', resetDone === '4,14,Zed | 5,16,Zed', resetDone);

    console.log('\n-- The dice roller: advantage on one die of any size');
    const diceAdv = await b.evaluate(`(() => {
      const p = document.getElementById('dice-panel'), mode = m => p.querySelector('.dice-mode-btn[data-mode="' + m + '"]');
      document.getElementById('dice-clear-btn').click();
      mode('advantage').click();
      p.querySelector('.dice-btn[data-sides="8"]').click();
      const chip = document.getElementById('dice-formula-chips').textContent.replace('×', '').trim();
      const before = Dice._rollLog.length;
      document.getElementById('dice-roll-btn').click();
      const e = Dice._rollLog[Dice._rollLog.length - 1];
      const rolled = [Dice._rollLog.length === before + 1, e.mode, /\\(Adv\\)/.test(e.breakdown), e.total >= 1 && e.total <= 8].join(',');
      p.querySelector('.dice-btn[data-sides="8"]').click();
      const two = [document.getElementById('dice-formula-chips').textContent.replace('×', '').trim(), mode('advantage').disabled, mode('advantage').classList.contains('active'), mode('normal').classList.contains('active')].join(',');
      p.querySelector('.dice-chip-remove').click();
      p.querySelector('.dice-btn[data-sides="20"]').click();
      mode('disadvantage').click();
      const d20 = [document.getElementById('dice-formula-chips').textContent.replace('×', '').trim(), mode('disadvantage').disabled].join(',');
      document.getElementById('dice-clear-btn').click();
      return [chip, rolled, two, d20].join(' | ');
    })()`);
    check('Adv works on a d8, rolls it twice and keeps one; a second die turns it off; it works on a d20 picked after', diceAdv === '1d8 Adv | true,adv,true,true | 2d8,true,false,true | 1d20 Dis,false', diceAdv);

    console.log('\n-- Leaving with changes not saved, the history and the report');
    // With auto-save on and no folder, a change is never left unsaved, so this turns it off.
    await b.evaluate(`FileSync.setAutosave(false); FileSync.markDirty(CharStore.activeId)`);
    const leave = await b.evaluate(`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const auto = FileSync.askToLeave; FileSync.askToLeave = auto.real;
      const from = location.hash;
      location.hash = '#home'; await wait(150);
      const m = document.getElementById('leave-modal');
      const shown = [!!m, location.hash === from, [...m.querySelectorAll('[data-choice]')].map(x => x.textContent).join('/')].join(',');
      m.querySelector('[data-choice="stay"]').click(); await wait(150);
      const stayed = [location.hash === from, CharStore.activeId !== null, !document.getElementById('leave-modal')].join(',');
      location.hash = '#home'; await wait(150);
      document.querySelector('#leave-modal [data-choice="discard"]').click(); await wait(400);
      FileSync.askToLeave = auto;
      FileSync.setAutosave(true);
      return [shown, stayed, location.hash].join(' | ');
    })()`);
    check('leaving a sheet with changes asks in the app\'s window: Stay keeps you, Leave goes', leave === 'true,true,Stay/Leave without saving/Save and leave | true,true,true | #home', leave);
    await b.evaluate(`location.hash = '#sheet/${resetId}'`); await b.waitFor(`CharStore.activeId === '${resetId}' && !CharStore._loading`, 30000); await sleep(1000);
    await dismissPrompts(b);
    const history = await b.evaluate(`(() => {
      Dice._rollLog = []; Dice.showResult('Test Roll', Dice.rollD20(3, 'advantage'));
      const row = document.querySelector('#roll-log-list .roll-log-row');
      return [document.getElementById('roll-log-count').textContent, !!row.querySelector('.roll-log-total'), /\\d\\d:\\d\\d/.test(row.querySelector('.roll-log-time').textContent), row.dataset.mode, row.classList.contains('is-latest')].join(' | ');
    })()`);
    check('the roll history shows each total in a medallion, how it was rolled and when', history === '1 | true | true | adv | true', history);
    const report = await b.evaluate(`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const realFetch = window.fetch;
      window.fetch = async () => ({ ok: false, status: 500, statusText: 'Server Error', json: async () => ({ success: false, message: 'Nope' }) });
      document.getElementById('btn-report-bug').click(); await wait(50);
      const ctx = JSON.parse(document.getElementById('bug-report-context').value).character;
      const f = document.getElementById('bug-report-form'); f.subject.value = 'Broken thing'; f.message.value = 'It broke.';
      f.requestSubmit(); await wait(100);
      const st = document.getElementById('bug-report-status'), link = st.querySelector('a');
      window.fetch = realFetch;
      const out = [ctx.name, ctx.class, st.classList.contains('is-error'), /Nope/.test(st.textContent), !!link && link.href.startsWith('https://github.com/udio-0/dnd2014sheet/issues/new?title=Broken%20thing'), !!st.querySelector('.bug-report-copy')].join(' | ');
      document.getElementById('bug-report-close').click();
      return out;
    })()`);
    check('a report says which character it was about, and a failed send offers a GitHub issue or a copy', report === 'Zed | Wizard | true | true | true | true', report);
    const resistTip = await b.evaluate(`(() => {
      const s = document.getElementById('resist-strip'), btn = document.getElementById('btn-edit-resistances');
      const sr = s.getBoundingClientRect(), br = btn.getBoundingClientRect(), w = sr.width < br.width - 20 && Math.abs((sr.left + sr.right) / 2 - (br.left + br.right) / 2) <= 1;
      s.dispatchEvent(new MouseEvent('mouseenter'));
      const t = document.getElementById('resist-tip');
      const out = [w, s.querySelectorAll('.resist-btn-mark').length, !!t && /Resistant/.test(t.textContent) && /half damage/.test(t.textContent) && /Fire/.test(t.textContent), !s.title];
      s.dispatchEvent(new MouseEvent('mouseleave'));
      out.push(!document.getElementById('resist-tip'));
      s.click();
      out.push(getComputedStyle(document.getElementById('resist-editor-modal')).display === 'none', s.tagName !== 'BUTTON');
      document.querySelector('#resist-editor-modal .dmg-modal-close')?.click();
      return out.join(' | ');
    })()`);
    check('one resistance: the strip fits its one mark, centred under the button; hovering shows what it does; only the button edits', resistTip === 'true | 1 | true | true | true | true | true', resistTip);

    console.log('\n-- Appearance: your own colours');
    const custom = await b.evaluate(`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const pick = (role, v) => { const i = document.querySelector('#custom-theme-pickers [data-role="' + role + '"]'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
      pick('bg', '#1c2230'); pick('ink', '#e4e6ee'); pick('accent', '#4a7bd0'); pick('gold', '#c8a860'); await wait(50);
      const st = document.documentElement.style, saved = JSON.parse(localStorage.getItem('dnd14_custom_theme'));
      const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
      const panelLift = lum(st.getPropertyValue('--white').trim()) - lum(st.getPropertyValue('--parchment').trim());
      const swatch = document.querySelector('.theme-swatch[data-theme="custom"]');
      const dark = [document.documentElement.dataset.theme, localStorage.getItem('dnd14_theme_name'), saved.bg, panelLift > 0 && panelLift < 0.02, swatch.style.getPropertyValue('--sw-bg').trim(), swatch.classList.contains('active')].join(',');
      document.querySelector('.theme-swatch[data-theme="midnight"]').click(); await wait(30);
      document.getElementById('custom-theme-apply').click(); await wait(30);
      const from = [JSON.parse(localStorage.getItem('dnd14_custom_theme')).bg, document.querySelector('#custom-theme-pickers [data-role="bg"]').value, localStorage.getItem('dnd14_theme_name')].join(',');
      document.getElementById('custom-theme-reset').click(); await wait(30);
      const reset = [document.documentElement.dataset.theme, JSON.parse(localStorage.getItem('dnd14_custom_theme')).bg].join(',');
      document.querySelector('.theme-swatch[data-theme="crimson"]').click();
      return [dark, from, reset].join(' | ');
    })()`);
    check('your own colours show and are kept as picked, a dark set is built like the dark themes, and it can start from a theme', custom === 'dark,custom,#1c2230,true,#1c2230,true | #2b2b2b,#2b2b2b,custom | light,#FDF1DC', custom);

    console.log('\n-- What adds to an attack, and its damage from least to most');
    await openFixture(b, { charClass: 'Ranger', charLevel: '5', dex: 18, wis: 14, slotMax_1: 4,
      feats: [{ name: 'Sharpshooter', choices: {}, granted: {} }],
      charSpells: [{ name: "Hunter's Mark", level: 1, prepared: true }, { name: 'Fire Bolt', level: 0, prepared: true }],
      inventory: [{ itemId: 'm1', name: 'Longbow', category: 'weapon', type: 'Ranged Weapon', typeCode: 'R', damage: '1d8 piercing', qty: 1, equipped: true },
        { itemId: 'm2', name: 'Shortsword', category: 'weapon', type: 'Melee Weapon', typeCode: 'M', damage: '1d6 piercing', qty: 1, equipped: true }],
      attacks: [{ name: 'Longbow', ability: 'dex', prof: true, damageDice: '1d8', damageType: 'Piercing' }, { name: 'Shortsword', ability: 'dex', prof: true, damageDice: '1d6', damageType: 'Piercing' }, { name: 'Fire Bolt', ability: 'wis', prof: true, damageDice: '2d10', damageType: 'Fire', isSpell: true }] });
    await dismissPrompts(b);
    const modRow = n => `[...document.querySelectorAll('#attacks-body tr')].find(r => r.querySelector('.atk-name').value === '${n}')`;
    const modState = () => b.evaluate(`['Longbow', 'Shortsword', 'Fire Bolt'].map(n => { const r = ${modRow('X').replace("'X'", 'n')}, c = r.querySelector('.atk-mods-cell'); return n + ':' + [...c.querySelectorAll('.atk-mods-btn, .atk-feat, .atk-rider, .atk-spell-open')].map(e => e.className.split(' ')[0].replace('atk-', '') + (e.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(',') + ':' + r.querySelector('.atk-dice-btn').textContent; }).join(' | ')`);
    const modsBefore = await modState();
    check('a column after the name holds Cast, and an attack\'s feat switch', modsBefore === 'Longbow:feat:5–12 | Shortsword::5–10 | Fire Bolt:spell-open:2–20', modsBefore);
    await b.evaluate(`Sheet._setConcentration("Hunter's Mark")`); await sleep(100);
    const marked = await modState();
    check('concentrating on Hunter\'s Mark puts it on every weapon attack, switched on, and in the damage', marked === 'Longbow:mods-btn,feat,rider*:6–18 | Shortsword:rider*:6–16 | Fire Bolt:spell-open:2–20', marked);
    const modsPop = await b.evaluate(`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const btn = ${modRow('Longbow')}.querySelector('.atk-mods-btn');
      const shut = [getComputedStyle(${modRow('Longbow')}.querySelector('.atk-feats')).display, btn.textContent.trim()].join(':');
      btn.click(); await wait(50);
      const p = document.querySelector('.atk-mods-pop');
      const open = [!!p, p && p.parentElement === document.body, [...(p?.querySelectorAll('.atk-mod-text b') || [])].map(x => x.textContent).join('+')].join(':');
      p.querySelector('.atk-rider').click(); await wait(50);
      const off = [${modRow('Longbow')}.querySelector('.atk-dice-btn').textContent, btn.textContent.trim()].join(':');
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); await wait(30);
      const back = [!document.querySelector('.atk-mods-pop'), !!${modRow('Longbow')}.querySelector('.atk-mods-cell .atk-feats')].join(':');
      return [shut, open, off, back, JSON.stringify(CharStore.lv('attacks')[0].riderOff || [])].join(' | ');
    })()`);
    check('several open from one button: a list out of the table, a switch for each; one switched off stays off for that attack', /^none:1 \| true:true:Sharpshooter\+Hunter's Mark \| 5–12:0 \| true:true \| \["hunter's mark@\d+"\]$/.test(modsPop), modsPop);
    await b.evaluate(`Sheet._setConcentration("Hunter's Mark")`); await sleep(100);
    check('casting it again puts it back on every attack', (await modState()).startsWith('Longbow:mods-btn,feat,rider*:6–18'), await modState());
    const crit = await b.evaluate(`(async () => {
      const r = ${modRow('Shortsword')}, rnd = Math.random;
      Math.random = () => 0.999; r.querySelector('.atk-bonus-btn').click(); Math.random = rnd;
      const ready = [r.classList.contains('atk-crit-ready'), r.querySelector('.atk-dice-btn').textContent, r.querySelector('.atk-dice-btn').dataset.expr];
      const tip = Sheet._buildCalcTipHTML(r.querySelector('.atk-dice-btn')._calcBreakdown).replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ');
      document.querySelectorAll('.roll-toast, .roll-result-overlay').forEach(t => t.remove());
      r.querySelector('.atk-dice-btn').click();
      await new Promise(res => setTimeout(res, 50));
      const rolled = document.querySelector('.roll-result-overlay .dmg-tag.is-crit')?.textContent || '';
      document.querySelector('.roll-result-overlay')?.remove();
      return [...ready, /Shortsword 2d6/.test(tip) && /Dexterity modifier \\+4/.test(tip) && /Hunter's Mark Piercing · While you concentrate 2d6/.test(tip) && /Total 8–28/.test(tip), /critical hit/i.test(rolled), r.classList.contains('atk-crit-ready')].join(' | ');
    })()`);
    check('a natural 20 readies a critical hit: the damage shows its doubled range, lists its sources on hover, rolls it once', crit === 'true | Crit8–28 | 1d6+4 | true | true | false', crit);
    await b.evaluate(`Sheet._endConcentration()`); await sleep(100);
    check('when the concentration ends, so does the spell on the hit', (await modState()) === modsBefore, await modState());

    console.log('\n-- An item\'s abilities with uses of their own');
    await openFixture(b, { charClass: 'Fighter', charLevel: '4', cha: 16 });
    await dismissPrompts(b);
    await b.evaluate(`(() => { CharStore.sv('customItems', [{ id: 'ci_twin', name: 'Amulet of the Twin Stars', category: 'magic', rarity: 'rare', qty: 1, charges: 3, chargeRefresh: 'dawn',
      effects: { ...Sheet._emptyItemEffects(), customAbilities: [{ name: 'Starlight Step', cost: 0, desc: 'Teleport 30 feet.', uses: { max: 'PB', refresh: 'lr' } }, { name: 'Nova', cost: 0, desc: 'A burst of light.', uses: { max: 1, refresh: 'lr' } }, { name: 'Glow', cost: 1, desc: 'Shed light.' }] } }]);
      Sheet.addCustomLibraryItem('Amulet of the Twin Stars'); })()`); await sleep(300);
    const usesRes = () => b.evaluate(`CharStore.lv('resources').filter(r => /Twin Stars/.test(r.name)).map(r => r.name.replace('Amulet of the Twin Stars', 'A') + ' ' + (r.max - (r.used || 0)) + '/' + r.max + ' ' + r.refresh).join(' | ')`);
    check('each ability with uses of its own is its own limited resource, apart from the charges', (await usesRes()) === 'A Charges 3/3 dawn | A: Starlight Step 2/2 lr | A: Nova 1/1 lr', await usesRes());
    await b.evaluate(`(() => { const card = [...document.querySelectorAll('#magic-items-list .feat-card')].find(c => /Twin Stars/.test(c.textContent)); card.querySelectorAll('.magic-power-use').forEach(x => x.click()); })()`); await sleep(100);
    check('using each spends its own: a use, a use, and a charge', (await usesRes()) === 'A Charges 2/3 dawn | A: Starlight Step 1/2 lr | A: Nova 0/1 lr', await usesRes());
    check('the uses say what they are on hover', /Starlight Step.*Amulet of the Twin Stars.*Teleport 30 feet.*2 uses, your proficiency bonus.*after a Long Rest/.test((await b.evaluate(`Sheet._getResourceTooltip('Amulet of the Twin Stars: Starlight Step')`)).replace(/<[^>]+>/g, ' ')));
    await b.evaluate(`(() => { CharStore.sv('charLevel', 5); const i = document.getElementById('charLevel'); if (i) i.value = 5; Sheet.recalcAll(); })()`); await sleep(100);
    check('uses counted from your proficiency bonus grow with it', (await usesRes()).includes('A: Starlight Step 2/3 lr'), await usesRes());
    const builderBack = await b.evaluate(`(() => {
      Sheet.editCustomLibraryItem('ci_twin');
      const rows = [...document.querySelectorAll('.ci-power-row')].map(r => [r.querySelector('.ci-power-name').value, r.querySelector('.ci-power-mode').value, r.querySelector('.ci-power-max').value, r.querySelector('.ci-power-refresh').value, r.querySelector('.ci-power-own').hidden].join(':'));
      Sheet._closeCustomItemModal();
      return rows.join(' | ');
    })()`);
    check('the builder shows each ability\'s uses again', builderBack === 'Starlight Step:own:PB:lr:false | Nova:own:fixed:lr:false | Glow:charges:fixed:lr:true', builderBack);
    await b.evaluate(`Sheet.removeFromInventory(CharStore.lv('inventory').find(i => i.name === 'Amulet of the Twin Stars').itemId)`); await sleep(100);
    check('and they go with the item', (await usesRes()) === '', await usesRes());

    console.log('\n-- Conditions: advantage or disadvantage on saves against them, and immunity');
    await openFixture(b, { charClass: 'Wizard', charLevel: '5', int: 16, resistances: ['fire'], condDefenses: { Charmed: 'adv', 'Magical sleep': 'imm' } });
    await dismissPrompts(b);
    await b.evaluate(`(() => { CharStore.sv('customItems', [{ id: 'ci_ward', name: 'Ward of the Steadfast', category: 'magic', rarity: 'rare', qty: 1, effects: { ...Sheet._emptyItemEffects(), condDefenses: [{ cond: 'Frightened', kind: 'adv' }, { cond: 'Poisoned', kind: 'imm' }] } }]); Sheet.addCustomLibraryItem('Ward of the Steadfast'); })()`); await sleep(300);
    const condState = () => b.evaluate(`[Sheet._conditionDefenses().map(d => d.cond + ':' + d.kind + (d.sources.some(s => s.from) ? '(item)' : '')).join(','), [...document.querySelectorAll('#resist-strip .cond-mark')].map(m => m.dataset.condMark + '/' + m.dataset.cat).join(','), [...document.querySelectorAll('#save-defenses .save-def')].map(g => g.dataset.kind + '=' + [...g.querySelectorAll('.save-def-cond')].map(c => c.textContent).join('+')).join(' ')].join(' | ')`);
    const condFirst = await condState();
    check('yours and an item\'s: marked in the strip by kind, and listed in the saving throws', condFirst === 'Charmed:adv,Frightened:adv(item),Poisoned:imm(item),Magical sleep:imm | Charmed/ca,Frightened/ca,Poisoned/ci,Magical sleep/ci | adv=Charmed+Frightened imm=Poisoned+Magical sleep', condFirst);
    const condTip = await b.evaluate(`(() => { const s = document.getElementById('resist-strip'); Sheet._showResistTip(s); const t = document.getElementById('resist-tip')?.textContent.replace(/\\s+/g, ' ') || ''; Sheet._hideResistTip(); return t; })()`);
    check('the strip\'s card lists condition immunities and the saves with advantage, with where they come from', /Condition immunities.*Poisoned\s*from Ward of the Steadfast.*Magical sleep\s*being put to sleep by magic.*Advantage on saves against.*Charmed.*Frightened\s*from Ward of the Steadfast/.test(condTip), condTip);
    const condEditor = await b.evaluate(`(() => {
      document.getElementById('btn-edit-resistances').click();
      const rows = document.querySelectorAll('.resist-group-cond .cond-row');
      const shown = [rows.length >= 17, document.querySelector('.cond-row[data-cond="Frightened"] .resist-now').textContent, document.querySelector('.cond-row[data-cond="Magical sleep"] .resist-opt[aria-checked="true"]').dataset.state];
      document.querySelector('.cond-row[data-cond="Stunned"] .resist-opt[data-state="dis"]').click();
      shown.push(JSON.stringify(CharStore.lv('condDefenses')), document.querySelector('#save-defenses .save-def[data-kind="dis"]')?.textContent.replace(/\\s+/g, ''));
      document.getElementById('resist-editor-done').click();
      return shown.join(' | ');
    })()`);
    check('the Resistances window sets them, a row for each condition, and shows an item\'s beside them', condEditor === 'true | Advantage on saves · Ward of the Steadfast (Adv) | imm | {"Charmed":"adv","Magical sleep":"imm","Stunned":"dis"} | DisadvantageagainstStunned', condEditor);
    const condAsk = await b.evaluate(`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const cell = document.querySelector('.cond-cell[data-condition="Poisoned"]');
      const marked = cell.classList.contains('is-immune');
      cell.click(); await wait(50);
      const ask = document.querySelector('.dice-ask-overlay .choice-title')?.textContent || '';
      document.querySelector('.dice-ask-overlay .dice-ask-no')?.click(); await wait(50);
      const kept = (CharStore.lv('conditions') || []).includes('Poisoned');
      document.querySelector('.cond-cell[data-condition="Poisoned"]').click(); await wait(50);
      document.querySelector('.dice-ask-overlay .dice-ask-yes')?.click(); await wait(50);
      return [marked, ask, kept, (CharStore.lv('conditions') || []).includes('Poisoned')].join(' | ');
    })()`);
    check('a condition you\'re immune to is marked, and adding it asks first', condAsk === "true | You're immune to being poisoned | false | true", condAsk);
    await b.evaluate(`CharStore.sv('conditions', []); Sheet._renderConditions(); Sheet.applyConditionEffects()`);
    const condBuilder = await b.evaluate(`(() => {
      Sheet.editCustomLibraryItem('ci_ward');
      const rows = [...document.querySelectorAll('.ci-cond-row')].map(r => r.querySelector('.ci-cond-kind').value + ':' + r.querySelector('.ci-cond-name').value);
      document.getElementById('ci-add-cond').click();
      const last = [...document.querySelectorAll('.ci-cond-row')].pop();
      last.querySelector('.ci-cond-kind').value = 'imm'; last.querySelector('.ci-cond-name').value = 'Charmed';
      document.getElementById('custom-item-submit').click();
      return [rows.join(','), JSON.stringify(CharStore.lv('customItems')[0].effects.condDefenses), CharStore.lv('inventory').find(i => i.name === 'Ward of the Steadfast').effects.condDefenses.length].join(' | ');
    })()`); await sleep(200);
    check('the builder shows an item\'s conditions and adds one; copies on the sheet follow', condBuilder === 'adv:Frightened,imm:Poisoned | [{"cond":"Frightened","kind":"adv"},{"cond":"Poisoned","kind":"imm"},{"cond":"Charmed","kind":"imm"}] | 3', condBuilder);
    check('an immunity from an item beats your own advantage', (await b.evaluate(`Sheet._conditionDefenses().find(d => d.cond === 'Charmed').kind`)) === 'imm');
    await b.evaluate(`Sheet.removeFromInventory(CharStore.lv('inventory').find(i => i.name === 'Ward of the Steadfast').itemId)`); await sleep(100);
    check('and the item\'s go with it', (await b.evaluate(`Sheet._conditionDefenses().map(d => d.cond + ':' + d.kind).join(',')`)) === 'Charmed:adv,Stunned:dis,Magical sleep:imm');

    console.log('\n-- What kind of item it is: badges in the inventory');
    await openFixture(b, { charClass: 'Rogue', charLevel: '3' });
    await dismissPrompts(b);
    await b.evaluate(`(() => {
      const E = () => Sheet._emptyItemEffects();
      CharStore.sv('customItems', [
        { id: 'k1', name: 'Ruby Necklace', category: 'gear', rarity: 'none', qty: 1, value: '500 gp', tags: ['sell'], effects: E() },
        { id: 'k2', name: 'Sealed Letter', category: 'gear', rarity: 'none', qty: 1, tags: ['quest', 'mystery'], effects: E() },
        { id: 'k3', name: 'Ring of Warding', category: 'magic', rarity: 'uncommon', qty: 1, tags: ['mystery'], effects: { ...E(), ac: 1 } },
      ]);
      ['Ruby Necklace', 'Sealed Letter', 'Ring of Warding'].forEach(n => Sheet.addCustomLibraryItem(n));
      Sheet.addItemToInventory(DndData.allItems.find(i => i.name === 'Potion of Healing'));
    })()`); await sleep(300);
    const kindCards = await b.evaluate(`[...document.querySelectorAll('.inv-card')].map(c => c.querySelector('.inv-card-name').textContent + ':' + [...c.querySelectorAll('.inv-card-detail .item-kind-badge')].map(x => x.dataset.kind).join(',') + (c.querySelector('.inv-fx-toggle') ? ':active' : '')).sort().join(' | ')`);
    check('a made item wears a Custom badge and its kinds; a potion is consumable; only an item that gives something has Active', kindCards === 'Potion of Healing:consumable | Ring of Warding:custom,mystery:active | Ruby Necklace:custom,sell | Sealed Letter:custom,quest,mystery', kindCards);
    check('a badge says what it means, a sale its worth', await b.evaluate(`(b => /^To sell: .*Worth 500 gp\\.$/.test(b.title) && b.getAttribute('aria-label') === 'To sell')(document.querySelector('.inv-card .item-kind-badge[data-kind="sell"]'))`));
    const kindBuilder = await b.evaluate(`(() => {
      Sheet.editCustomLibraryItem('k2');
      const shown = [...document.querySelectorAll('.ci-kind-chip')].map(c => c.dataset.kind + (c.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(',');
      document.querySelector('.ci-kind-chip[data-kind="mystery"]').click();
      document.querySelector('.ci-kind-chip[data-kind="usable"]').click();
      document.getElementById('custom-item-submit').click();
      return [shown, JSON.stringify(CharStore.lv('customItems').find(d => d.id === 'k2').tags), JSON.stringify(CharStore.lv('inventory').find(i => i.name === 'Sealed Letter').tags)].join(' | ');
    })()`); await sleep(150);
    check('the builder shows an item\'s kinds as toggles, and its copies follow a change', kindBuilder === 'sell,quest*,mystery*,usable,consumable,keepsake | ["quest","usable"] | ["quest","usable"]', kindBuilder);

    console.log('\n-- Ammunition: made in the builder, loaded on an attack, used up');
    await openFixture(b, { charClass: 'Ranger', charLevel: '5', dex: 16,
      attacks: [{ name: 'Longbow', ability: 'dex', prof: true, damageDice: '1d8', damageType: 'Piercing' }, { name: 'Shortsword', ability: 'dex', prof: true, damageDice: '1d6', damageType: 'Piercing' }, { name: 'Light Crossbow', ability: 'dex', prof: true, damageDice: '1d8', damageType: 'Piercing' }] });
    await dismissPrompts(b);
    const ammoBuilt = await b.evaluate(`(() => {
      Sheet.openCustomItemModal();
      const f = document.getElementById('custom-item-form');
      f.name.value = 'Arrow of Fire';
      f.category.value = 'ammo'; f.category.dispatchEvent(new Event('change', { bubbles: true }));
      const shown = ['ammo', 'weapon', 'armor'].filter(k => getComputedStyle(document.querySelector('.ci-' + k + '-only')).display !== 'none').join();
      f.qty.value = 3;
      document.getElementById('ci-add-ammo-damage').click();
      const row = document.querySelector('#ci-ammo-damage-rows .ci-damage-row');
      row.querySelector('.ci-dice')._setDice('2d4');
      row.querySelector('.ci-damage-type').value = 'fire';
      f.ammoArea.value = 5; f.ammoSave.value = 'dex'; f.ammoDc.value = 13; f.ammoEffect.value = 'The ground burns.';
      document.getElementById('custom-item-submit').click();
      return shown + ' | ' + JSON.stringify(CharStore.lv('customItems').find(d => d.name === 'Arrow of Fire')?.ammo);
    })()`); await sleep(150);
    check('Ammunition in the builder shows its own section, and saves what fires it, its damage and where it lands', ammoBuilt === 'ammo | {"for":"bow-crossbow","bonus":0,"damage":[{"dice":"2d4","flat":0,"type":"fire"}],"magical":false,"area":5,"save":"dex","dc":13,"effect":"The ground burns.","slay":null}', ammoBuilt);
    const ammoMagic = await b.evaluate(`(() => {
      Sheet.openCustomItemModal();
      const f = document.getElementById('custom-item-form');
      f.category.value = 'ammo'; f.category.dispatchEvent(new Event('change', { bubbles: true }));
      const out = [f.ammoMagical.checked];
      f.rarity.value = 'rare'; f.rarity.dispatchEvent(new Event('change', { bubbles: true })); out.push(f.ammoMagical.checked);
      f.rarity.value = 'none'; f.rarity.dispatchEvent(new Event('change', { bubbles: true }));
      f.ammoBonus.value = 1; f.ammoBonus.dispatchEvent(new Event('input', { bubbles: true })); out.push(f.ammoMagical.checked && f.ammoMagical.disabled);
      const how = () => (document.querySelector('.ci-slay-how').hidden ? '-' : 'how') + (document.querySelector('.ci-slay-dice-field').hidden ? '' : '+dice');
      out.push(how());
      f.ammoSlay.value = 'Undead'; f.ammoSlay.dispatchEvent(new Event('change', { bubbles: true })); out.push(how());
      f.ammoSlayHow.value = 'dice'; f.ammoSlayHow.dispatchEvent(new Event('change', { bubbles: true })); out.push(how());
      document.querySelector('#custom-item-modal .modal-close, #custom-item-modal [data-close], #custom-item-cancel')?.click();
      return out.join();
    })()`);
    check('magical ammunition follows its rarity or bonus, and slaying asks how only once it has a kind', ammoMagic === 'false,true,true,-,how,how+dice', ammoMagic);
    await b.evaluate(`(() => {
      const E = () => Sheet._emptyItemEffects();
      CharStore.sv('customItems', [...CharStore.lv('customItems'),
        { id: 'am2', name: 'Arrow of Undead Slaying', category: 'ammo', rarity: 'uncommon', qty: 1, weight: 0.05, value: '5 gp', effects: E(), ammo: { for: 'bow', bonus: 1, damage: [], magical: true, area: 0, save: '', dc: 0, effect: '', slay: { type: 'Undead', how: 'double', dice: '' } } }]);
      ['Arrow of Fire', 'Arrow of Undead Slaying'].forEach(n => Sheet.addCustomLibraryItem(n));
      Sheet.addItemToInventory(DndData.allItems.find(i => i.name === 'Arrows (20)' && i.source === 'PHB'));
    })()`); await sleep(300);
    const ammoCards = await b.evaluate(`[...document.querySelectorAll('.inv-card')].filter(c => /Arrow/.test(c.textContent)).map(c => c.querySelector('.inv-card-name').textContent + ':' + c.querySelectorAll('.item-kind-badge').length + ':' + (c.querySelector('.inv-card-detail')?.textContent.trim() || '')).sort().join(' | ')`);
    check('an ammunition card is plain like the rules\' arrows: no badges, only its weight and worth', ammoCards === 'Arrow of Fire:0: | Arrow of Undead Slaying:0:0.05 lb. | 5 gp | Arrows (20):0:1 lb. | 1 gp', ammoCards);
    const ammoTip = await b.evaluate(`(() => {
      const c = [...document.querySelectorAll('.inv-card')].find(c => /Undead Slaying/.test(c.textContent));
      c.dispatchEvent(new MouseEvent('mouseenter', { clientX: 200, clientY: 200 }));
      const t = document.getElementById('inv-tooltip');
      const out = [[...t.querySelectorAll('.inv-tooltip-tag')].map(x => x.textContent + (x.querySelector('.item-kind-badge') ? '*' : '')).join(), [...t.querySelectorAll('.inv-tooltip-body p b')].map(x => x.textContent).join(''), t.querySelector('.inv-tooltip-body').textContent.includes('against undead, the weapon\\'s damage dice again')].join(' | ');
      Sheet._hideInvTooltip();
      return out;
    })()`);
    check('its tooltip holds the rest: its kinds and rarity, what fires it, its bonus and slaying', ammoTip === 'Ammunition*,Uncommon,Custom* | Fired from:Magic bonus:Slaying: | true', ammoTip);
    // It's gear: loose with the rest, and it goes in a quiver or a bolt case by what fires it.
    const ammoGear = await b.evaluate(`(() => {
      ['Quiver', 'Crossbow Bolt Case'].forEach(n => Sheet.addItemToInventory(DndData.allItems.find(i => i.name === n && i.source === 'PHB')));
      const inv = () => CharStore.lv('inventory');
      const at = n => (i => (inv().find(c => c.containerKey === i.containerId) || {}).name || '-')(inv().find(i => i.name === n));
      const loose = [...document.querySelectorAll('#inv-gear .inv-card')].filter(c => /Arrow/.test(c.textContent) && c.draggable && !c.closest('.inv-container')).length;
      const out = [inv().filter(i => i.ammo).map(i => i.category).join(), loose];
      const key = n => inv().find(i => i.name === n).containerKey, id = n => inv().find(i => i.name === n).itemId;
      Sheet._moveToContainer(id('Arrow of Undead Slaying'), key('Crossbow Bolt Case')); out.push(at('Arrow of Undead Slaying'));
      Sheet._moveToContainer(id('Arrow of Undead Slaying'), key('Quiver')); out.push(at('Arrow of Undead Slaying'));
      Sheet._moveToContainer(id('Arrow of Fire'), key('Crossbow Bolt Case')); out.push(at('Arrow of Fire'));
      Sheet._moveToContainer(id('Arrow of Fire'), key('Quiver')); out.push(at('Arrow of Fire'));
      return out.join(' | ');
    })()`); await sleep(150);
    check('ammunition is gear: bow arrows go in a quiver, not a bolt case; arrows for both go in either', ammoGear === 'gear,gear | 3 | - | Quiver | Crossbow Bolt Case | Quiver', ammoGear);
    check('exported, it stays ammunition with its kinds', await b.evaluate(`(o => o.category === 'ammo' && o.ammo.for === 'bow' && o.ammo.slay.type === 'Undead')(Sheet._cleanDefForExport(CharStore.lv('customItems').find(d => d.id === 'am2')))`) && await b.evaluate(`JSON.stringify(Sheet._cleanDefForExport({ name: 'X', category: 'gear', tags: ['quest'] }).tags) === '["quest"]'`));
    const ammoRow = n => `[...document.querySelectorAll('#attacks-body tr')].find(r => r.querySelector('.atk-name').value === '${n}')`;
    const ammoOn = n => b.evaluate(`[...${ammoRow(n)}.querySelectorAll('.atk-mods-cell .atk-ammo')].map(x => CharStore.lv('inventory').find(i => i.itemId === x.dataset.ammo).name.split(' ').pop() + (x.getAttribute('aria-pressed') === 'true' ? '*' : '') + x.textContent.trim()).join()`);
    const ammoNums = n => b.evaluate(`(r => r.querySelector('.atk-bonus-btn').textContent + ' ' + r.querySelector('.atk-dice-btn').textContent)(${ammoRow(n)})`);
    const ammoOffered = [await ammoOn('Longbow'), await ammoOn('Shortsword'), await ammoOn('Light Crossbow')].join(' | ');
    check('a ranged attack offers the ammunition its weapon fires, with how many are left', ammoOffered === 'Fire3,Slaying1 |  | Fire3', ammoOffered);
    const fireId = await b.evaluate(`CharStore.lv('inventory').find(i => i.name === 'Arrow of Fire').itemId`);
    const slayId = await b.evaluate(`CharStore.lv('inventory').find(i => i.name === 'Arrow of Undead Slaying').itemId`);
    const loadAmmo = id => b.evaluate(`(r => { const x = r.querySelector('.atk-ammo[data-ammo="${id}"]'); if (x) { x.click(); return; } r.querySelector('.atk-mods-more').click(); document.querySelector('.atk-mods-pop .atk-ammo[data-ammo="${id}"]').click(); })(${ammoRow('Longbow')})`);
    const bare = await ammoNums('Longbow');
    await loadAmmo(fireId); await sleep(100);
    const fired = await ammoNums('Longbow');
    check('loading fire arrows adds their 2d4 to the damage, not to the hit', bare === '+6 4–11' && fired === '+6 6–19' && await ammoOn('Longbow') === 'Fire*3,Slaying1', `${bare} → ${fired} / ${await ammoOn('Longbow')}`);
    check('the damage card says what\'s loaded', await b.evaluate(`/Loaded with Arrow of Fire \\(3 left\\)/.test(${ammoRow('Longbow')}.querySelector('.atk-dice-btn')._calcBreakdown.footer)`));
    await b.evaluate(`${ammoRow('Longbow')}.querySelector('.atk-bonus-btn').click()`); await sleep(400);
    check('an attack uses one from the quiver, and says how many are left', await b.evaluate(`(i => i.qty === 2 && CharStore.lv('inventory').find(c => c.containerKey === i.containerId)?.name === 'Quiver')(CharStore.lv('inventory').find(i => i.name === 'Arrow of Fire')) && [...document.querySelectorAll('.undo-toast')].some(t => /Fired Arrow of Fire: 2 left/.test(t.textContent))`));
    await b.evaluate(`document.querySelectorAll('.choice-overlay').forEach(o => o.remove())`);
    await b.evaluate(`${ammoRow('Longbow')}.querySelector('.atk-dice-btn').click()`); await sleep(300);
    const fireCard = await b.evaluate(`(c => c && [...c.querySelectorAll('.dmg-line')].map(l => l.querySelector('.roll-row-label').textContent).join() + ' | ' + c.querySelector('.dmg-impact')?.textContent)(document.querySelector('.dmg-card'))`);
    check('its damage has a line of its own, and the window says where it lands', fireCard === 'Longbow,Arrow of Fire,Dexterity modifier | Where it lands: Within 5 feet, a DC 13 Dexterity saving throw: The ground burns.', fireCard);
    await b.evaluate(`document.querySelectorAll('.choice-overlay').forEach(o => o.remove())`);
    // One at a time: loading the slaying arrow unloads the fire.
    await loadAmmo(slayId); await sleep(100);
    const slayNums = await ammoNums('Longbow');
    check('one kind is loaded at a time; a +1 arrow adds to the hit and the damage, slaying stays out of the range', await ammoOn('Longbow') === 'Fire2,Slaying*1' && slayNums === '+7 5–12', `${await ammoOn('Longbow')} / ${slayNums}`);
    await b.evaluate(`document.querySelector('.atk-mods-pop') && Sheet._closeAttackModsPop?.()`);
    await b.evaluate(`${ammoRow('Longbow')}.querySelector('.atk-bonus-btn').click()`); await sleep(400);
    await b.evaluate(`document.querySelectorAll('.choice-overlay').forEach(o => o.remove())`);
    const lastShot = [await b.evaluate(`JSON.stringify(CharStore.lv('inventory').filter(i => i.ammo).map(i => i.name + ' ' + i.qty))`), await ammoNums('Longbow'), await ammoOn('Longbow')].join(' | ');
    check('the last one leaves the inventory; the next hit loses its bonus, but this damage still counts it', lastShot === '["Arrow of Fire 2"] | +6 5–12 | Fire2', lastShot);
    await b.evaluate(`${ammoRow('Longbow')}.querySelector('.atk-dice-btn').click()`); await sleep(300);
    const slayCard = await b.evaluate(`(c => { const n = el => parseInt(el.querySelector('.roll-row-total').textContent); const tot = c.querySelector('.roll-row.is-total:not(.is-against)'), ag = c.querySelector('.roll-row.is-against'), cond = c.querySelector('.dmg-line[data-kind="cond"]'); return [cond.querySelector('.roll-row-label').textContent, ag.querySelector('.roll-row-label').textContent, n(ag) === n(tot) + n(cond), !!c.querySelector('.dmg-tag.is-magic')].join(); })(document.querySelector('.dmg-card'))`);
    check('slaying damage is a line apart, with its own total against that kind', slayCard === 'Against undead,Total against undead,true,true', slayCard);
    await b.evaluate(`document.querySelectorAll('.choice-overlay').forEach(o => o.remove())`); await sleep(50);
    check('once the damage is rolled, the arrow that flew no longer counts', await ammoNums('Longbow') === '+6 4–11', await ammoNums('Longbow'));
    await b.evaluate(`(t => t && t.click())([...document.querySelectorAll('.undo-toast button')].find(x => /^Undo$/i.test(x.textContent.trim())))`); await sleep(200);
    const ammoUndone = [await b.evaluate(`JSON.stringify(CharStore.lv('inventory').filter(i => i.ammo).map(i => i.name + ' ' + i.qty))`), await ammoOn('Longbow')].join(' | ');
    check('undo puts the last arrow back in its quiver, still loaded', ammoUndone === '["Arrow of Fire 2","Arrow of Undead Slaying 1"] | Fire2,Slaying*1' && await b.evaluate(`(i => CharStore.lv('inventory').find(c => c.containerKey === i.containerId)?.name === 'Quiver')(CharStore.lv('inventory').find(i => i.name === 'Arrow of Undead Slaying'))`), ammoUndone);
    const reopened = await b.evaluate(`(() => { Sheet.editCustomLibraryItem(CharStore.lv('customItems').find(d => d.name === 'Arrow of Fire').id); const f = document.getElementById('custom-item-form'); return [f.category.value, f.ammoArea.value, f.ammoSave.value, f.ammoDc.value, document.querySelector('#ci-ammo-damage-rows .ci-dice').dataset.value, document.querySelector('#ci-ammo-damage-rows .ci-damage-type').value].join(); })()`);
    check('editing it brings every field back', reopened === 'ammo,5,dex,13,2d4,fire', reopened);
    await b.evaluate(`document.getElementById('custom-item-cancel').click()`); await sleep(100);

    console.log('\n-- The custom items library: search, add several, how many you have');
    await openFixture(b, { charClass: 'Ranger', charLevel: '5', dex: 16 });
    await dismissPrompts(b);
    await b.evaluate(`(() => {
      const E = () => Sheet._emptyItemEffects();
      const A = (type, extra = {}) => ({ for: 'bow-crossbow', bonus: 0, damage: [], magical: true, area: 0, save: '', dc: 0, effect: '', slay: null, ...extra });
      const lib = [
        { id: 'lw', name: 'Ring of Warding', category: 'magic', rarity: 'very rare', qty: 1, effects: { ...E(), ac: 1 } },
        { id: 'lf', name: 'Arrow of Fire', category: 'ammo', rarity: 'common', qty: 1, ammo: A('', { damage: [{ dice: '2d4', type: 'fire' }] }) },
        ...['Beast', 'Dragon', 'Undead', 'Fiend', 'Giant', 'Ooze', 'Plant', 'Fey', 'Celestial', 'Construct', 'Elemental', 'Humanoid', 'Monstrosity', 'Aberration'].map((t, i) => ({ id: 'ls' + i, name: \`Arrow of \${t} Slaying\`, category: 'ammo', rarity: 'uncommon', ammo: A('', { slay: { type: t, how: 'double', dice: '' } }) })),
      ];
      CharStore.sv('customItems', lib); CharStore.sv('inventory', []);
      Sheet.addCustomLibraryItem('Ring of Warding'); Sheet.addCustomLibraryItem('Arrow of Fire'); Sheet.addCustomLibraryItem('Arrow of Fire');
      const inv = CharStore.lv('inventory'); inv.filter(i => i.name === 'Arrow of Fire')[0].qty = 20; CharStore.sv('inventory', inv); Sheet.renderInventory();
      Sheet.openCustomItemsManager();
    })()`); await sleep(300);
    check('ammunition stays out of the Magic Items panel; a magic ring is in it', await b.evaluate(`[...document.querySelectorAll('#magic-items-list .feat-card')].map(c => c.querySelector('.feat-card-name').textContent.trim()).join()`) === 'Ring of Warding', await b.evaluate(`[...document.querySelectorAll('#magic-items-list .feat-card')].map(c => c.textContent.trim().slice(0, 30)).join(' | ')`));
    const libRows = await b.evaluate(`[...document.querySelectorAll('#ci-manager-list .ci-mgr-row')].slice(0, 3).map(r => r.querySelector('.ci-mgr-meta').textContent + ' = ' + r.querySelector('.ci-mgr-col-onsheet').textContent.trim()).join(' | ')`);
    check('a row names its kind and rarity properly, and how many you have in a column of its own', libRows === 'Wondrous item · Very Rare · +1 AC = 1 | Ammunition · Common · +2d4 fire = 21 | Ammunition · Uncommon · Beast slaying = —', libRows);
    check('a name wears its rarity, as in the inventory', await b.evaluate(`(r => r.querySelector('.ci-mgr-name').dataset.rarity === 'very-rare')(document.querySelector('#ci-manager-list .ci-mgr-row'))`));
    const libScroll = await b.evaluate(`(() => { const d = document.querySelector('.ci-manager-dialog'), s = document.querySelector('.ci-mgr-scroll'), t = document.querySelector('.ci-manager-toolbar'); const before = t.getBoundingClientRect().top; s.scrollTop = 400; const dr = d.getBoundingClientRect(), sr = s.getBoundingClientRect(); return [getComputedStyle(d).overflowY, getComputedStyle(s).overflowY, s.scrollHeight > s.clientHeight, sr.right <= dr.right - 1, t.getBoundingClientRect().top === before, getComputedStyle(document.querySelector('.ci-mgr-table thead th')).position].join(); })()`);
    check('only the list scrolls, inside the frame; the toolbar and the column names stay put', libScroll === 'hidden,auto,true,true,true,sticky', libScroll);
    const libSearch = await b.evaluate(`(() => {
      const q = document.getElementById('ci-mgr-search'); q.value = 'slaying'; q.dispatchEvent(new Event('input', { bubbles: true }));
      const shown = [...document.querySelectorAll('#ci-manager-list .ci-mgr-row')].filter(r => !r.hidden).length;
      document.getElementById('ci-mgr-selectall').click();
      const add = document.getElementById('ci-mgr-addsel');
      const label = add.disabled + ' ' + add.textContent.replace(/\\s+/g, ' ').trim();
      q.value = 'dragon slaying'; q.dispatchEvent(new Event('input', { bubbles: true }));
      const narrowed = [...document.querySelectorAll('#ci-manager-list .ci-mgr-row')].filter(r => !r.hidden).map(r => r.dataset.id).join() + ' ' + add.textContent.replace(/\\s+/g, ' ').trim();
      q.value = 'zzz'; q.dispatchEvent(new Event('input', { bubbles: true }));
      const none = !document.getElementById('ci-manager-nomatch').hidden;
      q.value = 'slaying'; q.dispatchEvent(new Event('input', { bubbles: true }));
      return [shown, label, narrowed, none].join(' | ');
    })()`);
    check('the search shows only what matches every word, and what it hides isn\'t counted as picked', libSearch === '14 | false + Add14 | ls1 + Add1 | true', libSearch);
    await b.evaluate(`document.getElementById('ci-mgr-addsel').click()`); await sleep(200);
    const libAdded = await b.evaluate(`[CharStore.lv('inventory').filter(i => /Slaying/.test(i.name)).length, [...document.querySelectorAll('.toast, [class*="toast"]')].some(t => /14 items added to your inventory/.test(t.textContent)), [...document.querySelectorAll('#ci-manager-list .ci-mgr-row')].filter(r => !r.hidden && r.querySelector('.ci-mgr-check').checked).length, document.getElementById('ci-mgr-addsel').disabled].join()`);
    check('Add puts every picked item in the inventory at once, then clears the picks', libAdded === '14,true,0,true', libAdded);
    await b.evaluate(`Sheet._closeCustomItemsManager()`);
    check('the builder\'s item-kind hint reads as a hint, not in capitals', await b.evaluate(`getComputedStyle(document.querySelector('.ci-kinds-label .ci-hint')).textTransform`) === 'none');

    console.log('\n-- Tattoos: made in the builder, on the skin');
    await openFixture(b, { charClass: 'Warlock', charLevel: '5', cha: 16 });
    await dismissPrompts(b);
    const tatBuilt = await b.evaluate(`(() => {
      CharStore.sv('inventory', []); CharStore.sv('customItems', []);
      Sheet.openCustomItemModal();
      const f = document.getElementById('custom-item-form');
      f.name.value = 'Starlit Tattoo';
      f.category.value = 'tattoo'; f.category.dispatchEvent(new Event('change', { bubbles: true }));
      const shown = ['tattoo', 'ammo', 'weapon', 'armor'].filter(k => getComputedStyle(document.querySelector('.ci-' + k + '-only')).display !== 'none').join();
      const hidden = [...document.querySelectorAll('.ci-not-tattoo')].map(e => getComputedStyle(e).display).join();
      f.qty.value = 3; f.weight.value = 2;
      f.rarity.value = 'uncommon'; f.placement.value = 'Left forearm'; f.reqAttune.checked = true; f.fx_ac.value = 1;
      document.getElementById('custom-item-save-add').click();
      const d = CharStore.lv('customItems')[0];
      return [shown, hidden, d.category, d.qty, d.weight, d.placement, d.reqAttune].join(' | ');
    })()`); await sleep(300);
    check('Tattoo in the builder shows where it is, and has no quantity or weight', tatBuilt === 'tattoo | none,none | tattoo | 1 | 0 | Left forearm | true', tatBuilt);
    const tatCard = await b.evaluate(`(c => [c.querySelector('.inv-card-name').textContent, [...c.querySelectorAll('.item-kind-badge')].map(x => x.dataset.kind).join(','), c.querySelector('.inv-card-detail').textContent.trim(), !!c.querySelector('.qty-controls'), c.draggable, c.querySelector('.inv-attune-pill')?.textContent, c.querySelector('.inv-merge-btn').hidden].join(' | '))(document.querySelector('#inv-gear .inv-card'))`);
    check('in the inventory it says where it is, with no quantity, no stacks to merge and no dragging into a bag', tatCard === 'Starlit Tattoo | custom,tattoo | Left forearm | uncommon | false | false | Not attuned | true', tatCard);
    check('a magic tattoo is a magic item; a plain one isn\'t', await b.evaluate(`(() => {
      const before = [...document.querySelectorAll('#magic-items-list .feat-card')].map(c => c.querySelector('.feat-card-name').textContent.trim()).join();
      CharStore.sv('customItems', [...CharStore.lv('customItems'), { id: 'tp', name: 'Moon Tattoo', category: 'tattoo', rarity: 'none', qty: 1, placement: 'Shoulder' }]);
      Sheet.addCustomLibraryItem('Moon Tattoo');
      const after = [...document.querySelectorAll('#magic-items-list .feat-card')].map(c => c.querySelector('.feat-card-name').textContent.trim()).join();
      return before === 'Starlit Tattoo' && after === 'Starlit Tattoo';
    })()`));
    const tatTip = await b.evaluate(`(() => { const c = [...document.querySelectorAll('.inv-card')].find(c => /Moon Tattoo/.test(c.textContent)); c.dispatchEvent(new MouseEvent('mouseenter', { clientX: 200, clientY: 200 })); const t = [...document.querySelectorAll('#inv-tooltip .inv-tooltip-tag')].map(x => x.textContent).join(); Sheet._hideInvTooltip(); return t; })()`);
    check('its tooltip names it a tattoo and says where it is', tatTip === 'Tattoo,Shoulder', tatTip);
    const tatLib = await b.evaluate(`(() => {
      Sheet.openCustomItemsManager();
      const meta = document.querySelector('#ci-manager-list .ci-mgr-row .ci-mgr-meta').textContent;
      Sheet._closeCustomItemsManager();
      const out = Sheet._cleanDefForExport(CharStore.lv('customItems')[0]);
      Sheet.editCustomLibraryItem(CharStore.lv('customItems')[0].id);
      const f = document.getElementById('custom-item-form');
      const back = [f.category.value, f.placement.value, getComputedStyle(f.qty.closest('.ci-field')).display].join('/');
      document.getElementById('custom-item-cancel').click();
      return [meta, out.category + ':' + out.placement, back].join(' | ');
    })()`);
    check('the library names it, an export keeps where it is, and editing brings it back', tatLib === 'Tattoo · Uncommon · +1 AC | tattoo:Left forearm | tattoo/Left forearm/none', tatLib);
    const tatRules = await b.evaluate(`(() => {
      const t = DndData.allItems.find(i => i.name === 'Coiling Grasp Tattoo');
      if (!t) return 'no data';
      Sheet.addItemToInventory(t);
      const c = [...document.querySelectorAll('#inv-gear .inv-card')].find(c => c.querySelector('.inv-card-name').textContent === 'Coiling Grasp Tattoo');
      return [...c.querySelectorAll('.item-kind-badge')].map(x => x.dataset.kind).join(',') + ' ' + !!c.querySelector('.qty-controls');
    })()`);
    check('a tattoo from Tasha\'s wears the badge and has no quantity either', tatRules === 'tattoo false', tatRules);

    console.log('\n-- Ranger and Rogue features, applied from the class, subclass and choices');
    const RGR = { charClass: 'Ranger', spellcastingAbility: 'wis', str: 12, dex: 18, con: 14, int: 10, wis: 16, cha: 14, saveProf_str: true, saveProf_dex: true,
      skillProf_survival: true, skillProf_stealth: true, skillProf_perception: true, classWeaponProf: ['simple', 'martial'], languages: ['Common'], hpMax: 100, hpCurrent: 100,
      inventory: [{ name: 'Longbow', category: 'weapon', qty: 1, itemId: 'w1', equipped: true }],
      attacks: [{ name: 'Longbow', ability: 'dex', prof: true, damageDice: '1d8', damageType: 'Piercing' }] };
    const ROG = { charClass: 'Rogue', str: 10, dex: 18, con: 14, int: 12, wis: 12, cha: 16, saveProf_dex: true, saveProf_int: true,
      skillProf_stealth: true, skillProf_perception: true, skillProf_deception: true, classWeaponProf: ['simple', 'rapiers'], toolProficiencies: ["Thieves' Tools"], languages: ['Common'],
      inventory: [{ name: 'Rapier', category: 'weapon', qty: 1, itemId: 'w1', equipped: true }],
      attacks: [{ name: 'Rapier', ability: 'dex', prof: true, damageDice: '1d8', damageType: 'Piercing' }] };
    const pendingIds = () => b.evaluate(`[...ContentPacks.pendingChoices(CharStore.activeData, Sheet._characterClasses()), ...ClassFeatures.pendingChoices()].map(x => x.choice.id).join(',') || 'none'`);
    const switchText = () => b.evaluate(`[...document.querySelectorAll('#attacks-body tr .atk-mod-text')].map(t => t.textContent).join(' | ')`);

    // Gloom Stalker: Dread Ambusher's Wisdom on initiative, Umbral Sight, Iron Mind.
    await openFixture(b, { ...RGR, charSubclass: 'Gloom Stalker', charLevel: '7' });
    await dismissPrompts(b);
    const gsInit = await b.evaluate(`document.getElementById('initiative').textContent + ' ' + document.getElementById('initiative')._calcBreakdown.parts.map(x => x.label + ' ' + x.value).join(', ')`);
    check('Dread Ambusher adds Wisdom to initiative (the bug that started this)', gsInit === '+7 Dexterity modifier 4, Dread Ambusher 3', gsInit);
    const gsDark = await b.evaluate(`(() => { const c = document.querySelector('.trait-stat[data-kind="darkvision"]'); return c ? c.querySelector('.trait-stat-value').textContent + ' ' + /From Umbral Sight/.test(c.title) : 'none'; })()`);
    check('Umbral Sight gives a human darkvision of 60 feet', gsDark === '60 ft. true', gsDark);
    const gsSave = await b.evaluate(`(() => {
      Sheet._setSaveEditing(true);
      const row = document.querySelector('.save-tile[data-save-ab="wis"]'); row.click();
      const r = [document.getElementById('save-wis').textContent, row.querySelector('.save-prof').checked, CharStore.lv('saveProf_wis', false), row.title].join(' | ');
      Sheet._setSaveEditing(false); return r;
    })()`);
    check('Iron Mind marks Wisdom saves, which a click in Edit can\'t take away (and nothing is stored)', gsSave === '+6 | true | false | Proficient in Wisdom saves, from Iron Mind', gsSave);
    check('Iron Mind asks nothing of a ranger without Wisdom saves (Favored Enemy asks its languages)', await pendingIds() === 'favored-enemy-language-1,favored-enemy-language-6', await pendingIds());
    await openFixture(b, { ...RGR, charRace: 'Elf', charSubrace: 'High', charSubclass: 'Gloom Stalker', charLevel: '3' });
    await dismissPrompts(b);
    check('an elf\'s darkvision goes 30 feet further', await b.evaluate(`document.querySelector('.trait-stat[data-kind="darkvision"] .trait-stat-value')?.textContent`) === '90 ft.');
    await openFixture(b, { ...RGR, charClass: 'Cleric', charSubclass: 'Life Domain', charLevel: '1', saveProf_str: false, saveProf_dex: false, saveProf_wis: true, saveProf_cha: true,
      multiclasses: [{ className: 'Ranger', level: 7 }], mcSubclass_Ranger: 'Gloom Stalker' });
    await dismissPrompts(b);
    const ironAsk = await pendingIds();
    await b.evaluate(`CharStore.sv('subclassChoices', { ...CharStore.lv('subclassChoices', {}), 'Ranger:Gloom Stalker:iron-mind': 'Charisma' }); Sheet.recalcAll()`);
    const ironSaves = await b.evaluate(`['int', 'cha'].map(a => document.getElementById('save-' + a).textContent).join(' ')`);
    check('a cleric who becomes a Gloom Stalker has Wisdom saves already: Iron Mind asks for another, and gives it', ironAsk.includes('iron-mind') && ironSaves === '+0 +5', `${ironAsk} / ${ironSaves}`);

    // Hunter: the features picked. Colossus Slayer on an attack, Steel Will, Uncanny Dodge.
    await openFixture(b, { ...RGR, charSubclass: 'Hunter', charLevel: '15',
      subclassChoices: { 'Ranger:Hunter:hunters-prey': 'Colossus Slayer', 'Ranger:Hunter:defensive-tactics': 'Steel Will', 'Ranger:Hunter:multiattack': 'Volley', 'Ranger:Hunter:superior-hunters-defense': 'Uncanny Dodge' } });
    await dismissPrompts(b);
    check('Colossus Slayer is a switch on the attack', await switchText() === 'Colossus Slayer+1d8, once a turn', await switchText());
    await b.evaluate(`document.querySelector('#attacks-body tr .atk-feat[data-feat="cf-colossus"]').click()`); await sleep(150);
    const colossus = await b.evaluate(`(() => { const d = document.querySelector('#attacks-body tr .atk-dice-btn'); return d.textContent + ' | ' + /Includes 1d8 from Colossus Slayer/.test(d._calcBreakdown?.footer || ''); })()`);
    check('switched on, the damage includes its 1d8', colossus === '6–20 | true', colossus);
    const hunterDef = await b.evaluate(`Sheet._conditionDefenses().map(d => d.cond + ':' + d.kind + ':' + d.sources.map(s => s.from).join('/')).join(', ')`);
    check('Steel Will: advantage on saves against being frightened', hunterDef === 'Frightened:adv:Steel Will', hunterDef);
    await b.evaluate(`Sheet._openDamageTypeModal(9)`); await sleep(150);
    const dodgeBefore = await b.evaluate(`document.querySelector('#dmg-reactions').textContent.trim() + ' | ' + document.querySelector('.dmg-type-btn[data-dmg-type="slashing"] .dmg-result').textContent`);
    await b.evaluate(`document.querySelector('#dmg-reactions input').click()`); await sleep(80);
    const dodgeAfter = await b.evaluate(`document.querySelector('.dmg-type-btn[data-dmg-type="slashing"] .dmg-result').textContent`);
    await b.evaluate(`document.querySelector('.dmg-type-btn[data-dmg-type="slashing"]').click()`); await sleep(200);
    const dodgeHp = await b.evaluate(`CharStore.lv('hpCurrent')`);
    check('Uncanny Dodge is a switch in the damage window that halves the hit', dodgeBefore === 'Uncanny Dodge (half damage) | → 9' && dodgeAfter === '→ 4' && Number(dodgeHp) === 96, `${dodgeBefore} / ${dodgeAfter} / ${dodgeHp}`);

    // Optional features, taken on the Features tab: Deft Explorer, then Favored Foe.
    await openFixture(b, { ...RGR, charSubclass: 'Hunter', charLevel: '14', subclassChoices: { 'Ranger:Hunter:hunters-prey': 'Horde Breaker', 'Ranger:Hunter:defensive-tactics': 'Escape the Horde', 'Ranger:Hunter:multiattack': 'Volley' } });
    await dismissPrompts(b);
    const optButtons = await b.evaluate(`[...document.querySelectorAll('#full-optfeat-list [data-opt-feature]')].map(x => x.dataset.optFeature).join(',') + ' | ' + document.querySelector('#full-optfeat-list .optfeat-replaces')?.textContent + ' | ' + [...document.querySelectorAll('#full-class-features [data-opt-feature]')].length`);
    check('the Features tab offers each optional feature the level has reached, in a box of its own', optButtons === "Deft Explorer,Favored Foe,Spellcasting Focus,Additional Ranger Spells,Primal Awareness,Martial Versatility,Nature's Veil | In place of Natural Explorer. | 0", optButtons);
    await b.evaluate(`document.querySelector('#full-optfeat-list [data-opt-feature="Deft Explorer"]').click()`); await sleep(300);
    const asked = [];
    for (let i = 0; i < 8; i++) {
      const title = await b.evaluate(`document.querySelector('#subclass-choice-modal .levelup-title-label')?.textContent || ''`);
      if (!title) break;
      const cards = await b.evaluate(`[...document.querySelectorAll('#subclass-choice-modal .lu-opt-card')].map(c => c.dataset.opt).join(',')`);
      asked.push(title);
      const pick = title === 'Favored Enemy' ? ['None'] : cards.includes('stealth') ? ['stealth'] : ['Elvish', 'Sylvan'];
      await b.evaluate(`(() => { const m = document.getElementById('subclass-choice-modal'); ${JSON.stringify(pick)}.forEach(v => m.querySelector('.lu-opt-card[data-opt="' + v + '"]').click()); m.querySelector('#subclass-choice-confirm').click(); })()`);
      await sleep(250);
    }
    check('taking Deft Explorer asks for Canny\'s skill and languages (after Favored Enemy\'s)', asked.join(',') === 'Favored Enemy,Favored Enemy,Favored Enemy,Canny,Canny', asked.join(','));
    const deft = await b.evaluate(`[document.getElementById('skill-stealth').textContent, Sheet.getProficiencies().langs.map(l => l.name).join('/'), Sheet._speedInfo().effective, Sheet._speedInfo().other.map(o => o.kind + ' ' + o.value).join('/'),
      (CharStore.lv('resources') || []).map(r => r.name + ' ' + r.max).join('/'), [...document.querySelectorAll('#full-class-features .feature-entry-name')].some(e => e.textContent.trim() === 'Natural Explorer')].join(' | ')`);
    check('Canny\'s expertise and languages, Roving\'s speeds and Tireless count, and Natural Explorer goes', deft === '+14 | Common/Elvish/Sylvan | 35 | Climb 35/Swim 35 | Tireless 5 | false', deft);
    const deftListed = await b.evaluate(`[...document.querySelectorAll('#full-class-features [data-opt-feature]')].map(x => x.dataset.optFeature + ': ' + x.textContent).join(',') + ' | ' + !!document.querySelector('#full-optfeat-list [data-opt-feature="Deft Explorer"]')`);
    check('taken, Deft Explorer moves to the class features, with a way to stop using it', deftListed === 'Deft Explorer: Stop using it | false', deftListed);
    await b.evaluate(`document.querySelector('#full-optfeat-list [data-opt-feature="Favored Foe"]').click()`); await sleep(300);
    await dismissPrompts(b);
    const foe = await b.evaluate(`[ClassFeatures.pendingChoices().length, (CharStore.lv('resources') || []).map(r => r.name + ' ' + r.max).join('/'), [...document.querySelectorAll('#attacks-body tr .atk-mod-text')].map(t => t.textContent).join('/'), [...document.querySelectorAll('#full-class-features .feature-entry-name')].some(e => e.textContent.trim() === 'Favored Enemy')].join(' | ')`);
    check('Favored Foe: its uses, a 1d8 switch at level 14, and Favored Enemy (and its languages) gone', foe === '0 | Tireless 5/Favored Foe 5 | Favored Foe+1d8, once a turn | false', foe);
    await openFixture(b, { ...RGR, charSubclass: 'Hunter', charLevel: '5', optionalFeatures: ['Deft Explorer', 'Favored Foe'], subclassChoices: { 'Ranger:Hunter:hunters-prey': 'Horde Breaker' } });
    await dismissPrompts(b);
    const luFoe = await b.evaluate(`(async () => {
      LevelUp.open(); LevelUp._newLevel = 6; LevelUp._buildModal(); await new Promise(r => setTimeout(r, 400));
      const sec = document.getElementById('lu-level-section-6');
      const r = [!!document.getElementById('lu-fav-enemy-section-6'), !!document.getElementById('lu-fav-terrain-section-6'),
        [...sec.querySelectorAll('.lu-feature-name')].map(n => n.textContent.trim()).filter(t => /Explorer|Favored/.test(t)).join('/'), sec.querySelectorAll('.lu-opt-feat-check').length].join(' | ');
      LevelUp.close(); return r;
    })()`);
    check('with Favored Foe and Deft Explorer, level 6 asks for no favored enemy or terrain, and Roving just comes', luFoe === 'false | false | Deft Explorer Improvement | 0', luFoe);

    // Fey Wanderer: Otherworldly Glamour, Dreadful Strikes, Beguiling Twist.
    await openFixture(b, { ...RGR, charSubclass: 'Fey Wanderer', charLevel: '11', subclassChoices: { 'Ranger:Fey Wanderer:otherworldly-glamour': 'Persuasion' } });
    await dismissPrompts(b);
    const fey = await b.evaluate(`[document.getElementById('skill-persuasion').textContent, document.getElementById('skill-intimidation').textContent, Sheet._abilityCheckMod('cha'),
      [...document.querySelectorAll('#attacks-body tr .atk-mod-text')].map(t => t.textContent).join('/'), Sheet._conditionDefenses().map(d => d.cond + ':' + d.kind).join('/')].join(' | ')`);
    check('Otherworldly Glamour: Persuasion, and Wisdom on Charisma checks; Dreadful Strikes; Beguiling Twist', fey === '+9 | +5 | 5 | Dreadful Strikes+1d6 psychic, once a turn | Charmed:adv/Frightened:adv', fey);

    // Rogue: Slippery Mind, Reliable Talent, Rakish Audacity, Scout, the kits, Psychic Blades.
    await openFixture(b, { ...ROG, charSubclass: 'Swashbuckler', charLevel: '15' });
    await dismissPrompts(b);
    const swash = await b.evaluate(`[document.getElementById('initiative').textContent, document.getElementById('save-wis').textContent].join(' ')`);
    check('Rakish Audacity adds Charisma to initiative; Slippery Mind gives Wisdom saves', swash === '+7 +6', swash);
    await openFixture(b, { ...ROG, charSubclass: 'Scout', charLevel: '13' });
    await dismissPrompts(b);
    const reliable = await b.evaluate(`(() => {
      const r = Math.random; Math.random = () => 0.05;
      document.getElementById('skill-stealth').click(); const a = document.querySelector('.roll-toast-label').textContent + ' ' + document.querySelector('.roll-toast-total').textContent;
      document.getElementById('skill-history').click(); const c = document.querySelector('.roll-toast-label').textContent + ' ' + document.querySelector('.roll-toast-total').textContent;
      Math.random = r; return a + ' / ' + c;
    })()`);
    check('Reliable Talent: a 2 counts as 10 on a skill with proficiency, not on one without', reliable === 'Stealth Check (Reliable Talent) 19 / History Check 3', reliable);
    const scout = await b.evaluate(`(() => {
      const t = document.querySelector('.skill-state-toggle[data-skill="survival"]'); t.click();
      document.getElementById('initiative').click();
      return [document.getElementById('skill-nature').textContent, t.dataset.state, CharStore.lv('skillProf_survival', false), Sheet._speedInfo().effective, document.querySelector('.roll-toast-label').textContent].join(' | ');
    })()`);
    check('Scout: Survivalist\'s expertise (fixed), Superior Mobility, and Ambush Master\'s advantage on initiative', scout === '+11 | 2 | false | 40 | Initiative (Adv: Ambush Master)', scout);
    await openFixture(b, { ...ROG, charSubclass: 'Assassin', charLevel: '3' });
    await dismissPrompts(b);
    check('Assassin: disguise and poisoner\'s kits', await b.evaluate(`Sheet.getProficiencies().tools.map(t => t.name).join(', ')`) === "Thieves' Tools, Disguise Kit, Poisoner's Kit");
    await openFixture(b, { ...ROG, charSubclass: 'Mastermind', charLevel: '3' });
    await dismissPrompts(b);
    const mmAsk = await pendingIds();
    await b.evaluate(`CharStore.sv('subclassChoices', { 'Rogue:Mastermind:gaming-set': 'Dragonchess Set', 'Rogue:Mastermind:languages': ['Dwarvish', 'Infernal'] }); Sheet.migrateSubclassGrants(); Sheet.recalcAll()`); await sleep(150);
    await dismissPrompts(b);
    const mm = await b.evaluate(`Sheet.getProficiencies().tools.map(t => t.name).join(', ') + ' / ' + Sheet.getProficiencies().langs.map(l => l.name).join(', ')`);
    check('Mastermind: two kits, then the gaming set and two languages it asks for', mmAsk === 'gaming-set,languages' && mm === "Thieves' Tools, Disguise Kit, Forgery Kit, Dragonchess Set / Common, Thieves' Cant, Dwarvish, Infernal", `${mmAsk} / ${mm}`);
    await openFixture(b, { ...ROG, charSubclass: 'Soulknife', charLevel: '5' });
    await dismissPrompts(b);
    const blades = await b.evaluate(`(() => {
      const tr = document.querySelector('#attacks-body tr'), n = tr.querySelector('.atk-name');
      n.readOnly = false; n.value = 'Psychic Blades'; n.dispatchEvent(new Event('change', { bubbles: true }));
      return [tr.querySelector('.atk-dice-edit').value, tr.querySelector('.atk-type').value, tr.querySelector('.atk-prof-cb').dataset.state, tr.querySelector('.atk-sub')?.textContent, [...tr.querySelectorAll('.atk-mod-text b')].map(x => x.textContent).join('/')].join(' | ');
    })()`);
    check('Psychic Blades: in the attack list, a finesse thrown weapon that can Sneak Attack', blades === '1d6 | Psychic | 1 | 60/120 ft | Sneak Attack', blades);

    // A moment's features: no question when rolling; a right-click offers advantage or disadvantage,
    // says when a feature gives one, and adds a moment's bonus ticked there.
    await openFixture(b, { ...RGR, charSubclass: 'Hunter', charLevel: '8', skillProf_nature: true, favoredEnemies: ['Undead'], favoredTerrains: ['Forest'],
      subclassChoices: { 'Ranger::favored-enemy-language-1': ['None'], 'Ranger::favored-enemy-language-6': ['None'] } });
    await dismissPrompts(b);
    const menuRoll = async (sel, mode, tick = []) => b.evaluate(`(() => {
      document.querySelectorAll('.roll-toast').forEach(t => t.remove());
      document.querySelector('${sel}').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }));
      const m = document.querySelector('.roll-menu');
      if (!m) return 'no menu';
      const said = [...m.querySelectorAll('.roll-menu-when, .roll-menu-extra')].map(x => x.textContent.trim()).join(' + ') || 'nothing';
      ${JSON.stringify(tick)}.forEach(i => m.querySelectorAll('.roll-menu-extra input')[i].click());
      m.querySelector('.roll-menu-btn[data-mode="${mode}"]').click();
      return said + ' => ' + (document.querySelector('.roll-toast-label')?.textContent || 'no roll') + (document.querySelector('.roll-menu') ? ' (menu open)' : '');
    })()`);
    const plainSurvival = await b.evaluate(`(() => { document.querySelectorAll('.roll-toast').forEach(t => t.remove()); document.getElementById('skill-survival').click(); return !document.querySelector('.dice-ask-overlay, .roll-menu') + ' ' + document.querySelector('.roll-toast-label').textContent; })()`);
    check('a left-click rolls at once, with no question', plainSurvival === 'true Survival Check', plainSurvival);
    const sitSurvival = await menuRoll('#skill-survival', 'advantage', [0]);
    check('right-click Survival: when Favored Enemy gives advantage, Natural Explorer to tick; with both, the roll has both', sitSurvival === 'Advantage when tracking Undead · Favored Enemy + Natural Explorer: proficiency bonus doubled (+3)About your favored terrain (Forest) => Survival Check (Natural Explorer: proficiency doubled) (Adv: your choice)', sitSurvival);
    const sitHistory = await menuRoll('#skill-history', 'advantage');
    check('an Intelligence check: recalling the favored enemy (no doubling without proficiency)', sitHistory === 'Advantage when recalling information about Undead · Favored Enemy => History Check (Adv: your choice)', sitHistory);
    const sitStealth = await menuRoll('#skill-stealth', 'disadvantage');
    check('any roll can take disadvantage from the menu', sitStealth === 'nothing => Stealth Check (Disadv: your choice)', sitStealth);
    const sitAfter = await b.evaluate(`(() => { document.querySelectorAll('.roll-toast').forEach(t => t.remove()); document.getElementById('skill-stealth').click(); return document.querySelector('.roll-toast-label').textContent; })()`);
    check('the next roll is plain again', sitAfter === 'Stealth Check', sitAfter);
    const menuKeys = await b.evaluate(`(() => {
      document.getElementById('skill-arcana').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      const m = document.querySelector('.roll-menu');
      const first = document.activeElement === m.querySelector('.roll-menu-btn');
      m.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      const second = document.activeElement.querySelector('.rm-label')?.textContent;
      m.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return first + ' ' + second + ' ' + !document.querySelector('.roll-menu') + ' ' + (Dice.pending === null);
    })()`);
    check('the menu takes focus, the arrows move along it, and Escape closes it with nothing pending', menuKeys === 'true Normal true true', menuKeys);
    const attackDis = await menuRoll('#attacks-body tr .atk-bonus-btn', 'disadvantage');
    check('an attack takes disadvantage from the menu', attackDis === 'nothing => Longbow Attack (Disadv: your choice)', attackDis);
    await openFixture(b, { ...RGR, charSubclass: 'Monster Slayer', charLevel: '18', conditions: ['Blinded'] });
    await dismissPrompts(b);
    const slayerSave = await menuRoll('.save-tile[data-save-ab="wis"]', '', [0]);
    const slayerDie = await b.evaluate(`document.querySelector('.roll-toast-breakdown').textContent.includes(' (1d6) = ')`);
    check('Supernatural Defense, ticked in the menu, adds a d6 to a save against your prey', slayerSave.endsWith('=> Wisdom Save (Supernatural Defense +1d6)') && slayerDie, slayerSave);
    const feral = await b.evaluate(`(() => { document.querySelector('#attacks-body tr .atk-bonus-btn').click(); return document.querySelector('.roll-toast-label').textContent; })()`);
    check('Feral Senses: blinded, the attack has no disadvantage', feral === 'Longbow Attack', feral);
    await openFixture(b, { ...ROG, charSubclass: 'Assassin', charLevel: '5', skillProf_insight: true });
    await dismissPrompts(b);
    const assassinate = await b.evaluate(`(() => {
      const tr = document.querySelector('#attacks-body tr');
      tr.querySelector('.atk-feat[data-feat="cf-assassinate"]').click();
      tr.querySelector('.atk-bonus-btn').click();
      return document.querySelector('.roll-toast-label').textContent;
    })()`);
    check('Assassinate is a switch that gives the attack advantage', assassinate === 'Rapier Attack (Adv: Assassinate)', assassinate);
    await openFixture(b, { ...ROG, charSubclass: 'Inquisitive', charLevel: '3', skillProf_insight: true });
    await dismissPrompts(b);
    await b.evaluate(`window.__rand = Math.random; Math.random = () => 0.05`);
    const deceit = await menuRoll('#skill-insight', '', [0]);
    const deceitTotal = await b.evaluate(`(() => { Math.random = window.__rand; return document.querySelector('.roll-toast-total').textContent; })()`);
    check('Ear for Deceit, ticked: telling a lie, a 2 counts as 8', deceit.endsWith('=> Insight Check (Ear for Deceit)') && deceitTotal === '11', deceit + ' ' + deceitTotal);

    // Conditional advantage: a teal outline on what it could apply to, the moment on hover; an item's too.
    await openFixture(b, { ...RGR, charSubclass: 'Hunter', charLevel: '5', favoredEnemies: ['Undead'], favoredTerrains: ['Forest'],
      subclassChoices: { 'Ranger::favored-enemy-language-1': ['None'] } });
    await dismissPrompts(b);
    const sitGlow = await b.evaluate(`['skill-survival', 'skill-history', 'int-mod', 'skill-stealth', 'save-str'].map(id => id + ':' + document.getElementById(id).classList.contains('cond-sit-glow')).join(' ')`);
    check('a teal outline on each roll a moment\'s feature could apply to', sitGlow === 'skill-survival:true skill-history:true int-mod:true skill-stealth:false save-str:false', sitGlow);
    const sitTip = await b.evaluate(`(() => { const e = document.getElementById('skill-survival'); return Sheet._buildCalcTipHTML(e._calcBreakdown, e._condEffect, e._sitEffect).replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim(); })()`);
    check('hovering it says when, and what it gives', /SOMETIMES|Sometimes/.test(sitTip) && sitTip.includes('Advantage when tracking Undead Favored Enemy') && sitTip.includes('Right-click to roll with it.'), sitTip);
    await openFixture(b, { ...ROG, charSubclass: 'Thief', charLevel: '9', skillProf_perception: true,
      inventory: [
        { name: 'Boots of Quiet', category: 'gear', qty: 1, itemId: 'b1', custom: true, effects: { advantage: [{ roll: 'skill', key: 'stealth' }] } },
        { name: 'Eyes of the Hawk', category: 'gear', qty: 1, itemId: 'e1', custom: true, effects: { advantage: [{ roll: 'skill', key: 'perception', when: 'it relies on sight' }] } },
      ] });
    await dismissPrompts(b);
    const itemGlow = await b.evaluate(`['stealth', 'perception'].map(k => { const e = document.getElementById('skill-' + k); return k + ':' + ['cond-adv-glow', 'cond-sit-glow'].filter(c => e.classList.contains(c)).join('+'); }).join(' ')`);
    check('an item\'s advantage with a moment is teal; one that always applies is green, and makes Supreme Sneak\'s moot', itemGlow === 'stealth:cond-adv-glow perception:cond-sit-glow', itemGlow);
    const itemAsk = await menuRoll('#skill-perception', 'advantage');
    const mootAsk = await menuRoll('#skill-stealth', '');
    check('the menu says when the item gives advantage; with advantage always, there\'s nothing to say', itemAsk === 'Advantage when it relies on sight · Eyes of the Hawk => Perception Check (Adv: your choice)' && mootAsk === 'nothing => Stealth Check (Adv: Boots of Quiet)', itemAsk + ' / ' + mootAsk);
    const itemForm = await b.evaluate(`(() => {
      Sheet.openCustomItemModal();
      document.getElementById('custom-item-form').name.value = 'Keen Nose';
      document.getElementById('ci-add-adv').click();
      const row = document.querySelector('#ci-adv-rows .ci-adv-row');
      row.querySelector('.ci-adv-type').value = 'skill'; row.querySelector('.ci-adv-type').dispatchEvent(new Event('change'));
      row.querySelector('.ci-adv-target').value = 'perception';
      row.querySelector('.ci-adv-when').value = '  it relies on smell ';
      const adv = Sheet._readCustomItemForm().effects.advantage;
      Sheet._closeCustomItemModal();
      return JSON.stringify(adv);
    })()`);
    check('the item creator\'s advantage takes an "only when"', itemForm === '[{"roll":"skill","key":"perception","when":"it relies on smell"}]', itemForm);

    console.log('\n-- Cursed items: penalties, disadvantage, conditions, vulnerability, and a curse that holds');
    const curseFx = { cursed: true, curseLock: true, custom: true, category: 'gear', qty: 1 };
    await openFixture(b, { charClass: 'Fighter', charSubclass: 'Champion', charLevel: '5', str: 16, dex: 14, hpMax: 44, hpCurrent: 44, saveProf_str: true, skillProf_athletics: true,
      classWeaponProf: ['simple', 'martial'],
      inventory: [
        { name: 'Longsword', category: 'weapon', qty: 1, itemId: 'w1', equipped: true },
        { ...curseFx, name: 'Stone of Ill Luck', itemId: 'c1', curse: 'A -2 penalty to ability checks and saving throws.', effects: { checks: -2, saves: { all: -2 } } },
        { ...curseFx, name: 'Infernal Amulet', itemId: 'c2', effects: { disadvantage: [{ roll: 'save', key: 'str' }, { roll: 'check', key: 'str' }] } },
        { ...curseFx, name: 'Javelin of Backbiting', itemId: 'c3', curseLock: false, effects: { disadvantage: [{ roll: 'attack', when: 'attacking with any other weapon' }] } },
        { ...curseFx, name: 'Armor of Vulnerability', itemId: 'c4', reqAttune: true, attuned: true, effects: { dmgDefenses: [{ kind: 'res', type: 'slashing' }, { kind: 'vul', type: 'piercing' }, { kind: 'vul', type: 'bludgeoning' }] } },
      ],
      attacks: [{ name: 'Longsword', ability: 'str', prof: true, damageDice: '1d8', damageType: 'Slashing' }] });
    await dismissPrompts(b);
    const cursePen = await b.evaluate(`[document.getElementById('skill-athletics').textContent, document.getElementById('save-str').textContent, document.getElementById('save-dex').textContent, Sheet._abilityCheckMod('dex')].join(' ')`);
    check('penalties: -2 to every check and save (a Stone of Ill Luck)', cursePen === '+4 +4 +0 0', cursePen);
    const curseDis = await b.evaluate(`(() => {
      const glows = ['save-str', 'skill-athletics', 'str-mod'].map(id => document.getElementById(id).classList.contains('cond-dis-glow')).join(',');
      document.querySelector('.save-tile[data-save-ab="str"]').click();
      return glows + ' | ' + document.querySelector('.roll-toast-label').textContent;
    })()`);
    check('disadvantage that always applies glows orange and counts (an Infernal Amulet)', curseDis === 'true,true,true | Strength Save (Disadv: Infernal Amulet)', curseDis);
    const curseSometimes = await b.evaluate(`(() => {
      const btn = document.querySelector('#attacks-body tr .atk-bonus-btn');
      const dashed = btn.classList.contains('cond-sit-dis');
      btn.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }));
      const said = document.querySelector('.roll-menu .roll-menu-when.is-dis')?.textContent;
      Sheet._closeRollMenu();
      return dashed + ' | ' + said;
    })()`);
    check('disadvantage only at a moment: a dashed outline, and the menu says when', curseSometimes === 'true | Disadvantage when attacking with any other weapon · Javelin of Backbiting', curseSometimes);
    const curseDmg = await b.evaluate(`['slashing', 'piercing', 'bludgeoning', 'fire'].map(t => Sheet._damageDefense(t) || 'normal').join(' ') + ' | ' + (Sheet._resistSet || []).filter(x => x.item).length`);
    check('an item\'s resistance and vulnerabilities count against damage, and show with the resistances', curseDmg === 'resistant vulnerable vulnerable normal | 3', curseDmg);
    const curseBadge = await b.evaluate(`[...document.querySelectorAll('.inv-card')].filter(c => c.querySelector('.item-kind-badge[data-kind="cursed"]')).length`);
    check('cursed items wear a skull', curseBadge === 4, String(curseBadge));
    const curseHold = await b.evaluate(`(async () => {
      const wait = () => new Promise(r => setTimeout(r, 120));
      const stone = () => CharStore.lv('inventory').find(i => i.itemId === 'c1');
      Sheet.toggleItemActive('c1'); await wait();
      const asked = document.querySelector('.dice-ask .choice-title')?.textContent;
      document.querySelector('.curse-ask .curse-ask-keep').click(); await wait();
      const kept = stone().active !== false;
      Sheet.toggleItemActive('c1'); await wait();
      document.querySelector('.curse-ask .curse-ask-break').click(); await wait();
      const freed = stone().active === false && document.getElementById('skill-athletics').textContent;
      Sheet.toggleItemActive('c1'); await wait();
      const back = Sheet._curseHolds(stone());
      Sheet.removeFromInventory('c3'); await wait();
      const javelinGone = !CharStore.lv('inventory').some(i => i.itemId === 'c3') && !document.querySelector('.dice-ask');
      return [asked, kept, freed, back, javelinGone].join(' | ');
    })()`);
    check('a cursed item holds: switching it off asks; kept, it stays; broken, it goes; on again, it holds; one without the hold goes freely', curseHold === 'Stone of Ill Luck is cursed | true | +6 | true | true', curseHold);
    const curseAttune = await b.evaluate(`(async () => {
      Sheet._openRestModal('short'); await new Promise(r => setTimeout(r, 300));
      const row = [...document.querySelectorAll('.rest-attune-row')].find(r => r.textContent.includes('Armor of Vulnerability'));
      if (!row) return 'no row';
      row.click(); await new Promise(r => setTimeout(r, 120));
      const asked = !!document.querySelector('.dice-ask');
      document.querySelector('.curse-ask .curse-ask-keep')?.click();
      const still = !!row.querySelector('.rest-attune-cb.checked') || row.querySelector('.rest-attune-cb')?.classList.contains('checked');
      Sheet._closeRestModal();
      return asked + ' ' + still;
    })()`);
    check('ending attunement to a cursed item at a rest asks first, and "Keep it" keeps it', curseAttune === 'true true', curseAttune);
    await openFixture(b, { charClass: 'Fighter', charLevel: '3', hpMax: 30, hpCurrent: 30,
      inventory: [{ ...curseFx, name: 'Helm of Sickness', itemId: 'h1', effects: { conditions: ['Poisoned'] } }] });
    await dismissPrompts(b);
    const curseCond = await b.evaluate(`[...document.querySelectorAll('#conditions-active .cond-chip')].map(c => c.dataset.chipName + ':' + c.classList.contains('cond-chip--item') + ':' + !!c.querySelector('.cond-chip-x')).join(',') + ' | ' + Sheet._getConditionRollMode('attack').mode`);
    check('a condition an item gives you: a chip with no ×, and it counts (Poisoned: disadvantage on attacks)', curseCond === 'Poisoned:true:false | disadvantage', curseCond);
    const curseForm = await b.evaluate(`(() => {
      Sheet.openCustomItemModal();
      const f = document.getElementById('custom-item-form');
      f.name.value = 'Shield of Missile Attraction';
      f.fx_checks.value = '-1'; f.fx_speed.value = '-5'; f.fx_hpMax.value = '-3';
      document.getElementById('ci-add-adv').click();
      const adv = document.querySelector('#ci-adv-rows .ci-adv-row'); adv.querySelector('.ci-adv-mode').value = 'dis'; adv.querySelector('.ci-adv-type').value = 'save'; adv.querySelector('.ci-adv-type').dispatchEvent(new Event('change')); adv.querySelector('.ci-adv-target').value = 'dex';
      document.getElementById('ci-add-cond').click();
      const cond = document.querySelector('#ci-cond-rows .ci-cond-row'); cond.querySelector('.ci-cond-kind').value = 'has'; cond.querySelector('.ci-cond-kind').dispatchEvent(new Event('change')); cond.querySelector('.ci-cond-name').value = 'Deafened';
      document.getElementById('ci-add-dmgdef').click();
      const dmg = document.querySelector('#ci-dmgdef-rows .ci-dmgdef-row'); dmg.querySelector('.ci-dmgdef-kind').value = 'vul'; dmg.querySelector('.ci-dmgdef-type').value = 'piercing';
      const hiddenBefore = f.querySelector('.ci-needs-curse').hidden;
      f.cursed.checked = true; f.cursed.dispatchEvent(new Event('change'));
      f.curse.value = 'Ranged attacks within 10 feet of you target you instead.';
      const def = Sheet._readCustomItemForm();
      Sheet._closeCustomItemModal();
      const e = def.effects;
      return [hiddenBefore, def.cursed, def.curse, def.curseLock, e.checks, e.speed, e.hpMax, JSON.stringify(e.disadvantage), JSON.stringify(e.conditions), JSON.stringify(e.dmgDefenses)].join(' | ');
    })()`);
    check('the creator makes a cursed item: penalties, disadvantage, a condition, a vulnerability, the curse and its hold', curseForm === 'true | true | Ranged attacks within 10 feet of you target you instead. | true | -1 | -5 | -3 | [{"roll":"save","key":"dex"}] | ["Deafened"] | [{"kind":"vul","type":"piercing"}]', curseForm);

    console.log('\n-- The level-up window');
    await openFixture(b, { charClass: 'Fighter', charLevel: '2', hpMethod: 'fixed', hpMax: 20, hpCurrent: 20 });
    await b.evaluate('LevelUp.open()'); await sleep(500);
    const luHead = await b.evaluate(`(() => { const gems = [...document.querySelectorAll('#lu-level-track i')]; return [document.getElementById('levelup-total-level').textContent.replace(/\\s+/g, ' ').trim(), gems.length, gems.filter(g => g.classList.contains('is-have')).length, gems.filter(g => g.classList.contains('is-new')).length, gems.findIndex(g => g.hasAttribute('data-now'))].join(' | '); })()`);
    check('the title says the level it goes to, over a track of the class\'s twenty levels', luHead === 'Character level 2→3 | 20 | 2 | 1 | 2', luHead);
    const scCards = await b.evaluate(`(() => { const cards = [...document.querySelectorAll('.lu-sc-card')], sel = document.querySelector('.lu-subclass-select'); return { n: cards.length, options: sel.options.length - 1, blurbs: cards.filter(c => c.querySelector('.lu-sc-blurb').textContent.trim().length > 10).length, champ: !!cards.find(c => c.dataset.sc === 'Champion' && /PHB/.test(c.textContent)) }; })()`);
    check('subclasses are cards to choose from, each with its book and what it is', scCards.n > 0 && scCards.n === scCards.options && scCards.blurbs === scCards.n && scCards.champ, JSON.stringify(scCards));
    // A choice still missing is said in the window, not by a browser alert.
    await b.evaluate(`window.__alerts = []; window.__realAlert = window.alert; window.alert = m => window.__alerts.push(m); document.getElementById('levelup-confirm').click()`); await sleep(200);
    const luNeed = await b.evaluate(`[document.getElementById('lu-need')?.textContent || '', window.__alerts.length, document.getElementById('levelup-backdrop').style.display, Sheet.getLevel()].join(' | ')`);
    check('confirming with a choice missing says so in the window, with no browser alert', /^Please choose a subclass at level 3/.test(luNeed) && luNeed.endsWith(' | 0 | flex | 2'), luNeed);
    await b.evaluate(`document.querySelector('.lu-sc-card[data-sc="Champion"]').click()`); await sleep(150);
    check('choosing a card picks the subclass, and the note goes', await b.evaluate(`document.querySelector('.lu-subclass-select').value === 'Champion' && LevelUp._pending[3].subclass === 'Champion' && document.querySelector('.lu-sc-card[data-sc="Champion"]').getAttribute('aria-checked') === 'true' && !document.getElementById('lu-need')`));
    await b.evaluate(`document.getElementById('levelup-confirm').click()`); await sleep(1200);
    await dismissPrompts(b);
    check('and the level-up goes through', await b.evaluate(`Sheet.getLevel() === 3 && CharStore.lv('charSubclass') === 'Champion' && window.__alerts.length === 0`));
    await b.evaluate(`window.alert = window.__realAlert`);
    check('hit points went up by the fixed value, with no question asked', await b.evaluate(`+CharStore.lv('hpMax') === 28`), await b.evaluate(`CharStore.lv('hpMax')`));

    // Hit points: no section in the window, a line of what they become, and a gear for how they grow.
    await b.evaluate('LevelUp.open()'); await sleep(500);
    const hpLine = await b.evaluate(`(() => { const t = s => document.querySelector('#lu-hp-line ' + s)?.textContent.trim(); return { section: !!document.querySelector('.lu-hp-shared-section, #lu-hp-section-wrapper, input[name="lu-hp-method"]'), from: +t('.lu-hp-from'), to: +t('.lu-hp-to'), delta: t('.lu-hp-delta'), how: t('.lu-hp-how'), max: +CharStore.lv('hpMax') }; })()`);
    check('the level-up window asks nothing about hit points: a line says what they become', !hpLine.section && hpLine.from === 28 && hpLine.to === 36 && hpLine.delta === '+8' && /^fixed value, 6 \+ 2 a level$/.test(hpLine.how), JSON.stringify(hpLine));
    await b.evaluate(`document.querySelector('#lu-hp-line .lu-hp-set').click()`); await sleep(300);
    check('its gear opens Maximum HP over the window', await b.evaluate(`(() => { const m = document.getElementById('hp-recalc-modal'); return !!m && document.getElementById('levelup-backdrop').style.display === 'flex' && m.compareDocumentPosition(document.getElementById('levelup-backdrop')) & Node.DOCUMENT_POSITION_PRECEDING && m.querySelectorAll('.hp-way').length === 5 && m.querySelector('.hp-way.selected').dataset.way === 'fixed'; })()`));
    await b.evaluate(`document.querySelector('#hp-recalc-modal input[value="roll"]').click(); document.getElementById('hp-recalc-confirm').click()`); await sleep(200);
    const rollLine = await b.evaluate(`[CharStore.lv('hpMethod'), CharStore.lv('hpMax'), document.querySelector('#lu-hp-line .lu-hp-to')?.textContent, document.querySelector('#lu-hp-line .lu-hp-how')?.textContent].join(' | ')`);
    check('choosing Roll there keeps the maximum, and the line says the die is rolled on confirming', rollLine === 'roll | 28 | ? | roll 1d10 + 2 for each level when you confirm', rollLine);
    await b.evaluate(`document.querySelector('.lu-asi-choice input[value="asi"]').click()`); await sleep(100);
    await b.evaluate(`document.querySelector('.lu-ab-stepper-btn[data-ab="str"][data-dir="1"]').click(); document.querySelector('.lu-ab-stepper-btn[data-ab="str"][data-dir="1"]').click()`); await sleep(100);
    await b.evaluate(`document.querySelectorAll('.roll-toast').forEach(t => t.remove()); document.getElementById('levelup-confirm').click()`); await sleep(1200);
    await dismissPrompts(b);
    const rolledHp = await b.evaluate(`({ level: Sheet.getLevel(), max: +CharStore.lv('hpMax'), toast: document.querySelector('.roll-toast .roll-toast-label')?.textContent, total: +document.querySelector('.roll-toast .roll-toast-total')?.textContent })`);
    check('confirming rolls the hit die for the new level, and shows the roll', rolledHp.level === 4 && rolledHp.max >= 31 && rolledHp.max <= 40 && rolledHp.toast === 'Hit points' && rolledHp.max - 28 === rolledHp.total, JSON.stringify(rolledHp));

    // Maximum HP on the sheet: a gear, and the way picked before any was saved is the one the maximum matches.
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', hpMax: 44, hpCurrent: 44 });
    check('the hit point title is Maximum HP, with a gear for its settings', await b.evaluate(`(() => { const btn = document.getElementById('btn-hp-recalc'); return btn.textContent.trim() === 'Maximum HP' && getComputedStyle(btn, '::after').maskImage.includes('svg'); })()`));
    await b.evaluate(`document.getElementById('btn-hp-recalc').click()`); await sleep(300);
    const hpSet = await b.evaluate(`(() => { const m = document.getElementById('hp-recalc-modal'); const way = k => m.querySelector('.hp-way[data-way="' + k + '"]'); return { picked: m.querySelector('.hp-way.selected').dataset.way, same: m.querySelector('.hp-set-result').classList.contains('is-same'), totals: ['fixed', 'avg', 'max'].map(k => way(k).querySelector('.hp-way-total').textContent).join(), title: m.querySelector('.levelup-total-level').textContent }; })()`);
    check('its window opens on the way the maximum already matches, so nothing changes by itself', hpSet.picked === 'fixed' && hpSet.same && hpSet.totals === '44,40,60' && hpSet.title === 'Level 5 Fighter · d10 hit die · Con +2', JSON.stringify(hpSet));
    await b.evaluate(`document.querySelector('#hp-recalc-modal input[value="max"]').click()`); await sleep(60);
    const hpMaxWay = await b.evaluate(`[document.getElementById('hp-recalc-new').textContent, document.querySelector('.hp-set-result').classList.contains('is-same')].join()`);
    await b.evaluate(`document.getElementById('hp-recalc-confirm').click()`); await sleep(150);
    check('picking Maximum and saving sets the maximum by it, for this and later levels', hpMaxWay === '60,false' && await b.evaluate(`+CharStore.lv('hpMax') === 60 && CharStore.lv('hpMethod') === 'max' && +document.getElementById('hpMax').value === 60 && !document.getElementById('hp-recalc-modal')`), hpMaxWay);
    await b.evaluate(`document.getElementById('btn-hp-recalc').click()`); await sleep(300);
    await b.evaluate(`document.querySelector('#hp-recalc-modal input[value="manual"]').click()`); await sleep(60);
    const manualOn = await b.evaluate(`document.activeElement.id === 'hp-recalc-manual' && !document.getElementById('hp-recalc-manual').disabled`);
    await b.evaluate(`const i = document.getElementById('hp-recalc-manual'); i.value = '52'; i.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('hp-recalc-confirm').click()`); await sleep(150);
    check('Manual takes the number typed', manualOn && await b.evaluate(`+CharStore.lv('hpMax') === 52 && CharStore.lv('hpMethod') === 'manual'`));
    await b.evaluate(`document.getElementById('btn-hp-recalc').click()`); await sleep(300);
    await b.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await sleep(100);
    check('and Escape closes the window without changing anything', await b.evaluate(`!document.getElementById('hp-recalc-modal') && +CharStore.lv('hpMax') === 52`));
    await b.evaluate('LevelUp.open()'); await sleep(500);
    check('with Manual, the level-up window says the maximum is left to the player', await b.evaluate(`(() => { const l = document.getElementById('lu-hp-line'); return !l.querySelector('.lu-hp-to') && l.querySelector('.lu-hp-from').textContent === '52' && /you change it yourself/.test(l.textContent); })()`));
    await b.evaluate('LevelUp.close()');

    await openFixture(b, { charClass: 'Fighter', charLevel: '2', hpMethod: 'fixed', hpMax: 20, hpCurrent: 20, charRace: 'Tiefling', charSubrace: 'Zariel' });
    check('a Tiefling starts with only the cantrip', (await racial()) === 'Thaumaturgy:0', await racial());
    await b.evaluate('LevelUp.open()'); await sleep(800);
    await b.evaluate(`LevelUp._pending[3].subclass = 'Champion'; document.getElementById('levelup-confirm').click()`); await sleep(1200);
    await dismissPrompts(b);
    check('reaching level 3 adds that spell', (await racial()) === 'Searing Smite:1,Thaumaturgy:0', await racial());
    const tieflingList = await respecTo(2);
    check('a respec to level 2 takes that spell away by itself', /^Level 2 as it was on /.test(tieflingList) && (await racial()) === 'Thaumaturgy:0', tieflingList + ' ' + (await racial()));

    await openFixture(b, { charClass: 'Cleric', charLevel: '1', spellcastingAbility: 'wis', charRace: 'Halfling', charSubrace: 'Mark of Healing', charSpells: [{ name: 'Cure Wounds', level: 1, prepared: true }] });
    check('a spell already known stays yours, and is not added twice', await b.evaluate(`CharStore.lv('charSpells').filter(s => s.name === 'Cure Wounds').length === 1`));

    console.log('\n-- Primal Awareness');
    const rangerAt = (level, extra = {}) => ({ charClass: 'Ranger', charLevel: String(level), spellcastingAbility: 'wis', wis: 14, hpMethod: 'fixed', hpMax: 30, hpCurrent: 30, charSpells: [{ name: 'Cure Wounds', level: 1, prepared: true }, { name: 'Goodberry', level: 1, prepared: true }], ...extra });
    const hasSpell = name => b.evaluate(`CharStore.lv('charSpells').some(s => s.name === ${JSON.stringify(name)})`);
    const rowOf = name => `[...document.querySelectorAll('#lu-prep-list-3 .wiz-spell-row')].find(r => r.querySelector('.wiz-spell-col-name-text').textContent === ${JSON.stringify(name)})`;
    await openFixture(b, rangerAt(2));
    await b.evaluate('LevelUp.open()'); await sleep(800);
    check('the list warns before the option is taken', await b.evaluate(`/Free at level 3 if you take the optional Primal Awareness/.test(${rowOf('Speak with Animals')}.innerHTML)`));
    await b.evaluate(`${rowOf('Speak with Animals')}.querySelector('input').click()`); await sleep(100);
    await b.evaluate(`document.querySelector('.lu-opt-feat-check[data-feat="Primal Awareness"]').click()`); await sleep(150);
    const free = await b.evaluate(`(() => { const r = ${rowOf('Speak with Animals')}; return { tag: r.querySelector('.lu-free-tag')?.title, name: r.querySelector('.wiz-spell-col-name-text').getBoundingClientRect().width, off: r.querySelector('input').disabled, picks: LevelUp._pending[3].newPreparedSpells, left: document.getElementById('lu-prep-left-3').textContent, note: document.querySelector('.lu-opt-note').textContent }; })()`);
    check('taking the option frees a pick already spent on its spell', free.tag === 'Free from Primal Awareness' && free.name > 80 && free.off && !free.picks.length && free.left === '1' && /came off your picks/.test(free.note), JSON.stringify(free));
    await b.evaluate(`document.querySelector('.lu-opt-feat-check[data-feat="Primal Awareness"]').click()`); await sleep(100);
    check('untaking it offers the spell again', await b.evaluate(`!${rowOf('Speak with Animals')}.querySelector('input').disabled`));
    await b.evaluate(`document.querySelector('.lu-opt-feat-check[data-feat="Primal Awareness"]').click()`); await sleep(100);
    await b.evaluate(`${rowOf('Hail of Thorns')}.querySelector('input').click()`); await sleep(100);
    b.dialogs.length = 0;
    await b.evaluate(`LevelUp._pending[3].subclass = 'Hunter'; LevelUp._pending[3].choices = { 'Ranger:Hunter:hunters-prey': 'Colossus Slayer' }; document.getElementById('levelup-confirm').click()`); await sleep(1200);
    await dismissPrompts(b);
    check('reaching level 3 with it completes', b.dialogs.length === 0, b.dialogs.join(' | '));
    check('Primal Awareness teaches Speak with Animals', await hasSpell('Speak with Animals'));
    const counted = await b.evaluate(`[document.getElementById('spellPreparedCount').textContent, document.getElementById('spellPreparedMax').value].join()`);
    check('it does not count against known spells', counted === '3,3', counted);
    check('its card is shown as free, with no remove button', await b.evaluate(`(() => { const c = document.querySelector('.spell-card[data-spell-name="Speak with Animals"]'); return c.dataset.removable !== '1' && /Primal Awareness/.test(c.querySelector('.spell-badge-feat').title); })()`));
    check('its free casts are tracked', (await resources(b))['Primal Awareness']?.max === 1);
    // A level at a time: 4, then 5.
    await b.evaluate('LevelUp.open()'); await sleep(800);
    await b.evaluate(String.raw`(async () => {
      LevelUp._pending[4].asi = { type: 'asi', deltas: { wis: 2 } };
      document.getElementById('levelup-confirm').click(); await new Promise(r => setTimeout(r, 1200));
    })()`);
    await dismissPrompts(b);
    await b.evaluate('LevelUp.open()'); await sleep(800);
    const needs = await b.evaluate(`[...document.querySelectorAll('#levelup-body .lu-section-title')].map(e => e.textContent.trim()).join(' | ')`);
    const toFive = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      LevelUp._pending[5] ??= {};
      LevelUp._pending[5].newPreparedSpells = ['Absorb Elements'];
      document.getElementById('levelup-confirm').click(); await wait(1200);
      return CharStore.lv('charLevel');
    })()`);
    check('reaching level 5 completes', String(toFive) === '5', String(toFive) + ' ' + b.dialogs.join(' | ') + ' ' + needs);
    check('Beast Sense arrives at level 5', await hasSpell('Beast Sense'));

    console.log('\n-- A respec and spells');
    // Learned from a scroll (added by hand): it stays through a respec.
    await b.evaluate(`Sheet.addSpellToSheet({ name: 'Fog Cloud', level: 1 })`); await sleep(200);
    const rangerList = await respecTo(2);
    check('each level confirmed is offered, and the one the first level-up started from', /^Level 4 levelled up [^/]+ \/ Level 3 levelled up [^/]+ \/ Level 2 as it was on [^/]+$/.test(rangerList), rangerList);
    const after = await b.evaluate(`CharStore.lv('charSpells').map(s => s.name).sort().join()`);
    check('a respec to level 2 puts the spells back as they were then, keeping one learned by hand', after === 'Cure Wounds,Fog Cloud,Goodberry', after);
    check('the option goes with its level', await b.evaluate(`!(CharStore.lv('optionalFeatures') || []).includes('Primal Awareness')`));
    check('and its free casts', !(await resources(b))['Primal Awareness']);
    check('the character is level 2, and the points above it go', await b.evaluate(`Sheet.getLevel() === 2 && !(CharStore.lv('_levelPoints') || []).some(p => p.level > 2) && document.getElementById('btn-reset-creation').hidden`));

    // A class the character has stays: only one added in the window comes off there.
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', multiclasses: [{ className: 'Ranger', level: 3 }], lastLeveledClass: 'Ranger', optionalFeatures: ['Primal Awareness'], charSpells: [{ name: 'Cure Wounds', level: 1, prepared: true }] });
    check('a multiclass Ranger gets the free spell too', await hasSpell('Speak with Animals'));
    await b.evaluate(`LevelUp.open()`); await sleep(800);
    const keptClass = await b.evaluate(`(() => { const x = document.querySelectorAll('#levelup-tabs .lu-tab-remove').length; LevelUp._removeMulticlassTab('Ranger'); return [x, CharStore.lv('multiclasses').map(m => m.className + m.level).join(), CharStore.lv('charSpells').map(s => s.name).sort().join()].join(' | '); })()`);
    check('a class the character has has no × in the level-up, and stays with its spells', keptClass === '0 | Ranger3 | Cure Wounds,Speak with Animals', keptClass);
    await b.evaluate(`document.getElementById('levelup-cancel').click()`); await sleep(300);

    console.log('\n-- A respec and Expertise');
    const expertOn = () => b.evaluate(`Sheet.SKILLS.filter(s => CharStore.lv('skillExpert_' + s.key)).map(s => s.key).sort().join()`);
    const skillMod = key => b.evaluate(`document.getElementById('skill-${key}').textContent.trim()`);
    const expertFields = keys => Object.fromEntries(keys.flatMap(k => [['skillProf_' + k, true], ['skillExpert_' + k, true]]));
    const bard = (level, keys, extra = {}) => ({ charClass: 'Bard', charLevel: String(level), charSubclass: 'College of Lore', spellcastingAbility: 'cha', cha: 10, hpMethod: 'fixed', hpMax: 60, hpCurrent: 60, charSpells: [], ...expertFields(keys), ...extra });

    await openFixture(b, bard(2, [], { skillProf_arcana: true, skillProf_history: true, skillProf_nature: true, skillExpert_nature: true }));
    await b.evaluate('LevelUp.open()'); await sleep(800);
    b.dialogs.length = 0;
    await b.evaluate(`LevelUp._pending[3].subclass = 'College of Valor'; LevelUp._pending[3].expertise = ['arcana', 'history']; LevelUp._pending[3].newPreparedSpells = ['Sleep']; document.getElementById('levelup-confirm').click()`); await sleep(1200);
    await dismissPrompts(b);
    check('Bard 3 records its Expertise choices', await b.evaluate(`CharStore.lv('expertiseLog')?.Bard?.[3]?.join() === 'arcana,history'`), b.dialogs.join(' | '));
    const doubled = await skillMod('arcana');
    await respecTo(2);
    check('a respec takes back the Expertise that level gave, and keeps the rest', (await expertOn()) === 'nature', await expertOn());
    check('the skills stay proficient', await b.evaluate(`CharStore.lv('skillProf_arcana') === true && document.querySelector('.skill-state-toggle[data-skill="arcana"]').dataset.state === '1'`));
    check('the bonus on the sheet drops straight away', (await skillMod('arcana')) === '+3' && doubled === '+5', doubled + ' -> ' + (await skillMod('arcana')));
    check('the kept Expertise still shows', await b.evaluate(`document.querySelector('.skill-state-toggle[data-skill="nature"]').dataset.state === '2'`));

    console.log('\n-- Multiclass level up keeps the other class intact');
    await openFixture(b, {
      charClass: 'Fighter', charLevel: '9', charSubclass: 'Champion', str: 16, hpMethod: 'fixed', hpMax: 80, hpCurrent: 80,
      multiclasses: [{ className: 'Barbarian', level: 1 }], lastLeveledClass: 'Barbarian',
    });
    await b.evaluate('LevelUp.open()');
    await sleep(800);
    b.dialogs.length = 0;
    await b.evaluate(`document.getElementById('levelup-confirm').click()`);
    await sleep(1200);
    check('level-up completes with nothing left to choose', b.dialogs.length === 0, b.dialogs.join(' | '));
    const levels = await b.evaluate(`[CharStore.lv('charLevel'), Multiclass.getMulticlasses()[0].level, Multiclass.getTotalLevel()].join()`);
    check('Fighter 9, Barbarian 2, total 11', levels === '9,2,11', levels);
    res = await resources(b);
    check('Fighter keeps Indomitable and Action Surge', res['Indomitable']?.max === 1 && res['Action Surge']?.max === 1, JSON.stringify(res));
    check('Barbarian gains its Rage', res['Rage']?.max === 2, JSON.stringify(res['Rage']));

    console.log('\n-- Subclass packs');
    const packs = await b.evaluate(`({ count: ContentPacks.all.length, bad: document.querySelectorAll('[data-notice-key^="pack-"]').length })`);
    check('all 124 packs load', packs.count === 124 && packs.bad === 0, JSON.stringify(packs));
    const missing = await b.evaluate(`ContentPacks.all.filter(p => !(DndData.classDetails[p.className]?.subclasses || []).some(s => s.name === p.name)).map(p => p.className + ':' + p.name)`);
    check('every pack matches a subclass the app offers', missing.length === 0, missing.join());
    const unlisted = await b.evaluate(`DndData.classes.flatMap(c => DndData.classDetails[c.name].subclasses.map(s => c.name + ':' + s.name)).filter(k => { const [c, ...r] = k.split(':'); return !ContentPacks.get(c, r.join(':')); })`);
    check('every subclass the app offers has a pack', unlisted.length === 0, unlisted.join());

    await openFixture(b, { charClass: 'Cleric', charLevel: '3', charSubclass: 'Life Domain' });
    const domain = await b.evaluate(`CharStore.lv('charSpells').filter(s => s.alwaysPrepared).map(s => s.name).sort().join()`);
    check('Life Domain 3 has its domain spells always prepared', domain === 'Bless,Cure Wounds,Lesser Restoration,Spiritual Weapon', domain);

    await openFixture(b, { charClass: 'Fighter', charLevel: '5', charSubclass: 'Battle Master', multiclasses: [{ className: 'Warlock', level: 1 }], mcSubclass_Warlock: 'The Hexblade' });
    res = await resources(b);
    check('resources from both subclasses appear', res['Superiority Dice']?.max === 4 && !!res["Hexblade's Curse"], JSON.stringify(res));

    console.log('\n-- Choices made on the sheet');
    await openFixture(b, { charClass: 'Druid', charLevel: '3', charSubclass: 'Circle of the Land' });
    check('Circle of the Land asks for a land', await b.evaluate(`!!document.getElementById('subclass-choice-modal') && document.getElementById('subclass-choice-modal').textContent.includes('Arctic')`));
    await b.evaluate(`document.querySelector('#subclass-choice-modal .lu-opt-card[data-opt="Arctic"]').click(); document.getElementById('subclass-choice-confirm').click()`);
    await sleep(500);
    const land = await b.evaluate(`CharStore.lv('charSpells').filter(s => s.alwaysPrepared).map(s => s.name).sort().join()`);
    check('the chosen land grants its spells', land === 'Hold Person,Spike Growth', land);
    check('it asks for the bonus cantrip next', await b.evaluate(`document.getElementById('subclass-choice-modal')?.textContent.includes('cantrip') === true`));
    await b.evaluate(`document.querySelector('#subclass-choice-modal .lu-opt-card[data-opt="Druidcraft"]').click(); document.getElementById('subclass-choice-confirm').click()`);
    await sleep(500);
    check('the chosen cantrip is added', await b.evaluate(`CharStore.lv('charSpells').some(s => s.name === 'Druidcraft' && s.level === 0)`));
    check('no more prompts once decided', await b.evaluate(`!document.getElementById('subclass-choice-modal')`));

    await openFixture(b, { charClass: 'Sorcerer', charLevel: '1', charSubclass: 'Divine Soul', spellcastingAbility: 'cha' });
    check('Divine Soul asks for an affinity', await b.evaluate(`document.getElementById('subclass-choice-modal')?.textContent.includes('Neutrality') === true`));
    await b.evaluate(`document.querySelector('#subclass-choice-modal .lu-opt-card[data-opt="Law"]').click(); document.getElementById('subclass-choice-confirm').click()`);
    await sleep(500);
    check('the affinity grants its spell', await b.evaluate(`CharStore.lv('charSpells').some(s => s.name === 'Bless' && s.alwaysPrepared)`));
    check('Divine Soul can pick from the Cleric list', await b.evaluate(`getSpellsForClass('Sorcerer').some(s => s.name === 'Bless') && !getSpellsForClass('Sorcerer', '').some(s => s.name === 'Bless')`));

    console.log('\n-- Expanded spell lists');
    await openFixture(b, { charClass: 'Warlock', charLevel: '1', charSubclass: 'The Fiend', spellcastingAbility: 'cha' });
    const lists = await b.evaluate(`({ fiend: getSpellsForClass('Warlock').some(s => s.name === 'Burning Hands'), none: getSpellsForClass('Warlock', '').some(s => s.name === 'Burning Hands'), goo: getSpellsForClass('Warlock', 'The Great Old One').some(s => s.name === 'Burning Hands') })`);
    check('The Fiend adds Burning Hands to the Warlock list, only for The Fiend', lists.fiend && !lists.none && !lists.goo, JSON.stringify(lists));

    console.log('\n-- Eldritch Knight casting');
    titles = await titlesAt({ charClass: 'Fighter', charLevel: '3', charSubclass: 'Eldritch Knight', int: 14 });
    check('Eldritch Knight 4 learns a spell through level-up', titles.some(t => /Known Spells/.test(t)), titles.join(' | '));
    check('its list is the Wizard list', await b.evaluate(`getSpellsForClass('Fighter').some(s => s.name === 'Shield')`));
    await closeLevelUp();
    check('its spellcasting ability is Intelligence', (await b.evaluate(`CharStore.lv('spellcastingAbility')`)) === 'int');
    check('it shows 3 spells known at level 3', (await b.evaluate(`parseInt(document.getElementById('spellPreparedMax')?.value)`)) === 3);

    console.log('\n-- Choosing a casting subclass in the level-up modal');
    await openFixture(b, { charClass: 'Fighter', charLevel: '2', int: 14 });
    await b.evaluate('LevelUp.open()');
    await sleep(800);
    await b.evaluate(`(() => { const s = document.getElementById('lu-subclass-select-3'); s.value = 'Eldritch Knight'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(800);
    const ekTitles = await b.evaluate(`[...document.querySelectorAll('#levelup-body .lu-section-title')].map(e => e.textContent.trim())`);
    check('picking Eldritch Knight at level 3 offers its spells and cantrips', ekTitles.some(t => /Known Spells/.test(t)) && ekTitles.some(t => /Cantrip/i.test(t)), ekTitles.join(' | '));
    check('the choice survives the modal rebuilding', (await b.evaluate(`document.getElementById('lu-subclass-select-3').value`)) === 'Eldritch Knight');
    await b.evaluate(`(() => {
      const tick = (id, n) => { for (let i = 0; i < n; i++) { const box = [...document.querySelectorAll('#' + id + ' input[type=checkbox]')].find(el => !el.checked && !el.disabled); box?.click(); } };
      tick('lu-cantrip-list-3', 2);
      tick('lu-prep-list-3', 3);
    })()`);
    b.dialogs.length = 0;
    await b.evaluate(`document.getElementById('levelup-confirm').click()`);
    await sleep(1200);
    check('the level-up completes', b.dialogs.length === 0, b.dialogs.join(' | '));
    const ek = await b.evaluate(`({ spells: CharStore.lv('charSpells').map(s => s.level), sub: CharStore.lv('charSubclass'), slots: [1,2].map(i => CharStore.lv('slotMax_' + i, 0)).join() })`);
    check('Eldritch Knight 3 has its subclass, 2 cantrips, 3 spells and 2 slots', ek.sub === 'Eldritch Knight' && ek.spells.filter(l => l === 0).length === 2 && ek.spells.filter(l => l === 1).length === 3 && ek.slots === '2,0', JSON.stringify(ek));

    console.log('\n-- Comparing lineages in the wizard');
    await b.evaluate(`location.hash = '#home'`);
    await sleep(400);
    await b.evaluate(`document.getElementById('btn-new-char').click()`);
    await sleep(800);
    const pickRace = name => b.evaluate(`(() => { const i = document.getElementById('wiz-race-search'); i.value = ${JSON.stringify(name)}; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await pickRace('Tiefling');
    await sleep(500);
    const rowText = name => b.evaluate(`document.querySelector('.wiz-lineage-row[data-lineage=' + CSS.escape(${JSON.stringify(name)}) + ']')?.textContent.replace(/\\s+/g, ' ').trim()`);
    check('every Tiefling lineage has a row', (await b.evaluate(`document.querySelectorAll('.wiz-lineage-row').length`)) === 14);
    check('Zariel shows its own scores and spells', /STR \+1; CHA \+2.*Searing Smite.*Branding Smite/.test(await rowText('Zariel')), await rowText('Zariel'));
    check('Standard shows the PHB legacy', /INT \+1; CHA \+2.*Hellish Rebuke.*Darkness/.test(await rowText('Standard')), await rowText('Standard'));
    check('spell names keep the rules data spelling', /Tenser's Floating Disk/.test(await rowText('Mammon')), await rowText('Mammon'));
    check('all 14 rows fit on one screen at 1000px tall', (await b.evaluate(`document.querySelector('.wiz-lineage-table').offsetHeight`)) < 700, String(await b.evaluate(`document.querySelector('.wiz-lineage-table').offsetHeight`)));
    const winged = await rowText('Variant; Winged');
    check('Winged shows its trait, its full scores, and no replaced spells', /INT \+1; \+2 to DEX or CHA/.test(winged) && /Winged/.test(winged) && !/Hellish Rebuke/.test(winged), winged);
    const evenness = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const i = document.getElementById('wiz-race-search');
      const uneven = [];
      let tallest = 0;
      for (const name of [...document.querySelectorAll('#race-list option')].map(o => o.value)) {
        i.value = name; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true }));
        await wait(10);
        const rows = [...document.querySelectorAll('.wiz-lineage-row')].map(r => r.getBoundingClientRect().height);
        if (!rows.length) continue;
        tallest = Math.max(tallest, ...rows);
        if (Math.max(...rows) - Math.min(...rows) > 1) uneven.push(name + ' ' + Math.min(...rows) + '-' + Math.max(...rows));
        const heads = [...document.querySelectorAll('.wiz-lineage-table th')].map(h => Math.round(h.getBoundingClientRect().left));
        const cells = [...document.querySelector('.wiz-lineage-row').children].map(c => Math.round(c.getBoundingClientRect().left));
        if (heads.join() !== cells.join()) uneven.push(name + ' header columns ' + heads + ' vs ' + cells);
      }
      i.value = 'Tiefling'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(30);
      return { uneven, tallest };
    })()`);
    check('every lineage table has even rows and lined-up columns', evenness.uneven.length === 0, evenness.uneven.join(' | ').slice(0, 300));
    await b.evaluate(`document.querySelector('.wiz-lineage-row[data-lineage="Zariel"]').click()`);
    await sleep(300);
    check('choosing a row selects it and keeps the table', await b.evaluate(`Wizard.draft.charSubrace === 'Zariel' && document.querySelector('.wiz-lineage-row.selected')?.dataset.lineage === 'Zariel' && document.querySelectorAll('.wiz-lineage-row').length === 14`));
    check('the details below show the lineage scores', await b.evaluate(`document.querySelector('.wiz-preview-card').textContent.includes('STR +1; CHA +2')`));
    await pickRace('Elf');
    await sleep(400);
    check('Elf subraces compare too', /High/.test(await rowText('High')) && /DEX \+2; INT \+1/.test(await rowText('High')), await rowText('High'));
    await pickRace('Dwarf');
    await sleep(400);
    check('the row picks with the keyboard too', await b.evaluate(`(() => { const r = document.querySelector('.wiz-lineage-row[data-lineage="Hill"]'); r.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return Wizard.draft.charSubrace === 'Hill'; })()`));

    console.log('\n-- Storage stays in its own namespace');
    const foreign = await b.evaluate(`Object.keys(localStorage).filter(k => !k.startsWith('dnd14_') && !k.startsWith('dnd2014_'))`);
    check('only dnd14_ keys in localStorage', foreign.length === 0, foreign.join());

    console.log('\n-- The Paladin and the Oath of the Crown');
    const spellsOf = () => b.evaluate(`Object.fromEntries((CharStore.lv('charSpells', []) || []).map(s => [s.name, [s.prepared ? 'P' : '-', s.alwaysPrepared ? 'AP' : '', s.subclass ? 'SC' : ''].join('')]))`);
    const tick = name => b.evaluate(`(() => { const c = [...document.querySelectorAll('#tab-spells .spell-card')].find(x => x.dataset.spellName === ${JSON.stringify(name)}); const i = c.querySelector('input'); i.click(); return i.checked; })()`);

    // A spell ticked and unticked at 2nd level, then given by the oath at 3rd.
    await openFixture(b, { charClass: 'Paladin', charLevel: '2', str: 16, cha: 16, spellcastingAbility: 'cha', hpMethod: 'fixed', hpMax: 20, hpCurrent: 20, feats: [{ name: 'Defense' }], charSpells: [{ name: 'Bless', level: 1, prepared: true }] });
    await b.evaluate(`document.getElementById('subclass-choice-modal')?.remove(); document.querySelector('.tab[data-tab="spells"]').click()`); await sleep(500);
    await tick('Compelled Duel'); await sleep(100); await tick('Compelled Duel'); await sleep(100);
    await b.evaluate(`document.querySelector('.tab[data-tab="main"]').click()`); await sleep(200);
    await b.evaluate('LevelUp.open()'); await sleep(500);
    await b.evaluate(`document.querySelector('.lu-sc-card[data-sc="Oath of the Crown"]').click()`); await sleep(200);
    await b.evaluate(`document.getElementById('levelup-confirm').click()`); await sleep(1500);
    await b.evaluate(`document.getElementById('subclass-choice-modal')?.remove()`);
    let s = await spellsOf();
    check('an oath spell you had on your list becomes the oath\'s: always prepared', s['Compelled Duel'] === 'PAPSC' && s.Command === 'PAPSC' && s.Bless === 'P', JSON.stringify(s));
    await b.evaluate(`document.querySelector('.tab[data-tab="spells"]').click()`); await sleep(500);
    const prep = await b.evaluate(`(() => { const c = [...document.querySelectorAll('#tab-spells .spell-card')].filter(x => ['Command', 'Compelled Duel'].includes(x.dataset.spellName)); return { count: Sheet._preparedCount(), shown: document.getElementById('spellPreparedCount').textContent, max: CharStore.lv('spellPreparedMax'), ticked: c.map(x => x.querySelector('input').checked), badges: c.filter(x => x.querySelector('.spell-badge-subclass')).length }; })()`);
    check('oath spells show prepared, with the oath\'s mark, and don\'t count against the 4 you prepare', prep.count === 1 && prep.shown === '1' && prep.max === 4 && prep.ticked.every(Boolean) && prep.badges === 2, JSON.stringify(prep));

    // A character saved with the fault is put right when it opens.
    await openFixture(b, {
      charClass: 'Paladin', charLevel: '5', charSubclass: 'Oath of the Crown', str: 16, cha: 16, spellcastingAbility: 'cha', feats: [{ name: 'Defense' }],
      charSpells: [{ name: 'Command', level: 1, prepared: true, alwaysPrepared: true, subclass: true, cls: 'Paladin' }, { name: 'Compelled Duel', level: 1, prepared: false }, { name: 'Zone of Truth', level: 2, prepared: true }, { name: 'Bless', level: 1, prepared: true }],
    });
    await b.evaluate(`document.getElementById('subclass-choice-modal')?.remove()`);
    s = await spellsOf();
    check('a saved Paladin of the Crown gets its oath spells back as oath spells', s['Compelled Duel'] === 'PAPSC' && s['Zone of Truth'] === 'PAPSC' && s['Warding Bond'] === 'PAPSC' && s.Bless === 'P' && (await b.evaluate('Sheet._preparedCount()')) === 1, JSON.stringify(s));

    // Oath spells saved unticked (their box could be cleared before): ticked again, and locked.
    await openFixture(b, {
      charClass: 'Paladin', charLevel: '7', charSubclass: 'Oath of the Crown', str: 16, cha: 16, spellcastingAbility: 'cha', feats: [{ name: 'Defense' }],
      charSpells: [{ name: 'Command', level: 1, prepared: true, alwaysPrepared: true, subclass: true, cls: 'Paladin' }, { name: 'Compelled Duel', level: 1, prepared: true, alwaysPrepared: true, subclass: true, cls: 'Paladin' },
        { name: 'Warding Bond', level: 2, prepared: false, alwaysPrepared: true, subclass: true, cls: 'Paladin' }, { name: 'Zone of Truth', level: 2, prepared: false, alwaysPrepared: true, subclass: true }, { name: 'Aid', level: 2, prepared: true }],
    });
    await b.evaluate(`document.getElementById('subclass-choice-modal')?.remove(); document.querySelector('.tab[data-tab="spells"]').click()`); await sleep(500);
    s = await spellsOf();
    const oathCards = () => b.evaluate(`[...document.querySelectorAll('#tab-spells .spell-card')].filter(c => ['Warding Bond', 'Zone of Truth', 'Aid'].includes(c.dataset.spellName)).map(c => { const i = c.querySelector('input'); return c.dataset.spellName + ':' + (i.checked ? 'on' : 'off') + (i.disabled ? '/locked' : '') + (c.dataset.removable ? '/rm' : '') + '/' + getComputedStyle(i).opacity; }).join(', ')`);
    check('oath spells saved unticked are prepared again when the sheet opens', s['Warding Bond'] === 'PAPSC' && s['Zone of Truth'] === 'PAPSC' && (await b.evaluate('Sheet._preparedCount()')) === 1, JSON.stringify(s));
    check('an oath spell\'s gem is lit and locked, and it can\'t be removed; your own spell can', (await oathCards()) === 'Warding Bond:on/locked/1, Zone of Truth:on/locked/1, Aid:on/rm/1', await oathCards());
    await b.evaluate(`[...document.querySelectorAll('#tab-spells .spell-card')].find(c => c.dataset.spellName === 'Warding Bond').querySelector('input').click()`); await sleep(100);
    s = await spellsOf();
    check('and a tap on it leaves it prepared', s['Warding Bond'] === 'PAPSC' && (await oathCards()).startsWith('Warding Bond:on/locked'), JSON.stringify(s));

    // Nothing to prepare before Spellcasting, at 2nd level.
    await openFixture(b, { charClass: 'Paladin', charLevel: '1', cha: 16 });
    check('a 1st-level Paladin prepares no spells', (await b.evaluate(`CharStore.lv('spellPreparedMax')`)) === 0);

    // The class's features, by level.
    const sheet = async fixture => {
      await openFixture(b, { charClass: 'Paladin', str: 16, cha: 16, con: 14, wis: 12, saveProf_wis: true, saveProf_cha: true, spellcastingAbility: 'cha', ...fixture });
      await b.evaluate(`document.getElementById('subclass-choice-modal')?.remove()`);
      return b.evaluate(`(() => {
        const defs = Sheet._conditionDefenses().map(d => d.cond + ':' + d.kind);
        const saves = ['str', 'dex', 'con', 'int', 'wis', 'cha'].map(a => document.getElementById('save-' + a).textContent).join(' ');
        return { defs, saves, conc: Sheet._concentrationMod() };
      })()`);
    };
    let p = await sheet({ charLevel: '5', charSubclass: 'Oath of the Crown' });
    check('Divine Health: immune to disease, from 3rd level', p.defs.includes('Disease:imm') && !p.defs.includes('Frightened:imm'), JSON.stringify(p.defs));
    check('before 6th level no aura on saves', p.saves === '+3 +2 +2 +1 +4 +6' && p.conc === 2, JSON.stringify(p));
    p = await sheet({ charLevel: '6', charSubclass: 'Oath of the Crown' });
    check('Aura of Protection adds Charisma to every save, concentration too', p.saves === '+6 +5 +5 +4 +7 +9' && p.conc === 5, JSON.stringify(p));
    p = await sheet({ charLevel: '6', charSubclass: 'Oath of the Crown', cha: 8 });
    check('Aura of Protection is at least +1', p.saves === '+4 +3 +3 +2 +5 +3', JSON.stringify(p));
    p = await sheet({ charLevel: '10', charSubclass: 'Oath of the Crown' });
    check('Aura of Courage: can\'t be frightened, from 10th level', p.defs.includes('Frightened:imm'), JSON.stringify(p.defs));
    p = await sheet({ charLevel: '15', charSubclass: 'Oath of the Crown' });
    check('Unyielding Spirit: advantage against being paralyzed or stunned', p.defs.includes('Paralyzed:adv') && p.defs.includes('Stunned:adv'), JSON.stringify(p.defs));
    p = await sheet({ charLevel: '15', charSubclass: 'Oath of Devotion' });
    check('only the Crown has Unyielding Spirit', !p.defs.includes('Paralyzed:adv'), JSON.stringify(p.defs));

    // Improved Divine Smite on a melee weapon, not a bow.
    const dmg = async level => {
      await openFixture(b, { charClass: 'Paladin', charLevel: String(level), str: 16, dex: 14, cha: 16 });
      await b.evaluate(`document.getElementById('subclass-choice-modal')?.remove()`);
      return b.evaluate(`(() => {
        const find = n => DndData.allItems.find(i => i.name === n);
        ['Longsword', 'Longbow'].forEach(n => Sheet.addItemToInventory({ ...find(n) }));
        Sheet.addAttackRow({ name: 'Longsword', ability: 'str', prof: true, damageDice: '1d8', damageType: 'Slashing' });
        Sheet.addAttackRow({ name: 'Longbow', ability: 'dex', prof: true, damageDice: '1d8', damageType: 'Piercing' });
        const rows = [...document.querySelectorAll('#attacks-body tr')];
        const text = n => { const tr = rows.find(r => r.querySelector('.atk-name')?.value === n); return [tr?.querySelector('.atk-dice-btn')?.textContent, (tr?.querySelector('.atk-dice-btn')?._calcBreakdown?.parts || []).map(p => p.label + ' ' + p.formatted + ' ' + (p.note || '')).join('; ')].join(' | ').replace(/\\s+/g, ' '); };
        return { sword: text('Longsword'), bow: text('Longbow') };
      })()`);
    };
    let d = await dmg(10);
    check('no Improved Divine Smite before 11th level', !/radiant/i.test(d.sword), JSON.stringify(d));
    d = await dmg(11);
    check('Improved Divine Smite: 1d8 radiant on a melee weapon, not on a bow', /Improved Divine Smite 1d8.*Radiant/i.test(d.sword) && d.sword.startsWith('5–19') && !/radiant/i.test(d.bow), JSON.stringify(d));

    console.log('\n-- A pool of uses (Lay on Hands)');
    await openFixture(b, { charClass: 'Paladin', charLevel: '5', cha: 16,
      resources: [{ name: 'Lay on Hands', max: 25, used: 7, refresh: 'lr' }, { name: 'Ki', max: 12, used: 0, refresh: 'sr' }, { name: 'Charges', max: 13, used: 0, refresh: 'dawn' }] });
    await b.evaluate(`document.getElementById('subclass-choice-modal')?.remove()`);
    const poolRow = `[...document.querySelectorAll('#resources-list .resource-row')].find(r => r.querySelector('.resource-name').textContent === 'Lay on Hands')`;
    const poolKinds = await b.evaluate(`[...document.querySelectorAll('#resources-list .resource-row')].map(r => r.querySelector('.resource-name').textContent + ':' + (r.querySelector('.res-pool-input') ? 'pool' : r.querySelectorAll('.resource-pip').length + ' pips')).join(', ')`);
    check('up to 12 uses keep their pips; more are a number with − and +', poolKinds.startsWith('Lay on Hands:pool, Ki:12 pips, Charges:pool, '), poolKinds);
    const poolRead = `(() => { const r = ${poolRow}; const i = r.querySelector('.res-pool-input'); return [i.value, CharStore.lv('resources')[0].used, r.style.getPropertyValue('--res-left'), r.classList.contains('is-spent') ? 'spent' : '-', r.querySelector('.res-pool-minus').hasAttribute('aria-disabled') ? 'm-off' : 'm-on', r.querySelector('.res-pool-plus').hasAttribute('aria-disabled') ? 'p-off' : 'p-on'].join(' '); })()`;
    const poolType = async v => { await b.evaluate(`(() => { const i = ${poolRow}.querySelector('.res-pool-input'); i.focus(); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('change', { bubbles: true })); })()`); return b.evaluate(poolRead); };
    const poolKey = async (k, typed) => { await b.evaluate(`(() => { const i = ${poolRow}.querySelector('.res-pool-input'); i.focus(); ${typed ? `i.value = '${typed}';` : ''} i.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', bubbles: true, cancelable: true })); })()`); return b.evaluate(poolRead); };
    check('the number is what is left, and the bar under the name shows how much', (await b.evaluate(poolRead)) === '18 7 0.72 - m-on p-on', await b.evaluate(poolRead));
    await b.evaluate(`${poolRow}.querySelector('.res-pool-minus').click()`);
    const poolMinus = await b.evaluate(poolRead);
    await b.evaluate(`${poolRow}.querySelector('.res-pool-plus').click()`);
    check('− spends one and + gets it back, saved as you go', poolMinus === '17 8 0.68 - m-on p-on' && (await b.evaluate(poolRead)) === '18 7 0.72 - m-on p-on', poolMinus);
    const typedPool = [await poolType('-7'), await poolType('+5'), await poolType('− 3'), await poolType('20')];
    check('typing −7 spends 7, +5 gets 5 back, a plain number is what is left', typedPool.map(s => s.split(' ')[0]).join() === '11,16,13,20', typedPool.join(' / '));
    const edges = [await poolType('30'), await poolType('abc'), await poolType('0'), await poolType('-4'), await poolType('+100')];
    check('it stays between 0 and the most, and what is not a number is put back', edges.join(' / ') === '25 0 1 - m-on p-off / 25 0 1 - m-on p-off / 0 25 0 spent m-off p-on / 0 25 0 spent m-off p-on / 25 0 1 - m-on p-off', edges.join(' / '));
    await poolType('12');
    const keyed = [await poolKey('ArrowUp'), await poolKey('ArrowDown'), await poolKey('ArrowDown'), await poolKey('Escape', '3'), await poolKey('Enter', '-2')];
    check('arrow keys step it, Escape drops what was typed, Enter keeps it', keyed.map(s => s.split(' ')[0]).join() === '13,12,11,11,9', keyed.join(' / '));
    const poolBox = await b.evaluate(`(() => { const r = ${poolRow}; r.scrollIntoView({ block: 'center' }); const m = r.querySelector('.res-pool-minus').getBoundingClientRect(); const i = r.querySelector('.res-pool-input').getBoundingClientRect(); return { mx: m.x + m.width / 2, my: m.y + m.height / 2, ix: i.x + i.width / 2, iy: i.y + i.height / 2 }; })()`);
    await sleep(200);
    for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, x: poolBox.mx, y: poolBox.my, button: 'left', clickCount: 1 });
    await sleep(100);
    const tapped = await b.evaluate(poolRead);
    for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, x: poolBox.ix, y: poolBox.iy, button: 'left', clickCount: 1 });
    await sleep(100);
    await b.send('Input.insertText', { text: '-5' });
    await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await sleep(100);
    check('a real click on −, then clicking the number and typing −5 and Enter', tapped.startsWith('8 17') && (await b.evaluate(poolRead)).startsWith('3 22'), tapped + ' / ' + await b.evaluate(poolRead));
    await b.evaluate(`Sheet._doLongRest()`); await sleep(300);
    check('a Long Rest fills it again', (await b.evaluate(poolRead)) === '25 0 1 - m-on p-off', await b.evaluate(poolRead));
    await b.evaluate(`document.getElementById('btn-res-edit').click()`); await sleep(100);
    const poolEditing = await b.evaluate(`(() => { const r = ${poolRow}; const i = r.querySelector('.res-pool-input'); const ro = i.readOnly && i.tabIndex === -1; r.querySelector('.res-pool-minus').click(); return [ro, Sheet._resEditIdx, CharStore.lv('resources')[0].used].join(); })()`);
    await b.evaluate(`document.getElementById('btn-res-edit').click()`); await sleep(100);
    check('while the list is edited, a tap opens the resource and spends nothing; Done gives the number back', poolEditing === 'true,0,0' && await b.evaluate(`!${poolRow}.querySelector('.res-pool-input').readOnly`), poolEditing);

    console.log('\n-- Exhaustion 4 halves the hit point maximum');
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', con: 14, hpMax: 41, hpCurrent: 35 });
    const hpNow = () => b.evaluate(`(() => { const m = document.getElementById('hpMax'); return [CharStore.lv('hpCurrent'), CharStore.lv('hpMax'), m.value, m.readOnly ? 'ro' : 'rw', CharStore.lv('combat_exhaustion')].join(' '); })()`);
    const exhaust = n => b.evaluate(`CharStore.sv('combat_exhaustion', ${n}); Sheet.recalcAll(); Sheet.applyConditionEffects()`);
    await exhaust(3); await sleep(60);
    check('exhaustion 3 leaves it alone', (await hpNow()) === '35 41 41 rw 3', await hpNow());
    await exhaust(4); await sleep(60);
    check('at 4 the Max field shows half, locked, and hit points come down to it; the real maximum is kept', (await hpNow()) === '20 41 20 ro 4', await hpNow());
    await b.evaluate(`Sheet._applyHeal(10)`); await sleep(60);
    check('healing stops at the halved maximum', (await hpNow()) === '20 41 20 ro 4', await hpNow());
    await b.evaluate(`(() => { const e = document.getElementById('hpMax'); e.value = 50; Sheet.sv('hpMax', 50); })()`); await sleep(60);
    const raised = await hpNow();
    await b.evaluate(`(() => { const e = document.getElementById('hpMax'); e.value = 41; Sheet.sv('hpMax', 41); })()`); await sleep(60);
    check('a level gained meanwhile raises the real maximum, and Max still shows half', raised === '20 50 25 ro 4' && (await hpNow()) === '20 41 20 ro 4', raised + ' / ' + await hpNow());
    await exhaust(5); await b.evaluate(`Sheet._doLongRest()`); await sleep(300);
    check('a long rest from 5 down to 4 still fills only half', (await hpNow()) === '20 41 20 ro 4', await hpNow());
    await b.evaluate(`Sheet._doLongRest()`); await sleep(300);
    check('and the rest that takes it to 3 gives the whole maximum back', (await hpNow()) === '41 41 41 rw 3', await hpNow());

    console.log('\n-- Advantage and disadvantage cancel');
    await openFixture(b, { charClass: 'Fighter', charLevel: '3', wis: 14, dex: 14,
      inventory: [{ name: 'Ring of Keen Eyes', category: 'gear', qty: 1, itemId: 'ke1', custom: true, active: true, effects: { advantage: [{ roll: 'skill', key: 'perception' }, { roll: 'save', key: 'dex' }] } }] });
    const advMarks = () => b.evaluate(`(() => { const t = id => { const e = document.getElementById(id); return [e.textContent.trim(), [...e.classList].filter(c => /^cond-.*-glow$/.test(c)).join('+') || '-', e.dataset.condTag || '-'].join(' '); }; return [t('skill-perception'), t('skill-stealth'), t('save-dex'), t('passivePerception'), t('passiveInsight')].join(' | '); })()`);
    const rollToast = args => b.evaluate(`(() => { document.querySelectorAll('.roll-toast').forEach(t => t.remove()); Sheet._conditionRollD20(${args}); const t = document.querySelector('.roll-toast'); const out = t ? t.textContent.replace(/\\s+/g, ' ') : '-'; document.querySelectorAll('.roll-toast').forEach(t => t.remove()); return out; })()`);
    let seen = await advMarks();
    check('an item\'s advantage marks its skill and save, and adds 5 to the passive', seen === '+2 cond-adv-glow ADV | +2 - - | +2 cond-adv-glow ADV | 17 cond-adv-glow ADV | 12 - -', seen);
    await exhaust(1); await sleep(60);
    seen = await advMarks();
    check('with exhaustion, the skill and its passive are marked as cancelled, a normal 12; the rest have disadvantage', seen === '+2 cond-even-glow EVEN | +2 cond-dis-glow DIS | +2 cond-adv-glow ADV | 12 cond-even-glow EVEN | 7 cond-dis-glow DIS', seen);
    check('hovering says why', /Ring of Keen Eyes.*Exhaustion.*roll normally/.test(await b.evaluate(`document.getElementById('skill-perception').dataset.condTip`)));
    const evenRoll = await rollToast(`'Perception Check', 2, 'check', 'wis', undefined, 'perception'`);
    check('the roll is a normal one, and says they cancel', /Adv: Ring of Keen Eyes and Disadv: Exhaustion cancel/.test(evenRoll) && !/\(Adv\)|\(Disadv\)/.test(evenRoll.replace(/Adv: |Disadv: /g, '')) && (await b.evaluate(`Sheet._getConditionRollMode('check', 'wis', 'perception').mode`)) === undefined, evenRoll);
    await exhaust(3); await sleep(60);
    check('at 3 the save cancels too', (await advMarks()).split(' | ')[2] === '+2 cond-even-glow EVEN', await advMarks());
    await b.evaluate(`CharStore.sv('conditions', ['Paralyzed']); Sheet.recalcAll(); Sheet.applyConditionEffects()`); await sleep(60);
    check('an automatic failure is not cancelled by advantage', (await advMarks()).split(' | ')[2] === '+2 cond-fail-glow FAIL' && (await b.evaluate(`Sheet._getConditionRollMode('save', 'dex').mode`)) === 'disadvantage', await advMarks());
    await b.evaluate(`CharStore.sv('conditions', []); Sheet.recalcAll()`); await exhaust(0); await sleep(60);
    check('and all of it clears with them', (await advMarks()) === '+2 cond-adv-glow ADV | +2 - - | +2 cond-adv-glow ADV | 17 cond-adv-glow ADV | 12 - -', await advMarks());

    console.log('\n-- Counts past 999, and old placeholder items');
    const fmt = await b.evaluate(`[0, 999, 1000, 1500, 9999, 10000, 999999, 1000000, 12345678].map(n => Sheet._fmtCount(n)).join(' ')`);
    check('a count shows k from 1000 and M from 1,000,000, never rounding up', fmt === '0 999 1k 1.5k 9.9k 10k 999k 1M 12M', fmt);
    const parsed = await b.evaluate(`['1500', '1.5k', '2M', '1,234,567', ' 12 ', 'abc', ''].map(t => String(Sheet._parseCount(t))).join(' ')`);
    check('typing reads k, M and commas, and refuses words', parsed === '1500 1500 2000000 1234567 12 null null', parsed);
    await openFixture(b, { charClass: 'Fighter', charLevel: '1', inventory: [{ itemId: 'ph1', name: 'FocusSpellcastingHoly', qty: 1, weight: 0, category: 'gear' }, { itemId: 'ph2', name: 'WeaponSimpleMelee', qty: 1, weight: 0, category: 'gear' }, { itemId: 'tq1', name: 'Torch', qty: 10, weight: 1, category: 'gear' }] });
    const fixedNames = await b.evaluate(`CharStore.lv('inventory').map(i => i.name + ':' + (i.weight || 0)).join()`);
    check('an item saved as a code name (FocusSpellcastingHoly) opens as a real item, and is saved so', fixedNames === 'Amulet:1,Any simple melee weapon:0,Torch:1' && await b.evaluate(`[...document.querySelectorAll('.inv-card-name')].every(n => !/[a-z][A-Z]/.test(n.textContent))`), fixedNames);
    const torchQty = `[...document.querySelectorAll('.inv-card')].find(c => /Torch/.test(c.querySelector('.inv-card-name')?.textContent)).querySelector('.qty-controls input')`;
    const qtyRead = () => b.evaluate(`(() => { const i = ${torchQty}; return [i.value, i.title, CharStore.lv('inventory').find(x => x.name === 'Torch').qty].join(' | '); })()`);
    const qtyBox = await b.evaluate(`(() => { const i = ${torchQty}; i.scrollIntoView({ block: 'center' }); const r = i.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await sleep(150);
    const typeQty = async text => {
      for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, x: qtyBox.x, y: qtyBox.y, button: 'left', clickCount: 1 });
      await sleep(80);
      await b.send('Input.insertText', { text });
      await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
      await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      await sleep(80);
    };
    await typeQty('1.5k');
    check('typing 1.5k and Enter keeps 1500, shown short, the whole number on hover', (await qtyRead()) === '1.5k | 1,500 | 1500', await qtyRead());
    await typeQty('12345678');
    check('a big stack shows in M, with no cap at 999', (await qtyRead()) === '12M | 12,345,678 | 12345678', await qtyRead());
    for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, x: qtyBox.x, y: qtyBox.y, button: 'left', clickCount: 1 });
    await sleep(80);
    check('clicking it shows all of it, to change', await b.evaluate(`${torchQty}.value`) === '12345678', await b.evaluate(`${torchQty}.value`));
    await b.evaluate(`document.activeElement.blur(); ${torchQty}.closest('.inv-card').querySelector('.qty-minus').click()`); await sleep(60);
    check('− still takes one away', (await qtyRead()) === '12M | 12,345,677 | 12345677', await qtyRead());
    check('the box stays inside its card', await b.evaluate(`(() => { const i = ${torchQty}, c = i.closest('.inv-card').getBoundingClientRect(), r = i.closest('.qty-controls').getBoundingClientRect(); return r.right <= c.right + 0.5 && i.scrollWidth <= i.clientWidth + 1; })()`));

    console.log('\n-- Realistic Capacity');
    await openFixture(b, { charClass: 'Fighter', charLevel: '3', str: 16, inventory: [{ itemId: 'anv', name: 'Anvil', qty: 1, weight: 40, category: 'gear' }] });
    check('with no bags there is no Realistic Capacity button', await b.evaluate(`document.getElementById('bag-limits-btn').hidden`));
    await b.evaluate(`Sheet.addItemToInventory({ ...DndData.allItems.find(i => i.name === 'Backpack') })`); await sleep(150);
    const bag = await b.evaluate(`CharStore.lv('inventory').find(i => i.isContainer)?.containerKey || ''`);
    const bagRead = () => b.evaluate(`(() => { const btn = document.getElementById('bag-limits-btn'), n = document.querySelector('.inv-container-count'); return [btn.hidden ? 'hidden' : 'shown', btn.getAttribute('aria-pressed'), CharStore.lv('inventory').find(i => i.itemId === 'anv').containerId ? 'in bag' : 'loose', n.textContent.replace(/\\s+/g, ' ').trim(), n.classList.contains('is-over') ? 'over' : 'ok'].join(' | '); })()`);
    const weightBefore = await b.evaluate(`Sheet.getTotalWeight()`);
    await b.evaluate(`Sheet._moveToContainer('anv', ${JSON.stringify(bag)})`); await sleep(100);
    let bagNow = await bagRead();
    check('a bag shows the button, on; a 40 lb. anvil will not go in a 30 lb. backpack', !!bag && /^shown \| true \| loose \| 0 items · .*\/30 lb\. \| ok$/.test(bagNow), bagNow);
    await b.evaluate(`document.getElementById('bag-limits-btn').click()`); await sleep(100);
    await b.evaluate(`Sheet._moveToContainer('anv', ${JSON.stringify(bag)})`); await sleep(100);
    bagNow = await bagRead();
    check('turned off, it goes in, the bag shows only its load', /^shown \| false \| in bag \| 1 item · 40 lb\.? \| ok$/.test(bagNow) && !/\/30/.test(bagNow), bagNow);
    check('and the anvil still counts toward what you carry', await b.evaluate(`Sheet.getTotalWeight()`) === weightBefore, String(await b.evaluate(`Sheet.getTotalWeight()`)) + ' vs ' + weightBefore);
    await b.evaluate(`document.getElementById('bag-limits-btn').click()`); await sleep(100);
    bagNow = await bagRead();
    check('turned on again, the bag shows it is over its limit', /^shown \| true \| in bag \| 1 item · 40.*\/30 lb\. \| over$/.test(bagNow) && await b.evaluate(`CharStore.lv('bagLimits') === true`), bagNow);

    console.log('\n-- An upright iPad');
    await openFixture(b, {
      charClass: 'Bard', charLevel: '5', cha: 16,
      charSpells: [{ name: 'Vicious Mockery', level: 0 }, { name: 'Healing Word', level: 1, prepared: true }, { name: 'Dissonant Whispers', level: 1, prepared: true }, { name: 'Hypnotic Pattern', level: 3, prepared: true }],
    });
    for (const width of [744, 820, 1024]) {
      await b.send('Emulation.setDeviceMetricsOverride', { width, height: 1180, deviceScaleFactor: 1, mobile: true });
      await sleep(300);
      const ipad = await b.evaluate(`(async () => {
        const wait = ms => new Promise(r => setTimeout(r, ms));
        const r = s => document.querySelector(s).getBoundingClientRect();
        const meet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const out = { hpHidden: meet(r('#btn-hp-recalc'), r('.hp-box .hp-sub-field:first-of-type')) };
        // The DC tile's name is whole, with the usual line under it and with a long one.
        const label = document.getElementById('dc-tile-label');
        out.dcCut = [];
        for (const [name, sub] of [[label.textContent, document.getElementById('dc-tile-sub').textContent], ['Magic Initiate spells', 'Hypnotic Pattern · Charisma']]) {
          label.textContent = name; document.getElementById('dc-tile-sub').textContent = sub;
          if (label.scrollWidth > label.clientWidth + 1 || meet(r('#dc-tile-btn'), r('#dc-tile-value')) || meet(r('#dc-tile-btn'), r('#dc-tile-sub'))) out.dcCut.push(name);
        }
        Sheet._renderDcTile();
        out.dcName = label.textContent;
        document.querySelector('.tab[data-tab="spells"]').click(); await wait(200);
        out.spellColumns = getComputedStyle(document.querySelector('.spell-cards')).gridTemplateColumns.split(' ').length;
        document.querySelector('.tab[data-tab="main"]').click(); await wait(200);
        document.getElementById('btn-cast-spell').click(); await wait(100);
        const row = [...document.querySelectorAll('.spell-picker .sp-list-row')].find(x => x.dataset.name === 'Healing Word');
        out.picker = { school: row?.dataset.school, act: row?.querySelector('.sp-list-time').dataset.act, stripe: getComputedStyle(row).boxShadow, gem: getComputedStyle(document.querySelector('.spell-picker .sp-list-level[data-level="1"]'), '::before').content };
        SpellPopup.close();
        return out;
      })()`);
      check(`${width}px: the Maximum HP plaque leaves Max in view`, !ipad.hpHidden);
      check(`${width}px: the DC tile's name isn't cut`, ipad.dcName === 'Bard spells' && !ipad.dcCut.length, JSON.stringify([ipad.dcName, ipad.dcCut]));
      check(`${width}px: one spell across`, ipad.spellColumns === 1, String(ipad.spellColumns));
      check(`${width}px: Cast a Spell has the school's stripe, the action's chip and the level's gem`, ipad.picker.school === 'evocation' && ipad.picker.act === 'bonus' && /inset/.test(ipad.picker.stripe) && ipad.picker.gem === '"1"', JSON.stringify(ipad.picker));
    }
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
    check('a desktop keeps two spells across', (await b.evaluate(`getComputedStyle(document.querySelector('.spell-cards')).gridTemplateColumns.split(' ').length`)) === 2);

    console.log('\n-- A window over the sheet pauses its animations, cheaply');
    // A :has() on the page's root (or body) re-checks on every change anywhere: a number's text
    // then restyled the whole page, about 30 ms a time. The pause is a class on the body instead.
    // (The hotbar's own window has one, body.hb-popout: it holds the bar alone.)
    const rootHas = ['style.css', 'arcane.css', 'hotbar.css'].filter(f => fs.existsSync(path.join(__dirname, '..', f))).flatMap(f => [...fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
      .matchAll(/(?:^|[\s,}])((?::root|html|body)(?:\[[^\]]*\]|\.[\w-]+|:not\((?!:has)[^)]*\))*(?::not\()?:has\()/gm)]
      .map(m => `${f}: ${m[1]}`).filter(s => !s.includes('body.hb-popout')));
    check('no :has() on the root or the body', !rootHas.length, rootHas.join(' | '));
    const pause = await b.evaluate(`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const st = document.createElement('style');
      st.textContent = '@keyframes probe-spin { to { opacity: .5; } } #probe-anim { animation: probe-spin 1s infinite; }';
      document.head.appendChild(st);
      const probe = document.createElement('div'); probe.id = 'probe-anim';
      document.getElementById('view-sheet').appendChild(probe);
      const now = () => getComputedStyle(probe).animationPlayState + (document.body.classList.contains('has-open-window') ? '+marked' : '');
      const out = { before: now() };
      const rest = document.getElementById('rest-modal-backdrop');
      rest.style.display = 'flex'; await wait(30); out.shown = now();
      rest.style.display = 'none'; await wait(30); out.hidden = now();
      const made = document.createElement('div'); made.id = 'hp-recalc-modal'; made.style.display = 'flex';
      document.body.appendChild(made); await wait(30); out.added = now();
      made.remove(); await wait(30); out.removed = now();
      probe.remove(); st.remove();
      return out;
    })()`);
    check('a window shown or added pauses the sheet, and closing it lets it go on',
      pause.before === 'running' && pause.shown === 'paused+marked' && pause.hidden === 'running' && pause.added === 'paused+marked' && pause.removed === 'running', JSON.stringify(pause));

    console.log('\n-- Screens open without errors');
    await b.evaluate(`location.hash = '#home'`);
    await sleep(500);
    check('home shows Back Up and Rules Data', await b.evaluate(`!!document.getElementById('btn-backup-all') && !!document.getElementById('btn-rules-data')`));
    await b.evaluate(`document.getElementById('btn-rules-data').click()`);
    const label = await b.evaluate(`document.getElementById('rules-data-current').textContent`);
    check('Rules Data dialog shows the commit', label.includes(commit.slice(0, 8)), label);
    await b.evaluate(`document.getElementById('rules-data-close').click()`);
    await b.evaluate(`document.getElementById('btn-new-char').click()`);
    await sleep(1500);
    const wizardClasses = await b.evaluate(`document.getElementById('wizard-view')?.textContent?.length || document.body.textContent.length`);
    check('character wizard opens', wizardClasses > 0);
    console.log('\n-- Auto-save');
    {
    await openFixture(b, { charClass: 'Fighter', charLevel: '3' });
    const myId = await b.evaluate('CharStore.activeId');
    const st = () => b.evaluate(`(() => { const btn = document.getElementById('btn-save-char'); return {
      text: btn.querySelector('.save-btn-text').textContent, cls: btn.className, title: btn.title,
      dirty: FileSync.isDirty(CharStore.activeId), on: FileSync.autosaveOn(),
      item: document.getElementById('btn-autosave')?.getAttribute('aria-checked') }; })()`);
    let s = await st();
    check('auto-save is on by default, and the menu switch says so', s.on && s.item === 'true', JSON.stringify(s));
    check('with no folder, the button says Saved', s.text === 'Saved' && /is-auto/.test(s.cls) && !/has-changes/.test(s.cls), JSON.stringify(s));
    await b.evaluate(`CharStore.sv('charNotesX', 'a')`);
    s = await st();
    check('a change with no folder leaves nothing unsaved (the browser has it)', !s.dirty && s.text === 'Saved' && /browser/.test(s.title), JSON.stringify(s));

    // Switched off: as before.
    await b.evaluate(`document.getElementById('btn-more').click()`); await sleep(50);
    await b.evaluate(`document.getElementById('btn-autosave').click()`); await sleep(50);
    const menuOpen = await b.evaluate(`document.getElementById('more-menu').classList.contains('open')`);
    s = await st();
    check('the switch turns it off, and the menu stays open', !s.on && s.item === 'false' && menuOpen, JSON.stringify(s) + ' open=' + menuOpen);
    await b.evaluate(`CharStore.sv('charNotesX', 'b')`);
    s = await st();
    check('switched off, a change waits for Save, as before', s.dirty && s.text === 'Save' && /has-changes/.test(s.cls), JSON.stringify(s));
    await b.evaluate(`document.getElementById('btn-autosave').click()`); await sleep(50);
    s = await st();
    check('switched back on with no folder, nothing is left unsaved', s.on && !s.dirty && s.text === 'Saved', JSON.stringify(s));
    await b.evaluate(`document.body.click()`);

    // A stand-in folder: records each file written.
    await b.evaluate(`(() => {
      window.__files = {}; window.__writes = 0; window.__perm = 'granted'; window.__slow = 0; window.__fail = false; window.__downloads = 0;
      window.__realDl = FileSync._downloadCharacter; window.__realExport = NotesManager.exportNotes;
      FileSync._downloadCharacter = () => { window.__downloads++; };
      NotesManager.exportNotes = () => { window.__downloads++; };
      FileSync._dirHandle = {
        name: 'Party', kind: 'directory',
        queryPermission: async () => window.__perm,
        requestPermission: async () => window.__perm,
        getFileHandle: async (name, opts) => ({
          createWritable: async () => {
            if (window.__fail) throw new Error('disk full');
            let buf = '';
            return { write: async t => { buf += t; if (window.__slow) await new Promise(r => setTimeout(r, window.__slow)); }, close: async () => { window.__files[name] = buf; window.__writes++; } };
          },
          getFile: async () => ({ text: async () => window.__files[name] || '{}' }),
        }),
        removeEntry: async name => { delete window.__files[name]; },
        values: async function* () {},
      };
    })()`);
    const fileOf = () => b.evaluate(`(() => { const k = Object.keys(window.__files).find(n => !n.startsWith('_')); return k ? JSON.parse(window.__files[k]) : null; })()`);
    await b.evaluate(`CharStore.sv('charNotesX', 'with folder')`);
    s = await st();
    check('with a folder, a change shows Saving… at once', s.dirty && s.text === 'Saving…' && /is-autosaving/.test(s.cls) && !/has-changes/.test(s.cls), JSON.stringify(s));
    await sleep(900);
    s = await st();
    let file = await fileOf();
    check('a moment later it is in the folder, and the button says Saved', !s.dirty && s.text === 'Saved' && file?.charNotesX === 'with folder' && /Party/.test(s.title), JSON.stringify(s) + ' ' + (file && file.charNotesX));

    // Typing fast: one write for a burst of changes.
    const w0 = await b.evaluate('window.__writes');
    await b.evaluate(`(async () => { for (const t of ['h', 'he', 'hel', 'hell', 'hello']) { CharStore.sv('charNotesX', t); await new Promise(r => setTimeout(r, 60)); } })()`);
    await sleep(900);
    file = await fileOf();
    const w1 = await b.evaluate('window.__writes');
    check('a burst of changes is saved once, with the last of them', w1 - w0 === 1 && file?.charNotesX === 'hello', `writes ${w1 - w0}, ${file && file.charNotesX}`);

    // A change made while a slow write is under way is saved after it.
    await b.evaluate(`window.__slow = 400; CharStore.sv('charNotesX', 'first')`);
    await sleep(650); // the write has started and is waiting
    await b.evaluate(`CharStore.sv('charNotesX', 'second')`);
    await sleep(250);
    s = await st();
    check('the first write ending does not mark the newer change saved', s.dirty, JSON.stringify(s));
    await sleep(1400);
    s = await st();
    file = await fileOf();
    check('the newer change follows it to the folder', !s.dirty && file?.charNotesX === 'second', JSON.stringify(s) + ' ' + (file && file.charNotesX));
    await b.evaluate(`window.__slow = 0`);

    // No permission yet: nothing is asked or downloaded on its own; the button asks for a click.
    await b.evaluate(`window.__perm = 'prompt'; CharStore.sv('charNotesX', 'no permission')`);
    await sleep(900);
    s = await st();
    file = await fileOf();
    let dl = await b.evaluate('window.__downloads');
    check('without permission it waits: nothing downloaded, the button asks for a click', s.dirty && s.text === 'Save' && /has-changes/.test(s.cls) && /Click to let the app save/.test(s.title) && dl === 0 && file?.charNotesX === 'second', JSON.stringify(s) + ' dl=' + dl);
    await b.evaluate(`window.__perm = 'granted'; document.getElementById('btn-save-char').click()`);
    await sleep(600);
    s = await st();
    file = await fileOf();
    check('a click on Save writes it, and auto-save goes on from there', !s.dirty && s.text === 'Saved' && file?.charNotesX === 'no permission', JSON.stringify(s));

    // A failed write: no download in its place, and the button says so.
    await b.evaluate(`window.__fail = true; CharStore.sv('charNotesX', 'will fail')`);
    await sleep(900);
    s = await st();
    dl = await b.evaluate('window.__downloads');
    check('a write that fails downloads nothing, and the button says it could not write', s.dirty && dl === 0 && /couldn't write/.test(s.title), JSON.stringify(s) + ' dl=' + dl);
    await b.evaluate(`window.__fail = false`);
    await b.evaluate(`CharStore.sv('charNotesX', 'recovered')`);
    await sleep(900);
    s = await st();
    check('the next change saves again once the folder works', !s.dirty && s.text === 'Saved' && !/couldn't/.test(s.title), JSON.stringify(s));

    // Notes go to their own file.
    await b.evaluate(`FileSync.markNotesDirty()`);
    await sleep(900);
    const notesSaved = await b.evaluate(`!!window.__files['_campaign_notes.json'] && !FileSync._notesDirty`);
    check('campaign notes are auto-saved to their file too', notesSaved);

    // Leaving the sheet just after a change: saved first, no question. (The suite's helpers answer the
    // question by themselves, so the calls are counted.)
    await b.evaluate(`window.__asked = 0; window.__askBefore = FileSync.askToLeave; { const real = FileSync.askToLeave; FileSync.askToLeave = Object.assign((...a) => { window.__asked++; return real.apply(FileSync, a); }, { auto: true }); }`);
    await b.evaluate(`CharStore.sv('charNotesX', 'just before leaving')`);
    await b.evaluate(`location.hash = '#home'`);
    await sleep(1200);
    const left = await b.evaluate(`({ asked: window.__asked, hash: location.hash })`);
    file = await fileOf();
    check('leaving right after a change saves it and asks nothing', left.asked === 0 && left.hash === '#home' && file?.charNotesX === 'just before leaving', JSON.stringify(left) + ' ' + (file && file.charNotesX));

    // Switched off with a folder: leaving with a change still asks.
        await b.evaluate(`location.hash = '#sheet/${myId}'`);
    await b.waitFor(`CharStore.activeId === '${myId}' && !CharStore._loading`, 20000); await sleep(800);
    await b.evaluate(`FileSync.setAutosave(false); CharStore.sv('charNotesX', 'off and leaving')`);
    await b.evaluate(`location.hash = '#home'`);
    await sleep(500);
    const asked = await b.evaluate(`window.__asked`);
    check('with auto-save off, leaving with a change still asks', asked === 1, 'asked ' + asked);
    await sleep(500);
    await b.evaluate(`FileSync.setAutosave(true); FileSync._dirHandle = null; FileSync._downloadCharacter = window.__realDl; NotesManager.exportNotes = window.__realExport; FileSync.askToLeave = window.__askBefore`);
    }

    console.log('\n-- Custom items: the ones on the sheet first, and item icons');
    {
    const lib = [
      { id: 'ci_a', name: 'Alpha Charm', category: 'magic', rarity: 'uncommon', effects: {} },
      { id: 'ci_b', name: 'Beta Ring', category: 'magic', rarity: 'rare', effects: {}, icon: 'ring' },
      { id: 'ci_c', name: 'Gamma Cloak', category: 'magic', rarity: 'common', effects: {} },
    ];
    await openFixture(b, { charClass: 'Fighter', charLevel: '3', customItems: lib });
    await b.evaluate(`Sheet.addCustomLibraryItem('Beta Ring')`); await sleep(200);
    // An earlier check leaves a search in the box; this one starts with none.
    await b.evaluate(`document.getElementById('ci-mgr-search').value = ''; Sheet.openCustomItemsManager()`); await sleep(200);
    const rows = () => b.evaluate(`[...document.querySelectorAll('#ci-manager-list tr')].filter(r => !r.hidden).map(r => r.classList.contains('ci-mgr-group') ? '# ' + r.textContent.trim() : r.querySelector('.ci-mgr-name').firstChild.nodeType === 3 ? r.querySelector('.ci-mgr-name').firstChild.textContent : '[' + r.querySelector('.item-icon').dataset.icon + '] ' + r.querySelector('.ci-mgr-name').childNodes[1].textContent)`);
    let r = await rows();
    check('the items on the sheet come first, under their own heading', JSON.stringify(r) === JSON.stringify(['# On this character1', '[ring] Beta Ring', '# Not on this character2', 'Alpha Charm', 'Gamma Cloak']), JSON.stringify(r));
    await b.evaluate(`document.getElementById('ci-mgr-search').value = 'gamma'; document.getElementById('ci-mgr-search').dispatchEvent(new Event('input'))`); await sleep(50);
    r = await rows();
    check('a search hides a heading with nothing left under it', JSON.stringify(r) === JSON.stringify(['# Not on this character2', 'Gamma Cloak']), JSON.stringify(r));
    await b.evaluate(`document.getElementById('ci-mgr-search').value = ''; document.getElementById('ci-mgr-search').dispatchEvent(new Event('input'))`);
    await b.evaluate(`document.querySelector('#ci-manager-list .ci-mgr-row .ci-mgr-check').click(); document.getElementById('ci-mgr-selectall').click()`); await sleep(50);
    const sel = await b.evaluate(`Sheet._ciMgrSelectedIds().length`);
    check('select-all still picks the three items, not the headings', sel === 3, String(sel));
    await b.evaluate(`document.getElementById('ci-mgr-selectall').click()`);
    // Adding from the list moves the item up.
    await b.evaluate(`[...document.querySelectorAll('#ci-manager-list .ci-mgr-row')].find(t => t.dataset.id === 'ci_c').querySelector('.ci-mgr-add').click()`); await sleep(200);
    r = await rows();
    check('an item added from the list moves up with the others on the sheet', r[0] === '# On this character2' && r.slice(1, 3).sort().join() === 'Gamma Cloak,[ring] Beta Ring' && r[3] === '# Not on this character1', JSON.stringify(r));
    await b.evaluate(`Sheet._closeCustomItemsManager()`);

    const draw = await b.evaluate(`(() => {
      const host = document.createElement('div'); document.body.appendChild(host);
      const out = {};
      [...Sheet.ITEM_ICONS, ...Sheet.ATTACK_ICONS].forEach(k => { const s = document.createElement('span'); s.className = 'item-icon'; s.dataset.icon = k; host.appendChild(s); out[k] = getComputedStyle(s).getPropertyValue('--atk-icon'); });
      host.remove();
      const vals = Object.values(out);
      return { n: vals.length, missing: Object.keys(out).filter(k => !out[k].includes('svg')), dupes: vals.length - new Set(vals).size };
    })()`);
    check('every icon in the lists has a drawing of its own', draw.n > 60 && draw.missing.length === 0 && draw.dupes === 0, JSON.stringify(draw));

    // The builder: an icon picked for a new weapon.
    await b.evaluate(`Sheet.openCustomItemModal()`); await sleep(200);
    let ci = await b.evaluate(`({ icon: document.getElementById('custom-item-form').icon.value, btn: document.getElementById('ci-icon-btn').dataset.icon || '', shown: getComputedStyle(document.getElementById('ci-icon-btn')).display })`);
    check('a new item starts with no icon (the gem), and the button shows', ci.icon === '' && ci.btn === '' && ci.shown !== 'none', JSON.stringify(ci));
    await b.evaluate(`document.getElementById('ci-icon-btn').click()`); await sleep(100);
    const pk = await b.evaluate(`(() => { const p = document.querySelector('.atk-icon-picker'); return p && { inModal: !!p.closest('#custom-item-modal'), n: p.querySelectorAll('.atk-icon-opt').length, total: 1 + Sheet.ITEM_ICONS.length + Sheet.ATTACK_ICONS.length, colors: !!p.querySelector('.atk-color-opt'), first: p.querySelectorAll('.atk-icon-opt')[1].dataset.icon, z: getComputedStyle(p).zIndex }; })()`);
    check('the picker opens inside the builder, item icons first, no colours', pk && pk.inModal && pk.first === 'ring' && !pk.colors && pk.n === pk.total, JSON.stringify(pk));
    const vis = await b.evaluate(`(() => { const p = document.querySelector('.atk-icon-picker'); const r = p.querySelector('[data-icon="hammer"]').getBoundingClientRect(); const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!el && !!el.closest('.atk-icon-picker'); })()`);
    check('the picker is on top of the builder, so its icons can be clicked', vis);
    await b.evaluate(`document.querySelector('.atk-icon-picker [data-icon="hammer"]').click()`); await sleep(50);
    ci = await b.evaluate(`({ icon: document.getElementById('custom-item-form').icon.value, btn: document.getElementById('ci-icon-btn').dataset.icon || '', mask: getComputedStyle(document.getElementById('ci-icon-btn')).getPropertyValue('--atk-icon').slice(0, 60) })`);
    check('picking an icon keeps it in the form and shows it on the button', ci.icon === 'hammer' && ci.btn === 'hammer', JSON.stringify(ci));
    // Escape closes the picker, not the builder.
    await b.evaluate(`document.querySelector('.atk-icon-picker').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await sleep(50);
    const esc = await b.evaluate(`({ picker: !!document.querySelector('.atk-icon-picker'), builder: !document.getElementById('custom-item-modal').hidden })`);
    check('Escape closes the picker and leaves the builder open', !esc.picker && esc.builder, JSON.stringify(esc));
    await b.evaluate(`(() => { const f = document.getElementById('custom-item-form'); f.name.value = 'Thunder Maul'; f.category.value = 'weapon'; f.category.dispatchEvent(new Event('change')); f.rarity.value = 'rare'; })()`);
    await sleep(100);
    await b.evaluate(`Sheet.saveCustomItem({ addToSheet: true })`); await sleep(300);
    const inv = await b.evaluate(`CharStore.lv('inventory').filter(i => i.name === 'Thunder Maul').map(i => ({ icon: i.icon, own: !!i.iconOwn }))`);
    const def = await b.evaluate(`CharStore.lv('customItems').find(d => d.name === 'Thunder Maul')?.icon`);
    check('the library item and its copy on the sheet both have the icon', def === 'hammer' && inv.length === 1 && inv[0].icon === 'hammer' && !inv[0].own, JSON.stringify({ def, inv }));
    const card = name => b.evaluate(`(() => { const c = [...document.querySelectorAll('#magic-items-list .feat-card')].find(c => c.querySelector('.feat-card-name').textContent.trim() === ${JSON.stringify(name)}); if (!c) return null; return { icon: c.dataset.icon || '', mark: getComputedStyle(c).getPropertyValue('--fx-card-mark').slice(0, 400), btn: getComputedStyle(c.querySelector('.mi-icon-btn')).display, before: getComputedStyle(c.querySelector('.feat-card-name'), '::before').display }; })()`);
    let c = await card('Thunder Maul');
    check('its Magic Items card shows the hammer in place of the gem', c && c.icon === 'hammer' && c.mark.includes('M12.6%202.6l8.8') && c.btn !== 'none' && c.before === 'none', JSON.stringify(c));
    c = await card('Gamma Cloak');
    check('an item with no icon keeps the gem', c && c.icon === '' && c.mark.includes('M6.5%203h11'), JSON.stringify(c));

    // An attack with the weapon takes its icon, and the player can still pick another.
    await b.evaluate(`Sheet.addAttackRow({})`); await sleep(100);
    const pickWeapon = (idx, name) => b.evaluate(`(() => { const tr = document.querySelectorAll('#attacks-body tr')[${idx}]; const n = tr.querySelector('.atk-name'); n.value = ${JSON.stringify(name)}; n.dispatchEvent(new Event('change')); })()`);
    const rowsNow = () => b.evaluate(`(CharStore.lv('attacks') || []).map(a => ({ name: a.name, icon: a.icon || '', fromItem: !!a.iconFromItem }))`);
    const last = async () => (await rowsNow()).slice(-1)[0];
    let n = (await b.evaluate(`document.querySelectorAll('#attacks-body tr').length`)) - 1;
    await pickWeapon(n, 'Thunder Maul'); await sleep(100);
    let a = await last();
    check('picking the weapon in an attack row gives the row its icon', a.name === 'Thunder Maul' && a.icon === 'hammer' && a.fromItem, JSON.stringify(a));
    const rowMask = await b.evaluate(`getComputedStyle(document.querySelectorAll('#attacks-body tr')[${n}]).getPropertyValue('--atk-icon').includes('M12.6%202.6l8.8')`);
    check('the row draws the hammer', rowMask);
    // The player's own pick wins over the item's.
    await b.evaluate(`document.querySelectorAll('#attacks-body tr')[${n}].querySelector('.atk-icon-btn').click()`); await sleep(80);
    const atkPicker = await b.evaluate(`(() => { const p = document.querySelector('.atk-icon-picker'); return { n: p.querySelectorAll('.atk-icon-opt').length, total: 1 + Sheet.ITEM_ICONS.length + Sheet.ATTACK_ICONS.length, colors: !!p.querySelector('.atk-color-opt'), first: p.querySelectorAll('.atk-icon-opt')[1].dataset.icon }; })()`);
    check('the attack picker still has colours, with the item icons added after its own', atkPicker.colors && atkPicker.first === 'sword' && atkPicker.n === atkPicker.total, JSON.stringify(atkPicker));
    // A short window: the picker stays inside it, and scrolls.
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 560, deviceScaleFactor: 1, mobile: false }); await sleep(200);
    await b.evaluate(`document.querySelector('.atk-icon-picker .atk-pick-done').click(); document.querySelectorAll('#attacks-body tr')[${n}].querySelector('.atk-icon-btn').click()`); await sleep(100);
    const fits = await b.evaluate(`(() => { const p = document.querySelector('.atk-icon-picker'), r = p.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: innerHeight, scrolls: p.scrollHeight > p.clientHeight }; })()`);
    check('in a short window the picker stays inside it, and scrolls', fits.top >= 0 && fits.bottom <= fits.h && fits.scrolls, JSON.stringify(fits));
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false }); await sleep(200);
    await b.evaluate(`document.querySelector('.atk-icon-picker [data-icon="axe"]').click(); document.querySelector('.atk-icon-picker .atk-pick-done').click()`); await sleep(80);
    a = await last();
    check('an icon picked in the attacks table is the row\'s own', a.icon === 'axe' && !a.fromItem, JSON.stringify(a));
    // A second row with the weapon, left to follow the item.
    await b.evaluate(`Sheet.addAttackRow({})`); await sleep(80);
    await pickWeapon(n + 1, 'Thunder Maul'); await sleep(100);
    // The card's icon changes: the following row changes with it, the row with its own icon doesn't.
    await b.evaluate(`[...document.querySelectorAll('#magic-items-list .feat-card')].find(c => c.querySelector('.feat-card-name').textContent.trim() === 'Thunder Maul').querySelector('.mi-icon-btn').click()`); await sleep(80);
    await b.evaluate(`document.querySelector('.atk-icon-picker [data-icon="bolt"]').click()`); await sleep(100);
    const pickerStill = await b.evaluate(`!!document.querySelector('.atk-icon-picker')`);
    let rs = await rowsNow();
    c = await card('Thunder Maul');
    const invNow = await b.evaluate(`CharStore.lv('inventory').find(i => i.name === 'Thunder Maul')`);
    check('picking on the card gives the copy its own icon, and the card shows it', invNow.icon === 'bolt' && invNow.iconOwn && c.icon === 'bolt' && pickerStill, JSON.stringify({ icon: invNow.icon, own: invNow.iconOwn, card: c.icon, pickerStill }));
    check('the row following the item changes, the one with its own icon stays', rs[n].icon === 'axe' && rs[n + 1].icon === 'bolt' && rs[n + 1].fromItem, JSON.stringify(rs.slice(n)));
    await b.evaluate(`document.querySelector('.atk-icon-picker .atk-pick-done').click()`);
    // Editing the library item: the copy keeps the icon it was given on the sheet.
    await b.evaluate(`Sheet.editCustomLibraryItem(CharStore.lv('customItems').find(d => d.name === 'Thunder Maul').id)`); await sleep(200);
    const loaded = await b.evaluate(`({ icon: document.getElementById('custom-item-form').icon.value, btn: document.getElementById('ci-icon-btn').dataset.icon || '' })`);
    check('editing a library item loads its icon into the builder', loaded.icon === 'hammer' && loaded.btn === 'hammer', JSON.stringify(loaded));
    await b.evaluate(`Sheet._ciSetIcon('flame'); Sheet.saveCustomItem()`); await sleep(300);
    const after = await b.evaluate(`CharStore.lv('inventory').find(i => i.name === 'Thunder Maul')`);
    check('a copy with its own icon keeps it when the library item changes', after.icon === 'bolt' && after.iconOwn, JSON.stringify({ icon: after.icon, own: after.iconOwn }));
    // Auto on the card goes back to the library item's icon.
    await b.evaluate(`[...document.querySelectorAll('#magic-items-list .feat-card')].find(c => c.querySelector('.feat-card-name').textContent.trim() === 'Thunder Maul').querySelector('.mi-icon-btn').click()`); await sleep(80);
    await b.evaluate(`document.querySelector('.atk-icon-picker .atk-icon-opt.is-auto').click(); document.querySelector('.atk-icon-picker .atk-pick-done').click()`); await sleep(100);
    const auto = await b.evaluate(`CharStore.lv('inventory').find(i => i.name === 'Thunder Maul')`);
    rs = await rowsNow();
    check('Auto on the card goes back to the library item\'s icon, and the following row too', auto.icon === 'flame' && !auto.iconOwn && rs[n + 1].icon === 'flame', JSON.stringify({ icon: auto.icon, own: auto.iconOwn, row: rs[n + 1] }));
    // A magic item from the rules data can have an icon too.
    await b.evaluate(`(() => { const inv = CharStore.lv('inventory'); inv.push({ itemId: 'dbx', name: 'Cloak of Protection', category: 'magic', rarity: 'uncommon', qty: 1, reqAttune: true }); CharStore.sv('inventory', inv); Sheet.renderMagicItems(); })()`); await sleep(100);
    await b.evaluate(`[...document.querySelectorAll('#magic-items-list .feat-card')].find(c => c.dataset.itemId === 'dbx').querySelector('.mi-icon-btn').click()`); await sleep(80);
    await b.evaluate(`document.querySelector('.atk-icon-picker [data-icon="cloak"]').click(); document.querySelector('.atk-icon-picker .atk-pick-done').click()`); await sleep(100);
    c = await card('Cloak of Protection');
    check('a magic item from the rules data can be given an icon on its card', c && c.icon === 'cloak', JSON.stringify(c));
    // Reload: icons stay.
    const id = await b.evaluate('CharStore.activeId');
    await b.evaluate(`location.hash = '#home'`); await sleep(300);
    await b.evaluate(`location.hash = '#sheet/${id}'`);
    await b.waitFor(`CharStore.activeId === '${id}' && !CharStore._loading`, 20000); await sleep(1200);
    c = await card('Cloak of Protection');
    const rowIcons = await b.evaluate(`[...document.querySelectorAll('#attacks-body tr')].map(tr => (tr.dataset.icon || '') + (tr.dataset.iconItem ? '*' : ''))`);
    check('after reopening, the card and the rows keep their icons', c?.icon === 'cloak' && rowIcons.slice(-2).join() === 'axe,flame*', JSON.stringify({ c: c && c.icon, rowIcons }));
    await b.evaluate(`window.scrollTo(0, 0); document.getElementById('magic-items-list').scrollIntoView({ block: 'center' })`); await sleep(300);
    const clip = await b.evaluate(`(() => { const r = document.getElementById('magic-items-list').getBoundingClientRect(); return { x: Math.max(0, r.x - 10), y: Math.max(0, r.y - 10), width: r.width + 20, height: Math.min(r.height + 20, 400), scale: 1 }; })()`);
    // Classic look: no icon buttons drawn.
    await b.evaluate(`document.querySelector('.skin-btn[data-skin="classic"]').click()`); await sleep(200);
    const classic = await b.evaluate(`({ mi: getComputedStyle(document.querySelector('.mi-icon-btn')).display, ci: getComputedStyle(document.getElementById('ci-icon-btn')).display })`);
    check('the Classic look, which draws no icons, hides the icon buttons', classic.mi === 'none' && classic.ci === 'none', JSON.stringify(classic));
    await b.evaluate(`document.querySelector('.skin-btn[data-skin="arcane"]').click()`); await sleep(100);
    }
    check('no uncaught errors', b.errors.length === 0, b.errors.slice(0, 3).join(' | ').slice(0, 500));
  } finally {
    await b.close();
  }
}

async function emptyCacheOffline() {
  const b = await launch(9344);
  try {
    console.log('\n-- Clean profile, offline, no cache');
    await b.send('Page.navigate', { url: 'about:blank' });
    await b.offline(true);
    await b.load();
    const shown = await b.waitFor('!!document.querySelector(\'[data-notice-key="rules-data"]\')', 30000);
    check('shows the rules data warning', shown);
    check('home page still usable', await b.evaluate(`!!document.getElementById('btn-new-char')`));
    check('no uncaught errors', b.errors.length === 0, b.errors.slice(0, 3).join(' | ').slice(0, 400));
  } finally {
    await b.close();
  }
}

// Runs in the page: creates a character through every wizard step, picking the first valid
// answers. Returns what stopped it, or a summary of the character it made.
async function driveWizard(spec) {
  const { race, lineage, bg, cls, subclass, picks, abilityPicks } = spec;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const setInput = (id, v) => { const i = document.getElementById(id); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); };
  location.hash = '#home'; await wait(150);
  document.getElementById('btn-new-char').click(); await wait(250);
  const d = () => Wizard.draft;
  const blocked = [];
  const next = async label => {
    const err = Wizard._validateStep();
    if (err) { blocked.push(label + ': ' + err); return false; }
    Wizard.currentStep++; Wizard.maxVisitedStep = Math.max(Wizard.maxVisitedStep, Wizard.currentStep); Wizard.renderStep(); await wait(100);
    return true;
  };
  setInput('wiz-race-search', race); await wait(100);
  const rows = [...document.querySelectorAll('.wiz-lineage-row')];
  const row = lineage ? rows.find(r => r.dataset.lineage === lineage) : rows[0];
  if (row) { row.click(); await wait(60); }
  document.querySelectorAll('#wiz-race-preview input[type=radio]').forEach(r => { if (![...document.querySelectorAll('input[name="' + r.name + '"]')].some(x => x.checked)) r.click(); });
  await wait(30);
  if (abilityPicks) d()._raceAbilityPicks = abilityPicks;
  const skillChoice = Wizard._raceSkillChoice();
  if (skillChoice) d()._raceSkillChoices = (spec.raceSkills || skillChoice.from).slice(0, skillChoice.count);
  if (Wizard._raceGivesFeat()) d()._raceFeat = spec.feat || 'Alert';
  if (spec.featChoices) d()._raceFeatChoices = spec.featChoices;
  if (Wizard._raceMixedCount()) d()._raceMixedChoices = spec.raceMixed || ALL_SKILL_KEYS.slice(0, Wizard._raceMixedCount()).map(sk => 'skill:' + _normalizeSkillKey(sk));
  if ((d()._raceInfo?.sizes?.length || 0) > 1) d()._raceSizeChoice = d()._raceInfo.sizes[0];
  if (raceSeasons(d()._raceInfo, Wizard._chosenSubrace()).length) d()._eladrinSeason = spec.season || 'Winter';
  const ancestryTile = document.querySelector('#wiz-race-preview [data-pick="raceResist"]');
  if (ancestryTile) {
    ancestryTile.click(); await wait(80);
    const opts = [...document.querySelectorAll('.choice-overlay .cp-option')];
    (opts.find(o => o.textContent.includes(spec.ancestry || 'Red')) || opts[0])?.click(); await wait(30);
    document.querySelector('.choice-overlay .cp-done')?.click(); await wait(80);
  }
  await window.__fillNeeds(/^Tool/);
  // A race's cantrip of your choice (High Elf: one from the wizard list).
  await window.__fillNeeds(/^Cantrip/);
  if (!(await next('race'))) return { blocked };
  setInput('wiz-bg-search', bg); await wait(100);
  const lang = Wizard._langRequirements(d());
  if (lang.chooseCount) d()._bgLanguages = ['Elvish', 'Dwarvish', 'Giant', 'Orc', 'Gnomish'].filter(l => !lang.fixed.includes(l)).slice(0, lang.chooseCount);
  // The real control, so gold and everything else tied to it runs.
  document.querySelector('#bg-equip-choices input[type=radio]')?.click();
  await window.__fillNeeds(/skill|tool/i);
  d()._bgGamingSetChoice = 'Dice Set';
  d()._bgInstrumentChoice = 'Lute';
  if (!(await next('background'))) return { blocked };
  setInput('wiz-class-search', cls); await wait(100);
  const ci = d()._classInfo;
  if (subclass) { const sel = document.getElementById('wiz-subclass-select'); sel.value = subclass; sel.dispatchEvent(new Event('change', { bubbles: true })); await wait(40); }
  if (picks) picks();
  document.querySelectorAll('#wiz-subclass-choices select[data-choice]').forEach((sel, i) => {
    if (sel.value) return;
    sel.selectedIndex = Math.min(1 + i, sel.options.length - 1);
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  if (ci?.skillChoices) d()._classSkillChoices = ci.skillChoices.from.slice(0, ci.skillChoices.count || 2);
  if (ci?.expertiseCount) d()._expertiseChoices = (d()._classSkillChoices || []).slice(0, ci.expertiseCount);
  if (ci?.fightingStyleLevel === 1) d()._fightingStyle = getFightingStyles(cls)[0].name;
  if (ci?.toolProfChoices?.length) {
    const artisan = ["Brewer's Supplies", "Cobbler's Tools", "Mason's Tools"];
    const instruments = ['Flute', 'Drum', 'Horn'];
    const picks = ci.toolProfChoices.flatMap(g => Array.from({ length: g.count }, () => g.type));
    d()._classToolChoices = picks.map(type => (type === 'artisan' || type === 'artisanOrInstrument' ? artisan.shift() : instruments.shift()));
    d()._classToolCategories = picks.map(type => (type === 'artisanOrInstrument' ? 'artisan' : type));
  }
  if (!(await next('class'))) return { blocked };
  ['str', 'dex', 'con', 'int', 'wis', 'cha'].forEach((a, i) => { d()[a] = [15, 14, 13, 12, 10, 8][i]; });
  if (!(await next('abilities'))) return { blocked };
  if (Wizard.steps[Wizard.currentStep] === 'feat') {
    if (Wizard._stepSkipped(Wizard.currentStep)) { Wizard.currentStep++; Wizard.renderStep(); await wait(100); }
    else if (!(await next('feat'))) return { blocked };
  }
  (ci?.startingEquipment?.defaultData || []).forEach((r, i) => { const keys = Object.keys(r).filter(k => k !== '_'); if (!r._ && keys.length) d()['_equipChoice_' + i] = keys[0]; });
  d()._equipInstrument = d()._equipInstrument || 'Lute';
  // A holy symbol, arcane or druidic focus: its picker, used through the control when the spec names one.
  const focusPickers = [...document.querySelectorAll('.wiz-equip-focus-select')].map(x => x.dataset.focus + ':' + [...x.options].map(o => o.value).join('/'));
  if (spec.focus) { const sel = document.querySelector('.wiz-equip-focus-select'); if (sel) { sel.value = spec.focus; sel.dispatchEvent(new Event('change', { bubbles: true })); } }
  if (!(await next('equipment'))) return { blocked };
  if (Wizard.steps[Wizard.currentStep] === 'spells') {
    // Tick boxes through the real controls, a few from each list.
    const lists = [...document.querySelectorAll('#wizard-body input[type=checkbox]')].filter(b => !b.disabled);
    lists.slice(0, 3).forEach(b => b.click());
    await wait(40);
    if (!(await next('spells'))) return { blocked };
  }
  if (Wizard.steps[Wizard.currentStep] === 'options' && !(await next('options'))) return { blocked };
  const finalStep = Wizard.steps[Wizard.currentStep];
  Wizard.finish(); await wait(1000);
  const spells = CharStore.lv('charSpells', []) || [];
  const names = spells.map(s => s.name + '/' + s.level);
  const prompt = document.getElementById('subclass-choice-modal')?.textContent.replace(/\s+/g, ' ').slice(0, 80) || null;
  return {
    finalStep, opened: !!CharStore.activeId, cls: CharStore.lv('charClass'), subclass: CharStore.lv('charSubclass'), sub: CharStore.lv('charSubrace'),
    scores: ['str', 'dex', 'con', 'int', 'wis', 'cha'].map(a => CharStore.lv(a)).join(),
    resources: (CharStore.lv('resources', []) || []).map(r => r.name + ':' + r.max),
    resist: (CharStore.lv('resistances', []) || []).join(),
    spells: names, dup: names.filter((n, i) => names.indexOf(n) !== i), hp: CharStore.lv('hpMax'), prompt,
    inv: (CharStore.lv('inventory', []) || []).map(i => i.name), focusPickers,
    bg: document.getElementById('full-background-text')?.textContent.length || 0,
  };
}

const callWizard = (b, spec) => b.evaluate('(' + driveWizard.toString() + ')(' + JSON.stringify(spec) + ')');
const dismissPrompts = b => b.evaluate("document.getElementById('subclass-choice-modal')?.remove(); document.getElementById('subrace-modal')?.remove()");

async function wizardEveryClass() {
  const b = await launch(9345);
  try {
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
    await b.load();
    console.log('\n-- Wizard, start to finish, every class');
    const specs = [
      { race: 'Human', lineage: 'Standard', bg: 'Acolyte', cls: 'Barbarian', scores: '16,15,14,13,11,9' },
      { race: 'Dwarf', lineage: 'Hill', bg: 'Soldier', cls: 'Bard', scores: '15,14,15,12,11,8' },
      { race: 'Elf', lineage: 'High', bg: 'Sage', cls: 'Cleric', subclass: 'Life Domain', scores: '15,16,13,13,10,8', res: [], focusItem: 'Amulet' },
      { race: 'Halfling', lineage: 'Lightfoot', bg: 'Criminal', cls: 'Druid', scores: '15,16,13,12,10,9', focusItem: 'Sprig of Mistletoe' },
      { race: 'Half-Orc', lineage: 'Standard', bg: 'Soldier', cls: 'Fighter', scores: '17,14,14,12,10,8', res: ['Second Wind:1', 'Relentless Endurance:1'] },
      { race: 'Tiefling', lineage: 'Zariel', bg: 'Noble', cls: 'Monk', scores: '16,14,13,12,10,10' },
      { race: 'Dragonborn', lineage: 'Standard', bg: 'Noble', cls: 'Paladin', scores: '17,14,13,12,10,9', res: ['Divine Sense:1', 'Lay on Hands:5', 'Breath Weapon:1'], ancestry: 'Silver', resist: 'cold', focus: 'Emblem', focusItem: 'Emblem' },
      { race: 'Half-Elf', lineage: 'Standard', bg: 'Folk Hero', cls: 'Ranger', abilityPicks: ['str', 'con'], scores: '16,14,14,12,10,10' },
      { race: 'Gnome', lineage: 'Rock', bg: 'Guild Artisan', cls: 'Rogue', scores: '15,14,14,14,10,8' },
      { race: 'Human', lineage: 'Variant', bg: 'Hermit', cls: 'Sorcerer', subclass: 'Divine Soul', abilityPicks: ['str', 'dex'], scores: '16,15,13,12,10,8' },
      { race: 'Tiefling', lineage: 'Variant; Winged', bg: 'Charlatan', cls: 'Warlock', subclass: 'The Fiend', abilityPicks: ['cha'], scores: '15,14,13,13,10,10' },
      { race: 'Elf', lineage: 'Wood', bg: 'Sage', cls: 'Wizard', scores: '15,16,13,12,11,8' },
      { race: 'Gnome', lineage: 'Forest', bg: 'Outlander', cls: 'Artificer', scores: '15,15,13,14,10,8' },
    ];
    for (const spec of specs) {
      const r = await callWizard(b, spec);
      const label = spec.cls + ' (' + spec.race + ' ' + spec.lineage + ')';
      check(label + ' reaches a sheet', r.opened && r.finalStep === 'review' && r.cls === spec.cls, JSON.stringify(r.blocked || r).slice(0, 300));
      if (!r.opened) continue;
      check('  ability scores include every racial bonus', r.scores === spec.scores, r.scores + ' expected ' + spec.scores);
      check('  no spell listed twice', r.dup.length === 0, r.dup.join());
      check('  background details on the Features tab', r.bg > 20, String(r.bg));
      if (spec.subclass) check('  has its subclass from the wizard', r.subclass === spec.subclass, String(r.subclass));
      (spec.res || []).forEach(x => check('  has ' + x, r.resources.includes(x), r.resources.join()));
      if (spec.resist) check('  the ancestry chosen in the wizard gives its resistance', r.resist === spec.resist, r.resist);
      check('  every starting item has a real name, not a code like FocusSpellcastingHoly', r.inv.every(n => !/^[A-Za-z]*[a-z][A-Z][A-Za-z]*$/.test(n)), r.inv.join());
      if (spec.focusItem) check('  the spellcasting focus is a real item: ' + spec.focusItem + (spec.focus ? ', picked in the equipment step' : ', the first of its kind'), r.inv.includes(spec.focusItem) && r.focusPickers.length === 1, r.focusPickers.join() + ' | ' + r.inv.join());
      check('  no script errors', b.errors.length === 0, b.errors.splice(0).slice(0, 2).join(' | ').slice(0, 400));
      await dismissPrompts(b);
    }

    console.log('\n-- Copied entries in the rules data');
    const copies = await b.evaluate(String.raw`(() => {
      const bg = n => DndData.backgrounds.find(x => x.name === n);
      const left = list => list.filter(x => x._copy && !x.entries && !x.ability).map(x => x.name);
      const spy = bg('Variant Criminal (Spy)');
      const chain = bg('Augen Trust (Spy)');
      const acolyte = bg("Baldur's Gate Acolyte");
      const merchant = bg('Variant Guild Artisan (Guild Merchant)');
      const names = b => (b.entries || []).map(e => e?.name).filter(Boolean);
      return {
        emptyBackgrounds: DndData.backgrounds.filter(x => x._copy && !x.entries).map(x => x.name),
        spySkills: !!spy.skillProficiencies, spyFeature: names(spy).includes('Feature: Spy Contact'), spyOld: names(spy).includes('Feature: Criminal Contact'),
        chain: names(chain).includes('Feature: Spy Contact'), chainSkills: !!chain.skillProficiencies,
        acolyteFeature: names(acolyte).includes('Feature: Shelter of the Faithful'), acolyteExtra: names(acolyte).some(n => /Baldur's Gate Feature/.test(n)),
        merchantOwnTools: JSON.stringify(merchant.toolProficiencies) !== JSON.stringify(bg('Guild Artisan').toolProficiencies),
        emptyItems: DndData.items.filter(x => x._copy && !x.entries).map(x => x.name),
        emptyRaces: left(DndData.races),
        goblins: DndData.races.filter(r => r._copy).map(r => r.name + '/' + r.source + ':' + JSON.stringify(r.ability || r.lineage || null)).slice(0, 12),
      };
    })()`);
    check('no background is left an empty copy', copies.emptyBackgrounds.length === 0, copies.emptyBackgrounds.join());
    check('a copied background gets the original skills, with its own feature', copies.spySkills && copies.spyFeature && !copies.spyOld, JSON.stringify(copies));
    check('copies of copies resolve', copies.chain && copies.chainSkills, JSON.stringify(copies));
    check('additions keep the original too', copies.acolyteFeature && copies.acolyteExtra, JSON.stringify(copies));
    check('fields a copy sets itself win', copies.merchantOwnTools);
    check('no magic item is left an empty copy', copies.emptyItems.length === 0, copies.emptyItems.slice(0, 5).join());
    check('copied races have their ability scores', copies.goblins.every(g => !/:null$/.test(g)), copies.goblins.join(' | ').slice(0, 300));

    console.log('\n-- Background variants');
    const families = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const out = {};
      location.hash = '#home'; await wait(150);
      document.getElementById('btn-new-char').click(); await wait(250);
      const d = Wizard.draft;
      Wizard.currentStep = Wizard.steps.indexOf('background'); Wizard.renderStep(); await wait(80);
      const options = [...document.querySelectorAll('#bg-list-wizard option')].map(o => o.value);
      out.listed = options.length;
      out.fullList = document.querySelectorAll('#bg-list option').length;
      out.criminalLabel = options.find(o => o.startsWith('Criminal — '));
      out.hasVariantEntries = options.filter(o => /^(Variant |Baldur's Gate )/.test(o)).length;
      out.spyFindable = options.filter(o => o.toLowerCase().includes('spy')).length;
      const input = document.getElementById('wiz-bg-search');
      const pick = v => { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); };
      const tabs = () => [...document.querySelectorAll('.wiz-variant-tab')];
      const tab = label => tabs().find(t => t.textContent.trim().startsWith(label));
      const summary = () => document.querySelector('.wiz-variant-summary')?.textContent;

      pick(out.criminalLabel); await wait(80);
      out.input = input.value;
      out.tabNames = tabs().map(t => t.textContent.trim());
      out.active = document.querySelector('.wiz-variant-tab.active')?.textContent.trim();
      out.bg = d.charBackground;
      out.parentCard = document.querySelector('#wiz-bg-preview').textContent.includes('Criminal Contact');

      await __pick('Personality', { traits: ['0', '3'] }); await __pick('Ideal', { ideals: ['1'] }); await __pick('Bond', { bonds: ['2'] }); await __pick('Flaw', { flaws: ['4'] });
      const gpBefore = d.gp;
      const equipBefore = d._bgEquipChoice;
      tab('Spy').click(); await wait(80);
      out.spy = { bg: d.charBackground, card: document.querySelector('#wiz-bg-preview').textContent.includes('Spy Contact'), summary: summary(), active: document.querySelector('.wiz-variant-tab.active')?.textContent.trim() };
      out.kept = { traits: d._bgCharacteristics.traits.length, ideal: d._bgCharacteristics.ideals.length, bond: d._bgCharacteristics.bonds[0], flaw: d._bgCharacteristics.flaws[0] };
      out.gpSame = d.gp === gpBefore && d._bgEquipChoice === equipBefore;

      tab("Baldur's Gate").click(); await wait(80);
      out.gate = summary();
      tab('Criminal').click(); await wait(80);
      out.back = { bg: d.charBackground, summary: summary() };

      pick('Acolyte'); await wait(80);
      out.switchedFamily = { traits: d._bgCharacteristics.traits.length };
      out.acolyteSkills = Object.keys(d).filter(k => k.startsWith('skillProf_') && d[k]).sort().join();
      tab('Luxonborn').click(); await wait(80);
      out.luxon = summary();

      pick('Soldier — Player\'s Handbook'); await wait(80);
      pick('Soldier'); await wait(80);
      out.soldierSkills = Object.keys(d).filter(k => k.startsWith('skillProf_') && d[k]).sort().join();

      pick('Variant Guild Artisan (Guild Merchant)'); await wait(80);
      out.typedVariant = { input: input.value, active: document.querySelector('.wiz-variant-tab.active')?.textContent.trim(), summary: summary() };

      pick('Far Traveler'); await wait(80);
      out.noVariants = { tabs: tabs().length, input: input.value };

      pick('Custom Background'); await wait(80);
      const source = document.getElementById('custom-bg-equip-source');
      const sourceTexts = [...source.options].map(o => o.textContent.trim());
      const startAt = sourceTexts.findIndex(t => t.startsWith('Criminal'));
      out.custom = sourceTexts.slice(startAt, startAt + 5);
      out.customNext = sourceTexts[startAt + 5];
      return out;
    })()`);
    check('variants leave the wizard list, but not the sheet list', families.hasVariantEntries === 0 && families.listed === families.fullList - 27 && families.listed === 74, JSON.stringify([families.listed, families.fullList, families.hasVariantEntries]));
    check('a family says it has variants', /4 variants: .*Spy/.test(families.criminalLabel || ''), families.criminalLabel);
    check('typing a variant still finds its family', families.spyFindable >= 1, String(families.spyFindable));
    check('choosing shows tabs with the original first', families.tabNames[0].startsWith('Criminal') && families.tabNames.length === 5 && families.active.startsWith('Criminal') && families.bg === 'Criminal' && families.parentCard, JSON.stringify(families.tabNames));
    const gladiator = await b.evaluate("describeBackgroundDifference(DndData.backgrounds.find(x => x.name === 'Variant Entertainer (Gladiator)'), DndData.backgrounds.find(x => x.name === 'Entertainer')).join(' | ')");
    const reworded = await b.evaluate("(() => ({ all: DndData.backgrounds.filter(x => getBackgroundInfo(x.name).summaryRows.some(r => /Equipment/.test(r.label))).map(x => x.name), parent: JSON.stringify(DndData.backgrounds.find(x => x.name === 'Entertainer').startingEquipment).includes('instrumentMusical'), merchantParent: JSON.stringify(DndData.backgrounds.find(x => x.name === 'Guild Artisan').startingEquipment).includes('mule') }))()");
    check('with the corrections, no card needs a separate equipment line', reworded.all.length === 0, reworded.all.join());
    check('corrections stay off the parents', reworded.parent && !reworded.merchantParent, JSON.stringify(reworded));
    check('the difference still shows in the summary', /Different starting equipment/.test(gladiator), gladiator);
    check('a reworded entry counts as a difference', /Changes By Popular Demand/.test(gladiator) && gladiator.split('By Popular Demand').length === 2, gladiator);
    check('the list label is tidied once chosen', /^Criminal — /.test(families.input) && !/variant/.test(families.input), families.input);
    check('a tab switches the whole background', families.spy.bg === 'Variant Criminal (Spy)' && families.spy.card && families.spy.active.startsWith('Spy'), JSON.stringify(families.spy));
    check('the tab says what is different', /Spy Contact replaces Criminal Contact/.test(families.spy.summary || ''), families.spy.summary);
    check('picks carry across tabs with the same lists', families.kept.traits === 2 && families.kept.ideal === 1 && families.kept.bond === 2 && families.kept.flaw === 4, JSON.stringify(families.kept));
    check('equipment choice and gold carry across too', families.gpSame === true);
    check("Baldur's Gate says what it adds", /Adds .*Baldur's Gate/.test(families.gate || ''), families.gate);
    check('the original tab comes back', families.back.bg === 'Criminal' && /original/i.test(families.back.summary || ''), JSON.stringify(families.back));
    check('picks reset for a family with other lists', families.switchedFamily.traits === 0, JSON.stringify(families.switchedFamily));
    check('a variant with no rule changes says so', /Same rules as Acolyte/.test(families.luxon || ''), families.luxon);
    check("the old background's skills don't stay behind", families.soldierSkills === 'skillProf_athletics,skillProf_intimidation', families.soldierSkills);
    check('a variant name typed directly opens its tab', families.typedVariant.active?.startsWith('Guild Merchant') && /Guild Artisan/.test(families.typedVariant.input) && /Tools: .*navigator.*\(Guild Artisan has any artisans tool\)/i.test(families.typedVariant.summary || ''), JSON.stringify(families.typedVariant));
    check('a background without variants has no tabs', families.noVariants.tabs === 0, JSON.stringify(families.noVariants));
    check('Custom Background groups its source list too', families.custom.length === 5 && families.custom[0].startsWith('Criminal') && families.custom.slice(1).every(t => t.startsWith('└')) && !families.customNext.startsWith('└'), JSON.stringify(families.custom));

    const variantSaved = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const d = Wizard.draft;
      const input = document.getElementById('wiz-bg-search');
      input.value = 'Criminal'; input.dispatchEvent(new Event('change', { bubbles: true })); await wait(80);
      [...document.querySelectorAll('.wiz-variant-tab')].find(t => t.textContent.trim().startsWith('Spy')).click(); await wait(80);
      const first = d.charBackground;
      Wizard.currentStep = Wizard.steps.indexOf('race'); Wizard.renderStep(); await wait(60);
      Wizard.currentStep = Wizard.steps.indexOf('background'); Wizard.renderStep(); await wait(80);
      return { first, active: document.querySelector('.wiz-variant-tab.active')?.textContent.trim(), bg: d.charBackground, input: document.getElementById('wiz-bg-search').value };
    })()`);
    check('going back to the step keeps the open tab', variantSaved.active?.startsWith('Spy') && variantSaved.bg === 'Variant Criminal (Spy)' && /^Criminal/.test(variantSaved.input), JSON.stringify(variantSaved));

    console.log('\n-- Background details and choices');
    const cards = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const d = Wizard.draft;
      const out = {};
      const input = document.getElementById('wiz-bg-search');
      const pick = v => { input.value = v; input.dispatchEvent(new Event('change', { bubbles: true })); };
      const card = () => document.querySelector('#wiz-bg-preview .wiz-preview-card').textContent.replace(/\s+/g, ' ');
      const times = (text, part) => text.split(part).length - 1;

      pick('Criminal'); await wait(70);
      const crim = card();
      out.crim = { skills: times(crim, 'Skill Proficiencies'), tools: times(crim, 'Tool Proficiencies'), equip: times(crim, 'Equipment:'), words: crim.includes('Deception, Stealth'), feature: crim.includes('Criminal Contact') };

      // No background may show a raw data key in its card, and each must have what it grants.
      out.raw = [];
      out.noRows = [];
      for (const bg of DndData.backgrounds) {
        const info = getBackgroundInfo(bg.name);
        const text = info.summaryRows.map(r => r.text).join(' ');
        if (/anyArtisansTool|anyStandard|\bchoose:|undefined|\[object/.test(text)) out.raw.push(bg.name);
        if (!info.summaryRows.length && bg.name !== 'Custom Background') out.noRows.push(bg.name);
        const c = getBackgroundChoices(info);
        c.tools.forEach(t => { if (!t.options.flatMap(o => o.names).length) out.raw.push(bg.name + ' empty tool'); });
      }

      pick('Cloistered Scholar'); await wait(70);
      await __open('Skill');
      out.scholar = { boxes: __opts('skills').map(x => x.value).join(), blocked: Wizard._validateStep(), history: !!d.skillProf_history };
      await __tap('skills', 'arcana');
      await __done();
      out.scholar.arcana = !!d.skillProf_arcana;
      out.scholar.chosen = d._bgSkillChoices.join();
      await __open('Skill');
      await __tap('skills', 'nature');
      out.scholar.onlyOne = __opts('skills').filter(x => x.on).length === 1;
      await __done();
      out.scholar.swapped = { arcana: !!d.skillProf_arcana, nature: !!d.skillProf_nature };

      pick('Soldier'); await wait(70);
      out.afterSwitch = { arcana: !!d.skillProf_arcana, nature: !!d.skillProf_nature, history: !!d.skillProf_history, boxes: __tile('Skill') ? 1 : 0 };

      pick('Folk Hero'); await wait(70);
      await __open('Tool');
      out.hero = { selects: document.querySelectorAll('.cp-section').length, options: __opts('slot0').length, blocked: Wizard._validateStep() };
      await __tap('slot0', "Smith's Tools");
      await __done();
      out.hero.chosen = d._bgToolChoices.join();

      pick('Urban Bounty Hunter'); await wait(70);
      await __open('Tool');
      out.hunter = { selects: document.querySelectorAll('.cp-section').length, groups: [...document.querySelectorAll('.cp-section[data-section="slot0"] .cp-group')].map(g => g.textContent).join(), thieves: !!__opt('slot0', "Thieves' Tools") };
      await __tap('slot0', 'Lute');
      await __done();
      out.hunter.instrument = d._bgInstrumentChoice;
      await __fillNeeds(/skill/i);
      d._bgToolChoices = ['Lute', 'Lute'];
      out.hunter.dupe = Wizard._validateStep();

      pick('Custom Background'); await wait(70);
      await __open('Skill');
      out.custom = { boxes: __opts('skills').length, limit: 0 };
      await __tap('skills', __opts('skills')[0].value); await __tap('skills', __opts('skills')[1].value);
      out.custom.closed = __opts('skills').filter(x => x.closed).length;
      await __done();
      return out;
    })()`);
    check('skills and tools appear once on the card', cards.crim.skills === 1 && cards.crim.tools === 1 && cards.crim.words && cards.crim.feature, JSON.stringify(cards.crim));
    check('equipment only shows in its picker', cards.crim.equip === 0, JSON.stringify(cards.crim));
    check('no card shows raw data, and every background lists what it grants', cards.raw.length === 0 && cards.noRows.length === 0, JSON.stringify([cards.raw.slice(0, 6), cards.noRows.slice(0, 6)]));
    check('Cloistered Scholar chooses a skill, on top of History', cards.scholar.boxes === 'arcana,nature,religion' && cards.scholar.history && /skill proficiency/.test(cards.scholar.blocked || ''), JSON.stringify(cards.scholar));
    check('the choice is limited and grants the skill', cards.scholar.onlyOne && cards.scholar.arcana && cards.scholar.swapped.nature && !cards.scholar.swapped.arcana, JSON.stringify(cards.scholar));
    check('chosen skills leave with the background', !cards.afterSwitch.nature && !cards.afterSwitch.history && cards.afterSwitch.boxes === 0, JSON.stringify(cards.afterSwitch));
    check("Folk Hero chooses an artisan's tool", cards.hero.selects === 1 && cards.hero.options === 17 && /tool proficiency/.test(cards.hero.blocked || '') && cards.hero.chosen === "Smith's Tools", JSON.stringify(cards.hero));
    check('Urban Bounty Hunter chooses 2, from mixed lists', cards.hunter.selects === 2 && /Gaming Sets/.test(cards.hunter.groups) && /Musical/.test(cards.hunter.groups) && cards.hunter.thieves, JSON.stringify(cards.hunter));
    check('the same tool twice is refused', /Lute twice/.test(cards.hunter.dupe || ''), String(cards.hunter.dupe));
    check('a chosen instrument fills equipment that asks for one', cards.hunter.instrument === 'Lute');
    check('Custom Background chooses any 2 skills', cards.custom.boxes === 18 && cards.custom.closed === 16, JSON.stringify(cards.custom));

    const toolPicks = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const d = Wizard.draft;
      const out = {};
      const input = document.getElementById('wiz-bg-search');
      const pick = v => { input.value = v; input.dispatchEvent(new Event('change', { bubbles: true })); };
      const tab = label => [...document.querySelectorAll('.wiz-variant-tab')].find(t => t.textContent.trim().startsWith(label));
      const setSel = (sel, v) => { sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })); };
      const opt = (sel, v) => [...sel.options].find(o => o.value === v);

      // Guild Merchant taking navigator's tools still has to say which artisan's tools it carries.
      pick('Guild Artisan'); await wait(70);
      tab('Guild Merchant').click(); await wait(70);
      await __pick('Tool', { slot0: ["Navigator's Tools"] });
      document.querySelectorAll('#bg-equip-choices input')[0].click(); await wait(30);
      const gearSel = document.getElementById('wiz-bg-gear-tool-pick');
      out.gear = { shown: !!gearSel, options: gearSel?.options.length, blocked: Wizard._validateStep() };
      setSel(gearSel, "Smith's Tools"); await wait(30);
      out.gear.text = document.getElementById('wiz-bg-equip').textContent.includes('Any artisan');
      out.gear.after = /artisan/i.test(Wizard._validateStep() || '');
      document.querySelectorAll('#bg-equip-choices input')[1].click(); await wait(30);
      out.gear.closedForMule = !document.getElementById('wiz-bg-gear-tool-pick');
      await __pick('Tool', { slot0: ["Brewer's Supplies"] });
      document.querySelectorAll('#bg-equip-choices input')[0].click(); await wait(30);
      out.gear.closedWhenDecided = !document.getElementById('wiz-bg-gear-tool-pick');

      // Two slots: what one holds closes in the other, and reopens when changed.
      pick('Urban Bounty Hunter'); await wait(70);
      await __open('Tool');
      await __tap('slot0', 'Lute');
      out.slots = { closed: __opt('slot1', 'Lute').closed, label: __opt('slot1', 'Lute').text, own: __opt('slot0', 'Lute').closed };
      await __tap('slot0', 'Flute');
      out.slots.reopened = !__opt('slot1', 'Lute').closed && __opt('slot1', 'Lute').text === 'Lute';
      await __cancel();
      return out;
    })()`);
    check("gear with artisan's tools asks which, when nothing else decides", toolPicks.gear.shown && toolPicks.gear.options === 18 && /artisan/i.test(toolPicks.gear.blocked || ''), JSON.stringify(toolPicks.gear));
    check('that pick fills the equipment text and clears the block', !toolPicks.gear.text && !toolPicks.gear.after, JSON.stringify(toolPicks.gear));
    check('it closes for the mule and cart, and when a proficiency decides', toolPicks.gear.closedForMule && toolPicks.gear.closedWhenDecided, JSON.stringify(toolPicks.gear));
    check('a tool held in one slot closes in the other, and says why', toolPicks.slots.closed && /already picked/.test(toolPicks.slots.label) && !toolPicks.slots.own, JSON.stringify(toolPicks.slots));
    check('changing it opens the tool again', toolPicks.slots.reopened, JSON.stringify(toolPicks.slots));

    const acrossSteps = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const out = {};
      const setSel = (sel, v) => { sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })); };
      const opt = (sel, v) => [...sel.options].find(o => o.value === v);
      location.hash = '#home'; await wait(150);
      document.getElementById('btn-new-char').click(); await wait(250);
      const d = Wizard.draft;
      // Dwarf picks a tool in the race step.
      const race = document.getElementById('wiz-race-search'); race.value = 'Dwarf'; race.dispatchEvent(new Event('change', { bubbles: true })); await wait(70);
      out.beforeLineage = __tile('Tool') ? 1 : 0;
      document.querySelector('.wiz-lineage-row[data-lineage="Hill"]').click(); await wait(50);
      await __open('Tool');
      out.dwarf = { options: __opts('slot0').map(o => o.value).join(), blocked: Wizard._validateStep() };
      await __tap('slot0', "Smith's Tools");
      await __done();
      // Background: Folk Hero's list closes it, and the class step does too.
      Wizard.currentStep = Wizard.steps.indexOf('background'); Wizard.renderStep(); await wait(70);
      const bg = document.getElementById('wiz-bg-search'); bg.value = 'Folk Hero'; bg.dispatchEvent(new Event('change', { bubbles: true })); await wait(70);
      await __open('Tool');
      out.bgClosed = __opt('slot0', "Smith's Tools").closed;
      await __tap('slot0', "Mason's Tools");
      await __done();
      Wizard.currentStep = Wizard.steps.indexOf('class'); Wizard.renderStep(); await wait(70);
      const cls = document.getElementById('wiz-class-search'); cls.value = 'Monk'; cls.dispatchEvent(new Event('change', { bubbles: true })); await wait(70);
      await __open('Tool');
      out.classClosed = { smith: __opt('tool0', "Smith's Tools").closed, mason: __opt('tool0', "Mason's Tools").closed, brewer: __opt('tool0', "Brewer's Supplies").closed };
      await __cancel();
      // A pick made twice through going back is refused.
      d._classToolChoices = ["Mason's Tools"];
      out.twice = Wizard._validateStep();
      d._classToolChoices = [];

      // Unavoidable overlap: Criminal and Rogue both give Thieves' Tools.
      Wizard.currentStep = Wizard.steps.indexOf('background'); Wizard.renderStep(); await wait(70);
      const bg2 = document.getElementById('wiz-bg-search'); bg2.value = 'Criminal'; bg2.dispatchEvent(new Event('change', { bubbles: true })); await wait(70);
      Wizard.currentStep = Wizard.steps.indexOf('class'); Wizard.renderStep(); await wait(70);
      const cls2 = document.getElementById('wiz-class-search'); cls2.value = 'Rogue'; cls2.dispatchEvent(new Event('change', { bubbles: true })); await wait(70);
      await __open('Tool');
      const swapSection = document.querySelector('.cp-section[data-section^="swap:"]');
      const swapKey = swapSection?.dataset.section;
      out.overlap = { shown: !!swapSection, tool: swapKey?.slice(5), note: swapSection?.querySelector('.cp-note')?.textContent, thievesClosed: swapKey && __opt(swapKey, "Thieves' Tools").closed, blocked: Wizard._validateStep() };
      await __tap(swapKey, 'Disguise Kit');
      await __done();
      out.replacement = d._toolReplacements;
      return out;
    })()`);
    check('a Dwarf chooses its tool in the race step, after its lineage', acrossSteps.beforeLineage === 0 && /Smith's Tools.*Brewer's Supplies.*Mason's Tools/.test(acrossSteps.dwarf.options) && /tool proficiency/.test(acrossSteps.dwarf.blocked || ''), JSON.stringify(acrossSteps.dwarf));
    check('a racial tool closes in the background step', acrossSteps.bgClosed === true);
    check('earlier tools close in the class step', acrossSteps.classClosed?.smith === true && acrossSteps.classClosed?.mason === true && acrossSteps.classClosed?.brewer === false, JSON.stringify(acrossSteps.classClosed));
    check('a tool picked twice is refused', /Mason's Tools twice/.test(acrossSteps.twice || ''), String(acrossSteps.twice));
    check("an unavoidable overlap offers another tool", acrossSteps.overlap.shown && /Thieves' Tools/i.test(acrossSteps.overlap.tool) && /background and your class/.test(acrossSteps.overlap.note || '') && acrossSteps.overlap.thievesClosed, JSON.stringify(acrossSteps.overlap));
    check('taking it is optional', !/tool/i.test(acrossSteps.overlap.blocked || ''), String(acrossSteps.overlap.blocked));
    const replacedTools = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const d = Wizard.draft;
      Object.assign(d, { charRace: 'Human', charSubrace: 'Standard', _raceInfo: getRaceInfo('Human'), _raceToolChoices: [], str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 });
      Wizard.finish(); await wait(1000);
      return CharStore.lv('toolProficiencies', []);
    })()`);
    check('a replacement tool reaches the sheet, and the repeated tool stays once', replacedTools.includes('Disguise Kit') && replacedTools.filter(t => /thieves/i.test(t)).length === 1, JSON.stringify(replacedTools));
    await dismissPrompts(b);
    await b.evaluate(`location.hash = '#home'`);
    await sleep(200);
    await b.evaluate(`document.getElementById('btn-new-char').click()`);
    await sleep(300);
    await b.evaluate("Wizard.currentStep = Wizard.steps.indexOf('background'); Wizard.renderStep();");
    await sleep(100);

    const equipmentPicks = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const d = Wizard.draft;
      const out = {};
      const input = document.getElementById('wiz-bg-search');
      const pick = v => { input.value = v; input.dispatchEvent(new Event('change', { bubbles: true })); };
      const options = () => [...document.querySelectorAll('#bg-equip-choices label')].map(l => l.textContent.replace(/\s+/g, ' ').trim());
      const tab = label => [...document.querySelectorAll('.wiz-variant-tab')].find(t => t.textContent.trim().startsWith(label));

      d.gp = 0;
      pick('Entertainer'); await wait(70);
      out.entertainerGp = d.gp;
      tab('Gladiator').click(); await wait(70);
      out.gladiator = options();
      out.blocked = Wizard._validateStep();
      document.querySelectorAll('#bg-equip-choices input')[1].click(); await wait(20);
      out.gladiatorGp = d.gp;
      out.choice = d._bgEquipChoice;
      tab('Entertainer').click(); await wait(70);
      out.backGp = d.gp;
      out.backChoice = d._bgEquipChoice;

      pick('Guild Artisan'); await wait(70);
      tab('Guild Merchant').click(); await wait(70);
      out.merchant = options();
      pick('Folk Hero'); await wait(70);
      await __pick('Tool', { slot0: ["Smith's Tools"] });
      out.heroEquip = document.getElementById('wiz-bg-equip').textContent.replace(/\s+/g, ' ');
      return out;
    })()`);
    check('Gladiator chooses a trident or a net', equipmentPicks.gladiator.length === 2 && /Trident/i.test(equipmentPicks.gladiator[0]) && /Net/i.test(equipmentPicks.gladiator[1]) && equipmentPicks.gladiator.every(o => /Costume clothes/i.test(o) && !/instrument/i.test(o)), JSON.stringify(equipmentPicks.gladiator));
    check('Guild Merchant chooses tools or a mule and cart', equipmentPicks.merchant.length === 2 && /artisan/i.test(equipmentPicks.merchant[0]) && /Mule.*Cart/i.test(equipmentPicks.merchant[1]), JSON.stringify(equipmentPicks.merchant));
    check('the wizard asks for that choice', /equipment/i.test(equipmentPicks.blocked || ''), String(equipmentPicks.blocked));
    check('switching tabs keeps the gold right', equipmentPicks.entertainerGp === 15 && equipmentPicks.gladiatorGp === 15 && equipmentPicks.backGp === 15, JSON.stringify(equipmentPicks));
    check("a chosen tool shows in the background's equipment", /Smith's Tools/.test(equipmentPicks.heroEquip) && !/any artisan/i.test(equipmentPicks.heroEquip), equipmentPicks.heroEquip.slice(0, 200));

    const gold = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const d = Wizard.draft;
      const out = { gp: {} };
      const input = document.getElementById('wiz-bg-search');
      const pick = v => { input.value = v; input.dispatchEvent(new Event('change', { bubbles: true })); };
      const options = () => [...document.querySelectorAll('#bg-equip-choices label')].map(l => l.textContent.replace(/\s+/g, ' ').trim());
      d.gp = 0;
      for (const name of ['Soldier', 'Noble', 'Sailor', 'Guild Artisan', 'Urchin']) {
        d.gp = 0; d._bgEquipChoice = null; d._bgEquipGoldApplied = false; d._bgInfo = null; d.charBackground = null;
        pick(name); await wait(70);
        const boxes = document.querySelectorAll('#bg-equip-choices input');
        if (boxes.length) { boxes[0].click(); await wait(20); }
        out.gp[name] = d.gp;
      }
      pick('Acolyte'); await wait(70);
      out.acolyte = options();
      pick('Charlatan'); await wait(70);
      out.charlatan = options().length;
      pick('Athlete'); await wait(70);
      out.athlete = options().length;
      out.singleRow = DndData.backgrounds.filter(x => x.startingEquipment && x.startingEquipment.length !== 1).map(x => x.name);
      out.lost = DndData.backgrounds.filter(x => x.startingEquipment && Object.values(x.startingEquipment[0]).some(list => !list.length)).map(x => x.name);
      return out;
    })()`);
    check('backgrounds give the gold in their pouches', gold.gp.Soldier === 10 && gold.gp.Noble === 25 && gold.gp.Sailor === 10 && gold.gp['Guild Artisan'] === 15 && gold.gp.Urchin === 10, JSON.stringify(gold.gp));
    check('the gold shows in the equipment text', gold.acolyte.every(o => /15 GP/.test(o)), JSON.stringify(gold.acolyte));
    check('a later equipment row is offered', gold.acolyte.length === 2 && /prayer book/i.test(gold.acolyte[0]) && /prayer wheel/i.test(gold.acolyte[1]) && gold.acolyte.every(o => /vestments/i.test(o)), JSON.stringify(gold.acolyte));
    check('larger choices are all there', gold.charlatan === 4 && gold.athlete === 4, JSON.stringify([gold.charlatan, gold.athlete]));
    check('every background has one row of complete packages', gold.singleRow.length === 0 && gold.lost.length === 0, JSON.stringify([gold.singleRow, gold.lost]));

    const raceSkills = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const out = {};
      location.hash = '#home'; await wait(150);
      document.getElementById('btn-new-char').click(); await wait(250);
      const d = Wizard.draft;
      const race = document.getElementById('wiz-race-search');
      const pickRace = async (name, lineage) => {
        race.value = name; race.dispatchEvent(new Event('change', { bubbles: true })); await wait(60);
        if (lineage) { document.querySelector('.wiz-lineage-row[data-lineage="' + lineage + '"]').click(); await wait(40); }
      };
      const boxes = async () => {
        if (!__tile('Skill')?.matches('[data-pick="raceSkills"]')) return 0;
        await __open('Skill');
        const n = __opts('raceSkills').length;
        await __cancel();
        return n;
      };

      await pickRace('Half-Elf', 'Standard');
      out.halfElf = { boxes: await boxes(), choice: Wizard._raceSkillChoice() };
      await pickRace('Human', 'Variant');
      out.variant = { boxes: await boxes(), feat: Wizard._raceGivesFeat() };
      d._raceAbilityPicks = ['str', 'dex'];
      out.variant.needsSkill = Wizard._validateStep();
      await pickRace('Human', 'Standard');
      out.standard = { boxes: await boxes(), feat: Wizard._raceGivesFeat() };
      await pickRace('Human', 'Keldon');
      out.keldon = [...Wizard._raceSkillKeys()].join();
      await pickRace('Warforged');
      out.warforged = document.querySelectorAll('.wiz-lineage-row').length ? 'lineage' : await boxes();
      await pickRace('Elf', 'High');
      out.elf = [...Wizard._raceSkillKeys()].join();
      return out;
    })()`);
    check('Half-Elf chooses its 2 skills', raceSkills.halfElf.boxes === 18 && raceSkills.halfElf.choice?.count === 2, JSON.stringify(raceSkills.halfElf));
    check('Variant Human chooses a skill and a feat', raceSkills.variant.boxes === 18 && raceSkills.variant.feat && /skill/.test(raceSkills.variant.needsSkill || ''), JSON.stringify(raceSkills.variant));
    check('Standard Human has neither', raceSkills.standard.boxes === 0 && !raceSkills.standard.feat, JSON.stringify(raceSkills.standard));
    check("a lineage's own skills count", /athletics/i.test(raceSkills.keldon), raceSkills.keldon);
    check('fixed race skills still count', /perception/.test(raceSkills.elf), raceSkills.elf);

    const skillOverlap = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const out = {};
      const d = Wizard.draft;
      const setSel = (sel, v) => { sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })); };
      const opt = (sel, v) => [...sel.options].find(o => o.value === v);
      // An Elf gets Perception; Far Traveler gives Insight and Perception.
      Wizard.currentStep = Wizard.steps.indexOf('background'); Wizard.renderStep(); await wait(70);
      const pickBg = async name => { const bg = document.getElementById('wiz-bg-search'); bg.value = name; bg.dispatchEvent(new Event('change', { bubbles: true })); await wait(70); };
      await pickBg('Far Traveler');
      await __open('Skill');
      const swapKey = 'swap:perception';
      out.far = { shown: __opts(swapKey).length > 0, skill: 'perception', note: document.querySelector('.cp-section[data-section="swap:perception"] .cp-note')?.textContent, insightClosed: __opt(swapKey, 'insight').closed, perceptionClosed: __opt(swapKey, 'perception').closed, stealthOpen: !__opt(swapKey, 'stealth').closed, blocked: /skill/i.test(Wizard._validateStep() || ''), perception: !!d.skillProf_perception };
      await __tap(swapKey, 'stealth');
      await __done();
      out.far.after = { stealth: !!d.skillProf_stealth, perception: !!d.skillProf_perception, insight: !!d.skillProf_insight, keys: d._bgSkillKeys.join() };
      Wizard.currentStep = Wizard.steps.indexOf('class'); Wizard.renderStep(); await wait(70);
      const cls = document.getElementById('wiz-class-search'); cls.value = 'Rogue'; cls.dispatchEvent(new Event('change', { bubbles: true })); await wait(70);
      const locks = async names => {
        await __open('Skill');
        const out2 = Object.fromEntries(names.map(sk => { const o = __opt('skills', sk); return [sk, o ? { disabled: o.closed, title: o.text } : null]; }));
        await __cancel();
        return out2;
      };
      out.classLocks = await locks(['stealth', 'perception', 'insight', 'acrobatics']);
      Wizard.currentStep = Wizard.steps.indexOf('background'); Wizard.renderStep(); await wait(70);
      await pickBg('Soldier');
      out.gone = { stealth: !!d.skillProf_stealth, panel: !!__tile('Skill'), perception: !!d.skillProf_perception, replacements: JSON.stringify(d._skillReplacements) };
      // A background's chosen skill closes what the race has, and counts in the class step.
      await pickBg('Knight of the Order');
      await __pick('Skill', { skills: ['arcana'] });
      Wizard.currentStep = Wizard.steps.indexOf('class'); Wizard.renderStep(); await wait(70);
      const cls2 = document.getElementById('wiz-class-search'); cls2.value = 'Wizard'; cls2.dispatchEvent(new Event('change', { bubbles: true })); await wait(70);
      out.chosenLock = (await locks(['arcana'])).arcana;
      return out;
    })()`);
    check('a skill from race and background offers another', skillOverlap.far.shown && skillOverlap.far.skill === 'perception' && /race and your background/.test(skillOverlap.far.note || ''), JSON.stringify(skillOverlap.far));
    check('skills already held are closed in that list', skillOverlap.far.insightClosed && skillOverlap.far.perceptionClosed && skillOverlap.far.stealthOpen, JSON.stringify(skillOverlap.far));
    check('taking another skill is optional', !skillOverlap.far.blocked, JSON.stringify(skillOverlap.far));
    check('the replacement is granted, and the repeated skill stays', skillOverlap.far.after.stealth && skillOverlap.far.after.perception && skillOverlap.far.after.insight, JSON.stringify(skillOverlap.far.after));
    check('the class step locks background and race skills, and not others', skillOverlap.classLocks.stealth?.disabled && skillOverlap.classLocks.perception?.disabled && skillOverlap.classLocks.insight?.disabled && skillOverlap.classLocks.acrobatics?.disabled === false, JSON.stringify(skillOverlap.classLocks));
    check('changing background drops the replacement, and keeps racial skills', !skillOverlap.gone.stealth && !skillOverlap.gone.panel && skillOverlap.gone.perception, JSON.stringify(skillOverlap.gone));
    check('a skill chosen for a background locks in the class step', skillOverlap.chosenLock?.disabled === true, JSON.stringify(skillOverlap.chosenLock));

    const variantMade = await callWizard(b, { race: 'Human', lineage: 'Variant', bg: 'Hermit', cls: 'Fighter', abilityPicks: ['str', 'dex'], raceSkills: ['stealth'] });
    const variantSheet = await b.evaluate("({ stealth: CharStore.lv('skillProf_stealth'), feats: CharStore.lv('feats', []) })");
    check('Variant Human reaches the sheet with its skill and feat', variantSheet.stealth === true && JSON.stringify(variantSheet.feats).includes('Alert'), JSON.stringify([variantSheet, variantMade.blocked]));
    await dismissPrompts(b);
    const halfElfMade = await callWizard(b, { race: 'Half-Elf', lineage: 'Standard', bg: 'Hermit', cls: 'Fighter', abilityPicks: ['str', 'dex'], raceSkills: ['stealth', 'arcana'] });
    const halfElfSheet = await b.evaluate("[CharStore.lv('skillProf_stealth'), CharStore.lv('skillProf_arcana')]");
    check('Half-Elf reaches the sheet with its 2 skills', halfElfSheet[0] === true && halfElfSheet[1] === true, JSON.stringify([halfElfSheet, halfElfMade.blocked]));
    await dismissPrompts(b);
    const seasonAsked = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      location.hash = '#home'; await wait(150);
      document.getElementById('btn-new-char').click(); await wait(250);
      const i = document.getElementById('wiz-race-search'); i.value = 'Eladrin'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); await wait(120);
      const tile = () => [...document.querySelectorAll('#wizard-body .is-pick')].find(t => t.querySelector('.db-label')?.textContent === 'Season');
      const html = () => document.getElementById('wiz-race-preview').innerHTML;
      const seasons = s => ['Autumn', 'Winter', 'Spring', 'Summer'].filter(x => s.includes(x)).join();
      const before = [Wizard.draft.charRace, tile()?.querySelector('.db-value')?.textContent, Wizard._validateStep(), seasons(html())].join(' | ');
      await window.__open('Season'); await window.__tap('season', 'Spring'); await window.__done(); await wait(100);
      return { before, after: [tile()?.querySelector('.db-value')?.textContent, Wizard._validateStep() === 'Please choose your season.', seasons(html())].join(' | ') };
    })()`);
    check('the wizard asks an eladrin for a season before the race step goes on', seasonAsked.before === 'Eladrin | Nothing chosen yet | Please choose your season. | Autumn,Winter,Spring,Summer', seasonAsked.before);
    check('chosen, the step goes on, and Fey Step shows only that season', seasonAsked.after === 'Spring | false | Spring', seasonAsked.after);
    const eladrinMade = await callWizard(b, { race: 'Eladrin', bg: 'Hermit', cls: 'Bard', abilityPicks: ['dex', 'cha'], season: 'Autumn' });
    const eladrinSheet = await b.evaluate(`CharStore.lv('eladrinSeason') + ' | ' + document.getElementById('race-season-pick')?.textContent`);
    check('an eladrin made through the wizard keeps its season', eladrinSheet === 'Autumn | SeasonAutumn', `${eladrinSheet} ${JSON.stringify(eladrinMade.blocked)}`);
    await dismissPrompts(b);

    const mixed = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const out = {};
      location.hash = '#home'; await wait(150);
      document.getElementById('btn-new-char').click(); await wait(250);
      const race = document.getElementById('wiz-race-search');
      const pickRace = async (name, lineage) => {
        race.value = name; race.dispatchEvent(new Event('change', { bubbles: true })); await wait(60);
        if (lineage) { document.querySelector('.wiz-lineage-row[data-lineage="' + lineage + '"]').click(); await wait(40); }
      };
      const slots = async () => {
        if (!__tile('Skill or Tool')) return 0;
        await __open('Skill or Tool');
        const n = Number(document.querySelector('.cp-count').textContent.split('/')[1]);
        await __cancel();
        return n;
      };
      await pickRace('Gith', 'Githyanki');
      out.githyanki = { selects: await slots(), blocked: Wizard._validateStep() };
      await __pick('Skill or Tool', { raceMixed: ['tool:Disguise Kit'] });
      out.githyanki.after = Wizard._validateStep();
      out.githyanki.tool = Wizard._heldToolNames().has('disguise kit');
      await pickRace('Human (Innistrad)', 'Nephalia');
      out.nephalia = { selects: await slots(), cleared: Wizard._heldToolNames().has('disguise kit') };
      await __pick('Skill or Tool', { raceMixed: ['skill:stealth'] });
      await __open('Skill or Tool');
      out.nephalia.closed = __opt('raceMixed', 'skill:stealth').on;
      out.nephalia.groups = [...document.querySelectorAll('.cp-group')].map(g => g.textContent).join();
      await __cancel();
      out.nephalia.counted = Wizard._raceSkillKeys().has('stealth');
      await pickRace('Elf (Zendikar)', 'Tajuru Nation');
      out.tajuru = await slots();
      await pickRace('Dwarf', 'Hill');
      out.dwarf = await slots();
      return out;
    })()`);
    check('Githyanki chooses a skill or tool, and must', mixed.githyanki.selects === 1 && /skill or tool/.test(mixed.githyanki.blocked || '') && !/skill or tool/.test(mixed.githyanki.after || '') && mixed.githyanki.tool, JSON.stringify(mixed.githyanki));
    check('Nephalia gets 4 picks, and a lineage change clears the old ones', mixed.nephalia.selects === 4 && !mixed.nephalia.cleared, JSON.stringify(mixed.nephalia));
    check('a skill or tool pick stays chosen and counts, from a list of both', mixed.nephalia.closed && /Skills/.test(mixed.nephalia.groups) && /Artisan/.test(mixed.nephalia.groups) && mixed.nephalia.counted, JSON.stringify(mixed.nephalia));
    check('Tajuru Nation gets 2 picks, other lineages none', mixed.tajuru === 2 && mixed.dwarf === 0, JSON.stringify([mixed.tajuru, mixed.dwarf]));
    const tajuruMade = await callWizard(b, { race: 'Elf (Zendikar)', lineage: 'Tajuru Nation', bg: 'Hermit', cls: 'Fighter', abilityPicks: ['str', 'dex'], raceMixed: ['skill:stealth', 'tool:Disguise Kit'] });
    const tajuruSheet = await b.evaluate("({ stealth: CharStore.lv('skillProf_stealth'), tools: CharStore.lv('toolProficiencies', []) })");
    check('a mixed skill and tool reach the sheet', tajuruSheet.stealth === true && tajuruSheet.tools.includes('Disguise Kit'), JSON.stringify([tajuruSheet, tajuruMade.blocked]));
    await dismissPrompts(b);

    const dwarf = await callWizard(b, { race: 'Dwarf', lineage: 'Hill', bg: 'Criminal', cls: 'Rogue' });
    const dwarfTools = await b.evaluate("CharStore.lv('toolProficiencies', [])");
    check('a racial tool and an overlap reach the sheet once each', dwarfTools.includes("Smith's Tools") && dwarfTools.filter(t => /thieves/i.test(t)).length === 1, JSON.stringify([dwarfTools, dwarf.blocked]));
    await dismissPrompts(b);
    await b.evaluate(`location.hash = '#home'`);
    await sleep(200);
    await b.evaluate(`document.getElementById('btn-new-char').click()`);
    await sleep(300);
    await b.evaluate("Wizard.currentStep = Wizard.steps.indexOf('background'); Wizard.renderStep();");
    await sleep(100);
    const paid = await callWizard(b, { race: 'Human', lineage: 'Standard', bg: 'Acolyte', cls: 'Fighter' });
    const purse = await b.evaluate("({ gp: parseInt(CharStore.lv('gp', 0)) || 0, coin: (CharStore.lv('inventory', []).find(i => i.isCoin && i.coinKey === 'gp')?.qty) || 0, book: CharStore.lv('inventory', []).some(i => /book/i.test(i.name)), wheel: CharStore.lv('inventory', []).some(i => /prayer wheel/i.test(i.name)) })");
    check('that gold reaches the sheet, unspent', purse.gp + purse.coin === 15, JSON.stringify([purse, paid.blocked]));
    check('and so does the chosen gear', purse.book && !purse.wheel, JSON.stringify(purse));
    await dismissPrompts(b);
    const bought = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      location.hash = '#home'; await wait(150);
      document.getElementById('btn-new-char').click(); await wait(250);
      const d = Wizard.draft;
      Object.assign(d, { charRace: 'Human', charSubrace: 'Standard', _raceInfo: getRaceInfo('Human'), str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8, charClass: 'Fighter', _classInfo: getClassInfo('Fighter') });
      Wizard.currentStep = Wizard.steps.indexOf('background'); Wizard.renderStep(); await wait(70);
      const input = document.getElementById('wiz-bg-search'); input.value = 'Noble'; input.dispatchEvent(new Event('change', { bubbles: true })); await wait(70);
      d._bgGamingSetChoice = 'Dice Set';
      Wizard.currentStep = Wizard.steps.indexOf('equipment'); Wizard.renderStep(); await wait(70);
      const search = document.getElementById('wiz-item-search'); search.value = 'Dagger'; search.dispatchEvent(new Event('input', { bubbles: true })); await wait(40);
      const hit = [...document.querySelectorAll('#wiz-item-results .ac-item')].find(e => /^Dagger/.test(e.textContent.trim()));
      hit.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); await wait(40);
      Wizard.finish(); await wait(1000);
      const inv = CharStore.lv('inventory', []);
      return { gp: parseInt(CharStore.lv('gp', 0)) || 0, coin: inv.find(i => i.isCoin && i.coinKey === 'gp')?.qty || 0, dagger: inv.some(i => i.name === 'Dagger') };
    })()`);
    check('only bought items cost gold (25 gp less a 2 gp dagger)', bought.dagger && bought.gp + bought.coin === 23, JSON.stringify(bought));
    await dismissPrompts(b);
    await b.evaluate(`location.hash = '#home'`);
    await sleep(200);
    await b.evaluate(`document.getElementById('btn-new-char').click()`);
    await sleep(300);
    await b.evaluate("Wizard.currentStep = Wizard.steps.indexOf('background'); Wizard.renderStep();");
    await sleep(100);

    const granted = await callWizard(b, { race: 'Human', lineage: 'Standard', bg: 'Folk Hero', cls: 'Fighter' });
    const heroInventory = await b.evaluate("CharStore.lv('inventory', []).map(i => i.name)");
    check('the chosen tool is what you carry', heroInventory.includes("Alchemist's Supplies") && !heroInventory.some(n => /^any artisan/i.test(n)), heroInventory.join(', ').slice(0, 260));
    const toolsOnSheet = await b.evaluate("CharStore.lv('toolProficiencies', [])");
    check('a chosen tool reaches the sheet', toolsOnSheet.length > 0 && toolsOnSheet.includes("Alchemist's Supplies"), JSON.stringify([toolsOnSheet, granted.blocked]));
    await dismissPrompts(b);
    const grantedSkill = await callWizard(b, { race: 'Human', lineage: 'Standard', bg: 'Cloistered Scholar', cls: 'Fighter' });
    const skillOnSheet = await b.evaluate("[CharStore.lv('skillProf_history'), CharStore.lv('skillProf_arcana')]");
    check('a chosen skill reaches the sheet', skillOnSheet[0] === true && skillOnSheet[1] === true, JSON.stringify([skillOnSheet, grantedSkill.blocked]));
    await dismissPrompts(b);
    const gladiatorMade = await callWizard(b, { race: 'Human', lineage: 'Standard', bg: 'Entertainer', cls: 'Fighter' });
    await dismissPrompts(b);
    const bardGoods = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      location.hash = '#home'; await wait(150);
      document.getElementById('btn-new-char').click(); await wait(250);
      const d = Wizard.draft;
      Object.assign(d, { charRace: 'Human', charSubrace: 'Standard', _raceInfo: getRaceInfo('Human'), str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 });
      Wizard.currentStep = Wizard.steps.indexOf('background'); Wizard.renderStep(); await wait(80);
      const input = document.getElementById('wiz-bg-search'); input.value = 'Entertainer'; input.dispatchEvent(new Event('change', { bubbles: true })); await wait(70);
      [...document.querySelectorAll('.wiz-variant-tab')].find(t => t.textContent.trim().startsWith('Gladiator')).click(); await wait(70);
      document.querySelectorAll('#bg-equip-choices input')[0].click();
      d._bgInstrumentChoice = 'Lute';
      d.charClass = 'Fighter'; d._classInfo = getClassInfo('Fighter');
      Wizard.finish(); await wait(1000);
      return { inv: CharStore.lv('inventory', []).map(i => i.name), bg: CharStore.lv('charBackground') };
    })()`);
    check('a Gladiator carries a trident and no instrument', bardGoods.inv.some(n => /^Trident$/.test(n)) && !bardGoods.inv.includes('Lute'), JSON.stringify(bardGoods).slice(0, 300));
    await dismissPrompts(b);
    await b.evaluate(`location.hash = '#home'`);
    await sleep(200);
    await b.evaluate(`document.getElementById('btn-new-char').click()`);
    await sleep(300);
    await b.evaluate("Wizard.currentStep = Wizard.steps.indexOf('background'); Wizard.renderStep();");
    await sleep(100);

    console.log('\n-- Personality traits, ideal, bond and flaw');
    const traits = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const out = {};
      location.hash = '#home'; await wait(150);
      document.getElementById('btn-new-char').click(); await wait(250);
      const d = Wizard.draft;
      Wizard.currentStep = Wizard.steps.indexOf('background'); Wizard.renderStep(); await wait(80);
      const pick = name => { const i = document.getElementById('wiz-bg-search'); i.value = name; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); };
      const note = () => [...document.querySelectorAll('#wiz-bg-characteristics .wiz-char-note')].map(n => n.textContent).join(' ');
      pick('Acolyte'); await wait(80);
      out.warnEmpty = Wizard._warnStep();
      await __open('Personality');
      await __tap('traits', '0'); await __tap('traits', '1');
      out.afterTwo = __opts('traits').filter(x => x.on).length;
      out.thirdClosed = __opt('traits', '2').closed;
      out.count = document.querySelector('.cp-count').textContent;
      await __tap('traits', '0');
      out.reopened = !__opt('traits', '2').closed;
      await __tap('traits', '0');
      await __done();
      await __open('Ideal');
      await __tap('ideals', '0'); await __tap('ideals', '1');
      out.ideals = __opts('ideals').filter(x => x.on).length;
      out.idealKept = __opt('ideals', '1').on;
      await __done();
      await __pick('Bond', { bonds: ['0'] }); await __pick('Flaw', { flaws: ['2'] });
      out.warnDone = Wizard._warnStep();
      out.state = { traits: d._bgCharacteristics.traits.length, ideals: d._bgCharacteristics.ideals.length, bonds: d._bgCharacteristics.bonds.length, flaws: d._bgCharacteristics.flaws.length };
      out.expectedFlaw = d._bgInfo.suggestedCharacteristics.flaws[2];
      pick('City Watch'); await wait(80);
      out.watchNote = note();
      await __open('Personality');
      out.watchTraits = __opts('traits').length;
      out.watchSame = __opts('traits')[0].text === getBackgroundInfo('Soldier').suggestedCharacteristics.traits[0];
      await __cancel();
      pick('Gate Warden'); await wait(80);
      out.wardenNote = note();
      await __open('Personality');
      out.wardenTraits = __opts('traits').length;
      await __tap('traits', '0'); await __tap('traits', '1');
      await __done();
      out.wardenWarn = Wizard._warnStep();
      pick('Knight of Solamnia'); await wait(80);
      out.knightNote = note();
      pick("Baldur's Gate Acolyte"); await wait(80);
      await __open('Personality');
      out.gateTraits = __opts('traits').length;
      await __cancel();
      pick('Custom Background'); await wait(80);
      out.customBefore = note();
      return out;
    })()`);
    check('the wizard asks for what is still missing', /Personality Traits \(0\/2\).*Ideal \(0\/1\).*Bond \(0\/1\).*Flaw \(0\/1\)/.test(traits.warnEmpty || ''), traits.warnEmpty);
    check('a third personality trait is closed off', traits.afterTwo === 2 && traits.thirdClosed === true && traits.count === '2/2', JSON.stringify(traits));
    check('unticking one opens the list again', traits.reopened === true);
    check('a second ideal replaces the first', traits.ideals === 1 && traits.idealKept === true, JSON.stringify(traits));
    check('nothing more to ask once all are chosen', traits.warnDone === null || traits.warnDone === undefined, String(traits.warnDone));
    check('City Watch uses the Soldier tables and says so', traits.watchTraits > 0 && traits.watchSame && /Soldier/.test(traits.watchNote), traits.watchNote);
    check('Gate Warden lists traits and notes the rest', traits.wardenTraits === 6 && /Ideal, Bond, Flaw/.test(traits.wardenNote) && !traits.wardenWarn, traits.wardenNote);
    check('a background with no lists says where they go', /Chronicle/.test(traits.knightNote), traits.knightNote);
    check('a copied background has the original lists', traits.gateTraits === 8, String(traits.gateTraits));
    check('Custom Background asks for a source first', /Choose a background above/.test(traits.customBefore), traits.customBefore);

    const saved = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const d = Wizard.draft;
      d.charRace = 'Human'; d.charSubrace = 'Standard'; d._raceInfo = getRaceInfo('Human');
      const i = document.getElementById('wiz-bg-search'); i.value = 'Acolyte'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); await wait(80);
      await __pick('Personality', { traits: ['0', '3'] }); await __pick('Ideal', { ideals: ['1'] }); await __pick('Bond', { bonds: ['0'] }); await __pick('Flaw', { flaws: ['2'] });
      const sc = d._bgInfo.suggestedCharacteristics;
      const expected = { traits: sc.traits[0] + '\n' + sc.traits[3], ideal: sc.ideals[1], bond: sc.bonds[0], flaw: sc.flaws[2] };
      d.charClass = 'Fighter'; d._classInfo = getClassInfo('Fighter'); d.str = 15; d.dex = 14; d.con = 13; d.int = 12; d.wis = 10; d.cha = 8;
      Wizard.finish(); await wait(1000);
      return { expected, got: { traits: CharStore.lv('personalityTraits'), ideal: CharStore.lv('ideals'), bond: CharStore.lv('bonds'), flaw: CharStore.lv('flaws') } };
    })()`);
    check('the choices reach the Chronicle tab', JSON.stringify(saved.expected) === JSON.stringify(saved.got), JSON.stringify(saved).slice(0, 400));
    await dismissPrompts(b);

    console.log('\n-- Choices in the wizard');
    const land = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      location.hash = '#home'; await wait(150);
      document.getElementById('btn-new-char').click(); await wait(250);
      const d = Wizard.draft;
      Wizard.currentStep = 2; Wizard.renderStep(); await wait(80);
      const i = document.getElementById('wiz-class-search'); i.value = 'Warlock'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); await wait(80);
      const sel = document.getElementById('wiz-subclass-select');
      const noneYet = Wizard._validateStep();
      sel.value = 'The Genie'; sel.dispatchEvent(new Event('change', { bubbles: true })); await wait(50);
      const choice = document.querySelector('#wiz-subclass-choices select[data-choice]');
      const needsPatron = Wizard._validateStep();
      choice.value = 'Efreeti'; choice.dispatchEvent(new Event('change', { bubbles: true }));
      return { noneYet, needsPatron, expanded: getSpellsForClass('Warlock', d.charSubclass, d).some(s => s.name === 'Burning Hands'), plain: getSpellsForClass('Warlock', '').some(s => s.name === 'Burning Hands') };
    })()`);
    check('Warlock must choose a patron', /Otherworldly Patron/.test(land.noneYet || ''), land.noneYet);
    check('The Genie must choose a kind of genie', /genie/i.test(land.needsPatron || ''), land.needsPatron);
    check('the kind sets the spell list in the wizard', land.expanded && !land.plain, JSON.stringify(land));

    console.log('\n-- Book versions and chosen increases');
    const versions = await b.evaluate(String.raw`(() => {
      const label = [...document.querySelectorAll('#race-list option')].map(o => o.value).find(v => v.startsWith('Goliath') && /Volo/.test(v));
      const mpmm = [...document.querySelectorAll('#race-list option')].map(o => o.value).find(v => v.startsWith('Goliath') && !/Volo/.test(v));
      const res = n => ClassResources.getRaceResources(n, 5, '').map(r => r.name + ':' + r.max + ':' + r.refresh).join();
      return { label, mpmm, volo: res(label), multi: res(mpmm), voloBonus: getRacialAbilityBonuses(label, ''), modes: getRaceAbilityModes(mpmm, '').map(m => m.label),
        modeBonus: getRacialAbilityBonuses(mpmm, '', { mode: 1, picks: ['str', 'dex', 'con'] }), orc: ClassResources.getRaceResources('Half-Orc', 1, '').length };
    })()`);
    check("Volo's Goliath has its own bonuses and Short Rest use", versions.voloBonus.str === 2 && versions.voloBonus.con === 1 && /Stone's Endurance:1:sr/.test(versions.volo), JSON.stringify(versions));
    check('Multiverse Goliath offers +2/+1 or +1/+1/+1', versions.modes.length === 2 && versions.modeBonus.str === 1 && versions.modeBonus.con === 1, JSON.stringify(versions.modes));

    console.log('\n-- Level 1 caster made without a subclass');
    await openFixture(b, { charClass: 'Cleric', charLevel: '1', charSubclass: '', wis: 16 });
    await b.evaluate('LevelUp.open()'); await sleep(500);
    check('level 2 offers the missed subclass', await b.evaluate("!!document.getElementById('lu-subclass-select-2')"));
    await b.evaluate("document.getElementById('levelup-cancel').click()"); await sleep(200);

    console.log('\n-- Lineage prompt on the sheet');
    await b.evaluate(String.raw`(async () => {
      const id = CharStore.createCharacter({ charName: 'NoLineage', charRace: 'Tiefling', charClass: 'Fighter', charLevel: '1', _meta: { wizardComplete: true } });
      location.hash = '#sheet/' + id;
    })()`);
    await sleep(1500);
    check('it uses the comparison table', (await b.evaluate("document.querySelectorAll('#subrace-modal .wiz-lineage-row').length")) === 14);
    const modalRows = await b.evaluate("[...document.querySelectorAll('#subrace-modal .wiz-lineage-row')].map(r => r.getBoundingClientRect().height)");
    check('its rows are even too', Math.max(...modalRows) - Math.min(...modalRows) <= 1, modalRows.join());
    await b.evaluate(String.raw`(() => { document.querySelector('#subrace-modal .wiz-lineage-row[data-lineage="Zariel"]').click(); document.getElementById('subrace-confirm').click(); })()`);
    await sleep(400);
    check('choosing from it saves the lineage', (await b.evaluate("CharStore.lv('charSubrace')")) === 'Zariel');

    console.log('\n-- Optional class features');
    await openFixture(b, { charClass: 'Warlock', charLevel: '3', charSubclass: 'The Fiend', spellcastingAbility: 'cha' });
    const firstAsk = await b.evaluate("document.getElementById('subclass-choice-modal')?.querySelector('.levelup-title-label')?.textContent");
    check('Warlock 3 is asked for a Pact Boon first', firstAsk === 'Pact Boon', String(firstAsk));
    await b.evaluate(String.raw`(() => { document.querySelector('#subclass-choice-modal .lu-opt-card[data-opt="Pact of the Tome"]').click(); document.getElementById('subclass-choice-confirm').click(); })()`);
    await sleep(300);
    const tomeAsk = await b.evaluate("document.getElementById('subclass-choice-modal')?.querySelector('.levelup-title-label')?.textContent");
    check('then for Invocations', tomeAsk === 'Eldritch Invocations', String(tomeAsk));
    const inv = await b.evaluate(String.raw`(() => {
      const row = n => document.querySelector('#subclass-choice-modal .lu-opt-card[data-opt="' + n + '"]');
      const off = n => row(n)?.classList.contains('is-closed');
      const reason = n => row(n)?.querySelector('.lu-opt-why')?.textContent;
      return { step: { off: off('Ascendant Step'), why: reason('Ascendant Step') }, tome: off('Book of Ancient Secrets'), blast: { off: off('Agonizing Blast'), why: reason('Agonizing Blast') }, mask: off('Mask of Many Faces') };
    })()`);
    check('options above your level show why they are closed', inv.step.off === true && /level 9/.test(inv.step.why || ''), JSON.stringify(inv.step));
    check('your pact opens its own option', inv.tome === false, JSON.stringify(inv));
    check('Agonizing Blast needs Eldritch Blast', inv.blast.off === true && /Eldritch Blast/.test(inv.blast.why || ''), JSON.stringify(inv.blast));
    await b.evaluate(String.raw`(() => { document.querySelector('#subclass-choice-modal .lu-opt-card[data-opt="Mask of Many Faces"]').click(); document.querySelector('#subclass-choice-modal .lu-opt-card[data-opt="Book of Ancient Secrets"]').click(); document.getElementById('subclass-choice-confirm').click(); })()`);
    await sleep(300);
    check('a picked option adds its spell', await b.evaluate("CharStore.lv('charSpells').some(s => s.name === 'Disguise Self' && s.optionSource === 'Mask of Many Faces')"));
    const nextAsk = await b.evaluate("document.getElementById('subclass-choice-modal')?.textContent.replace(/\\s+/g, ' ').slice(0, 120)");
    check('an option that asks for spells asks for them', /ritual level 1 spell|cantrip/.test(nextAsk || ''), String(nextAsk));
    for (let i = 0; i < 3 && await b.evaluate("!!document.getElementById('subclass-choice-modal')"); i++) {
      await b.evaluate(String.raw`(() => { const m = document.getElementById('subclass-choice-modal'); const need = parseInt((m.textContent.match(/Choose (\d+)/) || [])[1]) || 1; for (let k = 0; k < need; k++) m.querySelector('.lu-opt-card:not(.is-on):not(.is-closed)')?.click(); document.getElementById('subclass-choice-confirm').click(); })()`);
      await sleep(300);
    }
    check('Tome cantrips and ritual spells are added', await b.evaluate("CharStore.lv('charSpells').filter(s => s.level === 0).length >= 3 && CharStore.lv('charSpells').filter(s => s.level === 1).length >= 3"), JSON.stringify(await b.evaluate("CharStore.lv('charSpells').map(s => s.name)")));
    check('the picks show on the Features tab', await b.evaluate("document.getElementById('full-options-list').textContent.includes('Pact of the Tome')"));
    await b.evaluate(String.raw`[...document.querySelectorAll('#full-options-list [data-change]')].find(x => x.dataset.change === 'Warlock:Eldritch Invocations').click()`);
    await sleep(300);
    check('changing Invocations removes the spell they gave', !(await b.evaluate("CharStore.lv('charSpells').some(s => s.name === 'Disguise Self')")));
    await dismissPrompts(b);

    await openFixture(b, { charClass: 'Warlock', charLevel: '15', charSubclass: 'The Fiend', spellcastingAbility: 'cha', optionalPicks: { 'Warlock:Pact Boon': ['Pact of the Talisman'], 'Warlock:Eldritch Invocations': ['Tomb of Levistus', 'Minions of Chaos'] } });
    const optRes = await resources(b);
    await dismissPrompts(b);
    check('options track their own uses', optRes['Tomb of Levistus']?.refresh === 'sr' && optRes['Minions of Chaos']?.refresh === 'lr' && optRes['Pact of the Talisman']?.max === 5, JSON.stringify(optRes));

    await openFixture(b, { charClass: 'Fighter', charLevel: '3', charSubclass: 'Rune Knight' });
    await b.evaluate(String.raw`(() => { for (let k = 0; k < 2; k++) document.querySelector('#subclass-choice-modal .lu-opt-card:not(.is-on):not(.is-closed)').click(); document.getElementById('subclass-choice-confirm').click(); })()`);
    await sleep(300);
    let res = await resources(b);
    check('each rune gets its own uses', Object.keys(res).filter(n => n.startsWith('Rune: ')).length === 2, Object.keys(res).join());
    await openFixture(b, { charClass: 'Monk', charLevel: '3', charSubclass: 'Way of the Four Elements' });
    check('Elemental Attunement is added for you', await b.evaluate("(CharStore.lv('optionalPicks', {})['Monk:Elemental Disciplines'] || []).includes('Elemental Attunement')"));
    await dismissPrompts(b);

    console.log('\n-- Eldritch Knight schools');
    await openFixture(b, { charClass: 'Fighter', charLevel: '3', charSubclass: 'Eldritch Knight', int: 14, charSpells: [] });
    await b.evaluate('LevelUp.open()'); await sleep(500);
    const school = await b.evaluate(String.raw`(() => {
      const shield = DndData.spells.find(s => s.name === 'Shield');
      const sleep = DndData.spells.find(s => s.name === 'Sleep');
      return { a: LevelUp._schoolPickBlocked('Fighter', 4, shield), e: LevelUp._schoolPickBlocked('Fighter', 4, sleep), hint: document.getElementById('lu-prepared-section-4')?.textContent.includes('abjuration or evocation') };
    })()`);
    check('level 4 picks must be abjuration or evocation', !school.a && school.e && school.hint, JSON.stringify(school));
    await b.evaluate("document.getElementById('levelup-cancel').click()"); await sleep(200);

    console.log('\n-- Swapping within the schools');
    await openFixture(b, { charClass: 'Fighter', charLevel: '4', charSubclass: 'Eldritch Knight', int: 14, charSpells: [{ name: 'Shield', level: 1, prepared: true }, { name: 'Sleep', level: 1, prepared: true }] });
    await b.evaluate('LevelUp.open()'); await sleep(500);
    const swap = await b.evaluate(String.raw`(() => {
      const s = n => DndData.spells.find(x => x.name === n);
      return { inSchool: LevelUp._swapSchoolAllowed('Fighter', 5, 'Shield', s('Thunderwave')), leave: LevelUp._swapSchoolAllowed('Fighter', 5, 'Shield', s('Charm Person')), free: LevelUp._swapSchoolAllowed('Fighter', 5, 'Sleep', s('Charm Person')) };
    })()`);
    check('swapping keeps you in the schools', swap.inSchool && !swap.leave, JSON.stringify(swap));
    check('swapping a free-pick spell can leave them', swap.free, JSON.stringify(swap));
    await b.evaluate("document.getElementById('levelup-cancel').click()"); await sleep(200);

    console.log('\n-- Rests that follow their own rules');
    await openFixture(b, { charClass: 'Warlock', charLevel: '14', charSubclass: 'The Genie', spellcastingAbility: 'cha', subclassChoices: { 'Warlock:The Genie:variant': 'Dao' }, optionalPicks: { 'Warlock:Pact Boon': ['Pact of the Tome'], 'Warlock:Eldritch Invocations': ['Eldritch Sight', 'Beast Speech', 'Mask of Many Faces', 'Fiendish Vigor', 'Misty Visions', 'Otherworldly Leap'] } });
    await dismissPrompts(b);
    const wish = await b.evaluate(String.raw`(() => {
      const r = CharStore.lv('resources'); r.find(x => x.name === 'Limited Wish').used = 1; CharStore.sv('resources', r);
      Sheet.resetResourcesByType(['lr', 'sr']);
      const after = CharStore.lv('resources').find(x => x.name === 'Limited Wish');
      return { used: after.used, left: after.restsLeft, shown: document.getElementById('resources-list').textContent.includes('Long Rest') };
    })()`);
    check('Limited Wish counts down in Long Rests', wish.left === undefined ? wish.used === 0 : (wish.used === 1 && wish.left >= 1 && wish.left <= 3 && wish.shown), JSON.stringify(wish));
    await openFixture(b, { charClass: 'Wizard', charLevel: '6', charSubclass: 'War Magic', int: 18 });
    res = await resources(b);
    check('Power Surge starts with one of four', res['Power Surge']?.max === 4 && res['Power Surge']?.used === 3, JSON.stringify(res['Power Surge']));

    console.log('\n-- Controls clicked for real');
    await openFixture(b, { charClass: 'Fighter', charLevel: '1', dex: 14 });
    const clicks = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const out = {};
      document.getElementById('btn-init-misc').click();
      await wait(60);
      const misc = document.querySelector('#stat-card .sc-step[data-step="init"] input');
      misc.value = '3';
      misc.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(60);
      Sheet._closeStatCard();
      out.init = document.getElementById('initiative').textContent.trim();
      document.getElementById('btn-edit-resistances').click();
      await wait(100);
      const nm = document.querySelector('.resist-row[data-type="slashing"] .resist-opt[data-state="res-nm"]');
      out.boxShown = !!nm;
      nm.click();
      out.flag = CharStore.lv('resistances').includes('slashing-nonmagical');
      document.getElementById('resist-editor-close').click();
      location.hash = '#home'; await wait(200);
      document.getElementById('btn-new-char').click(); await wait(250);
      Wizard.draft.charClass = 'Fighter';
      Wizard.currentStep = Wizard.steps.indexOf('equipment'); Wizard.renderStep(); await wait(100);
      const search = q => { const i = document.getElementById('wiz-item-search'); i.value = q; i.dispatchEvent(new Event('input', { bubbles: true })); return [...document.querySelectorAll('#wiz-item-results .ac-item-name')].map(e => e.textContent); };
      out.before = search('+1 Longsword').length;
      document.getElementById('wiz-item-magic').click();
      out.after = search('+1 Longsword').length;
      return out;
    })()`);
    check('the Initiative card adds another bonus', clicks.init === '+5', clicks.init);
    check('slashing can be resisted only from nonmagical attacks', clicks.boxShown && clicks.flag === true, JSON.stringify(clicks));
    check('the magic item checkbox opens the search', clicks.before === 0 && clicks.after >= 1, JSON.stringify(clicks));

    console.log('\n-- Magic items');
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', str: 16, dex: 12 });
    const items = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const get = n => DndData.allItems.find(i => i.name === n);
      const out = { sword: !!get('+1 Longsword'), mail: !!get('+1 Chain Mail'), shield: !!get('+2 Shield'), generic: !!get('+1 Weapon') };
      Sheet.addItemToInventory(get('+1 Longsword'));
      Sheet.addItemToInventory(get('+1 Chain Mail'));
      Sheet.addItemToInventory(get('Ring of Protection'));
      Sheet.addItemToInventory(get('Stone of Good Luck'));
      await wait(100);
      const stone = CharStore.lv('inventory').find(i => i.name === 'Stone of Good Luck');
      out.perceptionBefore = parseInt(document.getElementById('skill-perception').textContent);
      out.stoneEffects = Sheet._activeItemEffects();
      stone.attuned = true;
      out.stoneOn = { perception: Sheet._activeItemEffects().skills.perception, init: Sheet._activeItemEffects().initiative, saves: Sheet._activeItemEffects().saves.all };
      stone.attuned = false;
      out.weaponBonus = Sheet._weaponMagicBonus('+1 Longsword');
      const inv = CharStore.lv('inventory');
      const mail = inv.find(i => i.name === '+1 Chain Mail');
      mail.equipped = true;
      CharStore.sv('inventory', inv);
      Sheet.recalcAll();
      out.ac = parseInt(document.getElementById('armorClass').value);
      const before = parseInt(document.getElementById('save-str')?.textContent) || null;
      const ring = CharStore.lv('inventory').find(i => i.name === 'Ring of Protection');
      out.ringOff = Sheet._activeItemEffects().ac;
      ring.attuned = true;
      out.ringOn = Sheet._activeItemEffects().ac;
      out.ringSaves = Sheet._activeItemEffects().saves.all;
      return out;
    })()`);
    check('+1 weapons and armor exist as real items', items.sword && items.mail && items.shield && !items.generic, JSON.stringify(items));
    check('+1 Longsword adds to its attacks', items.weaponBonus === 1, String(items.weaponBonus));
    check('+1 Chain Mail gives AC 17 when worn', items.ac === 17, String(items.ac));
    check('Stone of Good Luck adds to all checks and saves', items.stoneOn.perception === 1 && items.stoneOn.init === 1 && items.stoneOn.saves === 1, JSON.stringify(items.stoneOn));
    check('Ring of Protection only works attuned', items.ringOff === 0 && items.ringOn === 1 && items.ringSaves === 1, JSON.stringify(items));

    console.log('\n-- Situational item bonuses and multiclass proficiency');
    await openFixture(b, { charClass: 'Fighter', charLevel: '4', str: 10, dex: 16, con: 14, saveProf_con: true, multiclasses: [{ className: 'Wizard', level: 1 }] });
    const situational = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const get = n => DndData.allItems.find(i => i.name === n);
      const out = { conBase: Sheet._concentrationMod() };
      Sheet.addItemToInventory(get('Bracers of Archery'));
      Sheet.addItemToInventory(get('Orb of Skoraeus'));
      Sheet.addItemToInventory(get('Banner of the Krig Rune'));
      await wait(50);
      const inv = CharStore.lv('inventory');
      inv.forEach(i => { i.attuned = true; });
      CharStore.sv('inventory', inv);
      Sheet.recalcAll();
      out.con = Sheet._concentrationMod();
      out.bow = Sheet._bowDamageBonus('Longbow');
      out.sword = Sheet._bowDamageBonus('Longsword');
      out.bannerAc = Sheet._activeItemEffects().ac;
      Sheet.addAttackRow({ name: 'Longbow', ability: 'dex', prof: true, damageDice: '1d8' });
      await wait(50);
      const row = [...document.querySelectorAll('#attacks-body tr')].pop();
      row._refreshRow();
      out.toHit = row.querySelector('.atk-bonus-btn').textContent.trim();
      out.damage = row.querySelector('.atk-dice-btn').dataset.expr.trim();
      return out;
    })()`);
    check('Fighter 4 / Wizard 1 uses proficiency +3 for concentration', situational.conBase === 5, JSON.stringify(situational));
    check('Orb of Skoraeus adds to concentration only', situational.con === 7, JSON.stringify(situational));
    check('Bracers of Archery add to bow damage only', situational.bow === 2 && situational.sword === 0 && situational.damage === '1d8+5', JSON.stringify(situational));
    check('attack rolls use total level for proficiency', situational.toHit === '+6', situational.toHit);
    check("the Banner of the Krig Rune's area bonus isn't applied", situational.bannerAc === 0, String(situational.bannerAc));

    console.log('\n-- Readable in every theme');
    const contrast = await b.evaluate(String.raw`(async () => {
      const parse = c => { const m = c.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 }; };
      const over = (t, u) => ({ r: t.r * t.a + u.r * (1 - t.a), g: t.g * t.a + u.g * (1 - t.a), b: t.b * t.a + u.b * (1 - t.a), a: 1 });
      const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
      const ratio = el => {
        const chain = [];
        for (let n = el; n; n = n.parentElement) chain.push(parse(getComputedStyle(n).backgroundColor));
        let bg = { r: 255, g: 255, b: 255, a: 1 };
        chain.reverse().forEach(c => { if (c.a > 0) bg = over(c, bg); });
        const fg = lum(parse(getComputedStyle(el).color)), back = lum(bg);
        return (Math.max(fg, back) + 0.05) / (Math.min(fg, back) + 0.05);
      };
      const out = {};
      for (const btn of document.querySelectorAll('.theme-swatch')) {
        btn.click();
        await new Promise(r => setTimeout(r, 350));
        out[btn.textContent.trim()] = Number(ratio(document.querySelector('.dice-result')).toFixed(1));
      }
      return out;
    })()`);
    const low = Object.entries(contrast).filter(([, r]) => r < 4.5);
    check('the dice result is readable in every theme', Object.keys(contrast).length >= 10 && low.length === 0, JSON.stringify(low.length ? low : contrast));

    console.log('\n-- Smaller fixes');
    const misc = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return el.value; };
      const out = { speed: set('speed', '9000'), hpMax: set('hpMax', '40'), hp: set('hpCurrent', '999') };
      CharStore.sv('feats', ['Alert']);
      Sheet.sv('resistances', ['slashing']);
      out.magicalResist = Sheet._calcDamageResult(10, 'slashing-magical');
      Sheet.sv('resistances', ['slashing-nonmagical']);
      out.magicalNonmagicalOnly = Sheet._calcDamageResult(10, 'slashing-magical');
      out.plain = Sheet._calcDamageResult(10, 'slashing');
      return out;
    })()`);
    check('speed stops at 500', misc.speed === '500', misc.speed);
    check('current HP stops at max HP', misc.hp === '40', misc.hp);
    check('plain resistance covers magical slashing too', /5/.test(misc.magicalResist), misc.magicalResist);
    check('resistance to nonmagical slashing lets magical slashing hit in full', /10/.test(misc.magicalNonmagicalOnly) && /5/.test(misc.plain), misc.magicalNonmagicalOnly + ' / ' + misc.plain);

    await openFixture(b, { charClass: 'Fighter', charLevel: '7', str: 14, feats: ['Alert'] });
    await b.evaluate('LevelUp.open()'); await sleep(500);
    const asi = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const sec = document.getElementById('lu-asi-section-8');
      const radio = [...sec.querySelectorAll('input[type=radio]')][0];
      radio.click(); await wait(100);
      [...sec.querySelectorAll('.lu-ab-stepper-btn')].find(x => x.textContent.trim() === '+').click(); await wait(100);
      const deltas = LevelUp._pending[8].asi?.deltas || {};
      const total = Object.values(deltas).reduce((a, b) => a + b, 0);
      sec.querySelector('input[value="feat"]').click(); await wait(100);
      const row = name => sec.querySelector('.feat-row[data-feat="' + name + '"]');
      return { total, alert: row('Alert')?.classList.contains('is-locked'), alertWhy: row('Alert')?.querySelector('.feat-row-req')?.textContent, lucky: row('Lucky') && !row('Lucky').classList.contains('is-locked') };
    })()`);
    check('level 8 ASI "+" buttons work', asi.total === 1, JSON.stringify(asi));
    check('a feat you have is greyed, with the reason', asi.alert && /already have/.test(asi.alertWhy || '') && asi.lucky, JSON.stringify(asi));
    await b.evaluate("document.getElementById('levelup-cancel').click()");

    // Lineage tables stay inside their box, whatever the race and window.
    for (const width of [1400, 1000, 880, 800, 770, 710, 420]) {
      await b.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await sleep(200);
      const wide = await b.evaluate(String.raw`(async () => {
        const wait = ms => new Promise(r => setTimeout(r, ms));
        location.hash = '#home'; await wait(120);
        document.getElementById('btn-new-char').click(); await wait(220);
        const race = document.getElementById('wiz-race-search');
        const bad = [];
        let tables = 0;
        for (const name of [...new Set(DndData.races.map(r => r.name))]) {
          race.value = name; race.dispatchEvent(new Event('change', { bubbles: true })); await wait(25);
          const t = document.querySelector('.wiz-lineage-table');
          if (!t) continue;
          tables++;
          const body = document.getElementById('wizard-body');
          const past = Math.max(...[...t.querySelectorAll('tbody tr')].map(r => r.lastElementChild.getBoundingClientRect().right)) - t.getBoundingClientRect().right;
          if (past > 1 || body.scrollWidth > body.clientWidth) bad.push(name + ':' + Math.round(past));
        }
        return { tables, bad };
      })()`);
      check(`lineage tables fit at ${width}px`, wide.tables > 15 && !wide.bad.length, JSON.stringify(wide));
      await dismissPrompts(b);
    }
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });

    // Tiles that choose, and the pop-up.
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
    const popups = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const out = {};
      location.hash = '#home'; await wait(120);
      document.getElementById('btn-new-char').click(); await wait(220);
      const d = Wizard.draft;
      const race = document.getElementById('wiz-race-search');
      race.value = 'Human'; race.dispatchEvent(new Event('change', { bubbles: true })); await wait(60);
      document.querySelector('.wiz-lineage-row[data-lineage="Standard"]').click(); await wait(60);
      Wizard.currentStep = Wizard.steps.indexOf('background'); Wizard.renderStep(); await wait(70);
      const pick = name => { const i = document.getElementById('wiz-bg-search'); i.value = name; i.dispatchEvent(new Event('change', { bubbles: true })); };
      pick('Noble'); await wait(80);
      const tileText = label => __tile(label)?.textContent.replace(/\s+/g, ' ').trim();
      const classes = label => __tile(label)?.className || '';

      out.noOldPickers = !document.querySelector('.wiz-tool-select, input[name="bg-lang"], #wiz-bg-lang, #wiz-bg-choices');
      out.skillPlain = !__tile('Skill') && /History, Persuasion/.test(document.querySelector('#wiz-bg-preview').textContent);
      out.toolBefore = { text: tileText('Tool'), needs: classes('Tool').includes('is-needs') };
      out.langBefore = { text: tileText('Language'), needs: classes('Language').includes('is-needs') };

      await __open('Tool');
      out.open = !!document.querySelector('.choice-overlay');
      const detail = () => document.querySelector('.cp-detail')?.textContent;
      out.hint = detail();
      const dice = document.querySelector('.cp-option[data-value="Dice Set"]');
      dice.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); await wait(10);
      out.hoverDetail = detail();
      await __tap('gaming', 'Dice Set');
      await __cancel();
      out.cancelled = { closed: !document.querySelector('.choice-overlay'), value: d._bgGamingSetChoice || null, needs: classes('Tool').includes('is-needs') };
      await __open('Tool');
      await __tap('gaming', 'Dice Set');
      out.tapDetail = detail();
      await __done();
      out.toolAfter = { text: tileText('Tool'), done: classes('Tool').includes('is-done'), value: d._bgGamingSetChoice };

      await __open('Language');
      const columns = el => getComputedStyle(el).gridTemplateColumns.split(' ').length;
      out.langColumns = columns(document.querySelector('.cp-options'));
      out.popupFits = document.querySelector('.choice-modal').getBoundingClientRect().height < innerHeight * 0.75;
      out.langNote = document.querySelector('.cp-note')?.textContent;
      const sylvan = document.querySelector('.cp-option[data-value="Sylvan"]');
      sylvan.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); await wait(10);
      out.langDetail = detail();
      out.common = !!__opt('languages', 'Common');
      await __tap('languages', 'Sylvan');
      await __tap('languages', 'Giant');
      await __done();
      out.langAfter = { text: tileText('Language'), done: classes('Language').includes('is-done'), kept: d._bgLanguages.join() };

      pick('Criminal'); await wait(80);
      await __open('Tool');
      const stealth = document.querySelector('.cp-option');
      stealth.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); await wait(10);
      out.toolDetail = detail();
      await __cancel();
      pick('Folk Hero'); await wait(80);
      await __open('Tool');
      document.querySelector('.cp-option[data-value="Smith\'s Tools"]').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); await wait(10);
      out.artisanDetail = detail();
      await __cancel();
      pick('Far Traveler'); await wait(80);
      await __open('Tool');
      out.instrumentDetail = (() => { document.querySelector('.cp-option[data-value="Lute"]').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); return detail(); })();
      await __cancel();
      pick('Cloistered Scholar'); await wait(80);
      await __open('Skill');
      document.querySelector('.cp-option[data-value="arcana"]').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); await wait(10);
      out.skillDetail = detail();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      document.querySelector('.choice-overlay').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(10);
      out.escapeCloses = !document.querySelector('.choice-overlay');

      // Characteristics.
      pick('Acolyte'); await wait(80);
      out.rowsNeed = [...document.querySelectorAll('#wiz-bg-characteristics .is-pick')].map(t => t.querySelector('.db-label').textContent + ':' + t.classList.contains('is-needs'));
      out.noWall = document.querySelectorAll('#wiz-bg-characteristics .lu-asi-choice').length === 0;
      await __open('Personality');
      out.traitColumns = getComputedStyle(document.querySelector('.cp-options')).gridTemplateColumns.split(' ').length;
      const typeOwn = async text => { const i = document.querySelector('.cp-custom-input'); i.value = text; document.querySelector('.cp-custom-add').click(); await wait(10); };
      await typeOwn('I collect odd spoons.');
      out.ownCount = document.querySelector('.cp-count').textContent;
      await __tap('traits', '2');
      out.fullAfter = __opt('traits', '3').closed;
      await typeOwn('This will not fit.');
      out.ownLimit = document.querySelector('.cp-count').textContent;
      await __done();
      out.traitRow = tileText('Personality');
      out.traitDone = classes('Personality').includes('is-done');
      await __open('Personality');
      out.ownKept = [...document.querySelectorAll('.cp-custom-list .cp-option')].map(x => x.querySelector('.cp-option-text').textContent.trim());
      const rolls = new Set();
      for (let i = 0; i < 12; i++) { document.querySelector('.cp-roll').click(); await wait(5); rolls.add(__opts('traits').filter(x => x.on).map(x => x.value).join()); }
      out.rolls = rolls.size;
      out.rollKeepsOwn = document.querySelectorAll('.cp-custom-list .cp-option').length === 1 && __opts('traits').filter(x => x.on && !x.value.startsWith('custom:')).length === 1;
      await __tap('traits', __opts('traits').find(x => x.on).value);
      await __tap('traits', '5');
      out.manualAfterRoll = __opt('traits', '5').on;
      await __done();
      await __open('Ideal');
      await typeOwn('Spoons above all.');
      out.ownIdeal = document.querySelector('.cp-count').textContent;
      await typeOwn('On second thoughts, forks.');
      out.ownIdealReplaced = [...document.querySelectorAll('.cp-custom-list .cp-option')].length === 1 && /forks/.test(document.querySelector('.cp-custom-list').textContent);
      await __done();
      document.getElementById('wiz-char-roll-all').click(); await wait(20);
      const chars = d._bgCharacteristics;
      out.rollAll = { traits: chars.traits.length, own: chars.own.traits?.length, ideal: chars.ideals.length, ownIdeal: chars.own.ideals?.length, bond: chars.bonds.length, flaw: chars.flaws.length };
      out.warn = Wizard._warnStep();
      pick('Soldier'); await wait(80);
      out.ownSurvives = chars.own === d._bgCharacteristics.own || (d._bgCharacteristics.own.traits || []).length === 1;
      out.soldierListsCleared = d._bgCharacteristics.bonds.length === 0;
      pick('Acolyte'); await wait(80);
      Object.assign(d, { charClass: 'Fighter', _classInfo: getClassInfo('Fighter'), str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 });
      Wizard.finish(); await wait(1000);
      out.sheet = { traits: CharStore.lv('personalityTraits'), ideal: CharStore.lv('ideals') };
      return out;
    })()`);
    check('old pickers are gone, and fixed tiles stay plain', popups.noOldPickers && popups.skillPlain, JSON.stringify([popups.noOldPickers, popups.skillPlain]));
    check('a tile with a choice is highlighted until answered', popups.toolBefore.needs && /Choose 1/.test(popups.toolBefore.text) && popups.toolAfter.done && /Dice Set/.test(popups.toolAfter.text) && /Change/.test(popups.toolAfter.text), JSON.stringify([popups.toolBefore, popups.toolAfter]));
    check('Cancel changes nothing', popups.cancelled.closed && popups.cancelled.value === null && popups.cancelled.needs, JSON.stringify(popups.cancelled));
    check('hovering or tapping an option explains it', /Hover over/.test(popups.hint) && /Dice Set: A game/.test(popups.hoverDetail || '') && /Dice Set: A game/.test(popups.tapDetail || ''), JSON.stringify([popups.hint, popups.hoverDetail, popups.tapDetail]));
    check('skills, tools, instruments and languages all have explanations', /Intelligence/.test(popups.skillDetail || '') && /metal/i.test(popups.artisanDetail || '') && (popups.artisanDetail || '').length < 300 && /musical instrument/.test(popups.instrumentDetail || '') && /fey/.test(popups.langDetail || ''), JSON.stringify([popups.skillDetail, popups.artisanDetail, popups.instrumentDetail, popups.langDetail]));
    check('languages moved to their tile, with what you know already', popups.langBefore.needs && /Common/.test(popups.langNote || '') && !popups.common && popups.langAfter.done && /Sylvan/.test(popups.langAfter.text) && /Sylvan/.test(popups.langAfter.kept), JSON.stringify([popups.langBefore, popups.langNote, popups.langAfter]));
    check('short lists take two columns, long text one', popups.langColumns === 2 && popups.popupFits && popups.traitColumns === 1, JSON.stringify([popups.langColumns, popups.popupFits, popups.traitColumns]));
    check('Escape closes the pop-up', popups.escapeCloses === true, String(popups.escapeCloses));
    check('characteristics are four short rows, not a wall', popups.rowsNeed.length === 4 && popups.rowsNeed.every(r => /true$/.test(r)) && popups.noWall, JSON.stringify(popups.rowsNeed));
    check('your own words count toward the limit', popups.ownCount === '1/2' && popups.fullAfter && popups.ownLimit === '2/2' && /odd spoons/.test(popups.traitRow) && popups.traitDone && popups.ownKept.join() === 'I collect odd spoons.', JSON.stringify([popups.ownCount, popups.fullAfter, popups.ownLimit, popups.traitRow, popups.ownKept]));
    check('with one to pick, your own words replace it', popups.ownIdeal === '1/1' && popups.ownIdealReplaced, JSON.stringify([popups.ownIdeal, popups.ownIdealReplaced]));
    check('rolling varies, keeps your own words, and you can still pick by hand', popups.rolls > 1 && popups.rollKeepsOwn && popups.manualAfterRoll, JSON.stringify([popups.rolls, popups.rollKeepsOwn, popups.manualAfterRoll]));
    check('rolling the rest only fills what is empty', popups.rollAll.traits === 1 && popups.rollAll.own === 1 && popups.rollAll.ideal === 0 && popups.rollAll.ownIdeal === 1 && popups.rollAll.bond === 1 && popups.rollAll.flaw === 1 && !popups.warn, JSON.stringify([popups.rollAll, popups.warn]));
    check('your own words survive changing background', popups.ownSurvives && popups.soldierListsCleared, JSON.stringify([popups.ownSurvives, popups.soldierListsCleared]));
    check('your own words reach the Chronicle tab', /odd spoons/.test(popups.sheet.traits || '') && /forks/.test(popups.sheet.ideal || ''), JSON.stringify(popups.sheet));
    await dismissPrompts(b);
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });

    // Reading explanations doesn't move the pop-up.
    for (const width of [1400, 1000, 600, 400, 320]) {
      await b.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await sleep(150);
      const steady = await b.evaluate(String.raw`(async () => {
        const wait = ms => new Promise(r => setTimeout(r, ms));
        location.hash = '#home'; await wait(120);
        document.getElementById('btn-new-char').click(); await wait(220);
        const race = document.getElementById('wiz-race-search');
        const heights = async selector => {
          const modal = document.querySelector('.choice-modal');
          const seen = new Set([Math.round(modal.getBoundingClientRect().height)]);
          const texts = new Set();
          for (const el of document.querySelectorAll(selector)) {
            el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); await wait(5);
            seen.add(Math.round(modal.getBoundingClientRect().height));
            texts.add(document.querySelector('.cp-detail').textContent);
          }
          return { heights: [...seen], texts: texts.size };
        };
        const out = {};
        race.value = 'Aarakocra — Multiverse'; race.dispatchEvent(new Event('change', { bubbles: true })); await wait(80);
        await __open('Abilities');
        out.abilities = await heights('.ab-card');
        // Placing and taking back bonuses, on every ability, in both splits.
        const modal = () => document.querySelector('.choice-modal');
        const card = ab => document.querySelector('.ab-card[data-ab="' + ab + '"]');
        const seen = new Set();
        const note = () => seen.add(Math.round(modal().getBoundingClientRect().height));
        const clipped = new Set();
        const look = () => {
          note();
          document.querySelectorAll('.ab-name, .ab-prompt, .ab-given').forEach(el => { if (el.scrollWidth > el.clientWidth + 1 && !el.matches('.ab-given')) clipped.add(el.textContent); });
          const names = [...document.querySelectorAll('.ab-card')];
          names.forEach(c => { const n = c.querySelector('.ab-name').getBoundingClientRect(); const b = c.querySelector('.ab-badge')?.getBoundingClientRect(); if (b && b.left < n.right && b.bottom > n.top) clipped.add('badge over ' + c.textContent.trim()); });
        };
        const ALL = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
        for (const setIndex of [0, 1]) {
          const set = document.querySelectorAll('.ab-set')[setIndex];
          if (set?.matches('button')) { set.click(); await wait(10); }
          look();
          for (const start of [0, 1, 2, 3, 4, 5]) {
            const order = [...ALL.slice(start), ...ALL.slice(0, start)];
            const placed = document.querySelectorAll('[data-token]').length;
            for (const ab of order.slice(0, placed)) { card(ab).click(); await wait(4); look(); }
            for (const ab of order.slice(0, placed)) { card(ab).click(); await wait(4); look(); }
          }
        }
        out.tapped = { heights: [...seen], clipped: [...clipped] };
        const box = document.querySelector('.cp-detail-box');
        out.unseen = [...box.querySelectorAll('.cp-detail-size')].every(x => getComputedStyle(x).visibility === 'hidden') && !box.querySelector('.cp-detail-size[aria-hidden="false"]');
        await __cancel();
        race.value = 'Half-Elf'; race.dispatchEvent(new Event('change', { bubbles: true })); await wait(80);
        document.querySelector('.wiz-lineage-row[data-lineage="Standard"]').click(); await wait(60);
        await __open('Abilities');
        out.closed = await heights('.ab-card');
        await __cancel();
        await __open('Skill');
        out.skills = await heights('.cp-option');
        await __cancel();
        return out;
      })()`);
      const still = r => r.heights.length === 1 && r.texts > 3;
      check(`explanations don't move the pop-up at ${width}px`, still(steady.abilities) && still(steady.closed) && still(steady.skills) && steady.unseen, JSON.stringify(steady));
      check(`placing bonuses doesn't move the pop-up, or hide text, at ${width}px`, steady.tapped.heights.length === 1 && !steady.tapped.clipped.length, JSON.stringify(steady.tapped));
      await dismissPrompts(b);
    }
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });

    // Fighting styles at level up.
    await openFixture(b, { charClass: 'Paladin', charLevel: '1', str: 16, cha: 14, hpMax: 12, hpCurrent: 12 });
    await b.evaluate('LevelUp.open()'); await sleep(500);
    const paladinStyle = await b.evaluate(`({ section: !!document.getElementById('lu-base-fs-section-2'), styles: [...document.querySelectorAll('#lu-base-fs-grid-2 input')].map(i => i.value) })`);
    check('a Paladin chooses a Fighting Style at level 2', paladinStyle.section && paladinStyle.styles.includes('Defense') && !paladinStyle.styles.includes('Archery'), JSON.stringify(paladinStyle));
    await b.evaluate("document.getElementById('levelup-cancel').click()");
    await sleep(200);
    await dismissPrompts(b);

    // Race and class tiles.
    const stepPicks = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const out = {};
      location.hash = '#home'; await wait(120);
      document.getElementById('btn-new-char').click(); await wait(220);
      const d = Wizard.draft;
      const race = document.getElementById('wiz-race-search');
      const pickRace = async (name, lineage) => {
        race.value = name; race.dispatchEvent(new Event('change', { bubbles: true })); await wait(60);
        if (lineage) { document.querySelector('.wiz-lineage-row[data-lineage="' + lineage + '"]').click(); await wait(40); }
      };
      const tiles = () => [...document.querySelectorAll('#wiz-race-preview .db-tile')].map(t => t.querySelector('.db-label').textContent);
      const gone = sel => !document.querySelector(sel);
      await pickRace('Half-Elf', 'Standard');
      out.oldRace = gone('.wiz-race-ab-pick, .wiz-race-tool-pick, .wiz-race-mixed-pick, input[name="wiz-race-skill"], input[name="wiz-race-size"], input[name="wiz-racial-ab"]');
      out.abilityNeeds = __tile('Abilities')?.classList.contains('is-needs');
      await __open('Abilities');
      const card = ab => document.querySelector('.ab-card[data-ab="' + ab + '"]');
      const tap = async el => { el.click(); await wait(10); };
      out.halfElf = { sets: document.querySelectorAll('.ab-set').length, tokens: document.querySelectorAll('.ab-token').length, chaClosed: card('cha').classList.contains('is-closed') };
      await tap(card('cha'));
      out.halfElf.chaStays = !card('cha').classList.contains('is-on');
      out.halfElf.chaWhy = document.querySelector('.cp-detail').textContent;
      await tap(card('dex'));
      out.abilitySame = card('dex').classList.contains('is-on') && document.querySelectorAll('.ab-badge').length === 1;
      card('con').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); await wait(10);
      out.abilityDetail = document.querySelector('.cp-detail').textContent;
      await tap(card('con'));
      out.given = document.querySelector('.ab-given').textContent;
      await tap(card('wis'));
      out.fullStays = !card('wis').classList.contains('is-on');
      await __done();
      out.abilityAfter = __tile('Abilities').textContent.replace(/\s+/g, ' ').trim();
      await __open('Abilities');
      out.reopen = [...document.querySelectorAll('.ab-card.is-on')].map(c => c.dataset.ab).join();
      await __cancel();
            out.abilityValid = !/ability/i.test(Wizard._validateStep() || '');
      out.choice = Wizard._raceAbilityChoice();

      // Two ways to split: the sets are the choice, and the tokens are what gets placed.
      await pickRace('Aarakocra — Multiverse');
      await __open('Abilities');
      const sets = () => [...document.querySelectorAll('.ab-set')];
      const token = i => document.querySelector('[data-token="' + i + '"]');
      out.split = {
        names: sets().map(x => x.querySelector('.ab-set-name')?.textContent),
        onlyControl: !document.querySelector('.segment, .cp-section'),
        fullNames: [...document.querySelectorAll('.ab-name')].map(n => n.textContent).join(),
        noSummaries: !document.querySelector('.card-for'),
        icons: document.querySelectorAll('.ab-card .ab-icon').length,
        activeFirst: token(0).classList.contains('is-active') && /\+2/.test(document.querySelector('.ab-prompt').textContent),
      };
      await tap(token(1));
      out.split.pickTheOne = token(1).classList.contains('is-active') && /\+1/.test(document.querySelector('.ab-prompt').textContent);
      await tap(card('wis'));
      out.split.chosenToken = card('wis').querySelector('.ab-badge').textContent === '+1' && token(1).classList.contains('is-used') && token(0).classList.contains('is-active');
      await tap(card('dex'));
      out.split.second = card('dex').querySelector('.ab-badge').textContent === '+2';
      out.split.given = document.querySelector('.ab-given').textContent;
      await tap(token(0));
      out.split.tokenBack = !card('dex').classList.contains('is-on') && token(0).classList.contains('is-active');
      await tap(card('wis'));
      out.split.tileBack = !card('wis').classList.contains('is-on');
      await tap(sets()[1]);
      out.split.switched = { tokens: document.querySelectorAll('[data-token]').length, cleared: document.querySelectorAll('.ab-card.is-on').length === 0 };
      await tap(card('str')); await tap(card('dex')); await tap(card('con'));
      await __done();
      out.split.saved = [Wizard.draft._raceAbilityMode, Wizard.draft._raceAbilityPicks.join()];
      out.split.tile = __tile('Abilities').querySelector('.db-value').textContent;
      await __open('Abilities');
      out.split.reopened = document.querySelectorAll('[data-token]').length === 3 && document.querySelectorAll('.ab-card.is-on').length === 3;
      await __cancel();
      document.body.click();
      out.details = { cha: '', wis: '', int: '' };
      await __open('Abilities');
      for (const ab of Object.keys(out.details)) { card(ab).dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); await wait(5); out.details[ab] = document.querySelector('.cp-detail').textContent; }
      await __cancel();
      await pickRace('Dwarf', 'Hill');
      out.dwarfTool = __tile('Tool').classList.contains('is-needs');
      await __pick('Tool', { slot0: ["Smith's Tools"] });
      out.dwarfToolAfter = { done: __tile('Tool').classList.contains('is-done'), text: __tile('Tool').textContent.includes("Smith's Tools"), value: d._raceToolChoices[0] };
      const anySized = [...new Set(DndData.races.map(r => r.name))].find(n => getRaceInfo(n)?.sizes?.length > 1);
      await pickRace(anySized, (getRaceInfo(anySized).subraces[0] || {}).name);
      out.sizedRace = anySized;
      out.size = !!__tile('Size');
      await __open('Size');
      out.sizeOptions = __opts('size').map(o => o.value);
      await __tap('size', out.sizeOptions[0]);
      await __done();
      out.sizeAfter = [d._raceSizeChoice, __tile('Size').querySelector('.db-value').textContent];

      await pickRace('Human', 'Standard');
      Wizard.currentStep = Wizard.steps.indexOf('background'); Wizard.renderStep(); await wait(70);
      const bg = document.getElementById('wiz-bg-search'); bg.value = 'Cloistered Scholar'; bg.dispatchEvent(new Event('change', { bubbles: true })); await wait(70);
      await __pick('Skill', { skills: ['arcana'] });
      Wizard.currentStep = Wizard.steps.indexOf('class'); Wizard.renderStep(); await wait(70);
      const cls = () => document.getElementById('wiz-class-search');
      const pickClass = async name => { const c = cls(); c.value = name; c.dispatchEvent(new Event('change', { bubbles: true })); await wait(70); };
      await pickClass('Rogue');
      out.oldClass = gone('#wiz-skill-choices input, #wiz-skill-choices select, .wiz-tool-select, .wiz-tool-overlaps');
      out.rogue = { skillNeeds: __tile('Skill').classList.contains('is-needs'), blocked: Wizard._validateStep() };
      await __open('Skill');
      const skillOpts = __opts('skills').filter(o => !o.closed).slice(0, 4).map(o => o.value);
      out.rogue.warnFree = skillOpts.length === 4;
      for (const k of skillOpts) await __tap('skills', k);
      await __done();
      out.rogue.prof = skillOpts.every(k => d['skillProf_' + k]);
      await __open('Expertise');
      out.rogue.expertiseHasBg = !!__opt('expertise', 'arcana');
      out.rogue.expertiseOptions = __opts('expertise').length;
      await __tap('expertise', 'arcana'); await __tap('expertise', skillOpts[0]);
      await __done();
      await __open('Skill');
      await __tap('skills', skillOpts[0]);
      await __done();
      out.rogue.expertiseDropped = !d._expertiseChoices.includes(skillOpts[0]) && d._expertiseChoices.includes('arcana');
      out.rogue.oldSkillGone = !d['skillProf_' + skillOpts[0]];

      await pickClass('Fighter');
      out.rogueSkillsLeft = skillOpts.slice(1).filter(k => d['skillProf_' + k]);
      await __fillNeeds(/^Skill/);
      out.fighter = { style: !!__tile('Fighting Style'), needs: __tile('Fighting Style')?.classList.contains('is-needs') };
      await __open('Fighting Style');
      out.fighter.options = __opts('style').map(o => o.value);
      document.querySelector('.cp-option[data-value="Archery"]').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); await wait(10);
      out.fighter.detail = document.querySelector('.cp-detail').textContent;
      await __cancel();
      out.fighter.blocked = /Fighting Style/.test(Wizard._validateStep() || '');
      await __pick('Fighting Style', { style: ['Archery'] });
      out.fighter.after = !/Fighting Style/.test(Wizard._validateStep() || '') && __tile('Fighting Style').textContent.includes('Archery');
      out.rangerStyles = getFightingStyles('Ranger').map(s => s.name);
      out.anyStyles = getFightingStyles().length;
      out.styleInfo = getFeatInfo('Archery');

      await pickClass('Ranger');
      out.ranger = { enemy: !!__tile('Favored Enemy'), terrain: !!__tile('Favored Terrain') };
      await __open('Favored Enemy');
      const own = document.querySelector('.cp-custom-input'); own.value = 'Sea hags'; document.querySelector('.cp-custom-add').click(); await wait(10);
      await __done();
      out.ranger.custom = [d._favoredEnemy, __tile('Favored Enemy').querySelector('.db-value').textContent];
      await __open('Favored Enemy');
      out.ranger.customKept = document.querySelector('.cp-custom-list')?.textContent.trim();
      await __cancel();
      await __pick('Favored Terrain', { terrain: ['Forest'] });
      out.ranger.terrainPick = d._favoredTerrain;

      await pickClass('Monk');
      await __open('Tool');
      out.monkGroups = [...document.querySelectorAll('.cp-group')].map(g => g.textContent).join();
      await __tap('tool0', 'Lute');
      await __done();
      out.monk = { categories: d._classToolCategories, needs: __tile('Tool').classList.contains('is-needs'), blocked: /tool|artisan/i.test(Wizard._validateStep() || '') };
      Object.assign(d, { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 });
      await pickClass('Fighter');
      await __fillNeeds(/^Skill/);
      await __pick('Fighting Style', { style: ['Defense'] });
      Wizard.finish(); await wait(1000);
      out.sheet = { feats: CharStore.lv('feats', []).map(f => f.name || f), card: [...document.querySelectorAll('.feat-card-name')].map(x => x.textContent) };
      return out;
    })()`);
    check('race pickers moved to tiles', stepPicks.oldRace === true, String(stepPicks.oldRace));
    check('ability increases: one on each ability, and only those the race allows', stepPicks.halfElf.sets === 1 && stepPicks.halfElf.tokens === 2 && stepPicks.halfElf.chaClosed && stepPicks.halfElf.chaStays && /can't go here/.test(stepPicks.halfElf.chaWhy) && stepPicks.abilitySame && stepPicks.fullStays && /hit points/.test(stepPicks.abilityDetail) && /Dexterity \+1/.test(stepPicks.abilityAfter) && /Constitution \+1/.test(stepPicks.abilityAfter) && stepPicks.reopen === 'dex,con' && stepPicks.abilityValid, JSON.stringify([stepPicks.halfElf, stepPicks.abilitySame, stepPicks.fullStays, stepPicks.abilityDetail, stepPicks.abilityAfter, stepPicks.reopen]));
    check('the sets of bonuses choose the split, and there is no separate switch', stepPicks.split.names.join() === 'Focus on one,Spread them out' && stepPicks.split.onlyControl && stepPicks.split.switched.tokens === 3 && stepPicks.split.switched.cleared, JSON.stringify(stepPicks.split));
    check('tiles show the icon and the full name, with no short summary', stepPicks.split.icons === 6 && stepPicks.split.fullNames === 'Strength,Dexterity,Constitution,Intelligence,Wisdom,Charisma' && stepPicks.split.noSummaries, JSON.stringify(stepPicks.split));
    check('any bonus can be placed first', stepPicks.split.activeFirst && stepPicks.split.pickTheOne && stepPicks.split.chosenToken && stepPicks.split.second, JSON.stringify(stepPicks.split));
    check('a token or a tile takes a bonus back', stepPicks.split.tokenBack && stepPicks.split.tileBack, JSON.stringify(stepPicks.split));
    check('the choice is saved, and reads back', stepPicks.split.saved[0] === 1 && stepPicks.split.saved[1] === 'str,dex,con' && /Strength \+1/.test(stepPicks.split.tile) && stepPicks.split.reopened, JSON.stringify(stepPicks.split));
    check('the explanations name every class that casts with an ability', ['bards', 'paladins', 'sorcerers', 'warlocks'].every(c => new RegExp(c, 'i').test(stepPicks.details.cha)) && ['clerics', 'druids', 'rangers'].every(c => new RegExp(c, 'i').test(stepPicks.details.wis)) && ['artificers', 'wizards'].every(c => new RegExp(c, 'i').test(stepPicks.details.int)), JSON.stringify(stepPicks.details));
    check('a racial tool is chosen from its tile', stepPicks.dwarfTool && stepPicks.dwarfToolAfter.done && stepPicks.dwarfToolAfter.text && stepPicks.dwarfToolAfter.value === "Smith's Tools", JSON.stringify(stepPicks.dwarfToolAfter));
    check('a choice of size is chosen from its tile', stepPicks.size && stepPicks.sizeOptions.length > 1 && stepPicks.sizeAfter[0] === stepPicks.sizeOptions[0] && stepPicks.sizeAfter[1] === stepPicks.sizeOptions[0], JSON.stringify([stepPicks.sizeOptions, stepPicks.sizeAfter]));
    check('class pickers moved to tiles', stepPicks.oldClass === true, String(stepPicks.oldClass));
    check('class skills: required, granted, and swapped cleanly', stepPicks.rogue.skillNeeds && /skill/i.test(stepPicks.rogue.blocked || '') && stepPicks.rogue.prof && stepPicks.rogue.oldSkillGone, JSON.stringify(stepPicks.rogue));
    check('expertise can use a skill a background let you choose', stepPicks.rogue.expertiseHasBg && stepPicks.rogue.expertiseOptions >= 5, JSON.stringify(stepPicks.rogue));
    check('expertise drops a skill no longer held', stepPicks.rogue.expertiseDropped, JSON.stringify(stepPicks.rogue));
    check("changing class takes the last class's skills away", stepPicks.rogueSkillsLeft.length === 0, JSON.stringify(stepPicks.rogueSkillsLeft));
    check('a Fighter chooses a Fighting Style, with explanations', stepPicks.fighter.style && stepPicks.fighter.needs && stepPicks.fighter.options.includes('Archery') && stepPicks.fighter.options.length >= 6 && /ranged/i.test(stepPicks.fighter.detail) && stepPicks.fighter.blocked && stepPicks.fighter.after, JSON.stringify(stepPicks.fighter));
    check('each class gets its own styles', stepPicks.rangerStyles.includes('Archery') && !stepPicks.rangerStyles.includes('Great Weapon Fighting') && stepPicks.anyStyles > 6, JSON.stringify([stepPicks.rangerStyles, stepPicks.anyStyles]));
    check('a style is described like a feat', stepPicks.styleInfo?.category === 'Fighting Style' && /ranged/i.test(stepPicks.styleInfo?.description || ''), JSON.stringify(stepPicks.styleInfo).slice(0, 200));
    check('a Ranger chooses from tiles, or writes their own', stepPicks.ranger.enemy && stepPicks.ranger.terrain && stepPicks.ranger.custom[0] === 'Sea hags' && stepPicks.ranger.custom[1] === 'Sea hags' && /Sea hags/.test(stepPicks.ranger.customKept || '') && stepPicks.ranger.terrainPick === 'Forest', JSON.stringify(stepPicks.ranger));
    check('a Monk chooses a tool or instrument from one list', /Artisan/.test(stepPicks.monkGroups) && /Musical/.test(stepPicks.monkGroups) && stepPicks.monk.categories[0] === 'instrument' && !stepPicks.monk.needs && !stepPicks.monk.blocked, JSON.stringify(stepPicks.monk));
    check('the Fighting Style reaches the sheet, described', stepPicks.sheet.feats.includes('Defense'), JSON.stringify(stepPicks.sheet));
    await dismissPrompts(b);

    // The race, background and class boxes.
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
    const boards = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const out = {};
      location.hash = '#home'; await wait(120);
      document.getElementById('btn-new-char').click(); await wait(220);
      const race = document.getElementById('wiz-race-search');
      const board = () => document.querySelector('.detail-board');
      const traitNames = () => [...board().querySelectorAll('.db-trait-name')].map(t => t.textContent);
      const tile = label => [...board().querySelectorAll('.db-tile')].find(t => t.querySelector('.db-label').textContent === label);
      const tipText = () => { const t = document.getElementById('detail-tip'); return t && !t.hidden ? t.textContent : null; };
      const over = el => el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      const out_ = (el, to) => el.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: to || document.body }));

      race.value = 'Tiefling'; race.dispatchEvent(new Event('change', { bubbles: true })); await wait(80);
      out.beforeLineage = { box: !!board(), hint: document.querySelector('#wiz-race-preview .wiz-hint')?.textContent };
      document.querySelector('.wiz-lineage-row[data-lineage="Zariel"]').click(); await wait(80);
      out.title = board().querySelector('.db-name').textContent.replace(/\s+/g, ' ').trim();
      out.tiles = [...board().querySelectorAll('.db-tile')].map(t => t.querySelector('.db-label').textContent + '=' + t.querySelector('.db-value').textContent);
      out.traits = traitNames();
      out.rungs = [...board().querySelectorAll('.db-rung')].map(r => r.textContent.replace(/\s+/g, ' ').trim());
      out.lore = board().querySelector('.db-lore')?.textContent || '';
      out.colors = !!board().querySelector('.spell-kw-dmg') && !!tile('Speed').querySelector('.spell-kw-dice');
      // On any theme, a colored value doesn't look like a plain one.
      const shade = label => getComputedStyle(tile(label).querySelector('.db-value')).color;
      const lightSaved = document.documentElement.getAttribute('data-theme');
      out.tileShades = {};
      for (const mode of ['dark', 'light']) {
        document.documentElement.setAttribute('data-theme', mode);
        out.tileShades[mode] = [shade('Size'), shade('Speed'), shade('Resistance')];
      }
      if (lightSaved) document.documentElement.setAttribute('data-theme', lightSaved); else document.documentElement.removeAttribute('data-theme');

      const dark = tile('Darkvision');
      over(dark); await wait(20);
      out.hover = tipText();
      const box = document.getElementById('detail-tip').getBoundingClientRect();
      out.onScreen = box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
      out_(dark); await wait(20);
      out.afterOut = tipText();
      dark.focus(); await wait(20);
      out.focus = !!tipText();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(20);
      out.afterEscape = tipText();
      dark.blur();
      dark.click(); await wait(20);
      out.tap = !!tipText();
      document.querySelector('.wiz-title').click(); await wait(20);
      out.tapAway = tipText();

      const rung = board().querySelector('.db-spell');
      over(rung); await wait(20);
      out.spellTip = tipText();
      out_(rung); await wait(10);
      const ladderTitle = board().querySelector('.db-ladder-box .db-trait-name');
      over(ladderTitle); await wait(20);
      out.ladderTip = tipText();
      out_(ladderTitle); await wait(10);
      const term = board().querySelector('.db-trait-text .spell-kw-mech');
      over(term); await wait(20);
      out.term = [term.textContent, tipText()];
      out_(term); await wait(10);

      // Every race, lineage, background and class draws cleanly.
      const d_raceBoardBeforeLineage = () => !document.querySelector('.wiz-lineage-row.selected') && !!document.querySelector('#wiz-race-preview .detail-board');
      const bad = [];
      const checkBoard = name => {
        const b = board();
        const text = b ? b.textContent : '';
        if (!b || /undefined|\[object|NaN/.test(text)) bad.push(name);
        const body = document.getElementById('wizard-body');
        if (body.scrollWidth > body.clientWidth) bad.push(name + ':wide');
        // A card alone in its row, with a gap beside it.
        if (b) {
          const cards = [...b.querySelectorAll('.db-trait')];
          const narrow = cards.filter(c => !c.classList.contains('is-wide'));
          if (narrow.length % 2) bad.push(name + ':gap');
        }
      };
      let drawn = 0;
      for (const name of [...new Set(DndData.races.map(r => r.name))]) {
        race.value = name; race.dispatchEvent(new Event('change', { bubbles: true })); await wait(15);
        if (document.querySelector('.wiz-lineage-row')) {
          if (d_raceBoardBeforeLineage()) bad.push(name + ':box before lineage');
        } else { checkBoard(name); drawn++; }
        for (const row of [...document.querySelectorAll('.wiz-lineage-row')].slice(0, 20)) {
          row.click(); await wait(12);
          checkBoard(name + '/' + row.dataset.lineage); drawn++;
        }
      }
      out.drawn = drawn;
      Wizard.currentStep = Wizard.steps.indexOf('background'); Wizard.renderStep(); await wait(60);
      const bg = document.getElementById('wiz-bg-search');
      for (const o of [...document.querySelectorAll('#bg-list option')].slice(0, 200)) {
        bg.value = o.value; bg.dispatchEvent(new Event('change', { bubbles: true })); await wait(12);
        if (board()) checkBoard('bg:' + o.value);
      }
      bg.value = 'Criminal'; bg.dispatchEvent(new Event('change', { bubbles: true })); await wait(60);
      out.bgTiles = [...board().querySelectorAll('.db-label')].map(x => x.textContent);
      out.bgTraits = traitNames();
      over(tile('Skill Proficiencies')); await wait(20);
      out.bgTip = tipText();
      out_(tile('Skill Proficiencies'));
      out.picker = !!document.querySelector('.wiz-char-count, #wiz-bg-characteristics, .wiz-char-note');

      Wizard.currentStep = Wizard.steps.indexOf('class'); Wizard.renderStep(); await wait(60);
      const cls = document.getElementById('wiz-class-search');
      for (const name of DndData.classes.map(c => c.name)) {
        cls.value = name; cls.dispatchEvent(new Event('change', { bubbles: true })); await wait(20);
        checkBoard('class:' + name);
      }
      cls.value = 'Wizard'; cls.dispatchEvent(new Event('change', { bubbles: true })); await wait(60);
      out.classTiles = [...board().querySelectorAll('.db-tile')].map(t => t.textContent.replace(/\s+/g, ' ').trim());
      over(tile('Hit Die')); await wait(20);
      out.hitDieTip = tipText();
      Wizard.currentStep = Wizard.steps.indexOf('race'); Wizard.renderStep(); await wait(40);
      out.tipClearedByStep = tipText();
      out.bad = bad;
      return out;
    })()`);
    check('no details show until a lineage is picked, and the box then names it', !boards.beforeLineage.box && /Pick a lineage/.test(boards.beforeLineage.hint || '') && boards.title === 'Tiefling: Zariel MTF', JSON.stringify([boards.beforeLineage, boards.title]));
    check('the race box shows its stats as tiles', boards.tiles.join('|') === 'Abilities=STR +1; CHA +2|Size=Medium|Speed=30 ft.|Darkvision=60 ft.|Resistance=Fire|Spell Ability=Charisma', boards.tiles.join('|'));
    check('a lineage\'s spells and trait replace the race\'s', boards.rungs.join('|') === 'Level 1 (cantrip)Thaumaturgy|Level 3Searing Smite|Level 5Branding Smite' && !boards.traits.includes('Infernal Legacy') && boards.traits[0] === 'Legacy of Avernus', JSON.stringify([boards.rungs, boards.traits]));
    check('what a tile says has no card of its own, and flavor sits at the end', !boards.traits.some(t => /^(Size|Age|Darkvision|Speed)$/.test(t)) && /mature/.test(boards.lore), JSON.stringify([boards.traits, boards.lore]));
    check('keywords are colored', boards.colors === true, String(boards.colors));
    check('colored tile values keep their color on light and dark themes', Object.values(boards.tileShades).every(([plain, speed, fire]) => plain !== speed && plain !== fire && speed !== fire), JSON.stringify(boards.tileShades));
    check('hovering a tile explains it, then adds the race\'s own text', /see in the dark/.test(boards.hover || '') && /infernal heritage/.test(boards.hover || ''), boards.hover);
    check('the explanation stays on screen', boards.onScreen === true, String(boards.onScreen));
    check('it goes when the mouse leaves', boards.afterOut === null, String(boards.afterOut));
    check('it works from the keyboard, and Escape closes it', boards.focus === true && boards.afterEscape === null, JSON.stringify([boards.focus, boards.afterEscape]));
    check('a tap shows it and a tap elsewhere hides it', boards.tap === true && boards.tapAway === null, JSON.stringify([boards.tap, boards.tapAway]));
    check('hovering a spell shows the spell', /Thaumaturgy \(Cantrip\)/.test(boards.spellTip || ''), boards.spellTip);
    check('the spell trait\'s full text is behind its title', /Searing Smite/.test(boards.ladderTip || '') && /Charisma/.test(boards.ladderTip || ''), boards.ladderTip);
    check('rules terms in text are explained', /half damage/.test(boards.term[1] || ''), JSON.stringify(boards.term));
    check('every race, lineage, background and class draws cleanly, with no gaps', boards.drawn > 100 && !boards.bad.length, JSON.stringify([boards.drawn, boards.bad.slice(0, 12)]));
    check('background: tiles, feature, and no repeat of the picker', boards.bgTiles.includes('Skill Proficiencies') && boards.bgTiles.includes('Tool Proficiencies') && boards.bgTraits.includes('Feature: Criminal Contact') && !boards.bgTraits.includes('Suggested Characteristics') && /proficiency bonus/.test(boards.bgTip || ''), JSON.stringify([boards.bgTiles, boards.bgTraits, boards.bgTip]));
    check('class: tiles, with spellcasting for casters', boards.classTiles.some(t => t === 'Hit Die d6') && boards.classTiles.some(t => t === 'Spellcasting Intelligence') && boards.classTiles.some(t => t.startsWith('Weapons Dagger')) && /hit points/.test(boards.hitDieTip || ''), JSON.stringify([boards.classTiles.slice(0, 5), boards.hitDieTip]));
    check('changing step clears an open explanation', boards.tipClearedByStep === null, String(boards.tipClearedByStep));
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
    await dismissPrompts(b);

    console.log('\n-- Feats');
    // Every feat: its choices can all be answered, it does something, and taking it back leaves no trace.
    const allFeats = await b.evaluate(String.raw`(() => {
      const out = { total: 0, inert: [], incomplete: [], leftovers: [], thrown: [], empty: [] };
      const char = FeatRules.characterOf({ charClass: 'Fighter', charLevel: 5, str: 16, dex: 14, con: 14, int: 12, wis: 10, cha: 8, classArmorProf: ['light'], skillProf_stealth: true });
      const fill = (feat, chosen) => {
        for (let pass = 0; pass < 4; pass++) {
          FeatRules.getChoices(feat, chosen, char).forEach(c => {
            const open = c.options.filter(o => !o.disabled);
            if (!open.length) out.empty.push(feat.name + ':' + c.key);
            if (!(chosen[c.key] || []).length) chosen[c.key] = open.slice(0, c.count).map(o => o.value);
          });
        }
        return chosen;
      };
      FeatRules.all().forEach(feat => {
        out.total++;
        try {
          const sets = FeatRules.getChoices(feat, {}, char).find(c => c.key === 'set')?.options.filter(o => !o.disabled) || [{ value: null }];
          sets.forEach(set => {
            const chosen = fill(feat, set.value ? { set: [set.value] } : {});
            if (!FeatRules.isComplete(feat, chosen, char)) out.incomplete.push(feat.name);
            const g = FeatRules.grantsOf(feat, chosen);
            const rule = FeatRules.table[feat.name] || {};
            const does = g.ability || Object.values(g).some(v => Array.isArray(v) && v.length) || g.darkvision
              || Object.keys(rule).length || ClassResources.FEAT_RESOURCES[feat.name];
            if (!does) out.inert.push(feat.name);
            const data = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, feats: [], toolProficiencies: ['Lute'], resistances: ['acid'], speed: 30 };
            const before = JSON.stringify(data);
            const get = k => data[k];
            const put = (k, v) => { data[k] = v; };
            const entry = FeatRules.apply({ name: feat.name, choices: chosen }, get, put);
            FeatRules.undo(entry, get, put);
            const clean = JSON.parse(JSON.stringify(data));
            Object.keys(clean).forEach(k => {
              if (clean[k] === false || (Array.isArray(clean[k]) && !clean[k].length && !(k in JSON.parse(before))) || (clean[k] && typeof clean[k] === 'object' && !Array.isArray(clean[k]) && !Object.keys(clean[k]).length)) delete clean[k];
            });
            if (JSON.stringify(clean) !== before) out.leftovers.push(feat.name);
          });
        } catch (e) { out.thrown.push(feat.name + ': ' + e.message); }
      });
      out.unknown = Object.keys(FeatRules.table).filter(n => !FeatRules.find(n));
      out.unknownUses = Object.keys(ClassResources.FEAT_RESOURCES).filter(n => !FeatRules.find(n));
      return out;
    })()`);
    check('all 108 feats are read', allFeats.total === 108 && !allFeats.thrown.length, JSON.stringify(allFeats.thrown).slice(0, 400) + ' total ' + allFeats.total);
    check('every feat does something, or says it is played at the table', !allFeats.inert.length, allFeats.inert.join());
    check('every choice has answers and can be finished', !allFeats.incomplete.length && !allFeats.empty.length, JSON.stringify([allFeats.incomplete, allFeats.empty]).slice(0, 400));
    check('taking a feat back leaves no trace', !allFeats.leftovers.length, allFeats.leftovers.join());
    check('feat tables only name real feats', !allFeats.unknown.length && !allFeats.unknownUses.length, JSON.stringify([allFeats.unknown, allFeats.unknownUses]));

    const prereqs = await b.evaluate(String.raw`(() => {
      const base = { charClass: 'Fighter', charLevel: 1, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
      const check = (name, data) => { const r = FeatRules.checkPrereqs(FeatRules.find(name), FeatRules.characterOf({ ...base, ...data })); return { met: r.met, text: r.text, note: r.note }; };
      return {
        grapplerNo: check('Grappler', {}), grapplerYes: check('Grappler', { str: 13 }),
        ritual: check('Ritual Caster', { wis: 13 }),
        drowHalf: check('Drow High Magic', { charRace: 'Half-Elf', charSubrace: 'Drow' }),
        drowElf: check('Drow High Magic', { charRace: 'Elf', charSubrace: 'Drow' }),
        accuracyHalf: check('Elven Accuracy', { charRace: 'Half-Elf' }),
        squat: check('Squat Nimbleness', { charRace: 'Halfling' }), squatNo: check('Squat Nimbleness', { charRace: 'Human' }),
        heavyNo: check('Heavily Armored', {}), heavyYes: check('Heavily Armored', { classArmorProf: ['light', 'medium'] }),
        warNo: check('War Caster', {}), warYes: check('War Caster', { charClass: 'Wizard' }),
        adeptNo: check('Eldritch Adept', {}), adeptYes: check('Eldritch Adept', { charClass: 'Sorcerer' }),
        ember: check('Ember of the Fire Giant', { charLevel: 4, feats: [{ name: 'Strike of the Giants', choices: { set: ['Frost Strike'] } }] }),
        emberYes: check('Ember of the Fire Giant', { charLevel: 4, feats: [{ name: 'Strike of the Giants', choices: { set: ['Fire Strike'] } }] }),
        emberLow: check('Ember of the Fire Giant', { charLevel: 3, feats: [{ name: 'Strike of the Giants', choices: { set: ['Fire Strike'] } }] }),
        scion: check('Scion of the Outer Planes', {}),
        tough: check('Tough', {}),
      };
    })()`);
    check('an unmet score closes a feat, with a short reason', !prereqs.grapplerNo.met && prereqs.grapplerNo.text === 'Requires Strength 13', JSON.stringify(prereqs.grapplerNo));
    check('a met score opens it', prereqs.grapplerYes.met && prereqs.ritual.met, JSON.stringify([prereqs.grapplerYes, prereqs.ritual]));
    check('a Half-Elf is not an Elf, unless the feat says so', !prereqs.drowHalf.met && prereqs.drowElf.met && prereqs.accuracyHalf.met, JSON.stringify([prereqs.drowHalf, prereqs.drowElf, prereqs.accuracyHalf]));
    check('a Small race is recognised', prereqs.squat.met && !prereqs.squatNo.met, JSON.stringify([prereqs.squat, prereqs.squatNo]));
    check('armor proficiency is checked', !prereqs.heavyNo.met && prereqs.heavyYes.met && /Medium armor/.test(prereqs.heavyNo.text), JSON.stringify([prereqs.heavyNo, prereqs.heavyYes]));
    check('spellcasting is checked', !prereqs.warNo.met && prereqs.warYes.met && !prereqs.adeptNo.met && prereqs.adeptYes.met, JSON.stringify([prereqs.warNo, prereqs.warYes, prereqs.adeptNo, prereqs.adeptYes]));
    check('a feat that needs another feat checks the choice and level', !prereqs.ember.met && prereqs.emberYes.met && !prereqs.emberLow.met, JSON.stringify([prereqs.ember, prereqs.emberYes, prereqs.emberLow]));
    check('a campaign is a note and never closes a feat', prereqs.scion.met && /Planescape/.test(prereqs.scion.note), JSON.stringify(prereqs.scion));
    check('no prerequisite, no text', prereqs.tough.met && !prereqs.tough.text, JSON.stringify(prereqs.tough));

    // The sheet: real clicks through the window.
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', str: 16, dex: 14, con: 14, int: 10, wis: 10, cha: 10, hpMax: 40, hpCurrent: 40, speed: 30, classArmorProf: ['light', 'medium', 'heavy', 'shields'], classWeaponProf: ['simple', 'martial'], skillProf_stealth: true });
    const sheetFeats = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const out = {};
      const open = async () => { document.getElementById('btn-add-feat').click(); await wait(60); };
      const row = name => document.querySelector('.feat-opts-overlay .feat-row[data-feat="' + name + '"]');
      const take = async (name, picks = {}) => {
        await open();
        row(name).click(); await wait(40);
        for (const [key, values] of Object.entries(picks)) {
          for (let i = 0; i < values.length; i++) {
            const sel = document.querySelector('.feat-opts-overlay .feat-choice-select[data-key="' + key + '"][data-slot="' + i + '"]');
            sel.value = values[i]; sel.dispatchEvent(new Event('change', { bubbles: true })); await wait(20);
          }
        }
        const ok = document.querySelector('.feat-modal-confirm');
        const wasOpen = !ok.disabled;
        ok.click(); await wait(80);
        return wasOpen;
      };
      await open();
      const locked = row('Ritual Caster');
      out.locked = { greyed: locked.classList.contains('is-locked'), why: locked.querySelector('.feat-row-req')?.textContent };
      locked.click(); await wait(20);
      out.locked.noChoice = !document.querySelector('.feat-opts-overlay .feat-detail');
      const list = [...document.querySelectorAll('.feat-opts-overlay .feat-row')];
      out.order = list.findIndex(r => r.classList.contains('is-locked')) > list.findIndex(r => r.dataset.feat === 'Tough');
      const search = document.querySelector('.feat-opts-overlay .feat-picker-search');
      search.value = 'tough'; search.dispatchEvent(new Event('input')); await wait(20);
      out.search = document.querySelectorAll('.feat-opts-overlay .feat-row').length;
      search.value = ''; search.dispatchEvent(new Event('input')); await wait(20);
      const override = document.querySelector('.feat-opts-overlay .feat-picker-override input'); override.click(); await wait(20);
      out.override = !row('Ritual Caster').classList.contains('is-locked');
      document.querySelector('.feat-modal-cancel').click(); await wait(20);

      out.resilient = await take('Resilient', { ability: ['wis'] });
      out.resilientFx = { wis: CharStore.lv('wis'), input: document.getElementById('wis').value, save: CharStore.lv('saveProf_wis') };
      await take('Tough');
      out.tough = { max: CharStore.lv('hpMax'), cur: CharStore.lv('hpCurrent') };
      await take('Mobile');
      out.mobile = { el: document.getElementById('speed-effective')?.textContent, base: CharStore.lv('speed') };
      await take('Observant', { ability: ['int'] });
      out.passive = document.getElementById('passivePerception').textContent;
      await take('Skill Expert', { ability: ['str'], skills: ['arcana'], expertise: ['arcana'] });
      out.expert = { prof: CharStore.lv('skillProf_arcana'), exp: CharStore.lv('skillExpert_arcana') };
      await take('Linguist', { languages: ['Giant', 'Orc', 'Sylvan'] });
      out.lang = document.getElementById('profLanguages').value;
      await take('Fey Touched', { ability: ['cha'], spells0: ['Bless'] });
      out.fey = { spells: CharStore.lv('charSpells', []).filter(s => s.featSource === 'Fey Touched').map(s => s.name + ':' + s.featSpellAbility), res: CharStore.lv('resources', []).filter(r => r.name.startsWith('Fey Touched')).map(r => r.name + ':' + r.max + r.refresh) };
      await take('Magic Initiate', { set: ['Wizard Spells'], spells0: ['Light', 'Mage Hand'], spells1: ['Shield'] });
      out.mi = CharStore.lv('charSpells', []).filter(s => s.featSource === 'Magic Initiate').map(s => s.name + ':' + s.featSpellAbility);
      await take('Heavy Armor Master');
      out.ham = CharStore.lv('str');
      await take('Martial Adept', { options: ['Ambush', 'Bait and Switch'] });
      out.ma = CharStore.lv('resources', []).some(r => r.name === 'Martial Adept: Superiority Die');
      await take('Tavern Brawler', { ability: ['str'] });
      out.brawler = CharStore.lv('attacks', []).map(a => a.name);
      out.names = [...document.querySelectorAll('.feat-card-name')].map(x => x.textContent);
      out.stuck = !!document.querySelector('.feat-opts-overlay');

      // Changing choices swaps what was given.
      const card = [...document.querySelectorAll('.feat-card')].find(c => c.textContent.includes('Resilient'));
      if (!card) return out;
      card.querySelector('.feat-spell-edit-btn').click(); await wait(50);
      const sel = document.querySelector('.feat-opts-overlay .feat-choice-select[data-key="ability"]');
      sel.value = 'int'; sel.dispatchEvent(new Event('change', { bubbles: true })); await wait(20);
      document.querySelector('.feat-modal-confirm').click(); await wait(80);
      out.edit = { wis: CharStore.lv('wis'), int: CharStore.lv('int'), wisSave: CharStore.lv('saveProf_wis'), intSave: CharStore.lv('saveProf_int') };

      // Removing a feat gives everything back.
      const remove = async name => {
        [...document.querySelectorAll('.feat-card')].find(c => c.querySelector('.feat-card-name').textContent === name).querySelector('.feat-card-del').click();
        await wait(80);
      };
      await remove('Tough');
      await remove('Mobile');
      await remove('Fey Touched');
      await remove('Skill Expert');
      await remove('Linguist');
      await remove('Tavern Brawler');
      out.removed = {
        hp: CharStore.lv('hpMax'), speed: !!document.getElementById('speed-effective'),
        fey: CharStore.lv('charSpells', []).some(s => s.featSource === 'Fey Touched'),
        feyRes: CharStore.lv('resources', []).some(r => r.name.startsWith('Fey Touched')),
        cha: CharStore.lv('cha'), arcana: !!CharStore.lv('skillProf_arcana'), stealth: !!CharStore.lv('skillProf_stealth'),
        lang: /Giant/.test(document.getElementById('profLanguages').value),
        attacks: CharStore.lv('attacks', []).length,
      };
      return out;
    })()`);
    check('every feat taken shows a card', sheetFeats.names?.length === 11 && !sheetFeats.stuck, JSON.stringify(sheetFeats).slice(0, 700));
    check('a closed feat is greyed, says why, and can\'t be picked', sheetFeats.locked.greyed && /Intelligence 13 or Wisdom 13/.test(sheetFeats.locked.why || '') && sheetFeats.locked.noChoice, JSON.stringify(sheetFeats.locked));
    check('open feats list first, and search works', sheetFeats.order && sheetFeats.search === 1, JSON.stringify([sheetFeats.order, sheetFeats.search]));
    check('the sheet can ignore prerequisites', sheetFeats.override === true, String(sheetFeats.override));
    check('Resilient: +1 and the matching save', sheetFeats.resilient && sheetFeats.resilientFx.wis == 11 && sheetFeats.resilientFx.input == 11 && sheetFeats.resilientFx.save === true, JSON.stringify(sheetFeats.resilientFx));
    check('Tough: +2 per level', sheetFeats.tough.max == 50 && sheetFeats.tough.cur == 50, JSON.stringify(sheetFeats.tough));
    check('Mobile: speed shown with the bonus, base untouched', /40/.test(sheetFeats.mobile.el || '') && sheetFeats.mobile.base == 30, JSON.stringify(sheetFeats.mobile));
    check('Observant: +5 passive Perception', sheetFeats.passive == 15, sheetFeats.passive);
    check('Skill Expert: proficiency and expertise', sheetFeats.expert.prof === true && sheetFeats.expert.exp === true, JSON.stringify(sheetFeats.expert));
    check('Linguist: languages reach the sheet', /Giant/.test(sheetFeats.lang) && /Sylvan/.test(sheetFeats.lang), sheetFeats.lang);
    check('Fey Touched: both spells, the raised ability, one use each', sheetFeats.fey.spells.join() === 'Misty Step:cha,Bless:cha' && sheetFeats.fey.res.length === 2, JSON.stringify(sheetFeats.fey));
    check('Magic Initiate: the spells of the chosen list, with its ability', sheetFeats.mi.join() === 'Light:int,Mage Hand:int,Shield:int', sheetFeats.mi.join());
    check('a feat with a fixed bonus applies it (16, +1 Skill Expert, +1 here)', sheetFeats.ham == 18, String(sheetFeats.ham));
    check('Martial Adept: its die', sheetFeats.ma === true, String(sheetFeats.ma));
    check('Tavern Brawler: its attack', sheetFeats.brawler.some(a => /Tavern Brawler/.test(a)), sheetFeats.brawler.join());
    check('changing a choice moves what it gave', sheetFeats.edit.wis == 10 && sheetFeats.edit.int == 13 && !sheetFeats.edit.wisSave && sheetFeats.edit.intSave === true, JSON.stringify(sheetFeats.edit));
    const gone = sheetFeats.removed;
    check('removing a feat gives everything back, and only that', gone.hp == 40 && !gone.speed && !gone.fey && !gone.feyRes && gone.cha == 10 && !gone.arcana && gone.stealth && !gone.lang && gone.attacks === 0, JSON.stringify(gone));

    // Bonuses the sheet works out, and lists read from other data.
    await openFixture(b, { charClass: 'Wizard', charLevel: '4', dex: 14, con: 12, str: 10, charRace: 'Dragonborn', charSubrace: 'Standard', hpMax: 20, hpCurrent: 20 });
    const worked = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const out = {};
      Sheet.addFeat({ name: 'Dragon Hide', choices: { ability: ['con'] } }); await wait(60);
      out.ac = document.getElementById('armorClass').value;
      out.attacks = CharStore.lv('attacks', []).map(a => a.name);
      Sheet.addFeat({ name: 'Keenness of the Stone Giant', choices: { ability: ['str'] } }); await wait(60);
      out.uses = CharStore.lv('resources', []).find(r => r.name === 'Keenness of the Stone Giant: Stone Throw')?.max;
      const options = (name, data) => FeatRules.getChoices(FeatRules.find(name), {}, FeatRules.characterOf(data)).find(c => c.key === 'options').options;
      out.invocations = options('Eldritch Adept', { charClass: 'Sorcerer', charLevel: 4 }).filter(o => !o.disabled).length;
      out.invocationReason = options('Eldritch Adept', { charClass: 'Sorcerer', charLevel: 4 }).find(o => o.disabled)?.reason;
      out.maneuvers = options('Martial Adept', { charClass: 'Fighter', charLevel: 4 }).length;
      out.metamagic = options('Metamagic Adept', { charClass: 'Sorcerer', charLevel: 4 }).length;
      out.rituals = FeatRules.spellPool({ filter: 'level=1|class=Wizard|components & miscellaneous=ritual' }).map(s => s.name);
      out.attackCantrips = FeatRules.spellPool({ filter: 'level=0|class=Wizard|spell attack=m;r;o' }).map(s => s.name);
      out.clericSniper = FeatRules.getChoices(FeatRules.find('Spell Sniper'), {}, FeatRules.characterOf({ charClass: 'Wizard', charLevel: 4 })).find(c => c.key === 'set').options.find(o => o.value === 'Cleric Spells');
      const weapons = FeatRules.getChoices(FeatRules.find('Weapon Master'), {}, FeatRules.characterOf({ charClass: 'Wizard', charLevel: 4, classWeaponProf: ['daggers'] })).find(c => c.key === 'weapons').options;
      out.weapons = weapons.length;
      out.greatsword = weapons.some(o => o.value === 'Greatsword');
      return out;
    })()`);
    check('Dragon Hide: 13 + Dex with no armor, and claws', worked.ac == 15 && worked.attacks.includes('Claws'), JSON.stringify([worked.ac, worked.attacks]));
    check('uses follow the proficiency bonus', worked.uses === 2, String(worked.uses));
    check('invocations with a prerequisite are closed to a non-warlock', worked.invocations > 5 && !!worked.invocationReason, JSON.stringify([worked.invocations, worked.invocationReason]));
    check('maneuvers and Metamagic list in full', worked.maneuvers >= 16 && worked.metamagic >= 8, JSON.stringify([worked.maneuvers, worked.metamagic]));
    check('ritual and attack spell filters work', worked.rituals.includes('Find Familiar') && !worked.rituals.includes('Magic Missile') && worked.attackCantrips.includes('Fire Bolt') && !worked.attackCantrips.includes('Light'), JSON.stringify([worked.rituals, worked.attackCantrips]).slice(0, 300));
    check('a list with nothing that fits is closed', worked.clericSniper?.disabled === true, JSON.stringify(worked.clericSniper));
    check('Weapon Master lists real weapons', worked.weapons >= 37 && worked.greatsword, String(worked.weapons));

    // Speed and hit points from custom items.
    await openFixture(b, { charClass: 'Fighter', charLevel: '5', speed: 30, hpMax: 40, hpCurrent: 25, inventory: [
      { name: 'Boots', qty: 1, category: 'gear', active: true, effects: { speed: 10 } },
      { name: 'Amulet', qty: 1, category: 'gear', reqAttune: true, attuned: false, effects: { hpMax: 10 } },
    ] });
    const itemBonuses = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const out = {};
      const shown = () => document.getElementById('speed-effective')?.textContent;
      const hp = () => [CharStore.lv('hpMax'), CharStore.lv('hpCurrent'), document.getElementById('hpMax').value];
      const setItem = fn => { const inv = CharStore.lv('inventory', []); fn(inv); CharStore.sv('inventory', inv); Sheet.recalcAll(); };
      Sheet.recalcAll(); await wait(30);
      out.speedOn = shown();
      out.base = CharStore.lv('speed');
      out.hpOff = hp();
      setItem(inv => { inv[1].attuned = true; }); await wait(30);
      out.hpOn = hp();
      out.tip = document.getElementById('hpMax').title;
      Sheet.recalcAll(); Sheet.recalcAll(); await wait(30);
      out.hpAgain = hp();
      CharStore.sv('hpCurrent', 50); setItem(inv => { inv[1].attuned = false; }); await wait(30);
      out.hpOffAgain = hp();
      setItem(inv => { inv[0].active = false; }); await wait(30);
      out.speedOff = shown() || null;
      return out;
    })()`);
    check('an item adds to speed, base untouched', /40/.test(itemBonuses.speedOn || '') && itemBonuses.base == 30 && itemBonuses.speedOff === null, JSON.stringify(itemBonuses));
    check('an item adds to the hit point maximum, once, without healing', itemBonuses.hpOff[0] == 40 && itemBonuses.hpOn[0] == 50 && itemBonuses.hpOn[1] == 25 && itemBonuses.hpOn[2] == 50 && itemBonuses.hpAgain[0] == 50 && /Amulet/.test(itemBonuses.tip), JSON.stringify(itemBonuses));
    check('taking it off lowers the maximum and caps current hit points', itemBonuses.hpOffAgain[0] == 40 && itemBonuses.hpOffAgain[1] == 40, JSON.stringify(itemBonuses.hpOffAgain));

    // A respec keeps what an item gained since adds to hit points, and has Tough's for that level.
    await openFixture(b, { charClass: 'Fighter', charSubclass: 'Champion', charLevel: '4', con: 10, speed: 30, hpMethod: 'fixed', hpMax: 28, hpCurrent: 28 });
    const dropped = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      Sheet.addFeat('Tough'); await wait(60);
      LevelUp.open(); await wait(400);
      document.getElementById('levelup-confirm').click(); await wait(900);
      const up = CharStore.lv('hpMax');
      const inv = CharStore.lv('inventory') || [];
      inv.push({ name: 'Amulet', qty: 1, category: 'gear', active: true, effects: { hpMax: 10 } });
      CharStore.sv('inventory', inv); Sheet.recalcAll(); await wait(60);
      const withItem = CharStore.lv('hpMax');
      CharStore.sv('hpCurrent', withItem);
      Sheet._openResetCreationModal(); Sheet._pickRespecPoint(4); Sheet._confirmResetCreation(); await wait(600);
      return { up, withItem, after: CharStore.lv('hpMax'), cur: CharStore.lv('hpCurrent'), shown: document.getElementById('hpMax').value, level: CharStore.lv('charLevel'), tough: CharStore.lv('featHpBonus'), item: CharStore.lv('itemHpBonus') };
    })()`);
    await dismissPrompts(b);
    // 10 at level 1 + 6 x 3 levels = 28, + 8 from Tough at level 4, + 10 from the item gained since.
    check('a respec keeps the hit points an item adds, and Tough\'s at that level', dropped.up == 44 && dropped.withItem == 54 && dropped.level == 4 && dropped.after == 46 && dropped.cur == 46 && dropped.shown == 46 && dropped.tough == 8 && dropped.item == 10, JSON.stringify(dropped));

    // A repeatable feat, and the wizard's step.
    await openFixture(b, { charClass: 'Wizard', charLevel: '5', int: 16, hpMax: 30, hpCurrent: 30 });
    const repeat = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      Sheet.addFeat({ name: 'Elemental Adept', choices: { damage: ['Fire'] } });
      await wait(40);
      document.getElementById('btn-add-feat').click(); await wait(60);
      const row = document.querySelector('.feat-opts-overlay .feat-row[data-feat="Elemental Adept"]');
      const open = !row.classList.contains('is-locked');
      row.click(); await wait(30);
      const sel = document.querySelector('.feat-opts-overlay .feat-choice-select[data-key="damage"]');
      const fire = [...sel.options].find(o => o.value === 'Fire');
      const out = { open, fireClosed: fire.disabled, label: fire.textContent };
      sel.value = 'Cold'; sel.dispatchEvent(new Event('change', { bubbles: true })); await wait(20);
      document.querySelector('.feat-modal-confirm').click(); await wait(60);
      out.count = CharStore.lv('feats', []).filter(f => f.name === 'Elemental Adept').length;
      return out;
    })()`);
    check('Elemental Adept can be taken again, with a different type', repeat.open && repeat.fireClosed && repeat.count === 2, JSON.stringify(repeat));

    const flow = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const out = {};
      location.hash = '#home'; await wait(150);
      document.getElementById('btn-new-char').click(); await wait(250);
      const d = Wizard.draft;
      const labels = () => [...document.querySelectorAll('#wizard-progress .wiz-step-label')].map(x => x.textContent);
      out.hiddenAtStart = !labels().includes('Feat');
      const race = document.getElementById('wiz-race-search');
      race.value = 'Human'; race.dispatchEvent(new Event('change', { bubbles: true })); await wait(60);
      document.querySelector('.wiz-lineage-row[data-lineage="Variant"]').click(); await wait(40);
      out.shown = labels().includes('Feat');
      Object.assign(d, { str: 8, dex: 14, con: 13, int: 12, wis: 10, cha: 15, _raceAbilityPicks: ['con', 'cha'], _raceSkillChoices: ['stealth'], charClass: 'Fighter' });
      Wizard.currentStep = Wizard.steps.indexOf('abilities');
      Wizard._doNext(); await wait(70);
      out.step = Wizard.steps[Wizard.currentStep];
      out.needsFeat = Wizard._validateStep();
      const row = name => document.querySelector('#wiz-feat-picker .feat-row[data-feat="' + name + '"]');
      out.grappler = { locked: row('Grappler').classList.contains('is-locked'), why: row('Grappler').querySelector('.feat-row-req')?.textContent };
      out.overrideOffered = !!document.querySelector('#wiz-feat-picker .feat-picker-override');
      // Charisma 15 + 1 from the race: Inspiring Leader is open.
      out.leader = !row('Inspiring Leader').classList.contains('is-locked');
      row('Resilient').click(); await wait(40);
      out.needsChoice = Wizard._validateStep();
      const sel = document.querySelector('#wiz-feat-choices .feat-choice-select[data-key="ability"]');
      sel.value = 'con'; sel.dispatchEvent(new Event('change', { bubbles: true })); await wait(20);
      out.done = Wizard._validateStep();
      Wizard._doNext(); await wait(70);
      out.after = Wizard.steps[Wizard.currentStep];
      Wizard.back(); await wait(70);
      out.backTo = Wizard.steps[Wizard.currentStep];
      out.keeps = document.querySelector('#wiz-feat-picker .feat-row.is-selected')?.dataset.feat;
      out.keptChoice = document.querySelector('#wiz-feat-choices .feat-choice-select[data-key="ability"]')?.value;
      return out;
    })()`);
    check('the Feat step only shows for those who get one', flow.hiddenAtStart && flow.shown, JSON.stringify([flow.hiddenAtStart, flow.shown]));
    check('it follows Abilities and is required', flow.step === 'feat' && /feat/i.test(flow.needsFeat || ''), JSON.stringify([flow.step, flow.needsFeat]));
    check('greyed feats use the real scores, with racial bonuses', flow.grappler.locked && /Strength 13/.test(flow.grappler.why || '') && flow.leader, JSON.stringify([flow.grappler, flow.leader]));
    check('the wizard offers no way round a prerequisite', !flow.overrideOffered, String(flow.overrideOffered));
    check("a feat's choices must be made", /choices/.test(flow.needsChoice || '') && !flow.done, JSON.stringify([flow.needsChoice, flow.done]));
    check('moving on and back keeps the feat', flow.after === 'equipment' && flow.backTo === 'feat' && flow.keeps === 'Resilient' && flow.keptChoice === 'con', JSON.stringify(flow));
    const skipped = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      location.hash = '#home'; await wait(150);
      document.getElementById('btn-new-char').click(); await wait(250);
      const race = document.getElementById('wiz-race-search');
      race.value = 'Dwarf'; race.dispatchEvent(new Event('change', { bubbles: true })); await wait(60);
      document.querySelector('.wiz-lineage-row[data-lineage="Hill"]').click(); await wait(40);
      Wizard.currentStep = Wizard.steps.indexOf('abilities');
      Wizard._doNext(); await wait(70);
      const forward = Wizard.steps[Wizard.currentStep];
      Wizard.back(); await wait(70);
      return { forward, back: Wizard.steps[Wizard.currentStep] };
    })()`);
    check('others go straight past it, both ways', skipped.forward === 'equipment' && skipped.back === 'abilities', JSON.stringify(skipped));
    await dismissPrompts(b);
    const fromWizard = await callWizard(b, { race: 'Human', lineage: 'Variant', bg: 'Hermit', cls: 'Fighter', abilityPicks: ['con', 'dex'], raceSkills: ['stealth'], feat: 'Resilient', featChoices: { ability: ['wis'] } });
    const wizardSheet = await b.evaluate("({ save: CharStore.lv('saveProf_wis'), wis: CharStore.lv('wis'), feats: CharStore.lv('feats', []), keep: CharStore.lv('skillProf_stealth') })");
    check("the wizard's feat reaches the sheet with all it gives", wizardSheet.save === true && JSON.stringify(wizardSheet.feats).includes('Resilient') && wizardSheet.keep === true, JSON.stringify([wizardSheet, fromWizard.blocked]));
    await dismissPrompts(b);

    // A level up.
    await openFixture(b, { charClass: 'Fighter', charSubclass: 'Champion', charLevel: '7', str: 14, con: 14, wis: 10, cha: 10, hpMax: 60, hpCurrent: 60, classArmorProf: ['light', 'medium', 'heavy', 'shields'] });
    const leveled = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const out = {};
      Sheet.addFeat('Tough'); await wait(40);
      out.toughBefore = CharStore.lv('hpMax');
      LevelUp.open(); await wait(400);
      const sec = document.getElementById('lu-asi-section-8');
      out.hasSection = !!sec;
      if (!sec) return out;
      sec.querySelector('input[value="feat"]').click(); await wait(100);
      const row = name => sec.querySelector('.feat-row[data-feat="' + name + '"]');
      out.locked = row('Grappler').classList.contains('is-locked') === false;
      out.toughHeld = row('Tough').classList.contains('is-locked');
      out.lockedLeader = row('Inspiring Leader').classList.contains('is-locked');
      row('Resilient').click(); await wait(40);
      const sel = sec.querySelector('.feat-choice-select[data-key="ability"]');
      sel.value = 'wis'; sel.dispatchEvent(new Event('change', { bubbles: true })); await wait(30);
      out.pendingAbility = LevelUp._pending[8].asi.featAbility;
      out.score = LevelUp._getPendingScore('wis', 9);
      return out;
    })()`);
    check('level up: the same list, with real scores', leveled.hasSection && leveled.locked && leveled.lockedLeader, JSON.stringify(leveled));
    check('level up: a pending feat counts toward later scores', leveled.pendingAbility === 'wis' && leveled.score === 11, JSON.stringify(leveled));
    b.dialogs.length = 0;
    const committed = await b.evaluate(String.raw`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      document.querySelector('#levelup-confirm')?.click(); await wait(500);
      return { hp: CharStore.lv('hpMax'), bonus: CharStore.lv('featHpBonus'), wis: CharStore.lv('wis'), save: CharStore.lv('saveProf_wis'), level: CharStore.lv('charLevel'), feats: CharStore.lv('feats', []).map(f => f.name || f) };
    })()`);
    check('level up: the feat lands, and Tough grows with the level', committed.level == 8 && committed.wis == 11 && committed.save === true && committed.bonus == 16 && committed.feats.includes('Resilient'), JSON.stringify([committed, b.dialogs]));
    await b.evaluate("document.getElementById('levelup-cancel')?.click()");

    check('no uncaught errors', b.errors.length === 0, b.errors.slice(0, 3).join(' | ').slice(0, 500));
  } finally {
    await b.close();
  }
}

// The combat hotbar: its slots for each class, the turn, a fight's first turn, its look at each
// size, Haste, and its own window.
async function hotbarProfile() {
  const b = await launch(9346);
  try {
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 950, deviceScaleFactor: 1, mobile: false });
    console.log('\n-- Hotbar');
    check('data finishes loading', await b.load());
    console.log("\n-- Hotbar: a fighter and a wizard");
    {
    const sword = { itemId: 'w1', name: 'Longsword', category: 'weapon', damage: '1d8 slashing', qty: 1, equipped: true };
    const bow = { itemId: 'w3', name: 'Longbow', category: 'weapon', damage: '1d8 piercing', qty: 1 };
    check('fighter sheet opens', await openFixture(b, {
      charClass: 'Fighter', charLevel: '5', charSubclass: 'Champion', str: 16, dex: 14,
      inventory: [sword, bow, { itemId: 'p1', name: 'Potion of Healing', category: 'gear', typeCode: 'P', qty: 2 }],
      attacks: [{ name: 'Longsword', ability: 'str', prof: true, damageDice: '1d8', damageType: 'Slashing' }, { name: 'Longbow', ability: 'dex', prof: true, damageDice: '1d8', damageType: 'Piercing' }],
    }));
    await b.evaluate(`document.getElementById('btn-hotbar').click()`); await sleep(400);
    const state = () => b.evaluate(`(() => {
      const el = document.getElementById('hotbar');
      const tiles = [...el.querySelectorAll('.hb-tile')].map(t => ({ key: t.dataset.key, group: t.closest('.hb-group').dataset.group, cls: t.className.replace('hb-tile ', ''), corner: t.querySelector('.hb-tile-corner')?.textContent || '', badge: t.querySelector('.hb-tile-badge')?.textContent || '' }));
      return { shown: !el.hidden && el.offsetHeight > 0, tiles, econ: el.querySelector('.hb-econ').textContent.replace(/\\s+/g, ' ').trim(), info: el.querySelector('.hb-info').textContent.replace(/\\s+/g, ' ').trim().slice(0, 300), pressed: document.getElementById('btn-hotbar').getAttribute('aria-pressed'), tab: document.querySelector('.tab.active')?.dataset.tab };
    })()`);
    let s = await state();
    check('the hotbar opens over the sheet, and the page stays on its tab', s.shown && s.pressed === 'true' && s.tab === 'main', JSON.stringify({ shown: s.shown, pressed: s.pressed, tab: s.tab }));
    // Attack with the longsword: the Attack action, two attacks with Extra Attack.
    await b.evaluate(`document.querySelector('.hb-tile[data-key^="atk:0"]').click()`); await sleep(300);
    s = await state();
    check('attacking takes the Attack action, with one attack left', /1 attack left/.test(s.econ), s.econ);
    check('a roll toast shows', await b.evaluate(`!!document.querySelector('.roll-toast')`));
    await b.evaluate(`document.querySelector('.hb-result [data-hb-act="0"]')?.click()`); await sleep(300);
    check('damage rolls from the pane', await b.evaluate(`/Damage/.test(document.querySelector('.roll-toast .roll-toast-label')?.textContent || '') || !!document.querySelector('.dmg-breakdown, .choice-overlay')`));
    await b.evaluate(`document.querySelector('.hb-tile[data-key^="atk:1"]').click()`); await sleep(300);
    s = await state();
    check('second attack uses the last one', !/attack left/.test(s.econ) && s.tiles.find(t => t.key.startsWith('atk:0')).cls.includes('is-spent'), s.econ);
    const surge = s.tiles.find(t => t.key === 'feat:Action Surge');
    check('Action Surge is a free tile with its uses', !!surge && surge.group === 'free', JSON.stringify(surge));
    await b.evaluate(`document.querySelector('.hb-tile[data-key="feat:Action Surge"]').click()`); await sleep(300);
    s = await state();
    check('Action Surge gives back an action', !s.tiles.find(t => t.key.startsWith('atk:0')).cls.includes('is-spent'), s.econ);
    const sw = s.tiles.find(t => t.key === 'feat:Second Wind');
    check('Second Wind is a bonus action', sw?.group === 'bonus', JSON.stringify(sw));
    await b.evaluate(`document.querySelector('.hb-newturn').click()`); await sleep(200);
    s = await state();
    check('New turn brings it all back', /Turn 2/.test(await b.evaluate(`document.querySelector('.hb-turn-no').textContent`)) && !s.tiles.some(t => t.cls.includes('is-spent')), s.econ);

    // Wizard
    check('wizard sheet opens', await openFixture(b, {
      charClass: 'Wizard', charLevel: '5', spellcastingAbility: 'int', int: 16, dex: 14, slotMax_1: 4, slotMax_2: 3, slotMax_3: 2,
      charSpells: [{ name: 'Fire Bolt', level: 0 }, { name: 'Magic Missile', level: 1, prepared: true }, { name: 'Shield', level: 1, prepared: true }, { name: 'Misty Step', level: 2, prepared: true }, { name: 'Fireball', level: 3, prepared: true }, { name: 'Detect Magic', level: 1, prepared: true }],
    }));
    await sleep(500);
    s = await state();
    check('the hotbar opens again with the next sheet', s.shown, JSON.stringify(s.shown));
    const g = k => s.tiles.find(t => t.key === 'spell:' + k)?.group;
    check('spells sit by what they take', g('Fire Bolt') === 'action' && g('Shield') === 'reaction' && g('Misty Step') === 'bonus' && g('Detect Magic') === 'action', [g('Fire Bolt'), g('Shield'), g('Misty Step'), g('Detect Magic')].join());
    // Cast Misty Step with a slot, through the spell window.
    await b.evaluate(`document.querySelector('.hb-tile[data-key="spell:Misty Step"]').click()`); await sleep(400);
    check('the spell window opens', await b.evaluate(`!!document.querySelector('.spell-popup')`));
    await b.evaluate(`(p => { const c = p.querySelector('[data-cast="2"]') || p.querySelector('[data-pick="2"]'); c?.click(); p.querySelector('[data-cast="2"]')?.click(); })(document.querySelector('.spell-popup'))`); await sleep(400);
    const castText = await b.evaluate(`document.querySelector('.spell-popup .sp-status')?.textContent || document.querySelector('.spell-popup .sp-cast')?.textContent.slice(0, 200)`);
    await b.evaluate(`SpellPopup.close()`); await sleep(300);
    s = await state();
    const mm = s.tiles.find(t => t.key === 'spell:Magic Missile');
    check('after a bonus-action spell, a levelled action spell is marked', mm?.cls.includes('is-blocked'), JSON.stringify(mm));
    check('bonus action shows used', /Bonus/.test(s.econ) && s.tiles.find(t => t.key === 'spell:Misty Step')?.cls.includes('is-spent'), s.econ);
    await b.evaluate(`document.querySelector('.hb-tile[data-key="spell:Magic Missile"]').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`); await sleep(150);
    s = await state();
    // A phone.
    await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 1, mobile: true }); await sleep(500);
    const phone = await b.evaluate(`(() => { const r = document.getElementById('hotbar').getBoundingClientRect(); const t = document.getElementById('sheet-tabs').getBoundingClientRect(); return { left: r.left, right: r.right, bottom: r.bottom, tabsTop: t.top, docked: document.getElementById('hotbar').classList.contains('is-docked'), w: innerWidth }; })()`);
    check('on a phone it docks above the tabs', phone.docked && phone.left === 0 && Math.abs(phone.bottom - phone.tabsTop) < 3, JSON.stringify(phone));
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 950, deviceScaleFactor: 1, mobile: false }); await sleep(300);
    }
    console.log("\n-- Hotbar: rogue, monk, paladin, barbarian, battle master, cleric; conditions");
    {
    const dagger = n => ({ itemId: 'd' + n, name: 'Dagger', category: 'weapon', damage: '1d4 piercing', qty: 1, equipped: true });
    const short = { itemId: 's1', name: 'Shortsword', category: 'weapon', damage: '1d6 piercing', qty: 1, equipped: true };
    const state = () => b.evaluate(`(() => {
      const el = document.getElementById('hotbar');
      const tiles = [...el.querySelectorAll('.hb-tile')].map(t => ({ key: t.dataset.key, group: t.closest('.hb-group').dataset.group, cls: t.className.replace('hb-tile ', ''), badge: t.querySelector('.hb-tile-badge')?.textContent || '' }));
      return { shown: !el.hidden && el.offsetHeight > 0, tiles, econ: el.querySelector('.hb-econ').textContent.replace(/\\s+/g, ' ').trim(), alerts: el.querySelector('.hb-alerts').textContent.replace(/\\s+/g, ' ').trim(), info: el.querySelector('.hb-info').textContent.replace(/\\s+/g, ' ').trim().slice(0, 260) };
    })()`);
    const list = s => s.tiles.filter(t => !t.key.startsWith('basic:')).map(t => `${t.group}:${t.key}${t.badge ? '{' + t.badge + '}' : ''}`).join('  ');
    const open = async fx => { check(`${fx.charClass} ${fx.charLevel} opens`, await openFixture(b, fx)); await sleep(500); if (!(await b.evaluate(`!!document.getElementById('hotbar') && !document.getElementById('hotbar').hidden`))) { await b.evaluate(`document.getElementById('btn-hotbar').click()`); await sleep(300); } return state(); };
    const click = async key => { await b.evaluate(`document.querySelector('.hb-tile[data-key="${key}"]').click()`); await sleep(300); };
    const closeOverlays = () => b.evaluate(`document.querySelectorAll('.choice-overlay').forEach(o => o.remove())`);

    // Rogue with a light weapon in each hand.
    let s = await open({ charClass: 'Rogue', charLevel: '5', charSubclass: 'Thief', dex: 16, inventory: [short, dagger(1)],
      attacks: [{ name: 'Shortsword', ability: 'dex', prof: true, damageDice: '1d6', damageType: 'Piercing' }, { name: 'Dagger', ability: 'dex', prof: true, damageDice: '1d4', damageType: 'Piercing' }] });
    const off = s.tiles.find(t => t.key.startsWith('off:'));
    check('two light weapons give an off-hand bonus-action attack', off?.group === 'bonus', JSON.stringify(off));
    check('off-hand waits for the Attack action', off?.cls.includes('is-blocked'));
    check('Cunning Action, Sneak Attack and Uncanny Dodge are there', ['feat:Cunning Action', 'feat:Sneak Attack', 'feat:Uncanny Dodge'].every(k => s.tiles.some(t => t.key === k)), list(s));
    await click('atk:0:Shortsword');
    s = await state();
    check('after attacking, the off-hand attack is open', !s.tiles.find(t => t.key.startsWith('off:')).cls.includes('is-blocked'));
    await click('feat:Cunning Action');
    s = await state();
    check('Cunning Action asks which', /Which one/.test(s.info) && /Dash/.test(s.info), s.info);
    await b.evaluate(`[...document.querySelectorAll('.hb-result [data-hb-act]')].find(x => x.textContent === 'Dash').click()`); await sleep(200);
    s = await state();
    check('Dash doubles the movement', /60 \/ 60 ft/.test(s.econ), s.econ);
    await b.evaluate(`document.querySelector('[data-move="5"]').click(); document.querySelector('[data-move="5"]').click();`); await sleep(150);
    s = await state();
    check('moving counts down', /50 \/ 60 ft/.test(s.econ), s.econ);
    await click(s.tiles.find(t => t.key.startsWith('off:')).key);
    s = await state();
    check('off-hand attack uses the bonus action, which Cunning Action already took (warns)', /already used/.test(s.info), s.info);
    await closeOverlays();

    // Monk: ki options and the martial arts strike.
    s = await open({ charClass: 'Monk', charLevel: '5', charSubclass: 'Way of the Open Hand', dex: 16, wis: 14, resources: [{ name: 'Ki Points', max: 5, used: 0, refresh: 'sr' }] });
    const fob = s.tiles.find(t => t.key === 'feat:Flurry of Blows');
    check('Flurry of Blows is a bonus action using ki', fob?.group === 'bonus' && fob.badge === '5/5', JSON.stringify(fob));
    check('Stunning Strike is on a hit', s.tiles.find(t => t.key === 'feat:Stunning Strike')?.group === 'free');
    await click('feat:Patient Defense');
    s = await state();
    check('Patient Defense spends ki and dodges', /Dodging/.test(s.alerts) && s.tiles.find(t => t.key === 'feat:Flurry of Blows').badge === '4/5', s.alerts);
    await b.evaluate(`document.querySelector('.hb-result [data-hb-act="-1"]').click()`); await sleep(200);
    s = await state();
    check('Undo gives the ki and the bonus action back', !/Dodging/.test(s.alerts) && s.tiles.find(t => t.key === 'feat:Flurry of Blows').badge === '5/5' && !s.tiles.find(t => t.key === 'feat:Flurry of Blows').cls.includes('is-spent'), s.alerts + ' ' + JSON.stringify(s.tiles.find(t => t.key === 'feat:Flurry of Blows')));

    // Paladin: Lay on Hands and Divine Smite.
    s = await open({ charClass: 'Paladin', charLevel: '5', charSubclass: 'Oath of Devotion', str: 16, cha: 16, slotMax_1: 4, slotMax_2: 2, hpCurrent: 20,
      spellcastingAbility: 'cha', charSpells: [{ name: 'Bless', level: 1, prepared: true }, { name: 'Searing Smite', level: 1, prepared: true }],
      inventory: [{ itemId: 'w1', name: 'Longsword', category: 'weapon', damage: '1d8 slashing', qty: 1, equipped: true }],
      attacks: [{ name: 'Longsword', ability: 'str', prof: true, damageDice: '1d8', damageType: 'Slashing' }] });
    check('Lay on Hands, Divine Smite, Sacred Weapon and a smite spell', ['feat:Lay on Hands', 'feat:Divine Smite', 'feat:Sacred Weapon', 'spell:Searing Smite'].every(k => s.tiles.some(t => t.key === k)), list(s));
    check('Sacred Weapon uses Channel Divinity', /Channel Divinity/.test(await b.evaluate(`document.querySelector('.hb-tile[data-key="feat:Sacred Weapon"]')?.title || ''`)) || !!s.tiles.find(t => t.key === 'feat:Sacred Weapon')?.badge, JSON.stringify(s.tiles.find(t => t.key === 'feat:Sacred Weapon')));
    await click('feat:Lay on Hands');
    await b.evaluate(`[...document.querySelectorAll('.hb-result [data-hb-act]')].find(x => /^5 points/.test(x.textContent)).click()`); await sleep(200);
    await b.evaluate(`[...document.querySelectorAll('.hb-result [data-hb-act]')].find(x => /Heal myself/.test(x.textContent)).click()`); await sleep(300);
    const loh = await b.evaluate(`({ pool: CharStore.lv('resources').find(r => r.name === 'Lay on Hands'), hp: CharStore.lv('hpCurrent') })`);
    check('Lay on Hands spends 5 and heals 5', loh.pool && loh.pool.used === 5 && parseInt(loh.hp) === 25, JSON.stringify(loh));
    await b.evaluate(`document.querySelector('.hb-result [data-hb-act="-1"]').click()`); await sleep(300);
    const loh2 = await b.evaluate(`({ pool: CharStore.lv('resources').find(r => r.name === 'Lay on Hands'), hp: CharStore.lv('hpCurrent') })`);
    check('Undo puts the pool and hit points back', loh2.pool.used === 0 && parseInt(loh2.hp) === 20, JSON.stringify(loh2));
    await click('feat:Divine Smite');
    check('Divine Smite opens the smite window', await b.evaluate(`!!document.querySelector('.choice-overlay')`));
    await closeOverlays();

    // Barbarian raging: spells are out (none here), and Reckless Attack.
    s = await open({ charClass: 'Barbarian', charLevel: '3', charSubclass: 'Path of the Berserker', str: 16, con: 14 });
    await click('feat:Rage');
    s = await state();
    check('Rage shows as raging, and lasts past a new turn', /Raging/.test(s.alerts), s.alerts);
    await b.evaluate(`document.querySelector('.hb-newturn').click()`); await sleep(200);
    s = await state();
    check('still raging next turn', /Raging/.test(s.alerts) && s.tiles.find(t => t.key === 'feat:Rage').cls.includes('is-active'));
    check('Frenzy (Berserker) is listed from its rules text', s.tiles.some(t => t.key === 'feat:Frenzy'), list(s));

    // Battle Master: maneuvers.
    s = await open({ charClass: 'Fighter', charLevel: '3', charSubclass: 'Battle Master', str: 16,
      optionalPicks: { 'Fighter:Battle Master:maneuvers': ['Riposte', 'Trip Attack', 'Feinting Attack'] } });
    const mv = k => s.tiles.find(t => t.key === 'feat:' + k);
    check('maneuvers sort by when they happen', mv('Riposte')?.group === 'reaction' && mv('Trip Attack')?.group === 'free' && mv('Feinting Attack')?.group === 'bonus', [mv('Riposte')?.group, mv('Trip Attack')?.group, mv('Feinting Attack')?.group].join());

    // Cleric (Light): Warding Flare reaction, Turn Undead.
    s = await open({ charClass: 'Cleric', charLevel: '2', charSubclass: 'Light Domain', wis: 16, spellcastingAbility: 'wis', slotMax_1: 3,
      charSpells: [{ name: 'Sacred Flame', level: 0 }, { name: 'Healing Word', level: 1, prepared: true }, { name: 'Cure Wounds', level: 1, prepared: true }] });
    check('Warding Flare is a reaction, Turn Undead an action, Healing Word a bonus action', s.tiles.find(t => t.key === 'feat:Warding Flare')?.group === 'reaction' && s.tiles.find(t => t.key === 'feat:Channel Divinity: Turn Undead')?.group === 'action' && s.tiles.find(t => t.key === 'spell:Healing Word')?.group === 'bonus', list(s));

    // Conditions.
    await b.evaluate(`CharStore.sv('conditions', ['Prone']); Sheet._renderConditions(); Sheet.applyConditionEffects();`); await sleep(300);
    s = await state();
    check('Prone: a note, and a Stand Up tile', /Prone/.test(s.alerts) && s.tiles.some(t => t.key === 'basic:stand'), s.alerts);
    await click('basic:stand');
    s = await state();
    const conds = await b.evaluate(`CharStore.lv('conditions')`);
    check('Stand Up uses half the movement and takes Prone off', /15 \/ 30 ft/.test(s.econ) && !conds.includes('Prone'), s.econ + ' ' + JSON.stringify(conds));
    await b.evaluate(`CharStore.sv('conditions', ['Stunned', 'Incapacitated']); Sheet._renderConditions(); Sheet.applyConditionEffects();`); await sleep(300);
    s = await state();
    // The status chip carries the words (its card shows them); the chip shows the condition's name.
    const stunChip = await b.evaluate(`[...document.querySelectorAll('.hb-chip.is-bad')].map(c => c.getAttribute('aria-label')).join(' | ')`);
    check('Stunned: no actions, every tile with a cost is marked', /can't take actions/.test(stunChip) && /Stunned/.test(s.alerts) && s.tiles.filter(t => t.group !== 'free').every(t => t.cls.includes('is-blocked')), s.alerts);
    await b.evaluate(`CharStore.sv('conditions', []); Sheet._renderConditions(); Sheet.applyConditionEffects();`); await sleep(200);
    // Collapse, close and come back.
    await b.evaluate(`document.querySelector('.hb-min').click()`); await sleep(200);
    check('collapsed shows only the turn', await b.evaluate(`getComputedStyle(document.querySelector('.hb-body')).display === 'none' && document.querySelector('.hb-econ').offsetHeight > 0`));
    await b.evaluate(`document.querySelector('.hb-min').click(); document.querySelector('.hb-x').click()`); await sleep(200);
    check('closed', await b.evaluate(`document.getElementById('hotbar').hidden && document.getElementById('btn-hotbar').getAttribute('aria-pressed') === 'false'`));
    await b.evaluate(`location.hash = '#home'`); await sleep(400);
    check('nothing on the home page', await b.evaluate(`document.getElementById('hotbar').hidden`));
    }
    console.log("\n-- Hotbar: a rogue's attack, Cunning Action and off hand; names at 1000px");
    {
    const sword = { itemId: 'w1', name: 'Shortsword', category: 'weapon', damage: '1d6 piercing', qty: 1, equipped: true, properties: ['F', 'L'] };
    const dag = { itemId: 'w2', name: 'Dagger', category: 'weapon', damage: '1d4 piercing', qty: 1, equipped: true, properties: ['F', 'L', 'T'] };
    check('rogue opens', await openFixture(b, { charClass: 'Rogue', charLevel: '5', dex: 16, inventory: [sword, dag],
      attacks: [{ name: 'Shortsword', ability: 'dex', prof: true, damageDice: '1d6', damageType: 'Piercing' }, { name: 'Dagger', ability: 'dex', prof: true, damageDice: '1d4', damageType: 'Piercing' }] }));
    await b.evaluate(`if (!Hotbar.isOpen) document.getElementById('btn-hotbar').click()`); await sleep(400);
    await b.evaluate(`document.querySelector('.hb-tile[data-key^="atk:0"]').click()`); await sleep(400);
    await b.evaluate(`document.querySelectorAll('.roll-toast').forEach(t => t.remove())`);
    await b.evaluate(`document.querySelector('.hb-tile[data-key="feat:Cunning Action"]').click()`); await sleep(300);
    await b.evaluate(`document.querySelector('.hb-tile[data-key^="off:0"]').click()`); await sleep(300);
    await b.evaluate(`document.querySelectorAll('.roll-toast').forEach(t => t.remove())`);
    const why = await b.evaluate(`document.querySelectorAll('.hb-info .hb-info-why').length`);
    check('the warning says it once', why === 0, String(why));
    {
      await b.evaluate(`document.querySelector('.hb-tile[data-key="feat:Cunning Action"]') && Hotbar.newTurn()`); await sleep(200);
      await b.evaluate(`document.querySelector('.hb-tile[data-key="feat:Cunning Action"]').click()`); await sleep(300);
      const why = await b.evaluate(`document.querySelectorAll('.hb-info .hb-info-why').length`);
      check('just used: no "you\'ve used your bonus action" line over the choices', why === 0, String(why));
      await b.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 800, deviceScaleFactor: 1, mobile: false }); await sleep(700);
      const fit = await b.evaluate(`[...document.querySelectorAll('.hb-tile-name')].filter(n => n.scrollHeight > n.clientHeight + 1 || n.scrollWidth > n.clientWidth + 1).map(n => n.textContent)`);
      check('at 1000px every slot name fits', fit.length === 0, JSON.stringify(fit));
    }
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 950, deviceScaleFactor: 1, mobile: false }); await sleep(300);
    }
    console.log("\n-- Hotbar: a fight's first turn, New fight, Horde Breaker, Fast Hands");
    {
    const bow = { itemId: 'w1', name: 'Longbow', category: 'weapon', damage: '1d8 piercing', qty: 1, equipped: true };
    const sword = { itemId: 'w2', name: 'Shortsword', category: 'weapon', damage: '1d6 piercing', qty: 1, equipped: true, properties: ['F', 'L'] };
    const atks = [{ name: 'Longbow', ability: 'dex', prof: true, damageDice: '1d8', damageType: 'Piercing' }, { name: 'Shortsword', ability: 'dex', prof: true, damageDice: '1d6', damageType: 'Piercing' }];
    const state = () => b.evaluate(`(() => {
      const el = document.getElementById('hotbar');
      const tiles = [...el.querySelectorAll('.hb-tile')].map(t => ({ key: t.dataset.key, group: t.closest('.hb-group').dataset.group, cls: t.className.replace('hb-tile ', '') }));
      const txt = s => (el.querySelector(s)?.textContent || '').replace(/\\s+/g, ' ').trim();
      return { tiles, turn: txt('.hb-turn-no'), econ: txt('.hb-econ'), alerts: txt('.hb-alerts'), info: txt('.hb-info'), dmgBtn: [...el.querySelectorAll('.hb-result [data-hb-act]')].map(x => x.textContent.trim()) };
    })()`);
    const click = async key => { await b.evaluate(`document.querySelector('.hb-tile[data-key="${key}"]').click()`); await sleep(300); await b.evaluate(`document.querySelectorAll('.roll-toast').forEach(t => t.remove())`); };
    const tile = (s, k) => s.tiles.find(t => t.key === k);

    check('Gloom Stalker 5 opens', await openFixture(b, { charClass: 'Ranger', charLevel: '5', charSubclass: 'Gloom Stalker', dex: 16, wis: 14, inventory: [bow, sword], attacks: atks }));
    await b.evaluate(`sessionStorage.clear(); if (!Hotbar.isOpen) document.getElementById('btn-hotbar').click()`); await sleep(400);
    let s = await state();
    check('turn 1 is the first turn', /Turn 1 · first/.test(s.turn), s.turn);
    check('a first-turn line for Dread Ambusher', /First turn: Dread Ambusher/.test(s.alerts), s.alerts);
    check('the turn bar says the Attack action makes 3 attacks', /Attack action: 3 attacks/.test(s.econ), s.econ);
    check('speed is 10 ft. more on the first turn', /40 \/ 40 ft/.test(s.econ), s.econ);
    check('Dread Ambusher is a lit tile', tile(s, 'feat:Dread Ambusher')?.cls.includes('is-active'), JSON.stringify(tile(s, 'feat:Dread Ambusher')));
    await click('atk:0:Longbow');
    s = await state();
    check('first attack: 2 left, and it says why', /2 attacks left/.test(s.econ) && /3 attacks \(2 with Extra Attack, and 1 more from Dread Ambusher/.test(s.info), s.econ + ' | ' + s.info.slice(0, 220));
    check('its damage button is the plain one', s.dmgBtn[0] === 'Roll damage', JSON.stringify(s.dmgBtn));
    await click('atk:1:Shortsword');
    s = await state();
    check('second attack: 1 left, the next is the Dread Ambusher one', /1 attack left/.test(s.econ) && /next one is your Dread Ambusher attack/.test(s.info), s.econ + ' | ' + s.info.slice(0, 200));
    await click('atk:0:Longbow');
    s = await state();
    check('third attack is the Dread Ambusher one, with + 1d8', /extra attack of your first turn/.test(s.info) && s.dmgBtn[0] === 'Roll damage + 1d8', JSON.stringify(s.dmgBtn) + ' ' + s.info.slice(0, 200));
    const dmg = await b.evaluate(`(() => {
      let got = null; const o = Dice.showResult; Dice.showResult = function (t, r) { got = r?.expr || ''; return o.apply(this, arguments); };
      document.querySelector('.hb-result [data-hb-act="0"]').click();
      Dice.showResult = o;
      const tr = [...document.querySelectorAll('#attacks-body tr')].find(r => r.querySelector('.atk-name')?.value === 'Longbow');
      return { got, feats: tr?.dataset.feats || '' };
    })()`);
    check('the damage roll has Dread Ambusher\'s 1d8, and the row\'s switch goes back off', /^1d8\+1d8\+\d/.test(dmg.got || '') && !/cf-dread/.test(dmg.feats), JSON.stringify(dmg));
    await b.evaluate(`document.querySelectorAll('.dmg-breakdown, .roll-toast').forEach(x => x.remove()); document.querySelector('.dmg-modal-backdrop:not([hidden]) .dmg-modal-close')?.click()`);
    s = await state();
    check('no attacks left after the third', !/attacks? left/.test(s.econ) && tile(s, 'atk:0:Longbow').cls.includes('is-spent'), s.econ);
    // Turn 2: no more Dread Ambusher.
    await b.evaluate(`document.querySelector('.hb-newturn:not(.hb-newfight)').click()`); await sleep(300);
    s = await state();
    check('turn 2: two attacks, 30 ft., no first-turn line, the tile dims', /Turn 2/.test(s.turn) && /Attack action: 2 attacks/.test(s.econ) && /30 \/ 30 ft/.test(s.econ) && !/First turn/.test(s.alerts) && tile(s, 'feat:Dread Ambusher')?.cls.includes('is-empty'), `${s.turn} | ${s.econ} | ${s.alerts}`);
    // New fight, then Undo.
    await b.evaluate(`document.querySelector('.hb-newfight').click()`); await sleep(300);
    s = await state();
    check('New fight: turn 1 again, and the pane offers initiative', /Turn 1 · first/.test(s.turn) && /A new fight/.test(s.info) && /Roll initiative/.test(s.info) && /Dread Ambusher/.test(s.info), s.turn + ' | ' + s.info.slice(0, 200));
    await b.evaluate(`document.querySelector('.hb-info [data-hb-act="-1"]').click()`); await sleep(300);
    s = await state();
    check('Undo puts turn 2 back', /Turn 2/.test(s.turn), s.turn);
    // Rolling initiative on the sheet starts a fight.
    await b.evaluate(`document.getElementById('initiative').click()`); await sleep(400);
    await b.evaluate(`document.querySelectorAll('.roll-toast').forEach(t => t.remove())`);
    s = await state();
    check('rolling initiative on the sheet starts a new fight', /Turn 1 · first/.test(s.turn) && /You rolled initiative/.test(s.info), s.turn + ' | ' + s.info.slice(0, 160));
    // Roll initiative from the pane: still a fresh turn 1, and the Undo stays.
    await b.evaluate(`document.querySelector('[data-hb-init]').click()`); await sleep(400);
    s = await state();
    check('initiative from the pane keeps the Undo', /Turn 1 · first/.test(s.turn) && /Undo/.test(s.info), s.info.slice(0, 200));
    await b.evaluate(`document.querySelector('.hb-info [data-hb-act="-1"]').click()`); await sleep(300);
    s = await state();
    check('and that Undo goes back to turn 2', /Turn 2/.test(s.turn), s.turn);

    // Hunter with Horde Breaker: one more attack, once a turn, after a weapon attack.
    check('Hunter 5 opens', await openFixture(b, { charClass: 'Ranger', charLevel: '5', charSubclass: 'Hunter', dex: 16, inventory: [bow, sword], attacks: atks, subclassChoices: { 'Ranger:Hunter:hunters-prey': 'Horde Breaker' } }));
    await sleep(500);
    s = await state();
    check('Horde Breaker is a free tile, waiting for an attack', tile(s, 'feat:Horde Breaker')?.group === 'free' && tile(s, 'feat:Horde Breaker').cls.includes('is-blocked'), JSON.stringify(tile(s, 'feat:Horde Breaker')) + ' ' + s.tiles.map(t => t.key).join(','));
    check('no first-turn line for a Hunter', !/First turn/.test(s.alerts), s.alerts);
    await click('atk:0:Longbow'); await click('atk:0:Longbow');
    await click('feat:Horde Breaker');
    s = await state();
    check('Horde Breaker gives one more attack', /1 attack left/.test(s.econ), s.econ);
    await click('atk:0:Longbow');
    s = await state();
    check('Horde Breaker is used for the turn', tile(s, 'feat:Horde Breaker')?.cls.includes('is-spent'), JSON.stringify(tile(s, 'feat:Horde Breaker')));

    // Thief: Fast Hands takes a bonus action.
    check('Thief 3 opens', await openFixture(b, { charClass: 'Rogue', charLevel: '3', charSubclass: 'Thief', dex: 16, inventory: [sword], attacks: [atks[1]] }));
    await sleep(500);
    s = await state();
    check('Fast Hands is a bonus action', tile(s, 'feat:Fast Hands')?.group === 'bonus', JSON.stringify(tile(s, 'feat:Fast Hands')));

    // A phone: the title bar's buttons fit.
    await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 1, mobile: true }); await sleep(500);
    const fit = await b.evaluate(`(() => { const bar = document.querySelector('.hb-head'); return { sw: bar.scrollWidth, cw: bar.clientWidth, x: document.querySelector('.hb-x').getBoundingClientRect().right }; })()`);
    check('on a phone the title bar fits', fit.sw <= fit.cw + 1 && fit.x <= 390, JSON.stringify(fit));
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 950, deviceScaleFactor: 1, mobile: false }); await sleep(300);
    }
    console.log("\n-- Hotbar: its look (the round button, a status card, Classic, dragged, collapsed, a phone)");
    {
    const sword = { itemId: 'w1', name: 'Longsword', category: 'weapon', damage: '1d8 slashing', qty: 1, equipped: true };
    const fighter = {
      charClass: 'Fighter', charLevel: '5', charSubclass: 'Battle Master', str: 16, dex: 14, hpCurrent: 8,
      inventory: [sword], attacks: [{ name: 'Longsword', ability: 'str', prof: true, damageDice: '1d8', damageType: 'Slashing' }],
    };
    check('battle master opens', await openFixture(b, fighter));
    await b.evaluate(`document.querySelectorAll('.levelup-backdrop').forEach(m => m.remove()); localStorage.setItem('dnd14_hotbar', JSON.stringify({ seenHowto: true })); sessionStorage.clear(); if (!Hotbar.isOpen) document.getElementById('btn-hotbar').click()`); await sleep(600);
    // Use the action and the bonus action: the round button calls for the next turn.
    await b.evaluate(`document.querySelector('.hb-tile[data-key="basic:dodge"]').click()`); await sleep(200);
    await b.evaluate(`document.querySelector('[data-econ="bonus"]').click()`); await sleep(200);
    await b.evaluate(`document.querySelector('[data-hb-close]')?.click()`); await sleep(200);
    const done = await b.evaluate(`document.querySelector('.hb-newturn').classList.contains('is-done')`);
    check('the round button glows once the action and bonus action are used', done);
    // Point at the Dodging chip: its card.
    await b.evaluate(`document.querySelector('.hb-chip[data-key]').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`); await sleep(250);
    await b.evaluate(`document.getElementById('hotbar').dispatchEvent(new MouseEvent('mouseleave'))`); await sleep(400);
    check('leaving the bar hides the card', await b.evaluate(`document.querySelector('.hb-info').hidden`));

    // Classic look.
    await b.evaluate(`document.documentElement.dataset.skin = 'classic'`); await sleep(300);
    await b.evaluate(`document.querySelector('.hb-tile[data-key^="feat:"]')?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`); await sleep(250);
    await b.evaluate(`document.documentElement.dataset.skin = 'arcane'`); await sleep(300);

    // Dragged to the top: the card opens under the bar.
    await b.evaluate(`Hotbar._moveTo(80, 70); Hotbar._setPrefs({ left: 80, top: 70 })`); await sleep(200);
    await b.evaluate(`document.querySelector('.hb-tile[data-key^="atk:0"]').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`); await sleep(300);
    const below = await b.evaluate(`(() => { const p = document.querySelector('.hb-info'); const r = p.getBoundingClientRect(); const h = document.getElementById('hotbar').getBoundingClientRect(); return { below: p.classList.contains('is-below'), cardTop: Math.round(r.top), barBottom: Math.round(h.bottom) }; })()`);
    check('near the top, the card opens under the bar', below.below && below.cardTop > below.barBottom, JSON.stringify(below));
    // Double-click the strip: back to the bottom.
    await b.evaluate(`document.querySelector('.hb-head').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`); await sleep(300);
    const back = await b.evaluate(`(() => { const h = document.getElementById('hotbar').getBoundingClientRect(); return { bottom: Math.round(h.bottom), mid: Math.round(h.left + h.width / 2), w: innerWidth, h: innerHeight }; })()`);
    check('a double-click puts it back at the bottom, in the middle', Math.abs(back.mid - back.w / 2) < 3 && back.h - back.bottom < 20, JSON.stringify(back));

    // Collapsed.
    await b.evaluate(`document.querySelector('.hb-min').click()`); await sleep(300);
    await b.evaluate(`document.querySelector('.hb-min').click()`); await sleep(300);

    // A phone, with a card picked.
    await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 1, mobile: true }); await sleep(700);
    await b.evaluate(`document.querySelector('.hb-howto').click()`); await sleep(300);
    const card = await b.evaluate(`(() => { const p = document.querySelector('.hb-info'); const r = p.getBoundingClientRect(); const h = document.getElementById('hotbar').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), barTop: Math.round(h.top) }; })()`);
    check('on a phone the card stays on the screen, above the bar', card.top >= 0 && card.bottom <= card.barTop, JSON.stringify(card));
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 950, deviceScaleFactor: 1, mobile: false }); await sleep(300);
    }
    console.log("\n-- Hotbar: Haste");
    {
    const sword = { itemId: 'w1', name: 'Longsword', category: 'weapon', damage: '1d8 slashing', qty: 1, equipped: true };
    const state = () => b.evaluate(`(() => {
      const el = document.getElementById('hotbar');
      const txt = s => (el.querySelector(s)?.textContent || '').replace(/\\s+/g, ' ').trim();
      const tiles = Object.fromEntries([...el.querySelectorAll('.hb-tile')].map(t => [t.dataset.key, t.className.replace('hb-tile ', '')]));
      const tok = k => el.querySelector('[data-econ="' + k + '"]')?.classList.contains('is-spent');
      return { tiles, econ: txt('.hb-econ'), alerts: txt('.hb-alerts'), info: txt('.hb-info'), infoHidden: el.querySelector('.hb-info').hidden,
        action: tok('action'), haste: tok('haste'), hasHasteToken: !!el.querySelector('[data-econ="haste"]'),
        btnOn: el.querySelector('.hb-hastebtn').getAttribute('aria-pressed') === 'true', done: el.querySelector('.hb-newturn').classList.contains('is-done'),
        ac: document.getElementById('armorClass').value || document.getElementById('armorClass').placeholder,
        dexGlow: document.getElementById('save-dex').classList.contains('cond-adv-glow'),
        dexAdv: Sheet._getConditionRollMode('save', 'dex').advSources, strAdv: Sheet._getConditionRollMode('save', 'str').advSources };
    })()`);
    const click = async sel => { await b.evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`); await sleep(250); await b.evaluate(`document.querySelectorAll('.roll-toast, .dmg-breakdown').forEach(t => t.remove())`); };
    const tile = k => click(`.hb-tile[data-key="${k}"]`);

    // A Fighter 5: Extra Attack, so the own Attack action goes first.
    check('fighter 5 opens', await openFixture(b, { charClass: 'Fighter', charLevel: '5', str: 16, dex: 14, armorClass: '15', inventory: [sword],
      attacks: [{ name: 'Longsword', ability: 'str', prof: true, damageDice: '1d8', damageType: 'Slashing' }] }));
    await b.evaluate(`document.querySelectorAll('.levelup-backdrop').forEach(m => m.remove()); localStorage.setItem('dnd14_hotbar', JSON.stringify({ seenHowto: true })); sessionStorage.clear(); if (!Hotbar.isOpen) document.getElementById('btn-hotbar').click()`); await sleep(500);
    let s = await state();
    const ac0 = parseInt(s.ac);
    check('not hasted to start: no Haste token, the button off, no advantage', !s.hasHasteToken && !s.btnOn && !s.dexAdv.includes('Haste') && /30 \/ 30 ft/.test(s.econ), JSON.stringify({ econ: s.econ, ac: s.ac }));
    await click('.hb-hastebtn');
    s = await state();
    check('Haste: the button lit, a Hasted chip, a Haste token', s.btnOn && /Hasted/.test(s.alerts) && s.hasHasteToken && !s.haste, s.alerts + ' | ' + s.econ);
    check('Haste: speed doubled', /60 \/ 60 ft/.test(s.econ), s.econ);
    check('Haste: the sheet\'s AC is 2 more', parseInt(s.ac) === ac0 + 2, `${ac0} -> ${s.ac}`);
    check('Haste: advantage on Dexterity saves only, with its mark', s.dexAdv.includes('Haste') && !s.strAdv.includes('Haste') && s.dexGlow, JSON.stringify([s.dexAdv, s.strAdv, s.dexGlow]));
    check('Haste: its card says so, with an Undo', !s.infoHidden && /You're hasted/.test(s.info) && /Undo/.test(s.info), s.info.slice(0, 160));
    const acTip = await b.evaluate(`(document.getElementById('armorClass')._calcBreakdown?.parts || []).map(p => p.label).join(',')`);
    check('the AC\'s breakdown names Haste', /Haste/.test(acTip), acTip);

    // Two attacks from the Attack action, then Haste's one.
    await tile('atk:0:Longsword');
    s = await state();
    check('first attack: the own Attack action (1 left), Haste still there', s.action && !s.haste && /1 attack left/.test(s.econ), s.econ);
    await tile('atk:0:Longsword');
    s = await state();
    check('the last attack of the Attack action says Haste can make one more', /Haste's action can make one more/.test(s.info) && !s.tiles['atk:0:Longsword'].includes('is-spent'), s.info.slice(0, 200));
    check('the round button doesn\'t call yet', !s.done);
    await tile('atk:0:Longsword');
    s = await state();
    check('third attack: Haste\'s action', s.haste && /Haste's action: one weapon attack/.test(s.info), s.info.slice(0, 200));
    check('now the weapon is spent', s.tiles['atk:0:Longsword'].includes('is-spent'), s.tiles['atk:0:Longsword']);

    // Next turn: Dash takes Haste's action first; Grapple can't.
    await click('.hb-newturn');
    s = await state();
    check('new turn: Haste stays, its action is back', s.btnOn && s.hasHasteToken && !s.haste && !s.action, s.econ);
    await tile('basic:dash');
    s = await state();
    check('Dash uses Haste\'s action, keeping the own one', s.haste && !s.action && /Your own action is still there/.test(s.info), s.info.slice(0, 200));
    check('Dash adds the doubled speed', /120 \/ 120 ft/.test(s.econ), s.econ);
    await tile('basic:dodge');
    s = await state();
    check('Dodge then uses the own action', s.action, s.econ);
    check('Disengage is spent now, naming what Haste can\'t do', s.tiles['basic:disengage'].includes('is-spent'), s.tiles['basic:disengage']);
    await click('.hb-newturn');
    await tile('basic:dodge');
    s = await state();
    check('with the own action used, Grapple is spent though Haste is left', s.tiles['basic:grapple'].includes('is-spent') && !s.haste, s.tiles['basic:grapple']);
    const why = await b.evaluate(`(() => { Hotbar._preview = 'basic:grapple'; Hotbar._renderInfo(); return document.querySelector('.hb-info').textContent.replace(/\\s+/g, ' '); })()`);
    check('its card says what Haste\'s action can do', /Haste's action can only make one weapon attack/.test(why), why.slice(0, 220));
    await b.evaluate(`Hotbar._preview = null; Hotbar._renderInfo()`);
    check('Hide is still there (Haste)', !s.tiles['basic:hide'].includes('is-spent'), s.tiles['basic:hide']);

    // Haste ends: lethargy until after the next turn.
    await click('.hb-chip-x[data-flag-x="haste"]');
    s = await state();
    check('Haste ends from its chip: Lethargic, speed 0, the AC back, no advantage', /Lethargic/.test(s.alerts) && /0 \/ 0 ft/.test(s.econ) && parseInt(s.ac) === ac0 && !s.dexAdv.includes('Haste') && !s.btnOn, `${s.alerts} | ${s.econ} | ${s.ac}`);
    check('lethargic: the slots are blocked', s.tiles['basic:hide'].includes('is-blocked') && s.tiles['atk:0:Longsword'].includes('is-blocked'), s.tiles['basic:hide']);
    check('its card says so, with an Undo', /Haste ended/.test(s.info) && /Undo/.test(s.info), s.info.slice(0, 160));
    await click('.hb-info [data-hb-act="-1"]');
    s = await state();
    check('Undo: hasted again', s.btnOn && /Hasted/.test(s.alerts) && parseInt(s.ac) === ac0 + 2 && !/Lethargic/.test(s.alerts), s.alerts);
    await click('.hb-hastebtn');
    await click('.hb-newturn');
    s = await state();
    check('the next turn is still lethargic', /Lethargic/.test(s.alerts) && /0 \/ 0 ft/.test(s.econ), s.alerts + ' | ' + s.econ);
    await click('.hb-newturn');
    s = await state();
    check('the turn after, it\'s over', !/Lethargic/.test(s.alerts) && /30 \/ 30 ft/.test(s.econ), s.alerts + ' | ' + s.econ);

    // New fight ends Haste; Undo brings it back.
    await click('.hb-hastebtn');
    await click('.hb-newfight');
    s = await state();
    check('New fight ends Haste, and the AC goes back', !s.btnOn && parseInt(s.ac) === ac0, s.ac);
    await click('.hb-info [data-hb-act="-1"]');
    s = await state();
    check('its Undo brings Haste back', s.btnOn && parseInt(s.ac) === ac0 + 2, s.ac);
    await click('.hb-hastebtn');
    await click('.hb-info [data-hb-act="-1"]');

    // A phone: the three pills fit.
    await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 1, mobile: true }); await sleep(600);
    const fit = await b.evaluate(`(() => { const r = document.querySelector('.hb-hastebtn').getBoundingClientRect(); const c = document.querySelector('.hb-turn').getBoundingClientRect(); return { right: Math.round(r.right), top: Math.round(r.top), turnTop: Math.round(c.top), turnBottom: Math.round(c.bottom) }; })()`);
    check('on a phone the Haste pill fits in the turn row', fit.right <= 390 && fit.top >= fit.turnTop && fit.top < fit.turnBottom, JSON.stringify(fit));
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 950, deviceScaleFactor: 1, mobile: false }); await sleep(400);

    // A Rogue 5: no Extra Attack, so a weapon attack takes Haste's action first, and the off hand follows it.
    const ss = { itemId: 'w1', name: 'Shortsword', category: 'weapon', damage: '1d6 piercing', qty: 1, equipped: true, properties: ['F', 'L'] };
    const dag = { itemId: 'w2', name: 'Dagger', category: 'weapon', damage: '1d4 piercing', qty: 1, equipped: true, properties: ['F', 'L', 'T'] };
    check('rogue 5 opens', await openFixture(b, { charClass: 'Rogue', charLevel: '5', dex: 16, inventory: [ss, dag],
      attacks: [{ name: 'Shortsword', ability: 'dex', prof: true, damageDice: '1d6', damageType: 'Piercing' }, { name: 'Dagger', ability: 'dex', prof: true, damageDice: '1d4', damageType: 'Piercing' }] }));
    await sleep(400);
    await b.evaluate(`sessionStorage.clear(); Hotbar._t = null; Hotbar.render()`); await sleep(200);
    await click('.hb-hastebtn');
    await tile('atk:0:Shortsword');
    s = await state();
    check('rogue: the attack takes Haste\'s action, keeping the own one', s.haste && !s.action && /Your own action is still there/.test(s.info), s.info.slice(0, 200));
    const off = Object.keys(s.tiles).find(k => k.startsWith('off:'));
    check('the off-hand attack is open after Haste\'s attack', !!off && !s.tiles[off].includes('is-blocked'), off + ' ' + (off ? s.tiles[off] : ''));
    await click('.hb-hastebtn');
    const empty = await b.evaluate(`document.getElementById('armorClass').value`);
    // The sheet fills in an unarmored character's AC (10 + Dex), so ending Haste goes back to that, with nothing of Haste left.
    check('with no AC entered, ending Haste goes back to the AC without it (10 + Dex)', empty === '13', JSON.stringify(empty));
    await click('.hb-info [data-hb-act="-1"]');
    const back = await b.evaluate(`document.getElementById('armorClass').value`);
    check('and Undo shows the hasted AC again (10 + Dex + 2)', back === '15', JSON.stringify(back));
    }
    console.log("\n-- Hotbar: a window of its own");
    {
    const sword = { itemId: 'w1', name: 'Longsword', category: 'weapon', damage: '1d8 slashing', qty: 1, equipped: true };
    // A real click (a browser opens a window only on one).
    const realClick = async sel => {
    await b.evaluate(`new Promise(r => { const el = document.getElementById('hotbar'); const go = () => (el.getAnimations().some(a => a.playState !== 'finished') ? setTimeout(go, 50) : r()); go(); })`);
      const r = await b.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y });
      await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', clickCount: 1 });
      await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', clickCount: 1 });
      await sleep(700);
    };
    const P = 'Hotbar._popup.document';

    check('fighter opens', await openFixture(b, { charName: 'Brienne', charClass: 'Fighter', charLevel: '5', str: 16, dex: 14, armorClass: '16', inventory: [sword],
      attacks: [{ name: 'Longsword', ability: 'str', prof: true, damageDice: '1d8', damageType: 'Slashing' }] }));
    await b.evaluate(`document.querySelectorAll('.levelup-backdrop').forEach(m => m.remove()); localStorage.setItem('dnd14_hotbar', JSON.stringify({ seenHowto: true, open: true })); sessionStorage.clear(); if (!Hotbar.isOpen) document.getElementById('btn-hotbar').click()`); await sleep(500);
    check('the pop-out button is in the title strip', await b.evaluate(`!!document.querySelector('#hotbar .hb-pop svg') && /window of its own/.test(document.querySelector('#hotbar .hb-pop').title)`));

    // The size the window is asked for: the bar's.
    const barBefore = await b.evaluate(`(() => { const r = document.getElementById('hotbar').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), aw: screen.availWidth, ah: screen.availHeight }; })()`);
    await b.evaluate(`window.__feat = ''; const realOpen = window.open; window.open = function (u, n, f) { window.__feat = f; window.open = realOpen; return realOpen.apply(this, arguments); }`);
    await realClick('#hotbar .hb-pop');
    const feat = await b.evaluate(`window.__feat`);
    const fw = parseInt(/width=(\d+)/.exec(feat)?.[1]), fh = parseInt(/height=(\d+)/.exec(feat)?.[1]);
    check('the window is asked for the bar\'s size, no bigger', fw === Math.min(barBefore.w + 12, barBefore.aw) && fh === Math.min(barBefore.h + 12, barBefore.ah), `${feat} for a ${barBefore.w}×${barBefore.h} bar`);
    // A window resizes in its own time: wait for it to fit the bar (a narrower window gives more rows).
    await b.waitFor(`(() => { const p = Hotbar._popup; const r = p && p.document.getElementById('hotbar')?.getBoundingClientRect(); return !!r && Math.abs(p.innerHeight - r.height - 12) <= 3; })()`, 4000);
    const s1 = await b.evaluate(`(() => {
      const pop = Hotbar._popup; if (!pop) return { popped: false };
      const d = pop.document, el = d.getElementById('hotbar');
      const cs = el && pop.getComputedStyle(el);
      return { popped: Hotbar.isPopped(), inMain: !!document.getElementById('hotbar'), inPop: !!el, hidden: el?.hidden, cls: el?.className,
        position: cs?.position, tiles: el?.querySelectorAll('.hb-tile').length, title: d.title, skin: d.documentElement.dataset.skin, mainSkin: document.documentElement.dataset.skin,
        w: pop.innerWidth, h: pop.innerHeight, bar: el && (r => ({ left: Math.round(r.left), right: Math.round(r.right), bottom: Math.round(r.bottom), top: Math.round(r.top) }))(el.getBoundingClientRect()),
        empty: pop.getComputedStyle(d.querySelector('.hb-popout-empty')).display, popTitle: el?.querySelector('.hb-pop')?.title || '' };
    })()`);
    check('a real click opens its own window, and the bar moves there', s1.popped && !s1.inMain && s1.inPop && !s1.hidden && /is-popped/.test(s1.cls), JSON.stringify(s1));
    check('in that window it has the sheet\'s styles and look', s1.position === 'fixed' && !!s1.skin && s1.skin === s1.mainSkin, JSON.stringify({ position: s1.position, skin: s1.skin, main: s1.mainSkin }));
    check('it has its slots, and the window is named for the character', s1.tiles > 10 && /Brienne · Hotbar/.test(s1.title), `${s1.tiles} ${s1.title}`);
    check('it fills that window, with just room for its frame', s1.bar && Math.abs(s1.h - s1.bar.bottom - 6) <= 2 && Math.abs(s1.bar.top - 6) <= 3 && s1.bar.left <= 8 && s1.w - s1.bar.right <= 8, JSON.stringify({ w: s1.w, h: s1.h, bar: s1.bar }));
    check('no "open a sheet" note while the bar shows', s1.empty === 'none', s1.empty);
    check('its button now puts it back', /back in the sheet/.test(s1.popTitle), s1.popTitle);

    // A card, over the bar beside its slot, inside that window, never over the slot itself.
    const cardFor = async key => {
      await b.evaluate(`${P}.querySelector('.hb-tile[data-key^="${key}"]').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`); await sleep(300);
      return b.evaluate(`(() => { const p = ${P}.querySelector('.hb-info'); const R = r => ({ left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) }); return { hidden: p.hidden, card: R(p.getBoundingClientRect()), slot: R(${P}.querySelector('.hb-tile[data-key^="${key}"]').getBoundingClientRect()), w: Hotbar._popup.innerWidth, h: Hotbar._popup.innerHeight }; })()`);
    };
    for (const key of ['atk:0', 'basic:shove', 'basic:interact']) {
      const c = await cardFor(key);
      const inside = c.card.top >= 0 && c.card.left >= 0 && c.card.right <= c.w && c.card.bottom <= c.h;
      const clear = c.card.left >= c.slot.right || c.card.right <= c.slot.left || c.card.top >= c.slot.bottom || c.card.bottom <= c.slot.top;
      check(`${key}: its card shows inside the window, clear of the slot`, !c.hidden && inside && clear, JSON.stringify(c));
    }
    await b.evaluate(`${P}.querySelector('.hb-tile[data-key^="atk:0"]').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`); await sleep(300);

    // Using a slot: the sheet's window rolls, and the roll shows in the bar's window too.
    await b.evaluate(`${P}.querySelector('.hb-tile[data-key^="atk:0"]').click()`); await sleep(500);
    const roll = await b.evaluate(`(() => { const t = ${P}.querySelector('body > .roll-toast'); const r = t?.getBoundingClientRect(); return { main: !!document.querySelector('body > .roll-toast'), pop: !!t, shown: t?.classList.contains('show'), label: ${P}.querySelector('.roll-toast-label')?.textContent || '', through: t && Hotbar._popup.getComputedStyle(t).pointerEvents === 'none', top: r && Math.round(r.top), h: r && Math.round(r.height) }; })()`);
    check('the roll shows in the bar\'s window too', roll.main && roll.pop && roll.shown && /Longsword/i.test(roll.label), JSON.stringify(roll));
    check('there it\'s a short strip along the top that clicks go through', roll.through && roll.top >= 0 && roll.h <= 70, JSON.stringify(roll));
    check('the turn counted it', await b.evaluate(`/1 attack left/.test(${P}.querySelector('.hb-econ').textContent)`));
    await b.evaluate(`document.querySelectorAll('.roll-toast').forEach(t => t.remove())`); await sleep(100);
    check('the roll goes from both when it goes', await b.evaluate(`!${P}.querySelector('body > .roll-toast')`));

    // The sheet asking something: a note in the bar's window.
    await b.evaluate(`(() => { const o = document.createElement('div'); o.className = 'choice-overlay test-ask'; o.innerHTML = '<div class="choice-modal">?</div>'; document.body.appendChild(o); })()`); await sleep(700);
    const ask = await b.evaluate(`({ hidden: ${P}.querySelector('.hb-popout-ask').hidden, display: Hotbar._popup.getComputedStyle(${P}.querySelector('.hb-popout-ask')).display })`);
    check('a dialog in the sheet\'s window shows a note in the bar\'s', !ask.hidden && ask.display === 'flex', JSON.stringify(ask));
    await b.evaluate(`document.querySelector('.test-ask').remove()`); await sleep(700);
    check('and the note goes with the dialog', await b.evaluate(`${P}.querySelector('.hb-popout-ask').hidden`));

    // The look follows the sheet's.
    await b.evaluate(`document.documentElement.dataset.skin = 'classic'`); await sleep(200);
    check('Classic look in the sheet: Classic in the bar\'s window', await b.evaluate(`${P}.documentElement.dataset.skin === 'classic'`));
    await b.evaluate(`document.documentElement.dataset.skin = 'arcane'`); await sleep(200);

    // Haste from the bar's window changes the sheet's AC.
    await b.evaluate(`${P}.querySelector('.hb-hastebtn').click()`); await sleep(300);
    check('Haste in the bar\'s window: the sheet\'s AC is 18', await b.evaluate(`document.getElementById('armorClass').value`) === '18');
    await b.evaluate(`${P}.querySelector('.hb-info [data-hb-act="-1"]').click()`); await sleep(300);
    check('Undo: 16 again', await b.evaluate(`document.getElementById('armorClass').value`) === '16');

    // Made smaller, the window follows the bar, and back.
    const fitNow = () => b.evaluate(`({ ih: Hotbar._popup.innerHeight, bar: Math.round(${P}.getElementById('hotbar').getBoundingClientRect().height) })`);
    const tall = await fitNow();
    await b.evaluate(`${P}.querySelector('.hb-min').click()`); await sleep(700);
    const small = await fitNow();
    check('made smaller, the window shrinks with the bar', small.bar < tall.bar && Math.abs(small.ih - small.bar - 12) <= 3, JSON.stringify({ tall, small }));
    await b.evaluate(`${P}.querySelector('.hb-min').click()`); await sleep(700);
    const again = await fitNow();
    check('and grows back with it', Math.abs(again.ih - again.bar - 12) <= 3 && again.bar === tall.bar, JSON.stringify(again));

    // The tab brings the window forward; it doesn't close the bar.
    await b.evaluate(`document.getElementById('btn-hotbar').click()`); await sleep(300);
    check('the Hotbar tab leaves it open in its window', await b.evaluate(`Hotbar.isPopped() && Hotbar.isOpen`));

    // A narrow window: the docked layout.
    await b.evaluate(`Hotbar._popup.resizeTo(600, 700)`); await sleep(600);
    const narrow = await b.evaluate(`({ w: Hotbar._popup.innerWidth, docked: ${P}.getElementById('hotbar').classList.contains('is-docked') })`);
    check('a narrow window stacks it like a phone', narrow.w > 700 || narrow.docked, JSON.stringify(narrow));
    await b.evaluate(`Hotbar._popup.resizeTo(1280, 640)`); await sleep(400);

    // No sheet open: a note says where it'll show.
    await b.evaluate(`Hotbar.detach()`); await sleep(200);
    check('with no sheet, the window says to open one', await b.evaluate(`Hotbar._popup.getComputedStyle(${P}.querySelector('.hb-popout-empty')).display === 'block'`));
    await b.evaluate(`Hotbar.attach()`); await sleep(400);
    check('a sheet again: the bar is back in that window', await b.evaluate(`Hotbar.isPopped() && !${P}.getElementById('hotbar').hidden && Hotbar._popup.getComputedStyle(${P}.querySelector('.hb-popout-empty')).display === 'none'`));

    // Its button puts it back.
    await b.evaluate(`${P}.querySelector('.hb-pop').click()`); await sleep(500);
    const back = await b.evaluate(`({ popped: Hotbar.isPopped(), inMain: !!document.getElementById('hotbar'), hidden: document.getElementById('hotbar')?.hidden, cls: document.getElementById('hotbar')?.className, open: Hotbar.isOpen })`);
    check('its button puts it back in the sheet\'s window, still open', !back.popped && back.inMain && !back.hidden && !/is-popped/.test(back.cls) && back.open, JSON.stringify(back));
    const mid = await b.evaluate(`(() => { const r = document.getElementById('hotbar').getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - innerWidth / 2) < 3 && innerHeight - r.bottom < 20; })()`);
    check('back at the bottom of the sheet\'s window', mid);

    // Closing the window itself puts it back too.
    await realClick('#hotbar .hb-pop');
    check('pops out again', await b.evaluate(`Hotbar.isPopped()`));
    await b.evaluate(`Hotbar._popup.close()`); await sleep(900);
    const closed = await b.evaluate(`({ popped: Hotbar.isPopped(), inMain: !!document.getElementById('hotbar'), hidden: document.getElementById('hotbar')?.hidden, open: Hotbar.isOpen })`);
    check('closing its window puts the bar back, still open', !closed.popped && closed.inMain && !closed.hidden && closed.open, JSON.stringify(closed));

    // Its ✕ closes the bar, and the window with it.
    await realClick('#hotbar .hb-pop');
    await b.evaluate(`${P}.querySelector('.hb-x').click()`); await sleep(500);
    const x = await b.evaluate(`({ popped: Hotbar.isPopped(), popup: !!Hotbar._popup, inMain: !!document.getElementById('hotbar'), hidden: document.getElementById('hotbar')?.hidden, open: Hotbar.isOpen })`);
    check('its ✕ closes the bar and its window', !x.popped && !x.popup && x.inMain && x.hidden && !x.open, JSON.stringify(x));
    await b.evaluate(`document.getElementById('btn-hotbar').click()`); await sleep(400);
    check('the tab opens it again, in the sheet\'s window', await b.evaluate(`Hotbar.isOpen && !document.getElementById('hotbar').hidden && !Hotbar.isPopped()`));
    }
    console.log("\n-- Hotbar: the slots fit across");
    {
    const sword = { itemId: 'w1', name: 'Longsword', category: 'weapon', damage: '1d8 slashing', qty: 1, equipped: true };
    check('fighter opens', await openFixture(b, { charClass: 'Fighter', charLevel: '5', str: 16, inventory: [sword], attacks: [{ name: 'Longsword', ability: 'str', prof: true, damageDice: '1d8', damageType: 'Slashing' }] }));
    await b.evaluate(`if (!Hotbar.isOpen) document.getElementById('btn-hotbar').click()`); await sleep(400);
    const spill = [];
    for (const w of [784, 900, 1000, 1200, 1400]) {
      await b.send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(500);
      const g = await b.evaluate(`(() => { const g = document.querySelector('#hotbar .hb-groups'); return { sw: g.scrollWidth, cw: g.clientWidth }; })()`);
      if (g.sw > g.cw) spill.push(`${w}px: ${g.sw - g.cw}px`);
    }
    check('the slots and the empty ones after them fit across, at every width', spill.length === 0, spill.join(', '));
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 950, deviceScaleFactor: 1, mobile: false }); await sleep(300);
    }

    check('no uncaught errors', b.errors.length === 0, b.errors.slice(0, 3).join(' | ').slice(0, 500));
  } finally {
    await b.close();
  }
}
(async () => {
  await mainProfile();
  await hotbarProfile();
  await wizardEveryClass();
  await emptyCacheOffline();
  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
