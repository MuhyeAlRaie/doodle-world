/**
 * World 1 — Magical Garden (spec §11).
 * Colorful magical garden: trees, flowers, mushrooms, butterflies, clouds.
 * Fully procedural → zero external assets, instant offline load.
 */

function tree(group, THREE, x, z, scale = 1, leaf = 0x58b368) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18 * scale, 0.26 * scale, 1.6 * scale, 7),
    new THREE.MeshLambertMaterial({ color: 0x8a5a3b })
  );
  trunk.position.y = 0.8 * scale;
  trunk.castShadow = true;
  g.add(trunk);
  const leafMat = new THREE.MeshLambertMaterial({ color: leaf });
  const blobs = [
    { p: [0, 1.9 * scale, 0], r: 0.85 * scale },
    { p: [0.5 * scale, 1.55 * scale, 0.2 * scale], r: 0.6 * scale },
    { p: [-0.45 * scale, 1.6 * scale, -0.15 * scale], r: 0.65 * scale },
  ];
  for (const b of blobs) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(b.r, 10, 8), leafMat);
    m.position.set(...b.p);
    m.castShadow = true;
    g.add(m);
  }
  g.position.set(x, 0, z);
  group.add(g);
  return g;
}

function flower(group, THREE, x, z, color) {
  const g = new THREE.Group();
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.03, 0.34, 5),
    new THREE.MeshLambertMaterial({ color: 0x3f9d4e })
  );
  stem.position.y = 0.17;
  g.add(stem);
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 8, 6),
    new THREE.MeshLambertMaterial({ color })
  );
  head.position.y = 0.38;
  head.scale.y = 0.6;
  g.add(head);
  g.position.set(x, 0, z);
  group.add(g);
  return head;
}

function mushroom(group, THREE, x, z, scale = 1) {
  const g = new THREE.Group();
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09 * scale, 0.12 * scale, 0.3 * scale, 8),
    new THREE.MeshLambertMaterial({ color: 0xfff2dd })
  );
  stem.position.y = 0.15 * scale;
  g.add(stem);
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.2 * scale, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0xe34f4f })
  );
  cap.position.y = 0.3 * scale;
  g.add(cap);
  g.position.set(x, 0, z);
  group.add(g);
}

function butterflyTexture(THREE, color) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(20, 30, 14, 20, 0.4, 0, Math.PI * 2);
  ctx.ellipse(44, 30, 14, 20, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#3a2b4f';
  ctx.fillRect(30, 18, 4, 28);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export async function buildGarden(group, manifest, { THREE }) {
  const disposables = [];

  // Ground.
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(16, 40),
    new THREE.MeshLambertMaterial({ color: 0x7ec850 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);
  disposables.push(ground.geometry, ground.material);

  // A soft winding path.
  const path = new THREE.Mesh(
    new THREE.CircleGeometry(15.9, 40, 0, Math.PI * 2),
    new THREE.MeshLambertMaterial({ color: 0xe8cf9a, transparent: true, opacity: 0.25 })
  );
  path.rotation.x = -Math.PI / 2;
  path.position.y = 0.01;
  path.scale.set(0.35, 1, 1);
  group.add(path);
  disposables.push(path.geometry, path.material);

  // Trees around the border.
  const leafColors = [0x58b368, 0x6fc27b, 0x4aa15c, 0x8fd16a];
  const trees = [];
  let ci = 0;
  for (let i = 0; i < 10; i++) {
    const ang = (i / 10) * Math.PI * 2 + 0.35;
    const r = 10.5 + (i % 3) * 1.6;
    trees.push(tree(group, THREE, Math.cos(ang) * r, Math.sin(ang) * r, 0.9 + (i % 4) * 0.22, leafColors[ci++ % leafColors.length]));
  }

  // Flowers scattered in the playable area.
  const flowerColors = [0xff6b6b, 0xffc93c, 0x5b5fe9, 0x2ec4b6, 0xff9ecb];
  const flowers = [];
  for (let i = 0; i < 26; i++) {
    const ang = Math.random() * Math.PI * 2;
    const r = 1.5 + Math.random() * 7.5;
    flowers.push(flower(group, THREE, Math.cos(ang) * r, Math.sin(ang) * r, flowerColors[i % flowerColors.length]));
  }

  // Mushrooms.
  for (let i = 0; i < 7; i++) {
    const ang = Math.random() * Math.PI * 2;
    const r = 3 + Math.random() * 8;
    mushroom(group, THREE, Math.cos(ang) * r, Math.sin(ang) * r, 0.7 + Math.random() * 0.7);
  }

  // Clouds.
  const clouds = [];
  for (let i = 0; i < 5; i++) {
    const c = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.92 });
    for (let j = 0; j < 3; j++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.7 + Math.random() * 0.5, 8, 6), mat);
      s.position.set(j * 0.9 - 0.9, Math.random() * 0.2, 0);
      c.add(s);
    }
    c.position.set(-8 + i * 4.5, 7 + Math.random() * 2, -6 - Math.random() * 4);
    group.add(c);
    clouds.push(c);
    disposables.push(mat);
  }

  // Butterflies (2D sprites — same philosophy as the characters themselves).
  const butterflies = [];
  const bColors = ['#ff8ac2', '#ffd166', '#8ad6ff', '#c3a6ff', '#ff9d7a'];
  for (let i = 0; i < 5; i++) {
    const mat = new THREE.SpriteMaterial({ map: butterflyTexture(THREE, bColors[i]), transparent: true, depthWrite: false });
    const s = new THREE.Sprite(mat);
    s.scale.set(0.5, 0.5, 1);
    group.add(s);
    butterflies.push({ s, phase: i * 1.3, radius: 2.5 + i * 1.1, height: 1.4 + i * 0.35 });
    disposables.push(mat, mat.map);
  }

  let t0 = 0;
  const update = (t) => {
    t0 = t;
    for (const b of butterflies) {
      const a = t * 0.5 + b.phase;
      b.s.position.set(Math.cos(a) * b.radius, b.height + Math.sin(t * 2.2 + b.phase) * 0.25, Math.sin(a * 1.3) * b.radius * 0.7);
    }
    for (let i = 0; i < clouds.length; i++) {
      clouds[i].position.x = -10 + ((t * 0.25 + i * 4.5) % 22);
    }
    for (let i = 0; i < flowers.length; i++) {
      flowers[i].scale.y = 0.6 + Math.sin(t * 1.4 + i) * 0.05;
    }
  };

  return { update, disposables };
}
