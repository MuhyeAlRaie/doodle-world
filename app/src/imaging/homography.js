/**
 * Doodle World — perspective correction via 4-point homography (pure math).
 * Maps the detected paper quad to an upright rectangle and resamples it.
 * No dependencies, node-testable (operates on {data,width,height} buffers).
 */

/** Solve the 3×3 homography H with H[2][2]=1 mapping srcPts→dstPts (exactly 4 points). */
export function solveHomography(srcPts, dstPts) {
  // Build the 8×8 system A·h = b, h = [h11..h32]
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = srcPts[i];
    const { x: u, y: v } = dstPts[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = gaussSolve(A, b);
  if (!h) return null;
  return [
    [h[0], h[1], h[2]],
    [h[3], h[4], h[5]],
    [h[6], h[7], 1],
  ];
}

export function invert3x3(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  const invDet = 1 / det;
  return [
    [A * invDet, -(b * i - c * h) * invDet, (b * f - c * e) * invDet],
    [B * invDet, (a * i - c * g) * invDet, -(a * f - c * d) * invDet],
    [C * invDet, -(a * h - b * g) * invDet, (a * e - b * d) * invDet],
  ];
}

function gaussSolve(A, b) {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    if (Math.abs(M[pivot][col]) < 1e-10) return null;
    [M[col], M[pivot]] = [M[pivot], M[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col] / M[col][col];
      for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** Apply H to a point: p' = H·p (homogeneous, perspective divide). */
export function applyH(H, x, y) {
  const px = H[0][0] * x + H[0][1] * y + H[0][2];
  const py = H[1][0] * x + H[1][1] * y + H[1][2];
  const pz = H[2][0] * x + H[2][1] * y + H[2][2];
  return { x: px / pz, y: py / pz };
}

/**
 * Warp src pixels through H (src→dst) into an outW×outH RGBA buffer.
 * Inverse mapping with bilinear sampling; out-of-bounds → transparent.
 * @param {{data:Uint8ClampedArray,width,height}} src
 */
export function warpPerspective(src, H, outW, outH) {
  const Hinv = invert3x3(H);
  if (!Hinv) throw new Error('Degenerate homography');
  const out = new Uint8ClampedArray(outW * outH * 4);
  const sw = src.width, sh = src.height, sd = src.data;
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const px = Hinv[0][0] * x + Hinv[0][1] * y + Hinv[0][2];
      const py = Hinv[1][0] * x + Hinv[1][1] * y + Hinv[1][2];
      const pz = Hinv[2][0] * x + Hinv[2][1] * y + Hinv[2][2];
      const sx = px / pz, sy = py / pz;
      const o = (y * outW + x) * 4;
      if (sx < 0 || sy < 0 || sx > sw - 1 || sy > sh - 1) { out[o + 3] = 0; continue; }
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      const x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1);
      const fx = sx - x0, fy = sy - y0;
      for (let c = 0; c < 4; c++) {
        const p00 = sd[(y0 * sw + x0) * 4 + c];
        const p10 = sd[(y0 * sw + x1) * 4 + c];
        const p01 = sd[(y1 * sw + x0) * 4 + c];
        const p11 = sd[(y1 * sw + x1) * 4 + c];
        out[o + c] = p00 * (1 - fx) * (1 - fy) + p10 * fx * (1 - fy) + p01 * (1 - fx) * fy + p11 * fx * fy;
      }
    }
  }
  return { data: out, width: outW, height: outH };
}

/** Rotate RGBA pixels by an arbitrary angle (degrees) around the center, transparent fill. */
export function rotatePixels(pixels, deg) {
  const { data, width, height } = pixels;
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  const outW = Math.round(Math.abs(width * cos) + Math.abs(height * sin));
  const outH = Math.round(Math.abs(width * sin) + Math.abs(height * cos));
  const out = new Uint8ClampedArray(outW * outH * 4);
  const cx = width / 2, cy = height / 2;
  const ncx = outW / 2, ncy = outH / 2;
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const dx = x - ncx, dy = y - ncy;
      const sx = cos * dx + sin * dy + cx;
      const sy = -sin * dx + cos * dy + cy;
      const o = (y * outW + x) * 4;
      if (sx < 0 || sy < 0 || sx > width - 1 || sy > height - 1) { out[o + 3] = 0; continue; }
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      const x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1);
      const fx = sx - x0, fy = sy - y0;
      for (let c = 0; c < 4; c++) {
        const p00 = data[(y0 * width + x0) * 4 + c];
        const p10 = data[(y0 * width + x1) * 4 + c];
        const p01 = data[(y1 * width + x0) * 4 + c];
        const p11 = data[(y1 * width + x1) * 4 + c];
        out[o + c] = p00 * (1 - fx) * (1 - fy) + p10 * fx * (1 - fy) + p01 * (1 - fx) * fy + p11 * fx * fy;
      }
    }
  }
  return { data: out, width: outW, height: outH };
}
