# Privacy & Data Handling (v1.1 — phone + QR code)

Doodle World is designed for children. Privacy is architectural, not a policy layer.

## The data path of one drawing

1. **On the child's phone** — the photo is taken and the background is removed *on the
   phone*. The original photo (table, hands, surroundings) **never leaves the phone**.
2. **Supabase (transit only)** — only the transparent cut-out of the drawing
   (WebP, ~100–300 KB), the chosen type (e.g. "flies") and an optional first name are
   sent as one row to the venue operator's Supabase project.
3. **Client screen** — fetches that row, saves it in **its own browser (IndexedDB)**,
   shows it in the world and **deletes the row from Supabase immediately** (normally
   within 1–6 seconds). Rows that were never picked up (screen switched off) are removed
   automatically after 6 hours by the cleanup job (`supabase/setup.sql`).

No accounts, no logins, no analytics, no third-party scripts, no tracking.

## Who can see a drawing

- **Phones can only send.** They cannot read, list or delete anything.
- **Each screen can only read and delete drawings addressed to its own QR code**
  (enforced by Row Level Security in Supabase). Screens cannot see each other.
- The QR code contains a 132-bit random screen id. The operator can replace it at any
  time (*Settings → Phones & QR code*); the old code stops working.

## Children's names

- Optional, typed by the child on the phone (max 24 characters, first name suggested).
- Shown as a label above the character; stored together with the drawing in the
  client's browser only, and removed when the character leaves the world.
- The venue can turn the name field off (`experience.session.askChildName: false`).

## What is stored where

| Where | Content | How long |
|---|---|---|
| Child's phone | The photo the child took (their own camera roll/browser) | Under the family's control |
| Supabase table `doodle_uploads` | Cut-out drawing + type + optional first name | Seconds (max 6 h if the screen is off) |
| Client browser — IndexedDB | Cut-out drawings + type + optional first name of the characters currently in each world (max 30 per world) | Until replaced (FIFO), cleared by the operator, or browser data is cleared |
| Client browser — localStorage | Operator preferences, the screen id | Until cleared |
| Service-worker cache | App code/assets only | Until the next app update |

## Operator controls

- **Clear characters** (session panel) — removes every character of the current world
  from the screen and from the browser.
- **Delete all saved characters** (Settings) — all worlds.
- **Generate a new QR code** (Settings).

## Venue guidance

- Ask children to photograph only the drawing, not people.
- Display a short notice next to the screen: "Drawings you send appear on this screen
  and are stored only on this computer."

© Vortigate — this document may be shared with venue customers and parents.
