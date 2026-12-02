/**
 * Doodle World — screen inbox: receives drawings sent from children's phones.
 *
 *   realtime ping (instant)  ─┐
 *                             ├─► fetch row by id ─► onDrawing() ─► delete row
 *   slow poll (safety net)   ─┘
 *
 * onDrawing() must save the drawing in the browser and add it to the world;
 * the Supabase row is deleted only after it resolves (or after an
 * unrecoverable error such as a corrupt image, so a bad row never loops).
 * Rows are processed one at a time, oldest first.
 */

import { createScreenClient } from './remote.js';
import { channelName, BROADCAST_EVENT, UPLOAD_ID_RE, base64ToBytes, sniffImageMime } from './protocol.js';
import { logDiagnostic } from '../core/errors.js';
import { emit } from '../core/events.js';

export class Inbox {
  /**
   * @param {{remote:object, screenId:string, onDrawing:(d:{id,type,name,worldId,blob,createdAt})=>Promise<void>}} opts
   */
  constructor({ remote, screenId, onDrawing }) {
    this.remote = remote;
    this.screenId = screenId;
    this.onDrawing = onDrawing;
    this.client = null;
    this.channel = null;
    this.queue = [];
    this.seen = new Set();      // ids already handled (or permanently failed) this run
    this.queued = new Set();
    this.running = false;
    this.stopped = false;
    this.pollTimer = null;
    this.state = 'off';
  }

  _setState(state, extra = {}) {
    this.state = state;
    emit('remote:status', { state, ...extra });
  }

  async start() {
    this.stopped = false;
    this._setState('connecting');
    this.client = await createScreenClient(this.remote, this.screenId);

    // 1) Realtime: instant pings from phones.
    this.channel = this.client.channel(channelName(this.remote.channelPrefix, this.screenId), {
      config: { broadcast: { self: false, ack: false } },
    });
    this.channel.on('broadcast', { event: BROADCAST_EVENT }, ({ payload }) => {
      if (payload?.id && UPLOAD_ID_RE.test(payload.id)) this.enqueue(payload.id);
      else this.pollNow();
    });
    this.channel.subscribe((status) => {
      if (this.stopped) return;
      if (status === 'SUBSCRIBED') { this._setState('live'); this.pollNow(); }
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') this._setState('polling');
      else if (status === 'CLOSED') this._setState('polling');
    });

    // 2) Poll: catches anything sent while this screen was closed or offline.
    const every = Math.max(2000, this.remote.pollIntervalMs || 6000);
    this.pollTimer = setInterval(() => this.pollNow(), every);
    await this.pollNow();
  }

  async pollNow() {
    if (this.stopped || !this.client) return;
    try {
      const { data, error } = await this.client
        .from(this.remote.table)
        .select('id, created_at')
        .eq('session_id', this.screenId)
        .order('created_at', { ascending: true })
        .limit(20);
      if (error) throw error;
      if (this.state === 'error' || this.state === 'connecting') this._setState(this.channel?.state === 'joined' ? 'live' : 'polling');
      for (const row of data || []) this.enqueue(row.id);
    } catch (err) {
      this._setState('error', { message: String(err?.message || err) });
      logDiagnostic('warn', 'inbox', 'poll failed', { error: String(err?.message || err) });
    }
  }

  enqueue(id) {
    if (this.seen.has(id) || this.queued.has(id)) return;
    this.queued.add(id);
    this.queue.push(id);
    this._drain();
  }

  async _drain() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length && !this.stopped) {
        const id = this.queue.shift();
        try {
          await this._handle(id);
        } finally {
          this.queued.delete(id);
        }
      }
    } finally {
      this.running = false;
    }
  }

  async _handle(id) {
    const { data: row, error } = await this.client
      .from(this.remote.table)
      .select('id, world_id, character_type, child_name, mime, image_b64, created_at')
      .eq('id', id)
      .eq('session_id', this.screenId)
      .maybeSingle();
    if (error) { logDiagnostic('warn', 'inbox', 'fetch failed — will retry on next poll', { error: error.message }); return; }
    if (!row) { this.seen.add(id); return; } // already deleted (or not ours)

    emit('remote:receiving', { id, name: row.child_name || null });
    let drawing;
    try {
      drawing = decodeRow(row, this.remote.maxImageBytes);
    } catch (err) {
      logDiagnostic('warn', 'inbox', 'invalid upload discarded', { error: String(err.message || err) });
      this.seen.add(id);
      await this._delete(id);
      emit('remote:rejected', { id });
      return;
    }

    try {
      await this.onDrawing(drawing);
    } catch (err) {
      // The image could not become a character (e.g. undecodable) — drop it so it never loops.
      logDiagnostic('warn', 'inbox', 'drawing could not be added — discarded', { error: String(err?.message || err) });
      emit('remote:rejected', { id });
    }
    this.seen.add(id);
    await this._delete(id);
  }

  async _delete(id) {
    try {
      const { error } = await this.client.from(this.remote.table).delete().eq('id', id).eq('session_id', this.screenId);
      if (error) throw error;
    } catch (err) {
      // Next poll will see it again but `seen` prevents a duplicate; cleanup job removes leftovers.
      logDiagnostic('warn', 'inbox', 'could not delete row from Supabase', { error: String(err?.message || err) });
      // `seen` already holds the id, so the drawing is never added twice; retry once.
      setTimeout(() => {
        if (this.stopped || !this.client) return;
        this.client.from(this.remote.table).delete().eq('id', id).eq('session_id', this.screenId).then(() => {}, () => {});
      }, 5000);
    }
  }

  async stop() {
    this.stopped = true;
    clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.queue.length = 0;
    try { if (this.channel) await this.client.removeChannel(this.channel); } catch { /* ignore */ }
    this.channel = null;
    this._setState('off');
  }
}

/** Validate + decode one row into a Blob (throws on anything suspicious). */
export function decodeRow(row, maxBytes = 1500000) {
  if (!row?.image_b64 || typeof row.image_b64 !== 'string') throw new Error('missing image');
  if (row.image_b64.length > Math.ceil(maxBytes * 4 / 3) + 8) throw new Error('image too large');
  const bytes = base64ToBytes(row.image_b64);
  const mime = sniffImageMime(bytes);
  if (!mime) throw new Error('not a WebP/PNG image');
  const created = Date.parse(row.created_at);
  return {
    id: row.id,
    worldId: row.world_id || null,
    type: typeof row.character_type === 'string' ? row.character_type.slice(0, 32) : null,
    name: typeof row.child_name === 'string' && row.child_name.trim() ? row.child_name.trim().slice(0, 24) : null,
    blob: new Blob([bytes], { type: mime }),
    bytes: bytes.length,
    createdAt: Number.isFinite(created) ? created : Date.now(),
  };
}
