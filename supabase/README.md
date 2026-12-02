# Supabase setup (once, ~5 minutes)

Supabase is only a **short-lived mailbox** between a child's phone and a client's screen.
A drawing waits there for a few seconds: the screen saves it in its own browser
(IndexedDB) and deletes it from Supabase immediately.

## 1. Create the project
1. https://supabase.com → New project (any region close to your clients, e.g. Frankfurt).
2. **SQL Editor** → paste the whole of [`setup.sql`](setup.sql) → **Run**.
3. Optional but recommended: **Database → Extensions → `pg_cron` → Enable**, then run
   `setup.sql` again. This adds a job that removes drawings sent to a screen that was
   switched off (after 6 hours).

## 2. Realtime (instant appearance)
**Project Settings → Realtime** → make sure **"Allow public access"** is ON
(i.e. *not* "private channels only"). Screens listen on public broadcast channels named
`doodle-world:<screen id>`. If Realtime is off, everything still works — the screen
picks drawings up by polling every 6 seconds instead of instantly.

## 3. Connect the app
**Project Settings → API** → copy the **Project URL** and the **anon / publishable key**
into `app/config/remote.config.json`:

```json
{
  "supabaseUrl": "https://YOUR-PROJECT.supabase.co",
  "supabaseAnonKey": "eyJ... or sb_publishable_..."
}
```

Both values are public by design (they ship to every browser). Never put the
`service_role` / secret key anywhere in this app.

Commit + push → GitHub Pages redeploys.

## How the data is protected
| Who | Can do | Cannot do |
|---|---|---|
| Phone (scanned QR) | INSERT one drawing for that screen | read, list or delete anything |
| Screen (client PC) | SELECT / DELETE rows whose `session_id` = its own screen id (sent in the `x-dw-screen` header) | see any other client's drawings |

* The screen id is a 132-bit random secret generated in each client's browser and is
  only shown inside its QR code. *Settings → Phones & QR code → Generate a new QR code*
  replaces it (old printed codes stop working).
* Column checks reject anything that is not a WebP/PNG drawing under ~1.5 MB, invalid
  ids, or names longer than 24 characters; the screen also re-checks the image bytes.
* Flood guard: at most 30 drawings can wait for one screen.

## Capacity for 50 clients
Each screen polls once every 6 s (≈ 8 requests/s for 50 screens) and keeps one
Realtime connection (50 of the 200 the free plan allows). A drawing is ~100–300 KB and
lives for seconds, so storage stays near zero. The free plan is enough to start;
move to Pro if you exceed ~150 always-on screens or need guaranteed uptime.

## Local testing
`supabase start` (Supabase CLI) gives `http://localhost:54321` — `http://localhost`
URLs are accepted for development only. For real phones, use the deployed HTTPS
GitHub Pages address (phones cannot reach `localhost` on your PC).
