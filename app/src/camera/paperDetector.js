/**
 * Doodle World — automatic paper detection (pure computer vision, no dependencies).
 *
 * Runs entirely on the Host computer inside the browser (spec §6). Works on
 * plain RGBA pixel buffers ({data,width,height}) so it is unit-testable in
 * Node without a DOM.
 *
 * Pipeline per frame (operating on a small downscaled frame, e.g. 240×180):
 *   1. grayscale + Otsu threshold → paper-vs-background mask
 *   2. connected components → largest bright region = candidate paper
 *   3. area ratio + bbox sanity → is a paper actually visible
 *   4. diagonal-extreme corner estimation → 4 paper corners
 *   5. brightness + Laplacian blur variance → capture-quality gates
 *
 * Deliberate design choices (documented in docs/CAMERA_AND_IMAGE_PROCESSING.md):
 *   - White/light paper on any darker background is the supported case (the
 *     overwhelmingly common case for children's drawings).
 *   - Stability (motion) detection is done by the capture controller using
 *     frameDiff() between consecutive frames.
 */

export const DEFAULT_DETECT_OPTS = {
  minPaperAreaRatio: 0.06,
  maxPaperAreaRatio: 0.92,
  minBrightness: 30,
  maxBrightness: 245,
  minBlurVariance: 15,
  minAspect: 0.35,
  maxAspect: 2.8,
};

export function toGray(pixels) {
  const { data, width, height } = pixels;
  const gray = new Float32Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    // ITU-R BT.601 luma
    gray[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }
  return gray;
}

export function otsuThreshold(gray) {
  const hist = new Float64Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i] & 255]++;
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, bestVar = -1;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > bestVar) { bestVar = between; best = t; }
  }
  // The between-class variance is flat across the whole valley between two
  // modes. Picking its left edge can land ON the background mode; take the
  // plateau midpoint instead so the threshold sits between the modes.
  let first = best, last = best;
  sumB = 0; wB = 0;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between >= bestVar - 1e-9) {
      if (first === -1 || t < first) first = t;
      if (t > last) last = t;
    }
  }
  return Math.round((first + last) / 2);
}

export function frameDiff(grayA, grayB) {
  const n = Math.min(grayA.length, grayB.length);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += Math.abs(grayA[i] - grayB[i]);
  return n ? sum / n : 255;
}

export function laplacianVariance(gray, width, height) {
  let sum = 0, sumSq = 0, count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const lap = gray[i - width] + gray[i - 1] + gray[i + 1] + gray[i + width] - 4 * gray[i];
      sum += lap;
      sumSq += lap * lap;
      count++;
    }
  }
  if (!count) return 0;
  const mean = sum / count;
  return sumSq / count - mean * mean;
}

/**
 * Largest bright connected region → paper candidate.
 * Returns corners as {tl, tr, br, bl} in input pixel coordinates.
 */
export function findPaperRegion(gray, width, height, threshold) {
  const mask = new Uint8Array(width * height);
  // Strict '>' so background pixels equal to the Otsu threshold stay excluded.
  for (let i = 0; i < gray.length; i++) mask[i] = gray[i] > threshold ? 1 : 0;

  const visited = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  let best = null;

  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || visited[start]) continue;
    let sp = 0;
    stack[sp++] = start;
    visited[start] = 1;
    let count = 0;
    let minSum = { x: width, y: height, s: 1e9 };
    let maxSum = { x: 0, y: 0, s: -1e9 };
    let minDiff = { x: width, y: height, d: 1e9 };
    let maxDiff = { x: 0, y: 0, d: -1e9 };
    let minX = width, maxX = 0, minY = height, maxY = 0;

    while (sp > 0) {
      const idx = stack[--sp];
      const x = idx % width;
      const y = (idx - x) / width;
      count++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const sum = x + y, diff = x - y;
      if (sum < minSum.s) minSum = { x, y, s: sum };
      if (sum > maxSum.s) maxSum = { x, y, s: sum };
      if (diff < minDiff.d) minDiff = { x, y, d: diff };
      if (diff > maxDiff.d) maxDiff = { x, y, d: diff };

      // 4-connectivity neighbours
      if (x > 0 && mask[idx - 1] && !visited[idx - 1]) { visited[idx - 1] = 1; stack[sp++] = idx - 1; }
      if (x < width - 1 && mask[idx + 1] && !visited[idx + 1]) { visited[idx + 1] = 1; stack[sp++] = idx + 1; }
      if (y > 0 && mask[idx - width] && !visited[idx - width]) { visited[idx - width] = 1; stack[sp++] = idx - width; }
      if (y < height - 1 && mask[idx + width] && !visited[idx + width]) { visited[idx + width] = 1; stack[sp++] = idx + width; }
    }

    if (!best || count > best.count) {
      best = {
        count,
        bbox: { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 },
        corners: { tl: { x: minSum.x, y: minSum.y }, tr: { x: maxDiff.x, y: maxDiff.y }, br: { x: maxSum.x, y: maxSum.y }, bl: { x: minDiff.x, y: minDiff.y } },
      };
    }
  }
  return best;
}

/** Estimate in-plane rotation of the paper's top edge (degrees, −45..45 typical). */
export function topEdgeRotationDeg(corners) {
  const { tl, tr } = corners;
  const dx = tr.x - tl.x;
  const dy = tr.y - tl.y;
  if (Math.abs(dx) < 1e-6) return 0;
  return Math.atan2(dy, dx) * (180 / Math.PI);
}

/**
 * Full per-frame detection.
 * @param {{data:Uint8ClampedArray,width:number,height:number}} pixels downscale RGBA frame
 * @param {Partial<DEFAULT_DETECT_OPTS>} opts
 */
export function detectPaper(pixels, opts = {}) {
  const o = { ...DEFAULT_DETECT_OPTS, ...opts };
  const { width, height } = pixels;
  const gray = toGray(pixels);

  let sum = 0;
  for (let i = 0; i < gray.length; i++) sum += gray[i];
  const brightness = sum / gray.length;
  const blurVariance = laplacianVariance(gray, width, height);

  const problems = [];
  if (brightness < o.minBrightness) problems.push('POOR_LIGHTING');
  if (blurVariance < o.minBlurVariance) problems.push('BLURRY_IMAGE');

  const threshold = otsuThreshold(gray);
  const region = findPaperRegion(gray, width, height, threshold);
  const frameArea = width * height;

  if (!region) {
    return { present: false, reason: 'PAPER_NOT_DETECTED', problems, brightness, blurVariance, threshold };
  }
  const areaRatio = region.count / frameArea;
  const aspect = region.bbox.w / region.bbox.h;
  if (areaRatio < o.minPaperAreaRatio || areaRatio > o.maxPaperAreaRatio || aspect < o.minAspect || aspect > o.maxAspect) {
    return { present: false, reason: 'PAPER_NOT_DETECTED', problems, brightness, blurVariance, threshold, areaRatio, aspect };
  }

  return {
    present: true,
    areaRatio,
    aspect,
    bbox: region.bbox,
    corners: region.corners,
    rotationDeg: topEdgeRotationDeg(region.corners),
    brightness,
    blurVariance,
    threshold,
    problems,
  };
}

/** Stable-environment check used before a capture is allowed. */
export function qualityGates(detection, opts = {}) {
  const o = { ...DEFAULT_DETECT_OPTS, ...opts };
  const gates = [];
  if (!detection.present) gates.push('PAPER_NOT_DETECTED');
  if (detection.brightness < o.minBrightness) gates.push('POOR_LIGHTING');
  if (detection.blurVariance < o.minBlurVariance) gates.push('BLURRY_IMAGE');
  return gates;
}
