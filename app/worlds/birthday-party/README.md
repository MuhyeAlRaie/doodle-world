# Birthday Party — حفلة عيد الميلاد

- `scene.html` — the world (three.js r160, everything built in code). Source copy: `worlds-source/birthday-party.html`.
- Story: `app/stories/birthday-surprise/` (linked with `"story": "birthday-surprise"` in world.json).
  The operator taps the birthday child's drawing before the story starts; every other drawing joins as a guest.
- Named groups for Story Mode: `cake`, `candle-flames`, `banner`, `gifts`, `big-balloon`, `balloons-l`, `balloons-r`, `bunting`, `fairy-lights`, `confetti`.
- Free ground for drawings: x −8…8, z 3…12.5 (see `boundaries` / `spawnPoints`).
- Music: the built-in synth by default. For a song file see `audio._notes` in world.json.
