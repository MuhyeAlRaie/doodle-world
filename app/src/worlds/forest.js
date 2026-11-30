/**
 * World 4 — Enchanted Forest (sample world #4, spec §12).
 * Demonstrates that the world package system is genuinely extensible: a new
 * world added through a package + procedural builder, no core engine changes.
 * Twilight forest: tall trees, glowing mushrooms, fireflies, drifting mist.
 */

function lanternGlow(THREE, color) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, color);
  g.addColorStop(0.35, color + '88');
  g.addColorStop(1, color + '00');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export async function buildForest(group, manifest, { THREE }) {
  const disposables = [];

  // Twilight ground.
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(16, 40),
    new THREE.MeshLambertMaterial({ color: 0x2f5d46 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);
  disposables.push(ground.geometry, ground.material);

  // Tall trees.
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x4a3728 });
  const canopyMat = new THREE.MeshLambertMaterial({ color: 0x276b4a });
  const trees = [];
  for (let i = 0; i < 14; i++) {
    const ang = (i / 14) * Math.PI * 2 + 0.2;
    const r = 9.5 + Math.random() * 4;
    const x = Math.cos(ang) * r, z = Math.sin(ang) * r;
    const h = 3.2 + Math.random() * 2.2;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.3, h, 7), trunkMat);
    trunk.position.set(x, h / 2, z);
    trunk.castShadow = true;
    group.add(trunk);
    const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.1 + Math.random() * 0.6, 2.2, 8), canopyMat);
    canopy.position.set(x, h + 0.9, z);
    canopy.castShadow = true;
    group.add(canopy);
    trees.push({ trunk, canopy, phase: Math.random() * Math.PI * 2 });
  }
  disposables.push(trunkMat, canopyMat);

  // Glowing mushrooms.
  const glowMushrooms = [];
  const mushCapMat = new THREE.MeshLambertMaterial({ color: 0x54d8c9, emissive: 0x2ec4b6, emissiveIntensity: 0.7 });
  const mushStemMat = new THREE.MeshLambertMaterial({ color: 0xe9e2d0 });
  for (let i = 0; i < 10; i++) {
    const ang = Math.random() * Math.PI * 2;
    const r = 2.5 + Math.random() * 8;
    const scale = 0.5 + Math.random() * 0.6;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06 * scale, 0.09 * scale, 0.22 * scale, 6), mushStemMat);
    stem.position.set(Math.cos(ang) * r, 0.11 * scale, Math.sin(ang) * r);
    group.add(stem);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.16 * scale, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), mushCapMat);
    cap.position.set(Math.cos(ang) * r, 0.22 * scale, Math.sin(ang) * r);
    group.add(cap);
    glowMushrooms.push(cap);
  }
  disposables.push(mushCapMat, mushStemMat);

  // Fireflies (drifting glow points).
  const fireflyCount = 70;
  const fGeo = new THREE.BufferGeometry();
  const fpos = new Float32Array(fireflyCount * 3);
  const fPhase = [];
  for (let i = 0; i < fireflyCount; i++) {
    const ang = Math.random() * Math.PI * 2;
    const r = 1 + Math.random() * 12;
    fpos[i * 3] = Math.cos(ang) * r;
    fpos[i * 3 + 1] = 0.5 + Math.random() * 3;
    fpos[i * 3 + 2] = Math.sin(ang) * r;
    fPhase.push(Math.random() * Math.PI * 2);
  }
  fGeo.setAttribute('position', new THREE.BufferAttribute(fpos, 3));
  const fMat = new THREE.PointsMaterial({
    map: lanternGlow(THREE, '#ffe98a'), color: 0xffe98a, size: 0.22,
    transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const fireflies = new THREE.Points(fGeo, fMat);
  group.add(fireflies);
  disposables.push(fGeo, fMat, fMat.map);

  // Ground mist (soft translucent planes).
  const mistMat = new THREE.MeshBasicMaterial({
    map: lanternGlow(THREE, '#cfe8dc'), transparent: true, opacity: 0.16, depthWrite: false,
  });
  const mists = [];
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(10, 5), mistMat);
    m.position.set(-6 + i * 4, 0.5, -3 + (i % 2) * 5);
    m.rotation.x = -Math.PI / 2.6;
    group.add(m);
    mists.push(m);
  }
  disposables.push(mistMat);

  // Hanging lantern lights (emissive, cheap).
  const lanternMat = new THREE.MeshBasicMaterial({ color: 0xffd97a });
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    const r = 6.5 + (i % 2) * 2;
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), lanternMat);
    lantern.position.set(Math.cos(ang) * r, 2.4 + (i % 3) * 0.4, Math.sin(ang) * r);
    group.add(lantern);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: lanternGlow(THREE, '#ffd97a'), transparent: true, opacity: 0.55, depthWrite: false,
    }));
    glow.scale.set(1.4, 1.4, 1);
    glow.position.copy(lantern.position);
    group.add(glow);
    disposables.push(glow.material, glow.material.map);
  }
  disposables.push(lanternMat);

  const update = (t, dt) => {
    const pos = fGeo.getAttribute('position');
    for (let i = 0; i < fireflyCount; i++) {
      pos.array[i * 3] += Math.sin(t * 0.7 + fPhase[i]) * 0.0035;
      pos.array[i * 3 + 1] += Math.cos(t * 0.9 + fPhase[i] * 2) * 0.0028;
      pos.array[i * 3 + 2] += Math.cos(t * 0.6 + fPhase[i]) * 0.0035;
    }
    pos.needsUpdate = true;
    fMat.opacity = 0.75 + Math.sin(t * 1.8) * 0.15;
    for (const m of glowMushrooms) {
      m.material.emissiveIntensity = 0.55 + Math.sin(t * 2 + m.position.x) * 0.25;
    }
    for (let i = 0; i < mists.length; i++) {
      mists[i].position.x = -7 + ((t * 0.18 + i * 4) % 16);
    }
  };

  return { update, disposables };
}
