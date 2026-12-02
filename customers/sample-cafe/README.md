# Sample Customer Edition — "Bloom Café" (Café preset, Levels 1+2)

A completed example of a Custom Branded Edition derived from the customer template.
To deploy it: copy the two config files over `app/config/branding.config.json` and
`app/config/experience.config.json`, regenerate precache, deploy.

- Sector preset: `cafe` (warm colors, gentle interactions, Magical Garden world)
- Language mode: `ar-en` (bilingual)
- Capacity: 30 characters, FIFO — **locked** (identical to Standard Edition)
- Custom worlds: none (Level 3 not purchased)

Deployment notes: venue uses a mini PC + 43" screen (children send drawings from phones via the on-screen QR code); app served
locally (`node tools/serve.mjs`) behind Caddy for LAN HTTPS.
