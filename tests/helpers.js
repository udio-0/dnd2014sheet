// Loads the app's browser scripts into a Node sandbox with minimal stubs.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function fakeLocalStorage() {
  const map = new Map();
  return {
    failWrites: false,
    get length() { return map.size; },
    key(i) { return [...map.keys()][i] ?? null; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) {
      if (this.failWrites) throw new Error('QuotaExceededError');
      map.set(k, String(v));
    },
    removeItem(k) { map.delete(k); },
  };
}

// Returns the sandbox's window object, with the given scripts (paths from the repo root) loaded.
function loadScripts(...files) {
  const notices = [];
  const sandbox = {
    localStorage: fakeLocalStorage(),
    console,
    setTimeout,
    clearTimeout,
    document: { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null },
    AppNotice: { show: (key, message) => notices.push({ key, message }), clear() {} },
  };
  sandbox.window = sandbox;
  sandbox.notices = notices;
  vm.createContext(sandbox);
  for (const file of files) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sandbox, { filename: file });
  }
  return sandbox;
}

// The app's rule tables with every content pack registered.
function loadWithPacks(...before) {
  const packs = fs.readdirSync(path.join(ROOT, 'js/content')).filter(f => f.endsWith('.js')).map(f => `js/content/${f}`);
  return loadScripts(...before, 'js/resources.js', 'js/levelup.js', 'js/content-packs.js', ...packs);
}

// Objects from the sandbox have foreign prototypes; this makes them comparable with deepStrictEqual.
const plain = (value) => JSON.parse(JSON.stringify(value));

module.exports = { ROOT, loadScripts, loadWithPacks, plain };
