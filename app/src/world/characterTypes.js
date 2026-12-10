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
 *     "scale": 0.8,                        // size multiplier on top of characterScale
 *
 *     // v2.2 — placed worlds (shop shelves, wagons, swings, stands…)
 *     "slots": [[x,y,z], …] or [{ "pos":[x,y,z] } | { "anchor":"wagon-1", "offset":[x,y,z] }, …],
 *                                           // each drawing takes the next free slot; "anchor" = name of an
 *                                           // object in scene.html → the drawing rides with it
 *     "slotScale": 0.5,                     // size multiplier for drawings in slots (or per slot "scale")
 *     "path": "aisle" | [[x,z], …],         // profile "path": walk this loop (manifest.paths[name])
 *     "pois": "stalls" | [{ "x":0,"z":5,"do":"dip" }],  // profile "visit": places to visit (manifest.pois[name])
 *     "team": "a" | "b"                     // profile "player"/"keeper": football team (manifest.game)
 *   }
 *
 * v2.2 movement profiles (on top of wander/hop/swim/fly/drift/float/sway):
 *   seat   — sits in a slot (shelf, wagon, swing, stand); idle: "bob" | "wiggle" | "cheer" | "graze" | "none"
 *   cheer  — seat + jumps and cheers (fans in the stands)
 *   path   — walks a loop (shoppers in the aisles, tractor on the farm road, musaharati)
 *   visit  — walks from place to place and does something there (drinks, knocks, digs, looks)
 *   dance  — dances on the spot (side steps, hops, turns) — e.g. dabke line
 *   run    — runs fast with a forward lean and short rests
 *   herd   — follows the oldest drawing of the same type (zebras, sheep, ducklings)
 *   player — plays the world's ball game by itself (manifest.game) · keeper — guards a goal
 */

export const MOVEMENT_PROFILES = ['wander', 'hop', 'swim', 'float', 'fly', 'drift', 'sway',
  'seat', 'cheer', 'path', 'visit', 'dance', 'run', 'herd', 'player', 'keeper'];
/** Profiles that keep the drawing in one place (story kind "still"). */
export const STILL_PROFILES = new Set(['sway', 'seat', 'cheer']);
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
  const slots = normalizeSlots(type.slots, type.slotScale);
  if ((movement.profile === 'seat' || movement.profile === 'cheer') && !slots.length) movement.profile = 'sway';
  let spawn = type.spawn || (air || movement.profile === 'sway' ? 'random' : 'points');
  if (slots.length) spawn = 'slot';
  const pathPts = resolvePoints(type.path, manifest?.paths);
  if (movement.profile === 'path' && pathPts.length < 2) movement.profile = 'wander';
  const pois = resolvePois(type.pois, manifest?.pois);
  if (movement.profile === 'visit' && !pois.length) movement.profile = 'wander';
  const team = type.team === 'a' || type.team === 'b' ? type.team : null;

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
    slots,
    slotKey: typeof type.slotGroup === 'string' ? type.slotGroup : type.id,
    path: pathPts,
    pois,
    team,
  };
}

/** Slots → [{ pos:[x,y,z]|null, anchor:string|null, offset:[x,y,z], scale:number }]. Never throws. */
export function normalizeSlots(list, slotScale = 1) {
  if (!Array.isArray(list)) return [];
  const base = Number.isFinite(slotScale) && slotScale > 0 ? slotScale : 1;
  const vec = (v) => (Array.isArray(v) && v.length === 3 && v.every(Number.isFinite) ? [...v] : null);
  const out = [];
  for (const s of list.slice(0, 64)) {
    if (Array.isArray(s)) {
      const pos = vec(s);
      if (pos) out.push({ pos, anchor: null, offset: [0, 0, 0], scale: base, roam: 0 });
      continue;
    }
    if (!s || typeof s !== 'object') continue;
    const anchor = typeof s.anchor === 'string' && s.anchor ? s.anchor.slice(0, 64) : null;
    const pos = vec(s.pos);
    if (!anchor && !pos) continue;
    out.push({
      pos,
      anchor,
      offset: vec(s.offset) || [0, 0, 0],
      scale: base * (Number.isFinite(s.scale) && s.scale > 0 ? s.scale : 1),
      roam: Number.isFinite(s.roam) ? Math.max(0, Math.min(3, s.roam)) : 0,
    });
  }
  return out;
}

/** A path: inline [[x,z],…] / [[x,y,z],…] or a name in manifest.paths. */
export function resolvePoints(spec, named = null) {
  const raw = typeof spec === 'string' ? named?.[spec] : spec;
  if (!Array.isArray(raw)) return [];
  return raw.filter((p) => Array.isArray(p) && (p.length === 2 || p.length === 3) && p.every(Number.isFinite))
    .map((p) => (p.length === 2 ? { x: p[0], z: p[1] } : { x: p[0], z: p[2] }));
}

/** Places to visit: inline list or a name in manifest.pois. */
export function resolvePois(spec, named = null) {
  const raw = typeof spec === 'string' ? named?.[spec] : spec;
  if (!Array.isArray(raw)) return [];
  const ACTIONS = new Set(['dip', 'hop', 'spin', 'look', 'dig', 'knock', 'wave', 'none']);
  return raw.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.z)).map((p) => ({
    x: p.x,
    z: p.z,
    do: ACTIONS.has(p.do) ? p.do : 'look',
    wait: Array.isArray(p.wait) && p.wait.length === 2 ? p.wait : [1.5, 3],
  }));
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
  if (type.spawn === 'slot' && type.slots?.length) {
    const sl = type.slots[order % type.slots.length];
    if (sl.pos) return [sl.pos[0], sl.pos[1], sl.pos[2]];
  }
  if (type.path?.length && type.movement?.profile === 'path') {
    const p = type.path[Math.floor(rand() * type.path.length)];
    return [p.x, yRange[0], p.z];
  }
  if (type.spawn === 'points' && manifest?.spawnPoints?.length) {
    const p = manifest.spawnPoints[order % manifest.spawnPoints.length];
    return [p[0], type.air ? y : yRange[0], p[2]];
  }
  const margin = 0.8;
  const x = lerp(bounds.min[0] + margin, bounds.max[0] - margin, rand());
  const z = lerp(Math.max(zRange[0], bounds.min[2]) , Math.min(zRange[1], bounds.max[2]), rand());
  return [x, y, z];
}
