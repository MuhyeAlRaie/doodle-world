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

    const id = `ch-${++uid}`;
    let texture;
    try {
      texture = await this._makeTexture(imageSource);
    } catch (err) {
      logDiagnostic('error', 'characters', 'Texture creation failed', { error: String(err) });
      throw err; // nothing was added — world untouched (spec §9.3)
    }

    const aspect = Number.isFinite(texture.image.width / texture.image.height) && texture.image.height > 0
      ? texture.image.width / texture.image.height : 1;
    const [scaleW, scaleH] = manifest.characterScale || [1.6, 1.6];
    // World scale: character height comes from characterScale[1]; width follows
    // the drawing's own aspect ratio (never distorted).
    const height = scaleH;
    const baseAspect = (scaleW / scaleH) / (scaleW / scaleH) || 1; // 1 — height-driven
    void scaleW; void baseAspect;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      alphaTest: 0.08,
      depthWrite: false,
    }));
    sprite.scale.set(height * aspect, height, 1);
    sprite.center.set(0.5, 0.25); // feet near the ground point

    // Spawn point from manifest (round-robin over configured points).
    const spawns = manifest.spawnPoints?.length ? manifest.spawnPoints : [[0, 0, 0]];
    const p = spawns[this.spawnOrder++ % spawns.length];
    sprite.position.set(...p);

    const record = {
      id,
      sprite,
      texture,
      aspect,
      height,
      name: opts.name || null,
      bornAt: performance.now(),
      label: null,
      mover: null,
      dead: false,
    };

    // Movement + animation profile from the world manifest.
    record.mover = createMover(manifest, sprite, id);

    // Session-only name label (spec §5 step 3: never persisted).
    if (opts.name && opts.showLabel !== false) {
      record.label = this._makeLabel(opts.name);
      record.label.position.y = height * 0.72;
      sprite.add(record.label);
    }

    this.group.add(sprite);
    this.characters.set(id, record);
    this.pending.set(id, record);

    // Spawn sparkle effect (optional, experience.config).
    if (opts.spawnBurst) this._spawnBurst(sprite.position, height);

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
    emit('characters:added', { id: rec.id, name: rec.name, count: this.count, max: this.max });
    emit('characters:changed', { count: this.count, max: this.max, pending: this.pending.size });
  }

  _disposeCharacter(id) {
    const rec = this.characters.get(id);
    if (!rec) return;
    rec.dead = true;
    if (rec.label) {
      rec.label.material.map?.dispose?.();
      rec.label.material.dispose();
    }
    rec.sprite.material.map?.dispose?.();
    rec.sprite.material.dispose();
    this.group.remove(rec.sprite);
    this.characters.delete(id);
    registerRemove(this.capacity, id);
  }

  async _makeTexture(source) {
    let bitmap;
    if (source instanceof Blob) {
      bitmap = await createImageBitmap(source);
    } else {
      bitmap = source; // ImageBitmap or Canvas
    }
    const texture = new THREE.Texture(bitmap);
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
    sprite.scale.set(1.1, 0.28, 1);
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
 * Movement profiles driven by world.json (spec §10, §12).
 * wander — ground worlds (garden, forest variants)
 * swim   — underwater roaming with vertical bobbing
 * float  — orbital drift (space)
 * hop    — wander with jumping arcs
 */
export function createMover(manifest, sprite, id) {
  const mv = manifest.movement || {};
  const bounds = manifest.boundaries || { min: [-8, 0, -6], max: [8, 2.5, 6] };
  const profile = mv.profile || 'wander';
  const speed = mv.speed ?? 0.6;
  const state = {
    phase: Math.random() * Math.PI * 2,
    target: null,
    wait: 0,
    bounceT: -1,
    baseY: sprite.position.y,
    heading: 1,
    height: sprite.scale.y,
    aspect: sprite.scale.x / sprite.scale.y,
  };
  const pause = mv.waypointPause || [1, 3];
  const bob = mv.verticalBob || { amplitude: 0.06, frequency: 1.4 };

  const pickTarget = () => {
    const margin = 0.5;
    const x = bounds.min[0] + margin + Math.random() * (bounds.max[0] - bounds.min[0] - 2 * margin);
    const z = bounds.min[2] + margin + Math.random() * (bounds.max[2] - bounds.min[2] - 2 * margin);
    const y = profile === 'swim' || profile === 'float'
      ? bounds.min[1] + Math.random() * (bounds.max[1] - bounds.min[1])
      : (bounds.min[1] ?? 0);
    state.target = new THREE.Vector3(x, y, z);
    state.wait = 0;
  };

  const mover = {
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
        }
      }

      // Gentle tilt (animation profile).
      const tilt = manifest.animation?.tilt;
      if (tilt) sprite.material.rotation = Math.sin(t * (tilt.frequency || 0.8) + state.phase) * (tilt.amplitude || 3) * Math.PI / 180;

      // Profile motion.
      if (profile === 'float') {
        const orbit = mv.orbit || { radius: 2.2, speed: 0.25 };
        const ang = t * orbit.speed + state.phase;
        const cx = (bounds.min[0] + bounds.max[0]) / 2;
        const cz = (bounds.min[2] + bounds.max[2]) / 2;
        sprite.position.x = cx + Math.cos(ang) * orbit.radius * (0.6 + 0.4 * Math.sin(state.phase * 3));
        sprite.position.z = cz + Math.sin(ang) * orbit.radius * 0.7;
        state.baseY = (bounds.min[1] + bounds.max[1]) / 2;
        sprite.material.rotation += 0; // gentle drift handled by tilt
      } else {
        // wander / swim / hop — waypoint roaming.
        if (!state.target) pickTarget();
        if (state.wait > 0) {
          state.wait -= dt;
        } else {
          const dir = state.target.clone().sub(sprite.position);
          dir.y = 0;
          const dist = dir.length();
          if (dist < 0.15) {
            const [pMin, pMax] = pause;
            state.wait = pMin + Math.random() * (pMax - pMin);
            if (profile === 'hop') state.bounceT = 0;
            pickTarget();
          } else {
            dir.normalize();
            const step = speed * (profile === 'hop' ? 0.7 : 1) * dt;
            sprite.position.x += dir.x * step;
            sprite.position.z += dir.z * step;
            // Face travel direction by flipping the sprite horizontally.
            const heading = dir.x >= 0 ? 1 : -1;
            if (heading !== state.heading) {
              state.heading = heading;
              sprite.scale.x = Math.abs(sprite.scale.x) * heading;
            }
            if (profile === 'swim') {
              state.baseY += Math.sin(t * 0.5 + state.phase) * 0.02;
              state.baseY = Math.min(bounds.max[1], Math.max(bounds.min[1], state.baseY));
            }
          }
        }
      }
    },
  };
  return mover;
}
