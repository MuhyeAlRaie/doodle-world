# Commercial Operations Guide

> **v1.1 update — webcam removed.** Drawings now arrive from children's phones: the
> screen shows a QR code, the phone removes the background and sends the cut-out through
> Supabase, the screen saves it in IndexedDB and deletes it from Supabase. Sections of this
> document about the webcam, automatic capture, detection settings and the operator
> Magic-Wand editor describe v1.0 and no longer apply. Current flow: `README.md`
> ("How it works"), `supabase/README.md`, `docs/PRIVACY.md`.

How Vortigate runs Doodle World as a product line: repositories, editions, releases,
customer deployments and update strategy (spec §18).

## 1. Repository model

| Repository | Contents | Visibility |
|---|---|---|
| **Core** (`doodle-world`) | `app/` — engine, camera, imaging, worlds, PWA, shared UI, tests, dev docs | Private |
| **Marketing website** | `marketing/` — bilingual site, contact config | Private (published as static build) |
| **Customer template** | `customers/customer-template/` — reusable skeleton | Private |
| **Per-customer repos** (one each) | Branding + experience configs, selected/custom worlds, approved assets, deployment notes, custom domain setup | Private |

Each customer repo pins the core version it uses (submodule/import path) and owns its
configuration. The runtime never depends on a central backend, so a customer
deployment is fully standalone.

## 2. Editions

- **Standard Edition** — ship `app/` as-is (`product.edition = "standard"`). Zero
  per-customer work.
- **Custom Branded Edition** — start from `customers/customer-template/`, apply
  Levels 1–4 from `docs/CUSTOMIZATION_GUIDE.md`. Same engine, customer configs.

## 3. Release flow

1. Develop in the core repo; acceptance tests must pass (`npm test` + manual suite in
   `docs/TESTING_AND_ACCEPTANCE.md`).
2. Bump `appVersion` (product.config.json) + `APP_VERSION` (sw.js).
3. `npm run precache:gen` → `npm test` → `node tools/zip-release.mjs` → tag
   `vX.Y.Z` + GitHub Actions runs the suite and builds the release ZIP.
4. Changelog per release; note any config-schema changes with migration steps.

## 4. Customer deployment flow (new customer)

1. Create the customer repo from the template.
2. Apply branding/experience config (Levels 1–2) and worlds.
3. Generate icons/manifest for the customer identity.
4. Deploy to the agreed host (see deployment guide §3–§6); configure domain + HTTPS.
5. Run the on-site checklist (deployment guide §10), including the offline session
   verification and the 20-drawing sequential test.
6. Record the deployment (URL, host, core version, config hash) in the customer repo.

## 5. Update strategy (protecting customer work)

**Rule: core updates never overwrite customer configuration.**

- Customer config lives in the customer repo; core updates ship the engine only.
- Configuration files carry `_notes` and stable keys; the core loader validates
  unknown-but-required fields and fails loudly (never silently rewrites).
- Version migration: if a config schema changes, the release ships a documented
  migration step (e.g. "move `experience.duration` → `experience.session.duration`").
  `core/config.js` accepts optional missing fields with documented defaults.
- Worlds: customer packages are folders; core updates add engines, not worlds.
  `world.json.compatibility.minAppVersion` guards old packages against new engines.

## 6. Rollback

- Every release is a versioned ZIP artifact; redeploy the previous artifact to roll
  back the engine.
- The service worker cache is version-keyed (`doodle-world-vX.Y.Z`), so rollback also
  rolls the offline cache cleanly.
- Customer config rollback = `git revert` in the customer repo.

## 7. Support & diagnostics

- Operators export the local diagnostics log (Settings) — it contains camera errors,
  pipeline timings and world loads, **no names, no images**.
- Common field issues and fixes: `docs/CAMERA_AND_IMAGE_PROCESSING.md` §9.

## 8. Commercial notes

- The 30-character capacity + FIFO is a **product-wide commercial constant** — quote
  it consistently; it is enforced in code and cannot be customized.
- Optional paid services (outside the core app): custom world production (Levels 3–4),
  branding packages, on-site installation.
- The core app has **no recurring cloud costs**; hosting/domains are the only
  external line items.
