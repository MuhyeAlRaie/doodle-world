# World Package — Enchanted Forest

Sample world #4 (spec §12): demonstrates that new worlds are added as
self-contained packages **without touching the core engine**.

Structure:

```
enchanted-forest/
  world.json      # manifest (validated on load)
  preview.webp    # card preview image (rendered from the live world)
  README.md       # this file
```

This package uses `environment.type = "procedural"` with builder `forest`
(shipped in `app/src/worlds/forest.js`) so it works with zero external assets.
A custom world would instead ship `environment.glb` and set
`environment.type = "glb"` — see `docs/WORLD_CREATION_GUIDE.md` for the full
authoring, optimization, validation and publishing workflow.
