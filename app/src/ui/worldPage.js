/**
 * Doodle World — world page: everything a teacher / staff member needs for one
 * world. About + ages + categories, printable coloring sheets (suggested
 * characters, free drawing, story roles), the story, and the teacher guide.
 */

import { getConfig } from '../core/config.js';
import { bi, t, currentLang, setLang, languagesEnabled } from '../core/i18n.js';
import { loadWorldManifest, worldPreviewUrl } from '../world/worldLoader.js';
import { loadCategories, loadWorldGuide, loadStoryForWorld, categoryById, occasionById } from '../guides/guides.js';
import { sheetsForWorld, downloadSheetPng, printSheets } from '../guides/printables.js';
import { artThumb } from '../guides/art.js';
import { el, icon, toast } from './components.js';

const svgNode = (markup, cls) => el('div', { class: cls, html: markup });

export function agesLabel(ages) {
  return ages ? t('guide.ages', { min: ages.min, max: ages.max }) : '';
}

export function renderWorldPage(app, { worldId, onBack, onStartSession }) {
  const cfg = getConfig();
  const off = () => {}; // language changes re-render this view from main.js
  app.innerHTML = '';
  window.scrollTo(0, 0);

  const langToggle = languagesEnabled().length > 1
    ? el('div', { class: 'lang-toggle', role: 'group', 'aria-label': t('common.language') },
        ...languagesEnabled().map((lang) => el('button', {
          class: `btn btn-chip${currentLang() === lang ? ' active' : ''}`,
          'aria-pressed': currentLang() === lang ? 'true' : 'false',
          onclick: () => setLang(lang),
        }, lang === 'ar' ? 'العربية' : 'English')))
    : null;

  app.appendChild(el('header', { class: 'wp-topbar' },
    el('button', { class: 'btn btn-ghost', onclick: () => { off(); onBack(); } }, el('span', { class: 'wp-back-arrow', 'aria-hidden': 'true' }, '←'), t('guide.back')),
    el('img', { src: cfg.branding.logo.header, alt: bi(cfg.branding.businessName), class: 'wp-logo', onerror: (e) => e.target.remove() }),
    langToggle || el('span')
  ));
  const body = el('div', { class: 'wp-body' }, el('div', { class: 'empty-note' }, t('guide.loading')));
  app.appendChild(body);

  (async () => {
    let manifest;
    try { manifest = await loadWorldManifest(worldId, cfg.worlds); } catch (err) {
      body.innerHTML = '';
      body.appendChild(el('div', { class: 'empty-note' }, t('dashboard.noWorlds')));
      return;
    }
    const [guide, categories, story] = await Promise.all([
      loadWorldGuide(worldId),
      loadCategories(),
      cfg.experience.story?.enabled === false ? null : loadStoryForWorld(manifest, cfg.experience.story?.default || 'auto'),
    ]);
    const logoUrl = cfg.branding.logo.header;
    const sheets = sheetsForWorld({ manifest, guide, story, logoUrl });
    body.innerHTML = '';
    body.append(...buildPage({ manifest, guide, categories, story, sheets, logoUrl, onStartSession, off }));
  })();
}

function buildPage({ manifest, guide, categories, story, sheets, logoUrl, onStartSession, off }) {
  const cfg = getConfig();
  const out = [];
  const name = bi(manifest.name);

  // ——— Hero ———
  const chips = el('div', { class: 'wp-chips' });
  if (guide?.ages) chips.appendChild(el('span', { class: 'tag tag-age' }, '👶 ', agesLabel(guide.ages)));
  if (guide?.duration) chips.appendChild(el('span', { class: 'tag' }, '⏱ ', bi(guide.duration)));
  for (const id of guide?.categories || []) {
    const c = categoryById(categories, id);
    if (c) chips.appendChild(el('span', { class: 'tag', style: `--tag:${c.color || '#5B5FE9'}` }, `${c.icon || ''} `, bi(c.name)));
  }
  for (const id of guide?.occasions || []) {
    const o = occasionById(categories, id);
    if (o) chips.appendChild(el('span', { class: 'tag tag-occasion' }, `${o.icon || ''} `, bi(o.name)));
  }

  const printAll = async (btn) => {
    btn.disabled = true;
    try { await printSheets(sheets, { logoUrl, title: `Doodle World — ${name}` }); }
    catch (err) { console.error(err); toast(t('guide.printFailed'), { type: 'error' }); }
    finally { btn.disabled = false; }
  };

  out.push(el('section', { class: 'wp-hero' },
    el('div', { class: 'wp-hero-img' },
      el('img', { src: worldPreviewUrl(manifest.id, cfg.worlds.worldsRoot), alt: name, onerror: (e) => { e.target.remove(); } })),
    el('div', { class: 'wp-hero-text' },
      el('h1', {}, name),
      chips,
      el('p', { class: 'wp-about' }, bi(guide?.about) || bi(manifest.description)),
      el('div', { class: 'btn-row wp-actions' },
        el('button', { class: 'btn btn-primary', onclick: () => { off(); onStartSession(manifest.id); } }, icon('play', 16), t('worldCard.start')),
        sheets.length ? el('button', { class: 'btn btn-secondary', onclick: (e) => printAll(e.currentTarget) }, icon('download', 16), t('guide.printAll')) : null
      )
    )
  ));

  if (!guide) {
    out.push(el('div', { class: 'empty-note' }, t('guide.noGuide')));
    return out;
  }

  // ——— In-page navigation ———
  const nav = el('nav', { class: 'wp-nav', 'aria-label': t('guide.sectionsNav') },
    el('a', { href: '#wp-sheets', class: 'btn btn-chip' }, '🖍 ', t('guide.sheetsTitle')),
    story ? el('a', { href: '#wp-story', class: 'btn btn-chip' }, '📖 ', t('guide.storyTitle')) : null,
    el('a', { href: '#wp-teacher', class: 'btn btn-chip' }, '🧑‍🏫 ', t('guide.teacherTitle')));
  nav.addEventListener('click', (e) => {
    const a = e.target.closest('a'); if (!a) return;
    e.preventDefault();
    document.querySelector(a.getAttribute('href'))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  out.push(nav);

  // ——— Printable sheets ———
  const sheetCard = (sheet, thumb, caption) => {
    const dl = el('button', { class: 'btn btn-sm btn-secondary', onclick: async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { await downloadSheetPng(sheet, { logoUrl }); } catch (err) { console.error(err); toast(t('guide.printFailed'), { type: 'error' }); }
      finally { b.disabled = false; }
    } }, icon('download', 14), t('guide.downloadPng'));
    const pr = el('button', { class: 'btn btn-sm btn-ghost', onclick: async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { await printSheets([sheet], { logoUrl, title: `Doodle World — ${sheet.label}` }); } catch (err) { console.error(err); toast(t('guide.printFailed'), { type: 'error' }); }
      finally { b.disabled = false; }
    } }, t('guide.print'));
    return el('article', { class: `sheet-card sheet-${sheet.kind}` },
      thumb,
      el('div', { class: 'sheet-card-body' },
        el('h4', {}, sheet.label),
        caption ? el('p', { class: 'muted' }, caption) : null,
        el('div', { class: 'sheet-card-actions' }, dl, pr)));
  };
  const typeName = (id) => bi((manifest.characterTypes || []).find((c) => c.id === id)?.name);
  const charSheets = sheets.filter((s) => s.kind === 'character');
  const freeSheet = sheets.find((s) => s.kind === 'free');
  const roleSheets = sheets.filter((s) => s.kind === 'role');

  const charGrid = el('div', { class: 'sheet-grid' },
    ...charSheets.map((s) => {
      const c = guide.suggestedCharacters.find((x) => `char-${x.art}` === s.id);
      return sheetCard(s, svgNode(artThumb(c.art), 'sheet-thumb sheet-thumb-art'), c.type ? t('guide.moveAs', { type: typeName(c.type) }) : null);
    }),
    freeSheet ? sheetCard(freeSheet, el('div', { class: 'sheet-thumb sheet-thumb-free' }, el('span', {}, '✏️'), el('small', {}, bi(guide.freeDraw))), t('guide.freeCaption')) : null);

  out.push(el('section', { class: 'wp-section', id: 'wp-sheets' },
    el('h2', { class: 'section-title' }, '🖍 ', t('guide.sheetsTitle')),
    el('p', { class: 'muted wp-lead' }, t('guide.sheetsIntro')),
    charGrid,
    el('details', { class: 'wp-preview' },
      el('summary', {}, t('guide.previewSheet')),
      svgNode(sheets[0].build({}), 'wp-preview-sheet'))
  ));

  // ——— Story ———
  if (story) {
    const sg = story.guide;
    const storyChips = el('div', { class: 'wp-chips' },
      sg?.ages ? el('span', { class: 'tag tag-age' }, '👶 ', agesLabel(sg.ages)) : null,
      ...(sg?.values || []).map((v) => el('span', { class: 'tag tag-value' }, '⭐ ', bi(v))));
    out.push(el('section', { class: 'wp-section', id: 'wp-story' },
      el('h2', { class: 'section-title' }, '📖 ', t('guide.storyTitle'), ': ', bi(story.title)),
      storyChips,
      sg?.summary ? el('p', { class: 'wp-about' }, bi(sg.summary)) : el('p', { class: 'muted' }, t('guide.storyNoSummary')),
      el('p', { class: 'muted wp-lead' }, t('guide.storyHow')),
      sg?.questions?.length ? el('div', { class: 'wp-box' }, el('h3', {}, t('guide.storyQuestions')), el('ul', {}, ...sg.questions.map((q) => el('li', {}, bi(q))))) : null,
      roleSheets.length ? el('h3', { class: 'wp-sub' }, t('guide.roleSheets')) : null,
      roleSheets.length ? el('div', { class: 'sheet-grid' }, ...roleSheets.map((s) => {
        const r = sg.drawRoles.find((x) => `role-${x.id}` === s.id);
        return sheetCard(s, el('div', { class: 'sheet-thumb sheet-thumb-free' }, el('span', {}, '🦸'), el('small', {}, bi(r.prompt))), null);
      })) : null
    ));
  }

  // ——— Teacher guide ———
  const list = (items) => el('ul', {}, ...(items || []).map((x) => el('li', {}, bi(x))));
  const skillName = (id) => bi(categories?.skills?.[id]) || id;
  const teacher = el('section', { class: 'wp-section', id: 'wp-teacher' },
    el('h2', { class: 'section-title' }, '🧑‍🏫 ', t('guide.teacherTitle')),
    el('p', { class: 'muted wp-lead' }, t('guide.teacherIntro')));
  if (guide.goals?.length) teacher.appendChild(el('div', { class: 'wp-box wp-goals' }, el('h3', {}, '🎯 ', t('guide.goals')), list(guide.goals)));
  teacher.appendChild(el('div', { class: 'wp-steps' },
    guide.before?.length ? el('div', { class: 'wp-box' }, el('h3', {}, '1 · ', t('guide.before')), list(guide.before)) : null,
    guide.during?.length ? el('div', { class: 'wp-box' }, el('h3', {}, '2 · ', t('guide.during')), list(guide.during)) : null,
    guide.after?.length ? el('div', { class: 'wp-box' }, el('h3', {}, '3 · ', t('guide.after')), list(guide.after)) : null));
  if (guide.activities?.length) {
    teacher.appendChild(el('h3', { class: 'wp-sub' }, '💡 ', t('guide.activities')));
    teacher.appendChild(el('div', { class: 'activity-grid' }, ...guide.activities.map((a) =>
      el('article', { class: `activity-card skill-${a.skill || 'other'}` },
        a.skill ? el('span', { class: 'tag tag-skill' }, skillName(a.skill)) : null,
        el('h4', {}, bi(a.title)),
        el('p', {}, bi(a.steps))))));
  }
  teacher.appendChild(el('div', { class: 'wp-steps' },
    guide.questions?.length ? el('div', { class: 'wp-box' }, el('h3', {}, '💬 ', t('guide.questions')), list(guide.questions)) : null,
    guide.tips?.length ? el('div', { class: 'wp-box' }, el('h3', {}, '📸 ', t('guide.tips')), list(guide.tips)) : null));
  out.push(teacher);
  return out;
}
