# Neural background removal — IMG.LY `isnet_quint8` (offline)

Doodle World can cut out drawings with the **IMG.LY `@imgly/background-removal`**
library and its **`isnet_quint8`** ONNX model (the smallest, ~40 MB, quantized).
It runs entirely in the browser (WASM) — no uploads. The model is served from the
app's **own origin**, so it works offline and never contacts IMG.LY's CDN.

If the model is not vendored (or fails, or returns an unusable matte), the app
automatically falls back to the built-in CIELAB flood-fill engine
(`CAMERA_AND_IMAGE_PROCESSING.md` §5). The experience never depends on the model.

## ⚠ License — read before shipping commercially

`@imgly/background-removal` is licensed **AGPL-3.0**; IMG.LY offers a separate
commercial license (contact support@img.ly). Serving a page that bundles the
library to users over a network is what AGPL's network clause is about: a
commercial/closed deployment needs either (a) the commercial license, or (b) AGPL
compliance for the combined work (offering corresponding source to those users).
This is not legal advice — get the license question settled **before** deploying
the model to customers. Until then keep `engine: "lab"` (no AGPL code is loaded).

## Setup (once, on a machine with internet)

```bash
npm install --save-dev @imgly/background-removal esbuild
# npm 7+ installs the onnxruntime-web peer dependency automatically.
# If npm warns about it, install the exact version listed in the package's peerDependencies.
npm run vendor:imgly
```

This creates (served from your own origin):

| Path | Content |
|---|---|
| `app/vendor/imgly/imgly.bundle.js` | library + ONNX runtime glue as one ES module |
| `app/vendor/imgly/data/` | `resources.json` + **only** the `isnet_quint8` model and WASM files |

`tools/vendor-imgly.mjs` downloads IMG.LY's documented self-hosting data package
(`staticimgly.com/@imgly/background-removal-data/<version>/package.tgz`) and prunes
the other two models. Set `IMGLY_MODEL=isnet_fp16` to vendor a different one (and
change `model` in the config to match).

> The script was written against IMG.LY's documented layout but could not be run
> in the authoring environment (no network). If the package layout differs it
> stops with a clear message or copies the files unpruned and prints the keys.

## Offline venues

By default the model files are cached by the service worker the first time they
are used (needs one online run). For a venue that must work offline from the very
first load, precache them (adds ~45 MB to the install):

```bash
npm run precache:gen:models
```

## Configuration — `app/config/experience.config.json`

```json
"imaging": {
  "backgroundRemoval": {
    "engine": "auto",
    "model": "isnet_quint8",
    "device": "cpu",
    "fillHoles": true
  }
}
```

| Key | Values |
|---|---|
| `engine` | `"auto"` neural model when vendored, else flood-fill · `"lab"` never load the model |
| `model` | `"isnet_quint8"` (default) · `"isnet_fp16"` · `"isnet"` |
| `device` | `"cpu"` (WASM, everywhere) · `"gpu"` (WebGPU where available) |
| `fillHoles` | keep enclosed areas solid (a white face inside its outline) |
| `alphaLow` / `alphaHigh` | sharpen the soft matte (defaults 24 / 216) |
| `maxEnclosedFraction` | enclosed areas larger than this share of the image stay transparent (0.85) |

## Pipeline behaviour

1. The model is **warmed up in the background** when a session starts.
2. At capture: perspective-corrected paper → neural matte → original RGB + sharpened
   alpha → hole fill → despeckle → quality gate (kept area 2 %–85 %).
3. Gate fails or model unavailable → CIELAB flood-fill → the same gate. A result that
   still fails opens the manual editor (Magic Wand).
4. Each result records `metrics.engine` (`ml` | `lab`) and, when the model was
   skipped, the reason in the diagnostics log (`ml-unavailable`, `ml-quality`).

Timeout: the pipeline limit is 20 s; on a low-end tablet the first inference can
take a few seconds (WASM). Use `device: "gpu"` on hardware with WebGPU.

## GitHub Pages / CI

The model chunks stay well below GitHub's 100 MB file limit. Two ways to ship them:

* **Commit** `app/vendor/imgly/` (≈45 MB) after running `npm run vendor:imgly`; or
* **Vendor in CI** — set the repository variable `VENDOR_IMGLY=true`
  (Settings → Secrets and variables → Actions → Variables). The workflow then runs
  the vendor step before publishing. Add `PRECACHE_MODELS=true` to precache the model.
