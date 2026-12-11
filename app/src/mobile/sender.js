/**
 * Doodle World — phone → Supabase sender.
 * Inserts ONE row (insert-only: the phone can never read or list anything),
 * then pings the screen's realtime channel so the drawing appears instantly.
 * If the ping is lost, the screen's poll picks the row up within seconds.
 */

import { createScreenClient } from '../remote/remote.js';
import { channelName, BROADCAST_EVENT, bytesToBase64, cleanName } from '../remote/protocol.js';
import { DoodleError, ErrorCode, logDiagnostic } from '../core/errors.js';

let clientPromise = null; // one client per page (avoids duplicate auth instances)

function uuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * @param {{remote:object, screenId:string, worldId:string|null, type:string, name:string|null, blob:Blob}} p
 * @returns {Promise<string>} the upload id
 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A dropped/flaky connection (no answer from the database) — worth retrying. */
function isNetworkError(error) {
  return !error.code || /fetch|network|load failed|timed? ?out|abort/i.test(error.message || '');
}

export async function sendDrawing({ remote, screenId, worldId, type, name, blob }) {
  if (blob.size > remote.maxImageBytes) {
    logDiagnostic('warn', 'mobile', 'image too large', { bytes: blob.size, max: remote.maxImageBytes, type: blob.type });
    const err = new DoodleError(ErrorCode.UPLOAD_FAILED, { details: 'image too large' });
    err.tooLarge = true;
    throw err;
  }
  clientPromise ||= createScreenClient(remote, screenId);
  const client = await clientPromise;
  const id = uuid();
  const image_b64 = bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
  const row = {
    id,
    session_id: screenId,
    world_id: worldId,
    character_type: type,
    child_name: cleanName(name),
    mime: blob.type === 'image/png' ? 'image/png' : 'image/webp',
    image_b64,
  };

  // Up to 3 tries on a flaky phone connection. The id is fixed, so a retry after a
  // lost response hits "duplicate key" (23505) — that means the first try landed.
  let error = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleep(1200 * attempt);
    try {
      ({ error } = await client.from(remote.table).insert(row));
    } catch (e) {
      error = { message: String(e?.message || e) };
    }
    if (!error || error.code === '23505') { error = null; break; }
    if (!isNetworkError(error)) break;
    logDiagnostic('info', 'mobile', 'insert retry', { attempt: attempt + 1, message: error.message });
  }
  if (error) {
    const busy = /too many pending/i.test(error.message || '');
    logDiagnostic('warn', 'mobile', 'insert failed', { code: error.code, message: error.message });
    const err = new DoodleError(ErrorCode.UPLOAD_FAILED, { details: error.message });
    err.busy = busy;
    err.network = isNetworkError(error);
    throw err;
  }

  // Instant ping (best effort — never blocks success for more than ~4 s).
  try {
    const channel = client.channel(channelName(remote.channelPrefix, screenId), { config: { broadcast: { self: false, ack: true } } });
    const joined = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 3500);
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') { clearTimeout(timer); resolve(true); }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(timer); resolve(false); }
      });
    });
    if (joined) {
      await Promise.race([
        channel.send({ type: 'broadcast', event: BROADCAST_EVENT, payload: { id } }),
        new Promise((r) => setTimeout(r, 2000)),
      ]);
    }
    client.removeChannel(channel);
  } catch (err) {
    logDiagnostic('info', 'mobile', 'realtime ping skipped (screen will poll)', { error: String(err?.message || err) });
  }
  return id;
}
