/**
 * World 2 — Underwater Adventure (spec §11).
 * Coral, aquatic plants, bubbles, rocks, fish, water-inspired lighting.
 */

function coralCluster(group, THREE, x, z, palette) {
  const g = new THREE.Group();
  const n = 3 + Math.floor(Math.random() * 3);
  for (let i = 0; i < n; i++) {
    const color = palette[Math.floor(Math.random() * palette.length)];
    const h = 0.5 + Math.random() * 1.2;
    const branches = 2 + Math.floor(Math.random() * 3);
    for (let b = 0; b < branches; b++) {
      const arm = new THREE.Mesh(
        new THREE.ConeGeometry(0.06 + Math.random() * 0.05, h, 6),
        new THREE.MeshLambertMaterial({ color })
      );
      const ang = (b / branches) * Math.PI * 2 + Math.random() * 0.5;
      arm.position.set(Math.cos(ang) * 0.12, h / 2, Math.sin(ang) * 0.12);
      arm.rotation.z = (Math.random() - 0.5) * 0.5;
      arm.rotation.x = (Math.random() - 0.5) * 0.5;
      arm.castShadow = true;
      g.add(arm);
    }
  }
  g.position.set(x, 0, z);
  group.add(g);
}

function fishTexture(THREE, body, fin) {
  const c = document.createElement('canvas');
  c.width = 96; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.ellipse(48, 32, 30, 18, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = fin;
  ctx.beginPath();
  ctx.moveTo(78, 32);
  ctx.lineTo(96, 18);
  ctx.lineTo(96, 46);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(48, 12, 12, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1f2937';
  ctx.beginPath();
  ctx.arc(30, 28, 3.4, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export async function buildUnderwater(group, manifest, { THREE }) {
  const disposables = [];

  // Sandy floor.
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(16, 40),
    new THREE.MeshLambertMaterial({ color: 0xd9c38a })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);
  disposables.push(ground.geometry, ground.material);

  // Dunes for depth.
  for (let i = 0; i < 6; i++) {
    const dune = new THREE.Mesh(
      new THREE.SphereGeometry(1.2 + Math.random() * 1.4, 10, 6),
      new THREE.MeshLambertMaterial({ color: 0xcbb27e })
    );
    dune.scale.y = 0.25;
    const ang = Math.random() * Math.PI * 2;
    const r = 6 + Math.random() * 8;
    dune.position.set(Math.cos(ang) * r, 0, Math.sin(ang) * r);
    group.add(dune);
    disposables.push(dune.geometry, dune.material);
  }

  // Corals.
  const coralPalettes = [[0xff6f91, 0xffa26b], [0xb388ff, 0x7c6ff0], [0x2ec4b6, 0x40c9a2], [0xff8a5c, 0xffb56b]];
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2 + Math.random() * 0.4;
    const r = 4.5 + Math.random() * 7;
    coralCluster(group, THREE, Math.cos(ang) * r, Math.sin(ang) * r, coralPalettes[i % coralPalettes.length]);
  }

  // Seaweed (animated sway).
  const seaweed = [];
  const weedMat = new THREE.MeshLambertMaterial({ color: 0x2f9e6e });
  for (let i = 0; i < 14; i++) {
    const blade = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 1.2 + Math.random() * 0.9, 4, 6), weedMat);
    const ang = Math.random() * Math.PI * 2;
    const r = 2.5 + Math.random() * 9;
    blade.position.set(Math.cos(ang) * r, blade.geometry.parameters.length / 2 + 0.4, Math.sin(ang) * r);
    group.add(blade);
    seaweed.push({ blade, phase: Math.random() * Math.PI * 2 });
  }
  disposables.push(weedMat);

  // Rocks.
  const rockMat = new THREE.MeshLambertMaterial({ color: 0x8d99ae });
  for (let i = 0; i < 8; i++) {
    const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3 + Math.random() * 0.5, 0), rockMat);
    const ang = Math.random() * Math.PI * 2;
    const r = 3 + Math.random() * 9;
    rock.position.set(Math.cos(ang) * r, 0.15, Math.sin(ang) * r);
    rock.rotation.set(Math.random(), Math.random(), Math.random());
    group.add(rock);
  }
  disposables.push(rockMat);

  // Bubbles (rising, wrapping).
  const bubbleCount = 60;
  const bubbleGeo = new THREE.BufferGeometry();
  const bpos = new Float32Array(bubbleCount * 3);
  const bSpeed = [];
  for (let i = 0; i < bubbleCount; i++) {
    bpos[i * 3] = (Math.random() - 0.5) * 20;
    bpos[i * 3 + 1] = Math.random() * 9;
    bpos[i * 3 + 2] = (Math.random() - 0.5) * 16;
    bSpeed.push(0.3 + Math.random() * 0.7);
  }
  bubbleGeo.setAttribute('position', new THREE.BufferAttribute(bpos, 3));
  const bubbleMat = new THREE.PointsMaterial({ color: 0xbfe9ff, size: 0.14, transparent: true, opacity: 0.75, depthWrite: false });
  const bubbles = new THREE.Points(bubbleGeo, bubbleMat);
  group.add(bubbles);
  disposables.push(bubbleGeo, bubbleMat);

  // Fish (2D sprites circling — matches the product's 2D character approach).
  const fish = [];
  const combos = [['#ff8a5c', '#ffc93c'], ['#5cc9ff', '#2ec4b6'], ['#ffd166', '#ff6b6b'], ['#c3a6ff', '#8ad6ff']];
  for (let i = 0; i < 6; i++) {
    const [body, fin] = combos[i % combos.length];
    const mat = new THREE.SpriteMaterial({ map: fishTexture(THREE, body, fin), transparent: true, depthWrite: false });
    const s = new THREE.Sprite(mat);
    s.scale.set(0.85, 0.55, 1);
    group.add(s);
    fish.push({ s, phase: i * 1.05, radius: 4 + i * 1.3, height: 1.6 + i * 0.5, speed: 0.35 + (i % 3) * 0.12 });
    disposables.push(mat, mat.map);
  }

  // Caustic-ish light rays.
  const rayMat = new THREE.MeshBasicMaterial({ color: 0xaee6ff, transparent: true, opacity: 0.10, depthWrite: false, side: THREE.DoubleSide });
  for (let i = 0; i < 5; i++) {
    const ray = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 10), rayMat);
    ray.position.set(-6 + i * 3, 4.6, -3);
    ray.rotation.z = 0.22;
    ray.rotation.y = Math.PI / 6;
    group.add(ray);
  }
  disposables.push(rayMat);

  const update = (t, dt) => {
    const pos = bubbleGeo.getAttribute('position');
    for (let i = 0; i < bubbleCount; i++) {
      let y = pos.array[i * 3 + 1] + bSpeed[i] * dt;
      if (y > 9) y = 0;
      pos.array[i * 3 + 1] = y;
      pos.array[i * 3] += Math.sin(t * 2 + i) * 0.002;
    }
    pos.needsUpdate = true;
    for (const w of seaweed) {
      w.blade.rotation.z = Math.sin(t * 1.2 + w.phase) * 0.14;
    }
    for (const f of fish) {
      const a = t * f.speed + f.phase;
      f.s.position.set(Math.cos(a) * f.radius, f.height + Math.sin(t * 1.6 + f.phase) * 0.3, Math.sin(a) * f.radius * 0.65);
      f.s.material.rotation = Math.sin(a) * 0.15;
    }
  };

  return { update, disposables };
}
