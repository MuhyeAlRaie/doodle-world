/**
 * Doodle World — "recipe" procedural builder (v1.2).
 *
 * Build a NEW world without writing code: everything is described in
 *   worlds/<id>/world.json → environment: { type: "procedural", builder: "recipe", recipe: {...} }
 *
 * recipe = {
 *   seed: 7,                                  same seed → same layout every time
 *   ground: { color, radius, pathColor?, pathOpacity? },
 *   scatter: [                                 any number of groups
 *     { kind, count, ring: [rMin, rMax], y: [min, max], scale: [min, max],
 *       colors: ["#hex", ...], animate: "drift"|"bob"|"spin"|"twinkle"|"rise"|"sway"|"none", speed: 1 }
 *   ]
 * }
 *
 * kinds (see KINDS below): tree, pine, rock, flower, mushroom, crystal, lollipop, house,
 *   ball, cloud, star, bubble, orb
 * ring = distance from the world centre. Characters play in roughly r < 8,
 * so decoration that should frame the world uses ring [9, 15].
 *
 * Pure helpers (normalizeRecipe, KIND_NAMES) are unit-tested in tests/recipe.test.mjs.
 */

export const ANIMATIONS = ['none', 'drift', 'bob', 'spin', 'twinkle', 'rise', 'sway'];

/** Default placement per kind: [ring, y, scale, animate]. */
const KIND_DEFAULTS = {
  tree:     { ring: [9, 14], y: [0, 0], scale: [0.9, 1.4], animate: 'sway', colors: ['#58b368', '#6fc27b', '#4aa15c'] },
  pine:     { ring: [9, 14], y: [0, 0], scale: [0.9, 1.5], animate: 'none', colors: ['#2f7d4f', '#3d8f5c'] },
  rock:     { ring: [3, 13], y: [0, 0], scale: [0.4, 1.1], animate: 'none', colors: ['#9aa0a6', '#7d8288'] },
  flower:   { ring: [1.5, 9], y: [0, 0], scale: [0.8, 1.2], animate: 'sway', colors: ['#ff6b6b', '#ffc93c', '#5b5fe9', '#ff9ecb'] },
  mushroom: { ring: [3, 11], y: [0, 0], scale: [0.7, 1.4], animate: 'none', colors: ['#e34f4f', '#ff9a3c'] },
  crystal:  { ring: [6, 13], y: [0, 0], scale: [0.6, 1.5], animate: 'twinkle', colors: ['#8ad6ff', '#c3a6ff', '#54d8c9'] },
  lollipop: { ring: [8, 14], y: [0, 0], scale: [0.9, 1.6], animate: 'spin', colors: ['#ff6fb5', '#ffd166', '#7bdff2', '#b388ff'] },
  house:    { ring: [10, 15], y: [0, 0], scale: [0.9, 1.4], animate: 'none', colors: ['#ffb4a2', '#ffd6a5', '#bde0fe'] },
  ball:     { ring: [3, 12], y: [0, 0], scale: [0.4, 0.9], animate: 'bob', colors: ['#ff6b6b', '#ffc93c', '#2ec4b6'] },
  cloud:    { ring: [6, 14], y: [6.5, 9], scale: [0.8, 1.3], animate: 'drift', colors: ['#ffffff'] },
  star:     { ring: [10, 22], y: [5, 14], scale: [0.6, 1.4], animate: 'twinkle', colors: ['#fff6c8', '#ffffff'] },
  bubble:   { ring: [1, 12], y: [0, 7], scale: [0.4, 1.0], animate: 'rise', colors: ['#cfefff'] },
  orb:      { ring: [2, 12], y: [1.5, 5], scale: [0.5, 1.0], animate: 'bob', colors: ['#fff3a3', '#a0ffe6', '#ffb3f0'] },
};
export const KIND_NAMES = Object.keys(KIND_DEFAULTS);
const SKY_KINDS = new Set(['cloud', 'star']);

const clampRange = (r, dflt) => (Array.isArray(r) && r.length === 2 && r.every(Number.isFinite) ? [Math.min(r[0], r[1]), Math.max(r[0], r[1])] : dflt);

/** Validate + fill defaults. Throws with a readable list of problems. */
export function normalizeRecipe(recipe) {
  const problems = [];
  if (!recipe || typeof recipe !== 'object') throw new Error('environment.recipe is missing');
  const ground = {
    color: recipe.ground?.color || '#7ec850',
    radius: Number.isFinite(recipe.ground?.radius) ? recipe.ground.radius : 16,
    pathColor: recipe.ground?.pathColor || null,
    pathOpacity: Number.isFinite(recipe.ground?.pathOpacity) ? recipe.ground.pathOpacity : 0.3,
  };
  const scatter = [];
  for (const [i, g] of (Array.isArray(recipe.scatter) ? recipe.scatter : []).entries()) {
    const d = KIND_DEFAULTS[g?.kind];
    if (!d) { problems.push(`scatter[${i}].kind "${g?.kind}" — use one of: ${KIND_NAMES.join(', ')}`); continue; }
    const animate = g.animate ?? d.animate;
    if (!ANIMATIONS.includes(animate)) problems.push(`scatter[${i}].animate "${animate}" — use one of: ${ANIMATIONS.join(', ')}`);
    const count = Math.round(Number(g.count ?? 6));
    if (!(count >= 0 && count <= 300)) problems.push(`scatter[${i}].count must be 0–300`);
    scatter.push({
      kind: g.kind,
      count: Math.max(0, Math.min(300, count || 0)),
      ring: clampRange(g.ring, d.ring),
      y: clampRange(g.y, d.y),
      scale: clampRange(g.scale, d.scale),
      colors: Array.isArray(g.colors) && g.colors.length ? g.colors : d.colors,
      animate,
      speed: Number.isFinite(g.speed) ? g.speed : 1,
    });
  }
  if (problems.length) throw new Error(`Invalid recipe: ${problems.join(' · ')}`);
  return { seed: Number.isFinite(recipe.seed) ? recipe.seed : 1, ground, scatter };
}

/** Small deterministic RNG (mulberry32). */
export function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ meshes */

function makeKinds(THREE, mat) {
  const mesh = (geo, color, opts) => {
    const m = new THREE.Mesh(geo, mat(color, opts));
    m.castShadow = true;
    return m;
  };
  return {
    tree(color) {
      const g = new THREE.Group();
      const trunk = mesh(new THREE.CylinderGeometry(0.18, 0.26, 1.6, 7), '#8a5a3b'); trunk.position.y = 0.8; g.add(trunk);
      for (const [x, y, z, r] of [[0, 1.9, 0, 0.85], [0.5, 1.55, 0.2, 0.6], [-0.45, 1.6, -0.15, 0.65]]) {
        const b = mesh(new THREE.SphereGeometry(r, 10, 8), color); b.position.set(x, y, z); g.add(b);
      }
      return g;
    },
    pine(color) {
      const g = new THREE.Group();
      const trunk = mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.6, 6), '#6b4630'); trunk.position.y = 0.3; g.add(trunk);
      [[1.1, 1.2, 0.9], [0.85, 1.0, 1.6], [0.6, 0.8, 2.2]].forEach(([r, h, y]) => { const c = mesh(new THREE.ConeGeometry(r, h, 8), color); c.position.y = y; g.add(c); });
      return g;
    },
    rock(color) {
      const r = mesh(new THREE.DodecahedronGeometry(0.5, 0), color); r.position.y = 0.25; r.scale.y = 0.6;
      const g = new THREE.Group(); g.add(r); return g;
    },
    flower(color) {
      const g = new THREE.Group();
      const stem = mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.34, 5), '#3f9d4e'); stem.position.y = 0.17; g.add(stem);
      const head = mesh(new THREE.SphereGeometry(0.09, 8, 6), color); head.position.y = 0.38; head.scale.y = 0.6; g.add(head);
      return g;
    },
    mushroom(color) {
      const g = new THREE.Group();
      const stem = mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.3, 8), '#fff2dd'); stem.position.y = 0.15; g.add(stem);
      const cap = mesh(new THREE.SphereGeometry(0.2, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), color); cap.position.y = 0.3; g.add(cap);
      return g;
    },
    crystal(color) {
      const g = new THREE.Group();
      const c = mesh(new THREE.OctahedronGeometry(0.4, 0), color, { emissive: true, opacity: 0.9 }); c.position.y = 0.5; c.scale.y = 1.8; g.add(c);
      return g;
    },
    lollipop(color) {
      const g = new THREE.Group();
      const stick = mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 6), '#fffaf0'); stick.position.y = 0.9; g.add(stick);
      const candy = mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.16, 24), color); candy.rotation.x = Math.PI / 2; candy.position.y = 2.1; g.add(candy);
      const swirl = mesh(new THREE.TorusGeometry(0.34, 0.06, 6, 24), '#ffffff'); swirl.position.set(0, 2.1, 0.09); g.add(swirl);
      return g;
    },
    house(color) {
      const g = new THREE.Group();
      const body = mesh(new THREE.BoxGeometry(1.4, 1.1, 1.2), color); body.position.y = 0.55; g.add(body);
      const roof = mesh(new THREE.ConeGeometry(1.15, 0.8, 4), '#e76f51'); roof.position.y = 1.5; roof.rotation.y = Math.PI / 4; g.add(roof);
      const door = mesh(new THREE.BoxGeometry(0.3, 0.5, 0.05), '#6b4630'); door.position.set(0, 0.25, 0.61); g.add(door);
      return g;
    },
    ball(color) { const b = mesh(new THREE.SphereGeometry(0.35, 14, 10), color); b.position.y = 0.35; const g = new THREE.Group(); g.add(b); return g; },
    cloud(color) {
      const g = new THREE.Group();
      for (let j = 0; j < 3; j++) { const s = mesh(new THREE.SphereGeometry(0.7 + j * 0.12, 8, 6), color, { opacity: 0.92, emissive: true }); s.position.set(j * 0.9 - 0.9, (j % 2) * 0.15, 0); s.castShadow = false; g.add(s); }
      return g;
    },
    star(color) { const s = mesh(new THREE.OctahedronGeometry(0.12, 0), color, { emissive: true }); s.castShadow = false; const g = new THREE.Group(); g.add(s); return g; },
    bubble(color) { const s = mesh(new THREE.SphereGeometry(0.18, 12, 10), color, { opacity: 0.45 }); s.castShadow = false; const g = new THREE.Group(); g.add(s); return g; },
    orb(color) { const s = mesh(new THREE.SphereGeometry(0.15, 12, 10), color, { emissive: true, opacity: 0.95 }); s.castShadow = false; const g = new THREE.Group(); g.add(s); return g; },
  };
}

/* ------------------------------------------------------------------ builder */

export async function buildRecipe(group, manifest, { THREE }) {
  const recipe = normalizeRecipe(manifest.environment?.recipe);
  const random = rng(recipe.seed);
  const between = ([a, b]) => a + random() * (b - a);
  const disposables = [];
  const materials = new Map();

  const mat = (color, { emissive = false, opacity = 1 } = {}) => {
    const key = `${color}|${emissive}|${opacity}`;
    if (!materials.has(key)) {
      const m = new THREE.MeshLambertMaterial({ color, transparent: opacity < 1, opacity });
      if (emissive) { m.emissive = new THREE.Color(color); m.emissiveIntensity = 0.6; }
      materials.set(key, m);
      disposables.push(m);
    }
    return materials.get(key);
  };
  const kinds = makeKinds(THREE, mat);

  // Ground (+ optional soft path).
  const ground = new THREE.Mesh(new THREE.CircleGeometry(recipe.ground.radius, 48), mat(recipe.ground.color));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);
  disposables.push(ground.geometry);
  if (recipe.ground.pathColor) {
    const path = new THREE.Mesh(new THREE.CircleGeometry(recipe.ground.radius - 0.1, 48), mat(recipe.ground.pathColor, { opacity: recipe.ground.pathOpacity }));
    path.rotation.x = -Math.PI / 2;
    path.position.y = 0.01;
    path.scale.set(0.35, 1, 1);
    group.add(path);
    disposables.push(path.geometry);
  }

  // Scatter groups.
  const animated = [];
  for (const g of recipe.scatter) {
    for (let i = 0; i < g.count; i++) {
      const color = g.colors[i % g.colors.length];
      const obj = kinds[g.kind](color);
      const ang = random() * Math.PI * 2;
      const r = between(g.ring);
      const s = between(g.scale);
      // Sky items (clouds, stars) always sit behind the play area, never in front of the camera.
      const z = Math.sin(ang) * r;
      obj.position.set(Math.cos(ang) * r, between(g.y), SKY_KINDS.has(g.kind) ? -Math.abs(z) - 2 : z);
      obj.scale.setScalar(s);
      obj.rotation.y = random() * Math.PI * 2;
      group.add(obj);
      obj.traverse((o) => { if (o.geometry) disposables.push(o.geometry); });
      if (g.animate !== 'none') {
        animated.push({ obj, anim: g.animate, speed: g.speed, phase: random() * Math.PI * 2, baseY: obj.position.y, baseS: s, yRange: g.y, x0: obj.position.x });
      }
    }
  }

  const update = (t) => {
    for (const a of animated) {
      const k = t * a.speed;
      switch (a.anim) {
        case 'drift': a.obj.position.x = -14 + ((a.x0 + 14 + k * 0.3) % 28 + 28) % 28; break;
        case 'bob': a.obj.position.y = a.baseY + Math.sin(k * 1.6 + a.phase) * 0.25; break;
        case 'spin': a.obj.rotation.y = k * 0.8 + a.phase; break;
        case 'twinkle': a.obj.scale.setScalar(a.baseS * (0.8 + 0.25 * Math.sin(k * 3 + a.phase))); break;
        case 'sway': a.obj.rotation.z = Math.sin(k * 1.2 + a.phase) * 0.06; break;
        case 'rise': {
          const span = Math.max(1, a.yRange[1] - a.yRange[0] + 1);
          a.obj.position.y = a.yRange[0] + ((a.baseY - a.yRange[0] + k * 0.6) % span);
          a.obj.position.x = a.x0 + Math.sin(k + a.phase) * 0.2;
          break;
        }
        default: break;
      }
    }
  };

  return { update, disposables: [...new Set(disposables)] };
}
