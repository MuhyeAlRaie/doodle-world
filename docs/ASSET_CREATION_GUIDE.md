# Asset Creation Guide

Preparing external assets for Doodle World: 3D models, textures, audio, previews and
brand assets. (Character drawings are NOT authored assets — they are captured live.)

## 1. GLB/GLTF environments

Author in Blender, Maya, 3ds Max or Unreal (glTF exporter). Requirements:

| Property | Budget / format |
|---|---|
| Triangle count | ≤ 150 k total per world (target 60–100 k) |
| Draw calls | ≤ 80 (merge static geometry, share materials) |
| Textures | ≤ 2048², PNG/JPEG; prefer baked lighting |
| Scale | 1 unit = 1 m; play area ≈ 17 × 12 m centred at origin; +Y up |
| Animation | Optional; export as glTF clips and reference in world.json |
| Export | glTF **Binary (.glb)**, no Draco (loader is dependency-free) |

Blender: `File → Export → glTF 2.0 → Format: glTF Binary`, enable *Y Up*.
Verify the file loads standalone (e.g. gltf-viewer) before packaging.

## 2. Textures

- Power-of-two dimensions (1024/2048) for clean mipmaps.
- Keep one material per logical group; avoid hundreds of tiny textures.
- For procedural worlds (like the four samples), textures are generated in code —
  no files needed.

## 3. Audio

| Asset | Format | Budget | Use |
|---|---|---|---|
| World ambience | OGG (Vorbis) or MP3, loop-ready | ≤ 2 MB, −16 LUFS mono/stereo | world.json `audio.ambient.file` |
| One-shot SFX | OGG/WAV ≤ 300 KB | capture chime, success arpeggio | shipped via synth by default |

Loop hygiene: 1–2 s crossfaded tail; test the loop point. The default experience
needs **no audio files** (WebAudio synth pads keep deployments asset-light and
offline-proof).

## 4. World preview images

16:10, 1024×640, WebP ~80 quality. Best practice: screenshot the live world stage
from the running app (the four bundled previews were produced this way), so the card
matches what guests will see.

## 5. Brand assets (customer editions)

| Asset | Spec |
|---|---|
| Logo | SVG (single-colour friendly) or 512 px PNG with transparency |
| PWA icons | 192², 512² (any) + 192², 512² maskable (80% safe zone) + favicon 64² |
| Fonts | If the customer brand requires a specific font, vendor the woff2 into
`app/assets/fonts/`, add `@font-face` in `styles.css`, and set
`branding.config.json → typography` |

`tools/make-icons.py` regenerates the standard icon set from a doodle-style design;
swap the drawing logic for customer artwork and re-run it.

## 6. Character-related assets

Characters are processed **live** from the webcam — there is nothing to pre-author.
Optional tuning lives in `imaging/` constants (feather radius, despeckle area,
ladder bounds) and is documented in `docs/CAMERA_AND_IMAGE_PROCESSING.md`.

## 7. Adding files to the offline cache

Every new file under `app/` is picked up by:

```bash
npm run precache:gen     # regenerate app/precache.js
```

Regenerate **before every release**, then run `npm test` (the precache test asserts
the shell + vendors + locales + worlds + fonts are all listed).
