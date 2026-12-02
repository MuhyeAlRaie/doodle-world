/**
 * Doodle World — QR code rendering (vendored qrcode-generator, MIT, offline).
 */

let libPromise = null;
const loadLib = () => (libPromise ||= import(new URL('../../vendor/qrcode/qrcode.bundle.js', import.meta.url).href).then((m) => m.default));

/** Returns an <svg> element encoding `text` (error correction M, crisp & scalable). */
export async function qrSvg(text, { label = '' } = {}) {
  const qrcode = await loadLib();
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const margin = 2;
  const size = n + margin * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) d += `M${c + margin} ${r + margin}h1v1h-1z`;
    }
  }
  const svgNs = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('role', 'img');
  if (label) svg.setAttribute('aria-label', label);
  const bg = document.createElementNS(svgNs, 'rect');
  bg.setAttribute('width', size); bg.setAttribute('height', size); bg.setAttribute('fill', '#fff');
  const path = document.createElementNS(svgNs, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', '#111');
  svg.append(bg, path);
  return svg;
}
