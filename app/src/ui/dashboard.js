/**
 * Doodle World — operator dashboard (spec §5).
 * World selection, language, offline status, phone/QR connection, settings.
 */

import { getConfig } from '../core/config.js';
import { bi, t, currentLang, setLang, languagesEnabled } from '../core/i18n.js';
import { on, emit } from '../core/events.js';
import * as store from '../core/characterStore.js';
import { isRemoteConfigured, regenerateScreenId } from '../remote/remote.js';
import { exportDiagnostics } from '../core/errors.js';
import { storageEstimate, formatMB } from '../core/storage.js';
import { loadWorldManifest, worldPreviewUrl } from '../world/worldLoader.js';
import { session } from '../core/session.js';
import { readinessState, repairOfflineFiles } from '../pwa/readiness.js';
import { el, icon, statusChip, openModal, toast } from './components.js';
import { loadCategories, loadWorldGuide, categoryById } from '../guides/guides.js';
import { matchesFilter, countByCategory } from '../guides/guideFormat.js';
import { agesLabel } from './worldPage.js';

let worldCache = null;
/** Dashboard filter (kept while the operator opens a world page and comes back). */
const filter = { category: 'all', occasion: null, age: null };

async function fetchWorlds() {
  if (worldCache) return worldCache;
  const cfg = getConfig();
  const enabled = cfg.experience.enabledWorlds;
  const worlds = [];
  for (const id of enabled) {
    try {
      const manifest = await loadWorldManifest(id, cfg.worlds);
      worlds.push(manifest);
    } catch (err) {
      console.warn('World unavailable:', id, err);
    }
  }
  worldCache = worlds;
  return worlds;
}

export function renderDashboard(app, opts) {
  const { onStartSession, onOpenWorld = null, settings, onSettingsChanged, onSignOut = null, license = null } = opts;
  const cfg = getConfig();
  const plan = cfg.license?.plan || 'standard';
  const offs = [
    on('i18n:changed', () => rerender()),
    on('readiness:changed', () => updateReadinessChip()),
  ];
  const cleanup = () => offs.forEach((off) => off());
  if (app._dashboardCleanup) app._dashboardCleanup();
  app._dashboardCleanup = cleanup;
  // Guard against double renders (main.js and the i18n listener both may
  // trigger a re-render on the same language change).
  app.innerHTML = '';

  let selectedWorld = cfg.experience.defaultWorld;
  const readiness = readinessState();

  // — Header —
  const brand = el('div', { class: 'brand' },
    el('img', { src: cfg.branding.logo.header, alt: '', class: cfg.branding.logo.isWordmark ? 'brand-logo brand-wordmark' : 'brand-logo', onerror: (e) => e.target.remove() }),
    el('div', {},
      el('h1', { class: cfg.branding.logo.isWordmark ? 'brand-name sr-only' : 'brand-name' }, bi(cfg.branding.businessName)),
      el('div', { class: 'brand-sub' }, cfg.product.poweredByVisible ? t('common.poweredBy') : '')
    )
  );

  const langToggle = languagesEnabled().length > 1
    ? el('div', { class: 'lang-toggle', role: 'group', 'aria-label': t('common.language') },
        ...languagesEnabled().map((lang) =>
          el('button', {
            class: `btn btn-chip${currentLang() === lang ? ' active' : ''}`,
            'aria-pressed': currentLang() === lang ? 'true' : 'false',
            onclick: () => setLang(lang),
          }, lang === 'ar' ? 'العربية' : 'English')
        ))
    : null;

  const readinessChip = el('div', { id: 'readiness-chip' });
  function updateReadinessChip() {
    const r = readinessState();
    readinessChip.innerHTML = '';
    const map = {
      ready: { tone: 'success', icon: 'check', label: t('dashboard.offlineReady') },
      checking: { tone: 'neutral', icon: 'refresh', label: t('dashboard.offlineChecking') },
      'not-ready': { tone: 'warn', icon: 'alert', label: t('dashboard.offlineNotReady') },
      'online-required': { tone: 'warn', icon: 'wifi_off', label: t('dashboard.offlineNotReady') },
      unsupported: { tone: 'neutral', icon: 'alert', label: t('dashboard.offlineNotReady') },
      unknown: { tone: 'neutral', icon: 'refresh', label: t('dashboard.offlineChecking') },
    };
    const m = map[r.status] || map.unknown;
    readinessChip.appendChild(statusChip({ ...m }));
  }
  updateReadinessChip();

  const header = el('header', { class: 'dash-header' },
    brand,
    el('div', { class: 'dash-header-actions' },
      readinessChip,
      langToggle,
      el('button', { class: 'btn btn-ghost', onclick: () => openSettings() }, icon('settings'), t('dashboard.settings')),
      onSignOut ? el('button', { class: 'btn btn-ghost', onclick: () => onSignOut() }, icon('stop', 16), t('license.signOut')) : null
    )
  );

  // — Status strip —
  const strip = el('div', { class: 'dash-strip' },
    statusChip({ tone: 'neutral', icon: 'users', label: t('session.characterCount', { count: 0, max: cfg.capacity.maxActiveCharacters }) }),
    statusChip({ tone: 'neutral', icon: 'globe', label: `${t('dashboard.version')} ${cfg.product.appVersion}` }),
    statusChip({
      tone: 'neutral', icon: 'shield',
      label: t(`license.plan.${plan}`),
    }),
    plan !== 'demo' && cfg.license?.subscription
      ? statusChip({
          tone: license?.daysLeft != null && license.daysLeft <= 14 ? 'warn' : 'neutral',
          icon: 'check',
          label: t('license.validUntil', { end: cfg.license.subscription.end, days: license?.daysLeft ?? '—' }),
        })
      : null
  );

  // — Demo banner —
  const demoBanner = plan === 'demo' && cfg.license.demo
    ? el('div', { class: 'demo-banner', role: 'note' },
        icon('zap', 18),
        el('span', {}, t('demo.banner', { minutes: cfg.license.demo.sessionMinutes, max: cfg.license.demo.maxDrawingsPerWorld })),
        el('a', { class: 'btn btn-primary btn-sm', href: cfg.license.demo.ctaUrl, target: '_blank', rel: 'noopener' }, t('demo.getFull'))
      )
    : null;

  // — World cards —
  const grid = el('div', { class: 'world-grid', id: 'world-grid' });
  const filterBar = el('div', { class: 'filter-bar', role: 'group', 'aria-label': t('guide.filterLabel') });
  const section = el('section', { class: 'dash-section' },
    el('h2', { class: 'section-title' }, t('dashboard.selectWorld')),
    filterBar,
    grid
  );

  function rerender() {
    const scroll = window.scrollY;
    renderDashboard(app, opts);
    window.scrollTo(0, scroll);
  }

  Promise.all([fetchWorlds(), loadCategories()]).then(async ([worlds, categories]) => {
    const guides = await Promise.all(worlds.map((w) => loadWorldGuide(w.id)));
    const items = worlds.map((w, i) => ({ w, guide: guides[i] }));
    const counts = countByCategory(guides);

    function drawFilters() {
      filterBar.innerHTML = '';
      const chip = (label, active, onClick, extra = {}) => el('button', {
        class: `btn btn-chip filter-chip${active ? ' active' : ''}${extra.soon ? ' soon' : ''}`,
        'aria-pressed': active ? 'true' : 'false', onclick: onClick, style: extra.color ? `--chip:${extra.color}` : null,
      }, ...label);
      const cats = categories.categories || [];
      const row = el('div', { class: 'filter-row' },
        chip([t('guide.all'), el('span', { class: 'chip-count' }, String(items.length))], filter.category === 'all', () => { filter.category = 'all'; filter.occasion = null; refresh(); }),
        ...cats.map((c) => {
          const n = counts[c.id] || 0;
          return chip([`${c.icon || ''} `, bi(c.name), el('span', { class: 'chip-count' }, n ? String(n) : t('guide.soon'))],
            filter.category === c.id, () => { filter.category = c.id; filter.occasion = null; refresh(); }, { soon: !n, color: c.color });
        }));
      const ageSel = el('select', { class: 'input age-select', 'aria-label': t('guide.ageFilter') },
        el('option', { value: '' }, t('guide.anyAge')),
        ...Array.from({ length: 10 }, (_, i) => i + 3).map((n) => el('option', { value: String(n) }, t('guide.ageN', { n }))));
      ageSel.value = filter.age == null ? '' : String(filter.age);
      ageSel.addEventListener('change', () => { filter.age = ageSel.value ? Number(ageSel.value) : null; refresh(); });
      row.appendChild(el('label', { class: 'age-filter' }, el('span', {}, '👶 ', t('guide.ageFilter')), ageSel));
      filterBar.appendChild(row);

      const cat = categoryById(categories, filter.category);
      if (cat?.occasions?.length) {
        filterBar.appendChild(el('div', { class: 'filter-row filter-sub' },
          chip([t('guide.allOccasions')], !filter.occasion, () => { filter.occasion = null; refresh(); }),
          ...cat.occasions.map((o) => {
            const n = counts[`occasion:${o.id}`] || 0;
            return chip([`${o.icon || ''} `, bi(o.name), el('span', { class: 'chip-count' }, n ? String(n) : t('guide.soon'))],
              filter.occasion === o.id, () => { filter.occasion = o.id; refresh(); }, { soon: !n });
          })));
      }
    }

    function drawGrid() {
      grid.innerHTML = '';
      if (!worlds.length) {
        grid.appendChild(el('div', { class: 'empty-note' }, t('dashboard.noWorlds')));
        return;
      }
      const shown = items.filter(({ guide }) => matchesFilter(guide, filter));
      if (!shown.length) {
        const cat = categoryById(categories, filter.category);
        grid.appendChild(el('div', { class: 'empty-note soon-note' },
          el('div', { class: 'soon-icon' }, cat?.icon || '🌍'),
          el('strong', {}, cat ? t('guide.soonTitle', { name: bi(cat.name) }) : t('guide.noMatch')),
          el('p', {}, cat ? bi(cat.description) : ''),
          el('button', { class: 'btn btn-secondary btn-sm', onclick: () => { filter.category = 'all'; filter.occasion = null; filter.age = null; refresh(); } }, t('guide.showAll'))));
        return;
      }
      for (const { w, guide } of shown) {
        const meta = el('div', { class: 'world-meta' },
          guide?.ages ? el('span', { class: 'tag tag-age' }, '👶 ', agesLabel(guide.ages)) : null,
          ...(guide?.categories || []).map((id) => {
            const c = categoryById(categories, id);
            return c ? el('span', { class: 'tag', title: bi(c.name), style: `--tag:${c.color || '#5B5FE9'}` }, `${c.icon || ''} `, bi(c.name)) : null;
          }));
        const card = el('article', { class: `world-card${w.id === selectedWorld ? ' selected' : ''}`, role: 'button', tabindex: '0' },
          el('div', { class: 'world-thumb' },
            el('img', {
              src: worldPreviewUrl(w.id, cfg.worlds.worldsRoot),
              alt: bi(w.name),
              loading: 'lazy',
              onerror: (e) => { e.target.style.display = 'none'; e.target.parentElement.classList.add('fallback', `wf-${w.id}`); },
            }),
            el('span', { class: 'world-badge' }, w.id === selectedWorld ? t('worldCard.selected') : '')
          ),
          el('div', { class: 'world-body' },
            el('h3', {}, bi(w.name)),
            meta,
            el('p', {}, bi(w.description)),
            el('div', { class: 'world-actions' },
              el('button', {
                class: 'btn btn-primary',
                onclick: (e) => { e.stopPropagation(); onStartSession(w.id); },
              }, icon('play', 16), t('worldCard.start')),
              onOpenWorld ? el('button', {
                class: 'btn btn-ghost',
                onclick: (e) => { e.stopPropagation(); onOpenWorld(w.id); },
              }, '📘 ', t('guide.openGuide')) : null)
          )
        );
        const select = () => {
          selectedWorld = w.id;
          grid.querySelectorAll('.world-card').forEach((c) => c.classList.remove('selected'));
          card.classList.add('selected');
          grid.querySelectorAll('.world-badge').forEach((b) => (b.textContent = ''));
          card.querySelector('.world-badge').textContent = t('worldCard.selected');
        };
        card.addEventListener('click', select);
        card.addEventListener('keydown', (e) => { if (e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(); } });
        grid.appendChild(card);
      }
    }

    function refresh() { drawFilters(); drawGrid(); }
    refresh();
  });

  // — Settings modal —
  function openSettings() {
    const content = buildSettingsContent(settings, onSettingsChanged);
    openModal({ title: t('settings.title'), content, wide: true });
  }

  app.appendChild(header);
  if (demoBanner) app.appendChild(demoBanner);
  app.appendChild(strip);
  app.appendChild(section);
  app.appendChild(el('footer', { class: 'dash-footer' },
    cfg.product.poweredByVisible ? el('span', {}, t('common.poweredBy')) : null,
    el('span', { class: 'privacy-hint' }, t('settings.privacyNote'))
  ));
}

function buildSettingsContent(settings, persist) {
  const cfg = getConfig();
  const expCfg = cfg.experience;

  const content = el('div', { class: 'settings-body' });

  // Phones & QR code (Supabase connection)
  const configured = isRemoteConfigured(cfg.remote);
  const codeLine = el('code', { class: 'screen-code' }, session.screenId);
  const newQrBtn = el('button', { class: 'btn btn-secondary', onclick: () => {
    const modal = openModal({
      title: t('settings.newQr'),
      content: el('div', { class: 'confirm-body' },
        el('p', {}, t('settings.confirmNewQr')),
        el('div', { class: 'btn-row' },
          el('button', { class: 'btn btn-secondary', onclick: () => modal.close() }, t('common.cancel')),
          el('button', { class: 'btn btn-danger', onclick: async () => {
            modal.close();
            regenerateScreenId();
            codeLine.textContent = session.screenId;
            await session.reconnect();
            emit('remote:screenChanged', {});
            toast(t('settings.newQrDone'), { type: 'success' });
          } }, t('settings.newQr'))
        )
      ),
    });
  } }, icon('refresh', 16), t('settings.newQr'));
  content.appendChild(fieldset(t('settings.connection'), [
    row('', el('span', { class: configured ? 'muted' : 'warn-text' }, configured ? t('settings.remoteOk') : t('settings.remoteMissing'))),
    row(t('settings.screenCode'), codeLine),
    row('', newQrBtn),
  ]));

  // Saved characters (IndexedDB in this browser)
  const savedLine = el('span', { class: 'muted' }, '…');
  const refreshSaved = () => store.countByWorld().then((counts) => {
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    savedLine.textContent = t('settings.savedCount', { count: total });
  }).catch(() => { savedLine.textContent = '—'; });
  refreshSaved();
  const clearSavedBtn = el('button', { class: 'btn btn-ghost', onclick: () => {
    const modal = openModal({
      title: t('settings.clearSaved'),
      content: el('div', { class: 'confirm-body' },
        el('p', {}, t('settings.confirmClearSaved')),
        el('div', { class: 'btn-row' },
          el('button', { class: 'btn btn-secondary', onclick: () => modal.close() }, t('common.cancel')),
          el('button', { class: 'btn btn-danger', onclick: async () => {
            modal.close();
            await store.clearAll().catch(() => {});
            session.characters?.clearAll();
            refreshSaved();
            toast(t('settings.savedCleared'), { type: 'success' });
          } }, t('settings.clearSaved'))
        )
      ),
    });
  } }, icon('trash', 16), t('settings.clearSaved'));
  content.appendChild(fieldset(t('settings.savedCharacters'), [
    row('', savedLine),
    row('', clearSavedBtn),
  ]));

  // Audio section
  const volume = slider(settings.experience.masterVolume ?? expCfg.audio.masterVolume, 0, 1, 0.05, (v) => {
    settings.experience.masterVolume = v;
    expCfg.audio.masterVolume = v;
    persist();
    session && import('../core/audio.js').then(({ audio }) => audio.setVolume(v));
  });
  const ambient = checkbox(settings.experience.ambientEnabled ?? expCfg.audio.ambientEnabled, (v) => {
    settings.experience.ambientEnabled = v; expCfg.audio.ambientEnabled = v; persist();
  }, t('settings.ambient'));
  const sfx = checkbox(settings.experience.sfxEnabled ?? expCfg.audio.sfxEnabled, (v) => {
    settings.experience.sfxEnabled = v; expCfg.audio.sfxEnabled = v; persist();
  }, t('settings.sfx'));
  content.appendChild(fieldset(t('settings.audio'), [
    row(t('settings.masterVolume'), volume.root),
    row('', ambient),
    row('', sfx),
  ]));

  // Experience section
  const askName = checkbox(settings.experience.askChildName ?? expCfg.session.askChildName, (v) => {
    settings.experience.askChildName = v; expCfg.session.askChildName = v; persist();
  }, t('settings.askName'));
  const labels = checkbox(settings.experience.showNameLabels ?? expCfg.session.showNameLabels, (v) => {
    settings.experience.showNameLabels = v; expCfg.session.showNameLabels = v; persist();
  }, t('settings.nameLabels'));
  const burst = checkbox(settings.experience.spawnBurst ?? expCfg.visualEffects.spawnBurst, (v) => {
    settings.experience.spawnBurst = v; expCfg.visualEffects.spawnBurst = v; persist();
  }, t('settings.spawnEffects'));

  const presetSelect = el('select', { class: 'input' },
    el('option', { value: '' }, t('settings.presetNone')),
    ...(cfg.presets?.presets || []).map((p) => el('option', { value: p.id }, bi(p.name)))
  );
  presetSelect.value = settings.experience.sectorPreset ?? expCfg.sectorPreset ?? '';
  presetSelect.addEventListener('change', () => {
    settings.experience.sectorPreset = presetSelect.value || null;
    persist();
    toast(`${t('settings.sectorPreset')}: ${presetSelect.value || '—'} (${t('dashboard.version')}: ${t('common.apply')} → ${t('dashboard.startSession')})`, { type: 'info' });
  });

  content.appendChild(fieldset(t('settings.experience'), [
    row('', askName),
    row('', labels),
    row('', burst),
    row(t('settings.sectorPreset'), presetSelect),
  ]));

  // Offline & storage
  const storageLine = el('div', { class: 'storage-line' }, t('dashboard.offlineChecking'));
  storageEstimate().then((est) => {
    if (est) storageLine.textContent = t('settings.storageUsed', { used: formatMB(est.usage), quota: formatMB(est.quota) });
    else storageLine.textContent = '';
  });
  const repairBtn = el('button', { class: 'btn btn-secondary', onclick: async () => {
    repairBtn.disabled = true;
    await repairOfflineFiles();
    repairBtn.disabled = false;
  } }, icon('download', 16), t('settings.repairCache'));
  content.appendChild(fieldset(t('settings.offline'), [
    row('', storageLine),
    row('', repairBtn),
  ]));

  // About
  content.appendChild(fieldset(t('settings.about'), [
    row(t('settings.edition'), el('span', { class: 'muted' }, cfg.product.edition === 'custom-branded' ? t('settings.editionCustom') : t('settings.editionStandard'))),
    row('', el('span', { class: 'muted lock-note' }, icon('shield', 14), ' ' + t('settings.capacityLocked'))),
    row('', el('span', { class: 'muted privacy' }, t('settings.privacyNote'))),
  ]));

  // Diagnostics
  const exportBtn = el('button', { class: 'btn btn-ghost', onclick: () => {
    const blob = new Blob([exportDiagnostics()], { type: 'text/plain' });
    const a = el('a', { href: URL.createObjectURL(blob), download: 'doodle-world-diagnostics.txt' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } }, icon('download', 16), t('settings.exportLogs'));
  content.appendChild(fieldset(t('settings.diagnostics'), [row('', exportBtn)]));

  return content;
}

function fieldset(title, children) {
  return el('fieldset', { class: 'settings-fieldset' },
    el('legend', {}, title),
    ...children.filter(Boolean)
  );
}

function row(label, control) {
  return el('div', { class: 'settings-row' },
    label ? el('label', { class: 'settings-label' }, label) : el('span'),
    control
  );
}

function slider(value, min, max, step, onInput) {
  const valueLabel = el('span', { class: 'slider-value' }, String(value));
  const input = el('input', { type: 'range', min, max, step, value, class: 'slider' });
  input.addEventListener('input', () => {
    valueLabel.textContent = String(input.value);
    onInput(Number(input.value));
  });
  const root = el('div', { class: 'slider-row' }, input, valueLabel);
  return { root, input, value: valueLabel };
}

function checkbox(checked, onChange, label) {
  const id = `chk-${Math.random().toString(36).slice(2, 8)}`;
  return el('label', { class: 'check-row', for: id },
    el('input', { type: 'checkbox', id, checked: !!checked || undefined, onchange: (e) => onChange(e.target.checked) }),
    el('span', {}, label)
  );
}
