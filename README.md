# D&D 5e Character Sheet

A browser-based character sheet for **Dungeons & Dragons 5th Edition (2014)**, built with vanilla HTML, CSS, and JavaScript — no frameworks, no backend, no installation required.

**Use it online:** https://udio-0.github.io/dnd2014sheet/

## Features

- **Character Creation Wizard** — guided step-by-step setup for race, class, background, ability scores, and starting equipment
- **Live Character Sheet** — all stats, saves, skills, and modifiers calculated automatically from your character data
- **Combat Tracker** — HP management, AC, initiative, attacks, and conditions
- **Spellcasting** — spell slots, cantrips, prepared spells, and spell save DC / attack bonus
- **Inventory** — item management with weight tracking and a Bag of Holding
- **Level Up System** — ASI (Ability Score Improvements), hit point rolls, and new class features
- **Dice Roller** — inline dice rolling with result toasts showing dice result and modifier
- **Limited Resources** — tracking for class features like Rage, Ki, Bardic Inspiration, etc.
- **Themes** — multiple light and dark visual themes with font selection
- **Local Storage** — all character data is saved in the browser; nothing is sent to a server

## Where your data goes

- Characters, notes, and settings stay in your browser's `localStorage`, plus a local folder if you connect one. Use **Back Up Everything** on the home page to download it all as one file; importing that file restores it.
- Game content is downloaded from the [5etools 2014 mirror](https://github.com/5etools-mirror-3/5etools-2014-src), pinned to one commit (see `js/rules-cache.js`) and kept in the browser's IndexedDB. The first load needs internet access; after that the app works offline, and data only changes when you choose **Rules Data → Check for Updates**.

## Getting Started

1. Clone or download this repository
2. Open `index.html` in any modern browser
3. Click **New Character** and follow the creation wizard

No build step, no dependencies, no account required. The first load needs internet access.

## Project Structure

```
index.html          — main entry point and app shell
style.css           — all styles and themes
js/
  notice.js         — warning banners
  rules-cache.js    — pinned rules data, offline cache, update dialog
  app.js            — app bootstrap, themes, data loading
  router.js         — hash-based SPA router
  store.js          — central state management (localStorage), backups, save-format migrations
  data.js           — 5etools data fetching and game helpers
  wizard.js         — character creation wizard
  sheet.js          — main character sheet view
  combat.js         — combat tab logic
  home.js           — character select / home screen
  levelup.js        — level up flow
  resources.js      — limited resource tracking
  notes.js          — character notes tab
  dice.js           — dice rolling engine and result toasts
  conditions.js     — condition system
  filesync.js       — optional file system persistence
  content-packs.js  — registers subclass packs and tracks choices made from them
  content/          — one file per subclass, 124 in all
tests/              — unit tests
tools/
  audit-rules.js    — compares rule tables with 5etools 2014 data
  browser-check.js  — end-to-end checks in headless Edge or Chrome
```

## Development

These need [Node.js](https://nodejs.org) 22 or newer. The app itself doesn't.

```
node --test "tests/*.test.js"    # unit tests
node tools/audit-rules.js        # rule tables vs source data; exits 1 on mismatches
node tools/browser-check.js      # end-to-end, using throwaway browser profiles
```

To change the save format, append a function to `CharStore.MIGRATIONS` in `js/store.js`.

### Subclass packs

Rules text comes from the rules data, so a pack in `js/content/` only says what the sheet automates for that subclass: limited-use features, granted spells, expanded spell lists, and choices the player makes. `js/content-packs.js` describes each field. To add one, copy a file, name it exactly as the rules data does, and add its `<script>` tag to `index.html`.

Every pack starts as `review: { status: 'unreviewed' }`: its values come from 5etools, not the book. Change it to `verified` once you've compared it with your copy. If they disagree, the book wins, so change the pack.

## Browser Support

Works in any modern browser (Chrome, Firefox, Edge, Safari). Uses `localStorage` for persistence — private/incognito mode will not save data between sessions.

## License

Personal use. D&D and related content are trademarks of Wizards of the Coast.
