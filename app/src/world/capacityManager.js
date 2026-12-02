/**
 * Doodle World — character capacity manager (spec §9).
 *
 * THE PRODUCT RULE (both editions): maximum 30 active characters. The 31st
 * successful drawing replaces the oldest character (FIFO by successful
 * addition order). Pure logic, node-testable, zero dependencies.
 *
 * CRITICAL RELIABILITY RULE (spec §9.3): an existing character is removed only
 * AFTER the new character has been processed AND rendered successfully.
 * registerAdd() models exactly that: the new id is admitted first, and only
 * then the oldest id is evicted and returned for disposal. If processing
 * failed, registerAdd is never called and the world is untouched.
 */

export const CAPACITY_MAX = 30;

export function createCapacityState(max = CAPACITY_MAX) {
  if (max !== CAPACITY_MAX) {
    throw new Error(`Capacity is a locked product rule: max must be ${CAPACITY_MAX} (got ${max})`);
  }
  return { max, order: [] }; // order[0] = oldest active character
}

/**
 * @returns {{admitted:boolean, removedId:string|null, count:number}} the id to
 * dispose AFTER this call, or null when under capacity.
 */
export function registerAdd(state, id) {
  const removedId = state.order.length >= state.max ? state.order.shift() : null;
  state.order.push(id);
  return { admitted: true, removedId, count: state.order.length };
}

export function registerRemove(state, id) {
  const idx = state.order.indexOf(id);
  if (idx >= 0) state.order.splice(idx, 1);
  return { count: state.order.length };
}

export function remainingCapacity(state) {
  return Math.max(0, state.max - state.order.length);
}

export function oldestId(state) {
  return state.order[0] ?? null;
}

/** Snapshot for UI: {count, max, remaining, oldest}. */
export function capacitySnapshot(state) {
  return {
    count: state.order.length,
    max: state.max,
    remaining: remainingCapacity(state),
    oldest: oldestId(state),
  };
}

/**
 * Acceptance-model helper used by tests and diagnostics: given N successful
 * drawings, simulate the FIFO world composition and assert invariants.
 */
export function simulateSequence(n, max = CAPACITY_MAX) {
  const state = createCapacityState(max);
  const removed = [];
  for (let i = 1; i <= n; i++) {
    const { removedId } = registerAdd(state, `c${i}`);
    if (removedId) removed.push(removedId);
  }
  return { state, removed, present: [...state.order] };
}
