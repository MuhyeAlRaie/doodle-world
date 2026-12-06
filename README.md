# Doodle World

**Turn Every Child's Drawing Into a Living Adventure.**
**حوّل رسومات الأطفال إلى مغامرات تفاعلية تنبض بالحياة.**

Doodle World (by **Vortigate**) turns children's paper drawings into animated 2D
characters that move inside interactive 3D worlds.

## v2.0 — Story Mode (وضع القصة)

One button on the client screen — **«ابدأ القصة (N)» / “Start the story (N)”** — turns the drawings that
are in the world right now (1–30) into the cast of a narrated mini-movie:

* **Automatic casting by number of drawings:** hero → best friend → wise one → trickster → helpers,
  and 12+ drawings are split into 2–4 named teams. Parts follow what each child said the drawing is
  (walks / flies / stays in place). Every child hears their own name during the cast reveal.
* **Narrator voice** with the children's names (browser text-to-speech — best with Microsoft Edge's
  natural Arabic/English voices), subtitles with highlighted names, synthesized music and sound effects.
* **Three stories, each in its own 3D stage:** The Lost Star (night valley), The Coral Treasure
  (reef), Trip to the Moon (planet → Moon). Chosen automatically by world, or picked in the panel.
* The world is untouched; drawings arriving during a story join the world quietly.
* Fix: drawings no longer appear upside-down (ImageBitmap ignores `flipY` in WebGL).

**v2.1 — stories as files + stage editor:** every story is a folder `app/stories/<id>/`
(`story.json` script · `stage.json` environment · optional `stage.html` = your own three.js page),
linked to worlds with `"worlds": [...]`. `npm run new-story -- <id> --ar "…" --en "…" --html file.html --world <world>`
creates one; `stage-editor.html?story=<id>` moves / hides / resizes objects, places marks, sets the camera
and previews the story; `npm run check-stories` validates everything (also in CI).

Guide (AR): [`docs/STORY_MODE_GUIDE.md`](docs/STORY_MODE_GUIDE.md) · code: `app/src/story/` ·
tests: `tests/storyRoles.test.mjs`. **Before deploying this copy as its own site, change `app/CNAME`.**

## How it works (v1.1 — phone + QR code)

```
 Client PC (GitHub Pages)                 Child's phone                       Supabase
 ───────────────────────                  ─────────────                       ────────
 picks a world → full-screen world
 shows a QR code  ───── scan ─────►  upload.html opens
                                     📸 photo of the drawing
                                     ✂️ background removed ON THE PHONE
                                     🦋 child picks what it is
                                        (walks / hops / flies / swims / stays…)
                                     ✍️ optional first name
                                     Send ──────── insert 1 row ──────────►  doodle_uploads
 ◄──────────────── realtime ping (instant) / poll every 6 s ───────────────
 fetch row → save in this browser (IndexedDB) → add to the world
 at the right place with the right movement → DELETE the row from Supabase
```

* **Every client has its own QR code.** It is generated once per browser (a random
  132-bit screen id) and stays the same across reloads; 50 clients = 50 independent
  screens on the same Supabase project. *Settings → Phones & QR code* can issue a new one.
* **The child decides the type** on the phone. Each world defines its own types in
  `worlds/<id>/world.json → characterTypes` (place in the world + movement):

  | World | Types |
  |---|---|
  | Magical Garden | 🚶 walks · 🐰 hops · 🦋 flies in the sky · 🌷 stays in place (back row) |
  | Underwater Adventure | 🐟 swims · 🦀 walks on the sea floor · 🪼 floats slowly · 🌿 stays on the floor |
  | Outer Space | 🧑‍🚀 floats/orbits · 🚀 zooms fast · 🪐 spins in place (far back, high) |
  | Enchanted Forest | 🧝 walks · 🐸 hops · 🧚 flies · 🍄 stays in place |

  Movement profiles: `wander`, `hop`, `swim`, `fly`, `drift`, `float`, `sway`.
* **Drawings stay in the world.** They are saved in the client's browser (IndexedDB)
  and come back after a reload, restart or power cut. Supabase only holds a drawing
  for the few seconds until the screen has saved it.
* **30 characters per world (locked, FIFO):** when the 31st arrives, the oldest leaves
  the world *and* is deleted from the browser — after the new one is visible.
* **No webcam, no automatic capture** any more — those modules were removed.

## What is in this repository

| Path | Contents |
|---|---|
| `app/index.html` | The client screen (operator dashboard → full-screen world + QR code). |
| `app/upload.html` | The phone page opened by the QR code (`src/mobile/`). |
| `app/src/remote/` | QR/URL protocol, Supabase client, screen inbox. |
| `app/src/core/characterStore.js` | Saved characters (IndexedDB). |
| `app/src/world/characterTypes.js` | Type → placement + movement. |
| `app/config/remote.config.json` | **Supabase URL + anon key** (fill this in). |
| `supabase/` | `setup.sql` (table + Row Level Security) and the setup guide. |
| `app/worlds/` | World packages incl. their `characterTypes`. |
| `tests/` | `npm test` — protocol, character types, capacity, imaging, config/i18n. |
| `tools/` | Dev server, precache generator, vendoring scripts, release packager. |

## Quick start

1. **Supabase** — follow [`supabase/README.md`](supabase/README.md): run `setup.sql`, copy
   the project URL + anon key into `app/config/remote.config.json`.
2. **Deploy** — push to `main`; the GitHub Action runs the tests and publishes `app/` to
   GitHub Pages (custom domain in `app/CNAME`).
3. **Each client** opens the site on their PC (Chrome/Edge), picks a world → **Start**.
   The world fills the screen with the QR code in the corner.
4. **A child** scans the QR code, photographs the drawing, picks what it is, sends.
   It appears in that client's world within a second (or ≤ 6 s without Realtime).

Local preview of the screen: `node tools/serve.mjs` → http://localhost:8080
(phones need the deployed HTTPS address).

## Run the automated tests

```bash
npm test        # node --test tests/*.test.mjs — no dependencies needed
```

## Standard vs Custom Branded Edition

Both editions are **the same codebase** — every difference is configuration
(`app/config/*.json` + `app/worlds/`):

| | Standard Edition | Custom Branded Edition |
|---|---|---|
| Branding | Doodle World identity | Customer logo, colors, fonts, screens (`branding.config.json`) |
| Worlds | 4 ready-made worlds | Selected + custom-built world packages |
| Messages / audio | Defaults | Configurable per venue (`experience.config.json`) |
| Capacity | **30 characters, FIFO, locked** | **30 characters, FIFO, locked** |
| Setup effort | None | Configuration only (Levels 1–2), Vortigate services for Levels 3–4 |

The capacity rule is enforced by code (`src/core/config.js` validates
`capacity.config.json`; `src/world/capacityManager.js` refuses any maximum other than
30). Customer configurations **cannot** override it — see
`docs/CUSTOMIZATION_GUIDE.md`.

## v1.2 — Clients, plans, demo & procedural worlds

* **One deployment, many clients:** each client is `app/clients/<id>/client.json` and opens
  `https://dw-app.vortigate.com/?client=<id>`. Plans: `demo` (5 min per world session,
  2 drawings per world, nothing saved), `standard` (ready-made worlds, login, subscription
  dates, 30 characters FIFO), `private-world` (one private world, login, dates, 30 FIFO).
  Guide: [`docs/CLIENTS_AND_PLANS_GUIDE.md`](docs/CLIENTS_AND_PLANS_GUIDE.md).
* **Launch Demo** on the marketing site → `?client=demo` (`app/clients/demo/client.json`).
* **New worlds without code:** `npm run new-world -- <id> --en "…" --ar "…" --public` creates a
  `recipe` world described entirely in `world.json`. Guide:
  [`docs/PROCEDURAL_WORLD_GUIDE.md`](docs/PROCEDURAL_WORLD_GUIDE.md). Example: `candy-land`.
* **Worlds from a stand-alone three.js HTML page:** `npm run new-world -- <id> --html worlds-source/<file>.html …`
  runs the page unchanged as a world (builder `html-scene`, §9 of the guide). Example: `uno-cafe`.
* Tools: `npm run new-client`, `npm run new-world`, `npm run hash-password`, `npm run check-clients`.

## Documentation

0. `docs/CLIENTS_AND_PLANS_GUIDE.md` — **(AR)** clients, plans, subscriptions, passwords, demo.
0. `docs/PROCEDURAL_WORLD_GUIDE.md` — **(AR)** adding procedural worlds with the recipe builder.
0. `docs/MANUAL_HTML_WORLD_GUIDE.md` — **(AR)** adding a world from an HTML file by hand, step by step (no tools).
1. `docs/ARCHITECTURE.md` — system design, module map, data flow, privacy model.
2. `docs/WORLD_CREATION_GUIDE.md` — creating, exporting, packaging, validating and publishing new worlds (Blender/Maya/3ds Max/Unreal → GLB).
3. `docs/CUSTOMIZATION_GUIDE.md` — the 4 customization levels, customer editions, sector presets.
4. `docs/CAMERA_AND_IMAGE_PROCESSING.md` — background-removal engine + WebP optimization (now run on the phone; webcam sections are v1.0 history).
5. `docs/ASSET_CREATION_GUIDE.md` — preparing GLB/GLTF, textures, audio, previews.
6. `docs/DEPLOYMENT_GUIDE.md` — local dev, production build, hosting, custom domains, HTTPS, PWA installation, offline verification, updates.
7. `docs/COMMERCIAL_OPERATIONS_GUIDE.md` — customer repositories, releases, update strategy, rollbacks.
8. `docs/TESTING_AND_ACCEPTANCE.md` — acceptance criteria mapping + manual test scripts (incl. the 20-drawing sequential test and 30-character FIFO test).
9. `docs/PRIVACY.md` — data handling statement for venues and parents (updated for v1.1).
10. `docs/ML_BACKGROUND_REMOVAL.md` — optional IMG.LY `isnet_quint8` neural engine: setup, offline, config, license.
11. `supabase/README.md` — Supabase setup, security model, capacity for 50+ clients.

## Product rules baked into the engine

1. Maximum **30 active characters** per world in BOTH editions; drawing 31 replaces the
   oldest (successful-addition order) — never before the new character has rendered.
2. A failed or invalid upload **never** removes an existing character.
3. Background removal runs **on the child's phone**; only the finished transparent
   cut-out (WebP, ~100–300 KB) is uploaded.
4. Supabase is a transit mailbox only: the screen deletes each drawing right after
   saving it. Drawings and first names are then kept only in that client's browser.
5. The world itself (assets, engine) still works offline after the first visit;
   receiving new drawings needs internet on both the phone and the PC.

## Implementation notes & honest limitations

- **Phone background removal** uses the built-in engine (paper detection → perspective
  correction → CIELAB flood-fill) — no download, ~1–3 s on a phone. Best results: whole
  sheet visible, on a darker table, photographed from above. If no sheet edge is found
  the whole photo is used and the child sees a hint. The optional neural model can be
  enabled for phones with `mobile.backgroundRemoval.engine: "auto"` (≈40 MB per phone,
  AGPL-3.0 — see `app/vendor/imgly/README.md`).
- **Saved characters are per browser.** Clearing browser data, a different browser or a
  different PC starts with an empty world. The app asks the browser for persistent
  storage to avoid automatic eviction.
- **Realtime is optional**: without it the screen polls every `pollIntervalMs` (6 s).
- The manual Magic-Wand editor belonged to the webcam flow and was removed; a child
  simply retakes the photo.

© Vortigate. All rights reserved. This is proprietary commercial software.
