/**
 * Doodle World — session orchestrator (client screen).
 *
 *   load world → restore this browser's saved characters → open the inbox →
 *   for every drawing sent from a phone:
 *     save in IndexedDB → add to the world (type-based place + movement) →
 *     FIFO (≤30, oldest leaves AFTER the new one rendered) → delete from Supabase
 *
 * There is no webcam and no automatic capture any more: children scan the QR
 * code on the screen, photograph their drawing with a phone, the phone removes
 * the background and sends it (see src/mobile/upload.js).
 */

import { getConfig } from './config.js';
import { audio } from './audio.js';
import { emit, on } from './events.js';
import { DoodleError, ErrorCode, handleError, logDiagnostic } from './errors.js';
import { WorldEngine } from '../world/worldEngine.js';
import { CharacterManager } from '../world/characterManager.js';
import { loadWorldManifest } from '../world/worldLoader.js';
import * as store from './characterStore.js';
import { Inbox } from '../remote/inbox.js';
import { isRemoteConfigured, getScreenId, regenerateScreenId } from '../remote/remote.js';
import { demoAllows } from './license.js';
import { StoryDirector } from '../story/director.js';
import { storyForWorld } from '../story/storyFormat.js';
import { loadStoryIndex, loadStory } from '../story/storyLoader.js';
import '../worlds/index.js'; // register procedural builders

export class SessionManager {
  constructor() {
    this.engine = null;
    this.characters = null;
    this.inbox = null;
    this.active = false;
    this.worldId = null;
    this.manifest = null;
    this.demo = null; // demo plan only: { max, count, endsAt, timer }
    this.story = null; // Story Mode: the running StoryDirector
    this._unsubs = [];
  }

  get isDemo() { return !!this.demo; }

  init() { /* kept for boot-order compatibility */ }

  get screenId() { return getScreenId(); }

  /** Load the world, restore saved characters, start receiving drawings. */
  async start(worldId, container) {
    const cfg = getConfig();
    this.worldId = worldId;
    emit('session:status', { key: 'loading' });

    this.engine = new WorldEngine(container, { quality: cfg.experience.visualEffects?.quality || 'auto' });
    await this.engine.init();
    const manifest = await loadWorldManifest(worldId, cfg.worlds);
    this.manifest = manifest;
    await this.engine.loadWorld(manifest);

    this.characters = new CharacterManager(this.engine, cfg.capacity);
    this.characters.attach(this.engine.scene);
    this.engine.start();

    audio.setVolume(cfg.experience.audio?.masterVolume ?? 0.7);
    audio.ambientEnabled = cfg.experience.audio?.ambientEnabled ?? true;
    audio.sfxEnabled = cfg.experience.audio?.sfxEnabled ?? true;
    audio.playAmbient(worldId, manifest.audio || {});

    // FIFO eviction in the world ⇒ forget the saved copy too (store mirrors the world).
    this._unsubs.push(on('characters:replaced', ({ removedId }) => { store.deleteCharacter(removedId); }));

    this.active = true;
    emit('session:started', { worldId, worldName: manifest.name });

    // DEMO plan: a fresh, empty world for N minutes and at most M drawings. Nothing is saved
    // in this browser (and the saved characters of a real client on this PC are never touched).
    const demoCfg = cfg.license?.plan === 'demo' ? cfg.license.demo : null;
    if (demoCfg) {
      const ms = demoCfg.sessionMinutes * 60000;
      this.demo = { max: demoCfg.maxDrawingsPerWorld, count: 0, endsAt: Date.now() + ms, timer: null };
      this.demo.timer = setTimeout(() => this._demoTimeUp(), ms);
      emit('demo:started', { endsAt: this.demo.endsAt, max: this.demo.max, count: 0 });
    } else {
      await this._restoreSaved();
    }
    await this._openInbox();
    return manifest;
  }

  _demoTimeUp() {
    if (!this.active || !this.demo) return;
    logDiagnostic('info', 'session', 'Demo session time is up');
    emit('demo:timeUp', { worldId: this.worldId });
  }

  async _restoreSaved() {
    let saved = [];
    try {
      store.requestPersistence();
      saved = await store.listCharacters(this.worldId);
    } catch (err) {
      logDiagnostic('warn', 'session', 'Saved characters unavailable', { error: String(err?.message || err) });
      return;
    }
    const max = this.characters.max;
    // Never more than the locked capacity: drop the oldest extras.
    for (const extra of saved.slice(0, Math.max(0, saved.length - max))) store.deleteCharacter(extra.id);
    const keep = saved.slice(-max);
    const showLabel = getConfig().experience.session?.showNameLabels;
    let restored = 0;
    for (const rec of keep) {
      try {
        await this.characters.add(rec.blob, { id: rec.id, type: rec.type, name: rec.name, showLabel, silent: true });
        restored++;
      } catch (err) {
        logDiagnostic('warn', 'session', 'Saved character unreadable — removed', { error: String(err?.message || err) });
        store.deleteCharacter(rec.id);
      }
    }
    if (restored) emit('session:restored', { count: restored });
  }

  async _openInbox() {
    const cfg = getConfig();
    if (!isRemoteConfigured(cfg.remote)) {
      emit('remote:status', { state: 'not-configured' });
      return;
    }
    this.inbox = new Inbox({
      remote: cfg.remote,
      screenId: this.screenId,
      onDrawing: (d) => this.receiveDrawing(d),
    });
    try {
      await this.inbox.start();
    } catch (err) {
      emit('remote:status', { state: 'error', message: String(err?.message || err) });
      handleError(new DoodleError(ErrorCode.REMOTE_UNAVAILABLE, { details: String(err?.message || err) }), { area: 'remote' });
    }
  }

  /** Re-open the inbox with a new screen id (after "new QR code"). */
  async reconnect() {
    await this.inbox?.stop();
    this.inbox = null;
    if (this.active) await this._openInbox();
  }

  /**
   * One drawing from a phone → saved in this browser → added to the world.
   * Throws if the image cannot become a character (the inbox then discards it).
   */
  async receiveDrawing({ id, type, name, blob }) {
    if (!this.active) throw new Error('no active session');
    const cfg = getConfig();

    if (this.demo && !demoAllows(this.demo.count, this.demo.max)) {
      emit('demo:limit', { count: this.demo.count, max: this.demo.max });
      throw new Error('demo drawing limit reached');
    }

    const record = { id, worldId: this.worldId, type, name: cfg.experience.session?.storeNames === false ? null : name, blob, createdAt: Date.now() };

    let saved = false;
    if (!this.demo) {
      try {
        await store.saveCharacter(record);
        saved = true;
      } catch (err) {
        // Still show it — it just won't survive a reload.
        handleError(new DoodleError(ErrorCode.STORAGE_LOW, { details: String(err?.message || err) }), { area: 'store' });
      }
    }

    try {
      const { duplicate } = await this.characters.add(blob, {
        id,
        type,
        name,
        showLabel: cfg.experience.session?.showNameLabels,
        spawnBurst: cfg.experience.visualEffects?.spawnBurst,
      });
      if (!duplicate) {
        if (!this.story) audio.playSfx('success'); // stay quiet during a story
        emit('remote:added', { id, name, type });
        if (this.demo) {
          this.demo.count++;
          emit('demo:count', { count: this.demo.count, max: this.demo.max });
          if (!demoAllows(this.demo.count, this.demo.max)) emit('demo:limit', { count: this.demo.count, max: this.demo.max });
        }
      }
      logDiagnostic('info', 'session', `Character ${id} added from phone (${type || 'default'}, ${Math.round(blob.size / 1024)} KB, saved=${saved})`);
    } catch (err) {
      if (saved) await store.deleteCharacter(id);
      audio.playSfx('error');
      handleError(new DoodleError(ErrorCode.CHARACTER_CREATE_FAILED, { details: String(err?.message || err) }), { area: 'session' });
      throw err;
    }
  }

  get storyActive() { return !!this.story; }

  /**
   * Story Mode: play a story with the drawings that are in the world now.
   * @param {{host:HTMLElement, lang:'ar'|'en', storyId?:string, labels?:object}} p
   */
  async playStory({ host, lang, storyId = null, labels = {}, picks = null, extras = null }) {
    if (!this.active || this.story) return;
    const cfg = getConfig();
    const opts = cfg.experience.story || {};
    this.story = { stop() {}, stopped: false }; // placeholder while the files load
    let id = null;
    let director = null;
    try {
      const index = await loadStoryIndex();
      id = storyForWorld(index, this.manifest, storyId || opts.default || 'auto');
      if (!id) throw new Error('no stories in app/stories/index.json');
      const bundle = await loadStory(id);
      director = new StoryDirector({ engine: this.engine, characters: this.characters, manifest: this.manifest, host, lang, bundle, options: opts, labels, picks, extras });
    } catch (err) {
      this.story = null;
      handleError(err, { area: 'story' });
      emit('story:ended', { storyId: id, stopped: true, error: true });
      return;
    }
    if (!this.active) { this.story = null; return; }
    this.story = director;
    audio.stopAmbient();
    emit('story:started', { storyId: id, count: this.characters.count });
    logDiagnostic('info', 'story', `Story "${id}" started with ${this.characters.count} drawings`);
    try {
      await director.run();
    } catch (err) {
      handleError(err, { area: 'story' });
    } finally {
      this.story = null;
      if (this.active) audio.playAmbient(this.worldId, this.manifest?.audio || {});
      emit('story:ended', { storyId: id, stopped: director.stopped });
    }
  }

  stopStory() { this.story?.stop(); }

  /** Operator: remove every character of this world (screen + saved copies). */
  async clearWorld() {
    this.characters?.clearAll();
    if (!this.demo) {
      try { await store.clearWorld(this.worldId); } catch (err) { handleError(err, { area: 'store' }); }
    }
    emit('session:cleared', {});
  }

  /** End session: stop receiving, free GPU memory. Saved characters stay for next time. */
  async endSession() {
    this.active = false;
    this.story?.stop();
    if (this.demo?.timer) clearTimeout(this.demo.timer);
    this.demo = null;
    await this.inbox?.stop();
    this.inbox = null;
    // Fresh screen code for the next session: QR codes photographed during this one stop working.
    let newCode = true;
    try { newCode = getConfig().experience?.session?.newScreenCodeOnEnd !== false; } catch { /* configs not loaded */ }
    if (newCode) {
      regenerateScreenId();
      emit('remote:screenChanged', {});
      logDiagnostic('info', 'remote', 'New screen code generated for the next session');
    }
    this.characters?.dispose();
    this.engine?.stop();
    this.engine?.dispose();
    audio.stopAmbient();
    for (const un of this._unsubs.splice(0)) un?.();
    this.characters = null;
    this.engine = null;
    emit('session:ended', {});
    logDiagnostic('info', 'session', 'Session ended — saved characters kept in this browser');
  }
}

export const session = new SessionManager();
