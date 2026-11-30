/**
 * Doodle World — automatic capture state machine (spec §6.2–6.4, §8.3).
 *
 * The operator never clicks capture: a paper drawing is detected, confirmed
 * stable for N frames, and captured automatically. After a successful
 * character, the machine LOCKS until the same paper is removed (duplicate
 * prevention), then cools down and returns to "ready for the next drawing".
 *
 * The transition logic is a PURE reducer (exported) so it is unit-testable in
 * Node without a camera; the controller class only feeds it real signals and
 * executes its actions.
 *
 * States:
 *   idle        — waiting for a drawing
 *   present     — paper visible, collecting stability evidence
 *   countdown   — stable, short delay before the automatic capture
 *   processing  — image pipeline + character creation running (detection locked)
 *   locked      — success; same paper still in front of camera
 *   cooldown    — paper removed / reset; brief pause before re-arming
 *   error       — processing failed; auto re-arms after cooldown (world untouched)
 */

export const CaptureState = {
  IDLE: 'idle',
  PRESENT: 'present',
  COUNTDOWN: 'countdown',
  PROCESSING: 'processing',
  LOCKED: 'locked',
  COOLDOWN: 'cooldown',
  ERROR: 'error',
};

export const DEFAULT_MACHINE_PARAMS = {
  stabilityFrames: 10,
  stabilityDiffThreshold: 7.0,
  captureDelayMs: 700,
  cooldownMs: 4000,
  removalDiffThreshold: 16.0,
  maxLockMs: 15000,
};

export function createMachine(params = {}) {
  return {
    state: CaptureState.IDLE,
    stableFrames: 0,
    countdownEndsAt: 0,
    cooldownEndsAt: 0,
    lockedAt: 0,
    referenceGrid: null,
    error: null,
    params: { ...DEFAULT_MACHINE_PARAMS, ...params },
  };
}

/**
 * Pure transition step.
 * @param machine state object (treated immutably-ish; returns a new one)
 * @param signal {type:'frame', present:boolean, frameDiff:number, now:number,
 *                removedDiff?:number} | {type:'captureDone', refGrid}
 *                | {type:'processOk'} | {type:'processFail', error} | {type:'forceCapture'} | {type:'reset'}
 * @returns {{machine, events:Array<{type:string,key?:string,data?:any}>}}
 */
export function step(machine, signal, params = {}) {
  const p = { ...machine.params, ...params };
  const m = { ...machine, params: p };
  const events = [];
  const emitStatus = (key, data) => events.push({ type: 'status', key, data });

  switch (signal.type) {
    case 'frame': {
      const { present, frameDiff = 255, now, removedDiff = null } = signal;
      switch (m.state) {
        case CaptureState.IDLE: {
          if (present) {
            m.stableFrames = 1;
            m.state = CaptureState.PRESENT;
            emitStatus('detected');
          }
          break;
        }
        case CaptureState.PRESENT: {
          if (!present) {
            m.state = CaptureState.IDLE;
            m.stableFrames = 0;
            emitStatus('waiting');
            break;
          }
          if (frameDiff <= p.stabilityDiffThreshold) m.stableFrames += 1;
          else m.stableFrames = 1;
          if (m.stableFrames >= p.stabilityFrames) {
            m.state = CaptureState.COUNTDOWN;
            m.countdownEndsAt = now + p.captureDelayMs;
            emitStatus('stabilizing');
          }
          break;
        }
        case CaptureState.COUNTDOWN: {
          if (!present) {
            m.state = CaptureState.IDLE;
            m.stableFrames = 0;
            emitStatus('waiting');
            break;
          }
          if (now >= m.countdownEndsAt) {
            m.state = CaptureState.PROCESSING;
            events.push({ type: 'capture' });
            emitStatus('capturing');
          }
          break;
        }
        case CaptureState.PROCESSING: {
          // Locked while processing — duplicate prevention (spec §6.4).
          break;
        }
        case CaptureState.LOCKED: {
          const timedOut = now - m.lockedAt > p.maxLockMs;
          const removed = removedDiff !== null && removedDiff > p.removalDiffThreshold;
          if (removed || timedOut) {
            m.state = CaptureState.COOLDOWN;
            m.cooldownEndsAt = now + p.cooldownMs;
            m.referenceGrid = null;
            events.push({ type: 'released' });
          }
          break;
        }
        case CaptureState.COOLDOWN: {
          if (now >= m.cooldownEndsAt) {
            m.state = CaptureState.IDLE;
            m.stableFrames = 0;
            emitStatus('waiting');
          }
          break;
        }
        case CaptureState.ERROR: {
          if (now >= m.cooldownEndsAt) {
            m.state = CaptureState.IDLE;
            m.stableFrames = 0;
            m.error = null;
            emitStatus('waiting');
          }
          break;
        }
      }
      break;
    }

    case 'captureDone': {
      // Fired right after the frame grab succeeded; pipeline still running.
      m.referenceGrid = signal.refGrid || null;
      m.lockedAt = signal.now ?? Date.now();
      break;
    }

    case 'processOk': {
      m.state = CaptureState.LOCKED;
      emitStatus('readyNext');
      events.push({ type: 'success' });
      break;
    }

    case 'processFail': {
      m.state = CaptureState.ERROR;
      m.error = signal.error || 'UNKNOWN';
      m.cooldownEndsAt = (signal.now ?? Date.now()) + p.cooldownMs;
      emitStatus('error');
      events.push({ type: 'failure', error: m.error });
      break;
    }

    case 'forceCapture': {
      if ([CaptureState.IDLE, CaptureState.PRESENT, CaptureState.COUNTDOWN].includes(m.state)) {
        m.state = CaptureState.PROCESSING;
        events.push({ type: 'capture', manual: true });
        emitStatus('capturing');
      }
      break;
    }

    case 'reset': {
      const fresh = createMachine(p);
      return { machine: fresh, events: [{ type: 'status', key: 'waiting' }] };
    }
  }

  return { machine: m, events };
}

/**
 * Reference-grid similarity: 32×32 grayscale signature of the captured paper.
 * Used to detect that the SAME paper has been removed before re-arming.
 * Pure function on ImageData-like buffers — node-testable.
 */
export function referenceGrid(pixels, size = 32) {
  const { data, width, height } = pixels;
  const grid = new Float32Array(size * size);
  const cellW = width / size;
  const cellH = height / size;
  for (let gy = 0; gy < size; gy++) {
    for (let gx = 0; gx < size; gx++) {
      const x0 = Math.floor(gx * cellW);
      const y0 = Math.floor(gy * cellH);
      const x1 = Math.min(width, Math.floor((gx + 1) * cellW));
      const y1 = Math.min(height, Math.floor((gy + 1) * cellH));
      let sum = 0, n = 0;
      for (let y = y0; y < y1; y += 2) {
        for (let x = x0; x < x1; x += 2) {
          const i = (y * width + x) * 4;
          sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          n++;
        }
      }
      grid[gy * size + gx] = n ? sum / n : 0;
    }
  }
  return grid;
}

export function gridDiff(gridA, gridB) {
  if (!gridA || !gridB || gridA.length !== gridB.length) return 255;
  let sum = 0;
  for (let i = 0; i < gridA.length; i++) sum += Math.abs(gridA[i] - gridB[i]);
  return sum / gridA.length;
}
