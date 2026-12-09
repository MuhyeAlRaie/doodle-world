/**
 * Doodle World — loads world categories, world guides and story guides (browser).
 * Missing files never break the app: a world without guide.json simply has no
 * category, ages or printables.
 */

import { loadStoryIndex, storyBaseUrl } from '../story/storyLoader.js';
import { storyForWorld } from '../story/storyFormat.js';

const WORLDS = new URL('../../worlds/', import.meta.url);
let categoriesPromise = null;
const guideCache = new Map();
const storyGuideCache = new Map();

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url} (HTTP ${res.status})`);
  return res.json();
}

export function loadCategories() {
  if (!categoriesPromise) {
    categoriesPromise = getJson(new URL('categories.json', WORLDS))
      .catch((err) => { console.warn('[guides] categories.json', err); categoriesPromise = null; return { categories: [], skills: {} }; });
  }
  return categoriesPromise;
}

/** worlds/<id>/guide.json, or null. */
export function loadWorldGuide(worldId) {
  if (!guideCache.has(worldId)) {
    guideCache.set(worldId, getJson(new URL(`${worldId}/guide.json`, WORLDS)).catch(() => null));
  }
  return guideCache.get(worldId);
}

/** Which story plays in this world + its title and guide (stories/<id>/guide.json). */
export async function loadStoryForWorld(manifest, preferred = 'auto') {
  try {
    const index = await loadStoryIndex();
    if (!index.length) return null;
    const id = storyForWorld(index, manifest, preferred);
    const entry = index.find((s) => s.id === id);
    if (!entry) return null;
    if (!storyGuideCache.has(id)) {
      storyGuideCache.set(id, getJson(new URL('guide.json', storyBaseUrl(id))).catch(() => null));
    }
    return { id, title: entry.title, guide: await storyGuideCache.get(id) };
  } catch (err) {
    console.warn('[guides] story', err);
    return null;
  }
}

export function categoryById(categories, id) {
  return (categories?.categories || []).find((c) => c.id === id) || null;
}

export function occasionById(categories, id) {
  for (const c of categories?.categories || []) {
    const o = (c.occasions || []).find((x) => x.id === id);
    if (o) return o;
  }
  return null;
}
