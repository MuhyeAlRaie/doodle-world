/**
 * Doodle World — vendor the IMG.LY background-removal engine for OFFLINE use.
 *
 *   npm install --save-dev @imgly/background-removal esbuild
 *   npm run vendor:imgly
 *
 * Produces (all served from the app's own origin — nothing from IMG.LY's CDN at runtime):
 *   app/vendor/imgly/imgly.bundle.js   library + ONNX runtime glue, one ES module
 *   app/vendor/imgly/data/             resources.json + ONLY the isnet_quint8 model & WASM
 *
 * LICENSE: @imgly/background-removal is AGPL-3.0 — read docs/ML_BACKGROUND_REMOVAL.md.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'app', 'vendor', 'imgly');
const dataDir = join(outDir, 'data');
const MODEL = process.env.IMGLY_MODEL || 'isnet_quint8';

const fail = (msg) => { console.error(`\n✗ ${msg}\n`); process.exit(1); };

// 1) Installed package + version -------------------------------------------------
const pkgPath = join(root, 'node_modules', '@imgly', 'background-removal', 'package.json');
if (!existsSync(pkgPath)) fail('Run first:  npm install --save-dev @imgly/background-removal esbuild');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
const version = pkg.version;
console.log(`@imgly/background-removal ${version}  (license: ${pkg.license || 'see LICENSE.md'} — AGPL-3.0)`);
const peers = pkg.peerDependencies || {};
for (const [name, range] of Object.entries(peers)) {
  if (!existsSync(join(root, 'node_modules', ...name.split('/')))) {
    fail(`Missing peer dependency: npm install --save-dev ${name}@${range}`);
  }
}

// 2) Bundle the JS ----------------------------------------------------------------
let esbuild;
try { esbuild = await import('esbuild'); } catch { fail('Run first:  npm install --save-dev esbuild'); }
mkdirSync(outDir, { recursive: true });
await esbuild.build({
  entryPoints: [join(root, 'tools', 'imgly-entry.js')],
  bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true,
  outfile: join(outDir, 'imgly.bundle.js'), logLevel: 'info',
});

// 3) Model + WASM data (documented self-hosting package) --------------------------
const url = `https://staticimgly.com/@imgly/background-removal-data/${version}/package.tgz`;
const work = join(tmpdir(), `imgly-data-${Date.now()}`);
mkdirSync(work, { recursive: true });
const tgz = join(work, 'package.tgz');
console.log(`Downloading ${url} …`);
const res = await fetch(url);
if (!res.ok) fail(`Download failed (${res.status}). Download the package manually, extract it, and copy package/dist/* into app/vendor/imgly/data/`);
writeFileSync(tgz, Buffer.from(await res.arrayBuffer()));
execFileSync('tar', ['-xzf', tgz, '-C', work], { stdio: 'inherit' });
const src = join(work, 'package', 'dist');
if (!existsSync(join(src, 'resources.json'))) fail('Unexpected package layout: resources.json not found in package/dist');

// 4) Prune to ONE model so the app stays small -------------------------------------
rmSync(dataDir, { recursive: true, force: true });
mkdirSync(dataDir, { recursive: true });
const resources = JSON.parse(readFileSync(join(src, 'resources.json'), 'utf8'));
const otherModels = ['isnet_fp16', 'isnet'].filter((m) => m !== MODEL);
const isOtherModel = (key) => otherModels.some((m) => key.endsWith(`/${m}`) || key.includes(`/${m}.`) || key === m);
const kept = {};
const hashes = new Set();
for (const [key, entry] of Object.entries(resources)) {
  if (isOtherModel(key)) continue;
  kept[key] = entry;
  for (const c of entry.chunks || []) hashes.add(c.hash);
}
if (!Object.keys(kept).some((k) => k.includes(MODEL))) {
  console.warn(`! No resource key containing "${MODEL}" — copying every file unpruned. Keys:`, Object.keys(resources).join(', '));
  for (const name of readdirSync(src)) copyFileSync(join(src, name), join(dataDir, name));
} else {
  writeFileSync(join(dataDir, 'resources.json'), JSON.stringify(kept));
  let missing = 0;
  for (const h of hashes) {
    const f = join(src, h);
    if (existsSync(f)) copyFileSync(f, join(dataDir, h)); else missing++;
  }
  if (missing) console.warn(`! ${missing} chunk file(s) referenced but not found in the package`);
}
rmSync(work, { recursive: true, force: true });

// 5) Report ------------------------------------------------------------------------
let total = 0;
for (const name of readdirSync(dataDir)) total += statSync(join(dataDir, name)).size;
console.log(`\n✓ Vendored ${MODEL}: ${(total / 1048576).toFixed(1)} MB in app/vendor/imgly/data/`);
console.log('Next: npm run precache:gen:models   (precache the model for fully-offline venues)');
console.log('      or keep the default (model is cached on first online use).');
