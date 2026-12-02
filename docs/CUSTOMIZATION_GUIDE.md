# Customer Customization Guide

> **v1.1 update — webcam removed.** Drawings now arrive from children's phones: the
> screen shows a QR code, the phone removes the background and sends the cut-out through
> Supabase, the screen saves it in IndexedDB and deletes it from Supabase. Sections of this
> document about the webcam, automatic capture, detection settings and the operator
> Magic-Wand editor describe v1.0 and no longer apply. Current flow: `README.md`
> ("How it works"), `supabase/README.md`, `docs/PRIVACY.md`.

How Vortigate creates and maintains customer editions of Doodle World.
One codebase, one engine — every customer difference is configuration.

## 0. What is configurable vs what is core

| Configurable (no code changes) | Core (requires Vortigate development) |
|---|---|
| Business name, logo, all colors, fonts | New procedural world builders |
| Welcome/loading screens & all UI text (locales) | New movement/animation profiles |
| Which worlds are enabled, default world | New interaction mechanics beyond bounce |
| Welcome messages, instructions, audio profiles | New environment behaviors |
| Camera/detection tuning profiles | The capacity rule (locked — see below) |
| Sector presets, language modes | |

## 1. The four customization levels (spec §14)

**Level 1 — Basic Branding** (config only)
Edit `branding.config.json`: businessName, logo (SVG/PNG), colors, typography,
welcome/loading screens, app icon (`assets/icons/`), powered-by visibility.

**Level 2 — Experience Customization** (config only)
`experience.config.json`: welcome messages + instructions (AR/EN), enabled worlds,
default world, audio volumes, name labels, spawn effects, sector preset, language
mode. `camera.config.json`: sensitivity profile, capture delay, stability.

**Level 3 — Custom Environment** (asset work + config)
A new world package per `docs/WORLD_CREATION_GUIDE.md` — Vortigate authors the GLB
environment (or a procedural builder), then ships it as a folder. No engine changes.

**Level 4 — Advanced Custom Experience** (Vortigate development)
Unique mechanics/interactions/effects: extend `world/characterManager.js` (movement
profiles), `world/worldEngine.js` (world hooks), or add interaction modules.
Document any engine change in the release notes.

## 2. Creating a new customer edition

1. Copy `customers/customer-template/` → `customers/<customer-name>/`.
2. Fill `branding.config.json` (logo, colors, business name).
3. Fill `experience.config.json` (worlds, messages, sector preset).
4. Copy the customer's world packages into `app/worlds/` (if any).
5. Replace `app/assets/icons/*` (PWA icon set — `tools/make-icons.py` reproduces the
   standard set; swap the source art for the customer's brand).
6. Update `app/manifest.webmanifest` (name, theme_color, background_color).
7. Regenerate precache and package: `npm run precache:gen`, then deploy per
   `docs/DEPLOYMENT_GUIDE.md`.
8. **Test 8 of the acceptance suite**: boot the edition, verify branding + worlds +
   capacity display (30, locked).

The completed `customers/sample-cafe/` shows a finished Level 1+2 edition for a café.

## 3. Sector presets (spec §15)

`app/config/sectors/presets.json` ships 7 presets (café, restaurant kids area, museum,
library, hotel/resort, events, retail/play). A preset seeds: welcome message (AR/EN),
recommended world, sound profile, colors, visual style, operator workflow hint,
interaction style. Applying one via Settings or config (`experience.sectorPreset`)
changes only those defaults — **never** capacity or camera safety limits.

## 4. Language modes (spec §16)

`language.config.json`:
- `"mode": "ar-en"` — both languages, toggle enabled (product default);
- `"mode": "ar-only"` / `"en-only"` — single language, toggle hidden.
All strings live in `app/locales/ar.json` + `en.json`; RTL/LTR, icon placement and
mixed-script rendering are handled by the i18n module + logical CSS.

## 5. The locked capacity rule (spec §9, §13)

`capacity.config.json` is a **product rule, not a customer setting**:
- `maxActiveCharacters` must be exactly **30** in both editions;
- `locked: true` — `core/config.js` **rejects the whole configuration** at startup if
  any capacity field is altered (the app shows a configuration error instead of
  starting with a broken rule);
- `capacityManager.createCapacityState()` also refuses any max ≠ 30 (unit-tested).
Do not "fix" this by editing the validator — it exists to protect the commercial
contract and long-session performance.

## 6. Customer asset checklist

| Asset | Where | Notes |
|---|---|---|
| Logo | `app/assets/branding/logo.svg` | SVG preferred, works on light/dark |
| Icons | `app/assets/icons/icon-{192,512}.png` + maskable + favicon | 1:1 PNG |
| Colors | `branding.config.json → colors` | Keep `paper` light for the UI |
| Welcome text | `experience.config.json → welcomeMessages` | AR + EN |
| Worlds | `app/worlds/` + `enabledWorlds` | Packages must validate |

## 7. Updating a customer edition (summary)

Core engine updates merge from the private core repository; customer configuration is
kept in the customer repository and **never overwritten**. Full procedure, version
migration and rollback in `docs/COMMERCIAL_OPERATIONS_GUIDE.md`.
