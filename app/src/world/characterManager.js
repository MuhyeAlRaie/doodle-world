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
import { createGame } from './games.js';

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
    this.slotUse = new Map(); // slotKey → Array<Array<id>> (who sits in which slot)
    this.game = null;         // ball game of the current world (games.js)
    this._gameFor = null;
  }

  /** The world's ball game follows the loaded world (created lazily, once per world). */
  _syncGame() {
    const m = this.manifest;
    if (this._gameFor === m) return;
    this.game?.dispose();
    this.game = null;
    this._gameFor = m;
    if (m?.game) {
      try { this.game = createGame(m, this.engine); } catch (err) { logDiagnostic('error', 'characters', 'Game setup failed', { error: String(err) }); }
    }
  }

  /** Take the next free slot of a placed type (shelf, wagon seat, swing…). */
  _takeSlot(type, id) {
    const key = `${this.manifest?.id}:${type.slotKey}`;
    let occ = this.slotUse.get(key);
    if (!occ || occ.length !== type.slots.length) { occ = type.slots.map(() => []); this.slotUse.set(key, occ); }
    let idx = occ.findIndex((o) => o.length === 0);
    if (idx < 0) { // all full → least crowded slot, drawn a little in front
      idx = 0;
      for (let i = 1; i < occ.length; i++) if (occ[i].length < occ[idx].length) idx = i;
    }
    const overflow = occ[idx].length;
    occ[idx].push(id);
    return { key, index: idx, overflow, slot: type.slots[idx] };
  }

  _releaseSlot(rec) {
    if (!rec.slot) return;
    const occ = this.slotUse.get(rec.slot.key);
    const list = occ?.[rec.slot.index];
    if (list) { const i = list.indexOf(rec.id); if (i >= 0) list.splice(i, 1); }
  }

  /** Herd: the oldest other drawing of the same type leads; returns { leader, index }. */
  _herdOf(rec) {
    let leader = null, index = 0;
    for (const id of this.capacity.order.concat([...this.pending.keys()])) {
      const r = this.characters.get(id);
      if (!r || r.dead || r.type !== rec.type) continue;
      if (r === rec) break;
      if (!leader) leader = r; else index++;
    }
    return { leader: leader?.sprite || null, index };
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
    this._syncGame();
    // Placed worlds: the drawing goes to its own shelf / seat / stand.
    const slot = type.slots?.length ? this._takeSlot(type, id) : null;
    // World scale: character height comes from characterScale[1] × the type's
    // multiplier; width follows the drawing's own aspect ratio (never distorted).
    const height = scaleH * type.scale * (slot ? slot.slot.scale : 1);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      alphaTest: 0.08,
      depthWrite: false,
    }));
    sprite.scale.set(height * aspect, height, 1);
    // Pivot: feet on the ground, centred (flyers/swimmers) or hanging from the top (lanterns on a line).
    if (type.anchor === 'feet') sprite.center.set(0.5, 0.0);
    else if (type.anchor === 'top') sprite.center.set(0.5, 1.0);
    else sprite.center.set(0.5, 0.5);

    sprite.position.set(...pickSpawn(manifest, type, this.spawnOrder++));
    if (slot?.slot.pos) sprite.position.set(...slot.slot.pos);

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
      slot,
    };

    // Movement + animation profile: world manifest + the chosen character type.
    const engine = this.engine;
    record.mover = createMover(manifest, sprite, id, type, {
      slot,
      findObject: (name) => engine.worldGroup?.getObjectByName(name) || null,
      herd: () => this._herdOf(record),
    });
    const prof = type.movement.profile;
    if ((prof === 'player' || prof === 'keeper') && this.game) this.game.addPlayer(record, type);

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
    this._syncGame();
    this.game?.update(dt, t);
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
    this._releaseSlot(rec);
    this.game?.removePlayer(id);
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
    this.slotUse.clear();
    emit('characters:changed', { count: 0, max: this.max, pending: 0 });
  }

  dispose() {
    this.clearAll();
    this.game?.dispose();
    this.game = null;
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
 * v2.2:
 * seat   — sits in a slot (shelf / wagon / swing / stand) and does a small idle ("bob" "wiggle" "cheer" "graze" "none")
 * cheer  — seat + jumps for joy every few seconds (fans)
 * path   — walks a loop of points (aisles, farm road)
 * visit  — goes from place to place and does something there (dip = drink, dig, knock, spin, hop, look, wave)
 * dance  — dances on the spot in time with everyone else (side steps, hops, turns, wiggles)
 * run    — runs fast with a lean and short rests
 * herd   — follows the oldest drawing of the same type, in a little line
 * player / keeper — driven by the world's ball game (games.js)
 *
 * ctx (optional): { slot, findObject(name), herd() } from CharacterManager.
 */
export function createMover(manifest, sprite, id, type = null, ctx = {}) {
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

  /** Squash & stretch after a click / goal; returns the extra height of the jump. */
  const bounceStep = (dt) => {
    if (state.bounceT < 0) return 0;
    state.bounceT += dt;
    const k = state.bounceT / 0.55;
    if (k >= 1) { state.bounceT = -1; sprite.scale.y = state.height; return 0; }
    sprite.scale.y = state.height * (1 - Math.sin(k * Math.PI * 2) * 0.12);
    return Math.sin(k * Math.PI) * 0.45;
  };

  if (NEW_PROFILES.has(profile)) {
    return createV22Mover({ profile, mv, sprite, state, face, bounceStep, speed, bounds, zMin, zMax, pickTarget, pause,
      ctx: { ...ctx, pathPts: resolved.path, pois: resolved.pois } });
  }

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

const NEW_PROFILES = new Set(['seat', 'cheer', 'path', 'visit', 'dance', 'run', 'herd', 'player', 'keeper']);
const DEG = Math.PI / 180;
const _v = new THREE.Vector3();

/** v2.2 movers. Each one sets the whole pose every frame (position, rotation, squash). */
function createV22Mover(o) {
  const { profile, mv, sprite, state, face, bounceStep, speed, bounds, zMin, zMax, ctx, pickTarget, pause } = o;
  const mat = sprite.material;
  const ground = sprite.position.y;
  const slot = ctx.slot?.slot || null;
  const overflow = ctx.slot?.overflow || 0;
  // Overflowing drawings stand a little in front / to the side of the full slot.
  const jitter = overflow ? [(overflow % 2 ? 1 : -1) * 0.22 * Math.ceil(overflow / 2), 0, 0.18 * overflow] : [0, 0, 0];
  let anchorObj = null;
  let lookups = 0;
  const lastAnchor = new THREE.Vector3(NaN, 0, 0);
  const H = state.height;
  const walkBob = (t, amp = 0.07, f = 7) => Math.abs(Math.sin(t * f + state.phase)) * amp;
  const lean = (dir, deg) => { mat.rotation = -dir * deg * DEG; };

  /** Where this drawing's slot is right now (follows moving anchors). */
  const slotBase = (out) => {
    if (slot?.anchor) {
      if (!anchorObj && lookups < 600) { lookups++; anchorObj = ctx.findObject?.(slot.anchor) || null; }
      if (anchorObj) {
        anchorObj.getWorldPosition(out);
        out.x += slot.offset[0] + jitter[0]; out.y += slot.offset[1]; out.z += slot.offset[2] + jitter[2];
        return out;
      }
    }
    if (slot?.pos) return out.set(slot.pos[0] + jitter[0], slot.pos[1], slot.pos[2] + jitter[2]);
    return out.set(state.anchorX, ground, state.anchorZ);
  };

  // ---- walking toward a point (path / visit / run / herd) ----
  const walkTo = (tx, tz, spd, dt) => {
    const dx = tx - sprite.position.x, dz = tz - sprite.position.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return 0;
    const step = Math.min(d, spd * dt);
    sprite.position.x += (dx / d) * step;
    sprite.position.z += (dz / d) * step;
    face(dx);
    return d;
  };

  // visit state
  let poi = null, poiI = -1, act = 0, actFor = 0, jit = [0, 0];
  // path state
  let pathI = -1;
  // player state
  let ply = { moving: false, dir: 0, party: false, kickT: -1 };

  const actPose = (what, k, t) => {
    // k = seconds into the action
    let y = 0;
    switch (what) {
      case 'dip': { const d = (Math.sin(k * 2.4) + 1) / 2; mat.rotation = -state.heading * d * 22 * DEG; y = -d * 0.12 * H; break; }
      case 'dig': { mat.rotation = -state.heading * (10 + Math.sin(k * 14) * 10) * DEG; y = -Math.abs(Math.sin(k * 7)) * 0.1; break; }
      case 'hop': y = Math.abs(Math.sin(k * 5)) * 0.4; mat.rotation = 0; break;
      case 'spin': if (Math.floor(k * 4) !== Math.floor((k - 0.016) * 4)) face(-state.heading); mat.rotation = 0; break;
      case 'knock': mat.rotation = -state.heading * Math.max(0, Math.sin(k * 9)) * 9 * DEG; break;
      case 'wave': mat.rotation = Math.sin(k * 8) * 10 * DEG; y = Math.abs(Math.sin(k * 4)) * 0.08; break;
      case 'look': mat.rotation = Math.sin(k * 1.6) * 7 * DEG; break;
      default: mat.rotation = 0;
    }
    return y;
  };

  const mover = {
    profile,
    bounce() { state.bounceT = 0; },
    kick() { ply.kickT = 0; },
    steer(dx, moving, party) { ply.moving = moving; ply.party = party; if (dx) { ply.dir = Math.sign(dx); face(dx); } },
    update(dt, t) {
      if (!sprite.parent) return;
      const jump = bounceStep(dt);

      if (profile === 'seat' || profile === 'cheer') {
        slotBase(_v);
        if (slot?.roam) { // little animals pottering about in their pen
          _v.x += Math.sin(t * 0.37 + state.phase) * slot.roam;
          _v.z += Math.sin(t * 0.29 + state.phase * 1.7) * slot.roam * 0.6;
          face(Math.cos(t * 0.37 + state.phase));
        } else if (anchorObj && !Number.isNaN(lastAnchor.x)) {
          const ddx = _v.x - lastAnchor.x;
          if (Math.abs(ddx) > 0.002 && mv.faceTravel !== false) face(ddx);
        }
        lastAnchor.copy(_v);
        const idle = profile === 'cheer' ? 'cheer' : (mv.idle || 'bob');
        let y = 0;
        if (idle === 'bob') { y = Math.sin(t * 1.6 + state.phase) * 0.03; mat.rotation = Math.sin(t * 0.9 + state.phase) * 2.5 * DEG; }
        else if (idle === 'wiggle') {
          mat.rotation = Math.sin(t * 2.2 + state.phase) * 5 * DEG;
          if (state.bounceT < 0) sprite.scale.y = H * (1 + Math.sin(t * 3.1 + state.phase) * 0.035);
        } else if (idle === 'cheer') {
          const cyc = (t * 0.55 + state.phase / 6.283) % 1; // a burst of 2 jumps every ~2 s
          if (cyc < 0.35) { const k = cyc / 0.35; y = Math.abs(Math.sin(k * Math.PI * 2)) * 0.45; mat.rotation = Math.sin(k * Math.PI * 4) * 9 * DEG; }
          else { y = Math.sin(t * 3 + state.phase) * 0.03; mat.rotation = Math.sin(t * 2 + state.phase) * 3 * DEG; }
        } else if (idle === 'graze') {
          const cyc = (t * 0.18 + state.phase / 6.283) % 1;
          const d = cyc > 0.6 ? Math.sin(((cyc - 0.6) / 0.4) * Math.PI) : 0;
          mat.rotation = -state.heading * d * 16 * DEG; y = -d * 0.05;
        } else mat.rotation = 0;
        sprite.position.set(_v.x, _v.y + y + jump, _v.z);
        return;
      }

      if (profile === 'dance') {
        slotBase(_v);
        const bpm = mv.bpm || 112;
        const beat = (t * bpm) / 60;            // shared clock → everybody dances together
        const bar = Math.floor(beat / 4) % (mv.steps?.length || 4);
        const step = (mv.steps || ['side', 'hop', 'turn', 'wiggle'])[bar];
        const b = beat % 1;
        let x = 0, y = 0;
        mat.rotation = 0;
        if (state.bounceT < 0) sprite.scale.y = H;
        if (step === 'side') { x = Math.sin(beat * Math.PI) * 0.35; y = Math.abs(Math.sin(beat * Math.PI * 2)) * 0.05; face(Math.cos(beat * Math.PI)); }
        else if (step === 'hop') { y = Math.sin(b * Math.PI) * 0.32; if (state.bounceT < 0) sprite.scale.y = H * (1 - Math.max(0, Math.cos(b * Math.PI * 2)) * 0.06); }
        else if (step === 'turn') { if (Math.floor(beat * 2) % 2) face(-1); else face(1); y = Math.sin(b * Math.PI) * 0.12; mat.rotation = Math.sin(beat * Math.PI) * 8 * DEG; }
        else if (step === 'kick') { mat.rotation = (Math.floor(beat) % 2 ? 1 : -1) * Math.sin(b * Math.PI) * 14 * DEG; y = Math.sin(b * Math.PI) * 0.1; x = (Math.floor(beat / 2) % 2 ? 0.15 : -0.15) * Math.min(1, b * 3); }
        else { mat.rotation = Math.sin(beat * Math.PI) * 12 * DEG; if (state.bounceT < 0) sprite.scale.y = H * (1 + Math.sin(beat * Math.PI * 2) * 0.05); }
        sprite.position.set(_v.x + x, _v.y + y + jump, _v.z);
        return;
      }

      if (profile === 'player' || profile === 'keeper') {
        // position comes from the game; we only animate the pose
        let y = 0;
        if (ply.party) { y = Math.abs(Math.sin(t * 7 + state.phase)) * 0.5; mat.rotation = Math.sin(t * 9 + state.phase) * 10 * DEG; }
        else if (ply.moving) { y = walkBob(t, 0.12, 11); lean(state.heading, 7); }
        else { y = Math.sin(t * 2 + state.phase) * 0.03; mat.rotation = 0; }
        if (ply.kickT >= 0) { ply.kickT += dt; const k = ply.kickT / 0.3; if (k >= 1) ply.kickT = -1; else mat.rotation = -state.heading * Math.sin(k * Math.PI) * 18 * DEG; }
        sprite.position.y = ground + y + jump;
        return;
      }

      if (profile === 'path') {
        const P = mover._path;
        if (!P?.length) return;
        if (pathI < 0) { // join the loop at the nearest point
          let best = 1e9;
          P.forEach((p, i) => { const d = Math.hypot(p.x - sprite.position.x, p.z - sprite.position.z); if (d < best) { best = d; pathI = i; } });
        }
        if (state.wait > 0) { state.wait -= dt; mat.rotation = Math.sin(t * 1.5) * 5 * DEG; sprite.position.y = ground + jump; return; }
        const p = P[(pathI + 1) % P.length];
        const d = walkTo(p.x, p.z, speed, dt);
        if (d < 0.12) { pathI = (pathI + 1) % P.length; if (Math.random() < (mv.pauseChance ?? 0.15)) state.wait = 1 + Math.random() * 2; }
        sprite.position.y = ground + walkBob(t, mv.stepBounce ?? 0.06, mv.stepFreq ?? 7) + jump;
        mat.rotation = mv.wobble === false ? 0 : Math.sin(t * (mv.stepFreq ?? 7) / 2 + state.phase) * 3 * DEG;
        return;
      }

      if (profile === 'visit') {
        const P = mover._pois;
        if (!poi) {
          let i; do { i = Math.floor(Math.random() * P.length); } while (P.length > 1 && i === poiI);
          poiI = i; poi = P[i]; act = -1; jit = [(Math.random() - 0.5) * 1.0, (Math.random() - 0.5) * 0.6];
        }
        if (act < 0) {
          const d = walkTo(poi.x + jit[0], poi.z + jit[1], speed, dt);
          sprite.position.y = ground + walkBob(t) + jump;
          mat.rotation = Math.sin(t * 3.5 + state.phase) * 3 * DEG;
          if (d < 0.1) { act = 0; actFor = poi.wait[0] + Math.random() * (poi.wait[1] - poi.wait[0]); }
          return;
        }
        act += dt;
        sprite.position.y = ground + actPose(poi.do, act, t) + jump;
        if (act > actFor) { poi = null; mat.rotation = 0; }
        return;
      }

      if (profile === 'run') {
        if (!state.target) pickTarget();
        if (state.wait > 0) { state.wait -= dt; mat.rotation = 0; sprite.position.y = ground + Math.sin(t * 4 + state.phase) * 0.03 + jump; return; }
        const d = walkTo(state.target.x, state.target.z, speed, dt);
        if (d < 0.2) { state.wait = 0.4 + Math.random() * 1.2; pickTarget(); }
        sprite.position.y = ground + walkBob(t, 0.14, 12) + jump;
        lean(state.heading, 9);
        return;
      }

      if (profile === 'herd') {
        const { leader, index } = ctx.herd?.() || {};
        if (!leader) { // I lead: slow wander with grazing stops
          if (!state.target) pickTarget();
          if (state.wait > 0) { state.wait -= dt; const d = Math.max(0, Math.sin(state.wait * 2)); mat.rotation = -state.heading * d * 12 * DEG; sprite.position.y = ground + jump; return; }
          const d = walkTo(state.target.x, state.target.z, speed * 0.8, dt);
          if (d < 0.2) { state.wait = pause[0] + Math.random() * (pause[1] - pause[0]); pickTarget(); }
          sprite.position.y = ground + walkBob(t, 0.05, 6) + jump;
          mat.rotation = Math.sin(t * 3 + state.phase) * 2 * DEG;
          return;
        }
        // follow in a loose line behind the leader
        const dirL = Math.sign(leader.scale.x) || 1;
        const gap = 1.0 + index * 0.95;
        const tx = THREE.MathUtils.clamp(leader.position.x - dirL * gap, bounds.min[0], bounds.max[0]);
        const tz = THREE.MathUtils.clamp(leader.position.z + (index % 2 ? 0.45 : -0.45) + Math.sin(t * 0.5 + state.phase) * 0.2, Math.max(bounds.min[2], zMin), Math.min(bounds.max[2], zMax));
        const far = Math.hypot(tx - sprite.position.x, tz - sprite.position.z);
        const moving = far > 0.25;
        if (moving) walkTo(tx, tz, speed * (far > 2 ? 1.6 : 1.05), dt);
        else face(dirL);
        sprite.position.y = ground + (moving ? walkBob(t, 0.05, 6) : 0) + jump;
        mat.rotation = moving ? Math.sin(t * 3 + state.phase) * 2 * DEG : 0;
      }
    },
  };
  mover._pois = o.ctx.pois || null;
  mover._path = o.ctx.pathPts || null;
  return mover;
}
