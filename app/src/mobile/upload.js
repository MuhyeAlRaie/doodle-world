/**
 * Doodle World — phone upload page (opened by scanning the QR code on a screen).
 *
 *   1. Take a photo of the drawing (or pick one from the gallery)
 *   1b. Crop: drag a frame tightly around the drawing (starts on the detected sheet)
 *   2. Background removal runs HERE, on the phone → preview of the cut-out
 *   3. The child picks what the drawing is (walks / flies / swims / stays…)
 *      and optionally types a first name
 *   4. Send → Supabase → the screen adds it to the world and deletes it from Supabase
 */

import { init as initI18n, t, bi, setLang, currentLang } from '../core/i18n.js';
import { on } from '../core/events.js';
import { ErrorCode } from '../core/errors.js';
import { loadRemoteConfig, isRemoteConfigured } from '../remote/remote.js';
import { parseUploadParams, cleanName } from '../remote/protocol.js';
import { loadWorldManifest } from '../world/worldLoader.js';
import { listCharacterTypes } from '../world/characterTypes.js';
import { prepareDrawing, decodeToCanvas, suggestCrop } from './prepare.js';
import { createCropper, cropCanvas, isFullRect, FULL_RECT } from './cropper.js';
import { sendDrawing } from './sender.js';
import { el, icon } from '../ui/components.js';

const root = document.getElementById('m-app');
const params = parseUploadParams(window.location.search);

const state = {
  remote: null,
  manifest: null,
  types: [],
  source: null,        // upright photo canvas (kept so the crop can be edited)
  crop: null,          // normalised {x,y,w,h} chosen on the crop screen
  prepared: null,      // { blob, lowQuality, usedWholePhoto, cropped }
  previewUrl: null,
  type: null,
  name: '',
  step: 'capture',     // capture | loading | crop | processing | review | sending | sent | fatal
  error: null,         // { code, message }
  fatal: null,
};

async function boot() {
  const supported = typeof createImageBitmap === 'function' && typeof fetch === 'function' && 'Promise' in window;
  let langPref = params.lang;
  try { langPref = localStorage.getItem('dw.m.lang') || langPref; } catch { /* ignore */ }
  await initI18n({ mode: 'ar-en', defaultLang: params.lang || 'ar', persisted: langPref });
  on('i18n:changed', ({ lang }) => { try { localStorage.setItem('dw.m.lang', lang); } catch { /* ignore */ } render(); });

  if (!supported) return fatal(t('mobile.unsupported'));
  if (!params.screenId) return fatal(t('errors.UPLOAD_INVALID.detail'), t('errors.UPLOAD_INVALID.title'));

  try {
    state.remote = await loadRemoteConfig();
  } catch {
    return fatal(t('errors.REMOTE_NOT_CONFIGURED.detail'), t('errors.REMOTE_NOT_CONFIGURED.title'));
  }
  if (!isRemoteConfigured(state.remote)) return fatal(t('errors.REMOTE_NOT_CONFIGURED.detail'), t('errors.REMOTE_NOT_CONFIGURED.title'));

  if (params.worldId) {
    try {
      state.manifest = await loadWorldManifest(params.worldId, { worldsRoot: 'worlds/', manifestFile: 'world.json' });
    } catch { state.manifest = null; }
  }
  state.types = listCharacterTypes(state.manifest);
  if (state.types.length === 1) state.type = state.types[0].id;
  render();
}

function fatal(message, title = null) {
  state.step = 'fatal';
  state.fatal = { title, message };
  render();
}

/* ---------------- actions ---------------- */

async function onPhoto(file) {
  if (!file) return;
  releasePreview();
  state.error = null;
  state.prepared = null;
  state.source = null;
  state.step = 'loading';
  render();
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
  try {
    state.source = await decodeToCanvas(file, state.remote.mobile?.maxPhotoSide || 2400);
    state.crop = suggestCrop(state.source);
    state.step = 'crop';
  } catch {
    state.step = 'capture';
    state.error = { message: t('mobile.empty') };
  }
  render();
}

async function onCropConfirm(rect) {
  if (!state.source) return;
  state.crop = rect;
  releasePreview();
  state.error = null;
  state.prepared = null;
  state.step = 'processing';
  render();
  // Let the spinner paint before the heavy work starts.
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
  try {
    const cropped = !isFullRect(rect);
    const prepared = await prepareDrawing(cropCanvas(state.source, rect), {
      maxPhotoSide: state.remote.mobile?.maxPhotoSide || 2400,
      ml: state.remote.mobile?.backgroundRemoval || { engine: 'lab' },
      cropped,
    });
    state.prepared = prepared;
    state.previewUrl = URL.createObjectURL(prepared.blob);
    state.step = 'review';
  } catch (err) {
    state.step = 'crop';
    const code = err?.code && ErrorCode[err.code] ? err.code : ErrorCode.BG_REMOVAL_FAILED;
    state.error = code === ErrorCode.BG_REMOVAL_FAILED ? { message: t('mobile.empty') } : { title: t(`errors.${code}.title`), message: t(`errors.${code}.detail`) };
  }
  render();
}

function editCrop() {
  if (!state.source) return;
  state.error = null;
  state.step = 'crop';
  render();
}

async function onSend() {
  if (!state.prepared) return;
  if (!state.type) { state.error = { message: t('mobile.chooseType') }; render(); return; }
  state.error = null;
  state.step = 'sending';
  render();
  try {
    await sendDrawing({
      remote: state.remote,
      screenId: params.screenId,
      worldId: params.worldId,
      type: state.type,
      name: params.askName ? cleanName(state.name) : null,
      blob: state.prepared.blob,
    });
    state.step = 'sent';
  } catch (err) {
    state.step = 'review';
    state.error = err?.busy
      ? { message: t('mobile.tooMany') }
      : err?.tooLarge
        ? { message: t('mobile.tooLarge') }
        : err && err.network === false
          ? { title: t('errors.UPLOAD_FAILED.title'), message: t('mobile.sendRejected') }
          : { title: t('errors.UPLOAD_FAILED.title'), message: t('errors.UPLOAD_FAILED.detail') };
  }
  render();
}

function reset() {
  releasePreview();
  state.source = null;
  state.crop = null;
  state.prepared = null;
  state.error = null;
  state.type = state.types.length === 1 ? state.types[0].id : null;
  state.step = 'capture';
  render();
}

function releasePreview() {
  if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
  state.previewUrl = null;
}

/* ---------------- rendering ---------------- */

function photoButtons(retake = false) {
  const mk = (labelKey, capture, cls, iconName) => {
    const input = el('input', { type: 'file', accept: 'image/*', class: 'm-file' });
    if (capture) input.setAttribute('capture', 'environment');
    input.addEventListener('change', () => { onPhoto(input.files?.[0]); input.value = ''; });
    return el('label', { class: `btn ${cls} m-big` }, icon(iconName, 22), el('span', {}, t(labelKey)), input);
  };
  return el('div', { class: 'm-actions' },
    mk(retake ? 'mobile.retake' : 'mobile.takePhoto', true, retake ? 'btn-secondary' : 'btn-primary', 'camera'),
    mk('mobile.pickPhoto', false, retake ? 'btn-ghost' : 'btn-secondary', 'download'),
  );
}

function header() {
  const langs = ['ar', 'en'].map((lang) => el('button', {
    class: `btn btn-chip${currentLang() === lang ? ' active' : ''}`,
    onclick: () => setLang(lang),
  }, lang === 'ar' ? 'العربية' : 'English'));
  return el('header', { class: 'm-header' },
    el('div', { class: 'm-brand' },
      el('img', { src: 'assets/branding/logo-wordmark.webp', alt: 'Doodle World', class: 'm-logo', onerror: (e) => e.target.remove() }),
      el('div', {},
        el('h1', {}, t('mobile.pageTitle')),
        state.manifest ? el('p', { class: 'm-world' }, t('mobile.toWorld', { world: bi(state.manifest.name) })) : null,
      ),
    ),
    el('div', { class: 'm-langs' }, ...langs),
  );
}

function errorBox() {
  if (!state.error) return null;
  return el('div', { class: 'm-error', role: 'alert' },
    icon('alert', 18),
    el('div', {}, state.error.title ? el('strong', {}, state.error.title) : null, el('p', {}, state.error.message)),
  );
}

function render() {
  root.innerHTML = '';
  root.appendChild(header());
  const body = el('section', { class: 'm-body' });
  root.appendChild(body);

  if (state.step === 'fatal') {
    body.appendChild(el('div', { class: 'm-card m-center' },
      el('div', { class: 'm-emoji' }, '😕'),
      state.fatal.title ? el('h2', {}, state.fatal.title) : null,
      el('p', {}, state.fatal.message),
    ));
    return;
  }

  if (state.step === 'capture') {
    body.appendChild(el('div', { class: 'm-card m-center' },
      el('div', { class: 'm-emoji' }, '📸'),
      el('h2', {}, t('mobile.step1')),
      el('p', { class: 'm-hint' }, t('mobile.step1Hint')),
      errorBox(),
      photoButtons(),
    ));
    return;
  }

  if (state.step === 'loading') {
    body.appendChild(el('div', { class: 'm-card m-center' },
      el('div', { class: 'm-spinner', 'aria-hidden': 'true' }),
      el('h2', {}, t('mobile.loadingPhoto')),
    ));
    return;
  }

  if (state.step === 'crop') {
    const cropper = createCropper(state.source, {
      rect: state.crop || FULL_RECT,
      onChange: (r) => { state.crop = r; },
    });
    body.appendChild(el('div', { class: 'm-card' },
      el('h2', { class: 'm-center-text' }, t('mobile.cropTitle')),
      el('p', { class: 'm-hint m-center-text' }, t('mobile.cropHint')),
      cropper.node,
      errorBox(),
      el('button', { class: 'btn btn-primary m-big', onclick: () => onCropConfirm(cropper.getRect()) }, icon('check', 22), t('mobile.cropConfirm')),
      el('div', { class: 'm-crop-actions' },
        el('button', { class: 'btn btn-secondary', onclick: () => cropper.setRect(FULL_RECT) }, icon('refresh', 18), t('mobile.cropWhole')),
      ),
      el('div', { class: 'm-retake' }, photoButtons(true)),
    ));
    return;
  }

  if (state.step === 'processing') {
    body.appendChild(el('div', { class: 'm-card m-center' },
      el('div', { class: 'm-spinner', 'aria-hidden': 'true' }),
      el('h2', {}, t('mobile.processing')),
      el('p', { class: 'm-hint' }, t('mobile.processingHint')),
    ));
    return;
  }

  if (state.step === 'sent') {
    body.appendChild(el('div', { class: 'm-card m-center m-sent' },
      el('div', { class: 'm-emoji m-bounce' }, '🎉'),
      el('h2', {}, t('mobile.sentTitle')),
      el('p', { class: 'm-hint' }, t('mobile.sentHint')),
      state.previewUrl ? el('img', { class: 'm-sent-img', src: state.previewUrl, alt: '' }) : null,
      el('button', { class: 'btn btn-primary m-big', onclick: reset }, icon('refresh', 20), t('mobile.another')),
    ));
    return;
  }

  // review / sending
  const sending = state.step === 'sending';
  const preview = el('div', { class: 'm-preview' }, el('img', { src: state.previewUrl, alt: t('mobile.previewTitle') }));
  const notes = [];
  if (state.prepared?.lowQuality) notes.push(el('p', { class: 'm-note' }, t('mobile.lowQuality')));
  else if (state.prepared?.usedWholePhoto && !state.prepared?.cropped) notes.push(el('p', { class: 'm-note' }, t('mobile.noPaper')));

  body.appendChild(el('div', { class: 'm-card' },
    el('h2', { class: 'm-center-text' }, t('mobile.previewTitle')),
    preview,
    ...notes,
    state.source ? el('button', { class: 'btn btn-secondary m-edit-crop', disabled: sending || undefined, onclick: editCrop }, icon('crop', 18), t('mobile.cropEdit')) : null,
    el('div', { class: 'm-retake' }, photoButtons(true)),
  ));

  const typeGrid = el('div', { class: 'm-types', role: 'radiogroup', 'aria-label': t('mobile.typeTitle') },
    ...state.types.map((tp) => {
      const selected = state.type === tp.id;
      return el('button', {
        class: `m-type${selected ? ' selected' : ''}`,
        role: 'radio',
        'aria-checked': selected ? 'true' : 'false',
        disabled: sending || undefined,
        onclick: () => { state.type = tp.id; state.error = null; render(); },
      },
        el('span', { class: 'm-type-icon' }, tp.icon || '✨'),
        el('span', { class: 'm-type-name' }, bi(tp.name)),
        bi(tp.hint) ? el('span', { class: 'm-type-hint' }, bi(tp.hint)) : null,
      );
    }),
  );

  const nameInput = params.askName ? el('input', {
    class: 'input m-name', maxlength: 24, value: state.name, placeholder: t('mobile.namePlaceholder'),
    autocomplete: 'off', enterkeyhint: 'done', disabled: sending || undefined,
    oninput: (e) => { state.name = e.target.value; },
  }) : null;

  body.appendChild(el('div', { class: 'm-card' },
    state.types.length > 1 ? el('h2', {}, t('mobile.typeTitle')) : null,
    state.types.length > 1 ? el('p', { class: 'm-hint' }, t('mobile.typeHint')) : null,
    state.types.length > 1 ? typeGrid : null,
    nameInput ? el('label', { class: 'm-label' }, t('mobile.nameLabel')) : null,
    nameInput,
    errorBox(),
    el('button', { class: 'btn btn-primary m-big m-send', disabled: sending || undefined, onclick: onSend },
      sending ? el('span', { class: 'm-spinner sm', 'aria-hidden': 'true' }) : icon('zap', 20),
      sending ? t('mobile.sending') : t('mobile.send')),
  ));
}

boot().catch((err) => fatal(String(err?.message || err)));
