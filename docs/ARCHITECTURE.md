# Architecture — Doodle World

> **Current repository architecture (v1.2.0).** This document describes the implementation
> present in this repository: phone-based drawing submission, Supabase as a short-lived
> relay, browser-local character persistence, client plans/licensing, and packaged worlds.
> It supersedes the earlier local-webcam architecture. There is no webcam capture flow in
> the current application.

Vortigate © 2026. Proprietary commercial software.

## 1. Product and runtime model

Doodle World turns a child's paper drawing into a transparent 2D character that moves in a
browser-rendered 3D environment. It is a static web application/PWA deployed from `app/`
(typically through GitHub Pages). A venue uses a **screen computer** to run the world and
show a QR code. A child's phone opens the upload page from that QR code, prepares the image
locally, and sends the finished image through Supabase to the matching screen.

The system has three runtime participants:

1. **Screen application** — loads the client configuration and world, renders the 3D scene,
   displays the screen-specific QR code, receives drawings, and stores characters in that
   browser's IndexedDB.
2. **Phone upload application** — captures or selects a photo, corrects orientation and
   perspective, removes the background, shows a review preview, collects the character type
   and optional first name, and sends the resulting transparent image.
3. **Supabase relay** — temporarily transports upload rows and realtime notifications. It is
   not the permanent character database. The screen deletes each row after handling it.

The screen and phone need internet connectivity to exchange new drawings. The cached app
shell and already-saved characters can remain available offline after the first successful
load; offline operation does not provide a path for a phone to deliver a new drawing.

## 2. Architectural decisions

| Requirement | Current implementation |
|---|---|
| No webcam on the screen | Photo capture and image preparation happen on the child's phone (`app/upload.html`, `src/mobile/`). |
| Match each phone to one screen | A persistent random screen ID is encoded in that screen's QR/upload URL. |
| Keep image processing private to the phone until send | Photo decode, paper detection, perspective correction, background removal and optimization run client-side on the phone. |
| Deliver drawings promptly | Supabase Realtime broadcast is the fast path; polling is the recovery path. |
| Avoid retaining drawings in the relay | The screen fetches, decodes, handles, and then deletes the corresponding Supabase row. |
| Retain characters between sessions | IndexedDB stores each accepted character per world and per browser. |
| Support several customers from one deployment | `app/clients/<id>/client.json` selects plan, login, subscription, branding and permitted worlds. |
| Support multiple world authoring methods | World packages can use registered procedural builders, recipe descriptions, standalone HTML scenes, or GLB environments where supported. |
| Enforce product capacity | The engine enforces a locked maximum of 30 active characters with FIFO replacement. |
| Work offline after installation | A service worker precaches the app shell and exposes readiness/repair checks. |

## 3. Technology and dependencies

| Layer | Implementation | Responsibility |
|---|---|---|
| Application | Vanilla JavaScript ES modules | No application bundler is required; browser modules are loaded directly. |
| 3D rendering | Vendored Three.js and local addons | Scene, camera, lights, world content, 2D character sprites and render loop. |
| World assets | JSON manifests, procedural builders, HTML scene packages, and GLB support in the engine | Defines each environment and its behavior/configuration. |
| Image processing | Canvas/ImageBitmap and pure-JavaScript imaging modules | Phone-side image decode, paper detection, perspective correction, background removal and output optimization. |
| Relay | Supabase client (vendored) | Insert-only phone submission, screen-side row retrieval/deletion, and Realtime broadcast. |
| Local persistence | IndexedDB | Stores character blobs and metadata on the screen browser. |
| Operator preferences | localStorage | Stores non-character UI/operator preferences and selected client/login state as applicable. |
| PWA | Hand-written service worker and generated precache list | Offline shell caching, update lifecycle and cache readiness/repair. |
| Localization | JSON dictionaries and JavaScript i18n module | Arabic/English interface with RTL/LTR handling. |
| Audio | Web Audio API + browser Speech Synthesis API | Ambient audio, sound effects, and optional Story Mode narration. |
| Tests/tooling | Node.js 18+, `node:test`, repository scripts | Automated tests, local server, client/world generation and release packaging. |

There is no application server or custom backend in this repository. Supabase is an external
managed service used only for the temporary transport workflow described below. The public
Supabase key is client-side by design; access restrictions depend on the SQL schema and Row
Level Security policies in `supabase/setup.sql`.

## 4. Repository map

```text
app/
  index.html                    Screen application entry page
  upload.html                   Phone upload page
  sw.js                         Service worker
  precache.js / precache.json   Generated app-shell asset list
  config/
    product.config.json         Product identity and version
    branding.config.json        Default brand and colors
    language.config.json        Language mode/default
    experience.config.json      Worlds, session, audio and visual behavior
    capacity.config.json        Locked 30-character policy
    remote.config.json          Supabase relay and phone image settings
    worlds.config.json          World package root/manifest and loading defaults
    sectors/presets.json        Optional sector presets
  clients/<id>/client.json      Per-customer plan, access, subscription and overrides
  worlds/<id>/                  World package: world.json, preview, optional scene/assets
  src/
    main.js                     Application bootstrap, license gate and view routing
    core/                       Config, license, session, IndexedDB store, events, errors, audio, i18n
    mobile/                     Phone photo preparation and upload sender
    imaging/                    Paper detection, perspective correction, removal, optimization
    remote/                     Screen-specific QR protocol, Supabase client and inbox
    world/                      Three.js engine, world loader, character sprites/types/capacity
    worlds/                     Registered procedural/recipe/HTML scene builders
    ui/                         Dashboard, login/session views and shared UI components
    pwa/                        Service-worker registration and offline readiness
supabase/
  setup.sql                     Relay table and RLS policies
  README.md                     Supabase project setup
  cleanup.sql                   Optional cleanup support, if present
customers/                      Customer operational examples/templates
worlds-source/                  Source HTML assets for imported standalone worlds, if present
docs/                           Architecture, operations, creation and acceptance guides
tests/                          Node test suites
tools/                          Local server, generators, validators and release scripts
```

The actual repository contents are authoritative. Some directories listed above are optional
or may be absent in a particular checkout; for example, standalone HTML source files may be
kept outside `app/worlds/` and copied into a world package by the world-generation workflow.

## 5. Application bootstrap and customer access

`app/src/main.js` is the screen application entry point. Its boot sequence is:

1. Load operator/browser settings.
2. Resolve and fetch `app/clients/<id>/client.json` (the public demo is the default when no
   customer is selected).
3. Load and validate the product, branding, language, experience, capacity, remote and world
   configuration through `core/config.js`.
4. Apply configured brand colors and initialize Arabic/English localization.
5. Configure audio defaults and global error notifications.
6. Evaluate the client's plan/subscription and require login when the client configuration
   defines authentication.
7. Render the login, blocked, demo-ended or dashboard view.
8. Register the service worker and check offline readiness.

The selected client is normally provided through `?client=<id>`. The client configuration
controls the plan, permitted world IDs, default world, optional login credentials, subscription
period, display name, contact link and optional branding/experience overrides. Customer
folders beginning with `_` are templates and are not valid customer IDs.

### Plans in the current product model

- **demo** — public demonstration without customer login; session duration and maximum
  drawings per world are configured in the demo client record. Demo drawings are not written
  to the persistent character store.
- **standard** — customer login and subscription dates, with access to the configured set of
  ready-made worlds.
- **private-world** — customer login and subscription dates, intended for one customer-specific
  world.

The exact client data is defined in `app/clients/`; this document does not replace the
validation rules in `core/license.js` or `docs/CLIENTS_AND_PLANS_GUIDE.md`.

## 6. Drawing submission and processing pipeline

### 6.1 End-to-end sequence

```text
Screen browser                           Child phone                         Supabase
--------------                           -----------                         --------
resolve client + world
create/reuse screen ID
show screen-specific QR
        |                                    |
        |<---------- scan QR ----------------|
        |                               open upload.html
        |                               take/select photo
        |                               decode upright image
        |                               detect paper / refine corners
        |                               perspective correction
        |                               remove background
        |                               optimize transparent image
        |                               preview + choose type/name
        |                               press Send
        |                                    |---- INSERT upload row ----->
        |<--------- realtime ping ------------|                            |
        | or poll for pending rows                                         |
        |---- SELECT row by ID/session ----------------------------------->|
        | decode image blob                                                |
        | save to IndexedDB (non-demo)                                     |
        | create and render character sprite                               |
        | apply FIFO replacement if required                               |
        |---- DELETE handled row ----------------------------------------->|
```

Realtime is an optimization, not a delivery guarantee. The screen also polls the configured
relay table at `pollIntervalMs` (default 6000 ms), so a lost broadcast can still be recovered.
Rows are processed sequentially by the inbox to avoid concurrent character additions.

### 6.2 Phone-side image pipeline

The phone implementation is in `src/mobile/prepare.js` and the reusable image modules are in
`src/imaging/`:

1. **Decode and orientation** — `decodePhoto()` uses `createImageBitmap()` with
   `imageOrientation: 'from-image'`; a fallback uses an HTML image element for older Safari.
   The photo is scaled so its longest side does not exceed the configured `maxPhotoSide`
   (default 2400 px).
2. **Paper detection** — `paperDetector.js` analyzes a 240 px-wide working copy to estimate
   the paper boundary.
3. **Corner refinement** — `cornerRefiner.js` refines detected corners against the full-size
   pixel data.
4. **Perspective correction** — `pipeline.js` and `homography.js` warp the paper quadrilateral
   into a rectangular image and apply the required upright rotation.
5. **Background removal** — `removalEngine.js` selects the configured engine. The built-in
   LAB engine uses `backgroundRemoval.js`; an optional neural path is implemented in
   `mlRemoval.js` when its model assets/dependencies are supplied.
6. **Fallback when paper edges are not found** — the whole photo is treated as the input paper
   and background removal is attempted on that image. The returned result marks
   `usedWholePhoto` so the UI can explain the lower-confidence path.
7. **Optimization** — `optimizer.js` trims transparent bounds, constrains output dimensions
   (phone flow currently requests a maximum dimension of 1024 px), and encodes WebP with PNG
   fallback as implemented by the optimizer.
8. **Review and send** — the phone shows the processed transparent result. The user chooses a
   character type and may enter a first name. No image is uploaded until Send is pressed.

The default relay configuration selects `mobile.backgroundRemoval.engine: "lab"`. The
experience configuration also contains imaging settings for the optional neural engine;
which engine is used by the phone is determined by the remote/mobile settings passed to
`prepareDrawing()`. Keep these settings aligned when changing deployment configuration.

### 6.3 Relay contract and deletion behavior

The phone uses `src/mobile/sender.js` to insert one row into the configured table. It does not
list or read pending drawings. The screen's `src/remote/inbox.js` subscribes to the screen's
broadcast channel and polls for rows matching its `session_id`/screen ID. It retrieves the
image payload, validates size and MIME signature, decodes it to a Blob, invokes the session
callback, and deletes the row after handling. Invalid or unprocessable rows are discarded and
removed so they cannot loop indefinitely.

The relay stores the image as base64 in the row, alongside its ID, screen/session ID, world ID,
character type, optional child name, MIME value and timestamp. The schema and RLS policies in
`supabase/setup.sql` are the authoritative definition of allowed operations. The browser-side
public key is not a secret; never replace RLS with trust in the key itself.

## 7. Session orchestration and local character persistence

`core/session.js` owns the screen session lifecycle:

1. Construct and initialize `WorldEngine`.
2. Load and validate the selected world's `world.json`.
3. Load the environment into the Three.js scene.
4. Construct `CharacterManager` with the locked capacity configuration.
5. Start the render loop and world ambient audio.
6. For non-demo plans, restore the selected world's saved character records from IndexedDB.
7. Open the Supabase inbox and begin receiving phone submissions.

When a drawing arrives, the session attempts to save the record in IndexedDB before adding it
to the scene. If local persistence fails, the session can still attempt to display the drawing,
but it will not survive a reload. If character creation fails after a successful save, the
record is removed again. FIFO replacement events remove the corresponding saved record so the
store mirrors the active world.

### IndexedDB record

The `doodle-world` database (version 1) contains the `characters` object store, keyed by `id`,
with a `worldId` index. A record has the shape:

```js
{
  id,
  worldId,
  type,
  name,
  blob,
  createdAt
}
```

Characters are scoped to the current browser profile and origin. They are not synchronized
between PCs, browsers or venues. Clearing browser site data can remove them. The application
requests persistent browser storage on a best-effort basis, but the browser retains control of
storage eviction.

The demo plan intentionally skips persistence and starts each demo session with an empty
world. Ending a normal session disposes the active scene and inbox but keeps saved characters
for the next session. The operator's clear-world action removes both live characters and their
saved records.

## 8. World package and rendering architecture

### 8.1 World packages

World packages live under `app/worlds/<world-id>/`. A package normally contains:

- `world.json` — manifest with identity, version, localized name/description, environment
  configuration, lighting, camera, spawn points, boundaries, character scale, movement and
  animation profiles, audio and character types.
- `preview.webp` — dashboard preview image.
- Optional assets such as `scene.html`, GLB files, textures or audio, depending on the
  environment strategy.
- Optional `README.md` with package-specific notes.

`app/worlds/index.json` lists the available world IDs. The configured world root and manifest
filename are in `app/config/worlds.config.json`. `worldLoader.js` fetches and validates each
manifest before the world can be loaded.

### 8.2 Environment strategies present in the codebase

The world engine resolves the environment from the manifest:

- **Procedural builder** — a registered builder in `app/src/worlds/` constructs scene objects
  using the provided Three.js namespace. Existing builders include garden, underwater, space,
  forest, recipe and HTML-scene support.
- **Recipe world** — a manifest-driven description interpreted by `recipe.js`; suitable for
  configuring supported scene elements without writing a dedicated builder for every world.
- **Standalone HTML scene** — an HTML world can be hosted inside the world integration path
  implemented by `htmlScene.js`. The package example `uno-cafe` includes `scene.html`.
- **GLB environment** — `WorldEngine` includes a Three.js `GLTFLoader` path for a manifest
  environment of type `glb`. The GLB must be authored and packaged according to the world and
  asset creation guides.

Not every world uses every strategy. The manifest and its matching loader/builder implementation
are authoritative; do not assume that a package contains a GLB simply because GLB loading is
supported by the engine.

### 8.3 Character rendering

Children's drawings remain **2D transparent image sprites** in the 3D world. They are not
converted into 3D character meshes. `CharacterManager` creates the texture/material/sprite,
assigns the spawn position and movement behavior from the selected world and character type,
updates movement on the engine frame callback, and manages labels, interactions, capacity and
resource disposal.

`characterTypes.js` resolves the child's selected type against the active world's manifest.
The type defines placement and movement behavior (for example walking, hopping, swimming,
flying, drifting, floating or staying in place). The available types and their semantics are
world-specific; consult the package's `world.json` rather than assuming one universal list.

## 9. Capacity and replacement policy

The commercial product limit is **30 active characters per world** for all plans/editions that
use the standard character manager. It is configured in `app/config/capacity.config.json` and
validated/locked by `core/config.js` and `world/capacityManager.js`.

- Maximum: 30 active characters.
- Replacement: FIFO, based on successful addition order.
- The oldest character is not removed before the incoming character has been prepared and
  successfully added/rendered.
- The `characters:replaced` event removes the evicted record from IndexedDB.
- Demo limits are separate: the demo client may restrict the number of drawings accepted in a
  session to a lower count and does not persist those drawings.

A failed or invalid upload must not evict a valid existing character.

## 10. PWA, deployment and offline behavior

The screen and phone pages are static assets under `app/`. Deployment is automated through the
GitHub Actions workflow in `.github/workflows/deploy.yml`; the workflow runs the repository
checks/tests and publishes the app directory as configured by the workflow.

The service worker (`app/sw.js`) uses a versioned cache. The precache list is generated by
`tools/gen-precache.mjs` into `app/precache.js`/`app/precache.json` and should be regenerated
before release (`npm run precache:gen`). The service worker:

- caches the application shell during installation, one asset at a time with a request timeout;
- serves precached shell files cache-first;
- treats customer `clients/` configuration as network-first, with cached fallback when offline;
- uses stale-while-revalidate for other same-origin GET assets;
- removes older Doodle World caches on activation and notifies open clients of an update;
- responds to readiness and repair messages used by `src/pwa/readiness.js`.

Offline readiness is best-effort and applies to the assets included in the generated precache.
The screen can display a world and locally saved characters while offline if the required assets
are cached. New phone submissions require the phone and screen to reach Supabase. A phone also
needs to load the upload page and any configured optional model assets before processing.

## 11. Privacy and data lifecycle

The current data flow is different from the former webcam/local-only design:

- **Before Send:** the photo and processed image are held on the child's phone in browser
  memory/canvas/object URLs. They are not sent to Supabase until the child presses Send.
- **In transit:** the finished transparent image and associated metadata are inserted into the
  Supabase relay table. The phone does not retrieve other users' drawings.
- **After receipt:** the screen saves the drawing blob and metadata in its own IndexedDB (except
  for demo sessions), adds it to the world, and deletes the relay row after handling.
- **On the screen:** saved drawings remain in that browser until FIFO eviction, operator
  clear-world, or browser storage removal.
- **Names:** an optional first name is relayed with the drawing and may be stored alongside the
  character in IndexedDB when `experience.session.storeNames` is enabled. It is displayed only
  according to the configured label settings and removed with the character record.
- **Diagnostics:** `core/errors.js` maintains bounded diagnostic information for support; avoid
  adding image bytes, credentials, or unnecessary child-identifying data to logs.

Supabase is therefore a temporary relay, **not** a zero-data architecture. Consult
`docs/PRIVACY.md` and the deployed Supabase retention/cleanup policy for the complete customer
and parent-facing statement. The actual retention window for abandoned rows depends on the
configured database cleanup policy.

## 12. Performance and resource lifecycle

- Phone photo dimensions are bounded before full-resolution processing; paper detection uses a
  low-resolution copy, while corner refinement and image correction use the higher-resolution
  pixel data.
- The phone optimizer bounds the transparent output dimensions and file size is checked again
  by the sender and screen inbox (`maxImageBytes`).
- The Three.js renderer caps pixel ratio according to the configured quality mode and clamps
  frame delta to avoid large movement jumps after a stalled frame.
- Character textures, materials and label resources must be disposed when characters are
  removed. World rebuild/session end disposes world resources and renderer resources.
- The screen inbox processes rows sequentially; it tracks queued/seen IDs to avoid duplicate
  handling within the running inbox instance.
- Optional neural background removal can add a substantial model download and device cost; the
  built-in LAB path is the default in the current remote mobile configuration.

## 13. Configuration ownership

| File | Owns |
|---|---|
| `config/product.config.json` | Product name, company, edition, app version and product metadata. |
| `config/branding.config.json` | Default logo/brand colors and presentation identity. |
| `config/language.config.json` | Supported language mode and default language. |
| `config/experience.config.json` | Default/enabled worlds, session names/labels, welcome/instruction text, audio, visual effects and interaction defaults. |
| `config/capacity.config.json` | Locked maximum and FIFO policy. |
| `config/remote.config.json` | Supabase URL/key/table/channel, polling interval, image limit, phone image size and phone background-removal engine. |
| `config/worlds.config.json` | World root, manifest filename, validation, preview/preload policy and default character scale. |
| `clients/<id>/client.json` | Customer plan, activation, subscription, login, allowed worlds, default world and customer-specific overrides. |
| `worlds/<id>/world.json` | World-specific scene, spawn, movement, animation, audio and character type behavior. |

Avoid duplicating customer-specific values in source code. Keep product-wide rules in the
validated config/code path and client/world-specific behavior in their respective JSON
manifests.

## 14. Development, tests and release commands

The project requires Node.js 18 or newer. The principal commands from the repository root are:

```bash
npm test                         # Run node:test suites
npm run serve                    # Serve the app locally (default local development server)
npm run precache:gen             # Regenerate the app-shell precache list
npm run zip                      # Regenerate precache and create a release archive
npm run new-client -- <id>       # Generate a client from the supported CLI options
npm run new-world -- <id>        # Generate a world package from the supported CLI options
npm run hash-password -- <id>    # Generate a client password hash
npm run check-clients            # Validate client configurations
```

For the exact command-line flags, see the scripts in `tools/` and the dedicated client/world
guides. Local screen development can use the repository's static server. Phone camera access
requires a secure context (HTTPS or localhost); for real phone testing, use the deployed HTTPS
origin and a QR code generated by the screen.

## 15. Key invariants

1. A drawing is processed on the phone; the screen does not capture it from a webcam.
2. The phone uploads only after the user reviews the processed image and presses Send.
3. A phone submission is associated with a screen ID; it must not be delivered to another
   screen's inbox.
4. Supabase is a temporary relay. The screen deletes each handled row after processing.
5. Non-demo characters are stored in the screen browser's IndexedDB and are scoped by world.
6. Demo characters are session-only and must not overwrite or delete a real client's saved data.
7. Drawings are rendered as 2D transparent sprites inside 3D environments.
8. Character type and movement/placement are defined by the selected world's manifest.
9. The active character limit is locked at 30, with FIFO replacement only after a successful add.
10. A failed upload or failed character creation must not remove a valid existing character.
11. Arabic/English UI and client branding are configuration-driven; customer-specific settings
    must not silently alter locked product rules.
12. Offline caching supports the app shell and local content; receiving new drawings still
    depends on connectivity to the relay.

---

For operational details, see `README.md`, `docs/CLIENTS_AND_PLANS_GUIDE.md`,
`docs/PRIVACY.md`, `docs/DEPLOYMENT_GUIDE.md`, `docs/CAMERA_AND_IMAGE_PROCESSING.md`,
`docs/WORLD_CREATION_GUIDE.md`, `docs/PROCEDURAL_WORLD_GUIDE.md`, and
`docs/MANUAL_HTML_WORLD_GUIDE.md`.

## 13. Story Mode (current implementation)

Story Mode is an optional operator-controlled experience inside an active session. It uses
all currently active character records (up to the existing 30-character capacity) as the
cast. The role assignment is deterministic and based on the cast size and arrival order:
one hero is selected first, then guides and helpers are allocated, with the remaining
characters assigned as explorers or supporting friends. No drawing is excluded from the cast.

Implementation:

- `src/world/storyDirector.js` assigns roles, summarizes the cast, changes the active
  environment to the built-in procedural forest, positions the sprites for each scene,
  animates them, and sequences the story narration.
- `src/core/session.js` exposes the cast preview and starts/stops the director.
- `src/ui/sessionView.js` displays the live cast/role preview, Start Story and Stop Story
  controls, and the narration subtitle overlay.
- The narration uses the browser Speech Synthesis API (`ar-SA`) and therefore depends on
  the Arabic voice installed by the host browser/operating system. If speech synthesis is
  unavailable, the scene sequence continues with on-screen subtitles and timed pauses.
- `CharacterManager.storyMode` pauses ordinary world roaming while the story director
  controls sprite positions. The original world manifest and character transforms are
  restored when the story completes or is stopped.
- `WorldEngine` tracks and disposes its active light group when worlds are reloaded. This is
  required because Story Mode temporarily swaps the environment and then restores it.

Story content is stored as independent packages under `stories/<story-id>/story.json`. Each package references an existing world manifest through `worldId`. The Story Director loads the selected world, plays the package scenes, and restores the previous world after playback. See `docs/STORY_AUTHORING_GUIDE.md` for the supported schema and current limitations.


## Story packages

Story content is stored independently under `app/stories/<story-id>/story.json`. Each package references an existing world manifest through `worldId`; `StoryDirector` loads that world and restores the previous world after playback. See `docs/STORY_AUTHORING_GUIDE.md` for the supported schema, formations, and current limitations.
