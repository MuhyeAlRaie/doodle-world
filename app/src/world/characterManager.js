/**
 * Doodle World — character manager (spec §8, §9, §10).
 *
 * Children's drawings become 2D transparent sprites inside the 3D world:
 * THREE.Sprite billboards with the processed drawing as texture, per-world
 * movement/animation profiles, optional session-only name labels, spawn
 * sparkle, and click interactions.
 *
 * CAPACITY (spec §9): the FIFO rule is enforced here — a new character is
 * admitted only after it has been fully prepared, and the oldest character is
 * evicted + disposed AFTER the new one is in the scene and confirmed rendered.
 * If any preparation step fails, nothing is removed (spec §9.3).
 */

import * as THREE from 'three';
import { createCapacityState, registerAdd, registerRemove, capacitySnapshot, CAPACITY_MAX } from './capacityManager.js';
import { logDiagnostic } from '../core/errors.js';
import { emit } from '../core/events.js';
import { resolveCharacterType, pickSpawn } from './characterTypes.js';

let uid = 0;

export class CharacterManager {
  /**
   * @param {WorldEngine} engine
   * @param {object} capacityConfig locked capacity.config.json
   */
  constructor(engine, capacityConfig) {
    this.engine = engine;
    this.capacity = createCapacityState(capacityConfig?.maxActiveCharacters || CAPACITY_MAX);
    this.characters = new Map(); // id → record
    this.pending = new Map();    // id → record awaiting first-render confirmation
    this.group = new THREE.Group();
    this.group.name = 'characters';
    this._unframe = engine.onFrame((dt, t) => this.tick(dt, t));
    this.spawnOrder = 0;
  }

  attach(scene) {
    scene.add(this.group);
  }

  detach() {
    if (this.group.parent) this.group.parent.remove(this.group);
  }

  get manifest() { return this.engine.manifest; }

  get count() { return this.capacity.order.length; }

  get max() { return this.capacity.max; }

  snapshot() { return capacitySnapshot(this.capacity); }

  /**
   * Add a character from a processed image blob.
   * Flow: texture → sprite → scene.add → confirmed on first rendered frame →
   * FIFO eviction of the oldest (AFTER success, spec §9.2/9.3).
   *
   * @param {Blob|ImageBitmap|HTMLCanvasElement} imageSource processed transparent image
   * @param {{name?:string, showLabel?:boolean, spawnBurst?:boolean}} opts
   * @returns {Promise<{id:string, sprite:THREE.Sprite}>}
   */
  async add(imageSource, opts = {}) {
    const manifest = this.manifest;
    if (!manifest) throw new Error('No world loaded');

    // Persistent id (IndexedDB record id) when restoring/receiving; local id otherwise.
    const id = opts.id || `ch-${++uid}`;
    if (this.characters.has(id)) return { id, sprite: this.characters.get(id).sprite, duplicate: true };
    let texture;
    try {
      texture = await this._makeTexture(imageSource);
    } catch (err) {
      logDiagnostic('error', 'characters', 'Texture creation failed', { error: String(err) });
      throw err; // nothing was added — world untouched (spec §9.3)
    }

    const aspect = Number.isFinite(texture.image.width / texture.image.height) && texture.image.height > 0
      ? texture.image.width / texture.image.height : 1;
    // What the child said the drawing is → where it lives and how it moves.
    const type = resolveCharacterType(manifest, opts.type);
    const [, scaleH] = manifest.characterScale || [1.6, 1.6];
    // World scale: character height comes from characterScale[1] × the type's
    // multiplier; width follows the drawing's own aspect ratio (never distorted).
    const height = scaleH * type.scale;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      alphaTest: 0.08,
      depthWrite: false,
    }));
    sprite.scale.set(height * aspect, height, 1);
    if (type.anchor === 'feet') sprite.center.set(0.5, 0.25); // feet near the ground point
    else sprite.center.set(0.5, 0.5);

    sprite.position.set(...pickSpawn(manifest, type, this.spawnOrder++));

    const record = {
      id,
      sprite,
      texture,
      aspect,
      height,
      type: type.id,
      name: opts.name || null,
      bornAt: performance.now(),
      label: null,
      mover: null,
      dead: false,
    };

    // Movement + animation profile: world manifest + the chosen character type.
    record.mover = createMover(manifest, sprite, id, type);

    // Name label (the child's first name, typed on the phone).
    if (opts.name && opts.showLabel !== false) {
      // Kept as a sibling (not a child) so the drawing's scale/flip never distorts it.
      record.label = this._makeLabel(opts.name);
      this.group.add(record.label);
    }

    this.group.add(sprite);
    this.characters.set(id, record);
    this.pending.set(id, record);

    // Spawn sparkle effect (optional, experience.config).
    if (opts.spawnBurst && !opts.silent) this._spawnBurst(sprite.position, height);

    // FIFO: guarantee exactly max characters after confirmation. Eviction runs
    // in _confirmPending once the sprite has actually rendered (spec §8.2/§9.3).
    emit('characters:changed', { count: this.count, max: this.max, pending: this.pending.size });
    return { id, sprite };
  }

  /** Called by engine frames: confirm pending renders → finalize FIFO. */
  tick(dt, t) {
    if (this.pending.size && this.engine.frameCount >= 1) {
      for (const [id, rec] of Array.from(this.pending)) {
        this.pending.delete(id);
        this._finalizeAdd(rec);
      }
    }
    for (const rec of this.characters.values()) {
      if (rec.dead) continue;
      rec.mover?.update(dt, t);
      if (rec.label) {
        const top = (1 - rec.sprite.center.y) * Math.abs(rec.sprite.scale.y);
        rec.label.position.set(rec.sprite.position.x, rec.sprite.position.y + top + 0.12, rec.sprite.position.z);
      }
    }
  }

  _finalizeAdd(rec) {
    // New character is rendered → NOW admit it and evict the oldest if full.
    const { removedId } = registerAdd(this.capacity, rec.id);
    if (removedId) {
      this._disposeCharacter(removedId);
      logDiagnostic('info', 'characters', `FIFO: character ${removedId} replaced by ${rec.id}`);
      emit('characters:replaced', { removedId, addedId: rec.id, count: this.count });
    }
    emit('characters:added', { id: rec.id, name: rec.name, type: rec.type, count: this.count, max: this.max });
    emit('characters:changed', { count: this.count, max: this.max, pending: this.pending.size });
  }

  _disposeCharacter(id) {
    const rec = this.characters.get(id);
    if (!rec) return;
    rec.dead = true;
    if (rec.label) {
      rec.label.material.map?.dispose?.();
      rec.label.material.dispose();
      this.group.remove(rec.label);
    }
    rec.sprite.material.map?.dispose?.();
    rec.sprite.material.dispose();
    this.group.remove(rec.sprite);
    this.characters.delete(id);
    registerRemove(this.capacity, id);
  }

  /** Remove one character on purpose (operator action). */
  remove(id) {
    if (!this.characters.has(id)) return false;
    this.pending.delete(id);
    this._disposeCharacter(id);
    emit('characters:changed', { count: this.count, max: this.max, pending: this.pending.size });
    return true;
  }

  async _makeTexture(source) {
    let bitmap;
    let flipped = false;
    if (source instanceof Blob) {
      // WebGL ignores texture.flipY for ImageBitmap, so the bitmap itself is decoded
      // upside-down; without this the drawings appear upside-down in the world.
      try {
        bitmap = await createImageBitmap(source, { imageOrientation: 'flipY' });
        flipped = true;
      } catch {
        bitmap = await createImageBitmap(source);
      }
    } else {
      bitmap = source; // ImageBitmap or Canvas
    }
    const texture = new THREE.Texture(bitmap);
    texture.userData.flippedY = flipped; // Story Mode thumbnails turn it back upright
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    return texture;
  }

  _makeLabel(name) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const rounded = 48;
    ctx.font = '700 64px "Baloo 2", "Baloo Bhaijaan 2", system-ui, sans-serif';
    const textWidth = Math.min(460, ctx.measureText(name).width + 64);
    ctx.fillStyle = 'rgba(43, 33, 88, 0.85)';
    const x = (512 - textWidth) / 2, y = 24, w = textWidth, h = 80, r = rounded / 2;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Fit long names.
    let display = name;
    while (ctx.measureText(display).width > w - 40 && display.length > 2) display = display.slice(0, -2) + '…';
    ctx.fillText(display, 256, 66);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sprite.scale.set(1.5, 0.38, 1);
    sprite.center.set(0.5, 0);
    return sprite;
  }

  _spawnBurst(position, size) {
    const count = 24;
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const velocities = [];
    for (let i = 0; i < count; i++) {
      positions[i * 3] = position.x;
      positions[i * 3 + 1] = position.y + size * 0.4;
      positions[i * 3 + 2] = position.z;
      velocities.push(new THREE.Vector3((Math.random() - 0.5) * 2.4, Math.random() * 2.2 + 0.6, (Math.random() - 0.5) * 2.4));
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({ color: 0xFFC93C, size: 0.09, transparent: true, opacity: 0.95, depthWrite: false });
    const points = new THREE.Points(geo, mat);
    let life = 0;
    let dead = false;
    const update = (dt) => {
      if (dead) return;
      life += dt;
      const attr = geo.getAttribute('position');
      for (let i = 0; i < count; i++) {
        attr.array[i * 3] += velocities[i].x * dt;
        attr.array[i * 3 + 1] += velocities[i].y * dt;
        attr.array[i * 3 + 2] += velocities[i].z * dt;
        velocities[i].y -= 1.6 * dt;
      }
      attr.needsUpdate = true;
      mat.opacity = Math.max(0, 0.95 - life / 1.1);
      if (life > 1.1) {
        dead = true;
        this.group.remove(points);
        geo.dispose();
        mat.dispose();
        un();
      }
    };
    this.group.add(points);
    const un = this.engine.onFrame(update);
  }

  /**
   * Story Mode: the drawings in the world right now, oldest first.
   * The story builds its own sprites from these textures (the world is not touched).
   */
  storyCast() {
    const out = [];
    for (const id of this.capacity.order) {
      const rec = this.characters.get(id);
      if (!rec || rec.dead) continue;
      const type = resolveCharacterType(this.manifest, rec.type);
      out.push({ id, name: rec.name, typeId: type.id, profile: type.movement.profile, texture: rec.texture, aspect: rec.aspect });
    }
    return out;
  }

  /** Click interaction: bounce a character (experience.interactions.clickCharacter). */
  bounceAt(ndcX, ndcY) {
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.engine.camera);
    const hits = raycaster.intersectObjects([...this.group.children], true);
    for (const hit of hits) {
      let obj = hit.object;
      while (obj && !this._findBySprite(obj)) obj = obj.parent;
      const rec = this._findBySprite(obj);
      if (rec && rec.mover) {
        rec.mover.bounce?.();
        return rec.id;
      }
    }
    return null;
  }

  _findBySprite(obj) {
    for (const rec of this.characters.values()) {
      if (rec.sprite === obj || rec.sprite === obj?.parent) return rec;
      if (rec.label && (rec.label === obj)) return rec;
    }
    return null;
  }

  /** End of session: clear everything (spec §20). */
  clearAll() {
    for (const id of Array.from(this.characters.keys())) this._disposeCharacter(id);
    this.pending.clear();
    this.spawnOrder = 0;
    emit('characters:changed', { count: 0, max: this.max, pending: 0 });
  }

  dispose() {
    this.clearAll();
    this._unframe?.();
    this.detach();
  }
}

/**
 * Movement profiles (world.json `movement` merged with the character type's own):
 * wander — walks on the ground between waypoints
 * hop    — wander with jumping arcs
 * swim   — 3D roaming inside the water volume (fish)
 * fly    — fast 3D roaming in the sky band with flapping bob (birds, butterflies, rockets)
 * drift  — slow pulsing rise-and-sink (jellyfish, balloons)
 * float  — slow orbit (astronauts, space objects)
 * sway   — stays where it was placed and sways (plants, houses, planets)
 */
export function createMover(manifest, sprite, id, type = null) {
  const resolved = type || resolveCharacterType(manifest, null);
  const mv = resolved.movement;
  const bounds = resolved.bounds;
  const [yMin, yMax] = resolved.yRange;
  const [zMin, zMax] = resolved.zRange;
  const profile = mv.profile || 'wander';
  const speed = mv.speed ?? 0.6;
  const is3D = profile === 'swim' || profile === 'fly';
  const state = {
    phase: Math.random() * Math.PI * 2,
    target: null,
    wait: 0,
    bounceT: -1,
    baseY: sprite.position.y,
    heading: 1,
    height: sprite.scale.y,
    anchorX: sprite.position.x,
    anchorZ: sprite.position.z,
    orbitR: (mv.orbit?.radius ?? 2.4) * (0.6 + Math.random() * 0.8),
  };
  const pause = mv.waypointPause || (profile === 'fly' ? [0, 0.6] : [1, 3]);
  const bob = mv.verticalBob || (profile === 'fly' ? { amplitude: 0.16, frequency: 3.2 } : { amplitude: 0.06, frequency: 1.4 });
  const tilt = mv.tilt || manifest.animation?.tilt;

  const pickTarget = () => {
    const margin = 0.6;
    const x = bounds.min[0] + margin + Math.random() * (bounds.max[0] - bounds.min[0] - 2 * margin);
    const z = Math.max(bounds.min[2], zMin) + margin + Math.random() * Math.max(0, Math.min(bounds.max[2], zMax) - Math.max(bounds.min[2], zMin) - 2 * margin);
    const y = yMin + Math.random() * (yMax - yMin);
    state.target = new THREE.Vector3(x, y, z);
    state.wait = 0;
  };

  const face = (dx) => {
    if (Math.abs(dx) < 1e-4) return;
    const heading = dx >= 0 ? 1 : -1;
    if (heading !== state.heading) {
      state.heading = heading;
      sprite.scale.x = Math.abs(sprite.scale.x) * heading;
    }
  };

  const mover = {
    profile,
    bounce() { state.bounceT = 0; },
    update(dt, t) {
      if (!sprite.parent) return;
      // Idle bobbing (all profiles).
      sprite.position.y = state.baseY + Math.sin(t * bob.frequency + state.phase) * bob.amplitude;

      // Bounce interaction (squash & stretch, aspect-safe).
      if (state.bounceT >= 0) {
        state.bounceT += dt;
        const k = state.bounceT / 0.55;
        if (k >= 1) {
          state.bounceT = -1;
          sprite.scale.y = state.height;
        } else {
          const squash = Math.sin(k * Math.PI * 2) * 0.12;
          sprite.scale.y = state.height * (1 - squash);
          if (profile === 'hop' || profile === 'wander') sprite.position.y += Math.sin(k * Math.PI) * 0.45;
        }
      }

      // Gentle tilt (animation profile); plants sway a little more, spinners rotate.
      if (mv.spin) sprite.material.rotation += dt * mv.spin;
      else if (tilt) sprite.material.rotation = Math.sin(t * (tilt.frequency || 0.8) + state.phase) * (tilt.amplitude || 3) * Math.PI / 180;

      if (profile === 'sway') return; // stays where it was planted

      if (profile === 'float') {
        const orbit = mv.orbit || { radius: 2.2, speed: 0.25 };
        const ang = t * (orbit.speed ?? 0.25) + state.phase;
        sprite.position.x = THREE.MathUtils.clamp(state.anchorX + Math.cos(ang) * state.orbitR, bounds.min[0], bounds.max[0]);
        sprite.position.z = THREE.MathUtils.clamp(state.anchorZ + Math.sin(ang) * state.orbitR * 0.6, bounds.min[2], bounds.max[2]);
        return;
      }

      if (profile === 'drift') {
        // Slow pulses upward, then sinking back; gentle sideways wander.
        const pulse = (Math.sin(t * 0.35 + state.phase) + 1) / 2;
        state.baseY = yMin + pulse * (yMax - yMin);
        sprite.position.x = THREE.MathUtils.clamp(state.anchorX + Math.sin(t * 0.12 + state.phase) * 2.2, bounds.min[0], bounds.max[0]);
        sprite.position.z = THREE.MathUtils.clamp(state.anchorZ + Math.cos(t * 0.1 + state.phase) * 1.2, bounds.min[2], bounds.max[2]);
        return;
      }

      // wander / hop / swim / fly — waypoint roaming.
      if (!state.target) pickTarget();
      if (state.wait > 0) { state.wait -= dt; return; }
      const dir = state.target.clone();
      dir.x -= sprite.position.x;
      dir.z -= sprite.position.z;
      dir.y = is3D ? state.target.y - state.baseY : 0;
      const dist = dir.length();
      if (dist < 0.15) {
        const [pMin, pMax] = pause;
        state.wait = pMin + Math.random() * (pMax - pMin);
        if (profile === 'hop') state.bounceT = 0;
        pickTarget();
        return;
      }
      dir.normalize();
      const step = speed * (profile === 'hop' ? 0.7 : 1) * dt;
      sprite.position.x += dir.x * step;
      sprite.position.z += dir.z * step;
      if (is3D) state.baseY = THREE.MathUtils.clamp(state.baseY + dir.y * step, yMin, yMax);
      face(dir.x);
    },
  };
  return mover;
}
