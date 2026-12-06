/**
 * Doodle World — Story Mode: on-screen layer (title, cast cards, subtitles, credits).
 * Plain DOM on top of the 3D canvas; all text comes from the story / locales.
 */

import { el } from '../ui/components.js';

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/** Small canvas thumbnail of a drawing (from the actor's texture image). */
export function thumb(image, size = 120, flipped = false) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  c.className = 'story-thumb';
  if (!image) return c;
  const g = c.getContext('2d');
  const w = image.width || size, h = image.height || size;
  const k = Math.min(size / w, size / h) * 0.92;
  try {
    if (flipped) { g.translate(0, size); g.scale(1, -1); }
    g.drawImage(image, (size - w * k) / 2, (size - h * k) / 2, w * k, h * k);
  } catch { /* closed bitmap */ }
  return c;
}

export class StoryUI {
  constructor(host, { dir = 'rtl', onStop, labels = {} } = {}) {
    this.root = el('div', { class: 'story-layer', dir });
    this.titleBox = el('div', { class: 'story-title hidden' });
    this.roleBox = el('div', { class: 'story-role hidden' });
    this.chipsBox = el('div', { class: 'story-chips hidden' });
    this.subBox = el('div', { class: 'story-subtitle hidden', 'aria-live': 'polite' });
    this.creditsBox = el('div', { class: 'story-credits hidden' });
    this.progress = el('div', { class: 'story-progress' }, el('span'));
    this.stopBtn = el('button', { class: 'story-stop', type: 'button', onclick: () => onStop?.() }, labels.stop || '■');
    this.curtain = el('div', { class: 'story-curtain' });
    this.root.append(this.curtain, this.titleBox, this.roleBox, this.chipsBox, this.subBox, this.creditsBox, this.progress, this.stopBtn);
    host.appendChild(this.root);
    document.body.classList.add('in-story');
  }

  /** Short white flash (effect "flash"). */
  flash() {
    const f = el('div', { class: 'story-flash' });
    this.root.appendChild(f);
    setTimeout(() => f.remove(), 900);
  }

  curtainOpen() { this.curtain.classList.add('open'); }
  curtainClose() { this.curtain.classList.remove('open'); }

  setProgress(k) { this.progress.firstChild.style.width = `${Math.round(Math.min(1, Math.max(0, k)) * 100)}%`; }

  showTitle(title, subtitle) {
    this.titleBox.innerHTML = '';
    this.titleBox.append(el('div', { class: 'story-title-main' }, title), el('div', { class: 'story-title-sub' }, subtitle || ''));
    this.titleBox.classList.remove('hidden');
  }
  hideTitle() { this.titleBox.classList.add('hidden'); }

  showRole({ title, name, image, flipped }) {
    this.roleBox.innerHTML = '';
    this.roleBox.append(thumb(image, 140, flipped), el('div', { class: 'story-role-text' }, el('div', { class: 'story-role-title' }, title), el('div', { class: 'story-role-name' }, name)));
    this.roleBox.classList.remove('hidden', 'pop');
    void this.roleBox.offsetWidth;
    this.roleBox.classList.add('pop');
  }
  hideRole() { this.roleBox.classList.add('hidden'); }

  showChips(title, members) {
    this.chipsBox.innerHTML = '';
    if (title) this.chipsBox.appendChild(el('div', { class: 'story-chips-title' }, title));
    const wrap = el('div', { class: 'story-chips-list' });
    members.forEach((m, i) => {
      const chip = el('div', { class: 'story-chip', style: `animation-delay:${Math.min(i * 0.06, 1.6)}s` }, thumb(m.image, 56, m.flipped), el('span', {}, m.name));
      wrap.appendChild(chip);
    });
    this.chipsBox.appendChild(wrap);
    this.chipsBox.classList.remove('hidden');
  }
  hideChips() { this.chipsBox.classList.add('hidden'); }

  /** Subtitle with the children's names highlighted. */
  subtitle(text, names = []) {
    this.subBox.innerHTML = '';
    const list = names.filter(Boolean).sort((a, b) => b.length - a.length);
    if (!list.length) {
      this.subBox.textContent = text;
    } else {
      const re = new RegExp(`(${list.map(escapeRe).join('|')})`, 'g');
      for (const part of String(text).split(re)) {
        if (!part) continue;
        this.subBox.appendChild(list.includes(part) ? el('span', { class: 'story-name' }, part) : document.createTextNode(part));
      }
    }
    this.subBox.classList.remove('hidden');
  }
  hideSubtitle() { this.subBox.classList.add('hidden'); }

  showCredits({ theEnd, starring, items, clap }) {
    this.creditsBox.innerHTML = '';
    const list = el('div', { class: 'story-credits-list' });
    for (const it of items) {
      list.appendChild(el('div', { class: `story-credit role-${it.role}` }, thumb(it.image, 64, it.flipped), el('div', {}, el('div', { class: 'story-credit-role' }, it.title), el('div', { class: 'story-credit-name' }, it.name))));
    }
    this.creditsBox.append(
      el('div', { class: 'story-credits-end' }, theEnd),
      el('div', { class: 'story-credits-starring' }, starring),
      list,
      el('div', { class: 'story-credits-clap' }, clap || ''),
    );
    this.creditsBox.classList.remove('hidden');
  }

  destroy() {
    this.root.remove();
    document.body.classList.remove('in-story');
  }
}
