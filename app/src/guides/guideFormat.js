/**
 * Doodle World — world guides: pure helpers (no DOM, runs in Node tests too).
 *
 *   worlds/categories.json      categories (+ occasions) and skill labels
 *   worlds/<id>/guide.json      categories, ages, teacher guide, coloring pages
 *   stories/<id>/guide.json     story summary, ages, values, roles to draw
 *
 * Docs: docs/WORLD_GUIDES_AND_PRINTABLES.md
 */

const isBi = (v) => v && typeof v === 'object' && typeof v.ar === 'string' && typeof v.en === 'string' && v.ar.trim() && v.en.trim();
const isAge = (n) => Number.isInteger(n) && n >= 1 && n <= 18;

/** Validate a world guide. Returns { errors: string[], warnings: string[] }. */
export function validateGuide(guide, { categories = null, artIds = null, typeIds = null } = {}) {
  const errors = [];
  const warnings = [];
  if (!guide || typeof guide !== 'object') return { errors: ['guide.json is missing or not an object'], warnings };

  const catList = categories?.categories || null;
  const catIds = catList ? catList.map((c) => c.id) : null;
  if (!Array.isArray(guide.categories) || guide.categories.length === 0) errors.push('categories: at least one category id is required');
  else if (catIds) for (const c of guide.categories) if (!catIds.includes(c)) errors.push(`categories: unknown id "${c}" (see worlds/categories.json)`);

  if (guide.occasions !== undefined) {
    if (!Array.isArray(guide.occasions)) errors.push('occasions must be a list of occasion ids');
    else if (catList) {
      const known = catList.flatMap((c) => (c.occasions || []).map((o) => o.id));
      for (const o of guide.occasions) if (!known.includes(o)) errors.push(`occasions: unknown id "${o}" (see worlds/categories.json)`);
    }
  }

  if (!guide.ages || !isAge(guide.ages.min) || !isAge(guide.ages.max) || guide.ages.min > guide.ages.max) {
    errors.push('ages: { "min": n, "max": n } with whole numbers 1–18 and min ≤ max');
  }
  if (!isBi(guide.about)) errors.push('about: { "ar": "…", "en": "…" } is required');
  if (guide.freeDraw !== undefined && !isBi(guide.freeDraw)) errors.push('freeDraw must be { "ar", "en" }');

  for (const key of ['goals', 'before', 'during', 'after', 'questions', 'tips']) {
    if (guide[key] === undefined) { warnings.push(`${key}: empty — the teacher guide will skip this part`); continue; }
    if (!Array.isArray(guide[key])) { errors.push(`${key} must be a list`); continue; }
    guide[key].forEach((v, i) => { if (!isBi(v)) errors.push(`${key}[${i}] must be { "ar", "en" }`); });
  }

  const skills = categories?.skills ? Object.keys(categories.skills) : null;
  if (guide.activities !== undefined) {
    if (!Array.isArray(guide.activities)) errors.push('activities must be a list');
    else guide.activities.forEach((a, i) => {
      if (!isBi(a?.title) || !isBi(a?.steps)) errors.push(`activities[${i}] needs title and steps as { "ar", "en" }`);
      if (skills && a?.skill && !skills.includes(a.skill)) errors.push(`activities[${i}].skill "${a.skill}" unknown — use one of: ${skills.join(', ')}`);
    });
  }

  if (guide.suggestedCharacters !== undefined) {
    if (!Array.isArray(guide.suggestedCharacters)) errors.push('suggestedCharacters must be a list');
    else guide.suggestedCharacters.forEach((c, i) => {
      if (!isBi(c?.name)) errors.push(`suggestedCharacters[${i}].name must be { "ar", "en" }`);
      if (artIds && !artIds.includes(c?.art)) errors.push(`suggestedCharacters[${i}].art "${c?.art}" is not in src/guides/art.js`);
      if (typeIds && c?.type && !typeIds.includes(c.type)) errors.push(`suggestedCharacters[${i}].type "${c.type}" is not a characterTypes id in world.json (${typeIds.join(', ')})`);
    });
  }
  return { errors, warnings };
}

/** Validate a story guide. */
export function validateStoryGuide(g) {
  const errors = [];
  if (!g || typeof g !== 'object') return { errors: ['story guide.json is missing or not an object'], warnings: [] };
  if (!g.ages || !isAge(g.ages.min) || !isAge(g.ages.max) || g.ages.min > g.ages.max) errors.push('ages: { "min", "max" } required');
  if (!isBi(g.summary)) errors.push('summary: { "ar", "en" } required');
  if (g.drawRoles !== undefined) {
    if (!Array.isArray(g.drawRoles)) errors.push('drawRoles must be a list');
    else g.drawRoles.forEach((r, i) => { if (!r?.id || !isBi(r?.title) || !isBi(r?.prompt)) errors.push(`drawRoles[${i}] needs id, title, prompt`); });
  }
  return { errors, warnings: [] };
}

/**
 * Does a world (via its guide) pass the dashboard filter?
 * filter: { category: 'all' | id, occasion: null | id, age: null | number }
 * A world with no guide only shows under 'all' (and with no age filter).
 */
export function matchesFilter(guide, filter = {}) {
  const { category = 'all', occasion = null, age = null } = filter;
  if (category !== 'all') {
    if (!guide?.categories?.includes(category)) return false;
    if (occasion && !(guide.occasions || []).includes(occasion)) return false;
  }
  if (age != null) {
    if (!guide?.ages) return false;
    if (age < guide.ages.min || age > guide.ages.max) return false;
  }
  return true;
}

/** { [categoryId]: count, [occasionId]: count } for the worlds on screen. */
export function countByCategory(guides) {
  const counts = {};
  for (const g of guides) {
    if (!g) continue;
    for (const c of g.categories || []) counts[c] = (counts[c] || 0) + 1;
    for (const o of g.occasions || []) counts[`occasion:${o}`] = (counts[`occasion:${o}`] || 0) + 1;
  }
  return counts;
}

/** Word-wrap for printable SVG text (approximate width per character). */
export function wrapText(text, maxChars) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (next.length > maxChars && line) { lines.push(line); line = w; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

export function escapeXml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}
