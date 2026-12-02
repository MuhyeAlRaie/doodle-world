/**
 * Doodle World — core event bus.
 * Minimal publish/subscribe used to decouple camera, imaging, world and UI modules.
 * Vortigate © 2026. All rights reserved.
 */

const listeners = new Map();

export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => off(event, fn);
}

export function off(event, fn) {
  const set = listeners.get(event);
  if (set) set.delete(fn);
}

export function emit(event, payload) {
  const set = listeners.get(event);
  if (!set) return;
  for (const fn of Array.from(set)) {
    try {
      fn(payload);
    } catch (err) {
      // A listener must never break the pipeline.
      console.error(`[events] listener error for "${event}"`, err);
    }
  }
}
