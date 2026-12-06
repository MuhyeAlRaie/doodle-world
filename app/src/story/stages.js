/**
 * Doodle World — Story Mode: the story stages (special environments).
 *
 * Every story plays in its own little 3D set, built in code (no files to
 * download → works offline). A stage gives the director:
 *   scene              its own THREE.Scene (the world is not touched)
 *   marks              named places actors walk / fly to
 *   wide               the wide camera shot { pos, target }
 *   setMood(name)      day / dusk / night / dark / bright (smooth)
 *   setAct(n)          moon story: 1 = launch planet, 2 = the Moon
 *   effects[name](ctx) story effects (falling star, ink cloud, rocket launch…)
 *   update(t, dt)      per-frame animation
 *   dispose()
 */

import * as THREE from 'three';

// ───────────────────────────── shared helpers

let glowTex = null;
export function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

function glowSprite(color, size, opacity = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture(), color: new THREE.Color(color), transparent: true, opacity,
    depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  }));
  s.scale.set(size, size, 1);
  return s;
}

function skyDome(top, bottom) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { top: { value: new THREE.Color(top) }, bottom: { value: new THREE.Color(bottom) } },
    vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying float h; void main(){ float k = smoothstep(-0.15, 0.7, h); gl_FragColor = vec4(mix(bottom, top, k), 1.0); }',
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(90, 32, 16), mat);
  mesh.renderOrder = -10;
  return mesh;
}

function starField(count, radius, size = 0.35, color = '#ffffff') {
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const th = Math.random() * Math.PI * 2;
    const ph = Math.random() * Math.PI * 0.42;
    const r = radius * (0.85 + Math.random() * 0.15);
    pos[i * 3] = Math.cos(th) * Math.cos(ph) * r;
    pos[i * 3 + 1] = Math.sin(ph) * r + 4;
    pos[i * 3 + 2] = Math.sin(th) * Math.cos(ph) * r - 10;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color, size, map: glowTexture(), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
  return new THREE.Points(geo, mat);
}

function starShape(outer = 0.7, inner = 0.32) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? inner : outer;
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: 0.22, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 2 });
}

/** Tiny tween helper bound to the stage clock. */
function makeTweens() {
  const list = new Set();
  return {
    add(duration, fn, done) {
      const tw = { t: 0, duration: Math.max(0.001, duration), fn, done };
      list.add(tw);
      return tw;
    },
    update(dt) {
      for (const tw of Array.from(list)) {
        tw.t += dt;
        const k = Math.min(1, tw.t / tw.duration);
        tw.fn(k, dt);
        if (k >= 1) { list.delete(tw); tw.done?.(); }
      }
    },
    clear() { list.clear(); },
  };
}
const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);

/** Burst of colored particles (sparkles, confetti, bubbles). */
function burst(stage, at, { count = 60, colors = ['#ffd166', '#ff6b9a', '#7bdff2', '#b388ff', '#9be564'], speed = 3.2, life = 1.8, size = 0.22, gravity = 2.2 } = {}) {
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const vel = [];
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    pos[i * 3] = at.x; pos[i * 3 + 1] = at.y; pos[i * 3 + 2] = at.z;
    c.set(colors[i % colors.length]);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    const th = Math.random() * Math.PI * 2, up = Math.random();
    vel.push(new THREE.Vector3(Math.cos(th) * speed * (0.3 + Math.random() * 0.7), speed * (0.5 + up), Math.sin(th) * speed * 0.6 * Math.random()));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({ size, vertexColors: true, map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const pts = new THREE.Points(geo, mat);
  stage.scene.add(pts);
  stage.tweens.add(life, (k, dt) => {
    const a = geo.getAttribute('position');
    for (let i = 0; i < count; i++) {
      vel[i].y -= gravity * dt;
      a.array[i * 3] += vel[i].x * dt;
      a.array[i * 3 + 1] += vel[i].y * dt;
      a.array[i * 3 + 2] += vel[i].z * dt;
    }
    a.needsUpdate = true;
    mat.opacity = 1 - k;
  }, () => { stage.scene.remove(pts); geo.dispose(); mat.dispose(); });
}

/** Base: scene + sky + lights + mood system + tweens. */
function baseStage(moods, initialMood) {
  const scene = new THREE.Scene();
  const m0 = moods[initialMood];
  const sky = skyDome(m0.top, m0.bottom);
  sky.name = 'sky';
  scene.add(sky);
  scene.fog = new THREE.Fog(new THREE.Color(m0.fog), 22, 70);
  const hemi = new THREE.HemisphereLight(m0.top, m0.ground || '#40304a', m0.hemi);
  const sun = new THREE.DirectionalLight(m0.sun || '#ffffff', m0.sunI);
  sun.position.set(6, 12, 8);
  const amb = new THREE.AmbientLight('#ffffff', m0.amb);
  scene.add(hemi, sun, amb);
  const tweens = makeTweens();
  const stage = {
    scene, sky, tweens, moods, mood: initialMood, act: 1,
    extras: [],
    /** A named group directly in the scene (editable as one thing). */
    group(name) { const g = named(new THREE.Group(), name); scene.add(g); return g; },
    setMood(name, seconds = 1.6) {
      const target = moods[name];
      if (!target || name === stage.mood) return;
      stage.mood = name;
      const from = {
        top: sky.material.uniforms.top.value.clone(), bottom: sky.material.uniforms.bottom.value.clone(),
        fog: scene.fog.color.clone(), hemi: hemi.intensity, sunI: sun.intensity, amb: amb.intensity,
      };
      const to = { top: new THREE.Color(target.top), bottom: new THREE.Color(target.bottom), fog: new THREE.Color(target.fog) };
      tweens.add(seconds, (k) => {
        const e = ease(k);
        sky.material.uniforms.top.value.copy(from.top).lerp(to.top, e);
        sky.material.uniforms.bottom.value.copy(from.bottom).lerp(to.bottom, e);
        scene.fog.color.copy(from.fog).lerp(to.fog, e);
        hemi.intensity = from.hemi + (target.hemi - from.hemi) * e;
        sun.intensity = from.sunI + (target.sunI - from.sunI) * e;
        amb.intensity = from.amb + (target.amb - from.amb) * e;
        stage.onMood?.(name, e);
      });
    },
    setAct(n) { stage.act = n; stage.onAct?.(n); },
    burst: (at, opts) => burst(stage, at, opts),
    update(t, dt) { tweens.update(dt); stage.onUpdate?.(t, dt); },
    dispose() {
      tweens.clear();
      scene.traverse((o) => {
        o.geometry?.dispose?.();
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of mats) { if (m.map && m.map !== glowTex && !m.userData?.sharedMap) m.map.dispose?.(); m.dispose?.(); }
      });
    },
  };
  return stage;
}

function ground(color, radius = 26) {
  const g = new THREE.Mesh(new THREE.CircleGeometry(radius, 64), new THREE.MeshStandardMaterial({ color, roughness: 0.95 }));
  g.rotation.x = -Math.PI / 2;
  return g;
}

/** Give an object a name the stage editor and stories can use. */
export function named(obj, name) { obj.name = name; return obj; }

const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...extra });

// ───────────────────────────── 1. Starry Valley (The Lost Star)

function buildStarryValley() {
  const stage = baseStage({
    day: { top: '#7ec8ff', bottom: '#dff4ff', fog: '#cdeaff', hemi: 0.8, sunI: 1.1, amb: 0.45, ground: '#4a6b3a' },
    dusk: { top: '#3b3a8f', bottom: '#ff9fb2', fog: '#a77cb5', hemi: 0.65, sunI: 0.7, amb: 0.45 },
    night: { top: '#070b2e', bottom: '#2a2a6e', fog: '#1b1d4d', hemi: 0.35, sunI: 0.25, amb: 0.42 },
    bright: { top: '#2b3fa8', bottom: '#ffd6a8', fog: '#8d7fc7', hemi: 0.85, sunI: 0.9, amb: 0.55 },
    dark: { top: '#03040f', bottom: '#111433', fog: '#0a0b1f', hemi: 0.2, sunI: 0.1, amb: 0.3 },
  }, 'dusk');
  const { scene } = stage;

  const G = stage.group;
  scene.add(named(ground('#3f7a4c'), 'ground'));
  // Rolling hills at the back.
  const hills = G('hills');
  const hillMat = std('#2f6340');
  for (const [x, z, r] of [[-14, -16, 9], [0, -20, 11], [14, -15, 8], [-24, -6, 8], [24, -6, 9]]) {
    const h = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), hillMat);
    h.position.set(x, -1, z);
    h.scale.y = 0.55;
    hills.add(h);
  }
  // Trees around.
  const trees = G('trees');
  const trunk = std('#6b4a2f');
  const leafMats = ['#2e8b57', '#3aa36a', '#2a7a5a'].map((c) => std(c));
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.2;
    const r = 13 + (i % 3) * 2;
    const x = Math.cos(a) * r, z = Math.sin(a) * r - 3;
    if (z > 6) continue;
    const tr = new THREE.Group();
    const t1 = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 1.6, 8), trunk);
    t1.position.y = 0.8;
    const t2 = new THREE.Mesh(new THREE.ConeGeometry(1.2, 2.8, 10), leafMats[i % 3]);
    t2.position.y = 2.8;
    tr.add(t1, t2);
    tr.position.set(x, 0, z);
    tr.scale.setScalar(0.9 + (i % 4) * 0.15);
    tr.name = `tree-${trees.children.length + 1}`;
    trees.add(tr);
  }
  // Glowing mushrooms.
  const mushrooms = [];
  const mushGroup = G('mushrooms');
  for (let i = 0; i < 12; i++) {
    const g = new THREE.Group();
    const col = ['#ff6fb5', '#7bdff2', '#ffd166', '#b388ff'][i % 4];
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.5, 8), std('#fff4e0'));
    stem.position.y = 0.25;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), std(col, { emissive: new THREE.Color(col), emissiveIntensity: 0.6 }));
    cap.position.y = 0.48;
    const glow = glowSprite(col, 1.6, 0.5);
    glow.position.y = 0.6;
    g.add(stem, cap, glow);
    const a = (i / 12) * Math.PI * 2;
    g.position.set(Math.cos(a) * (8 + (i % 3)), 0, Math.sin(a) * 5 - 2.5);
    if (g.position.z > 3.5) g.position.z -= 6;
    g.name = `mushroom-${i + 1}`;
    mushGroup.add(g);
    mushrooms.push({ cap, glow });
  }
  // Sky: stars + moon.
  const stars = named(starField(420, 80, 0.9), 'sky-stars');
  scene.add(stars);
  const moon = new THREE.Group();
  const moonDisc = new THREE.Mesh(new THREE.CircleGeometry(3, 40), new THREE.MeshBasicMaterial({ color: '#fff7d6', fog: false }));
  moon.add(moonDisc, glowSprite('#fff2b0', 16, 0.55));
  moon.position.set(-22, 20, -50);
  moon.lookAt(0, 4, 12);
  scene.add(named(moon, 'moon'));
  // Fireflies.
  const ffCount = 60;
  const ffPos = new Float32Array(ffCount * 3);
  const ffSeed = [];
  for (let i = 0; i < ffCount; i++) ffSeed.push([Math.random() * 20 - 10, Math.random() * 3 + 0.5, Math.random() * 10 - 7, Math.random() * 6]);
  const ffGeo = new THREE.BufferGeometry();
  ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
  const fireflies = new THREE.Points(ffGeo, new THREE.PointsMaterial({ color: '#fff27a', size: 0.25, map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  scene.add(named(fireflies, 'fireflies'));

  // THE star of the story.
  const star = new THREE.Group();
  const starMat = std('#ffd84a', { emissive: new THREE.Color('#ffc400'), emissiveIntensity: 1.2, metalness: 0.2, roughness: 0.35 });
  const starMesh = new THREE.Mesh(starShape(0.75, 0.33), starMat);
  starMesh.geometry.center();
  const starGlow = glowSprite('#ffe680', 4.5, 0.9);
  star.add(starMesh, starGlow);
  star.position.set(4, 11, -12);
  scene.add(named(star, 'star'));
  const starState = { follow: null, spin: 1 };

  stage.marks = {
    village: { x: 0, z: -3.2 },
    front: { x: 0, z: 1.2 },
    front2: { x: 0, z: -1.8 },
    starSpot: { x: 0.6, z: 0.6 },
    besideStar: { x: 2.4, z: 0.9 },
    guideSpot: { x: -3.6, z: -0.6 },
    offL: { x: -13, z: 1 },
    offR: { x: 13, z: 1 },
  };
  stage.wide = { pos: [0, 4.6, 13.5], target: [0, 1.6, -1] };
  stage.starPos = () => star.position;

  stage.onMood = (name) => {
    const night = name === 'night' || name === 'dark';
    stars.material.opacity = night ? 1 : name === 'dusk' ? 0.55 : name === 'bright' ? 0.85 : 0.1;
    for (const m of mushrooms) m.glow.material.opacity = night ? 0.8 : 0.35;
  };
  stage.onMood('dusk');

  stage.onUpdate = (t, dt) => {
    const a = ffGeo.getAttribute('position');
    for (let i = 0; i < ffCount; i++) {
      const s = ffSeed[i];
      a.array[i * 3] = s[0] + Math.sin(t * 0.4 + s[3]) * 1.2;
      a.array[i * 3 + 1] = s[1] + Math.sin(t * 0.9 + s[3] * 2) * 0.4;
      a.array[i * 3 + 2] = s[2] + Math.cos(t * 0.3 + s[3]) * 1.1;
    }
    a.needsUpdate = true;
    starMesh.rotation.y += dt * starState.spin;
    starGlow.material.opacity = 0.75 + Math.sin(t * 3) * 0.15;
    if (starState.follow) {
      const p = starState.follow();
      if (p) star.position.lerp(new THREE.Vector3(p.x + 0.7, p.y + 1.2, p.z + 0.2), Math.min(1, dt * 6));
    }
  };

  const moveStar = (to, seconds, arc = 0, after) => {
    const from = star.position.clone();
    stage.tweens.add(seconds, (k) => {
      const e = ease(k);
      star.position.lerpVectors(from, to, e);
      star.position.y += Math.sin(Math.PI * e) * arc;
    }, after);
  };

  stage.effects = {
    starFall(ctx) {
      starState.follow = null;
      const m = stage.marks.starSpot;
      starState.spin = 6;
      moveStar(new THREE.Vector3(m.x, 0.6, m.z), 2.2, 3, () => {
        starState.spin = 0.4;
        starMat.emissiveIntensity = 0.15;
        starGlow.material.color.set('#8a7a40');
        stage.burst(star.position.clone(), { count: 30, colors: ['#ffe680', '#ffffff'], speed: 2 });
        ctx.sfx('thud');
      });
    },
    starGrab(ctx) {
      const tr = ctx.actor(ctx.action.target || 'trickster');
      if (!tr) return;
      starState.follow = () => tr.sprite.position;
      starState.spin = 3;
    },
    starDrop() {
      starState.follow = null;
      const m = stage.marks.starSpot;
      moveStar(new THREE.Vector3(m.x, 0.6, m.z), 1.4, 1);
    },
    starRise(ctx) {
      starState.follow = null;
      starState.spin = 4;
      starMat.emissiveIntensity = 2.2;
      starGlow.material.color.set('#fff2a0');
      starGlow.scale.set(7, 7, 1);
      stage.burst(star.position.clone(), { count: 90, speed: 4 });
      moveStar(new THREE.Vector3(1, 12, -14), 4.2, 0, () => {
        stage.burst(star.position.clone(), { count: 160, speed: 6, size: 0.5, gravity: 0.6, life: 3 });
        ctx.sfx('sparkle');
      });
    },
  };
  return stage;
}

// ───────────────────────────── 2. Coral Reef (The Coral Treasure)

function buildCoralReef() {
  const stage = baseStage({
    day: { top: '#1aa7c9', bottom: '#5fe0e8', fog: '#2aa6c2', hemi: 0.8, sunI: 1.0, amb: 0.5, ground: '#2d6c80' },
    dusk: { top: '#13618c', bottom: '#3dbbd0', fog: '#1d7898', hemi: 0.65, sunI: 0.7, amb: 0.45 },
    night: { top: '#06264a', bottom: '#0f5a7a', fog: '#0a3756', hemi: 0.4, sunI: 0.35, amb: 0.4 },
    dark: { top: '#020a14', bottom: '#06202e', fog: '#03121c', hemi: 0.18, sunI: 0.08, amb: 0.22 },
    bright: { top: '#22c3e6', bottom: '#b4fff4', fog: '#56d2e3', hemi: 1.0, sunI: 1.3, amb: 0.6 },
  }, 'day');
  const { scene } = stage;
  scene.fog.near = 14; scene.fog.far = 48;

  const G = stage.group;
  scene.add(named(ground('#e8d39a'), 'ground'));
  // Corals.
  const corals = G('corals');
  const coralCols = ['#ff6b8b', '#ff9f43', '#c56cf0', '#ffd166', '#ff7eb6', '#4ecdc4'];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const r = 9 + (i % 4) * 1.7;
    const x = Math.cos(a) * r, z = Math.sin(a) * r * 0.8 - 4;
    if (z > -3 && Math.abs(x) < 10.5) continue; // keep the stage floor clear for the actors
    const col = coralCols[i % coralCols.length];
    const mat = std(col, { emissive: new THREE.Color(col), emissiveIntensity: 0.12 });
    let mesh;
    switch (i % 4) {
      case 0: mesh = new THREE.Mesh(new THREE.ConeGeometry(0.6, 2.4, 7), mat); mesh.position.y = 1.2; break;
      case 1: mesh = new THREE.Mesh(new THREE.TorusKnotGeometry(0.5, 0.18, 48, 8), mat); mesh.position.y = 0.9; break;
      case 2: mesh = new THREE.Mesh(new THREE.SphereGeometry(0.8, 12, 10), mat); mesh.scale.y = 0.7; mesh.position.y = 0.5; break;
      default: mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.3, 2.2, 6), mat); mesh.position.y = 1.1; mesh.rotation.z = 0.25;
    }
    mesh.position.x = x; mesh.position.z = z;
    mesh.name = `coral-${corals.children.length + 1}`;
    corals.add(mesh);
  }
  // Seaweed.
  const weeds = [];
  const seaweed = G('seaweed');
  const weedMat = std('#2fbf71');
  for (let i = 0; i < 18; i++) {
    const g = new THREE.Group();
    for (let s = 0; s < 6; s++) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.55, 0.06), weedMat);
      seg.position.y = 0.28 + s * 0.5;
      g.add(seg);
    }
    const side = i % 2 ? 1 : -1;
    g.position.set(side * (5 + Math.random() * 8), 0, -6 - Math.random() * 8);
    g.name = `seaweed-${i + 1}`;
    seaweed.add(g);
    weeds.push({ g, ph: Math.random() * 6 });
  }
  // Light rays.
  const rayMat = new THREE.MeshBasicMaterial({ color: '#e6fffb', transparent: true, opacity: 0.08, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  const rays = [];
  const rayGroup = G('light-rays');
  for (let i = 0; i < 6; i++) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 24), rayMat);
    p.position.set(-10 + i * 4, 10, -8);
    p.rotation.z = 0.35;
    rayGroup.add(p);
    rays.push(p);
  }
  // Rising bubbles.
  const bCount = 90;
  const bPos = new Float32Array(bCount * 3);
  for (let i = 0; i < bCount; i++) { bPos[i * 3] = (Math.random() - 0.5) * 24; bPos[i * 3 + 1] = Math.random() * 12; bPos[i * 3 + 2] = -Math.random() * 12 + 2; }
  const bGeo = new THREE.BufferGeometry();
  bGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
  const bubbles = new THREE.Points(bGeo, new THREE.PointsMaterial({ color: '#dffcff', size: 0.22, map: glowTexture(), transparent: true, opacity: 0.8, depthWrite: false, fog: false }));
  scene.add(named(bubbles, 'bubbles'));

  // Big rock + treasure chest behind it.
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.9, 0), std('#7d8a96', { flatShading: true }));
  rock.position.set(0, 1.4, -6.6);
  rock.scale.set(1.4, 1, 1);
  scene.add(named(rock, 'rock'));
  const chest = new THREE.Group();
  const wood = std('#9c5a2c');
  const gold = std('#ffcc33', { metalness: 0.6, roughness: 0.3, emissive: new THREE.Color('#5a3d00'), emissiveIntensity: 0.4 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 1), wood);
  base.position.y = 0.45;
  const band = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.14, 1.04), gold);
  band.position.y = 0.7;
  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, 0.9, -0.5);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.6, 16, 1, false, 0, Math.PI), wood);
  lid.rotation.z = Math.PI / 2;
  lid.position.set(0, 0, 0.5);
  lidPivot.add(lid);
  const chestGlow = glowSprite('#fff1a8', 0.1, 0);
  chestGlow.position.y = 1.2;
  chest.add(base, band, lidPivot, chestGlow);
  chest.position.set(0, 0, -8.2);
  scene.add(named(chest, 'chest'));

  // Bottle with the map.
  const bottle = new THREE.Group();
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.7, 12), new THREE.MeshStandardMaterial({ color: '#9ff0d8', transparent: true, opacity: 0.6, roughness: 0.1 }));
  const paper = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.5, 8), std('#f6e2b3'));
  bottle.add(glass, paper);
  bottle.rotation.z = Math.PI / 2.4;
  bottle.position.set(-1.5, 14, 0.6);
  scene.add(named(bottle, 'bottle'));

  stage.marks = {
    village: { x: 0, z: -2.2 },
    front: { x: 0, z: 1.4 },
    front2: { x: 0, z: -0.8 },
    bottleSpot: { x: -2.4, z: 0.8 },
    besideBottle: { x: -0.4, z: 1.0 },
    guideSpot: { x: 3.8, z: -1.2 },
    rockSpot: { x: 2.6, z: -4.4 },
    rockFront: { x: 0, z: -3.8 },
    chain: { x: 0, z: 0.4, wide: true },
    offL: { x: -13, z: 1 },
    offR: { x: 13, z: 1 },
  };
  stage.wide = { pos: [0, 4.6, 13], target: [0, 1.8, -2.4] };

  stage.onUpdate = (t, dt) => {
    const a = bGeo.getAttribute('position');
    for (let i = 0; i < bCount; i++) {
      a.array[i * 3 + 1] += dt * (0.6 + (i % 5) * 0.15);
      a.array[i * 3] += Math.sin(t * 2 + i) * dt * 0.1;
      if (a.array[i * 3 + 1] > 13) a.array[i * 3 + 1] = 0;
    }
    a.needsUpdate = true;
    for (const w of weeds) w.g.children.forEach((s, j) => { s.rotation.z = Math.sin(t * 1.3 + w.ph + j * 0.5) * 0.12 * (j + 1) * 0.4; s.position.x = Math.sin(t * 1.3 + w.ph + j * 0.4) * 0.05 * j; });
    rays.forEach((r, i) => { r.material.opacity = 0.06 + Math.sin(t * 0.6 + i) * 0.03; });
  };
  stage.onMood = (name) => { rayMat.opacity = name === 'dark' ? 0 : 0.08; bubbles.material.opacity = name === 'dark' ? 0.2 : 0.8; };

  stage.effects = {
    bottle(ctx) {
      const m = stage.marks.bottleSpot;
      const from = bottle.position.clone();
      const to = new THREE.Vector3(m.x + 1.1, 0.3, m.z + 0.2);
      stage.tweens.add(2.6, (k) => { bottle.position.lerpVectors(from, to, ease(k)); bottle.position.x += Math.sin(k * 10) * 0.25 * (1 - k); bottle.rotation.y = k * 6; }, () => {
        stage.burst(to.clone(), { count: 30, colors: ['#dffcff', '#ffffff'], speed: 1.5, gravity: -0.5 });
        ctx.sfx('pop');
      });
    },
    inkCloud(ctx) {
      const tr = ctx.actor(ctx.action.target || 'trickster');
      const at = tr ? tr.sprite.position.clone() : new THREE.Vector3(0, 2, 0);
      stage.burst(at, { count: 140, colors: ['#1a1030', '#2b1f4d', '#3a2d66'], speed: 3, gravity: -0.2, life: 2.6, size: 1.4 });
    },
    rockMove() {
      const from = rock.position.clone();
      const to = from.clone().add(new THREE.Vector3(5.5, 0, -0.4));
      stage.tweens.add(2.2, (k) => { rock.position.lerpVectors(from, to, ease(k)); rock.rotation.z = -ease(k) * 1.4; });
      stage.burst(from.clone().setY(0.3), { count: 50, colors: ['#e8d39a', '#cdb57a'], speed: 2, life: 1.4, size: 0.4 });
    },
    chestOpen(ctx) {
      stage.tweens.add(1.4, (k) => {
        lidPivot.rotation.x = -ease(k) * 1.9;
        chestGlow.material.opacity = ease(k);
        chestGlow.scale.setScalar(0.1 + ease(k) * 7);
      }, () => {
        stage.burst(chest.position.clone().setY(1.3), { count: 180, speed: 5, size: 0.4, gravity: 1.2, life: 3 });
        ctx.sfx('sparkle');
      });
    },
  };
  return stage;
}

// ───────────────────────────── 3. Moon Base (Trip to the Moon)

function buildMoonBase() {
  const stage = baseStage({
    day: { top: '#3c2a8c', bottom: '#f6a3c8', fog: '#8a6bc2', hemi: 0.85, sunI: 1.1, amb: 0.5, ground: '#4a2f6e' },
    dusk: { top: '#25196b', bottom: '#ff9ec4', fog: '#6d4fae', hemi: 0.75, sunI: 0.9, amb: 0.5 },
    night: { top: '#03030f', bottom: '#14123a', fog: '#0b0a24', hemi: 0.55, sunI: 0.9, amb: 0.45 },
    dark: { top: '#000000', bottom: '#06051a', fog: '#000000', hemi: 0.25, sunI: 0.3, amb: 0.3 },
    bright: { top: '#0b0a2e', bottom: '#2c2a6e', fog: '#16143e', hemi: 0.9, sunI: 1.2, amb: 0.6 },
  }, 'dusk');
  const { scene } = stage;
  scene.fog.near = 30; scene.fog.far = 90;
  const stars = named(starField(600, 80, 0.8), 'sky-stars');
  scene.add(stars);

  // Act 1: tiny colorful planet with dome houses.
  const act1 = named(new THREE.Group(), 'planet');
  act1.add(named(ground('#5ac8b0'), 'planet-ground'));
  const domes = named(new THREE.Group(), 'domes');
  act1.add(domes);
  for (let i = 0; i < 9; i++) {
    const col = ['#ff7eb6', '#ffd166', '#7bdff2', '#b388ff'][i % 4];
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1 + (i % 3) * 0.3, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), std(col));
    const a = Math.PI * (0.1 + (i / 9) * 0.8);
    dome.position.set(Math.cos(a) * -12, 0, -Math.sin(a) * 9 - 2);
    const win = glowSprite('#fff2a0', 0.9, 0.9);
    win.position.set(dome.position.x, 0.6, dome.position.z + 1.1);
    const house = named(new THREE.Group(), `dome-${i + 1}`);
    house.add(dome, win);
    domes.add(house);
  }
  const bigMoon = new THREE.Group();
  bigMoon.add(new THREE.Mesh(new THREE.CircleGeometry(5, 40), new THREE.MeshBasicMaterial({ color: '#f1f0e6', fog: false })));
  for (const [x, y, r] of [[-1.5, 1.2, 0.9], [1.6, -0.8, 1.2], [0.4, 2.6, 0.5], [-2.4, -1.8, 0.6]]) {
    const c = new THREE.Mesh(new THREE.CircleGeometry(r, 24), new THREE.MeshBasicMaterial({ color: '#d4d2c4', fog: false }));
    c.position.set(x, y, 0.01);
    bigMoon.add(c);
  }
  bigMoon.add(glowSprite('#fffbe0', 22, 0.35));
  bigMoon.position.set(14, 18, -55);
  bigMoon.lookAt(0, 4, 12);
  act1.add(named(bigMoon, 'big-moon'));
  scene.add(act1);

  // Act 2: the Moon surface + Earth in the sky.
  const act2 = named(new THREE.Group(), 'moon-surface');
  act2.add(named(ground('#c9cbd3'), 'moon-ground'));
  const craters = named(new THREE.Group(), 'craters');
  act2.add(craters);
  for (let i = 0; i < 16; i++) {
    const r = 0.6 + Math.random() * 1.4;
    const crater = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.18, 8, 28), std('#aeb1bc'));
    crater.rotation.x = -Math.PI / 2;
    crater.position.set((Math.random() - 0.5) * 30, 0.02, -Math.random() * 16 + 2);
    if (Math.abs(crater.position.x) < 6 && crater.position.z > -4) crater.position.x += 8 * Math.sign(crater.position.x || 1);
    craters.add(crater);
  }
  const earth = new THREE.Group();
  earth.add(new THREE.Mesh(new THREE.CircleGeometry(3.4, 40), new THREE.MeshBasicMaterial({ color: '#2f7fe0', fog: false })));
  for (const [x, y, r] of [[-1, 0.8, 1.2], [1.2, -0.6, 1], [0.2, -1.9, 0.6]]) {
    const land = new THREE.Mesh(new THREE.CircleGeometry(r, 20), new THREE.MeshBasicMaterial({ color: '#3dbb5f', fog: false }));
    land.position.set(x, y, 0.01);
    earth.add(land);
  }
  const earthGlow = glowSprite('#7fc4ff', 12, 0.5);
  earth.add(earthGlow);
  earth.position.set(-16, 17, -55);
  earth.lookAt(0, 4, 12);
  act2.add(named(earth, 'earth'));
  // Flag (names drawn on it later).
  const flag = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.4, 8), std('#e6e6e6', { metalness: 0.5 }));
  pole.position.y = 1.7;
  const clothCanvas = document.createElement('canvas');
  clothCanvas.width = 512; clothCanvas.height = 320;
  const clothTex = new THREE.CanvasTexture(clothCanvas);
  clothTex.colorSpace = THREE.SRGBColorSpace;
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.375, 16, 1), new THREE.MeshStandardMaterial({ map: clothTex, side: THREE.DoubleSide }));
  cloth.position.set(1.1, 2.6, 0);
  flag.add(pole, cloth);
  flag.position.set(-2.2, -4, -1.6);
  act2.add(named(flag, 'flag'));
  act2.visible = false;
  scene.add(act2);

  // The rocket.
  const rocket = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.05, 4.2, 24), std('#f4f4f8', { metalness: 0.3, roughness: 0.4 }));
  body.position.y = 2.6;
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.9, 1.6, 24), std('#ff4f6d'));
  nose.position.y = 5.5;
  const windowM = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24), std('#7bdff2', { emissive: new THREE.Color('#2a8fb0'), emissiveIntensity: 0.6 }));
  windowM.position.set(0, 3.4, 1.0);
  rocket.add(body, nose, windowM);
  for (let i = 0; i < 3; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.4, 1.1), std('#ff4f6d'));
    const a = (i / 3) * Math.PI * 2;
    fin.position.set(Math.cos(a) * 1.05, 0.9, Math.sin(a) * 1.05);
    fin.rotation.y = -a;
    rocket.add(fin);
  }
  const flame = glowSprite('#ff9a3c', 0.1, 0);
  flame.position.y = -0.2;
  rocket.add(flame);
  rocket.position.set(3.6, 0, -3.6);
  scene.add(named(rocket, 'rocket'));
  const rocketState = { shake: 0 };

  // Warp streaks.
  const streakCount = 140;
  const sPos = new Float32Array(streakCount * 3);
  for (let i = 0; i < streakCount; i++) { sPos[i * 3] = (Math.random() - 0.5) * 40; sPos[i * 3 + 1] = Math.random() * 20 - 2; sPos[i * 3 + 2] = -Math.random() * 60; }
  const sGeo = new THREE.BufferGeometry();
  sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  const streaks = new THREE.Points(sGeo, new THREE.PointsMaterial({ color: '#cfe6ff', size: 0.5, map: glowTexture(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  scene.add(named(streaks, 'warp-streaks'));
  const warp = { speed: 0 };

  stage.marks = {
    village: { x: -1, z: -2.6 },
    front: { x: -1, z: 1.2 },
    front2: { x: 0, z: -1 },
    rocketSide: { x: 1.4, z: -1.4 },
    rocketSide2: { x: 5.8, z: -1.6 },
    rocketDoor: { x: 3.6, z: -1.2 },
    guideSpot: { x: -4, z: -0.6 },
    moonCrowd: { x: 0, z: -0.6 },
    moonFront: { x: 1.8, z: 1.4 },
    flagSpot: { x: -1.2, z: -0.8 },
    offL: { x: -13, z: 1 },
    offR: { x: 13, z: 1 },
  };
  stage.wide = { pos: [0, 4.6, 14], target: [0, 2, -1.5] };
  stage.shake = () => rocketState.shake;

  stage.onAct = (n) => {
    act1.visible = n === 1;
    act2.visible = n === 2;
    if (n === 2) { rocket.position.set(5.4, 14, -4.6); rocket.rotation.set(0, 0, 0); }
  };
  stage.onMood = (name) => { stars.material.opacity = name === 'dusk' || name === 'day' ? 0.5 : 1; };
  stage.onUpdate = (t, dt) => {
    rocketState.shake = Math.max(0, rocketState.shake - dt * 0.25);
    if (flame.material.opacity > 0) flame.scale.setScalar((2.4 + Math.sin(t * 40) * 0.4) * flame.material.opacity);
    if (warp.speed > 0 || streaks.material.opacity > 0) {
      const a = sGeo.getAttribute('position');
      for (let i = 0; i < streakCount; i++) {
        a.array[i * 3 + 2] += dt * warp.speed;
        if (a.array[i * 3 + 2] > 14) a.array[i * 3 + 2] = -60;
      }
      a.needsUpdate = true;
    }
    earthGlow.material.opacity = 0.45 + Math.sin(t * 1.2) * 0.1;
  };

  const drawFlag = (names) => {
    const g = clothCanvas.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 512, 320);
    grd.addColorStop(0, '#5b5fe9'); grd.addColorStop(1, '#ff6fb5');
    g.fillStyle = grd; g.fillRect(0, 0, 512, 320);
    g.fillStyle = '#ffd166';
    g.font = '700 46px "Baloo 2", "Baloo Bhaijaan 2", system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText('★', 256, 56);
    const list = names.slice(0, 30);
    const cols = list.length > 10 ? 3 : list.length > 4 ? 2 : 1;
    const rows = Math.ceil(list.length / cols);
    const fs = Math.max(16, Math.min(40, Math.floor(230 / Math.max(rows, 1)) - 2));
    g.font = `700 ${fs}px "Baloo 2", "Baloo Bhaijaan 2", system-ui, sans-serif`;
    g.fillStyle = '#ffffff';
    list.forEach((n, i) => {
      const c = i % cols, r = Math.floor(i / cols);
      g.fillText(n, (512 / cols) * (c + 0.5), 92 + r * (fs + 4) + fs / 2);
    });
    clothTex.needsUpdate = true;
  };

  stage.effects = {
    rocketShine() { stage.burst(rocket.position.clone().add(new THREE.Vector3(0, 5.6, 0.4)), { count: 50, colors: ['#ffffff', '#ffe680'], speed: 2, gravity: 0.4 }); },
    launch(ctx) {
      flame.material.opacity = 1;
      rocketState.shake = 0.6;
      const from = rocket.position.clone();
      stage.tweens.add(3.2, (k) => {
        rocket.position.y = from.y + Math.pow(k, 2.2) * 26;
        if (Math.random() < 0.5) stage.burst(rocket.position.clone(), { count: 6, colors: ['#ff9a3c', '#ffd166', '#ffffff'], speed: 1.2, gravity: 3, life: 0.9, size: 0.6 });
      }, () => { flame.material.opacity = 0; });
      ctx.camera?.follow?.(() => rocket.position, 3.2);
    },
    warp() {
      streaks.material.opacity = 1;
      warp.speed = 40;
      stage.tweens.add(4.5, (k) => { streaks.material.opacity = k < 0.8 ? 1 : (1 - k) * 5; }, () => { warp.speed = 0; streaks.material.opacity = 0; });
    },
    land(ctx) {
      stage.setAct(2);
      flame.material.opacity = 1;
      const to = new THREE.Vector3(5.4, 0, -4.6);
      const from = rocket.position.clone();
      stage.tweens.add(2.4, (k) => { rocket.position.lerpVectors(from, to, 1 - Math.pow(1 - k, 3)); }, () => {
        flame.material.opacity = 0;
        rocketState.shake = 0.35;
        stage.burst(new THREE.Vector3(5.4, 0.2, -4.6), { count: 70, colors: ['#d9dbe3', '#aeb1bc'], speed: 2.4, life: 1.6, size: 0.5 });
        ctx.sfx('thud');
      });
    },
    comet(ctx) {
      const tr = ctx.actor(ctx.action.target || 'trickster');
      const tail = glowSprite('#9be7ff', 3, 0.9);
      stage.scene.add(tail);
      stage.tweens.add(5, () => { if (tr) tail.position.copy(tr.sprite.position).add(new THREE.Vector3(-0.8, 0, -0.3)); }, () => { stage.scene.remove(tail); tail.material.dispose(); });
    },
    flag(ctx) {
      drawFlag(ctx.cast.all.map((m) => m.name));
      const fromY = flag.position.y;
      stage.tweens.add(2.4, (k) => { flag.position.y = fromY + (0 - fromY) * ease(k); });
      stage.tweens.add(30, (k) => { cloth.rotation.y = Math.sin(k * 60) * 0.12; });
    },
    earthGlow() { stage.tweens.add(2, (k) => { earthGlow.scale.setScalar(12 + Math.sin(k * Math.PI) * 6); }); },
  };
  return stage;
}


// ───────────────────────────── Your own HTML page as a stage

const MOOD_LIGHT = { day: 1, dusk: 0.75, night: 0.45, dark: 0.22, bright: 1.2 };

/**
 * A stand-alone three.js page (one <script type="module">) used as the story's environment —
 * same rules as the html-scene worlds (docs/PROCEDURAL_WORLD_GUIDE.md §9).
 */
async function buildHtmlStage(def, { renderer, baseUrl }) {
  if (!renderer) throw new Error('html stage needs the renderer');
  const { buildHtmlScene } = await import('../worlds/htmlScene.js');
  const saved = {
    toneMapping: renderer.toneMapping, exposure: renderer.toneMappingExposure,
    colorSpace: renderer.outputColorSpace, shadows: renderer.shadowMap.enabled,
  };
  const scene = new THREE.Scene();
  const root = named(new THREE.Group(), 'stage-root');
  scene.add(root);
  const url = new URL(def.file || 'stage.html', baseUrl).href;
  const built = await buildHtmlScene(root, { id: 'story-stage', environment: { file: def.file, useSceneCamera: true } }, { THREE, renderer, url });
  const tweens = makeTweens();
  let baseLights = null;
  const lights = () => { const l = []; root.traverse((o) => { if (o.isLight) l.push(o); }); return l; };
  const stage = {
    scene, root, tweens, act: 1, mood: 'day', marks: {}, effects: {},
    wide: built?.camera ? { pos: built.camera.position, target: built.camera.target, fov: built.camera.fov } : { pos: [0, 4.6, 13.5], target: [0, 1.6, -1] },
    setMood(name, seconds = 1.6) {
      if (!(name in MOOD_LIGHT) || name === stage.mood) return;
      stage.mood = name;
      if (!baseLights) baseLights = new Map(lights().map((l) => [l, l.intensity]));
      const from = new Map([...baseLights.keys()].map((l) => [l, l.intensity]));
      tweens.add(seconds, (k) => { for (const [l, base] of baseLights) l.intensity = from.get(l) + (base * MOOD_LIGHT[name] - from.get(l)) * ease(k); });
    },
    setAct(n) { stage.act = n; },
    burst: (at, opts) => burst(stage, at, opts),
    update(t, dt) { tweens.update(dt); built?.update?.(); },
    dispose() {
      tweens.clear();
      scene.traverse((o) => {
        o.geometry?.dispose?.();
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of mats) { if (m.map && m.map !== glowTex && !m.userData?.sharedMap) m.map.dispose?.(); m.dispose?.(); }
      });
      renderer.toneMapping = saved.toneMapping;
      renderer.toneMappingExposure = saved.exposure;
      renderer.outputColorSpace = saved.colorSpace;
      renderer.shadowMap.enabled = saved.shadows;
    },
  };
  return stage;
}

// ───────────────────────────── Objects: find / list / change things in a stage

const IGNORE = (o) => o.isLight || o.isCamera || o.name === 'sky' || o.name === 'story-actors' || o.userData?.storyTemp;

/** Attach the object helpers (used by stage.json "objects", the "object" action and the editor). */
function attachObjectApi(stage, labels = {}) {
  const root = stage.root;
  let index = null;
  stage.labels = { ...labels };

  /** key → object. Unique names are their own key; everything else gets "#<path>" (e.g. "#3.0.2"). */
  stage.listObjects = (maxDepth = 6) => {
    if (index) return index;
    const counts = new Map();
    root.traverse((o) => { if (o !== root && o.name) counts.set(o.name, (counts.get(o.name) || 0) + 1); });
    const list = [];
    const walk = (node, prefix, depth) => {
      node.children.forEach((child, i) => {
        if (IGNORE(child)) return;
        const path = prefix ? `${prefix}.${i}` : `${i}`;
        const key = child.name && counts.get(child.name) === 1 ? child.name : `#${path}`;
        list.push({ key, obj: child, depth, path });
        if (depth < maxDepth) walk(child, path, depth + 1);
      });
    };
    walk(root, '', 0);
    index = list;
    return list;
  };
  stage.resetIndex = () => { index = null; };
  stage.keyOf = (obj) => stage.listObjects().find((e) => e.obj === obj)?.key || null;
  stage.labelOf = (key) => Object.entries(stage.labels).find(([, k]) => k === key)?.[0] || null;

  /** Find by label (from stage.json), key, or object name. */
  stage.find = (name) => {
    if (!name) return null;
    const key = stage.labels[name] || name;
    const hit = stage.listObjects().find((e) => e.key === key);
    if (hit) return hit.obj;
    return root.getObjectByName(name) || null;
  };

  /** Apply stage.json → objects { key: { label, visible, position, rotation (deg), scale } }. */
  stage.applyObjects = (objects = {}) => {
    const missing = [];
    for (const [key, o] of Object.entries(objects)) {
      if (o?.label) stage.labels[o.label] = key;
      const obj = stage.find(key);
      if (!obj) { missing.push(key); continue; }
      if (typeof o.visible === 'boolean') obj.visible = o.visible;
      if (Array.isArray(o.position)) obj.position.set(...o.position);
      if (Array.isArray(o.rotation)) obj.rotation.set(...o.rotation.map((d) => THREE.MathUtils.degToRad(d)));
      if (typeof o.scale === 'number') obj.scale.setScalar(o.scale);
      else if (Array.isArray(o.scale)) obj.scale.set(...o.scale);
    }
    if (missing.length) console.warn('[story] stage.json objects not found:', missing.join(', '));
    return missing;
  };

  /** Story action { do:"object", name, visible, to, by, scale, rotate, ms }. */
  stage.animateObject = (name, a = {}) => {
    const obj = stage.find(name);
    if (!obj) { console.warn('[story] object not found:', name); return; }
    const ms = Number.isFinite(a.ms) ? a.ms : 1200;
    const s0 = obj.position.clone();
    const sc0 = obj.scale.clone();
    const r0 = obj.rotation.clone();
    const p1 = Array.isArray(a.to) ? new THREE.Vector3(...a.to) : Array.isArray(a.by) ? s0.clone().add(new THREE.Vector3(...a.by)) : s0.clone();
    let sc1 = sc0.clone();
    if (typeof a.scale === 'number') sc1 = new THREE.Vector3(a.scale, a.scale, a.scale);
    else if (Array.isArray(a.scale)) sc1 = new THREE.Vector3(...a.scale);
    const r1 = Array.isArray(a.rotate) ? new THREE.Euler(...a.rotate.map((d) => THREE.MathUtils.degToRad(d))) : r0.clone();
    const show = a.visible === true || a.show === true;
    const hide = a.visible === false || a.hide === true;
    if (show && !obj.visible) { obj.visible = true; sc0.set(0.001, 0.001, 0.001); }
    const endScale = hide ? new THREE.Vector3(0.001, 0.001, 0.001) : sc1;
    const keepScale = sc1.clone();
    if (ms <= 0) {
      obj.position.copy(p1); obj.scale.copy(keepScale); obj.rotation.copy(r1);
      if (hide) obj.visible = false;
      return;
    }
    stage.tweens.add(ms / 1000, (k) => {
      const e = ease(k);
      obj.position.lerpVectors(s0, p1, e);
      obj.scale.lerpVectors(sc0, endScale, e);
      obj.rotation.set(r0.x + (r1.x - r0.x) * e, r0.y + (r1.y - r0.y) * e, r0.z + (r1.z - r0.z) * e);
    }, () => { if (hide) { obj.visible = false; obj.scale.copy(keepScale); } });
  };

  /** World position of a mark / object (for effects and the camera). */
  stage.pointOf = (name) => {
    const m = stage.marks?.[name];
    if (m) return new THREE.Vector3(m.x, (m.y || 0) + (stage.groundY || 0), m.z);
    const obj = stage.find(name);
    if (obj) { const box = new THREE.Box3().setFromObject(obj); if (!box.isEmpty()) return box.getCenter(new THREE.Vector3()); return obj.getWorldPosition(new THREE.Vector3()); }
    return null;
  };
}

const BUILTINS = {
  'starry-valley': buildStarryValley,
  'coral-reef': buildCoralReef,
  'moon-base': buildMoonBase,
};

const DEFAULT_MARKS = {
  front: { x: 0, z: 1.2 }, front2: { x: 0, z: -1 }, village: { x: 0, z: -2.8 },
  offL: { x: -13, z: 1 }, offR: { x: 13, z: 1 },
};

/**
 * Build a stage from stage.json.
 * @param {object} def stage.json
 * @param {{renderer?:THREE.WebGLRenderer, baseUrl?:string}} ctx baseUrl = the story folder URL
 */
export async function buildStage(def = {}, ctx = {}) {
  let stage;
  if (def.type === 'html') {
    stage = await buildHtmlStage(def, ctx);
  } else {
    stage = (BUILTINS[def.builtin] || BUILTINS['starry-valley'])();
    stage.root = stage.scene;
  }
  stage.type = def.type === 'html' ? 'html' : 'builtin';
  const marks = def.marks && Object.keys(def.marks).length ? def.marks : stage.marks || {};
  stage.marks = { ...DEFAULT_MARKS, ...JSON.parse(JSON.stringify(marks)) };
  if (def.camera?.position && def.camera?.target) stage.wide = { pos: def.camera.position, target: def.camera.target, fov: def.camera.fov };
  stage.groundY = Number.isFinite(def.groundY) ? def.groundY : 0;
  stage.actorScale = def.actorScale > 0 ? def.actorScale : 1;
  attachObjectApi(stage);
  stage.missingObjects = stage.applyObjects(def.objects || {});
  return stage;
}
