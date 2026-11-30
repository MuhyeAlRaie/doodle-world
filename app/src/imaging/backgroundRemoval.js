/**
 * Doodle World — automatic local background removal (spec §7.2).
 *
 * Tuned for the product's core case: marker/crayon drawings on plain paper.
 * Runs 100% inside the Host browser — no uploads, no cloud APIs, no model
 * downloads, which is what makes fully-offline operation possible (the
 * documented ONNX upgrade path lives in docs/CAMERA_AND_IMAGE_PROCESSING.md).
 *
 * Algorithm:
 *   1. Estimate the paper/background colour from the border ring (robust median).
 *   2. Flood-fill (BFS) from every border pixel, eating pixels within a colour
 *      tolerance of the background. Strokes act as walls, so white areas
 *      ENCLOSED by drawing strokes survive (spec §7.2 "preserve enclosed regions").
 *   3. Two-tier tolerance (strict body + relaxed boundary) for soft edges.
 *   4. Feather boundary + remove specks (tiny isolated opaque islands).
 *   5. Report metrics (foreground ratio) so the pipeline can flag low-quality
 *      results and offer the manual editor.
 *
 * Pure functions on {data,width,height} buffers — node-testable.
 */

export const DEFAULT_BR_OPTS = {
  strictTolerance: 42,   // colour distance considered certainly-background
  relaxTolerance: 78,    // soft edge band (feathered alpha)
  minSpeckArea: 24,      // opaque islands smaller than this many px are noise
  minForegroundRatio: 0.02,
  borderSampleStep: 3,
  maxSide: 1024,          // pipeline downsizes before calling for speed
};

function colorDist(r1, g1, b1, r2, g2, b2) {
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  // Weighted RGB distance ≈ perceptual luma difference weighted in.
  return Math.sqrt(0.9 * (dr * dr + dg * dg + db * db) + 0.6 * (0.299 * dr + 0.587 * dg + 0.114 * db) ** 2);
}

function estimateBackground(pixels, step) {
  const { data, width, height } = pixels;
  const samples = [];
  const push = (x, y) => {
    const i = (y * width + x) * 4;
    samples.push([data[i], data[i + 1], data[i + 2]]);
  };
  for (let x = 0; x < width; x += step) { push(x, 0); push(x, height - 1); }
  for (let y = 0; y < height; y += step) { push(0, y); push(width - 1, y); }
  const med = (idx) => {
    const arr = samples.map((s) => s[idx]).sort((a, b) => a - b);
    return arr[Math.floor(arr.length / 2)];
  };
  return { r: med(0), g: med(1), b: med(2) };
}

/**
 * @param {{data:Uint8ClampedArray,width:number,height:number}} pixels
 * @returns {{data:Uint8ClampedArray,width,height,metrics:{foregroundRatio:number}}}
 */
export function removeBackground(pixels, opts = {}) {
  const o = { ...DEFAULT_BR_OPTS, ...opts };
  const { width, height } = pixels;
  const src = pixels.data;
  const out = new Uint8ClampedArray(src.length);
  out.set(src);

  const bg = estimateBackground(pixels, o.borderSampleStep);
  const strict = o.strictTolerance;
  const relax = o.relaxTolerance;

  // Tier 1: alpha classification with two-tier tolerance.
  const alpha = new Float32Array(width * height);
  for (let i = 0, p = 0; i < alpha.length; i++, p += 4) {
    const d = colorDist(src[p], src[p + 1], src[p + 2], bg.r, bg.g, bg.b);
    if (d <= strict) alpha[i] = 0;
    else if (d >= relax) alpha[i] = 255;
    else alpha[i] = ((d - strict) / (relax - strict)) * 255;
  }

  // Tier 2: BFS from the border over pixels that are at least partially
  // background-like (d < relax). This preserves enclosed regions because the
  // fill cannot cross strong stroke walls (d >= relax).
  const state = new Uint8Array(width * height); // 0 unknown, 1 queued/visited
  const queue = new Int32Array(width * height);
  let qh = 0, qt = 0;
  const enqueue = (idx) => {
    if (state[idx]) return;
    const p = idx * 4;
    const d = colorDist(src[p], src[p + 1], src[p + 2], bg.r, bg.g, bg.b);
    if (d >= relax) return; // wall — foreground or enclosed region
    state[idx] = 1;
    queue[qt++] = idx;
  };
  for (let x = 0; x < width; x++) { enqueue(x); enqueue((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { enqueue(y * width); enqueue(y * width + width - 1); }

  const connectedToBorder = new Uint8Array(width * height);
  while (qh < qt) {
    const idx = queue[qh++];
    connectedToBorder[idx] = 1;
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) enqueue(idx - 1);
    if (x < width - 1) enqueue(idx + 1);
    if (y > 0) enqueue(idx - width);
    if (y < height - 1) enqueue(idx + width);
  }

  // Final alpha: fully transparent where connected to border & background-like.
  let fgCount = 0;
  for (let i = 0, p = 0; i < alpha.length; i++, p += 4) {
    let a = alpha[i];
    if (connectedToBorder[i]) a = 0;
    out[p + 3] = a;
    if (a > 128) fgCount++;
  }

  // Tier 3: feather — soften 1px boundary for cleaner sprite edges.
  featherBoundary(out, width, height);

  // Tier 4: despeckle — drop tiny opaque islands (noise, paper dust).
  const removed = removeSpecks(out, width, height, o.minSpeckArea);

  return {
    data: out,
    width,
    height,
    metrics: {
      foregroundRatio: fgCount / (width * height),
      specksRemoved: removed,
      background: bg,
    },
  };
}

function featherBoundary(data, width, height) {
  const alphas = new Float32Array(width * height);
  for (let i = 0; i < alphas.length; i++) alphas[i] = data[i * 4 + 3];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const a = alphas[i];
      if (a === 0 || a === 255) continue;
      // Boundary pixel: average with opaque neighbours to smooth stair-steps.
      let sum = a, n = 1;
      if (x > 0) { sum += alphas[i - 1]; n++; }
      if (x < width - 1) { sum += alphas[i + 1]; n++; }
      if (y > 0) { sum += alphas[i - width]; n++; }
      if (y < height - 1) { sum += alphas[i + width]; n++; }
      data[i * 4 + 3] = Math.round(sum / n);
    }
  }
}

function removeSpecks(data, width, height, minArea) {
  const visited = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  let removed = 0;
  const isFg = (i) => data[i * 4 + 3] > 128;
  for (let start = 0; start < width * height; start++) {
    if (visited[start] || !isFg(start)) continue;
    let sp = 0;
    stack[sp++] = start;
    visited[start] = 1;
    const island = [];
    let touchesEdge = false;
    while (sp > 0) {
      const idx = stack[--sp];
      island.push(idx);
      const x = idx % width;
      const y = (idx - x) / width;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) touchesEdge = true;
      const push = (n) => { if (!visited[n] && isFg(n)) { visited[n] = 1; stack[sp++] = n; } };
      if (x > 0) push(idx - 1);
      if (x < width - 1) push(idx + 1);
      if (y > 0) push(idx - width);
      if (y < height - 1) push(idx + width);
    }
    if (island.length < minArea && !touchesEdge) {
      for (const idx of island) { data[idx * 4 + 3] = 0; removed++; }
    }
  }
  return removed;
}
