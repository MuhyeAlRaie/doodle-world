> **v1.2:** regular clients are now added as `app/clients/<id>/client.json` on the shared
> deployment — see `docs/CLIENTS_AND_PLANS_GUIDE.md`. Use this template only for a client
> that gets a completely separate deployment on its own domain.

# Customer Edition Template

Copy this folder for every new customer (see `docs/CUSTOMIZATION_GUIDE.md`):

1. `cp -r customers/customer-template customers/<customer-name>`
2. Edit `branding.config.json` — business name, logo path, colors, typography.
3. Edit `experience.config.json` — enabled worlds, default world, welcome messages,
   sector preset, audio.
4. If the customer buys a custom world, copy the package into `app/worlds/` and
   register it in `app/worlds/index.json` + `enabledWorlds`.
5. Replace the icon set under `app/assets/icons/` (use `tools/make-icons.py` with
   customer art) and update `app/manifest.webmanifest`.
6. Sync the two config files into `app/config/` (they overwrite the Standard
   defaults — one codebase, two files changed).
7. `npm run precache:gen` → `npm test` → deploy per `docs/DEPLOYMENT_GUIDE.md`.

**Never edit:** `capacity.config.json` (locked product rule), core engine code.
