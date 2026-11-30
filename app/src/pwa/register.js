/**
 * Doodle World — service worker registration (spec §4).
 * Registration is defensive: absence of SW (or a rejected registration) never
 * blocks the online experience.
 */

import { logDiagnostic } from '../core/errors.js';

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const register = async () => {
    try {
      const reg = await navigator.serviceWorker.register('sw.js', { scope: './' });
      logDiagnostic('info', 'pwa', `Service worker registered (scope ${reg.scope})`);
      navigator.serviceWorker.addEventListener('message', (ev) => {
        if (ev.data?.type === 'SW_UPDATED') {
          // A new version activated while this page was open.
          console.info('[pwa] updated to', ev.data.version);
        }
      });
    } catch (err) {
      logDiagnostic('warn', 'pwa', 'Service worker registration failed', { error: String(err) });
    }
  };
  // Boot can finish after the load event on slow first visits — never rely
  // on the load listener alone.
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register);
}
