#!/usr/bin/env node
/**
 * Check every story in app/stories/ — run after editing story.json / stage.json:
 *   npm run check-stories
 * Prints clear messages (Arabic) with the story, scene and line number. Exit code 1 on errors.
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateStory, validateStage } from '../app/src/story/storyFormat.js';
import { transformSceneSource } from '../app/src/worlds/htmlScene.js';

const app = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'app');
const dir = join(app, 'stories');
let errors = 0;
let warnings = 0;
const readJson = (p, label) => {
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch (err) {
    console.log(`  ✗ ${label}: ${existsSync(p) ? `JSON غير صحيح — ${err.message}` : 'الملف غير موجود'}`);
    errors++;
    return null;
  }
};

const index = readJson(join(dir, 'index.json'), 'stories/index.json') || { stories: [] };
const worldIds = readJson(join(app, 'worlds', 'index.json'), 'worlds/index.json')?.worlds || [];
const folders = readdirSync(dir).filter((f) => statSync(join(dir, f)).isDirectory() && !f.startsWith('_'));
for (const f of folders) if (!index.stories.includes(f)) { console.log(`⚠ المجلد stories/${f} غير مضاف إلى stories/index.json — لن يظهر في التطبيق`); warnings++; }
readJson(join(dir, 'common.json'), 'stories/common.json');

const linked = new Map();
for (const id of index.stories) {
  console.log(`\n▶ ${id}`);
  const base = join(dir, id);
  if (!existsSync(base)) { console.log(`  ✗ المجلد stories/${id} غير موجود`); errors++; continue; }
  const story = readJson(join(base, 'story.json'), 'story.json');
  const stage = readJson(join(base, 'stage.json'), 'stage.json');
  if (!story || !stage) continue;
  const htmlPath = stage.type === 'html' ? join(base, stage.file || '') : null;
  const st = validateStage(stage, { hasHtmlFile: htmlPath ? existsSync(htmlPath) : null });
  const sr = validateStory(story, stage, { worldIds });
  const errs = [...st.errors, ...sr.errors];
  const warns = [...st.warnings, ...sr.warnings];
  if (htmlPath && existsSync(htmlPath)) {
    const { problems } = transformSceneSource(readFileSync(htmlPath, 'utf8'));
    for (const p of problems) errs.push(`${stage.file}: ${p}`);
  }
  for (const w of story.worlds || []) { if (linked.has(w)) warns.push(`العالم "${w}" مربوط أيضاً بالقصة "${linked.get(w)}" — ستُستخدم الأولى في index.json`); else linked.set(w, id); }
  for (const e of errs) console.log(`  ✗ ${e}`);
  for (const w of warns) console.log(`  ⚠ ${w}`);
  if (!errs.length) console.log(`  ✓ سليمة — ${story.scenes.length} مشهد، البيئة: ${stage.type === 'html' ? stage.file : stage.builtin}، العوالم: ${(story.worlds || []).join(', ') || '—'}`);
  errors += errs.length;
  warnings += warns.length;
}
console.log(`\n${errors ? '✗' : '✓'} ${errors} خطأ · ${warnings} تنبيه`);
process.exit(errors ? 1 : 0);
