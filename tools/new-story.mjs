#!/usr/bin/env node
/**
 * Create a new story in one command (Story Mode, v2.1).
 *
 *   npm run new-story -- <story-id> --ar "العنوان" --en "Title" [options]
 *
 * Options
 *   --html <file.html>     your own three.js page as the environment (copied to stage.html)
 *   --builtin <stage>      or a built-in stage: starry-valley | coral-reef | moon-base
 *   --world <world-id>     link the story to a world (repeat --world for several)
 *   --from <story-id>      copy the scenes of an existing story instead of the template
 *
 * Creates app/stories/<story-id>/{story.json, stage.json, stage.html?, README.md}
 * and adds the id to app/stories/index.json. Then:
 *   1. open  http://localhost:8080/stage-editor.html?story=<story-id>   (npm run serve)
 *      → set the camera, the marks (places), and move / hide / resize objects → Save stage.json
 *   2. edit  story.json (the text and actions)
 *   3. run   npm run check-stories
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSceneSource } from '../app/src/worlds/htmlScene.js';
import { BUILTIN_STAGES } from '../app/src/story/storyFormat.js';
import { prettyJson } from '../app/src/story/prettyJson.js';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const app = join(root, 'app');
const storiesDir = join(app, 'stories');
const ID_RE = /^[a-z0-9][a-z0-9-]{1,47}$/;

const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const all = (name) => args.flatMap((a, i) => (a === `--${name}` && args[i + 1] ? [args[i + 1]] : []));
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const write = (p, v) => writeFileSync(p, prettyJson(v));
const fail = (msg) => { console.error(`✗ ${msg}`); process.exit(1); };

const id = args[0];
if (!id || id.startsWith('--')) fail('usage: npm run new-story -- <story-id> --ar "العنوان" --en "Title" [--html file.html | --builtin starry-valley] [--world <world-id>] [--from <story-id>]');
if (!ID_RE.test(id)) fail(`story id "${id}" must be lowercase letters, digits and dashes (e.g. cafe-party)`);
const dir = join(storiesDir, id);
if (existsSync(dir)) fail(`app/stories/${id} already exists`);

const htmlFile = arg('html');
const builtin = arg('builtin');
if (htmlFile && builtin) fail('use --html OR --builtin, not both');
if (builtin && !BUILTIN_STAGES[builtin]) fail(`--builtin must be one of: ${Object.keys(BUILTIN_STAGES).join(', ')}`);
if (htmlFile) {
  if (!existsSync(htmlFile)) fail(`cannot find ${htmlFile}`);
  const { problems } = transformSceneSource(readFileSync(htmlFile, 'utf8'));
  if (problems.length) fail(`${htmlFile}: ${problems.join(' · ')}`);
}
const worldIds = readJson(join(app, 'worlds', 'index.json')).worlds || [];
const worlds = all('world');
for (const w of worlds) if (!worldIds.includes(w)) fail(`world "${w}" is not in app/worlds/index.json (available: ${worldIds.join(', ')})`);

const from = arg('from');
let story;
if (from) {
  const src = join(storiesDir, from, 'story.json');
  if (!existsSync(src)) fail(`story "${from}" not found`);
  story = readJson(src);
} else {
  story = readJson(join(root, 'tools', 'templates', 'story-template.json'));
}
story.id = id;
story.title = { ar: arg('ar') || story.title?.ar || id, en: arg('en') || story.title?.en || id };
story.worlds = worlds;

const stage = htmlFile
  ? { type: 'html', file: 'stage.html', groundY: 0, actorScale: 1 }
  : { type: 'builtin', builtin: builtin || 'starry-valley', groundY: 0, actorScale: 1 };
stage.marks = {
  front: { x: 0, z: 1.2 }, front2: { x: 0, z: -1 }, village: { x: 0, z: -2.8 },
  stageLeft: { x: -3.5, z: 0 }, stageRight: { x: 3.5, z: 0 },
  offL: { x: -13, z: 1 }, offR: { x: 13, z: 1 },
};
stage.objects = {};
let copyStageHtml = null;
if (from) {
  try {
    const src = readJson(join(storiesDir, from, 'stage.json'));
    if (!htmlFile && !builtin) {
      // Same environment as the copied story (camera, marks, objects, html page).
      Object.assign(stage, src);
      if (src.type === 'html') copyStageHtml = join(storiesDir, from, src.file || 'stage.html');
    } else {
      stage.marks = { ...src.marks, ...stage.marks }; // keep the places the copied scenes use
    }
  } catch { /* template marks */ }
}

mkdirSync(dir, { recursive: true });
write(join(dir, 'story.json'), story);
write(join(dir, 'stage.json'), stage);
if (htmlFile) copyFileSync(htmlFile, join(dir, 'stage.html'));
else if (copyStageHtml && existsSync(copyStageHtml)) copyFileSync(copyStageHtml, join(dir, stage.file || 'stage.html'));
writeFileSync(join(dir, 'README.md'), `# ${story.title.ar} — ${story.title.en}

| الملف | ماذا فيه |
|---|---|
| \`story.json\` | النص والمشاهد والحركات (عربي + إنجليزي) |
| \`stage.json\` | البيئة: ${stage.type === 'html' ? 'stage.html' : `مسرح جاهز "${stage.builtin}"`}، الكاميرا، الأماكن (marks)، تعديل الأشياء (objects) |
${stage.type === 'html' ? '| `stage.html` | صفحة three.js التي صممتها (البيئة نفسها) |\n' : ''}
1. شغّل \`npm run serve\` وافتح http://localhost:8080/stage-editor.html?story=${id}
2. رتّب الكاميرا والأماكن والأشياء ← «حفظ stage.json» (احفظه فوق الملف في هذا المجلد).
3. عدّل \`story.json\` ثم \`npm run check-stories\`.
`);

// Register + link worlds (one world → one story: remove the world from other stories).
const indexPath = join(storiesDir, 'index.json');
const index = readJson(indexPath);
index.stories = [...(index.stories || []).filter((s) => s !== id), id];
write(indexPath, index);
for (const other of index.stories) {
  if (other === id || !worlds.length) continue;
  const p = join(storiesDir, other, 'story.json');
  if (!existsSync(p)) continue;
  const s = readJson(p);
  const before = (s.worlds || []).length;
  s.worlds = (s.worlds || []).filter((w) => !worlds.includes(w));
  if (s.worlds.length !== before) { write(p, s); console.log(`  ↳ unlinked ${worlds.join(', ')} from "${other}"`); }
}

console.log(`✓ created app/stories/${id}/ (${stage.type === 'html' ? 'HTML stage' : `built-in stage ${stage.builtin}`})${worlds.length ? ` linked to ${worlds.join(', ')}` : ''}`);
console.log(`  next: npm run serve → http://localhost:8080/stage-editor.html?story=${id}`);
