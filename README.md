# Doodle World

**Turn Every Child's Drawing Into a Living Adventure.**
**حوّل رسومات الأطفال إلى مغامرات تفاعلية تنبض بالحياة.**

Doodle World (by **Vortigate**) transforms children's paper drawings into animated 2D
characters that appear and move inside interactive 3D environments — automatically,
continuously, and **entirely offline** on one Host computer per venue.

A child places a drawing in front of the webcam → Doodle World detects it, captures it,
removes the background, turns it into a character → the character appears inside the
selected 3D world → the system is instantly ready for the next drawing. Up to **30 live
characters** share the world; drawing 31 gracefully replaces the oldest one (FIFO).

---

## What is in this repository

| Path | Contents |
|---|---|
| `app/` | The core application — operator UI, camera capture, image pipeline, 3D worlds, PWA. **One engine, two editions.** |
| `marketing/` | The bilingual marketing website (business-facing; no technical details exposed). |
| `config/` → `app/config/` | All customization: product, branding, language, experience, camera, capacity (locked), worlds. |
| `app/worlds/` | World packages (Magical Garden, Underwater Adventure, Outer Space, Enchanted Forest). |
| `customers/` | Customer edition template + a completed sample (Café). |
| `docs/` | All guides: architecture, world creation, customization, camera/imaging, assets, deployment, commercial operations, testing, privacy. |
| `tests/` | Automated test suite (`npm test` — 112 tests covering FIFO capacity, capture state machine, paper detection, homography, background removal, optimizer, config/i18n). |
| `tools/` | Dev server, precache generator, icon generator, release packager. |

## Quick start (2 minutes)

Requirements: Node.js ≥ 18, a webcam, Chrome/Edge.

```bash
# 1. Serve the app locally (no install step, no build step, zero dependencies)
node tools/serve.mjs            # → http://localhost:8080

# 2. Open http://localhost:8080 in Chrome/Edge
# 3. Allow camera access when prompted
# 4. Select a world → Start session → enter a child's name → hold a drawing in front of the camera
```

The first online visit caches every asset. Afterwards the experience runs **fully
offline** — verify with the "Offline ready" indicator on the dashboard.

Install as a desktop app: Chrome/Edge → address-bar install icon (or menu → Install
Doodle World). It then runs in a standalone window like a native app.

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

## Documentation

1. `docs/ARCHITECTURE.md` — system design, module map, data flow, privacy model.
2. `docs/WORLD_CREATION_GUIDE.md` — creating, exporting, packaging, validating and publishing new worlds (Blender/Maya/3ds Max/Unreal → GLB).
3. `docs/CUSTOMIZATION_GUIDE.md` — the 4 customization levels, customer editions, sector presets.
4. `docs/CAMERA_AND_IMAGE_PROCESSING.md` — camera setup, detection thresholds, background-removal engine, WebP optimization, troubleshooting.
5. `docs/ASSET_CREATION_GUIDE.md` — preparing GLB/GLTF, textures, audio, previews.
6. `docs/DEPLOYMENT_GUIDE.md` — local dev, production build, hosting, custom domains, HTTPS, PWA installation, offline verification, updates.
7. `docs/COMMERCIAL_OPERATIONS_GUIDE.md` — customer repositories, releases, update strategy, rollbacks.
8. `docs/TESTING_AND_ACCEPTANCE.md` — acceptance criteria mapping + manual test scripts (incl. the 20-drawing sequential test and 30-character FIFO test).
9. `docs/PRIVACY.md` — data handling statement for venues and parents.
10. `docs/ML_BACKGROUND_REMOVAL.md` — optional IMG.LY `isnet_quint8` neural engine: setup, offline, config, license.

## Product rules baked into the engine

1. Maximum **30 active characters** in BOTH editions; drawing 31 replaces the oldest
   (successful-addition order) — never before the new character has rendered.
2. A failed capture/processing **never** removes an existing character.
3. No backend, no accounts, no cloud image processing, no child devices, no QR codes.
4. Drawings stay on the Host computer; names live in session memory only and are wiped
   at session end.
5. Fully offline after the first install/caching visit.

## Implementation notes & honest limitations

- **Background removal** has two engines. The built-in CIELAB flood-fill engine (tuned
  for marker/crayon drawings on plain paper; zero downloads, always offline) is the
  default and the fallback. Optionally, the **IMG.LY `isnet_quint8`** neural model can be
  vendored into the app (`npm run vendor:imgly`) and is then used first — still fully
  offline — see `docs/ML_BACKGROUND_REMOVAL.md` (**AGPL-3.0 license: read it before shipping
  commercially**). Enclosed regions stay solid (a white face inside its outline). Low-quality
  results open the manual editor, whose default tool is the **Magic Wand**.
- **GLB world packages** are fully supported (loader + validator + guide). The four
  sample worlds ship as procedural builders so the ZIP has zero external asset
  dependencies.
- **Acceptance tests 1–5** (workflow, sequential capture, capacity, failure recovery,
  offline) are automated or scripted; the physical webcam 20-drawing sequence requires
  a real camera and is documented as a manual test script.

© Vortigate. All rights reserved. This is proprietary commercial software.
