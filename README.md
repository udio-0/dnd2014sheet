# D&D 5e Character Sheet

A browser-based character sheet for **Dungeons & Dragons 5th Edition (2014)**, built with vanilla HTML, CSS, and JavaScript — no frameworks, no backend, no installation required.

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

## Data Source

Game content (races, classes, spells, items, feats, backgrounds) is loaded from [5etools](https://github.com/5etools-mirror-3/5etools-src), filtered to 2014 (5th Edition) sources only.

## Getting Started

1. Clone or download this repository
2. Open `index.html` in any modern browser
3. Click **New Character** and follow the creation wizard

No build step, no dependencies, no account required.

## Project Structure

```
index.html          — main entry point and app shell
style.css           — all styles and themes
js/
  app.js            — app bootstrap, themes, data loading
  router.js         — hash-based SPA router
  store.js          — central state management (localStorage)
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
```

## Browser Support

Works in any modern browser (Chrome, Firefox, Edge, Safari). Uses `localStorage` for persistence — private/incognito mode will not save data between sessions.

## License

Personal use. D&D and related content are trademarks of Wizards of the Coast.
