/**
 * Doodle World — gate screens (v1.2): client login, subscription blocked, demo ended.
 */

import { getConfig } from '../core/config.js';
import { bi, t, currentLang, setLang, languagesEnabled } from '../core/i18n.js';
import { el, icon } from './components.js';

function shell(...children) {
  const cfg = getConfig();
  const langs = languagesEnabled();
  return el('div', { class: 'gate-screen' },
    el('div', { class: 'gate-card' },
      el('div', { class: 'gate-brand' },
        el('img', { src: cfg.branding.logo.header, alt: '', class: cfg.branding.logo.isWordmark ? 'brand-logo brand-wordmark' : 'brand-logo', onerror: (e) => e.target.remove() }),
        el('h1', { class: cfg.branding.logo.isWordmark ? 'brand-name sr-only' : 'brand-name' }, bi(cfg.branding.businessName))
      ),
      ...children,
      langs.length > 1
        ? el('div', { class: 'gate-langs' }, ...langs.map((lang) => el('button', {
            class: `btn btn-chip${currentLang() === lang ? ' active' : ''}`,
            type: 'button',
            onclick: () => setLang(lang),
          }, lang === 'ar' ? 'العربية' : 'English')))
        : null
    )
  );
}

/** Username + password form. onSubmit(username, password) → Promise<boolean>. */
export function renderLogin(app, { onSubmit }) {
  app.innerHTML = '';
  const user = el('input', { class: 'input', type: 'text', autocomplete: 'username', required: true, id: 'gate-user' });
  const pass = el('input', { class: 'input', type: 'password', autocomplete: 'current-password', required: true, id: 'gate-pass' });
  const msg = el('p', { class: 'gate-error', role: 'alert' });
  const btn = el('button', { class: 'btn btn-primary btn-lg', type: 'submit' }, icon('shield', 16), t('license.loginButton'));
  const form = el('form', { class: 'gate-form' },
    el('h2', {}, t('license.loginTitle')),
    el('p', { class: 'muted' }, t('license.loginHint')),
    el('label', { for: 'gate-user' }, t('license.username')), user,
    el('label', { for: 'gate-pass' }, t('license.password')), pass,
    msg, btn
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    btn.disabled = true;
    msg.textContent = '';
    let ok = false;
    try { ok = await onSubmit(user.value, pass.value); } catch (err) { msg.textContent = String(err?.message || err); }
    btn.disabled = false;
    if (!ok && !msg.textContent) { msg.textContent = t('license.loginFailed'); pass.value = ''; pass.focus(); }
  });
  app.appendChild(shell(form));
  setTimeout(() => user.focus(), 50);
}

/** Subscription not valid (expired / not started / suspended). */
export function renderBlocked(app, { status }) {
  const cfg = getConfig();
  const lic = cfg.license;
  app.innerHTML = '';
  const sub = lic.subscription || {};
  app.appendChild(shell(
    el('div', { class: 'gate-block' },
      el('div', { class: 'gate-icon' }, icon('alert', 34)),
      el('h2', {}, t(`license.${status}Title`)),
      el('p', {}, t(`license.${status}Text`, { start: sub.start || '', end: sub.end || '' })),
      el('a', { class: 'btn btn-primary btn-lg', href: lic.contactUrl, target: '_blank', rel: 'noopener' }, t('license.contactUs'))
    )
  ));
}

/** Demo time is over for this world. */
export function renderDemoEnded(app, { onBack }) {
  const cfg = getConfig();
  const demo = cfg.license.demo;
  app.innerHTML = '';
  app.appendChild(shell(
    el('div', { class: 'gate-block' },
      el('div', { class: 'gate-icon gate-icon-happy' }, icon('zap', 34)),
      el('h2', {}, t('demo.endedTitle')),
      el('p', {}, t('demo.endedText', { minutes: demo.sessionMinutes })),
      el('div', { class: 'btn-row' },
        el('button', { class: 'btn btn-secondary btn-lg', type: 'button', onclick: onBack }, icon('world', 16), t('demo.tryAnother')),
        el('a', { class: 'btn btn-primary btn-lg', href: demo.ctaUrl, target: '_blank', rel: 'noopener' }, t('demo.getFull'))
      )
    )
  ));
}
