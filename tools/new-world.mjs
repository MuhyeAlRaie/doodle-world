#!/usr/bin/env node
/**
 * Create a new procedural world package in one command (v1.2).
 *
 *   npm run new-world -- <world-id> --en "Candy Land" --ar "أرض الحلوى" [options]
 *
 * Options
 *   --from <world-id>   start from an existing "recipe" world instead of the template
 *   --public            add it to the ready-made worlds (config/experience.config.json + the demo)
 *   --client <id>       make it the ONE world of that private-world client (clients/<id>/client.json)
 *   --desc-en "…"  --desc-ar "…"   card descriptions
<<<<<<< HEAD
 *   --html <file.html>  use a stand-alone three.js HTML page as the world (builder "html-scene")
=======
>>>>>>> 1149a2ac325a99b581d0d044c8d8066cf8540f0a
 *
 * Creates app/worlds/<world-id>/{world.json, preview.webp, README.md} and registers the id in
 * app/worlds/index.json. Then edit world.json → environment.recipe (docs/PROCEDURAL_WORLD_GUIDE.md).
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeRecipe } from '../app/src/worlds/recipe.js';
<<<<<<< HEAD
import { transformSceneSource } from '../app/src/worlds/htmlScene.js';
=======
>>>>>>> 1149a2ac325a99b581d0d044c8d8066cf8540f0a

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const app = join(root, 'app');
const ID_RE = /^[a-z0-9][a-z0-9-]{1,47}$/;

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}
const has = (name) => process.argv.includes(`--${name}`);
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const writeJson = (p, v) => writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
const fail = (msg) => { console.error(`✗ ${msg}`); process.exit(1); };

const id = process.argv[2];
if (!id || id.startsWith('--')) fail('usage: npm run new-world -- <world-id> --en "Name" --ar "الاسم" [--public | --client <id>] [--from <world-id>]');
if (!ID_RE.test(id)) fail(`world id "${id}" must be lowercase letters, digits and dashes`);
const dir = join(app, 'worlds', id);
if (existsSync(dir)) fail(`app/worlds/${id} already exists`);

// Check --client before creating anything.
const clientArg = arg('client');
if (clientArg) {
  const cPath = join(app, 'clients', clientArg, 'client.json');
  if (!existsSync(cPath)) fail(`clients/${clientArg}/client.json not found — create the client first (npm run new-client)`);
  const plan = readJson(cPath).plan;
  if (plan !== 'private-world') fail(`client "${clientArg}" has plan "${plan}" — --client is for private-world clients`);
}

const from = arg('from');
<<<<<<< HEAD
const htmlFile = arg('html');
let html = null;
if (htmlFile) {
  if (!existsSync(htmlFile)) fail(`cannot find ${htmlFile}`);
  html = readFileSync(htmlFile, 'utf8');
  const { problems, addons } = transformSceneSource(html);
  if (problems.length) fail(`${htmlFile}: ${problems.join(' · ')}`);
  for (const a of addons) {
    if (/controls\//i.test(a.path)) continue;
    if (!existsSync(join(app, 'vendor/three/addons', a.path))) fail(`${htmlFile} imports three/addons/${a.path} — copy it from three.js r160 into app/vendor/three/addons/${a.path} first`);
  }
}
const srcManifest = html ? join(root, 'tools/templates/world-html.json') : from ? join(app, 'worlds', from, 'world.json') : join(root, 'tools/templates/world-recipe.json');
if (!existsSync(srcManifest)) fail(`cannot find ${srcManifest}`);
const m = readJson(srcManifest);
if (!html && m.environment?.builder !== 'recipe') fail(`--from ${from}: only "recipe" worlds can be copied (that one uses builder "${m.environment?.builder}")`);
=======
const srcManifest = from ? join(app, 'worlds', from, 'world.json') : join(root, 'tools/templates/world-recipe.json');
if (!existsSync(srcManifest)) fail(`cannot find ${srcManifest}`);
const m = readJson(srcManifest);
if (m.environment?.builder !== 'recipe') fail(`--from ${from}: only "recipe" worlds can be copied (that one uses builder "${m.environment?.builder}")`);
>>>>>>> 1149a2ac325a99b581d0d044c8d8066cf8540f0a

m.id = id;
m.version = '1.0.0';
m.name = { ar: arg('ar') || m.name?.ar || id, en: arg('en') || m.name?.en || id };
m.description = { ar: arg('desc-ar') || m.description?.ar || '', en: arg('desc-en') || m.description?.en || '' };
<<<<<<< HEAD
if (!html) {
  m.environment.recipe.seed = Math.floor(Math.random() * 100000);
  normalizeRecipe(m.environment.recipe); // throws if the recipe is invalid
}

mkdirSync(dir, { recursive: true });
writeJson(join(dir, 'world.json'), m);
if (html) writeFileSync(join(dir, 'scene.html'), html);
copyFileSync(from ? join(app, 'worlds', from, 'preview.webp') : join(root, 'tools/templates/world-preview.webp'), join(dir, 'preview.webp'));
writeFileSync(join(dir, 'README.md'), html
  ? `# World Package — ${m.name.en} / ${m.name.ar}\n\nThree.js HTML page used as a world (builder \`html-scene\`). The scene is \`scene.html\` — edit it like any web page.\nAdjust \`world.json → spawnPoints / boundaries / characterTypes\` so characters walk on the free ground — see docs/PROCEDURAL_WORLD_GUIDE.md §9.\nReplace \`preview.webp\` with a screenshot of the world (WebP).\n`
  : `# World Package — ${m.name.en} / ${m.name.ar}\n\nProcedural world built with the \`recipe\` builder (no 3D files).\nEdit \`world.json → environment.recipe\` — see docs/PROCEDURAL_WORLD_GUIDE.md.\nReplace \`preview.webp\` with a screenshot of the world (1280×800, WebP).\n`);
=======
m.environment.recipe.seed = Math.floor(Math.random() * 100000);
normalizeRecipe(m.environment.recipe); // throws if the recipe is invalid

mkdirSync(dir, { recursive: true });
writeJson(join(dir, 'world.json'), m);
copyFileSync(from ? join(app, 'worlds', from, 'preview.webp') : join(root, 'tools/templates/world-preview.webp'), join(dir, 'preview.webp'));
writeFileSync(join(dir, 'README.md'), `# World Package — ${m.name.en} / ${m.name.ar}\n\nProcedural world built with the \`recipe\` builder (no 3D files).\nEdit \`world.json → environment.recipe\` — see docs/PROCEDURAL_WORLD_GUIDE.md.\nReplace \`preview.webp\` with a screenshot of the world (1280×800, WebP).\n`);
>>>>>>> 1149a2ac325a99b581d0d044c8d8066cf8540f0a

const indexPath = join(app, 'worlds/index.json');
const index = readJson(indexPath);
if (!index.worlds.includes(id)) index.worlds.push(id);
writeJson(indexPath, index);
console.log(`✓ app/worlds/${id}/ created and registered in worlds/index.json`);

if (has('public')) {
  const expPath = join(app, 'config/experience.config.json');
  const exp = readJson(expPath);
  if (!exp.enabledWorlds.includes(id)) exp.enabledWorlds.push(id);
  writeJson(expPath, exp);
  const demoPath = join(app, 'clients/demo/client.json');
  const demo = readJson(demoPath);
  if (Array.isArray(demo.worlds) && !demo.worlds.includes(id)) { demo.worlds.push(id); writeJson(demoPath, demo); }
  console.log('✓ added to the ready-made worlds (experience.config.json) and the public demo');
  console.log('  → standard clients that list "worlds" in their client.json need it added there too (npm run check-clients shows them)');
}

const client = arg('client');
if (client) {
  const cPath = join(app, 'clients', client, 'client.json');
  const c = readJson(cPath);
  c.worlds = [id];
  delete c.defaultWorld;
  writeJson(cPath, c);
  console.log(`✓ set as the private world of client "${client}"`);
}

<<<<<<< HEAD
console.log(`\nNext:\n  1. edit app/worlds/${id}/world.json  (${html ? 'spawnPoints, boundaries, characterTypes — where characters may walk' : 'environment.recipe, lighting, characterTypes'})\n  2. npm run serve  → open http://localhost:8080/?client=demo (or the client) and look at it\n  3. replace app/worlds/${id}/preview.webp with a screenshot\n  4. npm test  → git push`);
=======
console.log(`\nNext:\n  1. edit app/worlds/${id}/world.json  (environment.recipe, lighting, characterTypes)\n  2. npm run serve  → open http://localhost:8080/?client=demo (or the client) and look at it\n  3. replace app/worlds/${id}/preview.webp with a screenshot\n  4. npm test  → git push`);
>>>>>>> 1149a2ac325a99b581d0d044c8d8066cf8540f0a
