/**
 * Doodle World — Story Mode: loads stories from app/stories/ (browser).
 *
 *   stories/index.json            { "stories": ["lost-star", …] }
 *   stories/common.json           shared lines (cast reveal, The End…)
 *   stories/<id>/story.json       the script
 *   stories/<id>/stage.json       the environment
 */

const BASE = new URL('../../stories/', import.meta.url);
let indexPromise = null;
let commonPromise = null;
const storyCache = new Map();

async function getJson(url, what) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${what}: ${url} (HTTP ${res.status})`);
  try { return await res.json(); } catch (err) { throw new Error(`${what}: ${url} is not valid JSON — ${err.message}`); }
}

export function storyBaseUrl(id) { return new URL(`${id}/`, BASE).href; }

/** All stories (id, title, worlds) in index order. Broken stories are skipped with a warning. */
export function loadStoryIndex() {
  if (!indexPromise) {
    indexPromise = (async () => {
      const idx = await getJson(new URL('index.json', BASE), 'stories index');
      const ids = Array.isArray(idx.stories) ? idx.stories : [];
      const out = [];
      for (const id of ids) {
        try {
          const story = await loadStoryJson(id);
          const picks = (Array.isArray(story.roles) ? story.roles : []).filter((r) => r?.pick === true && r.id).map((r) => ({ id: r.id, title: r.title || { ar: r.id, en: r.id }, askAge: r.askAge === true }));
          out.push({ id, title: story.title, worlds: story.worlds || [], picks });
        } catch (err) {
          console.warn('[story] skipped', id, err);
        }
      }
      return out;
    })().catch((err) => { indexPromise = null; throw err; });
  }
  return indexPromise;
}

function loadStoryJson(id) {
  if (!storyCache.has(id)) storyCache.set(id, getJson(new URL(`${id}/story.json`, BASE), `story ${id}`).catch((e) => { storyCache.delete(id); throw e; }));
  return storyCache.get(id);
}

export function loadCommon() {
  if (!commonPromise) commonPromise = getJson(new URL('common.json', BASE), 'stories/common.json').catch((e) => { commonPromise = null; throw e; });
  return commonPromise;
}

/** Everything needed to play one story. `fresh` skips the cache (stage editor). */
export async function loadStory(id, { fresh = false } = {}) {
  if (fresh) storyCache.delete(id);
  const [story, stage, common] = await Promise.all([
    loadStoryJson(id),
    getJson(new URL(`${id}/stage.json`, BASE), `stage ${id}`),
    loadCommon(),
  ]);
  return { id, story: { id, ...story }, stage, common, baseUrl: storyBaseUrl(id) };
}
