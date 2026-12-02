# Camera & Image Processing Guide

> **v1.1 update — webcam removed.** Drawings now arrive from children's phones: the
> screen shows a QR code, the phone removes the background and sends the cut-out through
> Supabase, the screen saves it in IndexedDB and deletes it from Supabase. Sections of this
> document about the webcam, automatic capture, detection settings and the operator
> Magic-Wand editor describe v1.0 and no longer apply. Current flow: `README.md`
> ("How it works"), `supabase/README.md`, `docs/PRIVACY.md`.

Everything about the capture side of Doodle World: camera setup, automatic paper
detection, thresholds, the local background-removal engine, optimization, fallbacks
and troubleshooting (spec §6, §7).

## 1. Camera setup (Host computer)

- Any camera the browser can open — a phone/tablet camera (best), or a UHD/HD **webcam** — connected to the Host; the app uses the browser's
  `getUserMedia` — HTTPS or `localhost` required (a plain LAN IP over HTTP will be
  blocked by the browser; see deployment guide for HTTPS options).
- Mount the camera looking at where children hold their paper; distance ~30–60 cm.
- The camera stays active for the whole session — it is never restarted between
  drawings. Tracks are released only when the session ends.
- Operators can pick a camera device in Settings (`preferredCameraId`).
- **Phone-photo capture size.** The camera is requested at **4032×3024 (12 MP, 4:3)**,
  not webcam size. These are *ideal* values: every device returns its best mode, and the
  app steps down `resolutionFallbacks` (2592×1944 → 1920×1440 → 1280×960 → 1280×720) if a
  driver rejects the request. On browsers with `ImageCapture` (Chrome/Edge, Android) the
  capture itself is a real **still photo** (`takePhoto`, sensor resolution) instead of a
  video frame; it falls back to the video frame if the still's aspect differs from the
  preview (different field of view) or if `takePhoto` fails. The preview frame follows the
  stream's real aspect, so you see exactly what is captured.
  Settings → *Capture quality* offers Phone (12 MP) / High (8 MP) / Standard (2 MP) /
  Webcam (HD 16:9); config keys: `resolution`, `aspectRatio`, `resolutionFallbacks`,
  `stillCapture` (`auto` | `frame`), `maxCaptureSide`.
- Detection still runs on the 240 px low-res copy; its corners are scaled onto the big
  capture, and the paper is warped straight to a bounded size (`warpMaxSide` 2200 px) so a
  12 MP photo stays fast and memory-light. The raw frame is released after processing.

## 2. How automatic detection works (spec §6.2)

Every ~90 ms the app analyses a **240 px-wide** copy of the live frame:

1. **Grayscale + Otsu threshold** (plateau-midpoint variant) → paper-vs-background mask.
2. **Largest connected bright region** → paper candidate.
3. Gates: area ratio within `[minPaperAreaRatio, maxPaperAreaRatio]` (default 6%–92%),
   bbox aspect sanity, brightness ≥ 30, Laplacian blur variance ≥ 15.
4. **Corner estimation** via diagonal extremes of the region → 4 paper corners +
   top-edge rotation estimate.
5. **Stability**: mean absolute frame difference below
   `stabilityDiffThreshold` for `stabilityFrames` consecutive frames → short
   `captureDelayMs` countdown → automatic capture. The operator never clicks.

Detection parameters (defaults in `camera.config.json`, live-tunable in Settings):

| Parameter | Default | Meaning |
|---|---|---|
| `minPaperAreaRatio` | 0.06 | paper must fill ≥ 6% of the frame |
| `maxPaperAreaRatio` | 0.92 | and ≤ 92% (otherwise likely too close) |
| `stabilityFrames` | 10 | consecutive stable frames required |
| `stabilityDiffThreshold` | 7.0 | mean gray diff considered "stable" |
| `captureDelayMs` | 700 | extra settle time after stability |
| `cooldownMs` | 4000 | pause before re-arming after success/failure |
| `brightnessMin/Max` | 30/245 | lighting gates |
| `blurVarianceMin` | 15 | blur gate |
| `detectionIntervalMs` | 90 | detection cadence |

Sensitivity profiles (Settings): **Low** (calm rooms: more stability, longer delay),
**Balanced** (default), **High** (bright venues: faster capture).

### 2a. Paper tracking and corner refinement

Raw per-frame detection is noisy, so two stages sit on top of it:

**Temporal tracker** (`camera/paperTracker.js`) — between `detectPaper()` and the state machine:
- **One-Euro filter** on every corner coordinate: a still paper is heavily smoothed (the overlay
  and the capture corners stop jittering), a moving paper is followed with almost no lag.
- **Coasting:** if the paper disappears for 1–3 frames (a hand, a reflection) the last quad is
  kept and reported as present, so a flicker no longer resets the stability countdown. The
  overlay shows a dashed, dimmer outline while coasting.
- **Outlier rejection:** a one-frame jump of the quad (> 18 % of its diagonal) is ignored; if it
  persists for 3 frames the tracker re-acquires at the new place (the paper really moved).
- The overlay draws the tracked quad (it follows rotation/perspective) instead of a bounding box.

**Sub-pixel corner refinement** (`camera/cornerRefiner.js`) — at capture, on the full-resolution
photo: detection corners come from a 240 px copy (a 1 px error = 15–35 px on a 12 MP photo).
For each paper edge the refiner samples points along it, finds the strongest paper/background
luminance step along the inward normal (parabola-interpolated), fits a line with a deterministic
**RANSAC** (a finger or curl spoiling a third of the samples is ignored), and intersects the four
lines. The result is rejected — and the original corners kept — if an edge has too few inliers,
a corner moved more than 4 % of the diagonal, the quad is not convex, or its area changed by
more than 20 %. Accepted quads are pulled in by 0.4 % so the warped page excludes the paper's
own edge fringe. Typical accuracy on synthetic tests: < 1 px, also with a finger over an edge.

## 3. Duplicate prevention & the sequential loop (spec §6.4, §8.3)

After a successful capture the state machine **locks**:
- a 32×32 grayscale reference grid of the frame is stored;
- while the same paper is still in front of the camera (grid diff < 16), the machine
  stays locked — one drawing can never create two characters;
- when the paper is **removed** (diff > threshold) or after `maxLockMs` (15 s safety
  valve), a 4 s cooldown runs, then the system announces **"Ready for the next
  drawing"** and automatically detects the next one. No clicks, no refresh, no camera
  restart — for the entire session.

## 4. Perspective + orientation

The 4 detected corners drive a **homography** (DLT solve, 8-parameter) mapping the
paper quad to an upright rectangle; bilinear inverse-mapping resamples at full
resolution. The top-edge angle is corrected afterwards (rotation), and the manual
editor's 90° rotate covers upside-down papers.

## 5. Background removal engines (neural model optional, CIELAB flood-fill always available)

Purpose-built for the product's core case — **marker/crayon drawings on plain paper**
photographed under uneven light. It is a smart flood-fill in **CIELAB** (D65):

1. **Paper colour** = the brightest *dominant* colour cluster of the whole image
   (coarse LAB histogram, ≥ 12 % of pixels; border presence breaks ties). Unlike a
   border median it is not fooled by a dark table strip or shadow around the crop.
2. Distances are a lightness-weighted ΔE (`lightnessWeight` 0.55): soft shadows barely
   register, a change of hue/chroma does.
3. **Pass A — adaptive paper seeding:** flood-fill (BFS) from a seed ring (the border,
   or an inset ring when the border is polluted). A pixel joins the paper if it is
   close to the global paper colour (`seedTolerance`) **or** differs only slightly
   from the neighbour it was reached from (`stepTolerance`, a *relative* difference)
   under `driftTolerance`. Smooth shading is followed; sharp stroke edges are not.
4. **Pass B — local paper model:** paper pixels are averaged per grid cell
   (`shadingGrid`) and bilinearly interpolated, so every pixel gets ΔE against the
   paper colour *expected at that pixel* (vignetting, shadows, tinted light).
5. **Printed ruling** (notebook lines / margin, ≥ 3 parallel thin long lines) is
   erased and repainted from the paper (`removeRuling`). One or two long thin lines
   are a deliberate drawing and are kept.
6. **Pass C — final flood-fill** over pixels below `relaxTolerance`. Strokes are walls,
   dilated by `gapClose` px (`'auto'` ≈ 1.2 % of the short side, 1–8 px) so gaps in a
   hand-drawn outline do not leak into the shape.
7. **Enclosed paper** (a white face inside its outline): `enclosedPaper: 'auto'`
   (default) keeps it **opaque** so the character is solid, unless the area is
   page-sized (`maxEnclosedFraction` 0.85 — a frame drawn around the page).
   `'keep'` always keeps it; `'transparent'` makes cut-out windows.
8. Two-tier alpha ramp (`strictTolerance` 8 → `relaxTolerance` 22 ΔE), border-strip
   cleanup (dark table strip left of the crop), edge feathering and **despeckle**
   (islands < 24 px removed).

The pipeline's quality gate sends results to the manual editor when the kept area is
too small (< 2 %) **or too large (> 85 %, e.g. the paper itself was kept)**.

`removeBackgroundFromCanvas(canvas, opts)` wraps the same engine for an HTML5 Canvas.

Known limits: a page-sized *pale* fill whose lightness matches the paper (yellow
highlighter over most of the page) is ambiguous; a frame drawn exactly along the page
edge is treated like a table strip; very pale pencil on shaded paper may fall under the
tolerance (raise `lightnessWeight` / lower `relaxTolerance`).


### 5a. Neural engine + Magic Wand (manual cleanup)

Engine order at capture: **IMG.LY `isnet_quint8`** (vendored, offline — see
`ML_BACKGROUND_REMOVAL.md`; AGPL license!) → this CIELAB flood-fill engine if the
model is absent, fails, or its result fails the quality gate.

The manual editor's default tool is the **Magic Wand** (`imaging/magicWand.js`):
tap an area, and pixels within a CIELAB ΔE *tolerance* of the tapped colour are
selected — connected region only (default) or the whole image — with a soft edge.
Actions: **Remove**, **Restore**, **Keep only**; everything is undoable. The wand
reads RGB, so it works on a raw paper capture and on an already cut-out result.
Enable *Settings → Review with Magic Wand before adding* to open the editor after
every capture before the character enters the world.

Properties of the flood-fill engine: pure JS (≈ 0.45 s for a 1400×1000 buffer), zero
downloads, offline by construction, no third-party licensing concerns — which is why it
stays as the always-available fallback.

**The neural model is optional and vendored.** `isnet_quint8` (~40 MB) is *not* shipped in
the repository: you add it with `npm run vendor:imgly` (see `ML_BACKGROUND_REMOVAL.md`),
and it is then served from your own origin, so the guaranteed-offline requirement still
holds. Two things to weigh: the ~45 MB added to the install, and the **AGPL-3.0**
license of `@imgly/background-removal` (commercial license available from IMG.LY).
`engine: "lab"` disables the model entirely.

## 6. Optimization: WebP with PNG fallback (spec §7.5)

`imaging/optimizer.js`:
1. Trim transparent margins (alpha bbox + breathing pad).
2. Cap the max side at 1024 px.
3. Encode **WebP** (alpha preserved) down a quality ladder (0.92 → 0.35) until the
   file lands in the **100–150 KB** target band; a 300 KB preferred max applies, and
   a half-resolution retry runs if needed. Quality is never destroyed just to hit the
   size cap — the ladder floor wins.
4. If WebP is unsupported or fails → **PNG fallback** with transparency, operator
   informed by a notice; character creation continues normally.

## 7. Manual editing fallback (spec §7.3)

Opens automatically when a result looks empty/faint (foreground < 2%) or via the
operator: crop (drag), rotate 90°, eraser, restore, brush size, undo/redo, reset,
re-run automatic background removal, then add to the world. The default experience
remains fully automatic.

## 8. Memory management (spec §7.6)

- Camera frames are reused canvases; detection frames are 240 px.
- The pipeline releases large buffers (`releasePixels`) after use.
- Character textures/materials/labels are disposed on FIFO eviction; object URLs are
  revoked; the world is never rebuilt.

## 9. Troubleshooting matrix

| Symptom | Likely cause | Fix |
|---|---|---|
| "Camera access blocked" | permission denied | allow camera in the address bar → retry |
| "No camera found" | device missing / HTTPS absent | connect camera; use HTTPS or localhost |
| "Camera busy" | another app holds it | close the other app → retry |
| Never detects paper | dark paper, poor lighting | use plain light paper; raise lighting; increase sensitivity |
| Captures too eagerly (hands) | High profile in a busy venue | switch to Balanced/Low; raise `minPaperAreaRatio` |
| Background keeps paper corners | uneven lighting/shadows | even light; use the editor eraser |
| Drawing arrives faint/empty | pale crayons | editor → Restore brush / re-draw with darker crayons |
| Same drawing re-captured | paper left > 15 s lock timeout | remove the paper; it is intentional only as a safety valve |

## 10. Diagnostic flow

Settings → **Export diagnostics** writes a bounded local log (camera errors, pipeline
timings, world loads — no names, no images). Support reads it to pinpoint failing
gates (`POOR_LIGHTING`, `BLURRY_IMAGE`, `CROP_FAILED`, …).
