/**
 * Doodle World — Story Mode: the story file format (pure, no DOM / three.js).
 *
 * A story lives in its own folder:
 *
 *   app/stories/<id>/story.json   ← the script: title, linked worlds, music, scenes (Arabic + English)
 *   app/stories/<id>/stage.json   ← the environment: built-in stage OR an HTML file, camera,
 *                                    marks (places actors go), objects (move / hide / resize things)
 *   app/stories/<id>/stage.html   ← optional: your own three.js page used as the environment
 *   app/stories/index.json        ← list of story ids shown in the app
 *   app/stories/common.json       ← shared lines (cast reveal, "The End", credits)
 *
 * Used by: the app (loader), tools/check-stories.mjs, tools/new-story.mjs, the stage editor, tests.
 * Full guide (AR): docs/STORY_MODE_GUIDE.md
 */

import { storyRoles, RESERVED_ROLE_IDS, KINDS } from './roles.js';

/** Default parts (a story may define its own in "roles"). */
export const ROLES = ['hero', 'friend', 'guide', 'trickster'];
export const GROUPS = ['main', 'helpers', 'all', 'team0', 'team1', 'team2', 'team3'];
export const WHO = [...ROLES, ...GROUPS];
export const ROLE_ID_RE = /^[a-zA-Z][a-zA-Z0-9]{0,23}$/;

/** The part ids of a story (its own "roles", or the defaults). */
export function roleIdsOf(story) { return storyRoles(story).map((r) => r.id); }
/** Everything "who" may name in this story. */
export function whoOf(story) { return [...roleIdsOf(story), ...GROUPS]; }
/** {placeholders} allowed in this story's text. */
export function placeholdersOf(story) { return [...roleIdsOf(story), 'helpersCall', 'everyoneCall', 'count', ...AGE_PLACEHOLDERS]; }
/** Optional age typed by the operator (a role with "askAge": true): {age} = number, {ageText} = "5 years old" / "5 سنوات". */
export const AGE_PLACEHOLDERS = ['age', 'ageText'];
export const MAX_AGE = 120;

/** A valid age (1…120) or null. */
export function cleanAge(v) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 1 && n <= MAX_AGE ? n : null;
}

/** "سنة واحدة" · "سنتين" · "5 سنوات" · "12 سنة" — "1 year old" · "5 years old". */
export function ageText(age, lang = 'ar') {
  const n = cleanAge(age);
  if (!n) return '';
  if (lang === 'en') return n === 1 ? '1 year old' : `${n} years old`;
  if (n === 1) return 'سنة واحدة';
  if (n === 2) return 'سنتين';
  if (n <= 10) return `${n} سنوات`;
  return `${n} سنة`;
}
export const MOODS = ['day', 'dusk', 'night', 'dark', 'bright'];
export const PLACEHOLDERS = ['hero', 'friend', 'guide', 'trickster', 'helpersCall', 'everyoneCall', 'count'];
export const SFX = ['whoosh', 'rumble', 'thud', 'pop', 'boing', 'bubbles', 'sparkle', 'giggle', 'drumroll', 'fanfare'];
export const ACTIONS = ['gather', 'move', 'jump', 'celebrate', 'wiggle', 'spin', 'hide', 'show', 'chase', 'effect', 'sfx', 'object'];
export const SHOTS = ['wide', 'focus', 'object', 'mark'];

/** Effects every stage has (built-in or HTML). */
export const GENERIC_EFFECTS = ['burst', 'glow', 'shake', 'flash'];

/** Extra effects of the built-in stages. */
export const BUILTIN_STAGES = {
  'starry-valley': {
    effects: ['starFall', 'starGrab', 'starDrop', 'starRise'],
    objects: ['ground', 'hills', 'trees', 'mushrooms', 'moon', 'sky-stars', 'fireflies', 'star'],
  },
  'coral-reef': {
    effects: ['bottle', 'inkCloud', 'rockMove', 'chestOpen'],
    objects: ['ground', 'corals', 'seaweed', 'light-rays', 'bubbles', 'rock', 'chest', 'bottle'],
  },
  'moon-base': {
    effects: ['rocketShine', 'launch', 'warp', 'land', 'comet', 'flag', 'earthGlow'],
    objects: ['sky-stars', 'planet', 'domes', 'big-moon', 'moon-surface', 'craters', 'earth', 'flag', 'rocket'],
  },
};

export const MAX_LINE = 190;

/** Is this scene played for this cast? */
export function sceneApplies(scene, cast) {
  if (scene.when === 'solo' && cast.size !== 1) return false;
  if (scene.when === 'group' && cast.size < 2) return false;
  for (const role of scene.requires || []) {
    if (role === 'age') { if (!cleanAge(cast.age)) return false; continue; }
    if (role === 'helpers' ? !cast.helpers.length : !cast[role]) return false;
  }
  return true;
}

/** Validate story.json "roles" and "helpers". */
export function validateRoles(story) {
  const errors = [];
  const warnings = [];
  if (story?.roles !== undefined) {
    if (!Array.isArray(story.roles) || !story.roles.length) errors.push('الأدوار: "roles" يجب أن تكون قائمة فيها دور واحد على الأقل (أو احذفها لاستخدام الأدوار الافتراضية)');
    else {
      const seen = new Set();
      story.roles.forEach((r, i) => {
        const at = `الأدوار: الدور ${i + 1}`;
        if (!r || !ROLE_ID_RE.test(r.id || '')) { errors.push(`${at}: "id" يجب أن يكون كلمة إنجليزية بدون مسافات (مثل king أو dragon)`); return; }
        if (RESERVED_ROLE_IDS.includes(r.id)) errors.push(`${at}: الاسم "${r.id}" محجوز — اختر اسماً آخر`);
        if (seen.has(r.id)) errors.push(`${at}: "${r.id}" مكرر`);
        seen.add(r.id);
        if (!r.title?.ar || !r.title?.en) errors.push(`${at} (${r.id}): "title" يحتاج "ar" و "en"`);
        if (r.prefer !== undefined && !KINDS.includes(r.prefer)) errors.push(`${at} (${r.id}): "prefer" يجب أن يكون ground أو air أو still`);
        if (r.askAge !== undefined && typeof r.askAge !== 'boolean') errors.push(`${at} (${r.id}): "askAge" يجب أن يكون true أو false`);
        if (r.askAge && !r.pick) warnings.push(`${at} (${r.id}): "askAge" يعمل فقط مع "pick": true`);
        if (r.pick !== undefined && typeof r.pick !== 'boolean') errors.push(`${at} (${r.id}): "pick" يجب أن يكون true أو false`);
        if (r.minDrawings !== undefined && !(Number.isInteger(r.minDrawings) && r.minDrawings >= 1 && r.minDrawings <= 30)) errors.push(`${at} (${r.id}): "minDrawings" رقم من 1 إلى 30`);
        for (const lang of ['ar', 'en']) if (r.cast?.[lang] !== undefined && !r.cast[lang].includes('{name}')) warnings.push(`${at} (${r.id}): جملة التعريف (${lang}) لا تحتوي {name}`);
      });
      const first = storyRoles(story)[0];
      if (first && first.minDrawings > 1) warnings.push(`الأدوار: أول دور (${first.id}) يحتاج ${first.minDrawings} رسومات — مع رسمة واحدة لن يوجد أي دور رئيسي`);
    }
  }
  if (story?.helpers !== undefined) {
    const hp = story.helpers;
    if (hp.title && (!hp.title.ar || !hp.title.en)) errors.push('الأصدقاء: "helpers.title" يحتاج "ar" و "en"');
    for (const lang of ['ar', 'en']) if (hp.cast?.[lang] && !hp.cast[lang].includes('{names}')) warnings.push(`الأصدقاء: جملة التعريف (${lang}) لا تحتوي {names}`);
    if (hp.teams !== undefined && (!Array.isArray(hp.teams) || hp.teams.some((t) => !t?.ar || !t?.en))) errors.push('الأصدقاء: "helpers.teams" قائمة أسماء فرق، كل اسم { "ar": "…", "en": "…" }');
  }
  return { errors, warnings };
}

/** Fill {placeholders} for one language. */
export function fillText(text, vars) {
  return String(text).replace(/\{(\w+)\}/g, (all, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : all));
}

/**
 * Which story plays in a world:
 *   operator's choice in the panel → world.json "story" → a story whose "worlds" lists the world
 *   → by world type (underwater / space) → the first story.
 * @param {Array<{id:string, worlds?:string[]}>} stories summaries from index (loaded story.json)
 */
export function storyForWorld(stories, manifest, preferred = 'auto') {
  const ids = stories.map((s) => s.id);
  if (preferred && preferred !== 'auto' && ids.includes(preferred)) return preferred;
  if (manifest?.story && ids.includes(manifest.story)) return manifest.story;
  const linked = stories.find((s) => (s.worlds || []).includes(manifest?.id));
  if (linked) return linked.id;
  const builder = manifest?.environment?.builder;
  if (builder === 'underwater' && ids.includes('coral-treasure')) return 'coral-treasure';
  if (builder === 'space' && ids.includes('moon-trip')) return 'moon-trip';
  return ids.includes('lost-star') ? 'lost-star' : ids[0];
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isVec = (v, n = 3) => Array.isArray(v) && v.length === n && v.every(isNum);

/** Validate a stage.json. Returns { errors: string[], warnings: string[] }. */
export function validateStage(stage, { hasHtmlFile = null } = {}) {
  const errors = [];
  const warnings = [];
  if (!stage || typeof stage !== 'object') return { errors: ['stage.json مفقود أو ليس JSON صحيحاً'], warnings };
  if (stage.type === 'builtin') {
    if (!BUILTIN_STAGES[stage.builtin]) errors.push(`stage.json: builtin "${stage.builtin}" غير معروف — المتاح: ${Object.keys(BUILTIN_STAGES).join(', ')}`);
  } else if (stage.type === 'html') {
    if (!stage.file || !/\.html?$/i.test(stage.file)) errors.push('stage.json: "file" يجب أن يكون اسم ملف html داخل مجلد القصة (مثل "stage.html")');
    if (hasHtmlFile === false) errors.push(`stage.json: الملف ${stage.file} غير موجود في مجلد القصة`);
  } else {
    errors.push('stage.json: "type" يجب أن يكون "builtin" أو "html"');
  }
  if (stage.camera !== undefined) {
    if (!isVec(stage.camera.position) || !isVec(stage.camera.target)) errors.push('stage.json: camera يحتاج position و target بثلاث أرقام [x, y, z]');
  } else if (stage.type === 'html') {
    warnings.push('stage.json: لا توجد camera — ستُستخدم كاميرا صفحة html');
  }
  if (stage.groundY !== undefined && !isNum(stage.groundY)) errors.push('stage.json: groundY يجب أن يكون رقماً');
  if (stage.actorScale !== undefined && !(isNum(stage.actorScale) && stage.actorScale > 0)) errors.push('stage.json: actorScale يجب أن يكون رقماً أكبر من 0');
  const marks = stage.marks || {};
  for (const [name, m] of Object.entries(marks)) {
    if (!m || !isNum(m.x) || !isNum(m.z)) errors.push(`stage.json: المكان "${name}" يحتاج x و z أرقاماً`);
  }
  for (const need of ['front', 'village', 'offL', 'offR']) {
    if (!marks[need]) warnings.push(`stage.json: يُفضّل وجود المكان "${need}" (تستخدمه القصة تلقائياً)`);
  }
  for (const [key, o] of Object.entries(stage.objects || {})) {
    if (!o || typeof o !== 'object') { errors.push(`stage.json: objects["${key}"] يجب أن يكون {}`); continue; }
    if (o.position !== undefined && !isVec(o.position)) errors.push(`stage.json: objects["${key}"].position يجب أن يكون [x, y, z]`);
    if (o.rotation !== undefined && !isVec(o.rotation)) errors.push(`stage.json: objects["${key}"].rotation يجب أن يكون [x, y, z] بالدرجات`);
    if (o.scale !== undefined && !(isNum(o.scale) || isVec(o.scale))) errors.push(`stage.json: objects["${key}"].scale رقم أو [x, y, z]`);
    if (o.visible !== undefined && typeof o.visible !== 'boolean') errors.push(`stage.json: objects["${key}"].visible يجب أن يكون true أو false`);
  }
  return { errors, warnings };
}

/** Object names a story may use on this stage (labels + keys from stage.json + built-in names). */
export function knownObjectNames(stage) {
  const names = new Set();
  for (const [key, o] of Object.entries(stage?.objects || {})) { names.add(key); if (o?.label) names.add(o.label); }
  if (stage?.type === 'builtin') for (const n of BUILTIN_STAGES[stage.builtin]?.objects || []) names.add(n);
  return names;
}

/**
 * Validate a story.json against its stage.json.
 * @returns {{ errors: string[], warnings: string[] }}
 */
export function validateStory(story, stage, { worldIds = null } = {}) {
  const errors = [];
  const warnings = [];
  if (!story || typeof story !== 'object') return { errors: ['story.json مفقود أو ليس JSON صحيحاً'], warnings };
  if (!story.title?.ar || !story.title?.en) errors.push('story.json: "title" يحتاج "ar" و "en"');
  if (!Array.isArray(story.scenes) || !story.scenes.length) errors.push('story.json: "scenes" فارغة');
  if (story.worlds !== undefined && !Array.isArray(story.worlds)) errors.push('story.json: "worlds" يجب أن تكون قائمة ["world-id"]');
  if (worldIds) for (const w of story.worlds || []) if (!worldIds.includes(w)) warnings.push(`story.json: العالم "${w}" غير موجود في app/worlds`);

  const rv = validateRoles(story);
  errors.push(...rv.errors);
  warnings.push(...rv.warnings);
  const roleDefs = storyRoles(story);
  const roleIds = roleDefs.map((r) => r.id);
  const optionalRoles = new Set(roleDefs.filter((r) => r.minDrawings > 1).map((r) => r.id));
  const who = whoOf(story);
  const placeholders = placeholdersOf(story);
  const marks = new Set(Object.keys(stage?.marks || {}));
  const objects = knownObjectNames(stage);
  const effects = new Set([...GENERIC_EFFECTS, ...(stage?.type === 'builtin' ? BUILTIN_STAGES[stage.builtin]?.effects || [] : [])]);
  const strictObjects = stage?.type === 'builtin';

  (story.scenes || []).forEach((sc, i) => {
    const where = `المشهد ${i + 1}`;
    if (sc.cast) return;
    for (const r of sc.requires || []) if (![...roleIds, 'helpers', 'age'].includes(r)) errors.push(`${where}: requires "${r}" غير معروف (المتاح: ${[...roleIds, 'helpers', 'age'].join(', ')})`);
    if (sc.when && !['solo', 'group'].includes(sc.when)) errors.push(`${where}: when يجب أن يكون "solo" أو "group"`);
    if (sc.mood && !MOODS.includes(sc.mood)) errors.push(`${where}: mood "${sc.mood}" غير معروف (${MOODS.join(', ')})`);
    if (sc.camera) {
      if (!SHOTS.includes(sc.camera.shot)) errors.push(`${where}: camera.shot "${sc.camera.shot}" غير معروف (${SHOTS.join(', ')})`);
      if (sc.camera.shot === 'focus') for (const r of sc.camera.on || []) if (!roleIds.includes(r)) errors.push(`${where}: camera على دور غير موجود "${r}"`);
      if (sc.camera.shot === 'mark' && !marks.has(sc.camera.on)) errors.push(`${where}: camera على مكان غير موجود "${sc.camera.on}"`);
      if (sc.camera.shot === 'object' && strictObjects && !objects.has(sc.camera.on)) errors.push(`${where}: camera على شيء غير موجود "${sc.camera.on}"`);
    }
    if (!(sc.say || []).length) warnings.push(`${where}: لا يوجد نص (say)`);
    (sc.say || []).forEach((line, j) => {
      const at = `${where}، الجملة ${j + 1}`;
      for (const lang of ['ar', 'en']) {
        const txt = line?.[lang];
        if (!txt) { errors.push(`${at}: النص "${lang}" مفقود`); continue; }
        if (txt.length > MAX_LINE) errors.push(`${at} (${lang}): الجملة طويلة (${txt.length} حرفاً) — قسّمها إلى جملتين أقصر من ${MAX_LINE}`);
        for (const [, k] of txt.matchAll(/\{(\w+)\}/g)) {
          if (!placeholders.includes(k)) errors.push(`${at} (${lang}): {${k}} غير معروف — المتاح: ${placeholders.map((p) => `{${p}}`).join(' ')}`);
          else if (AGE_PLACEHOLDERS.includes(k) && !(sc.requires || []).includes('age')) errors.push(`${at}: يستخدم {${k}} — أضف "requires": ["age"] للمشهد (العمر اختياري وقد لا يُكتب)`);
          else if (optionalRoles.has(k) && !(sc.requires || []).includes(k)) errors.push(`${at}: يستخدم {${k}} — أضف "requires": ["${k}"] للمشهد (قد لا يوجد هذا الدور في المجموعات الصغيرة)`);
        }
      }
    });
    for (const [part, list] of [['start', sc.start], ['end', sc.end]]) {
      (list || []).forEach((a, j) => {
        const at = `${where}، ${part}[${j + 1}]`;
        if (!ACTIONS.includes(a?.do)) { errors.push(`${at}: الحركة "${a?.do}" غير معروفة (${ACTIONS.join(', ')})`); return; }
        const whoList = a.who === undefined ? [] : Array.isArray(a.who) ? a.who : [a.who];
        for (const w of whoList) if (!who.includes(w)) errors.push(`${at}: who "${w}" غير معروف (${who.join(', ')})`);
        if (a.target && a.do === 'chase' && !roleIds.includes(a.target)) errors.push(`${at}: target "${a.target}" ليس دوراً في هذه القصة`);
        if (['gather', 'move'].includes(a.do) && !marks.has(a.to)) errors.push(`${at}: المكان "${a.to}" غير موجود في stage.json → marks`);
        if (a.do === 'effect' && !effects.has(a.name)) errors.push(`${at}: المؤثر "${a.name}" غير متاح لهذه البيئة (${[...effects].join(', ')})`);
        if (a.do === 'sfx' && !SFX.includes(a.name)) errors.push(`${at}: الصوت "${a.name}" غير معروف (${SFX.join(', ')})`);
        if (a.do === 'object') {
          if (!a.name) errors.push(`${at}: object يحتاج "name"`);
          else if (!objects.has(a.name)) (strictObjects ? errors : warnings).push(`${at}: الشيء "${a.name}" غير مسجّل في stage.json → objects (أضف له label من محرر البيئة)`);
          if (a.to !== undefined && !isVec(a.to)) errors.push(`${at}: "to" يجب أن يكون [x, y, z]`);
          if (a.by !== undefined && !isVec(a.by)) errors.push(`${at}: "by" يجب أن يكون [x, y, z]`);
          if (a.rotate !== undefined && !isVec(a.rotate)) errors.push(`${at}: "rotate" يجب أن يكون [x, y, z] بالدرجات`);
          if (a.scale !== undefined && !(isNum(a.scale) || isVec(a.scale))) errors.push(`${at}: "scale" رقم أو [x, y, z]`);
        }
        if (a.do === 'effect' && a.at && !marks.has(a.at) && !objects.has(a.at) && !who.includes(a.at)) warnings.push(`${at}: "at": "${a.at}" ليس مكاناً أو شيئاً أو دوراً معروفاً`);
      });
    }
  });
  if (story.ageObjects !== undefined) {
    const ao = story.ageObjects;
    if (!ao || !Array.isArray(ao.prefixes) || !ao.prefixes.length || ao.prefixes.some((p) => typeof p !== 'string' || !p)) errors.push('story.json: "ageObjects.prefixes" قائمة بدايات أسماء الأشياء، مثل ["candle-", "flame-"]');
    if (!(Number.isInteger(ao?.max) && ao.max >= 1 && ao.max <= 50)) errors.push('story.json: "ageObjects.max" رقم من 1 إلى 50 (عدد الأشياء في البيئة)');
    if (!storyRoles(story).some((r) => r.askAge)) warnings.push('story.json: "ageObjects" بدون دور فيه "askAge": true — لن يُسأل عن العمر');
  }
  if (!(story.scenes || []).some((s) => s.cast)) warnings.push('لا يوجد مشهد { "cast": true } — لن تُقرأ أسماء الأطفال في البداية');
  return { errors, warnings };
}
