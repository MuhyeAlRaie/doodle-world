# Privacy & Data Handling

Doodle World is designed for children. Privacy is architectural, not a policy layer.

## What the product does

- **Drawings never leave the computer.** Camera frames and processed images exist
  only in browser memory (canvas / blobs). Nothing is uploaded, ever.
- **No remote storage, no cloud processing, no analytics, no third-party scripts.**
  The app makes zero network requests after the initial install/caching visit.
- **No accounts, no login, no databases.** Nothing to breach, nothing to retain.

## Children's names

- Entered by the operator, held in **one JavaScript variable**, displayed optionally
  as a floating label above the character.
- Cleared automatically once consumed (after the character is created) and at session
  end. Never written to localStorage, never persisted, never transmitted.
- The name input states this to operators in both languages.

## Session end cleanup (automatic)

1. Camera tracks stopped (webcam released).
2. All characters removed; textures/materials disposed (GPU memory freed).
3. Names, frames and pipeline state wiped.
4. Audio stopped. The app returns to the dashboard as if freshly started.

## What is stored on disk (and what is not)

| Stored | Content |
|---|---|
| Service-worker cache | App code/assets only (no child data) |
| `localStorage` | Operator preferences only (camera choice, volume, language) — no names, no drawings |

## Venue guidance

- Position the camera so it captures the paper, not children's faces.
- Use the "End session" button between groups to reset everything.
- The offline indicator means the app talks to no server at all — a network monitor
  confirms zero traffic during sessions.

© Vortigate — this document may be shared with venue customers and parents.
