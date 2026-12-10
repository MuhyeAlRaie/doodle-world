/**
 * Doodle World — Story Mode: the director.
 *
 * Press "Start the story" → the drawings that are in the world right now are
 * cast automatically (roles.js), moved to the story's own stage (stages.js),
 * and the story (stories/<id>/story.json) is played scene by scene: the narrator reads
 * each line with the children's names (narrator.js), the drawings walk, fly,
 * jump and celebrate, the camera follows the action, subtitles highlight the
 * names, and the credits list every child. Then the world comes back.
 *
 * The world itself is never modified: the story uses its own scene and its
 * own sprites (sharing the drawings' textures). New drawings that arrive
 * during the story join the world as usual and are there when it ends.
 */

import * as THREE from 'three';
import { assignRoles, joinNames } from './roles.js';
import { sceneApplies, fillText, GENERIC_EFFECTS, cleanAge, ageText } from './storyFormat.js';
import { buildStage } from './stages.js';
import { Narrator } from './narrator.js';
import { StoryMusic } from './storyMusic.js';
import { StoryUI } from './storyUI.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** A pause that ends early when the story is stopped. */
const pause = (director, ms) => new Promise((r) => {
  if (director.stopped) return r();
  const id = setTimeout(done, ms);
  function done() { clearTimeout(id); director._wakers.delete(done); r(); }
  director._wakers.add(done);
});

function labelSprite(name) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.font = '700 60px "Baloo 2", "Baloo Bhaijaan 2", system-ui, sans-serif';
  let display = name;
  while (ctx.measureText(display).width > 420 && display.length > 2) display = display.slice(0, -2) + '…';
  const w = Math.min(480, ctx.measureText(display).width + 60), h = 84, x = (512 - w) / 2, y = 22, r = 40;
  ctx.fillStyle = 'rgba(43, 33, 88, 0.82)';
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(display, 256, 66);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
  s.center.set(0.5, 0);
  return s;
}

let shadowTex = null;
function shadowTexture() {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(0,0,0,0.45)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}

/** One drawing on the story stage. */
class Actor {
  constructor(member, src, height, scene) {
    this.m = member;
    this.kind = member.kind;
    this.image = src.texture?.image || null;
    this.flipped = !!src.texture?.userData?.flippedY;
    const aspect = Number.isFinite(src.aspect) && src.aspect > 0 ? src.aspect : 1;
    let h = height, w = h * aspect;
    if (w > height * 1.5) { w = height * 1.5; h = w / aspect; }
    this.h = h; this.w = w;
    const mat = new THREE.SpriteMaterial({ map: src.texture, transparent: true, alphaTest: 0.06, depthWrite: false, opacity: 0 });
    mat.userData.sharedMap = true; // the drawing's texture belongs to the world — never dispose it here
    this.sprite = new THREE.Sprite(mat);
    this.sprite.center.set(0.5, this.kind === 'air' ? 0.5 : 0.04);
    this.sprite.scale.set(w, h, 1);
    this.label = labelSprite(member.name);
    const lw = Math.max(1.2, Math.min(2.2, h * 0.95));
    this.label.scale.set(lw, lw / 4, 1);
    this.label.material.opacity = 0;
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }));
    this.shadow.material.userData.sharedMap = true;
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.scale.set(w * 0.9, w * 0.35, 1);
    scene.add(this.shadow, this.sprite, this.label);
    this.pos = new THREE.Vector3(0, 0, 0);
    this.target = null;
    this.opacity = 0;
    this.visible = false;
    this.facing = 1;
    this.phase = Math.random() * 10;
    this.jumpT = -1; this.jumpH = 1;
    this.spinT = -1; this.wiggleT = -1;
    this.celebrateUntil = 0; this.talkUntil = 0;
    this.chase = null;
    this.follow = null;
    this.moving = false;
  }

  place(p) { this.pos.set(p.x, p.y || 0, p.z); this.target = null; }
  goTo(p) { this.target = new THREE.Vector3(p.x, p.y || 0, p.z); this.show(); }
  show() { this.visible = true; }
  hide() { this.visible = false; }

  update(dt, t, now) {
    // Fade.
    const to = this.visible ? 1 : 0;
    this.opacity += (to - this.opacity) * Math.min(1, dt * 4);
    this.sprite.material.opacity = this.opacity;
    this.label.material.opacity = this.opacity * 0.95;
    this.shadow.material.opacity = this.kind === 'ground' ? this.opacity : this.opacity * 0.5;
    this.sprite.visible = this.label.visible = this.shadow.visible = this.opacity > 0.01;

    // Chase (trickster zooms around) / follow (others run after it).
    if (this.chase) {
      const c = this.chase;
      c.t += dt;
      const a = c.t * 1.25 + c.ph;
      const p = { x: Math.sin(a) * 5.5, y: this.kind === 'ground' ? 0 : 2.4 + Math.sin(a * 2) * 0.8, z: -0.6 + Math.sin(a * 2) * 1.6 };
      this.target = new THREE.Vector3(p.x, p.y, p.z);
      if (c.t > c.dur) { this.chase = null; }
    } else if (this.follow) {
      const f = this.follow;
      f.t += dt;
      const lead = f.actor.sprite.position;
      this.target = new THREE.Vector3(lead.x - f.offset * Math.sign(lead.x - this.pos.x || 1), this.kind === 'ground' ? 0 : Math.max(1.6, lead.y - 0.4), lead.z + 0.6);
      if (f.t > f.dur) this.follow = null;
    }

    // Move.
    this.moving = false;
    if (this.target) {
      const d = this.target.clone().sub(this.pos);
      const dist = d.length();
      const speed = (this.chase ? 7 : this.follow ? 5.5 : this.kind === 'air' ? 3.6 : 3.0);
      if (dist > 0.04) {
        const step = Math.min(dist, speed * dt);
        this.pos.addScaledVector(d.normalize(), step);
        this.moving = true;
        if (Math.abs(d.x) > 0.02) this.facing = d.x > 0 ? 1 : -1;
      } else if (!this.chase && !this.follow) {
        this.target = null;
      }
    }

    // Offsets: gait, idle, jump, celebrate.
    let y = this.pos.y;
    let rot = 0;
    let sy = 1;
    if (this.kind === 'air') y += Math.sin(t * 2.2 + this.phase) * 0.18;
    if (this.moving && this.kind === 'ground') y += Math.abs(Math.sin(t * 11 + this.phase)) * 0.22;
    if (!this.moving && this.kind === 'ground') sy = 1 + Math.sin(t * 2.4 + this.phase) * 0.025;
    if (this.kind === 'still') rot = Math.sin(t * 1.6 + this.phase) * 0.06;

    if (this.jumpT < 0 && now < this.celebrateUntil) { this.jumpT = 0; this.jumpH = 0.7 + Math.random() * 0.5; }
    if (this.jumpT >= 0) {
      this.jumpT += dt;
      const k = this.jumpT / 0.62;
      if (k >= 1) this.jumpT = -1;
      else { y += Math.sin(Math.PI * k) * this.jumpH; sy *= 1 + Math.sin(Math.PI * k) * 0.08; }
    }
    if (this.spinT >= 0) {
      this.spinT += dt;
      const k = Math.min(1, this.spinT / 0.8);
      rot += k * Math.PI * 2;
      if (k >= 1) this.spinT = -1;
    }
    if (this.wiggleT >= 0) {
      this.wiggleT += dt;
      rot += Math.sin(this.wiggleT * 30) * 0.18 * (1 - this.wiggleT / 0.9);
      if (this.wiggleT > 0.9) this.wiggleT = -1;
    }
    if (now < this.talkUntil) sy *= 1 + Math.abs(Math.sin(t * 9)) * 0.06;

    this.sprite.position.set(this.pos.x, y, this.pos.z);
    this.sprite.scale.set(this.w * this.facing, this.h * sy, 1);
    this.sprite.material.rotation = rot;
    const top = this.kind === 'air' ? this.h * 0.5 : this.h * 0.96;
    this.label.position.set(this.pos.x, y + top * sy + 0.1, this.pos.z);
    this.shadow.position.set(this.pos.x, 0.02, this.pos.z);
  }

  dispose(scene) {
    scene.remove(this.sprite, this.label, this.shadow);
    this.sprite.material.dispose();
    this.label.material.map.dispose();
    this.label.material.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
  }
}

/** Smooth story camera: wide shots, close-ups, follow, shake. */
class StoryCamera {
  constructor(camera, stage, director) {
    this.camera = camera;
    this.stage = stage;
    this.director = director;
    this.pos = new THREE.Vector3(...stage.wide.pos);
    this.look = new THREE.Vector3(...stage.wide.target);
    this.wantPos = this.pos.clone();
    this.wantLook = this.look.clone();
    this.shot = { shot: 'wide' };
    this.followFn = null;
    this.followUntil = 0;
    camera.position.copy(this.pos);
    camera.lookAt(this.look);
  }

  set(shot) { this.shot = shot || { shot: 'wide' }; }

  follow(fn, seconds) { this.followFn = fn; this.followUntil = performance.now() + seconds * 1000; }

  /** Direction the wide shot looks from (unit vector target → camera) and its length. */
  _dir() {
    const p = new THREE.Vector3(...this.stage.wide.pos);
    const t = new THREE.Vector3(...this.stage.wide.target);
    const d = p.sub(t);
    return { len: d.length() || 10, dir: d.normalize() };
  }

  _compute() {
    const actors = this.director.visibleActors();
    const gy = this.stage.groundY || 0;
    if (this.shot.shot === 'object' || this.shot.shot === 'mark') {
      const p = this.stage.pointOf?.(this.shot.on);
      if (p) {
        const { dir } = this._dir();
        const d = this.shot.distance || 7;
        this.wantLook.copy(p);
        this.wantPos.copy(p).addScaledVector(new THREE.Vector3(dir.x, 0, dir.z).normalize(), d).setY(p.y + d * 0.35);
        return;
      }
    }
    if (this.followFn && performance.now() < this.followUntil) {
      const p = this.followFn();
      this.wantLook.set(p.x, p.y + 2, p.z);
      this.wantPos.set(p.x * 0.3, Math.max(4, p.y * 0.6 + 3), 15);
      return;
    }
    if (this.shot.shot === 'focus') {
      const list = (this.shot.on || []).map((r) => this.director.actor(r)).filter((a) => a && a.visible);
      if (list.length) {
        const c = new THREE.Vector3();
        let minX = Infinity, maxX = -Infinity, maxH = 0;
        for (const a of list) { c.add(a.pos); minX = Math.min(minX, a.pos.x); maxX = Math.max(maxX, a.pos.x); maxH = Math.max(maxH, a.h); }
        c.divideScalar(list.length);
        const spread = maxX - minX;
        const dist = Math.max(5.2, spread * 0.95 + maxH * 2.2 + 2);
        const { dir } = this._dir();
        const flat = new THREE.Vector3(dir.x, 0, dir.z).normalize();
        this.wantLook.set(c.x, c.y + gy + maxH * 0.55, c.z);
        this.wantPos.set(c.x * 0.85, c.y + gy + maxH * 0.6 + 1.3, c.z).addScaledVector(flat, dist);
        return;
      }
    }
    // Wide: the stage's camera, pulled back if the crowd is wider than the view.
    const target = new THREE.Vector3(...this.stage.wide.target);
    const { dir, len } = this._dir();
    let minX = -6, maxX = 6;
    for (const a of actors) { minX = Math.min(minX, a.pos.x - a.w / 2); maxX = Math.max(maxX, a.pos.x + a.w / 2); }
    const aspect = this.camera.aspect || 16 / 9;
    const need = ((maxX - minX) / 2 + 1) / (Math.tan((this.camera.fov * Math.PI) / 360) * aspect);
    const dist = Math.max(len, need);
    this.wantLook.copy(target);
    this.wantPos.copy(target).addScaledVector(dir, dist);
  }

  update(dt, t) {
    this._compute();
    const k = Math.min(1, dt * 1.4);
    this.pos.lerp(this.wantPos, k);
    this.look.lerp(this.wantLook, k);
    const shake = (this.stage.shake?.() || 0) + (this.director.shakeAmt || 0);
    this.director.shakeAmt = Math.max(0, (this.director.shakeAmt || 0) - dt * 0.3);
    this.camera.position.set(
      this.pos.x + Math.sin(t * 0.13) * 0.35 + (Math.random() - 0.5) * shake,
      this.pos.y + Math.sin(t * 0.17) * 0.15 + (Math.random() - 0.5) * shake,
      this.pos.z,
    );
    this.camera.lookAt(this.look);
  }
}

export class StoryDirector {
  /**
   * @param {{engine, characters, manifest, host:HTMLElement, lang:'ar'|'en', bundle:object,
   *          options?:object, labels?:object, audio?:object}} p
   */
  constructor({ engine, characters, manifest, host, lang, bundle, options = {}, labels = {}, picks = null, extras = null }) {
    this.age = cleanAge(extras?.age); // optional age typed by the operator ("askAge")
    this.picks = picks; // { roleId: characterId } chosen by the operator (roles with "pick": true)
    this.engine = engine;
    this.characters = characters;
    this.manifest = manifest;
    this.host = host;
    this.lang = lang === 'en' ? 'en' : 'ar';
    this.bundle = bundle; // from storyLoader.loadStory(): { story, stage, common, baseUrl }
    this.story = bundle.story;
    this.common = bundle.common;
    this.shakeAmt = 0;
    this.options = options;
    this.labels = labels;
    this.stopped = false;
    this.actors = new Map(); // member id → Actor
    this._offs = [];
    this._wakers = new Set();
  }

  L(obj) { return obj?.[this.lang] ?? obj?.en ?? ''; }

  actor(role) {
    if (!this.cast) return null;
    const m = this.cast[role];
    return m ? this.actors.get(m.id) : null;
  }

  visibleActors() { return Array.from(this.actors.values()).filter((a) => a.visible); }

  /** who → list of actors. */
  resolve(who) {
    const list = Array.isArray(who) ? who : [who];
    const out = [];
    for (const w of list) {
      if (this.roleIds.includes(w)) { const a = this.actor(w); if (a) out.push(a); }
      else if (w === 'main') this.roleIds.forEach((r) => { const a = this.actor(r); if (a) out.push(a); });
      else if (w === 'helpers') this.cast.helpers.forEach((m) => out.push(this.actors.get(m.id)));
      else if (/^team\d$/.test(w)) (this.cast.teams[Number(w[4])]?.members || []).forEach((m) => out.push(this.actors.get(m.id)));
      else if (w === 'all') this.cast.all.forEach((m) => out.push(this.actors.get(m.id)));
    }
    return [...new Set(out.filter(Boolean))];
  }

  /** Arrange actors around a stage mark: walkers in front rows, flyers above, still ones at the back. */
  formation(actors, mark) {
    const out = new Map();
    const gap = 0.28;
    const rowsOf = (list, perRow) => { const rows = []; for (let i = 0; i < list.length; i += perRow) rows.push(list.slice(i, i + perRow)); return rows; };
    const lay = (list, perRow, rowFn) => {
      rowsOf(list, perRow).forEach((row, r) => {
        const total = row.reduce((s, a) => s + a.w, 0) + gap * (row.length - 1);
        let x = mark.x - total / 2 + (r % 2 ? 0.45 : 0);
        for (const a of row) {
          const p = rowFn(r);
          out.set(a, { x: THREE.MathUtils.clamp(x + a.w / 2, -10.5, 10.5), y: p.y, z: p.z });
          x += a.w + gap;
        }
      });
    };
    const per = mark.wide ? 14 : 9;
    lay(actors.filter((a) => a.kind === 'ground'), per, (r) => ({ y: 0, z: mark.z - r * 1.25 }));
    lay(actors.filter((a) => a.kind === 'air'), 8, (r) => ({ y: 2.7 + r * 1.15, z: mark.z - 0.9 - r * 0.4 }));
    lay(actors.filter((a) => a.kind === 'still'), 10, (r) => ({ y: 0, z: mark.z - 2.4 - r * 1.2 }));
    return out;
  }

  markFor(name) {
    return this.stage.marks[name] || this.stage.marks.front || { x: 0, z: 0 };
  }

  /** Run one action from the script. */
  act(a) {
    const ctx = {
      action: a, cast: this.cast, actor: (r) => this.actor(r) || null,
      sfx: (n) => this.music.sfx(n), camera: this.cam,
    };
    const now = performance.now();
    const list = a.who ? this.resolve(a.who) : [];
    switch (a.do) {
      case 'gather':
      case 'move': {
        if (!list.length) break;
        const mark = this.markFor(a.to);
        if (list.length === 1 && a.do === 'move') {
          const one = list[0];
          one.chase = null; one.follow = null;
          one.goTo({ x: mark.x, y: one.kind === 'air' ? 2.2 : 0, z: mark.z });
        } else {
          for (const [actor, p] of this.formation(list, mark)) { actor.chase = null; actor.follow = null; actor.goTo(p); }
        }
        break;
      }
      case 'jump': list.forEach((x, i) => setTimeout(() => { x.jumpT = 0; x.jumpH = 1; }, i * 40)); break;
      case 'celebrate': list.forEach((x) => { x.celebrateUntil = now + (a.ms || 2600); }); break;
      case 'wiggle': list.forEach((x) => { x.wiggleT = 0; }); break;
      case 'spin': list.forEach((x) => { x.spinT = 0; }); break;
      case 'hide': list.forEach((x) => x.hide()); break;
      case 'show': list.forEach((x) => x.show()); break;
      case 'chase': {
        if (a.target) {
          const leader = this.actor(a.target);
          if (leader) list.forEach((x, i) => { x.show(); x.follow = { actor: leader, t: 0, dur: 5, offset: 1.4 + i * 1.2 }; });
        } else {
          list.forEach((x) => { x.show(); x.chase = { t: 0, dur: 6, ph: Math.random() * 6 }; });
        }
        break;
      }
      case 'effect':
        try {
          if (GENERIC_EFFECTS.includes(a.name) && !this.stage.effects?.[a.name]) this.genericEffect(a);
          else this.stage.effects?.[a.name]?.(ctx);
        } catch (err) { console.warn('[story] effect failed', a.name, err); }
        break;
      case 'object': this.stage.animateObject?.(a.name, a); break;
      case 'sfx': this.music.sfx(a.name); break;
      default: break;
    }
  }

  /** Where an effect happens: a mark, an object, or a role ("at"). */
  pointFor(at) {
    if (!at) return null;
    const actor = this.roleIds.includes(at) ? this.actor(at) : null;
    if (actor) return actor.sprite.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, actor.h * 0.6, 0));
    return this.stage.pointOf?.(at) || null;
  }

  /** Effects every stage has: burst (confetti), glow (sparkles on someone), shake, flash. */
  genericEffect(a) {
    const at = this.pointFor(a.at || a.target) || new THREE.Vector3(...this.stage.wide.target);
    switch (a.name) {
      case 'burst': this.stage.burst(at, { count: a.count || 120, speed: 4, size: 0.35, life: 2.4 }); this.music.sfx('sparkle'); break;
      case 'glow': this.stage.burst(at, { count: 40, colors: ['#ffffff', '#ffe680', '#b9f5ff'], speed: 1.6, gravity: 0.3 }); break;
      case 'shake': this.shakeAmt = a.amount || 0.5; break;
      case 'flash': this.ui.flash(); break;
      default: break;
    }
  }

  vars() {
    const c = this.cast;
    const helperNames = c.helpers.map((m) => m.name);
    const helpersCall = c.teams.length ? joinNames(c.teams.map((t) => t.name), this.lang, 5) : joinNames(helperNames, this.lang, 6);
    return {
      ...Object.fromEntries(this.roleIds.map((r) => [r, c[r]?.name])),
      helpersCall, everyoneCall: c.size <= 6 ? joinNames(c.all.map((m) => m.name), this.lang, 6) : (this.lang === 'ar' ? 'كلُّ الأصدقاء' : 'all the friends'),
      count: c.size,
      age: this.age || undefined,
      ageText: this.age ? ageText(this.age, this.lang) : undefined,
    };
  }

  async say(text) {
    if (this.stopped) return;
    const names = this.cast.all.map((m) => m.name);
    this.ui.subtitle(text, names);
    const now = performance.now();
    for (const m of this.cast.all) if (text.includes(m.name)) { const a = this.actors.get(m.id); if (a) a.talkUntil = now + Narrator.estimateMs(text); }
    await this.narrator.speak(text);
    for (const a of this.actors.values()) a.talkUntil = 0;
    if (!this.stopped) await pause(this, this.options.lineGapMs ?? 280);
  }

  async castIntro() {
    const C = this.common.cast;
    this.cam.set({ shot: 'wide' });
    await this.say(this.L(this.common.castIntro));
    const front = this.markFor('front');
    let side = 0;
    const lineup = [];
    for (const def of this.cast.roles) {
      const role = def.id;
      if (this.stopped) return;
      const a = this.actor(role);
      if (!a) continue;
      const off = this.markFor(side++ % 2 ? 'offR' : 'offL');
      a.place({ x: off.x, y: a.kind === 'air' ? 2.4 : 0, z: front.z + 0.8 });
      a.goTo({ x: front.x, y: a.kind === 'air' ? 1.8 : 0, z: front.z + 0.8 });
      this.cam.set({ shot: 'focus', on: [role] });
      this.ui.showRole({ title: this.cast[role].title, name: this.cast[role].name, image: a.image, flipped: a.flipped });
      this.music.sfx('pop');
      await pause(this, 900);
      a.jumpT = 0; a.jumpH = 1.1;
      // The role's own line (story.json → roles[].cast), the default line, or a generic one.
      const line = def.cast ? this.L(def.cast) : C[role] ? this.L(C[role]) : this.L(C.generic || { ar: 'وفي دور {title}… {name}!', en: 'As {title}… {name}!' });
      await this.say(fillText(line, { name: this.cast[role].name, title: this.cast[role].title }));
      this.ui.hideRole();
      lineup.push(a);
      for (const [actor, p] of this.formation(lineup, { x: front.x + 4.5, z: front.z - 0.6 })) actor.goTo(p);
    }
    if (this.stopped) return;
    // Helpers: everyone hears their own name.
    const helpers = this.cast.helpers;
    if (helpers.length) {
      this.cam.set({ shot: 'wide' });
      const chip = (m) => ({ name: m.name, image: this.actors.get(m.id)?.image, flipped: this.actors.get(m.id)?.flipped });
      if (this.cast.teams.length) {
        for (const team of this.cast.teams) {
          if (this.stopped) return;
          const acts = team.members.map((m) => this.actors.get(m.id));
          for (const [actor, p] of this.formation(acts, this.markFor('front2'))) actor.goTo(p);
          acts.forEach((x) => { x.celebrateUntil = performance.now() + 1800; });
          this.ui.showChips(team.name, team.members.map(chip));
          this.music.sfx('pop');
          await this.say(fillText(this.L(C.team), { team: team.name, names: joinNames(team.members.map((m) => m.name), this.lang, 99) }));
          for (const [actor, p] of this.formation(this.resolve('helpers'), this.markFor('village'))) actor.goTo(p);
        }
      } else {
        const acts = helpers.map((m) => this.actors.get(m.id));
        acts.forEach((x) => { x.show(); x.celebrateUntil = performance.now() + 2200; });
        this.ui.showChips(null, helpers.map(chip));
        await this.say(fillText(this.L(this.story.helpers?.cast || C.helpers), { names: joinNames(helpers.map((m) => m.name), this.lang, 99) }));
      }
      this.ui.hideChips();
    }
  }

  async runScene(scene) {
    if (scene.cast) return this.castIntro();
    if (scene.act && scene.act !== this.stage.act) this.stage.setAct(scene.act);
    if (scene.mood) this.stage.setMood(scene.mood);
    this.cam.set(scene.camera);
    for (const a of scene.start || []) this.act(a);
    const v = this.vars();
    for (const line of scene.say || []) {
      if (this.stopped) return;
      await this.say(fillText(this.L(line), v));
    }
    if (this.stopped) return;
    for (const a of scene.end || []) this.act(a);
    await pause(this, (scene.end?.length ? 1300 : 350) + (scene.hold || 0));
  }

  /** Play the whole story. Resolves when it ends or is stopped. */
  async run() {
    const sources = this.characters.storyCast();
    if (!sources.length) throw new Error('no drawings in the world');
    const bySrc = new Map(sources.map((s) => [s.id, s]));
    this.cast = assignRoles(sources, { lang: this.lang, roles: this.story.roles, helpers: this.story.helpers, picks: this.picks });
    this.cast.age = this.age; // scenes with "requires": ["age"] play only when an age was typed
    this.roleIds = this.cast.roles.map((r) => r.id);

    // Stage, camera, actors.
    this.stage = await buildStage(this.bundle.stage, { renderer: this.engine.renderer, baseUrl: this.bundle.baseUrl });
    // story.json "ageObjects": show exactly <age> of the numbered things (e.g. candle-1 … candle-10).
    const ao = this.story.ageObjects;
    if (this.age && ao && Array.isArray(ao.prefixes)) {
      const max = Math.max(1, Math.min(50, ao.max || 10));
      const shown = Math.min(this.age, max);
      for (let i = 1; i <= max; i++) for (const p of ao.prefixes) this.stage.animateObject?.(`${p}${i}`, { visible: i <= shown, ms: 0 });
    }
    // Actors live in their own group, lifted to the stage's ground height (HTML stages may differ).
    this.actorsRoot = new THREE.Group();
    this.actorsRoot.name = 'story-actors';
    this.actorsRoot.position.y = this.stage.groundY || 0;
    this.stage.scene.add(this.actorsRoot);
    const container = this.engine.container;
    this.camera = new THREE.PerspectiveCamera(this.stage.wide.fov || 50, (container.clientWidth || 16) / (container.clientHeight || 9), 0.1, 220);
    const size = this.cast.size;
    const base = (size <= 5 ? 2.1 : size <= 12 ? 1.75 : size <= 20 ? 1.5 : 1.3) * (this.stage.actorScale || 1);
    for (const m of this.cast.all) {
      const mult = m.role === this.roleIds[0] ? 1.25 : m.role === 'helper' ? 1 : 1.12;
      const a = new Actor(m, bySrc.get(m.id), (m.kind === 'still' ? base * 1.1 : base) * mult, this.actorsRoot);
      const off = this.stage.marks[Math.random() < 0.5 ? 'offL' : 'offR'];
      a.place({ x: off.x * 1.15, y: m.kind === 'air' ? 3 : 0, z: 1.5 });
      this.actors.set(m.id, a);
    }
    this.cam = new StoryCamera(this.camera, this.stage, this);
    this.music = new StoryMusic();
    this.narrator = new Narrator({ lang: this.lang, ...(this.options.voice || {}), preferred: this.options.voice?.preferred?.[this.lang] || [] });
    await this.narrator.init();
    this.narrator.setNames(this.cast.all.map((m) => m.name));

    // UI + take over the screen.
    this.ui = new StoryUI(this.host, { dir: this.lang === 'ar' ? 'rtl' : 'ltr', onStop: () => this.stop(), labels: this.labels });
    this.engine.setRenderOverride({ scene: this.stage.scene, camera: this.camera });
    this._offs.push(this.engine.onFrame((dt, t) => {
      const now = performance.now();
      this.stage.update(t, dt);
      for (const a of this.actors.values()) a.update(dt, t, now);
      this.cam.update(dt, t);
    }));
    requestAnimationFrame(() => this.ui.curtainOpen());
    if (this.options.music !== false) this.music.start(this.story.music);

    const scenes = this.story.scenes.filter((s) => s.cast ? this.options.castIntro !== false : sceneApplies(s, this.cast));
    try {
      // Title card.
      const title = this.L(this.story.title);
      const subtitle = size === 1
        ? fillText(this.L(this.common.subtitleSolo), { hero: (this.cast[this.roleIds[0]] || this.cast.all[0])?.name }) // custom roles: the first part
        : fillText(this.L(this.common.subtitle), { count: size });
      this.ui.showTitle(title, subtitle);
      this.music.sfx('sparkle');
      await this.narrator.speak(`${title}.`);
      await pause(this, 1400);
      this.ui.hideTitle();

      for (let i = 0; i < scenes.length && !this.stopped; i++) {
        this.ui.setProgress(i / scenes.length);
        await this.runScene(scenes[i]);
      }
      this.ui.setProgress(1);

      if (!this.stopped) {
        // Finale + credits.
        this.ui.hideSubtitle();
        this.cam.set({ shot: 'wide' });
        for (const [actor, p] of this.formation(this.resolve('all'), this.markFor('front'))) actor.goTo(p);
        this.resolve('all').forEach((x) => { x.celebrateUntil = performance.now() + 6000; });
        this.music.sfx('fanfare');
        this.ui.showCredits({
          theEnd: this.L(this.common.theEnd),
          starring: this.L(this.common.credits),
          clap: this.L(this.common.clap),
          items: this.cast.all.map((m) => ({ role: m.role, title: m.title, name: m.name, image: this.actors.get(m.id)?.image, flipped: this.actors.get(m.id)?.flipped })),
        });
        await this.narrator.speak(`${this.L(this.common.theEnd)}! ${this.L(this.common.clap)}`);
        await pause(this, Math.min(14000, 5000 + size * 260));
      }
    } finally {
      await this.cleanup();
    }
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.narrator?.stop();
    for (const wake of Array.from(this._wakers)) wake();
  }

  async cleanup() {
    this.narrator?.stop();
    this.music?.dispose();
    this.ui?.curtainClose();
    await wait(450);
    for (const off of this._offs.splice(0)) off();
    this.engine.setRenderOverride(null);
    for (const a of this.actors.values()) a.dispose(this.actorsRoot);
    this.actors.clear();
    this.stage?.dispose();
    this.ui?.destroy();
  }
}
