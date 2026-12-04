/**
 * Story Mode for Doodle World.
 * Assigns every active drawing a role and directs the existing 2D sprites
 * through a short, narrated story. No generated assets or backend required.
 */

const ROLE_LABELS = {
  ar: { hero: 'البطل الرئيسي', guide: 'رفيق المغامرة', helper: 'المساعدون', explorer: 'المستكشفون', friend: 'أصدقاء الغابة' },
  en: { hero: 'Main hero', guide: 'Guides', helper: 'Helpers', explorer: 'Explorers', friend: 'Forest friends' },
};
import { currentLang } from '../core/i18n.js';

/** Deterministic cast assignment: every drawing receives exactly one role. */
export function assignStoryRoles(records) {
  const list = [...records].sort((a, b) => (a.bornAt || 0) - (b.bornAt || 0));
  const n = list.length;
  if (!n) return [];

  const guideCount = n === 1 ? 0 : n <= 5 ? Math.min(2, n - 1) : 2;
  const helperCount = n <= 2 ? 0 : n <= 5 ? Math.max(0, n - 1 - guideCount) : n <= 10 ? Math.min(3, n - 1 - guideCount) : n <= 20 ? Math.min(5, n - 1 - guideCount) : Math.min(8, n - 1 - guideCount);

  return list.map((record, index) => {
    let role = 'friend';
    if (index === 0) role = 'hero';
    else if (index <= guideCount) role = 'guide';
    else if (index <= guideCount + helperCount) role = 'helper';
    else if (index < Math.ceil(n * 0.8)) role = 'explorer';
    return { id: record.id, name: record.name || null, record, role, roleLabel: (ROLE_LABELS[currentLang()] || ROLE_LABELS.en)[role] };
  });
}

export function summarizeStoryCast(cast) {
  const counts = { hero: 0, guide: 0, helper: 0, explorer: 0, friend: 0 };
  for (const item of cast) counts[item.role]++;
  return counts;
}

const DEFAULT_STORY_ID = 'magic-forest';

async function loadStoryPackage(storyId) {
  if (!/^[a-z0-9-]+$/.test(storyId)) throw new Error('معرف القصة غير صالح.');
  const response = await fetch(`stories/${storyId}/story.json`, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`تعذر تحميل القصة ${storyId} (${response.status}).`);
  const story = await response.json();
  if (story.id !== storyId || !story.worldId || !Array.isArray(story.scenes) || !story.scenes.length) {
    throw new Error(`ملف القصة ${storyId} غير مكتمل: تحقق من id وworldId وscenes.`);
  }
  if (!/^[a-z0-9-]+$/.test(story.worldId)) throw new Error('معرف العالم المرتبط بالقصة غير صالح.');
  const worldResponse = await fetch(`worlds/${story.worldId}/world.json`, { cache: 'force-cache' });
  if (!worldResponse.ok) throw new Error(`العالم المرتبط بالقصة غير موجود: ${story.worldId}.`);
  const world = await worldResponse.json();
  if (world.id !== story.worldId) throw new Error(`معرف العالم لا يطابق المجلد: ${story.worldId}.`);
  return { story, world };
}

export class StoryDirector {
  constructor({ engine, characters, onSubtitle = () => {}, onState = () => {} }) {
    this.engine = engine;
    this.characters = characters;
    this.onSubtitle = onSubtitle;
    this.onState = onState;
    this.cast = [];
    this.active = false;
    this.cancelled = false;
    this._frameOff = null;
    this._resolveWait = null;
    this._saved = new Map();
    this._startedAt = 0;
    this._scene = 'gather';
  }

  async start(storyId = DEFAULT_STORY_ID) {
    if (this.active) return;
    this.cast = assignStoryRoles([...this.characters.characters.values()].filter(r => !r.dead));
    if (!this.cast.length) throw new Error('أضف رسمة واحدة على الأقل قبل بدء القصة.');

    const { story, world } = await loadStoryPackage(storyId);
    this.active = true;
    this.cancelled = false;
    this._saveCharacterState();
    this.characters.storyMode = true;

    this._originalManifest = this.engine.manifest;
    try {
      await this.engine.loadWorld(world);
      this._frameOff = this.engine.onFrame((dt, t) => this._animate(dt, t));
      this.onState({ state: 'playing', count: this.cast.length, roles: summarizeStoryCast(this.cast) });
      const language = currentLang();
      for (const scene of story.scenes) {
        if (this.cancelled) break;
        this._scene = scene.formation || scene.scene || 'gather';
        this._setFormation(this._scene);
        const title = typeof scene.title === 'string' ? scene.title : (scene.title?.[language] || scene.title?.en || '');
        const narration = typeof scene.narration === 'string' ? scene.narration : (scene.narration?.[language] || scene.narration?.en || '');
        this.onSubtitle({ title, text: narration });
        await this._speak(narration);
        if (this.cancelled) break;
        await this._pause(2500);
      }
      if (!this.cancelled) this.onState({ state: 'completed', count: this.cast.length });
    } finally {
      await this.stop({ restore: true });
    }
  }

  _saveCharacterState() {
    this._saved.clear();
    for (const item of this.cast) {
      const s = item.record.sprite;
      this._saved.set(item.id, {
        position: s.position.clone(),
        scale: s.scale.clone(),
        rotation: s.material.rotation,
      });
    }
  }

  _setFormation(scene) {
    const n = this.cast.length;
    this.cast.forEach((item, i) => {
      const rec = item.record;
      const sprite = rec.sprite;
      let x = 0, z = 0, y = 0.95;
      if (scene === 'gather') {
        const cols = Math.min(6, Math.max(1, Math.ceil(Math.sqrt(n * 1.5))));
        x = ((i % cols) - (Math.min(n, cols) - 1) / 2) * 1.65;
        z = 2.5 + Math.floor(i / cols) * 1.15;
      } else if (scene === 'quest') {
        if (item.role === 'hero') { x = 0; z = -2.2; y = 1.0; }
        else {
          const others = this.cast.filter(c => c.role !== 'hero');
          const j = others.findIndex(c => c.id === item.id);
          const angle = (j / Math.max(1, others.length)) * Math.PI * 2;
          const radius = item.role === 'guide' ? 2.3 : 4.1;
          x = Math.cos(angle) * radius;
          z = Math.sin(angle) * radius * 0.65 + 0.3;
        }
      } else {
        const angle = (i / Math.max(1, n)) * Math.PI * 2;
        const radius = n <= 6 ? 2.4 : 3.5;
        x = Math.cos(angle) * radius;
        z = Math.sin(angle) * radius * 0.65 + 1;
      }
      sprite.position.set(x, y, z);
      sprite.material.rotation = 0;
      sprite.scale.y = rec.height;
      sprite.scale.x = Math.sign(sprite.scale.x || 1) * rec.height * rec.aspect;
    });
  }

  _animate(dt, t) {
    if (!this.active) return;
    const phase = this._scene === 'celebrate' ? 3.8 : this._scene === 'quest' ? 2.1 : 1.3;
    this.cast.forEach((item, i) => {
      const s = item.record.sprite;
      if (!s.parent) return;
      const bob = Math.sin(t * phase + i * 0.7) * (this._scene === 'celebrate' ? 0.28 : 0.09);
      s.position.y = 0.95 + bob;
      if (this._scene === 'quest' && item.role === 'hero') {
        s.position.x = Math.sin(t * 0.42) * 0.8;
        s.material.rotation = Math.sin(t * 1.8) * 0.035;
      } else if (this._scene === 'celebrate') {
        s.material.rotation = Math.sin(t * 3 + i) * 0.08;
      } else {
        s.material.rotation = Math.sin(t * 0.8 + i) * 0.025;
      }
    });
  }

  _speak(text) {
    return new Promise(resolve => {
      if (this.cancelled) return resolve();
      const synth = window.speechSynthesis;
      if (!synth || typeof SpeechSynthesisUtterance === 'undefined') {
        this._resolveWait = resolve;
        const timer = setTimeout(() => { this._resolveWait = null; resolve(); }, Math.max(6500, text.length * 95));
        this._fallbackTimer = timer;
        return;
      }
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = currentLang() === 'ar' ? 'ar-SA' : 'en-US';
      utterance.rate = 0.5;
      utterance.pitch = 1.04;
      utterance.volume = 1;
      utterance.onend = () => { this._utterance = null; resolve(); };
      utterance.onerror = () => { this._utterance = null; resolve(); };
      this._utterance = utterance;
      synth.speak(utterance);
    });
  }

  _pause(ms) {
    return new Promise(resolve => {
      this._resolveWait = resolve;
      this._fallbackTimer = setTimeout(() => { this._fallbackTimer = null; this._resolveWait = null; resolve(); }, ms);
    });
  }

  async stop({ restore = true } = {}) {
    if (!this.active && !this._originalManifest) return;
    this.cancelled = true;
    if (this._fallbackTimer) clearTimeout(this._fallbackTimer);
    this._fallbackTimer = null;
    if (this._resolveWait) { const resolve = this._resolveWait; this._resolveWait = null; resolve(); }
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    this._utterance = null;
    this._frameOff?.();
    this._frameOff = null;

    if (restore && this._originalManifest && this.engine?.scene) {
      await this.engine.loadWorld(this._originalManifest);
      for (const [id, state] of this._saved) {
        const rec = this.characters.characters.get(id);
        if (!rec) continue;
        rec.sprite.position.copy(state.position);
        rec.sprite.scale.copy(state.scale);
        rec.sprite.material.rotation = state.rotation;
      }
    }
    this.characters.storyMode = false;
    this.active = false;
    this._originalManifest = null;
    this._saved.clear();
    this.onSubtitle({ title: '', text: '' });
    this.onState({ state: 'stopped' });
  }
}
