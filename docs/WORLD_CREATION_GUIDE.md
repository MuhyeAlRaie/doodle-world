# World Creation Guide

How Vortigate creates, packages, validates and publishes a new Doodle World —
**without touching the core engine** (spec §12).

## 1. World package anatomy

```
app/worlds/<world-id>/
  world.json        # REQUIRED — the manifest (validated on load)
  preview.webp      # recommended — card image on the dashboard (16:10, ~1024×640)
  environment.glb   # only for type "glb" worlds (Blender/Maya/3ds Max/Unreal export)
  assets/           # optional — textures, audio referenced by the manifest
  README.md         # short human-readable description
```

Register the world in `app/worlds/index.json` and enable it in
`app/config/experience.config.json → enabledWorlds`. That's the whole integration.

## 2. world.json manifest contract

```jsonc
{
  "id": "my-new-world",                    // must equal the folder name
  "version": "1.0.0",
  "name":      { "ar": "…", "en": "…" },   // both languages REQUIRED
  "description": { "ar": "…", "en": "…" },
  "preview": "preview.webp",
  "environment": {
    "type": "glb",                          // "glb" | "procedural"
    "model": "environment.glb"              // for type "glb"
    // "type": "procedural", "builder": "garden"  // for type "procedural"
  },
  "lighting": {
    "background": "#a8e0ff",
    "fog": { "color": "#bfe6ff", "near": 18, "far": 55 },
    "ambient": { "color": "#ffffff", "intensity": 0.75 },
    "hemisphere": { "sky": "#bfe3ff", "ground": "#5a7a4a", "intensity": 0.5 },
    "directional": { "color": "#fff4d6", "intensity": 1.15,
                     "position": [6, 10, 5], "shadows": true }
  },
  "camera": { "position": [0, 4.4, 11.5], "target": [0, 1.3, 0], "fov": 55 },
  "spawnPoints": [[-3.2, 0, -1.8], [3.2, 0, -1.8], [0, 0, -3.6]],
  "boundaries": { "min": [-8.5, 0, -6], "max": [8.5, 2.6, 6] },
  "characterScale": [1.8, 1.8],            // [w, h] world units of a character
  "movement": {
    "profile": "wander",                   // wander | swim | float | hop
    "speed": 0.55,
    "waypointPause": [1, 3],
    "verticalBob": { "amplitude": 0.05, "frequency": 1.6 },
    "orbit": { "radius": 2.6, "speed": 0.22 }   // for profile "float"
  },
  "animation": { "profile": "gentle-idle", "tilt": { "amplitude": 3, "frequency": 0.9 } },
  "audio": {
    "ambient": { "type": "synth", "chord": [261.63, 329.63, 392.0], "character": "warm" },
    "volume": 0.35, "sfx": true
    // or: "ambient": { "type": "file", "file": "assets/audio/ambience.ogg" }
  },
  "interactions": { "clickCharacter": "bounce" },
  "assets": [],
  "compatibility": { "minAppVersion": "1.0.0" }
}
```

Validation rules enforced by `worldLoader.validateManifest` (a package that fails is
rejected with `WORLD_INVALID` and never selectable):
`id` match, bilingual `name`/`description`, `spawnPoints` ≥ 1 as `[x,y,z]`,
`boundaries.min/max` as `[x,y,z]`, `characterScale` `[w,h]`, movement/animation
present, `environment.type` valid, GLB worlds must point to a model file.

### Movement profiles

| Profile | Motion | Typical worlds |
|---|---|---|
| `wander` | ground waypoint roaming + facing flip | garden |
| `swim` | 3D roaming inside `boundaries` with vertical drift | underwater |
| `float` | slow orbit around the world centre | space |
| `hop` | wander with periodic bounce arcs | forest, playful themes |

## 3. Creating the 3D environment (Blender / Maya / 3ds Max / Unreal)

1. Model the scene around the origin; the play area is roughly 17 × 12 units centred
   at (0,0). Characters are **2D billboards** ~1.8 units tall — scale your scene so a
   child-sized doodle feels at home.
2. Keep the poly budget ≤ ~150 k triangles total; use one material per logical group
   to limit draw calls; bake lighting into textures where possible.
3. Textures ≤ 2048², JPEG/PNG. Compress large sets with KTX2 if you add support.
4. Export **glTF Binary (.glb)** — Blender: File → Export → glTF 2.0 (Format: glTF
   Binary, +Y up). No Draco (loader ships without the decoder to stay dependency-free).
5. Name nodes sensibly (`Ground`, `Tree_01`, …) — the engine applies
   `castShadow/receiveShadow` to every mesh automatically.

## 4. Preview image

Best result: run the world live, screenshot the stage, crop to 16:10, export as
WebP (~80 quality) into the package as `preview.webp` (tools used by Vortigate:
`scripts/capture-worlds.sh` pattern → PIL crop → WebP).

## 5. Audio

- Default (zero files): `ambient.type = "synth"` with a 3–4 note chord — generated
  locally, always offline.
- Real recordings: put `ambience.ogg` (loop-ready, ≤ 2 MB, mono/stereo 44.1 kHz) in
  `assets/audio/`, set `ambient.type = "file"` + `ambient.file`. Loops must be
  seamless (encode with 1–2 s crossfade tails).

## 6. Validate, test, publish

1. `node tools/serve.mjs` → open the app → the world card must appear and start.
2. The validator runs automatically on selection (`validateOnLoad: true`). Fix any
   reported problem list (shown in diagnostics).
3. Add characters: hold 3–5 drawings before the camera; check spawn points, scale and
   boundaries feel right; click a character (bounce interaction).
4. Run `npm test` (config tests validate all bundled manifests).
5. Regenerate the precache (`npm run precache:gen`) so the new package is cached for
   offline; commit the package; release per `docs/COMMERCIAL_OPERATIONS_GUIDE.md`.

## 7. Checklist

- [ ] Folder name = manifest `id`, registered in `worlds/index.json`, enabled in
      `experience.config.json`
- [ ] Bilingual name/description, preview.webp present
- [ ] GLB ≤ budget, exported +Y up, no Draco
- [ ] spawnPoints spread across the visible area, inside boundaries
- [ ] Movement/animation profiles chosen for the theme
- [ ] Validated in-app, 5+ test drawings added, no console errors
- [ ] `npm test` green, precache regenerated

## Character types (v1.1) — what the child can choose on the phone

Each world lists the kinds of drawings it accepts. The phone shows them as big picture
buttons; the choice decides **where** the character appears and **how** it moves.

```json
"defaultCharacterType": "walker",
"characterTypes": [
  { "id": "walker", "icon": "🚶",
    "name": { "ar": "يمشي على الأرض", "en": "Walks on the ground" },
    "hint": { "ar": "إنسان، قطة، كلب", "en": "Person, cat, dog" },
    "movement": { "profile": "wander", "speed": 0.55 } },
  { "id": "flyer", "icon": "🦋",
    "name": { "ar": "يطير في السماء", "en": "Flies in the sky" },
    "hint": { "ar": "فراشة، عصفور", "en": "Butterfly, bird" },
    "movement": { "profile": "fly", "speed": 1.1 },
    "yRange": [2.8, 4.6], "scale": 0.8 },
  { "id": "plant", "icon": "🌷",
    "name": { "ar": "ثابت في مكانه", "en": "Stays in place" },
    "hint": { "ar": "زهرة، شجرة، بيت", "en": "Flower, tree, house" },
    "movement": { "profile": "sway" }, "zRange": [-5.5, -2.2], "scale": 1.15 }
]
```

| Field | Meaning |
|---|---|
| `id` | `a-z 0-9 -`, max 32 chars (stored with each drawing) |
| `movement.profile` | `wander` (walk), `hop`, `swim` (3D), `fly` (fast 3D, flapping bob), `drift` (slow rise & sink), `float` (orbit), `sway` (stays put; `"spin": 0.25` rotates it) |
| `movement.*` | Any field of the world `movement` block (speed, waypointPause, verticalBob, orbit, tilt) — overrides it for this type |
| `yRange` | Height band in world units (default: ground for walkers, the world volume for swim/fly/drift/float) |
| `zRange` | Depth band (e.g. the back row for plants and houses) |
| `spawn` | `points` (the world's `spawnPoints`, default for ground walkers) or `random` |
| `anchor` | `feet` (bottom on the ground) or `center` |
| `scale` | Size multiplier on top of `characterScale` |

A world without `characterTypes` still works: the phone skips the question and every
drawing uses the world's `movement` block. `npm test` validates every world's types.
