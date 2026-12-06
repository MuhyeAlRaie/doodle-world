/**
 * Doodle World — stage editor, "النص" tab: write the story (story.json) without touching JSON.
 *
 * Every scene is a card: conditions, lighting, camera, the narrator's lines (Arabic + English,
 * with buttons that insert the children's names), and the actions at the start / end.
 * Lists (places, objects, effects…) come from the stage being edited, so you can only pick
 * things that exist. Errors from the checker are shown under the scene they belong to.
 */

import { ACTIONS, GROUPS, MOODS, SFX, SHOTS, GENERIC_EFFECTS, BUILTIN_STAGES, MAX_LINE, ROLE_ID_RE, validateStory } from '../storyFormat.js';
import { storyRoles, DEFAULT_ROLES, RESERVED_ROLE_IDS } from '../roles.js';

const h = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'value') n.value = v;
    else if (k === 'checked') n.checked = !!v;
    else if (v !== false && v !== null && v !== undefined) n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
};

export const WHO_AR = {
  hero: 'البطل', friend: 'الصديق', guide: 'الحكيم', trickster: 'المشاكس', main: 'الأبطال الأربعة',
  helpers: 'الأصدقاء', all: 'الجميع', team0: 'الفريق 1', team1: 'الفريق 2', team2: 'الفريق 3', team3: 'الفريق 4',
};
const ACTION_AR = {
  gather: 'تجميع في مكان', move: 'ذهاب إلى مكان', jump: 'قفزة', celebrate: 'احتفال (قفز متكرر)', wiggle: 'اهتزاز',
  spin: 'دوران', hide: 'إخفاء شخصيات', show: 'إظهار شخصيات', chase: 'مطاردة / طيران', effect: 'مؤثر',
  sfx: 'صوت', object: 'شيء في البيئة',
};
const MOOD_AR = { day: 'نهار', dusk: 'غروب', night: 'ليل', dark: 'ظلام', bright: 'مشرق' };
const SHOT_AR = { wide: 'لقطة واسعة', focus: 'قريبة على شخصيات', object: 'على شيء في البيئة', mark: 'على مكان' };
const PH_AR = { helpersCall: 'الأصدقاء/الفرق', everyoneCall: 'الجميع', count: 'العدد' };
const KIND_AR = { ground: 'يمشي / يقفز', air: 'يطير / يسبح', still: 'ثابت (زهرة، بيت…)' };
const EFFECT_AR = {
  burst: 'قصاصات ملوّنة', glow: 'لمعان', shake: 'اهتزاز الكاميرا', flash: 'وميض أبيض',
  starFall: 'سقوط النجمة', starGrab: 'المشاكس يخطف النجمة', starDrop: 'النجمة تعود للأرض', starRise: 'النجمة ترتفع للسماء',
  bottle: 'سقوط الزجاجة', inkCloud: 'غيمة حبر', rockMove: 'تحريك الصخرة', chestOpen: 'فتح الصندوق',
  rocketShine: 'لمعان الصاروخ', launch: 'انطلاق الصاروخ', warp: 'السفر بين النجوم', land: 'الهبوط على القمر',
  comet: 'المذنّب', flag: 'رفع العلم بالأسماء', earthGlow: 'توهج الأرض',
};

/**
 * @param {{ container:HTMLElement, getStory:()=>object, getStage:()=>object, getObjects:()=>string[],
 *           worlds:Array<{id:string,name:string}>, onChange:()=>void }} p
 */
export function createScriptEditor({ container, getStory, getStage, getObjects, worlds, onChange }) {
  const open = new Set([0]);
  let checkTimer = null;
  let problems = new Map(); // scene index → [messages]
  let lastFocus = null; // { el } textarea that last had focus (for name buttons)

  const changed = (rerender = false) => {
    onChange();
    clearTimeout(checkTimer);
    checkTimer = setTimeout(() => { runCheck(); if (rerender) render(); else paintProblems(); }, rerender ? 0 : 500);
  };

  function runCheck() {
    problems = new Map();
    const { errors, warnings } = validateStory(getStory(), getStage());
    for (const [list, kind] of [[errors, 'err'], [warnings, 'warn']]) {
      for (const msg of list) {
        const m = msg.match(/^المشهد (\d+)/);
        const i = m ? Number(m[1]) - 1 : -1;
        if (!problems.has(i)) problems.set(i, []);
        problems.get(i).push({ kind, msg });
      }
    }
    return errors.length;
  }

  function paintProblems() {
    container.querySelectorAll('[data-problems]').forEach((box) => {
      const i = Number(box.dataset.problems);
      box.innerHTML = '';
      const seen = new Set();
      for (const p of problems.get(i) || []) {
        const msg = p.msg
          .replace(/^المشهد \d+[،:]\s*/, '')
          .replace(/ \((ar|en)\)/, '')
          .replace(/أضف "requires": \["(\w+)"\] للمشهد/, (all, r) => `فعّل «${whoLabel(r)}» في «يظهر فقط إذا وُجد»`);
        if (seen.has(msg)) continue;
        seen.add(msg);
        box.append(h('div', { class: p.kind }, `${p.kind === 'err' ? '✗' : '⚠'} ${msg}`));
      }
    });
    container.querySelectorAll('[data-badge]').forEach((b) => {
      const list = problems.get(Number(b.dataset.badge)) || [];
      const errs = list.filter((p) => p.kind === 'err').length;
      b.textContent = errs ? `✗ ${errs}` : list.length ? '⚠' : '';
      b.className = `sc-badge ${errs ? 'err' : 'warn'}`;
    });
  }

  // ───────── small field helpers

  const select = (value, options, onPick, { empty = null } = {}) => {
    const s = h('select', { class: 'sc-select', onchange: (e) => onPick(e.target.value) });
    if (empty !== null) s.append(h('option', { value: '' }, empty));
    for (const [v, label] of options) s.append(h('option', { value: v }, label));
    s.value = value ?? '';
    if (value && ![...s.options].some((o) => o.value === value)) { s.append(h('option', { value }, `${value} (غير موجود!)`)); s.value = value; }
    return s;
  };
  const num = (value, onSet, { step = 0.1, placeholder = '' } = {}) => h('input', {
    type: 'number', class: 'sc-num', step, placeholder, value: value ?? '',
    oninput: (e) => { const v = e.target.value === '' ? undefined : parseFloat(e.target.value); onSet(Number.isFinite(v) ? v : undefined); changed(); },
  });
  const vec = (value, onSet) => {
    const v = Array.isArray(value) ? [...value] : [0, 0, 0];
    const has = Array.isArray(value);
    const wrap = h('span', { class: 'sc-vec' });
    ['x', 'y', 'z'].forEach((axis, i) => wrap.append(h('input', {
      type: 'number', step: 0.1, class: 'sc-num', placeholder: axis, value: has ? v[i] : '',
      oninput: (e) => {
        const n = parseFloat(e.target.value);
        v[i] = Number.isFinite(n) ? n : 0;
        const inputs = [...wrap.querySelectorAll('input')];
        onSet(inputs.every((x) => x.value === '') ? undefined : [...v]);
        changed();
      },
    })));
    return wrap;
  };
  const labelled = (label, ...kids) => h('label', { class: 'sc-f' }, h('span', {}, label), ...kids);

  const roleDefs = () => storyRoles(getStory());
  const roleIds = () => roleDefs().map((r) => r.id);
  /** Arabic label of a role id or group. */
  const whoLabel = (w) => roleDefs().find((r) => r.id === w)?.title?.ar || WHO_AR[w] || w;
  const marks = () => Object.keys(getStage()?.marks || {});
  const effects = () => {
    const st = getStage();
    return [...GENERIC_EFFECTS, ...(st?.type === 'builtin' ? BUILTIN_STAGES[st.builtin]?.effects || [] : [])];
  };
  const targetsFor = () => [
    ...roleIds().map((r) => [r, `دور: ${whoLabel(r)}`]),
    ...marks().map((m) => [m, `مكان: ${m}`]),
    ...getObjects().map((o) => [o, `شيء: ${o}`]),
  ];
  const whoOptions = () => [...roleIds(), ...GROUPS].map((w) => [w, whoLabel(w)]);

  /** "who": one choice, or several (hero + friend) as checkboxes. */
  function whoField(a) {
    const multi = Array.isArray(a.who);
    const box = h('span', { class: 'sc-who' });
    if (!multi) {
      box.append(select(a.who, whoOptions(), (v) => { a.who = v; changed(); }));
    } else {
      for (const r of [...roleIds(), 'helpers']) {
        box.append(h('label', { class: 'sc-chip' }, h('input', { type: 'checkbox', checked: a.who.includes(r), onchange: (e) => {
          a.who = e.target.checked ? [...new Set([...a.who, r])] : a.who.filter((x) => x !== r);
          if (a.who.length === 1) a.who = a.who[0];
          changed(true);
        } }), whoLabel(r)));
      }
    }
    box.append(h('button', { class: 'sc-mini', type: 'button', title: multi ? 'شخصية/مجموعة واحدة' : 'أكثر من دور', onclick: () => { a.who = multi ? (a.who[0] || 'hero') : [a.who || 'hero']; changed(true); } }, multi ? '1' : '+'));
    return box;
  }

  /** One action row. */
  function actionRow(list, idx) {
    const a = list[idx];
    const row = h('div', { class: 'sc-action' });
    const doSel = select(a.do, ACTIONS.map((d) => [d, ACTION_AR[d]]), (v) => {
      const keep = { do: v };
      if (['gather', 'move', 'jump', 'celebrate', 'wiggle', 'spin', 'hide', 'show', 'chase'].includes(v)) keep.who = a.who || roleIds()[0];
      if (['gather', 'move'].includes(v)) keep.to = a.to || marks()[0];
      if (v === 'effect') keep.name = effects()[0];
      if (v === 'sfx') keep.name = SFX[0];
      if (v === 'object') { keep.name = getObjects()[0] || ''; keep.ms = 1000; }
      list[idx] = keep;
      changed(true);
    });
    row.append(doSel);
    switch (a.do) {
      case 'gather': case 'move':
        row.append(whoField(a), h('span', { class: 'sc-to' }, '←'), select(a.to, marks().map((m) => [m, m]), (v) => { a.to = v; changed(); }));
        break;
      case 'jump': case 'celebrate': case 'wiggle': case 'spin': case 'hide': case 'show':
        row.append(whoField(a));
        break;
      case 'chase':
        row.append(whoField(a), labelled('يلحق بـ', select(a.target, roleIds().map((r) => [r, whoLabel(r)]), (v) => { if (v) a.target = v; else delete a.target; changed(); }, { empty: '— يطير وحده —' })));
        break;
      case 'effect':
        row.append(select(a.name, effects().map((e) => [e, `${EFFECT_AR[e] || e}`]), (v) => { a.name = v; changed(); }),
          labelled('عند', select(a.at || a.target, targetsFor(), (v) => { delete a.target; if (v) a.at = v; else delete a.at; changed(); }, { empty: '—' })));
        break;
      case 'sfx':
        row.append(select(a.name, SFX.map((s) => [s, s]), (v) => { a.name = v; changed(); }));
        break;
      case 'object': {
        const vis = a.visible === true ? 'show' : a.visible === false ? 'hide' : '';
        row.append(
          select(a.name, getObjects().map((o) => [o, o]), (v) => { a.name = v; changed(); }, { empty: '— اختر شيئاً (سمّه في تبويب الأشياء) —' }),
          labelled('ظهور', select(vis, [['show', 'يظهر'], ['hide', 'يختفي']], (v) => { if (v === 'show') a.visible = true; else if (v === 'hide') a.visible = false; else delete a.visible; changed(); }, { empty: '—' })),
          labelled('حجم', num(typeof a.scale === 'number' ? a.scale : undefined, (v) => { if (v === undefined) delete a.scale; else a.scale = v; }, { step: 0.05, placeholder: '1' })),
          labelled('تحريك بمقدار', vec(a.by, (v) => { if (v) a.by = v; else delete a.by; })),
          labelled('دوران °', vec(a.rotate, (v) => { if (v) a.rotate = v; else delete a.rotate; })),
          labelled('المدة ms', num(a.ms, (v) => { if (v === undefined) delete a.ms; else a.ms = v; }, { step: 100, placeholder: '1200' })),
        );
        break;
      }
      default: break;
    }
    row.append(h('button', { class: 'sc-mini danger', type: 'button', title: 'حذف الحركة', onclick: () => { list.splice(idx, 1); changed(true); } }, '✕'));
    return row;
  }

  function actionList(scene, key, title) {
    const box = h('div', { class: 'sc-actions' }, h('div', { class: 'sc-sub' }, title));
    const list = scene[key] || [];
    list.forEach((_, i) => box.append(actionRow(list, i)));
    box.append(h('button', { class: 'sc-add', type: 'button', onclick: () => {
      scene[key] = scene[key] || [];
      scene[key].push({ do: 'jump', who: roleIds()[0] || 'all' });
      changed(true);
    } }, '+ حركة'));
    if (scene[key] && !scene[key].length) delete scene[key];
    return box;
  }

  function lineEditor(scene, j) {
    const line = scene.say[j];
    const area = (lang) => {
      const counter = h('span', { class: 'sc-count' });
      const paint = () => { const n = (line[lang] || '').length; counter.textContent = `${n}/${MAX_LINE}`; counter.classList.toggle('over', n > MAX_LINE); };
      const ta = h('textarea', {
        class: 'sc-text', dir: lang === 'ar' ? 'rtl' : 'ltr', rows: 2, placeholder: lang === 'ar' ? 'النص بالعربي' : 'English text',
        onfocus: (e) => { lastFocus = e.target; },
        oninput: (e) => { line[lang] = e.target.value; paint(); changed(); },
      });
      ta.value = line[lang] || '';
      ta.dataset.lang = lang;
      ta._line = line;
      ta._paint = paint;
      paint();
      return h('div', { class: 'sc-text-wrap' }, ta, counter);
    };
    return h('div', { class: 'sc-line' },
      h('div', { class: 'sc-line-head' }, h('b', {}, `الجملة ${j + 1}`),
        h('span', { class: 'sc-line-tools' },
          j > 0 ? h('button', { class: 'sc-mini', type: 'button', title: 'لأعلى', onclick: () => { [scene.say[j - 1], scene.say[j]] = [scene.say[j], scene.say[j - 1]]; changed(true); } }, '↑') : null,
          h('button', { class: 'sc-mini danger', type: 'button', title: 'حذف الجملة', onclick: () => { scene.say.splice(j, 1); changed(true); } }, '✕'))),
      area('ar'), area('en'));
  }

  function insertName(key) {
    const ta = lastFocus;
    if (!ta || !document.body.contains(ta)) return;
    const token = `{${key}}`;
    const s = ta.selectionStart ?? ta.value.length;
    ta.value = ta.value.slice(0, s) + token + ta.value.slice(ta.selectionEnd ?? s);
    ta._line[ta.dataset.lang] = ta.value;
    ta._paint();
    ta.focus();
    ta.selectionStart = ta.selectionEnd = s + token.length;
    changed();
  }

  function sceneSummary(sc) {
    if (sc.cast) return '🎭 تعريف الأبطال وقراءة الأسماء (تلقائي)';
    const t = sc.say?.[0]?.ar || sc.say?.[0]?.en || '(بدون نص)';
    return t.length > 60 ? `${t.slice(0, 60)}…` : t;
  }

  function sceneCard(story, i) {
    const sc = story.scenes[i];
    const isOpen = open.has(i);
    const move = (d) => {
      const j = i + d;
      if (j < 0 || j >= story.scenes.length) return;
      [story.scenes[i], story.scenes[j]] = [story.scenes[j], story.scenes[i]];
      const oi = open.has(i), oj = open.has(j);
      open.delete(i); open.delete(j);
      if (oi) open.add(j); if (oj) open.add(i);
      changed(true);
    };
    const head = h('div', { class: 'sc-head', onclick: () => { if (isOpen) open.delete(i); else open.add(i); render(); } },
      h('span', { class: 'sc-tw' }, isOpen ? '▾' : '▸'),
      h('b', {}, `المشهد ${i + 1}`),
      sc.requires?.length ? h('span', { class: 'sc-tag' }, `يحتاج: ${sc.requires.map(whoLabel).join('، ')}`) : null,
      sc.when ? h('span', { class: 'sc-tag' }, sc.when === 'solo' ? 'رسمة واحدة فقط' : 'رسمتان فأكثر') : null,
      h('span', { class: 'sc-sum' }, sceneSummary(sc)),
      h('span', { 'data-badge': i }),
      h('span', { class: 'sc-tools', onclick: (e) => e.stopPropagation() },
        h('button', { class: 'sc-mini', type: 'button', title: 'لأعلى', onclick: () => move(-1) }, '↑'),
        h('button', { class: 'sc-mini', type: 'button', title: 'لأسفل', onclick: () => move(1) }, '↓'),
        h('button', { class: 'sc-mini', type: 'button', title: 'نسخ المشهد', onclick: () => { story.scenes.splice(i + 1, 0, JSON.parse(JSON.stringify(sc))); open.add(i + 1); changed(true); } }, '⧉'),
        h('button', { class: 'sc-mini danger', type: 'button', title: 'حذف المشهد', onclick: () => { if (confirm(`حذف المشهد ${i + 1}؟`)) { story.scenes.splice(i, 1); open.clear(); changed(true); } } }, '🗑')));
    const card = h('div', { class: `sc-card${sc.cast ? ' cast' : ''}` }, head);
    if (!isOpen || sc.cast) { card.append(h('div', { class: 'sc-problems', 'data-problems': i })); return card; }

    // Conditions + look.
    const req = h('span', { class: 'sc-who' });
    for (const r of [...roleIds(), 'helpers']) {
      req.append(h('label', { class: 'sc-chip' }, h('input', { type: 'checkbox', checked: (sc.requires || []).includes(r), onchange: (e) => {
        const list = new Set(sc.requires || []);
        if (e.target.checked) list.add(r); else list.delete(r);
        if (list.size) sc.requires = [...list]; else delete sc.requires;
        changed(true);
      } }), whoLabel(r)));
    }
    const cam = sc.camera || { shot: 'wide' };
    const camOn = () => {
      if (cam.shot === 'focus') {
        const box = h('span', { class: 'sc-who' });
        for (const r of roleIds()) box.append(h('label', { class: 'sc-chip' }, h('input', { type: 'checkbox', checked: (cam.on || []).includes(r), onchange: (e) => {
          const set = new Set(cam.on || []);
          if (e.target.checked) set.add(r); else set.delete(r);
          cam.on = [...set]; sc.camera = cam; changed();
        } }), whoLabel(r)));
        return box;
      }
      if (cam.shot === 'object') return select(cam.on, getObjects().map((o) => [o, o]), (v) => { cam.on = v; sc.camera = cam; changed(); }, { empty: '— اختر شيئاً —' });
      if (cam.shot === 'mark') return select(cam.on, marks().map((m) => [m, m]), (v) => { cam.on = v; sc.camera = cam; changed(); }, { empty: '— اختر مكاناً —' });
      return null;
    };
    const body = h('div', { class: 'sc-body' },
      h('div', { class: 'sc-grid' },
        labelled('يظهر فقط إذا وُجد', req),
        labelled('عدد الرسومات', select(sc.when || '', [['solo', 'رسمة واحدة فقط'], ['group', 'رسمتان فأكثر']], (v) => { if (v) sc.when = v; else delete sc.when; changed(true); }, { empty: 'أي عدد' })),
        labelled('الإضاءة', select(sc.mood || '', MOODS.map((m) => [m, MOOD_AR[m]]), (v) => { if (v) sc.mood = v; else delete sc.mood; changed(); }, { empty: 'بدون تغيير' })),
        labelled('الكاميرا', h('span', { class: 'sc-who' },
          select(cam.shot, SHOTS.map((s) => [s, SHOT_AR[s]]), (v) => { sc.camera = v === 'wide' ? { shot: 'wide' } : { shot: v, on: v === 'focus' ? [roleIds()[0]] : '' }; changed(true); }),
          camOn())),
        getStage()?.builtin === 'moon-base' || sc.act ? labelled('الجزء (act)', select(String(sc.act || ''), [['1', '1 — الكوكب'], ['2', '2 — القمر']], (v) => { if (v) sc.act = Number(v); else delete sc.act; changed(); }, { empty: 'بدون تغيير' })) : null,
        labelled('انتظار في النهاية (ms)', num(sc.hold, (v) => { if (v === undefined) delete sc.hold; else sc.hold = v; }, { step: 100, placeholder: '0' })),
      ),
      actionList(sc, 'start', '▶ حركات تبدأ مع الكلام'),
      h('div', { class: 'sc-sub' }, '🗣 كلام الراوي'),
      ...(sc.say || []).map((_, j) => lineEditor(sc, j)),
      h('button', { class: 'sc-add', type: 'button', onclick: () => { sc.say = sc.say || []; sc.say.push({ ar: '', en: '' }); changed(true); } }, '+ جملة'),
      actionList(sc, 'end', '⏹ حركات بعد انتهاء الكلام'),
      h('div', { class: 'sc-problems', 'data-problems': i }),
    );
    card.append(body);
    return card;
  }

  /** Rename a role everywhere in the story (requires, who, camera, targets, {placeholders}). */
  function renameRole(story, from, to) {
    const swap = (v) => (v === from ? to : v);
    const swapList = (l) => (Array.isArray(l) ? l.map(swap) : swap(l));
    for (const sc of story.scenes || []) {
      if (sc.requires) sc.requires = sc.requires.map(swap);
      if (sc.camera?.on) sc.camera.on = swapList(sc.camera.on);
      for (const a of [...(sc.start || []), ...(sc.end || [])]) {
        if (a.who) a.who = swapList(a.who);
        if (a.target) a.target = swap(a.target);
        if (a.at) a.at = swap(a.at);
      }
      for (const line of sc.say || []) for (const lang of ['ar', 'en']) if (line[lang]) line[lang] = line[lang].split(`{${from}}`).join(`{${to}}`);
    }
  }

  /** The parts of this story (default 4, or your own). */
  function rolesEditor(story) {
    if (!story.roles) {
      const box = h('div', { class: 'sc-roles' }, h('b', {}, `🎭 الأدوار: ${roleDefs().map((r) => r.title.ar).join('، ')}`));
      box.append(
        h('p', { class: 'se-note' }, 'هذه القصة تستخدم الأدوار الافتراضية. خصّصها لتصنع أدواراً خاصة بقصتك (مثل الملك، الأميرة، التنين) بالعدد الذي تريده.'),
        h('button', { class: 'se-btn', type: 'button', onclick: () => { story.roles = JSON.parse(JSON.stringify(DEFAULT_ROLES)); changed(true); } }, '✎ تخصيص الأدوار'));
      return box;
    }
    const box = h('details', { class: 'sc-roles', open: true },
      h('summary', {}, `🎭 الأدوار: ${roleDefs().map((r) => r.title.ar || r.id).join('، ')}`));
    box.append(h('p', { class: 'se-note' }, 'الترتيب = الأولوية: أول دور يُعطى دائماً، والباقي حسب «يحتاج رسومات». الرسومات الزائدة تصبح «الأصدقاء». الرمز الإنجليزي يُستخدم في النص مثل {king}.'));
    story.roles.forEach((r, i) => {
      const titleIn = (lang) => h('input', { class: 'sc-in', dir: lang === 'ar' ? 'rtl' : 'ltr', value: r.title?.[lang] || '', placeholder: lang === 'ar' ? 'الاسم بالعربي' : 'English name', oninput: (e) => { r.title = r.title || {}; r.title[lang] = e.target.value; changed(); } });
      const castIn = (lang) => h('input', { class: 'sc-in', dir: lang === 'ar' ? 'rtl' : 'ltr', value: r.cast?.[lang] || '', placeholder: lang === 'ar' ? 'تعريف (اختياري): وفي دور الملك… {name}!' : 'Intro (optional): As the king… {name}!', oninput: (e) => {
        r.cast = r.cast || {}; r.cast[lang] = e.target.value;
        if (!r.cast.ar && !r.cast.en) delete r.cast;
        changed();
      } });
      const idIn = h('input', { class: 'sc-in sc-id', dir: 'ltr', value: r.id, title: 'رمز إنجليزي بدون مسافات', onchange: (e) => {
        const v = e.target.value.trim();
        if (!ROLE_ID_RE.test(v) || RESERVED_ROLE_IDS.includes(v) || story.roles.some((x, j) => j !== i && x.id === v)) { e.target.value = r.id; alert('الرمز: حروف إنجليزية وأرقام فقط، بدون تكرار (مثل king)'); return; }
        renameRole(story, r.id, v); r.id = v; changed(true);
      } });
      box.append(h('div', { class: 'sc-role' },
        h('div', { class: 'sc-role-row' },
          h('b', {}, `${i + 1}.`), idIn, titleIn('ar'), titleIn('en'),
          i > 0 ? h('button', { class: 'sc-mini', type: 'button', title: 'أولوية أعلى', onclick: () => { [story.roles[i - 1], story.roles[i]] = [story.roles[i], story.roles[i - 1]]; changed(true); } }, '↑') : null,
          h('button', { class: 'sc-mini danger', type: 'button', title: 'حذف الدور', onclick: () => {
            const used = JSON.stringify(story.scenes).includes(`"${r.id}"`) || JSON.stringify(story.scenes).includes(`{${r.id}}`);
            if (used && !confirm(`الدور "${r.title?.ar || r.id}" مستخدم في المشاهد. حذفه؟ (ستظهر أخطاء حيث يُستخدم)`)) return;
            story.roles.splice(i, 1); changed(true);
          } }, '✕')),
        h('div', { class: 'sc-role-row' },
          labelled('يُفضّل رسمة', select(r.prefer || 'ground', Object.entries(KIND_AR), (v) => { r.prefer = v; changed(); })),
          labelled('يحتاج رسومات على الأقل', num(r.minDrawings ?? i + 1, (v) => { if (v === undefined) delete r.minDrawings; else r.minDrawings = Math.max(1, Math.round(v)); }, { step: 1 })),
          castIn('ar'), castIn('en'))));
    });
    const hp = story.helpers || {};
    const hpIn = (key, lang, ph) => h('input', { class: 'sc-in', dir: lang === 'ar' ? 'rtl' : 'ltr', value: hp[key]?.[lang] || '', placeholder: ph, oninput: (e) => {
      story.helpers = story.helpers || {};
      story.helpers[key] = story.helpers[key] || {};
      story.helpers[key][lang] = e.target.value;
      if (!story.helpers[key].ar && !story.helpers[key].en) delete story.helpers[key];
      if (!Object.keys(story.helpers).length) delete story.helpers;
      changed();
    } });
    const teams = hp.teams || [];
    const teamIn = (k, lang) => h('input', { class: 'sc-in', dir: lang === 'ar' ? 'rtl' : 'ltr', value: teams[k]?.[lang] || '', placeholder: lang === 'ar' ? `الفريق ${k + 1}` : `Team ${k + 1}`, oninput: (e) => {
      story.helpers = story.helpers || {};
      const list = story.helpers.teams = story.helpers.teams || [];
      while (list.length <= k) list.push({ ar: '', en: '' });
      list[k][lang] = e.target.value;
      while (list.length && !list[list.length - 1].ar && !list[list.length - 1].en) list.pop();
      if (!list.length) delete story.helpers.teams;
      if (!Object.keys(story.helpers).length) delete story.helpers;
      changed();
    } });
    box.append(
      h('div', { class: 'sc-row' },
        h('button', { class: 'se-btn', type: 'button', onclick: () => {
          let n = story.roles.length + 1; while (story.roles.some((x) => x.id === `role${n}`)) n++;
          story.roles.push({ id: `role${n}`, title: { ar: '', en: '' }, prefer: 'ground', minDrawings: story.roles.length + 1 });
          changed(true);
        } }, '+ دور'),
        h('button', { class: 'se-btn', type: 'button', onclick: () => { if (confirm('العودة إلى الأدوار الافتراضية (البطل، الصديق، الحكيم، المشاكس)؟')) { delete story.roles; changed(true); } } }, '↺ الأدوار الافتراضية')),
      h('div', { class: 'sc-sub' }, 'باقي الرسومات (الأصدقاء)'),
      h('div', { class: 'sc-role-row' }, labelled('اسم المجموعة', hpIn('title', 'ar', 'من الأصدقاء الأبطال')), labelled('Name', hpIn('title', 'en', 'Hero Helper'))),
      h('div', { class: 'sc-role-row' }, labelled('جملة التعريف', hpIn('cast', 'ar', 'ومعهم الأصدقاء الأبطال: {names}!')), labelled('Intro line', hpIn('cast', 'en', 'With their hero friends: {names}!'))),
      h('div', { class: 'sc-sub' }, 'أسماء الفرق (12 رسمة فأكثر)'),
      ...[0, 1, 2, 3].map((k) => h('div', { class: 'sc-role-row' }, teamIn(k, 'ar'), teamIn(k, 'en'))),
    );
    return box;
  }

  function render() {
    const story = getStory();
    if (!story) { container.innerHTML = ''; return; }
    const scroll = container.scrollTop;
    container.innerHTML = '';
    story.title = story.title || { ar: '', en: '' };
    story.worlds = story.worlds || [];
    const worldBox = h('div', { class: 'sc-who' });
    for (const w of worlds) {
      worldBox.append(h('label', { class: 'sc-chip' }, h('input', { type: 'checkbox', checked: story.worlds.includes(w.id), onchange: (e) => {
        story.worlds = e.target.checked ? [...new Set([...story.worlds, w.id])] : story.worlds.filter((x) => x !== w.id);
        changed();
      } }), w.name));
    }
    const titleIn = (lang) => h('input', { class: 'se-input', dir: lang === 'ar' ? 'rtl' : 'ltr', value: story.title[lang] || '', oninput: (e) => { story.title[lang] = e.target.value; changed(); } });
    container.append(
      h('div', { class: 'sc-top' },
        labelled('العنوان', titleIn('ar')),
        labelled('Title', titleIn('en')),
        labelled('تُعرض تلقائياً في العوالم', worldBox),
        h('div', { class: 'sc-names' }, h('span', {}, 'أدخل اسم الطفل في النص:'),
          ...[...roleIds(), 'helpersCall', 'everyoneCall', 'count'].map((p) => h('button', { class: 'sc-name', type: 'button', title: `{${p}}`, onmousedown: (e) => e.preventDefault(), onclick: () => insertName(p) }, PH_AR[p] || whoLabel(p)))),
        h('p', { class: 'se-note' }, 'انقر داخل خانة النص ثم اضغط زر الاسم. الأدوار التي تحتاج أكثر من رسمة قد لا توجد في المجموعات الصغيرة، فعّلها في «يظهر فقط إذا وُجد» للمشهد الذي يذكرها.'),
        rolesEditor(story),
        h('div', { class: 'sc-problems', 'data-problems': -1 })),
      ...story.scenes.map((_, i) => sceneCard(story, i)),
      h('div', { class: 'sc-row' },
        h('button', { class: 'se-btn', type: 'button', onclick: () => { story.scenes.push({ camera: { shot: 'wide' }, say: [{ ar: '', en: '' }] }); open.add(story.scenes.length - 1); changed(true); } }, '+ مشهد جديد'),
        !story.scenes.some((s) => s.cast) ? h('button', { class: 'se-btn', type: 'button', onclick: () => { story.scenes.splice(1, 0, { cast: true }); changed(true); } }, '+ 🎭 تعريف الأبطال') : null),
    );
    runCheck();
    paintProblems();
    container.scrollTop = scroll;
  }

  return { render, runCheck: () => runCheck() };
}
