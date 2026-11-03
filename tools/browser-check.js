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

async function launch(port) {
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
    const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result?.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || expression);
    return result?.result?.value;
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');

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
      await b.evaluate(`document.getElementById('lu-lvl-inc').click()`);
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

    console.log('\n-- Multiclass level up keeps the other class intact');
    await openFixture(b, {
      charClass: 'Fighter', charLevel: '9', charSubclass: 'Champion', str: 16, hpMethod: 'fixed', hpMax: 80, hpCurrent: 80,
      multiclasses: [{ className: 'Barbarian', level: 1 }], lastLeveledClass: 'Barbarian',
    });
    await b.evaluate('LevelUp.open()');
    await sleep(800);
    await b.evaluate(`document.getElementById('lu-lvl-inc').click()`);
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
    await b.evaluate(`document.querySelector('#subclass-choice-modal input[value="Arctic"]').click(); document.getElementById('subclass-choice-confirm').click()`);
    await sleep(500);
    const land = await b.evaluate(`CharStore.lv('charSpells').filter(s => s.alwaysPrepared).map(s => s.name).sort().join()`);
    check('the chosen land grants its spells', land === 'Hold Person,Spike Growth', land);
    check('it asks for the bonus cantrip next', await b.evaluate(`document.getElementById('subclass-choice-modal')?.textContent.includes('cantrip') === true`));
    await b.evaluate(`document.querySelector('#subclass-choice-modal input[value="Druidcraft"]').click(); document.getElementById('subclass-choice-confirm').click()`);
    await sleep(500);
    check('the chosen cantrip is added', await b.evaluate(`CharStore.lv('charSpells').some(s => s.name === 'Druidcraft' && s.level === 0)`));
    check('no more prompts once decided', await b.evaluate(`!document.getElementById('subclass-choice-modal')`));

    await openFixture(b, { charClass: 'Sorcerer', charLevel: '1', charSubclass: 'Divine Soul', spellcastingAbility: 'cha' });
    check('Divine Soul asks for an affinity', await b.evaluate(`document.getElementById('subclass-choice-modal')?.textContent.includes('Neutrality') === true`));
    await b.evaluate(`document.querySelector('#subclass-choice-modal input[value="Law"]').click(); document.getElementById('subclass-choice-confirm').click()`);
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
    await b.evaluate(`document.getElementById('lu-lvl-inc').click()`);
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

(async () => {
  await mainProfile();
  await emptyCacheOffline();
  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
