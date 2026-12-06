/**
 * Doodle World — Story stage editor (app/stage-editor.html).
 *
 * Open:  npm run serve → http://localhost:8080/stage-editor.html?story=<story-id>
 *
 *  - Objects: click anything in the 3D view (or the list) → move / rotate / resize / hide it,
 *    give it a label (a friendly name the story can use: { "do": "object", "name": "<label>" }).
 *    Keys: arrows = move X/Z (Shift ×10) · PageUp/PageDown = Y · + / - = size · H = hide/show.
 *  - Marks: the places actors go ("to": "front"); type values or click 📍 then click the ground.
 *  - Camera: frame the view you like → "use the current view as the story camera".
 *  - ▶ Preview: plays the story here with N test drawings (narrator voice included).
 *  - 💾 Save: writes stage.json (Chrome/Edge ask where — choose app/stories/<id>/stage.json),
 *    other browsers download it.
 * Nothing here is used by the client screen; it only edits files.
 */

import * as THREE from 'three';
import { buildStage } from '../stages.js';
import { loadStoryIndex, loadStory } from '../storyLoader.js';
import { validateStage, validateStory, BUILTIN_STAGES } from '../storyFormat.js';
import { createScriptEditor } from './scriptEditor.js';
import { prettyJson } from '../prettyJson.js';

const $ = (id) => document.getElementById(id);
const r3 = (v) => Math.round(v * 1000) / 1000;
const deg = (r) => r3(THREE.MathUtils.radToDeg(r));
const clone = (o) => JSON.parse(JSON.stringify(o ?? null));
const h = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v !== null && v !== undefined) n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
};

const S = {
  id: null, bundle: null, def: null, stage: null,
  original: new Map(), touched: new Set(), selected: null, selMark: null, placing: null,
  expanded: new Set(), helpers: null, pins: null, dummies: null, box: null,
  override: null, frameCbs: new Set(), director: null,
  story: null, dirtyStory: false, dirtyStage: false, script: null, worlds: [],
};

function setDirty(kind, v = true) {
  if (kind === 'story') S.dirtyStory = v; else S.dirtyStage = v;
  $('se-save-story').textContent = `💾 حفظ النص (story.json)${S.dirtyStory ? ' •' : ''}`;
  $('se-save').textContent = `💾 حفظ البيئة (stage.json)${S.dirtyStage ? ' •' : ''}`;
}
window.addEventListener('beforeunload', (e) => { if (S.dirtyStory || S.dirtyStage) { e.preventDefault(); e.returnValue = ''; } });

/** Names the story can use for objects: labels you gave + built-in stage names. */
function objectNames() {
  if (!S.stage) return [];
  const names = new Set(Object.keys(S.stage.labels || {}));
  if (S.def?.type === 'builtin') for (const n of BUILTIN_STAGES[S.def.builtin]?.objects || []) names.add(n);
  return [...names];
}

function status(msg, err = false) { const s = $('se-status'); s.textContent = msg; s.classList.toggle('err', !!err); }

// ───────────────────────────── renderer + orbit view

const view = $('se-view');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.outputColorSpace = THREE.SRGBColorSpace;
view.appendChild(renderer.domElement);
const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 400);
const orbit = { target: new THREE.Vector3(0, 1.5, 0), radius: 14, theta: 0, phi: 1.2 };

function setOrbitFrom(pos, target) {
  orbit.target.set(...target);
  const d = new THREE.Vector3(...pos).sub(orbit.target);
  orbit.radius = d.length();
  orbit.theta = Math.atan2(d.x, d.z);
  orbit.phi = Math.acos(THREE.MathUtils.clamp(d.y / orbit.radius, -1, 1));
}
function applyOrbit() {
  const { radius: r, theta, phi } = orbit;
  camera.position.set(orbit.target.x + r * Math.sin(phi) * Math.sin(theta), orbit.target.y + r * Math.cos(phi), orbit.target.z + r * Math.sin(phi) * Math.cos(theta));
  camera.lookAt(orbit.target);
}
function resize() {
  const w = view.clientWidth || 800, hgt = view.clientHeight || 450;
  renderer.setSize(w, hgt);
  camera.aspect = w / hgt; camera.updateProjectionMatrix();
  if (S.override?.camera) { S.override.camera.aspect = w / hgt; S.override.camera.updateProjectionMatrix(); }
}
window.addEventListener('resize', resize);

let drag = null;
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (S.override) return;
  drag = { x: e.clientX, y: e.clientY, moved: false, pan: e.button === 2 || e.shiftKey };
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
  drag.x = e.clientX; drag.y = e.clientY;
  if (drag.pan) {
    const k = orbit.radius * 0.0016;
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1);
    orbit.target.addScaledVector(right, -dx * k).addScaledVector(up, dy * k);
  } else {
    orbit.theta -= dx * 0.006;
    orbit.phi = THREE.MathUtils.clamp(orbit.phi - dy * 0.006, 0.05, Math.PI - 0.05);
  }
  applyOrbit();
});
renderer.domElement.addEventListener('pointerup', (e) => {
  if (drag && !drag.moved) pick(e);
  drag = null;
});
renderer.domElement.addEventListener('wheel', (e) => {
  e.preventDefault();
  orbit.radius = THREE.MathUtils.clamp(orbit.radius * (e.deltaY > 0 ? 1.1 : 0.9), 1, 200);
  applyOrbit();
}, { passive: false });

const clock = new THREE.Clock();
function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, clock.getDelta()), t = clock.elapsedTime;
  if (S.override) {
    S.frameCbs.forEach((cb) => cb(dt, t));
    renderer.render(S.override.scene, S.override.camera);
    return;
  }
  if (!S.stage) return;
  S.stage.update(t, dt);
  if (S.box && S.selected) S.box.update();
  renderer.render(S.stage.scene, camera);
}

// ───────────────────────────── loading a story

async function openStory(id) {
  status(`جارٍ تحميل ${id}…`);
  disposeStage();
  try {
    S.id = id;
    S.bundle = await loadStory(id, { fresh: true });
    S.story = clone(S.bundle.story);
    S.def = clone(S.bundle.stage);
    S.def.objects = S.def.objects || {};
    S.def.marks = S.def.marks || {};
    // Build WITHOUT the object changes first, to remember how everything looked originally.
    S.stage = await buildStage({ ...S.def, objects: {} }, { renderer, baseUrl: S.bundle.baseUrl });
    S.original.clear();
    for (const e of S.stage.listObjects()) S.original.set(e.key, snap(e.obj));
    const missing = S.stage.applyObjects(S.def.objects);
    S.touched = new Set(Object.keys(S.def.objects));
    if (!S.def.marks || !Object.keys(S.def.marks).length) S.def.marks = clone(S.stage.marks);
    S.helpers = new THREE.Group();
    S.helpers.name = 'editor-helpers';
    S.helpers.userData.storyTemp = true;
    S.stage.scene.add(S.helpers);
    S.box = new THREE.BoxHelper(new THREE.Object3D(), 0xffd166);
    S.box.visible = false;
    S.helpers.add(S.box);
    const cam = S.def.camera || { position: S.stage.wide.pos, target: S.stage.wide.target, fov: S.stage.wide.fov };
    camera.fov = cam.fov || 50;
    setOrbitFrom(cam.position, cam.target);
    applyOrbit(); resize();
    S.selected = null; S.selMark = null;
    history.replaceState(null, '', `?story=${encodeURIComponent(id)}`);
    S.pins = null;
    renderAll();
    setDirty('story', false); setDirty('stage', false);
    status(`${S.bundle.story.title?.ar || id} — ${S.def.type === 'html' ? `بيئة html: ${S.def.file}` : `مسرح جاهز: ${S.def.builtin}`} · ${S.stage.listObjects().length} شيء${missing.length ? ` · ⚠ أشياء غير موجودة في stage.json: ${missing.join(', ')}` : ''}`, !!missing.length);
  } catch (err) {
    console.error(err);
    status(`تعذّر التحميل: ${err.message}`, true);
  }
}

function disposeStage() {
  if (!S.stage) return;
  S.stage.dispose();
  S.stage = null;
}

function snap(o) {
  return { position: o.position.toArray().map(r3), rotation: [o.rotation.x, o.rotation.y, o.rotation.z].map(deg), scale: o.scale.toArray().map(r3), visible: o.visible };
}

// ───────────────────────────── stage.json from the current state

function collectDef() {
  const def = clone(S.def);
  const objects = {};
  const found = new Set();
  for (const e of S.stage.listObjects()) {
    found.add(e.key);
    // Only what you changed (HTML pages may animate other things by themselves).
    if (!S.touched.has(e.key) && !S.stage.labelOf(e.key)) continue;
    const cur = snap(e.obj);
    const orig = S.original.get(e.key) || cur;
    const out = {};
    const label = S.stage.labelOf(e.key);
    if (label) out.label = label;
    if (cur.visible !== orig.visible) out.visible = cur.visible;
    if (cur.position.some((v, i) => Math.abs(v - orig.position[i]) > 1e-3)) out.position = cur.position;
    if (cur.rotation.some((v, i) => Math.abs(v - orig.rotation[i]) > 0.05)) out.rotation = cur.rotation;
    if (cur.scale.some((v, i) => Math.abs(v - orig.scale[i]) > 1e-3)) out.scale = cur.scale.every((v) => Math.abs(v - cur.scale[0]) < 1e-3) ? cur.scale[0] : cur.scale;
    if (Object.keys(out).length) objects[e.key] = out;
  }
  // Keep entries we could not find (e.g. an object of a newer stage.html).
  for (const [k, v] of Object.entries(S.def.objects || {})) if (!found.has(k) && !S.stage.find(k)) objects[k] = v;
  def.objects = objects;
  return def;
}

const isModified = (key, obj) => {
  if (!S.touched.has(key)) return false;
  const o = S.original.get(key);
  if (!o) return false;
  const c = snap(obj);
  return c.visible !== o.visible || c.position.some((v, i) => Math.abs(v - o.position[i]) > 1e-3)
    || c.rotation.some((v, i) => Math.abs(v - o.rotation[i]) > 0.05) || c.scale.some((v, i) => Math.abs(v - o.scale[i]) > 1e-3);
};

// ───────────────────────────── objects tab

function renderTree() {
  const tree = $('se-tree');
  tree.innerHTML = '';
  const q = $('se-search').value.trim().toLowerCase();
  const list = S.stage.listObjects();
  const byPath = new Map(list.map((e) => [e.path, e]));
  for (const e of list) {
    const label = S.stage.labelOf(e.key);
    const text = `${label || ''} ${e.obj.name || ''} ${e.key}`.toLowerCase();
    if (q) { if (!text.includes(q)) continue; }
    else {
      // Collapsed parents hide their children.
      const parts = e.path.split('.');
      let hidden = false;
      for (let i = 1; i < parts.length; i++) { const p = byPath.get(parts.slice(0, i).join('.')); if (p && !S.expanded.has(p.key)) { hidden = true; break; } }
      if (hidden) continue;
    }
    const hasKids = list.some((x) => x.path.startsWith(`${e.path}.`));
    const eye = h('input', { type: 'checkbox', title: 'إظهار / إخفاء', onclick: (ev) => { ev.stopPropagation(); e.obj.visible = ev.target.checked; S.touched.add(e.key); afterEdit(); } });
    eye.checked = e.obj.visible;
    const node = h('div', { class: `se-node${S.selected === e.obj ? ' sel' : ''}${isModified(e.key, e.obj) ? ' mod' : ''}`, style: `padding-left:${6 + (q ? 0 : e.depth * 14)}px`, onclick: () => select(e.obj) },
      h('span', { class: 'tw', onclick: (ev) => { ev.stopPropagation(); if (S.expanded.has(e.key)) S.expanded.delete(e.key); else S.expanded.add(e.key); renderTree(); } }, hasKids ? (S.expanded.has(e.key) ? '▾' : '▸') : ''),
      eye,
      label ? h('span', { class: 'lbl' }, label) : null,
      h('span', {}, e.obj.name || e.obj.type),
      h('span', { class: 'key' }, e.key === e.obj.name ? '' : e.key));
    tree.append(node);
  }
}

function vecRow(title, values, step, onChange) {
  const inputs = values.map((v, i) => h('input', { type: 'number', step, value: v, oninput: (ev) => { const nv = parseFloat(ev.target.value); if (Number.isFinite(nv)) onChange(i, nv); } }));
  return h('div', { class: 'se-vec' }, h('span', {}, title), ...inputs);
}

function renderInspector() {
  const box = $('se-inspector');
  box.innerHTML = '';
  const obj = S.selected;
  if (!obj) { box.append(h('p', { class: 'se-note' }, 'اختر شيئاً من القائمة أو انقر عليه في المنظر.')); return; }
  const key = S.stage.keyOf(obj);
  const chain = [];
  for (let p = obj; p && p !== S.stage.root && p !== S.stage.scene; p = p.parent) if (S.stage.keyOf(p)) chain.unshift(p);
  box.append(
    h('h4', {}, `${obj.name || obj.type}`),
    h('div', { class: 'se-crumbs' }, chain.map((p) => h('button', { onclick: () => select(p) }, p.name || S.stage.keyOf(p)))),
    h('div', { class: 'se-mono' }, `key: ${key}`),
    h('label', { class: 'se-field' }, 'اسم تستخدمه في القصة (label)',
      h('input', { class: 'se-input', value: S.stage.labelOf(key) || '', placeholder: 'مثال: الطاولة', onchange: (ev) => setLabel(key, ev.target.value.trim()) })),
    h('label', { class: 'se-check' }, Object.assign(h('input', { type: 'checkbox', onchange: (ev) => { obj.visible = ev.target.checked; afterEdit(); } }), { checked: obj.visible }), 'ظاهر'),
    vecRow('المكان', obj.position.toArray().map(r3), 0.1, (i, v) => { obj.position.setComponent(i, v); afterEdit(false); }),
    vecRow('الدوران °', [obj.rotation.x, obj.rotation.y, obj.rotation.z].map(deg), 5, (i, v) => { const a = ['x', 'y', 'z'][i]; obj.rotation[a] = THREE.MathUtils.degToRad(v); afterEdit(false); }),
    vecRow('الحجم', obj.scale.toArray().map(r3), 0.05, (i, v) => { obj.scale.setComponent(i, v); afterEdit(false); }),
    h('div', { class: 'se-vec' }, h('span', {}, 'تكبير/تصغير'),
      Object.assign(h('input', { type: 'range', min: '0.1', max: '4', step: '0.05', style: 'grid-column: span 3', oninput: (ev) => { const k = parseFloat(ev.target.value); const base = obj.userData.__seScaleBase || (obj.userData.__seScaleBase = obj.scale.clone()); obj.scale.copy(base).multiplyScalar(k); afterEdit(false); } }), { value: '1' })),
    h('div', { class: 'se-row' },
      h('button', { class: 'se-btn small', onclick: () => { const o = S.original.get(key); if (!o) return; obj.position.set(...o.position); obj.rotation.set(...o.rotation.map(THREE.MathUtils.degToRad)); obj.scale.set(...o.scale); obj.visible = o.visible; delete obj.userData.__seScaleBase; afterEdit(); } }, '↺ الأصل'),
      h('button', { class: 'se-btn small', onclick: () => lookAtObj(obj) }, '🎯 انظر إليه'),
      obj.parent && S.stage.keyOf(obj.parent) ? h('button', { class: 'se-btn small', onclick: () => select(obj.parent) }, '↑ الأب') : null),
    h('p', { class: 'se-note' }, 'لوحة المفاتيح: الأسهم = تحريك (Shift ×10) · PageUp/PageDown = أعلى/أسفل · + / - = حجم · H = إخفاء/إظهار'),
    h('div', { class: 'se-mono' }, `في story.json:\n{ "do": "object", "name": "${S.stage.labelOf(key) || key}", "visible": false, "ms": 800 }\n{ "do": "object", "name": "${S.stage.labelOf(key) || key}", "by": [0, 1, 0], "scale": 1.5, "ms": 1500 }`),
  );
}

function setLabel(key, label) {
  for (const [l, k] of Object.entries(S.stage.labels)) if (k === key) delete S.stage.labels[l];
  if (label) {
    if (S.stage.labels[label] && S.stage.labels[label] !== key) { status(`الاسم "${label}" مستخدم لشيء آخر`, true); return; }
    S.stage.labels[label] = key;
  }
  afterEdit();
}

function select(obj) {
  S.selected = obj;
  delete obj?.userData?.__seScaleBase;
  if (obj) {
    S.box.setFromObject(obj); S.box.visible = true;
    // Open its parents in the list.
    const key = S.stage.keyOf(obj);
    const e = S.stage.listObjects().find((x) => x.key === key);
    if (e) { const parts = e.path.split('.'); for (let i = 1; i < parts.length; i++) { const p = S.stage.listObjects().find((x) => x.path === parts.slice(0, i).join('.')); if (p) S.expanded.add(p.key); } }
  } else S.box.visible = false;
  showTab('objects');
  renderTree(); renderInspector();
  $('se-tree').querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
}

let treeTimer = null;
function afterEdit(full = true) {
  setDirty('stage');
  if (S.selected) { S.box.setFromObject(S.selected); const k = S.stage.keyOf(S.selected); if (k) S.touched.add(k); }
  clearTimeout(treeTimer);
  treeTimer = setTimeout(() => { renderTree(); if (full) renderInspector(); }, full ? 0 : 250);
}

function lookAtObj(obj) {
  const b = new THREE.Box3().setFromObject(obj);
  if (b.isEmpty()) return;
  const c = b.getCenter(new THREE.Vector3());
  orbit.target.copy(c);
  orbit.radius = Math.max(3, b.getSize(new THREE.Vector3()).length() * 1.6);
  applyOrbit();
}

const raycaster = new THREE.Raycaster();
raycaster.params.Points = { threshold: 0.1 };
function pick(e) {
  const r = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  if (S.placing) {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(S.stage.groundY || 0));
    const p = raycaster.ray.intersectPlane(plane, new THREE.Vector3());
    if (p) { S.def.marks[S.placing].x = r3(p.x); S.def.marks[S.placing].z = r3(p.z); setDirty('stage'); }
    S.selMark = S.placing;
    S.placing = null;
    document.body.classList.remove('se-placing');
    renderMarks();
    return;
  }
  const targets = [];
  S.stage.root.traverse((o) => { if ((o.isMesh || o.isSprite) && o.visible && !insideHelpers(o)) targets.push(o); });
  const hit = raycaster.intersectObjects(targets, false).find((x) => visibleChain(x.object));
  if (!hit) { select(null); return; }
  let o = hit.object;
  while (o && !S.stage.keyOf(o)) o = o.parent;
  if (o) select(o);
}
const insideHelpers = (o) => { for (let p = o; p; p = p.parent) if (p === S.helpers || p.name === 'story-actors') return true; return false; };
const visibleChain = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };

window.addEventListener('keydown', (e) => {
  if (!S.selected || S.override || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return;
  const o = S.selected;
  const k = e.shiftKey ? 1 : 0.1;
  const moves = { ArrowLeft: [-k, 0, 0], ArrowRight: [k, 0, 0], ArrowUp: [0, 0, -k], ArrowDown: [0, 0, k], PageUp: [0, k, 0], PageDown: [0, -k, 0] };
  if (moves[e.key]) { o.position.add(new THREE.Vector3(...moves[e.key])); e.preventDefault(); afterEdit(); }
  else if (e.key === '+' || e.key === '=') { o.scale.multiplyScalar(1.05); afterEdit(); }
  else if (e.key === '-') { o.scale.multiplyScalar(1 / 1.05); afterEdit(); }
  else if (e.key === 'h' || e.key === 'H') { o.visible = !o.visible; afterEdit(); }
  else if (e.key === 'Escape') select(null);
});
$('se-search').addEventListener('input', renderTree);

// ───────────────────────────── marks tab

function pinLabel(text) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(43,33,88,.85)'; g.fillRect(0, 8, 256, 48);
  g.fillStyle = '#fff'; g.font = '700 34px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 33);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
  s.scale.set(1.6, 0.4, 1);
  return s;
}

let dummyTex = null;
function dummyTexture() {
  if (dummyTex) return dummyTex;
  const c = document.createElement('canvas'); c.width = 128; c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = '#ff9ecb'; g.beginPath(); g.ellipse(64, 96, 50, 60, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(46, 80, 11, 0, 7); g.arc(82, 80, 11, 0, 7); g.fill();
  g.fillStyle = '#222'; g.beginPath(); g.arc(47, 81, 5, 0, 7); g.arc(83, 81, 5, 0, 7); g.fill();
  dummyTex = new THREE.CanvasTexture(c); dummyTex.colorSpace = THREE.SRGBColorSpace;
  return dummyTex;
}

function renderPins() {
  if (S.pins) { S.helpers.remove(S.pins); S.pins.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose?.(); o.material?.dispose?.(); }); }
  S.pins = new THREE.Group();
  const gy = S.def.groundY || 0;
  const size = 1.75 * (S.def.actorScale || 1);
  for (const [name, m] of Object.entries(S.def.marks)) {
    const sel = name === S.selMark;
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 8), new THREE.MeshBasicMaterial({ color: sel ? 0xffd166 : 0x5b5fe9, depthTest: false }));
    pin.position.set(m.x, gy + (m.y || 0) + 0.6, m.z);
    pin.renderOrder = 999;
    const disc = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.4, 24), new THREE.MeshBasicMaterial({ color: sel ? 0xffd166 : 0x5b5fe9, side: THREE.DoubleSide, depthTest: false }));
    disc.rotation.x = -Math.PI / 2; disc.position.set(m.x, gy + 0.03, m.z); disc.renderOrder = 999;
    const lbl = pinLabel(name); lbl.position.set(m.x, gy + (m.y || 0) + 1.45, m.z); lbl.renderOrder = 1000;
    S.pins.add(pin, disc, lbl);
    if ($('se-dummies').checked && !/^off/.test(name)) {
      const d = new THREE.Sprite(new THREE.SpriteMaterial({ map: dummyTexture(), transparent: true, opacity: 0.85 }));
      d.material.userData.sharedMap = true;
      d.center.set(0.5, 0); d.scale.set(size * 0.8, size, 1);
      d.position.set(m.x + 0.6, gy + (m.y || 0), m.z);
      S.pins.add(d);
    }
  }
  S.helpers.add(S.pins);
}

function renderMarks() {
  const list = $('se-marks');
  list.innerHTML = '';
  for (const [name, m] of Object.entries(S.def.marks)) {
    const num = (axis) => h('input', { type: 'number', step: '0.1', value: m[axis], title: axis, oninput: (ev) => { const v = parseFloat(ev.target.value); if (Number.isFinite(v)) { m[axis] = v; setDirty('stage'); renderPins(); } } });
    list.append(h('div', { class: `se-mark${name === S.selMark ? ' sel' : ''}`, onclick: () => { S.selMark = name; renderPins(); list.querySelectorAll('.se-mark').forEach((x) => x.classList.toggle('sel', x.dataset.name === name)); }, 'data-name': name },
      h('b', {}, name), num('x'), num('z'),
      h('button', { class: 'se-btn small', title: 'ضع المكان بالنقر على الأرض', onclick: (ev) => { ev.stopPropagation(); S.placing = name; document.body.classList.add('se-placing'); status(`انقر على الأرض لوضع "${name}"`); } }, '📍'),
      h('button', { class: 'se-btn small danger', title: 'حذف', onclick: (ev) => { ev.stopPropagation(); delete S.def.marks[name]; setDirty('stage'); renderMarks(); } }, '✕')));
  }
  renderPins();
}

$('se-addmark').addEventListener('click', () => {
  const name = $('se-newmark').value.trim();
  if (!/^[A-Za-z][\w-]{0,31}$/.test(name)) { status('اسم المكان: حروف إنجليزية وأرقام فقط، مثل table أو stageLeft', true); return; }
  if (S.def.marks[name]) { status('هذا المكان موجود', true); return; }
  S.def.marks[name] = { x: r3(orbit.target.x), z: r3(orbit.target.z) };
  setDirty('stage');
  $('se-newmark').value = '';
  S.selMark = name; S.placing = name;
  document.body.classList.add('se-placing');
  status(`انقر على الأرض لوضع "${name}"`);
  renderMarks();
});
$('se-dummies').addEventListener('change', renderPins);

// ───────────────────────────── camera tab

function renderCamera() {
  const c = S.def.camera;
  $('se-camvals').textContent = c ? `position: [${c.position.join(', ')}]\ntarget:   [${c.target.join(', ')}]\nfov:      ${c.fov || 50}` : '(كاميرا صفحة html / المسرح الافتراضية)';
  $('se-groundy').value = S.def.groundY || 0;
  $('se-actorscale').value = S.def.actorScale || 1;
}
$('se-setcam').addEventListener('click', () => {
  S.def.camera = { position: camera.position.toArray().map(r3), target: orbit.target.toArray().map(r3), fov: r3(camera.fov) };
  renderCamera();
  setDirty('stage');
  status('تم: المنظر الحالي هو كاميرا القصة (اللقطة الواسعة). لا تنسَ الحفظ.');
});
$('se-gocam').addEventListener('click', () => {
  const c = S.def.camera || { position: S.stage.wide.pos, target: S.stage.wide.target };
  setOrbitFrom(c.position, c.target); applyOrbit();
});
$('se-groundy').addEventListener('input', (e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) { S.def.groundY = v; S.stage.groundY = v; setDirty('stage'); renderPins(); } });
$('se-actorscale').addEventListener('input', (e) => { const v = parseFloat(e.target.value); if (v > 0) { S.def.actorScale = v; setDirty('stage'); renderPins(); } });

// ───────────────────────────── check / save / copy

function runCheck() {
  const def = collectDef();
  const a = validateStage(def);
  const b = validateStory(S.story, def);
  const out = $('se-checkout');
  out.innerHTML = '';
  for (const e of [...a.errors, ...b.errors]) out.append(h('div', { class: 'err' }, `✗ ${e}`));
  for (const w of [...a.warnings, ...b.warnings]) out.append(h('div', { class: 'warn' }, `⚠ ${w}`));
  if (!a.errors.length && !b.errors.length) out.prepend(h('div', { class: 'ok' }, '✓ لا توجد أخطاء'));
  return a.errors.length + b.errors.length;
}
$('se-runcheck').addEventListener('click', runCheck);

async function saveFile(name, text) {
  try {
    if (window.showSaveFilePicker) {
      const handle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: name, accept: { 'application/json': ['.json'] } }] });
      const w = await handle.createWritable(); await w.write(text); await w.close();
      status(`✓ حُفظ ${handle.name} — تأكد أنه في app/stories/${S.id}/`);
    } else {
      const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
      document.body.append(a); a.click(); a.remove();
      status(`✓ نُزّل ${name} — انقله إلى app/stories/${S.id}/ مكان الملف القديم`);
    }
    return true;
  } catch (err) {
    if (err?.name !== 'AbortError') status(`تعذّر الحفظ: ${err.message}`, true);
    return false;
  }
}
const storyText = () => prettyJson({ id: S.id, ...S.story });
$('se-save').addEventListener('click', async () => { if (await saveFile('stage.json', prettyJson(collectDef()))) setDirty('stage', false); });
$('se-save-story').addEventListener('click', async () => {
  const errs = validateStory(S.story, collectDef()).errors.length;
  if (errs && !confirm(`في النص ${errs} خطأ (انظر تبويب النص). هل تريد الحفظ رغم ذلك؟`)) return;
  if (await saveFile('story.json', storyText())) setDirty('story', false);
});
$('se-copy').addEventListener('click', async () => {
  const isScript = $('tab-script').classList.contains('on');
  try { await navigator.clipboard.writeText(isScript ? storyText() : prettyJson(collectDef())); status(`✓ نُسخ محتوى ${isScript ? 'story.json' : 'stage.json'}`); } catch { status('تعذّر النسخ', true); }
});

// ───────────────────────────── preview the story with test drawings

const TEST_NAMES = {
  ar: ['سارة', 'أحمد', 'ليلى', 'عمر', 'نور', 'زيد', 'مريم', 'خالد', 'لينا', 'حمزة', 'جود', 'تالا', 'يوسف', 'رهف', 'آدم', 'سلمى', 'كريم', 'هيا', 'فارس', 'دانة', 'مالك', 'لين', 'سيف', 'ريم', 'جنى', 'باسل', 'غنى', 'نايا', 'رامي', 'يزن'],
  en: ['Sara', 'Adam', 'Layla', 'Omar', 'Noor', 'Zaid', 'Maryam', 'Khaled', 'Lina', 'Hamza', 'Jude', 'Tala', 'Yousef', 'Rahaf', 'Ali', 'Salma', 'Karim', 'Haya', 'Fares', 'Dana', 'Malek', 'Leen', 'Saif', 'Reem', 'Jana', 'Basel', 'Ghina', 'Naya', 'Rami', 'Yazan'],
};
const PROFILES = ['wander', 'hop', 'fly', 'sway', 'wander', 'swim'];

function testDrawings(n, lang) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const c = document.createElement('canvas'); c.width = 300; c.height = 340 + ((i * 37) % 160);
    const g = c.getContext('2d');
    g.fillStyle = `hsl(${(i * 47) % 360},80%,62%)`;
    g.beginPath(); g.ellipse(150, c.height * 0.58, 115, c.height * 0.36, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(110, c.height * 0.48, 22, 0, 7); g.arc(190, c.height * 0.48, 22, 0, 7); g.fill();
    g.fillStyle = '#222'; g.beginPath(); g.arc(112, c.height * 0.49, 10, 0, 7); g.arc(192, c.height * 0.49, 10, 0, 7); g.fill();
    g.lineWidth = 8; g.strokeStyle = '#222'; g.beginPath(); g.arc(150, c.height * 0.6, 38, 0.25, Math.PI - 0.25); g.stroke();
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    out.push({ id: `test-${i}`, name: TEST_NAMES[lang][i % 30], profile: PROFILES[i % PROFILES.length], texture: tex, aspect: c.width / c.height });
  }
  return out;
}

$('se-play').addEventListener('click', async () => {
  if (S.director) { S.director.stop(); return; }
  const n = THREE.MathUtils.clamp(parseInt($('se-count').value, 10) || 8, 1, 30);
  const lang = $('se-lang').value;
  try {
    const { StoryDirector } = await import('../director.js');
    const bundle = await loadStory(S.id, { fresh: true });
    bundle.stage = collectDef(); // the stage exactly as it is in the editor now
    bundle.story = clone(S.story); // and the text as it is in the النص tab (even unsaved)
    const drawings = testDrawings(n, lang);
    const engine = {
      container: view, renderer,
      onFrame: (cb) => { S.frameCbs.add(cb); return () => S.frameCbs.delete(cb); },
      setRenderOverride: (v) => { S.override = v; resize(); },
    };
    view.style.position = 'relative';
    document.body.classList.add('se-previewing');
    $('se-play').textContent = '■ إيقاف المعاينة';
    S.director = new StoryDirector({
      engine, characters: { storyCast: () => drawings }, manifest: {}, host: view, lang, bundle,
      options: { music: true, castIntro: true, voice: { rate: 0.95, pitch: 1.05, preferred: { ar: ['Salma', 'Hamed', 'Zariyah', 'Google'], en: ['Aria', 'Jenny', 'Guy', 'Google US English'] } } },
      labels: { stop: lang === 'ar' ? '■ إيقاف القصة' : '■ Stop story' },
    });
    await S.director.run();
    drawings.forEach((d) => d.texture.dispose());
  } catch (err) {
    console.error(err);
    status(`المعاينة توقفت: ${err.message}`, true);
  } finally {
    S.director = null;
    S.override = null;
    document.body.classList.remove('se-previewing');
    $('se-play').textContent = '▶ معاينة القصة';
    resize();
  }
});

// ───────────────────────────── tabs + boot

function showTab(name) {
  document.querySelectorAll('.se-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  document.querySelectorAll('.se-tab').forEach((t) => t.classList.toggle('on', t.id === `tab-${name}`));
  document.body.classList.toggle('se-wide', name === 'script');
  if (name === 'check') runCheck();
  if (name === 'script') S.script?.render();
  setTimeout(resize, 0);
}
document.querySelectorAll('.se-tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

function renderAll() { renderTree(); renderInspector(); renderMarks(); renderCamera(); S.script?.render(); }

const unsavedOk = () => !(S.dirtyStory || S.dirtyStage) || confirm('توجد تغييرات غير محفوظة. هل تريد تجاهلها؟');
$('se-reload').addEventListener('click', () => { if (unsavedOk()) openStory(S.id); });
$('se-story').addEventListener('change', (e) => { if (unsavedOk()) openStory(e.target.value); else e.target.value = S.id; });

S.script = createScriptEditor({
  container: $('se-script'),
  getStory: () => S.story,
  getStage: () => (S.stage ? collectDef() : S.def),
  getObjects: objectNames,
  worlds: S.worlds,
  onChange: () => setDirty('story'),
});

async function loadWorlds() {
  try {
    const idx = await (await fetch('worlds/index.json', { cache: 'no-cache' })).json();
    for (const id of idx.worlds || []) {
      let name = id;
      try { const w = await (await fetch(`worlds/${id}/world.json`)).json(); name = w.name?.ar || w.name?.en || id; } catch { /* id */ }
      S.worlds.push({ id, name });
    }
  } catch { /* no worlds list */ }
}

(async function boot() {
  resize();
  loop();
  await loadWorlds();
  try {
    const list = await loadStoryIndex();
    const sel = $('se-story');
    for (const s of list) sel.append(h('option', { value: s.id }, `${s.title?.ar || s.id} (${s.id})`));
    const want = new URLSearchParams(location.search).get('story');
    const id = list.some((s) => s.id === want) ? want : list[0]?.id;
    if (!id) { status('لا توجد قصص في app/stories/index.json', true); return; }
    sel.value = id;
    await openStory(id);
  } catch (err) {
    status(`تعذّر تحميل قائمة القصص: ${err.message}`, true);
  }
})();
