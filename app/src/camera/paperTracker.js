/**
 * Doodle World — temporal paper tracker (pure, no DOM).
 *
 * Raw per-frame detection is noisy: corners jitter by a pixel or two, one frame
 * can lose the paper (a hand, a reflection) and a stray blob can briefly look
 * like paper. The tracker sits between detectPaper() and the capture state
 * machine and gives them a steady quad:
 *
 *   - One-Euro filter per corner coordinate: heavy smoothing while the paper is
 *     still (no jitter), almost no lag while it moves (no trailing overlay).
 *   - Coasting: if the paper vanishes for ≤ maxCoast frames the last quad is
 *     kept and reported as present, so a flicker no longer resets the stability
 *     countdown.
 *   - Outlier rejection: a sudden jump of the quad (> jumpRatio of its diagonal)
 *     is ignored unless it persists for reacquireFrames frames, in which case the
 *     tracker re-acquires at the new place (the paper really was moved/replaced).
 */

export const DEFAULT_TRACKER_OPTS = {
  maxCoast: 3,          // frames the quad survives without a detection
  jumpRatio: 0.18,      // corner displacement (× quad diagonal) treated as a jump
  reacquireFrames: 3,   // consecutive jumped frames needed to accept the new quad
  minCutoff: 0.8,       // Hz — smoothing of a still paper (lower = steadier)
  beta: 0.06,          // speed coefficient (higher = less lag when moving)
  dCutoff: 1.0,         // Hz — smoothing of the speed estimate
};

const KEYS = ['tl', 'tr', 'br', 'bl'];
const TWO_PI = Math.PI * 2;

/** One-Euro low-pass filter for a scalar (Casiez et al., CHI 2012). */
export class OneEuroFilter {
  constructor({ minCutoff, beta, dCutoff }) {
    this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff;
    this.x = null; this.dx = 0;
  }
  static alpha(cutoff, te) { const tau = 1 / (TWO_PI * cutoff); return 1 / (1 + tau / te); }
  reset(x) { this.x = x; this.dx = 0; }
  filter(value, te) {
    if (this.x === null) { this.x = value; return value; }
    const rawDx = (value - this.x) / te;
    this.dx += OneEuroFilter.alpha(this.dCutoff, te) * (rawDx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuroFilter.alpha(cutoff, te) * (value - this.x);
    return this.x;
  }
}

const quadDiag = (c) => Math.hypot(c.br.x - c.tl.x, c.br.y - c.tl.y) || 1;
const meanDisplacement = (a, b) => {
  let s = 0;
  for (const k of KEYS) s += Math.hypot(a[k].x - b[k].x, a[k].y - b[k].y);
  return s / 4;
};

export class PaperTracker {
  constructor(opts = {}) {
    this.o = { ...DEFAULT_TRACKER_OPTS, ...opts };
    this.reset();
  }

  reset() {
    this.filters = null;
    this.corners = null;       // smoothed quad
    this.lastDetection = null; // last real detection (for coasting frames)
    this.lastTime = null;
    this.missing = 0;
    this.pendingJump = 0;
    this.history = [];         // presence of the last frames → confidence
  }

  _makeFilters(raw) {
    this.filters = {};
    for (const k of KEYS) {
      this.filters[k] = { x: new OneEuroFilter(this.o), y: new OneEuroFilter(this.o) };
      this.filters[k].x.reset(raw[k].x);
      this.filters[k].y.reset(raw[k].y);
    }
    this.corners = KEYS.reduce((acc, k) => { acc[k] = { x: raw[k].x, y: raw[k].y }; return acc; }, {});
  }

  _confidence() {
    if (!this.history.length) return 0;
    return this.history.reduce((s, v) => s + v, 0) / this.history.length;
  }

  _record(present) {
    this.history.push(present ? 1 : 0);
    if (this.history.length > 12) this.history.shift();
  }

  /**
   * @param {object|null} detection result of detectPaper() for this frame
   * @param {number} nowMs frame timestamp
   * @returns {{present:boolean, corners:object|null, coasting:boolean, jumped:boolean, confidence:number, detection:object|null}}
   */
  update(detection, nowMs) {
    const te = this.lastTime === null ? 1 / 30 : Math.max(1 / 120, Math.min(0.5, (nowMs - this.lastTime) / 1000));
    this.lastTime = nowMs;

    const has = !!(detection && detection.present && detection.corners);
    let coasting = false;
    let jumped = false;

    if (has) {
      const raw = detection.corners;
      this.missing = 0;
      if (!this.filters) {
        this._makeFilters(raw);
        this.pendingJump = 0;
      } else if (meanDisplacement(raw, this.corners) > this.o.jumpRatio * quadDiag(this.corners)) {
        // Sudden jump: ignore it unless it persists.
        this.pendingJump++;
        if (this.pendingJump >= this.o.reacquireFrames) {
          this._makeFilters(raw);
          this.pendingJump = 0;
          jumped = true;
        } else {
          coasting = true;
        }
      } else {
        this.pendingJump = 0;
        for (const k of KEYS) {
          this.corners[k] = { x: this.filters[k].x.filter(raw[k].x, te), y: this.filters[k].y.filter(raw[k].y, te) };
        }
      }
      if (!coasting) this.lastDetection = detection;
      this._record(true);
      return this._result(true, coasting, jumped, detection);
    }

    // No detection this frame.
    if (this.filters && this.missing < this.o.maxCoast) {
      this.missing++;
      this._record(false);
      return this._result(true, true, false, detection);
    }
    this._record(false);
    const conf = this._confidence();
    this.filters = null; this.corners = null; this.lastDetection = null; this.pendingJump = 0;
    return { present: false, corners: null, coasting: false, jumped: false, confidence: conf, detection };
  }

  _result(present, coasting, jumped, detection) {
    return {
      present,
      corners: this.corners ? KEYS.reduce((acc, k) => { acc[k] = { ...this.corners[k] }; return acc; }, {}) : null,
      coasting,
      jumped,
      confidence: this._confidence(),
      detection,
    };
  }
}
