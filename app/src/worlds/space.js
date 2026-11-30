/**
 * World 3 — Outer Space (spec §11).
 * Stars, planets, nebulae, asteroids. Characters float and orbit.
 */

function starTexture(THREE) {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.8)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function nebulaTexture(THREE, color) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, color + 'cc');
  g.addColorStop(0.5, color + '55');
  g.addColorStop(1, color + '00');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(128, 128, 128, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export async function buildSpace(group, manifest, { THREE }) {
  const disposables = [];

  // Starfield (2 layers for depth).
  for (const [{ count, radius, size }, layer] of [
    [{ count: 700, radius: 40, size: 0.5 }, 0],
    [{ count: 250, radius: 26, size: 0.8 }, 1],
  ]) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = Math.abs(radius * Math.cos(phi)) * 0.9 + 0.5;
      pos[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      map: starTexture(THREE), size, transparent: true, opacity: layer ? 1 : 0.7,
      depthWrite: false, sizeAttenuation: true,
    });
    const stars = new THREE.Points(geo, mat);
    group.add(stars);
    disposables.push(geo, mat, mat.map);
  }

  // Planets.
  const planets = [];
  const defs = [
    { r: 1.5, color: 0xffb56b, pos: [-7, 4.5, -9], ring: true },
    { r: 1.0, color: 0x7c6ff0, pos: [8, 3.2, -7], ring: false },
    { r: 0.7, color: 0x2ec4b6, pos: [5, 6.4, -11], ring: true },
    { r: 0.55, color: 0xff6b6b, pos: [-4, 6.8, -8], ring: false },
  ];
  for (const d of defs) {
    const planet = new THREE.Mesh(
      new THREE.SphereGeometry(d.r, 20, 16),
      new THREE.MeshLambertMaterial({ color: d.color })
    );
    planet.position.set(...d.pos);
    group.add(planet);
    planets.push(planet);
    disposables.push(planet.geometry, planet.material);
    if (d.ring) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(d.r * 1.35, d.r * 1.75, 40),
        new THREE.MeshBasicMaterial({ color: d.color, transparent: true, opacity: 0.4, side: THREE.DoubleSide })
      );
      ring.position.copy(planet.position);
      ring.rotation.x = Math.PI / 2.3;
      group.add(ring);
      disposables.push(ring.geometry, ring.material);
    }
  }

  // Nebulae (large soft glow sprites).
  const nebColors = ['#5b5fe9', '#ff6b6b', '#2ec4b6'];
  for (let i = 0; i < 3; i++) {
    const mat = new THREE.SpriteMaterial({
      map: nebulaTexture(THREE, nebColors[i]), transparent: true, opacity: 0.4, depthWrite: false,
    });
    const s = new THREE.Sprite(mat);
    s.scale.set(14, 14, 1);
    s.position.set(-12 + i * 11, 7 + i * 1.6, -16);
    group.add(s);
    disposables.push(mat, mat.map);
  }

  // Asteroids (drifting, rotating).
  const asteroids = [];
  const aMat = new THREE.MeshLambertMaterial({ color: 0x9aa0ab });
  for (let i = 0; i < 9; i++) {
    const a = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22 + Math.random() * 0.4, 0), aMat);
    const ang = Math.random() * Math.PI * 2;
    const r = 3.5 + Math.random() * 6;
    a.position.set(Math.cos(ang) * r, 0.8 + Math.random() * 3.4, Math.sin(ang) * r * 0.7);
    a.userData.spin = new THREE.Vector3(Math.random() * 0.8, Math.random() * 0.8, Math.random() * 0.8);
    group.add(a);
    asteroids.push(a);
  }
  disposables.push(aMat);

  // Shooting star timer.
  let shoot = null;
  let nextShoot = 3;

  const update = (t, dt) => {
    for (const p of planets) p.rotation.y += dt * 0.15;
    for (const a of asteroids) {
      a.rotation.x += a.userData.spin.x * dt;
      a.rotation.y += a.userData.spin.y * dt;
      a.position.y += Math.sin(t * 0.6 + a.position.x) * 0.0012;
    }
    // Shooting star every ~6s.
    nextShoot -= dt;
    if (nextShoot <= 0 && !shoot) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1.6, 0.5, 0]), 3));
      const mat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
      const line = new THREE.Line(geo, mat);
      line.position.set(-8 + Math.random() * 10, 8.5, -10);
      group.add(line);
      shoot = { line, life: 0, geo, mat };
    }
    if (shoot) {
      shoot.life += dt;
      shoot.line.position.x += dt * 7;
      shoot.line.position.y -= dt * 2.4;
      shoot.mat.opacity = Math.max(0, 0.9 - shoot.life);
      if (shoot.life > 1) {
        group.remove(shoot.line);
        shoot.geo.dispose();
        shoot.mat.dispose();
        shoot = null;
        nextShoot = 4 + Math.random() * 5;
      }
    }
  };

  return { update, disposables };
}
