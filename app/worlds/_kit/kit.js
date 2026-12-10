/**
 * Doodle World — shared scene kit (v2.2).
 *
 * Small building blocks for hand-made HTML worlds (worlds/<id>/scene.html), so each
 * world stays light: painted canvas textures, soft lights + shadows, sky domes,
 * clouds, trees, lamps, bunting, signs with Arabic text, particles, water…
 *
 *   import * as THREE from 'three';
 *   import { makeKit } from '../_kit/kit.js';
 *   const K = makeKit(THREE, { seed: 7 });
 *   …
 *   function animate(){ requestAnimationFrame(animate); K.update(clock.getElapsedTime()); renderer.render(scene,camera); }
 *
 * Rules (so the same file runs inside the app AND alone in a browser):
 *   - this file never imports three: the scene passes its THREE in
 *   - it never touches document.body, window events or requestAnimationFrame
 *     (only document.createElement('canvas') for textures)
 *   - on weak devices the app sets window.DW_QUALITY = { tier, particles } → K.q (0.4…1)
 */

export function makeKit(THREE, { seed = 7 } = {}) {
  const K = {};
  const frames = [];
  K.q = Math.max(0.3, Math.min(1, (typeof window !== 'undefined' && window.DW_QUALITY?.particles) || 1));
  K.low = (typeof window !== 'undefined' && window.DW_QUALITY?.tier) === 'low';

  /* ------------------------------------------------------------ random */
  let _s = seed;
  K.rnd = () => { _s = (_s * 16807) % 2147483647; return _s / 2147483647; };
  K.rr = (a, b) => a + K.rnd() * (b - a);
  K.pick = (a) => a[Math.floor(K.rnd() * a.length)];
  K.onFrame = (fn) => { frames.push(fn); return fn; };
  K.update = (t, dt = 1 / 60) => { for (const f of frames) f(t, dt); };

  /* ----------------------------------------------------------- canvas */
  K.canvas = (w, h, draw) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    return c;
  };
  K.tex = (w, h, draw, repeat = null) => {
    const t = new THREE.CanvasTexture(K.canvas(w, h, draw));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
    return t;
  };
  K.roundRect = (ctx, x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };
  K.FONT = '"Baloo Bhaijaan 2","Marhey","Baloo 2","Segoe UI",Tahoma,Arial,sans-serif';
  /** Soft round blob texture (for glows, particles, contact shadows). */
  const _blobs = {};
  K.blob = (color = '255,255,255', hard = 0.15) => {
    const key = color + hard;
    if (_blobs[key]) return _blobs[key];
    return (_blobs[key] = K.tex(64, 64, (ctx) => {
      const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, `rgba(${color},1)`);
      g.addColorStop(hard, `rgba(${color},0.9)`);
      g.addColorStop(1, `rgba(${color},0)`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    }));
  };

  /* --------------------------------------------------------- materials */
  const _mats = new Map();
  /** Cached standard material. opts: rough, metal, emissive, ei (emissive intensity), map, transparent, opacity, side, flat */
  K.mat = (color, o = {}) => {
    const key = color + JSON.stringify(o, (k, v) => (v && v.isTexture ? v.uuid : v));
    if (!o.map && _mats.has(key)) return _mats.get(key);
    const m = new THREE.MeshStandardMaterial({
      color, roughness: o.rough ?? 0.82, metalness: o.metal ?? 0,
      emissive: o.emissive ?? 0x000000, emissiveIntensity: o.ei ?? 1,
      map: o.map || null, transparent: !!o.transparent, opacity: o.opacity ?? 1,
      side: o.side ?? THREE.FrontSide, flatShading: !!o.flat,
    });
    if (o.depthWrite === false) m.depthWrite = false;
    if (!o.map) _mats.set(key, m);
    return m;
  };
  /** Unlit glowing material (windows, bulbs, lanterns). */
  K.glow = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, toneMapped: false });

  /* -------------------------------------------------------- placement */
  K.place = (obj, o = {}) => {
    if (o.x !== undefined || o.y !== undefined || o.z !== undefined) obj.position.set(o.x ?? 0, o.y ?? 0, o.z ?? 0);
    if (o.rx) obj.rotation.x = o.rx;
    if (o.ry) obj.rotation.y = o.ry;
    if (o.rz) obj.rotation.z = o.rz;
    if (o.s !== undefined) (Array.isArray(o.s) ? obj.scale.set(...o.s) : obj.scale.setScalar(o.s));
    if (o.name) obj.name = o.name;
    if (o.cast !== false && obj.isMesh) obj.castShadow = true;
    if (o.receive !== false && obj.isMesh) obj.receiveShadow = true;
    if (o.parent) o.parent.add(obj);
    return obj;
  };
  K.mesh = (geo, mat, o = {}) => K.place(new THREE.Mesh(geo, mat), o);
  K.group = (o = {}) => K.place(new THREE.Group(), o);
  K.box = (w, h, d, mat, o = {}) => K.mesh(new THREE.BoxGeometry(w, h, d), mat, o);
  /** Box standing on its base (y = bottom). */
  K.block = (w, h, d, mat, o = {}) => { const m = K.box(w, h, d, mat, o); m.geometry.translate(0, h / 2, 0); return m; };
  K.cyl = (rt, rb, h, mat, o = {}, seg = 16) => { const m = K.mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat, o); if (o.base) m.geometry.translate(0, h / 2, 0); return m; };
  K.ball = (r, mat, o = {}, seg = 18) => K.mesh(new THREE.SphereGeometry(r, seg, Math.max(8, seg * 0.7 | 0)), mat, o);
  K.cone = (r, h, mat, o = {}, seg = 16) => { const m = K.mesh(new THREE.ConeGeometry(r, h, seg), mat, o); if (o.base) m.geometry.translate(0, h / 2, 0); return m; };
  K.torus = (r, tube, mat, o = {}, arc = Math.PI * 2) => K.mesh(new THREE.TorusGeometry(r, tube, 10, 28, arc), mat, o);
  /** Rounded box (pillowy cartoon shapes) — cheap: box + bevel via ExtrudeGeometry. */
  K.rbox = (w, h, d, r, mat, o = {}) => {
    const s = new THREE.Shape();
    const x = -w / 2, y = 0;
    r = Math.min(r, w / 2, h / 2);
    s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: Math.min(r * 0.5, 0.06), bevelThickness: Math.min(r * 0.5, 0.06), bevelSegments: 2, curveSegments: 6 });
    g.translate(0, 0, -d / 2);
    return K.mesh(g, mat, o);
  };

  /* ------------------------------------------------------------ lights */
  /**
   * Hemisphere + sun with soft shadows sized to the play area.
   * o: { sky, ground, hemi, sun, sunI, sunPos:[x,y,z], area, ambient }
   */
  K.lights = (scene, o = {}) => {
    const hemi = new THREE.HemisphereLight(o.sky ?? 0xcfe8ff, o.ground ?? 0x6b5a3e, o.hemi ?? 0.9);
    scene.add(hemi);
    if (o.ambient) scene.add(new THREE.AmbientLight(o.ambientColor ?? 0xffffff, o.ambient));
    const sun = new THREE.DirectionalLight(o.sun ?? 0xfff1d6, o.sunI ?? 2.2);
    const p = o.sunPos || [12, 22, 14];
    sun.position.set(p[0], p[1], p[2]);
    sun.target.position.set(o.target?.[0] ?? 0, 0, o.target?.[2] ?? 2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const a = o.area ?? 22;
    Object.assign(sun.shadow.camera, { left: -a, right: a, top: a, bottom: -a, near: 1, far: 90 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    scene.add(sun, sun.target);
    return { hemi, sun };
  };

  /* --------------------------------------------------------------- sky */
  /** Big gradient dome. stops = [[0,'#top'], [0.5,'#mid'], [1,'#horizon']] top → horizon. o: { stars, sun:{x,y,r,color}, clouds } */
  K.sky = (scene, stops, o = {}) => {
    const tex = K.tex(64, 512, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      for (const [k, c] of stops) g.addColorStop(k, c);
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    });
    const m = new THREE.Mesh(new THREE.SphereGeometry(o.r ?? 180, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.62),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: o.toneMapped ?? true }));
    m.name = 'sky';
    m.renderOrder = -10;
    scene.add(m);
    if (o.stars) {
      const n = Math.round(o.stars * K.q);
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const th = K.rnd() * Math.PI * 2, ph = K.rr(0.05, 1.1), r = 160;
        pos.set([Math.cos(th) * Math.cos(ph) * r, Math.sin(ph) * r * 0.9 + 4, Math.sin(th) * Math.cos(ph) * r - 30], i * 3);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pm = new THREE.PointsMaterial({ map: K.blob('255,255,240', 0.25), size: 1.4, transparent: true, depthWrite: false, fog: false, color: 0xfff6d8 });
      const pts = new THREE.Points(g, pm); pts.name = 'stars'; scene.add(pts);
      K.onFrame((t) => { pm.opacity = 0.75 + Math.sin(t * 1.3) * 0.2; });
    }
    return m;
  };

  /** A painted disc (sun / moon) far away, always facing the camera. */
  K.disc = (scene, { x = 0, y = 40, z = -150, r = 10, color = '#fff4c2', halo = '255,230,150', crescent = false } = {}) => {
    const tex = K.tex(256, 256, (ctx) => {
      const g = ctx.createRadialGradient(128, 128, 30, 128, 128, 128);
      g.addColorStop(0, `rgba(${halo},0.55)`); g.addColorStop(1, `rgba(${halo},0)`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(128, 128, 52, 0, Math.PI * 2); ctx.fill();
      if (crescent) { ctx.globalCompositeOperation = 'destination-out'; ctx.beginPath(); ctx.arc(150, 112, 46, 0, Math.PI * 2); ctx.fill(); }
    });
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, fog: false, depthWrite: false, toneMapped: false }));
    s.scale.set(r * 2.5, r * 2.5, 1); s.position.set(x, y, z); s.renderOrder = -9;
    scene.add(s);
    return s;
  };

  /** Puffy cartoon clouds that drift slowly. */
  K.clouds = (scene, n = 7, o = {}) => {
    const mat = K.mat(o.color ?? 0xffffff, { rough: 1, emissive: o.emissive ?? 0xffffff, ei: o.ei ?? 0.25 });
    const list = [];
    for (let i = 0; i < n; i++) {
      const g = K.group({ x: K.rr(-70, 70), y: K.rr(o.y?.[0] ?? 22, o.y?.[1] ?? 34), z: K.rr(o.z?.[0] ?? -110, o.z?.[1] ?? -60) });
      const parts = 4 + Math.floor(K.rnd() * 3);
      for (let j = 0; j < parts; j++) {
        const r = K.rr(2.2, 4.2);
        K.ball(r, mat, { x: (j - parts / 2) * 2.6 + K.rr(-0.6, 0.6), y: K.rr(-0.4, 1.4) * (j % 2 ? 1 : 0.5), z: K.rr(-1, 1), cast: false, receive: false, s: [1, 0.72, 0.8], parent: g }, 12);
      }
      g.scale.setScalar(K.rr(0.8, 1.5));
      g.traverse((m) => { if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; } });
      scene.add(g);
      list.push({ g, v: K.rr(0.3, 0.8) });
    }
    K.onFrame((t, dt) => { for (const c of list) { c.g.position.x += c.v * dt; if (c.g.position.x > 90) c.g.position.x = -90; } });
    return list;
  };

  /** Rolling hills ring on the horizon (silhouettes). */
  K.hills = (scene, { colors = ['#7fbf6a', '#5ea35a'], z = -70, y = 0, count = 9, height = [8, 16], spread = 160 } = {}) => {
    const g = K.group({ name: 'hills' });
    colors.forEach((c, layer) => {
      const m = K.mat(c, { rough: 1 });
      for (let i = 0; i < count; i++) {
        const r = K.rr(height[0], height[1]) * (1 - layer * 0.15);
        const h = K.ball(r, m, { x: -spread / 2 + (i + K.rnd() * 0.6) * (spread / count), y: y - r * 0.55, z: z + layer * 12 + K.rr(-4, 4), cast: false, s: [1.9, 1, 1] }, 20);
        g.add(h);
      }
    });
    scene.add(g);
    return g;
  };

  /* ------------------------------------------------------------ ground */
  /** Painted ground plane. draw(ctx,w,h) paints a top view (top of canvas = far = -z). */
  K.ground = (scene, { w = 120, d = 100, cx = 0, cz = 0, res = 1024, draw, color = '#ffffff', name = 'ground' } = {}) => {
    const tex = K.tex(res, Math.round(res * d / w), draw);
    const m = K.mesh(new THREE.PlaneGeometry(w, d), K.mat(color, { map: tex, rough: 0.95 }), { rx: -Math.PI / 2, x: cx, y: 0, z: cz, cast: false, name });
    scene.add(m);
    return m;
  };
  /** Helper: world (x,z) → canvas pixel for a ground made with K.ground. */
  K.g2c = ({ w = 120, d = 100, cx = 0, cz = 0, res = 1024 }) => {
    const ch = Math.round(res * d / w);
    return (x, z) => [((x - cx) / w + 0.5) * res, ((z - cz) / d + 0.5) * ch];
  };
  K.speckle = (ctx, w, h, n, colors, rMin = 1, rMax = 4, yFrom = 0) => {
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = K.pick(colors);
      ctx.beginPath();
      ctx.ellipse(K.rnd() * w, yFrom * h + K.rnd() * h * (1 - yFrom), K.rr(rMin, rMax), K.rr(rMin, rMax) * 0.6, K.rnd() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  /** Contact shadow under an object (cheap, also when real shadows are off). */
  K.contact = (parent, x, z, r = 1, opacity = 0.35, y = 0.02) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), new THREE.MeshBasicMaterial({ map: K.blob('0,0,0', 0.2), transparent: true, opacity, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.renderOrder = 1;
    parent.add(m);
    return m;
  };

  /* ------------------------------------------------------------ nature */
  K.tree = (parent, x, z, s = 1, o = {}) => {
    const g = K.group({ x, y: 0, z, s, name: o.name, parent });
    const trunk = K.mat(o.trunk ?? 0x8a5a36);
    K.cyl(0.18, 0.26, 1.8, trunk, { y: 0.9, parent: g }, 8);
    const leaf = o.leaves ?? [0x5cb85c, 0x4aa64f, 0x6fcf63];
    const blobs = o.blobs ?? [[0, 2.5, 0, 1.25], [-0.7, 2.1, 0.2, 0.9], [0.75, 2.2, -0.1, 0.95], [0.1, 3.2, 0.1, 0.9]];
    blobs.forEach(([bx, by, bz, r], i) => K.ball(r, K.mat(leaf[i % leaf.length], { rough: 0.9 }), { x: bx, y: by, z: bz, parent: g }, 14));
    if (o.fruit) for (let i = 0; i < 7; i++) {
      const a = K.rnd() * Math.PI * 2;
      K.ball(0.13, K.mat(o.fruit, { rough: 0.5 }), { x: Math.cos(a) * 1.05, y: K.rr(2.0, 3.1), z: Math.sin(a) * 1.05 + 0.3, parent: g }, 8);
    }
    K.contact(parent, x, z, 1.6 * s, 0.25);
    if (o.sway !== false) { const ph = K.rnd() * 6; K.onFrame((t) => { g.rotation.z = Math.sin(t * 0.8 + ph) * 0.015; }); }
    return g;
  };
  K.pine = (parent, x, z, s = 1, o = {}) => {
    const g = K.group({ x, z, s, parent, name: o.name });
    K.cyl(0.15, 0.22, 1, K.mat(o.trunk ?? 0x6d4528), { y: 0.5, parent: g }, 8);
    const c = o.color ?? 0x2f7d4f;
    [[1.6, 1.6, 1.4], [1.3, 1.5, 2.3], [0.95, 1.3, 3.1], [0.6, 1.0, 3.8]].forEach(([r, h, y]) => K.cone(r, h, K.mat(c), { y, parent: g }, 10));
    if (o.snow) [[1.62, 0.25, 0.9], [1.3, 0.25, 1.75]].forEach(([r, h, y]) => K.cone(r * 0.9, h, K.mat(0xffffff), { y: y + 0.6, parent: g }, 10));
    return g;
  };
  K.palm = (parent, x, z, s = 1, o = {}) => {
    const g = K.group({ x, z, s, parent, name: o.name });
    const bark = K.mat(o.trunk ?? 0xa47548);
    const lean = o.lean ?? K.rr(-0.25, 0.25);
    let px = 0;
    for (let i = 0; i < 7; i++) { px += lean * 0.22; K.cyl(0.17 - i * 0.012, 0.2 - i * 0.012, 0.62, bark, { x: px, y: 0.3 + i * 0.58, rz: -lean * 0.3, parent: g }, 8); }
    const top = K.group({ x: px, y: 4.3, parent: g });
    const leafM = K.mat(o.leaves ?? 0x3e9e4f, { side: THREE.DoubleSide });
    for (let i = 0; i < 7; i++) {
      const leaf = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.55, 6, 1), leafM);
      const p = leaf.geometry.attributes.position;
      for (let v = 0; v < p.count; v++) { const lx = p.getX(v) + 1.3; p.setY(v, p.getY(v) * (1 - lx / 2.8)); p.setZ(v, -lx * lx * 0.17); }
      leaf.geometry.translate(1.3, 0, 0);
      leaf.geometry.computeVertexNormals();
      leaf.castShadow = true;
      leaf.rotation.set(-0.35, (i / 7) * Math.PI * 2, 0, 'YXZ');
      top.add(leaf);
    }
    for (let i = 0; i < 3; i++) K.ball(0.16, K.mat(0x6b4a2b), { x: Math.cos(i * 2) * 0.22, y: -0.2, z: Math.sin(i * 2) * 0.22, parent: top }, 8);
    const ph = K.rnd() * 6;
    K.onFrame((t) => { top.rotation.z = Math.sin(t * 1.1 + ph) * 0.05; top.rotation.x = Math.cos(t * 0.9 + ph) * 0.04; });
    K.contact(parent, x + px, z, 1.4 * s, 0.22);
    return g;
  };
  K.bush = (parent, x, z, s = 1, color = 0x4f9e4a, o = {}) => {
    const g = K.group({ x, z, s, parent, name: o.name });
    const m = K.mat(color, { rough: 0.95 });
    [[0, 0.45, 0, 0.6], [-0.5, 0.35, 0.1, 0.45], [0.5, 0.35, -0.05, 0.48]].forEach(([bx, by, bz, r]) => K.ball(r, m, { x: bx, y: by, z: bz, parent: g }, 12));
    if (o.flowers) for (let i = 0; i < 6; i++) K.ball(0.08, K.mat(o.flowers), { x: K.rr(-0.8, 0.8), y: K.rr(0.5, 0.9), z: K.rr(0.1, 0.5), parent: g, cast: false }, 6);
    return g;
  };
  K.rock = (parent, x, z, s = 1, color = 0x9a9387) => {
    const m = K.mesh(new THREE.DodecahedronGeometry(0.7, 0), K.mat(color, { flat: true, rough: 1 }), { x, y: 0.25 * s, z, s: [s * K.rr(0.9, 1.4), s * K.rr(0.6, 0.9), s], ry: K.rnd() * 3, parent });
    return m;
  };
  /** Instanced grass tufts / flowers in a rectangle (cheap). */
  K.tufts = (parent, { n = 200, x = [-20, 20], z = [-10, 10], color = 0x5aa84a, h = 0.35, avoid = null, flowers = null } = {}) => {
    const count = Math.round(n * K.q);
    const geo = new THREE.ConeGeometry(0.07, h, 4); geo.translate(0, h / 2, 0);
    const im = new THREE.InstancedMesh(geo, K.mat(color, { rough: 1 }), count * 3);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    let k = 0;
    for (let i = 0; i < count; i++) {
      const cx = K.rr(x[0], x[1]), cz = K.rr(z[0], z[1]);
      if (avoid && avoid(cx, cz)) continue;
      for (let j = 0; j < 3; j++) {
        e.set(K.rr(-0.35, 0.35), K.rnd() * 3, K.rr(-0.35, 0.35)); q.setFromEuler(e);
        sc.setScalar(K.rr(0.7, 1.3)); p.set(cx + K.rr(-0.1, 0.1), 0, cz + K.rr(-0.1, 0.1));
        im.setMatrixAt(k++, m4.compose(p, q, sc));
      }
    }
    im.count = k;
    im.receiveShadow = true;
    parent.add(im);
    if (flowers) {
      const fg = new THREE.SphereGeometry(0.08, 6, 4);
      const fl = new THREE.InstancedMesh(fg, new THREE.MeshStandardMaterial({ roughness: 0.6 }), Math.round(count / 3));
      const col = new THREE.Color();
      let f = 0;
      for (let i = 0; i < fl.count; i++) {
        const cx = K.rr(x[0], x[1]), cz = K.rr(z[0], z[1]);
        if (avoid && avoid(cx, cz)) continue;
        fl.setMatrixAt(f, m4.makeTranslation(cx, h * 0.9, cz));
        fl.setColorAt(f++, col.set(K.pick(flowers)));
      }
      fl.count = f;
      parent.add(fl);
    }
    return im;
  };

  /* ----------------------------------------------------------- decor */
  /** Text sign as a canvas texture on a plane. o: { w, h, bg, fg, border, font, size, sub, subSize, radius, emissive } */
  K.signTex = (text, o = {}) => {
    const W = o.px ?? 512, Hh = Math.round(W * (o.h ?? 1) / (o.w ?? 3));
    return K.tex(W, Hh, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      if (o.bg !== null) {
        K.roundRect(ctx, 6, 6, w - 12, h - 12, o.radius ?? 28);
        ctx.fillStyle = o.bg ?? '#fff7e0'; ctx.fill();
        if (o.border) { ctx.lineWidth = o.borderW ?? 10; ctx.strokeStyle = o.border; ctx.stroke(); }
      }
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = o.fg ?? '#3b2a1a';
      const size = o.size ?? Math.min(h * 0.55, (w * 1.6) / Math.max(4, String(text).length));
      ctx.font = `800 ${size}px ${o.font ?? K.FONT}`;
      if (o.stroke) { ctx.lineWidth = size * 0.14; ctx.strokeStyle = o.stroke; ctx.strokeText(text, w / 2, o.sub ? h * 0.4 : h * 0.54); }
      ctx.fillText(text, w / 2, o.sub ? h * 0.4 : h * 0.54);
      if (o.sub) {
        ctx.font = `700 ${o.subSize ?? size * 0.45}px ${K.FONT}`;
        ctx.fillStyle = o.subColor ?? o.fg ?? '#3b2a1a';
        ctx.fillText(o.sub, w / 2, h * 0.76);
      }
    });
  };
  K.sign = (parent, text, o = {}) => {
    const w = o.w ?? 3, h = o.h ?? 1;
    const mat = o.glow ? new THREE.MeshBasicMaterial({ map: K.signTex(text, o), transparent: true, toneMapped: false, side: THREE.DoubleSide })
      : K.mat(0xffffff, { map: K.signTex(text, o), transparent: true, rough: 0.7, side: o.double ? THREE.DoubleSide : THREE.FrontSide });
    const m = K.mesh(new THREE.PlaneGeometry(w, h), mat, { x: o.x, y: o.y, z: o.z, ry: o.ry, rx: o.rx, name: o.name, parent, cast: false });
    return m;
  };
  /** Triangle flags on a sagging string between two points (sways). */
  K.bunting = (parent, a, b, { n = 12, colors = ['#ff5a5f', '#ffc93c', '#4cc9f0', '#7bd389', '#b388ff'], sag = 0.8, size = 0.38, name } = {}) => {
    const g = K.group({ parent, name });
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const k = i / 24;
      pts.push(new THREE.Vector3(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k - Math.sin(k * Math.PI) * sag, a[2] + (b[2] - a[2]) * k));
    }
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x5b4636 }));
    g.add(line);
    const tri = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-size / 2, 0, 0), new THREE.Vector3(size / 2, 0, 0), new THREE.Vector3(0, -size * 1.2, 0)]);
    tri.computeVertexNormals();
    const flags = [];
    for (let i = 1; i < n; i++) {
      const k = i / n;
      const f = new THREE.Mesh(tri, K.mat(colors[i % colors.length], { side: THREE.DoubleSide }));
      f.position.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k - Math.sin(k * Math.PI) * sag, a[2] + (b[2] - a[2]) * k);
      f.rotation.y = Math.atan2(b[2] - a[2], b[0] - a[0]) * -1;
      g.add(f); flags.push(f);
    }
    const ph = K.rnd() * 5;
    K.onFrame((t) => { flags.forEach((f, i) => { f.rotation.x = Math.sin(t * 2.2 + i * 0.7 + ph) * 0.25; }); });
    return g;
  };
  /** String of glowing bulbs between two points. */
  K.lightString = (parent, a, b, { n = 14, colors = [0xfff1a8, 0xffb36b, 0xff7aa8, 0x8fe3ff], sag = 0.6, r = 0.09, twinkle = true } = {}) => {
    const g = K.group({ parent });
    const pts = [];
    for (let i = 0; i <= 20; i++) {
      const k = i / 20;
      pts.push(new THREE.Vector3(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k - Math.sin(k * Math.PI) * sag, a[2] + (b[2] - a[2]) * k));
    }
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x33302a })));
    const mats = colors.map((c) => K.glow(c));
    const bulbs = [];
    const geo = new THREE.SphereGeometry(r, 8, 6);
    for (let i = 1; i < n; i++) {
      const k = i / n;
      const m = new THREE.Mesh(geo, mats[i % mats.length]);
      m.position.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k - Math.sin(k * Math.PI) * sag - r, a[2] + (b[2] - a[2]) * k);
      g.add(m); bulbs.push(m);
    }
    if (twinkle) K.onFrame((t) => { bulbs.forEach((m, i) => { m.scale.setScalar(0.8 + Math.max(0, Math.sin(t * 2.5 + i * 1.9)) * 0.45); }); });
    return g;
  };
  /** Street lamp; light=true adds a real (small) point light — use only 1–3 per scene. */
  K.lamp = (parent, x, z, o = {}) => {
    const g = K.group({ x, z, parent, name: o.name });
    const post = K.mat(o.color ?? 0x2f3442, { metal: 0.4, rough: 0.5 });
    K.cyl(0.08, 0.12, o.h ?? 3.4, post, { y: (o.h ?? 3.4) / 2, parent: g }, 8);
    K.cyl(0.25, 0.18, 0.12, post, { y: o.h ?? 3.4, parent: g }, 8);
    K.ball(0.26, K.glow(o.glow ?? 0xffe2a0), { y: (o.h ?? 3.4) + 0.3, parent: g, cast: false }, 12);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: K.blob('255,220,150', 0.1), transparent: true, opacity: o.haloOpacity ?? 0.55, depthWrite: false, toneMapped: false }));
    halo.position.y = (o.h ?? 3.4) + 0.3; halo.scale.setScalar(o.halo ?? 2.2);
    g.add(halo);
    if (o.light) {
      const pl = new THREE.PointLight(o.glow ?? 0xffd59a, o.intensity ?? 6, o.dist ?? 9, 1.6);
      pl.position.y = (o.h ?? 3.4) + 0.2;
      g.add(pl);
    }
    return g;
  };
  K.fence = (parent, a, b, { color = 0xf4f1ea, h = 0.9, gap = 0.6, name } = {}) => {
    const g = K.group({ parent, name });
    const m = K.mat(color);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(len / gap));
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    for (let i = 0; i <= n; i++) {
      const k = i / n;
      K.block(0.12, h, 0.08, m, { x: a[0] + (b[0] - a[0]) * k, z: a[1] + (b[1] - a[1]) * k, ry: -ang, parent: g });
    }
    [h * 0.35, h * 0.75].forEach((y) => K.box(len, 0.09, 0.05, m, { x: (a[0] + b[0]) / 2, y, z: (a[1] + b[1]) / 2, ry: -ang, parent: g }));
    return g;
  };
  /** Walls with painted windows: returns a group (front face toward +z). */
  K.house = (parent, x, z, { w = 4, h = 3.2, d = 3.5, wall = '#f3d9b1', roof = 0xc0504d, trim = '#8b5a3c', windows = 2, door = true, lit = false, ry = 0, roofH = 1.6, name, flat = false } = {}) => {
    const g = K.group({ x, z, ry, parent, name });
    const tex = K.tex(256, 200, (ctx, cw, ch) => {
      ctx.fillStyle = wall; ctx.fillRect(0, 0, cw, ch);
      K.speckle(ctx, cw, ch, 120, ['rgba(0,0,0,0.04)', 'rgba(255,255,255,0.08)'], 2, 6);
      const ww = 44, wh = 52;
      for (let i = 0; i < windows; i++) {
        const wx = (cw / (windows + 1)) * (i + 1) - ww / 2;
        const wy = door ? 40 : 70;
        ctx.fillStyle = trim; ctx.fillRect(wx - 5, wy - 5, ww + 10, wh + 10);
        ctx.fillStyle = lit ? '#ffd679' : '#9fd3f2'; ctx.fillRect(wx, wy, ww, wh);
        ctx.fillStyle = trim; ctx.fillRect(wx + ww / 2 - 2, wy, 4, wh); ctx.fillRect(wx, wy + wh / 2 - 2, ww, 4);
      }
      if (door) { ctx.fillStyle = trim; K.roundRect(ctx, cw / 2 - 22, ch - 78, 44, 78, 18); ctx.fill(); ctx.fillStyle = '#ffd36b'; ctx.beginPath(); ctx.arc(cw / 2 + 12, ch - 38, 4, 0, 7); ctx.fill(); }
    });
    const side = K.mat(wall);
    const front = K.mat(0xffffff, { map: tex });
    const body = K.mesh(new THREE.BoxGeometry(w, h, d), [side, side, side, side, front, side], { y: h / 2, parent: g });
    body.geometry.translate(0, 0, 0);
    if (flat) {
      K.box(w + 0.3, 0.25, d + 0.3, K.mat(roof), { y: h + 0.12, parent: g });
    } else {
      const r = K.mesh(new THREE.CylinderGeometry(0.01, Math.max(w, d) * 0.78, roofH, 4, 1), K.mat(roof, { flat: true }), { y: h + roofH / 2, ry: Math.PI / 4, parent: g });
      r.scale.set(w / Math.max(w, d) * 1.05, 1, d / Math.max(w, d) * 1.05);
    }
    if (lit) {
      const glowM = K.glow(0xffc65c, 0.18);
      K.mesh(new THREE.PlaneGeometry(w * 0.9, h * 0.8), glowM, { y: h * 0.55, z: d / 2 + 0.02, parent: g, cast: false, receive: false });
    }
    return g;
  };

  /* ------------------------------------------------------- particles */
  /**
   * Floating particles. kind: 'snow' | 'sparkle' | 'firefly' | 'confetti' | 'dust' | 'bubble' | 'leaf'
   * box: { x:[a,b], y:[a,b], z:[a,b] }
   */
  K.particles = (scene, { kind = 'sparkle', n = 120, box = { x: [-20, 20], y: [0, 12], z: [-10, 14] }, color = null, size = null } = {}) => {
    const count = Math.max(8, Math.round(n * K.q));
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos.set([K.rr(box.x[0], box.x[1]), K.rr(box.y[0], box.y[1]), K.rr(box.z[0], box.z[1])], i * 3);
      seed[i] = K.rnd() * 100;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const colorStr = { snow: '255,255,255', sparkle: '255,240,170', firefly: '220,255,140', confetti: '255,255,255', dust: '255,236,200', bubble: '210,240,255', leaf: '255,255,255' }[kind];
    const mat = new THREE.PointsMaterial({
      map: K.blob(colorStr, kind === 'bubble' ? 0.6 : 0.2), size: size ?? { snow: 0.22, sparkle: 0.18, firefly: 0.25, confetti: 0.2, dust: 0.12, bubble: 0.3, leaf: 0.25 }[kind],
      transparent: true, depthWrite: false, color: color ?? 0xffffff, toneMapped: kind === 'snow' || kind === 'dust',
      blending: kind === 'sparkle' || kind === 'firefly' ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    if (kind === 'confetti') {
      const cols = new Float32Array(count * 3); const c = new THREE.Color();
      for (let i = 0; i < count; i++) { c.set(K.pick(['#ff5a5f', '#ffc93c', '#4cc9f0', '#7bd389', '#ff8fd8'])); cols.set([c.r, c.g, c.b], i * 3); }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3)); mat.vertexColors = true;
    }
    const pts = new THREE.Points(geo, mat);
    pts.name = 'particles-' + kind;
    pts.frustumCulled = false;
    scene.add(pts);
    const fall = { snow: 0.7, confetti: 0.9, leaf: 0.6 }[kind] || 0;
    const rise = { bubble: 0.8, sparkle: 0.12, firefly: 0 }[kind] || 0;
    K.onFrame((t, dt) => {
      const a = geo.attributes.position.array;
      for (let i = 0; i < count; i++) {
        const s = seed[i];
        a[i * 3] += Math.sin(t * 0.6 + s) * 0.006;
        a[i * 3 + 1] += (rise - fall) * dt * (0.6 + (s % 1) * 0.8) + (kind === 'firefly' ? Math.sin(t * 1.3 + s) * 0.006 : 0);
        a[i * 3 + 2] += Math.cos(t * 0.5 + s) * 0.004;
        if (a[i * 3 + 1] < box.y[0]) a[i * 3 + 1] = box.y[1];
        if (a[i * 3 + 1] > box.y[1]) a[i * 3 + 1] = box.y[0];
      }
      geo.attributes.position.needsUpdate = true;
      if (kind === 'sparkle' || kind === 'firefly') mat.opacity = 0.65 + Math.sin(t * 2.1) * 0.3;
    });
    return pts;
  };

  /** Animated water plane (gentle waves via vertex shader-free CPU bob on a low-res grid). */
  K.water = (parent, { w = 20, d = 10, x = 0, z = 0, y = 0.05, color = 0x3fa9d6, deep = 0x1f6fa3, seg = 24, amp = 0.06, name = 'water', round = false, opacity = 0.92 } = {}) => {
    const geo = round ? new THREE.CircleGeometry(w / 2, seg * 2) : new THREE.PlaneGeometry(w, d, seg, Math.max(2, Math.round(seg * d / w)));
    const tex = K.tex(256, 256, (ctx, cw, ch) => {
      const g = ctx.createRadialGradient(cw / 2, ch / 2, 10, cw / 2, ch / 2, cw * 0.7);
      g.addColorStop(0, '#' + new THREE.Color(color).getHexString()); g.addColorStop(1, '#' + new THREE.Color(deep).getHexString());
      ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
      ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 3;
      for (let i = 0; i < 40; i++) { const px = K.rnd() * cw, py = K.rnd() * ch; ctx.beginPath(); ctx.arc(px, py, K.rr(6, 18), Math.PI * 1.1, Math.PI * 1.9); ctx.stroke(); }
    });
    const m = K.mesh(geo, K.mat(0xffffff, { map: tex, rough: 0.15, metal: 0.1, transparent: opacity < 1, opacity }), { rx: -Math.PI / 2, x, y, z, cast: false, name, parent });
    if (round) { m.scale.set(1, d / w, 1); }
    const p = geo.attributes.position; const base = Float32Array.from(p.array);
    K.onFrame((t) => {
      for (let i = 0; i < p.count; i++) { const vx = base[i * 3], vy = base[i * 3 + 1]; p.setZ(i, Math.sin(vx * 0.9 + t * 1.6) * amp + Math.cos(vy * 1.1 + t * 1.2) * amp); }
      p.needsUpdate = true;
      tex.offset.x = Math.sin(t * 0.1) * 0.03; tex.offset.y = t * 0.01;
    });
    return m;
  };

  /** Tiny helpers for animation. */
  K.bob = (obj, amp = 0.1, f = 1.5, ph = K.rnd() * 6) => { const y0 = obj.position.y; K.onFrame((t) => { obj.position.y = y0 + Math.sin(t * f + ph) * amp; }); return obj; };
  K.spin = (obj, speed = 1, axis = 'y') => { K.onFrame((t, dt) => { obj.rotation[axis] += speed * dt; }); return obj; };
  K.swing = (obj, amp = 0.1, f = 1, axis = 'z', ph = K.rnd() * 6) => { const r0 = obj.rotation[axis]; K.onFrame((t) => { obj.rotation[axis] = r0 + Math.sin(t * f + ph) * amp; }); return obj; };
  /** Empty marker object (slots for drawings: shelves, seats…). */
  K.marker = (parent, name, x = 0, y = 0, z = 0) => { const o = new THREE.Object3D(); o.name = name; o.position.set(x, y, z); parent.add(o); return o; };

  /** Standard renderer settings for these worlds (pass the renderer the page created). */
  K.setupRenderer = (renderer, { exposure = 1.05 } = {}) => {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = exposure;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
  };

  return K;
}
