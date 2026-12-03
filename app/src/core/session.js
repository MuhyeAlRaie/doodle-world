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
import { isRemoteConfigured, getScreenId } from '../remote/remote.js';
import '../worlds/index.js'; // register procedural builders

export class SessionManager {
  constructor() {
    this.engine = null;
    this.characters = null;
    this.inbox = null;
    this.active = false;
    this.worldId = null;
    this.manifest = null;
    this._unsubs = [];
  }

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

    await this._restoreSaved();
    await this._openInbox();
    return manifest;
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
    const record = { id, worldId: this.worldId, type, name: cfg.experience.session?.storeNames === false ? null : name, blob, createdAt: Date.now() };

    let saved = false;
    try {
      await store.saveCharacter(record);
      saved = true;
    } catch (err) {
      // Still show it — it just won't survive a reload.
      handleError(new DoodleError(ErrorCode.STORAGE_LOW, { details: String(err?.message || err) }), { area: 'store' });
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
        audio.playSfx('success');
        emit('remote:added', { id, name, type });
      }
      logDiagnostic('info', 'session', `Character ${id} added from phone (${type || 'default'}, ${Math.round(blob.size / 1024)} KB, saved=${saved})`);
    } catch (err) {
      if (saved) await store.deleteCharacter(id);
      audio.playSfx('error');
      handleError(new DoodleError(ErrorCode.CHARACTER_CREATE_FAILED, { details: String(err?.message || err) }), { area: 'session' });
      throw err;
    }
  }

  /** Operator: remove every character of this world (screen + saved copies). */
  async clearWorld() {
    this.characters?.clearAll();
    try { await store.clearWorld(this.worldId); } catch (err) { handleError(err, { area: 'store' }); }
    emit('session:cleared', {});
  }

  /** End session: stop receiving, free GPU memory. Saved characters stay for next time. */
  async endSession() {
    this.active = false;
    await this.inbox?.stop();
    this.inbox = null;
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
