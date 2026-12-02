/**
 * Doodle World — character types (what kind of thing did the child draw?).
 *
 * Each world declares its own `characterTypes` in world.json, e.g. in the
 * Magical Garden: walks on the ground / hops / flies / grows in place. The
 * child picks one on the phone; the host uses it to decide WHERE the drawing
 * appears (ground, sky, sea bed, back row…) and HOW it moves.
 *
 * Pure module (no DOM, no three.js) so it is unit-testable in Node and can be
 * shared by the host and the phone upload page.
 *
 * Type schema (world.json → characterTypes[]):
 *   {
 *     "id": "flyer",                       // [a-z0-9-], ≤ 32 chars
 *     "icon": "🦋",
 *     "name": { "ar": "…", "en": "Flies" },
 *     "hint": { "ar": "…", "en": "Butterfly, bird, plane" },
 *     "movement": { "profile": "fly", "speed": 1.0, … },  // merged over world.movement
 *     "yRange": [2.6, 4.2],                // vertical band (world units); default = ground
 *     "zRange": [-5, -2],                  // optional depth band (e.g. back row for plants)
 *     "spawn": "points" | "random",        // points = world spawnPoints (front-friendly)
 *     "anchor": "feet" | "center",         // sprite pivot: feet on the ground or centred
 *     "scale": 0.8                         // size multiplier on top of characterScale
 *   }
 */

export const MOVEMENT_PROFILES = ['wander', 'hop', 'swim', 'float', 'fly', 'drift', 'sway'];
const AIR_PROFILES = new Set(['swim', 'float', 'fly', 'drift']);
const TYPE_ID_RE = /^[a-z0-9-]{1,32}$/;

/** Is this a syntactically valid type id (phone input is untrusted)? */
export function isValidTypeId(id) {
  return typeof id === 'string' && TYPE_ID_RE.test(id);
}

/** List the types a world offers (falls back to one generic type from world.movement). */
export function listCharacterTypes(manifest) {
  const types = Array.isArray(manifest?.characterTypes) ? manifest.characterTypes.filter((t) => isValidTypeId(t?.id)) : [];
  if (types.length) return types;
  return [{
    id: 'default',
    icon: '✨',
    name: { ar: 'شخصية', en: 'Character' },
    hint: { ar: '', en: '' },
    movement: {},
  }];
}

/**
 * Resolve a (possibly unknown) type id against a world into a complete,
 * ready-to-use placement + movement description. Never throws.
 */
export function resolveCharacterType(manifest, typeId) {
  const types = listCharacterTypes(manifest);
  const type = types.find((t) => t.id === typeId)
    || types.find((t) => t.id === manifest?.defaultCharacterType)
    || types[0];

  const bounds = manifest?.boundaries || { min: [-8, 0, -6], max: [8, 2.5, 6] };
  const movement = { ...(manifest?.movement || {}), ...(type.movement || {}) };
  if (!MOVEMENT_PROFILES.includes(movement.profile)) movement.profile = 'wander';
  const air = AIR_PROFILES.has(movement.profile);

  // Vertical band: explicit, else ground for walkers, else the world's volume.
  let yRange = Array.isArray(type.yRange) && type.yRange.length === 2 ? [...type.yRange] : null;
  if (!yRange) yRange = air ? [bounds.min[1], bounds.max[1]] : [bounds.min[1], bounds.min[1]];
  if (yRange[0] > yRange[1]) yRange.reverse();

  let zRange = Array.isArray(type.zRange) && type.zRange.length === 2 ? [...type.zRange] : [bounds.min[2], bounds.max[2]];
  if (zRange[0] > zRange[1]) zRange.reverse();

  const scale = Number.isFinite(type.scale) && type.scale > 0 ? Math.min(3, type.scale) : 1;
  const anchor = type.anchor || (air ? 'center' : 'feet');
  const spawn = type.spawn || (air || movement.profile === 'sway' ? 'random' : 'points');

  return {
    id: type.id,
    icon: type.icon || '✨',
    name: type.name || { en: type.id, ar: type.id },
    movement,
    bounds,
    yRange,
    zRange,
    scale,
    anchor,
    spawn,
    air,
  };
}

/**
 * Pick a spawn position for a resolved type.
 * @param {object} manifest world manifest
 * @param {object} type output of resolveCharacterType
 * @param {number} order running spawn counter (round-robin over spawnPoints)
 * @param {() => number} rand injectable RNG (tests)
 * @returns {[number, number, number]}
 */
export function pickSpawn(manifest, type, order = 0, rand = Math.random) {
  const { bounds, yRange, zRange } = type;
  const lerp = (a, b, k) => a + (b - a) * k;
  const y = lerp(yRange[0], yRange[1], rand());
  if (type.spawn === 'points' && manifest?.spawnPoints?.length) {
    const p = manifest.spawnPoints[order % manifest.spawnPoints.length];
    return [p[0], type.air ? y : yRange[0], p[2]];
  }
  const margin = 0.8;
  const x = lerp(bounds.min[0] + margin, bounds.max[0] - margin, rand());
  const z = lerp(Math.max(zRange[0], bounds.min[2]) , Math.min(zRange[1], bounds.max[2]), rand());
  return [x, y, z];
}
