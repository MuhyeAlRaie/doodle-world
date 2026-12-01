/**
 * Doodle World — sub-pixel paper corner refinement (pure, no DOM).
 *
 * Detection runs on a 240 px-wide copy, so a corner can be off by a pixel or two
 * there — 15–35 px on a 12 MP phone photo. Before the perspective warp we refine
 * the quad on the FULL-resolution capture:
 *
 *   1. For each of the 4 edges, sample points along it and search along the
 *      inward normal for the strongest paper/background luminance step
 *      (parabola-interpolated → sub-pixel).
 *   2. Fit a straight line to those edge points with iterative outlier rejection
 *      (a finger, a curl or a shadow only spoils a few samples).
 *   3. Intersect adjacent lines → refined corners.
 *   4. Reject the result if it is implausible (an edge has too few inliers, a
 *      corner moved too far, the quad is not convex or changed size a lot);
 *      the caller then keeps the original corners.
 */

export const DEFAULT_REFINE_OPTS = {
  searchFrac: 0.02,     // search radius = this × the quad's short side (≥ 4 px)
  samples: 28,          // points sampled per edge
  trim: 0.12,           // ignore this fraction at each end (corners are unreliable)
  minContrast: 10,      // minimum luminance step to accept an edge point
  minInlierRatio: 0.5,  // per edge, after outlier rejection
  maxShiftFrac: 0.04,   // max corner move as a fraction of the quad diagonal
  areaTolerance: 0.2,   // refined area must stay within ±20 % of the input
};

const KEYS = ['tl', 'tr', 'br', 'bl'];

function makeLuma(img) {
  const { data, width, height } = img;
  const at = (x, y) => {
    const xi = x < 0 ? 0 : x > width - 1 ? width - 1 : x;
    const yi = y < 0 ? 0 : y > height - 1 ? height - 1 : y;
    const i = (yi * width + xi) * 4;
    return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  };
  // Bilinear sample.
  return (x, y) => {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy)
         + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
  };
}

/** Total-least-squares line through points → {px,py (centroid), dx,dy (unit dir)}. */
function fitLine(pts) {
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p.x; cy += p.y; }
  cx /= pts.length; cy /= pts.length;
  let sxx = 0, sxy = 0, syy = 0;
  for (const p of pts) {
    const dx = p.x - cx, dy = p.y - cy;
    sxx += dx * dx; sxy += dx * dy; syy += dy * dy;
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { px: cx, py: cy, dx: Math.cos(theta), dy: Math.sin(theta) };
}
const lineDist = (l, p) => Math.abs((p.x - l.px) * -l.dy + (p.y - l.py) * l.dx);

/**
 * Robust fit with a deterministic RANSAC (fixed pseudo-random sequence → repeatable):
 * the consensus line ignores a finger / curl / shadow even when it spoils ~⅓ of the
 * samples, which plain least squares cannot (it gets dragged towards them).
 * Returns {line, inliers, ratio} or null.
 */
function robustLine(pts, minInlierRatio, tol) {
  const n = pts.length;
  if (n < 6) return null;
  let seed = 12345;
  const rnd = (m) => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % m; };
  let bestCount = -1, bestLine = null;
  for (let it = 0; it < 120; it++) {
    const i = rnd(n);
    let j = rnd(n);
    if (j === i) j = (j + 1) % n;
    const dx = pts[j].x - pts[i].x, dy = pts[j].y - pts[i].y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const cand = { px: pts[i].x, py: pts[i].y, dx: dx / len, dy: dy / len };
    let c = 0;
    for (const p of pts) if (lineDist(cand, p) <= tol) c++;
    if (c > bestCount) { bestCount = c; bestLine = cand; }
  }
  if (!bestLine) return null;
  // Refine on the consensus set (a couple of passes), then report the final inlier set.
  let line = bestLine;
  let inliers = pts.filter((p) => lineDist(line, p) <= tol);
  for (let pass = 0; pass < 3 && inliers.length >= 6; pass++) {
    line = fitLine(inliers);
    const next = pts.filter((p) => lineDist(line, p) <= tol);
    if (next.length < 6) break;
    const same = next.length === inliers.length;
    inliers = next;
    if (same) break;
  }
  if (inliers.length < 6) return null;
  line = fitLine(inliers);
  const ratio = inliers.length / n;
  return ratio >= minInlierRatio ? { line, inliers: inliers.length, ratio } : null;
}

function intersect(a, b) {
  const det = a.dx * -b.dy - a.dy * -b.dx;
  if (Math.abs(det) < 1e-6) return null;
  const rx = b.px - a.px, ry = b.py - a.py;
  const t = (rx * -b.dy - ry * -b.dx) / det;
  return { x: a.px + t * a.dx, y: a.py + t * a.dy };
}

const polyArea = (c) => {
  const p = KEYS.map((k) => c[k]);
  let s = 0;
  for (let i = 0; i < 4; i++) { const a = p[i], b = p[(i + 1) % 4]; s += a.x * b.y - b.x * a.y; }
  return Math.abs(s) / 2;
};
const isConvex = (c) => {
  const p = KEYS.map((k) => c[k]);
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = p[i], b = p[(i + 1) % 4], d = p[(i + 2) % 4];
    const cross = (b.x - a.x) * (d.y - b.y) - (b.y - a.y) * (d.x - b.x);
    if (Math.abs(cross) < 1e-9) return false;
    const s = Math.sign(cross);
    if (sign === 0) sign = s; else if (s !== sign) return false;
  }
  return true;
};

/**
 * @param {{data:Uint8ClampedArray,width:number,height:number}} img full-resolution RGBA
 * @param {{tl,tr,br,bl}} quad approximate corners in img pixel coordinates
 * @returns {{ok:boolean, corners:object, reason?:string, maxShift?:number, inlierRatios?:number[]}}
 */
export function refineQuad(img, quad, opts = {}) {
  const o = { ...DEFAULT_REFINE_OPTS, ...opts };
  const fail = (reason) => ({ ok: false, corners: quad, reason });
  if (!quad || KEYS.some((k) => !quad[k])) return fail('no-quad');

  const luma = makeLuma(img);
  const cx = KEYS.reduce((s, k) => s + quad[k].x, 0) / 4;
  const cy = KEYS.reduce((s, k) => s + quad[k].y, 0) / 4;
  const diag = Math.hypot(quad.br.x - quad.tl.x, quad.br.y - quad.tl.y) || 1;
  const sides = [
    Math.hypot(quad.tr.x - quad.tl.x, quad.tr.y - quad.tl.y), Math.hypot(quad.br.x - quad.tr.x, quad.br.y - quad.tr.y),
    Math.hypot(quad.bl.x - quad.br.x, quad.bl.y - quad.br.y), Math.hypot(quad.tl.x - quad.bl.x, quad.tl.y - quad.bl.y),
  ];
  const R = Math.max(4, o.searchFrac * Math.min(...sides));
  const k = Math.max(1, Math.round(R / 14));     // derivative half-width
  const step = Math.max(0.5, R / 40);            // search resolution
  const avgSpan = Math.max(1, Math.round(R / 10)); // average ±avgSpan samples along the edge

  const edgePairs = [['tl', 'tr'], ['tr', 'br'], ['br', 'bl'], ['bl', 'tl']];
  const lines = [];
  const ratios = [];
  for (const [a, b] of edgePairs) {
    const A = quad[a], B = quad[b];
    const len = Math.hypot(B.x - A.x, B.y - A.y);
    if (len < 8) return fail('degenerate-edge');
    const ux = (B.x - A.x) / len, uy = (B.y - A.y) / len;
    // Inward normal (towards the quad centre).
    let nx = -uy, ny = ux;
    const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
    if ((cx - mx) * nx + (cy - my) * ny < 0) { nx = -nx; ny = -ny; }

    const pts = [];
    for (let s = 0; s < o.samples; s++) {
      const t = o.trim + (1 - 2 * o.trim) * (s / (o.samples - 1));
      const bx = A.x + (B.x - A.x) * t, by = A.y + (B.y - A.y) * t;
      // Luminance profile along the normal, averaged along the edge to suppress noise.
      const profile = [];
      for (let d = -R; d <= R; d += step) {
        let acc = 0, n = 0;
        for (let j = -avgSpan; j <= avgSpan; j++) {
          const px = bx + ux * j * 2 + nx * d, py = by + uy * j * 2 + ny * d;
          acc += luma(px, py); n++;
        }
        profile.push(acc / n);
      }
      // Paper is brighter than what is outside it → luminance rises going inward.
      const kk = Math.max(1, Math.round(k / step));
      let bestG = -Infinity, bestI = -1;
      for (let i = kk; i < profile.length - kk; i++) {
        const g = profile[i + kk] - profile[i - kk];
        if (g > bestG) { bestG = g; bestI = i; }
      }
      if (bestI < 0 || bestG < o.minContrast) continue;
      // Parabolic sub-sample refinement around the peak.
      let off = 0;
      if (bestI > kk && bestI < profile.length - kk - 1) {
        const g0 = profile[bestI - 1 + kk] - profile[bestI - 1 - kk];
        const g1 = bestG;
        const g2 = profile[bestI + 1 + kk] - profile[bestI + 1 - kk];
        const den = g0 - 2 * g1 + g2;
        if (Math.abs(den) > 1e-9) off = Math.max(-0.5, Math.min(0.5, 0.5 * (g0 - g2) / den));
      }
      const d = -R + (bestI + off) * step;
      pts.push({ x: bx + nx * d, y: by + ny * d });
    }
    const fit = robustLine(pts, o.minInlierRatio, Math.max(1.2, R * 0.05));
    if (!fit) return fail(`edge-${a}${b}-unreliable`);
    lines.push(fit.line);
    ratios.push(fit.ratio);
  }

  const corners = {
    tl: intersect(lines[3], lines[0]),
    tr: intersect(lines[0], lines[1]),
    br: intersect(lines[1], lines[2]),
    bl: intersect(lines[2], lines[3]),
  };
  if (KEYS.some((key) => !corners[key])) return fail('parallel-edges');

  let maxShift = 0;
  for (const key of KEYS) maxShift = Math.max(maxShift, Math.hypot(corners[key].x - quad[key].x, corners[key].y - quad[key].y));
  if (maxShift > o.maxShiftFrac * diag) return fail('moved-too-far');
  if (!isConvex(corners)) return fail('not-convex');
  const ratio = polyArea(corners) / polyArea(quad);
  if (Math.abs(ratio - 1) > o.areaTolerance) return fail('area-changed');

  return { ok: true, corners, maxShift, inlierRatios: ratios };
}

/** Scale a quad by (sx, sy) — handy for low-res ↔ full-res conversion. */
export function scaleQuad(q, sx, sy = sx) {
  return KEYS.reduce((acc, key) => { acc[key] = { x: q[key].x * sx, y: q[key].y * sy }; return acc; }, {});
}
