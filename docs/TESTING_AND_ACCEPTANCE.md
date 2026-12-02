# Testing & Acceptance

> **v1.1 update — webcam removed.** Drawings now arrive from children's phones: the
> screen shows a QR code, the phone removes the background and sends the cut-out through
> Supabase, the screen saves it in IndexedDB and deletes it from Supabase. Sections of this
> document about the webcam, automatic capture, detection settings and the operator
> Magic-Wand editor describe v1.0 and no longer apply. Current flow: `README.md`
> ("How it works"), `supabase/README.md`, `docs/PRIVACY.md`.

Automated suite + manual acceptance scripts mapping to spec §24.

## 1. Automated tests (run: `npm test`)

112 tests, zero dependencies (`node --test`):

| Suite | Covers |
|---|---|
| `capacity.test.mjs` | **The 30-character rule**: drawings 1–30 all stay; 31 evicts the oldest (successful-addition order); world always holds exactly 30; failures never evict; lock refuses any max ≠ 30 |
| `captureStateMachine.test.mjs` | Stability gating, countdown→capture, duplicate lock until paper removed, cooldown re-arm, lock timeout safety valve, failure → auto re-arm, manual-capture gating, reference-grid diff |
| `paperDetector.test.mjs` | Paper detection on synthetic frames (axis-aligned, rotated, with crayon strokes), rejection of tiny/absent paper, lighting + blur gates, Otsu/laplacian helpers |
| `homography.test.mjs` | Exact 4-point mapping, perspective quad rectification, matrix inversion, 90° rotation |
| `backgroundRemoval.test.mjs` | Plain paper → transparent; strokes survive; enclosed colored regions survive; enclosed white gaps transparent; despeckling; metrics; CIELAB conversion; uneven lighting & cast shadows; pale crayon; outline-gap leak control; `keep` mode; solid white faces; adaptive gap closing; dark table strip; notebook ruling; big-blob paper estimate; noise + blur; Canvas wrapper; performance |
| `mlRemoval.test.mjs` | `isnet_quint8` config (model, local publicPath, PNG), matte → alpha sharpening, hole fill, engine selection and graceful fallback (missing model, empty matte), warm-up |
| `cameraCapture.test.mjs` | phone-size request (4032×3024, 4:3), fallback ladder, permission errors, exact device, `takePhoto` still capture, aspect-mismatch / failure / no-ImageCapture fallbacks, `maxSide` scaling |
| `paperTracker.test.mjs` | One-Euro smoothing (jitter cut > 50 %), low lag while moving, coasting through 1–3 lost frames, outlier-frame rejection, re-acquisition after a real move, reset |
| `cornerRefiner.test.mjs` | sub-pixel corners (< 1 px) from 5 px-off estimates, finger occluding an edge (RANSAC), phone-scale input, refusal when no edge / implausible result |
| `magicWand.test.mjs` | remove / restore / keep, contiguous vs global, tolerance and soft edge, works on transparent pixels, undo/redo, performance |
| `optimizer.test.mjs` | Alpha bbox, quality ladder, target-band selection (100–150 KB), hard-cap fallback, quality floor |
| `configAndI18n.test.mjs` | AR/EN key parity, all 12 capture states + 20 error codes bilingual, locked capacity config, four valid world manifests with per-world movement profiles, 7 complete sector presets, precache completeness |

## 2. Headless browser verification (performed in this build)

- Dashboard renders (EN + AR/RTL), world cards + settings + language toggle work.
- Session starts, 3D worlds render for all 4 packages; end-session confirm works and
  stops the camera + clears state.
- Service worker installs (66/66 assets), activates, controls the page.
- **Offline test**: network disconnected → reload → dashboard renders, three.js and
  world assets served from cache, full 3D session runs offline.
- Marketing site renders in EN/AR with zero broken images; RTL table verified;
  mobile viewport (390×844) verified.
- Camera flows verified with a real webcam are covered by the manual scripts below
  (headless Chrome has no camera; failure paths — permission denied / no device —
  were exercised and produce correct bilingual errors).

## 3. Manual acceptance scripts

### Test 1 — Standard workflow
1. Start app → select world → Start session → allow camera.
2. Enter child's name → place drawing in front of the camera → hold steady.
3. Confirm the status pipeline runs: detected → stabilizing → capturing → cropping →
   removing background → optimizing → creating → added → ready for the next drawing.
4. Confirm the character appears in the world with the name label.

### Test 2 — Sequential capture (20 drawings)
Repeat Test 1 with 20 different drawings. Verify: camera never restarts; no page
refresh; no manual capture click; exactly one character per drawing; pipeline resets
each time; next drawing detected automatically. *Expected result: 20 characters, no
degradation.*

### Test 3 — Capacity (30 + FIFO)
Add 30 drawings → counter shows 30/30. Drawing 31 → character 1 disappears, 31
appears, still 30/30. Drawing 32 → character 2 replaced. Continue to 35. *The
automated suite proves the rule; this verifies the live wiring.*

### Test 4 — Processing failure at full capacity
Simulate by opening the editor at capacity and cancelling (or forcing a blur failure
with a moving paper). Verify: existing 30 characters remain; no FIFO eviction on
failure; retry works; PNG fallback notice appears if WebP is unavailable.

### Test 5 — Offline operation
Install PWA → complete caching → disconnect internet → restart app → run Test 1 and
a 10-drawing sequence. *(Performed headless in this build; repeat on site.)*

### Test 6 — Memory & performance
Long session (≥ 1 h) with continuous replacements. Watch Task Manager / Chrome Task
Manager: memory should plateau (no linear growth). Removed-character GPU textures
are disposed — verify via `renderer.info.memory` if instrumenting.

### Test 7 — Bilingual interface
Walk every screen in AR + EN: dashboard, session, settings, editor, errors. Verify
RTL/LTR layout, alignment, icon placement, mixed Arabic/English text.

### Test 8 — Customer customization
Create two customer configs (sample-cafe + one custom) → verify branding, worlds and
experience differ while the engine + capacity stay identical.

### Test 9 — Fourth world
Enchanted Forest ships as a package added **without engine changes** — its presence,
validation and preview prove extensibility.

## 4. Known environment limits (honesty list)

- Headless verification cannot exercise a physical webcam or hold real paper — Tests
  1–3 scripted for on-site runs; the CV/state/pipeline logic itself is fully
  unit-tested with synthetic frames.
- Very dark paper or photographic prints are out of the detection/removal scope by
  design (documented in the camera guide; manual editor covers exceptions).
