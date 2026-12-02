# Deployment Guide

> **v1.1 update — webcam removed.** Drawings now arrive from children's phones: the
> screen shows a QR code, the phone removes the background and sends the cut-out through
> Supabase, the screen saves it in IndexedDB and deletes it from Supabase. Sections of this
> document about the webcam, automatic capture, detection settings and the operator
> Magic-Wand editor describe v1.0 and no longer apply. Current flow: `README.md`
> ("How it works"), `supabase/README.md`, `docs/PRIVACY.md`.

Doodle World ships as a **pure static web app**. There is no build step, no backend
and no database. Deploy the `app/` folder to any static hosting that permits
commercial use; the marketing site (`marketing/`) deploys the same way.

## 1. Local development

```bash
node tools/serve.mjs            # serves app/ at http://localhost:8080
npm test                        # automated tests (node --test)
npm run precache:gen            # regenerate the offline manifest after asset changes
```

Camera access works on `http://localhost` (browsers treat it as a secure context).
For camera testing from other LAN devices, serve over HTTPS (section 4).

## 2. Production build

There is nothing to compile — the source is the artifact. The release steps are:

```bash
npm run precache:gen            # MUST run before every release (refreshes precache.js)
npm test                        # keep green
node tools/zip-release.mjs      # packages the repo into a versioned ZIP
```

Deploy = copy `app/` to the web root. Do not set absolute asset paths anywhere — the
app is fully relative (`./src/...`, `./worlds/...`), so it works at a domain root AND
under a subpath.

## 3. Hosting options

| Option | Notes |
|---|---|
| Customer-premises mini server (recommended for venues) | Any small PC/NUC serving the folder; camera and screen are local anyway |
| Static hosting providers | Use providers whose **current terms explicitly permit commercial use**; enable gzip/brotli |
| GitHub Pages | Development previews and non-commercial demos only (per spec §19) |

GitHub hosts the **source repositories** (private) and GitHub Actions can run
`npm test` + precache generation + release packaging on every tag.

## 4. HTTPS (mandatory for camera)

- Most static hosts provide HTTPS automatically.
- Self-hosted venue server: put a reverse proxy (Caddy is easiest — automatic
  certificates) in front, or run the operator browser on the same machine and use
  `localhost`.
- Custom domain: point DNS at the host, issue the certificate, keep `start_url`
  relative (`./index.html`) so scope survives any path.

## 5. Installing the PWA at the venue

1. Open the deployed URL in Chrome/Edge on the Host computer.
2. Allow camera access when prompted (once).
3. Wait for the **Offline ready** indicator on the dashboard (first visit caches all
   assets — this is the "installation").
4. Install: address-bar install icon → *Install Doodle World* → it launches in a
   standalone window (standalone display mode, custom name/icons).
5. Offline verification (do this at every install):
   - close the browser completely, disconnect internet, reopen;
   - start a session, capture 2–3 drawings, confirm characters appear;
   - only then hand over to staff.

## 6. Subpath deployment

The app, service worker and manifest are 100% relative. To deploy under
`https://host/venue-a/`: copy `app/` there; the SW registers with `scope: './'` and
`start_url: './index.html'` resolves under the subpath. No path edits required.

## 7. Versioned releases & updates

- Bump `appVersion` in `config/product.config.json` and `APP_VERSION` in `sw.js`.
- `npm run precache:gen` → test → package → deploy **fresh files**; do not leave a
  mix of old/new files (the precache list is content-complete).
- The SW activates the new cache (`doodle-world-vX.Y.Z`), deletes the old one and
  notifies open clients. A reload picks it up; kiosk machines should be restarted
  nightly or weekly anyway.

## 8. Updating an existing customer deployment

1. Deploy the new build next to (not over) the running one where possible.
2. Verify with a quick session test, then switch.
3. Rollback = redeploy the previous versioned artifact (ZIPs are kept per release);
   the SW version bump prevents stale cache mixing.
4. Customer configuration lives in the customer repository — core updates never
   overwrite it (see `docs/COMMERCIAL_OPERATIONS_GUIDE.md`).

## 9. Costs

Core application: **no recurring cloud costs** — no backend, no processing, no
image storage. Optional external costs outside the core app: domain name, static
hosting (or none, if self-hosted on premises), custom world production (service).

## 10. Pre-handover checklist

- [ ] HTTPS + custom domain working; camera permission flow tested
- [ ] PWA installed; **offline session verified** (internet disconnected)
- [ ] 20-drawing sequential capture test passed on site hardware
- [ ] FIFO visible: 31st drawing replaced the 1st (operator demo)
- [ ] Storage usage sane (Settings → storage line)
- [ ] Sector preset / branding applied and reviewed in AR + EN
- [ ] Staff briefed: start session, name entry, hold paper steady, end session
