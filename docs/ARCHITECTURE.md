# Architecture — Doodle World (Local Host Edition)

> **v1.1 update — webcam removed.** Drawings now arrive from children's phones: the
> screen shows a QR code, the phone removes the background and sends the cut-out through
> Supabase, the screen saves it in IndexedDB and deletes it from Supabase. Sections of this
> document about the webcam, automatic capture, detection settings and the operator
> Magic-Wand editor describe v1.0 and no longer apply. Current flow: `README.md`
> ("How it works"), `supabase/README.md`, `docs/PRIVACY.md`.

Vortigate © 2026. Proprietary.

## 1. Architectural decision

Doodle World is a **standalone, browser-based application running on ONE Host computer
per venue**. Everything — camera capture, detection, image processing, character
creation, 3D rendering, audio — happens locally in the Host browser. There is **no
backend, no database, no cloud service, no accounts**. After installation and the first
caching visit, the venue can operate indefinitely **without internet**.

This decision drives every other choice:

| Requirement | Architectural consequence |
|---|---|
| Must run offline | Pure static app (HTML/CSS/JS + vendored assets), service-worker precache of the entire shell |
| No server to install/maintain | Any static file server works (`node tools/serve.mjs`, nginx, any static host) |
| Camera access | `getUserMedia` on the Host browser; requires HTTPS or `localhost` |
| Two editions, one codebase | 100% config-driven (`app/config/*.json`, world packages) |
| Privacy (children) | Drawings and names never leave the device; names in session memory only |
| Long sessions (hours) | Careful GPU/memory disposal, clamped render loop, storage monitoring |

## 2. Technology choices and why

| Layer | Choice | Why |
|---|---|---|
| Rendering | **three.js r160 (vendored, ESM + import map)** | Mature WebGL engine; GLTFLoader for GLB worlds; no build step needed when vendored |
| App code | **Vanilla ES modules, zero npm dependencies** | No bundler = deterministic offline precache, simple maintenance, fast loads |
| Language | Modern JavaScript (ES2022) | Runs in target browsers (modern Chrome/Edge) untranspiled |
| CV / detection | **Custom pixel pipeline (pure JS)** | Otsu threshold + connected components + corner extremes; node-testable, no WASM download |
| Perspective | 4-point **homography (DLT)** + bilinear warp | Corrects paper skew with ~80 lines of pure math |
| Background removal | **CIELAB flood-fill + local paper model + two-tier tolerance engine** | Tuned for crayon/marker on paper; no model weights; offline by construction |
| Optimization | Canvas `toBlob('image/webp')` quality ladder | Targets 100–150 KB, preferred max 300 KB; PNG fallback |
| PWA | Hand-written service worker + generated `precache.js` | Versioned cache, readiness checks, repair flow |
| Fonts | Baloo 2 (Latin) + Baloo Bhaijaan 2 (Arabic), vendored woff2 | Playful, bilingual, offline |
| Audio | WebAudio synth pads + SFX | Zero audio files → nothing to cache, world.json can point to real recordings later |
| Tests | `node:test` | Zero-dependency, runs in CI |

## 3. Module map

```
app/src/
  main.js                     boot: settings → configs → i18n → PWA → UI
  core/
    config.js                 loads + validates all config; enforces capacity lock
    i18n.js                   AR/EN dictionaries, RTL/LTR direction
    events.js                 tiny pub/sub decoupling every module
    errors.js                 ErrorCode taxonomy, bilingual messages, diagnostics ring buffer
    storage.js                operator settings (localStorage) + quota monitoring
    session.js                ORCHESTRATOR: camera → capture → pipeline → character → reset
    audio.js                  WebAudio ambient pads + SFX
  camera/
    cameraManager.js          getUserMedia, device selection, failure mapping, frame grab
    paperDetector.js          Otsu → components → corners → brightness/blur gates (pure)
    captureController.js      PURE state machine + duplicate-prevention reference grid
  imaging/
    pipeline.js               warp → rotate → BG removal → optimize (timeout-guarded)
    homography.js             DLT solve, invert, warp, rotate (pure)
    backgroundRemoval.js      CIELAB flood-fill BG removal, local paper model, feather, despeckle (pure)
    optimizer.js              trim, resize, WebP ladder, PNG fallback (pure decision core)
    manualEditor.js           crop/rotate/erase/restore/undo engine
  world/
    worldEngine.js            three.js scene, manifest-driven lights/camera, GLB or builder
    worldLoader.js            manifest fetch + validation
    characterManager.js       sprites, movement profiles, labels, FIFO + disposal
    capacityManager.js        THE 30-character FIFO rule (pure)
  worlds/                     procedural builders: garden, underwater, space, forest
  ui/                         dashboard, sessionView, editorView, components
  pwa/                        register.js, readiness.js
```

Pure modules (no DOM) are unit-tested directly in Node; browser-only modules are smoke-tested
in a headless browser (see `docs/TESTING_AND_ACCEPTANCE.md`).

## 4. The character pipeline (the product's heart)

```
video frame ──▶ paperDetector (240px) ──▶ present? + stable N frames + delay
                     │
                     ▼
        full-res grab (cameraManager.grabFrame)
                     │
                     ▼
        homography warp (quad → rect) ─▶ upright rotation
                     │
                     ▼
        backgroundRemoval (LAB flood fill, local paper model, two-tier, feather, despeckle)
                     │                     │
                     │                     └─ fg < 2% ──▶ manual editor offer
                     ▼
        optimizer (trim → resize → WebP 100–150 KB → PNG fallback)
                     │
                     ▼
        characterManager.add ──▶ sprite in scene ──▶ first rendered frame
                     │                                       │
                     ▼                                       ▼
        machine 'processOk' ──▶ FIFO: if 30/30 → evict oldest (dispose GPU)
                     │
                     ▼
        machine LOCKED (same paper blocks duplicates) ──▶ removed? ──▶ cooldown ──▶ ready
```

Reliability rules (spec §9.3):
- The new character is fully prepared and rendered BEFORE the oldest is evicted.
- Any failure throws a `DoodleError` → no `registerAdd` → world untouched → operator retries.
- FIFO order = successful addition order, independent of names/timestamps.

## 5. World package system

Each world is a folder under `app/worlds/<id>/` with `world.json` (manifest: names,
descriptions, lighting, camera, spawn points, boundaries, scale, movement profile,
animation profile, audio, compatibility). Environments are either:

- `environment.type = "procedural"` → a builder in `app/src/worlds/` (the 4 sample
  worlds; zero external assets), or
- `environment.type = "glb"` → `environment.glb` authored externally (loaded with
  three.js GLTFLoader; see the world creation guide).

Manifests are validated on load (`worldLoader.validateManifest`); invalid packages are
rejected with `WORLD_INVALID` and never crash the app. World #4 (Enchanted Forest)
was added purely as a package + builder to prove extensibility.

## 6. PWA & offline model

- `tools/gen-precache.mjs` scans `app/` and generates `precache.js` (imported by the
  service worker). Regenerate **before every release** (`npm run precache:gen`).
- Install caches every asset one-by-one with a hard per-request timeout (a slow or
  redirecting URL can never stall installation) — verified: 66/66 assets cached.
- `readiness.js` asks the SW (MessageChannel) for the missing-asset list; the dashboard
  shows an offline-readiness chip; Settings offers **Repair offline files** (requires
  one online visit; re-fetches only what is missing).
- Updates: bump `APP_VERSION` in `sw.js` → new cache name → old caches deleted on
  activate → clients notified (`SW_UPDATED`). Customer configs are runtime files, not
  touched by SW updates.

## 7. Privacy model (spec §20)

- Drawings: camera frames and processed images exist only in JS memory / canvas /
  WebP blob. Nothing is uploaded; nothing is written to disk except:
  - operator settings (localStorage, no child data),
  - the SW cache (app code only).
- Names: held in one JS variable, attached to a sprite label, cleared when consumed
  (after the character is added) and at session end.
- Session end (`SessionManager.endSession`): stops camera tracks, clears all
  characters + GPU resources, wipes names/frames/state, stops audio.
- Diagnostics: bounded in-memory log (250 entries), no personal data, exportable from
  Settings for support.

## 8. Performance engineering

- Detection runs on a 240 px-wide frame at ~11 Hz — negligible CPU; capture is full-res.
- Render loop clamps dt (max 50 ms) to survive GC pauses; pixelRatio capped at 2.
- Removed characters dispose texture + material + label texture; world rebuild never
  happens on FIFO replacement.
- Sprites use `depthWrite:false`, `alphaTest:0.08`; world geometry uses shared
  materials and low-poly primitives (verified ~60 fps with 30 characters in headless).
- Tab hidden → rAF throttles automatically; audio suspends on session end only.
