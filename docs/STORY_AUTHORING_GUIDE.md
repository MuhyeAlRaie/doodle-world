# Doodle World — Story Authoring Guide

## Current implementation

Story Mode loads story packages from `app/stories/<story-id>/story.json`. Each package names an existing world using `worldId`. The Story Director loads that world's `world.json`, runs the story scenes, then restores the world that was active before the story started.

The first package is `app/stories/magic-forest/story.json`, linked to `app/worlds/enchanted-forest/world.json`. Story narration is currently spoken using the browser SpeechSynthesis API; optional pre-recorded audio and per-action animation timelines are not yet implemented.

## Add a story

1. Create `app/stories/<new-story-id>/`. Use lowercase letters, numbers, and hyphens only.
2. Create `story.json` using the schema below.
3. Set `worldId` to the exact `id` of an existing folder under `app/worlds/`. Do not duplicate the world's environment definition in the story.
4. Add the story to `app/stories/index.json` (metadata/catalogue).
5. Test with 1, 5, 15, and 30 active drawings.

## Minimal story.json schema

```json
{
  "id": "space-adventure",
  "version": "1.0.0",
  "worldId": "outer-space",
  "name": { "ar": "مغامرة الفضاء", "en": "Space Adventure" },
  "description": { "ar": "وصف القصة", "en": "Story description" },
  "duration": 90,
  "language": ["ar", "en"],
  "scenes": [
    {
      "id": "gather",
      "title": { "ar": "التجمع", "en": "Gather" },
      "narration": { "ar": "نص الراوي بالعربية.", "en": "Narrator text in English." },
      "formation": "gather"
    },
    {
      "id": "quest",
      "title": { "ar": "المهمة", "en": "The Quest" },
      "narration": { "ar": "نص المشهد.", "en": "Scene narration." },
      "formation": "quest"
    },
    {
      "id": "ending",
      "title": { "ar": "النهاية", "en": "The Ending" },
      "narration": { "ar": "نهاية القصة.", "en": "The story ending." },
      "formation": "celebrate"
    }
  ]
}
```

## Supported formations

The current Story Director supports these formation identifiers:

- `gather`: all characters arranged in rows.
- `quest`: hero at the front; the remaining cast arranged around the hero.
- `celebrate`: all characters arranged in a celebration circle.

Use one of these values for `formation`. Other values currently fall through to the default positioning logic and do not create new animations.

## Link a story to a world

Set `worldId` to the existing world's manifest ID. Examples:

| Story | worldId |
|---|---|
| Enchanted forest story | `enchanted-forest` |
| Space story | `outer-space` |
| Underwater story | `underwater-adventure` |
| Garden story | `magical-garden` |

The loader fetches `worlds/<worldId>/world.json` and passes the manifest to the existing World Engine. It validates that the manifest's `id` matches `worldId`. The previous world manifest and character transforms are restored when the story ends or is stopped.

## Run a selected story

The default UI starts `magic-forest`. Other UI or application code can select a package by ID:

```js
await session.startStory('space-adventure', {
  onSubtitle: ({ title, text }) => {
    // Update the story subtitle UI.
  },
  onState: ({ state, count }) => {
    // Handle playing, completed, and stopped states.
  }
});
```

For compatibility, `session.startStory(callbacks)` still starts the default `magic-forest` story.

## Add another world

Create and validate the world package under `app/worlds/<world-id>/` first, and add its ID to `app/worlds/index.json`. Then reference that ID from the story's `worldId`. Follow `docs/WORLD_CREATION_GUIDE.md` for the world package requirements.

## Current limitations

- Narration uses browser SpeechSynthesis, not bundled studio voice recordings.
- Scene narration is sequential; exact audio-to-animation timestamp synchronization is not implemented.
- The `actions` array is not currently interpreted. Use `formation` values supported above.
- Story `duration` is descriptive metadata; actual playback duration depends on narration voice and text length.
- Story catalogue UI selection is not yet exposed; the current session button starts the default story. Call `session.startStory('<id>', callbacks)` to select another story programmatically.

## Checklist

- [ ] Story folder and `story.json` use the same ID.
- [ ] `worldId` exactly matches an existing world manifest ID.
- [ ] Arabic and English narration are provided.
- [ ] Each scene uses a supported `formation`.
- [ ] Story works with 1, 5, 15, and 30 drawings.
- [ ] Stop and completion restore the original world and character positions.
