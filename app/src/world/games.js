/**
 * Doodle World — world games (v2.2): drawings that PLAY by themselves.
 *
 * A world turns its game on in world.json:
 *
 *   "game": {
 *     "type": "football",
 *     "field":  { "min": [-10, 0, 2], "max": [10, 0, 11] },        // x = length (goal to goal), z = width
 *     "goals":  { "a": { "x": -10, "z": [5.3, 7.7] },               // team a DEFENDS this goal…
 *                 "b": { "x":  10, "z": [5.3, 7.7] } },             // …and attacks this one
 *     "teams":  { "a": { "name": { "ar": "الأحمر", "en": "Red" },  "color": "#e53935" },
 *                 "b": { "name": { "ar": "الأزرق", "en": "Blue" }, "color": "#1e88e5" } },
 *     "ball":   { "radius": 0.3 },
 *     "scoreboard": { "position": [0, 6.4, -4.2], "size": [5.2, 1.6] }   // optional
 *   }
 *
 * Character types with movement profile "player" (field player) or "keeper" (goalkeeper)
 * and an optional "team": "a" | "b" join the game. Without a team they are balanced
 * automatically. Players chase the ball, dribble, pass and shoot; keepers slide along
 * their goal line and clear the ball. A goal shows "GOAL!", updates the scoreboard and
 * the scoring team jumps for joy. With nobody on the pitch the ball rests on the spot.
 *
 * Everything is built here (ball, scoreboard, pop-up) — scene.html only draws the pitch.
 */

import * as THREE from 'three';
import { emit } from '../core/events.js';

const KICK_RANGE = 0.62;

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return { tex: t, canvas: c };
}

function ballTexture() {
  return canvasTex(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#fbfbf6';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1d1d24';
    // pentagon patches on an equirectangular map
    const spots = [[0.1, 0.5], [0.35, 0.22], [0.35, 0.78], [0.6, 0.5], [0.85, 0.22], [0.85, 0.78], [0.1, 0.05], [0.6, 0.95], [0.6, 0.05], [0.1, 0.95]];
    for (const [u, v] of spots) {
      const cx = u * w, cy = v * h, r = 15;
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
        ctx[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * r * (v < 0.1 || v > 0.9 ? 2.2 : 1), cy + Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
    }
  }).tex;
}

function K_round(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function lang() {
  return (document.documentElement.lang || 'ar').startsWith('ar') ? 'ar' : 'en';
}

export function createGame(manifest, engine) {
  const cfg = manifest?.game;
  if (!cfg || cfg.type !== 'football') return null;
  return new FootballGame(cfg, engine);
}

class FootballGame {
  constructor(cfg, engine) {
    this.cfg = cfg;
    this.engine = engine;
    const f = cfg.field || { min: [-10, 0, 2], max: [10, 0, 11] };
    this.minX = f.min[0]; this.maxX = f.max[0];
    this.minZ = f.min[2]; this.maxZ = f.max[2];
    this.groundY = f.min[1] || 0;
    this.cx = (this.minX + this.maxX) / 2;
    this.cz = (this.minZ + this.maxZ) / 2;
    const g = cfg.goals || {};
    this.goals = {
      a: { x: g.a?.x ?? this.minX, z: g.a?.z || [this.cz - 1.2, this.cz + 1.2] },
      b: { x: g.b?.x ?? this.maxX, z: g.b?.z || [this.cz - 1.2, this.cz + 1.2] },
    };
    this.r = cfg.ball?.radius || 0.3;
    this.score = { a: 0, b: 0 };
    this.players = new Map(); // id → { rec, team, keeper, kickCd, home }
    this.state = 'play';
    this.stateT = 0;
    this.lastTouch = null;

    this.group = new THREE.Group();
    this.group.name = 'game';
    // ball
    const geo = new THREE.SphereGeometry(this.r, 24, 16);
    this.ball = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.55 }));
    this.ball.castShadow = true;
    this.group.add(this.ball);
    // soft contact shadow (works even when real shadows are off on weak devices)
    const sh = canvasTex(64, 64, (ctx) => {
      const gr = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
      gr.addColorStop(0, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, 64, 64);
    }).tex;
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(this.r * 3, this.r * 3), new THREE.MeshBasicMaterial({ map: sh, transparent: true, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.group.add(this.shadow);
    this.pos = new THREE.Vector3(this.cx, this.groundY + this.r, this.cz);
    this.vel = new THREE.Vector3();
    this.vy = 0;
    this.h = 0; // ball height above the grass (lofted kicks)

    this._makeScoreboard();
    this._makePopup();
    engine.scene.add(this.group);
    this._place();
  }

  /* ---------------------------------------------------------------- UI */
  _makeScoreboard() {
    const sb = this.cfg.scoreboard;
    if (!sb) return;
    const { tex, canvas } = canvasTex(512, 160, () => {});
    this.sbCanvas = canvas; this.sbTex = tex;
    const [w, h] = sb.size || [5.2, 1.6];
    this.sb = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    this.sb.position.set(...(sb.position || [0, 6, -4]));
    if (sb.rotationY) this.sb.rotation.y = sb.rotationY;
    this.group.add(this.sb);
    this._drawScore();
  }

  _drawScore() {
    if (!this.sbCanvas) return;
    const ctx = this.sbCanvas.getContext('2d');
    const W = 512, H = 160, L = lang();
    const ta = this.cfg.teams?.a || {}, tb = this.cfg.teams?.b || {};
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#13172b';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#ffcf33'; ctx.lineWidth = 8; ctx.strokeRect(4, 4, W - 8, H - 8);
    const block = (x, color, name, score) => {
      ctx.fillStyle = color || '#888';
      K_round(ctx, x, 16, 200, 44, 12); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '800 32px "Baloo Bhaijaan 2","Baloo 2",Tahoma,Arial,sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText((name && (name[L] || name.en)) || '', x + 100, 40);
      ctx.font = '800 92px "Baloo 2",Arial,sans-serif';
      ctx.fillStyle = '#ffe9a6';
      ctx.fillText(String(score), x + 100, 112);
    };
    // team a on the left of the screen (its goal is on the left)
    block(22, ta.color, ta.name, this.score.a);
    block(W - 222, tb.color, tb.name, this.score.b);
    ctx.fillStyle = '#ffcf33';
    ctx.font = '800 80px "Baloo 2",Arial,sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(':', W / 2, 106);
    this.sbTex.needsUpdate = true;
  }

  _makePopup() {
    const L = lang();
    const { tex } = canvasTex(512, 200, (ctx, w, h) => {
      ctx.font = '900 120px "Baloo Bhaijaan 2","Baloo 2",Tahoma,Arial,sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const word = L === 'ar' ? 'هدف!' : 'GOAL!';
      ctx.lineWidth = 18; ctx.strokeStyle = '#2b1d5c'; ctx.strokeText(word, w / 2, h / 2 + 6);
      const gr = ctx.createLinearGradient(0, 30, 0, 170);
      gr.addColorStop(0, '#fff6a8'); gr.addColorStop(1, '#ffb703');
      ctx.fillStyle = gr; ctx.fillText(word, w / 2, h / 2 + 6);
    });
    this.popup = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false }));
    this.popup.renderOrder = 999;
    this.popup.visible = false;
    this.group.add(this.popup);
  }

  _confetti(x, z) {
    const n = 60;
    const geo = new THREE.BufferGeometry();
    const p = new Float32Array(n * 3), col = new Float32Array(n * 3), v = [];
    const palette = [[1, .3, .3], [1, .85, .2], [.3, .7, 1], [.4, .9, .4], [1, .5, .9]];
    for (let i = 0; i < n; i++) {
      p[i * 3] = x; p[i * 3 + 1] = 1.2; p[i * 3 + 2] = z;
      const c = palette[i % palette.length]; col.set(c, i * 3);
      v.push([(Math.random() - .5) * 5, 3 + Math.random() * 4, (Math.random() - .5) * 5]);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, depthWrite: false });
    const pts = new THREE.Points(geo, mat);
    this.group.add(pts);
    let life = 0;
    const un = this.engine.onFrame((dt) => {
      life += dt;
      for (let i = 0; i < n; i++) {
        v[i][1] -= 5 * dt;
        p[i * 3] += v[i][0] * dt; p[i * 3 + 1] = Math.max(0.05, p[i * 3 + 1] + v[i][1] * dt); p[i * 3 + 2] += v[i][2] * dt;
      }
      geo.attributes.position.needsUpdate = true;
      mat.opacity = Math.max(0, 1 - life / 2.4);
      if (life > 2.4) { un(); this.group.remove(pts); geo.dispose(); mat.dispose(); }
    });
  }

  /* ----------------------------------------------------------- players */
  /** A drawing joins the game. type = resolved character type. */
  addPlayer(rec, type) {
    const keeper = type.movement.profile === 'keeper';
    let team = type.team;
    if (!team) {
      const n = { a: 0, b: 0 };
      for (const p of this.players.values()) n[p.team]++;
      team = n.a <= n.b ? 'a' : 'b';
    }
    const p = { rec, team, keeper, kickCd: 0.5 + Math.random(), jitter: Math.random() * Math.PI * 2, speed: (type.movement.speed || 2.4) * (0.9 + Math.random() * 0.25) };
    this.players.set(rec.id, p);
    // walk on from the side of the own half
    const own = this.goals[team].x;
    rec.sprite.position.set(own + Math.sign(this.cx - own) * 2.5, this.groundY, team === 'a' ? this.minZ + 0.3 : this.maxZ - 0.3);
    return p;
  }

  removePlayer(id) { this.players.delete(id); }

  _teamList(team) { return [...this.players.values()].filter((p) => p.team === team && !p.rec.dead); }

  /* -------------------------------------------------------------- tick */
  update(dt, t) {
    this.stateT += dt;
    if (this.state === 'goal') {
      // ball sits in the net, scorers celebrate
      const k = this.stateT;
      this.popup.visible = true;
      const s = Math.min(1, k * 3) * (1 + Math.sin(k * 8) * 0.04);
      const ps = this.cfg.popupScale || 1;
      this.popup.scale.set(9 * s * ps, 3.5 * s * ps, 1);
      this.popup.position.set(this.cx, 4.6 + Math.sin(k * 3) * 0.15, this.cz);
      this.vel.multiplyScalar(Math.exp(-4 * dt));
      this._integrate(dt);
      if (k > 3.2) this._kickoff();
    } else if (this.state === 'kickoff') {
      if (this.stateT > 1.2) { this.state = 'play'; this.stateT = 0; }
    } else {
      this._integrate(dt);
    }
    this._place();
    // players move
    for (const p of this.players.values()) this._think(p, dt, t);
  }

  _kickoff() {
    this.popup.visible = false;
    this.pos.set(this.cx, this.groundY + this.r, this.cz);
    this.vel.set(0, 0, 0); this.h = 0; this.vy = 0;
    this.state = 'kickoff'; this.stateT = 0;
    this.scorer = null;
  }

  _integrate(dt) {
    // rolling friction + loft
    const fr = Math.exp(-(this.h > 0.01 ? 0.25 : 0.95) * dt);
    this.vel.x *= fr; this.vel.z *= fr;
    if (this.h > 0 || this.vy > 0) {
      this.vy -= 12 * dt;
      this.h += this.vy * dt;
      if (this.h <= 0) { this.h = 0; this.vy = Math.abs(this.vy) > 1.2 ? -this.vy * 0.35 : 0; }
    }
    const nx = this.pos.x + this.vel.x * dt;
    const nz = this.pos.z + this.vel.z * dt;
    // goals
    if (this.state === 'play') {
      for (const side of ['a', 'b']) {
        const gl = this.goals[side];
        const crossed = side === 'a' ? (nx < gl.x && this.pos.x >= gl.x) : (nx > gl.x && this.pos.x <= gl.x);
        if (crossed && nz > gl.z[0] && nz < gl.z[1] && this.h < 1.6) {
          this._goal(side === 'a' ? 'b' : 'a');
          this.pos.x = nx; this.pos.z = nz;
          return;
        }
      }
    }
    this.pos.x = nx; this.pos.z = nz;
    // walls (outside the goal mouths); inside the net keep it in a small box
    const inNet = this.state === 'goal';
    const lim = inNet ? 1.2 : 0;
    if (!inNet) {
      if (this.pos.x < this.minX + this.r) { this.pos.x = this.minX + this.r; this.vel.x = Math.abs(this.vel.x) * 0.6; }
      if (this.pos.x > this.maxX - this.r) { this.pos.x = this.maxX - this.r; this.vel.x = -Math.abs(this.vel.x) * 0.6; }
    } else {
      this.pos.x = THREE.MathUtils.clamp(this.pos.x, this.minX - lim, this.maxX + lim);
    }
    if (this.pos.z < this.minZ + this.r) { this.pos.z = this.minZ + this.r; this.vel.z = Math.abs(this.vel.z) * 0.6; }
    if (this.pos.z > this.maxZ - this.r) { this.pos.z = this.maxZ - this.r; this.vel.z = -Math.abs(this.vel.z) * 0.6; }
    // roll the ball mesh
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp > 0.01) {
      const axis = new THREE.Vector3(this.vel.z, 0, -this.vel.x).normalize();
      this.ball.rotateOnWorldAxis(axis, (sp * dt) / this.r);
    }
  }

  _place() {
    this.ball.position.set(this.pos.x, this.groundY + this.r + this.h, this.pos.z);
    this.shadow.position.set(this.pos.x, this.groundY + 0.02, this.pos.z);
    const s = 1 / (1 + this.h * 0.5);
    this.shadow.scale.set(s, s, 1);
  }

  _goal(team) {
    this.score[team]++;
    this.scorer = team;
    this.state = 'goal'; this.stateT = 0;
    this._drawScore();
    this._confetti(this.pos.x, this.pos.z);
    for (const p of this._teamList(team)) p.rec.mover?.bounce?.();
    emit('world:goal', { team, score: { ...this.score } });
  }

  _kick(p, target, power, loft = 0) {
    const d = new THREE.Vector3(target.x - this.pos.x, 0, target.z - this.pos.z);
    if (d.lengthSq() < 1e-4) d.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    d.normalize();
    // a little imprecision — children's games are messy
    const ang = (Math.random() - 0.5) * 0.35;
    const c = Math.cos(ang), s = Math.sin(ang);
    this.vel.set((d.x * c - d.z * s) * power, 0, (d.x * s + d.z * c) * power);
    if (loft) { this.vy = loft; this.h = Math.max(this.h, 0.01); }
    p.kickCd = 0.7 + Math.random() * 0.5;
    this.lastTouch = p.team;
    p.rec.mover?.kick?.();
  }

  _think(p, dt, t) {
    const sprite = p.rec.sprite;
    if (!sprite.parent) return;
    p.kickCd -= dt;
    const team = p.team;
    const ownX = this.goals[team].x;
    const oppTeam = team === 'a' ? 'b' : 'a';
    const oppGoal = this.goals[oppTeam];
    const dirToOpp = Math.sign(oppGoal.x - ownX);
    const me = sprite.position;
    let tx, tz, speed = p.speed;
    const ballDist = Math.hypot(this.pos.x - me.x, this.pos.z - me.z);

    if (this.state === 'goal') {
      // celebrate (scorers) / walk back (others)
      tx = me.x; tz = me.z; speed = 0;
    } else if (p.keeper) {
      const gz = (this.goals[team].z[0] + this.goals[team].z[1]) / 2;
      const half = (this.goals[team].z[1] - this.goals[team].z[0]) / 2 + 0.3;
      tx = ownX + dirToOpp * 0.7;
      tz = THREE.MathUtils.clamp(this.pos.z, gz - half, gz + half);
      speed = p.speed * 0.9;
      const near = Math.abs(this.pos.x - ownX) < 3.2;
      if (near && ballDist < 2.2 && this.state === 'play') { tx = this.pos.x; tz = this.pos.z; speed = p.speed * 1.2; }
      if (ballDist < KICK_RANGE && p.kickCd <= 0 && this.state === 'play') {
        this._kick(p, { x: this.cx + dirToOpp * 3, z: this.cz + (Math.random() - 0.5) * 6 }, 8.5, 4.5);
      }
    } else {
      const mates = this._teamList(team).filter((q) => !q.keeper);
      // closest field player of the team chases the ball
      let chaser = null, best = 1e9;
      for (const q of mates) {
        const d = Math.hypot(this.pos.x - q.rec.sprite.position.x, this.pos.z - q.rec.sprite.position.z);
        if (d < best) { best = d; chaser = q; }
      }
      if (chaser === p && this.state !== 'kickoff') {
        // approach from behind the ball, facing the opponent goal
        const gz = (oppGoal.z[0] + oppGoal.z[1]) / 2;
        const aim = new THREE.Vector2(oppGoal.x - this.pos.x, gz - this.pos.z).normalize();
        tx = this.pos.x - aim.x * 0.45;
        tz = this.pos.z - aim.y * 0.45;
        speed = p.speed * 1.15;
        if (ballDist < KICK_RANGE && p.kickCd <= 0 && this.h < 0.6) {
          const toGoal = Math.abs(oppGoal.x - this.pos.x);
          if (toGoal < 7) {
            // shoot!
            this._kick(p, { x: oppGoal.x + dirToOpp, z: THREE.MathUtils.lerp(oppGoal.z[0] + 0.2, oppGoal.z[1] - 0.2, Math.random()) }, 9 + Math.random() * 3, Math.random() < 0.3 ? 2.5 : 0);
          } else {
            // pass to a team-mate further forward, or dribble
            const ahead = mates.filter((q) => q !== p && (q.rec.sprite.position.x - me.x) * dirToOpp > 1.5);
            if (ahead.length && Math.random() < 0.55) {
              const m = ahead[Math.floor(Math.random() * ahead.length)].rec.sprite.position;
              this._kick(p, { x: m.x + dirToOpp * 0.8, z: m.z }, 6.5);
            } else {
              this._kick(p, { x: this.pos.x + dirToOpp * 3, z: this.pos.z + (gz - this.pos.z) * 0.4 + (Math.random() - 0.5) * 2 }, 3.4);
            }
          }
        }
      } else {
        // formation: spread over the width, shifted with the ball
        const idx = mates.indexOf(p);
        const n = Math.max(1, mates.length);
        const lane = (idx + 0.5) / n;
        const depth = this.state === 'kickoff' ? 0.3 : 0.45;
        const baseX = THREE.MathUtils.lerp(ownX, this.cx, depth + (idx % 2) * 0.35);
        tx = THREE.MathUtils.clamp(baseX + (this.pos.x - this.cx) * 0.55 + dirToOpp * 0.8, this.minX + 0.6, this.maxX - 0.6);
        if (this.state === 'kickoff') tx = (tx - this.cx) * dirToOpp < 0 ? tx : this.cx - dirToOpp * 1.2;
        tz = THREE.MathUtils.lerp(this.minZ + 0.8, this.maxZ - 0.8, lane) + Math.sin(t * 0.7 + p.jitter) * 0.6;
        tz = THREE.MathUtils.lerp(tz, this.pos.z, 0.25);
        speed = p.speed * 0.75;
      }
    }
    const dx = tx - me.x, dz = tz - me.z;
    const dist = Math.hypot(dx, dz);
    const moving = dist > 0.08 && speed > 0;
    if (moving) {
      const step = Math.min(dist, speed * dt);
      me.x += (dx / dist) * step;
      me.z += (dz / dist) * step;
    }
    p.rec.mover?.steer?.(moving ? dx : 0, moving, this.state === 'goal' && p.team === this.scorer);
  }

  dispose() {
    this.group.traverse((o) => {
      o.geometry?.dispose?.();
      if (o.material) { o.material.map?.dispose?.(); o.material.dispose?.(); }
    });
    this.group.parent?.remove(this.group);
    this.players.clear();
  }
}
