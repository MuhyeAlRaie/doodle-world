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
export async function sendDrawing({ remote, screenId, worldId, type, name, blob }) {
  if (blob.size > remote.maxImageBytes) throw new DoodleError(ErrorCode.UPLOAD_FAILED, { details: 'image too large' });
  clientPromise ||= createScreenClient(remote, screenId);
  const client = await clientPromise;
  const id = uuid();
  const image_b64 = bytesToBase64(new Uint8Array(await blob.arrayBuffer()));

  const { error } = await client.from(remote.table).insert({
    id,
    session_id: screenId,
    world_id: worldId,
    character_type: type,
    child_name: cleanName(name),
    mime: blob.type === 'image/png' ? 'image/png' : 'image/webp',
    image_b64,
  });
  if (error) {
    const busy = /too many pending/i.test(error.message || '');
    logDiagnostic('warn', 'mobile', 'insert failed', { code: error.code, message: error.message });
    const err = new DoodleError(ErrorCode.UPLOAD_FAILED, { details: error.message });
    err.busy = busy;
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
